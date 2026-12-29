import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { dailyHistoryDiff, readDailyHistory, readDailyHistoryDetail } from '../src/utils/dailyReportHistory.js';

const person = (id, patch = {}) => ({
  id, name: '가상동명', job: '직영', process: '직영', location: '101동', workContent: '보수',
  day: '1', night: '0', ...patch,
});
const report = (workers, sheet = {}, props = {}) => ({ workers, sheet, status: 'open', tasks: [], ...props });

test('compare saved IDs, sparse rows and sheet remarks without merging names or touching source data', () => {
  const before = report([person('1'), person('2')], { positions: [[1, 0], [2, 10]], remarks: [[2, '원문']] });
  const after = structuredClone(before);
  Object.assign(after.workers[1], { process: '다른 현장공정', location: '', workContent: '정리', day: '0', night: '0.5' });
  after.sheet.remarks = [[2, '변경']];
  const originals = structuredClone([before, after]);
  const diff = dailyHistoryDiff(before, after);
  assert.deepEqual(diff.day, [2, 1]);
  assert.deepEqual(diff.night, [0, 0.5]);
  assert.ok(diff.changes.every(row => row.subject === '가상동명 · 24행'));
  assert.deepEqual(diff.changes.map(row => [row.field, row.before, row.after]), [
    ['공정', '직영', '다른 현장공정'], ['위치', '101동', ''], ['작업내용', '보수', '정리'],
    ['주간 공수', '1', '0'], ['야간 공수', '0', '0.5'], ['비고', '원문', '변경'],
  ]);
  assert.deepEqual([before, after], originals);
});

test('first entry, removal and no-work keep shifts, status and notes, without charging other rows with edits', () => {
  const original = report([person(1), person(2)], { remarks: [[1, '인수인계']] });
  const start = dailyHistoryDiff(null, original);
  assert.deepEqual(start.changes.map(row => row.field), ['상태', '인원 추가', '인원 추가']);
  assert.match(start.changes[1].after, /인수인계/);
  const one = report([person(2)]);
  const removal = dailyHistoryDiff(original, one);
  assert.equal(removal.changes.length, 1);
  assert.equal(removal.changes[0].field, '인원 삭제');
  assert.match(removal.changes[0].before, /인수인계/);
  const locked = { ...one, status: 'closed' };
  const none = report([], {}, { status: 'closed', todayTask: '작업없음', tomorrowTask: '작업없음' });
  assert.deepEqual(dailyHistoryDiff(locked, one).changes, [
    { subject: '출력일보', field: '상태', before: '마감', after: '작성 중' },
  ]);
  assert.equal(dailyHistoryDiff(original, none).changes[0].after, '작업 없음 · 마감');
  assert.equal(dailyHistoryDiff(locked, null).changes[1].field, '인원 삭제');
  assert.deepEqual(dailyHistoryDiff(one, structuredClone(one)).changes, []);
});

test('separate IDs, name changes, linked workers, row moves and unassigned notes appear without raw worker references', () => {
  const before = report([person('one', { workerRef: 'reference-before' })], { loose: [[3, '메모']] });
  const after = report([person('one', { name: '이름수정', workerRef: 'reference-after' })], {
    positions: [['one', 1]], loose: [[3, '수정']], extras: {
      '["right","daily:8",0]': { value: '추가값' }, '["bottom",0,1]': { value: '하단' }, 'invalid': {},
    },
  });
  const { changes } = dailyHistoryDiff(before, after);
  assert.deepEqual(changes.map(row => row.field), ['행 위치', '성명', '근로자DB', '비고', '추가 셀', '추가 셀']);
  assert.deepEqual(changes.slice(3).map(row => row.subject), ['H17', 'I8', 'B514']);
  assert.doesNotMatch(JSON.stringify(changes), /reference-/);
});

test('large pastes compare only the changed rows, including the final worker', () => {
  const a = report(Array.from({ length: 520 }, (_, i) => person(String(i))));
  const b = structuredClone(a);
  b.workers[519].job = '경량벽체';
  b.workers[519].day = '0.5';
  const changes = dailyHistoryDiff(a, b);
  assert.deepEqual(changes.changes.map(x => x.subject), ['가상동명 · 533행', '가상동명 · 533행']);
  assert.deepEqual(changes.day, [520, 519.5]);
});

// Exercise supabase-js query serialization using a local fetch stub only.
function historyClient(answer) {
  return createClient('https://example.invalid', 'mock', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async (url, options) => {
      const req = new URL(url);
      assert.equal(req.pathname, '/rest/v1/daily_report_history');
      assert.equal(options.method, 'GET');
      assert.equal(req.searchParams.get('project_name'), 'eq.가상 A');
      assert.equal(req.searchParams.get('date'), 'eq.26.12.29');
      return new Response(JSON.stringify(answer(req.searchParams)), { status: 200, headers: { 'Content-Type': 'application/json' } });
    } },
  });
}

test('history summary pages use an exclusive descending cursor and only fetch a snapshot when selected', async () => {
  const signal = new AbortController().signal;
  const list = Array.from({ length: 22 }, (_, i) => ({ id: 22 - i }));
  const api = historyClient(query => {
    if (query.has('id') && query.get('id').startsWith('eq.')) {
      assert.equal(query.get('id'), 'eq.2');
      assert.equal(query.get('select'), 'before_state,after_state');
      return [{ before_state: report([]), after_state: report([person(1)]) }];
    }
    assert.equal(query.get('order'), 'id.desc');
    assert.equal(query.get('limit'), '21');
    assert.doesNotMatch(query.get('select'), /_state|actor_id|change_tx/);
    if (query.has('id')) {
      assert.equal(query.get('id'), 'lt.3');
      return list.slice(20);
    }
    return list.slice(0, 21);
  });
  const top = await readDailyHistory(api, '가상 A', '26.12.29', null, signal);
  assert.equal(top.more, true);
  const older = await readDailyHistory(api, '가상 A', '26.12.29', top.items.at(-1).id, signal);
  assert.equal(older.more, false);
  assert.deepEqual([...top.items, ...older.items], list);
  const diff = await readDailyHistoryDetail(api, '가상 A', '26.12.29', older.items[0].id, signal);
  assert.equal(diff.changes[0].field, '인원 추가');
});

test('an empty list is distinct from a detail that is no longer accessible', async () => {
  const api = historyClient(() => []);
  const signal = new AbortController().signal;
  assert.deepEqual(await readDailyHistory(api, '가상 A', '26.12.29', null, signal), { items: [], more: false });
  await assert.rejects(readDailyHistoryDetail(api, '가상 A', '26.12.29', 1, signal), /상세 내용/);
});
