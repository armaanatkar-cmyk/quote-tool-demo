import test from 'node:test';
import assert from 'node:assert/strict';
import {coerceLayout,layoutReview,scopeInventory,applyLayoutEdits} from '../src/measured-layout.mjs';
import {editLayout} from '../src/agent.mjs';
const layout=()=>({source:'storage.png',title:'Pull-out storage',arrangement:'side_by_side',overall:{width:100,height:200,depth:90,unit:'cm'},parts:[{label:'Right tall cabinet',width:100,height:200,depth:90,unit:'cm',quantity:1,kind:'cabinet',fronts:{kind:'pull-outs',count:1},stack:[{kind:'pull-out',height:null}],shelves:0,interior:{rearShelves:3,rearDepth:35,unit:'cm',contents:['table_extensions','mop']}}],issues:[]});
test('rear storage survives schema coercion, review and workshop edits; scope includes shelves, not supplied props',()=>{
 const input=layout(),clean=coerceLayout(input);assert.deepEqual(clean.parts[0].interior,input.parts[0].interior);
 const reviewed=layoutReview(clean);assert.deepEqual(reviewed.layout.parts[0].interior,input.parts[0].interior);
 const inv=scopeInventory(reviewed.layout);assert.equal(inv.doors,0);assert.match(inv.text,/3 fixed rear shelves/);assert.match(inv.text,/stored items, not supplied/);
 const edited=applyLayoutEdits(reviewed.layout,{unit:'cm',overall:{width:100,height:200,depth:90},parts:[{width:101,height:200,depth:90,quantity:1}]});assert.deepEqual(edited.parts[0].interior,input.parts[0].interior);
});
test('interior-only shelf instructions cannot turn the existing pull-out into a door or change its outside sizes',async()=>{
 const input=layout();const wrong=structuredClone(input);wrong.parts[0].fronts={kind:'doors',count:1};wrong.parts[0].stack=[{kind:'door',height:null}];wrong.parts[0].depth=35;
 const result=await editLayout(input,'At the back add 3 shelves about 35 cm deep and room for a mop.',null,async()=>({request:true,changed:true,layout:wrong,reply:'Updated storage.'}));
 assert.equal(result.layout.parts[0].fronts.kind,'pull-outs');assert.equal(result.layout.parts[0].stack[0].kind,'pull-out');assert.equal(result.layout.parts[0].depth,90);
});

test('reference organizer retains every reference compartment across review and unit changes',()=>{
 const input=layout();input.parts[0].interior={design:'reference_organizer',rearShelves:4,rearDepth:35.6,unit:'cm',contents:['table_extensions','mop'],tableSlot:{width:12.7,depth:55.9,height:129.5},applianceWidth:38.1,upperShelf:{width:38,depth:50,height:134}};
 const checked=layoutReview(coerceLayout(input)).layout;
 assert.deepEqual(checked.parts[0].interior,input.parts[0].interior);
 const edited=applyLayoutEdits(checked,{unit:'in',overall:{width:40,height:80,depth:36},parts:[{width:40,height:80,depth:36,quantity:1}]});
 assert.deepEqual(edited.parts[0].interior,input.parts[0].interior,'reference dimensions keep their own unit');
 const scope=scopeInventory(checked);assert.match(scope.text,/4 rear shelves on the moving organizer/);assert.match(scope.text,/full-depth sliding organizer/);assert.doesNotMatch(scope.text,/fixed rear shelves/);
});
