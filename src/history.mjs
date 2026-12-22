import { UserError } from './errors.mjs';
import {z} from 'zod';
const taskActualSchema=z.object({task:z.string().trim().min(1).max(300),hours:z.number().finite().positive().max(1e5),crewSize:z.number().int().min(1).max(100),days:z.number().finite().positive().max(10000).nullable().default(null)}).strict();
export const jobInputSchema=z.object({
 messageId:z.string(),
 taskActuals:z.array(taskActualSchema).max(30).default([]),
 actualHours:z.number().finite().positive().max(1e5).nullable(),
 actualMaterials:z.number().finite().nonnegative().max(1e7).nullable(),
 finalPrice:z.number().finite().nonnegative().max(1e8).nullable(),
 notes:z.string().trim().max(600).default(''),
}).strict().superRefine((j,ctx)=>{
 if(j.actualHours===null && j.actualMaterials===null && j.finalPrice===null && !j.taskActuals.length)ctx.addIssue({code:'custom',message:'Enter at least one actual figure.'});
 if(new Set(j.taskActuals.map(t=>t.task)).size!==j.taskActuals.length)ctx.addIssue({code:'custom',message:'Record each task once.'});
 const sum=j.taskActuals.reduce((n,t)=>n+t.hours,0);
 if(j.actualHours!==null && sum>j.actualHours+0.01)ctx.addIssue({code:'custom',message:'Task hours cannot exceed total worker-hours.'});
});
const mid=(a,b)=>a==null||b==null?null:(a+b)/2;
// Snapshot of what was estimated, kept with the actual results so later changes to the quote cannot alter history.
export function jobRecord(chatId,message,input){
 const q=message.quote,b=q.budget??{};
 const actualTasks=(input.taskActuals??[]).map(t=>{const row=q.labor?.find(r=>r.task===t.task);if(!row)throw new UserError('Record tasks from this quote only.');return {...t,estimatedLow:row.calibrationBase?.low??row.hoursLow,estimatedHigh:row.calibrationBase?.high??row.hoursHigh};});
 return {chatId,messageId:message.id,title:q.title,location:q.location,assumptions:q.assumptions.slice(0,8),
  estimate:{hoursLow:q.labor?.length?q.labor.reduce((n,r)=>n+(r.calibrationBase?.low??r.hoursLow),0):q.totals.hoursLow,hoursHigh:q.labor?.length?q.labor.reduce((n,r)=>n+(r.calibrationBase?.high??r.hoursHigh),0):q.totals.hoursHigh,materialsLow:b.materialsLow??q.totals.knownMaterials,materialsHigh:b.materialsHigh??q.totals.knownMaterials,priceLow:q.totals.priceLow??b.low??null,priceHigh:q.totals.priceHigh??b.high??null},
  actual:{tasks:actualTasks,hours:input.actualHours??(actualTasks.length && actualTasks.length===q.labor?.length?actualTasks.reduce((n,t)=>n+t.hours,0):null),materials:input.actualMaterials,finalPrice:input.finalPrice},notes:input.notes,completedAt:new Date().toISOString()};
}
const words=t=>new Set(String(t??'').toLowerCase().match(/[a-z]{4,}/g)??[]);
const similarity=(a,b)=>{const x=words(a),y=words(b);if(!x.size||!y.size)return 0;let n=0;for(const w of x)if(y.has(w))n++;return n/Math.min(x.size,y.size);};
const median=v=>{const s=[...v].sort((a,b)=>a-b);const m=Math.floor(s.length/2);return s.length%2?s[m]:(s[m-1]+s[m])/2;};
// How far actual results ran from estimates. Prefers similar jobs; needs at least two jobs.
export function calibration(jobs,title=''){
 jobs=jobs.filter((j,i,all)=>!j.chatId || !j.messageId || all.findIndex(x=>x.chatId===j.chatId && x.messageId===j.messageId)===i);
 const usable=jobs.filter(j=>j.actual?.hours>0 && mid(j.estimate?.hoursLow,j.estimate?.hoursHigh)>0);
 const similar=usable.filter(j=>similarity(j.title,title)>=0.34);
 const pool=title?similar:usable;
 const matUsable=jobs.filter(j=>j.actual?.materials>0 && mid(j.estimate?.materialsLow,j.estimate?.materialsHigh)>0);
 const hoursFactor=(title?similar.length>=2:pool.length>=2)?Math.min(1.8,Math.max(0.6,median(pool.map(j=>j.actual.hours/mid(j.estimate.hoursLow,j.estimate.hoursHigh))))):null;
 const materialsFactor=matUsable.length>=2?Math.min(1.8,Math.max(0.6,median(matUsable.map(j=>j.actual.materials/mid(j.estimate.materialsLow,j.estimate.materialsHigh))))):null;
 const taskPools=new Map();
 const taskJobs=jobs.filter(j=>j.actual?.tasks?.length && (!title || similarity(j.title,title)>=.34));
 for(const job of taskJobs)for(const task of job.actual.tasks??[]){
  const baseline=mid(task.estimatedLow,task.estimatedHigh);
  if(!(baseline>0))continue;
  const key=task.task.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  const values=taskPools.get(key)??[];values.push(task.hours/baseline);taskPools.set(key,values);
 }
 const taskFactors=Object.fromEntries([...taskPools].filter(([,v])=>v.length>=2).map(([k,v])=>[k,{factor:Math.round(Math.min(1.8,Math.max(.6,median(v)))*100)/100,jobs:v.length}]));
 return {taskFactors,jobs:jobs.length,hoursJobs:pool.length,similar:similar.length>=2,hoursFactor:hoursFactor===null?null:Math.round(hoursFactor*100)/100,materialsFactor:materialsFactor===null?null:Math.round(materialsFactor*100)/100,
  examples:(similar.length?similar:usable).slice(0,4).map(j=>({title:j.title,estimatedHours:[j.estimate.hoursLow,j.estimate.hoursHigh],actualHours:j.actual.hours}))};
}
// Applies the learned hours factor to a draft's labour rows (before code calculates totals).
export function applyCalibration(draft,cal){
 if(!cal)return draft;
 let changed=false;
 const labor=draft.labor.map(r=>{
  if(r.calibrated || r.sourceId || /^Hours supplied by you/.test(r.basis))return r;
  const key=r.task.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  const task=cal.taskFactors?.[key];
  const f=task?.factor??cal.hoursFactor;
  if(!f || Math.abs(f-1)<.05)return r;
  changed=true;
  const pct=Math.round((f-1)*100),n=task?.jobs??cal.hoursJobs;
  return {...r,hoursLow:Math.round(r.hoursLow*f*10)/10,hoursHigh:Math.round(r.hoursHigh*f*10)/10,
   calibrationBase:{low:r.hoursLow,high:r.hoursHigh},basis:(r.basis+` Adjusted ${pct>0?'+':''}${pct}% from ${n} completed ${task?'matching tasks':'similar jobs'}.`).slice(0,600),calibrated:true};
 });
 if(!changed)return draft;
 return {...draft,labor,assumptions:[...draft.assumptions.filter(a=>!/^Hours adjusted /.test(a)).slice(0,14),'Hours adjusted from recorded comparable work; task history is preferred.']};
}
