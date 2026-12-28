import assert from 'node:assert/strict';
import test from 'node:test';
import { Schema } from 'prosemirror-model';
import { EditorState } from 'prosemirror-state';
import { keepToolbarChanges } from './blockFormat';

const names = [
  'paraId', 'styleId', 'outlineLevel', 'numPr', 'lineSpacing', 'indentLeft', 'indentFirstLine', 'hangingIndent',
  'pageBreakBefore', 'listIsBullet', 'listNumFmt', 'listMarker', 'listMarkerFontFamily', 'listAbstractNumId',
  'listLevelNumFmts', '_originalFormatting',
];
const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: { content: 'text*', attrs: Object.fromEntries(names.map((n) => [n, { default: null }])) },
    text: {},
  },
});
const open = (...attrs: object[]) =>
  EditorState.create({ doc: schema.nodes.doc.create(null, attrs.map((a, i) => schema.nodes.paragraph.create({ paraId: `p${i}`, ...a }))) });
/** What the panel's toolbar does, followed by the correction. */
const press = (state: EditorState, change: object, count = state.doc.childCount) => {
  const tr = state.tr;
  for (let i = 0; i < count; i++) tr.setNodeMarkup(i * 2, undefined, { ...tr.doc.child(i).attrs, ...change });
  const next = state.apply(tr);
  const kept = keepToolbarChanges(state.doc, next);
  return kept ? next.apply(kept) : next;
};
const bullets = { numPr: { numId: 1, ilvl: 0 } };
const numbers = { numPr: { numId: 2, ilvl: 0 } };
const ids = (s: EditorState) => [0, 1].map((i) => s.doc.maybeChild(i)?.attrs.numPr?.numId);

test('spacing and indents set in a panel are copied to where saving looks', () => {
  const next = press(open({ lineSpacing: 240, _originalFormatting: { lineSpacing: 240, alignment: 'left' } }), { lineSpacing: 480, indentLeft: 720 });
  assert.deepEqual(next.doc.child(0).attrs._originalFormatting, { lineSpacing: 480, alignment: 'left', indentLeft: 720 });
  const state = open({ lineSpacing: 240 });
  assert.equal(keepToolbarChanges(state.doc, state.apply(state.tr.insertText('a', 1))), null);
});

test('list buttons in a panel use lists that exist in the file, and turn off again', () => {
  const on = press(open({ styleId: 'Quote' }, {}), bullets);
  assert.deepEqual(ids(on), [9001, 9001]);
  assert.equal(on.doc.child(0).attrs.styleId, 'Quote');
  assert.equal(on.doc.child(0).attrs._originalFormatting.numPr.numId, 9001);
  assert.deepEqual(ids(press(on, numbers)), [9002, 9002]);
  assert.deepEqual(ids(press(on, bullets)), [undefined, undefined]);
});

test('a selection that is only partly a list becomes a list throughout', () => {
  assert.deepEqual(ids(press(press(open({}, {}), bullets, 1), bullets)), [9001, 9001]);
});
