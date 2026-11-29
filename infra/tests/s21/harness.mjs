import { fork } from 'node:child_process';
import { hkdfSync } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import { root, prepareSession, childEnvironment, assertPortsFree } from '../../dev/session.mjs';
import { databaseClient, startPostgres } from '../../dev/postgres.mjs';
import { stopService } from '../../dev/processes.mjs';
import { freePort } from '../s10/runtime.mjs';

export { root, startPostgres, stopService, freePort, childEnvironment };

/** Disposable session with free ports, or the persistent `v2-s21-b` recipe session (4102/5102/3102/5542). */
export async function makeSession({ persistent = false } = {}) {
  await mkdir(path.join(root, '.data'), { recursive: true });
  if (!persistent) {
    const base = await mkdtemp(path.join(root, '.data/s21-test-'));
    const session = { ...await prepareSession('B', base, 'S11') };
    Object.assign(session, { apiPort: await freePort(), dashboardPort: await freePort(), postgresPort: await freePort(), storefrontPort: await freePort() });
    await assertPortsFree([session.apiPort, session.dashboardPort, session.postgresPort, session.storefrontPort]);
    await writeFile(session.file, JSON.stringify(session), { mode: 0o600 });
    return session;
  }
  // infra/dev/session.mjs does not know S21 yet: same shape, own identifier (raccordement proposed).
  const id = 'v2-s21-b', dataDir = path.join(root, '.data', id), file = path.join(dataDir, 'session.json');
  try { return JSON.parse(await readFile(file, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  await mkdir(path.join(dataDir, 'media'), { recursive: true, mode: 0o700 });
  await mkdir(path.join(dataDir, 'backups'), { recursive: true, mode: 0o700 });
  const session = { id, dataDir, file, postgresDir: path.join(dataDir, 'postgres'), mediaDir: path.join(dataDir, 'media'),
    backupDir: path.join(dataDir, 'backups'), apiPort: 4102, dashboardPort: 5102, storefrontPort: 3102, postgresPort: 5542,
    database: 'v2_s21_b', shopId: `local:${randomUUID()}`, databaseUser: 'ecom_dev', databasePassword: randomBytes(32).toString('hex'),
    adminUsername: 'admin-b@local.test', adminPassword: randomBytes(24).toString('hex'), cookieSecret: randomBytes(32).toString('hex') };
  await writeFile(file, JSON.stringify(session, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  return session;
}

export const previewSecret = session => Buffer.from(hkdfSync('sha256', session.cookieSecret, '', 'ecom-storefront-preview-v1', 32)).toString('hex');

function waitReady(child, label, timeout = 90000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error(`${label} indisponible après ${timeout / 1000} s.`)), timeout);
    const finish = (error, value) => { clearTimeout(timer); child.off('message', ready); child.off('exit', exit); child.off('error', finish); error ? reject(error) : resolve(value); };
    const ready = message => { if (message.ready) finish(undefined, message); };
    const exit = code => finish(new Error(`${label} arrêté : ${code}`));
    child.on('message', ready); child.once('exit', exit); child.once('error', finish);
  });
}

export async function startApi(session) {
  const child = fork('infra/tests/s21/server.cjs', [], { cwd: root, env: { ...childEnvironment(session), S21_STOREFRONT_URL: `http://127.0.0.1:${session.storefrontPort}` }, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  try { await waitReady(child, 'API S21'); return child; } catch (error) { await stopService(child); throw error; }
}

export async function startStorefront(session, { apiUrl = `http://127.0.0.1:${session.apiPort}`, port = session.storefrontPort } = {}) {
  const child = fork('apps/storefront/src/server.ts', [], { cwd: root, stdio: ['ignore', 'inherit', 'inherit', 'ipc'], env: {
    ...process.env, STOREFRONT_API_URL: apiUrl, STOREFRONT_PORT: String(port), STOREFRONT_HOST: '127.0.0.1',
    STOREFRONT_FRAME_ANCESTORS: `http://127.0.0.1:${session.dashboardPort},http://127.0.0.1:${session.apiPort}`,
  } });
  try { const message = await waitReady(child, 'Storefront S21', 20000); child.theme = message.theme; return child; }
  catch (error) { await stopService(child); throw error; }
}

export async function sql(session, query, values = []) {
  const client = databaseClient(session); await client.connect();
  try { return await client.query(query, values); } finally { await client.end(); }
}

/** Plain HTTP client for the storefront: keeps cookies explicitly, never follows redirects. */
export async function storefront(session, pathname, cookie) {
  const response = await fetch(`http://127.0.0.1:${session.storefrontPort}${pathname}`, { redirect: 'manual', headers: cookie ? { cookie } : {}, signal: AbortSignal.timeout(20000) });
  return { status: response.status, headers: response.headers, body: await response.text() };
}

/** Exchanges a grant URL for the cookie and the private page URL, as the browser does. */
export async function openPreview(session, url) {
  const first = await storefront(session, new URL(url).pathname + new URL(url).search);
  if (first.status !== 303) return { first };
  const cookie = first.headers.get('set-cookie').split(';')[0];
  const location = first.headers.get('location');
  return { first, cookie, location, page: await storefront(session, location, cookie) };
}
