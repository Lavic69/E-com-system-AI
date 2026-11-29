// S21d — édition par conversation : demande → proposition versionnée → diff → approbation liée à l'empreinte → action S12.
// API Vendure, PostgreSQL et storefront réels ; session jetable sous .data/s21-test-*, ports libres.
// Rapport : docs/livraisons/S21/preuves/conversation.json. Le fournisseur est la SIMULATION déterministe livrée par S21d.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { access, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { seed } from '../s10/fixtures.mjs';
import { apiClient, createMember } from '../s10/runtime.mjs';
import { makeSession, merchantLogin, openPreview, previewSecret, root, sql, startApi, startPostgres, startStorefront, stopService, storefront } from './harness.mjs';

const output = path.join(root, 'docs/livraisons/S21/preuves');
await mkdir(output, { recursive: true });
const report = { startedAt: new Date().toISOString(), status: 'running', provider: 'simulation-regles-fr-1 (simulation déterministe, aucun modèle)', cases: [] };
const secrets = [];
let db, api, shop, session;
async function check(name, work) {
  const item = { name, status: 'running' }; report.cases.push(item);
  try { const evidence = await work(); if (evidence) item.evidence = evidence; item.status = 'passed'; console.log(`✓ ${name}`); }
  catch (error) { item.status = 'failed'; item.error = error.message; throw error; }
}
const codes = (...expected) => error => expected.some(code => error.codes?.includes(code)) || assert.fail(`code attendu ${expected} : ${error.codes ?? error.message}`);
const text = html => html.replace(/\s+/gu, ' ');
const sha = value => `sha256:${createHash('sha256').update(JSON.stringify(value), 'utf8').digest('hex')}`;

const pageFields = 'id revision headVersion fencingToken leaseHolder expiresAt';
const P = `id sequence pageId languageCode instruction authorId baseRevision baseHeadVersion baseDigest document proposedDigest diff
  explanation unrecognized provider{id label kind billing} digest state current actionId actionState approvalRef approvedBy appliedVersion evidenceRef errorCode`;
const createPage = (who, slug, document, lang = 'fr') => who.query(`mutation($input:CreateContentPageInput!){createContentPage(input:$input){${pageFields}}}`, { input: { slug, languageCode: lang, document } }).then(d => d.createContentPage);
const pageDetail = (who, id) => who.query(`query($id:ID!){contentPage(id:$id){${pageFields} versions{version state document contentDigest authorId}}}`, { id }).then(d => d.contentPage);
const assistant = who => who.query('query{pageEditAssistant{state simulated message provider{id label kind billing} examples}}').then(d => d.pageEditAssistant);
const ask = (who, page, instruction) => who.query(`mutation($input:RequestPageEditInput!){requestPageEdit(input:$input){${P}}}`, { input: { pageId: page.id, expectedRevision: page.revision, instruction } }).then(d => d.requestPageEdit);
const approve = (who, proposal, digest = proposal.digest) => who.query(`mutation($input:ApprovePageEditInput!){approvePageEdit(input:$input){${P}}}`, { input: { proposalId: proposal.id, proposalDigest: digest } }).then(d => d.approvePageEdit);
const decline = (who, proposal) => who.query(`mutation($id:ID!){declinePageEdit(proposalId:$id){${P}}}`, { id: proposal.id }).then(d => d.declinePageEdit);
const proposals = (who, page) => who.query(`query($id:ID!){pageEditProposals(pageId:$id){${P}}}`, { id: page.id }).then(d => d.pageEditProposals);
const count = async (query, values = []) => (await sql(session, query, values)).rows[0].n;
const versions = pageId => count('SELECT count(*)::int AS n FROM content_revision WHERE "pageId" = $1', [pageId]);
const actionsFor = proposalId => sql(session, "SELECT id, document FROM s12_action WHERE intent->>'effectKey' = $1", [`page-edit-proposal:${proposalId}`]).then(r => r.rows);
const proposalRow = id => sql(session, 'SELECT state, "actionId", "appliedVersion", "errorCode" FROM page_edit_proposal WHERE id = $1', [id]).then(r => r.rows[0]);
const eventTypes = actionId => sql(session, "SELECT document->>'type' AS type FROM s12_outbox WHERE document->'aggregate'->>'id' = $1 ORDER BY (document->>'sequence')::int", [actionId]).then(r => r.rows.map(row => row.type));
async function interrupted(action) {
  const exited = once(api, 'exit');
  await assert.rejects(action);
  const [, signal] = await exited;
  assert.equal(signal, 'SIGKILL');
  api = undefined;
}
async function restart(options = {}) { if (api) await stopService(api); api = await startApi(session, options); await relogin(); }

let admin, be, us, fixtures, carafe, merchant, editor, reader, other, elsewhere, merchantEmail;
const members = {};
// Members holding all but one of the rights needed to approve and apply (the grouped check is an AND).
const partialRights = { 'sans-propose': 'ProposeOperations', 'sans-approve': 'ApproveOperations', 'sans-execute': 'ExecuteOperations', 'sans-edit': 'EditContent' };
const partial = {};
async function relogin() {
  for (const [client, email] of [[admin], [be], [us], [merchant, members.merchant], [editor, members.editor], [reader, members.reader], [other, members.other], [elsewhere, members.merchant], ...Object.keys(partial).map(key => [partial[key], members[key]])]) {
    if (client) await client.login(email, email ? fixtures.password : undefined);
  }
}
const intro = () => ({ title: 'Notre table', blocks: [
  { id: 'intro', type: 'text', text: 'La carafe est soufflée à la main dans notre atelier.' },
  { id: 'produit', type: 'product', productId: carafe },
  { id: 'livraison', type: 'text', text: 'Livraison en Belgique sous trois jours.' }] });

try {
  await check('Démarrage : PostgreSQL, API G1 + publication (fournisseur simulé), storefront, membres aux droits distincts', async () => {
    session = await makeSession(); secrets.push(session.adminPassword, session.databasePassword, session.cookieSecret, previewSecret(session));
    db = await startPostgres(session);
    api = await startApi(session);
    fixtures = await seed(session); secrets.push(fixtures.password);
    admin = apiClient(session); await admin.login();
    be = apiClient(session, { channel: fixtures.channels.be.token }); await be.login();
    us = apiClient(session, { channel: fixtures.channels.us.token }); await us.login();
    const migrations = (await sql(session, 'SELECT name FROM migrations ORDER BY id')).rows.map(r => r.name);
    assert.deepEqual(migrations.slice(-2), ['PageEditProposals1795989252468', 'ThemeCode1795989360855']);
    const product = (await be.query('mutation($input:CreateProductInput!){createProduct(input:$input){id}}', { input: { translations: [{ languageCode: 'fr', name: 'Carafe', slug: 'carafe', description: 'Recette S21d' }] } })).createProduct;
    await be.query('mutation($input:[CreateProductVariantInput!]!){createProductVariants(input:$input){id}}', { input: [{ productId: product.id, sku: 'S21D-CARAFE', price: 1290,
      stockLevels: [{ stockLocationId: fixtures.locations[0].id, stockOnHand: 10 }], translations: [{ languageCode: 'fr', name: 'Carafe' }] }] });
    carafe = product.id;
    shop = await startStorefront(session);
    const s12 = ['ProposeOperations', 'ApproveOperations', 'ExecuteOperations', 'ReadOperations'];
    for (const [key, code, permissions] of [
      ['merchant', 's21d-marchand', ['ReadContent', 'EditContent', ...s12]],
      ['editor', 's21d-editeur', ['ReadContent', 'EditContent']],
      ['reader', 's21d-lecteur', ['ReadContent']],
      ['other', 's21d-autre-editeur', ['ReadContent', 'EditContent']],
      ...Object.entries(partialRights).map(([key, missing]) => [key, `s21d-${key}`, ['ReadContent', 'EditContent', ...s12].filter(right => right !== missing)]),
    ]) members[key] = (await createMember(admin, [fixtures.channels.be.id], code, fixtures.password, permissions)).email;
    for (const key of Object.keys(partialRights)) partial[key] = apiClient(session, { channel: fixtures.channels.be.token });
    merchant = apiClient(session, { channel: fixtures.channels.be.token });
    editor = apiClient(session, { channel: fixtures.channels.be.token });
    reader = apiClient(session, { channel: fixtures.channels.be.token });
    other = apiClient(session, { channel: fixtures.channels.be.token });
    elsewhere = apiClient(session, { channel: fixtures.channels.us.token }); // same merchant, other channel (no role there)
    merchantEmail = members.merchant;
    await relogin();
    const status = await assistant(merchant);
    assert.equal(status.state, 'available'); assert.equal(status.simulated, true);
    assert.deepEqual(status.provider, { id: 'simulation-regles-fr-1', label: 'Simulation locale (règles déterministes)', kind: 'simulated', billing: 'none' });
    assert.match(status.message, /Aucun modèle n’est appelé/);
    return { migrations: migrations.length, assistant: status };
  });

  let page, first, stale;
  await check('Demande → proposition versionnée et diff ; la page n’est pas modifiée', async () => {
    page = await createPage(merchant, 'notre-table', intro());
    const before = await sql(session, 'SELECT revision, "headVersion" FROM content_page WHERE id = $1', [page.id]);
    first = await ask(merchant, page, 'Titre : « Notre table d’hiver »\nRemplace « à la main » par « à la bouche »\nAjoute à la fin : « Livraison offerte dès 50 €. »');
    assert.equal(first.state, 'proposed'); assert.equal(first.sequence, 1); assert.equal(first.current, true);
    assert.equal(first.provider.kind, 'simulated');
    assert.equal(first.baseHeadVersion, 1); assert.equal(first.baseRevision, page.revision);
    assert.equal(first.document.title, 'Notre table d’hiver');
    assert.deepEqual(first.document.blocks.map(b => b.id), ['intro', 'produit', 'livraison', 'texte-1']);
    assert.equal(first.proposedDigest, sha(first.document), 'empreinte du document proposé, dans l’ordre fixe des champs S11');
    assert.equal(first.explanation.length, 3); assert.deepEqual(first.unrecognized, []);
    // Diff: title, one modified paragraph with word segments, one added paragraph, product and second paragraph unchanged.
    assert.deepEqual(first.diff.summary, { added: 1, removed: 0, modified: 1, moved: 0, unchanged: 2, titleChanged: true });
    assert.deepEqual(first.diff.title.segments, [{ op: 'same', text: 'Notre table' }, { op: 'added', text: ' d’hiver' }]);
    const modified = first.diff.blocks.find(b => b.change === 'modified');
    assert.equal(modified.blockId, 'intro'); assert.deepEqual(modified.fields, ['text']);
    assert.ok(modified.segments.some(s => s.op === 'removed' && s.text.includes('main')) && modified.segments.some(s => s.op === 'added' && s.text.includes('bouche')));
    assert.deepEqual(first.diff.blocks.map(b => `${b.blockId}:${b.change}`), ['intro:modified', 'produit:unchanged', 'livraison:unchanged', 'texte-1:added']);
    // Nothing written to the page: same revision, one version, no lease, no S12 action.
    const after = await sql(session, 'SELECT revision, "headVersion", "leaseHolder" FROM content_page WHERE id = $1', [page.id]);
    assert.deepEqual(after.rows[0], { ...before.rows[0], leaseHolder: null });
    assert.equal(await versions(page.id), 1);
    assert.equal(await count('SELECT count(*)::int AS n FROM s12_action'), 0);
    // The same request on the same version gives the same proposal (deterministic simulation); it supersedes the first.
    const again = await ask(merchant, page, 'Titre : « Notre table d’hiver »\nRemplace « à la main » par « à la bouche »\nAjoute à la fin : « Livraison offerte dès 50 €. »');
    assert.equal(again.proposedDigest, first.proposedDigest); assert.equal(again.sequence, 2); assert.notEqual(again.digest, first.digest);
    assert.equal((await proposalRow(first.id)).state, 'superseded');
    stale = first; first = again;
    return { proposal: first.id, sequence: first.sequence, digest: first.digest, proposedDigest: first.proposedDigest, diff: first.diff.summary, explanation: first.explanation, supersededDigest: stale.digest };
  });

  await check('Approbation liée au contenu exact : empreinte fausse, proposition remplacée, proposition figée en base', async () => {
    await assert.rejects(() => approve(merchant, first, `sha256:${'0'.repeat(64)}`), codes('APPROVAL_BINDING_CHANGED'));
    await assert.rejects(() => approve(merchant, stale), codes('PROPOSAL_SUPERSEDED'));
    assert.equal(await count('SELECT count(*)::int AS n FROM s12_action'), 0);
    await assert.rejects(() => sql(session, `UPDATE page_edit_proposal SET document = jsonb_set(document, '{title}', '"Titre falsifié"') WHERE id = $1`, [first.id]), /frozen once proposed/);
    await assert.rejects(() => sql(session, 'DELETE FROM page_edit_proposal WHERE id = $1', [stale.id]), /are kept/);
    await assert.rejects(() => sql(session, "UPDATE page_edit_proposal SET state = 'proposed' WHERE id = $1", [stale.id]), /cannot change state/);
    assert.equal(await versions(page.id), 1);
    return { refused: ['APPROVAL_BINDING_CHANGED', 'PROPOSAL_SUPERSEDED'], trigger: 'document, suppression et état réglé refusés en SQL' };
  });

  let applied;
  await check('Approbation → action S12 → nouvelle version, visible dans le rendu privé, avec sa trace', async () => {
    applied = await approve(merchant, first);
    assert.equal(applied.state, 'applied'); assert.equal(applied.appliedVersion, 2); assert.equal(applied.evidenceRef, `content-version:${page.id}:2`);
    const detail = await pageDetail(merchant, page.id);
    assert.equal(detail.headVersion, 2); assert.equal(detail.revision, page.revision + 1);
    const version = detail.versions.find(v => v.version === 2);
    assert.equal(version.state, 'draft', 'une proposition appliquée crée un brouillon, jamais une version validée ni publiée');
    assert.equal(version.contentDigest, first.proposedDigest, 'la version écrite est exactement le contenu approuvé');
    assert.equal(detail.leaseHolder, null, 'la réservation prise pour l’application est rendue');
    const leaseEvents = (await sql(session, 'SELECT kind FROM content_lease_event WHERE "pageId" = $1 ORDER BY id', [page.id])).rows.map(r => r.kind);
    assert.deepEqual(leaseEvents, ['acquired', 'released']);
    // S12 trace: one action, its approval bound to the proposal digest, its events.
    const [action] = await actionsFor(first.id);
    assert.equal(action.id, applied.actionId);
    assert.equal(action.document.state, 'succeeded');
    assert.equal(action.document.target.kind, 'content-page'); assert.equal(action.document.target.version, String(page.revision));
    assert.equal(action.document.proposal.changeRef, first.digest);
    assert.equal(action.document.authorization.referenceId, applied.approvalRef);
    assert.deepEqual(action.document.operations[0].evidenceRefs, [applied.evidenceRef]);
    assert.deepEqual(await eventTypes(action.id), ['operations.proposed', 'operations.approved', 'operations.succeeded']);
    const dossier = (await merchant.query('query($id:String){operationDossiers(id:$id)}', { id: action.id })).operationDossiers[0];
    assert.equal(dossier.approvals.length, 1); assert.equal(dossier.approvals[0].bindingDigest, action.document.proposal.bindingDigest);
    // Private rendering of version 2 through the storefront, in the merchant's administration session.
    const jar = await merchantLogin(session, merchantEmail, fixtures.password);
    const grant = (await merchant.query('mutation($id:ID!,$v:Int!,$r:Int!){issueStorefrontPreview(pageId:$id,version:$v,expectedRevision:$r){grantId url}}', { id: page.id, v: 2, r: detail.revision })).issueStorefrontPreview;
    const opened = await openPreview(session, grant.url, jar);
    const body = text(opened.page.body);
    assert.equal(opened.page.status, 200);
    for (const expected of ['Notre table d’hiver', 'soufflée à la bouche', 'Livraison offerte dès 50 €.']) assert.ok(body.includes(expected), expected);
    assert.ok(!body.includes('à la main')); assert.ok(body.includes('La carafe est soufflée à la bouche dans notre atelier.'), 'espaces conservés autour du texte remplacé');
    // Still private: no published site, the public address answers 404.
    assert.equal((await storefront(session, '/belgique/fr/notre-table')).status, 404);
    return { proposal: applied.id, action: action.id, approval: applied.approvalRef, evidence: applied.evidenceRef, events: await eventTypes(action.id), preview: opened.steps.map(s => s.status), leaseEvents };
  });

  await check('Approbation rejouée et approbations simultanées : une seule action, une seule version', async () => {
    const replay = await approve(merchant, first);
    assert.equal(replay.state, 'applied'); assert.equal(replay.appliedVersion, 2); assert.equal(replay.actionId, applied.actionId);
    assert.equal(await versions(page.id), 2); assert.equal((await actionsFor(first.id)).length, 1);
    // Two approvals of a new proposal at the same time.
    const fresh = await pageDetail(merchant, page.id);
    const next = await ask(merchant, fresh, 'Supprime le bloc 3');
    assert.deepEqual(next.diff.summary, { added: 0, removed: 1, modified: 0, moved: 0, unchanged: 3, titleChanged: false });
    const results = await Promise.allSettled([approve(merchant, next), approve(merchant, next), approve(merchant, next)]);
    assert.ok(results.every(r => r.status === 'fulfilled'), JSON.stringify(results.map(r => r.reason?.message)));
    assert.equal(await versions(page.id), 3, 'trois approbations, une seule version créée');
    assert.equal((await actionsFor(next.id)).length, 1);
    const row = await proposalRow(next.id);
    assert.equal(row.state, 'applied'); assert.equal(row.appliedVersion, 3);
    return { states: results.map(r => r.value.state), versions: 3, actions: 1 };
  });

  await check('Page modifiée par un autre éditeur après la proposition : application refusée, rien n’est écrasé', async () => {
    let current = await pageDetail(merchant, page.id);
    const proposal = await ask(merchant, current, 'Remplace « Notre table » par « Votre table »');
    // Another editor saves a version in between.
    let p = (await other.query(`mutation($id:ID!,$r:Int!){acquireContentLease(pageId:$id,expectedRevision:$r){${pageFields}}}`, { id: page.id, r: current.revision })).acquireContentLease;
    // While that editor holds the page, approval is refused and nothing is taken or written.
    await assert.rejects(() => approve(merchant, proposal), codes('EDIT_RESERVED'));
    assert.equal((await proposalRow(proposal.id)).state, 'proposed');
    const theirs = { title: 'Table de l’autre éditeur', blocks: [{ id: 'autre', type: 'text', text: 'Version écrite par un autre éditeur.' }] };
    p = (await other.query(`mutation($input:SaveContentVersionInput!){saveContentVersion(input:$input){${pageFields}}}`, { input: { pageId: page.id, expectedRevision: p.revision, fencingToken: p.fencingToken, document: theirs, validate: false } })).saveContentVersion;
    await other.query(`mutation($id:ID!,$t:Int!){releaseContentLease(pageId:$id,fencingToken:$t){id}}`, { id: page.id, t: p.fencingToken });
    const before = await versions(page.id);
    await assert.rejects(() => approve(merchant, proposal), codes('TARGET_VERSION_CHANGED'));
    const row = await proposalRow(proposal.id);
    assert.equal(row.state, 'refused'); assert.equal(row.errorCode, 'TARGET_VERSION_CHANGED'); assert.equal(row.actionId, null);
    current = await pageDetail(merchant, page.id);
    assert.equal(await versions(page.id), before);
    assert.equal(current.versions.find(v => v.version === current.headVersion).document.title, theirs.title, 'la version de l’autre éditeur reste la dernière');
    assert.equal((await proposals(merchant, page)).find(item => item.id === proposal.id).current, false);
    // Replaying the refused approval stays refused.
    await assert.rejects(() => approve(merchant, proposal), codes('PROPOSAL_REFUSED'));
    return { refused: 'TARGET_VERSION_CHANGED', reserved: 'EDIT_RESERVED', head: current.headVersion };
  });

  await check('Droits : refus serveur sans permission, hors canal et anonyme ; rien n’est écrit', async () => {
    const current = await pageDetail(merchant, page.id);
    await assert.rejects(() => ask(reader, current, 'Supprime le bloc 1'), codes('FORBIDDEN'));
    const proposal = await ask(editor, current, 'Ajoute au début : « Bienvenue. »'); // an editor may ask
    assert.equal(proposal.state, 'proposed');
    const snapshot = async () => ({
      versions: await versions(page.id),
      actions: await count('SELECT count(*)::int AS n FROM s12_action'),
      approvals: await count('SELECT count(*)::int AS n FROM s12_approval'),
      outbox: await count('SELECT count(*)::int AS n FROM s12_outbox'),
      leases: await count('SELECT count(*)::int AS n FROM content_lease_event'),
      page: (await sql(session, 'SELECT revision, "headVersion", "leaseHolder", "fencingToken" FROM content_page WHERE id = $1', [page.id])).rows[0],
      proposal: await proposalRow(proposal.id),
    });
    const before = await snapshot();
    await assert.rejects(() => approve(editor, proposal), codes('FORBIDDEN'), 'sans ProposeOperations, ApproveOperations et ExecuteOperations');
    // One right missing out of four: refused before any write (no action, approval, lease, version, proposal change).
    for (const [key, missing] of Object.entries(partialRights)) {
      await assert.rejects(() => approve(partial[key], proposal), codes('FORBIDDEN'), `sans ${missing}`);
      assert.deepEqual(await snapshot(), before, `aucune écriture sans ${missing}`);
    }
    await assert.rejects(() => approve(reader, proposal), codes('FORBIDDEN'));
    await assert.rejects(() => approve(apiClient(session, { channel: fixtures.channels.be.token }), proposal), codes('FORBIDDEN'));
    await assert.rejects(() => approve(elsewhere, proposal), codes('FORBIDDEN', 'PROPOSAL_NOT_FOUND'));
    await assert.rejects(() => approve(us, proposal), codes('PROPOSAL_NOT_FOUND'), 'proposition d’un autre canal');
    assert.deepEqual(await snapshot(), before);
    assert.equal(before.proposal.state, 'proposed');
    const declined = await decline(editor, proposal);
    assert.equal(declined.state, 'refused'); assert.equal(declined.errorCode, 'DECLINED');
    await assert.rejects(() => approve(merchant, proposal), codes('PROPOSAL_REFUSED'));
    return { refused: ['lecteur : demande', 'éditeur sans droits S12', ...Object.values(partialRights).map(right => `sans ${right} seul`), 'lecteur', 'anonyme', 'autre canal'], declined: true };
  });

  await check('Demande non comprise : rien n’est enregistré ; demande partielle : la partie ignorée est affichée', async () => {
    const current = await pageDetail(merchant, page.id);
    const rows = await count('SELECT count(*)::int AS n FROM page_edit_proposal');
    await assert.rejects(() => ask(merchant, current, 'Rends la page plus chaleureuse'), codes('PAGE_EDIT_NO_CHANGE'));
    await assert.rejects(() => ask(merchant, current, 'Remplace « introuvable » par « x »'), codes('PAGE_EDIT_NO_CHANGE'));
    assert.equal(await count('SELECT count(*)::int AS n FROM page_edit_proposal'), rows);
    const partial = await ask(merchant, current, 'Ajoute à la fin : « Ouvert le dimanche. »; rends le ton plus chaleureux');
    assert.equal(partial.explanation.length, 1); assert.equal(partial.unrecognized.length, 1);
    assert.match(partial.unrecognized[0], /non reconnue par la simulation/);
    await decline(merchant, partial);
    return { unrecognized: partial.unrecognized };
  });

  async function crashCase(step, expectVersionAfterCrash) {
    const current = await pageDetail(merchant, page.id);
    const proposal = await ask(merchant, current, `Ajoute à la fin : « Interruption ${step}. »`);
    const before = await versions(page.id);
    await restart({ killAt: step });
    await interrupted(() => approve(merchant, proposal));
    await restart();
    const afterCrash = await versions(page.id);
    assert.equal(afterCrash, before + (expectVersionAfterCrash ? 1 : 0), `versions après l’arrêt à ${step}`);
    const [action] = await actionsFor(proposal.id);
    assert.equal((await proposalRow(proposal.id)).state, 'approved', 'approbation conservée, application à reprendre');
    const stateAfterCrash = action.document.state;
    const resumed = await approve(merchant, proposal);
    assert.equal(resumed.state, 'applied');
    assert.equal(await versions(page.id), before + 1, 'une seule version après reprise');
    assert.equal((await actionsFor(proposal.id)).length, 1);
    assert.equal(resumed.appliedVersion, (await pageDetail(merchant, page.id)).headVersion);
    const events = await eventTypes(action.id);
    assert.equal(events.filter(type => type === 'operations.succeeded').length, 1);
    return { step, actionStateAfterCrash: stateAfterCrash, versionsBefore: before, versionsAfterCrash: afterCrash, versionsAfterResume: before + 1, events };
  }
  await check('Interruption après l’approbation, avant l’exécution S12 : reprise, une seule version', () => crashCase('edit-before-execute', false));
  await check('Interruption dans la transaction S12, version S11 écrite non validée : annulée, reprise, une seule version', () => crashCase('edit-apply', false));
  await check('Interruption après l’exécution S12 : version présente une fois, la reprise ne la recrée pas', () => crashCase('edit-after-execute', true));

  await check('Approuvée puis page modifiée avant l’exécution (bail expiré, autre éditeur) : action bloquée, rien n’est écrasé', async () => {
    const current = await pageDetail(merchant, page.id);
    const proposal = await ask(merchant, current, 'Titre : « Ne doit jamais apparaître »');
    await restart({ killAt: 'edit-before-execute' });
    await interrupted(() => approve(merchant, proposal));
    await restart();
    await sql(session, "UPDATE content_page SET \"expiresAt\" = now() - interval '1 second' WHERE id = $1", [page.id]);
    let p = await pageDetail(other, page.id);
    p = (await other.query(`mutation($id:ID!,$r:Int!){acquireContentLease(pageId:$id,expectedRevision:$r){${pageFields}}}`, { id: page.id, r: p.revision })).acquireContentLease;
    p = (await other.query(`mutation($input:SaveContentVersionInput!){saveContentVersion(input:$input){${pageFields}}}`, { input: { pageId: page.id, expectedRevision: p.revision, fencingToken: p.fencingToken, document: { title: 'Écrit pendant l’attente', blocks: [{ id: 'a', type: 'text', text: 'Autre éditeur.' }] }, validate: false } })).saveContentVersion;
    await other.query(`mutation($id:ID!,$t:Int!){releaseContentLease(pageId:$id,fencingToken:$t){id}}`, { id: page.id, t: p.fencingToken });
    const before = await versions(page.id);
    await assert.rejects(() => approve(merchant, proposal), codes('TARGET_VERSION_CHANGED', 'EDIT_LEASE_LOST'));
    const row = await proposalRow(proposal.id);
    assert.equal(row.state, 'refused');
    const [action] = await actionsFor(proposal.id);
    assert.equal(action.document.state, 'awaiting_approval'); assert.equal(action.document.error.code, row.errorCode);
    assert.ok((await eventTypes(action.id)).includes('operations.blocked'));
    assert.equal(await versions(page.id), before);
    const head = await pageDetail(merchant, page.id);
    assert.equal(head.versions.find(v => v.version === head.headVersion).document.title, 'Écrit pendant l’attente');
    return { refused: row.errorCode, action: action.document.state, events: await eventTypes(action.id) };
  });

  await check('Fournisseur payant : détecté et refusé avant tout appel', async () => {
    const log = path.join(session.dataDir, 'provider-calls.log');
    await rm(log, { force: true });
    await restart({ env: { S21_EDIT_PROVIDER: 'paid', S21_PROVIDER_CALL_LOG: log } });
    const status = await assistant(merchant);
    assert.equal(status.state, 'paid'); assert.equal(status.provider.billing, 'paid'); assert.match(status.message, /payant/);
    const rows = await count('SELECT count(*)::int AS n FROM page_edit_proposal');
    { const current = await pageDetail(merchant, page.id); await assert.rejects(() => ask(merchant, current, 'Supprime le bloc 1'), codes('PAGE_EDIT_PROVIDER_PAID')); }
    await assert.rejects(() => access(log), 'le fournisseur payant n’a jamais été appelé');
    assert.equal(await count('SELECT count(*)::int AS n FROM page_edit_proposal'), rows);
    return { state: status.state, message: status.message, providerCalls: 0 };
  });

  await check('Fournisseur absent : message clair avant tout appel ; consultation de l’historique toujours possible', async () => {
    await restart({ env: { S21_EDIT_PROVIDER: 'none' } });
    const status = await assistant(merchant);
    assert.equal(status.state, 'missing'); assert.equal(status.provider, null); assert.match(status.message, /Aucun fournisseur de modèle/);
    const rows = await count('SELECT count(*)::int AS n FROM page_edit_proposal');
    { const current = await pageDetail(merchant, page.id); await assert.rejects(() => ask(merchant, current, 'Supprime le bloc 1'), codes('PAGE_EDIT_PROVIDER_MISSING')); }
    assert.equal(await count('SELECT count(*)::int AS n FROM page_edit_proposal'), rows);
    assert.ok((await proposals(merchant, page)).length >= 8);
    return { state: status.state, message: status.message };
  });
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.error = error.stack ?? String(error);
  console.error(error);
} finally {
  report.finishedAt = new Date().toISOString();
  for (const service of [shop, api]) if (service) await stopService(service).catch(() => undefined);
  if (db) await db.stop().catch(() => undefined);
  // Disposable session only: .data/s21-test-*/.data/<id>/session.json.
  const base = session?.file && path.resolve(path.dirname(session.file), '../..');
  if (base && path.basename(base).startsWith('s21-test-') && path.dirname(base) === path.join(root, '.data')) await rm(base, { recursive: true, force: true });
  report.servicesStopped = true;
  const serialized = secrets.reduce((value, secret) => value.replaceAll(secret, '[REDACTED]'), JSON.stringify(report, null, 2));
  await writeFile(path.join(output, 'conversation.json'), serialized + '\n');
  console.log(`S21d : ${report.status}, ${report.cases.filter(c => c.status === 'passed').length}/${report.cases.length}`);
}
process.exit(report.status === 'passed' ? 0 : 1);
