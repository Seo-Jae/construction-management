import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_PROJECT_PROCESSES } from '../src/utils/projectProcesses.js';
import { resolveProcessColors } from '../src/utils/multiProcessColors.js';

test('바닥먹과 허리먹의 기본색은 표시 순서와 무관하며 표준 11개 공종 모두 다르다', () => {
  const colors = resolveProcessColors(DEFAULT_PROJECT_PROCESSES);
  const reordered = resolveProcessColors(['허리먹', '바닥먹']);
  assert.equal(new Set(Object.values(colors)).size, 11);
  assert.equal(reordered.바닥먹, colors.바닥먹);
  assert.equal(reordered.허리먹, colors.허리먹);
  assert.notEqual(colors.바닥먹, colors.허리먹);
});

test('저장한 색상을 우선하고 중복색과 잘못된 색은 저장 원본을 바꾸지 않고 보정한다', () => {
  const saved = Object.freeze({ 바닥먹: '#ABCD00', 허리먹: '#abcd00', 단열: 'bad', 합지: '#e37c19' });
  const colors = resolveProcessColors(DEFAULT_PROJECT_PROCESSES, saved);
  assert.equal(colors.바닥먹, '#abcd00');
  assert.equal(colors.합지, '#e37c19');
  assert.equal(new Set(Object.values(colors)).size, 11);
  assert.deepEqual(resolveProcessColors(DEFAULT_PROJECT_PROCESSES, colors), colors);
});

test('추가 공종이 많아도 색이 반복되지 않고 모두 저장 가능한 형식이다', () => {
  const options = [...DEFAULT_PROJECT_PROCESSES, ...Array.from({length: 30}, (_, i) => '추가 ' + i)];
  const colors = Object.values(resolveProcessColors(options));
  assert.equal(new Set(colors).size, options.length);
  for (const color of colors) assert.match(color, /^#[0-9a-f]{6}$/);
});
