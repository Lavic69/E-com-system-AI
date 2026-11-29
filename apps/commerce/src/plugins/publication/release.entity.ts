import { Channel, DeepPartial, EntityId, ID, VendureEntity } from '@vendure/core';
import { Check, Column, Entity, ManyToOne, Unique } from 'typeorm';

/** Built and verified snapshot of a channel's site. Immutable: the manifest text is what the digest covers. */
@Entity()
@Unique('site_artifact_channelId_digest_key', ['channelId', 'digest'])
export class SiteArtifact extends VendureEntity {
  constructor(input?: DeepPartial<SiteArtifact>) { super(); Object.assign(this, input); }
  @ManyToOne(() => Channel, { onDelete: 'RESTRICT' }) channel!: Channel;
  @EntityId() channelId!: ID;
  /** `sha256:<hex>` of `manifest`, byte for byte. */
  @Column() digest!: string;
  /** Digest of the selected content versions; compared with the live selection before the switch. */
  @Column() selectionDigest!: string;
  @Column() themeVersion!: string;
  @Column({ type: 'text' }) manifest!: string;
  @Column() routeCount!: number;
  @Column({ type: 'jsonb' }) verificationRefs!: string[];
  @Column() builtBy!: string;
}

/** One switch of the published pointer (publication or rollback). Append-only: history is never rewritten. */
@Entity()
@Unique('site_publication_channelId_revision_key', ['channelId', 'revision'])
@Check('site_publication_kind_check', '"kind" IN (\'publish\',\'rollback\')')
@Check('site_publication_revision_check', '"revision" > 0')
export class SitePublication extends VendureEntity {
  constructor(input?: DeepPartial<SitePublication>) { super(); Object.assign(this, input); }
  @ManyToOne(() => Channel, { onDelete: 'RESTRICT' }) channel!: Channel;
  @EntityId() channelId!: ID;
  /** Pointer revision set by this switch. */
  @Column() revision!: number;
  @Column({ type: 'varchar' }) kind!: 'publish' | 'rollback';
  @ManyToOne(() => SiteArtifact, { onDelete: 'RESTRICT' }) artifact!: SiteArtifact;
  @EntityId() artifactId!: ID;
  @Column({ type: 'integer', nullable: true }) previousPublicationId!: number | null;
  /** For a rollback: the earlier publication whose artifact is served again. */
  @Column({ type: 'integer', nullable: true }) restoresPublicationId!: number | null;
  @Column() actorId!: string;
  @Column({ type: 'timestamptz' }) publishedAt!: Date;
  /** S02 `Publication` contract document, validated before the switch. */
  @Column({ type: 'jsonb' }) document!: object;
  /** What was verified before the switch. */
  @Column({ type: 'jsonb' }) evidence!: object;
}

/** The published pointer of a channel and its publication lease. Moved by revision comparison only. */
@Entity()
@Unique('site_publication_pointer_channelId_key', ['channelId'])
@Check('site_publication_pointer_revision_check', '"revision" >= 0')
@Check('site_publication_pointer_state_check', '("revision" = 0 AND "publicationId" IS NULL) OR ("revision" > 0 AND "publicationId" IS NOT NULL)')
export class SitePublicationPointer extends VendureEntity {
  constructor(input?: DeepPartial<SitePublicationPointer>) { super(); Object.assign(this, input); }
  @ManyToOne(() => Channel, { onDelete: 'RESTRICT' }) channel!: Channel;
  @EntityId() channelId!: ID;
  @Column({ default: 0 }) revision!: number;
  @ManyToOne(() => SitePublication, { onDelete: 'RESTRICT', nullable: true }) publication!: SitePublication | null;
  @EntityId({ nullable: true }) publicationId!: ID | null;
  @Column({ default: 0 }) fencingToken!: number;
  @Column({ type: 'varchar', nullable: true }) leaseHolder!: string | null;
  @Column({ type: 'timestamptz', nullable: true }) acquiredAt!: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) expiresAt!: Date | null;
}

@Entity()
export class SitePublicationLeaseEvent extends VendureEntity {
  constructor(input?: DeepPartial<SitePublicationLeaseEvent>) { super(); Object.assign(this, input); }
  @ManyToOne(() => Channel, { onDelete: 'RESTRICT' }) channel!: Channel;
  @EntityId() channelId!: ID;
  @Column() kind!: string;
  @Column() fencingToken!: number;
  @Column() actorId!: string;
}
