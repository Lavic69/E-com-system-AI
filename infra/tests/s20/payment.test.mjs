// Recette S20b : paiement par simulateur, idempotence, webhooks et confirmation de commande,
// contre l'API Vendure et PostgreSQL réels, avec redémarrages et arrêts brutaux.
// node --test infra/tests/s20/payment.test.mjs   (après npm run build --workspace @ecom/commerce)
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { startPostgres } from '../../dev/postgres.mjs';
import { buyer, client, createSession, createVariant, root, seed, sql, startApi, startMail, startProvider, startServer, stopApi } from './harness.mjs';

const ACCOUNT = 's20-payment-account';
const refused = code => error => { assert.ok(error.codes?.includes(code), `attendu ${code}, reçu ${error.message}`); return true; };

test('S20b : paiement de test, idempotence et confirmation', { timeout: 900_000 }, async t => {
  await mkdir(path.join(root, '.data'), { recursive: true });
  const session = await createSession(await mkdtemp(path.join(root, '.data/s20-tests-')));
  const secret = randomBytes(32).toString('hex');
  const evidence = { startedAt: new Date().toISOString(), vendure: '3.8.0', provider: 'simulateur local (aucun fournisseur réel)', observations: {} };
  let database, api, provider, mail, be, us, admin;
  const env = (extra = {}) => ({ S20_RESERVATION_TTL_MS: '600000', S20_SWEEP_MS: '0', S20_PROVIDER: provider.origin, S20_WEBHOOK_SECRET: secret,
    S20_MAIL_RECEIVER: mail.origin, ...extra });
  const restart = async (extra, signal = 'SIGTERM') => { await stopApi(api, signal); api = await startApi(session, env(extra)); };
  t.after(async () => { await stopApi(api); await stopApi(provider?.child); await stopApi(mail?.child); await database?.stop(); });

  // ---- lectures directes en base : la preuve ne repose pas sur les réponses de l'API
  const attemptsOf = orderId => sql(session, 'SELECT id, state, incident, "idempotencyKey" AS key, "providerPaymentId", "vendurePaymentId", revision, "errorCode" FROM checkout_payment_attempt WHERE "orderId" = $1 ORDER BY id', [String(orderId)]);
  const reservationOf = async orderId => (await sql(session, 'SELECT state, resolution, "paymentAttemptId" FROM checkout_reservation WHERE "orderId" = $1 ORDER BY id DESC LIMIT 1', [String(orderId)]))[0];
  const orderState = async orderId => (await sql(session, 'SELECT state FROM "order" WHERE id = $1', [orderId]))[0].state;
  const paymentsOf = orderId => sql(session, 'SELECT id, state, amount, "transactionId" FROM payment WHERE "orderId" = $1 ORDER BY id', [orderId]);
  const mailsOf = orderCode => sql(session, `SELECT key, payload FROM s12_fixture_mail WHERE payload->>'orderCode' = $1`, [orderCode]);
  const notificationOf = async orderId => (await sql(session, 'SELECT state, attempts, "evidenceRef", "errorCode" FROM checkout_notification WHERE "orderId" = $1', [String(orderId)]))[0];
  const effectsOf = async key => (await sql(session, `SELECT COUNT(*) FILTER (WHERE effect)::int AS effects, COUNT(*) FILTER (WHERE kind='create')::int AS creates FROM s20_fixture_payment_call WHERE key = $1`, [key]))[0];
  const providerEvents = key => sql(session, 'SELECT id, sequence, state FROM s20_fixture_payment_event WHERE key = $1 ORDER BY sequence', [key]);
  const stockOf = async variantId => {
    const [level] = await sql(session, 'SELECT SUM("stockOnHand")::int AS "onHand", SUM("stockAllocated")::int AS allocated FROM stock_level WHERE "productVariantId" = $1', [variantId]);
    const [movements] = await sql(session, `SELECT COUNT(*) FILTER (WHERE discriminator='Allocation')::int AS allocations, COUNT(*) FILTER (WHERE discriminator='Release')::int AS releases FROM stock_movement WHERE "productVariantId" = $1`, [variantId]);
    return { ...level, available: level.onHand - level.allocated, ...movements };
  };
  const maintain = async () => (await admin.query('mutation{runCheckoutMaintenance{reconciled expired notified}}')).runCheckoutMaintenance;
  const until = async (label, check, timeoutMs = 20_000) => {
    const limit = Date.now() + timeoutMs;
    for (;;) { const value = await check(); if (value) return value; if (Date.now() > limit) assert.fail(`délai dépassé : ${label}`); await delay(150); }
  };
  /** Un seul message de confirmation, quel que soit le nombre de passages du traitement. */
  const oneMail = async (orderId, orderCode) => {
    await until(`confirmation ${orderCode}`, async () => { await maintain(); return (await notificationOf(orderId))?.state === 'sent'; });
    await maintain(); await maintain();
    const mails = await mailsOf(orderCode);
    assert.equal(mails.length, 1, `un seul message pour ${orderCode}`);
    return mails[0];
  };
  /** Commande payée une fois : un paiement moteur réglé, une retenue confirmée, un effet chez le prestataire. */
  const paidOnce = async (orderId, { attempts = 1 } = {}) => {
    assert.equal(await orderState(orderId), 'PaymentSettled');
    const payments = await paymentsOf(orderId);
    assert.deepEqual(payments.map(item => item.state), ['Settled'], 'un seul paiement moteur');
    const all = await attemptsOf(orderId);
    assert.equal(all.length, attempts);
    const settled = all.filter(item => item.state === 'settled');
    assert.equal(settled.length, 1);
    assert.equal(settled[0].vendurePaymentId, String(payments[0].id));
    assert.equal(settled[0].providerPaymentId, payments[0].transactionId);
    assert.deepEqual(await reservationOf(orderId), { state: 'confirmed', resolution: 'payment', paymentAttemptId: String(settled[0].id) });
    assert.equal((await effectsOf(settled[0].key)).effects, 1, 'un seul débit chez le prestataire');
    return settled[0];
  };
  const reserved = async (market, variantId, quantity = 1) => {
    const who = buyer(session, market);
    await who.prepare(variantId, quantity);
    const reservation = await who.quoteAndReserve();
    return Object.assign(who, { orderId: Number(reservation.orderId), fingerprint: reservation.fingerprint, code: (await who.order()).code });
  };

  await t.test('Migrations G1, S20a puis candidate S20b sur PostgreSQL vide, sans écart de schéma', async () => {
    database = await startPostgres(session);
    const { child, result } = startServer(session, { args: ['--schema-check'], waitFor: 'pendingSchemaQueries' });
    assert.deepEqual(await result, []);
    await stopApi(child);
    const names = (await sql(session, 'SELECT name FROM migrations ORDER BY id')).map(row => row.name.replace(/\d{13}$/, ''));
    assert.deepEqual(names.slice(-2), ['CheckoutS20', 'CheckoutPaymentS20']);
    provider = await startProvider(session, secret);
    mail = await startMail(session);
    api = await startApi(session, env());
    ({ be, us } = (await seed(session)).markets);
    admin = await client(session, { channel: be.token }).login();
  });

  await t.test('Paiement réglé : une commande, un paiement, un message ; le chemin natif ne confirme rien', async () => {
    const variant = await createVariant(session, be, { stock: 3, price: 2420 });
    const a = await reserved(be, variant.id);
    await assert.rejects(a.payProvider('sim_ok', 'sha256:' + '0'.repeat(64)), refused('CHECKOUT_QUOTE_CHANGED'));
    await assert.rejects(a.payProvider('carte invalide'), refused('CHECKOUT_PAYMENT_INSTRUMENT'));
    assert.deepEqual(await attemptsOf(a.orderId), [], 'aucune tentative persistée pour une demande refusée');
    // Le navigateur ne peut pas faire enregistrer un règlement par la mutation native.
    await assert.rejects(a.pay('provider'), /CHECKOUT_PAYMENT_ATTEMPT_REQUIRED/);
    assert.deepEqual(await paymentsOf(a.orderId), []);

    const attempt = await a.payProvider('sim_ok');
    assert.deepEqual([attempt.state, attempt.amountMinor, attempt.currencyCode, attempt.incident], ['settled', 3025, 'EUR', null]);
    const settled = await paidOnce(a.orderId);
    assert.deepEqual(await stockOf(variant.id), { onHand: 3, allocated: 1, available: 2, allocations: 1, releases: 0 });
    const message = await oneMail(a.orderId, a.code);
    assert.deepEqual([message.payload.template, message.payload.totalMinor, message.payload.currency], ['order-confirmation', 3025, 'EUR']);
    assert.match((await notificationOf(a.orderId)).evidenceRef, /^local-mail:/);

    // Rappel après succès : la commande n'est plus active, rien ne repart.
    await assert.rejects(a.payProvider('sim_ok'), refused('CHECKOUT_NO_ACTIVE_ORDER'));
    assert.equal((await effectsOf(settled.key)).creates, 1);
    evidence.observations.settled = { attempt: settled, payments: await paymentsOf(a.orderId), stock: await stockOf(variant.id), message: { key: message.key, template: message.payload.template } };
  });

  await t.test('Paiement US/USD réglé sur son marché', async () => {
    const variant = await createVariant(session, us, { stock: 2, price: 1500 });
    const a = await reserved(us, variant.id, 2);
    const attempt = await a.payProvider('sim_ok');
    assert.deepEqual([attempt.state, attempt.amountMinor, attempt.currencyCode], ['settled', 3959, 'USD']);
    await paidOnce(a.orderId);
    const usAdmin = await client(session, { channel: us.token }).login();
    await until('confirmation US', async () => { await usAdmin.query('mutation{runCheckoutMaintenance{notified}}'); return (await notificationOf(a.orderId))?.state === 'sent'; });
    assert.equal((await mailsOf(a.code)).length, 1);
  });

  await t.test('Paiement refusé : stock retenu, aucune commande payée, puis reprise avec une nouvelle tentative', async () => {
    const variant = await createVariant(session, be, { stock: 1, price: 2420 });
    const a = await reserved(be, variant.id);
    const declined = await a.payProvider('sim_declined');
    assert.deepEqual([declined.state, declined.vendurePaymentId], ['declined', null]);
    assert.equal(await orderState(a.orderId), 'ArrangingPayment');
    assert.deepEqual(await paymentsOf(a.orderId), []);
    assert.equal((await reservationOf(a.orderId)).state, 'held');
    assert.deepEqual(await stockOf(variant.id), { onHand: 1, allocated: 1, available: 0, allocations: 1, releases: 0 });
    assert.equal(await notificationOf(a.orderId), undefined);

    const retry = await a.payProvider('sim_ok');
    assert.equal(retry.state, 'settled');
    assert.notEqual(retry.id, declined.id);
    const settled = await paidOnce(a.orderId, { attempts: 2 });
    const [first] = await attemptsOf(a.orderId);
    assert.notEqual(first.key, settled.key, 'une nouvelle tentative porte une nouvelle clé');
    await oneMail(a.orderId, a.code);
    evidence.observations.declinedThenPaid = await attemptsOf(a.orderId);
  });

  await t.test('SC01 complet : deux acheteurs sur la dernière unité, confirmation différée, un seul paiement', async () => {
    const variant = await createVariant(session, be, { stock: 1, price: 2420 });
    const buyers = [buyer(session, be), buyer(session, be)];
    await Promise.all(buyers.map(who => who.prepare(variant.id)));
    const outcomes = await Promise.allSettled(buyers.map(who => who.quoteAndReserve()));
    assert.deepEqual(outcomes.map(item => item.status).sort(), ['fulfilled', 'rejected']);
    const winner = buyers[outcomes.findIndex(item => item.status === 'fulfilled')];
    const loser = buyers[outcomes.findIndex(item => item.status === 'rejected')];
    refused('CHECKOUT_STOCK_UNAVAILABLE')(outcomes.find(item => item.status === 'rejected').reason);
    const orderId = Number(outcomes.find(item => item.status === 'fulfilled').value.orderId);
    const loserOrder = Number((await loser.order()).id);

    // Le paiement gagnant part ; la confirmation du prestataire reste suspendue.
    const pending = await winner.payProvider('sim_pending');
    assert.equal(pending.state, 'pending');
    await assert.rejects(loser.payProvider('sim_ok'), refused('CHECKOUT_ORDER_STATE'));
    await assert.rejects(loser.quoteAndReserve(), refused('CHECKOUT_STOCK_UNAVAILABLE'));
    assert.deepEqual(await attemptsOf(loserOrder), [], 'refus de disponibilité avant tout débit');
    const waiting = { onHand: 1, allocated: 1, available: 0, allocations: 1, releases: 0 };
    assert.deepEqual(await stockOf(variant.id), waiting);
    assert.equal((await reservationOf(orderId)).state, 'payment_pending');

    await restart();
    assert.deepEqual(await stockOf(variant.id), waiting);
    assert.deepEqual([(await reservationOf(orderId)).state, (await attemptsOf(orderId))[0].state, await orderState(orderId)], ['payment_pending', 'pending', 'ArrangingPayment']);
    // Pendant l'attente, ni retour au panier ni autre moyen de paiement ne libère ou ne double l'unité.
    await assert.rejects(winner.transition('AddingItems'), error => error.detail?.transitionError === 'CHECKOUT_PAYMENT_IN_PROGRESS');
    await assert.rejects(winner.pay('test-payment'), error => error.errorCode === 'INELIGIBLE_PAYMENT_METHOD_ERROR');

    const [{ key }] = await attemptsOf(orderId);
    const event = await provider.control('advance', { accountId: ACCOUNT, key, to: 'settled' });
    const first = await provider.control('deliver', { eventId: event.eventId });
    assert.deepEqual(first.results, [{ http: 200, status: 'applied' }]);
    const again = await provider.control('deliver', { eventId: event.eventId });
    assert.deepEqual(again.results, [{ http: 200, status: 'duplicate' }]);
    await paidOnce(orderId);
    assert.deepEqual(await stockOf(variant.id), waiting, 'aucune seconde allocation au règlement');
    assert.equal(await orderState(loserOrder), 'AddingItems');
    await oneMail(orderId, (await sql(session, 'SELECT code FROM "order" WHERE id = $1', [orderId]))[0].code);
    evidence.observations.sc01OneUnit = { stock: await stockOf(variant.id), winner: await attemptsOf(orderId), loserAttempts: 0, effects: await effectsOf(key) };

    // Deux unités : deux réservations et deux paiements, sans refus artificiel.
    const pair = await createVariant(session, be, { stock: 2, price: 2420 });
    const [c, d] = await Promise.all([reserved(be, pair.id), reserved(be, pair.id)]);
    const states = await Promise.all([c.payProvider('sim_ok'), d.payProvider('sim_ok')]);
    assert.deepEqual(states.map(item => item.state), ['settled', 'settled']);
    await paidOnce(c.orderId); await paidOnce(d.orderId);
    assert.deepEqual(await stockOf(pair.id), { onHand: 2, allocated: 2, available: 0, allocations: 2, releases: 0 });
    evidence.observations.sc01TwoUnits = await stockOf(pair.id);
  });

  await t.test('SC03 : webhook rejoué dix fois, reçu dans le désordre, falsifié ou divergent', async () => {
    const variant = await createVariant(session, be, { stock: 1, price: 2420 });
    const a = await reserved(be, variant.id);
    // Le prestataire règle, sa réponse est perdue : notre connaissance est « inconnue », le stock reste retenu.
    const unknown = await a.payProvider('sim_lost_response');
    assert.deepEqual([unknown.state, unknown.vendurePaymentId], ['unknown', null]);
    assert.equal((await reservationOf(a.orderId)).state, 'uncertain');
    assert.equal(await orderState(a.orderId), 'ArrangingPayment');
    const [{ key }] = await attemptsOf(a.orderId);
    const [authorized, settled] = await providerEvents(key);
    assert.deepEqual([authorized.state, authorized.sequence, settled.state, settled.sequence], ['authorized', 1, 'settled', 2]);

    // Contre-épreuves avant tout effet : aucune ne confirme la commande.
    const http = async tamper => (await provider.control('deliver', { eventId: settled.id, tamper })).results[0];
    assert.deepEqual(await http({ badSignature: true }), { http: 401, status: 'unauthenticated' });
    assert.deepEqual(await http({ unsigned: true }), { http: 401, status: 'unauthenticated' });
    assert.deepEqual(await http({ accountId: 'autre-compte' }), { http: 403, status: 'foreign_account' });
    assert.deepEqual(await http({ eventId: 'evt-montant', amountMinor: 1 }), { http: 200, status: 'quarantined' });
    assert.deepEqual(await http({ eventId: 'evt-version', version: 2 }), { http: 200, status: 'quarantined' });
    const forged = await fetch(`http://127.0.0.1:${session.apiPort}/checkout/payment-webhook`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'navigateur', type: 'payment.updated', payment: { key, state: 'settled' } }) });
    assert.equal(forged.status, 401);
    assert.equal(await orderState(a.orderId), 'ArrangingPayment');
    assert.deepEqual(await paymentsOf(a.orderId), []);

    // Désordre : le règlement (séquence 2) arrive avant l'autorisation (séquence 1).
    assert.deepEqual(await http({}), { http: 200, status: 'applied' });
    await paidOnce(a.orderId);
    assert.deepEqual((await provider.control('deliver', { eventId: authorized.id })).results, [{ http: 200, status: 'stale' }], 'événement ancien : tracé, sans rétrogradation');
    // Dix rejeux en série, puis dix en parallèle.
    const serial = await provider.control('deliver', { eventId: settled.id, times: 10 });
    const parallel = await provider.control('deliver', { eventId: settled.id, times: 10, tamper: { parallel: true } });
    for (const result of [...serial.results, ...parallel.results]) assert.deepEqual(result, { http: 200, status: 'duplicate' });
    // Même clé d'événement, contenu différent : anomalie conservée, traitement suspendu, aucun effet.
    assert.deepEqual(await http({ state: 'declined' }), { http: 200, status: 'conflict' });
    const paid = await paidOnce(a.orderId);
    assert.equal(paid.state, 'settled');
    await oneMail(a.orderId, a.code);
    const receptions = await sql(session, `SELECT r.status, COUNT(*)::int AS count FROM s12_reception r WHERE r.consumer_id = 'checkout-payment-v1' AND r.source_key IN
      (SELECT source_key FROM s12_inbox WHERE document->'payload'->>'reference' = $1) GROUP BY 1 ORDER BY 1`, [key]);
    evidence.observations.sc03 = { receptions, attempt: paid, payments: (await paymentsOf(a.orderId)).length, mails: (await mailsOf(a.code)).length };

    // Webhook reçu après une réponse directe déjà enregistrée : appliqué sans second effet.
    const other = await createVariant(session, be, { stock: 1, price: 2420 });
    const b = await reserved(be, other.id);
    assert.equal((await b.payProvider('sim_ok')).state, 'settled');
    const [{ key: otherKey }] = await attemptsOf(b.orderId);
    const [oldAuthorized, oldSettled] = await providerEvents(otherKey);
    assert.deepEqual((await provider.control('deliver', { eventId: oldSettled.id })).results, [{ http: 200, status: 'applied' }]);
    assert.deepEqual((await provider.control('deliver', { eventId: oldAuthorized.id })).results, [{ http: 200, status: 'stale' }]);
    await paidOnce(b.orderId);
    await oneMail(b.orderId, b.code);
  });

  await t.test('Annulation : par l\'acheteur, par le marchand, et quand le prestataire a déjà réglé', async () => {
    const variant = await createVariant(session, be, { stock: 3, price: 2420 });
    const a = await reserved(be, variant.id);
    assert.equal((await a.payProvider('sim_pending')).state, 'pending');
    const cancelled = await a.cancelPayment();
    assert.equal(cancelled.state, 'cancelled');
    assert.deepEqual([(await reservationOf(a.orderId)).state, await orderState(a.orderId)], ['held', 'ArrangingPayment']);
    // Le prestataire a fermé la clé : un règlement tardif est impossible, le retour au panier libère l'unité.
    const [{ key }] = await attemptsOf(a.orderId);
    await assert.rejects(provider.control('advance', { accountId: ACCOUNT, key, to: 'settled' }), /409/);
    await a.transition('AddingItems');
    assert.deepEqual([(await reservationOf(a.orderId)).state, (await stockOf(variant.id)).allocated], ['released', 0]);

    const b = await reserved(be, variant.id);
    const pending = await b.payProvider('sim_pending');
    // Le marchand ne peut pas annuler la commande tant que le paiement peut encore aboutir.
    await admin.query('mutation($id:ID!){cancelOrder(input:{orderId:$id}){__typename}}', { id: b.orderId }).catch(() => undefined);
    assert.deepEqual([await orderState(b.orderId), (await reservationOf(b.orderId)).state, (await stockOf(variant.id)).allocated], ['ArrangingPayment', 'payment_pending', 1]);
    const byAdmin = (await admin.query('mutation($id:ID!){cancelCheckoutPayment(attemptId:$id){id state}}', { id: pending.id })).cancelCheckoutPayment;
    assert.equal(byAdmin.state, 'cancelled');
    assert.equal((await reservationOf(b.orderId)).state, 'held');

    // Réponse perdue puis annulation demandée : le prestataire a réglé, la commande est donc confirmée une fois.
    const c = await reserved(be, variant.id);
    assert.equal((await c.payProvider('sim_lost_response')).state, 'unknown');
    const outcome = await c.cancelPayment();
    assert.equal(outcome.state, 'settled');
    await paidOnce(c.orderId);
    await oneMail(c.orderId, c.code);
    evidence.observations.cancellation = { buyer: cancelled.state, admin: byAdmin.state, alreadySettled: outcome.state };
  });

  await t.test('Reprise par l\'acheteur après réponse perdue : même clé, aucun second débit', async () => {
    const variant = await createVariant(session, be, { stock: 1, price: 2420 });
    const a = await reserved(be, variant.id);
    assert.equal((await a.payProvider('sim_lost_response')).state, 'unknown');
    // Tant que l'issue est inconnue : pas de nouvelle tentative payante avec un autre instrument.
    await assert.rejects(a.payProvider('sim_ok'), refused('CHECKOUT_PAYMENT_IN_PROGRESS'));
    assert.equal((await a.payment()).state, 'unknown');
    const resumed = await a.payProvider('sim_lost_response');
    assert.equal(resumed.state, 'settled');
    const settled = await paidOnce(a.orderId);
    assert.deepEqual(await effectsOf(settled.key), { effects: 1, creates: 1 }, 'la reprise a recherché, sans retransmettre');
    await oneMail(a.orderId, a.code);
  });

  await t.test('SC02 : échéance pendant un paiement incertain, puis règlement tardif', async () => {
    await restart({ S20_RESERVATION_TTL_MS: '5000' });
    const variant = await createVariant(session, be, { stock: 1, price: 2420 });
    const a = await reserved(be, variant.id);
    assert.equal((await a.payProvider('sim_lost_response')).state, 'unknown');
    await provider.control('outage', { on: true });
    const [{ key }] = await attemptsOf(a.orderId);
    await delay(5200);
    // Échéance dépassée, prestataire illisible : plusieurs passages concurrents ne libèrent rien.
    await Promise.all([maintain(), maintain(), maintain()]);
    await maintain();
    const held = { onHand: 1, allocated: 1, available: 0, allocations: 1, releases: 0 };
    assert.deepEqual(await stockOf(variant.id), held);
    assert.deepEqual([(await reservationOf(a.orderId)).state, (await attemptsOf(a.orderId))[0].state, await orderState(a.orderId)], ['uncertain', 'unknown', 'ArrangingPayment']);
    const b = buyer(session, be);
    await assert.rejects(b.add(variant.id), error => error.errorCode === 'INSUFFICIENT_STOCK_ERROR');
    await assert.rejects(a.payProvider('sim_ok'), refused('CHECKOUT_PAYMENT_IN_PROGRESS'));
    await assert.rejects(a.transition('AddingItems'), error => error.detail?.transitionError === 'CHECKOUT_PAYMENT_IN_PROGRESS');
    assert.equal((await attemptsOf(a.orderId)).length, 1, 'aucune nouvelle tentative payante');
    assert.equal((await effectsOf(key)).effects, 1);
    evidence.observations.sc02Uncertain = { stock: await stockOf(variant.id), reservation: await reservationOf(a.orderId), attempt: (await attemptsOf(a.orderId))[0] };

    // Le traitement d'échéance et la notification tardive partent ensemble.
    const settled = (await providerEvents(key)).at(-1);
    const [, delivery] = await Promise.all([maintain(), provider.control('deliver', { eventId: settled.id, times: 2, tamper: { parallel: true } }), maintain()]);
    assert.deepEqual(delivery.results.map(item => item.status).sort(), ['applied', 'duplicate']);
    await provider.control('outage', { on: false });
    await maintain();
    await paidOnce(a.orderId);
    assert.deepEqual(await stockOf(variant.id), held, 'confirmée une seule fois, allocation conservée');
    await oneMail(a.orderId, a.code);
    evidence.observations.sc02Settled = { reservation: await reservationOf(a.orderId), stock: await stockOf(variant.id) };
  });

  await t.test('SC02 : annulation prouvée après l\'échéance, une seule libération, puis confirmation contradictoire', async () => {
    const variant = await createVariant(session, be, { stock: 1, price: 2420 });
    const a = await reserved(be, variant.id);
    assert.equal((await a.payProvider('sim_lost_pending')).state, 'unknown');
    const [{ key }] = await attemptsOf(a.orderId);
    await provider.control('outage', { on: true });
    await delay(5200);
    await maintain();
    assert.deepEqual([(await reservationOf(a.orderId)).state, (await stockOf(variant.id)).allocated], ['uncertain', 1]);
    await provider.control('outage', { on: false });
    await Promise.all([maintain(), maintain(), maintain()]);
    await maintain();
    assert.deepEqual((await attemptsOf(a.orderId)).map(item => [item.state, item.incident]), [['cancelled', null]]);
    assert.deepEqual(await reservationOf(a.orderId), { state: 'expired', resolution: 'expired', paymentAttemptId: String((await attemptsOf(a.orderId))[0].id) });
    assert.deepEqual(await stockOf(variant.id), { onHand: 1, allocated: 0, available: 1, allocations: 0, releases: 0 }, 'exactement une unité libérée');
    assert.equal(await orderState(a.orderId), 'AddingItems');

    // Un autre acheteur prend l'unité ; un règlement contradictoire arrive ensuite pour la commande libérée.
    const b = await reserved(be, variant.id);
    const event = await provider.control('advance', { accountId: ACCOUNT, key, to: 'settled', force: true });
    assert.deepEqual((await provider.control('deliver', { eventId: event.eventId, times: 2 })).results.map(item => item.status), ['applied', 'duplicate']);
    assert.deepEqual((await attemptsOf(a.orderId)).map(item => [item.state, item.incident, item.vendurePaymentId]), [['cancelled', 'SETTLED_AFTER_CLOSE', null]]);
    assert.equal(await orderState(a.orderId), 'AddingItems', 'la commande libérée ne ressuscite pas');
    assert.deepEqual(await paymentsOf(a.orderId), []);
    assert.equal(await notificationOf(a.orderId), undefined);
    assert.deepEqual([(await reservationOf(b.orderId)).state, (await stockOf(variant.id)).allocated], ['held', 1]);
    evidence.observations.sc02Cancelled = { attempt: (await attemptsOf(a.orderId))[0], order: await orderState(a.orderId), stock: await stockOf(variant.id) };

    // Paiement en attente à l'échéance, prestataire joignable : annulé chez lui, puis libéré.
    const other = await createVariant(session, be, { stock: 1, price: 2420 });
    const c = await reserved(be, other.id);
    assert.equal((await c.payProvider('sim_pending')).state, 'pending');
    await delay(5200);
    await maintain();
    assert.deepEqual([(await attemptsOf(c.orderId))[0].state, (await reservationOf(c.orderId)).state, (await stockOf(other.id)).allocated], ['cancelled', 'expired', 0]);
    await restart();
  });

  await t.test('Crash : API tuée entre la persistance de la tentative et la réponse du prestataire', async () => {
    const variant = await createVariant(session, be, { stock: 1, price: 2420 });
    const a = await reserved(be, variant.id);
    // Le prestataire valide le règlement puis se tait : l'API est tuée pendant l'attente.
    const accepted = provider.accepted();
    const inFlight = a.payProvider('sim_hold_response').catch(error => error);
    const key = await accepted;
    await stopApi(api, 'SIGKILL');
    await inFlight;
    const before = await attemptsOf(a.orderId);
    assert.deepEqual(before.map(item => [item.state, item.key, item.vendurePaymentId]), [['submitted', key, null]], 'tentative et clé persistées avant la transmission');
    assert.deepEqual([(await reservationOf(a.orderId)).state, await orderState(a.orderId), (await paymentsOf(a.orderId)).length], ['payment_pending', 'ArrangingPayment', 0]);
    api = await startApi(session, env());
    // Reprise : recherche avec la clé existante, jamais de nouvelle création.
    await until('reprise après crash', async () => { await maintain(); return (await orderState(a.orderId)) === 'PaymentSettled'; });
    const settled = await paidOnce(a.orderId);
    assert.deepEqual(await effectsOf(key), { effects: 1, creates: 1 }, 'ni double débit ni seconde transmission');
    await oneMail(a.orderId, a.code);
    evidence.observations.crashAwaitingProvider = { before: before[0], after: settled, effects: await effectsOf(key), mails: (await mailsOf(a.code)).length };
  });

  await t.test('Crash : API tuée après le marquage d\'envoi, avant toute transmission, puis reprise de l\'acheteur', async () => {
    await restart({ S20_CRASH_BEFORE_SEND: '1' });
    const variant = await createVariant(session, be, { stock: 1, price: 2420 });
    const a = await reserved(be, variant.id);
    const exited = new Promise(resolve => api.once('exit', resolve));
    await a.payProvider('sim_crash_before_send').catch(error => error);
    await exited;
    const [before] = await attemptsOf(a.orderId);
    assert.equal(before.state, 'submitted');
    assert.deepEqual(await effectsOf(before.key), { effects: 0, creates: 0 }, 'rien n\'est parvenu au prestataire');
    api = await startApi(session, env());
    // Le rapprochement constate l'absence chez le prestataire et ne renvoie rien sans l'acheteur.
    await delay(2600);
    await maintain();
    assert.deepEqual([(await attemptsOf(a.orderId))[0].state, (await reservationOf(a.orderId)).state, (await stockOf(variant.id)).allocated], ['submitted', 'payment_pending', 1]);
    assert.equal((await effectsOf(before.key)).effects, 0);
    const resumed = await a.payProvider('sim_crash_before_send');
    assert.equal(resumed.state, 'settled');
    const settled = await paidOnce(a.orderId);
    assert.equal(settled.key, before.key, 'même clé d\'idempotence');
    await oneMail(a.orderId, a.code);
    evidence.observations.crashBeforeSend = { before, after: settled, effects: await effectsOf(before.key) };
  });

  await t.test('Crash pendant l\'envoi de la confirmation : reprise par recherche, un seul message', async () => {
    const variant = await createVariant(session, be, { stock: 1, price: 2420 });
    const a = await reserved(be, variant.id);
    const port = mail.port;
    await stopApi(mail.child);
    assert.equal((await a.payProvider('sim_ok')).state, 'settled');
    await until('envoi tenté sans récepteur', async () => (await notificationOf(a.orderId))?.state === 'dispatched');
    assert.deepEqual(await mailsOf(a.code), []);
    await stopApi(api, 'SIGKILL');
    mail = await startMail(session, port);
    api = await startApi(session, env());
    const message = await oneMail(a.orderId, a.code);
    const notification = await notificationOf(a.orderId);
    assert.ok(notification.attempts >= 2, 'au moins une reprise');
    await paidOnce(a.orderId);
    evidence.observations.crashDuringConfirmation = { notification, key: message.key };
  });

  await t.test('Lecture marchand : commande, état du paiement et confirmation, limités au canal', async () => {
    const { checkoutOrders } = await admin.query(`{checkoutOrders(take:100){orderId orderCode orderState totalMinor currencyCode customerEmail orderPlacedAt
      reservation{state expiresAt resolution} attempts{id state incident errorCode providerPaymentId vendurePaymentId amountMinor} confirmation{state attempts sentAt evidenceRef}}}`);
    assert.ok(checkoutOrders.length >= 8);
    const paid = checkoutOrders.filter(item => item.orderState === 'PaymentSettled');
    for (const item of paid) {
      assert.equal(item.attempts.filter(attempt => attempt.state === 'settled').length, 1);
      assert.deepEqual([item.reservation.state, item.confirmation.state], ['confirmed', 'sent']);
      assert.match(item.customerEmail, /@local\.test$/);
    }
    assert.ok(checkoutOrders.some(item => item.attempts.some(attempt => attempt.incident === 'SETTLED_AFTER_CLOSE')));
    assert.ok(checkoutOrders.every(item => item.currencyCode === 'EUR'), 'aucune commande du canal US');
    const anonymous = client(session, { channel: be.token });
    await assert.rejects(anonymous.query('{checkoutOrders{orderId}}'), error => error.codes?.includes('FORBIDDEN'));
    evidence.observations.adminSummary = { orders: checkoutOrders.length, paid: paid.length, states: [...new Set(checkoutOrders.flatMap(item => item.attempts.map(attempt => attempt.state)))].sort() };
  });

  await t.test('Bilan : journal S12 sans trou ni doublon, schéma remis à S22, stock égal aux retenues', async () => {
    const events = (await sql(session, `SELECT document FROM s12_outbox WHERE document->'source'->>'module' = 'checkout' ORDER BY created_at, id`)).map(row => row.document);
    const schema = JSON.parse(await readFile(path.join(root, 'docs/livraisons/S20/evenements.schema.json'), 'utf8'));
    const types = Object.keys(schema.$defs).filter(type => type.startsWith('checkout.'));
    const bySequence = new Map();
    for (const event of events) {
      const definition = schema.$defs[event.type];
      assert.ok(definition, `type documenté : ${event.type}`);
      assert.deepEqual(Object.keys(event.payload).sort(), [...definition.required].sort(), event.type);
      assert.deepEqual([event.payloadVersion, event.source.kind, event.source.module, event.source.accountId], [1, 'server', 'checkout', null]);
      const aggregate = `${event.aggregate.kind}:${event.aggregate.id}`;
      bySequence.set(aggregate, [...(bySequence.get(aggregate) ?? []), event.sequence]);
    }
    for (const [aggregate, sequences] of bySequence) {
      assert.deepEqual([...sequences].sort((x, y) => x - y), sequences.map((_, index) => index + 1), `séquence sans trou pour ${aggregate}`);
    }
    const confirmed = events.filter(event => event.type === 'checkout.order.confirmed');
    const sent = events.filter(event => event.type === 'checkout.confirmation.sent');
    const [{ paid }] = await sql(session, `SELECT COUNT(*)::int AS paid FROM "order" WHERE state = 'PaymentSettled'`);
    const [{ mails }] = await sql(session, 'SELECT COUNT(*)::int AS mails FROM s12_fixture_mail');
    const [{ payments }] = await sql(session, `SELECT COUNT(*)::int AS payments FROM payment WHERE state = 'Settled'`);
    assert.deepEqual([confirmed.length, sent.length, mails, payments], [paid, paid, paid, paid], 'une confirmation, un message et un paiement par commande payée');
    const [{ debits }] = await sql(session, `SELECT COUNT(*)::int AS debits FROM s20_fixture_payment WHERE state = 'settled'`);
    assert.equal(debits, paid + 1, 'seul le règlement contradictoire forcé par la recette n\'a pas de commande');

    const levels = await sql(session, 'SELECT "productVariantId"::text AS variant, SUM("stockAllocated")::int AS allocated FROM stock_level GROUP BY 1');
    const held = await sql(session, `SELECT l->>'productVariantId' AS variant, SUM((l->>'quantity')::int)::int AS quantity FROM checkout_reservation r, json_array_elements(r.lines::json) l
      WHERE r.state IN ('held','payment_pending','uncertain','confirmed') GROUP BY 1`);
    const expected = Object.fromEntries(held.map(row => [row.variant, row.quantity]));
    for (const level of levels) assert.equal(level.allocated, expected[level.variant] ?? 0, `variante ${level.variant}`);
    evidence.observations.journal = { events: events.length, byType: Object.fromEntries(types.map(type => [type, events.filter(event => event.type === type).length])),
      paidOrders: paid, mails, settledPayments: payments, providerDebits: debits };
    evidence.observations.sampleEvents = Object.fromEntries(types.map(type => [type, events.find(event => event.type === type)]));
    evidence.finishedAt = new Date().toISOString();
    await writeFile(path.join(root, 'docs/livraisons/S20/preuves/observations-paiement.json'), JSON.stringify(evidence, null, 2) + '\n');
  });
});
