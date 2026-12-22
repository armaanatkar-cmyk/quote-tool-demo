import {layoutGeometry,stackRegions,previewView,num} from './measured-layout.js';
const status=document.querySelector('#status'),host=document.querySelector('.ws-3d'),toolbar=document.querySelector('.ws-3d-tools');
async function load(){
 try{
  const token=location.hash.slice(1);
  if(!/^[a-f0-9]{48}$/.test(token))throw Error('This design link is unavailable. Ask for a new link.');
  const response=await fetch(`/api/design-shares/${token}`,{credentials:'omit'});
  if(!response.ok)throw Error(response.status===404?'This design link is unavailable. Ask for a new link.':'Could not load this design. Please refresh to try again.');
  const {layout}=await response.json();document.querySelector('#title').textContent=layout.title;document.title=`${layout.title} · Design preview`;
  for(const key of ['width','height','depth']){
   const cell=document.querySelector(`[data-dimension="${key}"]`),value=layout.overall[key];
   cell.textContent=value==null?'Not set':num(value);
   if(value!=null){const unit=document.createElement('span');unit.textContent=layout.overall.unit;cell.append(unit);}
  }
  document.querySelector('.client-measurements').hidden=false;
  const {mountScene}=await import('/scene3d.js');
  const scene=mountScene(host,{layout,geometryOf:layoutGeometry,stackRegions,reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches});
  if(!scene){host.hidden=true;const flat=document.querySelector('.ws-canvas');flat.hidden=false;flat.innerHTML=previewView(layout).svg;status.textContent='Static preview · interactive 3D needs a browser with WebGL enabled.';return;}
  const options=new URLSearchParams(location.search);
  if(options.get('open')==='1'){scene.openAll(true);const button=toolbar.querySelector('[data-open]');button.setAttribute('aria-pressed','true');button.textContent='Close all';}
  if(options.get('camera')==='front')scene.view('front',false);
  const zoom=Number(options.get('zoom'));if(zoom>=1&&zoom<=2)scene.zoomBy(1/zoom);
  if(options.get('xray')==='1'){scene.toggleXray(true);toolbar.querySelector('[data-xray]').setAttribute('aria-pressed','true');}
  toolbar.hidden=false;
  const touch=matchMedia('(pointer: coarse)').matches;
  status.textContent=touch?'Drag to turn · pinch to zoom · tap a front to open':'Drag to turn · scroll to zoom · click a front to open';
  toolbar.addEventListener('click',event=>{
   const button=event.target.closest('button');if(!button)return;
   if(button.dataset.camera){scene.view(button.dataset.camera);for(const view of toolbar.querySelectorAll('[data-camera]'))view.setAttribute('aria-pressed',String(view===button));}
   if(button.hasAttribute('data-open')){const open=button.getAttribute('aria-pressed')!=='true';scene.openAll(open);button.setAttribute('aria-pressed',String(open));button.textContent=open?'Close all':'Open all';}
   if(button.hasAttribute('data-xray'))button.setAttribute('aria-pressed',String(scene.toggleXray()));
  });
  window.addEventListener('pagehide',()=>scene.dispose(),{once:true});
 }catch(error){status.textContent=error.message;}
}
load();
