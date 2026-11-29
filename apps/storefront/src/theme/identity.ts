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
  css: string;
  cssPath: string;
}

const directory = import.meta.dirname;

export function loadTheme(): ThemeIdentity {
  const manifest = JSON.parse(readFileSync(path.join(directory, 'manifest.json'), 'utf8')) as {
    name: string; version: string; contentSchemas: string[]; files: string[];
  };
  if (!/^[a-z][a-z0-9-]*$/.test(manifest.name) || !/^\d+\.\d+\.\d+$/.test(manifest.version) ||
    !Array.isArray(manifest.contentSchemas) || !manifest.contentSchemas.length) throw new Error('Manifeste de thème invalide.');
  const hash = createHash('sha256');
  for (const file of [...manifest.files].sort()) {
    hash.update(`${file}\0`).update(readFileSync(path.join(directory, file))).update('\0');
  }
  const digest = `sha256:${hash.digest('hex')}`;
  const css = readFileSync(path.join(directory, 'theme.css'), 'utf8');
  const cssHash = createHash('sha256').update(css).digest('hex').slice(0, 16);
  return {
    name: manifest.name, version: manifest.version, digest, contentSchemas: manifest.contentSchemas, css,
    id: `${manifest.name}@${manifest.version}+${digest.slice(0, 23)}`, cssPath: `/theme/${cssHash}.css`,
  };
}
