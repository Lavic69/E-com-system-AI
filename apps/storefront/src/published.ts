import { createHash } from 'node:crypto';
import { ApiError } from './api.ts';
import { escape } from './html.ts';
import { openThemeCode, type ThemeCode } from './theme/code.ts';
import type { ThemeIdentity } from './theme/identity.ts';
import { labelsFor } from './theme/labels.ts';
import { renderContent } from './theme/render.ts';
import type { ArticleHeader, ArtifactPayload, Frame, RenderBlock, ShopProduct, SiteManifest } from './types.ts';

type Asset = { preview: string; width: number; height: number };
/** An artifact whose text matches its digest, parsed once and kept while the pointer designates it. */
export interface Artifact { id: string; digest: string; manifest: SiteManifest; assets: Map<string, Asset>; code: ThemeCode | null }

export function openArtifact(payload: ArtifactPayload, expectedDigest: string): Artifact {
  const digest = `sha256:${createHash('sha256').update(payload.manifest, 'utf8').digest('hex')}`;
  if (digest !== payload.digest || digest !== expectedDigest) throw new ApiError('ARTIFACT_CORRUPT', 'L’artefact reçu ne correspond pas à son empreinte.');
  const manifest = JSON.parse(payload.manifest) as SiteManifest;
  if (manifest.schema !== 'site-artifact-1') throw new ApiError('ARTIFACT_CORRUPT', 'Format d’artefact inconnu.');
  return { id: payload.id, digest, manifest, assets: new Map(payload.assets.map(asset => [asset.id, asset])), code: openThemeCode(manifest) };
}

export type Route =
  | { kind: 'index'; pageId: string; pageVersion: string }
  | { kind: 'page'; pageId: string; pageVersion: string; page: SiteManifest['pages'][number] }
  | { kind: 'article'; pageId: string; pageVersion: string; article: SiteManifest['articles'][number] }
  | { kind: 'product'; pageId: string; pageVersion: string; slug: string };

/** `path` is what follows `/<market>/<language>`. Only what the artifact carries has a route. */
export function resolveRoute(manifest: SiteManifest, language: string, path: string): Route | null {
  const parts = path.split('/').filter(Boolean);
  if (!manifest.channel.languages.includes(language) || parts.length > 2) return null;
  if (!parts.length) return { kind: 'index', pageId: 'index', pageVersion: 'index' };
  if (parts.length === 1) {
    const page = manifest.pages.find(item => item.languageCode === language && item.slug === parts[0]);
    return page ? { kind: 'page', pageId: `page:${page.id}`, pageVersion: `v${page.version}`, page } : null;
  }
  if (parts[0] === 'blog') {
    const article = manifest.articles.find(item => item.document.translations[language]?.slug === parts[1]);
    return article ? { kind: 'article', pageId: `article:${article.id}`, pageVersion: `v${article.version}`, article } : null;
  }
  // A product page only exists for a product the published content refers to; its data is the catalogue's.
  if (parts[0] === 'produits' && manifest.productIds.length && parts[1].length <= 160) return { kind: 'product', pageId: `product:${parts[1]}`, pageVersion: 'catalog', slug: parts[1] };
  return null;
}

/** Products whose catalogue data this rendering needs: its own blocks, and the navigation's product links. */
export function productsFor(manifest: SiteManifest, route: Route, language: string): string[] {
  if (route.kind === 'product') return manifest.productIds;
  const ids = (manifest.navigation?.items ?? []).flatMap(item => item.target.type === 'product' ? [item.target.productId] : []);
  const blocks = route.kind === 'page' ? route.page.document.blocks : route.kind === 'article' ? route.article.document.translations[language]?.blocks ?? [] : [];
  for (const block of blocks) if (block.type === 'product') ids.push(block.productId);
  return [...new Set(ids)];
}

function buildFrame(artifact: Artifact, language: string, products: Map<string, ShopProduct | null>, theme: ThemeIdentity, base: string): Frame {
  const { manifest } = artifact;
  const links: Frame['links'] = [];
  for (const item of manifest.navigation?.items ?? []) {
    const label = item.labels[language];
    const target = item.target;
    const slug = target.type === 'product' ? products.get(target.productId)?.slug : target.slugs[language];
    if (!label || !slug) continue; // not translated, or product no longer sold in this market
    links.push({ id: item.id, label, href: `${base}/${language}${target.type === 'page' ? '' : target.type === 'article' ? '/blog' : '/produits'}/${slug}` });
  }
  const settings = manifest.settings;
  const known = !!settings && theme.settingsSchemas.includes(settings.schema) && theme.accents.includes(settings.document.accent) && theme.fonts.includes(settings.document.font);
  const media = settings?.document.logoMediaId ? manifest.media[settings.document.logoMediaId] : undefined;
  const asset = media && artifact.assets.get(media.assetId);
  const text = media?.translations[language];
  return {
    links, accent: known ? settings.document.accent : 'encre', font: known ? settings.document.font : 'sans',
    footer: settings?.document.footer[language] ?? null,
    logo: asset && text ? { src: asset.preview, alt: text.alt, width: asset.width, height: asset.height } : null,
    sources: [], home: `${base}/${language}`,
    languages: manifest.channel.languages.map(code => ({ code, href: `${base}/${code}`, current: code === language })),
  };
}

function mediaBlock(artifact: Artifact, id: string, mediaId: string, language: string): Extract<RenderBlock, { type: 'media' }> {
  const media = artifact.manifest.media[mediaId];
  const asset = media && artifact.assets.get(media.assetId);
  const text = media?.translations[language];
  if (!asset) return { type: 'media', id, alt: '', src: null, state: 'missing' };
  if (!text) return { type: 'media', id, alt: '', src: null, state: 'untranslated' };
  return { type: 'media', id, alt: text.alt, caption: text.caption || undefined, src: asset.preview, width: asset.width, height: asset.height };
}

function productBlock(id: string, productId: string, products: Map<string, ShopProduct | null>): RenderBlock {
  const product = products.get(productId);
  return product && product.variants.length ? { type: 'product', id, status: 'available', product } : { type: 'product', id, status: 'unavailable' };
}

export interface PublishedInput {
  artifact: Artifact; route: Route; language: string; products: Map<string, ShopProduct | null>; theme: ThemeIdentity;
  /** `/<market>` for the published site, `/apercu/<grant>/site` for the private rendering of an artifact. */
  base: string;
  /** Private rendering only: shown above the page, and the page is kept out of indexes. */
  banner?: string;
  /** Published shop with its purchase path connected: product blocks carry a buy form. Never set for a private rendering. */
  checkout?: boolean;
}

/** Renders one route of an artifact with the catalogue read for this request. Null: the route has nothing to show (unknown product). Pure. */
export function renderPublished({ artifact, route, language, products, theme, base, banner, checkout }: PublishedInput): string | null {
  const { manifest } = artifact;
  const labels = labelsFor(language);
  const frame = buildFrame(artifact, language, products, theme, base);
  let title: string;
  let blocks: RenderBlock[];
  let article: ArticleHeader | null = null;
  const schema = route.kind === 'page' ? route.page.schema : route.kind === 'article' ? route.article.schema : null;
  if (schema && !theme.contentSchemas.includes(schema)) throw new ApiError('THEME_INCOMPATIBLE', `Schéma ${schema} inconnu du thème ${theme.id}.`);
  if (route.kind === 'index') {
    title = labels.index;
    const pages = manifest.pages.filter(page => page.languageCode === language).map(page => ({ label: page.document.title, href: `${base}/${language}/${page.slug}` }));
    const articles = manifest.articles.flatMap(item => { const translation = item.document.translations[language]; return translation ? [{ label: translation.title, href: `${base}/${language}/blog/${translation.slug}` }] : []; });
    blocks = [];
    if (pages.length) blocks.push({ type: 'links', id: 'pages', heading: labels.pages, items: pages });
    if (articles.length) blocks.push({ type: 'links', id: 'articles', heading: labels.blog, items: articles });
  } else if (route.kind === 'page') {
    title = route.page.document.title;
    blocks = route.page.document.blocks.map(block => {
      if (block.type === 'text') return block;
      if (block.type === 'product') return productBlock(block.id, block.productId, products);
      const asset = artifact.assets.get(block.assetId);
      return { type: 'media', id: block.id, alt: block.alt, src: asset?.preview ?? null, width: asset?.width, height: asset?.height };
    });
  } else if (route.kind === 'article') {
    const document = route.article.document;
    const translation = document.translations[language];
    if (!translation) return null;
    title = translation.title;
    blocks = translation.blocks.map(block => block.type === 'text' ? block
      : block.type === 'media' ? mediaBlock(artifact, block.id, block.mediaId, language) : productBlock(block.id, block.productId, products));
    article = { summary: translation.summary, cover: document.coverMediaId ? mediaBlock(artifact, 'cover', document.coverMediaId, language) : null };
  } else {
    const product = [...products.values()].find(item => item?.slug === route.slug);
    if (!product) return null;
    title = product.name;
    blocks = [productBlock('product', product.id, products)];
  }
  const attributes = { state: banner ? 'artifact-preview' : 'published', kind: route.kind, language, market: manifest.channel.market,
    currency: manifest.channel.currencyCode, artifact: artifact.id, page: route.pageId, version: route.pageVersion, theme: theme.id,
    ...(artifact.code ? { 'theme-code': artifact.code.digest.slice(0, 23) } : {}) };
  return `<!doctype html>
<html lang="${escape(language)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${banner ? '<meta name="robots" content="noindex, nofollow">\n' : ''}<meta name="theme-version" content="${escape(theme.id)}">
<title>${escape(title)}</title>
<link rel="stylesheet" href="${theme.cssPath}">
${artifact.code ? `<link rel="stylesheet" href="${artifact.code.cssPath}">\n` : ''}</head>
<body${Object.entries(attributes).map(([key, value]) => ` data-${key}="${escape(value)}"`).join('')}>
${banner ? `<header class="preview" role="region" aria-label="Aperçu privé"><div class="preview__line"><span class="preview__badge">${escape(banner)}</span><span class="preview__ref">${escape(artifact.id)} · ${escape(artifact.digest.slice(0, 19))}</span></div></header>\n` : ''}${renderContent(title, blocks, language, frame, article, !checkout ? 'not-connected' : banner ? 'preview-disabled' : { action: `${base}/${language}/commande/ajout` }, artifact.code?.layout)}
</body>
</html>`;
}
