const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const createUpdater = require('../updater.cjs');

function fixture(enabled = true) {
  const engine = new EventEmitter();
  const calls = { tags: 0, feeds: [], manifests: [], downloads: [], confirmations: [], notices: [], restarts: 0, installs: [] };
  const f = { engine, calls, release: '0.1.27', approve: false, phases: [] };
  engine.currentVersion = { version: '0.1.27' };
  engine.setFeedURL = feed => calls.feeds.push(feed);
  engine.checkForUpdates = async () => {
    const version = f.manifest || f.release;
    calls.manifests.push(version);
    if (f.offline) throw new Error('offline');
    return { isUpdateAvailable: version !== engine.currentVersion.version,
      updateInfo: { version, files: [{ url: f.filename || `Wooklim-Setup-${version}-x64.exe`, sha512: 'test' }] },
      cancellationToken: { version } };
  };
  engine.downloadUpdate = async ({ version }) => {
    calls.downloads.push(version);
    engine.emit('download-progress', { percent: 42.8 });
    if (f.download) await f.download();
    engine.installerPath = __filename;
    return [engine.installerPath];
  };
  engine.quitAndInstall = (...args) => calls.installs.push(args);
  const controller = createUpdater({
    autoUpdater: engine, enabled, publish: state => f.phases.push(state.phase),
    latestVersion: async () => {
      calls.tags++;
      if (f.offline || f.probeFailed) throw new Error('unavailable');
      return f.release;
    },
    confirmRestart: async version => {
      calls.confirmations.push(version);
      return f.confirm ? f.confirm() : f.approve;
    },
    requestRestart: () => { calls.restarts++; },
    notifyResult: async phase => calls.notices.push(phase),
  });
  f.controller = controller;
  f.check = () => controller.check({ automatic: true });
  f.ready = async () => {
    f.release = '0.1.28';
    await f.check();
    assert.equal(controller.getState().phase, 'ready');
  };
  return f;
}

test('development builds never contact the update server or install', async () => {
  const f = fixture(false);
  await f.check(); await f.controller.check(); f.controller.installDownloaded();
  assert.equal(f.calls.tags, 0);
  assert.deepEqual(f.calls.manifests, []);
  assert.deepEqual(f.calls.installs, []);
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
test('matching releases stay quiet and an unavailable probe never trusts cached metadata', async () => {
  const f = fixture();
  await f.check(); await f.check();
  assert.equal(f.calls.tags, 2);
  assert.deepEqual(f.phases, ['current']);
  await f.controller.check();
  f.probeFailed = true;
  await f.check();
  assert.deepEqual(f.calls.manifests, []);
  assert.equal(f.controller.getState().phase, 'error');
});

test('a new release pins its exact official manifest, even before the default feed catches up', async () => {
  const f = fixture();
  await f.ready();
  f.release = '0.1.30';
  await f.controller.activate();
  assert.deepEqual(f.calls.feeds.map(feed => feed.url), ['0.1.28', '0.1.30'].map(v =>
    `https://github.com/Seo-Jae/construction-management/releases/download/v${v}/`));
  assert.deepEqual(f.calls.confirmations, ['0.1.30']);
});

test('untrusted tags, stale files and an offline check cannot authorize any installation', async () => {
  const f = fixture();
  await f.ready();
  f.approve = true;
  for (const tag of [null, '0.1.30-beta', '0.1.30/other', '0.1.30+build', '0.1.29?url=x']) {
    f.release = tag;
    await f.controller.activate();
    assert.equal(f.controller.getState().phase, 'error');
  }
  assert.equal(f.calls.feeds.length, 1);
  f.release = '0.1.30';
  f.filename = 'Wooklim-Setup-0.1.28-x64.exe';
  await f.controller.activate();
  assert.deepEqual(f.calls.downloads, ['0.1.28']);
  f.filename = null;
  f.probeFailed = true;
  await f.controller.activate();
  assert.deepEqual(f.calls.confirmations, []);
  assert.equal(f.calls.restarts, 0);
});

test('deferring keeps the button, focus and timer still probe without redundant downloads', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const f = fixture();
  await f.ready();
  const mainWindow = new EventEmitter();
  createUpdater.watchUpdates({ mainWindow, programUpdater: f.controller, webUpdater: { check() {} } });
  await f.check();
  await f.controller.activate();
  const probes = f.calls.tags;
  mainWindow.emit('focus');
  await f.check();
  t.mock.timers.tick(30_000);
  await f.check();
  assert.equal(f.calls.tags, probes + 2);
  assert.deepEqual(f.calls.downloads, ['0.1.28']);
  assert.deepEqual(f.calls.confirmations, ['0.1.28']);
  assert.equal(f.calls.restarts, 0);
  assert.deepEqual(f.phases, ['downloading', 'downloading', 'ready']);
  assert.equal(createUpdater.updateNotice(f.controller.getState(), 'available').busy, false);
  mainWindow.emit('closed');
});

for (const source of ['timer', 'focus', 'click']) {
  test('0.1.27 with 0.1.28 staged skips 0.1.29 on ' + source, async t => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const f = fixture();
    const mainWindow = new EventEmitter();
    f.release = '0.1.28';
    createUpdater.watchUpdates({ mainWindow, programUpdater: f.controller, webUpdater: { check() {} } });
    await f.check();
    const before = f.calls.tags;
    f.release = '0.1.30';
    f.approve = true;
    if (source === 'timer') t.mock.timers.tick(30_000);
    if (source === 'focus') mainWindow.emit('focus');
    if (source !== 'click') {
      await Promise.resolve();
      assert.equal(f.calls.tags, before + 1);
      await f.check();
      assert.equal(f.controller.getState().version, '0.1.30');
    }
    await f.controller.activate();
    assert.deepEqual(f.calls.downloads, ['0.1.28', '0.1.30']);
    assert.deepEqual(f.calls.confirmations, ['0.1.30']);
    assert.equal(f.calls.restarts, 1);
    assert.deepEqual(f.calls.installs, []);
    await f.check();
    f.controller.installDownloaded();
    f.controller.installDownloaded();
    assert.deepEqual(f.calls.installs, [[true, true]]);
    mainWindow.emit('closed');
  });
}

test('a fresh check skips all intermediate releases and ordinary exit cannot install', async () => {
  const f = fixture();
  assert.equal(f.engine.autoInstallOnAppQuit, false);
  assert.equal(f.engine.allowDowngrade, false);
  assert.equal(f.engine.autoDownload, false);
  f.release = '0.1.30';
  await f.check();
  f.controller.installDownloaded();
  assert.deepEqual(f.calls.downloads, ['0.1.30']);
  assert.deepEqual(f.calls.installs, []);
});

test('concurrent probes and activations share a download, then check again before prompting', async () => {
  const f = fixture();
  f.release = '0.1.28';
  let resolveDownload, started;
  const start = new Promise(resolve => { started = resolve; });
  f.download = () => new Promise(resolve => { resolveDownload = resolve; started(); });
  const check = f.check();
  await start;
  assert.equal(f.controller.getState().percent, 42);
  assert.equal(createUpdater.updateNotice(f.controller.getState(), 'available').busy, true);
  assert.equal(f.check(), check);
  const clicked = f.controller.activate();
  await f.controller.activate();
  f.release = '0.1.30';
  f.download = null;
  resolveDownload();
  await Promise.all([check, clicked]);
  assert.deepEqual(f.calls.downloads, ['0.1.28', '0.1.30']);
  assert.deepEqual(f.calls.confirmations, ['0.1.30']);
});

test('failed latest checks block old installs, keep retry visible and recover', async () => {
  const f = fixture();
  await f.ready();
  f.approve = true;
  f.offline = true;
  await f.controller.activate();
  f.controller.installDownloaded();
  assert.deepEqual(f.calls.confirmations, []);
  assert.deepEqual(f.calls.installs, []);
  assert.deepEqual(f.calls.notices, ['error']);
  assert.equal(createUpdater.updateNotice(f.controller.getState(), 'available').kind, 'important');
  f.offline = false;
  f.release = '0.1.30';
  await f.controller.activate();
  assert.deepEqual(f.calls.confirmations, ['0.1.30']);
});

test('stale manifest, interrupted replacement and stale tag cannot restore an old installer', async () => {
  const f = fixture();
  await f.ready();
  f.approve = true;
  f.release = '0.1.30';
  f.manifest = '0.1.28';
  await f.controller.activate();
  f.manifest = null;
  f.download = () => { throw new Error('checksum mismatch'); };
  await f.controller.activate();
  f.download = null;
  f.release = '0.1.29';
  await f.controller.activate();
  assert.deepEqual(f.calls.notices, ['error', 'error', 'error']);
  assert.deepEqual(f.calls.confirmations, []);
  f.release = '0.1.30';
  await f.controller.activate();
  assert.deepEqual(f.calls.confirmations, ['0.1.30']);
});

test('publishing during the restart dialog invalidates consent and requires a new prompt', async () => {
  const f = fixture();
  await f.ready();
  f.confirm = () => {
    if (f.release === '0.1.30') return false;
    f.release = '0.1.30';
    return true;
  };
  await f.controller.activate();
  assert.deepEqual(f.calls.confirmations, ['0.1.28', '0.1.30']);
  assert.equal(f.calls.restarts, 0);
  assert.equal(f.controller.getState().version, '0.1.30');
});

test('cancelling the unsaved document close resumes checks and revokes the install', async () => {
  const f = fixture();
  await f.ready();
  f.approve = true;
  await f.controller.activate();
  f.controller.cancelRestart();
  f.controller.installDownloaded();
  assert.deepEqual(f.calls.installs, []);
  f.release = '0.1.30';
  await f.check();
  assert.equal(f.controller.getState().version, '0.1.30');
});

test('reports current or unavailable release when initiated manually', async () => {
  const f = fixture();
  await f.controller.activate();
  f.offline = true;
  await f.controller.activate();
  assert.deepEqual(f.calls.notices, ['current', 'error']);
});

function boot(f, options = {}) {
  f.progress = [];
  f.reserved = [];
  return f.controller.applyOnLaunch({
    launch: { pending: true, logo: Promise.resolve(), report: (...args) => f.progress.push(args) },
    reserve: v => { f.reserved.push(v); return true; },
    ...options,
  });
}
test('cold launch verifies the newest release, shows measured percent and requests one install before opening ERP', async () => {
  const f = fixture();
  f.release = '0.1.28';
  f.download = () => { f.release = '0.1.30'; };
  assert.equal(await boot(f), true);
  assert.deepEqual(f.calls.downloads, ['0.1.28', '0.1.30']);
  assert.deepEqual(f.reserved, ['0.1.30']);
  assert.deepEqual(f.calls.confirmations, []);
  assert.deepEqual(f.progress.filter(x => x.length === 2).map(x => x[1]), [0, 42, 0, 42]);
  assert.equal(await boot(f), false);
  f.controller.installDownloaded();
  f.controller.installDownloaded();
  assert.equal(f.calls.restarts, 1);
  assert.deepEqual(f.calls.installs, [[true, true]]);
});
test('failed elevation leaves the same release available for manual installation, never loops', async () => {
  const f = fixture();
  await f.ready();
  assert.equal(await boot(f, { reserve: () => false }), false);
  assert.equal(f.calls.restarts, 0);
  assert.equal(f.controller.getState().phase, 'ready');
  f.approve = true;
  await f.controller.activate();
  assert.equal(f.calls.restarts, 1);
});
test('no installation when current, offline, checksum fails, or final metadata is unavailable', async () => {
  for (const scenario of ['current', 'offline', 'checksum', 'stale']) {
    const f = fixture();
    if (scenario !== 'current') f.release = '0.1.32';
    if (scenario === 'offline') f.offline = true;
    if (scenario === 'checksum') f.download = () => { throw new Error('checksum mismatch'); };
    if (scenario === 'stale') f.download = () => { f.offline = true; };
    assert.equal(await boot(f), false);
    assert.deepEqual(f.reserved, []);
    assert.equal(f.calls.restarts, 0);
  }
});
test('a stalled startup download that finishes after ERP opens never triggers a restart', async () => {
  const f = fixture();
  f.release = '0.1.32';
  let resume;
  f.download = () => new Promise(resolve => { resume = resolve; });
  assert.equal(await boot(f, { stallMs: 10 }), false);
  resume();
  await f.check();
  assert.equal(f.controller.getState().phase, 'ready');
  assert.deepEqual(f.reserved, []);
  assert.equal(f.calls.restarts, 0);
});
