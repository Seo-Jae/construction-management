const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildFingerprint, createWebUpdater } = require('../web-updater.cjs');
const home = 'https://example.test';
const html = (entry, css = 'one') => `<script type="module" src="/assets/index-${entry}.js"></script><link rel="stylesheet" href="/assets/index-${css}.css">`;

test('fingerprint detects JavaScript and CSS deployments, rejects invalid responses', () => {
  assert.notEqual(buildFingerprint(html('one'), home), buildFingerprint(html('two'), home));
  assert.notEqual(buildFingerprint(html('one'), home), buildFingerprint(html('one', 'two'), home));
  assert.equal(buildFingerprint(html('one'), home), buildFingerprint(html('one') + '<style>body{color:red}</style>', home));
  assert.throws(() => buildFingerprint('<h1>offline</h1>', home));
  assert.throws(() => buildFingerprint('<script type="module" src="https://other.test/assets/index.js"></script>', home));
});

function fixture() {
  let loaded = 'old'; let latest = 'old'; let accept = false; let offline = false;
  const calls = [];
  const controller = createWebUpdater({
    readLoaded: async () => loaded,
    readLatest: async () => { if (offline) throw new Error('offline'); return latest; },
    publish: () => {},
    confirmReload: async () => { calls.push('confirm'); return accept; },
    reload: () => calls.push('reload'),
  });
  return { controller, calls, setLoaded: value => { loaded = value; }, setLatest: value => { latest = value; }, accept: () => { accept = true; }, offline: value => { offline = value; } };
}

test('deployment detection never reloads; cancellation preserves draft until explicit acceptance', async () => {
  const f = fixture(); await f.controller.loadedPage();
  assert.equal(f.controller.getState().phase, 'current');
  f.setLatest('new'); await f.controller.check(); await f.controller.check();
  assert.equal(f.controller.getState().phase, 'available'); assert.deepEqual(f.calls, []);
  await f.controller.activate(); assert.deepEqual(f.calls, ['confirm']);
  assert.equal(f.controller.getState().phase, 'available');
  f.accept(); await f.controller.activate(); assert.deepEqual(f.calls, ['confirm', 'confirm', 'reload']);
  assert.equal(f.controller.getState().phase, 'available', 'Do not claim current until a page actually loads');
  f.setLoaded('new'); await f.controller.loadedPage(); assert.equal(f.controller.getState().phase, 'current');
});

test('offline never claims current and retains known available updates; rollback clears pending state', async () => {
  const f = fixture(); await f.controller.loadedPage(); f.offline(true); await f.controller.check();
  assert.equal(f.controller.getState().phase, 'unknown');
  f.offline(false); f.setLatest('new'); await f.controller.check();
  f.offline(true); await f.controller.check(); assert.equal(f.controller.getState().phase, 'available');
  f.offline(false); f.setLatest('old'); await f.controller.check(); assert.equal(f.controller.getState().phase, 'current');
});

test('cold launch applies a new screen based on completed entry files, verifies it and retries stale HTML once', async () => {
  for (const staleLoads of [0, 1, 2]) {
    const old = buildFingerprint(html('old'), home);
    const next = buildFingerprint(html('new'), home);
    let active = old, listener, loads = 0;
    const percentages = [], saved = [];
    const controller = createWebUpdater({ readLoaded: async () => active, readLatest: async () => next,
      publish: () => {}, saveLoaded: version => saved.push(version),
      confirmReload: () => assert.fail('no interactive reload'), reload: () => assert.fail('no reload after launch') });
    const launch = { pending: true, resetPage() {}, report: (message, pct) => {
      if (message.includes('적용 중')) percentages.push(pct);
    } };
    const contents = { id: 16, isDestroyed: () => false,
      session: { webRequest: { onCompleted(filter, fn) { listener = fn; } } },
      loadURL: async (url, opts) => {
        assert.match(opts.extraHeaders, /no-cache/);
        assert.equal(new URL(url).origin, new URL(home).origin);
        active = ++loads > staleLoads ? next : old;
        for (const path of JSON.parse(active)) {
          const event = { webContentsId: 16, statusCode: 200, url: home + path };
          listener({ ...event, statusCode: 404 });
          listener({ ...event, webContentsId: 10 });
          listener(event);
          listener(event);
        }
      } };
    await controller.loadOnLaunch({ contents, home, launch, previous: old, latest: Promise.resolve(next) });
    assert.equal(loads, staleLoads ? 2 : 1);
    assert.equal(controller.getState().phase, staleLoads === 2 ? 'available' : 'current');
    assert.equal(saved.at(-1), active);
    assert.equal(listener, undefined);
    assert.deepEqual(percentages, staleLoads === 0 ? [0, 50, 100] : staleLoads === 1 ? [0, 50, 0, 50, 100] : [0, 50, 0, 50]);
  }
});

test('a stale check cannot replace state for a newly loaded page', async () => {
  let resolve; let delayed = false; let loaded = 'old';
  const controller = createWebUpdater({ readLoaded: async () => loaded, readLatest: () => delayed ? new Promise(done => { resolve = done; }) : Promise.resolve('old'), publish: () => {}, confirmReload: async () => false, reload: () => assert.fail('Unexpected reload') });
  await controller.loadedPage(); delayed = true; const pending = controller.check();
  loaded = 'new'; await controller.loadedPage(); resolve('old'); await pending;
  assert.equal(controller.getState().phase, 'unknown');
});

test('toolbar prioritizes the important update and restores the general update when it clears', () => {
  const { updateNotice } = require('../updater.cjs');
  const fs = require('node:fs');
  const vm = require('node:vm');
  const button = { dataset: {}, style: { setProperty(key, value) { this[key] = value; } } };
  let onUpdate;
  vm.runInNewContext(fs.readFileSync(require.resolve('../chrome/toolbar.js'), 'utf8'), {
    document: { querySelectorAll: () => [], getElementById: () => button },
    window: { desktopChrome: { onState: () => {}, onUpdate: callback => { onUpdate = callback; } } },
  });
  for (const phase of ['checking', 'current', 'idle', 'error']) {
    onUpdate(updateNotice({ phase }, 'available'));
    assert.equal(button.textContent, '일반 업데이트');
    assert.equal(button.dataset.kind, 'available');
    assert.equal(button.disabled, false);
  }
  for (const web of ['current', 'available', 'unknown']) {
    onUpdate(updateNotice({ phase: 'downloading', percent: 64 }, web));
    assert.equal(button.textContent, '중요 업데이트');
    assert.equal(button.style['--update-progress'], '64%');
    assert.equal(button.disabled, true);
    onUpdate(updateNotice({ phase: 'ready' }, web));
    assert.equal(button.textContent, '중요 업데이트');
    assert.equal(button.dataset.kind, 'important');
    assert.equal(button.disabled, false);
    onUpdate(updateNotice({ phase: 'installing' }, web));
    assert.equal(button.disabled, true);
  }
  onUpdate(updateNotice({ phase: 'current' }, 'available'));
  assert.equal(button.textContent, '일반 업데이트');
  assert.equal(button.disabled, false);
  onUpdate(updateNotice({}, 'unknown')); assert.equal(button.textContent, '업데이트 확인');
  onUpdate(updateNotice({}, 'current')); assert.equal(button.textContent, '최신 버전');
});
