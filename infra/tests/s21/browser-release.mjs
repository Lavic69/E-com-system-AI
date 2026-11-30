import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { crc32, deflateSync } from 'node:zlib';
import { apiClient, createMember } from '../s10/runtime.mjs';
import { seed } from '../s10/fixtures.mjs';
import { assertPortsFree } from '../../dev/session.mjs';
import { childEnvironment, makeSession, root, sql, startApi, startPostgres, startStorefront, stopService } from './harness.mjs';

// S21c bounded recipe: publication, before/after comparison and rollback through the administration, then the published shop.
// Resources v2-s21-b (4102/5102/3102/5542). It starts from an empty database: remove .data/v2-s21-b to replay it.
// Playwright stays outside the repository. Chromium does not replace the Responsively check.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const out = path.join(root, 'docs/livraisons/S21/preuves/ui-s21c');
await mkdir(out, { recursive: true });
const sizes = [[1440, 900], [1024, 768], [390, 844], [360, 800]];
const report = { startedAt: new Date().toISOString(), browser: 'Chromium isolé (Playwright)', status: 'running', captures: [], cases: [] };
const session = await makeSession({ persistent: true });
if (await access(session.postgresDir).then(() => true, () => false)) throw new Error(`La base ${session.id} existe déjà : supprimer .data/${session.id} pour rejouer cette recette depuis un état vide.`);
await assertPortsFree([session.apiPort, session.dashboardPort, session.storefrontPort, session.postgresPort]);
let db, api, shop, vite, browser;
async function check(name, work) { await work(); report.cases.push(name); console.log(`✓ ${name}`); }
const overflow = page => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** Locally generated picture (no third-party image). */
function png(width, height) {
  const rows = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x++) {
      const band = y > height * 0.62 && y < height * 0.7;
      const glass = Math.hypot(x - width / 2, (y - height * 0.45) * 1.4) < height * 0.28;
      row.set(band ? [196, 178, 150] : glass ? [150, 186, 176] : [232, 226, 214], 1 + x * 3);
    }
    rows.push(row);
  }
  const chunk = (type, data) => {
    const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type), data])));
    return Buffer.concat([length, Buffer.from(type), data, crc]);
  };
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

const pageFields = 'id revision headVersion fencingToken';
async function selectPage(who, id, document) {
  let page = (await who.query(`query($id:ID!){contentPage(id:$id){${pageFields}}}`, { id })).contentPage;
  page = (await who.query(`mutation($id:ID!,$r:Int!){acquireContentLease(pageId:$id,expectedRevision:$r){${pageFields}}}`, { id, r: page.revision })).acquireContentLease;
  page = (await who.query(`mutation($input:SaveContentVersionInput!){saveContentVersion(input:$input){${pageFields}}}`, { input: { pageId: id, expectedRevision: page.revision, fencingToken: page.fencingToken, document, validate: true } })).saveContentVersion;
  page = (await who.query(`mutation($input:SelectContentVersionInput!){selectContentVersion(input:$input){${pageFields}}}`, { input: { pageId: id, expectedRevision: page.revision, fencingToken: page.fencingToken, version: page.headVersion } })).selectContentVersion;
  await who.query(`mutation($id:ID!,$t:Int!){releaseContentLease(pageId:$id,fencingToken:$t){id}}`, { id, t: page.fencingToken });
}
const entryFields = 'id revision headVersion fencingToken';
async function saveEntry(who, entry, document) {
  entry = (await who.query(`mutation($id:ID!,$r:Int!){acquireSiteLease(entryId:$id,expectedRevision:$r){${entryFields}}}`, { id: entry.id, r: entry.revision })).acquireSiteLease;
  entry = (await who.query(`mutation($input:SaveSiteVersionInput!){saveSiteVersion(input:$input){${entryFields}}}`, { input: { entryId: entry.id, expectedRevision: entry.revision, fencingToken: entry.fencingToken, document, validate: true } })).saveSiteVersion;
  return (await who.query(`mutation($id:ID!,$t:Int!){releaseSiteLease(entryId:$id,fencingToken:$t){${entryFields}}}`, { id: entry.id, t: entry.fencingToken })).releaseSiteLease;
}
const createEntry = async (who, kind, handle, document) => saveEntry(who, (await who.query(`mutation($input:CreateSiteEntryInput!){createSiteEntry(input:$input){${entryFields}}}`, { input: { kind, handle, document } })).createSiteEntry, document);

try {
  db = await startPostgres(session); api = await startApi(session); shop = await startStorefront(session);
  const fixtures = await seed(session);
  const admin = apiClient(session); await admin.login();
  await admin.query('mutation($input:UpdateChannelInput!){updateChannel(input:$input){... on Channel{id}}}', { input: { id: fixtures.channels.be.id, availableLanguageCodes: ['fr', 'en'] } });
  const be = apiClient(session, { channel: fixtures.channels.be.token }); await be.login();
  const product = async (slug, names, sku, price) => {
    const created = (await be.query('mutation($input:CreateProductInput!){createProduct(input:$input){id}}', { input: { translations: Object.entries(names).map(([languageCode, name]) => ({ languageCode, name, slug, description: '' })) } })).createProduct;
    await be.query('mutation($input:[CreateProductVariantInput!]!){createProductVariants(input:$input){id}}', { input: [{ productId: created.id, sku, price,
      stockLevels: [{ stockLocationId: fixtures.locations[0].id, stockOnHand: 12 }], translations: Object.entries(names).map(([languageCode, name]) => ({ languageCode, name })) }] });
    return created.id;
  };
  const carafe = await product('carafe-soufflee', { fr: 'Carafe en verre soufflé', en: 'Blown glass carafe' }, 'SC-CARAFE', 3490);
  const verre = await product('verre-a-eau', { fr: 'Verre à eau', en: 'Water glass' }, 'SC-VERRE', 990);
  const text = { fr: 'Des objets simples pour servir l’eau et le vin, fabriqués en petites séries à Namur.', en: 'Simple objects to serve water and wine, made in small batches in Namur.' };
  const table = (language, intro) => ({ title: language === 'fr' ? 'Notre table' : 'Our table', blocks: [{ id: 'intro', type: 'text', text: intro }, { id: 'carafe', type: 'product', productId: carafe }] });
  const pages = {};
  for (const [language, slug] of [['fr', 'notre-table'], ['en', 'our-table']]) {
    pages[language] = (await be.query('mutation($input:CreateContentPageInput!){createContentPage(input:$input){id}}', { input: { slug, languageCode: language, document: table(language, text[language]) } })).createContentPage.id;
    await selectPage(be, pages[language], table(language, text[language]));
  }
  const form = new FormData();
  form.set('operations', JSON.stringify({ query: 'mutation($input:[CreateAssetInput!]!){createAssets(input:$input){... on Asset{id}}}', variables: { input: [{ file: null }] } }));
  form.set('map', JSON.stringify({ 0: ['variables.input.0.file'] }));
  form.set('0', new Blob([png(800, 500)], { type: 'image/png' }), 'carafe-atelier.png');
  const asset = (await be.query('', {}, form)).createAssets[0];
  const media = await createEntry(be, 'media', 'carafe-atelier', { assetId: asset.id, translations: { en: { alt: 'Glass carafe on an oak table', caption: 'Blown in the workshop' }, fr: { alt: 'Carafe en verre posée sur une table en chêne', caption: 'Soufflée à l’atelier' } } });
  const article = await createEntry(be, 'article', 'carafe-soufflee', { coverMediaId: media.id, translations: {
    en: { slug: 'a-mouth-blown-carafe', title: 'A mouth-blown carafe', summary: 'How the workshop shapes each piece.', blocks: [{ id: 't', type: 'text', text: 'Each carafe is blown, then left to cool for a night.' }, { id: 'p', type: 'product', productId: carafe }] },
    fr: { slug: 'une-carafe-soufflee', title: 'Une carafe soufflée à la bouche', summary: 'Comment l’atelier façonne chaque pièce.', blocks: [{ id: 't', type: 'text', text: 'Chaque carafe est soufflée, puis refroidit une nuit entière.' }, { id: 'p', type: 'product', productId: carafe }] } } });
  const links = [
    { id: 'table', labels: { en: 'Our table', fr: 'Notre table' }, target: { type: 'page', pages: { en: pages.en, fr: pages.fr } } },
    { id: 'journal', labels: { en: 'Journal', fr: 'Le journal' }, target: { type: 'article', entryId: article.id } }];
  let navigation = await createEntry(be, 'navigation', 'principale', { items: links });
  const settings = accent => ({ accent, font: 'serif', logoMediaId: media.id, footer: { en: 'Glass workshop in Namur. Local recipe shop.', fr: 'Atelier de verre à Namur. Boutique de recette locale.' } });
  let theme = await createEntry(be, 'theme', 'boutique', settings('foret'));
  const password = fixtures.password;
  await createMember(admin, [fixtures.channels.be.id], 's21c-lecture', password, ['ReadContent', 'EditContent']);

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
  async function signIn(username, secret) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-BE' });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => void dialog.accept());
    await page.goto(`${base}/publication`);
    await page.getByPlaceholder('Email', { exact: true }).fill(username);
    await page.getByPlaceholder('Password', { exact: true }).fill(secret);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForURL(/dashboard/); await page.waitForLoadState('networkidle');
    return page;
  }
  const page = await signIn(session.adminUsername, session.adminPassword); globalThis.lastPage = page;
  /** Width and overflow are those of the declared viewport. The administration scrolls inside its own container, so the
   * viewport is made as tall as the screen's content for the picture, then restored: one capture shows the whole screen. */
  const capture = async (name, target = page) => {
    const size = target.viewportSize();
    const measured = await overflow(target);
    const content = await target.evaluate(() => { const screen = document.querySelector('.rel'); return screen ? Math.ceil(screen.getBoundingClientRect().height) + 260 : 0; });
    if (content > size.height) { await target.setViewportSize({ width: size.width, height: content }); await delay(300); }
    await target.screenshot({ path: path.join(out, name), fullPage: true });
    if (content > size.height) await target.setViewportSize(size);
    report.captures.push({ name, width: size.width, height: size.height, capturedHeight: Math.max(size.height, content), overflow: measured });
  };
  /** Same state at the four sizes: the viewport changes, the page is not reloaded. */
  const allSizes = async (prefix, target = page) => {
    for (const [width, height] of sizes) { await target.setViewportSize({ width, height }); await delay(250); await capture(`${prefix}-${width}.png`, target); }
    await target.setViewportSize({ width: 1440, height: 900 });
  };
  const two = async (prefix, target = page) => {
    for (const [width, height] of [sizes[0], sizes[2]]) { await target.setViewportSize({ width, height }); await delay(250); await capture(`${prefix}-${width}.png`, target); }
    await target.setViewportSize({ width: 1440, height: 900 });
  };
  const status = pattern => page.getByRole('status').filter({ hasText: pattern }).waitFor({ timeout: 30000 });
  const reload = async () => { await page.goto(`${base}/publication`); await page.getByRole('heading', { name: 'Publication de la boutique' }).waitFor({ timeout: 60000 }); };
  /** Reserves the publication unless this member already holds it (a lease lasts five minutes). */
  const reserve = async () => {
    const button = page.getByRole('button', { name: 'Réserver la publication' });
    if (await button.count()) { await button.click(); await status(/Publication réservée/); }
    else await page.getByText('Vous avez réservé la publication').waitFor();
  };
  const privateFrame = () => page.frameLocator('iframe[title^="Rendu privé"]');
  const liveFrame = () => page.frameLocator('iframe[title="Rendu de la version en ligne"]');

  await check('Connexion, canal Belgique, état initial : rien n’est publié', async () => {
    await page.getByRole('heading', { name: 'Publication de la boutique' }).waitFor({ timeout: 60000 });
    await page.getByRole('button', { name: /Default channel/ }).click();
    await page.getByRole('menuitem', { name: /Belgique/ }).click();
    await page.getByText(/Canal Belgique/).waitFor();
    await page.getByText('Rien n’est publié pour ce marché.').waitFor();
    await page.getByText('Aucune publication pour ce marché.').waitFor();
    assert.ok(await page.getByRole('button', { name: 'Construire l’artefact' }).isDisabled(), 'construction impossible sans réservation');
    await allSizes('etat-initial');
  });

  await check('Réservation, construction du premier artefact, rendu privé du candidat, première publication', async () => {
    await reserve();
    await page.getByRole('button', { name: 'Construire l’artefact' }).click();
    await status(/Artefact artifact-1 construit et vérifié/);
    await page.getByRole('heading', { name: /Comparer artifact-1/ }).waitFor();
    await page.getByText(/tout le contenu de cet artefact serait publié pour la première fois/).waitFor();
    await privateFrame().locator('.shop__title').waitFor({ timeout: 30000 });
    assert.match(await privateFrame().locator('.preview__badge').innerText(), /artefact non publié/);
    await allSizes('premier-candidat');
    await page.getByRole('button', { name: 'Publier artifact-1' }).click();
    await status(/artifact-1 est en ligne/);
    await page.locator('[data-publication]').first().getByText('En ligne').waitFor();
    await allSizes('premiere-publication');
  });

  await check('Contenu modifié : comparaison avant/après, version par version puis rendus côte à côte', async () => {
    await selectPage(be, pages.fr, table('fr', 'Nouvelle collection d’hiver : des carafes plus hautes, soufflées à Namur pour les grandes tablées.'));
    navigation = await saveEntry(be, navigation, { items: [...links, { id: 'carafe', labels: { en: 'The carafe', fr: 'La carafe' }, target: { type: 'product', productId: carafe } }] });
    theme = await saveEntry(be, theme, settings('prune'));
    await reload();
    await page.getByText('Des versions sélectionnées ou validées ne sont pas en ligne.').waitFor();
    await reserve();
    await page.getByRole('button', { name: 'Construire l’artefact' }).click();
    await status(/Artefact artifact-2 construit/);
    await page.locator('.rel-table tbody tr').first().waitFor();
    assert.deepEqual((await page.locator('.rel-table tbody tr').evaluateAll(rows => rows.map(row => row.dataset.change))).sort(), ['changed', 'changed', 'changed']);
    await privateFrame().locator('.shop__title').waitFor({ timeout: 30000 });
    await page.getByLabel('Adresse à afficher').selectOption({ label: 'FR · Notre table (/notre-table)' });
    await privateFrame().getByText(/Nouvelle collection d’hiver/).waitFor({ timeout: 30000 });
    await liveFrame().getByText(/fabriqués en petites séries à Namur/).waitFor({ timeout: 30000 });
    assert.equal(await privateFrame().locator('.shop__nav a').count(), 3);
    assert.equal(await liveFrame().locator('.shop__nav a').count(), 2);
    assert.match(await privateFrame().locator('main').getAttribute('class'), /shop--accent-prune/);
    assert.match(await liveFrame().locator('main').getAttribute('class'), /shop--accent-foret/);
    await allSizes('comparaison');
    await page.getByRole('button', { name: 'artifact-2', exact: true }).click();
    await privateFrame().getByText(/Nouvelle collection d’hiver/).waitFor({ timeout: 30000 });
    await two('comparaison-candidat-seul');
    await page.getByRole('button', { name: 'Les deux', exact: true }).click();
  });

  await check('Publication de la deuxième version, puis retour arrière vers la première', async () => {
    await page.getByRole('button', { name: 'Publier artifact-2' }).click();
    await status(/artifact-2 est en ligne/);
    assert.equal(await page.locator('[data-publication]').count(), 2);
    await two('deuxieme-publication');
    const before = (await sql(session, 'SELECT count(*)::int AS n, coalesce(max(version), 0)::int AS v FROM content_revision')).rows[0];
    await page.locator('[data-publication$="-1"]').getByRole('button', { name: 'Comparer et revenir à cette version' }).click();
    await page.getByRole('heading', { name: /Comparer artifact-1/ }).waitFor();
    await privateFrame().locator('.shop__title').waitFor({ timeout: 30000 });
    await allSizes('avant-retour-arriere');
    await page.getByRole('button', { name: /^Revenir à pub-/ }).click();
    await status(/La boutique sert de nouveau la version de pub-/);
    assert.equal(await page.locator('[data-publication]').count(), 3);
    await page.locator('[data-publication]').first().getByText(/Retour arrière vers pub-/).waitFor();
    await page.getByText('Des versions sélectionnées ou validées ne sont pas en ligne.').waitFor();
    assert.deepEqual((await sql(session, 'SELECT count(*)::int AS n, coalesce(max(version), 0)::int AS v FROM content_revision')).rows[0], before);
    await allSizes('retour-arriere');
  });

  await check('États de refus lisibles : construction impossible, conflit de version, bail expiré, lecture seule', async () => {
    const broken = (await be.query('mutation($input:CreateContentPageInput!){createContentPage(input:$input){id}}', { input: { slug: 'verres', languageCode: 'fr', document: { title: 'Nos verres', blocks: [{ id: 'p', type: 'product', productId: verre }] } } })).createContentPage.id;
    await selectPage(be, broken, { title: 'Nos verres', blocks: [{ id: 't', type: 'text', text: 'Les verres de l’atelier.' }, { id: 'p', type: 'product', productId: verre }] });
    await be.query('mutation($id:ID!){deleteProduct(id:$id){result}}', { id: verre });
    await reload();
    await page.locator('[data-issue="REFERENCE_MISSING"]').waitFor();
    assert.ok(await page.getByRole('button', { name: /onstruire l’artefact/ }).isDisabled(), 'aucune construction tant qu’un point bloque');
    await two('construction-impossible');
    await selectPage(be, broken, { title: 'Nos verres', blocks: [{ id: 't', type: 'text', text: 'Les verres de l’atelier reviennent bientôt.' }] });
    await reload();
    await reserve();
    await page.getByRole('button', { name: /onstruire l’artefact/ }).click();
    await status(/construit et vérifié/);
    await privateFrame().locator('.shop__title').waitFor({ timeout: 30000 });
    // Another editor selects a new version while the comparison is open.
    await selectPage(be, pages.en, table('en', 'Winter collection: taller carafes, blown in Namur.'));
    await page.getByRole('button', { name: /^Publier artifact-/ }).click();
    await page.getByRole('alert').filter({ hasText: /a changé depuis le chargement/ }).waitFor({ timeout: 30000 });
    await two('conflit-version');
    await reload();
    await reserve();
    await sql(session, 'UPDATE site_publication_pointer SET "expiresAt" = now() - interval \'1 second\' WHERE "channelId" = $1', [fixtures.channels.be.id]);
    await page.getByRole('button', { name: /onstruire l’artefact/ }).click();
    await page.getByRole('alert').filter({ hasText: /réservation de publication a expiré/ }).waitFor({ timeout: 30000 });
    await two('bail-expire');
    const reader = await signIn('s21c-lecture@local.test', password); globalThis.lastPage = reader;
    await reader.getByRole('heading', { name: 'Publication de la boutique' }).waitFor({ timeout: 60000 });
    await reader.getByText('Consultation en lecture seule').waitFor();
    assert.equal(await reader.getByRole('button', { name: /Réserver|Construire|Publier|Revenir à/ }).count(), 0);
    await two('lecture-seule', reader);
    await reader.context().close(); globalThis.lastPage = page;
  });

  await check('Boutique publiée : sommaire, page, article et produit aux quatre dimensions, images chargées', async () => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-BE' });
    const sf = await context.newPage(); globalThis.lastPage = sf;
    sf.on('pageerror', error => errors.push(error.message));
    const origin = `http://127.0.0.1:${session.storefrontPort}`;
    for (const [name, pathname, ready] of [['boutique-sommaire', '/belgique/fr', '.links'], ['boutique-page', '/belgique/fr/notre-table', '.product'],
      ['boutique-article', '/belgique/fr/blog/une-carafe-soufflee', '[data-block="cover"] img'], ['boutique-produit', '/belgique/en/produits/carafe-soufflee', '.product']]) {
      const response = await sf.goto(`${origin}${pathname}`);
      assert.equal(response.status(), 200, pathname);
      await sf.locator(ready).first().waitFor();
      for (const image of await sf.locator('img').all()) assert.ok(await image.evaluate(element => element.complete && element.naturalWidth > 0), `image chargée sur ${pathname}`);
      await allSizes(name, sf);
    }
    assert.equal((await sf.goto(`${origin}/belgique/fr/verres`)).status(), 404, 'page sélectionnée mais non publiée : absente');
    await context.close(); globalThis.lastPage = page;
  });

  report.pageErrors = errors;
  assert.deepEqual(errors, []);
  report.publications = (await sql(session, 'SELECT revision, kind, "artifactId" FROM site_publication ORDER BY id')).rows;
  for (const item of report.captures) assert.ok(item.overflow <= 0, `${item.name} déborde de ${item.overflow} px`);
  report.status = 'passed';
} catch (error) {
  await globalThis.lastPage?.screenshot({ path: path.join(session.dataDir, 'echec-recette-s21c.png'), fullPage: true }).catch(() => {});
  report.status = 'failed'; report.error = String(error.stack).replaceAll(session.adminPassword, '[REDACTED]'); console.error(report.error);
} finally {
  await browser?.close();
  if (vite && vite.exitCode === null) { const exited = once(vite, 'exit'); vite.kill('SIGTERM'); await exited; }
  await stopService(shop); await stopService(api); if (db) await db.stop();
  await assertPortsFree([session.apiPort, session.dashboardPort, session.storefrontPort, session.postgresPort]).then(() => { report.portsFreed = true; }, () => { report.portsFreed = false; });
  report.finishedAt = new Date().toISOString();
  await writeFile(path.join(out, 'browser.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`S21c UI : ${report.status}, ${report.cases.length} parcours, ${report.captures.length} captures`);
}
process.exit(report.status === 'passed' ? 0 : 1);
