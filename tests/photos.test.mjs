import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {photosSchema,analyzePhotos} from '../src/photos.mjs';
import {answer} from '../src/agent.mjs';
import {emptySettings} from '../src/quote.mjs';
const photo={name:'wall.webp',mediaType:'image/webp',data:(await readFile('public/brand/accent-wall.webp')).toString('base64')};
const analysis={summary:'A wall with vertical wood slats is visible.',observations:['Vertical slats cover the wall.'],needsConfirmation:['Confirm the wall measurements and intended finish.']};
test('photo validation rejects unsupported, disguised, malformed, oversized and excessive uploads',()=>{
 assert.equal(photosSchema.parse([photo]).length,1);
 for(const value of [[{...photo,mediaType:'image/svg+xml'}],[{...photo,mediaType:'image/png'}],[{...photo,data:'not base64 !!'}],Array(4).fill(photo),[{...photo,data:Buffer.concat([Buffer.from([255,216,255]),Buffer.alloc(1500000)]).toString('base64')}]])assert.throws(()=>photosSchema.parse(value));
});
test('vision receives real image bytes and keeps observations separate from unknown details',async()=>{
 let request;
 const result=await analyzePhotos([photo],'Quote this wall',{generate:async input=>{request=input;return{text:JSON.stringify(analysis)};}});
 assert.deepEqual(result,analysis);
 assert.ok(Buffer.isBuffer(request.messages[0].content[1].image));
 assert.equal(request.messages[0].content[1].mediaType,'image/webp');
 assert.match(request.system,/Do not infer exact dimensions/);
});
test('photo observations enter intake, survive history and never bypass quote confirmation',async()=>{
 let visionCalls=0;
 const args={text:'Quote this wall',photos:[photo],chat:{messages:[]},selected:[],settings:emptySettings};
 const result=await answer(args,{analyzePhotos:async()=>{visionCalls++;return analysis;},structured:async(schema,options)=>{
  assert.match(JSON.stringify(options.messages),/Photo analysis/);
  return {responseType:'quote',questions:[{label:'How wide and high is the wall?',placeholder:'Measured dimensions',options:[]}],summary:'Wall with slats; dimensions unknown',queries:[],urls:[],materials:[]};
 }});
 assert.equal(visionCalls,1);assert.equal(result.stage,'clarify');assert.equal(result.quote,null);assert.deepEqual(result.photoAnalysis,analysis);
 await assert.rejects(answer({...args,generateQuote:true}),/Confirm the photo details/);
});

test('a cut-off photo reply is retried once; text around the JSON and over-long items are tolerated', async () => {
 const {readPhotoAnalysis}=await import('../src/photos.mjs');
 const photo={name:'wall.jpg',mediaType:'image/jpeg',data:Buffer.from([0xff,0xd8,0xff,0xe0,1,2,3,4,5,6,7,8,9]).toString('base64')};
 const good={summary:'A dark painted wall with diagonal trim.',observations:['Diagonal applied trim','x'.repeat(400)],needsConfirmation:[]};
 const replies=['{"summary":"A dark wall","observations":["Diagonal trim','Here you go:\n```json\n'+JSON.stringify(good)+'\n```'];
 let calls=0;
 const result=await analyzePhotos([photo],'Quote this wall',{generate:async()=>({text:replies[calls++]})});
 assert.equal(calls,2);
 assert.equal(result.observations[1].length,220);
 assert.deepEqual(result.needsConfirmation,['Confirm the work wanted and the measurements.']);
 assert.throws(()=>readPhotoAnalysis('{"summary":"cut'),/JSON|Unterminated/);
});

test('if the photos cannot be analyzed, the conversation carries on and asks the user to describe the work', async () => {
 const args={text:'Quote this wall',photos:[photo],chat:{messages:[]},selected:[],settings:emptySettings};
 const errors=console.error;console.error=()=>{};
 try{
  const result=await answer(args,{analyzePhotos:async()=>{throw SyntaxError('Unterminated string in JSON');},structured:async(schema,options)=>{
   assert.match(JSON.stringify(options.messages),/could not be analyzed/);
   return {responseType:'quote',questions:[{label:'What work is shown, and how big is the wall?',placeholder:'Describe the job',options:[]}],summary:'Work from photos; details unknown',queries:[],urls:[],materials:[]};
  }});
  assert.equal(result.stage,'clarify');
  assert.equal(result.photoAnalysis,null);
 }finally{console.error=errors;}
});

test('photo inventory distinguishes pull-out boxes, inner drawers, and per-section measurements',async()=>{
 const inventory={...analysis,components:[{name:'Left pull-out box',visibleFeatures:['A tall front and a pull-out shelf are visible.'],needsConfirmation:['How many pull-outs should be built?','How many drawers go inside each box?','What are the width, height and depth of each box?']}]};
 const result=await analyzePhotos([photo],'Storage like this',{generate:async request=>{
  assert.match(request.system,/EACH different section/);
  assert.match(request.system,/closed front does not establish its internal layout/);
  return {text:JSON.stringify(inventory)};
 }});
 assert.deepEqual(result.components,inventory.components);
 const oldMessages=[{role:'assistant',photoAnalysis:inventory},...Array.from({length:22},(_,i)=>({role:i%2?'assistant':'user',text:'Earlier scope discussion '+i}))];
 const questions=[{label:'Left box: how many pull-out units?',placeholder:'Count or Not sure',options:[]},{label:'How many drawers inside each box?',placeholder:'Per-box count or Not sure',options:[]},{label:'What size is each different box?',placeholder:'Width × height × depth',options:[]}];
 const response=await answer({text:'There are three pull-outs, but I need help with the inside.',chat:{messages:oldMessages},selected:[],settings:emptySettings},{structured:async(schema,request)=>{
  assert.match(request.system,/before choosing questions/i);
  assert.match(JSON.stringify(request.messages),/Left pull-out box/);
  return {responseType:'quote',questions,summary:'Three pull-outs; internal layout and dimensions unknown',queries:[],urls:[],materials:[]};
 },research:()=>{throw Error('Must not price before project review');}});
 assert.equal(response.intakeMode,'dynamic');
 assert.deepEqual(response.questions.map(q=>q.label),questions.map(q=>q.label));
 assert.equal(response.stage,'clarify');
 assert.equal(response.quote,null);
});

test('dimensions in photo analysis are not accepted as explicit user confirmation',async()=>{
 const {accuracySchema}=await import('../src/accuracy.mjs');
 const result=await answer({text:'Please estimate the work in this photo',photos:[photo],chat:{messages:[]},selected:[],settings:emptySettings,accuracyInput:accuracySchema.parse({})},{
  analyzePhotos:async()=>({...analysis,observations:['Left box width 80 inches.']}),
  structured:async()=>({responseType:'quote',questions:[],summary:'Reference storage, measurements unconfirmed',confirmedFacts:[{key:'widthIn',value:80,evidence:'Left box width 80 inches'}],queries:[],urls:[],materials:[]}),
 });
 assert.notEqual(result.confirmedAccuracyInput.stair.widthIn,80);
 assert.equal(result.intakeMode,'dynamic');
});

test('a multi-image measured drawing is checked again against original pixels, including grouped fronts',async()=>{
 const layout={source:photo.name,title:'Storage',arrangement:'side_by_side',overall:{width:176,height:228,depth:null,unit:'cm'},parts:[{label:'Tall section',width:75,height:228,depth:null,unit:'cm',quantity:1,fronts:{kind:'doors',count:1}}],issues:[]};
 const first={...analysis,measuredLayout:layout};
 let calls=0;
 const result=await analyzePhotos([photo,{...photo,name:'sketch.webp'}],'Tall section is a pull-out',{generate:async request=>{
  calls++;
  if(calls===1)return {text:JSON.stringify(first)};
  assert.match(request.system,/SECOND VISUAL CHECK/);
  assert.equal(request.messages[0].content.length,3);
  assert.ok(Buffer.isBuffer(request.messages[0].content[2].image));
  return {text:JSON.stringify({...first,measuredLayout:{...layout,parts:[{...layout.parts[0],fronts:{kind:'pull-outs',count:1}}]}})};
 }});
 assert.equal(calls,2);
 assert.equal(result.measuredLayout.parts[0].fronts.kind,'pull-outs');
});

test('a failed visual check retains the first layout and adds a visible review warning',async()=>{
 const first={...analysis,measuredLayout:{source:photo.name,title:'Storage',arrangement:'side_by_side',overall:{width:null,height:228,depth:null,unit:'cm'},parts:[{label:'Tall section',width:null,height:228,depth:null,unit:'cm',quantity:1}],issues:[]}};
 let calls=0;
 const result=await analyzePhotos([photo,photo],'Storage',{generate:async()=>{
  if(++calls===1)return {text:JSON.stringify(first)};
  return {text:JSON.stringify(analysis)}; // A check omitting the layout is not a successful check.
 }});
 assert.equal(calls,2);
 assert.equal(result.measuredLayout.parts[0].width,null);
 assert.ok(result.measuredLayout.issues.some(s=>s.includes('second visual check')));
});

test('photo reading keeps an explicitly clipped roof corner and an explicitly flat top',()=>{
 const part={label:'Tall section',width:75,height:228,depth:93.98,unit:'cm',quantity:1};
 const measuredLayout={source:'sketch',title:'Storage',arrangement:'side_by_side',overall:{width:176,height:228,depth:93.98,unit:'cm'},parts:[{...part,slope:'down_left',lowHeight:202,slopeRun:22.3},{...part,slope:'none'}],issues:[]};
 return import('../src/photos.mjs').then(({readPhotoAnalysis})=>{
  const read=readPhotoAnalysis(JSON.stringify({...analysis,measuredLayout}));
  assert.equal(read.measuredLayout.parts[0].slopeRun,22.3);
  assert.equal(read.measuredLayout.parts[1].slope,'none');
 });
});

test('drawing corrections receive the original photo bytes and full observations',async()=>{
 const {editLayout}=await import('../src/agent.mjs');
 await editLayout({},'Does this match the reference?',analysis,async(schema,request)=>{
  const content=request.messages[0].content;
  assert.match(content[0].text,/Vertical slats/);
  assert.ok(Buffer.isBuffer(content[1].image));
  assert.equal(content[1].mediaType,photo.mediaType);
  return {request:false,changed:false,reply:'',layout:null};
 },[photo]);
});

test('an explicit smooth slope into the right corner cannot become a flat stepped roof',async()=>{
 const part={width:50,height:150,depth:90,unit:'cm',quantity:1};
 const measuredLayout={source:photo.name,title:'Storage',arrangement:'side_by_side',overall:{width:125,height:228,depth:90,unit:'cm'},parts:[{...part,label:'Left',slope:'down_left',lowHeight:84},{...part,label:'Right',width:75,height:228,slope:'none'}],issues:[]};
 const result=await analyzePhotos([photo,photo],'Carry the slope smoothly into the right top corner',{generate:async()=>({text:JSON.stringify({...analysis,measuredLayout})})});
 assert.equal(result.measuredLayout.parts[1].slope,undefined);
 const {layoutReview}=await import('../src/measured-layout.mjs');
 const reviewed=layoutReview(result.measuredLayout);
 assert.equal(reviewed.layout.parts[1].slope,'down_left');
 assert.ok(reviewed.layout.parts[1].slopeRun>0);
});
