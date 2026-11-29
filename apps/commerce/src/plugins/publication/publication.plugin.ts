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
  /** Public entry point, but nothing is returned without a valid signed grant whose issuer still holds ReadContent. */
  @Query() @Allow(Permission.Public)
  storefrontPreview(@Ctx() ctx: RequestContext, @Args('grant') grant: string) { return this.service.redeem(ctx, grant); }
}

@VendurePlugin({
  imports: [PluginCommonModule, ContentPlugin],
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
      extend type Query { storefrontPreview(grant: String!): StorefrontPreview! }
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
