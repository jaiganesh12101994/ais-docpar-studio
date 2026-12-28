import '../casual/hostSetup';
import { DocxEditor, type DocxEditorRef, type EditorMode } from '@casualoffice/docs';
import '@casualoffice/docs/styles.css';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { BilingualEditors } from '../casual/useBilingualEditors';
import type { LanguageSide } from '../types/document';

interface DocxPaneProps {
  side: LanguageSide;
  editors: BilingualEditors;
  /** The file to open first. Later files are loaded through `editors`. */
  file: ArrayBuffer;
  fileName: string;
  scale: number;
  /** Width of the page as shown, in pixels. */
  pageWidth: number;
  mode: EditorMode;
  fontFamilies: string[];
  showMarks: boolean;
  onModeChange: (mode: EditorMode) => void;
  onPageCountChange: (side: LanguageSide, count: number) => void;
  onScroll: (side: LanguageSide, scroller: HTMLElement) => void;
  onError: (message: string) => void;
}

/** Each panel has its own formatting toolbar. The rest of the shell belongs to the app. */
const FEATURES = {
  toolbar: true,
  titleBar: false,
  menuBar: false,
  panelRail: false,
  statusBar: false,
  zoomControl: false,
  printButton: false,
  outline: false,
  ruler: false,
};

/** One language's Word document in its own Casual Docs editor. */
export const DocxPane = React.memo(function DocxPane({
  side, editors, file, fileName, scale, pageWidth, mode, fontFamilies, showMarks,
  onModeChange, onPageCountChange, onScroll, onError,
}: DocxPaneProps) {
  const [firstFile] = useState(() => file.slice(0));
  const [ready, setReady] = useState(false);
  const paneRef = useRef<HTMLDivElement | null>(null);
  const apiRef = useRef<DocxEditorRef | null>(null);
  const attach = useCallback(
    (api: DocxEditorRef | null) => {
      apiRef.current = api;
      editors.refs[side] = api;
    },
    [editors, side]
  );

  useEffect(() => {
    if (ready) apiRef.current?.setZoom(scale);
  }, [ready, scale]);

  // Scroll events do not bubble, but they can be caught on the way down.
  useEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    let held = false;
    let lastInput = 0;
    const input = (event: Event) => {
      lastInput = Date.now();
      if (event.type === 'pointerdown') held = true;
    };
    const release = () => {
      if (held) lastInput = Date.now();
      held = false;
    };
    const listen = (event: Event) => {
      // The editor also scrolls by itself while it lays out pages. Only the user's scrolling is linked.
      if (!held && Date.now() - lastInput > 1000) return;
      const target = event.target as HTMLElement;
      if (target.querySelector?.('.paged-editor__pages')) onScroll(side, target);
    };
    const inputs = ['wheel', 'pointerdown', 'keydown', 'touchmove'];
    for (const type of inputs) pane.addEventListener(type, input, { capture: true, passive: true });
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    pane.addEventListener('scroll', listen, true);
    return () => {
      for (const type of inputs) pane.removeEventListener(type, input, true);
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
      pane.removeEventListener('scroll', listen, true);
    };
  }, [onScroll, side]);

  useEffect(() => {
    if (!ready) return;
    const report = () => onPageCountChange(side, Math.max(1, apiRef.current?.getTotalPages() ?? 1));
    report();
    const timer = window.setInterval(report, 1500);
    return () => window.clearInterval(timer);
  }, [onPageCountChange, ready, side]);

  // The panel's Undo and Redo buttons have to go through the app's shared list of steps.
  useEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    const click = (event: MouseEvent) => {
      const button = (event.target as Element).closest?.('[data-testid="toolbar-undo"], [data-testid="toolbar-redo"]');
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      const direction = button.getAttribute('data-testid') === 'toolbar-undo' ? 'undo' : 'redo';
      void editors.travelSide(direction, side).catch((e) => onError(e instanceof Error ? e.message : String(e)));
    };
    pane.addEventListener('click', click, true);
    return () => pane.removeEventListener('click', click, true);
  }, [editors, onError, side]);

  return (
    <div
      ref={paneRef}
      data-side={side}
      data-testid={side === 'ta' ? 'tamil-editor' : 'english-editor'}
      aria-label={side === 'ta' ? 'Tamil document' : 'English document'}
      className={`docx-pane h-full min-w-0 min-h-0 overflow-hidden relative${showMarks ? ' docx-pane--marks' : ''}`}
      style={{ '--docx-page-width': `${pageWidth}px` } as React.CSSProperties}
    >
      <DocxEditor
        ref={attach}
        documentBuffer={firstFile}
        externalPlugins={editors.plugins[side]}
        chrome="embedded"
        features={FEATURES}
        documentMode={mode}
        onDocumentModeChange={onModeChange}
        fontFamilies={fontFamilies}
        // Version history is stored by name, so the two languages must never share one.
        documentName={`${side}-${fileName}`}
        author="Reviewer"
        initialZoom={scale}
        onReady={() => {
          setReady(true);
          editors.markReady(side);
        }}
        onError={(e) => onError(`${side === 'ta' ? 'Tamil' : 'English'} document: ${e.message}`)}
      />
    </div>
  );
});
