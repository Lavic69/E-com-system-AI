import { Channel, Order, Payment } from '@vendure/core';
import type { EntityManager } from 'typeorm';
import { marketFor } from '../operations/authority';
import type { Event, Money } from '../operations/contracts';
import type { Consumer, OperationsOptions } from '../operations/types';
import { COMMERCE_CONSUMER, type MeasurementOptions, type MeasurementSource, type Note } from './types';

export const ORDER_PLACED = 'commerce.order.placed';
export const PAYMENT_OBSERVED = 'commerce.payment.observed';
export const COMMERCE_TYPES = new Set([ORDER_PLACED, PAYMENT_OBSERVED]);
const RANK: Record<string, number> = { authorized: 1, settled: 2 };
const AUTHORITY_RANK: Record<string, number> = { Authorized: 1, Settled: 2 };

const exactKeys = (value: object, keys: string[]) =>
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 160;
function isMoney(value: unknown, currency: string): value is Money {
  if (!value || typeof value !== 'object' || !exactKeys(value, ['minor', 'currency', 'scale'])) return false;
  const money = value as Money;
  return (
    Number.isSafeInteger(money.minor) && money.minor >= 0 && money.scale === 2 && money.currency === currency
  );
}

// Référence d'anomalie stable d'une remise à l'autre : l'identité de déduplication, pas l'eventId.
export const eventRef = (event: Event) =>
  `${event.source.kind}/${event.source.module}/${event.source.accountId ?? '-'}/${event.deduplicationKey}`;

export function sourceOf(options: MeasurementOptions, event: Event): MeasurementSource | undefined {
  return options.sources.find(
    (s) => s.kind === event.source.kind && s.module === event.source.module && s.accountId === event.source.accountId,
  );
}

// Charges utiles version 1. Toute autre version est mise en quarantaine par le journal.
export function validCommercePayload(event: Event): boolean {
  if (event.payloadVersion !== 1) return false;
  const p = event.payload as Record<string, unknown>;
  if (event.type === ORDER_PLACED)
    return (
      event.aggregate.kind === 'Order' &&
      exactKeys(p, ['orderId', 'total']) &&
      isId(p.orderId) &&
      p.orderId === event.aggregate.id &&
      isMoney(p.total, event.scope.currencyCode)
    );
  if (event.type === PAYMENT_OBSERVED)
    return (
      event.aggregate.kind === 'Payment' &&
      exactKeys(p, ['paymentId', 'observedState', 'amount']) &&
      isId(p.paymentId) &&
      p.paymentId === event.aggregate.id &&
      typeof p.observedState === 'string' &&
      Object.hasOwn(RANK, p.observedState) &&
      isMoney(p.amount, event.scope.currencyCode)
    );
  return false;
}

// Un identifiant Vendure est un entier positif dans cette installation ; tout autre texte est inconnu.
const vendureId = (id: string) => (/^[1-9][0-9]{0,9}$/.test(id) && Number(id) <= 2147483647 ? id : null);

async function authoritativeOrder(manager: EntityManager, orderId: string) {
  const id = vendureId(orderId);
  return id ? manager.getRepository(Order).findOne({ where: { id }, relations: { channels: true } }) : null;
}

// Le canal par défaut est transversal : une commande appartient au marché de son autre canal s'il existe.
export function marketChannel(order: Order, defaultChannelId: string): Channel | undefined {
  return (
    order.channels.find((c) => String(c.id) !== defaultChannelId) ??
    order.channels.find((c) => String(c.id) === defaultChannelId)
  );
}

export async function defaultChannelId(manager: EntityManager) {
  const [row] = await manager.query(`SELECT id FROM channel WHERE code='__default_channel__'`);
  return String(row.id);
}

export interface ProjectionContext {
  operations: OperationsOptions;
  measurement: MeasurementOptions;
  notes: Note[];
  // Posé par apply quand Vendure ne confirme pas l'événement : la réception doit rester rejouable.
  unconfirmed?: boolean;
}

// Écrit les faits depuis Vendure, jamais depuis la charge de l'événement. L'événement déclenche la
// lecture et doit s'accorder avec elle ; sinon rien n'est écrit et une note décrit l'écart.
// Retourne le rang du paiement de référence (1 autorisé, 2 réglé), 1 pour une commande, ou null.
export async function projectFromAuthority(
  manager: EntityManager,
  context: ProjectionContext,
  event: Event,
): Promise<number | null> {
  const shopId = context.operations.shopId;
  const source = sourceOf(context.measurement, event)!;
  const refuse = (code: string, extra: Record<string, unknown> = {}) => {
    context.notes.push({
      kind: 'authority_mismatch',
      ref: eventRef(event),
      channelId: event.scope.channelId,
      day: null,
      detail: { code, type: event.type, aggregateId: event.aggregate.id, ...extra },
    });
    return null;
  };
  let payment: Payment | null = null;
  let orderId: string;
  if (event.type === PAYMENT_OBSERVED) {
    const id = vendureId(event.aggregate.id);
    payment = id ? await manager.getRepository(Payment).findOne({ where: { id }, relations: { order: true } }) : null;
    if (!payment) return refuse('PAYMENT_UNKNOWN');
    orderId = String(payment.order.id);
  } else orderId = event.aggregate.id;

  const order = await authoritativeOrder(manager, orderId);
  if (!order) return refuse('ORDER_UNKNOWN');
  if (!order.orderPlacedAt) return refuse('ORDER_NOT_PLACED');
  const channel = marketChannel(order, await defaultChannelId(manager));
  const market = channel && marketFor(context.operations, channel);
  if (!channel || !market || String(channel.id) !== event.scope.channelId || market.marketId !== event.scope.marketId)
    return refuse('MARKET_MISMATCH');
  if (order.currencyCode !== event.scope.currencyCode) return refuse('CURRENCY_MISMATCH');
  const payload = event.payload as { total?: Money; amount?: Money; observedState?: string };
  if (payload.total && payload.total.minor !== order.totalWithTax)
    return refuse('TOTAL_MISMATCH', { claimed: payload.total.minor, authority: order.totalWithTax });

  let rank = 1;
  if (payment) {
    rank = AUTHORITY_RANK[payment.state] ?? 0;
    if (payload.amount!.minor !== payment.amount)
      return refuse('AMOUNT_MISMATCH', { claimed: payload.amount!.minor, authority: payment.amount });
    if (rank < RANK[payload.observedState!])
      return refuse('AHEAD_OF_AUTHORITY', { claimed: payload.observedState, authority: payment.state });
  }
  const fixture = source.fixture === true;
  await manager.query(
    `INSERT INTO s22_order_fact(shop_id,order_id,channel_id,market_id,currency,placed_at,total_minor,source_module,fixture,event_id)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT(shop_id,order_id) DO UPDATE SET total_minor=EXCLUDED.total_minor,
       fixture=s22_order_fact.fixture AND EXCLUDED.fixture`,
    [
      shopId,
      orderId,
      String(channel.id),
      market.marketId,
      order.currencyCode,
      order.orderPlacedAt,
      order.totalWithTax,
      source.module,
      fixture,
      event.eventId,
    ],
  );
  if (payment)
    // La garde sur le rang interdit toute rétrogradation, quel que soit l'ordre d'arrivée.
    await manager.query(
      `INSERT INTO s22_payment_fact(shop_id,payment_id,order_id,rank,amount_minor,currency,source_module,fixture,event_id)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT(shop_id,payment_id) DO UPDATE SET rank=EXCLUDED.rank, event_id=EXCLUDED.event_id,
         source_module=EXCLUDED.source_module, fixture=EXCLUDED.fixture
       WHERE s22_payment_fact.rank < EXCLUDED.rank`,
      [shopId, String(payment.id), orderId, rank, payment.amount, order.currencyCode, source.module, fixture, event.eventId],
    );
  return rank;
}

// Identifiant stable : le renommer rouvrirait la déduplication et les curseurs de chaque agrégat.
export function commerceConsumer(context: ProjectionContext): Consumer {
  return {
    id: COMMERCE_CONSUMER,
    accepts: (event) => COMMERCE_TYPES.has(event.type) && sourceOf(context.measurement, event) !== undefined,
    validatePayload: validCommercePayload,
    // Le contrat S12 d'apply ne retourne rien : le refus de l'autorité est signalé par le contexte.
    async apply(manager, event) {
      if ((await projectFromAuthority(manager, context, event)) === null) context.unconfirmed = true;
    },
    // Trou de séquence ou source sans séquence : la lecture de Vendure fait foi.
    reconcile: (manager, event) => projectFromAuthority(manager, context, event),
  };
}
