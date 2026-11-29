import { Inject, Injectable } from '@nestjs/common';
import { Asset, AuthenticatedSession, ChannelService, ID, Product, RequestContext, RequestContextService, TransactionalConnection, User } from '@vendure/core';
import { GraphQLError } from 'graphql';
import { IsNull } from 'typeorm';
import { ContentService } from '../content/content.service';
import { fail } from '../content/document';
import { assertSecret, challengePattern, PreviewGrant, signBinding, signGrant, verifyBinding, verifyGrant } from './preview-grant';
import type { ArticleDocument } from './site-document';
import { SiteService } from './site.service';

export const PUBLICATION_OPTIONS = Symbol('PUBLICATION_OPTIONS');
export interface PublicationOptions {
  /** Server-side secret, at least 32 bytes, never sent to the dashboard or the storefront. */
  previewSecret?: string;
  /** Origin of the private storefront, e.g. http://127.0.0.1:3102 */
  storefrontUrl: string;
  /** Grant lifetime, 60 to 900 seconds. */
  previewTtlSeconds?: number;
  /** Recipe seam: called once the switch is written but not committed, then once it is committed.
   * The interruption tests kill the process here; production leaves it unset. */
  onReleaseStep?: (step: 'before-commit' | 'after-commit') => void | Promise<void>;
  /**
   * Free theme code. Closed unless this is set: the proposed code is built in a Deno sandbox whose application-level
   * isolation is tested, while the system-level layer (dedicated account, empty network namespace, cgroup or
   * micro-VM) is NOT. The flag name states what the installation accepts. See docs/livraisons/S21/ISOLATION.md.
   */
  themeCode?: { acceptUnprovenSystemIsolation: boolean; denoPath: string; workDir: string; limits?: Partial<import('./theme-code/sandbox').SandboxLimits> };
}

type LeaseState = 'none' | 'active' | 'expired';
export type ReferenceState = 'present' | 'missing';

@Injectable()
export class PublicationService {
  constructor(
    private connection: TransactionalConnection,
    private content: ContentService,
    private channels: ChannelService,
    private contexts: RequestContextService,
    private site: SiteService,
    @Inject(PUBLICATION_OPTIONS) private options: PublicationOptions,
  ) {}

  private ttl() {
    const ttl = this.options.previewTtlSeconds ?? 600;
    if (!Number.isInteger(ttl) || ttl < 60 || ttl > 900) fail('PREVIEW_UNAVAILABLE', 'Durée d’aperçu invalide.');
    return ttl;
  }

  sign(ctx: RequestContext, input: Pick<PreviewGrant, 'kind' | 'pageId' | 'languageCode' | 'version' | 'revision'>) {
    assertSecret(this.options.previewSecret);
    const expiresAt = Math.floor(Date.now() / 1000) + this.ttl();
    const { token, grant } = signGrant(this.options.previewSecret, {
      ...input, channelId: String(ctx.channelId), userId: String(ctx.activeUserId), expiresAt,
    });
    const url = new URL('/apercu', this.options.storefrontUrl);
    url.searchParams.set('grant', token);
    return { grantId: grant.id, url: url.toString(), expiresAt: new Date(expiresAt * 1000) };
  }

  /** Issued to a member who can read the page in the active channel; the grant names one exact revision. */
  async issue(ctx: RequestContext, input: { pageId: ID; version: number; expectedRevision: number }) {
    assertSecret(this.options.previewSecret);
    const detail = await this.content.detail(ctx, input.pageId);
    if (detail.revision !== input.expectedRevision) fail('TARGET_VERSION_CHANGED', 'La page a changé. Rechargez sa version avant de préparer le rendu.');
    if (!detail.versions.some(version => version.version === input.version)) fail('CONTENT_NOT_FOUND', 'Version introuvable.');
    return this.sign(ctx, { kind: 'page', pageId: String(detail.id), languageCode: detail.languageCode, version: input.version, revision: detail.revision });
  }

  /** One article version in one language of the channel; same rules as a page. */
  async issueArticle(ctx: RequestContext, input: { entryId: ID; version: number; languageCode: string; expectedRevision: number }) {
    assertSecret(this.options.previewSecret);
    const { detail, record } = await this.site.articleVersion(ctx, String(input.entryId), input.version);
    if (detail.revision !== input.expectedRevision) fail('TARGET_VERSION_CHANGED', 'L’article a changé. Rechargez sa version avant de préparer le rendu.');
    if (!record) fail('CONTENT_NOT_FOUND', 'Version introuvable.');
    if (!detail.languages.includes(input.languageCode)) fail('INVALID_CONTENT', 'Langue absente de ce canal.');
    return this.sign(ctx, { kind: 'article', pageId: String(detail.id), languageCode: input.languageCode, version: input.version, revision: detail.revision });
  }

  /** Error codes the storefront knows how to display; anything else becomes PREVIEW_INVALID. */
  static readonly authorizeErrors = ['PREVIEW_INVALID', 'PREVIEW_EXPIRED', 'PREVIEW_LOGIN_REQUIRED', 'PREVIEW_OTHER_ACCOUNT', 'PREVIEW_UNAVAILABLE'];

  /**
   * Browser step, on the API origin: the request must carry the administration session of the account
   * that issued the grant (Vendure session cookie). Returns the storefront address to send the browser to,
   * with either a binding code tied to the browser's nonce challenge, or an error code. Never renders.
   */
  async authorize(ctx: RequestContext, token: unknown, challenge: unknown): Promise<string> {
    let target: URL;
    try {
      assertSecret(this.options.previewSecret);
      const now = Math.floor(Date.now() / 1000);
      const grant = verifyGrant(this.options.previewSecret, token, now);
      if (typeof challenge !== 'string' || !challengePattern.test(challenge)) fail('PREVIEW_INVALID', 'Défi absent.');
      const session = ctx.session;
      // REST routes accept any session (core comment in AuthGuard): require one created on the Admin API.
      if (!session?.user || session.apiType !== 'admin' || !ctx.activeUserId) fail('PREVIEW_LOGIN_REQUIRED', 'Session d’administration requise.');
      if (String(ctx.activeUserId) !== grant.userId) fail('PREVIEW_OTHER_ACCOUNT', 'Aperçu préparé par un autre compte.');
      const code = signBinding(this.options.previewSecret, {
        grantId: grant.id, sessionId: String(session.id), userId: grant.userId, challenge, expiresAt: grant.expiresAt,
      });
      target = new URL(`/apercu/${grant.id}/retour`, this.options.storefrontUrl);
      target.searchParams.set('code', code);
    } catch (error) {
      const code = error instanceof GraphQLError ? String(error.extensions.code) : '';
      target = new URL('/apercu/refus', this.options.storefrontUrl);
      target.searchParams.set('erreur', PublicationService.authorizeErrors.includes(code) ? code : 'PREVIEW_INVALID');
    }
    return target.toString();
  }

  /** The bound administration session must still exist, be valid and belong to the issuer. */
  private async assertSessionAlive(ctx: RequestContext, sessionId: string, userId: string) {
    const session = await this.connection.getRepository(ctx, AuthenticatedSession).findOne({ where: { id: sessionId }, relations: ['user'] });
    if (!session || session.invalidated || session.expires.getTime() <= Date.now() || String(session.user?.id) !== userId || session.apiType !== 'admin') {
      fail('PREVIEW_SESSION_ENDED', 'La session d’administration liée à cet aperçu est terminée.');
    }
  }

  /** Grant, binding code and browser nonce verified, bound session alive; returns the issuer's context in the grant's channel. */
  async verified(ctx: RequestContext, token: string, code: string, nonce: string) {
    assertSecret(this.options.previewSecret);
    const now = Math.floor(Date.now() / 1000);
    const grant = verifyGrant(this.options.previewSecret, token, now);
    const binding = verifyBinding(this.options.previewSecret, code, grant, nonce, now);
    await this.assertSessionAlive(ctx, binding.sessionId, grant.userId);
    const system = await this.contexts.create({ apiType: 'admin' });
    const channel = await this.channels.findOne(system, grant.channelId);
    const user = await this.connection.getRepository(ctx, User).findOne({
      where: { id: grant.userId, deletedAt: IsNull() }, relations: ['roles', 'roles.channels'],
    });
    if (!channel || !user) fail('FORBIDDEN', 'Accès à cet aperçu retiré.');
    const issuer = await this.contexts.create({ apiType: 'admin', channelOrToken: await this.channels.getChannelFromToken(channel.token), user });
    return { grant, issuer, channel };
  }

  /** Server-to-server from the storefront: the grant, its binding code and the browser nonce are all required.
   * Rights, session and state are re-read at every rendering. */
  async redeem(ctx: RequestContext, token: string, code: string, nonce: string) {
    const { grant, issuer, channel } = await this.verified(ctx, token, code, nonce);
    if (grant.kind === 'artifact') fail('PREVIEW_INVALID', 'Aperçu privé invalide. Ouvrez-le depuis l’administration.');
    const [{ now: dbNow }] = await this.connection.rawConnection.query('SELECT clock_timestamp() AS now');
    const leaseState = (holder: string | null, expiresAt: Date | null): LeaseState =>
      !holder || !expiresAt ? 'none' : new Date(expiresAt) > new Date(dbNow) ? 'active' : 'expired';
    const common = { grantId: grant.id, kind: grant.kind, expiresAt: new Date(grant.expiresAt * 1000), issuedRevision: grant.revision,
      channel: { code: channel.code, token: channel.token, defaultLanguageCode: channel.defaultLanguageCode, defaultCurrencyCode: channel.defaultCurrencyCode } };
    if (grant.kind === 'article') return this.redeemArticle(issuer, grant, common, leaseState);
    const detail = await this.content.detail(issuer, grant.pageId);
    const base = {
      ...common,
      page: { id: detail.id, slug: detail.slug, languageCode: detail.languageCode, title: detail.title,
        revision: detail.revision, headVersion: detail.headVersion, selectedVersion: detail.selectedVersion },
      lease: { state: leaseState(detail.leaseHolder, detail.expiresAt), expiresAt: detail.expiresAt },
    };
    // A changed page is never rendered from an older snapshot under the same preview.
    if (detail.revision !== grant.revision) return { ...base, state: 'stale', version: null, references: [], assets: [], site: await this.site.frame(issuer, detail.languageCode) };
    const record = detail.versions.find(version => version.version === grant.version);
    if (!record) fail('CONTENT_NOT_FOUND', 'Version introuvable.');
    const references: { blockId: string; kind: 'product' | 'media'; id: string; state: ReferenceState }[] = [];
    const assets: Asset[] = [];
    for (const block of record.document.blocks) {
      if (block.type === 'text') continue;
      if (block.type === 'product') {
        const found = await this.connection.findOneInChannel(issuer, Product, block.productId, issuer.channelId, { where: { deletedAt: IsNull() } });
        references.push({ blockId: block.id, kind: 'product', id: block.productId, state: found ? 'present' : 'missing' });
      } else {
        const found = await this.connection.findOneInChannel(issuer, Asset, block.assetId, issuer.channelId);
        const usable = !!found && found.usage === 'LIBRARY' && found.mimeType.startsWith('image/');
        if (usable && !assets.some(asset => asset.id === found.id)) assets.push(found);
        references.push({ blockId: block.id, kind: 'media', id: block.assetId, state: usable ? 'present' : 'missing' });
      }
    }
    return {
      ...base, state: 'ready', references, assets, site: await this.site.frame(issuer, detail.languageCode),
      version: { version: record.version, state: record.state, contentDigest: record.contentDigest, themeVersion: record.themeVersion,
        validatedAt: record.validatedAt, document: record.document,
        head: record.version === detail.headVersion, selected: record.version === detail.selectedVersion },
    };
  }

  /** Article preview: same envelope as a page; the document carries every translation, the grant names the language. */
  private async redeemArticle(issuer: RequestContext, grant: PreviewGrant, common: Record<string, unknown>, leaseState: (holder: string | null, expiresAt: Date | null) => LeaseState) {
    const { detail, record } = await this.site.articleVersion(issuer, grant.pageId, grant.version);
    const head = detail.versions.find(version => version.version === detail.headVersion)?.document as ArticleDocument | undefined;
    const shown = (record?.document as ArticleDocument | undefined)?.translations[grant.languageCode] ?? head?.translations[grant.languageCode];
    const base = {
      ...common,
      page: { id: detail.id, slug: shown?.slug ?? detail.handle, languageCode: grant.languageCode, title: shown?.title ?? detail.title,
        revision: detail.revision, headVersion: detail.headVersion, selectedVersion: null },
      lease: { state: leaseState(detail.leaseHolder, detail.expiresAt), expiresAt: detail.expiresAt },
    };
    if (detail.revision !== grant.revision) return { ...base, state: 'stale', version: null, references: [], assets: [], site: await this.site.frame(issuer, grant.languageCode) };
    if (!record) fail('CONTENT_NOT_FOUND', 'Version introuvable.');
    const document = record.document as ArticleDocument;
    const blocks = document.translations[grant.languageCode]?.blocks ?? [];
    const mediaIds = [document.coverMediaId, ...blocks.map(block => block.type === 'media' ? block.mediaId : null)];
    return {
      ...base, state: 'ready', assets: [],
      references: await this.site.productStates(issuer, blocks),
      site: await this.site.frame(issuer, grant.languageCode, mediaIds),
      version: { version: record.version, state: record.state, contentDigest: record.contentDigest, themeVersion: record.schema,
        validatedAt: record.validatedAt, document, head: record.version === detail.headVersion, selected: false },
    };
  }
}
