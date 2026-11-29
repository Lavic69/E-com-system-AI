// Recette S20 : panier, devis et réservation de stock (S20a) contre l'API Vendure et PostgreSQL réels,
// puis paiement, idempotence et confirmation (S20b, payment.test.mjs, chargé en fin de fichier).
// node --test infra/tests/s20/checkout.test.mjs   (après npm run build --workspace @ecom/commerce)
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { startPostgres } from '../../dev/postgres.mjs';
import { buyer, client, createSession, createVariant, root, seed, sql, startApi, startServer, stockOf, stopApi } from './harness.mjs';

const LONG_TTL = { S20_RESERVATION_TTL_MS: '600000', S20_SWEEP_MS: '0' };
const refused = code => error => { assert.ok(error.codes?.includes(code), `attendu ${code}, reçu ${error.message}`); return true; };
const nativeRefusal = (errorCode, transitionError) => error => {
  assert.equal(error.errorCode, errorCode, error.message);
  if (transitionError) assert.equal(error.detail.transitionError, transitionError);
  return true;
};
const reservationsOf = (session, orderId) => sql(session, 'SELECT id, state, resolution, "expiresAt", "resolvedAt" FROM checkout_reservation WHERE "orderId" = $1 ORDER BY id', [String(orderId)]);

test('S20a : devis, réservation durable et expiration', { timeout: 600_000 }, async t => {
  await mkdir(path.join(root, '.data'), { recursive: true });
  const session = await createSession(await mkdtemp(path.join(root, '.data/s20-tests-')));
  const evidence = { startedAt: new Date().toISOString(), vendure: '3.8.0', observations: {} };
  let database, api, fixtures, be, us;
  const restart = async (env = LONG_TTL, signal = 'SIGTERM') => { await stopApi(api, signal); api = await startApi(session, env); };
  t.after(async () => { await stopApi(api); await database?.stop(); });

  await t.test('Migrations G1 puis candidate S20 sur PostgreSQL vide, sans écart de schéma', async () => {
    database = await startPostgres(session);
    const { child, result } = startServer(session, { args: ['--schema-check'], waitFor: 'pendingSchemaQueries' });
    assert.deepEqual(await result, []);
    await stopApi(child);
    const names = (await sql(session, 'SELECT name FROM migrations ORDER BY id')).map(row => row.name);
    assert.equal(names.length, 7);
    assert.deepEqual(names.slice(-2).map(name => name.replace(/\d{13}$/, '')), ['CheckoutS20', 'CheckoutPaymentS20']);
    api = await startApi(session, LONG_TTL);
  });

  await t.test('Deux marchés : BE/fr/EUR taxes incluses à 21 %, US/en/USD hors taxes à 7 %', async () => {
    fixtures = await seed(session);
    ({ be, us } = fixtures.markets);
  });

  await t.test('Devis BE identique au calcul manuel : 2 × 24,20 + 6,05 = 54,45 EUR dont 9,45 de TVA', async () => {
    const variant = await createVariant(session, be, { stock: 10, price: 2420 });
    const a = buyer(session, be);
    await a.prepare(variant.id, 2);
    const quote = await a.quote();
    assert.deepEqual(
      { ...quote, orderId: 0, orderCode: 0, fingerprint: 0, lines: quote.lines.map(line => ({ ...line, orderLineId: 0 })) },
      { orderId: 0, orderCode: 0, fingerprint: 0, orderState: 'AddingItems', marketId: `vendure-channel:${be.channelId}`, channelId: be.channelId,
        languageCode: 'fr', currencyCode: 'EUR', shippingCountryCode: 'BE', netMinor: 4500, taxMinor: 945, totalMinor: 5445, scale: 2,
        lines: [{ orderLineId: 0, productVariantId: variant.id, sku: variant.sku, quantity: 2, unitNetMinor: 2000, unitTotalMinor: 2420,
          netMinor: 4000, taxMinor: 840, totalMinor: 4840, taxRate: 21 }],
        shipping: [{ shippingMethodId: be.shippingMethodId, netMinor: 500, taxMinor: 105, totalMinor: 605 }] });
    const order = await a.order();
    assert.equal(order.totalWithTax, 5445);
    assert.deepEqual([order.shippingAddress.countryCode, order.billingAddress.countryCode, order.shippingLines[0].shippingMethod.id], ['BE', 'BE', be.shippingMethodId]);
    assert.match(quote.fingerprint, /^sha256:[0-9a-f]{64}$/);
    assert.equal((await a.quote()).fingerprint, quote.fingerprint, 'même panier, même empreinte');
    evidence.observations.quoteBE = quote;

    // Quantité, adresse : nouveau devis, nouvelle empreinte ; l'ancienne ne réserve plus rien.
    await a.adjust(quote.lines[0].orderLineId, 3);
    const changed = await a.quote();
    assert.deepEqual([changed.netMinor, changed.taxMinor, changed.totalMinor], [6500, 1365, 7865]);
    assert.notEqual(changed.fingerprint, quote.fingerprint);
    await a.shippingAddress({ ...be.address, streetLine1: 'Avenue Louise 1' });
    const moved = await a.quote();
    assert.equal(moved.totalMinor, 7865);
    assert.notEqual(moved.fingerprint, changed.fingerprint);
    await assert.rejects(a.reserve(quote.fingerprint), refused('CHECKOUT_QUOTE_CHANGED'));
    assert.equal((await stockOf(session, variant.id)).allocated, 0);
    assert.equal((await a.order()).state, 'AddingItems');
  });

  await t.test('Devis US identique au calcul manuel : 3 × 15,00 + 7,00 = 52,00 USD hors taxes, 55,64 avec 7 %', async () => {
    const variant = await createVariant(session, us, { stock: 10, price: 1500 });
    const a = buyer(session, us);
    await a.prepare(variant.id, 3);
    const quote = await a.quote();
    assert.deepEqual([quote.currencyCode, quote.languageCode, quote.shippingCountryCode, quote.marketId], ['USD', 'en', 'US', `vendure-channel:${us.channelId}`]);
    assert.deepEqual([quote.netMinor, quote.taxMinor, quote.totalMinor], [5200, 364, 5564]);
    assert.deepEqual(quote.lines.map(({ quantity, unitNetMinor, unitTotalMinor, netMinor, taxMinor, totalMinor, taxRate }) => ({ quantity, unitNetMinor, unitTotalMinor, netMinor, taxMinor, totalMinor, taxRate })),
      [{ quantity: 3, unitNetMinor: 1500, unitTotalMinor: 1605, netMinor: 4500, taxMinor: 315, totalMinor: 4815, taxRate: 7 }]);
    assert.deepEqual(quote.shipping, [{ shippingMethodId: us.shippingMethodId, netMinor: 700, taxMinor: 49, totalMinor: 749 }]);
    assert.equal((await a.order()).totalWithTax, 5564);
    evidence.observations.quoteUS = quote;
    const reservation = await a.reserve(quote.fingerprint);
    assert.deepEqual([reservation.state, reservation.totalMinor, reservation.currencyCode], ['held', 5564, 'USD']);
    assert.deepEqual(await stockOf(session, variant.id), { onHand: 10, allocated: 3, available: 7, allocations: 1, releases: 0, reservations: 1, reserved: 3 });
  });

  await t.test('Contexte marché/devise incohérent refusé, sans réservation', async () => {
    const variant = await createVariant(session, be, { stock: 5, price: 2420 });
    const a = buyer(session, be);
    await a.add(variant.id, 1); await a.customer(); await a.shippingAddress();
    await assert.rejects(a.quote(), refused('CHECKOUT_INCOMPLETE'));
    await a.shippingMethod();
    await assert.rejects(a.quote({ ...a.context, currencyCode: 'USD' }), refused('CHECKOUT_CURRENCY_MISMATCH'));
    await assert.rejects(a.quote({ ...a.context, languageCode: 'en' }), refused('CHECKOUT_LANGUAGE_MISMATCH'));
    await assert.rejects(a.quote({ ...a.context, countryCode: 'US' }), refused('CHECKOUT_MARKET_MISMATCH'));
    const { fingerprint } = await a.quote();
    await assert.rejects(a.reserve(fingerprint, { ...a.context, currencyCode: 'USD' }), refused('CHECKOUT_CURRENCY_MISMATCH'));
    // Le paramètre natif de devise est refusé par le moteur pour une devise hors du canal.
    await assert.rejects(buyer(session, be, { currency: 'USD' }).add(variant.id, 1));
    // Adresse américaine sur le marché belge : refus par notre API et par la transition native.
    await a.shippingAddress(us.address);
    await assert.rejects(a.quote(), refused('CHECKOUT_MARKET_MISMATCH'));
    await assert.rejects(a.quote({ ...a.context, countryCode: 'US' }), refused('CHECKOUT_MARKET_MISMATCH'));
    await assert.rejects(a.transition('ArrangingPayment'), nativeRefusal('ORDER_STATE_TRANSITION_ERROR', 'CHECKOUT_MARKET_MISMATCH'));
    assert.deepEqual(await stockOf(session, variant.id), { onHand: 5, allocated: 0, available: 5, allocations: 0, releases: 0, reservations: 0, reserved: 0 });
    assert.equal((await a.order()).state, 'AddingItems');
    await assert.rejects(buyer(session, be).quote(), refused('CHECKOUT_NO_ACTIVE_ORDER'));
  });

  await t.test('Réservation : allocation native, appel répété sans doublon, panier figé, devis périmé bloquant le paiement', async () => {
    const variant = await createVariant(session, be, { stock: 5, price: 2420 });
    const a = buyer(session, be);
    const order = await a.prepare(variant.id, 2);
    const quote = await a.quote();
    const before = Date.now();
    const reservation = await a.reserve(quote.fingerprint);
    assert.equal(reservation.state, 'held');
    assert.equal(reservation.fingerprint, quote.fingerprint);
    assert.ok(Math.abs(new Date(reservation.expiresAt) - before - 600_000) < 30_000, 'échéance serveur = création + durée configurée');
    assert.deepEqual(reservation.lines.map(line => [line.productVariantId, line.quantity, line.allocations.map(item => [item.stockLocationId, item.quantity])]),
      [[variant.id, 2, [[be.locationId, 2]]]]);
    assert.equal((await a.reserve(quote.fingerprint)).id, reservation.id, 'même empreinte : même retenue');
    assert.deepEqual(await stockOf(session, variant.id), { onHand: 5, allocated: 2, available: 3, allocations: 1, releases: 0, reservations: 1, reserved: 2 });
    assert.deepEqual(await a.reservation(), { id: reservation.id, state: 'held', fingerprint: quote.fingerprint, quoteCurrent: true, expiresAt: reservation.expiresAt });
    assert.equal(await buyer(session, be).reservation(), null, 'un autre acheteur ne lit pas cette retenue');
    await assert.rejects(a.transition('ArrangingPayment'), nativeRefusal('ORDER_STATE_TRANSITION_ERROR'));
    await assert.rejects(a.adjust(order.lines[0].id, 5), nativeRefusal('ORDER_MODIFICATION_ERROR'));
    await assert.rejects(a.remove(order.lines[0].id), nativeRefusal('ORDER_MODIFICATION_ERROR'));
    await assert.rejects(buyer(session, be).add(variant.id, 4), nativeRefusal('INSUFFICIENT_STOCK_ERROR'));
    // L'adresse reste modifiable nativement en cours de paiement : le devis confirmé ne vaut plus.
    await a.shippingAddress({ ...be.address, city: 'Liège' });
    assert.equal((await a.reservation()).quoteCurrent, false);
    const payments = () => sql(session, 'SELECT state, amount FROM payment WHERE "orderId" = $1', [order.id]);
    await assert.rejects(a.pay(), nativeRefusal('INELIGIBLE_PAYMENT_METHOD_ERROR'));
    assert.deepEqual(await payments(), [], 'contrôle préalable : le prestataire n\'est pas appelé');
    // Moyen de paiement sans contrôle préalable : la garde de transition retient encore la commande.
    const stale = await a.pay('unchecked-payment').then(value => ({ state: value.state }), error => ({ error: error.message }));
    assert.equal((await a.order()).state, 'ArrangingPayment', 'aucune commande payée sur un devis périmé');
    evidence.observations.paymentOnStaleQuoteWithoutChecker = { result: stale, payments: await payments() };
    assert.equal((await stockOf(session, variant.id)).allocated, 2);
    await a.transition('AddingItems');
    assert.deepEqual(await stockOf(session, variant.id), { onHand: 5, allocated: 0, available: 5, allocations: 0, releases: 0, reservations: 0, reserved: 0 });
  });

  let winner, loser, lastUnit;
  await t.test('SC01, une unité : deux acheteurs concurrents, une seule réservation (API checkout, transition native, mixte)', async () => {
    const paths = [['checkout', 'checkout'], ['native', 'native'], ['checkout', 'native'], ['native', 'checkout'], ['checkout', 'checkout'], ['native', 'native']];
    const rounds = [];
    for (const [first, second] of paths) {
      const variant = await createVariant(session, be, { stock: 1, price: 2420 });
      const buyers = [buyer(session, be), buyer(session, be)];
      const fingerprints = [];
      for (const item of buyers) { await item.prepare(variant.id, 1); fingerprints.push((await item.quote()).fingerprint); }
      const attempt = (item, index, mode) => mode === 'checkout' ? item.reserve(fingerprints[index]) : item.transition('ArrangingPayment');
      const results = await Promise.allSettled([attempt(buyers[0], 0, first), attempt(buyers[1], 1, second)]);
      const won = results.map((result, index) => result.status === 'fulfilled' ? index : -1).filter(index => index >= 0);
      assert.equal(won.length, 1, `une seule réservation attendue (${first}/${second})`);
      const lost = 1 - won[0];
      const reason = results[lost].reason;
      if ([first, second][lost] === 'checkout') refused('CHECKOUT_STOCK_UNAVAILABLE')(reason);
      else assert.equal(reason.errorCode, 'ORDER_STATE_TRANSITION_ERROR');
      const stock = await stockOf(session, variant.id);
      assert.deepEqual(stock, { onHand: 1, allocated: 1, available: 0, allocations: 1, releases: 0, reservations: 1, reserved: 1 });
      const orders = [await buyers[0].order(), await buyers[1].order()];
      assert.equal(orders[won[0]].state, 'ArrangingPayment');
      assert.equal(orders[lost].state, 'AddingItems', 'refus de disponibilité avant tout paiement');
      assert.equal((await reservationsOf(session, orders[lost].id)).length, 0);
      rounds.push({ paths: [first, second], winner: won[0], refusal: reason.message.slice(0, 80), stock });
      winner = buyers[won[0]]; loser = buyers[lost]; lastUnit = variant;
    }
    evidence.observations.sc01OneUnit = rounds;
  });

  await t.test('SC01 : retenue relue après redémarrage, paiement gagnant sans seconde allocation, perdant jamais payé', async () => {
    await restart();
    const held = { onHand: 1, allocated: 1, available: 0, allocations: 1, releases: 0, reservations: 1, reserved: 1 };
    assert.deepEqual(await stockOf(session, lastUnit.id), held);
    assert.equal((await winner.reservation()).state, 'held');
    await assert.rejects(loser.quoteAndReserve(), refused('CHECKOUT_STOCK_UNAVAILABLE'));
    await assert.rejects(loser.pay(), nativeRefusal('ORDER_PAYMENT_STATE_ERROR'));
    const paid = await winner.pay();
    assert.equal(paid.state, 'PaymentSettled');
    assert.deepEqual(await stockOf(session, lastUnit.id), held, 'allocation unique conservée jusqu\'à la préparation');
    assert.deepEqual((await reservationsOf(session, paid.id)).map(row => [row.state, row.resolution]), [['confirmed', 'payment']]);
    assert.equal((await sql(session, 'SELECT COUNT(*)::int AS count FROM payment WHERE state = $1 AND "orderId" = $2', ['Settled', paid.id]))[0].count, 1);
    await assert.rejects(loser.quoteAndReserve(), refused('CHECKOUT_STOCK_UNAVAILABLE'));
    evidence.observations.sc01AfterPayment = await stockOf(session, lastUnit.id);
  });

  await t.test('SC01, deux unités : deux réservations et deux paiements, sans refus artificiel', async () => {
    for (const mode of ['checkout', 'native']) {
      const variant = await createVariant(session, be, { stock: 2, price: 2420 });
      const buyers = [buyer(session, be), buyer(session, be)];
      const fingerprints = [];
      for (const item of buyers) { await item.prepare(variant.id, 1); fingerprints.push((await item.quote()).fingerprint); }
      await Promise.all(buyers.map((item, index) => mode === 'checkout' ? item.reserve(fingerprints[index]) : item.transition('ArrangingPayment')));
      assert.deepEqual(await stockOf(session, variant.id), { onHand: 2, allocated: 2, available: 0, allocations: 2, releases: 0, reservations: 2, reserved: 2 });
      const third = buyer(session, be);
      await assert.rejects(third.add(variant.id, 1), nativeRefusal('INSUFFICIENT_STOCK_ERROR'));
      assert.deepEqual((await Promise.all(buyers.map(item => item.pay()))).map(order => order.state), ['PaymentSettled', 'PaymentSettled']);
      const stock = await stockOf(session, variant.id);
      assert.deepEqual(stock, { onHand: 2, allocated: 2, available: 0, allocations: 2, releases: 0, reservations: 2, reserved: 2 });
      evidence.observations[`sc01TwoUnits_${mode}`] = stock;
    }
  });

  await t.test('Retour au panier, changement de quantité, suppression de ligne et annulations : une libération exacte', async () => {
    const admin = await client(session, { channel: be.token }).login();
    const variant = await createVariant(session, be, { stock: 3, price: 2420 });
    const free = { onHand: 3, allocated: 0, available: 3, allocations: 0, releases: 0, reservations: 0, reserved: 0 };
    const a = buyer(session, be);
    const order = await a.prepare(variant.id, 1);
    await a.quoteAndReserve();
    assert.equal((await stockOf(session, variant.id)).allocated, 1);
    await a.transition('AddingItems');
    assert.deepEqual(await stockOf(session, variant.id), free);
    await a.adjust(order.lines[0].id, 2);
    await a.quoteAndReserve();
    assert.deepEqual(await stockOf(session, variant.id), { onHand: 3, allocated: 2, available: 1, allocations: 1, releases: 0, reservations: 1, reserved: 2 });
    await a.transition('AddingItems');
    assert.equal((await a.remove(order.lines[0].id)).lines.length, 0, 'ligne supprimable après libération');
    assert.deepEqual(await stockOf(session, variant.id), free);
    assert.deepEqual((await reservationsOf(session, order.id)).map(row => [row.state, row.resolution]), [['released', 'returned_to_cart'], ['released', 'returned_to_cart']]);

    // Annulation par l'administration depuis ArrangingPayment : transition directe, puis cancelOrder.
    for (const cancel of [
      id => admin.query('mutation($id:ID!){transitionOrderToState(id:$id,state:"Cancelled"){... on Order{state} ... on OrderStateTransitionError{transitionError}}}', { id }),
      id => admin.query('mutation($id:ID!){cancelOrder(input:{orderId:$id}){... on Order{state} ... on ErrorResult{errorCode message}}}', { id }),
    ]) {
      const b = buyer(session, be);
      const cancelled = await b.prepare(variant.id, 3);
      await b.quoteAndReserve();
      assert.equal((await stockOf(session, variant.id)).allocated, 3);
      assert.equal(Object.values(await cancel(cancelled.id))[0].state, 'Cancelled');
      assert.deepEqual(await stockOf(session, variant.id), free);
      assert.deepEqual((await reservationsOf(session, cancelled.id)).map(row => [row.state, row.resolution]), [['released', 'cancelled']]);
    }
    const listed = (await admin.query('query($id:ID!){checkoutReservations(orderId:$id){state resolution resolvedAt lines{quantity allocations{quantity}}}}', { id: order.id })).checkoutReservations;
    assert.deepEqual(listed.map(item => [item.state, item.lines[0].quantity, item.lines[0].allocations[0].quantity]), [['released', 2, 2], ['released', 1, 1]]);
    await assert.rejects(client(session, { channel: be.token }).query('{checkoutReservations{id}}'), refused('FORBIDDEN'));
  });

  await t.test('Commande brouillon de l\'administration : même réservation, concurrent refusé', async () => {
    const admin = await client(session, { channel: be.token }).login();
    const variant = await createVariant(session, be, { stock: 1, price: 2420 });
    const competitor = buyer(session, be);
    await competitor.prepare(variant.id, 1);
    const { createDraftOrder: draft } = await admin.query('mutation{createDraftOrder{id}}');
    const id = draft.id;
    await admin.query('mutation($id:ID!,$v:ID!){addItemToDraftOrder(orderId:$id,input:{productVariantId:$v,quantity:1}){... on Order{id} ... on ErrorResult{errorCode}}}', { id, v: variant.id });
    await admin.query('mutation($id:ID!){setCustomerForDraftOrder(orderId:$id,input:{firstName:"Brouillon",lastName:"S20",emailAddress:"s20-draft@local.test"}){... on Order{id} ... on ErrorResult{errorCode}}}', { id });
    await admin.query('mutation($id:ID!,$a:CreateAddressInput!){setDraftOrderShippingAddress(orderId:$id,input:$a){id}}', { id, a: be.address });
    await admin.query('mutation($id:ID!,$m:ID!){setDraftOrderShippingMethod(orderId:$id,shippingMethodId:$m){... on Order{id} ... on ErrorResult{errorCode}}}', { id, m: be.shippingMethodId });
    const { transitionOrderToState: moved } = await admin.query('mutation($id:ID!){transitionOrderToState(id:$id,state:"ArrangingPayment"){... on Order{state} ... on OrderStateTransitionError{transitionError}}}', { id });
    assert.equal(moved.state, 'ArrangingPayment', moved.transitionError);
    assert.deepEqual(await stockOf(session, variant.id), { onHand: 1, allocated: 1, available: 0, allocations: 1, releases: 0, reservations: 1, reserved: 1 });
    await assert.rejects(competitor.quoteAndReserve(), refused('CHECKOUT_STOCK_UNAVAILABLE'));
  });

  await t.test('Ajustement de stock simultané à l\'achat : jamais deux retenues, allocation = retenue', async () => {
    const admin = await client(session, { channel: be.token }).login();
    const outcomes = [];
    for (let round = 0; round < 4; round++) {
      const variant = await createVariant(session, be, { stock: 1, price: 2420 });
      const buyers = [buyer(session, be), buyer(session, be)];
      const fingerprints = [];
      for (const item of buyers) { await item.prepare(variant.id, 1); fingerprints.push((await item.quote()).fingerprint); }
      const results = await Promise.allSettled([
        admin.query('mutation($input:[UpdateProductVariantInput!]!){updateProductVariants(input:$input){id}}', {
          input: [{ id: variant.id, stockLevels: [{ stockLocationId: be.locationId, stockOnHand: 0 }] }] }),
        ...buyers.map((item, index) => item.reserve(fingerprints[index])),
      ]);
      assert.equal(results[0].status, 'fulfilled');
      const stock = await stockOf(session, variant.id);
      assert.equal(stock.onHand, 0);
      assert.ok(stock.reservations <= 1);
      assert.equal(stock.allocated, stock.reserved);
      assert.equal(stock.allocations, stock.reservations);
      // Retrait du marchand passé avant l'achat : plus rien à réserver.
      if (!stock.reservations) await assert.rejects(buyers[0].quoteAndReserve(), refused('CHECKOUT_STOCK_UNAVAILABLE'));
      outcomes.push(stock);
    }
    evidence.observations.stockAdjustmentRace = outcomes;
    // Ordre inverse, déterministe : le marchand retire l'unité déjà retenue. La retenue subsiste,
    // le disponible devient négatif et plus rien n'est réservable ; le retour au panier libère.
    const variant = await createVariant(session, be, { stock: 1, price: 2420 });
    const [a, b] = [buyer(session, be), buyer(session, be)];
    await a.prepare(variant.id, 1); await b.prepare(variant.id, 1);
    await a.quoteAndReserve();
    await admin.query('mutation($input:[UpdateProductVariantInput!]!){updateProductVariants(input:$input){id}}', {
      input: [{ id: variant.id, stockLevels: [{ stockLocationId: be.locationId, stockOnHand: 0 }] }] });
    assert.deepEqual(await stockOf(session, variant.id), { onHand: 0, allocated: 1, available: -1, allocations: 1, releases: 0, reservations: 1, reserved: 1 });
    await assert.rejects(b.quoteAndReserve(), refused('CHECKOUT_STOCK_UNAVAILABLE'));
    await a.transition('AddingItems');
    assert.deepEqual(await stockOf(session, variant.id), { onHand: 0, allocated: 0, available: 0, allocations: 0, releases: 0, reservations: 0, reserved: 0 });
    await assert.rejects(a.quoteAndReserve(), refused('CHECKOUT_STOCK_UNAVAILABLE'));
  });

  await t.test('API tuée pendant deux réservations concurrentes : allocation et retenue validées ensemble ou pas du tout', async () => {
    const outcomes = [];
    for (const pause of [5, 40, 120]) {
      const variant = await createVariant(session, be, { stock: 1, price: 2420 });
      const buyers = [buyer(session, be), buyer(session, be)];
      const fingerprints = [];
      for (const item of buyers) { await item.prepare(variant.id, 1); fingerprints.push((await item.quote()).fingerprint); }
      const pending = Promise.allSettled(buyers.map((item, index) => item.reserve(fingerprints[index])));
      await delay(pause);
      await stopApi(api, 'SIGKILL');
      await pending;
      api = await startApi(session, LONG_TTL);
      const stock = await stockOf(session, variant.id);
      assert.ok(stock.reservations <= 1);
      assert.deepEqual([stock.allocated, stock.allocations], [stock.reserved, stock.reservations]);
      const states = (await Promise.all(buyers.map(item => item.order()))).map(order => order.state);
      assert.equal(states.filter(state => state === 'ArrangingPayment').length, stock.reservations);
      outcomes.push({ pause, states, stock });
    }
    evidence.observations.crashDuringReservation = outcomes;
  });

  await t.test('Expiration : retenue libérée une seule fois, commande ramenée au panier, unité revendable', async () => {
    await restart({ S20_RESERVATION_TTL_MS: '3000', S20_SWEEP_MS: '0' });
    const admin = await client(session, { channel: be.token }).login();
    const sweep = async () => (await admin.query('mutation{expireCheckoutReservations}')).expireCheckoutReservations;
    const variant = await createVariant(session, be, { stock: 1, price: 2420 });
    const paidVariant = await createVariant(session, be, { stock: 1, price: 2420 });
    const [a, b, c] = [buyer(session, be), buyer(session, be), buyer(session, be)];
    await a.prepare(variant.id, 1); await b.prepare(variant.id, 1); await c.prepare(paidVariant.id, 1);
    const reservation = await a.quoteAndReserve();
    await c.quoteAndReserve();
    assert.equal((await c.pay()).state, 'PaymentSettled');
    assert.equal(await sweep(), 0, 'rien à libérer avant l\'échéance');
    await assert.rejects(b.quoteAndReserve(), refused('CHECKOUT_STOCK_UNAVAILABLE'));
    await delay(Math.max(0, new Date(reservation.expiresAt) - Date.now()) + 300);
    assert.equal((await stockOf(session, variant.id)).allocated, 1, 'l\'échéance seule ne libère rien sans traitement');
    await assert.rejects(a.pay(), nativeRefusal('INELIGIBLE_PAYMENT_METHOD_ERROR'));
    // Deux traitements d'expiration et le retour volontaire de l'acheteur en même temps.
    const results = await Promise.allSettled([sweep(), sweep(), a.transition('AddingItems')]);
    assert.ok(results[0].status === 'fulfilled' && results[1].status === 'fulfilled');
    assert.deepEqual(await stockOf(session, variant.id), { onHand: 1, allocated: 0, available: 1, allocations: 0, releases: 0, reservations: 0, reserved: 0 });
    const rows = await reservationsOf(session, reservation.orderId);
    assert.deepEqual(rows.map(row => [row.state, row.resolution]), [['expired', 'expired']]);
    assert.ok(rows[0].resolvedAt >= rows[0].expiresAt);
    assert.equal((await a.order()).state, 'AddingItems');
    assert.equal(await a.reservation(), null);
    await assert.rejects(a.pay(), nativeRefusal('ORDER_PAYMENT_STATE_ERROR'));
    assert.equal(await sweep(), 0, 'aucune seconde libération');
    assert.equal((await b.quoteAndReserve()).state, 'held', 'l\'unité libérée est de nouveau réservable');
    // Sans aucune action de l'acheteur : le traitement d'expiration libère seul.
    const alone = await createVariant(session, be, { stock: 1, price: 2420 });
    const d = buyer(session, be);
    await d.prepare(alone.id, 1);
    const left = await d.quoteAndReserve();
    await delay(Math.max(0, new Date(left.expiresAt) - Date.now()) + 300);
    assert.equal(await sweep(), 2, 'la retenue abandonnée et celle, échue elle aussi, du second acheteur');
    assert.deepEqual(await stockOf(session, alone.id), { onHand: 1, allocated: 0, available: 1, allocations: 0, releases: 0, reservations: 0, reserved: 0 });
    assert.equal((await d.order()).state, 'AddingItems');
    // Une commande payée garde son allocation après l'échéance de sa retenue.
    assert.deepEqual(await stockOf(session, paidVariant.id), { onHand: 1, allocated: 1, available: 0, allocations: 1, releases: 0, reservations: 1, reserved: 1 });
    evidence.observations.expiration = { reservation: rows[0], concurrent: results.map(result => result.status === 'fulfilled' ? result.value?.state ?? result.value : result.reason.message) };
  });

  await t.test('Expiration pendant un arrêt brutal : libération automatique au redémarrage, sans appel explicite', async () => {
    const env = { S20_RESERVATION_TTL_MS: '2500', S20_SWEEP_MS: '300' };
    await restart(env);
    const variant = await createVariant(session, be, { stock: 1, price: 2420 });
    const a = buyer(session, be);
    await a.prepare(variant.id, 1);
    const reservation = await a.quoteAndReserve();
    await stopApi(api, 'SIGKILL');
    assert.equal((await stockOf(session, variant.id)).allocated, 1, 'retenue conservée API arrêtée');
    await delay(Math.max(0, new Date(reservation.expiresAt) - Date.now()) + 200);
    assert.deepEqual((await reservationsOf(session, reservation.orderId)).map(row => row.state), ['held']);
    api = await startApi(session, env);
    let stock;
    for (let attempt = 0; attempt < 40; attempt++) {
      stock = await stockOf(session, variant.id);
      if (!stock.allocated) break;
      await delay(250);
    }
    assert.deepEqual(stock, { onHand: 1, allocated: 0, available: 1, allocations: 0, releases: 0, reservations: 0, reserved: 0 });
    assert.deepEqual((await reservationsOf(session, reservation.orderId)).map(row => [row.state, row.resolution]), [['expired', 'expired']]);
    assert.equal((await a.order()).state, 'AddingItems');
  });

  await t.test('Bilan : chaque niveau de stock égale la somme des retenues tenues ou confirmées', async () => {
    const levels = await sql(session, 'SELECT "productVariantId"::text AS variant, SUM("stockAllocated")::int AS allocated FROM stock_level GROUP BY 1');
    const held = await sql(session, `SELECT l->>'productVariantId' AS variant, SUM((l->>'quantity')::int)::int AS quantity FROM checkout_reservation r, json_array_elements(r.lines::json) l WHERE r.state IN ('held','confirmed') GROUP BY 1`);
    const expected = Object.fromEntries(held.map(row => [row.variant, row.quantity]));
    for (const level of levels) assert.equal(level.allocated, expected[level.variant] ?? 0, `variante ${level.variant}`);
    const states = await sql(session, 'SELECT state, COUNT(*)::int AS count FROM checkout_reservation GROUP BY 1 ORDER BY 1');
    evidence.observations.finalReservationStates = states;
    evidence.finishedAt = new Date().toISOString();
    await writeFile(path.join(root, 'docs/livraisons/S20/preuves/observations.json'), JSON.stringify(evidence, null, 2) + '\n');
  });
});

// Seconde moitié du lot, dans le même passage : `npm run test:s20` couvre tout S20.
await import('./payment.test.mjs');
