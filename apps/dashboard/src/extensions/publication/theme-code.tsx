import { api, Button, Input, Page, PageTitle, useChannel, usePermissions } from '@vendure/dashboard';
import { useQuery } from '@tanstack/react-query';
import { type FormEvent, useEffect, useState } from 'react';
import { errorMessage as contentError } from '../content/types';

type Files = Record<string, string>;
interface Capability { enabled: boolean; reason: string | null; warning: string; runtime: string | null; requiredRuntime: string }
interface Proposal { id: string; title: string; revision: number; headVersion: number; updatedAt: string }
interface Approved { buildId: string; proposalId: string; version: number; sourceDigest: string; bundleDigest: string; decidedAt: string }
interface CodeState { capability: Capability; proposals: Proposal[]; approved: Approved | null }
interface Build { id: string; version: number; sourceDigest: string; status: string; message: string; bundleDigest: string | null; bundle: { css: string; layout: unknown[] } | null; durationMs: number; runtime: string; log: string; createdAt: string }
interface Version { version: number; files: Files; sourceDigest: string; createdAt: string; builds: Build[] }
interface Detail extends Proposal { versions: Version[] }
interface Grant { grantId: string; url: string }

const stateFields = 'capability{enabled reason warning runtime requiredRuntime} proposals{id title revision headVersion updatedAt} approved{buildId proposalId version sourceDigest bundleDigest decidedAt}';
const buildFields = 'id version sourceDigest status message bundleDigest bundle durationMs runtime log createdAt';
const detailFields = `id title revision headVersion updatedAt versions{version files sourceDigest createdAt builds{${buildFields}}}`;
const date = (value: string) => new Date(value).toLocaleString('fr-BE', { dateStyle: 'medium', timeStyle: 'short' });
const short = (digest: string) => digest.slice(0, 19);
const starter: Files = { 'theme.js': `// Exécuté uniquement à la construction, dans le bac à sable, avec des données de démonstration.
// Retourne une feuille de style et un arbre de mise en page ; les emplacements header, content et footer
// sont remplis par la boutique.
export default input => ({
  css: '.vitrine__bandeau{background:#1f5f4a;color:#fff;padding:12px 24px}',
  layout: [{ tag: 'div', class: 'vitrine', children: [
    { tag: 'p', class: 'vitrine__bandeau', children: ['Livraison offerte cette semaine'] },
    { slot: 'header' }, { slot: 'content' }, { slot: 'footer' },
  ] }],
});
` };
const statuses: Record<string, string> = {
  built: 'Construit', 'invalid-source': 'Sources refusées', 'theme-error': 'Erreur du code', 'invalid-output': 'Sortie refusée',
  timeout: 'Arrêté : durée dépassée', memory: 'Arrêté : mémoire dépassée', 'output-limit': 'Arrêté : sortie trop volumineuse', crashed: 'Arrêté sans résultat',
};
function codeError(error: unknown): string {
  const first = (error as { fieldErrors?: { extensions?: { code?: string }; message?: string }[] })?.fieldErrors?.[0];
  const code = first?.extensions?.code;
  const messages: Record<string, string> = {
    THEME_CODE_DISABLED: first?.message ?? 'Le code libre est désactivé sur cette installation.',
    THEME_CODE_INVALID: first?.message ?? 'Ces fichiers ne sont pas acceptés.',
    THEME_CODE_UNCHANGED: 'Ces fichiers sont identiques à la dernière version : rien n’a été enregistré.',
    THEME_CODE_NOT_BUILT: 'Cette construction a échoué : elle ne peut être ni prévisualisée ni approuvée.',
    THEME_CODE_CORRUPT: 'Cette construction ne correspond plus à son empreinte. Construisez de nouveau cette version.',
    TARGET_VERSION_CHANGED: 'La proposition a changé depuis son chargement. Rien n’a été enregistré ni approuvé. Rechargez-la.',
    FORBIDDEN: 'Votre rôle ne permet pas cette action sur le code du thème.',
    PUBLICATION_BUILD_FAILED: 'L’aperçu n’a pas pu être préparé : le contenu sélectionné du canal ne peut pas être construit. Corrigez-le depuis Publication.',
  };
  return code && messages[code] || contentError(error);
}

export function ThemeCodeRoute({ id }: { id?: string }) {
  const { activeChannel } = useChannel();
  const { hasPermissions } = usePermissions();
  return <Page pageId="site-theme-code">
    <PageTitle>Code du thème</PageTitle>
    <div className="sfp site code">
      <p className="sfp-context">Boutique et contenu · Canal {activeChannel?.code ?? 'en cours de chargement'} · Code du thème</p>
      {!hasPermissions(['ReadContent']) ? <p role="alert" className="sfp-error">Votre rôle ne permet pas de consulter le code du thème de ce canal.</p>
        : activeChannel && <ThemeCode key={`${activeChannel.id}:${id ?? ''}`} channelId={activeChannel.id} id={id}
          canEdit={hasPermissions(['EditContent'])} canApprove={hasPermissions(['ApproveThemeCode'])} />}
    </div>
  </Page>;
}

function ThemeCode({ channelId, id, canEdit, canApprove }: { channelId: string; id?: string; canEdit: boolean; canApprove: boolean }) {
  const query = useQuery({ queryKey: ['theme-code', channelId], retry: false, refetchOnWindowFocus: false,
    queryFn: () => api.query<{ themeCode: CodeState }>(`query{themeCode{${stateFields}}}`).then(data => data.themeCode) });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState('');
  if (query.isPending) return <p role="status">Chargement du code du thème…</p>;
  if (!query.data) return <div role="alert" className="sfp-error"><p>{codeError(query.error)}</p><Button variant="outline" onClick={() => void query.refetch()}>Réessayer</Button></div>;
  const state = query.data;
  const enabled = state.capability.enabled;

  async function create(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      const created = await api.query<{ createThemeCodeProposal: Detail }>('mutation($input:CreateThemeCodeProposalInput!){createThemeCodeProposal(input:$input){id}}', { input: { title, files: starter } });
      window.location.assign(`/dashboard/site/code/${created.createThemeCodeProposal.id}`);
    } catch (error) { setMessage(codeError(error)); } finally { setBusy(false); }
  }
  async function withdraw() {
    if (!window.confirm('Retirer le code approuvé ? La prochaine publication utilisera de nouveau le thème intégré. La boutique en ligne ne change pas tant que vous ne publiez pas.')) return;
    setBusy(true); setMessage('');
    try { await api.query(`mutation{withdrawThemeCode{${stateFields}}}`); await query.refetch(); }
    catch (error) { setMessage(codeError(error)); } finally { setBusy(false); }
  }

  return <>
    <div className="sfp-heading">
      <div><h2>Code du thème</h2><p>Proposez du code, construisez-le dans un bac à sable, prévisualisez le résultat, puis approuvez la construction exacte qui sera publiée avec la boutique.</p></div>
    </div>
    <p className="sfp-warning" role="note"><strong>Protection partielle.</strong> {state.capability.warning}</p>
    {!enabled && <p className="sfp-error" role="status"><strong>Code libre désactivé.</strong> {state.capability.reason}</p>}
    <section className="sfp-panel" aria-labelledby="code-approved">
      <h3 id="code-approved">Code approuvé pour ce canal</h3>
      {state.approved
        ? <><p>Proposition #{state.approved.proposalId}, version {state.approved.version}, approuvée le {date(state.approved.decidedAt)}.<br />
            <span className="sfp-ref">source {short(state.approved.sourceDigest)} · sortie {short(state.approved.bundleDigest)}</span></p>
          <p className="site-note">Ce code entre dans le prochain artefact. Il n’est en ligne qu’après une publication depuis <a href="/dashboard/publication">Publication</a>, et un retour arrière y rétablit le thème précédent.</p>
          {canApprove && <Button variant="outline" disabled={busy} onClick={() => void withdraw()}>Retirer le code approuvé</Button>}</>
        : <p className="sfp-empty">Aucun code approuvé : la boutique utilise le thème intégré.</p>}
    </section>
    {id ? <ProposalDetail id={id} channelId={channelId} approved={state.approved} enabled={enabled} canEdit={canEdit} canApprove={canApprove} onDecision={() => void query.refetch()} />
      : <section className="sfp-panel" aria-labelledby="code-proposals">
        <h3 id="code-proposals">Propositions</h3>
        {state.proposals.length ? <ul className="sfp-list">{state.proposals.map(item => <li key={item.id}>
          <a href={`/dashboard/site/code/${item.id}`}>{item.title}</a><span className="sfp-ref">version {item.headVersion} · {date(item.updatedAt)}</span></li>)}</ul>
          : <p className="sfp-empty">Aucune proposition de code pour ce canal.</p>}
        {canEdit && <form className="site-create" onSubmit={event => void create(event)}>
          <label>Titre de la proposition<Input required maxLength={120} value={title} onChange={event => setTitle(event.target.value)} /></label>
          <Button type="submit" disabled={busy || !title.trim()}>Créer une proposition</Button>
        </form>}
        {message && <p role="alert" className="sfp-error">{message}</p>}
      </section>}
  </>;
}

function ProposalDetail({ id, channelId, approved, enabled, canEdit, canApprove, onDecision }: {
  id: string; channelId: string; approved: Approved | null; enabled: boolean; canEdit: boolean; canApprove: boolean; onDecision: () => void;
}) {
  const query = useQuery({ queryKey: ['theme-code-proposal', channelId, id], retry: false, refetchOnWindowFocus: false,
    queryFn: () => api.query<{ themeCodeProposal: Detail }>(`query($id:ID!){themeCodeProposal(id:$id){${detailFields}}}`, { id }).then(data => data.themeCodeProposal) });
  const [detail, setDetail] = useState<Detail | null>(null);
  const [shown, setShown] = useState(0);
  const [files, setFiles] = useState<Files>({});
  const [file, setFile] = useState('theme.js');
  const [newFile, setNewFile] = useState('');
  const [message, setMessage] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState('');
  /** Feedback is shown next to the action that produced it. */
  const [place, setPlace] = useState<'edit' | 'build'>('edit');
  const [grant, setGrant] = useState<Grant | null>(null);
  const load = (next: Detail, version = next.headVersion) => {
    setDetail(next); setShown(version); setGrant(null);
    setFiles(next.versions.find(item => item.version === version)?.files ?? {}); setFile('theme.js');
  };
  useEffect(() => { if (query.data) load(query.data); }, [query.data]);
  if (query.isPending && !detail) return <p role="status">Chargement de la proposition…</p>;
  if (!detail) return <div role="alert" className="sfp-error"><p>{codeError(query.error)}</p><a href="/dashboard/site/code">Retour aux propositions</a></div>;
  const version = detail.versions.find(item => item.version === shown)!;
  const previous = detail.versions.find(item => item.version === shown - 1);
  const dirty = JSON.stringify(files) !== JSON.stringify(version.files);
  const build = version.builds[0];
  const head = shown === detail.headVersion;

  async function act<T>(label: string, work: () => Promise<T>, done: (result: T) => string) {
    setBusy(label); setMessage(''); setSuccess(''); setPlace(label === 'save' || label === 'build' ? 'edit' : 'build');
    try { const result = await work(); setSuccess(done(result)); return result; }
    catch (error) { setMessage(codeError(error)); return undefined; }
    finally { setBusy(''); }
  }
  const save = () => act('save', () => api.query<{ saveThemeCodeVersion: Detail }>(`mutation($input:SaveThemeCodeVersionInput!){saveThemeCodeVersion(input:$input){${detailFields}}}`,
    { input: { proposalId: id, expectedRevision: detail.revision, files } }).then(data => { load(data.saveThemeCodeVersion); return data.saveThemeCodeVersion; }),
    result => `Version ${result.headVersion} enregistrée. Elle n’est ni construite ni approuvée.`);
  const runBuild = () => act('build', async () => {
    const result = (await api.query<{ buildThemeCode: Build }>(`mutation($id:ID!,$v:Int!){buildThemeCode(proposalId:$id,version:$v){${buildFields}}}`, { id, v: shown })).buildThemeCode;
    const next = (await query.refetch()).data; if (next) load(next, shown);
    return result;
  }, result => result.status === 'built' ? `Version ${shown} construite en ${result.durationMs} ms. Prévisualisez-la avant de l’approuver.` : '');
  const preview = () => act('preview', () => api.query<{ previewThemeCode: { grant: Grant } }>('mutation($id:ID!){previewThemeCode(buildId:$id){grant{grantId url}}}', { id: build.id })
    .then(data => { setGrant(data.previewThemeCode.grant); return data.previewThemeCode; }), () => 'Aperçu privé prêt : le contenu sélectionné du canal, rendu avec cette construction. Il n’est pas public.');
  async function approve() {
    if (!build.bundleDigest || !window.confirm(`Approuver la version ${shown} ?\n\nSource ${short(build.sourceDigest)}\nSortie ${short(build.bundleDigest)}\n\nCette construction exacte entrera dans le prochain artefact. Rien n’est mis en ligne par l’approbation.`)) return;
    if (await act('approve', () => api.query(`mutation($input:ApproveThemeCodeInput!){approveThemeCode(input:$input){${stateFields}}}`,
      { input: { buildId: build.id, sourceDigest: build.sourceDigest, bundleDigest: build.bundleDigest } }), () => `Version ${shown} approuvée. Construisez puis publiez un artefact depuis Publication pour la mettre en ligne.`)) onDecision();
  }
  function addFile() {
    const name = newFile.trim();
    if (!/^(?:[a-z0-9][a-z0-9_-]{0,39}\/){0,3}[a-z0-9][a-z0-9_-]{0,39}\.(?:js|json|css)$/.test(name) || name in files) { setMessage('Nom de fichier refusé : minuscules, chiffres et tirets, extension .js, .json ou .css, sans doublon.'); return; }
    setFiles({ ...files, [name]: '' }); setFile(name); setNewFile(''); setMessage('');
  }
  const editable = canEdit && head && !busy;
  const isApproved = !!build && approved?.buildId === build.id;

  return <>
    <a className="sfp-back" href="/dashboard/site/code">← Propositions</a>
    <div className="sfp-heading"><div><h2>{detail.title}</h2><p>Proposition #{detail.id} · {detail.versions.length} version(s) · dernière modification le {date(detail.updatedAt)}</p></div></div>
    <div className="site-columns">
      <section className="sfp-panel site-edit" aria-labelledby="code-edit">
        <h3 id="code-edit">Version {shown}{head ? '' : ' (ancienne, lecture seule)'} <span className="sfp-ref">source {short(version.sourceDigest)}</span></h3>
        <div className="sfp-controls" role="tablist" aria-label="Fichiers de la version">
          {Object.keys(files).sort().map(name => <Button key={name} role="tab" aria-selected={name === file} variant={name === file ? 'default' : 'outline'} onClick={() => setFile(name)}>{name}</Button>)}
        </div>
        <label>Contenu de {file}
          <textarea className="code-source" spellCheck={false} rows={18} value={files[file] ?? ''} readOnly={!editable} onChange={event => setFiles({ ...files, [file]: event.target.value })} />
        </label>
        {editable && <div className="sfp-controls">
          <label>Nouveau fichier<Input value={newFile} placeholder="lib/couleurs.js" onChange={event => setNewFile(event.target.value)} /></label>
          <Button variant="outline" onClick={addFile} disabled={!newFile.trim()}>Ajouter le fichier</Button>
          {file !== 'theme.js' && <Button variant="outline" onClick={() => { const { [file]: _removed, ...rest } = files; setFiles(rest); setFile('theme.js'); }}>Retirer {file}</Button>}
        </div>}
        <div className="site-actions">
          {canEdit && head && <Button disabled={!editable || !dirty} onClick={() => void save()}>{busy === 'save' ? 'Enregistrement…' : 'Enregistrer une nouvelle version'}</Button>}
          {canEdit && <Button variant="outline" disabled={!enabled || !!busy || dirty} onClick={() => void runBuild()}>{busy === 'build' ? 'Construction dans le bac à sable…' : 'Construire dans le bac à sable'}</Button>}
        </div>
        {dirty && <p className="site-note">Modifications non enregistrées : enregistrez une version avant de construire.</p>}
        {!enabled && <p className="site-note">Construction refusée : isolation système non éprouvée. Les versions restent enregistrées et consultables.</p>}
        {place === 'edit' && message && <p role="alert" className="sfp-error">{message}</p>}
        {place === 'edit' && success && <p role="status" className="site-success">{success}</p>}
      </section>
      <aside className="sfp-panel"><h3>Versions</h3><ol className="site-history">{detail.versions.map(item => <li key={item.version}>
        <button type="button" aria-current={item.version === shown} onClick={() => load(detail, item.version)}>
          <strong>Version {item.version}</strong><span>{date(item.createdAt)} · {item.builds[0] ? statuses[item.builds[0].status] ?? item.builds[0].status : 'non construite'}{approved?.proposalId === detail.id && approved.version === item.version ? ' · approuvée' : ''}</span>
        </button></li>)}</ol></aside>
    </div>
    {previous && <section className="sfp-panel" aria-labelledby="code-compare">
      <h3 id="code-compare">Ce que la version {shown} change par rapport à la version {previous.version}</h3>
      <div className="site-comparison">
        <div><h4>Version {previous.version}</h4><pre className="code-source">{previous.files[file] ?? '(fichier absent)'}</pre></div>
        <div><h4>Version {shown}</h4><pre className="code-source">{version.files[file] ?? '(fichier absent)'}</pre></div>
      </div>
    </section>}
    <section className="sfp-panel" aria-labelledby="code-build">
      <h3 id="code-build">Construction de la version {shown}</h3>
      {!build ? <p className="sfp-empty">Cette version n’a pas encore été construite.</p> : <>
        <p className={build.status === 'built' ? 'sfp-tone-confirmed' : 'sfp-tone-attention'}><strong>{statuses[build.status] ?? build.status}</strong> · {build.message} <span className="sfp-ref">{date(build.createdAt)} · {build.durationMs} ms · {build.runtime}</span></p>
        {build.bundleDigest && <p className="sfp-ref">sortie {short(build.bundleDigest)} · {build.bundle?.css.length ?? 0} caractères de CSS · données inertes, aucun code</p>}
        {build.log && <details><summary>Journal de la construction</summary><pre className="code-source">{build.log}</pre></details>}
        {build.bundle && <details><summary>Sortie produite (feuille de style et mise en page)</summary><pre className="code-source">{build.bundle.css}{'\n\n'}{JSON.stringify(build.bundle.layout, null, 2)}</pre></details>}
        {build.status === 'built' && <div className="site-actions">
          <Button variant="outline" disabled={!!busy || !enabled} onClick={() => void preview()}>{busy === 'preview' ? 'Préparation…' : 'Prévisualiser dans la boutique'}</Button>
          {canApprove && <Button disabled={!!busy || !enabled || isApproved} onClick={() => void approve()}>{isApproved ? 'Construction approuvée' : 'Approuver cette construction'}</Button>}
          {!canApprove && <span className="site-note">L’approbation demande le droit « ApproveThemeCode ».</span>}
        </div>}
      </>}
      {place === 'build' && message && <p role="alert" className="sfp-error">{message}</p>}
      {place === 'build' && success && <p role="status" className="site-success">{success}</p>}
      {grant && <div className="sfp-viewport sfp-viewport-full"><iframe key={grant.grantId} src={grant.url} title={`Aperçu privé de la version ${shown}`} sandbox="allow-same-origin" referrerPolicy="no-referrer" /></div>}
    </section>
  </>;
}
