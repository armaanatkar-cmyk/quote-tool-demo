import test from 'node:test';
import assert from 'node:assert/strict';
import {customerPrice,printHtml} from '../src/print.mjs';
const base={title:'Slat wall',location:'Vancouver',demo:false,assumptions:['Wall is 12 ft by 8 ft.','No overhead or margin included.','We assume a two-person crew.','One 300 mL tube per 10 slats.','Clear topcoat is a new addition: two coats.'],labor:[{task:'Install slats'}],materials:[{item:'Pine board',quantity:45,unit:'board'},{item:'Prefinished panel',quantity:2,unit:'sheet',matchStatus:'alternative'}],
 settings:{hourlyRate:75,overheadPerHour:15,wastePercent:10,marginPercent:20},totals:{priceLow:null,priceHigh:null},budget:{low:3222.41,high:5284.16}};
test('customer price needs every business cost; uses a complete price when available',()=>{
 assert.match(customerPrice({...base,settings:{...base.settings,marginPercent:null}}).error,/profit margin/);
 assert.deepEqual(customerPrice(base),{low:3220,high:5280,label:'Estimated price',estimated:true});
 assert.equal(customerPrice({...base,totals:{priceLow:4000,priceHigh:4500}}).label,'Quoted price');
 assert.match(customerPrice({...base,demo:true}).error,/Sample/);
});
test('customer quote hides internal notes, suppliers and alternatives',()=>{
 const html=printHtml({quote:base,messageId:'abcdef1234',profile:{businessName:'Oak & Co'}});
 assert.match(html,/Oak &amp; Co/);assert.match(html,/Wall is 12 ft by 8 ft/);
 for(const hidden of [/overhead or margin/,/two-person crew/,/300 mL tube/,/Prefinished panel/,/new addition/])assert.doesNotMatch(html,hidden);
 assert.match(html,/\$3,220\.00/);assert.match(html,/\$3,381\.00/);assert.match(html,/After tax/);
});
