import assert from 'node:assert/strict';
import test from 'node:test';
import { reportingProcesses } from '../src/utils/projectProcesses.js';

test('reporting includes disabled trades with completions without changing active or archived trades', () => {
  const active = Object.freeze(['단열', '합지']);
  const visible = Object.freeze(['바닥먹','허리먹',...active,'미착수']);
  const data = ['바닥먹','허리먹','단열','보관'].map(process_type =>
    ({ building:'A', unit:201, process_type, completion_date:'2026-12-01', status:'작업완료' }));
  data.push({ ...data[0], process_type:'미착수', status:'작업중' });
  const options = reportingProcesses(active, visible, data);
  assert.deepEqual(options, ['단열','합지','바닥먹','허리먹']);
  assert.deepEqual(reportingProcesses([], visible, data), ['바닥먹','허리먹','단열']);
  for (const mode of ['daily','weekly','monthly']) {
    const periods = makePeriods(mode, 1, '2026-12-01');
    const rows = collectCompletions(configs, options, data, mode);
    assert.equal(completionTotals(rows, periods).total.inRange, 3);
    assert.equal(completionTotals(rows.filter(r => r.name === '바닥먹'), periods).total.inRange, 1);
  }
});
import { collectCompletions, dailyTargets, completionTotals, koreaDateKey, makePeriods, periodKey } from '../src/utils/completionSummary.js';

test('Korean midnight and Saturday-ending weeks cross month and year boundaries', () => {
  assert.equal(koreaDateKey(Date.parse('2025-12-31T15:00:00Z')), '2026-01-01');
  assert.equal(periodKey('weekly', '2025-12-28'), '2026-01-03');
  assert.equal(periodKey('weekly', '2026-01-03'), '2026-01-03');
  assert.equal(periodKey('weekly', '2026-01-04'), '2026-01-10');
  assert.equal(periodKey('monthly', '2025-02-30'), '');
  assert.deepEqual(makePeriods('daily', 2, '2024-03-01', 1).map(p => p.key), ['2024-02-29', '2024-02-28']);
  assert.deepEqual(makePeriods('weekly', 2, '2026-01-01', 1).map(p => p.key), ['2025-12-27', '2025-12-20']);
  assert.deepEqual(makePeriods('monthly', 2, '2026-01-31').map(p => p.key), ['2026-01', '2025-12']);
});

const configs = { A: { floors: 3, unitsPerFloor: 2, pilotiFloors: [1], aliasUnits: {3:{2:1}} },
  B: { floors: 2, unitsPerFloor: 2 } };
const row = (building, unit, completion_date, process_type = '합지', status = '작업완료') =>
  ({ building, unit, process_type, status, completion_date });
const records = [row('A', 301, '2026-01-03'), row('A', 301, '2026-01-03'), row('A', 302, '2026-01-03'),
  row('A', 101, '2026-01-03'), row('B', 101, '2026-01-03'), row('A', 202, '2025-12-31'),
  row('B', 201, null), row('B', 202, '2026-01-03', '단열'), row('A', 201, '2026-01-03', '단열', '작업중')];

for (const [mode, expected] of [['daily', 3], ['weekly', 4], ['monthly', 3]]) {
  test(mode + ' counts real households once per trade and reconciles building detail, filters and missing dates', () => {
    const periods = makePeriods(mode, 1, '2026-01-03');
    const rows = collectCompletions(configs, ['합지','단열'], records, mode);
    const { total, items } = completionTotals(rows, periods);
    assert.equal(total.total, 14);
    assert.equal(total.completed, 5);
    assert.equal(total.inRange, expected);
    assert.equal(total.inRange + total.outside, total.completed);
    assert.equal(items[0].remaining, 3);
    for (const item of items) {
      const bucket = item.buckets.get(periods[0].key);
      assert.equal([...bucket.buildings.values()].reduce((a,b) => a+b, 0), item.counts[0]);
    }
    assert.equal(completionTotals(rows.slice(1), periods).total.inRange, 1);
  });
}

test('latest target definition wins, earlier floors excluded and unrelated trades remain empty', () => {
  const goals = dailyTargets([1,2,2].map((sequence, i) => ({
    sequence, process_type: '합지', target_date: '2026-01-05',
    updated_at: '2026-01-0' + (i+1), building_floor_targets: { A: i === 2 ? 3 : 2 },
  })), configs, '2026-01-03');
  const [trade, other] = collectCompletions(configs, ['합지','단열'], records, 'daily', goals[1]);
  assert.deepEqual(trade.target, [1,1,0,'D-2']);
  assert.equal(other.target, null);
});

test('1,275 households across more than one page are included in both grid totals and building detail', () => {
  const buildings = Object.fromEntries(Array.from({length:15},(_,i) => [i+'동', { floors:17, unitsPerFloor:5 }]));
  const data = Array.from({length:1275}, (_,i) =>
    row(Math.floor(i/85)+'동', (Math.floor(i%85 / 5)+1)*100 + i%5+1, '2026-12-23'));
  const rows = collectCompletions(buildings, ['합지'], data, 'daily');
  const { total } = completionTotals(rows, makePeriods('daily', 7, '2026-12-23'));
  assert.equal(total.completed, 1275);
  assert.equal(total.remaining, 0);
  assert.equal(rows[0].buckets.get('2026-12-23').buildings.size, 15);
});
