import { canCopyRegular, resolvePermission } from './memberPermissions.js';

export const roleTemplates = { 관리자: 'hq_construction', 담당자: 'site_construction' };

export function defaultDraft(catalog, role) {
  const code = roleTemplates[role];
  const saved = catalog.roleDefaults?.[role];
  if (!code || !saved?.rules || !catalog.templates.some(t => t.code === code)) return null;
  const permissionOverrides = catalog.permissions.filter(canCopyRegular).flatMap(({permission_key: permissionKey}) => {
    const effect = saved.rules[permissionKey];
    return ['allow','deny'].includes(effect) ? [{scopeKey:'*', permissionKey, effect}] : [];
  });
  return { role, permissionTemplateCode:code, projectNames:[], permissionOverrides };
}

export function commonRules(draft) {
  return Object.fromEntries(draft.permissionOverrides.filter(o => o.scopeKey === '*')
    .map(o => [o.permissionKey, o.effect]).sort(([a],[b]) => a.localeCompare(b)));
}

// Map the role onto the member's compatible template without importing a site,
// special grants, or labor-close authority from a different member.
export function applyRoleDefaults(catalog, member) {
  if (!member || member.departmentCode !== 'construction') return null;
  const source = defaultDraft(catalog, member.role);
  if (!source || !catalog.templates.some(t => t.code === member.permissionTemplateCode && t.department_code === 'construction')) return null;
  const ordinary = catalog.permissions.filter(canCopyRegular);
  const keys = new Set(ordinary.map(p => p.permission_key));
  const retained = member.permissionOverrides.filter(o => o.scopeKey !== '*' || !keys.has(o.permissionKey));
  const rules = commonRules(source);
  const base = {...member, permissionOverrides:[]};
  const common = ordinary.flatMap(({permission_key: permissionKey}) => {
    let effect = rules[permissionKey];
    if (!effect && source.permissionTemplateCode !== member.permissionTemplateCode) {
      const grant = resolvePermission(catalog,source,permissionKey).base;
      if (grant !== resolvePermission(catalog,base,permissionKey).base) effect = grant ? 'allow' : 'deny';
    }
    return effect ? [{scopeKey:'*',permissionKey,effect}] : [];
  });
  return {...member,permissionOverrides:[...retained,...common]};
}

export function changedRules(catalog, before, after) {
  if (!before || !after) return [];
  return catalog.permissions.filter(canCopyRegular).flatMap(p => {
    const prev = resolvePermission(catalog, before, p.permission_key);
    const next = resolvePermission(catalog, after, p.permission_key);
    return prev.direct === next.direct && prev.granted === next.granted ? [] :
      [{...p, before:prev, after:next}];
  });
}
