import {test} from 'node:test';
import assert from 'node:assert/strict';
import {answer} from '../src/agent.mjs';
import {chatRevision} from '../src/chat-actions.mjs';
import {calculateQuote} from '../src/quote.mjs';
import {layoutReview} from '../src/measured-layout.mjs';
import {readFileSync} from 'node:fs';
const settings={hourlyRate:50,overheadPerHour:10,wastePercent:10,marginPercent:20,weeklyMinimum:null};
const material=(item,quantity=4)=>({item,quantity,unit:'each',unitPrice:null,currency:'CAD',sourceId:null,excerpt:null,allowance:{low:60,high:90,basis:'Estimated Canadian material cost for planning.'}});
const draft={title:'Built-in storage',location:'Vancouver',assumptions:['Four painted cabinets.','No stair work.'],materials:[material('Birch plywood'),material('Paint',2)],labor:[{task:'Build and install cabinets',hoursLow:8,hoursHigh:12,basis:'Estimated worker-hours.',sourceId:null,excerpt:null}]};
function context(layout){const quote=calculateQuote(structuredClone(draft),[],settings);if(layout)quote.measurementLayout=layout;const base={id:'base',role:'assistant',stage:'quoted',quote,sources:[],...(layout?{measurementLayout:layout}:{})};return {base,chat:{messages:[{id:'user-1',role:'user',text:'Build four cabinets.'},base]}};}
function deps(action,{writer=draft,edit,watch}={}){return {structured:async(schema,opts)=>{
 watch?.(schema,opts);
 if(schema.shape?.chatAction)return {chatAction:action,responseType:action.action==='question'?'explanation':'quote',summary:'Updated storage',questions:[],queries:[],urls:[],materials:[]};
 if(schema.shape?.issues)return {issues:[]};
 if(schema.shape?.rows)return {rows:[]};
 if(schema.shape?.quote)return {reply:action.action==='question'?'Those are the total hours for all workers.':'Updated.',quote:action.action==='question'?null:structuredClone(writer),questions:[]};
 throw Error('Unexpected generation');
 },research:async()=>({sources:[],errors:[]}),decide:async()=>({answers:{needsReview:true}}),...(edit?{editLayout:edit}:{})};}
const input=(ctx,text,extra={})=>({text,chat:ctx.chat,selected:[],settings:{...settings,hourlyRate:999},store:{},...extra});
test('chat edits regenerate directly and bind exact quantity, price, worker-hours and job rates',async()=>{
 const ctx=context(),before=structuredClone(ctx.chat);
 const action={action:'quote',recalculate:false,materials:[{rowId:'material-0',quantity:7,unitPrice:82}],labor:[{rowId:'labor-0',hoursLow:10,hoursHigh:10}],settings:{hourlyRate:65,marginPercent:15}};
 const result=await answer(input(ctx,'Use 7 sheets at $82 each, 10 worker-hours, a $65 worker-hour rate and 15% margin.'),deps(action));
 assert.equal(result.stage,'quoted');assert.equal(result.text,'Updated your quote.');
 assert.equal(result.quote.materials[0].quantity,7);assert.equal(result.quote.materials[0].unitPrice,82);assert.equal(result.quote.materials[0].priceOrigin,'user');
 assert.equal(result.quote.totals.hoursLow,10);assert.equal(result.quote.totals.hoursHigh,10);assert.equal(result.quote.settings.hourlyRate,65);assert.equal(result.quote.settings.marginPercent,15);
 assert.deepEqual(ctx.chat,before);assert.equal(result.questions.length,0);
});
test('hypothetical questions containing sizes never edit sketches or quotes',async()=>{
 const review={...layoutReview(JSON.parse(readFileSync(new URL('./fixtures/under-stair-layout.json',import.meta.url)))),confirmed:true};const ctx=context(review);
 const result=await answer(input(ctx,'Why is the tall section 75 inches high?'),deps({action:'question'},{edit:()=>{throw Error('Must not edit');}}));
 assert.equal(result.stage,'explanation');assert.equal(result.quote,null);assert.equal(result.measurementLayout.id,review.id);
});
test('a physical chat change updates the drawing and quote together, using the latest layout after a side question',async()=>{
 const review={...layoutReview(JSON.parse(readFileSync(new URL('./fixtures/under-stair-layout.json',import.meta.url)))),confirmed:true},ctx=context(review);
 ctx.chat.messages.push({id:'side',role:'assistant',stage:'explanation',text:'Those are worker-hours.'});
 const next=structuredClone(review.layout);next.parts[0].width=40;next.overall.width=94;
 const dependencies=deps({action:'both',recalculate:true},{edit:async current=>{assert.equal(current.parts[0].width,review.layout.parts[0].width);return {request:true,layout:next,reply:'Changed the width.'};}});
 const generate=dependencies.structured;dependencies.structured=async(schema,options)=>{const result=await generate(schema,options);return schema.shape?.chatAction?{...result,newProject:true}:result;};
 const result=await answer(input(ctx,'Make the left section 40 inches wide and update the quote.'),dependencies);
 assert.equal(result.stage,'quoted');assert.equal(result.measurementLayout.layout.parts[0].width,40);assert.equal(result.measurementLayout.confirmed,true);assert.equal(result.quote.measurementLayout.id,result.measurementLayout.id);assert.equal(result.text,'Updated the sketch and quote.');
});
test('sketch-only edits leave the stored quote untouched and do not run pricing research',async()=>{
 const review={...layoutReview(JSON.parse(readFileSync(new URL('./fixtures/under-stair-layout.json',import.meta.url)))),confirmed:true},ctx=context(review),next=structuredClone(review.layout);next.parts[0].width=40;
 const dependencies=deps({action:'sketch'},{edit:async()=>({request:true,layout:next,reply:'Changed.'})});dependencies.research=()=>{throw Error('No pricing for sketch-only edit');};
 const result=await answer(input(ctx,'Just make the left section 40 inches wide in the sketch.'),dependencies);
 assert.equal(result.quote,null);assert.equal(result.measurementLayout.layout.parts[0].width,40);assert.match(result.text,/quote is unchanged/);
});
test('ambiguous or stale targets ask a single question without touching the project',async()=>{
 for(const action of [{action:'clarify',clarification:'Which section should be wider?'},{action:'quote',materials:[{rowId:'missing',quantity:3}]}]){
 const ctx=context(),before=structuredClone(ctx.chat);const result=await answer(input(ctx,'Make that one bigger.'),deps(action));
 assert.equal(result.stage,'explanation');assert.equal(result.quote,null);assert.equal(result.questions.length,0);assert.match(result.text,/\?/);assert.deepEqual(ctx.chat,before);
 }
});
test('regeneration preserves rates, quantities and manual price/hour decisions',async()=>{
 const ctx=context();Object.assign(ctx.base.quote.materials[0],{unitPrice:82,priceOrigin:'user'});Object.assign(ctx.base.quote.labor[0],{hoursLow:10,hoursHigh:10,basis:'Hours supplied by you; not a published time comparison.'});
 const result=await answer(input(ctx,'Regenerate my quote.'),deps({action:'regenerate',recalculate:false}));
 assert.equal(result.quote.materials[0].unitPrice,82);assert.equal(result.quote.materials[0].quantity,4);assert.equal(result.quote.settings.hourlyRate,50);assert.equal(result.quote.totals.hoursLow,10);
});
test('removing work removes its material, even if the quote writer tries to retain it',async()=>{
 const ctx=context();const result=await answer(input(ctx,'Remove the paint from the quote.'),deps({action:'quote',recalculate:false,removeMaterials:['material-1']}));
 assert.deepEqual(result.quote.materials.map(r=>r.item),['Birch plywood']);
});
test('chat changes cannot reuse a WhatsApp approval, while skipped reviews stay skipped',async()=>{
 const ctx=context();const action={action:'quote',recalculate:false,settings:{marginPercent:12}};
 const reviewed=await answer(input(ctx,'Use 12% margin.',{chatQuoteNeedsApproval:true}),deps(action));
 assert.equal(reviewed.stage,'ready');assert.equal(reviewed.quote,null);assert.equal(reviewed.proposedRevision.settings.marginPercent,12);assert.ok(reviewed.approvalHours.low>0);
 ctx.base.quote.reviewSkipped=true;
 const skipped=await answer(input(ctx,'Use 12% margin.',{chatQuoteNeedsApproval:true}),deps(action));assert.equal(skipped.stage,'quoted');assert.equal(skipped.quote.reviewSkipped,true);
});
test('invalid compound edits do not apply half a sketch change',async()=>{
 const review={...layoutReview(JSON.parse(readFileSync(new URL('./fixtures/under-stair-layout.json',import.meta.url)))),confirmed:true},ctx=context(review),next=structuredClone(review.layout);next.parts[0].width=40;
 const result=await answer(input(ctx,'Resize it and change the wrong item.'),deps({action:'both',materials:[{rowId:'missing',quantity:7}]},{edit:async()=>({request:true,layout:next,reply:'Changed.'})}));
 assert.equal(result.quote,null);assert.equal(result.measurementLayout.id,review.id);
});
test('a flat worker rate replaces crew averaging for this job only',()=>{
 const ctx=context();ctx.base.quote.settings.crewRates={lead:75,helper:31};const {revision}=chatRevision(ctx.chat,ctx.base,{action:'quote',recalculate:false,settings:{hourlyRate:90}},'Use $90 per worker-hour.');assert.equal(revision.settings.hourlyRate,90);assert.equal(revision.settings.crewRates,undefined);assert.ok(ctx.base.quote.settings.crewRates);
});
test('a renamed material never inherits the old material’s manual price',()=>{
 const ctx=context();Object.assign(ctx.base.quote.materials[0],{unitPrice:82,priceOrigin:'user'});
 const {revision}=chatRevision(ctx.chat,ctx.base,{action:'quote',recalculate:true,materials:[{rowId:'material-0',item:'Oak plywood'}]},'Use oak plywood instead.');assert.equal(revision.materials[0].unitPrice,null);
});
test('a second chat correction preserves the pending review’s earlier changes',async()=>{
 const ctx=context();const first=await answer(input(ctx,'Use seven sheets.',{chatQuoteNeedsApproval:true}),deps({action:'quote',recalculate:false,materials:[{rowId:'material-0',quantity:7}]}));
 ctx.chat.messages.push({id:'ready-edit',role:'assistant',...first});
 const second=await answer(input(ctx,'Also use 12% margin.',{chatQuoteNeedsApproval:true}),deps({action:'quote',recalculate:false,settings:{marginPercent:12}}));
 assert.equal(second.stage,'ready');assert.equal(second.proposedRevision.materials[0].quantity,7);assert.equal(second.proposedRevision.materials[0].keepQuantity,true);assert.equal(second.proposedRevision.settings.marginPercent,12);
});
test('material removals survive saving and confirming a proposed revision',async()=>{
 const ctx=context();const first=await answer(input(ctx,'Remove paint.',{chatQuoteNeedsApproval:true}),deps({action:'quote',recalculate:false,removeMaterials:['material-1']}));
 ctx.chat.messages.push({id:'ready-edit',role:'assistant',...first});
 const result=await answer(input(ctx,'Confirm changes.',{revision:first.proposedRevision,generateQuote:true}),deps({action:'quote'}));
 assert.deepEqual(result.quote.materials.map(r=>r.item),['Birch plywood']);
});
test('an explicitly chosen before-tax fixed price is distinct from calculated costs',async()=>{
 const ctx=context();const result=await answer(input(ctx,'Set my fixed price to $7,100 before tax.'),deps({action:'quote',recalculate:false,fixedPrice:{amount:7100}}));
 assert.equal(result.stage,'quoted');assert.equal(result.quote.fixedPrice.amount,7100);assert.equal(result.quote.fixedPrice.reviewed,true);assert.equal(result.quote.settings.hourlyRate,50);assert.equal(result.quote.materials[0].quantity,4);
});
test('invented router quantities cannot become explicit user quantity locks',async()=>{
 const ctx=context();const action={action:'quote',recalculate:true,materials:[{rowId:'material-1',quantity:99}]};
 let captured;
 const result=await answer(input(ctx,'Use oak for the cabinet fronts.'),deps(action,{watch:(schema,opts)=>{if(schema.shape?.quote)captured=JSON.parse(opts.messages.at(-1).content).confirmedRevision;}}));
 assert.equal(result.stage,'quoted');assert.equal(captured.materials[1].keepQuantity,false);assert.equal(captured.materials[1].quantity,2);
});
test('whole-job worker-hours stay exact even when the writer splits work into more tasks',async()=>{
 const ctx=context();const writer={...structuredClone(draft),labor:[...draft.labor,{task:'Extra finishing',hoursLow:20,hoursHigh:30,basis:'Estimated.',sourceId:null,excerpt:null}]};
 const result=await answer(input(ctx,'Use exactly 10 total worker-hours for the whole job.'),deps({action:'quote',recalculate:false,totalHours:{low:10,high:10}},{writer}));
 assert.equal(result.quote.totals.hoursLow,10);assert.equal(result.quote.totals.hoursHigh,10);assert.ok(result.quote.labor.every(r=>r.basis.startsWith('Hours supplied by you')));
});
test('a whole-job hours decision survives later regeneration with a drifted task breakdown',async()=>{
 const ctx=context();ctx.base.quote.userWorkerHours={low:10,high:10};
 const writer={...structuredClone(draft),labor:[...draft.labor,{task:'Extra finishing',hoursLow:20,hoursHigh:30,basis:'Estimated.',sourceId:null,excerpt:null}]};
 const result=await answer(input(ctx,'Regenerate my quote.'),deps({action:'regenerate',recalculate:false},{writer}));
 assert.equal(result.quote.totals.hoursLow,10);assert.equal(result.quote.totals.hoursHigh,10);assert.deepEqual(result.quote.userWorkerHours,{low:10,high:10});
});
test('a new project does not inherit the old sketch or its counted worker-hours',async()=>{
 const review={...layoutReview(JSON.parse(readFileSync(new URL('./fixtures/under-stair-layout.json',import.meta.url)))),confirmed:true},ctx=context(review);
 const dependencies=deps({action:'new_project'}),generate=dependencies.structured;
 dependencies.structured=async(schema,opts)=>schema.shape?.chatAction?{chatAction:{action:'new_project'},newProject:true,responseType:'quote',summary:'A separate deck project',questions:[],estimatedHours:{low:3,high:5,basis:'New project planning.'},queries:[],urls:[],materials:[]}:generate(schema,opts);
 const result=await answer(input(ctx,'Start a separate deck project.'),dependencies);
 assert.equal(result.stage,'ready');assert.equal(result.measurementLayout,null);assert.equal(result.quote,null);assert.equal(result.approvalHours.low,3);assert.equal(result.approvalHours.high,5);
});
