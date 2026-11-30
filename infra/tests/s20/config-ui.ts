import type { VendureConfig } from '@vendure/core';
import { config as base } from '../../../apps/commerce/src/g1-config';
import { CheckoutPlugin } from '../../../apps/commerce/src/plugins/checkout/checkout.plugin';

// Lecture du schéma par le build du Dashboard seulement. L'API de recette utilise config.cjs.
export const config: VendureConfig = { ...base, plugins: [...base.plugins!, CheckoutPlugin.init()] };
