export const ALL_PROJECTS_OPTION = '전체현장';

export function normalizeProjectNames(values) {
  const names = [...new Set((Array.isArray(values) ? values : [])
    .map((name) => String(name || '').trim())
    .filter((name) => name && name !== '본사'))];
  return names.includes(ALL_PROJECTS_OPTION) ? [ALL_PROJECTS_OPTION] : names;
}

export function canAssignAllProjects({ organizationType, role, permissionTemplateCode }) {
  if (permissionTemplateCode === 'hq_safety_portal') return false;
  return organizationType === '본사' && ['안전관리자', '관리자', '최고관리자'].includes(role);
}

function projectDates(names, records) {
  const saved = new Map(records.map((item) => [String(item.project_name || item.projectName).trim(), item]));
  return names.filter((name) => name !== ALL_PROJECTS_OPTION).map((projectName) => {
    const row = saved.get(projectName) || {};
    return {
      projectName,
      accessStartDate: String(row.access_start_date || row.accessStartDate || '').slice(0, 10),
      accessEndDate: String(row.access_end_date || row.accessEndDate || '').slice(0, 10),
      isActive: row.is_active !== false && row.isActive !== false,
    };
  });
}

export function readMemberProjects(account, settings, organizationType, registered) {
  const rows = Array.isArray(settings?.project_access) ? settings.project_access : [];
  const profile = normalizeProjectNames(account?.project_names);
  const requested = account?.account_status === 'pending' ? account.requested_project_name : '';
  const home = String(account?.project_name || requested || '').trim();
  let names = rows.length ? normalizeProjectNames(rows.map((row) => row.project_name)) : profile;
  if (!names.length) {
    names = organizationType === '본사' && canAssignAllProjects({ organizationType, role: account?.role, permissionTemplateCode: settings?.permission_template_code })
      ? [ALL_PROJECTS_OPTION] : normalizeProjectNames([home]);
  }
  const accessScope = settings?.access_scope || (names.includes(ALL_PROJECTS_OPTION)
    ? 'all' : organizationType === '현장' && names.length === 1 ? 'home_project' : 'selected');
  // The access rows are returned alphabetically. Only the first assigned site is the
  // representative for site staff. Preserve its order without adding any stale profile entries.
  const order = [home, ...profile].filter((name) => name !== ALL_PROJECTS_OPTION && names.includes(name));
  const ordered = accessScope === 'all' ? [ALL_PROJECTS_OPTION]
    : normalizeProjectNames([...order, ...names.filter((name) => name !== ALL_PROJECTS_OPTION)]);
  // Filter after resolving the authoritative assignment. An empty intersection
  // must never fall back to a profile entry or become an all-project grant.
  const retiredProjects = registered && accessScope !== 'all'
    ? ordered.filter(name => !registered.includes(name)) : [];
  const projectNames = ordered.filter(name => !retiredProjects.includes(name));
  return { accessScope, projectNames, retiredProjects, projectAccess: projectDates(projectNames, rows) };
}

// Keep temporarily unchecked dates and overrides in this member's draft only.
// Rechecking before saving must not accidentally remove an access limit or a denial.
export function selectMemberProjects(draft, values) {
  const projectNames = normalizeProjectNames(values);
  const all = projectNames.includes(ALL_PROJECTS_OPTION);
  const previous = draft.uncheckedProjects;
  const dates = [...(previous?.dates || []), ...draft.projectAccess];
  const overrides = [...(previous?.overrides || []), ...draft.permissionOverrides];
  const keep = (item) => item.scopeKey === '*' || projectNames.includes(item.scopeKey);
  return {
    ...draft,
    accessScope: all ? 'all' : draft.organizationType === '현장' && projectNames.length === 1
      ? 'home_project' : 'selected',
    projectNames,
    projectAccess: projectDates(projectNames, dates),
    permissionOverrides: overrides.filter(keep),
    uncheckedProjects: {
      dates: dates.filter((item) => !projectNames.includes(item.projectName)),
      overrides: overrides.filter((item) => !keep(item)),
      beforeAll: all ? draft.projectNames : [],
    },
  };
}

export function projectAccessParams(draft) {
  const all = draft.accessScope === 'all';
  const names = all ? [] : normalizeProjectNames(draft.projectNames).filter((n) => n !== ALL_PROJECTS_OPTION);
  return {
    // The single-site RPC mode accepts exactly one name. 'selected' never grants future sites.
    p_access_scope: names.length > 1 ? 'selected' : draft.accessScope,
    p_project_names: names,
    p_project_access: projectDates(names, draft.projectAccess).map((item) => ({
      project_name: item.projectName,
      access_start_date: item.accessStartDate || null,
      access_end_date: item.accessEndDate || null,
      is_active: item.isActive,
    })),
  };
}
