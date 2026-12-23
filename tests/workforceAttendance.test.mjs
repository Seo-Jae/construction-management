import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMonth, buildCumulative, recentMonths, totalDays, durationGroup } from '../src/utils/workforceAttendance.js';

const worker = { name: '김예시', job: '합지' };

test('월간 출역표와 달력은 같은 일자를 한 번만 집계하고 윤년과 직종을 구분한다', () => {
  const month = buildMonth(2024, 1, {
    '24.02.01': { workers: [worker, { ...worker, night: 1 }, { ...worker, job: '직영' }] },
    '24.02.29': { workers: [worker, { name: ' ' }] },
    '24.03.01': { workers: [worker] },
  });
  assert.equal(month.days.length, 29);
  assert.equal(month.days[0].weekDay, 4);
  assert.equal(month.days.at(-1).key, '24.02.29');
  assert.equal(month.workers.length, 2);
  assert.deepEqual([...month.workers.find(w => w.job === '합지').days], [1, 29]);
  assert.equal(month.workers.reduce((n, w) => n + w.days.size, 0), 3);
  assert.equal(buildMonth(2025, 1, {}).days.length, 28);
});

test('누계 조회의 월별 일수와 전체 개월 수는 중복 일보와 같은 날의 여러 현장을 한 번만 센다', () => {
  const [row] = buildCumulative([
    { date: '2026-12-01', workers: [worker, worker], project_name: '가' },
    { date: '26.12.01', workers: [worker], project_name: '나' },
    { date: '2026.12.23', workers: JSON.stringify([worker]), project_name: '나' },
    { date: '26.11.01', workers: [worker], project_name: '가' },
    { date: '26.02.31', workers: [worker], project_name: '가' },
    { date: '24.01.03', workers: [worker], project_name: '가' },
  ]);
  assert.equal(row.latestSite, '나');
  assert.equal(row.sites.size, 2);
  assert.equal(row.months.get('2026-12').size, 2);
  assert.equal(row.months.size, 3);
  assert.equal(totalDays(row.months), 4);
  assert.equal(totalDays(row.sites.get('가')), 3);
  assert.equal(totalDays(row.sites.get('나')), 2);
});

test('19개월 표시 구간이 이동해도 전체 개월 수와 10·11·12개월 및 초과자 기준을 유지한다', () => {
  const months = recentMonths(2026, 11);
  assert.equal(months.length, 19);
  assert.equal(months[0], '2025-06');
  assert.equal(months.at(-1), '2026-12');
  assert.equal(recentMonths(2027, 0)[0], '2025-07');
  const rows = buildCumulative(months.map((key, i) => ({
    date: key + '-01', project_name: '가',
    workers: [9, 10, 11, 12, 13].filter(n => i < n).map(n => ({ ...worker, name: '작업자' + n })),
  })));
  assert.deepEqual(rows.map(w => durationGroup(w.months.size)), ['over', '12', '11', '10', '']);
});
