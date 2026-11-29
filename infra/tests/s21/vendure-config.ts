import { dummyPaymentHandler, TransactionalConnection, VendureConfig } from '@vendure/core';
import { hkdfSync } from 'node:crypto';
import path from 'node:path';
import { config as integrated } from '../../../apps/commerce/src/vendure-config';
import { ContentPlugin } from '../../../apps/commerce/src/plugins/content/content.plugin';
import { fail } from '../../../apps/commerce/src/plugins/content/document';
import { PublicationPlugin } from '../../../apps/commerce/src/plugins/publication/publication.plugin';
import { readSession } from '../../../apps/commerce/src/runtime';

// S21 recipe: the G1 composition plus the publication plugin and its candidate migration, without touching the shared registry.
const session = readSession() as ReturnType<typeof readSession> & { storefrontPort?: number };
export const previewSecret = Buffer.from(hkdfSync('sha256', session.cookieSecret, '', 'ecom-storefront-preview-v1', 32)).toString('hex');
const storefrontUrl = process.env.S21_STOREFRONT_URL ?? `http://127.0.0.1:${session.storefrontPort ?? 3102}`;
const migrations = (integrated.dbConnectionOptions.migrations ?? []) as string[];


// SIMULATION of S51, which does not exist: an "experiment registry" reduced to one recipe table. It only proves that
// the protection point is called before a publication or a rollback moves the pointer. It is not an experiment engine.
let simulationConnection: TransactionalConnection | undefined;
export const simulatedS51Table = 's21_simulated_s51_protection';
export const bindSimulatedS51 = (connection: TransactionalConnection) => { simulationConnection = connection; };
ContentPlugin.protection = {
  async assertEditable(ctx, page) {
    if (!simulationConnection) return;
    const rows = await simulationConnection.getRepository(ctx, page.constructor).query(`SELECT 1 FROM ${simulatedS51Table} WHERE page_id = $1 AND active`, [page.id]);
    if (rows.length) fail('EDIT_RESERVED', 'Cette page est protégée par une expérience (simulation S51 de recette).');
  },
};

export const config: VendureConfig = {
  ...integrated,
  // Vendure's dummy handler, no provider: it creates real local orders and payments for the rollback comparison.
  paymentOptions: { ...integrated.paymentOptions, paymentMethodHandlers: [dummyPaymentHandler] },
  dbConnectionOptions: {
    ...integrated.dbConnectionOptions,
    migrations: [...migrations, path.join(__dirname, '../../../apps/commerce/src/plugins/publication/migrations/*.{js,ts}')],
  },
  plugins: [...(integrated.plugins ?? []), PublicationPlugin.init({
    previewSecret, storefrontUrl,
    // Interruption tests: the process is killed once the switch is written but not committed, or right after its commit.
    // Free theme code stays closed unless the recipe names the Deno binary (S21e); the flag states what is accepted.
    ...(process.env.S21_THEME_CODE_DENO ? { themeCode: { acceptUnprovenSystemIsolation: true, denoPath: process.env.S21_THEME_CODE_DENO,
      workDir: path.join(session.dataDir, 'theme-code'), limits: { timeMs: 1500 } } } : {}),
    onReleaseStep: step => { if (process.env.S21_KILL_AT === step) process.kill(process.pid, 'SIGKILL'); },
  })],
};
