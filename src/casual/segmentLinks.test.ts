import assert from 'node:assert/strict';
import test from 'node:test';
import type { LanguageSide } from '../types/document';
import { createLink, createParaId, linkByPosition, orderLinks, otherSide, reconcileLinks, type Para, type SegmentLink } from './segmentLinks';

const p = (id: string, text = id, kind: Para['kind'] = 'text'): Para => ({ id, text, kind });

/** Two in-memory editors that apply mirror ops the way the page does. */
function setup(ta: Para[], en: Para[]) {
  const docs = { ta, en };
  let links: SegmentLink[] = linkByPosition(ta, en);
  let removed: SegmentLink[] = [];
  let n = 0;
  return {
    docs,
    get links() { return links; },
    edit(side: LanguageSide, now: Para[]) {
      const other = otherSide(side);
      const result = reconcileLinks(links, side, docs[side], now, docs[other], { newId: () => `new${++n}`, removed });
      docs[side] = now;
      links = result.links;
      removed = result.removed;
      for (const op of result.ops) {
        const doc = [...docs[other]];
        if (op.kind === 'removeBlank') {
          docs[other] = doc.filter((x) => x.id !== op.id);
        } else {
          const at = doc.findIndex((x) => x.id === op.anchorId);
          assert.ok(at >= 0, 'anchor exists');
          doc.splice(op.place === 'after' ? at + 1 : at, 0, p(op.newId, ''));
          docs[other] = doc;
        }
      }
      // Reconciling either side again must be a no-op: this is the anti-runaway guarantee.
      for (const s of ['ta', 'en'] as const) {
        const again = reconcileLinks(links, s, docs[s], docs[s], docs[otherSide(s)]);
        assert.deepEqual(again.ops, []);
        assert.equal(again.links.length, links.length);
      }
      return result.ops;
    },
    /** Deletes a pair from both languages at once, as the ribbon does. */
    deletePair(i: number) {
      const [link] = links.splice(i, 1);
      removed.push(link);
      for (const side of ['ta', 'en'] as const) docs[side] = docs[side].filter((x) => x.id !== link[side]);
    },
    pairs: () => links.map((l) => `${l.ta}-${l.en}`),
  };
}
const three = () => setup([p('t1'), p('t2'), p('t3')], [p('e1'), p('e2'), p('e3')]);

test('typing never creates segments', () => {
  const s = three();
  assert.deepEqual(s.edit('ta', [p('t1', 'changed'), p('t2'), p('t3')]), []);
  assert.deepEqual(s.pairs(), ['t1-e1', 't2-e2', 't3-e3']);
});

test('split adds one blank counterpart in the right place', () => {
  const s = three();
  s.edit('ta', [p('t1', 't'), p('tx', '1'), p('t2'), p('t3')]);
  assert.deepEqual(s.pairs(), ['t1-e1', 'tx-new1', 't2-e2', 't3-e3']);
  assert.deepEqual(s.docs.en.map((x) => x.id), ['e1', 'new1', 'e2', 'e3']);
});

test('Enter at paragraph start keeps the text linked to its translation', () => {
  const s = three();
  s.edit('ta', [p('t1'), p('t2', ''), p('tx', 't2'), p('t3')]);
  assert.deepEqual(s.pairs(), ['t1-e1', 't2-new1', 'tx-e2', 't3-e3']);
  assert.deepEqual(s.docs.en.map((x) => x.id), ['e1', 'new1', 'e2', 'e3']);
});

test('Enter at the very start of the document inserts before', () => {
  const s = three();
  s.edit('en', [p('e1', ''), p('ex', 'e1'), p('e2'), p('e3')]);
  assert.deepEqual(s.docs.ta.map((x) => x.id), ['new1', 't1', 't2', 't3']);
});

test('merge keeps the translation as a gap, and undo reconnects it', () => {
  const s = three();
  s.edit('ta', [p('t1', 't1t2'), p('t3')]);
  assert.deepEqual(s.pairs(), ['t1-e1', 'null-e2', 't3-e3']);
  assert.equal(s.docs.en.length, 3);
  s.edit('ta', [p('t1'), p('t2'), p('t3')]);
  assert.deepEqual(s.pairs(), ['t1-e1', 't2-e2', 't3-e3']);
});

test('undoing a split removes the blank counterpart', () => {
  const s = three();
  s.edit('ta', [p('t1', 't'), p('tx', '1'), p('t2'), p('t3')]);
  s.edit('ta', [p('t1'), p('t2'), p('t3')]);
  assert.deepEqual(s.docs.en.map((x) => x.id), ['e1', 'e2', 'e3']);
});

test('several paragraphs pasted at once stay in order', () => {
  const s = three();
  s.edit('ta', [p('t1'), p('a'), p('b'), p('t2'), p('t3')]);
  assert.deepEqual(s.docs.en.map((x) => x.id), ['e1', 'new1', 'new2', 'e2', 'e3']);
});

test('a new table is mirrored as a table', () => {
  const s = three();
  const ops = s.edit('ta', [p('t1'), p('Tx', 'cells', 'table'), p('t2'), p('t3')]);
  assert.deepEqual(ops.map((o) => o.kind === 'insert' && o.newId), ['Tnew1']);
});

test('undoing a delete from both languages restores the same pair, with no extra lines', () => {
  const s = three();
  const id = s.links[1].id;
  s.deletePair(1);
  assert.deepEqual(s.pairs(), ['t1-e1', 't3-e3']);
  // Undo reaches both editors before either is reconciled, so do the same here.
  const restore = [p('t1'), p('t2'), p('t3')];
  assert.deepEqual(s.edit('ta', restore), []);
  assert.deepEqual(s.edit('en', [p('e1'), p('e2'), p('e3')]), []);
  assert.deepEqual(s.pairs(), ['t1-e1', 't2-e2', 't3-e3']);
  assert.equal(s.links[1].id, id);
});

test('repeated undo and redo in both languages at once keeps pairs together', () => {
  for (const [ta2, en2] of [['x', 'y'], ['', ''], ['x', '']]) {
    const full = { ta: [p('t1'), p('t2', ta2), p('t3')], en: [p('e1'), p('e2', en2), p('e3')] };
    const without = { ta: [full.ta[0], full.ta[2]], en: [full.en[0], full.en[2]] };
    let links = full.ta.map((x, i) => createLink(x.id, full.en[i].id));
    let removed: SegmentLink[] = [];
    let docs = full;
    const id = links[1].id;
    const go = (to: typeof full) => {
      const seen = { ...docs };
      for (const side of ['ta', 'en'] as const) {
        const other = otherSide(side);
        const result = reconcileLinks(links, side, seen[side], to[side], seen[other], {
          removed, oppositeIds: new Set(to[other].map((x) => x.id)),
        });
        seen[side] = to[side];
        assert.deepEqual(result.ops, []);
        ({ links, removed } = result);
      }
      docs = to;
    };
    for (let i = 0; i < 3; i++) {
      go(without);
      assert.equal(links.length, 2);
      go(full);
      assert.deepEqual(links.map((l) => [l.ta, l.en]), [['t1', 'e1'], ['t2', 'e2'], ['t3', 'e3']]);
      assert.equal(links[1].id, id);
    }
  }
});

test('an undone split comes back with the same pair id on redo', () => {
  const s = three();
  const split = [p('t1', 't'), p('tx', '1'), p('t2'), p('t3')];
  s.edit('ta', split);
  const id = s.links[1].id;
  s.edit('ta', [p('t1'), p('t2'), p('t3')]);
  s.edit('ta', split);
  assert.equal(s.links[1].id, id);
  assert.equal(s.docs.en.length, 4);
});

test('blank lines and tables do not push later pairs out of step', () => {
  const pairs = (ta: Para[], en: Para[]) => linkByPosition(ta, en).map((l) => `${l.ta}-${l.en}`);
  assert.deepEqual(pairs([p('t1'), p('tb', ''), p('t2')], [p('e1'), p('e2')]), ['t1-e1', 'tb-null', 't2-e2']);
  assert.deepEqual(pairs([p('t1'), p('t2')], [p('e1'), p('eb', ' '), p('e2')]), ['t1-e1', 'null-eb', 't2-e2']);
  assert.deepEqual(pairs([p('t1'), p('t2')], [p('e1'), p('e2', '')]), ['t1-e1', 't2-e2']);
  assert.deepEqual(
    pairs([p('t1'), p('T', 'x', 'table'), p('t2')], [p('e1'), p('extra'), p('E', 'x', 'table'), p('e2')]),
    ['t1-e1', 'null-extra', 'T-E', 't2-e2']
  );
  assert.deepEqual(pairs([p('T', 'x', 'table'), p('t1')], [p('e1')]), ['T-null', 't1-e1']);
});

test('pairs follow the Tamil order after a move, and gaps stay with their neighbour', () => {
  const links = [createLink('a', '1'), createLink(null, 'x'), createLink('b', '2')];
  assert.equal(orderLinks(links, [p('a'), p('b')]), links);
  assert.deepEqual(orderLinks(links, [p('b'), p('a')]).map((l) => l.en), ['2', '1', 'x']);
});

test('reopening pairs unknown paragraphs without adding any', () => {
  const ta = [p('t1'), p('t2')];
  const en = [p('e1'), p('e2')];
  const one = reconcileLinks([createLink('t1', 'e1')], 'ta', ta, ta, en, { mirror: false });
  const two = reconcileLinks(one.links, 'en', en, en, ta, { mirror: false });
  assert.deepEqual([...one.ops, ...two.ops], []);
  assert.deepEqual(two.links.map((l) => `${l.ta}-${l.en}`), ['t1-e1', 't2-e2']);
});

test('ids are valid Word paragraph ids', () => {
  for (let i = 0; i < 500; i++) {
    const id = createParaId();
    assert.match(id, /^[0-9A-F]{8}$/);
    assert.ok(parseInt(id, 16) > 0 && parseInt(id, 16) < 0x80000000);
  }
});
