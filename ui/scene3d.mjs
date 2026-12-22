// Real 3D view of a measured layout for the workshop. It draws ONLY what the layout says: positions and sizes come
// from the same layoutGeometry the flat drawings use, so 3D can never disagree with the front view or the price.
// Inside details that the layout does not confirm (shelf counts) are drawn as "typical" and say so.
import * as THREE from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js';
import {MATERIAL_COLORS,solidName} from '../public/shapes.js';

const S=0.001; // mm → metres
const PAINT='#eee8dc',PLY='#e2cca1',PLY_EDGE='#c9ab78',STEEL='#9aa3ab',INK='#143957',UNKNOWN='#c27b26';
const T=18,FRONT=19,GAP=3; // panel, front thickness and the reveal between fronts (mm)
const ease=t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
const WORD={door:'Door',drawer:'Drawer','pull-out':'Pull-out',open:'Open shelves',panel:'Fixed panel'};
const KIND_NAME={wall_panel:'Wall panel',slat_wall:'Slat wall',shelf:'Floating shelf',countertop:'Countertop',tv:'TV',fireplace:'Fireplace insert',appliance:'Appliance',window:'Window',door:'Door',stair:'Staircase',railing:'Railing',custom:'Custom object',other:'Piece'};

/** Height (mm) of an item's top at dx mm from its left edge, following any slope. */
function topAt(it,dx){const t=it.top;if(dx<=t[0][0])return t[0][1];for(let i=1;i<t.length;i++)if(dx<=t[i][0])return t[i-1][1]+(t[i][1]-t[i-1][1])*(dx-t[i-1][0])/((t[i][0]-t[i-1][0])||1);return t.at(-1)[1];}

/** The fronts on one cabinet: kind and its rectangle (mm, from the item's bottom-left); y1 null runs to the (sloped) top. */
export function frontsOf(it,stackRegions){
 const p=it.p,w=it.bw,low=Math.min(it.hl,it.hr);
 if(p.stack?.length)return stackRegions(it).map(r=>({kind:r.kind,x0:0,x1:w,y0:r.y0,y1:r.y1,index:r.index}));
 const f=p.fronts;if(!f||f.count==null||f.kind==='open')return [];
 const n=Math.max(1,Math.min(f.count,12)),kind={doors:'door',drawers:'drawer','pull-outs':'pull-out',panel:'panel'}[f.kind]??'panel';
 // Doors and pull-outs sit side by side; drawers and panels are stacked rows (top row runs to the top).
 if(['drawer','panel'].includes(kind))return Array.from({length:n},(_,k)=>({kind,x0:0,x1:w,y0:low*(n-1-k)/n,y1:k===0?null:low*(n-k)/n,index:k}));
 return Array.from({length:n},(_,k)=>({kind,x0:w*k/n,x1:w*(k+1)/n,y0:0,y1:null,index:k,hinge:n===1||k%2===1?'right':'left'}));
}

export function mountScene(container,{layout,geometryOf,stackRegions,onSelect=()=>{},onMove=()=>{},selected=0,reducedMotion=false}){
 let renderer;
 try{renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});}catch{return null;}
 if(!renderer.getContext())return null;
 renderer.setPixelRatio(Math.min(2,window.devicePixelRatio||1));
 renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.VSMShadowMap;
 renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=0.92;renderer.outputColorSpace=THREE.SRGBColorSpace;
 const canvas=renderer.domElement;canvas.className='ws-3d-canvas';canvas.setAttribute('role','img');canvas.tabIndex=0;
 container.append(canvas);
 const tip=document.createElement('div');tip.className='ws-3d-tip';tip.hidden=true;container.append(tip);
 const pills=['width','height','depth'].map(k=>{const el=document.createElement('span');el.className='ws-3d-dim';el.dataset.dim=k;container.append(el);return el;});

 const scene=new THREE.Scene();
 const pmrem=new THREE.PMREMGenerator(renderer);const env=pmrem.fromScene(new RoomEnvironment(),0.04).texture;scene.environment=env;scene.environmentIntensity=0.55;
 scene.add(new THREE.HemisphereLight('#ffffff','#cfc8bb',0.35));
 const sun=new THREE.DirectionalLight('#fff3e2',2.4);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.bias=-0.0005;sun.shadow.normalBias=0.02;sun.shadow.radius=6;sun.shadow.blurSamples=16;
 const fill=new THREE.DirectionalLight('#dfe8f2',0.5);scene.add(fill);scene.add(sun,sun.target);
 const camera=new THREE.PerspectiveCamera(35,1,0.01,100);
 const controls=new OrbitControls(camera,canvas);
 controls.enableDamping=!reducedMotion;controls.dampingFactor=0.09;controls.screenSpacePanning=true;
 controls.maxPolarAngle=Math.PI*0.495;controls.minDistance=0.3;controls.maxDistance=25;
 controls.mouseButtons={LEFT:THREE.MOUSE.ROTATE,MIDDLE:THREE.MOUSE.DOLLY,RIGHT:THREE.MOUSE.PAN};
 controls.touches={ONE:THREE.TOUCH.ROTATE,TWO:THREE.TOUCH.DOLLY_PAN};

 let model=null,parts=[],openables=[],hoverTarget=null,xray=false,selectedPart=selected,frame=0,tween=null,extent=null,current=layout,picking=false,hoverPart=null;
 const picked=new Set();
 const mats=new Set(),shellMaterials=new WeakMap();
 // A shell and its interior cannot share opacity: cutaway fades only the shell's material variant.
 function shellMaterial(material,shell){
  if(!shell)return material;
  let copy=shellMaterials.get(material);
  if(!copy){copy=material.clone();copy.userData.base={...material.userData.base,emissive:material.emissive.clone()};shellMaterials.set(material,copy);mats.add(copy);}
  return copy;
 }
 const mat=(color,opts={})=>{const m=new THREE.MeshStandardMaterial({color,roughness:.6,metalness:0,...opts});m.userData.base={opacity:m.opacity,transparent:m.transparent,emissive:m.emissive.clone()};mats.add(m);return m;};
 const edgeMat=new THREE.LineBasicMaterial({color:'#5d656c',transparent:true,opacity:.38});
 const guessMat=new THREE.LineDashedMaterial({color:UNKNOWN,dashSize:.03,gapSize:.02});

 // A box from min corner (mm) and size (mm), with crisp edges so it reads like a drawing as well as a model.
 function box(parent,[x,y,z],[w,h,d],material,{edges=true,guess=false,shell=true,cast=true}={}){
  if(w<=0.5||h<=0.5||d<=0.5)return null;
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(w*S,h*S,d*S),shellMaterial(material,shell));
  mesh.position.set((x+w/2)*S,(y+h/2)*S,(z+d/2)*S);mesh.castShadow=cast;mesh.receiveShadow=true;mesh.userData.shell=shell;
  if(edges){const line=new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry),guess?guessMat:edgeMat);if(guess)line.computeLineDistances();mesh.add(line);}
  parent.add(mesh);return mesh;
 }
 // A flat plate whose outline is given in the XY plane (mm), extruded toward +z by depth.
 function plate(parent,points,z,depth,material,{shell=true}={}){
  const shape=new THREE.Shape(points.map(([a,b])=>new THREE.Vector2(a*S,b*S)));
  const geo=new THREE.ExtrudeGeometry(shape,{depth:depth*S,bevelEnabled:false});
  const mesh=new THREE.Mesh(geo,shellMaterial(material,shell));mesh.position.z=z*S;mesh.castShadow=true;mesh.receiveShadow=true;mesh.userData.shell=shell;
  mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo,30),edgeMat));parent.add(mesh);return mesh;
 }
 const handleBar=(parent,x,y,vertical,len)=>{const m=box(parent,vertical?[x-6,y-len/2,FRONT]:[x-len/2,y-6,FRONT],vertical?[12,len,14]:[len,12,14],mat(STEEL,{metalness:.85,roughness:.32}),{edges:false});return m;};
 // Every mesh that can be pointed at carries the name Select pastes into the change.
 function tag(object,partLabel,name=''){
  if(!object)return object;
  const label=(name?`${partLabel} · ${name}`:partLabel).slice(0,100);
  object.userData.component={label,part:partLabel,name};
  return object;
 }
 function frontName(f,fronts){
  const same=fronts.filter(x=>x.kind===f.kind),word=f.kind==='pull-out'?'pull-out':f.kind;
  if(f.kind==='door'&&same.length===2)return f.hinge==='left'?'left door':'right door';
  if(same.length>1)return `${word} ${same.indexOf(f)+1}`;
  return word;
 }

 function shelvesTypical(innerH){return Math.min(4,Math.max(0,Math.round(innerH/340)-1));}

 /** Open-sided organizer copied from the supplied Olev reference. All compartments move with the front. */
 function referenceOrganizer(parent,{x,y,w,h,d,rear,ply,steel,mark=(mesh)=>mesh,hidden=new Set()}){
  // The reference is a concept: fit its proportions to the current box without silently resizing the project.
  const frame=new THREE.Group();frame.position.set(x*S,y*S,0);frame.scale.set(w/544,h/1980,d/865);parent.add(frame);
  parent=frame;x=0;y=0;w=544;h=1980;d=865;
  const unit=({cm:10,mm:1,in:25.4,ft:304.8})[rear.unit]??10;
  const u=v=>v*unit,t=18;
  const put=(name,at,size,material,opts)=>{if(hidden.has(name))return null;return mark(box(parent,at,size,material,opts),name);};
  // Reference clearances are design sizes; clamp only the illustration when the outside size is smaller.
  const dv=30,slot=Math.min(u(rear.tableSlot?.width??12.7),w*.28),divider=x+w-slot-dv;
  const mainW=Math.min(u(rear.applianceWidth??38.1),divider-x-t),rd=Math.min(u(rear.rearDepth),d*.48);
  const rackH=Math.min(h-70,u(193));
  put('bottom',[x,y,0],[w,t,d],ply,{shell:false});
  // Back panel and a left side wall close the big section; the shelves run from that wall to the divider.
  put('back',[x,y,0],[divider-x,rackH,t],ply,{shell:false});
  put('left side',[x,y,0],[t,rackH,d],ply,{shell:true});
  // Thick vertical separator between the big section and the narrow leaf section (kept solid in See-through).
  put('divider',[divider,y,0],[dv,rackH,d],ply,{shell:false});
  for(let k=1;k<=rear.rearShelves;k++){const shelf=put(`shelf ${k}`,[x+t,y+rackH*k/(rear.rearShelves+1),t],[divider-x-t,22,rd-t],ply,{shell:false});if(shelf)shelf.userData.storageRole='rear-shelf';}
  // Narrow leaf section to the right of the separator: outer wall, a small wooden holder at the bottom, and upright boards.
  const leafD=Math.min(u(rear.tableSlot?.depth??55.9)-20,d-40),leafZ=d-leafD-40;
  put('right side',[x+w-t,y,Math.max(0,d-u(55.9))],[t,Math.min(rackH,u(139)),Math.min(d,u(55.9))],ply,{shell:true});
  put('leaf holder',[divider+dv,y+t,leafZ],[slot,22,leafD+30],ply,{shell:false});
  put('leaf stop',[divider+dv,y+t,leafZ],[slot,110,t],ply,{shell:false});
  put('leaf stop',[divider+dv,y+t,leafZ+leafD+12],[slot,110,t],ply,{shell:false});
  const leaves=mat('#aa6c36',{roughness:.72});
  const leafH=Math.min(u(rear.tableSlot?.height??129.5)-25,rackH-100);
  for(let k=0;k<2;k++){const leaf=put(`table leaf ${k+1}`,[divider+dv+22+k*38,y+t+22,leafZ+t+8],[19,leafH,leafD-t-8],leaves,{shell:false});if(leaf)leaf.userData.storageRole='table-leaf';}
  const white=mat('#e8e5dc'),dark=mat('#383b3c'),red=mat('#8d3430'),grey=mat('#777b79');
  const cylinder=(at,radius,height,material)=>{const mesh=new THREE.Mesh(new THREE.CylinderGeometry(radius*S,radius*S,height*S,24),material);mesh.position.set(at[0]*S,(at[1]+height/2)*S,at[2]*S);mesh.castShadow=true;parent.add(mesh);return mesh;};
  const hose=points=>{const curve=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p.map(v=>v*S))));const mesh=new THREE.Mesh(new THREE.TubeGeometry(curve,42,15*S,10,false),grey);parent.add(mesh);};
  // Steam mop and canister vacuum are visual clearance props, not supplied appliances.
  const z=Math.max(rd+150,d-150),mx=x+95,vx=x+mainW-110;
  put('mop',[mx-65,y+t,z-80],[130,55,180],white,{shell:false});
  put('mop',[mx-38,y+60,z-25],[76,430,78],white,{shell:false});
  mark(cylinder([mx,y+370,z+12],9,rackH-460,steel),'mop');
  put('mop',[mx-18,y+rackH-110,z+3],[36,70,26],dark,{shell:false});
  mark(cylinder([vx,y+t+15,z-50],85,330,red),'vacuum').userData.storageRole='vacuum';
  for(const dx of [-65,65])cylinder([vx+dx,y+25,z-50],22,35,dark);
  hose([[vx,y+330,z-50],[vx-40,y+620,z-100],[vx+45,y+770,z-120],[vx+85,y+550,z-100],[vx+40,y+380,z-30]]);
  // A few shelf contents establish scale without filling the clear appliance space.
   for(let k=2;k<=rear.rearShelves;k++){
   const sy=y+rackH*k/(rear.rearShelves+1)+t;
   for(let j=0;j<2;j++)put('shelf contents',[x+45+j*105,sy,35],[75,Math.min(125,rackH/(rear.rearShelves+1)-35),Math.max(30,rd-90)],k%2?white:mat('#bd9b72'),{shell:false});
  }
  // Visible top and bottom heavy-duty slide rails.
  for(const yy of [y+25,y+h-45])for(const xx of [x-12,x+w])put('slide',[xx,yy,15],[12,25,d-30],steel,{shell:false,edges:false});
 }

 /** One cabinet: hollow carcass, fronts that open, and what is inside. */
 function cabinet(g,it,info){
  const w=it.bw,d=it.depth,t=Math.min(T,w/6,d/4),guess=it.guessA||it.guessB||it.guessD||it.guessLow||it.guessPos;
  const paint=mat(PAINT,{roughness:.55}),ply=mat(PLY,{roughness:.7}),steel=mat(STEEL,{metalness:.85,roughness:.35});
  const low=Math.min(it.hl,it.hr),dInner=d-FRONT,partLabel=it.p.label,hidden=new Set(it.p.hidden??[]);
  const put=(name,at,size,material,opts)=>{if(hidden.has(name))return null;return tag(box(g,at,size,material,opts),partLabel,name);};
  put('left side',[0,0,0],[t,it.hl,dInner],paint,{guess});put('right side',[w-t,0,0],[t,it.hr,dInner],paint,{guess});
  put('bottom',[t,0,0],[w-2*t,t,dInner],paint,{guess});
  // Back panel follows the top outline, so a sloped cabinet is closed all the way up.
  if(!hidden.has('back'))tag(plate(g,[[t,t],[w-t,t],...[...it.top].reverse().map(([dx,ht])=>[Math.min(w-t,Math.max(t,dx)),ht-t])],0,6,ply),partLabel,'back');
  if(!hidden.has('top'))for(let n=1;n<it.top.length;n++){
   const [ax,ay]=it.top[n-1],[bx,by]=it.top[n],len=Math.hypot(bx-ax,by-ay),angle=Math.atan2(by-ay,bx-ax);
   const seg=tag(box(g,[0,0,0],[len,t,dInner],paint,{guess}),partLabel,'top');if(!seg)continue;
   seg.position.set(((ax+bx)/2)*S,((ay+by)/2-t/2)*S,(dInner/2)*S);seg.rotation.z=angle;
  }
  const rear=it.p.interior;
  const rearDepth=rear?Math.min(rear.rearDepth*({in:25.4,cm:10,mm:1,ft:304.8}[rear.unit]??1),dInner-100):0;
  const organizer=rear?.design==='reference_organizer';
  if(rear&&!organizer){
   for(let k=1;k<=rear.rearShelves;k++)put(`rear shelf ${k}`,[t,t+(low-2*t)*k/(rear.rearShelves+1),6],[w-2*t,t,rearDepth],ply,{shell:false});
   info.inside=`${rear.rearShelves} fixed rear shelves · ${rear.rearDepth} ${rear.unit} deep · separate front pull-out for table extensions and mop (clearance illustration)`;
  }
  const fronts=frontsOf(it,stackRegions);
  if(!fronts.length&&it.p.fronts?.kind==='open'){
   const n=it.p.shelves??Math.max(1,(it.p.fronts.count??3));
   for(let k=1;k<=n;k++)put(`shelf ${k}`,[t,low*k/(n+1),20],[w-2*t,t,dInner-24],ply,{shell:false});
   info.inside=`${n} open shelves${it.p.shelves==null&&it.p.fronts.count==null?' (typical)':''}`;
  }
  // Fixed shelves behind doors: confirmed count, or a typical one marked as such.
  const doors=fronts.filter(f=>f.kind==='door');
  if(doors.length){
   const n=it.p.shelves??shelvesTypical(low-2*t);
   for(let k=1;k<=n;k++)put(`shelf ${k}`,[t,t+(low-2*t)*k/(n+1),26],[w-2*t,t,dInner-30],ply,{shell:false});
   info.inside=`${n} shelf${n===1?'':'s'} behind the doors${it.p.shelves==null?' (typical — confirm in Advanced)':''}`;
  }
  for(const f of fronts){
   const name=frontName(f,fronts);
   if(hidden.has(name))continue;
   const x0=f.x0+GAP/2,x1=f.x1-GAP/2,y0=f.y0+GAP/2,topY=x=>(f.y1==null?topAt(it,x):f.y1)-GAP/2;
   const outline=[[x0,y0],[x1,y0],[x1,topY(x1)],...(f.y1==null?[...it.top].reverse().filter(([dx])=>dx>x0&&dx<x1).map(([dx])=>[dx,topY(dx)]):[]),[x0,topY(x0)]];
   const fh=Math.min(topY(x0),topY(x1))-y0,midY=y0+fh/2,front=new THREE.Group(),frontMat=mat(PAINT,{roughness:.5});
   if(fh<10)continue;
   const local=f.kind==='door'?(f.hinge==='left'?x0:x1):0;
   const piece=(mesh,pieceName)=>tag(mesh,partLabel,pieceName);
   piece(plate(front,outline.map(([a,b])=>[a-local,b]),0,FRONT,frontMat),name);
   // Shaker frame line on the face.
   if(x1-x0>120&&fh>120){const inset=Math.min(x1-x0,fh)*.14,o=outline.map(([a,b])=>[Math.min(x1-inset,Math.max(x0+inset,a))-local,Math.min(topY(a)-inset,Math.max(y0+inset,b))]);const frame=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(o.map(([a,b])=>new THREE.Vector3(a*S,b*S,(FRONT+.6)*S))),new THREE.LineBasicMaterial({color:'#b9b1a3'}));front.add(frame);}
   const entry={kind:f.kind,group:front,t:0,target:0,part:it.i,label:`${it.p.label} · ${WORD[f.kind]??f.kind}${fronts.length>1?` ${f.index+1}`:''}`};
   const handleName=`${name} handle`;
   if(f.kind==='door'){
    if(it.p.handles!==false&&!hidden.has(handleName))piece(handleBar(front,(f.hinge==='left'?x1-40:x0+40)-local,midY,true,Math.min(160,fh*.3)),handleName);
    // Small cup hinges on the carcass side.
    if(!hidden.has(`${name} hinge`))for(const hy of [y0+Math.min(90,fh*.15),y0+fh-Math.min(90,fh*.15)]){const h=new THREE.Mesh(new THREE.CylinderGeometry(17*S,17*S,12*S,18),steel);h.rotation.z=Math.PI/2;h.position.set(0,hy*S,-6*S);piece(h,`${name} hinge`);front.add(h);}
    front.position.set(local*S,0,dInner*S);entry.hinge=f.hinge;entry.detail='Click to open · hinged on the '+f.hinge;
   }else if(['drawer','pull-out'].includes(f.kind)){
    const tall=fh>=500||f.kind==='pull-out',bw=x1-x0-2*t-26,bh=Math.max(40,(tall?fh-40:Math.min(fh-30,fh*.75))),bd=dInner-30-(organizer?0:rearDepth);
    if(it.p.handles!==false&&!hidden.has(handleName))piece(handleBar(front,f.kind==='drawer'?(x0+x1)/2:x0+Math.min(60,(x1-x0)*.18),f.kind==='drawer'?y0+fh-Math.min(50,fh*.3):midY,f.kind!=='drawer',Math.min(f.kind==='drawer'?(x1-x0)*.3:fh*.3,180)),handleName);
    // The box that slides out with its front: sides, bottom and back in plywood, steel slides on both sides.
    const inner=new THREE.Group();inner.position.z=-bd*S;
    let shelves=0;
    if(organizer){
     const prefix=`${name} `,innerHidden=new Set([...(it.p.hidden??[])].filter(item=>item.startsWith(prefix)).map(item=>item.slice(prefix.length)));
     referenceOrganizer(inner,{x:x0+t+13,y:y0+12,w:bw,h:bh,d:bd,rear,ply:mat('#c39764',{roughness:.75}),steel,hidden:innerHidden,mark:(mesh,pieceName)=>piece(mesh,`${name} ${pieceName}`)});
     info.inside=`Reference organizer: ${rear.rearShelves} rear shelves, right-hand table-leaf slot, vacuum and mop standing in front of the shelves. Entire frame slides out.`;
    }else{
    const skipLeft=it.p.sides?.left===false||hidden.has(`${name} left side`),skipRight=it.p.sides?.right===false||hidden.has(`${name} right side`);
    if(!skipLeft)piece(box(inner,[x0+t+13,y0+12,0],[12,bh,bd],ply,{shell:false}),`${name} left side`);
    if(!skipRight)piece(box(inner,[x1-t-25,y0+12,0],[12,bh,bd],ply,{shell:false}),`${name} right side`);
    if(!hidden.has(`${name} bottom`))piece(box(inner,[x0+t+13,y0+12,0],[bw,12,bd],ply,{shell:false}),`${name} bottom`);
    if(!hidden.has(`${name} back`))piece(box(inner,[x0+t+13,y0+12,0],[bw,bh,12],ply,{shell:false}),`${name} back`);
    for(const [sx,which,skip] of [[x0+t+1,'left',skipLeft],[x1-t-13,'right',skipRight]])if(!skip&&!hidden.has(`${name} ${which} slide`))piece(box(inner,[sx,y0+20,10],[12,36,bd-20],steel,{edges:false,shell:false}),`${name} ${which} slide`);
    if(f.kind==='pull-out'&&bh>500){shelves=it.p.shelves??Math.min(4,Math.max(1,Math.round(bh/380)-1));for(let k=1;k<=shelves;k++)if(!hidden.has(`${name} shelf ${k}`))piece(box(inner,[x0+t+25,y0+12+bh*k/(shelves+1),12],[bw-24,12,bd-12],ply,{shell:false}),`${name} shelf ${k}`);}
    if(rear?.contents?.includes('table_extensions')&&!hidden.has(`${name} table leaf`)){
     const stored=mat('#98774f',{roughness:.8});
     for(let k=0;k<2;k++)piece(box(inner,[x0+t+50+k*30,y0+26,50],[18,Math.min(bh-50,1200),Math.max(20,Math.min(bd-80,500))],stored,{shell:false}),`${name} table leaf`);
    }
    if(rear?.contents?.includes('mop')&&!hidden.has(`${name} mop`)){
     piece(box(inner,[x1-t-95,y0+30,Math.max(25,bd/2)],[20,Math.min(bh-60,1350),20],steel,{shell:false}),`${name} mop`);
     piece(box(inner,[x1-t-160,y0+26,Math.max(20,bd/2-40)],[150,28,100],mat('#779c9c'),{shell:false}),`${name} mop`);
    }
    }
    front.add(inner);front.position.z=dInner*S;
    const slide=Math.round(bd/25.4/2)*2;
    entry.reach=bd*(f.kind==='pull-out'?.9:.75);entry.detail=`Click to slide out · ${slide} in full-extension slides${rear?` · ${rear.rearShelves} ${organizer?'rear shelves on sliding frame · protective table-leaf slot · appliance bay':'fixed rear shelves behind · table extensions / mop clearance'}`:''}${shelves?` · ${shelves} shelves inside${it.p.shelves==null?' (typical)':''}`:''}`;
   }else{front.position.z=dInner*S;entry.fixed=true;entry.detail=f.kind==='panel'?'Fixed panel':'';}
   g.add(front);if(!entry.fixed)openables.push(entry);
   front.traverse(o=>{if(o.isMesh)o.userData.front=entry;});
  }
  if(!fronts.length&&!it.p.fronts)info.inside='Fronts not set';
 }

 /** A recipe object: every piece of its recipe as a real solid (boxes, round bars, flat outlines pushed out). */
 function recipe(g,it,info){
  const dashed=it.solids.every(p=>p.role==='placeholder');
  for(const p of it.solids){
   const glass=p.material==='glass',guess=Boolean(p.guess)||dashed;
   const material=mat(MATERIAL_COLORS[p.material]??'#cfcac2',glass?{transparent:true,opacity:.34,roughness:.05,metalness:0,depthWrite:false}:p.material==='steel'?{metalness:.75,roughness:.38}:dashed?{transparent:true,opacity:.35}:{roughness:.6});
   let mesh=null;
   if(p.shape==='cyl'){
    const along=p.axis==='x'?p.w:p.axis==='z'?p.d:p.h,across=p.axis==='x'?Math.min(p.h,p.d):p.axis==='z'?Math.min(p.w,p.h):Math.min(p.w,p.d);
    mesh=new THREE.Mesh(new THREE.CylinderGeometry(across/2*S,across/2*S,along*S,20),material);
    mesh.position.set((p.x+p.w/2)*S,(p.y+p.h/2)*S,(p.z+p.d/2)*S);
    if(p.axis==='x')mesh.rotation.z=Math.PI/2;else if(p.axis==='z')mesh.rotation.x=Math.PI/2;
    mesh.castShadow=true;mesh.receiveShadow=true;g.add(mesh);
   }else if(p.shape==='sphere'){
    mesh=new THREE.Mesh(new THREE.SphereGeometry(Math.min(p.w,p.h,p.d)/2*S,24,16),material);
    mesh.position.set((p.x+p.w/2)*S,(p.y+p.h/2)*S,(p.z+p.d/2)*S);
    mesh.castShadow=true;mesh.receiveShadow=true;g.add(mesh);
   }else if(p.shape==='cone'){
    const along=p.axis==='x'?p.w:p.axis==='z'?p.d:p.h,across=p.axis==='x'?Math.min(p.h,p.d):p.axis==='z'?Math.min(p.w,p.h):Math.min(p.w,p.d);
    mesh=new THREE.Mesh(new THREE.CylinderGeometry(Math.min(across,p.top??0)/2*S,across/2*S,along*S,20),material);
    mesh.position.set((p.x+p.w/2)*S,(p.y+p.h/2)*S,(p.z+p.d/2)*S);
    if(p.axis==='x')mesh.rotation.z=-Math.PI/2;else if(p.axis==='z')mesh.rotation.x=Math.PI/2;
    mesh.castShadow=true;mesh.receiveShadow=true;g.add(mesh);
   }else if(p.shape==='prism'){
    const shape=new THREE.Shape(p.pts.map(([a,b])=>new THREE.Vector2(a*S,b*S)));
    const geo=new THREE.ExtrudeGeometry(shape,{depth:p.t*S,bevelEnabled:false});
    const pos=geo.attributes.position;
    // The outline lives in two axes; the third is the push-out. Move each point to its place in x, y, z.
    for(let k=0;k<pos.count;k++){
     const a=pos.getX(k),b=pos.getY(k),e=pos.getZ(k);
     if(p.plane==='xy')pos.setXYZ(k,a,b,e+p.at*S);
     else if(p.plane==='zy')pos.setXYZ(k,e+p.at*S,b,a);
     else pos.setXYZ(k,a,e+p.at*S,b);
    }
    geo.computeVertexNormals();material.side=THREE.DoubleSide;
    mesh=new THREE.Mesh(geo,material);mesh.castShadow=!glass;mesh.receiveShadow=true;g.add(mesh);
   }else{
    mesh=box(g,[p.x,p.y,p.z],[p.w,p.h,p.d],material,{guess,cast:!glass});
   }
   if(!mesh)continue;
   tag(mesh,it.p.label,p.role==='placeholder'?'':solidName(p));
   mesh.userData.shell=true;
   if(p.shape!=='box'){const line=new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry,30),guess?guessMat:edgeMat);if(guess)line.computeLineDistances();mesh.add(line);}
   if(glass)mesh.renderOrder=2;
  }
  info.inside=it.solids.some(p=>p.guess)&&!dashed?'Some sizes are typical, not read from the plan':'';
 }

 /** Everything that is not a cabinet box, drawn the way it looks. */
 function piece(g,it,info){
  const w=it.bw,h=Math.max(it.hl,it.hr),d=it.depth,guess=it.guessA||it.guessB||it.guessD||it.guessPos;
  switch(it.kind){
   case 'slat_wall':{
    const back=Math.min(12,d*.3);tag(box(g,[0,0,0],[w,h,back],mat('#2b2522',{roughness:.95}),{guess}),it.p.label,'backing');
    const pitch=44,count=Math.max(1,Math.floor(w/pitch)),slat=26,step=w/count;
    const slats=new THREE.InstancedMesh(new THREE.BoxGeometry(slat*S,h*S,(d-back)*S),mat('#c89b62',{roughness:.62}),count);
    const m=new THREE.Matrix4();for(let k=0;k<count;k++){m.makeTranslation((step*k+step/2)*S,(h/2)*S,(back+(d-back)/2)*S);slats.setMatrixAt(k,m);}
    slats.castShadow=slats.receiveShadow=true;slats.userData.shell=true;tag(slats,it.p.label,'slats');g.add(slats);info.inside=`${count} slats on a dark backing`;break;}
   case 'tv':{
    tag(box(g,[0,0,0],[w,h,d],mat('#16191c',{roughness:.4,metalness:.3}),{guess}),it.p.label,'');
    const screen=new THREE.Mesh(new THREE.PlaneGeometry((w-16)*S,(h-16)*S),new THREE.MeshPhysicalMaterial({color:'#0d1620',roughness:.08,metalness:.2,clearcoat:1,emissive:'#0a1c2e',emissiveIntensity:.35}));
    screen.position.set(w/2*S,h/2*S,(d+.5)*S);tag(screen,it.p.label,'screen');g.add(screen);break;}
   case 'fireplace':{
    tag(box(g,[0,0,0],[w,h,d],mat('#15171a',{roughness:.35,metalness:.2}),{guess}),it.p.label,'');
    const glow=new THREE.Mesh(new THREE.BoxGeometry((w-60)*S,Math.max(10,h*.16)*S,8*S),new THREE.MeshStandardMaterial({color:'#ff8a2a',emissive:'#ff6a10',emissiveIntensity:2.2}));
    glow.position.set(w/2*S,(h*.2)*S,(d-10)*S);tag(glow,it.p.label,'flame');g.add(glow);
    for(let k=0;k<7;k++){const ember=new THREE.Mesh(new THREE.SphereGeometry(Math.max(6,h*.04)*S,10,8),new THREE.MeshStandardMaterial({color:'#d9cbb5',roughness:.9}));ember.position.set((40+(w-80)*(k+.5)/7)*S,(h*.13)*S,(d-30)*S);tag(ember,it.p.label,'ember');g.add(ember);}
    const light=new THREE.PointLight('#ff8a3a',.6,1.4);light.position.set(w/2*S,h*.35*S,(d+80)*S);g.add(light);break;}
   case 'window':{
    const frameMat=mat('#ffffff',{roughness:.4});const f=50;
    tag(box(g,[0,0,0],[w,f,d],frameMat),it.p.label,'frame');tag(box(g,[0,h-f,0],[w,f,d],frameMat),it.p.label,'frame');tag(box(g,[0,0,0],[f,h,d],frameMat),it.p.label,'frame');tag(box(g,[w-f,0,0],[f,h,d],frameMat),it.p.label,'frame');tag(box(g,[w/2-15,0,0],[30,h,d],frameMat),it.p.label,'frame');
    const glass=new THREE.Mesh(new THREE.PlaneGeometry(w*S,h*S),new THREE.MeshPhysicalMaterial({color:'#bcd6ea',transparent:true,opacity:.35,roughness:.05}));glass.position.set(w/2*S,h/2*S,d/2*S);tag(glass,it.p.label,'glass');g.add(glass);break;}
   case 'appliance':{tag(box(g,[0,0,0],[w,h,d],mat('#c7ccd1',{metalness:.7,roughness:.3}),{guess}),it.p.label,'');tag(box(g,[20,h*.08,d],[w-40,h*.6,4],mat('#1d2125',{roughness:.2}),{edges:false}),it.p.label,'door');break;}
   case 'countertop':tag(box(g,[0,0,0],[w,h,d],mat('#f6f5f1',{roughness:.3}),{guess}),it.p.label,'');break;
   case 'shelf':tag(box(g,[0,0,0],[w,h,d],mat('#fbfaf7',{roughness:.45}),{guess}),it.p.label,'');info.inside='Hidden bracket into the wall';break;
   case 'door':{
    const front=new THREE.Group();tag(box(front,[0,0,0],[w,h,Math.min(d,40)],mat(PAINT,{roughness:.5}),{guess}),it.p.label,'door');if(it.p.handles!==false&&!(it.p.hidden??[]).includes('handle'))tag(handleBar(front,w-70,h*.48,true,140),it.p.label,'handle');g.add(front);
    const entry={kind:'door',group:front,t:0,target:0,part:it.i,hinge:'left',label:it.p.label,detail:'Click to open'};openables.push(entry);front.traverse(o=>{if(o.isMesh)o.userData.front=entry;});break;}
   default:tag(box(g,[0,0,0],[w,h,d],mat(it.kind==='wall_panel'?'#ece4d6':PAINT,{roughness:.6}),{guess}),it.p.label,'');
  }
 }

 function build(next){
  restoreTints();pickedRoots.clear();hoverRoot=null;
  current=next;
  if(model){scene.remove(model);model.traverse(o=>{o.geometry?.dispose();});for(const m of mats)m.dispose();mats.clear();}
  const keep=new Map(openables.map(o=>[o.label,o.t>0.5]));
  model=new THREE.Group();parts=[];openables=[];
  const geo=geometryOf(next),items=geo.items,D=geo.maxDepth;
  for(const it of items){
   const g=new THREE.Group(),zBack=D-(it.zf??0)-it.depth,info={label:it.p.label,inside:'',inQuote:it.inQuote!==false};
   g.position.set(it.x*S,it.y*S,zBack*S);
   const kind=geo.composed?it.kind:'cabinet';
   if(it.solids)recipe(g,it,info);else if(kind==='cabinet')cabinet(g,it,info);else piece(g,it,info);
   g.traverse(o=>{if(o.isMesh||o.isInstancedMesh)o.userData.part=it.i;});
   if(!it.solids)applyShifts(g,it.p);
   model.add(g);parts.push({i:it.i,group:g,info,it});
  }
  for(const o of openables)if(keep.get(o.label)){o.t=o.target=1;pose(o);}
  // Floor and a back wall the model stands against (the wall hides itself when you look from behind).
  const W=geo.frameW,H=geo.frameH,pad=Math.max(W,D)*1.2;
  const floor=new THREE.Mesh(new THREE.PlaneGeometry((W+2*pad)*S,(D+2*pad)*S),new THREE.MeshStandardMaterial({color:'#ebe8e2',roughness:.95}));
  floor.rotation.x=-Math.PI/2;floor.position.set(W/2*S,0,D/2*S);floor.receiveShadow=true;model.add(floor);
  const wall=new THREE.Mesh(new THREE.PlaneGeometry((W+2*pad)*S,(H*1.25)*S),new THREE.MeshStandardMaterial({color:'#f3f1ed',roughness:1}));
  wall.position.set(W/2*S,H*1.25/2*S,-1*S);wall.receiveShadow=true;model.add(wall);
  scene.add(model);
  extent={W,H,D,center:new THREE.Vector3(W/2*S,H/2*S,D/2*S),radius:Math.hypot(W,H,D)/2*S};
  sun.position.set(extent.center.x+extent.radius*1.2,extent.radius*3,extent.center.z+extent.radius*2.4);sun.target.position.copy(extent.center);fill.position.set(extent.center.x-extent.radius*2,extent.radius*1.5,extent.center.z+extent.radius*2);
  const sc=sun.shadow.camera;sc.left=sc.bottom=-extent.radius*2;sc.right=sc.top=extent.radius*2;sc.far=extent.radius*8;sc.updateProjectionMatrix();
  pills[0].textContent=`Width ${dim(next.overall.width,next.overall.unit)}`;pills[1].textContent=`Height ${dim(next.overall.height,next.overall.unit)}`;pills[2].textContent=`Depth ${dim(next.overall.depth,next.overall.unit)}`;
  applyXray();highlight();
  container.dataset.openables=String(openables.length);
  emit();request();
 }
 const dim=(n,u)=>n==null?'?':`${Math.round(n*100)/100} ${u}`;

 function pose(o){
  const k=ease(o.t);
  if(o.kind==='door')o.group.rotation.y=(o.hinge==='left'?-1:1)*k*Math.PI*0.58;
  else if(o.reach){const base=o.group.userData.z0??(o.group.userData.z0=o.group.position.z);o.group.position.z=base+k*o.reach*S;}
 }
 function toggle(o,open=o.target<.5){o.target=open?1:0;if(reducedMotion){o.t=o.target;pose(o);}request();emit();}
 const emit=()=>{container.dataset.open=String(openables.filter(o=>o.target>.5).length);};

 // A saved drag offsets one component in millimetres, in the part's own axes, without moving its neighbours.
 function applyShifts(group,part){
  const shifts=part?.shifts;if(!shifts?.length)return;
  const unit=({mm:1,cm:10,in:25.4,ft:304.8})[part.unit]??25.4,byName=new Map(shifts.map(s=>[s.name,s]));
  group.updateMatrixWorld(true);
  group.traverse(mesh=>{
   if(!(mesh.isMesh||mesh.isInstancedMesh)||!mesh.userData.component)return;
   const shift=byName.get(mesh.userData.component.name);if(!shift)return;
   const world=mesh.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3((shift.x??0)*unit*S,(shift.y??0)*unit*S,(shift.z??0)*unit*S));
   mesh.parent.worldToLocal(world);mesh.position.copy(world);
  });
 }
 function applyXray(){
  model?.traverse(o=>{if(!(o.isMesh||o.isInstancedMesh)||!o.material?.userData?.base)return;const m=o.material,see=xray&&o.userData.shell;m.transparent=see||m.userData.base.transparent;m.opacity=see?.16:m.userData.base.opacity;m.depthWrite=!see;m.needsUpdate=true;});
  container.dataset.xray=String(xray);request();
 }
 // Select marks the door, drawer, or panel under the cursor. Materials are shared by the whole cabinet, so each marked piece gets its own copy.
 const tinted=[],pickedRoots=new Map();
 let hoverRoot=null;
 function componentOf(mesh){
  let node=mesh;
  while(node&&!node.userData.component)node=node.parent;
  const root=node?.userData.component?node:mesh;
  if(!root.userData.component){
   const info=parts.find(p=>p.i===mesh.userData.part)?.info;
   root.userData.component={label:info?.label??'Piece',part:info?.label??'Piece',name:''};
  }
  root.userData.part=mesh.userData.part;
  return root;
 }
 function restoreTints(){
  for(const o of tinted){
   const orig=o.userData._mat;
   if(!orig)continue;
   if(o.material!==orig)o.material.dispose();
   o.material=orig;
   delete o.userData._mat;
  }
  tinted.length=0;
 }
 function tintMesh(mesh,mode){
  if(!(mesh.isMesh||mesh.isInstancedMesh)||!mesh.material||mesh.userData._mat)return;
  const src=mesh.material;mesh.userData._mat=src;tinted.push(mesh);
  const m=src.clone(),tone=mode==='picked'?'#1a6fbe':'#5aa6f0';
  if(m.color&&src.color)m.color.copy(src.color).lerp(new THREE.Color(tone),mode==='picked'?.18:.1);
  if(m.emissive){m.emissive.set(tone);m.emissiveIntensity=mode==='picked'?.2:.1;}
  mesh.material=m;
  for(const child of mesh.children){
   if(!child.isLineSegments&&!child.isLine||child.userData._mat)continue;
   const lineSrc=child.material;child.userData._mat=lineSrc;tinted.push(child);
   const lm=lineSrc.clone();lm.color.set(mode==='picked'?'#165ea8':'#3d8fe0');lm.opacity=1;lm.transparent=true;
   child.material=lm;
  }
 }
 function tintRoot(root,mode){
  if(!root)return;
  if(root.isMesh||root.isInstancedMesh)tintMesh(root,mode);
  root.traverse?.(o=>{if(o!==root)tintMesh(o,mode);});
 }
 function highlight(){
  restoreTints();
  if(picking){
   for(const list of pickedRoots.values())for(const root of list)tintRoot(root,'picked');
   if(hoverRoot&&![...pickedRoots.values()].some(list=>list.includes(hoverRoot)))tintRoot(hoverRoot,'hover');
  }else if(selectedPart!=null){
   const p=parts.find(p=>p.i===selectedPart);
   p?.group.traverse(o=>{if(!(o.isMesh||o.isInstancedMesh)||!o.material?.emissive||!o.material.userData?.base)return;const base=o.material.userData.base;if(!base.color)base.color=o.material.color.clone();o.material.color.copy(base.color);o.material.emissive.copy(base.emissive);o.material.emissiveIntensity=1;});
  }
  container.dataset.hover=hoverPart==null?'':String(hoverPart);
  container.dataset.picked=[...picked].join(',');
  request();
 }

 // Camera: fit the whole model, from a named direction.
 const VIEWS={reset:[30,16],front:[0,4],side:[78,10],top:[0,86]};
 function placeFor(name){
  const [az,el]=name==='reset'&&current.parts.some(p=>p.interior?.design==='reference_organizer')?[-32,12]:VIEWS[name]??VIEWS.reset,a=az*Math.PI/180,e=el*Math.PI/180,fov=camera.fov*Math.PI/180;
  const aspect=camera.aspect||1,fit=Math.max(extent.H*S/2/Math.tan(fov/2),extent.W*S/2/Math.tan(fov/2)/aspect)*1.62+extent.D*S;
  const target=extent.center.clone().add(new THREE.Vector3(0,-extent.H*S*.06,0));return {pos:new THREE.Vector3(target.x+fit*Math.sin(a)*Math.cos(e),target.y+fit*Math.sin(e),target.z+fit*Math.cos(a)*Math.cos(e)),target};
 }
 function view(name,animate=!reducedMotion){
  // Finish any leftover spin from a drag first, so the camera lands exactly on the named view.
  const damping=controls.enableDamping;controls.enableDamping=false;controls.update();controls.enableDamping=damping;
  const to=placeFor(name);
  if(!animate){camera.position.copy(to.pos);controls.target.copy(to.target);controls.update();request();return;}
  tween={from:{pos:camera.position.clone(),target:controls.target.clone()},to,start:performance.now()};request();
 }
 function zoomBy(factor){const off=camera.position.clone().sub(controls.target).multiplyScalar(factor);if(off.length()<controls.minDistance||off.length()>controls.maxDistance)return;camera.position.copy(controls.target).add(off);controls.update();request();}

 function resize(){const r=container.getBoundingClientRect();if(!r.width||!r.height)return;renderer.setSize(r.width,r.height,false);camera.aspect=r.width/r.height;camera.updateProjectionMatrix();request();}
 const observer=new ResizeObserver(resize);observer.observe(container);

 const v=new THREE.Vector3();
 function screen(x,y,z){v.set(x,y,z).project(camera);const r=canvas.getBoundingClientRect();return {x:(v.x+1)/2*r.width,y:(1-v.y)/2*r.height,behind:v.z>1};}
 function placePills(){
  if(!extent)return;const {W,H,D}=extent,put=(el,p)=>{el.style.transform=`translate(${Math.round(p.x)}px,${Math.round(p.y)}px) translate(-50%,-50%)`;el.hidden=p.behind;};
  put(pills[0],screen(W/2*S,-60*S,(D+120)*S));put(pills[1],screen(-140*S,H/2*S,D*S));put(pills[2],screen((W+140)*S,0,D/2*S));
 }

 let last=performance.now();
 function render(){frame=0;
  const now=performance.now(),dt=Math.min(100,now-last);last=now;
  let moving=controls.update();
  if(tween){tween.t=Math.min(1,(now-tween.start)/550);const k=ease(tween.t);camera.position.lerpVectors(tween.from.pos,tween.to.pos,k);controls.target.lerpVectors(tween.from.target,tween.to.target,k);camera.lookAt(controls.target);if(tween.t>=1)tween=null;moving=true;}
  for(const o of openables){if(o.t!==o.target){const step=dt/420;o.t=o.target>o.t?Math.min(o.target,o.t+step):Math.max(o.target,o.t-step);pose(o);moving=true;}}
  renderer.render(scene,camera);placePills();
  container.dataset.azimuth=String(Math.round(THREE.MathUtils.radToDeg(controls.getAzimuthalAngle())));
  if(moving)request();
 }
 function request(){if(!frame){if(!tween&&!openables.some(o=>o.t!==o.target))last=performance.now();frame=requestAnimationFrame(render);}}
 controls.addEventListener('change',request);

 // Pointer: a click selects the piece. A click on the front of the piece already selected opens or closes it.
 // Select still lets you drag to spin. Hold one selected component, then drag, and only that piece slides.
 const ray=new THREE.Raycaster(),ndc=new THREE.Vector2(),dragPoint=new THREE.Vector3(),meshWorld=new THREE.Vector3();let down=null,gesture=null;
 function componentSelected(component){return Boolean(component&&(pickedRoots.has(component.label)||[...pickedRoots.keys()].some(label=>!label.includes(' · ')&&label===component.part)));}
 function pieceMeshes(group,component){const found=[];group?.traverse(o=>{if((o.isMesh||o.isInstancedMesh)&&o.userData.component?.name===component.name&&o.userData.component.part===component.part)found.push(o);});return found;}
 function hitPlane(e,plane){const r=canvas.getBoundingClientRect();ndc.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);ray.setFromCamera(ndc,camera);return ray.ray.intersectPlane(plane,dragPoint)?dragPoint:null;}
 function hit(e){const r=canvas.getBoundingClientRect();ndc.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);ray.setFromCamera(ndc,camera);
  const hits=ray.intersectObjects(model?.children??[],true).filter(h=>h.object.userData.part!=null&&!(xray&&h.object.userData.shell&&!h.object.userData.front));return hits[0]?.object??null;}
 canvas.addEventListener('pointerdown',e=>{
  if(gesture?.hold)clearTimeout(gesture.hold);
  const o=picking?hit(e):null,part=o?.userData.part,group=part==null?null:parts.find(p=>p.i===part)?.group,root=o?componentOf(o):null,component=root?.userData.component??null;
  gesture={x:e.clientX,y:e.clientY,moved:false,drag:false,part,group,component,pointer:e.pointerId};
  if(picking&&group&&componentSelected(component))gesture.hold=setTimeout(()=>{
   if(!gesture||gesture.moved||!gesture.group||!gesture.component)return;
   const meshes=pieceMeshes(gesture.group,gesture.component);if(!meshes.length)return;
   gesture.drag=true;controls.enableRotate=false;
   gesture.meshes=meshes.map(mesh=>({mesh,local:mesh.position.clone(),world:mesh.getWorldPosition(new THREE.Vector3())}));
   gesture.plane=new THREE.Plane(new THREE.Vector3(0,0,1),-gesture.meshes[0].world.z);
   const at=hitPlane({clientX:gesture.x,clientY:gesture.y},gesture.plane);
   gesture.grab=at?at.clone():gesture.meshes[0].world.clone();
   canvas.style.cursor='grabbing';try{canvas.setPointerCapture(gesture.pointer);}catch{}
  },320);
  down={x:e.clientX,y:e.clientY};tip.hidden=true;
 });
 canvas.addEventListener('pointerup',e=>{
  if(gesture?.hold)clearTimeout(gesture.hold);
  const dragging=gesture?.drag,meshes=gesture?.meshes,part=gesture?.part,name=gesture?.component?.name??'';
  if(dragging){controls.enableRotate=true;canvas.style.cursor=picking?'grab':'';}
  gesture=null;
  if(dragging&&meshes?.length){
   const now=meshes[0].mesh.getWorldPosition(meshWorld),dx=(now.x-meshes[0].world.x)/S,dy=(now.y-meshes[0].world.y)/S;
   if(Math.hypot(dx,dy)>8)onMove(part,name,dx,dy);else for(const item of meshes)item.mesh.position.copy(item.local);
   down=null;return;
  }
  if(!down||Math.hypot(e.clientX-down.x,e.clientY-down.y)>5||e.button!==0){down=null;return;}down=null;
  const o=hit(e);if(!o)return;const hitPart=o.userData.part,changed=hitPart!==selectedPart,root=componentOf(o);
  selectedPart=hitPart;highlight();onSelect(hitPart,root.userData.component);
  if(!picking&&!changed&&o.userData.front)toggle(o.userData.front);
 });
 canvas.addEventListener('pointermove',e=>{
  if(gesture&&Math.hypot(e.clientX-gesture.x,e.clientY-gesture.y)>6)gesture.moved=true;
  if(gesture?.drag&&gesture.plane){
   const at=hitPlane(e,gesture.plane);
   if(at){
    const dx=at.x-gesture.grab.x,dy=at.y-gesture.grab.y;
    for(const item of gesture.meshes){
     item.mesh.position.copy(item.local);item.mesh.updateMatrixWorld();
     const moved=item.mesh.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(dx,dy,0));
     item.mesh.parent.worldToLocal(moved);item.mesh.position.copy(moved);
    }
    request();
   }
   return;
  }
  if(gesture?.moved&&gesture.hold){clearTimeout(gesture.hold);gesture.hold=0;}
  if(e.buttons){tip.hidden=true;return;}
  const o=hit(e),p=o?parts.find(p=>p.i===o.userData.part):null;canvas.style.cursor=picking?(o?'crosshair':'grab'):o?.userData.front?'pointer':o?'default':'grab';
  if(picking){const next=p?p.i:null,root=o?componentOf(o):null;if(next!==hoverPart||root!==hoverRoot){hoverPart=next;hoverRoot=root;highlight();}}
  if(!p){tip.hidden=true;hoverTarget=null;return;}
  const f=o.userData.front,r=canvas.getBoundingClientRect(),root=o.userData.component?o:componentOf(o);
  if(hoverTarget!==root){hoverTarget=root;tip.innerHTML='';
   const title=document.createElement('strong');title.textContent=picking&&root.userData.component?root.userData.component.label:(f?f.label:p.info.label);tip.append(title);
   const kindName=p.it.kind&&p.it.kind!=='cabinet'?KIND_NAME[p.it.kind]:'Cabinet';
   const lines=[picking?(componentSelected(root.userData.component)?'Hold and drag to move this piece':'Click to add it to the change'):(f?(f.target>.5?'Click to close':f.detail):kindName.toLowerCase()===p.info.label.toLowerCase()?'':kindName),p.info.inside,!p.info.inQuote&&'Not in quote'].filter(Boolean);
   for(const t of lines){const s=document.createElement('span');s.textContent=t;tip.append(s);}
  }
  tip.style.transform=`translate(${Math.round(e.clientX-r.left+14)}px,${Math.round(e.clientY-r.top+14)}px)`;tip.hidden=false;
 });
 canvas.addEventListener('pointerleave',()=>{tip.hidden=true;hoverTarget=null;if(hoverPart!=null||hoverRoot){hoverPart=null;hoverRoot=null;highlight();}});
 canvas.addEventListener('keydown',e=>{
  if(e.key==='o'){api.openAll(!openables.some(o=>o.target>.5));}
  const arrows={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[e.key];
  if(arrows){e.preventDefault();const s=new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));s.theta+=arrows[0]*.12;s.phi=Math.min(controls.maxPolarAngle,Math.max(.05,s.phi-arrows[1]*.08));camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(s));controls.update();request();}
 });

 const api={
  update(next){build(next);},
  view,zoomBy,
  select(i){selectedPart=i;highlight();},
  setPicking(on){if(gesture?.hold)clearTimeout(gesture.hold);if(gesture?.drag&&gesture.meshes)for(const item of gesture.meshes)item.mesh.position.copy(item.local);gesture=null;controls.enableRotate=true;picking=on;controls.enabled=true;hoverPart=null;hoverRoot=null;if(!on)pickedRoots.clear();canvas.style.cursor=on?'grab':'';container.dataset.picking=on?'true':'false';highlight();},
  setPicked(labels){
   const want=[...(labels??[])];
   picked.clear();pickedRoots.clear();
   const matches=(component,label)=>component.label===label||(!label.includes(' · ')&&component.part===label);
   model?.traverse(o=>{
    if(!(o.isMesh||o.isInstancedMesh)||!o.userData.component||!want.some(label=>matches(o.userData.component,label)))return;
    if(o.userData.part!=null)picked.add(o.userData.part);
    const key=o.userData.component.label;
    if(!pickedRoots.has(key))pickedRoots.set(key,[]);
    pickedRoots.get(key).push(o);
   });
   highlight();
  },
  openAll(open=true){for(const o of openables)toggle(o,open);},
  toggleXray(on=!xray){xray=on;applyXray();return xray;},
  get xray(){return xray;},
  storageGeometry(part){const rows=[];model.updateMatrixWorld(true);model.traverse(o=>{if(o.userData.part!==part||!o.userData.storageRole)return;const bounds=new THREE.Box3().setFromObject(o);rows.push({role:o.userData.storageRole,opacity:o.material.opacity,min:bounds.min.toArray(),max:bounds.max.toArray()});});return rows;},
  get openCount(){return openables.filter(o=>o.target>.5).length;},
  /** Screen point (client px) of a part's first openable front, or of the part, for tests and keyboard help. */
  pointOf(part,front=0){const fronts=openables.filter(o=>o.part===part),target=fronts[front]?.group??parts.find(p=>p.i===part)?.group;if(!target)return null;const b=new THREE.Box3().setFromObject(target),c=b.getCenter(new THREE.Vector3());c.z=b.max.z;const p=screen(c.x,c.y,c.z),r=canvas.getBoundingClientRect();return {x:r.left+p.x,y:r.top+p.y};},
  dispose(){cancelAnimationFrame(frame);observer.disconnect();controls.dispose();restoreTints();model?.traverse(o=>o.geometry?.dispose());for(const m of mats)m.dispose();env.dispose();pmrem.dispose();renderer.dispose();renderer.forceContextLoss?.();container.replaceChildren();},
 };
 resize();build(layout);view('reset',false);
 container.__scene3d=api;container.dataset.ready='true';
 return api;
}
