// Offline cache for the app shell. Bump VERSION whenever a file changes so phones pick up the update.
const VERSION = 'lifts-v27';
const FILES = ['./', 'index.html', 'styles.css', 'app.js', 'seed.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png'];
const NET_WAIT_MS = 3000; // past this, a page or app file comes from the cache (the Mac may be off or out of reach)
const MISS_MS = 30000; // after a miss, answer from the cache straight away for a while (still refreshing in the background)
let lastMiss = 0;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const fromCache = (req) => caches.match(req, { ignoreSearch: true }).then((r) => r || (req.mode === 'navigate' ? caches.match('index.html') : undefined));

// Network first (so updates arrive when online), but only waits ~3 s before using the cache,
// so the app still opens at the gym when Tailscale or the Mac can't be reached.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  let stored;
  const net = fetch(e.request, { cache: 'no-cache' }) // skip the browser's HTTP cache so updates show on the next open
    .then((res) => {
      lastMiss = 0;
      if (res.ok) { const copy = res.clone(); stored = caches.open(VERSION).then((c) => c.put(e.request, copy)); }
      return res;
    });
  e.waitUntil(net.then(() => stored, () => {}).catch(() => {})); // keep saving the fresh copy even if the cache answered first
  const recentMiss = Date.now() - lastMiss < MISS_MS;
  e.respondWith(new Promise((resolve, reject) => {
    let done = false;
    const finish = (r) => { if (!done && r) { done = true; resolve(r); } return !!r; };
    const timer = setTimeout(() => { lastMiss = Date.now(); fromCache(e.request).then(finish); }, recentMiss ? 0 : NET_WAIT_MS);
    net.then((res) => { clearTimeout(timer); finish(res); })
      .catch(() => { clearTimeout(timer); lastMiss = Date.now(); fromCache(e.request).then((r) => finish(r) || (!done && reject(new Error('offline')))); });
  }));
});
