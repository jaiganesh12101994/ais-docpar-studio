import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import { SAMPLE_DOCUMENTS } from '../data/sampleDocuments';
import { createAlignedBlock } from '../utils/documentSync';
import { addListDefinitions, prepareDocx, readLayout, readSectionLayout, setSectionLayout, widenPlaceholderGrids, withLayout } from './docxPrepare';
import { dropRunsOfEmptyBlocks, rejoinSplitPairs, sessionFromBlocks } from './sessionStore';

const part = async (buffer: ArrayBuffer, path: string) => (await JSZip.loadAsync(buffer)).file(path)!.async('string');

test('list definitions go in the order Word requires, once', () => {
  const xml = addListDefinitions('<w:numbering><w:abstractNum w:abstractNumId="1"/><w:num w:numId="1"/></w:numbering>');
  assert.ok(xml.lastIndexOf('</w:abstractNum>') < xml.indexOf('<w:num '));
  assert.equal(addListDefinitions(xml), xml);
  assert.match(addListDefinitions(null), /w:numId="9002"/);
  assert.match(addListDefinitions('<w:numbering xmlns:w="x"/>'), /<w:numbering xmlns:w="x"><w:abstractNum/);
});

test('only placeholder table grids are widened', () => {
  const grid = (w: number) => `<w:tblGrid><w:gridCol w:w="${w}"/><w:gridCol w:w="${w}"/></w:tblGrid>`;
  assert.equal(widenPlaceholderGrids(grid(100), 9000), grid(4500));
  assert.equal(widenPlaceholderGrids(grid(3000), 9000), grid(3000));
  assert.equal(widenPlaceholderGrids('<w:tblW w:w="100" w:type="auto"/>', 9000), '<w:tblW w:w="0" w:type="auto"/>');
  assert.equal(widenPlaceholderGrids('<w:tblW w:type="dxa" w:w="100"/>', 9000), '<w:tblW w:type="dxa" w:w="100"/>');
});

test('page layout can be changed and read back, keeping landscape pages landscape', () => {
  const xml = '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1" w:right="1" w:bottom="1" w:left="1" w:header="708"/>';
  const next = setSectionLayout(xml, 'Letter', 'narrow');
  assert.deepEqual(readSectionLayout(next), { pageSize: 'Letter', margins: 'narrow' });
  assert.match(next, /w:header="708"/);
  assert.match(setSectionLayout('<w:pgSz w:w="1" w:h="1" w:orient="landscape"/>', 'A4', 'wide'), /w:w="16838" w:h="11906"/);
  assert.deepEqual(readSectionLayout('<w:pgSz w:w="5000"/>'), {});
});

test('a file with no list part gets one that Word can find', async () => {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<Types></Types>');
  zip.file('word/document.xml', '<w:document/>');
  const out = await prepareDocx(await zip.generateAsync({ type: 'arraybuffer' }));
  assert.match(await part(out, '[Content_Types].xml'), /\/word\/numbering\.xml/);
  assert.match(await part(out, 'word/_rels/document.xml.rels'), /Target="numbering\.xml"/);
});

test('files that are not Word documents are refused with a clear message', async () => {
  await assert.rejects(prepareDocx(new TextEncoder().encode('hello').buffer as ArrayBuffer), /could not be read/);
  const zip = new JSZip().file('a.txt', 'x');
  await assert.rejects(prepareDocx(await zip.generateAsync({ type: 'arraybuffer' })), /not a Word document/);
});

test('segments become one paragraph or table each, in both files', async () => {
  const doc = { ...SAMPLE_DOCUMENTS[0] };
  const broken = createAlignedBlock('table');
  delete broken.englishTable;
  doc.blocks = [...doc.blocks, createAlignedBlock('pageBreak'), broken, createAlignedBlock('numberedList', 'அ', 'a')];
  const session = await sessionFromBlocks(doc);
  for (const side of ['ta', 'en'] as const) {
    const xml = await part(session.files[side], 'word/document.xml');
    const top = xml.replace(/<w:tbl>.*?<\/w:tbl>/gs, '<T/>').match(/<w:p>|<w:p |<w:p\/>|<T\/>/g) ?? [];
    assert.equal(top.length, doc.blocks.length);
    assert.doesNotMatch(xml, /• /);
  }
  assert.deepEqual(session.blockIds, doc.blocks.map((b) => b.id));
  assert.deepEqual(await readLayout(await withLayout(session.files.ta, { ...doc.pageSettings, margins: 'wide' })), { pageSize: 'A4', margins: 'wide' });
});

test('split translations are rejoined only when the match is unambiguous', () => {
  const b = createAlignedBlock;
  const texts = (list: ReturnType<typeof b>[]) => rejoinSplitPairs(list).map((x) => `${x.tamilText}|${x.englishText}`);
  const both = b('paragraph', 'ப', 'p');
  assert.deepEqual(
    texts([b('heading1', 'அ', ''), b('heading1'), b('heading1', '', 'a'), b('heading2', 'ஆ', ''), b('heading2', '', 'b'), both]),
    ['அ|a', 'ஆ|b', 'ப|p']
  );
  const unequal = [b('heading1', 'அ', ''), b('heading1', 'ஆ', ''), b('heading1', '', 'a')];
  assert.deepEqual(texts(unequal), ['அ|', 'ஆ|', '|a']);
  assert.deepEqual(texts([b('heading1', 'அ', ''), b('paragraph', '', 'a')]), ['அ|', '|a']);
});

test('runaway empty segments collapse, and real content is kept', () => {
  const text = createAlignedBlock('paragraph', 'அ', '');
  const empty = () => createAlignedBlock('heading1');
  const kept = dropRunsOfEmptyBlocks([text, empty(), empty(), empty(), text, empty(), createAlignedBlock('pageBreak')]);
  assert.deepEqual(kept.map((b) => b.type), ['paragraph', 'heading1', 'paragraph', 'heading1', 'pageBreak']);
});
