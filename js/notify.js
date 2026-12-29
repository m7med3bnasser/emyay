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
// متصفح جوه تطبيق (فيسبوك/إنستجرام/ماسنجر/تيك توك/WebView أندرويد) مش بيدّي إشعارات،
// فمنعرضش زرار مش هيعمل حاجة. ملاحظة التثبيت في install.js بتقول لهم يفتحوا من سفاري أو كروم.
function isInApp() {
  const ua = navigator.userAgent || "";
  return /FBAN|FBAV|FB_IAB|FB4A|FB_APP|Messenger|Instagram|musical_ly|BytedanceWebview|TikTok/i.test(ua) ||
    (/Android/i.test(ua) && /;\s*wv\)/i.test(ua));
}
function isInstalled() {
  return isStandalone();
}
export function status() {
  if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) return "unsupported";
  if (isIOS() && !isInstalled()) return "ios-install";
  if (Notification.permission === "granted") return "granted";
  if (Notification.permission === "denied") return "denied";
  return "default";
}


// هل الصفحة شغالة كتطبيق متثبت على الشاشة الرئيسية (شرط Web Push على الآيفون)؟
function isStandalone() {
  try {
    if (navigator.standalone === true) return true;
    if (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) return true;
  } catch (e) {}
  return false;
}

// لو التسجيل فشل، بنكتب السبب في devices باسم ERR_sa<0|1>_<كود> عشان نقدر نشوفه من غير ما حد يقرأ رسالة.
async function recordFail(err) {
  try {
    const f = await tag("init", DB.init());
    if (!f) return;
    const fsx = f.fs;
    const sa = isStandalone() ? 1 : 0;
    const raw = String((err && (err.code || err.name)) || "unknown").replace(/[^A-Za-z0-9_]/g, "_").slice(0, 50);
    const id = "ERR_sa" + sa + "_" + raw;
    await fsx.setDoc(fsx.doc(f.db, "devices", id), {
      t: id,
      p: isIOS() ? "ios" : (/Android/i.test(navigator.userAgent) ? "android" : "web"),
      ua: ("admin|err:" + (err && err.step ? "[" + err.step + "] " : "") + String((err && err.message) || "")).slice(0, 190),
      lang: String(navigator.language || "ar").slice(0, 12),
      at: fsx.serverTimestamp()
    });
  } catch (e2) {}
}
// بيعلّم الخطوة اللي فشلت عشان نعرف السبب بالظبط.
async function tag(name, p) {
  try { return await p; } catch (e) { try { e.step = name; } catch (x) {} throw e; }
}

async function enableInner(opts) {
  const st = status();
  if (st !== "default" && st !== "granted") throw Object.assign(new Error(st), { code: st });
  if (Notification.permission !== "granted") {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") throw Object.assign(new Error("denied"), { code: "denied" });
  }
  const f = await DB.init();
  if (!f) throw new Error("not-configured");
  // الموقع بيستخدم سوّيبر واحد على نفس النطاق (sw.js للتخزين وfirebase-messaging-sw.js للإشعارات).
  // لو طلبنا التوكن والسوّيبر الجديد لسه بيتفعّل، getToken بيفشل من غير ما يبان السبب.
  // سوّيبر واحد بس على النطاق: بنستخدم sw.js اللي مسجّل أصلاً بدل ما نسجّل ملف تاني.
  // آيفون بيرفض سوّيبر تاني على نفس النطاق ويرمي NetworkError: Load failed.
  let reg = null;
  try { reg = await tag("sw-get", navigator.serviceWorker.getRegistration("/")); } catch (e0) { reg = null; }
  if (!reg) {
    try {
      reg = await tag("sw-register", navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }));
    } catch (e1) {
      // لو التسجيل فشل بس فيه تسجيل موجود بالفعل، بنكمل بيه.
      const r = await tag("sw-fallback", Promise.race([
        navigator.serviceWorker.ready.then(function (x) { return x; }).catch(function () { return null; }),
        new Promise(function (res) { setTimeout(function () { res(null); }, 10000); })
      ]));
      if (!r) throw e1;
      reg = r;
    }
  }
  const pending = reg.installing || reg.waiting;
  if (pending && pending.state !== "activated") {
    await new Promise(function (resolve) {
      const done = function () { if (pending.state === "activated") { pending.removeEventListener("statechange", done); resolve(); } };
      pending.addEventListener("statechange", done);
      setTimeout(resolve, 8000);
    });
  }
  reg = (await tag("sw-get", navigator.serviceWorker.getRegistration("./"))) || reg;
  await tag("sw-ready", navigator.serviceWorker.ready);
  const token = await tag("get-token", (async () => msgMod.getToken(msgMod.getMessaging(f.app), { vapidKey: VAPID, serviceWorkerRegistration: reg }))());
  if (!token) throw new Error("no-token");
  const { doc, setDoc, serverTimestamp } = f.fs;
  const platform = isIOS() ? "ios" : (/Android/i.test(navigator.userAgent) ? "android" : "web");
  await tag("save", (async () => setDoc(doc(f.db, "devices", token), {
    t: token,
    p: platform,
    ua: (opts && opts.admin ? "admin|" : "") + String(navigator.userAgent).slice(0, (opts && opts.admin ? 193 : 180)),
    lang: String(navigator.language || "ar").slice(0, 12),
    at: serverTimestamp()
  }))());
  return token;
}

export async function enable(opts) {
  try {
    return await enableInner(opts);
  } catch (err) {
    await recordFail(err);
    throw err;
  }
}

// تسجيل جهاز الأدمن عشان يوصله إشعار بأي خبر مقترح جديد.
export async function enableAdmin() {
  const st = status();
  if (st === "unsupported" || st === "denied") return null;
  if (Notification.permission !== "granted") return null;
  // بنعلّم جهازه في نفس مستند الجهاز (ua يبدأ بـ admin|) — مفيش مجموعة جديدة ولا قاعدة جديدة.
  return await enable({ admin: true });
}

// تسجيل جهاز الأدمن من لوحة الأدمن نفسها: بيطلب إذن الإشعارات لو لسه مش ممنوح،
// وبعدها بيسجّل نفس التوكن بعلامة admin| عشان الإشعارات الموجهة للأدمن توصله.
export async function registerAdminDevice() {
  const st = status();
  if (st === "unsupported" || st === "ios-install" || st === "denied") throw Object.assign(new Error(st), { code: st });
  return await enable({ admin: true });
}

// لو الإذن ممنوح والجهاز لسه مش مسجّل، بنحاول نسجّله لوحدنا مرة واحدة في كل فتحة.
// من غير أي دوس، ومن غير ما نسأل على إذن من جديد.
(async function silentRegister() {
  try {
    if (status() !== "granted") return;
    const K = "emyay-reg-try";
    try { if (sessionStorage.getItem(K) === "1") return; sessionStorage.setItem(K, "1"); } catch (e) {}
    await enable();
  } catch (e) {}
})();

// ربط الزرار لو موجود في الصفحة
const btn = document.getElementById("nbtn");
const note = document.getElementById("nmsg");
if (btn) {
  const st = status();
  if (isInApp() || st === "unsupported" || st === "denied" || st === "granted") {
    btn.hidden = true;
    if (note) note.hidden = true;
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
