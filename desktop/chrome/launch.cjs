const path = require('node:path');
// The approved logo runs for 160 frames at 20 ms each.
const LOGO_CYCLE_MS = 3200;

// Keep the real window (including its Windows caption buttons) hidden until
// the first usable page. Never resize it to the size of the splash.
module.exports = function beginLaunch(preferences, reveal, BrowserWindow = require('electron').BrowserWindow) {
  let pending = true;
  let pageReady = false;
  let animationDone = false;
  let held = false;
  let loaded = false;
  let progress = null;
  let completeLogo;
  const logo = new Promise(resolve => { completeLogo = resolve; });
  let cycle;
  const splash = new BrowserWindow({
    width: 416, height: 234, center: true, frame: false, show: false,
    resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, focusable: false, backgroundColor: '#f8fafc',
    webPreferences: { ...preferences, partition: 'wooklim-splash', preload: path.join(__dirname, 'splash-preload.cjs') },
  });
  splash.setMenu(null);
  // Load ERP in parallel. Neither a hot cache nor a slow first paint should
  // shorten the actual visible time. Keep recovery controls reachable on failure.
  let timeout = setTimeout(() => close(true), 15000);
  // A slow installer download must not uncover an editable ERP underneath it.
  function hold() {
    held = true;
    clearTimeout(timeout);
  }
  function release() {
    if (!held || !pending) return;
    held = false;
    timeout = setTimeout(() => close(true), 15000);
    if (pageReady && animationDone) close(true);
  }
  function report(message, percent = null) {
    progress = { message, percent };
    if (pending && loaded && !splash.isDestroyed()) splash.webContents.send('launch-progress', progress);
  }
  splash.webContents?.once('did-finish-load', () => {
    loaded = true;
    if (progress) report(progress.message, progress.percent);
  });
  function close(show) {
    if (!pending) return;
    pending = false;
    clearTimeout(cycle);
    clearTimeout(paintTimeout);
    completeLogo();
    clearTimeout(timeout);
    if (!splash.isDestroyed()) splash.destroy();
    if (show) reveal();
  }
  function finish(show = true) {
    pageReady = true;
    if (!show || (!held && animationDone)) close(show);
  }
  function endAnimation() {
    animationDone = true;
    completeLogo();
    if (!held && pageReady) close(true);
  }
  const paintTimeout = setTimeout(endAnimation, 15000);
  splash.once('ready-to-show', () => {
    if (!pending || splash.isDestroyed()) return;
    clearTimeout(paintTimeout);
    splash.showInactive();
    cycle = setTimeout(endAnimation, LOGO_CYCLE_MS);
  });
  splash.once('closed', endAnimation);
  void splash.loadFile(path.join(__dirname, 'splash.html')).catch(endAnimation);
  return { finish, hold, release, report, logo, resetPage: () => { pageReady = false; }, get pending() { return pending; } };
};
