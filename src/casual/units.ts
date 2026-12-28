import type { Mark, Node as PMNode, Schema } from 'prosemirror-model';
import type { EditorState, Transaction } from 'prosemirror-state';
import { createParaId, type Para } from './segmentLinks';

/** One top-level piece of a document: a paragraph, a whole table, or a text box. */
export interface Unit extends Para {
  pos: number;
  node: PMNode;
}

const textCache = new WeakMap<PMNode, string>();

const hasMark = (node: PMNode, name: string) => node.marks.some((m) => m.type.name === name);

/** Calls back for each visible piece of text. Text struck out by a tracked deletion is not visible. */
export function eachVisible(node: PMNode, fn: (text: string, pos: number, node: PMNode) => void): void {
  node.descendants((child, pos) => {
    if (hasMark(child, 'deletion')) return false;
    if (child.isText) fn(child.text ?? '', pos, child);
    else if (child.type.name === 'hardBreak') fn('\n', pos, child);
    else if (child.type.name === 'tab') fn('\t', pos, child);
    return true;
  });
}

/** Text as it reads once tracked changes are accepted. */
export function visibleText(node: PMNode): string {
  let text = textCache.get(node);
  if (text === undefined) {
    const parts: string[] = [];
    if (node.type.name === 'paragraph') {
      eachVisible(node, (t) => parts.push(t));
      text = parts.join('');
    } else {
      node.descendants((child) => {
        if (child.type.name !== 'paragraph') return true;
        parts.push(visibleText(child));
        return false;
      });
      text = parts.join('\n');
    }
    textCache.set(node, text);
  }
  return text;
}

function firstParaId(node: PMNode): string {
  let id = '';
  node.descendants((child) => {
    if (!id && child.type.name === 'paragraph') id = child.attrs.paraId ?? '';
    return !id;
  });
  return id;
}

const PREFIX = { table: 'T', box: 'X' } as const;

export function readUnits(doc: PMNode): Unit[] {
  const units: Unit[] = [];
  doc.forEach((node, pos) => {
    const name = node.type.name;
    if (name === 'paragraph') {
      units.push({ id: node.attrs.paraId ?? '', kind: 'text', text: visibleText(node), pos, node });
    } else if (name === 'table' || name === 'textBox') {
      const kind = name === 'table' ? 'table' : 'box';
      const id = firstParaId(node);
      if (id) units.push({ id: PREFIX[kind] + id, kind, text: visibleText(node), pos, node });
    }
  });
  return units;
}

/** Gives every paragraph a unique id. Returns null when nothing needed changing. */
export function ensureParaIds(state: EditorState): Transaction | null {
  const seen = new Set<string>();
  const tr = state.tr;
  state.doc.descendants((node, pos) => {
    if (node.type.name !== 'paragraph') return true;
    let id = node.attrs.paraId as string | undefined;
    if (!id || seen.has(id)) {
      do id = createParaId();
      while (seen.has(id));
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, paraId: id });
    }
    seen.add(id);
    return false;
  });
  return tr.docChanged ? tr.setMeta('addToHistory', false) : null;
}

/** Copy of a unit with the same structure and formatting but no text, for the other language. */
export function blankCopy(node: PMNode, schema: Schema, firstId: string): PMNode {
  let next: string | null = firstId;
  const copy = (source: PMNode): PMNode => {
    const type = schema.nodes[source.type.name];
    if (source.type.name === 'paragraph') {
      const paraId = next ?? createParaId();
      next = null;
      return type.create({ ...source.attrs, paraId, bookmarks: null, _sectionProperties: null, sectionBreakType: null });
    }
    const children: PMNode[] = [];
    source.forEach((child) => children.push(copy(child)));
    return type.create(source.attrs, children);
  };
  return copy(node);
}

/** Replaces only the words that differ, so formatting elsewhere in the paragraph survives. */
export function changedRange(before: string, after: string): { start: number; end: number; insert: string } {
  const max = Math.min(before.length, after.length);
  let start = 0;
  while (start < max && before[start] === after[start]) start++;
  let tail = 0;
  while (tail < max - start && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  // Widen to whole words: cutting inside a Tamil letter cluster would break how it is drawn.
  const boundary = (i: number) => i <= 0 || i >= before.length || /\s/.test(before[i - 1]) || /\s/.test(before[i]);
  while (start > 0 && !(boundary(start) && (start >= after.length || /\s/.test(after[start - 1]) || /\s/.test(after[start])))) start--;
  const afterBoundary = (t: number) => {
    const i = after.length - t;
    return i <= 0 || i >= after.length || /\s/.test(after[i - 1]) || /\s/.test(after[i]);
  };
  while (tail > 0 && !(boundary(before.length - tail) && afterBoundary(tail))) tail--;
  return { start, end: before.length - tail, insert: after.slice(start, after.length - tail) };
}

export interface Tracking {
  author: string;
  nextId: () => number;
}

/** Sets the visible text of the paragraph at `pos`, as a tracked change when `tracking` is given. */
export function setParagraphText(
  tr: Transaction,
  pos: number,
  text: string,
  fallbackMarks: readonly Mark[],
  tracking: Tracking | null
): void {
  const node = tr.doc.nodeAt(pos);
  if (!node || node.type.name !== 'paragraph') return;
  const before = visibleText(node);
  if (before === text) return;
  const { schema } = node.type;
  const change = changedRange(before, text);

  // Document position and formatting of every visible character.
  const at: number[] = [];
  const marksAt: (readonly Mark[])[] = [];
  eachVisible(node, (piece, offset, child) => {
    for (let i = 0; i < piece.length; i++) {
      at.push(pos + 1 + offset + i);
      marksAt.push(child.marks);
    }
  });
  const tracked = ['insertion', 'deletion', 'comment'];
  const near = marksAt[change.start] ?? marksAt[change.start - 1] ?? fallbackMarks;
  const base = near.filter((m) => !tracked.includes(m.type.name));
  const insertAt =
    change.end > change.start
      ? at[change.end - 1] + 1
      : change.start > 0
        ? at[change.start - 1] + 1
        : (at[0] ?? pos + 1);
  const stamp = (id: number) => ({ revisionId: id, author: tracking!.author, date: new Date().toISOString() });

  if (change.insert) {
    const marks = tracking ? schema.marks.insertion.create(stamp(tracking.nextId())).addToSet(base) : base;
    const nodes: PMNode[] = [];
    change.insert.split('\n').forEach((line, i) => {
      if (i > 0) nodes.push(schema.nodes.hardBreak.create());
      if (line) nodes.push(schema.text(line, marks));
    });
    tr.insert(insertAt, nodes);
  }
  if (change.end <= change.start) return;
  const removal = tracking ? schema.marks.deletion.create(stamp(tracking.nextId())) : null;
  // Backwards, one unbroken run at a time, so pictures and fields in between are left alone.
  for (let end = change.end; end > change.start; ) {
    let start = end - 1;
    const own = marksAt[start].some((m) => m.type.name === 'insertion');
    while (
      start > change.start &&
      at[start - 1] === at[start] - 1 &&
      marksAt[start - 1].some((m) => m.type.name === 'insertion') === own
    ) start--;
    const from = at[start];
    const to = at[end - 1] + 1;
    if (removal && !own) tr.addMark(from, to, removal);
    else tr.delete(from, to);
    end = start;
  }
}

/** Accepts or rejects every tracked change between two positions. */
export function resolveChanges(tr: Transaction, from: number, to: number, accept: boolean): void {
  const { insertion, deletion } = tr.doc.type.schema.marks;
  const drop = accept ? deletion : insertion;
  const keep = accept ? insertion : deletion;
  const ranges: { from: number; to: number }[] = [];
  tr.doc.nodesBetween(from, to, (node, pos) => {
    if (node.isInline && node.marks.some((m) => m.type === drop)) {
      ranges.push({ from: Math.max(pos, from), to: Math.min(pos + node.nodeSize, to) });
    }
  });
  tr.removeMark(from, to, keep);
  for (const range of ranges.reverse()) tr.delete(range.from, range.to);
}
