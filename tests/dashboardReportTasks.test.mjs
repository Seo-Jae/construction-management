import test from 'node:test';
import assert from 'node:assert/strict';
import { readTask } from '../src/utils/dashboardReads.js';
import { summarizeReportReads, buildDashboardReportTasks, getDashboardReportPeriod, hasMeaningfulDailyReport } from '../src/utils/dashboardReportTasks.js';

const period = getDashboardReportPeriod(new Date('2026-09-17T00:00:00Z'));
const base = { projectName: 'A', period, canDaily: true, canWeekly: true, canContract: true };

test('Korea midnight and Sunday week boundary determine Thursday through Saturday reminders', () => {
  assert.equal(getDashboardReportPeriod(new Date('2026-09-16T14:59:59Z')).weeklyDue, false);
  assert.equal(getDashboardReportPeriod(new Date('2026-09-16T15:00:00Z')).weeklyDue, true);
  assert.equal(period.weekStart, '2026-09-13');
  assert.equal(getDashboardReportPeriod(new Date('2026-09-19T14:59:59Z')).weeklyDue, true);
  const sunday = getDashboardReportPeriod(new Date('2026-09-19T15:00:00Z'));
  assert.equal(sunday.weeklyDue, false);
  assert.equal(sunday.weekStart, '2026-09-20');
  assert.equal(getDashboardReportPeriod(new Date('2026-09-30T15:00:00Z')).month, '2026-10');
});

test('empty deadline rows are missing; actual daily content, including no-work notes, counts', () => {
  assert.equal(hasMeaningfulDailyReport({ workers: [{}], tasks: [{}], status: 'closed' }), false);
  assert.equal(hasMeaningfulDailyReport({ today_task: '작업없음' }), true);
  assert.equal(hasMeaningfulDailyReport({ workers: [{ day: 1 }] }), true);
  const tasks = buildDashboardReportTasks({ ...base, dailyReports: [
    { project_name: 'B', date: period.today, today_task: 'done' },
    { project_name: 'A', date: '2026-09-16', today_task: 'done' },
    { project_name: 'A', date: period.today, status: 'closed' },
  ] });
  assert.equal(tasks[0].view, 'daily');
});

test('only completed reports in the current project/week satisfy the weekly task', () => {
  const weeklyReports = [
    { project_name: 'A', week_start: period.weekStart, status: 'draft' },
    { project_name: 'B', week_start: period.weekStart, status: 'completed' },
    { project_name: 'A', week_start: '2026-09-06', status: 'completed' },
  ];
  assert.ok(buildDashboardReportTasks({ ...base, weeklyReports }).some((row) => row.view === 'report-weekly'));
  weeklyReports.push({ project_name: 'A', week_start: period.weekStart, status: 'completed' });
  assert.equal(buildDashboardReportTasks({ ...base, weeklyReports }).some((row) => row.view === 'report-weekly'), false);
});

test('unfinished contracts count as one task and respect contract access even when daily is enabled', () => {
  const tasks = buildDashboardReportTasks({ ...base, missingContracts: 7 });
  assert.equal(tasks.length, 3);
  assert.equal(tasks[2].detail, '9월 미작성 대상 7명');
  assert.equal(buildDashboardReportTasks({ ...base, canContract: false, missingContracts: 7 }).length, 2);
  assert.equal(buildDashboardReportTasks({ ...base, canDaily: false, canWeekly: false, missingContracts: 7 }).length, 1);
});

test('completed work and inaccessible menus do not contribute to the count', () => {
  assert.equal(buildDashboardReportTasks({ ...base, canDaily: false, canWeekly: false, canContract: false,
    missingContracts: 1 }).length, 0);
  assert.equal(buildDashboardReportTasks({ ...base,
    dailyReports: [{ project_name: 'A', date: period.today, today_task: 'done' }],
    weeklyReports: [{ project_name: 'A', week_start: period.weekStart, status: 'completed' }],
    missingContracts: 0,
  }).length, 0);
});

test('disabled reads are skipped and permission denials are omitted, but expired sessions are not', async () => {
  let calls = 0;
  assert.equal(await readTask(false, () => calls++), null);
  assert.equal(calls, 0);
  assert.equal(await readTask(true, () => ({ error: { code: '42501' } })), null);
  assert.equal(await readTask(true, () => { throw { status: 403 }; }), null);
  assert.ok((await readTask(true, () => ({ error: { status: 401 } }))).error);
});

test('failures identify only failed reports and leave independent counts intact', async () => {
  const failed = await readTask(true, async () => { throw Error('offline'); });
  const empty = { data: [] };
  const partial = summarizeReportReads({ ...base, reports: empty, weekly: empty, contracts: failed });
  assert.deepEqual(partial.tasks.map(t => t.view), ['daily', 'report-weekly']);
  assert.match(partial.error, /^근로계약서 조회 실패/);
  const missing = summarizeReportReads({ ...base, reports: failed, weekly: failed, contracts: { data: 3 } });
  assert.deepEqual(missing.tasks.map(t => t.view), ['labor-contract']);
  assert.match(missing.error, /^출력 일보 · 주간업무보고 조회 실패/);
  assert.equal(summarizeReportReads({ ...base, reports: failed, contracts: { data: null } }).tasks, null);
  assert.deepEqual(summarizeReportReads({ ...base, reports: empty, contracts: null }).tasks.map(t => t.view), ['daily']);
});
