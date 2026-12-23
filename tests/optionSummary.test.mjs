import test from 'node:test';
import assert from 'node:assert/strict';
import { visibleBuildings, optionChanges, optionSummary, updateComparisonPresets } from '../src/utils/optionSummary.js';

const entries = Array.from({ length: 31 }, (_, i) => [101 + i + '동', {
  floors: 3, unitsPerFloor: 3, pilotiFloors: [1],
  aliasUnits: { 2: { 3: 2 } }, exceptions: { 3: { units: [1] } },
}]);
const doc = {
  optionNames: ['중문', '붙박이장', '우물천장'],
  units: {
    '101동-201': { selectedOptions: ['중문', '붙박이장'] },
    '101동-202': { selectedOptions: ['중문'] },
    '101동-203': { selectedOptions: ['중문'] }, // merged with 202
    '101동-101': { selectedOptions: ['중문'] }, // piloti
    '102동-201': { selectedOptions: ['중문'] },
    '131동-201': { selectedOptions: ['우물천장'] },
  },
  unitInfo: { '101동-201': { unit: '201' } },
};

test('표시 동은 전체가 기본이며, 동 수나 구간을 제한하지 않고 현장 순서로 표시한다', () => {
  assert.equal(visibleBuildings(entries, null).length, 31);
  assert.equal(visibleBuildings(entries, entries.slice(1).map(([name]) => name)).length, 30);
  const selected = visibleBuildings(entries, ['131동', '101동', '108동', '108동']);
  assert.deepEqual(selected.map(([name]) => name), ['101동', '108동', '131동']);
  assert.equal(visibleBuildings(entries, ['다른 현장']).length, entries.length);
  assert.deepEqual(visibleBuildings([], null), []);
});

test('선택 동의 실제 세대만 집계하며 미등록 세대와 필로티, 병합 칸은 중복되지 않는다', () => {
  const view = visibleBuildings(entries, ['101동', '131동']);
  const before = structuredClone(doc);
  const data = optionSummary(view, doc, [], false, false);
  assert.equal(data.total, 6);
  assert.equal(data.withOptions, 3);
  assert.equal(data.shown, 3);
  assert.deepEqual([...data.counts.values()], [2, 1, 1]);
  const filtered = optionSummary(view, doc, ['중문'], false, false);
  assert.equal(filtered.shown, 2);
  assert.deepEqual(filtered.towers.map(item => item.matches), [2, 0]);
  assert.deepEqual(doc, before);
});

test('비교 기준을 바꿔도 전체 및 개별 집계는 유지하고 선택 순서대로 표시한다', () => {
  const view = visibleBuildings(entries, ['101동', '131동']);
  const options = ['붙박이장', '중문'];
  const either = optionSummary(view, doc, options, true, false);
  const both = optionSummary(view, doc, options, true, true);
  assert.equal(either.shown, 2);
  assert.equal(both.shown, 1);
  for (const data of [either, both]) {
    assert.equal(data.any, 2);
    assert.equal(data.all, 1);
    assert.equal(data.total - data.any, 4);
  }
  assert.deepEqual(either.towers[0].cells['101동-202'].segments.map(x => x.active), [false, true]);
  assert.deepEqual(both.towers[0].cells['101동-202'].segments.map(x => x.active), [false, false]);
  assert.equal(optionSummary(view, doc, [], true, true).shown, 0);
});

test('비교 묶음은 옵션 순서만 저장하고 같은 이름 변경과 삭제 시 나머지 묶음을 보존한다', () => {
  const existing = [{ id: 'a', name: 'A', createdAt: 'before', optionNames: ['중문'] }];
  const next = updateComparisonPresets(existing, { name: ' a ', optionNames: ['붙박이장', '중문'] }, 'tester', 'now');
  assert.equal(next.length, 1);
  assert.equal(next[0].id, 'a');
  assert.equal(next[0].createdAt, 'before');
  assert.deepEqual(next[0].optionNames, ['붙박이장', '중문']);
  const added = updateComparisonPresets(next, { name: 'B', optionNames: ['중문'] }, 'tester', 'now');
  assert.deepEqual(updateComparisonPresets(added, { id: 'a' }), [added[0]]);
  assert.deepEqual(existing[0].optionNames, ['중문']);
});

test('업로드 미리보기는 선택 순서를 무시하고 추가와 해제를 세대별로 한 번씩 표시한다', () => {
  const next = structuredClone(doc);
  next.units['101동-201'].selectedOptions.reverse();
  assert.deepEqual(optionChanges(doc, next), []);
  next.units['101동-201'].selectedOptions = ['중문', '우물천장'];
  assert.deepEqual(optionChanges(doc, next), [{
    key: '101동-201', added: ['우물천장'], removed: ['붙박이장'], renamed: false,
  }]);
});
