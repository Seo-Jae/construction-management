const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const createUpdater = require('../updater.cjs');
function fixture(enabled = true, overrides = {}) {
  const engine = new EventEmitter();
  const calls = [];
  engine.checkForUpdates = async () => { calls.push('check'); engine.emit('checking-for-update'); engine.emit('update-not-available'); return {}; };
  engine.quitAndInstall = (...args) => calls.push(['install', ...args]);
  const options = { autoUpdater: engine, enabled, publish: () => {}, confirmRestart: async () => false, requestRestart: () => calls.push('restart'), ...overrides };
  const controller = createUpdater(options);
  return { engine, calls, options, controller };
}
test('development builds never contact the update server or install', async () => {
  const f = fixture(false, { isCurrentRelease: () => f.calls.push('probe') });
  await f.controller.check({ automatic: true }); await f.controller.check(); f.controller.installDownloaded();
  assert.deepEqual(f.calls, []);
  assert.equal(f.controller.getState().phase, 'development');
});
test('program starts immediately and both checks run every 30s and on focus until the window closes', t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const mainWindow = new EventEmitter();
  const calls = [];
  createUpdater.watchUpdates({
    mainWindow,
    webUpdater: { check: () => calls.push('web') },
    programUpdater: { check: options => calls.push(options.automatic ? 'program' : 'manual') },
  });
  assert.deepEqual(calls.splice(0), ['program']);
  t.mock.timers.tick(29_999);
  assert.deepEqual(calls, []);
  mainWindow.emit('focus');
  assert.deepEqual(calls.splice(0), ['program', 'web']);
  t.mock.timers.tick(1);
  assert.deepEqual(calls.splice(0), ['program', 'web']);
  mainWindow.emit('hide');
  t.mock.timers.tick(30_000);
  assert.deepEqual(calls.splice(0), ['program', 'web']);
  mainWindow.emit('closed');
  mainWindow.emit('focus');
  t.mock.timers.tick(60_000);
  assert.deepEqual(calls, []);
});
test('matching automatic probes stay quiet, manual checks and changed or unavailable tags use the updater', async () => {
  let probes = 0;
  const phases = [];
  const f = fixture(true, {
    isCurrentRelease: async () => {
      if (++probes === 4) throw new Error('temporary probe failure');
      return probes <= 2;
    },
    publish: state => phases.push(state.phase),
  });
  await f.controller.check({ automatic: true });
  await f.controller.check({ automatic: true });
  assert.deepEqual(f.calls, []);
  assert.deepEqual(phases, ['current']);
  await f.controller.check();
  assert.equal(probes, 2);
  await f.controller.check({ automatic: true });
  await f.controller.check({ automatic: true });
  assert.deepEqual(f.calls, ['check', 'check', 'check']);
});
test('focus, ticks and manual checks share one probe and download; deferring keeps the ready button', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const mainWindow = new EventEmitter();
  let probes = 0, releaseProbe, downloaded, asked = 0;
  const f = fixture(true, {
    isCurrentRelease: () => new Promise(resolve => { probes++; releaseProbe = resolve; }),
    confirmRestart: async () => { asked++; return false; },
  });
  f.engine.checkForUpdates = async () => {
    f.calls.push('check');
    f.engine.emit('update-available', { version: '0.2.0' });
    return { downloadPromise: new Promise(resolve => { downloaded = resolve; }) };
  };
  createUpdater.watchUpdates({ mainWindow, programUpdater: f.controller, webUpdater: { check() {} } });
  const check = f.controller.check();
  mainWindow.emit('focus');
  t.mock.timers.tick(30_000);
  await Promise.resolve();
  assert.equal(probes, 1);
  releaseProbe(false);
  await Promise.resolve();
  mainWindow.emit('focus');
  t.mock.timers.tick(30_000);
  assert.equal(f.controller.check(), check);
  const downloading = createUpdater.updateNotice(f.controller.getState(), 'available');
  assert.equal(downloading.kind, 'important');
  assert.equal(downloading.busy, true);
  f.engine.emit('update-downloaded', { version: '0.2.0' });
  downloaded();
  await check;
  assert.equal(asked, 0);
  await f.controller.activate();
  mainWindow.emit('focus');
  t.mock.timers.tick(30_000);
  await Promise.resolve();
  const ready = createUpdater.updateNotice(f.controller.getState(), 'available');
  assert.equal(ready.kind, 'important');
  assert.equal(ready.busy, false);
  assert.equal(probes, 1);
  assert.deepEqual(f.calls, ['check']);
  assert.equal(asked, 1);
  mainWindow.emit('closed');
});
test('downloaded update waits for explicit restart and never installs on ordinary quit', async () => {
  const f = fixture();
  assert.equal(f.engine.autoInstallOnAppQuit, false);
  assert.equal(f.engine.allowDowngrade, false);
  assert.equal(f.engine.autoDownload, true);
  f.engine.emit('update-available', { version: '0.2.0' });
  f.engine.emit('download-progress', { percent: 42.8 });
  assert.equal(f.controller.getState().percent, 42);
  f.engine.emit('update-downloaded', { version: '0.2.0' });
  await f.controller.activate();
  assert.deepEqual(f.calls, []);
  f.controller.installDownloaded();
  assert.deepEqual(f.calls, [['install', true, true]]);
});
test('check errors remain retryable and concurrent requests do not start duplicate checks', async () => {
  const f = fixture();
  let reject;
  f.engine.checkForUpdates = () => { f.calls.push('check'); return new Promise((_resolve, fail) => { reject = fail; }); };
  const first = f.controller.check();
  assert.equal(f.controller.check(), first);
  await Promise.resolve();
  reject(new Error('offline')); await first;
  assert.deepEqual(f.calls, ['check']);
  assert.equal(f.controller.getState().phase, 'error');
  f.engine.checkForUpdates = async () => { f.calls.push('retry'); f.engine.emit('update-not-available'); };
  await f.controller.check(); assert.equal(f.controller.getState().phase, 'current');
});
test('a manual update waits for an ongoing download and prompts for restart once', async () => {
  const f = fixture();
  let downloaded;
  f.options.confirmRestart = async version => { f.calls.push(['confirm', version]); return true; };
  const controller = createUpdater(f.options);
  f.engine.checkForUpdates = async () => {
    f.calls.push('check');
    f.engine.emit('update-available', { version: '0.2.0' });
    return { downloadPromise: new Promise(resolve => { downloaded = resolve; }) };
  };
  const automatic = controller.check();
  const manual = controller.activate();
  await controller.activate();
  assert.deepEqual(f.calls, ['check']);
  f.engine.emit('update-downloaded', { version: '0.2.0' });
  downloaded();
  await Promise.all([automatic, manual]);
  assert.deepEqual(f.calls, ['check', ['confirm', '0.2.0'], 'restart']);
});
test('a manual update reports the latest version or a download failure and permits retry', async () => {
  const f = fixture();
  f.options.notifyResult = async phase => f.calls.push(phase);
  const controller = createUpdater(f.options);
  await controller.activate();
  f.engine.checkForUpdates = async () => { f.calls.push('retry'); throw new Error('offline'); };
  await controller.activate();
  assert.deepEqual(f.calls, ['check', 'current', 'retry', 'error']);
});
test('restart confirmation requests graceful exit before installer execution', async () => {
  const engine = new EventEmitter(); let restarts = 0; let installs = 0;
  engine.quitAndInstall = () => { installs += 1; };
  const controller = createUpdater({ autoUpdater: engine, enabled: true, publish: () => {}, confirmRestart: async () => true, requestRestart: () => { restarts += 1; } });
  engine.emit('update-downloaded', { version: '0.2.0' });
  await controller.activate(); assert.equal(restarts, 1); assert.equal(installs, 0);
  controller.installDownloaded(); assert.equal(installs, 1);
});
