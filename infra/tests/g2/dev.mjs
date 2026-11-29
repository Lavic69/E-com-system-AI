// Démonstration G2 : la base vérifiée par `npm run test:g2`, rouverte avec le lanceur commun sur les
// ressources de la session (A par défaut : API 4101, administration 5101, storefront 3101, PostgreSQL 5541),
// plus les deux simulateurs locaux (paiement, email) sur des ports libres.
//   node infra/tests/g2/dev.mjs [--session=A] [--minutes=30]
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { restoreSession } from '../../dev/backup.mjs';
import { prepareSession, root, sessionSlot } from '../../dev/session.mjs';
import { freePort } from '../s10/runtime.mjs';
import { startMail, startProvider } from '../s20/harness.mjs';

let meta;
try { meta = JSON.parse(await readFile(path.join(root, '.local-coordination/g2-demo.json'), 'utf8')); }
catch { throw new Error('Préparer la démonstration avec npm run test:g2.'); }
let session = await prepareSession(sessionSlot(), root, 'G2');
try { await access(path.join(session.postgresDir, 'PG_VERSION')); console.log(`Base ${session.id} existante conservée (supprimer ${session.dataDir} pour repartir de la base vérifiée).`); }
catch { session = await restoreSession(meta.archive, session); console.log(`Base vérifiée restaurée dans ${session.id}.`); }

const paymentPort = await freePort(), mailPort = await freePort();
const launcher = fork('infra/dev/run.mjs', [], { cwd: root, stdio: ['ignore', 'inherit', 'inherit', 'ipc'], env: { ...process.env, ECOM_SESSION_FILE: session.file,
  ECOM_PAYMENT_SIMULATOR_URL: `http://127.0.0.1:${paymentPort}`, ECOM_LOCAL_MAIL_URL: `http://127.0.0.1:${mailPort}` } });
const helpers = [];
let stopping = false;
const alive = child => child.exitCode === null && child.signalCode === null;
async function stop(code = 0) {
  if (stopping) return; stopping = true;
  // Tous les enfants sont prévenus tout de suite : le pilote PostgreSQL embarqué, chargé avec la restauration,
  // termine ce processus sur un signal sans attendre la suite. Le lanceur arrête lui-même ses services.
  const children = [...helpers, launcher].filter(alive);
  const exits = children.map(child => once(child, 'exit'));
  for (const child of children) child.kill('SIGTERM');
  await Promise.all(exits);
  process.exit(code);
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => void stop());
process.once('disconnect', () => void stop());
launcher.once('exit', code => { if (!stopping) { console.error('Le lanceur s’est arrêté.'); void stop(code ?? 1); } });
await new Promise(resolve => launcher.on('message', message => { if (message.ready) resolve(); }));
// Les simulateurs gardent leur état dans la base de la session : ils démarrent une fois PostgreSQL prêt.
helpers.push((await startProvider(session, session.paymentWebhookSecret, paymentPort)).child, (await startMail(session, mailPort)).child);

const shop = `http://127.0.0.1:${session.storefrontPort}`, dashboard = `http://127.0.0.1:${session.dashboardPort}/dashboard`;
const urls = {
  storefront: Object.fromEntries(Object.entries(meta.markets).map(([key, market]) => [key, `${shop}/${market.slug}/${market.language}/produits/${meta.productSlug}`])),
  payments: `${dashboard}/checkout-payments`, sales: `${dashboard}/measurement/sales`, funnel: `${dashboard}/measurement/funnel`, publication: `${dashboard}/publication`,
};
console.log(`Démonstration G2 (paiement et email simulés localement, aucun fournisseur réel) :`);
for (const [name, url] of Object.entries({ ...urls.storefront, paiements: urls.payments, ventes: urls.sales, tunnel: urls.funnel, publication: urls.publication })) console.log(`  ${name} : ${url}`);
console.log('Identifiants privés dans le fichier session de la démonstration ; aucune valeur affichée.');
process.send?.({ ready: true, sessionFile: session.file, urls, markets: meta.markets, orders: meta.orders, productSlug: meta.productSlug });
const minutes = Number(process.argv.find(value => value.startsWith('--minutes='))?.slice(10) ?? 0);
if (minutes > 0) setTimeout(() => void stop(), minutes * 60_000);
