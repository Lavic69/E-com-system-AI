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
    state: 'ready', kind: 'page', grantId: 'a'.repeat(32), expiresAt: new Date(Date.now() + 60000).toISOString(), issuedRevision: 2,
    page: { id: '1', slug: 'accueil', languageCode: 'fr', title: 'Accueil', revision: 2, headVersion: 2, selectedVersion: null },
    lease: { state: 'active', expiresAt: null }, channel: { code: 'Belgique', token: 't', defaultLanguageCode: 'fr', defaultCurrencyCode: 'EUR' },
    version: { version: 2, state: 'draft', contentDigest: `sha256:${'0'.repeat(64)}`, themeVersion: 'local-preview-1', validatedAt: null, head: true, selected: false,
      document: { title: 'Accueil', blocks: [{ id: 'intro', type: 'text', text: '<script>alert(1)</script>' }, { id: 'p', type: 'product', productId: '7' }] } },
    references: [{ blockId: 'p', kind: 'product', id: '7', state: 'present' }], assets: [],
    site: { languageCode: 'fr', languages: ['fr'], navigation: null, theme: null, media: [] }, ...overrides,
  };
}

test('identité de thème stable et rattachée aux fichiers de rendu', () => {
  assert.match(theme.id, /^boutique@1\.3\.0\+sha256:[0-9a-f]{16}$/);
  assert.equal(loadTheme().id, theme.id);
  assert.deepEqual(theme.contentSchemas, ['local-preview-1', 'site-article-1']);
  assert.deepEqual(theme.settingsSchemas, ['site-theme-1']);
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

test('le lien seul ne rend rien : nonce gardé par le navigateur, défi envoyé à l’API, refus sans liaison', async () => {
  const { createHash } = await import('node:crypto');
  const { createStorefront } = await import('../src/server.ts');
  const id = 'b'.repeat(32);
  const grant = `sfp1.${Buffer.from(JSON.stringify({ id, expiresAt: Math.floor(Date.now() / 1000) + 300 })).toString('base64url')}.${'A'.repeat(43)}`;
  const server = createStorefront({ apiUrl: 'http://127.0.0.1:9', publicApiUrl: 'http://127.0.0.1:4102', frameAncestors: [] }, theme);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  try {
    const first = await fetch(`${base}/apercu?grant=${grant}`, { redirect: 'manual' });
    assert.equal(first.status, 303);
    const location = new URL(first.headers.get('location')!);
    assert.equal(location.origin + location.pathname, 'http://127.0.0.1:4102/storefront-preview/authorize');
    const cookie = first.headers.getSetCookie()[0];
    assert.match(cookie, new RegExp(`^sfp_n_${id}=`)); assert.match(cookie, /HttpOnly/); assert.match(cookie, new RegExp(`Path=/apercu/${id}`));
    const nonce = cookie.split(';')[0].split('=')[1].split('~')[0];
    assert.equal(location.searchParams.get('challenge'), createHash('sha256').update(nonce).digest('base64url'));
    assert.ok(!location.searchParams.toString().includes(nonce), 'le nonce ne quitte pas le navigateur');
    assert.equal((await fetch(`${base}/apercu/${id}`)).status, 401);
    assert.equal((await fetch(`${base}/apercu/${id}/retour?code=sfb1.${'A'.repeat(10)}.${'A'.repeat(43)}`)).status, 401);
    assert.equal((await fetch(`${base}/apercu/${id}`, { headers: { cookie: `sfp_${id}=${grant}` } })).status, 401);
    const refused = await fetch(`${base}/apercu/refus?erreur=PREVIEW_LOGIN_REQUIRED`);
    assert.equal(refused.status, 401); assert.match(await refused.text(), /Connexion requise/);
    const expired = `sfp1.${Buffer.from(JSON.stringify({ id, expiresAt: 1 })).toString('base64url')}.${'A'.repeat(43)}`;
    assert.equal((await fetch(`${base}/apercu?grant=${expired}`, { redirect: 'manual' })).status, 410);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

const digest = `sha256:${'1'.repeat(64)}`;
const site = (overrides: Partial<PreviewPayload['site']> = {}): PreviewPayload['site'] => ({
  languageCode: 'fr', languages: ['fr', 'en'],
  navigation: { entryId: '3', version: 4, state: 'draft', contentDigest: digest, items: [
    { id: 'table', label: 'Notre table', targetType: 'page', state: 'ok', href: '/fr/notre-table' },
    { id: 'journal', label: 'Journal', targetType: 'article', state: 'untranslated', href: null },
    { id: 'bol', label: 'Bol', targetType: 'product', state: 'broken', href: null },
  ] },
  theme: { entryId: '5', version: 2, state: 'validated', contentDigest: digest, schema: 'site-theme-1', accent: 'foret', font: 'serif', footer: 'Atelier à Namur.', logoMediaId: '8' },
  media: [{ entryId: '8', version: 3, state: 'present', alt: 'Logo <atelier>', caption: '', asset: { preview: 'http://api/assets/logo.png', width: 200, height: 80 } }],
  ...overrides,
});

test('cadre : navigation, réglages du thème et logo lus de leurs propres versions', () => {
  const html = renderView(buildView(payload({ site: site() }), new Map([['7', product]]), theme), theme);
  assert.match(html, /<nav class="shop__nav" aria-label="Navigation principale">/);
  assert.match(html, /<a href="\/fr\/notre-table" data-link="table">Notre table<\/a>/);
  assert.doesNotMatch(html, /data-link="journal"|data-link="bol"/, 'liens cassés ou non traduits non affichés');
  assert.match(html, /data-notice="link-broken"/);
  assert.match(html, /data-notice="translation-missing"/);
  assert.match(html, /shop--accent-foret shop--font-serif/);
  assert.match(html, /alt="Logo &lt;atelier&gt;"/);
  assert.match(html, /Atelier à Namur\./);
  assert.match(html, /data-source="Navigation" data-source-version="4"/);
  assert.match(html, /data-source="Réglages du thème" data-source-version="2"/);
  assert.match(html, /data-source="Média 8" data-source-version="3"/);
});

test('réglage inconnu du thème : présentation par défaut et avertissement', () => {
  const settings = { ...site().theme!, accent: 'fluo' };
  const html = renderView(buildView(payload({ site: site({ theme: settings }) }), new Map(), theme), theme);
  assert.match(html, /shop--accent-encre/);
  assert.match(html, /data-notice="theme-settings-unknown"/);
});

const articlePayload = (language: string, translations: Record<string, unknown>) => payload({
  kind: 'article', page: { id: '9', slug: 'carafe', languageCode: language, title: 'Carafe', revision: 2, headVersion: 2, selectedVersion: null },
  version: { version: 2, state: 'draft', contentDigest: digest, themeVersion: 'site-article-1', validatedAt: null, head: true, selected: false,
    document: { coverMediaId: '8', translations } as never },
  references: [{ blockId: 'p', kind: 'product', id: '7', state: 'present' }],
  site: site({ languageCode: language, media: [...site().media, { entryId: '11', version: 1, state: 'untranslated', alt: null, caption: null, asset: { preview: 'x', width: 1, height: 1 } }] }),
});
const fr = { slug: 'carafe', title: 'Une carafe <neuve>', summary: 'Soufflée à la main.', blocks: [
  { id: 't', type: 'text', text: 'Premier tirage.' }, { id: 'm', type: 'media', mediaId: '11' }, { id: 'p', type: 'product', productId: '7' }] };

test('article : traduction de la langue demandée, couverture, média non traduit signalé, prix lus au catalogue', () => {
  const html = renderView(buildView(articlePayload('fr', { fr }), new Map([['7', product]]), theme), theme);
  assert.match(html, /<html lang="fr">/);
  assert.match(html, /data-kind="article"/);
  assert.match(html, /Une carafe &lt;neuve&gt;/);
  assert.match(html, /Soufflée à la main\./);
  assert.match(html, /data-block="cover"/);
  assert.match(html, /data-block="m" data-state="untranslated"/);
  assert.match(html, /12,90\s€/u);
  assert.match(html, /Article sans traduction EN/);
});

test('article sans traduction dans la langue demandée : aucun texte d’une autre langue', () => {
  const view = buildView(articlePayload('en', { fr }), new Map([['7', product]]), theme);
  assert.equal(view.kind, 'untranslated');
  const html = renderView(view, theme);
  assert.match(html, /data-state="untranslated"/);
  assert.match(html, /Traduction EN manquante/);
  assert.doesNotMatch(html, /Premier tirage|carafe &lt;neuve/);
});

test('aucun achat simulé : le bloc produit annonce l’achat désactivé, sans panier ni commande', () => {
  const html = renderView(buildView(payload(), new Map([['7', product]]), theme), theme);
  assert.match(html, /data-checkout="preview-disabled"/);
  assert.match(html, /Achat désactivé dans l’aperçu privé\./);
  assert.doesNotMatch(html, /<form|<button|panier ajouté|commande confirmée|order/i);
});
