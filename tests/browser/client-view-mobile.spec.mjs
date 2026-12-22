import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';

test('shared 3D preview stays readable with measurements above the model and reachable phone controls',async({browser,request,baseURL})=>{
 const layout=JSON.parse(await readFile('tests/fixtures/under-stair-layout.json','utf8'));
 layout.title='LANGLEY ELEVATION & WALL DIMENSION DIAGRAM';
 const response=await request.post('/api/design-shares',{data:{layout}});expect(response.ok()).toBe(true);
 const {path}=await response.json();
 for(const [width,height] of [[320,568],[390,844],[430,932],[844,390],[1280,800]]){
  const context=await browser.newContext({viewport:{width,height},hasTouch:width<1000,isMobile:width<1000,reducedMotion:'reduce'});
  const page=await context.newPage();await page.goto(new URL(path,baseURL).href);
  const host=page.locator('.ws-3d');await expect(host).toHaveAttribute('data-ready','true',{timeout:20000});
  await expect(page.getByRole('heading',{level:1})).toHaveText(layout.title);
  await expect(page.getByText('View only',{exact:true})).toBeVisible();
  const measures=page.getByRole('definition');await expect(measures).toHaveCount(3);
  const header=await page.locator('.client-header').boundingBox(),scene=await host.boundingBox();
  expect(header.y+header.height).toBeLessThanOrEqual(scene.y+1);expect(scene.height).toBeGreaterThan(180);
  for(const button of await page.getByRole('toolbar').getByRole('button').all()){
   const box=await button.boundingBox();expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(width);expect(box.y+box.height).toBeLessThanOrEqual(height);expect(box.height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await expect(page.locator('.ws-3d-dim').first()).toBeHidden();
  await page.getByRole('button',{name:'Side',exact:true}).click();await expect(page.getByRole('button',{name:'Side',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'Open all',exact:true}).click();await expect.poll(()=>host.getAttribute('data-open')).not.toBe('0');
  await page.getByRole('button',{name:'Reset',exact:true}).click();
  await page.screenshot({path:`.context/client-clean-${width}.png`});
  await context.close();
 }
});

test('measurements remain readable when WebGL is unavailable and unknown sizes stay unknown',async({page,request})=>{
 const layout=JSON.parse(await readFile('tests/fixtures/under-stair-layout.json','utf8'));layout.overall.depth=null;
 const response=await request.post('/api/design-shares',{data:{layout}});const {path}=await response.json();
 await page.addInitScript(()=>{const original=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(type,...args){return /webgl/.test(type)?null:original.call(this,type,...args);};});
 await page.setViewportSize({width:390,height:844});await page.goto(path);
 await expect(page.locator('[data-dimension=depth]')).toHaveText('Not set');
 await expect(page.locator('.ws-canvas')).toBeVisible();await expect(page.getByRole('toolbar')).toBeHidden();
});
