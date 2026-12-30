// Work history survives site deletion. Only the registry can supply dashboard sites.
export function registeredProjectNames(rows) {
  return [...new Set(rows.map(row => String(row?.project_name || '').trim()).filter(Boolean))];
}

export function dashboardProjectOptions(registry, assigned, allSites) {
  if (allSites) return registry;
  const allowed = new Set(assigned);
  return registry.filter(name => allowed.has(name));
}
