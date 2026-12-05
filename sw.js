/* 存钱计划 PWA Service Worker v35 —— 缓存秒开 + 后台查版本 + 更新提示；
   下拉刷新（reload/no-cache）仍走网络拿最新；断网回缓存，绝不让页面白屏。
   v156 之前为「联网优先」（每次打开都要重下 883KB，慢网白屏几秒）；
   v157 改为秒开：先给缓存里的页面，后台静默比对版本号，发现新版更新缓存并通知页面弹提示。 */
const CACHE = 'money-plan-v35';
const CORE = ['./', 'manifest.json', 'icon-192.png', 'icon-512.png', 'icon-180.png'];

/* 从 HTML 文本里抠版本号（APP_VER='v180'），用于激活时对比新旧缓存里的页面版本 */
function pageVer(txt) {
  const m = String(txt || '').match(/APP_VER\s*=\s*['"]([^'"]+)['"]/);
  return m ? parseInt((m[1].match(/\d+/) || ['0'])[0], 10) : -1;
}

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    /* 逐个缓存，某个资源 404 也不影响其余资源（index.html 单独处理见下） */
    for (const u of CORE) {
      try { await c.add(u); } catch (_) {}
    }
    /* v181 修复：页面副本强制绕过 HTTP 缓存取服务器最新版。
       以前 fetch('./index.html') 会命中浏览器 HTTP 缓存——托管服务器对页面带缓存头时，
       新 Service Worker 一装就把旧版页面存进了新缓存（版本回退的直接原因之一）。 */
    try {
      const r = await fetch('./index.html', { cache: 'reload' });
      if (r && r.ok) await c.put('./index.html', r.clone());
      else throw 0;
    } catch (_) { try { await c.add('./index.html'); } catch (_e) {} }
    try {
      const r2 = await fetch('./index.html', { cache: 'reload' });
      if (r2 && r2.ok) await c.put('page', r2.clone());
    } catch (_) {}
    await self.skipWaiting();
  })());
});

/* v181 修复：激活时先「抢救」页面再清理旧缓存。
   场景回放：新版页面经网络写入旧缓存 → 新 SW 激活删除旧缓存 → 新缓存里只有 HTTP 缓存给的旧页 → 重开回退。
   现在删除前扫描所有旧缓存的页面副本，把版本号最大的搬到新缓存，保证重开永远不比之前旧。 */
async function rescueNewestPage(ks) {
  try {
    let bestTxt = '', bestVer = -1;
    for (const k of ks) {
      if (k === CACHE) continue;
      const c = await caches.open(k);
      for (const key of ['page', './index.html', './']) {
        const h = await c.match(key).catch(() => null);
        if (!h) continue;
        const t = await h.text();
        const v = pageVer(t);
        if (v > bestVer) { bestVer = v; bestTxt = t; }
      }
    }
    if (!bestTxt) return;
    const c = await caches.open(CACHE);
    let curVer = -1;
    const cur = await c.match('page').catch(() => null);
    if (cur) curVer = pageVer(await cur.text());
    if (bestVer > curVer) {
      const r = new Response(bestTxt, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      await c.put('page', r.clone()).catch(() => {});
      await c.put('./index.html', r.clone()).catch(() => {});
      await c.put('./', r.clone()).catch(() => {});
    }
  } catch (_) {}
}

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const ks = await caches.keys();
    await rescueNewestPage(ks);   /* 先搬最新页，再删旧缓存 */
    await Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k).catch(() => {})));
    await self.clients.claim();
  })());
});

/* 从缓存里取页面副本（固定 key 优先，兼容老位置） */
async function cachedPage() {
  try {
    const c = await caches.open(CACHE);
    for (const key of ['page', './index.html', './']) {
      const h = await c.match(key);
      if (h) return h;
    }
  } catch (_) {}
  return null;
}

/* 断网兜底：优先缓存副本，最后给友好提示而不是白屏 */
async function offlinePage() {
  const h = await cachedPage();
  if (h) return h;
  return new Response('当前无网络，且本机还没有可用的离线缓存。请联网打开一次本页面后即可离线使用。',
    { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}

/* 从 HTML 文本里抠版本号：APP_VER='v157' */
function verOf(txt) {
  const m = String(txt || '').match(/APP_VER\s*=\s*['"](v?\d+(?:\.\d+)?)['"]/);
  return m ? m[1] : '';
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  if (url.origin !== self.location.origin) return;

  /* ---- 页面导航 ---- */
  if (req.mode === 'navigate') {
    /* 用户主动刷新（下拉刷新 / 刷新按钮 / Ctrl+F5）：网络优先，保证拿到最新版。
       浏览器刷新会把 request.cache 设为 reload 或 no-cache，以此区分「点开」与「刷新」。 */
    const forceNet = req.cache === 'reload' || req.cache === 'no-cache';
    e.respondWith((async () => {
      if (forceNet) {
        try {
          const r = await fetch(req);
          if (r && r.ok) caches.open(CACHE).then(c => c.put('page', r.clone())).catch(() => {});
          return r;
        } catch (_) { return offlinePage(); }
      }
      /* 正常点开：缓存优先——立即返回缓存页面（秒开）。
         版本检查由页面前台 JS 负责（带唯一参数绕过本 SW 缓存，稳定可靠），
         SW 后台异步任务在 respondWith 后可能被浏览器终止，故不放这里。 */
      const cached = await cachedPage();
      if (cached) return cached;
      /* 缓存为空（首次安装）：走网络，并写入缓存供下次秒开 */
      try {
        const r = await fetch(req);
        if (r && r.ok) caches.open(CACHE).then(c => c.put('page', r.clone())).catch(() => {});
        return r;
      } catch (_) { return offlinePage(); }
    })());
    return;
  }

  /* ---- 其他静态资源：缓存优先，没有则走网络 ---- */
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

/* 页面请求跳过等待（预留） */
self.addEventListener('message', e => {
  if (e && e.data === 'SKIP_WAITING') self.skipWaiting();
});
