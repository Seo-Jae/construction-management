import { supabase } from '../supabaseClient';
import { dashboardRead, sharedDashboardRead } from './dashboardReads.js';

async function pages(query) {
  const rows = [];
  for (let from = 0; ; from += 500) {
    const result = await dashboardRead(() => query().range(from, from + 499));
    if (result.error) return result;
    rows.push(...(result.data || []));
    if (!result.data || result.data.length < 500) return { data: rows, error: null };
  }
}

export function monthReports(userId, project, month) {
  const short = month.slice(2);
  const variants = [month, short].flatMap(prefix =>
    [`date.like.${prefix}-%`, `date.like.${prefix.replace('-', '.')}.%`]);
  return sharedDashboardRead(['reports', userId, project, month], () =>
    pages(() => supabase.from('daily_reports')
      .select('project_name,date,workers,tasks,today_task,tomorrow_task')
      .eq('project_name', project).or(variants.join(',')).order('date').order('id')));
}

export function monthContracts(userId, project, month) {
  return sharedDashboardRead(['contracts', userId, project, month], () =>
    pages(() => supabase.rpc('labor_get_contract_month', {
      p_project_name: project, p_contract_month: month,
    }).order('requirement_id')));
}
