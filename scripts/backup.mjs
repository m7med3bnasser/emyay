// backup.mjs — نسخة احتياطية يومية من بيانات امياي.
// بيشتغل من GitHub Actions (workflow: backup.yml). بياخد لقطة JSON من الجداول
// العامة في Supabase (الأنشطة، الأخبار، التفاعلات، وإعلانات السوق) ويحفظها كملف artifact.
// ملاحظة: إعلانات السوق بتتقرأ بالمفتاح العام، فبيظهر منها المنشور بس (status=active).
// الإعلانات المستنية موافقة الأدمن مش بتظهر هنا لأنها مش مقروءة للعامة.
//
// مفيش أي مفتاح سري هنا: الجداول دي مقروءة للعامة أصلاً (نفس المفتاح اللي في
// js/config.js). الجداول الخاصة (requests و news_requests) مش بتتقرأ من هنا
// لأن مفتاح الخدمة مش متاح للورك فلو.
const SB = "https://bdsrvhcqntmwzdkennla.supabase.co";
const ANON = "sb_publishable_5Auparr-JU083mqvpHd-uw_hwbU2eCA";
const OUT = process.env.OUT_DIR || "backup";
const PAGE = 1000;

import { mkdirSync, writeFileSync } from "node:fs";

mkdirSync(OUT, { recursive: true });

async function pull(table) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const res = await fetch(`${SB}/rest/v1/${table}?select=*`, {
      headers: {
        apikey: ANON,
        Authorization: `Bearer ${ANON}`,
        Range: `${from}-${from + PAGE - 1}`,
        "Range-Unit": "items"
      }
    });
    if (!res.ok) throw new Error(`${table}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    const batch = await res.json();
    rows.push(...batch);
    if (batch.length < PAGE) break;
  }
  return rows;
}

const TABLES = ["services", "news", "news_reactions", "market_items"];
const meta = { taken_at: new Date().toISOString(), tables: {}, run: process.env.GITHUB_RUN_ID || "" };
let failed = false;

for (const t of TABLES) {
  try {
    const rows = await pull(t);
    writeFileSync(`${OUT}/${t}.json`, JSON.stringify(rows, null, 1));
    meta.tables[t] = { rows: rows.length, bytes: Buffer.byteLength(JSON.stringify(rows)) };
    console.log(`ok ${t}: ${rows.length} rows`);
  } catch (e) {
    failed = true;
    meta.tables[t] = { error: String(e.message || e) };
    console.error(`fail ${t}: ${e.message || e}`);
  }
}

writeFileSync(`${OUT}/meta.json`, JSON.stringify(meta, null, 1));
console.log("meta:", JSON.stringify(meta.tables));
if (failed) process.exit(1);
