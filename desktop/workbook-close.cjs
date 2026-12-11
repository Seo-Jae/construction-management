const { isAppUrl } = require('./security.cjs');

function attachWorkbookClose(window, home, isQuitting) {
  const contents = window.webContents;
  let watching = false;
  let closing = false;
  const trusted = event => event.senderFrame && event.senderFrame === contents.mainFrame &&
    (event.senderFrame.url === 'about:blank' || isAppUrl(event.senderFrame.url, home));

  contents.ipc.on('desktop-workbook-close-watch', (event, value) => {
    if (trusted(event) && typeof value === 'boolean') watching = value;
  });
  contents.ipc.on('desktop-workbook-close-finish', event => {
    if (!trusted(event) || window.isDestroyed() || closing) return;
    closing = true;
    window.close();
  });
  contents.on('did-start-navigation', (_event, _url, inPlace, isMainFrame) => {
    if (isMainFrame && !inPlace) watching = false;
  });
  window.on('close', event => {
    if (!watching || closing || isQuitting() || contents.isDestroyed() || contents.isCrashed()) return;
    event.preventDefault();
    contents.send('desktop-workbook-close-request');
  });
}

module.exports = attachWorkbookClose;
