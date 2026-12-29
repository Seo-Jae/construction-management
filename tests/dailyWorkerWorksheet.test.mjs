import test from 'node:test';
import assert from 'node:assert/strict';
import { blankWorkerRows, dailyWorkerColumns, numberedWorkerRows, patchWorkerSheet, worksheetWorkers } from '../src/utils/dailyWorkerWorksheet.js';
import { workbookLayout } from '../src/utils/laborWorkbookLayout.js';
import { editableWorkers, prepareWorkersForSave } from '../src/utils/workerRowEditing.js';
import { reportDay } from '../src/utils/dailyReportCalendar.js';
import { reportAttendance } from '../src/utils/dailyReportAttendance.js';
import { dailyWorkerOptions } from '../src/utils/dailyReportSuggestions.js';

const cells = (row, values) => Object.entries(values).map(([key, value]) => ({ id: row.id, key, value }));

for (const job of ['CRC', '아트월']) {
  test(`${job} survives entry, paste, save, and next-day roster import as its own category`, () => {
    const rows = blankWorkerRows(3);
    const entered = patchWorkerSheet(rows, cells(rows[0], { job, name: '가상1' }));
    const pasted = patchWorkerSheet(entered, [
      ...cells(rows[1], { job: ` ${job} `, name: '가상2', process: '별도 공정' }),
      ...cells(rows[2], { job: '합지', name: '가상3' }),
    ], 'paste');
    const saved = prepareWorkersForSave(worksheetWorkers(pasted));
    for (const copying of [false, true]) {
      const reopened = editableWorkers(saved, copying);
      assert.deepEqual(reopened.map(row => [row.job, row.process]), [
        [job, job], [job, '별도 공정'], ['합지', '합지'],
      ]);
    }
    const summary = reportAttendance('26.12.29', { '26.12.29': { workers: saved } });
    assert.equal(summary.find(item => item.job === job).today, 2);
    assert.equal(summary.find(item => item.job === '합지').today, 1);
  });
}

test('B accepts only company categories across direct input, fill and atomic pastes, while D stays free', () => {
  const rows = blankWorkerRows(3);
  const before = patchWorkerSheet(rows, cells(rows[0], { job: ' 경량벽체 ', name: '가상', process: '직영' }));
  assert.equal(before[0].job, '경량벽체');
  for (const source of [undefined, 'fill', 'paste']) {
    for (const value of ['경량', '경량골조', '목공', '=A14', '미등록', '경량 벽체']) {
      assert.throws(() => patchWorkerSheet(before, [
        ...cells(before[0], { job: '단열', name: '덮어쓰기' }),
        ...cells(before[2], { job: value, process: '수동 공정' }),
      ], source), /B16의 구분/);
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

test('E and F hints exist only on column definitions and never create attendance or saved text', () => {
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
  assert.deepEqual(result.map(r => r.process), ['직영', '단열', '직영', '']);
  assert.equal(reportDay(new Date(2026,11,29), { '26.12.29': {workers:result} }).dayTotal, 4);
  const edited = patchWorkerSheet(result, cells(rows[0], { process: '세대천정' }), 'paste');
  assert.equal(edited[0].process, '세대천정');
  const cleared = patchWorkerSheet(edited, cells(rows[0], { job: '', name: '', process: '' }));
  assert.deepEqual(cleared[0], rows[0]);
});

test('explicit D survives a matching job change, saving, reopening and a later job change', () => {
  const [row] = blankWorkerRows(1);
  const edit = (source, data) => patchWorkerSheet([source], cells(row, data))[0];
  const auto = edit(row, { job: '직영', name: '가상' });
  assert.equal(edit(auto, { job: '단열' }).process, '단열');
  assert.equal(edit(auto, { job: '경량벽체' }).process, '');
  for (const manual of [edit(auto, { process: '직영' }),
    edit(edit(auto, { process: '단열' }), { job: '단열' })]) {
    const saved = prepareWorkersForSave(worksheetWorkers([manual]));
    const [reopened] = editableWorkers(JSON.parse(JSON.stringify(saved)));
    assert.equal(edit(reopened, { job: '경량벽체' }).process, manual.process);
  }
});

test('new broad jobs await a choice, free text survives save and reopening, attendance counts B only', () => {
  const jobs = ['먹매김', '경량벽체', '몰딩', '걸레받이'];
  const rows = blankWorkerRows(jobs.length);
  const roster = rows.flatMap((row, i) => cells(row, { job: jobs[i], name: '가상' + i }));
  const entered = patchWorkerSheet(rows, roster, 'paste');
  assert.deepEqual(entered.map(row => row.process), ['', '', '', '']);
  const assignments = ['현장 특수 작업', '직영', '몰딩', '1차 걸레받이'];
  const edited = patchWorkerSheet(entered, rows.flatMap((row, i) => cells(row, { process: assignments[i] })), 'paste');
  const saved = prepareWorkersForSave(worksheetWorkers(edited));
  const reopened = editableWorkers(structuredClone(saved));
  assert.deepEqual(reopened.map(r => r.process), assignments);
  const reports = { '26.12.28': { workers: saved }, '26.12.29': { workers: reopened } };
  assert.deepEqual(reportAttendance('26.12.29', reports).filter(r => r.today)
    .map(r => [r.job, r.today, r.previous, r.total]), jobs.map(job => [job, 1, 1, 2]));
  assert.deepEqual(dailyWorkerOptions(reports).process, dailyWorkerOptions({}).process);
});

test('legacy D assignments matching broad labels survive copies, roster pastes and job edits', () => {
  for (const job of ['먹매김', '경량벽체', '몰딩', '걸레받이']) {
    const original = { id: job, job, name: '가상', process: job, day: 1, night: 0 };
    for (const copy of [false, true]) {
      const [row] = editableWorkers([original], copy);
      const [pasted] = patchWorkerSheet([row], cells(row, { job, name: '가상', process: '직영' }), 'paste');
      assert.equal(pasted.process, job);
      assert.equal(patchWorkerSheet([row], cells(row, { job: '단열' }))[0].process, job);
      assert.equal(prepareWorkersForSave([row])[0].process, job);
      assert.equal(original.process, job);
    }
  }
});

test('No. is read-only, formula-addressable and never counts or saves blank lines', () => {
  const rows = numberedWorkerRows(blankWorkerRows(500));
  assert.equal(dailyWorkerColumns[0].readonly, true);
  assert.deepEqual([rows[0]._number, rows.at(-1)._number], [1, 500]);
  assert.deepEqual(worksheetWorkers(rows), []);
  const pasted = patchWorkerSheet(rows, cells(rows[0], {
    _number: '22', job: '직영', name: '검증', day: '=A14', night: '=G14/2', remark: '확인',
  }), 'paste');
  const roster = worksheetWorkers(pasted);
  assert.equal(roster.length, 1);
  assert.equal(numberedWorkerRows(pasted)[0]._number, 1);
  assert.equal('_number' in roster[0], false);
  assert.deepEqual([roster[0].day, roster[0].night, roster[0].remark], [1, 0.5, '확인']);
});

test('opening the daily sheet adds no workers and sparse rows retain their cell addresses', () => {
  const rows = blankWorkerRows(500);
  const layout = workbookLayout('daily', dailyWorkerColumns);
  assert.equal(layout.firstRow, 14);
  assert.equal(layout.headers.length, 11);
  assert.equal(layout.headers.at(-1)[6].label, '주간');
  assert.deepEqual(worksheetWorkers(rows), []);
  const next = patchWorkerSheet(rows, [
    ...cells(rows[0], { job: '단열', name: '가상1', process: '합지', night: 0.5 }),
    ...cells(rows[499], { job: '몰딩', name: '가상2', process: '1차몰딩', day: '', night: '' }),
  ]);
  const workers = prepareWorkersForSave(worksheetWorkers(next));
  assert.equal(workers.length, 2);
  assert.equal(workers[0].process, '합지');
  assert.equal(workers[1].process, '1차몰딩');
  assert.equal(workers[1].id, rows[499].id);
  const day = reportDay(new Date(2026, 11, 29), { '26.12.29': { workers } });
  assert.equal(day.dayTotal, 2);
  assert.equal(day.nightTotal, 0.5);
  const cleared = patchWorkerSheet(next, dailyWorkerColumns.map(({ key }) => ({ id: rows[0].id, key, value: '' })));
  assert.deepEqual(worksheetWorkers(cleared), [workers[1]]);
});

test('clearing B:F removes both shifts, formulas and the worker without moving adjacent records', () => {
  const rows = blankWorkerRows(3);
  const details = { job: '직영', name: '가상', process: '보수', location: '101동', workContent: '점검' };
  const added = patchWorkerSheet(rows, [...cells(rows[0], details), ...cells(rows[1], { ...details, night: '=G15/2' }),
    ...cells(rows[2], { ...details, name: '유지' })]);
  assert.equal(added[0].day, 1);
  assert.equal(added[1].night, 0.5);
  const clear = row => dailyWorkerColumns.slice(1, 6).map(({ key }) => ({ id: row.id, key, value: '' }));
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
    ...cells(rows[2], { day: '=SUM(G14:H14)', night: '=G16/2' }),
  ]);
  const next = patchWorkerSheet(first, cells(rows[0], { day: 0.5 }));
  assert.equal(first[2].day, 1.5);
  assert.equal(next[2].day, 1);
  assert.equal(next[2].night, 0.5);
  assert.equal(worksheetWorkers(next)[1]._formulas, undefined);
  assert.equal(next[2]._formulas.day, '=SUM(G14:H14)');
});

test('invalid shift values and cycles reject an entire paste', () => {
  const rows = blankWorkerRows(2);
  for (const day of ['잘못된 값', -1, '=G14', '=G15', '=G4', '=1/0', '=G999']) {
    assert.throws(() => patchWorkerSheet(rows, [
      ...cells(rows[0], { day }), ...cells(rows[1], { name: '가상', day: '=G14' }),
    ]));
  }
  assert.deepEqual(worksheetWorkers(rows), []);
});
