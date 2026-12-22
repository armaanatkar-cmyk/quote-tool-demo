import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectQuestions,questionText} from '../public/project-questions.js';
const layout={overall:{unit:'cm'},parts:[{label:'Left section',width:50.5,unit:'cm'},{label:'Centre section',width:50.5,unit:'cm'}],issues:['Right height has two handwritten numbers (202 and 228); confirm what they measure.']};
test('questions quote the ambiguous numbers, location and units',()=>{
 const text=questionText([{label:'What do the two height numbers refer to?'}],{layout});
 assert.match(text,/202 cm and 228 cm/);assert.match(text,/right side/);
});
test('suggested dimensions are offered for acceptance rather than requested as missing',()=>{
 const questions=[{label:'How wide are the left and centre sections?'}];
 assert.match(questionText(questions,{layout}),/50.5 cm for left section and 50.5 cm for centre section/);
 assert.match(questionText(questions,{layout}),/Can I use those design sizes/);
 assert.equal(projectQuestions(questions,{layout,confirmed:true}).length,0);
});
test('unknown values stay unknown and unrelated questions are preserved',()=>{
 assert.equal(questionText([{label:'How wide is the left section?'}],{layout:{...layout,parts:[{label:'Left section',width:null,unit:'cm'}]}}),'How wide is the left section?');
 assert.equal(questionText([{label:'Which finish would you like?'}],{layout}),'Which finish would you like?');
});

test('outer dimensions never answer questions about inner drawers or another component',()=>{
 assert.equal(questionText([{label:'How wide are the inner drawers in the left section?'}],{layout,confirmed:true}),'How wide are the inner drawers in the left section?');
 assert.equal(questionText([{label:'How wide is the wall?'}],{layout,confirmed:true}),'How wide is the wall?');
 assert.match(questionText([{label:'What is the total width?'}],{layout:{...layout,overall:{width:176,unit:'cm'}}}),/176 cm wide overall/);
});

test('older saved issue fragments become complete questions instead of exposing truncated text',()=>{
 const text=questionText([{label:'Please clarify: Right height has two handwritten numbers (202 and 228); 228 cm is tentativ'}],{layout});
 assert.match(text,/202 cm and 228 cm/);assert.ok(text.endsWith('?'));assert.doesNotMatch(text,/tentativ|Please clarify/);
});
