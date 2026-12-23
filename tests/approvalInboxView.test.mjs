import test from 'node:test';
import assert from 'node:assert/strict';
import { getInboxRows, inboxReducer, initialInbox } from '../src/utils/approvalInboxView.js';

const today = new Date(2026, 11, 23, 10);
const row = (id, status = 'pending', kind = 'approver', day = 23) => ({
  id, request_id: 'doc-' + id, item_kind: kind, status,
  approval_requests: { status, created_at: new Date(2026, 11, day, 9).toISOString() },
});
const items = [row('a'), row('b'), row('c', 'pending', 'requester'), row('d', 'approved'),
  row('e', 'rejected', 'requester'), row('old', 'approved', 'requester', 2)];
const load = (state, rows = items, requestedId) => inboxReducer(state, {
  type: 'loaded', result: { items: rows, stepsByRequest: {} }, today, requestedId,
});
const click = (state, id) => inboxReducer(state, { type: 'toggle', id });
const filter = (state, key, days = 7) =>
  inboxReducer(state, { type: 'filter', filter: key, days, today });

test('selecting the same row toggles details, selecting a different one switches in place', () => {
  let state = load(initialInbox);
  assert.equal(state.selectedId, 'a');
  state = click(state, 'a');
  assert.equal(state.selectedId, null);
  state = click(state, 'b');
  assert.equal(state.selectedId, 'b');
  state = click(state, 'a');
  assert.equal(state.selectedId, 'a');
  assert.equal(inboxReducer(state, { type: 'close' }).selectedId, null);
});

test('a refresh keeps a closed panel closed and an open document selected across reordering', () => {
  const state = load(initialInbox);
  assert.equal(load(click(state, 'a')).selectedId, null);
  assert.equal(load(state, [...items].reverse()).selectedId, 'a');
  assert.equal(load(state, items.slice(1)).selectedId, null);
  assert.equal(load(state, []).selectedId, null);
});

test('a direct link outside the selected period opens once and cannot override a later choice', () => {
  const open = load(initialInbox, items, 'doc-old');
  assert.equal(open.days, 0);
  assert.equal(open.selectedId, 'old');
  assert.equal(load(click(open, 'old'), items, 'doc-old').selectedId, null);
  assert.equal(load(click(open, 'b'), items, 'doc-old').selectedId, 'b');
  assert.equal(load(initialInbox, items, 'doc-b').days, 7);
});

test('status counts follow period and selection clears when a decision leaves the active filter', () => {
  const state = load(initialInbox);
  assert.deepEqual(getInboxRows(state, today).counts, {
    all: 5, 'approval-waiting': 2, 'approval-requested': 1, 'approval-completed': 1, rejected: 1,
  });
  const waiting = filter(state, 'approval-waiting');
  const decided = load(waiting, [row('a','approved'), ...items.slice(1)]);
  assert.equal(decided.selectedId, null);
  assert.deepEqual(getInboxRows(decided, today).visible.map(item => item.id), ['b']);
  assert.equal(filter(state, 'rejected').selectedId, 'e');
  assert.equal(getInboxRows(filter(state, 'all', 0), today).counts.all, 6);
});

test('requester and approver entries with the same request ID have distinct controls', () => {
  const requester = { ...row('self', 'pending', 'requester'), request_id: 'doc-a' };
  const state = load(initialInbox, [items[0], requester]);
  assert.equal(click(state, 'self').selectedId, 'self');
  assert.deepEqual(getInboxRows(filter(state, 'approval-waiting'), today).visible, [items[0]]);
  assert.deepEqual(getInboxRows(filter(state, 'approval-requested'), today).visible, [requester]);
});
