const { isAppUrl } = require('./security.cjs');

function attachWorkbookClose(window, home, isQuitting) {
  const contents = window.webContents;
  let watching = false;
  let allowClose = false;
  let requesting = false;
  const workbookUrl = url => url === 'about:blank' || isAppUrl(url, home);
  const trusted = event => event.senderFrame && event.senderFrame === contents.mainFrame &&
    workbookUrl(event.senderFrame.url);

  function finish() {
    if (window.isDestroyed() || allowClose) return;
    allowClose = true;
    window.close();
  }

  contents.ipc.on('desktop-workbook-close-watch', (event, value) => {
    if (trusted(event) && typeof value === 'boolean') watching = value;
  });
  contents.ipc.on('desktop-workbook-close-finish', event => {
    if (trusted(event)) finish();
  });
  contents.on('did-start-navigation', (_event, _url, inPlace, isMainFrame) => {
    if (isMainFrame && !inPlace) watching = false;
  });
  window.on('close', event => {
    if (allowClose) {
      allowClose = false;
      return;
    }
    if (isQuitting() || contents.isDestroyed() || contents.isCrashed() || !workbookUrl(contents.getURL())) return;
    event.preventDefault();
    if (watching) {
      contents.send('desktop-workbook-close-request');
      return;
    }
    if (requesting) return;
    requesting = true;
    // A mounted workbook can handle X even if its preload subscription has not registered.
    void contents.executeJavaScript(
      '!window.dispatchEvent(new Event("wooklim-workbook-close", {cancelable: true}))'
    ).then(handled => { if (!handled) finish(); }, () => finish())
      .finally(() => { requesting = false; });
  });
}

module.exports = attachWorkbookClose;
