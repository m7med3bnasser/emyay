// Offline shell: network first, fall back to the saved copy.
// Firestore traffic is NOT touched here — Firestore has its own offline cache.
const C = "emyay-v15";
const SHELL = ["./", "./index.html", "./admin.html", "./data.js", "./manifest.webmanifest", "./icon.svg",
  "./icon-180.png", "./icon-192.png", "./icon-512.png", "./icon-maskable-512.png",
  "./css/style.css", "./js/app.js", "./js/theme.js", "./js/cats.js", "./js/firebase.js", "./js/config.js", "./js/admin.js",
  "./vendor/firebase/firebase-app.js", "./vendor/firebase/firebase-auth.js", "./vendor/firebase/firebase-firestore.js"];
const CACHE_HOSTS = [location.host, "www.gstatic.com", "fonts.googleapis.com", "fonts.gstatic.com"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(C).then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {})))));
  self.skipWaiting();
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))));
  self.clients.claim();
});
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  if (!CACHE_HOSTS.includes(url.host)) return; // let Firebase/other APIs go straight to network
  const p = url.pathname;
  const fresh = p.endsWith(".js") || p.endsWith(".html") || p.endsWith("/") || e.request.mode === "navigate";
  e.respondWith(
    fetch(e.request, fresh ? { cache: "no-store" } : undefined).then(r => {
      if (r.ok || r.type === "opaque") { const copy = r.clone(); caches.open(C).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request).then(m => m || (e.request.mode === "navigate" ? caches.match("./index.html") : undefined)))
  );
});
