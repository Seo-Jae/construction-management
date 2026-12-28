import test from 'node:test';
import assert from 'node:assert/strict';
import { dashboardNavigation, isDashboardViewHidden, isWeeklyOverviewHidden } from '../src/utils/dashboardNavigation.js';

test('only the insulation option screen is paused for every role, including during session restore', () => {
  for (const role of ['', '담당자', '관리자', '최고관리자', '안전관리자']) {
    assert.equal(isDashboardViewHidden(role, 'option-insulation-status'), true);
    for (const view of ['option-selection-status', 'option-comparison', 'progress-input', 'progress-multi']) {
      assert.equal(isDashboardViewHidden(role, view), false);
    }
  }
});

test('근태관리는 담당자 메뉴와 복원 대상에서만 제외한다', () => {
  assert.equal(isDashboardViewHidden('담당자', 'attendance'), true);
  for (const role of ['관리자', '최고관리자', '안전관리자']) {
    assert.equal(isDashboardViewHidden(role, 'attendance'), false);
  }
  for (const view of ['main', 'approval-inbox', 'organization-chart', 'daily', 'labor-contract']) {
    assert.equal(isDashboardViewHidden('담당자', view), false);
  }
});

test('staff keep weekly report submission but not the weekly overview or its archive', () => {
  for (const view of ['weekly-overview', 'weekly-overview-archive']) {
    assert.equal(isWeeklyOverviewHidden('담당자', view), true);
    for (const role of ['관리자', '최고관리자', '안전관리자']) {
      assert.equal(isWeeklyOverviewHidden(role, view), false);
    }
  }
  for (const view of ['main', 'approval-inbox', 'organization-chart', 'report-weekly']) {
    assert.equal(isWeeklyOverviewHidden('담당자', view), false);
  }
});

test('담당자 Dashboard opens the assigned site even with overview access', () => {
  assert.deepEqual(dashboardNavigation('담당자', () => true), {
    primary: { value: 'main', label: 'Dashboard' },
    secondary: undefined,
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
