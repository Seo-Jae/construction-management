import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canRequestLaborApproval, laborCloseBlock, validLaborLine} from '../src/utils/laborApproval.js';
import {getInboxRows} from '../src/utils/approvalInboxView.js';
import {submitWorkbookMonthClose} from '../src/utils/laborWorkbookMonthClose.js';

test('one to three ordered, distinct and eligible approvers', () => {
  const people = ['a','b','c','d'].map(user_id => ({user_id}));
  for (const ids of [['a'],['b','a'],['b','a','c']]) assert.equal(validLaborLine(ids,people), true);
  for (const ids of [[],['a',''],['b','b'],['not-eligible'],['a','b','c','d']]) {
    assert.equal(validLaborLine(ids,people), false);
  }
});

test('only the final approval of an unchanged document enables existing closers', () => {
  for (const status of ['draft','pending','rejected','cancelled','approved','loading','error','stale',undefined]) {
    assert.equal(canRequestLaborApproval(status), ['draft','rejected','cancelled'].includes(status));
    for (const canCloseMonth of [true,false]) for (const dirty of [true,false]) {
      assert.equal(!laborCloseBlock({status,dirty,canCloseMonth}),
        status==='approved' && canCloseMonth && !dirty);
    }
  }
});

test('an earlier approval does not hide a rejection or count a voided labor round as approved', () => {
  const items=['rejected','cancelled','approved'].map(status => ({
    item_kind:'approver', status:'approved', approval_requests:{report_type:'labor',status},
  }));
  const result = getInboxRows({items,filter:'rejected',days:0});
  assert.deepEqual(result.visible,[items[0]]);
  assert.equal(result.counts['approval-completed'],1);
  assert.equal(result.counts.all,3);
});

test('closing uses the approved saved author and construction, even when someone else closes', async () => {
  const client={rpc:async (name,params)=>{
    assert.equal(name,'close_labor_workbook_month_v2');
    assert.equal(params.p_construction,null);
    assert.equal(params.p_author,null);
    assert.equal(params.p_expected_revision,7);
    return {data:{closed_month:'2026-11'}};
  }};
  const result=await submitWorkbookMonthClose(client,{project:'QA',month:'2026-11',revision:7,posting:{}});
  assert.equal(result.closed_month,'2026-11');
});
