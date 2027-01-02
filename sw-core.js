// sw-core.js — الغلاف اللي بيشتغل أوفلاين.
// متحمّل من sw.js ومن firebase-messaging-sw.js، عشان أي واحد فيهم يبقى مسيطر
// الصفحة تفضل شغالة من غير نت.
const C = "emyay-v51";
const SHELL = ["./", "./index.html", "./admin.html", "./data.js", "./manifest.webmanifest",
  "./icon.svg", "./icon-180.png", "./icon-192.png", "./icon-512.png", "./icon-maskable-512.png",
  "./css/style.css", "./js/app.js", "./js/theme.js", "./js/cats.js", "./js/firebase.js", "./js/supabase.js",
  "./js/config.js", "./js/ga.js", "./js/admin.js", "./js/install.js", "./js/notify.js", "./js/market.js", "./js/promo.js", "./js/limits.js",
  "./vendor/firebase/firebase-app.js", "./vendor/firebase/firebase-auth.js",
  "./vendor/firebase/firebase-firestore.js", "./vendor/firebase/firebase-messaging.js"];
const CACHE_HOSTS = [self.location.host, "www.gstatic.com", "fonts.googleapis.com", "fonts.gstatic.com"];
const NET_MS = 3000;
const OFFLINE_HTML = '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">'
  + '<meta name="viewport" content="width=device-width,initial-scale=1"><title>خدمات امياي</title>'
  + '<style>body{margin:0;font-family:Tahoma,system-ui,sans-serif;background:#f2f5f2;color:#14231f;'
  + 'display:grid;place-items:center;min-height:100vh;text-align:center;padding:24px}'
  + 'h1{font-size:1.2rem;margin:0 0 8px}p{margin:0 0 18px;color:#5d6f69;font-size:.95rem;line-height:1.7}'
  + 'button{background:#0f4c45;color:#fff;border:0;border-radius:12px;padding:12px 22px;font:inherit;font-weight:700}'
  + '</style></head><body><div><h1>مفيش إنترنت دلوقتي</h1>'
  + '<p>الصفحة محتاجة تتحمّل مرة واحدة وانت متصل عشان تتخزن.<br>جرّب تاني بعد ما النت يرجع.</p>'
  + '<button onclick="location.reload()">جرّب تاني</button></div></body></html>';

async function precache() {
  const c = await caches.open(C);
  await Promise.all(SHELL.map(u => c.add(new Request(u, { cache: "reload" })).catch(() => {})));
}

self.addEventListener("install", e => {
  e.waitUntil(precache().then(() => self.skipWaiting()).catch(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== C).map(k => caches.delete(k)));
    await self.clients.claim();
    // بعد ما النسخة الجديدة تاخد الصفحة، بنقول للصفحات المفتوحة تعمل reload مرة واحدة
    // عشان ما تفضلش شغالة بكود قديم.
    try {
      const all = await self.clients.matchAll({ includeUncontrolled: true, type: "window" });
      all.forEach(function (cl) { try { cl.postMessage({ type: "emyay-updated", v: C }); } catch (x) {} });
    } catch (x) {}
  })());
});

self.addEventListener("message", e => {
  if (e.data && e.data.type === "precache") e.waitUntil(precache());
});

// بترجّع الرد من النت لو رجع في مدة قصيرة، وإلا من الكاش. عمرها ما تعلّق الصفحة.
async function freshOrCache(req, cache, ms) {
  const hit = await cache.match(req, { ignoreSearch: true });
  const net = fetch(req, req.mode === "navigate" ? { cache: "no-store" } : undefined)
    .then(r => {
      if (r && (r.ok || r.type === "opaque")) {
        const copy = r.clone();
        cache.put(req, copy).catch(() => {});
      }
      return r;
    })
    .catch(() => null);
  if (!hit) {
    const r = await net;
    return r || null;
  }
  const fresh = await Promise.race([net, new Promise(res => setTimeout(() => res(null), ms || NET_MS))]);
  return fresh || hit;
}

async function handleNav(req) {
  const cache = await caches.open(C);
  const r = await freshOrCache(req, cache, NET_MS);
  if (r && r.ok) {
    if (req.mode === "navigate") {
      const copy = r.clone();
      cache.put("./index.html", copy).catch(() => {});
    }
    return r;
  }
  const shell = await cache.match("./index.html") || await cache.match("./") || await cache.match("./index.html", { ignoreSearch: true });
  if (shell) return shell;
  return new Response(OFFLINE_HTML, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  let url;
  try { url = new URL(req.url); } catch (x) { return; }
  if (!CACHE_HOSTS.includes(url.host)) return; // Firebase و غيره يروحوا للنت على طول
  if (req.mode === "navigate") { e.respondWith(handleNav(req)); return; }

  const p = url.pathname;
  const isCode = /\.(css|js|html)$/.test(p) || p === "/" || p.endsWith("/");
  const isMedia = /\.(png|svg|jpe?g|webp|gif|ico|woff2?|ttf)$/.test(p);
  if (isCode) {
    e.respondWith((async () => {
      const cache = await caches.open(C);
      // الكود: النت الاول من غير مهلة تنافس الكاش، عشان اي تحديث يوصل فورا.
      try {
        const r = await fetch(req, { cache: "no-store" });
        if (r && r.ok) { const copy = r.clone(); cache.put(req, copy).catch(() => {}); return r; }
      } catch (x) {}
      const hit = await cache.match(req, { ignoreSearch: true });
      return hit || new Response("", { status: 504, statusText: "offline" });
    })());
    return;
  }
  if (isMedia) {
    e.respondWith((async () => {
      const cache = await caches.open(C);
      const hit = await cache.match(req, { ignoreSearch: true });
      const net = fetch(req).then(r => {
        if (r && (r.ok || r.type === "opaque")) { const copy = r.clone(); cache.put(req, copy).catch(() => {}); }
        return r;
      }).catch(() => null);
      return hit || (await net) || new Response("", { status: 504 });
    })());
    return;
  }
  e.respondWith(fetch(req).catch(async () => (await caches.match(req)) || new Response("", { status: 504 })));
});
