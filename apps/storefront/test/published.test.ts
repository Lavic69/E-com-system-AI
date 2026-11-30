import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { type CacheDimensions, type KeyFunction, cacheKey, dimensionNames, RenderCache } from '../src/cache.ts';
import { leaks, mixedKeys } from './leaks.ts';
import { openArtifact, renderPublished, resolveRoute } from '../src/published.ts';
import { createStorefront } from '../src/server.ts';
import { loadTheme } from '../src/theme/identity.ts';
import type { ShopProduct, SiteManifest } from '../src/types.ts';

const theme = loadTheme();
const sha = (text: string) => `sha256:${createHash('sha256').update(text).digest('hex')}`;
const dimensions = (overrides: Partial<CacheDimensions> = {}): CacheDimensions => ({
  shopId: 'shop', marketId: 'be', channelId: '2', languageCode: 'fr', currencyCode: 'EUR', publicationId: 'pub-2-1', artifactId: 'artifact-1',
  pageId: 'page:1', pageVersion: 'v1', experimentId: 'none', experimentVersion: 'none', variantId: 'none', audiencePartition: 'public',
  catalogRevision: 'catalog-a', themeId: theme.id, ...overrides,
});

test('clé de cache : chaque dimension S02 la change, sans ambiguïté entre champs voisins', () => {
  const base = cacheKey(dimensions());
  for (const name of dimensionNames) assert.notEqual(cacheKey(dimensions({ [name]: 'autre' })), base, name);
  assert.notEqual(cacheKey(dimensions({ marketId: 'be1', channelId: '2' })), cacheKey(dimensions({ marketId: 'be', channelId: '12' })));
  assert.notEqual(cacheKey(dimensions({ pageId: 'a","b', pageVersion: 'c' })), cacheKey(dimensions({ pageId: 'a', pageVersion: 'b","c' })));
  assert.throws(() => cacheKey(dimensions({ currencyCode: '' })), /Dimension de cache absente/);
  assert.equal(JSON.parse(base)[9], 'none', 'expérience : none tant que S51 n’existe pas');
  assert.equal(JSON.parse(base)[12], 'public');
});

test('cache : un rendu n’est rendu qu’à sa partition ; publication et retour arrière invalident le marché concerné', () => {
  const cache = new RenderCache();
  cache.set(dimensions(), 'BE v1'); cache.set(dimensions({ languageCode: 'en' }), 'BE en v1');
  cache.set(dimensions({ marketId: 'us', channelId: '3', currencyCode: 'USD', publicationId: 'pub-3-1', artifactId: 'artifact-2' }), 'US v1');
  assert.equal(cache.get(dimensions()), 'BE v1');
  assert.equal(cache.get(dimensions({ currencyCode: 'USD' })), undefined);
  assert.equal(cache.get(dimensions({ catalogRevision: 'catalog-b' })), undefined);
  assert.equal(cache.get(dimensions({ audiencePartition: 'customer:7' })), undefined);
  assert.equal(cache.invalidate('be', 'pub-2-2'), 2);
  assert.equal(cache.get(dimensions()), undefined);
  assert.equal(cache.get(dimensions({ marketId: 'us', channelId: '3', currencyCode: 'USD', publicationId: 'pub-3-1', artifactId: 'artifact-2' })), 'US v1');
  assert.equal(cache.stats().invalidated, 2);
});

function manifest(market: string, languages: string[], currencyCode: string, version: number): SiteManifest {
  return {
    schema: 'site-artifact-1', themeVersion: theme.id, selection: [],
    channel: { id: market === 'belgique' ? '2' : '3', code: market, market, languages, defaultLanguageCode: languages[0], currencyCode },
    settings: { entryId: '9', version: 1, schema: 'site-theme-1', document: { accent: 'foret', font: 'serif', logoMediaId: null, footer: Object.fromEntries(languages.map(code => [code, `pied ${market} ${code}`])) } },
    navigation: { entryId: '8', version: 1, items: [
      { id: 'table', labels: Object.fromEntries(languages.map(code => [code, `Lien ${code}`])), target: { type: 'page', slugs: Object.fromEntries(languages.map(code => [code, 'accueil'])) } },
      { id: 'carafe', labels: Object.fromEntries(languages.map(code => [code, 'Carafe'])), target: { type: 'product', productId: '7' } },
    ] },
    media: {},
    // Same page ids and addresses in both markets: only the key keeps their renderings apart.
    pages: languages.map((languageCode, index) => ({ id: String(index + 1), languageCode, slug: 'accueil', version, contentDigest: sha(`${market}${languageCode}${version}`), schema: 'local-preview-1',
      document: { title: `Titre ctx:${market}:${languageCode}:v${version}`, blocks: [{ id: 't', type: 'text', text: `Texte ctx:${market}:${languageCode}:v${version}` }, { id: 'p', type: 'product', productId: '7' }] } })),
    articles: [], assetIds: [], productIds: ['7'],
  };
}

/** Stand-in for the commerce API: two markets, a published pointer per market, prices per market. */
async function fakeApi() {
  const markets: Record<string, { token: string; currency: string; languages: string[]; price: number; catalog: string; revision: number; version: number }> = {
    belgique: { token: 'tok-be', currency: 'EUR', languages: ['fr', 'en'], price: 1290, catalog: 'catalog-be-1', revision: 1, version: 1 },
    'etats-unis': { token: 'tok-us', currency: 'USD', languages: ['en'], price: 1590, catalog: 'catalog-us-1', revision: 1, version: 1 },
  };
  const calls = { products: 0 };
  const text = (market: string) => JSON.stringify(manifest(market, markets[market].languages, markets[market].currency, markets[market].version));
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const { query, variables } = JSON.parse(body) as { query: string; variables: Record<string, string> };
      const reply = (data: unknown) => { response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify({ data })); };
      const market = markets[variables.m];
      if (query.includes('publishedSite(')) {
        if (!market) return reply({ publishedSite: null });
        const id = variables.m === 'belgique' ? '2' : '3';
        return reply({ publishedSite: { market: variables.m, shopId: 'shop', marketId: `vendure-channel:${id}`, channelId: id, languages: market.languages,
          channel: { code: variables.m, token: market.token, defaultLanguageCode: market.languages[0], defaultCurrencyCode: market.currency },
          publicationId: `pub-${id}-${market.revision}`, revision: market.revision, artifactId: `artifact-${id}${market.version}`, artifactDigest: sha(text(variables.m)), catalogRevision: market.catalog } });
      }
      if (query.includes('publishedArtifact(')) return reply({ publishedArtifact: market ? { id: variables.a, digest: sha(text(variables.m)), manifest: text(variables.m), assets: [] } : null });
      calls.products++;
      const found = Object.values(markets).find(item => item.token === request.headers['vendure-token'])!;
      return reply({ p0: { id: '7', name: 'Carafe', slug: 'carafe', featuredAsset: null, variants: [{ id: '9', name: 'Carafe', sku: 'C-1', priceWithTax: found.price, currencyCode: found.currency, stockLevel: 'IN_STOCK' }] } });
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  return { markets, calls, url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, close: () => new Promise(resolve => server.close(resolve)) };
}

async function scenario(key?: KeyFunction) {
  const api = await fakeApi();
  const server = createStorefront({ apiUrl: api.url, frameAncestors: [], cacheKey: key }, theme);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    const found = await leaks(base, {
      publish: () => { api.markets.belgique.version = 2; api.markets.belgique.revision = 2; },
      reprice: () => { api.markets.belgique.price = 1490; api.markets.belgique.catalog = 'catalog-be-2'; },
      rollback: () => { api.markets.belgique.version = 1; api.markets.belgique.revision = 3; },
    });
    const health = await (await fetch(`${base}/health`)).json() as { cache: { hits: number; misses: number; invalidated: number } };
    return { found, cache: health.cache, base, api };
  } finally { await new Promise(resolve => server.close(resolve)); await api.close(); }
}

test('deux marchés, deux langues, deux versions : aucun rendu, prix ni version d’un autre contexte depuis le cache', async () => {
  const { found, cache } = await scenario();
  assert.deepEqual(found, []);
  // 72 requests. Every second pass is a hit, and so is the United States' first pass after round one: nothing changed there.
  // Belgium misses once per address after its publication, its price change and its rollback.
  assert.equal(cache.hits, 45);
  assert.equal(cache.misses, 27);
  assert.ok(cache.invalidated >= 12, `invalidation : ${cache.invalidated}`);
});

test('le même contrôle échoue dès que la clé mélange des partitions', async () => {
  for (const [name, key] of Object.entries(mixedKeys)) {
    const { found } = await scenario(key);
    assert.ok(found.length > 0, `clé « ${name} » : la fuite n’a pas été détectée`);
  }
});

test('boutique publiée : routes de l’artefact seulement, prix lus au catalogue, aucune réponse privée', async () => {
  const api = await fakeApi();
  const server = createStorefront({ apiUrl: api.url, frameAncestors: [] }, theme);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    const root = await fetch(`${base}/belgique`, { redirect: 'manual' });
    assert.equal(root.status, 302); assert.equal(root.headers.get('location'), '/belgique/fr');
    const first = await fetch(`${base}/belgique/fr/accueil`);
    const html = await first.text();
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('x-cache'), 'MISS');
    assert.equal(first.headers.get('cache-control'), 'no-cache');
    assert.equal(first.headers.get('set-cookie'), null);
    assert.equal(first.headers.get('x-publication'), 'pub-2-1');
    assert.match(first.headers.get('x-cache-partition')!, /^vendure-channel:2 fr EUR$/);
    assert.match(html, /data-state="published"/); assert.match(html, /12,90\s€/u); assert.match(html, /shop--accent-foret/);
    assert.match(html, /href="\/belgique\/fr\/accueil"/); assert.match(html, /href="\/belgique\/fr\/produits\/carafe"/);
    assert.match(html, /data-checkout="not-connected"/); assert.doesNotMatch(html, /Aperçu privé|noindex/);
    const second = await fetch(`${base}/belgique/fr/accueil`);
    assert.equal(second.headers.get('x-cache'), 'HIT'); assert.equal(await second.text(), html);
    assert.equal(second.headers.get('x-cache-key'), first.headers.get('x-cache-key'));
    assert.equal(api.calls.products, 1, 'le rendu servi du cache ne relit pas le catalogue');
    for (const path of ['/belgique/nl', '/belgique/fr/inconnue', '/belgique/fr/produits/inconnu', '/belgique/fr/blog/rien', '/ailleurs/fr', '/belgique/fr/a/b/c']) {
      assert.equal((await fetch(`${base}${path}`)).status, 404, path);
    }
    const index = await (await fetch(`${base}/etats-unis/en`)).text();
    assert.match(index, /href="\/etats-unis\/en\/accueil"/); assert.doesNotMatch(index, /belgique/);
  } finally { await new Promise(resolve => server.close(resolve)); await api.close(); }
});

test('artefact : empreinte vérifiée avant tout rendu, route inconnue sans rendu', () => {
  const text = JSON.stringify(manifest('belgique', ['fr'], 'EUR', 1));
  const artifact = openArtifact({ id: 'artifact-1', digest: sha(text), manifest: text, assets: [] }, sha(text));
  assert.throws(() => openArtifact({ id: 'artifact-1', digest: sha(text), manifest: text.replace('v1', 'v9'), assets: [] }, sha(text)), /empreinte/);
  assert.throws(() => openArtifact({ id: 'artifact-1', digest: sha(text), manifest: text, assets: [] }, sha('autre')), /empreinte/);
  assert.equal(resolveRoute(artifact.manifest, 'en', ''), null);
  assert.equal(resolveRoute(artifact.manifest, 'fr', 'absente'), null);
  const route = resolveRoute(artifact.manifest, 'fr', 'accueil')!;
  assert.equal(route.pageId, 'page:1'); assert.equal(route.pageVersion, 'v1');
  const products = new Map<string, ShopProduct | null>([['7', null]]);
  const html = renderPublished({ artifact, route, language: 'fr', products, theme, base: '/belgique' })!;
  assert.match(html, /data-state="unavailable"/); assert.doesNotMatch(html, /data-price/);
  assert.match(renderPublished({ artifact, route, language: 'fr', products, theme, base: '/apercu/x/site', banner: 'Aperçu privé · artefact non publié' })!, /noindex/);
});

test('code de thème : seule une sortie inerte conforme est rendue, textes échappés, aucun code exécuté', () => {
  const withCode = (bundle: unknown, digest?: string) => {
    const value = { ...manifest('belgique', ['fr'], 'EUR', 1), themeCode: { proposalId: '1', version: 1, sourceDigest: sha('src'), bundleDigest: digest ?? sha(JSON.stringify(bundle)), bundle } };
    const text = JSON.stringify(value);
    return openArtifact({ id: 'artifact-1', digest: sha(text), manifest: text, assets: [] }, sha(text));
  };
  const slot = { slot: 'content' };
  const good = { schema: 'theme-bundle-1', css: '.vitrine{border:2px solid}', layout: [{ tag: 'div', class: 'vitrine', children: [{ slot: 'header' }, { tag: 'p', class: '', children: ['Offre <b>été</b> & "soldes"'] }, slot, { slot: 'footer' }] }] };
  const artifact = withCode(good);
  assert.match(artifact.code!.cssPath, /^\/theme-code\/[0-9a-f]{64}\.css$/);
  const products = new Map<string, ShopProduct | null>([['7', null]]);
  const html = renderPublished({ artifact, route: resolveRoute(artifact.manifest, 'fr', 'accueil')!, language: 'fr', products, theme, base: '/belgique' })!;
  assert.match(html, /<div class="vitrine" data-theme-code><header class="shop__header">/);
  assert.match(html, /Offre &lt;b&gt;été&lt;\/b&gt; &amp; &quot;soldes&quot;/);
  assert.match(html, new RegExp(`<link rel="stylesheet" href="${artifact.code!.cssPath}">`));
  assert.match(html, /<h1 class="shop__title">Titre ctx:belgique:fr:v1<\/h1>/); assert.match(html, /data-footer/);
  assert.doesNotMatch(html, /<script|<b>| on[a-z]+=|style=/);
  const refused: [string, unknown, string?][] = [
    ['empreinte', good, sha('autre')],
    ['schéma', { ...good, schema: 'theme-bundle-2' }],
    ['champ en trop', { ...good, script: 'x' }],
    ['url()', { ...good, css: 'a{background:url(https://ailleurs.test/x)}' }],
    ['@import', { ...good, css: '@import "https://ailleurs.test/x.css";' }],
    ['échappement', { ...good, css: 'a{background:u\\72l(x)}' }],
    ['balise', { ...good, layout: [slot, { tag: 'script', class: '', children: ['alert(1)'] }] }],
    ['lien', { ...good, layout: [slot, { tag: 'a', class: '', children: [] }] }],
    ['attribut', { ...good, layout: [slot, { tag: 'div', class: '', children: [], onclick: 'x' }] }],
    ['classe', { ...good, layout: [slot, { tag: 'div', class: 'a" onmouseover="x', children: [] }] }],
    ['emplacement inconnu', { ...good, layout: [slot, { slot: 'head' }] }],
    ['content absent', { ...good, layout: [{ slot: 'header' }] }],
    ['content en double', { ...good, layout: [slot, slot] }],
    ['nœud', { ...good, layout: [slot, 42] }],
  ];
  for (const [name, bundle, digest] of refused) assert.throws(() => withCode(bundle, digest), /sortie inerte/, name);
});
