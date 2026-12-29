import test from 'node:test';
import assert from 'node:assert/strict';
import { blankWorkerRows, dailyWorkerColumns, patchWorkerSheet, worksheetWorkers } from '../src/utils/dailyWorkerWorksheet.js';
import { workbookLayout } from '../src/utils/laborWorkbookLayout.js';
import { editableWorkers, prepareWorkersForSave } from '../src/utils/workerRowEditing.js';
import { reportDay } from '../src/utils/dailyReportCalendar.js';

const cells = (row, values) => Object.entries(values).map(([key, value]) => ({ id: row.id, key, value }));

test('A accepts only company categories across direct input, fill and atomic pastes, while C stays free', () => {
  const rows = blankWorkerRows(3);
  const before = patchWorkerSheet(rows, cells(rows[0], { job: ' 경량벽체 ', name: '가상', process: '직영' }));
  assert.equal(before[0].job, '경량벽체');
  for (const source of [undefined, 'fill', 'paste']) {
    for (const value of ['경량', '경량골조', '목공', '=A14', '미등록', '경량 벽체']) {
      assert.throws(() => patchWorkerSheet(before, [
        ...cells(before[0], { job: '단열', name: '덮어쓰기' }),
        ...cells(before[2], { job: value, process: '수동 공정' }),
      ], source), /A16의 구분/);
    }
  }
  assert.equal(before[0].name, '가상');
  assert.equal(before[0].process, '직영');
  assert.deepEqual(before.slice(1), rows.slice(1));
  const manual = patchWorkerSheet(before, cells(before[0], { process: '경량골조' }), 'paste');
  const changed = patchWorkerSheet(manual, cells(manual[0], { job: '몰딩' }));
  assert.equal(changed[0].process, '경량골조');
  assert.equal(patchWorkerSheet(changed, cells(changed[0], { job: ' ' }))[0].job, '');
});

test('D and E hints exist only on column definitions and never create attendance or saved text', () => {
  assert.deepEqual(dailyWorkerColumns.filter(c => c.placeholder).map(c => [c.key, c.placeholder]),
    [['location', '00동 00호'], ['workContent', '경량골조 작업, 경량천정틀 설치, 1차 몰딩 등']]);
  const rows = blankWorkerRows(100);
  assert.equal(worksheetWorkers(rows).length, 0);
  const typed = patchWorkerSheet(rows, cells(rows[0], { job: '소장', name: '가상', location: '100동', workContent: '관리' }));
  const cleared = patchWorkerSheet(typed, cells(rows[0], { location: '', workContent: '' }));
  const [saved] = prepareWorkersForSave(worksheetWorkers(cleared));
  assert.deepEqual([saved.location, saved.workContent, saved.job, saved.process, saved.day], ['', '', '소장', '소장', 1]);
  assert.equal(worksheetWorkers(cleared).length, 1);
});

test('roster paste retains existing assignments and fills only missing processes from job', () => {
  const rows = blankWorkerRows(4);
  const source = patchWorkerSheet(rows, [
    ...cells(rows[0], { job: '경량벽체', name: '가상1', process: '직영' }),
    ...cells(rows[1], { job: '단열', name: '가상2' }),
  ]);
  const result = patchWorkerSheet(source, [
    ...cells(rows[0], { job: '경량벽체', name: '가상1', process: '경량골조' }),
    ...cells(rows[1], { job: '합지', name: '가상2', process: '' }),
    ...cells(rows[2], { process: '직영', name: '가상3', job: '경량벽체' }),
    ...cells(rows[3], { job: '먹매김', name: '가상4', process: '  ' }),
  ], 'paste');
  assert.deepEqual(result.map(r => r.process), ['직영', '단열', '직영', '먹매김']);
  assert.equal(reportDay(new Date(2026,11,29), { '26.12.29': {workers:result} }).dayTotal, 4);
  const edited = patchWorkerSheet(result, cells(rows[0], { process: '세대천정' }), 'paste');
  assert.equal(edited[0].process, '세대천정');
  const cleared = patchWorkerSheet(edited, cells(rows[0], { job: '', name: '', process: '' }));
  assert.deepEqual(cleared[0], rows[0]);
});

test('explicit C survives a matching job change, saving, reopening and a later job change', () => {
  const [row] = blankWorkerRows(1);
  const edit = (source, data) => patchWorkerSheet([source], cells(row, data))[0];
  const auto = edit(row, { job: '직영', name: '가상' });
  assert.equal(edit(auto, { job: '경량벽체' }).process, '경량벽체');
  for (const manual of [edit(auto, { process: '직영' }),
    edit(edit(auto, { process: '단열' }), { job: '단열' })]) {
    const saved = prepareWorkersForSave(worksheetWorkers([manual]));
    const [reopened] = editableWorkers(JSON.parse(JSON.stringify(saved)));
    assert.equal(edit(reopened, { job: '경량벽체' }).process, manual.process);
  }
});

test('opening the daily sheet adds no workers and sparse rows retain their cell addresses', () => {
  const rows = blankWorkerRows(500);
  const layout = workbookLayout('daily', dailyWorkerColumns);
  assert.equal(layout.firstRow, 14);
  assert.equal(layout.headers.length, 11);
  assert.equal(layout.headers.at(-1)[5].label, '주간');
  assert.deepEqual(worksheetWorkers(rows), []);
  const next = patchWorkerSheet(rows, [
    ...cells(rows[0], { job: '단열', name: '가상1', process: '합지', night: 0.5 }),
    ...cells(rows[499], { job: '몰딩', name: '가상2', day: '', night: '' }),
  ]);
  const workers = prepareWorkersForSave(worksheetWorkers(next));
  assert.equal(workers.length, 2);
  assert.equal(workers[0].process, '합지');
  assert.equal(workers[1].process, '몰딩');
  assert.equal(workers[1].id, rows[499].id);
  const day = reportDay(new Date(2026, 11, 29), { '26.12.29': { workers } });
  assert.equal(day.dayTotal, 2);
  assert.equal(day.nightTotal, 0.5);
  const cleared = patchWorkerSheet(next, dailyWorkerColumns.map(({ key }) => ({ id: rows[0].id, key, value: '' })));
  assert.deepEqual(worksheetWorkers(cleared), [workers[1]]);
});

test('clearing A:E removes both shifts, formulas and the worker without moving adjacent records', () => {
  const rows = blankWorkerRows(3);
  const details = { job: '직영', name: '가상', process: '보수', location: '101동', workContent: '점검' };
  const added = patchWorkerSheet(rows, [...cells(rows[0], details), ...cells(rows[1], { ...details, night: '=F15/2' }),
    ...cells(rows[2], { ...details, name: '유지' })]);
  assert.equal(added[0].day, 1);
  assert.equal(added[1].night, 0.5);
  const clear = row => dailyWorkerColumns.slice(0, 5).map(({ key }) => ({ id: row.id, key, value: '' }));
  const removed = patchWorkerSheet(added, [...clear(rows[0]), ...clear(rows[1])]);
  assert.deepEqual(removed.slice(0, 2), rows.slice(0, 2));
  assert.deepEqual(worksheetWorkers(removed), [added[2]]);
  const partial = patchWorkerSheet(added, clear(rows[0]).slice(0, 4));
  assert.equal(partial[0].day, 1);
  assert.deepEqual(patchWorkerSheet(partial, cells(rows[0], { workContent: '' }))[0], rows[0]);
});

test('worker links survive ordinary edits and are cleared when the worker changes', () => {
  const row = { id: 42, workbookWorkerId: 'db:1', job: '단열', process: '합지', name: '가상1', work_content: '기존' };
  const [next] = patchWorkerSheet([row], cells(row, { job: '몰딩', workContent: '변경' }));
  assert.equal(next.workbookWorkerId, 'db:1');
  assert.equal(next.process, '합지');
  assert.equal(next.work_content, '변경');
  assert.equal(patchWorkerSheet([next], cells(next, { name: '가상2' }))[0].workbookWorkerId, undefined);
});

test('shift formulas recalculate and the saved roster contains only values', () => {
  const rows = blankWorkerRows(3);
  const first = patchWorkerSheet(rows, [
    ...cells(rows[0], { day: 1, night: 0.5 }),
    ...cells(rows[2], { day: '=SUM(F14:G14)', night: '=F16/2' }),
  ]);
  const next = patchWorkerSheet(first, cells(rows[0], { day: 0.5 }));
  assert.equal(first[2].day, 1.5);
  assert.equal(next[2].day, 1);
  assert.equal(next[2].night, 0.5);
  assert.equal(worksheetWorkers(next)[1]._formulas, undefined);
  assert.equal(next[2]._formulas.day, '=SUM(F14:G14)');
});

test('invalid shift values and cycles reject an entire paste', () => {
  const rows = blankWorkerRows(2);
  for (const day of ['잘못된 값', -1, '=F14', '=F15', '=F4', '=1/0', '=F999']) {
    assert.throws(() => patchWorkerSheet(rows, [
      ...cells(rows[0], { day }), ...cells(rows[1], { name: '가상', day: '=F14' }),
    ]));
  }
  assert.deepEqual(worksheetWorkers(rows), []);
});
