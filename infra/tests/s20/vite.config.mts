import { LanguageCode } from '@vendure/common/lib/generated-types';
import { vendureDashboardPlugin } from '@vendure/dashboard/vite';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defineConfig } from 'vite';

// Composition de recette S20 : Dashboard commun, plus l'extension checkout. Le thème reprend les
// valeurs S01 de apps/dashboard/vite.config.mts ; le raccordement commun reste à l'intégrateur.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
process.env.ECOM_PROJECT_ROOT = root;
process.env.VENDURE_DISABLE_TELEMETRY = 'true';
process.env.ECOM_SESSION_FILE ??= path.join(root, '.data/v2-s20-a/session.json');
const session = JSON.parse(readFileSync(process.env.ECOM_SESSION_FILE, 'utf8'));

export default defineConfig({
  root: path.join(root, 'apps/dashboard'), base: '/dashboard/',
  cacheDir: path.join(root, '.cache/s20/vite'),
  build: { outDir: path.join(root, 'apps/dashboard/dist', session.id), emptyOutDir: true, reportCompressedSize: false },
  server: { host: '127.0.0.1', port: session.dashboardPort, strictPort: true,
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.data/**', '**/.local-coordination/**'] } },
  plugins: [vendureDashboardPlugin({
    vendureConfigPath: pathToFileURL(path.join(root, 'infra/tests/s20/config-ui.ts')),
    vendureConfigExport: 'config',
    i18n: { defaultLanguage: LanguageCode.fr, availableLanguages: [LanguageCode.fr, LanguageCode.en], defaultLocale: 'fr-BE', availableLocales: ['fr-BE', 'en-US'] },
    theme: { light: {
      background: '#f6f5f1', foreground: '#242925', card: '#fcfbf8', 'card-foreground': '#242925',
      popover: '#fffefa', 'popover-foreground': '#242925', primary: '#2856ba', 'primary-foreground': '#ffffff',
      secondary: '#efeee8', 'secondary-foreground': '#505750', muted: '#efeee8', 'muted-foreground': '#646b64',
      accent: '#efeee8', 'accent-foreground': '#242925', destructive: '#a03d36',
      border: '#dcded6', input: '#858e84', ring: '#2856ba', sidebar: '#f6f5f1',
      'sidebar-foreground': '#242925', 'sidebar-primary': '#2856ba', 'sidebar-primary-foreground': '#ffffff',
      'sidebar-accent': '#efeee8', 'sidebar-accent-foreground': '#242925', 'sidebar-border': '#dcded6', 'sidebar-ring': '#2856ba',
    } },
    api: { host: 'http://127.0.0.1', port: session.apiPort },
    gqlOutputPath: path.join(root, '.cache/s20/gql'),
    tempCompilationDir: path.join(root, '.cache/s20/vendure'),
  })],
});
