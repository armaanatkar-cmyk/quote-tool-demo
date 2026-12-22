import { isStairwork } from "../public/job-kind.js";
import { taxComparison } from "../public/bc-tax.js";
import { priceSummary } from "../public/price-summary.js";
import { assessAccuracy } from "./accuracy.mjs";
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dollars=n=>new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD',minimumFractionDigits:2,maximumFractionDigits:2}).format(n);
const internal=/\b(?:AI|provisional|source|supplier|catalog|Jev|code|schema|evidence|excerpt|allowance|planning|unconfirmed|not verified|web|overhead|margin|waste|tax(?:es)?|crew|worker-hours?|hours?|assum\w*|estimat\w*|calculat\w*|per (?:slat|board|sheet)|boards? for|quantity|confirm\w*|unknown|price\w*|cost\w*)\b/i;
// What a customer may see: complete prices, or a planning range only when every business cost is set.
export function customerPrice(q){
 if(q.demo)return {error:'Sample quotes cannot be sent to customers.'};
 if(q.fixedPrice?.reviewed && q.fixedPrice.amount>0)return {low:q.fixedPrice.amount,high:q.fixedPrice.amount,label:'Fixed price',estimated:false};
 if(q.measurementLayout && (!q.measurementLayout.confirmed || q.measurementLayout.layout.issues.length))return {error:'Resolve the missing or conflicting measurements in the reviewed layout before creating a customer quote.'};
 const accuracy = assessAccuracy(q);
 if (isStairwork(q.title) && !accuracy.customerReady) return {error:'This is an incomplete planning budget. Resolve these items before creating a customer quote: '+accuracy.issues.map(i=>i.message).join(' ')};
 const ten=n=>q.deliveredCost?.taxPercent!=null?Math.round(n*100)/100:Math.round(n/10)*10;
 if(Object.hasOwn(q.settings,'overheadPercent') && q.settings.overheadPercent===null)return {error:'Choose an overhead contribution for this job before creating a customer quote.'};
 if(q.totals.priceLow!==null)return {low:ten(q.totals.priceLow),high:ten(q.totals.priceHigh),label:'Quoted price',estimated:false};
 const missing=Object.entries({hourlyRate:'hourly rate',overheadPerHour:'overhead',wastePercent:'material waste',marginPercent:'profit margin'}).filter(([k])=>q.settings[k]===null).map(([,v])=>v);
 if(missing.length)return {error:`Add your ${missing.join(', ')} first, so the customer price includes all your costs.`};
 if(q.budget?.low==null)return {error:'Some materials still need a quantity or price before a customer price can be shown.'};
 return {low:ten(q.budget.low),high:ten(q.budget.high),label:'Estimated price',estimated:true};
}
export function printHtml({quote:q,messageId,profile={},autoPrint=false,nonce=''}){
 let price=customerPrice(q);
 let summary=priceSummary(q,q.fixedPrice);
 if(!price.error && summary.amount===null)summary={...summary,amount:price.low,tax:taxComparison(price.low,summary.policy)};
 if(!price.error && summary.policy.applies && summary.amount!==null)price={...price,low:summary.amount,high:summary.amount};
 if(q.fixedPrice && q.deliveredCost?.taxPercent!=null){const tax=Math.round(q.fixedPrice.amount*q.deliveredCost.taxPercent)/100;q={...q,deliveredCost:{...q.deliveredCost,taxLow:tax,taxHigh:tax,totalLow:Math.round((q.fixedPrice.amount+tax)*100)/100,totalHigh:Math.round((q.fixedPrice.amount+tax)*100)/100}};}
 const name=profile.businessName?.trim()||'DemoShop';
 const date=new Date().toLocaleDateString('en-CA',{year:'numeric',month:'long',day:'numeric'});
 const shopping=/\bnew addition|\b(?:added|updated|changed|replaced|revised|instead of|previous(?:ly)?|earlier)\b|\bper\s+\d|\b(?:tubes?|cartridges?|coverage|packs?|cans?|pails?|gallons?|litres?|mL)\b/i;
 const details=q.assumptions.filter(a=>!internal.test(a) && !shopping.test(a)).slice(0,6);
 const body=price.error?`<main class="blocked"><h1>Customer quote not ready</h1><p>${esc(price.error)}</p></main>`:`<main>
<header><div><div class="brand">${esc(name)}</div><div class="muted">Carpentry · Greater Vancouver</div></div><div class="meta"><h1>Quote</h1><div>${esc(date)}</div><div class="muted">Ref ${esc(String(messageId).slice(0,8).toUpperCase())}</div></div></header>
<section class="project"><h2>${esc(q.title)}</h2><div class="muted">${esc(q.location)}</div></section>
${summary.policy.applies?`<section class="price tax-compare"><div><div class="label">${esc(price.label)} · before tax</div><div class="amount">${dollars(price.low)}</div></div><div><div class="label">After tax${summary.policy.assumed?' (estimated)':''}</div><div class="amount">${summary.tax.after===null?'Confirm tax':dollars(summary.tax.after)}</div></div></section><p>${esc(summary.policy.label)}: ${summary.tax.tax===null?'Not confirmed':dollars(summary.tax.tax)}${summary.policy.registration==='unknown'?' · GST registration assumed':''}. ${esc(summary.policy.note)}</p>`:`<section class="price"><div><div class="label">${esc(price.label)}</div><div class="amount">${price.low===price.high?dollars(price.low):`${dollars(price.low)} – ${dollars(price.high)}`}</div></div><div class="small">CAD · tax is extra${price.estimated?'<br>Final price confirmed after measuring on site':''}</div></section>`}
${q.fixedPrice?`<section><h3>Included in the fixed price</h3><p>${esc(q.fixedPrice.includes)}</p><h3>Excluded / charged separately</h3><p>${esc(q.fixedPrice.excludes)}</p></section>`:''}
${details.length?`<section><h3>Project details</h3><ul>${details.map(d=>`<li>${esc(d)}</li>`).join('')}</ul></section>`:''}
${q.labor.length?`<section><h3>Work included</h3><ul>${q.labor.map(r=>`<li>${esc(r.task)}</li>`).join('')}</ul></section>`:''}
${q.materials.some(r=>r.matchStatus!=='alternative')?`<section><h3>Materials supplied</h3><table>${q.materials.filter(r=>r.matchStatus!=='alternative').map(r=>`<tr><td>${esc(r.item)}</td><td class="qty">${r.quantity>0?esc(`${r.quantity} × ${r.unit}`):''}</td></tr>`).join('')}</table></section>`:''}
<section class="terms"><h3>Terms</h3><ul><li>Price includes labour and the materials listed above.</li><li>Delivery and tax follow the amounts stated above; unstated amounts are excluded.</li><li>Changes to the work or measurements may change the price.</li><li>This quote is valid for 30 days.</li></ul></section>
<section class="sign"><div>Accepted by</div><div>Date</div></section>
</main>`;
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><title>${esc(name)} quote – ${esc(q.title)}</title><style>
@page{size:letter;margin:16mm}*{box-sizing:border-box}body{font:14px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;color:#1c2730;margin:0;background:#f4f2ee}
main{max-width:780px;margin:24px auto;background:#fff;padding:48px 56px;border-radius:6px}h1,h2,h3{margin:0;font-weight:600}h1{font-size:26px;color:#143957}h2{font-size:20px}h3{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#5d6a74;margin-bottom:8px}
header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #143957;padding-bottom:18px}.brand{font-size:22px;font-weight:700;color:#143957;letter-spacing:.02em}.meta{text-align:right}.muted{color:#6b7780;font-size:13px}
section{margin-top:26px}.price{display:flex;justify-content:space-between;align-items:flex-end;background:#f2f5f8;border-radius:6px;padding:18px 22px}.tax-compare{gap:24px}.tax-compare .amount{font-size:26px}.label{font-size:13px;color:#5d6a74}.amount{font-size:30px;font-weight:700;color:#143957;font-variant-numeric:tabular-nums}.small{font-size:12px;color:#5d6a74;text-align:right}
ul{margin:0;padding-left:18px}li{margin:3px 0}table{width:100%;border-collapse:collapse}td{padding:7px 0;border-bottom:1px solid #e6e2dc;vertical-align:top}.qty{text-align:right;white-space:nowrap;color:#5d6a74;padding-left:16px}
.terms li{font-size:13px;color:#4a5660}.sign{display:grid;grid-template-columns:2fr 1fr;gap:32px;margin-top:44px}.sign div{border-top:1px solid #9aa4ab;padding-top:6px;font-size:12px;color:#5d6a74}
.blocked{text-align:center}.blocked p{color:#4a5660}.toolbar{max-width:780px;margin:16px auto 0;display:flex;justify-content:flex-end}.toolbar button{font:inherit;background:#143957;color:#fff;border:0;border-radius:6px;padding:9px 16px;cursor:pointer}
@media print{body{background:#fff}main{margin:0;padding:0;max-width:none}.toolbar{display:none}}
</style></head><body>${price.error?'':'<div class="toolbar"><button id="print-button" type="button">Save as PDF</button></div>'}${body}${price.error?'':`<script nonce="${esc(nonce)}">document.getElementById("print-button").addEventListener("click",()=>print());${autoPrint?'addEventListener("load",()=>setTimeout(()=>print(),300));':''}</script>`}</body></html>`;
}
