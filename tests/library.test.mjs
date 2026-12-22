import {test} from 'node:test';
import assert from 'node:assert/strict';
import {expandConstruct,constructChecks,arrangeSolids,FURNITURE,pieceShapeOf} from '../public/shapes.js';
import {coerceLayout} from '../src/measured-layout.mjs';
import {constructOf,compositionSizes} from '../public/layout-model.js';

const layoutOf=(construct,extra={})=>coerceLayout({title:'x',overall:{width:60,height:40,depth:30,unit:'in'},parts:[{label:'Thing',kind:'custom',width:60,height:40,depth:30,unit:'in',quantity:1,construct,...extra}]});
const errors=(c,s)=>constructChecks(c,{...s,unit:'in'}).filter(i=>i.level==='error');

test('plain words for shapes are understood: square, disc, ball, wedge, bracket', () => {
 for(const [word,shape] of [['square','box'],['Panel','box'],['disc','cylinder'],['ball','sphere'],['funnel','cone'],['wedge','triangle'],['archway','arch'],['bracket','lshape'],['polygon','prism']])assert.equal(pieceShapeOf(word),shape,word);
 assert.equal(pieceShapeOf('banana'),null);
});

test('a square with only a side and a thickness still becomes a box', () => {
 const layout=layoutOf({template:'pieces',unit:'in',pieces:[{shape:'square',label:'Plate',side:12,thickness:1}]});
 const c=constructOf(layout.parts[0]);
 assert.equal(c.template,'pieces');
 assert.deepEqual([c.pieces[0].shape,c.pieces[0].w,c.pieces[0].h,c.pieces[0].d],['box',12,12,1]);
 const made=expandConstruct(c,{unit:'in'});
 assert.equal(made.solids.length,1);
});

test('spheres, cones, triangles, arches and L-brackets are drawn as real pieces', () => {
 const layout=layoutOf({template:'pieces',unit:'in',pieces:[
  {shape:'ball',label:'Ball',diameter:6,x:0,y:0,z:0},
  {shape:'cone',label:'Cone',diameter:6,length:10,x:10,y:0,z:0},
  {shape:'triangle',label:'Gusset',w:8,h:8,d:1,x:20,y:0,z:0},
  {shape:'arch',label:'Arch',w:12,h:14,d:2,x:30,y:0,z:0},
  {shape:'bracket',label:'Bracket',w:6,h:6,d:1,x:46,y:0,z:0},
 ]});
 const c=constructOf(layout.parts[0]);
 assert.deepEqual(c.pieces.map(p=>p.shape),['sphere','cone','triangle','arch','lshape']);
 const made=expandConstruct(c,{unit:'in'});
 assert.deepEqual(made.solids.map(s=>s.shape),['sphere','cone','prism','prism','prism']);
 for(const s of made.solids){assert.ok(s.w>0&&s.h>0&&s.d>0,s.label);}
 assert.ok(made.bbox.w>40*25.4*0.95);
});

test('every ready-made piece of furniture draws separately named, touching pieces', () => {
 for(const template of Object.keys(FURNITURE)){
  const made=expandConstruct({template,unit:'in'},{});
  assert.ok(made.solids.length>=4,template);
  const names=made.solids.map(s=>s.label);
  assert.equal(new Set(names).size,names.length,`${template} names are unique`);
  assert.equal(errors({template,unit:'in'},{}).length,0,template);
  const layout=layoutOf({template,unit:'in',width:48,height:36,depth:20});
  assert.equal(constructOf(layout.parts[0]).template,template);
  assert.equal(layout.parts[0].kind,'custom');
 }
 const table=expandConstruct({template:'table',unit:'in',width:60,depth:30,height:30},{});
 assert.equal(Math.round(table.bbox.w/25.4),60);
 assert.equal(Math.round(table.bbox.h/25.4),30);
 assert.ok(expandConstruct({template:'table',unit:'in',shape:'round'},{}).solids.some(s=>s.shape==='cyl'));
 const shelves=expandConstruct({template:'shelving',unit:'in',width:36,height:72,depth:12,shelves:4},{});
 assert.equal(shelves.solids.filter(s=>/^Shelf /.test(s.label)).length,4);
 assert.ok(!expandConstruct({template:'shelving',unit:'in',back:false},{}).solids.some(s=>s.label==='Back panel'));
});

test('two pieces with the same name are numbered so each can be picked alone', () => {
 const made=expandConstruct({template:'pieces',unit:'in',pieces:[{shape:'box',label:'Leg',w:2,h:20,d:2,x:0,y:0,z:0,repeat:{n:3,dx:10}},{shape:'box',label:'Top',w:30,h:2,d:2,x:0,y:20,z:0}]},{});
 assert.deepEqual(made.solids.map(s=>s.label).sort(),['Leg 1','Leg 2','Leg 3','Top']);
});

test('hiding and moving a recipe piece works the same as for cabinets, in the drawing sizes too', () => {
 const layout=layoutOf({template:'table',unit:'in',width:60,depth:30,height:30},{hidden:['Leg 1'],shifts:[{name:'Top',x:0,y:5,z:0}]});
 const part=layout.parts[0],sized=compositionSizes(layout)[0];
 assert.ok(!sized.solids.some(s=>s.label==='Leg 1'));
 const top=sized.solids.find(s=>s.label==='Top'),plain=expandConstruct(constructOf(part),{}).solids.find(s=>s.label==='Top');
 assert.equal(Math.round((top.y-plain.y)/25.4),5);
 assert.equal(arrangeSolids(expandConstruct(constructOf(part),{}).solids,{}).length,expandConstruct(constructOf(part),{}).solids.length);
});
