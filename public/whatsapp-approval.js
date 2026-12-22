const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=n=>String(Math.round(n*100)/100);
const WHATSAPP='<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.2A9.7 9.7 0 0 0 3.7 16.9L2.3 21.7l4.9-1.3A9.7 9.7 0 1 0 12 2.2Zm0 17.7a8 8 0 0 1-4.1-1.1l-.3-.2-2.9.8.8-2.8-.2-.3A8 8 0 1 1 12 19.9Zm4.4-6c-.2-.1-1.4-.7-1.7-.8-.2-.1-.4-.1-.5.1l-.8.9c-.1.2-.3.2-.5.1a6.6 6.6 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.5-.4h-.5a.9.9 0 0 0-.7.3 2.8 2.8 0 0 0-.9 2.1 4.9 4.9 0 0 0 1 2.6 11.2 11.2 0 0 0 4.3 3.8c1.6.7 2.2.7 3 .6a2.6 2.6 0 0 0 1.7-1.2 2.1 2.1 0 0 0 .2-1.2c-.1-.1-.2-.2-.5-.3Z"/></svg>';
export function approvalCard({chatId,message,config,approval,draft=null}){
 draft??={};
 const current=approval?.messageId===message.id?approval:null;
 const low=draft.low??current?.hoursLow??message.approvalHours?.low??'',high=draft.high??current?.hoursHigh??message.approvalHours?.high??'';
 const unchanged=current && Number(low)===current.hoursLow && Number(high)===current.hoursHigh;
 const state=current&&!unchanged&&['approved','pending','sending'].includes(current.state)?'edited':current?.state??(approval?'stale':'new');
 const name=esc(config.name);
 const feedback=state==='rejected'?current.feedback:null;
 const heard=feedback?.messages?.length>0;
 // One short line per state; a card that has not been sent says nothing, the button is the message.
 const copy={
  approved:['Approved',`${name} approved.`],
  rejected:['Changes requested',!heard?`${name} asked for changes. Waiting for the details.`:feedback.analyzing?`Reading ${name}’s reply…`:`${name} asked for changes.`],
  pending:['Waiting',`Waiting for ${name} to reply.`],
  sending:['Sending…',''],
  unknown:['Check WhatsApp','The send was interrupted. Check WhatsApp before retrying.'],
  failed:['Not delivered','Sending failed. Check WhatsApp before trying again.'],
  stale:['Needs resending','The design changed.'],
  edited:['Not sent','Hours changed.'],
  new:['Not sent',''],
 }[state]??['Not sent',''];
 const approved=state==='approved',busy=['sending','pending'].includes(state);
 // Once sent, the form steps aside: resending is a deliberate, secondary action.
 const tucked=['pending','sending','approved'].includes(state)||(state==='rejected'&&heard);
 const crew=Number(low)>0&&Number(high)>=Number(low)?`${num(low/2)}${Number(high)!==Number(low)?'–'+num(high/2):''} h each`:'';
 const preview=`/api/chats/${encodeURIComponent(chatId)}/approval-preview?message=${encodeURIComponent(message.id)}`;
 const form=`<form data-whatsapp-send="${esc(message.id)}"><fieldset class="wa-hours"><legend>Total hours, both workers</legend><div class="wa-range"><label><span>From</span><input name="hoursLow" aria-label="Fewest total worker-hours" type="number" inputmode="decimal" min="0.01" max="10000" step="0.01" required value="${esc(low)}"></label><span class="wa-dash" aria-hidden="true">–</span><label><span>To</span><input name="hoursHigh" aria-label="Most total worker-hours" type="number" inputmode="decimal" min="0.01" max="10000" step="0.01" required value="${esc(high)}"></label></div><small data-crew-hint>${esc(crew)}</small></fieldset>
<button class="details-send wa-send" type="submit" ${busy?'disabled':''}>${WHATSAPP}${current?`Resend to ${name}`:`Send to ${name} for approval`}</button><p class="wa-error" data-whatsapp-error role="status"></p></form>`;
 const preview_=`<a class="wa-preview" href="${preview}" target="_blank" rel="noopener" title="Open the image that will be sent" aria-label="Open the design image"><img class="approval-preview" src="${preview}" alt="Design image sent on WhatsApp"></a>`;
 return `<section class="whatsapp-approval wa-state-${state}" aria-label="WhatsApp approval">
<header class="wa-head"><span class="wa-icon">${WHATSAPP}</span><div><h3>Review with ${name}</h3><p data-whatsapp-status role="status">${copy[1]}</p></div><span class="wa-pill">${copy[0]}${config.testing?'<span class="wa-test" title="Messages go to your test number"> · Test</span>':''}</span></header>
${heard&&!feedback.analyzing?feedbackHtml(feedback,config.name,true,message.measurementLayout?.layout.parts):''}
${approved?`<button type="button" class="details-send wa-generate" id="generate-quote">Generate quote <span aria-hidden="true">→</span></button>`:''}
${tucked?`<details class="wa-resend"><summary>${approved?'Change hours':'Resend'}</summary><div class="wa-body">${preview_}${form}</div></details>`:`<div class="wa-body">${preview_}${form}</div>`}${approved||busy?'':`<button type="button" class="text-button wa-skip" data-whatsapp-skip="${esc(message.id)}" title="Make the quote now with these hours, without ${name}’s approval">Skip WhatsApp review</button>`}</section>`;
}

const FIELD={width:'Width',height:'Height',depth:'Depth',quantity:'Quantity',fronts:'Fronts',shape:'Top shape',hours:'Hours',other:'Other'};
/** Section label for a change: 0 is the overall size, null applies to the whole design. */
export const changePlace=(change,parts=[])=>change.part===0?'Overall size':change.part?`${change.part}. ${parts[change.part-1]?.label??'Section '+change.part}`:'Whole design';
/** The reviewer's requested changes in English, with the original WhatsApp text underneath. */
export function feedbackHtml(feedback,name,compact=false,parts=[]){
 const a=feedback.analysis,changes=a?.changes??[];
 const list=changes.length?`<ol class="wa-changes">${changes.map(c=>`<li><span class="wa-change-where">${esc(changePlace(c,parts))} · ${esc(FIELD[c.field]??'Change')}</span><span>${esc(c.request)}</span></li>`).join('')}</ol>`:'';
 const note=feedback.analyzing?'<p class="wa-feedback-note" role="status">Reading the reply…</p>':feedback.analysisError?`<p class="wa-feedback-note">${esc(feedback.analysisError)}</p>`:'';
 const summary=!changes.length&&a?.summary?`<p class="wa-feedback-summary">${esc(a.summary)}</p>`:'';
 if(compact)return `<div class="wa-feedback is-compact"><p class="wa-feedback-line">${changes.length?`<strong>${changes.length} change${changes.length===1?'':'s'}:</strong> ${esc(changes.map(c=>c.request).join(' · '))}`:`“${esc(feedback.messages.at(-1).text)}”`}</p><div class="wa-feedback-actions"><button type="button" class="text-button" data-feedback-open>Details</button><button type="button" class="details-send" data-feedback-edit>Make these changes</button></div></div>`;
 const original=`<details class="wa-original"${!changes.length?' open':''}><summary>Original message in Spanish</summary>${feedback.messages.map(m=>`<blockquote lang="es">${esc(m.text)}</blockquote>`).join('')}</details>`;
 return `<div class="wa-feedback">${summary}${note}${list}${original}</div>`;
}
