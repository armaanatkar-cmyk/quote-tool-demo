// Exercise the production agent/router through HTTP and the browser, replacing only model/network responses.
import {answer} from '../../src/agent.mjs';
import {rawDraft} from '../../src/quote.mjs';
export async function chatControlAgent(args){
 const base=args.chat.messages.findLast(m=>m.quote);
 return answer(args,{
  structured:async(schema,options)=>{
   if(schema.shape?.chatAction){
    const request=options.messages.at(-1).content;
    let chatAction;
    if(/fixed price to \$7,100 before tax/i.test(request))chatAction={action:'quote',recalculate:false,fixedPrice:{amount:7100}};
    else if(/Why is the left/i.test(request))chatAction={action:'question'};
    else if(/Make it bigger/i.test(request))chatAction={action:'clarify',clarification:'Which section should I resize, and to what width?'};
    else if(/cedar quantity to 32/i.test(request))chatAction={action:'quote',recalculate:false,materials:[{rowId:'material-0',quantity:32,unitPrice:25}]};
    else if(/10 worker-hours/i.test(request))chatAction={action:'quote',recalculate:false,labor:[{rowId:'labor-0',hoursLow:10,hoursHigh:10}]};
    else if(/worker-hour rate to \$90/i.test(request))chatAction={action:'quote',recalculate:false,settings:{hourlyRate:90,marginPercent:15}};
    else if(/Regenerate my quote/i.test(request))chatAction={action:'regenerate',recalculate:false};
    else if(/Just redraw/i.test(request))chatAction={action:'sketch'};
    else if(/left section 40|Left section, 44/i.test(request))chatAction={action:'both',recalculate:true};
    else chatAction={action:'clarify',clarification:'What should I change?'};
    return {chatAction,responseType:chatAction.action==='question'?'explanation':'quote',summary:'Updated cabinet project',questions:[],queries:[],urls:[],materials:[]};
   }
   if(schema.shape?.issues)return {issues:[]};
   if(schema.shape?.rows)return {rows:[]};
   if(schema.shape?.quote)return {reply:'The left section uses the width you requested.',questions:[],quote:options.system.includes('A quote table is REQUIRED')?rawDraft(base.quote):null};
   throw Error('Unexpected chat control fixture call');
  },
  editLayout:async layout=>{
   const next=structuredClone(layout),width=/44/.test(args.text)?44:/45/.test(args.text)?45:40;
   next.parts[0].width=width;next.overall.width=next.parts.reduce((n,p)=>n+p.width,0);
   return {request:true,layout:next,reply:'Updated the left section.'};
  },
  research:async()=>({sources:[],errors:[]}),decide:async()=>({answers:{needsReview:true}}),
 });
}
