import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { fail } from '../content/document';

/** Short-lived, signed permission to render one page version privately.
 * It carries no content: every redemption reloads the page and re-checks the issuer's rights. */
export interface PreviewGrant {
  id: string;
  pageId: string;
  version: number;
  channelId: string;
  userId: string;
  revision: number;
  expiresAt: number; // Unix seconds
}

const prefix = 'sfp1';
const fields = ['id', 'pageId', 'version', 'channelId', 'userId', 'revision', 'expiresAt'] as const;
const integer = /^[1-9][0-9]{0,9}$/;

function mac(secret: string, payload: string) {
  return createHmac('sha256', secret).update(`${prefix}.${payload}`).digest();
}

export function assertSecret(secret: string | undefined): asserts secret is string {
  if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32) fail('PREVIEW_UNAVAILABLE', 'Aperçu privé non configuré sur ce serveur.');
}

export function signGrant(secret: string, input: Omit<PreviewGrant, 'id'>): { token: string; grant: PreviewGrant } {
  const grant: PreviewGrant = { id: randomBytes(16).toString('hex'), ...input };
  const payload = Buffer.from(JSON.stringify(grant)).toString('base64url');
  return { token: `${prefix}.${payload}.${mac(secret, payload).toString('base64url')}`, grant };
}

/** Rejects any token whose signature, shape or expiry is not exact. */
export function verifyGrant(secret: string, token: unknown, nowSeconds: number): PreviewGrant {
  const invalid = () => fail('PREVIEW_INVALID', 'Aperçu privé invalide. Ouvrez-le depuis l’administration.');
  if (typeof token !== 'string' || token.length > 1024) return invalid();
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== prefix || !/^[A-Za-z0-9_-]+$/.test(parts[1]) || !/^[A-Za-z0-9_-]{43}$/.test(parts[2])) return invalid();
  const expected = mac(secret, parts[1]);
  const given = Buffer.from(parts[2], 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return invalid();
  let value: Record<string, unknown>;
  try { value = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); } catch { return invalid(); }
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== fields.length ||
    fields.some(key => !Object.hasOwn(value, key))) return invalid();
  const { id, pageId, version, channelId, userId, revision, expiresAt } = value;
  if (typeof id !== 'string' || !/^[0-9a-f]{32}$/.test(id) || typeof pageId !== 'string' || !integer.test(pageId) ||
    typeof channelId !== 'string' || !integer.test(channelId) || typeof userId !== 'string' || !integer.test(userId) ||
    !Number.isInteger(version) || (version as number) < 1 || !Number.isInteger(revision) || (revision as number) < 1 ||
    !Number.isInteger(expiresAt)) return invalid();
  if ((expiresAt as number) <= nowSeconds) fail('PREVIEW_EXPIRED', 'Aperçu privé expiré. Préparez-en un nouveau depuis l’administration.');
  return value as unknown as PreviewGrant;
}
