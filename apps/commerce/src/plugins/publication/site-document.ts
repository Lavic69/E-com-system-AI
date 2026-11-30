import { createHash } from 'node:crypto';
import { fail } from '../content/document';

export const siteKinds = ['navigation', 'article', 'media', 'theme'] as const;
export type SiteKind = typeof siteKinds[number];
export const siteSchemas: Record<SiteKind, string> = {
  navigation: 'site-navigation-1', article: 'site-article-1', media: 'site-media-1', theme: 'site-theme-1',
};
/** Handles the storefront frame reads; other entries of these kinds are kept but not rendered. */
export const frameHandles = { navigation: 'principale', theme: 'boutique' } as const;
/** Presets implemented by the theme code: settings never carry CSS. */
export const themeAccents = ['encre', 'foret', 'terre', 'prune'] as const;
export const themeFonts = ['sans', 'serif'] as const;

/** Translated values keyed by language code; only the channel's languages are accepted. */
export type Translated<T> = Record<string, T>;
export type NavTarget =
  | { type: 'page'; pages: Translated<string> }
  | { type: 'article'; entryId: string }
  | { type: 'product'; productId: string };
export interface NavItem { id: string; labels: Translated<string>; target: NavTarget }
export interface NavigationDocument { items: NavItem[] }
export type ArticleBlock =
  | { id: string; type: 'text'; text: string }
  | { id: string; type: 'media'; mediaId: string }
  | { id: string; type: 'product'; productId: string };
export interface ArticleTranslation { slug: string; title: string; summary: string; blocks: ArticleBlock[] }
export interface ArticleDocument { coverMediaId: string | null; translations: Translated<ArticleTranslation> }
export interface MediaDocument { assetId: string; translations: Translated<{ alt: string; caption: string }> }
export interface ThemeDocument { accent: typeof themeAccents[number]; font: typeof themeFonts[number]; logoMediaId: string | null; footer: Translated<string> }
export type SiteDocument = NavigationDocument | ArticleDocument | MediaDocument | ThemeDocument;

export interface SiteIssue {
  /** LINK_BROKEN, MEDIA_MISSING and SLUG_TAKEN block any save; TRANSLATION_MISSING blocks validation only. */
  code: 'LINK_BROKEN' | 'MEDIA_MISSING' | 'SLUG_TAKEN' | 'TRANSLATION_MISSING';
  path: string;
  language: string | null;
  message: string;
  blocking: boolean;
}

function object(value: unknown, where: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('INVALID_CONTENT', `${where} : objet attendu.`);
  return value as Record<string, unknown>;
}
function keys(value: Record<string, unknown>, expected: string[], where: string) {
  if (Object.keys(value).length !== expected.length || expected.some(key => !Object.hasOwn(value, key))) {
    fail('INVALID_CONTENT', `${where} : champs inconnus ou manquants.`);
  }
}
function text(value: unknown, max: number, where: string, allowEmpty = false): string {
  if (typeof value !== 'string' || (!allowEmpty && !value.trim()) || value.length > max) fail('INVALID_CONTENT', `${where} : texte vide ou trop long.`);
  return value;
}
function reference(value: unknown, where: string): string {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,9}$/.test(value) || Number(value) > 2147483647) fail('INVALID_CONTENT', `${where} : référence invalide.`);
  return value;
}
function optionalReference(value: unknown, where: string): string | null {
  return value === null ? null : reference(value, where);
}
function identifier(value: unknown, ids: Set<string>, where: string): string {
  const id = text(value, 80, where);
  if (!/^[a-zA-Z0-9_-]+$/.test(id) || ids.has(id)) fail('INVALID_CONTENT', `${where} : identifiant invalide ou répété.`);
  ids.add(id);
  return id;
}
export const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Language keys sorted: the digest does not depend on the incoming key order. */
function translated<T>(value: unknown, languages: readonly string[], where: string, read: (item: unknown, where: string) => T): Translated<T> {
  const record = object(value, where);
  const result: Translated<T> = {};
  for (const language of Object.keys(record).sort()) {
    if (!languages.includes(language)) fail('INVALID_CONTENT', `${where} : langue ${language} absente de ce canal.`);
    result[language] = read(record[language], `${where}.${language}`);
  }
  return result;
}

function navigation(value: Record<string, unknown>, languages: readonly string[]): NavigationDocument {
  keys(value, ['items'], 'navigation');
  if (!Array.isArray(value.items) || value.items.length > 20) fail('INVALID_CONTENT', 'navigation : 20 liens maximum.');
  const ids = new Set<string>();
  return { items: value.items.map((input, index) => {
    const where = `items[${index}]`;
    const item = object(input, where);
    keys(item, ['id', 'labels', 'target'], where);
    const id = identifier(item.id, ids, `${where}.id`);
    const labels = translated(item.labels, languages, `${where}.labels`, (label, at) => text(label, 60, at));
    const target = object(item.target, `${where}.target`);
    let parsed: NavTarget;
    switch (target.type) {
      case 'page':
        keys(target, ['type', 'pages'], `${where}.target`);
        parsed = { type: 'page', pages: translated(target.pages, languages, `${where}.target.pages`, reference) };
        break;
      case 'article':
        keys(target, ['type', 'entryId'], `${where}.target`);
        parsed = { type: 'article', entryId: reference(target.entryId, `${where}.target.entryId`) };
        break;
      case 'product':
        keys(target, ['type', 'productId'], `${where}.target`);
        parsed = { type: 'product', productId: reference(target.productId, `${where}.target.productId`) };
        break;
      default: return fail('INVALID_CONTENT', `${where}.target : type de lien inconnu.`);
    }
    return { id, labels, target: parsed };
  }) };
}

function articleBlocks(value: unknown, where: string): ArticleBlock[] {
  if (!Array.isArray(value) || value.length > 100) fail('INVALID_CONTENT', `${where} : 100 blocs maximum.`);
  const ids = new Set<string>();
  return value.map((input, index) => {
    const at = `${where}[${index}]`;
    const block = object(input, at);
    const id = identifier(block.id, ids, `${at}.id`);
    switch (block.type) {
      case 'text': keys(block, ['id', 'type', 'text'], at); return { id, type: 'text' as const, text: text(block.text, 20000, `${at}.text`) };
      case 'media': keys(block, ['id', 'type', 'mediaId'], at); return { id, type: 'media' as const, mediaId: reference(block.mediaId, `${at}.mediaId`) };
      case 'product': keys(block, ['id', 'type', 'productId'], at); return { id, type: 'product' as const, productId: reference(block.productId, `${at}.productId`) };
      default: return fail('INVALID_CONTENT', `${at} : type de bloc inconnu.`);
    }
  });
}

function article(value: Record<string, unknown>, languages: readonly string[]): ArticleDocument {
  keys(value, ['coverMediaId', 'translations'], 'article');
  const translations = translated(value.translations, languages, 'translations', (input, where) => {
    const item = object(input, where);
    keys(item, ['slug', 'title', 'summary', 'blocks'], where);
    const slug = text(item.slug, 160, `${where}.slug`);
    if (!slugPattern.test(slug)) fail('INVALID_CONTENT', `${where}.slug : lettres minuscules, chiffres et tirets.`);
    return { slug, title: text(item.title, 160, `${where}.title`), summary: text(item.summary, 400, `${where}.summary`, true), blocks: articleBlocks(item.blocks, `${where}.blocks`) };
  });
  if (!Object.keys(translations).length) fail('INVALID_CONTENT', 'article : au moins une langue est requise.');
  return { coverMediaId: optionalReference(value.coverMediaId, 'coverMediaId'), translations };
}

function media(value: Record<string, unknown>, languages: readonly string[]): MediaDocument {
  keys(value, ['assetId', 'translations'], 'média');
  const translations = translated(value.translations, languages, 'translations', (input, where) => {
    const item = object(input, where);
    keys(item, ['alt', 'caption'], where);
    return { alt: text(item.alt, 500, `${where}.alt`), caption: text(item.caption, 500, `${where}.caption`, true) };
  });
  if (!Object.keys(translations).length) fail('INVALID_CONTENT', 'média : au moins un texte alternatif est requis.');
  return { assetId: reference(value.assetId, 'assetId'), translations };
}

function theme(value: Record<string, unknown>, languages: readonly string[]): ThemeDocument {
  keys(value, ['accent', 'font', 'logoMediaId', 'footer'], 'thème');
  if (!themeAccents.includes(value.accent as never)) fail('INVALID_CONTENT', `accent : ${themeAccents.join(', ')}.`);
  if (!themeFonts.includes(value.font as never)) fail('INVALID_CONTENT', `font : ${themeFonts.join(', ')}.`);
  return { accent: value.accent as ThemeDocument['accent'], font: value.font as ThemeDocument['font'],
    logoMediaId: optionalReference(value.logoMediaId, 'logoMediaId'),
    footer: translated(value.footer, languages, 'footer', (item, where) => text(item, 300, where)) };
}

/** Structural validation; references and translations are checked against the channel by SiteService.inspect. */
export function validateSiteDocument(kind: SiteKind, input: unknown, languages: readonly string[]): SiteDocument {
  const value = object(input, 'document');
  const document = kind === 'navigation' ? navigation(value, languages) : kind === 'article' ? article(value, languages)
    : kind === 'media' ? media(value, languages) : theme(value, languages);
  if (Buffer.byteLength(JSON.stringify(document), 'utf8') > 256000) fail('INVALID_CONTENT', 'Contenu trop volumineux.');
  return document;
}

export const siteDigest = (document: SiteDocument) => `sha256:${createHash('sha256').update(JSON.stringify(document)).digest('hex')}`;

/** Label shown in lists: the default language first, then any other. */
export function siteTitle(kind: SiteKind, handle: string, document: SiteDocument, defaultLanguage: string): string {
  const pick = <T>(values: Translated<T>) => values[defaultLanguage] ?? Object.values(values)[0];
  if (kind === 'article') return pick((document as ArticleDocument).translations)?.title ?? handle;
  if (kind === 'media') return pick((document as MediaDocument).translations)?.alt.slice(0, 160) ?? handle;
  return handle;
}

/** Translations the channel expects but the document does not carry. Pure. */
export function missingTranslations(kind: SiteKind, document: SiteDocument, languages: readonly string[]): SiteIssue[] {
  const issues: SiteIssue[] = [];
  const missing = (path: string, values: Translated<unknown>, what: string) => {
    for (const language of languages) if (!Object.hasOwn(values, language)) {
      issues.push({ code: 'TRANSLATION_MISSING', path, language, blocking: false, message: `${what} : traduction ${language.toUpperCase()} manquante.` });
    }
  };
  if (kind === 'navigation') for (const [index, item] of (document as NavigationDocument).items.entries()) {
    missing(`items[${index}].labels`, item.labels, `Libellé du lien ${index + 1}`);
    if (item.target.type === 'page') missing(`items[${index}].target.pages`, item.target.pages, `Page du lien ${index + 1}`);
  }
  if (kind === 'article') missing('translations', (document as ArticleDocument).translations, 'Article');
  if (kind === 'media') missing('translations', (document as MediaDocument).translations, 'Texte alternatif');
  if (kind === 'theme') missing('footer', (document as ThemeDocument).footer, 'Pied de page');
  return issues;
}
