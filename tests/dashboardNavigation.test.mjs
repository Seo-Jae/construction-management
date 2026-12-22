import test from 'node:test';
import assert from 'node:assert/strict';
import { dashboardNavigation } from '../src/utils/dashboardNavigation.js';

test('담당자 Dashboard opens the assigned site even with overview access', () => {
  assert.deepEqual(dashboardNavigation('담당자', () => true), {
    primary: { value: 'main', label: 'Dashboard' },
    secondary: { value: 'admin-dashboard', label: '현장별 현황' },
  });
});

test('managers keep the comparison view and a separate site view', () => {
  for (const role of ['관리자', '최고관리자']) {
    assert.deepEqual(dashboardNavigation(role, () => true), {
      primary: { value: 'admin-dashboard', label: 'Dashboard' },
      secondary: { value: 'main', label: '현장별 업무' },
    });
  }
});

test('single-view and restricted accounts only get permitted destinations', () => {
  for (const role of ['담당자', '관리자', '최고관리자']) {
    for (const allowed of ['main', 'admin-dashboard']) {
      const { primary, secondary } = dashboardNavigation(role, (view) => view === allowed);
      assert.equal(primary.value, allowed);
      assert.equal(secondary, undefined);
    }
    assert.deepEqual(dashboardNavigation(role, () => false), { primary: undefined, secondary: undefined });
  }
});
