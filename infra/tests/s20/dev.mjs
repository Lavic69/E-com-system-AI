// Démonstration locale S20 : API, simulateur de paiement, récepteur email et Dashboard construit,
// avec des commandes dans chaque état. Ressources du lot : .data/v2-s20-a, API 4101, PostgreSQL 5541.
//   node infra/tests/s20/dev.mjs [--minutes=30]     (après npm run build --workspace @ecom/commerce)
// S'arrête seul après la durée demandée, ou par SIGTERM / Ctrl+C, et ferme ses propres processus.
import { randomBytes } from 'node:crypto';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { assertPortsFree, childEnvironment } from '../../dev/session.mjs';
import { startPostgres } from '../../dev/postgres.mjs';
import { command } from '../../dev/processes.mjs';
import { buyer, client, createSession, createVariant, root, seed, sql, startApi, startMail, startProvider, stopApi } from './harness.mjs';

const minutes = Number(process.argv.find(value => value.startsWith('--minutes='))?.slice(10) ?? 30);
const dataDir = path.join(root, '.data/v2-s20-a');
let session;
try { session = JSON.parse(await readFile(path.join(dataDir, 'session.json'), 'utf8')); }
catch { session = await createSession(dataDir, { api: 4101, dashboard: 5101, postgres: 5541 }); }
await assertPortsFree([session.apiPort, session.postgresPort]);

const secret = randomBytes(32).toString('hex');
let database, provider, mail, api, stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await stopApi(api); await stopApi(provider?.child); await stopApi(mail?.child); await database?.stop();
}
process.on('SIGTERM', () => void stop().then(() => process.exit(0)));
process.on('SIGINT', () => void stop().then(() => process.exit(0)));

try {
  try { await access(path.join(root, 'apps/dashboard/dist', session.id, 'index.html')); }
  catch { await command(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--config', 'infra/tests/s20/vite.config.mts'], { env: childEnvironment(session) }); }
  database = await startPostgres(session);
  provider = await startProvider(session, secret);
  mail = await startMail(session);
  const env = { S20_RESERVATION_TTL_MS: '3600000', S20_SWEEP_MS: '0', S20_PROVIDER: provider.origin, S20_WEBHOOK_SECRET: secret, S20_MAIL_RECEIVER: mail.origin };
  api = await startApi(session, env);

  const [{ count }] = await sql(session, `SELECT COUNT(*)::int AS count FROM channel WHERE code = 's20-be'`);
  if (!count) {
    const { be, us } = (await seed(session)).markets;
    const admin = await client(session, { channel: be.token }).login();
    const maintain = () => admin.query('mutation{runCheckoutMaintenance{notified}}');
    const order = async (market, instrument, stock = 5) => {
      const variant = await createVariant(session, market, { stock, price: 2420 });
      const who = buyer(session, market);
      await who.prepare(variant.id);
      await who.quoteAndReserve();
      return Object.assign(who, { attempt: instrument ? await who.payProvider(instrument) : null });
    };
    const keyOf = async who => (await sql(session, 'SELECT "idempotencyKey" AS key FROM checkout_payment_attempt WHERE id = $1', [who.attempt.id]))[0].key;
    // Payées, avec leur message de confirmation.
    await order(be, 'sim_ok'); await order(be, 'sim_ok'); await order(us, 'sim_ok');
    // Refusée puis payée au second essai.
    const retried = await order(be, 'sim_declined'); await retried.payProvider('sim_ok');
    await maintain();
    await order(be, 'sim_declined');
    await order(be, 'sim_pending');
    await order(be, 'sim_lost_response');
    await (await order(be, 'sim_pending')).cancelPayment();
    // Règlement annoncé après une annulation : incident à traiter.
    const incident = await order(be, 'sim_pending');
    await incident.cancelPayment();
    const event = await provider.control('advance', { accountId: 's20-payment-account', key: await keyOf(incident), to: 'settled', force: true });
    await provider.control('deliver', { eventId: event.eventId });
    // Payée pendant que le récepteur email est arrêté : confirmation non remise.
    await stopApi(mail.child);
    await order(be, 'sim_ok');
    await delay(500);
  }
  console.log(`Démonstration S20 : http://127.0.0.1:${session.apiPort}/dashboard/checkout-payments`);
  console.log(`Identifiants locaux dans ${path.relative(root, session.file)}. Arrêt automatique dans ${minutes} min.`);
  process.send?.({ ready: true });
  await delay(minutes * 60_000);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally { await stop(); }
