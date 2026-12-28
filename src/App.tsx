import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FluentProvider, webDarkTheme, webLightTheme } from '@fluentui/react-components';
import type {
  AIAssistAction,
  AIAssistResult,
  AIAuthMode,
  AIProviderId,
  AlignedBlock,
  BilingualDocument,
  BlockFormatting,
  BlockType,
  LanguageSide,
  PageSettings,
  ProviderStatus,
  ReviewStatus,
  RibbonTabId,
} from './types/document';
import { SAMPLE_DOCUMENTS } from './data/sampleDocuments';
import {
  addSyncedTableColumn,
  addSyncedTableRow,
  applyBlockTypeChange,
  applyFormattingPatch,
  computeDocumentMetrics,
  createAlignedBlock,
  cycleReviewStatus,
  isBlankBlock,
  syncSingleBlockFormatting,
} from './utils/documentSync';
import {
  exportBilingualSideBySideDocx,
  triggerBlobDownload,
} from './utils/docxCodec';
import {
  discoverSystemFontsViaApi,
  extractDocumentFontFamilies,
  mergeAndSortFonts,
  probeCanvasInstalledFonts,
  type FontOption,
} from './utils/systemFonts';
import { useBilingualEditors } from './casual/useBilingualEditors';
import { setEditorTheme } from './casual/hostSetup';
import { saveSession, sessionFromBlocks, type Session } from './casual/sessionStore';
import { BilingualWorkspace } from './components/BilingualWorkspace';
import { StudioTitleBar } from './components/StudioTitleBar';
import { StudioRibbon } from './components/StudioRibbon';
import { NavigationPane } from './components/NavigationPane';
import { AIAssistantPane } from './components/AIAssistantPane';
import { ProviderSettingsDialog } from './components/ProviderSettingsDialog';
import { FileBackstageDialog } from './components/FileBackstageDialog';
import { StudioStatusBar } from './components/StudioStatusBar';

const AUTOSAVE_DELAY_MS = 1200;

// Casual Docs objects to closing after every edit, because it does not know about autosave. Listeners for this
// event run in the order they were added, so this one is added on load, before any editor exists.
let beforeClose: ((event: BeforeUnloadEvent) => void) | null = null;
window.addEventListener('beforeunload', (event) => {
  if (!beforeClose) return;
  event.stopImmediatePropagation();
  beforeClose(event);
});
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

interface AppProps {
  /** The document pair to open at startup. */
  session: Session;
  startupNotice: string | null;
}

export default function App({ session, startupNotice }: AppProps) {
  // `blocks` mirrors the two Word documents in the editors. Change it through `editors`, never directly.
  const [doc, setDoc] = useState<BilingualDocument>({ ...session.meta, blocks: [] });
  const [history, setHistory] = useState({ canUndo: false, canRedo: false });
  const [trackChanges, setTrackChanges] = useState(false);

  const [activeBlockId, setActiveBlockId] = useState<string | null>(null);
  const [activeSide, setActiveSide] = useState<LanguageSide>('ta');
  const [activeTab, setActiveTab] = useState<RibbonTabId>('home');

  const [navPaneOpen, setNavPaneOpen] = useState<boolean>(true);
  const [aiPaneOpen, setAiPaneOpen] = useState<boolean>(true);
  const [darkMode, setDarkMode] = useState<boolean>(false);

  const [fileDialogOpen, setFileDialogOpen] = useState<boolean>(false);
  const [providerDialogOpen, setProviderDialogOpen] = useState<boolean>(false);

  // Multi-Provider AI State
  const [providers, setProviders] = useState<ProviderStatus[]>([]);
  const [loadingProviders, setLoadingProviders] = useState<boolean>(false);
  const [selectedProvider, setSelectedProvider] = useState<AIProviderId>('gemini');
  const [selectedAuthMode, setSelectedAuthMode] = useState<AIAuthMode>('api_key');
  const [selectedModel, setSelectedModel] = useState<string>('gemini-4-hydrogen');

  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiFallbackAvailable, setAiFallbackAvailable] = useState<boolean>(false);
  const [aiResults, setAiResults] = useState<AIAssistResult[]>([]);
  const [lastAiRequest, setLastAiRequest] = useState<{
    action: AIAssistAction;
    customPrompt?: string;
  } | null>(null);

  const [notice, setNotice] = useState<string | null>(startupNotice);

  // System-installed font recognition state
  const [detectedSystemFonts, setDetectedSystemFonts] = useState<FontOption[]>([]);
  const [apiSystemFonts, setApiSystemFonts] = useState<FontOption[]>([]);
  const [scanningSystemFonts, setScanningSystemFonts] = useState<boolean>(false);

  const quickUploadInputRef = useRef<HTMLInputElement | null>(null);
  const quickUploadSideRef = useRef<LanguageSide>('ta');
  const userSelectedEngineRef = useRef<boolean>(false);

  const docRef = useRef(doc);
  docRef.current = doc;
  const saveTimerRef = useRef<number | null>(null);
  const saveFailedRef = useRef(false);
  const savesRunningRef = useRef(0);

  const showNotice = useCallback((message: string) => {
    setNotice(message);
  }, []);

  const scheduleSave = () => {
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => void saveNow(), AUTOSAVE_DELAY_MS);
  };

  const editors = useBilingualEditors(session, {
    getMeta: () => {
      const { blocks: _blocks, ...meta } = docRef.current;
      return meta;
    },
    setMeta: (meta) => {
      docRef.current = { ...docRef.current, ...meta };
      setDoc((prev) => ({ ...prev, ...meta }));
    },
    onBlocks: (blocks) => setDoc((prev) => ({ ...prev, blocks, updatedAt: new Date().toISOString() })),
    onActive: (blockId, side) => {
      setActiveBlockId(blockId);
      setActiveSide(side);
    },
    onHistory: (canUndo, canRedo) => setHistory({ canUndo, canRedo }),
    onDirty: scheduleSave,
    onError: showNotice,
  });
  editors.trackChanges = trackChanges;
  editors.followSelection = doc.pageSettings.syncScroll;

  // Autosave the document pair in this browser
  async function saveNow() {
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;
    if (!editors.settled) return scheduleSave();
    const version = editors.version;
    savesRunningRef.current++;
    try {
      const captured = await editors.capture();
      // Typing continued while the files were being written: they may not match each other.
      if (editors.version !== version || !editors.settled) return scheduleSave();
      await saveSession(captured);
      saveFailedRef.current = false;
    } catch (error) {
      if (!saveFailedRef.current) showNotice(`Autosave failed: ${messageOf(error)} Export your files to keep your work.`);
      saveFailedRef.current = true;
    } finally {
      savesRunningRef.current--;
    }
  }
  const saveNowRef = useRef(saveNow);
  saveNowRef.current = saveNow;

  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === 'hidden' && saveTimerRef.current !== null) void saveNowRef.current();
    };
    const unsaved = () => saveTimerRef.current !== null || savesRunningRef.current > 0;
    let finishing = false;
    // The desktop window stays open just long enough to save, and then closes by itself.
    const saveAndClose = async () => {
      if (finishing) return;
      finishing = true;
      while (unsaved()) {
        if (saveTimerRef.current !== null && savesRunningRef.current === 0) await saveNowRef.current();
        // Always pause: a document that is still loading cannot be saved yet, and needs the time to finish.
        if (unsaved()) await new Promise((done) => window.setTimeout(done, 50));
      }
      finishing = false;
      window.docparDesktop?.readyToClose(!saveFailedRef.current);
    };
    const warn = (event: BeforeUnloadEvent) => {
      if (!unsaved()) return;
      event.preventDefault();
      if (window.docparDesktop) void saveAndClose();
    };
    document.addEventListener('visibilitychange', flush);
    beforeClose = warn;
    return () => {
      document.removeEventListener('visibilitychange', flush);
      beforeClose = null;
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(timer);
  }, [notice]);

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    setEditorTheme(darkMode);
  }, [darkMode]);

  const fetchProviders = useCallback(async (forceRefresh = false) => {
    setLoadingProviders(true);
    try {
      const res = await fetch(
        forceRefresh ? '/api/ai/providers?refresh=1' : '/api/ai/providers'
      );
      if (res.ok) {
        const data = (await res.json()) as { providers: ProviderStatus[] };
        setProviders(data.providers);

        if (!userSelectedEngineRef.current) {
          const hasAnyApiKey = data.providers.some((p) => p.apiKeyConfigured);
          if (!hasAnyApiKey) {
            const readyCli =
              data.providers.find((p) => p.cliInstalled && p.cliAuthenticated) ??
              data.providers.find((p) => p.cliInstalled);
            if (readyCli) {
              const cliModel =
                readyCli.models.find(
                  (m) => m.authMode === 'subscription_cli' || m.authMode === 'both'
                )?.id ?? readyCli.defaultModel;
              setSelectedProvider(readyCli.id);
              setSelectedAuthMode('subscription_cli');
              setSelectedModel(cliModel);
            }
          }
        }
      }
    } catch {
      // keep existing providers list
    } finally {
      setLoadingProviders(false);
    }
  }, []);

  useEffect(() => {
    void fetchProviders();
  }, [fetchProviders]);

  // Automatically recognize installed local system fonts on startup (no permission prompt)
  useEffect(() => {
    let cancelled = false;
    const runProbe = () => {
      if (cancelled) return;
      const found = probeCanvasInstalledFonts();
      setDetectedSystemFonts(found);
    };

    if (document.fonts && document.fonts.ready) {
      void document.fonts.ready.then(runProbe);
    } else {
      runProbe();
    }

    return () => {
      cancelled = true;
    };
  }, []);

  const handleScanSystemFonts = useCallback(async () => {
    setScanningSystemFonts(true);
    try {
      const result = await discoverSystemFontsViaApi();
      if (result.method === 'local-font-access') {
        setApiSystemFonts(result.fonts);
        const tamilCount = result.fonts.filter((f) => f.supportsTamil).length;
        showNotice(
          `Recognized ${result.fonts.length} system installed fonts${
            tamilCount > 0 ? ` (${tamilCount} Tamil-capable)` : ''
          } via OS Font Access.`
        );
      } else {
        setDetectedSystemFonts(result.fonts);
        const tamilCount = result.fonts.filter((f) => f.supportsTamil).length;
        showNotice(
          `Recognized ${result.fonts.length} system installed fonts${
            tamilCount > 0 ? ` (${tamilCount} Tamil-capable)` : ''
          } on this device.`
        );
      }
    } finally {
      setScanningSystemFonts(false);
    }
  }, [showNotice]);

  const availableFonts = useMemo(() => {
    const docFonts = extractDocumentFontFamilies(doc.blocks);
    return mergeAndSortFonts({
      systemApiFonts: apiSystemFonts,
      detectedFonts: detectedSystemFonts,
      documentFonts: docFonts,
    });
  }, [apiSystemFonts, detectedSystemFonts, doc.blocks]);

  // A new list identity rebuilds the editor's font menu, so keep it until the names change.
  const fontKey = availableFonts.map((f) => f.family).join('|');
  const fontFamilies = useMemo(() => fontKey.split('|'), [fontKey]);

  const systemFontCount = useMemo(
    () =>
      availableFonts.filter(
        (f) => f.source === 'system-api' || f.source === 'system-detected'
      ).length,
    [availableFonts]
  );

  /** Title, file names and view settings. Everything else lives in the Word documents. */
  const updateMeta = (patch: Partial<Omit<BilingualDocument, 'blocks'>>) => {
    docRef.current = { ...docRef.current, ...patch };
    setDoc((prev) => ({ ...prev, ...patch }));
    scheduleSave();
  };

  const updateActiveBlock = (change: (block: AlignedBlock) => AlignedBlock) => {
    if (!activeBlock) return;
    editors.updateBlocks((blocks) => blocks.map((b) => (b.id === activeBlock.id ? change(b) : b)));
  };

  const handleUndo = useCallback(() => void editors.undo().catch((e) => showNotice(messageOf(e))), [editors, showNotice]);
  const handleRedo = useCallback(() => void editors.redo().catch((e) => showNotice(messageOf(e))), [editors, showNotice]);

  // Keyboard shortcuts for Undo/Redo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingSurface =
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'INPUT' ||
        Boolean(target?.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (!isEditingSurface) {
          e.preventDefault();
          handleUndo();
        }
      } else if (
        ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') ||
        ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'z')
      ) {
        if (!isEditingSurface) {
          e.preventDefault();
          handleRedo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const metrics = useMemo(() => computeDocumentMetrics(doc), [doc]);

  const activeBlockIndex = useMemo(() => {
    const idx = doc.blocks.findIndex((b) => b.id === activeBlockId);
    return idx >= 0 ? idx : 0;
  }, [doc.blocks, activeBlockId]);

  const activeBlock: AlignedBlock | null = doc.blocks[activeBlockIndex] ?? null;

  const locked = doc.pageSettings.formatSyncLocked;

  const handleUpdateFormatting = (patch: Partial<BlockFormatting>) => {
    if (editors.hasSelection(activeSide)) editors.formatSelection(activeSide, patch);
    else updateActiveBlock((b) => applyFormattingPatch(b, patch, activeSide, locked));
  };

  const handleChangeBlockType = (type: BlockType) =>
    updateActiveBlock((b) => (b.type === 'table' ? b : applyBlockTypeChange(b, type, locked, activeSide)));

  const handleInsertBlock = (type: BlockType) => {
    const id = editors.insertBlock(createAlignedBlock(type), activeBlock?.id ?? null);
    if (!id) return;
    editors.reveal(id, activeSide, type !== 'pageBreak');
    showNotice(`Inserted ${type} in both panels.`);
  };

  const handleDeleteActiveBlock = () => {
    if (!activeBlock || doc.blocks.length <= 1) return;
    const fallback = doc.blocks[activeBlockIndex - 1] ?? doc.blocks[activeBlockIndex + 1];
    editors.deleteBlock(activeBlock.id);
    if (trackChanges) {
      showNotice('Marked the segment as deleted in both panels.');
      return;
    }
    if (fallback) editors.reveal(fallback.id, activeSide);
    showNotice('Deleted aligned segment from both panels.');
  };

  const handleMoveActiveBlock = (dir: 'up' | 'down') => {
    if (activeBlock) editors.moveBlock(activeBlock.id, dir);
  };

  const handleAddTableRow = () => updateActiveBlock(addSyncedTableRow);
  const handleAddTableColumn = () => updateActiveBlock(addSyncedTableColumn);

  const handleUpdatePageSettings = (patch: Partial<PageSettings>) => {
    const next = { ...docRef.current.pageSettings, ...patch };
    if (patch.pageSize === undefined && patch.margins === undefined) {
      updateMeta({ pageSettings: next });
      return;
    }
    editors.setPageLayout(next).catch((e) => showNotice(`Could not change the page layout: ${messageOf(e)}`));
  };

  const handleSyncSingleBlock = (blockId: string, direction: 'ta-to-en' | 'en-to-ta') => {
    editors.updateBlocks((blocks) => blocks.map((b) => (b.id === blockId ? syncSingleBlockFormatting(b, direction) : b)));
    showNotice(
      direction === 'ta-to-en'
        ? 'Synced Tamil formatting to English segment.'
        : 'Synced English formatting to Tamil segment.'
    );
  };

  const handleSyncAllFormatting = (direction: 'ta-to-en' | 'en-to-ta') => {
    editors.updateBlocks((blocks) => blocks.map((b) => syncSingleBlockFormatting(b, direction)));
    showNotice(
      direction === 'ta-to-en'
        ? 'All formatting synced from Tamil to English.'
        : 'All formatting synced from English to Tamil.'
    );
  };

  const handleSetReviewStatus = (status: ReviewStatus) => {
    if (activeBlock) editors.setReview(activeBlock.id, { reviewStatus: status });
  };

  const handleCycleReviewStatus = (blockId: string) => {
    const block = doc.blocks.find((b) => b.id === blockId);
    if (block) editors.setReview(blockId, { reviewStatus: cycleReviewStatus(block.reviewStatus) });
  };

  const handleUpdateReviewNote = (blockId: string, note: string) => editors.setReview(blockId, { reviewNote: note });

  const handleResolveChanges = (accept: boolean, everywhere: boolean) => {
    const changed = editors.resolveTracked(accept, everywhere ? null : (activeBlock?.id ?? null));
    if (!changed) showNotice(everywhere ? 'There are no tracked changes.' : 'This segment has no tracked changes.');
  };

  const handleJumpNextUnreviewed = () => {
    const ordered = [...doc.blocks.slice(activeBlockIndex + 1), ...doc.blocks.slice(0, activeBlockIndex + 1)];
    const nextDraft = ordered.find(
      (b) => !isBlankBlock(b) && (b.reviewStatus === 'draft' || b.reviewStatus === 'flagged')
    );
    if (nextDraft) editors.reveal(nextDraft.id, activeSide);
    else showNotice('All segments have been reviewed or approved.');
  };

  // .docx Import / Export Handlers
  const handleImportDocx = async (file: File, side: LanguageSide) => {
    if (!(await editors.importFile(side, file))) throw new Error('The editor is still busy. Try again in a moment.');
    setAiResults([]);
    showNotice(`Opened ${file.name} in the ${side === 'ta' ? 'Tamil' : 'English'} panel. Undo brings back the previous file.`);
  };

  const handleQuickUploadSide = (side: LanguageSide) => {
    quickUploadSideRef.current = side;
    quickUploadInputRef.current?.click();
  };

  const handleExportSingle = async (side: LanguageSide) => {
    const { files } = await editors.capture();
    const fname = side === 'ta' ? doc.tamilFileName : doc.englishFileName;
    triggerBlobDownload(new Blob([files[side]], { type: DOCX_TYPE }), fname);
    showNotice(`Exported ${fname}`);
  };

  const handleExportBilingual = async () => {
    const blob = await exportBilingualSideBySideDocx(doc);
    const safeTitle = doc.englishFileName.replace(/\.docx$/i, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, '_').replace(/^_|_$/g, '') || 'Bilingual';
    triggerBlobDownload(blob, `${safeTitle}_Parallel_TA_EN.docx`);
    showNotice('Exported side-by-side bilingual .docx file.');
  };

  const openPair = async (next: BilingualDocument, message: string) => {
    try {
      if (!(await editors.replace(await sessionFromBlocks(next)))) return;
      setAiResults([]);
      showNotice(message);
    } catch (e) {
      showNotice(`Could not open the document: ${messageOf(e)}`);
    }
  };

  const handleLoadSample = (sampleId: string) => {
    const found = SAMPLE_DOCUMENTS.find((s) => s.id === sampleId);
    if (found) void openPair(found, `Opened "${found.title}"`);
  };

  const handleCreateBlankPair = () =>
    void openPair(
      {
        id: `doc-${Date.now()}`,
        title: 'Untitled Bilingual Document',
        tamilFileName: 'Document_Tamil.docx',
        englishFileName: 'Document_English.docx',
        updatedAt: new Date().toISOString(),
        pageSettings: {
          margins: 'normal',
          pageSize: 'A4',
          showParagraphMarks: false,
          syncScroll: true,
          syncRowHeights: false,
          formatSyncLocked: true,
          zoom: 100,
        },
        blocks: [
          createAlignedBlock('heading1', 'புதிய தமிழ் ஆவணம்', 'New English Document'),
          createAlignedBlock('paragraph', '', ''),
        ],
      },
      'Created new synchronized bilingual document pair.'
    );

  // AI Assistant Dispatch
  const executeAiAssist = useCallback(
    async (
      action: AIAssistAction,
      customPrompt?: string,
      overrideConfig?: { provider: AIProviderId; authMode: AIAuthMode; model: string }
    ) => {
      setAiPaneOpen(true);
      setAiLoading(true);
      setAiError(null);
      setAiFallbackAvailable(false);
      setLastAiRequest({ action, customPrompt });

      const useProvider = overrideConfig?.provider ?? selectedProvider;
      const useAuth = overrideConfig?.authMode ?? selectedAuthMode;
      const useModel = overrideConfig?.model ?? selectedModel;

      const segmentTamil =
        activeBlock?.type === 'table'
          ? JSON.stringify(activeBlock.tamilTable)
          : activeBlock?.tamilText ?? '';
      const segmentEnglish =
        activeBlock?.type === 'table'
          ? JSON.stringify(activeBlock.englishTable)
          : activeBlock?.englishText ?? '';

      const excerpt = doc.blocks
        .filter((b) => b.type !== 'pageBreak')
        .map((b, i) =>
          b.type === 'table'
            ? `[Seg ${i + 1} Table]\nTA: ${JSON.stringify(b.tamilTable)}\nEN: ${JSON.stringify(b.englishTable)}`
            : `[Seg ${i + 1} ${b.type}]\nTA: ${b.tamilText}\nEN: ${b.englishText}`
        )
        .join('\n---\n');

      try {
        const res = await fetch('/api/ai/assist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: useProvider,
            authMode: useAuth,
            model: useModel,
            action,
            tamilText: segmentTamil,
            englishText: segmentEnglish,
            blockType: activeBlock?.type ?? 'paragraph',
            userPrompt: customPrompt,
            documentExcerpt:
              action === 'terminology_audit' || action === 'custom_chat' ? excerpt : undefined,
          }),
        });

        const data = (await res.json()) as AIAssistResult & {
          error?: string;
          fallbackAvailable?: boolean;
        };

        if (!res.ok) {
          setAiError(data.error || 'AI service returned an error.');
          setAiFallbackAvailable(Boolean(data.fallbackAvailable));
          return;
        }

        setAiResults((prev) => [data, ...prev]);
      } catch (err) {
        setAiError(err instanceof Error ? err.message : 'Unable to reach AI assistant endpoint.');
      } finally {
        setAiLoading(false);
      }
    },
    [activeBlock, doc.blocks, selectedProvider, selectedAuthMode, selectedModel]
  );

  const handleRunWithGeminiFallback = useCallback(() => {
    setSelectedProvider('gemini');
    setSelectedAuthMode('api_key');
    setSelectedModel('gemini-4-hydrogen');
    if (lastAiRequest) {
      void executeAiAssist(lastAiRequest.action, lastAiRequest.customPrompt, {
        provider: 'gemini',
        authMode: 'api_key',
        model: 'gemini-4-hydrogen',
      });
    }
  }, [executeAiAssist, lastAiRequest]);

  const handleApplyAiSuggestion = (side: LanguageSide, text: string) => {
    if (!activeBlock || activeBlock.type === 'table' || activeBlock.type === 'pageBreak') return;
    updateActiveBlock((b) => ({
      ...b,
      ...(side === 'ta' ? { tamilText: text } : { englishText: text }),
      reviewStatus: b.reviewStatus === 'draft' ? 'reviewed' : b.reviewStatus,
    }));
    showNotice(
      `Applied AI suggestion to ${side === 'ta' ? 'Tamil' : 'English'} segment${trackChanges ? ' as a tracked change' : ''}.`
    );
  };

  return (
    <FluentProvider
      theme={darkMode ? webDarkTheme : webLightTheme}
      style={{ height: '100%', display: 'flex', flexDirection: 'column' }}
    >
      <div className="flex flex-col h-full w-full overflow-hidden bg-[#F0F0F0] dark:bg-[#1A1A1A] text-[#242424] dark:text-[#F3F2F1]">
        {/* Hidden direct file upload input for quick paper header buttons */}
        <input
          ref={quickUploadInputRef}
          type="file"
          accept=".docx"
          className="hidden"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try {
              await handleImportDocx(file, quickUploadSideRef.current);
            } catch (err) {
              showNotice(err instanceof Error ? err.message : 'Failed to load .docx file.');
            }
          }}
        />

        {/* Title Bar */}
        <StudioTitleBar
          darkMode={darkMode}
          canUndo={history.canUndo}
          canRedo={history.canRedo}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onOpenFileBackstage={() => setFileDialogOpen(true)}
        />

        {/* Studio Ribbon */}
        <StudioRibbon
          onExportBilingual={() => void handleExportBilingual()}
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          onOpenFileBackstage={() => setFileDialogOpen(true)}
          activeBlock={activeBlock}
          activeSide={activeSide}
          pageSettings={doc.pageSettings}
          metrics={metrics}
          availableFonts={availableFonts}
          scanningSystemFonts={scanningSystemFonts}
          systemFontCount={systemFontCount}
          onScanSystemFonts={() => void handleScanSystemFonts()}
          navPaneOpen={navPaneOpen}
          aiPaneOpen={aiPaneOpen}
          onToggleNavPane={() => setNavPaneOpen((v) => !v)}
          onToggleAiPane={() => setAiPaneOpen((v) => !v)}
          trackChanges={trackChanges}
          onToggleTrackChanges={() => setTrackChanges((v) => !v)}
          onResolveChanges={handleResolveChanges}
          onUpdateFormatting={handleUpdateFormatting}
          onChangeBlockType={handleChangeBlockType}
          onInsertBlock={handleInsertBlock}
          onDeleteActiveBlock={handleDeleteActiveBlock}
          onMoveActiveBlock={handleMoveActiveBlock}
          onAddTableRow={handleAddTableRow}
          onAddTableColumn={handleAddTableColumn}
          onUpdatePageSettings={handleUpdatePageSettings}
          onSyncAllFormatting={handleSyncAllFormatting}
          onSetReviewStatus={handleSetReviewStatus}
          onJumpNextUnreviewed={handleJumpNextUnreviewed}
          onTriggerAiQa={() => void executeAiAssist('qa_check')}
          onToggleDarkMode={() => setDarkMode((v) => !v)}
          darkMode={darkMode}
        />

        {/* Transient Non-Intrusive Feedback Strip */}
        {notice && (
          <div
            role="status"
            aria-live="polite"
            className="no-print px-4 py-1 bg-[#EBF3FC] dark:bg-[#1E3A5F] border-b border-[#C7E0F4] dark:border-[#2B527E] text-xs text-[#103F91] dark:text-[#D0E6FF] flex items-center justify-between shrink-0"
          >
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-xs font-medium hover:underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Main 3-Pane Parallel Document Workspace */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {navPaneOpen && (
            <NavigationPane
              blocks={doc.blocks}
              activeBlockId={activeBlock?.id ?? null}
              onSelectBlock={(blockId) => editors.reveal(blockId, activeSide)}
              onClose={() => setNavPaneOpen(false)}
            />
          )}

          <BilingualWorkspace
            blocks={doc.blocks}
            tamilFileName={doc.tamilFileName}
            englishFileName={doc.englishFileName}
            activeBlockId={activeBlock?.id ?? null}
            pageSettings={doc.pageSettings}
            editors={editors}
            session={session}
            trackChanges={trackChanges}
            fontFamilies={fontFamilies}
            onTrackChangesChange={setTrackChanges}
            onError={showNotice}
            onZoomChange={(zoom) => handleUpdatePageSettings({ zoom })}
            onSyncSingleBlock={handleSyncSingleBlock}
            onCycleReviewStatus={handleCycleReviewStatus}
            onUpdateReviewNote={handleUpdateReviewNote}
            onQuickUploadSide={handleQuickUploadSide}
            onToggleSyncScroll={() =>
              handleUpdatePageSettings({ syncScroll: !doc.pageSettings.syncScroll })
            }
          />

          {aiPaneOpen && (
            <AIAssistantPane
              activeBlock={activeBlock}
              activeSegmentIndex={activeBlockIndex}
              provider={selectedProvider}
              authMode={selectedAuthMode}
              model={selectedModel}
              loading={aiLoading}
              error={aiError}
              fallbackAvailable={aiFallbackAvailable}
              results={aiResults}
              onRunAction={(action, prompt) => void executeAiAssist(action, prompt)}
              onRunWithGeminiFallback={handleRunWithGeminiFallback}
              onApplySuggestion={handleApplyAiSuggestion}
              onOpenProviderSettings={() => setProviderDialogOpen(true)}
              onClose={() => setAiPaneOpen(false)}
            />
          )}
        </div>

        {/* Bottom Status Bar */}
        <StudioStatusBar
          metrics={metrics}
          activeSegmentNumber={activeBlockIndex + 1}
          formatSyncLocked={doc.pageSettings.formatSyncLocked}
          zoom={doc.pageSettings.zoom}
          onZoomChange={(zoom) => handleUpdatePageSettings({ zoom })}
          onSyncAllClick={() =>
            handleSyncAllFormatting(activeSide === 'ta' ? 'ta-to-en' : 'en-to-ta')
          }
        />

        {/* Provider & CLI Login Settings Dialog */}
        <ProviderSettingsDialog
          open={providerDialogOpen}
          providers={providers}
          loadingProviders={loadingProviders}
          selectedProvider={selectedProvider}
          selectedAuthMode={selectedAuthMode}
          selectedModel={selectedModel}
          onSelectConfig={(provider, authMode, model) => {
            userSelectedEngineRef.current = true;
            setSelectedProvider(provider);
            setSelectedAuthMode(authMode);
            setSelectedModel(model);
            setAiError(null);
          }}
          onRefreshProviders={(force) => void fetchProviders(force)}
          onClose={() => setProviderDialogOpen(false)}
        />

        {/* File Open & Export Dialog */}
        <FileBackstageDialog
          open={fileDialogOpen}
          document={doc}
          sampleDocuments={SAMPLE_DOCUMENTS}
          onImportDocx={handleImportDocx}
          onExportSingle={handleExportSingle}
          onExportBilingual={handleExportBilingual}
          onLoadSample={handleLoadSample}
          onCreateBlankPair={handleCreateBlankPair}
          onClose={() => setFileDialogOpen(false)}
        />
      </div>
    </FluentProvider>
  );
}
