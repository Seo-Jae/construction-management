import { formatYYMMDD, reportDateFromKey } from './dailyReportCalendar.js';

const jobs = [
  '소장', '관리자', '직영', '먹매김', '단열', '합지', '경량벽체',
  '세대천정', '공용홀천정', '몰딩', '걸레받이', '수장', '외주', '기타', '용역',
];

export const normalizeSearch = value => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const jobRank = job => jobs.includes(job) ? jobs.indexOf(job) : jobs.length;
const compare = new Intl.Collator('ko', { numeric: true }).compare;
const byJob = (a, b) => jobRank(a.job) - jobRank(b.job) || compare(a.job, b.job) || compare(a.name, b.name);
const pad = n => String(n).padStart(2, '0');

function reportWorkers(value) {
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return []; }
  }
  return Array.isArray(value) ? value : [];
}

// Keep the original attendance identity. Duplicate rows or two shifts count as one date.
function workerFor(map, row) {
  const name = String(row?.name || '').trim();
  if (!name) return null;
  const job = String(row?.job || '').trim() || '미지정';
  const key = job + '::' + normalizeSearch(name);
  if (!map.has(key)) map.set(key, { key, job, name });
  return map.get(key);
}

export function buildMonth(year, month, reports) {
  const workers = new Map();
  const days = Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, i) => {
    const date = new Date(year, month, i + 1);
    const key = formatYYMMDD(date);
    for (const row of reportWorkers(reports[key]?.workers)) {
      const worker = workerFor(workers, row);
      if (worker) (worker.days ??= new Set()).add(i + 1);
    }
    return { num: i + 1, weekDay: date.getDay(), key };
  });
  return { days, workers: [...workers.values()].sort(byJob) };
}

export function recentMonths(year, monthIndex) {
  return Array.from({ length: 19 }, (_, i) => {
    const date = new Date(year, monthIndex - 18 + i, 1);
    return date.getFullYear() + '-' + pad(date.getMonth() + 1);
  });
}

function reportDate(value) {
  const key = String(value ?? '').trim();
  if (key.length === 8) return reportDateFromKey(key);
  const match = /^(\d{4})[-.](\d{2})[-.](\d{2})$/.exec(key);
  if (!match) return null;
  const date = new Date(+match[1], +match[2] - 1, +match[3]);
  return date.getFullYear() === +match[1] && date.getMonth() === +match[2] - 1 &&
    date.getDate() === +match[3] ? date : null;
}

function addDay(months, month, day) {
  if (!months.has(month)) months.set(month, new Set());
  months.get(month).add(day);
}

export function buildCumulative(reports) {
  const workers = new Map();
  for (const report of reports) {
    const date = reportDate(report.date);
    if (!date) continue;
    const month = date.getFullYear() + '-' + pad(date.getMonth() + 1);
    const project = String(report.project_name || '').trim() || '현장 미등록';
    for (const row of reportWorkers(report.workers)) {
      const worker = workerFor(workers, row);
      if (!worker) continue;
      worker.months ??= new Map();
      worker.sites ??= new Map();
      if (!worker.sites.has(project)) worker.sites.set(project, new Map());
      // Keep site detail, but count overlapping dates and months only once in the total.
      addDay(worker.sites.get(project), month, date.getDate());
      addDay(worker.months, month, date.getDate());
      if (!worker.lastDate || worker.lastDate < date) {
        worker.lastDate = date;
        worker.latestSite = project;
      }
    }
  }
  return [...workers.values()].sort((a, b) => b.months.size - a.months.size || byJob(a, b));
}

export const totalDays = months => [...months.values()].reduce((n, days) => n + days.size, 0);

export function durationGroup(months) {
  if (months > 12) return 'over';
  return months >= 10 ? String(months) : '';
}
