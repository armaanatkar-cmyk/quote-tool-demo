import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHmac} from 'node:crypto';
import sharp from 'sharp';
import {createStore} from '../src/store.mjs';
import {layoutReview} from '../src/measured-layout.mjs';
import {createApprovals,verifyKapsoSignature,renderApprovalImage} from '../src/approvals.mjs';
import {createApp} from '../src/server.mjs';
import {createAuth} from '../src/auth.mjs';

const review=()=>({...layoutReview({source:'diagram.png',title:'Three storage boxes',arrangement:'side_by_side',overall:{width:120,height:90,depth:24,unit:'in'},parts:[{label:'Pull-out',width:40,height:90,depth:24,unit:'in',quantity:3}],issues:[]}),confirmed:true});
async function fixture(t){
 const store=await createStore(':memory:');t.after(()=>store.close());
 const chat=await store.createChat();const message=await store.append(chat.id,{role:'assistant',stage:'ready',summary:'Three boxes with pull-out storage.',measurementLayout:review()});
 chat.messages.push(message);
 const sends=[],incoming=[];
 const client={config:{enabled:true,name:'Jacobo',recipient:'15551234567',phoneId:'test-phone'},sendReview:async value=>{sends.push(value);return 'wamid.'+value.id;},replies:async()=>incoming};
 const service=createApprovals({store,client});return {store,chat,message,sends,client,incoming,service};
}
const reply=(row,choice='yes',over={})=>({phone_number_id:'test-phone',message:{id:'incoming-'+randomUUID(),from:'15551234567',context:{id:'wamid.'+row.id},interactive:{button_reply:{id:`design:${row.id}:${choice}`}},...over}});

test('the exact PNG is sent with Spanish hours, and duplicate requests do not send again',async t=>{
 const {service,chat,message,sends}=await fixture(t);
 const row=await service.create(chat,message,16,24);
 assert.equal(row.state,'pending');assert.equal(sends.length,1);
 assert.equal((await sharp(sends[0].image).metadata()).format,'png');
 assert.deepEqual(sends[0].image,await renderApprovalImage({review:message.measurementLayout}));
 assert.match(sends[0].text,/Hola Jacobo/);assert.match(sends[0].text,/16–24 horas de trabajo/);assert.match(sends[0].text,/8–12 horas con dos personas/);
 await service.create(chat,message,16,24);assert.equal(sends.length,1);
 await assert.rejects(service.requireApproval(chat,message),/WhatsApp approval/);
});
test('only the matching reviewer, message and current request can approve; retries are harmless',async t=>{
 const {service,chat,message}=await fixture(t);const row=await service.create(chat,message,16,24);
 assert.equal(await service.receive(reply(row,'yes',{from:'15550000000'})),false);
 assert.equal(await service.receive(reply(row,'yes',{context:{id:'old-message'}})),false);
 assert.equal(await service.receive({...reply(row),phone_number_id:'another-number'}),false);
 assert.equal(await service.receive(reply(row)),true);
 assert.equal(await service.receive(reply(row,'no')),false);
 assert.equal((await service.requireApproval(chat,message)).hoursLow,16);
 await assert.rejects(service.requireApproval(chat,{...message,id:'new-scope'}),/latest project changes/);
});
test('rejection, new hours, and stale buttons cannot unlock an updated version',async t=>{
 const {service,chat,message,sends}=await fixture(t);const original=await service.create(chat,message,16,24);
 await service.receive(reply(original,'no'));assert.equal((await service.get(chat.id)).state,'rejected');
 const changed=await service.create(chat,message,20,28);assert.notEqual(changed.id,original.id);assert.equal(sends.length,2);
 assert.equal(await service.receive(reply(original)),false);
 assert.equal(await service.receive(reply(changed)),true);
 assert.equal((await service.requireApproval(chat,message)).hoursLow,20);
});
test('concurrent sends cannot send two approval messages for the same snapshot',async t=>{
 const {service,chat,message,sends}=await fixture(t);
 await Promise.allSettled([service.create(chat,message,10,12),service.create(chat,message,10,12)]);
 assert.equal(sends.length,1);
});
test('signed webhooks verify raw bytes, not reserialized JSON',()=>{
 const raw=Buffer.from('{ "name": "José" }');const key='test-secret';const sig=createHmac('sha256',key).update(raw).digest('hex');
 assert.equal(verifyKapsoSignature(raw,sig,key),true);
 assert.equal(verifyKapsoSignature(Buffer.from(JSON.stringify(JSON.parse(raw))),sig,key),false);
 assert.equal(verifyKapsoSignature(raw,'bad',key),false);assert.equal(verifyKapsoSignature(raw,undefined,key),false);
});
test('the HTTP API blocks generation until a genuine button decision, then passes the approved snapshot',async t=>{
 const f=await fixture(t);let received;
 const server=createApp({store:f.store,kapso:f.client,auth:createAuth({password:'',hosted:false}),agent:async args=>{received=args;return {stage:'quoted',text:'Generated from approved design.'};}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const base=`http://127.0.0.1:${server.address().port}`;
 const post=(path,data)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
 const path=`/api/chats/${f.chat.id}`;
 assert.equal((await post(path+'/messages',{text:'Generate quote',generateQuote:true})).status,409);
 const result=await post(path+'/approval',{requestId:randomUUID(),messageId:f.message.id,hoursLow:16,hoursHigh:24,reviewed:true});assert.equal(result.status,200);
 const {approval}=await result.json();
 const image=await fetch(base+approval.imageUrl);assert.equal(image.headers.get('content-type'),'image/png');assert.ok((await image.arrayBuffer()).byteLength>100);
 const raw=JSON.stringify(reply(approval));
 const previous=process.env.KAPSO_WEBHOOK_SECRET;process.env.KAPSO_WEBHOOK_SECRET='http-test';t.after(()=>{if(previous===undefined)delete process.env.KAPSO_WEBHOOK_SECRET;else process.env.KAPSO_WEBHOOK_SECRET=previous;});
 assert.equal((await post('/api/webhooks/kapso',JSON.parse(raw))).status,401);
 const response=await fetch(base+'/api/webhooks/kapso',{method:'POST',headers:{'Content-Type':'application/json','X-Webhook-Event':'whatsapp.message.received','X-Webhook-Signature':createHmac('sha256','http-test').update(raw).digest('hex')},body:raw});assert.equal(response.status,200);
 const generated=await post(path+'/messages',{text:'Generate quote',generateQuote:true});assert.equal(generated.status,200);await generated.text();
 assert.equal(received.approvedSnapshot.hoursLow,16);
});

test('changing estimating inputs invalidates an approval even when the source message is unchanged',async t=>{
 const {store,service,chat,message}=await fixture(t);const row=await service.create(chat,message,16,24);await service.receive(reply(row));
 await store.db.batch([store.estimateContextStatement(chat.id,{stair:{widthIn:48},answered:[]})]);
 assert.equal((await service.status(chat)).state,'stale');
 await assert.rejects(service.requireApproval(chat,message),/Measurements or scope changed/);
});
test('localhost polling receives a decision without exposing a public webhook',async t=>{
 const {service,chat,message,incoming}=await fixture(t);const row=await service.create(chat,message,16,24);
 incoming.push(reply(row).message);await service.refresh();
 assert.equal((await service.get(chat.id)).state,'approved');
});
test('delivery failures and interrupted sends never masquerade as approval',async t=>{
 const {store,service,chat,message}=await fixture(t);const row=await service.create(chat,message,16,24);
 await service.receive({phone_number_id:'test-phone',message:{id:'wamid.'+row.id,kapso:{direction:'outbound',status:'failed'}}});
 assert.equal((await service.get(chat.id)).state,'failed');
 const retry=await service.create(chat,message,16,24);
 await store.db.run("UPDATE design_approvals SET state='sending',createdAt='2000-01-01T00:00:00Z' WHERE id=?",retry.id);
 await service.refresh();assert.equal((await service.get(chat.id)).state,'unknown');
 await assert.rejects(service.requireApproval(chat,message),/WhatsApp approval/);
});
test('preparing different hours prices the approved range instead of sending the design back for approval',async t=>{
 const {answer}=await import('../src/agent.mjs');const {emptySettings}=await import('../src/quote.mjs');
 const {message}=await fixture(t);let calls=0;
 const snapshot={messageId:message.id,scope:message.summary,review:message.measurementLayout,hoursLow:16,hoursHigh:24,crewSize:2};
 const draft={title:'Storage',location:'Burnaby',assumptions:[],labor:[{task:'Install boxes',hoursLow:20,hoursHigh:30,basis:'Estimated installation hours',sourceId:null,excerpt:null}],materials:[]};
 const result=await answer({text:'Generate quote',generateQuote:true,approvedSnapshot:snapshot,chat:{messages:[message]},selected:[],settings:emptySettings},{
 structured:async()=>++calls===1?{responseType:'quote',questions:[],summary:message.summary,queries:[],urls:[],materials:[]}:{reply:'Draft',questions:[],quote:draft},
 research:async()=>({sources:[],errors:[]}),decide:async()=>({answers:{needsReview:true}}),
 });
 assert.equal(result.stage,'quoted');assert.equal(result.quote.totals.hoursLow,16);assert.equal(result.quote.totals.hoursHigh,24);
 assert.deepEqual(result.quote.whatsappApproval,{messageId:message.id,hoursLow:16,hoursHigh:24});
});

test('a tester approval cannot approve the real reviewer after switching destinations',async t=>{
 const {service,chat,message,client,sends}=await fixture(t);const row=await service.create(chat,message,16,24);await service.receive(reply(row));
 client.config.recipient='15557654321';
 assert.equal((await service.status(chat)).state,'stale');
 await assert.rejects(service.requireApproval(chat,message),/current design/);
 const sent=await service.create(chat,message,16,24);assert.notEqual(sent.id,row.id);assert.equal(sends.length,2);
 assert.equal((await service.get(chat.id)).recipient,'15557654321');
});

test('without a measured sketch, the reference photo is sent and a new photo needs a new approval',async t=>{
 const store=await createStore(':memory:');t.after(()=>store.close());
 const chat=await store.createChat();
 const photo={name:'reference.png',mediaType:'image/png',data:(await sharp({create:{width:40,height:30,channels:3,background:'#336699'}}).png().toBuffer()).toString('base64')};
 chat.messages.push(await store.append(chat.id,{role:'user',text:'Like this',photos:[photo]}));
 const message=await store.append(chat.id,{role:'assistant',stage:'ready',summary:'Built-in storage.',measurementLayout:null});chat.messages.push(message);
 const sends=[];
 const service=createApprovals({store,client:{config:{enabled:true,name:'Jacobo',recipient:'15551234567',phoneId:'test-phone'},sendReview:async value=>{sends.push(value);return 'wamid.'+value.id;},replies:async()=>[]}});
 const row=await service.create(chat,message,10,14);
 assert.equal(row.state,'pending');const meta=await sharp(sends[0].image).metadata();
 assert.equal(meta.format,'png');assert.equal(meta.width,40);assert.match(sends[0].text,/referencia del diseño/);
 assert.equal((await service.status(chat)).state,'pending');
 chat.messages[0]={...chat.messages[0],photos:[{...photo,data:(await sharp({create:{width:40,height:30,channels:3,background:'#993333'}}).png().toBuffer()).toString('base64')}]};
 assert.equal((await service.status(chat)).state,'stale');
 await assert.rejects(service.create(chat,{...message,measurementLayout:{...review(),confirmed:false}},10,14),/confirm the measured design/);
});

test('“Necesita cambios” asks in Spanish what to change, then reads the typed reply into change requests',async t=>{
 const store=await createStore(':memory:');t.after(()=>store.close());
 const chat=await store.createChat();const message=await store.append(chat.id,{role:'assistant',stage:'ready',summary:'Three boxes with pull-out storage.',measurementLayout:review()});chat.messages.push(message);
 const texts=[];let interpreted;
 const client={config:{enabled:true,name:'Jacobo',recipient:'15551234567',phoneId:'test-phone'},sendReview:async v=>'wamid.'+v.id,sendText:async v=>{texts.push(v);return 'wamid.text'+texts.length;},replies:async()=>[]};
 const service=createApprovals({store,client,interpret:async(snapshot,text)=>{interpreted={snapshot,text};return {summary:'Make the pull-out taller.',changes:[{part:1,field:'height',request:'Make it 95 in tall'}]};}});
 const row=await service.create(chat,message,16,24);
 const text=(body,over={})=>({phone_number_id:'test-phone',message:{id:'in-'+randomUUID(),from:'15551234567',type:'text',text:{body},...over}});
 assert.equal(await service.receive(text('hola')),false,'free text before a rejection is ignored');
 assert.equal(await service.receive(reply(row,'no')),true);
 assert.equal(texts.length,1);assert.match(texts[0].text,/Gracias.*¿Qué se debe cambiar\?/);
 assert.equal((await service.get(chat.id)).feedback.askedAt!=null,true);
 assert.equal(await service.receive(text('Hola',{from:'15550000000'})),false,'another sender is ignored');
 const first=text('El extraíble debe medir 95 pulgadas de alto');
 assert.equal(await service.receive(first),true);
 assert.equal(await service.receive(first),false,'the same WhatsApp message is not counted twice');
 assert.equal(texts.length,2);assert.match(texts[1].text,/Gracias, recibimos/);
 assert.match(interpreted.text,/95 pulgadas/);assert.equal(interpreted.snapshot.hoursLow,16);
 const status=(await service.status(chat)).feedback;
 assert.equal(status.messages.length,1);assert.equal(status.analysis.changes[0].part,1);assert.equal(status.analyzing,false);
 await service.receive(text('y también más profundo'));
 assert.equal(texts.length,2,'the thank-you is sent only once');
 assert.match(interpreted.text,/95 pulgadas[\s\S]*profundo/);
 const changed=await service.create(chat,message,20,28);
 assert.equal(changed.feedback,null);assert.equal(await service.receive(text('otro cambio')),false,'a new version stops collecting old feedback');
});
test('reviewer changes stay readable when automatic summarizing fails',async t=>{
 const f=await fixture(t);
 const service=createApprovals({store:f.store,client:f.client,interpret:async()=>{throw Error('model down');}});
 const row=await service.create(f.chat,f.message,16,24);
 await service.receive(reply(row,'no'));
 await service.receive({phone_number_id:'test-phone',message:{id:'in-1',from:'15551234567',type:'text',text:{body:'Cambiar las puertas'}}});
 const feedback=(await service.get(f.chat.id)).feedback;
 assert.equal(feedback.messages[0].text,'Cambiar las puertas');assert.match(feedback.analysisError,/Could not summarize/);
});

test('WhatsApp-approved hours are binding: drifted AI labour is fitted to them, never bounced back for re-approval',async()=>{
 const {fitApprovedHours}=await import('../src/agent.mjs');
 const draft={assumptions:['Hours adjusted from recorded comparable work; task history is preferred.'],labor:[
  {task:'Build boxes',hoursLow:3,hoursHigh:6,basis:'AI estimate.',sourceId:null,excerpt:null,calibrated:true,calibrationBase:{low:2,high:4}},
  {task:'Install',hoursLow:2,hoursHigh:4,basis:'AI estimate.',sourceId:null,excerpt:null}]};
 const fitted=fitApprovedHours(draft,{hoursLow:1,hoursHigh:7});
 const sum=k=>Math.round(fitted.labor.reduce((a,r)=>a+r[k],0)*100)/100;
 assert.equal(sum('hoursLow'),1);assert.equal(sum('hoursHigh'),7);
 assert.ok(fitted.labor.every(r=>r.hoursHigh>=r.hoursLow&&r.hoursLow>=0&&!r.calibrated));
 assert.ok(fitted.labor[0].hoursLow>fitted.labor[1].hoursLow,'keeps the writer’s split');
 assert.deepEqual(fitted.assumptions,[]);
 const empty=fitApprovedHours({assumptions:[],labor:[]},{hoursLow:5,hoursHigh:10});
 assert.equal(empty.labor.length,1);assert.equal(empty.labor[0].hoursLow,5);assert.equal(empty.labor[0].hoursHigh,10);
 const odd=fitApprovedHours({assumptions:[],labor:[1,2,3].map(n=>({task:'T'+n,hoursLow:n,hoursHigh:n,basis:'b',sourceId:null,excerpt:null}))},{hoursLow:10,hoursHigh:10});
 assert.equal(Math.round(odd.labor.reduce((a,r)=>a+r.hoursLow,0)*100)/100,10);
 assert.equal(Math.round(odd.labor.reduce((a,r)=>a+r.hoursHigh,0)*100)/100,10);
});

test('skipping the WhatsApp review prices the reviewed hours and marks the quote unreviewed',async t=>{
 const {answer}=await import('../src/agent.mjs');const {emptySettings}=await import('../src/quote.mjs');
 const {message}=await fixture(t);let calls=0;
 const snapshot={messageId:message.id,scope:message.summary,review:message.measurementLayout,hoursLow:86,hoursHigh:132,crewSize:2,skipped:true};
 const draft={title:'Storage',location:'Burnaby',assumptions:[],labor:[{task:'Build',hoursLow:20,hoursHigh:30,basis:'Estimated',sourceId:null,excerpt:null},{task:'Install',hoursLow:10,hoursHigh:12,basis:'Estimated',sourceId:null,excerpt:null}],materials:[]};
 const result=await answer({text:'Generate quote',generateQuote:true,approvedSnapshot:snapshot,chat:{messages:[message]},selected:[],settings:emptySettings},{
  structured:async()=>++calls===1?{responseType:'quote',questions:[],summary:message.summary,queries:[],urls:[],materials:[]}:{reply:'Draft',questions:[],quote:draft},
  research:async()=>({sources:[],errors:[]}),decide:async()=>({answers:{needsReview:true}}),
 });
 assert.equal(result.stage,'quoted');assert.equal(result.quote.totals.hoursLow,86);assert.equal(result.quote.totals.hoursHigh,132);
 assert.equal(result.quote.reviewSkipped,true);assert.equal(result.quote.whatsappApproval,undefined);
 assert.ok(result.quote.flags.some(f=>/WhatsApp review was skipped/.test(f)));
});

test('a supply listed twice by the writer becomes one row with both quantities',async()=>{
 const {mergeDuplicateMaterials}=await import('../src/agent.mjs');
 const rows=mergeDuplicateMaterials([{item:'Wood glue, 473 mL bottle',unit:'bottle',quantity:1},{item:'Screws',unit:'pack',quantity:1},{item:'wood glue, 473 mL bottle ',unit:'bottle',quantity:1}]);
 assert.equal(rows.length,2);assert.equal(rows[0].quantity,2);
});
