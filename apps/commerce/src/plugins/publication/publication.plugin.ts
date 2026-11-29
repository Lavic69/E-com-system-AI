import { Controller, Get, Query as RestQuery, Res } from '@nestjs/common';
import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { Allow, Ctx, ID, Permission, PluginCommonModule, RequestContext, VendurePlugin } from '@vendure/core';
import gql from 'graphql-tag';
import { ContentPlugin } from '../content/content.plugin';
import { readContent } from '../content/permissions';
import { PUBLICATION_OPTIONS, PublicationOptions, PublicationService } from './publication.service';

@Resolver()
export class PublicationAdminResolver {
  constructor(private service: PublicationService) {}
  @Mutation() @Allow(readContent.Permission)
  issueStorefrontPreview(@Ctx() ctx: RequestContext, @Args() args: { pageId: ID; version: number; expectedRevision: number }) {
    return this.service.issue(ctx, args);
  }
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
  controllers: [PublicationAuthorizeController],
  providers: [PublicationService, { provide: PUBLICATION_OPTIONS, useFactory: () => PublicationPlugin.options }],
  adminApiExtensions: {
    schema: gql`
      type StorefrontPreviewGrant { grantId: String! url: String! expiresAt: DateTime! }
      extend type Mutation {
        issueStorefrontPreview(pageId: ID!, version: Int!, expectedRevision: Int!): StorefrontPreviewGrant!
      }
    `,
    resolvers: [PublicationAdminResolver],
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
      type StorefrontPreview {
        state: String!
        grantId: String!
        expiresAt: DateTime!
        issuedRevision: Int!
        page: StorefrontPreviewPage!
        lease: StorefrontPreviewLease!
        channel: StorefrontPreviewChannel!
        version: StorefrontPreviewVersion
        references: [StorefrontPreviewReference!]!
        assets: [Asset!]!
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
