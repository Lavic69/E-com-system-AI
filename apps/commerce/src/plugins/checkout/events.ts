import type { Event, Money } from '../operations/contracts';
import { ACTIVE_RESERVATION_STATES } from './checkout-reservation.entity';

/**
 * Événements durables du checkout, écrits dans le journal de sortie S12 avec le changement métier.
 * Ce module est le contrat remis à S22 : source, types, version et forme des charges utiles.
 */
export const CHECKOUT_EVENT_SOURCE = { kind: 'server', module: 'checkout', accountId: null } as const;
export const CHECKOUT_PAYLOAD_VERSION = 1;
export const CHECKOUT_EVENTS = {
  /** Agrégat `PaymentAttempt`, séquence = révision de la tentative, sans trou. */
  paymentUpdated: 'checkout.payment.updated',
  /** Agrégat `Order`, séquence 1 : émis une seule fois, dans la transaction qui fait sortir la commande payée de `ArrangingPayment`. */
  orderConfirmed: 'checkout.order.confirmed',
  /** Agrégat `Order`, séquence 2 : le transport local a accusé réception du message de confirmation. */
  confirmationSent: 'checkout.confirmation.sent',
} as const;

/** Consommateur S12 des webhooks du prestataire de paiement (réception dédupliquée dans `s12_inbox`). */
export const PAYMENT_CONSUMER_ID = 'checkout-payment-v1';
/** Type des événements du prestataire, tel que l'exemple `event_settled` de S02. */
export const PROVIDER_EVENT_TYPE = 'commerce.payment.observed';
export const PROVIDER_PAYLOAD_VERSION = 1;

const ATTEMPT_STATES = ['prepared', 'submitted', 'pending', 'authorized', 'settled', 'declined', 'cancel_pending', 'cancelled', 'unknown'];
const RESERVATION_STATES = [...ACTIVE_RESERVATION_STATES, 'confirmed', 'expired', 'released'];
const OBSERVED_STATES = ['pending', 'authorized', 'settled', 'declined', 'cancelled'];

const text = (value: unknown) => typeof value === 'string' && value.length >= 1 && value.length <= 160;
const nullableText = (value: unknown) => value === null || text(value);
const minor = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= 2147483647;
const money = (value: unknown): value is Money => exact(value, ['currency', 'minor', 'scale']) && minor(value.minor) &&
  (value.currency === 'EUR' || value.currency === 'USD') && value.scale === 2;
const instant = (value: unknown) => typeof value === 'string' && /Z$/.test(value) && !Number.isNaN(Date.parse(value));
function exact(value: unknown, keys: string[]): value is Record<string, any> {
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).sort().join() === [...keys].sort().join();
}
const amounts = (value: unknown, extra: string[] = []): value is Record<string, any> => exact(value, ['netMinor', 'taxMinor', 'totalMinor', ...extra]) &&
  minor(value.netMinor) && minor(value.taxMinor) && value.netMinor + value.taxMinor === value.totalMinor;

export const checkoutPayloads: Record<string, (payload: unknown) => boolean> = {
  [CHECKOUT_EVENTS.paymentUpdated]: p => exact(p, ['attemptId', 'orderId', 'orderCode', 'state', 'amount', 'reservationId', 'reservationState',
    'providerPaymentId', 'vendurePaymentId', 'incident']) && text(p.attemptId) && text(p.orderId) && text(p.orderCode) &&
    ATTEMPT_STATES.includes(p.state) && money(p.amount) && text(p.reservationId) && RESERVATION_STATES.includes(p.reservationState) &&
    nullableText(p.providerPaymentId) && nullableText(p.vendurePaymentId) && nullableText(p.incident) &&
    // Un règlement n'est annoncé qu'avec le paiement du moteur : jamais sur la seule parole du prestataire.
    (p.state !== 'settled' || (text(p.vendurePaymentId) && text(p.providerPaymentId))),
  [CHECKOUT_EVENTS.orderConfirmed]: p => exact(p, ['orderId', 'orderCode', 'orderState', 'attemptId', 'vendurePaymentId', 'confirmedAt', 'total', 'netMinor',
    'taxMinor', 'shippingCountryCode', 'customerRef', 'lines', 'shipping']) && text(p.orderId) && text(p.orderCode) &&
    (p.orderState === 'PaymentSettled' || p.orderState === 'PaymentAuthorized') && nullableText(p.attemptId) && text(p.vendurePaymentId) && instant(p.confirmedAt) && money(p.total) && minor(p.netMinor) && minor(p.taxMinor) &&
    p.netMinor + p.taxMinor === p.total.minor && /^[A-Z]{2}$/.test(p.shippingCountryCode) && /^customer:.{1,150}$/.test(p.customerRef) &&
    Array.isArray(p.lines) && p.lines.length >= 1 && p.lines.every((line: unknown) =>
      amounts(line, ['orderLineId', 'productVariantId', 'sku', 'quantity']) && text(line.orderLineId) && text(line.productVariantId) &&
      typeof line.sku === 'string' && Number.isSafeInteger(line.quantity) && line.quantity >= 1) &&
    amounts(p.shipping),
  [CHECKOUT_EVENTS.confirmationSent]: p => exact(p, ['orderId', 'orderCode', 'notificationId', 'kind', 'evidenceRef']) && text(p.orderId) &&
    text(p.orderCode) && text(p.notificationId) && p.kind === 'order_confirmation' && text(p.evidenceRef),
};

/**
 * Contrôle complet d'un événement du checkout : source, type, version, agrégat et charge utile.
 * À utiliser dans `accepts` et `validatePayload` du consommateur S22 ; appliqué ici avant toute écriture.
 */
export function isCheckoutEvent(event: Event): boolean {
  const check = checkoutPayloads[event.type];
  const aggregate = event.type === CHECKOUT_EVENTS.paymentUpdated ? 'PaymentAttempt' : 'Order';
  return !!check && event.source.kind === 'server' && event.source.module === CHECKOUT_EVENT_SOURCE.module &&
    event.source.accountId === null && event.payloadVersion === CHECKOUT_PAYLOAD_VERSION && event.aggregate.kind === aggregate &&
    event.sequence !== null && check(event.payload);
}

export function checkoutEvent(input: {
  shopId: string; channelId: string; languageCode: string; currencyCode: string; type: string;
  aggregate: { kind: 'PaymentAttempt' | 'Order'; id: string }; sequence: number; orderCode: string; causationId?: string | null;
  payload: Record<string, unknown>;
}): Event {
  const now = new Date().toISOString();
  const key = `checkout:${input.aggregate.kind}:${input.aggregate.id}:${input.sequence}`;
  const event: Event = {
    eventId: key, schemaVersion: 1, type: input.type, payloadVersion: CHECKOUT_PAYLOAD_VERSION,
    scope: { shopId: input.shopId, marketId: `vendure-channel:${input.channelId}`, channelId: input.channelId,
      languageCode: input.languageCode, currencyCode: input.currencyCode as 'EUR' | 'USD' },
    source: { ...CHECKOUT_EVENT_SOURCE, sourceEventId: key },
    deduplicationKey: key, occurredAt: now, receivedAt: now, recordedAt: now,
    aggregate: { shopId: input.shopId, kind: input.aggregate.kind, id: input.aggregate.id },
    sequence: input.sequence, correlationId: `checkout:${input.orderCode}`, causationId: input.causationId ?? null,
    payload: input.payload,
  };
  if (!isCheckoutEvent(event)) throw new Error(`CHECKOUT_EVENT_INVALID:${input.type}`);
  return event;
}

/** Charge utile d'un webhook du prestataire, une fois traduit dans l'enveloppe commune. */
export function isProviderPayload(payload: unknown): payload is { paymentId: string; reference: string; observedState: string; amount: Money } {
  return exact(payload, ['paymentId', 'reference', 'observedState', 'amount']) && text(payload.paymentId) && text(payload.reference) &&
    OBSERVED_STATES.includes(payload.observedState) && money(payload.amount);
}
