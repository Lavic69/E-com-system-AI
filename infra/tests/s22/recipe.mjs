// Recette S22b : PostgreSQL, API Vendure, remise du journal et Dashboard réels, alimentés par le jeu de
// calcul manuel de S22a. Chaque étape reproduit une situation du jeu ; les simulations d'horloge sont
// signalées comme telles. Utilisé par verify-ui.mjs (Chromium) et dev.mjs (recette Responsively).
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { childEnvironment, root } from '../../dev/session.mjs';
import { databaseClient, startPostgres } from '../../dev/postgres.mjs';
import { apiClient, createMember } from '../s10/runtime.mjs';
import { makeSession, placeOrder, processes, seedCommerce } from './harness.mjs';

const require = createRequire(import.meta.url);
const { DataSource } = require('typeorm');
const { appendEvent } = require('../../../apps/commerce/dist/plugins/operations/journal');
export const calc = JSON.parse(await readFile(path.join(root, 'docs/livraisons/S22/jeu-de-calcul.json'), 'utf8'));
const run = randomBytes(4).toString('hex');

export async function startRecipe({ log = () => {} } = {}) {
  const session = await makeSession();
  const proc = processes(session);
  let postgres, db, source, worker, vite;
  const stop = async () => {
    if (vite && vite.exitCode === null && !vite.signalCode) {
      const exit = once(vite, 'exit');
      vite.kill('SIGTERM');
      await Promise.race([exit, delay(5000).then(() => vite.kill('SIGKILL'))]);
    }
    await proc.stopAll();
    await source?.destroy().catch(() => {});
    await db?.end().catch(() => {});
    await postgres?.stop().catch(() => {});
  };
  try {
    postgres = await startPostgres(session);
    await proc.ready();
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
    log(`API ${session.apiPort}, PostgreSQL ${session.postgresPort}, Dashboard ${session.dashboardPort}, données ${path.relative(root, session.dataDir)}`);
    const { admin, markets, variantId } = await seedCommerce(session, calc.markets);
    // Le canal par défaut, transversal, accepte EUR et USD : il sert à montrer deux devises jamais additionnées.
    const { activeChannel } = await admin.query('query{activeChannel{id}}');
    await admin.query('mutation($input:UpdateChannelInput!){updateChannel(input:$input){... on Channel{id}}}', {
      input: { id: activeChannel.id, availableCurrencyCodes: ['EUR', 'USD'] },
    });
    const sql = async (query, values = []) => (await db.query(query, values)).rows;

    // Comptes réels : un lecteur des mesures et un membre sans ReadMeasurement, tous deux sur le marché belge.
    const password = randomBytes(18).toString('hex');
    const reader = await createMember(admin, [markets.be.id, markets.us.id], `s22b-reader-${run}`, password, ['ReadMeasurement']);
    const outsider = await createMember(admin, [markets.be.id], `s22b-outsider-${run}`, password, ['ReadOrder', 'ReadCatalog']);

    vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--config', 'infra/tests/s22/vite.config.mts'], {
      cwd: root,
      env: { ...childEnvironment(session), ECOM_PROJECT_ROOT: root },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let viteOutput = '';
    vite.stdout.on('data', (chunk) => (viteOutput += chunk));
    vite.stderr.on('data', (chunk) => (viteOutput += chunk));
    const dashboardUrl = `http://127.0.0.1:${session.dashboardPort}/dashboard/`;
    for (let i = 0; ; i++) {
      if (vite.exitCode !== null) throw new Error(`Dashboard arrêté : ${viteOutput}`);
      if (await fetch(dashboardUrl).then((r) => r.ok, () => false)) break;
      if (i > 600) throw new Error(`Dashboard indisponible : ${viteOutput}`);
      await delay(200);
    }

    // --- Émetteur de remplacement S20 (FIXTURE), identique à celui de S22a -------------------------
    let counter = 0;
    const fixtureEvent = (type, market, aggregate, payload, options = {}) => {
      counter++;
      const key = `fixture:${run}:${counter}`;
      const now = new Date().toISOString();
      return {
        eventId: `s22b-fixture-${run}-${counter}`,
        schemaVersion: 1,
        type,
        payloadVersion: 1,
        scope: { shopId: session.shopId, marketId: `vendure-channel:${market.id}`, channelId: market.id, languageCode: market.language, currencyCode: market.currency },
        source: { kind: 'server', module: 's20-fixture', accountId: null, sourceEventId: key },
        deduplicationKey: key,
        occurredAt: now,
        receivedAt: now,
        recordedAt: now,
        aggregate: { shopId: session.shopId, ...aggregate },
        sequence: options.sequence ?? null,
        correlationId: `s22b-fixture:${aggregate.id}`,
        causationId: null,
        payload,
      };
    };
    const money = (minor, market) => ({ minor, currency: market.currency, scale: 2 });
    const placed = (o) => fixtureEvent('commerce.order.placed', o.market, { kind: 'Order', id: o.id }, { orderId: o.id, total: money(o.totalWithTax, o.market) });
    const payment = (o, state, sequence = state === 'settled' ? 2 : 1) =>
      fixtureEvent('commerce.payment.observed', o.market, { kind: 'Payment', id: o.paymentId }, { paymentId: o.paymentId, observedState: state, amount: money(o.totalWithTax, o.market) }, { sequence });
    async function drained() {
      for (let i = 0; i < 300; i++) {
        if ((await sql('SELECT count(*)::int AS n FROM s12_outbox WHERE delivered_at IS NULL'))[0].n === 0) return;
        await delay(100);
      }
      throw new Error(`Journal de sortie non vidé : ${worker?.output()}`);
    }
    async function emit(...events) {
      for (const event of events) {
        await source.transaction((manager) => appendEvent(manager, event));
        await drained();
      }
    }
    const startWorker = async () => {
      worker = await proc.ready(['--worker']);
      for (let i = 0; i < 100 && !(await sql("SELECT 1 FROM s22_source_state WHERE source='commerce'")).length; i++) await delay(100);
    };
    const window = () => {
      const today = new Date().toISOString().slice(0, 10);
      return { from: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10), to: today };
    };

    const orders = {};
    let saved;
    const stages = {
      // Phase 1 du jeu : A, B, D, E complètes ; C autorisée avec un règlement annoncé trop tôt ; G passée
      // avec un règlement hors séquence ; aucun événement pour F. Navigation du jeu de calcul.
      async phase1() {
        await startWorker();
        for (const spec of calc.orders) {
          const market = markets[spec.market];
          const order = await placeOrder(session, market, variantId, spec.quantity, spec.payment);
          if (order.totalWithTax !== spec.totalMinor) throw new Error(`Total de ${spec.key} : ${order.totalWithTax}`);
          orders[spec.key] = { ...order, market, paymentId: order.payments[0].id };
        }
        const { A, B, C, D, E, G } = orders;
        for (const o of [A, B, D, E]) await emit(placed(o), payment(o, 'authorized'), payment(o, 'settled'));
        await emit(placed(C), payment(C, 'authorized'), payment(C, 'settled'));
        await emit(placed(G), payment(G, 'settled'));
        let n = 0;
        for (const key of ['be', 'us']) {
          const shop = apiClient(session, { channel: markets[key].token, shop: true });
          for (const visit of calc.navigation[key])
            for (const step of visit.steps)
              await shop.query('mutation($input:JSON!){collectNavigation(input:$input)}', {
                input: { v: 1, eventKey: `${run}-hit-${++n}`, sessionId: `${run}-${key}-${visit.session}-0123456789`, step },
              });
        }
      },
      // État final : C et G réglées dans Vendure puis rapprochées, événements de F reçus.
      async final() {
        const { C, F, G } = orders;
        for (const o of [C, G]) {
          const { settlePayment } = await markets.be.client.query('mutation($id:ID!){settlePayment(id:$id){... on Payment{state}}}', { id: o.paymentId });
          if (settlePayment.state !== 'Settled') throw new Error('Règlement refusé');
        }
        await emit(placed(F), payment(F, 'settled', null));
        await markets.be.client.query('mutation($from:String!,$to:String!){reconcileMeasurement(from:$from,to:$to)}', window());
        // Seul le plafond de navigation (sixième page de s5) reste attendu : il est acquitté par un gestionnaire.
        // Toute autre anomalie ouverte fait échouer la recette au lieu d'être masquée.
        const report = (await markets.be.client.query('query{measurementCollection}')).measurementCollection;
        const unexpected = report.anomalies.filter((a) => a.kind !== 'nav_capped');
        if (unexpected.length) throw new Error(`Anomalies inattendues : ${JSON.stringify(unexpected)}`);
        for (const anomaly of report.anomalies)
          await markets.be.client.query('mutation($id:String!){acknowledgeMeasurementAnomaly(id:$id)}', { id: anomaly.id });
        return report.anomalies.map((a) => a.kind);
      },
      // SIMULATION d'horloge : la collecte est vieillie de trois jours pour couvrir une période close.
      async coverPast() {
        saved = await sql('SELECT channel_id, source, first_seen_at, last_seen_at FROM s22_source_state');
        await sql("UPDATE s22_source_state SET first_seen_at=now()-interval '3 days'");
      },
      // SIMULATION d'horloge : remise arrêtée, dernier signal vieilli au-delà du retard toléré.
      async late() {
        await proc.stop(worker);
        worker = undefined;
        await sql("UPDATE s22_source_state SET last_seen_at=now()-interval '10 minutes' WHERE source='commerce'");
        await sql("UPDATE s22_source_state SET last_seen_at=now()-interval '2 hours' WHERE source='navigation'");
      },
      // Rend les dates réelles de collecte et relance la remise.
      async restore() {
        for (const row of saved ?? [])
          await sql('UPDATE s22_source_state SET first_seen_at=$3, last_seen_at=greatest(last_seen_at,$4) WHERE channel_id=$1 AND source=$2', [row.channel_id, row.source, row.first_seen_at, row.last_seen_at]);
        await sql("UPDATE s22_source_state SET last_seen_at=now() WHERE source='navigation'");
        saved = undefined;
        if (!worker) await startWorker();
      },
    };
    return { session, markets, admin, reader, outsider, password, stages, sql, stop, dashboardUrl, window };
  } catch (error) {
    await stop();
    throw error;
  }
}
