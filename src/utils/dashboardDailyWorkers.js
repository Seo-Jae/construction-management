const jobOrder = [
  '소장', '관리자', '직영', '먹매김', '단열', '합지', '경량벽체', '세대천정',
  '공용홀천정', '몰딩', '걸레받이', '수장', '외주', '기타', '용역',
];

function jobRank(job) {
  const rank = jobOrder.indexOf(job);
  return rank === -1 ? jobOrder.length : rank;
}

// Match the daily report's job/process distinction. The header counts shifts, not roster rows.
export function dailyRoster(workers) {
  if (!Array.isArray(workers)) return [];
  return workers
    .filter((row) => Number(row?.day) > 0 || Number(row?.night) > 0)
    .map((row) => ({
      job: String(row.job || '').trim() || '기타',
      name: String(row.name || '').trim() || '미등록',
      process: String(row.process || '').trim() || '—',
    }))
    .sort((a, b) => jobRank(a.job) - jobRank(b.job) ||
      a.job.localeCompare(b.job, 'ko') || a.name.localeCompare(b.name, 'ko'));
}
