import { ATTENDANCE_TRADE_OPTIONS } from './attendance.js';
import { normalizeDailyReportJob } from './dailyReportCalendar.js';

export const dailyWorkerHints = Object.freeze({
  location: '00동 00호',
  workContent: '경량골조 작업, 경량천정틀 설치, 1차 몰딩 등',
});

// Normalize legacy labels only when reading old reports. A new A-cell
// entry must match a company category, not an alias or a previous typo.
export function isDailyReportJob(value) {
  return ATTENDANCE_TRADE_OPTIONS.includes(String(value ?? '').trim());
}

export function dailyWorkerOptions(reports, siteProcesses) {
  const history = dailyReportSuggestions(reports, 'job', ATTENDANCE_TRADE_OPTIONS, normalizeDailyReportJob);
  return {
    job: history.filter(isDailyReportJob),
    // C continues to offer all historical choices and accepts free text.
    process: dailyReportSuggestions(reports, 'process', [...ATTENDANCE_TRADE_OPTIONS, ...siteProcesses, ...history]),
  };
}

const related = new Map([
  ['먹매김', ['바닥먹', '허리먹']], ['단열', ['합지']],
  ['몰딩', ['1차몰딩', '2차몰딩']], ['걸레받이', ['1차 걸레받이', '2차 걸레받이']],
]);

export function processChoices(job, options) {
  const group = normalizeDailyReportJob(job);
  const values = new Set([...options.process, ...options.job]);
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
