import {test} from 'node:test';
import assert from 'node:assert/strict';
import {answer} from '../src/agent.mjs';
import {calculateQuote} from '../src/quote.mjs';
import {showTopic, listingReply} from '../src/quote-chat.mjs';
import {quoteTable} from '../public/quote-table.js';
import {priceSummary} from '../public/price-summary.js';

const settings={hourlyRate:75,overheadPerHour:15,wastePercent:10,marginPercent:20,weeklyMinimum:null};
const offer={id:'src',url:'https://shop.example/cedar',title:'Cedar',fetchedAt:new Date().toISOString(),text:'Cedar 2x6 CAD $20.00',offers:[]};
const row=(item,quantity,unitPrice)=>({item,quantity,unit:'each',unitPrice,currency:'CAD',sourceId:null,excerpt:null,allowance:null});
const draft={title:'Cedar gate',location:'Sampletown, BC',assumptions:['Western red cedar.'],materials:[row('Cedar boards',10,40),row('Stain',2,60)],labor:[{task:'Build the gate',hoursLow:20,hoursHigh:20,basis:'Estimated worker-hours.',sourceId:null,excerpt:null},{task:'Install',hoursLow:4,hoursHigh:4,basis:'Estimated worker-hours.',sourceId:null,excerpt:null}]};
function context(){
 const quote=calculateQuote(structuredClone(draft),[],settings,[{item:'Cedar boards',unitPrice:40},{item:'Stain',unitPrice:60}]);
 const base={id:'base',role:'assistant',stage:'quoted',quote,sources:[],createdAt:new Date().toISOString()};
 return {base,chat:{id:'c',messages:[{id:'u1',role:'user',text:'Quote a gate.'},base]}};
}
const never=()=>{throw Error('The full pipeline must not run');};
function deps(route,watch){return {structured:async(schema,options)=>{watch?.(schema,options);if(schema.shape?.action)return route;throw Error('Unexpected generation');},research:never,decide:never};}
const input=(ctx,text,extra={})=>({text,chat:ctx.chat,selected:[],settings,store:{},...extra});
const price=q=>priceSummary(q,q.fixedPrice).amount;

test('the quote table adds up to the price, with profit as what is left',()=>{
 const {quote}=context().base;const t=quoteTable(quote);
 const get=label=>t.rows.find(r=>r.label===label)?.amount??0;
 const costs=['Labour','Shop overhead','Materials','Waste','Material taxes paid'].reduce((n,l)=>n+get(l),0);
 assert.ok(t.price>0);assert.ok(Math.abs(costs+get('Profit')-t.price)<0.01);
 assert.equal(get('Labour'),24*75);assert.equal(get('Shop overhead'),24*15);
});

test('"put profit at 10%" re-prices from the saved quote with no research, rewrite or review',async()=>{
 const ctx=context(),before=structuredClone(ctx.chat),was=price(ctx.base.quote);
 const result=await answer(input(ctx,'put profit at 10%'),deps({action:'quote',settings:{marginPercent:10}}));
 assert.equal(result.stage,'quoted');assert.equal(result.chatUpdated,true);
 assert.equal(result.quote.settings.marginPercent,10);assert.ok(price(result.quote)<was);
 assert.match(result.text,/Profit is now 10%\./);assert.match(result.text,/Price before tax: \$[\d,]+ \(was \$[\d,]+\)/);
 const profit=quoteTable(result.quote).rows.find(r=>r.label==='Profit');assert.ok(Math.abs(profit.amount/price(result.quote)-0.1)<0.01);
 assert.deepEqual(ctx.chat,before);
});

test('rates, hours and prices can each be changed in chat',async()=>{
 const ctx=context();
 let result=await answer(input(ctx,'make the labour rate $60 an hour'),deps({action:'quote',settings:{hourlyRate:60}}));
 assert.equal(result.quote.settings.hourlyRate,60);assert.equal(quoteTable(result.quote).rows[0].amount,24*60);
 result=await answer(input(ctx,'make cedar $55 each'),deps({action:'quote',materials:[{rowId:'material-0',unitPrice:55}]}));
 assert.equal(result.quote.materials[0].unitPrice,55);assert.match(result.text,/Cedar boards is now \$55\.00 each/);
 result=await answer(input(ctx,'the install should take 8 hours'),deps({action:'quote',labor:[{rowId:'labor-1',hoursLow:8,hoursHigh:8}]}));
 assert.equal(result.quote.totals.hoursLow,28);
 result=await answer(input(ctx,'the whole job is 30 hours'),deps({action:'quote',totalHours:{low:30,high:30}}));
 assert.equal(result.quote.totals.hoursLow,30);assert.equal(result.quote.userWorkerHours.low,30);
 result=await answer(input(ctx,'remove the stain'),deps({action:'quote',removeMaterials:['material-1']}));
 assert.deepEqual(result.quote.materials.map(r=>r.item),['Cedar boards']);assert.match(result.text,/Removed Stain/);
 result=await answer(input(ctx,'make the price $9000 before tax'),deps({action:'quote',fixedPrice:{amount:9000}}));
 assert.equal(result.quote.fixedPrice.amount,9000);assert.equal(price(result.quote),9000);
});

test('an edit keeps old supplier prices usable instead of marking them out of date',async()=>{
 const old=new Date(Date.now()-5*86400000).toISOString();
 const source={...offer,id:'old',fetchedAt:old,text:'Cedar boards CAD $40.00',offers:[{id:'o1',name:'Cedar boards',price:40,currency:'CAD',url:'https://shop.example/cedar',availability:'InStock'}]};
 const ctx=context();Object.assign(ctx.base.quote.materials[0],{priceOrigin:'supplier',priceCheckedAt:old});
 ctx.base.createdAt=old;ctx.base.sources=[source];
 const result=await answer(input(ctx,'put profit at 15%',{store:{hydrateSources:async x=>x}}),deps({action:'quote',settings:{marginPercent:15}}));
 assert.equal(result.quote.settings.marginPercent,15);assert.ok(price(result.quote)>0);
 assert.ok(result.quote.materials.every(r=>!r.stale));
});

test('a what-if question shows the new price and changes nothing',async()=>{
 const ctx=context(),was=price(ctx.base.quote);
 const result=await answer(input(ctx,'what would the price be with 10% profit?'),deps({action:'question',whatIf:{marginPercent:10}}));
 assert.equal(result.quote,null);assert.match(result.text,/^If profit were 10%, the price before tax would be \$[\d,]+/);assert.match(result.text,/Nothing has changed/);
 assert.ok(result.text.includes(new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD',maximumFractionDigits:0}).format(was)));
});

test('questions the quote answers get a short reply, and ones that need research go to the full agent',async()=>{
 const ctx=context();
 const asked=await answer(input(ctx,'why is there a stain?'),deps({action:'question',reply:'It protects the cedar outdoors.'}));
 assert.equal(asked.text,'It protects the cedar outdoors.');assert.equal(asked.quote,null);
 await assert.rejects(()=>answer(input(ctx,'what would oak cost?'),deps({action:'question',needsResearch:true})),/Unexpected generation|full pipeline/);
});

test('scope changes and refreshes are not handled by the fast path',async()=>{
 const ctx=context();
 await assert.rejects(()=>answer(input(ctx,'make it oak'),deps({action:'quote',recalculate:true})),/Unexpected generation|full pipeline/);
 await assert.rejects(()=>answer(input(ctx,'Refresh the supplier prices'),deps({action:'regenerate'})),/Unexpected generation|full pipeline/);
});

test('the bubbles and plain requests list the answer from the saved quote without the model',async()=>{
 const ctx=context();
 const call=()=>{throw Error('no model');};
 const materials=await answer(input(ctx,'Show the materials'),{structured:call,research:never});
 assert.equal(materials.listing.title,'Materials');assert.deepEqual(materials.listing.head,['Material','Amount','Price each','Total']);assert.equal(materials.listing.rows[0].cells[0],'Cedar boards');assert.match(materials.listing.rows[0].cells.slice(1,4).join(' | '),/10.*\$40\.00.*\$400/);assert.equal(materials.quote,null);
 const hours=await answer(input(ctx,'show the hours'),{structured:call,research:never});
 assert.deepEqual(hours.listing.groups[0].items.map(i=>i.name),['Build the gate','Install']);assert.match(hours.listing.foot,/24 h in total × \$75\/h = \$1,800/);
 for(const [text,topic] of [['Where do the prices come from?','sources'],['What did you assume?','assumptions'],['What should I double-check?','checks'],['what are the materials','materials'],['list the work hours','hours'],['make labour 24 hours',null],['show me oak instead',null]])assert.equal(showTopic(text),topic,text);
 assert.equal((await answer(input(ctx,'Where do the prices come from?'),{structured:call,research:never})).listing.groups[0].title,'Each price');
 const looked=listingReply('checks',{settings,labor:[],totals:{materialsComplete:false,knownMaterials:0},materials:[{id:'p',item:'All-birch plywood, 18mm B/BB, 4 x 8 ft sheet'}],checks:[{rowId:'p',problem:'The sheets may not give the listed cabinet pieces.',suggestion:'Check the sheet size against the cut list.'}],accuracy:{issues:[{code:'quantities',message:'6 material quantities still need measured calculations or confirmation.'},{code:'destination',message:'Add the delivery postal code.'},{code:'structure-material',message:'A new staircase needs structural materials, including stringers.'}]}}).listing;
 assert.equal(looked.groups[0].title,'Before you buy');
 assert.equal(looked.groups[0].items[0].name,'18 mm plywood');
 assert.match(looked.groups[0].items[0].text,/cabinet pieces/);assert.doesNotMatch(looked.groups[0].items[0].text,/cut list/);
 assert.match(looked.groups[0].items.at(-1).text,/stringers/);
 assert.equal(looked.groups[1].title,'Still to fill in');
 assert.deepEqual(looked.groups[1].items.map(i=>i.text),['6 amounts are still a guess.','Add the postal code.']);
});

test('with WhatsApp review on, price changes are instant but changed hours still need approval',async()=>{
 const ctx=context();
 const rate=await answer(input(ctx,'use 12% profit',{chatQuoteNeedsApproval:true}),deps({action:'quote',settings:{marginPercent:12}}));
 assert.equal(rate.stage,'quoted');
 await assert.rejects(()=>answer(input(ctx,'make it 30 hours',{chatQuoteNeedsApproval:true}),deps({action:'quote',totalHours:{low:30,high:30}})),/Unexpected generation|full pipeline/);
});

test('a number the person never typed is not applied',async()=>{
 const ctx=context();
 const result=await answer(input(ctx,'lower the profit a bit'),deps({action:'quote',settings:{marginPercent:5}}));
 assert.ok(result.stage==='explanation'||result.quote?.settings.marginPercent===20);
});
