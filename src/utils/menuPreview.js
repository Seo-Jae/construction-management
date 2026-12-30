import { makePermissionCheck, makeViewPermission, normalizeRuntimeAccess } from './menuAccess.js';
import { effectiveState, publishedNavigation } from './menuPublication.js';

export function registeredPreviewMember(member, projects) {
  if (!member) return null;
  const sites = (member.project_names || []).filter(name => projects.includes(name));
  return { ...member, project_names: sites, home: sites.includes(member.home) ? member.home : '' };
}

export function previewNavigation(rules, role, member, project) {
  const access = member && member.role === role ? normalizeRuntimeAccess(member) : null;
  const permitted = makeViewPermission({
    userRole:role, hasSignupReview:role === '관리자' && Boolean(access && member.reviewer),
    hasAllProjectAccess:access?.accessScope === 'all',
    accessibleProjectNames:access?.projectNames ?? [], fallbackProjectName:member?.home ?? '',
    hasPermission:access ? makePermissionCheck(access,false) : () => true,
    runtimeAccess:access,
  });
  const grant = key => permitted(key,project);
  const master = effectiveState(rules,role,'material-master');
  return { sections:publishedNavigation(rules,role,grant),
    master:master === 'hidden' ? null : !grant('material-master') ? '권한 없음' :
      master === 'preparing' ? '준비중' : '게시 중' };
}
