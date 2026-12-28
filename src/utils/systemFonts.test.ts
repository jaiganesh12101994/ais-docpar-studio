import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEditorFontStack,
  extractDocumentFontFamilies,
  groupFontOptions,
  isLikelyTamilFontName,
  mergeAndSortFonts,
  normalizeFontFamilyName,
  type FontOption,
} from './systemFonts';
import { createAlignedBlock } from './documentSync';

test('normalizeFontFamilyName strips surrounding quotes and normalizes spaces', () => {
  assert.equal(normalizeFontFamilyName('  "Nirmala   UI"  '), 'Nirmala UI');
  assert.equal(normalizeFontFamilyName("'Latha'"), 'Latha');
});

test('isLikelyTamilFontName recognizes common Tamil OS and Unicode font names', () => {
  assert.equal(isLikelyTamilFontName('Nirmala UI'), true);
  assert.equal(isLikelyTamilFontName('Latha'), true);
  assert.equal(isLikelyTamilFontName('Tamil Sangam MN'), true);
  assert.equal(isLikelyTamilFontName('Lohit Tamil'), true);
  assert.equal(isLikelyTamilFontName('Calibri'), false);
});

test('mergeAndSortFonts deduplicates case-insensitively and preserves highest source priority', () => {
  const merged = mergeAndSortFonts({
    bundledFonts: [
      { family: 'Noto Sans Tamil', source: 'bundled', supportsTamil: true },
      { family: 'IBM Plex Mono', source: 'bundled', supportsTamil: false },
    ],
    documentFonts: ['Latha', 'seGoE ui'],
    detectedFonts: [
      { family: 'Segoe UI', source: 'system-detected', supportsTamil: false },
      { family: 'Noto Sans Tamil', source: 'system-detected', supportsTamil: true },
    ],
    systemApiFonts: [
      { family: 'Latha', source: 'system-api', supportsTamil: true },
      { family: 'DejaVu Serif', source: 'system-api', supportsTamil: false },
    ],
  });

  assert.equal(merged.length, 5);
  const latha = merged.find((f) => f.family === 'Latha');
  assert.equal(latha?.source, 'system-api');
  assert.equal(latha?.supportsTamil, true);

  const segoe = merged.find((f) => f.family === 'Segoe UI');
  assert.equal(segoe?.source, 'system-detected');

  const noto = merged.find((f) => f.family === 'Noto Sans Tamil');
  assert.equal(noto?.source, 'system-detected');
});

test('groupFontOptions partitions system Tamil, system general, and document/bundled fonts', () => {
  const options: FontOption[] = [
    { family: 'Latha', source: 'system-api', supportsTamil: true },
    { family: 'Calibri', source: 'system-detected', supportsTamil: false },
    { family: 'Plus Jakarta Sans', source: 'bundled', supportsTamil: false },
    { family: 'Custom Doc Font', source: 'document', supportsTamil: false },
  ];

  const grouped = groupFontOptions(options);
  assert.deepEqual(
    grouped.systemTamil.map((f) => f.family),
    ['Latha']
  );
  assert.deepEqual(
    grouped.systemGeneral.map((f) => f.family),
    ['Calibri']
  );
  assert.deepEqual(
    grouped.other.map((f) => f.family),
    ['Plus Jakarta Sans', 'Custom Doc Font']
  );
});

test('extractDocumentFontFamilies collects unique families from both panels', () => {
  const b1 = createAlignedBlock('paragraph', 'தமிழ்', 'English');
  b1.tamilFormatting.fontFamily = 'Nirmala UI';
  b1.englishFormatting.fontFamily = 'Calibri';
  const b2 = createAlignedBlock('heading1', 'தலைப்பு', 'Heading');
  b2.tamilFormatting.fontFamily = 'nirmala ui';
  b2.englishFormatting.fontFamily = 'Georgia';

  const fonts = extractDocumentFontFamilies([b1, b2]);
  assert.deepEqual(fonts, ['Nirmala UI', 'Calibri', 'Georgia']);
});

test('buildEditorFontStack prioritizes selected system font ahead of script fallbacks', () => {
  const taStack = buildEditorFontStack('Latha', 'ta');
  assert.ok(taStack.startsWith('"Latha", "Noto Sans Tamil"'));

  const enStack = buildEditorFontStack('DejaVu Serif', 'en');
  assert.ok(enStack.startsWith('"DejaVu Serif", "Plus Jakarta Sans"'));
});
