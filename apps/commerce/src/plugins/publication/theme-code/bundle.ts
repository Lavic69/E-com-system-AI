import { createHash } from 'node:crypto';

/**
 * The only thing a theme build may produce: a stylesheet and a layout tree. It is inert by construction
 * (no link, image, script, inline style or event attribute can be expressed) and validated here before it is
 * stored, then again by the storefront before any rendering.
 */
export const bundleSchema = 'theme-bundle-1';
export const slots = ['header', 'content', 'footer'] as const;
export const tags = ['div', 'section', 'header', 'footer', 'aside', 'p', 'span', 'strong', 'em', 'h2', 'h3', 'ul', 'li'] as const;
export type LayoutNode = string | { slot: (typeof slots)[number] } | { tag: (typeof tags)[number]; class: string; children: LayoutNode[] };
export interface ThemeBundle { schema: typeof bundleSchema; css: string; layout: LayoutNode[] }

export const bundleLimits = { cssBytes: 64 * 1024, nodes: 400, depth: 12, textLength: 2000, classes: 8 };
const classPattern = /^[A-Za-z][A-Za-z0-9_-]{0,39}$/;
/** External resources and obfuscation are refused outright; the storefront CSP forbids them as well. */
const forbiddenCss: [RegExp, string][] = [
  [/@import/i, '@import'], [/url\s*\(/i, 'url()'], [/\\/, 'la barre oblique inverse'], [/</, 'le caractère <'],
  [/expression\s*\(/i, 'expression()'], [/image-set\s*\(/i, 'image-set()'], [/\bsrc\s*\(/i, 'src()'], [/@font-face/i, '@font-face'],
  [/@namespace/i, '@namespace'], [/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/, 'un caractère de contrôle'],
];

class Invalid extends Error {}
const refuse = (message: string): never => { throw new Invalid(message); };
const plain = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const onlyKeys = (value: Record<string, unknown>, allowed: string[], where: string) => {
  for (const key of Object.keys(value)) if (!allowed.includes(key)) refuse(`${where} : champ « ${key.slice(0, 40)} » non permis.`);
};

function checkCss(css: unknown): string {
  if (typeof css !== 'string') return refuse('css : un texte est attendu.');
  if (Buffer.byteLength(css, 'utf8') > bundleLimits.cssBytes) refuse(`css : ${bundleLimits.cssBytes / 1024} Ko au plus.`);
  for (const [pattern, name] of forbiddenCss) if (pattern.test(css)) refuse(`css : ${name} n’est pas permis.`);
  return css;
}

function checkLayout(layout: unknown): LayoutNode[] {
  let count = 0;
  const seen = new Map<string, number>();
  const node = (value: unknown, depth: number, where: string): LayoutNode => {
    if (++count > bundleLimits.nodes) refuse(`layout : ${bundleLimits.nodes} nœuds au plus.`);
    if (depth > bundleLimits.depth) refuse(`layout : ${bundleLimits.depth} niveaux au plus.`);
    if (typeof value === 'string') {
      if (value.length > bundleLimits.textLength) refuse(`${where} : texte de ${bundleLimits.textLength} caractères au plus.`);
      return value;
    }
    if (!plain(value)) return refuse(`${where} : texte, emplacement ou élément attendu.`);
    if ('slot' in value) {
      onlyKeys(value, ['slot'], where);
      const slot = value.slot as (typeof slots)[number];
      if (!slots.includes(slot)) refuse(`${where} : emplacement inconnu.`);
      seen.set(slot, (seen.get(slot) ?? 0) + 1);
      return { slot };
    }
    onlyKeys(value, ['tag', 'class', 'children'], where);
    const tag = value.tag as (typeof tags)[number];
    if (!tags.includes(tag)) refuse(`${where} : balise « ${String(value.tag).slice(0, 40)} » non permise.`);
    const className = value.class ?? '';
    if (typeof className !== 'string') return refuse(`${where} : class doit être un texte.`);
    const classes = className.split(/\s+/).filter(Boolean);
    if (classes.length > bundleLimits.classes || classes.some(item => !classPattern.test(item))) refuse(`${where} : classes non permises.`);
    const children = value.children ?? [];
    if (!Array.isArray(children)) return refuse(`${where} : children doit être une liste.`);
    return { tag, class: classes.join(' '), children: children.map((child, index) => node(child, depth + 1, `${where}.${tag}[${index}]`)) };
  };
  if (!Array.isArray(layout)) return refuse('layout : une liste de nœuds est attendue.');
  const result = layout.map((child, index) => node(child, 1, `layout[${index}]`));
  if (seen.get('content') !== 1) refuse('layout : l’emplacement « content » doit figurer exactement une fois.');
  if ((seen.get('header') ?? 0) > 1 || (seen.get('footer') ?? 0) > 1) refuse('layout : « header » et « footer » figurent au plus une fois.');
  return result;
}

export const sha256 = (text: string) => `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`;

/** Returns the canonical text of a valid bundle (fixed key order, so one content has one digest), or the reason it is refused. */
export function validateBundle(value: unknown): { ok: true; bundle: ThemeBundle; text: string; digest: string } | { ok: false; message: string } {
  try {
    if (!plain(value)) refuse('La sortie doit être un objet { css, layout }.');
    const input = value as Record<string, unknown>;
    onlyKeys(input, ['schema', 'css', 'layout'], 'sortie');
    if (input.schema !== undefined && input.schema !== bundleSchema) refuse('sortie : schéma inconnu.');
    const bundle: ThemeBundle = { schema: bundleSchema, css: checkCss(input.css), layout: checkLayout(input.layout) };
    const text = JSON.stringify(bundle);
    return { ok: true, bundle, text, digest: sha256(text) };
  } catch (error) {
    if (error instanceof Invalid) return { ok: false, message: error.message };
    throw error;
  }
}
