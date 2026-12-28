export const LABOR_CLOSE = 'labor.statement.close';
export const followsLaborEdit = (role) => role === '최고관리자' || role === '관리자';
// Role defaults are not part of any shared template or account copy.
const adminLaborDefault = (role, key) =>
  role === '관리자' && (key === 'labor.cost.view' || key === 'labor.statement.manage');

// Closing is never granted by an ordinary template, account copy or read-only batch.
export function canCloseLaborMonth(role, project, canEdit, overrides = []) {
  if (!project || !canEdit) return false;
  if (followsLaborEdit(role)) return true;
  const effect = (scope) =>
    overrides.find((o) => o.permissionKey === LABOR_CLOSE && o.scopeKey === scope)?.effect;
  return (effect(project) ?? effect('*')) === 'allow';
}

export const canCopyRegular = (permission) =>
  !permission.is_sensitive && permission.permission_key !== LABOR_CLOSE;

// One entry per underlying permission family, including screens that share a gate.
const sections = [
  [
    '공통 업무',
    '',
    [
      ['construction.dashboard', 'Dashboard'],
      ['common.main', '현장별 업무 · 공지사항'],
      ['approval.inbox', '결재함'],
      ['common.organization', '조직도'],
      ['attendance.management', '근태관리'],
    ],
  ],
  [
    '공사 관리',
    '공사 일보 관리',
    [
      ['construction.daily_report', '출력일보 작성'],
      ['construction.daily_monthly_workers', '금월 투입 현황'],
      ['construction.daily_cumulative_workers', '누계 투입 조회'],
      ['labor.contract', '근로계약서 작성'],
    ],
  ],
  [
    '공사 관리',
    '공정 진척 관리 · 옵션 관리',
    [
      ['construction.progress', '공종별 현황 입력 · 옵션 관리'],
      ['construction.progress_multi', '다중 공종 진척 현황'],
      ['construction.progress_daily', '일별 완료 집계'],
      ['construction.progress_weekly', '주별 완료 집계'],
      ['construction.progress_monthly', '월별 완료 집계'],
      ['construction.household_quantity', '세대 물량 관리'],
    ],
  ],
  [
    '공무 관리',
    '기성 관리',
    [
      ['claim.statement', '기성내역서 작성'],
      ['claim.process_link', '계약 품목 공정 연결'],
      ['claim.sales', '매입·매출 현황'],
    ],
  ],
  [
    '공무 관리',
    '노임 관리',
    [
      ['labor.cost', '노임 조회 · 계약 및 실행내역'],
      ['labor.statement', '내역서 작성'],
      [LABOR_CLOSE, '노임 월마감'],
      ['labor.documents', '노임 서류'],
    ],
  ],
  ['공무 관리', '도면 관리', [['construction.drawing', '타입별 도면 분석']]],
  [
    '자재 관리',
    '',
    [
      ['material.input', '일위대가 · 실행물량 · 투입 현황'],
      ['material.order', '자재 발주 작성'],
    ],
  ],
  [
    '업무 보고 관리',
    '',
    [
      ['report.weekly', '주간업무보고'],
      ['report.expense', '지출결의서'],
      ['report.proposal', '품의보고서'],
      ['report.outsourcing', '외주 품의'],
    ],
  ],
  [
    '주간 업무 총괄',
    '',
    [
      ['construction.weekly_overview', '주간 업무 작성'],
      ['construction.weekly_archive', '주간 업무 보관'],
    ],
  ],
  [
    '안전 관리',
    '',
    [
      ['attendance.risk', '중점위험요인 관리'],
      ['safety.incident', '사고 보고'],
    ],
  ],
];
const globalMenus = new Set([
  'approval.inbox',
  'common.organization',
  'construction.weekly_overview',
  'construction.weekly_archive',
]);
export function groupPermissions(permissions) {
  const families = new Map();
  for (const p of permissions) {
    if (p.is_sensitive || !p.permission_key) continue;
    const id = p.permission_key === LABOR_CLOSE ? LABOR_CLOSE : p.permission_key.replace(/\.[^.]+$/, '');
    if (!families.has(id)) families.set(id, []);
    families.get(id).push(p);
  }
  const groups = new Map();
  function add(group, section, id, name) {
    const actions = families.get(id);
    if (!actions) return;
    families.delete(id);
    if (!groups.has(group)) groups.set(group, { name: group, menus: [] });
    const entry = actions.find((p) => p.permission_key.endsWith('.view')) || actions[0];
    groups.get(group).menus.push({
      id,
      name,
      section,
      actions: [entry, ...actions.filter((p) => p !== entry)],
      entry,
      global: globalMenus.has(id),
    });
  }
  for (const [group, section, items] of sections) {
    for (const [id, name] of items) add(group, section, id, name);
  }
  for (const [id, [p]] of families) add(p.area_label || '기타', '', id, p.menu_label || id);
  return [...groups.values()];
}

export function resolvePermission(catalog, draft, key, scope = '*') {
  const roleDefault = adminLaborDefault(draft.role, key);
  const base =
    roleDefault ||
    (key !== LABOR_CLOSE &&
      catalog.templatePermissions.some(
        (p) => p.template_code === draft.permissionTemplateCode && p.permission_key === key,
      ));
  const lookup = (s) =>
    draft.permissionOverrides.find((o) => o.permissionKey === key && o.scopeKey === s)?.effect;
  const common = lookup('*');
  const project = scope !== '*' ? lookup(scope) : undefined;
  const direct = scope === '*' ? common : project;
  const effect = project || common;
  const fixed = draft.role === '최고관리자';
  const close = key === LABOR_CLOSE;
  const missingView =
    roleDefault &&
    key === 'labor.statement.manage' &&
    !resolvePermission(catalog, draft, 'labor.cost.view', scope).granted;
  const granted = close
    ? canCloseLaborMonth(
        draft.role,
        scope,
        resolvePermission(catalog, draft, 'labor.statement.manage', scope).granted &&
          resolvePermission(catalog, draft, 'labor.cost.view', scope).granted,
        draft.permissionOverrides,
      )
    : fixed || (!missingView && (effect ? effect === 'allow' : base));
  return {
    base,
    roleDefault,
    common,
    project,
    direct: direct || 'inherit',
    granted,
    label: fixed
      ? '최고관리자'
      : granted
        ? '허용'
        : close && (followsLaborEdit(draft.role) || effect === 'allow')
          ? '작성 불가'
          : missingView
            ? '조회 불가'
            : effect === 'deny'
              ? '차단'
              : '미부여',
  };
}

export function permissionBatch(menus, effect, scope) {
  return menus.flatMap((menu) => {
    if (scope !== '*' && menu.global) return [];
    return menu.actions
      .filter(
        (p) =>
          p.permission_key !== LABOR_CLOSE &&
          !p.is_sensitive &&
          !p.is_preparing &&
          (effect !== 'allow' || p.permission_key.endsWith('.view')),
      )
      .map((p) => ({ permissionKey: p.permission_key, effect }));
  });
}

export function updateOverrides(previous, scopeKey, changes) {
  const edits = new Map(changes.map((c) => [c.permissionKey, c.effect]));
  const result = previous.filter((o) => o.scopeKey !== scopeKey || !edits.has(o.permissionKey));
  for (const [permissionKey, effect] of edits) {
    if (effect === 'allow' || effect === 'deny') result.push({ scopeKey, permissionKey, effect });
  }
  return result;
}
