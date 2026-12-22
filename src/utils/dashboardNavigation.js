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
