// Recette navigateur G2 : un acheteur achète dans la boutique publiée, puis le marchand retrouve la
// commande, son paiement et les mesures dans l'administration. Chromium isolé, base de démonstration
// de la session A (`npm run test:g2` au préalable). Ne remplace pas la recette Responsively.
//   PLAYWRIGHT_MODULE=<chemin de playwright> node infra/tests/g2/browser.mjs
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { assertPortsFree, root } from '../../dev/session.mjs';
import { apiClient } from '../s10/runtime.mjs';
import { sql } from './harness.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const output = path.join(root, 'docs/livraisons/G2/preuves/ui');
await mkdir(output, { recursive: true });
const report = { startedAt: new Date().toISOString(), engine: 'Chromium (Playwright), navigateur isolé', status: 'running', journeys: [], screens: [], captures: [], overflow: [], errors: [] };
const VIEWPORTS = [[1440, 900], [1024, 768], [390, 844], [360, 800]];
const BUYERS = {
  be: { email: 'claire.dubois@local.test', firstName: 'Claire', lastName: 'Dubois', street: 'Avenue Louise 54', postalCode: '1050', city: 'Ixelles', country: 'BE', locale: 'fr-BE' },
  us: { email: 'dana.reed@local.test', firstName: 'Dana', lastName: 'Reed', street: '20 Oak Avenue', postalCode: '60601', city: 'Chicago', country: 'US', locale: 'en-US' },
};

const demo = fork('infra/tests/g2/dev.mjs', ['--session=A'], { cwd: root, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
let browser, session;
try {
  const ready = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Démonstration G2 indisponible après 240 secondes.')), 240_000);
    demo.once('exit', code => { clearTimeout(timer); reject(new Error(`Démonstration arrêtée : ${code}`)); });
    demo.on('message', message => { if (message.ready) { clearTimeout(timer); resolve(message); } });
  });
  session = JSON.parse(await readFile(ready.sessionFile, 'utf8'));
  browser = await chromium.launch({ headless: true });
  const watch = page => page.on('pageerror', error => report.errors.push(error.message));
  /** Capture de la fenêtre, et mesure du débordement horizontal de la page. */
  async function capture(page, name, node) {
    const viewport = page.viewportSize();
    if (node) {
      // L'administration défile dans un conteneur interne : la fenêtre est agrandie le temps de la capture.
      const height = await page.evaluate(selector => { const element = document.querySelector(selector); return element ? Math.ceil(element.getBoundingClientRect().bottom + window.scrollY + 48) : innerHeight; }, node);
      await page.setViewportSize({ width: viewport.width, height: Math.max(viewport.height, Math.min(height, 6000)) });
    }
    await page.waitForTimeout(500);
    const file = path.join(output, `${name}.png`);
    await page.screenshot({ path: file, fullPage: !node });
    if (node) await page.setViewportSize(viewport);
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    report.captures.push(path.relative(root, file));
    report.overflow.push({ capture: name, width: viewport.width, horizontalOverflowPx: extra });
    assert.ok(extra <= 0, `débordement horizontal de ${extra} px sur ${name}`);
  }

  // ---- Boutique publiée : un achat par dimension, sur les deux marchés ----
  const bought = {};
  for (const [index, [width, height]] of VIEWPORTS.entries()) {
    const key = index % 2 === 0 ? 'be' : 'us', buyer = BUYERS[key], market = ready.markets[key];
    const context = await browser.newContext({ viewport: { width, height }, locale: buyer.locale });
    const page = await context.newPage(); watch(page);
    const tag = `boutique-${market.slug}-${width}`;
    await page.goto(ready.urls.storefront[key]);
    await page.locator('.variant__buy button').waitFor();
    await capture(page, `${tag}-1-produit`);
    await page.locator('.variant__buy button').click();
    await page.locator('body[data-state="cart"]').waitFor();
    for (const name of ['email', 'firstName', 'lastName', 'street', 'postalCode', 'city']) await page.locator(`input[name="${name}"]`).fill(buyer[name]);
    await page.locator('select[name="country"]').selectOption(buyer.country);
    await capture(page, `${tag}-2-commande`);
    await page.locator('form[action$="/commande/livraison"] button[type="submit"]').click();
    await page.locator('body[data-state="payment"]').waitFor();
    await capture(page, `${tag}-3-paiement`);
    const shown = Number(await page.locator('[data-total]').getAttribute('data-total'));
    if (width === 390) {
      // Paiement refusé : l'acheteur le lit sur la même page et peut réessayer.
      await page.locator('select[name="instrument"]').selectOption('sim_declined');
      await page.locator('form[action$="/commande/paiement"] button[type="submit"]').click();
      await page.locator('[data-error="PAYMENT_DECLINED"]').waitFor();
      await capture(page, `${tag}-3b-paiement-refuse`);
    }
    await page.locator('select[name="instrument"]').selectOption('sim_ok');
    await page.locator('form[action$="/commande/paiement"] button[type="submit"]').click();
    await page.locator('body[data-state="order-confirmed"]').waitFor();
    const code = await page.locator('[data-order]').getAttribute('data-order');
    assert.equal(Number(await page.locator('[data-total]').getAttribute('data-total')), shown, 'montant confirmé = montant affiché avant paiement');
    await capture(page, `${tag}-4-confirmation`);
    (bought[key] ??= []).push({ code, totalMinor: shown });
    report.journeys.push({ market: market.slug, viewport: `${width}×${height}`, order: code, totalMinor: shown, currency: await page.locator('body').getAttribute('data-currency') });
    await context.close();
  }

  // ---- Le worker a tout remis : chiffres attendus lus par l'API d'administration ----
  for (let tries = 0; ; tries++) {
    if ((await sql(session, 'SELECT count(*)::int AS n FROM s12_outbox WHERE delivered_at IS NULL'))[0].n === 0 &&
      (await sql(session, `SELECT count(*)::int AS n FROM checkout_notification WHERE state <> 'sent'`))[0].n === 0) break;
    if (tries > 300) assert.fail('journal ou confirmations non remis après 60 secondes');
    await delay(200);
  }
  const today = new Date().toISOString().slice(0, 10), from = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
  const expected = {};
  for (const key of ['be', 'us']) {
    const admin = apiClient(session, { channel: ready.markets[key].token }); await admin.login();
    const { measurementSales: sales } = await admin.query('query($f:String!,$t:String!){measurementSales(from:$f,to:$t)}', { f: from, t: today });
    const { measurementReconciliation: compared } = await admin.query('query($f:String!,$t:String!){measurementReconciliation(from:$f,to:$t)}', { f: from, t: today });
    assert.equal(compared.matches, true, `rapprochement ${key}`);
    expected[key] = sales.totals[0];
  }

  // ---- Administration : la commande, son paiement et les mesures, aux quatre dimensions ----
  const base = `http://127.0.0.1:${session.dashboardPort}/dashboard/`;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-BE' });
  const page = await context.newPage(); watch(page);
  await page.goto(`${base}measurement/sales`);
  await page.locator('#field-username').fill(session.adminUsername);
  await page.locator('#field-password').fill(session.adminPassword);
  await page.locator('button[type="submit"]').click();
  await page.locator('.msr-screen').waitFor({ timeout: 180_000 });
  const settled = async () => { await page.locator('[data-screen-state="loading"]').waitFor({ state: 'detached', timeout: 60_000 }); await page.locator('.msr-period').waitFor(); };
  const figure = (currency, metric) => page.locator(`.msr-currency[data-currency="${currency}"] .msr-figure[data-metric="${metric}"] .msr-value`).first().getAttribute('data-value');
  const money = (minor, currency) => new Intl.NumberFormat('fr-BE', { style: 'currency', currency }).format(minor / 100);
  for (const [width, height] of VIEWPORTS) {
    await page.setViewportSize({ width, height });
    for (const key of ['be', 'us']) {
      const market = ready.markets[key], currency = expected[key].currency;
      await page.goto(`${base}measurement/sales`); await page.locator('.msr-screen').waitFor(); await settled();
      await page.locator('select[name="market"]').selectOption(String(market.channelId));
      await page.waitForFunction(id => document.querySelector('.msr-period code')?.textContent === id, `vendure-channel:${market.channelId}`);
      await settled();
      await page.locator('input[name="from"]').fill(from); await page.locator('input[name="to"]').fill(today); await page.waitForTimeout(300); await settled();
      // L'écran affiche les chiffres de l'API, eux-mêmes rapprochés des commandes.
      assert.equal(await figure(currency, 'sales.orders_placed'), String(expected[key].ordersPlaced));
      assert.equal(await figure(currency, 'sales.placed_amount'), money(expected[key].placedMinor, currency));
      assert.equal(await figure(currency, 'sales.settled_amount'), money(expected[key].settledMinor, currency));
      assert.equal(await page.locator('.msr-currency').count(), 1, 'une seule devise par marché');
      assert.equal(await page.getByText('Données de remplacement').count(), 0, 'aucune donnée de remplacement signalée');
      await capture(page, `admin-ventes-${market.slug}-${width}`, '.msr-screen');
      if (key === 'be') {
        await page.goto(`${base}measurement/funnel`); await page.locator('.msr-screen').waitFor(); await settled();
        await capture(page, `admin-tunnel-${market.slug}-${width}`, '.msr-screen');
        // Paiements du canal actif : la commande passée dans le navigateur, payée, message remis.
        const order = bought.be[0];
        await page.goto(`${base}checkout-payments`); await page.locator('.cko-screen').waitFor();
        await page.locator('.cko-filters button', { hasText: 'Payées' }).click();
        await page.locator('.cko-list button', { hasText: order.code }).click();
        await page.locator('.cko-screen').getByText(order.code).first().waitFor();
        assert.match(await page.locator('.cko-list button', { hasText: order.code }).innerText(), new RegExp(money(order.totalMinor, 'EUR').replace(/\s/gu, '\\s')));
        await capture(page, `admin-paiements-${market.slug}-${width}`, '.cko-screen');
        await page.goto(`${base}publication`); await page.locator('.rel-status').waitFor();
        await capture(page, `admin-publication-${market.slug}-${width}`, '.sfp');
      }
      report.screens.push({ market: market.slug, viewport: `${width}×${height}`, sales: { orders: expected[key].ordersPlaced, placedMinor: expected[key].placedMinor, settledMinor: expected[key].settledMinor, currency } });
    }
  }
  await context.close();
  assert.deepEqual(report.errors, [], 'aucune erreur de page');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.error = String(error.stack ?? error).replaceAll(session?.adminPassword ?? '\u0000', '[REDACTED]');
  console.error(report.error);
} finally {
  await browser?.close();
  if (demo.exitCode === null && demo.signalCode === null) { const exited = once(demo, 'exit'); demo.kill('SIGTERM'); await exited; }
  if (session) {
    // La démonstration rend la main avant la fin de l'arrêt de ses services : attendre la libération des ports.
    report.portsFreed = false;
    for (let tries = 0; tries < 60 && !report.portsFreed; tries++) {
      try { await assertPortsFree([session.apiPort, session.dashboardPort, session.storefrontPort, session.postgresPort]); report.portsFreed = true; }
      catch { await delay(1000); }
    }
    if (!report.portsFreed) report.status = 'failed';
  }
  report.finishedAt = new Date().toISOString();
  report.note = 'Validation UI en attente dans Responsively App : ces captures Chromium ne la remplacent pas.';
  await writeFile(path.join(output, 'browser.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`Recette navigateur G2 : ${report.status}, ${report.captures.length} captures.`);
}
process.exit(report.status === 'passed' ? 0 : 1);
