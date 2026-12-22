import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
async function sketch(page,name='dimension-sketch-test.webp'){
 await page.goto('/quotes.html');await page.locator('#photo-input').setInputFiles({name,mimeType:'image/webp',buffer:await readFile('public/brand/accent-wall.webp')});await page.getByRole('button',{name:'Send message'}).click();await expect(page.locator('[data-workshop-edit]')).toBeVisible();
}
async function edit(page,advanced=true){await page.getByRole('button',{name:'Edit',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Workshop',exact:true});await expect(dialog).toHaveAttribute('data-ready','true');const toggle=dialog.getByRole('button',{name:'Advanced',exact:true});if(advanced&&await toggle.getAttribute('aria-expanded')==='false'){await toggle.click();await expect.poll(async()=>Math.round((await dialog.locator('.ws-inspector').boundingBox()).width)).toBe(page.viewportSize().width>700?300:page.viewportSize().width);}return dialog;}
async function drag(page,handle,dx,dy){const box=await handle.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+dx,box.y+box.height/2+dy,{steps:6});await page.mouse.up();}

test('chat preview is quiet; workshop edits save through explicit design confirmation',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await sketch(page);
 await expect(page.locator('#thread [data-ml-drag]')).toHaveCount(0);await expect(page.locator('#thread [data-ml-view]')).toHaveCount(0);await expect(page.getByRole('button',{name:'Connect tops',exact:true})).toHaveCount(0);await expect(page.getByText(/Drag the dots|Drag to design/)).toHaveCount(0);
 const dialog=await edit(page);await expect(dialog.locator('.ws-stage')).toHaveCSS('background-size','100px 100px, 100px 100px, 20px 20px, 20px 20px');
 await dialog.getByLabel('Selected piece',{exact:true}).selectOption('2');await dialog.getByLabel('Tall cabinet depth',{exact:true}).fill('22.8');
 const sent=page.waitForRequest(r=>r.url().endsWith('/messages')&&r.method()==='POST');await dialog.getByRole('button',{name:'Done',exact:true}).click();const data=(await sent).postDataJSON();expect(data.layoutEdits.parts[2].depth).toBe(22.8);expect(data.layoutConfirmation).toMatch(/^[a-f0-9]{24}$/);expect(data.generateQuote).toBe(false);await expect(dialog).toHaveCount(0);await expect(page.getByRole('button',{name:'Generate quote',exact:true})).toBeVisible();expect(errors).toEqual([]);
});

test('cancel and Escape discard edits and restore focus; double Edit opens one workshop',async({page})=>{
 await sketch(page);const dialog=await edit(page);await dialog.getByLabel('Left two-drawer section width',{exact:true}).fill('46');await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await expect(dialog).toHaveCount(0);await expect(page.getByRole('button',{name:'Edit',exact:true})).toBeFocused();
 await edit(page);await expect(dialog.getByLabel('Left two-drawer section width',{exact:true})).toHaveValue('30');await dialog.press('Escape');await expect(dialog).toHaveCount(0);await page.locator('[data-workshop-edit]').evaluate(el=>{el.click();el.click();});await expect(page.locator('.workshop')).toHaveCount(1);
});

test('dragging a divider compensates its neighbour, undo restores it, and keyboard resizing works',async({page})=>{
 await sketch(page);const dialog=await edit(page);let calls=0;page.on('request',r=>{if(r.url().endsWith('/messages')&&r.method()==='POST')calls++;});
 await drag(page,dialog.locator('[data-ml-drag="divider"]').first(),35,0);
 const left=Number(await dialog.getByLabel('Left two-drawer section width',{exact:true}).inputValue());expect(left).toBeGreaterThan(30);await dialog.getByLabel('Selected piece',{exact:true}).selectOption('1');const middle=Number(await dialog.getByLabel('Middle three-drawer section width',{exact:true}).inputValue());expect(left+middle).toBeCloseTo(60,5);
 await dialog.getByRole('button',{name:'Undo edit',exact:true}).click();await expect(dialog.getByLabel('Middle three-drawer section width',{exact:true})).toHaveValue('30');
 const handle=dialog.locator('[data-ml-drag="divider"]').first();await handle.focus();await handle.press('ArrowRight');await dialog.getByLabel('Selected piece',{exact:true}).selectOption('0');await expect(dialog.getByLabel('Left two-drawer section width',{exact:true})).toHaveValue('31');expect(calls).toBe(0);
});

test('without WebGL, the flat 3D drawing still turns, and its depth handle changes depth without AI',async({page})=>{
 await page.addInitScript(()=>{const get=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...rest){return /webgl/.test(type)?null:get.call(this,type,...rest);};});
 await sketch(page);const dialog=await edit(page);await dialog.getByLabel('Selected piece',{exact:true}).selectOption('0');await dialog.getByRole('button',{name:'3D',exact:true}).click();
 const part=()=>dialog.locator('.ml-v-preview [data-ml-part="0"]').getAttribute('points');let before=await part();
 const box=await dialog.locator('.ws-canvas').boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.wheel(-120,0);await expect.poll(part).not.toBe(before);
 before=await part();const face=await dialog.locator('.ml-v-preview [data-ml-part="1"]').boundingBox();await page.mouse.move(face.x+face.width/2,face.y+face.height/2);await page.mouse.down();await page.mouse.move(face.x+face.width/2+80,face.y+face.height/2+30,{steps:5});await page.mouse.up();await expect.poll(part).not.toBe(before);
 await drag(page,dialog.locator('[data-ml-drag="depth"][data-index="0"]'),25,-10);expect(Number(await dialog.getByLabel('Left two-drawer section depth',{exact:true}).inputValue())).toBeGreaterThan(20.2);
 await dialog.getByRole('button',{name:'Zoom in',exact:true}).click();await expect(dialog.getByRole('button',{name:'Fit drawing',exact:true})).toHaveText('120%');await dialog.getByRole('button',{name:'Fit drawing',exact:true}).click();await expect(dialog.getByRole('button',{name:'Fit drawing',exact:true})).toHaveText('100%');
});

test('advanced panel stays hidden until toggled and front splits drag in the front view',async({page})=>{
 await sketch(page);const dialog=await edit(page,false);const toggle=dialog.getByRole('button',{name:'Advanced',exact:true});
 await expect(toggle).toHaveAttribute('aria-expanded','false');await expect(dialog.locator('.ws-inspector')).toHaveJSProperty('inert',true);
 await toggle.click();await expect(toggle).toHaveAttribute('aria-expanded','true');await expect(dialog.getByLabel('Left two-drawer section width',{exact:true})).toBeVisible();
 await expect.poll(async()=>Math.round((await dialog.locator('.ws-inspector').boundingBox()).width)).toBe(300);const split=dialog.locator('[data-ml-drag="front"][data-index="1"]').first();await expect(split).toBeVisible();await drag(page,split,0,-25);
 await dialog.getByLabel('Selected piece',{exact:true}).selectOption('1');expect(Number(await dialog.getByLabel('Middle three-drawer section front 3 height',{exact:true}).inputValue())).toBeGreaterThan(0);
 await toggle.click();await expect(dialog.locator('.ws-inspector')).toHaveJSProperty('inert',true);
});

test('aligned tops, individual fronts, and unit conversions stay in the saved model',async({page})=>{
 await sketch(page);const dialog=await edit(page);await dialog.getByLabel('Keep tops aligned',{exact:true}).check();await dialog.getByRole('button',{name:'Undo edit',exact:true}).click();await expect(dialog.getByLabel('Keep tops aligned',{exact:true})).not.toBeChecked();
 await dialog.getByLabel('Left two-drawer section front 1 type',{exact:true}).selectOption('pull-out');await dialog.getByLabel('Left two-drawer section front 2 height',{exact:true}).fill('12');await dialog.getByLabel('Measurement units',{exact:true}).selectOption('cm');await expect(dialog.getByLabel('Left two-drawer section width',{exact:true})).toHaveValue('76.2');await expect(dialog.getByLabel('Left two-drawer section front 2 height',{exact:true})).toHaveValue('30.48');
 const sent=page.waitForRequest(r=>r.url().endsWith('/messages')&&r.method()==='POST');await dialog.getByRole('button',{name:'Done',exact:true}).click();const data=(await sent).postDataJSON();expect(data.layoutEdits.unit).toBe('cm');expect(data.layoutEdits.parts[0].stack).toEqual([{kind:'pull-out',height:null},{kind:'drawer',height:30.48}]);
});

test('workshop fits desktop and phone, keeps unknown sizes visible, and respects reduced motion',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.emulateMedia({reducedMotion:'reduce'});await sketch(page);const dialog=await edit(page);
 await page.screenshot({path:'.context/workshop-desktop.png',animations:'disabled'});await page.setViewportSize({width:390,height:844});await expect(dialog).toHaveJSProperty('scrollWidth',390);await expect(dialog.getByRole('button',{name:'Done',exact:true})).toBeVisible();await page.screenshot({path:'.context/workshop-mobile.png',animations:'disabled'});
 await dialog.getByLabel('Selected piece',{exact:true}).selectOption('2');await expect(dialog.getByLabel('Tall cabinet depth',{exact:true})).toHaveValue('');await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await expect(dialog).toHaveCount(0);expect(errors).toEqual([]);
});

test('reference upload and clearer sketch remain available before editing',async({page})=>{
 await page.goto('/quotes.html');await page.locator('#photo-input').setInputFiles({name:'reference.webp',mimeType:'image/webp',buffer:await readFile('public/brand/accent-wall.webp')});await page.getByRole('button',{name:'Send message'}).click();const zone=page.getByRole('button',{name:/Have a sketch with measurements/});await expect(zone).toBeVisible();const chooser=page.waitForEvent('filechooser');await zone.click();await(await chooser).setFiles({name:'plan.webp',mimeType:'image/webp',buffer:await readFile('public/brand/accent-wall.webp')});await expect(page.locator('[data-workshop-edit]')).toBeVisible();await edit(page);
});

test('questions after Done sit under the project sketch, which stays put when more questions or answers arrive',async({page})=>{
 await sketch(page,'dimension-sketch-questions.webp');
 const top=async()=>page.locator('.measured-layout').evaluate(el=>{let box=el.parentElement;while(box&&!(/(auto|scroll)/.test(getComputedStyle(box).overflowY)&&box.scrollHeight>box.clientHeight))box=box.parentElement;const root=box??document.scrollingElement;return Math.round(el.getBoundingClientRect().top-(box?box.getBoundingClientRect().top:0)+root.scrollTop);});
 await page.waitForTimeout(800);const before=await top();
 for(const round of [1,2]){
  const dialog=await edit(page);await dialog.getByLabel('Selected piece',{exact:true}).selectOption('0');await dialog.getByLabel('Left two-drawer section width',{exact:true}).fill(String(30+round));
  await dialog.getByRole('button',{name:'Done',exact:true}).click();await expect(dialog).toHaveCount(0);await expect(page.getByText('How many drawers inside each box?')).toHaveCount(1);
 }
 // One sketch and one round of questions in the whole chat; the sketch never moved and the question follows it.
 await expect(page.locator('.measured-layout')).toHaveCount(1);expect(await top()).toBe(before);
 await expect(page.getByText('I’ve updated the design in the workshop')).toHaveCount(0);
 const sketchBox=await page.locator('.measured-layout').boundingBox(),questionBox=await page.getByText('How many drawers inside each box?').boundingBox();
 expect(questionBox.y).toBeGreaterThan(sketchBox.y+sketchBox.height-1);
 // Answering a question adds the answer and the next message below; the sketch is not redrawn further down.
 await page.locator('#prompt').fill('Two drawers');await page.getByRole('button',{name:'Send message'}).click();await expect(page.getByText('Two drawers',{exact:true})).toBeVisible();
 await expect(page.locator('.measured-layout')).toHaveCount(1);expect(await top()).toBe(before);
});
