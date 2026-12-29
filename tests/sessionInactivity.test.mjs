import assert from 'node:assert/strict';
import test from 'node:test';
import { LAST_ACTIVITY_STORAGE_KEY, startSessionInactivityMonitor, trackSessionPopup } from '../src/utils/sessionInactivity.js';

const minute = 60 * 1000;
const storage = () => {
  const entries = new Map();
  return { getItem: key => entries.get(key), setItem: (key, value) => entries.set(key, value) };
};
function fakeWindow() {
  return Object.assign(new EventTarget(),{
    localStorage:storage(),
    sessionStorage:storage(),
    document:Object.assign(new EventTarget(),{ visibilityState:'visible', hasFocus:()=>true }),
    setTimeout:(...args)=>setTimeout(...args),
    clearTimeout:(...args)=>clearTimeout(...args),
  });
}
function input(target, type) {
  const event = new Event(type);
  Object.defineProperty(event, 'isTrusted', { value: true });
  target.dispatchEvent(event);
}

test('trusted input in a workbook popup extends the same 60-minute idle deadline', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: new Date('2026-12-16T00:00:00Z') });
  const host = fakeWindow();
  const workbook = new EventTarget();
  let logouts = 0;
  const stopMonitor = startSessionInactivityMonitor(host, () => logouts++);
  const stopPopup = trackSessionPopup(workbook);
  t.after(() => { stopPopup(); stopMonitor(); });

  t.mock.timers.tick(40 * minute);
  assert.equal(logouts, 0);
  input(workbook, 'keydown');
  assert.equal(Number(host.localStorage.getItem(LAST_ACTIVITY_STORAGE_KEY)), Date.now());
  t.mock.timers.tick(5000);
  input(workbook, 'input');
  assert.equal(Number(host.localStorage.getItem(LAST_ACTIVITY_STORAGE_KEY)), Date.now() - 5000);

  t.mock.timers.tick(59 * minute);
  workbook.dispatchEvent(new Event('keydown'));
  t.mock.timers.tick(minute - 1);
  assert.equal(logouts, 0);
  t.mock.timers.tick(1);
  assert.equal(logouts, 1);
});

test('idle warning reaches workbook too, trusted input resets warning and expiration', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: new Date('2026-12-16T00:00:00Z') });
  const host = fakeWindow();
  const workbook = new EventTarget();
  const stopPopup = trackSessionPopup(workbook);
  const warned = [];
  let expired = 0;
  const stop = startSessionInactivityMonitor(host, () => expired++, target => warned.push(target));
  t.after(() => { stop(); stopPopup(); });
  t.mock.timers.tick(58 * minute);
  assert.deepEqual(warned, [host, workbook]);
  input(workbook, 'keydown');
  t.mock.timers.tick(58 * minute);
  assert.equal(warned.length, 4);
  assert.equal(expired, 0);
  t.mock.timers.tick(2 * minute);
  assert.equal(expired, 1);
});

test('a closed popup, focus events, and script-generated input do not postpone logout', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: new Date('2026-12-16T00:00:00Z') });
  const host = fakeWindow();
  const workbook = new EventTarget();
  let logouts = 0;
  const stopMonitor = startSessionInactivityMonitor(host, () => logouts++);
  t.after(stopMonitor);
  trackSessionPopup(workbook);
  t.mock.timers.tick(40 * minute);
  workbook.dispatchEvent(new Event('pagehide'));
  input(workbook, 'pointerdown');
  host.dispatchEvent(new Event('focus'));
  host.document.dispatchEvent(new Event('visibilitychange'));
  host.dispatchEvent(new Event('input'));
  t.mock.timers.tick(20 * minute);
  assert.equal(logouts, 1);
});
