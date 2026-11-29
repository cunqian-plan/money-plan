/* 存钱计划 PWA Service Worker v7 —— 联网绝不挡路，断网回缓存，绝不让页面白屏 */
const CACHE = 'money-plan-v7';
const CORE = ['./index.html', './', 'manifest.json', 'icon-192.png', 'icon-512.png', 'icon-180.png'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    /* 逐个缓存，某个资源 404 也不影响其余资源 */
    for (const u of CORE) {
      try { await c.add(u); } catch (_) {}
    }
    /* 固定 key 存一份页面副本，断网导航兜底（不受相对路径解析影响） */
    try {
      const r = await fetch('./index.html');
      if (r && r.ok) await c.put('page', r.clone());
    } catch (_) {}
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const ks = await caches.keys();
    await Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k).catch(() => {})));
    await self.clients.claim();
  })());
});

/* 断网兜底：优先固定 key 的页面副本，其次老位置，最后给友好提示而不是白屏 */
async function offlinePage() {
  try {
    const c = await caches.open(CACHE);
    for (const key of ['page', './index.html', './']) {
      const h = await c.match(key);
      if (h) return h;
    }
  } catch (_) {}
  return new Response('当前无网络，且本机还没有可用的离线缓存。请联网打开一次本页面后即可离线使用。',
    { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  if (url.origin !== self.location.origin) return;

  /* 页面导航：联网时直接走网络（不设超时、不与缓存竞速），断网才回缓存 */
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const r = await fetch(req);
        if (r && r.ok) {
          caches.open(CACHE).then(c => c.put('page', r.clone())).catch(() => {});
        }
        return r;
      } catch (_) {
        return offlinePage();
      }
    })());
    return;
  }

  /* 其他静态资源：缓存优先，没有则走网络 */
  e.respondWith((async () => {
    const hit = await caches.match(req).catch(() => null);
    if (hit) return hit;
    try {
      const r = await fetch(req);
      if (r && r.ok) caches.open(CACHE).then(c => c.put(req, r.clone())).catch(() => {});
      return r;
    } catch (_) {
      return new Response('', { status: 504 });
    }
  })());
});
