/* Offline-Unterstützung: App-Dateien aus dem Cache, Daten (JSON) immer frisch aus dem Netz, sonst aus dem Cache. */
const V = 'einkauf-v20';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin === location.origin && u.pathname.endsWith('.json')) {
    const key = new URL(u.pathname, location.origin).href;
    e.respondWith(fetch(req).then(r => {
      if (r.ok) { const cp = r.clone(); caches.open(V).then(c => c.put(key, cp)); }
      return r;
    }).catch(() => caches.match(key).then(hit => hit || new Response('{}', { status: 503, headers: { 'content-type': 'application/json' } }))));
    return;
  }
  if (u.origin === location.origin && (req.mode === 'navigate' || u.pathname.endsWith('/') || u.pathname.endsWith('/index.html'))) {
    /* Die App selbst: erst frisch aus dem Netz (so erscheint eine neue Version sofort), bei schwachem Netz nach 2,5 s aus dem Cache. */
    e.respondWith(new Promise(res => {
      const t = setTimeout(() => caches.match('./index.html', { ignoreSearch: true }).then(h => { if (h) res(h); }), 2500);
      fetch(u.href, { cache: 'no-cache' }).then(r => {
        clearTimeout(t);
        if (r.ok) { const cp = r.clone(); caches.open(V).then(c => c.put('./index.html', cp)); }
        res(r);
      }).catch(() => { clearTimeout(t); caches.match('./index.html', { ignoreSearch: true }).then(h => res(h || Response.error())); });
    }));
    return;
  }
  if (u.origin === location.origin) {
    e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => {
      const net = fetch(req).then(r => {
        if (r.ok) { const cp = r.clone(); caches.open(V).then(c => c.put(req, cp)); }
        return r;
      }).catch(() => hit || caches.match('./index.html'));
      return hit || net;
    }));
    return;
  }
  if (/(^|\.)fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => {
      const cp = r.clone(); caches.open(V).then(c => c.put(req, cp)); return r;
    })));
  }
});
