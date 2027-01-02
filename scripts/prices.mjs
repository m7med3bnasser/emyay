// scripts/prices.mjs — أسعار اليوم لتطبيق امياي (المسار الاحتياطي على GitHub Actions).
// القراءة نفسها بقت في scripts/prices-core.mjs، مشتركة مع /api/prices على فيرسل.
// الناتج: prices.json في نفس المستودع، والتطبيق بيقراه لو الـ API وقع.
// التاريخ بيتحسب بتوقيت القاهرة، وبنحفظ آخر ٣٠ يوم.
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { isoDay, buildEntry, prevRow } from "./prices-core.mjs";

const OUT = process.env.OUT || "prices.json";

const day = isoDay(new Date());

// الملف القديم: بنقراه الأول عشان نعرف سطر أمس
let doc = { days: [] };
try { if (existsSync(OUT)) doc = JSON.parse(readFileSync(OUT, "utf8")) } catch (e) {}

const entry = await buildEntry(prevRow(doc, day));

// دمج مع الملف القديم (آخر ٣٠ يوم، وسطر واحد لكل يوم)
doc.days = (doc.days || []).filter(x => x && x.day && x.day !== day);
doc.days.push(entry);
doc.days.sort((a, b) => a.day.localeCompare(b.day));
doc.days = doc.days.slice(-30);
doc.updated_at = entry.fetched_at;
writeFileSync(OUT, JSON.stringify(doc, null, 1) + "\n");
console.log(JSON.stringify(entry));
