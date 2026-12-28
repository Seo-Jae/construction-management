const { app, BrowserWindow } = require('electron');
const { join } = require('node:path');
const { writeFileSync, mkdirSync } = require('node:fs');
const dir = process.argv[2];
app.setPath('userData', dir);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1440, height: 900, webPreferences: { backgroundThrottling: false, offscreen: true } });
  win.webContents.session.webRequest.onBeforeRequest({ urls: ['https://*/*', 'http://*/*'] }, (_, cb) => cb({ cancel: true }));
  win.webContents.on('console-message', details => {
    if (details.level === 'error') console.error(details.message);
  });
  for (const scale of [0.9, 1]) {
    await win.loadFile(join(dir, 'index.html'), { query: { scale: String(scale) } });
    const out = process.env.ERP_DIALOG_PREVIEWS;
    if (out) {
      mkdirSync(out, { recursive: true });
      await win.webContents.executeJavaScript('window.captureTests=true');
      for (const name of ['department','employee','feedback','approval']) {
        const frame = await win.webContents.executeJavaScript(`Promise.race([
          window.feedbackTest, new Promise(resolve => {const poll = setInterval(() => {
            if (window.pendingFrame) {clearInterval(poll); resolve(window.pendingFrame);}
          }, 50);})])`);
        if (frame?.name !== name) throw Error('Missing ' + name + ': ' + frame);
        const {x,y,width,height} = frame.rect;
        win.webContents.invalidate();
        await new Promise(resolve => setTimeout(resolve, 250));
        const shot = await win.webContents.capturePage({x:Math.floor(x)-2, y:Math.floor(y)-2, width:Math.ceil(width)+4, height:Math.ceil(height)+4});
        writeFileSync(join(out, name + '-' + scale*100 + '.png'), shot.toPNG());
        await win.webContents.executeJavaScript('window.pendingFrame=null');
      }
    }
    const result = await win.webContents.executeJavaScript('window.feedbackTest');
    if (result !== 'ok') throw Error('Renderer did not complete: ' + result);
    console.log('Windows Electron ' + scale * 100 + '% OK');
  }
  app.exit(0);
}).catch(err => { console.error(err); app.exit(1); });
