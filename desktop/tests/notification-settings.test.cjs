const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createSettings, delivery, labels } = require('../notification-settings.cjs');

function fixture(t, seed = 'WL1:111111') {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wl-notices-'));
  t.after(() => fs.rmSync(profile, { recursive: true, force: true }));
  const defaults = path.join(profile, 'notification-defaults.txt');
  if (seed) fs.writeFileSync(defaults, seed);
  const startup = [];
  const warnings = [];
  const login = { read: () => startup.at(-1) ?? false, set: value => startup.push(value) };
  const open = () => createSettings({ profile, defaults, login, warn: err => warnings.push(err) });
  return { profile, defaults, open, startup, warnings, login };
}

test('clean install: one test after reveal, including a restart before the first reveal', t => {
  const { open, defaults, startup, warnings } = fixture(t);
  assert.equal(open().get().pendingTest, true);
  assert.deepEqual(startup, [true]);
  fs.unlinkSync(defaults);
  const app = open();
  let calls = 0;
  const send = () => calls++;
  app.firstShow(send);
  app.firstShow(send);
  open().firstShow(send);
  assert.equal(calls, 1);
  assert.equal(app.startup(), true);
  startup.push(false); // Windows disabled it.
  assert.equal(open().startup(), false);
  assert.deepEqual(startup, [true, false]);
  assert.deepEqual(warnings, []);
});

test('install toggles, later menu changes and an upgrade retain the per-user selection', t => {
  const { open, defaults, startup } = fixture(t, 'WL1:101000');
  const app = open();
  assert.deepEqual(app.get(), { enabled: true, sound: false, banner: true, preview: false, background: false, pendingTest: true });
  app.firstShow(() => {});
  app.change('startup', true);
  app.change('background', true);
  app.change('enabled', false);
  fs.writeFileSync(defaults, 'WL1:111111');
  const after = open();
  assert.deepEqual(after.get(), { ...app.get(), enabled: false, background: true, preview: false, pendingTest: false });
  after.change('startup', false);
  assert.deepEqual(startup, [true, false]);
});

test('existing installations never schedule a test or touch the Windows login item', t => {
  for (const marker of ['window-mode', 'loaded-screen-version', null]) {
    const { open, profile, startup } = fixture(t, marker ? 'WL1:111110' : '');
    if (marker) fs.writeFileSync(path.join(profile, marker), 'legacy');
    const app = open();
    app.firstShow(() => assert.fail());
    assert.equal(app.get().background, true);
    assert.deepEqual(startup, []);
    assert.ok(!fs.existsSync(path.join(profile, 'messenger-settings.json')));
  }
});

test('reject unexpected seed data, disabled alerts and empty channels', t => {
  for (const seed of ['WL1:011111', 'WL1:100100', 'WL1:001100xx', 'WL1:11111X']) {
    const { open } = fixture(t, seed);
    open().firstShow(() => assert.fail());
  }
});

test('registration failure is reported without changing the other choices or retrying on login', t => {
  const { open, login, warnings } = fixture(t, 'WL1:101011');
  login.set = () => { throw Error('blocked'); };
  const app = open();
  assert.equal(app.get().sound, false);
  assert.equal(open().get().preview, false);
  assert.equal(warnings.length, 1);
});

test('all 64 combinations respect disabled alerts, silent banners, privacy and sound-only choices', t => {
  const incoming = { tag: 'wooklim-messenger-301', title: '발신자', body: '비공개' };
  for (let bits = 0; bits < 64; bits++) {
    const { open } = fixture(t, 'WL1:' + bits.toString(2).padStart(6, '0'));
    const state = open().get();
    const result = delivery(incoming, state);
    assert.equal(state.pendingTest, result.type !== 'off');
    assert.equal(result.type, !(bits & 32) ? 'off' : bits & 8 ? 'banner' : bits & 16 ? 'sound' : 'off');
    if (result.options) {
      assert.equal(result.options.silent, !(bits & 16));
      assert.equal(result.options.body === incoming.body, Boolean(bits & 4));
      assert.equal(result.options.title === incoming.title, Boolean(bits & 4));
    }
    assert.ok(delivery({ ...incoming, silent: true }, state).type !== 'sound');
    assert.equal(delivery({ ...incoming, tag: 'other' }, state).options.body, incoming.body);
  }
});

test('NSIS seed layout matches the app labels and excludes unattended upgrades', () => {
  const source = fs.readFileSync(path.resolve(__dirname, '../notification-page.nsh'), 'utf8');
  const controls = Array.from(source.matchAll(/!insertmacro notifyCheck \S+ (\d) .*?"(.+?)"/g));
  assert.deepEqual(controls.map(m => [Number(m[1]), m[2]]), Object.values(labels).map((name, i) => [i, name]));
  assert.match(source, /ReadRegStr \$0 HKLM/);
  assert.match(source, /ReadRegStr \$1 HKCU/);
  assert.equal(source.match(/\$\{AndIfNot\} \$\{isUpdated\}/g).length, 2);
});
