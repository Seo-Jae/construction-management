import { normalizeDailyReportJob, reportProcess } from './dailyReportCalendar.js';

function record(groups, name, num, week, weekCount) {
  let row = groups.get(name);
  if (!row) {
    row = {
      name, total: 0, workDays: 0, daily: Array(32).fill(0),
      weekly: Array(weekCount).fill(0), breakdown: new Map(),
    };
    groups.set(name, row);
  }
  if (!row.daily[num]) row.workDays++;
  row.daily[num]++;
  row.weekly[week]++;
  row.total++;
  return row;
}

// Use the calendar's actual slots (including partial weeks). One roster row is
// one attendance, even for a split shift or two people with the same name.
export function dailyReportSummary(month, reports) {
  const jobs = new Map(), processes = new Map();
  const weeks = Array.from({ length: month.cells.length / 7 }, (_, i) => ({
    days: month.cells.slice(i * 7, i * 7 + 7), total: 0,
  }));
  let workDays = 0;
  month.cells.forEach((cell, slot) => {
    if (!cell?.count) return;
    workDays++;
    const week = Math.floor(slot / 7);
    for (const worker of reports[cell.key].workers) {
      const job = normalizeDailyReportJob(worker?.job) || '미지정';
      const process = String(reportProcess(worker)).trim() || '미지정';
      const jobRow = record(jobs, job, cell.num, week, weeks.length);
      const processRow = record(processes, process, cell.num, week, weeks.length);
      // Share each intersection between both drill-down directions and the matrix.
      let pair = jobRow.breakdown.get(process);
      if (!pair) {
        pair = { job, process, total: 0, workDays: 0, lastDay: 0 };
        jobRow.breakdown.set(process, pair);
        processRow.breakdown.set(job, pair);
      }
      if (pair.lastDay !== cell.num) pair.workDays++;
      pair.lastDay = cell.num;
      pair.total++;
      weeks[week].total++;
    }
  });
  const ranked = groups => [...groups.values()].sort((a, b) => b.total - a.total);
  const fixed = ['소장', '관리자', '직영'];
  const crossRows = [
    ...fixed.map(job => jobs.get(job)).filter(Boolean),
    ...[...jobs.values()].filter(row => !fixed.includes(row.name)),
  ];
  return {
    total: month.total, workDays, average: workDays ? month.total / workDays : 0,
    weeks, jobs: ranked(jobs), processes: ranked(processes), crossRows,
  };
}
