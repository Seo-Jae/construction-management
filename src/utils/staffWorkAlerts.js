import { countMissingContracts } from './contractWorkSummary.js';
import { hasMeaningfulDailyReport } from './dashboardReportTasks.js';
import { normalizeWorkforceDate } from './workforceSummary.js';

export const ALERT_SESSION_KEY = 'wooklim-staff-work-alert-seen';
export const hiddenKey = (userId, today) =>
  `constructionManagementMainWorkAlertHidden:${userId}:${today}`;

// The session gate survives a reload. The per-day preference also survives signing out.
export function readPreference(userId, today, storage = window) {
  const key = hiddenKey(userId, today);
  try {
    const hidden = storage.localStorage.getItem(key) === '1';
    return { key, hidden, login: !hidden && storage.sessionStorage.getItem(ALERT_SESSION_KEY) !== userId };
  } catch {
    return { key, hidden: false, login: true, storageError: true };
  }
}

export function workAlertRows({ today, reports, contracts, progress, canDaily, canProgress, canContract }) {
  const rows = [];
  const dailyRows = reports?.error ? null : reports?.data;
  if (canDaily) {
    const written = dailyRows?.some(row =>
      normalizeWorkforceDate(row.date) === today && hasMeaningfulDailyReport(row));
    rows.push({ view: 'daily', title: '출력 일보 작성', action: '작성하기',
      pending: written == null ? null : !written, complete: '작성 완료' });
  }
  if (canProgress) {
    rows.push({ view: 'progress-input', title: '공종별 현황 입력', action: '입력하기',
      pending: progress?.error || progress?.count == null ? null : Number(progress.count) === 0,
      complete: '입력 완료' });
  }
  if (canContract) {
    const missing = dailyRows && !contracts?.error && contracts?.data
      ? countMissingContracts(contracts.data, dailyRows) : null;
    rows.push({ view: 'labor-contract', title: '근로계약서 작성', action: '작성하기',
      pending: missing == null ? null : missing > 0, complete: '미작성 없음',
      detail: missing > 0 ? `${missing.toLocaleString()}명 미작성` : '' });
  }
  return rows;
}
