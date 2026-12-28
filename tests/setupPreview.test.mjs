import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSetupConfig, newSetupLine } from '../src/utils/buildingSetupDraft.js';
import { countUniqueUnits } from '../src/utils/buildingUnits.js';
import { setupPreview } from '../src/utils/setupPreview.js';

const sample = () => [12, 12, 10, 10].map((floors, i) =>
  ({ ...newSetupLine(), floors, piloti: i < 2 ? '1' : '' }));

test('라인별 최고층 및 필로티를 미리보기와 동일하게 집계', () => {
  const config = buildSetupConfig({ lines: sample() });
  const { counts, cells } = setupPreview('101동', config, 1);
  assert.deepEqual(counts, [11, 11, 10, 10]);
  assert.equal(Object.keys(cells).length, 42);
  assert.equal(cells['101동-101'], undefined);
  assert.equal(cells['101동-1103'], undefined);
});
test('특수층 제외와 병합 시 기준 라인에서 한 번만 집계', () => {
  const lines = sample();
  lines[1].specialFloors = [{floor: '12', type: '99A', mergeLines: '1'}];
  lines[3].specialFloors = [{floor: '8', excluded: true, type: ''}];
  const config = buildSetupConfig({lines});
  const { counts, cells } = setupPreview('101동', config, 2);
  assert.deepEqual(counts, [11, 10, 10, 9]);
  assert.equal(counts.reduce((a, b) => a + b, 0), countUniqueUnits(config));
  assert.equal(cells['101동-1202'], undefined);
  assert.equal(cells['101동-1201'].backgroundColor, cells['101동-1102'].backgroundColor);
});
