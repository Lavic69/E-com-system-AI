import { Channel, DeepPartial, EntityId, ID, VendureEntity } from '@vendure/core';
import { Check, Column, Entity, ForeignKey, ManyToOne, Unique } from 'typeorm';
import type { SiteDocument, SiteIssue, SiteKind } from './site-document';

/** Navigation, blog article, media or theme settings of a channel. Same lifecycle as an S11 page:
 * immutable versions, a revision for conflict detection and an editing lease with a fencing token. */
@Entity()
@Unique('site_entry_channelId_kind_handle_key', ['channelId', 'kind', 'handle'])
@Check('site_entry_kind_check', '"kind" IN (\'navigation\',\'article\',\'media\',\'theme\')')
@Check('site_entry_revision_check', '"revision" > 0')
@Check('site_entry_headVersion_check', '"headVersion" > 0')
@Check('site_entry_fencingToken_check', '"fencingToken" >= 0')
export class SiteEntry extends VendureEntity {
  constructor(input?: DeepPartial<SiteEntry>) { super(); Object.assign(this, input); }
  @ManyToOne(() => Channel, { onDelete: 'RESTRICT' }) channel!: Channel;
  @EntityId() channelId!: ID;
  @Column({ type: 'varchar' }) kind!: SiteKind;
  @Column() handle!: string;
  @Column() title!: string;
  @Column({ default: 1 }) revision!: number;
  @Column({ default: 1 }) headVersion!: number;
  @Column({ default: 0 }) fencingToken!: number;
  @Column({ type: 'varchar', nullable: true }) leaseHolder!: string | null;
  @Column({ type: 'timestamptz', nullable: true }) acquiredAt!: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) expiresAt!: Date | null;
}

@Entity()
@Unique('site_entry_version_entryId_version_key', ['entryId', 'version'])
@Check('site_entry_version_version_check', '"version" > 0')
@Check('site_entry_version_state_check', '"state" IN (\'draft\',\'validated\')')
@Check('site_entry_version_parent_check', '("version" = 1 AND "parentVersion" IS NULL) OR ("version" > 1 AND "parentVersion" = "version" - 1)')
@Check('site_entry_version_validated_check', '("state" = \'draft\' AND "validatedAt" IS NULL) OR ("state" = \'validated\' AND "validatedAt" IS NOT NULL)')
@ForeignKey(() => SiteEntryVersion, ['entryId', 'parentVersion'], ['entryId', 'version'], { name: 'site_entry_version_parent_fkey' })
export class SiteEntryVersion extends VendureEntity {
  constructor(input?: DeepPartial<SiteEntryVersion>) { super(); Object.assign(this, input); }
  @ManyToOne(() => SiteEntry, { onDelete: 'RESTRICT' }) entry!: SiteEntry;
  @EntityId() entryId!: ID;
  @Column() version!: number;
  @Column({ type: 'integer', nullable: true }) parentVersion!: number | null;
  @Column({ type: 'varchar' }) state!: 'draft' | 'validated';
  @Column({ type: 'jsonb' }) document!: SiteDocument;
  @Column() contentDigest!: string;
  /** Document schema, declared by the theme that renders it (`site-<kind>-1`). */
  @Column() schema!: string;
  @Column({ type: 'timestamptz', nullable: true }) validatedAt!: Date | null;
  /** Non-blocking findings at save time (missing translations of a draft). */
  @Column({ type: 'jsonb' }) warnings!: SiteIssue[];
  @Column() authorId!: string;
}

@Entity()
export class SiteLeaseEvent extends VendureEntity {
  constructor(input?: DeepPartial<SiteLeaseEvent>) { super(); Object.assign(this, input); }
  @ManyToOne(() => SiteEntry, { onDelete: 'RESTRICT' }) entry!: SiteEntry;
  @EntityId() entryId!: ID;
  @Column() kind!: string;
  @Column() fencingToken!: number;
  @Column() actorId!: string;
}
