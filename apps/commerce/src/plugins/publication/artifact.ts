import { createHash } from 'node:crypto';
import type { PageDocument } from '../content/document';
import type { ThemeBundle } from './theme-code/bundle';
import type { ArticleDocument, MediaDocument, ThemeDocument, Translated } from './site-document';

export const artifactSchema = 'site-artifact-1';
export type SelectedKind = 'page' | 'navigation' | 'theme' | 'article' | 'media' | 'theme-code';
/** One content version carried by an artifact. */
export interface Selected { kind: SelectedKind; id: string; version: number; contentDigest: string }

export type ManifestTarget =
  | { type: 'page'; slugs: Translated<string> }
  | { type: 'article'; slugs: Translated<string> }
  | { type: 'product'; productId: string };

/**
 * Everything the storefront needs to render the published site of one channel, except the catalogue:
 * prices, stock and product names are read at rendering time and never enter an artifact.
 * Built in a fixed order so that the same selection always gives the same text, hence the same digest.
 */
export interface SiteManifest {
  schema: typeof artifactSchema;
  channel: { id: string; code: string; market: string; languages: string[]; defaultLanguageCode: string; currencyCode: string };
  themeVersion: string;
  selection: Selected[];
  settings: null | { entryId: string; version: number; schema: string; document: ThemeDocument };
  navigation: null | { entryId: string; version: number; items: { id: string; labels: Translated<string>; target: ManifestTarget }[] };
  media: Record<string, { version: number; assetId: string; translations: MediaDocument['translations'] }>;
  pages: { id: string; languageCode: string; slug: string; version: number; contentDigest: string; schema: string; document: PageDocument }[];
  articles: { id: string; version: number; contentDigest: string; schema: string; document: ArticleDocument }[];
  assetIds: string[];
  productIds: string[];
  /** Inert output of an isolated theme code build. The key is absent when the channel publishes no theme code. */
  themeCode?: { proposalId: string; version: number; sourceDigest: string; bundleDigest: string; bundle: ThemeBundle };
}

export interface BuildIssue { code: string; path: string; message: string }

export const sha256 = (text: string) => `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`;
export const selectionDigest = (selection: Selected[]) => sha256(JSON.stringify(selection.map(item => [item.kind, item.id, item.version, item.contentDigest])));

/** URL segment of a market: the channel code without accents, in lower case (`États-Unis` → `etats-unis`). */
export function marketKey(code: string): string {
  return code.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63);
}

export function routeCount(manifest: Pick<SiteManifest, 'pages' | 'articles'>): number {
  return manifest.pages.length + manifest.articles.reduce((total, article) => total + Object.keys(article.document.translations).length, 0);
}

export interface ArtifactChange { kind: SelectedKind; id: string; label: string; fromVersion: number | null; toVersion: number | null; change: 'added' | 'removed' | 'changed' | 'same' }
export interface ArtifactRoute { languageCode: string; path: string; title: string; inFrom: boolean; inTo: boolean }

function label(manifest: SiteManifest, item: Selected): string {
  if (item.kind === 'page') { const page = manifest.pages.find(entry => entry.id === item.id); return page ? `Page « ${page.document.title} » (${page.languageCode.toUpperCase()})` : `Page #${item.id}`; }
  if (item.kind === 'article') {
    const translations = manifest.articles.find(entry => entry.id === item.id)?.document.translations ?? {};
    const title = (translations[manifest.channel.defaultLanguageCode] ?? Object.values(translations)[0])?.title;
    return title ? `Article « ${title} »` : `Article #${item.id}`;
  }
  return item.kind === 'theme-code' ? `Code du thème (proposition #${item.id})` : item.kind === 'navigation' ? 'Navigation' : item.kind === 'theme' ? 'Réglages du thème' : `Média #${item.id}`;
}

function routes(manifest: SiteManifest): Map<string, { languageCode: string; path: string; title: string }> {
  const result = new Map<string, { languageCode: string; path: string; title: string }>();
  for (const languageCode of manifest.channel.languages) result.set(`${languageCode} /`, { languageCode, path: '/', title: 'Sommaire' });
  for (const page of manifest.pages) result.set(`${page.languageCode} /${page.slug}`, { languageCode: page.languageCode, path: `/${page.slug}`, title: page.document.title });
  for (const article of manifest.articles) for (const [languageCode, translation] of Object.entries(article.document.translations)) {
    result.set(`${languageCode} /blog/${translation.slug}`, { languageCode, path: `/blog/${translation.slug}`, title: translation.title });
  }
  return result;
}

/** What changes between two artifacts (`from` null: nothing published yet). Pure. */
export function compareManifests(from: SiteManifest | null, to: SiteManifest): { changes: ArtifactChange[]; routes: ArtifactRoute[]; themeChanged: boolean } {
  const key = (item: Selected) => `${item.kind}:${item.id}`;
  const before = new Map((from?.selection ?? []).map(item => [key(item), item]));
  const after = new Map(to.selection.map(item => [key(item), item]));
  const changes: ArtifactChange[] = [];
  for (const [id, item] of after) {
    const previous = before.get(id);
    changes.push({ kind: item.kind, id: item.id, label: label(to, item), fromVersion: previous?.version ?? null, toVersion: item.version,
      change: !previous ? 'added' : previous.version === item.version ? 'same' : 'changed' });
  }
  for (const [id, item] of before) if (!after.has(id)) {
    changes.push({ kind: item.kind, id: item.id, label: label(from!, item), fromVersion: item.version, toVersion: null, change: 'removed' });
  }
  const fromRoutes = from ? routes(from) : new Map<string, never>();
  const toRoutes = routes(to);
  const all = new Map([...fromRoutes, ...toRoutes]);
  return {
    changes, themeChanged: !!from && (from.themeVersion !== to.themeVersion || from.themeCode?.bundleDigest !== to.themeCode?.bundleDigest),
    routes: [...all].map(([id, route]) => ({ ...route, inFrom: fromRoutes.has(id), inTo: toRoutes.has(id) })),
  };
}
