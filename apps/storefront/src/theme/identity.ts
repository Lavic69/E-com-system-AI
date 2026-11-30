import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

export interface ThemeIdentity {
  name: string;
  version: string;
  /** `name@version+sha256:<first 16 hex>` over the files that change the rendering. */
  id: string;
  digest: string;
  contentSchemas: string[];
  /** Settings document schemas and presets the theme implements (navigation and settings come from the API). */
  settingsSchemas: string[];
  accents: string[];
  fonts: string[];
  css: string;
  cssPath: string;
}

const directory = import.meta.dirname;

export function loadTheme(): ThemeIdentity {
  const manifest = JSON.parse(readFileSync(path.join(directory, 'manifest.json'), 'utf8')) as {
    name: string; version: string; contentSchemas: string[]; settingsSchemas: string[]; accents: string[]; fonts: string[]; files: string[];
  };
  if (!/^[a-z][a-z0-9-]*$/.test(manifest.name) || !/^\d+\.\d+\.\d+$/.test(manifest.version) ||
    !Array.isArray(manifest.contentSchemas) || !manifest.contentSchemas.length || !Array.isArray(manifest.settingsSchemas) ||
    !Array.isArray(manifest.accents) || !manifest.accents.length || !Array.isArray(manifest.fonts) || !manifest.fonts.length) throw new Error('Manifeste de thème invalide.');
  const hash = createHash('sha256');
  for (const file of [...manifest.files].sort()) {
    hash.update(`${file}\0`).update(readFileSync(path.join(directory, file))).update('\0');
  }
  const digest = `sha256:${hash.digest('hex')}`;
  const css = readFileSync(path.join(directory, 'theme.css'), 'utf8');
  const cssHash = createHash('sha256').update(css).digest('hex').slice(0, 16);
  return {
    name: manifest.name, version: manifest.version, digest, contentSchemas: manifest.contentSchemas, css,
    settingsSchemas: manifest.settingsSchemas, accents: manifest.accents, fonts: manifest.fonts,
    id: `${manifest.name}@${manifest.version}+${digest.slice(0, 23)}`, cssPath: `/theme/${cssHash}.css`,
  };
}
