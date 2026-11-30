import type { VendureConfig } from '@vendure/core';
import { config as base } from '../../../apps/commerce/src/foundation-config';
import { MeasurementPlugin } from '../../../apps/commerce/src/plugins/measurement/measurement.plugin';
import { OperationsPlugin } from '../../../apps/commerce/src/plugins/operations/operations.plugin';

// Introspection du Dashboard uniquement : l'API de recette tourne avec config.cjs. Ne remplace pas
// vendure-config.ts, où l'intégrateur inscrira MeasurementPlugin.
export const config: VendureConfig = {
  ...base,
  plugins: [
    ...base.plugins!,
    OperationsPlugin.init({
      shopId: 's22-introspection',
      policyVersion: 's22-introspection',
      markets: {},
      transports: {},
      adapters: [
        {
          kind: 's22-none',
          capability: 'none',
          permission: 'ApplyOperations',
          mode: 'transactional',
          prepare: async () => {
            throw new Error('INTROSPECTION_ONLY');
          },
        },
      ],
    }),
    MeasurementPlugin.init({ sources: [{ kind: 'server', module: 's20-fixture', accountId: null, fixture: true }] }),
  ],
};
