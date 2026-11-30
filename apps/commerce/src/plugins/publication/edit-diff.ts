import type { ContentBlock, PageDocument } from '../content/document';

export interface Segment { op: 'same' | 'added' | 'removed'; text: string }
export type BlockChangeKind = 'added' | 'removed' | 'modified' | 'moved' | 'unchanged';
export interface BlockChange {
  blockId: string;
  type: ContentBlock['type'];
  change: BlockChangeKind;
  /** 1-based positions, as numbered for the merchant. */
  fromPosition: number | null;
  toPosition: number | null;
  /** Changed fields of a modified block (`text`, `alt`, `assetId`, `productId`, `type`). */
  fields: string[];
  before: ContentBlock | null;
  after: ContentBlock | null;
  /** Word diff of the main text (paragraph text or image alternative text). */
  segments: Segment[] | null;
}
export interface PageDiff {
  schema: 'page-edit-diff-1';
  title: { before: string; after: string; segments: Segment[] } | null;
  blocks: BlockChange[];
  summary: Record<BlockChangeKind, number> & { titleChanged: boolean };
}

const tokens = (text: string) => text.split(/(\s+)/u).filter(Boolean);
function merge(segments: Segment[]) {
  const result: Segment[] = [];
  for (const segment of segments) {
    const last = result.at(-1);
    if (last && last.op === segment.op) last.text += segment.text; else result.push({ ...segment });
  }
  return result;
}

/** Longest common subsequence of two lists, as index pairs. */
function lcs<T>(a: T[], b: T[], equal: (x: T, y: T) => boolean): [number, number][] {
  const n = a.length, m = b.length;
  const table: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    table[i][j] = equal(a[i], b[j]) ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < n && j < m;) {
    if (equal(a[i], b[j])) { pairs.push([i, j]); i++; j++; } else if (table[i + 1][j] >= table[i][j + 1]) i++; else j++;
  }
  return pairs;
}

/** Word-level diff. Beyond ~4 million comparisons the text is shown as removed then added. */
export function textDiff(before: string, after: string): Segment[] {
  if (before === after) return [{ op: 'same', text: before }];
  const a = tokens(before), b = tokens(after);
  if (a.length * b.length > 4_000_000) return [{ op: 'removed', text: before }, { op: 'added', text: after }];
  const segments: Segment[] = [];
  let i = 0, j = 0;
  for (const [x, y] of [...lcs(a, b, (p, q) => p === q), [a.length, b.length] as [number, number]]) {
    while (i < x) segments.push({ op: 'removed', text: a[i++] });
    while (j < y) segments.push({ op: 'added', text: b[j++] });
    if (x < a.length) { segments.push({ op: 'same', text: a[x] }); i = x + 1; j = y + 1; }
  }
  return merge(segments.filter(segment => segment.text));
}

const mainText = (block: ContentBlock) => block.type === 'text' ? block.text : block.type === 'media' ? block.alt : null;
function changedFields(before: ContentBlock, after: ContentBlock) {
  if (before.type !== after.type) return ['type'];
  return (Object.keys(after) as (keyof ContentBlock)[]).filter(key => key !== 'id' && before[key] !== after[key]) as string[];
}

/** Blocks are matched by identifier; a surviving block outside the longest common order counts as moved. */
export function pageDiff(before: PageDocument, after: PageDocument): PageDiff {
  const old = new Map(before.blocks.map((block, index) => [block.id, { block, index }]));
  const next = new Map(after.blocks.map((block, index) => [block.id, { block, index }]));
  const kept = after.blocks.filter(block => old.has(block.id)).map(block => block.id);
  const keptBefore = before.blocks.filter(block => next.has(block.id)).map(block => block.id);
  const inOrder = new Set(lcs(keptBefore, kept, (x, y) => x === y).map(([i]) => keptBefore[i]));
  const rows: (BlockChange & { key: number })[] = after.blocks.map((block, index) => {
    const previous = old.get(block.id);
    if (!previous) return { key: index, blockId: block.id, type: block.type, change: 'added', fromPosition: null, toPosition: index + 1,
      fields: [], before: null, after: block, segments: null };
    const fields = changedFields(previous.block, block);
    const text = mainText(block), oldText = mainText(previous.block);
    const change: BlockChangeKind = fields.length ? 'modified' : inOrder.has(block.id) ? 'unchanged' : 'moved';
    return { key: index, blockId: block.id, type: block.type, change, fromPosition: previous.index + 1, toPosition: index + 1, fields,
      before: previous.block, after: block,
      segments: fields.length && text !== null && oldText !== null && previous.block.type === block.type ? textDiff(oldText, text) : null };
  });
  // A removed block is listed right after the surviving block that preceded it.
  before.blocks.forEach((block, index) => {
    if (next.has(block.id)) return;
    let anchor = -1;
    for (let k = index - 1; k >= 0; k--) { const found = next.get(before.blocks[k].id); if (found) { anchor = found.index; break; } }
    rows.push({ key: anchor + 0.5 + index / 1000, blockId: block.id, type: block.type, change: 'removed', fromPosition: index + 1, toPosition: null,
      fields: [], before: block, after: null, segments: null });
  });
  const blocks = rows.sort((x, y) => x.key - y.key).map(({ key, ...row }) => row);
  const summary = { added: 0, removed: 0, modified: 0, moved: 0, unchanged: 0, titleChanged: before.title !== after.title };
  for (const block of blocks) summary[block.change]++;
  return { schema: 'page-edit-diff-1', blocks, summary,
    title: before.title === after.title ? null : { before: before.title, after: after.title, segments: textDiff(before.title, after.title) } };
}
