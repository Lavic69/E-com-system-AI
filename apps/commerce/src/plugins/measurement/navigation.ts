import { createHash } from 'node:crypto';

export const NAVIGATION_STEPS = ['page_view', 'product_view', 'cart_add', 'checkout_start'] as const;
export type NavigationStep = (typeof NAVIGATION_STEPS)[number];
export interface NavigationHit {
  v: 1;
  eventKey: string;
  sessionId: string;
  step: NavigationStep;
}

// Charge version 1 : quatre champs, aucun texte libre, aucune URL, aucun identifiant de client ou de commande.
export function parseNavigationHit(input: unknown): NavigationHit | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const keys = Object.keys(input);
  if (keys.length !== 4 || !['v', 'eventKey', 'sessionId', 'step'].every((key) => keys.includes(key))) return null;
  const { v, eventKey, sessionId, step } = input as Record<string, unknown>;
  if (v !== 1) return null;
  if (typeof eventKey !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(eventKey)) return null;
  if (typeof sessionId !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(sessionId)) return null;
  if (typeof step !== 'string' || !(NAVIGATION_STEPS as readonly string[]).includes(step)) return null;
  return { v, eventKey, sessionId, step: step as NavigationStep };
}

const sha = (parts: string[]) => createHash('sha256').update(JSON.stringify(parts), 'utf8').digest('hex');

// L'identifiant de session du navigateur n'est jamais stocké en clair.
export const sessionUnit = (shopId: string, channelId: string, sessionId: string) =>
  sha(['s22-unit-v1', shopId, channelId, sessionId]).slice(0, 32);
export const hitDigest = (hit: NavigationHit, unit: string) => sha(['s22-hit-v1', String(hit.v), hit.step, unit]);
export const funnelStep = (step: NavigationStep) => (step === 'page_view' ? 'session' : step);
