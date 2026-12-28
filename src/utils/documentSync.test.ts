import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addSyncedTableColumn,
  addSyncedTableRow,
  applyBlockTypeChange,
  applyFormattingPatch,
  computeDocumentMetrics,
  createAlignedBlock,
  getFormattingDriftFields,
  insertBlockAfter,
  isBlockFormatSynced,
  removeSyncedTableRow,
  syncSingleBlockFormatting,
} from './documentSync';
import type { BilingualDocument } from '../types/document';

function makeSampleDoc(): BilingualDocument {
  return {
    id: 'test-doc',
    title: 'Test Agreement',
    tamilFileName: 'agreement_ta.docx',
    englishFileName: 'agreement_en.docx',
    updatedAt: '2026-01-01T00:00:00.000Z',
    pageSettings: {
      margins: 'normal',
      pageSize: 'A4',
      showParagraphMarks: false,
      syncScroll: true,
      syncRowHeights: true,
      formatSyncLocked: true,
      zoom: 100,
    },
    blocks: [
      createAlignedBlock('heading1', 'சேவை ஒப்பந்தம்', 'Services Agreement', 'b1'),
      createAlignedBlock(
        'paragraph',
        'இந்த ஒப்பந்தம் இரு தரப்பினருக்கும் இடையே மேற்கொள்ளப்படுகிறது.',
        'This agreement is entered into between both parties.',
        'b2'
      ),
      createAlignedBlock('table', '', '', 'b3'),
    ],
  };
}

test('format sync propagates changes identically to both sides when locked', () => {
  const block = createAlignedBlock('paragraph', 'தமிழ் உரை', 'English text', 'b1');
  const updated = applyFormattingPatch(
    block,
    { bold: true, align: 'center', fontSize: 14, color: '#185ABD' },
    'ta',
    true
  );

  assert.equal(updated.tamilFormatting.bold, true);
  assert.equal(updated.englishFormatting.bold, true);
  assert.equal(updated.tamilFormatting.align, 'center');
  assert.equal(updated.englishFormatting.align, 'center');
  assert.equal(updated.tamilFormatting.fontSize, 14);
  assert.equal(updated.englishFormatting.fontSize, 14);
  assert.equal(isBlockFormatSynced(updated), true);
});

test('unlocked formatting detects drift and 1-click sync restores 100% parity', () => {
  const block = createAlignedBlock('paragraph', 'தமிழ் உரை', 'English text', 'b1');
  const drifted = applyFormattingPatch(
    block,
    { italic: true, color: '#A4262C' },
    'ta',
    false
  );

  assert.equal(isBlockFormatSynced(drifted), false);
  const fields = getFormattingDriftFields(drifted);
  assert.ok(fields.includes('Italic'));
  assert.ok(fields.includes('Text Color'));

  const resynced = syncSingleBlockFormatting(drifted, 'ta-to-en');
  assert.equal(isBlockFormatSynced(resynced), true);
  assert.equal(resynced.englishFormatting.italic, true);
  assert.equal(resynced.englishFormatting.color, '#A4262C');
});

test('syncing every block resolves all drifted blocks across document', () => {
  const doc = makeSampleDoc();
  doc.blocks[0] = applyFormattingPatch(doc.blocks[0], { underline: true }, 'en', false);
  doc.blocks[1] = applyFormattingPatch(doc.blocks[1], { fontSize: 16 }, 'en', false);

  const before = computeDocumentMetrics(doc);
  assert.equal(before.driftedSegments, 2);
  assert.ok(before.parityPercentage < 100);

  const fixed = { ...doc, blocks: doc.blocks.map((b) => syncSingleBlockFormatting(b, 'en-to-ta')) };
  const after = computeDocumentMetrics(fixed);
  assert.equal(after.driftedSegments, 0);
  assert.equal(after.parityPercentage, 100);
  assert.equal(fixed.blocks[1].tamilFormatting.fontSize, 16);
});

test('table row and column insertions remain structurally synchronized', () => {
  const tblBlock = createAlignedBlock('table', '', '', 't1');
  const withRow = addSyncedTableRow(tblBlock);
  assert.equal(withRow.tamilTable?.rows.length, 3);
  assert.equal(withRow.englishTable?.rows.length, 3);

  const withCol = addSyncedTableColumn(withRow);
  assert.equal(withCol.tamilTable?.headers.length, 4);
  assert.equal(withCol.englishTable?.headers.length, 4);
  assert.equal(withCol.tamilTable?.rows[0].length, 4);
  assert.equal(withCol.englishTable?.rows[0].length, 4);

  const trimmed = removeSyncedTableRow(withCol, 0);
  assert.equal(trimmed.tamilTable?.rows.length, 2);
  assert.equal(trimmed.englishTable?.rows.length, 2);
});

test('changing block type updates preset formatting and block insertion preserves order', () => {
  const doc = makeSampleDoc();
  const promoted = applyBlockTypeChange(doc.blocks[1], 'heading2', true, 'ta');
  assert.equal(promoted.type, 'heading2');
  assert.equal(promoted.tamilFormatting.fontSize, 15);
  assert.equal(promoted.englishFormatting.fontSize, 15);

  const added = createAlignedBlock('quote', 'குறிப்பு', 'Note', 'b_new');
  const list = insertBlockAfter(doc.blocks, 'b1', added);
  assert.equal(list[1].id, 'b_new');
  assert.equal(list.length, 4);
});

test('each language keeps its own font, and different fonts are not drift', () => {
  const block = createAlignedBlock('paragraph', 'தமிழ் உரை', 'English text', 'b1');
  block.tamilFormatting.fontFamily = 'Latha';
  block.englishFormatting.fontFamily = 'Georgia';
  assert.deepEqual(getFormattingDriftFields(block), []);

  const fonts = (b: typeof block) => [b.tamilFormatting.fontFamily, b.englishFormatting.fontFamily];
  const bold = applyFormattingPatch(block, { bold: true }, 'en', true);
  assert.deepEqual(fonts(bold), ['Latha', 'Georgia']);
  assert.equal(bold.tamilFormatting.bold, true);
  const drifted = applyFormattingPatch(block, { italic: true }, 'en', false);
  assert.deepEqual(fonts(syncSingleBlockFormatting(drifted, 'en-to-ta')), ['Latha', 'Georgia']);
  assert.deepEqual(fonts(applyBlockTypeChange(block, 'heading1', true, 'ta')), ['Latha', 'Georgia']);
  assert.deepEqual(fonts(applyFormattingPatch(block, { fontFamily: 'Nirmala UI' }, 'ta', true)), ['Nirmala UI', 'Nirmala UI']);
});
