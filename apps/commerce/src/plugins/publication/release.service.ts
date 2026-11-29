import { Inject, Injectable } from '@nestjs/common';
import { Asset, Channel, ID, PermissionDefinition, Product, RequestContext, TransactionalConnection } from '@vendure/core';
import { GraphQLError } from 'graphql';
import { In, IsNull } from 'typeorm';
import { ContentPage, ContentRevision } from '../content/content.entity';
import { ContentPlugin } from '../content/content.plugin';
import { fail } from '../content/document';
import { readContent } from '../content/permissions';
import { marketFor } from '../operations/authority';
import { Event, validate } from '../operations/contracts';
import { appendEvent } from '../operations/journal';
import { OperationsPlugin } from '../operations/operations.plugin';
import {
  artifactSchema, BuildIssue, compareManifests, marketKey, routeCount, Selected, selectionDigest, sha256, SiteManifest,
} from './artifact';
import { PUBLICATION_OPTIONS, PublicationOptions, PublicationService } from './publication.service';
import { SiteArtifact, SitePublication, SitePublicationLeaseEvent, SitePublicationPointer } from './release.entity';
import { ArticleDocument, frameHandles, MediaDocument, NavigationDocument, ThemeDocument } from './site-document';
import { SiteEntry, SiteEntryVersion } from './site.entity';
import { bundleSchema } from './theme-code/bundle';
import { ThemeCodeRef, ThemeCodeService } from './theme-code/theme-code.service';

export const publishSite = new PermissionDefinition({ name: 'PublishSite', description: 'Construire un artefact, publier la boutique et revenir à une publication précédente.' });

export interface ReleaseTarget { expectedRevision: number; fencingToken: number }
interface Market { shopId: string; marketId: string; key: string; languageCode: string; currencyCode: 'EUR' | 'USD' }
interface StorefrontTheme { id: string; contentSchemas: string[]; settingsSchemas: string[]; accents: string[]; fonts: string[]; codeSchemas?: string[] }
interface Plan { manifest: Omit<SiteManifest, 'themeVersion'>; selection: Selected[]; issues: BuildIssue[] }

const leaseMilliseconds = 5 * 60 * 1000;
const idPattern = /^[1-9][0-9]{0,9}$/;
const numeric = (a: string, b: string) => Number(a) - Number(b);
const kindOrder: Selected['kind'][] = ['page', 'article', 'navigation', 'theme', 'media', 'theme-code'];
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string');

function refuse(code: string, message: string, issues: BuildIssue[]): never {
  throw new GraphQLError(message, { extensions: { code, issues } });
}

/**
 * Local publication of a channel's site: an immutable artifact is built and verified first, then the published
 * pointer is switched to it by revision comparison, in one transaction with its proof and its durable event.
 * A rollback switches the pointer back to an earlier artifact; it writes no content and no commercial data.
 */
@Injectable()
export class ReleaseService {
  constructor(
    private connection: TransactionalConnection,
    private previews: PublicationService,
    private themeCode: ThemeCodeService,
    @Inject(PUBLICATION_OPTIONS) private options: PublicationOptions,
  ) {}

  private authorize(ctx: RequestContext, permission: PermissionDefinition) {
    if (!ctx.activeUserId || !ctx.userHasPermissions([permission.Permission])) {
      fail('FORBIDDEN', permission === publishSite ? 'Votre rôle ne permet pas de publier la boutique de ce canal.' : 'Accès au contenu refusé pour ce canal.');
    }
  }

  /** Market of a channel as S12 names it; only EUR and USD markets have a contract scope. */
  private market(channel: Channel): Market | null {
    const operations = OperationsPlugin.options;
    const market = operations && marketFor(operations, channel);
    const currencyCode = String(channel.defaultCurrencyCode);
    const key = marketKey(channel.code);
    if (!market || !key || (currencyCode !== 'EUR' && currencyCode !== 'USD') || !market.currencies.includes(currencyCode)) return null;
    return { shopId: operations.shopId, marketId: market.marketId, key, currencyCode, languageCode: String(channel.defaultLanguageCode).replaceAll('_', '-') };
  }
  private async requireMarket(ctx: RequestContext): Promise<Market> {
    const market = this.market(ctx.channel);
    if (!market) fail('PUBLICATION_UNAVAILABLE', 'Ce canal n’est pas un marché publiable (devise EUR ou USD et registre des opérations requis).');
    const channels = await this.connection.getRepository(ctx, Channel).find();
    if (channels.some(channel => String(channel.id) !== String(ctx.channelId) && marketKey(channel.code) === market.key)) {
      fail('PUBLICATION_UNAVAILABLE', `Un autre canal porte déjà l’adresse de marché « ${market.key} ».`);
    }
    return market;
  }

  private async now(ctx: RequestContext): Promise<Date> {
    const [row] = await this.connection.getRepository(ctx, SitePublicationPointer).query('SELECT clock_timestamp() AS now');
    return new Date(row.now);
  }

  /** The pointer row is created on first use; its row lock serialises every publication action of the channel. */
  private async pointer(tx: RequestContext): Promise<SitePublicationPointer> {
    const repository = this.connection.getRepository(tx, SitePublicationPointer);
    await repository.query('INSERT INTO site_publication_pointer("channelId") VALUES ($1) ON CONFLICT ("channelId") DO NOTHING', [tx.channelId]);
    return repository.createQueryBuilder('pointer').where('pointer.channelId = :channelId', { channelId: tx.channelId }).setLock('pessimistic_write').getOneOrFail();
  }
  private checkRevision(pointer: SitePublicationPointer, revision: number) {
    if (pointer.revision !== revision) fail('TARGET_VERSION_CHANGED', 'La publication de ce canal a changé. Rechargez son état avant de reprendre.');
  }
  private checkLease(ctx: RequestContext, pointer: SitePublicationPointer, token: number, now: Date) {
    if (!pointer.leaseHolder || pointer.leaseHolder !== String(ctx.activeUserId) || pointer.fencingToken !== token ||
      !pointer.expiresAt || pointer.expiresAt <= now) fail('EDIT_LEASE_LOST', 'Réservation de publication expirée ou remplacée. Réservez à nouveau la publication.');
  }
  private async logLease(tx: RequestContext, pointer: SitePublicationPointer, kind: string) {
    await this.connection.getRepository(tx, SitePublicationLeaseEvent).insert(new SitePublicationLeaseEvent({
      channelId: tx.channelId, kind, fencingToken: pointer.fencingToken, actorId: String(tx.activeUserId),
    }));
  }

  async acquire(ctx: RequestContext, expectedRevision: number) {
    this.authorize(ctx, publishSite);
    await this.connection.withTransaction(ctx, async tx => {
      const pointer = await this.pointer(tx);
      this.checkRevision(pointer, expectedRevision);
      const now = await this.now(tx);
      if (pointer.leaseHolder && pointer.expiresAt && pointer.expiresAt > now) fail('EDIT_RESERVED', 'La publication de ce canal est déjà réservée par un autre membre.');
      pointer.fencingToken++;
      pointer.leaseHolder = String(tx.activeUserId);
      pointer.acquiredAt = now;
      pointer.expiresAt = new Date(now.getTime() + leaseMilliseconds);
      await this.connection.getRepository(tx, SitePublicationPointer).save(pointer);
      await this.logLease(tx, pointer, 'acquired');
    });
    return this.state(ctx);
  }

  async renew(ctx: RequestContext, fencingToken: number) {
    this.authorize(ctx, publishSite);
    await this.connection.withTransaction(ctx, async tx => {
      const pointer = await this.pointer(tx);
      const now = await this.now(tx);
      this.checkLease(tx, pointer, fencingToken, now);
      pointer.fencingToken++;
      pointer.expiresAt = new Date(now.getTime() + leaseMilliseconds);
      await this.connection.getRepository(tx, SitePublicationPointer).save(pointer);
      await this.logLease(tx, pointer, 'renewed');
    });
    return this.state(ctx);
  }

  async release(ctx: RequestContext, fencingToken: number) {
    this.authorize(ctx, publishSite);
    await this.connection.withTransaction(ctx, async tx => {
      const pointer = await this.pointer(tx);
      this.checkLease(tx, pointer, fencingToken, await this.now(tx));
      pointer.leaseHolder = null;
      pointer.expiresAt = null;
      await this.connection.getRepository(tx, SitePublicationPointer).save(pointer);
      await this.logLease(tx, pointer, 'released');
    });
    return this.state(ctx);
  }

  /**
   * The content the channel would publish now: selected S11 page versions, and the latest validated version of
   * the navigation, the theme settings, the articles and the media they use. With `lock`, pages and entries are
   * share-locked until the end of the transaction, so that a concurrent selection or save waits for the switch.
   * Theme code: the build approved for the channel, unless `candidate` names another one for a private preview.
   */
  private async collect(ctx: RequestContext, market: Market, lock: boolean, candidate?: ThemeCodeRef): Promise<Plan> {
    const channelId = ctx.channelId;
    const languages = ctx.channel.availableLanguageCodes.map(String);
    const pageRepository = this.connection.getRepository(ctx, ContentPage);
    if (lock) {
      await pageRepository.query('SELECT id FROM content_page WHERE "channelId" = $1 ORDER BY id FOR SHARE', [channelId]);
      await pageRepository.query('SELECT id FROM site_entry WHERE "channelId" = $1 ORDER BY id FOR SHARE', [channelId]);
    }
    const issues: BuildIssue[] = [];
    const block = (code: string, path: string, message: string) => { issues.push({ code, path, message }); };
    const pages = (await pageRepository.find({ where: { channelId }, order: { id: 'ASC' } }))
      .filter(page => page.selectedVersion !== null && languages.includes(page.languageCode));
    const revisions = pages.length ? await this.connection.getRepository(ctx, ContentRevision)
      .find({ where: pages.map(page => ({ pageId: page.id, version: page.selectedVersion! })) }) : [];
    const entries = await this.connection.getRepository(ctx, SiteEntry).find({ where: { channelId }, order: { id: 'ASC' } });
    const validated = entries.length ? await this.connection.getRepository(ctx, SiteEntryVersion)
      .find({ where: { entryId: In(entries.map(entry => entry.id)), state: 'validated' }, order: { version: 'DESC' } }) : [];
    const latest = new Map<string, SiteEntryVersion>();
    for (const version of validated) if (!latest.has(String(version.entryId))) latest.set(String(version.entryId), version);
    const published = (kind: SiteEntry['kind']) => entries.filter(entry => entry.kind === kind && latest.has(String(entry.id)))
      .map(entry => ({ entry, version: latest.get(String(entry.id))! }));

    const selection: Selected[] = [];
    const productIds = new Set<string>();
    const assetIds = new Set<string>();
    const media: SiteManifest['media'] = {};
    const products = new Map<string, boolean>();
    const checkProduct = async (id: string, path: string, what: string) => {
      if (!products.has(id)) products.set(id, !!(await this.connection.findOneInChannel(ctx, Product, id, channelId, { where: { deletedAt: IsNull() } })));
      if (products.get(id)) productIds.add(id);
      else block('REFERENCE_MISSING', path, `${what} : le produit #${id} est absent de ce canal ou supprimé.`);
    };
    const image = async (id: string) => {
      const asset = await this.connection.findOneInChannel(ctx, Asset, id, channelId);
      return !!asset && asset.usage === 'LIBRARY' && asset.mimeType.startsWith('image/');
    };
    const mediaEntries = new Map(published('media').map(item => [String(item.entry.id), item]));
    const useMedia = async (id: string | null, path: string, what: string) => {
      if (!id || media[id]) return;
      const found = mediaEntries.get(id);
      if (!found) { block('MEDIA_MISSING', path, `${what} : le média #${id} n’a pas de version validée dans ce canal.`); return; }
      const document = found.version.document as MediaDocument;
      if (!(await image(document.assetId))) { block('MEDIA_MISSING', path, `${what} : l’image du média #${id} n’est plus dans la bibliothèque de ce canal.`); return; }
      media[id] = { version: found.version.version, assetId: document.assetId, translations: document.translations };
      assetIds.add(document.assetId);
      selection.push({ kind: 'media', id, version: found.version.version, contentDigest: found.version.contentDigest });
    };

    const manifestPages: SiteManifest['pages'] = [];
    for (const page of pages) {
      const id = String(page.id);
      const revision = revisions.find(item => String(item.pageId) === id && item.version === page.selectedVersion);
      if (!revision || revision.state !== 'validated') { block('SELECTION_INVALID', `page:${id}`, `Page « ${page.title} » : la version sélectionnée n’est pas une version validée.`); continue; }
      for (const item of revision.document.blocks) {
        if (item.type === 'product') await checkProduct(item.productId, `page:${id}.${item.id}`, `Page « ${page.title} »`);
        if (item.type === 'media') {
          if (await image(item.assetId)) assetIds.add(item.assetId);
          else block('MEDIA_MISSING', `page:${id}.${item.id}`, `Page « ${page.title} » : l’image #${item.assetId} n’est plus dans la bibliothèque de ce canal.`);
        }
      }
      selection.push({ kind: 'page', id, version: revision.version, contentDigest: revision.contentDigest });
      manifestPages.push({ id, languageCode: page.languageCode, slug: page.slug, version: revision.version, contentDigest: revision.contentDigest,
        schema: revision.themeVersion, document: revision.document });
    }

    const manifestArticles: SiteManifest['articles'] = [];
    const addresses = new Set<string>();
    for (const { entry, version } of published('article')) {
      const id = String(entry.id);
      const document = version.document as ArticleDocument;
      await useMedia(document.coverMediaId, `article:${id}.coverMediaId`, `Article « ${entry.title} »`);
      for (const [language, translation] of Object.entries(document.translations)) {
        if (addresses.has(`${language}/${translation.slug}`)) block('SLUG_TAKEN', `article:${id}.${language}`, `Deux articles validés portent l’adresse /${language}/blog/${translation.slug}.`);
        addresses.add(`${language}/${translation.slug}`);
        for (const item of translation.blocks) {
          if (item.type === 'product') await checkProduct(item.productId, `article:${id}.${language}.${item.id}`, `Article « ${entry.title} »`);
          if (item.type === 'media') await useMedia(item.mediaId, `article:${id}.${language}.${item.id}`, `Article « ${entry.title} »`);
        }
      }
      selection.push({ kind: 'article', id, version: version.version, contentDigest: version.contentDigest });
      manifestArticles.push({ id, version: version.version, contentDigest: version.contentDigest, schema: version.schema, document });
    }

    const theme = published('theme').find(item => item.entry.handle === frameHandles.theme);
    let settings: SiteManifest['settings'] = null;
    if (theme) {
      const document = theme.version.document as ThemeDocument;
      await useMedia(document.logoMediaId, 'theme.logoMediaId', 'Réglages du thème');
      selection.push({ kind: 'theme', id: String(theme.entry.id), version: theme.version.version, contentDigest: theme.version.contentDigest });
      settings = { entryId: String(theme.entry.id), version: theme.version.version, schema: theme.version.schema, document };
    }

    const navigation = published('navigation').find(item => item.entry.handle === frameHandles.navigation);
    let links: SiteManifest['navigation'] = null;
    if (navigation) {
      const items: NonNullable<SiteManifest['navigation']>['items'] = [];
      for (const [index, item] of (navigation.version.document as NavigationDocument).items.entries()) {
        const path = `navigation.items[${index}]`;
        const what = `Navigation, lien « ${Object.values(item.labels)[0] ?? item.id} »`;
        const target = item.target;
        if (target.type === 'product') { await checkProduct(target.productId, path, what); items.push({ id: item.id, labels: item.labels, target }); continue; }
        const slugs: Record<string, string> = {};
        if (target.type === 'page') for (const [language, pageId] of Object.entries(target.pages)) {
          const page = manifestPages.find(entry => entry.id === pageId && entry.languageCode === language);
          if (page) slugs[language] = page.slug;
          else block('LINK_BROKEN', `${path}.${language}`, `${what} : la page #${pageId} n’a pas de version sélectionnée en ${language.toUpperCase()}.`);
        } else {
          const article = manifestArticles.find(entry => entry.id === target.entryId);
          if (!article) block('LINK_BROKEN', path, `${what} : l’article #${target.entryId} n’a pas de version validée.`);
          else for (const [language, translation] of Object.entries(article.document.translations)) slugs[language] = translation.slug;
        }
        items.push({ id: item.id, labels: item.labels, target: { type: target.type, slugs } });
      }
      selection.push({ kind: 'navigation', id: String(navigation.entry.id), version: navigation.version.version, contentDigest: navigation.version.contentDigest });
      links = { entryId: String(navigation.entry.id), version: navigation.version.version, items };
    }
    const code = candidate ?? await this.themeCode.active(ctx, lock);
    if (code) selection.push({ kind: 'theme-code', id: code.proposalId, version: code.version, contentDigest: code.bundleDigest });
    if (!manifestPages.length && !manifestArticles.length) block('EMPTY_SELECTION', 'selection', 'Aucune page sélectionnée ni article validé : rien à publier.');
    selection.sort((a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) || numeric(a.id, b.id));
    return {
      selection, issues,
      manifest: {
        schema: artifactSchema,
        channel: { id: String(channelId), code: ctx.channel.code, market: market.key, languages, defaultLanguageCode: String(ctx.channel.defaultLanguageCode), currencyCode: market.currencyCode },
        selection, settings, navigation: links, media, pages: manifestPages, articles: manifestArticles,
        assetIds: [...assetIds].sort(numeric), productIds: [...productIds].sort(numeric),
        ...(code ? { themeCode: { proposalId: code.proposalId, version: code.version, sourceDigest: code.sourceDigest, bundleDigest: code.bundleDigest, bundle: code.bundle } } : {}),
      },
    };
  }

  /** Theme identity and capabilities of the storefront this server publishes to. */
  private async storefrontTheme(): Promise<StorefrontTheme | null> {
    try {
      const response = await fetch(new URL('/health', this.options.storefrontUrl), { signal: AbortSignal.timeout(5000) });
      const theme = response.ok ? ((await response.json()) as { theme?: Record<string, unknown> }).theme : undefined;
      if (!theme || typeof theme.id !== 'string' || !theme.id || theme.id.length > 160 || !strings(theme.contentSchemas) ||
        !strings(theme.settingsSchemas) || !strings(theme.accents) || !strings(theme.fonts)) return null;
      return theme as unknown as StorefrontTheme;
    } catch { return null; }
  }
  private themeIssues(plan: Plan, theme: StorefrontTheme | null): BuildIssue[] {
    if (!theme) return [{ code: 'THEME_UNREACHABLE', path: 'theme', message: 'Le storefront ne répond pas : la version du thème ne peut pas être vérifiée.' }];
    const issues: BuildIssue[] = [];
    const unknown = (path: string, what: string, schema: string) => issues.push({ code: 'THEME_INCOMPATIBLE', path, message: `${what} : le thème ${theme.id} ne sait pas rendre le schéma « ${schema} ».` });
    for (const page of plan.manifest.pages) if (!theme.contentSchemas.includes(page.schema)) unknown(`page:${page.id}`, `Page « ${page.document.title} »`, page.schema);
    for (const article of plan.manifest.articles) if (!theme.contentSchemas.includes(article.schema)) unknown(`article:${article.id}`, `Article #${article.id}`, article.schema);
    const settings = plan.manifest.settings;
    if (settings && (!theme.settingsSchemas.includes(settings.schema) || !theme.accents.includes(settings.document.accent) || !theme.fonts.includes(settings.document.font))) {
      unknown('theme', 'Réglages du thème', settings.schema);
    }
    if (plan.manifest.themeCode && !theme.codeSchemas?.includes(bundleSchema)) unknown('theme-code', 'Code du thème', bundleSchema);
    return issues;
  }

  /** Builds and stores the artifact of the current selection. The published pointer is not touched. */
  async build(ctx: RequestContext, input: ReleaseTarget) {
    this.authorize(ctx, publishSite);
    const market = await this.requireMarket(ctx);
    const theme = await this.storefrontTheme();
    return this.connection.withTransaction(ctx, async tx => {
      const pointer = await this.pointer(tx);
      this.checkRevision(pointer, input.expectedRevision);
      this.checkLease(tx, pointer, input.fencingToken, await this.now(tx));
      const artifact = await this.store(tx, await this.collect(tx, market, true), theme);
      return this.artifactSummary(artifact, pointer.publicationId ? await this.publication(tx, pointer.publicationId) : null, artifact.selectionDigest, new Set());
    });
  }

  /** Verifies a plan against the storefront theme and stores its artifact. Same selection and same theme: same text, same digest, same artifact. */
  private async store(tx: RequestContext, plan: Plan, theme: StorefrontTheme | null): Promise<SiteArtifact> {
    const issues = [...plan.issues, ...this.themeIssues(plan, theme)];
    if (issues.length || !theme) refuse('PUBLICATION_BUILD_FAILED', `Construction refusée : ${issues.length} point(s) à corriger. Rien n’a été publié.`, issues);
    const manifest: SiteManifest = { ...plan.manifest, themeVersion: theme.id };
    const text = JSON.stringify(manifest);
    const digest = sha256(text);
    const repository = this.connection.getRepository(tx, SiteArtifact);
    const existing = await repository.findOne({ where: { channelId: tx.channelId, digest } });
    return existing ?? repository.save(new SiteArtifact({
      channelId: tx.channelId, digest, selectionDigest: selectionDigest(plan.selection), themeVersion: theme.id, manifest: text,
      routeCount: routeCount(manifest), builtBy: String(tx.activeUserId),
      verificationRefs: [`build-check:${digest.slice(0, 23)}`, `selection:${selectionDigest(plan.selection).slice(0, 23)}`, `theme:${theme.id}`,
        ...(manifest.themeCode ? [`theme-code:${manifest.themeCode.bundleDigest.slice(0, 23)}`] : [])],
    }));
  }

  /**
   * Artifact of the current selection with a theme code build that may not be approved, for a private preview.
   * It touches neither the pointer nor the lease. It cannot be published while the channel's approved code is another
   * one: `publish` compares the selection, theme code included. Once that build is approved, the same content gives
   * the same digest, hence this very artifact.
   */
  async buildCandidate(ctx: RequestContext, candidate: ThemeCodeRef): Promise<SiteArtifact> {
    this.authorize(ctx, readContent);
    const market = await this.requireMarket(ctx);
    const theme = await this.storefrontTheme();
    return this.connection.withTransaction(ctx, async tx => this.store(tx, await this.collect(tx, market, false, candidate), theme));
  }

  private async artifact(ctx: RequestContext, id: ID): Promise<SiteArtifact> {
    const artifact = idPattern.test(String(id)) ? await this.connection.getRepository(ctx, SiteArtifact).findOne({ where: { id, channelId: ctx.channelId } }) : null;
    if (!artifact) fail('PUBLICATION_ARTIFACT_NOT_FOUND', 'Artefact introuvable dans ce canal.');
    return artifact;
  }
  private async publication(ctx: RequestContext, id: ID): Promise<SitePublication> {
    const publication = idPattern.test(String(id)) ? await this.connection.getRepository(ctx, SitePublication).findOne({ where: { id, channelId: ctx.channelId }, relations: ['artifact'] }) : null;
    if (!publication) fail('PUBLICATION_NOT_FOUND', 'Publication introuvable dans ce canal.');
    return publication;
  }
  /** The stored text must still be the one that was built and verified. */
  private manifest(artifact: SiteArtifact): SiteManifest {
    if (sha256(artifact.manifest) !== artifact.digest) fail('PUBLICATION_ARTIFACT_CORRUPT', 'L’artefact ne correspond plus à son empreinte. Rien n’a été publié.');
    return JSON.parse(artifact.manifest) as SiteManifest;
  }

  /**
   * S51 protection point: every page whose published version would change is checked against the experiment
   * registry (`ContentProtection`), under a row lock, before the pointer moves. No experiment registry exists yet:
   * the production implementation accepts everything, and the recipe installs a fixture identified as a simulation.
   */
  private async assertUnprotected(tx: RequestContext, next: SiteManifest, previous: SiteManifest | null): Promise<string[]> {
    const before = new Map((previous?.pages ?? []).map(page => [page.id, page.version]));
    const after = new Map(next.pages.map(page => [page.id, page.version]));
    const ids = [...new Set([...before.keys(), ...after.keys()])].filter(id => before.get(id) !== after.get(id)).sort(numeric);
    if (!ids.length) return ids;
    const pages = await this.connection.getRepository(tx, ContentPage).createQueryBuilder('page')
      .where('page.id IN (:...ids) AND page.channelId = :channelId', { ids, channelId: tx.channelId }).orderBy('page.id').setLock('pessimistic_read').getMany();
    for (const page of pages) await ContentPlugin.protection.assertEditable(tx, page);
    return ids;
  }

  private async catalogRevision(ctx: RequestContext, channelId: ID): Promise<string> {
    const [row] = await this.connection.getRepository(ctx, Channel).query(`SELECT md5(concat_ws('|',
      (SELECT concat(count(*), ':', max(p."updatedAt")) FROM product p JOIN product_channels_channel pc ON pc."productId" = p.id WHERE pc."channelId" = $1),
      (SELECT concat(count(*), ':', max(t."updatedAt")) FROM product_translation t JOIN product_channels_channel pc ON pc."productId" = t."baseId" WHERE pc."channelId" = $1),
      (SELECT concat(count(*), ':', max(v."updatedAt")) FROM product_variant v JOIN product_variant_channels_channel vc ON vc."productVariantId" = v.id WHERE vc."channelId" = $1),
      (SELECT concat(count(*), ':', max(t."updatedAt")) FROM product_variant_translation t JOIN product_variant_channels_channel vc ON vc."productVariantId" = t."baseId" WHERE vc."channelId" = $1),
      (SELECT concat(count(*), ':', max(pr."updatedAt"), ':', sum(pr.price)) FROM product_variant_price pr WHERE pr."channelId" = $1),
      (SELECT concat(count(*), ':', max(s."updatedAt"), ':', sum(s."stockOnHand"), ':', sum(s."stockAllocated")) FROM stock_level s
        JOIN product_variant_channels_channel vc ON vc."productVariantId" = s."productVariantId" WHERE vc."channelId" = $1),
      (SELECT concat(count(*), ':', max("updatedAt")) FROM tax_rate),
      (SELECT "updatedAt" FROM channel WHERE id = $1))) AS revision`, [channelId]);
    return `catalog-${row.revision}`;
  }

  /** Moves the pointer inside the caller's transaction: publication row, pointer, S12 durable event. */
  private async switch(tx: RequestContext, market: Market, pointer: SitePublicationPointer, artifact: SiteArtifact, kind: 'publish' | 'rollback',
    restores: SitePublication | null, evidence: Record<string, unknown>) {
    const now = await this.now(tx);
    const channelId = String(tx.channelId);
    const revision = pointer.revision + 1;
    const publicId = `pub-${channelId}-${revision}`;
    const previous = pointer.publicationId ? await this.publication(tx, pointer.publicationId) : null;
    const scope = { shopId: market.shopId, marketId: market.marketId, channelId, languageCode: market.languageCode, currencyCode: market.currencyCode };
    const publishedAt = now.toISOString();
    const document = validate<Record<string, unknown>>('Publication', {
      id: publicId, scope, revision, previousPublicationId: previous ? `pub-${channelId}-${previous.revision}` : null,
      // The contract names one page; a site publication covers the whole selection of the channel (amendment proposed to the integrator).
      page: { shopId: market.shopId, kind: 'SiteSelection', id: `channel-${channelId}`, version: artifact.selectionDigest },
      themeVersion: artifact.themeVersion,
      artifact: { id: `artifact-${artifact.id}`, digest: artifact.digest, verificationRefs: artifact.verificationRefs },
      state: 'published', publishedAt,
      cache: { scope, publicationId: publicId, artifactId: `artifact-${artifact.id}`, pageId: 'index', pageVersion: artifact.selectionDigest,
        experimentId: 'none', experimentVersion: 'none', variantId: 'none', audiencePartition: 'public', catalogRevision: await this.catalogRevision(tx, tx.channelId) },
    });
    const repository = this.connection.getRepository(tx, SitePublication);
    const publication = await repository.save(new SitePublication({
      channelId: tx.channelId, revision, kind, artifactId: artifact.id, previousPublicationId: previous ? Number(previous.id) : null,
      restoresPublicationId: restores ? Number(restores.id) : null, actorId: String(tx.activeUserId), publishedAt: now, document,
      evidence: { ...evidence, artifactDigest: artifact.digest, digestVerified: true, pointerRevision: { from: pointer.revision, to: revision }, fencingToken: pointer.fencingToken, verifiedAt: publishedAt },
    }));
    pointer.revision = revision;
    pointer.publicationId = publication.id;
    await this.connection.getRepository(tx, SitePublicationPointer).save(pointer);
    const event: Event = {
      eventId: `publication-switch:${channelId}:${revision}`, schemaVersion: 1, type: kind === 'publish' ? 'site.published' : 'site.rolled_back', payloadVersion: 1, scope,
      source: { kind: 'server', module: 'publication', accountId: null, sourceEventId: publicId }, deduplicationKey: publicId,
      occurredAt: publishedAt, receivedAt: publishedAt, recordedAt: publishedAt,
      aggregate: { shopId: market.shopId, kind: 'site-publication', id: `channel-${channelId}` }, sequence: revision, correlationId: publicId, causationId: null,
      payload: { publicationId: publicId, kind, artifactId: `artifact-${artifact.id}`, artifactDigest: artifact.digest,
        previousPublicationId: previous ? `pub-${channelId}-${previous.revision}` : null,
        restoresPublicationId: restores ? `pub-${channelId}-${restores.revision}` : null, actorId: String(tx.activeUserId) },
    };
    await appendEvent(repository.manager, event);
    await this.options.onReleaseStep?.('before-commit');
  }

  /** Switches the pointer to a built artifact, if the pointer, the lease and the selection are still the ones it was built for. */
  async publish(ctx: RequestContext, input: ReleaseTarget & { artifactId: ID }) {
    this.authorize(ctx, publishSite);
    const market = await this.requireMarket(ctx);
    await this.connection.withTransaction(ctx, async tx => {
      const pointer = await this.pointer(tx);
      this.checkRevision(pointer, input.expectedRevision);
      this.checkLease(tx, pointer, input.fencingToken, await this.now(tx));
      const artifact = await this.artifact(tx, input.artifactId);
      const manifest = this.manifest(artifact);
      const plan = await this.collect(tx, market, true);
      if (selectionDigest(plan.selection) !== artifact.selectionDigest) {
        fail('TARGET_VERSION_CHANGED', 'Le contenu sélectionné a changé depuis la construction de cet artefact. Construisez-en un nouveau avant de publier.');
      }
      if (plan.issues.length) refuse('PUBLICATION_BUILD_FAILED', `Publication refusée : ${plan.issues.length} point(s) à corriger depuis la construction. Rien n’a été publié.`, plan.issues);
      const current = pointer.publicationId ? await this.publication(tx, pointer.publicationId) : null;
      if (current && String(current.artifactId) === String(artifact.id)) fail('PUBLICATION_ALREADY_CURRENT', 'Cet artefact est déjà la version publiée.');
      const protectedPages = await this.assertUnprotected(tx, manifest, current ? this.manifest(current.artifact) : null);
      this.checkLease(tx, pointer, input.fencingToken, await this.now(tx));
      await this.switch(tx, market, pointer, artifact, 'publish', null, { selectionDigest: artifact.selectionDigest, selectionVerified: true, protectionChecked: protectedPages });
    });
    await this.options.onReleaseStep?.('after-commit');
    return this.state(ctx);
  }

  /** Points back to the artifact of an earlier publication. Content versions, orders and payments are not written. */
  async rollback(ctx: RequestContext, input: ReleaseTarget & { publicationId: ID }) {
    this.authorize(ctx, publishSite);
    const market = await this.requireMarket(ctx);
    await this.connection.withTransaction(ctx, async tx => {
      const pointer = await this.pointer(tx);
      this.checkRevision(pointer, input.expectedRevision);
      this.checkLease(tx, pointer, input.fencingToken, await this.now(tx));
      const target = await this.publication(tx, input.publicationId);
      const current = pointer.publicationId ? await this.publication(tx, pointer.publicationId) : null;
      if (!current || String(current.artifactId) === String(target.artifactId)) fail('PUBLICATION_ALREADY_CURRENT', 'Cette publication sert déjà l’artefact publié.');
      const manifest = this.manifest(target.artifact);
      const protectedPages = await this.assertUnprotected(tx, manifest, this.manifest(current.artifact));
      this.checkLease(tx, pointer, input.fencingToken, await this.now(tx));
      await this.switch(tx, market, pointer, target.artifact, 'rollback', target, { selectionVerified: false, protectionChecked: protectedPages });
    });
    await this.options.onReleaseStep?.('after-commit');
    return this.state(ctx);
  }

  private artifactSummary(artifact: SiteArtifact, current: SitePublication | null, liveSelection: string, published: Set<string>) {
    return {
      id: artifact.id, publicId: `artifact-${artifact.id}`, digest: artifact.digest, selectionDigest: artifact.selectionDigest, themeVersion: artifact.themeVersion,
      routeCount: artifact.routeCount, createdAt: artifact.createdAt, builtBy: artifact.builtBy, verificationRefs: artifact.verificationRefs,
      published: !!current && String(current.artifactId) === String(artifact.id), everPublished: published.has(String(artifact.id)),
      matchesSelection: artifact.selectionDigest === liveSelection,
    };
  }
  private record(publication: SitePublication, pointer: Pick<SitePublicationPointer, 'publicationId'>) {
    return {
      id: publication.id, publicId: `pub-${publication.channelId}-${publication.revision}`, revision: publication.revision, kind: publication.kind,
      artifactId: publication.artifactId, artifactDigest: publication.artifact.digest, previousPublicationId: publication.previousPublicationId,
      restoresPublicationId: publication.restoresPublicationId, actorId: publication.actorId, publishedAt: publication.publishedAt,
      current: String(pointer.publicationId) === String(publication.id), document: publication.document, evidence: publication.evidence,
    };
  }

  /** Pointer, lease, history, artifacts and what the current selection would publish. Read-only. */
  async state(ctx: RequestContext) {
    this.authorize(ctx, readContent);
    const market = await this.requireMarket(ctx);
    const pointer = await this.connection.getRepository(ctx, SitePublicationPointer).findOne({ where: { channelId: ctx.channelId } })
      ?? { revision: 0, publicationId: null, fencingToken: 0, leaseHolder: null, expiresAt: null };
    const now = await this.now(ctx);
    const publications = await this.connection.getRepository(ctx, SitePublication).find({ where: { channelId: ctx.channelId }, relations: ['artifact'], order: { revision: 'DESC' }, take: 50 });
    const artifacts = await this.connection.getRepository(ctx, SiteArtifact).find({ where: { channelId: ctx.channelId }, order: { id: 'DESC' }, take: 20 });
    const current = publications.find(item => String(item.id) === String(pointer.publicationId)) ?? null;
    const plan = await this.collect(ctx, market, false);
    const live = selectionDigest(plan.selection);
    const published = new Set(publications.map(item => String(item.artifactId)));
    const active = !!pointer.leaseHolder && !!pointer.expiresAt && pointer.expiresAt > now;
    return {
      market: market.key, publicUrl: new URL(`/${market.key}`, this.options.storefrontUrl).toString(), languages: ctx.channel.availableLanguageCodes.map(String),
      revision: pointer.revision,
      lease: { state: !pointer.leaseHolder || !pointer.expiresAt ? 'none' : active ? 'active' : 'expired', holder: pointer.leaseHolder, expiresAt: pointer.expiresAt,
        fencingToken: pointer.fencingToken, heldByMe: active && pointer.leaseHolder === String(ctx.activeUserId) },
      current: current && this.record(current, pointer),
      publications: publications.map(item => this.record(item, pointer)),
      artifacts: artifacts.map(item => this.artifactSummary(item, current, live, published)),
      selectionDigest: live, selectionCount: plan.selection.length, issues: plan.issues,
      pending: !current || current.artifact.selectionDigest !== live,
    };
  }

  /** Version by version, what an artifact changes compared with another one (default: the published one). */
  async compare(ctx: RequestContext, toId: ID, fromId?: ID | null) {
    this.authorize(ctx, readContent);
    const to = await this.artifact(ctx, toId);
    let from: SiteArtifact | null = null;
    if (fromId) from = await this.artifact(ctx, fromId);
    else {
      const pointer = await this.connection.getRepository(ctx, SitePublicationPointer).findOne({ where: { channelId: ctx.channelId } });
      if (pointer?.publicationId) from = (await this.publication(ctx, pointer.publicationId)).artifact;
    }
    return { fromArtifactId: from?.id ?? null, toArtifactId: to.id, ...compareManifests(from && this.manifest(from), this.manifest(to)) };
  }

  /** Private rendering of an artifact, published or not, with the same session binding as a page preview. */
  async issuePreview(ctx: RequestContext, artifactId: ID) {
    this.authorize(ctx, readContent);
    const artifact = await this.artifact(ctx, artifactId);
    return this.previews.sign(ctx, { kind: 'artifact', pageId: String(artifact.id), languageCode: String(ctx.channel.defaultLanguageCode), version: 1, revision: 1 });
  }

  private async site(ctx: RequestContext, channel: Channel, market: Market, publication: { publicId: string; revision: number }, artifact: SiteArtifact) {
    return {
      market: market.key, shopId: market.shopId, marketId: market.marketId, channelId: channel.id, languages: channel.availableLanguageCodes.map(String),
      channel: { code: channel.code, token: channel.token, defaultLanguageCode: channel.defaultLanguageCode, defaultCurrencyCode: channel.defaultCurrencyCode },
      publicationId: publication.publicId, revision: publication.revision, artifactId: `artifact-${artifact.id}`, artifactDigest: artifact.digest,
      catalogRevision: await this.catalogRevision(ctx, channel.id),
    };
  }
  private async served(ctx: RequestContext, channel: Channel, artifact: SiteArtifact) {
    const ids = (JSON.parse(artifact.manifest) as SiteManifest).assetIds;
    return { id: `artifact-${artifact.id}`, digest: artifact.digest, manifest: artifact.manifest,
      assets: ids.length ? await this.connection.findByIdsInChannel(ctx, Asset, ids, channel.id, {}) : [] };
  }
  private async current(ctx: RequestContext, key: string) {
    const channels = (await this.connection.getRepository(ctx, Channel).find()).filter(channel => marketKey(channel.code) === key);
    const market = channels.length === 1 ? this.market(channels[0]) : null;
    if (!market) return null;
    const pointer = await this.connection.getRepository(ctx, SitePublicationPointer).findOne({ where: { channelId: channels[0].id } });
    if (!pointer?.publicationId) return null;
    const publication = await this.connection.getRepository(ctx, SitePublication).findOne({ where: { id: pointer.publicationId }, relations: ['artifact'] });
    return publication && { channel: channels[0], market, publication };
  }

  /** Shop API, public: where a market's published pointer stands now. Null when nothing is published. */
  async publishedSite(ctx: RequestContext, key: string) {
    const found = await this.current(ctx, key);
    return found && this.site(ctx, found.channel, found.market, { publicId: `pub-${found.channel.id}-${found.publication.revision}`, revision: found.publication.revision }, found.publication.artifact);
  }

  /** Shop API, public: only the artifact the pointer designates now. An unpublished or superseded artifact is never served here. */
  async publishedArtifact(ctx: RequestContext, key: string, artifactId: string) {
    const found = await this.current(ctx, key);
    return found && `artifact-${found.publication.artifactId}` === artifactId ? this.served(ctx, found.channel, found.publication.artifact) : null;
  }

  /** Shop API, called by the storefront server for a private artifact preview: grant, binding and nonce re-checked. */
  async previewArtifact(ctx: RequestContext, token: string, code: string, nonce: string) {
    const { grant, issuer, channel } = await this.previews.verified(ctx, token, code, nonce);
    if (grant.kind !== 'artifact') fail('PREVIEW_INVALID', 'Aperçu privé invalide. Ouvrez-le depuis l’administration.');
    this.authorize(issuer, readContent);
    const market = this.market(channel);
    if (!market) fail('PUBLICATION_UNAVAILABLE', 'Ce canal n’est pas un marché publiable.');
    const artifact = await this.artifact(issuer, grant.pageId);
    const pointer = await this.connection.getRepository(issuer, SitePublicationPointer).findOne({ where: { channelId: channel.id } });
    const current = pointer?.publicationId ? await this.publication(issuer, pointer.publicationId) : null;
    return {
      grantId: grant.id, expiresAt: new Date(grant.expiresAt * 1000), published: !!current && String(current.artifactId) === String(artifact.id),
      site: await this.site(issuer, channel, market, { publicId: `preview-${grant.id}`, revision: 0 }, artifact),
      artifact: await this.served(issuer, channel, artifact),
    };
  }
}
