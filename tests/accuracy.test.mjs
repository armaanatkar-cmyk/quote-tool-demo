import test from 'node:test';
import assert from 'node:assert/strict';
import { accuracySchema, quantityFromPlan, assessAccuracy, procurementFingerprint } from '../src/accuracy.mjs';
import { calculateQuote } from '../src/quote.mjs';
import { calibration, applyCalibration, jobInputSchema, jobRecord } from '../src/history.mjs';
import { customerPrice } from '../src/print.mjs';
import { createStore } from '../src/store.mjs';
import { createApp } from '../src/server.mjs';
const settings={hourlyRate:75,overheadPerHour:15,wastePercent:10,marginPercent:20};
const draft={title:'Oak staircase',location:'Vancouver',assumptions:['Whole new staircase'],labor:[{task:'Fit treads',hoursLow:10,hoursHigh:12,basis:'AI estimated hours.',sourceId:null,excerpt:null}],materials:[{item:'Oak stair tread',quantity:15,unit:'each',unitPrice:null,currency:'CAD',sourceId:null,excerpt:null,allowance:{low:40,high:50,basis:'Unverified planning allowance only.'}}]};
const input=()=>accuracySchema.parse({stair:{scope:'new_structure',widthIn:42,totalRiseIn:108,risers:15,treads:14,treadDepthIn:11.5,layout:'straight',landings:0,railing:'included',demolition:'included',species:'red_oak',measured:true},procurement:{postalCode:'V5K 0A1',deliveryLow:100,deliveryHigh:150,taxPercent:5,taxConfirmed:true,deliveryConfirmed:true,availabilityConfirmed:true,reference:'Supplier quote #42',checkedAt:new Date().toISOString()}});

test('unknown defaults remain unknown and fractional counts and inverted delivery costs are rejected',()=>{
 const a=accuracySchema.parse({});assert.equal(a.stair.treads,null);assert.equal(a.procurement.taxPercent,null);
 assert.equal(accuracySchema.safeParse({stair:{treads:14.5}}).success,false);
 assert.equal(accuracySchema.safeParse({procurement:{deliveryLow:40,deliveryHigh:20}}).success,false);
});
test('coverage, fastener packs, and a two-dimensional cutting plan use purchase-unit rounding',()=>{
 assert.equal(quantityFromPlan({item:'Oil',method:'coverage',required:82,perPack:160,measured:true,reference:'Manufacturer coverage'}).quantity,1);
 assert.equal(quantityFromPlan({item:'Screws',method:'fasteners',required:120,perPack:100}).quantity,2);
 assert.equal(quantityFromPlan({item:'Board',method:'cut',required:15,stockLength:47,stockWidth:9.25,cutLength:42,cutWidth:3,kerf:.125}).quantity,5);
 assert.equal(quantityFromPlan({item:'Board',method:'cut',required:15,stockLength:40,stockWidth:9.25,cutLength:42,cutWidth:3}).quantity,null);
 assert.equal(quantityFromPlan({item:'Oil',method:'coverage',required:82,perPack:null}).quantity,null);
});
test('stair geometry separates treads and risers, detects omissions, and includes delivery and entered tax honestly',()=>{
 const q=calculateQuote({...draft,accuracyInput:input()},[],settings);
 assert.equal(q.materials[0].quantity,14);
 assert.equal(q.materials[0].quantityEstimated,false);
 assert.equal(q.accuracy.geometry.riserHeightIn,7.2);
 assert.equal(q.accuracy.geometry.finishAreaSqFt,(42*11.5*14+42*108)/144);
 for(const code of ['structure-material','structure-labor','railing-material','demolition-labor','labor','prices'])assert.ok(q.accuracy.issues.some(i=>i.code===code),code);
 assert.equal(q.budget.low,Math.round(((10*90+14*40*1.1+100)/.8)*100)/100);
 assert.equal(q.deliveredCost.taxLow,Math.round(q.budget.low*.05*100)/100);
 assert.equal(q.deliveredCost.totalLow,Math.round((q.budget.low+q.deliveredCost.taxLow)*100)/100);
 assert.equal(q.totals.priceLow,null);
 assert.match(customerPrice(q).error,/incomplete planning budget/);
});
test('outdated availability and delivery confirmations cannot become customer ready',()=>{
 const a=input();a.procurement.checkedAt='2020-01-01T00:00:00Z';
 const q=calculateQuote({...draft,accuracyInput:a},[],settings);
 assert.ok(q.accuracy.issues.some(i=>i.code==='delivery'));assert.ok(q.accuracy.issues.some(i=>i.code==='availability'));
 const excluded=input();excluded.stair.railing='excluded';
 assert.ok(assessAccuracy({...q,accuracyInput:excluded,labor:[{task:'Install handrail',basis:'Estimate'}]}).issues.some(i=>i.code==='railing-conflict'));
});
test('a complete measured scope with current evidence can reach human review',()=>{
 const a=input();a.stair.scope='tread_replacement';a.stair.railing='excluded';a.stair.demolition='excluded';
 const q={...draft,accuracyInput:a,labor:[{task:'Fit treads',calibrated:true,basis:'Company history'}],materials:[{item:'Oak stair tread',unit:'each',quantity:14,quantityEstimated:false,unitPrice:44.5,priceOrigin:'supplier',priceCheckedAt:new Date().toISOString()}]};
 a.procurement.verifiedFor=procurementFingerprint(q.materials);
 assert.equal(assessAccuracy(q).customerReady,true);
 assert.equal(assessAccuracy({...q,materials:q.materials.map(r=>({...r,quantity:15}))}).customerReady,false);
});
test('task history records crew, learns matching tasks, skips user hours, and avoids unrelated projects',()=>{
 const q={title:'Oak staircase',location:'Vancouver',assumptions:[],labor:[{task:'Fit treads',hoursLow:10,hoursHigh:10}],totals:{hoursLow:10,hoursHigh:10,knownMaterials:100,priceLow:null},budget:{}};
 const data=jobInputSchema.parse({messageId:'m',actualHours:null,actualMaterials:null,finalPrice:null,taskActuals:[{task:'Fit treads',hours:15,crewSize:2,days:1}]});
 const j=jobRecord('c',{id:'m',quote:q},data);
 assert.equal(j.actual.hours,15);assert.equal(j.actual.tasks[0].crewSize,2);
 const second={...j,messageId:'m2'};
 const c=calibration([j,second],'Oak staircase');assert.equal(c.taskFactors['fit treads'].factor,1.5);
 assert.equal(calibration([j,second],'Paint kitchen cabinets').hoursFactor,null);
 const next=applyCalibration({...q,labor:[{task:'Fit treads',hoursLow:10,hoursHigh:10,basis:'AI estimate'}]},c);
 assert.equal(next.labor[0].hoursLow,15);assert.equal(next.labor[0].calibrationBase.low,10);
 assert.equal(applyCalibration({...q,labor:[{task:'Fit treads',hoursLow:10,hoursHigh:10,basis:'Hours supplied by you'}]},c).labor[0].hoursLow,10);
 assert.equal(jobInputSchema.safeParse({...data,actualHours:5}).success,false);
});
test('estimating inputs persist and server supplies trusted inputs to generation',async()=>{
 const store=await createStore(':memory:');let received;
 const server=createApp({store,agent:async args=>{received=args.accuracyInput;return {text:'Saved',stage:'ready'};}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base=`http://127.0.0.1:${server.address().port}`;
 try{
  const chat=(await store.createChat());const path=`${base}/api/chats/${chat.id}`;
  const response=await fetch(path+'/accuracy',{method:'PUT',body:JSON.stringify(input())});assert.equal(response.status,200);
  assert.equal((await (await fetch(path+'/accuracy')).json()).stair.widthIn,42);
  await (await fetch(path+'/messages',{method:'POST',body:JSON.stringify({text:'Estimate stairs'})})).text();
  assert.equal(received.stair.treads,14);
  assert.equal((await fetch(path+'/accuracy',{method:'PUT',body:JSON.stringify({stair:{treads:2.5}})})).status,400);
 }finally{await new Promise(resolve=>server.close(resolve));store.close();}
});
test('finish takeoff uses manufacturer coverage and flags multi-coat labour for the one-coat product',()=>{
 const a=input();const oil={item:'Osmo 2K Wood Oil, 1 L, Clear Matte',quantity:null,unit:'can',unitPrice:null,currency:'CAD',sourceId:null,excerpt:null};
 const q=calculateQuote({...draft,accuracyInput:a,materials:[oil],labor:[{task:'Apply finish',hoursLow:5,hoursHigh:10,basis:'Building up clear coats',sourceId:null,excerpt:null}]},[],settings);
 assert.equal(q.materials[0].quantity,1);assert.equal(q.materials[0].quantityEstimated,true);
 assert.match(q.materials[0].quantityBasis,/430/);assert.match(q.materials[0].quantityBasis,/one matte coat/);
 assert.ok(q.accuracy.issues.some(i=>i.code==='finish-schedule'));
});
test('saving a completed job twice cannot manufacture two calibration examples',async()=>{
 const store=await createStore(':memory:');
 try {
  const j={chatId:'c',messageId:'m',title:'Stairs',estimate:{hoursLow:10,hoursHigh:10},actual:{hours:15}};
  (await store.saveJob(j));(await store.saveJob(j));assert.equal((await store.jobs()).length,1);
  assert.equal(calibration([j,j],'Stairs').hoursFactor,null);
 }finally{store.close();}
});
test('partial task records never masquerade as whole-job actual hours',()=>{
 const q={title:'Oak stairs',location:'Vancouver',assumptions:[],labor:[{task:'Fit treads',hoursLow:10,hoursHigh:10},{task:'Finish stairs',hoursLow:5,hoursHigh:5}],totals:{hoursLow:15,hoursHigh:15,knownMaterials:0,priceLow:null},budget:{}};
 const data={actualHours:null,actualMaterials:null,finalPrice:null,notes:'',taskActuals:[{task:'Fit treads',hours:12,crewSize:2,days:null}]};
 const a=jobRecord('c',{id:'1',quote:q},data), b=jobRecord('c',{id:'2',quote:q},data);
 assert.equal(a.actual.hours,null);
 const cal=calibration([a,b],'Oak stairs');assert.equal(cal.hoursFactor,null);assert.equal(cal.taskFactors['fit treads'].factor,1.2);
});

test('storage built under the stairs is cabinetry: no staircase questions or stair checks',async()=>{
 const {isStairwork}=await import('../public/job-kind.js');
 for(const title of ['LANGLEY Under-Stair Cabinet Sketch','Under-stair storage with pull-outs','Built-in drawers beneath the staircase'])assert.equal(isStairwork(title),false,title);
 for(const title of ['Staircase rebuild','Oak stair treads and risers','Replace 13 stair treads'])assert.equal(isStairwork(title),true,title);
 const quote={title:'Under-stair storage with pull-outs',materials:[],labor:[],assumptions:[],settings:{hourlyRate:53,overheadPerHour:23,wastePercent:10,marginPercent:10}};
 const codes=assessAccuracy(quote).issues.map(i=>i.code);
 for(const stairOnly of ['scope','measurements','layout','species','railing-scope','demolition-scope'])assert.ok(!codes.includes(stairOnly),stairOnly);
 assert.equal(assessAccuracy(quote).geometry,null);
});
test('an everyday job gets an estimate PDF; stair jobs keep the strict checks',()=>{
 const shelf={title:'Floating oak shelves',location:'Burnaby',assumptions:[],labor:[{task:'Build and install',hoursLow:8,hoursHigh:10,basis:'x',sourceId:null,excerpt:null}],materials:[{item:'Oak board',quantity:3,unit:'board',unitPrice:null,currency:'CAD',sourceId:null,excerpt:null,allowance:{low:60,high:80,basis:'Typical price per board'}}]};
 const business={hourlyRate:90,overheadPerHour:10,wastePercent:10,marginPercent:20};
 const q=calculateQuote({...shelf,accuracyInput:accuracySchema.parse({})},[],business);
 assert.equal(q.status,'draft — human review required');
 assert.equal(customerPrice(q).label,'Estimated price');
 const stairs=calculateQuote({...shelf,title:'Oak stair treads',accuracyInput:accuracySchema.parse({})},[],business);
 assert.match(customerPrice(stairs).error,/incomplete planning budget/);
});
test('a price read from page text is a planning figure, not a confirmed supplier price',()=>{
 const source={id:'s1',url:'https://shop.example/oak-board',fetchedAt:new Date().toISOString(),text:'Red oak board CAD $72.00 each'};
 const q=calculateQuote({title:'Shelf',location:'Burnaby',assumptions:[],labor:[],materials:[{item:'Oak board',quantity:2,unit:'board',unitPrice:72,currency:'CAD',sourceId:'s1',excerpt:'Red oak board CAD $72.00 each'}]},[source],{hourlyRate:null,overheadPerHour:null,wastePercent:null,marginPercent:null});
 const row=q.materials[0];
 assert.equal(row.unitPrice,null);
 assert.equal(row.lineTotal,null);
 assert.equal(row.estimatedLineLow,144);
 assert.equal(row.priceMethod,'page excerpt');
 assert.equal(q.totals.materialsComplete,false);
});
