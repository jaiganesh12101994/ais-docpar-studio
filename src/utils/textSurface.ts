import type { AlignedBlock, BlockType, LanguageSide } from '../types/document';
import {
  applyBlockTypeChange,
  createAlignedBlock,
  insertBlockAfter,
} from './documentSync';

export function isTextEditableBlock(block: AlignedBlock): boolean {
  return block.type !== 'table' && block.type !== 'pageBreak';
}

export function splitTextAtOffset(
  text: string,
  offset: number
): { before: string; after: string } {
  const safeOffset = Math.max(0, Math.min(offset, text.length));
  return {
    before: text.slice(0, safeOffset),
    after: text.slice(safeOffset),
  };
}

export function findAdjacentEditableBlockId(
  blocks: readonly AlignedBlock[],
  currentBlockId: string,
  direction: 'prev' | 'next'
): string | null {
  const idx = blocks.findIndex((b) => b.id === currentBlockId);
  if (idx === -1) return null;

  const step = direction === 'next' ? 1 : -1;
  for (let i = idx + step; i >= 0 && i < blocks.length; i += step) {
    if (isTextEditableBlock(blocks[i])) {
      return blocks[i].id;
    }
  }
  return null;
}

export interface SplitBlockResult {
  blocks: AlignedBlock[];
  focusBlockId: string;
  caretOffset: number;
  convertedEmptyList?: boolean;
}

/**
 * Handles pressing Enter inside a flowing document surface block:
 * - On an empty bullet/numbered list item, exits the list back to a normal paragraph.
 * - Otherwise splits the active language text at the caret offset and inserts a
 *   synchronized companion block directly below across both Tamil and English sheets.
 */
export function splitAlignedBlockAtCaret(
  blocks: readonly AlignedBlock[],
  blockId: string,
  side: LanguageSide,
  caretOffset: number,
  formatSyncLocked: boolean,
  newId?: string
): SplitBlockResult {
  const idx = blocks.findIndex((b) => b.id === blockId);
  if (idx === -1) {
    return { blocks: [...blocks], focusBlockId: blockId, caretOffset };
  }

  const current = blocks[idx];
  if (!isTextEditableBlock(current)) {
    return { blocks: [...blocks], focusBlockId: blockId, caretOffset };
  }

  const activeText = side === 'ta' ? current.tamilText : current.englishText;

  // Pressing Enter on an empty list item exits list mode cleanly (standard document behavior)
  if (
    (current.type === 'bulletList' || current.type === 'numberedList') &&
    activeText.trim().length === 0
  ) {
    const converted = applyBlockTypeChange(current, 'paragraph', formatSyncLocked, side);
    const updated = blocks.map((b) => (b.id === blockId ? converted : b));
    return {
      blocks: updated,
      focusBlockId: blockId,
      caretOffset: 0,
      convertedEmptyList: true,
    };
  }

  const { before, after } = splitTextAtOffset(activeText, caretOffset);

  // Follow-up block type: headings flow into normal paragraphs; lists continue list items
  const nextType: BlockType =
    current.type === 'bulletList' || current.type === 'numberedList'
      ? current.type
      : 'paragraph';

  const updatedCurrent: AlignedBlock = {
    ...current,
    tamilText: side === 'ta' ? before : current.tamilText,
    englishText: side === 'en' ? before : current.englishText,
    lastEditedSide: side,
  };

  const created = createAlignedBlock(
    nextType,
    side === 'ta' ? after : '',
    side === 'en' ? after : '',
    newId
  );

  // Inherit active paragraph font family & alignment when continuing paragraph/list
  if (nextType === current.type) {
    created.tamilFormatting = { ...current.tamilFormatting };
    created.englishFormatting = { ...current.englishFormatting };
  } else {
    const activeFmt = side === 'ta' ? current.tamilFormatting : current.englishFormatting;
    created.tamilFormatting = {
      ...created.tamilFormatting,
      fontFamily: activeFmt.fontFamily,
    };
    created.englishFormatting = {
      ...created.englishFormatting,
      fontFamily: activeFmt.fontFamily,
    };
  }

  const withUpdatedCurrent = blocks.map((b) => (b.id === blockId ? updatedCurrent : b));
  const nextBlocks = insertBlockAfter(withUpdatedCurrent, blockId, created);

  return {
    blocks: nextBlocks,
    focusBlockId: created.id,
    caretOffset: 0,
  };
}

export interface BackspaceStartResult {
  blocks: AlignedBlock[];
  focusBlockId: string;
  caretOffset: number;
}

/**
 * Handles pressing Backspace at caret offset 0 on a document text surface:
 * 1. If indented, decreases indent level first.
 * 2. If list item or quote, converts cleanly back to normal paragraph.
 * 3. Otherwise merges active side text into the previous editable block (and removes
 *    the current block only if the opposite language side is also empty, preventing
 *    accidental loss of paired translations).
 */
export function handleBackspaceAtBlockStart(
  blocks: readonly AlignedBlock[],
  blockId: string,
  side: LanguageSide,
  formatSyncLocked: boolean
): BackspaceStartResult | null {
  const idx = blocks.findIndex((b) => b.id === blockId);
  if (idx === -1) return null;

  const current = blocks[idx];
  if (!isTextEditableBlock(current)) return null;

  const activeFmt = side === 'ta' ? current.tamilFormatting : current.englishFormatting;

  if (activeFmt.indentLevel > 0) {
    const nextIndent = Math.max(0, activeFmt.indentLevel - 1);
    const updated = blocks.map((b) =>
      b.id === blockId
        ? {
            ...b,
            tamilFormatting:
              formatSyncLocked || side === 'ta'
                ? { ...b.tamilFormatting, indentLevel: nextIndent }
                : b.tamilFormatting,
            englishFormatting:
              formatSyncLocked || side === 'en'
                ? { ...b.englishFormatting, indentLevel: nextIndent }
                : b.englishFormatting,
          }
        : b
    );
    return { blocks: updated, focusBlockId: blockId, caretOffset: 0 };
  }

  if (
    current.type === 'bulletList' ||
    current.type === 'numberedList' ||
    current.type === 'quote'
  ) {
    const converted = applyBlockTypeChange(current, 'paragraph', formatSyncLocked, side);
    const updated = blocks.map((b) => (b.id === blockId ? converted : b));
    return { blocks: updated, focusBlockId: blockId, caretOffset: 0 };
  }

  const prevId = findAdjacentEditableBlockId(blocks, blockId, 'prev');
  if (!prevId) return null;

  const prevBlock = blocks.find((b) => b.id === prevId);
  if (!prevBlock) return null;

  const prevText = side === 'ta' ? prevBlock.tamilText : prevBlock.englishText;
  const currText = side === 'ta' ? current.tamilText : current.englishText;
  const otherText = side === 'ta' ? current.englishText : current.tamilText;

  const joinSep =
    prevText.length > 0 && currText.length > 0 && !/\s$/.test(prevText) && !/^\s/.test(currText)
      ? ' '
      : '';
  const mergedText = `${prevText}${joinSep}${currText}`;
  const nextCaretOffset = prevText.length + joinSep.length;

  // Delete the row only if the opposite side has no text to lose and > 1 block remains
  const canRemoveRow = otherText.trim().length === 0 && blocks.length > 1;

  if (canRemoveRow) {
    const nextBlocks = blocks
      .filter((b) => b.id !== blockId)
      .map((b) =>
        b.id === prevId
          ? {
              ...b,
              tamilText: side === 'ta' ? mergedText : b.tamilText,
              englishText: side === 'en' ? mergedText : b.englishText,
              lastEditedSide: side,
            }
          : b
      );
    return { blocks: nextBlocks, focusBlockId: prevId, caretOffset: nextCaretOffset };
  }

  // Opposite side still has translation content: merge active side upward and clear active side safely
  if (currText.length > 0) {
    const nextBlocks = blocks.map((b) => {
      if (b.id === prevId) {
        return {
          ...b,
          tamilText: side === 'ta' ? mergedText : b.tamilText,
          englishText: side === 'en' ? mergedText : b.englishText,
          lastEditedSide: side,
        };
      }
      if (b.id === blockId) {
        return {
          ...b,
          tamilText: side === 'ta' ? '' : b.tamilText,
          englishText: side === 'en' ? '' : b.englishText,
          lastEditedSide: side,
        };
      }
      return b;
    });
    return { blocks: nextBlocks, focusBlockId: prevId, caretOffset: nextCaretOffset };
  }

  // Active side is already empty while opposite side still has text: simply move caret up
  return { blocks: [...blocks], focusBlockId: prevId, caretOffset: prevText.length };
}
