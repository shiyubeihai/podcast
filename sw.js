/* 播客台 Service Worker
 * 只缓存外壳（html / manifest / 图标）。
 * library.json 和音频始终走网络，避免读到过期的签名地址。
 * 改 index.html 后必须把 VERSION +1，否则手机上还是旧版。
 */
const VERSION = '2.9.114';
const CACHE = 'podcast-' + VERSION;

const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png?v=2',
  './icons/icon-512.png?v=2',
  './icons/icon-maskable-512.png?v=2'
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(ASSETS).catch(() => {}))
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== location.origin) return;
  if (url.protocol === 'blob:') return;

  // 清单和音频：只用网络，禁止缓存
  if (/\/library\.json$/.test(url.pathname)) {
    e.respondWith(fetch(req, { cache: 'no-store' }));
    return;
  }

  // 音频不经过 SW：要不要存到手机由播放器自己决定（IndexedDB）
  if (/\.(mp3|m4a|wav|ogg)$/i.test(url.pathname)) return;

  // 页面导航：网络和缓存赛跑，3 秒没响应就先用缓存，后台继续更新缓存
  if (req.mode === 'navigate') {
    const net = fetch(req, { cache: 'no-store' })
      .then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('./index.html', copy)).catch(() => {});
        }
        return res;
      });
    e.waitUntil(net.catch(() => {}));
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match('./index.html') || await cache.match('./');
      if (!cached) return net;
      const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 3000));
      const winner = await Promise.race([net.catch(() => null), timeout]);
      return winner || cached;
    })());
    return;
  }

  // 静态资源：缓存优先
  e.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      });
    })
  );
});
