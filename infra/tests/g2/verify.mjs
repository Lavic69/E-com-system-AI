// G2 — parcours commun : un achat fait depuis le storefront publié est visible dans l'administration et
// dans les mesures. API Vendure, worker, PostgreSQL et storefront réels ; prestataire de paiement et
// transport email simulés localement. Rapport : docs/livraisons/G2/preuves/integration.json.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { backupSession, restoreSession } from '../../dev/backup.mjs';
import { seed } from '../s10/fixtures.mjs';
import { apiClient, createMember } from '../s10/runtime.mjs';
import {
  PAYMENT_ACCOUNT, assertPortsFree, browser, kill, makeSession, pendingSchema, root, sql as query, startApi, startPostgres,
  startSimulators, startStorefront, startWorker, stopService,
} from './harness.mjs';

const output = path.join(root, 'docs/livraisons/G2/preuves');
await mkdir(output, { recursive: true });
await mkdir(path.join(root, '.data'), { recursive: true, mode: 0o700 });
const directory = await mkdtemp(path.join(root, '.data/g2-verify-'));
const report = { startedAt: new Date().toISOString(), node: process.version, vendure: '3.8.0', status: 'running', cases: [] };
const secrets = [], sessions = [];
let db, api, worker, shop, simulators, session;

async function check(name, work) {
  const item = { name, status: 'running' }; report.cases.push(item);
  try { const evidence = await work(); if (evidence) item.evidence = evidence; item.status = 'passed'; console.log(`✓ ${name}`); }
  catch (error) { item.status = 'failed'; throw error; }
}
async function eventually(work, label, timeout = 45_000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await work();
    if (value) return value;
    if (Date.now() > end) assert.fail(`État durable attendu non atteint : ${label}`);
    await delay(200);
  }
}
const sql = (text, values) => query(session, text, values);
const count = async (text, values) => (await sql(`SELECT count(*)::int AS n FROM ${text}`, values))[0].n;
const codes = (...expected) => error => expected.some(code => error.codes?.includes(code)) || assert.fail(`code attendu ${expected} : ${error.codes ?? error.message}`);
async function newSession(slot) {
  const created = await makeSession(directory, slot);
  sessions.push(created);
  secrets.push(created.adminPassword, created.databasePassword, created.cookieSecret, created.storefrontPreviewSecret, created.paymentWebhookSecret);
  return created;
}
/** Empreinte du contenu de tables : même nombre de lignes et même contenu, ligne à ligne. */
async function tables(names) {
  const result = {};
  for (const name of names) {
    const [row] = await sql(`SELECT count(*)::int AS n, coalesce(md5(string_agg(t::text, '|' ORDER BY t::text)), '') AS d FROM "${name}" t`);
    result[name] = `${row.n} ligne(s) · md5 ${row.d}`;
  }
  return result;
}
const journalDrained = () => eventually(async () => await count('s12_outbox WHERE delivered_at IS NULL') === 0, 'journal de sortie vidé par le worker');

// ---- Contenu et publication (API S11 et S21) ----
const pageFields = 'id revision headVersion fencingToken selectedVersion';
const pageDocument = (title, text, productId) => ({ title, blocks: [{ id: 'intro', type: 'text', text }, { id: 'produit', type: 'product', productId }] });
const pageDetail = (who, id) => who.query(`query($id:ID!){contentPage(id:$id){${pageFields} title versions{version document contentDigest state}}}`, { id }).then(data => data.contentPage);
/** Nouvelle version validée d'une page, ou version existante, sélectionnée pour la publication. */
async function selectPage(who, id, document) {
  let page = await pageDetail(who, id);
  page = (await who.query(`mutation($id:ID!,$r:Int!){acquireContentLease(pageId:$id,expectedRevision:$r){${pageFields}}}`, { id, r: page.revision })).acquireContentLease;
  if (document) page = (await who.query(`mutation($input:SaveContentVersionInput!){saveContentVersion(input:$input){${pageFields}}}`, { input: { pageId: id, expectedRevision: page.revision, fencingToken: page.fencingToken, document, validate: true } })).saveContentVersion;
  page = (await who.query(`mutation($input:SelectContentVersionInput!){selectContentVersion(input:$input){${pageFields}}}`, { input: { pageId: id, expectedRevision: page.revision, fencingToken: page.fencingToken, version: page.headVersion } })).selectContentVersion;
  return (await who.query(`mutation($id:ID!,$t:Int!){releaseContentLease(pageId:$id,fencingToken:$t){${pageFields}}}`, { id, t: page.fencingToken })).releaseContentLease;
}
const S = 'market revision pending issues{code path message} lease{fencingToken heldByMe} current{id publicId revision kind artifactId} publications{id publicId revision kind artifactId current}';
const siteState = who => who.query(`query{sitePublication{${S}}}`).then(data => data.sitePublication);
async function held(who) {
  const state = await siteState(who);
  return state.lease.heldByMe ? state : (await who.query(`mutation($r:Int!){acquirePublicationLease(expectedRevision:$r){${S}}}`, { r: state.revision })).acquirePublicationLease;
}
async function publish(who) {
  const state = await held(who);
  const lease = { expectedRevision: state.revision, fencingToken: state.lease.fencingToken };
  const { buildSiteArtifact: artifact } = await who.query('mutation($input:BuildSiteArtifactInput!){buildSiteArtifact(input:$input){id digest}}', { input: lease });
  return (await who.query(`mutation($input:PublishSiteArtifactInput!){publishSiteArtifact(input:$input){${S}}}`, { input: { artifactId: artifact.id, ...lease } })).publishSiteArtifact;
}
async function rollback(who, publicationId) {
  const state = await held(who);
  return (await who.query(`mutation($input:RollbackSitePublicationInput!){rollbackSitePublication(input:$input){${S}}}`,
    { input: { publicationId, expectedRevision: state.revision, fencingToken: state.lease.fencingToken } })).rollbackSitePublication;
}

// ---- Lectures de l'administration ----
const today = () => new Date().toISOString().slice(0, 10);
let firstDay;
const sales = who => who.query('query($f:String!,$t:String!){measurementSales(from:$f,to:$t)}', { f: firstDay, t: today() }).then(data => data.measurementSales);
const funnel = who => who.query('query($f:String!,$t:String!){measurementFunnel(from:$f,to:$t)}', { f: firstDay, t: today() }).then(data => data.measurementFunnel);
const reconciliation = who => who.query('query($f:String!,$t:String!){measurementReconciliation(from:$f,to:$t)}', { f: firstDay, t: today() }).then(data => data.measurementReconciliation);
const collection = who => who.query('query{measurementCollection}').then(data => data.measurementCollection);
const total = (reading, currency) => reading.totals.find(item => item.currency === currency);
const step = (reading, metric) => reading.steps.find(item => item.metric === metric).value;
const funnelValues = reading => Object.fromEntries(reading.steps.map(item => [item.metric, item.value]));
const orderByCode = (who, code) => who.query('query($c:String!){orders(options:{filter:{code:{eq:$c}}}){items{id code state orderPlacedAt totalWithTax currencyCode customer{emailAddress} payments{id state amount method transactionId}}}}', { c: code }).then(data => data.orders.items[0]);
const paymentRow = (who, code) => who.query('query{checkoutOrders(take:50){orderCode orderState totalMinor currencyCode environment attempts{state amountMinor currencyCode vendurePaymentId incident} confirmation{state attempts evidenceRef}}}')
  .then(data => data.checkoutOrders.find(item => item.orderCode === code));
const maintain = who => who.query('mutation{runCheckoutMaintenance{reconciled expired notified}}').then(data => data.runCheckoutMaintenance);
const mails = code => sql(`SELECT key, payload FROM s12_fixture_mail WHERE payload->>'orderCode' = $1`, [code]);
/** Événements durables d'une commande : un seul de chaque, quels que soient les reprises et les rejeux. */
async function orderEvents(orderId) {
  const rows = await sql(`SELECT document->>'type' AS type, count(*)::int AS n FROM s12_outbox
    WHERE (document->'aggregate'->>'kind' = 'Order' AND document->'aggregate'->>'id' = $1) OR document->>'causationId' = $2 GROUP BY 1 ORDER BY 1`, [String(orderId), `checkout:Order:${orderId}:1`]);
  return Object.fromEntries(rows.map(row => [row.type, row.n]));
}
const ONE_SALE = { 'checkout.confirmation.sent': 1, 'checkout.order.confirmed': 1, 'commerce.order.placed': 1, 'commerce.payment.observed': 1 };

const MARKETS = {
  be: { slug: 'belgique', language: 'fr', currency: 'EUR', country: 'BE', taxRate: 21, shipping: 500, symbol: /€/u, foreign: /\$/u,
    address: { email: 'alice.martin@local.test', firstName: 'Alice', lastName: 'Martin', street: 'Rue de la Loi 16', postalCode: '1000', city: 'Bruxelles', country: 'BE' } },
  us: { slug: 'etats-unis', language: 'en', currency: 'USD', country: 'US', taxRate: 7, shipping: 700, symbol: /\$/u, foreign: /€/u,
    address: { email: 'bob.stone@local.test', firstName: 'Bob', lastName: 'Stone', street: '1 Main Street', postalCode: '62701', city: 'Springfield', country: 'US' } },
};
const attribute = (page, name) => { const match = new RegExp(`data-${name}="([^"]*)"`).exec(page.body); return match ? match[1] : null; };

let admin, be, us, fixtures, productId, variantId, productSlug, g1Page, g1Action, manager, expected = {}, orders = {}, publications = {};
const client = key => (key === 'be' ? be : us);
const home = key => `/${MARKETS[key].slug}/${MARKETS[key].language}`;

/** Un acheteur parcourt la boutique publiée de son marché jusqu'à la page de paiement, stock réservé. */
async function toPayment(key, visitor = browser(session)) {
  const market = MARKETS[key];
  const index = await visitor.get(home(key));
  assert.equal(index.status, 200); assert.equal(index.state, 'published');
  const product = await visitor.get(`${home(key)}/produits/${productSlug}`);
  assert.equal(product.status, 200);
  assert.match(product.body, /data-checkout="connected"/); assert.match(product.text, market.symbol); assert.doesNotMatch(product.text, market.foreign);
  const variant = /name="variant" value="(\d+)"/.exec(product.body)?.[1];
  assert.equal(variant, variantId, 'le formulaire d’achat désigne la variante du catalogue');
  const cart = await visitor.post(`${home(key)}/commande/ajout`, { variant });
  assert.equal(cart.status, 200); assert.equal(cart.state, 'cart'); assert.equal(cart.headers.get('cache-control'), 'private, no-store');
  const payment = await visitor.post(`${home(key)}/commande/livraison`, market.address);
  assert.equal(payment.status, 200, payment.text); assert.equal(payment.state, 'payment');
  assert.equal(attribute(payment, 'currency'), market.currency);
  assert.match(payment.text, market.symbol); assert.doesNotMatch(payment.text, market.foreign);
  return { visitor, payment, totalMinor: Number(attribute(payment, 'total')), fingerprint: /name="fingerprint" value="([^"]+)"/.exec(payment.body)[1] };
}
/** Ce que l'administration et les journaux durables disent d'une commande payée : une fois, et pour le même montant. */
async function assertSoldOnce(key, code, totalMinor) {
  const market = MARKETS[key], who = client(key);
  const order = await orderByCode(who, code);
  assert.equal(order.state, 'PaymentSettled'); assert.equal(order.totalWithTax, totalMinor); assert.equal(order.currencyCode, market.currency);
  assert.equal(order.customer.emailAddress, market.address.email);
  assert.equal(order.payments.length, 1, 'un seul paiement Vendure');
  assert.equal(order.payments[0].state, 'Settled'); assert.equal(order.payments[0].amount, totalMinor);
  await eventually(async () => (await maintain(who), (await paymentRow(who, code))?.confirmation?.state === 'sent'), `confirmation remise pour ${code}`);
  const row = await paymentRow(who, code);
  assert.equal(row.orderState, 'PaymentSettled'); assert.equal(row.totalMinor, totalMinor); assert.equal(row.currencyCode, market.currency); assert.equal(row.environment, 'simulation');
  assert.deepEqual(row.attempts.filter(item => item.state === 'settled').map(item => [item.amountMinor, item.currencyCode, item.vendurePaymentId, item.incident]), [[totalMinor, market.currency, order.payments[0].id, null]]);
  await journalDrained();
  const message = await mails(code);
  assert.equal(message.length, 1, 'un seul message de confirmation chez le récepteur');
  assert.equal(message[0].payload.to, market.address.email);
  assert.equal(await count('checkout_notification WHERE "orderCode" = $1', [code]), 1);
  assert.deepEqual(await orderEvents(order.id), ONE_SALE);
  assert.equal(await count('s22_order_fact WHERE order_id = $1', [String(order.id)]), 1);
  assert.deepEqual(await sql('SELECT rank, amount_minor::int AS amount, currency, fixture FROM s22_payment_fact WHERE order_id = $1', [String(order.id)]), [{ rank: 2, amount: totalMinor, currency: market.currency, fixture: false }]);
  return { order, row, message: message[0] };
}

try {
  const source = await newSession('A'), target = await newSession('B');
  let before;

  await check('Base G1 : cinq migrations, produit importé, page versionnée et action S12 appliquée', async () => {
    session = source; db = await startPostgres(session); api = await startApi(session, { g1: true });
    fixtures = await seed(session); secrets.push(fixtures.password);
    be = apiClient(session, { channel: fixtures.channels.be.token }); await be.login();
    const variables = { csv: 'key,name,sku,price,stock\ng2-main,Carafe soufflée,G2-CARAFE,1290,7', location: fixtures.locations[0].id };
    const preview = (await be.query('query($csv:String!,$location:ID!){previewCatalogueImport(csv:$csv,stockLocationId:$location){previewHash}}', variables)).previewCatalogueImport;
    const row = (await be.query('mutation($csv:String!,$location:ID!,$hash:String!){applyCatalogueImport(csv:$csv,stockLocationId:$location,previewHash:$hash){rows{productId variantId status}}}', { ...variables, hash: preview.previewHash })).applyCatalogueImport.rows[0];
    productId = row.productId; variantId = row.variantId;
    const asset = (await be.upload()).createAssets[0];
    await be.query('mutation($input:UpdateProductInput!){updateProduct(input:$input){id}}', { input: { id: productId, assetIds: [asset.id], featuredAssetId: asset.id } });
    let page = (await be.query(`mutation($input:CreateContentPageInput!){createContentPage(input:$input){${pageFields}}}`, { input: { slug: 'notre-table', languageCode: 'fr', document: pageDocument('Notre table', 'Brouillon G1', productId) } })).createContentPage;
    page = (await be.query(`mutation($id:ID!,$r:Int!){acquireContentLease(pageId:$id,expectedRevision:$r){${pageFields}}}`, { id: page.id, r: page.revision })).acquireContentLease;
    const input = { target: { shopId: session.shopId, kind: 'content-page', id: page.id, version: String(page.revision) }, proposalVersion: '1', changeRef: `g2-change:${page.id}`, capability: 'content.save',
      effectKey: `g2-save:${page.id}:${page.revision}`, payload: { headVersion: page.headVersion, fencingToken: page.fencingToken, document: pageDocument('Notre table', 'Texte validé en G1 par une action approuvée.', productId), validate: true },
      connectionId: null, budgetId: null, costCeiling: { minor: 0, currency: 'EUR', scale: 2 } };
    g1Action = (await be.query('mutation($input:JSON!){proposeOperation(input:$input)}', { input })).proposeOperation;
    await be.query('mutation($id:String!,$hash:String!,$expires:String!){approveOperation(id:$id,bindingDigest:$hash,expiresAt:$expires)}', { id: g1Action.id, hash: g1Action.proposal.bindingDigest, expires: new Date(Date.now() + 60_000).toISOString() });
    const result = (await be.query('mutation($id:String!){executeOperation(id:$id)}', { id: g1Action.id })).executeOperation;
    assert.equal(result.state, 'succeeded');
    await be.query(`mutation($id:ID!,$t:Int!){releaseContentLease(pageId:$id,fencingToken:$t){id}}`, { id: page.id, t: page.fencingToken });
    g1Page = await pageDetail(be, page.id);
    assert.equal(g1Page.headVersion, 2);
    const product = (await be.query('query($id:ID!){product(id:$id){name slug variants{sku price stockOnHand} featuredAsset{id}}}', { id: productId })).product;
    productSlug = product.slug;
    const migrations = (await sql('SELECT name FROM migrations ORDER BY id')).map(item => item.name);
    assert.equal(migrations.length, 5);
    before = { product, page: g1Page, dossier: (await be.query('query($id:String!){operationDossiers(id:$id)}', { id: g1Action.id })).operationDossiers[0],
      tables: await tables(['product', 'product_variant', 'product_variant_price', 'stock_level', 'asset', 'content_page', 'content_revision', 's12_action', 's12_operation', 's12_outbox', 'administrator']),
      // Le rôle d'administration générale reçoit au démarrage les permissions des nouveaux modules ; les autres rôles ne changent pas.
      roles: await sql(`SELECT code, permissions FROM role WHERE code <> '__super_admin_role__' ORDER BY code`) };
    return { migrations, product: product.variants[0].sku, pageVersions: g1Page.versions.length, action: before.dossier.action.state };
  });

  await check('Montée de version sur une copie froide de la base G1 : douze migrations ordonnées, schéma exact, produit, page et action conservés', async () => {
    await stopService(api); api = undefined; await db.stop(); db = undefined;
    // Une session G1 ne connaît pas les secrets ajoutés en G2 : la destination garde les siens.
    session = await restoreSession(await backupSession(source), target);
    db = await startPostgres(session);
    const g1Tables = await tables(Object.keys(before.tables));
    assert.deepEqual(g1Tables, before.tables, 'la copie est identique avant migration');
    const pending = await pendingSchema(session);
    report.migrations = (await sql('SELECT name FROM migrations ORDER BY id')).map(item => item.name);
    assert.deepEqual(report.migrations, ['InitialSchema1792513149156', 'Operations1792513200000', 'CatalogueS101794309752560', 'ContentPages1794355200000', 'PlatformActionProjection1794390000000',
      'CheckoutS201795978715265', 'MeasurementS221795979173000', 'CheckoutPaymentS201795980577919', 'SiteEntries1795982392540', 'SiteRelease1795986493729', 'PageEditProposals1795989252468', 'ThemeCode1795989360855']);
    assert.deepEqual(pending, [], 'aucune requête de schéma restante');
    // Les tables de G1 n'ont pas bougé d'une ligne ; seul le journal de sortie sera acquitté par le worker.
    assert.deepEqual(await tables(Object.keys(before.tables)), before.tables);
    simulators = await startSimulators(session);
    api = await startApi(session); shop = await startStorefront(session);
    admin = apiClient(session); await admin.login();
    be = apiClient(session, { channel: fixtures.channels.be.token }); await be.login();
    us = apiClient(session, { channel: fixtures.channels.us.token }); await us.login();
    assert.deepEqual((await be.query('query($id:ID!){product(id:$id){name slug variants{sku price stockOnHand} featuredAsset{id}}}', { id: productId })).product, before.product);
    assert.deepEqual(await pageDetail(be, g1Page.id), before.page);
    const dossier = (await be.query('query($id:String!){operationDossiers(id:$id)}', { id: g1Action.id })).operationDossiers[0];
    assert.deepEqual(dossier, before.dossier);
    assert.deepEqual(await sql(`SELECT code, permissions FROM role WHERE code <> '__super_admin_role__' ORDER BY code`), before.roles);
    return { migrations: report.migrations, pendingSchemaQueries: pending.length, preserved: Object.keys(before.tables) };
  });

  await check('Régressions G1 sur la base migrée : action rejouée sans second effet, aperçu de contenu, journal remis par le worker G2', async () => {
    const again = (await be.query('mutation($id:String!){executeOperation(id:$id)}', { id: g1Action.id })).executeOperation;
    assert.equal(again.state, 'succeeded'); assert.equal(again.operations[0].attemptCount, 1);
    assert.equal((await pageDetail(be, g1Page.id)).headVersion, 2);
    const preview = (await be.query('query($id:ID!){contentPreview(pageId:$id,version:2){blocks localOnly}}', { id: g1Page.id })).contentPreview;
    assert.equal(preview.blocks[1].name, 'Carafe soufflée');
    assert.equal(await count('platform_action_projection'), 0, 'aucun worker n’a tourné sur la base G1');
    worker = await startWorker(session);
    await eventually(async () => (await sql('SELECT state FROM platform_action_projection WHERE action_id=$1', [g1Action.id]))[0]?.state === 'succeeded', 'projection de l’action G1');
    await journalDrained();
    // Cible commerciale toujours refusée, lecture Shop API inchangée.
    await assert.rejects(() => be.query('mutation($input:JSON!){proposeOperation(input:$input)}', { input: { target: { shopId: session.shopId, kind: 'product', id: productId, version: '1' }, proposalVersion: '1', changeRef: 'g2-refus',
      capability: 'content.save', effectKey: 'g2-refus', payload: {}, connectionId: null, budgetId: null, costCeiling: { minor: 0, currency: 'EUR', scale: 2 } } }), /COMMERCIAL_ADAPTER_NOT_VERIFIED/);
    const listed = (await apiClient(session, { channel: fixtures.channels.be.token, shop: true }).query('query($id:ID!){product(id:$id){variants{price currencyCode}}}', { id: productId })).product.variants[0];
    assert.deepEqual(listed, { price: 1290, currencyCode: 'EUR' });
    // Les modules de V2 répondent sur la base migrée, sans rien inventer : aucune vente, aucune publication.
    firstDay = today();
    // Le journal vidé par le worker ouvre la collecte des ventes : zéro observé, et non une valeur absente.
    const reading = await eventually(async () => { const value = await sales(be); return value.collection.state !== 'absent' && value; }, 'collecte des ventes ouverte');
    assert.deepEqual(reading.totals.map(item => [item.currency, item.ordersPlaced, item.placedMinor]), [['EUR', 0, 0]]);
    assert.equal((await funnel(be)).steps[0].value, null, 'aucune visite mesurée : collecte de navigation absente, aucune valeur');
    assert.equal((await siteState(be)).revision, 0);
    assert.deepEqual((await be.query('query{checkoutOrders(take:5){orderCode}}')).checkoutOrders, []);
    return { attemptCount: again.operations[0].attemptCount, projection: 'succeeded', salesBeforeAnySale: reading.collection.state };
  });

  await check('Marchés vendeurs : pays, zones, taxes, livraison, moyen de paiement du prestataire, stock et rôle de gestion par marché', async () => {
    await admin.query('mutation{updateGlobalSettings(input:{trackInventory:true,outOfStockThreshold:0}){... on GlobalSettings{id} ... on ErrorResult{errorCode}}}');
    for (const [key, market] of Object.entries(MARKETS)) {
      const channel = fixtures.channels[key];
      const { createCountry: country } = await admin.query('mutation($input:CreateCountryInput!){createCountry(input:$input){id}}', { input: { code: market.country, enabled: true, translations: [{ languageCode: 'fr', name: market.country }, { languageCode: 'en', name: market.country }] } });
      const { createZone: zone } = await admin.query('mutation($input:CreateZoneInput!){createZone(input:$input){id}}', { input: { name: `G2 ${market.country}`, memberIds: [country.id] } });
      await admin.query('mutation($input:CreateTaxRateInput!){createTaxRate(input:$input){id}}', { input: { name: `G2 ${market.country} ${market.taxRate} %`, enabled: true, value: market.taxRate, categoryId: fixtures.tax.id, zoneId: zone.id } });
      await admin.query('mutation($input:UpdateChannelInput!){updateChannel(input:$input){... on Channel{id} ... on ErrorResult{errorCode message}}}', { input: { id: channel.id, defaultTaxZoneId: zone.id, defaultShippingZoneId: zone.id } });
      const scoped = client(key);
      await scoped.query('mutation($input:CreateShippingMethodInput!){createShippingMethod(input:$input){id}}', { input: { code: `g2-${key}-standard`, fulfillmentHandler: 'manual-fulfillment',
        checker: { code: 'default-shipping-eligibility-checker', arguments: [{ name: 'orderMinimum', value: '0' }] },
        calculator: { code: 'default-shipping-calculator', arguments: [{ name: 'rate', value: String(market.shipping) }, { name: 'includesTax', value: 'exclude' }, { name: 'taxRate', value: String(market.taxRate) }] },
        translations: [{ languageCode: market.language, name: 'Standard', description: '' }] } });
      // Raccordement S20 n° 5 : un moyen par canal sur le handler du prestataire, avec le contrôle de la retenue.
      await scoped.query('mutation($input:CreatePaymentMethodInput!){createPaymentMethod(input:$input){id}}', { input: { code: `g2-${key}-carte`, enabled: true, handler: { code: 'checkout-provider-payment', arguments: [] },
        checker: { code: 'checkout-reservation-current', arguments: [] }, translations: [{ languageCode: market.language, name: 'Carte (simulateur local)', description: '' }] } });
      market.channelId = channel.id;
    }
    // Le produit G1 est vendu aussi aux États-Unis, à son prix en dollars et depuis le stock de ce marché.
    await be.query('mutation($input:AssignProductsToChannelInput!){assignProductsToChannel(input:$input){id}}', { input: { productIds: [productId], channelId: fixtures.channels.us.id, priceFactor: 1 } });
    await us.query('mutation($input:[UpdateProductVariantInput!]!){updateProductVariants(input:$input){id}}', { input: [{ id: variantId, price: 1590, stockLevels: [{ stockLocationId: fixtures.usLocation.id, stockOnHand: 5 }] }] });
    await be.query('mutation($input:[UpdateProductVariantInput!]!){updateProductVariants(input:$input){id}}', { input: [{ id: variantId, trackInventory: 'TRUE' }] });
    // Calcul à la main, hors taxes + taxe du marché : article puis livraison.
    expected = { be: Math.round(1290 * 1.21) + Math.round(500 * 1.21), us: Math.round(1590 * 1.07) + Math.round(700 * 1.07) };
    // Un gestionnaire limité au marché belge : il lit les commandes et les mesures de son marché seulement.
    await createMember(admin, [fixtures.channels.be.id], 'g2-gestionnaire', fixtures.password, ['ReadOrder', 'ReadCatalog', 'ReadContent', 'ReadMeasurement']);
    manager = apiClient(session, { channel: fixtures.channels.be.token }); await manager.login('g2-gestionnaire@local.test', fixtures.password);
    return { expectedTotals: { EUR: expected.be, USD: expected.us } };
  });

  await check('Publication locale des deux marchés : la page G1 et son produit deviennent une boutique où l’on peut acheter', async () => {
    // La version écrite en G1 par l'action approuvée est celle qui est publiée, sans nouvelle saisie.
    await selectPage(be, g1Page.id);
    const usPage = (await us.query(`mutation($input:CreateContentPageInput!){createContentPage(input:$input){${pageFields}}}`, { input: { slug: 'our-table', languageCode: 'en', document: pageDocument('Our table', 'Draft', productId) } })).createContentPage;
    await selectPage(us, usPage.id, pageDocument('Our table', 'Text published for the United States.', productId));
    for (const key of ['be', 'us']) {
      const state = await publish(client(key));
      assert.equal(state.market, MARKETS[key].slug); assert.equal(state.revision, 1); assert.deepEqual(state.issues, []);
      publications[key] = [state.current];
    }
    const visitor = browser(session, { measured: false });
    const page = await visitor.get(`${home('be')}/notre-table`);
    assert.equal(page.status, 200); assert.match(page.text, /Texte validé en G1 par une action approuvée\./);
    assert.match(page.body, /data-checkout="connected"/); assert.match(page.body, /action="\/belgique\/fr\/commande\/ajout"/);
    assert.equal(page.headers.get('set-cookie'), null, 'visite non mesurée : aucun cookie');
    assert.match(page.headers.get('content-security-policy'), /form-action 'self'/);
    const usProduct = await visitor.get(`${home('us')}/produits/${productSlug}`);
    assert.equal(usProduct.status, 200); assert.match(usProduct.body, /action="\/etats-unis\/en\/commande\/ajout"/);
    await journalDrained();
    return { publications: { belgique: publications.be[0].publicId, 'etats-unis': publications.us[0].publicId }, published: ['/belgique/fr/notre-table', `/etats-unis/en/produits/${productSlug}`] };
  });

  await check('Refus avant tout achat : pays hors marché, paiement refusé puis repris, sans commande ni mesure de vente', async () => {
    const visitor = browser(session);
    await visitor.get(`${home('be')}/produits/${productSlug}`);
    await visitor.post(`${home('be')}/commande/ajout`, { variant: variantId });
    const foreign = await visitor.post(`${home('be')}/commande/livraison`, { ...MARKETS.be.address, country: 'US' });
    assert.equal(foreign.status, 409); assert.equal(attribute(foreign, 'error'), 'CHECKOUT_MARKET_MISMATCH');
    assert.equal(await count('checkout_reservation'), 0, 'aucune retenue de stock');
    // Stock réservé, puis l'acheteur revient sur sa commande et la vide : la retenue est libérée, rien n'est dû.
    await toPaymentFrom(visitor, 'be');
    assert.equal(await count(`checkout_reservation WHERE state = 'held'`), 1);
    const edited = await visitor.post(`${home('be')}/commande/modifier`, {});
    assert.equal(edited.state, 'cart');
    assert.equal(await count(`checkout_reservation WHERE state = 'held'`), 0);
    assert.equal((await sql('SELECT coalesce(sum("stockAllocated"),0)::int AS n FROM stock_level WHERE "productVariantId" = $1', [variantId]))[0].n, 0, 'aucune unité immobilisée');
    const emptied = await visitor.post(`${home('be')}/commande/retrait`, { line: /name="line" value="(\d+)"/.exec(edited.body)[1] });
    assert.equal(emptied.state, 'cart-empty');
    await visitor.post(`${home('be')}/commande/ajout`, { variant: variantId });
    const { payment, totalMinor, fingerprint } = await toPaymentFrom(visitor, 'be');
    assert.equal(totalMinor, expected.be, 'total affiché = calcul à la main');
    const declined = await visitor.post(`${home('be')}/commande/paiement`, { fingerprint, instrument: 'sim_declined' });
    assert.equal(declined.status, 402); assert.equal(attribute(declined, 'error'), 'PAYMENT_DECLINED'); assert.equal(declined.state, 'payment');
    assert.equal(await count('payment'), 0); assert.equal(await count(`"order" WHERE "orderPlacedAt" IS NOT NULL`), 0);
    await journalDrained();
    assert.equal(await count('s22_order_fact'), 0); assert.equal(await count('s12_fixture_mail'), 0);
    // Sans le formulaire de la boutique (autre origine), aucune écriture.
    const target = `http://127.0.0.1:${session.storefrontPort}`;
    for (const headers of [{ origin: 'http://attaquant.example', 'sec-fetch-site': 'cross-site' }, { origin: 'http://attaquant.example' }, { origin: 'null' }, {}, { origin: target, 'sec-fetch-site': 'same-site' }]) {
      const forged = await fetch(`${target}${home('be')}/commande/ajout`, { method: 'POST', redirect: 'manual', body: `variant=${variantId}`, headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers } });
      assert.equal(forged.status, 403, JSON.stringify(headers));
    }
    // Le même acheteur réessaie avec une carte acceptée : c'est la première vente belge.
    const paid = await visitor.post(`${home('be')}/commande/paiement`, { fingerprint, instrument: 'sim_ok' });
    assert.equal(paid.status, 200, paid.text); assert.equal(paid.state, 'order-confirmed');
    orders.be1 = { code: attribute(paid, 'order'), totalMinor, visitor };
    assert.equal(Number(attribute(paid, 'total')), totalMinor);
    assert.equal(payment.headers.get('cache-control'), 'private, no-store');
    return { refused: ['CHECKOUT_MARKET_MISMATCH', 'PAYMENT_DECLINED', 'origine étrangère 403'], released: 'commande modifiée puis vidée : retenue libérée', order: orders.be1.code };
  });

  await check('Belgique : la commande et son paiement apparaissent dans l’administration, les mesures la comptent une fois, un seul message', async () => {
    const { code, totalMinor } = orders.be1;
    const { order, row, message } = await assertSoldOnce('be', code, totalMinor);
    orders.be1.id = order.id;
    // Le gestionnaire du marché, sans droit d'administration générale, voit la même commande.
    assert.equal((await paymentRow(manager, code)).orderState, 'PaymentSettled');
    const reading = await sales(manager), tunnel = await funnel(manager), compared = await reconciliation(manager);
    assert.deepEqual(reading.rows.map(item => [item.currency, item.ordersPlaced, item.placedMinor, item.settledMinor, item.ordersSettled, item.authorizedPendingMinor, item.fixtureOrders]), [['EUR', 1, totalMinor, totalMinor, 1, 0, 0]]);
    assert.deepEqual(reading.totals.map(item => item.currency), ['EUR'], 'une seule devise, aucune somme entre devises');
    assert.equal(reading.containsFixtures, false);
    assert.equal(compared.matches, true, JSON.stringify(compared.differences));
    assert.deepEqual(compared.authority, compared.projection);
    assert.deepEqual(funnelValues(tunnel), { 'funnel.sessions': 1, 'funnel.product_views': 1, 'funnel.cart_adds': 1, 'funnel.checkout_starts': 1, 'sales.orders_placed': 1, 'sales.orders_settled': 1 });
    const state = await collection(manager);
    assert.deepEqual(state.registeredSources, [{ kind: 'server', module: 'checkout', accountId: null, fixture: false }]);
    assert.deepEqual(state.anomalies, []); assert.equal(state.pendingDeliveries, 0);
    const stock = (await sql('SELECT sum("stockOnHand")::int AS "onHand", sum("stockAllocated")::int AS allocated FROM stock_level WHERE "productVariantId" = $1 AND "stockLocationId" = $2', [variantId, fixtures.locations[0].id]))[0];
    assert.deepEqual(stock, { onHand: 7, allocated: 1 });
    return { order: code, state: order.state, payment: { state: order.payments[0].state, amount: order.payments[0].amount, currency: order.currencyCode }, attempts: row.attempts.map(item => item.state),
      confirmation: row.confirmation, mailKey: message.key, sales: reading.rows, funnel: funnelValues(tunnel), reconciliation: { matches: compared.matches, authority: compared.authority }, events: await orderEvents(order.id) };
  });

  await check('États-Unis : le même parcours en dollars, sans mélange de devises, de panier ni de cache avec la Belgique', async () => {
    const beforeBe = { sales: (await sales(be)).rows, funnel: funnelValues(await funnel(be)) };
    // Le navigateur qui vient d'acheter en Belgique n'emporte ni panier ni commande aux États-Unis.
    const crossed = await orders.be1.visitor.get(`${home('us')}/commande`);
    assert.equal(crossed.state, 'cart-empty');
    const visitor = browser(session);
    const { totalMinor, fingerprint } = await toPayment('us', visitor);
    assert.equal(totalMinor, expected.us, 'total affiché = calcul à la main');
    const paid = await visitor.post(`${home('us')}/commande/paiement`, { fingerprint, instrument: 'sim_ok' });
    assert.equal(paid.state, 'order-confirmed'); assert.equal(attribute(paid, 'currency'), 'USD');
    orders.us1 = { code: attribute(paid, 'order'), totalMinor, visitor };
    const { order } = await assertSoldOnce('us', orders.us1.code, totalMinor);
    const reading = await sales(us), tunnel = await funnel(us), compared = await reconciliation(us);
    assert.deepEqual(reading.rows.map(item => [item.currency, item.ordersPlaced, item.placedMinor, item.settledMinor, item.ordersSettled]), [['USD', 1, totalMinor, totalMinor, 1]]);
    assert.deepEqual(reading.totals.map(item => item.currency), ['USD']);
    assert.equal(compared.matches, true);
    assert.deepEqual(funnelValues(tunnel), { 'funnel.sessions': 1, 'funnel.product_views': 1, 'funnel.cart_adds': 1, 'funnel.checkout_starts': 1, 'sales.orders_placed': 1, 'sales.orders_settled': 1 });
    // La Belgique n'a pas bougé : ni vente, ni session de plus.
    assert.deepEqual({ sales: (await sales(be)).rows, funnel: funnelValues(await funnel(be)) }, beforeBe);
    // Le gestionnaire belge n'a aucun accès au marché américain.
    const elsewhere = apiClient(session, { channel: fixtures.channels.us.token }); await elsewhere.login('g2-gestionnaire@local.test', fixtures.password);
    await assert.rejects(() => sales(elsewhere), codes('FORBIDDEN'));
    assert.equal(await paymentRow(be, orders.us1.code), undefined, 'la commande américaine est absente des paiements belges');
    // Cache public : chaque marché a sa partition, sa devise et sa clé ; aucun rendu public ne porte de donnée d'acheteur.
    const probe = browser(session, { measured: false });
    const pages = {};
    for (const key of ['be', 'us']) {
      const market = MARKETS[key];
      const first = await probe.get(`${home(key)}/produits/${productSlug}`), second = await probe.get(`${home(key)}/produits/${productSlug}`);
      assert.equal(second.headers.get('x-cache'), 'HIT'); assert.equal(second.body, first.body);
      assert.equal(first.headers.get('x-cache-partition'), `vendure-channel:${market.channelId} ${market.language} ${market.currency}`);
      assert.match(first.text, market.symbol); assert.doesNotMatch(first.text, market.foreign);
      for (const leaked of [MARKETS.be.address.email, MARKETS.us.address.email, orders.be1.code, orders.us1.code, 'Martin', 'Stone']) assert.ok(!first.body.includes(leaked), `donnée d’acheteur dans un rendu public : ${leaked}`);
      pages[key] = { key: first.headers.get('x-cache-key'), price: attribute(first, 'price') };
    }
    assert.notEqual(pages.be.key, pages.us.key);
    assert.deepEqual([pages.be.price, pages.us.price], [String(Math.round(1290 * 1.21)), String(Math.round(1590 * 1.07))]);
    return { order: orders.us1.code, payment: { amount: order.payments[0].amount, currency: order.currencyCode }, sales: reading.rows, funnel: funnelValues(tunnel), cachePartitions: pages };
  });

  await check('Redémarrage de PostgreSQL, de l’API et du worker au milieu du parcours, puis arrêt brutal pendant un paiement en attente : aucun doublon', async () => {
    const visitor = browser(session);
    const { totalMinor, fingerprint } = await toPayment('be', visitor);
    assert.equal(await count(`checkout_reservation WHERE state = 'held'`), 1);
    // 1. Arrêt complet entre la réservation et le paiement. Les simulateurs gardent leur état dans PostgreSQL.
    await stopService(worker); worker = undefined; await stopService(api); api = undefined; await simulators.stop(); await db.stop(); db = undefined;
    db = await startPostgres(session); simulators = await startSimulators(session); api = await startApi(session); worker = await startWorker(session);
    const resumed = await visitor.get(`${home('be')}/commande/paiement`);
    assert.equal(resumed.state, 'payment'); assert.equal(Number(attribute(resumed, 'total')), totalMinor);
    assert.equal(/name="fingerprint" value="([^"]+)"/.exec(resumed.body)[1], fingerprint, 'même devis, même retenue après redémarrage');
    // 2. Paiement en attente chez le prestataire, puis arrêt brutal de l'API et du worker.
    const pending = await visitor.post(`${home('be')}/commande/paiement`, { fingerprint, instrument: 'sim_pending' });
    assert.equal(pending.state, 'payment-pending'); assert.doesNotMatch(pending.body, /name="instrument"/, 'aucun second paiement proposé');
    const [attempt] = await sql(`SELECT "idempotencyKey" AS key, "orderCode" AS code, "orderId" AS "orderId" FROM checkout_payment_attempt WHERE state = 'pending'`);
    orders.be2 = { code: attempt.code, id: attempt.orderId, totalMinor };
    await kill(api); api = undefined; await kill(worker); worker = undefined;
    api = await startApi(session);
    be = apiClient(session, { channel: fixtures.channels.be.token }); await be.login();
    us = apiClient(session, { channel: fixtures.channels.us.token }); await us.login();
    assert.equal((await visitor.get(`${home('be')}/commande/paiement`)).state, 'payment-pending');
    assert.equal(await count('payment'), 2, 'aucun paiement Vendure tant que le règlement n’est pas constaté');
    // 3. Le prestataire règle et notifie deux fois ; le worker est encore arrêté.
    const settled = await simulators.provider.control('advance', { accountId: PAYMENT_ACCOUNT, key: attempt.key, to: 'settled' });
    const delivered = (await simulators.provider.control('deliver', { eventId: settled.eventId, times: 2 })).results;
    assert.deepEqual(delivered.map(item => item.status), ['applied', 'duplicate']);
    const confirmed = await visitor.get(`${home('be')}/commande/paiement`);
    assert.equal(confirmed.state, 'order-confirmed'); assert.equal(attribute(confirmed, 'order'), attempt.code);
    assert.equal((await sales(be)).rows[0].ordersPlaced, 1, 'la mesure attend le worker : rien n’est inventé');
    // 4. Le worker redémarre, puis tout le journal lui est remis une seconde fois, comme après un accusé perdu.
    worker = await startWorker(session);
    await assertSoldOnce('be', attempt.code, totalMinor);
    const facts = await tables(['s22_order_fact', 's22_payment_fact', 'payment', 'checkout_notification', 's12_fixture_mail', 'platform_action_projection']);
    await stopService(worker); worker = undefined;
    const outbox = await count('s12_outbox');
    await sql('UPDATE s12_outbox SET delivered_at = NULL, lease_token = NULL, lease_until = NULL');
    worker = await startWorker(session);
    await journalDrained();
    await maintain(be); await maintain(be);
    assert.equal(await count('s12_outbox'), outbox, 'le rejeu n’écrit aucun événement de plus');
    assert.deepEqual(await tables(Object.keys(facts)), facts);
    for (const sale of [orders.be1, orders.be2]) assert.deepEqual(await orderEvents(sale.id), ONE_SALE);
    assert.ok(await count(`s12_reception WHERE consumer_id = 'measurement-commerce-v1' AND status = 'duplicate'`) >= 6, 'les six événements de vente rejoués sont des doublons');
    const reading = await sales(be), compared = await reconciliation(be), tunnel = await funnel(be);
    assert.deepEqual(reading.rows.map(item => [item.currency, item.ordersPlaced, item.placedMinor, item.settledMinor, item.ordersSettled]), [['EUR', 2, 2 * totalMinor, 2 * totalMinor, 2]]);
    assert.equal(compared.matches, true);
    assert.deepEqual(funnelValues(tunnel), { 'funnel.sessions': 2, 'funnel.product_views': 2, 'funnel.cart_adds': 2, 'funnel.checkout_starts': 2, 'sales.orders_placed': 2, 'sales.orders_settled': 2 });
    assert.equal(await count('payment'), 3); assert.equal(await count('s12_fixture_mail'), 3);
    assert.equal(await count(`s20_fixture_payment_call WHERE effect AND key = $1`, [attempt.key]), 1, 'un seul effet chez le prestataire');
    return { order: attempt.code, webhooks: delivered.map(item => item.status), replayedEvents: outbox, sales: reading.rows, funnel: funnelValues(tunnel), payments: 3, confirmationMessages: 3 };
  });

  await check('Retour arrière de publication après les achats : commandes, paiements, stocks, messages et mesures inchangés', async () => {
    const probe = browser(session, { measured: false });
    // Nouvelle version publiée, puis retour à la publication précédente.
    await selectPage(be, g1Page.id, pageDocument('Notre table', 'Seconde version publiée après les achats.', productId));
    const second = await publish(be);
    assert.equal(second.revision, 2);
    assert.match((await probe.get(`${home('be')}/notre-table`)).text, /Seconde version publiée après les achats\./);
    await journalDrained();
    const names = ['order', 'order_line', 'payment', 'refund', 'shipping_line', 'stock_level', 'stock_movement', 'customer', 'address', 'checkout_reservation', 'checkout_payment_attempt', 'checkout_notification',
      's12_fixture_mail', 's20_fixture_payment', 's22_order_fact', 's22_payment_fact', 's22_nav_hit', 's22_funnel_unit', 's22_anomaly', 'content_page', 'content_revision'];
    const snapshot = async () => ({ tables: await tables(names), sales: { be: (await sales(be)).rows, us: (await sales(us)).rows }, funnel: { be: funnelValues(await funnel(be)), us: funnelValues(await funnel(us)) },
      reconciliation: { be: (await reconciliation(be)).matches, us: (await reconciliation(us)).matches } });
    const beforeRollback = await snapshot();
    const state = await rollback(be, publications.be[0].id);
    assert.equal(state.revision, 3); assert.equal(state.current.kind, 'rollback'); assert.equal(state.current.artifactId, publications.be[0].artifactId);
    const page = await probe.get(`${home('be')}/notre-table`);
    assert.match(page.text, /Texte validé en G1 par une action approuvée\./); assert.doesNotMatch(page.text, /Seconde version/);
    assert.equal(page.headers.get('x-publication'), state.current.publicId);
    await journalDrained();
    const afterRollback = await snapshot();
    assert.deepEqual(afterRollback, beforeRollback);
    assert.deepEqual(afterRollback.reconciliation, { be: true, us: true });
    // L'acheteur retrouve sa commande confirmée, et la boutique vend toujours après le retour arrière.
    const receipt = await orders.us1.visitor.get(`${home('us')}/commande/confirmation/${orders.us1.code}`);
    assert.equal(receipt.state, 'order-confirmed');
    assert.equal((await siteState(us)).revision, 1, 'le marché américain n’a pas été touché');
    assert.deepEqual((await sql(`SELECT document->>'type' AS type FROM s12_outbox WHERE document->'source'->>'module' = 'publication' ORDER BY created_at, id`)).map(item => item.type),
      ['site.published', 'site.published', 'site.published', 'site.rolled_back']);
    return { publication: { revision: state.revision, kind: state.current.kind, artifact: state.current.artifactId }, unchanged: beforeRollback.tables, sales: afterRollback.sales, funnel: afterRollback.funnel };
  });

  await check('Bilan : chaque vente a une commande, un paiement, un événement et un message ; le stock égale les retenues ; aucune simulation dans la configuration', async () => {
    const [placed] = await sql(`SELECT count(*)::int AS orders, (SELECT count(*)::int FROM payment WHERE state = 'Settled') AS payments,
      (SELECT count(*)::int FROM s12_outbox WHERE document->>'type' = 'checkout.order.confirmed') AS confirmed,
      (SELECT count(*)::int FROM s12_outbox WHERE document->>'type' = 'commerce.order.placed') AS placed,
      (SELECT count(*)::int FROM s12_outbox WHERE document->>'type' = 'commerce.payment.observed') AS observed,
      (SELECT count(*)::int FROM checkout_notification WHERE state = 'sent') AS notifications, (SELECT count(*)::int FROM s12_fixture_mail) AS mails,
      (SELECT count(*)::int FROM s22_order_fact) AS facts, (SELECT count(*)::int FROM s22_order_fact WHERE fixture) AS fixtures
      FROM "order" WHERE "orderPlacedAt" IS NOT NULL`);
    assert.deepEqual(placed, { orders: 3, payments: 3, confirmed: 3, placed: 3, observed: 3, notifications: 3, mails: 3, facts: 3, fixtures: 0 });
    const levels = await sql(`SELECT l."stockLocationId" AS location, l."stockAllocated" AS allocated FROM stock_level l WHERE l."productVariantId" = $1 ORDER BY 1`, [variantId]);
    assert.equal(levels.reduce((sum, level) => sum + level.allocated, 0), 3, 'trois unités allouées pour trois ventes');
    assert.equal(await count(`checkout_reservation WHERE state = 'confirmed'`), 3);
    assert.equal(await count(`checkout_reservation WHERE state IN ('held','payment_pending','uncertain')`), 0);
    assert.equal(await count('s12_outbox WHERE delivered_at IS NULL'), 0);
    assert.equal(await count('s22_anomaly WHERE resolved_at IS NULL'), 0);
    assert.equal(await count(`s12_inbox WHERE status NOT IN ('applied','stale')`), 0, 'aucune réception en quarantaine, en conflit ou en attente');
    // Les seules tables de simulation sont celles des deux simulateurs locaux lancés par la recette.
    const fixtureTables = (await sql(`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename ~ '^s[0-9]+_(fixture|simulated)' ORDER BY 1`)).map(item => item.tablename);
    assert.deepEqual(fixtureTables, ['s12_fixture_mail', 's20_fixture_payment', 's20_fixture_payment_call', 's20_fixture_payment_event']);
    assert.equal((await sql('SELECT name FROM migrations')).length, 12);
    return { ...placed, stock: levels, simulators: fixtureTables };
  });

  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = secrets.reduce((text, secret) => text.replaceAll(secret, '[REDACTED]'), String(error.stack ?? error));
  console.error(report.error);
} finally {
  await stopService(shop); await stopService(worker); await stopService(api); await simulators?.stop();
  if (db) await db.stop();
  report.servicesStopped = true;
  for (const item of sessions) {
    try { await assertPortsFree([item.apiPort, item.postgresPort, item.storefrontPort, item.paymentPort, item.mailPort]); }
    catch (error) { report.servicesStopped = false; report.status = 'failed'; console.error(error.message); }
  }
  if (report.status === 'passed' && !process.argv.includes('--no-demo')) {
    // Copie froide de la base vérifiée : `npm run demo:g2` la restaure sur les ports de la session A.
    const archive = await backupSession(session);
    await mkdir(path.join(root, '.local-coordination'), { recursive: true });
    await writeFile(path.join(root, '.local-coordination/g2-demo.json'), JSON.stringify({ archive, productSlug,
      markets: Object.fromEntries(Object.entries(MARKETS).map(([key, market]) => [key, { slug: market.slug, language: market.language, channelId: market.channelId, token: fixtures.channels[key].token }])),
      orders: Object.fromEntries(Object.entries(orders).map(([key, order]) => [key, order.code])), manager: 'g2-gestionnaire@local.test' }, null, 2), { mode: 0o600 });
  }
  report.finishedAt = new Date().toISOString();
  report.simulated = ['prestataire de paiement (infra/tests/s20/provider.mjs)', 'transport email (infra/tests/s12/receiver.mjs)'];
  report.sourceSha256 = {};
  for (const folder of ['apps/commerce/src', 'apps/storefront/src', 'infra/dev', 'infra/tests/g2']) {
    for (const entry of await readdir(path.join(root, folder), { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || entry.parentPath.includes(`${path.sep}generated`)) continue;
      const filename = path.join(entry.parentPath, entry.name);
      report.sourceSha256[path.relative(root, filename)] = createHash('sha256').update(await readFile(filename)).digest('hex');
    }
  }
  await writeFile(path.join(output, 'integration.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`G2 : ${report.status}, ${report.cases.filter(item => item.status === 'passed').length}/${report.cases.length}`);
}
process.exit(report.status === 'passed' ? 0 : 1);

/** Reprend un panier déjà rempli : livraison du marché, devis et réservation, jusqu'à la page de paiement. */
async function toPaymentFrom(visitor, key) {
  const payment = await visitor.post(`${home(key)}/commande/livraison`, MARKETS[key].address);
  assert.equal(payment.status, 200, payment.text); assert.equal(payment.state, 'payment');
  return { payment, totalMinor: Number(attribute(payment, 'total')), fingerprint: /name="fingerprint" value="([^"]+)"/.exec(payment.body)[1] };
}
