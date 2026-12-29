import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reportMonth } from '../src/utils/dailyReportCalendar.js';
import { dailyReportSummary } from '../src/utils/dailyReportSummary.js';

function summarize(reports, year = 2026, month = 0) {
  const calendar = reportMonth(year, month, reports);
  const data = dailyReportSummary(calendar, reports);
  const sum = values => values.reduce((total, value) => total + value, 0);
  assert.equal(data.total, calendar.total);
  assert.equal(sum(data.weeks.map(week => week.total)), data.total);
  for (const rows of [data.processes, data.jobs, data.crossRows]) {
    assert.equal(sum(rows.map(row => row.total)), data.total);
    for (const row of rows) {
      assert.equal(sum(row.weekly), row.total);
      assert.equal(sum(row.daily), row.total);
      assert.equal(sum([...row.breakdown.values()].map(pair => pair.total)), row.total);
    }
  }
  for (const [index, week] of data.weeks.entries()) {
    assert.equal(sum(week.days.map(cell => cell?.count || 0)), week.total);
    for (const rows of [data.processes, data.jobs]) {
      assert.equal(sum(rows.map(row => row.weekly[index])), week.total);
    }
  }
  return data;
}

test('January daily totals and both dimensions reconcile to 221 attendances across calendar weeks', () => {
  const counts = [0, 0, 0, 0, 5, 7, 13, 11, 13, 11, 0, 11, 11, 11, 11, 14, 14, 0, 11, 11, 7, 7, 11, 6, 0, 9, 9, 9, 9];
  const reports = Object.fromEntries(counts.map((count, index) => [
    '26.01.' + String(index + 1).padStart(2, '0'),
    { workers: Array.from({ length: count }, (_, i) => ({
      job: i % 2 ? '먹매김' : '직영', process: i % 3 ? '직영' : '단열',
    })) },
  ]));
  reports['25.12.31'] = reports['26.01.05'];
  reports['26.02.01'] = reports['26.01.05'];
  const data = summarize(reports);
  assert.equal(data.total, 221);
  assert.equal(data.workDays, 22);
  assert.equal(data.average.toFixed(1), '10.0');
  assert.deepEqual(data.weeks.map(week => week.total), [0, 60, 72, 53, 36]);
  assert.equal(data.weeks[0].days[4].num, 1);
  assert.equal(data.weeks[4].days[6].num, 31);
});

test('one row counts once, with job aliases, independent processes and distinct days per pair', () => {
  const worker = { name: '가상', job: ' 먹메김 ', process: ' 직영 ', day: 1, night: 0.5 };
  const data = summarize({
    '26.01.05': { workers: [worker, { ...worker }, { job: '경량', process: '경량석고' }] },
    '26.01.11': { workers: [{ ...worker, job: '먹매김' }, { job: '직영', process: '양중' }] },
    '26.01.12': { workers: [{ job: '관리자' }, { job: '소장', process: '' }, { job: '직영', process: '현장별 공정' }] },
  });
  assert.equal(data.total, 8);
  assert.equal(data.workDays, 3);
  assert.deepEqual(data.crossRows.map(x => x.name), ['소장', '관리자', '직영', '먹매김', '경량벽체']);
  const process = data.processes[0];
  assert.equal(process.name, '직영');
  assert.deepEqual(process.weekly, [0, 2, 1, 0, 0]);
  assert.equal(process.daily[5], 2);
  const pair = process.breakdown.get('먹매김');
  assert.equal(pair, data.jobs[0].breakdown.get('직영'));
  assert.equal(pair.total, 3);
  assert.equal(pair.workDays, 2);
  assert.equal(data.crossRows[4].breakdown.get('경량석고').total, 1);
  assert.equal(data.crossRows[2].breakdown.get('현장별 공정').total, 1);
  assert.equal(data.crossRows[0].breakdown.get('소장').total, 1);
});

test('draft replaces one saved day without mutating the original or losing incomplete rows', () => {
  const saved = { '26.01.02': { workers: [{ job: '단열', process: '단열' }] } };
  const draft = { ...saved, '26.01.02': { workers: [{ job: '', process: '직영' }, {}] } };
  const data = summarize(draft);
  assert.equal(data.jobs[0].name, '미지정');
  assert.equal(data.jobs[0].total, 2);
  assert.equal(data.jobs[0].breakdown.get('미지정').total, 1);
  assert.equal(summarize(saved).processes[0].name, '단열');
  assert.equal(summarize(saved).total, 1);
});

test('empty, no-work, leap and six-week months keep the same slots as the calendar', () => {
  const empty = summarize({ '26.02.01': { todayTask: '작업없음' }, '26.02.02': { workers: null } }, 2026, 1);
  assert.equal(empty.total, 0);
  assert.equal(empty.average, 0);
  assert.equal(empty.workDays, 0);
  assert.equal(empty.weeks.length, 4);
  assert.deepEqual(empty.processes, []);
  const report = { workers: [{ job: '소장' }] };
  const leap = summarize({ '24.02.29': report }, 2024, 1);
  assert.equal(leap.processes[0].daily[29], 1);
  const six = summarize({ '26.05.31': report }, 2026, 4);
  assert.deepEqual(six.weeks.map(week => week.total), [0, 0, 0, 0, 0, 1]);
  assert.equal(six.weeks[5].days[0].num, 31);
});
