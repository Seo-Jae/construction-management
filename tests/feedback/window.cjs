const { app, BrowserWindow } = require('electron');
const { join } = require('node:path');
const dir = process.argv[2];
app.setPath('userData', dir);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1440, height: 900, webPreferences: { backgroundThrottling: false } });
  win.webContents.session.webRequest.onBeforeRequest({ urls: ['https://*/*', 'http://*/*'] }, (_, cb) => cb({ cancel: true }));
  win.webContents.on('console-message', details => {
    if (details.level === 'error') console.error(details.message);
  });
  for (const scale of [0.9, 1]) {
    await win.loadFile(join(dir, 'index.html'), { query: { scale: String(scale) } });
    const result = await win.webContents.executeJavaScript('window.feedbackTest');
    if (result !== 'ok') throw Error('Renderer did not complete: ' + result);
    console.log('Windows Electron ' + scale * 100 + '% OK');
  }
  app.exit(0);
}).catch(err => { console.error(err); app.exit(1); });
