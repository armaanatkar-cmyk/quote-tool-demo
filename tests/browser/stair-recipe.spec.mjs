import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
// The user's floating L staircase: it must come out as steps, a landing, a steel spine and glass, never four plain boxes.
async function openStair(page){
 await page.goto('/quotes.html');await page.locator('#photo-input').setInputFiles({name:'dimension-sketch-stair.webp',mimeType:'image/webp',buffer:await readFile('public/brand/accent-wall.webp')});
 await page.getByRole('button',{name:'Send message'}).click();await expect(page.locator('[data-workshop-edit]')).toBeVisible();
}
const colours=host=>host.locator('canvas').evaluate(c=>{const g=document.createElement('canvas');g.width=64;g.height=40;const x=g.getContext('2d');x.drawImage(c,0,0,64,40);const d=x.getImageData(0,0,64,40).data,set=new Set();for(let i=0;i<d.length;i+=4)set.add(`${d[i]>>4},${d[i+1]>>4},${d[i+2]>>4}`);return set.size;});

test('a staircase drawing shows real steps, steel and glass in the flat view and the 3D view',async({page})=>{
 await openStair(page);
 // Flat front view in the chat: many shapes in oak, steel and glass colours, not one box.
 const front=page.locator('.ml-v-front').first();await expect(front).toBeVisible();
 expect(await front.locator('polygon').count()).toBeGreaterThanOrEqual(25);
 for(const colour of ['#d9b98a','#2d3238','#bcd6ea'])expect(await front.locator(`polygon[fill="${colour}"]`).count(),colour).toBeGreaterThan(0);
 // Workshop 3D.
 await page.getByRole('button',{name:'Edit',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Workshop',exact:true});
 await expect(dialog).toHaveAttribute('data-ready','true');await dialog.getByRole('button',{name:'3D',exact:true}).click();
 const host=dialog.locator('.ws-3d');await expect(host).toHaveAttribute('data-ready','true',{timeout:20000});
 await expect(dialog.locator('.ws-3d canvas')).toBeVisible();
 await page.waitForTimeout(800);
 expect(await colours(host)).toBeGreaterThan(14);
 await page.screenshot({path:'.context/stair-recipe-3d.png'});
});
