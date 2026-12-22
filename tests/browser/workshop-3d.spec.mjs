import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
// The workshop's real 3D view: spin from any angle, open doors and drawers, look inside, confirm shelves.
async function open3d(page,name='dimension-sketch-test.webp'){
 await page.goto('/quotes.html');await page.locator('#photo-input').setInputFiles({name,mimeType:'image/webp',buffer:await readFile('public/brand/accent-wall.webp')});
 await page.getByRole('button',{name:'Send message'}).click();await expect(page.locator('[data-workshop-edit]')).toBeVisible();
 await page.getByRole('button',{name:'Edit',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Workshop',exact:true});
 await expect(dialog).toHaveAttribute('data-ready','true');await dialog.getByRole('button',{name:'3D',exact:true}).click();
 const host=dialog.locator('.ws-3d');await expect(host).toHaveAttribute('data-ready','true',{timeout:20000});
 await expect.poll(()=>host.locator('canvas').evaluate(c=>c.getBoundingClientRect().height)).toBeGreaterThan(200);
 return {dialog,host};
}
const data=(host,key)=>host.evaluate((el,k)=>el.dataset[k],key);
const point=(host,part,front=0)=>host.evaluate((el,[p,f])=>el.__scene3d.pointOf(p,f),[part,front]);
// The canvas really draws something: many different colours, not a blank or single-colour frame.
const colours=host=>host.locator('canvas').evaluate(c=>{const g=document.createElement('canvas');g.width=64;g.height=40;const x=g.getContext('2d');x.drawImage(c,0,0,64,40);const d=x.getImageData(0,0,64,40).data,set=new Set();for(let i=0;i<d.length;i+=4)set.add((d[i]>>4)+','+(d[i+1]>>4)+','+(d[i+2]>>4));return set.size;});

test('under-stair cabinets: real 3D that spins all the way round, drawers slide out and close, views and see-through work',async({page})=>{
 const {dialog,host}=await open3d(page);
 await expect(dialog.locator('.ws-3d canvas')).toBeVisible();await expect(dialog.locator('.ws-canvas')).toBeHidden();
 expect(await colours(host)).toBeGreaterThan(12);
 expect(Number(await data(host,'openables'))).toBeGreaterThanOrEqual(5);
 // Drag to spin: past the side and round to the back (the old view stopped at 60°).
 const box=await host.boundingBox(),start=Number(await data(host,'azimuth'));
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2-380,box.y+box.height/2,{steps:14});await page.mouse.up();
 await expect.poll(async()=>Math.abs((Number(await data(host,'azimuth'))-start+540)%360-180)).toBeGreaterThan(90);
 await host.evaluate(el=>el.__scene3d.view('front',false));await expect.poll(()=>data(host,'azimuth')).toBe('0');
 // Click a drawer to slide it out, click again to close it.
 const p=await point(host,0,0);await page.mouse.click(p.x,p.y);await expect.poll(()=>data(host,'open')).toBe('1');
 await expect(dialog.getByLabel('Selected piece',{exact:true})).toHaveValue('0');
 const again=await point(host,0,0);await page.mouse.click(again.x,again.y);await expect.poll(()=>data(host,'open')).toBe('0');
 // Hover explains what a click does.
 const hover=await point(host,1,0);await page.mouse.move(hover.x,hover.y);await expect(dialog.locator('.ws-3d-tip')).toContainText(/Middle three-drawer section · Drawer/);await expect(dialog.locator('.ws-3d-tip')).toContainText(/full-extension slides/);
 await host.evaluate(el=>el.__scene3d.openAll(true));
 await expect.poll(async()=>await data(host,'open')===await data(host,'openables')).toBe(true);
 await dialog.getByRole('button',{name:'See-through',exact:true}).click();await expect.poll(()=>data(host,'xray')).toBe('true');
 await host.evaluate(el=>el.__scene3d.view('reset',false));await expect.poll(()=>data(host,'azimuth')).toBe('30');
 expect(await colours(host)).toBeGreaterThan(12);
 // Switching back to the flat front view keeps its drag handles.
 await dialog.getByRole('button',{name:'Face front',exact:true}).click();await expect(host).toBeHidden();await expect(dialog.locator('.ws-canvas [data-ml-drag]').first()).toBeVisible();
});

test('whole wall: doors open to shelves, the TV says not in quote, and a confirmed shelf count is saved with the design',async({page})=>{
 const {dialog,host}=await open3d(page,'dimension-sketch-wall.webp');
 expect(Number(await data(host,'openables'))).toBe(4);
  const tv=await point(host,5);await page.mouse.move(tv.x,tv.y);await expect(dialog.locator('.ws-3d-tip')).toContainText('Not in quote');
 const door=await point(host,0,0);await page.mouse.move(door.x,door.y);await expect(dialog.locator('.ws-3d-tip')).toContainText(/typical/);
 await page.mouse.click(door.x,door.y);await expect.poll(()=>data(host,'open')).toBe('1');
 // Confirm what's inside: the count is no longer "typical" and goes back with the saved design.
 const toggle=dialog.getByRole('button',{name:'Advanced',exact:true});if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
 const shelves=dialog.getByLabel('Left cabinet inside shelves',{exact:true});await shelves.fill('3');
 await expect(dialog.locator('.ws-inside small')).toHaveText('confirmed');
 const tip=await point(host,0,0);await page.mouse.move(tip.x+3,tip.y+3);await expect(dialog.locator('.ws-3d-tip')).not.toContainText(/typical/);
 const sent=page.waitForRequest(r=>r.method()==='POST'&&/"shelves":3/.test(r.postData()??''));
 await dialog.getByRole('button',{name:'Done',exact:true}).click();await sent;
});

test('Select names a piece, a sentence can remove it, a bad change is kept off the drawing, and a photo can add a piece',async({page})=>{
 const {dialog,host}=await open3d(page,'dimension-sketch-wall.webp');
 const messages=()=>page.locator('#thread article.message').count();
 const before=await messages();
 const options=dialog.getByLabel('Selected piece',{exact:true});
 const select=dialog.getByRole('button',{name:'Select',exact:true});
 const chip=dialog.getByRole('button',{name:'Remove Left cabinet · left door from this change',exact:true});
 const tv=await point(host,5);
 await page.mouse.click(tv.x,tv.y);
 await expect(chip).toHaveCount(0);
 await select.click();
 await expect(select).toHaveAttribute('aria-pressed','true');
 const left=await point(host,0,0);
 await page.mouse.move(left.x,left.y);
 await expect.poll(()=>data(host,'hover')).toBe('0');
 await page.mouse.click(left.x,left.y);
 await expect.poll(()=>data(host,'picked')).toBe('0');
 await expect.poll(()=>data(host,'open')).toBe('0');
 await expect(chip).toBeVisible();
 await page.mouse.click(left.x,left.y);
 await expect(chip).toHaveCount(0);
 await expect.poll(()=>data(host,'picked')).toBe('');
 await page.mouse.click(left.x,left.y);
 await expect(chip).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(select).toHaveAttribute('aria-pressed','false');
 await expect(dialog).toBeVisible();
 await dialog.getByLabel('Describe a change to the drawing',{exact:true}).fill('remove it');
 await dialog.getByRole('button',{name:'Apply',exact:true}).click();
 await expect(dialog.locator('[data-ws-ask-reply]')).toHaveCount(0);
 await expect(dialog.getByLabel('Describe a change to the drawing',{exact:true})).toHaveValue('');
 await expect(options).toContainText('Left cabinet');
 await dialog.getByLabel('Describe a change to the drawing',{exact:true}).fill('remove the Left cabinet');
 await dialog.getByRole('button',{name:'Apply',exact:true}).click();
 await expect(options.locator('option')).toHaveCount(6);
 await expect(options).not.toContainText('Left cabinet');
 expect(await messages()).toBe(before);
 await dialog.getByRole('button',{name:'Undo edit',exact:true}).click();
 await expect(options.locator('option')).toHaveCount(7);
 await expect(options).toContainText('Left cabinet');
 await dialog.getByLabel('Describe a change to the drawing',{exact:true}).fill('float a box');
 await dialog.getByRole('button',{name:'Apply',exact:true}).click();
 await expect(dialog.locator('[data-ws-ask-reply]')).toHaveCount(0);
 await expect(options.locator('option')).toHaveCount(7);
 // The box ignores a photo while the last edit is still being applied.
 await expect(dialog.getByLabel('Describe a change to the drawing',{exact:true})).toBeEnabled();
 await dialog.locator('[data-ws-ask-file]').setInputFiles({name:'shelf.webp',mimeType:'image/webp',buffer:await readFile('public/brand/accent-wall.webp')});
 await expect(dialog.getByText('A photo sets the look. Type the size if you know it.',{exact:true})).toBeVisible();
 await dialog.getByLabel('Describe a change to the drawing',{exact:true}).fill('add a shelf to the right of the TV');
 const edited=page.waitForRequest(r=>r.method()==='POST'&&r.url().includes('/layout-edit'));
 await dialog.getByRole('button',{name:'Apply',exact:true}).click();
 const body=JSON.parse((await edited).postData());
 expect(body.photos).toHaveLength(1);
 expect(body.text).toMatch(/add a shelf/);
 await expect(dialog.locator('[data-ws-ask-reply]')).toHaveCount(0);
 await expect(options.locator('option')).toHaveCount(8);
 await expect(options).toContainText('Photo shelf');
 const saved=page.waitForRequest(r=>r.method()==='POST'&&r.url().includes('/messages')&&/layoutReplacement/.test(r.postData()??'')&&/Photo shelf/.test(r.postData()??''));
 await dialog.getByRole('button',{name:'Done',exact:true}).click();
 await saved;
 await expect(page.locator('#thread .ml-table').last()).toContainText('Photo shelf');
});

test('without WebGL the 3D tab falls back to the flat drawing instead of breaking',async({page})=>{
 await page.addInitScript(()=>{const get=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...rest){return /webgl/.test(type)?null:get.call(this,type,...rest);};});
 await page.goto('/quotes.html');await page.locator('#photo-input').setInputFiles({name:'dimension-sketch-test.webp',mimeType:'image/webp',buffer:await readFile('public/brand/accent-wall.webp')});
 await page.getByRole('button',{name:'Send message'}).click();await page.getByRole('button',{name:'Edit',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Workshop',exact:true});await expect(dialog).toHaveAttribute('data-ready','true');
 await dialog.getByRole('button',{name:'3D',exact:true}).click();await expect(dialog.locator('.ml-v-preview')).toBeVisible();await expect(dialog.locator('.ws-3d')).toBeHidden();
});

test('client link opens a separate view-only design with working doors and camera controls',async({page,context})=>{
 const {dialog}=await open3d(page);
 await expect(dialog.locator('[data-ws-share]')).toHaveAttribute('data-link',/view\.html#/);
 const path=await dialog.locator('[data-ws-share]').getAttribute('data-link');
 await dialog.getByRole('button',{name:'Copy client link',exact:true}).click();
 const client=await context.newPage();await client.goto(path);
 const host=client.locator('.ws-3d');await expect(host).toHaveAttribute('data-ready','true',{timeout:20000});
 await expect(client.getByText('View only',{exact:true})).toBeVisible();
 await expect(client.locator('input,select,[data-ws-done],[data-ws-advanced],[data-ml-drag]')).toHaveCount(0);
 await client.getByRole('button',{name:'Open all',exact:true}).click();
 await expect.poll(()=>data(host,'open')).not.toBe('0');
 await client.getByRole('button',{name:'Side',exact:true}).click();
 await expect.poll(()=>data(host,'azimuth')).toBe('78');
 await client.getByRole('button',{name:'Close all',exact:true}).click();await expect.poll(()=>data(host,'open')).toBe('0');
 await client.screenshot({path:'.context/client-3d.png'});
 await client.setViewportSize({width:390,height:844});await client.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));await client.screenshot({path:'.context/client-3d-mobile.png'});
});

test('copy puts the exact client URL on the real browser clipboard',async({page,context})=>{
 await context.grantPermissions(['clipboard-read','clipboard-write']);
 const {dialog}=await open3d(page);
 await expect(dialog.locator('[data-ws-share]')).toHaveAttribute('data-link',/view\.html#/);
 await page.evaluate(()=>navigator.clipboard.writeText('old project description'));
 await dialog.getByRole('button',{name:'Copy client link',exact:true}).click();
 await expect(dialog.getByRole('button',{name:'Link copied',exact:true})).toBeVisible();
 const copied=await page.evaluate(()=>navigator.clipboard.readText());
 expect(copied).toMatch(/\/view\.html#[a-f0-9]{48}$/);
 await expect(dialog.locator('[data-ws-share-link]')).toHaveValue(copied);
});

test('Select on the face view highlights a piece and pastes it into the change',async({page})=>{
 await page.goto('/quotes.html');await page.locator('#photo-input').setInputFiles({name:'dimension-sketch-wall.webp',mimeType:'image/webp',buffer:await readFile('public/brand/accent-wall.webp')});
 await page.getByRole('button',{name:'Send message'}).click();await page.getByRole('button',{name:'Edit',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Workshop',exact:true});await expect(dialog).toHaveAttribute('data-ready','true');
 const piece=dialog.locator('[data-ml-part="0"]');
 const chip=dialog.getByRole('button',{name:'Remove Left cabinet from this change',exact:true});
 await piece.click();
 await expect(chip).toHaveCount(0);
 await expect(piece).not.toHaveClass(/ws-picked/);
 const select=dialog.getByRole('button',{name:'Select',exact:true});
 await select.click();
 await expect(select).toHaveAttribute('aria-pressed','true');
 await piece.hover();
 await expect(piece).toHaveClass(/ws-pick-hover/);
 await piece.click();
 await expect(piece).toHaveClass(/ws-picked/);
 await expect(chip).toBeVisible();
 await piece.click();
 await expect(chip).toHaveCount(0);
 await expect(piece).not.toHaveClass(/ws-picked/);
});

test('blocked clipboard shows a selectable URL and never claims it was copied',async({page})=>{
 await page.addInitScript(()=>{
  Object.defineProperty(navigator,'clipboard',{value:{write:async()=>{throw Error('blocked');},writeText:async()=>{throw Error('blocked');}},configurable:true});
  document.execCommand=()=>false;
 });
 const {dialog}=await open3d(page);
 await expect(dialog.locator('[data-ws-share]')).toHaveAttribute('data-link',/view\.html#/);
 await dialog.getByRole('button',{name:'Copy client link',exact:true}).click();
 await expect(dialog.locator('[data-ws-share-panel]')).toContainText('Copy was blocked');
 await expect(dialog.locator('[data-ws-share-link]')).toHaveValue(/\/view\.html#[a-f0-9]{48}$/);
 await expect(dialog.getByRole('button',{name:'Link copied',exact:true})).toHaveCount(0);
});
