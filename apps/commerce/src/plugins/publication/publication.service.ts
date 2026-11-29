import { Inject, Injectable } from '@nestjs/common';
import { Asset, ChannelService, ID, Product, RequestContext, RequestContextService, TransactionalConnection, User } from '@vendure/core';
import { IsNull } from 'typeorm';
import { ContentService } from '../content/content.service';
import { fail } from '../content/document';
import { assertSecret, signGrant, verifyGrant } from './preview-grant';

export const PUBLICATION_OPTIONS = Symbol('PUBLICATION_OPTIONS');
export interface PublicationOptions {
  /** Server-side secret, at least 32 bytes, never sent to the dashboard or the storefront. */
  previewSecret?: string;
  /** Origin of the private storefront, e.g. http://127.0.0.1:3102 */
  storefrontUrl: string;
  /** Grant lifetime, 60 to 900 seconds. */
  previewTtlSeconds?: number;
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
    @Inject(PUBLICATION_OPTIONS) private options: PublicationOptions,
  ) {}

  private ttl() {
    const ttl = this.options.previewTtlSeconds ?? 600;
    if (!Number.isInteger(ttl) || ttl < 60 || ttl > 900) fail('PREVIEW_UNAVAILABLE', 'Durée d’aperçu invalide.');
    return ttl;
  }

  /** Issued to a member who can read the page in the active channel; the grant names one exact revision. */
  async issue(ctx: RequestContext, input: { pageId: ID; version: number; expectedRevision: number }) {
    assertSecret(this.options.previewSecret);
    const detail = await this.content.detail(ctx, input.pageId);
    if (detail.revision !== input.expectedRevision) fail('TARGET_VERSION_CHANGED', 'La page a changé. Rechargez sa version avant de préparer le rendu.');
    if (!detail.versions.some(version => version.version === input.version)) fail('CONTENT_NOT_FOUND', 'Version introuvable.');
    const expiresAt = Math.floor(Date.now() / 1000) + this.ttl();
    const { token, grant } = signGrant(this.options.previewSecret, {
      pageId: String(detail.id), version: input.version, channelId: String(ctx.channelId),
      userId: String(ctx.activeUserId), revision: detail.revision, expiresAt,
    });
    const url = new URL('/apercu', this.options.storefrontUrl);
    url.searchParams.set('grant', token);
    return { grantId: grant.id, url: url.toString(), expiresAt: new Date(expiresAt * 1000) };
  }

  /** Anonymous callers only reach this through a valid signature. Rights and state are re-read every time. */
  async redeem(ctx: RequestContext, token: string) {
    assertSecret(this.options.previewSecret);
    const grant = verifyGrant(this.options.previewSecret, token, Math.floor(Date.now() / 1000));
    const system = await this.contexts.create({ apiType: 'admin' });
    const channel = await this.channels.findOne(system, grant.channelId);
    const user = await this.connection.getRepository(ctx, User).findOne({
      where: { id: grant.userId, deletedAt: IsNull() }, relations: ['roles', 'roles.channels'],
    });
    if (!channel || !user) fail('FORBIDDEN', 'Accès à cet aperçu retiré.');
    const issuer = await this.contexts.create({ apiType: 'admin', channelOrToken: await this.channels.getChannelFromToken(channel.token), user });
    const detail = await this.content.detail(issuer, grant.pageId);
    const [{ now }] = await this.connection.rawConnection.query('SELECT clock_timestamp() AS now');
    const lease: LeaseState = !detail.leaseHolder || !detail.expiresAt ? 'none' : new Date(detail.expiresAt) > new Date(now) ? 'active' : 'expired';
    const base = {
      grantId: grant.id, expiresAt: new Date(grant.expiresAt * 1000), issuedRevision: grant.revision,
      page: { id: detail.id, slug: detail.slug, languageCode: detail.languageCode, title: detail.title,
        revision: detail.revision, headVersion: detail.headVersion, selectedVersion: detail.selectedVersion },
      lease: { state: lease, expiresAt: detail.expiresAt },
      channel: { code: channel.code, token: channel.token, defaultLanguageCode: channel.defaultLanguageCode, defaultCurrencyCode: channel.defaultCurrencyCode },
    };
    // A changed page is never rendered from an older snapshot under the same preview.
    if (detail.revision !== grant.revision) return { ...base, state: 'stale', version: null, references: [], assets: [] };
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
      ...base, state: 'ready', references, assets,
      version: { version: record.version, state: record.state, contentDigest: record.contentDigest, themeVersion: record.themeVersion,
        validatedAt: record.validatedAt, document: record.document,
        head: record.version === detail.headVersion, selected: record.version === detail.selectedVersion },
    };
  }
}
