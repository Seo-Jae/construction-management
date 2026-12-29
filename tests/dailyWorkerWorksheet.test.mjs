import test from 'node:test';
import assert from 'node:assert/strict';
import { blankWorkerRows, dailyWorkerColumns, patchWorkerSheet, worksheetWorkers } from '../src/utils/dailyWorkerWorksheet.js';
import { workbookLayout } from '../src/utils/laborWorkbookLayout.js';
import { prepareWorkersForSave } from '../src/utils/workerRowEditing.js';
import { reportDay } from '../src/utils/dailyReportCalendar.js';

const cells = (row, values) => Object.entries(values).map(([key, value]) => ({ id: row.id, key, value }));

test('opening the daily sheet adds no workers and sparse rows retain their cell addresses', () => {
  const rows = blankWorkerRows(500);
  assert.equal(workbookLayout('daily', dailyWorkerColumns).firstRow, 4);
  assert.deepEqual(worksheetWorkers(rows), []);
  const next = patchWorkerSheet(rows, [
    ...cells(rows[0], { job: '단열', name: '가상1', process: '합지', night: 0.5 }),
    ...cells(rows[499], { job: '목공', name: '가상2', day: '', night: '' }),
  ]);
  const workers = prepareWorkersForSave(worksheetWorkers(next));
  assert.equal(workers.length, 2);
  assert.equal(workers[0].process, '합지');
  assert.equal(workers[1].process, '목공');
  assert.equal(workers[1].id, rows[499].id);
  const day = reportDay(new Date(2026, 11, 29), { '26.12.29': { workers } });
  assert.equal(day.dayTotal, 2);
  assert.equal(day.nightTotal, 0.5);
  const cleared = patchWorkerSheet(next, dailyWorkerColumns.map(({ key }) => ({ id: rows[0].id, key, value: '' })));
  assert.deepEqual(worksheetWorkers(cleared), [workers[1]]);
});

test('worker links survive ordinary edits and are cleared when the worker changes', () => {
  const row = { id: 42, workbookWorkerId: 'db:1', job: '단열', process: '합지', name: '가상1', work_content: '기존' };
  const [next] = patchWorkerSheet([row], cells(row, { job: '목공', workContent: '변경' }));
  assert.equal(next.workbookWorkerId, 'db:1');
  assert.equal(next.process, '합지');
  assert.equal(next.work_content, '변경');
  assert.equal(patchWorkerSheet([next], cells(next, { name: '가상2' }))[0].workbookWorkerId, undefined);
});

test('shift formulas recalculate and the saved roster contains only values', () => {
  const rows = blankWorkerRows(3);
  const first = patchWorkerSheet(rows, [
    ...cells(rows[0], { day: 1, night: 0.5 }),
    ...cells(rows[2], { day: '=SUM(F4:G4)', night: '=F6/2' }),
  ]);
  const next = patchWorkerSheet(first, cells(rows[0], { day: 0.5 }));
  assert.equal(first[2].day, 1.5);
  assert.equal(next[2].day, 1);
  assert.equal(next[2].night, 0.5);
  assert.equal(worksheetWorkers(next)[1]._formulas, undefined);
  assert.equal(next[2]._formulas.day, '=SUM(F4:G4)');
});

test('invalid shift values and cycles reject an entire paste', () => {
  const rows = blankWorkerRows(2);
  for (const day of ['잘못된 값', -1, '=F4', '=F5', '=1/0', '=F999']) {
    assert.throws(() => patchWorkerSheet(rows, [
      ...cells(rows[0], { day }), ...cells(rows[1], { name: '가상', day: '=F4' }),
    ]));
  }
  assert.deepEqual(worksheetWorkers(rows), []);
});
