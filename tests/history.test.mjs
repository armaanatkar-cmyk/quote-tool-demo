import test from 'node:test';
import assert from 'node:assert/strict';
import {calibration,applyCalibration,jobRecord} from '../src/history.mjs';
const job=(title,low,high,actual)=>({title,estimate:{hoursLow:low,hoursHigh:high},actual:{hours:actual}});
test('needs two jobs; uses the median ratio; prefers similar jobs; clamps extremes',()=>{
 assert.equal(calibration([job('Slat wall',10,10,12)]).hoursFactor,null);
 assert.equal(calibration([job('Slat wall',10,10,12),job('Slat wall',20,20,26),job('Deck',10,10,30)],'accent slat wall').hoursFactor,1.25);
 assert.equal(calibration([job('A',10,10,50),job('B',10,10,60)]).hoursFactor,1.8);
});
test('calibration scales labour once and records why',()=>{
 const draft={assumptions:[],labor:[{task:'Install',hoursLow:10,hoursHigh:20,basis:'Estimate.'}]};
 const cal={hoursFactor:1.2,hoursJobs:3,similar:true};
 const once=applyCalibration(draft,cal);
 assert.deepEqual([once.labor[0].hoursLow,once.labor[0].hoursHigh],[12,24]);
 assert.match(once.labor[0].basis,/\+20%/);
 assert.deepEqual(applyCalibration(once,cal).labor[0].hoursHigh,24,'never applied twice');
 assert.equal(applyCalibration(draft,{hoursFactor:1.02,hoursJobs:2}),draft,'tiny differences are ignored');
});
test('a job record snapshots the estimate',()=>{
 const r=jobRecord('c',{id:'m',quote:{title:'T',location:'V',assumptions:[],totals:{hoursLow:10,hoursHigh:14,knownMaterials:100,priceLow:null},budget:{materialsLow:90,materialsHigh:120,low:1000,high:1400}}},{actualHours:15,actualMaterials:null,finalPrice:1500,notes:''});
 assert.deepEqual(r.estimate,{hoursLow:10,hoursHigh:14,materialsLow:90,materialsHigh:120,priceLow:1000,priceHigh:1400});
 assert.equal(r.actual.hours,15);
});
