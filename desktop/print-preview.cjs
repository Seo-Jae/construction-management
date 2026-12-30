const { BrowserWindow, WebContentsView, ipcMain, dialog } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { paperFromPage, printOptions, pageSettings } = require('./print-options.cjs');

module.exports = function createPrintPreview({ preferences, setTaskbarIdentity, smoke, downloads }) {
  const records = new Map();
  const previewUrl = pathToFileURL(path.join(__dirname, 'preview/index.html')).href;
  const owns = contents => [...records.values()].some(record => record.window.webContents === contents || record.view.webContents === contents);
  const publish = (record, value) => { if (!record.window.isDestroyed()) record.window.webContents.send('desktop-preview-state', value); };
  const describe = record => ({
    pageCount: record.pageCount, landscape: record.paper.landscape,
    paperSize: record.paper.label, options: record.options,
  });

  async function removeFile(record, file) {
    if (!file || !record.files.has(file)) return;
    try { await fs.unlink(file); record.files.delete(file); } catch { /* Retry on close if the PDF viewer still has it open. */ }
  }

  // A different URL prevents Chromium's viewer from reusing the old PDF.
  // Publish the bytes for saving only once that exact document is displayed.
  async function display(record, pdf) {
    const { window, view } = record;
    if (window.isDestroyed()) return;
    const file = path.join(record.directory, 'preview-' + (++record.number) + '.pdf');
    record.files.add(file);
    try {
      await fs.writeFile(file, pdf);
      if (window.isDestroyed()) return;
      await view.webContents.loadURL(pathToFileURL(file).href + '#toolbar=0');
      for (let attempt = 0; attempt < 200 && !window.isDestroyed(); attempt++) {
        const frame = view.webContents.mainFrame.frames.find(value => value.url.startsWith('chrome-extension:'));
        const size = frame && await frame.executeJavaScript(`(() => {
          const viewer = document.querySelector("pdf-viewer");
          const pageCount = viewer?.documentDimensions?.pageDimensions?.length;
          if (!pageCount) return null;
          const { width, height } = viewer.viewport.getPageInsetDimensions(0);
          return { pageCount, width, height };
        })()`).catch(() => null);
        if (window.isDestroyed()) return;
        if (size) {
          const previous = record.file;
          Object.assign(record, { pdf, file, paper: paperFromPage(size), pageCount: size.pageCount });
          await removeFile(record, previous);
          return;
        }
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      if (!window.isDestroyed()) throw new Error('PDF 페이지를 불러오지 못했습니다.');
    } finally {
      if (window.isDestroyed() || record.file !== file) await removeFile(record, file);
    }
  }

  async function changeLayout(record, settings) {
    const options = pageSettings(settings);
    const source = record.source;
    const unavailable = '원본 화면이 바뀌었습니다. 해당 문서에서 미리보기를 다시 열어 주세요.';
    if (!record.options || !source || source.isDestroyed()) throw new Error(unavailable);
    // Only allow the original ERP work area, not a different site, navigation,
    // popup, or an Excel editor that owns its own page layout.
    const ready = await source.executeJavaScript(`(() => {
      const target = window.__desktopPrintTarget;
      if (!target || !target.element.isConnected ||
          target.element.closest('main')?.dataset.view !== target.view ||
          target.element.dataset.erpPrintProject !== target.project ||
          target.element.querySelector('iframe[data-erp-workbook]') ||
          document.querySelector('[data-erp-print-dialog]') !== target.dialog) return false;
      document.documentElement.dataset.erpPrintSettings = JSON.stringify(${JSON.stringify(options)});
      return true;
    })()`);
    if (!ready) throw new Error(unavailable);
    let pdf;
    try {
      pdf = await source.printToPDF({ printBackground: true, preferCSSPageSize: true, pageSize: 'A4' });
    } finally {
      if (!source.isDestroyed()) await source.executeJavaScript('delete document.documentElement.dataset.erpPrintSettings').catch(() => {});
    }
    if (record.window.isDestroyed()) return;
    try {
      await display(record, pdf);
      record.options = options;
    } catch (error) {
      // If the viewer was replaced, never leave Save enabled for an older file.
      try { await display(record, record.pdf); }
      catch { record.pageCount = 0; }
      throw error;
    }
  }

  async function action(record, command, settings) {
    if (record.window.isDestroyed()) return;
    if (command === 'close') { record.window.close(); return; }
    if (!record.pdf || record.busy || !record.pageCount) return;
    record.busy = true;
    publish(record, { state: 'busy' });
    let message = '';
    let updated;
    try {
      if (command === 'layout') {
        await changeLayout(record, settings);
        updated = describe(record);
      } else if (command === 'save') {
        const completed = downloads.start(record.window);
        const answer = await dialog.showSaveDialog(record.window, { title: 'PDF 저장', defaultPath: `${record.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 100) || '욱림건설'}.pdf`, filters: [{ name: 'PDF 문서', extensions: ['pdf'] }] });
        if (!answer.canceled && answer.filePath) {
          await fs.writeFile(answer.filePath, record.pdf);
          completed(answer.filePath);
        }
      } else if (command === 'print') {
        const printers = await record.view.webContents.getPrintersAsync();
        const options = printOptions(settings, printers, record.pageCount, record.paper);
        await new Promise((resolve, reject) => record.view.webContents.print(options, (success, reason) => {
          if (success || /cancel/i.test(reason || '')) resolve();
          else reject(new Error(reason || '프린터를 확인해주세요.'));
        }));
        message = '선택한 프린터에 인쇄를 요청했습니다.';
      }
    } catch (error) {
      message = error.message;
    } finally {
      record.busy = false;
      publish(record, { state: record.pageCount ? 'ready' : 'error', message, ...updated });
    }
  }
  ipcMain.on('desktop-preview-action', (event, command, settings) => {
    const record = [...records.values()].find(value => value.window.webContents === event.sender);
    if (!record || event.senderFrame !== event.sender.mainFrame || event.senderFrame.url !== previewUrl || !['save', 'print', 'close', 'layout'].includes(command)) return;
    void action(record, command, settings);
  });
  async function open(contents) {
    if (!contents || contents.isDestroyed()) return;
    const forwarded = await contents.executeJavaScript(`(() => {
      const view = document.querySelector('main[data-view]')?.dataset.view;
      return (view === 'payment-claim' || view === 'labor-statement-settings') &&
        !window.dispatchEvent(new Event('erp-print-open-workbook', { cancelable: true }));
    })()`).catch(() => false);
    if (forwarded || contents.isDestroyed()) return;
    const existing = records.get(contents.id);
    if (existing) { if (!smoke) { existing.window.show(); existing.window.focus(); } return existing.ready; }
    const window = new BrowserWindow({ title: '인쇄 미리보기', width: 1180, height: 900, minWidth: 740, minHeight: 550, show: false, backgroundColor: '#e9edf3', icon: path.join(__dirname, 'assets/app.ico'), autoHideMenuBar: true, webPreferences: { ...preferences, preload: path.join(__dirname, 'preview/preload.cjs') } });
    setTaskbarIdentity(window);
    window.setMenu(null);
    const view = new WebContentsView({ webPreferences: { ...preferences, plugins: true } });
    window.contentView.addChildView(view);
    const record = { window, view, source: contents, files: new Set(), number: 0, pdf: null, busy: false, title: contents.getTitle() || '욱림건설', directory: null };
    const sourceId = contents.id;
    records.set(sourceId, record);
    const layout = () => {
      if (window.isDestroyed()) return;
      const [width, height] = window.getContentSize();
      view.setBounds({ x: 280, y: 72, width: Math.max(0, width - 280), height: Math.max(0, height - 72) });
    };
    layout(); window.on('resize', layout);
    for (const target of [window.webContents, view.webContents]) target.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown') return;
      const key = input.key.toLowerCase();
      if ((input.control || input.meta) && ['p', 's'].includes(key)) {
        event.preventDefault();
        window.webContents.send('desktop-preview-command', key === 'p' ? 'print' : 'save');
      }
    });
    const cleanup = async () => {
      if (!record.directory) return;
      await Promise.all([...record.files].map(file => removeFile(record, file)));
      await fs.rmdir(record.directory).catch(() => {});
    };
    window.on('closed', () => {
      records.delete(sourceId);
      if (record.options && !contents.isDestroyed()) {
        void contents.executeJavaScript('delete window.__desktopPrintTarget').catch(() => {});
      }
      if (!view.webContents.isDestroyed()) view.webContents.close();
      void cleanup();
    });
    record.ready = (async () => {
      try {
        await window.loadFile(path.join(__dirname, 'preview/index.html'));
        if (!smoke) window.show();
        // Keep the existing print CSS/events; let fonts and document images finish first.
        await contents.executeJavaScript(`Promise.race([
          Promise.all([document.fonts.ready, ...Array.from(document.images, image => image.decode().catch(() => {}))]).then(() => true),
          new Promise(resolve => setTimeout(resolve, 5000))
        ])`);
        const orientation = await contents.executeJavaScript(`(() => {
          const element = document.querySelector('main[data-view] [data-erp-print-mode]');
          if (element?.querySelector('iframe[data-erp-workbook]')) return null;
          const mode = element?.dataset.erpPrintMode;
          if (mode !== 'portrait' && mode !== 'landscape') return null;
          window.__desktopPrintTarget = { element, view:element.closest('main').dataset.view,
            project:element.dataset.erpPrintProject, dialog:document.querySelector('[data-erp-print-dialog]') };
          return mode;
        })()`);
        if (orientation) record.options = pageSettings({ orientation, paper: 'A4', margin: 10, scale: 100 });
        // Printing popups may call window.close in afterprint. Keep their renderer
        // alive until Chromium has returned the PDF, then honor the close request.
        await contents.executeJavaScript(`
          window.__desktopPrintClose = { original: window.close, requested: false };
          window.close = () => { window.__desktopPrintClose.requested = true; };
          true;
        `);
        let pdf;
        try {
          pdf = await contents.printToPDF({ printBackground: true, preferCSSPageSize: true, pageSize: 'A4' });
        } finally {
          if (!contents.isDestroyed()) void contents.executeJavaScript(`
            (() => {
              const state = window.__desktopPrintClose;
              window.close = state.original;
              delete window.__desktopPrintClose;
              if (state.requested) window.close();
            })();
            true;
          `).catch(() => {});
        }
        if (window.isDestroyed()) return record;
        record.directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wooklim-print-'));
        if (window.isDestroyed()) { await cleanup(); return record; }
        await display(record, pdf);
        if (window.isDestroyed()) return record;
        const printers = await view.webContents.getPrintersAsync().catch(() => []);
        publish(record, { state: 'ready', title: record.title, ...describe(record),
          printers: printers.map(({ name, displayName, isDefault }) => ({ name, displayName, isDefault })) });
        return record;
      } catch (error) {
        if (!window.isDestroyed()) window.webContents.send('desktop-preview-state', { state: 'error', title: '미리보기를 만들지 못했습니다. 창을 닫고 다시 시도해주세요.' });
        if (smoke) throw error;
        return record;
      }
    })();
    return record.ready;
  }
  return { open, owns, records, action };
};
