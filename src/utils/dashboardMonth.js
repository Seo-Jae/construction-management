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

export function monthContractCount(userId, project, month) {
  return sharedDashboardRead(['contract-count', userId, project, month], () =>
    dashboardRead(() => supabase.rpc('staff_contract_task_count', {
      p_project_name: project, p_contract_month: month,
    })));
}
