require('reflect-metadata');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { LanguageCode, PaymentMethodHandler } = require('@vendure/core');
// Composition de recette S20 : configuration intégrée G1, plus le plugin checkout. Le registre
// commun n'est pas modifié ; son raccordement est décrit dans docs/livraisons/S20/RESULTAT.md.
const { config: base } = require('../../../apps/commerce/dist/vendure-config');
const { CheckoutPlugin } = require('../../../apps/commerce/dist/plugins/checkout/checkout.plugin');

// Moyen de paiement fictif, local à la recette : il sert seulement à franchir les transitions
// natives de paiement. L'appel de paiement réel, l'idempotence et les webhooks relèvent de S20b.
const testPayment = new PaymentMethodHandler({
  code: 's20-test-payment',
  description: [{ languageCode: LanguageCode.en, value: 'S20 local test payment' }],
  args: {},
  createPayment: (_ctx, _order, amount, _args, metadata) => ({
    amount, state: metadata.authorizeOnly ? 'Authorized' : 'Settled', transactionId: randomUUID(),
  }),
  settlePayment: () => ({ success: true }),
});

const config = {
  ...base,
  paymentOptions: { ...base.paymentOptions, paymentMethodHandlers: [testPayment] },
  plugins: [...base.plugins, CheckoutPlugin.init({
    reservationTtlMs: Number(process.env.S20_RESERVATION_TTL_MS ?? 15 * 60_000),
    sweepIntervalMs: Number(process.env.S20_SWEEP_MS ?? 0),
  })],
  dbConnectionOptions: {
    ...base.dbConnectionOptions,
    migrations: [...base.dbConnectionOptions.migrations,
      path.resolve(__dirname, '../../../apps/commerce/dist/plugins/checkout/migrations/*.js')],
  },
};
module.exports = { config };
