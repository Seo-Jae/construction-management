import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyWorkerBulkEdit, changeWorkerField, duplicateWorkerRows, editableWorkers,
  nextWorkerCell, prepareWorkersForSave,
} from '../src/utils/workerRowEditing.js';

const rows = [
  { id: 'a', sequence: 1, name: '김철수', job: '직영', process: '단열', location: '101동', workContent: '시공', day: 1, night: 0 },
  { id: 'b', sequence: 2, name: '이영수', job: '직영', process: '합지', location: '102동', workContent: '보수', day: 0.5, night: 1 },
];

test('row copies get new identities without retaining imported numbering or changing originals', () => {
  let nextId = 0;
  const copies = duplicateWorkerRows(rows, ['b', 'a'], () => `copy-${++nextId}`);
  assert.deepEqual(copies.map(row => row.name), ['김철수', '이영수']);
  assert.deepEqual(copies.map(row => row.id), ['copy-1', 'copy-2']);
  assert.ok(copies.every(row => row.sequence === null));
  assert.equal(copies[1].night, 1);
  copies[0].name = '변경';
  assert.equal(rows[0].name, '김철수');
  assert.deepEqual(duplicateWorkerRows(rows, []), []);
});

test('previous and duplicated rows require a fresh company category only for unknown jobs', () => {
  const old = { id: 'legacy', job: '등록외', name: '가상', process: '현장작업' };
  const [original] = editableWorkers([old]);
  assert.equal(original.job, old.job);
  for (const copy of [editableWorkers([old], true)[0], duplicateWorkerRows([original], ['legacy'])[0]]) {
    assert.equal(copy.job, '');
    assert.equal(changeWorkerField(copy, 'job', '단열').process, '현장작업');
  }
  assert.equal(editableWorkers([{ ...old, job: '경량골조' }], true)[0].job, '경량벽체');
  assert.equal(original.job, '등록외');
});

test('bulk editing changes only checked fields and selected rows, including intentional clearing', () => {
  const result = applyWorkerBulkEdit(rows, ['b'], { process: ' 새 공정 ', location: '', name: '변경 금지', day: 0 });
  assert.equal(result[0], rows[0]);
  assert.deepEqual(result[1], { ...rows[1], process: '새 공정', location: '' });
  assert.equal(rows[1].process, '합지');
  assert.deepEqual(applyWorkerBulkEdit(rows, [], { process: '무시' }), rows);
});

test('Tab and Shift+Tab traverse the seven worker inputs, wrapping across rows', () => {
  for (let i = 0; i < 20; i++) {
    const from = [Math.floor(i / 7), i % 7];
    const to = [Math.floor((i + 1) / 7), (i + 1) % 7];
    assert.deepEqual(nextWorkerCell(...from, 'Tab', false, 3), to);
    assert.deepEqual(nextWorkerCell(...to, 'Tab', true, 3), from);
  }
  assert.equal(nextWorkerCell(0, 0, 'Tab', true, 3), null);
  assert.equal(nextWorkerCell(2, 6, 'Tab', false, 3), null);
});

test('arrows and Enter retain their axis and never cross a grid boundary', () => {
  for (const col of [0, 1, 2, 3, 4, 5, 6]) {
    assert.deepEqual(nextWorkerCell(0, col, 'ArrowDown', false, 2), [1, col]);
    assert.deepEqual(nextWorkerCell(1, col, 'ArrowUp', false, 2), [0, col]);
    assert.deepEqual(nextWorkerCell(0, col, 'Enter', false, 2), [1, col]);
    assert.equal(nextWorkerCell(1, col, 'Enter', false, 2), null);
    assert.equal(nextWorkerCell(0, col, 'ArrowUp', false, 2), null);
  }
  assert.deepEqual(nextWorkerCell(0, 2, 'ArrowLeft', false, 1), [0, 1]);
  assert.deepEqual(nextWorkerCell(0, 2, 'ArrowRight', false, 1), [0, 3]);
  assert.equal(nextWorkerCell(0, 0, 'Escape', false, 1), null);
});

test('job edits follow into a default process and keep a separately typed process', () => {
  const blank = { job: '', process: '' };
  const first = changeWorkerField(blank, 'job', '단');
  assert.deepEqual(changeWorkerField(first, 'job', '단열'), { job: '단열', process: '단열' });
  assert.equal(changeWorkerField(rows[0], 'job', '합지').process, '단열');
  assert.equal(rows[0].job, '직영');
  assert.deepEqual(blank, { job: '', process: '' });
});

test('editing a copy preserves saved history, legacy text clearing, numeric shifts and extra fields', () => {
  const raw = { id: 1, job: '경량골조', work_content: '설치', day: 0, night: 1, extra: '원본' };
  const [row, other] = editableWorkers([raw, raw]);
  assert.notEqual(row.id, other.id);
  assert.equal(row.job, '경량벽체');
  assert.equal(row.process, '경량골조');
  assert.equal(row.day, 0);
  assert.notEqual(editableWorkers([raw], true)[0].id, raw.id);
  const cleared = applyWorkerBulkEdit([row], [1], { workContent: '' });
  const [saved] = prepareWorkersForSave([{ ...cleared[0], day: '0.5', night: '0' }]);
  assert.equal(saved.workContent, '');
  assert.equal(saved.work_content, '');
  assert.equal(saved.day, 0.5);
  assert.equal(saved.night, 0);
  assert.equal(saved.extra, raw.extra);
  assert.equal(raw.work_content, '설치');
});
