// GARDEN Laundry Hub service worker: shows push notifications and opens the right page when one is tapped.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  const title = data.title || 'GARDEN Laundry Hub';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '',
    icon: data.icon || '/logo.png',
    badge: data.badge || '/favicon.png',
    tag: data.tag,
    renotify: !!data.tag,
    data: data.data || {}
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const page = (event.notification.data && event.notification.data.page) || 'Orders';
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of all) {
      if ('focus' in client) { await client.focus(); client.postMessage({ type: 'open-page', page }); return; }
    }
    await self.clients.openWindow('/?page=' + encodeURIComponent(page));
  })());
});
