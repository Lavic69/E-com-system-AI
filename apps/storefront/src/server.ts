import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { ApiError, readProducts, redeemPreview } from './api.ts';
import { renderState, renderView } from './preview.ts';
import { loadTheme, type ThemeIdentity } from './theme/identity.ts';
import { buildView } from './view.ts';

export interface StorefrontOptions {
  apiUrl: string;
  /** Origins allowed to embed the private preview (the administration). */
  frameAncestors: string[];
}

const grantPattern = /^sfp1\.[A-Za-z0-9_-]{1,900}\.[A-Za-z0-9_-]{43}$/;
const grantIdPattern = /^[0-9a-f]{32}$/;
const states: Record<string, [number, string, string[]]> = {
  PREVIEW_INVALID: [403, 'Aperçu refusé', ['Ce lien d’aperçu n’est pas valide.', 'Ouvrez le rendu depuis la page concernée dans l’administration.']],
  PREVIEW_EXPIRED: [410, 'Aperçu expiré', ['Ce lien d’aperçu a expiré.', 'Préparez un nouveau rendu depuis l’administration.']],
  FORBIDDEN: [403, 'Accès retiré', ['Le compte qui a préparé cet aperçu ne peut plus consulter cette page dans ce canal.']],
  CONTENT_NOT_FOUND: [404, 'Page introuvable', ['Cette page ou cette version n’existe plus dans ce canal.']],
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

export function createStorefront(options: StorefrontOptions, theme: ThemeIdentity = loadTheme()): Server {
  const api = new URL(options.apiUrl).origin;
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

  async function render(response: ServerResponse, grant: string, expectedId?: string) {
    const payload = await redeemPreview(options.apiUrl, grant);
    if (expectedId && payload.grantId !== expectedId) throw new ApiError('PREVIEW_INVALID', 'Aperçu inattendu.');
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
      response.end(JSON.stringify({ status: 'ok', theme: { id: theme.id, digest: theme.digest, contentSchemas: theme.contentSchemas } }));
      return;
    }
    if (url.pathname === theme.cssPath) {
      response.writeHead(200, { ...security, 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=31536000, immutable' });
      response.end(theme.css); return;
    }
    if (url.pathname === '/apercu') {
      const grant = url.searchParams.get('grant') ?? '';
      if (!grantPattern.test(grant)) { fail(response, new ApiError('PREVIEW_INVALID', 'Format.')); return; }
      // Validate before storing; then move the grant out of the URL (history, logs, referrer).
      const payload = await redeemPreview(options.apiUrl, grant);
      const maxAge = Math.max(0, Math.floor((new Date(payload.expiresAt).getTime() - Date.now()) / 1000));
      send(response, 303, '', { ...privateHeaders, location: `/apercu/${payload.grantId}`,
        'set-cookie': `sfp_${payload.grantId}=${grant}; Path=/apercu/${payload.grantId}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax` });
      return;
    }
    const match = /^\/apercu\/([0-9a-f]{32})$/.exec(url.pathname);
    if (match && grantIdPattern.test(match[1])) {
      const grant = cookies(request).get(`sfp_${match[1]}`);
      if (!grant || !grantPattern.test(grant)) {
        send(response, 401, renderState(theme, 'PREVIEW_REQUIRED', 'Aperçu privé', ['Cet aperçu n’est accessible qu’au compte qui l’a préparé, depuis l’administration.']), privateHeaders);
        return;
      }
      await render(response, grant, match[1]);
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
  const frameAncestors = (process.env.STOREFRONT_FRAME_ANCESTORS ?? '').split(',').map(value => value.trim()).filter(Boolean);
  const theme = loadTheme();
  const server = createStorefront({ apiUrl, frameAncestors }, theme);
  server.listen(port, host, () => {
    console.log(`Storefront ${theme.id} sur http://${host}:${port}`);
    process.send?.({ ready: true, port, theme: theme.id });
  });
  const stop = () => server.close(() => process.exit(0));
  process.once('SIGTERM', stop); process.once('SIGINT', stop);
  process.once('disconnect', stop);
}

if (import.meta.main) main();
