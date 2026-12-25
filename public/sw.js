// 网络优先策略（Network-First）+ 第三方 PDF/ZIP 引擎离线缓存（Cache-First）
const CACHE_NAME = "invoice-webapp-v41";
const CDN_CACHE_NAME = "invoice-cdn-v1";
const ASSETS = ["/", "/index.html", "/style.css?v=41", "/engine.js?v=41", "/city-skyline.js?v=41", "/workspace.js?v=41", "/app.js?v=41", "/manifest.json", "/icon-192.png"];

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE_NAME).then((c) => c.addAll(ASSETS)).catch(() => {})
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME && k !== CDN_CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.pathname.startsWith("/api/") || e.request.method !== "GET") return;

  // 第三方静态引擎（pdf-lib / pdf.js / jszip / cmaps）：缓存优先，首开后断网/弱网也可秒开使用
  if (url.hostname === "cdn.jsdelivr.net") {
    e.respondWith(
      caches.open(CDN_CACHE_NAME).then((cache) =>
        cache.match(e.request).then((cached) => {
          if (cached) return cached;
          return fetch(e.request).then((resp) => {
            if (resp && (resp.ok || resp.type === "opaque")) {
              cache.put(e.request, resp.clone()).catch(() => {});
            }
            return resp;
          });
        })
      )
    );
    return;
  }

  // 对同源静态文件始终绕过 HTTP 缓存优先走网络，断网时再回退缓存
  if (url.origin === self.location.origin) {
    e.respondWith(
      fetch(new Request(e.request, { cache: "no-store" }))
        .then((resp) => {
          if (resp && resp.ok) {
            const clone = resp.clone();
            caches.open(CACHE_NAME).then((c) => c.put(e.request, clone)).catch(() => {});
          }
          return resp;
        })
        .catch(() => caches.match(e.request))
    );
  }
});
