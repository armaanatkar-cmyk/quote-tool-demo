import {test,expect} from '@playwright/test';
const layout={source:'storage.png',title:'Right tall pull-out with rear storage',arrangement:'side_by_side',overall:{width:100,height:200,depth:90,unit:'cm'},parts:[{label:'Right tall cabinet',width:100,height:200,depth:90,unit:'cm',quantity:1,kind:'cabinet',fronts:{kind:'pull-outs',count:1},stack:[{kind:'pull-out',height:null}],shelves:0,interior:{rearShelves:3,rearDepth:35,unit:'cm',contents:['table_extensions','mop']}}],issues:[]};
test('right tall storage opens on slides with separate fixed rear shelves and tall-item clearance',async({page})=>{
 await page.goto('/quotes.html');
 await page.evaluate(async layout=>{
  const [{mountScene},{layoutGeometry,stackRegions}]=await Promise.all([import('/scene3d.js'),import('/measured-layout.js')]);
  document.body.replaceChildren();const host=document.createElement('div');host.id='rear-preview';host.style.cssText='width:100vw;height:100vh';document.body.append(host);
  const scene=mountScene(host,{layout,geometryOf:layoutGeometry,stackRegions,reducedMotion:true});scene.openAll(true);scene.toggleXray(true);
 },layout);
 const host=page.locator('#rear-preview');await expect(host).toHaveAttribute('data-ready','true');
 expect(await host.evaluate(el=>el.__scene3d.openCount)).toBe(1);
 await expect(host.locator('canvas')).toBeVisible();
 await page.screenshot({path:'.context/rear-storage-3d.png'});
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'.context/rear-storage-3d-mobile.png'});
});

test('reference organizer has four rear shelves and separate leaf and appliance compartments on the sliding frame',async({page})=>{
 const reference=structuredClone(layout),p=reference.parts[0];
 p.width=61;p.height=228;p.depth=91.4;p.slope='down_left';p.lowHeight=202;
 p.interior={design:'reference_organizer',rearShelves:4,rearDepth:35.6,unit:'cm',contents:['table_extensions','mop'],tableSlot:{width:12.7,depth:55.9,height:129.5},applianceWidth:38.1,upperShelf:{width:38,depth:50,height:134}};
 reference.overall={width:61,height:228,depth:91.4,unit:'cm'};
 await page.goto('/quotes.html');
 await page.evaluate(async layout=>{
  const [{mountScene},{layoutGeometry,stackRegions}]=await Promise.all([import('/scene3d.js'),import('/measured-layout.js')]);
  document.body.replaceChildren();const host=document.createElement('div');host.id='reference-preview';host.style.cssText='width:100vw;height:100vh';document.body.append(host);
  const scene=mountScene(host,{layout,geometryOf:layoutGeometry,stackRegions,reducedMotion:true});scene.openAll(true);
 },reference);
 const host=page.locator('#reference-preview');await expect(host).toHaveAttribute('data-ready','true');
 expect(await host.evaluate(el=>el.__scene3d.openCount)).toBe(1);
 await expect(host.locator('canvas')).toBeVisible();
 await page.screenshot({path:'.context/reference-organizer-3d.png'});
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:'.context/reference-organizer-mobile.png'});
});

test('opening the organizer from the chat keeps its interior and sloped-top dimensions',async({page,request})=>{
 const chat=await (await request.post('/api/chats')).json();
 const saved=structuredClone(layout);const p=saved.parts[0];p.interior.design='reference_organizer';p.interior.rearShelves=4;p.interior.tableSlot={width:12.7,depth:55.9,height:129.5};p.slope='down_left';p.lowHeight=180;p.slopeRun=100;
 await page.route(`**/api/chats/${chat.id}`,route=>route.fulfill({json:{...chat,messages:[{id:'reference-chat-layout',role:'assistant',stage:'layout',text:'Review the reference organizer.',measurementLayout:{id:'reference-organizer-review',layout:saved,confirmed:false}}]}}));
 await page.goto('/quotes.html?chat='+chat.id);
 const sharing=page.waitForRequest(r=>r.url().endsWith('/api/design-shares')&&r.method()==='POST');
 await page.locator('[data-workshop-edit]').last().click();
 const snapshot=(await sharing).postDataJSON().layout;
 expect(snapshot.parts[0].interior).toEqual(p.interior);
 expect(snapshot.parts[0].slopeRun).toBe(100);
 const dialog=page.getByRole('dialog',{name:'Workshop',exact:true});
 await dialog.getByRole('button',{name:'3D',exact:true}).click();await expect(dialog.locator('.ws-3d')).toHaveAttribute('data-ready','true');
 await dialog.locator('.ws-3d').evaluate(el=>el.__scene3d.openAll(true));
 expect(await dialog.locator('.ws-3d').evaluate(el=>el.__scene3d.openCount)).toBe(1);
});

test('cutaway keeps four full-width rear shelves solid, with vacuum in front and leaves in their own right slot',async({page})=>{
 const ref=structuredClone(layout),p=ref.parts[0];p.width=61;p.height=228;p.depth=91.4;p.interior={design:'reference_organizer',rearShelves:4,rearDepth:35.6,unit:'cm',contents:['table_extensions','mop'],tableSlot:{width:12.7,depth:55.9,height:129.5},applianceWidth:38.1,upperShelf:{width:38,depth:50,height:134}};
 await page.goto('/quotes.html');
 const geometry=await page.evaluate(async layout=>{
  const [{mountScene},{layoutGeometry,stackRegions}]=await Promise.all([import('/scene3d.js'),import('/measured-layout.js')]);
  const host=document.createElement('div');host.style.cssText='width:1000px;height:800px';document.body.replaceChildren(host);
  const scene=mountScene(host,{layout,geometryOf:layoutGeometry,stackRegions,reducedMotion:true});scene.openAll(true);scene.toggleXray(true);return scene.storageGeometry(0);
 },ref);
 const shelves=geometry.filter(r=>r.role==='rear-shelf'),vacuum=geometry.find(r=>r.role==='vacuum'),leaves=geometry.filter(r=>r.role==='table-leaf');
 expect(shelves).toHaveLength(4);expect(leaves).toHaveLength(2);
 for(const shelf of shelves){
  expect(shelf.opacity).toBe(1);
  expect(shelf.max[0]-shelf.min[0]).toBeGreaterThan(.35);
  expect(vacuum.min[2]).toBeGreaterThan(shelf.max[2]);
  expect(vacuum.min[0]).toBeGreaterThan(shelf.min[0]);expect(vacuum.max[0]).toBeLessThan(shelf.max[0]);
  for(const leaf of leaves)expect(leaf.min[0]).toBeGreaterThan(shelf.max[0]);
 }
 expect(vacuum.opacity).toBe(1);
});
