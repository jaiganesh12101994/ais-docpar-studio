import React from 'react';
import {
  Button,
  Divider,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  Tab,
  TabList,
  ToggleButton,
  Tooltip,
} from '@fluentui/react-components';
import {
  Add20Regular,
  ArrowDown20Regular,
  ArrowSync20Regular,
  ArrowUp20Regular,
  CheckmarkCircle20Regular,
  Comment20Regular,
  Delete20Regular,
  Desktop20Regular,
  DocumentPageBreak20Regular,
  FolderOpen20Regular,
  Highlight20Regular,
  LockClosed20Regular,
  LockOpen20Regular,
  PanelLeft20Regular,
  PanelRight20Regular,
  Sparkle20Regular,
  Table20Regular,
  TextAlignCenter20Regular,
  TextAlignJustify20Regular,
  TextAlignLeft20Regular,
  TextAlignRight20Regular,
  TextBold20Regular,
  TextBulletListLtr20Regular,
  TextColor20Regular,
  TextIndentDecreaseLtr20Regular,
  TextIndentIncreaseLtr20Regular,
  TextItalic20Regular,
  TextNumberListLtr20Regular,
  TextQuote20Regular,
  TextStrikethrough20Regular,
  TextUnderline20Regular,
  Warning20Regular,
  DocumentArrowDown20Regular,
  WeatherMoon20Regular,
  WeatherSunny20Regular,
} from '@fluentui/react-icons';
import type {
  AlignedBlock,
  BlockFormatting,
  BlockType,
  DocumentMetrics,
  LanguageSide,
  PageSettings,
  ReviewStatus,
  RibbonTabId,
  TextAlign,
} from '../types/document';

import { groupFontOptions, type FontOption } from '../utils/systemFonts';

interface StudioRibbonProps {
  onExportBilingual: () => void;
  activeTab: RibbonTabId;
  onSelectTab: (tab: RibbonTabId) => void;
  onOpenFileBackstage: () => void;
  activeBlock: AlignedBlock | null;
  activeSide: LanguageSide;
  pageSettings: PageSettings;
  metrics: DocumentMetrics;
  availableFonts: FontOption[];
  scanningSystemFonts: boolean;
  systemFontCount: number;
  onScanSystemFonts: () => void;
  navPaneOpen: boolean;
  aiPaneOpen: boolean;
  onToggleNavPane: () => void;
  onToggleAiPane: () => void;
  trackChanges: boolean;
  onToggleTrackChanges: () => void;
  onResolveChanges: (accept: boolean, everywhere: boolean) => void;
  onUpdateFormatting: (patch: Partial<BlockFormatting>) => void;
  onChangeBlockType: (type: BlockType) => void;
  onInsertBlock: (type: BlockType) => void;
  onDeleteActiveBlock: () => void;
  onMoveActiveBlock: (dir: 'up' | 'down') => void;
  onAddTableRow: () => void;
  onAddTableColumn: () => void;
  onUpdatePageSettings: (patch: Partial<PageSettings>) => void;
  onSyncAllFormatting: (dir: 'ta-to-en' | 'en-to-ta') => void;
  onSetReviewStatus: (status: ReviewStatus) => void;
  onJumpNextUnreviewed: () => void;
  onTriggerAiQa: () => void;
  onToggleDarkMode: () => void;
  darkMode: boolean;
}

const FONT_SIZES = [9, 10, 11, 12, 14, 15, 16, 18, 20, 24, 28];

const TEXT_COLORS = [
  { label: 'Automatic (Black)', value: '#1F2328' },
  { label: 'Primary Blue', value: '#185ABD' },
  { label: 'Navy Heading', value: '#103F91' },
  { label: 'Forest Green', value: '#0F5132' },
  { label: 'Crimson Alert', value: '#A4262C' },
  { label: 'Deep Purple', value: '#5C2D91' },
  { label: 'Muted Slate', value: '#605E5C' },
];

const HIGHLIGHT_COLORS = [
  { label: 'No Highlight', value: 'none' },
  { label: 'Soft Yellow', value: '#FFF4CE' },
  { label: 'Soft Green', value: '#DFF6DD' },
  { label: 'Soft Blue', value: '#DEECF9' },
  { label: 'Soft Rose', value: '#FDE7E9' },
  { label: 'Callout Tint', value: '#F3F6FC' },
];

export const StudioRibbon: React.FC<StudioRibbonProps> = ({
  activeTab,
  onSelectTab,
  onOpenFileBackstage,
  activeBlock,
  activeSide,
  pageSettings,
  metrics,
  availableFonts,
  scanningSystemFonts,
  systemFontCount,
  onScanSystemFonts,
  navPaneOpen,
  aiPaneOpen,
  onToggleNavPane,
  onToggleAiPane,
  onExportBilingual,
  trackChanges,
  onToggleTrackChanges,
  onResolveChanges,
  onUpdateFormatting,
  onChangeBlockType,
  onInsertBlock,
  onDeleteActiveBlock,
  onMoveActiveBlock,
  onAddTableRow,
  onAddTableColumn,
  onUpdatePageSettings,
  onSyncAllFormatting,
  onSetReviewStatus,
  onJumpNextUnreviewed,
  onTriggerAiQa,
  onToggleDarkMode,
  darkMode,
}) => {
  const fmt: BlockFormatting | null = activeBlock
    ? activeSide === 'ta'
      ? activeBlock.tamilFormatting
      : activeBlock.englishFormatting
    : null;

  const groupedFonts = React.useMemo(() => groupFontOptions(availableFonts), [availableFonts]);
  const activeFontInList = fmt
    ? availableFonts.some((f) => f.family.toLowerCase() === fmt.fontFamily.toLowerCase())
    : true;
  const activeFontValue = fmt
    ? availableFonts.find((f) => f.family.toLowerCase() === fmt.fontFamily.toLowerCase())?.family ??
      fmt.fontFamily
    : 'Segoe UI';

  const isTable = activeBlock?.type === 'table';

  const setAlign = (align: TextAlign) => onUpdateFormatting({ align });

  return (
    <div className="no-print bg-[#F3F2F1] dark:bg-[#242424] border-b border-[#E1DFDD] dark:border-[#3D3D3D] shrink-0 select-none">
      {/* Ribbon Tab Strip */}
      <div className="flex items-center justify-between px-3 pt-1 gap-4">
        <div className="flex items-center gap-1 min-w-0">
          <Button
            appearance="subtle"
            size="small"
            onClick={onOpenFileBackstage}
            className="whitespace-nowrap shrink-0 font-semibold"
            style={{ color: darkMode ? '#6CB4FF' : '#185ABD' }}
          >
            File
          </Button>

          <TabList
            selectedValue={activeTab}
            onTabSelect={(_, data) => onSelectTab(data.value as RibbonTabId)}
            size="small"
            aria-label="Ribbon tabs"
          >
            <Tab value="home">Home</Tab>
            <Tab value="insert">Insert</Tab>
            <Tab value="layout">Layout</Tab>
            <Tab value="review">Review</Tab>
            <Tab value="view">View</Tab>
          </TabList>
        </div>

        {/* Clean Unboxed Status Metadata */}
        <div className="hidden md:flex items-center gap-2 ml-auto text-xs text-[#605E5C] dark:text-[#A19F9D] whitespace-nowrap shrink-0 tabular-nums">
          <span>
            Editing: <strong className="font-semibold text-[#242424] dark:text-white">{activeSide === 'ta' ? 'Tamil (தமிழ்)' : 'English'}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Format Parity:{' '}
            <strong
              className={
                metrics.driftedSegments === 0
                  ? 'font-semibold text-[#107C10] dark:text-[#6CCB5F]'
                  : 'font-semibold text-[#C50F1F] dark:text-[#FF99A4]'
              }
            >
              {metrics.parityPercentage}%
            </strong>
          </span>
          {metrics.driftedSegments > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onSyncAllFormatting(activeSide === 'ta' ? 'ta-to-en' : 'en-to-ta')}
                className="text-xs font-medium text-[#185ABD] dark:text-[#6CB4FF] hover:underline cursor-pointer"
              >
                Sync {metrics.driftedSegments} drifted
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <Tooltip content="Toggle AI Review Assistant" relationship="label">
            <ToggleButton
              appearance="subtle"
              size="small"
              icon={<Sparkle20Regular />}
              checked={aiPaneOpen}
              onClick={onToggleAiPane}
              aria-label="Toggle AI Assistant"
              className="whitespace-nowrap"
            >
              AI Assistant
            </ToggleButton>
          </Tooltip>
          <Tooltip content={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'} relationship="label">
            <Button
              appearance="subtle"
              size="small"
              icon={darkMode ? <WeatherSunny20Regular /> : <WeatherMoon20Regular />}
              onClick={onToggleDarkMode}
              aria-label={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            />
          </Tooltip>
          <Button
            appearance="primary"
            size="small"
            icon={<DocumentArrowDown20Regular />}
            onClick={onExportBilingual}
            aria-label="Export Bilingual DOCX"
            className="whitespace-nowrap"
          >
            Export .docx
          </Button>
        </div>
      </div>

      {/* Elevated Fluent 2 Ribbon Card */}
      <div className="mx-2.5 mb-2 mt-1 px-2.5 py-1.5 bg-white dark:bg-[#292929] border border-[#E1DFDD] dark:border-[#3D3D3D] rounded-[6px] shadow-[0_1px_2px_rgba(0,0,0,0.04)] overflow-x-auto">
        {activeTab === 'home' && (
          <div className="flex items-center gap-2 min-w-max">
            {/* Sync Lock Group */}
            <div className="flex items-center gap-1 pr-2 border-r border-[#EDEBE9] dark:border-[#3D3D3D]">
              <Tooltip
                content="Keep formatting synchronized across Tamil and English panels"
                relationship="label"
              >
                <ToggleButton
                  size="small"
                  checked={pageSettings.formatSyncLocked}
                  appearance={pageSettings.formatSyncLocked ? 'primary' : 'subtle'}
                  icon={
                    pageSettings.formatSyncLocked ? (
                      <LockClosed20Regular />
                    ) : (
                      <LockOpen20Regular />
                    )
                  }
                  onClick={() =>
                    onUpdatePageSettings({
                      formatSyncLocked: !pageSettings.formatSyncLocked,
                    })
                  }
                  className="whitespace-nowrap shrink-0"
                >
                  {pageSettings.formatSyncLocked ? 'Sync On' : 'Sync Off'}
                </ToggleButton>
              </Tooltip>

              {metrics.driftedSegments > 0 && (
                <Tooltip content="Sync all formatting from active language to paired panel" relationship="label">
                  <Button
                    size="small"
                    appearance="subtle"
                    icon={<ArrowSync20Regular />}
                    onClick={() =>
                      onSyncAllFormatting(activeSide === 'ta' ? 'ta-to-en' : 'en-to-ta')
                    }
                    className="whitespace-nowrap shrink-0"
                  >
                    Sync All
                  </Button>
                </Tooltip>
              )}
            </div>

            {/* Font Controls */}
            <div className="flex items-center gap-1 pr-2 border-r border-[#EDEBE9] dark:border-[#3D3D3D]">
              <select
                aria-label="Font family"
                value={activeFontValue}
                disabled={!fmt}
                onChange={(e) => onUpdateFormatting({ fontFamily: e.target.value })}
                style={
                  fmt
                    ? { fontFamily: `"${fmt.fontFamily}", "Noto Sans Tamil", "Segoe UI", sans-serif` }
                    : undefined
                }
                className="h-7 max-w-[172px] px-2 text-xs rounded-[4px] border border-[#D1D1D1] dark:border-[#4A4A4A] bg-white dark:bg-[#1F1F1F] text-[#242424] dark:text-[#F3F2F1] focus:outline-none focus:border-[#185ABD] truncate"
              >
                {fmt && !activeFontInList && (
                  <option value={fmt.fontFamily}>{fmt.fontFamily} (Document)</option>
                )}
                {groupedFonts.systemTamil.length > 0 && (
                  <optgroup label={`System Installed — Tamil (${groupedFonts.systemTamil.length})`}>
                    {groupedFonts.systemTamil.map((font) => (
                      <option key={font.family} value={font.family}>
                        {font.family}
                      </option>
                    ))}
                  </optgroup>
                )}
                {groupedFonts.systemGeneral.length > 0 && (
                  <optgroup label={`System Installed (${groupedFonts.systemGeneral.length})`}>
                    {groupedFonts.systemGeneral.map((font) => (
                      <option key={font.family} value={font.family}>
                        {font.family}
                      </option>
                    ))}
                  </optgroup>
                )}
                {groupedFonts.other.length > 0 && (
                  <optgroup label="Document & Web Fonts">
                    {groupedFonts.other.map((font) => (
                      <option key={font.family} value={font.family}>
                        {font.family}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>

              <Tooltip
                content={
                  systemFontCount > 0
                    ? `Scan system installed fonts (${systemFontCount} recognized)`
                    : 'Scan and recognize system installed fonts'
                }
                relationship="label"
              >
                <Button
                  size="small"
                  appearance="subtle"
                  icon={<Desktop20Regular />}
                  disabled={scanningSystemFonts}
                  onClick={onScanSystemFonts}
                  aria-label="Detect system installed fonts"
                />
              </Tooltip>

              <select
                aria-label="Font size"
                value={fmt?.fontSize ?? 11}
                disabled={!fmt}
                onChange={(e) => onUpdateFormatting({ fontSize: Number(e.target.value) })}
                className="h-7 w-14 px-1.5 text-xs tabular-nums rounded-[4px] border border-[#D1D1D1] dark:border-[#4A4A4A] bg-white dark:bg-[#1F1F1F] text-[#242424] dark:text-[#F3F2F1] focus:outline-none focus:border-[#185ABD]"
              >
                {FONT_SIZES.map((sz) => (
                  <option key={sz} value={sz}>
                    {sz}
                  </option>
                ))}
              </select>

              <Tooltip content="Bold" relationship="label">
                <ToggleButton
                  size="small"
                  appearance="subtle"
                  icon={<TextBold20Regular />}
                  checked={Boolean(fmt?.bold)}
                  disabled={!fmt}
                  aria-label="Bold"
                  onClick={() => onUpdateFormatting({ bold: !fmt?.bold })}
                />
              </Tooltip>

              <Tooltip content="Italic" relationship="label">
                <ToggleButton
                  size="small"
                  appearance="subtle"
                  icon={<TextItalic20Regular />}
                  checked={Boolean(fmt?.italic)}
                  disabled={!fmt}
                  aria-label="Italic"
                  onClick={() => onUpdateFormatting({ italic: !fmt?.italic })}
                />
              </Tooltip>

              <Tooltip content="Underline" relationship="label">
                <ToggleButton
                  size="small"
                  appearance="subtle"
                  icon={<TextUnderline20Regular />}
                  checked={Boolean(fmt?.underline)}
                  disabled={!fmt}
                  aria-label="Underline"
                  onClick={() => onUpdateFormatting({ underline: !fmt?.underline })}
                />
              </Tooltip>

              <Tooltip content="Strikethrough" relationship="label">
                <ToggleButton
                  size="small"
                  appearance="subtle"
                  icon={<TextStrikethrough20Regular />}
                  checked={Boolean(fmt?.strikethrough)}
                  disabled={!fmt}
                  aria-label="Strikethrough"
                  onClick={() => onUpdateFormatting({ strikethrough: !fmt?.strikethrough })}
                />
              </Tooltip>

              {/* Font Color Menu */}
              <Menu>
                <MenuTrigger disableButtonEnhancement>
                  <Tooltip content="Font Color" relationship="label">
                    <Button
                      size="small"
                      appearance="subtle"
                      icon={<TextColor20Regular />}
                      disabled={!fmt}
                      aria-label="Font Color"
                    />
                  </Tooltip>
                </MenuTrigger>
                <MenuPopover>
                  <MenuList>
                    {TEXT_COLORS.map((c) => (
                      <MenuItem
                        key={c.value}
                        onClick={() => onUpdateFormatting({ color: c.value })}
                      >
                        <span className="flex items-center gap-2 text-xs">
                          <span
                            className="w-3.5 h-3.5 rounded-xs border border-black/15 shrink-0"
                            style={{ backgroundColor: c.value }}
                          />
                          {c.label}
                        </span>
                      </MenuItem>
                    ))}
                  </MenuList>
                </MenuPopover>
              </Menu>

              {/* Highlight Color Menu */}
              <Menu>
                <MenuTrigger disableButtonEnhancement>
                  <Tooltip content="Text Highlight Color" relationship="label">
                    <Button
                      size="small"
                      appearance="subtle"
                      icon={<Highlight20Regular />}
                      disabled={!fmt}
                      aria-label="Text Highlight Color"
                    />
                  </Tooltip>
                </MenuTrigger>
                <MenuPopover>
                  <MenuList>
                    {HIGHLIGHT_COLORS.map((c) => (
                      <MenuItem
                        key={c.value}
                        onClick={() => onUpdateFormatting({ highlight: c.value })}
                      >
                        <span className="flex items-center gap-2 text-xs">
                          <span
                            className="w-3.5 h-3.5 rounded-xs border border-black/15 shrink-0"
                            style={{
                              backgroundColor: c.value === 'none' ? 'transparent' : c.value,
                            }}
                          />
                          {c.label}
                        </span>
                      </MenuItem>
                    ))}
                  </MenuList>
                </MenuPopover>
              </Menu>
            </div>

            {/* Paragraph Alignment & Lists */}
            <div className="flex items-center gap-0.5 pr-2 border-r border-[#EDEBE9] dark:border-[#3D3D3D]">
              <Tooltip content="Align Left" relationship="label">
                <ToggleButton
                  size="small"
                  appearance="subtle"
                  icon={<TextAlignLeft20Regular />}
                  checked={fmt?.align === 'left'}
                  disabled={!fmt}
                  aria-label="Align Left"
                  onClick={() => setAlign('left')}
                />
              </Tooltip>
              <Tooltip content="Center" relationship="label">
                <ToggleButton
                  size="small"
                  appearance="subtle"
                  icon={<TextAlignCenter20Regular />}
                  checked={fmt?.align === 'center'}
                  disabled={!fmt}
                  aria-label="Align Center"
                  onClick={() => setAlign('center')}
                />
              </Tooltip>
              <Tooltip content="Align Right" relationship="label">
                <ToggleButton
                  size="small"
                  appearance="subtle"
                  icon={<TextAlignRight20Regular />}
                  checked={fmt?.align === 'right'}
                  disabled={!fmt}
                  aria-label="Align Right"
                  onClick={() => setAlign('right')}
                />
              </Tooltip>
              <Tooltip content="Justify" relationship="label">
                <ToggleButton
                  size="small"
                  appearance="subtle"
                  icon={<TextAlignJustify20Regular />}
                  checked={fmt?.align === 'justify'}
                  disabled={!fmt}
                  aria-label="Justify"
                  onClick={() => setAlign('justify')}
                />
              </Tooltip>

              <Divider vertical style={{ height: 18, marginInline: 4 }} />

              <Tooltip content="Bulleted List" relationship="label">
                <ToggleButton
                  size="small"
                  appearance="subtle"
                  icon={<TextBulletListLtr20Regular />}
                  checked={activeBlock?.type === 'bulletList'}
                  disabled={!activeBlock}
                  aria-label="Bulleted List"
                  onClick={() =>
                    onChangeBlockType(
                      activeBlock?.type === 'bulletList' ? 'paragraph' : 'bulletList'
                    )
                  }
                />
              </Tooltip>
              <Tooltip content="Numbered List" relationship="label">
                <ToggleButton
                  size="small"
                  appearance="subtle"
                  icon={<TextNumberListLtr20Regular />}
                  checked={activeBlock?.type === 'numberedList'}
                  disabled={!activeBlock}
                  aria-label="Numbered List"
                  onClick={() =>
                    onChangeBlockType(
                      activeBlock?.type === 'numberedList' ? 'paragraph' : 'numberedList'
                    )
                  }
                />
              </Tooltip>
              <Tooltip content="Decrease Indent" relationship="label">
                <Button
                  size="small"
                  appearance="subtle"
                  icon={<TextIndentDecreaseLtr20Regular />}
                  disabled={!fmt || fmt.indentLevel <= 0}
                  aria-label="Decrease Indent"
                  onClick={() =>
                    fmt && onUpdateFormatting({ indentLevel: Math.max(0, fmt.indentLevel - 1) })
                  }
                />
              </Tooltip>
              <Tooltip content="Increase Indent" relationship="label">
                <Button
                  size="small"
                  appearance="subtle"
                  icon={<TextIndentIncreaseLtr20Regular />}
                  disabled={!fmt || fmt.indentLevel >= 3}
                  aria-label="Increase Indent"
                  onClick={() =>
                    fmt && onUpdateFormatting({ indentLevel: Math.min(3, fmt.indentLevel + 1) })
                  }
                />
              </Tooltip>
            </div>

            {/* Document Style Gallery */}
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'paragraph', label: 'Normal' },
                  { id: 'heading1', label: 'Heading 1' },
                  { id: 'heading2', label: 'Heading 2' },
                  { id: 'heading3', label: 'Heading 3' },
                  { id: 'quote', label: 'Quote' },
                ] as { id: BlockType; label: string }[]
              ).map((style) => {
                const isSelected = activeBlock?.type === style.id;
                return (
                  <button
                    key={style.id}
                    type="button"
                    disabled={!activeBlock}
                    onClick={() => onChangeBlockType(style.id)}
                    className={`px-2.5 py-1 text-xs rounded-[4px] border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isSelected
                        ? 'border-[#185ABD] bg-[#EBF3FC] text-[#103F91] dark:bg-[#1E3A5F] dark:text-[#98C8FF] font-semibold'
                        : 'border-[#E1DFDD] dark:border-[#3D3D3D] text-[#323130] dark:text-[#E1DFDD] hover:bg-[#F3F2F1] dark:hover:bg-[#333333]'
                    }`}
                  >
                    {style.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === 'insert' && (
          <div className="flex items-center gap-1.5 min-w-max">
            <Button
              size="small"
              appearance="subtle"
              icon={<Add20Regular />}
              onClick={() => onInsertBlock('paragraph')}
              className="whitespace-nowrap shrink-0"
            >
              Aligned Paragraph
            </Button>
            <Button
              size="small"
              appearance="subtle"
              icon={<Add20Regular />}
              onClick={() => onInsertBlock('heading2')}
              className="whitespace-nowrap shrink-0"
            >
              Section Heading
            </Button>
            <Button
              size="small"
              appearance="subtle"
              icon={<TextBulletListLtr20Regular />}
              onClick={() => onInsertBlock('bulletList')}
              className="whitespace-nowrap shrink-0"
            >
              Bullet Item
            </Button>
            <Button
              size="small"
              appearance="subtle"
              icon={<TextQuote20Regular />}
              onClick={() => onInsertBlock('quote')}
              className="whitespace-nowrap shrink-0"
            >
              Callout Quote
            </Button>
            <Button
              size="small"
              appearance="subtle"
              icon={<Table20Regular />}
              onClick={() => onInsertBlock('table')}
              className="whitespace-nowrap shrink-0"
            >
              Synced Table
            </Button>
            <Button
              size="small"
              appearance="subtle"
              icon={<DocumentPageBreak20Regular />}
              onClick={() => onInsertBlock('pageBreak')}
              className="whitespace-nowrap shrink-0"
            >
              Page Break
            </Button>

            {isTable && (
              <>
                <Divider vertical style={{ height: 18, marginInline: 4 }} />
                <Button
                  size="small"
                  appearance="subtle"
                  onClick={onAddTableRow}
                  className="whitespace-nowrap shrink-0"
                >
                  + Synced Row
                </Button>
                <Button
                  size="small"
                  appearance="subtle"
                  onClick={onAddTableColumn}
                  className="whitespace-nowrap shrink-0"
                >
                  + Synced Column
                </Button>
              </>
            )}

            <Divider vertical style={{ height: 18, marginInline: 4 }} />

            <Button
              size="small"
              appearance="subtle"
              icon={<ArrowUp20Regular />}
              disabled={!activeBlock}
              onClick={() => onMoveActiveBlock('up')}
              className="whitespace-nowrap shrink-0"
            >
              Move Up
            </Button>
            <Button
              size="small"
              appearance="subtle"
              icon={<ArrowDown20Regular />}
              disabled={!activeBlock}
              onClick={() => onMoveActiveBlock('down')}
              className="whitespace-nowrap shrink-0"
            >
              Move Down
            </Button>
            <Button
              size="small"
              appearance="subtle"
              icon={<Delete20Regular />}
              disabled={!activeBlock}
              onClick={onDeleteActiveBlock}
              className="whitespace-nowrap shrink-0"
            >
              Delete Segment
            </Button>
          </div>
        )}

        {activeTab === 'layout' && (
          <div className="flex items-center gap-3 min-w-max">
            <div className="flex items-center gap-1.5">
              <span className="text-xs text-[#605E5C] dark:text-[#A19F9D]">Margins:</span>
              {(['narrow', 'normal', 'wide'] as const).map((m) => (
                <ToggleButton
                  key={m}
                  size="small"
                  appearance="subtle"
                  checked={pageSettings.margins === m}
                  onClick={() => onUpdatePageSettings({ margins: m })}
                  className="capitalize whitespace-nowrap shrink-0"
                >
                  {m}
                </ToggleButton>
              ))}
            </div>

            <Divider vertical style={{ height: 18 }} />

            <div className="flex items-center gap-1.5">
              <span className="text-xs text-[#605E5C] dark:text-[#A19F9D]">Size:</span>
              {(['A4', 'Letter'] as const).map((sz) => (
                <ToggleButton
                  key={sz}
                  size="small"
                  appearance="subtle"
                  checked={pageSettings.pageSize === sz}
                  onClick={() => onUpdatePageSettings({ pageSize: sz })}
                  className="whitespace-nowrap shrink-0"
                >
                  {sz}
                </ToggleButton>
              ))}
            </div>

            <Divider vertical style={{ height: 18 }} />

            <div className="flex items-center gap-1.5">
              <label
                htmlFor="line-height-select"
                className="text-xs text-[#605E5C] dark:text-[#A19F9D]"
              >
                Line Spacing:
              </label>
              <select
                id="line-height-select"
                value={fmt?.lineHeight ?? 1.55}
                disabled={!fmt}
                onChange={(e) => onUpdateFormatting({ lineHeight: Number(e.target.value) })}
                className="h-7 px-2 text-xs tabular-nums rounded-[4px] border border-[#D1D1D1] dark:border-[#4A4A4A] bg-white dark:bg-[#1F1F1F] text-[#242424] dark:text-[#F3F2F1]"
              >
                <option value={1.15}>1.15</option>
                <option value={1.35}>1.35</option>
                <option value={1.55}>1.55</option>
                <option value={1.75}>1.75</option>
                <option value={2.0}>2.0</option>
              </select>
            </div>

            <Divider vertical style={{ height: 18 }} />

            <ToggleButton
              size="small"
              appearance="subtle"
              checked={pageSettings.syncRowHeights}
              onClick={() =>
                onUpdatePageSettings({ syncRowHeights: !pageSettings.syncRowHeights })
              }
              className="whitespace-nowrap shrink-0"
            >
              Row-Aligned Split
            </ToggleButton>

            <ToggleButton
              size="small"
              appearance="subtle"
              checked={pageSettings.syncScroll}
              onClick={() => onUpdatePageSettings({ syncScroll: !pageSettings.syncScroll })}
              className="whitespace-nowrap shrink-0"
            >
              Sync Scroll
            </ToggleButton>
          </div>
        )}

        {activeTab === 'review' && (
          <div className="flex items-center gap-2 min-w-max">
            <ToggleButton
              size="small"
              appearance="subtle"
              checked={trackChanges}
              onClick={onToggleTrackChanges}
              className="whitespace-nowrap shrink-0"
            >
              Track Changes
            </ToggleButton>
            <Button
              size="small"
              appearance="subtle"
              onClick={() => onResolveChanges(true, false)}
              className="whitespace-nowrap shrink-0"
            >
              Accept
            </Button>
            <Button
              size="small"
              appearance="subtle"
              onClick={() => onResolveChanges(false, false)}
              className="whitespace-nowrap shrink-0"
            >
              Reject
            </Button>
            <Button
              size="small"
              appearance="subtle"
              onClick={() => onResolveChanges(true, true)}
              className="whitespace-nowrap shrink-0"
            >
              Accept All
            </Button>
            <Button
              size="small"
              appearance="subtle"
              onClick={() => onResolveChanges(false, true)}
              className="whitespace-nowrap shrink-0"
            >
              Reject All
            </Button>

            <Divider vertical style={{ height: 18 }} />

            <span className="text-xs text-[#605E5C] dark:text-[#A19F9D]">Segment Status:</span>
            <ToggleButton
              size="small"
              appearance="subtle"
              checked={activeBlock?.reviewStatus === 'draft'}
              disabled={!activeBlock}
              onClick={() => onSetReviewStatus('draft')}
              className="whitespace-nowrap shrink-0"
            >
              Draft
            </ToggleButton>
            <ToggleButton
              size="small"
              appearance="subtle"
              checked={activeBlock?.reviewStatus === 'reviewed'}
              disabled={!activeBlock}
              onClick={() => onSetReviewStatus('reviewed')}
              className="whitespace-nowrap shrink-0"
            >
              Reviewed
            </ToggleButton>
            <ToggleButton
              size="small"
              appearance="subtle"
              icon={<CheckmarkCircle20Regular />}
              checked={activeBlock?.reviewStatus === 'approved'}
              disabled={!activeBlock}
              onClick={() => onSetReviewStatus('approved')}
              className="whitespace-nowrap shrink-0"
            >
              Approve
            </ToggleButton>
            <ToggleButton
              size="small"
              appearance="subtle"
              icon={<Warning20Regular />}
              checked={activeBlock?.reviewStatus === 'flagged'}
              disabled={!activeBlock}
              onClick={() => onSetReviewStatus('flagged')}
              className="whitespace-nowrap shrink-0"
            >
              Flag Issue
            </ToggleButton>

            <Divider vertical style={{ height: 18 }} />

            <Button
              size="small"
              appearance="subtle"
              icon={<ArrowSync20Regular />}
              onClick={() => onSyncAllFormatting('ta-to-en')}
              className="whitespace-nowrap shrink-0"
            >
              Sync Format TA → EN
            </Button>
            <Button
              size="small"
              appearance="subtle"
              icon={<ArrowSync20Regular />}
              onClick={() => onSyncAllFormatting('en-to-ta')}
              className="whitespace-nowrap shrink-0"
            >
              Sync Format EN → TA
            </Button>

            <Divider vertical style={{ height: 18 }} />

            <Button
              size="small"
              appearance="subtle"
              icon={<Comment20Regular />}
              onClick={onJumpNextUnreviewed}
              className="whitespace-nowrap shrink-0"
            >
              Next Unreviewed
            </Button>
            <Button
              size="small"
              appearance="primary"
              icon={<Sparkle20Regular />}
              onClick={onTriggerAiQa}
              className="whitespace-nowrap shrink-0"
            >
              AI QA Check
            </Button>
          </div>
        )}

        {activeTab === 'view' && (
          <div className="flex items-center gap-2 min-w-max">
            <ToggleButton
              size="small"
              appearance="subtle"
              icon={<PanelLeft20Regular />}
              checked={navPaneOpen}
              onClick={onToggleNavPane}
              className="whitespace-nowrap shrink-0"
            >
              Navigation Pane
            </ToggleButton>
            <ToggleButton
              size="small"
              appearance="subtle"
              icon={<PanelRight20Regular />}
              checked={aiPaneOpen}
              onClick={onToggleAiPane}
              className="whitespace-nowrap shrink-0"
            >
              AI Assistant Pane
            </ToggleButton>
            <ToggleButton
              size="small"
              appearance="subtle"
              checked={pageSettings.showParagraphMarks}
              onClick={() =>
                onUpdatePageSettings({
                  showParagraphMarks: !pageSettings.showParagraphMarks,
                })
              }
              className="whitespace-nowrap shrink-0"
            >
              Show Marks (¶)
            </ToggleButton>

            <Divider vertical style={{ height: 18 }} />

            <span className="text-xs text-[#605E5C] dark:text-[#A19F9D]">Zoom:</span>
            {[85, 100, 115, 125].map((z) => (
              <ToggleButton
                key={z}
                size="small"
                appearance="subtle"
                checked={pageSettings.zoom === z}
                onClick={() => onUpdatePageSettings({ zoom: z })}
                className="tabular-nums whitespace-nowrap shrink-0"
              >
                {z}%
              </ToggleButton>
            ))}

            <Divider vertical style={{ height: 18 }} />

            <Button
              size="small"
              appearance="subtle"
              icon={<FolderOpen20Regular />}
              onClick={onToggleDarkMode}
              className="whitespace-nowrap shrink-0"
            >
              {darkMode ? 'Light Theme' : 'Dark Theme'}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};
