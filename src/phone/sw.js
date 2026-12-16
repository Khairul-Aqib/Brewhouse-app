// Keeps the page's own files, so the installed app still opens when the PC cannot be reached.
// Nothing under /api/ is kept: chats stay on the PC.
const CACHE = 'brewhouse-shell-1';
const SHELL = ['/', '/app.js', '/music.js', '/style.css', '/music.css', '/manifest.json', '/characters/espresso-idle.png'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// A notification from the PC. It says which project and who, never what was said.
self.addEventListener('push', (e) => {
  let message = {};
  try { message = e.data.json(); } catch { /* shown with the plain words below */ }
  e.waitUntil((async () => {
    // With the app on screen there is nothing to announce.
    const open = await self.clients.matchAll({ type: 'window' });
    if (open.some((c) => c.visibilityState === 'visible')) return;
    await self.registration.showNotification(message.title || 'Brewhouse', {
      body: message.body || 'Something happened on your PC.', tag: message.tag, renotify: Boolean(message.tag),
      icon: '/icon-192.png', data: { url: message.url },
    });
  })());
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = String(e.notification.data?.url ?? '').startsWith('/#') ? e.notification.data.url : '/';
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window' });
    if (!open) return self.clients.openWindow(url);
    await open.focus();
    return open.navigate(url);
  })());
});

// The PC is asked first, so an update shows at once. The kept copy is only for when it does not answer.
self.addEventListener('fetch', (e) => {
  const { pathname, origin } = new URL(e.request.url);
  if (e.request.method !== 'GET' || origin !== self.location.origin || pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then((answer) => {
    if (answer.ok) { const copy = answer.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); }
    return answer;
  }).catch(async () => (await caches.match(e.request)) ?? Response.error()));
});
