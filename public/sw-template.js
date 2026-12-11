// Service worker: keeps the app working on a weak or missing connection at the site.
// App files: network first, then the saved copy. API reads: network first, then the last saved answer,
// so forms (projects, items, sites) still open offline. Writes are not handled here: the app queues
// them itself (offline.js). The server fills in the file list and version.
const VERSION = '__VERSION__';
const SHELL = 'shell-' + VERSION, DATA = 'data-v1';
const FILES = __FILES__;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('shell-') && k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data === 'clear-data') caches.delete(DATA); });

const API_CACHE = [/^\/api\/me$/, /^\/api\/settings$/, /^\/api\/projects$/, /^\/api\/items$/, /^\/api\/sites$/, /^\/api\/attendance\/me$/, /^\/api\/leaves\/mine$/, /^\/api\/equipment$/, /^\/api\/daily-reports/, /^\/api\/stock/, /^\/api\/purchase-requests$/, /^\/api\/users$/];

async function networkFirst(req, cacheName, key = req) {
  try {
    const res = await fetch(req);
    if (res.ok) { const c = await caches.open(cacheName); c.put(key, res.clone()); }
    return res;
  } catch (err) {
    const hit = await caches.match(key, { ignoreVary: true });
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  if (url.origin === location.origin && url.pathname.startsWith('/api/')) {
    if (API_CACHE.some((r) => r.test(url.pathname))) e.respondWith(networkFirst(req, DATA, url.pathname + url.search));
    return;
  }
  if (url.origin === location.origin && url.pathname.startsWith('/uploads/')) return;
  if (req.mode === 'navigate') { e.respondWith(networkFirst(req, SHELL, '/index.html')); return; }
  if (url.origin === location.origin || /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) e.respondWith(networkFirst(req, SHELL));
});
