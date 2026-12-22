import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../src/store.mjs';
import {indexSource} from '../src/catalog.mjs';
import {research as researchWithPriceList} from '../src/research.mjs';
// These tests cover the web-search pipeline, so Sample Lumber' price list (checked first) is switched off here.
const research=(plan,store,collector)=>researchWithPriceList(plan,store,collector,{priceList:null});
const item='MDF sheet 3/4 in 4 ft x 8 ft';
const material={item,query:item+' price CAD Canada'};
function page({price=90,url='https://supplier.ca/products/mdf',date=new Date().toISOString(),currency='CAD',size='4 ft x 8 ft'}={}){
 return indexSource({url,title:'MDF sheet',text:'Product record',fetchedAt:date,collector:'D4Vinci/Scrapling',offers:[{productName:'MDF sheet '+size,name:'3/4 in',sku:'MDF34',url:url+'?variant=1',price,currency,availability:'InStock',method:'product-jsonld'}]});
}
async function storeFor(t){const store=await createStore(':memory:');t.after(()=>store.close());return store;}
test('catalog persists exact CAD product records, online scope and price history across updates',async t=>{
 const store=await storeFor(t);(await store.saveSource(page()));
 let found=(await store.findMaterials(item));assert.equal(found.length,1);assert.equal(found[0].price,90);assert.equal(found[0].priceScope,'online');assert.equal(found[0].storeId,null);
 (await store.saveSource(page({price:95,date:new Date(Date.now()+1000).toISOString()})));
 found=(await store.findMaterials(item));assert.equal(found.length,1);assert.equal(found[0].price,95);assert.equal((await store.materialStats()).priceHistory,2);
 (await store.saveSource({...page(),offers:[]}));assert.equal((await store.materialStats()).products,0);assert.equal((await store.materialStats()).priceHistory,2);
});
test('catalog excludes USD and invalid offers, isolates unrelated categories and uses parameterized queries',async t=>{
 const store=await storeFor(t);(await store.saveSource(page({currency:'USD'})));assert.equal((await store.materialStats()).products,0);
 (await store.saveSource(page()));assert.equal((await store.findMaterials('MDF wood filler')).length,0);
 await assert.doesNotReject(()=>store.findMaterials("' OR 1=1; DROP TABLE sources; --"));assert.equal((await store.materialStats()).products,1);
});
test('material catalog is searchable beyond the old 80-page source cache',async t=>{
 const store=await storeFor(t);const original=(await store.saveSource(page()));
 for(let i=0;i<85;i++)(await store.saveSource({...page({url:'https://supplier.ca/products/screw-'+i}),title:'Fastener',offers:[{...page().offers[0],productName:'Wood screws '+i,name:'Box',url:'https://supplier.ca/products/screw-'+i}]}));
 assert.equal((await store.sources()).length,80);assert.equal((await store.findMaterialSources(item))[0].id,original.id);
});
test('fresh exact catalog hit is reused without a scrape and writes a successful lookup record',async t=>{
 const store=await storeFor(t);(await store.saveSource(page()));let called=0;
 const result=await research({queries:[],urls:[],materials:[material]},store,async()=>{called++;throw Error('Must not scrape');});
 assert.equal(called,0);assert.equal(result.sources.length,1);assert.equal((await store.materialLookups())[0].status,'candidates_found');
});
test('a cold material lookup scrapes, saves the new product, and serves the next request from the database',async t=>{
 const store=await storeFor(t);let called=0;
 const collector=async req=>{called++;assert.deepEqual(req.materialQueries,[material.query]);return {pages:[page()],errors:[]};};
 await research({queries:[],urls:[],materials:[material]},store,collector);
 assert.equal((await store.findMaterials(item))[0].price,90);
 await research({queries:[],urls:[],materials:[material]},store,collector);
 assert.equal(called,1);assert.equal((await store.materialStats()).lookups,1);
});
test('wrong dimensions in a fresh cache do not stop lookup of the requested product',async t=>{
 const store=await storeFor(t);(await store.saveSource(page({size:'4 ft x 4 ft'})));let called=0;
 await research({queries:[],urls:[],materials:[material]},store,async req=>{called++;assert.equal(req.materialQueries.length,1);return {pages:[page({url:'https://supplier.ca/products/full-sheet'})],errors:[]};});
 assert.equal(called,1);assert.equal((await store.materialLookups())[0].status,'candidates_found');
});
test('stale offers trigger refresh and a failed refresh remains an explicit gap',async t=>{
 const store=await storeFor(t);const source=(await store.saveSource(page({date:new Date(Date.now()-26*3600000).toISOString()})));
 assert.equal((await store.findMaterials(item)).length,0);
 const result=await research({queries:[],urls:[],materials:[material]},store,async req=>{assert.ok(req.urls.includes(source.url));return {pages:[],errors:[{error:'HTTP 403'}]};});
 assert.equal(result.sources.length,0);assert.equal((await store.findMaterials(item)).length,0);assert.equal((await store.materialLookups())[0].status,'lookup_failed');assert.match(result.errors.at(-1).error,/did not confirm/);
});

test('more than six uncataloged materials are all searched in bounded batches',async t=>{
 const store=await storeFor(t);const requested=Array.from({length:8},(_,i)=>({item:'Special material '+i,query:'supplier item '+i}));const searched=[];
 await research({queries:[],urls:[],materials:requested},store,async req=>{assert.ok(req.materialQueries.length<=6);searched.push(...req.materialQueries);return {pages:[],errors:[]};});
 assert.deepEqual(searched,requested.map(m=>m.query));assert.equal((await store.materialStats()).lookups,8);
});
