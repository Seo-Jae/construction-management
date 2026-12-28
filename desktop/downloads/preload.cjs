const { ipcRenderer } = require('electron');
const command = (action, id) => ipcRenderer.send('download-command', action, id);

window.addEventListener('DOMContentLoaded', () => {
  const list = document.querySelector('main');
  const history = document.querySelector('#history');
  let timer;
  let manual = false;
  let hovered = false;
  const schedule = () => {
    clearTimeout(timer);
    if (!manual && !hovered && !document.querySelector('button:focus')) {
      timer = setTimeout(() => command('close'), 8000);
    }
  };
  document.body.onmouseenter = () => { hovered = true; schedule(); };
  document.body.onmouseleave = () => { hovered = false; schedule(); };
  window.addEventListener('focusin', schedule);
  window.addEventListener('focusout', schedule);
  document.querySelector('#close').onclick = () => command('close');
  history.onclick = () => command('history');
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' || (event.ctrlKey && event.key.toLowerCase() === 'j')) command('close');
  });
  ipcRenderer.on('download-list', (_, data) => {
    manual = data.manual;
    document.querySelector('strong').textContent = manual ? '최근 다운로드' : '다운로드 완료';
    history.hidden = manual || data.total < 2;
    history.textContent = '최근 목록 (' + data.total + ')';
    list.replaceChildren();
    if (!data.rows.length) {
      const empty = document.createElement('p');
      empty.textContent = '최근 다운로드한 파일이 없습니다.';
      list.append(empty);
    }
    for (const entry of data.rows) {
      const row = document.querySelector('template').content.firstElementChild.cloneNode(true);
      row.dataset.id = entry.id;
      const name = row.querySelector('b');
      name.textContent = name.title = entry.name;
      const folder = row.querySelector('small');
      folder.title = entry.folder;
      folder.textContent = '\u2066' + entry.folder + '\u2069';
      const open = row.querySelector('.open');
      open.hidden = !entry.openable;
      open.onclick = () => command('open', entry.id);
      row.querySelector('.folder').onclick = () => command('folder', entry.id);
      list.append(row);
    }
    list.scrollTop = 0;
    schedule();
  });
  ipcRenderer.on('download-error', (_, id) => {
    const message = document.querySelector('[data-id="' + id + '"] small');
    if (!message) return;
    message.className = 'error';
    message.textContent = '파일을 열 수 없습니다. 저장 위치를 확인해 주세요.';
    schedule();
  });
});
