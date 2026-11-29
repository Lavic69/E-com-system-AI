import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { apiClient, createMember } from '../s10/runtime.mjs';
import { seed } from '../s10/fixtures.mjs';
import { makeSession, merchantLogin, merchantLogout, openPreview, previewSecret, root, sql, startApi, startPostgres, startStorefront, stopService, storefront, freePort } from './harness.mjs';

const output = path.join(root, 'docs/livraisons/S21/preuves');
await mkdir(output, { recursive: true });
const report = { startedAt: new Date().toISOString(), base_sha: 'f861ebe9acc091ef33d3ff4f6a3d1c1ca03a2257', status: 'running', cases: [] };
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
    db = await startPostgres(session); api = await startApi(session);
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
    assert.equal(report.migrations.length, 5, 'S21 jalon 1 n’ajoute aucune migration');
    shop = await startStorefront(session);
    browser = await merchantLogin(session);
    return { migrations: report.migrations, theme: shop.theme };
  });

  await check('Identité du thème : stable, exposée par la santé et chaque réponse', async () => {
    const health = JSON.parse((await storefront(session, '/health')).body);
    assert.match(health.theme.id, /^boutique@1\.0\.0\+sha256:[0-9a-f]{16}$/);
    assert.match(health.theme.digest, /^sha256:[0-9a-f]{64}$/);
    assert.deepEqual(health.theme.contentSchemas, ['local-preview-1']);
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
process.exit(report.status === 'passed' ? 0 : 1);
