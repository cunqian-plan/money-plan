/* 钱程 PWA Service Worker v80 —— 缓存秒开 + 前台查版本 + 更新提示；
   随 index.html v256 同步升级（① 固定资产购入时间到「日」，折旧按实际持有天数算；
   ② 出售固定资产自动记账：回款（售价−税费−中介费）记「其他收入 › 二手」到回款账户并标「不计收支」，
   还挂着没还完的房贷/车贷按出售当月剩余本金记一笔还贷支出，随后把该贷款销账——结清月起不再生成月供、不再提醒；
   ③ 删除出售记录会完整撤销这些账单、把资产放回明细并取消贷款结清）。
   数据在 IndexedDB 里未就绪时先显示「正在读取本机数据…」遮罩，数据到位一次性画对）。
   navigate 一律缓存优先，下拉刷新也秒开；断网回缓存，绝不白屏。
   更新完全交给前台 JS 探测：带唯一参数取服务器 index.html 比对 APP_VER，发现新版弹提示，
   由前台写缓存 + skipWaiting + reload。 */
const CACHE = 'money-plan-v256';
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
    /* v206：写入前校验完整性——残缺文件（上传中断）绝不能进缓存 */
    const okTxt = t => /APP_VER\s*=\s*['"]v\d+/.test(t) && t.length > 500000;
    try {
      const r = await fetch('./index.html', { cache: 'reload' });
      const t = r && r.ok ? await r.text() : '';
      if (okTxt(t)) { await c.put('./index.html', new Response(t, r)); }
      else throw 0;
    } catch (_) { try { await c.add('./index.html'); } catch (_e) {} }
    try {
      const r2 = await fetch('./index.html', { cache: 'reload' });
      const t2 = r2 && r2.ok ? await r2.text() : '';
      if (okTxt(t2)) { await c.put('page', new Response(t2, r2)); }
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

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (_) { return; }
  if (url.origin !== self.location.origin) return;

  /* ---- 页面导航：一律缓存优先（v199）----
     不再区分「点开」与「下拉刷新/刷新按钮」：任何导航都先给缓存页面（秒开、断网可用）。
     更新完全交给前台 JS 的版本探测——带唯一参数请求服务器 index.html 比对 APP_VER，
     发现新版弹「立即使用」，由前台写缓存 + skipWaiting + reload，稳定可控。
     缓存为空（首次安装）才走网络。 */
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const cached = await cachedPage();
      if (cached) return cached;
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
  if (e && (e.data === 'SKIP_WAITING' || (e.data && e.data.type === 'SKIP_WAITING'))) self.skipWaiting();
});
//（注：内容由AI生成）
