import test from 'node:test';
import assert from 'node:assert/strict';
import { contractMappingMenu, dashboardNavigation, drawingQuantityMenu, isDashboardViewHidden, isDashboardViewPaused, isWeeklyOverviewHidden, managementAreas, materialMenus, resolveManagementArea } from '../src/utils/dashboardNavigation.js';

test('상단 공사 관리만 열리고 안전·자재 관리는 준비중으로 표시해 저장된 영역과 직접 진입도 차단한다', () => {
  assert.deepEqual(managementAreas.map(area => [area.label, area.statusLabel]), [
    ['공사 관리', undefined], ['안전 관리', '준비중'], ['자재 관리', '준비중'],
  ]);
  for (const area of ['construction', 'safety', 'material', null, 'unknown']) {
    assert.equal(resolveManagementArea(area), 'construction');
  }
  for (const view of ['safety', 'material', 'material-master']) {
    assert.equal(isDashboardViewPaused(view), true);
  }
  assert.equal(isDashboardViewPaused('construction'), false);
});

test('공무 관리의 타입별 도면 분석은 준비중으로 표시하고 모든 역할의 직접 진입과 복원을 막는다', () => {
  assert.equal(drawingQuantityMenu.group, '공무 관리');
  assert.equal(drawingQuantityMenu.label, '타입별 도면 분석');
  assert.equal(drawingQuantityMenu.statusLabel, '준비중');
  assert.equal(drawingQuantityMenu.disabled, true);
  assert.equal(drawingQuantityMenu.value, 'drawing-quantity');
  assert.equal(isDashboardViewPaused('drawing-quantity'), true);
  for (const role of ['담당자', '관리자', '최고관리자']) {
    assert.equal(isDashboardViewHidden(role, drawingQuantityMenu.value), false);
  }
  assert.equal(isDashboardViewPaused('labor-statement-settings'), false);
});

test('계약 품목 공정 연결은 준비중이고 기성 내역서는 계속 열 수 있다', () => {
  assert.equal(contractMappingMenu.statusLabel, '준비중');
  assert.equal(contractMappingMenu.disabled, true);
  assert.equal(isDashboardViewPaused('payment-contract-mapping'), true);
  assert.equal(isDashboardViewPaused('payment-claim'), false);
});

test('자재 관리 소메뉴는 준비중으로 표시하고 바로가기와 화면 복원에서도 열지 않는다', () => {
  assert.deepEqual(materialMenus.map(item => item.value), [
    'material-unit-price', 'material-takeoff', 'material-order', 'material-input-status',
  ]);
  for (const item of materialMenus) {
    assert.equal(item.statusLabel, '준비중');
    assert.equal(item.disabled, true);
    assert.equal(isDashboardViewPaused(item.value), true);
    for (const role of ['담당자', '관리자', '최고관리자']) {
      assert.equal(isDashboardViewHidden(role, item.value), false);
    }
  }
  for (const view of ['main', 'labor-statement-settings', 'daily']) {
    assert.equal(isDashboardViewPaused(view), false);
  }
});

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
