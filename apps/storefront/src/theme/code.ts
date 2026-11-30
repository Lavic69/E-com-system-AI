import { createHash } from 'node:crypto';
import { ApiError } from '../api.ts';
import { escape } from '../html.ts';
import type { LayoutNode, SiteManifest } from '../types.ts';

/**
 * Output of an isolated theme code build, carried by an artifact. The storefront never runs merchant code: it only
 * accepts this inert data, and checks it again here, whatever the API said. Anything unexpected refuses the artifact.
 */
export const codeSchema = 'theme-bundle-1';
export type Slot = 'header' | 'content' | 'footer';
export interface ThemeCode { digest: string; css: string; cssPath: string; layout: LayoutNode[] }

const tags = new Set(['div', 'section', 'header', 'footer', 'aside', 'p', 'span', 'strong', 'em', 'h2', 'h3', 'ul', 'li']);
const slots = new Set(['header', 'content', 'footer']);
const classPattern = /^[A-Za-z][A-Za-z0-9_-]{0,39}( [A-Za-z][A-Za-z0-9_-]{0,39}){0,7}$/;
const forbiddenCss = /@import|url\s*\(|\\|<|expression\s*\(|image-set\s*\(|\bsrc\s*\(|@font-face|@namespace|[\u0000-\u0008\u000b\u000c\u000e-\u001f]/i;
const corrupt = (): never => { throw new ApiError('ARTIFACT_CORRUPT', 'Le code de thème de cet artefact n’est pas une sortie inerte valide.'); };

function check(nodes: unknown, depth: number, state: { count: number; seen: Map<string, number> }) {
  if (!Array.isArray(nodes) || depth > 12) return corrupt();
  for (const node of nodes as any[]) {
    if (++state.count > 400) corrupt();
    if (typeof node === 'string') { if (node.length > 2000) corrupt(); continue; }
    if (!node || typeof node !== 'object' || Array.isArray(node)) corrupt();
    const keys = Object.keys(node);
    if ('slot' in node) {
      if (keys.length !== 1 || !slots.has(node.slot)) corrupt();
      state.seen.set(node.slot, (state.seen.get(node.slot) ?? 0) + 1);
      continue;
    }
    if (keys.length !== 3 || !tags.has(node.tag) || typeof node.class !== 'string' || (node.class !== '' && !classPattern.test(node.class))) corrupt();
    check(node.children, depth + 1, state);
  }
}

export function openThemeCode(manifest: SiteManifest): ThemeCode | null {
  const code = manifest.themeCode;
  if (code === undefined) return null;
  const bundle = code?.bundle;
  if (!bundle || typeof bundle !== 'object' || bundle.schema !== codeSchema || typeof bundle.css !== 'string' || Object.keys(bundle).length !== 3) return corrupt();
  const digest = `sha256:${createHash('sha256').update(JSON.stringify({ schema: bundle.schema, css: bundle.css, layout: bundle.layout }), 'utf8').digest('hex')}`;
  if (digest !== code.bundleDigest || Buffer.byteLength(bundle.css, 'utf8') > 64 * 1024 || forbiddenCss.test(bundle.css)) corrupt();
  const state = { count: 0, seen: new Map<string, number>() };
  check(bundle.layout, 1, state);
  if (state.seen.get('content') !== 1 || (state.seen.get('header') ?? 0) > 1 || (state.seen.get('footer') ?? 0) > 1) corrupt();
  return { digest, css: bundle.css, cssPath: `/theme-code/${digest.slice(7)}.css`, layout: bundle.layout };
}

/** Texts are escaped here; the slots receive what the built-in theme rendered. */
export function renderLayout(layout: LayoutNode[], parts: Record<Slot, string>): string {
  return layout.map(node => typeof node === 'string' ? escape(node)
    : 'slot' in node ? parts[node.slot]
    : `<${node.tag}${node.class ? ` class="${escape(node.class)}"` : ''} data-theme-code>${renderLayout(node.children, parts)}</${node.tag}>`).join('');
}
