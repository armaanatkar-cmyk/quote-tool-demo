import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyKnownEdit, previewLayoutEdit } from '../src/layout-edit.mjs';
import { layoutReview } from '../src/measured-layout.mjs';
import { expandConstruct, arrangeSolids, solidName, FURNITURE } from '../public/shapes.js';

const STAIR = { template: 'stair', unit: 'mm', risers: 18, riser: 180, rise: 3240, run: 280, width: 1000, shape: 'l_left', lowerRisers: 10, landing: 1100, stringer: 'steel', rail: 'glass', railHeight: 1100, topGuard: 1000, treadMaterial: 'wood', openRisers: true, wallSide: 'none' };
const CONSTRUCTS = {
  stair: STAIR,
  railing: { template: 'railing' },
  ...Object.fromEntries(Object.keys(FURNITURE).map((key) => [key, { template: key }])),
  pieces: { template: 'pieces', pieces: [{ name: 'Leg', shape: 'box', w: 50, h: 400, d: 50, x: 0, y: 0, z: 0 }, { name: 'Top', shape: 'box', w: 600, h: 30, d: 400, x: 0, y: 400, z: 0 }] },
};
const layoutOf = (construct, label = 'Thing') => ({
  source: 'test', title: 'T', arrangement: 'composed', overall: { width: null, height: 3240, depth: null, unit: 'mm' }, issues: [],
  parts: [{ label, kind: 'custom', quantity: 1, width: null, height: 3240, depth: null, unit: 'mm', slope: 'none', inQuote: true, place: [{ rel: 'on_floor', ref: 'floor' }], construct }],
});
const piecesIn = (layout) => { const [part] = layout.parts; return arrangeSolids(expandConstruct(part.construct, { unit: 'mm' }).solids, { hidden: part.hidden, unit: 'mm' }).map(solidName); };
const allPieces = (construct) => expandConstruct(construct, { unit: 'mm' }).solids.map(solidName);

test('on every kind of drawn object, selecting any piece and saying "remove" removes exactly that piece', () => {
  for (const [kind, construct] of Object.entries(CONSTRUCTS)) {
    const names = allPieces(construct);
    assert.ok(names.length > 0, kind);
    for (const text of ['remove', 'delete it']) for (const name of names) {
      const layout = layoutOf(construct);
      const result = applyKnownEdit(layout, text, [`Thing · ${name}`]);
      if (names.length === 1) { assert.equal(result.changed, false, `${kind}: last piece is kept`); continue; }
      assert.equal(result.changed, true, `${kind} · ${name} · ${text}`);
      assert.deepEqual(piecesIn(result.layout), names.filter((item) => item !== name), `${kind} · ${name}`);
    }
  }
});

test('the removed piece can be put back, and removing twice says it is already off', () => {
  const layout = layoutOf(CONSTRUCTS.table);
  const [first] = allPieces(CONSTRUCTS.table);
  const off = applyKnownEdit(layout, 'remove', [`Thing · ${first}`]).layout;
  assert.equal(applyKnownEdit(off, 'remove', [`Thing · ${first}`])?.changed, false);
  const back = applyKnownEdit(off, `put the ${first.toLowerCase()} back`, [`Thing · ${first}`]);
  assert.equal(back.changed, true);
  assert.deepEqual(piecesIn(back.layout), allPieces(CONSTRUCTS.table));
});

test('the staircase handrail from the workshop: bare "remove" works and the model is never asked', async () => {
  const base = layoutReview(layoutOf(STAIR, 'Open-Riser Floating Staircase')).layout;
  const result = await previewLayoutEdit({ layout: base, text: 'remove', selected: ['Open-Riser Floating Staircase · Handrail (top guard)'], edit: async () => { throw Error('the model must not be called'); } });
  assert.equal(result.changed, true);
  assert.match(result.reply, /Removed Handrail \(top guard\)/);
  assert.ok(!piecesIn(result.layout).includes('Handrail (top guard)'));
  assert.ok(piecesIn(result.layout).some((name) => /Glass panel/.test(name)), 'only the selected piece goes');
});

test('a name in the sentence works without "it", several selected pieces go together, and measurements are left to the model', () => {
  const names = allPieces(STAIR);
  const handrail = names.find((n) => /Handrail/.test(n)), post = names.find((n) => /Baluster|Glass panel/.test(n));
  const both = applyKnownEdit(layoutOf(STAIR), 'remove them', [`Thing · ${handrail}`, `Thing · ${post}`]);
  assert.deepEqual(piecesIn(both.layout), names.filter((n) => n !== handrail && n !== post));
  assert.equal(applyKnownEdit(layoutOf(STAIR), 'make the handrail 40 in higher', [`Thing · ${handrail}`])?.changed ?? false, false);
});

test('removing every piece of one object takes the object off when other objects remain; the only object is kept', () => {
  const two = layoutOf(CONSTRUCTS.pieces); two.parts.push({ ...structuredClone(two.parts[0]), label: 'Other', construct: CONSTRUCTS.table });
  const first = applyKnownEdit(two, 'remove', ['Thing · Piece 1']).layout;
  const second = applyKnownEdit(first, 'remove', ['Thing · Piece 2']);
  assert.deepEqual(second.layout.parts.map((p) => p.label), ['Other']);
  const only = layoutOf(CONSTRUCTS.pieces);
  const kept = applyKnownEdit(applyKnownEdit(only, 'remove', ['Thing · Piece 1']).layout, 'remove', ['Thing · Piece 2']);
  assert.equal(kept.changed, false);
});

test('"remove the top guard" and "remove the railing" with nothing selected change the stair rail settings', () => {
  const top = applyKnownEdit(layoutOf(STAIR), 'remove the top guard', []);
  assert.equal(top.layout.parts[0].construct.topGuard, null);
  assert.equal(top.layout.parts[0].construct.rail, 'glass');
  const rail = applyKnownEdit(layoutOf(STAIR), 'remove the glass railing', []);
  assert.equal(rail.layout.parts[0].construct.rail, 'none');
  assert.ok(!(layoutReview(rail.layout).layout.parts[0].construct.topGuard > 0));
});

test('cabinets keep their own component rules (no construct, so this rule steps aside)', () => {
  const cabinet = { source: 't', title: 'T', arrangement: 'composed', overall: { width: 800, height: 2000, depth: 400, unit: 'mm' }, issues: [], parts: [{ label: 'Pantry', width: 800, height: 2000, depth: 400, unit: 'mm', quantity: 1, kind: 'cabinet', inQuote: true, place: [{ rel: 'on_floor', ref: 'floor' }] }] };
  assert.equal(applyKnownEdit(cabinet, 'remove it', ['Pantry · left door'])?.reply.includes('left door') ?? true, true);
});
