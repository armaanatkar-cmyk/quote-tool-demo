import { test, expect } from "@playwright/test";
test.beforeEach(async ({ page }) => {
 await page.request.put('/api/settings',{data:{hourlyRate:null,overheadPerHour:null,wastePercent:null,marginPercent:null}});
 await page.request.put('/api/profile',{data:{businessName:'',preferredSuppliers:[],setupDismissed:false}});
});
async function quote(page){
 await page.goto('/quotes.html');
 await page.getByRole("button", { name: /Wood slat accent wall/ }).click();
 await page.getByRole("button", { name: "Send message" }).click();
 await page.getByRole("button", { name: "Generate quote" }).click();
 await expect(page.locator('.qcard').last()).toBeVisible();
}
test('first-time setup saves business costs once and new quotes use them', async ({ page }) => {
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/quotes.html');
 const card=page.locator('form[data-setup-form]');
 await expect(card.locator('[name=overheadPerHour]')).toHaveCount(0);
 await expect(card.getByRole('heading',{name:'Set your business costs once'})).toBeVisible();
 await card.getByRole('button',{name:'Fill typical starting values'}).click();
 await expect(card.getByLabel('Labour rate / hour (CAD)')).toHaveValue('75');
 await card.getByLabel('Profit margin (%)').fill('25');
 await card.getByRole('button',{name:'Save costs'}).click();
 await expect(card).toHaveCount(0);
 const saved=await page.evaluate(()=>fetch('/api/settings').then(r=>r.json()));
 expect(saved).toEqual({hourlyRate:75,overheadPerHour:0,wastePercent:10,marginPercent:25});
 await quote(page);
 await expect(page.locator('.qcard .qtotal').first()).toContainText(/\$[\d,]+/);
 await page.reload();
 await expect(page.locator('form[data-setup-form]')).toHaveCount(0);
 expect(errors).toEqual([]);
});
test('budget and premium endpoints are removed',async({page})=>{
 await quote(page);
 const chat=new URL(page.url()).searchParams.get('chat');
 for(const action of ['options','options/apply'])expect((await page.request.post(`/api/chats/${chat}/${action}`,{data:{}})).status()).toBe(404);
});
test('recording a finished job is saved and shown; customer PDF link opens a clean quote', async ({ page, context }) => {
 await quote(page);
 await page.getByText('Job finished? Record the actual results').click();
 const form=page.locator('form[data-job-form]');
 await form.getByLabel('Actual worker-hours').fill('18');
 await form.getByLabel('Final price charged (CAD)').fill('2400');
 await form.getByRole('button',{name:'Save results'}).click();
 await expect(page.locator('.job-recorded')).toContainText('18 h actual');
 const jobs=await page.evaluate(()=>fetch('/api/jobs').then(r=>r.json()));
 expect(jobs.jobs[0].actual.hours).toBe(18);
 const [print]=await Promise.all([context.waitForEvent('page'),page.getByRole('link',{name:/Customer PDF/}).click()]);
 await print.waitForLoadState();
 await expect(print.locator('body')).toContainText(/Quote|Customer quote not ready/);
 await expect(print.locator('body')).not.toContainText('fixture-product');
});
test('settings show preferred stores, price refresh status and completed jobs', async ({ page }) => {
 await page.goto('/quotes.html');
 await page.getByRole('button',{name:'Business costs',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Business settings'})).toBeVisible();
 await expect(page.getByText('Preferred stores')).toBeVisible();
 await expect(page.getByText('Saved prices')).toBeVisible();
 await page.getByLabel('Business name (for customer quotes)').fill('Oak & Co');
 await page.getByRole('button',{name:'Save settings'}).click();
 await expect(page.locator('#settings-dialog')).not.toBeVisible();
 const profile=await page.evaluate(()=>fetch('/api/profile').then(r=>r.json()));
 expect(profile.businessName).toBe('Oak & Co');
});

test('business costs omit overhead controls and preserve previously saved overhead', async ({ page }) => {
 const errors=[]; page.on('pageerror',e=>errors.push(e.message));
 await page.request.put('/api/settings',{data:{hourlyRate:75,overheadPerHour:12,wastePercent:10,marginPercent:20}});
 await page.goto('/quotes.html');
 await page.getByRole('button',{name:'Business costs',exact:true}).click();
 await expect(page.locator('#settings-form [name=overheadPerHour]')).toHaveCount(0);
 await page.getByLabel('Hourly labor rate (CAD)',{exact:true}).fill('85');
 await page.getByRole('button',{name:'Save settings',exact:true}).click();
 await expect(page.locator('#settings-dialog')).not.toBeVisible();
 expect(await page.request.get('/api/settings').then(r=>r.json())).toEqual({hourlyRate:85,overheadPerHour:12,wastePercent:10,marginPercent:20});
 expect(errors).toEqual([]);
});

test('two-person crew costs and job overhead survive a chat price change',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.request.put('/api/settings',{data:{hourlyRate:40,overheadPerHour:0,crewRates:{lead:50,helper:30},monthlyOverhead:8000,overheadPercent:10,wastePercent:10,marginPercent:20}});
 await quote(page);
 await expect(page.locator('.qcard').last().locator('tr',{hasText:'Labour'}).first()).toBeVisible();
 await page.getByRole('textbox',{name:'Message DemoShop'}).fill('put profit at 15%');
 await page.getByRole('button',{name:'Send message'}).click();
 await expect(page.locator('.qcard')).toHaveCount(2);
 const chat=await page.request.get('/api/chats/'+new URL(page.url()).searchParams.get('chat')).then(r=>r.json());
 const q=chat.messages.findLast(m=>m.quote).quote;
 expect(q.settings).toMatchObject({crewRates:{lead:50,helper:30},overheadPercent:10,monthlyOverhead:8000,marginPercent:15});
 await page.setViewportSize({width:390,height:844});
 await expect(page.locator('body')).toHaveJSProperty('scrollWidth',390);
 expect(errors).toEqual([]);
});
