const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { once } = require('node:events');
const { session, dialog, shell } = require('electron');

module.exports = async ({ app, mainWindow, chromeView, home, contents, pageView, tray, notifications, printPreviews, webUpdater, updater, publishUpdateState, applicationMenu }) => {
  const safetyLayout = process.argv.includes('--safety-layout') && new URL(home).hostname==='127.0.0.1';
  const timeout = setTimeout(() => { process.stderr.write('Desktop smoke test timed out\n'); app.exit(1); }, safetyLayout ? 120000 : 60000);
  const output = path.join(app.getPath('userData'), 'results');
  await fs.mkdir(output, { recursive: true });
  if (safetyLayout) {
    mainWindow.setSize(1366, 850);
    contents.setBackgroundThrottling(false);
    mainWindow.showInactive();
    await require('../../tests/safety/check.cjs')(contents);
    clearTimeout(timeout);
    app.quit();
    return;
  }
  // A locked or headless Windows desktop can suspend requestAnimationFrame
  // indefinitely. Never skip the PDF, geometry or functional assertions.
  async function capture(name, target, rect) {
    let timer;
    try {
      // Windows can acknowledge the restored viewport before Chromium has a
      // compositor surface. Keep the screenshot mandatory on a Viz error.
      const take = async () => {
        for (let attempt = 0; ; attempt++) {
          try { return await target.capturePage(rect); }
          catch (error) {
            if (!error.message.includes('UnknownVizError') || attempt >= 6) throw error;
            target.invalidate();
            await new Promise(resolve => setTimeout(resolve, 150));
          }
        }
      };
      const image = await Promise.race([
        take(),
        new Promise(resolve => { timer = setTimeout(() => resolve(null), 2500); }),
      ]);
      if (image && !image.isEmpty()) await fs.writeFile(path.join(output, name), image.toPNG());
      else process.stderr.write(name + ': display surface not available\n');
    } catch (error) {
      if (!error.message.includes('Current display surface not available for capture')) throw new Error(name + ': ' + error.message);
      process.stderr.write(name + ': display surface hidden\n');
    } finally {
      clearTimeout(timer);
    }
  }
  const waitFor = async check => {
    for (let i = 0; i < 100; i++) {
      const result = await check();
      if (result) return result;
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    assert.fail('Desktop check timed out: ' + check.toString());
  };
  const panelFor = async (owner, filename, count = 1) => {
    const view = await waitFor(() => owner.contentView.children.find(v => v.webContents?.getURL().endsWith('/downloads/index.html')));
    const wc = view.webContents;
    await waitFor(() => wc.executeJavaScript('document.querySelectorAll("article").length === ' + count));
    assert.equal(await wc.executeJavaScript('document.querySelector("b").textContent'), filename);
    assert.equal(await wc.executeJavaScript('document.querySelector("small").title'), output);
    assert.ok(view.getBounds().x + view.getBounds().width <= owner.getContentSize()[0]);
    assert.equal(await wc.executeJavaScript('document.body.scrollWidth <= innerWidth'), true);
    return wc;
  };
  const saveBlob = async (source, filename) => {
    const file = path.join(output, filename);
    const downloaded = new Promise((resolve, reject) => {
      session.defaultSession.once('will-download', (_, item) => {
        item.setSavePath(file);
        item.once('done', (_, state) => state === 'completed' ? resolve() : reject(new Error(state)));
      });
    });
    await source.executeJavaScript(`(() => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['wooklim-download-test'], { type: 'text/plain' }));
      a.download = 'download.txt'; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    })()`);
    await downloaded;
    assert.equal(await fs.readFile(file, 'utf8'), 'wooklim-download-test');
  };
  assert.equal(mainWindow.isMenuBarVisible(), false);
  assert.equal(chromeView.getBounds().height, 54, 'Recovery toolbar stays at caption height');
  assert.equal(await chromeView.webContents.executeJavaScript('document.querySelectorAll("button[data-action]").length'), 5);
  assert.equal(await contents.executeJavaScript('typeof window.desktopChrome'), 'undefined');
  // A BaseWindow's child surfaces are created when the window is first shown.
  mainWindow.showInactive();
  assert.equal(await chromeView.webContents.executeJavaScript('!document.querySelector(".wl-brand-wait")'), true);
  await fs.access(path.join(__dirname, '../chrome/splash.html'));
  await fs.access(path.join(__dirname, '../chrome/brand.gif'));
  let body = '';
  for (let attempt = 0; attempt < 100; attempt += 1) {
    body = await contents.executeJavaScript('document.getElementById("root")?.innerText || ""');
    if (body.includes('로그인')) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(body.includes('로그인'), 'Production login screen rendered');
  assert.ok(contents.getURL().startsWith(home));
  // SW_HIDE can consume the launcher's first ShowWindow call. Render the
  // active page before requesting pixels, not the detached recovery toolbar.
  mainWindow.show();
  contents.setBackgroundThrottling(false);
  await Promise.race([
    contents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))'),
    new Promise(resolve => setTimeout(resolve, 1000)),
  ]);
  const sharedBar = await contents.executeJavaScript('!!document.querySelector(".erp-entry-bar[data-window-bar]")');
  if (sharedBar) {
    await waitFor(() => pageView.getBounds().y === 0);
    assert.equal(mainWindow.contentView.children.includes(chromeView), false);
    assert.ok(await contents.executeJavaScript(`document.querySelectorAll('.erp-bar').length === 1 &&
      document.querySelector('.erp-entry-bar .erp-brand strong').textContent === '욱림건설 ERP' &&
      document.querySelector('.erp-entry-bar').getBoundingClientRect().height === 54 &&
      document.querySelector('.erp-signin').getBoundingClientRect().top === 54`));
    await capture('appbar.png', contents, { x: 0, y: 0, width: mainWindow.getContentSize()[0], height: 54 });
  }
  if (process.argv.includes('--signin-layout')) {
    await require('./signin-layout.cjs')({ mainWindow, pageView, contents, output });
    clearTimeout(timeout);
    app.quit();
    return;
  }
  // Simulate loss of the integrated bar to exercise the native recovery path.
  if (sharedBar) {
    await contents.executeJavaScript(`document.querySelector('.erp-entry-bar').remove();
      window.dispatchEvent(new Event('wooklim-frame-change'))`);
  }
  await waitFor(() => pageView.getBounds().y === 54);
  assert.equal(await contents.executeJavaScript('typeof window.require'), 'undefined');
  const prefs = contents.getLastWebPreferences();
  assert.equal(prefs.nodeIntegration, false);
  assert.equal(prefs.contextIsolation, true);
  assert.equal(prefs.sandbox, true);
  assert.equal(await contents.executeJavaScript('Notification.permission'), 'granted');
  assert.equal(await contents.executeJavaScript('Notification.requestPermission()'), 'granted');
  assert.notEqual(await chromeView.webContents.executeJavaScript('Notification.permission'), 'granted', 'Local shell is not granted web notification permission');
  assert.equal(tray.isDestroyed(), false);
  contents.setBackgroundThrottling(true);
  await contents.executeJavaScript('window.desktopRetainedDraft = "unsaved-draft"');
  assert.equal(webUpdater.getState().phase, 'current', 'Loaded page matches live deployment');
  await webUpdater.check();
  assert.equal(await contents.executeJavaScript('window.desktopRetainedDraft'), 'unsaved-draft', 'Update notification preserves the current page');
  const webActivate = webUpdater.activate;
  const programActivate = updater.activate;
  const programState = updater.getState;
  const webState = webUpdater.getState;
  let webClicks = 0;
  let programClicks = 0;
  webUpdater.activate = async () => { webClicks += 1; };
  updater.activate = async () => { programClicks += 1; };
  const setUpdates = (phase, web = 'available') => {
    updater.getState = () => ({ phase, percent: 52 });
    webUpdater.getState = () => ({ phase: web });
    publishUpdateState();
  };
  for (const [phase, label, color] of [['current', '일반 업데이트', 'rgb(23, 107, 193)'], ['ready', '중요 업데이트', 'rgb(199, 46, 56)']]) {
    setUpdates(phase);
    const bar = chromeView.webContents;
    await waitFor(() => bar.executeJavaScript(`document.getElementById('update-status').textContent === '${label}'`));
    await waitFor(async () => (await bar.executeJavaScript("getComputedStyle(document.getElementById('update-status')).backgroundColor")) === color);
    if (phase === 'ready') await capture('important-update.png', bar);
    await bar.executeJavaScript("document.getElementById('update-status').click()");
    await waitFor(() => phase === 'ready' ? programClicks === 1 : webClicks === 1);
  }
  assert.equal(webClicks, 1);
  assert.equal(programClicks, 1);
  applicationMenu.getMenuItemById('screen-update').click();
  assert.equal(webClicks, 2, 'More can independently activate a screen update');
  setUpdates('current');
  const programItem = applicationMenu.getMenuItemById('program-update');
  assert.equal(programItem.label, '프로그램 업데이트 확인 / 적용');
  programItem.click();
  assert.equal(programClicks, 2);
  // Exercise the real isolated preload and view bounds without using a saved login.
  const verifyFrame = async (enabled, scale) => {
    const before = [webClicks, programClicks];
    await contents.executeJavaScript(enabled
      ? `(() => {
          document.documentElement.style.zoom = '${scale}';
          const bar = document.createElement('header');
          bar.className = 'erp-bar'; bar.dataset.windowBar = '';
          const button = document.createElement('button');
          button.dataset.windowCommand = 'update';
          button.className = 'erp-screen-update';
          button.style.cssText = 'position:fixed;top:0;right:290px;width:96px;height:34px;z-index:99999;border:0';
          for (const [kind, text] of [['available', '일반 업데이트'], ['important', '중요 업데이트']]) {
            const label = document.createElement('span');
            label.dataset.updateLabel = kind;
            label.textContent = text;
            button.append(label);
          }
          const recent = document.createElement('button');
          recent.dataset.windowCommand = 'recentDownloads';
          recent.style.cssText = 'position:fixed;top:0;right:190px;width:38px;height:38px;z-index:99999';
          bar.append(recent);
          bar.append(button); document.body.append(bar);
          window.dispatchEvent(new Event('wooklim-frame-change'));
          button.click();
        })()`
      : `document.documentElement.style.zoom = '';
         document.querySelector('.erp-bar[data-window-bar]').remove();
         window.dispatchEvent(new Event('wooklim-frame-change'))`);
    for (let attempt = 0; attempt < 40; attempt++) {
      if (pageView.getBounds().y === (enabled ? 0 : 54)) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.equal(pageView.getBounds().y, enabled ? 0 : 54);
    assert.equal(pageView.getBounds().height, mainWindow.getContentSize()[1] - (enabled ? 0 : 54));
    // A hidden DOM header can still intercept a native click in the view below it.
    const children = mainWindow.contentView.children;
    assert.equal(children.includes(pageView), true);
    assert.equal(children.includes(chromeView), !enabled);
    assert.equal(children.length, enabled ? 1 : 2);
    if (!enabled) assert.equal(chromeView.getBounds().height, pageView.getBounds().y);
    assert.equal(mainWindow.isMaximized(), false);
    assert.deepEqual([webClicks, programClicks], before, 'Synthetic clicks cannot activate either update');
  };
  for (const scale of [0.9, 1, 0.9]) {
    await verifyFrame(true, scale);
    const clickNotice = async (events = ['mouseDown', 'mouseUp']) => {
      const x = await contents.executeJavaScript('Math.floor(document.querySelector("[data-window-command=update]").getBoundingClientRect().left + 10)');
      contents.focus();
      for (const type of events) contents.sendInputEvent({ type, x, y: 14, button: 'left', clickCount: 1 });
    };
    const previous = [webClicks, programClicks];
    setUpdates('downloading');
    await waitFor(() => contents.executeJavaScript('document.documentElement.dataset.screenUpdate === "important" && document.querySelector("[data-window-command=update]").title.includes("52%")'));
    await contents.executeJavaScript(`window.pressedBusy = false; window.releasedBusy = false;
      window.addEventListener('pointerdown', () => { window.pressedBusy = true; }, { once: true });
      window.addEventListener('click', () => { window.releasedBusy = true; }, { once: true });`);
    await clickNotice(['mouseDown']);
    await waitFor(() => contents.executeJavaScript('window.pressedBusy'));
    setUpdates('ready');
    await waitFor(() => contents.executeJavaScript('document.querySelector("[data-window-command=update]").title.includes("재시작")'));
    assert.equal(await contents.executeJavaScript(`(() => {
      const button = document.querySelector('[data-window-command=update]');
      const label = button.querySelector('[data-update-label=important]');
      return getComputedStyle(button).backgroundColor === 'rgb(199, 46, 56)' &&
        getComputedStyle(label).visibility === 'visible' && label.getBoundingClientRect().width > 0 &&
        getComputedStyle(button.querySelector('[data-update-label=available]')).visibility === 'hidden' &&
        button.getAttribute('aria-disabled') === 'false' && button.scrollWidth <= button.clientWidth;
    })()`), true, 'Important update is visible, enabled and unclipped at ' + scale);
    await clickNotice(['mouseUp']);
    await waitFor(() => contents.executeJavaScript('window.releasedBusy'));
    assert.deepEqual([webClicks, programClicks], previous, 'Downloading never starts either action');
    await clickNotice();
    await waitFor(() => programClicks === previous[1] + 1);
    assert.equal(webClicks, previous[0]);
    setUpdates('current');
    await waitFor(() => contents.executeJavaScript('document.documentElement.dataset.screenUpdate === "available"'));
    await clickNotice();
    await waitFor(() => webClicks === previous[0] + 1);
    assert.equal(programClicks, previous[1] + 1);
    assert.equal(await contents.executeJavaScript('window.desktopRetainedDraft'), 'unsaved-draft');
    const filename = '욱림건설 다운로드 확인 ' + scale + '.txt';
    await saveBlob(contents, filename);
    const panel = await panelFor(mainWindow, filename);
    assert.equal(await panel.executeJavaScript('document.querySelector("strong").innerText'), '다운로드 완료');
    if (scale === 1) await capture('download.png', panel);
    const command = scale === 1 ? 'showItemInFolder' : 'openPath';
    const native = shell[command];
    let opened;
    try {
      shell[command] = file => { opened = file; return ''; };
      await panel.executeJavaScript('document.querySelector(".' + (scale === 1 ? 'folder' : 'open') + '").click()');
      await waitFor(() => panel.isDestroyed());
      assert.equal(opened, path.join(output, filename));
    } finally { shell[command] = native; }
    const x = await contents.executeJavaScript('Math.floor(document.querySelector("[data-window-command=recentDownloads]").getBoundingClientRect().left + 12)');
    contents.focus();
    for (const type of ['mouseDown', 'mouseUp']) contents.sendInputEvent({ type, x, y: 14, button: 'left', clickCount: 1 });
    const history = await panelFor(mainWindow, filename);
    assert.equal(await history.executeJavaScript('document.querySelector("strong").innerText'), '최근 다운로드');
    await verifyFrame(false, scale);
    await waitFor(() => history.isDestroyed());
  }
  webUpdater.activate = webActivate;
  updater.activate = programActivate;
  updater.getState = programState;
  webUpdater.getState = webState;
  publishUpdateState();
  const pref = key => applicationMenu.getMenuItemById('messenger-' + key);
  assert.equal(pref('startup').enabled, false, 'Isolated test cannot change Windows startup');
  assert.equal(pref('background').checked, true);
  pref('enabled').click();
  assert.equal(pref('sound').enabled, false);
  assert.equal(await contents.executeJavaScript("new Promise(resolve => { const n = new Notification('비공개', {tag:'wooklim-messenger-muted', silent:true}); n.onclose=()=>resolve('muted');n.onshow=()=>resolve('shown');setTimeout(()=>resolve('timeout'),3000) })"), 'muted');
  pref('enabled').click();
  pref('sound').click();
  pref('preview').click();
  assert.equal(await contents.executeJavaScript("new Promise(resolve => { const n = new Notification('발신자', {body:'비공개 본문',tag:'wooklim-messenger-private'});n.onshow=()=>resolve('shown');setTimeout(()=>resolve('timeout'),8000) })"), 'shown');
  const hidden = [...notifications.values()].find(entry => entry.tag === 'wooklim-messenger-private').notice;
  assert.equal(hidden.title, '욱림건설 메신저');
  assert.equal(hidden.body, '새 메시지가 도착했습니다.');
  assert.equal(hidden.silent, true);
  hidden.close();
  pref('preview').click();
  pref('sound').click();
  process.stdout.write('Messenger preferences: muted, private banner and sound off passed\n');
  mainWindow.close();
  assert.equal(mainWindow.isDestroyed(), false, 'X preserves the running window');
  assert.equal(mainWindow.isVisible(), false, 'X hides to tray');
  assert.equal(await contents.executeJavaScript('window.desktopRetainedDraft'), 'unsaved-draft');
  assert.equal(await contents.executeJavaScript('document.visibilityState'), 'hidden');
  const checkNativeNotice = async target => {
    const result = await target.executeJavaScript(`new Promise(resolve => {
      const notice = new Notification('욱림건설 알림 확인', { body: 'Windows 알림 연결이 정상입니다.', tag: 'desktop-smoke', silent: true });
      window.smokeNotice = notice;
      notice.onclick = () => { window.desktopNoticeClicked = true; notice.close(); };
      notice.onshow = () => resolve('shown');
      notice.onerror = () => resolve('failed');
      setTimeout(() => resolve('no-event'), 8000);
    })`);
    assert.equal(result, 'shown', 'Windows native notification emits show');
    const entry = [...notifications.values()].find(value => value.contents === target && value.tag === 'desktop-smoke');
    assert.ok(entry, 'Native notification retained for later clicks');
    entry.notice.emit('click');
    for (let attempt = 0; attempt < 30; attempt += 1) {
      if (await target.executeJavaScript('window.desktopNoticeClicked === true')) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.fail('Native click did not reach the existing web callback');
  };
  // Local notifications only: no login, database writes, or message recipients.
  await checkNativeNotice(contents);
  for (let attempt = 0; attempt < 30 && !mainWindow.isVisible(); attempt += 1) await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(mainWindow.isVisible(), true, 'Notification click restores the hidden app');
  assert.equal(await contents.executeJavaScript('window.desktopNoticeClicked'), true);

  const workbookCreated = once(contents, 'did-create-window');
  await contents.executeJavaScript('Boolean(window.open("", "laborStatementSheet", "width=900,height=650"))');
  const [workbook] = await workbookCreated;
  await saveBlob(workbook.webContents, '별도 창.txt');
  await panelFor(workbook, '별도 창.txt');
  await workbook.webContents.executeJavaScript(`
    window.workbookCloseRequests = 0;
    window.workbookBeforeUnload = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', window.workbookBeforeUnload);
    window.stopCloseWatch = window.desktopWorkbookClose.subscribe(() => window.workbookCloseRequests++);
    true;
  `);
  for (let count = 1; count <= 2; count++) {
    workbook.close();
    for (let attempt = 0; attempt < 30; attempt++) {
      if (await workbook.webContents.executeJavaScript('window.workbookCloseRequests') === count) break;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.equal(await workbook.webContents.executeJavaScript('window.workbookCloseRequests'), count, 'Title-bar X requests the open workbook close flow again after cancellation');
    assert.equal(workbook.isDestroyed(), false);
  }
  await workbook.webContents.executeJavaScript(`
    window.addEventListener('wooklim-workbook-close', event => {
      event.preventDefault();
      window.workbookCloseRequests++;
    });
    window.stopCloseWatch();
  `);
  workbook.close();
  for (let attempt = 0; attempt < 30; attempt++) {
    if (await workbook.webContents.executeJavaScript('window.workbookCloseRequests') === 3) break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.equal(await workbook.webContents.executeJavaScript('window.workbookCloseRequests'), 3, 'Title-bar X reaches the mounted workbook without a preload subscription');
  const workbookClosed = once(workbook, 'closed');
  await workbook.webContents.executeJavaScript(`
    window.removeEventListener('beforeunload', window.workbookBeforeUnload);
    setTimeout(() => window.desktopWorkbookClose.finish(), 0);
  `);
  await workbookClosed;
  assert.equal(mainWindow.isDestroyed(), false, 'Closing the workbook leaves the main window running');
  assert.equal(await contents.executeJavaScript('window.desktopRetainedDraft'), 'unsaved-draft');

  mainWindow.hide();
  // Hidden WebContentsView has no native capture surface; DOM rendering is checked above.

  const childCreated = once(contents, 'did-create-window');
  await contents.executeJavaScript(`(() => {
    const popup = window.open('', 'desktopPrintSmoke', 'width=900,height=650');
    popup.document.write('<!doctype html><html lang="ko"><head><title>인쇄 확인</title><style>@page{size:A4 landscape;margin:10mm}body{font-family:sans-serif}td{border:1px solid #000;padding:10px}</style></head><body><h1>욱림건설 인쇄 확인</h1><table><tr><td>101동</td><td>작업중</td></tr></table></body></html>');
    popup.document.close();
  })()`);
  const [child] = await childCreated;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (await child.webContents.executeJavaScript('document.body?.innerText.includes("101동")')) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.equal(await child.webContents.executeJavaScript('Boolean(window.opener)'), true);
  assert.equal(await child.webContents.executeJavaScript('typeof window.require'), 'undefined');
  const pdf = await child.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
  assert.ok(pdf.subarray(0, 5).toString().startsWith('%PDF-'));
  await fs.writeFile(path.join(output, 'print.pdf'), pdf);
  await child.webContents.executeJavaScript('window.print()');
  for (let attempt = 0; attempt < 50 && !printPreviews.records.has(child.webContents.id); attempt += 1) await new Promise(resolve => setTimeout(resolve, 50));
  const preview = await printPreviews.records.get(child.webContents.id)?.ready;
  assert.ok(preview?.pdf?.subarray(0, 5).toString().startsWith('%PDF-'), 'Menu window.print opens PDF preview');
  assert.equal(await preview.window.webContents.executeJavaScript('document.querySelector("[data-action=save]").disabled'), false);
  assert.equal(preview.pageCount, 1);
  assert.deepEqual(preview.paper, { pageSize: 'A4', landscape: true, label: 'A4' }, 'Preserve the previewed sheet size and orientation');
  assert.equal(preview.view.getBounds().x, 280, 'Printer settings remain alongside the preview');
  preview.window.showInactive();
  let rendered = false;
  for (let attempt = 0; attempt < 100 && !rendered; attempt += 1) {
    const pdfFrame = preview.view.webContents.mainFrame.frames.find(frame => frame.url.startsWith('chrome-extension:'));
    if (pdfFrame) rendered = await pdfFrame.executeJavaScript('Boolean(document.querySelector("pdf-viewer")?.documentDimensions?.pageDimensions?.length)');
    if (!rendered) await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.ok(rendered, 'Built-in PDF viewer finishes rendering the document');
  await new Promise(resolve => setTimeout(resolve, 600));
  // Screenshots are optional artifacts; hidden/occluded Windows surfaces can be
  // unavailable even after the PDF DOM has rendered. Keep all print assertions.
  try {
    await fs.writeFile(path.join(output, 'preview.png'), (await preview.view.webContents.capturePage()).toPNG());
    await fs.writeFile(path.join(output, 'print-settings.png'), (await preview.window.webContents.capturePage()).toPNG());
  } catch (error) {
    if (!error.message.includes('Current display surface not available for capture')) throw error;
    process.stderr.write('Preview screenshot artifact unavailable: Windows display surface is hidden. PDF rendering and print assertions still run.\n');
  }
  const pdfFrame = preview.view.webContents.mainFrame.frames.find(frame => frame.url.startsWith('chrome-extension:'));
  assert.equal(await pdfFrame.executeJavaScript('document.querySelector("pdf-viewer").toolbarEnabled_'), false, 'PDF native print toolbar is hidden');
  const actualPrint = preview.view.webContents.print;
  const actualPrinters = preview.view.webContents.getPrintersAsync;
  let requestedPrint;
  try {
    // Verify dispatch without sending a real print job to the user's printer.
    preview.view.webContents.getPrintersAsync = async () => [{ name: 'smoke-printer' }];
    preview.view.webContents.print = (options, callback) => { requestedPrint = options; callback(true); };
    await preview.window.webContents.executeJavaScript(`
      document.getElementById('printer').replaceChildren(new Option('Test printer', 'smoke-printer'));
      document.getElementById('printer').disabled = false;
      document.getElementById('printer').dispatchEvent(new Event('change'));
      document.getElementById('copies').value = '2';
      document.getElementById('pages').value = '1';
      document.querySelector('[data-action=print]').click();
    `);
    for (let attempt = 0; attempt < 50 && !requestedPrint; attempt += 1) await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(requestedPrint?.silent, true, 'Printing does not reopen the Windows preview dialog');
    assert.equal(requestedPrint?.deviceName, 'smoke-printer');
    assert.equal(requestedPrint?.pageSize, 'A4');
    assert.equal(requestedPrint?.landscape, true);
    assert.equal(requestedPrint?.copies, 2);
    assert.deepEqual(requestedPrint?.pageRanges, [{ from: 0, to: 0 }]);
  } finally { preview.view.webContents.print = actualPrint; preview.view.webContents.getPrintersAsync = actualPrinters; }
  await child.webContents.executeJavaScript('document.body.textContent = "Changed after preview"');
  const saveDialog = dialog.showSaveDialog;
  const savedPreview = path.join(output, 'saved-preview.pdf');
  try {
    dialog.showSaveDialog = async () => ({ canceled: true });
    await printPreviews.action(preview, 'save');
    assert.equal(preview.window.contentView.children.length, 1);
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: savedPreview });
    await printPreviews.action(preview, 'save');
  } finally { dialog.showSaveDialog = saveDialog; }
  assert.deepEqual(await fs.readFile(savedPreview), preview.pdf, 'PDF save preserves exactly the previewed document');
  await panelFor(preview.window, 'saved-preview.pdf');
  assert.equal(preview.options, undefined, 'Dedicated documents retain control of their page size');
  preview.window.close();
  await waitFor(() => preview.window.isDestroyed());
  await child.webContents.executeJavaScript(`
    document.open();
    document.write('<!doctype html><html><head><style id="media"></style></head><body><main data-view="daily"><div data-erp-print-mode="portrait" data-erp-print-project="A">Printed daily roster</div></main></body></html>');
    document.close();
    window.onbeforeprint = () => {
      const layout = JSON.parse(document.documentElement.dataset.erpPrintSettings || '{}');
      document.querySelector('#media').textContent = '@page {size:' + (layout.paper || 'A4') + ' ' + (layout.orientation || 'portrait') + ';margin:8mm}';
    };
    true;
  `);
  const workspace = await printPreviews.open(child.webContents);
  assert.equal(workspace.paper.label, 'A4');
  assert.equal(workspace.paper.landscape, false);
  const layout = { paper: 'A3', orientation: 'landscape', margin: 8, scale: 95 };
  const originalFile = workspace.file;
  await printPreviews.action(workspace, 'layout', layout);
  assert.deepEqual(workspace.options, layout);
  assert.notEqual(workspace.file, originalFile);
  assert.equal(workspace.paper.label, 'A3');
  assert.equal(workspace.paper.landscape, true);
  assert.deepEqual(await fs.readFile(workspace.file), workspace.pdf);
  assert.equal(await child.webContents.executeJavaScript('document.documentElement.hasAttribute("data-erp-print-settings")'), false);
  const accepted = workspace.file;
  await child.webContents.executeJavaScript('document.querySelector("main").dataset.view = "other"');
  await printPreviews.action(workspace, 'layout', { ...layout, paper: 'A4' });
  assert.equal(workspace.file, accepted, 'Changing the source cannot substitute another report');
  workspace.window.close();
  await waitFor(() => workspace.window.isDestroyed());
  await child.loadURL(home);
  child.hide();
  await checkNativeNotice(child.webContents);
  assert.equal(child.isVisible(), true, 'Messenger popup is restored by its notification');
  await child.loadURL('about:blank');
  await child.webContents.executeJavaScript('document.open(); document.write("<!doctype html><body>Print popup auto-close regression</body>"); document.close(); window.onafterprint = () => { document.body.textContent = ""; window.close(); }; true');
  const closingId = child.webContents.id;
  await child.webContents.executeJavaScript('window.print()');
  for (let attempt = 0; attempt < 50 && !printPreviews.records.has(closingId); attempt += 1) await new Promise(resolve => setTimeout(resolve, 50));
  const closedSourcePreview = await printPreviews.records.get(closingId)?.ready;
  assert.ok(closedSourcePreview?.pdf?.length > 0, 'Preview retains PDF when afterprint closes the source popup');
  await fs.writeFile(path.join(output, 'auto-close.pdf'), closedSourcePreview.pdf);
  closedSourcePreview.window.close();
  if (!child.isDestroyed()) child.destroy();

  await chromeView.webContents.executeJavaScript('window.desktopChrome.action("print")');
  for (let attempt = 0; attempt < 50 && !printPreviews.records.has(contents.id); attempt += 1) await new Promise(resolve => setTimeout(resolve, 50));
  const toolbarPreview = await printPreviews.records.get(contents.id)?.ready;
  assert.ok(toolbarPreview?.pdf?.length > 0, 'Top toolbar opens preview for the work page');
  toolbarPreview.window.close();

  await saveBlob(contents, 'download.txt');
  const recent = await panelFor(mainWindow, 'download.txt');
  await recent.executeJavaScript('document.getElementById("history").click()');
  await panelFor(mainWindow, 'download.txt', 3);
  await recent.executeJavaScript('document.getElementById("close").click()');
  await waitFor(() => recent.isDestroyed());
  contents.sendInputEvent({ type: 'keyDown', keyCode: 'J', modifiers: ['control'] });
  const reopened = await panelFor(mainWindow, 'download.txt', 3);
  assert.equal(await reopened.executeJavaScript('document.querySelector("strong").innerText'), '최근 다운로드');
  contents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  await waitFor(() => reopened.isDestroyed());
  assert.equal(await contents.executeJavaScript('window.open("file:///C:/Windows/win.ini") === null'), true);
  const shellUrl = chromeView.webContents.getURL();
  const reloaded = once(contents, 'did-finish-load');
  await chromeView.webContents.executeJavaScript('window.desktopChrome.action("reload")');
  await reloaded;
  assert.equal(chromeView.webContents.getURL(), shellUrl, 'Reload targets the work page, not the title bar');
  assert.ok(contents.getURL().startsWith(home));
  await waitFor(() => pageView.getBounds().height === mainWindow.getContentSize()[1] - (sharedBar ? 0 : 54));
  app.once('quit', () => {
    clearTimeout(timeout);
    assert.equal(mainWindow.isDestroyed(), true, 'Explicit quit destroys the window');
    assert.equal(tray.isDestroyed(), true, 'Explicit quit removes the tray icon');
    process.stdout.write(JSON.stringify({ passed: true, checks: ['custom-appbar', 'isolated-toolbar', 'native-frame-handoff-90-100', 'toolbar-reload', 'toolbar-print-preview', 'production-login', 'sandbox', 'print-popup-opener', 'pdf-export', 'pdf-preview-render', 'preview-save-identical', 'print-popup-auto-close', 'blob-download', 'blocked-file-popup', 'automatic-trusted-notifications', 'close-hides-preserves-draft', 'workbook-title-bar-close', 'native-notification-show', 'popup-native-notification-show', 'notification-click-restores', 'explicit-quit'], artifacts: output }) + '\n');
  });
  app.quit();
};
