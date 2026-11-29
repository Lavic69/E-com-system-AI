import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { ApiError, collectNavigation, readProducts, readPublishedArtifact, readPublishedSite, redeemArtifactPreview, redeemPreview } from './api.ts';
import { type CacheDimensions, type KeyFunction, cacheKey, keyFingerprint, RenderCache } from './cache.ts';
import { renderState, renderView } from './preview.ts';
import { handlePurchase, type PurchaseOptions } from './purchase.ts';
import { type Artifact, openArtifact, productsFor, renderPublished, resolveRoute } from './published.ts';
import type { PublishedSite } from './types.ts';
import { codeSchema } from './theme/code.ts';
import { loadTheme, type ThemeIdentity } from './theme/identity.ts';
import { buildView } from './view.ts';

export interface StorefrontOptions {
  apiUrl: string;
  /** API origin as the merchant's browser reaches it (where the administration session cookie lives). Defaults to apiUrl. */
  publicApiUrl?: string;
  /** Origins allowed to embed the private preview (the administration). */
  frameAncestors: string[];
  /** Key of the public rendering cache. Only the tests replace it, to prove they detect mixed partitions. */
  cacheKey?: KeyFunction;
  /** Connects the published shop to the purchase path (S20 checkout). Absent: product blocks announce it as not available yet. */
  checkout?: PurchaseOptions;
  /** Sends the navigation steps of the published shop to the measurement (S22), with a first-party session cookie. */
  measurement?: boolean;
}

const grantPattern = /^sfp1\.[A-Za-z0-9_-]{1,900}\.[A-Za-z0-9_-]{43}$/;
const grantIdPattern = /^[0-9a-f]{32}$/;
const codePattern = /^sfb1\.[A-Za-z0-9_-]{1,600}\.[A-Za-z0-9_-]{43}$/;
const noncePattern = /^[A-Za-z0-9_-]{43}$/;
const marketPattern = /^[a-z0-9][a-z0-9-]{0,62}$/;
const languagePattern = /^[a-z]{2}(?:_[A-Z]{2})?$/;
const reserved = new Set(['apercu', 'health', 'theme', 'theme-code']);
const measurePattern = /^[A-Za-z0-9_-]{32}$/;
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
  PUBLICATION_UNAVAILABLE: [503, 'Aperçu indisponible', ['Ce canal n’est pas un marché publiable.']],
  PUBLICATION_ARTIFACT_NOT_FOUND: [404, 'Artefact introuvable', ['Cet artefact n’existe plus dans ce canal.']],
  ARTIFACT_CORRUPT: [503, 'Version publiée illisible', ['L’artefact reçu ne correspond pas à son empreinte. Rien n’est affiché.']],
  THEME_INCOMPATIBLE: [503, 'Thème incompatible', ['Ce thème ne sait pas rendre le contenu publié. Aucun rendu approximatif n’est produit.']],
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
function readClaims(grant: string): { id: string; expiresAt: number; artifact: boolean } | null {
  try {
    const value = JSON.parse(Buffer.from(grant.split('.')[1], 'base64url').toString('utf8')) as { id?: unknown; expiresAt?: unknown; kind?: unknown };
    return typeof value.id === 'string' && grantIdPattern.test(value.id) && Number.isInteger(value.expiresAt)
      ? { id: value.id, expiresAt: value.expiresAt as number, artifact: value.kind === 'artifact' } : null;
  } catch { return null; }
}

export function createStorefront(options: StorefrontOptions, theme: ThemeIdentity = loadTheme()): Server {
  const api = new URL(options.apiUrl).origin;
  const publicApi = new URL(options.publicApiUrl ?? options.apiUrl).origin;
  const ancestors = options.frameAncestors.length ? options.frameAncestors.map(origin => new URL(origin).origin).join(' ') : "'none'";
  const security = {
    'content-security-policy': `default-src 'none'; style-src 'self'; img-src ${api}; base-uri 'none'; form-action ${options.checkout ? "'self'" : "'none'"}; frame-ancestors ${ancestors}`,
    'x-content-type-options': 'nosniff',
    // With the purchase path, the shop's own forms must be able to name their origin; nothing leaves the shop either way.
    'referrer-policy': options.checkout ? 'same-origin' : 'no-referrer',
    'x-theme-version': theme.id,
  };
  const privateHeaders = { ...security, 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow', vary: 'Cookie' };
  // Public renderings of the published site. Private previews never enter this cache.
  const cache = new RenderCache(options.cacheKey ?? cacheKey);
  const artifacts = new Map<string, Artifact>();
  const lastPublication = new Map<string, string>();
  // Stylesheets of the theme code builds seen in opened artifacts, by digest. Inert text, validated by openArtifact.
  const codeStyles = new Map<string, string>();
  function open(payload: Parameters<typeof openArtifact>[0], digest: string): Artifact {
    const artifact = openArtifact(payload, digest);
    if (artifact.code) {
      codeStyles.delete(artifact.code.cssPath);
      codeStyles.set(artifact.code.cssPath, artifact.code.css);
      if (codeStyles.size > 32) codeStyles.delete(codeStyles.keys().next().value!);
    }
    return artifact;
  }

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

  function notFound(response: ServerResponse, title = 'Page introuvable', line = 'Cette adresse ne fait pas partie de la boutique publiée.') {
    send(response, 404, renderState(theme, 'NOT_FOUND', title, [line]), { ...security, 'cache-control': 'no-store', 'x-robots-tag': 'noindex' });
  }

  /** The artifact the pointer designates, fetched once and checked against its digest. Null: the pointer moved meanwhile. */
  async function currentArtifact(site: PublishedSite): Promise<Artifact | null> {
    const id = `${site.marketId}\n${site.artifactId}`;
    let artifact = artifacts.get(id);
    if (!artifact) {
      const payload = await readPublishedArtifact(options.apiUrl, site.market, site.artifactId);
      if (!payload) return null;
      artifact = open(payload, site.artifactDigest);
      artifacts.set(id, artifact);
    }
    return artifact;
  }

  /**
   * Browser session of the measurement: a random first-party identifier, renewed for 30 minutes at each page.
   * The API only keeps a digest of it. A browser that sends Global Privacy Control is not measured.
   */
  function measured(request: IncomingMessage): { id: string; cookie: string } | null {
    if (!options.measurement || request.headers['sec-gpc'] === '1') return null;
    const current = cookies(request).get('sfm');
    const id = current && measurePattern.test(current) ? current : randomBytes(24).toString('base64url');
    return { id, cookie: `sfm=${id}; Path=/; Max-Age=1800; HttpOnly; SameSite=Lax` };
  }
  /** One navigation step, counted by the API in the market's channel. A failure never breaks the page. */
  async function measure(site: PublishedSite, sessionId: string, step: 'page_view' | 'product_view' | 'cart_add' | 'checkout_start') {
    try { await collectNavigation(options.apiUrl, site.channel.token, { v: 1, eventKey: randomBytes(16).toString('base64url'), sessionId, step }); }
    catch { /* the collection reports its own absence in the administration */ }
  }

  /** `/<market>/<language>/…`: the pointer is read at every request, so a publication or a rollback applies at once. */
  async function published(request: IncomingMessage, response: ServerResponse, market: string, language: string | undefined, rest: string) {
    let site = await readPublishedSite(options.apiUrl, market);
    let artifact = site && await currentArtifact(site);
    if (site && !artifact) { site = await readPublishedSite(options.apiUrl, market); artifact = site && await currentArtifact(site); }
    if (!site || !artifact) { notFound(response, 'Boutique non publiée', 'Aucune version de cette boutique n’est publiée pour ce marché.'); return; }
    if (lastPublication.get(site.marketId) !== site.publicationId) {
      // Publication or rollback seen: drop the renderings and artifacts this market served before.
      cache.invalidate(site.marketId, site.publicationId);
      for (const key of artifacts.keys()) if (key.startsWith(`${site.marketId}\n`) && key !== `${site.marketId}\n${site.artifactId}`) artifacts.delete(key);
      lastPublication.set(site.marketId, site.publicationId);
    }
    if (!language) { send(response, 302, '', { ...security, 'cache-control': 'no-store', location: `/${market}/${site.channel.defaultLanguageCode}` }); return; }
    if (options.checkout && artifact.manifest.channel.languages.includes(language) && (rest === 'commande' || rest.startsWith('commande/'))) {
      // One buyer's order: rendered at each request, outside the public cache.
      const visitor = measured(request);
      await handlePurchase({ request, response, apiUrl: options.apiUrl, site, market, language, path: rest.slice('commande/'.length), theme, headers: privateHeaders, options: options.checkout,
        measure: async step => { if (visitor) await measure(site, visitor.id, step); } });
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405, { ...security, allow: 'GET, HEAD' }); response.end(); return; }
    const route = resolveRoute(artifact.manifest, language, rest);
    if (!route) { notFound(response); return; }
    // The cookie travels in the headers of this response only; the cached body is the same for every visitor.
    const visitor = measured(request);
    if (visitor) await measure(site, visitor.id, route.kind === 'product' ? 'product_view' : 'page_view');
    const dimensions: CacheDimensions = {
      shopId: site.shopId, marketId: site.marketId, channelId: site.channelId, languageCode: language, currencyCode: site.channel.defaultCurrencyCode,
      publicationId: site.publicationId, artifactId: site.artifactId, pageId: route.pageId, pageVersion: route.pageVersion,
      experimentId: 'none', experimentVersion: 'none', variantId: 'none', audiencePartition: 'public', catalogRevision: site.catalogRevision, themeId: theme.id,
    };
    const headers = { ...security, ...(visitor ? { 'set-cookie': visitor.cookie } : {}), 'cache-control': 'no-cache', 'x-publication': site.publicationId, 'x-artifact': site.artifactId,
      'x-cache-partition': `${site.marketId} ${language} ${site.channel.defaultCurrencyCode}`, 'x-cache-key': keyFingerprint(cache.keyOf(dimensions)) };
    const cached = cache.get(dimensions);
    if (cached !== undefined) { send(response, 200, cached, { ...headers, 'x-cache': 'HIT' }); return; }
    const products = await readProducts(options.apiUrl, site.channel.token, language, productsFor(artifact.manifest, route, language));
    const html = renderPublished({ artifact, route, language, products, theme, base: `/${market}`, checkout: !!options.checkout });
    if (html === null) { notFound(response); return; }
    cache.set(dimensions, html);
    send(response, 200, html, { ...headers, 'x-cache': 'MISS' });
  }

  /** Private rendering of an artifact, published or not: session re-checked by the API, nothing cached. */
  async function artifactPreview(response: ServerResponse, grant: string, code: string, nonce: string, id: string, language: string | undefined, rest: string) {
    const payload = await redeemArtifactPreview(options.apiUrl, grant, code, nonce);
    if (payload.grantId !== id) throw new ApiError('PREVIEW_INVALID', 'Aperçu inattendu.');
    const artifact = open(payload.artifact, payload.site.artifactDigest);
    const base = `/apercu/${id}/site`;
    if (!language) { send(response, 303, '', { ...privateHeaders, location: `${base}/${payload.site.channel.defaultLanguageCode}` }); return; }
    const route = resolveRoute(artifact.manifest, language, rest);
    const products = route ? await readProducts(options.apiUrl, payload.site.channel.token, language, productsFor(artifact.manifest, route, language)) : new Map();
    const html = route && renderPublished({ artifact, route, language, products, theme, base,
      banner: payload.published ? 'Aperçu privé · artefact publié' : 'Aperçu privé · artefact non publié' });
    if (!html) { send(response, 404, renderState(theme, 'NOT_FOUND', 'Page introuvable', ['Cette adresse ne fait pas partie de cet artefact.']), privateHeaders); return; }
    send(response, 200, html, privateHeaders);
  }

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? '/', 'http://storefront.local');
    // Only the purchase path of a published market accepts a form; `published` refuses the method anywhere else.
    const form = request.method === 'POST' && !!options.checkout && /^\/[a-z0-9][a-z0-9-]{0,62}\/[a-z]{2}(?:_[A-Z]{2})?\/commande\/[a-z]{1,20}$/.test(url.pathname);
    if (request.method !== 'GET' && request.method !== 'HEAD' && !form) {
      response.writeHead(405, { ...security, allow: 'GET, HEAD' }); response.end(); return;
    }
    if (url.pathname === '/health') {
      response.writeHead(200, { ...security, 'content-type': 'application/json', 'cache-control': 'no-store' });
      response.end(JSON.stringify({ status: 'ok', cache: cache.stats(),
        theme: { id: theme.id, digest: theme.digest, contentSchemas: theme.contentSchemas, settingsSchemas: theme.settingsSchemas, accents: theme.accents, fonts: theme.fonts, codeSchemas: [codeSchema] } }));
      return;
    }
    if (url.pathname === theme.cssPath) {
      response.writeHead(200, { ...security, 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=31536000, immutable' });
      response.end(theme.css); return;
    }
    const codeStyle = codeStyles.get(url.pathname);
    if (codeStyle !== undefined) {
      response.writeHead(200, { ...security, 'content-type': 'text/css; charset=utf-8', 'cache-control': 'private, max-age=300' });
      response.end(codeStyle); return;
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
      const payload = readClaims(grant)?.artifact ? await redeemArtifactPreview(options.apiUrl, grant, code, nonce) : await redeemPreview(options.apiUrl, grant, code, nonce);
      if (payload.grantId !== id) throw new ApiError('PREVIEW_INVALID', 'Aperçu inattendu.');
      const maxAge = Math.max(0, Math.floor((new Date(payload.expiresAt).getTime() - Date.now()) / 1000));
      send(response, 303, '', { ...privateHeaders, location: `/apercu/${id}`, 'set-cookie': [
        `sfp_${id}=${grant}~${code}~${nonce}; Path=/apercu/${id}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax`,
        `sfp_n_${id}=; Path=/apercu/${id}; Max-Age=0; HttpOnly; SameSite=Lax`,
      ] });
      return;
    }
    const match = /^\/apercu\/([0-9a-f]{32})(?:\/site(?:\/([^/]+)(\/.*)?)?)?$/.exec(url.pathname);
    if (match && grantIdPattern.test(match[1])) {
      // Step 4, every rendering: grant + binding + nonce, the API re-checks the session and the rights.
      const [grant, code, nonce] = (cookies(request).get(`sfp_${match[1]}`) ?? '').split('~');
      if (!grant || !code || !nonce || !grantPattern.test(grant) || !codePattern.test(code) || !noncePattern.test(nonce)) {
        refuse(response, 'PREVIEW_REQUIRED'); return;
      }
      if (readClaims(grant)?.artifact) await artifactPreview(response, grant, code, nonce, match[1], match[2], match[3] ?? '');
      else if (url.pathname === `/apercu/${match[1]}`) await render(response, grant, code, nonce, match[1]);
      else notFound(response);
      return;
    }
    // The published site of a market: only what its published artifact carries. Drafts never are public.
    const [market, language, ...rest] = url.pathname.split('/').slice(1);
    if (market && marketPattern.test(market) && !reserved.has(market) && (!language || languagePattern.test(language))) {
      let path: string;
      try { path = decodeURIComponent(rest.join('/')); } catch { notFound(response); return; }
      await published(request, response, market, language || undefined, path);
      return;
    }
    notFound(response, 'Page non publiée', 'Aucune version de cette boutique n’est publiée à cette adresse.');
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
  // Local simulator only: with a real provider, the payment step becomes the provider's own form.
  const checkout = process.env.STOREFRONT_CHECKOUT === '1' ? { payment: process.env.STOREFRONT_PAYMENT === 'simulator' ? 'simulator' as const : undefined } : undefined;
  const server = createStorefront({ apiUrl, publicApiUrl, frameAncestors, checkout, measurement: process.env.STOREFRONT_MEASUREMENT === '1' }, theme);
  server.listen(port, host, () => {
    console.log(`Storefront ${theme.id} sur http://${host}:${port}`);
    process.send?.({ ready: true, port, theme: theme.id });
  });
  const stop = () => server.close(() => process.exit(0));
  process.once('SIGTERM', stop); process.once('SIGINT', stop);
  process.once('disconnect', stop);
}

if (import.meta.main) main();
