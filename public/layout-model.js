// Shared geometry rules: live editor and saved drawings use the same calculations.
const MM={mm:1,cm:10,in:25.4,ft:304.8};
export function fillSlopeHeights(layout){
 if(layout.arrangement!=='side_by_side')return layout;
 const parts=layout.parts.map(p=>{const next={...p};if(next.slope==='continue'){delete next.slope;delete next.lowHeight;delete next.slopeRun;}return next;}),mm=p=>MM[p.unit];
 const at=(p,v)=>v==null?null:v*mm(p),near=(a,b)=>a!=null&&b!=null&&Math.abs(a-b)<=15;
 // Sloped sections in a row share one stair line, so they must all fall the same way. Neighbouring
 // heights show which way: a section whose high end meets the next one's low end rises to the right.
 const sloped=parts.map(p=>Boolean(p.slope&&p.slope!=='none'&&p.slopeRun==null));
 for(let i=0;i<parts.length;i++){
  if(!sloped[i])continue;
  let j=i;while(j+1<parts.length&&sloped[j+1])j++;
  const run=parts.slice(i,j+1);
  let rises=0;
  for(let k=0;k+1<run.length;k++){
   const [a,b]=[run[k],run[k+1]];
   // Heights as read are [low end, high end]; whichever pairing joins up gives the direction.
   if(near(at(a,a.height),at(b,b.lowHeight)))rises++;else if(near(at(a,a.lowHeight),at(b,b.height)))rises--;
  }
  const right=parts[j+1],left=parts[i-1],top=Math.max(...run.map(p=>at(p,p.height)??0));
  if(!rises&&right&&!sloped[j+1]&&at(right,right.height)>top)rises=1;
  else if(!rises&&left&&!sloped[i-1]&&at(left,left.height)>top)rises=-1;
  if(rises)for(const p of run)p.slope=rises>0?'down_left':'down_right';
  i=j;
 }
 // Contiguous runs of sloped sections that fall the same way.
 for(let start=0;start<parts.length;){
  const dir=parts[start].slope;
  if(!dir||dir==='none'||parts[start].slopeRun!=null){start++;continue;}
  let end=start;while(end+1<parts.length&&parts[end+1].slope===dir&&parts[end+1].slopeRun==null)end++;
  const run=parts.slice(start,end+1);
  if(run.every(p=>p.width!=null)){
   // Heights in mm along the run, measured from its low end.
   const ordered=dir==='down_left'?run:[...run].reverse();
   const lowEnd=ordered[0].lowHeight!=null?ordered[0].lowHeight*mm(ordered[0]):null;
   const highEnd=ordered.at(-1).height!=null?ordered.at(-1).height*mm(ordered.at(-1)):null;
   const widths=ordered.map(p=>p.width*mm(p)),total=widths.reduce((a,b)=>a+b,0);
   if(lowEnd!=null&&highEnd!=null&&highEnd>lowEnd&&total>0){
    let at=0;const filled=[];
    ordered.forEach((p,i)=>{
     const low=lowEnd+(highEnd-lowEnd)*at/total;at+=widths[i];const high=lowEnd+(highEnd-lowEnd)*at/total;
     const round=v=>Math.round(v/mm(p)*10)/10;
     // The ends are measurements; every join in between sits on the same straight stair line.
     if(i>0&&p.lowHeight!==round(low)){p.lowHeight=round(low);filled.push(p.label);}
     if(i<ordered.length-1&&p.height!==round(high)){p.height=round(high);filled.push(p.label);}
    });
    if(filled.length)layout={...layout,issues:[...layout.issues,`Heights along the slope were worked out from its two end heights (${[...new Set(filled)].join(', ')}). Check them.`].slice(0,16)};
    // A taller section on the high side: the stair line carries on into its top corner until it reaches the
    // section's full height, so the whole unit reads as one smooth slope (as built under real stairs).
    // A section the person set to a flat top (slope 'none') keeps its step.
    const next=dir==='down_left'?parts[end+1]:parts[start-1];
    const rate=(highEnd-lowEnd)/total;
    if(next&&next.width!=null&&next.height!=null&&(next.slope==null||(next.slope===dir&&next.slopeRun!=null))){
     const tall=next.height*mm(next),runMm=(tall-highEnd)/rate;
     if(tall>highEnd&&runMm<next.width*mm(next)){
      const round=v=>Math.round(v/mm(next)*10)/10;
      const before=JSON.stringify([next.slope,next.lowHeight,next.slopeRun]);
      Object.assign(next,{slope:dir,lowHeight:round(highEnd),slopeRun:round(runMm)});
      if(before!==JSON.stringify([next.slope,next.lowHeight,next.slopeRun]))layout={...layout,issues:[...layout.issues,`The slope carries on into ${next.label} until it reaches full height. Set its top shape to Flat if it should step up instead.`].slice(0,16)};
     }
    }
   }
  }
  start=end+1;
 }
 return {...layout,parts};
}

/** How many copies of a section the drawing shows (more than 16 in total are drawn once, with a ×n badge). */
export const copiesOf=(layout,p)=>layout.parts.reduce((n,q)=>n+(q.quantity??1),0)<=16?(p.quantity??1):1;
// One stair line is shared by neighbouring sections only in a plain row; every other layout edits each section on its own.
const chained=layout=>layout.arrangement==='side_by_side'&&layout.parts.every(p=>(p.quantity??1)===1);
/** Keep the overall sizes in step with the sections after an edit: a row adds widths, a stack adds heights. */
export function syncOverall(layout,key){
 if(isComposed(layout))return layout;
 const {parts,arrangement}=layout,stacked=arrangement==='stacked',q=p=>p.quantity??1;
 if(key==='width'&&parts.every(p=>p.width!=null))layout.overall.width=stacked?Math.max(...parts.map(p=>p.width)):parts.reduce((n,p)=>n+p.width*q(p),0);
 else if(key==='height'){
  if(!stacked)layout.overall.height=Math.max(...parts.map(p=>p.height??0));
  else if(parts.every(p=>p.height!=null))layout.overall.height=parts.reduce((n,p)=>n+p.height*q(p),0);
 }else if(key==='depth')layout.overall.depth=Math.max(...parts.map(p=>p.depth??0));
 return layout;
}

/** Direct manipulation in the layout's current unit. No AI or pixel-derived site measurements. */
export function dragLayout(input,{kind,index=0,delta,front}){
 const layout=structuredClone(input),parts=layout.parts;
 if(!Number.isFinite(delta)||!parts[index])return layout;
 const min=1/MM[layout.overall.unit]*10; // 10 mm minimum keeps handles from crossing.
 const p=parts[index],chain=chained(layout),stacked=layout.arrangement==='stacked',copies=part=>copiesOf(layout,part);
 if(isComposed(layout)){
  // Whole-wall drawings: one object changes size; anything placed relative to it follows when redrawn.
  const key={width:'width',height:'height',depth:'depth'}[kind];
  if(key)p[key]=Math.max(min,(p[key]??min)+delta);
  return layout;
 }
 if(chain&&kind==='low'&&p.slope==='down_left'&&p.slopeRun!=null&&parts[index-1]?.slope==='down_left')return dragLayout(layout,{kind:'height',index:index-1,delta});
 if(chain&&['height','low'].includes(kind)&&p.slope==='down_right'){
  const flip=p=>({...p,slope:p.slope==='down_right'?'down_left':p.slope==='down_left'?'down_right':p.slope});
  const mirrored={...layout,parts:parts.toReversed().map(flip)};
  const result=dragLayout(mirrored,{kind,index:parts.length-1-index,delta});
  return {...result,parts:result.parts.toReversed().map(flip)};
 }
 if(kind==='depth'){
  p.depth=Math.max(min,(p.depth??min)+delta);syncOverall(layout,'depth');
  return fillSlopeHeights(layout);
 }
 if(kind==='front'){
  // A split between stacked fronts: the front below grows, the one above gives way (the top front fills to the top).
  const stack=p.stack,k=front;
  if(!stack?.[k]||k<1||stack.some((f,n)=>n>0&&f.height==null))return layout;
  const low=p.slope&&p.slope!=='none'&&p.lowHeight!=null?Math.min(p.height,p.lowHeight):p.height;
  const above=k>1?stack[k-1].height:low-stack.slice(1).reduce((n,f)=>n+f.height,0);
  const change=Math.max(min-stack[k].height,Math.min(above-min,delta));
  stack[k].height+=change;if(k>1)stack[k-1].height-=change;
  return layout;
 }
 if(kind==='divider'&&parts[index+1]){
  // The shared wall moves by delta in total; a section shown as several copies shares that move between them.
  const next=parts[index+1],a=copies(p),b=copies(next);
  if(stacked){
   // Moving the wall up shortens the section above (listed first) and lengthens the one below.
   const floor=p.slope&&p.slope!=='none'?(p.lowHeight??0):0,move=Math.max(-(next.height-min)*b,Math.min((p.height-floor-min)*a,delta));
   p.height-=move/a;next.height+=move/b;
  }else{
   const move=Math.max(-(p.width-min)*a,Math.min((next.width-min)*b,delta));
   p.width+=move/a;next.width-=move/b;
  }
 }else if(kind==='width'){
  // In a row the right edge carries every copy with it; in a stack each section's width is its own.
  const change=Math.max(min-p.width,stacked?delta:delta/copies(p));p.width+=change;
  syncOverall(layout,'width');
 }else if(kind==='low'){
  if(chain&&p.slope==='down_left'&&p.slopeRun==null){let first=index,last=index;while(first>0&&parts[first-1].slope==='down_left'&&parts[first-1].slopeRun==null)first--;while(last+1<parts.length&&parts[last+1].slope==='down_left'&&parts[last+1].slopeRun==null)last++;const total=parts.slice(first,last+1).reduce((n,p)=>n+p.width,0),position=parts.slice(first,index).reduce((n,p)=>n+p.width,0),ratio=position/total,high=parts[last].height;if(total>0&&high!=null)parts[first].lowHeight=Math.max(min,Math.min(high-min,((p.lowHeight??min)+delta-high*ratio)/(1-ratio)));}
  else p.lowHeight=Math.max(min,Math.min((p.height??min)-min,(p.lowHeight??min)+delta));
 }else if(kind==='height'){
  const dir=p.slope;
  if(chain&&dir==='down_left'&&p.slopeRun==null){
   let first=index,last=index;
   while(first>0&&parts[first-1].slope===dir&&parts[first-1].slopeRun==null)first--;
   while(last+1<parts.length&&parts[last+1].slope===dir&&parts[last+1].slopeRun==null)last++;
   const run=parts.slice(first,last+1),low=run[0].lowHeight;
   const total=run.reduce((n,p)=>n+p.width,0),position=parts.slice(first,index+1).reduce((n,p)=>n+p.width,0);
   if(low!=null&&position>0)parts[last].height=Math.max(low+min,parts[last].height+delta*total/position);
   else p.height=Math.max(min,p.height+delta);
  }else p.height=Math.max((p.lowHeight??0)+min,p.height+(stacked?delta/copies(p):delta));
  syncOverall(layout,'height');
 }
 const result=fillSlopeHeights(layout);
 syncOverall(result,'height');
 return result;
}

export function connectLayoutTops(input){
 const layout=structuredClone(input);
 if(layout.arrangement!=='side_by_side'||layout.parts.length<2)return layout;
 const parts=layout.parts,sloped=parts.map((p,i)=>p.slope&&p.slope!=='none'&&p.slopeRun==null?i:-1).filter(i=>i>=0);
 const first=sloped[0]??0,last=sloped.at(-1)??parts.length-1;
 const direction=parts[first].slope==='down_right'?'down_right':'down_left';
 for(let i=first;i<=last;i++){parts[i].slope=direction;delete parts[i].slopeRun;}
 if(parts[first].lowHeight==null)parts[first].lowHeight=Math.min(parts[first].height,parts[last].height)*0.5;
 if(last+1<parts.length){parts[last+1].slope='continue';delete parts[last+1].slopeRun;}
 const connected=fillSlopeHeights(layout);
 // If the carried slope cannot reach the tall top within that bay, use one
 // continuous line across the full run instead of leaving a vertical step.
 if(last+1<parts.length&&!connected.parts[last+1].slope){
  for(let i=first;i<parts.length;i++){parts[i].slope=direction;delete parts[i].slopeRun;}
  return fillSlopeHeights(layout);
 }
 return connected;
}

// ── Whole-wall designs (arrangement 'composed') ────────────────────────────────────────────────────────────
// Every object says what it is, whether it is built, which group it belongs to and where it sits. One fixed set
// of rules (no AI) turns those into exact positions, so the same description always gives the same drawing.
const WALL_KINDS=new Set(['wall_panel','slat_wall','shelf','tv','window']);
const PANEL_KINDS=new Set(['wall_panel','slat_wall']);
export const isComposed=layout=>layout?.arrangement==='composed';
/** A clear name beats a vague kind: "Wood slat accent wall" saved as a plain panel, or "TV" saved as an appliance. */
import { expandConstruct, constructChecks, arrangeSolids } from './shapes.js';
/** The recipe of a part. A stair, railing or custom object with no recipe (or any "other" thing) is an unknown placeholder, never a cabinet. */
export function constructOf(p){
 if(p.construct)return p.construct;
 return ['stair','railing','custom','other'].includes(p.kind)?{template:'unknown',description:String(p.label??'Unknown object')}:null;
}
/** Plain questions about every recipe in the drawing (steps that don't add up, floating pieces, "what is this?"). */
export function constructIssues(layout){
 return layout.parts.flatMap(p=>{const c=constructOf(p);return c?constructChecks(c,{width:p.width,height:p.height,depth:p.depth,unit:p.unit,label:p.label}).map(i=>i.text):[];});
}
export function kindOf(p){
 const k=p.kind,name=String(p.label??'');if(!k)return k;
 if(['wall_panel','other'].includes(k)&&/\bslat/i.test(name))return 'slat_wall';
 if(['appliance','other'].includes(k)&&/fire ?place/i.test(name))return 'fireplace';
 if(['appliance','other'].includes(k)&&/\b(tv|television)\b/i.test(name))return 'tv';
 return k;
}
const withKinds=layout=>layout.parts.every(p=>kindOf(p)===p.kind)?layout:{...layout,parts:layout.parts.map(p=>({...p,kind:kindOf(p)}))};
// Things a carpenter shows but does not build or price unless the part says otherwise.
const SHOWN_KINDS=new Set(['tv','fireplace','appliance','window']);
/** Whether a part is built and priced: an explicit inQuote wins; a TV, insert, appliance or window defaults to no. */
export const inQuoteOf=p=>p.inQuote??!SHOWN_KINDS.has(kindOf(p));
/** Sizes in mm for each part (first copy). An unknown size gets a typical one for its kind, flagged as a guess. */
export function compositionSizes(layout){
 layout=withKinds(layout);
 const o=layout.overall,ou=MM[o.unit],W=o.width!=null?o.width*ou:null,H=o.height!=null?o.height*ou:null,D=o.depth!=null?o.depth*ou:null;
 return layout.parts.map(p=>{
  const u=MM[p.unit],kind=p.kind??'cabinet',panel=PANEL_KINDS.has(kind);
  const w=p.width!=null?p.width*u:null,h=p.height!=null?p.height*u:null,d=p.depth!=null?p.depth*u:null;
  const c=constructOf(p),made=c?expandConstruct(c,{width:p.width,height:p.height,depth:p.depth,unit:p.unit}):null;
  // A recipe's real pieces decide its size. An unknown thing is a dashed placeholder at the stated size (a typical size, flagged, when none is given).
  if(made?.solids.length){const ph=c.template==='unknown';return {w:made.bbox.w,h:made.bbox.h,d:made.bbox.d,guessW:ph&&w==null,guessH:ph&&h==null,guessD:ph&&d==null,solids:arrangeSolids(made.solids,{hidden:p.hidden,shifts:p.shifts,unit:p.unit})};}
  const fw=panel?W??2400:{shelf:600,tv:1400,window:900,door:900,countertop:W??1800,fireplace:1500}[kind]??600;
  const fh=panel?H??2400:{shelf:40,tv:800,countertop:40,window:1200,door:2030,fireplace:450}[kind]??760;
  const fd={shelf:250,tv:60,wall_panel:20,slat_wall:40,window:100,door:40,countertop:D??600,fireplace:300}[kind]??D??600;
  return {w:w??fw,h:h??fh,d:d??fd,guessW:w==null,guessH:h==null,guessD:d==null};
 });
}
const norm=s=>String(s??'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const SPECIAL_REFS=new Set(['wall','floor','ceiling','room','overall']);
const KIND_WORDS={tv:/\b(tv|television|screen)\b/,fireplace:/\b(fire ?place|insert)\b/,shelf:/\bshel(f|ves)\b/,countertop:/\b(counter ?top|counter|top)\b/,slat_wall:/\bslat/,wall_panel:/\b(panel|accent|feature)\b/,window:/\bwindow/,door:/\bdoor\b/,cabinet:/\b(cabinet|base|credenza|vanity)\b/};
/** Which part a relation points at: exact label, then a label containing it, then a kind it names. */
export function findPart(layout,ref,self=-1){
 const r=norm(ref);if(!r)return -1;if(SPECIAL_REFS.has(r))return r==='room'||r==='overall'?'wall':r;
 const parts=layout.parts,others=parts.map((p,k)=>k).filter(k=>k!==self);
 let hit=others.find(k=>norm(parts[k].label)===r);
 // A group name ("on top of the Base unit") means the whole group.
 const group=parts.find((p,k)=>k!==self&&p.group&&norm(p.group)===r&&parts[self]?.group!==p.group)?.group;
 if(hit==null&&group)return 'g:'+group;
 hit??=others.find(k=>norm(parts[k].label).includes(r)||r.includes(norm(parts[k].label)));
 hit??=others.find(k=>Object.entries(KIND_WORDS).some(([kind,re])=>parts[k].kind===kind&&re.test(r)));
 hit??=others.find(k=>{const words=r.split(' ').filter(w=>w.length>2);return words.length&&words.every(w=>norm(parts[k].label).includes(w.replace(/s$/,'')));});
 return hit??-1;
}
const X_RELS=new Set(['left_of','right_of','center_x','align_left','align_right']);
const Y_RELS=new Set(['on_floor','on_top_of','above','below','center_y','align_top','align_bottom']);
/**
 * Resolve every part's position (mm): x from the left edge, y from the floor to its bottom, z from the wall to its back.
 * Explicit offsets win; then relations; then defaults (cabinets on the floor in list order, a group's pieces side by
 * side, a TV or shelf that only says "in front of" or "inside" centred on what it refers to). Anything the rules had
 * to guess is flagged, and a plain question is returned for it.
 */
export function placeParts(layout,sizes=compositionSizes(layout)){
 layout=withKinds(layout);
 const parts=layout.parts,o=layout.overall,ou=MM[o.unit],n=parts.length;
 const known=sizes.map((s,i)=>parts[i].x!=null?parts[i].x*MM[parts[i].unit]+s.w:s.w);
 const W=o.width!=null?o.width*ou:Math.max(...known,1),H=o.height!=null?o.height*ou:Math.max(...sizes.map(s=>s.h),1);
 const pos=parts.map((p,i)=>{const u=MM[p.unit];return {x:p.x!=null?p.x*u:null,y:p.y!=null?p.y*u:null,z:p.z!=null?p.z*u:null,guessX:false,guessY:false,soft:false};});
 const questions=[],missing=new Set();
 const refOf=(i,r)=>{const k=r.ref==null?(['on_floor','on_wall'].includes(r.rel)?'floor':-1):findPart(layout,r.ref,i);if(k===-1&&r.ref!=null&&!missing.has(i+'|'+r.ref)){missing.add(i+'|'+r.ref);questions.push(`${parts[i].label}: it’s placed by “${r.ref}”, which isn’t in the drawing. Where does it go?`);}return k;};
 const gapOf=(i,r)=>(r.gap??0)*MM[parts[i].unit];
 const members=k=>parts.map((p,j)=>j).filter(j=>parts[j].group===k.slice(2));
 const boxOf=k=>{
  if(k==='wall'||k==='floor'||k==='ceiling')return {x:0,y:0,w:W,h:H,guessX:false,guessY:false};
  if(typeof k==='string'){
   // A group's box covers all its pieces (every copy), once each one has a position.
   const m=members(k);if(m.some(j=>pos[j].x==null||pos[j].y==null))return {x:null,y:null,w:0,h:0};
   const ends=m.map(j=>{const c=Math.max(0,(parts[j].quantity??1)-1),[dx,dy]=copyOffset(parts[j],sizes[j],c);return [pos[j].x,pos[j].y,pos[j].x+dx+sizes[j].w,pos[j].y+dy+sizes[j].h];});
   const x=Math.min(...ends.map(e=>e[0])),y=Math.min(...ends.map(e=>e[1]));
   return {x,y,w:Math.max(...ends.map(e=>e[2]))-x,h:Math.max(...ends.map(e=>e[3]))-y,guessX:m.some(j=>pos[j].guessX),guessY:m.some(j=>pos[j].guessY),soft:m.some(j=>pos[j].soft||sizes[j].guessW||sizes[j].guessH)};
  }
  return {x:pos[k].x,y:pos[k].y,w:sizes[k].w,h:sizes[k].h,guessX:pos[k].guessX,guessY:pos[k].guessY,soft:pos[k].soft||sizes[k].guessW||sizes[k].guessH};
 };
 const tryX=(i,r)=>{
  const k=refOf(i,r);if(k===-1)return null;const b=boxOf(k),w=sizes[i].w,g=gapOf(i,r);if(b.x==null)return null;
  const x={left_of:b.x-w-g,right_of:b.x+b.w+g,center_x:b.x+(b.w-w)/2,align_left:b.x+g,align_right:b.x+b.w-w-g}[r.rel];
  return x==null?null:{x,guess:b.guessX,soft:b.soft};
 };
 const tryY=(i,r)=>{
  if(r.rel==='on_floor')return {y:gapOf(i,r),guess:false};
  const k=refOf(i,r);if(k===-1)return null;const b=boxOf(k),h=sizes[i].h,g=gapOf(i,r);
  if(k==='floor')return {y:g,guess:false};
  if(k==='ceiling'&&r.rel==='align_top')return {y:H-h-g,guess:false};
  if(b.y==null)return null;
  const y={on_top_of:b.y+b.h+g,above:b.y+b.h+g,below:b.y-h-g,center_y:b.y+(b.h-h)/2,align_top:b.y+b.h-h-g,align_bottom:b.y+g}[r.rel];
  return y==null?null:{y,guess:b.guessY,soft:b.soft};
 };
 const rels=i=>parts[i].place??[];
 // "Right of the slat wall" for a TV or shelf means on it (it would otherwise hang off the wall's edge).
 const besidePanel=(i,r)=>{if(!['left_of','right_of'].includes(r.rel)||PANEL_KINDS.has(parts[i].kind))return false;const k=findPart(layout,r.ref,i);return typeof k==='number'&&k>=0&&PANEL_KINDS.has(parts[k].kind)&&WALL_KINDS.has(parts[i].kind??'cabinet')||typeof k==='number'&&k>=0&&PANEL_KINDS.has(parts[k].kind)&&(parts[i].place??[]).some(q=>q.rel==='on_wall');};
 const holder=i=>rels(i).find(r=>['inside','in_front_of'].includes(r.rel));
 for(let guard=0;guard<4*n+8;guard++){
  let changed=false;
  for(let i=0;i<n;i++){
   for(const r of rels(i)){
    if(pos[i].x==null&&X_RELS.has(r.rel)&&!besidePanel(i,r)){const t=tryX(i,r);if(t){pos[i].x=t.x;pos[i].guessX=t.guess;pos[i].soft||=Boolean(t.soft);changed=true;}}
    if(pos[i].y==null&&Y_RELS.has(r.rel)){const t=tryY(i,r);if(t){pos[i].y=t.y;pos[i].guessY=t.guess;pos[i].soft||=Boolean(t.soft);changed=true;}}
   }
   // Something inside or in front of another part is centred on it unless told otherwise.
   const h=holder(i);
   if(h&&(pos[i].x==null||pos[i].y==null)){const k=refOf(i,h);if(k!==-1){const b=boxOf(k);
    if(pos[i].x==null&&b.x!=null){pos[i].x=b.x+(b.w-sizes[i].w)/2;pos[i].guessX=b.guessX;changed=true;}
    if(pos[i].y==null&&b.y!=null){pos[i].y=b.y+(b.h-sizes[i].h)/2;pos[i].guessY=b.guessY;changed=true;}}}
  }
  if(changed)continue;
  // Nothing more follows from the relations: fill in one default, in list order, and go round again.
  const i=pos.findIndex(p=>p.x==null||p.y==null);if(i<0)break;
  const p=parts[i],kind=p.kind??'cabinet',wall=WALL_KINDS.has(kind)||rels(i).some(r=>r.rel==='on_wall');
  const held=holder(i)?findPart(layout,holder(i).ref,i):-1;
  if(typeof held==='number'&&held>=0&&(pos[held].x==null||pos[held].y==null)){
   // Wait for the part it sits in: place that one first.
   const k=held;
   if(pos[k].y==null){pos[k].y=0;pos[k].guessY=WALL_KINDS.has(parts[k].kind);}
   if(pos[k].x==null){pos[k].x=0;pos[k].guessX=true;}
   continue;
  }
  if(pos[i].y==null){
   const mate=[...parts.keys()].slice(0,i).reverse().find(k=>p.group&&parts[k].group===p.group&&pos[k].y!=null);
   if(mate!=null&&!rels(i).some(r=>X_RELS.has(r.rel)&&r.rel!=='right_of'))pos[i].y=pos[mate].y;
   else if(kind==='countertop'){const under=pos.map((q,k)=>k).filter(k=>k!==i&&(parts[k].kind??'cabinet')==='cabinet'&&pos[k].y===0);pos[i].y=under.length?Math.max(...under.map(k=>sizes[k].h)):0;pos[i].guessY=!under.length;}
   else if(PANEL_KINDS.has(kind)&&sizes[i].h>=H-1)pos[i].y=0;
   else if(wall){pos[i].y=Math.max(0,(kind==='tv'?H*0.55:H*0.5)-sizes[i].h/2);pos[i].guessY=true;questions.push(`${p.label}: how high off the floor should it sit?`);}
   else pos[i].y=0;
  }
  if(pos[i].x==null){
   // A row: the part follows the one before it in its group (or, without groups, on the same level).
   const level=k=>pos[k].y!=null&&Math.abs(pos[k].y-pos[i].y)<1;
   // Only floor pieces run on in a row; a TV or shelf grouped with the wall panel is mounted ON it, not after it.
   const prev=wall?null:[...parts.keys()].slice(0,i).reverse().find(k=>pos[k].x!=null&&!WALL_KINDS.has(parts[k].kind)&&(p.group?parts[k].group===p.group:!parts[k].group&&level(k)));
   if(prev!=null)pos[i].x=pos[prev].x+sizes[prev].w,pos[i].guessX=pos[prev].guessX;
   else if(sizes[i].w>=W-1)pos[i].x=0;
   // Something "above the cabinet" or "on the lower shelf" with no left-right clue is centred on what it sits over.
   else if((()=>{const r=rels(i).find(r=>['on_top_of','above','below'].includes(r.rel)&&r.ref);if(!r)return false;const k=findPart(layout,r.ref,i);if(k===-1||k==='wall'||k==='floor'||k==='ceiling')return false;const b=boxOf(k);if(b.x==null||b.w>=W-1)return false;pos[i].x=b.x+(b.w-sizes[i].w)/2;pos[i].guessX=b.guessX;return true;})());
   else if(!wall&&!p.group&&!pos.some((q,k)=>k!==i&&q.x!=null&&level(k)))pos[i].x=0;
   else if(p.group&&!pos.some((q,k)=>k!==i&&q.x!=null&&parts[k].group===p.group&&level(k))&&!wall)pos[i].x=0;
   else{pos[i].x=(W-sizes[i].w)/2;pos[i].guessX=true;questions.push(`${p.label}: where does it sit, left to right?`);}
  }
 }
 // Depth: against the wall unless it sits in front of or inside something; a TV or shelf over a wall panel sits on its face.
 const zDone=new Array(n).fill(false),zOf=(i,seen=new Set())=>{
  if(zDone[i])return pos[i].z;if(seen.has(i))return 0;seen.add(i);
  const p=parts[i],h=holder(i);let z=pos[i].z;
  if(z==null&&h){const k=findPart(layout,h.ref,i);if(typeof k==='string'&&k.startsWith('g:')){const m=members(k);if(m.length){const base=Math.max(...m.map(j=>zOf(j,seen))),d=Math.max(...m.map(j=>sizes[j].d));z=h.rel==='inside'?Math.max(base,base+d-sizes[i].d):base+d+gapOf(i,h);}}else if(typeof k==='number'&&k>=0){const base=zOf(k,seen);z=h.rel==='inside'?Math.max(base,base+sizes[k].d-sizes[i].d):base+sizes[k].d+gapOf(i,h);}}
  // "0 from the wall" over a wall panel means on the panel's face: readers often write z 0 for anything wall-mounted.
  if((z==null||z===0)&&!h&&!PANEL_KINDS.has(p.kind)){
   const panel=[...parts.keys()].find(k=>k!==i&&PANEL_KINDS.has(parts[k].kind)&&pos[k].x<pos[i].x+sizes[i].w-1&&pos[i].x<pos[k].x+sizes[k].w-1&&pos[k].y<pos[i].y+sizes[i].h-1&&pos[i].y<pos[k].y+sizes[k].h-1);
   if(panel!=null)z=zOf(panel,seen)+sizes[panel].d;
  }
  pos[i].z=z??0;zDone[i]=true;return pos[i].z;
 };
 for(let i=0;i<n;i++)zOf(i);
 return {pos,sizes,W,H,questions:[...new Set(questions)]};
}
/** Copies of a part in a whole-wall drawing: shelves repeat upward, everything else to the right. */
export function copyOffset(part,size,copy){
 if(!copy)return [0,0];
 const gap=(part.spacing??null)!=null?part.spacing*MM[part.unit]:part.kind==='shelf'?300:0;
 return part.kind==='shelf'?[0,copy*(size.h+gap)]:[copy*(size.w+gap),0];
}
/** Plain-English checks on a whole-wall drawing: overlaps, floating pieces and anything sticking out. */
export function compositionChecks(layout){
 if(!isComposed(layout))return [];
 layout=withKinds(layout);
 const {pos,sizes,W,H,questions}=placeParts(layout),parts=layout.parts,issues=[...questions];
 const o=layout.overall,box=i=>({x0:pos[i].x,x1:pos[i].x+sizes[i].w,y0:pos[i].y,y1:pos[i].y+sizes[i].h,z0:pos[i].z,z1:pos[i].z+sizes[i].d});
 const cross=(a,b,k)=>Math.min(a[k+'1'],b[k+'1'])-Math.max(a[k+'0'],b[k+'0']);
 const linked=(i,k)=>(parts[i].place??[]).some(r=>{if(!['inside','in_front_of'].includes(r.rel))return false;const t=findPart(layout,r.ref,i);return t===k||typeof t==='string'&&t==='g:'+parts[k].group;});
 for(let i=0;i<parts.length;i++)for(let k=i+1;k<parts.length;k++){
  const a=box(i),b=box(k);
  // Guessed sizes are already asked about; an overlap they cause is not a second problem.
  const guessed=j=>pos[j].soft||sizes[j].guessW||sizes[j].guessH;
  if(cross(a,b,'x')>5&&cross(a,b,'y')>5&&cross(a,b,'z')>5&&!linked(i,k)&&!linked(k,i)&&!guessed(i)&&!guessed(k))issues.push(`${parts[i].label} and ${parts[k].label} overlap in the drawing. Check where each one sits.`);
 }
 for(let i=0;i<parts.length;i++){
  const p=parts[i],kind=p.kind??'cabinet',a=box(i);
  if(a.y0>10&&!WALL_KINDS.has(kind)&&kind!=='countertop'&&!(p.place??[]).some(r=>['on_wall','inside','in_front_of'].includes(r.rel))){
   const held=parts.some((q,k)=>k!==i&&Math.abs(box(k).y1-a.y0)<=10&&cross(a,box(k),'x')>5);
   if(!held)issues.push(`${p.label} looks like it floats. Is it mounted on the wall, or does it sit on something?`);
  }
  // A piece placed on something of guessed size is already covered by that size's question.
  if(pos[i].soft)continue;
  // A recipe's own pieces are checked against the stated size by its own questions.
  if(constructOf(p))continue;
  if(o.width!=null&&(a.x0<-10||a.x1>W+10))issues.push(`${p.label} goes past the overall width. Check its width or position.`);
  if(o.height!=null&&a.y1>H+10)issues.push(`${p.label} goes above the overall height. Check its height or position.`);
 }
 return [...new Set(issues)];
}
/** A pile of sections taller than the wall that fits side by side is almost always a row read as a stack. */
export function looksLikeRow(layout){
 if(layout.arrangement!=='stacked'||layout.overall.width==null||layout.overall.height==null)return false;
 const mm=p=>MM[p.unit],q=p=>p.quantity??1;
 const H=layout.overall.height*MM[layout.overall.unit],W=layout.overall.width*MM[layout.overall.unit];
 const tall=layout.parts.reduce((s,p)=>s+(p.height??0)*mm(p)*q(p),0);
 if(tall<=H+10)return false;
 // Two or more sections of the same height that together fit across the width read as a row.
 const rows=new Map();
 for(const p of layout.parts)if(p.height!=null&&p.width!=null){const k=Math.round(p.height*mm(p));rows.set(k,[...(rows.get(k)??[]),p]);}
 return [...rows.values()].some(r=>r.reduce((n,p)=>n+q(p),0)>=2&&r.reduce((s,p)=>s+p.width*mm(p)*q(p),0)<=W+10);
}

const round2=n=>Math.round(n*100)/100;
/**
 * Slide one piece by a distance in millimetres. A row keeps its arrangement and the shift is remembered
 * on that piece, so unknown widths stay unknown. A free wall layout moves the piece's own x and y.
 * Nothing is placed past the left edge or below the floor.
 */
export function movePiece(layout,index,dxMm,dyMm,placed=[]){
 const next=structuredClone(layout),part=next.parts[index];
 if(!part||(!dxMm&&!dyMm))return next;
 const unit=MM[part.unit]??25.4,at=placed.find(item=>item.i===index);
 if(next.arrangement==='composed'){
  if(part.x==null&&at)part.x=round2(at.x/unit);
  if(part.y==null&&at)part.y=round2(at.y/unit);
  part.x=Math.max(0,round2((part.x??0)+dxMm/unit));
  part.y=Math.max(0,round2((part.y??0)+dyMm/unit));
  return next;
 }
 const visualX=(at?.x??0)+dxMm,visualY=(at?.y??0)+dyMm;
 const dx=visualX<0?dxMm-visualX:dxMm,dy=visualY<0?dyMm-visualY:dyMm;
 const nudge={x:round2((part.nudge?.x??0)+dx/unit),y:round2((part.nudge?.y??0)+dy/unit)};
 if(!nudge.x&&!nudge.y)delete part.nudge;else part.nudge=nudge;
 return next;
}
/** Slide one drawn component (a door, a side, a handle) off its cabinet. The cabinet itself stays where it is. */
export function moveComponent(layout,index,name,dxMm,dyMm){
 const next=structuredClone(layout),part=next.parts[index];
 if(!part||(!dxMm&&!dyMm))return next;
 const unit=MM[part.unit]??25.4,key=String(name??'');
 const shifts=[...(part.shifts??[])];
 let shift=shifts.find(item=>item.name===key);
 if(!shift){shift={name:key};shifts.push(shift);}
 const x=round2((shift.x??0)+dxMm/unit),y=round2((shift.y??0)+dyMm/unit);
 if(x)shift.x=x;else delete shift.x;
 if(y)shift.y=y;else delete shift.y;
 part.shifts=shifts.filter(item=>item.x!=null||item.y!=null||item.z!=null);
 if(!part.shifts.length)delete part.shifts;
 return next;
}

// Objects the photo reading mentions that a drawing should show. Each test only fires when the drawing lacks it.
export const OBJECTS=[
 {kind:'tv',name:'a TV',re:/\b(tv|television|flat ?screen)\b/i},
 {kind:'fireplace',name:'a fireplace',re:/\bfire ?place\b/i},
 {kind:'shelf',name:'floating shelves',re:/\bfloating shel(f|ves)\b/i},
 {kind:'countertop',name:'a countertop',re:/\bcounter ?tops?\b/i},
 {kind:'window',name:'a window',re:/\bwindows?\b/i},
 {kind:'slat_wall',name:'a slat wall',re:/\bslat(ted)? (wall|panel)/i},
];
export const objectParts=(layout,o)=>layout.parts.filter(p=>p.kind===o.kind||o.re.test(p.label)||(o.kind==='slat_wall'&&/slat/i.test(p.label)));
/** Drop "the photo shows …" questions the drawing has since answered (the object was added, or the count fixed). */
export function answeredObjectIssue(layout,issue){
 const missing=issue.match(/^The photo shows (.+), but the drawing doesn’t include it\./),count=issue.match(/^The photo shows (\d+) floating shelves, but the drawing has \d+\./);
 if(missing){const o=OBJECTS.find(o=>o.name===missing[1]);return Boolean(o&&objectParts(layout,o).length);}
 if(count){const o=OBJECTS.find(o=>o.kind==='shelf');return objectParts(layout,o).reduce((n,p)=>n+(p.quantity??1),0)===Number(count[1]);}
 return false;
}
