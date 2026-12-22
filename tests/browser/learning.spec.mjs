import {test,expect} from '@playwright/test';
test.beforeEach(async({request})=>{await request.put('/api/learning',{data:{enabled:true}});await request.delete('/api/learning');});
test.afterEach(async({request})=>{await request.delete('/api/learning');await request.put('/api/learning',{data:{enabled:false}});});
test('changing hours and a price in chat teaches the app, and the owner can see, pause and forget it',async({page,request})=>{
 await request.put('/api/settings',{data:{hourlyRate:75,overheadPerHour:15,wastePercent:10,marginPercent:20}});
 await request.delete('/api/learning');
 const send=async text=>{await page.getByLabel('Message DemoShop').fill(text);await page.getByRole('button',{name:'Send message',exact:true}).click();};
 await page.goto('/quotes.html');await send('Wall quote');await page.getByRole('button',{name:'Generate quote',exact:true}).click();
 // Nothing is used yet.
 await expect(page.locator('.qstatus',{hasText:'taught me'})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Confirm quote',exact:true})).toBeVisible();
 // The owner raises the hours and sets their own price by chatting.
 await send('install takes 18 to 30 hours');await expect(page.locator('.qcard')).toHaveCount(2);
 await send('cedar slats cost $25');await expect(page.locator('.qcard')).toHaveCount(3);
 await page.getByRole('button',{name:'Confirm quote',exact:true}).click();
 await expect(page.getByRole('button',{name:'Quote confirmed',exact:true})).toBeDisabled();
 await page.reload();
 await expect(page.getByRole('button',{name:'Quote confirmed',exact:true})).toBeDisabled();
 // The app saved what was taught.
 const learned=await (await request.get('/api/learning')).json();
 expect(learned.items.map(i=>i.kind).sort()).toEqual(['material','task']);
 expect(learned.summary.map(s=>s.text).join(' | ')).toMatch(/Cedar slats: \$25\.00 per boards/);
 // A brand new job uses the owner's price and says so.
 await page.locator('#new-chat').click();
 await send('Another wall quote');await page.getByRole('button',{name:'Generate quote',exact:true}).click();
 await expect(page.locator('.qstatus').last()).toContainText('Cedar slats: your usual price $25.00 per boards');
 await page.getByRole('button',{name:'Show the materials'}).click();
 await expect(page.locator('.listing').last()).toContainText('$25.00');
 // Settings shows it plainly, and each item can be paused, then forgotten.
 await page.locator('#settings-button').click();
 const panel=page.locator('.learning-panel');
 await expect(panel).toContainText('Cedar slats: $25.00 per boards');
 await panel.locator('summary').click();
 await panel.screenshot({path:'.context/learning-settings.png'});
 await panel.getByRole('button',{name:'Pause'}).first().click();
 await expect(panel.locator('li.is-paused')).toHaveCount(1);
 await expect(panel.locator('.learning-items')).toHaveJSProperty('open',true); // the list stays open after a change
 await panel.getByRole('button',{name:'Forget',exact:true}).first().click();
 await expect(panel.locator('.learning-items li')).toHaveCount(1);
 // Switch learning off: nothing is used on the next quote.
 await panel.getByLabel('Learn from confirmed quotes').uncheck();
 await expect.poll(async()=>(await (await request.get('/api/learning')).json()).enabled).toBe(false);
 await panel.getByLabel('Learn from confirmed quotes').check();
 const clear=panel.locator('[data-learning-clear]');await clear.click();await expect(clear).toContainText('Click again');await clear.click();
 await expect(panel).toContainText('Nothing learned yet');
});
