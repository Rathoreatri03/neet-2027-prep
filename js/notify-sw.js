// Tiny service worker used only to show phone notifications (Android Chrome needs one). No caching, no fetch handler.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const href = typeof e.notification.data?.href === 'string' && e.notification.data.href.startsWith('#/') ? e.notification.data.href : '#/today';
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const app = new URL('../', self.location.href).href;
    const w = wins.find(c => c.url.startsWith(app));
    if (w) { await w.focus(); w.postMessage({ neetNotif: href }); return; }
    await self.clients.openWindow(app + href);
  })());
});
