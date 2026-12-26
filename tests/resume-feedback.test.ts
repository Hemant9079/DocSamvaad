import assert from 'node:assert/strict';
import test from 'node:test';
import { parseFeedback } from '../lib/resume-feedback.ts';

const feedback = {id:'22222222-2222-2222-2222-222222222222', kind:'edit', context:'mixed', rating:'partial', reason:'scope'};

test('only fixed feedback fields survive validation',()=>{
  assert.deepEqual(parseFeedback({...feedback, resume:'private',userId:'other'}),feedback);
  assert.equal(parseFeedback({...feedback,rating:'accurate'})?.reason,null);
  assert.equal(parseFeedback({...feedback,reason:'private'}),null);
  assert.equal(parseFeedback({...feedback,id:'bad'}),null);
  assert.equal(parseFeedback({...feedback,reason:'toString'}),null);
});

test('score issues cannot be attached to unrelated edits',()=>{
  assert.equal(parseFeedback({...feedback,reason:'weight'}),null);
  const match = {...feedback,kind:'match',context:'medium',reason:'weight'};
  assert.deepEqual(parseFeedback(match),match);
  assert.equal(parseFeedback({...match,context:'mixed'}),null);
  assert.equal(parseFeedback({...match,rating:'incorrect',reason:''}),null);
});
