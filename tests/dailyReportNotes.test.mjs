import test from 'node:test';
import assert from 'node:assert/strict';
import { blankWorkerRows, dailyWorkerColumns, patchWorkerSheet, worksheetWorkers } from '../src/utils/dailyWorkerWorksheet.js';
import { collectSheetNotes, restoreSheetRows, splitReportNotes, withReportNotes } from '../src/utils/dailyReportNotes.js';
import { positionWorksheetHeaders, workbookLayout, worksheetExtraGeometry } from '../src/utils/laborWorkbookLayout.js';
import { extraKey } from '../src/utils/workbookExtras.js';
import { nextWorkerCell } from '../src/utils/workerRowEditing.js';

const layout = workbookLayout('daily', dailyWorkerColumns);
test('I12:I13 are a single heading and B:H still correspond to the roster fields', () => {
  const headers = positionWorksheetHeaders(layout.headers, 3, layout.physicalColumns.map(c => c.index));
  const remark = headers.at(-2)[1];
  assert.deepEqual([remark.label, remark.row, remark.lastRow, remark.column, remark.lastColumn], ['비고', 12, 13, 8, 8]);
  assert.deepEqual(headers.at(-1).map(c => c.label), ['No.','구분','성명','공정','위치','작업내용','주간','야간']);
  assert.deepEqual(nextWorkerCell(0, 6, 'Tab', false, 2, 8), [0, 7]);
  assert.deepEqual(nextWorkerCell(0, 7, 'Tab', false, 2, 8), [1, 0]);
});

test('notes alone never add shifts or workers and both sparse notes and mixed pastes survive a reload', () => {
  const initial = blankWorkerRows(500);
  const changes = (i, obj) => Object.entries(obj).map(([key, value]) => ({ id: initial[i].id, key, value }));
  const rows = patchWorkerSheet(initial, [
    ...changes(0, { remark: '메모' }),
    ...changes(3, { job: '직영', name: '가상', remark: '현장' }),
  ]);
  assert.equal(rows[0].day, undefined);
  const workers = worksheetWorkers(rows);
  assert.equal(workers.length, 1);
  assert.equal(workers[0].day, 1);
  const geometry = worksheetExtraGeometry(layout, rows);
  const extras = { [extraKey(1, 9, geometry)]: { value: '제목 옆' }, [extraKey(17, 9, geometry)]: { value: '=G17' } };
  assert.equal(extraKey(13, 8, geometry), null);
  const { roster, payload } = splitReportNotes(workers, collectSheetNotes(rows, extras, workers));
  assert.equal(roster[0].remark, undefined);
  const restored = restoreSheetRows(withReportNotes(roster, payload), payload, blankWorkerRows);
  assert.equal(restored[0].remark, '메모');
  assert.equal(restored[3].remark, '현장');
  assert.equal(payload.extras[extraKey(17, 9, worksheetExtraGeometry(layout, restored))].value, '=G17');
  const cleared = patchWorkerSheet(restored, changes(3, { job: '', name: '' }));
  assert.equal(cleared[3].remark, '현장');
  assert.deepEqual(worksheetWorkers(cleared), []);
});
