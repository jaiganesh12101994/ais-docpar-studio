import './hostSetup';
import type { DocxEditorRef } from '@casualoffice/docs';
import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { closeHistory, undoDepth } from 'prosemirror-history';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { AlignedBlock, BlockFormatting, LanguageSide, PageSettings, TableData } from '../types/document';
import { areFormattingsEqual, createFormattingForType } from '../utils/documentSync';
import {
  buildParagraph, buildTable, formatRange, formatUnit, marksFor, keepToolbarChanges, marksFromDefaults, withRunDefaults, readSide, resizeTable, setUnitType, type SideInfo,
} from './blockFormat';
import { prepareDocx, readLayout, withLayout } from './docxPrepare';
import {
  createLink, createParaId, linkByPosition, orderLinks, otherSide, reconcileLinks,
  type MirrorOp, type Para, type SegmentLink,
} from './segmentLinks';
import type { DocMeta, Review, Session } from './sessionStore';
import {
  blankCopy, ensureParaIds, readUnits, resolveChanges, setParagraphText, visibleText, type Tracking, type Unit,
} from './units';

export const SIDES: LanguageSide[] = ['ta', 'en'];
const TRACK_AUTHOR = 'Reviewer';
/** Tells Casual Docs that a change already carries its own tracked-change marks. */
const ALREADY_TRACKED = 'suggestionModeApplied';

type Step = { kind: 'edit'; sides: LanguageSide[] } | { kind: 'load'; session: Session };

export interface EditorHost {
  getMeta: () => DocMeta;
  setMeta: (meta: DocMeta) => void;
  onBlocks: (blocks: AlignedBlock[]) => void;
  onActive: (blockId: string, side: LanguageSide) => void;
  onHistory: (canUndo: boolean, canRedo: boolean) => void;
  onDirty: () => void;
  onError: (message: string) => void;
}

const paras = (doc: PMNode): Para[] => readUnits(doc).map(({ id, text, kind }) => ({ id, text, kind }));

/** Everything the app does to the two documents goes through here. */
export class BilingualEditors {
  readonly refs: Partial<Record<LanguageSide, DocxEditorRef | null>> = {};
  readonly plugins: Record<LanguageSide, Plugin[]>;
  trackChanges = false;
  host!: EditorHost;

  private views: Partial<Record<LanguageSide, EditorView>> = {};
  private ready: Record<LanguageSide, boolean> = { ta: false, en: false };
  private docs: Record<LanguageSide, Para[]> = { ta: [], en: [] };
  private links: SegmentLink[] = [];
  private removed: SegmentLink[] = [];
  private review: Record<string, Review> = {};
  private blocks: AlignedBlock[] = [];
  private parts = new Map<string, { ta: SideInfo | null; en: SideInfo | null; review?: Review; block: AlignedBlock }>();
  private pending: Session | null;
  private busy = false;
  private queued = false;
  private undoLog: Step[] = [];
  private redoLog: Step[] = [];
  private group: LanguageSide[] | null = null;
  private followed = '';
  private touched: LanguageSide | null = null;
  private seen: Partial<Record<LanguageSide, PMNode>> = {};
  private lastRevision = Date.now();
  version = 0;

  constructor(session: Session) {
    this.pending = session;
    this.plugins = { ta: [this.plugin('ta')], en: [this.plugin('en')] };
  }

  private plugin(side: LanguageSide): Plugin {
    return new Plugin({
      props: {
        handleKeyDown: (_view, event) => {
          if (!(event.ctrlKey || event.metaKey) || event.altKey) return false;
          const key = event.key.toLowerCase();
          const redo = key === 'y' || (key === 'z' && event.shiftKey);
          if (!redo && key !== 'z') return false;
          event.preventDefault();
          void (redo ? this.redo() : this.undo());
          return true;
        },
      },
      filterTransaction: (tr, state) => {
        this.noteHistory(side, tr, state);
        return true;
      },
      // Text typed into a blank paragraph takes the formatting that paragraph was given.
      appendTransaction: (trs, old, state) => {
        // Undo and redo already bring the saved settings back with them.
        if (!this.busy && !this.pending && trs.some((t) => t.docChanged) && !trs.some((t) => t.getMeta('history$'))) {
          const kept = keepToolbarChanges(old.doc, state);
          if (kept) return kept.setMeta(ALREADY_TRACKED, true).setStoredMarks(state.storedMarks);
        }
        const { $from, empty } = state.selection;
        const defaults = $from.parent.attrs._originalFormatting?.runProperties;
        if (!empty || state.storedMarks || $from.parent.type.name !== 'paragraph' || $from.parent.content.size || !defaults) return null;
        const marks = marksFromDefaults(state.schema, defaults);
        return marks.length === 0 ? null : state.tr.setStoredMarks(marks).setMeta('addToHistory', false);
      },
      view: (view) => {
        this.views[side] = view;
        return {
          update: (v, before) => {
            this.views[side] = v;
            const edited = v.state.doc !== before.doc;
            if (!edited && v.state.selection.eq(before.selection)) return;
            if (v.hasFocus()) this.touched = side;
            showListState(v, side);
            this.recordDepth(side, v.state, before);
            this.schedule();
          },
        };
      },
    });
  }

  // --- Undo: one list for both languages ---------------------------------------------------

  private historyMove: Partial<Record<LanguageSide, boolean>> = {};

  private noteHistory(side: LanguageSide, tr: Transaction, _state: EditorState): void {
    if (tr.getMeta('history$')) this.historyMove[side] = true;
  }

  private recordDepth(side: LanguageSide, now: EditorState, before: EditorState): void {
    const moved = this.historyMove[side];
    this.historyMove[side] = false;
    if (moved || this.busy || this.pending || undoDepth(now) === undoDepth(before)) return;
    if (this.group) {
      if (!this.group.includes(side)) this.group.push(side);
    } else {
      this.push({ kind: 'edit', sides: [side] });
    }
  }

  private push(step: Step): void {
    this.undoLog = [...this.undoLog.slice(-199), step];
    this.redoLog = [];
    this.publishHistory();
  }

  private publishHistory(): void {
    this.host.onHistory(this.undoLog.length > 0, this.redoLog.length > 0);
  }

  /** Opening a file empties the editors' own history, so earlier typing steps can no longer be replayed. */
  private keepLoadSteps(): void {
    this.undoLog = this.undoLog.filter((s) => s.kind === 'load').slice(-9);
    this.redoLog = this.redoLog.filter((s) => s.kind === 'load').slice(-9);
  }

  undo = () => this.travel('undo');
  redo = () => this.travel('redo');

  /** Undo or redo from one panel's own toolbar: the latest step that touched that language. */
  async travelSide(direction: 'undo' | 'redo', side: LanguageSide): Promise<void> {
    if (this.busy) return;
    const from = direction === 'undo' ? this.undoLog : this.redoLog;
    const to = direction === 'undo' ? this.redoLog : this.undoLog;
    let at = from.length - 1;
    for (; at >= 0; at--) {
      const step = from[at];
      if (step.kind === 'load') return;
      if (step.sides.includes(side)) break;
    }
    if (at < 0) return;
    if (at === from.length - 1) return this.travel(direction);
    // The other language has newer steps, which must stay: take back only this panel's part.
    const step = from[at] as Extract<Step, { kind: 'edit' }>;
    const rest = step.sides.filter((s) => s !== side);
    if (rest.length > 0) from[at] = { ...step, sides: rest };
    else from.splice(at, 1);
    this.refs[side]?.[direction]();
    to.push({ kind: 'edit', sides: [side] });
    this.publishHistory();
  }

  private async travel(direction: 'undo' | 'redo'): Promise<void> {
    if (this.busy) return;
    const from = direction === 'undo' ? this.undoLog : this.redoLog;
    const to = direction === 'undo' ? this.redoLog : this.undoLog;
    const step = from.pop();
    if (!step) return;
    if (step.kind === 'edit') {
      for (const side of step.sides) this.refs[side]?.[direction]();
      to.push(step);
    } else {
      const current = await this.capture();
      if (await this.open(step.session)) {
        this.keepLoadSteps();
        (direction === 'undo' ? this.redoLog : this.undoLog).push({ kind: 'load', session: current });
      } else {
        from.push(step);
      }
    }
    this.publishHistory();
  }

  // --- Loading and saving --------------------------------------------------------------------

  markReady(side: LanguageSide): void {
    this.ready[side] = true;
    this.schedule();
  }

  async capture(): Promise<Session> {
    const files = {} as Session['files'];
    for (const side of SIDES) {
      const bytes = await this.refs[side]?.save();
      if (!bytes) throw new Error('The editor could not produce the Word file.');
      files[side] = bytes;
    }
    const live = new Set(this.links.map((l) => l.id));
    return {
      meta: this.host.getMeta(),
      files,
      links: this.links.map((l) => ({ ...l })),
      review: Object.fromEntries(Object.entries(this.review).filter(([id]) => live.has(id))),
    };
  }

  /** True once both editors show a document that can be saved. */
  get settled(): boolean {
    return !this.busy && !this.pending && this.ready.ta && this.ready.en;
  }

  private async open(session: Session): Promise<boolean> {
    this.busy = true;
    try {
      for (const side of SIDES) await this.loadInto(side, session.files[side]);
      this.host.setMeta(session.meta);
      this.pending = session;
      return true;
    } catch (error) {
      this.host.onError(error instanceof Error ? error.message : String(error));
      return false;
    } finally {
      this.busy = false;
      this.schedule();
    }
  }

  private async loadInto(side: LanguageSide, file: ArrayBuffer): Promise<void> {
    const before = this.views[side]?.state.doc;
    await this.refs[side]?.loadDocumentBuffer(file.slice(0));
    // The promise settles when the file is parsed, slightly before the editor shows it.
    for (let waited = 0; this.views[side]?.state.doc === before; waited += 30) {
      if (waited > 20000) throw new Error('The editor did not finish opening the file.');
      await new Promise((r) => setTimeout(r, 30));
    }
  }

  /** Opens another document pair. Undo brings back the previous one. */
  async replace(session: Session): Promise<boolean> {
    if (!this.settled) return false;
    const before = await this.capture();
    if (!(await this.open(session))) return false;
    this.keepLoadSteps();
    this.push({ kind: 'load', session: before });
    return true;
  }

  async importFile(side: LanguageSide, file: File): Promise<boolean> {
    if (!this.settled) return false;
    const original = await file.arrayBuffer();
    const layout = await readLayout(original);
    const prepared = await prepareDocx(original);
    const now = await this.capture();
    const meta = this.host.getMeta();
    return this.replace({
      meta: {
        ...meta,
        [side === 'ta' ? 'tamilFileName' : 'englishFileName']: file.name,
        pageSettings: { ...meta.pageSettings, ...layout },
        updatedAt: new Date().toISOString(),
      },
      files: { ...now.files, [side]: prepared },
      links: null,
      review: {},
    });
  }

  async setPageLayout(settings: PageSettings): Promise<boolean> {
    if (!this.settled) return false;
    const now = await this.capture();
    const [ta, en] = await Promise.all(SIDES.map((s) => withLayout(now.files[s], settings)));
    return this.replace({ ...now, files: { ta, en }, meta: { ...now.meta, pageSettings: settings } });
  }

  // --- Keeping the languages in step -----------------------------------------------------------

  private schedule(): void {
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      this.sync();
    });
  }

  private live(): Record<LanguageSide, EditorView> | null {
    const { ta, en } = this.views;
    if (!ta || !en || ta.isDestroyed || en.isDestroyed || !this.ready.ta || !this.ready.en || this.busy) return null;
    return { ta, en };
  }

  private snapshot(side: LanguageSide): void {
    this.docs[side] = paras(this.views[side]!.state.doc);
  }

  private sync(): void {
    const views = this.live();
    if (!views) return;
    for (const side of SIDES) {
      const fix = ensureParaIds(views[side].state);
      if (fix) views[side].dispatch(fix);
    }
    if (this.pending) this.adopt(this.pending);
    for (const side of SIDES) {
      const other = otherSide(side);
      const prev = this.docs[side];
      this.snapshot(side);
      const result = reconcileLinks(this.links, side, prev, this.docs[side], this.docs[other], {
        removed: this.removed,
        oppositeIds: new Set(readUnits(views[other].state.doc).map((u) => u.id)),
      });
      this.links = result.links;
      this.removed = result.removed.slice(-500);
      if (result.ops.length > 0) {
        this.applyMirror(views[other], views[side].state.doc, result.ops);
        this.snapshot(other);
      }
    }
    this.links = orderLinks(this.links, this.docs.ta);
    const edited = SIDES.some((s) => views[s].state.doc !== this.seen[s]);
    for (const s of SIDES) this.seen[s] = views[s].state.doc;
    this.publish(edited);
  }

  /** Pairs up freshly opened files. */
  private adopt(session: Session): void {
    for (const side of SIDES) this.snapshot(side);
    const { ta, en } = this.docs;
    const ids = session.blockIds;
    if (session.links) {
      let links = session.links;
      for (const side of SIDES) {
        links = reconcileLinks(links, side, this.docs[side], this.docs[side], this.docs[otherSide(side)], { mirror: false }).links;
      }
      this.links = links;
    } else if (ids && ids.length === ta.length && ids.length === en.length) {
      this.links = ids.map((id, i) => ({ id, ta: ta[i].id, en: en[i].id }));
    } else {
      this.links = linkByPosition(ta, en);
    }
    this.removed = [];
    this.review = { ...session.review };
    this.pending = null;
    this.parts.clear();
    this.followed = '';
    this.touched = null;
    const first = this.links[0];
    if (first) this.host.onActive(first.id, 'ta');
  }

  private applyMirror(target: EditorView, source: PMNode, ops: MirrorOp[]): void {
    const order = readUnits(source);
    const sources = new Map(order.map((u) => [u.id, u]));
    const tr = target.state.tr;
    for (const op of ops) {
      const at = readUnits(tr.doc).find((u) => u.id === (op.kind === 'insert' ? op.anchorId : op.id));
      if (!at) continue;
      if (op.kind === 'removeBlank') {
        tr.delete(at.pos, at.pos + at.node.nodeSize);
        continue;
      }
      const from = sources.get(op.sourceId);
      if (!from) continue;
      let copy = blankCopy(from.node, target.state.schema, op.newId.slice(-8));
      if (copy.type.name === 'paragraph') {
        // Just after Enter the new paragraph is still blank: the text it continues has the formatting.
        const above = order[order.indexOf(from) - 1]?.node;
        const model = visibleText(from.node).trim() || above?.attrs.styleId !== from.node.attrs.styleId ? from.node : above;
        if (model && visibleText(model).trim()) copy = withRunDefaults(copy, readSide(model).formatting);
      }
      tr.insert(op.place === 'after' ? at.pos + at.node.nodeSize : at.pos, copy);
    }
    if (tr.docChanged) target.dispatch(tr.setMeta('addToHistory', false).setMeta(ALREADY_TRACKED, true));
  }

  private publish(edited: boolean): void {
    const units: Record<LanguageSide, Map<string, Unit>> = {
      ta: new Map(readUnits(this.views.ta!.state.doc).map((u) => [u.id, u])),
      en: new Map(readUnits(this.views.en!.state.doc).map((u) => [u.id, u])),
    };
    const parts: typeof this.parts = new Map();
    const blocks = this.links.map((link) => {
      const taUnit = link.ta ? units.ta.get(link.ta) : undefined;
      const enUnit = link.en ? units.en.get(link.en) : undefined;
      const ta = taUnit ? readSide(taUnit.node) : null;
      const en = enUnit ? readSide(enUnit.node) : null;
      const review = this.review[link.id];
      const old = this.parts.get(link.id);
      const entry =
        old && old.ta === ta && old.en === en && old.review === review
          ? old
          : { ta, en, review, block: toBlock(link.id, ta, en, review) };
      parts.set(link.id, entry);
      return entry.block;
    });
    this.parts = parts;
    if (blocks.length !== this.blocks.length || blocks.some((b, i) => b !== this.blocks[i])) {
      this.blocks = blocks;
      this.version++;
      this.host.onBlocks(blocks);
      this.host.onDirty();
    } else if (edited) {
      // Something the segment list does not show, such as a resized picture.
      this.version++;
      this.host.onDirty();
    }
    this.publishActive();
  }

  private publishActive(): void {
    const side = this.touched;
    const view = side && this.views[side];
    if (!side || !view) return;
    const id = unitIdAt(view.state);
    const link = this.links.find((l) => l[side] === id);
    if (!link) return;
    const key = `${side}:${link.id}`;
    if (key === this.followed) return;
    this.followed = key;
    this.host.onActive(link.id, side);
    this.scrollTo(otherSide(side), link);
  }

  // --- Commands from the ribbon, navigation and AI panes -----------------------------------------

  /** Set while this class scrolls an editor, so linked scrolling does not answer back. */
  scrollingUntil = 0;
  followSelection = true;

  private scrollTo(side: LanguageSide, link: SegmentLink): void {
    const unit = this.unit(side, link);
    if (!unit || !this.followSelection) return;
    this.scrollingUntil = Date.now() + 500;
    // Not scrollToParaId: that also moves the cursor into the other editor while you type.
    this.refs[side]?.scrollToPosition(unit.pos + 1);
  }

  private unit(side: LanguageSide, link: SegmentLink | undefined): Unit | undefined {
    const id = link?.[side];
    return id ? readUnits(this.views[side]!.state.doc).find((u) => u.id === id) : undefined;
  }

  private link(id: string | null): SegmentLink | undefined {
    return this.links.find((l) => l.id === id);
  }

  /** Shows a segment in both panels, and moves the cursor there. */
  reveal(blockId: string, side: LanguageSide, focus = false): void {
    const views = this.live();
    const link = this.link(blockId);
    if (!views || !link) return;
    this.followed = `${side}:${blockId}`;
    this.host.onActive(blockId, side);
    for (const s of SIDES) {
      const unit = this.unit(s, link);
      if (!unit) continue;
      const { state } = views[s];
      views[s].dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(unit.pos + 1))));
      this.scrollingUntil = Date.now() + 500;
      this.refs[s]?.scrollToPosition(unit.pos + 1);
    }
    if (focus) views[side].focus();
  }

  hasSelection(side: LanguageSide): boolean {
    return Boolean(this.live() && !this.views[side]!.state.selection.empty);
  }

  formatSelection(side: LanguageSide, patch: Partial<BlockFormatting>): void {
    const view = this.live()?.[side];
    if (!view) return;
    const { from, to } = view.state.selection;
    const tr = view.state.tr;
    formatRange(tr, from, to, patch);
    if (tr.docChanged) view.dispatch(tr);
    view.focus();
  }

  private tracking(): Tracking | null {
    if (!this.trackChanges) return null;
    return { author: TRACK_AUTHOR, nextId: () => (this.lastRevision = Math.max(this.lastRevision + 1, Date.now())) };
  }

  /** Runs one command on both documents, as a single undo step. */
  private act(edit: (trs: Record<LanguageSide, Transaction>, links: SegmentLink[]) => SegmentLink[] | void): boolean {
    const views = this.live();
    if (!views) return false;
    this.sync();
    const trs = { ta: views.ta.state.tr, en: views.en.state.tr };
    const links = edit(trs, this.links.map((l) => ({ ...l })));
    this.group = [];
    for (const side of SIDES) {
      if (trs[side].docChanged) views[side].dispatch(closeHistory(trs[side].setMeta(ALREADY_TRACKED, true)));
    }
    const sides = this.group;
    this.group = null;
    if (links) {
      this.links = links;
      for (const side of SIDES) this.snapshot(side);
      this.version++;
    }
    if (sides.length > 0) this.push({ kind: 'edit', sides });
    this.sync();
    return sides.length > 0;
  }

  /**
   * Lets the app describe an edit as "old segments in, new segments out", and makes the same
   * change in the Word documents. Only fields that differ are written.
   */
  updateBlocks(update: (blocks: AlignedBlock[]) => AlignedBlock[]): boolean {
    let refused = false;
    const done = this.act((trs, links) => {
      const next = new Map(update(this.blocks).map((b) => [b.id, b]));
      const inserted: Partial<Record<LanguageSide, boolean>> = {};
      for (const before of this.blocks) {
        const after = next.get(before.id);
        if (!after || after === before) continue;
        if (after.reviewStatus !== before.reviewStatus || after.reviewNote !== before.reviewNote) {
          this.review[before.id] = { reviewStatus: after.reviewStatus, reviewNote: after.reviewNote };
        }
        const link = links.find((l) => l.id === before.id)!;
        for (const side of SIDES) {
          const was = sideOf(before, side);
          const now = sideOf(after, side);
          if (!link[side]) {
            // No paragraph on this side yet: writing text to it creates one.
            if (!now.text.trim() || after.type === 'table') continue;
            const paraId = createParaId();
            const at = this.insertPosition(trs[side].doc, side, links, links.indexOf(link));
            trs[side].insert(at, buildParagraph(trs[side].doc.type.schema, after.type, now.text, now.formatting, paraId));
            link[side] = paraId;
            delete link.lost;
            inserted[side] = true;
            continue;
          }
          const find = () => readUnits(trs[side].doc).find((u) => u.id === link[side]);
          let unit = find();
          if (!unit) continue;
          if (after.type !== before.type) setUnitType(trs[side], unit.pos, after.type);
          if (now.table && was.table && now.table !== was.table && gridDiffers(was.table, now.table)) {
            const schema = trs[side].doc.type.schema;
            if (!resizeTable(trs[side], unit.pos, now.table, (cell) => blankCopy(cell, schema, createParaId()))) refused = true;
            unit = find();
            if (!unit) continue;
          }
          const patch = formattingDiff(was.formatting, now.formatting);
          if (patch) formatUnit(trs[side], unit.pos, patch);
          if (now.text !== was.text && unit.kind === 'text') {
            setParagraphText(trs[side], unit.pos, now.text, marksFor(trs[side].doc.type.schema, now.formatting), this.tracking());
          }
        }
      }
      return inserted.ta || inserted.en ? links : undefined;
    });
    if (refused) this.host.onError('That table has merged cells, so rows and columns must be changed inside the table.');
    return done;
  }

  /** Where pair number `index` belongs in one document. */
  private insertPosition(doc: PMNode, side: LanguageSide, links: SegmentLink[], index: number): number {
    const units = new Map(readUnits(doc).map((u) => [u.id, u]));
    for (let i = index - 1; i >= 0; i--) {
      const unit = links[i][side] ? units.get(links[i][side]!) : undefined;
      if (unit) return unit.pos + unit.node.nodeSize;
    }
    return 0;
  }

  insertBlock(block: AlignedBlock, afterId: string | null): string | null {
    const found = this.links.findIndex((l) => l.id === afterId);
    const index = found < 0 ? this.links.length : found + 1;
    const link = createLink(null, null);
    this.act((trs, links) => {
      for (const side of SIDES) {
        const { text, formatting, table } = sideOf(block, side);
        const schema = trs[side].doc.type.schema;
        const paraId = createParaId();
        const node = table
          ? buildTable(schema, table, formatting, 9000, paraId)
          : buildParagraph(schema, block.type, text, formatting, paraId);
        trs[side].insert(this.insertPosition(trs[side].doc, side, links, index), node);
        link[side] = (table ? 'T' : '') + paraId;
      }
      link.id = `seg_${link.ta}`;
      links.splice(index, 0, link);
      return links;
    });
    return this.link(link.id) ? link.id : null;
  }

  deleteBlock(blockId: string): void {
    this.act((trs, links) => {
      const link = links.find((l) => l.id === blockId);
      if (!link || links.length <= 1) return;
      const tracking = this.tracking();
      if (tracking && this.unitText(link)) {
        for (const side of SIDES) {
          const unit = readUnits(trs[side].doc).find((u) => u.id === link[side]);
          if (!unit) continue;
          const mark = unit.node.type.schema.marks.deletion;
          trs[side].addMark(unit.pos, unit.pos + unit.node.nodeSize, mark.create({
            revisionId: tracking.nextId(), author: tracking.author, date: new Date().toISOString(),
          }));
        }
        return;
      }
      for (const side of SIDES) {
        const units = readUnits(trs[side].doc);
        const unit = units.find((u) => u.id === link[side]);
        if (!unit) continue;
        if (units.length > 1) trs[side].delete(unit.pos, unit.pos + unit.node.nodeSize);
      }
      this.removed.push({ ...link });
      return links.filter((l) => l !== link);
    });
  }

  private unitText(link: SegmentLink): string {
    return SIDES.map((s) => this.unit(s, link)?.text ?? '').join('').trim();
  }

  moveBlock(blockId: string, direction: 'up' | 'down'): void {
    this.act((trs, links) => {
      const from = links.findIndex((l) => l.id === blockId);
      const to = from + (direction === 'up' ? -1 : 1);
      if (from < 0 || to < 0 || to >= links.length) return;
      const [link] = links.splice(from, 1);
      links.splice(to, 0, link);
      for (const side of SIDES) {
        const unit = readUnits(trs[side].doc).find((u) => u.id === link[side]);
        if (!unit) continue;
        trs[side].delete(unit.pos, unit.pos + unit.node.nodeSize);
        trs[side].insert(this.insertPosition(trs[side].doc, side, links, to), unit.node);
      }
      return links;
    });
  }

  setReview(blockId: string, change: Partial<Review>): void {
    const old = this.review[blockId] ?? { reviewStatus: 'draft' };
    this.review = { ...this.review, [blockId]: { ...old, ...change } };
    if (this.live()) this.publish(false);
  }

  /** Accepts or rejects tracked changes, in one segment or everywhere. */
  resolveTracked(accept: boolean, blockId: string | null): boolean {
    return this.act((trs) => {
      const link = blockId ? this.link(blockId) : undefined;
      if (blockId && !link) return;
      for (const side of SIDES) {
        const unit = link && readUnits(trs[side].doc).find((u) => u.id === link[side]);
        if (link && !unit) continue;
        const from = unit ? unit.pos : 0;
        const to = unit ? unit.pos + unit.node.nodeSize : trs[side].doc.content.size;
        resolveChanges(trs[side], from, to, accept);
      }
    });
  }

  debug() {
    return { links: this.links, docs: this.docs, views: this.views, blocks: this.blocks, undo: this.undoLog, redo: this.redoLog };
  }
}

/** Casual Docs lights its list buttons by list number, which is wrong for most files. The styles read this instead. */
function showListState(view: EditorView, side: LanguageSide): void {
  const { attrs } = view.state.selection.$from.parent;
  // The editor's text layer lives outside the panel, so look the panel up by name.
  const pane = document.querySelector<HTMLElement>(`.docx-pane[data-side='${side}']`);
  if (pane) pane.dataset.list = attrs.numPr?.numId ? (attrs.listIsBullet ? 'bullet' : 'numbered') : 'none';
}

function unitIdAt(state: EditorState): string | null {
  const { $from } = state.selection;
  const index = $from.index(0);
  if (index >= state.doc.childCount) return null;
  return readUnits(state.doc).find((u) => u.node === state.doc.child(index))?.id ?? null;
}

const sideOf = (b: AlignedBlock, side: LanguageSide) =>
  side === 'ta'
    ? { text: b.tamilText, formatting: b.tamilFormatting, table: b.type === 'table' ? b.tamilTable : undefined }
    : { text: b.englishText, formatting: b.englishFormatting, table: b.type === 'table' ? b.englishTable : undefined };

const gridDiffers = (a: TableData, b: TableData) =>
  a.headers.length !== b.headers.length || a.rows.length !== b.rows.length;

function formattingDiff(a: BlockFormatting, b: BlockFormatting): Partial<BlockFormatting> | null {
  if (a === b || areFormattingsEqual(a, b)) return null;
  return Object.fromEntries(
    Object.entries(b).filter(([key, value]) => a[key as keyof BlockFormatting] !== value)
  ) as Partial<BlockFormatting>;
}

function toBlock(id: string, ta: SideInfo | null, en: SideInfo | null, review?: Review): AlignedBlock {
  const lead = (ta ?? en)!;
  const type = lead?.type ?? 'paragraph';
  const blank = createFormattingForType(type);
  const emptyTable = (from?: TableData): TableData | undefined =>
    from && { headers: from.headers.map(() => ''), rows: from.rows.map((r) => r.map(() => '')) };
  return {
    id,
    type,
    tamilText: ta?.text ?? '',
    englishText: en?.text ?? '',
    tamilRichHtml: ta?.html,
    englishRichHtml: en?.html,
    // A missing side borrows the other side's look, so it is not reported as a formatting mismatch.
    tamilFormatting: ta?.formatting ?? en?.formatting ?? blank,
    englishFormatting: en?.formatting ?? ta?.formatting ?? blank,
    ...(type === 'table' && {
      tamilTable: ta?.table ?? emptyTable(en?.table),
      englishTable: en?.table ?? emptyTable(ta?.table),
    }),
    reviewStatus: review?.reviewStatus ?? 'draft',
    reviewNote: review?.reviewNote,
    ...(!ta && { missingSide: 'ta' as const }),
    ...(!en && { missingSide: 'en' as const }),
  };
}

export function useBilingualEditors(session: Session, host: EditorHost): BilingualEditors {
  const [first] = useState(session);
  const editors = useMemo(() => new BilingualEditors(first), [first]);
  const latest = useRef(host);
  latest.current = host;
  if (!editors.host) {
    editors.host = {
      getMeta: () => latest.current.getMeta(),
      setMeta: (m) => latest.current.setMeta(m),
      onBlocks: (b) => latest.current.onBlocks(b),
      onActive: (id, side) => latest.current.onActive(id, side),
      onHistory: (u, r) => latest.current.onHistory(u, r),
      onDirty: () => latest.current.onDirty(),
      onError: (m) => latest.current.onError(m),
    };
  }
  useEffect(() => {
    if (import.meta.env.DEV) Object.assign(window, { __docpar: editors });
  }, [editors]);
  return editors;
}

