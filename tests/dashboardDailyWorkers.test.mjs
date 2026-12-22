import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyRoster } from '../src/utils/dashboardDailyWorkers.js';

test('daily roster keeps job and sub-process distinct, includes night work and omits private/unused fields', () => {
  const source = [
    { job: '경량벽체', process: '경량골조', name: '나', night: 1, location: '101동', workContent: '상세 작업' },
    { job: '먹매김', process: '바닥먹', name: '가', day: '0.5' },
    { job: '단열', name: '다', day: 0, night: 0 },
    { job: '경량벽체', process: '경량석고', name: '나', day: 1 },
    null,
  ];
  assert.deepEqual(dailyRoster(source), [
    { job: '먹매김', name: '가', process: '바닥먹' },
    { job: '경량벽체', name: '나', process: '경량골조' },
    { job: '경량벽체', name: '나', process: '경량석고' },
  ]);
  assert.equal(source[0].name, '나');
});
test('empty reports and unnamed shifts are safe to display', () => {
  assert.deepEqual(dailyRoster(null), []);
  assert.deepEqual(dailyRoster([{day: 2}]), [{ job: '기타', name: '미등록', process: '—' }]);
});
