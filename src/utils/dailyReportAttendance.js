import { normalizeDailyReportJob } from './dailyReportCalendar.js';
import { orderDailyReportWorkers } from './dailyReportWorkerOrder.js';

// Fixed-width yy.mm.dd keys let us visit only this month's sheets in date order.
export function reportAttendance(date, reports) {
  const jobs = new Map();
  const add = (job, firstDay) => {
    if (!jobs.has(job)) jobs.set(job, { job, firstDay, today: 0, previous: 0, total: 0 });
    return jobs.get(job);
  };
  for (const job of ['소장', '관리자', '직영']) add(job, 1);
  const lastDay = Number(date.slice(-2));
  for (let day = 1; day <= lastDay; day++) {
    const workers = reports[date.slice(0, 6) + String(day).padStart(2, '0')]?.workers;
    if (!Array.isArray(workers)) continue;
    for (const worker of orderDailyReportWorkers(workers)) {
      const job = normalizeDailyReportJob(worker?.job);
      if (!job && !String(worker?.name || '').trim()) continue;
      const row = add(job || '미지정', day);
      row[day === lastDay ? 'today' : 'previous']++;
      row.total++;
    }
  }
  return [...jobs.values()];
}

// Both print templates have two seven-row blocks. Preserve the full roster and
// totals even when more trades are present than fit on the printed page.
export function attendanceCells(rows, lastRow, sheets = []) {
  const day = sheets.length || 1;
  const cells = {};
  for (let index = 0; index < 14; index++) {
    const n = 8 + index % 7;
    const [label, today, previous, total] = (index < 7 ? 'BCEF' : 'HIKL').split('').map(col => col + n);
    const overflow = index === 13 && rows.length > 14;
    const row = overflow ? rows.slice(index).reduce((sum, item) => ({
      ...sum, today: sum.today + item.today, previous: sum.previous + item.previous, total: sum.total + item.total,
    }), { job: '기타(합산)', firstDay: rows[14].firstDay, today: 0, previous: 0, total: 0 }) : rows[index];
    const first = row?.firstDay ?? 1;
    if (day > first) {
      const reference = `'${sheets[first - 1]}'!${label}`;
      cells[label] = { formula: `IF(${reference}="","",${reference})`, result: row?.job ?? '' };
    } else {
      cells[label] = row?.job ?? null;
    }
    const left = `$B$18:$B$${lastRow}`, right = `$H$18:$H$${lastRow}`;
    const count = overflow
      ? `COUNTA(${left},${right})-SUM(C8:C14,I8:I13)`
      : `IF(${label}="",0,SUMPRODUCT(--EXACT(${left},${label}))+SUMPRODUCT(--EXACT(${right},${label})))`;
    cells[today] = { formula: count, result: row?.today ?? 0 };
    cells[previous] = day > 1
      ? { formula: `'${sheets[day - 2]}'!${total}`, result: row?.previous ?? 0 }
      : row?.previous ?? 0;
    cells[total] = { formula: `${today}+${previous}`, result: row?.total ?? 0 };
  }
  return cells;
}
