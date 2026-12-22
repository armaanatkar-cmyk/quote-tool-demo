import {MATERIAL_COLORS,paintOrder,outline} from './shapes.js';
import {fillSlopeHeights,isComposed,placeParts,compositionSizes,copyOffset,inQuoteOf,kindOf,constructOf} from './layout-model.js';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const UNIT_MM={mm:1,cm:10,in:25.4,ft:304.8};
export const num=n=>String(Math.round(n*100)/100);
export const size=(n,u)=>n==null?'?':`${num(n)} ${u}`;
const r1=n=>Math.round(n*10)/10;
const FONT='Geist, -apple-system, Helvetica, Arial, sans-serif';
const INK='#143957',MUTED='#626c75',LINE='#9fb0bf',UNKNOWN='#a4661f';
// Each section gets its own quiet tint so neighbouring boxes read as different parts.
const TINTS=['#eef3f7','#f4f1ea','#edf3ef','#f3eef3','#eef1f6','#f5f0ea'];
const W=760;
const clip=(text,max)=>text.length>max?text.slice(0,Math.max(1,max-1)).trimEnd()+'…':text;
const wrap=(text,max)=>{
 const words=String(text).split(/\s+/).filter(Boolean),lines=[];
 for(const word of words){
  const line=lines.at(-1);
  if(line!=null&&(line+' '+word).length<=max)lines[lines.length-1]=line+' '+word;
  else if(lines.length<2)lines.push(word);
  else{lines[1]=lines[1].length<max?lines[1]+'…':clip(lines[1],max);return lines.map(l=>clip(l,max+1));}
 }
 return lines.map(l=>clip(l,max));
};
let drawingId=0;
/** Height of a section's top (mm) at a distance dx (mm) from its left edge. */
const topH=(it,dx)=>{const t=it.top;if(dx<=t[0][0])return t[0][1];for(let i=1;i<t.length;i++)if(dx<=t[i][0])return t[i-1][1]+(t[i][1]-t[i-1][1])*(dx-t[i-1][0])/(t[i][0]-t[i-1][0]);return t.at(-1)[1];};
const FRONT_WORDS={drawers:['drawer','drawers'],doors:['door','doors'],'pull-outs':['pull-out','pull-outs'],open:['open shelf','open shelves'],panel:['panel','panels']};
export const frontsLabel=f=>!f?'?':f.count==null?`${FRONT_WORDS[f.kind][1]} (how many?)`:`${f.count} ${FRONT_WORDS[f.kind][f.count===1?0:1]}`;
const STACK_WORDS={'pull-out':'pull-out',drawer:'drawer',door:'door',open:'open shelf',panel:'panel'};
/** Mixed fronts read top to bottom, e.g. "sloped pull-out + 2 drawers". */
export function stackLabel(part){
 const stack=part.stack;if(!stack?.length)return frontsLabel(part.fronts);
 const sloped=part.slope&&part.slope!=='none',groups=[];
 stack.forEach((f,k)=>{const word=(k===0&&sloped?'sloped ':'')+STACK_WORDS[f.kind],last=groups.at(-1);if(last&&last.word===word)last.n++;else groups.push({word,n:1});});
 return groups.map(g=>g.n===1?g.word:`${g.n} ${g.word==='open shelf'?'open shelves':g.word+'s'}`).join(' + ');
}
/** Where each stacked front sits, in mm from the section's bottom; the top front runs up to the (sloped) top. */
export function stackRegions(it){
 const stack=it.p.stack;if(!stack?.length)return [];
 const low=Math.min(it.hl,it.hr),mm=UNIT_MM[it.p.unit];
 const explicit=stack.map(f=>f.height!=null?f.height*mm:null);
 const known=explicit.reduce((n,h)=>n+(h??0),0),open=explicit.filter(h=>h==null).length;
 const share=open?Math.max(low*0.08,(low-known)/open):0;
 const heights=explicit.map(h=>h??share);
 let y=0;const out=[];
 // Bottom to top: every front but the top one gets its height; the top one fills to the slope.
 for(let k=stack.length-1;k>=0;k--){
  const top=k===0;
  out.push({kind:stack[k].kind,index:k,y0:y,y1:top?null:y+heights[k]});
  y+=heights[k];
 }
 return out;
}

/**
 * Shared 3D geometry in millimetres. Known sizes are used as given; a section without a size shares the
 * remaining space and is flagged as a guess, so it is drawn differently from a measurement.
 */
export function layoutGeometry(layout){
 if(isComposed(layout))return composedGeometry(layout);
 layout=fillSlopeHeights(layout);
 const horizontal=layout.arrangement!=='stacked',separate=layout.arrangement==='separate';
 const mm=(n,u)=>n==null?null:n*UNIT_MM[u];
 const expand=layout.parts.reduce((n,p)=>n+(p.quantity??1),0)<=16;
 const items=layout.parts.flatMap((p,i)=>Array.from({length:expand?(p.quantity??1):1},(_,copy)=>({i,p,copy,w:mm(p.width,p.unit),h:mm(p.height,p.unit),d:mm(p.depth,p.unit),low:mm(p.lowHeight??null,p.unit)})));
 const along=horizontal?'w':'h',across=horizontal?'h':'w';
 const overallAlong=mm(horizontal?layout.overall.width:layout.overall.height,layout.overall.unit);
 const overallAcross=mm(horizontal?layout.overall.height:layout.overall.width,layout.overall.unit);
 const overallDepth=mm(layout.overall.depth,layout.overall.unit);
 const known=items.filter(it=>it[along]!=null),unknown=items.length-known.length;
 const knownSum=known.reduce((n,it)=>n+it[along],0);
 const share=overallAlong!=null&&overallAlong>knownSum&&unknown?(overallAlong-knownSum)/unknown:known.length?knownSum/known.length:overallAlong!=null?overallAlong/items.length:600;
 const maxAcross=Math.max(0,...items.map(it=>it[across]??0));
 const fullAcross=overallAcross??(maxAcross||share*(horizontal?1.5:1.2));
 const knownDepth=Math.max(0,...items.map(it=>it.d??0));
 const fallbackDepth=overallDepth??(knownDepth||Math.min(600,share*0.8));
 for(const it of items){it.a=it[along]??share;it.b=it[across]??fullAcross;it.guessA=it[along]==null;it.guessB=it[across]==null;it.depth=it.d??fallbackDepth;it.guessD=it.d==null;}
 const gap=separate?Math.max(...items.map(it=>it.a))*0.12:0;
 const runA=items.reduce((n,it)=>n+it.a,0)+gap*(items.length-1);
 const frameA=Math.max(runA,overallAlong??0),frameB=Math.max(fullAcross,...items.map(it=>it.b));
 let frameW=horizontal?frameA:frameB,frameH=horizontal?frameB:frameA;
 let cursor=0;
 for(const it of items){
  if(horizontal){it.x=cursor;it.y=0;it.bw=it.a;it.bh=it.b;}
  else{it.x=0;it.bh=it.a;it.bw=it.b;it.y=frameH-cursor-it.a;}
  cursor+=it.a+gap;
  // A sloped top: the named side drops to the low-end height; an unknown low end is drawn at half height.
  const sloped=Boolean(it.p.slope&&it.p.slope!=='none');
  const lowH=sloped?Math.min(it.bh,it.low??it.bh*0.5):it.bh;
  it.hl=it.p.slope==='down_left'?lowH:it.bh;it.hr=it.p.slope==='down_right'?lowH:it.bh;it.guessLow=sloped&&it.low==null;
  // The top outline, left to right, as [mm from the section's left edge, height]. A slope that carries on
  // from the neighbouring section (slopeRun) rises only part of the way across, then the top runs flat.
  const run=sloped&&it.p.slopeRun!=null?Math.min(it.bw,it.p.slopeRun*UNIT_MM[it.p.unit]):it.bw;
  it.top=it.p.slope==='down_left'?[[0,lowH],[run,it.bh],[it.bw,it.bh]]:it.p.slope==='down_right'?[[0,it.bh],[it.bw-run,it.bh],[it.bw,lowH]]:[[0,it.bh],[it.bw,it.bh]];
  it.top=it.top.filter((pt,i,a)=>i===0||pt[0]>a[i-1][0]+0.01);
  const nudge=it.p.nudge,u=UNIT_MM[it.p.unit]??25.4;
  if(nudge&&Number.isFinite(nudge.x))it.x+=nudge.x*u;
  if(nudge&&Number.isFinite(nudge.y))it.y+=nudge.y*u;
 }
 frameW=Math.max(frameW,...items.map(it=>Math.max(0,it.x)+it.bw));
 frameH=Math.max(frameH,...items.map(it=>Math.max(0,it.y)+it.bh));
 return {items,frameW,frameH,maxDepth:Math.max(...items.map(it=>it.depth)),horizontal,expand};
}

// A sloped or flat top outline for one drawn box, as [mm from its left edge, height].
function shapeTop(it){
 const sloped=Boolean(it.p.slope&&it.p.slope!=='none');
 const lowH=sloped?Math.min(it.bh,it.low??it.bh*0.5):it.bh;
 it.hl=it.p.slope==='down_left'?lowH:it.bh;it.hr=it.p.slope==='down_right'?lowH:it.bh;it.guessLow=sloped&&it.low==null;
 const run=sloped&&it.p.slopeRun!=null?Math.min(it.bw,it.p.slopeRun*UNIT_MM[it.p.unit]):it.bw;
 it.top=it.p.slope==='down_left'?[[0,lowH],[run,it.bh],[it.bw,it.bh]]:it.p.slope==='down_right'?[[0,it.bh],[it.bw-run,it.bh],[it.bw,lowH]]:[[0,it.bh],[it.bw,it.bh]];
 it.top=it.top.filter((pt,i,a)=>i===0||pt[0]>a[i-1][0]+0.01);
}
/** Whole-wall geometry: every object at its resolved position. zf is how far the front face sits back from the frontmost face. */
function composedGeometry(layout){
 const sizes=compositionSizes(layout),{pos,W,H}=placeParts(layout,sizes);
 const expand=layout.parts.reduce((n,p)=>n+(p.quantity??1),0)<=24;
 const items=layout.parts.flatMap((p,i)=>Array.from({length:expand?(p.quantity??1):1},(_,copy)=>{
  const sz=sizes[i],[dx,dy]=copyOffset(p,sz,copy);
  const it={i,p,copy,kind:kindOf(p)??'cabinet',inQuote:inQuoteOf(p),w:sz.guessW?null:sz.w,h:sz.guessH?null:sz.h,d:sz.guessD?null:sz.d,low:p.lowHeight!=null?p.lowHeight*UNIT_MM[p.unit]:null,
   x:pos[i].x+dx+(Number.isFinite(p.nudge?.x)?p.nudge.x*UNIT_MM[p.unit]:0),y:pos[i].y+dy+(Number.isFinite(p.nudge?.y)?p.nudge.y*UNIT_MM[p.unit]:0),zBack:pos[i].z,bw:sz.w,bh:sz.h,depth:sz.d,a:sz.w,b:sz.h,guessA:sz.guessW,guessB:sz.guessH,guessD:sz.guessD,solids:sz.solids??null,guessPos:pos[i].guessX||pos[i].guessY||(copy>0&&p.spacing==null&&p.kind==='shelf'),inside:(p.place??[]).some(r=>r.rel==='inside')};
  shapeTop(it);return it;
 }));
 // Anything pushed past the left edge or below the floor moves the whole drawing, so nothing is cut off.
 const minX=Math.min(0,...items.map(it=>it.x)),minY=Math.min(0,...items.map(it=>it.y));
 for(const it of items){it.x-=minX;it.y-=minY;}
 const frameW=Math.max(W-minX,...items.map(it=>it.x+it.bw)),frameH=Math.max(H-minY,...items.map(it=>it.y+it.bh));
 const maxDepth=Math.max(...items.map(it=>it.zBack+it.depth));
 for(const it of items)it.zf=maxDepth-it.zBack-it.depth;
 return {items,frameW,frameH,maxDepth,horizontal:true,expand,composed:true};
}

/** A recipe object drawn as its real pieces (steps, stringer, glass...) in one view; dashed grey when it is only a placeholder. */
function recipeSvg(it,view,toX,toY,s){
 const dashed=it.solids.length>0&&it.solids.every(p=>p.role==='placeholder');
 return paintOrder(it.solids,view).map(p=>{
  const pts=outline(p,view).map(([a,b])=>view==='front'?[toX(it.x+a),toY(it.y+b)]:[toX(it.x+a),toY(it.zBack+b)]);
  const fill=MATERIAL_COLORS[p.material]??'#cfcac2',glass=p.material==='glass';
  return `<polygon points="${pts.map(([a,b])=>`${r1(a)},${r1(b)}`).join(' ')}" fill="${fill}" fill-opacity="${glass?0.55:dashed?0.35:1}" stroke="${INK}" stroke-width="${glass?0.8:1}" stroke-linejoin="round"${dashed||p.guess?' stroke-dasharray="5 4"':''}/>`;
 }).join('');
}
// How each kind of object looks on its front face (front view and 3D). Cabinets keep their fronts.
const KIND_FILL={wall_panel:'#efe7da',slat_wall:'#d8b47f',shelf:'#ffffff',countertop:'#f7f6f2',tv:'#1f262d',fireplace:'#1c2024',appliance:'#dfe3e7',window:'#e4eff7',door:'#f4f1ea'};
const KIND_WORD={cabinet:'cabinet',wall_panel:'wall panel',slat_wall:'slat wall',shelf:'shelf',countertop:'countertop',tv:'TV',fireplace:'fireplace',appliance:'appliance',window:'window',door:'door',stair:'staircase',railing:'railing',custom:'custom object',other:'other'};
export const kindLabel=p=>KIND_WORD[kindOf(p)??'cabinet'];
const dark=it=>['tv','fireplace'].includes(it.kind);
function kindSvg(it,x,y,w,h,s){
 const out=[],line=(x1,y1,x2,y2,c,wd=1)=>out.push(`<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" stroke="${c}" stroke-width="${wd}"/>`);
 if(it.kind==='slat_wall'){
  // Real slats are about 1¾ in apart; thin them out when they would blur together.
  let pitch=44*s;while(pitch<4)pitch*=2;
  for(let px=x+pitch/2;px<x+w-1;px+=pitch)line(px,y+1,px,y+h-1,'#a57b45',Math.max(0.8,Math.min(2,pitch*0.28)));
 }else if(it.kind==='tv'){
  const g=Math.max(2,Math.min(6,w*0.02));out.push(`<rect x="${r1(x+g)}" y="${r1(y+g)}" width="${r1(Math.max(1,w-2*g))}" height="${r1(Math.max(1,h-2*g))}" fill="#33414f"/>`);
  out.push(`<polygon points="${r1(x+g)},${r1(y+h-g)} ${r1(x+w*0.55)},${r1(y+g)} ${r1(x+w*0.75)},${r1(y+g)} ${r1(x+g)},${r1(y+h*0.9)}" fill="#ffffff" opacity="0.06"/>`);
 }else if(it.kind==='fireplace'){
  const g=Math.max(2,Math.min(6,h*0.1));out.push(`<rect x="${r1(x+g)}" y="${r1(y+g)}" width="${r1(Math.max(1,w-2*g))}" height="${r1(Math.max(1,h-2*g))}" fill="#2b3036"/>`);
  const fy=y+h-g-Math.max(3,h*0.22);out.push(`<path d="M${r1(x+w*0.12)} ${r1(y+h-g-2)} Q ${r1(x+w*0.3)} ${r1(fy-4)} ${r1(x+w*0.5)} ${r1(y+h-g-2)} Q ${r1(x+w*0.7)} ${r1(fy-4)} ${r1(x+w*0.88)} ${r1(y+h-g-2)}" fill="none" stroke="#f0913a" stroke-width="${r1(Math.max(1.5,Math.min(4,h*0.08)))}" stroke-linecap="round"/>`);
 }else if(it.kind==='window'){
  line(x+w/2,y,x+w/2,y+h,'#9fb0bf',1.5);line(x,y+h/2,x+w,y+h/2,'#9fb0bf',1.5);
 }else if(it.kind==='door'){
  const g=Math.max(2,w*0.06);out.push(`<rect x="${r1(x+g)}" y="${r1(y+g)}" width="${r1(w-2*g)}" height="${r1(h-2*g)}" fill="none" stroke="#9aa1a7"/>`);line(x+w*0.84,y+h*0.48,x+w*0.84,y+h*0.56,'#5d656c',2.4);
 }else if(it.kind==='appliance'){
  for(let k=1;k<=4;k++){const cx=x+w*k/5;out.push(`<circle cx="${r1(cx)}" cy="${r1(y+Math.min(10,h*0.1))}" r="${r1(Math.max(1.5,Math.min(4,w*0.03)))}" fill="none" stroke="#7d8790"/>`);}
 }
 return out.join('');
}
// Mixed stacked fronts on a section face. (x,yb) is the face's bottom-left in px; s is px per mm.
function stackSvg(it,x,yb,w,s,{stroke,inner,handle,shaker,skip=-1,xScale=1}){
 const out=[],g=Math.max(2,Math.min(4,w*0.02));
 const breaks=it.top.map(([dx])=>x+dx*s*xScale);
 for(const r of stackRegions(it)){
  if(r.index===skip)continue;
  const ya=yb-r.y0*s-g,topY=r.y1==null?px=>yb-topH(it,(px-x)/(s*xScale))*s+g:()=>yb-r.y1*s+g;
  if(ya-topY(x+w/2)<8&&ya-Math.min(topY(x+g),topY(x+w-g))<8)continue;
  out.push(regionSvg(r.kind,x+g,x+w-g,ya,topY,r.y1==null?breaks:[],{stroke,inner,handle,shaker}));
 }
 return out.join('');
}
// One front in px: bottom at ya, top given by topY(px) with kinks at the px positions in breaks.
function regionSvg(kind,xl,xr,ya,topY,breaks,{stroke,inner,handle,shaker}){
 const yl=topY(xl),yr=topY(xr),inner_=breaks.filter(b=>b>xl+1&&b<xr-1);
 const lowTop=Math.max(yl,yr,...inner_.map(topY)),w=xr-xl,h=ya-Math.min(yl,yr,...inner_.map(topY)),out=[];
 const poly=i=>[[xl+i,ya-i],[xl+i,topY(xl+i)+i],...inner_.filter(b=>b>xl+i&&b<xr-i).map(b=>[b,topY(b)+i]),[xr-i,topY(xr-i)+i],[xr-i,ya-i]].map(([a,b])=>`${r1(a)},${r1(b)}`).join(' ');
 out.push(`<polygon points="${poly(0)}" fill="none" stroke="${stroke}" stroke-width="1" stroke-linejoin="round"/>`);
 const inset=Math.min(w,ya-lowTop)*0.16;
 if(shaker&&kind!=='open'&&w>22&&ya-lowTop>2*inset+6)out.push(`<polygon points="${poly(inset)}" fill="none" stroke="${inner}" stroke-width="1" stroke-linejoin="round"/>`);
 const bar=(x1,y1,x2,y2)=>{if(handle)out.push(`<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" stroke="${handle}" stroke-width="2.4" stroke-linecap="round"/>`);};
 if(kind==='drawer'){const len=Math.min(w*0.22,34),hy=lowTop+Math.min((ya-lowTop)*0.3,16);bar(xl+w/2-len/2,hy,xl+w/2+len/2,hy);}
 else if(kind==='pull-out'){const len=Math.min(h*0.22,40),hx=xl+w*0.12,hy=(ya+lowTop)/2;bar(hx,hy-len/2,hx,hy+len/2);}
 else if(kind==='door'){const len=Math.min(h*0.18,34),hx=xl+w*0.86,hy=(ya+lowTop)/2;bar(hx,hy-len/2,hx,hy+len/2);}
 else if(kind==='open')for(let k=1;k<4;k++){const sy=ya-(ya-lowTop)*k/4;out.push(`<line x1="${r1(xl)}" y1="${r1(sy)}" x2="${r1(xr)}" y2="${r1(sy)}" stroke="${stroke}" stroke-width="1.2"/>`);}
 return out.join('');
}
// Drawer, door, pull-out and shelf fronts inside one face; shaker frames when `shaker` is set.
function frontsSvg(it,x,y,w,h,{stroke,inner,handle,shaker}){
 const f=it.p.fronts;if(!f||f.count==null||w<14||h<14)return '';
 const n=Math.max(1,Math.min(f.count??(f.kind==='open'?3:1),12)),g=Math.max(2,Math.min(4,w*0.02)),out=[];
 const frame=(fx,fy,fw,fh)=>{
  out.push(`<rect x="${r1(fx)}" y="${r1(fy)}" width="${r1(fw)}" height="${r1(fh)}" rx="1.5" fill="none" stroke="${stroke}" stroke-width="1"/>`);
  const inset=Math.min(fw,fh)*0.16;
  if(shaker&&fw>22&&fh>22)out.push(`<rect x="${r1(fx+inset)}" y="${r1(fy+inset)}" width="${r1(fw-2*inset)}" height="${r1(fh-2*inset)}" fill="none" stroke="${inner}" stroke-width="1"/>`);
 };
 const bar=(x1,y1,x2,y2)=>{if(handle)out.push(`<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" stroke="${handle}" stroke-width="2.4" stroke-linecap="round"/>`);};
 if(f.kind==='open'){
  for(let k=1;k<n+1;k++){const sy=y+h*k/(n+1);out.push(`<line x1="${r1(x+g)}" y1="${r1(sy)}" x2="${r1(x+w-g)}" y2="${r1(sy)}" stroke="${stroke}" stroke-width="1.2"/>`);}
  return out.join('');
 }
 const rows=['drawers','panel'].includes(f.kind),hidden=new Set(it.p.hidden??[]);
 for(let k=0;k<n;k++){
  const pieceName=f.kind==='doors'?(n===2?(k%2===1?'right door':'left door'):n>1?`door ${k+1}`:'door'):f.kind==='drawers'?(n>1?`drawer ${k+1}`:'drawer'):f.kind==='pull-outs'?(n>1?`pull-out ${k+1}`:'pull-out'):n>1?`panel ${k+1}`:'panel';
  if(hidden.has(pieceName))continue;
  const showHandle=handle&&!hidden.has(`${pieceName} handle`);
  if(rows){
   const fh=(h-g*(n+1))/n,fy=y+g+k*(fh+g);frame(x+g,fy,w-2*g,fh);
   if(f.kind==='drawers'&&showHandle){const len=Math.min(w*0.22,34),hy=fy+Math.min(fh*0.3,16);bar(x+w/2-len/2,hy,x+w/2+len/2,hy);}
  }else{
   const fw=(w-g*(n+1))/n,fx=x+g+k*(fw+g);frame(fx,y+g,fw,h-2*g);
   if(!showHandle)continue;
   if(f.kind==='doors'){const hx=n===1||k%2===1?fx+fw*0.14:fx+fw*0.86,len=Math.min(h*0.18,34),hy=y+h*0.5;bar(hx,hy-len/2,hx,hy+len/2);}
   else{const len=Math.min(fw*0.45,30),hy=y+g+Math.min(h*0.08,16);bar(fx+fw/2-len/2,hy,fx+fw/2+len/2,hy);}
  }
 }
 return out.join('');
}
const pill=(x,y,text,color,{rotate=false,anchor='middle'}={})=>{
 const w=text.length*7+16,rx=anchor==='middle'?-w/2:anchor==='end'?-w:0;
 return `<g transform="translate(${r1(x)} ${r1(y)})${rotate?' rotate(-90)':''}"><rect x="${r1(rx)}" y="-11" width="${r1(w)}" height="22" rx="11" fill="#fff"/><text x="${r1(rx+w/2)}" y="4" text-anchor="middle" font-size="12" font-weight="600" fill="${color}">${esc(text)}</text></g>`;
};
const svgWrap=(id,view,label,h,body)=>`<svg xmlns="http://www.w3.org/2000/svg" class="ml-v-${view}" viewBox="0 0 ${W} ${Math.round(h)}" width="${W}" height="${Math.round(h)}" font-family="${FONT}" role="img" aria-label="${esc(label)}"><defs><pattern id="${id}-hatch" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="9" stroke="#c3ced8" stroke-width="2"/></pattern></defs>${body}</svg>`;
const dimText=(n,u)=>n==null?'?':`${num(n)} ${u}`;
const num0=n=>n==null?'?':num(n);

/** Front view with every measurement: overall width and height, each section's run, fronts and sloped tops. */
export function frontView(layout,geo=layoutGeometry(layout),id='ml'+(++drawingId),interactive=false){
 const {items,frameW,frameH,horizontal,expand}=geo,l=layout,u=l.overall.unit;
 const left=74,right=horizontal?28:96,top=58,bottom=horizontal?62:40,maxW=W-left-right,maxH=320;
 const s=Math.min(maxW/frameW,maxH/frameH),dw=frameW*s,dh=frameH*s,ox=left+(maxW-dw)/2,oy=top,H=top+dh+bottom;
 const out=[];
 if(l.overall.width!=null||l.overall.height!=null)out.push(`<rect x="${r1(ox)}" y="${r1(oy)}" width="${r1(dw)}" height="${r1(dh)}" fill="none" stroke="${LINE}" stroke-dasharray="5 5"/>`);
 // Whole-wall drawings paint back to front, so a TV sits over the wall panel behind it.
 const order=geo.composed?[...items].sort((a,b)=>b.zf-a.zf||Number(Boolean(a.inside))-Number(Boolean(b.inside))):items;
 order.forEach(it=>{
  const k=items.indexOf(it),composed=geo.composed,cabinet=!composed||it.kind==='cabinet';
  const x=ox+it.x*s,w=it.bw*s,yb=oy+dh-it.y*s,ytop=yb-Math.max(it.hl,it.hr)*s,h=yb-ytop;
  const guessed=it.guessA||it.guessB||it.guessLow||it.guessPos,poly=[[x,yb],...it.top.map(([dx,ht])=>[x+dx*s,yb-ht*s]),[x+w,yb]].map(([a,b])=>`${r1(a)},${r1(b)}`).join(' ');
  const fill=composed?KIND_FILL[it.kind]??TINTS[it.i%TINTS.length]:TINTS[it.i%TINTS.length],dash=guessed?' stroke-dasharray="6 4"':composed&&!it.inQuote?' stroke-dasharray="3 3"':'';
  if(it.solids){
   out.push(`<polygon ${interactive?`data-ml-part="${it.i}" tabindex="0" role="button" aria-label="Edit ${esc(it.p.label)}"`:``} points="${poly}" fill="#fff" fill-opacity="0.01" stroke="${LINE}" stroke-dasharray="2 4"/><g pointer-events="none">${recipeSvg(it,'front',v=>ox+v*s,v=>oy+dh-v*s,s)}</g>`);
   const lowestR=Math.min(it.hl,it.hr)*s,bxr=x+14,byr=yb-14;
   out.push(`<circle cx="${r1(bxr)}" cy="${r1(byr)}" r="11" fill="${INK}"/><text x="${r1(bxr)}" y="${r1(byr+4)}" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">${it.i+1}</text>`);
   if(it.solids.every(q=>q.role==='placeholder'))out.push(`<text x="${r1(x+w/2)}" y="${r1(yb-h/2)}" text-anchor="middle" font-size="12" font-weight="600" fill="${UNKNOWN}">${esc(clip('? '+it.p.label,Math.max(6,Math.floor((w-8)/6.6))))}</text>`);
   else if(lowestR>=40)out.push(`<text x="${r1(x+32)}" y="${r1(yb-10)}" font-size="11" font-weight="600" fill="${guessed?UNKNOWN:INK}">${esc(clip(it.p.label,Math.max(8,Math.floor((w-40)/6.4))))}</text>`);
   return;
  }
  out.push(`<clipPath id="${id}-c${k}"><polygon points="${poly}"/></clipPath><polygon ${interactive?`data-ml-part="${it.i}" tabindex="0" role="button" aria-label="Edit ${esc(it.p.label)}"`:``} points="${poly}" fill="${fill}" stroke="${INK}" stroke-width="${composed&&it.kind==='shelf'?1.2:1.5}" stroke-linejoin="round"${dash}/>`);
  if(guessed)out.push(`<polygon points="${poly}" fill="url(#${id}-hatch)" opacity="0.5"/>`);
  if(!cabinet)out.push(`<g pointer-events="none" clip-path="url(#${id}-c${k})">${kindSvg(it,x,ytop,w,h,s)}</g>`);
  else out.push(`<g pointer-events="none" clip-path="url(#${id}-c${k})" opacity="0.5">${it.p.stack?.length?stackSvg(it,x,yb,w,s,{stroke:INK,inner:LINE,handle:it.p.handles===false?null:INK,shaker:false}):frontsSvg(it,x,yb-Math.min(it.hl,it.hr)*s,w,Math.min(it.hl,it.hr)*s,{stroke:INK,inner:LINE,handle:it.p.handles===false?null:INK,shaker:false})}</g>`);
  const lowest=Math.min(it.hl,it.hr)*s,small=w<40||lowest<40;
  if(geo.composed&&it.copy>0&&small)return;
  const bx=small?x+w/2:x+16,by=small?yb-lowest/2:yb-16;
  out.push(`<circle cx="${r1(bx)}" cy="${r1(by)}" r="11" fill="${INK}"/><text x="${r1(bx)}" y="${r1(by+4)}" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">${it.i+1}</text>`);
  if(!expand&&(it.p.quantity??1)>1)out.push(`<rect x="${r1(x+w-40)}" y="${r1(yb-lowest+6)}" width="34" height="18" rx="9" fill="#fff" stroke="${INK}"/><text x="${r1(x+w-23)}" y="${r1(yb-lowest+19)}" text-anchor="middle" font-size="11" font-weight="600" fill="${INK}">×${it.p.quantity}</text>`);
  const maxChars=Math.floor((w-14)/6.6);
  if(!small&&maxChars>=4&&lowest>=70&&!(geo.composed&&it.copy>0)){
   const lines=wrap(it.p.label,maxChars),cy=yb-lowest/2-(lines.length-1)*8;
   const hTxt=it.p.slope&&it.p.slope!=='none'?heightEnds(it.p).map(num0).join('→'):num0(it.p.height);
   const dims=`${num0(it.p.width)} × ${hTxt} ${it.p.unit}${geo.composed&&!it.inQuote?' · not in quote':''}`,showDims=maxChars>=dims.length-3;
   const boxW=Math.min(w-10,Math.max(...lines.map(t=>t.length),showDims?dims.length:0)*6.6+14);
   out.push(`<rect x="${r1(x+w/2-boxW/2)}" y="${r1(cy-16)}" width="${r1(boxW)}" height="${lines.length*16+(showDims?22:6)}" rx="6" fill="#fff" opacity="0.88"/>`);
   lines.forEach((line,n)=>out.push(`<text x="${r1(x+w/2)}" y="${r1(cy+n*16)}" text-anchor="middle" font-size="12" font-weight="600" fill="#041939">${esc(line)}</text>`));
   if(showDims)out.push(`<text x="${r1(x+w/2)}" y="${r1(cy+lines.length*16+2)}" text-anchor="middle" font-size="11" fill="${guessed?UNKNOWN:MUTED}">${esc(dims)}</text>`);
  }
  if(horizontal&&w>=34&&(!geo.composed||it.y<1&&it.inQuote&&it.copy===0))out.push(`<text x="${r1(x+w/2)}" y="${r1(oy+dh+22)}" text-anchor="middle" font-size="11" font-weight="600" fill="${it.guessA?UNKNOWN:INK}">${esc(it.guessA?'?':num(it.p.width))}</text>`);
  if(!horizontal&&h>=18)out.push(`<text x="${r1(ox+dw+12)}" y="${r1(yb-h/2+4)}" font-size="11" font-weight="600" fill="${it.guessA?UNKNOWN:INK}">${esc(it.guessA?'?':num(it.p.height)+' '+it.p.unit)}</text>`);
 });
 // Resize handles are drawn last, above labels and panel decoration.
 if(interactive)out.push(handlesSvg(layout,geo,(x,y)=>[ox+x*s,oy+dh-y*s],'front'));
 const ty=oy-22,lx=ox-24;
 out.push(`<g stroke="${INK}" stroke-width="1"><line x1="${r1(ox)}" y1="${ty}" x2="${r1(ox+dw)}" y2="${ty}"/><line x1="${r1(ox)}" y1="${ty-6}" x2="${r1(ox)}" y2="${ty+6}"/><line x1="${r1(ox+dw)}" y1="${ty-6}" x2="${r1(ox+dw)}" y2="${ty+6}"/><line x1="${r1(lx)}" y1="${oy}" x2="${r1(lx)}" y2="${r1(oy+dh)}"/><line x1="${r1(lx-6)}" y1="${oy}" x2="${r1(lx+6)}" y2="${oy}"/><line x1="${r1(lx-6)}" y1="${r1(oy+dh)}" x2="${r1(lx+6)}" y2="${r1(oy+dh)}"/></g>`);
 out.push(pill(ox+dw/2,ty,`Width ${dimText(l.overall.width,u)}`,l.overall.width==null?UNKNOWN:INK));
 out.push(pill(lx,oy+dh/2,`Height ${dimText(l.overall.height,u)}`,l.overall.height==null?UNKNOWN:INK,{rotate:true}));
 out.push(`<line x1="${r1(ox-10)}" y1="${r1(oy+dh)}" x2="${r1(ox+dw+10)}" y2="${r1(oy+dh)}" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"/>`);
 if(horizontal)out.push(`<text x="${r1(ox)}" y="${r1(H-12)}" font-size="11" fill="${MUTED}">${geo.composed?'Widths along the floor':'Section widths'} (${esc(u)})</text>`);
 return {svg:svgWrap(id,'front',`Front view of the measured layout with ${l.parts.length} numbered section${l.parts.length===1?'':'s'}`,H,out.join('')),width:W,height:H};
}

/** Top (plan) view: how deep each section is, against the back wall. */
export function topView(layout,geo=layoutGeometry(layout),id='ml'+(++drawingId)){
 const {items,frameW,horizontal}=geo,l=layout,u=l.overall.unit;
 const spanW=horizontal?frameW:Math.max(...items.map(it=>it.bw)),spanD=geo.maxDepth;
 const left=60,right=130,top=34,bottom=44,maxW=W-left-right,maxH=180;
 const s=Math.min(maxW/spanW,maxH/spanD),dw=spanW*s,dd=spanD*s,ox=left+(maxW-dw)/2,wall=top+8,H=wall+dd+bottom;
 const out=[`<rect x="${r1(ox-8)}" y="${top}" width="${r1(dw+16)}" height="8" fill="url(#${id}-hatch)" stroke="${INK}" stroke-width="1"/><text x="${r1(ox-14)}" y="${top+8}" text-anchor="end" font-size="11" fill="${MUTED}">Wall</text>`];
 // Looking down, higher objects cover lower ones; a whole-wall drawing shows one outline per object.
 const shown=geo.composed?items.filter(it=>it.copy===0).sort((a,b)=>(a.y+a.bh)-(b.y+b.bh)):horizontal?items:[items.reduce((a,b)=>a.bw*a.depth>=b.bw*b.depth?a:b)];
 const labelled=new Map();
 shown.forEach(it=>{
  const x=ox+(horizontal?it.x:0)*s,w=it.bw*s,back=(it.zBack??0)*s,d=it.depth*s,guess=it.guessA||it.guessD,y=wall+back;
  if(it.solids){
   out.push(`<g>${recipeSvg(it,'top',v=>ox+v*s,v=>wall+v*s,s)}</g>`);
   if(w>=26&&d>=14)out.push(`<circle cx="${r1(x+w/2)}" cy="${r1(y+d/2)}" r="10" fill="${INK}"/><text x="${r1(x+w/2)}" y="${r1(y+d/2+4)}" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">${it.i+1}</text>`);
   const dt=it.p.depth!=null?`${num(it.p.depth)} ${it.p.unit}`:`${num(it.depth/UNIT_MM[it.p.unit])} ${it.p.unit}`;
   if(!labelled.has(r1(back+d)))labelled.set(r1(back+d),{y:y+d,x:x+w,text:dt,guess:Boolean(guess)});
   return;
  }
  const fill=geo.composed?KIND_FILL[it.kind]??TINTS[it.i%TINTS.length]:TINTS[it.i%TINTS.length];
  out.push(`<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(d)}" fill="${fill}" stroke="${INK}" stroke-width="1.5"${guess?' stroke-dasharray="6 4"':geo.composed&&!it.inQuote?' stroke-dasharray="3 3"':''}${geo.composed?' fill-opacity="0.92"':''}/>`);
  if(guess)out.push(`<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(d)}" fill="url(#${id}-hatch)" opacity="0.5"/>`);
  out.push(`<line x1="${r1(x+3)}" y1="${r1(y+d)}" x2="${r1(x+w-3)}" y2="${r1(y+d)}" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`);
  if(w>=26&&d>=14)out.push(`<circle cx="${r1(x+w/2)}" cy="${r1(y+d/2)}" r="10" fill="${INK}"/><text x="${r1(x+w/2)}" y="${r1(y+d/2+4)}" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">${it.i+1}</text>`);
  if(geo.composed){
   // Only the deepest objects get a depth label, so thin panels and screens don't crowd the side.
   if(it.zBack+it.depth<geo.maxDepth*0.5)return;
  }
  const depthText=it.p.depth!=null?`${num(it.p.depth)} ${it.p.unit}`:l.overall.depth!=null?`${num(l.overall.depth)} ${u}`:'?';
  // One label per distinct depth, on the right, with a leader line from the deepest section edge.
  if(!labelled.has(r1(back+d)))labelled.set(r1(back+d),{y:y+d,x:x+w,text:depthText,guess:guess||depthText==='?'});
  else labelled.get(r1(back+d)).x=Math.max(labelled.get(r1(back+d)).x,x+w);
 });
 const placed=[];
 for(const {y,x,text,guess} of [...labelled.values()].sort((a,b)=>b.y-a.y)){
  if(placed.some(v=>Math.abs(v-y)<14))continue;placed.push(y);
  out.push(`<line x1="${r1(x+2)}" y1="${r1(y)}" x2="${r1(ox+dw+14)}" y2="${r1(y)}" stroke="${LINE}" stroke-dasharray="2 3"/>`);
  out.push(`<text x="${r1(ox+dw+18)}" y="${r1(y+4)}" font-size="11" font-weight="600" fill="${guess?UNKNOWN:INK}">Depth ${esc(text)}</text>`);
 }
 out.push(`<text x="${r1(ox+dw/2)}" y="${r1(H-12)}" text-anchor="middle" font-size="11" fill="${MUTED}">Looking down from above · thick line is the front edge</text>`);
 return {svg:svgWrap(id,'top','Top view showing the depth of each section',H,out.join('')),width:W,height:H};
}

/**
 * Drag points for any layout, placed only where a change means something. Each point is in model mm
 * (x right, y up, z back); P projects to px. data-vx/vy is px per mm of drag.
 *  - Row (side by side): a divider mid-way up each shared wall, the outer right edge for the total width,
 *    the two ends of each slope run (joins in between follow the stair line), the top of each flat section.
 *  - Separate pieces: each piece's right edge (its own width) and its own top / slope ends.
 *  - Stack: the shared wall between two sections (trades height), each right edge, the top of the stack.
 *  - Sections shown as several copies get one set of points (they share one size), on the edge that moves them all.
 *  - Splits between stacked fronts (front view) and the back of each top (3D, depth).
 * Points that would sit on top of each other get a nearby alternative spot (alts) or are left out.
 */
export function handleSpecs(layout,geo,{left=false}={}){
 const {items}=geo,out=[],arrangement=layout.arrangement,stacked=arrangement==='stacked',row=arrangement==='side_by_side';
 const chain=row&&layout.parts.every(p=>(p.quantity??1)===1);
 const sloped=p=>Boolean(p.slope&&p.slope!=='none'),inRun=it=>it&&sloped(it.p)&&it.p.slopeRun==null;
 const add=(kind,it,at,dir,label,extra={})=>out.push({kind,index:it.i,at,dir,label,...extra});
 const across=(it,fractions,y)=>fractions.map(f=>[it.x+it.bw*f,y,0]);
 if(geo.composed){
  // Whole-wall drawings: each object owns its width, height and depth; position changes go through chat.
  for(const it of items){if(it.copy>0)continue;const {x,y,bw,bh,zf=0,depth,p}=it;
   add('width',it,[x+bw,y+bh/2,zf],[1,0,0],`Drag width of ${p.label}`,{shape:'grip'});
   add('height',it,[x+bw/2,y+bh,zf],[0,1,0],`Drag height of ${p.label}`,{shape:'grip',alts:across(it,[.3,.7],y+bh).map(([a,b])=>[a,b,zf])});
   add('depth',it,[x+bw/2,y+bh,zf+depth],[0,0,1],`Drag depth of ${p.label}`,{shape:'grip',only:'preview'});}
  return out;
 }
 items.forEach((it,k)=>{
  const x0=it.x,x1=it.x+it.bw,y0=it.y,prev=items[k-1],next=items[k+1],p=it.p;
  const firstCopy=prev?.i!==it.i,lastCopy=next?.i!==it.i,low=Math.min(it.hl,it.hr);
  // Width: a row's dividers keep the total and its last edge changes it; stacked or separate sections own their width.
  if(stacked){
   if(firstCopy)add('width',it,[x1,y0+low/2,0],[1,0,0],`Drag width of ${p.label}`,{shape:'grip'});
   // The shared wall between this section and the one below it.
   if(lastCopy&&next)add('divider',it,[x0+Math.min(it.bw,next.bw)/2,y0,0],[0,1,0],`Drag the wall between ${p.label} and ${next.p.label}`,{shape:'grip',alts:[.3,.7].map(f=>[x0+Math.min(it.bw,next.bw)*f,y0,0])});
  }else if(lastCopy){
   const join=next&&row?Math.min(it.hr,next.hl):it.hr;
   add(next&&row?'divider':'width',it,[x1,join/2,0],[1,0,0],next&&row?`Drag divider after ${p.label}`:`Drag ${row?'to change total width':`width of ${p.label}`}`,{shape:'grip'});
  }
  // Tops: the whole stack's top only on the first section of a stack; every section's own top otherwise.
  const topOwner=!stacked||k===0;
  if(topOwner&&firstCopy){
   if(!sloped(p))add('height',it,[x0+it.bw/2,y0+it.bh,0],[0,1,0],stacked?`Drag height of the whole stack`:`Drag height of ${p.label}`,{shape:'grip',alts:across(it,[.3,.7],y0+it.bh)});
   else if(chain){
    if(p.slopeRun!=null){const flat=p.slope==='down_left'?[it.top.at(-2)?.[0]??0,it.bw]:[0,it.top[1]?.[0]??it.bw];add('height',it,[x0+(flat[0]+flat[1])/2,y0+it.bh,0],[0,1,0],`Drag height of ${p.label}`,{shape:'grip'});}
    else if(!inRun(items[k-1])||items[k-1].p.slope!==p.slope){
     let last=k;while(inRun(items[last+1])&&items[last+1].p.slope===p.slope)last++;
     const end=items[last],leftLow=p.slope==='down_left';
     add(leftLow?'low':'height',it,[x0,y0+it.hl,0],[0,1,0],`Drag ${leftLow?'low':'high'} end of the slope at ${p.label}`);
     add(leftLow?'height':'low',end,[end.x+end.bw,end.y+end.hr,0],[0,1,0],`Drag ${leftLow?'high':'low'} end of the slope at ${end.p.label}`);
    }
   }else{
    // A slope on its own section: its two ends are independent.
    const leftLow=p.slope==='down_left',highPt=(leftLow?it.top.find(pt=>pt[1]>=it.bh-1e-6):[...it.top].reverse().find(pt=>pt[1]>=it.bh-1e-6))??it.top.at(leftLow?-1:0),lowPt=leftLow?it.top[0]:it.top.at(-1);
    add('low',it,[x0+lowPt[0],y0+lowPt[1],0],[0,1,0],`Drag low end of the slope at ${p.label}`);
    add('height',it,[x0+highPt[0],y0+highPt[1],0],[0,1,0],`Drag high end of the slope at ${p.label}`);
   }
  }
  if(!firstCopy)return;
  // Splits between fronts stacked in one section (front view only; 3D keeps to the box).
  if(p.stack?.length>1)for(const r of stackRegions(it))if(r.y1!=null&&r.y1<low-1)add('front',it,[x0+it.bw*.82,y0+r.y1,0],[0,1,0],`Drag split above ${p.label} front ${r.index+1}`,{front:r.index,shape:'grip',only:'front',alts:across(it,[.5,.18],y0+r.y1)});
  if(!p.stack?.length&&['drawers','panel'].includes(p.fronts?.kind)&&p.fronts.count>1&&p.fronts.count<=12)for(let j=1;j<p.fronts.count;j++){const y=y0+low*j/p.fronts.count;add('front',it,[x0+it.bw*.82,y,0],[0,1,0],`Drag split above ${p.label} front ${p.fronts.count-j+1}`,{front:p.fronts.count-j,shape:'grip',only:'front',alts:across(it,[.5,.18],y)});}
  // Depth: the back edge of the top, which stays in sight from any angle. In a stack a lower section's top is
  // covered by the one above, so its depth is taken from the side face that is turned toward the viewer.
  const covered=stacked&&k>0;
  add('depth',it,covered?[left?x0:x1,y0+it.bh/2,it.depth]:[x0+it.bw/2,y0+topH(it,it.bw/2),it.depth],[0,0,1],`Drag depth of ${p.label}`,{shape:'grip',only:'preview',alts:covered?[]:across(it,[.3,.7],0).map(([x])=>[x,y0+topH(it,x-x0),it.depth])});
 });
 return out;
}
// Points are kept at least this far apart (px) so each stays easy to grab; the most useful ones are placed first.
const HANDLE_RANK={divider:0,width:0,height:1,low:1,depth:2,front:3},HANDLE_GAP=20;
function handlesSvg(layout,geo,P,view,opts){
 const specs=handleSpecs(layout,geo,opts).filter(h=>!h.only||h.only===view),taken=[],shown=[];
 const place=(h,at)=>{
  const [x,y,z]=at,[a,b]=P(x,y,z),[c,d]=P(x+h.dir[0]*100,y+h.dir[1]*100,z+h.dir[2]*100),vx=(c-a)/100,vy=(d-b)/100;
  if(Math.hypot(vx,vy)<1e-4||!taken.every(([e,f])=>Math.hypot(a-e,b-f)>=HANDLE_GAP))return false;
  taken.push([a,b]);shown.push({h,a,b,vx,vy,order:specs.indexOf(h)});return true;
 };
 for(const h of [...specs].sort((a,b)=>HANDLE_RANK[a.kind]-HANDLE_RANK[b.kind]))for(const at of [h.at,...(h.alts??[])])if(place(h,at))break;
 return shown.sort((a,b)=>a.order-b.order).map(({h,a,b,vx,vy})=>{
  const turn=Math.atan2(vy,vx)*180/Math.PI+90;
  const mark=h.shape==='grip'?`<rect x="-8" y="-3.5" width="16" height="7" rx="3.5" transform="rotate(${r1(turn)})" fill="#fff" stroke="#143957" stroke-width="2"/>`:`<circle r="5.5" fill="#143957" stroke="#fff" stroke-width="2"/>`;
  return `<g class="ml-drag-handle" data-ml-drag="${h.kind}" data-index="${h.index}"${h.front!=null?` data-front="${h.front}"`:''} data-vx="${vx}" data-vy="${vy}" transform="translate(${r1(a)} ${r1(b)})" tabindex="0" role="button" aria-label="${esc(h.label)}"><circle r="14" fill="transparent"/>${mark}</g>`;
 }).join('');
}
/** 3D preview in a cabinet projection: painted shaker fronts, tops and side faces, so it reads like the photo. */
/** Darken (f<1) or lighten (f>1) a #rrggbb colour. */
function shade(hex,f){
 const m=/^#?([0-9a-f]{6})$/i.exec(hex??'');if(!m)return hex;
 const n=parseInt(m[1],16),c=[n>>16,(n>>8)&255,n&255].map(v=>Math.max(0,Math.min(255,Math.round(f>1?v+(255-v)*(f-1):v*f))));
 return '#'+c.map(v=>v.toString(16).padStart(2,'0')).join('');
}
/**
 * A recipe object (staircase, railing, furniture, custom object) in the 3D preview, drawn as its real pieces
 * instead of a plain box. Every piece is an outline pushed out along one axis; boxes, rounds and cones use their bounding box.
 */
function recipe3d(it,P,pts,left_,interactive){
 const sgn=left_?1:-1,Z=zs=>(it.zf??0)+it.depth-zs;
 const key=q=>Z(q.z+q.d/2)+sgn*(q.x+q.w/2)-(q.y+q.h/2)*0.5;
 const dashed=false;
 const out=[];
 for(const q of [...it.solids].sort((a,b)=>key(b)-key(a))){
  const prism=q.shape==='prism'&&Array.isArray(q.pts)&&q.pts.length>=3;
  const plane=prism?q.plane:'xy',ring=prism?q.pts:[[q.x,q.y],[q.x+q.w,q.y],[q.x+q.w,q.y+q.h],[q.x,q.y+q.h]];
  const at=prism?q.at:q.z,t=prism?q.t:q.d,lo=at,hi=at+t;
  const V=(pt,tt)=>{const [a,b]=pt,[x,y,zs]=plane==='xy'?[a,b,tt]:plane==='zy'?[tt,b,a]:[a,tt,b];return P(it.x+x,it.y+y,Z(zs));};
  const base=MATERIAL_COLORS[q.material]??'#cfcac2',glass=q.material==='glass';
  const near=plane==='xy'?hi:plane==='zy'?(left_?lo:hi):hi,far=near===hi?lo:hi;
  const face=(poly,color)=>`<polygon points="${pts(poly)}" fill="${color}"${glass?' fill-opacity="0.55"':''} stroke="#4b535a" stroke-width="${glass?0.7:0.9}" stroke-linejoin="round"${q.guess?' stroke-dasharray="5 4"':''}/>`;
  const capShade=plane==='xy'?1:plane==='zy'?0.86:1.1;
  out.push(face(ring.map(pt=>V(pt,far)),shade(base,capShade*0.9)));
  for(let n=0;n<ring.length;n++){const a=ring[n],b=ring[(n+1)%ring.length];out.push(face([V(a,lo),V(b,lo),V(b,hi),V(a,hi)],shade(base,plane==='xz'?0.92:plane==='zy'?1:0.93)));}
  out.push(face(ring.map(pt=>V(pt,near)),shade(base,capShade)));
 }
 const hit=interactive?`<polygon data-ml-part="${it.i}" tabindex="0" role="button" aria-label="Edit ${esc(it.p.label)}" points="${pts([P(it.x,it.y,it.zf??0),P(it.x+it.bw,it.y,it.zf??0),P(it.x+it.bw,it.y+it.bh,it.zf??0),P(it.x,it.y+it.bh,it.zf??0)])}" fill="#fff" fill-opacity="0.01"/>`:'';
 return `<g pointer-events="none">${out.join('')}</g>${hit}`;
}
export function previewView(layout,geo=layoutGeometry(layout),id='ml'+(++drawingId),interactive=false){
 const {items,frameW,frameH}=geo,l=layout,u=l.overall.unit;
 const cam=(deg,tilt)=>({xScale:Math.cos(deg*Math.PI/180),cos:Math.sin(deg*Math.PI/180)*0.8,sin:tilt}),{xScale,cos,sin}=cam(viewAngle,viewTilt),left_=cos<0;
 // One pull-out is drawn slid part-way open, so it reads as a pull-out, not a flat panel.
 const open=openPullOut(items),ext=open?open.it.depth*0.42:0;
 const left=60,right=120,top=24,bottom=48,maxW=W-left-right,maxH=360;
 // Framing (scale and position) for a given camera: the whole model, open pull-out included, fits the box.
 const fit=({xScale,cos,sin})=>{const ac=Math.abs(cos),extW=frameW*xScale+geo.maxDepth*ac+ext*ac,extH=frameH+geo.maxDepth*sin+ext*sin,s=Math.min(maxW/extW,maxH/extH),ox=left+(maxW-extW*s)/2-Math.min(-ext*cos,geo.maxDepth*cos)*s,base=top+(extH-ext*sin)*s;return {s,ox,base,H:base+ext*sin*s+bottom};};
 // The editor turns the model in place: scale and centre stay those of the default camera, so turning never
 // makes it jump, shrink or slide. Static drawings are framed for their own camera.
 const home=interactive?cam(VIEW_DEFAULT.angle,VIEW_DEFAULT.tilt):{xScale,cos,sin},{s,ox,base,H}=fit(home);
 const cx=frameW/2,cy=frameH/2,cz=geo.maxDepth/2,ax=ox+(cx*home.xScale+cz*home.cos)*s,ay=base-(cy+cz*home.sin)*s;
 const P=(x,y,z)=>[ax+((x-cx)*xScale+(z-cz)*cos)*s,ay-((y-cy)+(z-cz)*sin)*s];
 const pts=a=>a.map(([x,y])=>`${r1(x)},${r1(y)}`).join(' ');
 const PAINT='#f4f1ea',SIDE='#dcd6cb',TOP='#e9e4da',EDGE='#7d8790';
 const out=[];
 const f0=P(0,0,0),f1=P(frameW,0,0),f2=P(frameW,0,geo.maxDepth),f3=P(0,0,geo.maxDepth);
 out.push(`<polygon points="${pts([f0,f1,f2,f3])}" fill="#eef0f1"/>`);
 // Top-down then left-to-right, so each neighbour covers the side face it sits against.
 // Back to front (whole-wall drawings), then top-down and left-to-right, so each neighbour covers the face behind it.
 const order=[...items].sort((a,b)=>(b.zf??0)-(a.zf??0)||Number(Boolean(a.inside))-Number(Boolean(b.inside))||b.y-a.y||(left_?b.x-a.x:a.x-b.x));
 for(const it of order){
  if(it.solids?.length&&!it.solids.every(q=>q.role==='placeholder')){out.push(recipe3d(it,P,pts,left_,interactive));continue;}
  const k=items.indexOf(it),x0=it.x,x1=it.x+it.bw,y0=it.y,z0=it.zf??0,d=z0+it.depth,guess=it.guessA||it.guessB||it.guessD||it.guessLow||it.guessPos,dash=guess?' stroke-dasharray="5 4"':geo.composed&&!it.inQuote?' stroke-dasharray="3 3"':'';
  const cabinet=!geo.composed||it.kind==='cabinet',darkFace=geo.composed&&dark(it);
  const outline=it.top.map(([dx,ht])=>[x0+dx,y0+ht]);
  const sx=left_?x0:x1,sy=y0+(left_?it.hl:it.hr);
  // Something set inside another part shows only its face, flush with the opening.
  if(!it.inside)out.push(`<polygon points="${pts([P(sx,y0,z0),P(sx,sy,z0),P(sx,sy,d),P(sx,y0,d)])}" fill="${darkFace?'#14181c':it.kind==='slat_wall'&&geo.composed?'#b8915c':SIDE}" stroke="${EDGE}" stroke-width="1" stroke-linejoin="round"${dash}/>`);
  // One top face per straight piece of the outline: the sloped part and any flat part after it.
  if(!it.inside)for(let n=1;n<outline.length;n++){const [ax,ay]=outline[n-1],[bx,by]=outline[n];out.push(`<polygon points="${pts([P(ax,ay,z0),P(bx,by,z0),P(bx,by,d),P(ax,ay,d)])}" fill="${darkFace?'#2b3036':it.kind==='slat_wall'&&geo.composed?'#c9a26b':TOP}" stroke="${EDGE}" stroke-width="1" stroke-linejoin="round"${dash}/>`);}
  const face=[P(x0,y0,z0),...outline.map(([ox_,oy_])=>P(ox_,oy_,z0)),P(x1,y0,z0)];
  out.push(`<clipPath id="${id}-p${k}"><polygon points="${pts(face)}"/></clipPath><polygon ${interactive?`data-ml-part="${it.i}" tabindex="0" role="button" aria-label="Edit ${esc(it.p.label)}"`:``} points="${pts(face)}" fill="${cabinet?PAINT:KIND_FILL[it.kind]??PAINT}" stroke="${EDGE}" stroke-width="1.2" stroke-linejoin="round"${dash}/>`);
  if(guess)out.push(`<polygon points="${pts(face)}" fill="url(#${id}-hatch)" opacity="0.35"/>`);
  const [fx,fyb]=P(x0,y0,z0),fw=it.bw*s*xScale,fh=Math.max(it.hl,it.hr)*s;
  if(!cabinet){out.push(`<g pointer-events="none" clip-path="url(#${id}-p${k})">${kindSvg(it,fx,fyb-fh,fw,fh,s*xScale)}</g>`);continue;}
  const style={stroke:'#9aa1a7',inner:'#cbc4b8',handle:it.p.handles===false?null:'#5d656c',shaker:true};
  if(it.p.stack?.length){out.push(`<g pointer-events="none" clip-path="url(#${id}-p${k})">${stackSvg(it,fx,fyb,fw,s,{...style,xScale,skip:open?.it===it?open.index:-1})}</g>`);continue;}
  if(open?.it===it)continue;
  if(it.p.fronts?.kind==='drawers' && it.hl!==it.hr && !it.guessLow){
   const inset=Math.min(10,it.bw*s*.09,Math.abs(it.hl-it.hr)*s*.2);
   const bottom=fyb-Math.min(it.hl,it.hr)*s-inset;
   const high=fyb-Math.max(it.hl,it.hr)*s+inset;
   const triangle=it.hl<it.hr?[[fx+inset*3,bottom],[fx+fw-inset,high+inset],[fx+fw-inset,bottom]]:[[fx+inset,bottom],[fx+inset,high+inset],[fx+fw-inset*3,bottom]];
   if(high<bottom)out.push(`<polygon points="${pts(triangle)}" fill="none" stroke="#cbc4b8" stroke-width="1"/>`);
  }
  out.push(`<g pointer-events="none" clip-path="url(#${id}-p${k})">${frontsSvg(it,fx,fyb-Math.min(it.hl,it.hr)*s,fw,Math.min(it.hl,it.hr)*s,{stroke:'#9aa1a7',inner:'#cbc4b8',handle:it.p.handles===false?null:'#5d656c',shaker:true})}</g>`);
  if((!it.p.fronts||it.p.fronts.count==null)&&fw>30&&Math.min(it.hl,it.hr)*s>30)out.push(`<text x="${r1(fx+fw/2)}" y="${r1(fyb-Math.min(it.hl,it.hr)*s/2+5)}" text-anchor="middle" font-size="13" font-weight="700" fill="${UNKNOWN}">?</text>`);
 }
 out.push(`<line x1="${r1(f0[0])}" y1="${r1(f0[1])}" x2="${r1(f1[0])}" y2="${r1(f1[1])}" stroke="#5d656c" stroke-width="2.5" stroke-linecap="round"/>`);
 if(open)out.push(pulledOutSvg(open,ext,P,pts,s,cos,sin,left_));
 out.push(pill((f0[0]+f1[0])/2,f0[1]+22+ext*sin*s,`Width ${dimText(l.overall.width,u)}`,l.overall.width==null?UNKNOWN:INK));
 out.push(pill(f0[0]-18-(left_?geo.maxDepth*Math.abs(cos)*s:Math.max(0,ext*cos*s)),f0[1]-frameH*s/2,`Height ${dimText(l.overall.height,u)}`,l.overall.height==null?UNKNOWN:INK,{rotate:true}));
 const [dx,dy]=P(left_?0:frameW,0,geo.maxDepth/2);
 if(Math.abs(cos)>0.06)out.push(pill(dx+(left_?-10:10),dy+4,`Depth ${dimText(l.overall.depth,u)}`,l.overall.depth==null?UNKNOWN:INK,{anchor:left_?'end':'start'}));
 if(interactive)out.push(handlesSvg(layout,geo,P,'preview',{left:left_}));
 return {svg:svgWrap(id,'preview',`3D preview of the measured layout${open?', with one pull-out shown slid open':''}`,H,out.join('')),width:W,height:H};
}
/** The left-most pull-out to show open (pulled toward the viewer it covers no other section): a pull-out front in a stack, or a section that is one pull-out. */
function openPullOut(items){
 for(const it of [...items].sort((a,b)=>a.x-b.x)){
  if(it.guessA||it.guessB||(it.zf??0)>0||(it.kind&&it.kind!=='cabinet'))continue;
  const region=stackRegions(it).find(r=>r.kind==='pull-out');
  if(region)return {it,index:region.index,y0:region.y0,y1:region.y1};
  if(!it.p.stack?.length&&it.p.fronts?.kind==='pull-outs'&&it.p.fronts.count===1)return {it,index:-1,y0:0,y1:null};
 }
 return null;
}
// A pull-out slid toward the viewer: dark opening, open wooden side with shelves, then its painted front.
function pulledOutSvg({it,y0,y1},ext,P,pts,s,cos,sin,fromLeft=false){
 const PAINT='#f4f1ea',EDGE='#7d8790',WOOD='#e6cfa3',WOOD_DARK='#c7a46c',HOLE='#2f3438';
 const xa=it.x+it.bw*0.03,xb=it.x+it.bw*0.97,y=it.y;
 const topAt=x=>topH(it,x-it.x),b=y+y0;
 const tl=y+(y1??topAt(xa)),tr=y+(y1??topAt(xb));
 // The outline across the pull-out's top, including any kink where a slope turns flat.
 const outline=[xa,...(y1==null?it.top.map(([dx])=>it.x+dx).filter(x=>x>xa&&x<xb):[]),xb].map(x=>[x,y+(y1??topAt(x))]);
 const face=z=>[P(xa,b,z),...outline.map(([x,h])=>P(x,h,z)),P(xb,b,z)];
 const out=[`<polygon points="${pts(face(0))}" fill="${HOLE}" opacity="0.88"/>`];
 // Open side: the pull-out's shelves show through, as in a real under-stair pull-out.
 const sx=fromLeft?xa:xb,st=fromLeft?tl:tr;
 out.push(`<polygon points="${pts([P(sx,b,-ext),P(sx,st,-ext),P(sx,st,0),P(sx,b,0)])}" fill="${WOOD}" stroke="${WOOD_DARK}" stroke-width="1" stroke-linejoin="round"/>`);
 const shelves=Math.max(1,Math.min(5,Math.round((st-b)/380)));
 for(let k=0;k<=shelves;k++){const yh=b+(st-b)*k/(shelves+1)+ (k===0?8:0);const [a1,a2]=P(sx,yh,-ext),[c1,c2]=P(sx,yh,0);out.push(`<line x1="${r1(a1)}" y1="${r1(a2)}" x2="${r1(c1)}" y2="${r1(c2)}" stroke="${WOOD_DARK}" stroke-width="${k===0?3:2.2}" stroke-linecap="round"/>`);}
 for(let n=1;n<outline.length;n++){const [ax,ay]=outline[n-1],[bx,by]=outline[n];out.push(`<polygon points="${pts([P(ax,ay,-ext),P(bx,by,-ext),P(bx,by,0),P(ax,ay,0)])}" fill="#efdcb5" stroke="${WOOD_DARK}" stroke-width="1" stroke-linejoin="round"/>`);}
 const front=face(-ext);
 out.push(`<polygon points="${pts(front)}" fill="${PAINT}" stroke="${EDGE}" stroke-width="1.2" stroke-linejoin="round"/>`);
 // The front is the face shifted toward the viewer; reuse the face outline for its shaker frame.
 const xs=outline.map(([x])=>P(x,0,-ext)[0]);
 const topY=px=>{const pt=outline.map(([x,h])=>P(x,h,-ext));for(let n=1;n<pt.length;n++)if(px<=pt[n][0])return pt[n-1][1]+(pt[n][1]-pt[n-1][1])*(px-pt[n-1][0])/(pt[n][0]-pt[n-1][0]||1);return pt.at(-1)[1];};
 out.push(regionSvg('pull-out',front[0][0],front.at(-1)[0],front[0][1],topY,xs,{stroke:'#9aa1a7',inner:'#cbc4b8',handle:it.p.handles===false?null:'#5d656c',shaker:true}));
 return out.join('');
}
/** The measured front view on its own. */
export const layoutDrawing=layout=>frontView(layout);
export function layoutViews(layout){
 const geo=layoutGeometry(layout),id='ml'+(++drawingId);
 return {preview:previewView(layout,geo,id+'a'),front:frontView(layout,geo,id+'b'),top:topView(layout,geo,id+'c')};
}
let viewAngle=30,viewTilt=0.25;
export const VIEW_DEFAULT={angle:30,tilt:0.25};
/** Turn the 3D view: angle is the yaw in degrees (negative shows the left side), tilt how much of the top shows. */
export const setView=({angle=viewAngle,tilt=viewTilt}={})=>{viewAngle=Math.max(-60,Math.min(60,Number(angle)||0));viewTilt=Math.max(0.04,Math.min(0.6,Number(tilt)||0));return {angle:viewAngle,tilt:viewTilt};};
export const setViewAngle=value=>{setView({angle:Number(value)||30});};
export const VIEW_NAMES={front:'Front',preview:'3D view'};
export function viewsFigure(layout){
 return `<figure class="ml-figure" data-view="front">${frontView(layout).svg}</figure>`;
}
const cell=(n,u)=>n==null?'<td class="ml-missing"><span>?</span></td>':`<td>${esc(num(n))}<small> ${esc(u)}</small></td>`;
export const heightEnds=p=>p.slope==='down_left'?[p.lowHeight??null,p.height]:[p.height,p.lowHeight??null];
const heightCell=p=>{
 if(!p.slope||p.slope==='none')return cell(p.height,p.unit);
 const [left,right]=heightEnds(p);
 return left==null||right==null?`<td class="ml-missing"><span>${esc(num0(left))} → ${esc(num0(right))}</span></td>`:`<td>${num(left)} → ${num(right)}<small> ${esc(p.unit)} (left → right)</small></td>`;
};
// Per-section "confirm width, height" checks are already visible as ? in the table.
export const layoutChecks=layout=>layout.issues.filter(t=>!/: confirm (?:width|height|depth|quantity)/.test(t));
let currentView='front';
export const getCurrentView=()=>currentView;
export const setCurrentView=view=>{if(VIEW_NAMES[view])currentView=view;};
/** Shape buttons for each staircase: one click says straight / turns left / turns right (and how many steps before the landing). */
export function stairShapeHtml(layout){
 return layout.parts.map((p,i)=>{
  const c=constructOf(p);if(c?.template!=='stair')return '';
  const shape=c.shape??'straight',sure=Boolean(c.shapeConfirmed);
  const btn=(value,label)=>`<button type="button" class="ml-shape-btn" data-stair-shape="${value}" data-stair-part="${i}" aria-pressed="${shape===(value==='straight'?'straight':'l_'+value)}">${label}</button>`;
  return `<div class="ml-shape" data-stair-row="${i}" role="group" aria-label="${esc(p.label)} shape"><span class="ml-shape-title">${esc(p.label)} · shape${sure?'':' <em>(check against your photo)</em>'}</span><span class="ml-shape-buttons">${btn('straight','Straight')}${btn('left','Turns left')}${btn('right','Turns right')}</span>${shape==='straight'?'':`<label class="ml-shape-steps"><span>Steps before the landing</span><input type="number" min="1" max="${Math.max(1,(c.risers??2)-1)}" step="1" data-stair-lower="${i}" value="${c.lowerRisers??''}" placeholder="${Math.floor((c.risers??2)/2)} (guess)" aria-label="Steps before the landing"></label>`}</div>`;
 }).join('');
}
export function measuredLayoutHtml(review){
 if(!review)return '';
 const {layout:l,confirmed}=review;
 const rows=l.parts.map((p,i)=>`<tr data-part="${i+1}"><th scope="row"><span class="ml-num">${i+1}</span>${esc(p.label)}${l.arrangement==='composed'&&(p.group||!inQuoteOf(p))?`<small class="ml-tag">${esc([p.group,!inQuoteOf(p)?'not in quote':''].filter(Boolean).join(' · '))}</small>`:''}</th>${cell(p.width,p.unit)}${heightCell(p)}${cell(p.depth,p.unit)}<td class="ml-fronts">${l.arrangement==='composed'&&p.kind&&p.kind!=='cabinet'?esc(kindLabel(p)):p.fronts||p.stack?.length?esc(stackLabel(p)):'<span class="ml-q">?</span>'}</td>${p.quantity==null?'<td class="ml-missing"><span>?</span></td>':`<td>${p.quantity}</td>`}</tr>`).join('');
 return `<section class="measured-layout" aria-label="Measured layout"><header class="ml-head"><div><h3>${esc(l.title)}</h3></div><button type="button" class="ml-edit-button" data-workshop-edit>Edit</button></header><div class="ml-views">${viewsFigure(l,currentView)}</div>${confirmed?'':stairShapeHtml(l)}<div class="ml-table-wrap"><table class="ml-table"><thead><tr><th scope="col">Section</th><th scope="col">Width</th><th scope="col">Height</th><th scope="col">Depth</th><th scope="col">Fronts</th><th scope="col">Qty</th></tr></thead><tbody>${rows}<tr class="ml-overall" data-part="0"><th scope="row">Overall</th>${cell(l.overall.width,l.overall.unit)}${cell(l.overall.height,l.overall.unit)}${cell(l.overall.depth,l.overall.unit)}<td></td><td></td></tr></tbody></table></div><p class="ml-note">Design sizes · confirm on site.</p></section>`;
}
