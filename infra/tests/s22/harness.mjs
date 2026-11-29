import { fork } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { childEnvironment, root } from '../../dev/session.mjs';
import { apiClient } from '../s10/runtime.mjs';
import { seed } from '../s10/fixtures.mjs';

async function portFree(port) {
  const server = net.createServer();
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', resolve);
    });
    const { port: bound } = server.address();
    await new Promise((resolve) => server.close(resolve));
    return bound;
  } catch {
    return null;
  }
}
// Port prévu par la fiche s'il est libre, sinon un port libre. Aucun processus n'est arrêté.
const pick = async (preferred) => (await portFree(preferred)) ?? (await portFree(0));

// Session S22 de la vague 2, session C. infra/dev/session.mjs ne connaît pas encore cette mission.
export async function makeSession() {
  const base = path.join(root, '.data/v2-s22-c');
  await mkdir(base, { recursive: true, mode: 0o700 });
  const dataDir = await mkdtemp(path.join(base, 'tests-'));
  const session = {
    id: 'v2-s22-c',
    dataDir,
    file: path.join(dataDir, 'session.json'),
    postgresDir: path.join(dataDir, 'postgres'),
    mediaDir: path.join(dataDir, 'media'),
    backupDir: path.join(dataDir, 'backups'),
    apiPort: await pick(4103),
    dashboardPort: await pick(5103),
    postgresPort: await pick(5543),
    database: 'v2_s22_c',
    shopId: `local:${randomUUID()}`,
    databaseUser: 'ecom_dev',
    databasePassword: randomBytes(32).toString('hex'),
    adminUsername: 'admin-c@local.test',
    adminPassword: randomBytes(24).toString('hex'),
    cookieSecret: randomBytes(32).toString('hex'),
  };
  await mkdir(session.mediaDir, { recursive: true, mode: 0o700 });
  await writeFile(session.file, JSON.stringify(session), { mode: 0o600 });
  return session;
}

export function processes(session) {
  const children = new Set();
  function start(args = [], extra = {}) {
    const child = fork(path.join(root, 'infra/tests/s22/server.cjs'), args, {
      cwd: root,
      env: { ...childEnvironment(session), ECOM_PROJECT_ROOT: root, ...extra },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.output = () => output;
    children.add(child);
    child.on('exit', () => children.delete(child));
    return child;
  }
  function message(child, accept, timeout = 90_000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Délai dépassé : ${child.output()}`)), timeout);
      child.on('message', (value) => {
        if (accept(value)) {
          clearTimeout(timer);
          resolve(value);
        }
      });
      child.on('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Processus arrêté (${code}) : ${child.output()}`));
      });
    });
  }
  async function stop(child, signal = 'SIGTERM') {
    if (!child || child.exitCode !== null || child.signalCode) return;
    const exit = once(child, 'exit');
    child.kill(signal);
    await exit;
  }
  return {
    start,
    message,
    stop,
    ready: async (args, extra) => {
      const child = start(args, extra);
      await message(child, (value) => value.ready);
      return child;
    },
    stopAll: () => Promise.all([...children].map((child) => stop(child, 'SIGKILL'))),
  };
}

const check = (value, name) => {
  if (!value?.id) throw new Error(`${name} non créé : ${value?.errorCode ?? 'réponse vide'}`);
  return value;
};

// Deux marchés S10, un produit vendu dans les deux devises, livraison et paiements fictifs.
export async function seedCommerce(session, prices) {
  const fixtures = await seed(session);
  const admin = apiClient(session);
  await admin.login();
  const zone = (await admin.query('query{zones{items{id}}}')).zones.items[0];
  const countries = [];
  for (const [code, name] of [['BE', 'Belgique'], ['US', 'États-Unis']])
    countries.push(
      (await admin.query(
        'mutation($input:CreateCountryInput!){createCountry(input:$input){id}}',
        { input: { code, enabled: true, translations: [{ languageCode: 'fr', name }, { languageCode: 'en', name }] } },
      )).createCountry.id,
    );
  await admin.query('mutation($id:ID!,$members:[ID!]!){addMembersToZone(zoneId:$id,memberIds:$members){id}}', {
    id: zone.id,
    members: countries,
  });
  await admin.query('mutation($input:CreateTaxRateInput!){createTaxRate(input:$input){id}}', {
    input: { name: 'S22 - taxe fictive à zéro', enabled: true, value: 0, categoryId: fixtures.tax.id, zoneId: zone.id },
  });
  const markets = {};
  for (const [key, language] of [['be', 'fr'], ['us', 'en']]) {
    const channel = fixtures.channels[key];
    const client = apiClient(session, { channel: channel.token });
    await client.login();
    markets[key] = { ...channel, id: String(channel.id), language, currency: prices[key].currency, client };
  }
  const { be, us } = markets;
  const product = (await be.client.query(
    'mutation{createProduct(input:{translations:[{languageCode:fr,name:"Produit S22",slug:"produit-s22",description:"Fixture"}]}){id}}',
  )).createProduct;
  const [variant] = (await be.client.query(
    'mutation($input:[CreateProductVariantInput!]!){createProductVariants(input:$input){id}}',
    { input: [{ productId: product.id, sku: 'S22-FIXTURE', price: prices.be.unitPriceMinor, trackInventory: 'FALSE', translations: [{ languageCode: 'fr', name: 'Produit S22' }] }] },
  )).createProductVariants;
  await admin.query('mutation($input:AssignProductsToChannelInput!){assignProductsToChannel(input:$input){id}}', {
    input: { productIds: [product.id], channelId: us.id },
  });
  await us.client.query('mutation($input:[UpdateProductVariantInput!]!){updateProductVariants(input:$input){id}}', {
    input: [{ id: variant.id, price: prices.us.unitPriceMinor }],
  });
  for (const market of [be, us]) {
    check(
      (await market.client.query(
        'mutation($input:CreateShippingMethodInput!){createShippingMethod(input:$input){id}}',
        {
          input: {
            code: `s22-shipping-${market.language}`,
            fulfillmentHandler: 'manual-fulfillment',
            checker: { code: 'default-shipping-eligibility-checker', arguments: [{ name: 'orderMinimum', value: '0' }] },
            calculator: {
              code: 'default-shipping-calculator',
              arguments: [
                { name: 'rate', value: String(prices[market === be ? 'be' : 'us'].shippingMinor) },
                { name: 'includesTax', value: 'auto' },
                { name: 'taxRate', value: '0' },
              ],
            },
            translations: [{ languageCode: market.language, name: 'Livraison de test', description: '' }],
          },
        },
      )).createShippingMethod,
      'Mode de livraison',
    );
    for (const [code, automatic] of [['auto', 'true'], ['manual', 'false']])
      check(
        (await market.client.query(
          'mutation($input:CreatePaymentMethodInput!){createPaymentMethod(input:$input){id}}',
          {
            input: {
              code: `s22-${code}`,
              enabled: true,
              handler: { code: 'dummy-payment-handler', arguments: [{ name: 'automaticSettle', value: automatic }] },
              translations: [{ languageCode: market.language, name: `Paiement fictif ${code}`, description: '' }],
            },
          },
        )).createPaymentMethod,
        'Moyen de paiement',
      );
  }
  return { fixtures, admin, markets, variantId: variant.id };
}

const orderFields = '__typename ... on Order{id code state totalWithTax currencyCode payments{id amount state}} ... on ErrorResult{errorCode message}';
// Vraie commande Vendure passée par la Shop API, avec le paiement fictif du moteur.
export async function placeOrder(session, market, variantId, quantity, method) {
  const shop = apiClient(session, { channel: market.token, shop: true });
  const expect = (value) => {
    if (value.__typename !== 'Order') throw new Error(`Commande refusée : ${value.errorCode} ${value.message ?? ''}`);
    return value;
  };
  expect((await shop.query(`mutation($id:ID!,$q:Int!){addItemToOrder(productVariantId:$id,quantity:$q){${orderFields}}}`, { id: variantId, q: quantity })).addItemToOrder);
  expect((await shop.query(`mutation($email:String!){setCustomerForOrder(input:{firstName:"Client",lastName:"Fictif",emailAddress:$email}){${orderFields}}}`, { email: `client-${randomBytes(6).toString('hex')}@local.test` })).setCustomerForOrder);
  expect((await shop.query(`mutation($country:String!){setOrderShippingAddress(input:{fullName:"Client Fictif",streetLine1:"1 rue de Test",city:"Ville",postalCode:"1000",countryCode:$country}){${orderFields}}}`, { country: market.currency === 'EUR' ? 'BE' : 'US' })).setOrderShippingAddress);
  const { eligibleShippingMethods } = await shop.query('query{eligibleShippingMethods{id}}');
  expect((await shop.query(`mutation($id:[ID!]!){setOrderShippingMethod(shippingMethodId:$id){${orderFields}}}`, { id: [eligibleShippingMethods[0].id] })).setOrderShippingMethod);
  expect((await shop.query(`mutation{transitionOrderToState(state:"ArrangingPayment"){${orderFields}}}`)).transitionOrderToState);
  return expect((await shop.query(`mutation($method:String!){addPaymentToOrder(input:{method:$method,metadata:{}}){${orderFields}}}`, { method: `s22-${method}` })).addPaymentToOrder);
}
