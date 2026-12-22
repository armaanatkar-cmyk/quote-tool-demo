import {UserError} from './errors.mjs';
export function createKapsoClient({env=process.env,fetcher=fetch}={}){
 const phoneId=env.KAPSO_PHONE_NUMBER_ID, key=env.KAPSO_API_KEY;
 const recipient=(env.KAPSO_TEST_REVIEWER_PHONE||env.KAPSO_REVIEWER_PHONE||'').replace(/\D/g,'');
 const testing=Boolean(env.KAPSO_TEST_REVIEWER_PHONE);
 const config={enabled:Boolean(key&&/^\d+$/.test(phoneId??'')&&/^\d{8,15}$/.test(recipient)),testing,name:(testing?(env.KAPSO_TEST_REVIEWER_NAME||'Test reviewer'):(env.KAPSO_REVIEWER_NAME||'Reviewer')).slice(0,80),recipient,phoneId};
 async function request(path,options={}){
  const response=await fetcher('https://api.kapso.ai/meta/whatsapp/v24.0/'+path,{...options,headers:{'X-API-Key':key,...options.headers},signal:AbortSignal.timeout(20000)});
  let data;try{data=await response.json();}catch{throw new UserError('Kapso returned an unreadable response. Check the approval status before retrying.',502);}
  if(!response.ok){
   const code=data.error?.code;
   if(code===131047)throw new UserError(`${config.name} must message the connected WhatsApp number to reopen its 24-hour reply window before sending buttons.`,409);
   if(JSON.stringify(data.error??'').toLowerCase().includes('sandbox'))throw new UserError('The reviewer must activate a Kapso sandbox session for this number before it can receive approval requests.',409);
   throw new UserError(`Kapso could not complete the request (${response.status}${code?`, code ${code}`:''}). Check the connection and WhatsApp messaging window.`,502);
  }
  return data;
 }
 return {config,
  async sendReview({id,image,text}){
   const form=new FormData();form.set('messaging_product','whatsapp');form.set('file',new Blob([image],{type:'image/png'}),'design-review.png');
   const media=await request(`${phoneId}/media`,{method:'POST',body:form});
   if(!media.id)throw new UserError('Kapso did not confirm the image upload.',502);
   const result=await request(`${phoneId}/messages`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',to:config.recipient,type:'interactive',interactive:{type:'button',header:{type:'image',image:{id:media.id}},body:{text},action:{buttons:[{type:'reply',reply:{id:`design:${id}:yes`,title:'Sí, aprobar'}},{type:'reply',reply:{id:`design:${id}:no`,title:'Necesita cambios'}}]}}})});
   const messageId=result.messages?.[0]?.id;if(!messageId)throw new UserError('WhatsApp did not confirm sending. Check the conversation before retrying.',502);
   return messageId;
  },
  async sendText({text,replyTo}){
   const result=await request(`${phoneId}/messages`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',to:config.recipient,type:'text',text:{body:text},...(replyTo?{context:{message_id:replyTo}}:{})})});
   return result.messages?.[0]?.id??null;
  },
  async replies(since){
   const messages=[],seen=new Set();let after;
   for(let page=0;page<20;page++){
    const q=new URLSearchParams({since,limit:'100',fields:'kapso()'});if(after)q.set('after',after);
    const data=await request(`${phoneId}/messages?${q}`);messages.push(...(data.data??[]));
    const next=data.paging?.cursors?.after;
    if(!next || !data.data?.length || seen.has(next))break;
    seen.add(next);after=next;
    if(page===19)throw new UserError('Too many WhatsApp replies to check at once. Try refreshing approval status again.',503);
   }
   return messages;
  }
 };
}
