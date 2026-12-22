import {test} from 'node:test';
import assert from 'node:assert/strict';
import {accentWall} from './fixtures/whole-wall-layouts.mjs';
import {applyHandleRequest, applySideRequest, previewLayoutEdit} from '../src/layout-edit.mjs';
import {layoutViews} from '../public/measured-layout.js';

test('a named piece and a photo are passed to the drawing editor, and a clean change is kept', async () => {
  let request = '', seen = 0;
  const result = await previewLayoutEdit({
    layout: accentWall,
    text: 'remove it',
    selected: ['Left cabinet', 'Not a piece'],
    photos: [{name:'shelf.jpg', mediaType:'image/jpeg', data:'abc'}],
    edit: async (_layout, sentence, photos) => {
      request = sentence;
      seen = photos.length;
      return {request:true, reply:'Removed Left cabinet.', layout:{...accentWall, issues:[], parts:accentWall.parts.filter(p => p.label !== 'Left cabinet')}};
    },
  });
  assert.match(request, /Selected pieces: Left cabinet\./);
  assert.match(request, /remove it/);
  assert.match(request, /Do not invent a measurement from a photo/);
  assert.equal(seen, 1);
  assert.equal(result.changed, true);
  assert.equal(result.layout.parts.some(p => p.label === 'Left cabinet'), false);
});

test('a change that leaves a piece floating is refused and the drawing stays', async () => {
  const result = await previewLayoutEdit({
    layout: accentWall,
    text: 'float a box',
    selected: [],
    photos: [],
    edit: async () => ({request:true, reply:'I put a box in mid-air.', layout:{...accentWall, issues:[], parts:[...accentWall.parts, {label:'Loose box', kind:'cabinet', width:20, height:20, depth:12, unit:'in', quantity:1, place:[{rel:'on_floor', gap:50}]}]}}),
  });
  assert.equal(result.changed, false);
  assert.equal(result.layout, null);
  assert.match(result.reply, /kept the drawing/i);
});

test('remove all handles turns the drawn handles off without asking the model', async () => {
  let called = false;
  const result = await previewLayoutEdit({
    layout: accentWall,
    text: 'remove all handles',
    selected: ['Right cabinet'],
    photos: [],
    edit: async () => { called = true; return {request:true, reply:'Not found', layout:null}; },
  });
  assert.equal(called, false);
  assert.equal(result.changed, true);
  assert.match(result.reply, /Removed the handles/);
  assert.equal(result.layout.parts.every(part => part.handles === false), true);
  const bars = (svg) => (svg.match(/stroke-width="2\.4"/g) ?? []).length;
  assert.ok(bars(layoutViews(accentWall).front.svg) > 0);
  assert.equal(bars(layoutViews(result.layout).front.svg), 0);
  const one = applyHandleRequest(accentWall, 'remove the handles', ['Left cabinet']);
  assert.equal(one.layout.parts.find(part => part.label === 'Left cabinet').handles, false);
  assert.equal(one.layout.parts.find(part => part.label === 'Right cabinet').handles, undefined);
  const back = applyHandleRequest(one.layout, 'put the handles back', ['Left cabinet']);
  assert.equal(back.layout.parts.find(part => part.label === 'Left cabinet').handles, undefined);
});

test('remove the left side of a named pull-out drops that wall and leaves the other pieces', async () => {
  let called = false;
  const layout = {
    ...accentWall,
    parts: accentWall.parts.map(part => part.label === 'Right cabinet' ? {...part, label: 'Right tall bay', fronts: {kind: 'pull-outs', count: 1}} : part),
  };
  const result = await previewLayoutEdit({
    layout,
    text: 'remove the left side part of the big pull out on the right tall bay',
    selected: [],
    photos: [],
    edit: async () => { called = true; return {request:true, reply:'Removed the left partition.', layout}; },
  });
  assert.equal(called, false);
  assert.equal(result.changed, true);
  assert.equal(result.layout.parts.find(part => part.label === 'Right tall bay').sides.left, false);
  assert.equal(result.layout.parts.find(part => part.label === 'Left cabinet').sides, undefined);
  const back = applySideRequest(result.layout, 'put the left side back on the right tall bay', []);
  assert.equal(back.layout.parts.find(part => part.label === 'Right tall bay').sides, undefined);
});

test('a selected component is removed in code, and a model rewrite cannot change a neighbor', async () => {
  let called = false;
  const door = await previewLayoutEdit({
    layout: accentWall,
    text: 'remove it',
    selected: ['Left cabinet · left door'],
    photos: [],
    edit: async () => { called = true; return {request:true, reply:'Not found', layout:null}; },
  });
  assert.equal(called, false);
  assert.equal(door.changed, true);
  assert.deepEqual(door.layout.parts.find(part => part.label === 'Left cabinet').hidden, ['left door']);
  const side = await previewLayoutEdit({
    layout: accentWall,
    text: 'remove it',
    selected: ['Right cabinet · pull-out left side'],
    photos: [],
    edit: async () => { called = true; return {request:true, layout:null, reply:''}; },
  });
  assert.equal(side.layout.parts.find(part => part.label === 'Right cabinet').sides.left, false);
  const wall = await previewLayoutEdit({
    layout: accentWall,
    text: 'remove the wall',
    selected: ['Right cabinet · pull-out left side', 'Right cabinet · pull-out'],
    photos: [],
    edit: async () => { called = true; return {request:true, reply:'Removed a partition.', layout:null}; },
  });
  assert.equal(called, false);
  assert.equal(wall.changed, true);
  assert.equal(wall.layout.parts.find(part => part.label === 'Right cabinet').sides.left, false);
  const right = wall.layout.parts.find(part => part.label === 'Right cabinet');
  assert.equal(right.sides.left, false);
  assert.equal(right.sides.right, false);
  assert.ok(right.hidden.includes('pull-out back'));
  assert.equal(right.hidden.includes('pull-out'), false);
  assert.equal(side.layout.parts.find(part => part.label === 'Left cabinet').sides, undefined);
  const widened = accentWall.parts.map(part => part.label === 'TV' ? {...part, width: 1} : part.label === 'Left cabinet' ? {...part, fronts: {kind:'drawers', count: 2}} : part);
  const guarded = await previewLayoutEdit({
    layout: accentWall,
    text: 'make the Left cabinet drawers',
    selected: [],
    photos: [],
    edit: async () => ({request:true, reply:'Changed both.', layout:{...accentWall, issues:[], parts:widened}}),
  });
  assert.equal(guarded.changed, true);
  assert.equal(guarded.layout.parts.find(part => part.label === 'TV').width, accentWall.parts.find(part => part.label === 'TV').width);
  assert.deepEqual(guarded.layout.parts.find(part => part.label === 'Left cabinet').fronts, {kind:'drawers', count: 2});
});

test('a sentence that is not a change, or a failed edit, leaves the drawing alone', async () => {
  const question = await previewLayoutEdit({layout:accentWall, text:'what is this?', selected:[], photos:[], edit:async () => ({request:false, reply:'', layout:null})});
  assert.equal(question.changed, false);
  assert.match(question.reply, /add, remove, or change/);
  const failed = await previewLayoutEdit({layout:accentWall, text:'remove it', selected:['TV'], photos:[], edit:async () => { throw Error('model down'); }});
  assert.equal(failed.changed, false);
  assert.equal(failed.layout, null);
  assert.match(failed.reply, /kept the drawing/i);
});
