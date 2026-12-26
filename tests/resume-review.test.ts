import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RESUME_STYLE, structuredResumeToPlainText, type StructuredResume } from '../lib/resume-document.ts';
import { planReview, checkpoint, stepVersion, type Versions } from '../lib/resume-review.ts';

const resume: StructuredResume = {
  name: 'Alex', contacts: [{label:'Site',value:'old',url:'https://old.example'}],
  sections: [{kind:'entries', heading:'Projects', entries:[{title:'Tool', bullets:['A','B']}]}],
};
const original = {resume, text:structuredResumeToPlainText(resume), name:'CV', latex:'', style:DEFAULT_RESUME_STYLE};

test('partial review keeps linked contacts together and leaves both inputs intact', () => {
  const updatedResume: StructuredResume = {
    name:'Sam', contacts:[{label:'Site',value:'new',url:'https://new.example'}],
    sections:[{kind:'entries', heading:'Projects',entries:[{title:'Tool',bullets:['C','D']}]}],
  };
  const plan = planReview(original,{updatedResume,stylePatch:{accentColor:'#abcdef'},cvFileName:'New'});
  assert.equal(plan.changes.length,6);
  assert.deepEqual(plan.apply([]),{});
  assert.deepEqual(plan.apply([4]),{stylePatch:{accentColor:'#abcdef'}});
  assert.deepEqual(plan.apply([1,3,5]),{updatedResume:{
    name:'Alex',contacts:updatedResume.contacts,
    sections:[{kind:'entries',heading:'Projects',entries:[{title:'Tool',bullets:['A','D']}]}],
  },cvFileName:'New'});
  assert.deepEqual(plan.apply([0,1,2,3]).updatedResume,updatedResume);
  assert.equal(original.text,structuredResumeToPlainText(resume));
});

test('creating a structured CV still requires consent for identical text', () => {
  const plan = planReview({...original,resume:undefined},{updatedResume:resume});
  assert.equal(plan.changes.length,1);
  assert.deepEqual(plan.apply([0]),{updatedResume:resume});
});

test('protect locked LaTeX and validate each chosen subset', () => {
  const latex = '\\documentclass{article}\n\\begin{document}\nFirst\nSecond\n\\end{document}';
  const updatedLatex = latex.replace('article','book').replace('First','{Text').replace('Second','More}');
  const plan = planReview({...original,latex},{updatedLatex});
  assert.throws(()=>plan.apply([0]),/layout/);
  assert.throws(()=>plan.apply([1]),/layout/);
  assert.deepEqual(plan.apply([]),{});
});

test('history caps at twenty edits and branches after undo', () => {
  let history: Versions<number> = {past:[],future:[]};
  for (let i=0;i<25;i++) history=checkpoint(history,i);
  assert.equal(history.past.length,20);
  const undo=stepVersion(history,25,'undo')!;
  assert.equal(undo.target,24);
  assert.equal(stepVersion(undo.next,24,'redo')?.target,25);
  assert.equal(stepVersion(checkpoint(undo.next,24),26,'redo'),undefined);
});
