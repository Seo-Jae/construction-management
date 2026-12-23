import test from 'node:test';
import assert from 'node:assert/strict';
import { dashboardTimeline, formatRemainingDays, parseDateKeyToUtc } from '../src/utils/dashboardTimeline.js';

test('공사 종료일까지의 남은 일수는 오늘을 제외하고 연도 경계와 윤일을 반영한다', () => {
  assert.equal(formatRemainingDays('2026.12.31', '2026-12-23'), '8일');
  assert.equal(formatRemainingDays('2027.01.01', '2026-12-31'), '1일');
  assert.equal(formatRemainingDays('2028.03.01', '2028-02-28'), '2일');
});

test('종료일 당일과 종료 후, 일정 미등록을 구분한다', () => {
  assert.equal(formatRemainingDays('2026.12.23', '2026-12-23'), '오늘 종료');
  assert.equal(formatRemainingDays('2026.12.22', '2026-12-23'), '종료');
  assert.equal(formatRemainingDays('일정 미등록', '2026-12-23'), '–');
  assert.equal(formatRemainingDays('2026.02.29', '2026-02-28'), '–');
});

test('dashboard dates accept the project and report formats and reject invalid calendar days', () => {
  assert.equal(parseDateKeyToUtc('24.02.29'), Date.UTC(2024, 1, 29));
  assert.equal(parseDateKeyToUtc('2024-02-29'), Date.UTC(2024, 1, 29));
  for (const value of ['-', '', null, '25.02.29', '26.00.01', '26.03.32']) {
    assert.equal(parseDateKeyToUtc(value), null);
  }
});

test('timeline separates calendar time from work progress and includes the end day', () => {
  const { bars, years, marker } = dashboardTimeline([
    { startDate: '25.06.30', endDate: '26.12.31', progressRate: 5 },
    { startDate: '26.12.21', endDate: '26.12.21' },
    { startDate: '2027-01-01', endDate: '2028-02-29' },
    { startDate: '25.06.30', endDate: '26.12.20' },
    { startDate: '-', endDate: '-' },
    { startDate: '30.02.01', endDate: '25.01.01' },
  ], '26.12.21');
  assert.deepEqual(years.map(({ year }) => year), [2025, 2026, 2027, 2028]);
  assert.ok(Math.abs(bars[0].left + bars[0].width * bars[0].elapsed / 100 - marker) < 1e-8);
  assert.ok(bars[1].width > 0);
  assert.deepEqual(bars.slice(1).map(bar => bar?.elapsed ?? null), [100, 0, 100, null, null]);
});

test('no schedules, long periods and a year boundary retain a bounded axis', () => {
  assert.equal(dashboardTimeline([], '26.12.31').marker, 100);
  assert.equal(dashboardTimeline([], '27.01.01').years[0].year, 2027);
  const { years } = dashboardTimeline([{ startDate: '00.01.01', endDate: '99.12.31' }], '26.07.01');
  assert.ok(years.length <= 8);
  assert.equal(years.at(-1).left + years.at(-1).width, 100);
})
