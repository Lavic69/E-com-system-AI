import { DeepPartial, VendureEntity } from '@vendure/core';
import { Column, Entity, Index } from 'typeorm';

export type ReservationState = 'held' | 'payment_pending' | 'uncertain' | 'confirmed' | 'expired' | 'released';
/** États qui retiennent le stock sans issue connue : une seule retenue de ce type par commande. */
export const ACTIVE_RESERVATION_STATES: ReservationState[] = ['held', 'payment_pending', 'uncertain'];
export interface ReservationLine {
  orderLineId: string;
  productVariantId: string;
  quantity: number;
  allocations: Array<{ allocationId: string; stockLocationId: string; quantity: number }>;
}

/**
 * Durée et issue d'une retenue de stock. Les quantités restent dans les niveaux de stock
 * Vendure : cette ligne référence les allocations natives, elle ne compte rien une seconde fois.
 */
@Entity()
@Index('UQ_checkout_reservation_active_order', ['orderId'], { unique: true, where: `"state" IN ('held', 'payment_pending', 'uncertain')` })
@Index('IDX_checkout_reservation_due', ['state', 'expiresAt'])
export class CheckoutReservation extends VendureEntity {
  constructor(input?: DeepPartial<CheckoutReservation>) { super(); Object.assign(this, input); }
  @Column({ type: 'varchar', length: 64 }) channelId!: string;
  @Column({ type: 'varchar', length: 64 }) orderId!: string;
  @Column({ type: 'varchar', length: 64 }) orderCode!: string;
  @Column({ type: 'varchar', length: 16 }) state!: ReservationState;
  @Column({ type: 'varchar', length: 71 }) fingerprint!: string;
  @Column({ type: 'varchar', length: 3 }) currencyCode!: string;
  @Column({ type: 'int' }) totalMinor!: number;
  @Column({ type: 'simple-json' }) lines!: ReservationLine[];
  @Column({ type: 'timestamptz' }) expiresAt!: Date;
  @Column({ type: 'timestamptz', nullable: true }) resolvedAt!: Date | null;
  @Column({ type: 'varchar', length: 32, nullable: true }) resolution!: string | null;
  /** Tentative de paiement en cours ou dernière tentative close ; `null` tant qu'aucun appel n'a été préparé. */
  @Column({ type: 'varchar', length: 64, nullable: true }) paymentAttemptId!: string | null;
}
