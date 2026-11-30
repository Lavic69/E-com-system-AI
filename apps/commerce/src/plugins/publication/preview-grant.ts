import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { fail } from '../content/document';

/** Short-lived, signed permission to render one page version privately.
 * It carries no content and is NOT enough on its own: it must be bound to the issuer's live
 * administration session (see PreviewBinding) before anything is rendered. */
export interface PreviewGrant {
  id: string;
  /** `page`: an S11 page version; `article`: a blog article version, rendered in `languageCode`;
   * `artifact`: a built site artifact (`pageId` is the artifact id), published or not. */
  kind: 'page' | 'article' | 'artifact';
  pageId: string;
  languageCode: string;
  version: number;
  channelId: string;
  userId: string;
  revision: number;
  expiresAt: number; // Unix seconds
}

/** Proof, issued by the API to a browser holding the issuer's administration session cookie,
 * that this browser opened the grant. It is tied to a nonce kept in the browser's storefront
 * cookie (only its hash travels) and to the administration session, re-checked at every rendering. */
export interface PreviewBinding {
  grantId: string;
  sessionId: string;
  userId: string;
  challenge: string; // base64url SHA-256 of the browser nonce
  expiresAt: number;
}

const integer = /^[1-9][0-9]{0,9}$/;
const b64 = /^[A-Za-z0-9_-]+$/;
const hex32 = /^[0-9a-f]{32}$/;
export const challengePattern = /^[A-Za-z0-9_-]{43}$/;

function mac(secret: string, prefix: string, payload: string) {
  return createHmac('sha256', secret).update(`${prefix}.${payload}`).digest();
}

export function assertSecret(secret: string | undefined): asserts secret is string {
  if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32) fail('PREVIEW_UNAVAILABLE', 'Aperçu privé non configuré sur ce serveur.');
}

function sign(secret: string, prefix: string, value: object) {
  const payload = Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${prefix}.${payload}.${mac(secret, prefix, payload).toString('base64url')}`;
}

/** Signature and exact key set; returns the decoded object or null. */
function open(secret: string, prefix: string, token: unknown, keys: readonly string[]): Record<string, unknown> | null {
  if (typeof token !== 'string' || token.length > 1024) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== prefix || !b64.test(parts[1]) || !/^[A-Za-z0-9_-]{43}$/.test(parts[2])) return null;
  const expected = mac(secret, prefix, parts[1]);
  const given = Buffer.from(parts[2], 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  let value: unknown;
  try { value = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); } catch { return null; }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length !== keys.length || keys.some(key => !Object.hasOwn(record, key))) return null;
  return record;
}

const grantKeys = ['id', 'kind', 'pageId', 'languageCode', 'version', 'channelId', 'userId', 'revision', 'expiresAt'] as const;
const bindingKeys = ['grantId', 'sessionId', 'userId', 'challenge', 'expiresAt'] as const;

export function signGrant(secret: string, input: Omit<PreviewGrant, 'id'>): { token: string; grant: PreviewGrant } {
  const grant: PreviewGrant = { id: randomBytes(16).toString('hex'), ...input };
  return { token: sign(secret, 'sfp1', grant), grant };
}

/** Rejects any token whose signature, shape or expiry is not exact. */
export function verifyGrant(secret: string, token: unknown, nowSeconds: number): PreviewGrant {
  const invalid = () => fail('PREVIEW_INVALID', 'Aperçu privé invalide. Ouvrez-le depuis l’administration.');
  const value = open(secret, 'sfp1', token, grantKeys);
  if (!value) return invalid();
  const { id, kind, pageId, languageCode, version, channelId, userId, revision, expiresAt } = value;
  if (typeof id !== 'string' || !hex32.test(id) || (kind !== 'page' && kind !== 'article' && kind !== 'artifact') ||
    typeof languageCode !== 'string' || !/^[a-z]{2}(?:_[A-Z]{2})?$/.test(languageCode) ||
    typeof pageId !== 'string' || !integer.test(pageId) ||
    typeof channelId !== 'string' || !integer.test(channelId) || typeof userId !== 'string' || !integer.test(userId) ||
    !Number.isInteger(version) || (version as number) < 1 || !Number.isInteger(revision) || (revision as number) < 1 ||
    !Number.isInteger(expiresAt)) return invalid();
  if ((expiresAt as number) <= nowSeconds) fail('PREVIEW_EXPIRED', 'Aperçu privé expiré. Préparez-en un nouveau depuis l’administration.');
  return value as unknown as PreviewGrant;
}

export function signBinding(secret: string, binding: PreviewBinding): string {
  return sign(secret, 'sfb1', binding);
}

/** The binding must be signed, name this grant and its issuer, and match the nonce the browser presents. */
export function verifyBinding(secret: string, token: unknown, grant: PreviewGrant, nonce: unknown, nowSeconds: number): PreviewBinding {
  const refused = () => fail('PREVIEW_SESSION_REQUIRED', 'Aperçu non lié à une session d’administration.');
  const value = open(secret, 'sfb1', token, bindingKeys);
  if (!value || typeof nonce !== 'string' || !challengePattern.test(nonce)) return refused();
  const { grantId, sessionId, userId, challenge, expiresAt } = value;
  if (grantId !== grant.id || userId !== grant.userId || typeof sessionId !== 'string' || !integer.test(sessionId) ||
    typeof challenge !== 'string' || !challengePattern.test(challenge) || !Number.isInteger(expiresAt) || (expiresAt as number) <= nowSeconds) return refused();
  const given = Buffer.from(createHash('sha256').update(nonce).digest('base64url'));
  if (!timingSafeEqual(given, Buffer.from(challenge))) return refused();
  return value as unknown as PreviewBinding;
}
