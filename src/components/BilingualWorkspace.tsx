import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  Tooltip,
} from '@fluentui/react-components';
import {
  ArrowLeft16Regular,
  ArrowRight16Regular,
  ArrowSync16Regular,
  CheckmarkCircle16Regular,
  Circle16Regular,
  DocumentArrowUp16Regular,
  Eye16Regular,
  Warning16Regular,
} from '@fluentui/react-icons';
import type {
  AlignedBlock,
  LanguageSide,
  PageSettings,
  ReviewStatus,
} from '../types/document';
import { getFormattingDriftFields, isBlockFormatSynced } from '../utils/documentSync';
import { getPageGeometry } from '../utils/pageLayout';
import type { EditorMode } from '@casualoffice/docs';
import type { Session } from '../casual/sessionStore';
import type { BilingualEditors } from '../casual/useBilingualEditors';
import { wheelPixels, zoomByWheel } from '../utils/zoom';
import { DocxPane } from './DocxPane';

interface BilingualWorkspaceProps {
  blocks: AlignedBlock[];
  tamilFileName: string;
  englishFileName: string;
  activeBlockId: string | null;
  pageSettings: PageSettings;
  editors: BilingualEditors;
  session: Session;
  trackChanges: boolean;
  fontFamilies: string[];
  onTrackChangesChange: (on: boolean) => void;
  onError: (message: string) => void;
  onZoomChange: (zoom: number) => void;
  onSyncSingleBlock: (blockId: string, direction: 'ta-to-en' | 'en-to-ta') => void;
  onCycleReviewStatus: (blockId: string) => void;
  onUpdateReviewNote: (blockId: string, note: string) => void;
  onQuickUploadSide: (side: LanguageSide) => void;
  onToggleSyncScroll: () => void;
}

const REVIEW_META: Record<
  ReviewStatus,
  { label: string; colorClass: string; icon: React.ReactNode }
> = {
  draft: {
    label: 'Draft',
    colorClass: 'text-[#8A8886] dark:text-[#969492]',
    icon: <Circle16Regular />,
  },
  reviewed: {
    label: 'Reviewed',
    colorClass: 'text-[#185ABD] dark:text-[#6CB4FF]',
    icon: <Eye16Regular />,
  },
  approved: {
    label: 'Approved',
    colorClass: 'text-[#107C10] dark:text-[#6CCB5F]',
    icon: <CheckmarkCircle16Regular />,
  },
  flagged: {
    label: 'Flagged',
    colorClass: 'text-[#D97706] dark:text-[#FBBF24]',
    icon: <Warning16Regular />,
  },
};

interface ZoomAnchor {
  scroller: HTMLElement;
  pages: Element;
  /** Screen position to hold, and the place in the pages that belongs there. */
  x: number;
  y: number;
  across: number;
  down: number;
  /** Page width when last looked at. */
  width: number;
}

/** Casual Docs scrolls an element of its own, which has no name to look it up by. */
function findScroller(pane: HTMLElement | null): HTMLElement | null {
  let el = pane?.querySelector<HTMLElement>('.paged-editor__pages') ?? null;
  while (el && el !== pane && !/auto|scroll/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
  return el === pane ? null : el;
}

export const BilingualWorkspace: React.FC<BilingualWorkspaceProps> = ({
  blocks,
  tamilFileName,
  englishFileName,
  activeBlockId,
  pageSettings,
  editors,
  session,
  trackChanges,
  fontFamilies,
  onTrackChangesChange,
  onError,
  onZoomChange,
  onSyncSingleBlock,
  onCycleReviewStatus,
  onUpdateReviewNote,
  onQuickUploadSide,
  onToggleSyncScroll,
}) => {
  const leftScrollRef = useRef<HTMLDivElement | null>(null);
  const rightScrollRef = useRef<HTMLDivElement | null>(null);
  const scrollersRef = useRef<Partial<Record<LanguageSide, HTMLElement>>>({});

  const activeScrollDriverRef = useRef<LanguageSide | null>(null);
  const releaseDriverTimerRef = useRef<number | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const [paneWidths, setPaneWidths] = useState<{ ta: number; en: number }>({
    ta: 600,
    en: 600,
  });
  const [pageCounts, setPageCounts] = useState<{ ta: number; en: number }>({
    ta: 1,
    en: 1,
  });

  const pageGeometry = useMemo(
    () => getPageGeometry(pageSettings.pageSize, pageSettings.margins),
    [pageSettings.pageSize, pageSettings.margins]
  );

  const getEffectiveScale = useCallback(
    (side: LanguageSide) => {
      const availableW = Math.max(280, paneWidths[side] - 36);
      const fitScale = Math.min(1, availableW / pageGeometry.widthPx);
      return Number((fitScale * (pageSettings.zoom / 100)).toFixed(3));
    },
    [pageGeometry.widthPx, pageSettings.zoom, paneWidths]
  );

  const leftScale = getEffectiveScale('ta');
  const rightScale = getEffectiveScale('en');

  useEffect(() => {
    return () => {
      if (releaseDriverTimerRef.current !== null) {
        window.clearTimeout(releaseDriverTimerRef.current);
      }
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  // Measure split-screen pane widths so A4/Letter canvas sheets auto-fit cleanly
  useEffect(() => {
    const leftVp = leftScrollRef.current;
    const rightVp = rightScrollRef.current;
    if (!leftVp && !rightVp) return;

    const updateWidths = () => {
      const taW = leftVp?.clientWidth ?? 600;
      const enW = rightVp?.clientWidth ?? 600;
      setPaneWidths((prev) =>
        Math.abs(prev.ta - taW) < 2 && Math.abs(prev.en - enW) < 2
          ? prev
          : { ta: taW, en: enW }
      );
    };
    updateWidths();

    const ro = new ResizeObserver(updateWidths);
    if (leftVp) ro.observe(leftVp);
    if (rightVp) ro.observe(rightVp);
    return () => ro.disconnect();
  }, []);

  const handlePageCountChange = useCallback((side: LanguageSide, count: number) => {
    setPageCounts((prev) =>
      prev[side] === count ? prev : { ...prev, [side]: count }
    );
  }, []);

  const handleDualScroll = useCallback(
    (source: LanguageSide, srcEl: HTMLElement) => {
      scrollersRef.current[source] = srcEl;
      // Moves the editors make themselves, such as following the cursor, are not the user's scrolling.
      if (!pageSettings.syncScroll || Date.now() < editors.scrollingUntil) return;

      if (activeScrollDriverRef.current && activeScrollDriverRef.current !== source) {
        return;
      }

      const other = source === 'ta' ? 'en' : 'ta';
      const dstEl =
        scrollersRef.current[other] ??
        findScroller((other === 'ta' ? leftScrollRef : rightScrollRef).current);
      if (!dstEl) return;

      activeScrollDriverRef.current = source;
      if (releaseDriverTimerRef.current !== null) {
        window.clearTimeout(releaseDriverTimerRef.current);
      }

      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
      }

      rafIdRef.current = window.requestAnimationFrame(() => {
        const srcMax = Math.max(1, srcEl.scrollHeight - srcEl.clientHeight);
        const dstMax = Math.max(0, dstEl.scrollHeight - dstEl.clientHeight);
        const ratio = Math.min(1, Math.max(0, srcEl.scrollTop / srcMax));
        const nextTop = ratio * dstMax;
        if (Math.abs(dstEl.scrollTop - nextTop) >= 1) {
          dstEl.scrollTop = nextTop;
        }
        releaseDriverTimerRef.current = window.setTimeout(() => {
          activeScrollDriverRef.current = null;
        }, 80);
      });
    },
    [editors, pageSettings.syncScroll]
  );

  // Ctrl + wheel zooms the documents, never the app itself. Alt or Shift + wheel moves sideways.
  const zoomRef = useRef(pageSettings.zoom);
  if (Math.round(zoomRef.current) !== pageSettings.zoom) zoomRef.current = pageSettings.zoom;
  const zoomFrameRef = useRef<number | null>(null);
  const holdRef = useRef<{ points: ZoomAnchor[]; stillFrames: number; frame: number } | null>(null);
  const stopHolding = () => {
    if (holdRef.current) window.cancelAnimationFrame(holdRef.current.frame);
    holdRef.current = null;
  };
  // Drawing a new size takes a varying time, so this runs until the pages have kept their size for a while.
  const holdStep = () => {
    const holding = holdRef.current;
    if (!holding) return;
    editors.scrollingUntil = Date.now() + 200;
    holding.stillFrames += 1;
    for (const point of holding.points) {
      const page = point.pages.getBoundingClientRect();
      if (Math.abs(page.width - point.width) > 0.5) holding.stillFrames = 0;
      point.width = page.width;
      point.scroller.scrollLeft += page.left + point.across * page.width - point.x;
      point.scroller.scrollTop += page.top + point.down * page.height - point.y;
    }
    if (holding.stillFrames > 20) holdRef.current = null;
    else holding.frame = window.requestAnimationFrame(holdStep);
  };
  const wheelRef = useRef<(event: WheelEvent) => void>(() => {});
  wheelRef.current = (event) => {
    const zooming = event.ctrlKey || event.metaKey;
    if (!zooming && !event.altKey && !event.shiftKey) {
      stopHolding();
      return;
    }
    const target = event.target as Node;
    const panes = [leftScrollRef.current, rightScrollRef.current];
    const over = panes.find((pane) => pane?.contains(target));
    if (zooming) event.preventDefault();
    if (!over) return;
    event.preventDefault();
    event.stopPropagation();
    const pixels = wheelPixels(event);

    if (zooming) {
      // Keep the spot under the pointer in place, and the same spot of the other panel.
      const box = over.getBoundingClientRect();
      const points = panes.flatMap((pane) => {
        const scroller = findScroller(pane);
        const pages = pane?.querySelector('.paged-editor__pages');
        if (!pane || !scroller || !pages) return [];
        const own = pane.getBoundingClientRect();
        const x = own.left + (event.clientX - box.left);
        const y = own.top + (event.clientY - box.top);
        const page = pages.getBoundingClientRect();
        return [{ scroller, pages, x, y, width: page.width, across: (x - page.left) / page.width, down: (y - page.top) / page.height }];
      });
      const holding = holdRef.current;
      if (!holding) {
        holdRef.current = { points, stillFrames: 0, frame: window.requestAnimationFrame(holdStep) };
      } else {
        // While the last step is still being drawn, the spot measured before it is the right one.
        if (points.some((p, k) => holding.points[k]?.x !== p.x || holding.points[k]?.y !== p.y)) holding.points = points;
        holding.stillFrames = 0;
      }
      zoomRef.current = zoomByWheel(zoomRef.current, pixels);
      zoomFrameRef.current ??= window.requestAnimationFrame(() => {
        zoomFrameRef.current = null;
        onZoomChange(Math.round(zoomRef.current));
      });
      return;
    }

    stopHolding();
    const scroller = findScroller(over);
    if (!scroller) return;
    scroller.scrollLeft += pixels;
    if (!pageSettings.syncScroll) return;
    const other = findScroller(panes.find((pane) => pane !== over) ?? null);
    const range = scroller.scrollWidth - scroller.clientWidth;
    if (other && range > 0) other.scrollLeft = (scroller.scrollLeft / range) * (other.scrollWidth - other.clientWidth);
  };

  useEffect(() => {
    let altWheel = false;
    const wheel = (event: WheelEvent) => {
      if (event.altKey) altWheel = true;
      wheelRef.current(event);
    };
    // Releasing Alt would otherwise move the focus to the browser's menu.
    const keyup = (event: KeyboardEvent) => {
      if (event.key === 'Alt' && altWheel) event.preventDefault();
      if (event.key === 'Alt') altWheel = false;
    };
    window.addEventListener('wheel', wheel, { capture: true, passive: false });
    window.addEventListener('keyup', keyup, true);
    window.addEventListener('pointerdown', stopHolding, true);
    return () => {
      window.removeEventListener('wheel', wheel, true);
      window.removeEventListener('keyup', keyup, true);
      window.removeEventListener('pointerdown', stopHolding, true);
      stopHolding();
      if (zoomFrameRef.current !== null) window.cancelAnimationFrame(zoomFrameRef.current);
      zoomFrameRef.current = null;
    };
  }, []);

  const mode: EditorMode = trackChanges ? 'suggesting' : 'editing';
  const handleModeChange = useCallback(
    (next: EditorMode) => onTrackChangesChange(next === 'suggesting'),
    [onTrackChangesChange]
  );
  const missingLabel = (side: LanguageSide) => (side === 'ta' ? 'Tamil' : 'English');

  const activeBlockIndex = useMemo(() => {
    const idx = blocks.findIndex((b) => b.id === activeBlockId);
    return idx >= 0 ? idx : 0;
  }, [blocks, activeBlockId]);

  const activeBlock = blocks[activeBlockIndex] ?? null;
  const activeSynced = activeBlock ? isBlockFormatSynced(activeBlock) : true;
  const activeDriftFields = activeBlock && !activeSynced ? getFormattingDriftFields(activeBlock) : [];
  const activeReviewInfo = activeBlock ? REVIEW_META[activeBlock.reviewStatus] : null;

  return (
    <main
      className="flex-1 min-w-0 flex flex-col bg-[#E6E6E6] dark:bg-[#161616] overflow-hidden"
      aria-label="Parallel Split Screen Document Editor"
    >
      {/* Document Pair Sub-Header Bar */}
      <div className="no-print grid grid-cols-[1fr_auto_1fr] items-center gap-2 bg-[#FAF9F8] dark:bg-[#222222] border-b border-[#E1DFDD] dark:border-[#3D3D3D] px-4 h-9 text-xs shrink-0">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-semibold text-[#185ABD] dark:text-[#6CB4FF] whitespace-nowrap">
              தமிழ் (Source)
            </span>
            <span aria-hidden="true" className="text-[#A19F9D]">
              ·
            </span>
            <span className="text-[#605E5C] dark:text-[#B3B0AD] truncate">{tamilFileName}</span>
            <span className="hidden xl:inline text-[11px] text-[#797775] dark:text-[#8A8886] whitespace-nowrap tabular-nums">
              ({pageCounts.ta} {pageCounts.ta === 1 ? 'page' : 'pages'} · {pageSettings.pageSize})
            </span>
          </div>
          <Tooltip content="Import Tamil document (.docx)" relationship="label">
            <Button
              size="small"
              appearance="subtle"
              icon={<DocumentArrowUp16Regular />}
              onClick={() => onQuickUploadSide('ta')}
              aria-label="Load Tamil DOCX"
              className="whitespace-nowrap shrink-0"
            >
              Open .docx
            </Button>
          </Tooltip>
        </div>

        <Tooltip
          content={
            pageSettings.syncScroll
              ? 'Synchronized scrolling active (click to toggle)'
              : 'Independent scrolling (click to enable synced scrolling)'
          }
          relationship="label"
        >
          <button
            type="button"
            onClick={onToggleSyncScroll}
            aria-label={
              pageSettings.syncScroll ? 'Disable Synchronized Scroll' : 'Enable Synchronized Scroll'
            }
            aria-pressed={pageSettings.syncScroll}
            className={`px-2 py-0.5 rounded-[4px] text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              pageSettings.syncScroll
                ? 'bg-[#EBF3FC] dark:bg-[#1E3A5F] text-[#103F91] dark:text-[#98C8FF]'
                : 'text-[#605E5C] dark:text-[#A19F9D] hover:bg-[#EDEBE9] dark:hover:bg-[#323232]'
            }`}
          >
            <ArrowSync16Regular />
            <span>{pageSettings.syncScroll ? 'Scroll Sync' : 'Free Scroll'}</span>
          </button>
        </Tooltip>

        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-semibold text-[#185ABD] dark:text-[#6CB4FF] whitespace-nowrap">
              English (Translated)
            </span>
            <span aria-hidden="true" className="text-[#A19F9D]">
              ·
            </span>
            <span className="text-[#605E5C] dark:text-[#B3B0AD] truncate">{englishFileName}</span>
            <span className="hidden xl:inline text-[11px] text-[#797775] dark:text-[#8A8886] whitespace-nowrap tabular-nums">
              ({pageCounts.en} {pageCounts.en === 1 ? 'page' : 'pages'} · {pageSettings.pageSize})
            </span>
          </div>
          <Tooltip content="Import English document (.docx)" relationship="label">
            <Button
              size="small"
              appearance="subtle"
              icon={<DocumentArrowUp16Regular />}
              onClick={() => onQuickUploadSide('en')}
              aria-label="Load English DOCX"
              className="whitespace-nowrap shrink-0"
            >
              Open .docx
            </Button>
          </Tooltip>
        </div>
      </div>

      {/* Active Segment Review & Parity Strip */}
      {activeBlock && activeBlock.type !== 'pageBreak' && (
        <div className="no-print px-4 py-1 bg-[#F3F2F1] dark:bg-[#202020] border-b border-[#E1DFDD] dark:border-[#383838] flex items-center justify-between gap-3 text-[11px] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="font-mono font-semibold text-[#242424] dark:text-[#E1DFDD] whitespace-nowrap">
              Segment #{activeBlockIndex + 1} ({activeBlock.type})
            </span>
            {activeReviewInfo && (
              <button
                type="button"
                onClick={() => onCycleReviewStatus(activeBlock.id)}
                className={`flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer ${activeReviewInfo.colorClass}`}
                title="Click to cycle review status"
              >
                {activeReviewInfo.icon}
                <span>{activeReviewInfo.label}</span>
              </button>
            )}
            {activeBlock.missingSide && (
              <span className="px-1.5 py-0.5 rounded-[4px] bg-[#FFF4CE] dark:bg-[#3A3118] text-[#7A5B00] dark:text-[#FCE19C] whitespace-nowrap">
                No matching {missingLabel(activeBlock.missingSide)} paragraph
              </span>
            )}
            {!activeSynced && (
              <Menu>
                <MenuTrigger disableButtonEnhancement>
                  <button
                    type="button"
                    className="flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] bg-[#FDE7E9] dark:bg-[#442726] text-[#C50F1F] dark:text-[#FF99A4] cursor-pointer"
                  >
                    <Warning16Regular />
                    <span>Drift: {activeDriftFields.join(', ')} — Fix</span>
                  </button>
                </MenuTrigger>
                <MenuPopover>
                  <MenuList>
                    <MenuItem
                      icon={<ArrowRight16Regular />}
                      onClick={() => onSyncSingleBlock(activeBlock.id, 'ta-to-en')}
                    >
                      Sync Format Tamil → English
                    </MenuItem>
                    <MenuItem
                      icon={<ArrowLeft16Regular />}
                      onClick={() => onSyncSingleBlock(activeBlock.id, 'en-to-ta')}
                    >
                      Sync Format English → Tamil
                    </MenuItem>
                  </MenuList>
                </MenuPopover>
              </Menu>
            )}
          </div>

          {(activeBlock.reviewStatus === 'flagged' || activeBlock.reviewNote) && (
            <div className="flex items-center gap-1.5 flex-1 max-w-md bg-[#FFF4CE] dark:bg-[#3A3118] px-2 py-0.5 rounded-[4px] border border-[#E1C874] dark:border-[#635325] text-[#433519] dark:text-[#FCE19C]">
              <Warning16Regular className="shrink-0" />
              <input
                type="text"
                value={activeBlock.reviewNote ?? ''}
                onChange={(e) => onUpdateReviewNote(activeBlock.id, e.target.value)}
                placeholder="Reviewer note..."
                aria-label="Reviewer note for active segment"
                className="flex-1 bg-transparent outline-none text-[11px] placeholder-[#8A6D2F] dark:placeholder-[#BFA668]"
              />
            </div>
          )}
        </div>
      )}

      {/* The two Word documents */}
      <div className="flex-1 grid grid-cols-2 gap-3 px-3 py-3 overflow-hidden min-h-0">
        {(['ta', 'en'] as const).map((side) => (
          <div key={side} ref={side === 'ta' ? leftScrollRef : rightScrollRef} className="min-w-0 min-h-0 h-full">
            <DocxPane
              side={side}
              editors={editors}
              file={session.files[side]}
              fileName={side === 'ta' ? tamilFileName : englishFileName}
              scale={side === 'ta' ? leftScale : rightScale}
              pageWidth={Math.floor(pageGeometry.widthPx * (side === 'ta' ? leftScale : rightScale))}
              mode={mode}
              fontFamilies={fontFamilies}
              showMarks={pageSettings.showParagraphMarks}
              onModeChange={handleModeChange}
              onPageCountChange={handlePageCountChange}
              onScroll={handleDualScroll}
              onError={onError}
            />
          </div>
        ))}
      </div>
    </main>
  );
};
