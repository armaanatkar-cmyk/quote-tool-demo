import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
test('WhatsApp approval is explicit, pending blocks pricing, and approved hours must be resent after editing',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));let approval=null,sends=0;
 await page.route('**/api/whatsapp',route=>route.fulfill({json:{enabled:true,name:'Jacobo',recipient:'15551234567'}}));
 await page.route('**/api/chats/*/approval',async route=>{
  if(route.request().method()==='POST'){
   const data=route.request().postDataJSON();expect(data.reviewed).toBe(true);sends++;
   approval={id:'123e4567-e89b-42d3-a456-426614174000',messageId:data.messageId,hoursLow:data.hoursLow,hoursHigh:data.hoursHigh,state:'pending',name:'Jacobo'};
  }
  await route.fulfill({json:{approval}});
 });
 await page.goto('/quotes.html');
 await page.locator('#photo-input').setInputFiles({name:'dimensions.webp',mimeType:'image/webp',buffer:await readFile('public/brand/accent-wall.webp')});
 await expect(page.locator('.photo-preview')).toHaveCount(1);
 await page.getByRole('button',{name:'Send message'}).click();
 await page.getByRole('button',{name:'Confirm layout',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Review with Jacobo'})).toBeVisible();
 expect(sends).toBe(0);
 await expect(page.locator('.approval-preview')).toBeVisible();
 await expect.poll(()=>page.locator('.approval-preview').evaluate(img=>img.complete&&img.naturalWidth)).toBeGreaterThan(0);
 await page.getByLabel('Fewest total worker-hours',{exact:true}).fill('16');
 await page.getByLabel('Most total worker-hours',{exact:true}).fill('24');
 await expect(page.locator('[data-crew-hint]')).toHaveText('8–12 h each');
 await page.locator('#quick-details').evaluate(el=>el.scrollTop=0);
 await page.screenshot({path:'.context/whatsapp-approval-desktop.png'});
 await page.getByRole('button',{name:'Send to Jacobo for approval',exact:true}).click();
 await expect(page.locator('[data-whatsapp-status]')).toHaveText('Waiting for Jacobo to reply.');
 await expect(page.getByRole('button',{name:'Generate quote',exact:true})).toHaveCount(0);
 expect(sends).toBe(1);
 approval.state='approved';
 await page.getByRole('heading',{name:'Review with Jacobo'}).click(); // leave the form so a status update can render safely
 await expect(page.locator('[data-whatsapp-status]')).toHaveText('Jacobo approved.',{timeout:15000});
 await expect(page.getByRole('button',{name:'Generate quote',exact:true})).toBeVisible();
 await expect(page.getByLabel('Fewest total worker-hours',{exact:true})).toBeHidden();
 await page.getByText('Change hours',{exact:true}).click();
 await page.getByLabel('Fewest total worker-hours',{exact:true}).fill('20');
 await expect(page.getByRole('button',{name:'Generate quote',exact:true})).not.toBeVisible();
 await page.getByRole('button',{name:'Resend to Jacobo',exact:true}).click();
 expect(sends).toBe(2);expect(approval.hoursLow).toBe(20);
 approval.state='rejected';await page.getByRole('heading',{name:'Review with Jacobo'}).click();
 await expect(page.locator('[data-whatsapp-status]')).toContainText('asked for changes',{timeout:15000});
 await expect(page.getByRole('button',{name:'Generate quote',exact:true})).toHaveCount(0);
 await page.setViewportSize({width:390,height:844});await expect(page.locator('body')).toHaveJSProperty('scrollWidth',390);
 await page.getByRole('button',{name:'Resend to Jacobo',exact:true}).scrollIntoViewIfNeeded();
 await expect(page.getByRole('button',{name:'Resend to Jacobo',exact:true})).toBeInViewport();
 await page.screenshot({path:'.context/whatsapp-approval-mobile.png'});
 expect(errors).toEqual([]);
});

test('typing ok at the ready step points to the approval button instead of starting another round',async({page})=>{
 await page.route('**/api/whatsapp',route=>route.fulfill({json:{enabled:true,name:'Jacobo',recipient:'15551234567'}}));
 await page.route('**/api/chats/*/approval',route=>route.fulfill({json:{approval:null}}));
 await page.goto('/quotes.html');
 await page.locator('#photo-input').setInputFiles({name:'dimensions.webp',mimeType:'image/webp',buffer:await readFile('public/brand/accent-wall.webp')});
 await page.getByRole('button',{name:'Send message'}).click();
 await page.getByRole('button',{name:'Confirm layout',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Review with Jacobo'})).toBeVisible();
 let posted=0;page.on('request',r=>{if(r.url().endsWith('/messages')&&r.method()==='POST')posted++;});
 await page.locator('#prompt').fill('ok generate');await page.locator('#prompt').press('Enter');
 await expect(page.locator('#toast')).toContainText('Send the design to Jacobo');
 await expect(page.getByLabel('Fewest total worker-hours',{exact:true})).toBeFocused();
 expect(posted).toBe(0);
});

test('the reviewer’s WhatsApp changes pop up in English and highlight what to edit',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));let approval=null;const posts=[];
 await page.route('**/api/whatsapp',route=>route.fulfill({json:{enabled:true,name:'Jacobo',recipient:'15551234567'}}));
 await page.route('**/api/chats/*/approval',async route=>{
  if(route.request().method()==='POST'){const data=route.request().postDataJSON();approval={id:'123e4567-e89b-42d3-a456-426614174000',messageId:data.messageId,hoursLow:data.hoursLow,hoursHigh:data.hoursHigh,state:'pending',name:'Jacobo',feedback:null};}
  await route.fulfill({json:{approval}});
 });
 await page.goto('/quotes.html');
 await page.locator('#photo-input').setInputFiles({name:'dimensions.webp',mimeType:'image/webp',buffer:await readFile('public/brand/accent-wall.webp')});
 await page.getByRole('button',{name:'Send message'}).click();
 await page.getByRole('button',{name:'Confirm layout',exact:true}).click();
 await page.getByLabel('Fewest total worker-hours',{exact:true}).fill('16');
 await page.getByLabel('Most total worker-hours',{exact:true}).fill('24');
 await page.getByRole('button',{name:'Send to Jacobo for approval',exact:true}).click();
 await page.getByRole('heading',{name:'Review with Jacobo'}).click();
 approval.state='rejected';approval.feedback={asked:true,messages:[],analysis:null,analyzing:false,analysisError:null};
 await expect(page.locator('[data-whatsapp-status]')).toContainText('Waiting for the details',{timeout:15000});
 await expect(page.locator('#feedback-dialog')).toHaveCount(0);
 approval.feedback={asked:true,messages:[{id:'m1',text:'La primera sección debe ser más alta, 40 pulgadas',at:'2026-12-12T00:00:00Z'}],receivedAt:'2026-12-12T00:00:01Z',analyzing:false,analysisError:null,analysis:{summary:'Make the first section taller.',changes:[{part:1,field:'height',request:'Make it 40 in tall'}]}};
 const dialog=page.getByRole('dialog',{name:'Jacobo asked for changes'});
 await expect(page.locator('.wa-feedback-line')).toContainText('Make it 40 in tall',{timeout:15000});
 await expect(dialog).toHaveCount(0);
 await page.locator('[data-feedback-open]').click();
 await expect(dialog).toBeVisible();
 await expect(dialog).toContainText('Make it 40 in tall');
 await expect(page.locator('#thread .measured-layout tr[data-part="1"]').last()).toHaveClass(/wa-flag/);
 await page.screenshot({path:'.context/whatsapp-feedback-popup.png'});
 await dialog.getByRole('button',{name:'Make these changes'}).click();
 await expect(dialog).toBeHidden();
 const workshop=page.getByRole('dialog',{name:'Workshop',exact:true});await expect(workshop).toHaveAttribute('data-ready','true');await expect(workshop).toContainText('Make it 40 in tall');
 page.on('request',r=>{if(r.url().endsWith('/messages')&&r.method()==='POST')posts.push(r.postDataJSON());});
 await workshop.getByLabel('Left pull-out height',{exact:true}).fill('40');await workshop.getByLabel('Left pull-out width',{exact:true}).fill('42');await workshop.getByRole('button',{name:'Done',exact:true}).click();
 await expect.poll(()=>posts.length).toBe(1);
 expect(posts[0].text).toContain('Make it 40 in tall');expect(posts[0].layoutEdits.parts[0].height).toBe(40);expect(posts[0].layoutConfirmation).toBeTruthy();
 await page.reload();await expect(page.getByRole('dialog',{name:'Jacobo asked for changes'})).toHaveCount(0);
 expect(errors).toEqual([]);
});

test('a small skip button makes the quote without WhatsApp review, using the entered hours',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));let sends=0,body=null;
 await page.route('**/api/whatsapp',route=>route.fulfill({json:{enabled:true,name:'Jacobo',recipient:'15551234567'}}));
 await page.route('**/api/chats/*/approval',async route=>{if(route.request().method()==='POST')sends++;await route.fulfill({json:{approval:null}});});
 page.on('request',r=>{if(r.method()==='POST'&&/\/api\/chats\/[^/]+\/messages$/.test(r.url())&&r.postDataJSON()?.skipApproval)body=r.postDataJSON();});
 await page.goto('/quotes.html');
 await page.locator('#photo-input').setInputFiles({name:'dimensions.webp',mimeType:'image/webp',buffer:await readFile('public/brand/accent-wall.webp')});
 await expect(page.locator('.photo-preview')).toHaveCount(1);
 await page.getByRole('button',{name:'Send message'}).click();
 await page.getByRole('button',{name:'Confirm layout',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Review with Jacobo'})).toBeVisible();
 await page.getByLabel('Fewest total worker-hours',{exact:true}).fill('86');
 await page.getByLabel('Most total worker-hours',{exact:true}).fill('132');
 const skip=page.getByRole('button',{name:'Skip WhatsApp review',exact:true});
 await expect(skip).toBeVisible();
 expect(await skip.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeLessThanOrEqual(12);
 await skip.click();
 await expect.poll(()=>body?.skipApproval).toEqual({hoursLow:86,hoursHigh:132});
 expect(body.generateQuote).toBe(true);expect(sends).toBe(0);
 await expect(page.locator('#thread .message.assistant').last()).not.toContainText('Send the current design',{timeout:30000});
 expect(errors).toEqual([]);
});
