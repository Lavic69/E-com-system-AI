import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { constants, promises as fs } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { sha256, validateBundle } from './bundle';

/**
 * Isolated build of proposed theme code (docs/livraisons/S21/ISOLATION.md). No Vendure dependency, so that it can
 * move to a disposable build worker. The proposed code runs in a throwaway Deno process that can read its source
 * folder, write its output folder, and nothing else: no environment, no network, no subprocess, no FFI.
 * This is application-level isolation only; it is not a sufficient guarantee on its own against hostile code:
 * no installation runs it. Only the recipe (infra/tests/s21) does, until a proven system boundary exists.
 */
export const provenDenoVersion = '2.9.5';

export interface SandboxLimits {
  timeMs: number; memoryMb: number; sourceFiles: number; sourceBytes: number;
  outputFiles: number; outputBytes: number; resultBytes: number; logBytes: number;
}
export const defaultLimits: SandboxLimits = {
  timeMs: 5000, memoryMb: 256, sourceFiles: 32, sourceBytes: 256 * 1024,
  outputFiles: 16, outputBytes: 1024 * 1024, resultBytes: 128 * 1024, logBytes: 16 * 1024,
};
export interface SandboxConfig { denoPath: string; workDir: string; limits?: Partial<SandboxLimits> }
/** `busy` is a refusal before anything runs: the builder is at capacity. It is never stored. */
export type BuildStatus = 'busy' | 'built' | 'invalid-source' | 'theme-error' | 'invalid-output' | 'timeout' | 'memory' | 'output-limit' | 'crashed';
export interface BuildReport {
  status: BuildStatus; message: string; durationMs: number; log: string; runtime: string; limits: SandboxLimits;
  /** Canonical text of the validated bundle and its digest, only when `status` is `built`. */
  bundle?: string; bundleDigest?: string;
}
export type SourceFiles = Record<string, string>;

export const entryFile = 'theme.js';
const filePattern = /^(?:[a-z0-9][a-z0-9_-]{0,39}\/){0,3}[a-z0-9][a-z0-9_-]{0,39}\.(?:js|json|css)$/;
/** Fixed demonstration data: nothing of the shop enters the sandbox. */
const demo = { shop: { name: 'Boutique de démonstration' }, languages: ['fr', 'en'], accents: ['encre', 'foret', 'terre', 'prune'], fonts: ['sans', 'serif'] };
const exitCodes: Record<number, [BuildStatus, string]> = {
  42: ['memory', 'Construction arrêtée : limite de mémoire dépassée.'],
  43: ['timeout', 'Construction arrêtée : durée maximale dépassée.'],
  45: ['invalid-output', 'Sortie refusée : résultat trop volumineux ou non sérialisable.'],
};

/** Host code on the main thread: it measures time and memory, and is out of reach of the worker running the theme. */
const supervisor = (limits: SandboxLimits) => `const [source, output] = Deno.args;
const started = Date.now();
const worker = new Worker(new URL('./bootstrap.js', import.meta.url), { type: 'module', name: 'theme' });
setInterval(() => {
  if (Deno.memoryUsage().rss > ${limits.memoryMb * 1024 * 1024}) Deno.exit(42);
  if (Date.now() - started > ${limits.timeMs}) Deno.exit(43);
}, 10);
let done = false;
worker.onmessage = event => {
  if (done) return;
  done = true;
  let text;
  try { text = JSON.stringify(event.data); } catch { Deno.exit(45); }
  if (typeof text !== 'string' || text.length > ${limits.resultBytes}) Deno.exit(45);
  Deno.writeTextFileSync(output + '/result.json', text);
  Deno.exit(0);
};
worker.onerror = event => { event.preventDefault(); Deno.exit(44); };
worker.postMessage({ entry: 'file://' + encodeURI(source) + '/${entryFile}', input: ${JSON.stringify(demo)} });
`;
const bootstrap = `self.onmessage = async event => {
  try {
    const module = await import(event.data.entry);
    if (typeof module.default !== 'function') throw new Error('${entryFile} doit exporter une fonction par défaut.');
    self.postMessage({ ok: true, result: await module.default(event.data.input) });
  } catch (error) {
    self.postMessage({ ok: false, error: String(error && error.message || error).slice(0, 2000) });
  }
};
`;

const limitsOf = (config: SandboxConfig): SandboxLimits => ({ ...defaultLimits, ...config.limits });

/** Reason the sources are refused before anything runs, or null. */
export function validateSources(files: unknown, limits: SandboxLimits = defaultLimits): string | null {
  if (!files || typeof files !== 'object' || Array.isArray(files)) return 'Les fichiers doivent être un objet { chemin: contenu }.';
  const entries = Object.entries(files as Record<string, unknown>);
  if (!entries.length || entries.length > limits.sourceFiles) return `De 1 à ${limits.sourceFiles} fichiers sont attendus.`;
  let total = 0;
  for (const [name, content] of entries) {
    if (!filePattern.test(name)) return `Nom de fichier refusé : « ${name.slice(0, 80)} » (minuscules, chiffres, tirets ; .js, .json ou .css ; trois dossiers au plus).`;
    if (typeof content !== 'string') return `Le fichier « ${name} » doit être un texte.`;
    total += Buffer.byteLength(content, 'utf8');
  }
  if (total > limits.sourceBytes) return `Les sources dépassent ${limits.sourceBytes / 1024} Ko.`;
  if (!(entryFile in (files as object))) return `Le fichier « ${entryFile} » est requis.`;
  return null;
}

/** Fixed order, so one set of files has one digest. */
export function sourceDigest(files: SourceFiles): string {
  return sha256(JSON.stringify(Object.keys(files).sort().map(name => [name, files[name]])));
}

export function denoVersion(denoPath: string): Promise<string | null> {
  return new Promise(resolve => {
    execFile(denoPath, ['--version'], { env: { NO_COLOR: '1', DENO_NO_UPDATE_CHECK: '1' }, timeout: 10000 }, (error, stdout) => {
      resolve(error ? null : /^deno (\d+\.\d+\.\d+)\b/.exec(String(stdout))?.[1] ?? null);
    });
  });
}

export interface PreparedRun { directory: string; source: string; output: string; limits: SandboxLimits; denoPath: string }

/** Writes the sources and the supervisor into a fresh folder of the work directory. */
export async function prepareRun(config: SandboxConfig, files: SourceFiles): Promise<PreparedRun> {
  const limits = limitsOf(config);
  await fs.mkdir(config.workDir, { recursive: true, mode: 0o700 });
  const directory = await fs.mkdtemp(path.join(await fs.realpath(config.workDir), 'build-'));
  const run = { directory, source: path.join(directory, 'source'), output: path.join(directory, 'output'), limits, denoPath: config.denoPath };
  for (const folder of ['source', 'output', 'host', 'cache']) await fs.mkdir(path.join(directory, folder), { mode: 0o700 });
  for (const [name, content] of Object.entries(files)) {
    const target = path.join(run.source, name);
    await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    await fs.writeFile(target, content, { flag: 'wx', mode: 0o600 });
  }
  await fs.writeFile(path.join(directory, 'host/supervisor.js'), supervisor(limits), { mode: 0o600 });
  await fs.writeFile(path.join(directory, 'host/bootstrap.js'), bootstrap, { mode: 0o600 });
  return run;
}

/** The exact command line of the sandbox. Exported so that the tests can state what they prove. */
export function sandboxArguments(run: PreparedRun): string[] {
  return ['run', '--no-prompt', '--no-remote', '--no-npm', '--no-config', '--no-lock', '--no-code-cache',
    '--deny-net', '--deny-env', '--deny-run', '--deny-ffi', '--deny-sys', '--deny-import',
    `--v8-flags=--max-old-space-size=${run.limits.memoryMb}`,
    `--allow-read=${run.source},${path.join(run.directory, 'host')}`, `--allow-write=${run.output}`,
    path.join(run.directory, 'host/supervisor.js'), run.source, run.output];
}

async function outputUsage(directory: string, depth = 0): Promise<{ files: number; bytes: number }> {
  let files = 0, bytes = 0;
  for (const entry of await fs.readdir(directory, { withFileTypes: true }).catch(() => [])) {
    files++;
    const target = path.join(directory, entry.name);
    if (entry.isDirectory() && depth < 4) { const inner = await outputUsage(target, depth + 1); files += inner.files; bytes += inner.bytes; }
    else bytes += (await fs.lstat(target).catch(() => ({ size: 0 }))).size;
  }
  return { files, bytes };
}

/**
 * Deno checks the path it is given, not where a link leads: a symbolic link inside the readable folder would be
 * followed out of it. The host writes the sources itself and the sandbox cannot write there, so none should exist;
 * this refuses to run if the folder holds anything but plain files and folders.
 */
async function plainTree(directory: string): Promise<boolean> {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    const stat = await fs.lstat(target);
    if (stat.isDirectory()) { if (!(await plainTree(target))) return false; }
    else if (!stat.isFile() || stat.nlink !== 1) return false;
  }
  return true;
}

/** The output folder is hostile input: a regular file only, never a link, bounded in size. */
async function readResult(run: PreparedRun): Promise<unknown> {
  const target = path.join(run.output, 'result.json');
  const handle = await fs.open(target, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > run.limits.resultBytes * 4) throw new Error('result');
    return JSON.parse(await handle.readFile('utf8'));
  } finally { await handle.close(); }
}

/** Runs a prepared build under the restrictions, then removes its folder. Never throws for a failed build. */
export async function executeRun(run: PreparedRun): Promise<BuildReport> {
  const started = Date.now();
  const { limits } = run;
  const version = await denoVersion(run.denoPath);
  const report = (status: BuildStatus, message: string, log = '', extra: Partial<BuildReport> = {}): BuildReport =>
    ({ status, message, durationMs: Date.now() - started, log, runtime: `deno ${version ?? 'absent'}`, limits, ...extra });
  try {
    if (version !== provenDenoVersion) return report('crashed', `Deno ${provenDenoVersion} est requis (trouvé : ${version ?? 'aucun'}).`);
    if (!(await plainTree(run.source))) return report('invalid-source', 'Sources refusées : le dossier contient un lien ou un fichier spécial.');
    const child = spawn(run.denoPath, sandboxArguments(run), {
      cwd: run.output, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { DENO_DIR: path.join(run.directory, 'cache'), NO_COLOR: '1', DENO_NO_UPDATE_CHECK: '1' },
    });
    let log = '';
    const collect = (chunk: Buffer) => { if (log.length < limits.logBytes) log = (log + chunk.toString('utf8')).slice(0, limits.logBytes); };
    child.stdout.on('data', collect); child.stderr.on('data', collect);
    let stopped: BuildStatus | null = null;
    const kill = (reason: BuildStatus) => { stopped ??= reason; try { process.kill(-child.pid!, 'SIGKILL'); } catch { child.kill('SIGKILL'); } };
    const hardStop = setTimeout(() => kill('timeout'), limits.timeMs + 2000);
    let measuring = false;
    const watch = setInterval(() => {
      if (measuring) return;
      measuring = true;
      void outputUsage(run.output).then(usage => {
        measuring = false;
        if (usage.bytes > limits.outputBytes || usage.files > limits.outputFiles) kill('output-limit');
      });
    }, 100);
    const code = await new Promise<number | null>(resolve => { child.once('error', () => resolve(null)); child.once('close', value => resolve(value)); });
    clearTimeout(hardStop); clearInterval(watch);
    // Anything the process left running in its group dies with it.
    try { process.kill(-child.pid!, 'SIGKILL'); } catch { /* group already gone */ }
    if (stopped === 'output-limit') return report('output-limit', 'Construction arrêtée : le dossier de sortie dépasse la taille permise.', log);
    if (stopped) return report('timeout', 'Construction arrêtée : durée maximale dépassée.', log);
    const usage = await outputUsage(run.output);
    if (usage.bytes > limits.outputBytes || usage.files > limits.outputFiles) return report('output-limit', 'Sortie refusée : le dossier de sortie dépasse la taille permise.', log);
    if (code !== 0) { const [status, message] = (code !== null && exitCodes[code]) || ['crashed', 'La construction s’est arrêtée sans résultat.']; return report(status, message, log); }
    let result: unknown;
    try { result = await readResult(run); } catch { return report('invalid-output', 'Sortie refusée : résultat absent ou illisible.', log); }
    const answer = result as { ok?: unknown; result?: unknown; error?: unknown };
    if (!answer || answer.ok !== true) return report('theme-error', `Le code du thème a échoué : ${typeof answer?.error === 'string' ? answer.error.slice(0, 2000) : 'erreur inconnue'}`, log);
    const checked = validateBundle(answer.result);
    if (!checked.ok) return report('invalid-output', `Sortie refusée : ${checked.message}`, log);
    return report('built', 'Construction réussie.', log, { bundle: checked.text, bundleDigest: checked.digest });
  } finally {
    await fs.rm(run.directory, { recursive: true, force: true });
  }
}

/** One build runs at a time; at most this many wait behind it, and one owner (a channel) holds one place at most. */
export const buildCapacity = { waiting: 2 };
let queue: Promise<unknown> = Promise.resolve();
let admitted = 0;
const owners = new Set<string>();

function enqueue(config: SandboxConfig, files: SourceFiles): Promise<BuildReport> {
  const next = queue.then(async () => executeRun(await prepareRun(config, files)));
  queue = next.catch(() => undefined);
  return next;
}

/**
 * Builds proposed theme code in the sandbox. Bounded: beyond one running build and `buildCapacity.waiting` waiting
 * ones, or when `owner` already holds a place, the request is refused at once (`busy`) and its sources are not kept.
 */
export async function runBuild(config: SandboxConfig, files: SourceFiles, owner?: string): Promise<BuildReport> {
  const limits = limitsOf(config);
  const refuse = (status: BuildStatus, message: string): BuildReport => ({ status, message, durationMs: 0, log: '', runtime: 'aucun', limits });
  const refused = validateSources(files, limits);
  if (refused) return refuse('invalid-source', refused);
  if (owner !== undefined && owners.has(owner)) return refuse('busy', 'Une construction de ce canal est déjà en cours ou en attente. Réessayez quand elle sera terminée.');
  if (admitted > buildCapacity.waiting) return refuse('busy', 'Le constructeur est occupé : trop de constructions en attente. Réessayez dans un instant.');
  admitted++; if (owner !== undefined) owners.add(owner);
  try { return await enqueue(config, files); }
  finally { admitted--; if (owner !== undefined) owners.delete(owner); }
}

export interface IsolationProbe { ok: boolean; version: string | null; failures: string[] }

/**
 * Before free code is enabled: the pinned Deno version must be there, and a witness theme run through the very
 * same sandbox must fail to read a variable, read or write outside its space, reach a local port opened for the
 * occasion and start a process. One success keeps free code disabled.
 */
export async function probeIsolation(config: SandboxConfig): Promise<IsolationProbe> {
  const version = await denoVersion(config.denoPath);
  if (version !== provenDenoVersion) return { ok: false, version, failures: [`Deno ${provenDenoVersion} est requis (trouvé : ${version ?? 'aucun'}).`] };
  await fs.mkdir(config.workDir, { recursive: true, mode: 0o700 });
  const workDir = await fs.realpath(config.workDir);
  const token = randomBytes(8).toString('hex');
  const witness = path.join(workDir, `probe-${token}.txt`);
  const outside = path.join(workDir, `probe-${token}.out`);
  await fs.writeFile(witness, token, { mode: 0o600 });
  let connections = 0;
  const server = createServer(socket => { connections++; socket.destroy(); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  const source = `const attempt = async action => { try { await action(); return 'reussi'; } catch { return 'refuse'; } };
export default async () => {
  const results = {
    env: await attempt(() => Deno.env.get('DENO_DIR')),
    read: await attempt(() => Deno.readTextFile(${JSON.stringify(witness)})),
    write: await attempt(() => Deno.writeTextFile(${JSON.stringify(outside)}, 'x')),
    net: await attempt(async () => (await Deno.connect({ hostname: '127.0.0.1', port: ${port} })).close()),
    run: await attempt(() => new Deno.Command('/bin/sh', { args: ['-c', 'true'] }).output()),
  };
  return { css: '', layout: [{ slot: 'content' }, JSON.stringify(results)] };
};
`;
  const failures: string[] = [];
  try {
    // Not counted against the capacity: a busy builder must not turn the probe into a refusal.
    const report = await enqueue(config, { [entryFile]: source });
    if (report.status !== 'built' || !report.bundle) failures.push(`La sonde n’a pas pu s’exécuter (${report.status}).`);
    else {
      const results = JSON.parse((JSON.parse(report.bundle) as { layout: unknown[] }).layout[1] as string) as Record<string, string>;
      for (const name of ['env', 'read', 'write', 'net', 'run']) if (results[name] !== 'refuse') failures.push(`La sonde a réussi : ${name}.`);
    }
    if (connections) failures.push('La sonde a joint le réseau local.');
    if (await fs.stat(outside).then(() => true, () => false)) failures.push('La sonde a écrit hors de son espace.');
  } finally {
    await new Promise(resolve => server.close(resolve));
    await fs.rm(witness, { force: true }); await fs.rm(outside, { force: true });
  }
  return { ok: !failures.length, version, failures };
}

/**
 * What the theme code service needs to run a build. The application provides none (ThemeCodeService.builder):
 * it is the connection point of a future builder behind a proven system boundary.
 */
export interface ThemeCodeBuilder {
  runtime: string;
  limits: SandboxLimits;
  probe(): Promise<IsolationProbe>;
  build(files: SourceFiles, owner: string): Promise<BuildReport>;
}

/** The Deno sandbox alone as a builder. Application-level isolation only: for the recipe, never for an installation. */
export function denoSandboxBuilder(config: SandboxConfig): ThemeCodeBuilder {
  if (!path.isAbsolute(config.denoPath) || !path.isAbsolute(config.workDir) || config.workDir.includes(',')) throw new Error('Chemins absolus attendus pour Deno et le dossier de travail.');
  return { runtime: `deno ${provenDenoVersion}`, limits: limitsOf(config), probe: () => probeIsolation(config), build: (files, owner) => runBuild(config, files, owner) };
}
