export const INACTIVITY_TIMEOUT_MINUTES = 60;
export const LAST_ACTIVITY_STORAGE_KEY = 'wooklim-construction-last-activity';

const INACTIVITY_TIMEOUT_MS = INACTIVITY_TIMEOUT_MINUTES * 60 * 1000;
const ACTIVITY_WRITE_INTERVAL_MS = 15 * 1000;
const INPUT_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'input', 'paste'];
const popupActivity = new EventTarget();
const warningPeriod = 2 * 60 * 1000;

function observeInput(target, onActivity) {
  const detect = event => {
    if (event.isTrusted) onActivity();
  };
  const options = { capture: true, passive: true };
  for (const name of INPUT_EVENTS) target.addEventListener(name, detect, options);
  return () => {
    for (const name of INPUT_EVENTS) target.removeEventListener(name, detect, options);
  };
}

export function trackSessionPopup(popup) {
  const warn = e => e.detail(popup);
  popupActivity.addEventListener('warning', warn);
  const stopInput = observeInput(popup, () => popupActivity.dispatchEvent(new Event('activity')));
  function stop() {
    stopInput();
    popupActivity.removeEventListener('warning', warn);
    popup.removeEventListener('pagehide', stop);
  }
  popup.addEventListener('pagehide', stop, { once: true });
  return stop;
}

function storedActivity(storage) {
  const value = Number(storage.getItem(LAST_ACTIVITY_STORAGE_KEY));
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function startSessionInactivityMonitor(host, onTimeout, onWarning) {
  const readLastActivity = () => storedActivity(host.localStorage) || storedActivity(host.sessionStorage);
  const initialActivity = readLastActivity();
  let latestInput = 0;
  let lastWrite = initialActivity;
  let timer;
  let stopped = false;
  let warned = false;
  const stopInput = observeInput(host, recordActivity);
  popupActivity.addEventListener('activity', recordActivity);
  host.addEventListener('storage', handleSharedActivity);
  host.addEventListener('focus', checkWhenReturning);
  host.document.addEventListener('visibilitychange', checkWhenReturning);

  if (initialActivity) scheduleLogout();
  else recordActivity();

  function scheduleLogout() {
    if (stopped) return;
    host.clearTimeout(timer);
    const lastActivity = Math.max(latestInput, readLastActivity());
    const elapsed = lastActivity ? Date.now() - lastActivity : 0;
    const remaining = INACTIVITY_TIMEOUT_MS - elapsed;
    if (remaining <= 0) {
      stop();
      onTimeout();
      return;
    }
    if (remaining > warningPeriod) warned = false;
    else if (onWarning && !warned) {
      warned = true;
      try {
        onWarning(host);
        popupActivity.dispatchEvent(new CustomEvent('warning', { detail: onWarning }));
      } finally {
        timer = host.setTimeout(scheduleLogout, remaining);
      }
      return;
    }
    timer = host.setTimeout(scheduleLogout, onWarning && !warned ? remaining - warningPeriod : remaining);
  }

  function recordActivity() {
    latestInput = Date.now();
    if (lastWrite && latestInput - lastWrite < ACTIVITY_WRITE_INTERVAL_MS) return;
    lastWrite = latestInput;
    host.localStorage.setItem(LAST_ACTIVITY_STORAGE_KEY, String(latestInput));
    scheduleLogout();
  }

  function handleSharedActivity(event) {
    if (event.key === LAST_ACTIVITY_STORAGE_KEY) scheduleLogout();
  }

  function checkWhenReturning() {
    if (host.document.visibilityState === 'visible' || host.document.hasFocus()) scheduleLogout();
  }

  function stop() {
    stopped = true;
    host.clearTimeout(timer);
    stopInput();
    popupActivity.removeEventListener('activity', recordActivity);
    host.removeEventListener('storage', handleSharedActivity);
    host.removeEventListener('focus', checkWhenReturning);
    host.document.removeEventListener('visibilitychange', checkWhenReturning);
  }

  return stop;
}
