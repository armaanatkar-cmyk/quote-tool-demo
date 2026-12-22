import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createKapsoClient} from '../src/kapso.mjs';
const env={KAPSO_API_KEY:'private-test-key',KAPSO_PHONE_NUMBER_ID:'12345',KAPSO_REVIEWER_NAME:'Jacobo',KAPSO_REVIEWER_PHONE:'+15551234567'};
test('Kapso sends one image-header message with versioned Spanish buttons and server authentication',async()=>{
 const calls=[];const client=createKapsoClient({env,fetcher:async(url,options)=>{calls.push({url,options});return Response.json(calls.length===1?{id:'media-123'}:{messages:[{id:'wamid.review'}]});}});
 const id='123e4567-e89b-42d3-a456-426614174000';
 const sent=await client.sendReview({id,image:Buffer.from('fixture-image'),text:'¿Está bien este diseño?'});
 assert.equal(sent,'wamid.review');assert.equal(calls.length,2);
 assert.equal(calls[0].options.body.get('file').type,'image/png');
 const payload=JSON.parse(calls[1].options.body);
 assert.equal(payload.to,'15551234567');assert.equal(payload.interactive.header.image.id,'media-123');
 assert.deepEqual(payload.interactive.action.buttons.map(b=>b.reply),[{id:`design:${id}:yes`,title:'Sí, aprobar'},{id:`design:${id}:no`,title:'Necesita cambios'}]);
 assert.equal(calls[1].options.headers['X-API-Key'],'private-test-key');
});
test('test reviewer is an explicit override and normal reviewer remains configured',()=>{
 const client=createKapsoClient({env:{...env,KAPSO_TEST_REVIEWER_PHONE:'+15557654321'}});
 assert.equal(client.config.testing,true);assert.equal(client.config.recipient,'15557654321');
 assert.equal(createKapsoClient({env}).config.recipient,'15551234567');
});
test('polling follows message cursors and provider errors do not expose keys',async()=>{
 let page=0;const urls=[];
 const client=createKapsoClient({env,fetcher:async url=>{urls.push(url);return Response.json(++page===1?{data:[{id:'1'}],paging:{cursors:{after:'next-page'}}}:{data:[]});}});
 assert.equal((await client.replies('2026-12-12T00:00:00Z')).length,1);
 assert.equal(new URL(urls[1]).searchParams.get('after'),'next-page');
 const bad=createKapsoClient({env,fetcher:async()=>Response.json({error:{message:'private-test-key'}},{status:401})});
 await assert.rejects(bad.replies('2026-12-12T00:00:00Z'),error=>!error.message.includes('private-test-key'));
});
