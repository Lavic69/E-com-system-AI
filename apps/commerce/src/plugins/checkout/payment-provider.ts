import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PaymentRequest } from './payment-attempt.entity';

export type ProviderState = 'pending' | 'authorized' | 'settled' | 'declined' | 'cancelled';
const PROVIDER_STATES: ProviderState[] = ['pending', 'authorized', 'settled', 'declined', 'cancelled'];

/** État d'un paiement constaté chez le prestataire, par réponse directe, recherche ou webhook authentifié. */
export interface ProviderObservation {
  providerPaymentId: string;
  state: ProviderState;
  /** Séquence monotone par paiement si le prestataire la garantit, sinon `null`. */
  sequence: number | null;
  amountMinor: number;
  currencyCode: string;
  evidenceRef: string;
}
export interface ProviderWebhook {
  eventId: string;
  version: number;
  accountId: string;
  environment: string;
  occurredAt: string;
  /** Clé d'idempotence que nous avons fournie à la création : seule référence connue après une réponse perdue. */
  reference: string;
  observation: ProviderObservation;
}

/**
 * Prestataire de paiement vu par le checkout. Aucune méthode n'est appelée dans une transaction SQL.
 * `create` et `cancel` sont idempotents sur la clé ; une exception signifie « résultat inconnu ».
 */
export interface PaymentProvider {
  /** Module source des événements reçus, par exemple `payment-simulator`. */
  readonly code: string;
  readonly connectionId: string;
  readonly accountId: string;
  readonly environment: 'simulation' | 'sandbox' | 'production';
  create(key: string, requestDigest: string, request: PaymentRequest): Promise<ProviderObservation>;
  /** `null` : le prestataire affirme n'avoir jamais reçu cette clé. */
  lookup(key: string): Promise<ProviderObservation | null>;
  /** Annule, ou rend l'état définitif déjà atteint. Après une annulation, la clé ne peut plus être réglée. */
  cancel(key: string, request: PaymentRequest): Promise<ProviderObservation>;
  /** Vérifie la signature du corps brut ; `null` si elle est absente, fausse ou si le corps est illisible. */
  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): ProviderWebhook | null;
}

function observation(value: any): ProviderObservation {
  if (!value || typeof value.id !== 'string' || !value.id || !PROVIDER_STATES.includes(value.state) ||
    !Number.isSafeInteger(value.amountMinor) || value.amountMinor < 0 || typeof value.currencyCode !== 'string' ||
    !(value.sequence === null || (Number.isSafeInteger(value.sequence) && value.sequence >= 1))) {
    throw new Error('INVALID_PROVIDER_RESPONSE');
  }
  return {
    providerPaymentId: value.id, state: value.state, sequence: value.sequence, amountMinor: value.amountMinor,
    currencyCode: value.currencyCode, evidenceRef: `${SIMULATOR_CODE}:${value.id}:${value.sequence ?? value.state}`,
  };
}

export const SIMULATOR_CODE = 'payment-simulator';
export const SIMULATOR_SIGNATURE_HEADER = 'x-simulator-signature';

/**
 * Client du simulateur local déterministe. Il ne joint que `127.0.0.1`, refuse les redirections et
 * ne valide aucun fournisseur réel : le parcours reste « Non testé avec le fournisseur ».
 */
export class SimulatorPaymentProvider implements PaymentProvider {
  readonly code = SIMULATOR_CODE;
  readonly environment = 'simulation' as const;
  readonly connectionId: string;
  readonly accountId: string;
  private readonly origin: string;
  private readonly secret: string;
  private readonly timeoutMs: number;

  constructor(options: { origin: string; accountId: string; webhookSecret: string; connectionId?: string; timeoutMs?: number }) {
    const url = new URL(options.origin);
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new Error('LOCAL_SIMULATOR_REQUIRED');
    }
    if (!options.accountId || options.webhookSecret.length < 32) throw new Error('SIMULATOR_CONFIGURATION_REQUIRED');
    this.origin = url.origin;
    this.accountId = options.accountId;
    this.secret = options.webhookSecret;
    this.connectionId = options.connectionId ?? `${SIMULATOR_CODE}:${options.accountId}`;
    this.timeoutMs = options.timeoutMs ?? 3000;
  }

  private async request(path: string, body?: unknown): Promise<ProviderObservation | null> {
    const response = await fetch(this.origin + path, {
      method: body === undefined ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(this.timeoutMs),
      ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`PROVIDER_UNAVAILABLE_${response.status}`);
    return observation(await response.json());
  }
  private path(key: string) { return `/payments/${encodeURIComponent(this.accountId)}/${encodeURIComponent(key)}`; }

  async create(key: string, requestDigest: string, request: PaymentRequest) {
    const result = await this.request('/payments', { accountId: this.accountId, key, requestDigest, ...request });
    if (!result) throw new Error('UNKNOWN_PROVIDER_RESULT');
    return result;
  }
  lookup(key: string) { return this.request(this.path(key)); }
  async cancel(key: string, request: PaymentRequest) {
    // Le montant accompagne l'annulation : une clé jamais reçue est alors fermée pour ce montant.
    const result = await this.request(`${this.path(key)}/cancel`, { amountMinor: request.amountMinor, currencyCode: request.currencyCode });
    if (!result) throw new Error('UNKNOWN_PROVIDER_RESULT');
    return result;
  }

  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): ProviderWebhook | null {
    const header = headers[SIMULATOR_SIGNATURE_HEADER];
    const match = typeof header === 'string' ? /^t=(\d{1,15}),v1=([0-9a-f]{64})$/.exec(header) : null;
    if (!match) return null;
    const expected = createHmac('sha256', this.secret).update(`${match[1]}.`).update(rawBody).digest();
    if (!timingSafeEqual(expected, Buffer.from(match[2], 'hex'))) return null;
    try {
      const body = JSON.parse(rawBody.toString('utf8'));
      if (typeof body.id !== 'string' || !body.id || body.type !== 'payment.updated' || !Number.isSafeInteger(body.version) ||
        typeof body.accountId !== 'string' || typeof body.environment !== 'string' || typeof body.payment?.key !== 'string' ||
        typeof body.occurredAt !== 'string' || Number.isNaN(Date.parse(body.occurredAt))) return null;
      return {
        eventId: body.id, version: body.version, accountId: body.accountId, environment: body.environment,
        occurredAt: new Date(body.occurredAt).toISOString(), reference: body.payment.key,
        observation: observation({ ...body.payment, sequence: body.sequence ?? null }),
      };
    } catch { return null; }
  }
}
