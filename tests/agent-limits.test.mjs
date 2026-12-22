import test from 'node:test';
import assert from 'node:assert/strict';
import {selectSources,reviewState,delegatesChoices} from '../src/agent.mjs';
const page=(id,offers=[])=>({id,url:'https://example.com/'+id,title:id,text:'x'.repeat(20000),fetchedAt:new Date().toISOString(),offers});
test('a relevant supplier page is kept even when many later pages arrive',()=>{
 const nails=page('nails',[{id:'o1',name:'Default',productName:'18 gauge brad nails 1-1/2 in',price:7.59,currency:'CAD',availability:'InStock'}]);
 const noise=Array.from({length:60},(_,i)=>page('noise'+i,[{id:'n'+i,name:'Default',productName:'Bistro table',price:99,currency:'CAD'}]));
 const kept=selectSources([nails,...noise],['18 gauge brad nails 1-1/2 in']);
 assert.equal(kept.length,36);
 assert.equal(kept[0].id,'nails');
});
test('pages cited by the previous quote and text-only evidence pages outrank unrelated product pages',()=>{
 const kept=selectSources([page('cited',[{id:'c',name:'x',price:1,currency:'CAD'}]),page('time-article'),...Array.from({length:40},(_,i)=>page('p'+i,[{id:'p'+i,name:'x',price:1,currency:'CAD'}]))],[],{materials:[{sourceId:'cited'}],labor:[]});
 assert.deepEqual(kept.slice(0,2).map(s=>s.id),['cited','time-article']);
});
test('review input stays small and includes only cited pages',()=>{
 const quote={title:'t',assumptions:[],totals:{},labor:[{task:'a',hoursLow:1,hoursHigh:2,basis:'b',sourceId:'s1',excerpt:null}],materials:[{item:'m',quantity:1,unit:'each',unitPrice:1,sourceId:null,flags:'x'.repeat(50000)}]};
 const state=reviewState(quote,[page('s1'),...Array.from({length:36},(_,i)=>page('other'+i))]);
 assert.ok(state.length<40000);
 const parsed=JSON.parse(state);
 assert.deepEqual(parsed.sources.map(s=>s.id),['s1']);
});
test('recognises when the user hands open choices to the assistant',()=>{
 for(const t of ['put whatever u think','you decide','u can put what u think the estimated dimensions are','up to you'])assert.ok(delegatesChoices(t),t);
 for(const t of ['12 ft wide','I think oak looks better','pine with stain'])assert.ok(!delegatesChoices(t),t);
});
import {parseLenient} from '../src/agent.mjs';
import {z} from 'zod';
test('extra model fields are dropped, but real validation errors still fail',()=>{
 const schema=z.object({a:z.number(),rows:z.array(z.object({b:z.string()}).strict())}).strict();
 assert.deepEqual(parseLenient(schema,{a:1,note:'x',rows:[{b:'y',extra:2}]}),{a:1,rows:[{b:'y'}]});
 assert.throws(()=>parseLenient(schema,{a:'1',note:'x',rows:[]}));
});
