const path = require('node:path');
const { BrowserWindow } = require('electron');

// Keep the real window (including its Windows caption buttons) hidden until
// the first usable page. Never resize it to the size of the splash.
module.exports = function beginLaunch(preferences, reveal) {
  let splash;
  let pending = true;
  const delay = setTimeout(() => {
    splash = new BrowserWindow({
      width: 416, height: 234, center: true, frame: false, show: false,
      resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, focusable: false, backgroundColor: '#f8fafc',
      webPreferences: { ...preferences, partition: 'wooklim-splash', javascript: false },
    });
    splash.setMenu(null);
    splash.once('ready-to-show', () => {
      if (pending && !splash.isDestroyed()) splash.showInactive();
    });
    void splash.loadFile(path.join(__dirname, 'splash.html')).catch(() => {
      if (pending) finish();
    });
  }, 301);
  // If the renderer cannot boot, still make reload and the recovery menu accessible.
  const timeout = setTimeout(finish, 15000);
  function finish(show = true) {
    if (!pending) return;
    pending = false;
    clearTimeout(delay);
    clearTimeout(timeout);
    if (splash && !splash.isDestroyed()) splash.destroy();
    if (show) reveal();
  }
  return { finish, get pending() { return pending; } };
};
