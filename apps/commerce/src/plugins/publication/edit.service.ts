import { Inject, Injectable } from '@nestjs/common';
import { ID, LanguageCode, RequestContext, RequestContextService, TransactionalConnection, User } from '@vendure/core';
import { createHash } from 'node:crypto';
import { ContentRevision } from '../content/content.entity';
import { ContentService } from '../content/content.service';
import { contentDigest, fail, PageDocument, validateDocument } from '../content/document';
import { editContent, readContent } from '../content/permissions';
import { Action, OperationError } from '../operations/contracts';
import { OperationsService } from '../operations/operations.service';
import { pageDiff } from './edit-diff';
import { assistantStatus, PageEditProvider, simulatedExamples } from './edit-provider';
import { PageEditProposal } from './edit.entity';
import { PUBLICATION_OPTIONS, PublicationOptions } from './publication.service';

/** Rights the merchant needs to approve and apply: the page edit itself plus the S12 action steps. */
export const applyPermissions = ['EditContent', 'ProposeOperations', 'ApproveOperations', 'ExecuteOperations'];
const approvalMinutes = 10;

const messages: Record<string, string> = {
  FORBIDDEN: 'Votre rôle ne permet pas d’approuver et d’appliquer une proposition dans ce canal.',
  TARGET_VERSION_CHANGED: 'La page a changé depuis la proposition. Rien n’a été écrit : faites une nouvelle demande sur la version actuelle.',
  EDIT_RESERVED: 'La page est réservée par un autre éditeur ou protégée par une expérience. Rien n’a été écrit.',
  EDIT_LEASE_LOST: 'La réservation d’édition prise pour l’application a expiré ou a été reprise. Rien n’a été écrit : faites une nouvelle demande.',
  APPROVAL_BINDING_CHANGED: 'La proposition approuvée ne correspond plus au contenu affiché. Rechargez la conversation.',
  APPROVAL_EXPIRED: 'L’approbation a expiré avant l’application. Rien n’a été écrit : faites une nouvelle demande.',
  CONTENT_REFERENCE_NOT_FOUND: 'Un produit ou un média de la proposition est absent de ce canal. Rien n’a été écrit.',
  CONTEXT_NOT_ALLOWED: 'Ce canal n’est pas un marché ouvert aux actions (registre des opérations).',
};
const message = (code: string) => messages[code] ?? `Application refusée (${code}). Rien n’a été écrit.`;
const sha256 = (text: string) => `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`;
const idPattern = /^[1-9][0-9]{0,9}$/;

interface LockedPage { id: number; revision: number; headVersion: number; languageCode: string; fencingToken: number; leaseHolder: string | null; leaseActive: boolean }

/**
 * Conversational page editing. A request produces a frozen, versioned proposal (never a direct change); the
 * merchant approves its exact digest; the change is applied by an S12 action on the S11 page, which checks rights,
 * edit lease and target revision, keeps the trace and never applies the same proposal twice.
 */
@Injectable()
export class EditService {
  constructor(
    private connection: TransactionalConnection,
    private content: ContentService,
    private operations: OperationsService,
    private contexts: RequestContextService,
    @Inject(PUBLICATION_OPTIONS) private options: PublicationOptions,
  ) {}

  private get provider(): PageEditProvider | null { return this.options.editProvider ?? null; }

  /** Every listed right is required (AND): `userHasPermissions` would accept any single one of them. */
  private authorize(ctx: RequestContext, permissions: string[]) {
    if (!ctx.activeUserId || !ctx.userHasAllPermissions(permissions as never)) {
      fail('FORBIDDEN', permissions.length > 1 ? messages.FORBIDDEN : 'Accès au contenu refusé pour ce canal.');
    }
  }

  assistant(ctx: RequestContext) {
    this.authorize(ctx, [readContent.Permission]);
    const status = assistantStatus(this.provider);
    return { ...status, examples: status.simulated ? simulatedExamples : [] };
  }

  async proposals(ctx: RequestContext, pageId: ID) {
    const page = await this.content.detail(ctx, pageId); // ReadContent and channel checked by S11
    const rows = await this.connection.getRepository(ctx, PageEditProposal).find({
      where: { pageId: page.id, channelId: ctx.channelId }, order: { sequence: 'DESC' }, take: 50,
    });
    return rows.map(row => this.view(row, page));
  }

  private view(row: PageEditProposal, page: { revision: number; headVersion: number }) {
    return { ...row, current: row.baseRevision === page.revision && row.baseHeadVersion === page.headVersion };
  }

  /** Request → proposal. The provider is checked before any call; nothing is written to the page. */
  async request(ctx: RequestContext, input: { pageId: ID; expectedRevision: number; instruction: string }) {
    this.authorize(ctx, [editContent.Permission]);
    const status = assistantStatus(this.provider);
    if (status.state !== 'available') fail(`PAGE_EDIT_PROVIDER_${status.state.toUpperCase()}`, status.message);
    const instruction = typeof input.instruction === 'string' ? input.instruction.normalize('NFC').trim() : '';
    if (!instruction || instruction.length > 2000) fail('INVALID_PAGE_EDIT_REQUEST', 'Décrivez la modification en 2 000 caractères au plus.');
    const page = await this.content.detail(ctx, input.pageId);
    if (page.revision !== input.expectedRevision) fail('TARGET_VERSION_CHANGED', 'La page a changé depuis son chargement. Rechargez-la avant de demander une modification.');
    const head = page.versions.find(version => version.version === page.headVersion);
    if (!head) fail('CONTENT_NOT_FOUND', 'Version introuvable.');
    const base = validateDocument(head.document);
    const provider = this.provider!;
    const result = await provider.propose({ instruction, languageCode: page.languageCode, document: structuredClone(base) });
    let document: PageDocument;
    try { document = validateDocument(result.document); }
    catch (error) { fail('PAGE_EDIT_INVALID_PROPOSAL', `La proposition ne respecte pas les règles de contenu (${(error as Error).message}). Rien n’a été enregistré.`); }
    const explanation = result.explanation.map(String).slice(0, 50), unrecognized = result.unrecognized.map(String).slice(0, 50);
    const proposedDigest = contentDigest(document);
    if (proposedDigest === contentDigest(base)) {
      fail('PAGE_EDIT_NO_CHANGE', ['Aucune modification n’a pu être proposée.', ...unrecognized].join(' '));
    }
    const providerInfo = { id: provider.id, label: provider.label, kind: provider.kind, billing: provider.billing };
    return this.connection.withTransaction(ctx, async tx => {
      const locked = await this.lockPage(tx, page.id);
      // The page moved while the proposal was computed: it would be based on a version nobody sees any more.
      if (locked.revision !== page.revision || locked.headVersion !== page.headVersion) fail('TARGET_VERSION_CHANGED', 'La page a changé pendant la préparation de la proposition. Rien n’a été enregistré.');
      const repository = this.connection.getRepository(tx, PageEditProposal);
      const [{ max }] = await repository.query('SELECT coalesce(max(sequence), 0)::int AS max FROM page_edit_proposal WHERE "pageId" = $1', [page.id]);
      const frozen = {
        schema: 'page-edit-proposal-1', channelId: String(tx.channelId), pageId: String(page.id), sequence: max + 1,
        languageCode: page.languageCode, instruction, baseRevision: page.revision, baseHeadVersion: page.headVersion,
        baseDigest: head.contentDigest, document, proposedDigest, provider: providerInfo,
      };
      await repository.query(`UPDATE page_edit_proposal SET state = 'superseded', "settledAt" = now(), "updatedAt" = now() WHERE "pageId" = $1 AND state = 'proposed'`, [page.id]);
      const saved = await repository.save(new PageEditProposal({
        channelId: tx.channelId, pageId: page.id, sequence: frozen.sequence, languageCode: page.languageCode, instruction,
        baseRevision: page.revision, baseHeadVersion: page.headVersion, baseDigest: head.contentDigest, document, proposedDigest,
        diff: pageDiff(base, document), explanation, unrecognized, provider: providerInfo, digest: sha256(JSON.stringify(frozen)),
        authorId: String(tx.activeUserId), state: 'proposed', leaseTaken: false,
      }));
      return this.view(saved, page);
    });
  }

  async decline(ctx: RequestContext, proposalId: ID) {
    this.authorize(ctx, [editContent.Permission]);
    return this.connection.withTransaction(ctx, async tx => {
      const row = await this.lockProposal(tx, proposalId);
      if (row.state !== 'proposed') fail('PROPOSAL_NOT_PENDING', 'Cette proposition n’attend plus de décision.');
      row.state = 'refused'; row.errorCode = 'DECLINED'; row.settledAt = new Date();
      const saved = await this.connection.getRepository(tx, PageEditProposal).save(row);
      const page = await this.lockPage(tx, row.pageId);
      return this.view(saved, page);
    });
  }

  /**
   * Approval bound to the proposal digest, then application by an S12 action. Replaying it (double click, retry
   * after a crash) resumes the same action: one proposal, one action, at most one new page version.
   */
  async approve(ctx: RequestContext, input: { proposalId: ID; proposalDigest: string }) {
    this.authorize(ctx, applyPermissions);
    const scoped = await this.scope(ctx, input.proposalId);
    const prepared = await this.connection.withTransaction(scoped, async tx => {
      const row = await this.lockProposal(tx, input.proposalId);
      if (row.digest !== input.proposalDigest) fail('APPROVAL_BINDING_CHANGED', messages.APPROVAL_BINDING_CHANGED);
      if (row.state === 'superseded') fail('PROPOSAL_SUPERSEDED', 'Une proposition plus récente remplace celle-ci. Relisez la dernière proposition.');
      if (row.state === 'refused') fail('PROPOSAL_REFUSED', row.errorCode === 'DECLINED' ? 'Cette proposition a été écartée.' : message(row.errorCode ?? ''));
      if (row.state !== 'proposed') return { row };
      const page = await this.lockPage(tx, row.pageId);
      if (page.revision !== row.baseRevision || page.headVersion !== row.baseHeadVersion) {
        // Recorded and committed: another editor changed the page, this proposal will never apply.
        return { row: await this.settle(tx, row, 'refused', { errorCode: 'TARGET_VERSION_CHANGED' }), refused: 'TARGET_VERSION_CHANGED' };
      }
      if (page.leaseActive && page.leaseHolder !== String(tx.activeUserId)) fail('EDIT_RESERVED', messages.EDIT_RESERVED);
      // The merchant's own lease is reused; otherwise one is taken for the application and released afterwards.
      const lease = page.leaseActive ? { token: page.fencingToken, taken: false }
        : { token: (await this.content.acquire(tx, page.id, page.revision)).fencingToken, taken: true };
      const action = await this.s12(() => this.operations.propose(tx, {
        target: { shopId: this.operations.options.shopId, kind: 'content-page', id: String(page.id), version: String(row.baseRevision) },
        proposalVersion: `page-edit-proposal:${row.id}:${row.sequence}`, changeRef: row.digest, capability: 'content.save',
        effectKey: `page-edit-proposal:${row.id}`,
        payload: { headVersion: row.baseHeadVersion, fencingToken: lease.token, document: row.document, validate: false },
        connectionId: null, budgetId: null, costCeiling: { minor: 0, currency: String(tx.currencyCode) as 'EUR' | 'USD', scale: 2 },
      }));
      const approved = await this.s12(() => this.operations.approve(tx, action.id, action.proposal.bindingDigest,
        new Date(Date.now() + approvalMinutes * 60_000).toISOString()));
      Object.assign(row, { state: 'approved', actionId: action.id, actionState: approved.state, approvalRef: approved.authorization?.referenceId ?? null,
        approvedBy: String(tx.activeUserId), approvedAt: new Date(), leaseToken: lease.token, leaseTaken: lease.taken });
      return { row: await this.connection.getRepository(tx, PageEditProposal).save(row) };
    });
    if (prepared.refused) fail(prepared.refused, message(prepared.refused));
    let row = prepared.row;
    if (row.state === 'applied') return this.view(row, await this.pageState(scoped, row.pageId));
    await this.options.onEditStep?.('before-execute');
    const result = await this.s12(() => this.operations.executeFromApi(scoped, row.actionId!));
    await this.options.onEditStep?.('after-execute');
    if ('id' in result) row = await this.record(scoped, row.id, result);
    const page = await this.pageState(scoped, row.pageId);
    if (row.leaseTaken && row.leaseToken !== null && (row.state === 'applied' || row.state === 'refused')) {
      // Best effort: an expired or taken-over lease has nothing left to release.
      await this.content.release(scoped, row.pageId, row.leaseToken).catch(() => undefined);
    }
    if (row.state === 'refused') fail(row.errorCode!, message(row.errorCode!));
    return this.view(row, page);
  }

  /** Writes the outcome of the S12 action onto the proposal, once. */
  private async record(ctx: RequestContext, id: ID, action: Action) {
    return this.connection.withTransaction(ctx, async tx => {
      const row = await this.lockProposal(tx, id);
      if (row.state !== 'approved') return row;
      if (action.state === 'succeeded') {
        const evidence = action.operations[0].evidenceRefs[0] ?? null;
        const version = evidence?.match(/^content-version:\d+:(\d+)$/)?.[1];
        return this.settle(tx, row, 'applied', { actionState: action.state, evidenceRef: evidence, appliedVersion: version ? Number(version) : null });
      }
      if (action.state === 'awaiting_approval' && action.error) {
        return this.settle(tx, row, 'refused', { actionState: action.state, errorCode: action.error.code });
      }
      row.actionState = action.state;
      return this.connection.getRepository(tx, PageEditProposal).save(row);
    });
  }

  private settle(tx: RequestContext, row: PageEditProposal, state: 'applied' | 'refused', changes: Partial<PageEditProposal>) {
    Object.assign(row, changes, { state, settledAt: new Date() });
    return this.connection.getRepository(tx, PageEditProposal).save(row);
  }

  private async s12<T>(work: () => Promise<T>): Promise<T> {
    try { return await work(); }
    catch (error) {
      if (error instanceof OperationError) fail(error.code, message(error.code));
      if (error instanceof Error && error.message === 'INPUT_TOO_LARGE') fail('PAGE_EDIT_TOO_LARGE', 'La page est trop volumineuse pour une action S12 (64 Ko de proposition au plus). Rien n’a été écrit.');
      throw error;
    }
  }

  /** S12 and the S11 adapter compare the request language with the page's: the action runs in the page language. */
  private async scope(ctx: RequestContext, proposalId: ID) {
    if (!idPattern.test(String(proposalId))) fail('PROPOSAL_NOT_FOUND', 'Proposition introuvable dans ce canal.');
    const row = await this.connection.getRepository(ctx, PageEditProposal).findOne({ where: { id: proposalId, channelId: ctx.channelId } });
    if (!row) fail('PROPOSAL_NOT_FOUND', 'Proposition introuvable dans ce canal.');
    if (row.languageCode === ctx.languageCode) return ctx;
    const user = await this.connection.getRepository(ctx, User).findOne({ where: { id: ctx.activeUserId! }, relations: { roles: { channels: true } } });
    if (!user) fail('FORBIDDEN', messages.FORBIDDEN);
    return this.contexts.create({ apiType: 'admin', req: ctx.req, user, channelOrToken: ctx.channel,
      languageCode: row.languageCode as LanguageCode, currencyCode: ctx.currencyCode });
  }

  private async lockProposal(tx: RequestContext, id: ID) {
    if (!idPattern.test(String(id))) fail('PROPOSAL_NOT_FOUND', 'Proposition introuvable dans ce canal.');
    const row = await this.connection.getRepository(tx, PageEditProposal).createQueryBuilder('p').setLock('pessimistic_write')
      .where('p.id = :id AND p.channelId = :channelId', { id, channelId: tx.channelId }).getOne();
    if (!row) fail('PROPOSAL_NOT_FOUND', 'Proposition introuvable dans ce canal.');
    return row;
  }

  private async lockPage(tx: RequestContext, id: ID): Promise<LockedPage> {
    const [page] = await this.connection.getRepository(tx, ContentRevision).query(
      `SELECT id, revision, "headVersion", "languageCode", "fencingToken", "leaseHolder", coalesce("expiresAt" > now(), false) AS "leaseActive"
       FROM content_page WHERE id = $1 AND "channelId" = $2 FOR UPDATE`, [id, tx.channelId]);
    if (!page) fail('CONTENT_NOT_FOUND', 'Page introuvable dans ce canal.');
    return page;
  }

  private async pageState(ctx: RequestContext, id: ID) {
    const [page] = await this.connection.getRepository(ctx, ContentRevision).query('SELECT revision, "headVersion" FROM content_page WHERE id = $1', [id]);
    return page as { revision: number; headVersion: number };
  }
}
