const form = document.getElementById('settings');
const printer = document.getElementById('printer');
const layout = document.getElementById('layout');
const feedback = document.getElementById('feedback');
const pageFields = ['paper', 'orientation', 'margin', 'scale'];
let original, applied;
let ready = false;
const pageValues = () => Object.fromEntries(pageFields.map(id => {
  const field = document.getElementById(id);
  return [id, field.type === 'number' ? field.valueAsNumber : field.value];
}));
const changed = () => {
  const next = pageValues();
  return applied && pageFields.some(id => next[id] !== applied[id]);
};
const updateButtons = () => {
  const dirty = changed();
  document.querySelector('[data-action="save"]').disabled = !ready || !!dirty;
  document.querySelector('[data-action="print"]').disabled = !ready || !!dirty || !printer.value;
  document.getElementById('apply-page').disabled = !ready || !dirty;
  for (const id of [...pageFields, 'reset-page']) document.getElementById(id).disabled = !ready;
};
const run = command => {
  if (command === 'close') return window.printPreview.action(command);
  if (changed()) {
    feedback.textContent = '변경한 페이지 설정을 미리보기에 적용하세요.';
    return;
  }
  if (!ready || (command === 'print' && !form.reportValidity())) return;
  const settings = { deviceName: printer.value, copies: Number(document.getElementById('copies').value),
    pages: document.getElementById('pages').value, color: document.getElementById('color').value === 'color',
    duplexMode: document.getElementById('duplex').value };
  ready = false;
  updateButtons();
  window.printPreview.action(command, settings);
};
const setPage = options => {
  for (const key of pageFields) document.getElementById(key).value = options[key];
};
function applyPage() {
  if (!ready || !changed() || !layout.reportValidity()) return;
  ready = false;
  const settings = pageValues();
  updateButtons();
  feedback.textContent = '미리보기를 만드는 중입니다…';
  window.printPreview.action('layout', settings);
}
layout.addEventListener('input', () => {
  updateButtons();
  feedback.textContent = changed() ? '변경한 설정을 적용한 뒤 저장하거나 인쇄하세요.' : '';
});
layout.addEventListener('submit', event => { event.preventDefault(); applyPage(); });
document.getElementById('reset-page').addEventListener('click', () => {
  setPage(original);
  feedback.textContent = '';
  updateButtons();
  applyPage();
});
form.addEventListener('submit', event => { event.preventDefault(); run('print'); });
printer.addEventListener('change', updateButtons);
document.querySelectorAll('[data-action]').forEach(button => button.addEventListener('click', () => run(button.dataset.action)));
window.printPreview.onCommand(run);
window.printPreview.subscribe(({ state, title, printers, pageCount, landscape, paperSize, message, options }) => {
  if (title) document.getElementById('status').textContent = title;
  if (printers) {
    document.getElementById('fixed').hidden = Boolean(options);
    layout.hidden = !options;
    printer.replaceChildren();
    for (const item of printers) printer.add(new Option(item.displayName || item.name, item.name, false, item.isDefault));
    if (!printers.length) printer.add(new Option('설치된 프린터가 없습니다', ''));
    printer.disabled = !printers.length;
  }
  if (options) {
    if (!original) original = options;
    else document.getElementById('pages').value = '';
    applied = options;
    setPage(options);
  }
  if (pageCount) document.getElementById('page-count').textContent = `총 ${pageCount}페이지 · ${paperSize} ${landscape ? '가로' : '세로'}`;
  if (message !== undefined) feedback.textContent = message;
  ready = state === 'ready';
  updateButtons();
});
