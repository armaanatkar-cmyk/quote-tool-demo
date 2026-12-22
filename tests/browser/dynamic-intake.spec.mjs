import {test,expect} from '@playwright/test';

test('dynamic intake folds optional extra details into the ready step and keeps notes on reload',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/quotes.html');
 await page.getByRole('textbox',{name:'Message DemoShop'}).fill('Dynamic storage intake');
 await page.getByRole('button',{name:'Send message'}).click();
 // No separate "Anything else?" step: the quote button is ready, with extra details optional.
 await expect(page.getByRole('button',{name:'Generate quote',exact:true})).toBeVisible();
 await expect(page.getByLabel('Additional project details',{exact:true})).toBeHidden();
 const notes='Each of the three pull-outs has two inner drawers; the left box is wider.';
 await page.getByText('Add something we missed',{exact:true}).click();
 await page.getByLabel('Additional project details',{exact:true}).fill(notes);
 await page.locator('#quick-details').screenshot({path:'.context/dynamic-intake-desktop.png'});
 await page.reload();
 await expect(page.getByLabel('Additional project details',{exact:true})).toHaveValue(notes);
 const sent=page.waitForRequest(r=>r.method()==='POST' && r.url().endsWith('/messages'));
 await page.getByRole('button',{name:'Add to project',exact:true}).click();
 expect((await sent).postDataJSON()).toMatchObject({generateQuote:false,text:'Additional project details to include before quoting: '+notes});
 await expect(page.getByRole('button',{name:'Generate quote',exact:true})).toBeVisible();
 await expect(page.locator('#quick-details')).toContainText('three pull-outs has two inner drawers');
 await expect(page.getByLabel('Additional project details',{exact:true})).toBeHidden();
 await page.reload();
 await expect(page.getByRole('button',{name:'Generate quote',exact:true})).toBeVisible();
 await page.setViewportSize({width:390,height:844});
 await expect(page.locator('body')).toHaveJSProperty('scrollWidth',390);
 await page.locator('#quick-details').screenshot({path:'.context/dynamic-intake-mobile.png'});
 expect(errors).toEqual([]);
});
