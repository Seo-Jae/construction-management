// Only the local application shell controls updates; no URL or token comes from the web page.
module.exports = function createUpdater({ autoUpdater, enabled, publish, confirmRestart, requestRestart, notifyResult = async () => {}, isCurrentRelease }) {
  let state = { phase: 'idle' };
  let checkRequest = null;
  let confirming = false;
  const send = value => { state = { ...state, ...value }; publish(state); };
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.disableWebInstaller = true;
  autoUpdater.on('checking-for-update', () => send({ phase: 'checking' }));
  autoUpdater.on('update-available', info => send({ phase: 'downloading', version: info.version, percent: 0 }));
  autoUpdater.on('download-progress', info => send({ phase: 'downloading', percent: Math.floor(info.percent) }));
  autoUpdater.on('update-not-available', () => send({ phase: 'current' }));
  autoUpdater.on('update-downloaded', info => send({ phase: 'ready', version: info.version, percent: 100 }));
  autoUpdater.on('error', () => send({ phase: 'error' }));
  function check({ automatic = false } = {}) {
    if (!enabled) { send({ phase: 'development' }); return Promise.resolve(); }
    if (checkRequest) return checkRequest;
    if (['ready', 'installing'].includes(state.phase)) return Promise.resolve();
    checkRequest = Promise.resolve().then(async () => {
      // Skip the feed and installer manifest only on an exact tag match. If the
      // lightweight check fails, the existing updater still gets the final say.
      if (automatic && isCurrentRelease) {
        let current = false;
        try { current = await isCurrentRelease(); } catch { /* fall through */ }
        if (current) {
          if (state.phase !== 'current') send({ phase: 'current' });
          return;
        }
      }
      const result = await autoUpdater.checkForUpdates();
      if (result?.downloadPromise) await result.downloadPromise;
    }).catch(() => send({ phase: 'error' })).finally(() => { checkRequest = null; });
    return checkRequest;
  }
  async function activate() {
    if (confirming || state.phase === 'installing') return;
    confirming = true;
    try {
      await check();
      if (state.phase === 'ready') {
        if (await confirmRestart(state.version)) requestRestart();
      } else {
        await notifyResult(state.phase);
      }
    } finally { confirming = false; }
  }
  function installDownloaded() {
    if (state.phase !== 'ready' || !enabled) return;
    send({ phase: 'installing' });
    autoUpdater.quitAndInstall(true, true);
  }
  return { check, activate, installDownloaded, getState: () => state };
};

// The main process keeps checking while the window is minimized or in the tray.
// The web check at startup is handled by loadedPage() after ERP navigation.
module.exports.watchUpdates = function watchUpdates({ mainWindow, webUpdater, programUpdater }) {
  const checkProgram = () => { void programUpdater?.check({ automatic: true }); };
  const checkBoth = () => {
    checkProgram();
    void webUpdater.check();
  };
  mainWindow.on('focus', checkBoth);
  const timer = setInterval(checkBoth, 30_000);
  timer.unref();
  mainWindow.once('closed', () => {
    clearInterval(timer);
    mainWindow.removeListener('focus', checkBoth);
  });
  checkProgram();
};

// Both title bars use the same priority. The explicit commands in More stay independent.
module.exports.updateNotice = function updateNotice(program, webPhase) {
  if (['downloading', 'ready', 'installing'].includes(program.phase)) {
    const percent = Math.min(100, Math.max(0, Math.floor(Number(program.percent) || 0)));
    const title = {
      downloading: `프로그램 다운로드 중 · ${percent}%`,
      ready: '작업을 저장한 뒤 프로그램을 업데이트하고 재시작합니다.',
      installing: '프로그램 업데이트 적용 중',
    }[program.phase];
    return { kind: 'important', label: '중요 업데이트', title, busy: program.phase !== 'ready', percent };
  }
  if (webPhase === 'available') {
    return { kind: 'available', label: '일반 업데이트', title: '작업을 저장한 뒤 새로고침하여 최신 화면을 적용합니다.' };
  }
  return webPhase === 'current'
    ? { kind: 'current', label: '최신 버전', title: '현재 최신 화면입니다. 클릭하여 새 버전을 확인하세요.' }
    : { kind: 'unknown', label: '업데이트 확인', title: '화면 버전을 확인하지 못했습니다. 클릭하여 다시 확인하세요.' };
};
