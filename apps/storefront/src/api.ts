import type { ArtifactPayload, ArtifactPreviewPayload, PreviewPayload, PublishedSite, ShopProduct } from './types.ts';

export class ApiError extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

export interface ShopSession { channelToken: string; languageCode: string; authToken?: string }

/** One Shop API request. `authToken` carries the buyer's Vendure session; the API returns a new one when it opens a session. */
async function request<T>(apiUrl: string, query: string, variables: Record<string, unknown>, headers: Record<string, string> = {}, languageCode?: string): Promise<{ data: T; authToken?: string }> {
  const url = new URL('/shop-api', apiUrl);
  if (languageCode) url.searchParams.set('languageCode', languageCode);
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST', headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(10000),
    });
  } catch { throw new ApiError('API_UNAVAILABLE', 'API commerce injoignable.'); }
  let body: { data?: T; errors?: { message: string; extensions?: { code?: string } }[] };
  try { body = await response.json() as typeof body; } catch { throw new ApiError('API_UNAVAILABLE', `Réponse illisible (HTTP ${response.status}).`); }
  if (body.errors?.length) throw new ApiError(body.errors[0].extensions?.code ?? 'API_ERROR', body.errors[0].message);
  if (!response.ok || !body.data) throw new ApiError('API_UNAVAILABLE', `HTTP ${response.status}`);
  return { data: body.data, authToken: response.headers.get('vendure-auth-token') ?? undefined };
}

async function shop<T>(apiUrl: string, query: string, variables: Record<string, unknown>, headers: Record<string, string> = {}, languageCode?: string): Promise<T> {
  return (await request<T>(apiUrl, query, variables, headers, languageCode)).data;
}

/** Shop API request of one buyer, in the market's channel. The session is updated in place when the API opens one. */
export async function shopAs<T>(apiUrl: string, session: ShopSession, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const result = await request<T>(apiUrl, query, variables,
    { 'vendure-token': session.channelToken, ...(session.authToken ? { authorization: `Bearer ${session.authToken}` } : {}) }, session.languageCode);
  if (result.authToken) session.authToken = result.authToken;
  return result.data;
}

const previewQuery = `query($grant:String!,$code:String!,$nonce:String!){storefrontPreview(grant:$grant,code:$code,nonce:$nonce){
  state kind grantId expiresAt issuedRevision
  page{id slug languageCode title revision headVersion selectedVersion}
  lease{state expiresAt}
  channel{code token defaultLanguageCode defaultCurrencyCode}
  version{version state contentDigest themeVersion validatedAt document head selected}
  references{blockId kind id state}
  assets{id name preview width height}
  site{languageCode languages
    navigation{entryId version state contentDigest items{id label targetType state href}}
    theme{entryId version state contentDigest schema accent font footer logoMediaId}
    media{entryId version state alt caption asset{preview width height}}}
}}`;

/** The binding (code + browser nonce) proves the issuer's administration session opened this grant. */
export async function redeemPreview(apiUrl: string, grant: string, code: string, nonce: string): Promise<PreviewPayload> {
  return (await shop<{ storefrontPreview: PreviewPayload }>(apiUrl, previewQuery, { grant, code, nonce })).storefrontPreview;
}

const siteFields = 'market shopId marketId channelId languages channel{code token defaultLanguageCode defaultCurrencyCode} publicationId revision artifactId artifactDigest catalogRevision';
const artifactFields = 'id digest manifest assets{id preview width height}';

/** Null when nothing is published for this market. */
export async function readPublishedSite(apiUrl: string, market: string): Promise<PublishedSite | null> {
  return (await shop<{ publishedSite: PublishedSite | null }>(apiUrl, `query($m:String!){publishedSite(market:$m){${siteFields}}}`, { m: market })).publishedSite;
}

/** Null when the pointer no longer designates this artifact: the API never serves a superseded or unpublished one here. */
export async function readPublishedArtifact(apiUrl: string, market: string, artifactId: string): Promise<ArtifactPayload | null> {
  return (await shop<{ publishedArtifact: ArtifactPayload | null }>(apiUrl, `query($m:String!,$a:String!){publishedArtifact(market:$m,artifactId:$a){${artifactFields}}}`, { m: market, a: artifactId })).publishedArtifact;
}

/** Private rendering of an artifact: same grant, binding code and nonce as a page preview. */
export async function redeemArtifactPreview(apiUrl: string, grant: string, code: string, nonce: string): Promise<ArtifactPreviewPayload> {
  return (await shop<{ storefrontArtifactPreview: ArtifactPreviewPayload }>(apiUrl,
    `query($grant:String!,$code:String!,$nonce:String!){storefrontArtifactPreview(grant:$grant,code:$code,nonce:$nonce){grantId expiresAt published site{${siteFields}} artifact{${artifactFields}}}}`,
    { grant, code, nonce })).storefrontArtifactPreview;
}

const productFields = 'id name slug featuredAsset{preview} variants{id name sku priceWithTax currencyCode stockLevel}';

/** One Shop API request per rendering, in the page's channel and language. */
export async function readProducts(apiUrl: string, channelToken: string, languageCode: string, ids: string[]) {
  const unique = [...new Set(ids)];
  const result = new Map<string, ShopProduct | null>();
  if (!unique.length) return result;
  const query = `query(${unique.map((_, index) => `$p${index}:ID!`).join(',')}){${unique.map((_, index) => `p${index}:product(id:$p${index}){${productFields}}`).join(' ')}}`;
  const variables = Object.fromEntries(unique.map((id, index) => [`p${index}`, id]));
  const data = await shop<Record<string, ShopProduct | null>>(apiUrl, query, variables, { 'vendure-token': channelToken }, languageCode);
  unique.forEach((id, index) => result.set(id, data[`p${index}`] ?? null));
  return result;
}

/** S22: one navigation step of a browser session, counted in the market's channel. Four fields, no address, no personal data. */
export async function collectNavigation(apiUrl: string, channelToken: string, input: { v: 1; eventKey: string; sessionId: string; step: string }) {
  return (await shop<{ collectNavigation: { status: string } }>(apiUrl, 'mutation($input:JSON!){collectNavigation(input:$input)}', { input }, { 'vendure-token': channelToken })).collectNavigation;
}
