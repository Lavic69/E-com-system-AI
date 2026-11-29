import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { apiClient, createMember } from '../s10/runtime.mjs';
import { seed } from '../s10/fixtures.mjs';
import { assertPortsFree } from '../../dev/session.mjs';
import { childEnvironment, makeSession, root, startApi, startPostgres, startStorefront, stopService } from './harness.mjs';

// S21e bounded recipe: the « Code du thème » screen through the administration, then the published shop.
// Resources v2-s21-b (4102/5102/3102/5542), from an empty database (remove .data/v2-s21-b to replay it). When one of
// these ports is held by another session, nothing is stopped: S21_FREE_PORTS=1 uses a disposable session on free ports.
// Playwright stays outside the repository. Chromium does not replace the Responsively check.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const denoPath = process.env.S21_DENO_PATH ?? execFileSync('/bin/sh', ['-c', 'command -v deno'], { encoding: 'utf8' }).trim();
const out = path.join(root, 'docs/livraisons/S21/preuves/ui-s21e');
await mkdir(out, { recursive: true });
const sizes = [[1440, 900], [1024, 768], [390, 844], [360, 800]];
const report = { startedAt: new Date().toISOString(), browser: 'Chromium isolé (Playwright)', status: 'running', captures: [], cases: [] };
const session = await makeSession({ persistent: process.env.S21_FREE_PORTS !== '1' });
report.resources = { session: session.id, api: session.apiPort, dashboard: session.dashboardPort, storefront: session.storefrontPort, postgres: session.postgresPort };
if (await access(session.postgresDir).then(() => true, () => false)) throw new Error(`La base ${session.id} existe déjà : supprimer .data/${session.id} pour rejouer cette recette depuis un état vide.`);
await assertPortsFree([session.apiPort, session.dashboardPort, session.storefrontPort, session.postgresPort]);
let db, api, shop, vite, browser;
async function check(name, work) { await work(); report.cases.push(name); console.log(`✓ ${name}`); }
const enabled = { S21_THEME_CODE_DENO: denoPath };

try {
  db = await startPostgres(session); api = await startApi(session); shop = await startStorefront(session);
  const fixtures = await seed(session);
  const admin = apiClient(session); await admin.login();
  const be = apiClient(session, { channel: fixtures.channels.be.token }); await be.login();
  const fields = 'id revision headVersion fencingToken';
  const document = { title: 'Notre table', blocks: [{ id: 'intro', type: 'text', text: 'Des objets simples pour servir l’eau et le vin, fabriqués en petites séries à Namur.' }] };
  let page0 = (await be.query(`mutation($input:CreateContentPageInput!){createContentPage(input:$input){${fields}}}`, { input: { slug: 'notre-table', languageCode: 'fr', document } })).createContentPage;
  page0 = (await be.query(`mutation($id:ID!,$r:Int!){acquireContentLease(pageId:$id,expectedRevision:$r){${fields}}}`, { id: page0.id, r: page0.revision })).acquireContentLease;
  page0 = (await be.query(`mutation($input:SaveContentVersionInput!){saveContentVersion(input:$input){${fields}}}`, { input: { pageId: page0.id, expectedRevision: page0.revision, fencingToken: page0.fencingToken, document: { ...document, blocks: [...document.blocks, { id: 'suite', type: 'text', text: 'Chaque pièce est soufflée à l’atelier.' }] }, validate: true } })).saveContentVersion;
  page0 = (await be.query(`mutation($input:SelectContentVersionInput!){selectContentVersion(input:$input){${fields}}}`, { input: { pageId: page0.id, expectedRevision: page0.revision, fencingToken: page0.fencingToken, version: page0.headVersion } })).selectContentVersion;
  await be.query('mutation($id:ID!,$t:Int!){releaseContentLease(pageId:$id,fencingToken:$t){id}}', { id: page0.id, t: page0.fencingToken });
  await createMember(admin, [fixtures.channels.be.id], 's21e-lecture', fixtures.password, ['ReadContent']);
  const publishNow = async () => {
    const S = 'revision lease{fencingToken}';
    const st = (await be.query(`mutation($r:Int!){acquirePublicationLease(expectedRevision:$r){${S}}}`, { r: (await be.query(`query{sitePublication{${S}}}`)).sitePublication.revision })).acquirePublicationLease;
    const target = { expectedRevision: st.revision, fencingToken: st.lease.fencingToken };
    const artifact = (await be.query('mutation($input:BuildSiteArtifactInput!){buildSiteArtifact(input:$input){id}}', { input: target })).buildSiteArtifact;
    const next = (await be.query(`mutation($input:PublishSiteArtifactInput!){publishSiteArtifact(input:$input){${S}}}`, { input: { ...target, artifactId: artifact.id } })).publishSiteArtifact;
    await be.query(`mutation($t:Int!){releasePublicationLease(fencingToken:$t){${S}}}`, { t: next.lease.fencingToken });
  };
  await publishNow();

  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--config', 'infra/tests/s21/vite.config.mts'], { cwd: root, env: { ...childEnvironment(session), ...enabled }, stdio: 'ignore' });
  const deadline = Date.now() + 180000;
  for (;;) {
    try { if ((await fetch(`http://127.0.0.1:${session.dashboardPort}/dashboard/`)).ok) break; } catch {}
    if (Date.now() > deadline || vite.exitCode !== null) throw new Error('Dashboard Vite indisponible.');
    await delay(500);
  }
  browser = await chromium.launch({ headless: true });
  const errors = [];
  const base = `http://127.0.0.1:${session.dashboardPort}/dashboard`;
  async function signIn(username, secret) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-BE' });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => void dialog.accept());
    await page.goto(`${base}/site/code`);
    await page.getByPlaceholder('Email', { exact: true }).fill(username);
    await page.getByPlaceholder('Password', { exact: true }).fill(secret);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForURL(/dashboard/); await page.waitForLoadState('networkidle');
    return page;
  }
  const overflow = target => target.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  /** The administration scrolls inside its own container: the viewport is made as tall as the screen for the picture. */
  const capture = async (name, target) => {
    const size = target.viewportSize();
    const measured = await overflow(target);
    const content = await target.evaluate(() => { const screen = document.querySelector('.code'); return screen ? Math.ceil(screen.getBoundingClientRect().height) + 260 : 0; });
    if (content > size.height) { await target.setViewportSize({ width: size.width, height: content }); await delay(300); }
    await target.screenshot({ path: path.join(out, name), fullPage: true });
    if (content > size.height) await target.setViewportSize(size);
    report.captures.push({ name, width: size.width, height: size.height, capturedHeight: Math.max(content, size.height), overflow: measured });
  };
  const atSizes = async (prefix, target, list = sizes) => {
    for (const [width, height] of list) { await target.setViewportSize({ width, height }); await delay(250); await capture(`${prefix}-${width}x${height}.png`, target); }
    await target.setViewportSize({ width: 1440, height: 900 });
  };
  const narrow = [[1440, 900], [390, 844]];
  let page = await signIn(session.adminUsername, session.adminPassword); globalThis.lastPage = page;

  await check('Application : code libre désactivé, avertissement permanent, raison affichée, propositions conservées sans exécution', async () => {
    await page.goto(`${base}/site/code`);
    await page.getByRole('button', { name: /Default channel/ }).click();
    await page.getByRole('menuitem', { name: /Belgique/ }).click();
    await page.getByText(/Canal Belgique/).waitFor();
    await page.getByText('Code libre désactivé.').waitFor();
    await page.getByText(/Isolation système non éprouvée : le code libre est désactivé/).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Créer une proposition' }).count(), 1);
    await atSizes('01-desactive', page, narrow);
  });

  await stopService(api); api = await startApi(session, { env: enabled });

  await check('RECETTE SEULEMENT, constructeur branché : liste vide, création d’une proposition depuis le modèle', async () => {
    await page.goto(`${base}/site/code`);
    await page.getByText('Aucune proposition de code pour ce canal.').waitFor();
    await page.getByText('isolation système non éprouvée').waitFor();
    await atSizes('02-liste-vide', page);
    await page.getByLabel('Titre de la proposition').fill('Bandeau de livraison offerte');
    await page.getByRole('button', { name: 'Créer une proposition' }).click();
    await page.getByRole('heading', { name: 'Bandeau de livraison offerte' }).waitFor();
    await page.getByText('Cette version n’a pas encore été construite.').waitFor();
    await atSizes('03-proposition', page);
  });

  await check('Construction dans le bac à sable, puis aperçu privé rendu dans la boutique', async () => {
    await page.getByRole('button', { name: 'Construire dans le bac à sable' }).click();
    await page.getByText('Construction réussie.').waitFor({ timeout: 30000 });
    await page.getByRole('button', { name: 'Prévisualiser dans la boutique' }).click();
    const frame = page.frameLocator('iframe[title^="Aperçu privé"]');
    await frame.getByText('Livraison offerte cette semaine').waitFor({ timeout: 30000 });
    await frame.getByRole('link', { name: 'Notre table' }).waitFor();
    await frame.getByText('Aperçu privé · artefact non publié').waitFor();
    await atSizes('04-construit-apercu', page);
  });

  await check('Approbation de la construction exacte ; rien n’est mis en ligne par l’approbation', async () => {
    await page.getByRole('button', { name: 'Approuver cette construction' }).click();
    await page.getByText('Version 1 approuvée.').waitFor();
    await page.getByText('Proposition #1, version 1, approuvée le').waitFor();
    await page.getByRole('button', { name: 'Construction approuvée' }).waitFor();
    assert.doesNotMatch(await (await fetch(`http://127.0.0.1:${session.storefrontPort}/belgique/fr/notre-table`)).text(), /Livraison offerte/);
    await atSizes('05-approuve', page, narrow);
  });

  await check('Code qui ne s’arrête pas : nouvelle version, construction arrêtée, ni aperçu ni approbation', async () => {
    await page.getByLabel('Contenu de theme.js').fill('// Boucle sans fin\nfor (;;) {}\n');
    await page.getByRole('button', { name: 'Enregistrer une nouvelle version' }).click();
    await page.getByText('Version 2 enregistrée.').waitFor();
    await page.getByRole('button', { name: 'Construire dans le bac à sable' }).click();
    await page.getByText('Arrêté : durée dépassée').first().waitFor({ timeout: 30000 });
    assert.equal(await page.getByRole('button', { name: 'Approuver cette construction' }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Prévisualiser dans la boutique' }).count(), 0);
    await page.getByRole('heading', { name: 'Ce que la version 2 change par rapport à la version 1' }).waitFor();
    await atSizes('06-arrete', page, narrow);
  });

  await check('Lecture seule : un membre sans droit d’édition consulte sans aucune action', async () => {
    const reader = await signIn('s21e-lecture@local.test', fixtures.password); globalThis.lastPage = reader;
    await reader.goto(`${base}/site/code/1`);
    await reader.getByRole('heading', { name: 'Bandeau de livraison offerte' }).waitFor();
    for (const name of ['Enregistrer une nouvelle version', 'Construire dans le bac à sable', 'Approuver cette construction', 'Retirer le code approuvé']) assert.equal(await reader.getByRole('button', { name }).count(), 0, name);
    await atSizes('07-lecture-seule', reader, narrow);
    await reader.context().close(); globalThis.lastPage = page;
  });

  await check('Boutique publiée avec le code approuvé, aux quatre dimensions', async () => {
    await publishNow();
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-BE' });
    const sf = await context.newPage(); globalThis.lastPage = sf;
    sf.on('pageerror', error => errors.push(error.message));
    const response = await sf.goto(`http://127.0.0.1:${session.storefrontPort}/belgique/fr/notre-table`);
    assert.equal(response.status(), 200);
    await sf.getByText('Livraison offerte cette semaine').waitFor();
    assert.equal(await sf.evaluate(() => getComputedStyle(document.querySelector('.vitrine__bandeau')).backgroundColor), 'rgb(31, 95, 74)', 'la feuille de style du code approuvé est appliquée');
    assert.equal(await sf.locator('script').count(), 0);
    for (const [width, height] of sizes) {
      await sf.setViewportSize({ width, height }); await delay(200);
      await sf.screenshot({ path: path.join(out, `08-boutique-${width}x${height}.png`), fullPage: true });
      report.captures.push({ name: `08-boutique-${width}x${height}.png`, width, height, overflow: await overflow(sf) });
    }
    await context.close(); globalThis.lastPage = page;
  });

  report.pageErrors = errors;
  assert.deepEqual(errors, []);
  for (const item of report.captures) assert.ok(item.overflow <= 0, `${item.name} déborde de ${item.overflow} px`);
  report.status = 'passed';
} catch (error) {
  await globalThis.lastPage?.screenshot({ path: path.join(session.dataDir, 'echec-recette-s21e.png'), fullPage: true }).catch(() => {});
  report.status = 'failed'; report.error = String(error.stack).replaceAll(session.adminPassword, '[REDACTED]'); console.error(report.error);
} finally {
  await browser?.close();
  if (vite && vite.exitCode === null) { const exited = once(vite, 'exit'); vite.kill('SIGTERM'); await exited; }
  await stopService(shop); await stopService(api); if (db) await db.stop();
  await assertPortsFree([session.apiPort, session.dashboardPort, session.storefrontPort, session.postgresPort]).then(() => { report.portsFreed = true; }, () => { report.portsFreed = false; });
  report.finishedAt = new Date().toISOString();
  await writeFile(path.join(out, 'browser.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`S21e UI : ${report.status}, ${report.cases.length} parcours, ${report.captures.length} captures`);
}
process.exit(report.status === 'passed' ? 0 : 1);
