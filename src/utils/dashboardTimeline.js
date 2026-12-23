const DAY = 86400000;

export function parseDateKeyToUtc(value) {
  const match = /^(\d{2}|\d{4})[.-](\d{1,2})[.-](\d{1,2})$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const year = Number(match[1]) + (match[1].length === 2 ? 2000 : 0);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const time = Date.UTC(year, month, day);
  const date = new Date(time);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month || date.getUTCDate() !== day) {
    return null;
  }
  return time;
}

export function formatRemainingDays(endDate, todayKey) {
  const end = parseDateKeyToUtc(endDate);
  const today = parseDateKeyToUtc(todayKey);
  if (end === null || today === null) return '–';
  const days = (end - today) / DAY;
  if (days < 0) return '종료';
  if (days === 0) return '오늘 종료';
  return days.toLocaleString('ko-KR') + '일';
}

// Use day boundaries in the Korean calendar, independent of the browser's time zone.
// The display date and the project's final day are both inclusive.
export function dashboardTimeline(projects, todayKey) {
  const today = parseDateKeyToUtc(todayKey);
  if (today === null) return null;
  let first = today;
  let last = today;
  const periods = projects.map(({ startDate, endDate }) => {
    const start = parseDateKeyToUtc(startDate);
    const end = parseDateKeyToUtc(endDate);
    if (start === null || end === null || start > end) return null;
    first = Math.min(first, start);
    last = Math.max(last, end);
    return { start, until: end + DAY };
  });
  const startYear = new Date(first).getUTCFullYear();
  const endYear = new Date(last).getUTCFullYear();
  const from = Date.UTC(startYear, 0, 1);
  const until = Date.UTC(endYear + 1, 0, 1);
  const percent = (time) => 100 * (time - from) / (until - from);
  const years = [];
  const step = Math.ceil((endYear - startYear + 1) / 8);
  for (let year = startYear; year <= endYear; year += step) {
    const left = percent(Date.UTC(year, 0, 1));
    const right = percent(Math.min(until, Date.UTC(year + step, 0, 1)));
    years.push({ year, left, width: right - left });
  }
  return {
    years,
    marker: percent(today + DAY),
    bars: periods.map((period) => {
      if (!period) return null;
      const { start, until: end } = period;
      return {
        left: percent(start),
        width: percent(end) - percent(start),
        elapsed: 100 * Math.min(1, Math.max(0, (today + DAY - start) / (end - start))),
      };
    }),
  };
}
