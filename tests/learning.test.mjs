import test from 'node:test';
import assert from 'node:assert/strict';
import {hoursCorrection,taskCorrection,materialCorrection,correctionsFromEdit,learnRules,withLearnedPrices,learnedCalibration,applyPins,materialKey,quoteFamily,learningOverview,correctionsFromConfirmation,RATIO_LIMITS} from '../src/learning.mjs';
import {applyCalibration} from '../src/history.mjs';
import {createStore} from '../src/store.mjs';
import {layoutReview,coerceLayout} from '../src/measured-layout.mjs';
import {answer,countedScope} from '../src/agent.mjs';
import {emptySettings} from '../src/quote.mjs';
import {readFileSync} from 'node:fs';

const stair=()=>JSON.parse(readFileSync(new URL('./fixtures/under-stair-layout.json',import.meta.url),'utf8'));
const T0=Date.now()-86400000;
const now=(n=0)=>new Date(T0+n*60000).toISOString();
const hours=(chatId,family,ratio,n=0,extra={})=>({id:`${chatId}|hours|${family}`,chatId,chatTitle:chatId,kind:'hours',key:family,family,ratio,before:{low:50,high:60},after:{low:50*ratio,high:60*ratio},scope:'always',paused:false,updatedAt:now(n),...extra});
const price=(chatId,item,unit,unitPrice,n=0,extra={})=>({id:`${chatId}|material|${materialKey(item,unit)}`,chatId,kind:'material',key:materialKey(item,unit),item,unit,unitPrice,scope:'always',paused:false,updatedAt:now(n),...extra});

test('a change under 3% is not a correction, and changing it back removes the old one',()=>{
 assert.equal(hoursCorrection({chatId:'a',family:'pull-out storage',before:{low:50,high:60},after:{low:75,high:90}}).ratio,1.5);
 assert.deepEqual(hoursCorrection({chatId:'a',family:'pull-out storage',before:{low:50,high:60},after:{low:50.5,high:60.5}}),{remove:'a|hours|pull-out storage'});
 assert.equal(hoursCorrection({chatId:'a',family:'x',before:{low:0,high:0},after:{low:5,high:9}}),null);
 assert.equal(materialCorrection({chatId:'a',item:'Plywood',unit:'sheet',unitPrice:100,before:100.2}),null,'same price is nothing new');
 assert.equal(materialCorrection({chatId:'a',item:'Plywood',unit:'sheet',unitPrice:0}),null);
});

test('on the same job the owner\'s number is exact; on other jobs trust grows with evidence',()=>{
 const one=[hours('a','pull-out storage',1.4)];
 assert.deepEqual(learnRules(one,{chatId:'a'}).hours['pull-out storage'],{factor:1.4,exact:true,jobs:1});
 // One other job counts half: 1 + 0.4 * 0.5
 assert.equal(learnRules(one,{chatId:'b'}).hours['pull-out storage'].factor,1.2);
 // Two jobs: three quarters of the median (1.3 here), three jobs: seven eighths.
 const two=[hours('a','pull-out storage',1.4,1),hours('c','pull-out storage',1.2,2)];
 assert.equal(learnRules(two,{chatId:'b'}).hours['pull-out storage'].factor,1.22);
 const three=[...two,hours('d','pull-out storage',1.3,3)];
 assert.equal(learnRules(three,{chatId:'b'}).hours['pull-out storage'].factor,1.26);
 assert.equal(learnRules(three,{chatId:'b'}).hours['pull-out storage'].jobs,3);
});

test('one odd job cannot swing the rule: the middle value wins and extremes are capped',()=>{
 const rows=[hours('a','pull-out storage',1.3,1),hours('b','pull-out storage',1.25,2),hours('c','pull-out storage',1.35,3),hours('d','pull-out storage',4,4)];
 const f=learnRules(rows,{chatId:'z'}).hours['pull-out storage'].factor;
 assert.ok(f>1.2&&f<1.35,`median-based, got ${f}`);
 assert.equal(learnRules([hours('a','pull-out storage',9)],{chatId:'a'}).hours['pull-out storage'].factor,RATIO_LIMITS[1]);
 assert.equal(learnRules([hours('a','pull-out storage',0.1)],{chatId:'a'}).hours['pull-out storage'].factor,RATIO_LIMITS[0]);
});

test('each job keeps only its latest word, and other kinds of job are never touched',()=>{
 const rows=[hours('a','pull-out storage',1.2,1),hours('a','pull-out storage',1.6,5,{id:'a|hours|pull-out storage'}),hours('s','stairs',0.7,2)];
 // two rows for the same job: the most recent counts once
 const rules=learnRules(rows,{chatId:'b'});
 assert.equal(rules.hours['pull-out storage'].jobs,1);
 assert.equal(rules.hours.stairs.factor,r(1-(0.3*0.5)),'stairs rule is its own');
 assert.equal(rules.hours['wall unit'],undefined);
});
const r=n=>Math.round(n*100)/100;

test('a rule made for this job only, a paused rule and switching learning off never leak into other jobs',()=>{
 const rows=[hours('a','pull-out storage',1.5,1,{scope:'job'}),hours('p','pull-out storage',2,2,{paused:true})];
 assert.equal(learnRules(rows,{chatId:'b'}).hours['pull-out storage'],undefined);
 assert.equal(learnRules(rows,{chatId:'a'}).hours['pull-out storage'].factor,1.5,'but this job still keeps its own number');
 assert.deepEqual(learnRules([hours('a','pull-out storage',1.5)],{chatId:'a',enabled:false}).hours,{});
});

test('material prices match by name and pack in any word order, the latest wins, this job beats others',()=>{
 const rows=[price('a','Birch plywood 3/4 in','sheets',98,1),price('b','3/4 in birch plywood','sheet',104,3)];
 assert.equal(materialKey('Birch plywood 3/4 in','sheets'),materialKey('3/4 in birch plywood','sheet'));
 assert.equal(learnRules(rows,{chatId:'c'}).materials[materialKey('birch plywood 3/4 in','sheet')].unitPrice,104);
 assert.equal(learnRules(rows,{chatId:'a'}).materials[materialKey('birch plywood 3/4 in','sheet')].unitPrice,98);
 const mat=[{item:'Birch plywood 3/4 in',unit:'sheet'},{item:'Birch plywood 1/2 in',unit:'sheet'},{item:'Birch plywood 3/4 in',unit:'case of 10'}];
 const used=withLearnedPrices([],mat,learnRules(rows,{chatId:'c'}));
 assert.deepEqual(used.map(u=>[u.item,u.unitPrice]),[['Birch plywood 3/4 in',104]],'a different thickness or pack is a different product');
 assert.equal(learnRules([price('a','Glue','tube',9,0,{scope:'job'})],{chatId:'b'}).materials[materialKey('Glue','tube')],undefined);
 assert.equal(learnRules([price('a','Glue','tube',9,-60*24*400)],{chatId:'b'}).materials[materialKey('Glue','tube')].old,true,'old prices are flagged');
});

test('a price just typed wins; learned prices fill rows with no price',()=>{
 const rules=learnRules([price('a','Plywood','sheet',100)],{chatId:'b'});
 const rows=[{item:'Plywood',unit:'sheet'}];
 assert.equal(withLearnedPrices([{item:'Plywood',unit:'sheet',quantity:2,unitPrice:120}],rows,rules)[0].unitPrice,120);
 assert.equal(withLearnedPrices([{item:'Plywood',unit:'sheet',quantity:2,unitPrice:null}],rows,rules).find(e=>e.item==='Plywood').unitPrice,100);
 assert.deepEqual(withLearnedPrices([],[{item:'Screws',unit:'box'}],rules),[]);
});

test('learned row factors reach the writer hours exactly once and say why',()=>{
 const rules=learnRules([{id:'a|task|install',chatId:'a',kind:'task',key:'install',task:'Install',ratio:1.5,after:{low:15,high:30},scope:'always',paused:false,updatedAt:now()},hours('x','general',1.2)],{chatId:'b'});
 const draft={assumptions:[],labor:[{task:'Install',hoursLow:10,hoursHigh:20,basis:'Estimate.'},{task:'Sand',hoursLow:10,hoursHigh:20,basis:'Estimate.'}]};
 const cal=learnedCalibration({jobs:0,taskFactors:{}},rules,'general');
 const out=applyCalibration(draft,cal);
 // One job so far counts half: Install +25% (its own rule), Sand +10% (the general rule for this kind of job).
 assert.deepEqual([out.labor[0].hoursLow,out.labor[0].hoursHigh],[12.5,25]);
 assert.deepEqual([out.labor[1].hoursLow,out.labor[1].hoursHigh],[11,22]);
 assert.match(out.labor[0].basis,/\+25% from 1 completed matching tasks/);
 assert.equal(applyCalibration(out,cal).labor[0].hoursHigh,out.labor[0].hoursHigh,'never applied twice');
 // On the job where the owner set Install, those exact hours are kept.
 const mine=learnRules([{id:'a|task|install',chatId:'a',kind:'task',key:'install',task:'Install',ratio:1.5,after:{low:15,high:30},scope:'always',paused:false,updatedAt:now()}],{chatId:'a'});
 assert.deepEqual(applyPins(draft,mine).labor.map(x=>[x.hoursLow,x.hoursHigh]),[[15,30],[10,20]]);
});

test('edits on a quote become corrections: typed rows, a typed total, prices, and the "this job only" switch',()=>{
 const chat={id:'c1',title:'Accent wall'};
 const previous={labor:[{id:'labor-0',task:'Install slats',hoursLow:10,hoursHigh:20,calibrationBase:{low:8,high:16}}],materials:[{id:'material-0',item:'Cedar slats',unit:'board',unitPrice:null}]};
 const quote={title:'Slat accent wall',totals:{hoursLow:15,hoursHigh:25}};
 const revision={labor:[{rowId:'labor-0',hoursLow:15,hoursHigh:25}],materials:[{rowId:'material-0',item:'Cedar slats',unit:'board',unitPrice:12.5}]};
 const found=correctionsFromEdit({chat,quote,previous,revision,now:now()});
 const task=found.find(c=>c.kind==='task');
 assert.equal(task.ratio,r(20/12),'measured against the writer\'s own number, not an adjusted one');
 assert.equal(found.find(c=>c.kind==='material').unitPrice,12.5);
 assert.ok(found.every(c=>c.scope==='always'));
 assert.ok(correctionsFromEdit({chat,quote,previous,revision:{...revision,learn:false},now:now()}).every(c=>c.scope==='job'));
 // A typed whole-job total is learned for the kind of job.
 const total=correctionsFromEdit({chat,quote,previous,revision:{labor:[],materials:[],totalWorkerHours:{low:15,high:25}},hoursBase:{low:10,high:14},now:now()});
 assert.deepEqual([total[0].kind,total[0].family],['hours','panelling']);
 // Nothing changed, nothing learned.
 assert.deepEqual(correctionsFromEdit({chat,quote,previous,revision:{labor:[],materials:[]},now:now()}),[]);
});

test('families keep stairs, walls and pull-out storage apart',()=>{
 assert.equal(quoteFamily('Oak staircase rebuild'),'stairs');
 assert.equal(quoteFamily('Under-stair pull-out storage'),'pull-out storage');
 assert.equal(quoteFamily('Slat accent wall'),'panelling');
 assert.equal(quoteFamily('Garage workbench'),'general');
});

test('the overview explains every rule and saved change in plain words',()=>{
 const rows=[hours('a','pull-out storage',1.4,1,{chatTitle:'Under-stair unit'}),price('a','Birch plywood','sheet',98,2,{chatTitle:'Under-stair unit'})];
 const o=learningOverview(rows,true);
 assert.match(o.summary[0].text,/Pull-out storage: hours \+20%/);
 assert.equal(o.summary[0].confidence,'just starting');
 assert.match(o.summary.at(-1).text,/Birch plywood: \$98\.00 per sheet/);
 assert.match(o.items[0].text,/hours \+40%/);assert.equal(o.items[0].where,'all similar jobs');
});

test('the store keeps one correction per job and thing, can pause, forget and switch off',async()=>{
 const store=await createStore(':memory:');
 await store.saveCorrections([hours('a','pull-out storage',1.4),price('a','Plywood','sheet',98)]);
 await store.saveCorrections([hours('a','pull-out storage',1.6,5)]);
 let rows=await store.corrections();
 assert.equal(rows.length,2);assert.equal(rows.find(c=>c.kind==='hours').ratio,1.6,'the latest edit replaces the earlier one');
 assert.equal(await store.setCorrectionPaused(rows[0].id,true),true);
 assert.equal((await store.corrections()).filter(c=>c.paused).length,1);
 await store.saveCorrections([{remove:'a|hours|pull-out storage'}]);
 assert.equal((await store.corrections()).length,1);
 assert.equal(await store.deleteCorrection('a|material|'+materialKey('Plywood','sheet')),true);
 assert.equal((await store.corrections()).length,0);
 assert.equal(await store.learningEnabled(),true);
 await store.saveLearningEnabled(false);assert.equal(await store.learningEnabled(),false);
 store.close();
});

// ---- Whole path: the owner changes things, and the next quote (same job or another) follows ----
const setup=()=>{
 const confirmed={...layoutReview(coerceLayout(stair())),confirmed:true};
 const ready=(id='m1',hours={low:60,high:80})=>({id,role:'assistant',stage:'ready',summary:'Storage',measurementLayout:confirmed,approvalHours:{...hours,basis:'count'}});
 const draft=()=>({title:'Under-stair pull-out storage',location:'Burnaby',assumptions:[],labor:[{task:'Build and install',hoursLow:90,hoursHigh:140,basis:'model guess',sourceId:null,excerpt:null}],
  materials:[{item:'Birch plywood 3/4 in',unit:'sheet',quantity:10,unitPrice:null,currency:'CAD',sourceId:null,excerpt:null,allowance:{low:80,high:120,basis:'general estimate for a sheet of plywood'}}]});
 const deps=()=>{let calls=0;return {structured:async()=>++calls===1?{responseType:'quote',questions:[],summary:'Storage',queries:[],urls:[],materials:[]}:{reply:'Draft',questions:[],quote:draft()},research:async()=>({sources:[],errors:[]}),decide:async()=>({answers:{needsReview:true}})};};
 return {confirmed,ready,deps};
};

test('typed hours and a typed price are learned, kept exactly on the same job, and used (at half strength) on the next job',async()=>{
 const {confirmed,ready,deps}=setup();
 const store=await createStore(':memory:');
 const formula=countedScope(confirmed.layout,null);
 const chatA={id:'job-a',title:'Under-stair unit A',messages:[ready()]};
 const snapshot={messageId:'m1',scope:'Storage',review:confirmed,hoursLow:Math.round(formula.base.low*1.5),hoursHigh:Math.round(formula.base.high*1.5),crewSize:2};
 // The owner raises the hours on the hours step by about 50% and generates.
 const first=await answer({text:'Generate the quote.',generateQuote:true,approvedSnapshot:snapshot,chat:chatA,selected:[],settings:emptySettings,store},deps());
 assert.equal(first.quote.totals.hoursLow,snapshot.hoursLow);
 const saved=(await store.corrections()).find(c=>c.kind==='hours');
 assert.ok(saved&&Math.abs(saved.ratio-1.5)<0.02,`learned about +50%, got ${saved?.ratio}`);
 assert.equal(saved.family,'pull-out storage');
 // Then types a plywood price on the quote.
 const rowId=first.quote.materials[0].id;
 const quoted={id:'q1',role:'assistant',stage:'quoted',quote:first.quote,measurementLayout:confirmed};
 const revision={messageId:'q1',details:'Confirmed',materials:[{rowId,item:'Birch plywood 3/4 in',unit:'sheet',quantity:10,unitPrice:98}],labor:[],settings:first.quote.settings};
 const second=await answer({text:'Confirmed quote corrections.',revision,chat:{...chatA,messages:[ready(),quoted]},selected:[],settings:emptySettings,store},deps());
 assert.equal(second.quote.materials[0].priceOrigin,'user');
 assert.equal((await store.corrections()).filter(c=>c.kind==='material').length,1);

 // Regenerating THE SAME job (owner hours were typed, so the suggestion is already their number) gives their hours again.
 const rules=async chatId=>learnRules(await store.corrections(),{chatId});
 const sameJob=countedScope(confirmed.layout,await rules('job-a'));
 assert.ok(Math.abs(sameJob.hours.low-snapshot.hoursLow)<=1&&Math.abs(sameJob.hours.high-snapshot.hoursHigh)<=1,'same job: the owner\'s own hours come back');
 // A different job gets half of that correction, and the plywood price.
 assert.equal((await rules('job-b')).hours['pull-out storage'],undefined,'unconfirmed changes stay on this job');
 await store.saveCorrections(correctionsFromConfirmation({chat:chatA,quote:second.quote,corrections:await store.corrections()}));
 const otherRules=await rules('job-b');
 const otherJob=countedScope(confirmed.layout,otherRules);
 assert.ok(otherJob.hours.low>formula.base.low&&otherJob.hours.low<snapshot.hoursLow,'other job: a careful half step');
 assert.equal(otherJob.base.low,formula.base.low,'the formula itself is unchanged');
 const chatB={id:'job-b',title:'Under-stair unit B',messages:[ready('m1',otherJob.hours)]};
 const third=await answer({text:'Generate the quote.',generateQuote:true,approvedSnapshot:{...snapshot,hoursLow:otherJob.hours.low,hoursHigh:otherJob.hours.high},chat:chatB,selected:[],settings:emptySettings,store},deps());
 const row=third.quote.materials[0];
 assert.equal(row.priceOrigin,'learned');assert.equal(row.unitPrice,98);
 assert.match(third.quote.learning.applied.map(a=>a.text).join(' '),/Pull-out storage: hours \+\d+%/);
 assert.match(third.quote.learning.applied.map(a=>a.text).join(' '),/Birch plywood 3\/4 in: your usual price \$98\.00 per sheet/);
 assert.deepEqual(third.quote.learning.hoursBase,formula.base,'corrections are always measured against the formula');
 // Accepting the app's own suggestion on job B is not a new correction.
 assert.equal((await store.corrections()).filter(c=>c.kind==='hours').length,1);
 // Pausing the rule returns job B to the plain formula.
 await store.setCorrectionPaused(saved.id,true);
 assert.equal(countedScope(confirmed.layout,await rules('job-b')).hours.low,formula.base.low);
 store.close();
});

test('with learning switched off nothing is saved and nothing is applied',async()=>{
 const {confirmed,ready,deps}=setup();
 const store=await createStore(':memory:');await store.saveLearningEnabled(false);
 const formula=countedScope(confirmed.layout,null);
 const snapshot={messageId:'m1',scope:'Storage',review:confirmed,hoursLow:Math.round(formula.base.low*1.5),hoursHigh:Math.round(formula.base.high*1.5),crewSize:2};
 await answer({text:'Generate the quote.',generateQuote:true,approvedSnapshot:snapshot,chat:{id:'x',title:'X',messages:[ready()]},selected:[],settings:emptySettings,store},deps());
 assert.equal((await store.corrections()).length,0);
 store.close();
});

test('the learning API lists what was learned, pauses, forgets, switches off, and refuses bad input',async()=>{
 const {createApp}=await import('../src/server.mjs');
 const store=await createStore(':memory:');
 await store.saveCorrections([hours('a','pull-out storage',1.4,1,{chatTitle:'Under-stair unit'}),price('a','Birch plywood','sheet',98,2,{chatTitle:'Under-stair unit'})]);
 const server=createApp({store,agent:async()=>({text:'',quote:null,sources:[],check:{status:'x'}})});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base=`http://127.0.0.1:${server.address().port}`;
 const call=(path,method='GET',body)=>fetch(base+path,{method,headers:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 try{
  let o=await (await call('/api/learning')).json();
  assert.equal(o.enabled,true);assert.equal(o.items.length,2);
  assert.match(o.summary.map(s=>s.text).join('|'),/Pull-out storage: hours \+20%/);
  const hoursId=o.items.find(i=>i.kind==='hours').id;
  // pause (ids contain "|", so they travel URL-encoded)
  o=await (await call('/api/learning/'+encodeURIComponent(hoursId),'PATCH',{paused:true})).json();
  assert.equal(o.items.find(i=>i.id===hoursId).paused,true);
  assert.equal(o.summary.some(s=>s.kind==='hours'),false,'a paused change no longer counts');
  assert.equal((await call('/api/learning/nope','PATCH',{paused:true})).status,404);
  assert.equal((await call('/api/learning','PUT',{enabled:'yes'})).status,400);
  assert.equal((await call('/api/learning','PUT',{enabled:false})).status,200);
  assert.equal((await (await call('/api/learning')).json()).enabled,false);
  o=await (await call('/api/learning/'+encodeURIComponent(hoursId),'DELETE')).json();
  assert.equal(o.items.length,1);
  o=await (await call('/api/learning','DELETE')).json();
  assert.deepEqual(o.items,[]);
 }finally{server.close();store.close();}
});
