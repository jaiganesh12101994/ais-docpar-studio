import type { BlockFormatting, BlockType } from '../types/document';

export interface BlockAnchorMetric {
  id: string;
  top: number;
  height: number;
}

export interface AnchoredScrollParams {
  sourceScrollTop: number;
  sourceMaxScroll: number;
  targetMaxScroll: number;
  sourceAnchors: BlockAnchorMetric[];
  targetAnchors: BlockAnchorMetric[];
}

/**
 * Computes the exact synchronized scrollTop for the paired editor using
 * piecewise linear interpolation over aligned document block anchors.
 *
 * Unlike naive percentage scroll sync, anchor interpolation guarantees that
 * even when Tamil paragraphs wrap taller or shorter than their English
 * counterparts, the exact same paragraph stays aligned at the top of both
 * side-by-side editors throughout the entire scroll range.
 */
export function computeAnchoredScrollTop({
  sourceScrollTop,
  sourceMaxScroll,
  targetMaxScroll,
  sourceAnchors,
  targetAnchors,
}: AnchoredScrollParams): number {
  if (sourceMaxScroll <= 0 || targetMaxScroll <= 0 || sourceScrollTop <= 0) {
    return 0;
  }
  if (sourceScrollTop >= sourceMaxScroll - 1) {
    return targetMaxScroll;
  }

  // Pair anchors by shared block id so structural alignment is exact
  const targetById = new Map<string, BlockAnchorMetric>();
  for (const anchor of targetAnchors) {
    targetById.set(anchor.id, anchor);
  }

  const pairs: Array<{ src: BlockAnchorMetric; dst: BlockAnchorMetric }> = [];
  for (const src of sourceAnchors) {
    const dst = targetById.get(src.id);
    if (dst) {
      pairs.push({ src, dst });
    }
  }

  if (pairs.length === 0) {
    const ratio = Math.min(1, Math.max(0, sourceScrollTop / sourceMaxScroll));
    return Math.round(ratio * targetMaxScroll);
  }

  // Build monotonic control points: (0 -> 0), each block top, and (maxSrc -> maxDst)
  const points: Array<{ srcY: number; dstY: number }> = [{ srcY: 0, dstY: 0 }];

  for (const { src, dst } of pairs) {
    const prev = points[points.length - 1];
    const srcY = Math.max(prev.srcY, Math.min(sourceMaxScroll, src.top));
    const dstY = Math.max(prev.dstY, Math.min(targetMaxScroll, dst.top));
    if (srcY > prev.srcY || dstY > prev.dstY) {
      points.push({ srcY, dstY });
    }
  }

  const last = points[points.length - 1];
  if (last.srcY < sourceMaxScroll) {
    points.push({ srcY: sourceMaxScroll, dstY: targetMaxScroll });
  }

  // Find segment [p0, p1] containing sourceScrollTop
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    if (sourceScrollTop >= p0.srcY && sourceScrollTop <= p1.srcY) {
      const span = p1.srcY - p0.srcY;
      if (span <= 0) return Math.round(p1.dstY);
      const t = (sourceScrollTop - p0.srcY) / span;
      const interpolated = p0.dstY + t * (p1.dstY - p0.dstY);
      return Math.round(Math.min(targetMaxScroll, Math.max(0, interpolated)));
    }
  }

  return targetMaxScroll;
}

/**
 * Measures DOM anchor metrics relative to a scroll container's scrollable content origin.
 */
export function measureContainerAnchors(
  container: HTMLElement,
  selector = '[data-sync-block-id]'
): BlockAnchorMetric[] {
  const containerRect = container.getBoundingClientRect();
  const scrollTop = container.scrollTop;
  const nodes = container.querySelectorAll<HTMLElement>(selector);
  const metrics: BlockAnchorMetric[] = [];

  nodes.forEach((el) => {
    const id = el.dataset.syncBlockId;
    if (!id) return;
    const rect = el.getBoundingClientRect();
    metrics.push({
      id,
      top: Math.max(0, rect.top - containerRect.top + scrollTop),
      height: Math.max(1, rect.height),
    });
  });

  return metrics;
}

export type EditorFormatShortcut =
  | { kind: 'toggleFormat'; key: keyof Pick<BlockFormatting, 'bold' | 'italic' | 'underline'> }
  | { kind: 'setBlockType'; blockType: BlockType };

/**
 * Detects standard document formatting shortcuts pressed while editing inside
 * either the Tamil or English editor panel so formatting stays synced live.
 */
export function detectKeyboardFormatShortcut(input: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}): EditorFormatShortcut | null {
  const mod = input.ctrlKey || input.metaKey;
  if (!mod) return null;

  const k = input.key.toLowerCase();

  if (!input.altKey && !input.shiftKey) {
    if (k === 'b') return { kind: 'toggleFormat', key: 'bold' };
    if (k === 'i') return { kind: 'toggleFormat', key: 'italic' };
    if (k === 'u') return { kind: 'toggleFormat', key: 'underline' };
  }

  if (input.altKey && !input.shiftKey) {
    if (k === '1') return { kind: 'setBlockType', blockType: 'heading1' };
    if (k === '2') return { kind: 'setBlockType', blockType: 'heading2' };
    if (k === '3') return { kind: 'setBlockType', blockType: 'heading3' };
    if (k === '0') return { kind: 'setBlockType', blockType: 'paragraph' };
  }

  return null;
}

/**
 * AutoFormat trigger: typing "# ", "## ", or "### " at the start of a
 * paragraph promotes both the Tamil and English block to the identical heading level.
 */
export function detectAutoFormatHeading(
  text: string,
  currentType: BlockType
): { blockType: BlockType; strippedText: string } | null {
  if (currentType !== 'paragraph') return null;

  if (text.startsWith('### ')) {
    return { blockType: 'heading3', strippedText: text.slice(4) };
  }
  if (text.startsWith('## ')) {
    return { blockType: 'heading2', strippedText: text.slice(3) };
  }
  if (text.startsWith('# ')) {
    return { blockType: 'heading1', strippedText: text.slice(2) };
  }

  return null;
}
