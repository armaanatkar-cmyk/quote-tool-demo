import { test, expect } from "@playwright/test";
// Stair jobs ask one short question at a time before Generate quote.
async function skipStairQuestions(page){await expect(page.getByRole('button',{name:'Generate quote',exact:true})).toBeVisible();}
async function expectQuote(page) { await expect(page.locator('.qcard').last()).toBeVisible(); }
test("the quote is a simple table; bubbles and chat messages answer and adjust it", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/quotes.html");
  await page.getByRole("button", { name: /Wood slat accent wall/ }).click();
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator(".qcard")).toHaveCount(0);
  await page.getByRole("button", { name: "Generate quote" }).click();
  const card = page.locator(".qcard").last();
  await expect(card.getByRole("heading", { name: "Wood slat accent wall" })).toBeVisible();
  for (const row of ["Labour", "Shop overhead", "Materials", "Profit", "Price before tax"]) await expect(card.locator("tr", { hasText: row }).first()).toBeVisible();
  await expect(card).not.toContainText("still to confirm");
  // Details are suggestion bubbles; pressing one lists them in chat without touching the quote.
  await expect(card.locator(".qchip")).toHaveCount(0);
  const asks = page.locator("#ask-chips");
  await expect(asks.locator(".qchip")).toHaveCount(4);
  await asks.getByRole("button", { name: "Show the materials" }).click();
  await expect(page.locator(".listing").last()).toContainText("Cedar slats");
  await expect(page.locator(".qcard")).toHaveCount(1);
  await page.getByRole("button", { name: "Show the hours" }).click();
  await expect(page.locator(".listing").last()).toContainText("Prepare and install slats");
  await page.reload();
  await expect(page.locator(".listing")).toHaveCount(2);
  // A chat message changes the numbers and the table updates.
  const price = async () => Number((await page.locator(".qcard").last().locator("tr", { hasText: "Price before tax" }).innerText()).replace(/[^0-9.]/g, ""));
  const before = await price();
  await page.getByRole("textbox", { name: "Message DemoShop" }).fill("put profit at 30%");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator(".qcard")).toHaveCount(2);
  await expect(page.locator(".qcard").last().locator("tr", { hasText: "Profit" })).toContainText(/(29\.\d|30)%/);
  expect(await price()).toBeGreaterThan(before);
  await expect(page.locator(".quote-history")).toHaveCount(1);
  // Undo restores the earlier quote.
  await page.getByRole("button", { name: "Undo last change" }).click();
  await expect.poll(price).toBe(before);
  await page.getByRole("button", { name: "Business costs" }).click();
  await page.getByLabel("Material waste (%)",{exact:true}).fill("8");
  await page.getByRole("button", { name: "Save settings" }).click();
  await page.getByRole("button", { name: "Business costs" }).click();
  await expect(page.getByLabel("Material waste (%)",{exact:true})).toHaveValue("8");
  await page.getByRole("button", { name: "Close settings" }).click();
  await page.screenshot({ path: ".context/chat-desktop.png", fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("body")).toHaveJSProperty("scrollWidth", 390);
  await expect(page.getByRole("textbox", { name: "Message DemoShop" })).toBeVisible();
  await page.screenshot({ path: ".context/chat-mobile.png", fullPage: true });
  expect(errors).toEqual([]);
});
test("failed requests show retry and keep composer usable", async ({
  page,
}) => {
  await page.goto("/quotes.html");
  await page.getByRole("textbox", { name: "Message DemoShop" }).fill("fail");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(
    page.getByRole("button", { name: "Retry last message" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeEnabled();
});
test('agent asks in plain chat and replies use the main composer',async({page})=>{
 await page.goto('/quotes.html');await page.getByLabel('Message DemoShop').fill('Staircase rebuild');await page.getByRole('button',{name:'Send message'}).click();
 await expect(page.locator('.message-copy').last()).toContainText('How many steps?');
 await expect(page.locator('.message-copy').last()).toContainText('How many steps?');await expect(page.locator('.chat-question')).toHaveCount(0);await expect(page.locator('#quick-details')).toBeHidden();
 await page.getByLabel('Message DemoShop').fill('13 steps, replace the whole staircase, no railing.');await page.getByRole('button',{name:'Send message'}).click();
 await expect(page.locator('.user-text').last()).toContainText('13 steps');await expect(page.getByRole('button',{name:'Generate quote'})).toBeVisible();
});

test('custom answers are normal chat replies without internal form markers',async({page})=>{
 await page.goto('/quotes.html');await page.getByLabel('Message DemoShop').fill('Staircase rebuild');await page.getByRole('button',{name:'Send message'}).click();
 await expect(page.locator('.message-copy').last()).toContainText('How many steps?');
 await page.getByLabel('Message DemoShop').fill('Just the treads and bottom two risers.');await page.getByRole('button',{name:'Send message'}).click();
 await expect(page.locator('.user-text').last()).toHaveText('Just the treads and bottom two risers.');await expect(page.getByRole('button',{name:'Generate quote'})).toBeVisible();
});

test('partial answers can be sent conversationally',async({page})=>{
 await page.goto('/quotes.html');await page.getByLabel('Message DemoShop').fill('Staircase rebuild');await page.getByRole('button',{name:'Send message'}).click();
 await expect(page.locator('.message-copy').last()).toContainText('How many steps?');
 await page.getByLabel('Message DemoShop').fill('13 steps; not sure about the rest.');await page.getByRole('button',{name:'Send message'}).click();await expect(page.locator('.user-text').last()).toContainText('13 steps');await expect(page.getByRole('button',{name:'Generate quote'})).toBeVisible();
});

test("real brand assets load and reduced motion keeps intake and generation usable", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/quotes.html");
  await expect(page.locator(".brand img")).toHaveAttribute(
    "src",
    "/brand/logo.svg",
  );
  expect(
    await page.locator(".brand img").evaluate((img) => img.naturalWidth),
  ).toBeGreaterThan(0);
  await expect(page.locator(".example img")).toHaveCount(3);
  const missing = await page
    .locator(".example img")
    .evaluateAll(
      (imgs) => imgs.filter((i) => !i.complete || !i.naturalWidth).length,
    );
  expect(missing).toBe(0);
  await page
    .getByRole("textbox", { name: "Message DemoShop" })
    .fill("Staircase rebuild");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator('.message-copy').last()).toContainText('How many steps?');
  await expect(page.locator(".qcard")).toHaveCount(0);
  await expect(page.locator("#quick-details")).toHaveCSS(
    "animation-name",
    "none",
  );
  await page.getByLabel("Message DemoShop").fill("13 steps");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(
    page.getByRole("button", { name: "Generate quote" }),
  ).toBeVisible();
  await expect(page.locator(".qcard")).toHaveCount(0);
  const generation = page.waitForRequest(
    (r) =>
      r.url().endsWith("/messages") && r.postDataJSON()?.generateQuote === true,
  );
  await page.getByRole("button", { name: "Generate quote" }).click();
  await generation;
  await expect(page.locator(".qcard")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Generate quote" }),
  ).not.toBeVisible();
});
test("desktop sidebar collapses, remembers preference and keeps phone navigation independent", async ({
  page,
}) => {
  await page.goto("/quotes.html");
  const toggle = page.getByRole("button", { name: "Toggle conversations" });
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await toggle.click();
  await expect(page.locator("#sidebar")).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect
    .poll(() =>
      page
        .locator("main")
        .evaluate((el) => Math.round(el.getBoundingClientRect().left)),
    )
    .toBe(0);
  await page.reload();
  await expect(page.locator("#sidebar")).toBeHidden();
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#sidebar")).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("#sidebar")).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(page.locator("#sidebar")).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator("#sidebar")).toBeHidden();
  await expect(toggle).toBeFocused();
  await expect(page.locator("body")).toHaveJSProperty("scrollWidth", 390);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(page.locator("#sidebar")).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
});
test("asking where prices come from lists the sources, not scraped page dumps", async ({ page }) => {
  await page.goto("/quotes.html");
  await page.getByRole("textbox", { name: "Message DemoShop" }).fill("Wall estimate");
  await page.getByRole("button", { name: "Send message" }).click();
  await page.getByRole("button", { name: "Generate quote" }).click();
  await expectQuote(page);
  await page.getByRole("textbox", { name: "Message DemoShop" }).fill("Where do the prices come from?");
  await page.getByRole("button", { name: "Send message" }).click();
  const sources = page.locator(".listing").last();
  await expect(sources).toContainText("Cedar slats");
  await expect(sources.getByRole("link").first()).toHaveAttribute("href", "https://example.com/products/cedar");
  await expect(page.getByText("UNRELATED SCRAPED NAVIGATION NOISE")).toHaveCount(0);
  await expect(page.getByText("UNRELATED BACKGROUND PAGE TEXT")).toHaveCount(0);
  await page.getByRole("button", { name: "What should I double-check?" }).click();
  await expect(page.locator(".listing").last()).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("body")).toHaveJSProperty("scrollWidth", 390);
});
test("orb appears while working and disappears after success or failure", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await page.route("**/api/chats/*/messages", async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto("/quotes.html");
  const orb = page.locator(
    '[data-message-orb][data-live="true"] [data-slot="ai-orb"]',
  );
  await expect(orb).toHaveCount(0);
  await page
    .getByRole("textbox", { name: "Message DemoShop" })
    .fill("Staircase rebuild");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(orb).toHaveAttribute("data-state", "streaming");
  await expect(orb).toHaveAttribute("data-orb", "composing");
  await expect(page.locator(".pending-answer > .message-orb")).toBeVisible();
  await expect(page.locator(".agent-inline-status")).toContainText("Checking");
  await expect(page.locator(".user-text").last()).toContainText(
    "Staircase rebuild",
  );
  await page.waitForTimeout(200);
  const canvas = orb.locator("canvas");
  const pixels = await canvas.evaluate((c) => c.toDataURL());
  await page.waitForTimeout(150);
  expect(await canvas.evaluate((c) => c.toDataURL())).toBe(pixels);
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    const alignment = await page.locator(".pending-answer").evaluate((el) => {
      const logo = el.querySelector(".message-orb").getBoundingClientRect();
      const text = el.querySelector(".agent-inline-status").getBoundingClientRect();
      return { offset: Math.abs(logo.y + logo.height / 2 - text.y - text.height / 2), gap: text.x - logo.right };
    });
    expect(alignment.offset).toBeLessThan(1);
    expect(alignment.gap).toBeGreaterThanOrEqual(10);
    await expect(page.locator(".agent-inline-status")).toHaveCSS("animation-name", "none");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect(page.locator(".agent-inline-status")).toHaveCSS("animation-name", "thinking-sweep");
    await page.screenshot({ path: `.context/thinking-${viewport.width}.png` });
    await page.emulateMedia({ reducedMotion: "reduce" });
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator("#motion-toggle")).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.screenshot({ path: ".context/premium-streaming.png" });
  release();
  await expect(page.locator('.message-copy').last()).toContainText('How many steps?');
  await expect(page.locator(".message.assistant [data-message-orb]")).toHaveCount(0);
  await expect(orb).toHaveCount(0);
  await expect(page.locator(".assistant-name")).toHaveCount(0);
  await expect(page.locator("#agent-dock")).toHaveCount(0);
  await expect(page.locator(".agent-presence")).toHaveCount(0);
  await expect(page.locator(".pending-answer")).toHaveCount(0);
  await page
    .getByRole("textbox", { name: "Message DemoShop" })
    .fill("A follow-up");
  await expect(orb).toHaveCount(0);
  await page.getByRole("button", { name: /New estimate/ }).click();
  await expect(orb).toHaveCount(0);
  await page.getByRole("textbox", { name: "Message DemoShop" }).fill("fail");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(
    page.getByRole("button", { name: "Retry last message" }),
  ).toBeVisible();
  await expect(orb).toHaveCount(0);
  await expect(page.locator(".message.assistant [data-message-orb]")).toHaveCount(0);
});
test("pending orb keeps moving and respects reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/quotes.html");
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/chats/*/messages',async route=>{await gate;await route.continue();});
  await page.getByRole('textbox',{name:'Message DemoShop'}).fill('Wall estimate');
  await page.getByRole('button',{name:'Send message'}).click();
  const canvas = page.locator('.pending-answer [data-slot="ai-orb"] canvas');
  await expect(canvas).toBeVisible();
  await page.waitForTimeout(5300);
  const moving = await canvas.evaluate((c) => c.toDataURL());
  await page.waitForTimeout(200);
  expect(await canvas.evaluate((c) => c.toDataURL())).not.toBe(moving);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(300);
  const frozen = await canvas.evaluate((c) => c.toDataURL());
  await page.waitForTimeout(200);
  expect(await canvas.evaluate((c) => c.toDataURL())).toBe(frozen);
  await expect(page.locator("#motion-toggle")).toHaveCount(0);
  release();
  await expect(page.locator(".pending-answer")).toHaveCount(0);
});

test('missing supplier prices show as allowances in the card and the materials list', async ({page}) => {
  const {calculateQuote}=await import('../../src/quote.mjs');
  const quote=calculateQuote({title:'Maple tread planning estimate',location:'Vancouver',assumptions:['13 treads; assume 36-inch stock size for budgeting only.'],planningHourlyRate:{low:50,high:90,basis:'AI labor allowance; not a confirmed DemoShop rate.'},labor:[{task:'Replace treads',hoursLow:10,hoursHigh:20,basis:'Provisional hours',sourceId:null,excerpt:null}],materials:[{item:'Maple tread',quantity:13,unit:'each',unitPrice:null,currency:'unknown',sourceId:null,excerpt:null,allowance:{low:70,high:140,basis:'AI CAD allowance per unfinished 36-inch maple tread; confirm size and supplier.'}}]},[]);
  await page.route(/\/api\/chats\/[^/]+$/, route => route.fulfill({contentType:'application/json',body:JSON.stringify({id:route.request().url().split('/').at(-1),title:'Planning test',messages:[{id:'fallback-test',role:'assistant',text:'Planning estimate below.',stage:'quoted',quote,sources:[]}]})}));
  await page.route('**/api/chats/*/messages',route=>route.fulfill({contentType:'application/x-ndjson',body:JSON.stringify({type:'message',message:{id:'fallback-test',role:'assistant',text:'Planning estimate below.',stage:'quoted',quote,sources:[]}})+'\n'}));
  await page.goto('/quotes.html');
  await page.getByRole('textbox',{name:'Message DemoShop'}).fill('Estimate 13 maple stair treads');
  await page.getByRole('button',{name:'Send message'}).click();
  await expectQuote(page);
  await expect(page.locator('.qcard').locator('tr',{hasText:'Materials'}).first()).toBeVisible();
  await expect(page.locator('.qcard')).not.toContainText('still to confirm');
  await page.setViewportSize({width:390,height:844});
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth',390);
});
test('a new project after an existing quote asks questions above the composer before pricing', async({page})=>{
 await page.goto('/quotes.html');
 await page.getByRole('textbox',{name:'Message DemoShop'}).fill('Wall estimate');
 await page.getByRole('button',{name:'Send message'}).click();
 await page.getByRole('button',{name:'Generate quote'}).click();
 await expect(page.locator('.qcard')).toHaveCount(1);
 await page.getByRole('textbox',{name:'Message DemoShop'}).fill('Staircase rebuild');
 await page.getByRole('button',{name:'Send message'}).click();
 await expect(page.locator('.message-copy').last()).toContainText('How many steps?');
 await page.getByLabel('Message DemoShop').fill('13 steps, treads only, no railing.');await page.getByRole('button',{name:'Send message'}).click();
 await skipStairQuestions(page);
 await expect(page.getByRole('button',{name:'Generate quote'})).toBeVisible();
 await expect(page.locator('.qcard')).toHaveCount(1);
});


test('measurements and scope corrections are sent through the main chat',async({page})=>{
 await page.goto('/quotes.html');await page.getByLabel('Message DemoShop').fill('Wall quote');
 await page.getByRole('button',{name:'Send message',exact:true}).click();await page.getByRole('button',{name:'Generate quote',exact:true}).click();
 await expect(page.locator('.qcard')).toHaveCount(1);
 await expect(page.locator('.project-overview')).toHaveCount(0);
 const prompt=page.getByLabel('Message DemoShop');
 await expect(prompt).toHaveAttribute('placeholder','Ask a question or describe a change…');
 const text='The wall is 10 ft wide. Use a painted finish instead.';
 await prompt.fill(text);
 const request=page.waitForRequest(r=>r.url().endsWith('/messages')&&r.method()==='POST');
 await page.getByRole('button',{name:'Send message',exact:true}).click();
 const payload=(await request).postDataJSON();expect(payload.text).toBe(text);expect(payload.revision).toBeUndefined();
 await expect(page.locator('.message.user').last()).toContainText(text);
 await expect(page.getByRole('button',{name:'Generate quote',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Generate quote',exact:true}).click();
 await expect(page.locator('.qcard')).toHaveCount(2);
});

test('photos can be added, removed, dropped and sent without text; observations persist',async({page})=>{
 await page.goto('/quotes.html');
 await page.locator('#photo-input').setInputFiles('public/brand/accent-wall.webp');
 await expect(page.locator('.photo-preview')).toHaveCount(1);
 await page.getByRole('button',{name:'Remove photo 1',exact:true}).click();
 await expect(page.locator('.photo-preview')).toHaveCount(0);
 const {readFile}=await import('node:fs/promises');
 const bytes=[...await readFile('public/brand/accent-wall.webp')];
 await page.evaluate(bytes=>{
  const transfer=new DataTransfer();transfer.items.add(new File([new Uint8Array(bytes)],'wall.webp',{type:'image/webp'}));
  document.querySelector('main').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));
 },bytes);
 await expect(page.locator('.photo-preview')).toHaveCount(1);
 await expect(page.getByRole('button',{name:'Add photos',exact:true})).toBeEnabled();
 await page.screenshot({path:'.context/photos-upload-desktop.png',animations:'disabled'});
 const request=page.waitForRequest(r=>r.url().endsWith('/messages') && r.method()==='POST');
 await page.getByRole('button',{name:'Send message',exact:true}).click();
 const payload=(await request).postDataJSON();
 expect(payload.photos).toHaveLength(1);expect(payload.photos[0].mediaType).toBe('image/jpeg');
 expect(payload.generateQuote).toBe(false);
 await expect(page.locator('.photo-analysis')).toHaveCount(0);
 await expect(page.locator('.message-copy').last()).toContainText('How wide and high is the wall?');
 await expect(page.locator('.message-photos img')).toHaveCount(1);
 await expect(page.locator('.qcard')).toHaveCount(0);
 await page.reload();
 await expect(page.locator('.photo-analysis')).toHaveCount(0);
 await expect(page.locator('.message-copy').last()).toContainText('How wide and high is the wall?');
 await expect(page.locator('.message-photos img')).toHaveCount(1);
 await page.setViewportSize({width:390,height:844});
 await expect(page.locator('body')).toHaveJSProperty('scrollWidth',390);
 await page.screenshot({path:'.context/photos-analysis-mobile.png',animations:'disabled'});
 await page.getByLabel('Message DemoShop').fill('12 ft wide by 8 ft high, clear finish');
 await page.getByRole('button',{name:'Send message',exact:true}).click();
 await page.getByRole('button',{name:'Generate quote',exact:true}).click();
 await expect(page.locator('.qcard')).toHaveCount(1);
});

test('not sure is accepted as a normal reply',async({page})=>{
 await page.goto('/quotes.html');await page.getByLabel('Message DemoShop').fill('Staircase rebuild');await page.getByRole('button',{name:'Send message'}).click();
 await expect(page.locator('.message-copy').last()).toContainText('How many steps?');
 await page.getByLabel('Message DemoShop').fill('13 steps. Not sure about the railing.');await page.getByRole('button',{name:'Send message'}).click();await expect(page.locator('.user-text').last()).toContainText('Not sure about the railing');
});

test('long questions are complete agent messages with just one reply box',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('/quotes.html');await page.getByLabel('Message DemoShop').fill('Long question test');await page.getByRole('button',{name:'Send message'}).click();
 await expect(page.locator('.message-copy').last()).toContainText('202 cm and 228 cm');await expect(page.locator('.message-copy').last()).toContainText('which one is the total cabinet height?');
 await expect(page.locator('.chat-question')).toHaveCount(0);await expect(page.getByRole('textbox')).toHaveCount(1);
 await page.screenshot({path:'.context/conversation-desktop.png',animations:'disabled'});await page.setViewportSize({width:390,height:844});await expect(page.locator('body')).toHaveJSProperty('scrollWidth',390);await page.screenshot({path:'.context/conversation-mobile.png',animations:'disabled'});expect(errors).toEqual([]);
});
