// Shared availability for the material master and the four site tools.
export const MATERIAL_MENU_STATUS = '';
export const managementAreas = [
  { value: 'construction', label: '공사 관리' },
  { value: 'safety', label: '안전 관리', statusLabel: '준비중' },
  { value: 'material', label: '자재 관리', view: 'material-master', statusLabel: MATERIAL_MENU_STATUS },
];

// A stored area can predate the pause, even if the current view itself is allowed.
export function resolveManagementArea(value, canView = () => true) {
  const area = managementAreas.find(item => item.value === value);
  if (!area || area.statusLabel || (area.view && !canView(area.view))) return 'construction';
  return area.value;
}

export const materialMenus = [
  { value: 'material-unit-price', label: '일위대가 작성' },
  { value: 'material-takeoff', label: '자재 실행물량 산출' },
  { value: 'material-order', label: '자재 발주 작성' },
  { value: 'material-input-status', label: '자재 투입 현황' },
].map(item => ({ ...item, statusLabel: MATERIAL_MENU_STATUS, disabled: Boolean(MATERIAL_MENU_STATUS) }));

export const contractMappingMenu = {
  value: 'payment-contract-mapping', label: '계약 품목 공정 연결',
  disabled: true, statusLabel: '준비중',
};

export const drawingQuantityMenu = {
  value: 'drawing-quantity', label: '타입별 도면 분석', group: '공무 관리',
  disabled: true, statusLabel: '준비중',
};

export function isDashboardViewPaused(view) {
  return managementAreas.some(area => area.statusLabel && (area.value === view || (area.view && area.view === view)))
    || [contractMappingMenu, drawingQuantityMenu].some(item => item.value === view && item.disabled)
    || materialMenus.some(item => item.value === view && item.disabled);
}

// Staff still submit their own weekly reports through report-weekly.
export function isWeeklyOverviewHidden(role, view) {
  return role === '담당자' && (view === 'weekly-overview' || view === 'weekly-overview-archive');
}

// Keep hidden views out of menus, shortcuts and session restore without changing stored grants.
export function isDashboardViewHidden(role, view) {
  return (view === 'statement-board' && !['관리자', '최고관리자'].includes(role))
    || view === 'option-insulation-status'
    || (role === '담당자' && view === 'attendance')
    || isWeeklyOverviewHidden(role, view);
}

// Use the same destination for the top menu and returning from another business area.
// A role determines priority only. Only existing view permissions can add a menu.
export function dashboardNavigation(role, canView) {
  const field = { value: 'main', label: '현장별 업무' };
  const overview = { value: 'admin-dashboard', label: '현장별 현황' };
  const order = role === '담당자' ? [field, overview] : [overview, field];
  const [primary, secondary] = order.filter(({ value }) => canView(value));
  return {
    primary: primary && { ...primary, label: 'Dashboard' },
    secondary: role === '담당자' ? undefined : secondary,
  };
}
