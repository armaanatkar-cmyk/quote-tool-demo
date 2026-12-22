import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../src/store.mjs';
import {indexSource} from '../src/catalog.mjs';
import {refreshCatalog} from '../src/refresh.mjs';
const page=(url,fetchedAt,price)=>indexSource({url,title:'Glue',text:'',fetchedAt,offers:[{name:'500 mL',productName:'Wood glue',price,currency:'CAD',url,availability:'InStock',method:'product-jsonld'}]});
test('refresh re-reads the oldest stale pages first and records status',async()=>{
 const store=await createStore(':memory:');
 const old=new Date(Date.now()-3*86400000).toISOString(),older=new Date(Date.now()-5*86400000).toISOString(),fresh=new Date().toISOString();
 (await store.saveSource(page('https://a.ca/1',old,10)));(await store.saveSource(page('https://a.ca/2',older,11)));(await store.saveSource(page('https://a.ca/3',fresh,12)));
 const seen=[];
 const status=await refreshCatalog({store,limit:1,collector:async({urls})=>{seen.push(...urls);return {pages:urls.map(u=>page(u,new Date().toISOString(),13))};}});
 assert.deepEqual(seen,['https://a.ca/2']);
 assert.equal(status.refreshed,1);
 assert.equal((await store.refreshStatus()).refreshed,1);
 assert.equal((await store.findMaterials('wood glue')).filter(r=>r.price===13).length,1);
});
test('a failing supplier does not stop the run',async()=>{
 const store=await createStore(':memory:');
 (await store.saveSource(page('https://a.ca/1',new Date(Date.now()-3*86400000).toISOString(),10)));
 const status=await refreshCatalog({store,collector:async()=>{throw Error('blocked')}});
 assert.equal(status.failed,1);assert.equal(status.refreshed,0);
});
