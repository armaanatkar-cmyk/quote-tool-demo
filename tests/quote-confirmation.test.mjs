import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../src/store.mjs';
import {createApp} from '../src/server.mjs';

test('confirm an untouched quote, persist its snapshot, reject stale/demo quotes and honor learning off', async t => {
 const store=await createStore(':memory:');
 const server=createApp({store});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(()=>{server.close();store.close();});
 const chat=await store.createChat();
 const quote={title:'Wall',materials:[{item:'Cedar',unit:'board',unitPrice:25,priceOrigin:'supplier'}],labor:[],totals:{hoursLow:15,hoursHigh:25},learning:{family:'panelling',hoursBase:{low:10,high:20},applied:[]}};
 const first=await store.append(chat.id,{role:'assistant',quote});
 const confirm=async messageId=>fetch(`http://127.0.0.1:${server.address().port}/api/chats/${chat.id}/confirm-quote`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({messageId})});
 assert.equal((await confirm(first.id)).status,200);
 const rows=await store.corrections();assert.equal(rows.length,2);
 assert.equal((await confirm(first.id)).status,200);
 assert.deepEqual(await store.corrections(),rows,'repeat clicks do not rewrite evidence');
 assert.deepEqual((await store.quoteConfirmations(chat.id)).get(first.id).quote,quote);
 const second=await store.append(chat.id,{role:'assistant',quote:{...quote,demo:true}});
 assert.equal((await confirm(first.id)).status,409);
 assert.equal((await confirm(second.id)).status,409);
 await store.saveLearningEnabled(false);
 const third=await store.append(chat.id,{role:'assistant',quote});
 assert.equal((await confirm(third.id)).status,200);
 assert.equal((await store.quoteConfirmations(chat.id)).get(third.id).learningEnabled,false);
 assert.deepEqual(await store.corrections(),rows);
});
