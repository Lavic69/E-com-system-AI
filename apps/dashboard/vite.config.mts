import { LanguageCode } from '@vendure/common/lib/generated-types';
import { vendureDashboardPlugin } from '@vendure/dashboard/vite';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defineConfig } from 'vite';

const directory = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(directory, '../..');
process.env.ECOM_PROJECT_ROOT = root;
process.env.VENDURE_DISABLE_TELEMETRY = 'true';
const session = JSON.parse(readFileSync(
  process.env.ECOM_SESSION_FILE ?? path.join(root, '.data/v0-s00-a/session.json'), 'utf8',
));

const urbanist = "Urbanist, system-ui, sans-serif";
const papier = {
  background: '#F3F5F6', surface: '#F3F5F6', foreground: '#163144', card: '#FFFFFF', 'card-foreground': '#163144',
  popover: '#FFFFFF', 'popover-foreground': '#163144', primary: '#163144', 'primary-foreground': '#FFFFFF',
  secondary: '#E9EEF0', 'secondary-foreground': '#163144', muted: '#F0F3F4', 'muted-foreground': '#45606F',
  accent: '#E9EEF0', 'accent-foreground': '#163144', brand: '#163144', 'brand-foreground': '#FFFFFF',
  destructive: '#A0403A', 'destructive-subtle': '#FAE8E5', 'destructive-subtle-foreground': '#A0403A',
  success: '#1D6A50', 'success-subtle': '#DFF3EB', 'success-subtle-foreground': '#1D6A50',
  warning: '#875810', 'warning-subtle': '#FAEFD8', 'warning-subtle-foreground': '#875810',
  info: '#1B405B', 'neutral-subtle': '#E9EEF0',
  border: 'rgba(22, 49, 68, .09)', input: 'rgba(22, 49, 68, .16)', 'control-border': 'rgba(22, 49, 68, .16)', ring: '#1B405B',
  sidebar: '#FBFCFC', 'sidebar-foreground': '#163144', 'sidebar-primary': '#163144', 'sidebar-primary-foreground': '#FFFFFF',
  'sidebar-accent': '#E9EEF0', 'sidebar-accent-foreground': '#163144', 'sidebar-border': 'rgba(22, 49, 68, .06)', 'sidebar-ring': '#1B405B',
  'chart-1': '#1B405B', 'chart-2': '#1D6A50', 'chart-3': '#875810', 'chart-4': '#627A87', 'chart-5': '#9DADB5',
  'font-sans': urbanist, 'font-heading': urbanist, 'font-body': urbanist,
};

export default defineConfig({
  base: '/dashboard/',
  cacheDir: path.join(root, '.cache/vite', session.id),
  build: { outDir: path.join(directory, 'dist', session.id), emptyOutDir: true, reportCompressedSize: false },
  server: {
    host: '127.0.0.1',
    port: session.dashboardPort,
    strictPort: true,
    fs: {
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.data/**', '**/.local-coordination/**'],
    },
  },
  plugins: [
    vendureDashboardPlugin({
      vendureConfigPath: pathToFileURL(path.join(root, 'apps/commerce/src/vendure-config.ts')),
      i18n: { defaultLanguage: LanguageCode.fr, availableLanguages: [LanguageCode.fr, LanguageCode.en], defaultLocale: 'BE', availableLocales: ['BE', 'FR', 'US'] },
      // PROTOTYPE JETABLE : direction Papier. Mêmes valeurs en sombre pour éprouver « thème clair seulement ».
      theme: { light: papier, dark: papier, additionalStylesheets: [path.join(directory, 'src/extensions/prototype-papier/papier.css')] },
      api: { host: 'http://127.0.0.1', port: session.apiPort },
      gqlOutputPath: path.join(root, '.cache/gql', session.id),
      tempCompilationDir: path.join(root, '.cache/vendure', session.id),
    }),
  ],
});
