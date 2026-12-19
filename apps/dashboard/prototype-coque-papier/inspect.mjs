// PROTOTYPE JETABLE. Relevés ponctuels sur la coque (structure du menu, page de connexion, libellés tronqués).
//   node apps/dashboard/prototype-coque-papier/inspect.mjs <dossier de sortie>
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../..');
const out = path.resolve(process.argv[2]);
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ?? '/Users/lavic/node_modules/playwright');
const session = JSON.parse(await readFile(path.join(root, '.data/v2-g2-c/session.json'), 'utf8'));
const base = `http://127.0.0.1:${session.dashboardPort}/dashboard`;
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
const page = await context.newPage();
await page.goto(`${base}/`);
await page.locator('#field-username').waitFor();
await page.waitForLoadState('networkidle');
await page.screenshot({ path: path.join(out, 'connexion-1440.png') });
const connexion = await page.evaluate(() => ({ texte: document.body.innerText.replace(/\s+/g, ' ').slice(0, 300), lang: document.documentElement.lang }));
await page.locator('#field-username').fill(session.adminUsername);
await page.locator('#field-password').fill(session.adminPassword);
await page.locator('button[type="submit"]').click();
await page.locator('[data-sidebar="sidebar"]').first().waitFor({ timeout: 240_000 });
await page.waitForLoadState('networkidle');
await page.goto(`${base}/orders?variant=3`); await page.waitForLoadState('networkidle'); await page.waitForTimeout(500);

const actif = await page.evaluate(() => [...document.querySelectorAll('[data-sidebar="sidebar"] a')].filter(a => a.textContent.trim() === 'Commandes').map(a => ({
  attrs: Object.fromEntries([...a.attributes].filter(x => x.name !== 'href').map(x => [x.name, x.value.slice(0, 120)])),
  parent: Object.fromEntries([...a.parentElement.attributes].map(x => [x.name, x.value.slice(0, 80)])) })));
// Déplie chaque section et relève les libellés tronqués.
const tronques = [];
for (const nom of ['Commandes', 'Catalogue', 'Clients', 'Site', 'Croissance', 'Analyses', 'Réglages', 'Membres', 'Technique']) {
  const bouton = page.locator('[data-sidebar="sidebar"] button[data-sidebar="menu-button"]', { hasText: new RegExp(`^${nom}$`) }).first();
  if (!(await bouton.count())) { tronques.push({ section: nom, absent: true }); continue; }
  if ((await bouton.getAttribute('aria-expanded')) !== 'true') { await bouton.click(); await page.waitForTimeout(300); }
  const entrees = await bouton.locator('xpath=ancestor::li[1]').locator('a').evaluateAll(as => as.map(a => { const s = a.querySelector('span') ?? a; return { texte: a.textContent.trim(), tronque: s.scrollWidth > s.clientWidth }; }));
  tronques.push({ section: nom, entrees: entrees.map(e => e.texte + (e.tronque ? ' [TRONQUÉ]' : '')) });
  if (nom === 'Site' || nom === 'Réglages') await page.screenshot({ path: path.join(out, `menu-${nom.toLowerCase()}-1440.png`), clip: { x: 0, y: 0, width: 300, height: 900 } });
}
const theme = await page.evaluate(() => ({ classes: document.documentElement.className, lang: document.documentElement.lang, stockage: Object.keys(localStorage) }));
console.log(JSON.stringify({ connexion, actif, tronques, theme }, null, 1));
await browser.close();
