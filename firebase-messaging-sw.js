// Service worker للإشعارات (FCM). بيشتغل والموقع مقفول أو في الخلفية.
// كل الملفات من الموقع نفسه، مفيش أي تحميل من برّه.
importScripts("./sw-core.js", "./vendor/firebase/firebase-app-compat.js", "./vendor/firebase/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyAId67_3YukFjSOCNbPimk7woVeT5HjWgI",
  authDomain: "news-13f29.firebaseapp.com",
  projectId: "news-13f29",
  storageBucket: "news-13f29.firebasestorage.app",
  messagingSenderId: "126791956987",
  appId: "1:126791956987:web:5da3d057245c6a58aeb35e"
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage(function (payload) {
  const n = payload.notification || {};
  const d = payload.data || {};
  const title = n.title || d.title || "خدمات امياي";
  const body = n.body || d.body || "";
  self.registration.showNotification(title, {
    body: body,
    icon: "./icon-192.png",
    badge: "./icon-192.png",
    dir: "rtl",
    lang: "ar",
    tag: d.tag || "emyay-news",
    data: { url: d.url || "./" }
  });
});

self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "./";
  e.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      for (let i = 0; i < list.length; i++) {
        if (list[i].url.indexOf(self.registration.scope) === 0) return list[i].focus();
      }
      return clients.openWindow(url);
    })
  );
});
