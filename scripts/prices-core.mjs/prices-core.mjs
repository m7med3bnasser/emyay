// scripts/prices-core.mjs — قراءة أسعار اليوم من المصادر، في مكان واحد.
// بيتستعمل من الورك فلو بتاع GitHub (scripts/prices.mjs) ومن /api/prices على فيرسل،
// عشان الرقم يتحسب بنفس الطريقة في الحالتين والكود ميتكررش.
export const TZ = "Africa/Cairo";
const OZ_GRAMS = 31.1035;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36";

export const isoDay = d => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const num = s => Number(String(s).replace(/,/g, "").replace(/[^\d.]/g, ""));

async function get(url, ms = 8000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/html,application/json,*/*", "accept-language": "ar,en;q=0.8" }, signal: c.signal });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.text();
  } finally { clearTimeout(t) }
}
const flat = html => html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ")
  .replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ");

// بنلاقي الأرقام اللي بعد اسم العيار على طول — أضمن من مسك شكل الجدول كله.
function numbersAfter(t, label, max) {
  const i = t.indexOf(label);
  if (i < 0) return null;
  const seg = t.slice(i, i + 160);
  const nums = (seg.match(/[\d,]+\.?\d*/g) || []).map(num).filter(n => n > 1000);
  return nums.length ? nums.slice(0, max || 3) : null;
}

// جدول eg-goldprice: «عيار 24 6,416.36 — عيار 22 5,882.47 — عيار 21 5,614.88»
// بناخد سعر العيار وبس. التغيّر عن أمس مش بيتقري من الصفحة (شكلها بيتغيّر وبيخلي
// القارئ يمسك سعر عيار تاني على إنه التغيّر) — بيتحسب تحت من سطر أمس المحفوظ عندنا.
export function parseEg(html) {
  const t = flat(html);
  const row = k => {
    const re = new RegExp("عيار " + k, "g");
    let m, loose = null;
    while ((m = re.exec(t))) {
      const seg = t.slice(m.index, m.index + 60);
      const raw = seg.match(/[\d,]+\.\d+|[\d,]{4,}/g) || [];
      const nums = raw.map(num);
      if (!nums.length || !(nums[0] > 1000)) continue;
      const hit = { v: nums[0] };
      if (raw[0].includes(".")) return hit;   // بنفضّل الرقم اللي فيه كسور (السعر الكامل)
      if (!loose) loose = hit;
    }
    return loose;
  };
  const a = row(24), b = row(21);
  if (!a || !b) return null;
  return { gold24: a.v, gold21: b.v, src: "eg-goldprice.com", src_url: "https://eg-goldprice.com/" };
}

// جدول bekam: «عيار 24 / جرام 6,397 ج.م 6,429 ج.م» — التاني هو سعر البيع للمشتري
export function parseBekam(html) {
  const t = flat(html);
  const a = numbersAfter(t, "عيار 24"), b = numbersAfter(t, "عيار 21");
  if (!a || !b || a.length < 2 || b.length < 2) return null;
  const shop = x => (x[1] > 1000 ? x[1] : x[0]);
  if (!(shop(a) > 1000) || !(shop(b) > 1000)) return null;
  return { gold24: shop(a), gold21: shop(b), src: "bekamapp.com", src_url: "https://bekamapp.com/gold" };
}

// آخر حل: السعر العالمي (أونصة بالدولار ÷ 31.1035 × سعر الدولار)
export async function worldGold(usd) {
  const j = JSON.parse(await get("https://api.gold-api.com/price/XAU"));
  const oz = Number(j.price);
  if (!(oz > 0)) return null;
  const g24 = Math.round(oz / OZ_GRAMS * usd * 100) / 100;
  return { gold24: g24, gold21: Math.round(g24 * 21 / 24 * 100) / 100, src: "international", src_url: "https://api.gold-api.com/price/XAU" };
}

export async function usdEgp() {
  const j = JSON.parse(await get("https://open.er-api.com/v6/latest/USD"));
  const v = Number(j.rates && j.rates.EGP);
  if (!(v > 0)) throw new Error("usd: no EGP rate");
  return Math.round(v * 100) / 100;
}

// تغيّر الدولار عن أمس: من نسخة تاريخية مجانية بتاريخ أمس (لو موجودة)
export async function usdYesterday(day) {
  const d = new Date(day + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - 1);
  const y = d.toISOString().slice(0, 10);
  try {
    const j = JSON.parse(await get(`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${y}/v1/currencies/usd.json`));
    const v = Number(j.usd && j.usd.egp);
    return v > 0 ? Math.round(v * 100) / 100 : null;
  } catch (e) { return null }
}

// آخر سطر محفوظ قبل اليوم ده (سطر أمس) — التغيّر بيتحسب منه
export function prevRow(doc, day) {
  return ((doc && doc.days) || []).filter(x => x && x.day && x.day < day)
    .sort((a, b) => b.day.localeCompare(a.day))[0] || null;
}

// بيبني سطر النهاردة كامل (السعر + التغيّر عن أمس)
export async function buildEntry(prev) {
  const day = isoDay(new Date());
  const entry = { day, fetched_at: new Date().toISOString() };

  entry.usd = await usdEgp();

  let gold = null;
  for (const [name, fn] of [["eg-goldprice", async () => parseEg(await get("https://eg-goldprice.com/"))],
                            ["bekamapp", async () => parseBekam(await get("https://bekamapp.com/gold"))]]) {
    try { gold = await fn(); if (gold) { console.log("gold from", name, JSON.stringify(gold)); break } else console.log(name, "-> no match") }
    catch (e) { console.log(name, "failed:", e.message) }
  }
  if (!gold) { gold = await worldGold(entry.usd); console.log("gold from world fallback"); }
  Object.assign(entry, gold);

  // التغيّر عن أمس: من سطر أمس اللي عندنا، مش من صفحة المصدر.
  // لو مفيش سطر أمس (أول تشغيل) بنسيب الذهب من غير تغيّر، والدولار بيرجع للمصدر التاريخي.
  for (const k of ["usd", "gold24", "gold21"]) {
    const a = Number(entry[k]), b = Number(prev && prev[k]);
    if (a > 0 && b > 0) entry[k + "_chg"] = Math.round((a - b) * 100) / 100;
    else delete entry[k + "_chg"];
  }
  if (entry.usd_chg === undefined) {
    const prevUsd = await usdYesterday(day);
    if (prevUsd) entry.usd_chg = Math.round((entry.usd - prevUsd) * 100) / 100;
  }
  return entry;
}
