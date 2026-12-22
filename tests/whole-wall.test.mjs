import {test} from 'node:test';
import assert from 'node:assert/strict';
import {layoutReview,coerceLayout,applyLayoutEdits,scopeInventory,layoutQuestion} from '../src/measured-layout.mjs';
import {placeParts,compositionChecks,looksLikeRow,dragLayout,findPart,movePiece,moveComponent} from '../public/layout-model.js';
import {layoutViews,measuredLayoutHtml,layoutGeometry,handleSpecs} from '../public/measured-layout.js';
import {withMissingObjects} from '../src/photos.mjs';
import {answer,editLayout} from '../src/agent.mjs';
import {accentWall,kitchenWall,bookcase,windowSeat} from './fixtures/whole-wall-layouts.mjs';
const IN=25.4,inches=v=>Math.round(v/IN*10)/10;
const at=(layout,label)=>{const {pos}=placeParts(layout),i=layout.parts.findIndex(p=>p.label===label);return {x:inches(pos[i].x),y:inches(pos[i].y),z:inches(pos[i].z),guess:pos[i].guessX||pos[i].guessY};};

test('the accent wall is assembled like the photo: cabinets in a row, wall above, TV centred, shelves beside it, insert inside',()=>{
 assert.deepEqual([at(accentWall,'Left cabinet').x,at(accentWall,'Fireplace cabinet').x,at(accentWall,'Right cabinet').x],[0,36,108]);
 for(const label of ['Left cabinet','Fireplace cabinet','Right cabinet'])assert.equal(at(accentWall,label).y,0);
 assert.deepEqual(at(accentWall,'Wood slat accent wall'),{x:0,y:26,z:0,guess:false});
 const tv=at(accentWall,'TV');assert.equal(tv.x,(144-65)/2);assert.equal(tv.y,44);assert.equal(tv.z,1.5,'the TV hangs on the face of the slat wall');
 const shelves=at(accentWall,'Floating shelves');assert.equal(shelves.x,39.5+65+4);assert.equal(shelves.y,56);assert.equal(shelves.z,1.5);
 const insert=at(accentWall,'Electric fireplace insert');assert.deepEqual([insert.x,insert.y],[42,4]);
 assert.deepEqual(compositionChecks(accentWall),[]);
 assert.deepEqual(layoutReview(accentWall).layout.issues,[]);
});

test('other whole-wall designs place cleanly: kitchen, bookcase with side shelves, window seat',()=>{
 assert.deepEqual([at(kitchenWall,'Sink base').x,at(kitchenWall,'Range opening').x,at(kitchenWall,'Drawer base').x],[0,36,66]);
 assert.equal(at(kitchenWall,'Countertop').y,34.5);assert.equal(at(kitchenWall,'Upper cabinets').y,54);
 assert.equal(at(bookcase,'Bookcase').x,24);assert.equal(at(bookcase,'Left shelves').x,2);assert.equal(at(bookcase,'Right shelves').x,74);
 assert.equal(at(bookcase,'Right shelves').y,36,'aligned with the left shelves');
 assert.deepEqual([at(windowSeat,'Window').x,at(windowSeat,'Window').y],[12,24]);
 for(const l of [kitchenWall,bookcase,windowSeat])assert.deepEqual(compositionChecks(l),[],l.title);
 // Copies: shelves stack upward by their spacing, drawer bases run to the right.
 const geo=layoutGeometry(bookcase),left=geo.items.filter(it=>it.p.label==='Left shelves');
 assert.equal(left.length,3);assert.deepEqual(left.map(it=>inches(it.y)),[36,51.5,67]);
 assert.deepEqual(layoutGeometry(kitchenWall).items.filter(it=>it.p.label==='Drawer base').map(it=>inches(it.x)),[66,84]);
});

test('positions follow relations, so resizing the TV moves the shelves beside it',()=>{
 const wider=structuredClone(accentWall);wider.parts.find(p=>p.kind==='tv').width=75;
 assert.equal(at(wider,'Floating shelves').x,(144-75)/2+75+4);
 const dragged=dragLayout(accentWall,{kind:'width',index:5,delta:10});
 assert.equal(dragged.parts[5].width,75);assert.equal(dragged.overall.width,144,'a whole wall keeps its overall size');
 assert.deepEqual(dragged.parts.filter((p,i)=>i!==5),accentWall.parts.filter((p,i)=>i!==5));
});

test('references resolve by label, group name or kind; a missing one becomes a plain question',()=>{
 assert.equal(findPart(accentWall,'Base unit',4),'g:Base unit');
 assert.equal(findPart(accentWall,'television',6),5);
 assert.equal(findPart(accentWall,'fireplace cabinet',3),1);
 const lost=structuredClone(accentWall);lost.parts[6].place=[{rel:'right_of',ref:'Mirror'},{rel:'on_floor',gap:50}];
 const checks=compositionChecks(lost);
 assert.ok(checks.includes('Floating shelves: it’s placed by “Mirror”, which isn’t in the drawing. Where does it go?'));
 assert.ok(checks.includes('Floating shelves: where does it sit, left to right?'));
 const noHeight=structuredClone(accentWall);noHeight.parts[6].place=[{rel:'right_of',ref:'TV'}];
 const review=layoutReview(noHeight);
 assert.equal(layoutQuestion(review.layout),'Floating shelves: how high off the floor should it sit?');
 // Once answered, the stale question disappears on the next review.
 assert.equal(layoutQuestion(layoutReview(accentWall).layout),null);
 assert.equal(layoutQuestion(layoutReview({...accentWall,issues:review.layout.issues}).layout),null);
});

test('checks catch overlaps, floating cabinets, pieces past the edges, and rows read as stacks',()=>{
 const overlap=structuredClone(kitchenWall);overlap.parts[2].x=30;
 assert.match(compositionChecks(overlap).join(' '),/Range opening and Drawer base overlap in the drawing/);
 const floating=structuredClone(kitchenWall);floating.parts[4].place=[{rel:'align_left',ref:'Sink base'},{rel:'above',ref:'Sink base',gap:19.5}];
 assert.match(compositionChecks(floating).join(' '),/Upper cabinets looks like it floats/);
 const wide=structuredClone(windowSeat);wide.parts[1].width=80;
 assert.match(compositionChecks(wide).join(' '),/Seat base goes past the overall width/);
 // The original bad reading: three base cabinets, the slat wall and shelves piled into one stack.
 const piled={...accentWall,arrangement:'stacked',parts:accentWall.parts.filter(p=>p.inQuote!==false).map(({place,group,kind,spacing,...p})=>p)};
 assert.equal(looksLikeRow(piled),true);
 assert.match(layoutReview(piled).layout.issues.join(' '),/Should they sit side by side\?/);
 assert.equal(looksLikeRow({...piled,parts:piled.parts.slice(0,1)}),false);
});

test('lenient reading repairs kinds and relations, and a layout with positions becomes a whole wall',()=>{
 const raw={source:'s.png',title:'Wall',overall:{width:'120 in',height:96,depth:18,unit:'inches'},parts:[
  {label:'Base',width:120,height:30,depth:18,kind:'Base Cabinet',group:'Base'},
  {label:'Screen',width:60,height:34,depth:2,kind:'Television',inQuote:false,place:{rel:'centered on',ref:'wall'}},
  {label:'Shelf',width:20,height:2,depth:8,kind:'floating shelves',place:[{rel:'right',ref:'Screen',gap:'3"'},{rel:'nonsense',ref:'x'}],y:'50'},
 ]};
 const l=coerceLayout(raw);
 assert.equal(l.arrangement,'composed');
 assert.deepEqual(l.parts.map(p=>p.kind),['cabinet','tv','shelf']);
 assert.equal(l.parts[1].inQuote,false);assert.deepEqual(l.parts[1].place,[{rel:'center_x',ref:'wall'}]);
 assert.deepEqual(l.parts[2].place,[{rel:'right_of',ref:'Screen',gap:3}]);assert.equal(l.parts[2].y,50);
 // Old layouts read exactly as before.
 const old=coerceLayout({overall:{width:40,height:30,depth:20,unit:'in'},parts:[{label:'A',width:20,height:30,depth:20},{label:'B',width:20,height:30,depth:20}]});
 assert.equal(old.arrangement,'side_by_side');assert.equal(old.parts[0].kind,undefined);
});

test('typed edits keep what each part is and where it sits, converting offsets to the new unit',()=>{
 const edits={unit:'cm',overall:{width:365.76,height:274.32,depth:45.72},parts:accentWall.parts.map(p=>({width:p.width*2.54,height:p.height*2.54,depth:p.depth*2.54,quantity:p.quantity}))};
 const next=applyLayoutEdits(accentWall,edits);
 assert.equal(next.parts[5].kind,'tv');assert.equal(next.parts[5].inQuote,false);assert.equal(next.parts[0].group,'Base unit');
 assert.deepEqual(next.parts[6].place,[{rel:'right_of',ref:'TV',gap:10.16},{rel:'on_top_of',ref:'Fireplace cabinet',gap:76.2}]);
 assert.equal(next.parts[6].spacing,30.48);
 assert.equal(at(next,'Floating shelves').x,at(accentWall,'Floating shelves').x);
});

test('pricing counts built pieces with the one hours formula; a TV or client insert adds no materials',()=>{
 const inv=scopeInventory(accentWall);
 assert.equal(inv.boxes,3);assert.equal(inv.pullOuts,0);assert.equal(inv.doors,4);
 assert.match(inv.text,/Shown in the drawing but NOT supplied or priced \(only fit-up labour\): Electric fireplace insert, TV\./);
 assert.match(inv.text,/Also built: Wood slat accent wall: 144 × 82 in, about 82 sq ft; 2 × Floating shelves/);
 assert.doesNotMatch(inv.text,/Slides:/);
 const task=name=>inv.tasks.find(t=>t.task.startsWith(name));
 assert.deepEqual([task('Floating shelves').low,task('Floating shelves').high],[3,5]);
 assert.deepEqual([task('Openings, blocking').low,task('Openings, blocking').high],[2,3]);
 assert.ok(task('Lay out, cut and fix wall panelling').low>11);
 // Removing the TV changes only the fit-up row, never the cabinet hours.
 const noTv={...accentWall,parts:accentWall.parts.filter(p=>p.kind!=='tv')};
 const without=scopeInventory(noTv);
 assert.equal(inv.hours.low-without.hours.low,1);
 assert.deepEqual(without.tasks.filter(t=>!t.task.startsWith('Openings')),inv.tasks.filter(t=>!t.task.startsWith('Openings')));
 // A plain row with no kinds keeps the original task list exactly.
 const row={source:'s',title:'Row',arrangement:'side_by_side',overall:{width:60,height:30,depth:24,unit:'in'},parts:[{label:'A',width:30,height:30,depth:24,unit:'in',quantity:2,stack:[{kind:'pull-out',height:null}]}],issues:[]};
 assert.deepEqual(scopeInventory(row).tasks.map(t=>t.task),['Site check, templating the slope','Cut list, cutting and edging plywood','Build cabinet boxes','Build pull-out units and fronts','Fit heavy-duty slides and adjust','Fill, sand, prime and paint','Deliver, install, scribe and level','Final adjust, touch-up and clean']);
});

test('drawings show each kind as it looks, back to front, with no broken numbers',()=>{
 for(const l of [accentWall,kitchenWall,bookcase,windowSeat]){
  const v=layoutViews(l);
  for(const view of Object.values(v))assert.doesNotMatch(view.svg,/NaN|undefined|Infinity/,l.title);
 }
 const front=layoutViews(accentWall).front.svg;
 assert.match(front,/fill="#d8b47f"/,'slat wall colour');assert.ok((front.match(/stroke="#a57b45"/g)??[]).length>20,'slats are drawn');
 assert.ok(front.indexOf('fill="#1f262d"')>front.indexOf('fill="#d8b47f"'),'the TV is painted over the wall');
 assert.match(front,/#f0913a/,'the fireplace shows a flame line');
 assert.match(front,/65 × 37 in · not in quote/);
 const html=measuredLayoutHtml(layoutReview(accentWall));
 assert.match(html,/class="ml-tag">Base unit</);assert.match(html,/class="ml-tag">not in quote</);assert.match(html,/<td class="ml-fronts">slat wall<\/td>/);
 const geo=layoutGeometry(accentWall),specs=handleSpecs(accentWall,geo);
 assert.ok(specs.some(h=>h.kind==='width'&&h.index===5));
 assert.ok(geo.items.find(it=>it.p.kind==='tv').zf>0,'the TV sits back on the wall, behind the cabinet fronts');
});

test('the photo check flags objects and counts the drawing is missing, and clears them once fixed',()=>{
 const layout={...accentWall,parts:accentWall.parts.filter(p=>p.kind!=='tv').map(p=>p.kind==='shelf'?{...p,quantity:1}:p)};
 const analysis={summary:'Built-in with a linear electric fireplace, TV above and two illuminated floating shelves.',observations:['Countertop is white.'],needsConfirmation:['x'],measuredLayout:layout};
 const issues=withMissingObjects(analysis).issues;
 assert.ok(issues.includes('The photo shows a TV, but the drawing doesn’t include it. Should it be added?'));
 assert.ok(issues.includes('The photo shows 2 floating shelves, but the drawing has 1. Which is right?'));
 assert.ok(issues.some(t=>/a countertop/.test(t)));
 assert.equal(layoutQuestion(layoutReview({...layout,issues}).layout),'The photo shows a TV, but the drawing doesn’t include it. Should it be added?');
 const fixed=layoutReview({...accentWall,issues}).layout.issues;
 assert.ok(!fixed.some(t=>/a TV|floating shelves/.test(t)),'answered questions are cleared');
});

test('a photo reading with a missing object asks that one question in chat',async()=>{
 const layout={...accentWall,parts:accentWall.parts.filter(p=>p.kind!=='tv'),issues:['The photo shows a TV, but the drawing doesn’t include it. Should it be added?']};
 const reply=await answer({text:'Quote this wall',photos:[{name:'wall.png'}],chat:{messages:[]},selected:[],settings:{}},{analyzePhotos:async()=>({summary:'Wall with TV',observations:[],needsConfirmation:['Check'],measuredLayout:layout}),structured:()=>{throw Error('no planning before review');}});
 assert.equal(reply.stage,'layout');
 assert.match(reply.text,/One question first: The photo shows a TV, but the drawing doesn’t include it\. Should it be added\? Tell me in chat/);
});

test('a chat move without numbers changes the relation, keeping sizes, groups and other parts',async()=>{
 const moved=structuredClone(accentWall);moved.parts[6].place=[{rel:'left_of',ref:'TV',gap:4},{rel:'on_top_of',ref:'Fireplace cabinet',gap:30}];moved.parts[6].width=99;
 const edit=await editLayout(accentWall,'put the floating shelves on the left of the TV',null,async()=>({request:true,changed:true,reply:'Moved the shelves left of the TV.',layout:moved}));
 assert.deepEqual(edit.layout.parts[6].place,moved.parts[6].place);
 assert.equal(edit.layout.parts[6].width,24,'no measurement was given, so the size stays');
 assert.equal(edit.layout.parts[0].group,'Base unit');
 assert.equal(at(edit.layout,'Floating shelves').x,39.5-24-4);
});

test('lessons from live AI readings: TVs default to not priced, "z 0" on a panel means its face, guessed sizes raise no false alarms',()=>{
 // The reader often leaves out inQuote and writes explicit offsets for everything.
 const read=structuredClone(accentWall);
 for(const p of read.parts){delete p.inQuote;}
 const shelf=read.parts.find(p=>p.kind==='shelf');Object.assign(shelf,{x:108.5,y:56,z:0});delete shelf.place;
 read.parts.splice(4,0,{label:'Countertop',kind:'countertop',width:144,height:null,depth:18,unit:'in',quantity:1,place:[{rel:'on_top_of',ref:'Base unit'}]});
 read.parts.find(p=>p.kind==='slat_wall').place=[{rel:'on_top_of',ref:'Countertop'},{rel:'align_left',ref:'wall'}];
 const inv=scopeInventory(read);
 assert.match(inv.text,/NOT supplied or priced \(only fit-up labour\): Electric fireplace insert, TV\./);
 assert.equal(at(read,'Floating shelves').z,1.5);
 const issues=layoutReview(read).layout.issues;
 assert.ok(!issues.some(t=>/overlap|goes above/.test(t)),issues.join(' | '));
 assert.ok(issues.includes('Countertop: confirm height.'));
 // An explicit choice still wins.
 assert.doesNotMatch(scopeInventory({...read,parts:read.parts.map(p=>p.kind==='tv'?{...p,inQuote:true}:p)}).text,/Electric fireplace insert, TV/);
});

test('a clear name fixes a vague kind, so slats and fireplaces look right after a chat redraw',()=>{
 const l=coerceLayout({arrangement:'composed',overall:{width:144,height:108,depth:18,unit:'in'},parts:[{label:'Wood Slat Accent Wall',kind:'wall_panel',width:144,height:82},{label:'Linear Fireplace Insert',kind:'appliance',width:60,height:18},{label:'Old TV',kind:'other',width:50,height:30}]});
 assert.deepEqual(l.parts.map(p=>p.kind),['slat_wall','fireplace','tv']);
});

test('the accent-wall redraws from the real chat: wall pieces sit ON the wall, never after it or beside it',async()=>{
 const cab=(label,width,ref)=>({label,kind:'cabinet',inQuote:true,group:'base_cabinets',width,height:26,depth:18,unit:'in',quantity:1,place:ref?[{rel:'right_of',ref,gap:0}]:[{rel:'on_floor'}]});
 const base=[cab('Left Cabinet Section',36),cab('Center Fireplace Cabinet Housing',72,'Left Cabinet Section'),cab('Right Cabinet Section',36,'Center Fireplace Cabinet Housing')];
 const wall={label:'Wood Slat Accent Wall',kind:'slat_wall',inQuote:true,group:'wall_features',width:144,height:82,depth:1.5,unit:'in',quantity:1,place:[{rel:'above',ref:'base_cabinets',gap:0}]};
 const tv=place=>({label:'TV',kind:'appliance',inQuote:false,group:'wall_features',width:57,height:33,depth:4,unit:'in',quantity:1,place});
 const shelf=(label,place)=>({label,kind:'shelf',inQuote:true,group:'wall_features',width:24,height:2,depth:8,unit:'in',quantity:1,place});
 const layout=parts=>({source:'image.png',title:'Accent wall',arrangement:'composed',overall:{width:144,height:108,depth:18,unit:'in'},parts,issues:[]});
 // First redraw: the wall pieces were grouped with the panel and had no left-right position.
 const first=layout([...base,wall,tv([{rel:'above',ref:'Center Fireplace Cabinet Housing',gap:12}]),shelf('Lower Floating Shelf',[{rel:'right_of',ref:'TV',gap:6}]),shelf('Upper Floating Shelf',[{rel:'above',ref:'Lower Floating Shelf',gap:14}])]);
 // After "they need to be on the wall": the reader added "right of the slat wall".
 const second=layout([...base,{...wall,place:[...wall.place,{rel:'on_wall'}]},tv([{rel:'on_wall'},{rel:'above',ref:'Center Fireplace Cabinet Housing',gap:12},{rel:'right_of',ref:'Wood Slat Accent Wall'}]),shelf('Lower Floating Shelf',[{rel:'on_wall'},{rel:'above',ref:'Right Cabinet Section',gap:18},{rel:'right_of',ref:'TV',gap:6}]),shelf('Upper Floating Shelf',[{rel:'on_wall'},{rel:'above',ref:'Lower Floating Shelf',gap:14},{rel:'align_left',ref:'Lower Floating Shelf'}])]);
 for(const l of [first,second]){
  assert.equal(at(l,'TV').x,43.5,'centred on the fireplace cabinet');
  assert.equal(at(l,'Lower Floating Shelf').x,106.5,'right of the TV, on the wall');
  assert.equal(at(l,'Upper Floating Shelf').x,106.5,'straight above the lower shelf');
  for(const label of ['TV','Lower Floating Shelf','Upper Floating Shelf'])assert.ok(at(l,label).z>=1.5,label+' sits on the slat wall');
  const issues=layoutReview(l).layout.issues;
  assert.ok(!issues.some(t=>/goes past|floats|overlap/.test(t)),issues.join(' | '));
  assert.match(layoutViews(l).front.svg,/fill="#1f262d"/,'the TV is drawn as a TV even though it was saved as an appliance');
 }
});

test('a redraw that leaves pieces off the wall is retried once with the problems spelled out',async()=>{
 const bad=structuredClone(accentWall);bad.parts[5].place=[{rel:'right_of',ref:'Wood slat accent wall'},{rel:'on_floor',gap:40}];bad.parts[5].kind='cabinet';bad.parts[5].inQuote=false;
 let calls=0,seen='';
 const edit=await editLayout(accentWall,'make the TV 65 inches wide',null,async(schema,req)=>{calls++;seen=JSON.stringify(req.messages);return calls===1?{request:true,changed:true,reply:'Done.',layout:bad}:{request:true,changed:true,reply:'Fixed.',layout:accentWall};});
 assert.equal(calls,2);assert.match(seen,/goes past the overall width/);
 assert.equal(edit.reply,'Done.');assert.equal(edit.layout.parts[5].kind,'tv');
});

test('a shelf count confirmed in the 3D workshop is saved and reaches the quote scope; clearing it goes back to typical',()=>{
 const edits={overall:{width:144,height:108,depth:18},parts:accentWall.parts.map((p,i)=>({width:p.width,height:p.height,depth:p.depth,quantity:p.quantity,...(i===0?{shelves:3}:{})}))};
 const next=applyLayoutEdits(accentWall,edits);
 assert.equal(next.parts[0].shelves,3);
 assert.match(scopeInventory(next).text,/Left cabinet: .*3 adjustable shelves inside \(confirmed\)/);
 const cleared=applyLayoutEdits(next,{...edits,parts:edits.parts.map((p,i)=>i===0?{...p,shelves:null}:p)});
 assert.equal('shelves' in cleared.parts[0],false);
 assert.doesNotMatch(scopeInventory(cleared).text,/adjustable shel/);
});

test('moving a piece in a row keeps the others where they are and slides that piece',()=>{
 const row={arrangement:'side_by_side',overall:{width:60,height:30,depth:12,unit:'in'},parts:[{label:'A',width:30,height:30,depth:12,unit:'in',quantity:1},{label:'B',width:30,height:30,depth:12,unit:'in',quantity:1}]};
 const geo=layoutGeometry(row),placed=geo.items.map(it=>({i:it.i,x:it.x,y:it.y}));
 const moved=movePiece(row,1,10*IN,5*IN,placed);
 assert.equal(moved.arrangement,'side_by_side');
 assert.equal(moved.parts[0].nudge,undefined);
 assert.deepEqual(moved.parts[1].nudge,{x:10,y:5});
 assert.equal(moved.parts[1].width,30);
 const drawn=layoutGeometry(moved).items.find(it=>it.i===1);
 assert.equal(Math.round(drawn.x/IN),40);
 assert.equal(Math.round(drawn.y/IN),5);
 const again=movePiece(moved,1,IN,0,layoutGeometry(moved).items.map(it=>({i:it.i,x:it.x,y:it.y})));
 assert.equal(again.parts[1].nudge.x,11);
 assert.equal(again.parts[0].nudge,undefined);
 const saved=coerceLayout({...again,source:'Workshop',title:'Row'},{source:'Workshop'});
 assert.deepEqual(saved.parts[1].nudge,{x:11,y:5});
});

test('moving one component slides that piece and leaves the cabinet in place',()=>{
 const row={arrangement:'side_by_side',overall:{width:60,height:30,depth:12,unit:'in'},parts:[{label:'A',width:30,height:30,depth:12,unit:'in',quantity:1},{label:'B',width:30,height:30,depth:12,unit:'in',quantity:1}]};
 const moved=moveComponent(row,1,'pull-out',10*IN,4*IN);
 assert.equal(moved.parts[1].nudge,undefined);
 assert.equal(moved.parts[0].shifts,undefined);
 assert.deepEqual(moved.parts[1].shifts,[{name:'pull-out',x:10,y:4}]);
 const again=moveComponent(moved,1,'left side',-2*IN,0);
 assert.deepEqual(again.parts[1].shifts.find(s=>s.name==='pull-out'),{name:'pull-out',x:10,y:4});
 assert.deepEqual(again.parts[1].shifts.find(s=>s.name==='left side'),{name:'left side',x:-2});
 const saved=coerceLayout({...again,source:'Workshop',title:'Row'},{source:'Workshop'});
 assert.equal(saved.parts[1].shifts.length,2);
});
