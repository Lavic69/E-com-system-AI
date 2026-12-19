// PROTOTYPE JETABLE. Captures de l'essai Papier dans le vrai Dashboard (démonstration G2, session C).
//   node apps/dashboard/prototype-coque-papier/capture.mjs <dossier de sortie> [--tailles] [--niveaux=1,2,3]
// Les identifiants sont lus dans le fichier de session et ne sont jamais affichés.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../..');
const out = path.resolve(process.argv[2] ?? path.join(root, 'DESIGN/coque-papier'));
const niveaux = (process.argv.find(a => a.startsWith('--niveaux='))?.slice(10) ?? '1,2,3').split(',');
const TAILLES = process.argv.includes('--tailles')
  ? [[1440, 900], [1024, 768], [390, 844], [360, 800]] : [[1440, 900]];
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE ?? '/Users/lavic/node_modules/playwright');
const session = JSON.parse(await readFile(path.join(root, '.data/v2-g2-c/session.json'), 'utf8'));
const base = `http://127.0.0.1:${session.dashboardPort}/dashboard`;
await mkdir(out, { recursive: true });

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' }); // navigateur anglais : le français doit venir de l'extension
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message.slice(0, 300)));
page.on('console', message => { if (message.type() === 'error') errors.push(`console: ${message.text().slice(0, 300)}`); });
await page.goto(`${base}/`);
await page.locator('#field-username').fill(session.adminUsername);
await page.locator('#field-password').fill(session.adminPassword);
await page.locator('button[type="submit"]').click();
await page.locator('[data-sidebar="sidebar"]').first().waitFor({ timeout: 240_000 });
await page.waitForLoadState('networkidle');

const premier = async (liste) => {
  await page.goto(`${base}/${liste}`); await page.waitForLoadState('networkidle');
  return await page.locator(`a[href*="/dashboard/${liste}/"]`).first().getAttribute('href').catch(() => null);
};
const commande = await premier('orders'), produit = await premier('products');
const ECRANS = [['accueil', '/'], ['commandes', '/orders'], ['commande-fiche', commande?.replace('/dashboard', '')], ['produit-fiche', produit?.replace('/dashboard', '')],
  ['marches', '/channels'], ['actions-actuel', '/operations'], ['actions-papier', '/prototype-papier/actions'], ['ventes-papier', '/prototype-papier/ventes']].filter(([, url]) => url);

const mesures = {};
for (const niveau of niveaux) for (const [largeur, hauteur] of TAILLES) {
  await page.setViewportSize({ width: largeur, height: hauteur });
  for (const [nom, url] of ECRANS) {
    await page.goto(`${base}${url}${url.includes('?') ? '&' : '?'}variant=${niveau}`);
    await page.waitForLoadState('networkidle'); await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(out, `n${niveau}-${nom}-${largeur}.png`) });
    if (largeur === 1440) mesures[`n${niveau}-${nom}`] = await page.evaluate(() => {
      const style = (selector, ...props) => { const el = document.querySelector(selector); if (!el) return null; const cs = getComputedStyle(el); return Object.fromEntries(props.map(p => [p, cs[p]])); };
      return {
        lang: document.documentElement.lang, niveau: document.documentElement.dataset.papier, titreOnglet: document.title,
        corps: style('body', 'fontFamily', 'fontSize'),
        titrePage: style('h1', 'fontFamily', 'fontSize', 'fontWeight'),
        carte: style('[data-slot="card"]', 'borderRadius', 'boxShadow', 'backgroundColor', 'borderTopWidth'),
        bouton: style('main button', 'borderRadius', 'height'),
        barreLaterale: style('[data-slot="sidebar-container"], [data-sidebar="sidebar"]', 'width', 'backgroundColor'),
        volet: style('[data-slot="sidebar-inset"]', 'borderRadius', 'backgroundColor', 'marginTop', 'boxShadow'),
        debordement: document.documentElement.scrollWidth > innerWidth,
        fil: [...document.querySelectorAll('nav[aria-label="breadcrumb"] li, [data-slot="breadcrumb-list"] li')].map(li => li.textContent.trim()).filter(Boolean),
      };
    });
  }
}
// Menu : libellés réels, section par section (ordinateur).
await page.setViewportSize({ width: 1440, height: 900 }); await page.goto(`${base}/?variant=3`); await page.waitForLoadState('networkidle');
const menu = await page.evaluate(() => [...document.querySelectorAll('[data-sidebar="menu-button"]')].map(b => ({
  texte: b.textContent.trim(), tronque: [...b.querySelectorAll('span')].some(s => s.scrollWidth > s.clientWidth), icone: !!b.querySelector('svg') })));
const groupes = await page.evaluate(() => [...document.querySelectorAll('[data-sidebar="group-label"]')].map(l => ({ texte: l.textContent.trim(), visible: getComputedStyle(l).display !== 'none' })));
await writeFile(path.join(out, 'mesures.json'), JSON.stringify({ base, ecrans: ECRANS, menu, groupes, mesures, errors: [...new Set(errors)] }, null, 2));
console.log(`${Object.keys(mesures).length} écrans mesurés, ${errors.length} erreur(s) ; sortie : ${out}`);
await browser.close();
