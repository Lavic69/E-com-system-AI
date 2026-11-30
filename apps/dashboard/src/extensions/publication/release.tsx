import { api, Button, Page, PageTitle, useChannel, usePermissions } from '@vendure/dashboard';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { errorMessage as contentError } from '../content/types';

interface Lease { state: 'none' | 'active' | 'expired'; holder: string | null; expiresAt: string | null; fencingToken: number; heldByMe: boolean }
interface Artifact { id: string; publicId: string; digest: string; themeVersion: string; routeCount: number; createdAt: string; published: boolean; everPublished: boolean; matchesSelection: boolean }
interface Publication { id: string; publicId: string; revision: number; kind: 'publish' | 'rollback'; artifactId: string; artifactDigest: string; restoresPublicationId: string | null; publishedAt: string; current: boolean }
interface Issue { code: string; path: string; message: string }
interface State {
  market: string; publicUrl: string; languages: string[]; revision: number; lease: Lease; current: Publication | null;
  publications: Publication[]; artifacts: Artifact[]; selectionCount: number; issues: Issue[]; pending: boolean;
}
interface Change { kind: string; id: string; label: string; fromVersion: number | null; toVersion: number | null; change: 'added' | 'removed' | 'changed' | 'same' }
interface SiteRoute { languageCode: string; path: string; title: string; inFrom: boolean; inTo: boolean }
interface Comparison { fromArtifactId: string | null; toArtifactId: string; themeChanged: boolean; changes: Change[]; routes: SiteRoute[] }
interface Grant { grantId: string; url: string; expiresAt: string }
/** The artifact being examined: a candidate to publish, or an earlier publication to return to. */
interface Examined { artifactId: string; rollbackTo?: Publication }

const stateFields = `market publicUrl languages revision pending selectionCount issues{code path message}
  lease{state holder expiresAt fencingToken heldByMe}
  current{id publicId revision kind artifactId artifactDigest restoresPublicationId publishedAt current}
  publications{id publicId revision kind artifactId artifactDigest restoresPublicationId publishedAt current}
  artifacts{id publicId digest themeVersion routeCount createdAt published everPublished matchesSelection}`;
const date = (value: string) => new Date(value).toLocaleString('fr-BE', { dateStyle: 'medium', timeStyle: 'short' });
const time = (value: string) => new Date(value).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' });
const short = (digest: string) => digest.slice(0, 19);
const changeLabels: Record<Change['change'], string> = { added: 'Ajouté', removed: 'Retiré', changed: 'Modifié', same: 'Inchangé' };

type FieldError = { extensions?: { code?: string; issues?: Issue[] }; message?: string };
const firstError = (error: unknown) => (error as { fieldErrors?: FieldError[] })?.fieldErrors?.[0];
function releaseError(error: unknown): string {
  const code = firstError(error)?.extensions?.code;
  const messages: Record<string, string> = {
    PUBLICATION_BUILD_FAILED: 'La construction a été refusée. Rien n’a été publié : la boutique en ligne n’a pas changé.',
    TARGET_VERSION_CHANGED: 'La publication ou le contenu sélectionné a changé depuis le chargement. Rien n’a été publié. Rechargez l’état, puis construisez un nouvel artefact.',
    EDIT_LEASE_LOST: 'Votre réservation de publication a expiré ou a été reprise. Rien n’a été publié. Réservez à nouveau la publication.',
    EDIT_RESERVED: 'Action refusée : la publication est réservée par un autre membre, ou une page concernée est protégée par une expérience. Rien n’a été publié.',
    FORBIDDEN: 'Votre rôle ne permet pas de publier la boutique de ce canal.',
    PUBLICATION_ALREADY_CURRENT: 'Cette version est déjà celle qui est en ligne.',
    PUBLICATION_ARTIFACT_CORRUPT: 'Cet artefact ne correspond plus à son empreinte. Il ne peut pas être publié ; construisez-en un nouveau.',
    PUBLICATION_ARTIFACT_NOT_FOUND: 'Cet artefact n’existe pas dans le canal actif.',
    PUBLICATION_UNAVAILABLE: firstError(error)?.message ?? 'Ce canal ne peut pas être publié.',
    PREVIEW_UNAVAILABLE: 'Le rendu privé n’est pas configuré sur le serveur commerce.',
  };
  return code && messages[code] || contentError(error);
}

export function ReleaseRoute() {
  const { activeChannel } = useChannel();
  const { hasPermissions } = usePermissions();
  return <Page pageId="site-publication">
    <PageTitle>Publication</PageTitle>
    <div className="sfp site rel">
      <p className="sfp-context">Boutique et contenu · Canal {activeChannel?.code ?? 'en cours de chargement'} · Publication locale</p>
      {!hasPermissions(['ReadContent']) ? <p role="alert" className="sfp-error">Votre rôle ne permet pas de consulter la publication de ce canal.</p>
        : activeChannel && <Release key={activeChannel.id} channelId={activeChannel.id} canPublish={hasPermissions(['PublishSite'])} />}
    </div>
  </Page>;
}

function Release({ channelId, canPublish }: { channelId: string; canPublish: boolean }) {
  const [state, setState] = useState<State | null>(null);
  const [examined, setExamined] = useState<Examined | null>(null);
  const [message, setMessage] = useState('');
  const [issues, setIssues] = useState<Issue[]>([]);
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const compareHeading = useRef<HTMLHeadingElement>(null);
  const query = useQuery({ queryKey: ['site-publication', channelId], retry: false, refetchOnWindowFocus: false,
    queryFn: () => api.query<{ sitePublication: State }>(`query{sitePublication{${stateFields}}}`).then(data => data.sitePublication) });
  useEffect(() => { if (query.data) setState(query.data); }, [query.data]);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  useEffect(() => { if (examined) compareHeading.current?.focus(); }, [examined]);

  /** Every action answers with the new state, or explains why nothing changed. */
  async function run<T>(work: () => Promise<T>, done?: (result: T) => string) {
    setBusy(true); setMessage(''); setIssues([]); setSuccess('');
    try { const result = await work(); if (done) setSuccess(done(result)); return result; }
    catch (error) { setMessage(releaseError(error)); setIssues(firstError(error)?.extensions?.issues ?? []); void query.refetch(); return undefined; }
    finally { setBusy(false); }
  }
  const mutate = async (name: string, signature: string, variables: Record<string, unknown>, done: string) => {
    const next = await run(() => api.query<Record<string, State>>(`mutation(${signature}){${name}{${stateFields}}}`, variables).then(data => Object.values(data)[0]), () => done);
    if (next) setState(next);
    return next;
  };

  if (query.isPending && !state) return <p role="status">Chargement de la publication…</p>;
  if (!state) return <div role="alert" className="sfp-error"><p>{releaseError(query.error)}</p><Button variant="outline" onClick={() => void query.refetch()}>Réessayer</Button></div>;
  const held = state.lease.heldByMe && !!state.lease.expiresAt && new Date(state.lease.expiresAt).getTime() > now;
  const target = { expectedRevision: state.revision, fencingToken: state.lease.fencingToken };
  const candidate = state.artifacts.find(artifact => artifact.matchesSelection && !artifact.published);
  const currentArtifact = state.artifacts.find(artifact => artifact.published);

  async function build() {
    const artifact = await run(() => api.query<{ buildSiteArtifact: Artifact }>('mutation($input:BuildSiteArtifactInput!){buildSiteArtifact(input:$input){id publicId}}', { input: target }).then(data => data.buildSiteArtifact),
      result => `Artefact ${result.publicId} construit et vérifié. Il n’est pas publié : comparez-le, puis publiez-le.`);
    if (artifact) { await query.refetch(); setExamined({ artifactId: artifact.id }); }
  }
  async function publish(artifact: Artifact) {
    if (!window.confirm(`Publier ${artifact.publicId} ? La boutique en ligne du marché « ${state!.market} » servira cette version dès maintenant.`)) return;
    if (await mutate('publishSiteArtifact(input:$input)', '$input:PublishSiteArtifactInput!', { input: { ...target, artifactId: artifact.id } }, `${artifact.publicId} est en ligne.`)) setExamined(null);
  }
  async function rollback(publication: Publication) {
    if (!window.confirm(`Revenir à ${publication.publicId} ? La boutique en ligne servira de nouveau cette version. Le contenu, les commandes et les paiements ne sont pas modifiés.`)) return;
    if (await mutate('rollbackSitePublication(input:$input)', '$input:RollbackSitePublicationInput!', { input: { ...target, publicationId: publication.id } },
      `La boutique sert de nouveau la version de ${publication.publicId}. Le contenu sélectionné n’a pas été modifié.`)) setExamined(null);
  }

  const examinedArtifact = examined && state.artifacts.find(artifact => artifact.id === examined.artifactId);
  return <>
    <div className="sfp-heading">
      <div><h2>Publication de la boutique</h2><p>Construisez un artefact du contenu sélectionné, comparez-le à la version en ligne, publiez-le, ou revenez à une publication précédente.</p></div>
      {state.current && <a className="sfp-link" href={state.publicUrl} target="_blank" rel="noreferrer">Ouvrir la boutique publiée</a>}
    </div>

    <section className="sfp-panel rel-status" aria-label="État de la publication">
      <dl className="sfp-facts rel-facts">
        <div><dt>En ligne</dt><dd>{state.current
          ? <><strong>{state.current.publicId}</strong> · {state.current.kind === 'rollback' ? 'retour arrière' : 'publication'} du {date(state.current.publishedAt)}<br /><span className="sfp-ref">{currentArtifact?.publicId ?? `artefact #${state.current.artifactId}`} · {short(state.current.artifactDigest)}</span></>
          : 'Rien n’est publié pour ce marché.'}</dd></div>
        <div><dt>Contenu sélectionné</dt><dd className={state.pending ? 'sfp-tone-attention' : 'sfp-tone-confirmed'}>
          {state.pending ? (state.current ? 'Des versions sélectionnées ou validées ne sont pas en ligne.' : `${state.selectionCount} élément(s) prêts à publier.`) : 'Identique à la version en ligne.'}</dd></div>
        <div><dt>Adresse locale</dt><dd className="sfp-ref">{state.publicUrl}</dd></div>
      </dl>
      {!!state.issues.length && <div className="sfp-error" role="status"><p>La sélection actuelle ne peut pas être construite :</p><IssueList issues={state.issues} /></div>}
    </section>

    <section className="sfp-panel site-lease" aria-label="Réservation de la publication">
      <div><h3>{held ? 'Vous avez réservé la publication' : canPublish ? 'Réserver la publication pour construire ou publier' : 'Consultation en lecture seule'}</h3>
        <p className="sfp-note">{held ? `Expire à ${time(state.lease.expiresAt!)}. Une seule personne à la fois construit et publie.`
          : state.lease.state === 'active' ? 'Un autre membre a réservé la publication : seul son détenteur peut construire ou publier.'
            : canPublish ? 'L’état, l’historique et les comparaisons restent consultables sans réservation.' : 'Votre rôle permet de consulter et de comparer, pas de publier.'}</p>
        {state.lease.heldByMe && !held && <p className="sfp-error" role="status">Votre réservation a expiré. Rien n’a été publié depuis.</p>}</div>
      {canPublish && <div className="site-actions">{held
        ? <><Button variant="outline" disabled={busy} onClick={() => void mutate('renewPublicationLease(fencingToken:$t)', '$t:Int!', { t: state.lease.fencingToken }, 'Réservation prolongée de cinq minutes.')}>Renouveler</Button>
          <Button variant="ghost" disabled={busy} onClick={() => void mutate('releasePublicationLease(fencingToken:$t)', '$t:Int!', { t: state.lease.fencingToken }, 'Réservation libérée.')}>Libérer</Button></>
        : <Button disabled={busy || state.lease.state === 'active'} onClick={() => void mutate('acquirePublicationLease(expectedRevision:$r)', '$r:Int!', { r: state.revision }, 'Publication réservée pour cinq minutes.')}>Réserver la publication</Button>}</div>}
    </section>

    {message && <div role="alert" className="sfp-error"><p>{message}</p><IssueList issues={issues} /></div>}
    {success && <p role="status" className="site-success">{success}</p>}

    <section className="sfp-panel rel-prepare" aria-labelledby="rel-prepare">
      <div className="site-section-heading"><h3 id="rel-prepare">Préparer la prochaine version</h3>
        {candidate && <span className="site-badge">{candidate.publicId} · construit, pas en ligne</span>}</div>
      <p className="sfp-note">Un artefact fige les versions sélectionnées des pages et les dernières versions validées de la navigation, du thème, des articles et des médias. Les prix et les stocks n’y figurent pas : ils sont lus au catalogue à chaque affichage.</p>
      <div className="site-actions">
        {canPublish && <Button variant={candidate ? 'outline' : 'default'} disabled={busy || !held || !state.pending || !!state.issues.length} onClick={() => void build()}>{busy ? 'Travail en cours…' : candidate ? 'Reconstruire l’artefact' : 'Construire l’artefact'}</Button>}
        {candidate && <Button variant="outline" disabled={busy} onClick={() => setExamined({ artifactId: candidate.id })}>Comparer {candidate.publicId} à la version en ligne</Button>}
      </div>
      {canPublish && !held && state.pending && <p className="sfp-note">Réservez la publication pour construire.</p>}
      {!state.pending && <p className="sfp-note">Rien à construire : le contenu sélectionné est déjà en ligne.</p>}
    </section>

    {examined && examinedArtifact && <Compare key={examined.artifactId} artifact={examinedArtifact} state={state} headingRef={compareHeading}
      action={examined.rollbackTo
        ? canPublish && <Button disabled={busy || !held} onClick={() => void rollback(examined.rollbackTo!)}>Revenir à {examined.rollbackTo.publicId}</Button>
        : canPublish && !examinedArtifact.published && <Button disabled={busy || !held || !examinedArtifact.matchesSelection} onClick={() => void publish(examinedArtifact)}>Publier {examinedArtifact.publicId}</Button>}
      note={!canPublish ? 'Votre rôle ne permet pas de publier.' : !held ? 'Réservez la publication pour agir.'
        : !examined.rollbackTo && !examinedArtifact.matchesSelection ? 'Le contenu sélectionné a changé depuis cette construction : reconstruisez l’artefact avant de publier.' : ''}
      onClose={() => setExamined(null)} />}

    <section className="sfp-panel" aria-labelledby="rel-history">
      <h3 id="rel-history">Historique des publications</h3>
      {!state.publications.length ? <p className="sfp-note rel-empty">Aucune publication pour ce marché.</p>
        : <ol className="rel-history">{state.publications.map(publication => {
          const served = state.current?.artifactId === publication.artifactId;
          return <li key={publication.id} data-publication={publication.publicId}>
            <div><strong>{publication.publicId}</strong>{publication.current && <span className="site-issue rel-live">En ligne</span>}
              <span className="sfp-note">{publication.kind === 'rollback' ? `Retour arrière vers ${state.publications.find(item => item.id === publication.restoresPublicationId)?.publicId ?? 'une publication antérieure'}` : 'Publication'} · {date(publication.publishedAt)}</span>
              <span className="sfp-ref">artefact #{publication.artifactId} · {short(publication.artifactDigest)}</span></div>
            {!served && <Button variant="outline" disabled={busy} onClick={() => setExamined({ artifactId: publication.artifactId, rollbackTo: publication })}>Comparer et revenir à cette version</Button>}
          </li>;
        })}</ol>}
      <p className="sfp-note">Un retour arrière rebascule la boutique sur un artefact déjà publié. Il ne modifie ni les versions du contenu, ni les commandes, ni les paiements.</p>
    </section>
  </>;
}

function IssueList({ issues }: { issues: Issue[] }) {
  if (!issues.length) return null;
  return <ul className="site-issues">{issues.map((issue, index) => <li key={`${issue.path}:${index}`} data-issue={issue.code}>
    <span className="site-issue site-issue-blocked">À corriger</span><span>{issue.message}</span></li>)}</ul>;
}

/** Version by version, then rendered: the version in line on one side, the examined artifact on the other. */
function Compare({ artifact, state, action, note, onClose, headingRef }: {
  artifact: Artifact; state: State; action: React.ReactNode; note: string; onClose: () => void; headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const [grant, setGrant] = useState<Grant | null>(null);
  const [bound, setBound] = useState(false);
  const [route, setRoute] = useState('');
  const [view, setView] = useState<'both' | 'before' | 'after'>('both');
  const [message, setMessage] = useState('');
  const comparison = useQuery({ queryKey: ['site-comparison', artifact.id, state.revision], retry: false, refetchOnWindowFocus: false,
    queryFn: () => api.query<{ compareSiteArtifacts: Comparison }>('query($to:ID!){compareSiteArtifacts(toArtifactId:$to){fromArtifactId toArtifactId themeChanged changes{kind id label fromVersion toVersion change} routes{languageCode path title inFrom inTo}}}', { to: artifact.id }).then(data => data.compareSiteArtifacts) });
  useEffect(() => {
    let cancelled = false;
    api.query<{ issueArtifactPreview: Grant }>('mutation($id:ID!){issueArtifactPreview(artifactId:$id){grantId url expiresAt}}', { id: artifact.id })
      .then(data => { if (!cancelled) setGrant(data.issueArtifactPreview); }, error => { if (!cancelled) setMessage(releaseError(error)); });
    return () => { cancelled = true; };
  }, [artifact.id]);
  const data = comparison.data;
  const routes = data?.routes ?? [];
  const selected = routes.find(item => `${item.languageCode}${item.path}` === route) ?? routes.find(item => item.languageCode === state.languages[0] && item.path === '/') ?? routes[0];
  const suffix = selected ? `/${selected.languageCode}${selected.path === '/' ? '' : selected.path}` : '';
  const changed = data?.changes.filter(item => item.change !== 'same') ?? [];
  // The first load of the private frame binds the grant to this browser; deep addresses work afterwards.
  const after = grant && (bound && selected ? `${new URL(grant.url).origin}/apercu/${grant.grantId}/site${suffix}` : grant.url);
  const before = state.current && selected?.inFrom ? `${state.publicUrl}${suffix}` : null;
  return <section className="sfp-panel rel-compare" aria-labelledby="rel-compare">
    <div className="site-section-heading"><h3 id="rel-compare" ref={headingRef} tabIndex={-1}>Comparer {artifact.publicId} à la version en ligne</h3>
      <Button variant="ghost" onClick={onClose}>Fermer la comparaison</Button></div>
    <p className="sfp-ref">{artifact.publicId} · {short(artifact.digest)} · {artifact.routeCount} adresse(s) · thème {artifact.themeVersion} · construit le {date(artifact.createdAt)}</p>
    {comparison.isPending ? <p role="status">Comparaison en cours…</p> : comparison.isError || !data ? <p role="alert" className="sfp-error">{releaseError(comparison.error)}</p> : <>
      {!data.fromArtifactId && <p className="sfp-note">Rien n’est en ligne : tout le contenu de cet artefact serait publié pour la première fois.</p>}
      {data.themeChanged && <p className="sfp-warning" role="status">La version du thème diffère de celle de la version en ligne.</p>}
      {!changed.length ? <p className="sfp-note">Aucune différence de contenu avec la version en ligne.</p>
        : <div className="rel-table-wrap"><table className="rel-table">
          <caption>{changed.length} différence(s) de contenu · {data.changes.length - changed.length} élément(s) inchangé(s)</caption>
          <thead><tr><th scope="col">Élément</th><th scope="col">En ligne</th><th scope="col">{artifact.publicId}</th><th scope="col">Différence</th></tr></thead>
          <tbody>{changed.map(item => <tr key={`${item.kind}:${item.id}`} data-change={item.change}>
            <th scope="row">{item.label}</th><td>{item.fromVersion ? `v${item.fromVersion}` : '—'}</td><td>{item.toVersion ? `v${item.toVersion}` : '—'}</td>
            <td><span className={`site-issue rel-change-${item.change}`}>{changeLabels[item.change]}</span></td></tr>)}</tbody>
        </table></div>}
      <div className="rel-render-controls">
        <label>Adresse à afficher
          <select className="site-select" value={selected ? `${selected.languageCode}${selected.path}` : ''} onChange={event => setRoute(event.target.value)} disabled={!bound}>
            {routes.map(item => <option key={`${item.languageCode}${item.path}`} value={`${item.languageCode}${item.path}`}>
              {item.languageCode.toUpperCase()} · {item.title} ({item.path}){!item.inTo ? ' · retirée' : !item.inFrom ? ' · nouvelle' : ''}</option>)}
          </select></label>
        <div className="sfp-widths" role="group" aria-label="Rendus affichés">
          {([['both', 'Les deux'], ['before', 'En ligne'], ['after', artifact.publicId]] as const).map(([value, label]) =>
            <Button key={value} variant="outline" aria-pressed={view === value} onClick={() => setView(value)}>{label}</Button>)}
        </div>
      </div>
      {message && <p role="alert" className="sfp-error">{message}</p>}
      <div className={`rel-frames rel-frames-${view}`}>
        {view !== 'after' && <figure><figcaption>En ligne{state.current ? ` · ${state.current.publicId}` : ''}</figcaption>
          {before ? <div className="sfp-viewport"><iframe src={before} title="Rendu de la version en ligne" sandbox="allow-same-origin" referrerPolicy="no-referrer" /></div>
            : <div className="sfp-empty"><p>{state.current ? 'Cette adresse n’existe pas dans la version en ligne.' : 'Rien n’est en ligne.'}</p></div>}</figure>}
        {view !== 'before' && <figure><figcaption>{artifact.publicId} · rendu privé{grant ? `, valable jusqu’à ${time(grant.expiresAt)}` : ''}</figcaption>
          {!after ? <div className="sfp-empty"><p>{message ? 'Rendu privé indisponible.' : 'Préparation du rendu privé…'}</p></div>
            : selected && !selected.inTo ? <div className="sfp-empty"><p>Cette adresse n’existe pas dans {artifact.publicId}.</p></div>
              : <div className="sfp-viewport"><iframe src={after} onLoad={() => setBound(true)} title={`Rendu privé de ${artifact.publicId}`} sandbox="allow-same-origin" referrerPolicy="no-referrer" /></div>}</figure>}
      </div>
      <p className="sfp-note">Les deux rendus lisent les prix et les stocks actuels du catalogue : seules les différences de contenu, de navigation et de thème apparaissent.</p>
    </>}
    <div className="site-actions rel-decide">{action}{note && <span className="sfp-note">{note}</span>}</div>
  </section>;
}
