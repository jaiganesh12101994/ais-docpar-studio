import test from 'node:test';
import assert from 'node:assert/strict';
import { createAlignedBlock } from './documentSync';
import {
  findAdjacentEditableBlockId,
  handleBackspaceAtBlockStart,
  splitAlignedBlockAtCaret,
  splitTextAtOffset,
} from './textSurface';

test('splitTextAtOffset splits cleanly and clamps out-of-range offsets', () => {
  assert.deepEqual(splitTextAtOffset('Hello world', 5), {
    before: 'Hello',
    after: ' world',
  });
  assert.deepEqual(splitTextAtOffset('தமிழ் உரை', 5), {
    before: 'தமிழ்',
    after: ' உரை',
  });
  assert.deepEqual(splitTextAtOffset('abc', 99), { before: 'abc', after: '' });
});

test('splitAlignedBlockAtCaret splits paragraph into a new synced block and preserves formatting', () => {
  const b1 = createAlignedBlock('paragraph', 'முதல் பகுதி இரண்டாம் பகுதி', 'First part', 'b1');
  b1.tamilFormatting.fontFamily = 'Nirmala UI';
  b1.englishFormatting.fontFamily = 'Nirmala UI';

  const result = splitAlignedBlockAtCaret([b1], 'b1', 'ta', 11, true, 'b2');

  assert.equal(result.blocks.length, 2);
  assert.equal(result.focusBlockId, 'b2');
  assert.equal(result.caretOffset, 0);
  assert.equal(result.blocks[0].tamilText, 'முதல் பகுதி');
  assert.equal(result.blocks[1].tamilText, ' இரண்டாம் பகுதி');
  assert.equal(result.blocks[1].englishText, '');
  assert.equal(result.blocks[1].tamilFormatting.fontFamily, 'Nirmala UI');
  assert.equal(result.blocks[1].englishFormatting.fontFamily, 'Nirmala UI');
});

test('splitAlignedBlockAtCaret exits empty bullet list item into normal paragraph', () => {
  const bullet = createAlignedBlock('bulletList', '', '', 'bul1');
  const result = splitAlignedBlockAtCaret([bullet], 'bul1', 'en', 0, true);

  assert.equal(result.convertedEmptyList, true);
  assert.equal(result.blocks.length, 1);
  assert.equal(result.blocks[0].type, 'paragraph');
  assert.equal(result.focusBlockId, 'bul1');
});

test('handleBackspaceAtBlockStart removes empty synced block and focuses end of previous block', () => {
  const b1 = createAlignedBlock('paragraph', 'முதல் வரி', 'First line', 'b1');
  const b2 = createAlignedBlock('paragraph', '', '', 'b2');

  const res = handleBackspaceAtBlockStart([b1, b2], 'b2', 'ta', true);
  assert.ok(res);
  assert.equal(res.blocks.length, 1);
  assert.equal(res.focusBlockId, 'b1');
  assert.equal(res.caretOffset, 'முதல் வரி'.length);
});

test('handleBackspaceAtBlockStart preserves opposite translation when merging non-empty pair', () => {
  const b1 = createAlignedBlock('paragraph', 'Line one', 'First line', 'b1');
  const b2 = createAlignedBlock('paragraph', 'Line two', 'Second English kept', 'b2');

  const res = handleBackspaceAtBlockStart([b1, b2], 'b2', 'ta', true);
  assert.ok(res);
  assert.equal(res.blocks.length, 2);
  assert.equal(res.blocks[0].tamilText, 'Line one Line two');
  assert.equal(res.blocks[1].tamilText, '');
  assert.equal(res.blocks[1].englishText, 'Second English kept');
  assert.equal(res.focusBlockId, 'b1');
});

test('findAdjacentEditableBlockId skips tables and pageBreaks seamlessly', () => {
  const b1 = createAlignedBlock('heading1', 'H1', 'H1', 'b1');
  const tbl = createAlignedBlock('table', '', '', 't1');
  const pb = createAlignedBlock('pageBreak', '', '', 'pb1');
  const b2 = createAlignedBlock('paragraph', 'P', 'P', 'b2');

  assert.equal(findAdjacentEditableBlockId([b1, tbl, pb, b2], 'b1', 'next'), 'b2');
  assert.equal(findAdjacentEditableBlockId([b1, tbl, pb, b2], 'b2', 'prev'), 'b1');
});
