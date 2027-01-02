// لوحة الأدمن — admin panel (requests, news, services, seeding).
import * as DB from "./firebase.js";
import * as SB from "./supabase.js";
import { CATS } from "./cats.js";
import { enableAdmin, registerAdminDevice as registerAdminToken, status as pushStatus } from "./notify.js";

const $ = i => document.getElementById(i);
const esc = s => String(s ?? "").replace(/[&<>"]/g, m => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[m]));
const ms = t => typeof t === "number" ? t : typeof t === "string" ? (Date.parse(t) || 0) : (t && typeof t.toMillis === "function" ? t.toMillis() : 0);
const fmt = t => { const v = ms(t); return v ? new Date(v).toLocaleString("ar-EG") : "" };
function toast(m){const t=$("toast");t.textContent=m;t.classList.add("on");setTimeout(()=>t.classList.remove("on"),3000)}
function show(v){["boot","login","noadmin","panel"].forEach(x=>$("v-"+x).hidden=x!==v)}
const norm = s => String(s).toLowerCase().replace(/[\u064B-\u0652\u0640]/g,"").replace(/[أإآ]/g,"ا").replace(/ى/g,"ي").replace(/ة/g,"ه");

document.querySelectorAll("select.cats").forEach(s => s.innerHTML = CATS.map(c => "<option>"+c[0]+"</option>").join(""));

// حالة الصفحة: تتعرّف قبل أي استدعاء، عشان مفيش قراءة لمتغير لسه ما اتعملش.
let f = null, pollTimer = null, services = [], news = [], reqs = [], newsReqs = [], mkPend = [], mkAct = [];
let liveOn = false;
function startLive(){ if (liveOn || document.hidden) return; listen(); liveOn = true; }
function stopLive(){ if(!liveOn) return; if (pollTimer) { clearInterval(pollTimer); pollTimer = null } liveOn=false; }
document.addEventListener("visibilitychange", () => { document.hidden ? stopLive() : startLive(); });
let ready = null;

if (!SB.configured) {
  $("msg").innerHTML = '<div class="alert">Supabase مش متوصل لسه. املا الإعدادات في <code>js/config.js</code>.</div>';
} else {
  ready = start();
}

async function start() {
  try {
    f = await DB.init();
  } catch (e) {
    console.error(e);
    $("msg").innerHTML = '<div class="alert">مش قادر أحمّل Firebase: ' + esc((e && e.message) || e) + '</div>';
    show("login");
    return null;
  }
  // رجوع من تحويل جوجل (تسجيل دخول أو ربط) — من غير ما نعطّل عرض الصفحة
  const redirectDone = (async () => { try {
    const r = await DB.redirectResult();
    if (r && r.operationType === "link") toast("اتربط ✅ الدخول بجوجل شغال دلوقتي");
    // رجعنا من التحويل من غير أي نتيجة: نقول للمستخدم بدل ما نرجّعه للفورم في سكوت.
    if (!r && !f.auth.currentUser && sessionStorage.getItem("g-redirect")) {
      msg("الدخول بجوجل ما كمّلش. جرّب تدوس الزرار تاني، ولو حصل نفس الحاجة قوللي عشان أظبطه.");
    }
    try { sessionStorage.removeItem("g-redirect"); } catch (x) {}
  } catch (e) { try { sessionStorage.removeItem("g-redirect"); } catch (x) {} googleError(e); } })();

  const { onAuthStateChanged } = f.au;
  onAuthStateChanged(f.auth, async user => {
    stopLive();
    if (!user) return show("login");
    let ok = false;
    try { ok = await SB.isAdmin(user.uid) } catch (e) { console.error(e) }
    if (!ok) { $("uid").textContent = user.uid; return show("noadmin") }
    show("panel"); startLive(); syncGoogleLink(); registerAdminDevice();
    // اسم الأدمن الحالي في الترويسة: من مستند admins/{uid} في Firestore (حقل name).
    // بيتجاب بعد ما اللوحة تعرض، عشان تحميل فايرستور ما يزنش على تحميل البيانات.
    setTimeout(() => { loadAdminName(user.uid).catch(() => {}) }, 1500);
  });
  return f;
}

// اسم الأدمن في الترويسة — بيتنادي بعد عرض اللوحة (شوف start()).
async function loadAdminName(uid) {
  try {
    const { db, fs } = await DB.getDb();
    const { doc, getDoc } = fs;
    const snap = await getDoc(doc(db, "admins", uid));
    const nm = snap.exists() ? String(snap.data().name || "").trim() : "";
    const w = $("who");
    if (w) { if (nm) { w.textContent = nm + " · "; w.hidden = false } else { w.hidden = true } }
  } catch (e) {}
}

// أي معالج بيتنادى ممكن يشتغل قبل ما Firebase يخلص تحميل: نستناه الأول.
function msg(t) { $("msg").innerHTML = '<div class="alert">' + esc(t) + '</div>'; }

// أخطاء جوجل بلغة مفهومة بدل رسايل إنجليزي.
function googleError(e) {
  const c = (e && e.code) || "";
  console.error(e);
  if (c === "auth/popup-closed-by-user" || c === "auth/cancelled-popup-request" || c === "auth/no-auth-event") return;
  if (c === "auth/account-exists-with-different-credential") {
    const em = (e && e.customData && e.customData.email) || "";
    if (em) { const i = document.querySelector('#lf input[name="email"]'); if (i) i.value = em; }
    return msg("الإيميل ده متسجل قبل كده بكلمة سر. دخّل بكلمة السر من الفورم تحت مرة واحدة، وبعدها هيظهرلك في اللوحة زرار «اربط الدخول بجوجل» — دوسة واحدة وخلاص.");
  }
  if (c === "auth/credential-already-in-use") return msg("حساب جوجل ده مربوط بحساب تاني. دخّل بكلمة السر الأول واربط من اللوحة.");
  if (c === "auth/requires-recent-login") return msg("لازم تدخل بكلمة السر تاني قبل ما نربط جوجل.");
  if (c === "auth/network-request-failed") return toast("مشكلة في الاتصال، جرّب تاني");
  if (c === "auth/unauthorized-domain") return msg("الدومين ده مش مسموح في إعدادات Firebase.");
  if (c === "auth/operation-not-allowed") return msg("الدخول بجوجل مش متفعّل في Firebase.");
  return msg("مش قادر أدخلك بجوجل: " + ((e && (e.code || e.message)) || e));
}

// بلوك «اربط جوجل» يظهر بس لو الحساب داخل بكلمة سر وجوجل مش مربوط.
function syncGoogleLink() {
  const el = $("glink"); if (!el) return;
  const u = f && f.auth ? f.auth.currentUser : null;
  const linked = !!(u && (u.providerData || []).some(p => p.providerId === "google.com"));
  el.hidden = !u || linked;
}

async function waitReady() {
  if (f) return f;
  if (ready) { try { await ready } catch (e) { console.error(e) } }
  return f;
}

// الدخول بكلمة السر: الكود كله موجود زي ما هو، والفورم مخفي بس.
// لو رجّعت الباسورد للاكونت، خلي القيمة true وارجع الفورم.
const SHOW_PASSWORD_FORM = true;
if (!SHOW_PASSWORD_FORM) {
  const lf = $("lf"); if (lf) lf.hidden = true;
  const gm = $("gmsg"); if (gm) gm.hidden = true;
  const pn = $("pwnote"); if (pn) pn.hidden = false;
}

const GB = $("gbtn");
// جوجل مش شغال على سفاري في الآيفون: الـ handler على دومين تاني وSafari بيرجع الصفحة
// من غير نتيجة. فبنشيل الزرار هناك ونقول له يدخل بالإيميل وكلمة السر.
if (GB) GB.addEventListener("click", () => {
  const b = GB;
  if (b.dataset.busy) return;
  b.dataset.busy = "1"; b.disabled = true; $("gmsg").textContent = "بفتح جوجل…";
  // من غير await قبل النداء: عشان النافذة تتفتح جوه ضغطة المستخدم.
  DB.signInWithGoogle()
    .catch(googleError)
    .finally(() => { delete b.dataset.busy; b.disabled = false; $("gmsg").textContent = "أو بالإيميل وكلمة السر"; });
});

$("lf").addEventListener("submit", async e => {
  e.preventDefault();
  const d = new FormData(e.target);
  await waitReady();
  if (!f) return toast("مش قادر أوصل لـ Firebase، جرّب تحديث الصفحة");
  try { await f.au.signInWithEmailAndPassword(f.auth, d.get("email"), d.get("pw")) }
  catch (err) {
    console.error(err);
    if (!f) return toast("مش قادر أوصل لـ Firebase، جرّب تحديث الصفحة");
    var code = (err && err.code) || "";
    if (code === "auth/network-request-failed" || code === "auth/internal-error") return toast("مشكلة في الاتصال، جرّب تاني");
    toast("الإيميل أو كلمة السر غلط");
  }
});

// بنقرأ من Supabase كل 20 ثانية وطول ما اللوحة مفتوحة (بيتوقف لما التاب يتخفي).
async function refresh() {
  try {
    const [r, n, ns, sv, mp, ma] = await Promise.all([SB.adminRequests(), SB.adminNews(), SB.adminNewsRequests(), SB.adminServices(), SB.adminMarketPending(), SB.adminMarketActive()]);
    reqs = (r || []).sort((a, b) => ms(b.at) - ms(a.at));
    news = n || [];
    newsReqs = (ns || []).sort((a, b) => ms(b.at) - ms(a.at));
    services = (sv || []).sort((a, b) => (a.ord || 0) - (b.ord || 0));
    mkPend = (mp || []).sort((a, b) => ms(b.at) - ms(a.at));
    mkAct = (ma || []).sort((a, b) => ms(b.at) - ms(a.at));
    renderReqs(); renderNreqs(); renderNews(); renderSvcs(); renderMkt();
    const si = $("seedinfo");
    if (si) si.textContent = "في قاعدة البيانات: " + services.length + " نشاط · في data.js: " + (window.SERVICES || []).length;
  } catch (e) {
    console.error(e);
    toast("مش قادر أقرأ البيانات: " + ((e && e.message) || e));
  }
}
function listen() {
  if (pollTimer) return;
  refresh();
  pollTimer = setInterval(refresh, 20000);
}

// عدّاد الطلبات المستنية: في الهيدر وفي عنوان التاب.
function updateBadge() {
  const n = (reqs ? reqs.length : 0) + (newsReqs ? newsReqs.length : 0) + (mkPend ? mkPend.length : 0);
  const b = $("pbadge");
  if (b) { b.textContent = n > 99 ? "99+" : String(n); b.hidden = n === 0; }
  document.title = (n > 0 ? "(" + n + ") " : "") + "لوحة الأدمن — خدمات امياي";
}

// بنسجّل جهاز الأدمن مرة واحدة بعد الدخول (لو الإشعارات مفعّلة أصلًا).
let adminDeviceDone = false;
async function registerAdminDevice() {
  if (adminDeviceDone) return;
  adminDeviceDone = true;
  try { await enableAdmin() } catch (e) { console.error("admin device", e) }
}

// ---------- إشعارات الموبايل ----------
// الأدمن بيسجّل جهازه من هنا، وبعد كده إشعارات «to=admin» بتوصل له.
const PUSH_TXT = {
  enabled: "الإشعارات مفعّلة على الجهاز ده ✅ هتجيلك إشعارات الأخبار وأسعار الذهب.",
  off: "الإشعارات مش مفعّلة على الجهاز ده. دوس الزرار تحت عشان تجيلك إشعارات الأخبار وأسعار الذهب.",
  asking: "بنسأل المتصفح على الإذن… لو ظهرت رسالة اختار «السماح».",
  denied: "الإشعارات متقفلة من إعدادات المتصفح. افتح إعدادات الموقع في المتصفح واسمح بالإشعارات، وبعدها احدّث الصفحة.",
  "ios-install": "على الآيفون: ضيف الموقع للشاشة الرئيسية الأول (زر المشاركة ← إضافة إلى الشاشة الرئيسية)، وبعدها افتحه من هناك وفعّل الإشعارات.",
  unsupported: "المتصفح ده مش بيدعم الإشعارات."
};
function renderPush() {
  const b = $("pushbtn"), s = $("pushstate");
  if (!b || !s) return;
  let st = "unsupported";
  try { st = pushStatus() } catch (e) {}
  const txt = st === "granted" ? PUSH_TXT.enabled : (st === "denied" ? PUSH_TXT.denied : (st === "ios-install" ? PUSH_TXT["ios-install"] : (st === "unsupported" ? PUSH_TXT.unsupported : PUSH_TXT.off)));
  s.textContent = txt;
  b.hidden = !(st === "default" || st === "granted" || st === "ios-install");
  if (st === "granted") b.textContent = "🔄 سجّل الجهاز تاني";
}
const pb = $("pushbtn");
if (pb) {
  pb.addEventListener("click", async () => {
    const s = $("pushstate");
    pb.disabled = true; s.textContent = PUSH_TXT.asking;
    try { await registerAdminToken(); toast("الإشعارات مفعّلة ✅"); }
    catch (e) {
      const c = (e && e.code) || "";
      toast(c === "denied" ? "الإشعارات متقفلة من المتصفح" : c === "ios-install" ? "على الآيفون ضيف الموقع للشاشة الرئيسية الأول" : "مش قادر أفعّل الإشعارات، جرّب تاني");
    } finally { pb.disabled = false; renderPush(); }
  });
  renderPush();
}

// ---------- Requests ----------
function renderReqs() {
  $("rc").textContent = reqs.length ? "(" + reqs.length + ")" : ""; updateBadge();
  $("reqs").innerHTML = reqs.map(r => '<div class="adm"><h3>' + esc(r.n) + '</h3>' +
    (r.o ? '<p>👤 صاحب النشاط: <b>' + esc(r.o) + '</b></p>' : '<p class="muted">👤 صاحب النشاط: مش مكتوب</p>') +
    '<p><span class="tag">' + esc(r.c) + '</span> 📞 ' + esc(r.p) + '</p><p>📍 ' + esc(r.a) + '</p>' + (r.d ? '<p>' + esc(r.d) + '</p>' : '') +
    '<p class="muted">' + fmt(r.at) + '</p>' +
    '<div class="btns"><button class="btn pri" data-act="approve" data-id="' + r.id + '">✔ قبول ونشر</button><button class="btn red" data-act="reject" data-id="' + r.id + '">✖ رفض</button></div></div>').join("")
    || '<div class="empty">مفيش طلبات جديدة 🎉</div>';
}
async function approve(id) {
  const r = reqs.find(x => x.id === id); if (!r) return;
  await SB.approveRequest(r); toast("اتنشر في التطبيق ✅");
}
async function reject(id) {
  await SB.rejectRequest(id); toast("اترفض");
}

// ---------- Suggested news (user submissions) ----------
function renderNreqs() {
  const lbl = { urgent: "عاجل", death: "وفيات", news: "خبر" };
  $("nrc").textContent = newsReqs.length ? "(" + newsReqs.length + ")" : ""; updateBadge();
  $("nreqs").innerHTML = newsReqs.map(n => '<div class="adm"><h3>' + esc(n.t) + '</h3>' +
    '<p><span class="tag t-' + esc(n.type) + '">' + (lbl[n.type] || "خبر") + '</span></p>' +
    (n.b ? '<p>' + esc(n.b) + '</p>' : '') +
    '<p class="muted">' + fmt(n.at) + '</p>' +
    '<div class="btns"><button class="btn pri" data-act="approve-news" data-id="' + n.id + '">✔ نشر</button><button class="btn red" data-act="reject-news" data-id="' + n.id + '">✖ رفض</button></div></div>').join("")
    || '<div class="empty">مفيش أخبار مقترحة 🎉</div>';
}
async function approveNews(id) {
  const r = newsReqs.find(x => x.id === id); if (!r) return;
  await SB.approveNewsRequest(r);
  const ok = await pushNews(r.t, r.b, r.id);
  toast(ok ? "اتنشر الخبر ✅ والإشعار اتبعت" : "اتنشر الخبر ✅ بس الإشعار ما اتسجلش");
}
async function rejectNews(id) {
  await SB.rejectNewsRequest(id); toast("اترفض");
}

// ---------- إشعار فوري ----------
// بيحط الخبر في طابور pushQueue زي الأول، وبعدين بينادي دالة Supabase اللي بتشغّل
// الوركر على طول — يعني الإشعار بيمشي في نفس لحظة الموافقة مش بعد ٥ دقايق.
async function pushNews(title, body, newsId, tag) {
  if (!f) return false;
  let queued = false;
  try {
    const { db, fs } = await DB.getDb();
    const { addDoc, collection, serverTimestamp } = fs;
    await addDoc(collection(db, "pushQueue"), {
      title: String(title || "").trim().slice(0, 120),
      body: String(body || "").trim().slice(0, 300),
      newsId: newsId || "",
      tag: tag || ("news-" + (newsId || Date.now())),
      status: "pending",
      at: serverTimestamp()
    });
    queued = true;
  } catch (qe) { console.error(qe); }
  if (queued) await SB.triggerPushNow();
  return queued;
}

// ---------- News ----------
function renderNews() {
  const lbl = { urgent: "عاجل", death: "وفيات", news: "خبر" };
  $("newsl").innerHTML = news.map(n => '<article class="news"><div class="row"><span class="tag t-' + esc(n.type) + '">' + (lbl[n.type] || "خبر") + '</span><button class="del" data-act="del-news" data-id="' + n.id + '">حذف</button></div>' +
    '<time>' + fmt(n.at) + '</time><h3>' + esc(n.t) + '</h3><p>' + esc(n.b) + '</p></article>').join("") || '<div class="empty">مفيش أخبار.</div>';
}
$("nf").addEventListener("submit", async e => {
  e.preventDefault();
  await waitReady(); if (!f) return toast("مش قادر أوصل لـ Firebase، جرّب تحديث الصفحة");
  const fd = new FormData(e.target), d = Object.fromEntries(fd);
  const notify = !!fd.get("notify");
  // الأخبار بقت على Supabase، والإشعارات لسه على Firebase (pushQueue).
  const { addDoc, collection, serverTimestamp } = f.fs;
  try {
    const ref = await SB.addNews({ t: d.t.trim(), b: (d.b || "").trim(), type: d.type });
    // الإشعارات يدوية بس: بتتبعت لو علّم «بلّغ الناس»، وإلا مفيش أي إرسال.
    if (notify) {
      const ok = await pushNews(d.t, d.b, ref.id);
      toast(ok ? "اتنشر ✅ والإشعار اتبعت للقرية" : "اتنشر ✅ بس الإشعار ما اتسجلش");
    } else {
      toast("اتنشر الخبر ✅");
    }
    e.target.reset();
    await refresh();
  }
  catch (err) { console.error(err); toast("مشكلة في النشر: " + ((err && err.message) || err)) }
});

// ---------- سوق القرية ----------
// كل إعلان بيقف هنا لحد ما الأدمن يقبله أو يرفضه. القبول بينشر الإعلان في التطبيق
// وبيبعت إشعار للناس اللي مفعّلينه.
function renderMkt() {
  const c = $("mkc"); if (c) c.textContent = mkPend.length ? "(" + mkPend.length + ")" : "";
  const box = $("mktl"); if (!box) return;
  const row = (it, pending) => '<div class="adm">' +
    (it.thumb ? '<img src="' + it.thumb + '" alt="" style="width:100%;max-height:220px;object-fit:cover;border-radius:12px;margin-bottom:8px">' : '<p class="muted">من غير صورة</p>') +
    (Array.isArray(it.imgs) && it.imgs.length ? '<div class="admimgs">' + it.imgs.map(u => '<img src="' + u + '" alt="">').join("") + '<span class="muted">+' + it.imgs.length + ' صور</span></div>' : '') +
    '<h3>' + esc(it.t) + (it.ptxt ? ' <b style="color:var(--br)">' + esc(it.ptxt) + '</b>' : ' <b style="color:var(--br)">' + Number(it.price || 0).toLocaleString("en-EG") + ' جنيه</b>') + '</h3>' +
    '<p>👤 صاحب الحاجة: <b>' + (it.seller ? esc(it.seller) : 'مش مكتوب') + '</b></p>' +
    (it.note ? '<p>' + esc(it.note) + '</p>' : '') +
    '<p>📞 ' + esc(it.phone) + '</p>' +
    '<p class="muted">' + fmt(it.at) + '</p>' +
    (pending ? '<label class="mknotify"><input type="checkbox" data-notify="' + it.id + '"> 🔔 بلّغ الناس بإشعار لما تقبله</label>' : '') +
    '<div class="btns">' + (pending
      ? '<button class="btn pri" data-act="approve-mkt" data-id="' + it.id + '">✔ قبول ونشر</button><button class="btn red" data-act="reject-mkt" data-id="' + it.id + '">✖ رفض</button>'
      : '<button class="btn red" data-act="del-mkt" data-id="' + it.id + '">حذف</button>') +
    '</div></div>';
  const demo = mkAct.filter(x => x.cat === "demo").length;
  box.innerHTML = '<h2>مستنية الموافقة</h2>' + (mkPend.map(x => row(x, true)).join("") || '<div class="empty">مفيش إعلانات مستنية 🎉</div>') +
    '<h2>المنشورة في السوق</h2>' + (mkAct.map(x => row(x, false)).join("") || '<div class="empty">مفيش إعلانات منشورة.</div>') +
    (demo ? '<div class="adm"><h3>إعلانات الديمو</h3><p>في السوق دلوقتي ' + demo + ' إعلان ديمو (أرقامها 01000000000). لما تبدأ الإعلانات الحقيقية، امسحهم كلهم مرة واحدة من هنا.</p><div class="btns"><button class="btn red" data-act="del-demo">🗑 امسح إعلانات الديمو (' + demo + ')</button></div></div>' : "");
}
// الإشعار اختياري: الأدمن بيعلّم على «بلّغ الناس» قبل ما يقبل، ولو ما علّمش مفيش إشعار.
async function approveMkt(id) {
  const it = mkPend.find(x => x.id === id); if (!it) return;
  const box = document.querySelector('[data-notify="' + id + '"]');
  const notify = !!(box && box.checked);
  await SB.approveMarketItem(id);
  if (!notify) { toast("اتنشر في السوق ✅ (من غير إشعار)"); return }
  const pr = it.ptxt || (it.price ? Number(it.price).toLocaleString("en-EG") + " جنيه" : "");
  const ok = await pushNews(it.t, "سوق القرية: " + it.t + (pr ? " — " + pr : ""), "", "market-" + id);
  toast(ok ? "اتنشر في السوق ✅ والإشعار اتبعت" : "اتنشر في السوق ✅ بس الإشعار ما اتسجلش");
}

// ---------- Services ----------
let sq = "";
$("sq").addEventListener("input", e => { sq = norm(e.target.value); renderSvcs() });
function renderSvcs() {
  const r = services.filter(s => !sq || norm(s.n + " " + s.c + " " + (s.sp || "") + " " + (s.p || "")).includes(sq));
  $("scount").textContent = r.length + " نشاط" + (r.length > 60 ? " (أول 60 — استخدم البحث)" : "");
  $("svcl").innerHTML = r.slice(0, 60).map(s => '<div class="adm"><h3>' + esc(s.n) + (s.away ? ' <span class="tag">مخفي</span>' : '') + '</h3>' +
    '<p><span class="tag">' + esc(s.c) + '</span>' + (s.sp ? '<span class="tag">' + esc(s.sp) + '</span>' : '') + ' ' + esc(s.p || "") + '</p>' +
    '<div class="btns"><button class="btn" data-act="edit" data-id="' + s.id + '">✏️ تعديل</button><button class="btn" data-act="toggle-away" data-id="' + s.id + '">' + (s.away ? "👁 إظهار" : "🙈 إخفاء") + '</button><button class="btn red" data-act="del-svc" data-id="' + s.id + '">حذف</button></div></div>').join("")
    || '<div class="empty">مفيش أنشطة. ارفع data.js من تبويب البيانات.</div>';
}
function openEdit(s) {
  const fm = $("sf"); fm.hidden = false; $("sft").textContent = s ? "تعديل نشاط" : "نشاط جديد";
  fm.sid.value = s ? s.id : ""; ["n", "c", "sp", "p", "d"].forEach(k => fm[k].value = s ? (s[k] || "") : (k === "c" ? CATS[0][0] : ""));
  ["h24", "v", "away"].forEach(k => fm[k].checked = !!(s && s[k])); fm.scrollIntoView({ behavior: "smooth" });
}
$("sf").addEventListener("submit", async e => {
  e.preventDefault();
  await waitReady(); if (!f) return toast("مش قادر أوصل لـ Firebase، جرّب تحديث الصفحة");
  const fm = e.target;
  const data = {
    n: fm.n.value.trim(), c: fm.c.value, sp: fm.sp.value.trim(),
    p: fm.p.value.replace(/\s/g, ""), d: fm.d.value.trim(),
    h24: fm.h24.checked, v: fm.v.checked, away: fm.away.checked
  };
  try {
    await SB.saveService(fm.sid.value || "", data);
    fm.hidden = true; toast("اتحفظ ✅"); await refresh();
  } catch (err) { console.error(err); toast("مشكلة في الحفظ: " + ((err && err.message) || err)) }
});

// ---------- Seed / backup ----------
async function seed() {
  const src = window.SERVICES || [];
  if (!src.length) return toast("data.js فاضي أو مش متحمّل");
  if (!confirm("رفع " + src.length + " نشاط من data.js لقاعدة البيانات؟")) return;
  const n = await SB.seedServices(src);
  toast("اترفع " + n + " نشاط ✅");
  await refresh();
}
function backup() {
  const rows = services.map(s => { const o = { id: s.ord ?? s.id }; ["n", "c", "sp", "p", "d", "h24", "away", "v"].forEach(k => { if (s[k] !== undefined && s[k] !== "") o[k] = s[k] }); return JSON.stringify(o) });
  const txt = "// نسخة احتياطية من Firebase — " + new Date().toLocaleString("ar-EG") + "\nvar SERVICES=[\n" + rows.join(",\n") + "\n];\n";
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([txt], { type: "text/javascript" })); a.download = "data.js"; a.click();
}

// ---------- Clicks ----------
document.addEventListener("click", async e => {
  await waitReady();
  const t = e.target.closest("[data-tab]");
  if (t) { document.querySelectorAll("[data-tab]").forEach(b => { b.setAttribute("aria-pressed", b === t); $("t-" + b.dataset.tab).hidden = b !== t }); return }
  const b = e.target.closest("[data-act]"); if (!b) return;
  const id = b.dataset.id, { doc, deleteDoc, updateDoc, deleteField } = f ? f.fs : {};
  try {
    switch (b.dataset.act) {
      case "logout": await f.au.signOut(f.auth); break;
      case "link-google": {
        b.disabled = true; b.textContent = "بفتح جوجل…";
        try { await DB.linkGoogle(); toast("تمام، كمّل في صفحة جوجل"); }
        catch (err) { googleError(err); b.disabled = false; b.textContent = "اربط الدخول بجوجل"; }
        syncGoogleLink();
        break;
      }
      case "approve": b.disabled = true; await approve(id); break;
      case "reject": if (confirm("رفض الطلب؟")) await reject(id); break;
      case "approve-news": b.disabled = true; await approveNews(id); break;
      case "reject-news": if (confirm("رفض الخبر؟")) await rejectNews(id); break;
      case "del-news": if (confirm("حذف الخبر؟")) await SB.deleteNews(id); break;
      case "del-svc": if (confirm("حذف النشاط نهائيًا؟")) await SB.deleteService(id); break;
      case "approve-mkt": b.disabled = true; await approveMkt(id); break;
      case "reject-mkt": if (confirm("رفض الإعلان؟")) { await SB.rejectMarketItem(id); toast("اترفض") } break;
      case "del-mkt": if (confirm("حذف الإعلان نهائيًا؟")) { await SB.deleteMarketItem(id); toast("اتحذف") } break;
      case "del-demo": if (confirm("حذف كل إعلانات الديمو؟ الإعلانات الحقيقية مش هتتأثر.")) { await SB.deleteDemoMarket(); toast("اتمسحوا") } break;
      case "toggle-away": { const s = services.find(x => x.id === id); if (s) await SB.saveService(id, { ...s, away: !s.away }); break }
      case "edit": openEdit(services.find(x => x.id === id)); break;
      case "new-svc": openEdit(null); break;
      case "cancel-edit": $("sf").hidden = true; break;
      case "seed": b.disabled = true; await seed(); b.disabled = false; break;
      case "backup": backup(); break;
    }
    if (["approve", "reject", "approve-news", "reject-news", "del-news", "del-svc", "toggle-away", "approve-mkt", "reject-mkt", "del-mkt", "del-demo"].includes(b.dataset.act)) await refresh();
  } catch (err) { console.error(err); toast("حصلت مشكلة: " + (err.code || err.message)); b.disabled = false }
});
