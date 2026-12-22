import { overheadCost } from "../public/crew-costs.js";
import {z} from 'zod';
import {round} from './quote.mjs';
const money=n=>new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD',maximumFractionDigits:0}).format(n);
const span=(a,b)=>a===b?money(a):money(a)+'–'+money(b);
const numberSpan=(a,b)=>a===b?String(a):a+'–'+b;
export function costQuestion(text){
 if(/\b(?:change|instead|replace|increase|decrease|different|double|larger|smaller|new project)\b/i.test(text))return null;
 // A question that introduces another job ("build a deck", "a new staircase") is not about the current quote.
 if(/\b(?:build|rebuild|install|renovate|another|new)\b/i.test(text))return null;
 if(/\b(?:a|an)\s+(?!(?:rough|ballpark|estimated?|total|quick|price|cost|full|final|breakdown|number|figure|range|good|better|general|overall|approximate|realistic|proper)\b)[a-z]/i.test(text))return null;
 const asks=/\b(?:give|estimate|estimated|cost|price|total|how much|ballpark|rough)\b/i.test(text);
 if(!asks)return null;
 const whole=/\b(?:whole|entire|full|overall)\b/i.test(text);
 if(!whole && /\b(?:labou?r|materials?|overhead|profit|margin|waste)\b/i.test(text)){
  if(!/\b(?:cost|price|total|how much|estimate|estimated|breakdown)\b/i.test(text))return null;
  return /\blabou?r\b/i.test(text)?'labor':/\bmaterials?\b/i.test(text)?'materials':/\boverhead\b/i.test(text)?'overhead':/\b(?:profit|margin)\b/i.test(text)?'profit':'waste';
 }
 if(/\b(?:where|why|sources?|cheaper|expensive|verified|supplier|paint|glue|screw|board|sheet|primer)\b/i.test(text) && !whole)return null;
 return whole || /\btotal\b/i.test(text) || /\b(?:give|provide|what|how much)\b[^?!.]*\b(?:cost|price|estimate|estimated)\b/i.test(text)?'total':null;
}
const range=(max=1e5)=>z.object({low:z.number().finite().nonnegative().max(max),high:z.number().finite().nonnegative().max(max)}).strict().refine(r=>r.high>=r.low);
export function planningSchema(quote){
 const ids=quote.materials.map(r=>r.id);
 return z.object({
  canEstimate:z.boolean(),scope:z.string(),question:z.string().nullable(),
  materials:z.array(z.object({rowId:z.string(),quantity:range(),unitPrice:range(),basis:z.string()}).strict()).max(40),
  hours:range(5000).nullable(),business:z.object({hourlyRate:range(),overheadPerHour:range(),wastePercent:range(100),marginPercent:range(60)}).strict().nullable(),
  assumptions:z.array(z.string()),
 }).strict().superRefine((data,ctx)=>{
  if(data.canEstimate && (!data.business || data.materials.length!==ids.length || new Set(data.materials.map(r=>r.rowId)).size!==ids.length || data.materials.some(r=>!ids.includes(r.rowId))))ctx.addIssue({code:'custom',message:'A planning estimate requires every existing material row once, with its exact rowId, and all business rate ranges.'});
  if(data.canEstimate && quote.totals.hoursLow==null && !data.hours)ctx.addIssue({code:'custom',message:'The draft has no worker-hours, so provide an hours range.'});
  if(!data.canEstimate && !data.question?.trim())ctx.addIssue({code:'custom',message:'Ask one essential question if an estimate is not defensible.'});
 });
}
const clip=(text,max)=>{text=String(text??'').replace(/\s+/g,' ').trim();return text.length>max?text.slice(0,max-1).replace(/\s+\S*$/,'')+'…':text;};
const fixed=(value,estimate)=>value!==null && value!==undefined?{low:value,high:value}:estimate;
export function calculatePlanningEstimate(message,input){
 const q=message.quote;const data=planningSchema(q).parse(input);
 if(!data.canEstimate)return null;
 const b=data.business;
 const rates={hourlyRate:fixed(q.settings.hourlyRate,q.budget?.hourlyRateLow!=null?{low:q.budget.hourlyRateLow,high:q.budget.hourlyRateHigh}:b.hourlyRate),overheadPerHour:fixed(q.settings.overheadPerHour,b.overheadPerHour),wastePercent:fixed(q.settings.wastePercent,b.wastePercent),marginPercent:fixed(q.settings.marginPercent,b.marginPercent)};
 const estimatedSettings=Object.keys(rates).filter(k=>q.settings[k]===null);
 const materials=q.materials.filter(r=>r.matchStatus!=='alternative').map(row=>{
  const estimate=data.materials.find(r=>r.rowId===row.id);
  const quantity=row.quantity>0?{low:row.quantity,high:row.quantity}:estimate.quantity;
  const unitPrice=row.unitPrice!==null && !row.stale?{low:row.unitPrice,high:row.unitPrice}:row.allowance?{low:row.allowance.low,high:row.allowance.high}:estimate.unitPrice;
  return {rowId:row.id,item:row.item,unit:row.unit,quantity,unitPrice,low:round(quantity.low*unitPrice.low),high:round(quantity.high*unitPrice.high),estimatedQuantity:!(row.quantity>0)||Boolean(row.quantityEstimated),estimatedPrice:row.unitPrice===null||row.stale,basis:clip(estimate.basis,300)};
 });
 const hours=q.totals.hoursLow!=null?{low:q.totals.hoursLow,high:q.totals.hoursHigh??q.totals.hoursLow}:data.hours;
 const mid=r=>(r.low+r.high)/2;
 const totals=pick=>{
  const material=round(materials.reduce((total,row)=>total+pick(row.quantity)*pick(row.unitPrice),0));
  const h=pick(hours);
  const labor=round(h*pick(rates.hourlyRate)),waste=round(material*pick(rates.wastePercent)/100);
  const overhead=round(overheadCost(q.settings,h,labor,material,waste)??(Object.hasOwn(q.settings,"overheadPercent")?0:h*pick(rates.overheadPerHour)));
  const base=round(material+labor+overhead+waste),total=round(base/(1-pick(rates.marginPercent)/100));
  return {material,labor,overhead,waste,total,profit:round(total-base)};
 };
 const lo=totals(r=>r.low),hi=totals(r=>r.high),likelyTotals=totals(mid);
 const both=key=>({low:lo[key],high:hi[key],likely:likelyTotals[key]});
 const total=both('total'),materialCost=both('material'),labor=both('labor'),overhead=both('overhead'),waste=both('waste'),profit=both('profit');
 return {quoteId:message.id,scope:clip(data.scope,180),total,materials:materialCost,materialRows:materials,labor,overhead,waste,profit,hours,rates,estimatedSettings,assumptions:data.assumptions.map(a=>clip(a,220)).filter(Boolean).slice(0,8),exclusions:['Tax','delivery',...(Object.hasOwn(q.settings,'overheadPercent') && q.settings.overheadPercent===null?['company overhead']:[])],kind:'planning',createdAt:new Date().toISOString()};
}
export function estimateReply(estimate,component='total'){
 const amount=component==='total'?estimate.total:estimate[component];
 const label={total:'the whole project',labor:'labour',materials:'materials',overhead:'overhead',profit:'profit',waste:'material waste'}[component];
 if(estimate.kind==='draft')return `${span(amount.low,amount.high)} CAD for ${label}, based on the saved draft. Tax and delivery are excluded.${estimate.exclusions?.includes("company overhead")?" Overhead contribution still needs choosing.":""}`;
 const step=amount.high<500?10:50;
 const low=Math.floor(amount.low/step)*step,high=Math.ceil(amount.high/step)*step;
 const likely=amount.likely==null?null:Math.round(amount.likely/step)*step;
 const detail=component==='total'?` Includes materials, ${numberSpan(estimate.hours.low,estimate.hours.high)} worker-hours, ${estimate.exclusions?.includes('company overhead')?'waste and profit. Overhead contribution still needs choosing':'overhead, waste and profit' }.`:component==='labor'?` Based on ${numberSpan(estimate.hours.low,estimate.hours.high)} worker-hours at ${span(estimate.rates.hourlyRate.low,estimate.rates.hourlyRate.high)}/hour.`:'';
 const lead=likely===null||low===high?`About ${span(low,high)} CAD for ${label}`:`Most likely about ${money(likely)} CAD for ${label} (range ${span(low,high)})`;
 return `${lead}, before tax and delivery.${detail}\n${estimate.estimatedSettings?.length?'Some prices and business costs are my best guess for now. Save your costs in Business costs and I’ll tighten this up.':'A few prices are still estimates; open the breakdown to see which ones.'}`;
}
export async function answerCostQuestion({text,message,chat,generate,onProgress}){
 const component=costQuestion(text);if(!component)return null;
 const q=message.quote;
 if(q.totals.priceLow!==null){
  const estimate={quoteId:message.id,kind:'draft',scope:q.title,total:{low:q.totals.priceLow,high:q.totals.priceHigh},materials:{low:q.totals.knownMaterials,high:q.totals.knownMaterials},labor:{low:q.totals.laborLow,high:q.totals.laborHigh},overhead:{low:q.totals.overheadLow,high:q.totals.overheadHigh},waste:{low:q.totals.waste,high:q.totals.waste}};
  estimate.profit={low:round(estimate.total.low*q.settings.marginPercent/100),high:round(estimate.total.high*q.settings.marginPercent/100)};
  return {stage:'explanation',text:estimateReply(estimate,component),quote:null,questions:[],sources:[],researchErrors:[],projectEstimate:estimate};
 }
 const cached=chat.messages.findLast(m=>m.projectEstimate?.quoteId===message.id && m.projectEstimate.kind==='planning')?.projectEstimate;
 if(cached)return {stage:'explanation',text:estimateReply(cached,component),quote:null,questions:[],sources:[],researchErrors:[],projectEstimate:cached};
 onProgress('Working out a total for the whole project');
 const schema=planningSchema(q);
 const output=schema.parse(await generate(schema,{
  maxOutputTokens:4500,
  system:'Prepare a conditional carpentry planning estimate, not a confirmed customer quote. Use the CURRENT full project and existing material list only; do not add furniture or decorations seen in a reference photo. Never claim that a photo establishes dimensions or wood species. Use existing job assumptions, quantities, material price allowances and worker-hours (hours:null when the project already has worker-hours; otherwise give a provisional worker-hours range); do not multiply worker-hours by crew size again. The user is asking for an approximate total, so unknown prices and quantities may receive defensible broad ESTIMATED ranges with a short basis, not invented supplier prices. Existing known quantities, prices and company settings will be preserved by code. Include every current material row exactly once, using its rowId. Write scope, basis and assumptions for a homeowner or carpenter in plain English: short sentences under 20 words, at most 5 assumptions, only facts that change the price (size, slat count, finish, rates). Never mention rowIds, row numbers, code, schema or field names, and never restate these instructions (for example how waste is handled) as assumptions. Quantity is the number of purchase units; include NO extra waste in quantities because code adds it separately. Supply broad planning business-cost ranges for missing hourlyRate, overheadPerHour (CAD per worker-hour), wastePercent and profit marginPercent. These are assumptions, not actual company settings or researched market rates. Code computes all totals. If project size is assumed, explicitly carry that assumption. Ask one essential question only if no defensible conditional estimate can be made. Do not return another full quote, generic refusal or a promise of a number. All material rows and rate ranges must be nonnegative with high >= low.',
  messages:[{role:'user',content:JSON.stringify({request:text,project:{title:q.title,location:q.location,assumptions:q.assumptions,hours:q.totals.hoursLow===null?null:{low:q.totals.hoursLow,high:q.totals.hoursHigh},planningHourlyRate:q.budget?{low:q.budget.hourlyRateLow,high:q.budget.hourlyRateHigh}:null,settings:q.settings,materials:q.materials.map(r=>({rowId:r.id,item:r.item,quantity:r.quantity,unit:r.unit,unitPrice:r.unitPrice,allowance:r.allowance,stale:r.stale})),labor:q.labor}})}],
 }));
 if(!output.canEstimate){const question=clip(output.question,180);return {stage:'clarify',text:question,questions:[{label:clip(question,90),placeholder:'An approximate answer is fine',options:[]}],summary:q.title,quote:null,sources:[],researchErrors:[]};}
 const estimate=calculatePlanningEstimate(message,output);
 return {stage:'explanation',text:estimateReply(estimate,component),quote:null,questions:[],sources:[],researchErrors:[],projectEstimate:estimate};
}
