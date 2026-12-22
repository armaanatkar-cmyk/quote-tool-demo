import test from 'node:test';
import assert from 'node:assert/strict';
import {costQuestion,calculatePlanningEstimate,estimateReply,answerCostQuestion} from '../src/chat-estimate.mjs';

const settings={hourlyRate:null,overheadPerHour:null,wastePercent:null,marginPercent:null};
const quote=(over={})=>({title:'Slat accent wall',location:'Vancouver',assumptions:[],labor:[],settings,budget:null,
 totals:{hoursLow:20,hoursHigh:30,priceLow:null,priceHigh:null},
 materials:[
  {id:'material-0',item:'Pine 1x2 board',unit:'board',quantity:null,unitPrice:null,allowance:{low:8,high:14},stale:false,matchStatus:'unconfirmed'},
  {id:'material-1',item:'Adhesive',unit:'tube',quantity:4,unitPrice:null,allowance:null,stale:false,matchStatus:'matched'},
  {id:'material-2',item:'Substitute panel',unit:'sheet',quantity:2,unitPrice:99,allowance:null,stale:false,matchStatus:'alternative'},
 ],...over});
const plan={canEstimate:true,scope:'Slat wall',question:null,hours:null,
 materials:[{rowId:'material-0',quantity:{low:40,high:50},unitPrice:{low:1,high:1},basis:'About 45 slats'},
  {rowId:'material-1',quantity:{low:9,high:9},unitPrice:{low:10,high:20},basis:'Typical tube price'},
  {rowId:'material-2',quantity:{low:0,high:0},unitPrice:{low:0,high:0},basis:'Not used here'}],
 business:{hourlyRate:{low:60,high:100},overheadPerHour:{low:10,high:20},wastePercent:{low:10,high:10},marginPercent:{low:20,high:20}},
 assumptions:['Wall is about 12 ft by 8 ft.']};

test('recognises whole-project and component cost questions in casual wording',()=>{
 assert.equal(costQuestion('give me a estimated price on the whole project'),'total');
 assert.equal(costQuestion('give a estimated cost'),'total');
 assert.equal(costQuestion('how much is labour'),'labor');
 assert.equal(costQuestion('what would materials cost'),'materials');
 assert.equal(costQuestion('make the wall 10 ft wide instead'),null);
 assert.equal(costQuestion('why is the glue this supplier?'),null);
 for(const other of ['how much would it cost to build a deck','what would a new staircase cost','what does a bookshelf cost'])assert.equal(costQuestion(other),null,other);
 assert.equal(costQuestion('give me a rough total'),'total');
 assert.equal(costQuestion('what is the total'),'total');
});

test('planning estimate keeps known values, fills gaps and computes a likely total in code',()=>{
 const e=calculatePlanningEstimate({id:'q1',quote:quote()},plan);
 const [board,glue]=e.materialRows;
 assert.equal(e.materialRows.length,2,'alternatives never add to the total');
 assert.deepEqual(board.unitPrice,{low:8,high:14},'existing allowance wins over model price');
 assert.deepEqual(board.quantity,{low:40,high:50});
 assert.deepEqual(glue.quantity,{low:4,high:4},'known quantity wins over model quantity');
 assert.deepEqual(e.hours,{low:20,high:30},'draft hours are not replaced');
 assert.equal(e.materials.low,360);assert.equal(e.materials.high,780);
 assert.equal(e.labor.low,1200);assert.equal(e.labor.high,3000);
 assert.ok(e.total.low<e.total.likely && e.total.likely<e.total.high);
 // likely = midpoints: materials 45*11+4*15=555; hours 25; labor 25*80=2000; overhead 375; waste 55.5; base 2985.5; /0.8
 assert.equal(e.total.likely,3731.88);
});

test('saved company settings override assumed business rates',()=>{
 const e=calculatePlanningEstimate({id:'q1',quote:quote({settings:{...settings,hourlyRate:75}})},plan);
 assert.deepEqual(e.rates.hourlyRate,{low:75,high:75});
 assert.deepEqual(e.estimatedSettings,['overheadPerHour','wastePercent','marginPercent']);
});

test('missing draft hours require a model hours range',()=>{
 const q=quote({totals:{hoursLow:null,hoursHigh:null,priceLow:null,priceHigh:null}});
 assert.throws(()=>calculatePlanningEstimate({id:'q',quote:q},plan));
 const e=calculatePlanningEstimate({id:'q',quote:q},{...plan,hours:{low:10,high:12}});
 assert.deepEqual(e.hours,{low:10,high:12});
});

test('reply leads with one likely number and a range, without jargon',()=>{
 const e=calculatePlanningEstimate({id:'q1',quote:quote()},plan);
 const text=estimateReply(e);
 assert.match(text,/^Most likely about \$3,750 CAD for the whole project \(range \$\d/);
 assert.match(text,/before tax and delivery/);
 assert.doesNotMatch(text,/rowId|schema|material-0/);
});

test('long model text is trimmed instead of failing the answer',async()=>{
 const long='x '.repeat(400);
 const r=await answerCostQuestion({text:'total project cost?',message:{id:'q1',quote:quote()},chat:{messages:[]},onProgress(){},
  generate:async(schema)=>schema.parse({...plan,scope:long,assumptions:[long,long,long,long,long,long,long,long,long,long]})});
 assert.ok(r.projectEstimate.scope.length<=180);
 assert.ok(r.projectEstimate.assumptions.length<=8);
 assert.match(r.text,/Most likely/);
});

test('follow-up component questions reuse the cached estimate without another model call',async()=>{
 const e=calculatePlanningEstimate({id:'q1',quote:quote()},plan);
 const r=await answerCostQuestion({text:'how much is labour',message:{id:'q1',quote:quote()},chat:{messages:[{projectEstimate:e}]},onProgress(){},generate:()=>{throw Error('should not call model')}});
 assert.match(r.text,/labour/);
});

test('crew planning uses the selected contribution without guessing monthly hours',()=>{
 const crew={hourlyRate:40,overheadPerHour:0,crewRates:{lead:50,helper:30},monthlyOverhead:8000,overheadPercent:10,wastePercent:10,marginPercent:20};
 const message={id:'crew',quote:quote({settings:crew})};
 const estimate=calculatePlanningEstimate(message,plan);
 assert.equal(estimate.labor.likely,1000);
 assert.equal(estimate.overhead.likely,161.05);
 assert.equal(estimate.total.likely,2214.44);
 const missing=calculatePlanningEstimate({...message,quote:{...message.quote,settings:{...crew,overheadPercent:null}}},plan);
 assert.ok(missing.exclusions.includes('company overhead'));
 assert.match(estimateReply(missing),/Overhead contribution still needs choosing/);
});
