import type { PageSettings } from '../types/document';

export interface PageGeometry {
  pageSize: 'A4' | 'Letter';
  widthPx: number;
  heightPx: number;
  marginTopPx: number;
  marginBottomPx: number;
  marginLeftPx: number;
  marginRightPx: number;
  contentHeightPx: number;
  contentWidthPx: number;
  pageGapPx: number;
  interPageJumpPx: number;
  label: string;
}

export const PAGE_GAP_PX = 22;

/**
 * Standard 96 DPI MS Word page dimensions:
 * - A4 (210mm x 297mm) -> 794px x 1123px
 * - Letter (8.5in x 11in) -> 816px x 1056px
 */
export function getPageGeometry(
  pageSize: PageSettings['pageSize'],
  margins: PageSettings['margins']
): PageGeometry {
  const widthPx = pageSize === 'Letter' ? 816 : 794;
  const heightPx = pageSize === 'Letter' ? 1056 : 1123;
  const label = pageSize === 'Letter' ? 'Letter (8.5 × 11 in)' : 'A4 (210 × 297 mm)';

  const marginTopPx = margins === 'narrow' ? 56 : margins === 'wide' ? 96 : 80;
  const marginBottomPx = margins === 'narrow' ? 56 : margins === 'wide' ? 96 : 80;
  const marginLeftPx = margins === 'narrow' ? 48 : margins === 'wide' ? 96 : 72;
  const marginRightPx = margins === 'narrow' ? 48 : margins === 'wide' ? 96 : 72;

  return {
    pageSize,
    widthPx,
    heightPx,
    marginTopPx,
    marginBottomPx,
    marginLeftPx,
    marginRightPx,
    contentHeightPx: heightPx - marginTopPx - marginBottomPx,
    contentWidthPx: widthPx - marginLeftPx - marginRightPx,
    pageGapPx: PAGE_GAP_PX,
    interPageJumpPx: marginBottomPx + PAGE_GAP_PX + marginTopPx,
    label,
  };
}

export interface MeasuredPageBlock {
  blockId: string;
  heightPx: number;
  marginBottomPx: number;
  isExplicitPageBreak?: boolean;
}

export interface PaginationResult {
  pageCount: number;
  spacers: Record<string, number>;
  blockPageMap: Record<string, number>;
}

/**
 * Computes non-collapsing margin-top spacers (in px) so blocks flow cleanly
 * across discrete A4 / Letter pages without colliding with page margins or gaps.
 */
export function computePageSpacers(
  measuredBlocks: readonly MeasuredPageBlock[],
  geometry: Pick<PageGeometry, 'contentHeightPx' | 'interPageJumpPx'>
): PaginationResult {
  const { contentHeightPx, interPageJumpPx } = geometry;
  const spacers: Record<string, number> = {};
  const blockPageMap: Record<string, number> = {};

  let pageIndex = 0;
  let yOnPage = 0;
  let pendingSpacer = 0;

  for (const block of measuredBlocks) {
    if (pendingSpacer > 0) {
      spacers[block.blockId] = pendingSpacer;
      pendingSpacer = 0;
    }

    if (block.isExplicitPageBreak) {
      if (yOnPage > 0 && yOnPage + block.heightPx > contentHeightPx) {
        const wrapSpacer = Math.max(0, contentHeightPx - yOnPage + interPageJumpPx);
        spacers[block.blockId] = (spacers[block.blockId] ?? 0) + wrapSpacer;
        pageIndex += 1;
        yOnPage = 0;
      }

      blockPageMap[block.blockId] = pageIndex + 1;
      const usedAfterBreak = yOnPage + block.heightPx + block.marginBottomPx;
      pendingSpacer = Math.max(0, contentHeightPx - usedAfterBreak + interPageJumpPx);
      pageIndex += 1;
      yOnPage = 0;
      continue;
    }

    if (yOnPage > 0 && yOnPage + block.heightPx > contentHeightPx) {
      const overflowSpacer = Math.max(0, contentHeightPx - yOnPage + interPageJumpPx);
      spacers[block.blockId] = (spacers[block.blockId] ?? 0) + overflowSpacer;
      pageIndex += 1;
      yOnPage = 0;
    }

    blockPageMap[block.blockId] = pageIndex + 1;
    yOnPage += block.heightPx + block.marginBottomPx;

    if (yOnPage > contentHeightPx && block.heightPx > contentHeightPx) {
      const pitch = contentHeightPx + interPageJumpPx;
      const extraPages = Math.floor(yOnPage / pitch);
      pageIndex += extraPages;
      const remainder = yOnPage - extraPages * pitch;
      if (remainder > contentHeightPx) {
        // The tall block's bottom landed inside the page margin/gap; push next block to top of next page
        pendingSpacer = Math.max(0, pitch - remainder);
        pageIndex += 1;
        yOnPage = 0;
      } else {
        yOnPage = remainder;
      }
    }
  }

  return {
    pageCount: Math.max(1, pageIndex + 1),
    spacers,
    blockPageMap,
  };
}
