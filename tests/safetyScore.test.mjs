import test from 'node:test';
import assert from 'node:assert/strict';
import {previewScore,autoItems,reviewItems,scoreBlock,reviewForm,callScore,autoReasons} from '../src/utils/safetyScore.js';

const basis={initial:true,configured:true,due:4,sent:3,onTime:2,issues:5,done:4,timely:3};
const row={closed:true,revision:1,basis};
const full=()=>({...reviewForm(row),checks:Array(22).fill(true)});
test('5 ratios and 22 answers total exactly 100 and match the January example',()=>{
  assert.equal(autoItems.reduce((s,[,n])=>s+n,0),45);
  assert.equal(reviewItems.length*5,55);
  const f=full();
  assert.equal(previewScore({...basis,sent:4,onTime:4,done:5,timely:5},f).total,100);
  for(const i of [0,7,14])f.checks[i]=false;
  const score=previewScore(basis,f);
  assert.deepEqual(score.auto,[5,7.5,5,8,6]);
  assert.equal(score.total,79);
  assert.match(scoreBlock(row,f,score,false),/감점 사유/);
  f.reasons.fill('확인한 감점 사유');
  assert.equal(scoreBlock(row,f,score,false),'');
  assert.ok(scoreBlock(row,f,score,true));
  assert.ok(scoreBlock({...row,closed:false},f,score,false));
  assert.match(autoReasons(basis)[1],/미제출 1회/);
});
test('unanswered, zero due findings and unset periods cannot accidentally score',()=>{
  const f=full(),none={...basis,issues:0,done:0,timely:0};
  assert.equal(previewScore(none,f).total,null);
  f.zeroConfirmed=true;f.zeroNote='  ';
  assert.equal(previewScore(none,f).total,null);
  f.zeroNote='점검 기록 확인';
  assert.equal(previewScore(none,f).autoScore,37.5);
  assert.equal(previewScore(basis,f).autoScore,31.5);
  assert.equal(previewScore({...basis,due:0},f).total,null);
  assert.equal(previewScore(none,reviewForm({})).hqScore,null);
  f.checks.fill(false);
  assert.equal(previewScore(basis,f).hqScore,0);
  assert.deepEqual(previewScore({...basis,due:3,sent:2,onTime:1},f).auto,[5,6.7,3.3,8,6]);
});
test('publish submits only current evidence and reviewed revision',async()=>{
  const api={rpc:async(name,args)=>{
    assert.equal(name,'safety_month_score_v1');
    assert.deepEqual(args,{p_site:'현장',p_action:'publish',p_month:'2026-12-01',p_input:{basis,revision:1}});
    return {data:{mode:'hq'}};
  }};
  await callScore(api,'publish','현장','2026-12',row,full());
});
