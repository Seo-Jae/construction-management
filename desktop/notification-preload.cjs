const { contextBridge, ipcRenderer } = require('electron');

// Older clients depend on detaching the bar at logout to clear download history.
// Only the main view with explicit login/workspace transitions opts in.
const supportsEntryBar = process.argv.includes('--wooklim-entry-bar');
if (supportsEntryBar) contextBridge.exposeInMainWorld('desktopEntryBar', true);

// No native action function is exposed to the page. Only a trusted click
// on a frame button can open the native menu or request update confirmation.
ipcRenderer.on('desktop-frame-zoom', (_event, factor) => {
  document.documentElement.style.setProperty('--desktop-zoom', String(factor));
});
window.addEventListener('resize', () => {
  if (document.documentElement.hasAttribute('data-desktop-frame')) ipcRenderer.send('desktop-frame-resize');
});
let updateKind = null;
let pressedUpdate;
ipcRenderer.on('desktop-frame-update', (_event, notice) => {
  updateKind = notice.busy ? null : notice.kind;
  const root = document.documentElement;
  root.dataset.screenUpdate = notice.kind;
  const button = document.querySelector('.erp-bar[data-window-bar] button[data-window-command="update"]');
  if (!button) return;
  button.title = notice.title;
  button.setAttribute('aria-disabled', String(!!notice.busy));
  button.style.setProperty('--update-progress', (notice.percent || 0) + '%');
});
window.addEventListener('wooklim-frame-change', () => {
  const root = document.documentElement;
  const bar = document.querySelector('.erp-bar[data-window-bar]');
  const active = Boolean(bar);
  root.toggleAttribute('data-desktop-frame', active);
  root.toggleAttribute('data-desktop-downloads', active);
  ipcRenderer.send('desktop-frame-mounted', active, bar?.dataset.windowBar === 'entry');
});
// DOMContentLoaded can precede session restoration. Wait until the ERP has
// committed actual content, including an account notice or a recovery screen.
if (supportsEntryBar) window.addEventListener('DOMContentLoaded', () => {
  const root = document.getElementById('root');
  if (!root) return;
  const ready = () => {
    if (root.querySelector(':scope > [data-brand-wait]') ||
        !root.querySelector(':scope > :not(.erp-bar, [hidden])')) return;
    observer.disconnect();
    ipcRenderer.send('desktop-startup-ready');
  };
  const observer = new MutationObserver(ready);
  observer.observe(root, { childList: true });
  ready();
}, { once: true });
// A press begun during a download or on a different notice must not request a restart.
function rememberUpdate(event) {
  if (!event.isTrusted) return;
  pressedUpdate = event.target?.closest?.('button[data-window-command="update"]') ? updateKind : undefined;
}
window.addEventListener('pointerdown', rememberUpdate, true);
window.addEventListener('keydown', event => {
  if (!event.repeat && ['Enter', ' '].includes(event.key)) rememberUpdate(event);
}, true);
window.addEventListener('click', event => {
  if (!event.isTrusted || !document.hasFocus()) return;
  const pressed = pressedUpdate;
  pressedUpdate = undefined;
  const button = event.target?.closest?.('.erp-bar[data-window-bar] button[data-window-command]');
  if (!button || button.getAttribute('aria-disabled') === 'true') return;
  const action = button.dataset.windowCommand;
  if (action === 'update') {
    if (updateKind && (pressed === undefined || pressed === updateKind)) ipcRenderer.send('desktop-frame-click', action, updateKind);
  } else if (['menu', 'recentDownloads'].includes(action)) ipcRenderer.send('desktop-frame-click', action);
}, true);

contextBridge.exposeInMainWorld('desktopPrint', { preview: () => ipcRenderer.send('desktop-print-preview') });
contextBridge.executeInMainWorld({ func: () => { window.print = () => window.desktopPrint.preview(); } });

contextBridge.exposeInMainWorld('desktopWorkbookClose', {
  subscribe: callback => {
    const listener = () => callback();
    ipcRenderer.on('desktop-workbook-close-request', listener);
    ipcRenderer.send('desktop-workbook-close-watch', true);
    return () => {
      ipcRenderer.removeListener('desktop-workbook-close-request', listener);
      ipcRenderer.send('desktop-workbook-close-watch', false);
    };
  },
  finish: () => ipcRenderer.send('desktop-workbook-close-finish'),
});

// Provide one clipboard snapshot during a user's paste gesture. The page cannot request a read.
let pasteSnapshot;
function collectPaste(event, includeText) {
  if (!event.isTrusted || !window.document.hasFocus() || !event.target?.closest?.('.lw-workspace')) return;
  const current = ipcRenderer.invoke('desktop-workbook-paste', includeText).catch(() => null);
  pasteSnapshot = current;
  setTimeout(() => { if (pasteSnapshot === current) pasteSnapshot = null; }, 0);
}
window.addEventListener('paste', event => {
  const target = event.target;
  if (target?.closest?.('.lw-grid-scroll,.sheet-scroll,[data-workbook-paste-capture]')) collectPaste(event, false);
}, true);
window.addEventListener('click', event => {
  if (event.target?.closest?.('[data-workbook-paste-trigger]')) collectPaste(event, true);
}, true);
window.addEventListener('keydown', event => {
  if (event.isComposing || event.keyCode === 229 || event.repeat) return;
  const target = event.target;
  if (target?.closest?.('[data-workbook-paste-dialog]')) {
    if (!event.ctrlKey && !event.metaKey && ((event.key === 'Enter' && target.tagName !== 'BUTTON') || event.code === 'KeyL')) collectPaste(event, true);
    return;
  }
  const menu = target?.closest?.('[data-workbook-paste-menu]');
  if (!menu || target.closest('input,textarea,select,[contenteditable]')) return;
  const key = /^Key[A-Z]$/.test(event.code) ? event.code.slice(3) : event.key.toUpperCase();
  const command = event.ctrlKey || event.metaKey;
  if (command ? key === 'V' && !event.altKey : /^[A-Z]$/.test(key) && menu.querySelector('[data-paste-key="'+key+'"]:not(:disabled)')) {
    collectPaste(event, true);
  }
}, true);
contextBridge.exposeInMainWorld('desktopWorkbookPaste', {
  take() {
    const snapshot = pasteSnapshot;
    pasteSnapshot = null;
    return snapshot;
  },
});

// Main validates the sender frame and origin of these bounded messages.
contextBridge.exposeInMainWorld('desktopNotifications', {
  show: value => ipcRenderer.send('desktop-notification-show', value),
  close: id => ipcRenderer.send('desktop-notification-close', id),
  subscribe: callback => ipcRenderer.on('desktop-notification-event', (_event, value) => callback(value)),
});
contextBridge.executeInMainWorld({ func: () => {
  const WebNotification = window.Notification;
  const notices = new Map();
  let sequence = 0;
  // Preserve the site's constructor / onclick / close contract with native delivery.
  class DesktopNotification extends EventTarget {
    static get permission() { return WebNotification.permission; }
    static requestPermission(callback) { return WebNotification.requestPermission(callback); }
    constructor(title, options = {}) {
      super();
      this.id = `${Date.now()}-${++sequence}`;
      this.title = String(title);
      this.body = String(options.body || '');
      this.tag = String(options.tag || '');
      this.onclick = null;
      this.onshow = null;
      this.onerror = null;
      this.onclose = null;
      notices.set(this.id, this);
      if (notices.size > 64) notices.delete(notices.keys().next().value);
      window.desktopNotifications.show({ id: this.id, title: this.title, body: this.body, tag: this.tag, silent: options.silent === true });
    }
    close() { window.desktopNotifications.close(this.id); }
  }
  window.desktopNotifications.subscribe(({ id, type }) => {
    if (!['show', 'click', 'close', 'error'].includes(type)) return;
    const notice = notices.get(id);
    if (!notice) return;
    const event = new Event(type);
    notice.dispatchEvent(event);
    if (typeof notice[`on${type}`] === 'function') notice[`on${type}`].call(notice, event);
    if (type === 'error') notices.delete(id);
  });
  window.Notification = DesktopNotification;
} });
