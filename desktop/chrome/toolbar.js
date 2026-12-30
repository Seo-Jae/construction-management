document.querySelectorAll('[data-action]').forEach(button => {
  let pressed;
  button.addEventListener('pointerdown', () => { pressed = button.disabled ? null : button.dataset.kind; });
  button.addEventListener('keydown', event => {
    if (!event.repeat && ['Enter', ' '].includes(event.key)) pressed = button.dataset.kind;
  });
  button.addEventListener('click', () => {
    const before = pressed;
    pressed = undefined;
    if (before === undefined || before === button.dataset.kind) window.desktopChrome.action(button.dataset.action, button.dataset.kind);
  });
});
window.desktopChrome.onState(state => {
  document.body.dataset.state = state;
  // An occluded WebContentsView can keep its old viewport after setBounds.
  // Release the startup image even when Chromium defers the resize.
  if (state !== 'loading') document.querySelector('.wl-brand-wait').hidden = true;
  document.getElementById('connection-label').textContent = { loading: '불러오는 중', ready: '연결됨', offline: '연결 확인' }[state];
});
window.desktopChrome.onUpdate(notice => {
  const button = document.getElementById('update-status');
  button.hidden = false;
  button.disabled = !!notice.busy;
  button.textContent = notice.label;
  button.title = notice.title;
  button.dataset.kind = notice.kind;
  button.style.setProperty('--update-progress', (notice.percent || 0) + '%');
});
