import { Inject, Injectable } from '@nestjs/common';
import { ID, PermissionDefinition, RequestContext, TransactionalConnection } from '@vendure/core';
import path from 'node:path';
import { fail } from '../../content/document';
import { editContent, readContent } from '../../content/permissions';
import { PUBLICATION_OPTIONS, PublicationOptions } from '../publication.service';
import { ThemeBundle, validateBundle } from './bundle';
import { defaultLimits, IsolationProbe, probeIsolation, provenDenoVersion, runBuild, SandboxConfig, sourceDigest, SourceFiles, validateSources } from './sandbox';
import { ThemeCodeBuild, ThemeCodeDecision, ThemeCodeProposal, ThemeCodeVersion } from './theme-code.entity';

export const approveThemeCode = new PermissionDefinition({ name: 'ApproveThemeCode', description: 'Approuver ou retirer le code de thème qui sera publié avec la boutique.' });

/** Shown wherever free code appears: the application layer alone is not a sufficient guarantee. */
export const isolationWarning = 'Isolation applicative éprouvée (Deno), isolation système non éprouvée : cette protection seule ne suffit pas contre du code non fiable. N’approuvez que du code relu.';

/** The build a site artifact carries: approved for the channel, or a candidate shown in a private preview. */
export interface ThemeCodeRef { buildId: string; proposalId: string; version: number; sourceDigest: string; bundleDigest: string; bundle: ThemeBundle }

const idPattern = /^[1-9][0-9]{0,9}$/;

@Injectable()
export class ThemeCodeService {
  private probe: Promise<IsolationProbe> | undefined;

  constructor(private connection: TransactionalConnection, @Inject(PUBLICATION_OPTIONS) private options: PublicationOptions) {}

  private authorize(ctx: RequestContext, permission: PermissionDefinition) {
    if (!ctx.activeUserId || !ctx.userHasPermissions([permission.Permission])) fail('FORBIDDEN', 'Votre rôle ne permet pas cette action sur le code du thème de ce canal.');
  }

  private sandbox(): SandboxConfig | null {
    const settings = this.options.themeCode;
    if (!settings || settings.acceptUnprovenSystemIsolation !== true || !path.isAbsolute(settings.denoPath ?? '') ||
      !path.isAbsolute(settings.workDir ?? '') || settings.workDir.includes(',')) return null;
    return { denoPath: settings.denoPath, workDir: settings.workDir, limits: settings.limits };
  }

  /** Closed by default. Enabled only by the explicit installation setting, with the pinned Deno and a successful isolation probe. */
  async capability() {
    const config = this.sandbox();
    const base = { warning: isolationWarning, requiredRuntime: `deno ${provenDenoVersion}`, limits: { ...defaultLimits, ...config?.limits } };
    if (!config) return { ...base, enabled: false, runtime: null, reason: 'Le code libre est désactivé sur cette installation (réglage themeCode.acceptUnprovenSystemIsolation absent).' };
    this.probe ??= probeIsolation(config).catch(error => ({ ok: false, version: null, failures: [`Sonde d’isolation impossible : ${error instanceof Error ? error.message : 'erreur'}`] }));
    const probe = await this.probe;
    return { ...base, enabled: probe.ok, runtime: probe.version ? `deno ${probe.version}` : null,
      reason: probe.ok ? null : `Le code libre reste désactivé : ${probe.failures.join(' ')}` };
  }

  private async requireSandbox(): Promise<SandboxConfig> {
    const capability = await this.capability();
    if (!capability.enabled) fail('THEME_CODE_DISABLED', capability.reason ?? 'Le code libre est désactivé.');
    return this.sandbox()!;
  }

  private async proposal(ctx: RequestContext, id: ID): Promise<ThemeCodeProposal> {
    const proposal = idPattern.test(String(id)) ? await this.connection.getRepository(ctx, ThemeCodeProposal).findOne({ where: { id, channelId: ctx.channelId } }) : null;
    if (!proposal) fail('THEME_CODE_NOT_FOUND', 'Proposition de code introuvable dans ce canal.');
    return proposal;
  }

  private files(input: unknown, limits = defaultLimits): SourceFiles {
    const refused = validateSources(input, limits);
    if (refused) fail('THEME_CODE_INVALID', refused);
    return input as SourceFiles;
  }

  private title(value: unknown): string {
    const title = typeof value === 'string' ? value.trim() : '';
    if (!title || title.length > 120) fail('THEME_CODE_INVALID', 'Un titre de 1 à 120 caractères est attendu.');
    return title;
  }

  async create(ctx: RequestContext, input: { title: string; files: unknown }) {
    this.authorize(ctx, editContent);
    const config = await this.requireSandbox();
    const files = this.files(input.files, { ...defaultLimits, ...config.limits });
    const title = this.title(input.title);
    const id = await this.connection.withTransaction(ctx, async tx => {
      const proposal = await this.connection.getRepository(tx, ThemeCodeProposal).save(new ThemeCodeProposal({ channelId: tx.channelId, title, createdBy: String(tx.activeUserId) }));
      await this.connection.getRepository(tx, ThemeCodeVersion).insert(new ThemeCodeVersion({ proposalId: proposal.id, version: 1, files, sourceDigest: sourceDigest(files), authorId: String(tx.activeUserId) }));
      return proposal.id;
    });
    return this.detail(ctx, id);
  }

  /** A new immutable version; the revision the author read must still be the current one. */
  async save(ctx: RequestContext, input: { proposalId: ID; expectedRevision: number; files: unknown }) {
    this.authorize(ctx, editContent);
    const config = await this.requireSandbox();
    const files = this.files(input.files, { ...defaultLimits, ...config.limits });
    await this.connection.withTransaction(ctx, async tx => {
      await this.proposal(tx, input.proposalId);
      const repository = this.connection.getRepository(tx, ThemeCodeProposal);
      const proposal = await repository.createQueryBuilder('proposal').where('proposal.id = :id', { id: input.proposalId }).setLock('pessimistic_write').getOneOrFail();
      if (proposal.revision !== input.expectedRevision) fail('TARGET_VERSION_CHANGED', 'Cette proposition a changé. Rechargez-la avant d’enregistrer.');
      const digest = sourceDigest(files);
      const head = await this.connection.getRepository(tx, ThemeCodeVersion).findOneOrFail({ where: { proposalId: proposal.id, version: proposal.headVersion } });
      if (head.sourceDigest === digest) fail('THEME_CODE_UNCHANGED', 'Ces fichiers sont identiques à la dernière version.');
      proposal.headVersion++; proposal.revision++;
      await this.connection.getRepository(tx, ThemeCodeVersion).insert(new ThemeCodeVersion({ proposalId: proposal.id, version: proposal.headVersion, files, sourceDigest: digest, authorId: String(tx.activeUserId) }));
      await repository.save(proposal);
    });
    return this.detail(ctx, input.proposalId);
  }

  /** Runs one version in the sandbox and keeps what happened, success or not. Nothing of the shop is given to the code. */
  async build(ctx: RequestContext, input: { proposalId: ID; version: number }) {
    this.authorize(ctx, editContent);
    const config = await this.requireSandbox();
    const proposal = await this.proposal(ctx, input.proposalId);
    const version = await this.connection.getRepository(ctx, ThemeCodeVersion).findOne({ where: { proposalId: proposal.id, version: input.version } });
    if (!version) fail('THEME_CODE_NOT_FOUND', 'Version de code introuvable.');
    const report = await runBuild(config, version.files);
    const build = await this.connection.getRepository(ctx, ThemeCodeBuild).save(new ThemeCodeBuild({
      channelId: ctx.channelId, proposalId: proposal.id, version: version.version, sourceDigest: version.sourceDigest, status: report.status,
      message: report.message, bundle: report.bundle ?? null, bundleDigest: report.bundleDigest ?? null, builtBy: String(ctx.activeUserId),
      report: { durationMs: report.durationMs, runtime: report.runtime, limits: report.limits, log: report.log },
    }));
    return this.buildView(build);
  }

  private buildView(build: ThemeCodeBuild) {
    return { id: build.id, proposalId: build.proposalId, version: build.version, sourceDigest: build.sourceDigest, status: build.status, message: build.message,
      bundleDigest: build.bundleDigest, bundle: build.bundle ? JSON.parse(build.bundle) as ThemeBundle : null, durationMs: build.report.durationMs,
      runtime: build.report.runtime, log: build.report.log, createdAt: build.createdAt, builtBy: build.builtBy };
  }

  /** A stored build, re-validated: its text must still match its digest and still be an inert bundle. */
  private reference(build: ThemeCodeBuild): ThemeCodeRef {
    const checked = build.status === 'built' && build.bundle ? validateBundle(JSON.parse(build.bundle)) : null;
    if (!checked || !checked.ok || checked.digest !== build.bundleDigest || checked.text !== build.bundle) fail('THEME_CODE_CORRUPT', 'Cette construction ne correspond plus à son empreinte.');
    return { buildId: String(build.id), proposalId: String(build.proposalId), version: build.version, sourceDigest: build.sourceDigest, bundleDigest: checked.digest, bundle: checked.bundle };
  }

  private async findBuild(ctx: RequestContext, id: ID): Promise<ThemeCodeBuild> {
    const build = idPattern.test(String(id)) ? await this.connection.getRepository(ctx, ThemeCodeBuild).findOne({ where: { id, channelId: ctx.channelId } }) : null;
    if (!build) fail('THEME_CODE_NOT_FOUND', 'Construction introuvable dans ce canal.');
    return build;
  }

  /** A successful build of this channel, as a candidate for a private preview. */
  async candidate(ctx: RequestContext, buildId: ID): Promise<ThemeCodeRef> {
    const build = await this.findBuild(ctx, buildId);
    if (build.status !== 'built') fail('THEME_CODE_NOT_BUILT', 'Cette construction a échoué : rien à prévisualiser.');
    return this.reference(build);
  }

  private async decision(ctx: RequestContext): Promise<ThemeCodeDecision | null> {
    return this.connection.getRepository(ctx, ThemeCodeDecision).findOne({ where: { channelId: ctx.channelId }, order: { id: 'DESC' }, relations: ['build'] });
  }

  /** The code the channel would publish now: the latest decision, if it is an approval. */
  async active(ctx: RequestContext): Promise<ThemeCodeRef | null> {
    const decision = await this.decision(ctx);
    return decision?.kind === 'approved' && decision.build ? this.reference(decision.build) : null;
  }

  /** Approval of one exact content: the digests the approver saw must be those of the build. */
  async approve(ctx: RequestContext, input: { buildId: ID; sourceDigest: string; bundleDigest: string }) {
    this.authorize(ctx, approveThemeCode);
    await this.requireSandbox();
    await this.connection.withTransaction(ctx, async tx => {
      const build = await this.findBuild(tx, input.buildId);
      if (build.status !== 'built') fail('THEME_CODE_NOT_BUILT', 'Cette construction a échoué : elle ne peut pas être approuvée.');
      const reference = this.reference(build);
      if (reference.sourceDigest !== input.sourceDigest || reference.bundleDigest !== input.bundleDigest) {
        fail('TARGET_VERSION_CHANGED', 'Le contenu approuvé n’est pas celui de cette construction. Rechargez la proposition.');
      }
      const version = await this.connection.getRepository(tx, ThemeCodeVersion).findOneOrFail({ where: { proposalId: build.proposalId, version: build.version } });
      if (version.sourceDigest !== build.sourceDigest || sourceDigest(version.files) !== build.sourceDigest) fail('THEME_CODE_CORRUPT', 'Les sources ne correspondent plus à cette construction.');
      await this.connection.getRepository(tx, ThemeCodeDecision).insert(new ThemeCodeDecision({
        channelId: tx.channelId, kind: 'approved', buildId: build.id, sourceDigest: build.sourceDigest, bundleDigest: build.bundleDigest, actorId: String(tx.activeUserId),
      }));
    });
    return this.state(ctx);
  }

  /** Back to the built-in theme at the next artifact. Always allowed, even when free code is disabled. */
  async withdraw(ctx: RequestContext) {
    this.authorize(ctx, approveThemeCode);
    if ((await this.decision(ctx))?.kind !== 'approved') fail('THEME_CODE_NOT_FOUND', 'Aucun code de thème n’est approuvé pour ce canal.');
    await this.connection.getRepository(ctx, ThemeCodeDecision).insert(new ThemeCodeDecision({ channelId: ctx.channelId, kind: 'withdrawn', actorId: String(ctx.activeUserId) }));
    return this.state(ctx);
  }

  async state(ctx: RequestContext) {
    this.authorize(ctx, readContent);
    const decision = await this.decision(ctx);
    const proposals = await this.connection.getRepository(ctx, ThemeCodeProposal).find({ where: { channelId: ctx.channelId }, order: { id: 'DESC' }, take: 50 });
    return {
      capability: await this.capability(), proposals,
      approved: decision?.kind === 'approved' && decision.build ? { buildId: decision.buildId, proposalId: decision.build.proposalId, version: decision.build.version,
        sourceDigest: decision.sourceDigest, bundleDigest: decision.bundleDigest, actorId: decision.actorId, decidedAt: decision.createdAt } : null,
    };
  }

  async detail(ctx: RequestContext, id: ID) {
    this.authorize(ctx, readContent);
    const proposal = await this.proposal(ctx, id);
    const versions = await this.connection.getRepository(ctx, ThemeCodeVersion).find({ where: { proposalId: proposal.id }, order: { version: 'DESC' }, take: 20 });
    const builds = await this.connection.getRepository(ctx, ThemeCodeBuild).find({ where: { proposalId: proposal.id, channelId: ctx.channelId }, order: { id: 'DESC' }, take: 40 });
    return { ...proposal, versions: versions.map(version => ({
      version: version.version, files: version.files, sourceDigest: version.sourceDigest, authorId: version.authorId, createdAt: version.createdAt,
      builds: builds.filter(build => build.version === version.version).map(build => this.buildView(build)),
    })) };
  }
}
