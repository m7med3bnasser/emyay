// إشعارات الويب: مفيش طلب إذن غير لما المستخدم يدوس الزرار بنفسه.
// على الآيفون لازم الموقع يكون متضاف للشاشة الرئيسية (iOS 16.4+)، وإلا بنقول له بالراحة.
import * as DB from "./firebase.js";
import * as msgMod from "../vendor/firebase/firebase-messaging.js";

// Web Push certificate (مفتاح عام، مش سر)
const VAPID = "BAqDcVGhokAZ2B8aXKlwdiSDhiJv63RnMTnmaAblscTBziUvbnoWRdVQ96_qS26FBP9ljc-3s9fTkA0D78xBGyI";
const SW_URL = "./firebase-messaging-sw.js";

function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
function isInstalled() {
  return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
}
export function status() {
  if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) return "unsupported";
  if (isIOS() && !isInstalled()) return "ios-install";
  if (Notification.permission === "granted") return "granted";
  if (Notification.permission === "denied") return "denied";
  return "default";
}

export async function enable() {
  const st = status();
  if (st !== "default" && st !== "granted") throw Object.assign(new Error(st), { code: st });
  if (Notification.permission !== "granted") {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") throw Object.assign(new Error("denied"), { code: "denied" });
  }
  const f = await DB.init();
  if (!f) throw new Error("not-configured");
  const reg = await navigator.serviceWorker.register(SW_URL, { scope: "./" });
  await navigator.serviceWorker.ready;
  const token = await msgMod.getToken(msgMod.getMessaging(f.app), { vapidKey: VAPID, serviceWorkerRegistration: reg });
  if (!token) throw new Error("no-token");
  const { doc, setDoc, serverTimestamp } = f.fs;
  const platform = isIOS() ? "ios" : (/Android/i.test(navigator.userAgent) ? "android" : "web");
  await setDoc(doc(f.db, "devices", token), {
    t: token,
    p: platform,
    ua: String(navigator.userAgent).slice(0, 180),
    lang: String(navigator.language || "ar").slice(0, 12),
    at: serverTimestamp()
  });
  return token;
}

// تسجيل جهاز الأدمن عشان يوصله إشعار بأي خبر مقترح جديد.
export async function enableAdmin() {
  const st = status();
  if (st === "unsupported" || st === "denied") return null;
  if (Notification.permission !== "granted") return null;
  const token = await enable();
  const f = await DB.init();
  if (!f) return token;
  const { doc, setDoc, serverTimestamp } = f.fs;
  await setDoc(doc(f.db, "adminDevices", token), { t: token, at: serverTimestamp() });
  return token;
}

// ربط الزرار لو موجود في الصفحة
const btn = document.getElementById("nbtn");
const note = document.getElementById("nmsg");
if (btn) {
  const st = status();
  if (st === "unsupported" || st === "denied" || st === "granted") {
    btn.hidden = true;
  } else {
    btn.hidden = false;
    if (st === "ios-install" && note) {
      btn.textContent = "🔔 فعّل الإشعارات";
      note.hidden = false;
      note.textContent = "على الآيفون: ضيف الموقع للشاشة الرئيسية الأول (زر المشاركة ← إضافة إلى الشاشة الرئيسية)، وبعدها افتحه من هناك وفعّل الإشعارات.";
    }
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      const old = btn.textContent;
      btn.textContent = "بنجهّز…";
      try {
        await enable();
        btn.hidden = true;
        if (note) { note.hidden = false; note.textContent = "الإشعارات مفعّلة ✅"; }
      } catch (e) {
        const c = (e && e.code) || "";
        if (c === "ios-install" && note) {
          note.hidden = false;
          note.textContent = "على الآيفون: ضيف الموقع للشاشة الرئيسية الأول (زر المشاركة ← إضافة إلى الشاشة الرئيسية)، وبعدها افتحه من هناك وفعّل الإشعارات.";
        } else if (c === "denied") {
          btn.hidden = true;
          if (note) { note.hidden = false; note.textContent = "الإشعارات متقفلة من إعدادات المتصفح. تقدر تفتحها من هناك في أي وقت."; }
        } else {
          btn.disabled = false;
          btn.textContent = old;
          if (note) { note.hidden = false; note.textContent = "مش قادر أفعّل الإشعارات دلوقتي، جرّب تاني بعد شوية."; }
        }
      }
    });
  }
}
