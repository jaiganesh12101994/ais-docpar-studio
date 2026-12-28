import { Fragment, type Mark, type Node as PMNode, type Schema } from 'prosemirror-model';
import type { EditorState, Transaction } from 'prosemirror-state';
import type { BlockFormatting, BlockType, TableData, TextAlign } from '../types/document';
import { BULLET_NUM_ID, DECIMAL_NUM_ID } from './docxPrepare';
import { createParaId } from './segmentLinks';
import { eachVisible, visibleText } from './units';

/** Translates between Casual Docs' document model and the app's segment formatting. */

type Attrs = Record<string, any>;

export interface SideInfo {
  type: BlockType;
  text: string;
  html?: string;
  formatting: BlockFormatting;
  table?: TableData;
}

const DEFAULTS = { fontFamily: 'Calibri', fontSize: 11, color: '#000000' };
const HEADING_STYLE = { heading1: 'Heading1', heading2: 'Heading2', heading3: 'Heading3' } as const;
const hex = (rgb?: string | null) => (rgb && /^[0-9a-f]{6}$/i.test(rgb) ? `#${rgb.toUpperCase()}` : null);
const bare = (color: string) => color.replace('#', '').toUpperCase();

function readType(node: PMNode): BlockType {
  const a = node.attrs;
  const style = String(a.styleId ?? '').toLowerCase().replace(/[\s_-]/g, '');
  if (a.pageBreakBefore && visibleText(node).trim() === '') return 'pageBreak';
  if (style === 'heading1' || style === 'title' || style === '1') return 'heading1';
  if (style === 'heading2' || style === 'subtitle' || style === '2') return 'heading2';
  if (style === 'heading3' || style === '3') return 'heading3';
  if (style.includes('quote')) return 'quote';
  if (a.numPr?.numId) return a.listIsBullet ? 'bulletList' : 'numberedList';
  return 'paragraph';
}

function readFormatting(node: PMNode): BlockFormatting {
  const a = node.attrs;
  const base: Attrs = a.defaultTextFormatting ?? {};
  const runs: (readonly Mark[])[] = [];
  eachVisible(node, (text, _pos, child) => {
    if (child.isText && text.trim()) runs.push(child.marks);
  });
  const all = (name: string, fallback: unknown) =>
    runs.length ? runs.every((marks) => marks.some((m) => m.type.name === name)) : Boolean(fallback);
  const first = (name: string): Attrs | undefined => runs[0]?.find((m) => m.type.name === name)?.attrs;
  const list = Boolean(a.numPr?.numId);
  const align: Record<string, TextAlign> = { center: 'center', right: 'right', end: 'right', both: 'justify', distribute: 'justify' };
  return {
    fontFamily: first('fontFamily')?.ascii ?? first('fontFamily')?.hAnsi ?? base.fontFamily?.ascii ?? DEFAULTS.fontFamily,
    fontSize: (first('fontSize')?.size ?? base.fontSize ?? DEFAULTS.fontSize * 2) / 2,
    bold: all('bold', base.bold),
    italic: all('italic', base.italic),
    underline: all('underline', base.underline && base.underline.style !== 'none'),
    strikethrough: all('strike', base.strike),
    color: hex(first('textColor')?.rgb) ?? hex(base.color?.rgb) ?? DEFAULTS.color,
    highlight: hex(a.shading?.fill?.rgb) ?? 'none',
    align: align[a.alignment] ?? 'left',
    lineHeight: a.lineSpacing && (a.lineSpacingRule ?? 'auto') === 'auto' ? Math.round((a.lineSpacing / 240) * 100) / 100 : 1,
    spacingAfter: Math.round((a.spaceAfter ?? 0) / 20),
    indentLevel: Math.max(0, Math.min(3, list ? (a.numPr.ilvl ?? 0) + 1 : Math.round((a.indentLeft ?? 0) / 360))),
  };
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Inline formatting as simple HTML, only when it varies within the paragraph. */
function readHtml(node: PMNode): string | undefined {
  const names = ['bold', 'italic', 'underline', 'strike', 'textColor'];
  const pieces: { key: string; html: string }[] = [];
  eachVisible(node, (text, _pos, child) => {
    if (!child.isText) {
      pieces.push({ key: pieces[pieces.length - 1]?.key ?? '', html: text === '\n' ? '<br>' : '\t' });
      return;
    }
    const has = (n: string) => child.marks.find((m) => m.type.name === n);
    const color = hex(has('textColor')?.attrs.rgb);
    let html = escapeHtml(text);
    if (color) html = `<span style="color:${color}">${html}</span>`;
    if (has('strike')) html = `<s>${html}</s>`;
    if (has('underline')) html = `<u>${html}</u>`;
    if (has('italic')) html = `<em>${html}</em>`;
    if (has('bold')) html = `<strong>${html}</strong>`;
    pieces.push({ key: names.map((n) => (n === 'textColor' ? color : Boolean(has(n)))).join(), html });
  });
  if (new Set(pieces.map((p) => p.key)).size < 2) return undefined;
  return `<p>${pieces.map((p) => p.html).join('')}</p>`;
}

const infoCache = new WeakMap<PMNode, SideInfo>();

export function readSide(node: PMNode): SideInfo {
  const cached = infoCache.get(node);
  if (cached) return cached;
  let info: SideInfo;
  if (node.type.name === 'table') {
    const grid: string[][] = [];
    node.forEach((row) => {
      const cells: string[] = [];
      row.forEach((cell) => cells.push(visibleText(cell)));
      grid.push(cells);
    });
    const body = node.child(Math.min(1, node.childCount - 1)).firstChild?.firstChild;
    info = {
      type: 'table',
      text: '',
      formatting: readFormatting(body?.type.name === 'paragraph' ? body : node),
      table: { headers: grid[0] ?? [], rows: grid.slice(1) },
    };
  } else if (node.type.name === 'paragraph') {
    info = { type: readType(node), text: visibleText(node), html: readHtml(node), formatting: readFormatting(node) };
  } else {
    info = { type: 'paragraph', text: visibleText(node), formatting: readFormatting(node.firstChild ?? node) };
  }
  infoCache.set(node, info);
  return info;
}

/**
 * Paragraph settings are written twice on purpose: Casual Docs draws from the attributes, but
 * saves spacing, indents and shading from `_originalFormatting`.
 */
function paragraphAttrs(attrs: Attrs, change: Attrs): Attrs {
  return { ...attrs, ...change, _originalFormatting: { ...attrs._originalFormatting, ...change } };
}

function runDefaults(patch: Partial<BlockFormatting>): Attrs {
  const out: Attrs = {};
  if (patch.fontFamily !== undefined) {
    const f = patch.fontFamily;
    out.fontFamily = { ascii: f, hAnsi: f, eastAsia: f, cs: f };
  }
  if (patch.fontSize !== undefined) out.fontSize = out.fontSizeCs = patch.fontSize * 2;
  if (patch.color !== undefined) out.color = { rgb: bare(patch.color) };
  if (patch.bold !== undefined) out.bold = patch.bold;
  if (patch.italic !== undefined) out.italic = patch.italic;
  if (patch.strikethrough !== undefined) out.strike = patch.strikethrough;
  if (patch.underline !== undefined) out.underline = patch.underline ? { style: 'single' } : undefined;
  return out;
}

const SAVED_FROM_ORIGINAL = [
  'lineSpacing', 'lineSpacingRule', 'spaceBefore', 'spaceAfter', 'spacingExplicit',
  'indentLeft', 'indentRight', 'indentFirstLine', 'hangingIndent', 'shading', 'borders',
];

/**
 * Casual Docs' own toolbar changes spacing and indents on screen only: the saved file would keep the
 * old ones. Copies such changes to where the save looks. Returns null when there is nothing to do.
 *
 * Its list buttons also assume that list 1 is bullets and list 2 is numbers, which depends on the
 * file. Those are moved to the definitions `prepareDocx` adds to every file.
 */
export function keepToolbarChanges(before: PMNode, state: EditorState): Transaction | null {
  if (before === state.doc) return null;
  const same = new Set<PMNode>();
  before.forEach((node) => same.add(node));
  const old = new Map<string, PMNode>();
  before.forEach((node) => {
    const add = (n: PMNode) => {
      if (n.type.name === 'paragraph' && n.attrs.paraId) old.set(n.attrs.paraId, n);
    };
    add(node);
    if (node.type.name !== 'paragraph') node.descendants((n) => (add(n), n.type.name !== 'paragraph'));
  });
  const tr = state.tr;
  const lists: { pos: number; was: number | undefined; type: 'bulletList' | 'numberedList' }[] = [];
  const check = (node: PMNode, pos: number) => {
    const was = old.get(node.attrs.paraId);
    if (!was || was === node || was.attrs === node.attrs) return;
    const original: Attrs = node.attrs._originalFormatting ?? {};
    const list = node.attrs.numPr?.numId;
    if ((list === 1 || list === 2) && list !== was.attrs.numPr?.numId) {
      lists.push({ pos, was: was.attrs.numPr?.numId, type: list === 1 ? 'bulletList' : 'numberedList' });
    }
    const change: Attrs = {};
    for (const key of SAVED_FROM_ORIGINAL) {
      const now = node.attrs[key] ?? undefined;
      const text = JSON.stringify(now);
      if (text !== JSON.stringify(was.attrs[key] ?? undefined) && text !== JSON.stringify(original[key] ?? undefined)) {
        change[key] = now;
      }
    }
    if (Object.keys(change).length > 0) {
      tr.setNodeAttribute(pos, '_originalFormatting', { ...original, ...change });
    }
  };
  state.doc.forEach((node, pos) => {
    if (same.has(node)) return;
    if (node.type.name === 'paragraph') check(node, pos);
    else node.descendants((n, at) => {
      if (n.type.name !== 'paragraph') return true;
      check(n, pos + 1 + at);
      return false;
    });
  });
  // Pressing the button of the list the paragraphs are already in turns the list off.
  const own = (type: BlockType) => (type === 'bulletList' ? BULLET_NUM_ID : DECIMAL_NUM_ID);
  const off = lists.length > 0 && lists.every((l) => l.was === own(l.type));
  for (const { pos, type } of lists) {
    const attrs = tr.doc.nodeAt(pos)!.attrs;
    const listed = typeAttrs(attrs, off ? 'paragraph' : type);
    // Unlike the ribbon's styles, a list keeps the paragraph's own style.
    const style = { styleId: attrs.styleId, outlineLevel: attrs.outlineLevel };
    tr.setNodeMarkup(pos, undefined, {
      ...listed, ...style, _originalFormatting: { ...listed._originalFormatting, ...style },
    });
  }
  return tr.docChanged ? tr : null;
}

/** A blank paragraph has no text to carry font and colour, so store them on the paragraph for what is typed next. */
export function withRunDefaults(node: PMNode, formatting: BlockFormatting): PMNode {
  const { fontFamily, fontSize, color, bold, italic, underline, strikethrough } = formatting;
  const defaults = runDefaults({ fontFamily, fontSize, color, bold, italic, underline, strikethrough });
  const original = node.attrs._originalFormatting;
  return node.type.create({
    ...node.attrs,
    defaultTextFormatting: { ...node.attrs.defaultTextFormatting, ...defaults },
    _originalFormatting: { ...original, runProperties: { ...original?.runProperties, ...defaults } },
  }, node.content);
}

/** The mark to add for one character setting, or the mark name to remove. */
function markChanges(schema: Schema, patch: Partial<BlockFormatting>): { add: Mark[]; remove: string[] } {
  const add: Mark[] = [];
  const remove: string[] = [];
  const flag = (value: boolean | undefined, name: string, attrs?: Attrs) => {
    if (value === undefined) return;
    if (value) add.push(schema.marks[name].create(attrs));
    else remove.push(name);
  };
  flag(patch.bold, 'bold');
  flag(patch.italic, 'italic');
  flag(patch.underline, 'underline', { style: 'single' });
  flag(patch.strikethrough, 'strike');
  if (patch.color !== undefined) add.push(schema.marks.textColor.create({ rgb: bare(patch.color) }));
  if (patch.fontSize !== undefined) add.push(schema.marks.fontSize.create({ size: patch.fontSize * 2 }));
  if (patch.fontFamily !== undefined) {
    const f = patch.fontFamily;
    add.push(schema.marks.fontFamily.create({ ascii: f, hAnsi: f, eastAsia: f, cs: f }));
  }
  return { add, remove };
}

/** Marks for text typed into a blank paragraph, from the formatting stored on the paragraph itself. */
export function marksFromDefaults(schema: Schema, d: Attrs): Mark[] {
  const patch: Partial<BlockFormatting> = {};
  if (d.fontFamily?.ascii) patch.fontFamily = d.fontFamily.ascii;
  if (d.fontSize) patch.fontSize = d.fontSize / 2;
  if (hex(d.color?.rgb)) patch.color = d.color.rgb;
  if (d.bold) patch.bold = true;
  if (d.italic) patch.italic = true;
  if (d.strike) patch.strikethrough = true;
  if (d.underline && d.underline.style !== 'none') patch.underline = true;
  return marksFor(schema, patch);
}

export function marksFor(schema: Schema, formatting: Partial<BlockFormatting>): Mark[] {
  return markChanges(schema, formatting).add;
}

function formatParagraph(tr: Transaction, pos: number, patch: Partial<BlockFormatting>): void {
  const node = tr.doc.nodeAt(pos);
  if (!node || node.type.name !== 'paragraph') return;
  const { schema } = node.type;
  const from = pos + 1;
  const to = pos + node.nodeSize - 1;
  if (to > from) {
    const { add, remove } = markChanges(schema, patch);
    for (const name of remove) tr.removeMark(from, to, schema.marks[name]);
    for (const mark of add) tr.addMark(from, to, mark);
  }

  const change: Attrs = {};
  if (patch.align !== undefined) change.alignment = patch.align === 'justify' ? 'both' : patch.align;
  if (patch.lineHeight !== undefined) {
    change.lineSpacing = Math.round(patch.lineHeight * 240);
    change.lineSpacingRule = 'auto';
  }
  if (patch.spacingAfter !== undefined) {
    change.spaceAfter = patch.spacingAfter * 20;
    change.spacingExplicit = { ...node.attrs.spacingExplicit, after: true };
  }
  if (patch.highlight !== undefined) {
    change.shading = patch.highlight === 'none' ? undefined : { fill: { rgb: bare(patch.highlight) }, pattern: 'clear' };
  }
  if (patch.indentLevel !== undefined) {
    const numId = node.attrs.numPr?.numId;
    if (numId) change.numPr = { numId, ilvl: Math.max(0, patch.indentLevel - 1) };
    else change.indentLeft = patch.indentLevel * 360;
  }
  const defaults = runDefaults(patch);
  if (Object.keys(change).length === 0 && Object.keys(defaults).length === 0) return;
  const attrs = paragraphAttrs(node.attrs, change);
  if (Object.keys(defaults).length > 0) {
    // Lets a blank paragraph remember the formatting for the text typed into it later.
    attrs.defaultTextFormatting = { ...node.attrs.defaultTextFormatting, ...defaults };
    attrs._originalFormatting.runProperties = { ...node.attrs._originalFormatting?.runProperties, ...defaults };
  }
  tr.setNodeMarkup(pos, undefined, attrs);
}

/** Applies formatting to a paragraph, or to every cell of a table. */
export function formatUnit(tr: Transaction, pos: number, patch: Partial<BlockFormatting>): void {
  const node = tr.doc.nodeAt(pos);
  if (!node) return;
  if (node.type.name === 'paragraph') return formatParagraph(tr, pos, patch);
  if (node.type.name !== 'table') return;
  const { bold: _bold, color: _color, ...headerPatch } = patch;
  const headerEnd = pos + 1 + node.child(0).nodeSize;
  const targets: number[] = [];
  node.descendants((child, offset) => {
    if (child.type.name !== 'paragraph') return true;
    targets.push(pos + 1 + offset);
    return false;
  });
  // Only marks and attributes change here, so positions stay valid.
  for (const at of targets) formatParagraph(tr, at, at < headerEnd ? headerPatch : patch);
}

export function setUnitType(tr: Transaction, pos: number, type: BlockType): void {
  const node = tr.doc.nodeAt(pos);
  if (!node || node.type.name !== 'paragraph' || readType(node) === type) return;
  tr.setNodeMarkup(pos, undefined, typeAttrs(node.attrs, type));
}

function typeAttrs(attrs: Attrs, type: BlockType): Attrs {
  const heading = HEADING_STYLE[type as keyof typeof HEADING_STYLE];
  const list = type === 'bulletList' || type === 'numberedList';
  const next = paragraphAttrs(attrs, {
    styleId: heading ?? (type === 'quote' ? 'Quote' : undefined),
    outlineLevel: heading ? Number(heading.slice(-1)) - 1 : undefined,
    numPr: list ? { numId: type === 'bulletList' ? BULLET_NUM_ID : DECIMAL_NUM_ID, ilvl: 0 } : undefined,
    pageBreakBefore: type === 'pageBreak' || undefined,
    indentLeft: undefined,
    indentFirstLine: undefined,
    hangingIndent: undefined,
  });
  return {
    ...next,
    listIsBullet: list ? type === 'bulletList' : null,
    listNumFmt: type === 'numberedList' ? 'decimal' : null,
    listMarker: type === 'bulletList' ? '•' : null,
    listMarkerFontFamily: null,
    listAbstractNumId: null,
    listLevelNumFmts: type === 'numberedList' ? ['decimal'] : null,
  };
}

/** Changes the formatting of the selected characters only. On/off settings toggle, as in Word. */
export function formatRange(tr: Transaction, from: number, to: number, patch: Partial<BlockFormatting>): void {
  const { schema } = tr.doc.type;
  const toggles = { bold: 'bold', italic: 'italic', underline: 'underline', strikethrough: 'strike' } as const;
  const resolved: Partial<BlockFormatting> = { ...patch };
  for (const [key, name] of Object.entries(toggles) as [keyof typeof toggles, string][]) {
    if (patch[key] === undefined) continue;
    let everywhere = true;
    tr.doc.nodesBetween(from, to, (node) => {
      if (node.isText && !node.marks.some((m) => m.type.name === name)) everywhere = false;
    });
    resolved[key] = !everywhere;
  }
  const { add, remove } = markChanges(schema, resolved);
  for (const name of remove) tr.removeMark(from, to, schema.marks[name]);
  for (const mark of add) tr.addMark(from, to, mark);
  if (patch.highlight !== undefined) {
    tr.removeMark(from, to, schema.marks.highlight);
    if (patch.highlight === 'none') tr.removeMark(from, to, schema.marks.runShading);
    else tr.addMark(from, to, schema.marks.runShading.create({ shading: { fill: { rgb: bare(patch.highlight) }, pattern: 'clear' } }));
  }
  const { align, lineHeight, spacingAfter, indentLevel } = patch;
  const paragraph = Object.fromEntries(
    Object.entries({ align, lineHeight, spacingAfter, indentLevel }).filter(([, v]) => v !== undefined)
  ) as Partial<BlockFormatting>;
  if (Object.keys(paragraph).length === 0) return;
  tr.doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name === 'paragraph') formatParagraph(tr, pos, paragraph);
  });
}

export function buildParagraph(schema: Schema, type: BlockType, text: string, formatting: BlockFormatting, paraId: string): PMNode {
  const attrs = typeAttrs({ paraId }, type);
  const marks = marksFor(schema, formatting);
  const content: PMNode[] = [];
  text.split('\n').forEach((line, i) => {
    if (i > 0) content.push(schema.nodes.hardBreak.create());
    if (line) content.push(schema.text(line, marks));
  });
  const change: Attrs = {
    alignment: formatting.align === 'justify' ? 'both' : formatting.align,
    lineSpacing: Math.round(formatting.lineHeight * 240),
    lineSpacingRule: 'auto',
    spaceAfter: formatting.spacingAfter * 20,
    spacingExplicit: { after: true },
  };
  if (formatting.highlight !== 'none') change.shading = { fill: { rgb: bare(formatting.highlight) }, pattern: 'clear' };
  if (!attrs.numPr && formatting.indentLevel > 0) change.indentLeft = formatting.indentLevel * 360;
  const full = paragraphAttrs(attrs, change);
  const defaults = runDefaults(formatting);
  full.defaultTextFormatting = defaults;
  full._originalFormatting.runProperties = defaults;
  return schema.nodes.paragraph.create(full, content);
}

const LINE = { style: 'single', size: 4, color: { rgb: 'auto' } };
const CELL_BORDERS = { top: LINE, bottom: LINE, left: LINE, right: LINE };

export function buildTable(schema: Schema, data: TableData, formatting: BlockFormatting, contentWidth: number, firstId: string): PMNode {
  const columns = Math.max(1, data.headers.length);
  let id: string | null = firstId;
  const cell = (text: string, header: boolean) => {
    const paraId = id ?? createParaId();
    id = null;
    const look = header ? { ...formatting, bold: true, color: '#103F91' } : formatting;
    return schema.nodes.tableCell.create(
      {
        colspan: 1,
        rowspan: 1,
        width: Math.round(5000 / columns),
        widthType: 'pct',
        borders: CELL_BORDERS,
        ...(header ? { backgroundColor: 'EBF3FC' } : {}),
      },
      buildParagraph(schema, 'paragraph', text, { ...look, spacingAfter: 0, lineHeight: 1 }, paraId)
    );
  };
  const row = (cells: string[], header: boolean) =>
    schema.nodes.tableRow.create(
      { isHeader: header },
      Array.from({ length: columns }, (_, i) => cell(cells[i] ?? '', header))
    );
  return schema.nodes.table.create(
    { width: 5000, widthType: 'pct', columnWidths: Array(columns).fill(Math.floor(contentWidth / columns)) },
    [row(data.headers, true), ...data.rows.map((r) => row(r, false))]
  );
}

/** True when every row has the same number of cells and none are merged. */
function isPlainGrid(table: PMNode): boolean {
  const columns = table.child(0).childCount;
  let plain = true;
  table.forEach((row) => {
    if (row.childCount !== columns) plain = false;
    row.forEach((cell) => {
      if ((cell.attrs.colspan ?? 1) !== 1 || (cell.attrs.rowspan ?? 1) !== 1) plain = false;
    });
  });
  return plain;
}

/**
 * Grows or shrinks a table to the given grid, and writes the text of cells it had to add.
 * Returns false for tables with merged cells, which are left alone.
 */
export function resizeTable(tr: Transaction, pos: number, data: TableData, blank: (cell: PMNode) => PMNode): boolean {
  const table = tr.doc.nodeAt(pos);
  if (!table || table.type.name !== 'table') return false;
  const oldColumns = table.child(0).childCount;
  const columns = data.headers.length;
  const rowCount = data.rows.length + 1;
  if (oldColumns === columns && table.childCount === rowCount) return true;
  if (!isPlainGrid(table) || columns < 1) return false;

  const total = (table.attrs.columnWidths as number[] | null)?.reduce((a, b) => a + b, 0) ?? 9000;
  const withText = (cell: PMNode, text: string) => {
    const empty = blank(cell);
    if (!text) return empty;
    const source = cell.firstChild;
    const marks = source ? (source.firstChild?.marks ?? []) : [];
    const para = empty.firstChild!;
    return empty.copy(Fragment.from(para.copy(Fragment.from(tr.doc.type.schema.text(text, marks)))));
  };
  const rows: PMNode[] = [];
  for (let r = 0; r < rowCount; r++) {
    const existing = r < table.childCount ? table.child(r) : null;
    const model = existing ?? table.child(table.childCount - 1);
    const texts = r === 0 ? data.headers : data.rows[r - 1];
    const cells: PMNode[] = [];
    for (let c = 0; c < columns; c++) {
      let cell = existing && c < oldColumns
        ? existing.child(c)
        : withText(model.child(Math.min(c, oldColumns - 1)), texts[c] ?? '');
      if (columns !== oldColumns) {
        const width = cell.attrs.widthType === 'pct' ? Math.round(5000 / columns) : Math.floor(total / columns);
        cell = cell.type.create({ ...cell.attrs, width, colwidth: null }, cell.content, cell.marks);
      }
      cells.push(cell);
    }
    const attrs = existing ? model.attrs : { ...model.attrs, isHeader: false };
    rows.push(model.type.create(attrs, cells));
  }
  const attrs = columns === oldColumns ? table.attrs : { ...table.attrs, columnWidths: Array(columns).fill(Math.floor(total / columns)) };
  tr.replaceWith(pos, pos + table.nodeSize, table.type.create(attrs, rows));
  return true;
}
