import { assessAccuracy } from "./accuracy.mjs";
import {z} from 'zod';
const clip=(t,max)=>{t=String(t??'').replace(/\s+/g,' ').trim();return t.length>max?t.slice(0,max-1).replace(/\s+\S*$/,'')+'…':t;};
const has=(rows,re)=>rows.some(r=>re.test(r.item));
// Fast rule checks that need no model.
export function ruleChecks(quote){
 const rows=quote.materials.filter(r=>r.matchStatus!=='alternative');
 const text=[quote.title,...quote.assumptions].join(' ');
 const issues=[];
 for(const issue of assessAccuracy(quote).issues.filter(i=>['structure-material','structure-labor','railing-material','railing-conflict','demolition-labor','tread-count','riser-count'].includes(i.code)))issues.push({rowId:null,problem:issue.message,suggestion:'Confirm scope and update the draft.'});
 if(has(rows,/osmo.*2k|2k.*wood oil/i)){
  const finish=quote.labor.find(r=>/finish|oil|coat/i.test(r.task));
  if(finish && /building up|multiple coats|two coats|clear coats/i.test(finish.basis))issues.push({rowId:null,problem:'The selected Osmo 2K matte finish uses one coat, but labour describes multiple coats.',suggestion:'Use the manufacturer coat schedule and review finish hours.'});
 }

 const wood=has(rows,/\b(?:boards?|lumber|plywood|mdf|slats?|panels?|oak|pine|maple|birch|walnut|cedar|poplar|shel(?:f|ves)|treads?|sheets?)\b/i);
 if(wood && !has(rows,/\b(?:screws?|nails?|brads?|bolts?|anchors?|fasteners?|brackets?|glue|adhesives?|dowels?|cleats?|hardware|hinges?)\b/i))
  issues.push({rowId:null,problem:'No screws, nails, glue or brackets are listed.',suggestion:'Add the screws, glue or brackets this job needs.'});
 const finishAsked=/\b(?:stain|paint|painted|varnish|polyurethane|clear coat|clear-coat|oil finish|lacquer|finish(?:ed)? in)\b/i.test(text) && !/\b(?:unfinished|no finish|prefinished)\b/i.test(text);
 if(wood && finishAsked && !has(rows,/\b(?:stains?|paints?|primers?|varnish|polyurethane|lacquer|oil|topcoat|finish|sealer|shellac)\b/i))
  issues.push({rowId:null,problem:'The quote needs a finish, but no paint, stain or clear coat is listed.',suggestion:'Add the stain, paint or clear coat.'});
 const lines=rows.map(r=>({r,high:r.lineTotal??r.estimatedLineHigh??0}));
 const total=lines.reduce((n,x)=>n+x.high,0);
 for(const {r,high} of lines)
  if(total>200 && high>total*0.4 && /\b(?:screws?|nails?|brads?|glue|adhesives?|sandpaper|tape|caulk|filler)\b/i.test(r.item))
   issues.push({rowId:r.id,problem:`${r.item} is ${Math.round(high/total*100)}% of the material cost.`,suggestion:'Check the quantity and pack size.'});
 for(const r of rows)if(r.quantity>0 && /\b(?:glue|adhesives?|caulk|stains?|paints?|primers?|finish|oil)\b/i.test(r.item) && r.quantity>=20)
  issues.push({rowId:r.id,problem:`${r.quantity} × ${r.unit} of ${r.item} looks high.`,suggestion:'Check how much each container covers.'});
 return issues;
}
const reviewSchema=z.object({issues:z.array(z.object({rowId:z.string().nullable(),problem:z.string(),suggestion:z.string()}).strict())}).strict();
// One short model review for mismatches rules cannot see, e.g. board thickness vs the stated shelf thickness.
export async function sanityCheck({quote,generate}){
 const rules=ruleChecks(quote);
 let model=[];
 try{
  const out=reviewSchema.parse(await generate(reviewSchema,{maxOutputTokens:900,
   system:'You check a carpentry quote for concrete mistakes before a carpenter sends it. Report ONLY real, specific problems: a material size, thickness or species that cannot produce the stated dimensions without a step that is not listed (for example 1/2 in boards for a 2 in thick shelf with no glue-up or torsion box mentioned); quantities inconsistent with the stated measurements; a required supply that is missing; a unit that does not match how the item is sold; labour that omits a task the materials imply. Do not report missing prices, estimates, taxes, delivery, stock or rates. An assumption does not excuse required structural components being omitted. Stock longer than the finished piece is normal if it can be cut down. Do not call stair support strips shelves. Check the actual project and do not invent incompatibilities. Write for someone who does not know building terms. At most 4 issues. Each problem and suggestion must be one short sentence, ideally under 12 words. The problem says what may be wrong; the suggestion says what to check or change. Do not repeat the material name when rowId identifies it. Use everyday words: cabinet box, support strips, wall surface, join boards, hollow shelf, thickness, amount, size. Avoid jargon such as carcass, substrate, dimensional compatibility, nominal, glue-up, torsion box, procurement, scope discrepancy, validate and verify. Explain a necessary building term in everyday words. Do not add examples, multiple alternatives, parentheses or repeated warnings. Keep measurements and units when they explain the problem. Do not claim something is wrong when the quote does not establish it. Example: problem="The boards may be too thin for this shelf." suggestion="Confirm how thick the shelf should be." Use the rowId when the problem is about one row. Return {"issues":[]} when nothing is wrong.',
   messages:[{role:'user',content:JSON.stringify({title:quote.title,assumptions:quote.assumptions,labor:quote.labor.map(r=>({task:r.task,hours:[r.hoursLow,r.hoursHigh]})),materials:quote.materials.filter(r=>r.matchStatus!=='alternative').map(r=>({rowId:r.id,item:r.item,quantity:r.quantity,unit:r.unit,quantityBasis:r.quantityBasis??null,purpose:r.purpose??null}))})}]}));
  const ids=new Set(quote.materials.map(r=>r.id));
  model=out.issues.slice(0,4).map(i=>({rowId:ids.has(i.rowId)?i.rowId:null,problem:clip(i.problem,160),suggestion:clip(i.suggestion,160)})).filter(i=>i.problem);
 }catch{/* The rule checks still apply when the model check is unavailable. */}
 const seen=new Set();
 return [...rules,...model].filter(i=>{const k=(i.rowId??'')+i.problem.toLowerCase().slice(0,40);if(seen.has(k))return false;seen.add(k);return true;}).slice(0,6);
}
