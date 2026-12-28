import test from 'node:test';
import assert from 'node:assert/strict';
import { computePageSpacers, getPageGeometry } from './pageLayout';

test('getPageGeometry returns accurate 96 DPI A4 and Letter dimensions', () => {
  const a4 = getPageGeometry('A4', 'normal');
  assert.equal(a4.widthPx, 794);
  assert.equal(a4.heightPx, 1123);
  assert.equal(a4.contentHeightPx, 963);

  const letter = getPageGeometry('Letter', 'narrow');
  assert.equal(letter.widthPx, 816);
  assert.equal(letter.heightPx, 1056);
  assert.equal(letter.contentHeightPx, 944);
});

test('computePageSpacers pushes overflowing block cleanly to top of Page 2', () => {
  const geo = getPageGeometry('A4', 'normal'); // contentHeight=963, interPageJump=182
  const res = computePageSpacers(
    [
      { blockId: 'b1', heightPx: 500, marginBottomPx: 10 },
      { blockId: 'b2', heightPx: 400, marginBottomPx: 10 }, // yOnPage = 920
      { blockId: 'b3', heightPx: 100, marginBottomPx: 10 }, // overflows 963 -> Page 2!
    ],
    geo
  );

  assert.equal(res.pageCount, 2);
  assert.equal(res.blockPageMap.b1, 1);
  assert.equal(res.blockPageMap.b2, 1);
  assert.equal(res.blockPageMap.b3, 2);
  assert.equal(res.spacers.b3, 963 - 920 + geo.interPageJumpPx);
});

test('computePageSpacers honors explicit page breaks across pages', () => {
  const geo = getPageGeometry('Letter', 'normal'); // contentHeight=896, interPageJump=182
  const res = computePageSpacers(
    [
      { blockId: 'b1', heightPx: 120, marginBottomPx: 10 },
      { blockId: 'pb', heightPx: 20, marginBottomPx: 0, isExplicitPageBreak: true },
      { blockId: 'b2', heightPx: 80, marginBottomPx: 10 },
    ],
    geo
  );

  assert.equal(res.pageCount, 2);
  assert.equal(res.blockPageMap.b1, 1);
  assert.equal(res.blockPageMap.b2, 2);
  assert.equal(res.spacers.b2, 896 - 150 + geo.interPageJumpPx);
});
