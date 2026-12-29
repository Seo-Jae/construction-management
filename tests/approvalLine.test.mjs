import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialApprovalLine, validApprovalLine, editApprovalLine, loadApprovalLine, saveApprovalLine} from '../src/utils/approvalLine.js';

const members = ['a','b','c'].map(userId => ({userId}));
const candidates = members.map(({userId}) => ({user_id:userId,full_name:userId}));
function testClient() {
  const presets = new Map();
  return {rpc:async (name,args={}) => {
    if (name === 'designated_report_approvers_v1') return {data:candidates.map((row,i)=>({...row,approval_order:i+1}))};
    if (name === 'labor_approval_candidates_v1') return {data:candidates.slice(0,2)};
    const key = JSON.stringify([args.p_project,args.p_type]);
    const ids = presets.get(key) || [];
    if (name === 'get_default_approval_line_v1') return {data:ids};
    assert.equal(name,'set_default_approval_line_v1');
    if (args.p_expected.join() !== ids.join()) return {error:new Error('다른 창')};
    presets.set(key,args.p_ids);
    return {data:args.p_ids};
  }};
}

test('the requested document line wins over a personal preset and never alters it', async () => {
  const client = testClient();
  const open = (line=[]) => loadApprovalLine(client,'현장1','proposal',line);
  assert.deepEqual((await open()).ids,['a','b','c']);
  await saveApprovalLine(client,'현장1','proposal',['a','b'],[]);
  const {ids} = await open();
  assert.deepEqual(ids,['a','b']);
  const custom = editApprovalLine(ids,0,'c');
  assert.deepEqual(custom,['c','b']);
  assert.deepEqual((await open(custom)).ids,custom);
  assert.deepEqual((await open()).ids,['a','b']);
  assert.deepEqual((await loadApprovalLine(client,'현장2','proposal',[])).ids,['a','b','c']);
  assert.deepEqual((await loadApprovalLine(client,'현장1','labor',[])).ids,[]);
});

test('replacing and removing a preset require the last known order', async () => {
  const client=testClient();
  const save=(ids,prior)=>saveApprovalLine(client,'현장1','labor',ids,prior);
  await save(['a','b'],[]);
  await save(['b','a'],['a','b']);
  await assert.rejects(save([],['a','b']),/다른 창/);
  assert.deepEqual((await loadApprovalLine(client,'현장1','labor',[])).ids,['b','a']);
  await save([],['b','a']);
  assert.deepEqual((await loadApprovalLine(client,'현장1','labor',[])).ids,[]);
});

for (const type of ['proposal','expense']) test(type+' uses live ranks without inventing a member for an unlinked slot', async()=>{
  let released = false;
  const client = {rpc:async(name,args)=>{
    if(name==='get_default_approval_line_v1')return {data:[]};
    assert.deepEqual(args,type==='expense'?{p_project:'A'}:{p_project:'A',p_type:type});
    assert.equal(name,type==='expense'?'expense_reviewers_v1':'designated_report_approvers_v1');
    return {data:[{approval_order:3,reason:'계정 미연결'},
      ...released?[]:[{user_id:'b',approval_order:2}],{user_id:'a',approval_order:1}]};
  }};
  const open=(line=[])=>loadApprovalLine(client,'A',type,line);
  assert.deepEqual((await open()).ids,['a','b']);
  assert.equal((await open()).candidates[0].canReceive,type!=='expense');
  released=true;
  assert.deepEqual((await open()).ids,['a']);
  assert.equal((await open(['b','a'])).source,'invalid');
  released=false;
  assert.deepEqual((await open()).ids,['a','b']);
  assert.deepEqual((await open()).gaps,['3순위 계정 미연결']);
  assert.deepEqual((await open(['b','a'])).ids,['b','a']);
});

test('missing or ineligible reviewers never shorten or replace a previous route silently', async () => {
  const client=testClient();
  const loaded=await loadApprovalLine(client,'현장1','labor',['a','c']);
  assert.equal(loaded.source,'invalid');
  assert.deepEqual(loaded.ids,[]);
  assert.equal(initialApprovalLine(['lost'],['a'],members).source,'invalid');
  for (const ids of [['a','a'],['a','lost','c'],['','b'],['a','b','c','d']]) {
    assert.equal(validApprovalLine(ids,members),false);
    assert.deepEqual(initialApprovalLine([],ids,members),{ids:[],source:'invalid'});
  }
  assert.deepEqual(editApprovalLine(['a','b','c'],1,''),['a']);
  assert.deepEqual(editApprovalLine(['a'],2,'b'),['a']);
  assert.deepEqual(editApprovalLine(['a','b'],0,'b'),['a','b']);
});

test('failed preset lookup keeps manual selection available without overwriting settings', async () => {
  const client={rpc:async name=>{
    if(name==='get_default_approval_line_v1')throw Error('offline');
    return {data:candidates};
  }};
  const result=await loadApprovalLine(client,'현장','proposal',[]);
  assert.equal(result.unavailable,true);
  assert.deepEqual(result.ids,[]);
  assert.ok(validApprovalLine(['a'],result.candidates));
});
