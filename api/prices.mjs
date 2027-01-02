// api/prices.mjs — أسعار اليوم من فيرسل.
// بيقرأ سطر أمس من prices.json اللي على نفس الموقع، بيجيب الأسعار من نفس المصادر
// اللي الورك فلو بيستخدمها (scripts/prices-core.mjs)، ويرجّع المستند كامل بنفس شكل
// prices.json بالظبط، فالتطبيق ميفرقش بينهم.
//
// مفيش أي كتابة على المستودع ولا على قاعدة البيانات: الصفحة بتتحسب وقت الطلب
// وبتتكاش ١٠ دقايق على شبكة فيرسل، فالكارت بيفضل محدّث من غير ما نستنى جدولة حد.
import { isoDay, buildEntry, prevRow } from "../scripts/prices-core.mjs";

const HOME = "https://emyay-app.vercel.app";

async function readFileDoc(origin) {
  try {
    const r = await fetch(origin + "/prices.json", { headers: { "cache-control": "no-cache" } });
    if (!r.ok) return null;
    const d = await r.json();
    return d && Array.isArray(d.days) ? d : null;
  } catch (e) { return null }
}

export default async function handler(req, res) {
  const day = isoDay(new Date());
  const origin = "https://" + (req.headers["x-forwarded-host"] || req.headers.host || HOME.replace("https://", ""));

  const doc = (await readFileDoc(origin)) || { days: [] };

  try {
    const entry = await buildEntry(prevRow(doc, day));
    const days = (doc.days || []).filter(x => x && x.day && x.day !== entry.day);
    days.push(entry);
    days.sort((a, b) => a.day.localeCompare(b.day));
    res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=3600");
    return res.status(200).json({ days: days.slice(-30), updated_at: entry.fetched_at });
  } catch (e) {
    // المصادر وقعت: بنرجّع آخر ملف عندنا زي ما هو، والتطبيق عنده نسخة محفوظة كمان.
    console.log("prices api failed:", e && e.message);
    res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=600");
    return res.status(200).json(doc);
  }
}

// المصادر ممكن تتأخر شوية؛ بنسيب وقت كافي للدالة.
export const config = { maxDuration: 30 };
