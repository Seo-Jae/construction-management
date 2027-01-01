// This worker has a dedicated scope. It neither intercepts requests nor caches ERP pages.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('push', event => {
  let message;
  try { message = event.data?.json(); } catch { /* show the safe fallback */ }
  const title = message?.title || '욱림건설 ERP';
  event.waitUntil(self.registration.showNotification(title, {
    body: message?.body || '새로운 업무 알림이 있습니다.',
    lang: 'ko-KR',
    icon: '/wooklim-favicon.png',
    data: {view: message?.view},
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const requested = event.notification.data?.view;
  const view = ['user-management','feedback','approval-inbox'].includes(requested) ? requested : 'mobile-alerts';
  const url = new URL('/?view=' + view,self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const page = windows.find(client => client.url === url && view === 'mobile-alerts');
    if (page) return page.focus();
    return self.clients.openWindow(url);
  })());
});
