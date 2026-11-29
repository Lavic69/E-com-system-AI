import { api, Button, Page, PageTitle, useChannel, usePermissions } from '@vendure/dashboard';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Block, Detail, PageSummary, errorMessage as contentError, pageFields } from '../content/types';

interface Provider { id: string; label: string; kind: 'simulated' | 'model'; billing: 'none' | 'paid' }
interface Assistant { state: 'available' | 'missing' | 'paid' | 'unavailable'; simulated: boolean; message: string; provider: Provider | null; examples: string[] }
interface Segment { op: 'same' | 'added' | 'removed'; text: string }
interface BlockChange { blockId: string; type: Block['type']; change: 'added' | 'removed' | 'modified' | 'moved' | 'unchanged'; fromPosition: number | null; toPosition: number | null; fields: string[]; before: Block | null; after: Block | null; segments: Segment[] | null }
interface Diff { title: { before: string; after: string; segments: Segment[] } | null; blocks: BlockChange[]; summary: Record<BlockChange['change'], number> & { titleChanged: boolean } }
interface Proposal {
  id: string; sequence: number; createdAt: string; instruction: string; authorId: string; baseRevision: number; baseHeadVersion: number;
  proposedDigest: string; digest: string; diff: Diff; explanation: string[]; unrecognized: string[]; provider: Provider;
  state: 'proposed' | 'approved' | 'applied' | 'refused' | 'superseded'; current: boolean; actionId: string | null; actionState: string | null;
  approvalRef: string | null; approvedAt: string | null; appliedVersion: number | null; evidenceRef: string | null; errorCode: string | null;
}
interface Grant { url: string; expiresAt: string; version: number }

const proposalFields = `id sequence createdAt instruction authorId baseRevision baseHeadVersion proposedDigest digest diff explanation unrecognized
  provider{id label kind billing} state current actionId actionState approvalRef approvedAt appliedVersion evidenceRef errorCode`;
/** Rights checked again by the server; the screen only hides what would be refused. `hasPermissions` means
 * "any of": each right is tested on its own. */
const applyRights = ['EditContent', 'ProposeOperations', 'ApproveOperations', 'ExecuteOperations'];
const typeLabels: Record<Block['type'], string> = { text: 'Paragraphe', media: 'Image', product: 'Produit' };
const changeLabels: Record<BlockChange['change'], string> = { added: 'Ajouté', removed: 'Retiré', modified: 'Modifié', moved: 'Déplacé', unchanged: 'Inchangé' };
const stateLabels: Record<Proposal['state'], string> = { proposed: 'À relire', approved: 'Approuvée, application à terminer', applied: 'Appliquée', refused: 'Refusée', superseded: 'Remplacée' };
const time = (value: string) => new Date(value).toLocaleString('fr-BE', { dateStyle: 'short', timeStyle: 'short' });
const short = (digest: string) => digest.slice(0, 19);

type FieldError = { extensions?: { code?: string }; message?: string };
const firstError = (error: unknown) => (error as { fieldErrors?: FieldError[] })?.fieldErrors?.[0];
/** Server messages of this module are written for the merchant; S11 codes keep their own wording. */
function editError(error: unknown) {
  const first = firstError(error);
  const code = first?.extensions?.code ?? '';
  if (/^(PAGE_EDIT_|PROPOSAL_|APPROVAL_|TARGET_VERSION_CHANGED|EDIT_LEASE_LOST|EDIT_RESERVED|INVALID_PAGE_EDIT)/.test(code) && first?.message) return first.message;
  if (code === 'FORBIDDEN') return 'Votre rôle ne permet pas cette action dans ce canal. Rien n’a été écrit.';
  return contentError(error);
}
function blockSummary(block: Block) {
  if (block.type === 'text') return block.text.length > 180 ? `${block.text.slice(0, 180)}…` : block.text;
  if (block.type === 'media') return `Image n° ${block.assetId} · « ${block.alt} »`;
  return `Produit n° ${block.productId} (nom, prix et stock lus au catalogue au rendu)`;
}

export function ConversationRoute({ id }: { id?: string }) {
  const { activeChannel } = useChannel();
  const { hasPermissions } = usePermissions();
  return <Page pageId={id ? 'page-conversation-detail' : 'page-conversation-pages'}>
    <PageTitle>{id ? 'Modifier par conversation' : 'Modifier une page par conversation'}</PageTitle>
    <div className="sfp site conv">
      <p className="sfp-context">Boutique et contenu · Canal {activeChannel?.code ?? 'en cours de chargement'} · Propositions à approuver</p>
      {!hasPermissions(['ReadContent']) ? <p role="alert" className="sfp-error">Votre rôle ne permet pas de consulter les pages de ce canal.</p>
        : activeChannel && (id ? <Conversation key={`${activeChannel.id}:${id}`} id={id} channelId={activeChannel.id} canAsk={hasPermissions(['EditContent'])} canApply={applyRights.every(right => hasPermissions([right]))} />
          : <Pages key={activeChannel.id} channelId={activeChannel.id} />)}
    </div>
  </Page>;
}

function AssistantNotice({ assistant }: { assistant: Assistant }) {
  if (assistant.state !== 'available') return <div role="status" className="sfp-warning conv-assistant"><p><strong>Demandes indisponibles.</strong> {assistant.message}</p></div>;
  return <div className="conv-assistant" role="note">
    <span className={`conv-badge ${assistant.simulated ? 'conv-badge-simulated' : ''}`}>{assistant.simulated ? 'Simulation déterministe' : assistant.provider?.label}</span>
    <p className="sfp-note">{assistant.simulated ? 'Des règles locales interprètent quelques formulations. Aucun modèle n’est appelé : les propositions ne viennent d’aucun fournisseur.' : assistant.message}</p>
  </div>;
}

function Pages({ channelId }: { channelId: string }) {
  const query = useQuery({ queryKey: ['conv-pages', channelId], retry: false,
    queryFn: () => api.query<{ contentPages: { items: PageSummary[]; totalItems: number } }>(`query{contentPages(take:50){items{${pageFields}} totalItems}}`) });
  return <>
    <div className="sfp-heading"><div><h2>Choisir une page</h2><p>Décrivez la modification en quelques mots : vous relisez la proposition et ses différences, puis vous l’approuvez. Rien n’est modifié sans votre approbation.</p></div></div>
    {query.isPending ? <p role="status">Chargement des pages…</p>
      : query.isError ? <div role="alert" className="sfp-error"><p>{contentError(query.error)}</p><Button variant="outline" onClick={() => void query.refetch()}>Réessayer</Button></div>
        : !query.data.contentPages.totalItems ? <div className="sfp-empty"><h2>Aucune page pour ce canal</h2><p>Créez d’abord une page dans <a href="/dashboard/content">Pages</a>.</p></div>
          : <div className="sfp-panel"><ul className="sfp-list">{query.data.contentPages.items.map(page => <li key={page.id}>
            <a href={`/dashboard/conversation/${page.id}`}><strong>{page.title}</strong><span className="sfp-note">/{page.slug} · {page.languageCode.toUpperCase()}</span></a>
            <span className="sfp-note">v{page.headVersion} la plus récente</span>
          </li>)}</ul></div>}
  </>;
}

function Conversation({ id, channelId, canAsk, canApply }: { id: string; channelId: string; canAsk: boolean; canApply: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [success, setSuccess] = useState('');
  const [confirming, setConfirming] = useState<string | null>(null);
  const [grant, setGrant] = useState<Grant | null>(null);
  const query = useQuery({ queryKey: ['conv', channelId, id], retry: false, refetchOnWindowFocus: false,
    queryFn: () => api.query<{ contentPage: Detail; pageEditAssistant: Assistant; pageEditProposals: Proposal[] }>(
      `query($id:ID!){contentPage(id:$id){${pageFields} versions{version parentVersion state contentDigest createdAt authorId document}} pageEditAssistant{state simulated message provider{id label kind billing} examples} pageEditProposals(pageId:$id){${proposalFields}}}`, { id }) });
  useEffect(() => { if (query.data) heading.current?.focus(); }, [query.data?.contentPage.id]);
  async function run(work: () => Promise<unknown>) {
    setBusy(true); setMessage(''); setSuccess('');
    try { await work(); } catch (error) { setMessage(editError(error)); } finally { setBusy(false); setConfirming(null); await query.refetch(); }
  }
  if (query.isPending) return <p role="status">Chargement de la page…</p>;
  if (query.isError || !query.data) return <div role="alert" className="sfp-error"><p>{contentError(query.error)}</p><a href="/dashboard/conversation">Retour aux pages</a></div>;
  const { contentPage: page, pageEditAssistant: assistant, pageEditProposals: proposals } = query.data;
  const head = page.versions.find(version => version.version === page.headVersion);
  const latest = proposals[0];
  const ask = () => run(async () => {
    const proposal = (await api.query<{ requestPageEdit: Proposal }>(`mutation($input:RequestPageEditInput!){requestPageEdit(input:$input){id sequence}}`,
      { input: { pageId: page.id, expectedRevision: page.revision, instruction } })).requestPageEdit;
    setInstruction(''); setGrant(null); setSuccess(`Proposition n° ${proposal.sequence} prête. Relisez les différences avant de l’approuver.`);
  });
  const approve = (proposal: Proposal) => run(async () => {
    const result = (await api.query<{ approvePageEdit: Proposal }>(`mutation($input:ApprovePageEditInput!){approvePageEdit(input:$input){state appliedVersion}}`,
      { input: { proposalId: proposal.id, proposalDigest: proposal.digest } })).approvePageEdit;
    setSuccess(result.state === 'applied' ? `Version v${result.appliedVersion} créée en brouillon à partir de la proposition n° ${proposal.sequence}. Elle n’est ni validée ni publiée.`
      : 'Approbation enregistrée ; l’application est encore en cours. Rechargez dans un instant.');
  });
  const decline = (proposal: Proposal) => run(async () => {
    await api.query(`mutation($id:ID!){declinePageEdit(proposalId:$id){id}}`, { id: proposal.id });
    setSuccess(`Proposition n° ${proposal.sequence} écartée. La page n’a pas changé.`);
  });
  const preview = (version: number) => run(async () => {
    const issued = (await api.query<{ issueStorefrontPreview: { url: string; expiresAt: string } }>('mutation($id:ID!,$v:Int!,$r:Int!){issueStorefrontPreview(pageId:$id,version:$v,expectedRevision:$r){url expiresAt}}',
      { id: page.id, v: version, r: page.revision })).issueStorefrontPreview;
    setGrant({ ...issued, version });
  });
  return <>
    <a className="sfp-back" href="/dashboard/conversation">← Toutes les pages</a>
    <div className="sfp-heading">
      <div><h2 ref={heading} tabIndex={-1}>{page.title}</h2><p>/{page.slug} · {page.languageCode.toUpperCase()} · v{page.headVersion} la plus récente · révision {page.revision}</p></div>
      <a className="sfp-link" href={`/dashboard/content/${page.id}`}>Ouvrir le dossier de page</a>
    </div>
    <div className="conv-columns">
      <section className="sfp-panel conv-current" aria-labelledby="conv-current">
        <h3 id="conv-current">Version actuelle · v{page.headVersion}</h3>
        <p className="sfp-note">Les numéros de bloc servent à formuler la demande (« Supprime le bloc 3 »).</p>
        <p className="conv-title"><span className="sfp-note">Titre</span> {head?.document.title}</p>
        <ol className="conv-blocks">{head?.document.blocks.map(block => <li key={block.id}><span className="conv-block-type">{typeLabels[block.type]}</span><span>{blockSummary(block)}</span></li>)}</ol>
        {head && <p className="sfp-ref">Contenu {short(head.contentDigest)}</p>}
      </section>
      <div className="conv-thread">
        <section className="sfp-panel conv-ask" aria-labelledby="conv-ask">
          <h3 id="conv-ask">Votre demande</h3>
          <AssistantNotice assistant={assistant} />
          {!canAsk ? <p className="sfp-note">Votre rôle permet de consulter les propositions, pas d’en demander.</p>
            : assistant.state === 'available' && <>
              <label>Modification souhaitée
                <textarea value={instruction} maxLength={2000} rows={4} onChange={event => setInstruction(event.target.value)} disabled={busy} placeholder="Par exemple : Titre : « Notre table d’hiver »" />
              </label>
              {!!assistant.examples.length && <details className="conv-examples"><summary>Formulations comprises par la simulation</summary><ul>{assistant.examples.map(example => <li key={example}><button type="button" onClick={() => setInstruction(value => value ? `${value}\n${example}` : example)}>{example}</button></li>)}</ul></details>}
              <div className="site-actions"><Button disabled={busy || !instruction.trim()} onClick={() => void ask()}>{busy ? 'Préparation…' : 'Préparer une proposition'}</Button>
                <span className="sfp-note">Une proposition ne modifie pas la page.</span></div>
            </>}
          {message && <div role="alert" className="sfp-error"><p>{message}</p></div>}
          {success && <p role="status" className="site-success">{success}</p>}
        </section>
        {!proposals.length ? <div className="sfp-empty"><p>Aucune proposition pour cette page.</p></div>
          : proposals.map(proposal => <ProposalCard key={proposal.id} proposal={proposal} open={proposal.id === latest?.id || proposal.state === 'approved'} canApply={canApply} busy={busy}
            confirming={confirming === proposal.id} onConfirm={() => setConfirming(proposal.id)} onCancel={() => setConfirming(null)}
            onApprove={() => void approve(proposal)} onDecline={() => void decline(proposal)} onPreview={version => void preview(version)} />)}
        {grant && <section className="sfp-panel sfp-frame" aria-labelledby="conv-render">
          <h3 id="conv-render">Rendu privé de v{grant.version}</h3>
          <p role="status" className="sfp-note">Valable jusqu’à {time(grant.expiresAt)}, dans ce navigateur seulement. <a href={grant.url} target="_blank" rel="noreferrer">Ouvrir dans un nouvel onglet</a></p>
          <div className="sfp-viewport"><iframe src={grant.url} title={`Rendu boutique de ${page.title}, version ${grant.version}`} sandbox="allow-same-origin" referrerPolicy="no-referrer" /></div>
        </section>}
      </div>
    </div>
  </>;
}

function Segments({ segments }: { segments: Segment[] }) {
  return <>{segments.map((segment, index) => segment.op === 'added' ? <ins key={index}>{segment.text}</ins> : segment.op === 'removed' ? <del key={index}>{segment.text}</del> : <span key={index}>{segment.text}</span>)}</>;
}

function DiffView({ diff }: { diff: Diff }) {
  const changed = diff.blocks.filter(block => block.change !== 'unchanged');
  const s = diff.summary;
  const parts = [s.titleChanged && 'titre modifié', s.modified && `${s.modified} bloc(s) modifié(s)`, s.added && `${s.added} ajouté(s)`, s.removed && `${s.removed} retiré(s)`, s.moved && `${s.moved} déplacé(s)`].filter(Boolean);
  return <div className="conv-diff">
    <p className="conv-diff-summary">{parts.join(' · ')}{s.unchanged ? ` · ${s.unchanged} inchangé(s)` : ''}</p>
    <p className="sfp-note conv-legend"><del>texte retiré</del> <ins>texte ajouté</ins></p>
    <ul>
      {diff.title && <li><span className="conv-change conv-change-modified">Modifié</span><div><strong>Titre</strong><p><Segments segments={diff.title.segments} /></p></div></li>}
      {changed.map(block => <li key={`${block.change}:${block.blockId}`}>
        <span className={`conv-change conv-change-${block.change}`}>{changeLabels[block.change]}</span>
        <div><strong>{typeLabels[block.type]} · {block.change === 'removed' ? `ancien bloc ${block.fromPosition}` : block.fromPosition !== block.toPosition ? `bloc ${block.fromPosition} → ${block.toPosition}` : `bloc ${block.toPosition}`}</strong>
          {block.segments ? <p><Segments segments={block.segments} /></p>
            : block.change === 'added' && block.after ? <p><ins>{blockSummary(block.after)}</ins></p>
              : block.change === 'removed' && block.before ? <p><del>{blockSummary(block.before)}</del></p>
                : block.after && <p className="sfp-note">{blockSummary(block.after)}</p>}</div>
      </li>)}
    </ul>
  </div>;
}

function ProposalCard({ proposal, open, canApply, busy, confirming, onConfirm, onCancel, onApprove, onDecline, onPreview }: {
  proposal: Proposal; open: boolean; canApply: boolean; busy: boolean; confirming: boolean;
  onConfirm: () => void; onCancel: () => void; onApprove: () => void; onDecline: () => void; onPreview: (version: number) => void;
}) {
  const pending = proposal.state === 'proposed';
  return <details className={`sfp-panel conv-proposal conv-state-${proposal.state}`} open={open}>
    <summary><strong>Proposition n° {proposal.sequence}</strong><span className={`conv-state conv-state-label-${proposal.state}`}>{stateLabels[proposal.state]}</span><span className="sfp-note">{time(proposal.createdAt)} · sur v{proposal.baseHeadVersion}</span></summary>
    <div className="conv-proposal-body">
      <blockquote className="conv-request">{proposal.instruction}</blockquote>
      <div className="conv-answer">
        <span className={`conv-badge ${proposal.provider.kind === 'simulated' ? 'conv-badge-simulated' : ''}`}>{proposal.provider.kind === 'simulated' ? 'Simulation déterministe' : proposal.provider.label}</span>
        <ul className="site-summary">{proposal.explanation.map(line => <li key={line}>{line}</li>)}</ul>
        {!!proposal.unrecognized.length && <div className="sfp-warning" role="note"><p>Non appliqué :</p><ul className="site-summary">{proposal.unrecognized.map(line => <li key={line}>{line}</li>)}</ul></div>}
      </div>
      <DiffView diff={proposal.diff} />
      <p className="sfp-ref">Proposition {short(proposal.digest)} · contenu {short(proposal.proposedDigest)}</p>
      {pending && !proposal.current && <p className="sfp-warning" role="status">La page a changé depuis cette proposition : son application sera refusée. Faites une nouvelle demande.</p>}
      {pending && (canApply ? <div className="conv-decide">
        {confirming ? <><p>Créer une nouvelle version brouillon de la page avec exactement ce contenu ? L’approbation ne vaut que pour la proposition {short(proposal.digest)}.</p>
          <div className="site-actions"><Button disabled={busy} onClick={onApprove}>{busy ? 'Application…' : 'Confirmer et appliquer'}</Button><Button variant="ghost" disabled={busy} onClick={onCancel}>Annuler</Button></div></>
          : <div className="site-actions"><Button disabled={busy || !proposal.current} onClick={onConfirm}>Approuver et appliquer</Button><Button variant="outline" disabled={busy} onClick={onDecline}>Écarter</Button></div>}
      </div> : <p className="sfp-note">Votre rôle ne permet pas d’approuver : il faut aussi les droits de proposition, d’approbation et d’exécution des actions.</p>)}
      {proposal.state === 'approved' && <div className="sfp-warning" role="status"><p>L’approbation est enregistrée mais l’application n’est pas terminée (interruption ou application en cours). La reprendre ne crée jamais une deuxième version.</p>
        {canApply && <Button variant="outline" disabled={busy} onClick={onApprove}>Reprendre l’application</Button>}</div>}
      {proposal.state === 'refused' && <p className="sfp-error" role="status">{proposal.errorCode === 'DECLINED' ? 'Écartée. La page n’a pas changé.' : `Application refusée (${proposal.errorCode}). Rien n’a été écrit.`}</p>}
      {proposal.actionId && <dl className="sfp-facts conv-trace">
        <div><dt>Action S12</dt><dd className="sfp-ref"><a href="/dashboard/operations">{proposal.actionId}</a> · {proposal.actionState}</dd></div>
        {proposal.approvalRef && <div><dt>Approbation</dt><dd className="sfp-ref">{proposal.approvalRef}{proposal.approvedAt ? ` · ${time(proposal.approvedAt)}` : ''}</dd></div>}
        {proposal.evidenceRef && <div><dt>Preuve</dt><dd className="sfp-ref">{proposal.evidenceRef}</dd></div>}
      </dl>}
      {proposal.state === 'applied' && proposal.appliedVersion && <div className="site-actions"><span className="site-success">Version v{proposal.appliedVersion} créée (brouillon).</span>
        <Button variant="outline" disabled={busy} onClick={() => onPreview(proposal.appliedVersion!)}>Voir le rendu privé</Button></div>}
    </div>
  </details>;
}
