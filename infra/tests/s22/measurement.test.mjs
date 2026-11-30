import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { root } from '../../dev/session.mjs';
import { databaseClient, startPostgres } from '../../dev/postgres.mjs';
import { apiClient, createMember } from '../s10/runtime.mjs';
import { makeSession, placeOrder, processes, seedCommerce } from './harness.mjs';

const require = createRequire(import.meta.url);
const { DataSource } = require('typeorm');
const { appendEvent } = require('../../../apps/commerce/dist/plugins/operations/journal');
const calc = JSON.parse(await readFile(path.join(root, 'docs/livraisons/S22/jeu-de-calcul.json'), 'utf8'));
const CONSUMER = 'measurement-commerce-v1';
const run = randomBytes(4).toString('hex');

test('S22 : collecte, projections et rapprochement sur Vendure et PostgreSQL réels', { timeout: 540_000 }, async (t) => {
  const session = await makeSession();
  const proc = processes(session);
  console.log(`S22 ports API=${session.apiPort}, PostgreSQL=${session.postgresPort}, données=${path.relative(root, session.dataDir)}`);
  let postgres, db, source, api, worker, admin, markets, variantId, reader;
  const orders = {};
  const proof = { ports: { api: session.apiPort, postgres: session.postgresPort }, observed: {} };

  async function connect() {
    db = databaseClient(session);
    await db.connect();
    source = await new DataSource({
      type: 'postgres',
      host: '127.0.0.1',
      port: session.postgresPort,
      database: session.database,
      username: session.databaseUser,
      password: session.databasePassword,
    }).initialize();
  }
  async function disconnect() {
    await source?.destroy();
    await db?.end();
    source = db = undefined;
  }
  t.after(async () => {
    await proc.stopAll();
    await disconnect().catch(() => {});
    await postgres?.stop().catch(() => {});
  });

  const sql = async (query, values = []) => (await db.query(query, values)).rows;
  const one = async (query, values = []) => (await sql(query, values))[0];
  const today = () => new Date().toISOString().slice(0, 10);
  const yesterday = () => new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  // Fenêtre de deux jours : le test reste juste s'il traverse minuit UTC.
  const window = () => ({ from: yesterday(), to: today() });
  const read = (name, market, variables = window(), client = market.client) =>
    client.query(`query($from:String!,$to:String!){${name}(from:$from,to:$to)}`, variables).then((data) => data[name]);
  const collection = (market) => market.client.query('query{measurementCollection}').then((d) => d.measurementCollection);
  const anomalies = async (market, kind) => (await collection(market)).anomalies.filter((a) => a.kind === kind);
  const total = (sales, currency) => sales.totals.find((row) => row.currency === currency);
  const pick = (row) => ({
    currency: row.currency,
    ordersPlaced: row.ordersPlaced,
    placedMinor: row.placedMinor,
    settledMinor: row.settledMinor,
    authorizedPendingMinor: row.authorizedPendingMinor,
    ordersSettled: row.ordersSettled,
  });
  const receptions = () => one('SELECT coalesce(max(id),0)::int AS id FROM s12_reception').then((row) => row.id);
  const since = async (id) =>
    (await sql('SELECT status FROM s12_reception WHERE id > $1 AND consumer_id=$2 ORDER BY id', [id, CONSUMER])).map((r) => r.status);
  async function drained() {
    for (let i = 0; i < 200; i++) {
      if ((await one('SELECT count(*)::int AS n FROM s12_outbox WHERE delivered_at IS NULL')).n === 0) return;
      await delay(100);
    }
    assert.fail(`Journal de sortie non vidé : ${worker?.output()}`);
  }

  // FIXTURE S20 : émetteur de remplacement. Il écrit dans le journal de sortie S12, comme le fera S20
  // dans la transaction de commande ; les commandes et paiements référencés sont de vrais objets Vendure.
  let counter = 0;
  function fixtureEvent(type, market, aggregate, payload, options = {}) {
    counter++;
    const key = options.key ?? `fixture:${run}:${counter}`;
    const now = new Date().toISOString();
    return {
      eventId: `s22-fixture-${run}-${counter}`,
      schemaVersion: 1,
      type,
      payloadVersion: options.payloadVersion ?? 1,
      scope: {
        shopId: session.shopId,
        marketId: `vendure-channel:${market.id}`,
        channelId: market.id,
        languageCode: market.language,
        currencyCode: market.currency,
      },
      source: options.source ?? { kind: 'server', module: 's20-fixture', accountId: null, sourceEventId: key },
      deduplicationKey: key,
      occurredAt: now,
      receivedAt: now,
      recordedAt: now,
      aggregate: { shopId: session.shopId, ...aggregate },
      sequence: options.sequence ?? null,
      correlationId: `s22-fixture:${aggregate.id}`,
      causationId: null,
      payload,
    };
  }
  const money = (minor, market) => ({ minor, currency: market.currency, scale: 2 });
  const placedEvent = (order, options) =>
    fixtureEvent('commerce.order.placed', order.market, { kind: 'Order', id: order.id }, { orderId: order.id, total: money(order.totalWithTax, order.market) }, options);
  const paymentEvent = (order, state, options = {}) =>
    fixtureEvent(
      'commerce.payment.observed',
      options.market ?? order.market,
      { kind: 'Payment', id: order.paymentId },
      { paymentId: order.paymentId, observedState: state, amount: money(options.amount ?? order.totalWithTax, options.market ?? order.market) },
      { sequence: state === 'settled' ? 2 : 1, ...options },
    );
  // Remet les événements un par un et retourne le statut de chaque réception.
  async function emit(...events) {
    const statuses = [];
    for (const event of events) {
      const before = await receptions();
      await source.transaction((manager) => appendEvent(manager, event));
      await drained();
      statuses.push(...(await since(before)));
    }
    return statuses;
  }
  // Nouvelle remise du même événement par le journal (livraison au moins une fois).
  async function redeliver(event) {
    const before = await receptions();
    await sql('UPDATE s12_outbox SET delivered_at=NULL WHERE id=$1', [event.eventId]);
    await drained();
    return since(before);
  }
  const facts = async () => ({
    orders: await sql('SELECT shop_id,order_id,channel_id,market_id,currency,placed_at,total_minor,fixture FROM s22_order_fact ORDER BY order_id'),
    payments: await sql('SELECT shop_id,payment_id,order_id,rank,amount_minor,currency,fixture FROM s22_payment_fact ORDER BY payment_id'),
  });
  // Lecture indépendante du plugin : commandes et paiements par l'API d'administration native de Vendure.
  async function vendureAuthority(market) {
    const { orders: list } = await market.client.query(
      'query($after:DateTime!){orders(options:{take:100,filter:{orderPlacedAt:{after:$after}}}){items{id currencyCode totalWithTax payments{state amount}}}}',
      { after: `${yesterday()}T00:00:00.000Z` },
    );
    return {
      currency: market.currency,
      orders: list.items.length,
      placedMinor: list.items.reduce((n, o) => n + o.totalWithTax, 0),
      settledMinor: list.items.flatMap((o) => o.payments).filter((p) => p.state === 'Settled').reduce((n, p) => n + p.amount, 0),
    };
  }

  postgres = await startPostgres(session);
  api = await proc.ready();
  await connect();
  ({ admin, markets, variantId } = await seedCommerce(session, calc.markets));
  const { be, us } = markets;

  await t.test('Droits : lecture réservée, écriture publique limitée à la navigation', async () => {
    await assert.rejects(() => apiClient(session, { channel: be.token }).query('query{measurementMetrics}'));
    const password = randomBytes(24).toString('hex');
    const member = await createMember(admin, [be.id], 's22-reader', password, ['ReadMeasurement']);
    reader = apiClient(session, { channel: be.token });
    await reader.login(member.email, password);
    const metrics = (await reader.query('query{measurementMetrics}')).measurementMetrics;
    assert.equal(metrics.length, 9);
    for (const metric of metrics)
      for (const field of ['id', 'version', 'effectiveFrom', 'trigger', 'population', 'market', 'currency', 'period', 'delay', 'limits'])
        assert.ok(metric[field] !== undefined && metric[field] !== '', `${metric.id}.${field}`);
    await read('measurementSales', be, window(), reader);
    await assert.rejects(() => reader.query('mutation{rebuildMeasurementProjection(projection:"sales")}'));
    await assert.rejects(() => reader.query('mutation($from:String!,$to:String!){reconcileMeasurement(from:$from,to:$to)}', window()));
    // Membre authentifié sans ReadMeasurement : chaque lecture et chaque gestion est refusée par le serveur.
    const outsider = await createMember(admin, [be.id], 's22-outsider', password, ['ReadOrder', 'ReadCatalog']);
    const denied = apiClient(session, { channel: be.token });
    await denied.login(outsider.email, password);
    for (const operation of [
      'query{measurementMetrics}',
      'query{measurementCollection}',
      'query($from:String!,$to:String!){measurementSales(from:$from,to:$to)}',
      'query($from:String!,$to:String!){measurementFunnel(from:$from,to:$to)}',
      'query($from:String!,$to:String!){measurementReconciliation(from:$from,to:$to)}',
      'mutation($from:String!,$to:String!){reconcileMeasurement(from:$from,to:$to)}',
      'mutation{rebuildMeasurementProjection(projection:"sales")}',
      'mutation{acknowledgeMeasurementAnomaly(id:"1")}',
    ])
      await assert.rejects(
        () => denied.query(operation, operation.includes('$from') ? window() : {}),
        (error) => error.codes?.includes('FORBIDDEN'),
        operation,
      );
    // Rôle limité au marché belge : le marché américain lui reste fermé.
    const elsewhere = apiClient(session, { channel: us.token });
    await assert.rejects(async () => {
      await elsewhere.login(member.email, password);
      await read('measurementSales', us, window(), elsewhere);
    });
    // La collecte publique n'existe pas dans l'API d'administration, et les lectures pas dans la Shop API.
    await assert.rejects(() => be.client.query('mutation{collectNavigation(input:{})}'));
    await assert.rejects(() => apiClient(session, { channel: be.token, shop: true }).query('query{measurementMetrics}'));
    for (const period of [{ from: '2026-02-30', to: '2026-03-01' }, { from: today(), to: yesterday() }, { from: '2026-01-01', to: '2026-12-31' }])
      await assert.rejects(() => read('measurementSales', be, period), /INVALID_PERIOD/);
  });

  await t.test('Collecte absente : aucune valeur, pas un zéro', async () => {
    const sales = await read('measurementSales', be);
    assert.equal(sales.collection.state, 'absent');
    assert.equal(sales.totals, null);
    assert.deepEqual(sales.rows, []);
    const funnel = await read('measurementFunnel', be);
    assert.equal(funnel.collection.navigation.state, 'absent');
    for (const step of funnel.steps) assert.deepEqual([step.value, step.state], [null, 'absent']);
    assert.deepEqual(funnel.orderRate, { numerator: null, denominator: null, available: false });
  });

  await t.test('Zéro observé, période incomplète et retard sont des états distincts', async () => {
    worker = await proc.ready(['--worker']);
    for (let i = 0; i < 100 && !(await one("SELECT 1 AS ok FROM s22_source_state WHERE source='commerce'")); i++) await delay(100);
    // Jour en cours : la collecte tourne mais la période n'est pas close.
    let sales = await read('measurementSales', be, { from: today(), to: today() });
    assert.equal(sales.collection.state, 'incomplete');
    assert.deepEqual(sales.collection.conditions, ['incomplete']);
    assert.deepEqual(pick(total(sales, 'EUR')), { currency: 'EUR', ordersPlaced: 0, placedMinor: 0, settledMinor: 0, authorizedPendingMinor: 0, ordersSettled: 0 });
    // Hier : antérieur au début de collecte, donc absent et non zéro.
    sales = await read('measurementSales', be, { from: yesterday(), to: yesterday() });
    assert.equal(sales.collection.state, 'absent');
    assert.equal(sales.totals, null);
    // SIMULATION : la collecte est vieillie de trois jours en base pour couvrir une période close.
    await sql("UPDATE s22_source_state SET first_seen_at=now()-interval '3 days' WHERE source='commerce'");
    sales = await read('measurementSales', be, { from: yesterday(), to: yesterday() });
    assert.deepEqual([sales.collection.state, sales.collection.conditions], ['current', []]);
    assert.equal(total(sales, 'EUR').state, 'zero_observed');
    assert.equal(total(sales, 'EUR').ordersPlaced, 0);
    // Retard : la remise est arrêtée, le dernier vidage date de dix minutes (SIMULATION de l'horloge).
    await proc.stop(worker);
    await sql("UPDATE s22_source_state SET last_seen_at=now()-interval '10 minutes' WHERE source='commerce'");
    sales = await read('measurementSales', be, { from: today(), to: today() });
    assert.equal(sales.collection.state, 'late');
    assert.deepEqual(sales.collection.conditions, ['late', 'incomplete']);
    assert.equal(total(sales, 'EUR').state, 'late');
    assert.equal((await collection(be)).sources.commerce.state, 'late');
    worker = await proc.ready(['--worker']);
    for (let i = 0; i < 100 && (await collection(be)).sources.commerce.state !== 'current'; i++) await delay(100);
    assert.equal((await collection(be)).sources.commerce.state, 'current');
    proof.observed.states = ['absent', 'incomplete', 'zero_observed', 'late', 'current'];
  });

  await t.test('Navigation : collecte minimale, bornée et dédupliquée', async () => {
    const shops = { be: apiClient(session, { channel: be.token, shop: true }), us: apiClient(session, { channel: us.token, shop: true }) };
    const sessionId = (key, name) => `${run}-${key}-${name}-0123456789`;
    const hit = (key, input) => shops[key].query('mutation($input:JSON!){collectNavigation(input:$input)}', { input }).then((d) => d.collectNavigation.status);
    const before = await one('SELECT (SELECT count(*) FROM "order")::int AS orders, (SELECT count(*) FROM payment)::int AS payments, (SELECT count(*) FROM s12_inbox)::int AS inbox');
    const statuses = { be: [], us: [] };
    let n = 0;
    for (const key of ['be', 'us'])
      for (const visit of calc.navigation[key])
        for (const step of visit.steps)
          statuses[key].push(await hit(key, { v: 1, eventKey: `${run}-hit-${++n}`, sessionId: sessionId(key, visit.session), step }));
    for (const key of ['be', 'us']) {
      assert.equal(statuses[key].filter((s) => s === 'counted').length, calc.expected.funnel.accepted[key]);
      assert.equal(statuses[key].filter((s) => s === 'capped').length, calc.expected.funnel.capped[key]);
      const funnel = await read('measurementFunnel', markets[key]);
      const observed = Object.fromEntries(funnel.steps.filter((s) => s.source === 'navigation').map((s) => [s.metric, s.value]));
      assert.deepEqual(observed, calc.expected.funnel[key]);
      proof.observed[`funnel.${key}`] = observed;
    }
    // Même clé, même contenu : doublon sans effet. Même clé, autre contenu : conflit visible, compteur inchangé.
    const first = { v: 1, eventKey: `${run}-hit-1`, sessionId: sessionId('be', 's1'), step: 'page_view' };
    assert.equal(await hit('be', first), 'duplicate');
    assert.equal(await hit('be', { ...first, step: 'checkout_start' }), 'conflict');
    assert.equal((await anomalies(be, 'nav_conflict')).length, 1);
    assert.equal((await anomalies(be, 'nav_capped')).length, 1);
    assert.equal((await anomalies(us, 'nav_conflict')).length, 0);
    // La même clé dans un autre marché est un autre événement.
    assert.equal(await hit('us', { ...first, sessionId: sessionId('us', 'u1') }), 'counted');
    // Charges refusées : version inconnue, étape de paiement, champ en trop, identifiants hors format.
    const valid = { v: 1, eventKey: `${run}-refused`, sessionId: sessionId('be', 'refused'), step: 'page_view' };
    for (const input of [
      { ...valid, v: 2 },
      { ...valid, step: 'payment_settled' },
      { ...valid, orderId: '1' },
      { ...valid, amount: { minor: 5500, currency: 'EUR', scale: 2 } },
      { ...valid, sessionId: 'court' },
      { ...valid, eventKey: 'x'.repeat(65) },
      { ...valid, sessionId: 'client@example.test-0123' },
      { v: 1, eventKey: valid.eventKey, sessionId: valid.sessionId },
      [valid],
      'page_view',
    ])
      await assert.rejects(() => hit('be', input), /INVALID_NAVIGATION_EVENT/);
    const funnel = await read('measurementFunnel', be);
    assert.equal(funnel.steps[0].value, calc.expected.funnel.be['funnel.sessions']);
    assert.equal(funnel.steps[3].value, calc.expected.funnel.be['funnel.checkout_starts']);
    assert.equal(funnel.collection.navigation.state, 'inconsistent');
    // Aucune commande, aucun paiement, aucune réception de domaine : la navigation n'atteint pas le commerce.
    assert.deepEqual(await one('SELECT (SELECT count(*) FROM "order")::int AS orders, (SELECT count(*) FROM payment)::int AS payments, (SELECT count(*) FROM s12_inbox)::int AS inbox'), before);
    assert.equal((await one('SELECT count(*)::int AS n FROM s22_order_fact')).n, 0);
    // Rien d'autre qu'un condensat de session n'est conservé.
    const stored = await sql('SELECT * FROM s22_nav_hit');
    assert.deepEqual(Object.keys(stored[0]).sort(), ['channel_id', 'day', 'digest', 'event_key', 'market_id', 'received_at', 'shop_id', 'step', 'unit']);
    assert.ok(stored.every((row) => /^[0-9a-f]{32}$/.test(row.unit) && !JSON.stringify(row).includes('0123456789')));
  });

  await t.test('Commandes Vendure réelles pour le jeu de calcul', async () => {
    for (const spec of calc.orders) {
      const market = markets[spec.market];
      const order = await placeOrder(session, market, variantId, spec.quantity, spec.payment);
      assert.equal(order.totalWithTax, spec.totalMinor, `total de ${spec.key}`);
      assert.equal(order.currencyCode, market.currency);
      assert.equal(order.payments[0].state, spec.payment === 'auto' ? 'Settled' : 'Authorized');
      orders[spec.key] = { ...order, market, paymentId: order.payments[0].id };
    }
    // Sans événement, des commandes existent dans Vendure mais la projection reste vide.
    assert.equal((await one('SELECT count(*)::int AS n FROM s22_order_fact')).n, 0);
    assert.equal(total(await read('measurementSales', be), 'EUR').ordersPlaced, 0);
  });

  await t.test('Ordre nominal, doublon de transport et événement ancien (SC03)', async () => {
    const { A, B } = orders;
    const settledA = paymentEvent(A, 'settled');
    assert.deepEqual(await emit(placedEvent(A), paymentEvent(A, 'authorized'), settledA), ['applied', 'applied', 'applied']);
    // Deuxième transport du même événement de domaine : même clé, même contenu.
    assert.deepEqual(await redeliver(settledA), ['duplicate']);
    // Même événement de domaine reçu sous un autre identifiant de transport.
    assert.deepEqual(await emit({ ...settledA, eventId: `${settledA.eventId}-bis`, receivedAt: new Date().toISOString() }), ['duplicate']);
    // Désordre : règlement (séquence 2) avant l'autorisation (séquence 1) et avant la commande.
    const settledB = paymentEvent(B, 'settled');
    assert.deepEqual(await emit(settledB), ['applied']);
    assert.deepEqual(await sql('SELECT rank FROM s22_payment_fact WHERE payment_id=$1', [B.paymentId]), [{ rank: 2 }]);
    assert.deepEqual(await redeliver(settledB), ['duplicate']);
    assert.deepEqual(await emit(paymentEvent(B, 'authorized'), placedEvent(B)), ['stale', 'applied']);
    // L'événement ancien est conservé mais ne rétrograde rien ; un seul règlement par commande.
    assert.deepEqual(await sql('SELECT rank, amount_minor::int AS amount FROM s22_payment_fact WHERE payment_id=$1', [B.paymentId]), [{ rank: 2, amount: 3080 }]);
    assert.deepEqual(pick(total(await read('measurementSales', be), 'EUR')), { currency: 'EUR', ordersPlaced: 2, placedMinor: 4870, settledMinor: 4870, authorizedPendingMinor: 0, ordersSettled: 2 });
    assert.equal((await collection(be)).anomalies.filter((a) => a.source === 'commerce').length, 0);
  });

  await t.test('Source sans séquence, conflit de contenu et marché étranger', async () => {
    const { A, D, E, C } = orders;
    // Sans séquence garantie : chaque réception relit le paiement de référence.
    assert.deepEqual(await emit(paymentEvent(D, 'settled', { sequence: null }), paymentEvent(D, 'authorized', { sequence: null }), placedEvent(D)), ['applied', 'applied', 'applied']);
    assert.deepEqual(await sql('SELECT rank FROM s22_payment_fact WHERE payment_id=$1', [D.paymentId]), [{ rank: 2 }]);
    // Même clé, montant différent : conflit conservé, aucun deuxième revenu.
    const settledE = paymentEvent(E, 'settled');
    assert.deepEqual(await emit(placedEvent(E), paymentEvent(E, 'authorized'), settledE), ['applied', 'applied', 'applied']);
    const altered = { ...settledE, eventId: `${settledE.eventId}-altered`, payload: { ...settledE.payload, amount: money(9999, us) } };
    assert.deepEqual(await emit(altered), ['conflict']);
    assert.equal((await anomalies(us, 'event_conflict')).length, 1);
    assert.deepEqual(pick(total(await read('measurementSales', us), 'USD')), calc.expected.phase1.projection.us);
    assert.equal((await read('measurementSales', us)).collection.state, 'inconsistent');
    // Montant annoncé différent du paiement Vendure sous une clé neuve : rien n'est écrit.
    assert.deepEqual(await emit(paymentEvent(E, 'settled', { sequence: null, amount: 9999 })), ['needs_reconciliation']);
    // Paiement américain présenté dans le marché belge : refusé, le marché belge n'en hérite pas.
    assert.deepEqual(await emit(paymentEvent(D, 'settled', { sequence: null, market: be, amount: 2090 })), ['needs_reconciliation']);
    const mismatch = await anomalies(be, 'authority_mismatch');
    assert.equal(mismatch.at(-1).detail.code, 'MARKET_MISMATCH');
    // Événement navigateur ou version de charge inconnue annonçant le règlement de C : quarantaine.
    assert.deepEqual(await emit(placedEvent(C), paymentEvent(C, 'authorized')), ['applied', 'applied']);
    assert.deepEqual(
      await emit(
        paymentEvent(C, 'settled', { source: { kind: 'browser', module: 'storefront', accountId: null, sourceEventId: 'forged' } }),
        paymentEvent(C, 'settled', { sequence: null, payloadVersion: 2 }),
        paymentEvent(C, 'settled', { sequence: null, source: { kind: 'server', module: 'unregistered', accountId: null, sourceEventId: 'x' } }),
      ),
      ['quarantined', 'quarantined', 'quarantined'],
    );
    assert.deepEqual(await sql('SELECT rank FROM s22_payment_fact WHERE payment_id=$1', [C.paymentId]), [{ rank: 1 }]);
    // Même clé locale venant d'un autre compte : événement légitime distinct, non éliminé.
    const key = `fixture:${run}:shared-key`;
    assert.deepEqual(
      await emit(
        paymentEvent(A, 'settled', { key, sequence: null }),
        paymentEvent(A, 'settled', { key, sequence: null, source: { kind: 'provider', module: 's20-fixture-provider', accountId: 'fixture-account', sourceEventId: key } }),
      ),
      ['applied', 'applied'],
    );
    assert.equal(total(await read('measurementSales', be), 'EUR').settledMinor, 4870);
  });

  await t.test('Provenance : un événement absent du journal de sortie est refusé', async () => {
    const forged = paymentEvent(orders.C, 'settled', { sequence: null });
    const child = proc.start(['--receive'], { S22_EVENT: JSON.stringify(forged) });
    assert.equal((await proc.message(child, (m) => m.status)).status, 'refused');
    // Contenu modifié après écriture dans le journal : le condensat ne correspond plus.
    const [row] = await sql("SELECT document FROM s12_outbox WHERE document->>'type'='commerce.payment.observed' AND document->'aggregate'->>'id'=$1 LIMIT 1", [orders.C.paymentId]);
    const altered = { ...row.document, payload: { ...row.document.payload, observedState: 'settled' } };
    const second = proc.start(['--receive'], { S22_EVENT: JSON.stringify(altered) });
    assert.equal((await proc.message(second, (m) => m.status)).status, 'refused');
    assert.equal((await anomalies(be, 'provenance_refused')).length, 2);
    assert.deepEqual(await sql('SELECT rank FROM s22_payment_fact WHERE payment_id=$1', [orders.C.paymentId]), [{ rank: 1 }]);
  });

  await t.test('Trou : règlement annoncé avant Vendure, anomalie visible et aucun revenu', async () => {
    const { G } = orders;
    assert.deepEqual(await emit(placedEvent(G)), ['applied']);
    // Séquence 2 sans la 1, et Vendure ne connaît qu'une autorisation : le trou reste ouvert.
    const early = paymentEvent(G, 'settled');
    assert.deepEqual(await emit(early), ['gap']);
    assert.equal((await anomalies(be, 'event_gap')).length, 1);
    assert.equal((await sql('SELECT 1 FROM s22_payment_fact WHERE payment_id=$1', [G.paymentId])).length, 0);
    // Une nouvelle remise du même événement ne force rien.
    assert.deepEqual(await redeliver(early), ['gap']);
    assert.equal((await anomalies(be, 'event_gap')).length, 1);
  });

  await t.test('En avance, dans l’ordre : règlement à la séquence attendue avant Vendure, réception rejouable', async () => {
    const { C } = orders;
    // C : commande et autorisation déjà reçues (séquence 1). Vendure ne connaît encore qu'une autorisation.
    const before = (await anomalies(be, 'event_needs_reconciliation')).length;
    const early = paymentEvent(C, 'settled');
    assert.equal(early.sequence, 2);
    assert.deepEqual(await emit(early), ['needs_reconciliation']);
    // Aucun revenu, et la réception n'est pas tenue pour appliquée : le rapprochement saura la reprendre.
    assert.deepEqual(await sql('SELECT rank FROM s22_payment_fact WHERE payment_id=$1', [C.paymentId]), [{ rank: 1 }]);
    assert.deepEqual(await sql("SELECT status FROM s12_inbox WHERE document->>'eventId'=$1", [early.eventId]), [{ status: 'needs_reconciliation' }]);
    assert.equal((await anomalies(be, 'event_needs_reconciliation')).length, before + 1);
    const ahead = (await anomalies(be, 'authority_mismatch')).filter((a) => a.detail.code === 'AHEAD_OF_AUTHORITY' && a.detail.aggregateId === C.paymentId);
    assert.equal(ahead.length, 1);
    // Une nouvelle remise ne force rien et ne multiplie pas les anomalies.
    assert.deepEqual(await redeliver(early), ['needs_reconciliation']);
    assert.deepEqual(await sql('SELECT rank FROM s22_payment_fact WHERE payment_id=$1', [C.paymentId]), [{ rank: 1 }]);
    assert.equal((await anomalies(be, 'event_needs_reconciliation')).length, before + 1);
    orders.C.earlySettled = early;
  });

  await t.test('Jeu de calcul, phase 1 : projection, Vendure et écart attendu', async () => {
    const expected = calc.expected.phase1;
    for (const key of ['be', 'us']) {
      const market = markets[key];
      const sales = await read('measurementSales', market);
      assert.deepEqual(pick(total(sales, market.currency)), expected.projection[key]);
      assert.equal(sales.totals.length, 1, 'une ligne par devise, aucune somme entre devises');
      assert.ok(sales.rows.every((row) => row.currency === market.currency));
      assert.equal(sales.containsFixtures, true);
      assert.equal(total(sales, market.currency).fixtureOrders, expected.projection[key].ordersPlaced);
      assert.deepEqual(await vendureAuthority(market), expected.authority[key]);
      const report = await read('measurementReconciliation', market);
      assert.deepEqual(report.authority.map(({ day, ...rest }) => rest), [expected.authority[key]]);
      assert.deepEqual(
        report.differences.map((d) => ({ kind: d.kind, order: Object.keys(orders).find((k) => orders[k].id === d.orderId) })),
        expected.differences[key],
      );
      assert.equal(report.matches, expected.differences[key].length === 0);
      proof.observed[`phase1.${key}`] = { projection: pick(total(sales, market.currency)), authority: report.authority, differences: report.differences.length };
    }
    // La lecture de rapprochement ne consigne rien ; la mutation rend l'écart visible dans l'état de collecte.
    assert.equal((await anomalies(be, 'reconciliation_missing_in_projection')).length, 0);
    const report = (await be.client.query('mutation($from:String!,$to:String!){reconcileMeasurement(from:$from,to:$to)}', window())).reconcileMeasurement;
    // Vendure n'a pas bougé : les trois événements en attente (G, C et le paiement présenté au mauvais marché) le restent.
    assert.deepEqual(report.retried, { gap: 1, needs_reconciliation: 2 });
    assert.deepEqual(await sql('SELECT rank FROM s22_payment_fact WHERE payment_id=$1', [orders.C.paymentId]), [{ rank: 1 }]);
    assert.equal((await anomalies(be, 'reconciliation_missing_in_projection')).length, 1);
    const funnel = await read('measurementFunnel', be);
    assert.deepEqual(funnel.steps.slice(4).map((s) => [s.metric, s.value]), [['sales.orders_placed', 4], ['sales.orders_settled', 2]]);
    assert.deepEqual(funnel.orderRate, { numerator: 4, denominator: 5, available: true });
  });

  await t.test('Reprise : processus tué après réception et avant accusé, aucun double revenu', async () => {
    const { F } = orders;
    await proc.stop(worker);
    await source.transaction((manager) => appendEvent(manager, paymentEvent(F, 'settled', { sequence: null })));
    const before = await receptions();
    const crashing = proc.start(['--deliver-hang']);
    const received = await proc.message(crashing, (m) => m.received);
    assert.equal(received.status, 'applied');
    await proc.stop(crashing, 'SIGKILL');
    // La réception et la projection sont validées ; l'accusé de remise ne l'est pas.
    assert.equal((await one('SELECT count(*)::int AS n FROM s12_outbox WHERE delivered_at IS NULL')).n, 1);
    assert.deepEqual(await sql('SELECT rank, amount_minor::int AS amount FROM s22_payment_fact WHERE payment_id=$1', [F.paymentId]), [{ rank: 2, amount: 1790 }]);
    worker = await proc.ready(['--worker']);
    await drained();
    assert.deepEqual(await since(before), ['applied', 'duplicate']);
    assert.deepEqual(await emit(placedEvent(F)), ['applied']);
    assert.equal((await sql('SELECT 1 FROM s22_payment_fact WHERE order_id=$1', [F.id])).length, 1);
    assert.equal(total(await read('measurementSales', be), 'EUR').settledMinor, calc.expected.phase1.projection.be.settledMinor + 1790);
  });

  await t.test('Règlements tardifs dans Vendure : rapprochement et clôture des anomalies', async () => {
    const { C, G } = orders;
    for (const order of [C, G]) {
      const { settlePayment } = await be.client.query('mutation($id:ID!){settlePayment(id:$id){__typename ... on Payment{state} ... on ErrorResult{errorCode}}}', { id: order.paymentId });
      assert.equal(settlePayment.state, 'Settled');
    }
    // Avant le rapprochement, la projection ignore encore les deux règlements : l'écart est mesurable.
    const pending = await read('measurementReconciliation', be);
    assert.deepEqual(pending.differences.filter((d) => d.kind === 'settled_mismatch').map((d) => d.orderId).sort(), [C.id, G.id].sort());
    const waiting = (await anomalies(be, 'event_needs_reconciliation')).length;
    // G (hors séquence) et C (séquence attendue) : les règlements annoncés trop tôt sont rejoués contre
    // Vendure par le rapprochement, sans nouvel événement ni reconstruction.
    const report = (await be.client.query('mutation($from:String!,$to:String!){reconcileMeasurement(from:$from,to:$to)}', window())).reconcileMeasurement;
    assert.deepEqual(report.retried, { applied: 2, needs_reconciliation: 1 });
    assert.equal(report.matches, true);
    assert.equal((await anomalies(be, 'event_gap')).length, 0);
    // C : un seul règlement écrit, anomalies de l'événement closes, réception désormais appliquée.
    assert.deepEqual(await sql('SELECT rank, amount_minor::int AS amount FROM s22_payment_fact WHERE order_id=$1', [C.id]), [{ rank: 2, amount: C.totalWithTax }]);
    assert.equal((await anomalies(be, 'event_needs_reconciliation')).length, waiting - 1);
    assert.equal((await anomalies(be, 'authority_mismatch')).filter((a) => a.detail.aggregateId === C.paymentId).length, 0);
    assert.deepEqual(await sql("SELECT status FROM s12_inbox WHERE document->>'eventId'=$1", [C.earlySettled.eventId]), [{ status: 'applied' }]);
    // Rejouer le rapprochement ou la remise n'ajoute rien.
    assert.deepEqual(await redeliver(C.earlySettled), ['duplicate']);
    const again = (await be.client.query('mutation($from:String!,$to:String!){reconcileMeasurement(from:$from,to:$to)}', window())).reconcileMeasurement;
    assert.deepEqual(again.retried, { needs_reconciliation: 1 });
    assert.equal(again.matches, true);
    assert.deepEqual(await sql('SELECT rank FROM s22_payment_fact WHERE order_id=$1', [C.id]), [{ rank: 2 }]);
    assert.equal((await anomalies(be, 'reconciliation_missing_in_projection')).length, 0);
    assert.deepEqual(await sql('SELECT rank, amount_minor::int AS amount FROM s22_payment_fact WHERE payment_id=$1', [G.paymentId]), [{ rank: 2, amount: 4370 }]);
  });

  let snapshot;
  await t.test('Jeu de calcul, état final : mêmes chiffres par marché et par devise', async () => {
    const expected = calc.expected.final;
    for (const key of ['be', 'us']) {
      const market = markets[key];
      const sales = await read('measurementSales', market);
      assert.deepEqual(pick(total(sales, market.currency)), expected.projection[key]);
      assert.deepEqual(await vendureAuthority(market), expected.authority[key]);
      const report = await read('measurementReconciliation', market);
      assert.deepEqual(report.authority, report.projection);
      assert.equal(report.matches, true);
      proof.observed[`final.${key}`] = { projection: pick(total(sales, market.currency)), authority: report.authority };
    }
    // Le canal par défaut est transversal : il ne cumule pas les marchés et ne mélange pas les devises.
    const transversal = (await admin.query('query($from:String!,$to:String!){measurementSales(from:$from,to:$to)}', window())).measurementSales;
    assert.ok(transversal.totals.every((row) => row.ordersPlaced === 0));
    // Un seul règlement par paiement, toutes réceptions confondues.
    assert.equal((await one('SELECT count(*)::int AS n FROM s22_payment_fact')).n, calc.orders.length);
    snapshot = { facts: await facts(), be: await read('measurementSales', be), us: await read('measurementSales', us), funnel: await read('measurementFunnel', be) };
    proof.observed.receptions = (await collection(be)).receptions;
  });

  await t.test('Reconstruction complète des projections sans écart, bornée au marché de l’appelant', async () => {
    // Gestionnaire limité au marché belge : il ne doit ni lire ni réécrire la projection américaine.
    const password = randomBytes(24).toString('hex');
    const member = await createMember(admin, [be.id], 's22-manager-be', password, ['ReadMeasurement', 'ManageMeasurement']);
    const manager = apiClient(session, { channel: be.token });
    await manager.login(member.email, password);
    const rebuild = (client, projection) =>
      client.query('mutation($p:String!){rebuildMeasurementProjection(projection:$p)}', { p: projection }).then((d) => d.rebuildMeasurementProjection);
    // xmin et ctid changent dès qu'une ligne est supprimée, réinsérée ou mise à jour.
    const physical = (table, channel, order) =>
      sql(`SELECT xmin::text AS xmin, ctid::text AS ctid, t.* FROM ${table} t WHERE channel_id=$1 ORDER BY ${order}`, [channel.id]);
    const payments = (channel) =>
      sql(
        `SELECT p.xmin::text AS xmin, p.ctid::text AS ctid, p.* FROM s22_payment_fact p
         JOIN s22_order_fact o ON o.shop_id=p.shop_id AND o.order_id=p.order_id WHERE o.channel_id=$1 ORDER BY p.payment_id`,
        [channel.id],
      );
    const count = (key) => calc.orders.filter((o) => o.market === key).length;
    const foreign = async () => ({
      orders: await physical('s22_order_fact', us, 'order_id'),
      payments: await payments(us),
      units: await physical('s22_funnel_unit', us, 'day, step, unit'),
      anomalies: await sql('SELECT * FROM s22_anomaly WHERE channel_id=$1 ORDER BY id', [us.id]),
    });
    const usBefore = await foreign();
    assert.equal(usBefore.orders.length, count('us'));
    assert.ok(usBefore.units.length > 0);
    const beBefore = await physical('s22_order_fact', be, 'order_id');

    const rebuilt = await rebuild(manager, 'sales');
    // Le volume retourné est celui du marché belge, pas celui de la boutique.
    assert.equal(rebuilt.rebuilt, count('be'));
    assert.ok(rebuilt.rebuilt < calc.orders.length);
    const beEvents = (await one(
      `SELECT count(*)::int AS n FROM s12_inbox WHERE consumer_id=$1 AND status IN ('applied','stale','conflict') AND document->'scope'->>'channelId'=$2`,
      [CONSUMER, be.id],
    )).n;
    assert.equal(rebuilt.replayed, beEvents);
    // Les faits belges ont bien été réécrits ; les lignes américaines sont physiquement intactes.
    const beAfter = await physical('s22_order_fact', be, 'order_id');
    assert.ok(beAfter.every((row, i) => row.xmin !== beBefore[i].xmin));
    assert.deepEqual(await foreign(), usBefore);
    assert.deepEqual(await facts(), snapshot.facts);
    assert.deepEqual((await read('measurementSales', be)).rows, snapshot.be.rows);
    assert.deepEqual((await read('measurementSales', us)).rows, snapshot.us.rows);

    // Projections abîmées à la main dans les deux marchés : la reconstruction belge ne répare que la belge.
    const units = await sql('SELECT * FROM s22_funnel_unit ORDER BY channel_id, day, step, unit');
    await sql("DELETE FROM s22_funnel_unit WHERE step='session'");
    await sql("INSERT INTO s22_funnel_unit SELECT shop_id, channel_id, market_id, day, 'cart_add', 'intrus' FROM s22_funnel_unit WHERE channel_id=$1 LIMIT 1", [be.id]);
    await sql('DELETE FROM s22_order_fact WHERE channel_id=$1', [us.id]);
    assert.notDeepEqual((await read('measurementFunnel', be)).steps, snapshot.funnel.steps);
    const damaged = await foreign();
    assert.equal(damaged.orders.length, 0);
    const beUnits = units.filter((row) => row.channel_id === be.id);
    assert.equal((await rebuild(manager, 'funnel')).rebuilt, beUnits.length);
    assert.equal((await rebuild(manager, 'sales')).rebuilt, count('be'));
    assert.deepEqual(await sql('SELECT * FROM s22_funnel_unit WHERE channel_id=$1 ORDER BY day, step, unit', [be.id]), beUnits);
    assert.deepEqual((await read('measurementFunnel', be)).steps, snapshot.funnel.steps);
    assert.deepEqual(await foreign(), damaged, 'la reconstruction belge ne restaure rien du marché américain');
    // Le gestionnaire belge n'a aucun accès au marché américain, reconstruction comprise.
    const elsewhere = apiClient(session, { channel: us.token });
    await assert.rejects(async () => {
      await elsewhere.login(member.email, password);
      await rebuild(elsewhere, 'sales');
    });
    assert.deepEqual(await foreign(), damaged);

    // Le marché américain se reconstruit depuis son propre canal, sans toucher au belge.
    const beFacts = await physical('s22_order_fact', be, 'order_id');
    assert.equal((await rebuild(us.client, 'sales')).rebuilt, count('us'));
    await rebuild(us.client, 'funnel');
    assert.deepEqual(await physical('s22_order_fact', be, 'order_id'), beFacts);
    assert.deepEqual(await sql('SELECT * FROM s22_funnel_unit ORDER BY channel_id, day, step, unit'), units);
    assert.deepEqual(await facts(), snapshot.facts);
    assert.deepEqual((await read('measurementSales', us)).rows, snapshot.us.rows);
    await assert.rejects(() => rebuild(manager, 'orders'), /UNKNOWN_PROJECTION/);
    // Deux reconstructions de suite donnent le même résultat.
    await rebuild(manager, 'sales');
    assert.deepEqual(await facts(), snapshot.facts);
    proof.observed.rebuildScope = { be: count('be'), us: count('us'), shop: calc.orders.length };
  });

  await t.test('Redémarrage de PostgreSQL, de l’API et de la remise : mêmes chiffres, rejeu sans effet', async () => {
    await proc.stop(worker);
    await proc.stop(api);
    await disconnect();
    await postgres.stop();
    postgres = await startPostgres(session);
    api = await proc.ready();
    await connect();
    worker = await proc.ready(['--worker']);
    assert.deepEqual(await facts(), snapshot.facts);
    assert.deepEqual((await read('measurementSales', be)).rows, snapshot.be.rows);
    assert.deepEqual((await read('measurementSales', us)).rows, snapshot.us.rows);
    // Rejeu complet du journal après redémarrage : toutes les sorties redeviennent à remettre.
    const replayed = (await sql("UPDATE s12_outbox SET delivered_at=NULL WHERE document->>'type' LIKE 'commerce.%' RETURNING id")).length;
    const before = await receptions();
    await drained();
    const statuses = await since(before);
    assert.equal(statuses.length, replayed);
    assert.ok(!statuses.includes('applied'), `rejeu sans nouvel effet : ${statuses}`);
    assert.deepEqual(await facts(), snapshot.facts);
    assert.deepEqual(pick(total(await read('measurementSales', be), 'EUR')), calc.expected.final.projection.be);
    assert.deepEqual(pick(total(await read('measurementSales', us), 'USD')), calc.expected.final.projection.us);
    proof.observed.replayedAfterRestart = { events: replayed, statuses: [...new Set(statuses)].sort() };
  });

  await t.test('État de collecte final : anomalies conservées et migrations appliquées', async () => {
    const state = await collection(be);
    assert.deepEqual(state.registeredSources.map((s) => s.fixture), [true, true]);
    assert.equal(state.pendingDeliveries, 0);
    const kinds = [...new Set([...state.anomalies, ...(await collection(us)).anomalies].map((a) => a.kind))].sort();
    assert.deepEqual(kinds, ['authority_mismatch', 'event_conflict', 'event_needs_reconciliation', 'event_quarantined', 'nav_capped', 'nav_conflict', 'provenance_refused']);
    assert.deepEqual((await sql('SELECT name FROM migrations ORDER BY id')).map((r) => r.name), ['InitialSchema1792513149156', 'Operations1792513200000', 'MeasurementS221795979173000']);
    proof.observed.anomalyKinds = kinds;
    // Acquittement : réservé au gestionnaire, limité au marché, et l'incohérence disparaît une fois tout acquitté.
    const [first] = (await collection(us)).anomalies;
    await assert.rejects(() => reader.query('mutation($id:String!){acknowledgeMeasurementAnomaly(id:$id)}', { id: first.id }));
    await assert.rejects(() => be.client.query('mutation($id:String!){acknowledgeMeasurementAnomaly(id:$id)}', { id: first.id }), /ANOMALY_NOT_FOUND/);
    assert.equal((await read('measurementSales', us)).collection.state, 'inconsistent');
    for (const anomaly of (await collection(us)).anomalies)
      await us.client.query('mutation($id:String!){acknowledgeMeasurementAnomaly(id:$id)}', { id: anomaly.id });
    assert.deepEqual((await collection(us)).anomalies, []);
    assert.deepEqual((await read('measurementSales', us)).collection.conditions, ['incomplete']);
    assert.deepEqual(pick(total(await read('measurementSales', us), 'USD')), calc.expected.final.projection.us);
    proof.calculationSet = 'docs/livraisons/S22/jeu-de-calcul.json';
    proof.fixtures = 'Événements émis par le test (source s20-fixture) ; commandes et paiements Vendure réels avec dummyPaymentHandler.';
    const text = JSON.stringify(proof, null, 2);
    for (const secret of [session.adminPassword, session.databasePassword, session.cookieSecret]) assert.ok(!text.includes(secret));
    await mkdir(path.join(root, 'docs/livraisons/S22/preuves'), { recursive: true });
    await writeFile(path.join(root, 'docs/livraisons/S22/preuves/chiffres.json'), text + '\n');
  });
});
