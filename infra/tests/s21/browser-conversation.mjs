import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { apiClient, createMember } from '../s10/runtime.mjs';
import { seed } from '../s10/fixtures.mjs';
import { assertPortsFree } from '../../dev/session.mjs';
import { childEnvironment, makeSession, root, sql, startApi, startPostgres, startStorefront, stopService } from './harness.mjs';

// S21d bounded recipe: conversational page editing through the administration (simulated provider), at four sizes.
// Resources v2-s21-b (4102/5102/3102/5542), empty database: remove .data/v2-s21-b to replay it.
// Playwright stays outside the repository. Chromium does not replace the Responsively check.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const out = path.join(root, 'docs/livraisons/S21/preuves/ui-s21d');
await mkdir(out, { recursive: true });
const sizes = [[1440, 900], [1024, 768], [390, 844], [360, 800]];
const report = { startedAt: new Date().toISOString(), browser: 'Chromium isolé (Playwright)', provider: 'simulation déterministe', status: 'running', captures: [], cases: [] };
const session = await makeSession({ persistent: true });
if (await access(session.postgresDir).then(() => true, () => false)) throw new Error(`La base ${session.id} existe déjà : supprimer .data/${session.id} pour rejouer cette recette depuis un état vide.`);
await assertPortsFree([session.apiPort, session.dashboardPort, session.storefrontPort, session.postgresPort]);
let db, api, shop, vite, browser;
async function check(name, work) { await work(); report.cases.push(name); console.log(`✓ ${name}`); }
const overflow = page => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const pageFields = 'id revision headVersion fencingToken';

try {
  db = await startPostgres(session); api = await startApi(session); shop = await startStorefront(session);
  const fixtures = await seed(session);
  const admin = apiClient(session); await admin.login();
  const be = apiClient(session, { channel: fixtures.channels.be.token }); await be.login();
  const product = (await be.query('mutation($input:CreateProductInput!){createProduct(input:$input){id}}', { input: { translations: [{ languageCode: 'fr', name: 'Carafe en verre soufflé', slug: 'carafe-soufflee', description: '' }] } })).createProduct.id;
  await be.query('mutation($input:[CreateProductVariantInput!]!){createProductVariants(input:$input){id}}', { input: [{ productId: product, sku: 'SD-CARAFE', price: 3490,
    stockLevels: [{ stockLocationId: fixtures.locations[0].id, stockOnHand: 12 }], translations: [{ languageCode: 'fr', name: 'Carafe en verre soufflé' }] }] });
  const document = { title: 'Notre table', blocks: [
    { id: 'intro', type: 'text', text: 'Des objets simples pour servir l’eau et le vin, soufflés à la main dans notre atelier de Namur.' },
    { id: 'carafe', type: 'product', productId: product },
    { id: 'livraison', type: 'text', text: 'Livraison en Belgique sous trois jours ouvrables.' }] };
  const pageId = (await be.query('mutation($input:CreateContentPageInput!){createContentPage(input:$input){id}}', { input: { slug: 'notre-table', languageCode: 'fr', document } })).createContentPage.id;
  await be.query('mutation($input:CreateContentPageInput!){createContentPage(input:$input){id}}', { input: { slug: 'livraison', languageCode: 'fr', document: { title: 'Livraison', blocks: [{ id: 't', type: 'text', text: 'Nos conditions de livraison.' }] } } });
  const password = fixtures.password;
  const merchant = await createMember(admin, [fixtures.channels.be.id], 's21d-marchand', password, ['ReadContent', 'EditContent', 'SelectContent', 'ProposeOperations', 'ApproveOperations', 'ExecuteOperations', 'ReadOperations']);
  const editorAccount = await createMember(admin, [fixtures.channels.be.id], 's21d-redaction', password, ['ReadContent', 'EditContent']);
  const otherAccount = await createMember(admin, [fixtures.channels.be.id], 's21d-autre', password, ['ReadContent', 'EditContent']);
  const other = apiClient(session, { channel: fixtures.channels.be.token }); await other.login(otherAccount.email, password);

  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--config', 'infra/tests/s21/vite.config.mts'], { cwd: root, env: childEnvironment(session), stdio: 'ignore' });
  const deadline = Date.now() + 180000;
  for (;;) {
    try { if ((await fetch(`http://127.0.0.1:${session.dashboardPort}/dashboard/`)).ok) break; } catch {}
    if (Date.now() > deadline || vite.exitCode !== null) throw new Error('Dashboard Vite indisponible.');
    await delay(500);
  }
  browser = await chromium.launch({ headless: true });
  const errors = [];
  const base = `http://127.0.0.1:${session.dashboardPort}/dashboard`;
  async function signIn(username, secret, target = '/conversation') {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-BE' });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${base}${target}`);
    await page.getByPlaceholder('Email', { exact: true }).fill(username);
    await page.getByPlaceholder('Password', { exact: true }).fill(secret);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForURL(/dashboard/); await page.waitForLoadState('networkidle');
    await page.locator('.conv').waitFor({ timeout: 60000 });
    if (!await page.getByText(/Canal Belgique/).count()) {
      await page.getByRole('button', { name: /Default channel/ }).click();
      await page.getByRole('menuitem', { name: /Belgique/ }).click();
      await page.getByText(/Canal Belgique/).waitFor();
    }
    return page;
  }
  let page = await signIn(merchant.email, password); globalThis.lastPage = page;
  const capture = async (name, target = page) => {
    const size = target.viewportSize();
    const measured = await overflow(target);
    const content = await target.evaluate(() => { const screen = document.querySelector('.conv'); return screen ? Math.ceil(screen.getBoundingClientRect().height) + 260 : 0; });
    if (content > size.height) { await target.setViewportSize({ width: size.width, height: content }); await delay(300); }
    await target.screenshot({ path: path.join(out, name), fullPage: true });
    if (content > size.height) await target.setViewportSize(size);
    report.captures.push({ name, width: size.width, height: size.height, capturedHeight: Math.max(size.height, content), overflow: measured });
  };
  const allSizes = async (prefix, target = page) => {
    for (const [width, height] of sizes) { await target.setViewportSize({ width, height }); await delay(250); await capture(`${prefix}-${width}.png`, target); }
    await target.setViewportSize({ width: 1440, height: 900 });
  };
  const two = async (prefix, target = page) => {
    for (const [width, height] of [sizes[0], sizes[2]]) { await target.setViewportSize({ width, height }); await delay(250); await capture(`${prefix}-${width}.png`, target); }
    await target.setViewportSize({ width: 1440, height: 900 });
  };
  const open = async () => { await page.goto(`${base}/conversation/${pageId}`); await page.getByRole('heading', { name: /^Notre table|^Table/ }).first().waitFor({ timeout: 60000 }); };
  const askFor = async text => {
    await page.getByLabel('Modification souhaitée').fill(text);
    await page.getByRole('button', { name: 'Préparer une proposition' }).click();
  };
  const versions = async () => (await sql(session, 'SELECT count(*)::int AS n FROM content_revision WHERE "pageId" = $1', [pageId])).rows[0].n;

  await check('Liste des pages et page sans proposition, simulation identifiée', async () => {
    await page.getByRole('link', { name: /Notre table/ }).waitFor();
    await allSizes('liste');
    await open();
    await page.getByText('Aucune proposition pour cette page.').waitFor();
    await page.locator('.conv-assistant').getByText('Simulation déterministe', { exact: true }).waitFor();
    await allSizes('vide');
  });

  await check('Demande → proposition et différences, la page n’a pas changé', async () => {
    await page.getByText('Formulations comprises par la simulation').click();
    await askFor('Titre : « Notre table d’hiver »\nRemplace « à la main » par « à la bouche »\nAjoute à la fin : « Livraison offerte dès 50 €. »');
    await page.getByRole('status').filter({ hasText: 'Proposition n° 1 prête' }).waitFor({ timeout: 30000 });
    const card = page.locator('.conv-proposal').first();
    await card.locator('ins', { hasText: 'bouche' }).waitFor();
    await card.locator('del', { hasText: 'main' }).waitFor();
    await card.getByText('titre modifié · 1 bloc(s) modifié(s) · 1 ajouté(s) · 2 inchangé(s)').waitFor();
    assert.equal(await versions(), 1);
    await allSizes('proposition');
  });

  await check('Approbation confirmée → nouvelle version, trace S12, rendu privé', async () => {
    await page.getByRole('button', { name: 'Approuver et appliquer' }).click();
    await page.getByText(/Créer une nouvelle version brouillon/).waitFor();
    await two('confirmation');
    await page.getByRole('button', { name: 'Confirmer et appliquer' }).click();
    await page.getByRole('status').filter({ hasText: 'Version v2 créée en brouillon' }).waitFor({ timeout: 30000 });
    await page.locator('.conv-trace').getByText('Action S12').waitFor();
    assert.equal(await versions(), 2);
    await page.getByRole('heading', { name: 'Version actuelle · v2' }).waitFor();
    await allSizes('appliquee');
    await page.getByRole('button', { name: 'Voir le rendu privé' }).click();
    const frame = page.frameLocator('iframe[title^="Rendu boutique"]');
    await frame.getByRole('heading', { name: 'Notre table d’hiver' }).waitFor({ timeout: 30000 });
    await frame.getByText('soufflés à la bouche dans notre atelier').waitFor();
    await frame.getByText('Livraison offerte dès 50 €.').waitFor();
    await page.getByRole('heading', { name: 'Rendu privé de v2' }).scrollIntoViewIfNeeded();
    await allSizes('rendu-prive');
  });

  await check('Demande partielle : la partie non comprise est affichée', async () => {
    await askFor('Déplace le bloc 3 en premier; rends le ton plus chaleureux');
    await page.getByRole('status').filter({ hasText: 'Proposition n° 2 prête' }).waitFor({ timeout: 30000 });
    await page.locator('.conv-proposal').first().getByText('Non appliqué :').waitFor();
    await two('partielle');
  });

  await check('Page modifiée par un autre éditeur avant l’approbation : refus, rien n’est écrasé', async () => {
    let p = (await other.query(`query($id:ID!){contentPage(id:$id){${pageFields}}}`, { id: pageId })).contentPage;
    p = (await other.query(`mutation($id:ID!,$r:Int!){acquireContentLease(pageId:$id,expectedRevision:$r){${pageFields}}}`, { id: pageId, r: p.revision })).acquireContentLease;
    p = (await other.query(`mutation($input:SaveContentVersionInput!){saveContentVersion(input:$input){${pageFields}}}`, { input: { pageId, expectedRevision: p.revision, fencingToken: p.fencingToken,
      document: { title: 'Table de l’équipe', blocks: [{ id: 'equipe', type: 'text', text: 'Version écrite par un autre éditeur pendant la relecture.' }] }, validate: false } })).saveContentVersion;
    await other.query('mutation($id:ID!,$t:Int!){releaseContentLease(pageId:$id,fencingToken:$t){id}}', { id: pageId, t: p.fencingToken });
    await page.getByRole('button', { name: 'Approuver et appliquer' }).click();
    await page.getByRole('button', { name: 'Confirmer et appliquer' }).click();
    await page.getByRole('alert').filter({ hasText: 'La page a changé depuis la proposition' }).waitFor({ timeout: 30000 });
    await page.getByRole('heading', { name: 'Version actuelle · v3' }).waitFor();
    assert.equal(await versions(), 3);
    await allSizes('conflit');
  });

  await check('Membre sans droits d’approbation : proposition consultable, aucun bouton d’application', async () => {
    const context = page.context();
    page = await signIn(editorAccount.email, password, `/conversation/${pageId}`); globalThis.lastPage = page;
    await askFor('Ajoute au début : « Ouvert le samedi. »');
    await page.getByRole('status').filter({ hasText: 'Proposition n° 3 prête' }).waitFor({ timeout: 30000 });
    await page.getByText(/Votre rôle ne permet pas d’approuver/).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Approuver et appliquer' }).count(), 0);
    await two('sans-droits');
    await page.context().close(); page = await signIn(merchant.email, password, `/conversation/${pageId}`); globalThis.lastPage = page;
    await context.close();
  });

  for (const [provider, prefix, pattern] of [['none', 'fournisseur-absent', /Aucun fournisseur de modèle/], ['paid', 'fournisseur-payant', /est payant/]]) {
    await check(`Fournisseur ${provider === 'none' ? 'absent' : 'payant'} : message avant tout appel, aucun champ de demande`, async () => {
      await stopService(api); api = await startApi(session, { env: { S21_EDIT_PROVIDER: provider } });
      await open();
      await page.getByRole('status').filter({ hasText: pattern }).waitFor({ timeout: 30000 });
      assert.equal(await page.getByLabel('Modification souhaitée').count(), 0);
      await (provider === 'none' ? allSizes : two)(prefix);
    });
  }

  report.pageErrors = errors;
  assert.deepEqual(errors, []);
  report.proposals = (await sql(session, 'SELECT sequence, state, "errorCode", "appliedVersion" FROM page_edit_proposal ORDER BY id')).rows;
  for (const item of report.captures) assert.ok(item.overflow <= 0, `${item.name} déborde de ${item.overflow} px`);
  report.status = 'passed';
} catch (error) {
  await globalThis.lastPage?.screenshot({ path: path.join(session.dataDir, 'echec-recette-s21d.png'), fullPage: true }).catch(() => {});
  report.status = 'failed'; report.error = String(error.stack).replaceAll(session.adminPassword, '[REDACTED]'); console.error(report.error);
} finally {
  await browser?.close();
  if (vite && vite.exitCode === null) { const exited = once(vite, 'exit'); vite.kill('SIGTERM'); await exited; }
  await stopService(shop); await stopService(api); if (db) await db.stop();
  await assertPortsFree([session.apiPort, session.dashboardPort, session.storefrontPort, session.postgresPort]).then(() => { report.portsFreed = true; }, () => { report.portsFreed = false; });
  report.finishedAt = new Date().toISOString();
  await writeFile(path.join(out, 'browser.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`S21d UI : ${report.status}, ${report.cases.length} parcours, ${report.captures.length} captures`);
}
process.exit(report.status === 'passed' ? 0 : 1);
