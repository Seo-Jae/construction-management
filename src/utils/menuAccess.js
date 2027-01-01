export const viewTitles = {
  main: '현장별 업무',
  'admin-dashboard': '전체 현장 Dashboard',
  'user-management': '회원 관리',
  'menu-management': '메뉴 관리',
  'project-management': '현장 관리',
  'organization-chart': '조직도',
  messenger: '메신저',
  daily: '출력 일보 작성',
  'daily-monthly-workers': '금월 투입 현황',
  'daily-cumulative-workers': '누계 투입 조회',
  'progress-input': '공종별 현황 입력',
  'progress-multi': '다중 공종 진척 현황',
  'progress-daily': '일별 완료 집계',
  'progress-weekly': '주별 완료 집계',
  'progress-monthly': '월별 완료 집계',
  'option-insulation-status': '옵션현황(단열)',
  'option-selection-status': '옵션현황(선택)',
  'option-comparison': '옵션별 비교',
  'material-order': '자재 발주 작성',
  'material-master': '자재 마스터 관리',
  'material-input-status': '자재 투입 현황',
  'material-unit-price': '일위대가 작성',
  'material-takeoff': '자재 실행물량 산출',
  'drawing-quantity': '타입별 도면 분석',
  'payment-claim': '기성 내역서 작성',
  'payment-contract-mapping': '계약 품목 공정 연결',
  'payment-sales-status': '매입·매출 현황',
  'labor-statement-settings': '계약·실행내역',
  'labor-contract': '근로계약서 작성',
  'report-weekly': '주간 업무 보고',
  'report-expense-resolution': '지출결의서 작성',
  'report-approval': '품의 보고',
  'report-outsourcing-approval': '외주 품의 보고',
  'report-accident': '사고 경위 보고',
  'statement-board': '집계표',
  'approval-inbox': '결재함',
  'weekly-overview': '주간 업무 작성',
  'weekly-overview-archive': '주간 업무 보관',
  attendance: '근태관리',
  'business-library': '업무자료실',
  feedback: '건의·오류 제보',
  guide: '가이드 설정',
};

const VIEW_PERMISSION_KEYS = {
  'labor-statement-settings': 'labor.cost.view',
  'admin-dashboard': 'construction.dashboard.view',
  main: 'common.main.view',
  'organization-chart': 'common.organization.view',
  'approval-inbox': 'approval.inbox.view',
  'weekly-overview': 'construction.weekly_overview.view',
  'weekly-overview-archive': 'construction.weekly_archive.view',
  daily: 'construction.daily_report.view',
  'daily-monthly-workers': 'construction.daily_monthly_workers.view',
  'daily-cumulative-workers': 'construction.daily_cumulative_workers.view',
  'progress-input': 'construction.progress.view',
  'progress-multi': 'construction.progress_multi.view',
  'progress-daily': 'construction.progress_daily.view',
  'progress-weekly': 'construction.progress_weekly.view',
  'progress-monthly': 'construction.progress_monthly.view',
  'option-insulation-status': 'construction.progress.view',
  'option-selection-status': 'construction.progress.view',
  'option-comparison': 'construction.progress.view',
  'drawing-quantity': 'construction.drawing.view',
  'material-order': 'material.order.view',
  'material-master': 'material.input.view',
  'material-input-status': 'material.input.view',
  'material-unit-price': 'material.input.view',
  'material-takeoff': 'material.input.view',
  'payment-claim': 'claim.statement.view',
  'payment-contract-mapping': 'claim.process_link.view',
  'payment-sales-status': 'claim.sales.view',
  'labor-contract': 'labor.contract.view',
  'report-weekly': 'report.weekly.view',
  'report-expense-resolution': 'report.expense.view',
  'report-approval': 'report.proposal.view',
  'report-outsourcing-approval': 'report.outsourcing.view',
  'report-accident': 'safety.incident.view',
  attendance: 'attendance.management.view',
};

export const GLOBAL_PERMISSION_VIEWS = new Set([
  'statement-board',
  'approval-inbox',
  'weekly-overview',
  'weekly-overview-archive',
  'organization-chart',
  'labor-worker-master',
]);

export const normalizeRuntimeAccess = (value) => {
  if (!value || typeof value !== 'object') return null;

  return {
    accessScope: String(value.access_scope || '').trim(),
    projectNames: Array.isArray(value.project_names)
      ? value.project_names.map((item) => String(item || '').trim()).filter(Boolean)
      : [],
    templatePermissions: Array.isArray(value.template_permissions)
      ? value.template_permissions.map((item) => String(item || '').trim()).filter(Boolean)
      : [],
    permissionOverrides: Array.isArray(value.permission_overrides)
      ? value.permission_overrides
          .map((item) => ({
            scopeKey: String(item?.scope_key || '').trim(),
            permissionKey: String(item?.permission_key || '').trim(),
            effect: String(item?.effect || '').trim(),
          }))
          .filter((item) => item.scopeKey && item.permissionKey && ['allow', 'deny'].includes(item.effect))
      : [],
    specialPermissions: Array.isArray(value.special_permissions)
      ? value.special_permissions.map((item) => String(item || '').trim()).filter(Boolean)
      : [],
    permissionTemplateCode: String(value.permission_template_code || '').trim(),
    departmentCode: String(value.department_code || '').trim(),
    runtimeSource: String(value.runtime_source || '').trim(),
  };
};


export function makePermissionCheck(runtimeAccess, isSuperAdmin) {
  const granted = new Set([...(runtimeAccess?.templatePermissions || []), ...(runtimeAccess?.specialPermissions || [])]);
  const overrides = new Map((runtimeAccess?.permissionOverrides || []).map(item =>
    [item.scopeKey + ':' + item.permissionKey, item.effect]));
  return (key, projectName = '') => {
    if (!key || isSuperAdmin) return true;
    if (!runtimeAccess) return null;
    const site = String(projectName || '').trim();
    const effect = (site ? overrides.get(site + ':' + key) : null) || overrides.get('*:' + key);
    return effect ? effect === 'allow' : granted.has(key);
  };
}

// Menu publication can only restrict the existing role, member and project grants.
export function makeViewPermission({ userRole, hasSignupReview, hasAllProjectAccess,
  accessibleProjectNames, fallbackProjectName, hasPermission, runtimeAccess }) {
  const isSuperAdmin = userRole === '최고관리자';
  const isManagementRole = isSuperAdmin || userRole === '관리자';
  return (view, projectName = '') => {
    if (view === 'user-management') return isSuperAdmin || hasSignupReview;
    if (['project-management', 'guide', 'menu-management'].includes(view)) return isSuperAdmin;
    if (view === 'statement-board') return isManagementRole;
    const site = String(projectName || '').trim();
    if (view === 'report-expense-resolution' && ['담당자', '관리자'].includes(userRole)
        && site && site === fallbackProjectName) return true;
    if (view === 'admin-dashboard' && runtimeAccess && !isSuperAdmin) {
      return hasAllProjectAccess ? Boolean(hasPermission('construction.dashboard.view', ''))
        : accessibleProjectNames.some(name => hasPermission('construction.dashboard.view', name));
    }
    const key = VIEW_PERMISSION_KEYS[view];
    if (!key) return Object.hasOwn(viewTitles, view);
    const allowed = hasPermission(key, GLOBAL_PERMISSION_VIEWS.has(view) ? '' : projectName);
    if (allowed !== null) return allowed;
    return !['admin-dashboard', 'weekly-overview', 'weekly-overview-archive'].includes(view) || isManagementRole;
  };
}
