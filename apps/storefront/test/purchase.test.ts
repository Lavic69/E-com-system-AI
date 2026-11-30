import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { openArtifact, renderPublished, resolveRoute } from '../src/published.ts';
import { createStorefront } from '../src/server.ts';
import { loadTheme } from '../src/theme/identity.ts';
import type { ShopProduct, SiteManifest } from '../src/types.ts';

const theme = loadTheme();
const manifest: SiteManifest = {
  schema: 'site-artifact-1', themeVersion: theme.id, selection: [], settings: null, navigation: null, media: {}, articles: [], assetIds: [], productIds: ['7'],
  channel: { id: '2', code: 'belgique', market: 'belgique', languages: ['fr'], defaultLanguageCode: 'fr', currencyCode: 'EUR' },
  pages: [{ id: '1', languageCode: 'fr', slug: 'accueil', version: 1, contentDigest: 'sha256:x', schema: 'local-preview-1', document: { title: 'Accueil', blocks: [{ id: 'p', type: 'product', productId: '7' }] } }],
};
const text = JSON.stringify(manifest);
const digest = `sha256:${createHash('sha256').update(text).digest('hex')}`;
const artifact = openArtifact({ id: 'artifact-1', digest, manifest: text, assets: [] }, digest);
const route = resolveRoute(artifact.manifest, 'fr', 'accueil')!;
const products = new Map<string, ShopProduct | null>([['7', { id: '7', name: 'Carafe', slug: 'carafe', featuredAsset: null, variants: [
  { id: '9', name: 'Claire', sku: 'C-1', priceWithTax: 1290, currencyCode: 'EUR', stockLevel: 'IN_STOCK' },
  { id: '10', name: 'Fumée', sku: 'C-2', priceWithTax: 1490, currencyCode: 'EUR', stockLevel: 'OUT_OF_STOCK' }] }]]);

test('boutique raccordée : un formulaire d’achat par variante en stock, vers le parcours du marché et de la langue', () => {
  const html = renderPublished({ artifact, route, language: 'fr', products, theme, base: '/belgique', checkout: true })!;
  assert.match(html, /data-checkout="connected"/);
  assert.deepEqual([...html.matchAll(/<form class="variant__buy" method="post" action="([^"]+)"><input type="hidden" name="variant" value="(\d+)">/g)].map(match => [match[1], match[2]]),
    [['/belgique/fr/commande/ajout', '9']], 'la variante en rupture n’a pas de bouton');
  assert.doesNotMatch(html, /bientôt disponible/);
});

test('sans raccordement, ou dans un rendu privé d’artefact : aucun formulaire d’achat', () => {
  assert.match(renderPublished({ artifact, route, language: 'fr', products, theme, base: '/belgique' })!, /data-checkout="not-connected"/);
  const preview = renderPublished({ artifact, route, language: 'fr', products, theme, base: '/apercu/x/site', banner: 'Aperçu privé · artefact non publié', checkout: true })!;
  assert.doesNotMatch(preview, /<form/); assert.match(preview, /data-checkout="preview-disabled"/);
});

test('un formulaire n’est accepté que sur le parcours d’achat d’une boutique raccordée', async () => {
  for (const [checkout, pathname, status] of [[undefined, '/belgique/fr/commande/ajout', 405], [{}, '/belgique/fr/accueil', 405], [{}, '/apercu', 405], [{}, '/health', 405]] as const) {
    const server = createStorefront({ apiUrl: 'http://127.0.0.1:9', frameAncestors: [], checkout }, theme);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const response = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}${pathname}`, { method: 'POST', body: 'variant=9', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
      assert.equal(response.status, status, pathname);
      assert.match(response.headers.get('content-security-policy')!, checkout ? /form-action 'self'/ : /form-action 'none'/);
    } finally { await new Promise(resolve => server.close(resolve)); }
  }
});
