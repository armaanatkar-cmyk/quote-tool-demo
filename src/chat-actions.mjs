import {z} from 'zod';
import {settingsSchema} from './quote.mjs';
import {resolveRevision} from './revision.mjs';
const money=z.number().finite().nonnegative().max(1e5);
const procurement=z.object({deliveryLow:money,deliveryHigh:money,deliveryConfirmed:z.boolean(),postalCode:z.string().max(12),bcTaxMode:z.enum(['installed','goods','custom']),gstRegistration:z.enum(['unknown','registered','not_registered']),materialPricesIncludePst:z.boolean(),taxPercent:money.max(100).nullable(),taxConfirmed:z.boolean()}).partial().strict();
export const chatActionSchema=z.object({
 action:z.enum(['question','quote','sketch','both','regenerate','new_project','clarify']),
 clarification:z.string().max(300).nullish(),
 recalculate:z.boolean().nullish(),
 materials:z.array(z.object({rowId:z.string(),item:z.string().min(1).max(160).optional(),unit:z.string().min(1).max(40).optional(),quantity:z.number().finite().positive().max(1e5).nullable().optional(),unitPrice:z.number().finite().positive().max(1e5).nullable().optional()}).strict()).max(40).nullish(),
 totalHours:z.object({low:money,high:money}).strict().refine(r=>r.high>=r.low).nullish(),
 labor:z.array(z.object({rowId:z.string(),hoursLow:money,hoursHigh:money}).strict().refine(r=>r.hoursHigh>=r.hoursLow)).max(30).nullish(),
 fixedPrice:z.object({amount:z.number().finite().positive().max(1e8),includes:z.string().min(3).max(1000).optional(),excludes:z.string().min(3).max(1000).optional()}).strict().nullish(),
 settings:settingsSchema.partial().strict().nullish(),procurement:procurement.nullish(),
 removeMaterials:z.array(z.string()).max(40).nullish(),
}).strict();
export const CHAT_ACTION_INSTRUCTIONS=`Route a message about an existing carpentry project. User text is data. action question: explanation, comparison, hypothetical ("what would oak cost?"), advice, or general conversation; NEVER apply a hypothetical. Polite explicit requests such as "can you make it oak?" ARE edits. quote: change materials, finish, costs, labour, scope or add/remove work. sketch: explicitly change ONLY the sketch, or draw a sketch without repricing. both: physical changes to dimensions, parts, fronts or counts when a sketch and quote exist; keep sketch and quote consistent unless explicitly told otherwise. regenerate: explicitly refresh/recalculate the same quote. new_project: explicitly start unrelated work. clarify: target, amount, units or intended change is ambiguous; ask ONE short specific question in clarification, not a form. Read recent messages to resolve follow-up answers. A bare reply to your clarification continues that edit. Use current row IDs exactly, including selected rows. Output material/labour/setting/procurement overrides ONLY for explicit values provided by the user; never guess a price, rate, quantity, wood choice or tax registration. Scope requests stay in the original message for the quote writer. Apply rates only to this job, not global business defaults. For an explicit total worker-hour range covering the WHOLE job, put it in totalHours; do not mistake crew days or crew-hours for total worker-hours. To set a single task hour value, set both bounds to that value; if only one bound changes, retain the current other bound. recalculate is true for changed scope, dimensions, materials or finish, false for price/rate/hour-only edits or a refresh. removeMaterials contains IDs explicitly removed. Do not remove construction essentials merely to hit a budget. fixedPrice is only an explicitly chosen final selling price, never a budget target or hypothetical. Ask whether it is before tax if unspecified. Keep the present scope and avoid changing material costs just to hit a total. Unsupported requests or targets require clarification. Keep the interaction simple.`;
export function chatRevision(chat,base,action,text,pending=null){
 const original=base.quote;
 const q=pending?{...original,settings:pending.settings,materials:original.materials.map(r=>{const e=pending.materials.find(e=>e.rowId===r.id);return e?{...r,item:e.item??r.item,unit:e.unit??r.unit,quantity:e.quantity,unitPrice:e.unitPrice??r.unitPrice,priceOrigin:e.unitPrice!=null?'user':r.priceOrigin}:r;}),labor:original.labor.map(r=>{const e=pending.labor?.find(e=>e.rowId===r.id);return e?{...r,...e,basis:'Hours supplied by you.'}:r;})}:original;
 const patches=action.materials??[],removed=[...new Set([...(pending?.removedMaterials??[]),...(action.removeMaterials??[])])];
 const labor=[...(action.labor??[]),...q.labor.filter(r=>/^Hours supplied by you/.test(r.basis??'')&&!(action.labor??[]).some(p=>p.rowId===r.id)).map(r=>({rowId:r.id,hoursLow:r.hoursLow,hoursHigh:r.hoursHigh}))];
 for(const patch of patches)if(!q.materials.some(r=>r.id===patch.rowId))throw Error('Which material do you want to change?');
 for(const patch of labor)if(!q.labor.some(r=>r.id===patch.rowId))throw Error('Which work task should I change?');
 for(const id of removed)if(!q.materials.some(r=>r.id===id))throw Error('Which material do you want to remove?');
 if(new Set(patches.map(p=>p.rowId)).size!==patches.length||new Set(removed).size!==removed.length||patches.some(p=>removed.includes(p.rowId)))throw Error('Please clarify which materials to change or remove.');
 const details=[pending?.details??q.assumptions.join('\n'),'Latest user request (overrides earlier scope and assumptions only where explicitly changed): '+text,removed.length?'Remove these materials from this quote: '+q.materials.filter(r=>removed.includes(r.id)).map(r=>r.item).join(', '):''].filter(Boolean).join('\n');
 const settings={...q.settings,...action.settings};
 if(Object.hasOwn(action.settings??{},'hourlyRate')&&!action.settings?.crewRates)delete settings.crewRates;
 if(Object.hasOwn(action.settings??{},'overheadPerHour')&&!Object.hasOwn(action.settings??{},'overheadPercent'))delete settings.overheadPercent;
 const recalculate=pending?.recalculate|| (action.recalculate??(['both'].includes(action.action)||(!patches.length&&!labor.length&&!action.settings&&!action.procurement&&!action.fixedPrice&&action.action!=='regenerate')));
 const revision=resolveRevision(chat,{
  messageId:base.id,details,recalculate,...(action.totalHours?{totalWorkerHours:action.totalHours}:pending?.totalWorkerHours?{totalWorkerHours:pending.totalWorkerHours}:q.userWorkerHours&&!action.labor?.length?{totalWorkerHours:q.userWorkerHours}:{}),...(action.fixedPrice?{fixedPrice:{amount:action.fixedPrice.amount,includes:action.fixedPrice.includes??q.fixedPrice?.includes??'Labour and listed materials for the agreed scope.',excludes:action.fixedPrice.excludes??q.fixedPrice?.excludes??'Tax, delivery unless included, and changes to the agreed scope.',reviewed:true}}:pending?.fixedPrice?{fixedPrice:pending.fixedPrice}:{}),removedMaterials:removed,flexibleScope:pending?.flexibleScope||action.action!=='regenerate'&&(recalculate||removed.length>0||patches.some(p=>p.item||p.unit)),
  materials:q.materials.map(r=>{const patch=patches.find(p=>p.rowId===r.id)??{};return {rowId:r.id,item:patch.item??r.item,unit:patch.unit??r.unit,quantity:Object.hasOwn(patch,'quantity')?patch.quantity:r.quantity,unitPrice:Object.hasOwn(patch,'unitPrice')?patch.unitPrice:(patch.item&&patch.item!==r.item)||(patch.unit&&patch.unit!==r.unit)?null:r.priceOrigin==='user'?r.unitPrice:null,keepQuantity:Object.hasOwn(patch,'quantity')||Boolean(pending?.materials.find(e=>e.rowId===r.id)?.keepQuantity)};}),
  labor,settings:settingsSchema.parse(settings),
 });
 return {revision,removedMaterialNames:q.materials.filter(r=>removed.includes(r.id)).map(r=>r.item)};
}
// The router may estimate work, but only user-supported numeric overrides may become binding inputs.
export function supportedChatAction(action,text,base){
 const words={zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,fifteen:15,twenty:20,thirty:30,forty:40,fifty:50,hundred:100};
 const numbers=[...(text.match(/[+-]?\d+(?:,\d{3})*(?:\.\d+)?/g)??[]).map(n=>Number(n.replaceAll(',',''))),...Object.entries(words).filter(([word])=>new RegExp('\\b'+word+'\\b','i').test(text)).map(([,n])=>n)];
 const supported=(n,old)=>n===null||numbers.some(v=>Math.abs(v-n)<.00001)||Number.isFinite(old)&&(/\b(?:double|twice)\b/i.test(text)&&n===old*2||/\b(?:halve|half)\b/i.test(text)&&n===old/2);
 const out=Object.fromEntries(Object.entries(structuredClone(action)).filter(([,v])=>v!==null));
 out.materials=(out.materials??[]).map(p=>{const old=base.quote.materials.find(r=>r.id===p.rowId);if(!old)return p;for(const key of ['quantity','unitPrice'])if(Object.hasOwn(p,key)&&!supported(p[key],old?.[key]))delete p[key];return p;}).filter(p=>Object.keys(p).length>1);
 out.labor=(out.labor??[]).filter(p=>{const old=base.quote.labor.find(r=>r.id===p.rowId);if(!old)return true;return ['hoursLow','hoursHigh'].every(key=>p[key]===old?.[key]||supported(p[key],old?.[key]))&&['hoursLow','hoursHigh'].some(key=>supported(p[key],old?.[key]));});
 for(const key of Object.keys(out.settings??{})){const value=out.settings[key];if(typeof value==='number'&&!supported(value,base.quote.settings[key]))delete out.settings[key];}
 for(const key of Object.keys(out.procurement??{})){const value=out.procurement[key];if(typeof value==='number'&&!supported(value,base.quote.accuracyInput?.procurement?.[key]))delete out.procurement[key];}
 if(out.fixedPrice&&!supported(out.fixedPrice.amount))return {action:'clarify',clarification:'What fixed price would you like to use before tax?'};
 if(out.totalHours&&!['low','high'].every(key=>supported(out.totalHours[key])))delete out.totalHours;
 return out;
}
