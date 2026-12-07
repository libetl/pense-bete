/*
 * Pense-Bête service worker: Web Push notifications only. There is deliberately no fetch handler and no
 * offline cache: the app needs the API anyway, and a stale cached bundle would be worse than none.
 * Every push shows a notification (browsers require it; Safari revokes silent subscriptions).
 */

/** Badging API, where supported (installed web apps in Chrome/Edge, Safari web apps, iOS home screen apps). */
function setBadge(n) {
  const nav = self.navigator;
  if (typeof n !== 'number' || !nav || !('setAppBadge' in nav)) return Promise.resolve();
  return (n > 0 ? nav.setAppBadge(n) : nav.clearAppBadge()).catch(() => {});
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(data.title || 'Pense-Bête', {
        body: data.body || '',
        tag: data.tag || 'pense-bete',
        renotify: true,
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        data: { url: '/' },
      }),
      // Open windows reload right away instead of waiting for their next version check
      self.clients.matchAll({ type: 'window', includeUncontrolled: true })
        .then(list => list.forEach(c => c.postMessage({ type: 'pb-changed' }))),
      // Icon badge (Dock / home screen) of installed apps: emergencies + unread messages, even app closed
      setBadge(data.badge),
    ]),
  );
});

// Tapping the notification brings the open app to the front, or opens it
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      const open = list.find(c => new URL(c.url).origin === self.location.origin);
      return open ? open.focus() : self.clients.openWindow(url);
    }),
  );
});
