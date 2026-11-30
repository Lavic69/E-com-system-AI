import { VendureConfig } from '@vendure/core';
import { hkdfSync } from 'node:crypto';
import path from 'node:path';
import { config as g1 } from './g1-config';
import { CheckoutPlugin } from './plugins/checkout/checkout.plugin';
import { CHECKOUT_EVENT_SOURCE } from './plugins/checkout/events';
import { SimulatorPaymentProvider } from './plugins/checkout/payment-provider';
import { MeasurementPlugin } from './plugins/measurement/measurement.plugin';
import { LocalMailTransport } from './plugins/operations/local-mail';
import { PublicationPlugin } from './plugins/publication/publication.plugin';
import { readSession } from './runtime';

/**
 * Composition G2 : G1, puis checkout (S20), publication (S21) et mesure (S22).
 * `g1-config.ts` garde la composition G1 pour les recettes des lots et l'essai de montée de version.
 */
const session = readSession();
const local = (name: string) => {
  const value = process.env[name];
  if (!value) return undefined;
  const url = new URL(value);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1') throw new Error(`${name} doit désigner 127.0.0.1.`);
  return url.origin;
};
// Les deux services ci-dessous sont des simulateurs locaux. Sans eux, le paiement par prestataire est
// refusé et la commande est confirmée sans message : aucun fournisseur réel n'est raccordé en G2.
const simulator = local('ECOM_PAYMENT_SIMULATOR_URL');
const mail = local('ECOM_LOCAL_MAIL_URL');
const migrations = (g1.dbConnectionOptions.migrations ?? []) as string[];

export const config: VendureConfig = {
  ...g1,
  dbConnectionOptions: {
    ...g1.dbConnectionOptions,
    // Ordre appliqué : celui des horodatages, tous dossiers confondus (voir docs/livraisons/G2/DECISIONS.md).
    migrations: [
      ...migrations,
      path.join(__dirname, 'plugins/checkout/migrations/*.{js,ts}'),
      path.join(__dirname, 'plugins/measurement/migrations/*.{js,ts}'),
      path.join(__dirname, 'plugins/publication/migrations/*.{js,ts}'),
    ],
  },
  plugins: [
    ...g1.plugins!,
    CheckoutPlugin.init({
      ...(simulator && session.paymentWebhookSecret ? {
        payment: { provider: new SimulatorPaymentProvider({ origin: simulator, accountId: 'local-payment-simulator', webhookSecret: session.paymentWebhookSecret }) },
      } : {}),
      ...(mail ? {
        confirmation: { transport: new LocalMailTransport(mail), connectionId: 'local-mail', accountId: 'local-mail-account', resendWhenAbsent: true },
      } : {}),
    }),
    PublicationPlugin.init({
      previewSecret: session.storefrontPreviewSecret ??
        Buffer.from(hkdfSync('sha256', session.cookieSecret, '', 'ecom-storefront-preview-v1', 32)).toString('hex'),
      storefrontUrl: `http://127.0.0.1:${session.storefrontPort ?? 3101}`,
    }),
    // Seule source de ventes : les événements du checkout, traduits par le raccordement de PlatformPlugin.
    MeasurementPlugin.init({ sources: [{ ...CHECKOUT_EVENT_SOURCE }] }),
  ],
};
