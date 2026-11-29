// Generates the S21 candidate migration on a disposable database (.data/s21-test-*, free ports), G1 migrations applied.
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { command } from '../../dev/processes.mjs';
import { childEnvironment, makeSession, startPostgres } from './harness.mjs';

const output = await mkdtemp(path.join(os.tmpdir(), 's21-migration-'));
const session = await makeSession();
const database = await startPostgres(session);
try { await command(process.execPath, ['infra/tests/s21/server.cjs', '--generate', output], { env: childEnvironment(session) }); }
finally { await database.stop(); }
console.log(output);
