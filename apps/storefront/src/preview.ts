import { escape } from './html.ts';
import type { ThemeIdentity } from './theme/identity.ts';
import { renderContent } from './theme/render.ts';
import type { PreviewPayload, View } from './types.ts';

const time = (value: string) => new Intl.DateTimeFormat('fr-BE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Brussels' }).format(new Date(value));

function documentShell(theme: ThemeIdentity, title: string, body: string, attributes: Record<string, string>) {
  const data = Object.entries(attributes).map(([key, value]) => ` data-${key}="${escape(value)}"`).join('');
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-version" content="${escape(theme.id)}">
<title>${escape(title)}</title>
<link rel="stylesheet" href="${theme.cssPath}">
</head>
<body${data}>
${body}
</body>
</html>`;
}

function versionLabel(payload: PreviewPayload) {
  const version = payload.version;
  if (!version) return `Révision ${payload.issuedRevision}`;
  const state = version.state === 'draft' ? 'Brouillon' : 'Validée';
  return `v${version.version} · ${state}${version.selected ? ' · sélectionnée' : ''}`;
}

function chrome(payload: PreviewPayload, theme: ThemeIdentity, notices: string) {
  return `<header class="preview" role="region" aria-label="Aperçu privé">
  <div class="preview__line">
    <span class="preview__badge">Aperçu privé · non publié</span>
    <span>${escape(payload.channel.code)} · ${escape(payload.page.languageCode)} · ${escape(payload.channel.defaultCurrencyCode)}</span>
    <span>/${escape(payload.page.slug)} · ${escape(versionLabel(payload))}</span>
    <span>Expire à ${escape(time(payload.expiresAt))}</span>
  </div>
  ${notices}
</header>`;
}

function footer(payload: PreviewPayload, theme: ThemeIdentity) {
  const version = payload.version;
  return `<footer class="footer">
  <span class="preview__ref">Thème ${escape(theme.id)}</span>
  ${version ? ` · <span class="preview__ref">Contenu ${escape(version.contentDigest.slice(0, 19))} · schéma ${escape(version.themeVersion)}</span>` : ''}
  · Prix et stocks lus au catalogue à l’instant du rendu.
</footer>`;
}

export function renderView(view: View, theme: ThemeIdentity) {
  const { payload } = view;
  const attributes = { state: view.kind, page: payload.page.id, revision: String(payload.page.revision),
    version: String(payload.version?.version ?? ''), lease: payload.lease.state, theme: theme.id };
  if (view.kind === 'stale') {
    const body = `${chrome(payload, theme, '')}<section class="state" role="alert"><h1>La page a changé</h1>
<p>Cet aperçu a été préparé pour la révision ${payload.issuedRevision}. La page est maintenant en révision ${payload.page.revision} (dernière version v${payload.page.headVersion}).</p>
<p>Aucun contenu n’est affiché pour ne pas présenter une version périmée comme actuelle. Préparez un nouvel aperçu depuis l’administration.</p></section>`;
    return documentShell(theme, 'Aperçu périmé', body, attributes);
  }
  if (view.kind === 'incompatible') {
    const body = `${chrome(payload, theme, '')}<section class="state" role="alert"><h1>Thème incompatible</h1>
<p>Cette version a été enregistrée pour le schéma « ${escape(payload.version?.themeVersion ?? '')} », que le thème ${escape(theme.id)} ne sait pas rendre.</p>
<p>Aucun rendu approximatif n’est produit.</p></section>`;
    return documentShell(theme, 'Thème incompatible', body, attributes);
  }
  const notices = view.notices.map(notice => `<p class="notice notice--${notice.tone}" role="${notice.tone === 'info' ? 'status' : 'alert'}" data-notice="${notice.code}">${escape(notice.text)}</p>`).join('\n');
  const title = payload.version!.document.title;
  return documentShell(theme, `${title} · aperçu privé`, `${chrome(payload, theme, notices)}\n${renderContent(title, view.blocks, view.language)}\n${footer(payload, theme)}`, attributes);
}

export function renderState(theme: ThemeIdentity, state: string, title: string, lines: string[]) {
  const body = `<section class="state" role="alert"><h1>${escape(title)}</h1>${lines.map(line => `<p>${escape(line)}</p>`).join('')}</section>
<footer class="footer"><span class="preview__ref">Thème ${escape(theme.id)}</span></footer>`;
  return documentShell(theme, title, body, { state, theme: theme.id });
}
