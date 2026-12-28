import type {
  AlignedBlock,
  BilingualDocument,
  BlockFormatting,
  BlockType,
  DocumentMetrics,
  LanguageSide,
  ReviewStatus,
  TableData,
} from '../types/document';

export const DEFAULT_FORMATTING_BY_TYPE: Record<BlockType, BlockFormatting> = {
  heading1: {
    fontFamily: 'Segoe UI',
    fontSize: 20,
    bold: true,
    italic: false,
    underline: false,
    strikethrough: false,
    color: '#185ABD',
    highlight: 'none',
    align: 'center',
    lineHeight: 1.3,
    spacingAfter: 14,
    indentLevel: 0,
  },
  heading2: {
    fontFamily: 'Segoe UI',
    fontSize: 15,
    bold: true,
    italic: false,
    underline: false,
    strikethrough: false,
    color: '#103F91',
    highlight: 'none',
    align: 'left',
    lineHeight: 1.35,
    spacingAfter: 8,
    indentLevel: 0,
  },
  heading3: {
    fontFamily: 'Segoe UI',
    fontSize: 13,
    bold: true,
    italic: false,
    underline: false,
    strikethrough: false,
    color: '#242424',
    highlight: 'none',
    align: 'left',
    lineHeight: 1.4,
    spacingAfter: 6,
    indentLevel: 0,
  },
  paragraph: {
    fontFamily: 'Segoe UI',
    fontSize: 11,
    bold: false,
    italic: false,
    underline: false,
    strikethrough: false,
    color: '#1F2328',
    highlight: 'none',
    align: 'left',
    lineHeight: 1.55,
    spacingAfter: 10,
    indentLevel: 0,
  },
  bulletList: {
    fontFamily: 'Segoe UI',
    fontSize: 11,
    bold: false,
    italic: false,
    underline: false,
    strikethrough: false,
    color: '#1F2328',
    highlight: 'none',
    align: 'left',
    lineHeight: 1.5,
    spacingAfter: 6,
    indentLevel: 1,
  },
  numberedList: {
    fontFamily: 'Segoe UI',
    fontSize: 11,
    bold: false,
    italic: false,
    underline: false,
    strikethrough: false,
    color: '#1F2328',
    highlight: 'none',
    align: 'left',
    lineHeight: 1.5,
    spacingAfter: 6,
    indentLevel: 1,
  },
  quote: {
    fontFamily: 'Georgia',
    fontSize: 11,
    bold: false,
    italic: true,
    underline: false,
    strikethrough: false,
    color: '#323130',
    highlight: '#F3F6FC',
    align: 'left',
    lineHeight: 1.6,
    spacingAfter: 12,
    indentLevel: 1,
  },
  table: {
    fontFamily: 'Segoe UI',
    fontSize: 10,
    bold: false,
    italic: false,
    underline: false,
    strikethrough: false,
    color: '#1F2328',
    highlight: 'none',
    align: 'left',
    lineHeight: 1.4,
    spacingAfter: 12,
    indentLevel: 0,
  },
  pageBreak: {
    fontFamily: 'Segoe UI',
    fontSize: 10,
    bold: false,
    italic: false,
    underline: false,
    strikethrough: false,
    color: '#605E5C',
    highlight: 'none',
    align: 'center',
    lineHeight: 1.2,
    spacingAfter: 12,
    indentLevel: 0,
  },
};

export function createFormattingForType(
  type: BlockType,
  overrides?: Partial<BlockFormatting>
): BlockFormatting {
  return {
    ...DEFAULT_FORMATTING_BY_TYPE[type],
    ...(overrides ?? {}),
  };
}

export function areFormattingsEqual(a: BlockFormatting, b: BlockFormatting): boolean {
  return (
    a.fontFamily === b.fontFamily &&
    a.fontSize === b.fontSize &&
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.underline === b.underline &&
    a.strikethrough === b.strikethrough &&
    a.color.toLowerCase() === b.color.toLowerCase() &&
    a.highlight.toLowerCase() === b.highlight.toLowerCase() &&
    a.align === b.align &&
    Math.abs(a.lineHeight - b.lineHeight) < 0.001 &&
    a.spacingAfter === b.spacingAfter &&
    a.indentLevel === b.indentLevel
  );
}

export function getFormattingDriftFields(block: AlignedBlock): string[] {
  if (block.type === 'pageBreak') return [];
  const ta = block.tamilFormatting;
  const en = block.englishFormatting;
  const diffs: string[] = [];

  // Each language needs a font of its own script, so different fonts are never a mismatch.
  // An untranslated side has no characters yet, so only its paragraph settings can differ.
  if (block.type === 'table' || (block.tamilText.trim() && block.englishText.trim())) {
    if (ta.fontSize !== en.fontSize) diffs.push('Size');
    if (ta.bold !== en.bold) diffs.push('Bold');
    if (ta.italic !== en.italic) diffs.push('Italic');
    if (ta.underline !== en.underline) diffs.push('Underline');
    if (ta.strikethrough !== en.strikethrough) diffs.push('Strikethrough');
    if (ta.color.toLowerCase() !== en.color.toLowerCase()) diffs.push('Text Color');
  }
  if (ta.highlight.toLowerCase() !== en.highlight.toLowerCase()) diffs.push('Highlight');
  if (ta.align !== en.align) diffs.push('Alignment');
  if (Math.abs(ta.lineHeight - en.lineHeight) >= 0.001) diffs.push('Line Spacing');
  if (ta.spacingAfter !== en.spacingAfter) diffs.push('Paragraph Spacing');
  if (ta.indentLevel !== en.indentLevel) diffs.push('Indentation');

  if (block.type === 'table' && block.tamilTable && block.englishTable) {
    if (
      block.tamilTable.headers.length !== block.englishTable.headers.length ||
      block.tamilTable.rows.length !== block.englishTable.rows.length
    ) {
      diffs.push('Table Grid');
    }
  }

  return diffs;
}

export function isBlockFormatSynced(block: AlignedBlock): boolean {
  return getFormattingDriftFields(block).length === 0;
}

export function applyFormattingPatch(
  block: AlignedBlock,
  patch: Partial<BlockFormatting>,
  activeSide: LanguageSide,
  formatSyncLocked: boolean
): AlignedBlock {
  if (formatSyncLocked) {
    const base = activeSide === 'ta' ? block.tamilFormatting : block.englishFormatting;
    const synced: BlockFormatting = { ...base, ...patch };
    return {
      ...block,
      tamilFormatting: { ...synced, fontFamily: patch.fontFamily ?? block.tamilFormatting.fontFamily },
      englishFormatting: { ...synced, fontFamily: patch.fontFamily ?? block.englishFormatting.fontFamily },
      lastEditedSide: 'both',
    };
  }

  if (activeSide === 'ta') {
    return {
      ...block,
      tamilFormatting: { ...block.tamilFormatting, ...patch },
      lastEditedSide: 'ta',
    };
  }

  return {
    ...block,
    englishFormatting: { ...block.englishFormatting, ...patch },
    lastEditedSide: 'en',
  };
}

export function applyBlockTypeChange(
  block: AlignedBlock,
  newType: BlockType,
  formatSyncLocked: boolean,
  activeSide: LanguageSide
): AlignedBlock {
  const preset = createFormattingForType(newType);
  // A font the user chose stays. Only the old type's own font gives way to the new type's.
  const presetFor = (own: BlockFormatting): BlockFormatting => ({
    ...preset,
    fontFamily:
      own.fontFamily === DEFAULT_FORMATTING_BY_TYPE[block.type].fontFamily ? preset.fontFamily : own.fontFamily,
  });
  const next: AlignedBlock = {
    ...block,
    type: newType,
  };

  if (newType === 'table') {
    if (!next.tamilTable) {
      next.tamilTable = {
        headers: ['விவரம்', 'மதிப்பு', 'குறிப்பு'],
        rows: [['உருப்படி 1', '—', '—']],
      };
    }
    if (!next.englishTable) {
      next.englishTable = {
        headers: ['Item', 'Value', 'Remarks'],
        rows: [['Item 1', '—', '—']],
      };
    }
  }

  if (formatSyncLocked) {
    next.tamilFormatting = presetFor(block.tamilFormatting);
    next.englishFormatting = presetFor(block.englishFormatting);
    next.lastEditedSide = 'both';
  } else if (activeSide === 'ta') {
    next.tamilFormatting = presetFor(block.tamilFormatting);
    next.lastEditedSide = 'ta';
  } else {
    next.englishFormatting = presetFor(block.englishFormatting);
    next.lastEditedSide = 'en';
  }

  return next;
}

export function syncSingleBlockFormatting(
  block: AlignedBlock,
  direction: 'ta-to-en' | 'en-to-ta'
): AlignedBlock {
  const source = direction === 'ta-to-en' ? block.tamilFormatting : block.englishFormatting;
  let tamilTable = block.tamilTable;
  let englishTable = block.englishTable;

  if (block.type === 'table' && tamilTable && englishTable) {
    const targetCols =
      direction === 'ta-to-en' ? tamilTable.headers.length : englishTable.headers.length;
    const targetRows =
      direction === 'ta-to-en' ? tamilTable.rows.length : englishTable.rows.length;

    const normalizeTable = (tbl: TableData): TableData => {
      const headers = Array.from({ length: targetCols }, (_, i) => tbl.headers[i] ?? `Col ${i + 1}`);
      const rows = Array.from({ length: targetRows }, (_, r) =>
        Array.from({ length: targetCols }, (_, c) => tbl.rows[r]?.[c] ?? '')
      );
      return { headers, rows };
    };

    if (direction === 'ta-to-en') {
      englishTable = normalizeTable(englishTable);
    } else {
      tamilTable = normalizeTable(tamilTable);
    }
  }

  return {
    ...block,
    tamilFormatting: { ...source, fontFamily: block.tamilFormatting.fontFamily },
    englishFormatting: { ...source, fontFamily: block.englishFormatting.fontFamily },
    tamilTable,
    englishTable,
    lastEditedSide: 'both',
  };
}

export function createAlignedBlock(
  type: BlockType,
  tamilText = '',
  englishText = '',
  id?: string
): AlignedBlock {
  const fmt = createFormattingForType(type);
  const blockId = id ?? `blk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const block: AlignedBlock = {
    id: blockId,
    type,
    tamilText,
    englishText,
    tamilFormatting: { ...fmt },
    englishFormatting: { ...fmt },
    reviewStatus: 'draft',
    lastEditedSide: 'both',
  };

  if (type === 'table') {
    block.tamilTable = {
      headers: ['கட்டம்', 'விவரம்', 'கால அளவு'],
      rows: [
        ['1', 'முதல் கட்ட விநியோகம்', '15 நாட்கள்'],
        ['2', 'இறுதி சரிபார்ப்பு', '10 நாட்கள்'],
      ],
    };
    block.englishTable = {
      headers: ['Phase', 'Description', 'Timeline'],
      rows: [
        ['1', 'Initial Milestone Delivery', '15 Days'],
        ['2', 'Final Verification', '10 Days'],
      ],
    };
  }

  return block;
}

export function insertBlockAfter(
  blocks: AlignedBlock[],
  afterBlockId: string | null,
  newBlock: AlignedBlock
): AlignedBlock[] {
  if (!afterBlockId) {
    return [...blocks, newBlock];
  }
  const index = blocks.findIndex((b) => b.id === afterBlockId);
  if (index === -1) {
    return [...blocks, newBlock];
  }
  return [...blocks.slice(0, index + 1), newBlock, ...blocks.slice(index + 1)];
}

export function addSyncedTableRow(block: AlignedBlock): AlignedBlock {
  if (block.type !== 'table' || !block.tamilTable || !block.englishTable) return block;
  const taCols = block.tamilTable.headers.length;
  const enCols = block.englishTable.headers.length;
  return {
    ...block,
    tamilTable: {
      ...block.tamilTable,
      rows: [...block.tamilTable.rows, Array(taCols).fill('')],
    },
    englishTable: {
      ...block.englishTable,
      rows: [...block.englishTable.rows, Array(enCols).fill('')],
    },
  };
}

export function removeSyncedTableRow(block: AlignedBlock, rowIndex: number): AlignedBlock {
  if (block.type !== 'table' || !block.tamilTable || !block.englishTable) return block;
  if (block.tamilTable.rows.length <= 1) return block;
  return {
    ...block,
    tamilTable: {
      ...block.tamilTable,
      rows: block.tamilTable.rows.filter((_, idx) => idx !== rowIndex),
    },
    englishTable: {
      ...block.englishTable,
      rows: block.englishTable.rows.filter((_, idx) => idx !== rowIndex),
    },
  };
}

export function addSyncedTableColumn(block: AlignedBlock): AlignedBlock {
  if (block.type !== 'table' || !block.tamilTable || !block.englishTable) return block;
  const nextNum = block.tamilTable.headers.length + 1;
  return {
    ...block,
    tamilTable: {
      headers: [...block.tamilTable.headers, `நெடுவரிசை ${nextNum}`],
      rows: block.tamilTable.rows.map((r) => [...r, '']),
    },
    englishTable: {
      headers: [...block.englishTable.headers, `Column ${nextNum}`],
      rows: block.englishTable.rows.map((r) => [...r, '']),
    },
  };
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function countBlockWords(block: AlignedBlock, side: LanguageSide): number {
  if (block.type === 'pageBreak') return 0;
  if (block.type === 'table') {
    const tbl = side === 'ta' ? block.tamilTable : block.englishTable;
    if (!tbl) return 0;
    const allCells = [...tbl.headers, ...tbl.rows.flat()];
    return allCells.reduce((sum, cell) => sum + countWords(cell), 0);
  }
  return countWords(side === 'ta' ? block.tamilText : block.englishText);
}

export function computeDocumentMetrics(doc: BilingualDocument): DocumentMetrics {
  const editableBlocks = doc.blocks.filter((b) => b.type !== 'pageBreak' && !isBlankBlock(b));
  const totalSegments = editableBlocks.length;
  let approvedSegments = 0;
  let reviewedSegments = 0;
  let flaggedSegments = 0;
  let syncedSegments = 0;
  let tamilWords = 0;
  let englishWords = 0;
  let tamilChars = 0;
  let englishChars = 0;

  for (const block of editableBlocks) {
    if (block.reviewStatus === 'approved') approvedSegments++;
    if (block.reviewStatus === 'reviewed') reviewedSegments++;
    if (block.reviewStatus === 'flagged') flaggedSegments++;
    if (isBlockFormatSynced(block)) syncedSegments++;

    tamilWords += countBlockWords(block, 'ta');
    englishWords += countBlockWords(block, 'en');

    if (block.type === 'table') {
      tamilChars += [...(block.tamilTable?.headers ?? []), ...(block.tamilTable?.rows.flat() ?? [])]
        .join(' ')
        .trim().length;
      englishChars += [
        ...(block.englishTable?.headers ?? []),
        ...(block.englishTable?.rows.flat() ?? []),
      ]
        .join(' ')
        .trim().length;
    } else {
      tamilChars += block.tamilText.trim().length;
      englishChars += block.englishText.trim().length;
    }
  }

  const driftedSegments = totalSegments - syncedSegments;
  const parityPercentage =
    totalSegments === 0 ? 100 : Math.round((syncedSegments / totalSegments) * 100);

  return {
    totalSegments,
    approvedSegments,
    reviewedSegments,
    flaggedSegments,
    syncedSegments,
    driftedSegments,
    parityPercentage,
    tamilWords,
    englishWords,
    tamilChars,
    englishChars,
  };
}

/** A spacer line: blank in both languages, so there is nothing to translate or review. */
export function isBlankBlock(block: AlignedBlock): boolean {
  return block.type !== 'table' && !block.tamilText.trim() && !block.englishText.trim();
}

export function cycleReviewStatus(status: ReviewStatus): ReviewStatus {
  const order: ReviewStatus[] = ['draft', 'reviewed', 'approved', 'flagged'];
  const idx = order.indexOf(status);
  return order[(idx + 1) % order.length];
}
