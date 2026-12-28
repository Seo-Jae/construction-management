// Dashboard reads only. A retry must create a fresh request, never repeat a write.
const pending = new Map();
const queue = [];
let running = 0;
const MAX_READS = 4;

// An unavailable task is neither completed nor pending. Skip only explicit access denials.
export async function readTask(enabled, read) {
  if (!enabled) return null;
  try {
    const result = await read();
    if (!result.error && result.status !== 403) return result;
    return taskFailure(result.error, result.status);
  } catch (error) {
    return taskFailure(error);
  }
}

function taskFailure(error, status) {
  if (error?.code === '42501' || Number(status ?? error?.status ?? error?.statusCode) === 403) return null;
  return { error: error || new Error('조회 실패') };
}

export function taskFailureMessage(titles) {
  return titles.length ? `${titles.join(' · ')} 조회 실패. 새로고침해 주세요.` : '';
}

function drain() {
  while (running < MAX_READS && queue.length) {
    const { read, resolve, reject } = queue.shift();
    running += 1;
    Promise.resolve().then(read).then(resolve, reject).finally(() => {
      running -= 1;
      drain();
    });
  }
}

function schedule(read, priority) {
  return new Promise((resolve, reject) => {
    const task = { read, resolve, reject };
    if (priority) queue.unshift(task);
    else queue.push(task);
    // Collect the requests initiated by sibling components in the same render.
    queueMicrotask(drain);
  });
}

function temporary(error, status) {
  if (!error || error.name === 'AbortError') return false;
  if (error.code === '57014') return /statement timeout/i.test(error.message || '');
  const http = Number(status ?? error.status ?? error.statusCode);
  if (http === 401 || http === 403) return false;
  return [408, 429, 502, 503, 504, 544].includes(http)
    || /statement timeout|failed to fetch|networkerror|network request failed/i.test(error.message || '');
}

export async function dashboardRead(read, { priority = false, active = () => true } = {}) {
  for (let attempt = 0; ; attempt++) {
    const result = await schedule(async () => {
      if (!active()) return { error: { name: 'AbortError', message: 'Cancelled' } };
      try {
        return await read();
      } catch (error) {
        return { error };
      }
    }, priority);
    if (attempt >= 2 || !active() || !temporary(result.error, result.status)) return result;
    await new Promise(resolve => setTimeout(resolve, 350 * (attempt + 1)));
  }
}

// Share only concurrent reads for the same account and site. Keep no report data after settlement.
export function sharedDashboardRead(scope, read) {
  const key = JSON.stringify(scope);
  if (!pending.has(key)) {
    const request = Promise.resolve().then(read).finally(() => pending.delete(key));
    pending.set(key, request);
  }
  return pending.get(key);
}
