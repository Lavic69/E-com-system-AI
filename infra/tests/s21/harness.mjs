import assert from 'node:assert/strict';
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

/** `killAt`: `before-commit` or `after-commit`, the API kills itself at that step of the next pointer switch;
 * `edit-before-execute`, `edit-apply` or `edit-after-execute` for a conversational edit.
 * `env`: extra settings of the recipe configuration, e.g. S21_EDIT_PROVIDER, or `S21_THEME_CODE_DENO`: the recipe-only Deno builder of free theme code. */
export async function startApi(session, { killAt = '', env = {} } = {}) {
  const child = fork('infra/tests/s21/server.cjs', [], { cwd: root, env: { ...childEnvironment(session), S21_STOREFRONT_URL: `http://127.0.0.1:${session.storefrontPort}`, S21_KILL_AT: killAt, ...env }, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  try { await waitReady(child, 'API S21'); return child; } catch (error) { await stopService(child); throw error; }
}

/** Applies the migrations, boots once and lists the schema queries TypeORM would still run (expected: none). */
export async function checkSchema(session) {
  const child = fork('infra/tests/s21/server.cjs', ['--schema-check'], { cwd: root, env: childEnvironment(session), stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  try { return (await waitReady(child, 'Contrôle du schéma S21', 120000)).pendingSchemaQueries; }
  finally { await stopService(child); }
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

/** Minimal browser for 127.0.0.1: one cookie jar for the host (browsers ignore ports for cookies), redirects followed by hand. */
const cookieHeader = jar => [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
function keep(jar, response) {
  for (const line of response.headers.getSetCookie()) {
    const [pair, ...attributes] = line.split(';');
    const index = pair.indexOf('='); const name = pair.slice(0, index).trim(); const value = pair.slice(index + 1).trim();
    const maxAge = attributes.map(a => a.trim()).find(a => /^max-age=/i.test(a));
    if (!value || (maxAge && Number(maxAge.split('=')[1]) <= 0)) jar.delete(name); else jar.set(name, value);
  }
}

/** Logs a merchant into the Admin API as the dashboard does (Vendure session cookie), returns the browser jar. */
export async function merchantLogin(session, username = session.adminUsername, password = session.adminPassword) {
  const jar = new Map();
  const response = await fetch(`http://127.0.0.1:${session.apiPort}/admin-api`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'mutation($u:String!,$p:String!){login(username:$u,password:$p){... on CurrentUser{id}}}', variables: { u: username, p: password } }) });
  keep(jar, response);
  if (!(await response.json()).data?.login?.id || !jar.size) throw new Error('Connexion marchand refusée.');
  return jar;
}

export async function merchantLogout(session, jar) {
  const response = await fetch(`http://127.0.0.1:${session.apiPort}/admin-api`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: cookieHeader(jar) },
    body: JSON.stringify({ query: 'mutation{logout{success}}' }) });
  keep(jar, response);
  assert.equal((await response.json()).data.logout.success, true);
}

/** Opens a grant URL as a browser with this jar (empty = anonymous): storefront → API authorize → storefront → page. */
export async function openPreview(session, url, jar = new Map()) {
  const steps = [];
  let target = new URL(url);
  for (let hop = 0; hop < 6; hop++) {
    const response = await fetch(target, { redirect: 'manual', headers: jar.size ? { cookie: cookieHeader(jar) } : {}, signal: AbortSignal.timeout(20000) });
    const setCookies = response.headers.getSetCookie();
    keep(jar, response);
    steps.push({ url: target.toString(), status: response.status, headers: response.headers, setCookies, body: await response.text() });
    if (response.status !== 303) break;
    target = new URL(response.headers.get('location'), target);
  }
  const page = steps.at(-1);
  return { steps, first: steps[0], page, location: new URL(page.url).pathname, cookie: cookieHeader(jar), jar };
}
