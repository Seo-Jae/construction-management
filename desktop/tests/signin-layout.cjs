// Run with npm --prefix desktop run smoke -- --signin-layout.
// Layout only. The smoke profile is isolated and never supplies credentials.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

module.exports = async ({ mainWindow, pageView, contents, output }) => {
  const checks = [];
  for (const [width, height] of [[1280, 760], [900, 600]]) {
    mainWindow.setSize(width, height);
    for (const zoom of [0.9, 1]) {
      contents.setZoomFactor(zoom);
      await new Promise(resolve => setTimeout(resolve, 250));
      const layout = await contents.executeJavaScript(`(async () => {
        await document.fonts.ready;
        const sheet = document.querySelector('.signin-sheet');
        const elements = [...sheet.querySelectorAll('input, button, img, strong, time, h1, h2')];
        await Promise.all(elements.filter(el => el.tagName === 'IMG').map(img => img.decode()));
        const account = sheet.querySelector('.signin-account').getBoundingClientRect();
        const news = sheet.querySelector('.signin-news').getBoundingClientRect();
        const rect = sheet.getBoundingClientRect();
        const barHeight = document.querySelector('.erp-entry-bar')?.getBoundingClientRect().height ?? 0;
        return {
          width: innerWidth, height: innerHeight, barHeight,
          centered: Math.abs(rect.x + rect.width / 2 - innerWidth / 2) < 2 &&
                    Math.abs(rect.y + rect.height / 2 - (innerHeight + barHeight) / 2) < 2,
          split: Math.abs(account.right - news.left) < 1 && account.top === news.top,
          scroll: document.documentElement.scrollHeight > innerHeight + 1 ||
                  document.documentElement.scrollWidth > innerWidth + 1,
          clipped: elements.filter(el => {
            const box = el.getBoundingClientRect();
            return !box.width || !box.height || box.left < rect.left || box.top < rect.top ||
              box.right > rect.right + 1 || box.bottom > rect.bottom + 1 ||
              el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
          }).map(el => el.id || el.className || el.tagName),
          masked: sheet.querySelector('#signin-password').type === 'password',
          signup: !!sheet.querySelector('button[aria-expanded][aria-haspopup="dialog"]'),
          controls: sheet.querySelectorAll('form input').length,
          notices: sheet.querySelectorAll('.signin-notice').length
        };
      })()`);
      const name = 'signin-' + width + '-' + Math.round(zoom * 100);
      const image = await contents.capturePage();
      await fs.writeFile(path.join(output, name + '.png'), image.toPNG());
      console.log(JSON.stringify({ name, layout, output }));
      assert.ok(!image.isEmpty());
      assert.equal(pageView.getBounds().y, 0);
      assert.ok(Math.abs(layout.barHeight * zoom - 54) < 1);
      assert.ok(Math.abs(contents.getZoomFactor() - zoom) < 0.001);
      assert.ok(layout.centered && layout.split && !layout.scroll);
      assert.deepEqual(layout.clipped, []);
      assert.ok(layout.masked && layout.signup && layout.controls === 3 && layout.notices > 0);
      checks.push(name);
    }
  }
  console.log(JSON.stringify({ passed: true, checks, output }));
};
