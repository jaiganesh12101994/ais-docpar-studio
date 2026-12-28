import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAnchoredScrollTop,
  detectAutoFormatHeading,
  detectKeyboardFormatShortcut,
  type BlockAnchorMetric,
} from './scrollSync';

test('computeAnchoredScrollTop maps exact block tops despite unequal Tamil vs English heights', () => {
  // Tamil paragraphs are taller than English paragraphs
  const tamilAnchors: BlockAnchorMetric[] = [
    { id: 'seg-1', top: 0, height: 120 },
    { id: 'seg-2', top: 140, height: 300 },
    { id: 'seg-3', top: 460, height: 100 },
    { id: 'seg-4', top: 580, height: 420 },
  ];
  const englishAnchors: BlockAnchorMetric[] = [
    { id: 'seg-1', top: 0, height: 90 },
    { id: 'seg-2', top: 110, height: 180 },
    { id: 'seg-3', top: 310, height: 80 },
    { id: 'seg-4', top: 410, height: 290 },
  ];

  // Top of seg-3 in Tamil (460) must map precisely to top of seg-3 in English (310)
  const atSeg3 = computeAnchoredScrollTop({
    sourceScrollTop: 460,
    sourceMaxScroll: 1000,
    targetMaxScroll: 700,
    sourceAnchors: tamilAnchors,
    targetAnchors: englishAnchors,
  });
  assert.equal(atSeg3, 310);

  // Halfway through seg-2 in Tamil (140 -> 460, midpoint = 300) maps halfway through seg-2 in English (110 -> 310, midpoint = 210)
  const midSeg2 = computeAnchoredScrollTop({
    sourceScrollTop: 300,
    sourceMaxScroll: 1000,
    targetMaxScroll: 700,
    sourceAnchors: tamilAnchors,
    targetAnchors: englishAnchors,
  });
  assert.equal(midSeg2, 210);
});

test('computeAnchoredScrollTop clamps cleanly at boundaries and falls back when anchors are empty', () => {
  assert.equal(
    computeAnchoredScrollTop({
      sourceScrollTop: 0,
      sourceMaxScroll: 800,
      targetMaxScroll: 500,
      sourceAnchors: [],
      targetAnchors: [],
    }),
    0
  );

  assert.equal(
    computeAnchoredScrollTop({
      sourceScrollTop: 800,
      sourceMaxScroll: 800,
      targetMaxScroll: 500,
      sourceAnchors: [],
      targetAnchors: [],
    }),
    500
  );

  // Proportional fallback at 50% when no anchors provided
  assert.equal(
    computeAnchoredScrollTop({
      sourceScrollTop: 400,
      sourceMaxScroll: 800,
      targetMaxScroll: 500,
      sourceAnchors: [],
      targetAnchors: [],
    }),
    250
  );
});

test('detectKeyboardFormatShortcut recognizes Ctrl/Cmd+B/I/U and Ctrl+Alt+1/2/3/0', () => {
  assert.deepEqual(
    detectKeyboardFormatShortcut({
      key: 'b',
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
    }),
    { kind: 'toggleFormat', key: 'bold' }
  );

  assert.deepEqual(
    detectKeyboardFormatShortcut({
      key: 'I',
      ctrlKey: false,
      metaKey: true,
      altKey: false,
      shiftKey: false,
    }),
    { kind: 'toggleFormat', key: 'italic' }
  );

  assert.deepEqual(
    detectKeyboardFormatShortcut({
      key: '2',
      ctrlKey: true,
      metaKey: false,
      altKey: true,
      shiftKey: false,
    }),
    { kind: 'setBlockType', blockType: 'heading2' }
  );

  assert.equal(
    detectKeyboardFormatShortcut({
      key: 'a',
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
    }),
    null
  );
});

test('detectAutoFormatHeading promotes markdown heading prefixes on paragraphs', () => {
  assert.deepEqual(detectAutoFormatHeading('# தமிழ் தலைப்பு', 'paragraph'), {
    blockType: 'heading1',
    strippedText: 'தமிழ் தலைப்பு',
  });
  assert.deepEqual(detectAutoFormatHeading('## Section Two', 'paragraph'), {
    blockType: 'heading2',
    strippedText: 'Section Two',
  });
  assert.equal(detectAutoFormatHeading('## Already heading', 'heading2'), null);
});
