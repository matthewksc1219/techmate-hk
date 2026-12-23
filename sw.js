/* TechMate HK service worker: cache app shell only, never live data.
   Bump CACHE on every deployment that changes shell files, so the
   in-app "有新版本" prompt can fire. */
const CACHE = 'techmate-shell-github-v15';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icon.svg',
  'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'];
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.allSettled(SHELL.map((u) => c.add(u))))
    /* No skipWaiting here: an updated worker waits until the user
       taps 立即更新 (SKIP_WAITING message) or all tabs close, so a
       half-filled form is never reloaded away without consent. */
  );
});
self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // network only
  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request).catch(() => caches.match('index.html').then((r) => r || caches.match('./')))
    );
    return;
  }
  /* App-shell assets: stale-while-revalidate so icons/manifest do
     not stay stale forever, while offline still works. */
  e.respondWith(
    caches.match(e.request).then((hit) => {
      const network = fetch(e.request).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      }).catch(() => hit);
      return hit || network;
    })
  );
});
