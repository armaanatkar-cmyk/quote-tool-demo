import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {expandConstruct,constructChecks,constructScope,describeConstruct,bounds,MAX_SOLIDS} from '../public/shapes.js';
import {coerceLayout,layoutReview,scopeInventory,applyLayoutEdits,layoutQuestion,stairShapeQuestion} from '../src/measured-layout.mjs';
import {constructOf,compositionSizes} from '../public/layout-model.js';
import {frontView,topView,layoutGeometry,stairShapeHtml,measuredLayoutHtml} from '../public/measured-layout.js';
import {analyzePhotos,retryBadRecipe,RECIPE_RULES} from '../src/photos.mjs';
import {recipeProblems,recipePicture,hasRecipe,lostRecipes,stairShapeEdit,suggestStairTurn,applyStairSuggestion,unconfirmShapes} from '../src/recipe-check.mjs';
import {editLayout} from '../src/agent.mjs';
import {GALLERY,FLOATING_L_STAIR} from './fixtures/stair-gallery.mjs';
const IN=25.4,inch=mm=>Math.round(mm/IN*100)/100;
const stairLayout=FLOATING_L_STAIR.layout,stair=stairLayout.parts[0],dims={width:108,height:132,depth:126,unit:'in'};
const made=expandConstruct(stair.construct,dims);
const byRole=role=>made.solids.filter(s=>s.role===role);
const layoutWith=(construct,extra={})=>({title:'t',arrangement:'composed',overall:{width:108,height:132,depth:126,unit:'in'},parts:[{label:'Thing',kind:'stair',width:108,height:132,depth:126,unit:'in',quantity:1,inQuote:true,construct,...extra}],issues:[]});

test('the floating L staircase becomes real parts: 14 steps, a landing, a steel spine and glass, all measured from the diagram',()=>{
 assert.equal(byRole('tread').length,14);assert.equal(byRole('landing').length,1);
 assert.equal(byRole('stringer').length,2,'one steel stringer for each flight');
 assert.ok(byRole('glass').length>=5);assert.ok(byRole('handrail').length>=3);
 assert.ok(made.solids.length>=20&&made.solids.length<=MAX_SOLIDS);
 // Every step rises exactly one riser: the top of step n is n × 8.25 in, and the landing is at the turn.
 const treads=byRole('tread');
 assert.equal(inch(treads[0].y+treads[0].h),8.25);
 assert.equal(inch(byRole('landing')[0].y+byRole('landing')[0].h),66,'eight risers of 8.25 in');
 for(const t of treads)assert.equal(inch(t.h),3.5,'3½ in treads as labelled');
 assert.equal(inch(treads[0].w),42,'42 in wide as labelled');
 // Nothing is below the floor or against the wrong side of the wall.
 for(const s of made.solids){assert.ok(s.x>=-0.5&&s.y>=-0.5&&s.z>=-0.5,s.label);}
 assert.deepEqual(made.numbers.guessed,[],'every number was given, so nothing was guessed');
});

test('who makes what: treads are built here, the steel stringer and glass are only fitted',()=>{
 assert.ok(byRole('tread').every(s=>s.work==='build'));
 assert.ok([...byRole('stringer'),...byRole('glass')].every(s=>s.work==='supplied'));
 const sc=constructScope(stair.construct,dims);
 assert.match(sc.built.join(' '),/14 steps and a landing in wood/);
 assert.match(sc.supplied.join(' '),/steel stringer/);assert.match(sc.supplied.join(' '),/glass/);
 // If the shop builds the steel and glass too, the hours go up.
 const sum=x=>x.tasks.reduce((n,t)=>n+t.high,0),all=constructScope({...stair.construct,who:{treads:'build',stringer:'build',rail:'build'}},dims);
 assert.ok(sum(all)>sum(sc));assert.equal(all.supplied.length,0);
});

test('a staircase is never priced as cabinet boxes: no plywood, no pull-outs, its own hours, and it shares the stairs family for learning',()=>{
 const inventory=scopeInventory(layoutReview(stairLayout).layout);
 assert.equal(inventory.family,'stairs');assert.equal(inventory.boxes,0);assert.equal(inventory.pullOuts,0);assert.equal(inventory.plywoodSheets,null);
 assert.ok(!inventory.tasks.some(t=>/cabinet|pull-out|slides/i.test(t.task)),'no cabinet tasks');
 assert.ok(inventory.hours.low>=40&&inventory.hours.high<=130,`hours ${inventory.hours.low}–${inventory.hours.high}`);
 assert.match(inventory.text,/Supplied by others/);
 // The old bug: it came out at 33–44 hours of cabinet boxes. It must not.
 assert.ok(inventory.hours.high>60);
});

test('the numbers in the diagram that disagree are flagged as questions, not silently fixed',()=>{
 const text=layoutReview(stairLayout).layout.issues.join('\n');
 assert.match(text,/steps add up to 112 in wide, but the drawing says 108 in/);
 assert.match(text,/steps add up to 112 in deep, but the drawing says 126 in/);
 assert.match(text,/gap between open steps is 4\.8 in/);
 const rise=constructChecks({...stair.construct,riser:7.5,rise:132},{...dims,label:'Stair'});
 assert.ok(rise.some(i=>i.code==='rise'&&/16 steps at 7\.5 in make 120 in/.test(i.text)),'16 × 7.5 is not 132');
});

test('obviously wrong recipes are caught by plain code, not by trusting the AI',()=>{
 const checks=(c,d={})=>constructChecks(c,{...dims,...d,label:'Stair'}).map(i=>i.code);
 assert.ok(checks({...stair.construct,riser:2,rise:null}).includes('riser-low'));
 assert.ok(checks({...stair.construct,riser:11,rise:null}).includes('riser-tall'));
 assert.ok(checks({...stair.construct,run:5}).includes('run-short'));
 assert.ok(checks({...stair.construct,railHeight:8}).includes('rail-height'));
 // A made-up object whose pieces float in mid-air, or are far bigger than the object, is an error (gets the AI's one retry).
 const floating={template:'pieces',unit:'in',pieces:[{shape:'box',label:'Slab',w:20,h:2,d:20,x:0,y:0,z:0},{shape:'box',label:'Bolt-on',w:5,h:5,d:5,x:60,y:50,z:50}]};
 assert.ok(checks(floating,{width:80,height:70,depth:80}).includes('floating'));
 assert.equal(constructChecks(floating,{width:80,height:70,depth:80,unit:'in'}).find(i=>i.code==='floating').level,'error');
 assert.ok(checks({template:'pieces',unit:'in',pieces:[{shape:'box',label:'Huge',w:300,h:10,d:10,x:0,y:0,z:0}]},{width:40,height:40,depth:40}).includes('outside'));
 // A sensible recipe raises no error at all.
 assert.deepEqual(constructChecks(stair.construct,{...dims,label:'Stair'}).filter(i=>i.level==='error'),[]);
});

test('missing numbers are filled with typical values and listed as guesses, never presented as read from the plan',()=>{
 const bare={template:'stair',unit:'in',risers:12,rise:null,riser:null,run:null,width:null,treadThickness:null,stringer:'none',rail:'none'};
 const out=expandConstruct(bare);
 assert.ok(out.numbers.guessed.length>=3);assert.ok(out.numbers.guessed.includes('riser')&&out.numbers.guessed.includes('run')&&out.numbers.guessed.includes('width'));
 assert.equal(byRoleOf(out,'tread').length,11,'12 risers means 11 steps and the floor above');
 const sc=constructScope(bare);assert.ok(sc.notes.some(n=>/typical|guess/i.test(n)),sc.notes.join('|'));
});
const byRoleOf=(x,role)=>x.solids.filter(s=>s.role===role);

test('an object nobody could identify is a dashed placeholder and a question, and is never priced',()=>{
 const layout=coerceLayout({title:'x',overall:{width:100,height:100,depth:50,unit:'in'},parts:[{label:'Mystery sculpture',kind:'other',width:30,height:60,depth:20,unit:'in',quantity:1,inQuote:true,construct:{template:'spiral_ladder',risers:'lots'}}]});
 assert.equal(layout.parts[0].construct.template,'unknown');
 assert.match(layout.issues.join(' '),/What is it, and do we build it\?/);
 assert.equal(constructOf(layout.parts[0]).template,'unknown');
 const x=expandConstruct(layout.parts[0].construct,{width:30,height:60,depth:20,unit:'in'});
 assert.equal(x.solids.length,1);assert.equal(x.solids[0].role,'placeholder');assert.ok(x.solids[0].guess);
 const inventory=scopeInventory(layoutReview(layout).layout);
 assert.ok(inventory.shown.some(t=>/Mystery sculpture \(not identified\)/.test(t)));
 assert.equal(inventory.boxes,0);assert.ok(!inventory.tasks.some(t=>/cabinet/i.test(t.task)));
 // And it draws as a dashed ghost, not as a cabinet.
 assert.match(frontView(layoutReview(layout).layout).svg,/stroke-dasharray="5 4"/);
});

test('a part with no recipe and a kind the drawing cannot draw (stair, railing, custom, other) is an unknown placeholder, not a box',()=>{
 for(const kind of ['stair','railing','custom','other']){
  const part={label:'Thing',kind,width:30,height:40,depth:20,unit:'in',quantity:1};
  const recipe=constructOf(part);assert.equal(recipe.template,'unknown',kind);
 }
 assert.equal(constructOf({label:'Base',kind:'cabinet',width:30,height:40,depth:20,unit:'in',quantity:1}),null,'cabinets keep their own drawing');
});

test('a messy recipe from the AI is repaired: aliases, numbers as text, bad pieces dropped, junk fields removed',()=>{
 const layout=coerceLayout({title:'x',overall:{width:100,height:100,depth:60,unit:'in'},parts:[{label:'Stairs',kind:'stair',width:100,height:100,depth:60,unit:'in',quantity:1,construct:{template:'Stair',steps:'12',shape:'L-shaped left turn',riser:'7.5"',run:'10',width:'36 in',stringer:'STEEL',rail:'glass',surprise:'ignored',who:{treads:'build',rail:'maybe'}}}]});
 const c=layout.parts[0].construct;
 assert.equal(c.template,'stair');assert.equal(c.risers,12);assert.equal(c.shape,'l_left');assert.equal(c.riser,7.5);assert.equal(c.width,36);assert.equal(c.stringer,'steel');
 assert.ok(!('surprise' in c));assert.deepEqual(c.who,{treads:'build'});
 const pieces=coerceLayout({title:'x',overall:{width:60,height:40,depth:30,unit:'in'},parts:[{label:'Bench',kind:'custom',width:60,height:40,depth:30,unit:'in',quantity:1,construct:{template:'pieces',unit:'in',pieces:[{shape:'slab',label:'Top',w:60,h:2,d:30,y:38},{shape:'box',label:'Broken'},{shape:'tube',label:'Leg',diameter:2,length:38,axis:'y',repeat:{n:2,dx:56}}]}}]});
 const p=pieces.parts[0].construct.pieces;assert.equal(p.length,2,'the piece with no size was dropped');assert.equal(p[0].shape,'box');assert.equal(p[1].shape,'cylinder');
 assert.match(pieces.issues.join(' '),/some of its pieces could not be read/);
});

test('repeat keeps long rows short: a row of identical balusters is one line in the recipe',()=>{
 const c={template:'pieces',unit:'in',pieces:[{shape:'box',label:'Rail',material:'wood',w:60,h:2,d:2,x:0,y:36,z:0},{shape:'cylinder',label:'Baluster',diameter:1,length:36,axis:'y',x:1,y:0,z:0.5,repeat:{n:20,dx:3}}]};
 const x=expandConstruct(c,{width:62,height:40,depth:3,unit:'in'});
 assert.equal(x.solids.filter(s=>/^Baluster/.test(s.label)).length,20);
 assert.deepEqual(constructChecks(c,{width:62,height:40,depth:3,unit:'in',label:'Rail'}).filter(i=>i.level==='error'),[]);
});

test('a right-turning stair is the mirror image of a left-turning one',()=>{
 const left=expandConstruct({...stair.construct,shape:'l_left'},dims),right=expandConstruct({...stair.construct,shape:'l_right'},dims);
 assert.equal(left.solids.length,right.solids.length);
 assert.ok(Math.abs(left.bbox.w-right.bbox.w)<1&&Math.abs(left.bbox.d-right.bbox.d)<1&&Math.abs(left.bbox.h-right.bbox.h)<1);
 const lt=left.solids.find(s=>s.label==='Step 1'),rt=right.solids.find(s=>s.label==='Step 1');
 assert.notEqual(Math.round(lt.x),Math.round(rt.x),'the first step is on the other side');
 assert.equal(Math.round(lt.x+rt.x+lt.w),Math.round(left.bbox.w));
});

test('the drawing system measures a recipe by its own pieces, so the layout and the picture always agree',()=>{
 const sizes=compositionSizes(stairLayout);
 assert.equal(sizes[0].solids.length,made.solids.length);
 assert.equal(Math.round(sizes[0].w),Math.round(made.bbox.w));assert.equal(Math.round(sizes[0].h),Math.round(made.bbox.h));
 const geo=layoutGeometry(stairLayout);assert.equal(geo.items[0].solids.length,made.solids.length);
});

test('flat views draw real steps, steel and glass in the right colours; the old "four plain boxes" picture is gone',()=>{
 const front=frontView(stairLayout).svg,top=topView(stairLayout).svg;
 const polygons=svg=>(svg.match(/<polygon /g)??[]).length;
 assert.ok(polygons(front)>=made.solids.length,`front has ${polygons(front)} shapes`);
 assert.ok(polygons(top)>=made.solids.length);
 for(const svg of [front,top]){assert.match(svg,/#d9b98a/,'oak steps');assert.match(svg,/#2d3238/,'steel');assert.match(svg,/#bcd6ea/,'glass');}
 assert.match(top,/Depth 126 in/);
});

test('describing a recipe in words: used by the chat and the questions',()=>{
 assert.equal(describeConstruct(stair.construct),'L-shaped (left turn) staircase, 16 risers');
 assert.equal(describeConstruct({template:'unknown',description:'x'}),'Unknown object');
});

test('chat edits keep the recipe: a typed change to the steps changes the numbers and nothing else',()=>{
 const current=layoutReview(stairLayout).layout;
 const base=p=>({width:p.width,height:p.height,depth:p.depth,quantity:p.quantity,kind:p.kind,inQuote:p.inQuote,construct:p.construct});
 const edited=applyLayoutEdits(current,{unit:'in',overall:{width:current.overall.width,height:current.overall.height,depth:current.overall.depth},parts:[{...base(current.parts[0]),construct:{...current.parts[0].construct,risers:18,riser:7.5,rise:null}}]});
 assert.equal(edited.parts[0].construct.risers,18);assert.equal(edited.parts[0].construct.shape,'l_left');assert.equal(edited.parts[0].construct.stringer,'steel');
 const again=applyLayoutEdits(current,{unit:'in',overall:{width:current.overall.width,height:current.overall.height,depth:current.overall.depth},parts:[{...base(current.parts[0]),construct:undefined}]});
 assert.deepEqual(again.parts[0].construct,current.parts[0].construct,'an edit that does not mention the recipe keeps it');
 assert.equal(scopeInventory(layoutReview(edited).layout).family,'stairs');
});

test('the gallery: every reference object still draws and counts the way it should',()=>{
 for(const {name,layout,expect} of GALLERY){
  const review=layoutReview(layout).layout,c=constructOf(review.parts[0]),x=expandConstruct(c,{width:review.parts[0].width,height:review.parts[0].height,depth:review.parts[0].depth,unit:review.parts[0].unit});
  assert.ok(x.solids.length>=expect.minSolids,name);
  for(const role of expect.role)assert.ok(x.solids.some(s=>s.role===role),`${name} has ${role}`);
  assert.equal(recipeProblems(review).length,0,`${name} has no error-level problems`);
 }
});

// ── The AI reading step: how wrong recipes are caught and retried ───────────────────────────────────────────
const photo={name:'stairs.webp',mediaType:'image/webp',data:(await readFile('public/brand/accent-wall.webp')).toString('base64')};
const analysisOf=layout=>({summary:'A floating staircase.',observations:['Oak treads.'],needsConfirmation:['Confirm the sizes.'],measuredLayout:layout});
const badLayout=layoutWith({template:'pieces',unit:'in',pieces:[{shape:'box',label:'Slab',w:20,h:2,d:20,x:0,y:0,z:0},{shape:'box',label:'Bolt-on',w:5,h:5,d:5,x:60,y:50,z:50}]},{kind:'custom',width:80,height:70,depth:80});

test('the AI is told exactly how to describe a non-cabinet object, and never to guess a number',()=>{
 assert.match(RECIPE_RULES,/never a guess/);assert.match(RECIPE_RULES,/template:"unknown"/);assert.match(RECIPE_RULES,/never quietly pick one/);
 assert.match(RECIPE_RULES,/never invent a dimension/i);
});

test('a probably-wrong recipe gets exactly one automatic second try with the exact problem, and the better reading wins',async()=>{
 const bad=coerceLayout(badLayout);assert.ok(recipeProblems(bad).length>0);
 const calls=[];
 const generate=async input=>{calls.push(input);return {text:JSON.stringify(analysisOf(stairLayout))};};
 const request={system:'base',messages:[{role:'user',content:[{type:'text',text:'x'},{type:'image',image:Buffer.from('a'),mediaType:'image/png'}]}]};
 const out=await retryBadRecipe(generate,request,'a staircase',analysisOf(bad));
 assert.equal(calls.length,1);assert.match(calls[0].system,/FIX THE RECIPE/);assert.match(JSON.stringify(calls[0].messages),/floating|touching|not touching/i);
 assert.equal(out.measuredLayout.parts[0].construct.template,'stair','the corrected reading replaced the bad one');
 // A recipe with nothing wrong is left alone and costs no extra call.
 const quiet=[];await retryBadRecipe(async i=>{quiet.push(i);return {text:'{}'};},request,'a staircase',analysisOf(coerceLayout(stairLayout)));assert.equal(quiet.length,0);
 // If the retry is no better, or fails, the first reading is kept.
 const worse=await retryBadRecipe(async()=>({text:JSON.stringify(analysisOf(bad))}),request,'a staircase',analysisOf(bad));assert.equal(worse.measuredLayout.parts[0].construct.template,'pieces');
 const broke=await retryBadRecipe(async()=>{throw Error('network');},request,'a staircase',analysisOf(bad));assert.equal(broke.measuredLayout.parts[0].construct.template,'pieces');
});

test('with a recipe, the second look gets a picture of what the recipe draws, beside the real photo',async()=>{
 const requests=[];
 const generate=async input=>{requests.push(input);return {text:JSON.stringify(analysisOf(stairLayout))};};
 const result=await analyzePhotos([photo],'Quote this staircase',{generate});
 assert.equal(requests.length,2,'one reading and one look-back');
 assert.match(requests[0].system,/OBJECTS THAT ARE NOT CABINETS/);
 const check=requests[1];assert.match(check.system,/RECIPE CHECK/);
 const images=check.messages[0].content.filter(c=>c.type==='image');
 assert.equal(images.length,2,'the real photo and the drawing');assert.equal(images[1].mediaType,'image/png');
 assert.equal(Buffer.from(images[1].image).subarray(1,4).toString(),'PNG');
 assert.equal(result.measuredLayout.parts[0].construct.template,'stair');
});

test('cabinet-only readings are unchanged: no extra check, no picture, no recipe prompt in the second look',async()=>{
 const cabinets={title:'Boxes',arrangement:'side_by_side',overall:{width:60,height:40,depth:20,unit:'in'},parts:[{label:'Box',width:60,height:40,depth:20,unit:'in',quantity:1}],issues:[]};
 let count=0;
 await analyzePhotos([photo],'Cabinet',{generate:async()=>{count++;return {text:JSON.stringify(analysisOf(cabinets))};}});
 assert.equal(count,1);
 assert.equal(hasRecipe(coerceLayout(cabinets)),false);assert.equal(hasRecipe(coerceLayout(stairLayout)),true);
});

test('the picture for the look-back is a real PNG of front and plan views',async()=>{
 const png=await recipePicture(coerceLayout(stairLayout));
 assert.ok(Buffer.isBuffer(png));assert.equal(png.subarray(1,4).toString(),'PNG');assert.ok(png.length>5000);
});

test('conflicting numbers and unidentified objects reach the person as the one question asked in chat',()=>{
 assert.match(layoutQuestion(layoutReview(stairLayout).layout),/steps add up to 112 in wide, but the drawing says 108 in\. Which is right\?$/);
 const mystery=coerceLayout({title:'x',overall:{width:100,height:100,depth:50,unit:'in'},parts:[{label:'Mystery sculpture',kind:'other',width:30,height:60,depth:20,unit:'in',quantity:1,construct:{template:'nonsense'}}]});
 assert.match(layoutQuestion(layoutReview(mystery).layout),/What is it, and do we build it\?$/);
 // A stair whose overall size is not stated has nothing to disagree with, so nothing interrupts.
 const quiet=layoutReview(coerceLayout(layoutWith(stair.construct,{width:null,height:null,depth:null}))).layout;
 assert.equal(layoutQuestion(quiet),null);
});

// ── The real chat that went wrong: a straight stair from the diagram, then "you're missing the left side and the platform" ──
const straight={template:'stair',unit:'in',risers:17,riser:7.4,rise:126,run:10.5,width:42,treadThickness:3.5,shape:'straight',stringer:'steel',stringerWidth:10,stringerDepth:6,rail:'glass',railHeight:36,topGuard:42,shapeConfirmed:true,who:{treads:'build',stringer:'supplied',rail:'supplied'}};
const straightLayout=()=>layoutReview(coerceLayout({title:'Straight',overall:{width:172,height:126,depth:42,unit:'in'},parts:[{label:'Mono-Stringer Staircase',kind:'stair',width:null,height:null,depth:null,unit:'in',quantity:1,construct:straight}]})).layout;

test('a straight staircase runs along the wall and rises to the right, so the front view looks like the diagram, not a ladder',()=>{
 const x=expandConstruct(straight,{unit:'in'});
 assert.ok(x.bbox.w>x.bbox.d*3,`wide ${inch(x.bbox.w)} deep ${inch(x.bbox.d)}`);
 const treads=x.solids.filter(s=>s.role==='tread');assert.equal(treads.length,16);
 for(let i=1;i<treads.length;i++){assert.ok(treads[i].x>treads[i-1].x&&treads[i].y>treads[i-1].y,'each step is further right and higher');}
 assert.equal(inch(treads[0].d),42,'42 in wide, across the wall direction');
 // The guard that carries on past the top step is part of the stair, not a separate floating part.
 assert.ok(x.solids.some(s=>/top guard/.test(s.label)&&s.role==='glass'));assert.ok(x.solids.some(s=>/top guard/.test(s.label)&&s.role==='handrail'));
 const top=treads.at(-1),guard=x.solids.find(s=>/top guard/.test(s.label)&&s.role==='glass');assert.ok(guard.x>=top.x,'the guard is past the top step');
 assert.ok(x.bbox.h>126*IN&&x.bbox.h<126*IN+50*IN,'rail stands on the floor above');
 assert.equal(layoutQuestion(straightLayout()),null,'a clean straight stair raises no question');
 const sloped=frontView(straightLayout()).svg;assert.match(sloped,/#bcd6ea/);
});

test('turning the stair (shape l_left) is a change to its numbers, so the same staircase gains a landing and a second flight',()=>{
 const turned=expandConstruct({...straight,shape:'l_left',lowerRisers:8,topGuard:null},{unit:'in'});
 assert.equal(turned.solids.filter(s=>s.role==='landing').length,1);assert.ok(turned.solids.filter(s=>s.role==='tread').length>=14);
 assert.ok(turned.bbox.d>42*IN*2,'the flights go in two directions');
});

test('an edit that loses or splits the staircase is caught: it gets one second try, then the drawing is kept as it was',()=>{
 const current=straightLayout();
 const split={title:'x',overall:{width:42,height:126,depth:172,unit:'in'},parts:[{label:'Lower Flight',kind:'other',width:42,unit:'in',quantity:1},{label:'Intermediate Landing Platform',kind:'custom',width:42,depth:42,unit:'in',quantity:1},{label:'Upper Flight (Left Side)',kind:'other',width:42,unit:'in',quantity:1}]};
 assert.ok(lostRecipes(current,coerceLayout(split)).length>=1);
 assert.deepEqual(lostRecipes(current,current),[]);
 const turned={...current,parts:[{...current.parts[0],construct:{...straight,shape:'l_left',lowerRisers:8}}]};
 assert.deepEqual(lostRecipes(current,turned),[],'changing the numbers is fine');
 return (async()=>{
  const calls=[];
  // First attempt breaks it, the retry (told exactly what broke) is right: the right one wins.
  const fixed=await editLayout(current,'ur missing the left side of the staircase and the platform after the first 8 steps (and make it 48 in wide)',null,async(schema,options)=>{calls.push(options);return {request:true,changed:true,reply:'ok',layout:calls.length===1?split:turned};});
  assert.equal(calls.length,2);assert.match(JSON.stringify(calls[1].messages),/damaged the drawing/);assert.equal(fixed.layout.parts.length,1);assert.equal(fixed.layout.parts[0].construct.shape,'l_left');
  // Both attempts break it: nothing is changed, and the person is told honestly.
  const kept=await editLayout(current,'ur missing the left side of the staircase and the platform after the first 8 steps (and make it 48 in wide)',null,async()=>({request:true,changed:true,reply:'ok',layout:split}));
  assert.equal(kept.layout,null);assert.match(kept.reply,/kept the drawing as it was/);assert.match(kept.reply,/turning left or right/);
 })();
});

test('the AI is told the photo decides the shape, and a photo/diagram disagreement is the first thing asked',()=>{
 assert.match(RECIPE_RULES,/THE PHOTO DECIDES THE SHAPE/);assert.match(RECIPE_RULES,/topGuard/);assert.match(RECIPE_RULES,/A staircase is ONE part/);
 const l={...straightLayout(),issues:['Something else is odd.','The photo and the diagram disagree: the photo turns at a landing and the diagram shows one straight run. Which do you want?']};
 assert.match(layoutQuestion(l),/^The photo and the diagram disagree:/);
});

test('"you\'re missing the left side and the platform" turns the straight staircase by code, with no AI call and the same result every time',async()=>{
 const current=straightLayout();
 let aiCalls=0;
 const out=await editLayout(current,'ur missing the left side of the staircase and the platform after the first',null,async()=>{aiCalls++;return {request:false};});
 assert.equal(aiCalls,0);
 const c=out.layout.parts[0].construct;
 assert.equal(c.shape,'l_left');assert.equal(c.risers,17);assert.equal(c.stringer,'steel','everything else about the recipe is kept');
 assert.equal(out.layout.parts[0].width,null);assert.equal(out.layout.overall.width,null,'the straight-run footprint no longer applies');
 assert.match(out.reply,/drew the staircase turning left at a landing/);assert.match(out.reply,/guessed/);
 // It really draws a landing and a second flight, and the guessed number is listed as a guess.
 const review=layoutReview(out.layout).layout,x=expandConstruct(c,{unit:'in'});
 assert.equal(x.solids.filter(s=>s.role==='landing').length,1);assert.ok(x.numbers.guessed.includes('lowerRisers'));
 assert.ok(review.parts.length===1,'still one staircase part');
 // "right" alone turns it right; messages with numbers, or about something else, are left to the AI.
 assert.equal(stairShapeEdit(current,'add a platform on the right').layout.parts[0].construct.shape,'l_right');
 assert.equal(stairShapeEdit(current,'add a landing after 8 steps').layout.parts[0].construct.lowerRisers,8,'the person’s step count is used exactly');assert.equal(stairShapeEdit(current,'make the treads thicker'),null);
 assert.equal(stairShapeEdit(out.layout,'add a landing'),null,'a stair that already turns and is confirmed is not turned twice');
});

test('a diagram that writes the stair run as its depth is turned round so the width pill matches the drawing',()=>{
 const l=coerceLayout({title:'x',overall:{width:42,height:126,depth:172,unit:'in'},parts:[{label:'Stair',kind:'stair',width:42,height:126,depth:172,unit:'in',quantity:1,construct:straight}]});
 assert.equal(l.parts[0].width,172);assert.equal(l.parts[0].depth,42);assert.equal(l.overall.width,172);assert.equal(l.overall.depth,42);
 assert.deepEqual(layoutReview(l).layout.issues.filter(t=>/steps add up/.test(t)),[],'the stair matches the diagram either way round');
});

test('the staircase shape is always asked until the person confirms it, whatever the AI guessed',()=>{
 const unconfirmed=l=>({...l,parts:l.parts.map(p=>p.construct?{...p,construct:{...p.construct,shapeConfirmed:undefined}}:p)});
 const straightAsk=layoutQuestion(unconfirmed(straightLayout()));
 assert.match(straightAsk,/I drew it straight, with no landing\. Is that right, or does it turn left or right at a landing\? If it turns, how many steps come before the landing\?$/);
 const turned=stairShapeEdit(straightLayout(),'it turns left after 6 steps').layout;
 assert.equal(layoutQuestion(turned),null,'once the person answers it is not asked again');
 const guessed=layoutQuestion(unconfirmed({...turned,parts:[{...turned.parts[0],construct:{...turned.parts[0].construct,lowerRisers:null}}]}));
 assert.match(guessed,/turning left at a landing \(I guessed half the steps come before the landing\)/);
 assert.match(layoutQuestion(unconfirmed({...turned,parts:[{...turned.parts[0],construct:{...turned.parts[0].construct,lowerRisers:6}}]})),/turning left at a landing after 6 steps/);
 // It comes before the size questions, which depend on it.
 const both=unconfirmed(layoutReview(stairLayout).layout);assert.match(layoutQuestion(both),/I drew it turning left/);
 assert.equal(stairShapeQuestion({parts:[{label:'Base',kind:'cabinet',width:30,height:30,depth:20,unit:'in',quantity:1}]}),null,'cabinets never get this question');
});

test('what the person says about the shape is applied exactly: straight, left or right, steps before the landing, landing size',()=>{
 const base=straightLayout(),c=r=>r.layout.parts[0].construct;
 const straightAnswer=stairShapeEdit({...base,parts:[{...base.parts[0],construct:{...straight,shapeConfirmed:undefined}}]},'it is straight');
 assert.equal(c(straightAnswer).shape,'straight');assert.equal(c(straightAnswer).shapeConfirmed,true);assert.match(straightAnswer.reply,/staircase is straight/);
 const right=stairShapeEdit(base,'it turns right after 6 steps');assert.equal(c(right).shape,'l_right');assert.equal(c(right).lowerRisers,6);assert.match(right.reply,/with 6 steps before it/);
 assert.equal(right.layout.parts[0].width,null,'the straight-run footprint no longer applies');assert.equal(right.layout.overall.depth,null);
 assert.equal(c(stairShapeEdit(base,'turns left, 9 risers then the landing')).lowerRisers,9);
 const sized=stairShapeEdit(right.layout,'make the landing 48 inches');assert.equal(c(sized).landing,48);assert.equal(c(sized).shape,'l_right');assert.equal(c(sized).lowerRisers,6,'nothing else changes');
 // A turn back to straight drops the landing step count.
 const back=stairShapeEdit(right.layout,'no, it is straight');assert.equal(c(back).shape,'straight');assert.ok(!('lowerRisers' in c(back)));
 // Numbers it cannot place, impossible step counts, and messages about other things.
 const tooMany=stairShapeEdit(base,'turns left after 40 steps');assert.equal(tooMany.layout,null);assert.match(tooMany.reply,/between 1 and 16/);
 assert.equal(stairShapeEdit(base,'make it 5 ft wide and add a landing'),null,'unplaced numbers go to the AI');
 assert.equal(stairShapeEdit(base,'move the left cabinet 2 inches'),null);assert.equal(stairShapeEdit(base,'make the treads thicker'),null);
 assert.equal(stairShapeEdit({parts:[{label:'Base',kind:'cabinet',width:30,height:30,depth:20,unit:'in',quantity:1}]},'add a landing'),null,'no staircase, nothing to turn');
});

// ── The AI's narrow second look: it may suggest a turn, never confirm one ──────────────────────────────────────
const say=(...answers)=>{let i=0;return async()=>({text:'```json\n'+JSON.stringify(answers[i++%answers.length])+'\n```'});};
const turn=(t,steps=null)=>({turn:t,stepsBeforeLanding:steps,why:'x'});

test('the turn suggestion needs a clear majority, ignores unclear and failed looks, and only counts step numbers that agree',async()=>{
 assert.deepEqual(await suggestStairTurn([photo],say(turn('left',8),turn('left',8),turn('none'))),{turn:'left',lowerRisers:8});
 assert.deepEqual(await suggestStairTurn([photo],say(turn('left',8),turn('left',7),turn('none'))),{turn:'left',lowerRisers:null},'step counts that disagree are not used');
 assert.deepEqual(await suggestStairTurn([photo],say(turn('none'),turn('none'),turn('right'))),{turn:'none',lowerRisers:null});
 assert.equal(await suggestStairTurn([photo],say(turn('left'),turn('right'),turn('none'))),null,'no majority, no suggestion');
 assert.equal(await suggestStairTurn([photo],say(turn('left'),{turn:'unknown'},{turn:'unknown'})),null,'unclear looks do not count');
 assert.equal(await suggestStairTurn([photo],async()=>{throw Error('down');}),null,'a failed look suggests nothing');
 assert.equal(await suggestStairTurn([photo],async()=>({text:'not json at all'})),null);
});

test('a suggested turn is applied to a straight stair only, stays unconfirmed, and drops the straight-run footprint',()=>{
 const layout=coerceLayout({title:'x',overall:{width:172,height:126,depth:42,unit:'in'},parts:[{label:'Stair',kind:'stair',width:172,height:126,depth:42,unit:'in',quantity:1,construct:{...straight,shapeConfirmed:true}}]});
 unconfirmShapes(layout);assert.equal(layout.parts[0].construct.shapeConfirmed,undefined,'an AI reading never arrives confirmed');
 applyStairSuggestion(layout,{turn:'right',lowerRisers:8});
 assert.equal(layout.parts[0].construct.shape,'l_right');assert.equal(layout.parts[0].construct.lowerRisers,8);
 assert.equal(layout.parts[0].width,null);assert.equal(layout.overall.depth,null);assert.equal(layout.parts[0].construct.shapeConfirmed,undefined);
 assert.match(layoutQuestion(layoutReview(layout).layout),/I drew it turning right at a landing after 8 steps\. Is that right/);
 const keep=coerceLayout({title:'x',overall:{width:172,height:126,depth:42,unit:'in'},parts:[{label:'Stair',kind:'stair',width:172,height:126,depth:42,unit:'in',quantity:1,construct:straight}]});
 applyStairSuggestion(keep,{turn:'none'});assert.equal(keep.parts[0].construct.shape,'straight');
 applyStairSuggestion(keep,null);assert.equal(keep.parts[0].construct.shape,'straight');
});

test('reading a photo with a straight stair takes the narrow second look and draws the turn it finds, still asking the person',async()=>{
 const calls=[];
 const generate=async input=>{calls.push(input);
  if(/does it turn/.test(input.system))return {text:JSON.stringify(turn('left',9))};
  return {text:JSON.stringify(analysisOf({...straightLayout(),parts:[{...straightLayout().parts[0],construct:{...straight,shapeConfirmed:true}}]}))};};
 const result=await analyzePhotos([photo],'Quote this staircase',{generate});
 const c=result.measuredLayout.parts[0].construct;
 assert.equal(c.shape,'l_left');assert.equal(c.lowerRisers,9);assert.equal(c.shapeConfirmed,undefined);
 assert.equal(calls.filter(i=>/does it turn/.test(i.system)).length,3,'three narrow looks');
 assert.match(layoutQuestion(layoutReview(result.measuredLayout).layout),/turning left at a landing after 9 steps/);
 // A stair already read as turning needs no extra look.
 const none=[];await analyzePhotos([photo],'Quote this staircase',{generate:async i=>{none.push(i);return {text:JSON.stringify(analysisOf(stairLayout))};}});
 assert.equal(none.filter(i=>/does it turn/.test(i.system)).length,0);
});

test('the drawing card shows straight / turns left / turns right buttons for each staircase, pressed to match, until the layout is confirmed',()=>{
 const unconfirmed=layoutReview({...stairLayout,parts:[{...stair,construct:{...stair.construct,shapeConfirmed:undefined}}]}).layout;
 const html=stairShapeHtml(unconfirmed);
 assert.match(html,/data-stair-shape="straight"[^>]*aria-pressed="false"/);assert.match(html,/data-stair-shape="left"[^>]*aria-pressed="true"/);assert.match(html,/data-stair-shape="right"[^>]*aria-pressed="false"/);
 assert.match(html,/check against your photo/);assert.match(html,/data-stair-lower="0"[^>]*value="8"/);assert.match(html,/max="15"/);
 assert.doesNotMatch(stairShapeHtml(layoutReview(stairLayout).layout),/check against your photo/,'a confirmed shape is not flagged');
 assert.match(stairShapeHtml(layoutReview(straightLayout()).layout),/aria-pressed="true">Straight/);assert.doesNotMatch(stairShapeHtml(layoutReview(straightLayout()).layout),/data-stair-lower/);
 assert.equal(stairShapeHtml(layoutReview({...stairLayout,parts:[{label:'Base',width:30,height:30,depth:20,unit:'in',quantity:1}]}).layout),'','cabinets get no shape buttons');
 assert.match(measuredLayoutHtml({layout:unconfirmed,confirmed:false}),/ml-shape/);assert.doesNotMatch(measuredLayoutHtml({layout:unconfirmed,confirmed:true}),/ml-shape/);
});
