import test from 'node:test';
import assert from 'node:assert/strict';
import {fillQuoteGaps,gapRows} from '../src/gap-fill.mjs';
import {calculateQuote} from '../src/quote.mjs';
const draft={title:'Slat wall',location:'Vancouver',assumptions:['Wall 12 ft by 8 ft, about 45 slats.'],labor:[],materials:[
 {item:'1x2 pine board, 8 ft',quantity:null,unit:'board',unitPrice:null,allowance:{low:8,high:14,basis:'General retail planning range.'},currency:'CAD',sourceId:null,excerpt:null},
 {item:'Construction adhesive 300 mL',quantity:4,unit:'tube',unitPrice:null,allowance:null,currency:'CAD',sourceId:null,excerpt:null},
 {item:'Substitute panel',quantity:null,unit:'sheet',unitPrice:null,allowance:null,currency:'CAD',sourceId:null,excerpt:null,matchStatus:'alternative'},
]};
test('fills only blank quantities and missing prices, labels estimates and keeps them out of complete totals',async()=>{
 const quote=calculateQuote(draft,[]);
 assert.deepEqual(gapRows(quote).map(r=>r.id),['material-0','material-1']);
 let seen;
 const {draft:filled,filled:n}=await fillQuoteGaps({draft,quote,request:'quote',generate:async(schema,opts)=>{seen=JSON.parse(opts.messages[0].content);return schema.parse({rows:[
  {rowId:'material-0',quantity:45,quantityBasis:'45 slats, one board each.',allowance:{low:1,high:2,basis:'ignored because an allowance exists'}},
  {rowId:'material-1',quantity:99,quantityBasis:'ignored, quantity known',allowance:{low:10,high:16,basis:'Typical 300 mL tube price, estimate only.'}},
  {rowId:'material-2',quantity:3,quantityBasis:'not requested',allowance:null}]});}});
 assert.equal(seen.rows.length,2);
 assert.equal(n,2);
 const q=calculateQuote(filled,[]);
 assert.equal(q.materials[0].quantity,45);
 assert.equal(q.materials[0].quantityEstimated,true);
 assert.match(q.materials[0].quantityBasis,/^Estimated: /);
 assert.deepEqual([q.materials[0].allowance.low,q.materials[0].allowance.high],[8,14]);
 assert.equal(q.materials[1].quantity,4);
 assert.deepEqual([q.materials[1].allowance.low,q.materials[1].allowance.high],[10,16]);
 assert.equal(q.materials[2].quantity,null);
 assert.equal(q.totals.materialsComplete,false);
 assert.ok(q.flags.some(f=>/estimated from assumed size/.test(f)));
});
test('no model call when nothing is missing',async()=>{
 const full={...draft,materials:[{...draft.materials[1],allowance:{low:10,high:16,basis:'Typical tube price estimate.'}}]};
 const r=await fillQuoteGaps({draft:full,quote:calculateQuote(full,[]),generate:()=>{throw Error('no call')}});
 assert.equal(r.filled,0);
});
import {ruleChecks} from '../src/sanity.mjs';
test('rule checks flag missing fixings, missing finish and oversized consumables',()=>{
 const q=(materials,assumptions=[])=>({title:'Shelf',assumptions,materials});
 const p=ruleChecks(q([{id:'m0',item:'1x10 pine board',quantity:2,unit:'board',lineTotal:40}],['Painted white'])).map(i=>i.problem);
 assert.ok(p.some(x=>/screws, nails/.test(x)));assert.ok(p.some(x=>/finish/.test(x)));
 const big=ruleChecks(q([{id:'m0',item:'Oak board',quantity:4,unit:'board',lineTotal:200},{id:'m1',item:'Wood screws',quantity:30,unit:'box',lineTotal:300}]));
 assert.ok(big.some(i=>i.rowId==='m1'));
 assert.deepEqual(ruleChecks(q([{id:'m0',item:'Oak board',quantity:4,unit:'board',lineTotal:200},{id:'m1',item:'Wood screws',quantity:1,unit:'box',lineTotal:12}])),[]);
});
