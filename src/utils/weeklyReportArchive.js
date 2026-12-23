// Direct approval writes a document plus a single completed copy per site and week.
// Older completed copies may have no editable document. Never pass those IDs to a write operation.
export function mergeWeeklyReports(documents, archives, projectName) {
  const represented = new Set();
  for (const doc of documents) {
    if (doc.project_name !== projectName || doc.status !== 'approved') continue;
    const start = doc.payload?.period?.currentWeekStart || doc.report_key?.match(/^weekly:(\d{4}-\d{2}-\d{2})/)?.[1];
    if (start) represented.add(start);
  }
  const combined = [...documents];
  for (const report of archives) {
    const start = report.week_start;
    if (report.project_name !== projectName || report.status !== 'completed' || !start || represented.has(start)) continue;
    represented.add(start);
    const payload = report.payload || {};
    const display = payload.period?.display || report.display_period || start;
    combined.push({
      id: 'archive:' + report.id,
      archived: true,
      report_type: 'weekly',
      report_key: 'weekly:' + start,
      title: '주간 업무 보고 - ' + display,
      project_name: projectName,
      author_name: report.author_name || payload.managerName,
      status: 'approved',
      created_at: report.created_at,
      completed_at: report.completed_at,
      updated_at: report.updated_at,
      approval_steps: [],
      payload: {
        ...payload,
        projectName: payload.projectName || projectName,
        managerName: payload.managerName || report.author_name,
        period: { ...payload.period, currentWeekStart: start, display },
      },
    });
  }
  return combined.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

export async function fetchWeeklyArchive(client, projectName) {
  const access = await client.rpc('report_user_can_access_project', { p_project_name: projectName });
  if (access.error) throw access.error;
  if (access.data !== true) return [];
  const { data, error } = await client.from('weekly_reports')
    .select('id,project_name,week_start,display_period,author_name,payload,status,created_at,completed_at,updated_at')
    .eq('project_name', projectName)
    .eq('status', 'completed')
    .order('week_start', { ascending: false });
  if (error) throw error;
  return data || [];
}
