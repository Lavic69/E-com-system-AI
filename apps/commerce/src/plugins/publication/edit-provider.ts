import type { ContentBlock, PageDocument } from '../content/document';

/**
 * Replaceable source of page edit proposals. The service only ever sees this interface: a real model
 * provider can replace the simulated one without touching the proposal, approval or application path.
 */
export interface PageEditRequest {
  /** The merchant's words, as typed. */
  instruction: string;
  languageCode: string;
  /** Current latest version of the page: references only, no price, stock or product name. */
  document: PageDocument;
}
export interface PageEditResult {
  /** Complete proposed document. It is validated by the S11 rules before anything is stored. */
  document: PageDocument;
  /** One sentence per change understood, shown to the merchant. */
  explanation: string[];
  /** Parts of the request the provider did not apply. */
  unrecognized: string[];
}
export interface PageEditProviderInfo {
  id: string;
  label: string;
  /** `simulated`: deterministic local rules, no model. `model`: a language model behind a provider. */
  kind: 'simulated' | 'model';
  /** `paid`: every call may cost money. Refused in this lot, before any call. */
  billing: 'none' | 'paid';
}
export interface PageEditProvider extends PageEditProviderInfo {
  /** Local check only (configuration, credentials present, quota known). Must never call the model. */
  availability(): { available: true } | { available: false; reason: string };
  propose(request: PageEditRequest): Promise<PageEditResult>;
}

export type AssistantState = 'available' | 'missing' | 'paid' | 'unavailable';
export interface AssistantStatus { state: AssistantState; provider: PageEditProviderInfo | null; simulated: boolean; message: string }

const info = (provider: PageEditProvider): PageEditProviderInfo =>
  ({ id: provider.id, label: provider.label, kind: provider.kind, billing: provider.billing });

/** Decided before any call: no provider, a paid provider, or a provider that says it cannot run. */
export function assistantStatus(provider: PageEditProvider | null | undefined): AssistantStatus {
  if (!provider) return { state: 'missing', provider: null, simulated: false,
    message: 'Aucun fournisseur de modèle n’est configuré sur ce serveur. Aucune demande ne peut être traitée ; modifiez la page dans son dossier.' };
  if (provider.billing === 'paid') return { state: 'paid', provider: info(provider), simulated: false,
    message: `Le fournisseur « ${provider.label} » est payant. Aucun appel payant n’est autorisé dans cette version : rien n’a été envoyé.` };
  const availability = provider.availability();
  if (!availability.available) return { state: 'unavailable', provider: info(provider), simulated: provider.kind === 'simulated',
    message: `Le fournisseur « ${provider.label} » est indisponible : ${availability.reason}. Rien n’a été envoyé.` };
  return { state: 'available', provider: info(provider), simulated: provider.kind === 'simulated',
    message: provider.kind === 'simulated'
      ? 'Simulation déterministe : des règles locales interprètent quelques formulations. Aucun modèle n’est appelé.'
      : `Fournisseur « ${provider.label} ».` };
}

// ---------------------------------------------------------------------------------------------------------------
// SIMULATION. Deterministic rules over a few French phrasings. It is not a model and not a provider integration:
// same request and same page always give the same proposal.

const quotes: Record<string, string> = { '«': '»', '“': '”', '"': '"', '‘': '’' };
const number = '(\\d{1,3})';

/** Splits on new lines and semicolons outside quotes. */
function instructions(text: string) {
  const parts: string[] = [];
  let current = '', closing = '';
  for (const char of text) {
    if (closing) { if (char === closing) closing = ''; current += char; continue; }
    if (quotes[char]) { closing = quotes[char]; current += char; continue; }
    if (char === '\n' || char === ';') { parts.push(current); current = ''; continue; }
    current += char;
  }
  parts.push(current);
  return parts.map(part => part.trim().replace(/[.!]+$/u, '').trim()).filter(Boolean);
}

/** A quoted value (« … », “ … ”, " … ") or, when `free`, the rest of the line. */
function value(raw: string, free = true): string | null {
  const text = raw.trim();
  const close = quotes[text[0]];
  if (close) {
    const end = text.indexOf(close, 1);
    if (end < 0 || text.slice(end + 1).trim()) return null;
    const inner = text.slice(1, end).trim();
    return inner || null;
  }
  return free && text ? text : null;
}
/** `« A » par « B »`: two quoted values. */
function pair(raw: string): [string, string] | null {
  const text = raw.trim();
  const close = quotes[text[0]];
  if (!close) return null;
  const end = text.indexOf(close, 1);
  if (end < 0) return null;
  const rest = /^\s+(?:par|avec)\s+(.+)$/u.exec(text.slice(end + 1));
  // French guillemets carry inner spaces (« à la main »): they are not part of the text searched for.
  const before = text.slice(1, end).trim();
  const after = rest && value(rest[1], false);
  return before && after ? [before, after] : null;
}

const nth = (blocks: ContentBlock[], type: ContentBlock['type'] | null, n: number) => {
  const matches = blocks.map((block, index) => ({ block, index })).filter(item => !type || item.block.type === type);
  return matches[n - 1] ?? null;
};
const label = { text: 'paragraphe', media: 'image', product: 'produit' } as const;
function freshId(blocks: ContentBlock[]) {
  const used = new Set(blocks.map(block => block.id));
  let n = 1;
  while (used.has(`texte-${n}`)) n++;
  return `texte-${n}`;
}

/** A rule returns the sentence explaining its change, or `{ refused }` when the phrase matched but cannot apply. */
type Rule = { pattern: RegExp; apply: (match: RegExpExecArray, document: PageDocument) => string | { refused: string } };
const refuse = (refused: string) => ({ refused });

const rules: Rule[] = [
  { // titre : X · remplace le titre par X · change le titre en X
    pattern: /^(?:(?:remplace|change|modifie|renomme)\s+(?:le\s+)?titre(?:\s+de\s+la\s+page)?\s+(?:par|en|pour)\s*:?\s*|titre\s*:\s*|nouveau\s+titre\s*:\s*)(.+)$/iu,
    apply: (match, document) => {
      const title = value(match[1]);
      if (!title) return refuse('titre vide ou guillemets non fermés');
      if (title.length > 160) return refuse('titre de plus de 160 caractères');
      document.title = title;
      return `Titre remplacé par « ${title} ».`;
    },
  },
  { // remplace le paragraphe N par : X
    pattern: new RegExp(`^(?:remplace|réécris)\\s+le\\s+(?:paragraphe|texte)\\s+${number}\\s+par\\s*:?\\s*(.+)$`, 'iu'),
    apply: (match, document) => {
      const found = nth(document.blocks, 'text', Number(match[1]));
      const text = value(match[2]);
      if (!found) return refuse(`la page n’a pas de paragraphe ${match[1]}`);
      if (!text) return refuse('texte vide ou guillemets non fermés');
      document.blocks[found.index] = { id: found.block.id, type: 'text', text };
      return `Paragraphe ${match[1]} réécrit.`;
    },
  },
  { // remplace « A » par « B »
    pattern: /^remplace\s+(.+)$/iu,
    apply: (match, document) => {
      const values = pair(match[1]);
      if (!values) return refuse('indiquez le texte à remplacer et le nouveau texte entre guillemets');
      const [before, after] = values;
      let count = 0;
      const swap = (text: string) => { const parts = text.split(before); count += parts.length - 1; return parts.join(after); };
      const title = swap(document.title);
      const blocks = document.blocks.map(block => block.type === 'text' ? { ...block, text: swap(block.text) }
        : block.type === 'media' ? { ...block, alt: swap(block.alt) } : block);
      if (!count) return refuse(`« ${before} » n’apparaît pas dans la page`);
      document.title = title; document.blocks = blocks;
      return `« ${before} » remplacé par « ${after} » (${count} occurrence${count > 1 ? 's' : ''}).`;
    },
  },
  { // ajoute au début : X · ajoute à la fin : X · ajoute un paragraphe : X · ajoute après le bloc N : X
    pattern: new RegExp(`^ajoute\\s+(?:un\\s+(?:paragraphe|texte)\\s*)?(au\\s+début|en\\s+haut|à\\s+la\\s+fin|en\\s+bas|après\\s+le\\s+bloc\\s+${number})?\\s*:\\s*(.+)$`, 'iu'),
    apply: (match, document) => {
      const text = value(match[3]);
      if (!text) return refuse('texte vide ou guillemets non fermés');
      const where = (match[1] ?? '').toLowerCase();
      let index = document.blocks.length;
      let place = 'à la fin';
      if (/début|haut/u.test(where)) { index = 0; place = 'au début'; }
      else if (match[2]) {
        const n = Number(match[2]);
        if (n < 1 || n > document.blocks.length) return refuse(`la page n’a pas de bloc ${n}`);
        index = n; place = `après le bloc ${n}`;
      }
      if (document.blocks.length >= 100) return refuse('la page a déjà 100 blocs');
      document.blocks.splice(index, 0, { id: freshId(document.blocks), type: 'text', text });
      return `Paragraphe ajouté ${place}.`;
    },
  },
  { // supprime le bloc N · supprime le paragraphe N · supprime l'image N
    pattern: new RegExp(`^(?:supprime|retire|enlève)\\s+(?:le\\s+|l['’])?(bloc|paragraphe|image|produit)\\s+${number}$`, 'iu'),
    apply: (match, document) => {
      const kind = match[1].toLowerCase();
      const type = kind === 'paragraphe' ? 'text' : kind === 'image' ? 'media' : kind === 'produit' ? 'product' : null;
      const found = nth(document.blocks, type, Number(match[2]));
      if (!found) return refuse(`la page n’a pas de ${kind} ${match[2]}`);
      document.blocks.splice(found.index, 1);
      return `${label[found.block.type][0].toUpperCase()}${label[found.block.type].slice(1)} ${match[2]} supprimé (bloc ${found.index + 1}).`;
    },
  },
  { // texte alternatif de l'image N : X
    pattern: new RegExp(`^(?:texte\\s+alternatif|description)\\s+de\\s+l['’]image\\s+${number}\\s*:\\s*(.+)$`, 'iu'),
    apply: (match, document) => {
      const found = nth(document.blocks, 'media', Number(match[1]));
      const alt = value(match[2]);
      if (!found || found.block.type !== 'media') return refuse(`la page n’a pas d’image ${match[1]}`);
      if (!alt || alt.length > 500) return refuse('texte alternatif vide ou trop long');
      document.blocks[found.index] = { ...found.block, alt };
      return `Texte alternatif de l’image ${match[1]} remplacé.`;
    },
  },
  { // déplace le bloc N en premier | en dernier | en position M
    pattern: new RegExp(`^déplace\\s+le\\s+bloc\\s+${number}\\s+(en\\s+premier|en\\s+dernier|en\\s+position\\s+${number})$`, 'iu'),
    apply: (match, document) => {
      const from = Number(match[1]) - 1;
      const count = document.blocks.length;
      if (from < 0 || from >= count) return refuse(`la page n’a pas de bloc ${match[1]}`);
      const to = /premier/iu.test(match[2]) ? 0 : /dernier/iu.test(match[2]) ? count - 1 : Number(match[3]) - 1;
      if (to < 0 || to >= count) return refuse(`position ${match[3]} hors de la page`);
      if (to === from) return refuse(`le bloc ${match[1]} est déjà à cette place`);
      const [block] = document.blocks.splice(from, 1);
      document.blocks.splice(to, 0, block);
      return `Bloc ${from + 1} déplacé en position ${to + 1}.`;
    },
  },
];

export const simulatedExamples = [
  'Titre : « Notre table d’hiver »',
  'Remplace « carafe » par « carafe soufflée »',
  'Ajoute à la fin : « Livraison offerte dès 50 €. »',
  'Remplace le paragraphe 1 par : « … »',
  'Supprime le bloc 3',
  'Déplace le bloc 2 en premier',
  'Texte alternatif de l’image 1 : « … »',
];

/** SIMULATED provider: deterministic local rules, no network, no model, no cost. */
export class SimulatedPageEditProvider implements PageEditProvider {
  readonly id = 'simulation-regles-fr-1';
  readonly label = 'Simulation locale (règles déterministes)';
  readonly kind = 'simulated' as const;
  readonly billing = 'none' as const;
  availability() { return { available: true } as const; }
  async propose(request: PageEditRequest): Promise<PageEditResult> {
    const document: PageDocument = structuredClone(request.document);
    const explanation: string[] = [], unrecognized: string[] = [];
    for (const raw of instructions(request.instruction)) {
      const line = raw.replace(/\s+/gu, ' ');
      const rule = rules.find(candidate => candidate.pattern.test(line));
      if (!rule) { unrecognized.push(`« ${raw} » : formulation non reconnue par la simulation`); continue; }
      const done = rule.apply(rule.pattern.exec(line)!, document);
      if (typeof done === 'string') explanation.push(done); else unrecognized.push(`« ${raw} » : ${done.refused}`);
    }
    return { document, explanation, unrecognized };
  }
}
