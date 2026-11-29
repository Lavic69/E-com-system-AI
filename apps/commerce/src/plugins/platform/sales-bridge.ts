import type { EntityManager } from 'typeorm';
import { CHECKOUT_EVENTS, CHECKOUT_EVENT_SOURCE, isCheckoutEvent } from '../checkout/events';
import { ORDER_PLACED, PAYMENT_OBSERVED } from '../measurement/commerce';
import type { Event, Money } from '../operations/contracts';
import { appendEvent } from '../operations/journal';

/**
 * Raccordement G2 entre l'émetteur S20 et le consommateur S22. Une commande confirmée par le checkout
 * (`checkout.order.confirmed`, seul événement qui vaut vente) devient les deux événements que la mesure
 * sait lire : la commande passée et son paiement. Ils sont écrits dans le journal de sortie, où la mesure
 * exige de les retrouver, puis remis comme tout autre événement.
 *
 * La dérivation est déterministe : identifiants, dates et contenu ne dépendent que de l'événement source.
 * Une remise répétée de la source réécrit donc les mêmes lignes, sans doublon ni conflit.
 */
export function salesEvents(source: Event): Event[] {
  if (source.type !== CHECKOUT_EVENTS.orderConfirmed || !isCheckoutEvent(source)) return [];
  const payload = source.payload as { orderId: string; vendurePaymentId: string; orderState: string; total: Money };
  const derive = (suffix: string, type: string, aggregate: { kind: string; id: string }, body: Record<string, unknown>): Event => {
    const key = `${source.eventId}:${suffix}`;
    return {
      eventId: key, schemaVersion: 1, type, payloadVersion: 1, scope: source.scope,
      source: { ...CHECKOUT_EVENT_SOURCE, sourceEventId: key }, deduplicationKey: key,
      occurredAt: source.occurredAt, receivedAt: source.occurredAt, recordedAt: source.occurredAt,
      aggregate: { shopId: source.aggregate.shopId, ...aggregate },
      // Aucune séquence garantie par agrégat de mesure : la lecture de Vendure fait foi à la réception.
      sequence: null, correlationId: source.correlationId, causationId: source.eventId, payload: body,
    };
  };
  return [
    derive('placed', ORDER_PLACED, { kind: 'Order', id: payload.orderId }, { orderId: payload.orderId, total: payload.total }),
    derive('payment', PAYMENT_OBSERVED, { kind: 'Payment', id: payload.vendurePaymentId }, {
      paymentId: payload.vendurePaymentId, observedState: payload.orderState === 'PaymentSettled' ? 'settled' : 'authorized', amount: payload.total,
    }),
  ];
}

/** À appeler dans une transaction, avant d'acquitter l'événement source. */
export async function bridgeCheckoutEvent(manager: EntityManager, source: Event) {
  for (const event of salesEvents(source)) await appendEvent(manager, event);
}
