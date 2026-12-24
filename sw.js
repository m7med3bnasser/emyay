// الـ service worker بتاع التطبيق: بيحمّل الغلاف من sw-core.js
// وبيتعامل مع الإشعارات لو الـ subscription اتبعت له.
importScripts("./sw-core.js");

self.addEventListener("push", function (e) {
  let payload = {};
  try { payload = e.data ? e.data.json() : {}; } catch (x) { try { payload = { notification: { body: e.data.text() } }; } catch (y) {} }
  const n = payload.notification || {};
  const d = payload.data || {};
  const title = n.title || d.title || "خدمات امياي";
  const body = n.body || d.body || "";
  if (!title && !body) return;
  e.waitUntil(self.registration.showNotification(title, {
    body: body,
    icon: "./icon-192.png",
    badge: "./icon-192.png",
    dir: "rtl",
    lang: "ar",
    tag: d.tag || "emyay-news",
    data: { url: d.url || "./" }
  }));
});

self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "./";
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (let i = 0; i < list.length; i++) {
      if (list[i].url.indexOf(self.registration.scope) === 0) return list[i].focus();
    }
    return clients.openWindow(url);
  }));
});
