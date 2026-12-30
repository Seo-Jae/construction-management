const path = require('node:path');
// The approved logo runs for 160 frames at 20 ms each.
const LOGO_CYCLE_MS = 3200;

// Keep the real window (including its Windows caption buttons) hidden until
// the first usable page. Never resize it to the size of the splash.
module.exports = function beginLaunch(preferences, reveal, BrowserWindow = require('electron').BrowserWindow) {
  let pending = true;
  let pageReady = false;
  let animationDone = false;
  let cycle;
  const splash = new BrowserWindow({
    width: 416, height: 234, center: true, frame: false, show: false,
    resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, focusable: false, backgroundColor: '#f8fafc',
    webPreferences: { ...preferences, partition: 'wooklim-splash', javascript: false },
  });
  splash.setMenu(null);
  // Load ERP in parallel. Neither a hot cache nor a slow first paint should
  // shorten the actual visible time. Keep recovery controls reachable on failure.
  const timeout = setTimeout(() => close(true), 15000);
  function close(show) {
    if (!pending) return;
    pending = false;
    clearTimeout(cycle);
    clearTimeout(timeout);
    if (!splash.isDestroyed()) splash.destroy();
    if (show) reveal();
  }
  function finish(show = true) {
    pageReady = true;
    if (!show || animationDone) close(show);
  }
  function endAnimation() {
    animationDone = true;
    if (pageReady) close(true);
  }
  splash.once('ready-to-show', () => {
    if (!pending || splash.isDestroyed()) return;
    splash.showInactive();
    cycle = setTimeout(endAnimation, LOGO_CYCLE_MS);
  });
  splash.once('closed', endAnimation);
  void splash.loadFile(path.join(__dirname, 'splash.html')).catch(endAnimation);
  return { finish, get pending() { return pending; } };
};
