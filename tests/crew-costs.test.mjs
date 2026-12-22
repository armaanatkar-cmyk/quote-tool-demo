import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateQuote } from '../src/quote.mjs';
import { createStore } from '../src/store.mjs';
import { priceSummary } from '../public/price-summary.js';
import { customerPrice } from '../src/print.mjs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const settings={hourlyRate:999,overheadPerHour:999,crewRates:{lead:50,helper:30},monthlyOverhead:8000,overheadPercent:10,wastePercent:0,marginPercent:0,weeklyMinimum:null};
const draft={title:'Wall',location:'Burnaby',assumptions:[],labor:[{task:'Install',hoursLow:16,hoursHigh:16,basis:'Two people work eight hours each.',sourceId:null,excerpt:null}],materials:[{item:'Cedar',quantity:1,unit:'board',unitPrice:null,currency:'CAD',sourceId:null,excerpt:null}]};
const quote=(s=settings)=>calculateQuote(draft,[],s,[{rowId:'materials-0',item:'Cedar',unit:'board',quantity:1,unitPrice:100}]);
test('a full two-person eight-hour day costs $640 without adding monthly payroll',()=>{
 const q=quote();
 assert.equal(q.settings.hourlyRate,40);
 assert.equal(q.settings.overheadPerHour,0);
 assert.equal(q.totals.laborLow,640);
 assert.equal(q.labor[0].costHigh,640);
 assert.equal(priceSummary(q).crewHours,8);
 assert.equal(priceSummary(q).labor,640);
});
test('overhead is a job contribution, never the full monthly $8000',()=>{
 const q=quote();
 assert.equal(q.totals.overheadLow,74);
 assert.equal(q.totals.priceLow,814);
 assert.equal(priceSummary(q).overheadContribution,74);
 assert.equal(quote({...settings,monthlyOverhead:16000}).totals.priceLow,814);
 assert.equal(quote({...settings,overheadPercent:0}).totals.priceLow,740);
 assert.equal(quote({...settings,crewRates:{lead:50,helper:31}}).totals.laborLow,648);
});
test('missing contribution is flagged and cannot become a customer quote',()=>{
 const q=quote({...settings,overheadPercent:null});
 assert.equal(q.totals.priceLow,null);
 assert.ok(q.budget.exclusions.includes('company overhead'));
 assert.match(customerPrice(q).error,/overhead contribution/);
 assert.equal(priceSummary(q).overheadMissing,true);
});
test('store upgrades business defaults once, preserving old quotes and later choices',async()=>{
 const folder=await mkdtemp(join(tmpdir(),'crew-costs-')); const path=join(folder,'test.db');
 let store;
 try {
  store=await createStore(path);
  const legacySettings={hourlyRate:75,overheadPerHour:15,wastePercent:10,marginPercent:20};
  await store.saveSettings(legacySettings);
  const chat=await store.createChat();
  const old=await store.append(chat.id,{role:'assistant',quote:calculateQuote(draft,[],legacySettings)});
  await store.db.run('DELETE FROM config WHERE id=5');
  store.close(); store=await createStore(path);
  assert.deepEqual((await store.chat(chat.id)).messages[0].quote,old.quote);
  const defaults=await store.settings();
  assert.deepEqual(defaults.crewRates,{lead:75,helper:31});
  assert.equal(defaults.wastePercent,10);
  assert.equal(defaults.marginPercent,10);
  assert.equal(Object.hasOwn(defaults,'overheadPercent'),false);
  assert.equal(defaults.monthlyOverhead,8000);
  await store.saveSettings({...defaults,overheadPercent:20});
  store.close(); store=await createStore(path);
  assert.equal((await store.settings()).overheadPercent,20);
 } finally {store?.close();await rm(folder,{recursive:true,force:true});}
});

test('a crew week is never priced under the $5,000 weekly minimum',()=>{
 const {weeklyMinimum,...withDefault}=settings;
 const day=quote(withDefault);
 assert.equal(day.totals.priceLow,1000,'one two-person day is a fifth of a crew week');
 assert.ok(day.flags.some(f=>/minimum of \$5,000 per crew week/.test(f)));
 assert.equal(quote({...settings,weeklyMinimum:3000}).totals.priceLow,814,'a lower floor does not raise a price already above it');
});

test('default crew: $75 lead + $31 helper, $8,000 monthly overhead spread over crew hours',()=>{
 const defaults={hourlyRate:53,overheadPerHour:23.08,crewRates:{lead:75,helper:31},monthlyOverhead:8000,wastePercent:0,marginPercent:0,weeklyMinimum:null};
 const q=calculateQuote(draft,[],defaults,[{rowId:'materials-0',item:'Cedar',unit:'board',quantity:1,unitPrice:100}]);
 // 16 worker-hours = 8 crew-hours: labour 8 x $106, overhead 8 x ~$46.15, materials $100
 assert.equal(q.totals.laborLow,848);
 assert.equal(q.totals.overheadLow,369.28);
 assert.equal(q.totals.priceLow,1317.28);
});
