import test from 'node:test';
import assert from 'node:assert/strict';
import { priceSummary } from '../public/price-summary.js';
import { createStore } from '../src/store.mjs';
import { createApp } from '../src/server.mjs';
import { customerPrice } from '../src/print.mjs';
const quote={title:'Wood wall',assumptions:[],labor:[{task:'Fit boards',hoursLow:10,hoursHigh:20,basis:'AI estimate'}],materials:[{item:'Boards',quantity:10,unit:'each',unitPrice:10}],settings:{hourlyRate:80,overheadPerHour:10,wastePercent:10,marginPercent:20},budget:{low:1262.5,high:2525,materialsLow:100,materialsHigh:200,hourlyRateLow:80,hourlyRateHigh:80},totals:{priceLow:null,priceHigh:null,materialsComplete:false},deliveredCost:{deliveryLow:0,deliveryHigh:0}};
test('one working estimate comes from expected task hours and costs; uncertainty remains available',()=>{
 const p=priceSummary(quote);assert.equal(p.hours,15);assert.equal(p.materials,150);assert.equal(p.amount,1900);assert.equal(p.low,1262.5);
 assert.match(p.basis,/does not narrow/);
 assert.equal(priceSummary({...quote,budget:{},settings:{...quote.settings,hourlyRate:null}}).amount,null);
 assert.equal(priceSummary(quote,{amount:2345.67}).amount,2345.67);
});
test('fixed price saves only for the latest real scope and never transfers to a new draft',async()=>{
 const store=await createStore(':memory:');const chat=(await store.createChat());const message=(await store.append(chat.id,{role:'assistant',quote}));
 const server=createApp({store,agent:async()=>({text:'ok'})});await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base=`http://127.0.0.1:${server.address().port}/api/chats/${chat.id}`;
 const save=data=>fetch(base+'/fixed-price',{method:'PUT',body:JSON.stringify(data)});
 const input={messageId:message.id,amount:2400,includes:'Installation and listed boards',excludes:'Tax and changes to scope',reviewed:true};
 try{
  assert.equal((await save({...input,reviewed:false})).status,400);
  assert.equal((await save(input)).status,200);
  const saved=await (await fetch(base)).json();const q=saved.messages[0].quote;
  assert.equal(q.fixedPrice.amount,2400);assert.equal(customerPrice(q).label,'Fixed price');
  const newer=(await store.append(chat.id,{role:'assistant',quote:{...quote,title:'Revised wood wall'}}));
  assert.equal((await save(input)).status,409);
  const revised=await (await fetch(base)).json();assert.equal(revised.messages.find(m=>m.id===newer.id).quote.fixedPrice,null);
  const stair=(await store.append(chat.id,{role:'assistant',quote:{...quote,title:'Whole new staircase'}}));
  assert.equal((await save({...input,messageId:stair.id})).status,400);
 }finally{await new Promise(r=>server.close(r));store.close();}
});
