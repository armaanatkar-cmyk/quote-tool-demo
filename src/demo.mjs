import {calculateQuote,draftSchema} from './quote.mjs';
const sampleRequest=text=>/\b(random|dummy|sample|placeholder|demo)\b/i.test(text) && /\b(test|preview|fill|quote|overhead|regen|regenerate|demo)\b/i.test(text) && !/\b(?:do not|don't|never)\b[^.!?]{0,35}\b(?:random|dummy|sample|demo)\b/i.test(text);
export const requestsDemo=sampleRequest;
export function projectMessage(chat){
 let anchor=null,previousIndex=-1;
 for(let i=0;i<chat.messages.length;i++){
  const m=chat.messages[i];if(!m.quote)continue;
  if(m.quote.demo || m.demoOf)continue;
  const sampleFollowup=anchor && chat.messages.slice(previousIndex+1,i).some(row=>row.role==='user' && sampleRequest(row.text??''));
  if(!sampleFollowup)anchor=m;
  previousIndex=i;
 }
 return anchor;
}
export function demoDraft(base){
 const q=base.quote;const shape=draftSchema.shape.quote.unwrap().shape;
 const pick=(row,fields)=>Object.fromEntries(Object.keys(fields).filter(k=>row[k]!==undefined).map(k=>[k,row[k]]));
 const raw=pick(q,shape);
 raw.labor=q.labor.map(r=>({...pick(r,shape.labor.element.shape),sourceId:null,excerpt:null,basis:'Demo hours for preview only; not a verified job time.'}));
 raw.materials=q.materials.map(r=>({...pick(r,shape.materials.element.shape),quantity:r.quantity>0?r.quantity:1,sourceId:null,offerId:null,excerpt:null,matchStatus:'unconfirmed',unitPrice:null,allowance:null}));
 raw.assumptions=['Demo only: missing quantities, prices and business costs use sample values.','Demo includes sample overhead, waste and profit; tax and delivery are excluded.',...q.assumptions.filter(a=>!/\b(?:overhead|margin|profit|labor rate)\b/i.test(a))].slice(0,15);
 const settings=Object.fromEntries(Object.entries({hourlyRate:80,overheadPerHour:15,wastePercent:10,marginPercent:20}).map(([key,fallback])=>[key,q.settings[key]??fallback]));
 const prices=raw.materials.map((r,i)=>({item:r.item,unitPrice:q.materials[i].unitPrice??(q.materials[i].allowance?(q.materials[i].allowance.low+q.materials[i].allowance.high)/2:25)}));
 const result=calculateQuote(raw,[],settings,prices);
 result.demo=true;
 for(const row of result.materials)Object.assign(row,{priceOrigin:'demo',priceScope:'demo',evidenceStatus:'Demo price · for layout testing only',sourceId:null,offerId:null,productUrl:null,priceIssue:null});
 result.flags=['Demo preview only. Sample figures are not measured quantities, supplier quotes or business defaults.'];
 return {stage:'quoted',text:'Here’s a demo with sample numbers so you can see how it looks. Your real quote and saved costs aren’t touched.',quote:result,demoOf:base.id,sources:[],researchErrors:[],questions:[],check:{status:'demo preview — not reviewed'}};
}
