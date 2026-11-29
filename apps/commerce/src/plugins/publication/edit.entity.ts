import { Channel, DeepPartial, EntityId, ID, VendureEntity } from '@vendure/core';
import { Check, Column, Entity, ManyToOne, Unique } from 'typeorm';
import { ContentPage } from '../content/content.entity';
import type { PageDocument } from '../content/document';
import type { PageDiff } from './edit-diff';
import type { PageEditProviderInfo } from './edit-provider';

export type ProposalState = 'proposed' | 'approved' | 'applied' | 'refused' | 'superseded';

/**
 * A page edit proposed from a merchant's request. What was proposed (request, base version, document, diff,
 * provider, digest) is frozen by a trigger; only the state of its approval and application moves.
 */
@Entity()
@Unique('page_edit_proposal_pageId_sequence_key', ['pageId', 'sequence'])
@Check('page_edit_proposal_state_check', '"state" IN (\'proposed\',\'approved\',\'applied\',\'refused\',\'superseded\')')
@Check('page_edit_proposal_sequence_check', '"sequence" > 0')
export class PageEditProposal extends VendureEntity {
  constructor(input?: DeepPartial<PageEditProposal>) { super(); Object.assign(this, input); }
  @ManyToOne(() => Channel, { onDelete: 'RESTRICT' }) channel!: Channel;
  @EntityId() channelId!: ID;
  @ManyToOne(() => ContentPage, { onDelete: 'RESTRICT' }) page!: ContentPage;
  @EntityId() pageId!: ID;
  /** Proposal number for this page: 1, 2, 3… */
  @Column() sequence!: number;
  @Column() languageCode!: string;
  @Column({ type: 'text' }) instruction!: string;
  /** Page revision and latest version the proposal was computed from. */
  @Column() baseRevision!: number;
  @Column() baseHeadVersion!: number;
  @Column() baseDigest!: string;
  @Column({ type: 'jsonb' }) document!: PageDocument;
  @Column() proposedDigest!: string;
  @Column({ type: 'jsonb' }) diff!: PageDiff;
  @Column({ type: 'jsonb' }) explanation!: string[];
  @Column({ type: 'jsonb' }) unrecognized!: string[];
  @Column({ type: 'jsonb' }) provider!: PageEditProviderInfo;
  /** Digest of everything above: what an approval designates. */
  @Column() digest!: string;
  @Column() authorId!: string;
  @Column({ type: 'varchar', default: 'proposed' }) state!: ProposalState;
  /** S12 action that applies the proposal, its last known state and the approval reference. */
  @Column({ type: 'varchar', nullable: true }) actionId!: string | null;
  @Column({ type: 'varchar', nullable: true }) actionState!: string | null;
  @Column({ type: 'varchar', nullable: true }) approvalRef!: string | null;
  @Column({ type: 'varchar', nullable: true }) approvedBy!: string | null;
  @Column({ type: 'timestamptz', nullable: true }) approvedAt!: Date | null;
  /** Edit lease taken for the application, released afterwards when the proposal took it. */
  @Column({ type: 'integer', nullable: true }) leaseToken!: number | null;
  @Column({ default: false }) leaseTaken!: boolean;
  @Column({ type: 'integer', nullable: true }) appliedVersion!: number | null;
  @Column({ type: 'varchar', nullable: true }) evidenceRef!: string | null;
  @Column({ type: 'varchar', nullable: true }) errorCode!: string | null;
  @Column({ type: 'timestamptz', nullable: true }) settledAt!: Date | null;
}
