import test from 'node:test';
import assert from 'node:assert/strict';
import {bcTaxPolicy,taxComparison} from '../public/bc-tax.js';
import {priceSummary} from '../public/price-summary.js';
import {printHtml} from '../src/print.mjs';
const q={title:'Staircase',location:'Vancouver, BC',assumptions:[],labor:[{task:'Install stairs',hoursLow:10,hoursHigh:10}],materials:[{item:'Oak',quantity:1,unit:'each'}],settings:{hourlyRate:100,overheadPerHour:0,wastePercent:0,marginPercent:0},totals:{materialsComplete:true,knownMaterials:1000,priceLow:null,priceHigh:null},budget:{materialsLow:1000,materialsHigh:1000,low:2000,high:2000}};
test('BC installed work charges GST, allows contractor material PST, and labels registration assumptions',()=>{
 const policy=bcTaxPolicy(q);assert.equal(policy.rate,5);assert.equal(policy.materialRate,7);assert.equal(policy.assumed,true);
 assert.deepEqual(taxComparison(12350,policy),{before:12350,tax:617.5,after:12967.5});
 const summary=priceSummary(q);assert.equal(summary.materialTax,70);assert.equal(summary.amount,2050);assert.equal(summary.tax.after,2152.5);
});
test('goods-only PST is charged on the selling price, not twice as a material cost',()=>{
 const policy=bcTaxPolicy({...q,accuracyInput:{procurement:{bcTaxMode:'goods',gstRegistration:'registered'}}});
 assert.equal(policy.rate,12);assert.equal(policy.materialRate,0);assert.equal(policy.assumed,false);assert.equal(taxComparison(100,policy).after,112);
});
test('PST-included costs, non-registered businesses, custom zero and cents are handled separately',()=>{
 const included=bcTaxPolicy({...q,accuracyInput:{procurement:{materialPricesIncludePst:true}}});assert.equal(included.materialRate,0);
 const noGst=bcTaxPolicy({...q,accuracyInput:{procurement:{gstRegistration:'not_registered'}}});assert.equal(noGst.rate,0);assert.equal(noGst.inputGstRate,5);assert.equal(taxComparison(100,noGst).after,100);
 const custom=bcTaxPolicy({...q,accuracyInput:{procurement:{bcTaxMode:'custom',taxPercent:0,taxConfirmed:true,gstRegistration:'registered'}}});assert.equal(custom.rate,0);
 assert.equal(taxComparison(19.99,{rate:5}).after,20.99);
 assert.equal(taxComparison(null,{rate:5}).after,null);
 assert.equal(taxComparison(100,{rate:null}).after,null);
});
test('fixed-price invoice and screen use identical before/after totals',()=>{
 const fixed={...q,fixedPrice:{amount:2400,reviewed:true,includes:'All agreed work',excludes:'Changes to scope'},accuracyInput:{procurement:{gstRegistration:'registered'}}};
 const html=printHtml({quote:fixed,messageId:'m'});
 assert.match(html,/before tax/);assert.match(html,/After tax/);assert.match(html,/\$2,400\.00/);assert.match(html,/\$2,520\.00/);assert.match(html,/GST 5%/);
 assert.equal(priceSummary(fixed,fixed.fixedPrice).tax.after,2520);
});
