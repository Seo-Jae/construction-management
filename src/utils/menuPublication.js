import { viewTitles } from './menuAccess.js';
import { dashboardNavigation, materialMenus, contractMappingMenu, drawingQuantityMenu } from './dashboardNavigation.js';

export const editRoles = ['관리자', '담당자'];
export const stateNames = { published: '게시 중', preparing: '준비중', hidden: '숨김', partial: '일부 게시' };
const leaf = (key, options) => ({ key, label: viewTitles[key], ...options });
const group = (folder, label, children, options) => ({
  key: 'group-' + folder, folder, label, children, ...options,
});
const management = ['관리자', '최고관리자'];
const superOnly = ['최고관리자'];
const pending = { initial: 'preparing' };
const unfinished = { ...pending, unfinished: true };

// Keep folder storage IDs and the original order of both dashboard destinations.
export const menuSections = [
  { title: '공통 업무', nodes: [
    leaf('admin-dashboard', { label: '전체 현장 Dashboard' }),
    leaf('project-management', { roles: superOnly }),
    leaf('user-management', { roles: management, label: '회원 관리 · 가입 승인' }),
    leaf('attendance', { staffHidden: true }),
    leaf('statement-board', { roles: management }),
    leaf('approval-inbox'),
    group('weeklyOverview', '주간 업무 총괄', [leaf('weekly-overview'), leaf('weekly-overview-archive')], {staffHidden: true}),
    leaf('main', { label: '담당 현장 Dashboard' }),
    leaf('organization-chart'),
  ]},
  { title: '현장 업무', nodes: [
    group('construction', '공사 관리', [
      group('daily', '공사 일보 관리', ['daily','daily-monthly-workers','daily-cumulative-workers','labor-contract'].map(k => leaf(k))),
      group('progress', '공정 진척 관리', ['progress-input','progress-multi','progress-daily','progress-weekly','progress-monthly'].map(k => leaf(k))),
      group('option', '옵션 관리', [
        leaf('option-insulation-status', {initial:'hidden'}), leaf('option-selection-status'), leaf('option-comparison'),
      ]),
    ]),
    group('material', '자재 관리', materialMenus.map(item => leaf(item.value, item.disabled ? pending : {}))),
    group('report', '업무 보고 관리', [
      leaf('report-weekly'), leaf('report-expense-resolution'), leaf('report-approval'),
      leaf('report-outsourcing-approval', unfinished), leaf('report-accident', unfinished),
    ]),
    group('office', '공무 관리', [
      group('payment', '기성 관리', [
        leaf('payment-claim'), leaf(contractMappingMenu.value, pending), leaf('payment-sales-status', unfinished),
      ]),
      group('labor', '노임 관리', [leaf('labor-statement-settings')]),
      leaf(drawingQuantityMenu.value, pending),
    ]),
  ]},
  { title: '업무 지원', nodes: [leaf('business-library'), leaf('feedback'), leaf('guide', {roles: superOnly})] },
  { title: '시스템 관리', nodes: [leaf('menu-management', {roles: superOnly})] },
  { title: '상단 자재 관리', area: true, nodes: [leaf('material-master')] },
];

function list(nodes, section, parents = []) {
  return nodes.flatMap(node => [
    { ...node, parents, section, path: [...parents.map(p => p.label), node.label].join(' › ') },
    ...list(node.children || [], section, [...parents, node]),
  ]);
}
export const menuItems = menuSections.flatMap(({nodes,title}) => list(nodes, title));
export const menuByKey = Object.fromEntries(menuItems.map(item => [item.key, item]));
export const menuLeaves = menuItems.filter(item => !item.children);
export function roleEligible(key, role) {
  const item = menuByKey[key];
  return Object.hasOwn(menuByKey, key) && (!item.roles || item.roles.includes(role));
}
export function roleDefault(key, role) {
  const item = menuByKey[key];
  return role === '담당자' && item?.staffHidden ? 'hidden' : item?.initial || 'published';
}

export function configuredState(rules, role, key) {
  if (!roleEligible(key, role)) return 'hidden';
  const value = editRoles.includes(role) && rules?.[role]?.[key];
  if (value === 'hidden' || value === 'preparing') return value;
  if (value === 'published' && !menuByKey[key].unfinished) return value;
  return roleDefault(key, role);
}

// A parent masks the selection temporarily. It never rewrites descendant settings.
export function effectiveState(rules, role, key) {
  if (!roleEligible(key, role)) return 'hidden';
  const states = [...menuByKey[key].parents.map(parent => configuredState(rules, role, parent.key)),
    configuredState(rules, role, key)];
  return states.includes('hidden') ? 'hidden' : states.includes('preparing') ? 'preparing' : 'published';
}

export function summarizeChildren(children) {
  if (children.every(s => s === 'hidden')) return 'hidden';
  if (children.every(s => s === 'published')) return 'published';
  return children.every(s => s !== 'published' && s !== 'partial') ? 'preparing' : 'partial';
}
export function displayState(rules, role, item) {
  return item.children ? summarizeChildren(item.children.map(child => displayState(rules, role, child)))
    : effectiveState(rules, role, item.key);
}
export function applyEdits(rules, changes) {
  const next = {...rules};
  for (const {role, key, status} of changes) {
    next[role] = {...next[role], [key]:status};
  }
  return next;
}
export function changesFor(rules, key, selection) {
  return editRoles.filter(role => roleEligible(key,role) && selection[role] &&
    selection[role] !== configuredState(rules,role,key)).map(role => ({role,key,status:selection[role]}));
}

export function isViewPublished(rules, role, view) {
  return view === 'messenger' || effectiveState(rules,role,view) === 'published';
}

// This is shared by the live sidebar, its shortcuts and read-only preview.
export function publishedNavigation(rules, role, granted) {
  const visible = key => effectiveState(rules,role,key) !== 'hidden' && granted(key);
  const {primary,secondary} = dashboardNavigation(role, visible);
  const build = (node, path) => {
    if (node.children) {
      const children = node.children.map(n => build(n,[...path,node.label])).filter(Boolean);
      if (!children.length) return null;
      const preparing = effectiveState(rules,role,node.key) === 'preparing';
      return {...node,children,statusLabel:preparing ? stateNames.preparing : ''};
    }
    const dashboard = node.key === 'admin-dashboard' || node.key === 'main';
    const dest = node.key === 'admin-dashboard' ? primary : secondary;
    if (dashboard && !dest) return null;
    const key = dashboard ? dest.value : node.key;
    if (!visible(key)) return null;
    const disabled = effectiveState(rules,role,key) === 'preparing';
    let label = dashboard ? dest.label : node.label;
    if (key === 'user-management') label = role === '최고관리자' ? '회원 관리' : '가입 승인';
    if (key === 'feedback' && role === '최고관리자') label = '건의·오류 관리';
    return {...node,key,label,value:key,disabled,group:path.join(' · '),primary:dashboard && dest === primary,
      statusLabel:disabled ? stateNames.preparing : ''};
  };
  return menuSections.filter(section => !section.area).map(section => ({
    title:section.title, nodes:section.nodes.map(n => build(n,[])).filter(Boolean),
  })).filter(section => section.nodes.length);
}
export function shortcutItems(sections) {
  const flatten = node => node.children ? node.children.flatMap(flatten) :
    node.unfinished || (node.key === 'user-management' && node.label === '가입 승인') ? [] : [node];
  return sections.flatMap(section => section.nodes.flatMap(flatten));
}
