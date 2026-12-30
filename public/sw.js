// 原子更新：新版本核心资源全部取得后才激活，保留上一版离线降级。
const CACHE_NAME = "invoice-webapp-v60";
const PREVIOUS_CACHE = "invoice-webapp-v59";
const CDN_CACHE_NAME = "invoice-cdn-v1";
const ASSETS = ["/", "/index.html", "/style.css?v=60", "/engine.js?v=60", "/city-skyline.js?v=60", "/workspace.js?v=60", "/app.js?v=60", "/manifest.json", "/icon-192.png", "/vendor/pdf-lib.min.js?v=60", "/vendor/pdf.min.js?v=60", "/vendor/pdf.worker.min.js?v=60", "/vendor/jszip.min.js?v=60"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then(c=>c.addAll(ASSETS.map(url=>new Request(url,{cache:"reload"})))).then(()=>self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith("invoice-webapp-v")&&k!==CACHE_NAME&&k!==PREVIOUS_CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});

async function cacheMatch(req) {
  return (await (await caches.open(CACHE_NAME)).match(req)) || (await (await caches.open(PREVIOUS_CACHE)).match(req));
}

async function networkFirst(req, navigation, event) {
  const ctrl=new AbortController();
  const timer=setTimeout(()=>ctrl.abort(),8000);
  try {
    const response=await fetch(new Request(req,{cache:"no-store",signal:ctrl.signal}));
    if(!response.ok)throw new Error("http");
    const c=await caches.open(CACHE_NAME);
    const clone=response.clone();
    event.waitUntil(c.put(req,clone).catch(()=>{}));
    return response;
  } catch (_) {
    const cached=await cacheMatch(req) || (navigation ? await cacheMatch("/") || await cacheMatch("/index.html") : null);
    if(cached)return cached;
    return navigation ? new Response("<!doctype html><html lang=zh-CN><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><p style='font:16px system-ui;padding:18px'>当前网络暂时无法加载发票助手，请<a href='/'>刷新重试</a>。本地发票数据未清除。</p></html>",{status:503,headers:{"Content-Type":"text/html;charset=utf-8","Cache-Control":"no-store"}}) : new Response("",{status:503});
  } finally { clearTimeout(timer); }
}

self.addEventListener("fetch", (e) => {
  const url=new URL(e.request.url);
  if(url.pathname.startsWith("/api/")||e.request.method!=="GET")return;
  if(url.hostname==="cdn.jsdelivr.net"){
    e.respondWith(caches.open(CDN_CACHE_NAME).then(async c=>{
      const old=await c.match(e.request);if(old)return old;
      const r=await fetch(e.request);if(r.ok||r.type==="opaque"){e.waitUntil(c.put(e.request,r.clone()).catch(()=>{}));}return r;
    }));
    return;
  }
  if(url.origin!==self.location.origin)return;
  if(url.pathname.startsWith("/vendor/ocr-v5/")||url.pathname.startsWith("/vendor/pdfjs-data/")){
    // 大模型按需下载，避免PWA升级时强制拉取12MB；缓存后断网也可进行OCR。
    e.respondWith(caches.open("invoice-ocr-v5").then(async c=>{
      const old=await c.match(e.request);if(old)return old;
      const response=await fetch(e.request);
      if(response.ok)e.waitUntil(c.put(e.request,response.clone()).catch(()=>{}));
      return response;
    }));
    return;
  }
  const isNavigation=e.request.mode==="navigate";
  // 带版本号的资源固定为同一发布版本，避免旧 HTML 混用新 JS。
  if(!isNavigation && url.searchParams.has("v")){
    e.respondWith(cacheMatch(e.request).then(old=>old||networkFirst(e.request,false,e)));
  }else e.respondWith(networkFirst(e.request,isNavigation,e));
});
