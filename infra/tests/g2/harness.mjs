import { fork } from 'node:child_process';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import { assertPortsFree, childEnvironment, prepareSession, root } from '../../dev/session.mjs';
import { databaseClient, startPostgres } from '../../dev/postgres.mjs';
import { startService, stopService, storefrontEnvironment } from '../../dev/processes.mjs';
import { freePort } from '../s10/runtime.mjs';
import { startMail, startProvider } from '../s20/harness.mjs';

export { root, startPostgres, startService, stopService, assertPortsFree };

/** Compte du simulateur de paiement déclaré par la composition commune (`vendure-config.ts`). */
export const PAYMENT_ACCOUNT = 'local-payment-simulator';

/** Session jetable sur des ports libres. `ports` : valeurs fixes pour la démonstration de la session A. */
export async function makeSession(directory, slot, ports = {}) {
  const session = await prepareSession(slot, directory, 'G2');
  for (const key of ['apiPort', 'dashboardPort', 'postgresPort', 'storefrontPort', 'paymentPort', 'mailPort']) session[key] = ports[key] ?? await freePort();
  await writeFile(session.file, JSON.stringify(session), { mode: 0o600 });
  return session;
}

/** Les deux simulateurs locaux sont déclarés à l'API par son environnement ; leurs secrets restent dans la session. */
export const simulatorEnvironment = session => ({
  ECOM_PAYMENT_SIMULATOR_URL: `http://127.0.0.1:${session.paymentPort}`,
  ECOM_LOCAL_MAIL_URL: `http://127.0.0.1:${session.mailPort}`,
});

function waitReady(child, label, timeout = 120_000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error(`${label} indisponible après ${timeout / 1000} s.`)), timeout);
    const finish = (error, value) => { clearTimeout(timer); child.off('message', ready); child.off('exit', exit); child.off('error', finish); error ? reject(error) : resolve(value); };
    const ready = message => { if (message.ready) finish(undefined, message); };
    const exit = code => finish(new Error(`${label} arrêté : ${code}`));
    child.on('message', ready); child.once('exit', exit); child.once('error', finish);
  });
}
async function launch(script, args, env, label) {
  const child = fork(script, args, { cwd: root, env, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  try { return { child, message: await waitReady(child, label) }; } catch (error) { await stopService(child); throw error; }
}

/** API de la composition G2 (ou G1 avec `g1: true`) : applique les migrations puis démarre. */
export async function startApi(session, { g1 = false } = {}) {
  return (await launch('infra/tests/g2/server.cjs', g1 ? ['--g1'] : [], { ...childEnvironment(session), ...(g1 ? {} : simulatorEnvironment(session)) }, g1 ? 'API G1' : 'API G2')).child;
}
/** Requêtes de schéma que TypeORM exécuterait encore après les migrations (attendu : aucune). */
export async function pendingSchema(session) {
  const { child, message } = await launch('infra/tests/g2/server.cjs', ['--schema-check'], { ...childEnvironment(session), ...simulatorEnvironment(session) }, 'Contrôle du schéma G2');
  await stopService(child);
  return message.pendingSchemaQueries;
}
export const startWorker = session => startService(session, 'worker');
/** Storefront comme le lance `npm run dev` : achat et mesure raccordés, paiement par le simulateur local. */
export async function startStorefront(session) {
  return (await launch('apps/storefront/src/server.ts', [], { ...storefrontEnvironment(session), STOREFRONT_PAYMENT: 'simulator' }, 'Storefront')).child;
}
/** Simulateur de paiement S20 et récepteur email S12, réutilisés tels quels sur les ports de la session. */
export async function startSimulators(session) {
  const provider = await startProvider(session, session.paymentWebhookSecret, session.paymentPort);
  const mail = await startMail(session, session.mailPort);
  return { provider, mail, async stop() { await stopService(provider.child); await stopService(mail.child); } };
}
export async function kill(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit'); child.kill('SIGKILL'); await exited;
}

export async function sql(session, query, values = []) {
  const client = databaseClient(session); await client.connect();
  try { return (await client.query(query, values)).rows; } finally { await client.end(); }
}

/**
 * Navigateur minimal d'un acheteur : un pot de cookies, redirections suivies à la main, formulaires
 * envoyés avec leur origine. `measured: false` envoie Global Privacy Control : la visite n'est pas comptée.
 */
export function browser(session, { measured = true } = {}) {
  const origin = `http://127.0.0.1:${session.storefrontPort}`;
  const jar = new Map();
  const steps = [];
  async function request(pathname, form) {
    let target = new URL(pathname, origin), method = form ? 'POST' : 'GET', body = form ? new URLSearchParams(form).toString() : undefined;
    for (let hop = 0; hop < 8; hop++) {
      const response = await fetch(target, { method, body, redirect: 'manual', signal: AbortSignal.timeout(30_000), headers: {
        ...(jar.size ? { cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; ') } : {}),
        // Comme Chromium : origine de la page et provenance de la requête.
        ...(method === 'POST' ? { 'content-type': 'application/x-www-form-urlencoded', origin, 'sec-fetch-site': 'same-origin' } : {}),
        ...(measured ? {} : { 'sec-gpc': '1' }) } });
      for (const line of response.headers.getSetCookie()) {
        const [pair, ...attributes] = line.split(';');
        const index = pair.indexOf('='), name = pair.slice(0, index).trim(), value = pair.slice(index + 1).trim();
        const maxAge = attributes.map(item => item.trim()).find(item => /^max-age=/i.test(item));
        if (!value || (maxAge && Number(maxAge.split('=')[1]) <= 0)) jar.delete(name); else jar.set(name, value);
      }
      const page = { path: target.pathname, method, status: response.status, headers: response.headers, body: await response.text() };
      steps.push({ path: page.path, method, status: page.status });
      if (![302, 303].includes(response.status)) return { ...page, text: page.body.replace(/\s+/gu, ' '), state: /<body data-state="([^"]+)"/.exec(page.body)?.[1] ?? null };
      target = new URL(response.headers.get('location'), target); method = 'GET'; body = undefined;
    }
    throw new Error('Trop de redirections.');
  }
  return { jar, steps, get: pathname => request(pathname), post: (pathname, form) => request(pathname, form) };
}
