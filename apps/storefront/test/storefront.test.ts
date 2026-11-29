import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderView } from '../src/preview.ts';
import { loadTheme } from '../src/theme/identity.ts';
import { formatPrice, renderContent } from '../src/theme/render.ts';
import type { PreviewPayload, ShopProduct } from '../src/types.ts';
import { buildView } from '../src/view.ts';

const theme = loadTheme();
const product: ShopProduct = { id: '7', name: 'Carafe <verre>', slug: 'carafe', featuredAsset: null,
  variants: [{ id: '9', name: 'Carafe', sku: 'C-1', priceWithTax: 1290, currencyCode: 'EUR', stockLevel: 'IN_STOCK' }] };
function payload(overrides: Partial<PreviewPayload> = {}): PreviewPayload {
  return {
    state: 'ready', grantId: 'a'.repeat(32), expiresAt: new Date(Date.now() + 60000).toISOString(), issuedRevision: 2,
    page: { id: '1', slug: 'accueil', languageCode: 'fr', title: 'Accueil', revision: 2, headVersion: 2, selectedVersion: null },
    lease: { state: 'active', expiresAt: null }, channel: { code: 'Belgique', token: 't', defaultLanguageCode: 'fr', defaultCurrencyCode: 'EUR' },
    version: { version: 2, state: 'draft', contentDigest: `sha256:${'0'.repeat(64)}`, themeVersion: 'local-preview-1', validatedAt: null, head: true, selected: false,
      document: { title: 'Accueil', blocks: [{ id: 'intro', type: 'text', text: '<script>alert(1)</script>' }, { id: 'p', type: 'product', productId: '7' }] } },
    references: [{ blockId: 'p', kind: 'product', id: '7', state: 'present' }], assets: [], ...overrides,
  };
}

test('identité de thème stable et rattachée aux fichiers de rendu', () => {
  assert.match(theme.id, /^boutique@1\.0\.0\+sha256:[0-9a-f]{16}$/);
  assert.equal(loadTheme().id, theme.id);
  assert.deepEqual(theme.contentSchemas, ['local-preview-1']);
});

test('prix et stock viennent du produit lu, le texte est échappé', () => {
  const html = renderView(buildView(payload(), new Map([['7', product]]), theme), theme);
  assert.match(html, /12,90\s€/u);
  assert.match(html, /En stock/);
  assert.match(html, /Carafe &lt;verre&gt;/);
  assert.ok(!html.includes('<script>'));
  assert.match(html, /data-state="page"/);
});

test('référence supprimée : avertissement, aucun prix', () => {
  const view = buildView(payload({ references: [{ blockId: 'p', kind: 'product', id: '7', state: 'missing' }] }), new Map([['7', product]]), theme);
  const html = renderView(view, theme);
  assert.match(html, /data-notice="reference-missing"/);
  assert.match(html, /data-state="removed"/);
  assert.ok(!/12,90/.test(html));
});

test('produit non vendable sur ce marché : état distinct de la suppression', () => {
  const html = renderView(buildView(payload(), new Map([['7', null]]), theme), theme);
  assert.match(html, /data-state="unavailable"/);
  assert.match(html, /data-notice="product-unavailable"/);
});

test('révision changée : aucun contenu rendu', () => {
  const html = renderView(buildView(payload({ state: 'stale', version: null, page: { ...payload().page, revision: 3, headVersion: 3 } }), new Map(), theme), theme);
  assert.match(html, /data-state="stale"/);
  assert.match(html, /La page a changé/);
  assert.ok(!html.includes('alert(1)'));
});

test('bail expiré : rendu exact accompagné de son état', () => {
  const html = renderView(buildView(payload({ lease: { state: 'expired', expiresAt: new Date(0).toISOString() } }), new Map([['7', product]]), theme), theme);
  assert.match(html, /data-lease="expired"/);
  assert.match(html, /data-notice="lease-expired"/);
});

test('schéma de contenu inconnu : refus de rendu', () => {
  const base = payload();
  const html = renderView(buildView({ ...base, version: { ...base.version!, themeVersion: 'autre-theme-9' } }, new Map([['7', product]]), theme), theme);
  assert.match(html, /data-state="incompatible"/);
  assert.ok(!/12,90/.test(html));
});

test('formats monétaires par langue et devise', () => {
  assert.equal(formatPrice(1590, 'USD', 'en'), '$15.90');
  assert.match(renderContent('T', [], 'en'), /lang="en"/);
});
