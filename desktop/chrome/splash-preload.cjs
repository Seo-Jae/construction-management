// Local, sandboxed splash. No bridge, commands or page-supplied markup.
const { ipcRenderer } = require('electron');
window.addEventListener('DOMContentLoaded', () => {
  const panel = document.getElementById('patch');
  const bar = panel.querySelector('progress');
  const label = panel.querySelector('span');
  const amount = panel.querySelector('strong');
  // Keep the full wordmark visible once the first animation finishes.
  const logo = document.querySelector('img');
  const holdLogo = () => { if (!panel.hidden) logo.src = 'brand-still.png'; };
  let played = false;
  setTimeout(() => { played = true; holdLogo(); }, 3200);
  ipcRenderer.on('launch-progress', (_, { message, percent }) => {
    panel.hidden = !message;
    if (played && !logo.src.endsWith('brand-still.png')) holdLogo();
    label.textContent = message;
    if (Number.isFinite(percent)) {
      bar.value = Math.max(0, Math.min(100, Math.floor(percent)));
      amount.textContent = bar.value + '%';
    } else {
      bar.removeAttribute('value');
      amount.textContent = '';
    }
  });
}, { once: true });
