// Compare the actual loaded Vite entry assets with the current public deployment.
// Never navigate or discard a draft while checking for updates.
function buildFingerprint(html, home) {
  const assets = [];
  let hasEntry = false;
  for (const tag of String(html).match(/<(?:script|link)\b[^>]*>/gi) || []) {
    const attrs = Object.fromEntries([...tag.matchAll(/([\w-]+)\s*=\s*(["'])(.*?)\2/g)].map(match => [match[1].toLowerCase(), match[3]]));
    const script = /^<script\b/i.test(tag) && attrs.type === 'module';
    const style = /^<link\b/i.test(tag) && attrs.rel === 'stylesheet';
    if (!script && !style) continue;
    const url = new URL(script ? attrs.src || '' : attrs.href || '', home);
    if (url.origin !== new URL(home).origin || !url.pathname.startsWith('/assets/')) continue;
    assets.push(url.pathname + url.search);
    if (script) hasEntry = true;
  }
  if (!hasEntry) throw new Error('Deployment entry asset is missing');
  return JSON.stringify([...new Set(assets)].sort());
}

// Count the real Vite entry files, not elapsed time. Never count unrelated
// requests (including sign-in, employee data, images or other windows).
function trackAssets(contents, home, fingerprint, report) {
  const remaining = new Set(JSON.parse(fingerprint));
  const total = remaining.size;
  const origin = new URL(home).origin;
  const requests = contents.session.webRequest;
  const show = () => {
    const done = total - remaining.size;
    report('일반 업데이트 적용 중 · ' + done + '/' + total + '개', 100 * done / total);
  };
  requests.onCompleted({ urls: [origin + '/assets/*'] }, details => {
    if (details.webContentsId !== contents.id || ![200, 304].includes(details.statusCode)) return;
    const url = new URL(details.url);
    if (url.origin === origin && remaining.delete(url.pathname + url.search)) show();
  });
  show();
  return () => requests.onCompleted(null);
}

function createWebUpdater({ readLoaded, readLatest, publish, confirmReload, reload, saveLoaded = () => {} }) {
  let state = { phase: 'unknown' };
  let loaded = null;
  let generation = 0;
  let checking = false;
  let confirming = false;
  const send = value => { state = { ...state, ...value }; publish(state); };
  async function check() {
    if (checking || !loaded) return;
    const expectedGeneration = generation;
    checking = true;
    try {
      const latest = await readLatest();
      if (generation === expectedGeneration) send({ phase: latest === loaded ? 'current' : 'available' });
    } catch {
      // Keep a known pending update visible while offline.
      if (generation === expectedGeneration && state.phase !== 'available') send({ phase: 'unknown' });
    } finally { checking = false; }
  }
  async function loadedPage() {
    const expectedGeneration = ++generation;
    loaded = null;
    send({ phase: 'unknown' });
    try {
      const version = await readLoaded();
      if (generation !== expectedGeneration) return;
      loaded = version;
      saveLoaded(version);
      await check();
    } catch {
      if (generation === expectedGeneration) send({ phase: 'unknown' });
    }
  }
  // Only called with the main window hidden. Never reload a user's active page.
  async function loadOnLaunch({ contents, home, launch, previous, latest, signal }) {
    let expected = await latest;
    let current = previous;
    for (let attempt = 0; attempt < 2 && launch.pending && !contents.isDestroyed() && !signal?.aborted; attempt++) {
      const updating = expected && current && expected !== current;
      const stop = updating ? trackAssets(contents, home, expected, launch.report) : null;
      const url = new URL(home);
      if (attempt) url.searchParams.set('_desktop_reload', String(Date.now()));
      launch.resetPage();
      try {
        await contents.loadURL(url.href, { extraHeaders: 'Cache-Control: no-cache\nPragma: no-cache\n' });
      } catch {
        // The existing did-fail-load handler displays the local recovery page.
        return;
      } finally {
        stop?.();
      }
      if (!launch.pending || contents.isDestroyed() || signal?.aborted) return;
      if (updating) launch.report('업데이트된 화면을 확인하고 있습니다');
      await loadedPage();
      if (signal?.aborted) return;
      if (state.phase !== 'available') {
        if (updating && state.phase === 'current') launch.report('일반 업데이트 완료', 100);
        else if (updating) launch.report('화면을 준비하고 있습니다');
        return;
      }
      if (attempt) break;
      current = loaded;
      expected = await readLatest().catch(() => null);
      if (!expected || expected === current) break;
    }
    if (!signal?.aborted) launch.report('상단에서 화면 업데이트를 다시 확인해 주세요');
  }
  async function activate() {
    if (state.phase !== 'available') return check();
    if (confirming) return;
    confirming = true;
    try {
      if (await confirmReload()) await reload();
    } finally { confirming = false; }
  }
  return { check, loadedPage, loadOnLaunch, activate, getState: () => state };
}

module.exports = { buildFingerprint, createWebUpdater };
