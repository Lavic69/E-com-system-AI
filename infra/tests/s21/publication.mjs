// S21c — publication locale, retour arrière et cache, contre l'API Vendure, PostgreSQL et le storefront réels.
// Session jetable sous .data/s21-test-*, ports libres. Rapport : docs/livraisons/S21/preuves/publication.json.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createStorefront } from '../../../apps/storefront/src/server.ts';
import { leaks, mixedKeys } from '../../../apps/storefront/test/leaks.ts';
import { seed } from '../s10/fixtures.mjs';
import { apiClient, createMember } from '../s10/runtime.mjs';
import { makeSession, merchantLogin, openPreview, previewSecret, root, sql, startApi, startPostgres, startStorefront, stopService, storefront } from './harness.mjs';

const output = path.join(root, 'docs/livraisons/S21/preuves');
await mkdir(output, { recursive: true });
const report = { startedAt: new Date().toISOString(), status: 'running', cases: [] };
const secrets = [];
let db, api, shop, session;
async function check(name, work) {
  const item = { name, status: 'running' }; report.cases.push(item);
  try { const evidence = await work(); if (evidence) item.evidence = evidence; item.status = 'passed'; console.log(`✓ ${name}`); }
  catch (error) { item.status = 'failed'; throw error; }
}
const text = html => html.replace(/\s+/gu, ' ');
const codes = (...expected) => error => expected.some(code => error.codes?.includes(code)) || assert.fail(`code attendu ${expected} : ${error.codes ?? error.message}`);
const sha = value => `sha256:${createHash('sha256').update(value, 'utf8').digest('hex')}`;

// ---- Content (S11 pages, S21b entries) ----
const pageFields = 'id revision headVersion fencingToken selectedVersion';
const doc = (title, blocks) => ({ title, blocks });
const createPage = (who, slug, lang, document) => who.query(`mutation($input:CreateContentPageInput!){createContentPage(input:$input){${pageFields}}}`, { input: { slug, languageCode: lang, document } }).then(d => d.createContentPage);
const pageDetail = (who, id) => who.query(`query($id:ID!){contentPage(id:$id){${pageFields}}}`, { id }).then(d => d.contentPage);
/** New validated version of a page, selected for publication. */
async function selectPage(who, id, document) {
  let page = await pageDetail(who, id);
  page = (await who.query(`mutation($id:ID!,$r:Int!){acquireContentLease(pageId:$id,expectedRevision:$r){${pageFields}}}`, { id, r: page.revision })).acquireContentLease;
  page = (await who.query(`mutation($input:SaveContentVersionInput!){saveContentVersion(input:$input){${pageFields}}}`, { input: { pageId: id, expectedRevision: page.revision, fencingToken: page.fencingToken, document, validate: true } })).saveContentVersion;
  page = (await who.query(`mutation($input:SelectContentVersionInput!){selectContentVersion(input:$input){${pageFields}}}`, { input: { pageId: id, expectedRevision: page.revision, fencingToken: page.fencingToken, version: page.headVersion } })).selectContentVersion;
  return (await who.query(`mutation($id:ID!,$t:Int!){releaseContentLease(pageId:$id,fencingToken:$t){${pageFields}}}`, { id, t: page.fencingToken })).releaseContentLease;
}
const entryFields = 'id revision headVersion fencingToken';
/** Site entry created then saved as a validated version. */
async function validatedEntry(who, kind, handle, document) {
  let entry = (await who.query(`mutation($input:CreateSiteEntryInput!){createSiteEntry(input:$input){${entryFields}}}`, { input: { kind, handle, document } })).createSiteEntry;
  entry = (await who.query(`mutation($id:ID!,$r:Int!){acquireSiteLease(entryId:$id,expectedRevision:$r){${entryFields}}}`, { id: entry.id, r: entry.revision })).acquireSiteLease;
  entry = (await who.query(`mutation($input:SaveSiteVersionInput!){saveSiteVersion(input:$input){${entryFields}}}`, { input: { entryId: entry.id, expectedRevision: entry.revision, fencingToken: entry.fencingToken, document, validate: true } })).saveSiteVersion;
  return (await who.query(`mutation($id:ID!,$t:Int!){releaseSiteLease(entryId:$id,fencingToken:$t){${entryFields}}}`, { id: entry.id, t: entry.fencingToken })).releaseSiteLease;
}

// ---- Publication ----
const S = `market publicUrl revision pending selectionDigest selectionCount issues{code path message}
  lease{state holder expiresAt fencingToken heldByMe}
  current{id publicId revision kind artifactId artifactDigest document evidence}
  publications{id publicId revision kind artifactId restoresPublicationId current}
  artifacts{id publicId digest selectionDigest themeVersion routeCount published everPublished matchesSelection verificationRefs}`;
const A = 'id publicId digest selectionDigest themeVersion routeCount verificationRefs published matchesSelection';
const state = who => who.query(`query{sitePublication{${S}}}`).then(d => d.sitePublication);
const acquire = (who, revision) => who.query(`mutation($r:Int!){acquirePublicationLease(expectedRevision:$r){${S}}}`, { r: revision }).then(d => d.acquirePublicationLease);
const release = (who, token) => who.query(`mutation($t:Int!){releasePublicationLease(fencingToken:$t){${S}}}`, { t: token }).then(d => d.releasePublicationLease);
const build = (who, st) => who.query(`mutation($input:BuildSiteArtifactInput!){buildSiteArtifact(input:$input){${A}}}`, { input: { expectedRevision: st.revision, fencingToken: st.lease.fencingToken } }).then(d => d.buildSiteArtifact);
const publish = (who, st, artifactId, overrides = {}) => who.query(`mutation($input:PublishSiteArtifactInput!){publishSiteArtifact(input:$input){${S}}}`,
  { input: { artifactId, expectedRevision: st.revision, fencingToken: st.lease.fencingToken, ...overrides } }).then(d => d.publishSiteArtifact);
const rollback = (who, st, publicationId) => who.query(`mutation($input:RollbackSitePublicationInput!){rollbackSitePublication(input:$input){${S}}}`,
  { input: { publicationId, expectedRevision: st.revision, fencingToken: st.lease.fencingToken } }).then(d => d.rollbackSitePublication);
/** Current state with the publication lease held by `who`. */
async function held(who) { const st = await state(who); return st.lease.heldByMe ? st : acquire(who, st.revision); }
async function buildAndPublish(who) { const st = await held(who); const artifact = await build(who, st); return { artifact, state: await publish(who, st, artifact.id) }; }

const events = async (id) => (await sql(session, 'SELECT id, document FROM s12_outbox WHERE id = $1', [id])).rows;
const publicationEvents = async () => (await sql(session, "SELECT id FROM s12_outbox WHERE document->'source'->>'module' = 'publication' ORDER BY created_at, id")).rows.map(row => row.id);
/** The pointer as stored, with proof that the artifact it designates is complete (text matches digest). */
async function pointer(channelId) {
  const { rows } = await sql(session, `SELECT p.revision, pub.id AS "publicationId", pub.kind, a.id AS "artifactId", a.digest, a.manifest
    FROM site_publication_pointer p LEFT JOIN site_publication pub ON pub.id = p."publicationId" LEFT JOIN site_artifact a ON a.id = pub."artifactId" WHERE p."channelId" = $1`, [channelId]);
  const row = rows[0];
  if (!row) return { revision: 0, artifactId: null, complete: null };
  return { revision: row.revision, publicationId: row.publicationId, kind: row.kind, artifactId: row.artifactId, digest: row.digest,
    complete: row.manifest === null ? null : sha(row.manifest) === row.digest && JSON.parse(row.manifest).schema === 'site-artifact-1' };
}
async function tables(names) {
  const result = {};
  for (const name of names) {
    const { rows } = await sql(session, `SELECT count(*)::int AS n, coalesce(md5(string_agg(t::text, '|' ORDER BY t.id)), '') AS d FROM "${name}" t`);
    result[name] = `${rows[0].n} ligne(s) · md5 ${rows[0].d}`;
  }
  return result;
}
const commerceTables = ['order', 'order_line', 'payment', 'refund', 'shipping_line', 'surcharge', 'order_modification', 'fulfillment', 'stock_movement', 'customer', 'address'];
const contentTables = ['content_page', 'content_revision', 'content_lease_event', 'site_entry', 'site_entry_version', 'site_lease_event'];
const publicPage = async pathname => { const response = await storefront(session, pathname); return { ...response, text: text(response.body) }; };
/** The API killed itself: the request fails, the process is gone. */
async function interrupted(action) {
  const exited = once(api, 'exit');
  await assert.rejects(action);
  const [code, signal] = await exited;
  assert.equal(signal, 'SIGKILL', `arrêt attendu par SIGKILL (code ${code})`);
  api = undefined;
}

let admin, be, us, fixtures, browser, editor, second, carafe, verre, ids = {}, artifacts = {};
const marker = (market, language, version) => `ctx:${market}:${language}:v${version}`;
const home = (market, language, version) => doc(`Titre ${marker(market, language, version)}`, [
  { id: 't', type: 'text', text: `Texte ${marker(market, language, version)}` }, { id: 'p', type: 'product', productId: carafe.id }]);

try {
  await check('Démarrage : PostgreSQL, API G1 + publication, storefront, deux marchés, un produit vendu en EUR et en USD', async () => {
    session = await makeSession(); secrets.push(session.adminPassword, session.databasePassword, session.cookieSecret, previewSecret(session));
    db = await startPostgres(session);
    api = await startApi(session);
    fixtures = await seed(session); secrets.push(fixtures.password);
    admin = apiClient(session); await admin.login();
    be = apiClient(session, { channel: fixtures.channels.be.token }); await be.login();
    us = apiClient(session, { channel: fixtures.channels.us.token }); await us.login();
    report.migrations = (await sql(session, 'SELECT name FROM migrations ORDER BY id')).rows.map(r => r.name);
    assert.deepEqual(report.migrations.slice(-4), ['SiteEntries1795982392540', 'SiteRelease1795986493729', 'PageEditProposals1795989252468', 'ThemeCode1795989360855']);
    await admin.query('mutation($input:UpdateChannelInput!){updateChannel(input:$input){... on Channel{id}}}', { input: { id: fixtures.channels.be.id, availableLanguageCodes: ['fr', 'en'] } });
    // Countries, a zero tax rate, shipping and Vendure's dummy payment: what a real local order needs.
    const zone = (await admin.query('query{zones{items{id}}}')).zones.items[0];
    const countries = [];
    for (const [code, name] of [['BE', 'Belgique'], ['US', 'États-Unis']]) countries.push((await admin.query('mutation($input:CreateCountryInput!){createCountry(input:$input){id}}',
      { input: { code, enabled: true, translations: [{ languageCode: 'fr', name }, { languageCode: 'en', name }] } })).createCountry.id);
    await admin.query('mutation($id:ID!,$members:[ID!]!){addMembersToZone(zoneId:$id,memberIds:$members){id}}', { id: zone.id, members: countries });
    await admin.query('mutation($input:CreateTaxRateInput!){createTaxRate(input:$input){id}}', { input: { name: 'S21c - taxe à zéro', enabled: true, value: 0, categoryId: fixtures.tax.id, zoneId: zone.id } });
    await be.query('mutation($input:CreateShippingMethodInput!){createShippingMethod(input:$input){id}}', { input: { code: 's21c-livraison', fulfillmentHandler: 'manual-fulfillment',
      checker: { code: 'default-shipping-eligibility-checker', arguments: [{ name: 'orderMinimum', value: '0' }] },
      calculator: { code: 'default-shipping-calculator', arguments: [{ name: 'rate', value: '500' }, { name: 'includesTax', value: 'auto' }, { name: 'taxRate', value: '0' }] },
      translations: [{ languageCode: 'fr', name: 'Livraison de recette', description: '' }] } });
    await be.query('mutation($input:CreatePaymentMethodInput!){createPaymentMethod(input:$input){id}}', { input: { code: 's21c-paiement', enabled: true,
      handler: { code: 'dummy-payment-handler', arguments: [{ name: 'automaticSettle', value: 'true' }] }, translations: [{ languageCode: 'fr', name: 'Paiement fictif', description: '' }] } });
    const product = async (slug, name, sku, price) => {
      const created = (await be.query('mutation($input:CreateProductInput!){createProduct(input:$input){id}}', { input: { translations: ['fr', 'en'].map(languageCode => ({ languageCode, name, slug, description: 'Recette S21c' })) } })).createProduct;
      const [variant] = (await be.query('mutation($input:[CreateProductVariantInput!]!){createProductVariants(input:$input){id}}', { input: [{ productId: created.id, sku, price,
        stockLevels: [{ stockLocationId: fixtures.locations[0].id, stockOnHand: 40 }], translations: ['fr', 'en'].map(languageCode => ({ languageCode, name })) }] })).createProductVariants;
      return { id: created.id, variantId: variant.id };
    };
    carafe = await product('carafe', 'Carafe', 'S21C-CARAFE', 1290);
    verre = await product('verre', 'Verre', 'S21C-VERRE', 990);
    await be.query('mutation($input:AssignProductsToChannelInput!){assignProductsToChannel(input:$input){id}}', { input: { productIds: [carafe.id], channelId: fixtures.channels.us.id, priceFactor: 1 } });
    await us.query('mutation($input:[UpdateProductVariantInput!]!){updateProductVariants(input:$input){id}}', { input: [{ id: carafe.variantId, price: 1590 }] });
    shop = await startStorefront(session);
    browser = await merchantLogin(session);
    editor = apiClient(session, { channel: fixtures.channels.be.token });
    await createMember(admin, [fixtures.channels.be.id], 's21c-editeur', fixtures.password, ['ReadContent', 'EditContent', 'SelectContent']);
    await editor.login('s21c-editeur@local.test', fixtures.password);
    second = apiClient(session, { channel: fixtures.channels.be.token });
    await createMember(admin, [fixtures.channels.be.id], 's21c-publication', fixtures.password, ['ReadContent', 'PublishSite']);
    await second.login('s21c-publication@local.test', fixtures.password);
    return { migrations: report.migrations.length, theme: shop.theme };
  });

  await check('Contenu préparé : pages sélectionnées, navigation, thème, article et média validés ; rien n’est public', async () => {
    for (const [language] of [['fr'], ['en']]) {
      ids[`be-${language}`] = (await createPage(be, 'accueil', language, home('belgique', language, 0))).id;
      await selectPage(be, ids[`be-${language}`], home('belgique', language, 1));
    }
    ids['us-en'] = (await createPage(us, 'accueil', 'en', home('etats-unis', 'en', 0))).id;
    await selectPage(us, ids['us-en'], home('etats-unis', 'en', 1));
    // Never selected: must never be public.
    ids.draft = (await createPage(be, 'secret', 'fr', doc('BROUILLON-PRIVE-S21C', [{ id: 't', type: 'text', text: 'BROUILLON-PRIVE-S21C jamais sélectionné.' }]))).id;
    const asset = (await be.upload()).createAssets[0];
    const media = await validatedEntry(be, 'media', 'photo', { assetId: asset.id, translations: { en: { alt: 'Carafe on a table', caption: 'Blown glass' }, fr: { alt: 'Carafe sur une table', caption: 'Verre soufflé' } } });
    ids.article = (await validatedEntry(be, 'article', 'carafe-soufflee', { coverMediaId: media.id, translations: {
      en: { slug: 'blown-carafe', title: 'A blown carafe', summary: 'Standfirst.', blocks: [{ id: 't', type: 'text', text: 'Article in English.' }] },
      fr: { slug: 'carafe-soufflee', title: 'Une carafe soufflée', summary: 'Chapô.', blocks: [{ id: 't', type: 'text', text: 'Article en français.' }, { id: 'm', type: 'media', mediaId: media.id }, { id: 'p', type: 'product', productId: carafe.id }] },
    } })).id;
    await validatedEntry(be, 'navigation', 'principale', { items: [
      { id: 'accueil', labels: { en: 'Home', fr: 'Accueil' }, target: { type: 'page', pages: { en: ids['be-en'], fr: ids['be-fr'] } } },
      { id: 'journal', labels: { en: 'Journal', fr: 'Le journal' }, target: { type: 'article', entryId: ids.article } },
      { id: 'carafe', labels: { en: 'The carafe', fr: 'La carafe' }, target: { type: 'product', productId: carafe.id } }] });
    await validatedEntry(be, 'theme', 'boutique', { accent: 'foret', font: 'serif', logoMediaId: media.id, footer: { en: 'pied belgique en', fr: 'pied belgique fr' } });
    await validatedEntry(us, 'theme', 'boutique', { accent: 'terre', font: 'sans', logoMediaId: null, footer: { en: 'pied etats-unis en' } });
    const st = await state(be);
    assert.equal(st.market, 'belgique'); assert.equal(st.revision, 0); assert.equal(st.current, null); assert.equal(st.pending, true);
    assert.deepEqual(st.issues, []); assert.equal(st.selectionCount, 6, 'deux pages, un article, la navigation, le thème, un média');
    assert.equal((await state(us)).market, 'etats-unis');
    for (const pathname of ['/belgique', '/belgique/fr', '/belgique/fr/accueil', '/etats-unis/en/accueil']) {
      const page = await publicPage(pathname);
      assert.equal(page.status, 404, pathname); assert.doesNotMatch(page.text, /ctx:|Carafe|BROUILLON/);
    }
    assert.equal((await apiClient(session, { shop: true }).query('query{publishedSite(market:"belgique"){publicationId}}')).publishedSite, null);
    return { market: st.market, publicUrl: st.publicUrl, selection: st.selectionCount };
  });

  await check('Refus sans permission : un éditeur sans PublishSite ne réserve, ne construit, ne publie et ne revient en arrière sur rien', async () => {
    const st = await state(editor); // reading the state only needs ReadContent
    assert.equal(st.revision, 0);
    const fake = { revision: 0, lease: { fencingToken: 1 } };
    await assert.rejects(() => acquire(editor, 0), codes('FORBIDDEN'));
    await assert.rejects(() => build(editor, fake), codes('FORBIDDEN'));
    await assert.rejects(() => publish(editor, fake, '1'), codes('FORBIDDEN'));
    await assert.rejects(() => rollback(editor, fake, '1'), codes('FORBIDDEN'));
    await assert.rejects(() => state(apiClient(session, { channel: fixtures.channels.be.token })), codes('FORBIDDEN'));
    // A member of the Belgian channel has no access to the United States' publication.
    const elsewhere = apiClient(session, { channel: fixtures.channels.us.token });
    await elsewhere.login('s21c-publication@local.test', fixtures.password);
    await assert.rejects(() => acquire(elsewhere, 0), codes('FORBIDDEN'));
    assert.equal((await sql(session, 'SELECT count(*)::int AS n FROM site_artifact')).rows[0].n, 0);
    assert.equal((await sql(session, 'SELECT count(*)::int AS n FROM site_publication')).rows[0].n, 0);
    assert.deepEqual(await publicationEvents(), []);
    return { refused: ['acquirePublicationLease', 'buildSiteArtifact', 'publishSiteArtifact', 'rollbackSitePublication'], code: 'FORBIDDEN' };
  });

  await check('Bail de publication : requis, exclusif, et un bail expiré ou remplacé ne publie plus', async () => {
    await assert.rejects(() => build(be, { revision: 0, lease: { fencingToken: 0 } }), codes('EDIT_LEASE_LOST'));
    let st = await acquire(be, 0);
    assert.equal(st.lease.heldByMe, true); assert.equal(st.lease.state, 'active');
    await assert.rejects(() => acquire(second, 0), codes('EDIT_RESERVED'));
    await assert.rejects(() => build(second, st), codes('EDIT_LEASE_LOST'), 'le jeton d’un autre membre ne sert à rien');
    artifacts.v1 = await build(be, st);
    assert.match(artifacts.v1.digest, /^sha256:[0-9a-f]{64}$/); assert.equal(artifacts.v1.published, false); assert.equal(artifacts.v1.routeCount, 4);
    assert.equal((await build(be, st)).id, artifacts.v1.id, 'même sélection, même thème : même artefact');
    // Built, not published: nothing public, and the Shop API does not serve this artifact.
    assert.equal((await publicPage('/belgique/fr/accueil')).status, 404);
    assert.equal((await apiClient(session, { shop: true }).query('query($a:String!){publishedArtifact(market:"belgique",artifactId:$a){id}}', { a: artifacts.v1.publicId })).publishedArtifact, null);
    await sql(session, 'UPDATE site_publication_pointer SET "expiresAt" = now() - interval \'1 second\' WHERE "channelId" = $1', [fixtures.channels.be.id]);
    assert.equal((await state(be)).lease.state, 'expired');
    await assert.rejects(() => publish(be, st, artifacts.v1.id), codes('EDIT_LEASE_LOST'));
    const taken = await acquire(second, 0);
    assert.equal(taken.lease.fencingToken, st.lease.fencingToken + 1);
    await assert.rejects(() => publish(be, st, artifacts.v1.id), codes('EDIT_LEASE_LOST'), 'ancien jeton refusé après reprise');
    await assert.rejects(() => build(be, st), codes('EDIT_LEASE_LOST'));
    await release(second, taken.lease.fencingToken);
    assert.equal((await pointer(fixtures.channels.be.id)).revision, 0);
    assert.deepEqual(await publicationEvents(), []);
    const journal = (await sql(session, 'SELECT kind, "fencingToken", "actorId" FROM site_publication_lease_event WHERE "channelId" = $1 ORDER BY id', [fixtures.channels.be.id])).rows;
    assert.deepEqual(journal.map(row => row.kind), ['acquired', 'acquired', 'released']);
    assert.notEqual(journal[0].actorId, journal[1].actorId);
    await assert.rejects(() => sql(session, 'UPDATE site_artifact SET manifest = \'{}\' WHERE id = $1', [artifacts.v1.id]), /immutable/);
    await assert.rejects(() => sql(session, 'DELETE FROM site_artifact WHERE id = $1', [artifacts.v1.id]), /immutable/);
    return { artifact: artifacts.v1.publicId, digest: artifacts.v1.digest, refusedAfterExpiry: 'EDIT_LEASE_LOST', reservedForOther: 'EDIT_RESERVED', journal: journal.map(row => row.kind) };
  });

  await check('Première publication : pointeur basculé, preuve et contrat enregistrés, événement durable unique, boutique servie', async () => {
    let st = await held(be);
    st = await publish(be, st, artifacts.v1.id);
    assert.equal(st.revision, 1); assert.equal(st.pending, false);
    assert.equal(st.current.publicId, `pub-${fixtures.channels.be.id}-1`); assert.equal(st.current.kind, 'publish');
    assert.equal(st.current.artifactDigest, artifacts.v1.digest);
    const document = st.current.document;
    assert.equal(document.state, 'published'); assert.equal(document.revision, 1); assert.equal(document.previousPublicationId, null);
    assert.deepEqual(document.artifact, { id: artifacts.v1.publicId, digest: artifacts.v1.digest, verificationRefs: artifacts.v1.verificationRefs });
    assert.equal(document.themeVersion, shop.theme); assert.match(document.publishedAt, /Z$/);
    assert.deepEqual([document.scope.marketId, document.scope.languageCode, document.scope.currencyCode], [`vendure-channel:${fixtures.channels.be.id}`, 'fr', 'EUR']);
    assert.deepEqual([document.cache.experimentId, document.cache.experimentVersion, document.cache.variantId, document.cache.audiencePartition], ['none', 'none', 'none', 'public']);
    assert.equal(st.current.evidence.selectionVerified, true); assert.equal(st.current.evidence.digestVerified, true);
    assert.deepEqual(st.current.evidence.pointerRevision, { from: 0, to: 1 });
    const [event, ...others] = await events(`publication-switch:${fixtures.channels.be.id}:1`);
    assert.equal(others.length, 0);
    assert.equal(event.document.type, 'site.published'); assert.equal(event.document.sequence, 1); assert.equal(event.document.source.module, 'publication');
    assert.equal(event.document.payload.artifactDigest, artifacts.v1.digest);
    await assert.rejects(() => sql(session, 'UPDATE site_publication SET "artifactId" = "artifactId" WHERE id = $1', [st.current.id]), /immutable/);
    await assert.rejects(() => publish(be, st, artifacts.v1.id), codes('PUBLICATION_ALREADY_CURRENT'));
    const page = await publicPage('/belgique/fr/accueil');
    assert.equal(page.status, 200); assert.equal(page.headers.get('x-cache'), 'MISS'); assert.equal(page.headers.get('x-publication'), st.current.publicId);
    assert.equal(page.headers.get('x-artifact'), artifacts.v1.publicId); assert.equal(page.headers.get('set-cookie'), null);
    assert.match(page.text, /Texte ctx:belgique:fr:v1/); assert.match(page.text, /data-price="1290" data-currency="EUR">12,90\s€/u);
    assert.match(page.text, /<a href="\/belgique\/fr\/accueil" data-link="accueil">Accueil<\/a>/);
    assert.match(page.text, /<a href="\/belgique\/fr\/blog\/carafe-soufflee" data-link="journal">Le journal<\/a>/);
    assert.match(page.text, /<a href="\/belgique\/fr\/produits\/carafe" data-link="carafe">La carafe<\/a>/);
    assert.match(page.text, /shop--accent-foret shop--font-serif/); assert.match(page.text, /pied belgique fr/);
    assert.match(page.text, new RegExp(`<img class="shop__logo" src="http://127\\.0\\.0\\.1:${session.apiPort}/assets/[^"]+" alt="Carafe sur une table">`));
    const article = await publicPage('/belgique/fr/blog/carafe-soufflee');
    assert.equal(article.status, 200); assert.match(article.text, /Article en français\./); assert.match(article.text, /<figcaption>Verre soufflé<\/figcaption>/);
    assert.equal((await publicPage('/belgique/en/blog/blown-carafe')).status, 200);
    assert.equal((await publicPage('/belgique/fr/produits/carafe')).status, 200);
    for (const pathname of ['/belgique/fr/secret', '/belgique/fr/blog/blown-carafe', '/belgique/fr/produits/verre', '/belgique/nl']) assert.equal((await publicPage(pathname)).status, 404, pathname);
    for (const pathname of ['/belgique/fr', '/belgique/en', '/belgique/fr/accueil', '/belgique/fr/blog/carafe-soufflee']) assert.doesNotMatch((await publicPage(pathname)).text, /BROUILLON|ctx:[a-z-]+:[a-z]+:v0/, pathname);
    // The United States publish their own site: own pointer, own artifact, own event.
    const usPublished = await buildAndPublish(us);
    artifacts.us = usPublished.artifact;
    assert.equal(usPublished.state.current.publicId, `pub-${fixtures.channels.us.id}-1`);
    assert.equal((await events(`publication-switch:${fixtures.channels.us.id}:1`)).length, 1);
    assert.match((await publicPage('/etats-unis/en/accueil')).text, /data-price="1590" data-currency="USD">\$15\.90/);
    return { publication: st.current.publicId, artifact: artifacts.v1.publicId, event: event.id, contract: document, evidence: st.current.evidence };
  });

  let candidate;
  await check('Aperçu rendu du candidat et comparaison avant/après : privé, lié à la session, jamais servi au public', async () => {
    for (const language of ['fr', 'en']) await selectPage(be, ids[`be-${language}`], home('belgique', language, 2));
    let st = await held(be);
    assert.equal(st.pending, true, 'une sélection plus récente que la version publiée');
    artifacts.v2 = await build(be, st);
    assert.notEqual(artifacts.v2.id, artifacts.v1.id); assert.equal(artifacts.v2.published, false);
    const comparison = (await be.query('query($to:ID!){compareSiteArtifacts(toArtifactId:$to){fromArtifactId toArtifactId themeChanged changes{kind id label fromVersion toVersion change} routes{languageCode path title inFrom inTo}}}', { to: artifacts.v2.id })).compareSiteArtifacts;
    assert.equal(comparison.fromArtifactId, artifacts.v1.id);
    const changed = comparison.changes.filter(item => item.change !== 'same');
    assert.deepEqual(changed.map(item => [item.kind, item.id, item.fromVersion, item.toVersion, item.change]).sort(), [['page', ids['be-en'], 2, 3, 'changed'], ['page', ids['be-fr'], 2, 3, 'changed']].sort());
    assert.equal(comparison.changes.filter(item => item.change === 'same').length, 4);
    assert.ok(comparison.routes.some(route => route.path === '/blog/carafe-soufflee' && route.languageCode === 'fr' && route.inFrom && route.inTo));
    const grant = (await be.query('mutation($id:ID!){issueArtifactPreview(artifactId:$id){grantId url expiresAt}}', { id: artifacts.v2.id })).issueArtifactPreview;
    const opened = await openPreview(session, grant.url, browser);
    assert.deepEqual(opened.steps.map(step => step.status), [303, 303, 303, 303, 200]);
    assert.equal(opened.location, `/apercu/${grant.grantId}/site/fr`);
    assert.equal(opened.page.headers.get('cache-control'), 'private, no-store');
    const preview = await storefront(session, `/apercu/${grant.grantId}/site/fr/accueil`, opened.cookie);
    assert.equal(preview.status, 200); assert.equal(preview.headers.get('cache-control'), 'private, no-store'); assert.equal(preview.headers.get('x-cache'), null);
    assert.match(text(preview.body), /Aperçu privé · artefact non publié/); assert.match(text(preview.body), /Texte ctx:belgique:fr:v2/);
    assert.match(text(preview.body), new RegExp(`href="/apercu/${grant.grantId}/site/fr/blog/carafe-soufflee"`));
    assert.match(text(preview.body), /data-price="1290" data-currency="EUR"/);
    assert.equal((await storefront(session, `/apercu/${grant.grantId}/site/fr/accueil`)).status, 401, 'sans le cookie lié à la session : rien');
    const anonymous = await openPreview(session, grant.url);
    assert.equal(anonymous.page.status, 401); assert.doesNotMatch(anonymous.page.body, /ctx:belgique:fr:v2/);
    // The public site still serves the published version, from the cache or not; the candidate is not reachable.
    for (const pass of [1, 2]) { const page = await publicPage('/belgique/fr/accueil'); assert.match(page.text, /ctx:belgique:fr:v1/, `passe ${pass}`); assert.doesNotMatch(page.text, /ctx:belgique:fr:v2/); }
    assert.equal((await apiClient(session, { shop: true }).query('query($a:String!){publishedArtifact(market:"belgique",artifactId:$a){id}}', { a: artifacts.v2.publicId })).publishedArtifact, null);
    candidate = grant;
    return { from: artifacts.v1.publicId, to: artifacts.v2.publicId, changed: changed.map(item => `${item.label} : v${item.fromVersion} → v${item.toVersion}`), privateStatus: 200, anonymousStatus: 401 };
  });

  let firstPublicationId, price = 1290;
  const reprice = async () => { price += 200; await be.query('mutation($input:[UpdateProductVariantInput!]!){updateProductVariants(input:$input){id}}', { input: [{ id: carafe.variantId, price }] }); };
  await check('Cache, deux marchés et deux versions réellement rendus ; retour arrière sans effet sur commandes, paiements ni historique du contenu', async () => {
    // A real order with a real local payment, before anything is rolled back.
    const buyer = apiClient(session, { channel: fixtures.channels.be.token, shop: true });
    const order = '__typename ... on Order{id code state totalWithTax payments{id amount state}} ... on ErrorResult{errorCode message}';
    const step = async (query, variables, name) => { const value = (await buyer.query(query, variables))[name]; assert.equal(value.__typename, 'Order', `${name} : ${value.errorCode} ${value.message}`); return value; };
    await step(`mutation($id:ID!){addItemToOrder(productVariantId:$id,quantity:2){${order}}}`, { id: carafe.variantId }, 'addItemToOrder');
    await step(`mutation($email:String!){setCustomerForOrder(input:{firstName:"Client",lastName:"Fictif",emailAddress:$email}){${order}}}`, { email: `client-${randomBytes(6).toString('hex')}@local.test` }, 'setCustomerForOrder');
    await step(`mutation{setOrderShippingAddress(input:{fullName:"Client Fictif",streetLine1:"1 rue de Test",city:"Namur",postalCode:"5000",countryCode:"BE"}){${order}}}`, {}, 'setOrderShippingAddress');
    const { eligibleShippingMethods } = await buyer.query('query{eligibleShippingMethods{id}}');
    await step(`mutation($id:[ID!]!){setOrderShippingMethod(shippingMethodId:$id){${order}}}`, { id: [eligibleShippingMethods[0].id] }, 'setOrderShippingMethod');
    await step(`mutation{transitionOrderToState(state:"ArrangingPayment"){${order}}}`, {}, 'transitionOrderToState');
    const paid = await step(`mutation{addPaymentToOrder(input:{method:"s21c-paiement",metadata:{}}){${order}}}`, {}, 'addPaymentToOrder');
    assert.equal(paid.state, 'PaymentSettled'); assert.equal(paid.payments.length, 1); assert.equal(paid.totalWithTax, 2 * 1290 + 500);

    firstPublicationId = (await state(be)).current.id;
    const proof = {};
    const base = `http://127.0.0.1:${session.storefrontPort}`;
    const cacheBefore = JSON.parse((await storefront(session, '/health')).body).cache;
    const found = await leaks(base, {
      publish: async () => { const st = await publish(be, await held(be), artifacts.v2.id); assert.equal(st.revision, 2); proof.published = st.current.publicId; },
      reprice,
      rollback: async () => {
        const commerceBefore = await tables(commerceTables), contentBefore = await tables(contentTables);
        const artifactsBefore = (await sql(session, 'SELECT count(*)::int AS n FROM site_artifact')).rows[0].n;
        const st = await rollback(be, await held(be), firstPublicationId);
        assert.equal(st.revision, 3); assert.equal(st.current.kind, 'rollback'); assert.equal(st.current.artifactDigest, artifacts.v1.digest);
        assert.equal(st.current.document.previousPublicationId, proof.published);
        assert.equal(st.pending, true, 'le contenu sélectionné reste en avance sur la version publiée : rien n’est réécrit');
        const commerceAfter = await tables(commerceTables), contentAfter = await tables(contentTables);
        assert.deepEqual(commerceAfter, commerceBefore); assert.deepEqual(contentAfter, contentBefore);
        assert.equal((await sql(session, 'SELECT count(*)::int AS n FROM site_artifact')).rows[0].n, artifactsBefore, 'aucun artefact reconstruit');
        const [event, ...others] = await events(`publication-switch:${fixtures.channels.be.id}:3`);
        assert.equal(others.length, 0); assert.equal(event.document.type, 'site.rolled_back'); assert.equal(event.document.payload.restoresPublicationId, `pub-${fixtures.channels.be.id}-1`);
        Object.assign(proof, { rolledBack: st.current.publicId, commerce: commerceAfter, content: contentAfter, order: { code: paid.code, state: paid.state, payment: paid.payments[0].state } });
      },
    }, { belgique: ['1290', '1490'], 'etats-unis': '1590' });
    assert.deepEqual(found, []);
    const cache = JSON.parse((await storefront(session, '/health')).body).cache;
    assert.ok(cache.hits - cacheBefore.hits >= 36, 'chaque adresse est resservie du cache à son second passage');
    assert.ok(cache.invalidated - cacheBefore.invalidated >= 6, 'publication et retour arrière ont vidé les rendus belges');
    // Same address, three states of the pointer: each time the response names the publication it comes from.
    const after = await publicPage('/belgique/fr/accueil');
    assert.equal(after.headers.get('x-cache'), 'HIT'); assert.equal(after.headers.get('x-publication'), proof.rolledBack); assert.equal(after.headers.get('x-artifact'), artifacts.v1.publicId);
    assert.match(after.headers.get('x-cache-partition'), new RegExp(`^vendure-channel:${fixtures.channels.be.id} fr EUR$`));
    const american = await publicPage('/etats-unis/en/accueil');
    assert.match(american.headers.get('x-cache-partition'), new RegExp(`^vendure-channel:${fixtures.channels.us.id} en USD$`));
    assert.notEqual(american.headers.get('x-cache-key'), after.headers.get('x-cache-key'));
    // The candidate preview opened before the publication was never cached nor made public by it.
    assert.equal((await storefront(session, `/apercu/${candidate.grantId}/site/fr/accueil`)).status, 401);
    for (const pathname of ['/belgique/fr', '/belgique/en', '/belgique/fr/accueil', '/etats-unis/en']) assert.doesNotMatch((await publicPage(pathname)).text, /BROUILLON/);
    return { leaks: found.length, requests: 72, cache: { hits: cache.hits - cacheBefore.hits, misses: cache.misses - cacheBefore.misses, invalidated: cache.invalidated - cacheBefore.invalidated }, ...proof };
  });

  await check('Le même contrôle, sur l’API réelle, échoue dès que la clé de cache mélange des partitions', async () => {
    const detected = {};
    for (const [name, key] of Object.entries(mixedKeys)) {
      const server = createStorefront({ apiUrl: `http://127.0.0.1:${session.apiPort}`, frameAncestors: [], cacheKey: key });
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
      try {
        const start = price;
        const found = await leaks(`http://127.0.0.1:${server.address().port}`, {
          publish: async () => publish(be, await held(be), artifacts.v2.id),
          reprice,
          rollback: async () => rollback(be, await held(be), firstPublicationId),
        }, { belgique: [String(start), String(start + 200)], 'etats-unis': '1590' });
        assert.ok(found.length > 0, `clé « ${name} » : la fuite n’a pas été détectée`);
        detected[name] = { leaks: found.length, first: found[0] };
      } finally { await new Promise(resolve => server.close(resolve)); }
    }
    // The real storefront, with the real key, went through the same switches without serving a stale rendering.
    const page = await publicPage('/belgique/fr/accueil');
    assert.match(page.text, /ctx:belgique:fr:v1/); assert.match(page.text, new RegExp(`data-price="${price}"`));
    return detected;
  });

  await check('Échec de construction provoqué : le pointeur publié reste sur l’artefact précédent', async () => {
    const before = await pointer(fixtures.channels.be.id);
    const counts = async () => (await sql(session, 'SELECT (SELECT count(*) FROM site_artifact)::int AS artifacts, (SELECT count(*) FROM site_publication)::int AS publications')).rows[0];
    const countsBefore = await counts(), eventsBefore = await publicationEvents();
    // 1. A selected page refers to a product that is then removed from the catalogue.
    ids.verre = (await createPage(be, 'verres', 'fr', doc('Nos verres', [{ id: 'p', type: 'product', productId: verre.id }]))).id;
    await selectPage(be, ids.verre, doc('Nos verres', [{ id: 't', type: 'text', text: 'Les verres.' }, { id: 'p', type: 'product', productId: verre.id }]));
    await be.query('mutation($id:ID!){deleteProduct(id:$id){result}}', { id: verre.id });
    let st = await held(be);
    assert.deepEqual(st.issues.map(issue => issue.code), ['REFERENCE_MISSING']);
    const failed = await build(be, st).then(() => assert.fail('construction attendue en échec'), error => error);
    assert.deepEqual(failed.codes, ['PUBLICATION_BUILD_FAILED']);
    // 2. The storefront, hence the theme the artifact must be verified against, is unreachable.
    await stopService(shop); shop = undefined;
    await assert.rejects(() => build(be, st), codes('PUBLICATION_BUILD_FAILED'));
    shop = await startStorefront(session);
    assert.deepEqual(await pointer(fixtures.channels.be.id), before);
    assert.equal(before.complete, true);
    assert.deepEqual(await counts(), countsBefore); assert.deepEqual(await publicationEvents(), eventsBefore);
    const page = await publicPage('/belgique/fr/accueil');
    assert.equal(page.status, 200); assert.equal(page.headers.get('x-artifact'), artifacts.v1.publicId); assert.match(page.text, /ctx:belgique:fr:v1/);
    assert.equal((await publicPage('/belgique/fr/verres')).status, 404);
    // Repaired: the page no longer refers to the removed product.
    await selectPage(be, ids.verre, doc('Nos verres', [{ id: 't', type: 'text', text: 'Les verres reviennent bientôt.' }]));
    st = await held(be);
    assert.deepEqual(st.issues, []);
    artifacts.v3 = await build(be, st);
    return { message: failed.message, pointer: { revision: before.revision, artifact: `artifact-${before.artifactId}`, complete: before.complete }, unreachableTheme: 'PUBLICATION_BUILD_FAILED' };
  });

  await check('Conflit de version : sélection changée après la construction, révision du pointeur dépassée, publications simultanées', async () => {
    const before = await pointer(fixtures.channels.be.id);
    // An editor selects another version of a page between the construction and the publication.
    await selectPage(editor, ids['be-en'], home('belgique', 'en', 3));
    let st = await held(be);
    assert.equal(st.artifacts.find(item => item.id === artifacts.v3.id).matchesSelection, false);
    await assert.rejects(() => publish(be, st, artifacts.v3.id), codes('TARGET_VERSION_CHANGED'));
    assert.deepEqual(await pointer(fixtures.channels.be.id), before);
    artifacts.v4 = await build(be, st);
    await assert.rejects(() => publish(be, st, artifacts.v4.id, { expectedRevision: st.revision - 1 }), codes('TARGET_VERSION_CHANGED'));
    await assert.rejects(() => rollback(be, { ...st, revision: st.revision - 1 }, firstPublicationId), codes('TARGET_VERSION_CHANGED'));
    assert.deepEqual(await pointer(fixtures.channels.be.id), before);
    // Two identical requests at once: the pointer moves once.
    const results = await Promise.allSettled([publish(be, st, artifacts.v4.id), publish(be, st, artifacts.v4.id)]);
    assert.deepEqual(results.map(result => result.status).sort(), ['fulfilled', 'rejected']);
    assert.ok(codes('TARGET_VERSION_CHANGED')(results.find(result => result.status === 'rejected').reason));
    const after = await pointer(fixtures.channels.be.id);
    assert.equal(after.revision, before.revision + 1); assert.equal(String(after.artifactId), artifacts.v4.id);
    assert.equal((await events(`publication-switch:${fixtures.channels.be.id}:${after.revision}`)).length, 1);
    assert.match((await publicPage('/belgique/en/accueil')).text, /ctx:belgique:en:v3/);
    return { staleSelection: 'TARGET_VERSION_CHANGED', stalePointer: 'TARGET_VERSION_CHANGED', simultaneous: 'une seule bascule', revision: after.revision };
  });

  await check('Point de protection S51 (SIMULATION de recette) : une page protégée bloque la publication et le retour arrière', async () => {
    await selectPage(be, ids['be-fr'], home('belgique', 'fr', 4));
    let st = await held(be);
    artifacts.v5 = await build(be, st);
    const before = await pointer(fixtures.channels.be.id);
    await sql(session, 'INSERT INTO s21_simulated_s51_protection VALUES ($1, true)', [ids['be-fr']]);
    await assert.rejects(() => publish(be, st, artifacts.v5.id), codes('EDIT_RESERVED'));
    await assert.rejects(() => rollback(be, st, firstPublicationId), codes('EDIT_RESERVED'));
    assert.deepEqual(await pointer(fixtures.channels.be.id), before);
    assert.match((await publicPage('/belgique/fr/accueil')).text, /ctx:belgique:fr:v2/, 'la version publiée avant la tentative reste servie');
    await sql(session, 'UPDATE s21_simulated_s51_protection SET active = false WHERE page_id = $1', [ids['be-fr']]);
    st = await publish(be, st, artifacts.v5.id);
    assert.deepEqual(st.current.evidence.protectionChecked, [ids['be-fr']]);
    assert.match((await publicPage('/belgique/fr/accueil')).text, /ctx:belgique:fr:v4/);
    return { simulation: 'table s21_simulated_s51_protection, installée par infra/tests/s21 uniquement', refused: 'EDIT_RESERVED', pointerUnchanged: `artifact-${before.artifactId}` };
  });

  await check('Interruption avant la bascule (SIGKILL) : après redémarrage, pointeur inchangé sur un artefact complet, aucun événement', async () => {
    await stopService(api); api = await startApi(session, { killAt: 'before-commit' });
    await selectPage(be, ids['be-fr'], home('belgique', 'fr', 5));
    let st = await held(be);
    artifacts.v6 = await build(be, st);
    const before = await pointer(fixtures.channels.be.id);
    const eventsBefore = await publicationEvents();
    await interrupted(() => publish(be, st, artifacts.v6.id));
    assert.equal((await publicPage('/belgique/fr/accueil')).status, 503, 'API arrêtée : état lisible, aucun rendu inventé');
    api = await startApi(session);
    const after = await pointer(fixtures.channels.be.id);
    assert.deepEqual(after, before); assert.equal(after.complete, true);
    assert.deepEqual(await publicationEvents(), eventsBefore);
    assert.equal((await events(`publication-switch:${fixtures.channels.be.id}:${before.revision + 1}`)).length, 0);
    assert.equal((await sql(session, 'SELECT count(*)::int AS n FROM site_publication WHERE "channelId" = $1 AND revision > $2', [fixtures.channels.be.id, before.revision])).rows[0].n, 0);
    assert.match((await publicPage('/belgique/fr/accueil')).text, /ctx:belgique:fr:v4/);
    // The same request, sent again after the restart, goes through once.
    st = await publish(be, await held(be), artifacts.v6.id);
    assert.equal(st.revision, before.revision + 1);
    assert.equal((await events(`publication-switch:${fixtures.channels.be.id}:${st.revision}`)).length, 1);
    assert.match((await publicPage('/belgique/fr/accueil')).text, /ctx:belgique:fr:v5/);
    return { killedAt: 'écritures faites, transaction non validée', pointerAfterRestart: { revision: after.revision, artifact: `artifact-${after.artifactId}`, complete: after.complete }, eventsAdded: 0, replay: `pub-${fixtures.channels.be.id}-${st.revision}` };
  });

  await check('Interruption après la bascule (SIGKILL) : après redémarrage, pointeur sur le nouvel artefact complet, événement présent une seule fois', async () => {
    await stopService(api); api = await startApi(session, { killAt: 'after-commit' });
    await selectPage(be, ids['be-fr'], home('belgique', 'fr', 6));
    let st = await held(be);
    artifacts.v7 = await build(be, st);
    const before = await pointer(fixtures.channels.be.id);
    await interrupted(() => publish(be, st, artifacts.v7.id));
    api = await startApi(session);
    const after = await pointer(fixtures.channels.be.id);
    assert.equal(after.revision, before.revision + 1); assert.equal(String(after.artifactId), artifacts.v7.id); assert.equal(after.complete, true);
    assert.equal(after.digest, artifacts.v7.digest);
    const id = `publication-switch:${fixtures.channels.be.id}:${after.revision}`;
    assert.equal((await events(id)).length, 1);
    // The client never got an answer and sends the same request again: refused, nothing is duplicated.
    await assert.rejects(() => publish(be, st, artifacts.v7.id), codes('TARGET_VERSION_CHANGED'));
    assert.deepEqual(await pointer(fixtures.channels.be.id), after);
    assert.equal((await events(id)).length, 1);
    assert.match((await publicPage('/belgique/fr/accueil')).text, /ctx:belgique:fr:v6/);
    // Whole history: one durable event per switch, no more, no less.
    const switches = (await sql(session, 'SELECT "channelId", revision FROM site_publication ORDER BY id')).rows.map(row => `publication-switch:${row.channelId}:${row.revision}`);
    assert.deepEqual((await publicationEvents()).sort(), [...switches].sort());
    assert.equal(new Set(switches).size, switches.length);
    return { killedAt: 'transaction validée, réponse non envoyée', pointerAfterRestart: { revision: after.revision, artifact: `artifact-${after.artifactId}`, complete: after.complete }, event: id, occurrences: 1, replay: 'TARGET_VERSION_CHANGED', switches: switches.length };
  });

  // Manifests of the local artifacts, as stored: what the delivery lists.
  const stored = (await sql(session, `SELECT a.id, a."channelId", a.digest, a."selectionDigest", a."themeVersion", a."routeCount", a."verificationRefs", a.manifest,
    (SELECT array_agg('pub-' || p."channelId" || '-' || p.revision || ' (' || p.kind || ')' ORDER BY p.revision) FROM site_publication p WHERE p."artifactId" = a.id) AS publications
    FROM site_artifact a ORDER BY a.id`)).rows;
  const directory = path.join(output, 'artefacts');
  await rm(directory, { recursive: true, force: true }); await mkdir(directory, { recursive: true });
  report.artifacts = [];
  for (const row of stored) {
    assert.equal(sha(row.manifest), row.digest);
    await writeFile(path.join(directory, `artifact-${row.id}.json`), JSON.stringify(JSON.parse(row.manifest), null, 2) + '\n');
    report.artifacts.push({ id: `artifact-${row.id}`, channelId: String(row.channelId), digest: row.digest, selectionDigest: row.selectionDigest, themeVersion: row.themeVersion,
      routes: row.routeCount, verificationRefs: row.verificationRefs, publications: row.publications ?? [], file: `artefacts/artifact-${row.id}.json` });
  }
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = secrets.reduce((value, secret) => value.replaceAll(secret, '[REDACTED]'), String(error.stack));
  console.error(report.error);
} finally {
  await stopService(shop); await stopService(api); if (db) await db.stop();
  report.finishedAt = new Date().toISOString(); report.servicesStopped = true;
  const serialized = secrets.reduce((value, secret) => value.replaceAll(secret, '[REDACTED]'), JSON.stringify(report, null, 2));
  await writeFile(path.join(output, 'publication.json'), serialized + '\n');
  console.log(`S21c : ${report.status}, ${report.cases.filter(c => c.status === 'passed').length}/${report.cases.length}`);
}
process.exit(report.status === 'passed' ? 0 : 1);
