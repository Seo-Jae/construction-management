const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const beginLaunch = require('../chrome/launch.cjs');

function fixture(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = [];
  let window;
  class Splash extends EventEmitter {
    constructor(options) {
      super();
      window = this;
      assert.equal(options.frame, false);
      assert.deepEqual([options.width, options.height], [416, 234]);
    }
    setMenu(menu) { assert.equal(menu, null); }
    loadFile() { return Promise.resolve(); }
    showInactive() { events.push('logo'); }
    isDestroyed() { return events.includes('closed'); }
    destroy() { events.push('closed'); this.emit('closed'); }
  }
  const launch = beginLaunch({}, () => events.push('login'), Splash);
  return { events, launch, window, tick: ms => t.mock.timers.tick(ms) };
}

test('a cached login waits for one full 3.2s cycle from first visible paint', t => {
  const { events, launch, window, tick } = fixture(t);
  launch.finish();
  tick(550);
  assert.deepEqual(events, []);
  window.emit('ready-to-show');
  tick(3199);
  launch.finish();
  assert.deepEqual(events, ['logo']);
  assert.equal(launch.pending, true);
  tick(1);
  assert.equal(launch.pending, false);
  tick(15000);
  assert.deepEqual(events, ['logo', 'closed', 'login']);
});
test('a slow page is revealed immediately when ready after the animation', t => {
  const { events, launch, window, tick } = fixture(t);
  window.emit('ready-to-show');
  tick(5200);
  assert.deepEqual(events, ['logo']);
  launch.finish();
  assert.deepEqual(events, ['logo', 'closed', 'login']);
});
test('quitting cancels pending reveal even when login is already ready', t => {
  const { events, launch, window, tick } = fixture(t);
  window.emit('ready-to-show');
  launch.finish();
  launch.finish(false);
  tick(20000);
  assert.deepEqual(events, ['logo', 'closed']);
});
test('a hung renderer leaves recovery commands available', t => {
  const { events, launch, tick } = fixture(t);
  tick(15000);
  launch.finish();
  assert.deepEqual(events, ['closed', 'login']);
});
