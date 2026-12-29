// The reports table uses local calendar keys, including the leading zeroes.
export function formatYYMMDD(date) {
  const yy = String(date.getFullYear()).slice(2);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yy}.${mm}.${dd}`;
}

// Only normalize the job label. The detailed process belongs to the worker.
const legacyJobs = new Map([
  ['먹메김', '먹매김'], ['경량', '경량벽체'], ['경량골조', '경량벽체'],
  ['경량석고', '경량벽체'], ['천정', '세대천정'],
]);

export function normalizeDailyReportJob(value) {
  const job = String(value || '').trim();
  return legacyJobs.get(job) || job;
}

export function reportDateFromKey(key) {
  const match = /^(\d{2})\.(\d{2})\.(\d{2})$/.exec(key);
  if (!match) return null;
  const date = new Date(2000 + Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return formatYYMMDD(date) === key ? date : null;
}

// Calendar navigation can also open future dates. Keep the selected day reachable
// without generating any report records just to show empty sheets.
export function reportSheetDates(selected, today) {
  const year = selected.getFullYear(), month = selected.getMonth();
  const offset = (year - today.getFullYear()) * 12 + month - today.getMonth();
  const last = offset < 0 ? new Date(year, month + 1, 0).getDate()
    : offset === 0 ? Math.max(today.getDate(), selected.getDate()) : selected.getDate();
  return Array.from({ length: last }, (_, index) => new Date(year, month, last - index));
}

const roster = report => Array.isArray(report?.workers) ? report.workers : [];
const isNoWork = report => !roster(report).length && String(report?.todayTask ?? '').trim() === '작업없음';
// Reports saved before column C was added display the original trade as the process.
export const reportProcess = worker => worker?.process || worker?.job || '';

export function reportMonth(year, month, savedData) {
  const offset = new Date(year, month, 1).getDay();
  const length = new Date(year, month + 1, 0).getDate();
  const cells = Array(Math.ceil((offset + length) / 7) * 7).fill(null);
  let total = 0;
  for (let num = 1; num <= length; num++) {
    const key = formatYYMMDD(new Date(year, month, num));
    const report = savedData[key];
    const count = roster(report).length;
    total += count;
    cells[offset + num - 1] = { num, key, count, noWork: isNoWork(report) };
  }
  return { cells, total };
}

export function reportDay(date, savedData) {
  const key = formatYYMMDD(date);
  const report = savedData[key];
  const workers = roster(report);
  const jobs = new Map();
  let dayTotal = 0;
  let nightTotal = 0;
  // Keep the editor's row order and count each person once, even with both shifts.
  const rows = workers.map(worker => {
    const job = normalizeDailyReportJob(worker?.job) || '미지정';
    const day = Number(worker?.day ?? 1) || 0;
    const night = Number(worker?.night) || 0;
    jobs.set(job, (jobs.get(job) || 0) + 1);
    dayTotal += day;
    nightTotal += night;
    return {
      job, day, night, name: worker?.name || '미등록',
      process: reportProcess(worker),
      location: worker?.location || '',
      workContent: worker?.workContent ?? worker?.work_content ?? '',
      remark: worker?.remark ?? '',
    };
  });
  return {
    date: key, dayName: '일월화수목금토'[date.getDay()], noWork: isNoWork(report),
    rows, jobs: Array.from(jobs), dayTotal, nightTotal,
  };
}
