// Temporary presentation label shared by the area switcher and the site menus.
export const MATERIAL_MENU_STATUS = '준비중';

// Staff still submit their own weekly reports through report-weekly.
export function isWeeklyOverviewHidden(role, view) {
  return role === '담당자' && (view === 'weekly-overview' || view === 'weekly-overview-archive');
}

// Keep hidden views out of menus, shortcuts and session restore without changing stored grants.
export function isDashboardViewHidden(role, view) {
  return view === 'option-insulation-status'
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
