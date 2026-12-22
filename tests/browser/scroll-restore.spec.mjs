import {test,expect} from '@playwright/test';
import {calculateQuote} from '../../src/quote.mjs';
import {accuracySchema} from '../../src/accuracy.mjs';
test('refresh shows the saved position immediately, including opened quote sections',async({page})=>{
 const quote=calculateQuote({title:'Storage',location:'Vancouver',assumptions:['Painted built-in storage.'],materials:[{item:'Plywood',quantity:14,unit:'sheets',unitPrice:null,currency:'CAD',sourceId:null,excerpt:null,allowance:{low:70,high:90,basis:'Estimated plywood price pending supplier confirmation.'}}],labor:[{task:'Install cabinets',hoursLow:40,hoursHigh:50,basis:'Estimated job hours',sourceId:null,excerpt:null}]},[],{hourlyRate:75,overheadPerHour:15,wastePercent:10,marginPercent:20});
 const messages=Array.from({length:25},(_,i)=>({id:`history-${i}`,role:i%2?'assistant':'user',text:`Project discussion ${i}. `+'Measurements and finish choices for the project. '.repeat(8)}));
 messages.push({id:'old-tiers',role:'assistant',stage:'options',text:'Old budget and premium comparison',options:{tiers:[]}});
 messages.push({id:'saved-quote',role:'assistant',stage:'quoted',text:'Your quote.',quote,sources:[]});
 await page.route('**/api/chats/scroll-test',r=>r.fulfill({contentType:'application/json',body:JSON.stringify({id:'scroll-test',title:'Scroll test',messages})}));
 await page.route('**/api/chats/scroll-test/accuracy',r=>r.fulfill({contentType:'application/json',body:JSON.stringify(accuracySchema.parse({}))}));
 await page.addInitScript(()=>{
  window.__visibleChatPositions=[];
  const sample=()=>{const area=document.querySelector('#scroll-area');if(area&&document.querySelector('#thread .message')&&getComputedStyle(area).visibility==='visible')window.__visibleChatPositions.push(area.scrollTop);requestAnimationFrame(sample);};requestAnimationFrame(sample);
 });
 await page.goto('/quotes.html?chat=scroll-test');
 const quoteCard=page.locator('.qcard');await expect(quoteCard).toBeVisible();
 await expect(page.getByText('Old budget and premium comparison',{exact:true})).toHaveCount(0);
 const position=await quoteCard.locator('tr',{hasText:'Materials'}).first().evaluate(el=>{const area=document.querySelector('#scroll-area');const top=area.scrollTop+el.getBoundingClientRect().top-area.getBoundingClientRect().top-90;area.scrollTo({top,behavior:'instant'});return top;});
 await expect.poll(()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('demoshop:chat-position:scroll-test'))?.top)).toBeCloseTo(position,0);
 await page.reload();await expect(quoteCard).toBeVisible();
 await expect.poll(()=>page.locator('#scroll-area').evaluate(el=>el.scrollTop)).toBeCloseTo(position,0);
 await page.waitForTimeout(250);const visible=await page.evaluate(()=>window.__visibleChatPositions);
 expect(visible.length).toBeGreaterThan(0);
 expect(visible.every(top=>Math.abs(top-position)<2)).toBe(true);
 // The same browser tab remembers a second position on a phone-sized viewport, well above the quote.
 await page.setViewportSize({width:390,height:844});
 const middle=await page.locator('[data-message-id="history-10"]').evaluate(el=>{const area=document.querySelector('#scroll-area');const top=area.scrollTop+el.getBoundingClientRect().top-area.getBoundingClientRect().top;area.scrollTo({top,behavior:'instant'});return top;});
 await expect.poll(()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('demoshop:chat-position:scroll-test'))?.top)).toBeCloseTo(middle,0);
 await page.reload();await expect(page.locator('[data-message-id="history-10"]')).toBeVisible();
 await expect.poll(()=>page.locator('#scroll-area').evaluate(el=>el.scrollTop)).toBeCloseTo(middle,0);
});
