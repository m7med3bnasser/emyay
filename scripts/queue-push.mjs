// بيحط إشعار «أسعار اليوم» في طابور الإشعارات (pushQueue)، والوركر (scripts/push.mjs) بيبعته.
// القاعدة: مفيش إشعار غير لما السعر يتحرك تحرّك حقيقي عن أمس — مش كل يوم.
// PUSH_TO=admin يخلّي الإشعار لجهاز الأدمن بس (للتجربة) وبيتخطى قاعدة التغيّر.
// DRY=1 بيطبع القرار بس من غير ما يكتب أي حاجة (للاختبار).
// MIN_PCT أقل نسبة تغيّر تستاهل إشعار (افتراضي ٠٫٥٪).
import { readFileSync } from "node:fs";

const PROJECT = process.env.PROJECT_ID || "news-13f29";
const TOKEN = process.env.ACCESS_TOKEN;
const TO = (process.env.PUSH_TO || "all").trim();
const DRY = process.env.DRY === "1";
const MIN_PCT = Number(process.env.MIN_PCT || 0.5);
const FS = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

let doc;
try { doc = JSON.parse(readFileSync("prices.json", "utf8")); } catch (e) { console.error("no prices.json"); process.exit(1); }
const days = (doc && doc.days) || [];
const t = days[days.length - 1];
if (!t) { console.error("prices.json فاضي"); process.exit(0); }
const prev = days.length > 1 ? days[days.length - 2] : null;

// ---------- القرار: هل فيه تحرّك حقيقي يستاهل إشعار؟ ----------
const pct = (a, b) => {
  const x = Number(a), y = Number(b);
  if (!(x > 0) || !(y > 0)) return null;
  return Math.abs(x - y) / y * 100;
};
const KEYS = [["gold21", "عيار ٢١"], ["gold24", "عيار ٢٤"], ["usd", "الدولار"]];
const moves = KEYS.map(([k, label]) => ({ k, label, p: pct(t[k], prev && prev[k]) }));
const real = moves.filter(m => m.p !== null && m.p >= MIN_PCT);
const comparable = moves.filter(m => m.p !== null);
const show = m => m.label + " " + (m.p === null ? "؟" : m.p.toFixed(2) + "%");

let send = true, why = "";
if (TO === "admin") why = "تجربة: لجهاز الأدمن بس";
else if (!prev) why = "مفيش سعر أمس للمقارنة";
else if (!comparable.length) why = "مفيش أرقام نقدر نقارنها";
else if (real.length) why = "تحرّك: " + real.map(show).join(" · ");
else { send = false; why = "مفيش تحرّك ≥ " + MIN_PCT + "% (" + moves.map(show).join(" · ") + ")" }

console.log((send ? "PUSH" : "SKIP") + ": " + why + " | يوم " + t.day + (prev ? " مقابل " + prev.day : ""));
if (DRY || !send) process.exit(0);
if (!TOKEN) { console.error("no access token"); process.exit(1); }

async function fsCall(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json", ...(opts.headers || {}) } });
  const txt = await r.text();
  let body = null;
  try { body = txt ? JSON.parse(txt) : null } catch { body = txt }
  return { ok: r.ok, status: r.status, body };
}

// ---------- منبعتش مرتين في نفس اليوم (لو الورك فلو اتشغّل أكتر من مرة) ----------
const q = {
  structuredQuery: {
    from: [{ collectionId: "pushQueue" }],
    where: { fieldFilter: { field: { fieldPath: "tag" }, op: "EQUAL", value: { stringValue: "prices-" + t.day } } },
    limit: 1
  }
};
const seen = await fsCall(`${FS}:runQuery`, { method: "POST", body: JSON.stringify(q) });
if (seen.ok && (seen.body || []).some(x => x.document)) { console.log("already queued today — skip"); process.exit(0); }

// ---------- نص الإشعار ----------
const n = v => Number(v).toLocaleString("en-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const chg = v => v === null || v === undefined || isNaN(Number(v)) ? "" : " (" + (Number(v) > 0 ? "+" : "") + n(v) + ")";
const parts = [];
if (t.gold21 != null) parts.push("عيار ٢١: " + n(t.gold21) + chg(t.gold21_chg));
if (t.gold24 != null) parts.push("عيار ٢٤: " + n(t.gold24) + chg(t.gold24_chg));
if (t.usd != null) parts.push("الدولار: " + n(t.usd));
const body = parts.join(" · ");
const title = t.src === "international" ? "أسعار الذهب النهاردة (سعر عالمي)" : "أسعار الذهب النهاردة";

const fields = {
  title: { stringValue: title },
  body: { stringValue: body.slice(0, 300) },
  tag: { stringValue: "prices-" + t.day },
  status: { stringValue: "pending" },
  at: { timestampValue: new Date().toISOString() }
};
if (TO === "admin") fields.to = { stringValue: "admin" };

const r = await fsCall(`${FS}/pushQueue`, { method: "POST", body: JSON.stringify({ fields }) });
if (!r.ok) { console.error("queue failed", r.status, JSON.stringify(r.body).slice(0, 300)); process.exit(1); }
console.log("queued:", title, "|", body, "| to=" + TO);
