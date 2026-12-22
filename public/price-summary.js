import { crewSettings, overheadCost } from "./crew-costs.js";
import { bcTaxPolicy, taxComparison } from "./bc-tax.js";
const mid=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)?(a+b)/2:null;
export function priceSummary(q,fixed=null){
 q={...q,settings:crewSettings(q.settings)};
 const hours=q.labor.reduce((n,r)=>n+(r.hoursLow+r.hoursHigh)/2,0);
 const materials=mid(q.budget?.materialsLow,q.budget?.materialsHigh)??(q.totals.materialsComplete?q.totals.knownMaterials:null);
 const rate=q.settings.hourlyRate??mid(q.budget?.hourlyRateLow,q.budget?.hourlyRateHigh);
 const waste=q.settings.wastePercent??0,margin=q.settings.marginPercent??0;
 const delivery=mid(q.deliveredCost?.deliveryLow,q.deliveredCost?.deliveryHigh)??0;
 const policy=bcTaxPolicy(q);
 const materialTax=materials===null?null:materials*(1+waste/100)*(policy.materialRate+policy.inputGstRate)/100;
 const extraFor=material=>Number.isFinite(material)?material*(1+waste/100)*(policy.materialRate+policy.inputGstRate)/100/(1-margin/100):0;
 const contribution=overheadCost(q.settings,hours,hours*(rate??0),materials??0,(materials??0)*waste/100);
 const expected=materials!==null && rate!==null && q.labor.length?(hours*rate+(contribution??0)+materials*(1+waste/100)+(materialTax??0)+delivery)/(1-margin/100):null;
 // Same floor as the server: a two-person crew week (80 worker-hours) is never under the weekly minimum.
 const weekly=q.settings.weeklyMinimum===undefined?5000:q.settings.weeklyMinimum,minimum=weekly&&hours?weekly*hours/80:0;
 const minimumApplied=expected!==null&&minimum>expected;
 const amount=fixed?.amount??(expected===null?null:Math.round(Math.max(expected,minimum)/50)*50);
 return {amount,policy,tax:taxComparison(amount,policy),materialTax,rate,delivery,wastePercent:waste,wasteAmount:(materials??0)*waste/100,
overheadContribution:contribution,overheadMissing:contribution===null,crewHours:q.settings.crewRates?hours/2:null,
fixed:Boolean(fixed),minimumApplied:!fixed&&minimumApplied,weeklyMinimum:weekly,hours,materials,labor:rate===null?null:hours*rate,
  basis:(contribution===null?'Planning price excludes overhead until a job contribution is chosen. ':'')+'Expected hours per task × labour rate, plus materials, waste, overhead and delivery, then margin'+(minimumApplied&&!fixed?`, raised to your $${weekly.toLocaleString('en-CA')} per crew week minimum`:'')+'. Uncalibrated hours and allowances use the centre of their planning ranges. Rounded to the nearest $50; this does not narrow the underlying uncertainty. BC installed-work material taxes are allowed before margin unless already included.',
  low:(q.totals.priceLow??q.budget?.low)==null?null:(q.totals.priceLow??q.budget.low)+extraFor(q.budget?.materialsLow??materials),high:(q.totals.priceHigh??q.budget?.high)==null?null:(q.totals.priceHigh??q.budget.high)+extraFor(q.budget?.materialsHigh??materials)};
}
