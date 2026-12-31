const { app, BaseWindow, BrowserWindow, WebContentsView, Menu, Tray, Notification, dialog, shell, session, screen, ipcMain, net, clipboard } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { appUrl, isAppUrl, isInternalPopup, externalUrl } = require('./security.cjs');
const createPrintPreview = require('./print-preview.cjs');
const createDownloads = require('./downloads/panel.cjs');
const attachWorkbookClose = require('./workbook-close.cjs');
const { readWorkbookClipboard } = require('./workbook-clipboard.cjs');
const createUpdater = require('./updater.cjs');
const { createSettings, delivery, labels } = require('./notification-settings.cjs');
const beginLaunch = require('./chrome/launch.cjs');
const { buildFingerprint, createWebUpdater } = require('./web-updater.cjs');

const smoke = process.argv.includes('--desktop-smoke-test');
const desktopAppId = `kr.co.wooklim.construction${smoke ? '.test' : app.isPackaged ? '' : '.development'}`;
// Test runs use their own profile and never reuse a person's saved login.
if (smoke) app.setPath('userData', path.join(os.tmpdir(), `wooklim-desktop-smoke-${process.pid}`));
app.setName(smoke ? '욱림건설 통합관리 테스트' : app.isPackaged ? '욱림건설 통합관리' : '욱림건설 통합관리 개발');
app.setAppUserModelId(desktopAppId);
app.enableSandbox();
const home = appUrl(app.isPackaged, process.env.WOOKLIM_DESKTOP_DEV_URL);
const preferences = { nodeIntegration: false, nodeIntegrationInWorker: false, contextIsolation: true, sandbox: true, webSecurity: true, webviewTag: false, allowRunningInsecureContent: false };
let mainWindow;
let launch;
let chromeView;
let pageView;
let applicationMenu;
let messenger;
let testNotice;
let settingsWarning = false;
let tray;
let quitting = false;
let printPreviews;
let updater;
let webUpdater;
let pendingUpdateInstall = false;
const notificationWindows = new Set();
const notifications = new Map();
const notificationPreload = path.join(__dirname, 'notification-preload.cjs');
const chromeUrl = pathToFileURL(path.join(__dirname, 'chrome/index.html')).href;
const CHROME_HEIGHT = 54;
let integrated = false;
const trustedMainPage = event => event.sender === pageView?.webContents &&
  event.senderFrame && event.senderFrame === event.sender.mainFrame && isAppUrl(event.senderFrame.url, home);
const PROGRAM_RELEASES = 'https://github.com/Seo-Jae/construction-management/releases/latest';
const ownerWindow = contents => contents === pageView?.webContents || contents === chromeView?.webContents ? mainWindow : BrowserWindow.fromWebContents(contents);
const pageContents = window => window === mainWindow ? pageView?.webContents : window?.webContents;
const downloads = createDownloads({ preferences, main: () => mainWindow, focusTarget: pageContents });
let externalPrompt = false;

function publishUpdateState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const programState = updater?.getState() || { phase: 'idle' };
  const programItem = applicationMenu?.getMenuItemById('program-update');
  if (programItem) {
    programItem.label = ({ checking: '프로그램 업데이트 확인 중', downloading: `프로그램 업데이트 다운로드 ${programState.percent || 0}%`, ready: '프로그램 업데이트 적용 (재시작)', installing: '프로그램 업데이트 적용 중' })[programState.phase] || '프로그램 업데이트 확인 / 적용';
    programItem.enabled = programState.phase !== 'installing';
  }
  const webPhase = webUpdater?.getState().phase || 'unknown';
  const screenItem = applicationMenu?.getMenuItemById('screen-update');
  if (screenItem) screenItem.label = webPhase === 'available' ? '새 화면 적용' : '화면 업데이트 확인';
  const notice = createUpdater.updateNotice(programState, webPhase);
  if (integrated && !pageView.webContents.isDestroyed()) {
    pageView.webContents.send('desktop-frame-update', notice);
  }
  chromeView.webContents.send('desktop-update-state', notice);
}

function activateUpdateNotice(expectedKind) {
  const notice = createUpdater.updateNotice(updater?.getState() || {}, webUpdater?.getState().phase);
  if (notice.busy || expectedKind !== notice.kind) return;
  void runAction(notice.kind === 'important' ? 'programUpdate' : 'update', mainWindow);
}

function setTaskbarIdentity(window) {
  if (process.platform !== 'win32') return;
  window.setAppDetails({
    appId: desktopAppId,
    appIconPath: app.isPackaged ? process.execPath : path.join(__dirname, 'assets/app.ico'),
    appIconIndex: 0,
    relaunchCommand: app.isPackaged ? `"${process.execPath}"` : `"${process.execPath}" "${__dirname}"`,
    relaunchDisplayName: app.getName(),
  });
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (launch?.pending) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  pageView?.webContents.focus();
}

function installTray() {
  tray = new Tray(path.join(__dirname, 'assets/app.ico'));
  tray.setToolTip('욱림건설 통합관리');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '욱림건설 통합관리 열기', click: showMainWindow },
    { type: 'separator' },
    { label: '완전히 종료', click: () => app.quit() },
  ]));
  tray.on('click', showMainWindow);
  tray.on('double-click', showMainWindow);
}

async function openExternal(value, parent) {
  const url = externalUrl(value);
  if (!url || externalPrompt || smoke) return;
  externalPrompt = true;
  try {
    const options = { type: 'question', title: '외부 링크', message: '기본 브라우저에서 링크를 여시겠습니까?', detail: url, buttons: ['열기', '취소'], defaultId: 1, cancelId: 1, noLink: true };
    const answer = parent && !parent.isDestroyed() ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options);
    if (answer.response === 0) await shell.openExternal(url);
  } finally { externalPrompt = false; }
}

function secureContents(contents) {
  contents.on('did-create-window', (window, details) => {
    setTaskbarIdentity(window);
    const childContents = window.webContents;
    notificationWindows.add(childContents);
    childContents.once('destroyed', () => notificationWindows.delete(childContents));
    if (contents === pageView?.webContents && details.frameName === 'laborStatementSheet' &&
        isAppUrl(contents.getURL(), home) && (details.url === 'about:blank' || details.url === '')) {
      attachWorkbookClose(window, home, () => quitting);
      window.once('closed', () => {
        const parent = mainWindow;
        if (quitting || !parent || parent.isDestroyed() || contents.isDestroyed()) return;
        if (!parent.isVisible() || parent.isMinimized()) return;
        parent.focus();
        contents.focus();
      });
    }
  });
  contents.on('did-start-navigation', (_event, _url, inPlace, isMainFrame) => {
    if (isMainFrame && !inPlace) clearNotifications(contents);
  });
  contents.once('destroyed', () => clearNotifications(contents));
  contents.on('will-attach-webview', event => event.preventDefault());
  const guard = (event, url) => {
    if (contents !== chromeView?.webContents && (isAppUrl(url, home) || (contents !== pageView?.webContents && isInternalPopup(url, home)))) return;
    event.preventDefault();
    void openExternal(url, ownerWindow(contents));
  };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', guard);
  contents.setWindowOpenHandler(({ url }) => {
    if (contents === chromeView?.webContents) return { action: 'deny' };
    if (isInternalPopup(url, home)) return {
      action: 'allow',
      overrideBrowserWindowOptions: { icon: path.join(__dirname, 'assets/app.ico'), show: !smoke, autoHideMenuBar: true, webPreferences: { ...preferences, preload: notificationPreload } },
    };
    void openExternal(url, ownerWindow(contents));
    return { action: 'deny' };
  });
  contents.on('will-prevent-unload', event => {
    // Electron only ignores beforeunload when this event is prevented.
    const window = ownerWindow(contents);
    if (!window || smoke) return;
    const answer = dialog.showMessageBoxSync(window, { type: 'question', message: '저장하지 않은 내용이 있을 수 있습니다. 이 화면을 나가시겠습니까?', buttons: ['계속 작업', '나가기'], defaultId: 0, cancelId: 0 });
    if (answer === 1) event.preventDefault();
    else {
      quitting = false;
      pendingUpdateInstall = false;
      updater?.cancelRestart();
    }
  });
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || downloads.owns(contents)) return;
    const key = input.key.toLowerCase();
    const control = input.control || input.meta;
    if (key === 'escape' && downloads.dismiss(ownerWindow(contents))) return event.preventDefault();
    if (control && key === 'j' && !input.alt && !input.shift) {
      event.preventDefault();
      downloads.toggle(ownerWindow(contents));
      return;
    }
    if (printPreviews?.owns(contents)) return;
    let action;
    if (key === 'f5' || (control && key === 'r')) action = control && key === 'f5' || input.shift ? 'forceReload' : 'reload';
    else if (control && key === 'p') action = 'print';
    else if (control && input.shift && key === 's') action = 'pdf';
    else if (key === 'f11') action = 'fullscreen';
    else if (control && ['+', '='].includes(key)) action = 'zoomIn';
    else if (control && key === '-') action = 'zoomOut';
    else if (control && key === '0') action = 'resetZoom';
    else if (contents === chromeView?.webContents && control && !input.alt && (!input.shift || key === 'z') && ['a', 'c', 'x', 'v', 'z', 'y'].includes(key)) action = ({ a: 'selectAll', c: 'copy', x: 'cut', v: 'paste', z: input.shift ? 'redo' : 'undo', y: 'redo' })[key];
    if (action) { event.preventDefault(); void runAction(action, ownerWindow(contents)); }
  });
}

function clearNotifications(contents) {
  for (const [key, entry] of notifications) {
    if (entry.contents === contents) { notifications.delete(key); entry.notice.close(); }
  }
}

function notificationHelp(message, detail) {
  if (smoke || !mainWindow || mainWindow.isDestroyed() || quitting) return;
  void dialog.showMessageBox(mainWindow, { type: 'info', title: '메신저 알림 설정', message, detail, buttons: ['확인'] });
}

function openNotificationSettings() {
  void shell.openExternal('ms-settings:notifications').catch(() =>
    notificationHelp('Windows 알림 설정을 열지 못했습니다.', 'Windows 설정 → 시스템 → 알림에서 확인해 주세요.'));
}

function testMessenger() {
  const plan = delivery({
    title: '욱림건설 ERP · 알림 테스트',
    body: '메신저 알림이 도착했습니다. 상단 더보기에서 알림 설정을 변경할 수 있습니다.',
    tag: 'wooklim-messenger-permission-test-desktop',
  }, messenger.get());
  if (plan.type === 'off') return notificationHelp('알림이 꺼져 있습니다.', '더보기 → 메신저 알림 설정에서 새 메시지 알림과 배너 또는 알림음을 켜 주세요.');
  if (plan.type === 'sound') return shell.beep();
  const failed = () => notificationHelp('Windows 알림을 표시하지 못했습니다.', '더보기 → 메신저 알림 설정 → Windows 알림 설정 열기에서 알림과 방해 금지를 확인해 주세요.');
  if (!Notification.isSupported()) return failed();
  try {
    testNotice?.close();
    const notice = new Notification({ ...plan.options, icon: path.join(__dirname, 'assets/app.png') });
    testNotice = notice;
    notice.once('click', showMainWindow);
    notice.once('failed', failed);
    notice.once('close', () => { if (testNotice === notice) testNotice = null; });
    notice.show();
  } catch { failed(); }
}

function installNotifications() {
  const trusted = event => event.senderFrame === event.sender.mainFrame &&
    isAppUrl(event.senderFrame.url, home) &&
    (event.sender === pageView?.webContents || notificationWindows.has(event.sender));
  ipcMain.on('desktop-notification-show', (event, value) => {
    if (!trusted(event) || !value || typeof value.id !== 'string' || value.id.length > 80 || typeof value.title !== 'string' || typeof value.body !== 'string') return;
    const contents = event.sender;
    const key = `${contents.id}:${value.id}`;
    const tag = typeof value.tag === 'string' ? value.tag.slice(0, 200) : '';
    const emit = type => { if (!contents.isDestroyed()) contents.send('desktop-notification-event', { id: value.id, type }); };
    for (const [oldKey, entry] of notifications) {
      if (oldKey === key || (tag && entry.contents === contents && entry.tag === tag)) {
        notifications.delete(oldKey); entry.notice.close();
      }
    }
    if (notifications.size >= 64) {
      const [oldKey, entry] = notifications.entries().next().value;
      notifications.delete(oldKey); entry.notice.close();
    }
    const failed = () => {
      notifications.delete(key);
      emit('error');
      if (tag.startsWith('wooklim-messenger-permission-test-') && !smoke) {
        void dialog.showMessageBox(ownerWindow(contents), { type: 'error', message: 'Windows 알림을 표시하지 못했습니다.', detail: 'Windows 설정 → 시스템 → 알림에서 욱림건설 통합관리의 알림과 방해 금지 설정을 확인해주세요.' });
      }
    };
    const plan = delivery({ ...value, tag }, messenger.get());
    if (plan.type !== 'banner') {
      if (plan.type === 'sound') shell.beep();
      if (tag.startsWith('wooklim-messenger-permission-test-')) {
        notificationHelp('Windows 알림 배너가 꺼져 있습니다.', '더보기 → 메신저 알림 설정에서 새 메시지 알림과 Windows 알림 배너를 켜 주세요.');
      }
      emit('close');
      return;
    }
    if (!Notification.isSupported()) { failed(); return; }
    try {
      const notice = new Notification({ ...plan.options, icon: path.join(__dirname, 'assets/app.png') });
      notifications.set(key, { contents, notice, tag });
      notice.on('show', () => emit('show'));
      notice.on('failed', failed);
      notice.on('close', () => emit('close'));
      notice.on('click', () => {
        if (contents.isDestroyed() || !isAppUrl(contents.getURL(), home)) return;
        if (contents === pageView?.webContents) showMainWindow();
        else {
          const window = ownerWindow(contents);
          if (window && !window.isDestroyed()) { if (window.isMinimized()) window.restore(); window.show(); window.focus(); }
        }
        emit('click');
      });
      notice.show();
    } catch { failed(); }
  });
  ipcMain.on('desktop-notification-close', (event, id) => {
    if (!trusted(event) || typeof id !== 'string') return;
    const key = `${event.sender.id}:${id}`;
    const entry = notifications.get(key);
    if (entry) { notifications.delete(key); entry.notice.close(); }
  });
}

function configureSession() {
  const approved = new Set();
  session.defaultSession.setPermissionCheckHandler((contents, permission, origin) =>
    Boolean(contents && isAppUrl(contents.getURL(), home) && isAppUrl(origin, home) && (['fullscreen', 'notifications'].includes(permission) || approved.has(permission))));
  session.defaultSession.setPermissionRequestHandler(async (contents, permission, callback, details) => {
    const labels = { notifications: '알림 표시', media: '카메라 / 마이크 사용', 'clipboard-read': '클립보드 읽기' };
    if (!contents || !isAppUrl(contents.getURL(), home) || !isAppUrl(details.requestingUrl || contents.getURL(), home)) return callback(false);
    if (['fullscreen', 'notifications', 'clipboard-sanitized-write'].includes(permission)) return callback(true);
    if (!labels[permission] || smoke) return callback(false);
    if (approved.has(permission)) return callback(true);
    const parent = ownerWindow(contents);
    if (!parent) return callback(false);
    const { response } = await dialog.showMessageBox(parent, { type: 'question', title: '사용 권한', message: `${labels[permission]}을 허용하시겠습니까?`, buttons: ['허용', '허용 안 함'], defaultId: 1, cancelId: 1 });
    if (response === 0) approved.add(permission);
    callback(response === 0);
  });
  session.defaultSession.on('will-download', (_, item, contents) => {
    if (!smoke) item.setSaveDialogOptions({ title: '파일 저장', defaultPath: path.join(app.getPath('downloads'), path.basename(item.getFilename())), properties: ['showOverwriteConfirmation'] });
    const parent = (contents && ownerWindow(contents)) || mainWindow;
    const completed = downloads.start(parent);
    item.once('done', (_, state) => {
      if (state === 'completed') return completed(item.getSavePath());
      if (state !== 'interrupted' || !parent || parent.isDestroyed()) return;
      void dialog.showMessageBox(parent, { type: 'error', message: '파일 다운로드를 완료하지 못했습니다.', detail: '연결을 확인한 후 다시 다운로드해주세요.' });
    });
  });
}

async function runAction(action, window = BaseWindow.getFocusedWindow() || mainWindow) {
  if (!window || window.isDestroyed()) return;
  const contents = pageContents(window);
  if (!contents || contents.isDestroyed()) return;
  if (action !== 'menu') contents.focus();
  switch (action) {
    case 'home': await pageView.webContents.loadURL(home).catch(() => {}); break;
    case 'reload':
      if (window === mainWindow && !isAppUrl(contents.getURL(), home)) await contents.loadURL(home).catch(() => {});
      else contents.reload();
      break;
    case 'forceReload': contents.reloadIgnoringCache(); break;
    case 'print': case 'pdf': await printPreviews.open(contents); break;
    case 'downloads': await shell.openPath(app.getPath('downloads')); break;
    case 'recentDownloads': downloads.toggle(window); break;
    case 'browser': await shell.openExternal(home); break;
    case 'zoomIn': contents.setZoomLevel(Math.min(5, contents.getZoomLevel() + 0.5)); break;
    case 'zoomOut': contents.setZoomLevel(Math.max(-5, contents.getZoomLevel() - 0.5)); break;
    case 'resetZoom': contents.setZoomLevel(0); break;
    case 'fullscreen': window.setFullScreen(!window.isFullScreen()); break;
    case 'undo': case 'redo': case 'cut': case 'copy': case 'paste': case 'selectAll': contents[action](); break;
    case 'devtools': if (!app.isPackaged) contents.toggleDevTools(); break;
    case 'quit': app.quit(); break;
    case 'update': await webUpdater?.activate(); break;
    case 'programUpdate': await updater?.activate(); break;
    case 'menu':
      syncMessengerMenu();
      applicationMenu.popup({ window, x: Math.max(0, window.getContentBounds().width - 390), y: CHROME_HEIGHT - 4 });
      break;
    case 'about': await dialog.showMessageBox(window, { type: 'info', icon: path.join(__dirname, 'assets/app.png'), title: '프로그램 정보', message: '욱림건설 통합관리 ' + app.getVersion(), detail: messenger.get().background ? '닫기(X)를 누르면 트레이로 숨겨집니다.\n완전히 종료하려면 트레이 메뉴에서 선택해 주세요.' : '닫기(X)를 누르면 종료 여부를 확인합니다.' }); break;
  }
}

function syncMessengerMenu() {
  const state = { ...messenger.get(), startup: messenger.startup() };
  for (const key of Object.keys(labels)) {
    const option = applicationMenu.getMenuItemById('messenger-' + key);
    option.checked = state[key] === true;
    option.enabled = state[key] !== null && (
      key === 'preview' ? state.enabled && state.banner :
      key === 'sound' || key === 'banner' ? state.enabled : true
    );
  }
}

function installMenu() {
  const item = (label, action, accelerator) => ({ label, ...(accelerator ? { accelerator } : {}), click: () => void runAction(action) });
  const option = key => ({
    id: 'messenger-' + key, type: 'checkbox', label: labels[key],
    click: control => {
      messenger.change(key, control.checked);
      syncMessengerMenu();
    },
  });
  applicationMenu = Menu.buildFromTemplate([
    item('처음 화면', 'home'), item('새로고침', 'reload', 'F5'),
    { ...item('화면 업데이트 확인', 'update'), id: 'screen-update' },
    { label: '메신저 알림 설정', submenu: [
      option('enabled'), option('sound'), option('banner'), option('preview'),
      { type: 'separator' }, option('startup'), option('background'),
      { type: 'separator' }, { label: '알림 테스트', id: 'messenger-test', click: testMessenger },
      { label: 'Windows 알림 설정 열기', click: openNotificationSettings },
    ] },
    { type: 'separator' },
    item('인쇄', 'print', 'Ctrl+P'), item('PDF로 저장', 'pdf', 'Ctrl+Shift+S'),
    item('최근 다운로드', 'recentDownloads', 'Ctrl+J'), item('다운로드 폴더 열기', 'downloads'),
    { type: 'separator' },
    { label: '보기', submenu: [item('확대', 'zoomIn', 'Ctrl+='), item('축소', 'zoomOut', 'Ctrl+-'), item('원래 크기', 'resetZoom', 'Ctrl+0'), item('전체 화면', 'fullscreen', 'F11'), item('강력 새로고침', 'forceReload', 'Ctrl+F5')] },
    { label: '편집', submenu: [item('실행 취소', 'undo', 'Ctrl+Z'), item('다시 실행', 'redo', 'Ctrl+Y'), item('잘라내기', 'cut', 'Ctrl+X'), item('복사', 'copy', 'Ctrl+C'), item('붙여넣기', 'paste', 'Ctrl+V'), item('전체 선택', 'selectAll', 'Ctrl+A')] },
    { type: 'separator' }, item('웹 브라우저로 열기', 'browser'), { ...item('프로그램 업데이트 확인 / 적용', 'programUpdate'), id: 'program-update' }, item('프로그램 정보', 'about'),
    ...(!app.isPackaged ? [item('개발자 도구', 'devtools')] : []),
    { type: 'separator' }, item('완전히 종료', 'quit'),
  ]);
  syncMessengerMenu();
  Menu.setApplicationMenu(null);
  ipcMain.on('desktop-print-preview', event => {
    if (event.senderFrame !== event.sender.mainFrame) return;
    const allowed = (event.sender === pageView?.webContents && isAppUrl(event.senderFrame.url, home)) ||
      (notificationWindows.has(event.sender) && isInternalPopup(event.senderFrame.url, home));
    if (allowed) void printPreviews.open(event.sender);
  });
  ipcMain.on('desktop-chrome-action', (event, action, expectedKind) => {
    // Only the local title bar's top frame can request these bounded actions.
    if (!mainWindow || mainWindow.isDestroyed() || integrated || event.sender !== chromeView?.webContents || event.senderFrame !== chromeView.webContents.mainFrame || event.senderFrame.url !== chromeUrl) return;
    if (!['reload', 'print', 'pdf', 'menu', 'update'].includes(action)) return;
    if (action === 'update') return activateUpdateNotice(expectedKind);
    void runAction(action, mainWindow);
  });
}

async function createMainWindow() {
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  mainWindow = new BaseWindow({ title: '욱림건설 통합관리', width: Math.min(1600, workArea.width), height: Math.min(1000, workArea.height), minWidth: 900, minHeight: 600, show: false,
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#132f49', symbolColor: '#dbe9f8', height: CHROME_HEIGHT - 1 },
    backgroundColor: '#101e33', icon: path.join(__dirname, 'assets/app.ico'),
  });
  mainWindow.setMenu(null);
  setTaskbarIdentity(mainWindow);
  chromeView = new WebContentsView({ webPreferences: { ...preferences, preload: path.join(__dirname, 'chrome/preload.cjs') } });
  pageView = new WebContentsView({ webPreferences: {
    ...preferences, preload: notificationPreload, additionalArguments: ['--wooklim-entry-bar'],
  } });
  mainWindow.contentView.addChildView(pageView);
  mainWindow.contentView.addChildView(chromeView);
  let frameMode = '';
  const layout = () => {
    if (mainWindow.isDestroyed()) return;
    const [width, height] = mainWindow.getContentSize();
    const y = integrated ? 0 : CHROME_HEIGHT;
    pageView.setBounds({ x: 0, y, width, height: Math.max(0, height - y) });
    if (!integrated) chromeView.setBounds({ x: 0, y: 0, width, height: CHROME_HEIGHT });
  };
  const syncZoom = () => {
    if (integrated && !pageView.webContents.isDestroyed()) {
      pageView.webContents.send('desktop-frame-zoom', pageView.webContents.getZoomFactor());
    }
  };
  // Login and the workspace share the ERP bar. Keep local chrome for recovery.
  const setIntegrated = (value, mode = '') => {
    if (mainWindow.isDestroyed() || pageView.webContents.isDestroyed()) return;
    if (value !== integrated || mode !== frameMode) downloads.reset();
    frameMode = mode;
    if (integrated === value) {
      if (value) publishUpdateState();
      return;
    }
    integrated = value;
    // A covered local title bar can still claim native drag hits. Detach it
    // synchronously before placing the ERP controls at the top of the window.
    if (integrated) mainWindow.contentView.removeChildView(chromeView);
    layout();
    if (!integrated) mainWindow.contentView.addChildView(chromeView);
    if (integrated) {
      syncZoom();
      publishUpdateState();
    }
  };
  ipcMain.on('desktop-frame-mounted', (event, enabled, entry) => {
    if (trustedMainPage(event) && typeof enabled === 'boolean') {
      setIntegrated(enabled, enabled ? (entry === true ? 'entry' : 'workspace') : '');
    }
  });
  ipcMain.on('desktop-startup-ready', event => {
    if (trustedMainPage(event)) launch?.finish();
  });
  ipcMain.on('desktop-frame-click', (event, command, expectedKind) => {
    if (integrated && trustedMainPage(event) && ['menu', 'update', 'recentDownloads'].includes(command)) {
      if (command === 'update') return activateUpdateNotice(expectedKind);
      void runAction(command, mainWindow);
    }
  });
  pageView.webContents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) setIntegrated(false);
  });
  pageView.webContents.on('render-process-gone', () => setIntegrated(false));
  mainWindow.on('resize', layout);
  ipcMain.on('desktop-frame-resize', event => { if (trustedMainPage(event)) syncZoom(); });
  layout();
  mainWindow.on('close', event => {
    if (!quitting && tray && !tray.isDestroyed()) {
      event.preventDefault();
      if (messenger.get().background) mainWindow.hide();
      else setImmediate(() => { if (!quitting) app.quit(); });
      return;
    }
  });
  mainWindow.on('closed', () => {
    launch?.finish(false);
    for (const view of [chromeView, pageView]) {
      if (!view.webContents.isDestroyed()) view.webContents.close();
    }
  });
  const publishState = state => { if (!mainWindow.isDestroyed()) chromeView.webContents.send('desktop-chrome-state', state); };
  pageView.webContents.on('did-start-loading', () => publishState('loading'));
  pageView.webContents.on('did-stop-loading', () => publishState(isAppUrl(pageView.webContents.getURL(), home) ? 'ready' : 'offline'));
  if (!smoke) {
    pageView.webContents.on('did-finish-load', () => {
      if (!isAppUrl(pageView.webContents.getURL(), home)) launch?.finish();
    });
    pageView.webContents.on('did-fail-load', (_, code, _description, url, isMainFrame) => {
      if (isMainFrame && code !== -3 && isAppUrl(url, home)) void pageView.webContents.loadFile(path.join(__dirname, 'offline.html'));
    });
    pageView.webContents.on('render-process-gone', () => { if (!mainWindow.isDestroyed()) void pageView.webContents.loadFile(path.join(__dirname, 'offline.html')); });
  }
  if (!smoke) {
    const modePath = path.join(app.getPath('userData'), 'window-mode');
    let maximized = false;
    try { maximized = fs.readFileSync(modePath, 'utf8') === 'maximized'; }
    catch (err) { if (err.code !== 'ENOENT') console.warn('창 상태를 불러오지 못했습니다.', err.code); }
    mainWindow.on('maximize', () => { maximized = true; });
    mainWindow.on('unmaximize', () => { maximized = false; });
    mainWindow.on('close', () => {
      if (!quitting) return;
      try { fs.writeFileSync(modePath, maximized ? 'maximized' : 'normal'); }
      catch (err) { console.warn('창 상태를 저장하지 못했습니다.', err.code); }
    });
    launch = beginLaunch(preferences, () => {
      if (mainWindow.isDestroyed() || quitting) return;
      if (maximized) mainWindow.maximize();
      showMainWindow();
      messenger.firstShow(testMessenger);
      if (settingsWarning) showSettingsWarning();
    });
    if (app.isPackaged) launch.hold();
  }
  await chromeView.webContents.loadFile(path.join(__dirname, 'chrome/index.html'));
}

function showSettingsWarning() {
  settingsWarning = !mainWindow?.isVisible();
  if (!settingsWarning) notificationHelp('메신저 설정을 확인해 주세요.', '일부 설정을 적용하지 못했습니다. 상단 더보기 → 메신저 알림 설정에서 확인해 주세요.');
}

if (!smoke && !app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', showMainWindow);
  app.on('before-quit', event => {
    if (!quitting && mainWindow && !mainWindow.isDestroyed()) {
      if (!smoke) {
        const answer = dialog.showMessageBoxSync(mainWindow, { type: 'question', message: '프로그램을 완전히 종료하시겠습니까?', detail: '저장하지 않은 내용은 사라지며 메신저 알림 수신도 종료됩니다.', buttons: ['취소', '종료'], defaultId: 0, cancelId: 0, noLink: true });
        if (answer !== 1) { event.preventDefault(); return; }
      }
      quitting = true;
    }
  });
  app.on('will-quit', () => {
    tray?.destroy();
    if (pendingUpdateInstall) updater?.installDownloaded();
  });
  app.on('web-contents-created', (_, contents) => secureContents(contents));
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(async () => {
    const installed = app.isPackaged && !smoke && process.platform === 'win32' && !process.argv.some(arg => /^--user-data-dir(?:=|$)/i.test(arg));
    messenger = createSettings({
      profile: app.getPath('userData'),
      defaults: installed ? path.join(process.resourcesPath, 'notification-defaults.txt') : null,
      login: {
        read: () => installed ? app.getLoginItemSettings().openAtLogin : null,
        set: openAtLogin => { if (installed) app.setLoginItemSettings({ openAtLogin }); },
      },
      warn: error => {
        console.warn('메신저 설정 확인 필요', error.code || error.message);
        showSettingsWarning();
      },
    });
    configureSession();
    printPreviews = createPrintPreview({ preferences, setTaskbarIdentity, smoke, downloads });
    installNotifications();
    ipcMain.handle('desktop-workbook-paste', (event, includeText) => {
      const frame = event.senderFrame;
      const workPage = event.sender === pageView?.webContents || notificationWindows.has(event.sender);
      const trusted = workPage && frame && frame === event.sender.mainFrame &&
        frame.origin === new URL(home).origin && event.sender.isFocused();
      return trusted && typeof includeText === 'boolean'
        ? readWorkbookClipboard(clipboard, includeText)
        : null;
    });
    installMenu();
    installTray();
    await createMainWindow();
    const autoPatch = app.isPackaged && !smoke;
    const attemptFile = path.join(app.getPath('userData'), 'pending-startup-version');
    const screenFile = path.join(app.getPath('userData'), 'loaded-screen-version');
    function savedValue(file) {
      try { return fs.readFileSync(file, 'utf8'); } catch { return ''; }
    }
    function remember(file, value) {
      try { fs.writeFileSync(file, value, 'utf8'); return true; }
      catch (error) { console.warn('업데이트 상태를 기록하지 못했습니다.', error.code); return false; }
    }
    function reserve(version) {
      if (quitting || mainWindow.isDestroyed() || mainWindow.isVisible()) return false;
      if (savedValue(attemptFile) === version) return false;
      return remember(attemptFile, version);
    }
    updater = createUpdater({
      autoUpdater: require('electron-updater').autoUpdater,
      enabled: autoPatch,
      publish: publishUpdateState,
      latestVersion: async () => {
        // A shared cache can return the previous release even with no-store.
        const response = await net.fetch(`${PROGRAM_RELEASES}?desktop_check=${Date.now()}`, {
          headers: { Accept: 'application/json' }, credentials: 'omit',
          cache: 'no-store', signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) return null;
        return (await response.json()).tag_name?.replace(/^v/, '');
      },
      confirmRestart: async version => {
        const answer = await dialog.showMessageBox(mainWindow, { type: 'question', title: '프로그램 업데이트',
          message: `${version} 버전으로 지금 업데이트하시겠습니까?`,
          detail: `현재 버전 ${app.getVersion()} → 설치할 버전 ${version}\n\n작성 중인 내용을 저장한 후 진행해 주세요. Windows에서 관리자 권한 확인이 나타나면 승인해 주세요. 설치가 끝나면 프로그램이 다시 열립니다.`,
          buttons: ['재시작하여 업데이트', '나중에'], defaultId: 1, cancelId: 1, noLink: true });
        return answer.response === 0;
      },
      notifyResult: async phase => {
        if (phase === 'error') {
          const { response } = await dialog.showMessageBox(mainWindow, {
            type: 'warning', title: '프로그램 업데이트', message: '업데이트를 확인하거나 내려받지 못했습니다.',
            detail: '잠시 후 다시 시도하거나 공식 배포 페이지에서 설치 파일을 받을 수 있습니다.',
            buttons: ['닫기', '설치 파일 보기'], defaultId: 0, cancelId: 0, noLink: true,
          });
          if (response === 1) await shell.openExternal(PROGRAM_RELEASES);
        } else {
          await dialog.showMessageBox(mainWindow, {
            type: 'info', title: '프로그램 업데이트',
            message: phase === 'current' ? `현재 최신 프로그램입니다. (${app.getVersion()})` : '설치된 Windows 앱에서 프로그램 업데이트를 사용할 수 있습니다.',
            buttons: ['확인'], noLink: true,
          });
        }
      },
      requestRestart: () => {
        pendingUpdateInstall = true;
        quitting = true;
        if (launch?.pending) setTimeout(() => app.quit(), 650);
        else app.quit();
      },
    });
    const readLatest = async () => {
      const url = new URL(home);
      url.searchParams.set('_desktop_version_check', String(Date.now()));
      const response = await net.fetch(url.href, { cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error('Deployment check failed');
      return buildFingerprint(await response.text(), home);
    };
    webUpdater = createWebUpdater({
      readLoaded: async () => {
        if (!isAppUrl(pageView.webContents.getURL(), home)) throw new Error('Application page is not loaded');
        const head = await pageView.webContents.executeJavaScript('document.head.innerHTML');
        return buildFingerprint(head, home);
      },
      readLatest,
      saveLoaded: version => { if (autoPatch && savedValue(screenFile) !== version) remember(screenFile, version); },
      publish: publishUpdateState,
      confirmReload: async () => {
        const answer = await dialog.showMessageBox(mainWindow, { type: 'question', title: '화면 업데이트',
          message: '새로고침하여 최신 화면으로 업데이트하시겠습니까?',
          detail: '작성 중인 내용을 먼저 저장해주세요. 적용하면 화면이 새로고침되며 저장하지 않은 내용은 사라질 수 있습니다.',
          buttons: ['확인', '취소'], defaultId: 1, cancelId: 1, noLink: true });
        return answer.response === 0;
      },
      reload: () => { if (!pageView.webContents.isDestroyed()) pageView.webContents.reloadIgnoringCache(); },
    });
    if (autoPatch) {
      if (savedValue(attemptFile) === app.getVersion() || process.argv.includes('--updated')) {
        remember(attemptFile, '');
        launch.report('중요 업데이트 완료 · ' + app.getVersion(), 100);
      }
      const latest = readLatest().catch(() => null);
      if (await updater.applyOnLaunch({ launch, reserve })) return;
      if (quitting || mainWindow.isDestroyed()) return;
      // If navigation stalls, stop the outstanding load before revealing recovery
      // controls. The regular 30s checks never trigger an automatic installation.
      const contents = pageView.webContents;
      const controller = new AbortController();
      let watchdog;
      const timeout = new Promise(resolve => {
        watchdog = setTimeout(() => {
          controller.abort();
          if (!contents.isDestroyed() && contents.isLoadingMainFrame()) {
            contents.stop();
            void contents.loadFile(path.join(__dirname, 'offline.html'));
          }
          resolve();
        }, 30000);
      });
      try {
        await Promise.race([timeout, webUpdater.loadOnLaunch({
          contents, home, launch, previous: savedValue(screenFile), latest, signal: controller.signal,
        })]);
      } finally {
        clearTimeout(watchdog);
        launch.release();
      }
    } else {
      await pageView.webContents.loadURL(home).catch(error => { if (smoke) throw error; });
      await webUpdater.loadedPage();
    }
    if (quitting || mainWindow.isDestroyed()) return;
    pageView.webContents.on('did-finish-load', () => void webUpdater.loadedPage());
    if (!smoke) createUpdater.watchUpdates({ mainWindow, webUpdater, programUpdater: autoPatch ? updater : null, initialCheck: false });
    pageView.webContents.focus();
    if (smoke) await require('./tests/smoke.cjs')({ app, mainWindow, chromeView, home, contents: pageView.webContents, pageView, tray, notifications, printPreviews, webUpdater, updater, publishUpdateState, applicationMenu });
  }).catch(error => {
    if (smoke) { process.stderr.write(`${error.stack}\n`); app.exit(1); }
    else { dialog.showErrorBox('프로그램 시작 오류', '프로그램을 다시 실행해주세요.\n' + error.message); app.quit(); }
  });
}
