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

// A report row id identifies a line on one day, never the person behind it.
const directoryKey = (site, name) => JSON.stringify([site, normalizeSearch(name)]);
const linkKey = (site, name, job, source, date) =>
  JSON.stringify([site, normalizeSearch(name), job, source || '', date]);

export function attendanceDirectory(data) {
  const index = new Map();
  for (const entry of data.records) {
    const key = directoryKey(entry.site, entry.nm);
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(entry);
  }
  for (const group of index.values()) {
    group.sort((a, b) => a.db_no - b.db_no || compare(a.ref, b.ref));
  }
  for (const link of data.links || []) {
    index.set(linkKey(link.site, link.nm, link.job, link.source, link.day), link);
  }
  return index;
}

export function workerChoices(directory, site, name) {
  return directory?.get(directoryKey(site, name)) || [];
}

export function reportIdentity(directory, site, row) {
  const choices = workerChoices(directory, site, row.name).filter(v => v.kind === 'db');
  const explicit = choices.find(v => v.ref === row.workbookWorkerId);
  const needsChoice = new Set(choices.map(v => v.person)).size > 1;
  const ref = explicit?.ref || (!needsChoice && !row.workbookWorkerId ? choices[0]?.ref : null);
  return { choices, ref, needsChoice: needsChoice || (!!row.workbookWorkerId && !explicit && choices.length > 0) };
}

function resolvePerson(directory, site, row, date, job) {
  const options = workerChoices(directory, site, row.name);
  const ref = row.workbookWorkerId;
  const pick = options.find(v => v.ref === ref && v.kind === 'db');
  const link = !pick && directory?.get(linkKey(site, row.name, job, ref, date));
  if (link) {
    const namesakes = workerChoices(directory, site, link.name);
    return { person: link.person, source: 'db', linkedName: link.name, linkedDbNo: link.db_no, reason: '',
      suffix: namesakes.some(v => v.person !== link.person) ? ' · ' + link.db_no : '' };
  }
  const unique = new Set(options.map(v => v.person)).size === 1;
  const evidence = !ref && !unique
    ? options.filter(v => v.matches?.some(([day, trade]) => day === date && trade === job)) : [];
  // A previously linked ID must not silently transfer to a different namesake.
  const hit = ref ? pick : unique ? options[0]
    : new Set(evidence.map(v => v.person)).size === 1 ? evidence[0] : null;
  const ambiguous = options.length > 1 || !!ref;
  return {
    person: hit?.person || null,
    source: hit?.kind || 'unknown',
    suffix: hit && !unique ? ' · ' + hit.db_no : '',
    reason: hit ? '' : ambiguous ? '동명이인 또는 연결 정보 확인 필요' : '근로자DB 및 현장 계약 등록부 미확인',
  };
}

// Keep a row per trade for attendance, and a separate identity for headcounts.
function workerFor(map, row, directory, site, date) {
  const name = String(row?.name || '').trim();
  if (!name) return null;
  const job = String(row?.job || '').trim() || '미지정';
  const identity = resolvePerson(directory, site, row, date, job);
  const sourceRef = row.workbookWorkerId || '';
  const key = JSON.stringify([job, identity.person || [directory ? site : '', normalizeSearch(name), sourceRef]]);
  if (!map.has(key)) map.set(key, { key, job, sourceRef, name: identity.linkedName || name, ...identity });
  const worker = map.get(key);
  if (identity.linkedDbNo) {
    worker.reviewed ??= new Map();
    if (!worker.reviewed.has(site)) worker.reviewed.set(site, new Map());
    worker.reviewed.get(site).set(date, identity.linkedDbNo);
  }
  return worker;
}

export function pendingCase(worker) {
  const days = [...worker.months].flatMap(([month, dates]) =>
    [...dates].map(day => month.slice(2).replace('-', '.') + '.' + pad(day))).sort();
  return { name: worker.name, job: worker.job, source: worker.sourceRef, days };
}

export function workforceCounts(rows) {
  const people = new Set();
  const database = new Set();
  let pending = 0;
  for (const row of rows) {
    if (!row.person) { pending++; continue; }
    people.add(row.person);
    if (row.source === 'db') database.add(row.person);
  }
  return { people: people.size, database: database.size, contract: people.size - database.size,
    registrations: rows.length, pending };
}

export function monthlyTotals(rows, month) {
  const present = rows.filter(w => w.months.has(month));
  return { ...workforceCounts(present), days: present.reduce((n, w) => n + w.months.get(month).size, 0) };
}

export function buildMonth(year, month, reports, directory, site = '') {
  const workers = new Map();
  const days = Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, i) => {
    const date = new Date(year, month, i + 1);
    const key = formatYYMMDD(date);
    for (const row of reportWorkers(reports[key]?.workers)) {
      const worker = workerFor(workers, row, directory, site, key);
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

export function buildCumulative(reports, directory) {
  const workers = new Map();
  for (const report of reports) {
    const date = reportDate(report.date);
    if (!date) continue;
    const month = date.getFullYear() + '-' + pad(date.getMonth() + 1);
    const project = String(report.project_name || '').trim() || '현장 미등록';
    const dateKey = formatYYMMDD(date);
    for (const row of reportWorkers(report.workers)) {
      const worker = workerFor(workers, row, directory, project, dateKey);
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
