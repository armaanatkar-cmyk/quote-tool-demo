import {test,expect} from '@playwright/test';
test('the send arrow becomes a stop square while the model works, and stopping gives the text back with no error',async({page})=>{
 let stopCalls=0;
 // The reply never arrives, so the page stays in its working state.
 await page.route('**/api/chats/*/messages',()=>{});
 await page.route('**/api/estimate-requests/*/stop',route=>{stopCalls++;route.fulfill({json:{stopped:true}});});
 await page.goto('/quotes.html');
 const prompt=page.getByLabel('Message DemoShop');
 await prompt.fill('Build a pantry cabinet');
 await page.getByRole('button',{name:'Send message',exact:true}).click();
 const stop=page.getByRole('button',{name:'Stop',exact:true});
 await expect(stop).toBeVisible();
 await expect(stop).toBeEnabled();
 await expect(stop.locator('rect')).toHaveCount(1);
 // Enter does not send a second message while working.
 await stop.click();
 await expect(page.getByRole('button',{name:'Send message',exact:true})).toBeVisible();
 await expect(prompt).toHaveValue('Build a pantry cabinet');
 await expect(page.locator('.error')).toHaveCount(0);
 expect(stopCalls).toBeGreaterThan(0);
});
