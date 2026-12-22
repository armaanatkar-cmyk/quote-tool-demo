// Safety net around objects the AI describes with a "recipe" (stairs, railings, custom pieces).
// 1. recipeProblems: the plain-code checks that say a recipe is probably WRONG (the AI gets one retry with the exact problem).
// 2. recipePicture: a picture of what the recipe draws, so the AI can look at it next to the real photo and say if they differ.
// Neither step prices anything; a recipe nobody has confirmed is only ever a drawing and a question.
import sharp from 'sharp';
import {constructChecks,TEMPLATES} from '../public/shapes.js';
import {constructOf} from '../public/layout-model.js';
import {frontView,topView,layoutGeometry} from '../public/measured-layout.js';

const recipes=layout=>(layout?.parts??[]).map((part,i)=>({part,i,recipe:constructOf(part)})).filter(r=>r.recipe&&r.recipe.template!=='unknown');
export const hasRecipe=layout=>recipes(layout).length>0;

/** Plain-English problems that mean a recipe is probably wrong (not just worth a look). */
export function recipeProblems(layout){
 return recipes(layout).flatMap(({part,recipe})=>constructChecks(recipe,{width:part.width,height:part.height,depth:part.depth,unit:part.unit,label:part.label}).filter(i=>i.level==='error').map(i=>i.text));
}

/** A PNG of the drawing the recipe makes (front view above the plan view), or null if it cannot be drawn. */
export async function recipePicture(layout){
 try{
  const geo=layoutGeometry(layout),front=frontView(layout,geo,'chk1'),top=topView(layout,geo,'chk2');
  const [a,b]=await Promise.all([front,top].map(v=>sharp(Buffer.from(v.svg),{density:96}).flatten({background:'#ffffff'}).png().toBuffer()));
  const [ma,mb]=await Promise.all([sharp(a).metadata(),sharp(b).metadata()]);
  const width=Math.max(ma.width,mb.width);
  return await sharp({create:{width,height:ma.height+mb.height,channels:3,background:'#ffffff'}}).composite([{input:a,left:0,top:0},{input:b,left:0,top:ma.height}]).png().toBuffer();
 }catch{return null;}
}

/**
 * Did an edit damage the recipes that were already there? A chat edit may change a recipe's numbers, but it must never
 * drop a working staircase, railing or custom object, split it into several parts, or turn it into an unknown object.
 * Returns plain-English problems (empty when the edit is safe).
 */
export function lostRecipes(before,after){
 const had=recipes(before),has=recipes(after);
 const problems=[];
 for(const template of TEMPLATES.filter(t=>t!=='unknown')){
  const was=had.filter(r=>r.recipe.template===template).length,now=has.filter(r=>r.recipe.template===template).length;
  if(now<was)problems.push(`the ${template==='pieces'?'custom object':template==='stair'?'staircase':template} recipe was lost (${was} before, ${now} now)`);
 }
 const unknownBefore=(before?.parts??[]).filter(p=>constructOf(p)?.template==='unknown').length;
 const unknownAfter=(after?.parts??[]).filter(p=>constructOf(p)?.template==='unknown').length;
 if(had.length&&unknownAfter>unknownBefore)problems.push(`${unknownAfter-unknownBefore} part${unknownAfter-unknownBefore>1?'s':''} became unknown objects`);
 return problems;
}

const STAIR_WORDS=/\b(straight|turn|turns|turning|turned|landing|platform|l[- ]?shape[d]?|corner|second flight|other flight|left side|right side|one flight|flights?)\b/i;
const STRAIGHT=/\b(straight|one flight|no turn|no landing|doesn.?t turn|does not turn|not turn|without (?:a )?(?:turn|landing))\b/i;
const STEPS=[/(\d+)\s*(?:steps?|risers?|stairs?|treads?)\s*(?:before|up to|until|then|and then|to the (?:landing|platform))/i,/(?:after|before)\s*(?:the\s*)?(\d+)\s*(?:steps?|risers?|stairs?|treads?)?/i];
const LANDING_SIZE=/(?:landing|platform)[^.\d]{0,30}?(\d+(?:\.\d+)?)\s*(?:in\b|inch|inches|")/i;
/**
 * Everything said about a staircase's shape, done by code so it is exact and the same every time: straight, or turning
 * left/right at a landing, how many steps come before it, and the landing size. The staircase stays ONE part; only its recipe
 * numbers change. A turning stair's footprint no longer matches the straight-run size on the diagram, so the part and overall
 * width and depth become unknown and are worked out from the steps. Anything with other numbers in it goes to the AI.
 * Returns {layout, reply} or null when the message is not about the staircase's shape (or changes nothing).
 */
export function stairShapeEdit(layout,request){
 const text=String(request??'');
 if(!STAIR_WORDS.test(text))return null;
 const i=(layout?.parts??[]).findIndex(p=>constructOf(p)?.template==='stair');
 if(i<0)return null;
 const c=constructOf(layout.parts[i]);
 let rest=text,lower=null,landing=null;
 for(const re of STEPS){const m=rest.match(re);if(m){lower=Number(m[1]);rest=rest.replace(m[0],' ');break;}}
 const lm=rest.match(LANDING_SIZE);if(lm){landing=Number(lm[1]);rest=rest.replace(lm[0],' ');}
 if(/\d/.test(rest))return null;
 const straight=STRAIGHT.test(text)&&!(lower||landing)&&!/\b(?:not|isn.?t|n.?t)\s+(?:a\s+)?straight\b/i.test(text),turning=!straight&&/\b(turn|turns|turning|turned|landing|platform|l[- ]?shape[d]?|second flight|other flight)\b/i.test(text);
 if(!straight&&!turning)return null;
 const was=c.shape??'straight',right=/\bright\b/i.test(text)&&!/\bleft\b/i.test(text);
 const shape=straight?'straight':(/\b(left|right)\b/i.test(text)?(right?'l_right':'l_left'):was!=='straight'?was:'l_left');
 const risers=c.risers;
 if(lower!=null&&!(Number.isInteger(lower)&&lower>=1&&lower<risers))return {layout:null,reply:`I can’t put the landing after ${lower} steps: the staircase has ${risers} risers in all, so the landing has to come after a number between 1 and ${risers-1}. Which number did you mean?`};
 const construct={...c,shape,shapeConfirmed:true};
 if(shape==='straight')delete construct.lowerRisers;
 else if(lower!=null)construct.lowerRisers=lower;
 else if(was==='straight')construct.lowerRisers=null;
 if(landing!=null&&shape!=='straight')construct.landing=landing;
 const changedShape=shape!==was;
 if(!changedShape&&c.shapeConfirmed&&lower==null&&landing==null)return null;
 const parts=layout.parts.map((p,k)=>k!==i?p:{...p,...(changedShape?{width:null,depth:null}:{}),construct});
 const next={...layout,overall:changedShape?{...layout.overall,width:null,depth:null}:layout.overall,parts};
 const dir=shape==='l_right'?'right':'left';
 const reply=shape==='straight'
  ?'Got it: the staircase is straight, with no landing.'
  :`I drew the staircase turning ${dir} at a landing${construct.lowerRisers?`, with ${construct.lowerRisers} steps before it`:`. I guessed that half the steps come before it, so tell me the real number`}. Check the drawing against your photo${construct.landing?'':', and tell me the landing size if you know it'}.`;
 return {layout:next,reply};
}

/** Stairs in a layout (never confirmed by anyone yet): [{part, construct}] */
const stairs=layout=>(layout?.parts??[]).map((part,i)=>({part,i,construct:constructOf(part)})).filter(r=>r.construct?.template==='stair');
/** Whatever an AI wrote, no staircase it read counts as confirmed: only the person (or the workshop) confirms a shape. */
export function unconfirmShapes(layout){
 for(const {construct} of stairs(layout))delete construct.shapeConfirmed;
 return layout;
}
export const stairLook=`Look ONLY at the staircase in these images and answer one question: does it turn? Answer ONLY JSON: {"turn":"none"|"left"|"right"|"unknown","stepsBeforeLanding":number|null,"why":"one short sentence"}. "none" means one straight run. "left" or "right" means that, climbing from the bottom, the stairs turn that way at a landing or platform (a second flight goes off in a new direction). Count the steps in the lower flight before the landing only if you can really see them, otherwise null. Use "unknown" when the photo does not show enough. A dimensioned side-elevation diagram shows only one run: it does NOT prove the stair is straight, so judge the turn from the photo.`;
/**
 * The AI's second, narrower look: does the staircase turn? It runs a few times and only a clear majority counts, so it can
 * suggest a shape for the person to confirm but never settles one. Returns {turn,lowerRisers} or null.
 */
export async function suggestStairTurn(photos,generate,{runs=3}={}){
 const answers=(await Promise.all(Array.from({length:runs},async()=>{
  try{
   const result=await generate({model:process.env.STAIR_LOOK_MODEL||'anthropic/claude-sonnet-5-5',maxRetries:1,timeout:60000,maxOutputTokens:1500,system:stairLook,messages:[{role:'user',content:[{type:'text',text:'Does the staircase turn? Images in order: '+JSON.stringify(photos.map(p=>p.name))},...photos.map(p=>({type:'image',image:Buffer.from(p.data,'base64'),mediaType:p.mediaType}))]}]});
   const raw=String(result.text??''),data=JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1));
   return ['none','left','right'].includes(data.turn)?{turn:data.turn,steps:Number.isInteger(data.stepsBeforeLanding)&&data.stepsBeforeLanding>0?data.stepsBeforeLanding:null}:null;
  }catch{return null;}
 }))).filter(Boolean);
 if(answers.length<2)return null;
 const tally={};for(const a of answers)tally[a.turn]=(tally[a.turn]??0)+1;
 const [turn,votes]=Object.entries(tally).sort((a,b)=>b[1]-a[1])[0];
 if(votes<2||votes<=answers.length/2)return null;
 const steps=answers.filter(a=>a.turn===turn&&a.steps).map(a=>a.steps);
 const lowerRisers=steps.length>=2&&steps.every(v=>v===steps[0])?steps[0]:null;
 return {turn,lowerRisers};
}
/** Apply a suggestion to a layout's straight staircases (still unconfirmed, so the person is asked). */
export function applyStairSuggestion(layout,suggestion){
 if(!suggestion||suggestion.turn==='none')return layout;
 for(const {construct} of stairs(layout)){
  if((construct.shape??'straight')!=='straight')continue;
  construct.shape=suggestion.turn==='right'?'l_right':'l_left';
  if(suggestion.lowerRisers&&suggestion.lowerRisers<construct.risers)construct.lowerRisers=suggestion.lowerRisers;
 }
 for(const p of layout.parts)if(p.construct?.template==='stair'&&p.construct.shape!=='straight'){p.width=null;p.depth=null;}
 if(stairs(layout).some(r=>r.construct.shape!=='straight')){layout.overall={...layout.overall,width:null,depth:null};}
 return layout;
}
