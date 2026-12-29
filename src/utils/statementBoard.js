import { LEGACY_PROJECT_SCHEDULES } from './legacyProjectSchedules.js';

export const boardLabels = {
  blocked: '조회 제한', empty: '미작성', draft: '작성 중', completed: '작성완료',
  pending: '결재 요청 중', approved: '최종 승인', rejected: '반려', closed: '마감 완료',
  cancelled: '요청 취소',
};

export function todayInSeoul(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(date);
}

export function won(value) {
  return value == null || value === '' || !Number.isFinite(Number(value))
    ? '—' : Number(value).toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + '원';
}

export function constructionPeriod(site) {
  const legacy = LEGACY_PROJECT_SCHEDULES[site.project] || {};
  const format = value => {
    const parts = String(value || '').trim().match(/^(\d{2}|\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
    if (!parts) return '';
    return [parts[1].padStart(4, '20'), parts[2].padStart(2, '0'), parts[3].padStart(2, '0')].join('.');
  };
  const start = format(site.start) || format(site.configStart) || format(legacy.startDate);
  const end = format(site.end) || format(site.configEnd) || format(legacy.endDate);
  return start || end ? (start || '시작일 미정') + ' – ' + (end || '종료일 미정') : '공사기간 미등록';
}

export function documentState(doc, allowed) {
  if (!allowed) return 'blocked';
  if (!doc) return 'empty';
  const state = doc.submission?.approval || doc.status;
  if (state === 'confirmed') return 'completed';
  return boardLabels[state] ? state : 'draft';
}

export function boardRows(sites, month = '') {
  return sites.map(site => {
    const choose = documents => documents?.find(d => !month || d.month === month);
    const claim = site.claimAccess ? choose(site.claims) : undefined;
    const labor = site.laborAccess ? choose(site.labor) : undefined;
    const submission = ['submitted', 'confirmed'].includes(claim?.submission?.phase) ? claim.submission : null;
    return {
      ...site, claim, labor, submission, period: constructionPeriod(site),
      claimState: documentState(claim, site.claimAccess),
      laborState: documentState(labor, site.laborAccess),
    };
  });
}

export function boardMonths(sites, current = todayInSeoul().slice(0, 7)) {
  const months = new Set([current]);
  for (const site of sites) {
    for (const doc of [...(site.claims || []), ...(site.labor || [])]) {
      if (/^\d{4}-\d{2}$/.test(doc.month)) months.add(doc.month);
    }
  }
  return [...months].sort().reverse();
}

export const filters = [
  ['all', '전체 현장'], ['empty', '미작성'], ['draft', '작성 중'],
  ['pending', '결재 요청 중'], ['submitted', '원청사 미확정'], ['confirmed', '원청사 확정'],
];

export function matchFilter(row, key) {
  return key === 'all' || row.claimState === key || row.laborState === key || row.submission?.phase === key;
}

export function submissionTotals(rows) {
  const total = { requested: null, applied: null, missing: 0 };
  for (const { submission } of rows) {
    if (!submission) continue;
    for (const key of ['requested', 'applied']) {
      if (submission[key] != null) total[key] = (total[key] || 0) + Math.round(Number(submission[key]) * 100);
      else if (key === 'applied') total.missing += 1;
    }
  }
  for (const key of ['requested', 'applied']) if (total[key] != null) total[key] /= 100;
  return total;
}

export function submissionFields(data) {
  const saved = data.submission;
  return {
    phase: saved?.phase === 'confirmed' ? 'confirmed' : 'submitted',
    submittedOn: saved?.submittedOn || todayInSeoul(),
    requested: String(saved?.requested ?? data.amount ?? ''),
    applied: String(saved?.applied ?? ''),
  };
}
export function validateSubmission(fields) {
  if (fields.phase === 'unsubmitted') return '';
  if (!fields.submittedOn || fields.submittedOn > todayInSeoul()) return '오늘까지의 제출일을 입력하세요.';
  const valid = value => /^-?\d{1,15}(\.\d{1,2})?$/.test(value);
  if (!valid(fields.requested)) return '요청금액을 입력하세요.';
  if ((fields.phase === 'confirmed' || fields.applied !== '') && !valid(fields.applied)) return '반영금액을 입력하세요.';
  return '';
}
