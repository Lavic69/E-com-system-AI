import { VendureConfig } from '@vendure/core';
import { hkdfSync } from 'node:crypto';
import { config as integrated } from '../../../apps/commerce/src/vendure-config';
import { PublicationPlugin } from '../../../apps/commerce/src/plugins/publication/publication.plugin';
import { readSession } from '../../../apps/commerce/src/runtime';

// S21 recipe: the G1 composition plus the publication plugin, without touching the shared registry.
const session = readSession() as ReturnType<typeof readSession> & { storefrontPort?: number };
export const previewSecret = Buffer.from(hkdfSync('sha256', session.cookieSecret, '', 'ecom-storefront-preview-v1', 32)).toString('hex');
const storefrontUrl = process.env.S21_STOREFRONT_URL ?? `http://127.0.0.1:${session.storefrontPort ?? 3102}`;

export const config: VendureConfig = {
  ...integrated,
  plugins: [...(integrated.plugins ?? []), PublicationPlugin.init({ previewSecret, storefrontUrl })],
};
