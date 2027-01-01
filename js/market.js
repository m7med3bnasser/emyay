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
const MAX_PHOTOS = 4;                // أقصى عدد صور للإعلان (الأولى هي الغلاف)
const MAX_EXTRA = 45000;             // كل صورة زيادة أصغر، عشان الإعلان يفضل خفيف على النت الضعيف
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
// السعر اللي بيتعرض: النص اللي كتبه صاحب الإعلان زي ما هو.
// لو النص أرقام بس (عربي أو إنجليزي) بنعرضه منسّق زي باقي التطبيق.
// الإعلانات القديمة ملهاش نص، فبترجع لرقم السعر اللي اتخزن زمان.
function priceLabel(it) {
  const raw = String((it && it.ptxt) || "").trim();
  if (raw) {
    const plain = raw.replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 1632)).replace(/[,\s]/g, "");
    if (/^\d+(\.\d+)?$/.test(plain)) return money(Number(plain));
    return raw;
  }
  return it && it.price ? money(it.price) : "";
}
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
  const npic = pics(it).length;
  return '<article class="card mkcard">' +
    (it.thumb ? '<button type="button" class="mkpicbtn" data-open="' + esc(it.id) + '" aria-label="صور ' + esc(it.t) + '"><img class="mkimg" src="' + esc(it.thumb) + '" alt="' + esc(it.t) + '" loading="lazy" decoding="async">' + (npic > 1 ? '<span class="mkcount">' + npic + ' صور</span>' : '') + '</button>' : '') +
    '<div class="mkbody"><div class="row"><h3>' + esc(it.t) + '</h3>' + (priceLabel(it) ? '<b class="mkprice">' + esc(priceLabel(it)) + '</b>' : '') + '</div>' +
    (it.seller ? '<p class="mkowner">👤 ' + esc(it.seller) + '</p>' : '') +
    (it.note ? '<p class="mknote">' + esc(it.note) + '</p>' : '') +
    (it.at ? '<time class="mkago">' + ago(it.at) + '</time>' : '') +
    '<div class="acts">' +
      (ph ? '<a class="call" href="tel:' + esc(ph) + '">📞 اتصل</a>' : '') +
      (ph && canWa ? '<a class="wa" href="https://wa.me/' + wa(ph) + '">💬 واتساب</a>' : '') +
    '</div></div></article>';
}

// كل صور الإعلان: الغلاف الأول وبعده الباقي. الإعلانات القديمة ليها صورة واحدة بس.
function pics(it) {
  const out = [];
  if (it && it.thumb) out.push(it.thumb);
  if (it && Array.isArray(it.imgs)) it.imgs.forEach(x => { if (x) out.push(x) });
  return out;
}

// عارض الصور: بيتفتح لما حد يدوس على صورة الإعلان
let vPics = [], vIdx = 0;
function viewerBox() {
  let v = $("mkview");
  if (v) return v;
  v = document.createElement("div");
  v.id = "mkview"; v.className = "mkview"; v.hidden = true;
  v.setAttribute("role", "dialog"); v.setAttribute("aria-modal", "true");
  v.innerHTML = '<button class="mkvbtn mkvx" type="button" aria-label="إغلاق">✕</button>' +
    '<button class="mkvbtn mkvn" type="button" aria-label="السابق">‹</button>' +
    '<img class="mkvimg" alt="">' +
    '<span class="mkvcount"></span>' +
    '<button class="mkvbtn mkvp" type="button" aria-label="التالي">›</button>';
  document.body.appendChild(v);
  v.addEventListener("click", e => { if (e.target === v) closeViewer() });
  v.querySelector(".mkvx").addEventListener("click", closeViewer);
  v.querySelector(".mkvn").addEventListener("click", () => stepViewer(-1));
  v.querySelector(".mkvp").addEventListener("click", () => stepViewer(1));
  let tx = 0;
  v.addEventListener("touchstart", e => { tx = e.touches[0].clientX }, { passive: true });
  v.addEventListener("touchend", e => {
    const dx = (e.changedTouches[0].clientX - tx);
    if (Math.abs(dx) > 40) stepViewer(dx > 0 ? -1 : 1);
  }, { passive: true });
  return v;
}
function paintViewer() {
  const v = viewerBox();
  const img = v.querySelector(".mkvimg"), c = v.querySelector(".mkvcount");
  img.src = vPics[vIdx] || "";
  c.textContent = vPics.length > 1 ? (vIdx + 1) + " من " + vPics.length : "";
  v.querySelector(".mkvn").hidden = vPics.length < 2;
  v.querySelector(".mkvp").hidden = vPics.length < 2;
}
function openViewer(id) {
  const it = (items || []).find(x => String(x.id) === String(id));
  if (!it) return;
  vPics = pics(it); vIdx = 0;
  if (!vPics.length) return;
  paintViewer();
  viewerBox().hidden = false;
  document.body.style.overflow = "hidden";
}
function stepViewer(d) {
  if (vPics.length < 2) return;
  vIdx = (vIdx + d + vPics.length) % vPics.length;
  paintViewer();
}
function closeViewer() {
  const v = $("mkview");
  if (v) v.hidden = true;
  document.body.style.overflow = "";
}
document.addEventListener("keydown", e => {
  const v = $("mkview");
  if (!v || v.hidden) return;
  if (e.key === "Escape") closeViewer();
  else if (e.key === "ArrowRight") stepViewer(-1);
  else if (e.key === "ArrowLeft") stepViewer(1);
});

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
function shrink(file, maxLen) {
  const cap = maxLen || MAX_THUMB;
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
          if (out.length <= cap) break;
        }
      } catch (e) { URL.revokeObjectURL(url); return reject(e) }
      URL.revokeObjectURL(url);
      if (!out || out.length > cap) return reject(new Error("too-big"));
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

  const file = fm.querySelector('input[name="photo"]'), strip = $("mkpicks");
  const pickT = $("mkpickt"), pickN = $("mkpickn");
  const REST = "صوّر الحاجة بالموبايل أو اختار صورة من المعرض";
  let picked = [];                     // الصور المختارة بالترتيب، الأولى هي الغلاف

  function refreshPicks() {
    if (pickT) pickT.textContent = picked.length ? "تغيير الصور" : "اختار صورة";
    if (pickN) pickN.textContent = picked.length
      ? picked.length + " صور — أول صورة هي الغلاف"
      : REST;
    if (!strip) return;
    if (!picked.length) { strip.hidden = true; strip.innerHTML = ""; return }
    strip.hidden = false;
    strip.innerHTML = picked.map((f, i) => {
      let u = "";
      try { u = URL.createObjectURL(f) } catch (e) {}
      return '<div class="mkp"><img src="' + u + '" alt="">' +
        '<button type="button" class="mkpx" data-i="' + i + '" aria-label="شيل الصورة">✕</button>' +
        (i === 0 ? '<span class="mkpcover">الغلاف</span>' : '') + '</div>';
    }).join("");
  }
  function pickState() {
    const fs = file && file.files ? Array.from(file.files) : [];
    picked = fs.slice(0, MAX_PHOTOS);
    if (fs.length > MAX_PHOTOS) toast("أقصى عدد صور " + MAX_PHOTOS + " — خدنا أول " + MAX_PHOTOS);
    refreshPicks();
  }
  if (file) file.addEventListener("change", pickState);
  if (strip) strip.addEventListener("click", e => {
    const b = e.target.closest(".mkpx");
    if (!b) return;
    picked.splice(Number(b.getAttribute("data-i")), 1);
    refreshPicks();
  });

  const q = $("mkq");
  if (q) q.addEventListener("input", render);

  fm.addEventListener("submit", async e => {
    e.preventDefault();
    const d = new FormData(fm);
    if (d.get("website")) return;                 // فخ البوتات
    const btn = fm.querySelector('button[type="submit"]');
    const fs = picked.slice(0, MAX_PHOTOS);
    const t = String(d.get("t") || "").trim().slice(0, 60);
    const seller = String(d.get("seller") || "").trim().slice(0, 40);
    const note = String(d.get("note") || "").trim().slice(0, 200);
    const ptxt = String(d.get("ptxt") || "").trim().slice(0, 40);
    const price = parsePrice(d.get("price"));
    const phone = String(d.get("phone") || "").replace(/[^\d+]/g, "");
    if (!fs.length) return toast("اختار صورة للحاجة الأول");
    if (t.length < 2) return toast("اكتب اسم الحاجة");
    if (seller.length < 2) return toast("اكتب اسم صاحب الحاجة");
    if (!ptxt) return toast("اكتب السعر");
    if (!/^(\+?20)?0?1[0125]\d{8}$/.test(phone) && !/^0\d{8,10}$/.test(phone)) return toast("رقم الموبايل مش مظبوط");

    const old = btn.textContent;
    btn.disabled = true;
    try {
      btn.textContent = fs.length > 1 ? "بنجهّز الصور…" : "بنجهّز الصورة…";
      const thumb = await shrink(fs[0]);
      const extra = [];
      for (let i = 1; i < fs.length; i++) extra.push(await shrink(fs[i], MAX_EXTRA));
      btn.textContent = "بنرفع الإعلان…";
      await DB.addMarketItem({ t, seller, note, ptxt, price, phone, wa: phone, thumb, imgs: extra, device: DEVICE });
      fm.reset();
      picked = []; refreshPicks();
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
// فتح صور الإعلان
document.addEventListener("click", e => {
  const b = e.target.closest && e.target.closest("[data-open]");
  if (!b) return;
  e.preventDefault();
  openViewer(b.getAttribute("data-open"));
});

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
