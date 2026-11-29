import { DeepPartial, VendureEntity } from '@vendure/core';
import { Column, Entity, Index } from 'typeorm';

/** États du contrat `PaymentAttempt` (S02). `unknown` décrit notre connaissance, pas un état du prestataire. */
export type AttemptState = 'prepared' | 'submitted' | 'pending' | 'authorized' | 'settled' | 'declined' | 'cancel_pending' | 'cancelled' | 'unknown';
/** Issue encore possible : une seule tentative de ce type par commande, aucune nouvelle tentative payante à côté. */
export const OPEN_ATTEMPT_STATES: AttemptState[] = ['prepared', 'submitted', 'pending', 'cancel_pending', 'unknown'];

/** Demande figée transmise au prestataire : toute reprise réutilise la même clé et le même contenu. */
export interface PaymentRequest {
  orderCode: string;
  amountMinor: number;
  currencyCode: string;
  instrument: string;
}

/**
 * Connaissance d'un appel de paiement. Créée et validée avant toute transmission ; le paiement
 * Vendure n'existe qu'après un règlement rapproché (`vendurePaymentId`).
 */
@Entity()
@Index('UQ_checkout_payment_attempt_open_order', ['orderId'], { unique: true, where: `"state" IN ('prepared', 'submitted', 'pending', 'cancel_pending', 'unknown')` })
@Index('IDX_checkout_payment_attempt_due', ['state', 'nextCheckAt'])
export class CheckoutPaymentAttempt extends VendureEntity {
  constructor(input?: DeepPartial<CheckoutPaymentAttempt>) { super(); Object.assign(this, input); }
  @Column({ type: 'varchar', length: 64 }) channelId!: string;
  @Column({ type: 'varchar', length: 35 }) languageCode!: string;
  @Index() @Column({ type: 'varchar', length: 64 }) orderId!: string;
  @Column({ type: 'varchar', length: 64 }) orderCode!: string;
  @Column({ type: 'varchar', length: 64 }) reservationId!: string;
  @Column({ type: 'varchar', length: 128 }) methodCode!: string;
  @Column({ type: 'varchar', length: 160 }) connectionId!: string;
  @Index({ unique: true }) @Column({ type: 'varchar', length: 160 }) idempotencyKey!: string;
  @Column({ type: 'varchar', length: 71 }) requestDigest!: string;
  @Column({ type: 'simple-json' }) request!: PaymentRequest;
  @Column({ type: 'int' }) amountMinor!: number;
  @Column({ type: 'varchar', length: 3 }) currencyCode!: string;
  @Column({ type: 'varchar', length: 16 }) state!: AttemptState;
  /** Incrémentée à chaque changement enregistré ; séquence des événements `checkout.payment.updated`. */
  @Column({ type: 'int', default: 0 }) revision!: number;
  @Column({ type: 'varchar', length: 160, nullable: true }) providerPaymentId!: string | null;
  /** Dernière séquence du prestataire appliquée : une observation plus ancienne ne rétrograde rien. */
  @Column({ type: 'int', default: 0 }) providerSequence!: number;
  @Column({ type: 'varchar', length: 64, nullable: true }) vendurePaymentId!: string | null;
  /** Contradiction à traiter par une personne (règlement après libération, montant divergent). */
  @Column({ type: 'varchar', length: 64, nullable: true }) incident!: string | null;
  @Column({ type: 'varchar', length: 64, nullable: true }) errorCode!: string | null;
  @Column({ type: 'timestamptz', nullable: true }) submittedAt!: Date | null;
  /** Un appel est en vol dans un processus vivant jusqu'à cette date ; après, la reprise recherche d'abord. */
  @Column({ type: 'timestamptz', nullable: true }) leaseUntil!: Date | null;
  @Column({ type: 'timestamptz', nullable: true }) nextCheckAt!: Date | null;
  @Column({ type: 'int', default: 0 }) checks!: number;
  @Column({ type: 'timestamptz' }) observedAt!: Date;
  @Column({ type: 'simple-json' }) evidenceRefs!: string[];
}
