// Shared wording for new agent replies and existing conversations.
export function projectQuestions(questions,{layout=null,analysis=null,confirmed=false}={}){
 const unit=layout?.overall?.unit??'';
 const issues=[...(layout?.issues??[]),...(analysis?.needsConfirmation??[]),...(analysis?.observations??[])];
 return questions.map(q=>{
  let label=q.label.replace(/^Please clarify:\s*/i,'');
  if(/two.*height|height.*two|height.*numbers/i.test(label)&&(!/[0-9]/.test(label)||/^Please clarify:/i.test(q.label)||!label.trim().endsWith('?'))){
   const evidence=issues.find(s=>/height/i.test(s)&&(s.match(/\d+(?:\.\d+)?/g)??[]).length>=2);
   const values=[...new Set((evidence??label).match(/\d+(?:\.\d+)?/g)??[])];
   if(values.length>=2)label=`The sketch shows ${values.map(n=>`${n}${unit?' '+unit:''}`).join(' and ')}${/right/i.test(evidence)?' at the right side':''}. What does each number measure?`;
   else label='Which sketch height label needs clarifying? Please include the number and what it measures.';
  }
  if(/width|wide/i.test(label)&&layout?.parts?.length&&!/\b(inner|inside|drawer|shelf|shelves|opening|clearance)\b/i.test(label)){
   if(/\b(overall|total)\b/i.test(label)&&layout.overall.width!=null){
    if(confirmed)return null;
    return {...q,label:`The current design is ${layout.overall.width} ${layout.overall.unit} wide overall. Can I use that design size, or would you like to change it?`};
   }
   const directions=['left','cent(?:re|er)|middle','right'].filter(d=>new RegExp(d,'i').test(label));
   if(!directions.length&&!/\b(section|bay|cabinet|unit|box)\b/i.test(label))return {...q,label};
   const relevant=layout.parts.filter(p=>!directions.length||directions.some(d=>new RegExp(d,'i').test(p.label)));
   if(relevant.length&&relevant.every(p=>p.width!=null)){
    if(confirmed)return null;
    label=`The current design uses ${relevant.map(p=>`${p.width} ${p.unit} for ${p.label.toLowerCase()}`).join(' and ')}. Can I use those design sizes, or would you like to change them?`;
   }
  }
  return {...q,label};
 }).filter(Boolean);
}
export const questionText=(questions,context)=>projectQuestions(questions,context).map(q=>q.label).join('\n\n');
