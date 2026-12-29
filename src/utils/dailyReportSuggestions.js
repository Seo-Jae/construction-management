import { ATTENDANCE_TRADE_OPTIONS } from './attendance.js';
import { normalizeDailyReportJob } from './dailyReportCalendar.js';

export const dailyWorkerHints = Object.freeze({
  location: '00동 00호',
  workContent: '경량골조 작업, 경량천정틀 설치, 1차 몰딩 등',
});

// These daily roster categories stay together without changing the attendance portal.
const jobsAfterHapji = ['CRC', '아트월'];
const dailyReportJobs = new Set([...ATTENDANCE_TRADE_OPTIONS, ...jobsAfterHapji]);

// Normalize legacy labels only when reading old reports. A new A-cell
// entry must match a company category, not an alias or a previous typo.
export function isDailyReportJob(value) {
  return dailyReportJobs.has(String(value ?? '').trim());
}

// Suggestions only. Never use this list to validate or rewrite a saved C value.
export const DAILY_STANDARD_PROCESSES = Object.freeze([
  '소장', '관리자', '직영', '바닥먹', '허리먹', '단열', '합지', '경량골조', '경량석고',
  '세대천정', '공용홀천정', '1차몰딩', '2차몰딩', '1차 걸레받이', '2차 걸레받이',
  '수장', '그라스크로스', '양중', '신호수', '외주', '용역', '기타',
]);

const details = new Map([
  ['먹매김', ['바닥먹', '허리먹']],
  ['경량벽체', ['경량골조', '경량석고']],
  ['몰딩', ['1차몰딩', '2차몰딩']],
  ['걸레받이', ['1차 걸레받이', '2차 걸레받이']],
]);

export function defaultWorkerProcess(job) {
  return details.has(job) ? '' : job;
}

export function dailyWorkerOptions(reports) {
  const history = dailyReportSuggestions(reports, 'job', ATTENDANCE_TRADE_OPTIONS, normalizeDailyReportJob);
  // Preserve each site's history order outside the fixed 합지 → CRC → 아트월 group.
  const job = history.filter(name => !jobsAfterHapji.includes(name) && isDailyReportJob(name));
  job.splice(job.indexOf('합지') + 1, 0, ...jobsAfterHapji);
  return { job, process: DAILY_STANDARD_PROCESSES };
}

const related = new Map([...details, ['단열', ['합지']], ['수장', ['그라스크로스']]]);

export function processChoices(job, options) {
  const group = normalizeDailyReportJob(job);
  const values = new Set(options.process);
  const suggested = new Set([group, ...(related.get(group) ?? [])].filter(name => name && values.has(name)));
  for (const name of values) if (group && normalizeDailyReportJob(name) === group) suggested.add(name);
  return { values: [...suggested, ...[...values].filter(name => !suggested.has(name))], suggested };
}

const initials = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
export function matchesDailyChoice(name, input) {
  const clean = value => value.replace(/\s+/g, '').toLowerCase();
  const query = clean(input), text = clean(name);
  return text.includes(query) || text.replace(/[가-힣]/g, ch => initials[Math.floor((ch.charCodeAt(0) - 44032) / 588)]).includes(query);
}

// Previously used names come first; keep job categories separate from process names.
export function dailyReportSuggestions(reports, field, defaults, normalize = value => String(value || '').trim()) {
  const names = Object.keys(reports).sort().flatMap(date =>
    (reports[date]?.workers || []).map(worker => normalize(worker?.[field])));
  return [...new Set([...names, ...defaults.map(normalize)].filter(Boolean))];
}

export function workerAutocompleteCommitValue(input) {
  const activeId = input?.getAttribute('aria-activedescendant');
  const option = activeId ? input.ownerDocument.getElementById(activeId) : null;
  return String(option?.getAttribute('role') === 'option' ? option.textContent : input?.value || '').trim();
}
