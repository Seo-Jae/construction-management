export const mobileAlertsPath = '/?view=mobile-alerts';
export const mobileAlertsUrl = 'https://wooklim-construction-management.vercel.app' + mobileAlertsPath;

const scope = '/erp-mobile/';

export function androidChrome(win = window) {
  const ua = win.navigator.userAgent;
  return (win.navigator.userAgentData?.platform === 'Android' || /Android/i.test(ua)) &&
    /Chrome\//.test(ua) && !/SamsungBrowser|EdgA|; wv\)|OPR\//.test(ua);
}

export function pushSupport(win = window) {
  if (!androidChrome(win)) return 'chrome';
  if (!win.isSecureContext || !win.navigator.serviceWorker || !win.PushManager || !win.Notification) return 'unsupported';
  return win.Notification.permission === 'denied' ? 'blocked' : '';
}

function decodeKey(value) {
  const raw = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

async function savedSubscription(win) {
  // The root-scoped attendance worker is separate. Never use .ready here.
  const registration = await win.navigator.serviceWorker.getRegistration(scope);
  if (!registration || registration.scope !== win.location.origin + scope) return null;
  return registration.pushManager.getSubscription();
}

export async function matchPhone(deviceKey, win = window) {
  if (!deviceKey || pushSupport(win)) return false;
  const sub = await savedSubscription(win);
  return sub?.toJSON().keys?.p256dh === deviceKey;
}

export async function removePhone(deviceKey, win = window) {
  if (!deviceKey || !win.navigator.serviceWorker) return;
  const sub = await savedSubscription(win);
  if (sub?.toJSON().keys?.p256dh === deviceKey) await sub.unsubscribe();
}

function waitForActive(registration) {
  if (registration.active?.state === 'activated') return Promise.resolve();
  const worker = registration.installing || registration.waiting || registration.active;
  if (!worker) throw Error('unsupported');
  return new Promise((resolve, reject) => {
    const finish = error => {
      clearTimeout(timer);
      worker.removeEventListener('statechange', check);
      if (error) reject(error);
      else resolve();
    };
    const check = () => {
      if (worker.state === 'activated') finish();
      if (worker.state === 'redundant') finish(Error('unsupported'));
    };
    const timer = setTimeout(() => finish(Error('network')),15000);
    worker.addEventListener('statechange', check);
    check();
  });
}

// Call directly from the explicit registration button, before any RPC awaits.
export async function subscribePhone(publicKey, win = window) {
  const issue = pushSupport(win);
  if (issue) throw Error(issue);
  if (!publicKey) throw Error('unavailable');
  const permission = await win.Notification.requestPermission();
  if (permission !== 'granted') throw Error(permission === 'denied' ? 'blocked' : 'dismissed');
  const registration = await win.navigator.serviceWorker.register(scope + 'sw.js', {scope,updateViaCache:'none'});
  await waitForActive(registration);
  let sub = await registration.pushManager.getSubscription();
  const key = decodeKey(publicKey);
  const stored = new Uint8Array(sub?.options?.applicationServerKey);
  if (sub && (stored.length !== key.length || stored.some((b,i) => key[i] !== b))) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await registration.pushManager.subscribe({ userVisibleOnly:true, applicationServerKey:key });
  return sub.toJSON();
}
