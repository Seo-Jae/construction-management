const { WebContentsView, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { pathToFileURL } = require('node:url');

const panelUrl = pathToFileURL(path.join(__dirname, 'index.html')).href;
const documents = new Set(['.xlsx', '.xls', '.csv', '.pdf', '.docx', '.pptx', '.hwp', '.hwpx', '.txt', '.png', '.jpg', '.jpeg', '.webp', '.zip']);

module.exports = function createDownloads({ preferences, main, focusTarget }) {
  let files = [];
  let sequence = 0;
  let active;
  let generation = 0;

  function close() {
    if (!active) return;
    const { owner, view, layout, restore, outside, ready } = active;
    active = null;
    owner.off('resize', layout);
    owner.off('closed', close);
    const focused = !view.webContents.isDestroyed() && view.webContents.isFocused();
    restore?.off('before-mouse-event', outside);
    if (ready && !owner.isDestroyed()) owner.contentView.removeChildView(view);
    if (!view.webContents.isDestroyed()) view.webContents.close();
    if (focused && !owner.isDestroyed() && restore && !restore.isDestroyed()) restore.focus();
  }

  function show(owner, manual) {
    if (!owner || owner.isDestroyed()) owner = main();
    if (!owner || owner.isDestroyed()) return;
    if (active?.owner === owner && manual && active.manual) return close();
    if (active?.owner !== owner) close();
    if (!active) {
      const view = new WebContentsView({ webPreferences: {
        ...preferences, preload: path.join(__dirname, 'preload.cjs'),
      } });
      const wc = view.webContents;
      const panel = { owner, view, restore: focusTarget(owner) };
      active = panel;
      panel.layout = () => {
        if (owner.isDestroyed() || active !== panel) return;
        const [w, h] = owner.getContentSize();
        const y = owner === main() ? 60 : Math.min(48, Math.max(0, h - 122));
        const width = Math.max(1, Math.min(438, w - 24));
        const rows = Math.max(1, Math.min(panel.rows.length, 5));
        view.setBounds({ x: Math.max(0, w - width - 12), y, width, height: Math.max(1, Math.min(h - y - 10, 44 + rows * 68)) });
      };
      panel.outside = (_, mouse) => {
        if (mouse.type === 'mouseDown' && active === panel && (owner !== main() || mouse.y > 54)) close();
      };
      panel.restore?.on('before-mouse-event', panel.outside);
      owner.on('resize', panel.layout);
      owner.once('closed', close);
      wc.setWindowOpenHandler(() => ({ action: 'deny' }));
      wc.on('will-navigate', event => event.preventDefault());
      // Only the packaged local panel can act on entries shown in this view.
      // Never accept a file path from an ERP page or a renderer.
      wc.ipc.on('download-command', async (event, action, id) => {
        if (active !== panel || event.senderFrame !== wc.mainFrame || event.senderFrame?.url !== panelUrl) return;
        if (action === 'close') return close();
        if (action === 'history') return show(owner, true);
        const entry = panel.rows.find(row => row.id === id);
        if (!entry || panel.busy) return;
        panel.busy = true;
        try {
          if (!(await fs.lstat(entry.file)).isFile() || active !== panel) throw new Error();
          if (action === 'folder') shell.showItemInFolder(entry.file);
          else if (action === 'open' && entry.openable) {
            if (await shell.openPath(entry.file)) throw new Error();
          } else return;
          if (active === panel) close();
        } catch {
          if (active === panel && !wc.isDestroyed()) wc.send('download-error', id);
        } finally { panel.busy = false; }
      });
      panel.render = () => {
        panel.layout();
        if (!panel.ready) return;
        wc.send('download-list', {
          rows: panel.rows.map(({ id, name, folder, openable }) => ({ id, name, folder, openable })),
          manual: panel.manual, total: files.length,
        });
      };
      void wc.loadURL(panelUrl).then(() => {
        if (active !== panel || owner.isDestroyed() || wc.isDestroyed()) return;
        panel.ready = true;
        owner.contentView.addChildView(view);
        panel.render();
      }).catch(() => { if (active === panel) close(); });
    }
    active.manual = manual || !!active.manual;
    active.rows = active.manual ? files.slice() : files.slice(0, 1);
    active.render();
  }

  function completed(owner, file) {
    if (!file || !path.isAbsolute(file)) return;
    const name = path.basename(file);
    const openable = documents.has(path.extname(name).toLowerCase());
    files = [{ id: ++sequence, file, name, folder: path.dirname(file), openable },
      ...files.filter(entry => entry.file !== file)].slice(0, 10);
    show(owner, false);
  }

  return {
    start(owner) {
      const current = generation;
      return file => { if (generation === current) completed(owner, file); };
    },
    toggle: owner => show(owner, true),
    dismiss(owner) {
      if (!active || active.owner !== owner) return false;
      close();
      return true;
    },
    owns: contents => active?.view.webContents === contents,
    reset() { generation++; files = []; close(); },
  };
};
