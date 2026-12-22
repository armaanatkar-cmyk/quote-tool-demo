import {test} from 'node:test';
import assert from 'node:assert/strict';
import {layoutReview,coerceLayout,applyLayoutEdits,sensibleSizes,scopeInventory} from '../src/measured-layout.mjs';
import {measuredLayoutHtml,previewView} from '../public/measured-layout.js';
import {answer} from '../src/agent.mjs';
import {readPhotoAnalysis} from '../src/photos.mjs';
const dims={width:120,height:90,depth:24,unit:'in'};
export const layout={source:'dimensions.png',title:'Storage layout',arrangement:'side_by_side',overall:dims,parts:[{label:'Left box',width:40,height:90,depth:null,unit:'in',quantity:3}],issues:[]};
const plan={responseType:'quote',summary:'Storage, drawer layout needs confirming',questions:[{label:'How many drawers inside each box?',placeholder:'Count per box',options:[]}],queries:[],urls:[],materials:[]};
const args={text:'Here is the dimension sketch',photos:[{name:'dimensions.png'}],chat:{messages:[]},selected:[],settings:{}};
test('unknown dimensions stay unknown, conflicts are checked across units, and HTML is escaped',()=>{
 const r=layoutReview(layout);assert.match(r.layout.issues.join(' '),/confirm depth/);
 assert.equal(r.layout.parts[0].depth,null);
 assert.equal(r.id,layoutReview(r.layout).id);
 const conflict=layoutReview({...layout,overall:{...dims,width:100},parts:[{...layout.parts[0],width:101.6,unit:'cm'}]});
 assert.match(conflict.layout.issues.join(' '),/exceed/);
 const html=measuredLayoutHtml(layoutReview({...layout,title:'<script>alert(1)</script>'}));
 assert.doesNotMatch(html,/<script>/);assert.match(html,/Design sizes/);assert.match(html,/class="ml-missing"><span>\?<\/span>/);
 assert.match(html,/Front view of the measured layout/);assert.match(previewView(layout).svg,/-hatch\)" opacity/,'overall depth does not confirm every section depth');
 // An unknown width is still drawn, but hatched and dashed so it never reads as a measurement.
 const guessed=measuredLayoutHtml(layoutReview({...layout,parts:[{...layout.parts[0],width:null}]}));
 assert.match(guessed,/-hatch\)" opacity/);assert.match(guessed,/stroke-dasharray="6 4"/);
});
test('a diagram is reviewed before questions, exact confirmation enables dynamic intake',async()=>{
 let calls=0;
 const first=await answer(args,{analyzePhotos:async()=>({summary:'Dimension sketch',observations:[],needsConfirmation:['Review measurements'],measuredLayout:layout}),structured:()=>{throw Error('No planning before layout review');}});
 assert.equal(first.stage,'layout');assert.equal(first.measurementLayout.confirmed,false);
 const second=await answer({...args,photos:[],text:"I reviewed the layout",layoutConfirmation:first.measurementLayout.id,chat:{messages:[{role:'assistant',...first}]}},{structured:async(schema,request)=>{
  calls++;assert.match(JSON.stringify(request.messages),/User reviewed this measured layout/);return plan;
 }});
 assert.equal(calls,1);assert.equal(second.stage,'clarify');assert.equal(second.measurementLayout.confirmed,true);
 assert.equal(second.questions[0].label,'How many drawers inside each box?');
 await assert.rejects(answer({...args,photos:[],generateQuote:true,text:'Generate',chat:{messages:[{role:'assistant',...first}]}}),/Confirm project details/);
});
test('corrections invalidate layout confirmation and stale confirmation cannot approve a change',async()=>{
 const current={...layoutReview(layout),confirmed:true};
 const changed={...layout,parts:[{...layout.parts[0],width:45}]};
 const response=await answer({...args,photos:[],text:'The left boxes are 45 inches wide',chat:{messages:[{role:'assistant',stage:'clarify',measurementLayout:current}]}},{structured:async()=>({...plan,measuredLayout:changed})});
 assert.equal(response.stage,'layout');assert.equal(response.measurementLayout.confirmed,false);
 assert.notEqual(response.measurementLayout.id,current.id);
 assert.match(response.measurementLayout.layout.issues.join(' '),/exceed/);
 const stale=await answer({...args,photos:[],text:"I reviewed the old layout",layoutConfirmation:current.id,chat:{messages:[{role:'assistant',...response}]}},{structured:async()=>plan});
 assert.equal(stale.stage,'layout');assert.equal(stale.measurementLayout.confirmed,false);
});
test('diagram extraction preserves numbers and units but never silently substitutes missing sizes',()=>{
 const analysis=readPhotoAnalysis(JSON.stringify({summary:'Labelled dimensions',observations:[],needsConfirmation:['Check labels'],measuredLayout:layout}));
 assert.deepEqual(analysis.measuredLayout,layout);
});

test('quote recalculation and restoration retain the measurement review and export guard',async()=>{
 const {calculateQuote,rawDraft}=await import('../src/quote.mjs');
 const {customerPrice}=await import('../src/print.mjs');
 const draft={title:'Storage',location:'Burnaby',assumptions:[],labor:[],materials:[]};
 const q=calculateQuote({...draft,measurementLayout:{...layoutReview(layout),confirmed:true}},[]);
 assert.equal(q.measurementLayout.layout.parts[0].depth,null);
 const restored=calculateQuote(rawDraft(q),[],q.settings);
 assert.deepEqual(restored.measurementLayout,q.measurementLayout);
 assert.match(customerPrice(restored).error,/missing or conflicting measurements/);
});

test('a ready model response cannot silently omit unresolved diagram questions',async()=>{
 const pending=layoutReview(layout);
 const result=await answer({...args,photos:[],text:'I reviewed it',layoutConfirmation:pending.id,chat:{messages:[{role:'assistant',stage:'layout',measurementLayout:pending}]}},{structured:async()=>({...plan,questions:[]})});
 assert.equal(result.stage,'clarify');assert.match(result.questions[0].label,/Left box: confirm depth/);
 const next=await answer({...args,photos:[],text:'Not sure',chat:{messages:[{role:'assistant',...result}]}},{structured:async()=>({...plan,questions:[]})});
 assert.equal(next.stage,'ready','an already-asked unknown must not cause an endless loop');
});

test('a sketch without written units or with loose values is repaired for review, not discarded',()=>{
 const analysis=readPhotoAnalysis(JSON.stringify({summary:'Sketch',observations:[],needsConfirmation:['Check'],measuredLayout:{title:'Under-stair',arrangement:'odd',overall:{width:'84',height:75,depth:'20.2"'},parts:[{name:'Left',width:'?',height:null,quantity:'1'},{label:'Tall cabinet',width:24,quantity:2.5}],issues:Array.from({length:30},(_,i)=>'Issue '+i)}}));
 const l=analysis.measuredLayout;
 assert.equal(l.overall.unit,'in');assert.equal(l.overall.width,84);assert.equal(l.overall.depth,20.2);
 assert.equal(l.arrangement,'side_by_side');assert.equal(l.parts[0].label,'Left');assert.equal(l.parts[0].width,null);assert.equal(l.parts[0].quantity,1);
 assert.equal(l.parts[1].quantity,null);assert.equal(l.issues.length,16);assert.match(l.issues[0],/does not show units/);
 assert.equal(coerceLayout(null),null);assert.equal(coerceLayout({parts:[],overall:{}}),null);
});
test('measurements typed in the review panel are applied, keep section names, and set one unit',async()=>{
 const pending=layoutReview({...layout,issues:['The sketch does not show units. Inches are assumed; change them if needed.']});
 const edited=applyLayoutEdits(pending.layout,{unit:'cm',overall:{width:300,height:200,depth:60},parts:[{width:100,height:200,depth:60,quantity:3}]});
 assert.equal(edited.parts[0].label,'Left box');assert.equal(edited.parts[0].unit,'cm');assert.equal(edited.overall.unit,'cm');
 assert.doesNotMatch(edited.issues.join(' '),/does not show units/);
 assert.throws(()=>applyLayoutEdits(pending.layout,{overall:{width:1,height:1,depth:1},parts:[]}));
 const confirmed=await answer({...args,photos:[],text:'Checked',layoutConfirmation:pending.id,layoutEdits:{overall:{width:120,height:90,depth:24},parts:[{width:40,height:90,depth:22,quantity:3}]},chat:{messages:[{role:'assistant',stage:'layout',measurementLayout:pending}]}},{structured:async()=>plan});
 assert.equal(confirmed.measurementLayout.confirmed,true);assert.equal(confirmed.measurementLayout.layout.parts[0].depth,22);
 assert.doesNotMatch(confirmed.measurementLayout.layout.issues.join(' '),/confirm depth/);
});
test('a sketch upload always reaches the measurement review, even when no numbers were read',async()=>{
 const result=await answer({...args,photos:[{name:'dimension-sketch-plan.jpg'}]},{analyzePhotos:async()=>({summary:'Sketch',observations:[],needsConfirmation:['Check'],components:[{name:'Left box',visibleFeatures:[],needsConfirmation:[]},{name:'Tall cabinet',visibleFeatures:[],needsConfirmation:[]}]}),structured:()=>{throw Error('No planning before layout review');}});
 assert.equal(result.stage,'layout');assert.deepEqual(result.measurementLayout.layout.parts.map(p=>p.label),['Left box','Tall cabinet']);
 assert.equal(result.measurementLayout.layout.parts[0].width,null);
});
test('sample under-stair measurements draw 3D, front and top views with sloped tops, fronts and differing depths',async()=>{
 const {readFile}=await import('node:fs/promises');
 const {layoutViews}=await import('../public/measured-layout.js');
 const {renderApprovalImage}=await import('../src/approvals.mjs');
 const sharp=(await import('sharp')).default;
 const r=layoutReview(JSON.parse(await readFile(new URL('./fixtures/under-stair-layout.json',import.meta.url),'utf8')));
 assert.ok(r.layout.issues.some(t=>t.includes('Example measurements')));
 const v=layoutViews(r.layout);
 // Three sloped sections draw as four-point polygons with a lower right corner; the tall cabinet stays rectangular.
 assert.equal((v.front.svg.match(/<polygon points/g)??[]).length>=3,true);
 assert.match(v.top.svg,/Depth 22\.8 in/);assert.match(v.top.svg,/Depth 20\.2 in/);
 assert.equal((v.preview.svg.match(/stroke-linecap="round"\/>/g)??[]).length>=6,true); // drawer and door handles
 assert.doesNotMatch(v.preview.svg+v.front.svg+v.top.svg,/stroke-dasharray="(5|6) 4"/); // nothing guessed
 const html=measuredLayoutHtml(r);assert.match(html,/30 → 45/);assert.match(html,/3 drawers/);
 const png=await renderApprovalImage({review:{...r,confirmed:true}});
 assert.equal((await sharp(png).metadata()).format,'png');
});
test('a sloped section without its low-end height is flagged, and typed fronts and slopes are kept',()=>{
 const sloped={...layout,parts:[{...layout.parts[0],slope:'down_right',lowHeight:null,fronts:{kind:'drawers',count:2}}]};
 assert.match(layoutReview(sloped).layout.issues.join(' '),/low end of the slope/);
 const edited=applyLayoutEdits(sloped,{overall:{width:120,height:90,depth:24},parts:[{width:40,height:90,depth:24,quantity:3,slope:'down_right',lowHeight:40,fronts:{kind:'doors',count:1}}]});
 assert.equal(edited.parts[0].lowHeight,40);assert.deepEqual(edited.parts[0].fronts,{kind:'doors',count:1});
 const flat=applyLayoutEdits(sloped,{overall:{width:120,height:90,depth:24},parts:[{width:40,height:90,depth:24,quantity:3,slope:'none'}]});
 assert.equal(flat.parts[0].slope,'none','choosing Flat is remembered');assert.deepEqual(flat.parts[0].fronts,{kind:'drawers',count:2});
});

test('rechecking a complex drawing accepts generated warnings and clears corrected slope checks',()=>{
 const complex={...layout,issues:Array.from({length:16},(_,i)=>'User detail '+i),parts:Array.from({length:12},(_,i)=>({...layout.parts[0],label:'Section '+i,width:null,height:null,depth:null}))};
 const first=layoutReview(complex);assert.equal(first.layout.issues.length,28);assert.equal(layoutReview(first.layout).id,first.id);
 const missing=layoutReview({...layout,parts:[{...layout.parts[0],slope:'down_left',lowHeight:null}]});
 const fixed=applyLayoutEdits(missing.layout,{overall:{width:120,height:90,depth:24},parts:[{width:40,height:90,depth:24,quantity:3,slope:'down_left',lowHeight:40}]});
 assert.ok(!layoutReview(fixed).layout.issues.some(t=>t.includes('low end')));
});

test('confirming a sample layout advances intake even if the planner classifies it as explanation',async()=>{
 const sample=layoutReview({...layout,issues:['Example measurements only; replace them with site measurements before pricing.']});
 const result=await answer({...args,photos:[],text:'I reviewed the measured layout. Please continue.',layoutConfirmation:sample.id,chat:{messages:[{role:'assistant',stage:'layout',measurementLayout:sample}]}},{
  structured:async()=>({...plan,responseType:'explanation',newProject:true,measuredLayout:{...layout,parts:[{...layout.parts[0],width:99}]},questions:[{label:'How many drawers should be inside each section?',placeholder:'Count or Not sure',options:[]}]}),
  research:()=>{throw Error('Intake must not start pricing');},
 });
 assert.equal(result.stage,'clarify');assert.equal(result.intakeMode,'dynamic');assert.equal(result.measurementLayout.confirmed,true);
 assert.equal(result.quote,null);assert.match(result.questions[0].label,/drawers/);
 assert.equal(result.measurementLayout.layout.parts[0].width,40,'confirmation must preserve the drawing the user reviewed');
 assert.ok(result.measurementLayout.layout.issues.some(i=>i.startsWith('Example measurements')));
});

test('Not sure after a measured question continues intake despite an explanation classification',async()=>{
 const reviewed={...layoutReview(layout),confirmed:true};
 const question={label:'What size should the drawers be in each section?',placeholder:'Sizes or Not sure',options:[]};
 const result=await answer({...args,photos:[],text:question.label+': Not sure',chat:{messages:[{role:'assistant',stage:'clarify',measurementLayout:reviewed,questions:[question]}]}},{
  structured:async()=>({...plan,responseType:'explanation',newProject:true,questions:[question]}),
  research:()=>{throw Error('Unknown answers must not start research');},
 });
 assert.equal(result.stage,'clarify');
 assert.ok(!result.questions.some(q=>q.label===question.label));
 assert.deepEqual(result.measurementLayout,reviewed);
 assert.equal(result.quote,null);
 const next=await answer({...args,photos:[],text:'Not sure',chat:{messages:[{role:'assistant',stage:'clarify',measurementLayout:reviewed,questions:[question]}, {role:'assistant',...result}]}},{structured:async()=>({...plan,responseType:'explanation',questions:[]})});
 assert.equal(next.stage,'ready');
});

test('explicit unknown continuation reaches review even when AI reopens sample measurements',async()=>{
 const reviewed={...layoutReview(layout),confirmed:true};
 const result=await answer({...args,photos:[],text:'Continue to project review with unanswered details left unknown.\nUse these project details:\n- Drawer sizes: Not sure',chat:{messages:[{role:'assistant',stage:'clarify',summary:'Sample storage',measurementLayout:reviewed,questions:plan.questions}]}},{
  structured:async()=>({...plan,responseType:'explanation',newProject:true,measuredLayout:{...layout,title:'Changed'},questions:[{label:'Was this measured on site?',options:[]}]}),
  research:()=>{throw Error('Review must not start pricing');},
 });
 assert.equal(result.stage,'ready');assert.deepEqual(result.questions,[]);
 assert.deepEqual(result.measurementLayout,reviewed);assert.equal(result.quote,null);
 assert.match(result.text,/left unknown/);
});

test('an unknown answer from a stale panel cannot replace an already-reviewed ready layout',async()=>{
 const reviewed={...layoutReview(layout),confirmed:true};
 const result=await answer({...args,photos:[],text:'Use these project details:\n- Drawer sizes: Not sure',chat:{messages:[{role:'assistant',stage:'ready',measurementLayout:reviewed,questions:[]}]}},{structured:async()=>({...plan,newProject:true,measuredLayout:{...layout,title:'Unexpected new layout'}})});
 assert.equal(result.stage,'ready');assert.deepEqual(result.measurementLayout,reviewed);
 assert.equal(result.quote,null);assert.deepEqual(result.questions,[]);
});

test('a real dimension correction is still reviewed when another answer is unknown',async()=>{
 const reviewed={...layoutReview(layout),confirmed:true};
 const corrected={...layout,overall:{...layout.overall,width:130}};
 const result=await answer({...args,photos:[],text:'Use these project details:\n- Overall width: 130 inches\n- Drawer sizes: Not sure',chat:{messages:[{role:'assistant',stage:'clarify',measurementLayout:reviewed,questions:plan.questions}]}},{structured:async()=>({...plan,measuredLayout:corrected})});
 assert.equal(result.stage,'layout');assert.equal(result.measurementLayout.layout.overall.width,130);
 assert.equal(result.measurementLayout.confirmed,false);
});

test('editing the drawing of a ready design does not reopen questions already answered or marked Not sure',async()=>{
 const confirmed={...layoutReview(layout),confirmed:true};
 const asked={label:'How many drawers inside each box?',placeholder:'',options:[]};
 const messages=[{role:'assistant',stage:'clarify',measurementLayout:confirmed,questions:[asked]},{role:'user',text:'Not sure'},{role:'assistant',stage:'ready',measurementLayout:confirmed,questions:[],summary:'Storage'}];
 let prompt;
 const result=await answer({...args,photos:[],text:'I’ve updated the design for the reviewer’s requested changes',layoutConfirmation:confirmed.id,layoutEdits:{overall:{width:126,height:90,depth:24},parts:[{width:42,height:90,depth:24,quantity:3}]},chat:{messages}},{structured:async(schema,request)=>{prompt=request.messages.at(-1).content;return {...plan,questions:[{label:'Should each box still have the same drawers?',placeholder:'',options:[]}]};}});
 assert.equal(result.stage,'ready');assert.equal(result.measurementLayout.layout.parts[0].width,42);
 assert.match(prompt,/already finished intake/);
});

const stair=()=>({source:'langley.jpg',title:'Under-stair storage',arrangement:'side_by_side',overall:{width:176,height:228,depth:94,unit:'cm'},parts:[
 {label:'Left',width:50.5,height:139.75,depth:94,unit:'cm',quantity:1,slope:'down_right',lowHeight:84,stack:[{kind:'pull-outs'},{kind:'pull-out'}]},
 {label:'Middle',width:50.5,height:202,depth:94,unit:'cm',quantity:1,slope:'down_right',lowHeight:null,stack:[{kind:'pull-out'},{kind:'drawers'},{kind:'drawer'}]},
 {label:'Tall',width:75,height:228,depth:94,unit:'cm',quantity:1,stack:[{kind:'pull-out'}]}],issues:[]});
test('under-stair sections keep mixed fronts, fall the right way and sit on one straight slope',()=>{
 const l=coerceLayout(stair());
 assert.deepEqual(l.parts.map(p=>p.slope),['down_left','down_left','down_left'],'heights rising to a taller unit on the right mean the left end is low, and the slope carries into it');
 assert.deepEqual(l.parts.map(p=>[p.lowHeight,p.height]),[[84,143],[143,202],[202,228]],'joins between the two measured ends are interpolated');
 assert.deepEqual(l.parts[0].stack.map(f=>f.kind),['pull-out','pull-out'],'stacked pull-outs stay pull-outs');
 assert.deepEqual(l.parts[1].stack.map(f=>f.kind),['pull-out','drawer','drawer']);
 const html=measuredLayoutHtml(layoutReview(l));
 assert.match(html,/sloped pull-out \+ 2 drawers/);assert.match(previewView(l).svg,/one pull-out shown slid open/);
 const edited=applyLayoutEdits(l,{unit:'in',overall:{width:69.3,height:89.8,depth:37},parts:l.parts.map(p=>({width:p.width/2.54,height:p.height/2.54,depth:37,quantity:1}))});
 assert.deepEqual(edited.parts[1].stack.map(f=>f.kind),['pull-out','drawer','drawer'],'editing sizes keeps the fronts');
 assert.equal(applyLayoutEdits(l,{overall:{width:176,height:228,depth:94},parts:l.parts.map((p,i)=>({width:p.width,height:p.height,depth:p.depth,quantity:1,...(i===0?{stack:null,fronts:{kind:'doors',count:2}}:{})}))}).parts[0].stack,undefined,'choosing a single front type replaces the mix');
});

test('the stair slope carries into a taller neighbour as one smooth line, unless that section is set flat',()=>{
 const l=layoutReview(coerceLayout(stair())).layout;
 assert.deepEqual([l.parts[2].slope,l.parts[2].lowHeight,l.parts[2].height,l.parts[2].slopeRun],['down_left',202,228,22.3]);
 assert.match(measuredLayoutHtml(layoutReview(l)),/202 → 228/);
 const flat=applyLayoutEdits(l,{overall:{width:176,height:228,depth:94},parts:l.parts.map((p,i)=>({width:p.width,height:p.height,depth:p.depth,quantity:1,slope:i===2?'none':p.slope,lowHeight:p.lowHeight}))});
 const stepped=layoutReview(flat).layout.parts[2];
 assert.equal(stepped.slope,'none');assert.equal(stepped.slopeRun,undefined,'a flat top keeps its step');
 const kept=layoutReview(applyLayoutEdits(l,{overall:{width:176,height:228,depth:94},parts:l.parts.map(p=>({width:p.width,height:p.height,depth:p.depth,quantity:1,slope:p.slope,lowHeight:p.lowHeight}))})).layout.parts[2];
 assert.equal(kept.slopeRun,22.3,'editing other sizes keeps the carried slope');
});

test('a typed drawing change gets its own edit and returns the updated drawing for review',async()=>{
 const confirmed={...layoutReview(coerceLayout(stair())),confirmed:true};
 const chat={messages:[{role:'assistant',stage:'clarify',measurementLayout:confirmed,questions:[{label:'Which slides?',placeholder:'',options:[]}],summary:'Under-stair'}]};
 let planned=false;const structured=async()=>{planned=true;return plan;};
 const changed=await answer({...args,photos:[],text:'make the left section 46 cm wide',chat},{structured,editLayout:async(layout)=>({request:true,reply:'I made the left section 46 cm wide.',layout:{...layout,parts:layout.parts.map((p,i)=>i?p:{...p,width:46})}})});
 assert.equal(changed.stage,'layout');assert.equal(changed.measurementLayout.confirmed,false);assert.equal(changed.measurementLayout.layout.parts[0].width,46);
 assert.match(changed.text,/46 cm wide.*confirm/);assert.equal(planned,false,'the drawing edit answers without a second intake round');
 const same=await answer({...args,photos:[],text:'is the slope right?',chat},{structured,editLayout:async()=>({request:true,reply:'Yes, it already runs in one line.',layout:null})});
 assert.equal(same.stage,'clarify');assert.equal(same.questions.length,1,'the current questions stay');
 const other=await answer({...args,photos:[],text:'Use these project details:\n- Which slides?: soft close',chat},{structured,editLayout:async()=>{throw Error('should not edit');}});
 assert.ok(planned,'intake answers go to the normal intake');assert.notEqual(other.stage,'layout');
});

test('answered project details never become an explanation, reworded repeats are dropped, and a second round goes to review',async()=>{
 const reviewed={...layoutReview(layout),confirmed:true};
 const first=[{label:'What slide system should the pull-outs use?',placeholder:'',options:[]},{label:'What material and finish for the boxes?',placeholder:'',options:[]}];
 const messages=[{role:'assistant',stage:'layout',measurementLayout:{...reviewed,confirmed:false}},{role:'user',text:'I reviewed the measured layout. Please continue.'},{role:'assistant',stage:'clarify',measurementLayout:reviewed,questions:first}];
 const reply='Use these project details:\n- What slide system should the pull-outs use?: slide drawers\n- What material and finish for the boxes?: plywood boxes with painting';
 const result=await answer({...args,photos:[],text:reply,chat:{messages}},{
  structured:async()=>({...plan,responseType:'explanation',questions:[{label:'Which specific slide model should the pull-out systems use?',placeholder:'',options:[]},{label:'Should the tall pull-out have shelves inside?',placeholder:'',options:[]}]}),
  research:()=>{throw Error('Intake must not start pricing');},
 });
 assert.equal(result.stage,'clarify','an answered form must not be treated as a plain explanation');
 assert.deepEqual(result.questions.map(q=>q.label),['Should the tall pull-out have shelves inside?']);
 const next=await answer({...args,photos:[],text:'Use these project details:\n- Should the tall pull-out have shelves inside?: yes',chat:{messages:[...messages,{role:'user',text:reply},{role:'assistant',...result}]}},{
  structured:async()=>({...plan,responseType:'quote',questions:[{label:'What framing should the cabinet use?',placeholder:'',options:[]}]}),
 });
 assert.equal(next.stage,'ready');assert.deepEqual(next.questions,[]);
});

test('the counted scope from the diagram lists every pull-out, slide pair and a realistic hour floor for review',async()=>{
 const {scopeInventory}=await import('../src/measured-layout.mjs');const {reviewHours}=await import('../src/agent.mjs');
 const l=layoutReview(coerceLayout(stair())).layout;
 const inv=scopeInventory(l);
 assert.equal(inv.pullOuts,6);assert.equal(inv.tallPullOuts,1);assert.equal(inv.boxes,3);
 assert.equal(inv.slidePairs,6);assert.equal(inv.slideLengthIn,36,'94 cm deep units need 36 inch slides');
 assert.ok(inv.plywoodSheets>=8&&inv.plywoodSheets<=14,'boxes, fronts and shallow drawer boxes, not a second full-height box per pull-out');
 assert.match(inv.text,/pull-out boxes/);
 assert.doesNotMatch(inv.text,/offcut waste/);
 assert.match(inv.text,/6 full-depth pull-outs/);
 // About 3.5–5 working days for two people: tight range, not a 50% spread.
 assert.ok(inv.hours.low>=50&&inv.hours.high<=85&&inv.hours.high>inv.hours.low&&inv.hours.high/inv.hours.low<1.4);
 assert.ok(inv.days>=3.5&&inv.days<=5);
 // One method only: any model guess, high or low, is replaced by the counted hours.
 for(const guess of [{low:1,high:7,basis:'guess'},{low:200,high:300,basis:'guess'},{low:inv.hours.low,high:inv.hours.high+20,basis:'fine'}]){const r=reviewHours(guess,inv);assert.equal(r.low,inv.hours.low);assert.equal(r.high,inv.hours.high);}
 assert.equal(reviewHours({low:5,high:9,basis:'guess'},null).low,5,'without a drawing the estimate is kept');
 // The same design always gives the same hours.
 assert.deepEqual(scopeInventory(layoutReview(coerceLayout(stair())).layout).hours,inv.hours);
 // Common-sense price check: about $900–$1,800 per pull-out.
 const {priceCheck}=await import('../src/measured-layout.mjs');
 assert.equal(priceCheck(inv,7000,9000),null);assert.match(priceCheck(inv,12000,14000),/high for shop-built/);assert.match(priceCheck(inv,2000,3000),/low for shop-built/); assert.equal(priceCheck({pullOuts:1},99999,99999),null);
 const giant=layoutReview(coerceLayout(stair())).layout;
 giant.parts[2]={...giant.parts[2],unit:'in',height:202,lowHeight:168};
 const blocked=scopeInventory(giant);
 assert.equal(blocked.plywoodSheets,null,'a section taller than one storey is not turned into a plywood order');
 assert.match(blocked.text,/taller than one storey/);
 assert.match(layoutReview(giant).layout.issues.join(' '),/taller than one storey/);
});

test('sizes taller than one storey are reread as centimetres, and a normal cabinet is left alone',()=>{
 const labeled={source:'langley.jpg',title:'LANGLEY',arrangement:'side_by_side',overall:{width:176,height:202.5,depth:37,unit:'in'},parts:[
  {label:'Left',width:50.5,height:143.2,depth:37,unit:'in',quantity:1,slope:'down_left',lowHeight:84,stack:[{kind:'pull-out',height:null},{kind:'pull-out',height:null}]},
  {label:'Centre',width:50.5,height:202.5,depth:37,unit:'in',quantity:1,slope:'down_left',lowHeight:143.2,stack:[{kind:'pull-out',height:null},{kind:'drawer',height:null},{kind:'drawer',height:null}]},
  {label:'Right',width:75,height:202,depth:37,unit:'in',quantity:1,stack:[{kind:'pull-out',height:null}]}],issues:[]};
 const fixed=sensibleSizes(labeled);
 assert.match(fixed.note,/centimetres/);
 assert.match(fixed.note,/Depth is still 37 in/);
 assert.ok(fixed.layout.parts.every(p=>p.height<108&&p.depth===37));
 assert.ok(fixed.layout.overall.width<80&&fixed.layout.overall.depth===37);
 const again=sensibleSizes(layoutReview(fixed.layout).layout);
 assert.equal(again.note,null,'the corrected sizes are not converted a second time');
 const sheets=scopeInventory(layoutReview(fixed.layout).layout).plywoodSheets;
 assert.ok(sheets>=8&&sheets<=16,`sheet count after the unit fix, got ${sheets}`);
 const normal=sensibleSizes(layoutReview(coerceLayout(stair())).layout);
 assert.equal(normal.note,null);
});

test('a wording-only drawing edit keeps every measurement and the slope exactly',async()=>{
 const current=layoutReview(coerceLayout(stair())).layout;
 const result=await answer({...args,photos:[],text:'the lower ones are all pull-outs too, not drawers',chat:{messages:[{role:'assistant',stage:'ready',measurementLayout:{...layoutReview(current),confirmed:true},questions:[]}]}},{
  editLayout:async(cur,request)=>{const {editLayout}=await import('../src/agent.mjs');return editLayout(cur,request,'',async()=>({request:true,changed:true,reply:'Updated.',layout:{...cur,parts:cur.parts.map(p=>({...p,height:null,lowHeight:null,slopeRun:null,stack:p.stack.map(()=>({kind:'pull-out',height:null}))}))}}));},
 });
 const parts=result.measurementLayout.layout.parts;
 assert.deepEqual(parts.map(p=>[p.height,p.lowHeight,p.slopeRun??null]),current.parts.map(p=>[p.height,p.lowHeight,p.slopeRun??null]));
 assert.ok(parts.every(p=>p.stack.every(f=>f.kind==='pull-out')));
});

test('a count like 6 pull-outs is not a measurement, so it cannot move the slope',async()=>{
 const {editLayout}=await import('../src/agent.mjs');
 const current=layoutReview(coerceLayout(stair())).layout;
 const edit=await editLayout(current,'The scope is 6 pull-outs: two on the left, three in the middle, one large on the right','',async()=>({request:true,changed:true,reply:'ok',layout:{...current,parts:current.parts.map((p,i)=>({...p,height:[125.3,166.6,228][i],lowHeight:[84,125.3,166.6][i],stack:p.stack.map(()=>({kind:'pull-out',height:null}))}))}}));
 assert.deepEqual(edit.layout.parts.map(p=>[p.height,p.lowHeight]),current.parts.map(p=>[p.height,p.lowHeight]));
});

test('direct top-shape edits use identical live and saved slope geometry and preserve a flat choice',async()=>{
 const {fillSlopeHeights:live}=await import('../public/layout-model.js');
 const layout={source:'User measurements',title:'Storage',arrangement:'side_by_side',overall:{width:176,height:228,depth:93.98,unit:'cm'},parts:[{label:'Left',width:50.5,height:143,depth:93.98,unit:'cm',quantity:1,slope:'down_left',lowHeight:84},{label:'Middle',width:50.5,height:202,depth:93.98,unit:'cm',quantity:1,slope:'down_left',lowHeight:143},{label:'Right',width:75,height:228,depth:93.98,unit:'cm',quantity:1,slope:'none'}],issues:[]};
 const edits={unit:'cm',overall:{width:176,height:228,depth:93.98},parts:layout.parts.map((p,i)=>({width:p.width,height:p.height,depth:p.depth,quantity:1,slope:i===2?'continue':p.slope,lowHeight:p.lowHeight??null}))};
 const saved=layoutReview(applyLayoutEdits(layout,edits)).layout;
 const preview=live({...layout,parts:layout.parts.map((p,i)=>({...p,...edits.parts[i]}))});
 assert.equal(saved.parts[2].slope,'down_left');
 assert.equal(saved.parts[2].lowHeight,202);
 assert.equal(saved.parts[2].slopeRun,22.3);
 assert.deepEqual(saved.parts,preview.parts);
 edits.parts[2].slope='none';
 const flat=layoutReview(applyLayoutEdits(saved,edits)).layout.parts[2];
 assert.equal(flat.slope,'none');
 assert.equal(flat.slopeRun,undefined);
});

test('dragging model dividers preserves total width and connected roof joins; outside edge changes overall width',async()=>{
 const {dragLayout,connectLayoutTops}=await import('../public/layout-model.js');
 const layout={source:'Design',title:'Storage',arrangement:'side_by_side',overall:{width:176,height:228,depth:94,unit:'cm'},parts:[{label:'Left',width:50.5,height:143,depth:94,unit:'cm',quantity:1,slope:'down_left',lowHeight:84},{label:'Middle',width:50.5,height:202,depth:94,unit:'cm',quantity:1,slope:'down_left',lowHeight:143},{label:'Right',width:75,height:228,depth:94,unit:'cm',quantity:1,slope:'none'}],issues:[]};
 const connected=connectLayoutTops(layout);
 assert.equal(connected.parts[2].slope,'down_left');
 const moved=dragLayout(connected,{kind:'divider',index:0,delta:10});
 assert.equal(moved.overall.width,176);assert.equal(moved.parts[0].width,60.5);assert.equal(moved.parts[1].width,40.5);
 assert.equal(moved.parts[0].height,moved.parts[1].lowHeight);assert.equal(moved.parts[1].height,moved.parts[2].lowHeight);
 assert.equal(layout.parts[0].width,50.5);
 const clamped=dragLayout(connected,{kind:'divider',index:0,delta:99999});assert.ok(clamped.parts[1].width>0);
 const wider=dragLayout(connected,{kind:'width',index:2,delta:10});assert.equal(wider.overall.width,186);
 const taller=dragLayout(connected,{kind:'height',index:0,delta:4});assert.equal(taller.parts[0].height,taller.parts[1].lowHeight);
});

test('ordinary answers include unsaved design sizes as unconfirmed context, not a drawing-edit request',async()=>{
 const reviewed={...layoutReview(layout),confirmed:true};let prompt='',edited=false;
 const result=await answer({...args,photos:[],text:'202 is the shoulder; 228 is the full height.',designContext:{layoutId:reviewed.id,edits:{unit:'in',overall:{width:150,height:90,depth:24},parts:[{width:50,height:90,depth:24,quantity:3}]}},chat:{messages:[{role:'assistant',stage:'clarify',measurementLayout:reviewed,questions:[{label:'What do 202 and 228 refer to?',options:[],placeholder:''}]}]}},{editLayout:async()=>{edited=true;throw Error('Not a drawing edit');},structured:async(schema,request)=>{prompt=JSON.stringify(request.messages);return {...plan,questions:[{label:'Which finish would you like?',options:[],placeholder:''}]};}});
 assert.equal(edited,false);assert.match(prompt,/Current on-screen design/);assert.match(prompt,/NOT verified site measurements/);assert.equal(result.measurementLayout.layout.parts[0].width,50);assert.equal(result.measurementLayout.confirmed,false);assert.equal(result.stage,'clarify');assert.match(result.text,/Which finish/);
});

test('editing a connected low edge or clipped corner moves its shared roof instead of ignoring the value',async()=>{
 const {dragLayout,connectLayoutTops}=await import('../public/layout-model.js');
 const design=connectLayoutTops({source:'User design',title:'Storage',arrangement:'side_by_side',overall:{width:176,height:228,depth:94,unit:'cm'},parts:[{label:'Left',width:50.5,height:143,lowHeight:84,slope:'down_left',depth:94,unit:'cm',quantity:1},{label:'Middle',width:50.5,height:202,lowHeight:143,slope:'down_left',depth:94,unit:'cm',quantity:1},{label:'Tall',width:75,height:228,slope:'none',depth:94,unit:'cm',quantity:1}],issues:[]});
 const low=dragLayout(design,{kind:'low',index:1,delta:10});assert.equal(low.parts[1].lowHeight,153);assert.equal(low.parts[0].height,153);assert.equal(low.parts[0].lowHeight,104);
 const corner=dragLayout(design,{kind:'low',index:2,delta:5});assert.equal(corner.parts[1].height,207);assert.equal(corner.parts[2].lowHeight,207);assert.equal(corner.parts[2].height,228);assert.ok(corner.parts[2].slopeRun<design.parts[2].slopeRun);
});

test('drag points sit only where they change something: slope ends, dividers, flat tops, front splits and depth',async()=>{
 const {dragLayout,connectLayoutTops}=await import('../public/layout-model.js');
 const {handleSpecs,layoutGeometry}=await import('../public/measured-layout.js');
 const design=connectLayoutTops({source:'User design',title:'Storage',arrangement:'side_by_side',overall:{width:176,height:228,depth:94,unit:'cm'},parts:[{label:'Left',width:50.5,height:143,lowHeight:84,slope:'down_left',depth:94,unit:'cm',quantity:1},{label:'Middle',width:50.5,height:202,lowHeight:143,slope:'down_left',depth:94,unit:'cm',quantity:1},{label:'Tall',width:75,height:228,slope:'none',depth:94,unit:'cm',quantity:1,fronts:{kind:'drawers',count:3}}],issues:[]});
 const specs=handleSpecs(design,layoutGeometry(design)),of=kind=>specs.filter(h=>h.kind===kind);
 // One shared stair line: its two ends, not a point at every join.
 assert.deepEqual(of('low').map(h=>h.index),[0]);
 assert.deepEqual(of('height').map(h=>h.index).sort(),[1,2]);
 assert.deepEqual(of('divider').map(h=>h.index),[0,1]);assert.deepEqual(of('width').map(h=>h.index),[2]);
 assert.deepEqual(of('front').map(h=>h.front).sort(),[1,2]);assert.ok(of('front').every(h=>h.only==='front'));
 assert.equal(of('depth').length,3);assert.ok(of('depth').every(h=>h.only==='preview'));
 // Front splits trade height with the front above; the top front keeps at least the minimum.
 const stacked={...design,parts:design.parts.map((p,i)=>i===2?{...p,stack:[{kind:'drawer',height:null},{kind:'drawer',height:60},{kind:'drawer',height:60}]}:p)};
 const lower=dragLayout(stacked,{kind:'front',index:2,front:2,delta:10});assert.deepEqual(lower.parts[2].stack.map(f=>f.height),[null,50,70]);
 const upper=dragLayout(stacked,{kind:'front',index:2,front:1,delta:999});assert.ok(upper.parts[2].stack[1].height<228-60);
 const deeper=dragLayout(design,{kind:'depth',index:1,delta:6});assert.equal(deeper.parts[1].depth,100);assert.equal(deeper.overall.depth,100);assert.equal(design.parts[1].depth,94);
});

test('drag points exist for every arrangement and quantity, and each one edits the right size',async()=>{
 const {dragLayout}=await import('../public/layout-model.js');
 const {handleSpecs,layoutGeometry,frontView,previewView}=await import('../public/measured-layout.js');
 const mk=(arrangement,parts)=>({source:'Design',title:'Test',arrangement,overall:{width:null,height:null,depth:60,unit:'cm'},parts:parts.map((p,i)=>({label:'P'+(i+1),width:60,height:80,depth:50,unit:'cm',quantity:1,...p})),issues:[]});
 const kinds=l=>handleSpecs(l,layoutGeometry(l)).map(h=>`${h.kind}${h.index}`);
 // Separate pieces each own their width and height; none shares a divider.
 const separate=mk('separate',[{},{height:100}]);
 assert.deepEqual(kinds(separate).filter(k=>!k.startsWith('depth')),['width0','height0','width1','height1']);
 const widened=dragLayout(separate,{kind:'width',index:1,delta:10});assert.equal(widened.parts[1].width,70);assert.equal(widened.parts[0].width,60);assert.equal(widened.overall.width,130);
 // A stack: the wall between two sections trades height, the top handle grows the whole stack, widths are independent.
 const stack=mk('stacked',[{height:70},{height:50,width:80}]);
 assert.deepEqual(kinds(stack).filter(k=>!k.startsWith('depth')).sort(),['divider0','height0','width0','width1']);
 const wall=dragLayout(stack,{kind:'divider',index:0,delta:10});assert.equal(wall.parts[0].height,60);assert.equal(wall.parts[1].height,60);
 const clamped=dragLayout(stack,{kind:'divider',index:0,delta:9999});assert.ok(clamped.parts[0].height>0);
 const taller=dragLayout(stack,{kind:'height',index:0,delta:15});assert.equal(taller.overall.height,135);
 const wide=dragLayout(stack,{kind:'width',index:0,delta:30});assert.equal(wide.parts[0].width,90);assert.equal(wide.overall.width,90);
 // Copies share one size: one set of points on the edge that carries them all, so the edge follows the pointer.
 const copies=mk('side_by_side',[{quantity:3},{}]);
 assert.deepEqual(kinds(copies).filter(k=>!k.startsWith('depth')),['height0','divider0','width1','height1']);
 const shifted=dragLayout(copies,{kind:'divider',index:0,delta:30});assert.equal(shifted.parts[0].width,70);assert.equal(shifted.parts[1].width,30);
 // Every drawn arrangement renders its points in both views.
 for(const l of [separate,stack,copies]){
  const geo=layoutGeometry(l);
  assert.ok((frontView(l,geo,'a',true).svg.match(/data-ml-drag/g)||[]).length>=3);
  assert.ok((previewView(l,geo,'b',true).svg.match(/data-ml-drag="depth"/g)||[]).length>=1);
 }
});

test('drag points never sit on top of each other, even in narrow sections',async()=>{
 const {frontView,layoutGeometry}=await import('../public/measured-layout.js');
 const l={source:'Design',title:'Test',arrangement:'side_by_side',overall:{width:300,height:200,depth:50,unit:'cm'},parts:Array.from({length:8},(_,i)=>({label:'P'+(i+1),width:i%2?6:60,height:150,depth:50,unit:'cm',quantity:1,fronts:{kind:'drawers',count:4}})),issues:[]};
 const svg=frontView(l,layoutGeometry(l),'c',true).svg,spots=[...svg.matchAll(/class="ml-drag-handle"[^>]*translate\(([\d.-]+) ([\d.-]+)\)/g)].map(m=>[Number(m[1]),Number(m[2])]);
 assert.ok(spots.length>=8);
 for(let i=0;i<spots.length;i++)for(let j=i+1;j<spots.length;j++)assert.ok(Math.hypot(spots[i][0]-spots[j][0],spots[i][1]-spots[j][1])>=19.9,`points ${i} and ${j} overlap`);
});

test('Done can save a drawing that gained or lost a piece',async()=>{
 const confirmed={...layoutReview(layout),confirmed:true};
 const replacement={...confirmed.layout,parts:[...confirmed.layout.parts,{label:'Photo shelf',width:24,height:12,depth:8,unit:'in',quantity:1}]};
 const messages=[{role:'assistant',stage:'clarify',measurementLayout:confirmed,questions:[{label:'How many drawers inside each box?',placeholder:'',options:[]}]}];
 const result=await answer({...args,photos:[],text:'I’ve updated the design in the workshop. Use these design sizes.',layoutConfirmation:confirmed.id,layoutReplacement:replacement,chat:{messages}},{structured:async()=>plan});
 assert.equal(result.measurementLayout.confirmed,true);
 assert.equal(result.measurementLayout.layout.parts.at(-1).label,'Photo shelf');
});

test('pressing Done again while questions are open edits the drawing and keeps those questions, with no new round',async()=>{
 const confirmed={...layoutReview(layout),confirmed:true};
 const asked={label:'How many drawers inside each box?',placeholder:'',options:[]};
 const messages=[{role:'assistant',stage:'clarify',measurementLayout:confirmed,questions:[asked]},{role:'user',text:'I’ve updated the design in the workshop. Use these design sizes.'}];
 const result=await answer({...args,photos:[],text:'I’ve updated the design in the workshop. Use these design sizes.',layoutConfirmation:confirmed.id,layoutEdits:{overall:{width:126,height:90,depth:24},parts:[{width:42,height:90,depth:24,quantity:3}]},chat:{messages}},{structured:async()=>({...plan,questions:[{label:'Does the cabinet need soft-close slides?',placeholder:'',options:[]},{label:'Which plywood should I price?',placeholder:'',options:[]}]})});
 assert.equal(result.stage,'clarify');assert.equal(result.measurementLayout.layout.parts[0].width,42);
 assert.deepEqual(result.questions.map(q=>q.label),[asked.label]);
});

test('a typed answer to open questions is an intake answer, and continuing the drawing afterwards does not start new rounds',async()=>{
 const confirmed={...layoutReview(layout),confirmed:true};
 const asked=[{label:'What finish do you want on the cabinet?',placeholder:'',options:[]},{label:'Who builds the cabinet?',placeholder:'',options:[]}];
 const more=[{label:'Should I price a single hinged door or double doors?',placeholder:'',options:[]}];
 const messages=[{role:'assistant',stage:'layout',measurementLayout:{...confirmed,confirmed:false}},{role:'assistant',stage:'clarify',measurementLayout:confirmed,questions:asked}];
 // The model wanders into an explanation, but the typed reply answers the open questions.
 const typed=await answer({...args,photos:[],text:'we will paint it and the cabinet is built by us',chat:{messages}},{structured:async()=>({...plan,responseType:'explanation',questions:more})});
 assert.equal(typed.stage,'clarify');assert.deepEqual(typed.questions.map(q=>q.label),more.map(q=>q.label));
 // A real question to the assistant stays a side conversation.
 const side=await answer({...args,photos:[],text:'What is a stringer?',chat:{messages}},{structured:async()=>({...plan,responseType:'explanation',questions:[],text:'A stringer is the board that carries the treads.',answer:'A stringer is the board that carries the treads.',sources:[]})});
 assert.notEqual(side.stage,'clarify');
 // After an answered round, "Continue with this drawing" goes on to review instead of asking again.
 const afterAnswer=[...messages,{role:'user',text:'we will paint it and the cabinet is built by us'},{role:'assistant',stage:'explanation',measurementLayout:confirmed,questions:[],text:'Thanks.'}];
 const resumed=await answer({...args,photos:[],text:'Continue reviewing this drawing and ask about any remaining project details.',chat:{messages:afterAnswer}},{structured:async()=>({...plan,questions:more})});
 assert.equal(resumed.stage,'ready');assert.deepEqual(resumed.questions,[]);
});

test('making or remaking a quote from a reviewed drawing uses the current counted hours, but never overrides hours the person typed',async()=>{
 const {emptySettings}=await import('../src/quote.mjs');const {scopeInventory}=await import('../src/measured-layout.mjs');
 const confirmed={...layoutReview(coerceLayout(stair())),confirmed:true},bench=scopeInventory(confirmed.layout).hours;
 const ready={id:'m1',role:'assistant',stage:'ready',summary:'Storage',measurementLayout:confirmed,approvalHours:{low:83,high:128,basis:'older count'}};
 const draft=()=>({title:'Under-stair storage',location:'Burnaby',assumptions:[],labor:[{task:'Build and install',hoursLow:90,hoursHigh:140,basis:'model guess',sourceId:null,excerpt:null}],materials:[]});
 const deps=()=>{let calls=0;return {structured:async()=>++calls===1?{responseType:'quote',questions:[],summary:'Storage',queries:[],urls:[],materials:[]}:{reply:'Draft',questions:[],quote:draft()},research:async()=>({sources:[],errors:[]}),decide:async()=>({answers:{needsReview:true}})};};
 // 1. Skipping review with the pre-filled (older) suggestion: today's count is used.
 const snapshot={messageId:'m1',scope:'Storage',review:confirmed,hoursLow:83,hoursHigh:128,crewSize:2,skipped:true};
 const first=await answer({text:'Generate the quote without WhatsApp review, using 83–128 total worker-hours.',generateQuote:true,approvedSnapshot:snapshot,chat:{messages:[ready]},selected:[],settings:emptySettings},deps());
 assert.equal(first.quote.totals.hoursLow,bench.low);assert.equal(first.quote.totals.hoursHigh,bench.high);
 // 2. Hours the person changed before skipping are kept.
 const chosen=await answer({text:'Generate',generateQuote:true,approvedSnapshot:{...snapshot,hoursLow:40,hoursHigh:50},chat:{messages:[ready]},selected:[],settings:emptySettings},deps());
 assert.equal(chosen.quote.totals.hoursLow,40);assert.equal(chosen.quote.totals.hoursHigh,50);
 // 3. Regenerating the quote with its hours untouched also follows the count; hours typed on the quote are kept.
 const base={id:'q1',role:'assistant',stage:'quoted',quote:{...first.quote,labor:first.quote.labor.map((r,i)=>({...r,id:r.id??'l'+i,hoursLow:83,hoursHigh:128}))},measurementLayout:confirmed};
 const revise=labor=>({messageId:'q1',details:'Confirmed',materials:[],settings:first.quote.settings,labor});
 const rowId=base.quote.labor[0].id;
 const same=await answer({text:'Confirmed quote corrections.',revision:revise([{rowId,hoursLow:83,hoursHigh:128}]),chat:{messages:[ready,base]},selected:[],settings:emptySettings},deps());
 assert.equal(same.quote.totals.hoursLow,bench.low);assert.equal(same.quote.totals.hoursHigh,bench.high);
 const typed=await answer({text:'Confirmed quote corrections.',revision:revise([{rowId,hoursLow:30,hoursHigh:36}]),chat:{messages:[ready,base]},selected:[],settings:emptySettings},deps());
 assert.equal(typed.quote.totals.hoursLow,30);assert.equal(typed.quote.totals.hoursHigh,36);
});

test('the 3D preview draws a staircase from its real pieces, not as a plain box', async () => {
  const { layoutViews } = await import('../public/measured-layout.js');
  const { layoutReview } = await import('../src/measured-layout.mjs');
  const layout = layoutReview({ source: 't', title: 'Stair', arrangement: 'composed', overall: { width: null, height: 3240, depth: null, unit: 'mm' }, issues: [], parts: [{ label: 'Staircase', kind: 'stair', quantity: 1, width: null, height: 3240, depth: null, unit: 'mm', slope: 'none', inQuote: true, place: [{ rel: 'on_floor', ref: 'floor' }], construct: { template: 'stair', unit: 'mm', risers: 18, riser: 180, rise: 3240, run: 280, width: 1000, shape: 'l_left', lowerRisers: 10, landing: 1100, stringer: 'steel', rail: 'glass', railHeight: 1100, topGuard: 1000, treadMaterial: 'wood', openRisers: true, wallSide: 'none' } }] }).layout;
  const polygons = (svg) => (svg.match(/<polygon/g) ?? []).length;
  const views = layoutViews(layout);
  assert.ok(polygons(views.preview.svg) > 60, 'many drawn pieces');
  assert.match(views.preview.svg, /fill-opacity="0\.55"/, 'the glass shows through');
  assert.ok(polygons(views.front.svg) > 20);
});
