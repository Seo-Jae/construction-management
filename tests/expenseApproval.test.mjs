import test from 'node:test';
import assert from 'node:assert/strict';
import { expensePayloadItems, normalizeExpenseItem } from '../src/utils/expenseApproval.js';
import { summarizeExpenses } from '../src/utils/expenseResolutionSummary.js';
import { getInboxItemFilter } from '../src/utils/approvalInboxView.js';

test('expense snapshot round trip keeps the toll and its fuel charge exactly once', () => {
  const row = normalizeExpenseItem({
    expense_date: '2026-12-01', category: 'toll', amount: '4,200', description: '12',
    fuel_amount: '18,400', origin: 'A', destination: 'B', destination_time: '12:30:00',
  });
  const snapshot = expensePayloadItems([row, normalizeExpenseItem({})]);
  assert.equal(snapshot.length, 1);
  assert.equal(snapshot[0].amount, 4200);
  const reopened = snapshot.map(normalizeExpenseItem);
  assert.equal(reopened[0].description, '12');
  assert.equal(reopened[0].destination_time, '12:30');
  assert.equal(summarizeExpenses(reopened).total, 22600);
  assert.deepEqual(expensePayloadItems(reopened), snapshot);
});

test('a later rejection is visible to an earlier approver independently of resubmission', () => {
  const step = status => ({item_kind: 'approver', status: 'approved',
    approval_requests: {report_type: 'expense', status}});
  assert.equal(getInboxItemFilter(step('rejected')), 'rejected');
  assert.equal(getInboxItemFilter(step('approved')), 'approval-completed');
});
