import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolveRevision,applyRevision} from '../src/revision.mjs';
import {calculateQuote,emptySettings} from '../src/quote.mjs';
import {answer} from '../src/agent.mjs';
const draft={title:'Stairs',location:'Vancouver',assumptions:['Assume 36-inch stock treads.'],labor:[{task:'Fit treads',hoursLow:10,hoursHigh:20,basis:'Provisional',sourceId:null,excerpt:null}],materials:[{item:'Maple tread',quantity:null,unit:'each',unitPrice:null,currency:'unknown',sourceId:null,excerpt:null}]};
const quote=calculateQuote(draft,[]);
const chat={messages:[{id:'base',role:'assistant',stage:'quoted',quote,sources:[]}]};
const edit={messageId:'base',details:'13 treads, measured 42 inches wide.',materials:[{rowId:'material-0',quantity:13,unitPrice:90}],settings:{hourlyRate:80,overheadPerHour:10,wastePercent:5,marginPercent:20}};
test('edits use stored identity, reject invalid and superseded rows',()=>{
 assert.equal(resolveRevision(chat,edit).materials[0].item,'Maple tread');
 for(const materials of [[],[edit.materials[0],edit.materials[0]],[{...edit.materials[0],rowId:'fake'}],[{...edit.materials[0],quantity:-2}]])assert.throws(()=>resolveRevision(chat,{...edit,materials}));
 assert.throws(()=>resolveRevision(chat,{...edit,messageId:'old'}));
 assert.throws(()=>resolveRevision(chat,{...edit,settings:{...edit.settings,marginPercent:100}}));
});
test('confirmed regeneration preserves quantities and user prices, and leaves old quotes/settings unchanged',async()=>{
 let calls=0;
 const result=await answer({text:'Confirm',chat,selected:[],settings:emptySettings,revision:edit},{
  structured:async()=>++calls===1 ? {responseType:'quote',questions:[],summary:'13 maple treads',queries:[],urls:[],materials:[]} : {reply:'Updated',questions:[],quote:structuredClone(draft)},
  research:async()=>({sources:[],errors:[]}),decide:async()=>({answers:{needsReview:true}}),
 });
 assert.equal(result.stage,'quoted');
 assert.equal(result.quote.materials[0].quantity,13);
 assert.equal(result.quote.materials[0].unitPrice,90);
 assert.equal(result.quote.materials[0].priceOrigin,'user');
 assert.match(result.quote.materials[0].evidenceStatus,/not web-verified/);
 assert.equal(result.quote.totals.priceLow,null,'incomplete staircase scope cannot be a customer total');
 assert.equal(result.quote.budget.low,2660.63);
 assert.equal(quote.materials[0].quantity,null);
 assert.equal(emptySettings.hourlyRate,null);
});
test('omitted edited materials are retained and changed specifications lose old supplier evidence',()=>{
 const base=structuredClone(quote);
 Object.assign(base.materials[0],{sourceId:'old',offerId:'old',unitPrice:20});
 const revision=resolveRevision(chat,{...edit,materials:[{...edit.materials[0],item:'Oak tread'}]});
 const output=applyRevision({...structuredClone(draft),materials:[]},revision,base);
 assert.equal(output.materials[0].item,'Oak tread');
 assert.equal(output.materials[0].quantity,13);
 assert.equal(output.materials[0].sourceId,null);
});
test('ambiguous chat corrections ask one short question without regenerating',async()=>{
 let calls=0;
 const result=await answer({text:'13 treads is right. Update the quote.',chat,selected:[],settings:emptySettings},{structured:async schema=>schema.shape?.action?Promise.reject(Error('The quick router is offline')):++calls===1?{responseType:'quote',questions:[],summary:'13 treads',queries:[],urls:[],materials:[]}:{reply:'Updated',questions:[],quote:structuredClone(draft)},research:async()=>({sources:[],errors:[]}),decide:async()=>({answers:{needsReview:true}})});
 assert.equal(result.stage,'explanation');
 assert.equal(result.quote,null);
 assert.equal(calls,1);
 assert.equal(result.text,'What would you like me to change?');
});

test('changed dimensions recalculate unlocked quantities and preserve explicit locks',()=>{
 const revision=resolveRevision(chat,{...edit,recalculate:true});
 const updated=structuredClone(draft);updated.materials[0].quantity=8;
 assert.equal(applyRevision(updated,revision,quote).materials[0].quantity,8);
 const locked=resolveRevision(chat,{...edit,recalculate:true,materials:[{...edit.materials[0],keepQuantity:true}]});
 assert.equal(applyRevision(structuredClone(updated),locked,quote).materials[0].quantity,13);
 const omitted=applyRevision({...structuredClone(draft),materials:[]},revision,quote);
 assert.equal(omitted.materials[0].quantity,null);
});
test('flexible scope can remove obsolete materials, while direct edits retain them',()=>{
 const flexible=resolveRevision(chat,{...edit,flexibleScope:true,recalculate:true});
 assert.equal(applyRevision({...structuredClone(draft),materials:[]},flexible,quote).materials.length,0);
 const fixed=resolveRevision(chat,edit);
 assert.equal(applyRevision({...structuredClone(draft),materials:[]},fixed,quote).materials.length,1);
});
test('user hours override model hours and remove published-source claims',()=>{
 const revision=resolveRevision(chat,{...edit,labor:[{rowId:'labor-0',hoursLow:4,hoursHigh:6}]});
 const updated=applyRevision(structuredClone(draft),revision,quote);
 assert.equal(updated.labor[0].hoursHigh,6);
 assert.equal(updated.labor[0].sourceId,null);
 assert.match(updated.labor[0].basis,/supplied by you/);
 assert.throws(()=>resolveRevision(chat,{...edit,labor:[{rowId:'labor-0',hoursLow:8,hoursHigh:6}]}));
});
