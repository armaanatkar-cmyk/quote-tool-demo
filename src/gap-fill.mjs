import {z} from 'zod';
const clip=(text,max)=>{text=String(text??'').replace(/\s+/g,' ').trim();return text.length>max?text.slice(0,max-1).replace(/\s+\S*$/,'')+'…':text;};
const gapSchema=z.object({rows:z.array(z.object({
 rowId:z.string(),
 quantity:z.number().finite().positive().max(1e5).nullable(),
 quantityBasis:z.string(),
 allowance:z.object({low:z.number().finite().positive().max(1e5),high:z.number().finite().positive().max(1e5),basis:z.string()}).strict().nullable(),
}).strict())}).strict();
// Rows the writer left without a quantity, or without any price at all, after supplier matching.
export function gapRows(quote){
 return quote.materials.filter(r=>r.matchStatus!=='alternative' && !['user','learned'].includes(r.priceOrigin) && (!(r.quantity>0) || (r.unitPrice===null && !r.allowance)));
}
// One bounded call that fills only those gaps. Estimated quantities are labelled; prices stay planning allowances.
export async function fillQuoteGaps({draft,quote,generate,request}){
 const rows=gapRows(quote);
 if(!rows.length)return {draft,filled:0};
 const out=await generate(gapSchema,{maxOutputTokens:2500,
  system:'Fill gaps in a Greater Vancouver carpentry draft. For each listed row: if quantityMissing, estimate the number of PURCHASE units from the project assumptions (dimensions, counts, spacing, coverage) and give quantityBasis as one short plain-English calculation starting "Estimated:"; use null only if the project gives no size at all. Do not add waste (calculated separately). If priceMissing, give allowance: a conservative CAD range per purchase unit from general Canadian retail knowledge, with a short basis saying it is an estimate, not a supplier price; otherwise allowance:null. Never invent supplier names, SKUs or links. Return every listed rowId once.',
  messages:[{role:'user',content:JSON.stringify({request,project:{title:quote.title,location:quote.location,assumptions:quote.assumptions},rows:rows.map(r=>({rowId:r.id,item:r.item,unit:r.unit,purpose:r.purpose??null,quantity:r.quantity,quantityMissing:!(r.quantity>0),priceMissing:r.unitPrice===null && !r.allowance}))})}]});
 const materials=draft.materials.map(row=>({...row}));
 let filled=0;
 for(const fill of gapSchema.parse(out).rows){
  const target=rows.find(r=>r.id===fill.rowId);if(!target)continue;
  const i=Number(fill.rowId.replace('material-',''));const row=materials[i];if(!row)continue;
  if(!(target.quantity>0) && fill.quantity){row.quantity=fill.quantity;row.quantityEstimated=true;row.quantityBasis=clip(fill.quantityBasis.startsWith('Estimated')?fill.quantityBasis:'Estimated: '+fill.quantityBasis,500);filled++;}
  if(target.unitPrice===null && !target.allowance && fill.allowance && fill.allowance.high>=fill.allowance.low){row.allowance={low:fill.allowance.low,high:fill.allowance.high,basis:clip(fill.allowance.basis.length>=12?fill.allowance.basis:'Estimated planning price, not a supplier price.',600)};filled++;}
 }
 return {draft:{...draft,materials},filled};
}
