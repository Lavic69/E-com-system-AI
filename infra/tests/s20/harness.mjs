import { fork } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { childEnvironment, root } from '../../dev/session.mjs';
import { databaseClient } from '../../dev/postgres.mjs';

export { root };

export async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const { port } = server.address();
  await new Promise(resolve => server.close(resolve));
  return port;
}

/** Session locale propre au lot : le lanceur commun ne connaît pas encore la mission S20. */
export async function createSession(dataDir, ports = {}) {
  const id = 'v2-s20-a';
  const session = {
    id, dataDir, file: path.join(dataDir, 'session.json'), postgresDir: path.join(dataDir, 'postgres'),
    mediaDir: path.join(dataDir, 'media'), backupDir: path.join(dataDir, 'backups'),
    apiPort: ports.api ?? await freePort(), dashboardPort: ports.dashboard ?? await freePort(),
    postgresPort: ports.postgres ?? await freePort(), database: 'v2_s20_a', shopId: `local:${randomUUID()}`,
    databaseUser: 'ecom_dev', databasePassword: randomBytes(32).toString('hex'),
    adminUsername: 'admin-a@local.test', adminPassword: randomBytes(24).toString('hex'),
    cookieSecret: randomBytes(32).toString('hex'),
  };
  await mkdir(session.mediaDir, { recursive: true, mode: 0o700 });
  await writeFile(session.file, JSON.stringify(session, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  return session;
}

export function startServer(session, { args = [], env = {}, waitFor = 'ready' } = {}) {
  const child = fork('infra/tests/s20/server.cjs', args, {
    cwd: root, env: { ...childEnvironment(session), ...env }, stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
  const result = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Serveur S20 indisponible après 120 secondes.')), 120_000);
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`Serveur S20 arrêté : ${code}`)); });
    child.on('message', message => { if (waitFor in message) { clearTimeout(timer); resolve(message[waitFor]); } });
  });
  result.catch(() => {});
  return { child, result };
}
export async function startApi(session, env) {
  const { child, result } = startServer(session, { env });
  try { await result; } catch (error) { child.kill('SIGKILL'); throw error; }
  return child;
}
export async function stopApi(child, signal = 'SIGTERM') {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill(signal);
  const timer = setTimeout(() => child.kill('SIGKILL'), 20_000);
  try { await exited; } finally { clearTimeout(timer); }
}

/** Processus auxiliaire de recette (simulateur de paiement, récepteur email) sur un port libre. */
async function startHelper(script, session, env) {
  const child = fork(script, [], { cwd: root, env: { ...childEnvironment(session), ...env }, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  await new Promise((resolve, reject) => {
    child.once('exit', code => reject(new Error(`${script} arrêté : ${code}`)));
    child.on('message', message => { if (message.ready) resolve(); });
  });
  return child;
}
/** Simulateur de paiement : `control` pilote ses issues, `accepted` attend qu'un paiement y soit validé. */
export async function startProvider(session, secret, port) {
  port ??= await freePort();
  const child = await startHelper('infra/tests/s20/provider.mjs', session, { S20_PROVIDER_PORT: String(port), S20_WEBHOOK_SECRET: secret,
    S20_WEBHOOK_URL: `http://127.0.0.1:${session.apiPort}/checkout/payment-webhook` });
  const origin = `http://127.0.0.1:${port}`;
  return {
    child, origin, port,
    accepted: () => new Promise(resolve => { const listen = message => { if (message.accepted) { child.off('message', listen); resolve(message.accepted); } }; child.on('message', listen); }),
    async control(action, body) {
      const response = await fetch(`${origin}/control/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!response.ok) throw new Error(`Simulateur ${action} : ${response.status}`);
      return response.json();
    },
  };
}
/** Récepteur email local de S12, réutilisé tel quel : un message par (compte, clé), durable dans PostgreSQL. */
export async function startMail(session, port) {
  port ??= await freePort();
  const child = await startHelper('infra/tests/s12/receiver.mjs', session, { S12_RECEIVER_PORT: String(port) });
  return { child, port, origin: `http://127.0.0.1:${port}` };
}

export async function sql(session, query, params = []) {
  const client = databaseClient(session);
  await client.connect();
  try { return (await client.query(query, params)).rows; } finally { await client.end(); }
}

/** Client GraphQL avec sa propre session Vendure ; `currency` ajoute le paramètre natif `currencyCode`. */
export function client(session, { channel, shop = false, currency } = {}) {
  let token;
  const url = `http://127.0.0.1:${session.apiPort}/${shop ? 'shop' : 'admin'}-api${currency ? `?currencyCode=${currency}` : ''}`;
  async function query(text, variables = {}) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(channel ? { 'vendure-token': channel } : {}) },
      body: JSON.stringify({ query: text, variables }), signal: AbortSignal.timeout(60_000),
    });
    token = response.headers.get('vendure-auth-token') ?? token;
    const body = await response.json();
    if (body.errors?.length) {
      const error = new Error(body.errors.map(item => item.message).join('; '));
      error.codes = body.errors.map(item => item.extensions?.code);
      throw error;
    }
    return body.data;
  }
  return {
    query,
    async login(username = session.adminUsername, password = session.adminPassword) {
      const data = await query('mutation($u:String!,$p:String!){login(username:$u,password:$p){... on CurrentUser{id} ... on ErrorResult{errorCode}}}', { u: username, p: password });
      if (!data.login.id) throw new Error('Authentification refusée.');
      return this;
    },
  };
}

export const MARKETS = {
  be: { code: 's20-be', country: 'BE', language: 'fr', currency: 'EUR', pricesIncludeTax: true, taxRate: 21, shippingRate: 605,
    address: { fullName: 'Alice Martin', streetLine1: 'Rue de la Loi 16', city: 'Bruxelles', postalCode: '1000', countryCode: 'BE' } },
  us: { code: 's20-us', country: 'US', language: 'en', currency: 'USD', pricesIncludeTax: false, taxRate: 7, shippingRate: 700,
    address: { fullName: 'Bob Stone', streetLine1: '1 Main Street', city: 'Springfield', province: 'IL', postalCode: '62701', countryCode: 'US' } },
};

/** Deux marchés complets par l'API d'administration : pays, zone, taxe, canal, emplacement, livraison, paiement fictif. */
export async function seed(session) {
  const admin = await client(session).login();
  await admin.query('mutation{updateGlobalSettings(input:{availableLanguages:[en,fr],trackInventory:true,outOfStockThreshold:0}){... on GlobalSettings{id} ... on ErrorResult{errorCode}}}');
  const { createTaxCategory: category } = await admin.query('mutation{createTaxCategory(input:{name:"S20 standard",isDefault:true}){id}}');
  const fixtures = { taxCategoryId: category.id, markets: {} };
  for (const [key, market] of Object.entries(MARKETS)) {
    const { createCountry: country } = await admin.query('mutation($input:CreateCountryInput!){createCountry(input:$input){id}}', {
      input: { code: market.country, enabled: true, translations: [{ languageCode: 'en', name: market.country }] } });
    const { createZone: zone } = await admin.query('mutation($input:CreateZoneInput!){createZone(input:$input){id}}', {
      input: { name: `S20 ${market.country}`, memberIds: [country.id] } });
    await admin.query('mutation($input:CreateTaxRateInput!){createTaxRate(input:$input){id}}', {
      input: { name: `S20 ${market.country} ${market.taxRate} %`, enabled: true, value: market.taxRate, categoryId: category.id, zoneId: zone.id } });
    const { createChannel: channel } = await admin.query('mutation($input:CreateChannelInput!){createChannel(input:$input){... on Channel{id token} ... on ErrorResult{errorCode message}}}', {
      input: { code: market.code, token: `${market.code}-${randomBytes(8).toString('hex')}`, defaultLanguageCode: market.language,
        availableLanguageCodes: [market.language], defaultCurrencyCode: market.currency, availableCurrencyCodes: [market.currency],
        pricesIncludeTax: market.pricesIncludeTax, defaultTaxZoneId: zone.id, defaultShippingZoneId: zone.id, trackInventory: true } });
    if (!channel.id) throw new Error(`Canal non créé : ${channel.errorCode}`);
    const scoped = await client(session, { channel: channel.token }).login();
    const { createStockLocation: location } = await scoped.query('mutation($input:CreateStockLocationInput!){createStockLocation(input:$input){id}}', {
      input: { name: `S20 entrepôt ${market.country}` } });
    const { createShippingMethod: shipping } = await scoped.query('mutation($input:CreateShippingMethodInput!){createShippingMethod(input:$input){id}}', {
      input: { code: `${market.code}-standard`, fulfillmentHandler: 'manual-fulfillment',
        checker: { code: 'default-shipping-eligibility-checker', arguments: [{ name: 'orderMinimum', value: '0' }] },
        calculator: { code: 'default-shipping-calculator', arguments: [
          { name: 'rate', value: String(market.shippingRate) },
          { name: 'includesTax', value: market.pricesIncludeTax ? 'include' : 'exclude' },
          { name: 'taxRate', value: String(market.taxRate) }] },
        translations: [{ languageCode: market.language, name: 'Standard', description: '' }] } });
    // Le second moyen, sans contrôle préalable, sert seulement à éprouver la garde de transition.
    for (const [suffix, checker] of [['test-payment', { code: 'checkout-reservation-current', arguments: [] }], ['unchecked-payment', undefined]]) {
      await scoped.query('mutation($input:CreatePaymentMethodInput!){createPaymentMethod(input:$input){id}}', {
        input: { code: `${market.code}-${suffix}`, enabled: true, handler: { code: 's20-test-payment', arguments: [] }, checker,
          translations: [{ languageCode: market.language, name: `Paiement fictif S20 ${suffix}`, description: '' }] } });
    }
    // Moyen du prestataire : il n'enregistre qu'un règlement rapproché par `payCheckout`.
    await scoped.query('mutation($input:CreatePaymentMethodInput!){createPaymentMethod(input:$input){id}}', {
      input: { code: `${market.code}-provider`, enabled: true, handler: { code: 'checkout-provider-payment', arguments: [] },
        checker: { code: 'checkout-reservation-current', arguments: [] },
        translations: [{ languageCode: market.language, name: 'Carte (simulateur S20)', description: '' }] } });
    fixtures.markets[key] = { ...market, channelId: channel.id, token: channel.token, zoneId: zone.id, locationId: location.id, shippingMethodId: shipping.id };
  }
  return fixtures;
}

let sequence = 0;
/** Variante suivie, sans survente, avec `stock` unités sur l'unique emplacement du marché. */
export async function createVariant(session, market, { stock, price }) {
  const admin = await client(session, { channel: market.token }).login();
  const name = `S20 article ${++sequence}`;
  const { createProduct: product } = await admin.query('mutation($input:CreateProductInput!){createProduct(input:$input){id}}', {
    input: { enabled: true, translations: [{ languageCode: market.language, name, slug: `s20-${sequence}-${randomBytes(3).toString('hex')}`, description: '' }] } });
  const { createProductVariants: [variant] } = await admin.query('mutation($input:[CreateProductVariantInput!]!){createProductVariants(input:$input){id sku}}', {
    input: [{ productId: product.id, sku: `S20-${sequence}-${randomBytes(3).toString('hex')}`, price, trackInventory: 'TRUE',
      stockLevels: [{ stockLocationId: market.locationId, stockOnHand: stock }], translations: [{ languageCode: market.language, name }] }] });
  return variant;
}

export async function stockOf(session, variantId) {
  const [level] = await sql(session, 'SELECT COALESCE(SUM("stockOnHand"),0)::int AS "onHand", COALESCE(SUM("stockAllocated"),0)::int AS allocated FROM stock_level WHERE "productVariantId" = $1', [variantId]);
  const [movements] = await sql(session, `SELECT COUNT(*) FILTER (WHERE discriminator='Allocation')::int AS allocations, COUNT(*) FILTER (WHERE discriminator='Release')::int AS releases FROM stock_movement WHERE "productVariantId" = $1`, [variantId]);
  const [held] = await sql(session, `SELECT COUNT(*)::int AS count, COALESCE(SUM((l->>'quantity')::int),0)::int AS quantity FROM checkout_reservation r, json_array_elements(r.lines::json) l WHERE r.state IN ('held','confirmed') AND l->>'productVariantId' = $1`, [String(variantId)]);
  return { onHand: level.onHand, allocated: level.allocated, available: level.onHand - level.allocated, ...movements, reservations: held.count, reserved: held.quantity };
}

const ATTEMPT = 'id orderId orderCode state amountMinor currencyCode methodCode incident errorCode providerPaymentId vendurePaymentId';
const ORDER = 'id code state totalWithTax currencyCode lines{id quantity productVariant{id}}';
const result = (data, key) => {
  const value = data[key];
  if (value?.errorCode) { const error = new Error(`${value.errorCode}: ${value.message ?? ''}`); error.errorCode = value.errorCode; error.detail = value; throw error; }
  return value;
};
/** Acheteur invité sur un marché, par les mutations natives de la Shop API. */
export function buyer(session, market, options = {}) {
  const shop = client(session, { channel: market.token, shop: true, ...options });
  const context = { currencyCode: market.currency, languageCode: market.language, countryCode: market.country };
  const api = {
    shop, context,
    add: async (variantId, quantity = 1) => result(await shop.query(`mutation($id:ID!,$q:Int!){addItemToOrder(productVariantId:$id,quantity:$q){... on Order{${ORDER}} ... on ErrorResult{errorCode message}}}`, { id: variantId, q: quantity }), 'addItemToOrder'),
    adjust: async (lineId, quantity) => result(await shop.query(`mutation($id:ID!,$q:Int!){adjustOrderLine(orderLineId:$id,quantity:$q){... on Order{${ORDER}} ... on ErrorResult{errorCode message}}}`, { id: lineId, q: quantity }), 'adjustOrderLine'),
    remove: async lineId => result(await shop.query(`mutation($id:ID!){removeOrderLine(orderLineId:$id){... on Order{${ORDER}} ... on ErrorResult{errorCode message}}}`, { id: lineId }), 'removeOrderLine'),
    customer: async () => result(await shop.query(`mutation($input:CreateCustomerInput!){setCustomerForOrder(input:$input){... on Order{id} ... on ErrorResult{errorCode message}}}`, {
      input: { firstName: 'Acheteur', lastName: 'S20', emailAddress: `s20-${randomBytes(6).toString('hex')}@local.test` } }), 'setCustomerForOrder'),
    shippingAddress: async (address = market.address) => result(await shop.query(`mutation($input:CreateAddressInput!){setOrderShippingAddress(input:$input){... on Order{${ORDER}} ... on ErrorResult{errorCode message}}}`, { input: address }), 'setOrderShippingAddress'),
    billingAddress: async (address = market.address) => result(await shop.query(`mutation($input:CreateAddressInput!){setOrderBillingAddress(input:$input){... on Order{${ORDER}} ... on ErrorResult{errorCode message}}}`, { input: address }), 'setOrderBillingAddress'),
    shippingMethod: async (id = market.shippingMethodId) => result(await shop.query(`mutation($id:[ID!]!){setOrderShippingMethod(shippingMethodId:$id){... on Order{${ORDER}} ... on ErrorResult{errorCode message}}}`, { id: [id] }), 'setOrderShippingMethod'),
    /** Panier complet : article, client invité, adresses du marché, livraison standard. */
    async prepare(variantId, quantity = 1) {
      await api.add(variantId, quantity); await api.customer(); await api.shippingAddress(); await api.billingAddress();
      return api.shippingMethod();
    },
    quote: async (declared = context) => (await shop.query(`query($c:CheckoutContextInput!){checkoutQuote(context:$c){
      orderId orderCode orderState marketId channelId languageCode currencyCode shippingCountryCode fingerprint netMinor taxMinor totalMinor scale
      lines{orderLineId productVariantId sku quantity unitNetMinor unitTotalMinor netMinor taxMinor totalMinor taxRate}
      shipping{shippingMethodId netMinor taxMinor totalMinor}}}`, { c: declared })).checkoutQuote,
    reserve: async (fingerprint, declared = context) => (await shop.query(`mutation($c:CheckoutContextInput!,$f:String!){reserveCheckout(context:$c,fingerprint:$f){
      id orderId state fingerprint totalMinor currencyCode expiresAt lines{orderLineId productVariantId quantity allocations{allocationId stockLocationId quantity}}}}`, { c: declared, f: fingerprint })).reserveCheckout,
    quoteAndReserve: async () => api.reserve((await api.quote()).fingerprint),
    reservation: async () => (await shop.query('{activeCheckoutReservation{id state fingerprint quoteCurrent expiresAt}}')).activeCheckoutReservation,
    transition: async state => result(await shop.query(`mutation($s:String!){transitionOrderToState(state:$s){... on Order{${ORDER}} ... on OrderStateTransitionError{errorCode message transitionError}}}`, { s: state }), 'transitionOrderToState'),
    pay: async (method = 'test-payment') => result(await shop.query(`mutation($input:PaymentInput!){addPaymentToOrder(input:$input){... on Order{${ORDER}} ... on ErrorResult{errorCode message}}}`, {
      input: { method: `${market.code}-${method}`, metadata: {} } }), 'addPaymentToOrder'),
    /** Paiement par le prestataire ; rappeler avec le même instrument reprend la tentative ouverte. */
    payProvider: async (instrument = 'sim_ok', fingerprint) => (await shop.query(`mutation($f:String!,$m:String!,$i:String!){payCheckout(fingerprint:$f,method:$m,instrument:$i){${ATTEMPT}}}`, {
      f: fingerprint ?? (await api.reservation())?.fingerprint ?? 'none', m: `${market.code}-provider`, i: instrument })).payCheckout,
    cancelPayment: async () => (await shop.query(`mutation{cancelCheckoutPayment{${ATTEMPT}}}`)).cancelCheckoutPayment,
    payment: async () => (await shop.query(`{activeCheckoutPayment{${ATTEMPT}}}`)).activeCheckoutPayment,
    order: async () => (await shop.query(`{activeOrder{${ORDER} shippingAddress{countryCode} billingAddress{countryCode} shippingLines{shippingMethod{id} priceWithTax}}}`)).activeOrder,
  };
  return api;
}
