import { api, Button, defineDashboardExtension, Page, PageTitle, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, useChannel, usePermissions } from '@vendure/dashboard';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Detail, PageSummary, errorMessage as contentError, pageFields } from '../content/types';
import { ConversationRoute } from './conversation';
import { ReleaseRoute } from './release';
import { ThemeCodeRoute } from './theme-code';
import { SiteRoute } from './site';
import { kinds, SiteKind } from './site-types';
import './style.css';

interface Grant { grantId: string; url: string; expiresAt: string; version: number; revision: number }

function errorMessage(error: unknown) {
  const code = (error as { fieldErrors?: { extensions?: { code?: string } }[] })?.fieldErrors?.[0]?.extensions?.code;
  if (code === 'TARGET_VERSION_CHANGED') return 'La page a changé depuis son chargement. Rechargez-la pour choisir une version à jour ; aucun rendu n’a été préparé.';
  if (code === 'PREVIEW_UNAVAILABLE') return 'Le rendu privé n’est pas configuré sur le serveur commerce.';
  return contentError(error);
}

function Route({ id }: { id?: string }) {
  const { activeChannel } = useChannel();
  const { hasPermissions } = usePermissions();
  return <Page pageId={id ? 'storefront-preview-detail' : 'storefront-preview-pages'}>
    <PageTitle>{id ? 'Rendu de la page' : 'Rendu boutique'}</PageTitle>
    <div className="sfp">
      <p className="sfp-context">Boutique et contenu · Canal {activeChannel?.code ?? 'en cours de chargement'} · Aperçu local privé</p>
      {!hasPermissions(['ReadContent']) ? <p role="alert" className="sfp-error">Votre rôle ne permet pas de consulter les pages de ce canal.</p>
        : activeChannel && (id ? <Render key={`${activeChannel.id}:${id}`} id={id} channelId={activeChannel.id} /> : <Pages key={activeChannel.id} channelId={activeChannel.id} />)}
    </div>
  </Page>;
}

function Pages({ channelId }: { channelId: string }) {
  const [skip, setSkip] = useState(0);
  const query = useQuery({ queryKey: ['sfp-pages', channelId, skip], retry: false,
    queryFn: () => api.query<{ contentPages: { items: PageSummary[]; totalItems: number } }>(`query($skip:Int!){contentPages(skip:$skip,take:20){items{${pageFields}} totalItems}}`, { skip }) });
  return <>
    <div className="sfp-heading"><div><h2>Voir les pages dans la boutique</h2><p>Choisissez une page pour afficher une de ses versions avec le thème, les prix et les stocks actuels du marché.</p></div></div>
    {query.isPending ? <p role="status">Chargement des pages…</p>
      : query.isError ? <div role="alert" className="sfp-error"><p>{errorMessage(query.error)}</p><Button variant="outline" onClick={() => void query.refetch()}>Réessayer</Button></div>
        : !query.data.contentPages.totalItems ? <div className="sfp-empty"><h2>Aucune page pour ce canal</h2><p>Créez d’abord une page dans <a href="/dashboard/content">Pages</a>.</p></div>
          : <div className="sfp-panel"><ul className="sfp-list">{query.data.contentPages.items.map(page => <li key={page.id}>
            <a href={`/dashboard/storefront/${page.id}`}><strong>{page.title}</strong><span className="sfp-note">/{page.slug} · {page.languageCode.toUpperCase()}</span></a>
            <span className="sfp-note">v{page.headVersion} la plus récente{page.selectedVersion ? ` · v${page.selectedVersion} sélectionnée` : ''} · Non publiée</span>
          </li>)}</ul>
          <div className="sfp-pagination"><span>{query.data.contentPages.totalItems} page(s)</span>
            <Button variant="outline" disabled={!skip} onClick={() => setSkip(skip - 20)}>Précédentes</Button>
            <Button variant="outline" disabled={skip + 20 >= query.data.contentPages.totalItems} onClick={() => setSkip(skip + 20)}>Suivantes</Button></div></div>}
  </>;
}

function leaseLabel(page: PageSummary, now: number) {
  if (!page.leaseHolder || !page.expiresAt) return { tone: 'neutral', text: 'Aucune réservation d’édition' };
  if (new Date(page.expiresAt).getTime() > now) return { tone: 'confirmed', text: `Réservée jusqu’à ${new Date(page.expiresAt).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' })}` };
  return { tone: 'attention', text: 'Réservation expirée : aucune modification possible sans nouvelle réservation' };
}

function Render({ id, channelId }: { id: string; channelId: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [version, setVersion] = useState<number | null>(null);
  const [grant, setGrant] = useState<Grant | null>(null);
  const [width, setWidth] = useState<'full' | 'mobile'>('full');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [now, setNow] = useState(Date.now());
  const query = useQuery({ queryKey: ['sfp-page', channelId, id], retry: false, refetchOnWindowFocus: false,
    queryFn: () => api.query<{ contentPage: Detail }>(`query($id:ID!){contentPage(id:$id){${pageFields} versions{version parentVersion state contentDigest createdAt authorId document}}}`, { id }) });
  const page = query.data?.contentPage;
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 5000); return () => window.clearInterval(timer); }, []);
  useEffect(() => { if (page && version === null) { setVersion(page.selectedVersion ?? page.headVersion); heading.current?.focus(); } }, [page, version]);
  async function prepare() {
    if (!page || version === null) return;
    setBusy(true); setMessage('');
    try {
      const result = (await api.query<{ issueStorefrontPreview: Omit<Grant, 'version' | 'revision'> }>(
        'mutation($id:ID!,$v:Int!,$r:Int!){issueStorefrontPreview(pageId:$id,version:$v,expectedRevision:$r){grantId url expiresAt}}',
        { id, v: version, r: page.revision })).issueStorefrontPreview;
      setGrant({ ...result, version, revision: page.revision });
    } catch (error) { setGrant(null); setMessage(errorMessage(error)); } finally { setBusy(false); }
  }
  async function reload() { setGrant(null); setMessage(''); const result = await query.refetch(); const fresh = result.data?.contentPage; if (fresh) setVersion(fresh.selectedVersion ?? fresh.headVersion); }
  if (query.isPending) return <p role="status">Chargement de la page…</p>;
  if (query.isError || !page) return <div role="alert" className="sfp-error"><p>{errorMessage(query.error)}</p><a href="/dashboard/storefront">Retour aux pages</a></div>;
  const lease = leaseLabel(page, now);
  const chosen = page.versions.find(item => item.version === version);
  // Base UI shows the selected label from `items` even before the list has been opened.
  const options = page.versions.map(item => ({ value: String(item.version),
    label: `v${item.version} · ${item.state === 'validated' ? 'Validée' : 'Brouillon'}${item.version === page.selectedVersion ? ' · sélectionnée' : ''}${item.version === page.headVersion ? ' · la plus récente' : ''}` }));
  const expired = !!grant && new Date(grant.expiresAt).getTime() <= now;
  return <>
    <a className="sfp-back" href="/dashboard/storefront">← Toutes les pages</a>
    <div className="sfp-heading">
      <div><h2 ref={heading} tabIndex={-1}>{page.title}</h2><p>/{page.slug} · {page.languageCode.toUpperCase()} · Révision {page.revision}</p></div>
      <a className="sfp-link" href={`/dashboard/content/${page.id}`}>Modifier dans le dossier de page</a>
    </div>
    <div className="sfp-columns">
      <section className="sfp-panel sfp-controls" aria-labelledby="sfp-version">
        <h3 id="sfp-version">Version à afficher</h3>
        <label>Version
          <Select value={String(version ?? page.selectedVersion ?? page.headVersion)} items={options} onValueChange={value => { if (value) { setVersion(Number(value)); setGrant(null); } }}>
            <SelectTrigger aria-label="Version"><SelectValue /></SelectTrigger>
            <SelectContent>{options.map(option => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
          </Select>
        </label>
        <dl className="sfp-facts">
          <div><dt>État</dt><dd>{chosen?.state === 'validated' ? 'Validée' : 'Brouillon'}{chosen?.version === page.selectedVersion ? ', sélectionnée pour publication' : ''}</dd></div>
          <div><dt>Édition</dt><dd className={`sfp-tone-${lease.tone}`}>{lease.text}</dd></div>
          <div><dt>Publication</dt><dd>Non publiée. Ce rendu reste privé.</dd></div>
          {chosen && <div><dt>Contenu</dt><dd className="sfp-ref">{chosen.contentDigest.slice(0, 19)}</dd></div>}
        </dl>
        {message && <div role="alert" className="sfp-error"><p>{message}</p><Button variant="outline" onClick={() => void reload()}>Recharger la page</Button></div>}
        <Button onClick={() => void prepare()} disabled={busy || version === null}>{busy ? 'Préparation…' : grant ? 'Actualiser le rendu privé' : 'Préparer le rendu privé'}</Button>
        <p className="sfp-note">Le rendu ne s’ouvre que dans un navigateur connecté à l’administration avec votre compte : un lien copié ailleurs est refusé. Il expire après dix minutes ou à votre déconnexion. Prix et stocks sont relus au catalogue à chaque affichage.</p>
      </section>
      <section className="sfp-panel sfp-frame" aria-labelledby="sfp-render">
        <div className="sfp-frame-heading">
          <h3 id="sfp-render">Rendu boutique</h3>
          {grant && <div className="sfp-widths" role="group" aria-label="Largeur du rendu">
            <Button variant="outline" aria-pressed={width === 'full'} onClick={() => setWidth('full')}>Largeur du panneau</Button>
            <Button variant="outline" aria-pressed={width === 'mobile'} onClick={() => setWidth('mobile')}>Mobile 390 px</Button>
          </div>}
        </div>
        {!grant ? <div className="sfp-empty"><p>Aucun rendu préparé. Choisissez une version puis préparez le rendu privé.</p></div>
          : expired ? <div role="alert" className="sfp-warning"><p>Ce rendu privé a expiré. Préparez-en un nouveau.</p></div>
            : <>
              <p role="status" className="sfp-note">Rendu de v{grant.version}, révision {grant.revision}, valable jusqu’à {new Date(grant.expiresAt).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' })}. <a href={grant.url} target="_blank" rel="noreferrer">Ouvrir dans un nouvel onglet</a></p>
              <div className={`sfp-viewport sfp-viewport-${width}`}><iframe key={grant.grantId} src={grant.url} title={`Rendu boutique de ${page.title}, version ${grant.version}`} sandbox="allow-same-origin" referrerPolicy="no-referrer" /></div>
            </>}
      </section>
    </div>
  </>;
}

defineDashboardExtension({
  routes: [
    { path: '/storefront', component: () => <Route />, navMenuItem: { sectionId: 'content', title: 'Rendu boutique', requiresPermission: ['ReadContent'] } },
    { path: '/storefront/$id', component: route => <Route id={route.useParams().id} /> },
    { path: '/conversation', component: () => <ConversationRoute />, navMenuItem: { sectionId: 'content', title: 'Modifier par conversation', requiresPermission: ['ReadContent'] } },
    { path: '/conversation/$id', component: route => <ConversationRoute id={route.useParams().id} /> },
    { path: '/publication', component: () => <ReleaseRoute />, navMenuItem: { sectionId: 'content', title: 'Publication', requiresPermission: ['ReadContent'] } },
    ...(['navigation', 'article', 'media', 'theme'] as SiteKind[]).flatMap(kind => [
      { path: `/site/${kind}`, component: () => <SiteRoute kind={kind} />, navMenuItem: { sectionId: 'content', title: kinds[kind].plural, requiresPermission: ['ReadContent'] } },
      { path: `/site/${kind}/$id`, component: (route: { useParams: () => { id: string } }) => <SiteRoute kind={kind} id={route.useParams().id} /> },
    ]),
    { path: '/site/code', component: () => <ThemeCodeRoute />, navMenuItem: { sectionId: 'content', title: 'Code du thème', requiresPermission: ['ReadContent'] } },
    { path: '/site/code/$id', component: (route: { useParams: () => { id: string } }) => <ThemeCodeRoute id={route.useParams().id} /> },
  ],
});
