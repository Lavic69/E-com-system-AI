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
}

export interface ArticleHeader { summary: string; cover: Extract<RenderBlock, { type: 'media' }> | null }

export type View =
  | { kind: 'page'; payload: PreviewPayload; title: string; blocks: RenderBlock[]; notices: Notice[]; currency: string; language: string; frame: Frame; article: ArticleHeader | null }
  | { kind: 'stale'; payload: PreviewPayload }
  | { kind: 'incompatible'; payload: PreviewPayload }
  | { kind: 'untranslated'; payload: PreviewPayload; available: string[] };
