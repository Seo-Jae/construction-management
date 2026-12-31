const fs = require('node:fs');
const path = require('node:path');

// Same order as the six controls in notification-page.nsh. Windows is
// authoritative for startup; never re-enable a setting changed in Task Manager.
const labels = {
  enabled: '새 메시지 알림 받기',
  sound: '메시지 수신 알림음',
  banner: 'Windows 알림 배너 표시',
  preview: '메시지 내용 미리보기',
  startup: 'Windows 시작 시 자동 실행',
  background: '창을 닫아도 백그라운드 실행',
};
const keys = Object.keys(labels);
const localKeys = keys.filter(key => key !== 'startup');
const legacy = Object.fromEntries(localKeys.map(key => [key, true]));

function createSettings({ profile, defaults, login, warn }) {
  const file = path.join(profile, 'messenger-settings.json');
  let state = { ...legacy, pendingTest: false };
  function save(next) {
    const tmp = file + '.tmp';
    fs.mkdirSync(profile, { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(next), 'utf8');
    fs.renameSync(tmp, file);
    state = next;
  }
  function setStartup(value) {
    if (login.read() !== value) login.set(value);
    if (login.read() !== value) throw new Error('startup');
  }
  try {
    if (fs.existsSync(file)) {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const key of Object.keys(state)) {
        if (typeof saved?.[key] === 'boolean') state[key] = saved[key];
      }
    } else if (defaults && fs.existsSync(defaults) &&
        !['window-mode', 'loaded-screen-version'].some(name => fs.existsSync(path.join(profile, name)))) {
      const seed = fs.readFileSync(defaults, 'utf8').trim();
      if (/^WL1:[01]{6}$/.test(seed)) {
        const chosen = Object.fromEntries(keys.map((key, i) => [key, seed[i + 4] === '1']));
        const { startup, ...local } = chosen;
        save({ ...local, pendingTest: chosen.enabled && (chosen.banner || chosen.sound) });
        if (startup) setStartup(true);
      }
    }
  } catch (error) { warn(error); }

  return {
    get: () => ({ ...state }),
    startup() {
      try { return login.read(); } catch { return null; }
    },
    change(key, checked) {
      if (!keys.includes(key) || typeof checked !== 'boolean') return;
      try {
        if (key === 'startup') setStartup(checked);
        else save({ ...state, [key]: checked });
      } catch (error) { warn(error); }
    },
    // Delay until a window is actually shown. An update can restart the app
    // before sign-in, while the first test still needs to run afterwards.
    firstShow(send) {
      if (!state.pendingTest) return;
      try { save({ ...state, pendingTest: false }); }
      catch (error) { warn(error); return; }
      send();
    },
  };
}

function delivery(value, state) {
  const messenger = value.tag?.startsWith('wooklim-messenger-');
  const silent = value.silent === true || (messenger && !state.sound);
  if (messenger && !state.enabled) return { type: 'off' };
  if (messenger && !state.banner) return { type: silent ? 'off' : 'sound' };
  const privateMessage = messenger && !state.preview && !value.tag.startsWith('wooklim-messenger-permission-test-');
  return {
    type: 'banner',
    options: {
      title: privateMessage ? '욱림건설 메신저' : value.title.slice(0, 120),
      body: privateMessage ? '새 메시지가 도착했습니다.' : value.body.slice(0, 500),
      silent: Boolean(silent),
    },
  };
}

module.exports = { createSettings, labels, delivery };
