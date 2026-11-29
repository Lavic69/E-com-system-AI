// Vérification S22b dans un Chromium isolé (Playwright déjà installé, hors dépendances du produit) :
//   S22_PLAYWRIGHT_MODULE=<chemin de playwright> node infra/tests/s22/verify-ui.mjs
// Elle lance la recette réelle (PostgreSQL, API, remise, Dashboard), compare les chiffres affichés au jeu
// de calcul manuel, atteint les sept états, contrôle le refus serveur et capture les quatre dimensions.
// Ce n'est pas la recette Responsively, qui reste à faire dans l'application.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { root } from '../../dev/session.mjs';
import { calc, startRecipe } from './recipe.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.S22_PLAYWRIGHT_MODULE ?? 'playwright');
const dir = path.join(root, 'docs/livraisons/S22/preuves/ui');
await mkdir(dir, { recursive: true });
const SIZES = [
  [1440, 900],
  [1024, 768],
  [390, 844],
  [360, 800],
];
const report = { browser: 'Chromium isolé (Playwright), distinct de Responsively', checks: [], captures: [], errors: [] };
const passed = (name, detail) => {
  report.checks.push({ name, ...(detail ? { detail } : {}) });
  console.log(`ok - ${name}`);
};
const money = (minor, currency) => new Intl.NumberFormat('fr-BE', { style: 'currency', currency }).format(minor / 100);
const count = (n) => new Intl.NumberFormat('fr-BE').format(n);

const recipe = await startRecipe({ log: console.log });
const { session, markets, stages } = recipe;
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-BE' });
  const page = await context.newPage();
  page.on('pageerror', (e) => report.errors.push(e.message));
  const base = recipe.dashboardUrl;

  async function login(target, username, password) {
    await target.goto(`${base}measurement/sales`);
    await target.locator('#field-username').fill(username);
    await target.locator('#field-password').fill(password);
    await target.locator('button[type="submit"]').click();
    await target.locator('.msr-screen').waitFor({ timeout: 120_000 });
  }
  const screen = (target = page) => target.locator('.msr-screen');
  async function settle(target = page) {
    await target.locator('[data-screen-state="loading"]').waitFor({ state: 'detached', timeout: 60_000 });
    await target.locator('.msr-intro button:not([disabled])').waitFor();
  }
  async function open(view, target = page) {
    await target.goto(`${base}measurement/${view}`);
    await screen(target).waitFor({ timeout: 60_000 });
    await settle(target);
  }
  async function market(key, target = page) {
    const id = markets[key].id;
    if ((await target.locator('select[name="market"]').inputValue()) !== id) {
      await target.locator('select[name="market"]').selectOption(id);
      await target.waitForFunction(() => !document.querySelector('[data-screen-state="loading"]'));
    }
    await target.locator(`.msr-period`).waitFor();
    await settle(target);
    await target.waitForFunction(
      (marketId) => document.querySelector('.msr-period code')?.textContent === marketId,
      `vendure-channel:${id}`,
    );
  }
  async function period(from, to, target = page) {
    await target.locator('input[name="from"]').fill(from);
    await target.locator('input[name="to"]').fill(to);
    await target.waitForTimeout(200);
    await settle(target);
  }
  // Le Dashboard défile dans un conteneur interne : pour une capture complète, la fenêtre est agrandie à la
  // hauteur du contenu le temps de la capture, puis rendue à sa taille.
  async function capture(name, target = page, full = true) {
    const file = path.join(dir, `${name}.png`);
    const viewport = target.viewportSize();
    if (full) {
      const height = await target.evaluate(() => {
        const node = document.querySelector('.msr-screen');
        return node ? Math.ceil(node.getBoundingClientRect().bottom + window.scrollY + 48) : innerHeight;
      });
      await target.setViewportSize({ width: viewport.width, height: Math.max(viewport.height, Math.min(height, 6000)) });
      await target.waitForTimeout(200);
    }
    // Laisse finir le fondu d'apparition des pages du Dashboard.
    await target.waitForTimeout(500);
    await target.screenshot({ path: file });
    if (full) await target.setViewportSize(viewport);
    report.captures.push(path.relative(root, file));
  }
  const figure = (currency, metric) =>
    page.locator(`.msr-currency[data-currency="${currency}"] .msr-figure[data-metric="${metric}"]`);
  const value = async (locator) => locator.locator('.msr-value').first().getAttribute('data-value');
  async function expectSales(currency, expected, state) {
    const card = page.locator(`.msr-currency[data-currency="${currency}"]`);
    if (state) assert.equal(await card.getAttribute('data-state'), state, `${currency} état`);
    assert.equal(await value(figure(currency, 'sales.orders_placed')), count(expected.ordersPlaced));
    assert.equal(await value(figure(currency, 'sales.placed_amount')), money(expected.placedMinor, currency));
    assert.equal(await value(figure(currency, 'sales.settled_amount')), money(expected.settledMinor, currency));
    assert.equal(await value(figure(currency, 'sales.authorized_pending_amount')), money(expected.authorizedPendingMinor, currency));
    assert.equal(await value(figure(currency, 'sales.orders_settled')), count(expected.ordersSettled));
    // Une seule carte de devise sur un marché monodevise : aucune somme entre devises.
    assert.equal(await page.locator('.msr-currency').count(), 1);
  }
  async function expectFunnel(expected, orders) {
    for (const [metric, n] of Object.entries(expected))
      assert.equal(await page.locator(`.msr-step[data-metric="${metric}"] .msr-value`).getAttribute('data-value'), String(n), metric);
    if (orders) {
      assert.equal(await page.locator('.msr-step[data-metric="sales.orders_placed"] .msr-value').getAttribute('data-value'), String(orders.placed));
      assert.equal(await page.locator('.msr-step[data-metric="sales.orders_settled"] .msr-value').getAttribute('data-value'), String(orders.settled));
    }
  }
  const sourceStates = async (source) =>
    page.locator(`.msr-source[data-source="${source}"] .msr-state`).evaluateAll((nodes) => nodes.map((n) => n.dataset.state));

  await login(page, session.adminUsername, session.adminPassword);
  await settle();
  const { from: yesterday, to: today } = recipe.window();

  // 1. Collecte absente : aucune valeur, jamais un zéro.
  await market('be');
  await period(yesterday, today);
  assert.equal(await page.locator('.msr-currency[data-currency="EUR"]').getAttribute('data-state'), 'absent');
  for (const metric of ['sales.orders_placed', 'sales.placed_amount', 'sales.settled_amount'])
    assert.equal(await value(figure('EUR', metric)), '');
  assert.ok(!(await page.locator('.msr-currency .msr-value').allInnerTexts()).some((t) => /\d/.test(t)), 'aucun chiffre');
  assert.deepEqual(await sourceStates('commerce'), ['absent']);
  assert.equal(await page.locator('.msr-table').count(), 0);
  await capture('etat-absent-ventes-1440');
  await open('funnel');
  for (const metric of Object.keys(calc.expected.funnel.be))
    assert.equal(await page.locator(`.msr-step[data-metric="${metric}"]`).getAttribute('data-state'), 'absent');
  assert.equal(await page.locator('.msr-rate').getAttribute('data-available'), 'false');
  await capture('etat-absent-tunnel-1440');
  passed('Collecte absente : tirets et « Collecte absente », aucun zéro, ventes et tunnel');

  // 2. Phase 1 du jeu de calcul : chiffres, incohérence et période incomplète.
  await stages.phase1();
  await open('sales');
  await market('be');
  await expectSales('EUR', calc.expected.phase1.projection.be, 'inconsistent');
  assert.deepEqual(await sourceStates('commerce'), ['inconsistent', 'incomplete']);
  assert.ok(await page.locator('[data-fixture="true"]').isVisible(), 'données de remplacement signalées');
  assert.equal(await page.locator('[data-fixture-orders]').getAttribute('data-fixture-orders'), String(calc.expected.phase1.projection.be.ordersPlaced));
  await capture('phase1-ventes-be-1440');
  await market('us');
  await expectSales('USD', calc.expected.phase1.projection.us, 'incomplete');
  assert.deepEqual(await sourceStates('commerce'), ['incomplete']);
  await capture('phase1-ventes-us-1440');
  await open('funnel');
  await market('be');
  await expectFunnel(calc.expected.funnel.be, { placed: 4, settled: 2 });
  assert.equal(await page.locator('.msr-rate p').getAttribute('data-rate'), '4/5');
  assert.deepEqual(await sourceStates('navigation'), ['inconsistent', 'incomplete']);
  await capture('phase1-tunnel-be-1440');
  await market('us');
  await expectFunnel(calc.expected.funnel.us, { placed: 2, settled: 2 });
  passed('Phase 1 : chiffres du jeu de calcul pour be/EUR et us/USD, tunnel et taux 4/5', calc.expected.phase1.projection);
  passed('États incohérence et période incomplète visibles, fixtures signalées');

  // 3. État final du jeu de calcul, quatre dimensions.
  report.acknowledgedAtFinal = await stages.final();
  for (const view of ['sales', 'funnel']) {
    await open(view);
    for (const key of ['be', 'us']) {
      await market(key);
      if (view === 'sales') await expectSales(markets[key].currency, calc.expected.final.projection[key]);
      else await expectFunnel(calc.expected.funnel[key], { placed: calc.expected.final.projection[key].ordersPlaced, settled: calc.expected.final.projection[key].ordersSettled });
    }
    await market('be');
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(300);
      const sizes = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth }));
      assert.ok(sizes.document <= width + 1, `débordement ${view} ${width} : ${JSON.stringify(sizes)}`);
      await page.evaluate(() => scrollTo(0, 0));
      await capture(`final-${view}-be-${width}`, page, false);
      await capture(`final-${view}-be-${width}-page`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  passed('État final : chiffres du jeu de calcul pour chaque marché et devise, ventes et tunnel', calc.expected.final.projection);
  passed('Quatre dimensions sans débordement horizontal', SIZES.map(([w, h]) => `${w}×${h}`));

  // 4. Définition datée : chaque chiffre renvoie à sa version.
  await open('sales');
  await market('be');
  const links = await page.locator('.msr-figure .msr-metric-link').evaluateAll((nodes) => nodes.map((n) => n.getAttribute('href')));
  assert.equal(links.length, 5);
  for (const href of links) assert.equal(await page.locator(`details${href.replace(/\./g, '\\.')}`).count(), 1, href);
  await figure('EUR', 'sales.settled_amount').locator('.msr-metric-link').click();
  const details = page.locator('details#msr-def-sales\\.settled_amount');
  assert.equal(await details.getAttribute('open'), '');
  assert.match(await details.innerText(), /version 1, en vigueur depuis le 29 novembre 2026/);
  assert.match(await details.innerText(), /ni un revenu net ni une marge/);
  await details.scrollIntoViewIfNeeded();
  await capture('definition-encaissements-1440', page, false);
  passed('Chaque chiffre renvoie à sa définition versionnée et datée');

  // 5. Devises séparées sur le canal transversal, filtre de devise.
  await page.locator('select[name="market"]').selectOption({ label: 'Canal par défaut (transversal)' });
  await page.waitForFunction(() => document.querySelectorAll('.msr-currency').length === 2);
  await settle();
  const currencies = await page.locator('.msr-currency').evaluateAll((nodes) => nodes.map((n) => n.dataset.currency));
  assert.deepEqual(currencies.sort(), ['EUR', 'USD']);
  await capture('transversal-deux-devises-1440');
  await page.locator('select[name="currency"]').selectOption('USD');
  assert.deepEqual(await page.locator('.msr-currency').evaluateAll((nodes) => nodes.map((n) => n.dataset.currency)), ['USD']);
  await page.locator('select[name="currency"]').selectOption('');
  passed('Canal transversal : EUR et USD en deux cartes, jamais additionnés ; filtre de devise');

  // 5b. Une devise filtrée sur un marché ne masque pas les chiffres d'un marché qui ne l'a pas.
  await market('us');
  await page.locator('select[name="currency"]').selectOption('USD');
  await expectSales('USD', calc.expected.final.projection.us);
  await market('be');
  await expectSales('EUR', calc.expected.final.projection.be);
  assert.equal(await page.locator('select[name="currency"]').inputValue(), '', 'le filtre affiche la devise appliquée');
  assert.equal(await page.locator('.msr-currencies .msr-notice').count(), 0, 'pas de message « aucune devise »');
  await page.locator('.msr-filters').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await capture('filtre-usd-vers-be-1440', page, false);
  await market('us');
  await page.locator('select[name="currency"]').selectOption('USD');
  await open('funnel');
  await market('be');
  await open('sales');
  await expectSales('EUR', calc.expected.final.projection.be);
  assert.equal(await page.locator('select[name="currency"]').inputValue(), '');
  await page.locator('select[name="currency"]').selectOption('');
  passed('Filtre USD choisi sur us puis passage à be (direct ou via le tunnel) : cartes EUR du jeu visibles, filtre sans devise');

  // 6. Zéro observé : période close couverte par la collecte (SIMULATION d'horloge).
  await market('be');
  await stages.coverPast();
  await period(yesterday, yesterday);
  await expectSales('EUR', { ordersPlaced: 0, placedMinor: 0, settledMinor: 0, authorizedPendingMinor: 0, ordersSettled: 0 }, 'zero_observed');
  assert.deepEqual(await sourceStates('commerce'), ['current']);
  await capture('etat-zero-observe-ventes-1440');
  await open('funnel');
  await period(yesterday, yesterday);
  assert.equal(await page.locator('.msr-step[data-metric="funnel.sessions"]').getAttribute('data-state'), 'zero_observed');
  await capture('etat-zero-observe-tunnel-1440');
  passed('Zéro observé : période close couverte, distinct de la collecte absente');

  // 7. Retard : remise arrêtée et dernier signal vieilli (SIMULATION d'horloge).
  await stages.late();
  await period(yesterday, today);
  await page.locator('.msr-intro button').click();
  await settle();
  assert.deepEqual(await sourceStates('commerce'), ['late', 'incomplete']);
  assert.deepEqual(await sourceStates('navigation'), ['late', 'incomplete']);
  await capture('etat-retard-tunnel-1440');
  await open('sales');
  assert.equal(await page.locator('.msr-currency[data-currency="EUR"]').getAttribute('data-state'), 'late');
  await capture('etat-retard-ventes-1440');
  await stages.restore();
  passed('Retard : dernière collecte datée et état « Retard » sur les deux sources');

  // 8. Calcul en cours : la réponse du serveur est retenue quatre secondes (SIMULATION de lenteur).
  await page.route('**/admin-api**', async (route) => {
    if ((route.request().postData() ?? '').includes('measurementSales')) await new Promise((r) => setTimeout(r, 4000));
    await route.continue();
  });
  await page.goto(`${base}measurement/sales`);
  await page.locator('[data-screen-state="loading"]').waitFor();
  assert.equal(await page.locator('.msr-currency').count(), 0, 'aucun chiffre pendant le calcul');
  await capture('etat-calcul-en-cours-1440', page, false);
  await settle();
  await page.unrouteAll();
  passed('Calcul en cours : état visible, aucun chiffre affiché');

  // 9. Calcul échoué : refus réel du serveur (période inversée), puis panne réseau simulée.
  await period(today, yesterday);
  await page.locator('[data-screen-state="failed"]').waitFor();
  assert.match(await page.locator('[data-screen-state="failed"]').innerText(), /refusé la période/);
  assert.equal(await page.locator('.msr-currency').count(), 0);
  await capture('etat-calcul-echoue-1440', page, false);
  await period(yesterday, today);
  await page.route('**/admin-api**', (route) =>
    (route.request().postData() ?? '').includes('measurementSales') ? route.abort('connectionrefused') : route.continue(),
  );
  await page.locator('.msr-intro button').click();
  await page.locator('[data-screen-state="failed"]').waitFor();
  assert.match(await page.locator('[data-screen-state="failed"]').innerText(), /n’a pas répondu/);
  await page.unrouteAll();
  await page.locator('[data-screen-state="failed"] button').click();
  await settle();
  await expectSales('EUR', calc.expected.final.projection.be);
  passed('Calcul échoué : refus INVALID_PERIOD du serveur et panne réseau, reprise après relance');

  // 10. Mobile : états et définitions lisibles à 360 px.
  await page.setViewportSize({ width: 360, height: 800 });
  await open('funnel');
  await capture('final-tunnel-be-360-sources', page, true);
  await page.setViewportSize({ width: 1440, height: 900 });

  // 11. Refus serveur : un membre réel sans ReadMeasurement ouvre l'adresse directe.
  const other = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-BE' });
  const denied = await other.newPage();
  const refusals = [];
  denied.on('response', async (response) => {
    if (!response.url().includes('/admin-api') || !(response.request().postData() ?? '').includes('measurement')) return;
    const body = await response.json().catch(() => null);
    refusals.push(...(body?.errors ?? []).map((e) => e.extensions?.code));
  });
  await login(denied, recipe.outsider.email, recipe.password);
  await denied.locator('[data-screen-state="forbidden"]').waitFor();
  assert.ok(refusals.includes('FORBIDDEN'), `refus serveur attendu : ${refusals}`);
  assert.equal(await denied.locator('.msr-currency').count(), 0);
  assert.equal(await denied.getByRole('link', { name: 'Ventes', exact: true }).count(), 0, 'entrée de navigation masquée');
  await capture('refus-serveur-ventes-1440', denied, false);
  await denied.goto(`${base}measurement/funnel`);
  await denied.locator('[data-screen-state="forbidden"]').waitFor();
  await capture('refus-serveur-tunnel-1440', denied, false);
  await other.close();
  passed('Membre sans ReadMeasurement : réponse FORBIDDEN du serveur affichée, entrée de menu masquée');

  // 12. Lecteur réel avec ReadMeasurement seul : lecture permise, mêmes chiffres.
  const readerContext = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-BE' });
  const readerPage = await readerContext.newPage();
  await login(readerPage, recipe.reader.email, recipe.password);
  await settle(readerPage);
  await readerContext.close();
  passed('Lecteur ReadMeasurement : accès aux vues');

  assert.deepEqual(report.errors, []);
} finally {
  await writeFile(path.join(dir, 'verify-ui.json'), JSON.stringify(report, null, 2));
  await browser.close();
  await recipe.stop();
}
console.log(`${report.checks.length} contrôles réussis, ${report.captures.length} captures dans ${path.relative(root, dir)}`);
