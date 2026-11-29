import { Injector, LanguageCode, Order, OrderProcess, OrderState, PaymentMethodEligibilityChecker, RequestContext, StockAllocationStrategy } from '@vendure/core';
import { CheckoutService } from './checkout.service';

/**
 * Alloue à l'entrée en paiement, jamais à l'autorisation ni au règlement : le processus natif
 * verrouille alors les niveaux, relit le disponible et alloue dans une seule transaction.
 */
export class ReserveAtCheckoutStrategy implements StockAllocationStrategy {
  shouldAllocateStock(_ctx: RequestContext, _from: OrderState, to: OrderState, _order: Order) { return to === 'ArrangingPayment'; }
}

function withService(hooks: (service: () => CheckoutService) => Pick<OrderProcess<never>, 'onTransitionStart' | 'onTransitionEnd'>): OrderProcess<never> {
  let service: CheckoutService;
  return { init(injector: Injector) { service = injector.get(CheckoutService); }, ...hooks(() => service) };
}

/** Placé avant le processus natif : la commande est verrouillée avant les niveaux de stock. */
export const checkoutGuardProcess = withService(service => ({
  onTransitionStart: (from, to, { ctx, order }) => service().guardTransition(ctx, from, to, order),
}));

/** Placé après le processus natif : il enregistre les allocations que celui-ci vient de créer. */
export const checkoutRecordProcess = withService(service => ({
  onTransitionEnd: (from, to, { ctx, order }) => service().recordTransition(ctx, from, to, order),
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
