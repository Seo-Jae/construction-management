import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDragSelection, cellsInDragRange } from '../src/utils/progressDragSelection.js';

const unit = (key, left, top, width = 40) => ({
  key, rect: { left, top, right: left + width, bottom: top + 18 },
});

// Only editable cells are measured. 302 is protected, 202 and 203 are merged.
const cells = [
  unit('101동-301', 0, 0), unit('101동-303', 80, 0),
  unit('101동-201', 0, 18), unit('101동-202', 40, 18, 80),
  unit('102동-301', 150, 0), unit('102동-201', 150, 18),
];
const range = (a, b) => cellsInDragRange(cells, a, b).map(cell => cell.key);

test('diagonal drags in either direction include interior units, skipping gaps', () => {
  const a = { x: 5, y: 4 };
  const b = { x: 81.5, y: 25 };
  const expected = ['101동-301', '101동-303', '101동-201', '101동-202'];
  assert.deepEqual(range(a, b), expected);
  assert.deepEqual(range(b, a), expected);
});

test('straight drags include a partially covered merged unit once and cross building gaps', () => {
  assert.deepEqual(range({ x: 100, y: 23 }, { x: 162, y: 23 }), ['101동-202', '102동-201']);
  assert.deepEqual(range({ x: 100, y: 18 }, { x: 100, y: 6 }), ['101동-303', '101동-202']);
});

test('drag add/remove preserves unrelated selections and never toggles a unit twice', () => {
  const before = new Set(['101동-301', '102동-201']);
  const keys = ['101동-301', '101동-202', '101동-202'];
  const added = applyDragSelection(before, keys, false);
  assert.deepEqual([...added], ['101동-301', '102동-201', '101동-202']);
  assert.deepEqual([...applyDragSelection(added, keys, true)], ['102동-201']);
  assert.deepEqual([...before], ['101동-301', '102동-201']);
});
