import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { apiClient } from '../s10/runtime.mjs';
import { seed } from '../s10/fixtures.mjs';
import { assertPortsFree } from '../../dev/session.mjs';
import { childEnvironment, makeSession, merchantLogin, openPreview, root, sql, startApi, startPostgres, startStorefront, stopService } from './harness.mjs';

// Bounded recipe: starts its own services on the v2-s21-b resources, captures, then stops them.
// Playwright is a local verification tool outside the repository (PLAYWRIGHT_MODULE), not an application dependency.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const out = path.join(root, 'docs/livraisons/S21/preuves/ui');
await mkdir(out, { recursive: true });
const sizes = [[1440, 900], [1024, 768], [390, 844], [360, 800]];
const report = { startedAt: new Date().toISOString(), browser: 'Chromium isolé (Playwright)', status: 'running', captures: [], cases: [] };
const session = await makeSession({ persistent: true });
await assertPortsFree([session.apiPort, session.dashboardPort, session.storefrontPort, session.postgresPort]);
let db, api, shop, vite, browser;
const stateFile = path.join(session.dataDir, 'recipe-state.json');
async function check(name, work) { await work(); report.cases.push(name); console.log(`✓ ${name}`); }
async function overflow(page) { return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); }
try {
  db = await startPostgres(session); api = await startApi(session); shop = await startStorefront(session);
  let state;
  try { state = JSON.parse(await readFile(stateFile, 'utf8')); } catch {
    const fixtures = await seed(session);
    const be = apiClient(session, { channel: fixtures.channels.be.token }); await be.login();
    const us = apiClient(session, { channel: fixtures.channels.us.token }); await us.login();
    const csv = 'key,name,sku,price,stock\nui-carafe,Carafe en verre soufflé,UI-CARAFE,3490,7\nui-verre,Verre à eau,UI-VERRE,990,0\nui-bol,Bol en grès,UI-BOL,1800,2';
    const variables = { csv, location: fixtures.locations[0].id };
    const preview = (await be.query('query($csv:String!,$location:ID!){previewCatalogueImport(csv:$csv,stockLocationId:$location){previewHash}}', variables)).previewCatalogueImport;
    const rows = (await be.query('mutation($csv:String!,$location:ID!,$hash:String!){applyCatalogueImport(csv:$csv,stockLocationId:$location,previewHash:$hash){rows{productId variantId}}}', { ...variables, hash: preview.previewHash })).applyCatalogueImport.rows;
    await be.query('mutation($input:AssignProductsToChannelInput!){assignProductsToChannel(input:$input){id}}', { input: { productIds: [rows[0].productId], channelId: fixtures.channels.us.id, priceFactor: 1 } });
    await us.query('mutation($input:[UpdateProductVariantInput!]!){updateProductVariants(input:$input){id}}', { input: [{ id: rows[0].variantId, price: 3990 }] });
    const create = async (who, slug, lang, document) => (await who.query('mutation($input:CreateContentPageInput!){createContentPage(input:$input){id revision}}', { input: { slug, languageCode: lang, document } })).createContentPage;
    const home = await create(be, 'notre-table', 'fr', { title: 'Notre table', blocks: [
      { id: 'intro', type: 'text', text: 'Des objets simples pour servir l’eau et le vin, fabriqués en petites séries.\n\nChaque pièce est contrôlée avant expédition.' },
      { id: 'carafe', type: 'product', productId: rows[0].productId }, { id: 'verre', type: 'product', productId: rows[1].productId },
    ] });
    const usHome = await create(us, 'our-table', 'en', { title: 'Our table', blocks: [
      { id: 'intro', type: 'text', text: 'Simple objects to serve water and wine, made in small batches.' }, { id: 'carafe', type: 'product', productId: rows[0].productId },
    ] });
    const removed = await create(be, 'reference-retiree', 'fr', { title: 'Sélection du moment', blocks: [
      { id: 'intro', type: 'text', text: 'Notre sélection de la semaine.' }, { id: 'bol', type: 'product', productId: rows[2].productId }, { id: 'carafe', type: 'product', productId: rows[0].productId },
    ] });
    await be.query('mutation($id:ID!){deleteProduct(id:$id){result}}', { id: rows[2].productId });
    const lease = await create(be, 'bail-expire', 'fr', { title: 'Brouillon en pause', blocks: [{ id: 'intro', type: 'text', text: 'Ce brouillon attend une relecture.' }] });
    await be.query('mutation($id:ID!,$r:Int!){acquireContentLease(pageId:$id,expectedRevision:$r){id}}', { id: lease.id, r: lease.revision });
    await sql(session, 'UPDATE content_page SET "expiresAt"=now()-interval \'1 second\' WHERE id=$1', [lease.id]);
    state = { channels: { be: fixtures.channels.be.token, us: fixtures.channels.us.token }, pages: { home: home.id, usHome: usHome.id, removed: removed.id, lease: lease.id } };
    await writeFile(stateFile, JSON.stringify(state), { mode: 0o600 });
  }
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--config', 'infra/tests/s21/vite.config.mts'], { cwd: root, env: childEnvironment(session), stdio: 'ignore' });
  const deadline = Date.now() + 180000;
  for (;;) {
    try { if ((await fetch(`http://127.0.0.1:${session.dashboardPort}/dashboard/`)).ok) break; } catch {}
    if (Date.now() > deadline || vite.exitCode !== null) throw new Error('Dashboard Vite indisponible.');
    await delay(500);
  }
  const be = apiClient(session, { channel: state.channels.be }); await be.login();
  const us = apiClient(session, { channel: state.channels.us }); await us.login();
  const detail = (who, id) => who.query('query($id:ID!){contentPage(id:$id){id revision headVersion selectedVersion}}', { id }).then(d => d.contentPage);
  const grantFor = async (who, id) => { const p = await detail(who, id); return (await who.query('mutation($id:ID!,$v:Int!,$r:Int!){issueStorefrontPreview(pageId:$id,version:$v,expectedRevision:$r){url grantId}}', { id, v: p.headVersion, r: p.revision })).issueStorefrontPreview; };

  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-BE' });
  const errors = []; const page = await context.newPage(); globalThis.lastPage = page; page.on('pageerror', error => errors.push(error.message));
  const base = `http://127.0.0.1:${session.dashboardPort}/dashboard`;
  await check('Connexion et canal Belgique', async () => {
    await page.goto(`${base}/storefront`);
    await page.getByPlaceholder('Email', { exact: true }).fill(session.adminUsername);
    await page.getByPlaceholder('Password', { exact: true }).fill(session.adminPassword);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForURL(/dashboard/); await page.waitForLoadState('networkidle');
    await page.getByRole('heading', { name: 'Voir les pages dans la boutique' }).waitFor({ timeout: 60000 });
    await page.getByRole('button', { name: /Default channel/ }).click();
    await page.getByRole('menuitem', { name: /Belgique/ }).click();
    await page.getByText(/Canal Belgique/).waitFor();
    await page.getByRole('link', { name: /Notre table/ }).waitFor();
  });
  for (const [width, height] of sizes) {
    await check(`Liste des pages ${width}×${height}`, async () => {
      await page.setViewportSize({ width, height }); await page.goto(`${base}/storefront`);
      await page.getByRole('link', { name: /Notre table/ }).waitFor();
      const name = `dashboard-liste-${width}.png`; await page.screenshot({ path: path.join(out, name) });
      report.captures.push({ name, width, height, overflow: await overflow(page) });
    });
    await check(`Rendu privé dans l’administration ${width}×${height}`, async () => {
      await page.goto(`${base}/storefront/${state.pages.home}`);
      await page.getByRole('button', { name: 'Préparer le rendu privé' }).click();
      const frame = page.frameLocator('iframe');
      await frame.getByText('Carafe en verre soufflé').waitFor({ timeout: 30000 });
      assert.match(await frame.locator('[data-block="carafe"] .variant__price').innerText(), /34,90\s€/u);
      assert.match(await frame.locator('[data-block="verre"] .variant__stock').innerText(), /Rupture de stock/);
      assert.match(await page.getByRole('combobox', { name: 'Version' }).innerText(), /v\d+ · (Brouillon|Validée)/);
      const name = `dashboard-rendu-${width}.png`; await page.screenshot({ path: path.join(out, name), fullPage: true });
      report.captures.push({ name, width, height, overflow: await overflow(page) });
      if (width < 1024) {
        await page.locator('iframe').scrollIntoViewIfNeeded();
        await page.frameLocator('iframe').getByText('Carafe en verre soufflé').waitFor(); await delay(800);
        const frameShot = `dashboard-rendu-cadre-${width}.png`; await page.screenshot({ path: path.join(out, frameShot) });
        report.captures.push({ name: frameShot, width, height, overflow: await overflow(page) });
      }
    });
  }
  await check('Rendu mobile 390 px dans le panneau', async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: 'Mobile 390 px' }).click();
    assert.equal(await page.getByRole('button', { name: 'Mobile 390 px' }).getAttribute('aria-pressed'), 'true');
    await page.screenshot({ path: path.join(out, 'dashboard-rendu-panneau-mobile-1440.png'), fullPage: true });
    report.captures.push({ name: 'dashboard-rendu-panneau-mobile-1440.png', width: 1440, height: 900, overflow: await overflow(page) });
  });
  await check('Conflit détecté avant rendu dans l’administration', async () => {
    await page.goto(`${base}/storefront/${state.pages.lease}`);
    await page.getByRole('button', { name: 'Préparer le rendu privé' }).waitFor();
    assert.match(await page.locator('.sfp-facts').innerText(), /Réservation expirée/);
    // Another member selects/changes the page behind this screen: revision moves.
    const p = await detail(be, state.pages.lease);
    const lease = (await be.query('mutation($id:ID!,$r:Int!){acquireContentLease(pageId:$id,expectedRevision:$r){id revision fencingToken}}', { id: p.id, r: p.revision })).acquireContentLease;
    await be.query('mutation($input:SaveContentVersionInput!){saveContentVersion(input:$input){id}}', { input: { pageId: p.id, expectedRevision: lease.revision, fencingToken: lease.fencingToken, document: { title: 'Brouillon en pause', blocks: [{ id: 'intro', type: 'text', text: `Relu le ${new Date().toISOString().slice(0, 10)}.` }] }, validate: false } });
    await sql(session, 'UPDATE content_page SET "expiresAt"=now()-interval \'1 second\' WHERE id=$1', [p.id]);
    await page.getByRole('button', { name: 'Préparer le rendu privé' }).click();
    await page.getByText(/La page a changé depuis son chargement/).waitFor();
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      await page.setViewportSize({ width, height });
      const name = `dashboard-conflit-${width}.png`; await page.screenshot({ path: path.join(out, name), fullPage: true });
      report.captures.push({ name, width, height, overflow: await overflow(page) });
    }
    await page.getByRole('button', { name: 'Recharger la page' }).click();
    await page.getByRole('button', { name: 'Préparer le rendu privé' }).click();
    await page.frameLocator('iframe').getByText(/Relu le/).waitFor();
  });
  const direct = await browser.newContext({ locale: 'fr-BE' });
  // The storefront preview only opens in a browser holding the issuer's administration session.
  const login = await direct.request.post(`http://127.0.0.1:${session.apiPort}/admin-api`, { data: { query: 'mutation($u:String!,$p:String!){login(username:$u,password:$p){... on CurrentUser{id}}}', variables: { u: session.adminUsername, p: session.adminPassword } } });
  assert.ok((await login.json()).data.login.id);
  const sf = await direct.newPage();
  const shots = async (prefix, url, list = sizes) => {
    await sf.goto(url);
    for (const [width, height] of list) {
      await sf.setViewportSize({ width, height }); await sf.reload();
      const name = `storefront-${prefix}-${width}.png`; await sf.screenshot({ path: path.join(out, name), fullPage: true });
      report.captures.push({ name, width, height, overflow: await sf.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) });
    }
    return sf.url();
  };
  await check('Storefront Belgique, quatre dimensions', async () => { await shots('be', (await grantFor(be, state.pages.home)).url); assert.match(await sf.locator('body').getAttribute('data-state'), /page/); });
  await check('Storefront États-Unis, quatre dimensions', async () => { await shots('us', (await grantFor(us, state.pages.usHome)).url); assert.match(await sf.locator('.variant__price').first().innerText(), /\$39\.90/); });
  await check('Référence supprimée', async () => { await shots('reference', (await grantFor(be, state.pages.removed)).url, [[1440, 900], [360, 800]]); assert.equal(await sf.locator('[data-state="removed"]').count(), 1); });
  await check('Bail expiré', async () => { await shots('bail', (await grantFor(be, state.pages.lease)).url, [[1440, 900], [390, 844]]); assert.equal(await sf.locator('body').getAttribute('data-lease'), 'expired'); });
  await check('Aperçu périmé', async () => {
    const grant = await grantFor(be, state.pages.lease);
    await sf.goto(grant.url);
    const p = await detail(be, state.pages.lease);
    const lease = (await be.query('mutation($id:ID!,$r:Int!){acquireContentLease(pageId:$id,expectedRevision:$r){id revision fencingToken}}', { id: p.id, r: p.revision })).acquireContentLease;
    await be.query('mutation($input:SaveContentVersionInput!){saveContentVersion(input:$input){id}}', { input: { pageId: p.id, expectedRevision: lease.revision, fencingToken: lease.fencingToken, document: { title: 'Brouillon en pause', blocks: [{ id: 'intro', type: 'text', text: 'Nouvelle relecture.' }] }, validate: false } });
    await sql(session, 'UPDATE content_page SET "expiresAt"=now()-interval \'1 second\' WHERE id=$1', [p.id]);
    await shots('perime', sf.url(), [[1440, 900], [390, 844]]);
    assert.equal(await sf.locator('body').getAttribute('data-state'), 'stale');
  });
  await check('Accès anonyme refusé', async () => {
    const anonymous = await (await browser.newContext()).newPage();
    const grant = await grantFor(be, state.pages.home);
    // The complete grant URL, opened by a browser with no administration session.
    const response = await anonymous.goto(grant.url);
    assert.equal(response.status(), 401);
    assert.match(await anonymous.locator('body').innerText(), /Connexion requise/);
    assert.doesNotMatch(await anonymous.content(), /Carafe en verre soufflé|34,90/);
    assert.equal((await anonymous.goto(`http://127.0.0.1:${session.storefrontPort}/apercu/${grant.grantId}`)).status(), 401);
    await anonymous.goto(grant.url);
    await anonymous.setViewportSize({ width: 390, height: 844 });
    await anonymous.screenshot({ path: path.join(out, 'storefront-anonyme-390.png'), fullPage: true });
    report.captures.push({ name: 'storefront-anonyme-390.png', width: 390, height: 844, overflow: 0 });
    const opened = await openPreview(session, grant.url, await merchantLogin(session)); assert.equal(opened.page.status, 200);
  });
  report.pageErrors = errors;
  assert.deepEqual(errors, []);
  for (const capture of report.captures) assert.ok(capture.overflow <= 0, `${capture.name} déborde de ${capture.overflow} px`);
  report.status = 'passed';
} catch (error) {
  await globalThis.lastPage?.screenshot({ path: path.join(session.dataDir, 'echec-recette.png'), fullPage: true }).catch(() => {});
  report.status = 'failed'; report.error = String(error.stack).replaceAll(session.adminPassword, '[REDACTED]'); console.error(report.error);
} finally {
  await browser?.close();
  if (vite && vite.exitCode === null) { const exited = once(vite, 'exit'); vite.kill('SIGTERM'); await exited; }
  await stopService(shop); await stopService(api); if (db) await db.stop();
  await assertPortsFree([session.apiPort, session.dashboardPort, session.storefrontPort, session.postgresPort]).then(() => { report.portsFreed = true; }, () => { report.portsFreed = false; });
  report.finishedAt = new Date().toISOString();
  await writeFile(path.join(out, 'browser.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`S21 UI : ${report.status}, ${report.cases.length} parcours, ${report.captures.length} captures`);
}
process.exit(report.status === 'passed' ? 0 : 1);
