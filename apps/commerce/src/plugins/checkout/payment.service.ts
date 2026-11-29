import { Inject, Injectable, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import {
  ActiveOrderService, Channel, ID, isGraphQlErrorResult, Logger, Order, OrderService, PaymentMethodService, ProcessContext,
  RequestContext, RequestContextService, TransactionalConnection,
} from '@vendure/core';
import { randomUUID } from 'node:crypto';
import { In } from 'typeorm';
import { digest } from '../operations/canonical';
import type { Connection, Event } from '../operations/contracts';
import { appendEvent, receiveEvent } from '../operations/journal';
import { OperationsService } from '../operations/operations.service';
import type { Consumer } from '../operations/types';
import { CheckoutNotification } from './checkout-notification.entity';
import { ACTIVE_RESERVATION_STATES, CheckoutReservation, ReservationState } from './checkout-reservation.entity';
import { CHECKOUT_OPTIONS, CheckoutOptions, CheckoutRefusal, CheckoutService } from './checkout.service';
import {
  CHECKOUT_EVENTS, checkoutEvent, isProviderPayload, PAYMENT_CONSUMER_ID, PROVIDER_EVENT_TYPE, PROVIDER_PAYLOAD_VERSION,
} from './events';
import { AttemptState, CheckoutPaymentAttempt, OPEN_ATTEMPT_STATES, PaymentRequest } from './payment-attempt.entity';
import type { PaymentProvider, ProviderObservation, ProviderState } from './payment-provider';
import { buildQuote, orderFingerprint, SUPPORTED_CURRENCIES } from './quote';

/** Code du moyen de paiement Vendure qui enregistre un règlement rapproché. */
export const PROVIDER_HANDLER_CODE = 'checkout-provider-payment';
export const CONFIRMATION_KIND = 'order_confirmation';
const loggerCtx = 'CheckoutPayment';
const refuse = (code: string): never => { throw new CheckoutRefusal(code); };
const nfc = (value: unknown) => String(value ?? '').normalize('NFC');
const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 64);

@Injectable()
export class CheckoutPaymentService implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer?: NodeJS.Timeout;
  private reconciling = false;

  constructor(
    private connection: TransactionalConnection,
    private orders: OrderService,
    private activeOrders: ActiveOrderService,
    private paymentMethods: PaymentMethodService,
    private contexts: RequestContextService,
    private processContext: ProcessContext,
    private checkout: CheckoutService,
    private operations: OperationsService,
    @Inject(CHECKOUT_OPTIONS) private options: CheckoutOptions,
  ) {}

  onApplicationBootstrap() {
    if (!this.processContext.isServer || this.options.sweepIntervalMs <= 0) return;
    this.timer = setInterval(() => {
      void this.maintain().catch(error => Logger.error(`Rapprochement des paiements en échec : ${message(error)}`, loggerCtx));
    }, this.options.sweepIntervalMs);
    this.timer.unref();
  }
  onApplicationShutdown() { if (this.timer) clearInterval(this.timer); }

  private get shopId() { return this.operations.options.shopId; }
  private get leaseMs() { return this.options.payment?.leaseMs ?? 15_000; }
  private get reconcileAfterMs() { return this.options.payment?.reconcileAfterMs ?? 60_000; }
  private provider(): PaymentProvider { return this.options.payment?.provider ?? refuse('CHECKOUT_PAYMENT_UNAVAILABLE'); }
  private manager(ctx: RequestContext) { return this.connection.getRepository(ctx, Order).manager; }
  private attempts(ctx: RequestContext) { return this.connection.getRepository(ctx, CheckoutPaymentAttempt); }
  private reservations(ctx: RequestContext) { return this.connection.getRepository(ctx, CheckoutReservation); }

  /** Contexte serveur du canal de la commande, pour le travail sans requête d'acheteur. */
  private async channelContext(channelId: string) {
    const { token } = await this.connection.rawConnection.getRepository(Channel).findOneByOrFail({ id: channelId });
    return this.contexts.create({ apiType: 'admin', channelOrToken: token });
  }

  /** Même ordre partout : la commande, sa retenue, puis la tentative. Sérialise webhook, expiration et reprise. */
  private async lock(ctx: RequestContext, attemptId: ID) {
    const found = await this.attempts(ctx).findOneByOrFail({ id: attemptId });
    await this.connection.getRepository(ctx, Order).createQueryBuilder('order')
      .select('order.id').where('order.id = :id', { id: found.orderId }).setLock('pessimistic_write').getRawOne();
    const reservation = await this.reservations(ctx).findOne({ where: { id: found.reservationId }, lock: { mode: 'pessimistic_write' } });
    const attempt = await this.attempts(ctx).findOneOrFail({ where: { id: attemptId }, lock: { mode: 'pessimistic_write' } });
    // La retenue n'appartient à la tentative que tant qu'elle la désigne et immobilise le stock.
    const linked = !!reservation && ACTIVE_RESERVATION_STATES.includes(reservation.state) && reservation.paymentAttemptId === String(attempt.id);
    return { attempt, reservation, linked, expired: !reservation || reservation.expiresAt <= new Date() };
  }

  private setReservation(ctx: RequestContext, reservation: CheckoutReservation, state: ReservationState) {
    return this.reservations(ctx).update({ id: reservation.id }, { state });
  }

  /** Enregistre un changement de la tentative et son événement durable, dans la transaction de l'appelant. */
  private async record(ctx: RequestContext, attempt: CheckoutPaymentAttempt) {
    attempt.revision += 1;
    await this.attempts(ctx).save(attempt);
    const reservation = await this.reservations(ctx).findOneByOrFail({ id: attempt.reservationId });
    await appendEvent(this.manager(ctx), checkoutEvent({
      shopId: this.shopId, channelId: attempt.channelId, languageCode: attempt.languageCode, currencyCode: attempt.currencyCode,
      type: CHECKOUT_EVENTS.paymentUpdated, aggregate: { kind: 'PaymentAttempt', id: String(attempt.id) }, sequence: attempt.revision,
      orderCode: attempt.orderCode,
      payload: {
        attemptId: String(attempt.id), orderId: attempt.orderId, orderCode: attempt.orderCode, state: attempt.state,
        amount: { minor: attempt.amountMinor, currency: attempt.currencyCode, scale: 2 },
        reservationId: attempt.reservationId, reservationState: reservation.state,
        providerPaymentId: attempt.providerPaymentId, vendurePaymentId: attempt.vendurePaymentId, incident: attempt.incident,
      },
    }));
    return attempt;
  }

  // ---------------------------------------------------------------- paiement

  /**
   * Règle la commande active. La tentative et sa clé d'idempotence sont validées en base avant
   * toute transmission ; aucun verrou SQL n'est tenu pendant l'appel du prestataire. Rappeler avec
   * le même instrument reprend la tentative en cours : même clé, même contenu, recherche d'abord.
   */
  async pay(ctx: RequestContext, input: { fingerprint: string; method: string; instrument: string }) {
    const provider = this.provider();
    const attemptId = await this.connection.withTransaction(ctx, async tx => {
      const active = await this.activeOrders.getActiveOrder(tx, undefined);
      const order = active && await this.orders.findOne(tx, active.id);
      if (!order) return refuse('CHECKOUT_NO_ACTIVE_ORDER');
      await this.connection.getRepository(tx, Order).createQueryBuilder('order')
        .select('order.id').where('order.id = :id', { id: order.id }).setLock('pessimistic_write').getRawOne();
      const open = await this.attempts(tx).findOne({ where: { orderId: String(order.id), state: In(OPEN_ATTEMPT_STATES) } });
      if (open) {
        // Issue inconnue : aucune nouvelle tentative payante, seulement la reprise de celle-ci.
        if (open.request.instrument !== input.instrument || open.methodCode !== input.method) refuse('CHECKOUT_PAYMENT_IN_PROGRESS');
        return open.id;
      }
      if (order.state !== 'ArrangingPayment') refuse('CHECKOUT_ORDER_STATE');
      const refusal = await this.checkout.paymentRefusal(tx, order);
      if (refusal) refuse(refusal);
      const reservation = (await this.checkout.currentReservation(tx, order.id, true))!;
      if (reservation.fingerprint !== input.fingerprint) refuse('CHECKOUT_QUOTE_CHANGED');
      if (!/^[A-Za-z0-9_]{1,64}$/.test(input.instrument)) refuse('CHECKOUT_PAYMENT_INSTRUMENT');
      const method = await this.paymentMethods.getMethodAndOperations(tx, input.method).catch(() => undefined);
      if (method?.handler.code !== PROVIDER_HANDLER_CODE) refuse('CHECKOUT_PAYMENT_METHOD');

      const request: PaymentRequest = { orderCode: order.code, amountMinor: order.totalWithTax, currencyCode: order.currencyCode, instrument: input.instrument };
      const idempotencyKey = `${this.shopId}:pay-${randomUUID()}`;
      const attempt = await this.attempts(tx).save(new CheckoutPaymentAttempt({
        channelId: String(tx.channelId), languageCode: String(tx.languageCode), orderId: String(order.id), orderCode: order.code,
        reservationId: String(reservation.id), methodCode: input.method, connectionId: provider.connectionId, idempotencyKey,
        requestDigest: digest({ key: idempotencyKey, ...request }), request, amountMinor: request.amountMinor, currencyCode: request.currencyCode,
        state: 'prepared', revision: 0, providerPaymentId: null, providerSequence: 0, vendurePaymentId: null, incident: null, errorCode: null,
        submittedAt: null, leaseUntil: null, nextCheckAt: null, checks: 0, observedAt: new Date(), evidenceRefs: [],
      }));
      await this.reservations(tx).update({ id: reservation.id }, { state: 'payment_pending', paymentAttemptId: String(attempt.id) });
      await this.record(tx, attempt);
      return attempt.id;
    });
    return this.drive(attemptId);
  }

  /** Transmet la tentative, ou la reprend après interruption : recherche par la clé avant tout nouvel effet. */
  private async drive(attemptId: ID): Promise<CheckoutPaymentAttempt> {
    const provider = this.provider();
    const current = await this.connection.rawConnection.getRepository(CheckoutPaymentAttempt).findOneByOrFail({ id: attemptId });
    const ctx = await this.channelContext(current.channelId);
    const claim = await this.connection.withTransaction(ctx, async tx => {
      const { attempt, expired } = await this.lock(tx, attemptId);
      const now = new Date();
      if (!['prepared', 'submitted', 'pending', 'unknown'].includes(attempt.state) || attempt.incident) return;
      if (attempt.leaseUntil && attempt.leaseUntil > now) return;
      const firstSend = attempt.state === 'prepared';
      // Échue avant tout envoi : rien ne part, le rapprochement clôt la tentative.
      if (firstSend && expired) return;
      attempt.leaseUntil = new Date(now.getTime() + this.leaseMs);
      if (firstSend) {
        // Marquage d'envoi validé avant l'appel : un arrêt au-delà est traité comme un résultat inconnu.
        Object.assign(attempt, { state: 'submitted', submittedAt: now });
        await this.record(tx, attempt);
      } else await this.attempts(tx).save(attempt);
      return { firstSend, expired, key: attempt.idempotencyKey, digest: attempt.requestDigest, request: attempt.request };
    });
    if (!claim) return this.connection.rawConnection.getRepository(CheckoutPaymentAttempt).findOneByOrFail({ id: attemptId });
    let observation: ProviderObservation | null = null;
    try {
      if (!claim.firstSend) observation = await provider.lookup(claim.key);
      if (!observation) {
        if (claim.expired) return await this.release(ctx, attemptId);
        observation = await provider.create(claim.key, claim.digest, claim.request);
      }
    } catch (error) {
      return this.markUnknown(ctx, attemptId, 'PROVIDER_RESULT_UNKNOWN', error);
    }
    return this.applyOutside(ctx, attemptId, observation);
  }

  /** Annule la tentative ouverte, ou enregistre l'issue définitive que le prestataire a déjà atteinte. */
  async cancel(attemptId: ID): Promise<CheckoutPaymentAttempt> {
    const provider = this.provider();
    const current = await this.connection.rawConnection.getRepository(CheckoutPaymentAttempt).findOneByOrFail({ id: attemptId });
    const ctx = await this.channelContext(current.channelId);
    const key = await this.connection.withTransaction(ctx, async tx => {
      const { attempt, reservation, linked } = await this.lock(tx, attemptId);
      if (!OPEN_ATTEMPT_STATES.includes(attempt.state) || attempt.incident) return;
      if (attempt.leaseUntil && attempt.leaseUntil > new Date()) return refuse('CHECKOUT_PAYMENT_IN_PROGRESS');
      if (attempt.state === 'prepared') {
        // Jamais transmise : aucune demande au prestataire n'est nécessaire.
        Object.assign(attempt, { state: 'cancelled', nextCheckAt: null });
        if (linked) await this.setReservation(tx, reservation!, 'held');
        await this.record(tx, attempt);
        return;
      }
      Object.assign(attempt, { state: 'cancel_pending', leaseUntil: new Date(Date.now() + this.leaseMs) });
      await this.record(tx, attempt);
      return { key: attempt.idempotencyKey, request: attempt.request };
    });
    if (!key) return this.connection.rawConnection.getRepository(CheckoutPaymentAttempt).findOneByOrFail({ id: attemptId });
    let observation: ProviderObservation;
    try { observation = await provider.cancel(key.key, key.request); }
    catch (error) { return this.markUnknown(ctx, attemptId, 'PROVIDER_CANCEL_UNKNOWN', error); }
    return this.applyOutside(ctx, attemptId, observation);
  }

  async cancelActive(ctx: RequestContext) {
    const attempt = await this.activeAttempt(ctx);
    if (!attempt || !OPEN_ATTEMPT_STATES.includes(attempt.state)) return refuse('CHECKOUT_PAYMENT_NOT_FOUND');
    return this.cancel(attempt.id);
  }
  async cancelFromAdmin(ctx: RequestContext, attemptId: ID) {
    const attempt = await this.attempts(ctx).findOneBy({ id: attemptId, channelId: String(ctx.channelId) });
    if (!attempt) return refuse('CHECKOUT_PAYMENT_NOT_FOUND');
    return this.cancel(attempt.id);
  }

  /** Dernière tentative de la commande active : état à afficher pendant un paiement en attente ou incertain. */
  async activeAttempt(ctx: RequestContext) {
    const active = await this.activeOrders.getActiveOrder(ctx, undefined);
    return active ? this.attempts(ctx).findOne({ where: { orderId: String(active.id) }, order: { id: 'DESC' } }) : null;
  }

  // ---------------------------------------------------------------- issue constatée

  private async applyOutside(ctx: RequestContext, attemptId: ID, observation: ProviderObservation) {
    try {
      const attempt = await this.connection.withTransaction(ctx, tx => this.applyObservation(tx, attemptId, observation));
      if (attempt.state === 'settled') void this.dispatchDue().catch(() => undefined);
      return attempt;
    } catch (error) {
      Logger.error(`Issue ${observation.state} non enregistrée pour la tentative ${attemptId} : ${message(error)}`, loggerCtx);
      return this.markUnknown(ctx, attemptId, 'RECORDING_FAILED', error);
    }
  }

  /** Rend l'appel en vol sans rien conclure : la clé n'existe pas chez le prestataire et la retenue est échue. */
  private release(ctx: RequestContext, attemptId: ID) {
    return this.connection.withTransaction(ctx, async tx => {
      const { attempt } = await this.lock(tx, attemptId);
      attempt.leaseUntil = null;
      return this.attempts(tx).save(attempt);
    });
  }

  /** Résultat inconnu : la tentative reste ouverte, le stock reste retenu, le rapprochement reprendra. */
  private markUnknown(ctx: RequestContext, attemptId: ID, code: string, error?: unknown) {
    Logger.warn(`Tentative ${attemptId} : ${code} (${message(error)})`, loggerCtx);
    return this.connection.withTransaction(ctx, async tx => {
      const { attempt, reservation, linked } = await this.lock(tx, attemptId);
      if (!OPEN_ATTEMPT_STATES.includes(attempt.state)) return attempt;
      Object.assign(attempt, { leaseUntil: null, errorCode: code, checks: attempt.checks + 1, nextCheckAt: new Date(Date.now() + this.reconcileAfterMs) });
      if (linked) await this.setReservation(tx, reservation!, 'uncertain');
      const changed = attempt.state !== 'unknown' && attempt.state !== 'cancel_pending' && attempt.state !== 'prepared';
      if (changed) attempt.state = 'unknown';
      return changed || (linked && reservation!.state !== 'uncertain') ? this.record(tx, attempt) : this.attempts(tx).save(attempt);
    });
  }

  /**
   * Applique un état constaté chez le prestataire (réponse, recherche ou webhook authentifié), dans
   * la transaction de l'appelant. Monotone : une séquence déjà dépassée ne change rien, une issue
   * définitive ne se rouvre pas, et une contradiction devient un incident sans effet commercial.
   */
  async applyObservation(ctx: RequestContext, attemptId: ID, observation: ProviderObservation): Promise<CheckoutPaymentAttempt> {
    const { attempt, reservation, linked, expired } = await this.lock(ctx, attemptId);
    if (observation.sequence !== null && observation.sequence <= attempt.providerSequence) return attempt;
    const before = `${attempt.state}|${attempt.incident}|${attempt.providerPaymentId}|${reservation?.state}`;
    const now = new Date();
    const open = OPEN_ATTEMPT_STATES.includes(attempt.state);
    Object.assign(attempt, { leaseUntil: null, observedAt: now, providerSequence: observation.sequence ?? attempt.providerSequence });
    if (!attempt.evidenceRefs.includes(observation.evidenceRef)) attempt.evidenceRefs = [...attempt.evidenceRefs, observation.evidenceRef].slice(-20);
    const hold = async (state: ReservationState) => { if (linked) { await this.setReservation(ctx, reservation!, state); reservation!.state = state; } };

    if ((attempt.providerPaymentId && attempt.providerPaymentId !== observation.providerPaymentId) ||
      observation.amountMinor !== attempt.amountMinor || observation.currencyCode !== attempt.currencyCode) {
      // Ni le montant ni l'identité de la transaction ne correspondent à la demande figée.
      attempt.incident = 'PROVIDER_MISMATCH';
      if (open) { attempt.state = 'unknown'; attempt.nextCheckAt = null; await hold('uncertain'); }
    } else {
      attempt.providerPaymentId = observation.providerPaymentId;
      const state: ProviderState = observation.state;
      if (state === 'pending' || state === 'authorized') {
        // Capture directe : une autorisation n'est qu'une étape, sans paiement moteur ni confirmation.
        if (open && attempt.state !== 'cancel_pending') {
          Object.assign(attempt, { state: 'pending', errorCode: null, nextCheckAt: new Date(now.getTime() + this.reconcileAfterMs) });
          await hold(expired ? 'uncertain' : 'payment_pending');
        }
      } else if (state === 'declined' || state === 'cancelled') {
        if (open) {
          // Refus ou annulation prouvés : la retenue redevient simple. Non échue, elle permet une
          // nouvelle tentative ; échue, l'expiration la libère une seule fois.
          Object.assign(attempt, { state, errorCode: null, nextCheckAt: null });
          await hold('held');
        } else if (attempt.state === 'settled') attempt.incident = 'CONTRADICTORY_PROVIDER_STATE';
      } else if (attempt.state !== 'settled') {
        if (open && linked) await this.settle(ctx, attempt, reservation!, observation);
        // Règlement annoncé après un refus, une annulation ou une libération : la commande ne
        // ressuscite pas et rien n'est préparé sans stock. Une personne doit traiter l'incident.
        else attempt.incident = 'SETTLED_AFTER_CLOSE';
      }
    }
    const current = await this.reservations(ctx).findOneBy({ id: attempt.reservationId });
    if (before === `${attempt.state}|${attempt.incident}|${attempt.providerPaymentId}|${current?.state}`) return this.attempts(ctx).save(attempt);
    if (attempt.incident) Logger.error(`Incident de paiement ${attempt.incident} sur la commande ${attempt.orderCode}`, loggerCtx);
    return this.record(ctx, attempt);
  }

  /** Paiement moteur, commande et retenue confirmées, événement de vente et message : une seule transaction. */
  private async settle(ctx: RequestContext, attempt: CheckoutPaymentAttempt, reservation: CheckoutReservation, observation: ProviderObservation) {
    const order = await this.orders.findOne(ctx, attempt.orderId);
    if (!order || order.state !== 'ArrangingPayment' || order.totalWithTax !== attempt.amountMinor || order.currencyCode !== attempt.currencyCode) {
      // Le montant débité n'est plus celui de la commande : ni confirmation ni libération automatiques.
      Object.assign(attempt, { state: 'unknown', incident: 'ORDER_CHANGED_AFTER_PAYMENT', nextCheckAt: null });
      await this.setReservation(ctx, reservation, 'uncertain');
      return;
    }
    // Même total débité : une adresse corrigée pendant le paiement ne bloque pas la confirmation.
    await this.reservations(ctx).update({ id: reservation.id }, { fingerprint: orderFingerprint(order, reservation.channelId) });
    const grant = { manager: this.manager(ctx), attemptId: String(attempt.id), amountMinor: attempt.amountMinor, providerPaymentId: observation.providerPaymentId,
      languageCode: attempt.languageCode };
    const result = await this.checkout.withSettlement(order.id, grant, () =>
      this.orders.addPaymentToOrder(ctx, order.id, { method: attempt.methodCode, metadata: { attemptId: String(attempt.id) } }));
    if (isGraphQlErrorResult(result)) throw new Error(`SETTLEMENT_REFUSED:${result.errorCode}`);
    const confirmed = await this.orders.findOne(ctx, order.id);
    const payment = (await this.orders.getOrderPayments(ctx, order.id)).find(item => item.transactionId === observation.providerPaymentId && item.state === 'Settled');
    if (confirmed?.state !== 'PaymentSettled' || !payment) throw new Error('SETTLEMENT_INCOMPLETE');
    Object.assign(attempt, { state: 'settled', vendurePaymentId: String(payment.id), errorCode: null, nextCheckAt: null });
  }

  /**
   * Confirmation de la commande, appelée par le processus de commande à la sortie payée de
   * `ArrangingPayment`, quel que soit le moyen de paiement : la transition n'a lieu qu'une fois,
   * donc un seul événement de vente et un seul message, écrits dans sa transaction.
   */
  async confirmOrder(ctx: RequestContext, orderId: ID, orderState: 'PaymentAuthorized' | 'PaymentSettled') {
    const order = await this.orders.findOne(ctx, orderId);
    if (!order || !SUPPORTED_CURRENCIES.includes(order.currencyCode)) return;
    const payment = (await this.orders.getOrderPayments(ctx, order.id)).find(item => item.state === 'Settled' || item.state === 'Authorized');
    if (!payment) return;
    const grant = this.checkout.settlementGrant(ctx, order.id);
    const channelId = String(ctx.channelId);
    // Langue de l'acheteur au moment du paiement ; le rapprochement différé n'a que celle du canal.
    const languageCode = grant?.languageCode ?? String(ctx.languageCode);
    const quote = buildQuote(order, channelId, languageCode);
    await appendEvent(this.manager(ctx), checkoutEvent({
      shopId: this.shopId, channelId, languageCode, currencyCode: order.currencyCode, type: CHECKOUT_EVENTS.orderConfirmed,
      aggregate: { kind: 'Order', id: String(order.id) }, sequence: 1, orderCode: order.code,
      payload: {
        orderId: String(order.id), orderCode: order.code, orderState,
        attemptId: grant?.attemptId ?? null, vendurePaymentId: String(payment.id),
        confirmedAt: new Date().toISOString(), total: { minor: quote.totalMinor, currency: quote.currencyCode, scale: 2 },
        netMinor: quote.netMinor, taxMinor: quote.taxMinor,
        shippingCountryCode: quote.shippingCountryCode, customerRef: `customer:${order.customer?.id ?? 'unknown'}`,
        lines: quote.lines.map(line => ({ orderLineId: line.orderLineId, productVariantId: line.productVariantId, sku: nfc(line.sku),
          quantity: line.quantity, netMinor: line.netMinor, taxMinor: line.taxMinor, totalMinor: line.totalMinor })),
        shipping: quote.shipping.reduce((sum, line) => ({ netMinor: sum.netMinor + line.netMinor, taxMinor: sum.taxMinor + line.taxMinor,
          totalMinor: sum.totalMinor + line.totalMinor }), { netMinor: 0, taxMinor: 0, totalMinor: 0 }),
      },
    }));
    const confirmation = this.options.confirmation;
    if (!confirmation || !order.customer?.emailAddress) return;
    // Contenu figé à la confirmation : chaque reprise d'envoi porte la même clé et le même condensat.
    const payload = {
      template: 'order-confirmation', templateVersion: 1, languageCode, to: nfc(order.customer.emailAddress),
      orderCode: order.code, currency: quote.currencyCode, totalMinor: quote.totalMinor, netMinor: quote.netMinor, taxMinor: quote.taxMinor,
      lines: quote.lines.map(line => ({ sku: nfc(line.sku), quantity: line.quantity, totalMinor: line.totalMinor })),
    };
    await this.connection.getRepository(ctx, CheckoutNotification).save(new CheckoutNotification({
      channelId, orderId: String(order.id), orderCode: order.code, kind: CONFIRMATION_KIND,
      connectionId: confirmation.connectionId, idempotencyKey: `${this.shopId}:order-confirmation:${order.id}`,
      requestDigest: digest(payload), payload, state: 'queued', attempts: 0, dispatchedAt: null, leaseToken: null, leaseUntil: null,
      sentAt: null, providerRequestId: null, evidenceRef: null, errorCode: null,
    }));
  }

  // ---------------------------------------------------------------- webhook

  /**
   * Réception d'un webhook du prestataire. Signature vérifiée sur le corps brut, puis réception
   * dédupliquée et effet métier dans une même transaction par le journal S12 : un doublon, un
   * événement ancien ou un contenu divergent sous la même clé ne produisent aucun second effet.
   */
  async receiveWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): Promise<{ http: number; status: string }> {
    const provider = this.options.payment?.provider;
    if (!provider) return { http: 404, status: 'unavailable' };
    const hook = provider.verifyWebhook(rawBody, headers);
    if (!hook) return { http: 401, status: 'unauthenticated' };
    if (hook.accountId !== provider.accountId || hook.environment !== provider.environment) return { http: 403, status: 'foreign_account' };
    const attempt = await this.connection.rawConnection.getRepository(CheckoutPaymentAttempt).findOneBy({ idempotencyKey: hook.reference });
    if (!attempt) {
      Logger.warn(`Webhook authentifié sans tentative connue : ${hook.eventId}`, loggerCtx);
      return { http: 202, status: 'unknown_payment' };
    }
    const now = new Date().toISOString();
    const { observation } = hook;
    const event = {
      eventId: `${provider.code}:${hook.eventId}`.slice(0, 160), schemaVersion: 1, type: PROVIDER_EVENT_TYPE, payloadVersion: hook.version,
      scope: { shopId: this.shopId, marketId: `vendure-channel:${attempt.channelId}`, channelId: attempt.channelId,
        languageCode: attempt.languageCode, currencyCode: attempt.currencyCode },
      source: { kind: 'provider', module: provider.code, accountId: hook.accountId, sourceEventId: hook.eventId },
      deduplicationKey: `${provider.code}:${hook.accountId}:${hook.eventId}`.slice(0, 160),
      occurredAt: hook.occurredAt, receivedAt: now, recordedAt: now,
      aggregate: { shopId: this.shopId, kind: 'Payment', id: observation.providerPaymentId },
      sequence: observation.sequence, correlationId: `checkout:${attempt.orderCode}`, causationId: null,
      payload: { paymentId: observation.providerPaymentId, reference: hook.reference, observedState: observation.state,
        amount: { minor: observation.amountMinor, currency: observation.currencyCode, scale: 2 } },
    };
    const ctx = await this.channelContext(attempt.channelId);
    const status = await this.connection.withTransaction(ctx, tx =>
      receiveEvent(this.manager(tx), this.shopId, this.paymentConsumer(tx, attempt, provider, observation), event));
    if (status === 'applied') void this.dispatchDue().catch(() => undefined);
    return { http: 200, status };
  }

  private paymentConsumer(ctx: RequestContext, attempt: CheckoutPaymentAttempt, provider: PaymentProvider, observation: ProviderObservation): Consumer {
    const apply = async () => { await this.applyObservation(ctx, attempt.id, observation); };
    return {
      id: PAYMENT_CONSUMER_ID,
      accepts: (event: Event) => event.source.kind === 'provider' && event.source.module === provider.code &&
        event.source.accountId === provider.accountId && event.type === PROVIDER_EVENT_TYPE && event.aggregate.kind === 'Payment',
      // Montant, devise et référence comparés à la demande figée avant tout effet.
      validatePayload: (event: Event) => event.payloadVersion === PROVIDER_PAYLOAD_VERSION && isProviderPayload(event.payload) &&
        event.payload.reference === attempt.idempotencyKey && event.payload.paymentId === event.aggregate.id &&
        event.payload.amount.minor === attempt.amountMinor && event.payload.amount.currency === attempt.currencyCode,
      apply,
      // Chaque événement porte l'état complet du paiement : après un trou de séquence, l'appliquer
      // de façon monotone équivaut à relire la référence. Sans séquence, le rapprochement périodique relit.
      async reconcile(_manager, event) {
        if (event.sequence === null) return null;
        await apply();
        return event.sequence;
      },
    };
  }

  // ---------------------------------------------------------------- rapprochement

  /** Rapprochement, libération des retenues échues, puis envoi des confirmations en attente. */
  async maintain() {
    const reconciled = await this.reconcileDue();
    const expired = await this.checkout.expireDue();
    const notified = await this.dispatchDue();
    return { reconciled, expired, notified };
  }

  /**
   * Reprend les tentatives sans issue : recherche par la clé avant l'échéance, annulation idempotente
   * après. Un prestataire illisible laisse la tentative inconnue et le stock retenu ; la seule
   * échéance ne libère rien.
   */
  async reconcileDue(limit = 50): Promise<number> {
    if (!this.options.payment || this.reconciling) return 0;
    this.reconciling = true;
    try {
      const due: Array<{ id: number }> = await this.connection.rawConnection.query(
        `SELECT a."id" FROM "checkout_payment_attempt" a LEFT JOIN "checkout_reservation" r ON r."id"::text = a."reservationId"
         WHERE a."state" = ANY($1) AND a."incident" IS NULL AND (a."leaseUntil" IS NULL OR a."leaseUntil" < now())
           AND (a."nextCheckAt" IS NULL OR a."nextCheckAt" <= now() OR r."expiresAt" <= now())
         ORDER BY a."id" LIMIT $2`, [OPEN_ATTEMPT_STATES, limit]);
      let resolved = 0;
      for (const { id } of due) {
        try { if (await this.reconcileOne(id)) resolved++; }
        catch (error) { Logger.error(`Tentative ${id} non rapprochée : ${message(error)}`, loggerCtx); }
      }
      return resolved;
    } finally { this.reconciling = false; }
  }

  private async reconcileOne(attemptId: ID): Promise<boolean> {
    const provider = this.provider();
    const current = await this.connection.rawConnection.getRepository(CheckoutPaymentAttempt).findOneByOrFail({ id: attemptId });
    const ctx = await this.channelContext(current.channelId);
    const claim = await this.connection.withTransaction(ctx, async tx => {
      const { attempt, reservation, linked, expired } = await this.lock(tx, attemptId);
      const now = new Date();
      if (!OPEN_ATTEMPT_STATES.includes(attempt.state) || attempt.incident || (attempt.leaseUntil && attempt.leaseUntil > now)) return;
      if (attempt.state === 'prepared') {
        // Aucun appel n'a pu partir. Non échue, l'acheteur peut encore la reprendre.
        if (!expired) return;
        Object.assign(attempt, { state: 'cancelled', nextCheckAt: null });
        if (linked) await this.setReservation(tx, reservation!, 'held');
        await this.record(tx, attempt);
        return;
      }
      Object.assign(attempt, { leaseUntil: new Date(now.getTime() + this.leaseMs), checks: attempt.checks + 1,
        nextCheckAt: new Date(now.getTime() + this.reconcileAfterMs) });
      await this.attempts(tx).save(attempt);
      return { key: attempt.idempotencyKey, request: attempt.request, cancel: expired || attempt.state === 'cancel_pending' };
    });
    if (!claim) return false;
    let observation: ProviderObservation | null;
    try { observation = claim.cancel ? await provider.cancel(claim.key, claim.request) : await provider.lookup(claim.key); }
    catch (error) { await this.markUnknown(ctx, attemptId, 'PROVIDER_UNREADABLE', error); return false; }
    // Clé inconnue du prestataire avant l'échéance : rien n'est renvoyé sans l'acheteur.
    if (!observation) { await this.release(ctx, attemptId); return false; }
    const attempt = await this.applyOutside(ctx, attemptId, observation);
    return !OPEN_ATTEMPT_STATES.includes(attempt.state);
  }

  // ---------------------------------------------------------------- confirmation de commande

  /** Remet les confirmations en attente par le transport S12. Sûr en parallèle et après interruption. */
  async dispatchDue(limit = 20): Promise<number> {
    if (!this.options.confirmation) return 0;
    let sent = 0;
    for (let count = 0; count < limit; count++) {
      const outcome = await this.dispatchOne();
      if (outcome === undefined) break;
      if (outcome) sent++;
    }
    return sent;
  }

  private async dispatchOne(): Promise<boolean | undefined> {
    const { transport, connectionId, accountId, leaseMs = 30_000, resendWhenAbsent = false } = this.options.confirmation!;
    const raw = this.connection.rawConnection;
    const token = randomUUID();
    const [row]: Array<Record<string, any>> = await raw.query(
      `WITH claimed AS (UPDATE "checkout_notification" SET "leaseToken" = $1, "leaseUntil" = now() + ($2 * interval '1 millisecond'),
         "attempts" = "attempts" + 1 WHERE "id" = (SELECT "id" FROM "checkout_notification"
           WHERE "state" IN ('queued', 'dispatched') AND ("leaseUntil" IS NULL OR "leaseUntil" < now())
           ORDER BY "id" FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *) SELECT * FROM claimed`, [token, leaseMs]);
    if (!row) return undefined;
    const payload: Record<string, any> = JSON.parse(row.payload);
    const connection = { id: connectionId, shopId: this.shopId, accountId, environment: 'simulation' } as unknown as Connection;
    const mark = async (set: string, params: unknown[] = []) => (await raw.query(
      `WITH marked AS (UPDATE "checkout_notification" SET ${set} WHERE "id" = $1 AND "leaseToken" = $2 RETURNING "id") SELECT "id" FROM marked`,
      [row.id, token, ...params])).length === 1;
    try {
      let receipt = null;
      if (row.state === 'dispatched') {
        // Un envoi a pu partir : chercher son reçu avec la clé existante avant tout nouvel effet.
        receipt = await transport.lookup(connection, row.idempotencyKey);
        if (!receipt && !resendWhenAbsent) {
          await mark(`"state" = 'uncertain', "errorCode" = 'DELIVERY_UNKNOWN', "leaseToken" = NULL, "leaseUntil" = NULL`);
          return false;
        }
      } else if (!await mark(`"state" = 'dispatched', "dispatchedAt" = now()`)) return false;
      receipt ??= await transport.send(connection, row.idempotencyKey, row.requestDigest, payload);
      if (receipt.requestDigest !== row.requestDigest) throw new Error('RECEIPT_DIGEST_MISMATCH');
      const ctx = await this.channelContext(row.channelId);
      return await this.connection.withTransaction(ctx, async tx => {
        const done = (await this.manager(tx).query(
          `WITH marked AS (UPDATE "checkout_notification" SET "state" = 'sent', "sentAt" = now(), "evidenceRef" = $3, "providerRequestId" = $4,
             "errorCode" = NULL, "leaseToken" = NULL, "leaseUntil" = NULL WHERE "id" = $1 AND "leaseToken" = $2 AND "state" = 'dispatched'
             RETURNING "id") SELECT "id" FROM marked`, [row.id, token, receipt!.evidenceRef, receipt!.providerRequestId])).length === 1;
        if (done) await appendEvent(this.manager(tx), checkoutEvent({
          shopId: this.shopId, channelId: row.channelId, languageCode: payload.languageCode, currencyCode: payload.currency,
          type: CHECKOUT_EVENTS.confirmationSent, aggregate: { kind: 'Order', id: row.orderId }, sequence: 2, orderCode: row.orderCode,
          causationId: `checkout:Order:${row.orderId}:1`,
          payload: { orderId: row.orderId, orderCode: row.orderCode, notificationId: String(row.id), kind: row.kind, evidenceRef: receipt!.evidenceRef },
        }));
        return done;
      });
    } catch (error) {
      // La prise de travail expire d'elle-même ; la reprise recherchera le reçu avant de renvoyer.
      Logger.warn(`Confirmation ${row.orderCode} non remise : ${message(error)}`, loggerCtx);
      await mark(`"errorCode" = $3`, [message(error)]).catch(() => undefined);
      return false;
    }
  }

  // ---------------------------------------------------------------- lecture marchand

  /** Commandes passées par le checkout, avec leurs tentatives de paiement, leur retenue et leur confirmation. */
  async adminOrders(ctx: RequestContext, args: { take?: number }) {
    const take = Math.min(Math.max(args.take ?? 50, 1), 100);
    const channelId = String(ctx.channelId);
    const recent = await this.attempts(ctx).find({ where: { channelId }, order: { updatedAt: 'DESC', id: 'DESC' }, take: 400 });
    const orderIds = [...new Set(recent.map(attempt => attempt.orderId))].slice(0, take);
    if (!orderIds.length) return [];
    const [orders, attempts, reservations, notifications] = await Promise.all([
      this.connection.getRepository(ctx, Order).find({ where: { id: In(orderIds) }, relations: { customer: true }, loadEagerRelations: false }),
      this.attempts(ctx).find({ where: { orderId: In(orderIds), channelId }, order: { id: 'DESC' } }),
      this.reservations(ctx).find({ where: { orderId: In(orderIds), channelId }, order: { id: 'DESC' } }),
      this.connection.getRepository(ctx, CheckoutNotification).find({ where: { orderId: In(orderIds), channelId, kind: CONFIRMATION_KIND } }),
    ]);
    return orderIds.flatMap(orderId => {
      const order = orders.find(item => String(item.id) === orderId);
      if (!order) return [];
      return [{
        orderId, orderCode: order.code, orderState: order.state, totalMinor: order.totalWithTax, currencyCode: order.currencyCode,
        customerEmail: order.customer?.emailAddress ?? null, orderPlacedAt: order.orderPlacedAt ?? null,
        environment: this.options.payment?.provider.environment ?? null,
        reservation: reservations.find(item => item.orderId === orderId) ?? null,
        attempts: attempts.filter(item => item.orderId === orderId),
        confirmation: notifications.find(item => item.orderId === orderId) ?? null,
      }];
    });
  }
}

export type CheckoutAttemptState = AttemptState;
