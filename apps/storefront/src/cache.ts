import { createHash } from 'node:crypto';

/**
 * Everything that changes a public rendering (S02, section 7). A rendering is only ever served to a request
 * whose every dimension is equal. Experiment fields are `none` and the audience is `public`: S51 does not exist
 * yet, and prices per customer, carts and sessions never go through this cache.
 */
export interface CacheDimensions {
  shopId: string;
  marketId: string;
  channelId: string;
  languageCode: string;
  currencyCode: string;
  publicationId: string;
  artifactId: string;
  pageId: string;
  pageVersion: string;
  experimentId: string;
  experimentVersion: string;
  variantId: string;
  audiencePartition: string;
  catalogRevision: string;
  /** Not in the S02 list: the code that draws the page also changes the rendering. */
  themeId: string;
}

export const dimensionNames = ['shopId', 'marketId', 'channelId', 'languageCode', 'currencyCode', 'publicationId', 'artifactId', 'pageId', 'pageVersion',
  'experimentId', 'experimentVersion', 'variantId', 'audiencePartition', 'catalogRevision', 'themeId'] as const satisfies readonly (keyof CacheDimensions)[];

export type KeyFunction = (dimensions: CacheDimensions) => string;

/** A JSON array in a fixed order: no value can run into its neighbour or be read as another field. */
export const cacheKey: KeyFunction = dimensions => JSON.stringify(dimensionNames.map(name => {
  const value = dimensions[name];
  if (typeof value !== 'string' || !value) throw new Error(`Dimension de cache absente : ${name}.`);
  return value;
}));

export const keyFingerprint = (key: string) => createHash('sha256').update(key).digest('hex').slice(0, 16);

interface Entry { dimensions: CacheDimensions; body: string }

/** In-memory cache of public renderings, least recently used first out. */
export class RenderCache {
  private entries = new Map<string, Entry>();
  private counters = { hits: 0, misses: 0, invalidated: 0 };
  private key: KeyFunction;
  private limit: number;
  constructor(key: KeyFunction = cacheKey, limit = 500) { this.key = key; this.limit = limit; }

  keyOf(dimensions: CacheDimensions) { return this.key(dimensions); }

  get(dimensions: CacheDimensions): string | undefined {
    const key = this.key(dimensions);
    const entry = this.entries.get(key);
    if (!entry) { this.counters.misses++; return undefined; }
    this.entries.delete(key); this.entries.set(key, entry);
    this.counters.hits++;
    return entry.body;
  }

  set(dimensions: CacheDimensions, body: string) {
    const key = this.key(dimensions);
    this.entries.delete(key);
    this.entries.set(key, { dimensions, body });
    while (this.entries.size > this.limit) this.entries.delete(this.entries.keys().next().value!);
  }

  /** Publication or rollback of a market: every rendering it served under another publication is dropped. */
  invalidate(marketId: string, currentPublicationId: string): number {
    let removed = 0;
    for (const [key, entry] of this.entries) {
      if (entry.dimensions.marketId === marketId && entry.dimensions.publicationId !== currentPublicationId) { this.entries.delete(key); removed++; }
    }
    this.counters.invalidated += removed;
    return removed;
  }

  stats() { return { entries: this.entries.size, ...this.counters }; }
}
