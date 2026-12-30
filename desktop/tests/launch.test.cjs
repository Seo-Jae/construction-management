const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const beginLaunch = require('../chrome/launch.cjs');

test('Windows installer artwork is bottom-up RGB with the logo above the bar and the message below', () => {
  const bmp = require('node:fs').readFileSync(require.resolve('../assets/patch.bmp'));
  const offset = bmp.readUInt32LE(10);
  const width = bmp.readInt32LE(18);
  const height = bmp.readInt32LE(22);
  assert.equal(bmp.toString('ascii', 0, 2), 'BM');
  assert.deepEqual([width, height, bmp.readUInt16LE(28), bmp.readUInt32LE(30)], [416, 234, 24, 0]);
  const stride = (width * 3 + 3) & ~3;
  assert.equal(bmp.length, offset + stride * height);
  let mark = 0, caption = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = offset + (height - 1 - y) * stride + x * 3;
      if (bmp[i + 1] >= 180) continue;
      if (y < 85 || (y >= 145 && y < 158)) assert.fail('Unexpected ink over the setup header or progress track');
      if (y >= 95 && y < 130 && bmp[i + 2] > 150 && bmp[i + 1] < 80) mark++;
      if (y >= 160 && y < 184) caption++;
    }
  }
  assert.ok(mark > 300 && caption > 300);
});

function fixture(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = [];
  let window;
  class Splash extends EventEmitter {
    constructor(options) {
      super();
      window = this;
      this.webContents = new EventEmitter();
      this.webContents.send = (name, value) => events.push([name, value]);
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

test('startup updates wait past the old 15s timeout and forward the latest real progress after paint', async t => {
  const { events, launch, window, tick } = fixture(t);
  launch.hold();
  launch.report('확인');
  launch.report('다운로드', 37);
  window.webContents.emit('did-finish-load');
  window.emit('ready-to-show');
  launch.finish();
  tick(35000);
  await launch.logo;
  assert.deepEqual(events, [['launch-progress', { message: '다운로드', percent: 37 }], 'logo']);
  launch.resetPage();
  launch.release();
  assert.equal(launch.pending, true);
  launch.finish();
  assert.deepEqual(events.slice(-2), ['closed', 'login']);
});
