import{test}from'node:test';import assert from'node:assert/strict';
import{projectMessage,demoDraft,requestsDemo}from'../src/demo.mjs';
import{calculateQuote,emptySettings}from'../src/quote.mjs';
import{answer}from'../src/agent.mjs';import{resolveRevision}from'../src/revision.mjs';
const raw={title:'10 ft Built-In Media Wall',location:'Vancouver',assumptions:['10 ft wide, 8 ft tall; plywood carcass and MDF fronts.'],labor:[{task:'Build and install cabinets',hoursLow:30,hoursHigh:50,basis:'Estimated',sourceId:null,excerpt:null}],materials:[{item:'Plywood sheet',quantity:null,unit:'sheet',unitPrice:null,currency:'unknown',sourceId:null,excerpt:null}]};
const base={id:'real',role:'assistant',stage:'quoted',quote:calculateQuote(raw,[]),sources:[]};
test('legacy preview conversation remains anchored to the full project after a paint lookup',()=>{
 const chat={messages:[base,{role:'user',text:'Find white paint 1 gal'},{role:'assistant',text:'Primer found'},{role:'user',text:'Fill random things so I can test the quote'},{role:'assistant',quote:{...base.quote,title:'Painting only'}}]};
 assert.equal(projectMessage(chat).id,'real');
 assert.equal(requestsDemo('do not use random values in this quote'),false);
});
test('demo fills missing quantities and overhead, calculates totals and cannot become a real revision',()=>{
 const result=demoDraft(base);
 assert.equal(result.quote.title,base.quote.title);assert.equal(result.quote.demo,true);assert.equal(result.demoOf,'real');
 assert.equal(result.quote.settings.overheadPerHour,15);assert.ok(result.quote.totals.priceLow>0);
 assert.equal(result.quote.materials[0].priceOrigin,'demo');assert.equal(result.quote.materials[0].sourceId,null);
 assert.equal(base.quote.settings.overheadPerHour,null);assert.equal(base.quote.materials[0].quantity,null);
 assert.throws(()=>resolveRevision({messages:[{...result,id:'demo'}]},{messageId:'demo',details:'Edit',materials:[{rowId:'material-0',quantity:1,unitPrice:25}],settings:result.quote.settings}),/Demo values/);
});
test('asking for sample values immediately returns a real demo draft without model or supplier calls',async()=>{
 const result=await answer({text:'Add random overhead and regenerate the whole quote for testing',chat:{messages:[base]},selected:[],settings:emptySettings},{structured:()=>{throw Error('Should not call model');},research:()=>{throw Error('Should not research demo prices');}});
 assert.equal(result.stage,'quoted');assert.equal(result.quote.title,raw.title);assert.equal(result.quote.demo,true);
});
test('project context stays in model history after many single-product follow-ups',async()=>{
 let calls=0;
 const chat={messages:[base,...Array.from({length:12},(_,i)=>({role:i%2?'assistant':'user',text:'A question about paint'}))]};
 await answer({text:'Why did you pick plywood?',chat,selected:[],settings:emptySettings},{structured:async(schema,options)=>{
  if(schema.shape?.action)throw Error('The quick router is offline');
  assert.match(JSON.stringify(options.messages),/10 ft Built-In Media Wall/);
  return ++calls===1?{responseType:'explanation',summary:'Price explanation',queries:[],urls:[],materials:[],questions:[]}:{reply:'These are estimates.',quote:null,questions:[]};
 }});
 assert.equal(calls,2);
});
