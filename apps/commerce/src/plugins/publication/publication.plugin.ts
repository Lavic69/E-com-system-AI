import { Controller, Get, Query as RestQuery, Res } from '@nestjs/common';
import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { Allow, Ctx, ID, Permission, PluginCommonModule, RequestContext, VendurePlugin } from '@vendure/core';
import gql from 'graphql-tag';
import { ContentPlugin } from '../content/content.plugin';
import { editContent, readContent } from '../content/permissions';
import { OperationsPlugin } from '../operations/operations.plugin';
import { PageEditProposal } from './edit.entity';
import { EditService } from './edit.service';
import { PUBLICATION_OPTIONS, PublicationOptions, PublicationService } from './publication.service';
import { SiteArtifact, SitePublication, SitePublicationLeaseEvent, SitePublicationPointer } from './release.entity';
import { publishSite, ReleaseService, ReleaseTarget } from './release.service';
import { SiteEntry, SiteEntryVersion, SiteLeaseEvent } from './site.entity';
import { SiteService, SiteWriteTarget } from './site.service';
import { ThemeCodeBuild, ThemeCodeDecision, ThemeCodeProposal, ThemeCodeVersion } from './theme-code/theme-code.entity';
import { approveThemeCode, ThemeCodeService } from './theme-code/theme-code.service';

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

/** Local publication: artifact, published pointer, rollback. Reading needs ReadContent, every action PublishSite. */
@Resolver()
export class ReleaseAdminResolver {
  constructor(private release: ReleaseService) {}
  @Query() @Allow(readContent.Permission)
  sitePublication(@Ctx() ctx: RequestContext) { return this.release.state(ctx); }
  @Query() @Allow(readContent.Permission)
  compareSiteArtifacts(@Ctx() ctx: RequestContext, @Args() args: { toArtifactId: ID; fromArtifactId?: ID }) { return this.release.compare(ctx, args.toArtifactId, args.fromArtifactId); }
  @Mutation() @Allow(readContent.Permission)
  issueArtifactPreview(@Ctx() ctx: RequestContext, @Args('artifactId') artifactId: ID) { return this.release.issuePreview(ctx, artifactId); }
  @Mutation() @Allow(publishSite.Permission)
  acquirePublicationLease(@Ctx() ctx: RequestContext, @Args('expectedRevision') expectedRevision: number) { return this.release.acquire(ctx, expectedRevision); }
  @Mutation() @Allow(publishSite.Permission)
  renewPublicationLease(@Ctx() ctx: RequestContext, @Args('fencingToken') fencingToken: number) { return this.release.renew(ctx, fencingToken); }
  @Mutation() @Allow(publishSite.Permission)
  releasePublicationLease(@Ctx() ctx: RequestContext, @Args('fencingToken') fencingToken: number) { return this.release.release(ctx, fencingToken); }
  @Mutation() @Allow(publishSite.Permission)
  buildSiteArtifact(@Ctx() ctx: RequestContext, @Args('input') input: ReleaseTarget) { return this.release.build(ctx, input); }
  @Mutation() @Allow(publishSite.Permission)
  publishSiteArtifact(@Ctx() ctx: RequestContext, @Args('input') input: ReleaseTarget & { artifactId: ID }) { return this.release.publish(ctx, input); }
  @Mutation() @Allow(publishSite.Permission)
  rollbackSitePublication(@Ctx() ctx: RequestContext, @Args('input') input: ReleaseTarget & { publicationId: ID }) { return this.release.rollback(ctx, input); }
}

/** Conversational editing: requests need EditContent; approving and applying also need the S12 action rights. */
@Resolver()
export class EditAdminResolver {
  constructor(private edits: EditService) {}
  @Query() @Allow(readContent.Permission)
  pageEditAssistant(@Ctx() ctx: RequestContext) { return this.edits.assistant(ctx); }
  @Query() @Allow(readContent.Permission)
  pageEditProposals(@Ctx() ctx: RequestContext, @Args('pageId') pageId: ID) { return this.edits.proposals(ctx, pageId); }
  @Mutation() @Allow(editContent.Permission)
  requestPageEdit(@Ctx() ctx: RequestContext, @Args('input') input: { pageId: ID; expectedRevision: number; instruction: string }) { return this.edits.request(ctx, input); }
  @Mutation() @Allow(editContent.Permission)
  declinePageEdit(@Ctx() ctx: RequestContext, @Args('proposalId') proposalId: ID) { return this.edits.decline(ctx, proposalId); }
  @Mutation() @Allow(editContent.Permission)
  approvePageEdit(@Ctx() ctx: RequestContext, @Args('input') input: { proposalId: ID; proposalDigest: string }) { return this.edits.approve(ctx, input); }
}

/**
 * Free theme code: proposed versions are built in the sandbox, previewed privately, then one exact build is approved.
 * The approved build enters the next site artifact and follows the publication circuit.
 * Disabled in the application: versions are kept and readable, while building, previewing, approving and publishing
 * free code are refused until a proven system boundary provides a builder (ThemeCodeService.builder).
 */
@Resolver()
export class ThemeCodeAdminResolver {
  constructor(private service: ThemeCodeService, private release: ReleaseService) {}
  @Query() @Allow(readContent.Permission)
  themeCode(@Ctx() ctx: RequestContext) { return this.service.state(ctx); }
  @Query() @Allow(readContent.Permission)
  themeCodeProposal(@Ctx() ctx: RequestContext, @Args('id') id: ID) { return this.service.detail(ctx, id); }
  @Mutation() @Allow(editContent.Permission)
  createThemeCodeProposal(@Ctx() ctx: RequestContext, @Args('input') input: { title: string; files: unknown }) { return this.service.create(ctx, input); }
  @Mutation() @Allow(editContent.Permission)
  saveThemeCodeVersion(@Ctx() ctx: RequestContext, @Args('input') input: { proposalId: ID; expectedRevision: number; files: unknown }) { return this.service.save(ctx, input); }
  @Mutation() @Allow(editContent.Permission)
  buildThemeCode(@Ctx() ctx: RequestContext, @Args() args: { proposalId: ID; version: number }) { return this.service.build(ctx, args); }
  /** Private rendering of the current selection with one build, approved or not. */
  @Mutation() @Allow(readContent.Permission)
  async previewThemeCode(@Ctx() ctx: RequestContext, @Args('buildId') buildId: ID) {
    const artifact = await this.release.buildCandidate(ctx, await this.service.candidate(ctx, buildId));
    return { artifactId: artifact.id, artifactDigest: artifact.digest, grant: await this.release.issuePreview(ctx, artifact.id) };
  }
  @Mutation() @Allow(approveThemeCode.Permission)
  approveThemeCode(@Ctx() ctx: RequestContext, @Args('input') input: { buildId: ID; sourceDigest: string; bundleDigest: string }) { return this.service.approve(ctx, input); }
  @Mutation() @Allow(approveThemeCode.Permission)
  withdrawThemeCode(@Ctx() ctx: RequestContext) { return this.service.withdraw(ctx); }
}

@Resolver()
export class PublicationShopResolver {
  constructor(private service: PublicationService, private release: ReleaseService) {}
  /** Called by the storefront server at every public request: where the market's published pointer stands. */
  @Query() @Allow(Permission.Public)
  publishedSite(@Ctx() ctx: RequestContext, @Args('market') market: string) { return this.release.publishedSite(ctx, market); }
  /** Only the artifact currently published for this market. */
  @Query() @Allow(Permission.Public)
  publishedArtifact(@Ctx() ctx: RequestContext, @Args() args: { market: string; artifactId: string }) { return this.release.publishedArtifact(ctx, args.market, args.artifactId); }
  /** Private rendering of an artifact, same binding as `storefrontPreview`. */
  @Query() @Allow(Permission.Public)
  storefrontArtifactPreview(@Ctx() ctx: RequestContext, @Args() args: { grant: string; code: string; nonce: string }) {
    return this.release.previewArtifact(ctx, args.grant, args.code, args.nonce);
  }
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
  imports: [PluginCommonModule, ContentPlugin, OperationsPlugin],
  entities: [SiteEntry, SiteEntryVersion, SiteLeaseEvent, SiteArtifact, SitePublication, SitePublicationPointer, SitePublicationLeaseEvent, PageEditProposal,
    ThemeCodeProposal, ThemeCodeVersion, ThemeCodeBuild, ThemeCodeDecision],
  controllers: [PublicationAuthorizeController],
  providers: [PublicationService, SiteService, ThemeCodeService, ReleaseService, EditService, { provide: PUBLICATION_OPTIONS, useFactory: () => PublicationPlugin.options }],
  configuration: config => {
    config.authOptions.customPermissions.push(publishSite, approveThemeCode);
    return config;
  },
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
      type SitePublicationLease { state: String! holder: String expiresAt: DateTime fencingToken: Int! heldByMe: Boolean! }
      type SiteArtifactSummary {
        id: ID! publicId: String! digest: String! selectionDigest: String! themeVersion: String! routeCount: Int! createdAt: DateTime!
        builtBy: String! verificationRefs: [String!]! published: Boolean! everPublished: Boolean! matchesSelection: Boolean!
      }
      type SitePublicationRecord {
        id: ID! publicId: String! revision: Int! kind: String! artifactId: ID! artifactDigest: String! previousPublicationId: ID
        restoresPublicationId: ID actorId: String! publishedAt: DateTime! current: Boolean! document: JSON! evidence: JSON!
      }
      type SiteBuildIssue { code: String! path: String! message: String! }
      type SitePublicationState {
        market: String! publicUrl: String! languages: [String!]! revision: Int! lease: SitePublicationLease!
        current: SitePublicationRecord publications: [SitePublicationRecord!]! artifacts: [SiteArtifactSummary!]!
        selectionDigest: String! selectionCount: Int! issues: [SiteBuildIssue!]! pending: Boolean!
      }
      type SiteArtifactChange { kind: String! id: ID! label: String! fromVersion: Int toVersion: Int change: String! }
      type SiteArtifactRoute { languageCode: String! path: String! title: String! inFrom: Boolean! inTo: Boolean! }
      type SiteArtifactComparison { fromArtifactId: ID toArtifactId: ID! themeChanged: Boolean! changes: [SiteArtifactChange!]! routes: [SiteArtifactRoute!]! }
      input BuildSiteArtifactInput { expectedRevision: Int! fencingToken: Int! }
      input PublishSiteArtifactInput { artifactId: ID! expectedRevision: Int! fencingToken: Int! }
      input RollbackSitePublicationInput { publicationId: ID! expectedRevision: Int! fencingToken: Int! }
      type PageEditProviderInfo { id: String! label: String! kind: String! billing: String! }
      type PageEditAssistant { state: String! simulated: Boolean! message: String! provider: PageEditProviderInfo examples: [String!]! }
      type PageEditProposal {
        id: ID! createdAt: DateTime! updatedAt: DateTime! pageId: ID! sequence: Int! languageCode: String! instruction: String! authorId: String!
        baseRevision: Int! baseHeadVersion: Int! baseDigest: String! document: JSON! proposedDigest: String! diff: JSON!
        explanation: [String!]! unrecognized: [String!]! provider: PageEditProviderInfo! digest: String!
        state: String! current: Boolean! actionId: String actionState: String approvalRef: String approvedBy: String approvedAt: DateTime
        appliedVersion: Int evidenceRef: String errorCode: String settledAt: DateTime
      }
      input RequestPageEditInput { pageId: ID! expectedRevision: Int! instruction: String! }
      input ApprovePageEditInput { proposalId: ID! proposalDigest: String! }
      type ThemeCodeCapability { enabled: Boolean! reason: String warning: String! runtime: String requiredRuntime: String! limits: JSON! }
      type ThemeCodeBuild {
        id: ID! proposalId: ID! version: Int! sourceDigest: String! status: String! message: String! bundleDigest: String bundle: JSON
        durationMs: Int! runtime: String! log: String! createdAt: DateTime! builtBy: String!
      }
      type ThemeCodeVersion { version: Int! files: JSON! sourceDigest: String! authorId: String! createdAt: DateTime! builds: [ThemeCodeBuild!]! }
      type ThemeCodeProposal { id: ID! createdAt: DateTime! updatedAt: DateTime! title: String! revision: Int! headVersion: Int! createdBy: String! }
      type ThemeCodeProposalDetail {
        id: ID! createdAt: DateTime! updatedAt: DateTime! title: String! revision: Int! headVersion: Int! createdBy: String! versions: [ThemeCodeVersion!]!
      }
      type ThemeCodeApproved { buildId: ID! proposalId: ID! version: Int! sourceDigest: String! bundleDigest: String! actorId: String! decidedAt: DateTime! }
      type ThemeCodeState { capability: ThemeCodeCapability! proposals: [ThemeCodeProposal!]! approved: ThemeCodeApproved }
      type ThemeCodePreview { artifactId: ID! artifactDigest: String! grant: StorefrontPreviewGrant! }
      input CreateThemeCodeProposalInput { title: String! files: JSON! }
      input SaveThemeCodeVersionInput { proposalId: ID! expectedRevision: Int! files: JSON! }
      input ApproveThemeCodeInput { buildId: ID! sourceDigest: String! bundleDigest: String! }
      extend type Query {
        pageEditAssistant: PageEditAssistant!
        pageEditProposals(pageId: ID!): [PageEditProposal!]!
        themeCode: ThemeCodeState!
        themeCodeProposal(id: ID!): ThemeCodeProposalDetail!
        sitePublication: SitePublicationState!
        compareSiteArtifacts(toArtifactId: ID!, fromArtifactId: ID): SiteArtifactComparison!
        siteEntries(kind: String!, skip: Int, take: Int): SiteEntryList!
        siteEntry(id: ID!): SiteEntryDetail!
        checkSiteDocument(kind: String!, document: JSON!, entryId: ID): SiteCheck!
      }
      extend type Mutation {
        requestPageEdit(input: RequestPageEditInput!): PageEditProposal!
        declinePageEdit(proposalId: ID!): PageEditProposal!
        approvePageEdit(input: ApprovePageEditInput!): PageEditProposal!
        createThemeCodeProposal(input: CreateThemeCodeProposalInput!): ThemeCodeProposalDetail!
        saveThemeCodeVersion(input: SaveThemeCodeVersionInput!): ThemeCodeProposalDetail!
        buildThemeCode(proposalId: ID!, version: Int!): ThemeCodeBuild!
        previewThemeCode(buildId: ID!): ThemeCodePreview!
        approveThemeCode(input: ApproveThemeCodeInput!): ThemeCodeState!
        withdrawThemeCode: ThemeCodeState!
        issueStorefrontPreview(pageId: ID!, version: Int!, expectedRevision: Int!): StorefrontPreviewGrant!
        issueArticlePreview(entryId: ID!, version: Int!, languageCode: String!, expectedRevision: Int!): StorefrontPreviewGrant!
        createSiteEntry(input: CreateSiteEntryInput!): SiteEntry!
        acquireSiteLease(entryId: ID!, expectedRevision: Int!): SiteEntry!
        renewSiteLease(entryId: ID!, fencingToken: Int!): SiteEntry!
        releaseSiteLease(entryId: ID!, fencingToken: Int!): SiteEntry!
        saveSiteVersion(input: SaveSiteVersionInput!): SiteEntry!
        issueArtifactPreview(artifactId: ID!): StorefrontPreviewGrant!
        acquirePublicationLease(expectedRevision: Int!): SitePublicationState!
        renewPublicationLease(fencingToken: Int!): SitePublicationState!
        releasePublicationLease(fencingToken: Int!): SitePublicationState!
        buildSiteArtifact(input: BuildSiteArtifactInput!): SiteArtifactSummary!
        publishSiteArtifact(input: PublishSiteArtifactInput!): SitePublicationState!
        rollbackSitePublication(input: RollbackSitePublicationInput!): SitePublicationState!
      }
    `,
    resolvers: [PublicationAdminResolver, SiteAdminResolver, ReleaseAdminResolver, EditAdminResolver, ThemeCodeAdminResolver],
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
      type PublishedSite {
        market: String! shopId: String! marketId: String! channelId: ID! languages: [String!]! channel: StorefrontPreviewChannel!
        publicationId: String! revision: Int! artifactId: String! artifactDigest: String! catalogRevision: String!
      }
      type StorefrontArtifact { id: String! digest: String! manifest: String! assets: [Asset!]! }
      type StorefrontArtifactPreview { grantId: String! expiresAt: DateTime! published: Boolean! site: PublishedSite! artifact: StorefrontArtifact! }
      extend type Query {
        storefrontPreview(grant: String!, code: String!, nonce: String!): StorefrontPreview!
        publishedSite(market: String!): PublishedSite
        publishedArtifact(market: String!, artifactId: String!): StorefrontArtifact
        storefrontArtifactPreview(grant: String!, code: String!, nonce: String!): StorefrontArtifactPreview!
      }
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
