import test from 'node:test';
import assert from 'node:assert/strict';
import { dashboardRead, sharedDashboardRead } from '../src/utils/dashboardReads.js';

const timeout = { status: 500, error: { code: '57014', message: 'canceling statement due to statement timeout' } };

test('a timed out summary is retried with a new read, including the original 11 process counts', async () => {
  const rows = Array.from({ length: 11 }, (_, i) => ({ process_type: String(i), completed_count: 1275 }));
  let attempts = 0;
  const result = await dashboardRead(() => ++attempts === 1 ? timeout : { data: rows });
  assert.equal(attempts, 2);
  assert.deepEqual(result.data, rows);
});

test('queue limits bursts and lets progress reads go first without dropping others', async () => {
  let running = 0;
  let peak = 0;
  const starts = [];
  const all = Array.from({ length: 16 }, (_, i) => dashboardRead(async () => {
    starts.push(i);
    peak = Math.max(++running, peak);
    await new Promise(resolve => setImmediate(resolve));
    running--;
    return { data: i };
  }, { priority: i === 15 }));
  const results = await Promise.all(all);
  assert.equal(starts[0], 15);
  assert.equal(peak, 4);
  assert.deepEqual(results.map(r => r.data), Array.from({ length: 16 }, (_, i) => i));
});

test('no retries on access denial, cancellation or an abandoned project', async () => {
  let calls = 0;
  for (const error of [{ code: '42501' }, { code: '57014', message: 'canceling statement due to user request' }]) {
    assert.equal((await dashboardRead(() => { calls++; return { error }; })).error, error);
  }
  const cancelled = await dashboardRead(() => { calls++; return timeout; }, { active: () => false });
  assert.equal(cancelled.error.name, 'AbortError');
  assert.equal(calls, 2);
});

test('sharing ends on settlement and never crosses accounts, sites or months', async () => {
  let count = 0;
  const load = (user = 'u', project = 'A', month = '2026-12') =>
    sharedDashboardRead(['reports', user, project, month], () => ++count);
  assert.deepEqual(await Promise.all([load(), load(), load('v'), load('u','B'), load('u','A','2027-01')]), [1,1,2,3,4]);
  assert.equal(await load(), 5);
});
