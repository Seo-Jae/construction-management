// Only fixed diagnostic codes leave this module. Do not send the error,
// stack, route, request body or response text to the notification service.
export function createFaultMonitor(send, now = Date.now) {
  const last = new Map();
  const retry = new Set();
  function post(code, canRetry) {
    Promise.resolve().then(() => send(code)).then(result => {
      if (canRetry && result?.error) retry.add(code);
    }).catch(() => { if (canRetry) retry.add(code); });
  }
  function report(code) {
    const time = now();
    if (last.has(code) && time - last.get(code) < 300000) return;
    last.set(code, time);
    retry.delete(code);
    post(code, true);
  }
  function runtime(error) {
    if (error?.name === 'AbortError') return;
    report(error?.name === 'TypeError' ? 'type' : error?.name === 'ReferenceError' ? 'reference' : 'runtime');
  }
  function listen(win) {
    const failed = event => { if (event.error || event.message) runtime(event.error); };
    const rejected = event => { if (event.reason?.name !== 'AbortError') report('promise'); };
    const chunk = () => report('chunk');
    const online = () => {
      for (const code of retry) post(code, false);
      retry.clear();
    };
    win.addEventListener('error', failed);
    win.addEventListener('unhandledrejection', rejected);
    win.addEventListener('vite:preloadError', chunk);
    win.addEventListener('online', online);
    return () => {
      win.removeEventListener('error', failed);
      win.removeEventListener('unhandledrejection', rejected);
      win.removeEventListener('vite:preloadError', chunk);
      win.removeEventListener('online', online);
    };
  }
  function observe(request) {
    return async (input, init) => {
      const url = String(input?.url || input).split('?')[0];
      if (!/\/(rest|storage|functions)\/v1\//.test(url) ||
        /\/(rpc\/erp_mobile_|functions\/v1\/erp-mobile-alerts)/.test(url)) return request(input, init);
      try {
        const response = await request(input, init);
        if (response.status === 408 || response.status === 504) report('timeout');
        else if (response.status >= 500) {
          const method = init?.method || input?.method || 'GET';
          report(['GET','HEAD'].includes(method.toUpperCase()) ? 'read' : 'write');
        }
        return response;
      } catch (error) {
        if (error?.name !== 'AbortError' && !init?.signal?.aborted && !input?.signal?.aborted) {
          report(error?.name === 'TimeoutError' ? 'timeout' : 'network');
        }
        throw error;
      }
    };
  }
  return { listen, observe };
}
