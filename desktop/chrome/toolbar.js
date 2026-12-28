document.querySelectorAll('[data-action]').forEach(button => {
  button.addEventListener('click', () => window.desktopChrome.action(button.dataset.action));
});
window.desktopChrome.onState(state => {
  document.body.dataset.state = state;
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
