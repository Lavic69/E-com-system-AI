import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { ApiError, readProducts, redeemPreview } from './api.ts';
import { renderState, renderView } from './preview.ts';
import { loadTheme, type ThemeIdentity } from './theme/identity.ts';
import { buildView } from './view.ts';

export interface StorefrontOptions {
  apiUrl: string;
  /** API origin as the merchant's browser reaches it (where the administration session cookie lives). Defaults to apiUrl. */
  publicApiUrl?: string;
  /** Origins allowed to embed the private preview (the administration). */
  frameAncestors: string[];
}

const grantPattern = /^sfp1\.[A-Za-z0-9_-]{1,900}\.[A-Za-z0-9_-]{43}$/;
const grantIdPattern = /^[0-9a-f]{32}$/;
const codePattern = /^sfb1\.[A-Za-z0-9_-]{1,600}\.[A-Za-z0-9_-]{43}$/;
const noncePattern = /^[A-Za-z0-9_-]{43}$/;
const states: Record<string, [number, string, string[]]> = {
  PREVIEW_INVALID: [403, 'Aperçu refusé', ['Ce lien d’aperçu n’est pas valide.', 'Ouvrez le rendu depuis la page concernée dans l’administration.']],
  PREVIEW_EXPIRED: [410, 'Aperçu expiré', ['Ce lien d’aperçu a expiré.', 'Préparez un nouveau rendu depuis l’administration.']],
  PREVIEW_REQUIRED: [401, 'Aperçu privé', ['Cet aperçu ne s’ouvre que depuis l’administration, dans un navigateur connecté au compte qui l’a préparé.']],
  PREVIEW_LOGIN_REQUIRED: [401, 'Connexion requise', ['Ce navigateur n’est pas connecté à l’administration.', 'Connectez-vous avec le compte qui a préparé l’aperçu, puis rouvrez-le depuis la page concernée.']],
  PREVIEW_OTHER_ACCOUNT: [403, 'Aperçu d’un autre compte', ['Cet aperçu a été préparé par un autre compte. Préparez le vôtre depuis l’administration.']],
  PREVIEW_SESSION_REQUIRED: [401, 'Aperçu privé', ['Cet aperçu n’est pas lié à votre session d’administration. Rouvrez-le depuis l’administration.']],
  PREVIEW_SESSION_ENDED: [401, 'Session terminée', ['La session d’administration qui a ouvert cet aperçu est terminée.', 'Reconnectez-vous puis préparez un nouveau rendu.']],
  FORBIDDEN: [403, 'Accès retiré', ['Le compte qui a préparé cet aperçu ne peut plus consulter cette page dans ce canal.']],
  CONTENT_NOT_FOUND: [404, 'Contenu introuvable', ['Cette page, cet article ou cette version n’existe plus dans ce canal.']],
  PREVIEW_UNAVAILABLE: [503, 'Aperçu indisponible', ['L’aperçu privé n’est pas configuré sur le serveur commerce.']],
  API_UNAVAILABLE: [503, 'Catalogue injoignable', ['Le serveur commerce ne répond pas. Aucun prix ni stock ne peut être affiché.', 'Réessayez dans un instant.']],
};

function cookies(request: IncomingMessage) {
  const result = new Map<string, string>();
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0) result.set(part.slice(0, index).trim(), part.slice(index + 1).trim());
  }
  return result;
}

/** Unverified claims, only used to name the cookies and refuse early; the API verifies the signature. */
function readClaims(grant: string): { id: string; expiresAt: number } | null {
  try {
    const value = JSON.parse(Buffer.from(grant.split('.')[1], 'base64url').toString('utf8')) as { id?: unknown; expiresAt?: unknown };
    return typeof value.id === 'string' && grantIdPattern.test(value.id) && Number.isInteger(value.expiresAt) ? { id: value.id, expiresAt: value.expiresAt as number } : null;
  } catch { return null; }
}

export function createStorefront(options: StorefrontOptions, theme: ThemeIdentity = loadTheme()): Server {
  const api = new URL(options.apiUrl).origin;
  const publicApi = new URL(options.publicApiUrl ?? options.apiUrl).origin;
  const ancestors = options.frameAncestors.length ? options.frameAncestors.map(origin => new URL(origin).origin).join(' ') : "'none'";
  const security = {
    'content-security-policy': `default-src 'none'; style-src 'self'; img-src ${api}; base-uri 'none'; form-action 'none'; frame-ancestors ${ancestors}`,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'x-theme-version': theme.id,
  };
  const privateHeaders = { ...security, 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow', vary: 'Cookie' };

  function send(response: ServerResponse, status: number, body: string, headers: Record<string, string | string[]>) {
    response.writeHead(status, { 'content-type': 'text/html; charset=utf-8', ...headers });
    response.end(body);
  }
  function fail(response: ServerResponse, error: unknown) {
    const code = error instanceof ApiError ? error.code : 'API_UNAVAILABLE';
    const [status, title, lines] = states[code] ?? [502, 'Aperçu impossible', ['Le serveur commerce a refusé la requête.']];
    send(response, status, renderState(theme, code, title, lines), privateHeaders);
  }

  function refuse(response: ServerResponse, code: string) { fail(response, new ApiError(code, code)); }

  async function render(response: ServerResponse, grant: string, code: string, nonce: string, expectedId: string) {
    const payload = await redeemPreview(options.apiUrl, grant, code, nonce);
    if (payload.grantId !== expectedId) throw new ApiError('PREVIEW_INVALID', 'Aperçu inattendu.');
    const productIds = payload.state === 'ready' && payload.version
      ? payload.references.filter(reference => reference.kind === 'product' && reference.state === 'present').map(reference => reference.id) : [];
    const products = await readProducts(options.apiUrl, payload.channel.token, payload.page.languageCode, productIds);
    const view = buildView(payload, products, theme);
    const status = view.kind === 'page' ? 200 : view.kind === 'stale' ? 409 : 422;
    send(response, status, renderView(view, theme), privateHeaders);
  }

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? '/', 'http://storefront.local');
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { ...security, allow: 'GET, HEAD' }); response.end(); return;
    }
    if (url.pathname === '/health') {
      response.writeHead(200, { ...security, 'content-type': 'application/json', 'cache-control': 'no-store' });
      response.end(JSON.stringify({ status: 'ok', theme: { id: theme.id, digest: theme.digest, contentSchemas: theme.contentSchemas, settingsSchemas: theme.settingsSchemas } }));
      return;
    }
    if (url.pathname === theme.cssPath) {
      response.writeHead(200, { ...security, 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=31536000, immutable' });
      response.end(theme.css); return;
    }
    if (url.pathname === '/apercu') {
      // Step 1. The link alone proves nothing: keep a nonce in this browser, then ask the API origin to
      // confirm that this browser holds the issuer's administration session.
      const grant = url.searchParams.get('grant') ?? '';
      const claims = grantPattern.test(grant) ? readClaims(grant) : null;
      if (!claims) { refuse(response, 'PREVIEW_INVALID'); return; }
      const remaining = claims.expiresAt - Math.floor(Date.now() / 1000);
      if (remaining <= 0) { refuse(response, 'PREVIEW_EXPIRED'); return; }
      const nonce = randomBytes(32).toString('base64url');
      const authorize = new URL('/storefront-preview/authorize', publicApi);
      authorize.searchParams.set('grant', grant);
      authorize.searchParams.set('challenge', createHash('sha256').update(nonce).digest('base64url'));
      send(response, 303, '', { ...privateHeaders, location: authorize.toString(),
        'set-cookie': `sfp_n_${claims.id}=${nonce}~${grant}; Path=/apercu/${claims.id}; Max-Age=${Math.min(300, remaining)}; HttpOnly; SameSite=Lax` });
      return;
    }
    if (url.pathname === '/apercu/refus') {
      // Step 2, refused by the API (no session, other account, invalid or expired link). Only known codes are shown.
      const code = url.searchParams.get('erreur') ?? '';
      refuse(response, /^PREVIEW_[A-Z_]{1,40}$/.test(code) && states[code] ? code : 'PREVIEW_INVALID');
      return;
    }
    const back = /^\/apercu\/([0-9a-f]{32})\/retour$/.exec(url.pathname);
    if (back) {
      // Step 3. The binding code is worthless without the nonce this browser kept at step 1.
      const id = back[1];
      const [nonce, grant] = (cookies(request).get(`sfp_n_${id}`) ?? '').split('~');
      const code = url.searchParams.get('code') ?? '';
      if (!nonce || !grant || !noncePattern.test(nonce) || !grantPattern.test(grant)) { refuse(response, 'PREVIEW_REQUIRED'); return; }
      if (!codePattern.test(code)) { refuse(response, 'PREVIEW_SESSION_REQUIRED'); return; }
      const payload = await redeemPreview(options.apiUrl, grant, code, nonce);
      if (payload.grantId !== id) throw new ApiError('PREVIEW_INVALID', 'Aperçu inattendu.');
      const maxAge = Math.max(0, Math.floor((new Date(payload.expiresAt).getTime() - Date.now()) / 1000));
      send(response, 303, '', { ...privateHeaders, location: `/apercu/${id}`, 'set-cookie': [
        `sfp_${id}=${grant}~${code}~${nonce}; Path=/apercu/${id}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax`,
        `sfp_n_${id}=; Path=/apercu/${id}; Max-Age=0; HttpOnly; SameSite=Lax`,
      ] });
      return;
    }
    const match = /^\/apercu\/([0-9a-f]{32})$/.exec(url.pathname);
    if (match && grantIdPattern.test(match[1])) {
      // Step 4, every rendering: grant + binding + nonce, the API re-checks the session and the rights.
      const [grant, code, nonce] = (cookies(request).get(`sfp_${match[1]}`) ?? '').split('~');
      if (!grant || !code || !nonce || !grantPattern.test(grant) || !codePattern.test(code) || !noncePattern.test(nonce)) {
        refuse(response, 'PREVIEW_REQUIRED'); return;
      }
      await render(response, grant, code, nonce, match[1]);
      return;
    }
    // Publication arrives with the next milestone: nothing is public yet, drafts never are.
    send(response, 404, renderState(theme, 'NOT_PUBLISHED', 'Page non publiée', ['Aucune version de cette boutique n’est publiée.']),
      { ...security, 'cache-control': 'no-store', 'x-robots-tag': 'noindex' });
  }

  return createServer((request, response) => {
    handle(request, response).catch(error => {
      if (!(error instanceof ApiError)) console.error('storefront:', error instanceof Error ? error.message : error);
      if (!response.headersSent) fail(response, error); else response.end();
    });
  });
}

function main() {
  const apiUrl = process.env.STOREFRONT_API_URL;
  if (!apiUrl) throw new Error('STOREFRONT_API_URL est requis (ex. http://127.0.0.1:4102).');
  const port = Number(process.env.STOREFRONT_PORT ?? 3102);
  const host = process.env.STOREFRONT_HOST ?? '127.0.0.1';
  const publicApiUrl = process.env.STOREFRONT_PUBLIC_API_URL || undefined;
  const frameAncestors = (process.env.STOREFRONT_FRAME_ANCESTORS ?? '').split(',').map(value => value.trim()).filter(Boolean);
  const theme = loadTheme();
  const server = createStorefront({ apiUrl, publicApiUrl, frameAncestors }, theme);
  server.listen(port, host, () => {
    console.log(`Storefront ${theme.id} sur http://${host}:${port}`);
    process.send?.({ ready: true, port, theme: theme.id });
  });
  const stop = () => server.close(() => process.exit(0));
  process.once('SIGTERM', stop); process.once('SIGINT', stop);
  process.once('disconnect', stop);
}

if (import.meta.main) main();
