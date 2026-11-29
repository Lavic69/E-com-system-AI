export interface PreviewPayload {
  state: 'ready' | 'stale';
  grantId: string;
  expiresAt: string;
  issuedRevision: number;
  page: { id: string; slug: string; languageCode: string; title: string; revision: number; headVersion: number; selectedVersion: number | null };
  lease: { state: 'none' | 'active' | 'expired'; expiresAt: string | null };
  channel: { code: string; token: string; defaultLanguageCode: string; defaultCurrencyCode: string };
  version: null | {
    version: number; state: 'draft' | 'validated'; contentDigest: string; themeVersion: string; validatedAt: string | null;
    head: boolean; selected: boolean;
    document: { title: string; blocks: ContentBlock[] };
  };
  references: { blockId: string; kind: 'product' | 'media'; id: string; state: 'present' | 'missing' }[];
  assets: { id: string; name: string; preview: string; width: number; height: number }[];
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
  | { type: 'media'; id: string; alt: string; src: string | null; width?: number; height?: number }
  | { type: 'product'; id: string; status: 'available'; product: ShopProduct }
  | { type: 'product'; id: string; status: 'removed' | 'unavailable' };

export interface Notice { tone: 'attention' | 'blocked' | 'info'; code: string; text: string }

export type View =
  | { kind: 'page'; payload: PreviewPayload; blocks: RenderBlock[]; notices: Notice[]; currency: string; language: string }
  | { kind: 'stale'; payload: PreviewPayload }
  | { kind: 'incompatible'; payload: PreviewPayload };
