import { Injector, LanguageCode, Order, OrderProcess, OrderState, PaymentMethodEligibilityChecker, PaymentMethodHandler, RequestContext, StockAllocationStrategy } from '@vendure/core';
import { CheckoutRefusal, CheckoutService } from './checkout.service';
import { CheckoutPaymentService, PROVIDER_HANDLER_CODE } from './payment.service';

/**
 * Alloue à l'entrée en paiement, jamais à l'autorisation ni au règlement : le processus natif
 * verrouille alors les niveaux, relit le disponible et alloue dans une seule transaction.
 */
export class ReserveAtCheckoutStrategy implements StockAllocationStrategy {
  shouldAllocateStock(_ctx: RequestContext, _from: OrderState, to: OrderState, _order: Order) { return to === 'ArrangingPayment'; }
}

type Hooks = Pick<OrderProcess<never>, 'onTransitionStart' | 'onTransitionEnd'>;
function withService(hooks: (service: () => CheckoutService, payments: () => CheckoutPaymentService) => Hooks): OrderProcess<never> {
  let service: CheckoutService;
  let payments: CheckoutPaymentService;
  return {
    init(injector: Injector) { service = injector.get(CheckoutService); payments = injector.get(CheckoutPaymentService); },
    ...hooks(() => service, () => payments),
  };
}

/** Placé avant le processus natif : la commande est verrouillée avant les niveaux de stock. */
export const checkoutGuardProcess = withService(service => ({
  onTransitionStart: (from, to, { ctx, order }) => service().guardTransition(ctx, from, to, order),
}));

/**
 * Placé après le processus natif : il enregistre les allocations que celui-ci vient de créer, puis,
 * à la sortie payée, confirme la commande (événement de vente et message) dans la même transaction.
 */
export const checkoutRecordProcess = withService((service, payments) => ({
  onTransitionEnd: async (from, to, { ctx, order }) => {
    await service().recordTransition(ctx, from, to, order);
    if (from === 'ArrangingPayment' && (to === 'PaymentAuthorized' || to === 'PaymentSettled')) await payments().confirmOrder(ctx, order.id, to);
  },
}));

let paymentService: CheckoutService;
/**
 * À associer à chaque moyen de paiement : le moteur l'interroge avant d'appeler le prestataire.
 * La garde de transition reste le dernier rempart, mais elle agit après l'appel.
 */
export const reservationCurrentChecker = new PaymentMethodEligibilityChecker({
  code: 'checkout-reservation-current',
  description: [
    { languageCode: LanguageCode.en, value: 'Requires a current stock reservation on the confirmed quote' },
    { languageCode: LanguageCode.fr, value: 'Exige une réservation de stock en cours sur le devis confirmé' },
  ],
  args: {},
  init(injector) { paymentService = injector.get(CheckoutService); },
  check: async (ctx, order) => (await paymentService.paymentRefusal(ctx, order)) ?? true,
});

let settlementService: CheckoutService;
/**
 * Moyen de paiement du prestataire. Il n'appelle personne : il inscrit dans le moteur un règlement
 * déjà rapproché par `CheckoutPaymentService`, dans la transaction de ce rapprochement. Appelé
 * directement par `addPaymentToOrder`, il refuse : le navigateur ne confirme jamais un paiement.
 */
export const providerPaymentHandler = new PaymentMethodHandler({
  code: PROVIDER_HANDLER_CODE,
  description: [
    { languageCode: LanguageCode.en, value: 'Payment provider (settlement recorded by the checkout)' },
    { languageCode: LanguageCode.fr, value: 'Prestataire de paiement (règlement enregistré par le checkout)' },
  ],
  args: {},
  init(injector) { settlementService = injector.get(CheckoutService); },
  createPayment(ctx, order, amount) {
    const grant = settlementService.settlementGrant(ctx, order.id);
    if (!grant || grant.amountMinor !== amount) throw new CheckoutRefusal('CHECKOUT_PAYMENT_ATTEMPT_REQUIRED');
    return { amount, state: 'Settled' as const, transactionId: grant.providerPaymentId, metadata: { attemptId: grant.attemptId } };
  },
  settlePayment: () => ({ success: true }),
});
