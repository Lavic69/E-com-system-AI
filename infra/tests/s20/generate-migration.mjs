// Génère la migration candidate S20 sur la base réservée au lot (.data/v2-s20-a, PostgreSQL 5541).
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { childEnvironment, assertPortsFree } from '../../dev/session.mjs';
import { startPostgres } from '../../dev/postgres.mjs';
import { command } from '../../dev/processes.mjs';
import { createSession, root } from './harness.mjs';

const dataDir = path.join(root, '.data/v2-s20-a');
let session;
try { session = JSON.parse(await readFile(path.join(dataDir, 'session.json'), 'utf8')); }
catch { session = await createSession(dataDir, { api: 4101, dashboard: 5101, postgres: 5541 }); }
await assertPortsFree([session.postgresPort]);
const database = await startPostgres(session);
try { await command(process.execPath, ['infra/tests/s20/server.cjs', '--generate'], { env: childEnvironment(session) }); }
finally { await database.stop(); }
