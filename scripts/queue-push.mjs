// بيحط إشعار «أسعار اليوم» في نفس طابور الإشعارات الموجود (pushQueue)،
// والوركر القديم (scripts/push.mjs) هو اللي بيبعته. مفيش أي بنية جديدة.
// PUSH_TO=admin يخلّي الإشعار لجهاز الأدمن بس (للتجربة)، وأي حاجة تانية = للكل.
import { readFileSync } from "node:fs";

const PROJECT = process.env.PROJECT_ID || "news-13f29";
const TOKEN = process.env.ACCESS_TOKEN;
const TO = (process.env.PUSH_TO || "all").trim();
const FS = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
if (!TOKEN) { console.error("no access token"); process.exit(1); }

let doc;
try { doc = JSON.parse(readFileSync("prices.json", "utf8")); } catch (e) { console.error("no prices.json"); process.exit(1); }
const days = (doc && doc.days) || [];
const t = days[days.length - 1];
if (!t) { console.error("prices.json فاضي"); process.exit(0); }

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

const r = await fetch(`${FS}/pushQueue`, {
  method: "POST",
  headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
  body: JSON.stringify({ fields })
});
const txt = await r.text();
if (!r.ok) { console.error("queue failed", r.status, txt.slice(0, 300)); process.exit(1); }
console.log("queued:", title, "|", body, "| to=" + TO);
