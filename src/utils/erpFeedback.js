import styles from './erpFeedback.css?inline';

// A worksheet or a drawing editor can live in its own Windows document.
function ensureStyles(doc) {
  if (doc.head.querySelector('style[data-erp-feedback]')) return;
  const style = doc.createElement('style');
  style.dataset.erpFeedback = '';
  style.textContent = styles;
  doc.head.append(style);
}

function element(doc, tag, text) {
  const el = doc.createElement(tag);
  if (text != null) el.textContent = text;
  return el;
}

function activeDialog(doc) {
  const dialogs = doc.querySelectorAll('dialog[open], [role="dialog"][aria-modal="true"], .MuiDialog-paper');
  return [...dialogs].reverse().find(el => el.getClientRects().length && !el.closest('[aria-hidden="true"]'));
}

export function showNotice(message, severity = 'info', { doc = document, onClose, mobile } = {}) {
  if (!message) return;
  ensureStyles(doc);
  const modal = activeDialog(doc);
  const parent = modal?.closest('dialog[open]') || doc.body;
  let stack = parent.querySelector(':scope > .erp-feedback-stack');
  if (!stack) {
    stack = element(doc, 'div');
    stack.className = 'erp-feedback-stack';
    parent.append(stack);
  }
  const key = severity + ':' + message;
  const duplicate = [...stack.children].find(item => item.noticeKey === key);
  if (duplicate) duplicate.dismissNotice();
  if (!stack.isConnected) parent.append(stack);
  const notice = element(doc, 'div');
  notice.className = 'erp-notice';
  notice.noticeKey = key;
  notice.dataset.severity = severity;
  notice.setAttribute('role', severity === 'error' ? 'alert' : 'status');
  const icon = element(doc, 'b', severity === 'success' ? '✓' : severity === 'info' ? 'i' : '!');
  icon.setAttribute('aria-hidden', 'true');
  const close = element(doc, 'button', '×');
  close.type = 'button';
  close.setAttribute('aria-label', '알림 닫기');
  notice.append(icon, element(doc, 'span', message), close);
  stack.append(notice);
  const win = doc.defaultView;
  function position() {
    const box = activeDialog(doc)?.getBoundingClientRect();
    const scale = stack.getBoundingClientRect().width / stack.offsetWidth || 1;
    const center = box && (box.left + box.width / 2) / scale;
    const half = stack.offsetWidth / 2;
    stack.style.setProperty('--feedback-left', box
      ? Math.max(half, Math.min(win.innerWidth / scale - half, center)) + 'px' : '50%');
    // Keep the notice centered when the site panel narrows the action row.
    let top = 68;
    if (!box && !mobile) {
      const actions = doc.querySelector('.main-workspace .erp-heading .erp-actions')?.getBoundingClientRect();
      if (actions && actions.bottom > top * scale && actions.top < (top + stack.offsetHeight) * scale) {
        const width = Math.max(...Array.from(stack.children, child => child.getBoundingClientRect().width));
        if (actions.left < (win.innerWidth + width) / 2 && actions.right > (win.innerWidth - width) / 2) {
          top = Math.ceil(actions.bottom / scale) + 8;
        }
      }
    }
    stack.style.setProperty('--feedback-top', box ? Math.max(8, box.top / scale + 48) + 'px'
      : mobile ? 'calc(84px + env(safe-area-inset-top))' : top + 'px');
  }
  position();
  const frame = win.requestAnimationFrame(position);
  // MUI may still be finishing the closing transition of the source dialog.
  const settled = modal && win.setTimeout(position, 300);
  win.addEventListener('resize', position);
  const observer = new win.ResizeObserver(position);
  const heading = doc.querySelector('.main-workspace .erp-heading');
  if (heading) observer.observe(heading);
  observer.observe(stack);
  let timer;
  function dispose() {
    win.clearTimeout(timer);
    win.cancelAnimationFrame(frame);
    if (settled) win.clearTimeout(settled);
    win.removeEventListener('resize', position);
    observer.disconnect();
    notice.remove();
    if (!stack.childElementCount) stack.remove();
  }
  function dismiss() {
    dispose();
    onClose?.();
  }
  function resume() {
    win.clearTimeout(timer);
    timer = win.setTimeout(dismiss, ['warning', 'error'].includes(severity) ? 5500 : 3200);
  }
  notice.dismissNotice = dismiss;
  close.onclick = dismiss;
  const pause = () => win.clearTimeout(timer);
  notice.addEventListener('mouseenter', pause);
  notice.addEventListener('focusin', pause);
  notice.addEventListener('mouseleave', resume);
  notice.addEventListener('focusout', resume);
  resume();
  return dispose;
}

// Use native modal focus containment and the top layer, including inside another dialog.
function ask(doc, message, initial, minLength = 1) {
  ensureStyles(doc);
  const prompt = initial !== undefined;
  if (doc.querySelector('dialog.erp-question[open]')) return Promise.resolve(prompt ? null : false);
  const dialog = element(doc, 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.className = 'erp-question';
  const title = prompt ? '사유 입력' : '작업 확인';
  dialog.setAttribute('aria-label', title);
  const description = element(doc, 'p', message);
  description.id = 'erp-question-description';
  dialog.setAttribute('aria-describedby', description.id);
  dialog.append(element(doc, 'strong', title), description);
  const cancel = element(doc, 'button', '취소');
  const accept = element(doc, 'button', '확인');
  cancel.type = accept.type = 'button';
  let input;
  if (prompt) {
    input = element(doc, 'input');
    input.value = initial;
    input.setAttribute('aria-label', message);
    input.oninput = () => { accept.disabled = input.value.trim().length < minLength; };
    input.oninput();
    dialog.append(input);
  }
  const actions = element(doc, 'div');
  actions.append(cancel, accept);
  dialog.append(actions);
  (input || cancel).autofocus = true;
  // Keep focus inside an existing MUI focus trap while the question is open.
  const host = activeDialog(doc) || doc.body;
  host.append(dialog);
  return new Promise(resolve => {
    let done = false;
    function finish(approved) {
      if (done) return;
      done = true;
      if (dialog.open) dialog.close();
      dialog.remove();
      observer.disconnect();
      resolve(prompt ? (approved ? input.value.trim() : null) : approved);
    }
    const observer = new MutationObserver(() => { if (!dialog.isConnected) finish(false); });
    if (host !== doc.body) observer.observe(doc.body, { childList: true, subtree: true });
    cancel.onclick = () => finish(false);
    accept.onclick = () => finish(true);
    dialog.oncancel = event => { event.preventDefault(); finish(false); };
    dialog.onclose = () => finish(false);
    dialog.onkeydown = event => {
      event.stopPropagation();
      if (event.key === 'Enter' && input && event.target === input && !event.isComposing) {
        event.preventDefault();
        accept.click();
      }
    };
    dialog.showModal();
    input?.select();
  });
}

export const confirmIn = (owner, message) => ask(owner.document, message);
export const confirmAction = message => ask(document, message);
export const requestReason = (message, initial = '', minLength) => ask(document, message, initial, minLength);

export function bindEditorFeedback(popup) {
  popup.confirmAction = message => ask(popup.document, message);
  popup.showWarning = message => showNotice(message, 'warning', { doc: popup.document });
}
