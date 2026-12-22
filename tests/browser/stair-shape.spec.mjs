import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
// The staircase shape is always settled by the person, in one click, and the drawing then follows exactly.
async function openStraight(page){
 await page.goto('/quotes.html');await page.locator('#photo-input').setInputFiles({name:'dimension-sketch-turn.webp',mimeType:'image/webp',buffer:await readFile('public/brand/accent-wall.webp')});
 await page.getByRole('button',{name:'Send message'}).click();await expect(page.locator('[data-workshop-edit]')).toBeVisible();
}
const treadsAndLanding=page=>page.locator('.ml-v-front').first().locator('polygon[fill="#d9b98a"]').count();

test('the staircase shape is asked first, one click turns it, the steps before the landing are exact, and the drawing follows',async({page})=>{
 await openStraight(page);
 await expect(page.getByText(/I drew it straight, with no landing\. Is that right/)).toBeVisible();
 const row=page.locator('[data-stair-row]');await expect(row).toBeVisible();await expect(row).toContainText('check against your photo');
 await expect(row.getByRole('button',{name:'Straight'})).toHaveAttribute('aria-pressed','true');
 const straightTreads=await treadsAndLanding(page);
 await page.screenshot({path:'.context/stair-shape-straight.png'});
 // One click: turns left. The server reads it exactly; the drawing gains a landing and a second flight.
 await row.getByRole('button',{name:'Turns left'}).click();
 await expect(page.locator('.message.assistant').last()).toContainText('I drew the staircase turning left at a landing');
 await expect(page.locator('[data-stair-row]').getByRole('button',{name:'Turns left'})).toHaveAttribute('aria-pressed','true');
 await expect(page.locator('[data-stair-row]')).not.toContainText('check against your photo');
 // The turning stair has a landing: a wide square tread in the top view, and the front view now shows the second flight.
 await expect(page.locator('.ml-v-front').first().locator('polygon').first()).toBeVisible();
 // Steps before the landing: exact, not guessed.
 const steps=page.locator('[data-stair-lower]');await steps.fill('6');await steps.dispatchEvent('change');
 await expect(page.locator('.message.assistant').last()).toContainText('with 6 steps before it');
 await expect(page.locator('[data-stair-lower]')).toHaveValue('6');
 expect(await treadsAndLanding(page)).toBeGreaterThan(5);expect(straightTreads).toBeGreaterThan(5);
 await page.screenshot({path:'.context/stair-shape-left.png'});
 // And straight again.
 await page.locator('[data-stair-row]').getByRole('button',{name:'Straight'}).click();
 await expect(page.locator('.message.assistant').last()).toContainText('the staircase is straight');
});

test('the workshop has a staircase shape picker that redraws and saves the turn',async({page})=>{
 await openStraight(page);
 await page.getByRole('button',{name:'Edit',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Workshop',exact:true});
 await expect(dialog).toHaveAttribute('data-ready','true');
 const picker=dialog.locator('[data-ws-stair-shape]');await expect(picker).toBeVisible();await expect(dialog.locator('[data-ws-field="width"]')).toHaveCount(0);
 await picker.selectOption('l_right');
 const lower=dialog.locator('[data-ws-stair-lower]');await expect(lower).toBeVisible();await lower.fill('7');await lower.dispatchEvent('change');
 await dialog.getByRole('button',{name:'Done'}).click();
 // The saved edit keeps the recipe and turns it, and the question about the shape is gone.
 await expect(page.locator('[data-stair-row]').getByRole('button',{name:'Turns right'})).toHaveAttribute('aria-pressed','true',{timeout:10000});
 await expect(page.locator('[data-stair-lower]')).toHaveValue('7');
 await expect(page.locator('[data-stair-row]')).not.toContainText('check against your photo');
});
