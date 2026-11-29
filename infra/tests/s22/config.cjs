require('reflect-metadata');
const { dummyPaymentHandler } = require('@vendure/core');
const { config: base } = require('../../../apps/commerce/dist/foundation-config');
const { readSession } = require('../../../apps/commerce/dist/runtime');
const { OperationsPlugin } = require('../../../apps/commerce/dist/plugins/operations/operations.plugin');
const { refuse } = require('../../../apps/commerce/dist/plugins/operations/contracts');
const {
  Operations1792513200000,
} = require('../../../apps/commerce/dist/plugins/operations/migrations/1792513200000-Operations');
const { MeasurementPlugin } = require('../../../apps/commerce/dist/plugins/measurement/measurement.plugin');
const {
  MeasurementS221795979173000,
} = require('../../../apps/commerce/dist/plugins/measurement/migrations/1795979173000-MeasurementS22');

const session = readSession();
// Configuration de recette S22 : socle G0, journal S12 et mesure. Elle ne remplace pas vendure-config.ts.
const config = {
  ...base,
  // Paiement fictif de Vendure, sans prestataire : il crée de vraies commandes et de vrais paiements locaux.
  paymentOptions: { paymentMethodHandlers: [dummyPaymentHandler] },
  plugins: [
    ...base.plugins,
    OperationsPlugin.init({
      shopId: session.shopId,
      policyVersion: 's22-test-policy-1',
      markets: {},
      marketForChannel: (channel) => {
        const currencies = channel.availableCurrencyCodes.map(String).filter((code) => code === 'EUR' || code === 'USD');
        return currencies.length
          ? { marketId: `vendure-channel:${channel.id}`, languages: channel.availableLanguageCodes, currencies }
          : undefined;
      },
      // S12 exige un adaptateur ; celui-ci refuse tout effet.
      adapters: [
        {
          kind: 's22-none',
          capability: 'none',
          permission: 'ApplyOperations',
          mode: 'transactional',
          prepare: async () => refuse('TARGET_ADAPTER_UNAVAILABLE'),
          apply: async () => refuse('TARGET_ADAPTER_UNAVAILABLE'),
        },
      ],
      transports: {},
      leaseMs: Number(process.env.S22_LEASE_MS ?? 300),
    }),
    MeasurementPlugin.init({
      // FIXTURE : émetteur de remplacement en attendant la source S20.
      sources: [
        { kind: 'server', module: 's20-fixture', accountId: null, fixture: true },
        { kind: 'provider', module: 's20-fixture-provider', accountId: 'fixture-account', fixture: true },
      ],
      dailyHitsPerSession: 5,
    }),
  ],
  dbConnectionOptions: {
    ...base.dbConnectionOptions,
    migrations: [...base.dbConnectionOptions.migrations, Operations1792513200000, MeasurementS221795979173000],
  },
};
module.exports = { config };
