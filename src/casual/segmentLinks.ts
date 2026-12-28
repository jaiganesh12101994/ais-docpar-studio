import type { LanguageSide } from '../types/document';

/** Snapshot of one top-level paragraph or table in one editor. */
export interface Para {
  id: string;
  text: string;
  kind: 'text' | 'table' | 'box';
}

/** One Tamil/English pair. A side is null when that language has no matching paragraph. */
export interface SegmentLink {
  /** Stable id of the pair. Review status and notes are stored against it. */
  id: string;
  ta: string | null;
  en: string | null;
  /** Last id seen on a side that is now null, so undo can reconnect the pair. */
  lost?: Partial<Record<LanguageSide, string>>;
}

/** Change to make in the opposite editor. Text there is never deleted, only blank paragraphs. */
export type MirrorOp =
  | { kind: 'insert'; newId: string; sourceId: string; anchorId: string; place: 'before' | 'after' }
  | { kind: 'removeBlank'; id: string };

export interface ReconcileResult {
  links: SegmentLink[];
  /** Removed pairs, kept so that undo brings back the same pair and its review status. */
  removed: SegmentLink[];
  ops: MirrorOp[];
}

export interface ReconcileOptions {
  /** Paragraphs the opposite editor has right now. One undo can remove a pair from both at once. */
  oppositeIds?: ReadonlySet<string>;
  newId?: () => string;
  removed?: readonly SegmentLink[];
  /** False pairs new paragraphs without adding blank ones to the other document. */
  mirror?: boolean;
}

export const otherSide = (side: LanguageSide): LanguageSide => (side === 'ta' ? 'en' : 'ta');

const isBlank = (text: string) => text.trim().length === 0;

/** Word paragraph ids are 8 hex digits, and must be below 0x80000000. */
export function createParaId(): string {
  const value = 1 + Math.floor(Math.random() * 0x7ffffffe);
  return value.toString(16).toUpperCase().padStart(8, '0');
}

export function createLink(ta: string | null, en: string | null): SegmentLink {
  return { id: `seg_${ta ?? en}`, ta, en };
}

/**
 * Pairs two separately written files in reading order. Blank spacer lines and tables rarely
 * match one to one between files, so they must not push every later pair out of step.
 */
export function linkByPosition(ta: readonly Para[], en: readonly Para[]): SegmentLink[] {
  const links: SegmentLink[] = [];
  const spacer = (p: Para) => p.kind === 'text' && isBlank(p.text);
  let i = 0;
  let j = 0;
  while (i < ta.length || j < en.length) {
    const a = ta[i];
    const b = en[j];
    if (!a || !b) {
      links.push(createLink(a?.id ?? null, b?.id ?? null));
      i++;
      j++;
      continue;
    }
    // A blank line facing text pairs with it only if that side has nothing else left to offer.
    const restBlankA = spacer(a) && !spacer(b) && ta.slice(i).some((p) => !spacer(p));
    const restBlankB = spacer(b) && !spacer(a) && en.slice(j).some((p) => !spacer(p));
    const tableAheadInB = a.kind === 'table' && b.kind !== 'table' && en.slice(j).some((p) => p.kind === 'table');
    const tableAheadInA = b.kind === 'table' && a.kind !== 'table' && ta.slice(i).some((p) => p.kind === 'table');
    if (restBlankA || tableAheadInA) {
      links.push(createLink(a.id, null));
      i++;
    } else if (restBlankB || tableAheadInB) {
      links.push(createLink(null, b.id));
      j++;
    } else if ((a.kind === 'table') !== (b.kind === 'table')) {
      // A table with no counterpart anywhere stands alone.
      if (a.kind === 'table') links.push(createLink(ta[i++].id, null));
      else links.push(createLink(null, en[j++].id));
    } else {
      links.push(createLink(a.id, b.id));
      i++;
      j++;
    }
  }
  return links;
}

/** Puts the pairs back in Tamil reading order after paragraphs were moved. */
export function orderLinks(links: readonly SegmentLink[], ta: readonly Para[]): SegmentLink[] {
  const rank = new Map(ta.map((p, i) => [p.id, i]));
  let last = -1;
  let ordered = true;
  for (const link of links) {
    if (!link.ta) continue;
    const at = rank.get(link.ta) ?? -1;
    if (at < last) ordered = false;
    last = at;
  }
  if (ordered) return links as SegmentLink[];
  // English-only pairs stay behind the pair they already followed.
  const groups: { at: number; links: SegmentLink[] }[] = [{ at: -1, links: [] }];
  for (const link of links) {
    if (link.ta) groups.push({ at: rank.get(link.ta) ?? -1, links: [link] });
    else groups[groups.length - 1].links.push(link);
  }
  return groups.sort((a, b) => a.at - b.at).flatMap((g) => g.links);
}

/**
 * Updates the links after `side` was edited, and lists what the opposite editor needs.
 * It only compares ids, so reconciling an unchanged document yields no ops. That is
 * what stops the two editors from triggering each other endlessly.
 */
export function reconcileLinks(
  links: readonly SegmentLink[],
  side: LanguageSide,
  prev: readonly Para[],
  now: readonly Para[],
  opposite: readonly Para[],
  { newId = createParaId, removed = [], mirror = true, oppositeIds }: ReconcileOptions = {}
): ReconcileResult {
  const other = otherSide(side);
  const next: SegmentLink[] = links.map((l) => ({ ...l, lost: l.lost && { ...l.lost } }));
  const graves = [...removed];
  const ops: MirrorOp[] = [];
  const prevText = new Map(prev.map((p) => [p.id, p.text]));
  const nowIds = new Set(now.map((p) => p.id));
  const oppositeById = new Map(opposite.map((p) => [p.id, p]));
  const linked = () => new Set(next.map((l) => l[side]));

  // Enter at the start of a paragraph leaves the old id on the new blank line and moves
  // the text to a new id. The link has to follow the text.
  const leadingBlank = new Set<string>();
  const known = linked();
  now.forEach((p, i) => {
    const following = now[i + 1];
    const before = prevText.get(p.id);
    if (!following || !before || isBlank(before) || p.text !== '') return;
    if (known.has(following.id) || following.text !== before) return;
    const link = next.find((l) => l[side] === p.id);
    if (!link) return;
    link[side] = following.id;
    leadingBlank.add(p.id);
  });

  // Removed paragraphs: drop the pair if the other side is blank, else keep it visible as a gap.
  for (let i = next.length - 1; i >= 0; i--) {
    const link = next[i];
    const id = link[side];
    if (!id || nowIds.has(id)) continue;
    if (link[other] && oppositeIds && !oppositeIds.has(link[other]!)) {
      graves.push({ id: link.id, ta: link.ta, en: link.en });
      next.splice(i, 1);
      continue;
    }
    const counterpart = link[other] ? oppositeById.get(link[other]!) : undefined;
    const blank = counterpart?.kind === 'text' && isBlank(counterpart.text) && opposite.length > 1;
    if (counterpart && !blank) {
      link[side] = null;
      link.lost = { ...link.lost, [side]: id };
      continue;
    }
    if (counterpart) ops.push({ kind: 'removeBlank', id: counterpart.id });
    // A blank line removed here is recreated on undo, so its id is not worth remembering.
    const lost = link[other] ? null : (link.lost?.[other] ?? null);
    graves.push({ id: link.id, ta: side === 'ta' ? id : lost, en: side === 'en' ? id : lost });
    next.splice(i, 1);
  }

  // Added paragraphs, in document order.
  const present = linked();
  now.forEach((p, i) => {
    if (present.has(p.id)) return;
    present.add(p.id);

    const restored = next.find((l) => l[side] === null && l.lost?.[side] === p.id);
    if (restored) {
      restored[side] = p.id;
      delete restored.lost;
      return;
    }

    const previousId = i > 0 ? now[i - 1].id : null;
    const at = previousId ? next.findIndex((l) => l[side] === previousId) + 1 : 0;

    const graveIndex = graves.findIndex((l) => l[side] === p.id);
    const grave = graveIndex >= 0 ? graves.splice(graveIndex, 1)[0] : null;
    if (grave?.[other]) {
      // Deleted from both languages at once: the other half comes back by the same undo.
      const back: SegmentLink = { id: grave.id, ta: null, en: null, lost: { [other]: grave[other]! } };
      back[side] = p.id;
      next.splice(at, 0, back);
      return;
    }

    const gap = next[at];
    if (gap && gap[side] === null && !gap.lost?.[side] && !leadingBlank.has(p.id) && !grave) {
      gap[side] = p.id;
      delete gap.lost;
      return;
    }

    const created = createLink(side === 'ta' ? p.id : null, side === 'en' ? p.id : null);
    if (grave) created.id = grave.id;
    while (next.some((l) => l.id === created.id)) created.id += '_';
    const beforeId = next.slice(0, at).reverse().find((l) => l[other])?.[other];
    const anchorId = beforeId ?? next.slice(at).find((l) => l[other])?.[other];
    if (mirror && anchorId) {
      const prefix = p.kind === 'text' ? '' : p.id[0];
      const mirrored = prefix + newId();
      created[other] = mirrored;
      ops.push({ kind: 'insert', newId: mirrored, sourceId: p.id, anchorId, place: beforeId ? 'after' : 'before' });
    }
    next.splice(at, 0, created);
  });

  return { links: next, removed: graves, ops };
}
