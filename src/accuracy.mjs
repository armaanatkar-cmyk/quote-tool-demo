import { createHash } from "node:crypto";
import { z } from 'zod';
import { isStairwork } from '../public/job-kind.js';
const positive = z.number().finite().positive().max(1e6).nullable().default(null);
const cost = z.number().finite().nonnegative().max(1e7).nullable().default(null);
export const quantityPlanSchema = z.object({
 item: z.string().min(1).max(160),
 method: z.enum(['count','coverage','cut','fasteners']),
 required: positive, perPack: positive, stockLength: positive, cutLength: positive,
 stockWidth: positive, cutWidth: positive, kerf: z.number().finite().nonnegative().max(10).default(0),
 measured: z.boolean().default(false), reference: z.string().max(300).default(''),
}).strict();
export const accuracySchema = z.object({
 answered:z.array(z.string().max(40)).max(30).default([]),
 stair: z.object({
  scope: z.enum(['unknown','new_structure','tread_replacement']).default('unknown'),
  widthIn: positive, totalRiseIn: positive, risers: positive, treads: positive, treadDepthIn: positive,
  layout: z.enum(['unknown','straight','landing','winding']).default('unknown'), landings: cost,
  railing: z.enum(['unknown','included','excluded','customer_supplied']).default('unknown'),
  demolition: z.enum(['unknown','included','excluded']).default('unknown'),
  species: z.enum(['unknown','red_oak','white_oak','other']).default('unknown'),
  measured: z.boolean().default(false),
 }).strict().prefault({}),
 procurement: z.object({
  bcTaxMode:z.enum(['installed','goods','custom']).default('installed'),
  gstRegistration:z.enum(['unknown','registered','not_registered']).default('unknown'),
  materialPricesIncludePst:z.boolean().default(false),
  postalCode: z.string().trim().max(12).default(''),
  deliveryLow: cost, deliveryHigh: cost, deliveryConfirmed: z.boolean().default(false),
  taxPercent: z.number().finite().nonnegative().max(100).nullable().default(null),
  taxConfirmed: z.boolean().default(false),
  availabilityConfirmed: z.boolean().default(false),
  verifiedFor: z.string().max(64).default(''), reference: z.string().trim().max(400).default(''), checkedAt: z.string().max(30).default(''),
 }).strict().prefault({}),
 quantityPlans: z.array(quantityPlanSchema).max(40).default([]),
}).strict().superRefine((v,ctx)=>{
 const p=v.procurement;
 if(p.deliveryLow!==null && p.deliveryHigh!==null && p.deliveryHigh<p.deliveryLow)ctx.addIssue({code:'custom',path:['procurement','deliveryHigh'],message:'Delivery high must cover low.'});
 for(const k of ['risers','treads','landings'])if(v.stair[k]!==null && !Number.isInteger(v.stair[k]))ctx.addIssue({code:'custom',path:['stair',k],message:'Use a whole count.'});
 if(new Set(v.quantityPlans.map(p=>p.item.toLowerCase())).size!==v.quantityPlans.length)ctx.addIssue({code:'custom',path:['quantityPlans'],message:'One quantity plan per item.'});
});
export function quantityFromPlan(plan) {
 const p=quantityPlanSchema.parse(plan);
 if(!(p.required>0))return {quantity:null,reason:'Required amount is missing.'};
 let quantity, formula;
 if(p.method==='cut') {
  if(!(p.stockLength>0 && p.cutLength>0 && p.stockWidth>0 && p.cutWidth>0))return {quantity:null,reason:'Enter stock and cut length and width in the same units.'};
  const along=Math.floor((p.stockLength+p.kerf)/(p.cutLength+p.kerf));
  const across=Math.floor((p.stockWidth+p.kerf)/(p.cutWidth+p.kerf));
  if(!along || !across)return {quantity:null,reason:'The required piece does not fit the selected stock.'};
  quantity=Math.ceil(p.required/(along*across));
  formula=`${p.required} pieces ÷ (${along} along × ${across} across) = ${quantity} boards, rounded up; kerf ${p.kerf}.`;
 } else {
  if(!(p.perPack>0))return {quantity:null,reason:'Enter the verified coverage or count per purchase pack.'};
  quantity=Math.ceil(p.required/p.perPack);
  formula=`${p.required} required ÷ ${p.perPack} per purchase unit = ${quantity}, rounded up.`;
 }
 if(!Number.isFinite(quantity) || quantity>1e5)return {quantity:null,reason:'Calculated quantity exceeds the supported range; check the units.'};
 return {quantity,formula,confirmed:p.measured && p.reference.trim().length>0};
}
export function applyQuantityPlans(draft, input) {
 if(!input)return draft;
 const a=accuracySchema.parse(input);
 return {...draft,accuracyInput:a,materials:draft.materials.map(row=>{
  const plan=a.quantityPlans.find(p=>p.item===row.item);
  if(!plan){
   const s=a.stair;
   const n=/stair tread/i.test(row.item)?s.treads:/stair riser/i.test(row.item)?s.risers:null;
   if(n && /^(each|pieces?)$/i.test(row.unit))return {...row,quantity:n,quantityEstimated:!s.measured,quantityBasis:`${n} separate ${/tread/i.test(row.item)?'treads':'risers'} from ${s.measured?'confirmed site count':'unconfirmed count'}; one per purchase unit.`};
   if(/osmo.*2k|2k.*wood oil/i.test(row.item) && s.widthIn && s.treadDepthIn && s.treads && s.totalRiseIn){
    const litres=/375\s*m[lL]/.test(row.item)?.375:/350\s*m[lL]/.test(row.item)?.35:/\b1\s*[lL]\b/.test(row.item)?1:null;
    if(litres){
     const area=(s.widthIn*s.treadDepthIn*s.treads+s.widthIn*s.totalRiseIn)/144;
     return {...row,quantity:Math.ceil(area/(430*litres)),quantityEstimated:true,quantityBasis:`Minimum measured tread-top and riser-face area ${area.toFixed(2)} sq ft ÷ ${430*litres} sq ft per container, rounded up, one matte coat. Add exposed edges, landings and rails before confirming. Coverage: https://osmo.ca/product/2k-wood-oil/ (430–540 sq ft/L); conservative 430 used.`};
    }
   }
   return {...row,quantityEstimated:true};
  }
  const result=quantityFromPlan(plan);
  return {...row,quantity:result.quantity,quantityEstimated:!result.confirmed,
   quantityBasis:result.formula ? `${result.formula} Basis: ${plan.reference || 'unconfirmed inputs'}.` : result.reason};
 })};
}
export function procurementFingerprint(materials) {
 const rows=materials.filter(r=>r.matchStatus!=='alternative').map(r=>[r.item,r.unit,r.quantity,r.offerId??null]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])));
 return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}
export function assessAccuracy(q) {
 const a=accuracySchema.parse(q.accuracyInput??{}), s=a.stair, p=a.procurement;
 const issues=[];
 const add=(code,message)=>issues.push({code,message});
 const stair=isStairwork(q.title);
 const mat=q.materials.filter(r=>r.matchStatus!=='alternative');
 const has=re=>mat.some(r=>re.test(r.item));
 const labor=re=>(q.labor??[]).some(r=>re.test(r.task));
 if(stair){
  if(s.scope==='unknown')add('scope','Confirm new stair structure versus replacing existing treads.');
  if(!s.measured || !s.widthIn || !s.totalRiseIn || !s.risers || !s.treads || !s.treadDepthIn)add('measurements','Confirm measured width, total rise, riser count, tread count and tread depth.');
  if(s.layout==='unknown' || s.landings===null)add('layout','Confirm the layout and number of landings.');
  if(s.species==='unknown')add('species','Confirm red oak, white oak or another material.');
  if(s.railing==='unknown')add('railing-scope','Confirm whether railing is supplied, excluded or customer supplied.');
  if(s.demolition==='unknown')add('demolition-scope','Confirm whether demolition and disposal are included.');
  const newBuild=s.scope==='new_structure' || (s.scope==='unknown' && /whole new|new staircase|rebuild/i.test([q.title,...(q.assumptions??[])].join(' ')));
  if(newBuild && !has(/stringer|carriage|structural stair/i))add('structure-material','A new staircase needs structural materials, including stringers.');
  if(newBuild && !labor(/(?:build|cut|install|frame|fit).*?(?:stringer|structure|framing)|(?:stringer|framing).*?(?:build|cut|install|fit)/i))add('structure-labor','Include labour to build and fit the stair structure.');
  if((s.railing==='included' || labor(/handrail|balustrade|railing|newel/i)) && s.railing!=='customer_supplied' && !has(/handrail|baluster|spindle|newel|railing/i))add('railing-material','Railing installation is included but railing materials are missing.');
  if(s.railing==='excluded' && labor(/handrail|balustrade|railing|newel/i))add('railing-conflict','Railing is excluded but railing labour is still charged.');
  if(s.demolition==='included' && !labor(/remov|demoli|dispos/i))add('demolition-labor','Include demolition and disposal labour.');
  for(const [re,n,label] of [[/stair tread/i,s.treads,'tread'],[/stair riser/i,s.risers,'riser']]){
   const r=mat.find(r=>re.test(r.item));
   if(r && n && r.quantity!==n && /^(each|piece|pieces)$/i.test(r.unit))add(`${label}-count`,`The ${label} quantity does not match the confirmed count.`);
  }
 }
 if(q.settings && Object.values(q.settings).some(v=>v===null))add('business-costs','Complete labour rate, overhead, waste and margin settings.');
 const unplanned=mat.filter(r=>r.quantityEstimated || !(r.quantity>0));
 if(unplanned.length)add('quantities',`${unplanned.length} material quantities still need measured calculations or confirmation.`);
 if(mat.some(r=>r.unitPrice===null || r.stale || (r.priceOrigin==='supplier' && r.priceCheckedAt && Date.now()-Date.parse(r.priceCheckedAt)>(r.priceMaxAgeMs??86400000))))add('prices','Some exact supplier prices are missing or out of date.');
 if((q.labor??[]).some(r=>!r.sourceId && !r.calibrated && !String(r.basis??'').startsWith('Hours supplied by you')))add('labor','Some labour hours are uncalibrated estimates; compare them with completed jobs.');
 if(mat.some(r=>r.priceOrigin==='user'||r.priceOrigin==='learned'))add('user-prices','User-entered material prices need supplier evidence before a customer quote.');
 if(mat.some(r=>/osmo.*2k|2k.*wood oil/i.test(r.item)) && (q.labor??[]).some(r=>/finish|oil|coat/i.test(r.task) && /building up|multiple coats|two coats|clear coats/i.test(r.basis??'')))add('finish-schedule','Selected Osmo 2K matte finish uses one coat; labour describes multiple coats.');
 if(!p.postalCode)add('destination','Add the delivery postal code.');
 const dated=p.checkedAt && Number.isFinite(Date.parse(p.checkedAt)) && Date.now()-Date.parse(p.checkedAt)>=0 && Date.now()-Date.parse(p.checkedAt)<86400000;
 const evidence=Boolean(p.reference && dated && p.verifiedFor===procurementFingerprint(mat));
 if(p.reference && p.verifiedFor!==procurementFingerprint(mat))add('supplier-scope','Supplier confirmations must match the current products and quantities; reconfirm after changes.');
 if(!p.deliveryConfirmed || p.deliveryLow===null || p.deliveryHigh===null || !evidence)add('delivery','Confirm freight or pickup cost with a dated supplier reference.');
 if(!p.availabilityConfirmed || !evidence)add('availability','Confirm the selected products are available for this delivery destination.');
 if(!p.taxConfirmed || p.taxPercent===null)add('tax','Confirm the applicable customer tax rate; the app does not infer tax treatment.');
 const priority=['structure-material','structure-labor','railing-material','railing-conflict','scope','measurements','finish-schedule'];
 issues.sort((a,b)=>(priority.includes(a.code)?priority.indexOf(a.code):99)-(priority.includes(b.code)?priority.indexOf(b.code):99));
 return {status:issues.length?'Incomplete planning budget':'Ready for human review',issues,
  customerReady:issues.length===0,
  geometry:stair?{riserHeightIn:s.totalRiseIn && s.risers?s.totalRiseIn/s.risers:null,
   finishAreaSqFt:s.widthIn && s.treadDepthIn && s.treads && s.totalRiseIn ? (s.widthIn*s.treadDepthIn*s.treads+s.widthIn*s.totalRiseIn)/144:null,
   note:'Tread tops and riser faces only; add exposed edges, landings and rails. Counts are separate; this is not a building-code approval.'}:null};
}

export const FIXED_PRICE_BLOCKERS=['scope','measurements','layout','species','railing-scope','demolition-scope','structure-material','structure-labor','railing-material','railing-conflict','demolition-labor','tread-count','riser-count','finish-schedule'];
