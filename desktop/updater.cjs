const { existsSync } = require('node:fs');
const semver = require('semver');

// Only the local shell selects an installer. A release tag is a freshness
// check, never a download URL or a replacement for the verified manifest.
module.exports = function createUpdater({ autoUpdater, enabled, publish, confirmRestart, requestRestart, notifyResult = async () => {}, latestVersion }) {
  let state = { phase: 'idle' };
  let checkRequest = null;
  let confirming = false;
  let approvedVersion = null;
  let newest = null;
  const installed = autoUpdater.currentVersion.version;
  const send = value => { state = value; publish(state); };
  // Decide which version to stage before electron-updater touches the pending
  // directory. It verifies the SHA-512 and replaces its previous installer.
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.disableWebInstaller = true;
  autoUpdater.on('download-progress', info => {
    if (state.phase === 'downloading') send({ ...state, percent: Math.floor(info.percent) });
  });

  function remember(version) {
    if (!semver.valid(version) || semver.prerelease(version) ||
        (newest && semver.lt(version, newest))) {
      throw new Error('Unexpected or outdated release metadata');
    }
    if (semver.gt(version, installed)) newest = version;
  }
  function readyFor(version) {
    return state.phase === 'ready' && state.version === version &&
      autoUpdater.installerPath && existsSync(autoUpdater.installerPath);
  }
  async function refresh(automatic) {
    if (latestVersion && (automatic || newest)) {
      let tag;
      try { tag = await latestVersion(); } catch { /* Fall back to the release provider. */ }
      if (tag && semver.valid(tag) && !semver.prerelease(tag)) {
        remember(tag);
        if (readyFor(tag)) return;
        if (tag === installed) {
          if (state.phase !== 'current') send({ phase: 'current' });
          return;
        }
      }
    }
    if (!newest && state.phase !== 'checking') send({ phase: 'checking' });
    const result = await autoUpdater.checkForUpdates();
    if (!result?.updateInfo) throw new Error('Release information unavailable');
    const { version } = result.updateInfo;
    remember(version);
    if (!result.isUpdateAvailable || !semver.gt(version, installed)) {
      if (newest) throw new Error('Latest installer is not available');
      if (state.phase !== 'current') send({ phase: 'current' });
      return;
    }
    if (readyFor(version)) return;
    send({ phase: 'downloading', version, percent: 0 });
    const [file] = await autoUpdater.downloadUpdate(result.cancellationToken);
    if (!file || file !== autoUpdater.installerPath || !existsSync(file)) throw new Error('Missing installer');
    send({ phase: 'ready', version, percent: 100 });
  }
  function check({ automatic = false } = {}) {
    if (!enabled) { send({ phase: 'development' }); return Promise.resolve(); }
    if (approvedVersion) return Promise.resolve();
    if (checkRequest) return checkRequest;
    checkRequest = Promise.resolve().then(() => refresh(automatic))
      .catch(() => send({ phase: 'error', version: newest }))
      .finally(() => { checkRequest = null; });
    return checkRequest;
  }

  async function activate() {
    if (confirming || approvedVersion) return;
    confirming = true;
    try {
      // A download or timer started before the click may have seen an older tag.
      if (checkRequest) await checkRequest;
      await check();
      while (state.phase === 'ready') {
        const version = state.version;
        if (!await confirmRestart(version)) return;
        // Do not install a different version under an earlier confirmation.
        if (checkRequest) await checkRequest;
        await check();
        if (readyFor(version)) {
          approvedVersion = version;
          send({ ...state, phase: 'installing' });
          requestRestart();
          return;
        }
      }
      await notifyResult(state.phase);
    } finally { confirming = false; }
  }
  function cancelRestart() {
    if (!approvedVersion) return;
    approvedVersion = null;
    send({ ...state, phase: 'ready' });
  }
  function installDownloaded() {
    if (!enabled || !approvedVersion || approvedVersion !== state.version) return;
    approvedVersion = null;
    autoUpdater.quitAndInstall(true, true);
  }
  return { check, activate, cancelRestart, installDownloaded, getState: () => state };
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
  if (program.phase === 'error' && program.version) {
    return { kind: 'important', label: '중요 업데이트', title: '최신 버전을 확인하지 못했습니다. 클릭하여 다시 확인하세요.', busy: false };
  }
  if (['downloading', 'ready', 'installing'].includes(program.phase)) {
    const percent = Math.min(100, Math.max(0, Math.floor(Number(program.percent) || 0)));
    const title = {
      downloading: `프로그램 다운로드 중 · ${percent}%`,
      ready: `${program.version ? '버전 ' + program.version + ' · ' : ''}작업을 저장한 뒤 프로그램을 업데이트하고 재시작합니다.`,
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
