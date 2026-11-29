import { DeepPartial, VendureEntity } from '@vendure/core';
import { Column, Entity, Index } from 'typeorm';

export type NotificationState = 'queued' | 'dispatched' | 'sent' | 'uncertain';

/**
 * Message transactionnel à remettre une seule fois. La ligne est écrite dans la transaction qui
 * confirme la commande ; l'envoi suit hors transaction avec une clé et un contenu figés.
 */
@Entity()
@Index('UQ_checkout_notification_order_kind', ['orderId', 'kind'], { unique: true })
@Index('IDX_checkout_notification_due', ['state', 'leaseUntil'])
export class CheckoutNotification extends VendureEntity {
  constructor(input?: DeepPartial<CheckoutNotification>) { super(); Object.assign(this, input); }
  @Column({ type: 'varchar', length: 64 }) channelId!: string;
  @Column({ type: 'varchar', length: 64 }) orderId!: string;
  @Column({ type: 'varchar', length: 64 }) orderCode!: string;
  @Column({ type: 'varchar', length: 32 }) kind!: string;
  @Column({ type: 'varchar', length: 160 }) connectionId!: string;
  @Index({ unique: true }) @Column({ type: 'varchar', length: 160 }) idempotencyKey!: string;
  @Column({ type: 'varchar', length: 71 }) requestDigest!: string;
  @Column({ type: 'simple-json' }) payload!: Record<string, unknown>;
  @Column({ type: 'varchar', length: 16 }) state!: NotificationState;
  @Column({ type: 'int', default: 0 }) attempts!: number;
  /** Renseignée avant la première transmission : au-delà, une reprise recherche avant tout nouvel envoi. */
  @Column({ type: 'timestamptz', nullable: true }) dispatchedAt!: Date | null;
  @Column({ type: 'varchar', length: 64, nullable: true }) leaseToken!: string | null;
  @Column({ type: 'timestamptz', nullable: true }) leaseUntil!: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) sentAt!: Date | null;
  @Column({ type: 'varchar', length: 160, nullable: true }) providerRequestId!: string | null;
  @Column({ type: 'varchar', length: 160, nullable: true }) evidenceRef!: string | null;
  @Column({ type: 'varchar', length: 64, nullable: true }) errorCode!: string | null;
}
