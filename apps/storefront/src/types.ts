export interface PreviewPayload {
  state: 'ready' | 'stale';
  /** `page`: S11 page version; `article`: blog article version in `page.languageCode`. */
  kind: 'page' | 'article';
  grantId: string;
  expiresAt: string;
  issuedRevision: number;
  page: { id: string; slug: string; languageCode: string; title: string; revision: number; headVersion: number; selectedVersion: number | null };
  lease: { state: 'none' | 'active' | 'expired'; expiresAt: string | null };
  channel: { code: string; token: string; defaultLanguageCode: string; defaultCurrencyCode: string };
  version: null | {
    version: number; state: 'draft' | 'validated'; contentDigest: string; themeVersion: string; validatedAt: string | null;
    head: boolean; selected: boolean;
    document: PageDocument | ArticleDocument;
  };
  references: { blockId: string; kind: 'product' | 'media'; id: string; state: 'present' | 'missing' }[];
  assets: { id: string; name: string; preview: string; width: number; height: number }[];
  site: SitePayload;
}

export interface PageDocument { title: string; blocks: ContentBlock[] }
export type ArticleBlock =
  | { id: string; type: 'text'; text: string }
  | { id: string; type: 'media'; mediaId: string }
  | { id: string; type: 'product'; productId: string };
export interface ArticleDocument {
  coverMediaId: string | null;
  translations: Record<string, { slug: string; title: string; summary: string; blocks: ArticleBlock[] }>;
}

/** Navigation and theme settings of the channel at their latest version, resolved by the API for one language. */
export interface SitePayload {
  languageCode: string;
  languages: string[];
  navigation: null | {
    entryId: string; version: number; state: 'draft' | 'validated'; contentDigest: string;
    items: { id: string; label: string | null; targetType: 'page' | 'article' | 'product'; state: 'ok' | 'broken' | 'untranslated'; href: string | null }[];
  };
  theme: null | {
    entryId: string; version: number; state: 'draft' | 'validated'; contentDigest: string; schema: string;
    accent: string; font: string; footer: string | null; logoMediaId: string | null;
  };
  media: SiteMedia[];
}
export interface SiteMedia {
  entryId: string; version: number | null; state: 'present' | 'missing' | 'untranslated';
  alt: string | null; caption: string | null; asset: { preview: string; width: number; height: number } | null;
}

export type ContentBlock =
  | { id: string; type: 'text'; text: string }
  | { id: string; type: 'media'; assetId: string; alt: string }
  | { id: string; type: 'product'; productId: string };

/** Read from the Shop API of the page's channel at each rendering; never stored in content. */
export interface ShopProduct {
  id: string;
  name: string;
  slug: string;
  featuredAsset: { preview: string } | null;
  variants: { id: string; name: string; sku: string; priceWithTax: number; currencyCode: string; stockLevel: string }[];
}

export type RenderBlock =
  | { type: 'text'; id: string; text: string }
  | { type: 'media'; id: string; alt: string; src: string | null; width?: number; height?: number; caption?: string; state?: 'missing' | 'untranslated' }
  | { type: 'links'; id: string; heading: string; items: { label: string; href: string }[] }
  | { type: 'product'; id: string; status: 'available'; product: ShopProduct }
  | { type: 'product'; id: string; status: 'removed' | 'unavailable' };

export interface Notice { tone: 'attention' | 'blocked' | 'info'; code: string; text: string }

/** What the theme draws around the content: one source per element (navigation, settings, media versions). */
export interface Frame {
  links: { id: string; label: string; href: string }[];
  accent: string;
  font: string;
  footer: string | null;
  logo: { src: string; alt: string; width?: number; height?: number } | null;
  /** Rendered versions, listed in the preview footer. */
  sources: { label: string; version: number; state: 'draft' | 'validated'; digest: string }[];
  /** Published site only: address of the language's index and of the other languages. */
  home?: string;
  languages?: { code: string; href: string; current: boolean }[];
}

export interface ArticleHeader { summary: string; cover: Extract<RenderBlock, { type: 'media' }> | null }

export type View =
  | { kind: 'page'; payload: PreviewPayload; title: string; blocks: RenderBlock[]; notices: Notice[]; currency: string; language: string; frame: Frame; article: ArticleHeader | null }
  | { kind: 'stale'; payload: PreviewPayload }
  | { kind: 'incompatible'; payload: PreviewPayload }
  | { kind: 'untranslated'; payload: PreviewPayload; available: string[] };

// ---- Published site: an immutable artifact built and verified by the API (S21c). ----

export type ManifestTarget =
  | { type: 'page'; slugs: Record<string, string> }
  | { type: 'article'; slugs: Record<string, string> }
  | { type: 'product'; productId: string };

/** Text of an artifact, as stored by the API. It carries content versions only: never a price, a stock or a product name. */
export interface SiteManifest {
  schema: string;
  channel: { id: string; code: string; market: string; languages: string[]; defaultLanguageCode: string; currencyCode: string };
  themeVersion: string;
  selection: { kind: string; id: string; version: number; contentDigest: string }[];
  settings: null | { entryId: string; version: number; schema: string; document: { accent: string; font: string; logoMediaId: string | null; footer: Record<string, string> } };
  navigation: null | { entryId: string; version: number; items: { id: string; labels: Record<string, string>; target: ManifestTarget }[] };
  media: Record<string, { version: number; assetId: string; translations: Record<string, { alt: string; caption: string }> }>;
  pages: { id: string; languageCode: string; slug: string; version: number; contentDigest: string; schema: string; document: PageDocument }[];
  articles: { id: string; version: number; contentDigest: string; schema: string; document: ArticleDocument }[];
  assetIds: string[];
  productIds: string[];
  /** Inert output of an isolated theme code build; absent when the channel publishes none. */
  themeCode?: { proposalId: string; version: number; sourceDigest: string; bundleDigest: string; bundle: { schema: string; css: string; layout: LayoutNode[] } };
}
export type LayoutNode = string | { slot: 'header' | 'content' | 'footer' } | { tag: string; class: string; children: LayoutNode[] };

/** Where a market's published pointer stands, read from the API at every public request. */
export interface PublishedSite {
  market: string; shopId: string; marketId: string; channelId: string; languages: string[];
  channel: { code: string; token: string; defaultLanguageCode: string; defaultCurrencyCode: string };
  publicationId: string; revision: number; artifactId: string; artifactDigest: string; catalogRevision: string;
}
export interface ArtifactPayload { id: string; digest: string; manifest: string; assets: { id: string; preview: string; width: number; height: number }[] }
export interface ArtifactPreviewPayload { grantId: string; expiresAt: string; published: boolean; site: PublishedSite; artifact: ArtifactPayload }
