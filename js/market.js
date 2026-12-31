// js/market.js — «سوق القرية»: أي حد يعرض حاجة للبيع، والمشتري بيكلّم صاحبها على طول.
// مفيش دفع أونلاين ومفيش توصيل. كل إعلان بيقف مستني موافقة الأدمن قبل ما يظهر.
// الصورة بتتصغّر على الموبايل قبل الإرسال (شبكة القرية ضعيفة) وبتتخزن نص جوه نفس
// السطر في قاعدة البيانات — مفيش أي خدمة تخزين زيادة ولا طلبات زيادة.
import * as DB from "./supabase.js";

const $ = i => document.getElementById(i);
const esc = s => String(s ?? "").replace(/[&<>"]/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));
const ADMIN_WA = "201211556757";     // رقم محمد — زرار «تواصل مع الأدمن»
const CACHE = "emyay-market";
const MAX_THUMB = 86000;             // حد قاعدة البيانات 90000 حرف للصورة المصغّرة
const norm = s => String(s ?? "").toLowerCase()
  .replace(/[\u064B-\u0652\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
  .replace(/[٠-٩]/g, d => d.charCodeAt(0) - 1632);

let items = null;        // آخر قايمة وصلت من السيرفر
let loadedAt = 0;
let loading = false;
let failState = "";      // "" | "offline" | "error"

const DEVICE = (() => {
  try {
    let d = localStorage.getItem("emyay-device");
    if (!d) {
      d = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      localStorage.setItem("emyay-device", d);
    }
    return d;
  } catch (e) { return "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) }
})();

function toast(m) { const t = $("toast"); if (!t) return; t.textContent = m; t.classList.add("on"); setTimeout(() => t.classList.remove("on"), 3200) }
const money = v => Number(v || 0).toLocaleString("en-EG", { maximumFractionDigits: 2 }) + " جنيه";
function ago(t) {
  const v = Date.parse(t) || 0;
  if (!v) return "";
  const m = Math.floor((Date.now() - v) / 6e4);
  if (m < 60) return "دلوقتي";
  const h = Math.floor(m / 60);
  if (h < 24) return "من " + h + " ساعة";
  const d = Math.floor(h / 24);
  if (d < 30) return "من " + d + " يوم";
  return "";
}
// 01xxxxxxxxx → 201xxxxxxxxx (نفس منطق باقي التطبيق)
function wa(p) { let d = String(p || "").replace(/\D/g, ""); if (d.indexOf("0020") === 0) d = d.slice(2); if (d.indexOf("20") === 0) return d; return "20" + d.replace(/^0/, "") }

function card(it) {
  const ph = String(it.phone || "");
  const canWa = /^01[0125]\d{8}$/.test(ph) || /^20\d{10,}$/.test(ph);
  return '<article class="card mkcard">' +
    (it.thumb ? '<img class="mkimg" src="' + esc(it.thumb) + '" alt="' + esc(it.t) + '" loading="lazy" decoding="async">' : '') +
    '<div class="mkbody"><div class="row"><h3>' + esc(it.t) + '</h3><b class="mkprice">' + money(it.price) + '</b></div>' +
    (it.seller ? '<p class="mkowner">👤 ' + esc(it.seller) + '</p>' : '') +
    (it.note ? '<p class="mknote">' + esc(it.note) + '</p>' : '') +
    (it.at ? '<time class="mkago">' + ago(it.at) + '</time>' : '') +
    '<div class="acts">' +
      (ph ? '<a class="call" href="tel:' + esc(ph) + '">📞 اتصل</a>' : '') +
      (ph && canWa ? '<a class="wa" href="https://wa.me/' + wa(ph) + '">💬 واتساب</a>' : '') +
    '</div></div></article>';
}

function render() {
  const box = $("mklist"); if (!box) return;
  const q = norm(($("mkq") || {}).value || "");
  if (!items) {
    box.innerHTML = '<div class="empty">بنجيب إعلانات السوق…</div>';
    return;
  }
  const list = items.filter(it => !q || norm(it.t).includes(q));
  if (!list.length) {
    box.innerHTML = q
      ? '<div class="empty">مفيش حاجة بالاسم ده.<br>جرّب كلمة تانية.</div>'
      : '<div class="empty">مفيش إعلانات في السوق دلوقتي.<br>كون أول واحد يعرض حاجة.</div>';
    return;
  }
  const note = failState === "offline" ? '<div class="muted" style="margin:0 0 8px">مفيش نت دلوقتي — دي آخر إعلانات وصلت.</div>' : "";
  box.innerHTML = note + '<div class="muted" style="margin:0 0 8px">' + list.length + ' إعلان</div>' + list.map(card).join("");
}

async function load(force) {
  if (loading) return;
  if (!force && items && Date.now() - loadedAt < 60000) return;
  loading = true;
  if (!items) render();
  try {
    const rows = await DB.listMarket();
    items = (rows || []).map(r => ({ ...r, price: Number(r.price) || 0 }));
    loadedAt = Date.now();
    failState = "";
    try { localStorage.setItem(CACHE, JSON.stringify(items)) } catch (e) {}
  } catch (e) {
    console.warn("market load", e);
    failState = navigator.onLine ? "error" : "offline";
    if (!items) {
      try { items = JSON.parse(localStorage.getItem(CACHE) || "null") } catch (x) { items = null }
      if (!items) items = [];
    }
  } finally {
    loading = false;
    render();
  }
}

// ---------- تصغير الصورة على الموبايل ----------
// بنجرّب أكتر من مقاس لحد ما الصورة تبقى صغيرة كفاية للحد المسموح في قاعدة البيانات.
function shrink(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type || "")) return reject(new Error("not-image"));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const tries = [[760, 0.7], [640, 0.62], [520, 0.55], [420, 0.5]];
      let i = 0, out = "";
      try {
        while (i < tries.length) {
          const [max, q] = tries[i++];
          const scale = Math.min(1, max / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale)), h = Math.max(1, Math.round(img.height * scale));
          const c = document.createElement("canvas");
          c.width = w; c.height = h;
          const ctx = c.getContext("2d");
          ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);   // خلفية بيضا للصور الشفافة
          ctx.drawImage(img, 0, 0, w, h);
          out = c.toDataURL("image/jpeg", q);
          if (out.length <= MAX_THUMB) break;
        }
      } catch (e) { URL.revokeObjectURL(url); return reject(e) }
      URL.revokeObjectURL(url);
      if (!out || out.length > MAX_THUMB) return reject(new Error("too-big"));
      resolve(out);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("bad-image")) };
    img.src = url;
  });
}

function parsePrice(v) {
  const s = norm(v).replace(/[^\d.]/g, "");
  const n = Number(s);
  return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
}

function wire() {
  const add = $("mkadd"), fm = $("mkf");
  if (!add || !fm) return;

  add.addEventListener("click", () => {
    fm.hidden = !fm.hidden;
    if (!fm.hidden) fm.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  const file = fm.querySelector('input[name="photo"]'), prev = $("mkprev");
  const pickT = $("mkpickt"), pickN = $("mkpickn");
  const REST = "صوّر الحاجة بالموبايل أو اختار صورة من المعرض";
  function pickState() {
    const f = file && file.files && file.files[0];
    if (pickT) pickT.textContent = f ? "تغيير الصورة" : "اختار صورة";
    if (pickN) pickN.textContent = f ? (f.name || "الصورة جاهزة").slice(0, 46) : REST;
    if (prev) {
      if (!f) { prev.hidden = true; prev.removeAttribute("src"); return }
      try { const u = URL.createObjectURL(f); prev.src = u; prev.hidden = false }
      catch (e) { prev.hidden = true }
    }
  }
  if (file) file.addEventListener("change", pickState);

  const q = $("mkq");
  if (q) q.addEventListener("input", render);

  fm.addEventListener("submit", async e => {
    e.preventDefault();
    const d = new FormData(fm);
    if (d.get("website")) return;                 // فخ البوتات
    const btn = fm.querySelector('button[type="submit"]');
    const f = file && file.files && file.files[0];
    const t = String(d.get("t") || "").trim().slice(0, 60);
    const seller = String(d.get("seller") || "").trim().slice(0, 40);
    const note = String(d.get("note") || "").trim().slice(0, 200);
    const price = parsePrice(d.get("price"));
    const phone = String(d.get("phone") || "").replace(/[^\d+]/g, "");
    if (!f) return toast("اختار صورة للحاجة الأول");
    if (t.length < 2) return toast("اكتب اسم الحاجة");
    if (seller.length < 2) return toast("اكتب اسم صاحب الحاجة");
    if (!price) return toast("اكتب السعر بالأرقام");
    if (!/^(\+?20)?0?1[0125]\d{8}$/.test(phone) && !/^0\d{8,10}$/.test(phone)) return toast("رقم الموبايل مش مظبوط");

    const old = btn.textContent;
    btn.disabled = true;
    try {
      btn.textContent = "بنجهّز الصورة…";
      const thumb = await shrink(f);
      btn.textContent = "بنرفع الإعلان…";
      await DB.addMarketItem({ t, seller, note, price, phone, wa: phone, thumb, device: DEVICE });
      fm.reset();
      if (prev) { prev.hidden = true; prev.removeAttribute("src") }
      if (pickT) pickT.textContent = "اختار صورة";
      if (pickN) pickN.textContent = REST;
      fm.hidden = true;
      toast("✅ إعلانك وصل، هيظهر في السوق بعد مراجعة الأدمن");
      load(true);
    } catch (err) {
      console.error("market submit", err);
      const c = String((err && err.message) || "");
      toast(c === "too-big" || c === "bad-image" ? "الصورة كبيرة أو مش مقروءة، جرّب صورة تانية" : "مش قادر أبعت الإعلان دلوقتي، جرّب تاني");
    } finally {
      btn.disabled = false;
      btn.textContent = old;
    }
  });
}

// الشاشة بتتفتح من التطبيق نفسه (app.js بيبعت الحدث ده مع كل تنقّل)
document.addEventListener("emyay:view", e => {
  if (!e || !e.detail) return;
  if (e.detail === "market") load(false);
});
window.addEventListener("online", () => { if (!$("v-market").hidden) load(true) });

if ($("v-market")) {
  wire(); render();
  // لو التطبيق اتفتح على لينك السوق على طول، الحدث بيكون عدّى قبل ما الملف يتحمّل.
  if ((location.hash || "").slice(1) === "market") load(false);
}
