import { errorMessage as contentError } from '../content/types';

export type SiteKind = 'navigation' | 'article' | 'media' | 'theme';
export type Translated<T> = Record<string, T>;
export type NavTarget = { type: 'page'; pages: Translated<string> } | { type: 'article'; entryId: string } | { type: 'product'; productId: string };
export interface NavItem { id: string; labels: Translated<string>; target: NavTarget }
export interface NavigationDocument { items: NavItem[] }
export type ArticleBlock = { id: string } & ({ type: 'text'; text: string } | { type: 'media'; mediaId: string } | { type: 'product'; productId: string });
export interface ArticleTranslation { slug: string; title: string; summary: string; blocks: ArticleBlock[] }
export interface ArticleDocument { coverMediaId: string | null; translations: Translated<ArticleTranslation> }
export interface MediaDocument { assetId: string; translations: Translated<{ alt: string; caption: string }> }
export interface ThemeDocument { accent: string; font: string; logoMediaId: string | null; footer: Translated<string> }
export type SiteDocument = NavigationDocument | ArticleDocument | MediaDocument | ThemeDocument;

export interface SiteIssue { code: string; path: string; language: string | null; message: string; blocking: boolean }
export interface SiteEntry {
  id: string; kind: SiteKind; handle: string; title: string; revision: number; headVersion: number;
  fencingToken: number; leaseHolder: string | null; expiresAt: string | null; updatedAt: string;
}
export interface SiteVersion {
  version: number; parentVersion: number | null; state: 'draft' | 'validated'; document: SiteDocument; contentDigest: string;
  schema: string; createdAt: string; validatedAt: string | null; warnings: SiteIssue[]; authorId: string;
}
export interface SiteDetail extends SiteEntry { languages: string[]; versions: SiteVersion[] }
export const entryFields = 'id kind handle title revision headVersion fencingToken leaseHolder expiresAt updatedAt';
export const issueFields = 'code path language message blocking';

export const kinds: Record<SiteKind, { plural: string; singular: string; intro: string; handle: string; frameHandle?: string }> = {
  navigation: { plural: 'Navigation', singular: 'navigation', handle: 'principale', frameHandle: 'principale',
    intro: 'Les liens du haut de la boutique. Chaque lien pointe vers une page, un article ou un produit existant ; rien n’est recopié.' },
  article: { plural: 'Blog', singular: 'article', handle: 'nouvel-article',
    intro: 'Les articles du journal de la boutique, rédigés dans chaque langue du canal.' },
  media: { plural: 'Médias de la boutique', singular: 'média', handle: 'nouveau-media',
    intro: 'Une image de la bibliothèque avec son texte alternatif et sa légende par langue. Articles et thème y renvoient.' },
  theme: { plural: 'Thème', singular: 'réglages du thème', handle: 'boutique', frameHandle: 'boutique',
    intro: 'Couleur d’accent, typographie, logo et pied de page du thème boutique.' },
};
export const accents = [
  { value: 'encre', label: 'Encre', color: '#2856ba' }, { value: 'foret', label: 'Forêt', color: '#266344' },
  { value: 'terre', label: 'Terre', color: '#8a4d13' }, { value: 'prune', label: 'Prune', color: '#7a3466' },
];
export const fonts = [{ value: 'sans', label: 'Linéale (système)' }, { value: 'serif', label: 'Avec empattements' }];

export function emptyDocument(kind: SiteKind, languages: string[]): SiteDocument {
  if (kind === 'navigation') return { items: [] };
  if (kind === 'article') return { coverMediaId: null, translations: Object.fromEntries(languages.map(code => [code, { slug: '', title: '', summary: '', blocks: [] }])) };
  if (kind === 'media') return { assetId: '', translations: Object.fromEntries(languages.map(code => [code, { alt: '', caption: '' }])) };
  return { accent: 'encre', font: 'sans', logoMediaId: null, footer: Object.fromEntries(languages.map(code => [code, ''])) };
}

const filled = <T,>(values: Translated<T>, keep: (value: T) => boolean) => Object.fromEntries(Object.entries(values).filter(([, value]) => keep(value)).sort(([a], [b]) => a.localeCompare(b)));

/** Empty fields of a language are an absent translation: the server reports it instead of storing blanks. */
export function cleanDocument(kind: SiteKind, document: SiteDocument): SiteDocument {
  if (kind === 'navigation') return { items: (document as NavigationDocument).items.map(item => ({ ...item,
    labels: filled(item.labels, label => !!label.trim()),
    target: item.target.type === 'page' ? { type: 'page', pages: filled(item.target.pages, id => !!id) } : item.target })) };
  if (kind === 'article') {
    const article = document as ArticleDocument;
    return { coverMediaId: article.coverMediaId || null, translations: filled(article.translations, item => !!(item.title.trim() || item.slug.trim() || item.summary.trim() || item.blocks.length)) };
  }
  if (kind === 'media') {
    const media = document as MediaDocument;
    return { assetId: media.assetId, translations: filled(media.translations, item => !!(item.alt.trim() || item.caption.trim())) };
  }
  const theme = document as ThemeDocument;
  return { ...theme, logoMediaId: theme.logoMediaId || null, footer: filled(theme.footer, text => !!text.trim()) };
}

/** Editors keep a slot per channel language so that a missing translation shows as an empty field. */
export function withLanguages(kind: SiteKind, document: SiteDocument, languages: string[]): SiteDocument {
  const fill = <T,>(values: Translated<T>, empty: () => T) => Object.fromEntries(languages.map(code => [code, values[code] ?? empty()]));
  if (kind === 'navigation') return { items: (document as NavigationDocument).items.map(item => ({ ...item, labels: fill(item.labels, () => ''),
    target: item.target.type === 'page' ? { type: 'page', pages: fill(item.target.pages, () => '') } : item.target })) };
  if (kind === 'article') return { ...(document as ArticleDocument), translations: fill((document as ArticleDocument).translations, () => ({ slug: '', title: '', summary: '', blocks: [] })) };
  if (kind === 'media') return { ...(document as MediaDocument), translations: fill((document as MediaDocument).translations, () => ({ alt: '', caption: '' })) };
  return { ...(document as ThemeDocument), footer: fill((document as ThemeDocument).footer, () => '') };
}

/** jsonb does not keep key order: compare a canonical form. */
export function signature(value: unknown): string {
  const sort = (item: unknown): unknown => Array.isArray(item) ? item.map(sort)
    : item && typeof item === 'object' ? Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, inner]) => [key, sort(inner)])) : item;
  return JSON.stringify(sort(value));
}

type FieldError = { extensions?: { code?: string; issues?: SiteIssue[] }; message?: string };
export function errorIssues(error: unknown): SiteIssue[] {
  return (error as { fieldErrors?: FieldError[] })?.fieldErrors?.[0]?.extensions?.issues ?? [];
}
export function siteError(error: unknown): string {
  const first = (error as { fieldErrors?: FieldError[] })?.fieldErrors?.[0];
  const code = first?.extensions?.code;
  const messages: Record<string, string> = {
    SITE_LINK_BROKEN: 'Rien n’a été enregistré : un lien pointe vers une page, un article ou un produit absent de ce canal.',
    SITE_MEDIA_MISSING: 'Rien n’a été enregistré : un média ou une image est absent de ce canal.',
    SITE_SLUG_TAKEN: 'Rien n’a été enregistré : cette adresse d’article est déjà utilisée dans cette langue.',
    SITE_TRANSLATION_MISSING: 'Version non validée : des traductions manquent. Enregistrez un brouillon ou complétez-les.',
    TARGET_VERSION_CHANGED: 'Ce contenu a changé depuis son chargement : un autre éditeur a enregistré une version. Votre saisie est conservée ; rien n’a été écrasé.',
    EDIT_RESERVED: 'Ce contenu est réservé par un autre éditeur. Vous pouvez consulter ses versions.',
    EDIT_LEASE_LOST: 'Votre réservation a expiré ou a été remplacée. Votre saisie est conservée. Réservez à nouveau avant d’enregistrer.',
    CONTENT_SLUG_EXISTS: 'Cet identifiant existe déjà pour ce type de contenu.',
    CONTENT_NOT_FOUND: 'Ce contenu n’est pas accessible dans le canal actif.',
    PREVIEW_UNAVAILABLE: 'Le rendu privé n’est pas configuré sur le serveur commerce.',
  };
  return code && messages[code] || contentError(error);
}

export const versionLabel = (version: SiteVersion) => `v${version.version} · ${version.state === 'validated' ? 'Validée' : 'Brouillon'}`;
