import assert from 'node:assert/strict';
import test from 'node:test';
import { Schema, type Node as PMNode } from 'prosemirror-model';
import { EditorState } from 'prosemirror-state';
import { changedRange, resolveChanges, setParagraphText, visibleText } from './units';

const revision = { attrs: { revisionId: { default: 0 }, author: { default: '' }, date: { default: null } } };
const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: { content: 'inline*', attrs: { paraId: { default: null } } },
    text: { group: 'inline' },
    hardBreak: { group: 'inline', inline: true },
    image: { group: 'inline', inline: true },
  },
  marks: { bold: {}, insertion: revision, deletion: revision },
});
const bold = schema.marks.bold.create();
const start = (...content: PMNode[]) =>
  EditorState.create({ doc: schema.nodes.doc.create(null, schema.nodes.paragraph.create(null, content)) });
let id = 0;
const tracking = { author: 'R', nextId: () => ++id };
const runs = (doc: any) => {
  const out: string[] = [];
  doc.descendants((n: any) => {
    if (n.isText) out.push(`${n.marks.map((m: any) => m.type.name[0]).join('')}:${n.text}`);
    else if (n.isInline) out.push(n.type.name);
  });
  return out;
};

test('only whole words that changed are replaced', () => {
  assert.deepEqual(changedRange('one two three', 'one six three'), { start: 4, end: 7, insert: 'six' });
  assert.deepEqual(changedRange('one', 'one two'), { start: 3, end: 3, insert: ' two' });
  // The two words share their first letters: the cut must not land inside a Tamil cluster.
  assert.deepEqual(changedRange('இது சென்னை நகரம்', 'இது செல்வம் நகரம்'), { start: 4, end: 10, insert: 'செல்வம்' });
});

test('changing words keeps the formatting and pictures around them', () => {
  const state = start(schema.text('Hello ', [bold]), schema.nodes.image.create(), schema.text('big world'));
  const tr = state.tr;
  setParagraphText(tr, 0, 'Hello small world', [], null);
  assert.deepEqual(runs(tr.doc), ['b:Hello ', 'image', ':small world']);
});

test('text written to a blank paragraph uses the given formatting and line breaks', () => {
  const tr = start().tr;
  setParagraphText(tr, 0, 'a\nb', [bold], null);
  assert.deepEqual(runs(tr.doc), ['b:a', 'hardBreak', 'b:b']);
});

test('a tracked replacement can be accepted or rejected', () => {
  const tr = start(schema.text('The Service Provider agrees')).tr;
  setParagraphText(tr, 0, 'The Vendor agrees', [], tracking);
  assert.deepEqual(runs(tr.doc), [':The ', 'd:Service Provider', 'i:Vendor', ': agrees']);
  assert.equal(visibleText(tr.doc.firstChild!), 'The Vendor agrees');
  const ids = new Set<number>();
  tr.doc.descendants((n) => void n.marks.forEach((m) => ids.add(m.attrs.revisionId)));
  assert.equal(ids.size, 2, 'a shared id would be saved to Word as a move');

  const accepted = EditorState.create({ doc: tr.doc }).tr;
  resolveChanges(accepted, 0, accepted.doc.content.size, true);
  assert.deepEqual(runs(accepted.doc), [':The Vendor agrees']);
  const rejected = EditorState.create({ doc: tr.doc }).tr;
  resolveChanges(rejected, 0, rejected.doc.content.size, false);
  assert.deepEqual(runs(rejected.doc), [':The Service Provider agrees']);
});

test('editing a tracked insertion again does not leave struck-out leftovers', () => {
  const tr = start(schema.text('The old end')).tr;
  setParagraphText(tr, 0, 'The new end', [], tracking);
  setParagraphText(tr, 0, 'The newest end', [], tracking);
  assert.equal(visibleText(tr.doc.firstChild!), 'The newest end');
  const rejected = EditorState.create({ doc: tr.doc }).tr;
  resolveChanges(rejected, 0, rejected.doc.content.size, false);
  assert.equal(rejected.doc.textContent, 'The old end');
});
