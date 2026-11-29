import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { apiClient, createMember } from '../s10/runtime.mjs';
import { seed } from '../s10/fixtures.mjs';
import { checkSchema, makeSession, merchantLogin, merchantLogout, openPreview, previewSecret, root, sql, startApi, startPostgres, startStorefront, stopService, storefront, freePort } from './harness.mjs';

const output = path.join(root, 'docs/livraisons/S21/preuves');
await mkdir(output, { recursive: true });
const report = { startedAt: new Date().toISOString(), base_sha: '711511379f32bdca06307f95541f931d1c8ef5b5', status: 'running', cases: [] };
const secrets = [];
let db, api, shop, session, browser;
async function check(name, work) {
  const item = { name, status: 'running' }; report.cases.push(item);
  try { const evidence = await work(); if (evidence) item.evidence = evidence; item.status = 'passed'; console.log(`✓ ${name}`); }
  catch (error) { item.status = 'failed'; throw error; }
}
const text = html => html.replace(/\s+/gu, ' ');
const fields = 'id revision headVersion fencingToken selectedVersion';
let admin, be, us, fixtures, products = {};
const doc = (title, blocks) => ({ title, blocks });
async function createPage(who, slug, lang, document) {
  return (await who.query(`mutation($input:CreateContentPageInput!){createContentPage(input:$input){${fields}}}`, { input: { slug, languageCode: lang, document } })).createContentPage;
}
const detail = (who, id) => who.query(`query($id:ID!){contentPage(id:$id){${fields} versions{version contentDigest document}}}`, { id }).then(d => d.contentPage);
const acquire = (who, p) => who.query(`mutation($id:ID!,$r:Int!){acquireContentLease(pageId:$id,expectedRevision:$r){${fields}}}`, { id: p.id, r: p.revision }).then(d => d.acquireContentLease);
const save = (who, p, document, validate = false) => who.query(`mutation($input:SaveContentVersionInput!){saveContentVersion(input:$input){${fields}}}`, { input: { pageId: p.id, expectedRevision: p.revision, fencingToken: p.fencingToken, document, validate } }).then(d => d.saveContentVersion);
const issue = (who, p, version, expectedRevision = p.revision) => who.query('mutation($id:ID!,$v:Int!,$r:Int!){issueStorefrontPreview(pageId:$id,version:$v,expectedRevision:$r){grantId url expiresAt}}', { id: p.id, v: version, r: expectedRevision }).then(d => d.issueStorefrontPreview);
const shopPreview = (grant, code = `sfb1.${'A'.repeat(20)}.${'A'.repeat(43)}`, nonce = 'A'.repeat(43)) => apiClient(session, { shop: true })
  .query('query($g:String!,$c:String!,$n:String!){storefrontPreview(grant:$g,code:$c,nonce:$n){state page{id}}}', { g: grant, c: code, n: nonce });
const noContent = body => assert.doesNotMatch(body, /Brouillon S21|Carafe S21|Draft S21|€|\$1/);
function forge(secret, payload, prefix = 'sfp1') {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${prefix}.${body}.${createHmac('sha256', secret).update(`${prefix}.${body}`).digest('base64url')}`;
}

try {
  await check('Démarrage : PostgreSQL, API G1 + publication, deux marchés S10 et produits importés', async () => {
    session = await makeSession(); secrets.push(session.adminPassword, session.databasePassword, session.cookieSecret, previewSecret(session));
    db = await startPostgres(session);
    // The candidate migration describes the loaded entities exactly: no schema query left after it.
    report.pendingSchemaQueries = await checkSchema(session);
    assert.deepEqual(report.pendingSchemaQueries, []);
    api = await startApi(session);
    fixtures = await seed(session); secrets.push(fixtures.password);
    admin = apiClient(session); await admin.login();
    be = apiClient(session, { channel: fixtures.channels.be.token }); await be.login();
    us = apiClient(session, { channel: fixtures.channels.us.token }); await us.login();
    const csv = 'key,name,sku,price,stock\ns21-carafe,Carafe S21,S21-CARAFE,1290,7\ns21-verre,Verre S21,S21-VERRE,990,3\ns21-bol,Bol S21,S21-BOL,1500,4';
    const variables = { csv, location: fixtures.locations[0].id };
    const preview = (await be.query('query($csv:String!,$location:ID!){previewCatalogueImport(csv:$csv,stockLocationId:$location){previewHash}}', variables)).previewCatalogueImport;
    const rows = (await be.query('mutation($csv:String!,$location:ID!,$hash:String!){applyCatalogueImport(csv:$csv,stockLocationId:$location,previewHash:$hash){rows{productId variantId status}}}', { ...variables, hash: preview.previewHash })).applyCatalogueImport.rows;
    [products.carafe, products.verre, products.bol] = rows.map(row => ({ id: row.productId, variantId: row.variantId }));
    assert.ok(products.carafe.id && products.verre.id && products.bol.id);
    await be.query('mutation($input:AssignProductsToChannelInput!){assignProductsToChannel(input:$input){id}}', { input: { productIds: [products.carafe.id], channelId: fixtures.channels.us.id, priceFactor: 1 } });
    await us.query('mutation($input:[UpdateProductVariantInput!]!){updateProductVariants(input:$input){id}}', { input: [{ id: products.carafe.variantId, price: 1590 }] });
    report.migrations = (await sql(session, 'SELECT name FROM migrations ORDER BY id')).rows.map(r => r.name);
    assert.equal(report.migrations.length, 9, 'cinq migrations G1 et les quatre migrations candidates S21 (b, c, d et e)');
    assert.deepEqual(report.migrations.slice(-4), ['SiteEntries1795982392540', 'SiteRelease1795986493729', 'PageEditProposals1795989252468', 'ThemeCode1795989360855']);
    shop = await startStorefront(session);
    browser = await merchantLogin(session);
    return { migrations: report.migrations, theme: shop.theme };
  });

  await check('Identité du thème : stable, exposée par la santé et chaque réponse', async () => {
    const health = JSON.parse((await storefront(session, '/health')).body);
    assert.match(health.theme.id, /^boutique@1\.3\.0\+sha256:[0-9a-f]{16}$/);
    assert.match(health.theme.digest, /^sha256:[0-9a-f]{64}$/);
    assert.deepEqual(health.theme.contentSchemas, ['local-preview-1', 'site-article-1']);
    assert.deepEqual(health.theme.settingsSchemas, ['site-theme-1']);
    await stopService(shop); shop = await startStorefront(session);
    assert.equal(JSON.parse((await storefront(session, '/health')).body).theme.id, health.theme.id);
    assert.equal((await storefront(session, '/inconnue')).headers.get('x-theme-version'), health.theme.id);
    report.theme = health.theme; return health.theme;
  });

  let bePage, beGrant, beOpen;
  await check('Page S11 Belgique avec produit S10 : rendu privé avec prix et stock lus au catalogue', async () => {
    bePage = await createPage(be, 'accueil', 'fr', doc('Accueil Belgique', [
      { id: 'intro', type: 'text', text: 'Brouillon S21 : une carafe pour la table.' },
      { id: 'carafe', type: 'product', productId: products.carafe.id },
      { id: 'verre', type: 'product', productId: products.verre.id },
    ]));
    const shopProduct = (await apiClient(session, { channel: fixtures.channels.be.token, shop: true }).query('query($id:ID!){product(id:$id){variants{priceWithTax currencyCode stockLevel}}}', { id: products.carafe.id })).product.variants[0];
    beGrant = await issue(be, bePage, 1);
    assert.equal(new URL(beGrant.url).origin, `http://127.0.0.1:${session.storefrontPort}`);
    beOpen = await openPreview(session, beGrant.url, browser);
    // storefront (nonce) → API authorize (merchant session) → storefront return (binding) → private page
    assert.deepEqual(beOpen.steps.map(step => step.status), [303, 303, 303, 200]);
    assert.equal(new URL(beOpen.steps[1].url).origin, `http://127.0.0.1:${session.apiPort}`);
    assert.equal(new URL(beOpen.steps[1].url).pathname, '/storefront-preview/authorize');
    assert.equal(new URL(beOpen.steps[2].url).pathname, `/apercu/${beGrant.grantId}/retour`);
    const bound = beOpen.steps[2].setCookies.find(line => line.startsWith(`sfp_${beGrant.grantId}=`));
    assert.match(bound, /HttpOnly/); assert.match(bound, /SameSite=Lax/); assert.match(bound, new RegExp(`Path=/apercu/${beGrant.grantId}`));
    assert.equal(beOpen.location, `/apercu/${beGrant.grantId}`);
    const { page } = beOpen; const body = text(page.body);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get('cache-control'), 'private, no-store');
    assert.match(page.headers.get('x-robots-tag'), /noindex/);
    assert.match(page.headers.get('content-security-policy'), /frame-ancestors/);
    assert.match(body, /data-state="page"/);
    assert.match(body, /Brouillon S21 : une carafe pour la table\./);
    assert.match(body, /Carafe S21/);
    assert.match(body, /data-price="1290" data-currency="EUR">12,90\s€/u);
    assert.equal(shopProduct.priceWithTax, 1290); assert.equal(shopProduct.currencyCode, 'EUR');
    assert.match(body, new RegExp(`data-stock="${shopProduct.stockLevel}"`));
    assert.match(body, /En stock/);
    const stored = (await sql(session, 'SELECT document::text AS d FROM content_revision WHERE "pageId"=$1', [bePage.id])).rows.map(r => r.d).join('');
    assert.doesNotMatch(stored, /price|stock|1290|EUR/i, 'aucun prix ni stock dans le contenu');
    return { status: page.status, price: '12,90 €', stockLevel: shopProduct.stockLevel };
  });

  let usPage;
  await check('Page S11 États-Unis : même produit, prix USD et langue du marché', async () => {
    usPage = await createPage(us, 'home', 'en', doc('United States home', [
      { id: 'intro', type: 'text', text: 'Draft S21 for the US market.' }, { id: 'carafe', type: 'product', productId: products.carafe.id },
    ]));
    const { page } = await openPreview(session, (await issue(us, usPage, 1)).url, browser);
    const body = text(page.body);
    assert.equal(page.status, 200);
    assert.match(body, /lang="en"/);
    assert.match(body, /data-price="1590" data-currency="USD">\$15\.90/);
    assert.doesNotMatch(body, /12,90|EUR|Brouillon S21/);
    assert.match(body, /data-stock="(IN_STOCK|OUT_OF_STOCK|LOW_STOCK)"/);
    return { status: page.status, price: '$15.90' };
  });

  await check('Prix et stock changés au catalogue : rendu suivant à jour, contenu inchangé', async () => {
    const before = await detail(be, bePage.id);
    await be.query('mutation($input:[UpdateProductVariantInput!]!){updateProductVariants(input:$input){id}}', { input: [{ id: products.carafe.variantId, price: 1490, stockLevels: [{ stockLocationId: fixtures.locations[0].id, stockOnHand: 0 }] }] });
    const page = await storefront(session, beOpen.location, beOpen.cookie);
    const body = text(page.body);
    assert.match(body, /data-price="1490" data-currency="EUR">14,90\s€/u);
    assert.match(body, /data-stock="OUT_OF_STOCK"/); assert.match(body, /Rupture de stock/);
    assert.deepEqual(await detail(be, bePage.id), before);
    const usBody = text((await openPreview(session, (await issue(us, usPage, 1)).url, browser)).page.body);
    assert.match(usBody, /\$15\.90/);
    return { revisionUnchanged: before.revision, digest: before.versions[0].contentDigest };
  });

  await check('Accès sans droits refusé : anonyme, lien falsifié, expiré ou d’un autre secret', async () => {
    const anonymous = await storefront(session, beOpen.location);
    assert.equal(anonymous.status, 401); assert.doesNotMatch(anonymous.body, /Brouillon S21|Carafe S21|14,90/);
    assert.equal(anonymous.headers.get('cache-control'), 'private, no-store');
    const otherCookie = await storefront(session, `/apercu/${'0'.repeat(32)}`, beOpen.cookie.replace(beGrant.grantId, '0'.repeat(32)));
    assert.equal(otherCookie.status, 403); assert.doesNotMatch(otherCookie.body, /Brouillon S21/);
    for (const pathname of ['/', '/accueil', '/fr/accueil', `/apercu/${beGrant.grantId}/`]) {
      const response = await storefront(session, pathname);
      assert.equal(response.status, 404, pathname); assert.doesNotMatch(response.body, /Brouillon S21|Carafe S21/);
    }
    assert.equal((await storefront(session, '/apercu?grant=nimporte-quoi')).status, 403);
    // Unknown error codes on the refusal page are never echoed.
    const refusal = await storefront(session, '/apercu/refus?erreur=<script>');
    assert.equal(refusal.status, 403); assert.doesNotMatch(refusal.body, /<script>/);
    const token = new URL(beGrant.url).searchParams.get('grant');
    const [, body, signature] = token.split('.');
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    const tampered = `sfp1.${Buffer.from(JSON.stringify({ ...payload, pageId: usPage.id, channelId: String(fixtures.channels.us.id) })).toString('base64url')}.${signature}`;
    await assert.rejects(() => shopPreview(tampered), e => e.codes?.includes('PREVIEW_INVALID'));
    assert.equal((await openPreview(session, `http://127.0.0.1:${session.storefrontPort}/apercu?grant=${tampered}`, browser)).page.status, 403);
    await assert.rejects(() => shopPreview(forge(randomBytes(32).toString('hex'), payload)), e => e.codes?.includes('PREVIEW_INVALID'));
    const expired = forge(previewSecret(session), { ...payload, expiresAt: Math.floor(Date.now() / 1000) - 1 });
    await assert.rejects(() => shopPreview(expired), e => e.codes?.includes('PREVIEW_EXPIRED'));
    assert.equal((await storefront(session, `/apercu?grant=${expired}`)).status, 410);
    assert.equal((await openPreview(session, `http://127.0.0.1:${session.storefrontPort}/apercu?grant=${expired}`, browser)).page.status, 410);
    const nobody = apiClient(session, { channel: fixtures.channels.be.token });
    await assert.rejects(() => issue(nobody, bePage, 1), e => e.codes?.includes('FORBIDDEN'));
    await assert.rejects(() => nobody.query('query($id:ID!){contentPreview(pageId:$id,version:1){title}}', { id: bePage.id }), e => e.codes?.includes('FORBIDDEN'));
    await assert.rejects(() => apiClient(session, { channel: fixtures.channels.be.token, shop: true }).query('query{contentPages{totalItems}}'), /contentPages/);
    return { anonymous: anonymous.status, tampered: 'PREVIEW_INVALID', expired: 410 };
  });

  await check('URL complète du lien sans session marchand : refusée sans contenu, code intercepté inutilisable', async () => {
    // The full grant URL, as copied from history, a capture or a log, opened by a client with no session.
    const anonymous = await openPreview(session, beGrant.url);
    assert.deepEqual(anonymous.steps.map(step => step.status), [303, 303, 401]);
    assert.equal(new URL(anonymous.steps[1].url).pathname, '/storefront-preview/authorize');
    assert.equal(new URL(anonymous.steps[1].headers.get('location')).searchParams.get('erreur'), 'PREVIEW_LOGIN_REQUIRED');
    assert.match(anonymous.page.body, /Connexion requise/);
    for (const step of anonymous.steps) noContent(step.body);
    assert.ok(!anonymous.jar.has(`sfp_${beGrant.grantId}`), 'aucun cookie d’aperçu sans session');
    const after = await storefront(session, `/apercu/${beGrant.grantId}`, anonymous.cookie);
    assert.equal(after.status, 401); noContent(after.body);
    // A legitimate exchange, then its return URL (binding code) replayed elsewhere.
    const legit = await openPreview(session, (await issue(be, bePage, 1)).url, await merchantLogin(session));
    assert.equal(legit.page.status, 200);
    const returnUrl = legit.steps[2].url;
    const replay = await openPreview(session, returnUrl);
    assert.equal(replay.page.status, 401); noContent(replay.page.body);
    // Attacker with its own nonce for the same grant (step 1 run in its browser): challenge mismatch.
    const attacker = new Map();
    const grantId = new URL(returnUrl).pathname.split('/')[2];
    const step1 = await fetch(legit.steps[0].url, { redirect: 'manual' });
    attacker.set(`sfp_n_${grantId}`, step1.headers.getSetCookie()[0].split(';')[0].split('=').slice(1).join('='));
    const forged = await openPreview(session, returnUrl, attacker);
    assert.equal(forged.page.status, 401); assert.match(forged.page.body, /n’est pas lié à votre session/); noContent(forged.page.body);
    // Server-to-server: right grant and code, wrong nonce → refused; right nonce → served.
    const [grant, code, nonce] = legit.jar.get(`sfp_${grantId}`).split('~');
    await assert.rejects(() => shopPreview(grant, code, randomBytes(32).toString('base64url')), e => e.codes?.includes('PREVIEW_SESSION_REQUIRED'));
    // Correctly signed binding naming a session that does not exist (or no longer does): refused.
    const { userId, expiresAt } = JSON.parse(Buffer.from(grant.split('.')[1], 'base64url').toString());
    const ghost = forge(previewSecret(session), { grantId, sessionId: '999999', userId, challenge: createHash('sha256').update(nonce).digest('base64url'), expiresAt }, 'sfb1');
    await assert.rejects(() => shopPreview(grant, ghost, nonce), e => e.codes?.includes('PREVIEW_SESSION_ENDED'));
    assert.equal((await shopPreview(grant, code, nonce)).storefrontPreview.state, 'ready');
    return { anonymous: anonymous.steps.map(step => step.status), replay: replay.page.status, forgedNonce: forged.page.status };
  });

  await check('Droits relus à chaque rendu : rôle retiré, autre canal et lecteur sans ReadContent', async () => {
    const password = randomBytes(24).toString('hex'); secrets.push(password);
    const permissions = ['ReadContent', 'ReadCatalog'];
    const member = await createMember(admin, [fixtures.channels.be.id], 's21-member', password, permissions);
    const viewer = apiClient(session, { channel: fixtures.channels.be.token }); await viewer.login(member.email, password);
    const viewerBrowser = await merchantLogin(session, member.email, password);
    const viewerGrant = await issue(viewer, bePage, 1);
    const opened = await openPreview(session, viewerGrant.url, viewerBrowser);
    assert.equal(opened.page.status, 200);
    // Another account, even fully authenticated, cannot open this member's link, nor the member the admin's.
    const byAdmin = await openPreview(session, viewerGrant.url, browser);
    assert.equal(byAdmin.page.status, 403); assert.match(byAdmin.page.body, /autre compte/); noContent(byAdmin.page.body);
    const byMember = await openPreview(session, (await issue(be, bePage, 1)).url, viewerBrowser);
    assert.equal(byMember.page.status, 403); noContent(byMember.page.body);
    await admin.query('mutation($input:UpdateRoleInput!){updateRole(input:$input){id}}', { input: { id: member.roleId, permissions: ['ReadCatalog'] } });
    const revoked = await storefront(session, opened.location, opened.cookie);
    assert.equal(revoked.status, 403); assert.match(revoked.body, /Accès retiré/); assert.doesNotMatch(revoked.body, /Brouillon S21/);
    await admin.query('mutation($input:UpdateRoleInput!){updateRole(input:$input){id}}', { input: { id: member.roleId, permissions } });
    await assert.rejects(() => issue(viewer, usPage, 1), e => e.codes?.includes('CONTENT_NOT_FOUND'));
    const reader = await createMember(admin, [fixtures.channels.be.id], 's21-reader', password, ['ReadCatalog']);
    const read = apiClient(session, { channel: fixtures.channels.be.token }); await read.login(reader.email, password);
    await assert.rejects(() => issue(read, bePage, 1), e => e.codes?.includes('FORBIDDEN'));
    // Logging out ends every preview bound to the session, even with the cookie kept.
    const live = await openPreview(session, (await issue(viewer, bePage, 1)).url, viewerBrowser);
    assert.equal(live.page.status, 200);
    const kept = live.cookie;
    await merchantLogout(session, viewerBrowser);
    const ended = await storefront(session, live.location, kept);
    assert.equal(ended.status, 401); assert.match(ended.body, /Session terminée/); noContent(ended.body);
    return { revoked: revoked.status, otherAccount: byAdmin.page.status, afterLogout: ended.status };
  });

  await check('Conflit de version : aperçu périmé sans contenu, préparation sur révision ancienne refusée', async () => {
    const page = await createPage(be, 'conflit', 'fr', doc('Conflit', [{ id: 'a', type: 'text', text: 'Texte de la version 1.' }]));
    const opened = await openPreview(session, (await issue(be, page, 1)).url, browser);
    assert.match(text(opened.page.body), /Texte de la version 1\./);
    const held = await acquire(be, page);
    const saved = await save(be, held, doc('Conflit', [{ id: 'a', type: 'text', text: 'Texte de la version 2.' }]));
    const stale = await storefront(session, opened.location, opened.cookie);
    assert.equal(stale.status, 409); assert.match(stale.body, /data-state="stale"/); assert.match(stale.body, /La page a changé/);
    assert.doesNotMatch(stale.body, /Texte de la version/);
    await assert.rejects(() => issue(be, page, 1, page.revision), e => e.codes?.includes('TARGET_VERSION_CHANGED'));
    const fresh = await openPreview(session, (await issue(be, saved, 2)).url, browser);
    assert.match(text(fresh.page.body), /Texte de la version 2\./);
    return { staleStatus: stale.status, revisions: [page.revision, saved.revision] };
  });

  await check('Bail expiré : rendu exact avec état explicite, écriture refusée par S11', async () => {
    const page = await createPage(be, 'bail', 'fr', doc('Bail', [{ id: 'a', type: 'text', text: 'Brouillon réservé.' }]));
    const held = await acquire(be, page);
    await sql(session, 'UPDATE content_page SET "expiresAt"=now()-interval \'1 second\' WHERE id=$1', [page.id]);
    const { page: rendered } = await openPreview(session, (await issue(be, held, 1)).url, browser);
    assert.equal(rendered.status, 200);
    assert.match(rendered.body, /data-lease="expired"/); assert.match(rendered.body, /data-notice="lease-expired"/);
    await assert.rejects(() => save(be, held, doc('Bail', [{ id: 'a', type: 'text', text: 'Après expiration.' }])), e => e.codes?.includes('EDIT_LEASE_LOST'));
    assert.equal((await detail(be, page.id)).headVersion, 1);
    return { lease: 'expired', save: 'EDIT_LEASE_LOST' };
  });

  await check('Référence supprimée ou désactivée : avertissement lisible, aucun prix affiché', async () => {
    const page = await createPage(be, 'references', 'fr', doc('Références', [
      { id: 'verre', type: 'product', productId: products.verre.id }, { id: 'bol', type: 'product', productId: products.bol.id },
      { id: 'carafe', type: 'product', productId: products.carafe.id },
    ]));
    const grant = await issue(be, page, 1);
    const result = await be.query('mutation($id:ID!){deleteProduct(id:$id){result}}', { id: products.verre.id });
    assert.equal(result.deleteProduct.result, 'DELETED');
    await be.query('mutation($input:UpdateProductInput!){updateProduct(input:$input){id}}', { input: { id: products.bol.id, enabled: false } });
    const { page: rendered } = await openPreview(session, grant.url, browser);
    const body = text(rendered.body);
    assert.equal(rendered.status, 200);
    assert.match(body, /data-block="verre" data-state="removed"/); assert.match(body, /data-notice="reference-missing"/);
    assert.match(body, /data-block="bol" data-state="unavailable"/); assert.match(body, /data-notice="product-unavailable"/);
    assert.doesNotMatch(body, /Verre S21|9,90|Bol S21|15,00/);
    assert.match(body, /Carafe S21/);
    const leased = await acquire(be, page);
    await assert.rejects(() => save(be, leased, doc('Références', [{ id: 'verre', type: 'product', productId: products.verre.id }])), e => e.codes?.includes('CONTENT_REFERENCE_NOT_FOUND'));
    return { removed: 'verre', unavailable: 'bol' };
  });

  await check('API commerce injoignable : état lisible, aucun prix', async () => {
    const port = await freePort();
    const offline = await startStorefront(session, { apiUrl: `http://127.0.0.1:${await freePort()}`, port });
    try {
      const response = await fetch(`http://127.0.0.1:${port}${beOpen.location}`, { headers: { cookie: beOpen.cookie }, redirect: 'manual' });
      const body = await response.text();
      assert.equal(response.status, 503); assert.match(body, /Catalogue injoignable/); assert.doesNotMatch(body, /€|Carafe/);
    } finally { await stopService(offline); }
    return { status: 503 };
  });

  // ---- S21b : navigation, blog, médias et thème ----
  const siteFields = 'id kind handle title revision headVersion fencingToken leaseHolder expiresAt';
  const createEntry = (who, kind, handle, document) => who.query(`mutation($input:CreateSiteEntryInput!){createSiteEntry(input:$input){${siteFields}}}`, { input: { kind, handle, document } }).then(d => d.createSiteEntry);
  const siteDetail = (who, id) => who.query(`query($id:ID!){siteEntry(id:$id){${siteFields} languages versions{version parentVersion state document contentDigest schema warnings{code path language blocking}}}}`, { id }).then(d => d.siteEntry);
  const acquireSite = (who, e, r = e.revision) => who.query(`mutation($id:ID!,$r:Int!){acquireSiteLease(entryId:$id,expectedRevision:$r){${siteFields}}}`, { id: e.id, r }).then(d => d.acquireSiteLease);
  const releaseSite = (who, e) => who.query(`mutation($id:ID!,$t:Int!){releaseSiteLease(entryId:$id,fencingToken:$t){${siteFields}}}`, { id: e.id, t: e.fencingToken }).then(d => d.releaseSiteLease);
  const saveSite = (who, e, document, validate = false, expectedRevision = e.revision) => who.query(`mutation($input:SaveSiteVersionInput!){saveSiteVersion(input:$input){${siteFields}}}`,
    { input: { entryId: e.id, expectedRevision, fencingToken: e.fencingToken, document, validate } }).then(d => d.saveSiteVersion);
  const checkSite = (who, kind, document, entryId) => who.query('query($k:String!,$d:JSON!,$id:ID){checkSiteDocument(kind:$k,document:$d,entryId:$id){blocking issues{code path language message blocking}}}', { k: kind, d: document, id: entryId }).then(d => d.checkSiteDocument);
  const issueArticle = (who, e, version, language, r = e.revision) => who.query('mutation($id:ID!,$v:Int!,$l:String!,$r:Int!){issueArticlePreview(entryId:$id,version:$v,languageCode:$l,expectedRevision:$r){grantId url expiresAt}}', { id: e.id, v: version, l: language, r }).then(d => d.issueArticlePreview);
  const codes = (...expected) => error => expected.some(code => error.codes?.includes(code));
  const site = {};

  await check('S21b — langues du canal Belgique : fr et en, pages S11 dans chaque langue', async () => {
    await admin.query('mutation($input:UpdateChannelInput!){updateChannel(input:$input){... on Channel{id availableLanguageCodes}}}', { input: { id: fixtures.channels.be.id, availableLanguageCodes: ['fr', 'en'] } });
    site.frPage = await createPage(be, 'notre-table', 'fr', doc('Notre table', [{ id: 'intro', type: 'text', text: 'Page S21b en français.' }]));
    site.enPage = await createPage(be, 'our-table', 'en', doc('Our table', [{ id: 'intro', type: 'text', text: 'S21b page in English.' }]));
    site.carafeSlug = { fr: (await apiClient(session, { channel: fixtures.channels.be.token, shop: true }).query('query($id:ID!){product(id:$id){slug}}', { id: products.carafe.id })).product.slug };
    return { languages: ['fr', 'en'], pages: [site.frPage.id, site.enPage.id] };
  });

  await check('S21b — média, article, navigation et réglages du thème créés puis modifiés, avec leur historique', async () => {
    const asset = (await be.upload()).createAssets[0]; assert.ok(asset.id);
    let media = await createEntry(be, 'media', 'carafe-photo', { assetId: asset.id, translations: { fr: { alt: 'Carafe S21b sur une table', caption: '' } } });
    let detailMedia = await siteDetail(be, media.id);
    assert.deepEqual(detailMedia.versions[0].warnings.map(w => [w.code, w.language]), [['TRANSLATION_MISSING', 'en']]);
    media = await acquireSite(be, media);
    media = await saveSite(be, media, { assetId: asset.id, translations: { en: { alt: 'S21b carafe on a table', caption: 'Blown glass' }, fr: { alt: 'Carafe S21b sur une table', caption: 'Verre soufflé' } } }, true);
    media = await releaseSite(be, media);
    site.media = media;

    let article = await createEntry(be, 'article', 'carafe-soufflee', { coverMediaId: media.id, translations: { fr: { slug: 'carafe-soufflee', title: 'Une carafe soufflée', summary: 'Chapô S21b.', blocks: [
      { id: 't', type: 'text', text: 'Article S21b en français.' }, { id: 'p', type: 'product', productId: products.carafe.id }] } } });
    article = await acquireSite(be, article);
    article = await saveSite(be, article, { coverMediaId: media.id, translations: {
      fr: { slug: 'carafe-soufflee', title: 'Une carafe soufflée', summary: 'Chapô S21b.', blocks: [{ id: 't', type: 'text', text: 'Article S21b en français.' }, { id: 'm', type: 'media', mediaId: media.id }, { id: 'p', type: 'product', productId: products.carafe.id }] },
      en: { slug: 'blown-carafe', title: 'A blown carafe', summary: 'S21b standfirst.', blocks: [{ id: 't', type: 'text', text: 'S21b article in English.' }, { id: 'p', type: 'product', productId: products.carafe.id }] },
    } }, true);
    article = await releaseSite(be, article);
    site.article = article;

    const navigation = items => ({ items });
    const pageLink = { id: 'table', labels: { fr: 'Notre table', en: 'Our table' }, target: { type: 'page', pages: { fr: site.frPage.id, en: site.enPage.id } } };
    const blogLink = { id: 'journal', labels: { fr: 'Le journal', en: 'Journal' }, target: { type: 'article', entryId: article.id } };
    let nav = await createEntry(be, 'navigation', 'principale', navigation([pageLink, { id: 'carafe', labels: { fr: 'La carafe' }, target: { type: 'product', productId: products.carafe.id } }]));
    assert.deepEqual((await siteDetail(be, nav.id)).versions[0].warnings.map(w => [w.code, w.path, w.language]), [['TRANSLATION_MISSING', 'items[1].labels', 'en']]);
    nav = await acquireSite(be, nav);
    nav = await saveSite(be, nav, navigation([pageLink, blogLink, { id: 'carafe', labels: { fr: 'La carafe', en: 'The carafe' }, target: { type: 'product', productId: products.carafe.id } }]), true);
    nav = await releaseSite(be, nav);
    site.nav = nav; site.pageLink = pageLink; site.blogLink = blogLink;

    let theme = await createEntry(be, 'theme', 'boutique', { accent: 'foret', font: 'serif', logoMediaId: media.id, footer: { fr: 'Atelier S21b à Namur.', en: 'S21b workshop in Namur.' } });
    theme = await acquireSite(be, theme);
    theme = await saveSite(be, theme, { accent: 'prune', font: 'serif', logoMediaId: media.id, footer: { fr: 'Atelier S21b à Namur.', en: 'S21b workshop in Namur.' } }, true);
    theme = await releaseSite(be, theme);
    site.theme = theme;

    const history = {};
    for (const [name, entry] of Object.entries({ media, article, navigation: nav, theme })) {
      const detail = await siteDetail(be, entry.id);
      assert.deepEqual(detail.versions.map(v => [v.version, v.parentVersion, v.state]), [[2, 1, 'validated'], [1, null, 'draft']], name);
      assert.equal(detail.versions[0].schema, `site-${name}-1`);
      assert.notEqual(detail.versions[0].contentDigest, detail.versions[1].contentDigest);
      history[name] = detail.versions.map(v => `v${v.version} ${v.state} ${v.contentDigest.slice(0, 19)}`);
    }
    // Versions are immutable in PostgreSQL itself.
    await assert.rejects(() => sql(session, 'UPDATE site_entry_version SET "contentDigest"=\'x\' WHERE "entryId"=$1', [nav.id]), /immutable/);
    await assert.rejects(() => sql(session, 'DELETE FROM site_entry_version WHERE "entryId"=$1', [nav.id]), /immutable/);
    // One source per version: navigation and theme only carry ids, the article no alt text and no price.
    const stored = Object.fromEntries((await sql(session, 'SELECT e.kind, string_agg(v.document::text, \'\') AS d FROM site_entry_version v JOIN site_entry e ON e.id = v."entryId" GROUP BY e.kind')).rows.map(r => [r.kind, r.d]));
    assert.doesNotMatch(stored.navigation, /notre-table|our-table|Page S21b|carafe-soufflee|Carafe S21/);
    assert.doesNotMatch(stored.theme, /Carafe S21b sur une table|carafe-photo/);
    assert.doesNotMatch(stored.article, /Carafe S21b sur une table|Verre soufflé|price|stock|1490|EUR/i);
    const events = (await sql(session, 'SELECT kind FROM site_lease_event WHERE "entryId"=$1 ORDER BY id', [media.id])).rows.map(r => r.kind);
    assert.deepEqual(events, ['acquired', 'released']);
    return history;
  });

  const frame = body => text(body).replace(/<footer class="footer">.*$/u, '');
  await check('S21b — rendu privé en fr et en : navigation, thème, logo et article, chacun depuis sa version', async () => {
    const fr = await openPreview(session, (await issue(be, site.frPage, 1)).url, browser);
    const frBody = text(fr.page.body);
    assert.equal(fr.page.status, 200);
    assert.match(frBody, /<html lang="fr">/);
    assert.match(frBody, /<a href="\/fr\/notre-table" data-link="table">Notre table<\/a>/);
    assert.match(frBody, /<a href="\/fr\/blog\/carafe-soufflee" data-link="journal">Le journal<\/a>/);
    assert.match(frBody, new RegExp(`<a href="/fr/produits/${site.carafeSlug.fr}" data-link="carafe">La carafe</a>`));
    assert.match(frBody, /shop--accent-prune shop--font-serif/);
    assert.match(frBody, new RegExp(`class="shop__logo" src="http://127\\.0\\.0\\.1:${session.apiPort}/assets/[^"]+" alt="Carafe S21b sur une table"`));
    const logo = /class="shop__logo" src="([^"]+)"/.exec(frBody)[1];
    assert.equal((await fetch(logo)).headers.get('content-type'), 'image/png', 'le logo est servi par le serveur de médias');
    assert.match(frBody, /Atelier S21b à Namur\./);
    assert.match(frBody, /data-source="Navigation" data-source-version="2"/);
    assert.match(frBody, /data-source="Réglages du thème" data-source-version="2"/);
    assert.match(frBody, new RegExp(`data-source="Média ${site.media.id}" data-source-version="2"`));
    assert.doesNotMatch(frame(frBody), /data-notice="(link-broken|translation-missing)"/);
    const en = await openPreview(session, (await issue(be, site.enPage, 1)).url, browser);
    const enBody = text(en.page.body);
    assert.equal(en.page.status, 200);
    assert.match(enBody, /<html lang="en">/);
    assert.match(enBody, /<a href="\/en\/our-table" data-link="table">Our table<\/a>/);
    assert.match(enBody, /<a href="\/en\/blog\/blown-carafe" data-link="journal">Journal<\/a>/);
    assert.match(enBody, /alt="S21b carafe on a table"/);
    assert.match(enBody, /S21b workshop in Namur\./);
    assert.doesNotMatch(enBody, /Notre table|Atelier S21b|Page S21b en français/);
    const articleFr = await openPreview(session, (await issueArticle(be, site.article, 2, 'fr')).url, browser);
    const aFr = text(articleFr.page.body);
    assert.equal(articleFr.page.status, 200);
    assert.match(aFr, /data-kind="article"/); assert.match(aFr, /Une carafe soufflée/); assert.match(aFr, /Chapô S21b\./);
    assert.match(aFr, /data-block="cover"/); assert.match(aFr, /<figcaption>Verre soufflé<\/figcaption>/);
    assert.match(aFr, /data-currency="EUR"/); assert.match(aFr, /data-checkout="preview-disabled"/);
    const articleEn = await openPreview(session, (await issueArticle(be, site.article, 2, 'en')).url, browser);
    const aEn = text(articleEn.page.body);
    assert.equal(articleEn.page.status, 200);
    assert.match(aEn, /A blown carafe/); assert.match(aEn, /S21b article in English\./); assert.match(aEn, /<figcaption>Blown glass<\/figcaption>/);
    assert.doesNotMatch(aEn, /Article S21b en français/);
    // A new navigation version is visible at the next rendering of the same preview, nothing else changes.
    let nav = await acquireSite(be, site.nav);
    nav = await saveSite(be, nav, { items: [{ ...site.pageLink, labels: { fr: 'Notre grande table', en: 'Our table' } }, site.blogLink,
      { id: 'carafe', labels: { fr: 'La carafe', en: 'The carafe' }, target: { type: 'product', productId: products.carafe.id } }] }, true);
    nav = await releaseSite(be, nav); site.nav = nav;
    const again = text((await storefront(session, fr.location, fr.cookie)).body);
    assert.match(again, />Notre grande table<\/a>/); assert.match(again, /data-source="Navigation" data-source-version="3"/);
    return { fr: fr.page.status, en: en.page.status, articleFr: articleFr.page.status, articleEn: articleEn.page.status, navigationAfterEdit: 'v3' };
  });

  await check('S21b — deux éditeurs sur la même navigation : le second reçoit un conflit, rien n’est écrasé', async () => {
    const password = randomBytes(24).toString('hex'); secrets.push(password);
    const member = await createMember(admin, [fixtures.channels.be.id], 's21b-editor', password, ['ReadContent', 'EditContent', 'ReadCatalog']);
    const second = apiClient(session, { channel: fixtures.channels.be.token }); await second.login(member.email, password);
    const loadedBySecond = await siteDetail(second, site.nav.id);
    const first = await acquireSite(be, site.nav);
    await assert.rejects(() => acquireSite(second, loadedBySecond), codes('EDIT_RESERVED'));
    const mine = { items: [site.pageLink, site.blogLink] };
    const results = await Promise.allSettled([saveSite(be, first, mine), saveSite(be, first, { items: [site.blogLink] })]);
    assert.deepEqual(results.map(r => r.status).sort(), ['fulfilled', 'rejected']);
    assert.ok(codes('TARGET_VERSION_CHANGED')(results.find(r => r.status === 'rejected').reason));
    const saved = results.find(r => r.status === 'fulfilled').value;
    await releaseSite(be, saved);
    await assert.rejects(() => acquireSite(second, loadedBySecond), codes('TARGET_VERSION_CHANGED'));
    const fresh = await siteDetail(second, site.nav.id);
    const held = await acquireSite(second, fresh);
    await assert.rejects(() => saveSite(second, held, { items: [] }, false, loadedBySecond.revision), codes('TARGET_VERSION_CHANGED'));
    // The second editor's lease lapses, the first one takes over: the stale lease cannot write any more.
    await sql(session, 'UPDATE site_entry SET "expiresAt"=now()-interval \'1 second\' WHERE id=$1', [site.nav.id]);
    const takeover = await acquireSite(be, await siteDetail(be, site.nav.id));
    await assert.rejects(() => saveSite(second, held, { items: [] }), codes('EDIT_LEASE_LOST'));
    await releaseSite(be, takeover);
    const after = await siteDetail(be, site.nav.id);
    assert.equal(after.headVersion, 4, 'une seule version ajoutée par les deux éditeurs');
    assert.deepEqual(after.versions[0].document.items.map(i => i.id), results[0].status === 'fulfilled' ? ['table', 'journal'] : ['journal'], 'la version enregistrée est celle du premier éditeur');
    assert.equal(after.versions.length, 4);
    const actors = new Set((await sql(session, 'SELECT "actorId" FROM site_lease_event WHERE "entryId"=$1', [site.nav.id])).rows.map(e => e.actorId));
    assert.equal(actors.size, 2, 'les baux des deux éditeurs sont tracés');
    site.nav = after;
    return { reserved: 'EDIT_RESERVED', parallelSave: 'TARGET_VERSION_CHANGED', staleRevision: 'TARGET_VERSION_CHANGED', staleLease: 'EDIT_LEASE_LOST', headVersion: after.headVersion };
  });

  await check('S21b — lien cassé et traduction manquante signalés avant enregistrement, refusés à l’écriture', async () => {
    const broken = { items: [
      { id: 'absente', labels: { fr: 'Absente', en: 'Missing' }, target: { type: 'page', pages: { fr: '999999', en: site.enPage.id } } },
      { id: 'langue', labels: { fr: 'Mauvaise langue', en: 'Wrong' }, target: { type: 'page', pages: { fr: site.enPage.id, en: site.enPage.id } } },
      { id: 'supprime', labels: { fr: 'Verre', en: 'Glass' }, target: { type: 'product', productId: products.verre.id } },
      { id: 'article', labels: { fr: 'Article', en: 'Article' }, target: { type: 'article', entryId: '999999' } },
      { id: 'sans-en', labels: { fr: 'Sans anglais' }, target: { type: 'page', pages: { fr: site.frPage.id } } },
    ] };
    const report = await checkSite(be, 'navigation', broken, site.nav.id);
    assert.equal(report.blocking, true);
    const found = report.issues.map(i => [i.code, i.path, i.language, i.blocking]);
    assert.deepEqual(found.filter(i => i[0] === 'LINK_BROKEN'), [
      ['LINK_BROKEN', 'items[0].target.pages.fr', 'fr', true], ['LINK_BROKEN', 'items[1].target.pages.fr', 'fr', true],
      ['LINK_BROKEN', 'items[2].target', null, true], ['LINK_BROKEN', 'items[3].target', null, true]]);
    assert.deepEqual(found.filter(i => i[0] === 'TRANSLATION_MISSING'), [
      ['TRANSLATION_MISSING', 'items[4].labels', 'en', false], ['TRANSLATION_MISSING', 'items[4].target.pages', 'en', false]]);
    const before = await siteDetail(be, site.nav.id);
    let held = await acquireSite(be, before);
    await assert.rejects(() => saveSite(be, held, broken), codes('SITE_LINK_BROKEN'));
    await assert.rejects(() => createEntry(be, 'navigation', 'pied', broken), codes('SITE_LINK_BROKEN'));
    assert.equal((await sql(session, 'SELECT count(*)::int AS n FROM site_entry WHERE handle=\'pied\'')).rows[0].n, 0);
    const untranslated = { items: [site.pageLink, broken.items[4]] };
    assert.equal((await checkSite(be, 'navigation', untranslated)).blocking, false);
    await assert.rejects(() => saveSite(be, held, untranslated, true), codes('SITE_TRANSLATION_MISSING'));
    assert.equal((await siteDetail(be, site.nav.id)).headVersion, before.headVersion, 'rien n’est enregistré');
    held = await saveSite(be, held, untranslated, false);
    const draft = (await siteDetail(be, site.nav.id)).versions[0];
    assert.equal(draft.state, 'draft'); assert.equal(draft.warnings.length, 2);
    // Missing translation in the English rendering: the link is not shown, the notice says why.
    const enRender = text((await openPreview(session, (await issue(be, site.enPage, 1)).url, browser)).page.body);
    assert.doesNotMatch(enRender, /data-link="sans-en"/); assert.match(enRender, /data-notice="translation-missing"/);
    // A link valid when saved, broken afterwards (product deleted): omitted and reported at rendering.
    held = await saveSite(be, held, { items: [site.pageLink, { id: 'bol', labels: { fr: 'Le bol', en: 'The bowl' }, target: { type: 'product', productId: products.bol.id } }] }, true);
    assert.equal((await be.query('mutation($id:ID!){deleteProduct(id:$id){result}}', { id: products.bol.id })).deleteProduct.result, 'DELETED');
    const frRender = text((await openPreview(session, (await issue(be, site.frPage, 1)).url, browser)).page.body);
    assert.doesNotMatch(frRender, /data-link="bol"/); assert.match(frRender, /data-notice="link-broken"/);
    await releaseSite(be, held);
    // Media and article address checks.
    await assert.rejects(() => createEntry(be, 'theme', 'essai', { accent: 'encre', font: 'sans', logoMediaId: '999999', footer: { fr: 'x', en: 'y' } }), codes('SITE_MEDIA_MISSING'));
    await assert.rejects(() => createEntry(be, 'media', 'absent', { assetId: '999999', translations: { fr: { alt: 'x', caption: '' } } }), codes('SITE_MEDIA_MISSING'));
    await assert.rejects(() => createEntry(be, 'article', 'doublon', { coverMediaId: null, translations: { fr: { slug: 'carafe-soufflee', title: 'Doublon', summary: '', blocks: [] } } }), codes('SITE_SLUG_TAKEN'));
    await assert.rejects(() => createEntry(be, 'article', 'produit-supprime', { coverMediaId: null, translations: { fr: { slug: 'verre', title: 'Verre', summary: '', blocks: [{ id: 'p', type: 'product', productId: products.verre.id }] } } }), codes('SITE_LINK_BROKEN'));
    await assert.rejects(() => createEntry(be, 'theme', 'couleur-libre', { accent: '#ff0000', font: 'sans', logoMediaId: null, footer: {} }), codes('INVALID_CONTENT'));
    await assert.rejects(() => createEntry(be, 'media', 'autre-langue', { assetId: '1', translations: { de: { alt: 'x', caption: '' } } }), codes('INVALID_CONTENT'));
    // Article without English: the English rendering shows no text from another language.
    const frOnly = await createEntry(be, 'article', 'brouillon-fr', { coverMediaId: null, translations: { fr: { slug: 'brouillon-fr', title: 'Brouillon français S21b', summary: '', blocks: [{ id: 't', type: 'text', text: 'Texte français seulement.' }] } } });
    const missingEn = (await openPreview(session, (await issueArticle(be, frOnly, 1, 'en')).url, browser)).page;
    assert.equal(missingEn.status, 422); assert.match(missingEn.body, /data-state="untranslated"/); assert.match(missingEn.body, /Traduction EN manquante/);
    assert.doesNotMatch(missingEn.body, /Texte français seulement/);
    return { checked: found.length, save: 'SITE_LINK_BROKEN', validate: 'SITE_TRANSLATION_MISSING', missingEnglish: missingEn.status };
  });

  await check('S21b — droits, canal et accès public : rien hors de l’administration et de l’aperçu lié', async () => {
    const password = randomBytes(24).toString('hex'); secrets.push(password);
    const reader = await createMember(admin, [fixtures.channels.be.id], 's21b-reader', password, ['ReadContent', 'ReadCatalog']);
    const read = apiClient(session, { channel: fixtures.channels.be.token }); await read.login(reader.email, password);
    assert.equal((await siteDetail(read, site.nav.id)).id, site.nav.id);
    await assert.rejects(() => createEntry(read, 'navigation', 'lecteur', { items: [] }), codes('FORBIDDEN'));
    await assert.rejects(() => acquireSite(read, site.nav), codes('FORBIDDEN'));
    await assert.rejects(() => siteDetail(us, site.nav.id), codes('CONTENT_NOT_FOUND'));
    assert.equal((await us.query('query{siteEntries(kind:"navigation"){totalItems}}')).siteEntries.totalItems, 0);
    await assert.rejects(() => issueArticle(us, site.article, 2, 'en'), codes('CONTENT_NOT_FOUND'));
    await assert.rejects(() => apiClient(session, { channel: fixtures.channels.be.token, shop: true }).query('query{siteEntries(kind:"article"){totalItems}}'), /siteEntries/);
    for (const pathname of ['/fr/blog/carafe-soufflee', '/en/blog/blown-carafe', '/fr/notre-table', '/en/our-table']) {
      const response = await storefront(session, pathname);
      assert.equal(response.status, 404, pathname); assert.doesNotMatch(response.body, /carafe soufflée|blown carafe|Notre table/i);
    }
    return { reader: 'FORBIDDEN', otherChannel: 'CONTENT_NOT_FOUND', publicRoutes: 404 };
  });

  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = secrets.reduce((value, secret) => value.replaceAll(secret, '[REDACTED]'), String(error.stack));
  console.error(report.error);
} finally {
  await stopService(shop); await stopService(api); if (db) await db.stop();
  report.finishedAt = new Date().toISOString(); report.servicesStopped = true; report.sourceSha256 = {};
  for (const dir of ['apps/commerce/src/plugins/publication', 'apps/dashboard/src/extensions/publication', 'apps/storefront/src', 'infra/tests/s21']) {
    for (const entry of await readdir(path.join(root, dir), { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue; const file = path.join(entry.parentPath, entry.name);
      report.sourceSha256[path.relative(root, file)] = createHash('sha256').update(await readFile(file)).digest('hex');
    }
  }
  const serialized = secrets.reduce((value, secret) => value.replaceAll(secret, '[REDACTED]'), JSON.stringify(report, null, 2));
  await writeFile(path.join(output, 'integration.json'), serialized + '\n');
  console.log(`S21 : ${report.status}, ${report.cases.filter(c => c.status === 'passed').length}/${report.cases.length}`);
}
if (report.status !== 'passed') process.exit(1);
// S21c (publication, retour arrière, cache), S21d (édition par conversation) puis S21e (code de thème isolé : tentatives
// d'évasion avec contrôle positif, puis parcours de publication) : chacun sa session jetable et son rapport.
for (const script of ['infra/tests/s21/publication.mjs', 'infra/tests/s21/conversation.mjs', 'infra/tests/s21/theme-code.mjs']) {
  const { status } = spawnSync(process.execPath, [script], { cwd: root, stdio: 'inherit' });
  if (status !== 0) process.exit(1);
}
process.exit(0);
