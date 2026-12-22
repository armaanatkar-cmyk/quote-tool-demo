import test from 'node:test';
import assert from 'node:assert/strict';
import { confirmedIntake, seedIntake, aboutStairs } from '../src/intake-facts.mjs';
import { accuracySchema } from '../src/accuracy.mjs';
test('carry explicit user facts forward without promoting assistant assumptions or ambiguous steps',()=>{
 const facts=[{key:'scope',value:'new_structure',evidence:'Entire staircase'},{key:'totalRiseIn',value:108,evidence:'9 feet total rise'},{key:'treads',value:15,evidence:'15 steps'},{key:'widthIn',value:42,evidence:'Assume 42 inches wide'},{key:'species',value:'red_oak',evidence:'Oak'}];
 const result=confirmedIntake(accuracySchema.parse({}),facts,[{role:'user',text:'Entire staircase, 15 steps, 9 feet total rise, Oak'},{role:'assistant',text:'Assume 42 inches wide'}]);
 assert.equal(result.stair.scope,'new_structure');assert.equal(result.stair.totalRiseIn,108);
 assert.equal(result.stair.treads,null);assert.equal(result.stair.widthIn,null);assert.equal(result.stair.species,'unknown');
});
test('older chats retain explicit scope and rise while keeping step count ambiguous',async()=>{
 const {seedIntake}=await import('../src/intake-facts.mjs');
 const a=seedIntake(accuracySchema.parse({}),[{role:'user',text:'Entire staircase, 15 steps 9nfeet total rise'},{role:'assistant',text:'42 inches wide'}]);
 assert.equal(a.stair.scope,'new_structure');assert.equal(a.stair.totalRiseIn,108);assert.equal(a.stair.treads,null);assert.equal(a.stair.widthIn,null);
});

test('"30 in wide" about a cabinet is never saved as a stair width, whether seeded from the chat or reported by the model',()=>{
 const blank=accuracySchema.parse({}).stair;
 for(const text of ['Build a pantry cabinet 30 in wide, 84 in tall','a 4 ft wide bookcase with 9 ft total rise ceiling','closet 8 ft wide, treads of oak shelves']){
  const seeded=accuracySchema.parse(seedIntake(accuracySchema.parse({}),[{role:'user',text}])).stair;
  if(!aboutStairs(text))assert.deepEqual(seeded,blank,text);
 }
 const fromModel=confirmedIntake(accuracySchema.parse({}),[{key:'widthIn',value:30,evidence:'30 in wide'}],[{role:'user',text:'pantry 30 in wide'}]);
 assert.equal(fromModel.stair.widthIn??null,null);
});
test('real staircase conversations still seed stair facts; cabinets under the stairs do not',()=>{
 const seeded=accuracySchema.parse(seedIntake(accuracySchema.parse({}),[{role:'user',text:'Whole staircase, 42 inches wide, 9 ft total rise'}])).stair;
 assert.equal(seeded.scope,'new_structure');assert.equal(seeded.widthIn,42);assert.equal(seeded.totalRiseIn,108);
 assert.equal(aboutStairs('pull-out storage under the stairs, 30 in wide'),false);
 assert.equal(aboutStairs('under-stair cabinet'),false);
 assert.equal(aboutStairs('rebuild the staircase and add a cabinet under the stairs'),true);
 assert.equal(aboutStairs('replace the treads only'),true);
 assert.equal(aboutStairs('hi'),false);
});
