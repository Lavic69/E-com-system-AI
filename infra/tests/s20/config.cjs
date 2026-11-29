require('reflect-metadata');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { LanguageCode, PaymentMethodHandler } = require('@vendure/core');
// Composition de recette S20 : configuration intégrée G1, plus le plugin checkout. Le registre
// commun n'est pas modifié ; son raccordement est décrit dans docs/livraisons/S20/RESULTAT.md.
const { config: base } = require('../../../apps/commerce/dist/vendure-config');
const { CheckoutPlugin } = require('../../../apps/commerce/dist/plugins/checkout/checkout.plugin');
const { SimulatorPaymentProvider } = require('../../../apps/commerce/dist/plugins/checkout/payment-provider');
const { LocalMailTransport } = require('../../../apps/commerce/dist/plugins/operations/local-mail');

// Moyen de paiement fictif, local à la recette : il sert seulement à franchir les transitions
// natives de paiement et à éprouver la garde. Le paiement par prestataire passe par `payCheckout`.
const testPayment = new PaymentMethodHandler({
  code: 's20-test-payment',
  description: [{ languageCode: LanguageCode.en, value: 'S20 local test payment' }],
  args: {},
  createPayment: (_ctx, _order, amount, _args, metadata) => ({
    amount, state: metadata.authorizeOnly ? 'Authorized' : 'Settled', transactionId: randomUUID(),
  }),
  settlePayment: () => ({ success: true }),
});

// Simulateur de paiement et récepteur email locaux. Le secret de signature vient de la session de
// recette, jamais du dépôt. Sans simulateur déclaré, le paiement par prestataire est indisponible.
const provider = process.env.S20_PROVIDER && new SimulatorPaymentProvider({
  origin: process.env.S20_PROVIDER, accountId: 's20-payment-account', webhookSecret: process.env.S20_WEBHOOK_SECRET,
  timeoutMs: Number(process.env.S20_PROVIDER_TIMEOUT_MS ?? 1500),
});
if (provider) {
  // Arrêt brutal de l'API après la persistance de la tentative et avant toute transmission.
  const create = provider.create.bind(provider);
  provider.create = (key, digest, request) => {
    if (process.env.S20_CRASH_BEFORE_SEND && request.instrument === 'sim_crash_before_send') process.kill(process.pid, 'SIGKILL');
    return create(key, digest, request);
  };
}

const config = {
  ...base,
  paymentOptions: { ...base.paymentOptions, paymentMethodHandlers: [testPayment] },
  plugins: [...base.plugins, CheckoutPlugin.init({
    reservationTtlMs: Number(process.env.S20_RESERVATION_TTL_MS ?? 15 * 60_000),
    sweepIntervalMs: Number(process.env.S20_SWEEP_MS ?? 0),
    ...(provider ? { payment: { provider, leaseMs: Number(process.env.S20_PAYMENT_LEASE_MS ?? 2500),
      reconcileAfterMs: Number(process.env.S20_RECONCILE_MS ?? 0) } } : {}),
    ...(process.env.S20_MAIL_RECEIVER ? { confirmation: {
      transport: new LocalMailTransport(process.env.S20_MAIL_RECEIVER, 1500), connectionId: 's20-local-mail', accountId: 's20-mail-account',
      leaseMs: Number(process.env.S20_MAIL_LEASE_MS ?? 2500), resendWhenAbsent: true } } : {}),
  })],
  dbConnectionOptions: {
    ...base.dbConnectionOptions,
    migrations: [...base.dbConnectionOptions.migrations,
      path.resolve(__dirname, '../../../apps/commerce/dist/plugins/checkout/migrations/*.js')],
  },
};
module.exports = { config };
