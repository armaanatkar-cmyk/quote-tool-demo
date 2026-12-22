import {test,expect} from '@playwright/test';
test('the quote card title area is as tall as its text, so the location never sits on the first row',async({page})=>{
 await page.goto('/quotes.html');
 await page.getByLabel('Message DemoShop').fill('Wall quote');
 await page.getByRole('button',{name:'Send message',exact:true}).click();
 await page.getByRole('button',{name:'Generate quote',exact:true}).click();
 const card=page.locator('.qcard').last();await expect(card).toBeVisible();
 const boxes=await card.evaluate(c=>{const head=c.querySelector('.qcard-head'),small=head.querySelector('small'),table=c.querySelector('.qtable');return{small:small.getBoundingClientRect().bottom,head:head.getBoundingClientRect().bottom,table:table.getBoundingClientRect().top};});
 expect(boxes.small).toBeLessThanOrEqual(boxes.head+1);
 expect(boxes.head).toBeLessThanOrEqual(boxes.table+1);
});
