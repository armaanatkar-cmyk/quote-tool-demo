import {fillSlopeHeights,compositionChecks,looksLikeRow,answeredObjectIssue,inQuoteOf,kindOf,constructOf,constructIssues} from '../public/layout-model.js';
import {MATERIALS,TEMPLATES,FURNITURE,pieceShapeOf,constructScope,isConstructIssue} from '../public/shapes.js';
export {fillSlopeHeights} from '../public/layout-model.js';
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { UserError } from './errors.mjs';
const dimension=z.number().finite().positive().max(100000).nullable();
const units=['mm','cm','in','ft'];
const dimensions={width:dimension,height:dimension,depth:dimension,unit:z.enum(units)};
// What covers the front of a section, and whether its top follows a slope (for example under stairs).
export const frontKinds=['drawers','doors','pull-outs','open','panel'];
const fronts=z.object({kind:z.enum(frontKinds),count:z.number().int().positive().max(40).nullable()}).strict().nullable().optional();
// Mixed fronts in one section, listed TOP to bottom (for example a sloped pull-out above two drawers).
// height is the front's height at the section's low end; null shares the remaining height equally.
export const stackKinds=['pull-out','drawer','door','open','panel'];
const stack=z.array(z.object({kind:z.enum(stackKinds),height:dimension.optional()}).strict()).min(1).max(12).nullable().optional();
// slopeRun: how far (in the section's unit) a slope carried on from the neighbouring section rises before the top runs flat.
const shape={fronts,stack,slope:z.enum(['none','down_left','down_right','continue']).optional(),lowHeight:dimension.optional(),slopeRun:dimension.optional()};
// Whole-wall designs ('composed'): what each object is, whether it is built (priced) or only shown, which group it
// belongs to, and where it sits. Positions are exact offsets when the sketch gives them (x from the left edge, y from
// the floor to the part's bottom, z out from the wall to its back) or plain relations the app resolves.
export const partKinds=['cabinet','wall_panel','slat_wall','shelf','countertop','tv','fireplace','appliance','window','door','stair','railing','custom','other'];
export const placeRelations=['on_floor','on_wall','on_top_of','above','below','left_of','right_of','center_x','center_y','align_left','align_right','align_top','align_bottom','in_front_of','inside'];
// A recipe for anything that is not a plain cabinet (see public/shapes.js). It keeps its own unit, so editing the
// drawing's unit never changes it. Unknown numbers are null; code fills typical values and flags them.
const cnum=z.number().finite().positive().max(100000).nullable().optional();
const coff=z.number().finite().min(0).max(100000).optional();
const who=z.object({treads:z.enum(['build','supplied']).optional(),stringer:z.enum(['build','supplied']).optional(),rail:z.enum(['build','supplied']).optional()}).strict().optional();
const material=z.enum(MATERIALS).optional(),workBy=z.enum(['build','supplied']).optional(),pieceName=z.string().min(1).max(80);
const repeat=z.object({n:z.number().int().min(2).max(200),dx:z.number().finite().optional(),dy:z.number().finite().optional(),dz:z.number().finite().optional()}).strict().optional();
const pieceBase={label:pieceName,material,work:workBy,x:coff,y:coff,z:coff,repeat};
const pointPair=z.tuple([z.number().finite(),z.number().finite()]);
export const pieceSchema=z.discriminatedUnion('shape',[
 z.object({shape:z.literal('box'),...pieceBase,w:z.number().finite().positive().max(100000),h:z.number().finite().positive().max(100000),d:z.number().finite().positive().max(100000)}).strict(),
 z.object({shape:z.literal('cylinder'),...pieceBase,diameter:z.number().finite().positive().max(100000),length:z.number().finite().positive().max(100000),axis:z.enum(['x','y','z']).optional()}).strict(),
 z.object({shape:z.literal('prism'),...pieceBase,plane:z.enum(['xy','zy','xz']),points:z.array(pointPair).min(3).max(12),thickness:z.number().finite().positive().max(100000),at:coff}).strict(),
 z.object({shape:z.literal('sphere'),...pieceBase,diameter:z.number().finite().positive().max(100000)}).strict(),
 z.object({shape:z.literal('cone'),...pieceBase,diameter:z.number().finite().positive().max(100000),topDiameter:z.number().finite().min(0).max(100000).optional(),length:z.number().finite().positive().max(100000),axis:z.enum(['x','y','z']).optional()}).strict(),
 z.object({shape:z.literal('triangle'),...pieceBase,w:z.number().finite().positive().max(100000),h:z.number().finite().positive().max(100000),d:z.number().finite().positive().max(100000),peak:z.enum(['left','right','center']).optional()}).strict(),
 z.object({shape:z.literal('arch'),...pieceBase,w:z.number().finite().positive().max(100000),h:z.number().finite().positive().max(100000),d:z.number().finite().positive().max(100000)}).strict(),
 z.object({shape:z.literal('lshape'),...pieceBase,w:z.number().finite().positive().max(100000),h:z.number().finite().positive().max(100000),d:z.number().finite().positive().max(100000),leg:z.number().finite().positive().max(100000).optional()}).strict(),
]);
// Ready-made furniture: the same few sizes for each, so one schema line per template is generated, not written out.
const furniture=Object.entries(FURNITURE).map(([template,keys])=>z.object({template:z.literal(template),unit:z.enum(units),...Object.fromEntries(keys.map(k=>[k,cnum])),material,work:workBy,...(template==='table'?{shape:z.enum(['rect','round']).optional()}:{}),...(template==='shelving'?{shelves:z.number().int().min(0).max(20).nullable().optional(),back:z.boolean().optional()}:{})}).strict());
export const constructSchema=z.discriminatedUnion('template',[
 z.object({template:z.literal('stair'),unit:z.enum(units),risers:z.number().int().min(2).max(60),riser:cnum,rise:cnum,run:cnum,width:cnum,treadThickness:cnum,shape:z.enum(['straight','l_left','l_right']).optional(),lowerRisers:z.number().int().min(1).max(59).nullable().optional(),landing:cnum,stringer:z.enum(['steel','wood','none']).optional(),stringerWidth:cnum,stringerDepth:cnum,rail:z.enum(['glass','balusters','none']).optional(),railHeight:cnum,topGuard:cnum,shapeConfirmed:z.boolean().optional(),treadMaterial:material,openRisers:z.boolean().optional(),wallSide:z.enum(['left','right','none']).optional(),who}).strict(),
 z.object({template:z.literal('railing'),unit:z.enum(units),length:cnum,height:cnum,type:z.enum(['glass','balusters']).optional(),who}).strict(),
 z.object({template:z.literal('pieces'),unit:z.enum(units),pieces:z.array(pieceSchema).min(1).max(30)}).strict(),
 ...furniture,
 z.object({template:z.literal('unknown'),unit:z.enum(units).optional(),description:z.string().min(1).max(160)}).strict(),
]);
const offset=z.number().finite().min(0).max(100000).nullable();
const place=z.array(z.object({rel:z.enum(placeRelations),ref:z.string().min(1).max(100).nullable().optional(),gap:offset.optional()}).strict()).max(4).optional();
const interiorSchema=z.object({design:z.enum(['rear_storage','reference_organizer']).optional(),tableSlot:z.object({width:dimension,depth:dimension,height:dimension}).strict().optional(),applianceWidth:dimension.optional(),upperShelf:z.object({width:dimension,depth:dimension,height:dimension}).strict().optional(),rearShelves:z.number().int().min(0).max(4),rearDepth:z.number().finite().positive(),unit:z.enum(units),contents:z.array(z.enum(['table_extensions','mop'])).max(2)}).strict();
const nudge=z.object({x:z.number().finite().min(-100000).max(100000).optional(),y:z.number().finite().min(-100000).max(100000).optional()}).strict();
const pieceShift=z.object({name:z.string().max(40),x:z.number().finite().min(-100000).max(100000).optional(),y:z.number().finite().min(-100000).max(100000).optional(),z:z.number().finite().min(-100000).max(100000).optional()}).strict();
const composition={interior:interiorSchema.nullable().optional(),construct:constructSchema.nullable().optional(),kind:z.enum(partKinds).optional(),inQuote:z.boolean().optional(),group:z.string().min(1).max(60).nullable().optional(),x:offset.optional(),y:offset.optional(),z:offset.optional(),spacing:offset.optional(),nudge:nudge.optional(),shifts:z.array(pieceShift).max(48).optional(),place,shelves:z.number().int().min(0).max(12).nullable().optional(),handles:z.boolean().optional(),sides:z.object({left:z.boolean().optional(),right:z.boolean().optional()}).strict().optional(),hidden:z.array(z.string().trim().min(1).max(40)).max(24).optional()};
export const MAX_PARTS=20;
export const arrangements=['side_by_side','stacked','separate','composed'];
export const measuredLayoutSchema=z.object({
 source:z.string().min(1).max(120),
 title:z.string().min(1).max(120),
 arrangement:z.enum(arrangements),
 overall:z.object(dimensions).strict(),
 parts:z.array(z.object({label:z.string().min(1).max(100),...dimensions,quantity:z.number().int().positive().max(1000).nullable(),...shape,...composition}).strict()).min(1).max(MAX_PARTS),
 issues:z.array(z.string().min(1).max(240)).max(16),
}).strict();
// A reviewed layout also lists one check per missing measurement, so it may carry more issues than a model reply.
export const measuredReviewSchema=z.object({id:z.string().regex(/^[a-f0-9]{24}$/),layout:measuredLayoutSchema.extend({issues:z.array(z.string().min(1).max(240)).max(28)}),confirmed:z.boolean()}).strict();
// Values a person types into the layout review. null clears a value back to unknown.
const edited=z.number().finite().positive().max(100000).nullable();
export const layoutEditsSchema=z.object({
 unit:z.enum(units).optional(),
 overall:z.object({width:edited,height:edited,depth:edited}).strict(),
 parts:z.array(z.object({width:edited,height:edited,depth:edited,quantity:z.number().int().positive().max(1000).nullable(),...shape,...composition}).strict()).min(1).max(MAX_PARTS),
}).strict();

const unitAliases={mm:'mm',millimeter:'mm',millimeters:'mm',millimetre:'mm',millimetres:'mm',cm:'cm',centimeter:'cm',centimeters:'cm',centimetre:'cm',centimetres:'cm',in:'in',inch:'in',inches:'in','"':'in',ft:'ft',foot:'ft',feet:'ft',"'":'ft'};
const unitOf=(value,fallback)=>unitAliases[String(value??'').trim().toLowerCase().replace(/\.$/,'')]??fallback;
const numberOf=value=>{
 const n=typeof value==='number'?value:typeof value==='string'?Number.parseFloat(value.replace(/[^0-9.]/g,'')):NaN;
 return Number.isFinite(n)&&n>0&&n<=100000?n:null;
};
const text=(value,max,fallback)=>String(value??'').replace(/\s+/g,' ').trim().slice(0,max)||fallback;
/** Repair a model-read layout instead of discarding a whole sketch over one malformed field. Returns null when nothing usable was read. */
export function coerceLayout(raw,{source='Dimension sketch'}={}){
 if(!raw||typeof raw!=='object')return null;
 const issues=[];
 const declared=unitOf(raw.overall?.unit,null)??unitOf((raw.parts??[]).find(p=>unitOf(p?.unit,null))?.unit,null);
 const unit=declared??'in';
 if(!declared)issues.push('The sketch does not show units. Inches are assumed; change them if needed.');
 const sizes=(item,fallback)=>({width:numberOf(item?.width),height:numberOf(item?.height),depth:numberOf(item?.depth),unit:unitOf(item?.unit,fallback)});
 const parts=(Array.isArray(raw.parts)?raw.parts:[]).filter(p=>p&&typeof p==='object').slice(0,MAX_PARTS).map((p,i)=>{
  const quantity=numberOf(p.quantity);
  const part={label:text(p.label??p.name,100,`Section ${i+1}`),...sizes(p,unit),quantity:quantity&&Number.isInteger(quantity)&&quantity<=1000?quantity:null};
  const kind=String(p.fronts?.kind??'').toLowerCase().replace(/^(drawer|door|pull-?out)$/,m=>({drawer:'drawers',door:'doors'}[m]??'pull-outs')).replace(/^pullouts?$/,'pull-outs');
  if(frontKinds.includes(kind)){const count=numberOf(p.fronts.count);part.fronts={kind,count:count&&Number.isInteger(count)&&count<=40?count:null};}
  const items=(Array.isArray(p.stack)?p.stack:[]).slice(0,12).map(f=>{
   const k=String(f?.kind??f??'').toLowerCase().replace(/[\s_]+/g,'-').replace(/^pullout/,'pull-out').replace(/s$/,'').replace(/^open-shel(f|ve)$/,'open').replace(/^shel(f|ve)$/,'open');
   return stackKinds.includes(k)?{kind:k,height:numberOf(f?.height)}:null;
  }).filter(Boolean);
  if(items.length){
   part.stack=items;
   // The single-kind summary stays for older screens and checks: every front is counted.
   const same=items.every(f=>f.kind===items[0].kind);
   part.fronts={kind:same?{'pull-out':'pull-outs',drawer:'drawers',door:'doors',open:'open',panel:'panel'}[items[0].kind]:'pull-outs',count:items.length};
  }
  if(['down_left','down_right'].includes(p.slope)){part.slope=p.slope;part.lowHeight=numberOf(p.lowHeight);if(numberOf(p.slopeRun))part.slopeRun=numberOf(p.slopeRun);}
  else if(p.slope==='none')part.slope='none';
  Object.assign(part,coerceComposition(p,issues,unit));
  return part;
 });
 if(Array.isArray(raw.parts)&&raw.parts.length>MAX_PARTS)issues.push(`The sketch shows ${raw.parts.length} sections; the first ${MAX_PARTS} are listed.`);
 const overall=sizes(raw.overall,unit);
 // A straight stair's width runs along the wall. A diagram that gives its run as the depth is turned round (part and overall together).
 for(const p of parts)if(p.construct?.template==='stair'&&(p.construct.shape??'straight')==='straight'&&p.width!=null&&p.depth!=null&&p.width<p.depth){
  if(overall.unit===p.unit&&overall.width===p.width&&overall.depth===p.depth)[overall.width,overall.depth]=[overall.depth,overall.width];
  [p.width,p.depth]=[p.depth,p.width];
 }
 if(!parts.length){
  if(overall.width==null&&overall.height==null&&overall.depth==null)return null;
  parts.push({label:'Whole unit',...overall,quantity:1});
 }
 const layout={
  source:text(raw.source,120,source),
  title:text(raw.title,120,'Measured layout'),
  arrangement:parts.some(p=>p.construct)?'composed':arrangements.includes(raw.arrangement)?raw.arrangement:parts.some(p=>p.x!=null||p.y!=null||p.place?.length)?'composed':'side_by_side',
  overall,parts,
  issues:[...issues,...(Array.isArray(raw.issues)?raw.issues:[])].map(t=>text(t,240,'')).filter(Boolean).slice(0,16),
 };
 return measuredLayoutSchema.parse(fillSlopeHeights(layout));
}
const offsetOf=value=>{const n=typeof value==='number'?value:typeof value==='string'&&value.trim()!==''?Number.parseFloat(value.replace(/[^0-9.]/g,'')):NaN;return Number.isFinite(n)&&n>=0&&n<=100000?n:null;};
const KIND_ALIASES={television:'tv',screen:'tv',monitor:'tv',shelves:'shelf',floating_shelf:'shelf',floating_shelves:'shelf',slats:'slat_wall',slat_panel:'slat_wall',accent_wall:'wall_panel',panel:'wall_panel',feature_wall:'wall_panel',counter:'countertop',top:'countertop',insert:'fireplace',cabinets:'cabinet',base_cabinet:'cabinet',wall_cabinet:'cabinet',upper_cabinet:'cabinet',vanity:'cabinet',credenza:'cabinet'};
const REL_ALIASES={on:'on_top_of',on_top:'on_top_of',top_of:'on_top_of',ontop:'on_top_of',right:'right_of',left:'left_of',beside:'right_of',centered_on:'center_x',center:'center_x',centred_on:'center_x',centre_x:'center_x',centre_y:'center_y',floor:'on_floor',wall:'on_wall',mounted:'on_wall',in:'inside',within:'inside',front:'in_front_of'};
/**
 * Repair a model-written recipe instead of trusting it: only known fields survive, numbers are cleaned, bad pieces
 * are dropped. A recipe that still cannot be used becomes an "unknown object" placeholder and a plain question.
 */
export function coerceConstruct(raw,{label='This object',unit='in'}={}){
 const notes=[],key=v=>String(v??'').trim().toLowerCase().replace(/[\s-]+/g,'_');
 const unknown=why=>{notes.push(`${label}: ${why} What is it, and do we build it?`);return {construct:{template:'unknown',unit,description:label.slice(0,160)},notes};};
 if(!raw||typeof raw!=='object')return unknown('I could not work out its shape.');
 const template=key(raw.template);if(!TEMPLATES.includes(template))return unknown('I could not work out its shape.');
 if(template==='unknown')return {construct:{template:'unknown',unit,description:text(raw.description,160,label)},notes:[`${label}: I’m not sure what this is. What is it, and do we build it?`]};
 const u=unitOf(raw.unit,unit),n=v=>numberOf(v),off=v=>offsetOf(v)??undefined;
 const one=(v,list)=>list.includes(key(v))?key(v):undefined;
 const whoOf=w=>{if(!w||typeof w!=='object')return undefined;const o={};for(const k of ['treads','stringer','rail'])if(['build','supplied'].includes(key(w[k])))o[k]=key(w[k]);return Object.keys(o).length?o:undefined;};
 let out;
 if(template==='stair'){
  const risers=n(raw.risers??raw.steps);if(!risers||risers<2)return unknown('I could not tell how many steps it has.');
  let shape=one(raw.shape,['straight','l_left','l_right']);
  if(!shape){const t=key(raw.shape);shape=/right/.test(t)?'l_right':/left/.test(t)?'l_left':/^(?:l|l_shaped|turn|winder)/.test(t)?'l_left':'straight';if(/^(?:l|l_shaped|turn)/.test(t)&&!/left|right/.test(t))notes.push(`${label}: does the stair turn left or right at the landing? Left is shown.`);}
  const low=n(raw.lowerRisers);
  out={template,unit:u,risers:Math.min(60,Math.round(risers)),riser:n(raw.riser),rise:n(raw.rise),run:n(raw.run),width:n(raw.width),treadThickness:n(raw.treadThickness),shape,...(low&&low<risers?{lowerRisers:Math.round(low)}:{}),landing:n(raw.landing),stringer:one(raw.stringer,['steel','wood','none'])??'none',stringerWidth:n(raw.stringerWidth),stringerDepth:n(raw.stringerDepth),rail:one(raw.rail,['glass','balusters','none'])??'none',railHeight:n(raw.railHeight),topGuard:n(raw.topGuard),...(raw.shapeConfirmed===true?{shapeConfirmed:true}:{}),...(one(raw.treadMaterial,MATERIALS)?{treadMaterial:one(raw.treadMaterial,MATERIALS)}:{}),...(typeof raw.openRisers==='boolean'?{openRisers:raw.openRisers}:{}),...(one(raw.wallSide,['left','right','none'])?{wallSide:one(raw.wallSide,['left','right','none'])}:{}),...(whoOf(raw.who)?{who:whoOf(raw.who)}:{})};
 }else if(template==='railing'){
  out={template,unit:u,length:n(raw.length),height:n(raw.height),type:one(raw.type,['glass','balusters'])??'glass',...(whoOf(raw.who)?{who:whoOf(raw.who)}:{})};
 }else if(FURNITURE[template]){
  const sizes=Object.fromEntries(FURNITURE[template].map(k=>[k,n(raw[k])]).filter(([,v])=>v!=null));
  out={template,unit:u,...sizes,...(one(raw.material,MATERIALS)?{material:one(raw.material,MATERIALS)}:{}),...(['build','supplied'].includes(key(raw.work))?{work:key(raw.work)}:{}),...(template==='table'&&one(raw.shape,['rect','round'])?{shape:key(raw.shape)}:{}),...(template==='shelving'&&Number.isInteger(raw.shelves)&&raw.shelves>=0&&raw.shelves<=20?{shelves:raw.shelves}:{}),...(template==='shelving'&&typeof raw.back==='boolean'?{back:raw.back}:{})};
 }else{
  const pieces=(Array.isArray(raw.pieces)?raw.pieces:[]).slice(0,30).map((p,i)=>{
   if(!p||typeof p!=='object')return null;
   // Any common name for a shape is understood ("square", "disc", "wedge", "ball"...); a missing size is read from the other words people use for it.
   const shape=pieceShapeOf(p.shape)??(Array.isArray(p.points)?'prism':null);
   const base={label:text(p.label??p.name,80,`Piece ${i+1}`),...(one(p.material,MATERIALS)?{material:one(p.material,MATERIALS)}:{}),...(['build','supplied'].includes(key(p.work))?{work:key(p.work)}:{}),...(off(p.x)!==undefined?{x:off(p.x)}:{}),...(off(p.y)!==undefined?{y:off(p.y)}:{}),...(off(p.z)!==undefined?{z:off(p.z)}:{})};
   const rn=n(p.repeat?.n);if(rn&&rn>=2)base.repeat={n:Math.min(200,Math.round(rn)),...Object.fromEntries(['dx','dy','dz'].filter(k=>Number.isFinite(Number(p.repeat[k]))).map(k=>[k,Number(p.repeat[k])]))};
   const dim=(...names)=>{for(const k of names){const v=n(p[k]);if(v)return v;}return null;};
   const dia=dim('diameter','size','width')??(n(p.radius)?n(p.radius)*2:null),axis=one(p.axis,['x','y','z']);
   if(shape==='box'){const w=dim('w','width','side','size'),h=dim('h','height','side','size'),d=dim('d','depth','thickness','side','size');if(w&&h&&d)return {shape,...base,w,h,d};}
   else if(shape==='cylinder'){const length=dim('length','height','thickness','depth');if(dia&&length)return {shape,...base,diameter:dia,length,...(axis?{axis}:{})};}
   else if(shape==='sphere'){if(dia)return {shape,...base,diameter:dia};}
   else if(shape==='cone'){const length=dim('length','height','depth'),top=Number(p.topDiameter??p.top??0);if(dia&&length)return {shape,...base,diameter:dia,length,...(Number.isFinite(top)&&top>0?{topDiameter:top}:{}),...(axis?{axis}:{})};}
   else if(['triangle','arch','lshape'].includes(shape)){
    const w=dim('w','width','base','size'),h=dim('h','height','size'),d=dim('d','depth','thickness');
    if(w&&h&&d)return {shape,...base,w,h,d,...(shape==='triangle'&&one(p.peak,['left','right','center'])?{peak:key(p.peak)}:{}),...(shape==='lshape'&&dim('leg')?{leg:dim('leg')}:{})};
   }
   const pts=(Array.isArray(p.points)?p.points:[]).map(q=>Array.isArray(q)&&q.length===2&&q.every(v=>Number.isFinite(Number(v)))?[Number(q[0]),Number(q[1])]:null);
   if((shape==='prism'||(!['box','cylinder','sphere','cone'].includes(shape)&&pts.length>=3))&&one(p.plane,['xy','zy','xz'])&&pts.length>=3&&pts.every(Boolean)&&n(p.thickness))return {shape:'prism',...base,plane:key(p.plane),points:pts.slice(0,12),thickness:n(p.thickness),...(off(p.at)!==undefined?{at:off(p.at)}:{})};
   return null;
  }).filter(Boolean);
  if(!pieces.length)return unknown('I could not read its pieces.');
  if((Array.isArray(raw.pieces)?raw.pieces.length:0)>pieces.length)notes.push(`${label}: some of its pieces could not be read and were left out. Check the drawing.`);
  out={template,unit:u,pieces};
 }
 const checked=constructSchema.safeParse(out);
 return checked.success?{construct:checked.data,notes}:unknown('I could not read its recipe.');
}
/** The whole-wall fields of one part, repaired leniently: unknown kinds become other, bad relations are dropped. */
function coerceComposition(p,issues=[],unit='in'){
 const out={},key=v=>String(v??'').trim().toLowerCase().replace(/[\s-]+/g,'_');
 if(p.kind!=null){const k=key(p.kind);out.kind=partKinds.includes(k)?k:KIND_ALIASES[k]??(/shel/.test(k)?'shelf':/cabinet|base|drawer/.test(k)?'cabinet':'other');}
 // A clear name beats a vague kind: "Wood slat accent wall" read as a plain panel is still drawn as slats.
 if(out.kind)out.kind=kindOf({kind:out.kind,label:p.label??p.name});
 if(p.construct!=null){
  const made=coerceConstruct(p.construct,{label:text(p.label??p.name,100,'This object'),unit});
  if(made.construct){out.construct=made.construct;out.kind=made.construct.template==='unknown'?'other':{stair:'stair',railing:'railing'}[made.construct.template]??'custom';}
  issues.push(...made.notes);
 }
 if(typeof p.inQuote==='boolean')out.inQuote=p.inQuote;
 if(typeof p.group==='string'&&p.group.trim())out.group=text(p.group,60,'Group');
 for(const k of ['x','y','z','spacing'])if(p[k]!=null&&offsetOf(p[k])!=null)out[k]=offsetOf(p[k]);
 if(p.nudge&&typeof p.nudge==='object'){const signed=v=>{const n=typeof v==='number'?v:NaN;return Number.isFinite(n)&&n>=-100000&&n<=100000?Math.round(n*100)/100:undefined;};const x=signed(p.nudge.x),y=signed(p.nudge.y);if(x!=null||y!=null)out.nudge={...(x!=null?{x}:{}),...(y!=null?{y}:{})};}
 if(Array.isArray(p.shifts)){const signed=v=>{const n=typeof v==='number'?v:NaN;return Number.isFinite(n)&&Math.abs(n)<=100000?Math.round(n*100)/100:undefined;};const shifts=p.shifts.slice(0,48).map(s=>{if(!s||typeof s!=='object'||typeof s.name!=='string')return null;const name=s.name.replace(/\s+/g,' ').trim().slice(0,40);const x=signed(s.x),y=signed(s.y),z=signed(s.z);if(x==null&&y==null&&z==null)return null;return {name,...(x!=null?{x}:{}),...(y!=null?{y}:{}),...(z!=null?{z}:{})};}).filter(Boolean);if(shifts.length)out.shifts=shifts;}
 if(p.interior!=null){const inside=interiorSchema.safeParse(p.interior);if(inside.success)out.interior=inside.data;}
 if(Number.isInteger(p.shelves)&&p.shelves>=0&&p.shelves<=12)out.shelves=p.shelves;
 if(p.handles===false)out.handles=false;
 if(p.sides&&typeof p.sides==='object'){const sides={};if(p.sides.left===false)sides.left=false;if(p.sides.right===false)sides.right=false;if(Object.keys(sides).length)out.sides=sides;}
 if(Array.isArray(p.hidden)){const hidden=[...new Set(p.hidden.filter(s=>typeof s==='string'&&s.trim()&&s.trim().length<=40).map(s=>s.trim()))].slice(0,24);if(hidden.length)out.hidden=hidden;}
 const rels=(Array.isArray(p.place)?p.place:p.place&&typeof p.place==='object'?[p.place]:[]).map(r=>{
  if(!r||typeof r!=='object')return null;const rel=key(r.rel??r.relation),name=placeRelations.includes(rel)?rel:REL_ALIASES[rel];
  if(!name)return null;const item={rel:name};
  if(r.ref!=null&&String(r.ref).trim())item.ref=text(r.ref,100,'');
  if(r.gap!=null&&offsetOf(r.gap)!=null)item.gap=offsetOf(r.gap);
  return item;
 }).filter(Boolean).slice(0,4);
 if(rels.length)out.place=rels;
 return out;
}
const MM={mm:1,cm:10,in:25.4,ft:304.8};
/**
 * Sections that sit side by side under one straight slope (for example under stairs): when the slope's two
 * end heights and every section width are known, each section's own end heights follow by straight-line
 * interpolation. Only missing heights are filled; anything read or typed is kept.
 */
/** Apply measurements typed into the review panel. Section names and order stay as read from the sketch. */
export function applyLayoutEdits(layout,edits){
 edits=layoutEditsSchema.parse(edits);
 if(edits.parts.length!==layout.parts.length)throw new UserError('The layout changed while you were editing it. Review it again.',409);
 // The panel shows and returns every size in one unit, so the person has now chosen the units.
 const unit=edits.unit??layout.overall.unit;
 return {
  ...layout,
  overall:{...edits.overall,unit},
  parts:layout.parts.map((part,i)=>{
   const {fronts=part.fronts,stack,slope=part.slope,lowHeight=part.lowHeight,...sizes}=edits.parts[i];
   const next={label:part.label,...sizes,unit};
   if(fronts!==undefined)next.fronts=fronts;
   // Edited fronts arrive in the panel's unit; untouched ones are converted from the section's unit.
   // null means the person replaced the mixed fronts with a single type.
   if(stack)next.stack=stack;
   else if(stack===undefined&&part.stack)next.stack=part.stack.map(f=>({kind:f.kind,height:f.height==null?null:Math.round(f.height*MM[part.unit]/MM[unit]*100)/100}));
   if(slope&&slope!=='none'){next.slope=slope;next.lowHeight=lowHeight??null;if(slope!=='continue'&&sizes.slopeRun==null&&slope===part.slope&&part.slopeRun!=null)next.slopeRun=part.slopeRun;}
   // Choosing Flat for a sloped section is kept, so the slope is not carried into it again.
   else if(slope==='none')next.slope='none';
   // What the part is and where it sits survive a size edit; untouched offsets are converted to the panel's unit.
   const scale=v=>v==null?v:Math.round(v*MM[part.unit]/MM[unit]*100)/100;
   for(const key of ['kind','inQuote','group','shelves','construct','interior','handles','sides','hidden'])if(next[key]===undefined&&part[key]!==undefined)next[key]=part[key];
   if(next.shelves===null)delete next.shelves;
   for(const key of ['x','y','z','spacing'])if(next[key]===undefined&&part[key]!==undefined)next[key]=scale(part[key]);
   if(part.nudge)next.nudge={...(part.nudge.x!=null?{x:scale(part.nudge.x)}:{}),...(part.nudge.y!=null?{y:scale(part.nudge.y)}:{})};
   if(part.shifts)next.shifts=part.shifts.map(s=>({name:s.name,...(s.x!=null?{x:scale(s.x)}:{}),...(s.y!=null?{y:scale(s.y)}:{}),...(s.z!=null?{z:scale(s.z)}:{})}));
   if(next.place===undefined&&part.place)next.place=part.place.map(r=>r.gap==null?r:{...r,gap:scale(r.gap)});
   return next;
  }),
  issues:layout.issues.filter(t=>!/^The sketch does not show units/.test(t)),
 };
}
const ROW_ISSUE='These sections are piled higher than the overall height but fit side by side. Should they sit side by side?';
// Checks worked out from positions are recalculated on every review, never carried over stale.
const PLACEMENT_ISSUE=/ overlap in the drawing\.|looks like it floats\.|goes past the overall width\.|goes above the overall height\.|, which isn’t in the drawing\. Where does it go\?$|: how high off the floor should it sit\?$|: where does it sit, left to right\?$|^These sections are piled higher than/;
/** The one placement question worth asking in chat, or null. */
/** The one question about a staircase's shape, asked until the person confirms it (the AI is least reliable here). */
export function stairShapeQuestion(layout){
 for(const part of layout?.parts??[]){
  const c=constructOf(part);
  if(c?.template!=='stair'||c.shapeConfirmed)continue;
  const label=part.label||'The staircase',turning=c.shape&&c.shape!=='straight',dir=c.shape==='l_right'?'right':'left';
  return turning
   ?`${label}: I drew it turning ${dir} at a landing${c.lowerRisers?` after ${c.lowerRisers} steps`:' (I guessed half the steps come before the landing)'}. Is that right, or is it straight, or does it turn the other way? How many steps come before the landing?`
   :`${label}: I drew it straight, with no landing. Is that right, or does it turn left or right at a landing? If it turns, how many steps come before the landing?`;
 }
 return null;
}
export function layoutQuestion(layout){
 const shape=stairShapeQuestion(layout);
 const asks=(layout?.issues??[]).filter(t=>/\?$/.test(t)&&(PLACEMENT_ISSUE.test(t)||/^The photo shows /.test(t)||/^The photo and the diagram disagree:/.test(t)||isConstructIssue(t)));
 // Missing objects matter most, then an object nobody could identify, then where things go, then numbers that disagree.
 return asks.find(t=>/^The photo shows /.test(t))??shape??asks.find(t=>/^The photo and the diagram disagree:/.test(t))??asks.find(t=>/What is it, and do we build it\?$/.test(t))??asks.find(t=>PLACEMENT_ISSUE.test(t))??asks[0]??null;
}
export function layoutReview(input){
 const layout=fillSlopeHeights(measuredLayoutSchema.extend({issues:z.array(z.string().min(1).max(240)).max(28)}).parse(input));
 const issues=layout.issues.filter(issue=>!PLACEMENT_ISSUE.test(issue)&&!isConstructIssue(issue)&&!answeredObjectIssue(layout,issue)&&!/: confirm (?:width|height|depth|quantity)/.test(issue) && !/^The section (?:width|height)s exceed/.test(issue) && !/: confirm the height at the low end of the slope\.$/.test(issue) && !/: the low end should be shorter than the height\.$/.test(issue) && !/: confirm the number of fronts\.$/.test(issue));
 for(const part of layout.parts){
  // Something only shown (a TV, a client-supplied insert) needs just enough size to draw it.
  const recipe=constructOf(part),missing=recipe&&recipe.template!=='unknown'?[]:(!inQuoteOf(part)?['width','height']:['width','height','depth','quantity']).filter(key=>part[key]===null);
  if(missing.length)issues.push(`${part.label}: confirm ${missing.join(', ')}.`);
  if(part.fronts&&part.fronts.count==null)issues.push(`${part.label}: confirm the number of fronts.`);
  if(part.slope&&part.slope!=='none'&&part.lowHeight==null)issues.push(`${part.label}: confirm the height at the low end of the slope.`);
  if(part.slope&&part.lowHeight!=null&&part.height!=null&&part.lowHeight>=part.height)issues.push(`${part.label}: the low end should be shorter than the height.`);
 }
 const mm={mm:1,cm:10,in:25.4,ft:304.8};
 const axis=layout.arrangement==='side_by_side'?'width':layout.arrangement==='stacked'?'height':null;
 if(axis && layout.overall[axis]!=null && layout.parts.every(p=>p[axis]!=null && p.quantity!=null)){
  const total=layout.parts.reduce((n,p)=>n+p[axis]*p.quantity*mm[p.unit],0);
  const overall=layout.overall[axis]*mm[layout.overall.unit];
  if(total>overall+1)issues.push(`The section ${axis}s exceed the overall ${axis}. Check quantities, measurements, overlaps and clearances.`);
 }
 const toCm=(v,u)=>v==null?null:v*({mm:.1,cm:1,m:100,in:2.54,ft:30.48}[u]??1);
 for(const part of layout.parts){
  const tallCm=toCm(part.height,part.unit);
  if(tallCm>320)issues.push(`${part.label} comes to ${Math.round(tallCm/30.48*10)/10} ft tall, taller than one storey. Check the sketch labels before quoting.`);
 }
 if(looksLikeRow(layout))issues.push(ROW_ISSUE);
 issues.push(...compositionChecks(layout),...constructIssues(layout));
 layout.issues=[...new Set(issues)].slice(0,28);
 const id=createHash('sha256').update(JSON.stringify(layout)).digest('hex').slice(0,24);
 return {id,layout,confirmed:false};
}

const toInches=(v,u)=>v==null?null:v*({in:1,ft:12,cm:1/2.54,mm:1/25.4,m:39.3701}[u]??1);
const feetInches=n=>{let f=Math.floor(n/12),i=Math.round(n-f*12);if(i===12){f++;i=0;}return i?`${f} ft ${i} in`:`${f} ft`;};
/** Widths and heights labeled in inches that make a cabinet taller than one storey are centimetre
 * numbers with the wrong unit. Read those as centimetres and keep a depth that is already a real cabinet depth. */
export function sensibleSizes(layout){
 if(!layout?.parts?.length)return {layout,note:null};
 const cabinets=layout.parts.filter(p=>!p.construct);
 const tooTall=cabinets.some(p=>(p.unit??layout.overall?.unit)==='in'&&toInches(p.height,'in')>120)||((layout.overall?.unit)==='in'&&toInches(layout.overall?.height,'in')>120);
 if(!tooTall)return {layout,note:null};
 const next=structuredClone(layout);
 const asCm=n=>Math.round(n/2.54*10)/10;
 const convert=(obj,keys)=>{
  if(!obj||obj.unit!=='in')return;
  for(const key of keys)if(obj[key]!=null)obj[key]=asCm(obj[key]);
 };
 for(const p of next.parts)if(!p.construct)convert(p,['width','height','lowHeight','slopeRun']);
 convert(next.overall,['width','height']);
 const heights=next.parts.filter(p=>!p.construct&&p.height!=null);
 if(!heights.length||heights.some(p=>p.height<12||p.height>108||(p.lowHeight!=null&&p.lowHeight>=p.height)))return {layout,note:null};
 const tallest=heights.reduce((a,p)=>p.height>a.height?p:a);
 const wide=next.overall?.width;
 const depth=next.overall?.depth??tallest.depth;
 const note=`Some sizes were too big to be a cabinet, so I read the width and height numbers as centimetres. The tallest section is now ${feetInches(tallest.height)}${wide?`, and the whole unit is ${feetInches(wide)} wide`:''}.${depth?` Depth is still ${depth} in.`:''}`;
 return {layout:next,note};
}

/** A deterministic bill of scope read straight from the reviewed diagram, so intake hours and the quote
 * count the same pull-outs, fronts, slides and panels the drawing shows. Every pull-out or drawer in a
 * stack is a full-depth pull-out with its own pair of slides. */
export function scopeInventory(layout,{scale=1}={}){
 const parts=layout?.parts??[];if(!parts.length)return null;
 const cm=(v,u)=>v==null?null:v*({mm:.1,cm:1,m:100,in:2.54,ft:30.48}[u]??1);
 const r1=n=>Math.round(n*10)/10;
 const sections=[],pulls=[];let thick=0,thin=0,boxes=0,sloped=0,doors=0,overStorey=null;
 // Whole-wall pieces that are not cabinet boxes get their own per-item hours in the same formula; things only
 // shown (a TV, a client-supplied insert) add no materials, just a short fit-up for the opening or bracket.
 const extras={panelSqft:0,shelves:0,topFt:0,fitups:0},built=[],shown=[],recipes=[],suppliedBy=[],recipeNotes=[];
 const ft2=(w,h,u)=>w==null||h==null?0:w*h*({mm:.1,cm:1,in:2.54,ft:30.48}[u]**2)/929.03;
 const feet=(w,u)=>w==null?0:w*({mm:.1,cm:1,in:2.54,ft:30.48}[u])/30.48;
 const r0=n=>Math.round(n);
 for(const p of parts){
  const kind=kindOf(p)??'cabinet',n=p.quantity??1,size=`${p.width??'?'} × ${p.height??'?'} ${p.unit}`;
  // Anything with a recipe is counted from its own pieces. An object nobody could identify is shown, never priced as a cabinet.
  const recipe=constructOf(p);
  if(recipe){
   if(recipe.template==='unknown'||!inQuoteOf(p)){shown.push(`${p.label}${recipe.template==='unknown'?' (not identified)':''}${n>1?` × ${n}`:''}`);continue;}
   const sc=constructScope(recipe,{width:p.width,height:p.height,depth:p.depth,unit:p.unit});
   recipes.push({label:p.label,n,sc});built.push(...sc.built.map(b=>`${p.label}: ${b}`));suppliedBy.push(...sc.supplied.map(b=>`${p.label}: ${b}`));recipeNotes.push(...sc.notes.map(t=>`${p.label}: ${t}`));
   continue;
  }
  if(!inQuoteOf(p)){if(['tv','fireplace','appliance'].includes(kind))extras.fitups+=n;shown.push(`${p.label}${n>1?` × ${n}`:''}`);continue;}
  if(['wall_panel','slat_wall'].includes(kind)){const a=ft2(p.width,p.height,p.unit)*n;extras.panelSqft+=a;built.push(`${p.label}: ${size}${a?`, about ${r0(a)} sq ft`:''}`);continue;}
  if(kind==='shelf'){extras.shelves+=n;built.push(`${n} × ${p.label}: ${size}${p.depth!=null?`, ${p.depth} ${p.unit} deep`:''}`);continue;}
  if(kind==='countertop'){const f=feet(p.width,p.unit)*n;extras.topFt+=f;built.push(`${p.label}: ${size}${f?`, about ${Math.round(f*10)/10} ft long`:''}`);continue;}
  if(kind==='door'){doors+=n;built.push(`${n} × ${p.label}: ${size}`);continue;}
  const u=p.unit,w=cm(p.width,u),h=cm(p.height,u),d=cm(p.depth,u)??cm(layout.overall?.depth,layout.overall?.unit),low=p.slope&&p.slope!=='none'?cm(p.lowHeight,u):null;
  const avg=h!=null&&low!=null?(h+low)/2:h;
  const stack=p.stack?.length?p.stack:p.fronts?.count?Array.from({length:p.fronts.count},()=>({kind:{'pull-outs':'pull-out',drawers:'drawer',doors:'door'}[p.fronts.kind]??p.fronts.kind,height:null})):[];
  const known=stack.reduce((a,f)=>a+(cm(f.height,u)??0),0),unknown=stack.filter(f=>f.height==null).length;
  const fronts=stack.map((f,k)=>{const fh=f.height!=null?cm(f.height,u):avg!=null?Math.max(10,(avg-known)/Math.max(1,unknown)):null;return {kind:f.kind,height:fh,sloped:k===0&&low!=null};});
  for(let q=0;q<n;q++){
   boxes++;if(low!=null)sloped++;
   const boxH=avg??h;
   if(boxH>320&&!overStorey)overStorey=`${p.label} comes to ${Math.round(boxH/30.48*10)/10} ft tall, taller than one storey`;
   // Cabinet box: two sides, a top, a bottom and one back. Not a second box per pull-out.
   if(w&&boxH&&d)thick+=2*d*boxH+2*w*d+w*boxH;
   for(const f of fronts)if(f.kind==='door')doors++;
   for(const f of fronts)if(['pull-out','drawer'].includes(f.kind)){
    const tall=(f.height??0)>=150;
    pulls.push({section:p.label,width:w,height:f.height,sloped:f.sloped,tall});
    if(!(w&&d&&f.height))continue;
    if(tall){
     // A tall front rolls out on full-height sides with shelves. One front, no second full back.
     const shelfD=Math.min(d*0.85,80);
     thick+=w*f.height+2*d*f.height+4*w*shelfD;
    }else{
     // The front is the tall panel. The box behind it is a normal drawer, about 8 in tall.
     const side=Math.min(f.height,20);
     thick+=w*f.height;
     thin+=2*d*side+2*w*side+w*d;
    }
   }
  }
  const rear=p.interior;
  if(rear){const rd=cm(rear.rearDepth,rear.unit);thick+=(w??0)*rd*rear.rearShelves*n; if(rear.design==='reference_organizer')thick+=((cm(rear.upperShelf?.width,rear.unit)??0)*(cm(rear.upperShelf?.depth,rear.unit)??0)+(cm(rear.tableSlot?.height,rear.unit)??0)*(cm(rear.tableSlot?.depth,rear.unit)??0))*n;built.push(`${p.label}: ${rear.rearShelves} ${rear.design==='reference_organizer'?'rear shelves on the moving organizer':'fixed rear shelves'}, ${rear.rearDepth} ${rear.unit} deep, ${rear.design==='reference_organizer'?'with a protective right-hand table-leaf slot and a shelf above the appliance bay':'separate from the front pull-out'}; clear front storage for ${rear.contents.join(', ')} (stored items, not supplied).`);}
  const inside=p.shelves!=null?`; ${p.shelves} adjustable ${p.shelves===1?'shelf':'shelves'} inside (confirmed)`:'';
  sections.push(`${p.label}: ${r1(w??0)} cm wide, ${low!=null?`${r1(low)}–${r1(h)} cm tall along the slope`:`${r1(h??0)} cm tall`}, ${r1(d??0)} cm deep; ${fronts.length?fronts.map(f=>(f.sloped?'sloped-top ':'')+((f.height??0)>=150?'tall ':'')+(['pull-out','drawer'].includes(f.kind)?(rear?.design==='reference_organizer'?'full-depth sliding organizer':rear?'front pull-out (separate rear storage)':'full-depth pull-out'):f.kind)+(f.height?` (~${Math.round(f.height)} cm front)`:'')).join(' over '):'no fronts listed'}${inside}${n>1?` × ${n}`:''}`);
 }
 const boxPart=parts.find(p=>(p.kind??'cabinet')==='cabinet'&&inQuoteOf(p))??parts[0];
 const depth=cm(boxPart.depth,boxPart.unit)??cm(layout.overall?.depth,layout.overall?.unit);
 const slideIn=depth?Math.max(10,Math.floor((depth/2.54-1)/2)*2):null;
 const perSheet=122*244,cabinetSheets=thick>0?Math.ceil(thick/perSheet):0,pullSheets=thin>0?Math.ceil(thin/perSheet):0;
 const sheets=overStorey?null:(cabinetSheets+pullSheets)||null;
 // Two-person shop benchmark (total worker-hours, both people added together) from the counted parts.
 // ONE formula for every drawing, so the same design always gives the same hours. Per unit, in worker-hours:
 //   cabinet box: cut 1–1.25 + build 3–3.75 (+1–1.5 more when the top is sloped) + paint 1–1.5 + install 1.5–2
 //   pull-out: build 2–2.5, slides 0.75–1, paint front and box 1.25–1.75 (tall door-style pull-out: build 4–5, slides 1.75–2.5)
 //   fixed: site check and templating 2–2.5, delivery and scribing 2–3, final adjust 1.5–2
 // A typical three-section under-stair unit with six pull-outs comes to about 57–76 worker-hours (3.5–5 days for two).
 const tall=pulls.filter(p=>p.tall).length,normal=pulls.length-tall,fronts=pulls.length,slopedFronts=pulls.filter(p=>p.sloped).length;
 // A drawing of only recipe objects (a staircase, a railing) has no cabinet work to count.
 const cabinetWork=Boolean(boxes||pulls.length||doors||extras.panelSqft||extras.shelves||extras.topFt||extras.fitups);
 const cabinetTasks=[
  ['Site check, templating the slope',2,2.5],
  ['Cut list, cutting and edging plywood',1.5+1*boxes,2+1.25*boxes],
  ['Build cabinet boxes',3*boxes+1*sloped,3.75*boxes+1.5*sloped],
  ...((parts.some(p=>p.interior?.rearShelves))?[['Fit fixed rear cabinet shelves',parts.reduce((n,p)=>n+(p.interior?.rearShelves??0)*(p.quantity??1),0)*0.25,parts.reduce((n,p)=>n+(p.interior?.rearShelves??0)*(p.quantity??1),0)*0.5]]:[]),
  ['Build pull-out units and fronts',2*normal+4*tall+0.5*slopedFronts,2.5*normal+5*tall+1*slopedFronts],
  ['Fit heavy-duty slides and adjust',0.75*fronts+1*tall,1*fronts+1.5*tall],
  ['Fill, sand, prime and paint',1.25*fronts+1*boxes,1.75*fronts+1.5*boxes],
  ['Deliver, install, scribe and level',2+1.5*boxes,3+2*boxes],
  ['Final adjust, touch-up and clean',1.5,2],
  // Per item, in worker-hours: door 0.5–0.75; wall panelling 0.12–0.18 per sq ft plus 2–3 to lay out;
  // floating shelf 1.5–2.5; countertop 0.5–0.75 per foot; fit-up for a supplied TV, insert or appliance 1–1.5.
  ...(doors?[['Hang and adjust doors',0.5*doors,0.75*doors]]:[]),
  ...(extras.panelSqft?[['Lay out, cut and fix wall panelling',2+0.12*extras.panelSqft,3+0.18*extras.panelSqft]]:[]),
  ...(extras.shelves?[['Floating shelves: hidden brackets, level and fix',1.5*extras.shelves,2.5*extras.shelves]]:[]),
  ...(extras.topFt?[['Countertop: fit, scribe and fix',0.5*extras.topFt,0.75*extras.topFt]]:[]),
  ...(extras.fitups?[['Openings, blocking and brackets for supplied items',1*extras.fitups,1.5*extras.fitups]]:[]),
 ].map(([task,low,high])=>({task,low:r1(low),high:r1(high)})).filter(t=>t.high>0);
 const recipeTasks=recipes.flatMap(({n,sc})=>sc.tasks.map(t=>({task:t.task,low:t.low*n,high:t.high*n})));
 const merged=new Map();
 // Nothing built at all (only things shown, or not identified) means no hours to count, rather than cabinet hours.
 const nothingBuilt=!cabinetWork&&!recipes.length&&shown.length>0&&!built.length;
 for(const t of [...(cabinetWork||!recipes.length?(nothingBuilt?[]:cabinetTasks):[]),...recipeTasks]){const old=merged.get(t.task);merged.set(t.task,old?{task:t.task,low:old.low+t.low,high:old.high+t.high}:{...t});}
 const tasks=[...merged.values()].map(t=>({task:t.task,low:r1(t.low),high:r1(t.high)})).filter(t=>t.high>0);
 // The unscaled total is the yardstick the owner's own corrections are measured against. A learned factor (from
 // the owner's earlier changes) scales every task of this SAME formula; it is never a second source of hours.
 const base={low:Math.round(tasks.reduce((a,t)=>a+t.low,0)),high:Math.round(tasks.reduce((a,t)=>a+t.high,0))};
 if(scale!==1)for(const t of tasks){t.low=r1(t.low*scale);t.high=r1(t.high*scale);}
 const hours=scale===1?base:{low:Math.round(tasks.reduce((a,t)=>a+t.low,0)),high:Math.round(tasks.reduce((a,t)=>a+t.high,0))};
 const days=Math.round((hours.low+hours.high)/2/16*2)/2;
 const family=!cabinetWork&&recipes.length?(recipes.some(r=>r.sc.family==='stairs')?'stairs':'custom build'):pulls.length?'pull-out storage':built.length||shown.length?'wall unit':'cabinets';
 const headline=!cabinetWork&&recipes.length?`Custom work: ${recipes.map(r=>`${r.n>1?r.n+' × ':''}${r.label}`).join(', ')}.`:`${pulls.length} full-depth pull-outs in ${boxes} cabinet sections (${sloped} with sloped tops)${tall?`, including ${tall} tall pull-out${tall>1?'s':''} with a door-style front`:''}${doors?`, ${doors} door${doors>1?'s':''}`:''}.`;
 return {family,headline,base,scale,recipes:recipes.length,suppliedBy,sections,pullOuts:pulls.length,tallPullOuts:tall,boxes,slopedBoxes:sloped,slidePairs:pulls.length,slideLengthIn:slideIn,plywoodSheets:sheets,doors,built,shown,tasks,hours,days,
  text:[headline,...sections,
   built.length?`Also built: ${built.join('; ')}.`:'',
   suppliedBy.length?`Supplied by others, we only fit and install them (not priced as materials): ${suppliedBy.join('; ')}.`:'',
   recipeNotes.length?`Assumed because the diagram gave no number: ${recipeNotes.join(' ')}`:'',
   shown.length?`Shown in the drawing but NOT supplied or priced (only fit-up labour): ${shown.join(', ')}.`:'',
   slideIn&&pulls.length?`Slides: ${pulls.length} pairs of ${slideIn}" heavy-duty full-extension slides${tall?' (the tall pull-out needs a heavy-load rating, about 200 lb or more)':''}.`:'',
   overStorey?`Sheet goods: not counted. ${overStorey}. Check the sketch labels before buying plywood, and do not invent a sheet quantity.`:(sheets?`Sheet goods: ${cabinetSheets} sheet${cabinetSheets===1?'':'s'} of 4×8 at cabinet thickness for the boxes and fronts${pullSheets?`, plus ${pullSheets} sheet${pullSheets===1?'':'s'} for the pull-out boxes`:''}. A pull-out box is only as tall as a drawer box, not its front. Offcuts are the waste percent, so do not add more sheets.`:''),
   `Benchmark labour for a two-person shop: ${hours.low}–${hours.high} total worker-hours, about ${days} working days for two people (${tasks.map(t=>`${t.task} ${t.low}–${t.high}`).join('; ')}).${scale!==1?` This includes the owner's own adjustment of ${scale>1?'+':'−'}${Math.abs(Math.round((scale-1)*100))}% learned from their earlier changes (formula alone: ${base.low}–${base.high}).`:''}`].filter(Boolean).join('\n')};
}

/**
 * A common-sense check on the finished price of shop-built storage: roughly $900–$1,800 per pull-out front, all in
 * (boxes, slides, paint, install, margin). Returns a short note when the price is far outside that, else null.
 */
export const PRICE_PER_FRONT={low:900,high:1800};
export function priceCheck(inventory,low,high){
 const fronts=inventory?.pullOuts??0;
 if(fronts<2||!Number.isFinite(low)||!Number.isFinite(high))return null;
 const mid=(low+high)/2,each=Math.round(mid/fronts/50)*50;
 if(each>PRICE_PER_FRONT.high*1.15)return `Price check: about $${each.toLocaleString('en-CA')} per pull-out is high for shop-built painted storage (usually $${PRICE_PER_FRONT.low.toLocaleString('en-CA')}–$${PRICE_PER_FRONT.high.toLocaleString('en-CA')}). Check the hours and materials before sending.`;
 if(each<PRICE_PER_FRONT.low*.85)return `Price check: about $${each.toLocaleString('en-CA')} per pull-out is low for shop-built painted storage (usually $${PRICE_PER_FRONT.low.toLocaleString('en-CA')}–$${PRICE_PER_FRONT.high.toLocaleString('en-CA')}). Check that nothing is missing.`;
 return null;
}
