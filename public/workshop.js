import {frontView,previewView,layoutGeometry,setView,VIEW_DEFAULT,stackRegions,UNIT_MM} from './measured-layout.js';
import {fillSlopeHeights,dragLayout,connectLayoutTops,syncOverall,moveComponent} from './layout-model.js';
import {preparePhoto} from './prepare-photo.js';
import {mountWorkshopPrompt} from '/agent-ui.js';
// The editor works in one unit. A layout from the server is converted into the unit the person is using.
function inUnit(layout,to){
 const convert=(n,u)=>n==null?null:n*UNIT_MM[u]/UNIT_MM[to];
 const part=p=>{
  const next={...structuredClone(p),unit:to};
  for(const key of ['width','height','depth','lowHeight','slopeRun','x','y','z','spacing'])if(p[key]!=null)next[key]=convert(p[key],p.unit);
  if(p.nudge)next.nudge={...(p.nudge.x!=null?{x:convert(p.nudge.x,p.unit)}:{}),...(p.nudge.y!=null?{y:convert(p.nudge.y,p.unit)}:{})};
  if(p.shifts)next.shifts=p.shifts.map(s=>({name:s.name,...(s.x!=null?{x:convert(s.x,p.unit)}:{}),...(s.y!=null?{y:convert(s.y,p.unit)}:{}),...(s.z!=null?{z:convert(s.z,p.unit)}:{})}));
  if(p.stack)next.stack=p.stack.map(f=>({...f,height:f.height==null?null:convert(f.height,p.unit)}));
  if(p.place)next.place=p.place.map(r=>r.gap==null?r:{...r,gap:convert(r.gap,p.unit)});
  return next;
 };
 return {...structuredClone(layout),overall:{...layout.overall,unit:to,width:convert(layout.overall.width,layout.overall.unit),height:convert(layout.overall.height,layout.overall.unit),depth:convert(layout.overall.depth,layout.overall.unit)},parts:layout.parts.map(part)};
}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const round=n=>n==null?'':Math.round(n*100)/100;
const kinds={'pull-out':'Pull-out',drawer:'Drawer',door:'Door',open:'Open shelves',panel:'Panel'};
let stylesheet;
function styles(){return stylesheet??=new Promise((resolve,reject)=>{const link=document.createElement('link');link.rel='stylesheet';link.href='/workshop.css';link.onload=resolve;link.onerror=()=>{stylesheet=null;link.remove();reject(Error('Could not load the workshop. Try again.'));};document.head.append(link);});}
export async function openWorkshop({layout,onSave,source,selected=0,note='',chatId=''}){
 if(document.querySelector('.workshop'))return;
 await styles();if(document.querySelector('.workshop'))return;
 let unit=layout.overall.unit;
 let model=inUnit(layout,unit);
 let scene=null,sceneModel=null,sceneLoad=null,no3d=false,promptApi=null;
 let history=[],view='front',zoom=1,pan={x:0,y:0},panning=null,drag=null,frame=0,aligned=false,saving=false,camera=setView(VIEW_DEFAULT),moved=false,picking=false,hover2d=-1,advanced=Boolean(note)||layout.parts.some(p=>p.construct?.template==='stair'&&!p.construct.shapeConfirmed)||localStorage.getItem('workshop-advanced')==='1';
 selected=Math.min(Math.max(selected,0),model.parts.length-1);
 const dialog=document.createElement('dialog');dialog.className='workshop';dialog.setAttribute('aria-labelledby','workshop-title');
 const icon=(name)=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${{undo:'M9 5 4 10l5 5M4 10h9a6 6 0 0 1 0 12',sliders:'M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4',minus:'M5 12h14',plus:'M5 12h14M12 5v14',image:'M4 7h3l1.5-2h7L17 7h3v12H4zm8 9a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4',cursor:'M5 3.2 5.4 18.4 9.6 14.1 13.6 20.4 16.2 18.9 12.1 12.4 18.6 11.8Z'}[name]}"/></svg>`;
 dialog.innerHTML=`<header class="ws-header"><div><h1 id="workshop-title">Workshop</h1><span class="ws-project">${esc(layout.title)}</span></div><nav aria-label="Workshop actions"><button type="button" data-ws-share title="Copy a view-only snapshot of this design">Copy client link</button><button type="button" data-ws-cancel>Cancel</button><button type="button" class="ws-done" data-ws-done>Done</button></nav></header><div class="ws-main" data-advanced="${advanced}"><section class="ws-stage" data-view="front" aria-label="Design canvas"><div class="ws-view-tools"><button type="button" data-ws-view="front" aria-pressed="true">Face front</button><button type="button" data-ws-view="preview" aria-pressed="false">3D</button><button type="button" data-ws-undo aria-label="Undo edit" disabled>${icon('undo')}</button></div><div class="ws-corner"><button type="button" class="ws-pick" data-ws-pick aria-pressed="false">${icon('cursor')}<span>Select</span></button><button type="button" class="ws-xray" data-ws-xray aria-pressed="false" hidden>See-through</button><button type="button" class="ws-advanced" data-ws-advanced aria-expanded="${advanced}" aria-controls="ws-inspector">${icon('sliders')}<span>Advanced</span></button></div><div class="ws-canvas ml-figure" data-view="front"></div><div class="ws-3d" hidden></div><div class="ws-zoom"><button type="button" data-ws-zoom="-1" aria-label="Zoom out">${icon('minus')}</button><button type="button" data-ws-fit aria-label="Fit drawing">100%</button><button type="button" data-ws-zoom="1" aria-label="Zoom in">${icon('plus')}</button></div><span class="ws-design-note">Design sizes · ${esc(unit)}</span><div class="ws-prompt" data-ws-prompt></div></section><section class="ws-inspector" id="ws-inspector" aria-label="Piece settings"${advanced?'':' inert'}><div class="ws-inspector-inner"><div class="ws-inspector-heading"><h2>Pieces</h2><select data-ws-select aria-label="Selected piece">${model.parts.map((p,i)=>`<option value="${i}">${esc(p.label)}</option>`).join('')}</select></div>${note?`<p class="ws-note">${esc(note)}</p>`:''}<label class="ws-unit"><span>Units</span><select data-ws-unit aria-label="Measurement units">${Object.keys(UNIT_MM).map(u=>`<option value="${u}" ${u===unit?'selected':''}>${u}</option>`).join('')}</select></label><div data-ws-fields></div><p class="ws-error" role="alert"></p></div></section></div><footer class="ws-footer"><div class="ws-ask-meta"><span data-ws-status role="status">Drag a handle to reshape. Press Select, then click a piece.</span><span>The price stays as it is until Done.</span></div></footer>`;
 document.body.append(dialog);
 const $=s=>dialog.querySelector(s),stage=$('.ws-stage'),canvas=$('.ws-canvas');
 let shareRequest=null;
 function showShare(message){
  let panel=dialog.querySelector('[data-ws-share-panel]');
  if(!panel){panel=document.createElement('div');panel.dataset.wsSharePanel='';panel.className='ws-share-panel';panel.innerHTML='<label for="ws-client-link">Client link · view only</label><input id="ws-client-link" data-ws-share-link readonly><p role="status"></p>';dialog.querySelector('.ws-header').append(panel);}
  const input=panel.querySelector('input');input.value=$('[data-ws-share]').dataset.link||'';
  panel.querySelector('p').textContent=message;$('[data-ws-status]').textContent=message;return input;
 }
 function prepareShare(){
  const snapshot=JSON.stringify({layout:model}),button=$('[data-ws-share]');
  if(button.dataset.snapshot===snapshot&&button.dataset.link)return Promise.resolve(button.dataset.link);
  if(shareRequest?.snapshot===snapshot)return shareRequest.promise;
  const promise=(async()=>{
   const response=await fetch('/api/design-shares',{method:'POST',headers:{'Content-Type':'application/json'},body:snapshot});
   const result=await response.json();if(!response.ok)throw Error(result.error||'Could not create the link. Try again.');
   const link=new URL(result.path,location.origin).href;
   button.dataset.snapshot=snapshot;button.dataset.link=link;return link;
  })();
  shareRequest={snapshot,promise};promise.finally(()=>{if(shareRequest?.promise===promise)shareRequest=null;}).catch(()=>{});return promise;
 }
 // Prepare before the copy gesture so embedded browsers never have to copy after a network wait.
 prepareShare().catch(()=>{});
 const remember=()=>{history.push({model:structuredClone(model),aligned});if(history.length>40)history.shift();$('[data-ws-undo]').disabled=false;};
 const STATUS_3D='Drag to spin · right-drag to move · scroll to zoom · click a door or drawer to open it.';
 // Real 3D (WebGL), loaded the first time the 3D tab opens. Without WebGL the flat 3D drawing is used instead.
 async function ensureScene(){
  if(scene||no3d)return scene;
  sceneLoad??=import('/scene3d.js').then(({mountScene})=>{
   const host=$('.ws-3d');
   scene=mountScene(host,{layout:model,geometryOf:layoutGeometry,stackRegions,selected,reducedMotion:reduced,onSelect:(i,component)=>{selected=i;inspector();if(picking){const note=togglePin(component?.label||model.parts[i]?.label);if(note)$('[data-ws-status]').textContent=note;}else $('[data-ws-status]').textContent=`${component?.label||model.parts[i].label} selected · ${STATUS_3D}`;},onMove:(i,name,dx,dy)=>{if(asking||saving)return;remember();const part=model.parts[i],label=name?`${part?.label??'Piece'} · ${name}`:part?.label??'Piece';update(moveComponent(model,i,name,dx,dy));$('[data-ws-status]').textContent=`${label} moved. The price stays as it is until Done.`;}});
   if(!scene)no3d=true;else{sceneModel=model;scene.setPicking(picking);syncPicked();}
   return scene;
  }).catch(()=>{no3d=true;return null;});
  return sceneLoad;
 }
 function show3d(on){$('.ws-3d').hidden=!on;$('[data-ws-xray]').hidden=!on;canvas.hidden=on;$('.ws-zoom').dataset.mode=on?'3d':'2d';}
 function draw(){
  if(view==='preview'&&!no3d){
   show3d(true);
   if(!scene){ensureScene().then(()=>{if(view==='preview')draw();});return;}
   if(sceneModel!==model){scene.update(model);sceneModel=model;}
   scene.select(selected);scene.setPicking(picking);syncPicked();return;
  }
  show3d(false);
  setView(camera);let geo=layoutGeometry(model);if(drag)geo={...geo,...drag.frame};canvas.innerHTML=(view==='front'?frontView(model,geo,undefined,true):previewView(model,geo,undefined,true)).svg;canvas.dataset.view=view;const svg=canvas.querySelector('svg');if(drag)svg.setAttribute('viewBox',drag.box);else if(view==='front'){const b=svg.getBBox();svg.setAttribute('viewBox',`${b.x-22} ${b.y-22} ${b.width+44} ${b.height+44}`);}else{const [,,w,h]=svg.getAttribute('viewBox').split(' ').map(Number);svg.setAttribute('viewBox',`-22 -22 ${w+44} ${h+44}`);}/* 3D keeps its own fixed frame, so turning never rescales it */svg.style.transform=`translate(${pan.x}px,${pan.y}px) scale(${zoom})`;for(const el of canvas.querySelectorAll('[data-ml-part]')){const i=Number(el.dataset.mlPart);el.classList.toggle('ws-selected',i===selected);el.classList.toggle('ws-picked',chips.includes(model.parts[i]?.label));el.classList.toggle('ws-pick-hover',picking&&i===hover2d);}}
 function inspector(){$('[data-ws-unit]').value=unit;const menu=$('[data-ws-select]');menu.innerHTML=model.parts.map((p,i)=>`<option value="${i}">${esc(p.label)}</option>`).join('');menu.value=String(selected);const p=model.parts[selected],sloped=p.slope&&p.slope!=='none';
  const field=(key,label,value)=>`<label><span>${label} <small>${esc(unit)}</small></span><input type="number" min="0.01" max="100000" step="any" data-ws-field="${key}" aria-label="${esc(p.label)} ${label.toLowerCase()}" value="${round(value)}" placeholder="Unknown"></label>`;
  const stair=p.construct?.template==='stair'?p.construct:null;
  if(stair){
   const shape=stair.shape??'straight';
   $('[data-ws-fields]').innerHTML=`<div class="ws-stair"><label class="ws-shape"><span>Staircase shape</span><select data-ws-stair-shape aria-label="${esc(p.label)} shape">${[['straight','Straight'],['l_left','Turns left at a landing'],['l_right','Turns right at a landing']].map(([value,label])=>`<option value="${value}" ${shape===value?'selected':''}>${label}</option>`).join('')}</select></label>${shape==='straight'?'':`<label><span>Steps before the landing <small>${stair.lowerRisers?'':'guess'}</small></span><input type="number" min="1" max="${Math.max(1,stair.risers-1)}" step="1" data-ws-stair-lower aria-label="${esc(p.label)} steps before the landing" value="${stair.lowerRisers??''}" placeholder="${Math.floor(stair.risers/2)}"></label>`}<p class="ws-note">${stair.risers} steps in all. Its size is worked out from the steps, so there are no width or depth boxes.</p></div>`;
   return;
  }
  $('[data-ws-fields]').innerHTML=`<div class="ws-sizes">${field('width','Width',p.width)}${field('height','Height',p.height)}${field('depth','Depth',p.depth)}</div><label class="ws-shape"><span>Top shape</span><select data-ws-field="slope" aria-label="${esc(p.label)} top shape">${[['none','Flat'],['down_left','Rises to the right'],['down_right','Rises to the left'],['continue','Follow neighbouring slope']].map(([value,label])=>`<option value="${value}" ${(p.slopeRun!=null?'continue':p.slope??'none')===value?'selected':''}>${label}</option>`).join('')}</select></label>${sloped?field('lowHeight','Low end height',p.lowHeight):''}<label class="ws-align"><input type="checkbox" data-ws-align ${aligned?'checked':''}>Keep tops aligned</label>${!p.kind||p.kind==='cabinet'?`<label class="ws-inside"><span>Inside shelves <small>${p.shelves==null?'typical':'confirmed'}</small></span><input type="number" min="0" max="12" step="1" data-ws-shelves aria-label="${esc(p.label)} inside shelves" value="${p.shelves??''}" placeholder="Typical"></label>`:''}<div class="ws-fronts"><h3>Fronts</h3><label><span>Count</span><input type="number" min="1" max="12" step="1" data-ws-count aria-label="${esc(p.label)} front count" value="${p.stack?.length??p.fronts?.count??1}"></label>${(p.stack??Array.from({length:Math.min(p.fronts?.count??1,12)},()=>({kind:({'pull-outs':'pull-out',drawers:'drawer',doors:'door',open:'open',panel:'panel'})[p.fronts?.kind]??'panel',height:null}))).map((f,i)=>`<label><span>Front ${i+1}${i===0?' · top':''}</span><select data-ws-front="${i}" aria-label="${esc(p.label)} front ${i+1} type">${Object.entries(kinds).map(([value,label])=>`<option value="${value}" ${f.kind===value?'selected':''}>${label}</option>`).join('')}</select>${i>0?`<input type="number" min="0.01" step="any" data-ws-front-height="${i}" aria-label="${esc(p.label)} front ${i+1} height" value="${round(f.height)}" placeholder="Height · auto">`:''}</label>`).join('')}</div>`;
 }
 function update(next,fields=true){unit=next.overall.unit;model=aligned?connectLayoutTops(next):fillSlopeHeights(next);draw();if(fields)inspector();$('[data-ws-status]').textContent=`${model.parts[selected].label} · ${round(model.parts[selected].width)||'?'} × ${round(model.parts[selected].height)||'?'} × ${round(model.parts[selected].depth)||'?'} ${unit}`;}
 // Every size a drag needs, filled from the drawing; front splits become explicit heights so they can move.
 function baseline(kind,index){const geo=layoutGeometry(model),mm=UNIT_MM[unit];return {...structuredClone(model),parts:model.parts.map((p,i)=>{const it=geo.items.find(it=>it.i===i),next={...structuredClone(p),width:p.width??it.bw/mm,height:p.height??Math.max(it.hl,it.hr)/mm,...(kind==='depth'&&i===index?{depth:p.depth??it.depth/mm}:{}),...(p.slope&&p.slope!=='none'?{lowHeight:p.lowHeight??Math.min(it.hl,it.hr)/mm}:{})};
  if(kind==='front'&&i===index){if(!p.stack?.length){const n=p.fronts.count,low=Math.min(it.hl,it.hr)/mm;next.stack=Array.from({length:n},(_,k)=>({kind:p.fronts.kind==='drawers'?'drawer':'panel',height:k?low/n:null}));}else{const regions=stackRegions(it);next.stack=next.stack.map((f,k)=>{const r=regions.find(r=>r.index===k);return {...f,height:k&&r?.y1!=null?(r.y1-r.y0)/mm:f.height};});}}
  return next;})};}
 function stop(e,cancel=false){delete stage.dataset.dragging;if(panning){if(cancel){pan=panning.start;camera=panning.camera;}else if(!moved&&panning.part)selected=Number(panning.part.dataset.mlPart);if(stage.hasPointerCapture(panning.pointer))stage.releasePointerCapture(panning.pointer);const tapped=!cancel&&!moved&&panning.part;panning=null;draw();if(tapped)inspector();return;}if(!drag)return;const d=drag;if(frame){cancelAnimationFrame(frame);frame=0;applyDrag();}drag=null;if(stage.hasPointerCapture(d.pointer))stage.releasePointerCapture(d.pointer);if(cancel)model=d.before;else{history.push({model:d.before,aligned});if(history.length>40)history.shift();$('[data-ws-undo]').disabled=false;}draw();inspector();}
 // The pointer's movement along the handle's on-screen direction, in model units.
 function applyDrag(){frame=0;if(!drag)return;const d=drag,dx=d.point.x-d.start.x,dy=d.point.y-d.start.y;
  update(dragLayout(d.base,{kind:d.kind,index:d.index,front:d.front,delta:(dx*d.vx+dy*d.vy)/(d.vx*d.vx+d.vy*d.vy)/UNIT_MM[unit]}),false);
 }
 const turn=(dAngle,dTilt)=>{camera=setView({angle:camera.angle+dAngle,tilt:camera.tilt+dTilt});if(!frame)frame=requestAnimationFrame(()=>{frame=0;draw();});};
 const zoomTo=z=>{zoom=Math.max(.5,Math.min(3,z));$('[data-ws-fit]').textContent=`${Math.round(zoom*100)}%`;canvas.querySelector('svg').style.transform=`translate(${pan.x}px,${pan.y}px) scale(${zoom})`;};
 // Off a handle: in 3D, press anywhere (the model too) and move to turn it; in front view, move to pan. A press without movement still selects.
 stage.addEventListener('pointerdown',e=>{if(picking||e.target.closest('.ws-3d,.ws-3d-tools'))return;const handle=e.target.closest('[data-ml-drag]');moved=false;if(!handle){if(!saving&&e.button===0&&!e.target.closest('button,input,label,select')&&(e.target===stage||e.target.closest('.ws-canvas'))){panning={pointer:e.pointerId,x:e.clientX,y:e.clientY,start:{...pan},camera:{...camera},rotate:view==='preview'&&!e.shiftKey,part:e.target.closest('[data-ml-part]')};stage.setPointerCapture(e.pointerId);stage.dataset.dragging=panning.rotate?'turn':'pan';e.preventDefault();}return;}if(e.button!==0||saving)return;const matrix=handle.ownerSVGElement.getScreenCTM().inverse(),point=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix);selected=Number(handle.dataset.index);drag={pointer:e.pointerId,box:handle.ownerSVGElement.getAttribute('viewBox'),matrix,start:point,point,kind:handle.dataset.mlDrag,index:selected,front:handle.dataset.front==null?undefined:Number(handle.dataset.front),vx:Number(handle.dataset.vx),vy:Number(handle.dataset.vy),base:baseline(handle.dataset.mlDrag,selected),frame:(({frameW,frameH,maxDepth})=>({frameW,frameH,maxDepth}))(layoutGeometry(model)),before:structuredClone(model)};stage.setPointerCapture(e.pointerId);e.preventDefault();});
 stage.addEventListener('pointermove',e=>{if(picking&&!panning&&!drag&&view!=='preview'){const piece=e.target.closest('[data-ml-part]'),next=piece?Number(piece.dataset.mlPart):-1;if(next!==hover2d){hover2d=next;for(const el of canvas.querySelectorAll('[data-ml-part]'))el.classList.toggle('ws-pick-hover',Number(el.dataset.mlPart)===hover2d);}}if(panning&&e.pointerId===panning.pointer){const dx=e.clientX-panning.x,dy=e.clientY-panning.y;if(Math.hypot(dx,dy)>3)moved=true;if(!moved)return;if(panning.rotate){camera={...panning.camera};turn(dx*.35,dy*.0025);return;}pan={x:panning.start.x+dx,y:panning.start.y+dy};canvas.querySelector('svg').style.transform=`translate(${pan.x}px,${pan.y}px) scale(${zoom})`;return;}if(!drag||e.pointerId!==drag.pointer)return;drag.point=new DOMPoint(e.clientX,e.clientY).matrixTransform(drag.matrix);if(!frame)frame=requestAnimationFrame(applyDrag);});
 stage.addEventListener('pointerup',stop);
 stage.addEventListener('wheel',e=>{if(e.target.closest('.ws-inspector,.ws-3d,.ws-prompt'))return;e.preventDefault();if(e.ctrlKey){zoomTo(zoom*Math.exp(-e.deltaY*.01));return;}if(view==='preview'){turn(-e.deltaX*.25,e.deltaY*.0018);return;}pan={x:pan.x-e.deltaX,y:pan.y-e.deltaY};canvas.querySelector('svg').style.transform=`translate(${pan.x}px,${pan.y}px) scale(${zoom})`;},{passive:false});stage.addEventListener('pointercancel',e=>stop(e,true));
 dialog.addEventListener('click',async e=>{
  if(e.target.closest('[data-ws-cancel]')){if(!asking)close(false);return;}
  if(e.target.closest('[data-ws-done]')){if(saving||asking)return;const invalid=[...dialog.querySelectorAll('input[type=number]')].find(input=>!input.checkValidity());if(invalid){invalid.reportValidity();return;}const problem=model.parts.find(p=>(p.slope&&p.slope!=='none'&&p.lowHeight!=null&&p.height!=null&&p.lowHeight>=p.height)||(p.stack&&p.height!=null&&p.stack.slice(1).reduce((n,f)=>n+(f.height??0),0)>=(p.lowHeight??p.height)));if(problem){$('.ws-error').textContent=problem.label+': check the low-end height and front heights before saving.';return;}try{saving=true;for(const control of dialog.querySelectorAll('button,input,select'))control.disabled=true;await onSave(structuredClone(model));close(true);}catch(error){$('.ws-error').textContent=error.message;}finally{saving=false;if(dialog.isConnected){for(const control of dialog.querySelectorAll('button,input,select'))control.disabled=false;$('[data-ws-undo]').disabled=!history.length;}}return;}
  const undo=e.target.closest('[data-ws-undo]');if(undo){if(history.length){const previous=history.pop();aligned=previous.aligned;model=previous.model;update(model);undo.disabled=!history.length;}return;}
  const pick=e.target.closest('[data-ws-pick]');if(pick){setPicking(!picking);return;}
  const toggle=e.target.closest('[data-ws-advanced]');if(toggle){advanced=!advanced;toggle.setAttribute('aria-expanded',String(advanced));$('.ws-main').dataset.advanced=String(advanced);$('.ws-inspector').inert=!advanced;try{localStorage.setItem('workshop-advanced',advanced?'1':'0');}catch{}return;}
  const viewButton=e.target.closest('[data-ws-view]');if(viewButton){view=viewButton.dataset.wsView;if(view==='preview')camera=setView(VIEW_DEFAULT);canvas.dataset.view=view;stage.dataset.view=view;for(const b of dialog.querySelectorAll('[data-ws-view]'))b.setAttribute('aria-pressed',String(b===viewButton));$('[data-ws-status]').textContent=statusLine();draw();return;}
  const share=e.target.closest('[data-ws-share]');if(share){
   const snapshot=JSON.stringify({layout:model});
   if(share.dataset.snapshot!==snapshot||!share.dataset.link){
    share.disabled=true;share.textContent='Creating link…';
    try{await prepareShare();showShare('Link ready. Click Copy client link to copy it.');}
    catch(error){showShare(error.message);}
    finally{share.disabled=false;share.textContent='Copy client link';}return;
   }
   // The URL is already ready. Both clipboard paths begin in this click, without a network await.
   const input=showShare(''),link=share.dataset.link;
   input.focus();input.select();input.setSelectionRange(0,link.length);
   let copied=false;
   // Explicitly supply the URL to the copy event, including inside the modal dialog.
   const supply=event=>{if(event.clipboardData){event.clipboardData.setData('text/plain',link);event.preventDefault();}};
   input.addEventListener('copy',supply);
   try{copied=document.execCommand('copy');}catch{}
   input.removeEventListener('copy',supply);
   if(!copied){try{await navigator.clipboard.writeText(link);copied=true;}catch{}}
   showShare(copied?'Client link copied.':'Copy was blocked. The link is selected: press ⌘C (Mac) or Ctrl+C to copy it.');
   share.textContent=copied?'Link copied':'Copy client link';return;
  }
  const xray=e.target.closest('[data-ws-xray]');if(xray&&scene){xray.setAttribute('aria-pressed',String(scene.toggleXray()));return;}
  const zoomButton=e.target.closest('[data-ws-zoom]');if(view==='preview'&&scene&&(zoomButton||e.target.closest('[data-ws-fit]'))){if(zoomButton)scene.zoomBy(Number(zoomButton.dataset.wsZoom)>0?.8:1.25);else scene.view('reset');return;}
  if(zoomButton||e.target.closest('[data-ws-fit]')){if(zoomButton)zoomTo(zoom+Number(zoomButton.dataset.wsZoom)*.2);else{pan={x:0,y:0};camera=setView(VIEW_DEFAULT);zoomTo(1);}draw();return;}
  const piece=e.target.closest('[data-ml-part]');if(piece){if(moved){moved=false;return;}selected=Number(piece.dataset.mlPart);draw();inspector();if(picking){const note=togglePin(model.parts[selected]?.label);if(note)$('[data-ws-status]').textContent=note;}}
 });
 dialog.addEventListener('input',e=>{
  if(e.target.matches('[data-ws-front-height]')){const value=e.target.value===''?null:Number(e.target.value);if(value!==null&&(!Number.isFinite(value)||value<=0))return;remember();const next=structuredClone(model),p=next.parts[selected],count=p.stack?.length??p.fronts?.count??1;p.stack=Array.from({length:count},(_,i)=>p.stack?.[i]??{kind:({drawers:'drawer',doors:'door','pull-outs':'pull-out',open:'open',panel:'panel'})[p.fronts?.kind]??'panel',height:null});p.stack[Number(e.target.dataset.wsFrontHeight)].height=value;update(next,false);return;}
  if(e.target.matches('[data-ws-shelves]')){const raw=e.target.value,value=raw===''?null:Number(raw);if(value!==null&&(!Number.isInteger(value)||value<0||value>12))return;remember();const next=structuredClone(model);if(value==null)delete next.parts[selected].shelves;else next.parts[selected].shelves=value;e.target.previousElementSibling.querySelector('small').textContent=value==null?'typical':'confirmed';update(next,false);return;}
  if(!e.target.matches('input[data-ws-field]'))return;
  const value=e.target.value===''?null:Number(e.target.value);if(value!==null&&(!Number.isFinite(value)||value<=0))return;
  remember();let next=structuredClone(model);const p=next.parts[selected],key=e.target.dataset.wsField;if(['height','lowHeight'].includes(key)&&value!=null&&p.slope&&p.slope!=='none'&&p[key]!=null){next=dragLayout(baseline(),{kind:key==='height'?'height':'low',index:selected,delta:value-p[key]});update(next,false);return;}p[key]=value;
  if(['width','height','depth'].includes(key))syncOverall(next,key);
  update(next,false);
 });
 dialog.addEventListener('change',e=>{
  if(e.target.matches('[data-ws-stair-shape],[data-ws-stair-lower]')){
   const p0=model.parts[selected];if(p0.construct?.template!=='stair')return;
   const lowerEdit=e.target.matches('[data-ws-stair-lower]'),value=e.target.value;
   if(lowerEdit&&value!==''&&(!Number.isInteger(Number(value))||Number(value)<1||Number(value)>=p0.construct.risers))return;
   remember();const next=structuredClone(model),q=next.parts[selected],was=q.construct.shape??'straight';
   if(lowerEdit){if(value==='')delete q.construct.lowerRisers;else q.construct.lowerRisers=Number(value);}
   else{q.construct.shape=value;if(value==='straight')delete q.construct.lowerRisers;}
   q.construct.shapeConfirmed=true;
   if((q.construct.shape??'straight')!==was){q.width=null;q.depth=null;next.overall={...next.overall,width:null,depth:null};}
   update(next);return;
  }
  if(e.target.matches('[data-ws-unit]')){remember();const to=e.target.value,ratio=UNIT_MM[unit]/UNIT_MM[to],next=structuredClone(model);for(const p of [next.overall,...next.parts]){for(const key of ['width','height','depth','lowHeight','slopeRun','x','y','z','spacing'])if(p[key]!=null)p[key]=Math.round(p[key]*ratio*10000)/10000;if(p.place)for(const r of p.place)if(r.gap!=null)r.gap=Math.round(r.gap*ratio*10000)/10000;p.unit=to;if(p.stack)for(const f of p.stack)if(f.height!=null)f.height=Math.round(f.height*ratio*10000)/10000;}update(next);$('.ws-design-note').textContent='Design sizes · '+unit;return;}
  if(e.target.matches('[data-ws-select]')){selected=Number(e.target.value);draw();inspector();return;}
  if(e.target.matches('input[data-ws-field],[data-ws-front-height],[data-ws-shelves]'))return;
  if(e.target.matches('[data-ws-align]')){remember();aligned=e.target.checked;update(model);return;}
  if(e.target.matches('[data-ws-field="slope"]')){remember();const next=structuredClone(model);next.parts[selected].slope=e.target.value;if(e.target.value==='none')aligned=false;delete next.parts[selected].slopeRun;if(e.target.value==='none')delete next.parts[selected].lowHeight;update(next);return;}
  if(e.target.matches('[data-ws-front],[data-ws-count]')){
   const count=e.target.matches('[data-ws-count]')?Number(e.target.value):Number($('[data-ws-count]').value);if(!Number.isInteger(count)||count<1||count>12)return;
   remember();const next=structuredClone(model),p=next.parts[selected];p.stack=Array.from({length:count},(_,i)=>p.stack?.[i]??{kind:({'pull-outs':'pull-out',drawers:'drawer',doors:'door',open:'open',panel:'panel'})[p.fronts?.kind]??'panel',height:null});if(e.target.matches('[data-ws-front]'))p.stack[Number(e.target.dataset.wsFront)].kind=e.target.value;
   const same=p.stack.every(f=>f.kind===p.stack[0].kind);p.fronts={kind:same?({'pull-out':'pull-outs',drawer:'drawers',door:'doors',open:'open',panel:'panel'})[p.stack[0].kind]:'pull-outs',count};update(next);
  }
 });
 dialog.addEventListener('keydown',e=>{const handle=e.target.closest('[data-ml-drag]');if(handle&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();remember();selected=Number(handle.dataset.index);const [ax,ay]={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key],along=ax*Number(handle.dataset.vx)+ay*Number(handle.dataset.vy),kind=handle.dataset.mlDrag,front=handle.dataset.front;if(Math.abs(along)<1e-6)return;const delta=Math.sign(along)*(e.shiftKey?10:1);update(dragLayout(baseline(kind,selected),{kind,index:selected,front:front==null?undefined:Number(front),delta}));canvas.querySelector(`[data-ml-drag="${kind}"][data-index="${selected}"]${front==null?'':`[data-front="${front}"]`}`)?.focus();return;}if((e.metaKey||e.ctrlKey)&&e.key==='z'&&!e.target.matches('input,select,textarea')){e.preventDefault();$('[data-ws-undo]').click();}const piece=e.target.closest('[data-ml-part]');if(piece&&['Enter',' '].includes(e.key)){e.preventDefault();piece.dispatchEvent(new MouseEvent('click',{bubbles:true}));}});
 dialog.addEventListener('cancel',e=>{e.preventDefault();if(picking){setPicking(false);return;}if(!saving&&!asking)close(false);});
 // The change box floats in the drawing. Select names a piece; a photo shows the look. The price waits until Done.
 let chips=[],askPhotos=[],askText='',asking=false;
 function photoViews(){return askPhotos.map((photo,i)=>({url:`data:${photo.mediaType};base64,${photo.data}`,name:photo.name||`Photo ${i+1}`}));}
 function paintPrompt(){promptApi?.set({value:askText,chips,photos:photoViews(),busy:asking||saving});}
 function statusLine(){if(picking)return 'Drag to spin. Hold a selected piece and drag to move just that piece. Click a part to add it.';return view==='preview'?(no3d?'Drag or swipe with two fingers to turn. Pinch to zoom.':STATUS_3D):'Drag a handle to reshape. Press Select, then click a part.';}
 function setPicking(on){picking=on;stage.dataset.picking=on?'true':'false';$('[data-ws-pick]').setAttribute('aria-pressed',String(on));if(!on){hover2d=-1;canvas.querySelector('.ws-pick-hover')?.classList.remove('ws-pick-hover');}scene?.setPicking(on);if(on)syncPicked();$('[data-ws-status]').textContent=statusLine();}
 function togglePin(label){if(asking||!label)return '';if(chips.includes(label)){chips=chips.filter(l=>l!==label);paintPrompt();syncPicked();return `${label} removed from this change.`;}if(chips.length>=8){showAsk('You can name up to 8 pieces in one change.',true);return '';}chips=[...chips,label];paintPrompt();syncPicked();return `${label} added to this change.`;}
 function syncPicked(){scene?.setPicked(chips);for(const el of canvas.querySelectorAll('[data-ml-part]')){const label=model.parts[Number(el.dataset.mlPart)]?.label;el.classList.toggle('ws-picked',chips.some(chip=>chip===label||chip.startsWith(`${label} · `)));}}
 function showAsk(text,kept){promptApi?.set({reply:text||'',kept:Boolean(kept)});}
 promptApi=mountWorkshopPrompt($('[data-ws-prompt]'));
 promptApi.on('change',value=>{askText=value;paintPrompt();});
 promptApi.on('removeChip',index=>{chips=chips.filter((_,i)=>i!==index);paintPrompt();syncPicked();});
 promptApi.on('removePhoto',index=>{askPhotos.splice(index,1);paintPrompt();});
 async function addPhotos(files){
  if(!files.length||asking)return;
  const remaining=3-askPhotos.length;
  if(files.length>remaining)showAsk('You can attach up to 3 photos.',true);
  for(const file of files.slice(0,remaining)){try{askPhotos.push(await preparePhoto(file));}catch(error){showAsk(error.message||'Could not read this photo. Try JPEG or PNG.',true);}}
  paintPrompt();
 }
 promptApi.on('files',addPhotos);
 $('[data-ws-prompt]').addEventListener('change',event=>{
  const input=event.target.closest?.('[data-ws-ask-file]')||(event.target.matches?.('[data-ws-ask-file]')?event.target:null);
  if(!input)return;
  const files=[...input.files];
  input.value='';
  addPhotos(files);
 });
 promptApi.on('submit',async()=>{
  if(asking||saving)return;
  const text=askText.trim()||(askPhotos.length?'Add the piece shown in the photo.':'');
  if(!text||!chatId){if(!chatId)showAsk('Open this drawing from the project to apply a change.',true);return;}
  asking=true;paintPrompt();showAsk('');$('[data-ws-status]').textContent='Updating the drawing…';
  const named=[...chips];
  try{
   const response=await fetch(`/api/chats/${chatId}/layout-edit`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({layout:model,text,selected:named,photos:askPhotos})});
   const result=await response.json().catch(()=>({}));
   if(!response.ok)throw Error(result.error||'I couldn’t apply that, so I kept the drawing as it was.');
   if(result.changed&&result.layout){
    remember();
    const next=inUnit(result.layout,unit);
    selected=Math.min(selected,next.parts.length-1);
    chips=named.filter(label=>next.parts.some(p=>p.label===label.split(' · ')[0]));
    askPhotos=[];askText='';
    update(next);
   }else $('[data-ws-status]').textContent=statusLine();
  }catch(error){$('[data-ws-status]').textContent=statusLine();}
  finally{asking=false;paintPrompt();promptApi?.focus();}
 });
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 function close(saved){if(!dialog.isConnected)return;dialog.style.pointerEvents='none';promptApi?.unmount();scene?.dispose();scene=null;if(frame)cancelAnimationFrame(frame);const finish=()=>{dialog.close();dialog.remove();document.body.classList.remove('workshop-open');document.querySelector('#thread [data-workshop-edit]')?.focus({preventScroll:true});};if(!reduced){const motion=dialog.animate([{opacity:1},{opacity:0}],{duration:140,easing:'ease-out'});motion.finished.then(finish,finish);}else finish();}
 inspector();
 const reveal=()=>{dialog.showModal();draw();document.body.classList.add('workshop-open');$('[data-ws-done]').focus({preventScroll:true});};
 if(!reduced&&document.startViewTransition){if(source)source.style.viewTransitionName='workshop-drawing';const transition=document.startViewTransition(()=>{if(source)source.style.viewTransitionName='';canvas.style.viewTransitionName='workshop-drawing';reveal();});const cleanup=()=>{canvas.style.viewTransitionName='';if(source)source.style.viewTransitionName='';dialog.dataset.ready='true';};transition.finished.then(cleanup,cleanup);}
 else{reveal();if(!reduced){const motion=dialog.animate([{opacity:0,transform:'translateY(16px) scale(.985)'},{opacity:1,transform:'none'}],{duration:380,easing:'cubic-bezier(.16,1,.3,1)'});motion.finished.then(()=>dialog.dataset.ready='true',()=>dialog.dataset.ready='true');}else dialog.dataset.ready='true';}
 $('[data-ws-done]').focus({preventScroll:true});
}
