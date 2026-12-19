// PROTOTYPE JETABLE. Porte les pages « Ventes » et « Actions » de la variante A (Papier) du prototype HTML
// (branche prototype/direction-visuelle) vers des fichiers utilisables dans le vrai Dashboard :
//   node apps/dashboard/src/extensions/prototype-papier/gen.mjs
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';

const here = import.meta.dirname;
const source = 'prototype/direction-visuelle:apps/dashboard/prototype-direction-visuelle';
const html = execFileSync('git', ['show', `${source}/index.html`], { encoding: 'utf8', maxBuffer: 1e8 });
writeFileSync(path.join(here, 'fonts/Urbanist.ttf'), execFileSync('git', ['show', `${source}/fonts/Urbanist.ttf`], { maxBuffer: 1e8 }));

const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
const root = postcss.parse(css);
const dropped = /^\.pp \.(proto|app|nav|marque|rappel|haut|recherche|rond|membre|compte)\b/;
root.walkAtRules(rule => {
  if (rule.name === 'font-face') rule.remove();
  // La page vit dans le volet de contenu de la coque : elle se mesure à sa largeur, pas à celle de la fenêtre.
  if (rule.name === 'media') { rule.name = 'container'; rule.params = 'pp (max-width: 900px)'; }
});
root.walkRules(rule => {
  const selectors = rule.selectors
    .filter(s => !/data-variant="[BC]"/.test(s))
    .map(s => s.replaceAll('body[data-variant="A"]', '§').trim())
    .map(s => (s === ':root' || s === 'body' || s === '§') ? '.pp' : s.startsWith('§') ? `.pp${s.slice(1)}` : `.pp ${s}`)
    .filter(s => !dropped.test(s));
  if (selectors.length) rule.selectors = selectors; else rule.remove();
});
const tail = `
/* Ajouts du portage : la coque fournit le fond ; la page se mesure à sa propre largeur. */
.pp-wrap { container: pp / inline-size; }
.pp { min-height: 0; background: none; padding: var(--marge); }
.pp .titre h1 { display: inline-block; margin-right: 12px; }
`;
writeFileSync(path.join(here, 'pages.css'), `/* GÉNÉRÉ par gen.mjs, ne pas modifier à la main. */\n${root.toString()}\n${tail}`);

const section = id => html.match(new RegExp(`<section id="${id}"[^>]*>([\\s\\S]*?)</section>`))[1];
const withDemo = s => s.replace('</h1>', '</h1><span class="demo">Données de démonstration</span>');
writeFileSync(path.join(here, 'pages-html.ts'), `// GÉNÉRÉ par gen.mjs, ne pas modifier à la main.\nexport const VENTES = ${JSON.stringify(withDemo(section('ventes')))};\nexport const ACTIONS = ${JSON.stringify(withDemo(section('actions')))};\n`);
console.log('pages.css :', root.nodes.length, 'blocs ; pages-html.ts et fonts/Urbanist.ttf écrits');
