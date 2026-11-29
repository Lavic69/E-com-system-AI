import { VendureConfig } from '@vendure/core';
import { hkdfSync } from 'node:crypto';
import path from 'node:path';
import { config as integrated } from '../../../apps/commerce/src/vendure-config';
import { PublicationPlugin } from '../../../apps/commerce/src/plugins/publication/publication.plugin';
import { readSession } from '../../../apps/commerce/src/runtime';

// S21 recipe: the G1 composition plus the publication plugin and its candidate migration, without touching the shared registry.
const session = readSession() as ReturnType<typeof readSession> & { storefrontPort?: number };
export const previewSecret = Buffer.from(hkdfSync('sha256', session.cookieSecret, '', 'ecom-storefront-preview-v1', 32)).toString('hex');
const storefrontUrl = process.env.S21_STOREFRONT_URL ?? `http://127.0.0.1:${session.storefrontPort ?? 3102}`;
const migrations = (integrated.dbConnectionOptions.migrations ?? []) as string[];

export const config: VendureConfig = {
  ...integrated,
  dbConnectionOptions: {
    ...integrated.dbConnectionOptions,
    migrations: [...migrations, path.join(__dirname, '../../../apps/commerce/src/plugins/publication/migrations/*.{js,ts}')],
  },
  plugins: [...(integrated.plugins ?? []), PublicationPlugin.init({ previewSecret, storefrontUrl })],
};
