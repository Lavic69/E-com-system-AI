import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { crc32, deflateSync } from 'node:zlib';
import { apiClient } from '../s10/runtime.mjs';
import { seed } from '../s10/fixtures.mjs';
import { assertPortsFree } from '../../dev/session.mjs';
import { childEnvironment, makeSession, root, sql, startApi, startPostgres, startStorefront, stopService } from './harness.mjs';

// S21b bounded recipe: navigation, blog, media and theme edited through the administration, then rendered.
// Same resources as browser.mjs (v2-s21-b: 4102/5102/3102/5542), own captures directory. Playwright stays outside the repository.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const out = path.join(root, 'docs/livraisons/S21/preuves/ui-s21b');
await mkdir(out, { recursive: true });
const sizes = [[1440, 900], [1024, 768], [390, 844], [360, 800]];
const report = { startedAt: new Date().toISOString(), browser: 'Chromium isolé (Playwright)', status: 'running', captures: [], cases: [] };
const session = await makeSession({ persistent: true });
await assertPortsFree([session.apiPort, session.dashboardPort, session.storefrontPort, session.postgresPort]);
let db, api, shop, vite, browser;
const stateFile = path.join(session.dataDir, 'recipe-state-s21b.json');
async function check(name, work) { await work(); report.cases.push(name); console.log(`✓ ${name}`); }
async function overflow(page) { return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); }

/** Solid-colour PNG with a lighter band, generated locally (no third-party image). */
function png(width, height) {
  const rows = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x++) {
      const band = y > height * 0.62 && y < height * 0.7;
      const glass = Math.hypot(x - width / 2, (y - height * 0.45) * 1.4) < height * 0.28;
      const [r, g, b] = band ? [196, 178, 150] : glass ? [150, 186, 176] : [232, 226, 214];
      row.set([r, g, b], 1 + x * 3);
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
async function upload(client, name) {
  const form = new FormData();
  form.set('operations', JSON.stringify({ query: 'mutation($input:[CreateAssetInput!]!){createAssets(input:$input){... on Asset{id name} ... on ErrorResult{errorCode}}}', variables: { input: [{ file: null }] } }));
  form.set('map', JSON.stringify({ 0: ['variables.input.0.file'] }));
  form.set('0', new Blob([png(800, 500)], { type: 'image/png' }), name);
  return (await client.query('', {}, form)).createAssets[0];
}

try {
  db = await startPostgres(session); api = await startApi(session); shop = await startStorefront(session);
  let state;
  try { state = JSON.parse(await readFile(stateFile, 'utf8')); } catch {
    const fixtures = await seed(session);
    const admin = apiClient(session); await admin.login();
    await admin.query('mutation($input:UpdateChannelInput!){updateChannel(input:$input){... on Channel{id}}}', { input: { id: fixtures.channels.be.id, availableLanguageCodes: ['fr', 'en'] } });
    const be = apiClient(session, { channel: fixtures.channels.be.token }); await be.login();
    const csv = 'key,name,sku,price,stock\nsb-carafe,Carafe en verre soufflé,SB-CARAFE,3490,7\nsb-verre,Verre à eau,SB-VERRE,990,4';
    const variables = { csv, location: fixtures.locations[0].id };
    const preview = (await be.query('query($csv:String!,$location:ID!){previewCatalogueImport(csv:$csv,stockLocationId:$location){previewHash}}', variables)).previewCatalogueImport;
    const rows = (await be.query('mutation($csv:String!,$location:ID!,$hash:String!){applyCatalogueImport(csv:$csv,stockLocationId:$location,previewHash:$hash){rows{productId}}}', { ...variables, hash: preview.previewHash })).applyCatalogueImport.rows;
    const create = async (slug, lang, document) => (await be.query('mutation($input:CreateContentPageInput!){createContentPage(input:$input){id}}', { input: { slug, languageCode: lang, document } })).createContentPage.id;
    const fr = await create('notre-table', 'fr', { title: 'Notre table', blocks: [
      { id: 'intro', type: 'text', text: 'Des objets simples pour servir l’eau et le vin, fabriqués en petites séries.' }, { id: 'carafe', type: 'product', productId: rows[0].productId }] });
    const en = await create('our-table', 'en', { title: 'Our table', blocks: [
      { id: 'intro', type: 'text', text: 'Simple objects to serve water and wine, made in small batches.' }, { id: 'carafe', type: 'product', productId: rows[0].productId }] });
    const asset = await upload(be, 'carafe-atelier.png');
    state = { channels: { be: fixtures.channels.be.token }, pages: { fr, en }, products: rows.map(row => row.productId), asset, run: 0 };
  }
  state.run++;
  await writeFile(stateFile, JSON.stringify(state), { mode: 0o600 });
  const be = apiClient(session, { channel: state.channels.be }); await be.login();
  const entries = async kind => (await be.query('query($k:String!){siteEntries(kind:$k,take:100){items{id handle revision fencingToken}}}', { k: kind })).siteEntries.items;

  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--config', 'infra/tests/s21/vite.config.mts'], { cwd: root, env: childEnvironment(session), stdio: 'ignore' });
  const deadline = Date.now() + 180000;
  for (;;) {
    try { if ((await fetch(`http://127.0.0.1:${session.dashboardPort}/dashboard/`)).ok) break; } catch {}
    if (Date.now() > deadline || vite.exitCode !== null) throw new Error('Dashboard Vite indisponible.');
    await delay(500);
  }
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-BE' });
  const errors = []; const page = await context.newPage(); globalThis.lastPage = page;
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => void dialog.accept());
  const base = `http://127.0.0.1:${session.dashboardPort}/dashboard`;
  const capture = async (name, { fullPage = true, target = page } = {}) => {
    await target.screenshot({ path: path.join(out, name), fullPage });
    const size = target.viewportSize();
    report.captures.push({ name, width: size.width, height: size.height, overflow: await overflow(target) });
  };
  const allSizes = async (prefix, url, ready) => {
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height }); await page.goto(url); await ready();
      await capture(`${prefix}-${width}.png`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  };
  const block = name => page.locator('fieldset.site-block', { has: page.locator('legend', { hasText: name }) });
  const saved = async pattern => { await page.getByRole('status').filter({ hasText: pattern }).waitFor({ timeout: 30000 }); };

  await check('Connexion et canal Belgique', async () => {
    await page.goto(`${base}/site/navigation`);
    await page.getByPlaceholder('Email', { exact: true }).fill(session.adminUsername);
    await page.getByPlaceholder('Password', { exact: true }).fill(session.adminPassword);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForURL(/dashboard/); await page.waitForLoadState('networkidle');
    await page.getByRole('heading', { name: 'Navigation', exact: true }).first().waitFor({ timeout: 60000 });
    await page.getByRole('button', { name: /Default channel/ }).click();
    await page.getByRole('menuitem', { name: /Belgique/ }).click();
    await page.getByText(/Canal Belgique/).waitFor();
  });

  const mediaHandle = `photo-carafe-${state.run}`;
  let mediaId;
  await check('Média créé puis modifié depuis l’administration', async () => {
    await page.goto(`${base}/site/media`);
    await page.getByRole('button', { name: 'Ajouter un média' }).click();
    await page.getByLabel('Identifiant').fill(mediaHandle);
    await page.getByRole('button', { name: 'Créer le brouillon' }).click();
    await page.getByRole('heading', { name: /Nouveau média/ }).waitFor();
    await page.locator('.site-asset').filter({ hasText: state.asset.name }).first().click();
    await page.getByLabel('Texte alternatif (FR)').fill('Carafe en verre posée sur une table en chêne');
    await page.getByLabel('Texte alternatif (EN)').fill('Glass carafe on an oak table');
    await page.getByRole('button', { name: 'Créer le brouillon' }).click();
    await page.waitForURL(/\/site\/media\/\d+$/);
    mediaId = page.url().split('/').at(-1);
    await page.getByRole('button', { name: 'Réserver l’édition' }).click();
    await page.getByText('Votre réservation est active').waitFor();
    await page.getByLabel('Légende (FR, facultative)').fill('Verre soufflé à la bouche, atelier de Namur.');
    await page.getByLabel('Légende (EN, facultative)').fill('Mouth-blown glass, Namur workshop.');
    await page.getByRole('button', { name: 'Enregistrer et valider' }).click();
    await saved(/Version v2 enregistrée et validée/);
    await page.getByRole('button', { name: 'Libérer' }).click();
    await saved(/Réservation libérée/);
    await allSizes('dashboard-media', page.url(), () => page.getByRole('button', { name: /v2 · Validée/ }).waitFor());
  });

  const articleHandle = `carafe-soufflee-${state.run}`;
  let articleId;
  await check('Article créé en français, traduction anglaise signalée puis ajoutée, rendus FR et EN', async () => {
    await page.goto(`${base}/site/article`);
    await page.getByRole('button', { name: 'Écrire un article' }).click();
    await page.getByLabel('Identifiant').fill(articleHandle);
    await page.getByRole('button', { name: 'Créer le brouillon' }).click();
    await page.getByRole('heading', { name: /Nouvel article/ }).waitFor();
    await page.getByLabel('Image de couverture').selectOption(mediaId);
    await page.getByLabel('Titre (FR)').fill('Une carafe soufflée à la bouche');
    await page.getByLabel('Adresse (FR)').fill(articleHandle);
    await page.getByLabel('Chapô (FR)').fill('Comment nous fabriquons nos carafes, une à une.');
    await block('Version FR').getByRole('button', { name: 'Ajouter un texte' }).click();
    await page.getByLabel('Texte du bloc 1 (FR)').fill('Chaque carafe passe par le four trois fois.\n\nLe col est façonné à la pince.');
    await block('Version FR').getByRole('button', { name: 'Ajouter un produit' }).click();
    await page.getByLabel('Identifiant du produit').fill(state.products[0]);
    await page.getByRole('button', { name: 'Créer le brouillon' }).click();
    await page.waitForURL(/\/site\/article\/\d+$/);
    articleId = page.url().split('/').at(-1);
    await page.getByRole('button', { name: 'Vérifier les liens et traductions' }).click();
    await page.getByText('Article : traduction EN manquante.').waitFor();
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      await page.setViewportSize({ width, height }); await page.getByText('Article : traduction EN manquante.').scrollIntoViewIfNeeded();
      await capture(`dashboard-article-traduction-manquante-${width}.png`, { fullPage: false });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: 'Réserver l’édition' }).click();
    await page.getByText('Votre réservation est active').waitFor();
    await page.getByLabel('Titre (EN)').fill('A mouth-blown carafe');
    await page.getByLabel('Adresse (EN)').fill(`blown-carafe-${state.run}`);
    await page.getByLabel('Chapô (EN)').fill('How we make our carafes, one by one.');
    await block('Version EN').getByRole('button', { name: 'Ajouter un texte' }).click();
    await page.getByLabel('Texte du bloc 1 (EN)').fill('Each carafe goes through the furnace three times.');
    await page.getByRole('button', { name: 'Enregistrer et valider' }).click();
    await saved(/Version v2 enregistrée et validée/);
    await page.getByRole('button', { name: 'Libérer' }).click();
    await saved(/Réservation libérée/);
    for (const [language, title] of [['FR', 'Une carafe soufflée à la bouche'], ['EN', 'A mouth-blown carafe']]) {
      await page.getByRole('button', { name: `Rendu ${language}` }).click();
      await page.frameLocator('iframe').getByRole('heading', { name: title }).waitFor({ timeout: 30000 });
    }
    assert.match(await page.frameLocator('iframe').locator('figcaption').first().innerText(), /Mouth-blown glass/);
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await page.frameLocator('iframe').getByRole('heading', { name: 'A mouth-blown carafe' }).waitFor(); await delay(500);
      await capture(`dashboard-article-${width}.png`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  let navId;
  await check('Navigation créée puis modifiée, lien cassé signalé avant enregistrement', async () => {
    const existing = (await entries('navigation')).find(item => item.handle === 'principale');
    if (existing) navId = existing.id;
    else {
      await page.goto(`${base}/site/navigation`);
      await page.getByRole('button', { name: 'Créer une navigation' }).click();
      await page.getByLabel('Identifiant').fill('principale');
      await page.getByRole('button', { name: 'Créer le brouillon' }).click();
      await page.waitForURL(/\/site\/navigation\/\d+$/);
      navId = page.url().split('/').at(-1);
    }
    await page.goto(`${base}/site/navigation/${navId}`);
    await page.getByRole('button', { name: 'Réserver l’édition' }).click();
    await page.getByText('Votre réservation est active').waitFor();
    while (await page.getByRole('button', { name: /^Retirer le lien/ }).count()) await page.getByRole('button', { name: /^Retirer le lien/ }).first().click();
    await page.getByRole('button', { name: 'Ajouter un lien' }).click();
    const first = block('Lien 1');
    await first.getByLabel('Libellé FR').fill('Notre table'); await first.getByLabel('Libellé EN').fill('Our table');
    await first.getByLabel('Page FR').selectOption(state.pages.fr); await first.getByLabel('Page EN').selectOption(state.pages.en);
    await page.getByRole('button', { name: 'Ajouter un lien' }).click();
    const second = block('Lien 2');
    await second.getByLabel('Libellé FR').fill('Le journal'); await second.getByLabel('Libellé EN').fill('Journal');
    await second.getByLabel('Destination').selectOption('article');
    await second.locator('label').filter({ hasText: /^Article/ }).locator('select').selectOption(articleId);
    await page.getByRole('button', { name: 'Ajouter un lien' }).click();
    const third = block('Lien 3');
    await third.getByLabel('Libellé FR').fill('Ancienne collection'); await third.getByLabel('Libellé EN').fill('Old collection');
    await third.getByLabel('Destination').selectOption('product');
    await third.getByLabel('Identifiant du produit').fill('999999');
    await page.getByRole('button', { name: 'Vérifier les liens et traductions' }).click();
    await page.getByText('Le produit #999999 est absent de ce canal ou supprimé.').waitFor();
    await page.getByRole('button', { name: 'Enregistrer et valider' }).click();
    await page.getByText(/Rien n’a été enregistré : un lien pointe/).waitFor();
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      await page.setViewportSize({ width, height }); await page.getByText(/Rien n’a été enregistré : un lien pointe/).scrollIntoViewIfNeeded();
      assert.ok(await page.getByText('Le produit #999999 est absent de ce canal ou supprimé.').isVisible());
      await capture(`dashboard-navigation-lien-casse-${width}.png`, { fullPage: false });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: 'Retirer le lien 3' }).click();
    await page.getByRole('button', { name: 'Enregistrer et valider' }).click();
    await saved(/enregistrée et validée/);
    await page.getByRole('button', { name: 'Libérer' }).click();
    await saved(/Réservation libérée/);
    await allSizes('dashboard-navigation', `${base}/site/navigation/${navId}`, () => page.getByRole('heading', { name: /Comparer la version/ }).waitFor());
  });

  await check('Navigation : conflit avec un autre éditeur, rien n’est écrasé', async () => {
    await page.goto(`${base}/site/navigation/${navId}`);
    await page.getByRole('button', { name: 'Réserver l’édition' }).waitFor();
    // Another editor saves behind this screen.
    const entry = (await entries('navigation')).find(item => item.id === navId);
    const held = (await be.query('mutation($id:ID!,$r:Int!){acquireSiteLease(entryId:$id,expectedRevision:$r){id revision fencingToken}}', { id: navId, r: entry.revision })).acquireSiteLease;
    const head = (await be.query('query($id:ID!){siteEntry(id:$id){versions{document}}}', { id: navId })).siteEntry.versions[0].document;
    const other = { items: head.items.map(item => item.id === head.items[0].id ? { ...item, labels: { ...item.labels, fr: 'Notre grande table' } } : item) };
    const after = (await be.query('mutation($input:SaveSiteVersionInput!){saveSiteVersion(input:$input){id revision fencingToken headVersion}}', { input: { entryId: navId, expectedRevision: held.revision, fencingToken: held.fencingToken, document: other, validate: true } })).saveSiteVersion;
    await be.query('mutation($id:ID!,$t:Int!){releaseSiteLease(entryId:$id,fencingToken:$t){id}}', { id: navId, t: after.fencingToken });
    await page.getByRole('button', { name: 'Réserver l’édition' }).click();
    await page.getByText(/Ce contenu a changé depuis son chargement/).waitFor();
    for (const [width, height] of [[1440, 900], [390, 844]]) {
      await page.setViewportSize({ width, height }); await page.getByText(/Ce contenu a changé depuis son chargement/).scrollIntoViewIfNeeded();
      await capture(`dashboard-navigation-conflit-${width}.png`, { fullPage: false });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: 'Recharger l’historique' }).click();
    await page.getByText(/Votre saisie repose sur la révision/).waitFor();
    await page.getByRole('button', { name: 'Reprendre la dernière version' }).click();
    assert.equal(await block('Lien 1').getByLabel('Libellé FR').inputValue(), 'Notre grande table');
  });

  await check('Réglages du thème créés puis modifiés, rendu autour d’une page', async () => {
    let themeId = (await entries('theme')).find(item => item.handle === 'boutique')?.id;
    if (!themeId) {
      await page.goto(`${base}/site/theme`);
      await page.getByRole('button', { name: 'Créer des réglages' }).click();
      await page.getByLabel('Identifiant').fill('boutique');
      await page.getByRole('button', { name: 'Créer le brouillon' }).click();
      await page.waitForURL(/\/site\/theme\/\d+$/);
      themeId = page.url().split('/').at(-1);
    }
    await page.goto(`${base}/site/theme/${themeId}`);
    await page.getByRole('button', { name: 'Réserver l’édition' }).click();
    await page.getByText('Votre réservation est active').waitFor();
    await page.getByText('Prune', { exact: true }).click();
    await page.getByText('Avec empattements', { exact: true }).click();
    await page.getByLabel('Logo').selectOption(mediaId);
    await page.getByLabel('Pied de page (FR)').fill('Atelier de verre à Namur. Livraison en Belgique et en France.');
    await page.getByLabel('Pied de page (EN)').fill('Glass workshop in Namur. Delivery in Belgium and France.');
    await page.getByRole('button', { name: 'Enregistrer et valider' }).click();
    await saved(/enregistrée et validée/);
    await page.getByRole('button', { name: 'Libérer' }).click();
    await saved(/Réservation libérée/);
    await page.getByLabel('Page à afficher').selectOption(state.pages.fr);
    await page.getByRole('button', { name: 'Préparer le rendu privé' }).click();
    const frame = page.frameLocator('iframe');
    await frame.getByRole('link', { name: 'Notre grande table' }).waitFor({ timeout: 30000 });
    await frame.getByText('Atelier de verre à Namur.', { exact: false }).waitFor();
    assert.match(await frame.locator('main').getAttribute('class'), /shop--accent-prune shop--font-serif/);
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await frame.getByRole('link', { name: 'Notre grande table' }).waitFor(); await delay(500);
      await capture(`dashboard-theme-${width}.png`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  await check('Listes navigation, blog, médias et thème', async () => {
    for (const kind of ['navigation', 'article', 'media', 'theme']) {
      for (const [width, height] of kind === 'article' ? sizes : [[1440, 900], [390, 844]]) {
        await page.setViewportSize({ width, height }); await page.goto(`${base}/site/${kind}`);
        await page.locator('.sfp-list li').first().waitFor();
        await capture(`dashboard-liste-${kind}-${width}.png`);
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  const direct = await browser.newContext({ locale: 'fr-BE' });
  const login = await direct.request.post(`http://127.0.0.1:${session.apiPort}/admin-api`, { data: { query: 'mutation($u:String!,$p:String!){login(username:$u,password:$p){... on CurrentUser{id}}}', variables: { u: session.adminUsername, p: session.adminPassword } } });
  assert.ok((await login.json()).data.login.id);
  const sf = await direct.newPage();
  const pageGrant = async id => {
    const p = (await be.query('query($id:ID!){contentPage(id:$id){id revision headVersion}}', { id })).contentPage;
    return (await be.query('mutation($id:ID!,$v:Int!,$r:Int!){issueStorefrontPreview(pageId:$id,version:$v,expectedRevision:$r){url}}', { id, v: p.headVersion, r: p.revision })).issueStorefrontPreview.url;
  };
  const articleGrant = async language => {
    const a = (await be.query('query($id:ID!){siteEntry(id:$id){revision headVersion}}', { id: articleId })).siteEntry;
    return (await be.query('mutation($id:ID!,$v:Int!,$l:String!,$r:Int!){issueArticlePreview(entryId:$id,version:$v,languageCode:$l,expectedRevision:$r){url}}', { id: articleId, v: a.headVersion, l: language, r: a.revision })).issueArticlePreview.url;
  };
  const shots = async (prefix, url) => {
    await sf.goto(url);
    for (const [width, height] of sizes) {
      await sf.setViewportSize({ width, height }); await sf.reload();
      await capture(`storefront-${prefix}-${width}.png`, { target: sf });
    }
  };
  await check('Storefront : page FR avec navigation, logo et pied de page, quatre dimensions', async () => {
    await shots('page-fr', await pageGrant(state.pages.fr));
    assert.equal(await sf.locator('.shop__nav a').count(), 2);
    assert.match(await sf.locator('.shop__footer').innerText(), /Atelier de verre/);
    assert.equal(await sf.locator('.shop__logo').getAttribute('alt'), 'Carafe en verre posée sur une table en chêne');
    assert.ok(await sf.locator('.shop__logo').evaluate(image => image.complete && image.naturalWidth > 0), 'logo chargé');
    for (const image of await sf.locator('img').all()) assert.ok(await image.evaluate(element => element.complete && element.naturalWidth > 0), 'image chargée');
  });
  await check('Storefront : page EN, quatre dimensions', async () => {
    await shots('page-en', await pageGrant(state.pages.en));
    assert.deepEqual(await sf.locator('.shop__nav a').allInnerTexts(), ['Our table', 'Journal']);
    assert.match(await sf.locator('.shop__footer').innerText(), /Glass workshop/);
  });
  await check('Storefront : article FR et EN, quatre dimensions', async () => {
    await shots('article-fr', await articleGrant('fr'));
    assert.equal(await sf.locator('h1').innerText(), 'Une carafe soufflée à la bouche');
    assert.ok(await sf.locator('[data-block="cover"] img').evaluate(image => image.complete && image.naturalWidth > 0), 'couverture chargée');
    await shots('article-en', await articleGrant('en'));
    assert.equal(await sf.locator('h1').innerText(), 'A mouth-blown carafe');
  });
  report.pageErrors = errors;
  assert.deepEqual(errors, []);
  report.versions = Object.fromEntries(await Promise.all(['navigation', 'article', 'media', 'theme'].map(async kind => [kind,
    (await sql(session, 'SELECT e.handle, v.version, v.state FROM site_entry_version v JOIN site_entry e ON e.id=v."entryId" WHERE e.kind=$1 ORDER BY e.id, v.version', [kind])).rows])));
  for (const item of report.captures) assert.ok(item.overflow <= 0, `${item.name} déborde de ${item.overflow} px`);
  report.status = 'passed';
} catch (error) {
  await globalThis.lastPage?.screenshot({ path: path.join(session.dataDir, 'echec-recette-s21b.png'), fullPage: true }).catch(() => {});
  report.status = 'failed'; report.error = String(error.stack).replaceAll(session.adminPassword, '[REDACTED]'); console.error(report.error);
} finally {
  await browser?.close();
  if (vite && vite.exitCode === null) { const exited = once(vite, 'exit'); vite.kill('SIGTERM'); await exited; }
  await stopService(shop); await stopService(api); if (db) await db.stop();
  await assertPortsFree([session.apiPort, session.dashboardPort, session.storefrontPort, session.postgresPort]).then(() => { report.portsFreed = true; }, () => { report.portsFreed = false; });
  report.finishedAt = new Date().toISOString();
  await writeFile(path.join(out, 'browser.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`S21b UI : ${report.status}, ${report.cases.length} parcours, ${report.captures.length} captures`);
}
process.exit(report.status === 'passed' ? 0 : 1);
