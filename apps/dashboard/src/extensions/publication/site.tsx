import { api, Button, Input, Page, PageTitle, useChannel, usePermissions } from '@vendure/dashboard';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { PageSummary } from '../content/types';
import { SiteEditor, SiteSummary } from './site-editors';
import {
  cleanDocument, emptyDocument, entryFields, errorIssues, issueFields, kinds, signature, SiteDetail, SiteDocument, SiteEntry, siteError, SiteIssue, SiteKind,
  versionLabel, withLanguages,
} from './site-types';

const time = (value: string) => new Date(value).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' });

function useUnsaved(dirty: boolean) {
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    if (dirty) window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty]);
}

export function SiteRoute({ kind, id }: { kind: SiteKind; id?: string }) {
  const { activeChannel } = useChannel();
  const { hasPermissions } = usePermissions();
  const meta = kinds[kind];
  return <Page pageId={id ? `site-${kind}-detail` : `site-${kind}-list`}>
    <PageTitle>{meta.plural}</PageTitle>
    <div className="sfp site">
      <p className="sfp-context">Boutique et contenu · Canal {activeChannel?.code ?? 'en cours de chargement'} · {meta.plural}</p>
      {!hasPermissions(['ReadContent']) ? <p role="alert" className="sfp-error">Votre rôle ne permet pas de consulter le contenu de ce canal.</p>
        : activeChannel && (id === 'nouveau' && (kind === 'media' || kind === 'article')
          ? <NewEntry kind={kind} channelId={activeChannel.id} languages={activeChannel.availableLanguageCodes ?? [activeChannel.defaultLanguageCode]} />
          : id ? <SiteEntryScreen key={`${activeChannel.id}:${id}`} kind={kind} id={id} channelId={activeChannel.id} />
          : <SiteList key={activeChannel.id} kind={kind} channelId={activeChannel.id} languages={activeChannel.availableLanguageCodes ?? [activeChannel.defaultLanguageCode]} />)}
    </div>
  </Page>;
}

function SiteList({ kind, channelId, languages }: { kind: SiteKind; channelId: string; languages: string[] }) {
  const meta = kinds[kind];
  const { hasPermissions } = usePermissions();
  const canEdit = hasPermissions(['EditContent']);
  const [handle, setHandle] = useState(meta.handle);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const query = useQuery({ queryKey: ['site-entries', channelId, kind], retry: false,
    queryFn: () => api.query<{ siteEntries: { items: SiteEntry[]; totalItems: number } }>(`query($k:String!){siteEntries(kind:$k,take:100){items{${entryFields}} totalItems}}`, { k: kind }) });
  async function create(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      const document = kind === 'media' || kind === 'article' ? null : cleanDocument(kind, emptyDocument(kind, languages));
      if (!document) { window.location.assign(`/dashboard/site/${kind}/nouveau?handle=${encodeURIComponent(handle)}`); return; }
      const result = await api.query<{ createSiteEntry: { id: string } }>('mutation($input:CreateSiteEntryInput!){createSiteEntry(input:$input){id}}', { input: { kind, handle, document } });
      window.location.assign(`/dashboard/site/${kind}/${result.createSiteEntry.id}`);
    } catch (error) { setMessage(siteError(error)); setBusy(false); }
  }
  const items = query.data?.siteEntries.items ?? [];
  const frameMissing = meta.frameHandle && query.isSuccess && !items.some(item => item.handle === meta.frameHandle);
  return <>
    <div className="sfp-heading"><div><h2>{meta.plural}</h2><p>{meta.intro}</p></div>
      {canEdit && !creating && <Button onClick={() => setCreating(true)}>{kind === 'article' ? 'Écrire un article' : kind === 'media' ? 'Ajouter un média' : `Créer ${meta.singular === 'navigation' ? 'une navigation' : 'des réglages'}`}</Button>}</div>
    {meta.frameHandle && <p className="sfp-note">La boutique affiche {kind === 'navigation' ? 'la navigation' : 'les réglages'} « {meta.frameHandle} » autour de chaque page et article, dans sa dernière version.</p>}
    {frameMissing && <div className="sfp-warning" role="status"><p>Aucun contenu « {meta.frameHandle} » dans ce canal : la boutique utilise la présentation par défaut{kind === 'navigation' ? ', sans navigation' : ''}.</p></div>}
    {creating && <form className="sfp-panel site-create" onSubmit={event => void create(event)}>
      <h3>Nouveau contenu</h3>
      <label>Identifiant<Input autoFocus required value={handle} pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={80} onChange={event => setHandle(event.target.value)} />
        <span className="sfp-note">Lettres minuscules, chiffres et tirets. Il reste fixe et sert aux références internes.</span></label>
      <div className="site-actions"><Button type="submit" disabled={busy}>{busy ? 'Création…' : 'Créer le brouillon'}</Button><Button type="button" variant="outline" disabled={busy} onClick={() => setCreating(false)}>Annuler</Button></div>
      {message && <p role="alert" className="sfp-error">{message}</p>}
    </form>}
    {query.isPending ? <p role="status">Chargement…</p> : query.isError ? <div role="alert" className="sfp-error"><p>{siteError(query.error)}</p><Button variant="outline" onClick={() => void query.refetch()}>Réessayer</Button></div>
      : !items.length ? <div className="sfp-empty"><h3>Rien pour l’instant</h3><p>{meta.intro}</p></div>
        : <div className="sfp-panel"><ul className="sfp-list">{items.map(item => <li key={item.id}>
          <a href={`/dashboard/site/${kind}/${item.id}`}><strong>{item.title}</strong><span className="sfp-note">{item.handle}{item.handle === meta.frameHandle ? ' · affiché par la boutique' : ''}</span></a>
          <span className="sfp-note">v{item.headVersion} la plus récente · Non publiée</span>
        </li>)}</ul></div>}
  </>;
}

/** A media needs its image and an article its text before a first version: the creation form is the editor itself. */
function NewEntry({ kind, channelId, languages }: { kind: 'media' | 'article'; channelId: string; languages: string[] }) {
  const handle = new URLSearchParams(window.location.search).get('handle') ?? kinds[kind].handle;
  const [draft, setDraft] = useState<SiteDocument>(emptyDocument(kind, languages));
  const [issues, setIssues] = useState<SiteIssue[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function create() {
    setBusy(true); setMessage(''); setIssues([]);
    try {
      const result = await api.query<{ createSiteEntry: { id: string } }>('mutation($input:CreateSiteEntryInput!){createSiteEntry(input:$input){id}}',
        { input: { kind, handle, document: cleanDocument(kind, draft) } });
      window.location.assign(`/dashboard/site/${kind}/${result.createSiteEntry.id}`);
    } catch (error) { setMessage(siteError(error)); setIssues(errorIssues(error)); setBusy(false); }
  }
  return <>
    <a className="sfp-back" href={`/dashboard/site/${kind}`}>← {kinds[kind].plural}</a>
    <div className="sfp-heading"><div><h2>{kind === 'media' ? 'Nouveau média' : 'Nouvel article'} · {handle}</h2>
      <p>{kind === 'media' ? 'Choisissez une image puis décrivez-la dans chaque langue.' : 'Rédigez au moins une langue ; les traductions manquantes seront signalées.'}</p></div></div>
    <section className="sfp-panel"><SiteEditor kind={kind} value={draft} onChange={setDraft} languages={languages} channelId={channelId} disabled={busy} />
      <div className="site-actions"><Button disabled={busy} onClick={() => void create()}>{busy ? 'Création…' : 'Créer le brouillon'}</Button></div>
      {message && <div role="alert" className="sfp-error"><p>{message}</p><IssueList issues={issues} /></div>}
    </section>
  </>;
}

function IssueList({ issues }: { issues: SiteIssue[] }) {
  if (!issues.length) return null;
  return <ul className="site-issues">{issues.map((issue, index) => <li key={`${issue.path}:${issue.language}:${index}`} data-issue={issue.code}>
    <span className={`site-issue site-issue-${issue.blocking ? 'blocked' : 'attention'}`}>{issue.blocking ? 'À corriger' : 'Traduction'}</span>
    <span>{issue.message}</span></li>)}</ul>;
}

function SiteEntryScreen({ kind, id, channelId }: { kind: SiteKind; id: string; channelId: string }) {
  const meta = kinds[kind];
  const { hasPermissions } = usePermissions();
  const canEdit = hasPermissions(['EditContent']);
  const heading = useRef<HTMLHeadingElement>(null);
  const [draft, setDraft] = useState<SiteDocument | null>(null);
  const [baseRevision, setBaseRevision] = useState<number | null>(null);
  const [baseVersion, setBaseVersion] = useState<number | null>(null);
  const [lease, setLease] = useState<SiteEntry | null>(null);
  const [viewVersion, setViewVersion] = useState<number | null>(null);
  const [issues, setIssues] = useState<SiteIssue[] | null>(null);
  const [message, setMessage] = useState('');
  // Save and check errors are shown next to the buttons that caused them; lease errors next to the lease panel.
  const [messageAt, setMessageAt] = useState<'lease' | 'save'>('lease');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const query = useQuery({ queryKey: ['site-entry', channelId, id], retry: false, refetchOnWindowFocus: false,
    queryFn: () => api.query<{ siteEntry: SiteDetail }>(`query($id:ID!){siteEntry(id:$id){${entryFields} languages versions{version parentVersion state document contentDigest schema createdAt validatedAt authorId warnings{${issueFields}}}}}`, { id }) });
  const entry = query.data?.siteEntry;
  const head = entry?.versions.find(version => version.version === entry.headVersion);
  const languages = entry?.languages ?? [];
  const dirty = !!draft && !!head && signature(cleanDocument(kind, draft)) !== signature(head.document);
  useUnsaved(dirty);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  useEffect(() => {
    if (entry && head && !draft) { setDraft(withLanguages(kind, head.document, entry.languages)); setBaseRevision(entry.revision); setBaseVersion(head.version); setViewVersion(head.version); heading.current?.focus(); }
  }, [entry, head, draft, kind]);
  const held = !!lease && !!lease.expiresAt && new Date(lease.expiresAt).getTime() > now && lease.fencingToken === entry?.fencingToken;
  const version = entry?.versions.find(item => item.version === viewVersion);
  const parent = entry?.versions.find(item => item.version === version?.parentVersion);

  async function check() {
    if (!draft) return;
    setBusy(true); setMessage(''); setMessageAt('save');
    try {
      const result = await api.query<{ checkSiteDocument: { issues: SiteIssue[] } }>(`query($k:String!,$d:JSON!,$id:ID){checkSiteDocument(kind:$k,document:$d,entryId:$id){issues{${issueFields}} blocking}}`,
        { k: kind, d: cleanDocument(kind, draft), id });
      setIssues(result.checkSiteDocument.issues);
    } catch (error) { setMessage(siteError(error)); setIssues(errorIssues(error)); } finally { setBusy(false); }
  }

  async function action(type: 'acquire' | 'renew' | 'release' | 'draft' | 'validate') {
    if (!entry) return;
    setBusy(true); setMessage(''); setSuccess(''); setMessageAt(type === 'draft' || type === 'validate' ? 'save' : 'lease');
    try {
      let result: SiteEntry;
      if (type === 'acquire') result = (await api.query<{ acquireSiteLease: SiteEntry }>(`mutation($id:ID!,$r:Int!){acquireSiteLease(entryId:$id,expectedRevision:$r){${entryFields}}}`, { id, r: entry.revision })).acquireSiteLease;
      else if (type === 'renew' || type === 'release') {
        const operation = type === 'renew' ? 'renewSiteLease' : 'releaseSiteLease';
        result = (await api.query<Record<string, SiteEntry>>(`mutation($id:ID!,$t:Int!){${operation}(entryId:$id,fencingToken:$t){${entryFields}}}`, { id, t: lease?.fencingToken ?? 0 }))[operation];
      } else {
        result = (await api.query<{ saveSiteVersion: SiteEntry }>(`mutation($input:SaveSiteVersionInput!){saveSiteVersion(input:$input){${entryFields}}}`,
          { input: { entryId: id, expectedRevision: baseRevision, fencingToken: lease?.fencingToken ?? 0, document: cleanDocument(kind, draft!), validate: type === 'validate' } })).saveSiteVersion;
      }
      setLease(type === 'release' ? null : result);
      await query.refetch();
      if (type === 'draft' || type === 'validate') { setViewVersion(result.headVersion); setBaseRevision(result.revision); setBaseVersion(result.headVersion); setIssues(null); }
      setSuccess(type === 'draft' || type === 'validate' ? `Version v${result.headVersion} enregistrée${type === 'validate' ? ' et validée' : ' en brouillon'}. Elle n’est pas publiée.`
        : type === 'release' ? 'Réservation libérée.' : 'Réservation d’édition active pour cinq minutes.');
    } catch (error) {
      setMessage(siteError(error));
      const found = errorIssues(error);
      if (found.length) setIssues(found);
    } finally { setBusy(false); }
  }

  if (query.isPending) return <p role="status">Chargement…</p>;
  if (query.isError || !entry || !draft) return <div role="alert" className="sfp-error"><p>{siteError(query.error)}</p><a href={`/dashboard/site/${kind}`}>Retour</a></div>;
  if (entry.kind !== kind) return <div role="alert" className="sfp-error"><p>Ce contenu n’est pas de ce type.</p><a href={`/dashboard/site/${entry.kind}/${entry.id}`}>Ouvrir au bon endroit</a></div>;
  const reservedByOther = !held && !!entry.expiresAt && new Date(entry.expiresAt).getTime() > now;
  return <>
    <a className="sfp-back" href={`/dashboard/site/${kind}`}>← {meta.plural}</a>
    <div className="sfp-heading">
      <div><h2 ref={heading} tabIndex={-1}>{entry.title}</h2><p>{entry.handle} · Révision {entry.revision} · Langues du canal : {languages.map(code => code.toUpperCase()).join(', ')}</p></div>
      <span className="site-badge">{head ? versionLabel(head) : ''} · Non publiée</span>
    </div>
    <section className="sfp-panel site-lease" aria-label="Réservation d’édition">
      <div><h3>{held ? 'Votre réservation est active' : canEdit ? 'Réserver ce contenu pour le modifier' : 'Consultation en lecture seule'}</h3>
        <p className="sfp-note">{held ? `Expire à ${time(lease!.expiresAt!)}. Renouvelez-la avant de poursuivre.` : reservedByOther ? 'Une réservation est déjà active : seul son détenteur peut enregistrer une version.' : 'L’historique reste consultable sans réservation.'}</p>
        {lease && !held && <p className="sfp-error" role="status">Votre réservation n’est plus active. Votre saisie est conservée.</p>}</div>
      {canEdit && <div className="site-actions">{held ? <><Button variant="outline" disabled={busy} onClick={() => void action('renew')}>Renouveler</Button><Button variant="ghost" disabled={busy} onClick={() => void action('release')}>Libérer</Button></>
        : <Button disabled={busy} onClick={() => void action('acquire')}>Réserver l’édition</Button>}</div>}
    </section>
    {message && messageAt === 'lease' && <div role="alert" className="sfp-error"><p>{message}</p><Button variant="outline" disabled={busy} onClick={() => void query.refetch()}>Recharger l’historique</Button></div>}
    {success && <p role="status" className="site-success">{success}</p>}
    <div className="site-columns">
      <section className="sfp-panel site-edit" aria-labelledby="site-edit">
        <div className="site-section-heading"><h3 id="site-edit">Préparer la version suivante</h3><span className="sfp-note">Base v{baseVersion}{dirty ? ' · Saisie non enregistrée' : ''}</span></div>
        {baseRevision !== entry.revision && <div className="sfp-error" role="alert"><p>Votre saisie repose sur la révision {baseRevision} ; la révision actuelle est {entry.revision}. Comparez avec l’historique avant de reprendre.</p>
          <Button variant="outline" disabled={busy} onClick={() => {
            if (head && window.confirm('Remplacer votre saisie par la dernière version enregistrée ?')) { setDraft(withLanguages(kind, head.document, languages)); setBaseRevision(entry.revision); setBaseVersion(head.version); setMessage(''); setIssues(null); }
          }}>Reprendre la dernière version</Button></div>}
        <SiteEditor kind={kind} value={draft} onChange={value => { setDraft(value); setIssues(null); }} languages={languages} channelId={channelId} disabled={!held || !canEdit || busy} />
        <div className="site-checks" aria-live="polite">
          <Button variant="outline" disabled={busy} onClick={() => void check()}>Vérifier les liens et traductions</Button>
          {issues && (issues.length ? <IssueList issues={issues} /> : <p className="site-success">Aucun lien cassé, aucune traduction manquante.</p>)}
        </div>
        <div className="site-actions site-save">
          <Button variant="outline" disabled={!held || !canEdit || busy || baseRevision !== entry.revision} onClick={() => void action('draft')}>Enregistrer un brouillon</Button>
          <Button disabled={!held || !canEdit || busy || baseRevision !== entry.revision} onClick={() => void action('validate')}>Enregistrer et valider</Button>
        </div>
        {message && messageAt === 'save' && <div role="alert" className="sfp-error"><p>{message}</p><Button variant="outline" disabled={busy} onClick={() => void query.refetch()}>Recharger l’historique</Button></div>}
        <p className="sfp-note">Un lien cassé ou un média absent empêche tout enregistrement. Une traduction manquante est permise en brouillon, pas à la validation.</p>
      </section>
      <aside className="sfp-panel"><h3>Historique</h3><ol className="site-history">{entry.versions.map(item => <li key={item.version}>
        <button type="button" aria-pressed={item.version === viewVersion} onClick={() => setViewVersion(item.version)}>
          <strong>{versionLabel(item)}</strong><span>{new Date(item.createdAt).toLocaleString('fr-BE')}</span>
          <span>{item.parentVersion ? `Issue de v${item.parentVersion}` : 'Première version'}{item.warnings.length ? ` · ${item.warnings.length} traduction(s) manquante(s)` : ''}</span>
        </button></li>)}</ol></aside>
    </div>
    {version && <section className="sfp-panel" aria-labelledby="site-compare">
      <div className="site-section-heading"><h3 id="site-compare">Comparer la version v{version.version}</h3><span className="site-badge">{version.state === 'validated' ? 'Validée' : 'Brouillon'}</span></div>
      <div className="site-comparison"><div><h4>{parent ? `Avant · v${parent.version}` : 'Avant · aucune version'}</h4>{parent ? <SiteSummary kind={kind} document={parent.document} /> : <p className="sfp-note">Première version.</p>}</div>
        <div><h4>Après · v{version.version}</h4><SiteSummary kind={kind} document={version.document} /></div></div>
      <p className="sfp-ref">Empreinte {version.contentDigest} · schéma {version.schema}</p>
    </section>}
    <SitePreview kind={kind} entry={entry} version={version ?? head!} channelId={channelId} />
  </>;
}

interface Grant { grantId: string; url: string; expiresAt: string; label: string }

/** Articles are rendered on their own; navigation, theme and media are rendered around an S11 page. */
function SitePreview({ kind, entry, version, channelId }: { kind: SiteKind; entry: SiteDetail; version: SiteDetail['versions'][number]; channelId: string }) {
  const [grant, setGrant] = useState<Grant | null>(null);
  const [pageId, setPageId] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const pages = useQuery({ queryKey: ['site-preview-pages', channelId], enabled: kind !== 'article', retry: false,
    queryFn: () => api.query<{ contentPages: { items: PageSummary[] } }>('query{contentPages(take:100){items{id slug title languageCode revision headVersion selectedVersion}}}').then(data => data.contentPages.items) });
  async function prepare(language?: string) {
    setBusy(true); setMessage('');
    try {
      if (kind === 'article') {
        const result = (await api.query<{ issueArticlePreview: Grant }>('mutation($id:ID!,$v:Int!,$l:String!,$r:Int!){issueArticlePreview(entryId:$id,version:$v,languageCode:$l,expectedRevision:$r){grantId url expiresAt}}',
          { id: entry.id, v: version.version, l: language, r: entry.revision })).issueArticlePreview;
        setGrant({ ...result, label: `article v${version.version} en ${language!.toUpperCase()}` });
      } else {
        const page = pages.data?.find(item => item.id === pageId);
        if (!page) return;
        const result = (await api.query<{ issueStorefrontPreview: Grant }>('mutation($id:ID!,$v:Int!,$r:Int!){issueStorefrontPreview(pageId:$id,version:$v,expectedRevision:$r){grantId url expiresAt}}',
          { id: page.id, v: page.selectedVersion ?? page.headVersion, r: page.revision })).issueStorefrontPreview;
        setGrant({ ...result, label: `page « ${page.title} » (${page.languageCode.toUpperCase()})` });
      }
    } catch (error) { setGrant(null); setMessage(siteError(error)); } finally { setBusy(false); }
  }
  const frame = kind === 'navigation' || kind === 'theme';
  const rendered = !frame || entry.handle === kinds[kind].frameHandle;
  return <section className="sfp-panel sfp-frame" aria-labelledby="site-preview">
    <h3 id="site-preview">Rendu boutique privé</h3>
    {kind === 'article' ? <>
      <p className="sfp-note">Rendu de la version v{version.version} avec la navigation et les réglages du thème actuels, dans une langue.</p>
      <div className="site-actions">{entry.languages.map(code => <Button key={code} variant="outline" disabled={busy} onClick={() => void prepare(code)}>Rendu {code.toUpperCase()}</Button>)}</div>
    </> : <>
      <p className="sfp-note">{!rendered ? `La boutique n’affiche que « ${kinds[kind].frameHandle} ». Ce contenu est conservé mais n’apparaît pas dans le rendu.`
        : kind === 'media' ? 'Un média apparaît dans la boutique quand un article ou le thème y renvoie. Choisissez une page pour voir le logo et la navigation.'
          : `Le rendu d’une page montre la dernière version de ${kind === 'navigation' ? 'cette navigation' : 'ces réglages'} (v${entry.headVersion}).`}</p>
      <label>Page à afficher
        <select className="site-select" value={pageId} onChange={event => { setPageId(event.target.value); setGrant(null); }}>
          <option value="">Choisir une page</option>
          {(pages.data ?? []).map(page => <option key={page.id} value={page.id}>{page.title} · {page.languageCode.toUpperCase()}</option>)}
        </select>
      </label>
      <div className="site-actions"><Button disabled={busy || !pageId} onClick={() => void prepare()}>{busy ? 'Préparation…' : 'Préparer le rendu privé'}</Button></div>
    </>}
    {message && <p role="alert" className="sfp-error">{message}</p>}
    {grant && <>
      <p role="status" className="sfp-note">Rendu de {grant.label}, valable jusqu’à {time(grant.expiresAt)}. <a href={grant.url} target="_blank" rel="noreferrer">Ouvrir dans un nouvel onglet</a></p>
      <div className="sfp-viewport sfp-viewport-full"><iframe key={grant.grantId} src={grant.url} title={`Rendu boutique de ${grant.label}`} sandbox="allow-same-origin" referrerPolicy="no-referrer" /></div>
    </>}
  </section>;
}
