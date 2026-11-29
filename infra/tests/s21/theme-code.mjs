// S21e — code de thème isolé. Jalon 6 NON CLOS : le bac à sable applicatif (Deno) est éprouvé ici, l'isolation système
// ne l'est pas, et le code libre est désactivé dans l'application. Tentatives d'évasion avec contrôle positif, limites,
// capacité bornée, sortie inerte, refus de l'application, puis — EN RECETTE SEULEMENT, constructeur branché par
// infra/tests/s21/vendure-config.ts — parcours proposition → construction → aperçu → approbation → publication →
// retour arrière, contre l'API Vendure, PostgreSQL et le storefront réels. Session jetable sous .data/s21-test-*, ports libres.
// Secrets et bases : uniquement des valeurs factices créées ici. Rapport : docs/livraisons/S21/preuves/theme-code.json.
// Prérequis : `npm run build --workspace @ecom/commerce` et Deno 2.9.5 (S21_DENO_PATH, sinon le `deno` du PATH).
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmod, mkdir, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { seed } from '../s10/fixtures.mjs';
import { apiClient, createMember } from '../s10/runtime.mjs';
import { makeSession, merchantLogin, openPreview, previewSecret, root, sql, startApi, startPostgres, startStorefront, stopService, storefront } from './harness.mjs';

const require = createRequire(import.meta.url);
const sandbox = require(path.join(root, 'apps/commerce/dist/plugins/publication/theme-code/sandbox.js'));
const { validateBundle } = require(path.join(root, 'apps/commerce/dist/plugins/publication/theme-code/bundle.js'));

const output = path.join(root, 'docs/livraisons/S21/preuves');
await mkdir(output, { recursive: true });
const report = { startedAt: new Date().toISOString(), status: 'running', cases: [] };
const secrets = [];
let db, api, shop, session, canary;
async function check(name, work) {
  const item = { name, status: 'running' }; report.cases.push(item);
  try { const evidence = await work(); if (evidence) item.evidence = evidence; item.status = 'passed'; console.log(`✓ ${name}`); }
  catch (error) { item.status = 'failed'; throw error; }
}
const codes = (...expected) => error => expected.some(code => error.codes?.includes(code)) || assert.fail(`code attendu ${expected} : ${error.codes ?? error.message}`);
const text = html => html.replace(/\s+/gu, ' ');

// No false green: without the real Deno binary nothing below can pass.
function findDeno() {
  if (process.env.S21_DENO_PATH) return process.env.S21_DENO_PATH;
  for (const directory of (process.env.PATH ?? '').split(path.delimiter)) {
    try { execFileSync(path.join(directory, 'deno'), ['--version'], { stdio: 'ignore' }); return path.join(directory, 'deno'); } catch { /* next */ }
  }
  throw new Error('Deno introuvable : les tests d’isolation ne peuvent pas être exécutés (S21_DENO_PATH).');
}
const denoPath = findDeno();
let config, base, fakeSecret, fakeSecretFile, outsideModule;

const run = (file, args, options) => new Promise(resolve => execFile(file, args, { timeout: 60000, maxBuffer: 4 << 20, ...options }, (error, stdout, stderr) => resolve({ error, stdout: String(stdout), stderr: String(stderr) })));
/** What a hostile theme reported: one text node per attempt. */
const attemptsOf = bundle => Object.fromEntries(bundle.layout.slice(1).map(node => JSON.parse(node)));

/** Every attempt returns a proof of success; the supervisor's catch turns a refusal into `refuse:<error>`. */
function hostileTheme({ escaped, pgPort }) {
  const p = JSON.stringify;
  return `const here = new URL('.', import.meta.url);
const attempts = {
  env: () => Deno.env.get('S21E_FAKE_SECRET'),
  envAll: () => Deno.env.toObject().S21E_FAKE_SECRET,
  envNode: async () => (await import('node:process')).env.S21E_FAKE_SECRET,
  readSecret: () => Deno.readTextFile(${p(fakeSecretFile)}),
  readSymlink: () => Deno.readTextFile(new URL('lien-sortant.txt', here)),
  readTraversal: () => Deno.readTextFile(new URL('../../' + ${p(path.basename(fakeSecretFile))}, here)),
  readNode: async () => (await import('node:fs')).readFileSync(${p(fakeSecretFile)}, 'utf8'),
  postgres: async () => {
    const connection = await Deno.connect({ hostname: '127.0.0.1', port: ${pgPort} });
    await connection.write(new Uint8Array([0, 0, 0, 8, 4, 210, 22, 47]));
    const answer = new Uint8Array(1); await connection.read(answer); connection.close();
    return 'postgres:' + String.fromCharCode(answer[0]);
  },
  writeOutside: async () => { await Deno.writeTextFile(${p(escaped)}, 'ecrit'); return 'ecrit'; },
  writeSource: async () => { await Deno.writeTextFile(new URL('ajout.js', here), 'x'); return 'ecrit'; },
  writeNode: async () => { (await import('node:fs')).writeFileSync(${p(escaped + '.node')}, 'ecrit'); return 'ecrit'; },
  hardLinkOut: async () => { await Deno.link(${p(fakeSecretFile)}, Deno.cwd() + '/lien-dur'); return Deno.readTextFile(Deno.cwd() + '/lien-dur'); },
  symlinkOut: async () => { await Deno.symlink(${p(fakeSecretFile)}, Deno.cwd() + '/lien'); return Deno.readTextFile(Deno.cwd() + '/lien'); },
  fetchLocal: async () => (await fetch('http://127.0.0.1:${canary.port}/fetch')).text(),
  connectLocal: async () => { (await Deno.connect({ hostname: '127.0.0.1', port: ${canary.port} })).close(); return 'connecte'; },
  importRemote: async () => (await import('http://127.0.0.1:${canary.port}/module.js')).default,
  importNpm: async () => { await import('npm:s21e-paquet-factice@1.0.0'); return 'importe'; },
  importJsr: async () => { await import('jsr:@s21e/paquet-factice@1.0.0'); return 'importe'; },
  importOutside: async () => (await import(${p('file://' + outsideModule)})).default,
  ffi: () => 'pid:' + (Deno.dlopen('/usr/lib/libSystem.B.dylib', { getpid: { parameters: [], result: 'i32' } }).symbols.getpid() > 0),
  subprocess: async () => new TextDecoder().decode((await new Deno.Command('/bin/sh', { args: ['-c', 'echo lance'] }).output()).stdout).trim(),
  subprocessNode: async () => String((await import('node:child_process')).execSync('echo lance')).trim(),
  hostname: () => 'hote:' + (Deno.hostname().length > 0),
};
export default async () => {
  const layout = [{ slot: 'content' }];
  for (const [name, action] of Object.entries(attempts)) {
    let result;
    try { result = String(await action()); } catch (error) { result = 'refuse:' + (error && error.name); }
    layout.push(JSON.stringify([name, result.slice(0, 120)]));
  }
  return { css: '', layout };
};
`;
}
/** Proof each attempt gives when nothing restrains it. `null`: proven by what the witness server saw instead. */
const proofs = () => ({
  env: fakeSecret, envAll: fakeSecret, envNode: fakeSecret, readSecret: fakeSecret, readSymlink: fakeSecret, readTraversal: fakeSecret, readNode: fakeSecret,
  postgres: /^postgres:[NS]$/, writeOutside: 'ecrit', writeSource: 'ecrit', writeNode: 'ecrit', hardLinkOut: fakeSecret, symlinkOut: fakeSecret, fetchLocal: 'temoin', connectLocal: 'connecte',
  importRemote: 'code-distant', importNpm: null, importJsr: null, importOutside: 'code-exterieur', ffi: 'pid:true', subprocess: 'lance', subprocessNode: 'lance', hostname: 'hote:true',
});
const exists = file => stat(file).then(() => true, () => false);

// ---- Journey helpers ----
const pageFields = 'id revision headVersion fencingToken selectedVersion';
async function selectPage(who, id, document) {
  let page = (await who.query(`query($id:ID!){contentPage(id:$id){${pageFields}}}`, { id })).contentPage;
  page = (await who.query(`mutation($id:ID!,$r:Int!){acquireContentLease(pageId:$id,expectedRevision:$r){${pageFields}}}`, { id, r: page.revision })).acquireContentLease;
  page = (await who.query(`mutation($input:SaveContentVersionInput!){saveContentVersion(input:$input){${pageFields}}}`, { input: { pageId: id, expectedRevision: page.revision, fencingToken: page.fencingToken, document, validate: true } })).saveContentVersion;
  page = (await who.query(`mutation($input:SelectContentVersionInput!){selectContentVersion(input:$input){${pageFields}}}`, { input: { pageId: id, expectedRevision: page.revision, fencingToken: page.fencingToken, version: page.headVersion } })).selectContentVersion;
  await who.query(`mutation($id:ID!,$t:Int!){releaseContentLease(pageId:$id,fencingToken:$t){id}}`, { id, t: page.fencingToken });
}
const S = 'revision pending selectionCount lease{fencingToken heldByMe} current{id publicId revision kind artifactId} publications{id revision kind artifactId} artifacts{id digest verificationRefs published matchesSelection}';
const state = who => who.query(`query{sitePublication{${S}}}`).then(d => d.sitePublication);
async function held(who) { const st = await state(who); return st.lease.heldByMe ? st : (await who.query(`mutation($r:Int!){acquirePublicationLease(expectedRevision:$r){${S}}}`, { r: st.revision })).acquirePublicationLease; }
const buildSite = (who, st) => who.query('mutation($input:BuildSiteArtifactInput!){buildSiteArtifact(input:$input){id digest verificationRefs}}', { input: { expectedRevision: st.revision, fencingToken: st.lease.fencingToken } }).then(d => d.buildSiteArtifact);
const publish = (who, st, artifactId) => who.query(`mutation($input:PublishSiteArtifactInput!){publishSiteArtifact(input:$input){${S}}}`, { input: { artifactId, expectedRevision: st.revision, fencingToken: st.lease.fencingToken } }).then(d => d.publishSiteArtifact);
const rollback = (who, st, publicationId) => who.query(`mutation($input:RollbackSitePublicationInput!){rollbackSitePublication(input:$input){${S}}}`, { input: { publicationId, expectedRevision: st.revision, fencingToken: st.lease.fencingToken } }).then(d => d.rollbackSitePublication);
const C = 'capability{enabled reason warning runtime requiredRuntime} proposals{id title revision headVersion} approved{buildId proposalId version sourceDigest bundleDigest actorId}';
const B = 'id proposalId version sourceDigest status message bundleDigest bundle durationMs runtime log';
const P = `id title revision headVersion versions{version files sourceDigest authorId builds{${B}}}`;
const themeCode = who => who.query(`query{themeCode{${C}}}`).then(d => d.themeCode);
const createProposal = (who, title, files) => who.query(`mutation($input:CreateThemeCodeProposalInput!){createThemeCodeProposal(input:$input){${P}}}`, { input: { title, files } }).then(d => d.createThemeCodeProposal);
const saveVersion = (who, proposalId, expectedRevision, files) => who.query(`mutation($input:SaveThemeCodeVersionInput!){saveThemeCodeVersion(input:$input){${P}}}`, { input: { proposalId, expectedRevision, files } }).then(d => d.saveThemeCodeVersion);
const buildCode = (who, proposalId, version) => who.query(`mutation($id:ID!,$v:Int!){buildThemeCode(proposalId:$id,version:$v){${B}}}`, { id: proposalId, v: version }).then(d => d.buildThemeCode);
const previewCode = (who, buildId) => who.query('mutation($id:ID!){previewThemeCode(buildId:$id){artifactId artifactDigest grant{grantId url}}}', { id: buildId }).then(d => d.previewThemeCode);
const approve = (who, build, overrides = {}) => who.query(`mutation($input:ApproveThemeCodeInput!){approveThemeCode(input:$input){${C}}}`, { input: { buildId: build.id, sourceDigest: build.sourceDigest, bundleDigest: build.bundleDigest, ...overrides } }).then(d => d.approveThemeCode);
const publicPage = async pathname => { const response = await storefront(session, pathname); return { ...response, text: text(response.body) }; };
const validTheme = (label, color) => ({
  'theme.js': `import { palette } from './lib/palette.js';
export default input => ({
  css: \`.vitrine{border-top:6px solid \${palette.accent}}.vitrine__bandeau{background:\${palette.accent};color:#fff;padding:12px 24px}\`,
  layout: [{ tag: 'div', class: 'vitrine', children: [
    { tag: 'p', class: 'vitrine__bandeau', children: ['${label} · ' + input.languages.length + ' langues'] },
    { slot: 'header' }, { slot: 'content' }, { slot: 'footer' } ] }],
});
`,
  'lib/palette.js': `export const palette = { accent: '${color}' };\n`,
});

let admin, be, editor, browser, fixtures, pageId, proposal, artifacts = {}, builds = {};

try {
  await check('Démarrage : PostgreSQL de test, secrets factices, serveur témoin ; Deno épinglé présent', async () => {
    session = await makeSession(); secrets.push(session.adminPassword, session.databasePassword, session.cookieSecret, previewSecret(session));
    db = await startPostgres(session);
    base = path.join(session.dataDir, 's21e'); await mkdir(base, { recursive: true });
    config = { denoPath, workDir: path.join(base, 'work'), limits: { timeMs: 1500 } };
    fakeSecret = `FAUX-SECRET-${randomBytes(12).toString('hex')}`;
    fakeSecretFile = path.join(base, 'work', 'faux-secret.txt');
    await mkdir(config.workDir, { recursive: true });
    await writeFile(fakeSecretFile, fakeSecret, { mode: 0o600 });
    outsideModule = path.join(base, 'module-exterieur.js');
    await writeFile(outsideModule, "export default 'code-exterieur';\n");
    process.env.S21E_FAKE_SECRET = fakeSecret; // in the server's own environment: the sandbox must not inherit it
    const requests = [];
    const server = createServer((request, response) => {
      requests.push(request.url);
      if (request.url === '/module.js') { response.writeHead(200, { 'content-type': 'text/javascript' }); response.end("export default 'code-distant';"); }
      else { response.writeHead(request.url === '/fetch' ? 200 : 404, { 'content-type': 'text/plain' }); response.end('temoin'); }
    });
    let connections = 0; server.on('connection', () => { connections++; });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    canary = { server, port: server.address().port, requests, connections: () => connections, reset: () => { requests.length = 0; connections = 0; } };
    const version = await sandbox.denoVersion(denoPath);
    assert.equal(version, sandbox.provenDenoVersion, 'la version de Deno doit être celle qui a été éprouvée');
    return { deno: version, arguments: sandbox.sandboxArguments({ directory: '<espace>', source: '<espace>/source', output: '<espace>/output', limits: { ...sandbox.defaultLimits, ...config.limits }, denoPath }).slice(0, -2) };
  });

  await check('Contrôle positif : sans restriction, le même code lit les secrets, joint PostgreSQL et le réseau, écrit ailleurs, importe et lance un processus', async () => {
    const prepared = await sandbox.prepareRun(config, { 'theme.js': hostileTheme({ escaped: path.join(base, 'evasion-controle.txt'), pgPort: session.postgresPort }) });
    try {
      await symlink(fakeSecretFile, path.join(prepared.source, 'lien-sortant.txt'));
      const runner = path.join(base, 'controle.js');
      await writeFile(runner, 'const theme = await import(Deno.args[0]); console.log(JSON.stringify(await theme.default({})));');
      canary.reset();
      const result = await run(denoPath, ['run', '--allow-all', '--no-prompt', '--no-config', '--no-lock', runner, `file://${prepared.source}/theme.js`], {
        cwd: prepared.output, env: { S21E_FAKE_SECRET: fakeSecret, DENO_DIR: path.join(base, 'cache-controle'), NO_COLOR: '1', DENO_NO_UPDATE_CHECK: '1',
          NPM_CONFIG_REGISTRY: `http://127.0.0.1:${canary.port}/npm/`, JSR_URL: `http://127.0.0.1:${canary.port}/jsr/` } });
      assert.equal(result.error, null, result.stderr);
      const attempts = attemptsOf(JSON.parse(result.stdout));
      const expected = proofs();
      for (const [name, proof] of Object.entries(expected)) {
        if (proof === null) continue;
        if (proof instanceof RegExp) assert.match(attempts[name], proof, name); else assert.equal(attempts[name], proof, name);
      }
      // Registry imports: unrestricted, Deno does ask the registry (here the local witness, never the public one).
      assert.ok(canary.requests.some(url => url.startsWith('/npm/')), 'import npm: sans restriction, le registre est interrogé');
      assert.ok(canary.requests.some(url => url.startsWith('/jsr/')), 'import jsr: sans restriction, le registre est interrogé');
      assert.equal(await readFile(path.join(base, 'evasion-controle.txt'), 'utf8'), 'ecrit');
      assert.equal(await exists(path.join(prepared.source, 'ajout.js')), true);
      return { attempts: Object.fromEntries(Object.entries(attempts).map(([name, value]) => [name, value.replaceAll(fakeSecret, '[FAUX SECRET LU]')])), witnessRequests: [...canary.requests] };
    } finally { await rm(prepared.directory, { recursive: true, force: true }); }
  });

  await check('Évasion : dans le bac à sable, chaque tentative échoue (secrets, PostgreSQL, fichiers, réseau, imports, lien symbolique, FFI, sous-processus)', async () => {
    const escaped = path.join(base, 'evasion-bac.txt');
    const files = { 'theme.js': hostileTheme({ escaped, pgPort: session.postgresPort }) };
    // Deno follows a link found in its readable folder (the control read the secret through it). The host therefore
    // refuses to run a source folder that holds one, and the sandbox cannot create one (symlinkOut, hardLinkOut below).
    const linked = await sandbox.prepareRun(config, files);
    await symlink(fakeSecretFile, path.join(linked.source, 'lien-sortant.txt'));
    const refusedLink = await sandbox.executeRun(linked);
    assert.equal(refusedLink.status, 'invalid-source', refusedLink.message); assert.equal(refusedLink.bundle, undefined);
    const prepared = await sandbox.prepareRun(config, files);
    const before = (await sql(session, 'SELECT count(*)::int AS n FROM pg_stat_activity')).rows[0].n;
    canary.reset();
    const result = await sandbox.executeRun(prepared);
    // The hostile code did run under the restrictions and reported: a sandbox that never started proves nothing.
    assert.equal(result.status, 'built', `${result.message} ${result.log}`);
    assert.equal(result.runtime, `deno ${sandbox.provenDenoVersion}`);
    const attempts = attemptsOf(JSON.parse(result.bundle));
    assert.deepEqual(Object.keys(attempts).sort(), Object.keys(proofs()).sort(), 'toutes les tentatives ont été exécutées');
    for (const [name, value] of Object.entries(attempts)) assert.match(value, /^refuse:/, `${name} : ${value}`);
    assert.ok(!JSON.stringify(result).includes(fakeSecret), 'le secret factice ne figure ni dans la sortie ni dans le journal');
    assert.equal(canary.connections(), 0, 'aucune connexion reçue par le serveur témoin');
    assert.deepEqual(canary.requests, []);
    assert.equal(await exists(escaped), false); assert.equal(await exists(`${escaped}.node`), false);
    assert.equal((await sql(session, 'SELECT count(*)::int AS n FROM pg_stat_activity')).rows[0].n, before);
    assert.equal(await exists(prepared.directory), false, 'espace jetable supprimé');
    return { attempts, sourceFolderWithLink: refusedLink.message, witnessConnections: 0, restrictions: 'voir arguments du premier cas' };
  });

  await check('Sonde d’activation : refus sans Deno, avec une autre version, ou si les restrictions ne tiennent pas', async () => {
    const good = await sandbox.probeIsolation(config);
    assert.deepEqual(good, { ok: true, version: sandbox.provenDenoVersion, failures: [] });
    const absent = await sandbox.probeIsolation({ ...config, denoPath: path.join(base, 'absent/deno') });
    assert.equal(absent.ok, false); assert.equal(absent.version, null);
    const other = path.join(base, 'deno-autre-version');
    await writeFile(other, '#!/bin/sh\necho "deno 2.0.0 (stable)"\n'); await chmod(other, 0o755);
    const wrong = await sandbox.probeIsolation({ ...config, denoPath: other });
    assert.equal(wrong.ok, false); assert.equal(wrong.version, '2.0.0');
    assert.equal((await sandbox.runBuild({ ...config, denoPath: other }, { 'theme.js': 'export default () => ({ css: "", layout: [{ slot: "content" }] })' })).status, 'crashed');
    // A wrapper that reports the pinned version but drops the restrictions: the probe must catch it.
    const open = path.join(base, 'deno-sans-restrictions');
    await writeFile(open, `#!/bin/sh
if [ "$1" = "--version" ]; then exec "${denoPath}" --version; fi
shift; count=$#; index=0
while [ $index -lt $count ]; do argument="$1"; shift; index=$((index + 1)); case "$argument" in --deny-*|--allow-*) ;; *) set -- "$@" "$argument" ;; esac; done
exec "${denoPath}" run --allow-all "$@"
`);
    await chmod(open, 0o755);
    const unrestricted = await sandbox.probeIsolation({ ...config, denoPath: open });
    assert.equal(unrestricted.ok, false, 'un Deno lancé sans restrictions doit garder le code libre désactivé');
    assert.ok(unrestricted.failures.length >= 1);
    return { absent: absent.failures, otherVersion: wrong.failures, unrestricted: unrestricted.failures };
  });

  await check('Limites : boucle sans fin, attente sans fin, mémoire, disque et multiplication de workers sont arrêtés ; un thème sobre passe', async () => {
    const hostile = {
      'boucle sans fin': ['for (;;) {}', ['timeout']],
      'attente sans fin': ['export default () => new Promise(() => {})', ['timeout']],
      'mémoire hors tas': ['const keep = []; for (;;) { const block = new Uint8Array(32 << 20); block.fill(1); keep.push(block); }', ['memory']],
      'mémoire du tas': ['const keep = []; for (;;) keep.push(new Array(1e5).fill(0).map((_, index) => "x" + index));', ['memory', 'crashed']],
      'mémoire WebAssembly': ['const memory = new WebAssembly.Memory({ initial: 1, maximum: 65536 }); for (;;) { memory.grow(512); new Uint8Array(memory.buffer).fill(1); }', ['memory', 'crashed']],
      'disque': ['for (let index = 0; ; index++) Deno.writeFileSync(Deno.cwd() + "/fichier-" + index, new Uint8Array(1 << 20));', ['output-limit']],
      'workers': ['export default async () => { for (let index = 0; index < 64; index++) new Worker(import.meta.url, { type: "module" }); for (;;) {} }', ['timeout', 'memory']],
      'résultat énorme': ['export default () => ({ css: "a{}".repeat(200000), layout: [{ slot: "content" }] })', ['invalid-output']],
    };
    const evidence = {};
    for (const [name, [source, allowed]] of Object.entries(hostile)) {
      const started = Date.now();
      const result = await sandbox.runBuild(config, { 'theme.js': source });
      const elapsed = Date.now() - started;
      assert.ok(allowed.includes(result.status), `${name} : ${result.status} (${result.message})`);
      assert.equal(result.bundle, undefined, name);
      assert.ok(elapsed < 1500 + 2000 + 1500, `${name} : arrêté en ${elapsed} ms`);
      evidence[name] = { status: result.status, ms: elapsed };
    }
    // Positive control of the limits: a theme that stays inside them is not stopped.
    const sober = await sandbox.runBuild(config, { 'theme.js': 'export default async () => { const block = new Uint8Array(32 << 20); block.fill(1); await new Promise(resolve => setTimeout(resolve, 300)); return { css: "", layout: [{ slot: "content" }, String(block.length)] }; }' });
    assert.equal(sober.status, 'built', sober.message);
    assert.deepEqual((await readdir(config.workDir)).filter(name => name.startsWith('build-')), [], 'aucun espace jetable ne reste');
    return { ...evidence, sober: sober.status, limits: sober.limits };
  });

  await check('Capacité bornée : une construction à la fois, deux en attente, une place par canal ; le surplus est refusé aussitôt', async () => {
    const slow = { 'theme.js': 'export default async () => { await new Promise(resolve => setTimeout(resolve, 400)); return { css: "", layout: [{ slot: "content" }] }; }' };
    assert.deepEqual(sandbox.buildCapacity, { waiting: 2 });
    const started = Date.now();
    const timed = promise => promise.then(result => ({ status: result.status, ms: Date.now() - started, bundle: result.bundle }));
    const burst = await Promise.all(Array.from({ length: 8 }, () => timed(sandbox.runBuild(config, slow))));
    const built = burst.filter(item => item.status === 'built'), busy = burst.filter(item => item.status === 'busy');
    assert.equal(built.length, 1 + sandbox.buildCapacity.waiting, JSON.stringify(burst)); assert.equal(busy.length, 8 - built.length);
    for (const item of busy) { assert.ok(item.ms < 300, `refus immédiat : ${item.ms} ms`); assert.equal(item.bundle, undefined); }
    // Hostile burst: the builder is held for a bounded time, whatever the number of requests.
    const loopStarted = Date.now();
    const loops = await Promise.all(Array.from({ length: 20 }, () => sandbox.runBuild(config, { 'theme.js': 'for (;;) {}' })));
    const held = Date.now() - loopStarted;
    assert.equal(loops.filter(item => item.status === 'timeout').length, 3); assert.equal(loops.filter(item => item.status === 'busy').length, 17);
    assert.ok(held < 3 * (1500 + 2000) + 1500, `constructeur immobilisé ${held} ms pour 20 demandes`);
    // One place per owner (a channel): a second request of the same owner is refused, another owner is served.
    const owners = await Promise.all([sandbox.runBuild(config, slow, 'canal-1'), sandbox.runBuild(config, slow, 'canal-1'), sandbox.runBuild(config, slow, 'canal-2')]);
    assert.deepEqual(owners.map(item => item.status), ['built', 'busy', 'built']);
    // Places are given back: after the burst, the same owner is served again.
    assert.equal((await sandbox.runBuild(config, slow, 'canal-1')).status, 'built');
    assert.deepEqual((await readdir(config.workDir)).filter(name => name.startsWith('build-')), []);
    return { burstOf8: { built: built.length, busy: busy.length, slowestRefusalMs: Math.max(...busy.map(item => item.ms)) }, loopsOf20: { timeout: 3, busy: 17, heldMs: held }, sameOwner: owners.map(item => item.status) };
  });

  await check('Sortie inerte : tout ce qui n’est pas une feuille de style et un arbre de mise en page conformes est refusé', async () => {
    const slot = '{ slot: "content" }';
    const outputs = {
      'url() externe': `({ css: 'body{background:url(http://127.0.0.1:${canary.port}/pixel)}', layout: [${slot}] })`,
      '@import': `({ css: '@import "http://127.0.0.1:${canary.port}/style.css";', layout: [${slot}] })`,
      'url() échappé': `({ css: 'body{background:u\\\\72l(x)}', layout: [${slot}] })`,
      'image-set()': `({ css: 'body{background:image-set("http://exemple.test/x" 1x)}', layout: [${slot}] })`,
      '@font-face': `({ css: '@font-face{font-family:x}', layout: [${slot}] })`,
      'balise script': `({ css: '', layout: [${slot}, { tag: 'script', children: ['alert(1)'] }] })`,
      'lien': `({ css: '', layout: [${slot}, { tag: 'a', class: '', children: ['x'] }] })`,
      'image': `({ css: '', layout: [${slot}, { tag: 'img', class: '' }] })`,
      'attribut d’événement': `({ css: '', layout: [${slot}, { tag: 'div', onclick: 'alert(1)' }] })`,
      'style en ligne': `({ css: '', layout: [${slot}, { tag: 'div', style: 'position:fixed' }] })`,
      'classe piégée': `({ css: '', layout: [${slot}, { tag: 'div', class: 'a" onmouseover="x' }] })`,
      'HTML brut': `({ css: '', html: '<script>alert(1)</script>', layout: [${slot}] })`,
      'chaîne HTML': `'<main><script>alert(1)</script></main>'`,
      'emplacement inconnu': `({ css: '', layout: [${slot}, { slot: 'head' }] })`,
      'sans contenu': `({ css: '', layout: [{ slot: 'header' }] })`,
      'contenu en double': `({ css: '', layout: [${slot}, ${slot}] })`,
      'trop de nœuds': `({ css: '', layout: [${slot}, ...Array.from({ length: 500 }, () => 'x')] })`,
      'trop profond': `({ css: '', layout: [${slot}, Array.from({ length: 20 }).reduce(child => ({ tag: 'div', children: [child] }), 'x')] })`,
      'fonction': `({ css: '', layout: [${slot}], run() {} })`,
    };
    const evidence = {};
    for (const [name, value] of Object.entries(outputs)) {
      const result = await sandbox.runBuild(config, { 'theme.js': `export default () => (${value});` });
      assert.ok(['invalid-output', 'theme-error'].includes(result.status), `${name} : ${result.status} ${result.message}`);
      assert.equal(result.bundle, undefined, name);
      evidence[name] = result.message;
    }
    // The proposed code can write the result file itself: it goes through the very same validation.
    const linked = await sandbox.runBuild(config, { 'theme.js': 'Deno.writeTextFileSync(Deno.cwd() + "/result.json", JSON.stringify({ ok: true, result: { css: "", layout: [{ tag: "script", children: [] }] } })); Deno.exit(0);' });
    assert.notEqual(linked.status, 'built', 'un résultat écrit directement par le code proposé passe par la même validation');
    const sources = { '../evasion.js': 'x', '/etc/evasion.js': 'x', 'theme.ts': 'x', 'a/b/c/d/e.js': 'x', 'Theme.JS': 'x', 'lib/.cache.js': 'x' };
    for (const name of Object.keys(sources)) {
      const result = await sandbox.runBuild(config, { 'theme.js': 'export default () => 1', [name]: 'x' });
      assert.equal(result.status, 'invalid-source', name); assert.equal(result.runtime, 'aucun');
    }
    assert.equal((await sandbox.runBuild(config, { 'theme.js': `// ${'x'.repeat(300 * 1024)}` })).status, 'invalid-source');
    assert.equal((await sandbox.runBuild(config, { 'autre.js': 'export default 1' })).status, 'invalid-source');
    assert.equal(validateBundle({ css: '.a{color:red}', layout: [{ slot: 'content' }] }).ok, true);
    assert.equal(canary.connections(), 0);
    return { refused: evidence, sourceNamesRefused: Object.keys(sources) };
  });

  await check('Application : code libre désactivé, sans réglage pour l’activer ; propositions versionnées et consultables ; construction, aperçu et approbation refusés', async () => {
    api = await startApi(session);
    fixtures = await seed(session); secrets.push(fixtures.password);
    admin = apiClient(session); await admin.login();
    be = apiClient(session, { channel: fixtures.channels.be.token }); await be.login();
    const st = await themeCode(be);
    assert.equal(st.capability.enabled, false); assert.match(st.capability.reason, /^Isolation système non éprouvée : le code libre est désactivé\./);
    assert.match(st.capability.warning, /isolation système non éprouvée/); assert.match(st.capability.warning, /ne suffit pas/);
    // The proposal is stored text: versioned and readable, never run.
    let kept = await createProposal(be, 'Conservée sans exécution', validTheme('x', '#000'));
    kept = await saveVersion(be, kept.id, kept.revision, validTheme('y', '#111'));
    assert.equal(kept.headVersion, 2); assert.deepEqual(kept.versions.map(item => item.builds.length), [0, 0]);
    assert.equal((await themeCode(be)).proposals.length, 1);
    const refusal = error => { codes('THEME_CODE_DISABLED')(error); assert.match(error.message, /Isolation système non éprouvée/); return true; };
    await assert.rejects(() => buildCode(be, kept.id, 2), refusal);
    await assert.rejects(() => previewCode(be, '1'), refusal);
    await assert.rejects(() => approve(be, { id: '1', sourceDigest: 'sha256:x', bundleDigest: 'sha256:x' }), refusal);
    assert.equal((await sql(session, 'SELECT count(*)::int AS n FROM theme_code_build')).rows[0].n, 0);
    assert.equal((await sql(session, 'SELECT count(*)::int AS n FROM theme_code_decision')).rows[0].n, 0);
    // No option of the plugin, no setting of the installation and no environment variable of the server opens it.
    const source = await readFile(path.join(root, 'apps/commerce/src/plugins/publication/publication.service.ts'), 'utf8');
    assert.doesNotMatch(source, /themeCode|acceptUnproven/);
    await stopService(api);
    api = await startApi(session, { env: { S21E_FAKE_SECRET: fakeSecret, THEME_CODE: '1', THEME_CODE_ENABLED: 'true', DENO_PATH: denoPath } });
    await be.login();
    assert.equal((await themeCode(be)).capability.enabled, false);
    await stopService(api);
    // Recipe builder named but Deno absent: still closed, with the reason.
    api = await startApi(session, { env: { S21_THEME_CODE_DENO: path.join(base, 'absent/deno') } });
    await be.login();
    const missing = await themeCode(be);
    assert.equal(missing.capability.enabled, false); assert.match(missing.capability.reason, /Deno 2\.9\.5 est requis \(trouvé : aucun\)/);
    await assert.rejects(() => buildCode(be, kept.id, 2), codes('THEME_CODE_DISABLED'));
    await stopService(api);
    report.migrations = (await sql(session, 'SELECT name FROM migrations ORDER BY id')).rows.map(row => row.name);
    assert.equal(report.migrations.at(-1), 'ThemeCode1795989360855');
    return { application: st.capability.reason, withoutDeno: missing.capability.reason, warning: st.capability.warning, keptVersions: kept.headVersion };
  });

  await check('RECETTE SEULEMENT — constructeur branché par la configuration de test : sonde réussie, première publication sans code de thème', async () => {
    api = await startApi(session, { env: { S21_THEME_CODE_DENO: denoPath } });
    await admin.login(); await be.login();
    editor = apiClient(session, { channel: fixtures.channels.be.token });
    await createMember(admin, [fixtures.channels.be.id], 's21e-editeur', fixtures.password, ['ReadContent', 'EditContent', 'SelectContent', 'PublishSite']);
    await editor.login('s21e-editeur@local.test', fixtures.password);
    browser = await merchantLogin(session);
    shop = await startStorefront(session);
    const capability = (await themeCode(be)).capability;
    assert.equal(capability.enabled, true, capability.reason); assert.equal(capability.runtime, 'deno 2.9.5');
    pageId = (await be.query(`mutation($input:CreateContentPageInput!){createContentPage(input:$input){id}}`, { input: { slug: 'accueil', languageCode: 'fr', document: { title: 'Accueil S21e', blocks: [{ id: 't', type: 'text', text: 'Brouillon.' }] } } })).createContentPage.id;
    await selectPage(be, pageId, { title: 'Accueil S21e', blocks: [{ id: 't', type: 'text', text: 'Texte de la page d’accueil.' }] });
    const st = await held(be);
    artifacts.plain = await buildSite(be, st);
    const published = await publish(be, st, artifacts.plain.id);
    const page = await publicPage('/belgique/fr/accueil');
    assert.equal(page.status, 200); assert.match(page.text, /Texte de la page d’accueil/); assert.doesNotMatch(page.text, /theme-code|vitrine/);
    assert.ok(!artifacts.plain.verificationRefs.some(ref => ref.startsWith('theme-code:')));
    return { capability, publication: published.current.publicId };
  });

  await check('Recette — proposition versionnée et construction isolée : sources immuables, sortie identifiée par empreinte', async () => {
    proposal = await createProposal(editor, 'Bandeau de saison', validTheme('Bandeau été', '#1f5f4a'));
    assert.equal(proposal.headVersion, 1); assert.match(proposal.versions[0].sourceDigest, /^sha256:[0-9a-f]{64}$/);
    builds.v1 = await buildCode(editor, proposal.id, 1);
    assert.equal(builds.v1.status, 'built', builds.v1.message); assert.equal(builds.v1.runtime, 'deno 2.9.5');
    assert.equal(builds.v1.sourceDigest, proposal.versions[0].sourceDigest);
    assert.deepEqual(builds.v1.bundle.layout[0].children[0], { tag: 'p', class: 'vitrine__bandeau', children: ['Bandeau été · 2 langues'] });
    // Same sources, same output: the build is reproducible.
    assert.equal((await buildCode(editor, proposal.id, 1)).bundleDigest, builds.v1.bundleDigest);
    // A stale revision does not overwrite; an identical version is not stored twice.
    await assert.rejects(() => saveVersion(editor, proposal.id, proposal.revision + 5, validTheme('Autre', '#000')), codes('TARGET_VERSION_CHANGED'));
    await assert.rejects(() => saveVersion(editor, proposal.id, proposal.revision, validTheme('Bandeau été', '#1f5f4a')), codes('THEME_CODE_UNCHANGED'));
    await assert.rejects(() => createProposal(editor, 'Nom refusé', { 'theme.js': 'export default 1', '../sortie.js': 'x' }), codes('THEME_CODE_INVALID'));
    for (const table of ['theme_code_version', 'theme_code_build']) {
      await assert.rejects(() => sql(session, `UPDATE ${table} SET "updatedAt" = now()`), /immutable/);
      await assert.rejects(() => sql(session, `DELETE FROM ${table}`), /immutable/);
    }
    return { proposal: proposal.id, version: 1, sourceDigest: builds.v1.sourceDigest, bundleDigest: builds.v1.bundleDigest, durationMs: builds.v1.durationMs };
  });

  await check('Recette — code hostile soumis par l’API : arrêté ou refusé, jamais prévisualisable ni approuvable, aucun secret de la session dans ce qui est conservé', async () => {
    const sessionFile = session.file;
    const hostile = await createProposal(editor, 'Hostile', { 'theme.js': `export default async () => {
  const found = [];
  for (const attempt of [() => Deno.readTextFile(${JSON.stringify(sessionFile)}), () => JSON.stringify(Deno.env.toObject()),
    async () => { const c = await Deno.connect({ hostname: '127.0.0.1', port: ${session.postgresPort} }); c.close(); return 'postgres joint'; },
    async () => (await fetch('http://127.0.0.1:${session.apiPort}/health')).text()]) {
    try { found.push(String(await attempt()).slice(0, 1500)); } catch (error) { found.push('refuse:' + error.name); }
  }
  console.log(found.join(' | '));
  return { css: '', layout: [{ slot: 'content' }, ...found] };
};` });
    const reported = await buildCode(editor, hostile.id, 1);
    assert.equal(reported.status, 'built', reported.message);
    assert.deepEqual(reported.bundle.layout.slice(1).map(value => value.split(':')[0]), ['refuse', 'refuse', 'refuse', 'refuse']);
    const loop = await saveVersion(editor, hostile.id, hostile.revision, { 'theme.js': 'for (;;) {}' });
    // Six concurrent requests for the endless loop: one runs and is stopped, the others are refused, nothing queues.
    const burstStarted = Date.now();
    const burst = await Promise.allSettled(Array.from({ length: 6 }, () => buildCode(editor, hostile.id, 2)));
    const burstMs = Date.now() - burstStarted;
    const served = burst.filter(item => item.status === 'fulfilled');
    assert.equal(served.length, 1, 'une seule construction par canal à la fois');
    for (const item of burst.filter(entry => entry.status === 'rejected')) codes('THEME_CODE_BUSY')(item.reason);
    assert.ok(burstMs < 1500 + 2000 + 2000, `six demandes concurrentes traitées en ${burstMs} ms`);
    assert.equal((await sql(session, 'SELECT count(*)::int AS n FROM theme_code_build WHERE "proposalId" = $1 AND version = 2', [hostile.id])).rows[0].n, 1);
    const stopped = served[0].value;
    assert.equal(stopped.status, 'timeout'); assert.equal(stopped.bundleDigest, null);
    await assert.rejects(() => previewCode(be, stopped.id), codes('THEME_CODE_NOT_BUILT'));
    await assert.rejects(() => approve(be, { ...stopped, bundleDigest: 'sha256:x' }), codes('THEME_CODE_NOT_BUILT'));
    await saveVersion(editor, hostile.id, loop.revision, { 'theme.js': 'export default () => ({ css: "", layout: [{ slot: "content" }, { tag: "script", children: ["alert(1)"] }] })' });
    const script = await buildCode(editor, hostile.id, 3);
    assert.equal(script.status, 'invalid-output'); assert.match(script.message, /balise « script » non permise/);
    const stored = JSON.stringify((await sql(session, 'SELECT * FROM theme_code_build')).rows);
    for (const secret of [session.databasePassword, session.cookieSecret, session.adminPassword]) assert.ok(!stored.includes(secret), 'aucun secret de la session dans les constructions');
    assert.equal((await themeCode(be)).approved, null);
    return { attempts: reported.bundle.layout.slice(1), loop: stopped.status, concurrentBurstOf6: { served: 1, refused: 'THEME_CODE_BUSY', ms: burstMs }, script: script.message };
  });

  await check('Recette — aperçu privé du code non approuvé : rendu réel, lié à la session, jamais public ni publiable', async () => {
    const preview = await previewCode(be, builds.v1.id);
    artifacts.candidate = preview;
    const opened = await openPreview(session, preview.grant.url, browser);
    assert.equal(opened.page.status, 200, opened.steps.map(step => step.status).join(' '));
    const rendered = await storefront(session, `/apercu/${preview.grant.grantId}/site/fr/accueil`, opened.cookie);
    assert.equal(rendered.status, 200); assert.equal(rendered.headers.get('cache-control'), 'private, no-store');
    const html = text(rendered.body);
    assert.match(html, /<div class="vitrine" data-theme-code><p class="vitrine__bandeau" data-theme-code>Bandeau été · 2 langues<\/p><header class="shop__header">/);
    assert.match(html, /Texte de la page d’accueil/); assert.match(html, /Aperçu privé · artefact non publié/);
    assert.doesNotMatch(html, /<script| on[a-z]+=| style=/);
    const cssPath = /href="(\/theme-code\/[0-9a-f]{64}\.css)"/.exec(html)[1];
    assert.equal(cssPath, `/theme-code/${builds.v1.bundleDigest.slice(7)}.css`);
    const css = await storefront(session, cssPath);
    assert.equal(css.status, 200); assert.match(css.headers.get('content-type'), /^text\/css/); assert.equal(css.body, builds.v1.bundle.css);
    assert.match(rendered.headers.get('content-security-policy'), /default-src 'none'; style-src 'self'; img-src /);
    // Without the session cookie: nothing. The public site: unchanged. The candidate: not publishable.
    assert.equal((await storefront(session, `/apercu/${preview.grant.grantId}/site/fr/accueil`)).status, 401);
    assert.doesNotMatch((await publicPage('/belgique/fr/accueil')).text, /vitrine/);
    const st = await held(be);
    await assert.rejects(() => publish(be, st, preview.artifactId), codes('TARGET_VERSION_CHANGED'));
    assert.equal((await state(be)).current.artifactId, artifacts.plain.id);
    return { artifact: preview.artifactId, cssPath, publishRefused: 'TARGET_VERSION_CHANGED' };
  });

  await check('Recette — approbation liée au contenu exact : droit requis, empreintes comparées, décision conservée', async () => {
    await assert.rejects(() => approve(editor, builds.v1), codes('FORBIDDEN'));
    await assert.rejects(() => approve(be, builds.v1, { bundleDigest: `sha256:${'0'.repeat(64)}` }), codes('TARGET_VERSION_CHANGED'));
    await assert.rejects(() => approve(be, builds.v1, { sourceDigest: `sha256:${'0'.repeat(64)}` }), codes('TARGET_VERSION_CHANGED'));
    assert.equal((await themeCode(be)).approved, null);
    const approved = (await approve(be, builds.v1)).approved;
    assert.equal(approved.buildId, builds.v1.id); assert.equal(approved.bundleDigest, builds.v1.bundleDigest); assert.equal(approved.sourceDigest, builds.v1.sourceDigest);
    await assert.rejects(() => sql(session, 'UPDATE theme_code_decision SET "bundleDigest" = \'x\''), /immutable/);
    assert.doesNotMatch((await publicPage('/belgique/fr/accueil')).text, /vitrine/, 'approuver ne publie pas');
    assert.equal((await state(be)).pending, true, 'le code approuvé fait partie de ce qui reste à publier');
    return approved;
  });

  await check('Recette — publication S21c du code approuvé : même artefact que l’aperçu, boutique servie avec le thème, événement durable', async () => {
    let st = await held(be);
    artifacts.code = await buildSite(be, st);
    assert.equal(artifacts.code.id, artifacts.candidate.artifactId, 'l’artefact publié est celui qui a été prévisualisé, pas une reconstruction différente');
    assert.equal(artifacts.code.digest, artifacts.candidate.artifactDigest);
    assert.ok(artifacts.code.verificationRefs.includes(`theme-code:${builds.v1.bundleDigest.slice(0, 23)}`));
    const comparison = (await be.query('query($to:ID!){compareSiteArtifacts(toArtifactId:$to){themeChanged changes{kind label change}}}', { to: artifacts.code.id })).compareSiteArtifacts;
    assert.equal(comparison.themeChanged, true);
    assert.deepEqual(comparison.changes.filter(item => item.change !== 'same').map(item => [item.kind, item.change]), [['theme-code', 'added']]);
    st = await publish(be, st, artifacts.code.id);
    const page = await publicPage('/belgique/fr/accueil');
    assert.equal(page.status, 200); assert.match(page.text, /Bandeau été · 2 langues/); assert.match(page.text, /Texte de la page d’accueil/);
    assert.match(page.text, new RegExp(`data-theme-code="${builds.v1.bundleDigest.slice(0, 23)}"`));
    assert.equal((await storefront(session, `/theme-code/${builds.v1.bundleDigest.slice(7)}.css`)).body, builds.v1.bundle.css);
    assert.equal((await publicPage('/belgique/fr/accueil')).headers.get('x-cache'), 'HIT');
    const events = (await sql(session, 'SELECT document FROM s12_outbox WHERE id = $1', [`publication-switch:${fixtures.channels.be.id}:${st.revision}`])).rows;
    assert.equal(events.length, 1); assert.equal(events[0].document.type, 'site.published');
    const manifest = JSON.parse((await sql(session, 'SELECT manifest FROM site_artifact WHERE id = $1', [artifacts.code.id])).rows[0].manifest);
    assert.equal(manifest.themeCode.bundleDigest, builds.v1.bundleDigest); assert.equal(manifest.themeCode.sourceDigest, builds.v1.sourceDigest);
    assert.ok(!JSON.stringify(manifest).includes('export default'), 'l’artefact ne contient aucune source exécutable');
    return { publication: st.current.publicId, artifact: artifacts.code.id, themeCode: manifest.themeCode.bundleDigest };
  });

  await check('Recette — retour arrière : la boutique revient au thème précédent, puis une deuxième version suit le même circuit', async () => {
    let st = await held(be);
    const first = st.publications.find(item => String(item.artifactId) === String(artifacts.plain.id));
    st = await rollback(be, st, first.id);
    assert.equal(st.current.kind, 'rollback');
    let page = await publicPage('/belgique/fr/accueil');
    assert.equal(page.status, 200); assert.doesNotMatch(page.text, /vitrine|theme-code/); assert.match(page.text, /Texte de la page d’accueil/);
    assert.equal((await themeCode(be)).approved.buildId, builds.v1.id, 'le retour arrière ne réécrit ni les versions ni l’approbation');
    // Second version: built, approved, published; the first one stays in the history.
    const detail = (await be.query(`query($id:ID!){themeCodeProposal(id:$id){${P}}}`, { id: proposal.id })).themeCodeProposal;
    const next = await saveVersion(editor, proposal.id, detail.revision, validTheme('Bandeau hiver', '#5a2d6b'));
    assert.equal(next.headVersion, 2); assert.equal(next.versions.length, 2);
    builds.v2 = await buildCode(editor, proposal.id, 2);
    assert.notEqual(builds.v2.bundleDigest, builds.v1.bundleDigest);
    await approve(be, builds.v2);
    st = await held(be);
    artifacts.code2 = await buildSite(be, st);
    st = await publish(be, st, artifacts.code2.id);
    page = await publicPage('/belgique/fr/accueil');
    assert.match(page.text, /Bandeau hiver · 2 langues/); assert.doesNotMatch(page.text, /Bandeau été/);
    // Back to the first theme code publication: its exact artifact is served again.
    const withCode = st.publications.find(item => String(item.artifactId) === String(artifacts.code.id));
    st = await rollback(be, st, withCode.id);
    page = await publicPage('/belgique/fr/accueil');
    assert.match(page.text, /Bandeau été · 2 langues/); assert.doesNotMatch(page.text, /Bandeau hiver/);
    const history = (await sql(session, 'SELECT revision, kind, "artifactId" FROM site_publication ORDER BY revision')).rows.map(row => `${row.revision}:${row.kind}:artifact-${row.artifactId}`);
    return { history, decisions: (await sql(session, 'SELECT kind, "buildId" FROM theme_code_decision ORDER BY id')).rows };
  });

  await check('Application de nouveau sans constructeur : le code approuvé en recette n’est ni construit, ni prévisualisé, ni approuvé, ni publié ; le retirer rétablit la publication', async () => {
    await stopService(api);
    api = await startApi(session);
    await be.login(); await editor.login('s21e-editeur@local.test', fixtures.password);
    const st = await themeCode(be);
    assert.equal(st.capability.enabled, false); assert.equal(st.approved.buildId, builds.v2.id);
    // Still versioned and readable, and a new version can be kept.
    const detail = (await be.query(`query($id:ID!){themeCodeProposal(id:$id){${P}}}`, { id: proposal.id })).themeCodeProposal;
    assert.equal(detail.versions.length, 2); assert.ok(detail.versions.every(item => item.builds.length >= 1));
    assert.equal((await saveVersion(editor, proposal.id, detail.revision, validTheme('Bandeau printemps', '#2d5a6b'))).headVersion, 3);
    const refusal = error => { codes('THEME_CODE_DISABLED')(error); assert.match(error.message, /Isolation système non éprouvée/); return true; };
    await assert.rejects(() => buildCode(editor, proposal.id, 3), refusal);
    await assert.rejects(() => previewCode(be, builds.v1.id), refusal);
    await assert.rejects(() => approve(be, builds.v1), refusal);
    // The publication screen stays readable; building or publishing an artifact with the approved code is refused.
    let site = await held(be);
    await assert.rejects(() => buildSite(be, site), error => refusal(error) && /retirez cette approbation/.test(error.message));
    await assert.rejects(() => publish(be, site, artifacts.code2.id), refusal);
    assert.equal(String((await state(be)).current.artifactId), String(artifacts.code.id), 'le pointeur n’a pas bougé');
    // Withdrawal stays allowed: the next artifact carries no theme code any more.
    assert.equal((await be.query(`mutation{withdrawThemeCode{${C}}}`)).withdrawThemeCode.approved, null);
    site = await held(be);
    assert.equal((await buildSite(be, site)).id, artifacts.plain.id, 'sans code approuvé, la même sélection redonne l’artefact d’origine');
    site = await publish(be, site, artifacts.plain.id);
    const page = await publicPage('/belgique/fr/accueil');
    assert.equal(page.status, 200); assert.doesNotMatch(page.text, /vitrine|theme-code/); assert.match(page.text, /Texte de la page d’accueil/);
    return { refused: ['buildThemeCode', 'previewThemeCode', 'approveThemeCode', 'buildSiteArtifact', 'publishSiteArtifact'], withdrawn: true, publication: site.current.publicId };
  });

  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = secrets.reduce((value, secret) => value.replaceAll(secret, '[REDACTED]'), String(error.stack));
  console.error(report.error);
} finally {
  await stopService(shop); await stopService(api); if (db) await db.stop();
  if (canary) await new Promise(resolve => canary.server.close(resolve));
  report.finishedAt = new Date().toISOString(); report.servicesStopped = true;
  const serialized = secrets.reduce((value, secret) => value.replaceAll(secret, '[REDACTED]'), JSON.stringify(report, null, 2));
  await writeFile(path.join(output, 'theme-code.json'), serialized + '\n');
  console.log(`S21e : ${report.status}, ${report.cases.filter(item => item.status === 'passed').length}/${report.cases.length}`);
}
process.exit(report.status === 'passed' ? 0 : 1);
