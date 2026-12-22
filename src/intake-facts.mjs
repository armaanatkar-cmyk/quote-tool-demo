// Cabinets, drawers or pull-outs built UNDER the stairs are cabinetry, not stair work.
const UNDER_STAIRS=/(?:under|beneath|below)[\s-]+(?:the\s+)?(?:stairs?|staircase)|\bstair(?:case)?s?[\s-]+(?:storage|cabinets?|cabinetry|closet|drawers?|pull-?outs?)/gi;
/** Is the person talking about building or replacing a staircase (not a cabinet that merely says "30 in wide")? */
export const aboutStairs=(text)=>/\b(?:stair(?:s|case|way)?|treads?|risers?)\b/i.test(String(text??'').replace(UNDER_STAIRS,' '));

// Only accept facts supported by text the user actually supplied.
export function confirmedIntake(current, facts, messages, text='') {
 const result=structuredClone(current??{stair:{},answered:[]});result.stair??={};result.answered??=[];
 const supplied=[...messages.filter(m=>m.role==='user').map(m=>m.text),text].join('\n').toLowerCase();
 // The facts below are all staircase facts: "30 in wide" about a pantry is not a stair width.
 if(!aboutStairs(supplied))return result;
 for(const f of facts??[]){
  const e=String(f.evidence??'').trim().toLowerCase();if(e.length<3 || !supplied.includes(e))continue;
  const value=f.value;
  const choices={
   scope:{new_structure:/whole|entire|new staircase|rebuild/,tread_replacement:/treads? only|only.*treads?|just.*treads?/},
   railing:{included:/include|new railing|supply and install/,excluded:/no railing|without railing|exclude|leave.*out/,customer_supplied:/already have|customer.supplied|provide.*railing/},
   demolition:{included:/include|remove|dispos/,excluded:/no removal|exclude|leave.*out/},
   species:{red_oak:/red oak/,white_oak:/white oak/,other:/maple|pine|walnut|other wood/},
   layout:{straight:/straight/,landing:/landing/,winding:/winding|curved|spiral/},
  };
  if(choices[f.key]?.[value]?.test(e)){
   if(value==='included' && /\bno\b|\bnot\b|without|exclude/.test(e))continue;
   result.stair[f.key]=value;
   if(f.key==='layout' && value==='straight')result.stair.landings=0;
   continue;
  }
  const labels={widthIn:/width|wide/,totalRiseIn:/rise|floor.to.floor|total height/,treadDepthIn:/depth|deep/,treads:/treads|walking surfaces/,risers:/risers|vertical rises/,landings:/landings/};
  if(typeof value!=='number' || !labels[f.key]?.test(e))continue;
  const numbers=[...e.matchAll(/\d+(?:\.\d+)?/g)].map(m=>Number(m[0]));
  const lengths=['widthIn','totalRiseIn','treadDepthIn'].includes(f.key);
  const valid=numbers.some(n=>Math.abs(n-value)<.01 || (lengths && /feet|foot|\bft\b/.test(e) && Math.abs(n*12-value)<.01));
  if(valid && value>=0 && (value>0 || f.key==='landings'))result.stair[f.key]=value;
 }
 return result;
}

// Migrate older chats without treating previous assistant guesses as measurements.
export function seedIntake(current,messages){
 const text=messages.filter(m=>m.role==='user').map(m=>m.text).join('\n');
 const facts=[];
 for(const match of text.matchAll(/(?:whole|entire) staircase|treads? only|just (?:the )?treads?/gi))facts.push({key:'scope',value:/whole|entire/i.test(match[0])?'new_structure':'tread_replacement',evidence:match[0]});
 for(const match of text.matchAll(/(\d+(?:\.\d+)?)\s*n?(feet|foot|ft|inches|in)\s+(?:total\s+)?rise/gi))facts.push({key:'totalRiseIn',value:Number(match[1])*(/feet|foot|ft/i.test(match[2])?12:1),evidence:match[0]});
 for(const match of text.matchAll(/(\d+(?:\.\d+)?)\s*(inches|in|feet|ft)\s+wide/gi))facts.push({key:'widthIn',value:Number(match[1])*(/feet|ft/i.test(match[2])?12:1),evidence:match[0]});
 return confirmedIntake(current,facts,messages);
}
