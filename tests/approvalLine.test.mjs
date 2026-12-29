import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialApprovalLine, validApprovalLine, editApprovalLine, loadApprovalLine, saveApprovalLine} from '../src/utils/approvalLine.js';

const members = ['a','b','c'].map(userId => ({userId}));
const candidates = members.map(({userId}) => ({user_id:userId,full_name:userId}));
function testClient() {
  const presets = new Map();
  return {rpc:async (name,args={}) => {
    if (name === 'list_report_approval_candidates') return {data:candidates};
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
  assert.deepEqual((await open()).ids,[]);
  await saveApprovalLine(client,'현장1','proposal',['a','b'],[]);
  const {ids} = await open();
  assert.deepEqual(ids,['a','b']);
  const custom = editApprovalLine(ids,0,'c');
  assert.deepEqual(custom,['c','b']);
  assert.deepEqual((await open(custom)).ids,custom);
  assert.deepEqual((await open()).ids,['a','b']);
  assert.deepEqual((await loadApprovalLine(client,'현장2','proposal',[])).ids,[]);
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
