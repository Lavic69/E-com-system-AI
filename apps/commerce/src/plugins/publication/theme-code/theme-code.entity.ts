import { Channel, DeepPartial, EntityId, ID, VendureEntity } from '@vendure/core';
import { Check, Column, Entity, ManyToOne, Unique } from 'typeorm';
import type { BuildStatus, SandboxLimits, SourceFiles } from './sandbox';

/** Theme code proposed by a member or an agent for a channel. Its versions are immutable. */
@Entity()
@Check('theme_code_proposal_revision_check', '"revision" > 0')
@Check('theme_code_proposal_headVersion_check', '"headVersion" > 0')
export class ThemeCodeProposal extends VendureEntity {
  constructor(input?: DeepPartial<ThemeCodeProposal>) { super(); Object.assign(this, input); }
  @ManyToOne(() => Channel, { onDelete: 'RESTRICT' }) channel!: Channel;
  @EntityId() channelId!: ID;
  @Column() title!: string;
  @Column({ default: 1 }) revision!: number;
  @Column({ default: 1 }) headVersion!: number;
  @Column() createdBy!: string;
}

@Entity()
@Unique('theme_code_version_proposalId_version_key', ['proposalId', 'version'])
@Check('theme_code_version_version_check', '"version" > 0')
export class ThemeCodeVersion extends VendureEntity {
  constructor(input?: DeepPartial<ThemeCodeVersion>) { super(); Object.assign(this, input); }
  @ManyToOne(() => ThemeCodeProposal, { onDelete: 'RESTRICT' }) proposal!: ThemeCodeProposal;
  @EntityId() proposalId!: ID;
  @Column() version!: number;
  @Column({ type: 'jsonb' }) files!: SourceFiles;
  /** `sha256:<hex>` over the file names and contents, in a fixed order. */
  @Column() sourceDigest!: string;
  @Column() authorId!: string;
}

/** One run of a version in the sandbox: what it produced, or why it was stopped. Immutable. */
@Entity()
@Check('theme_code_build_bundle_check', '("status" = \'built\' AND "bundle" IS NOT NULL AND "bundleDigest" IS NOT NULL) OR ("status" <> \'built\' AND "bundle" IS NULL AND "bundleDigest" IS NULL)')
export class ThemeCodeBuild extends VendureEntity {
  constructor(input?: DeepPartial<ThemeCodeBuild>) { super(); Object.assign(this, input); }
  @ManyToOne(() => Channel, { onDelete: 'RESTRICT' }) channel!: Channel;
  @EntityId() channelId!: ID;
  @ManyToOne(() => ThemeCodeProposal, { onDelete: 'RESTRICT' }) proposal!: ThemeCodeProposal;
  @EntityId() proposalId!: ID;
  @Column() version!: number;
  @Column() sourceDigest!: string;
  @Column({ type: 'varchar' }) status!: BuildStatus;
  @Column({ type: 'text' }) message!: string;
  /** Canonical text of the validated inert bundle. */
  @Column({ type: 'text', nullable: true }) bundle!: string | null;
  @Column({ type: 'varchar', nullable: true }) bundleDigest!: string | null;
  @Column({ type: 'jsonb' }) report!: { durationMs: number; runtime: string; limits: SandboxLimits; log: string };
  @Column() builtBy!: string;
}

/** Approval of one exact build, or withdrawal of the approved code. Append-only: the latest row of a channel decides. */
@Entity()
@Check('theme_code_decision_kind_check', '("kind" = \'approved\' AND "buildId" IS NOT NULL) OR ("kind" = \'withdrawn\' AND "buildId" IS NULL)')
export class ThemeCodeDecision extends VendureEntity {
  constructor(input?: DeepPartial<ThemeCodeDecision>) { super(); Object.assign(this, input); }
  @ManyToOne(() => Channel, { onDelete: 'RESTRICT' }) channel!: Channel;
  @EntityId() channelId!: ID;
  @Column({ type: 'varchar' }) kind!: 'approved' | 'withdrawn';
  @ManyToOne(() => ThemeCodeBuild, { onDelete: 'RESTRICT', nullable: true }) build!: ThemeCodeBuild | null;
  @EntityId({ nullable: true }) buildId!: ID | null;
  /** What the approver saw: both digests are compared with the build before the row is written. */
  @Column({ type: 'varchar', nullable: true }) sourceDigest!: string | null;
  @Column({ type: 'varchar', nullable: true }) bundleDigest!: string | null;
  @Column() actorId!: string;
}
