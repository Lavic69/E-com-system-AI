import { Injectable } from '@nestjs/common';
import { Asset, ID, Product, RequestContext, TransactionalConnection } from '@vendure/core';
import { GraphQLError } from 'graphql';
import { In, IsNull } from 'typeorm';
import { ContentPage } from '../content/content.entity';
import { fail } from '../content/document';
import { editContent, readContent } from '../content/permissions';
import { SiteEntry, SiteEntryVersion, SiteLeaseEvent } from './site.entity';
import {
  ArticleDocument, frameHandles, MediaDocument, missingTranslations, NavigationDocument, SiteDocument, SiteIssue, SiteKind,
  siteDigest, siteKinds, siteSchemas, siteTitle, slugPattern, ThemeDocument, validateSiteDocument,
} from './site-document';

export interface SiteWriteTarget { entryId: ID; expectedRevision: number; fencingToken: number }
const leaseMilliseconds = 5 * 60 * 1000;
const idPattern = /^[1-9][0-9]{0,9}$/;

function refuse(code: string, message: string, issues: SiteIssue[]): never {
  throw new GraphQLError(message, { extensions: { code, issues } });
}

export type LinkState = 'ok' | 'broken' | 'untranslated';
export type MediaState = 'present' | 'missing' | 'untranslated';
/** `asset` is returned as a GraphQL Asset so that the asset server turns its preview into an absolute URL. */
export interface ResolvedMedia { entryId: string; version: number | null; state: MediaState; alt: string | null; caption: string | null; asset: Asset | null }

/**
 * Navigation, blog, media and theme settings, versioned like S11 pages (same permissions, same lease rules).
 * Every document references pages, articles, media and products by id: no content is copied between them.
 */
@Injectable()
export class SiteService {
  constructor(private connection: TransactionalConnection) {}

  private authorize(ctx: RequestContext, permission: typeof readContent) {
    if (!ctx.activeUserId || !ctx.userHasPermissions([permission.Permission])) fail('FORBIDDEN', 'Accès au contenu refusé pour ce canal.');
  }
  private kind(value: unknown): SiteKind {
    if (!siteKinds.includes(value as SiteKind)) fail('INVALID_CONTENT', 'Type de contenu inconnu.');
    return value as SiteKind;
  }
  languages(ctx: RequestContext): string[] {
    return ctx.channel.availableLanguageCodes.map(String);
  }

  async list(ctx: RequestContext, kind: unknown, skip = 0, take = 50) {
    this.authorize(ctx, readContent);
    if (skip < 0 || take < 1 || take > 100) fail('INVALID_CONTENT', 'Pagination invalide.');
    const [items, totalItems] = await this.connection.getRepository(ctx, SiteEntry).findAndCount({
      where: { channelId: ctx.channelId, kind: this.kind(kind) }, order: { updatedAt: 'DESC', id: 'DESC' }, skip, take,
    });
    return { items, totalItems };
  }

  private async entry(ctx: RequestContext, id: ID, lock = false) {
    if (!idPattern.test(String(id))) fail('CONTENT_NOT_FOUND', 'Contenu introuvable dans ce canal.');
    const query = this.connection.getRepository(ctx, SiteEntry).createQueryBuilder('entry')
      .where('entry.id = :id AND entry.channelId = :channelId', { id, channelId: ctx.channelId });
    if (lock) query.setLock('pessimistic_write');
    const entry = await query.getOne();
    if (!entry) fail('CONTENT_NOT_FOUND', 'Contenu introuvable dans ce canal.');
    return entry;
  }

  async detail(ctx: RequestContext, id: ID) {
    this.authorize(ctx, readContent);
    const entry = await this.entry(ctx, id);
    const versions = await this.connection.getRepository(ctx, SiteEntryVersion).find({ where: { entryId: entry.id }, order: { version: 'DESC' } });
    // A concurrent save may have inserted a version this snapshot of the entry does not name yet.
    return { ...entry, languages: this.languages(ctx), versions: versions.filter(version => version.version <= entry.headVersion) };
  }

  private async head(ctx: RequestContext, entry: SiteEntry) {
    const version = await this.connection.getRepository(ctx, SiteEntryVersion).findOne({ where: { entryId: entry.id, version: entry.headVersion } });
    if (!version) fail('CONTENT_NOT_FOUND', 'Version introuvable.');
    return version;
  }

  private async entriesOfKind(ctx: RequestContext, kind: SiteKind, ids: string[]) {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map<string, { entry: SiteEntry; head: SiteEntryVersion }>();
    const entries = await this.connection.getRepository(ctx, SiteEntry).find({ where: { id: In(unique), channelId: ctx.channelId, kind } });
    const heads = entries.length ? await this.connection.getRepository(ctx, SiteEntryVersion).createQueryBuilder('v')
      .innerJoin(SiteEntry, 'e', 'e.id = v.entryId AND e.headVersion = v.version')
      .where('v.entryId IN (:...ids)', { ids: entries.map(entry => entry.id) }).getMany() : [];
    return new Map(entries.map(entry => [String(entry.id), { entry, head: heads.find(head => String(head.entryId) === String(entry.id))! }]));
  }

  private async product(ctx: RequestContext, id: string) {
    return this.connection.findOneInChannel(ctx, Product, id, ctx.channelId, { relations: ['translations'], where: { deletedAt: IsNull() } });
  }
  private async asset(ctx: RequestContext, id: string) {
    const asset = await this.connection.findOneInChannel(ctx, Asset, id, ctx.channelId);
    return asset && asset.usage === 'LIBRARY' && asset.mimeType.startsWith('image/') ? asset : null;
  }

  /** Missing translations, broken links, missing media and article address collisions, before anything is saved. */
  async inspect(ctx: RequestContext, kind: SiteKind, document: SiteDocument, selfId?: ID): Promise<SiteIssue[]> {
    const languages = this.languages(ctx);
    const issues = missingTranslations(kind, document, languages);
    const broken = (path: string, message: string, language: string | null = null) => issues.push({ code: 'LINK_BROKEN', path, language, message, blocking: true });
    const mediaMissing = (path: string, message: string) => issues.push({ code: 'MEDIA_MISSING', path, language: null, message, blocking: true });
    const checkMedia = async (path: string, id: string | null) => {
      if (id && !(await this.entriesOfKind(ctx, 'media', [id])).has(id)) mediaMissing(path, `Le média #${id} n’existe pas dans ce canal.`);
    };
    const checkProduct = async (path: string, id: string) => {
      if (!(await this.product(ctx, id))) broken(path, `Le produit #${id} est absent de ce canal ou supprimé.`);
    };
    if (kind === 'navigation') {
      for (const [index, item] of (document as NavigationDocument).items.entries()) {
        const path = `items[${index}].target`;
        const target = item.target;
        if (target.type === 'product') await checkProduct(path, target.productId);
        if (target.type === 'page') for (const [language, pageId] of Object.entries(target.pages)) {
          const page = await this.connection.getRepository(ctx, ContentPage).findOne({ where: { id: pageId, channelId: ctx.channelId } });
          if (!page) broken(`${path}.pages.${language}`, `La page #${pageId} n’existe pas dans ce canal.`, language);
          else if (page.languageCode !== language) broken(`${path}.pages.${language}`, `La page « ${page.title} » est en ${page.languageCode.toUpperCase()}, pas en ${language.toUpperCase()}.`, language);
        }
        if (target.type === 'article') {
          const found = (await this.entriesOfKind(ctx, 'article', [target.entryId])).get(target.entryId);
          if (!found) broken(path, `L’article #${target.entryId} n’existe pas dans ce canal.`);
          else for (const language of Object.keys(item.labels)) {
            if (!(found.head.document as ArticleDocument).translations[language]) issues.push({ code: 'TRANSLATION_MISSING', path, language, blocking: false,
              message: `Lien ${index + 1} : l’article « ${found.entry.title} » n’a pas de version ${language.toUpperCase()}.` });
          }
        }
      }
    }
    if (kind === 'article') {
      const article = document as ArticleDocument;
      await checkMedia('coverMediaId', article.coverMediaId);
      for (const [language, translation] of Object.entries(article.translations)) {
        for (const [index, block] of translation.blocks.entries()) {
          const path = `translations.${language}.blocks[${index}]`;
          if (block.type === 'product') await checkProduct(path, block.productId);
          if (block.type === 'media') await checkMedia(path, block.mediaId);
        }
        const taken = await this.connection.getRepository(ctx, SiteEntry).createQueryBuilder('e')
          .innerJoin(SiteEntryVersion, 'v', 'v.entryId = e.id AND v.version = e.headVersion')
          .where('e.channelId = :channelId AND e.kind = :kind', { channelId: ctx.channelId, kind: 'article' })
          .andWhere(selfId ? 'e.id <> :selfId' : '1=1', { selfId })
          .andWhere('v.document -> \'translations\' -> :language ->> \'slug\' = :slug', { language, slug: translation.slug })
          .getOne();
        if (taken) issues.push({ code: 'SLUG_TAKEN', path: `translations.${language}.slug`, language, blocking: true,
          message: `L’adresse /${translation.slug} est déjà prise en ${language.toUpperCase()} par « ${taken.title} ».` });
      }
    }
    if (kind === 'media' && !(await this.asset(ctx, (document as MediaDocument).assetId))) {
      mediaMissing('assetId', `L’image #${(document as MediaDocument).assetId} n’est pas une image de la bibliothèque de ce canal.`);
    }
    if (kind === 'theme') await checkMedia('logoMediaId', (document as ThemeDocument).logoMediaId);
    return issues;
  }

  async check(ctx: RequestContext, kind: unknown, input: unknown, entryId?: ID) {
    this.authorize(ctx, readContent);
    const parsed = this.kind(kind);
    const issues = await this.inspect(ctx, parsed, validateSiteDocument(parsed, input, this.languages(ctx)), entryId);
    return { issues, blocking: issues.some(issue => issue.blocking) };
  }

  /** Blocking findings refuse the write; missing translations only refuse validation. */
  private async assertWritable(ctx: RequestContext, kind: SiteKind, document: SiteDocument, validate: boolean, selfId?: ID) {
    const issues = await this.inspect(ctx, kind, document, selfId);
    const blocking = issues.filter(issue => issue.blocking);
    if (blocking.length) refuse(blocking[0].code === 'MEDIA_MISSING' ? 'SITE_MEDIA_MISSING' : blocking[0].code === 'SLUG_TAKEN' ? 'SITE_SLUG_TAKEN' : 'SITE_LINK_BROKEN',
      `${blocking.length} lien(s) ou média(s) à corriger avant l’enregistrement.`, blocking);
    const missing = issues.filter(issue => issue.code === 'TRANSLATION_MISSING');
    if (validate && missing.length) refuse('SITE_TRANSLATION_MISSING', `${missing.length} traduction(s) manquante(s) : enregistrez un brouillon ou complétez-les avant de valider.`, missing);
    return issues;
  }

  private async now(ctx: RequestContext): Promise<Date> {
    const [row] = await this.connection.getRepository(ctx, SiteEntry).query('SELECT clock_timestamp() AS now');
    return new Date(row.now);
  }

  private async insertVersion(ctx: RequestContext, entry: SiteEntry, document: SiteDocument, validated: boolean, warnings: SiteIssue[], now: Date) {
    await this.connection.getRepository(ctx, SiteEntryVersion).insert(new SiteEntryVersion({
      entryId: entry.id, version: entry.headVersion, parentVersion: entry.headVersion > 1 ? entry.headVersion - 1 : null,
      state: validated ? 'validated' : 'draft', document, contentDigest: siteDigest(document), schema: siteSchemas[entry.kind],
      validatedAt: validated ? now : null, warnings, authorId: String(ctx.activeUserId),
    }));
  }

  async create(ctx: RequestContext, input: { kind: unknown; handle: string; document: unknown }) {
    this.authorize(ctx, editContent);
    const kind = this.kind(input.kind);
    if (typeof input.handle !== 'string' || !slugPattern.test(input.handle) || input.handle.length > 80) fail('INVALID_CONTENT', 'Identifiant invalide : lettres minuscules, chiffres et tirets.');
    const document = validateSiteDocument(kind, input.document, this.languages(ctx));
    try {
      return await this.connection.withTransaction(ctx, async tx => {
        const warnings = await this.assertWritable(tx, kind, document, false);
        const entry = await this.connection.getRepository(tx, SiteEntry).save(new SiteEntry({
          channelId: tx.channelId, kind, handle: input.handle, title: siteTitle(kind, input.handle, document, String(tx.channel.defaultLanguageCode)),
          revision: 1, headVersion: 1, fencingToken: 0, leaseHolder: null, acquiredAt: null, expiresAt: null,
        }));
        await this.insertVersion(tx, entry, document, false, warnings, await this.now(tx));
        return entry;
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') fail('CONTENT_SLUG_EXISTS', 'Cet identifiant existe déjà pour ce type de contenu.');
      throw error;
    }
  }

  private locked<T>(ctx: RequestContext, id: ID, action: (tx: RequestContext, entry: SiteEntry) => Promise<T>) {
    return this.connection.withTransaction(ctx, async tx => action(tx, await this.entry(tx, id, true)));
  }
  private checkRevision(entry: SiteEntry, revision: number) {
    if (entry.revision !== revision) fail('TARGET_VERSION_CHANGED', 'Ce contenu a changé. Rechargez sa version avant de reprendre.');
  }
  private checkLease(ctx: RequestContext, entry: SiteEntry, token: number, now: Date) {
    if (!entry.leaseHolder || entry.leaseHolder !== String(ctx.activeUserId) || entry.fencingToken !== token ||
      !entry.expiresAt || entry.expiresAt <= now) fail('EDIT_LEASE_LOST', 'Réservation expirée ou remplacée. Réservez à nouveau ce contenu.');
  }
  private async logLease(ctx: RequestContext, entry: SiteEntry, kind: string) {
    await this.connection.getRepository(ctx, SiteLeaseEvent).insert(new SiteLeaseEvent({
      entryId: entry.id, kind, fencingToken: entry.fencingToken, actorId: String(ctx.activeUserId),
    }));
  }

  async acquire(ctx: RequestContext, entryId: ID, expectedRevision: number) {
    this.authorize(ctx, editContent);
    return this.locked(ctx, entryId, async (tx, entry) => {
      this.checkRevision(entry, expectedRevision);
      const now = await this.now(tx);
      if (entry.leaseHolder && entry.expiresAt && entry.expiresAt > now) fail('EDIT_RESERVED', 'Ce contenu est déjà réservé par un éditeur.');
      entry.fencingToken++;
      entry.leaseHolder = String(tx.activeUserId);
      entry.acquiredAt = now;
      entry.expiresAt = new Date(now.getTime() + leaseMilliseconds);
      await this.connection.getRepository(tx, SiteEntry).save(entry);
      await this.logLease(tx, entry, 'acquired');
      return entry;
    });
  }

  async renew(ctx: RequestContext, entryId: ID, fencingToken: number) {
    this.authorize(ctx, editContent);
    return this.locked(ctx, entryId, async (tx, entry) => {
      const now = await this.now(tx);
      this.checkLease(tx, entry, fencingToken, now);
      entry.fencingToken++;
      entry.expiresAt = new Date(now.getTime() + leaseMilliseconds);
      await this.connection.getRepository(tx, SiteEntry).save(entry);
      await this.logLease(tx, entry, 'renewed');
      return entry;
    });
  }

  async release(ctx: RequestContext, entryId: ID, fencingToken: number) {
    this.authorize(ctx, editContent);
    return this.locked(ctx, entryId, async (tx, entry) => {
      this.checkLease(tx, entry, fencingToken, await this.now(tx));
      entry.leaseHolder = null;
      entry.expiresAt = null;
      await this.connection.getRepository(tx, SiteEntry).save(entry);
      await this.logLease(tx, entry, 'released');
      return entry;
    });
  }

  async save(ctx: RequestContext, input: SiteWriteTarget & { document: unknown; validate: boolean }) {
    this.authorize(ctx, editContent);
    return this.locked(ctx, input.entryId, async (tx, entry) => {
      this.checkRevision(entry, input.expectedRevision);
      this.checkLease(tx, entry, input.fencingToken, await this.now(tx));
      const document = validateSiteDocument(entry.kind, input.document, this.languages(tx));
      const warnings = await this.assertWritable(tx, entry.kind, document, input.validate, entry.id);
      const now = await this.now(tx);
      this.checkLease(tx, entry, input.fencingToken, now);
      entry.headVersion++;
      entry.revision++;
      entry.title = siteTitle(entry.kind, entry.handle, document, String(tx.channel.defaultLanguageCode));
      await this.insertVersion(tx, entry, document, input.validate, warnings, now);
      await this.connection.getRepository(tx, SiteEntry).save(entry);
      return entry;
    });
  }

  // ---- Rendering (private preview). The context is the issuer's, recreated in the grant's channel. ----

  async media(ctx: RequestContext, ids: (string | null)[], language: string): Promise<ResolvedMedia[]> {
    const wanted = [...new Set(ids.filter((id): id is string => !!id))];
    const found = await this.entriesOfKind(ctx, 'media', wanted);
    const result: ResolvedMedia[] = [];
    for (const id of wanted) {
      const item = found.get(id);
      const empty = { entryId: id, version: null, alt: null, caption: null, asset: null };
      if (!item) { result.push({ ...empty, state: 'missing' }); continue; }
      const document = item.head.document as MediaDocument;
      const asset = await this.asset(ctx, document.assetId);
      const text = document.translations[language];
      const base = { ...empty, version: item.head.version };
      if (!asset) result.push({ ...base, state: 'missing' });
      else if (!text) result.push({ ...base, state: 'untranslated', asset });
      else result.push({ ...base, state: 'present', alt: text.alt, caption: text.caption, asset });
    }
    return result;
  }

  private async frameEntry(ctx: RequestContext, kind: 'navigation' | 'theme') {
    const entry = await this.connection.getRepository(ctx, SiteEntry).findOne({ where: { channelId: ctx.channelId, kind, handle: frameHandles[kind] } });
    return entry ? { entry, head: await this.head(ctx, entry) } : null;
  }

  private async link(ctx: RequestContext, item: NavigationDocument['items'][number], language: string) {
    const target = item.target;
    const label = item.labels[language] ?? null;
    const result = (state: LinkState, href: string | null = null) => ({ id: item.id, label, targetType: target.type, state: label ? state : 'untranslated', href: label && state === 'ok' ? href : null });
    if (target.type === 'page') {
      const pageId = target.pages[language];
      if (!pageId) return result('untranslated');
      const page = await this.connection.getRepository(ctx, ContentPage).findOne({ where: { id: pageId, channelId: ctx.channelId } });
      return page && page.languageCode === language ? result('ok', `/${language}/${page.slug}`) : result('broken');
    }
    if (target.type === 'article') {
      const found = (await this.entriesOfKind(ctx, 'article', [target.entryId])).get(target.entryId);
      if (!found) return result('broken');
      const translation = (found.head.document as ArticleDocument).translations[language];
      return translation ? result('ok', `/${language}/blog/${translation.slug}`) : result('untranslated');
    }
    const product = await this.product(ctx, target.productId);
    const slug = product?.translations.find(translation => translation.languageCode === language)?.slug;
    return !product ? result('broken') : slug ? result('ok', `/${language}/produits/${slug}`) : result('untranslated');
  }

  /** The channel's navigation and theme settings at their latest version, resolved for one language. */
  async frame(ctx: RequestContext, language: string, extraMedia: (string | null)[] = []) {
    const navigation = await this.frameEntry(ctx, 'navigation');
    const theme = await this.frameEntry(ctx, 'theme');
    const themeDocument = theme?.head.document as ThemeDocument | undefined;
    const items = [];
    for (const item of (navigation?.head.document as NavigationDocument | undefined)?.items ?? []) items.push(await this.link(ctx, item, language));
    return {
      languageCode: language, languages: this.languages(ctx),
      navigation: navigation && { entryId: navigation.entry.id, version: navigation.head.version, state: navigation.head.state,
        contentDigest: navigation.head.contentDigest, items },
      theme: theme && themeDocument && { entryId: theme.entry.id, version: theme.head.version, state: theme.head.state,
        contentDigest: theme.head.contentDigest, schema: theme.head.schema, accent: themeDocument.accent, font: themeDocument.font,
        footer: themeDocument.footer[language] ?? null, logoMediaId: themeDocument.logoMediaId },
      media: await this.media(ctx, [themeDocument?.logoMediaId ?? null, ...extraMedia], language),
    };
  }

  /** An article version for the private preview, with the state of each product reference. */
  async articleVersion(ctx: RequestContext, id: string, version: number) {
    const detail = await this.detail(ctx, id);
    if (detail.kind !== 'article') fail('CONTENT_NOT_FOUND', 'Article introuvable dans ce canal.');
    return { detail, record: detail.versions.find(item => item.version === version) ?? null };
  }

  async productStates(ctx: RequestContext, blocks: { id: string; type: string; productId?: string }[]) {
    const references: { blockId: string; kind: 'product'; id: string; state: 'present' | 'missing' }[] = [];
    for (const block of blocks) if (block.type === 'product' && block.productId) {
      references.push({ blockId: block.id, kind: 'product', id: block.productId, state: (await this.product(ctx, block.productId)) ? 'present' : 'missing' });
    }
    return references;
  }
}
