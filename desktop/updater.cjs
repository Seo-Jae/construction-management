const { existsSync } = require('node:fs');
const semver = require('semver');

// The shell pins a numeric release on the official host. Neither the web page
// nor the latest-tag response can supply an arbitrary feed or installer URL.
const RELEASE_FILES = 'https://github.com/Seo-Jae/construction-management/releases/download';
module.exports = function createUpdater({ autoUpdater, enabled, publish, confirmRestart, requestRestart, notifyResult = async () => {}, latestVersion }) {
  let state = { phase: 'idle' };
  let checkRequest = null;
  let confirming = false;
  let approvedVersion = null;
  let onStartupProgress = null;
  let newest = null;
  const installed = autoUpdater.currentVersion.version;
  const send = value => { state = value; publish(state); onStartupProgress?.(state); };
  // Decide which version to stage before electron-updater touches the pending
  // directory. It verifies the SHA-512 and replaces its previous installer.
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.disableWebInstaller = true;
  autoUpdater.on('download-progress', info => {
    if (state.phase === 'downloading' && Number.isFinite(info.percent)) {
      send({ ...state, percent: Math.max(0, Math.min(100, Math.floor(info.percent))) });
    }
  });

  function remember(version) {
    if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version) ||
        !semver.valid(version) || semver.lt(version, installed) ||
        (newest && semver.lt(version, newest))) {
      throw new Error('Unexpected or outdated release metadata');
    }
    if (semver.gt(version, installed)) newest = version;
  }
  function readyFor(version) {
    return state.phase === 'ready' && state.version === version &&
      autoUpdater.installerPath && existsSync(autoUpdater.installerPath);
  }
  async function refresh() {
    const tag = await latestVersion();
    remember(tag);
    if (readyFor(tag)) return;
    if (tag === installed) {
      if (state.phase !== 'current') send({ phase: 'current' });
      return;
    }
    // Do not ask the provider to look up /latest again. Its cached answer
    // can lag the fresh probe by minutes just after publication.
    autoUpdater.setFeedURL({ provider: 'generic', url: `${RELEASE_FILES}/v${tag}/`, useMultipleRangeRequest: false });
    const result = await autoUpdater.checkForUpdates();
    const { version, files } = result?.updateInfo || {};
    if (!result?.isUpdateAvailable || version !== tag || files?.length !== 1 ||
        files[0].url !== `Wooklim-Setup-${tag}-x64.exe` || !files[0].sha512) {
      throw new Error('Latest installer is not available');
    }
    send({ phase: 'downloading', version, percent: 0 });
    const [file] = await autoUpdater.downloadUpdate(result.cancellationToken);
    if (!file || file !== autoUpdater.installerPath || !existsSync(file)) throw new Error('Missing installer');
    send({ phase: 'ready', version, percent: 100 });
  }
  function check() {
    if (!enabled) { send({ phase: 'development' }); return Promise.resolve(); }
    if (approvedVersion) return Promise.resolve();
    if (checkRequest) return checkRequest;
    checkRequest = Promise.resolve().then(refresh)
      .catch(() => send({ phase: 'error', version: newest }))
      .finally(() => { checkRequest = null; });
    return checkRequest;
  }

  function restart(version) {
    approvedVersion = version;
    send({ ...state, phase: 'installing' });
    requestRestart();
  }

  // Only the main process calls this, once, before the ERP page is accessible.
  // An expired startup check can still stage a download but cannot quit a live session.
  async function applyOnLaunch({ launch, reserve, stallMs = 30000 }) {
    if (!enabled || confirming || approvedVersion || !launch.pending) return false;
    confirming = true;
    let timer;
    let expired = false;
    let expire;
    const deadline = new Promise(resolve => { expire = resolve; });
    function heartbeat() {
      clearTimeout(timer);
      timer = setTimeout(() => { expired = true; expire(); }, stallMs);
    }
    onStartupProgress = ({ phase, percent }) => {
      heartbeat();
      if (phase === 'downloading') launch.report('중요 업데이트 다운로드 중', percent);
      if (phase === 'ready') launch.report('설치할 버전을 확인하고 있습니다');
    };
    try {
      heartbeat();
      await Promise.race([check(), deadline]);
      // Another release may have replaced the staged one during download.
      for (let attempt = 0; attempt < 3 && !expired && launch.pending && state.phase === 'ready'; attempt++) {
        const version = state.version;
        await Promise.race([launch.logo, deadline]);
        if (expired || !launch.pending) break;
        await Promise.race([check(), deadline]);
        if (expired || !launch.pending) break;
        if (!readyFor(version)) continue;
        // A cancelled Windows elevation must not create an infinite restart loop.
        if (!reserve(version)) {
          launch.report('설치가 완료되지 않았습니다. 상단에서 다시 시도해 주세요.');
          return false;
        }
        launch.report('중요 업데이트 적용 중 · Windows 승인을 기다립니다');
        restart(version);
        return true;
      }
      if (expired || state.phase === 'error') launch.report('업데이트를 다시 확인할 예정입니다');
      return false;
    } finally {
      clearTimeout(timer);
      onStartupProgress = null;
      confirming = false;
    }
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
          restart(version);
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
  return { check, applyOnLaunch, activate, cancelRestart, installDownloaded, getState: () => state };
};

// The main process keeps checking while the window is minimized or in the tray.
// The web check at startup is handled by loadedPage() after ERP navigation.
module.exports.watchUpdates = function watchUpdates({ mainWindow, webUpdater, programUpdater, initialCheck = true }) {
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
  if (initialCheck) checkProgram();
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
