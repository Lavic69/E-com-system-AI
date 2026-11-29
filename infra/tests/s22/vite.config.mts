import { LanguageCode } from '@vendure/common/lib/generated-types';
import { vendureDashboardPlugin } from '@vendure/dashboard/vite';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { defineConfig } from 'vite';

// Dashboard de recette S22b : mêmes réglages que apps/dashboard/vite.config.mts, avec une configuration
// d'introspection qui inscrit le plugin de mesure.
const root = process.cwd();
process.env.ECOM_PROJECT_ROOT = root;
process.env.VENDURE_DISABLE_TELEMETRY = 'true';
const session = JSON.parse(readFileSync(process.env.ECOM_SESSION_FILE!, 'utf8'));
export default defineConfig({
  base: '/dashboard/',
  cacheDir: path.join(root, '.cache/s22-vite'),
  build: { outDir: path.join(root, '.cache/s22-dashboard'), emptyOutDir: true, reportCompressedSize: false },
  server: {
    host: '127.0.0.1',
    port: session.dashboardPort,
    strictPort: true,
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.data/**', '**/.local-coordination/**'] },
  },
  plugins: [
    vendureDashboardPlugin({
      vendureConfigPath: pathToFileURL(path.join(root, 'infra/tests/s22/config-ui.ts')),
      vendureConfigExport: 'config',
      i18n: { defaultLanguage: LanguageCode.fr, availableLanguages: [LanguageCode.fr, LanguageCode.en], defaultLocale: 'fr-BE', availableLocales: ['fr-BE', 'en-US'] },
      api: { host: 'http://127.0.0.1', port: session.apiPort },
      pathAdapter: { sourceRoot: root },
      gqlOutputPath: path.join(root, '.cache/s22-gql'),
      tempCompilationDir: path.join(root, '.cache/s22-vendure'),
    }),
  ],
});
