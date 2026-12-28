import test from 'node:test';
import assert from 'node:assert/strict';
import { ALERT_SESSION_KEY, hiddenKey, readPreference, workAlertRows } from '../src/utils/staffWorkAlerts.js';

const today = '2026-12-28';
const base = {
  today,
  reports: { data: [] }, contracts: { data: 0 }, progress: { count: 0 },
};

test('login prompt respects the existing daily key without hiding the work list', () => {
  const local = new Map();
  const session = new Map();
  const storage = {
    localStorage: { getItem: key => local.get(key) },
    sessionStorage: { getItem: key => session.get(key) },
  };
  const pref = (user = 'staff', day = today) => readPreference(user, day, storage);
  assert.equal(pref().login, true);
  session.set(ALERT_SESSION_KEY, 'staff');
  assert.equal(pref().login, false);
  assert.equal(pref('staff', '2026-12-29').login, false);
  session.clear();
  assert.equal(pref().login, true);
  local.set('constructionManagementMainWorkAlertHidden:staff:2026-12-28', '1');
  assert.equal(pref().login, false);
  assert.equal(pref().hidden, true);
  assert.equal(pref('other').login, true);
  assert.equal(pref('staff', '2026-12-29').login, true);
  assert.deepEqual(workAlertRows(base).filter(row => row.pending).map(row => row.view), ['daily', 'progress-input']);
  local.delete(hiddenKey('staff', today));
  assert.equal(pref().login, true);
});

test('a monthly missing contract is counted by person and is one actionable category', () => {
  const reports = { data: [
    { date: '26.12.27', workers: [{ name: 'A' }, { name: 'B' }] },
    { date: '26.12.28', workers: [{ name: 'A' }] },
  ] };
  const rows = workAlertRows({ ...base, reports, progress: { count: 5 }, contracts: { data: 2 } });
  assert.deepEqual(rows.map(row => row.pending), [false, false, true]);
  assert.equal(rows[2].detail, '2명 미작성');
  assert.deepEqual(workAlertRows({ ...base, reports: null, contracts: null })
    .map(row => row.view), ['progress-input']);
});

test('partial failures do not become completed tasks or inflate missing counts', () => {
  const failed = { error: new Error('offline') };
  assert.deepEqual(workAlertRows({ ...base, reports: failed }).map(row => row.pending), [null, true, false]);
  assert.deepEqual(workAlertRows({ ...base, contracts: failed, progress: failed })
    .map(row => row.pending), [true, null, null]);
  assert.deepEqual(workAlertRows({ ...base, reports: { data: [{ date: today, today_task: '작업 없음' }] },
    progress: { count: 1 } }).map(row => row.pending), [false, false, false]);
});

test('contract-only and permission-denied alerts do not require daily report access', () => {
  const rows = workAlertRows({ today, contracts: { data: 3 } });
  assert.deepEqual(rows.map(row => row.detail), ['3명 미작성']);
  assert.equal(workAlertRows({ today, contracts: { data: null } })[0].pending, null);
  assert.deepEqual(workAlertRows({ ...base, contracts: null }).map(row => row.view), ['daily', 'progress-input']);
});
