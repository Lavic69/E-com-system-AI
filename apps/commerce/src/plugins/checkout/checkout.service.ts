import { Inject, Injectable, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import {
  ActiveOrderService, Channel, I18nError, ID, InternalServerError, isGraphQlErrorResult, Logger, LogLevel, Order,
  OrderService, OrderState, ProcessContext, ProductVariant, ProductVariantService, RequestContext, RequestContextService,
  StockMovementService, TransactionalConnection, GlobalSettingsService,
} from '@vendure/core';
import { GlobalFlag } from '@vendure/common/lib/generated-types';
import { EntityManager, In, LessThanOrEqual } from 'typeorm';
import type { Transport } from '../operations/types';
import { ACTIVE_RESERVATION_STATES, CheckoutReservation, ReservationLine } from './checkout-reservation.entity';
import type { PaymentProvider } from './payment-provider';
import { buildQuote, CheckoutQuote, orderFingerprint, SUPPORTED_CURRENCIES } from './quote';

export const CHECKOUT_OPTIONS = Symbol('CHECKOUT_OPTIONS');
export interface CheckoutOptions {
  /** Durée d'une retenue de stock avant libération, en millisecondes. */
  reservationTtlMs: number;
  /** Cadence de libération des retenues échues par l'API. 0 : aucun minuteur, appel explicite seulement. */
  sweepIntervalMs: number;
  /** Prestataire de paiement. Absent : `payCheckout` est refusé, le reste du checkout fonctionne. */
  payment?: {
    provider: PaymentProvider;
    /** Durée pendant laquelle un appel en vol appartient au processus qui l'a lancé. Doit dépasser le délai du prestataire. */
    leaseMs?: number;
    /** Cadence de rapprochement d'une tentative dont l'issue reste inconnue. */
    reconcileAfterMs?: number;
  };
  /** Transport S12 de la confirmation de commande. Absent : la commande est confirmée sans message. */
  confirmation?: {
    transport: Transport;
    connectionId: string;
    accountId: string;
    leaseMs?: number;
    /**
     * Vrai seulement si le connecteur garantit idempotence et recherche sur la clé : une recherche
     * sans résultat autorise alors un renvoi avec la même clé. Sinon l'envoi reste incertain.
     */
    resendWhenAbsent?: boolean;
  };
}
/** Règlement rapproché en cours d'enregistrement, lié à la transaction qui le porte. */
export interface SettlementGrant { manager: EntityManager; attemptId: string; amountMinor: number; providerPaymentId: string; languageCode: string }
export interface DeclaredContext { currencyCode: string; languageCode: string; countryCode: string }

/** Refus métier : le message et `extensions.code` portent le même code stable. */
export class CheckoutRefusal extends I18nError {
  constructor(code: string) { super(code, {}, code, LogLevel.Info); }
}
const refuse = (code: string): never => { throw new CheckoutRefusal(code); };
const loggerCtx = 'CheckoutPlugin';
const PAID: OrderState[] = ['PaymentAuthorized', 'PaymentSettled'];

@Injectable()
export class CheckoutService implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer?: NodeJS.Timeout;
  private sweeping = false;
  private settlements = new Map<string, SettlementGrant>();

  constructor(
    private connection: TransactionalConnection,
    private orders: OrderService,
    private activeOrders: ActiveOrderService,
    private variants: ProductVariantService,
    private stockMovements: StockMovementService,
    private globalSettings: GlobalSettingsService,
    private contexts: RequestContextService,
    private processContext: ProcessContext,
    @Inject(CHECKOUT_OPTIONS) private options: CheckoutOptions,
  ) {}

  onApplicationBootstrap() {
    if (!this.processContext.isServer || this.options.sweepIntervalMs <= 0) return;
    this.timer = setInterval(() => {
      void this.expireDue().catch(error => Logger.error(`Libération des retenues échues en échec : ${error.message}`, loggerCtx));
    }, this.options.sweepIntervalMs);
    this.timer.unref();
  }
  onApplicationShutdown() { if (this.timer) clearInterval(this.timer); }

  // ---------------------------------------------------------------- devis

  /** Devis de la commande active, recalculé par le moteur tant que le panier est modifiable. */
  async quote(ctx: RequestContext, declared: DeclaredContext): Promise<CheckoutQuote> {
    return this.connection.withTransaction(ctx, async tx => (await this.quotedOrder(tx, declared)).quote);
  }

  private async quotedOrder(ctx: RequestContext, declared: DeclaredContext) {
    const active = await this.activeOrders.getActiveOrder(ctx, undefined);
    let order = active && await this.orders.findOne(ctx, active.id);
    if (!order) return refuse('CHECKOUT_NO_ACTIVE_ORDER');
    if (!order.lines.length || !order.customer || !order.shippingLines?.length) refuse('CHECKOUT_INCOMPLETE');
    const refusal = await this.contextRefusal(ctx, order, declared);
    if (refusal) refuse(refusal);
    if (order.state === 'AddingItems') order = await this.orders.applyPriceAdjustments(ctx, order, order.lines);
    return { order, quote: buildQuote(order, String(ctx.channelId), declared.languageCode) };
  }

  /**
   * Cohérence marché/devise. Le marché est le canal : ses devises, ses langues et les pays de sa
   * zone de livraison. `declared` est ce que le client croit afficher ; sans lui (transition
   * native), seules les données de la commande sont contrôlées.
   */
  private async contextRefusal(ctx: RequestContext, order: Order, declared?: DeclaredContext): Promise<string | undefined> {
    const channel = await this.connection.getRepository(ctx, Channel).findOneOrFail({
      where: { id: ctx.channelId }, relations: { defaultShippingZone: { members: true } },
    });
    const currencies = channel.availableCurrencyCodes.map(String).filter(code => SUPPORTED_CURRENCIES.includes(code));
    if (!currencies.includes(order.currencyCode) || String(ctx.currencyCode) !== order.currencyCode) return 'CHECKOUT_CURRENCY_MISMATCH';
    const country = order.shippingAddress?.countryCode;
    if (!country) return 'CHECKOUT_ADDRESS_REQUIRED';
    const countries = (channel.defaultShippingZone?.members ?? []).filter(member => member.enabled).map(member => member.code);
    if (!countries.includes(country)) return 'CHECKOUT_MARKET_MISMATCH';
    if (!declared) return;
    if (declared.currencyCode !== order.currencyCode) return 'CHECKOUT_CURRENCY_MISMATCH';
    if (!channel.availableLanguageCodes.map(String).includes(declared.languageCode)) return 'CHECKOUT_LANGUAGE_MISMATCH';
    if (declared.countryCode !== country) return 'CHECKOUT_MARKET_MISMATCH';
  }

  // ---------------------------------------------------------------- réservation

  /**
   * Confirme le devis et retient le stock : la transition native vers `ArrangingPayment` verrouille
   * les niveaux, relit le disponible et alloue dans la transaction de l'appelant. Répéter l'appel
   * avec la même empreinte rend la retenue existante.
   */
  async reserve(ctx: RequestContext, declared: DeclaredContext, fingerprint: string): Promise<CheckoutReservation> {
    const { order, quote } = await this.quotedOrder(ctx, declared);
    if (quote.fingerprint !== fingerprint) refuse('CHECKOUT_QUOTE_CHANGED');
    if (order.state === 'ArrangingPayment') {
      const held = await this.currentReservation(ctx, order.id);
      if (held?.fingerprint === fingerprint) return held;
    }
    if (order.state !== 'AddingItems') refuse('CHECKOUT_ORDER_STATE');
    const result = await this.orders.transitionToState(ctx, order.id, 'ArrangingPayment');
    if (isGraphQlErrorResult(result)) {
      for (const line of order.lines) {
        if (line.quantity > await this.variants.getSaleableStockLevel(ctx, line.productVariant)) refuse('CHECKOUT_STOCK_UNAVAILABLE');
      }
      Logger.info(`Réservation refusée pour ${order.code} : ${result.transitionError}`, loggerCtx);
      return refuse(result.transitionError.startsWith('CHECKOUT_') ? result.transitionError : 'CHECKOUT_RESERVATION_REFUSED');
    }
    const reservation = await this.currentReservation(ctx, order.id);
    // Le moteur a recalculé pendant la transition : un prix changé entre-temps annule tout.
    if (reservation?.fingerprint !== fingerprint) refuse('CHECKOUT_QUOTE_CHANGED');
    return reservation!;
  }

  async activeReservation(ctx: RequestContext) {
    const active = await this.activeOrders.getActiveOrder(ctx, undefined);
    const order = active && await this.orders.findOne(ctx, active.id);
    const reservation = order && await this.currentReservation(ctx, order.id);
    return reservation ? { ...reservation, quoteCurrent: reservation.fingerprint === orderFingerprint(order!, String(ctx.channelId)) } : null;
  }

  list(ctx: RequestContext, args: { state?: string; orderId?: ID; take?: number }) {
    return this.connection.getRepository(ctx, CheckoutReservation).find({
      where: { channelId: String(ctx.channelId), ...(args.state ? { state: args.state as CheckoutReservation['state'] } : {}),
        ...(args.orderId ? { orderId: String(args.orderId) } : {}) },
      order: { id: 'DESC' }, take: Math.min(Math.max(args.take ?? 50, 1), 100),
    });
  }

  /** Retenue qui immobilise le stock de la commande : tenue, en paiement ou d'issue inconnue. */
  currentReservation(ctx: RequestContext, orderId: ID, lock = false) {
    return this.connection.getRepository(ctx, CheckoutReservation).findOne({
      where: { orderId: String(orderId), state: In(ACTIVE_RESERVATION_STATES) }, ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
  }

  /**
   * Ouvre, le temps d'un enregistrement, le droit de créer le paiement Vendure d'un règlement
   * rapproché. Le droit ne vaut que dans la transaction qui l'a demandé.
   */
  async withSettlement<T>(orderId: ID, grant: SettlementGrant, work: () => Promise<T>): Promise<T> {
    this.settlements.set(String(orderId), grant);
    try { return await work(); } finally { this.settlements.delete(String(orderId)); }
  }
  settlementGrant(ctx: RequestContext, orderId: ID): SettlementGrant | undefined {
    const grant = this.settlements.get(String(orderId));
    return grant && this.connection.getRepository(ctx, Order).manager === grant.manager ? grant : undefined;
  }

  // ---------------------------------------------------------------- transitions natives

  /**
   * Garde de toute entrée ou sortie de `ArrangingPayment`, quel que soit l'appelant (Shop API,
   * Admin API, commande brouillon, expiration). Verrouille la commande, puis sa retenue.
   */
  async guardTransition(ctx: RequestContext, from: OrderState, to: OrderState, order: Order): Promise<string | void> {
    if (from !== 'ArrangingPayment' && to !== 'ArrangingPayment') return;
    const locked = await this.connection.getRepository(ctx, Order).createQueryBuilder('order')
      .select('order.state', 'state').where('order.id = :id', { id: order.id }).setLock('pessimistic_write').getRawOne();
    if (locked?.state !== from) return 'CHECKOUT_ORDER_CHANGED';
    if (to === 'ArrangingPayment') {
      if (await this.currentReservation(ctx, order.id)) return 'CHECKOUT_ALREADY_RESERVED';
      return this.contextRefusal(ctx, order);
    }
    const reservation = await this.currentReservation(ctx, order.id, true);
    // Tentative de paiement en cours ou d'issue inconnue : seule son issue rapprochée fait sortir la
    // commande. Ni retour au panier, ni annulation, ni autre moyen de paiement ne libère ce stock.
    if (reservation && reservation.state !== 'held' && !(PAID.includes(to) && this.settlementGrant(ctx, order.id))) return 'CHECKOUT_PAYMENT_IN_PROGRESS';
    if (PAID.includes(to)) {
      if (!reservation) return 'CHECKOUT_RESERVATION_MISSING';
      if (reservation.fingerprint !== orderFingerprint(order, reservation.channelId)) return 'CHECKOUT_QUOTE_CHANGED';
    }
  }

  /**
   * Avant tout appel de paiement : la commande doit porter une retenue tenue, non échue, prise sur
   * le devis encore en vigueur. Rend le code du refus, ou rien.
   */
  async paymentRefusal(ctx: RequestContext, order: Order): Promise<string | undefined> {
    if (this.settlementGrant(ctx, order.id)) return;
    const reservation = await this.currentReservation(ctx, order.id);
    if (!reservation) return 'CHECKOUT_RESERVATION_MISSING';
    if (reservation.state !== 'held') return 'CHECKOUT_PAYMENT_IN_PROGRESS';
    if (reservation.expiresAt <= new Date()) return 'CHECKOUT_RESERVATION_EXPIRED';
    if (reservation.fingerprint !== orderFingerprint(order, reservation.channelId)) return 'CHECKOUT_QUOTE_CHANGED';
  }

  /** Après les effets natifs de la transition, dans la même transaction. */
  async recordTransition(ctx: RequestContext, from: OrderState, to: OrderState, order: Order): Promise<void> {
    if (to === 'ArrangingPayment') return this.hold(ctx, order);
    if (from !== 'ArrangingPayment') return;
    const reservation = await this.currentReservation(ctx, order.id);
    if (!reservation) return;
    const now = new Date();
    if (PAID.includes(to)) {
      // L'allocation reste en place jusqu'à la préparation ; elle n'est pas créée une seconde fois.
      Object.assign(reservation, { state: 'confirmed', resolution: 'payment', resolvedAt: now });
    } else {
      await this.releaseStock(ctx, reservation);
      const expired = to === 'AddingItems' && reservation.expiresAt <= now;
      Object.assign(reservation, {
        state: expired ? 'expired' : 'released', resolvedAt: now,
        resolution: expired ? 'expired' : to === 'Cancelled' ? 'cancelled' : 'returned_to_cart',
      });
    }
    await this.connection.getRepository(ctx, CheckoutReservation).save(reservation);
  }

  private async hold(ctx: RequestContext, order: Order) {
    const lineIds = order.lines.map(line => line.id);
    const allocations: Array<{ id: number; orderLineId: number; stockLocationId: number; quantity: number }> = lineIds.length
      ? await this.connection.getRepository(ctx, Order).manager.query(
        `SELECT "id", "orderLineId", "stockLocationId", "quantity" FROM "stock_movement" WHERE "discriminator" = 'Allocation' AND "orderLineId" = ANY($1) ORDER BY "id"`,
        [lineIds])
      : [];
    const trackedByDefault = (await this.globalSettings.getSettings(ctx)).trackInventory;
    const variants = await this.connection.getRepository(ctx, ProductVariant).find({
      where: { id: In(order.lines.map(line => line.productVariantId)) }, withDeleted: true, loadEagerRelations: false,
    });
    const lines: ReservationLine[] = order.lines.map(line => {
      const own = allocations.filter(item => String(item.orderLineId) === String(line.id));
      const variant = variants.find(item => String(item.id) === String(line.productVariantId));
      const tracked = variant?.trackInventory === GlobalFlag.TRUE || (variant?.trackInventory === GlobalFlag.INHERIT && trackedByDefault);
      // Le moteur plafonne une allocation au lieu d'échouer : une retenue partielle annule la transition.
      if (tracked && own.reduce((sum, item) => sum + item.quantity, 0) !== line.quantity) {
        throw new InternalServerError('CHECKOUT_ALLOCATION_INCOMPLETE');
      }
      return {
        orderLineId: String(line.id), productVariantId: String(line.productVariantId), quantity: line.quantity,
        allocations: own.map(item => ({ allocationId: String(item.id), stockLocationId: String(item.stockLocationId), quantity: item.quantity })),
      };
    });
    await this.connection.getRepository(ctx, CheckoutReservation).save(new CheckoutReservation({
      channelId: String(ctx.channelId), orderId: String(order.id), orderCode: order.code, state: 'held',
      fingerprint: orderFingerprint(order, String(ctx.channelId)), currencyCode: order.currencyCode, totalMinor: order.totalWithTax,
      lines, expiresAt: new Date(Date.now() + this.options.reservationTtlMs), resolvedAt: null, resolution: null, paymentAttemptId: null,
    }));
  }

  /**
   * Libère par les mouvements natifs, puis retire du registre les allocations et libérations de
   * cette retenue terminée : la commande n'a jamais été payée, la retenue en garde la trace, et
   * une ligne de panier doit pouvoir être supprimée ou réallouée sans mouvement périmé.
   */
  private async releaseStock(ctx: RequestContext, reservation: CheckoutReservation) {
    const inputs = reservation.lines
      .map(line => ({ orderLineId: line.orderLineId, quantity: line.allocations.reduce((sum, item) => sum + item.quantity, 0) }))
      .filter(line => line.quantity > 0);
    if (!inputs.length) return;
    await this.stockMovements.createReleasesForOrderLines(ctx, inputs);
    await this.connection.getRepository(ctx, Order).manager.query(
      `DELETE FROM "stock_movement" WHERE "discriminator" IN ('Allocation', 'Release') AND "orderLineId" = ANY($1)`,
      [inputs.map(line => Number(line.orderLineId))]);
  }

  // ---------------------------------------------------------------- expiration

  /**
   * Ramène au panier les commandes dont la retenue est échue ; la libération suit le même chemin
   * qu'un retour volontaire. Sûr à lancer en parallèle et à reprendre après interruption.
   */
  async expireDue(limit = 100): Promise<number> {
    if (this.sweeping) return 0;
    this.sweeping = true;
    try {
      const due = await this.connection.rawConnection.getRepository(CheckoutReservation).find({
        where: { state: 'held', expiresAt: LessThanOrEqual(new Date()) }, order: { expiresAt: 'ASC' }, take: limit,
      });
      let expired = 0;
      for (const candidate of due) {
        try { if (await this.expireOne(candidate)) expired++; }
        catch (error) { Logger.error(`Retenue ${candidate.id} non libérée : ${(error as Error).message}`, loggerCtx); }
      }
      return expired;
    } finally { this.sweeping = false; }
  }

  private async expireOne(candidate: CheckoutReservation): Promise<boolean> {
    const { token } = await this.connection.rawConnection.getRepository(Channel).findOneByOrFail({ id: candidate.channelId });
    // Par le jeton : le contexte reçoit le canal complet (zones de taxe et de livraison) du service natif.
    const ctx = await this.contexts.create({ apiType: 'admin', channelOrToken: token });
    return this.connection.withTransaction(ctx, async tx => {
      // Même ordre de verrouillage que la garde : la commande, puis la retenue.
      await this.connection.getRepository(tx, Order).createQueryBuilder('order')
        .select('order.id').where('order.id = :id', { id: candidate.orderId }).setLock('pessimistic_write').getRawOne();
      const reservation = await this.connection.getRepository(tx, CheckoutReservation).findOne({
        where: { id: candidate.id }, lock: { mode: 'pessimistic_write' },
      });
      if (reservation?.state !== 'held' || reservation.expiresAt > new Date()) return false;
      const result = await this.orders.transitionToState(tx, reservation.orderId, 'AddingItems');
      if (isGraphQlErrorResult(result)) throw new Error(result.transitionError);
      return true;
    });
  }
}
