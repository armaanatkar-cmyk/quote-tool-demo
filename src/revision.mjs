import { UserError } from './errors.mjs';
import { z } from 'zod';
import { settingsSchema } from './quote.mjs';
export const revisionSchema = z.object({
  messageId:z.string().min(1),
  details:z.string().max(6000),
  recalculate:z.boolean().optional(),
  flexibleScope:z.boolean().optional(),
  learn:z.boolean().optional(),
  totalWorkerHours:z.object({low:z.number().finite().nonnegative().max(1e5),high:z.number().finite().nonnegative().max(1e5)}).strict().refine(r=>r.high>=r.low).optional(),
  fixedPrice:z.object({amount:z.number().finite().positive().max(1e8),includes:z.string().min(3).max(1000),excludes:z.string().min(3).max(1000),reviewed:z.literal(true)}).strict().optional(),
  removedMaterials:z.array(z.string()).max(40).optional(),
  labor:z.array(z.object({rowId:z.string(),hoursLow:z.number().finite().nonnegative().max(1e5),hoursHigh:z.number().finite().nonnegative().max(1e5)}).strict().refine(r=>r.hoursHigh>=r.hoursLow)).max(30).optional(),
  materials:z.array(z.object({rowId:z.string(),item:z.string().trim().min(1).max(160).optional(),unit:z.string().trim().min(1).max(40).optional(),keepQuantity:z.boolean().optional(),quantity:z.number().finite().positive().max(1e5).nullable(),unitPrice:z.number().finite().positive().max(1e5).nullable()}).strict()).max(40),
  settings:settingsSchema,
}).strict();
export function resolveRevision(chat, input) {
  const revision=revisionSchema.parse({...input,materials:input.materials.map(({rowId,item,unit,quantity,unitPrice,keepQuantity})=>({rowId,item,unit,quantity,unitPrice,keepQuantity}))});
  const base=chat.messages.findLast(m=>m.quote);
  if(base?.quote.demo)throw new UserError('Demo values are for preview only. Return to the real quote to edit.');
  if(!base || base.id!==revision.messageId) throw new UserError('This quote has been replaced. Edit the latest quote instead.');
  if(revision.materials.length!==base.quote.materials.length || new Set(revision.materials.map(r=>r.rowId)).size!==revision.materials.length) throw new UserError('Confirm each material row once.');
  const materials=revision.materials.map(edit=>{
    const row=base.quote.materials.find(r=>r.id===edit.rowId);
    if(!row)throw new UserError('A material row no longer exists. Reload the quote.');
    return {...edit,item:edit.item ?? row.item,unit:edit.unit ?? row.unit};
  });
  if(new Set(materials.map(r=>r.item.toLowerCase())).size !== materials.length) throw new UserError("Use distinct names for each material.");
  for (const edit of revision.labor ?? []) if (!base.quote.labor.some(r=>r.id===edit.rowId)) throw new UserError('A labor row no longer exists.');
  if (new Set((revision.labor ?? []).map(r=>r.rowId)).size !== (revision.labor ?? []).length) throw new UserError('Confirm each labor row once.');
  for(const id of revision.removedMaterials??[])if(!base.quote.materials.some(r=>r.id===id))throw new UserError('Which material should be removed?');
  return {...revision,materials};
}
export function revisionText(revision) {
  return `Confirmed quote corrections. Regenerate the quote and refresh supplier prices using these details. Preserve explicitly edited material names; when flexibleScope is true, update the bill of materials for the changed scope and omit obsolete supplies. Otherwise preserve material names exactly; Keep all unchanged confirmed project details, finish and scope. Explain quantity calculations using measured dimensions and exact product coverage in short assumptions. Never guess missing coverage. Do not double-count the configured waste allowance. When recalculate is true, recalculate quantities from the updated scope except explicitly locked quantities. Otherwise quantities below override previous guesses. Do not treat user-entered prices as web-verified.\n${revision.details}\nFlexible scope: ${Boolean(revision.flexibleScope)}; Recalculate quantities: ${Boolean(revision.recalculate)}\nMaterials:\n${revision.materials.map(r=>`${r.item}: quantity ${revision.recalculate && !r.keepQuantity ? 'recalculate from measurements; leave unknown if coverage is missing' : r.quantity ?? 'still unknown'} ${r.unit}; user-supplied CAD price per ${r.unit}: ${r.unitPrice ?? 'not supplied; research or estimate'}`).join('\n')}`;
}
export function applyRevision(draft, revision, baseQuote) {
  if(!revision)return draft;
  // Do not let a model silently discard or change the user's confirmed quantities.
  for(const edit of revision.materials){
    const old=baseQuote.materials.find(r=>r.id===edit.rowId);
    let row=draft.materials.find(r=>r.item===edit.item);
    if(!row && old.item!==edit.item) {
      row=draft.materials.find(r=>r.item===old.item);
      if(row) Object.assign(row,{sourceId:null,excerpt:null,offerId:null,unitPrice:null,matchStatus:'unconfirmed',allowance:null});
    }
    if(!row && revision.flexibleScope && edit.item===old.item && edit.unit===old.unit && !edit.keepQuantity) continue;
    if(!row){
      row=Object.fromEntries(['item','offerId','matchStatus','quantity','unit','unitPrice','currency','sourceId','excerpt','allowance'].filter(k=>old[k]!==undefined).map(k=>[k,old[k]]));
      if (old.item !== edit.item || old.unit !== edit.unit) Object.assign(row,{sourceId:null,excerpt:null,offerId:null,unitPrice:null,matchStatus:'unconfirmed',allowance:null});
      if(revision.recalculate && !edit.keepQuantity) row.quantity=null;
      draft.materials.push(row);
    }
    if(row.unit!==edit.unit) Object.assign(row,{sourceId:null,excerpt:null,offerId:null,unitPrice:null,matchStatus:'unconfirmed',allowance:null});
    row.item=edit.item;
    if (!revision.recalculate || edit.keepQuantity) row.quantity=edit.quantity;
    row.unit=edit.unit;
  }
  for (const edit of revision.labor ?? []) {
    const old=baseQuote.labor.find(r=>r.id===edit.rowId);
    const row=draft.labor.find(r=>r.task===old.task);
    if(row) Object.assign(row,{hoursLow:edit.hoursLow,hoursHigh:edit.hoursHigh,sourceId:null,excerpt:null,basis:'Hours supplied by you; not a published time comparison.'});
    else draft.labor.push({task:old.task,hoursLow:edit.hoursLow,hoursHigh:edit.hoursHigh,sourceId:null,excerpt:null,basis:'Hours supplied by you; not a published time comparison.'});
  }
  if(revision.removedMaterials?.length){const names=baseQuote.materials.filter(r=>revision.removedMaterials.includes(r.id)).map(r=>r.item.toLowerCase());draft.materials=draft.materials.filter(r=>!names.includes(r.item.toLowerCase()));}
  return draft;
}
