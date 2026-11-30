// Simulateur local déterministe du prestataire de paiement. Recette seulement : il ne valide aucun
// fournisseur réel. État durable dans PostgreSQL, pour survivre aux redémarrages de la recette.
//
// L'instrument de test décide de l'issue :
//   sim_ok              réglé immédiatement (autorisation en séquence 1, règlement en séquence 2)
//   sim_declined        refusé
//   sim_pending         en attente (séquence 1) jusqu'à /control/advance
//   sim_lost_response   réglé, puis la connexion est coupée avant la réponse
//   sim_lost_pending    en attente, puis la connexion est coupée avant la réponse
//   sim_hold_response   réglé, puis aucune réponse n'est jamais envoyée
//   sim_crash_before_send  réglé ; la configuration de recette tue l'API avant de transmettre le premier appel
import { createHmac, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import pg from 'pg';

const session = JSON.parse(await readFile(process.env.ECOM_SESSION_FILE, 'utf8'));
const secret = process.env.S20_WEBHOOK_SECRET;
const webhookUrl = process.env.S20_WEBHOOK_URL;
const pool = new pg.Pool({ host: '127.0.0.1', port: session.postgresPort, user: session.databaseUser, password: session.databasePassword, database: session.database });
await pool.query(`
  CREATE TABLE IF NOT EXISTS s20_fixture_payment (
    account text NOT NULL, key text NOT NULL, id text NOT NULL, digest text, state text NOT NULL, sequence integer NOT NULL,
    amount integer NOT NULL, currency text NOT NULL, order_code text, instrument text, PRIMARY KEY(account, key));
  CREATE TABLE IF NOT EXISTS s20_fixture_payment_event (
    id text PRIMARY KEY, account text NOT NULL, key text NOT NULL, sequence integer NOT NULL, state text NOT NULL,
    occurred_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE IF NOT EXISTS s20_fixture_payment_call (
    n bigserial PRIMARY KEY, account text NOT NULL, key text NOT NULL, kind text NOT NULL, effect boolean NOT NULL);
`);
let outage = false;

const view = row => ({ id: row.id, state: row.state, sequence: row.sequence, amountMinor: row.amount, currencyCode: row.currency });
async function transaction(account, key, work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`s20:${account}:${key}`]);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}
const find = async (client, account, key) => (await client.query('SELECT * FROM s20_fixture_payment WHERE account=$1 AND key=$2', [account, key])).rows[0];
async function move(client, row, state) {
  const sequence = row.sequence + 1;
  await client.query('UPDATE s20_fixture_payment SET state=$3, sequence=$4 WHERE account=$1 AND key=$2', [row.account, row.key, state, sequence]);
  const id = `evt_${randomUUID()}`;
  await client.query('INSERT INTO s20_fixture_payment_event(id,account,key,sequence,state) VALUES($1,$2,$3,$4,$5)', [id, row.account, row.key, sequence, state]);
  return { ...row, state, sequence, eventId: id };
}
const call = (client, account, key, kind, effect) =>
  client.query('INSERT INTO s20_fixture_payment_call(account,key,kind,effect) VALUES($1,$2,$3,$4)', [account, key, kind, effect]);

async function body(req) {
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 65_536) throw new Error('large'); }
  return raw ? JSON.parse(raw) : {};
}
const json = (res, status, value) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value ?? {}));

async function create(req, res) {
  const { accountId, key, requestDigest, amountMinor, currencyCode, orderCode, instrument } = await body(req);
  const result = await transaction(accountId, key, async client => {
    const existing = await find(client, accountId, key);
    await call(client, accountId, key, 'create', !existing);
    if (existing) return existing.digest && existing.digest !== requestDigest ? null : { ...existing, replay: true };
    const steps = { sim_ok: ['authorized', 'settled'], sim_lost_response: ['authorized', 'settled'], sim_hold_response: ['authorized', 'settled'], sim_crash_before_send: ['authorized', 'settled'],
      sim_pending: ['pending'], sim_lost_pending: ['pending'] }[instrument] ?? ['declined'];
    let row = { account: accountId, key, id: `pay_${randomUUID()}`, state: 'created', sequence: 0 };
    await client.query('INSERT INTO s20_fixture_payment(account,key,id,digest,state,sequence,amount,currency,order_code,instrument) VALUES($1,$2,$3,$4,$5,0,$6,$7,$8,$9)',
      [accountId, key, row.id, requestDigest, row.state, amountMinor, currencyCode, orderCode, instrument]);
    for (const state of steps) row = await move(client, row, state);
    return { ...row, amount: amountMinor, currency: currencyCode, instrument };
  });
  if (!result) return json(res, 409);
  // Le paiement est validé en base avant ce signal : la recette peut alors tuer l'API sans ambiguïté.
  process.send?.({ accepted: key, instrument: result.instrument });
  // Seul le premier appel perd sa réponse : une reprise avec la même clé obtient l'état enregistré.
  if (!result.replay && ['sim_lost_response', 'sim_lost_pending'].includes(result.instrument)) { res.destroy(); return; }
  if (!result.replay && result.instrument === 'sim_hold_response') return;
  json(res, 200, view(result));
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'POST' && url.pathname === '/control/outage') { outage = !!(await body(req)).on; return json(res, 200, { outage }); }
    if (req.method === 'POST' && url.pathname === '/control/advance') {
      const { accountId, key, to, force } = await body(req);
      const moved = await transaction(accountId, key, async client => {
        const row = await find(client, accountId, key);
        if (!row || (!force && row.state !== 'pending')) return null;
        return move(client, row, to);
      });
      return moved ? json(res, 200, { eventId: moved.eventId, sequence: moved.sequence, state: moved.state }) : json(res, 409);
    }
    if (req.method === 'POST' && url.pathname === '/control/deliver') {
      // Webhook signé comme le ferait le prestataire ; `tamper` fabrique les contre-épreuves.
      const { eventId, times = 1, tamper = {} } = await body(req);
      const { rows: [event] } = await pool.query(`SELECT e.*, p.id AS payment_id, p.amount, p.currency, p.order_code FROM s20_fixture_payment_event e
        JOIN s20_fixture_payment p ON p.account=e.account AND p.key=e.key WHERE e.id=$1`, [eventId]);
      if (!event) return json(res, 404);
      const payload = JSON.stringify({
        id: tamper.eventId ?? event.id, version: tamper.version ?? 1, accountId: tamper.accountId ?? event.account, environment: 'simulation', type: 'payment.updated',
        sequence: 'sequence' in tamper ? tamper.sequence : event.sequence, occurredAt: event.occurred_at.toISOString(),
        payment: { id: event.payment_id, key: event.key, state: tamper.state ?? event.state, amountMinor: tamper.amountMinor ?? event.amount,
          currencyCode: event.currency, orderCode: event.order_code },
      });
      const timestamp = Math.floor(Date.now() / 1000);
      const signature = createHmac('sha256', tamper.badSignature ? `${secret}-wrong` : secret).update(`${timestamp}.`).update(payload).digest('hex');
      const send = async () => {
        const response = await fetch(webhookUrl, { method: 'POST', body: payload, signal: AbortSignal.timeout(30_000),
          headers: { 'content-type': 'application/json', ...(tamper.unsigned ? {} : { 'x-simulator-signature': `t=${timestamp},v1=${signature}` }) } });
        return { http: response.status, ...(await response.json().catch(() => ({}))) };
      };
      const results = tamper.parallel ? await Promise.all(Array.from({ length: times }, send)) : [];
      if (!tamper.parallel) for (let count = 0; count < times; count++) results.push(await send());
      return json(res, 200, { results });
    }
    if (outage) return json(res, 503);
    if (req.method === 'POST' && url.pathname === '/payments') return await create(req, res);
    const match = url.pathname.match(/^\/payments\/([^/]+)\/([^/]+)(\/cancel)?$/);
    if (!match) return json(res, 404);
    const [account, key] = [decodeURIComponent(match[1]), decodeURIComponent(match[2])];
    if (req.method === 'GET' && !match[3]) {
      const row = await transaction(account, key, async client => { await call(client, account, key, 'lookup', false); return find(client, account, key); });
      return row ? json(res, 200, view(row)) : json(res, 404);
    }
    if (req.method === 'POST' && match[3]) {
      const { amountMinor, currencyCode } = await body(req);
      const row = await transaction(account, key, async client => {
        await call(client, account, key, 'cancel', false);
        const existing = await find(client, account, key);
        if (existing) return existing.state === 'pending' ? move(client, existing, 'cancelled') : existing;
        // Clé jamais reçue : elle est fermée, une création tardive rendra cette annulation.
        const closed = { account, key, id: `pay_${randomUUID()}`, state: 'created', sequence: 0, amount: amountMinor, currency: currencyCode };
        await client.query('INSERT INTO s20_fixture_payment(account,key,id,state,sequence,amount,currency) VALUES($1,$2,$3,$4,0,$5,$6)',
          [account, key, closed.id, closed.state, amountMinor, currencyCode]);
        return move(client, closed, 'cancelled');
      });
      return json(res, 200, view(row));
    }
    json(res, 404);
  } catch (error) { if (!res.headersSent) json(res, 400, { error: error.message }); }
});
server.listen(Number(process.env.S20_PROVIDER_PORT), '127.0.0.1', () => process.send?.({ ready: true }));
process.on('SIGTERM', async () => { server.closeAllConnections(); server.close(); await pool.end(); process.exit(0); });
