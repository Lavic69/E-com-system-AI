import { Controller, Get, Query as RestQuery, Res } from '@nestjs/common';
import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { Allow, Ctx, ID, Permission, PluginCommonModule, RequestContext, VendurePlugin } from '@vendure/core';
import gql from 'graphql-tag';
import { ContentPlugin } from '../content/content.plugin';
import { editContent, readContent } from '../content/permissions';
import { PUBLICATION_OPTIONS, PublicationOptions, PublicationService } from './publication.service';
import { SiteEntry, SiteEntryVersion, SiteLeaseEvent } from './site.entity';
import { SiteService, SiteWriteTarget } from './site.service';

@Resolver()
export class PublicationAdminResolver {
  constructor(private service: PublicationService) {}
  @Mutation() @Allow(readContent.Permission)
  issueStorefrontPreview(@Ctx() ctx: RequestContext, @Args() args: { pageId: ID; version: number; expectedRevision: number }) {
    return this.service.issue(ctx, args);
  }
  @Mutation() @Allow(readContent.Permission)
  issueArticlePreview(@Ctx() ctx: RequestContext, @Args() args: { entryId: ID; version: number; languageCode: string; expectedRevision: number }) {
    return this.service.issueArticle(ctx, args);
  }
}

/** Navigation, blog, media and theme settings: same permissions as S11 pages. */
@Resolver()
export class SiteAdminResolver {
  constructor(private site: SiteService) {}
  @Query() @Allow(readContent.Permission)
  siteEntries(@Ctx() ctx: RequestContext, @Args() args: { kind: string; skip?: number; take?: number }) { return this.site.list(ctx, args.kind, args.skip, args.take); }
  @Query() @Allow(readContent.Permission)
  siteEntry(@Ctx() ctx: RequestContext, @Args('id') id: ID) { return this.site.detail(ctx, id); }
  @Query() @Allow(readContent.Permission)
  checkSiteDocument(@Ctx() ctx: RequestContext, @Args() args: { kind: string; document: unknown; entryId?: ID }) { return this.site.check(ctx, args.kind, args.document, args.entryId); }
  @Mutation() @Allow(editContent.Permission)
  createSiteEntry(@Ctx() ctx: RequestContext, @Args('input') input: { kind: string; handle: string; document: unknown }) { return this.site.create(ctx, input); }
  @Mutation() @Allow(editContent.Permission)
  acquireSiteLease(@Ctx() ctx: RequestContext, @Args() args: { entryId: ID; expectedRevision: number }) { return this.site.acquire(ctx, args.entryId, args.expectedRevision); }
  @Mutation() @Allow(editContent.Permission)
  renewSiteLease(@Ctx() ctx: RequestContext, @Args() args: { entryId: ID; fencingToken: number }) { return this.site.renew(ctx, args.entryId, args.fencingToken); }
  @Mutation() @Allow(editContent.Permission)
  releaseSiteLease(@Ctx() ctx: RequestContext, @Args() args: { entryId: ID; fencingToken: number }) { return this.site.release(ctx, args.entryId, args.fencingToken); }
  @Mutation() @Allow(editContent.Permission)
  saveSiteVersion(@Ctx() ctx: RequestContext, @Args('input') input: SiteWriteTarget & { document: unknown; validate: boolean }) { return this.site.save(ctx, input); }
}

@Resolver()
export class PublicationShopResolver {
  constructor(private service: PublicationService) {}
  /** Called by the storefront server. Nothing is returned without the grant, the binding code obtained with the
   * issuer's administration session, and the nonce held by that browser; the session and rights are re-checked. */
  @Query() @Allow(Permission.Public)
  storefrontPreview(@Ctx() ctx: RequestContext, @Args() args: { grant: string; code: string; nonce: string }) {
    return this.service.redeem(ctx, args.grant, args.code, args.nonce);
  }
}

interface RedirectResponse { set(headers: Record<string, string>): RedirectResponse; redirect(status: number, url: string): void }

/** Browser navigation on the API origin, where the administration session cookie lives. Only redirects. */
@Controller('storefront-preview')
export class PublicationAuthorizeController {
  constructor(private service: PublicationService) {}
  @Get('authorize') @Allow(Permission.Public)
  async authorize(@Ctx() ctx: RequestContext, @RestQuery('grant') grant: unknown, @RestQuery('challenge') challenge: unknown, @Res() res: RedirectResponse) {
    const target = await this.service.authorize(ctx, grant, challenge);
    res.set({ 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex' }).redirect(303, target);
  }
}

@VendurePlugin({
  imports: [PluginCommonModule, ContentPlugin],
  entities: [SiteEntry, SiteEntryVersion, SiteLeaseEvent],
  controllers: [PublicationAuthorizeController],
  providers: [PublicationService, SiteService, { provide: PUBLICATION_OPTIONS, useFactory: () => PublicationPlugin.options }],
  adminApiExtensions: {
    schema: gql`
      type StorefrontPreviewGrant { grantId: String! url: String! expiresAt: DateTime! }
      type SiteEntry {
        id: ID! createdAt: DateTime! updatedAt: DateTime! channelId: ID! kind: String! handle: String! title: String!
        revision: Int! headVersion: Int! fencingToken: Int! leaseHolder: String acquiredAt: DateTime expiresAt: DateTime
      }
      type SiteIssue { code: String! path: String! language: String message: String! blocking: Boolean! }
      type SiteEntryVersion {
        version: Int! parentVersion: Int state: String! document: JSON! contentDigest: String! schema: String!
        createdAt: DateTime! validatedAt: DateTime warnings: [SiteIssue!]! authorId: String!
      }
      type SiteEntryDetail {
        id: ID! updatedAt: DateTime! channelId: ID! kind: String! handle: String! title: String!
        revision: Int! headVersion: Int! fencingToken: Int! leaseHolder: String acquiredAt: DateTime expiresAt: DateTime
        languages: [String!]! versions: [SiteEntryVersion!]!
      }
      type SiteEntryList { items: [SiteEntry!]! totalItems: Int! }
      type SiteCheck { issues: [SiteIssue!]! blocking: Boolean! }
      input CreateSiteEntryInput { kind: String! handle: String! document: JSON! }
      input SaveSiteVersionInput { entryId: ID! expectedRevision: Int! fencingToken: Int! document: JSON! validate: Boolean! }
      extend type Query {
        siteEntries(kind: String!, skip: Int, take: Int): SiteEntryList!
        siteEntry(id: ID!): SiteEntryDetail!
        checkSiteDocument(kind: String!, document: JSON!, entryId: ID): SiteCheck!
      }
      extend type Mutation {
        issueStorefrontPreview(pageId: ID!, version: Int!, expectedRevision: Int!): StorefrontPreviewGrant!
        issueArticlePreview(entryId: ID!, version: Int!, languageCode: String!, expectedRevision: Int!): StorefrontPreviewGrant!
        createSiteEntry(input: CreateSiteEntryInput!): SiteEntry!
        acquireSiteLease(entryId: ID!, expectedRevision: Int!): SiteEntry!
        renewSiteLease(entryId: ID!, fencingToken: Int!): SiteEntry!
        releaseSiteLease(entryId: ID!, fencingToken: Int!): SiteEntry!
        saveSiteVersion(input: SaveSiteVersionInput!): SiteEntry!
      }
    `,
    resolvers: [PublicationAdminResolver, SiteAdminResolver],
  },
  shopApiExtensions: {
    schema: gql`
      type StorefrontPreviewPage { id: ID! slug: String! languageCode: String! title: String! revision: Int! headVersion: Int! selectedVersion: Int }
      type StorefrontPreviewLease { state: String! expiresAt: DateTime }
      type StorefrontPreviewChannel { code: String! token: String! defaultLanguageCode: String! defaultCurrencyCode: String! }
      type StorefrontPreviewVersion {
        version: Int! state: String! contentDigest: String! themeVersion: String! validatedAt: DateTime
        document: JSON! head: Boolean! selected: Boolean!
      }
      type StorefrontPreviewReference { blockId: String! kind: String! id: ID! state: String! }
      type StorefrontSiteLink { id: String! label: String targetType: String! state: String! href: String }
      type StorefrontSiteNavigation { entryId: ID! version: Int! state: String! contentDigest: String! items: [StorefrontSiteLink!]! }
      type StorefrontSiteTheme {
        entryId: ID! version: Int! state: String! contentDigest: String! schema: String!
        accent: String! font: String! footer: String logoMediaId: ID
      }
      type StorefrontSiteMedia { entryId: ID! version: Int state: String! alt: String caption: String asset: Asset }
      type StorefrontSite {
        languageCode: String! languages: [String!]!
        navigation: StorefrontSiteNavigation theme: StorefrontSiteTheme media: [StorefrontSiteMedia!]!
      }
      type StorefrontPreview {
        state: String!
        kind: String!
        grantId: String!
        expiresAt: DateTime!
        issuedRevision: Int!
        page: StorefrontPreviewPage!
        lease: StorefrontPreviewLease!
        channel: StorefrontPreviewChannel!
        version: StorefrontPreviewVersion
        references: [StorefrontPreviewReference!]!
        assets: [Asset!]!
        site: StorefrontSite!
      }
      extend type Query { storefrontPreview(grant: String!, code: String!, nonce: String!): StorefrontPreview! }
    `,
    resolvers: [PublicationShopResolver],
  },
  dashboard: '../../../../dashboard/src/extensions/publication/index.tsx',
  compatibility: '3.8.0',
})
export class PublicationPlugin {
  static options: PublicationOptions = { storefrontUrl: 'http://127.0.0.1:3102' };
  static init(options: PublicationOptions) { this.options = options; return PublicationPlugin; }
}
