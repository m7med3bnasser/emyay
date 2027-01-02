// api/daily-push.mjs — إشعار «أسعار اليوم» من فيرسل نفسها.
// بيشتغل من كرون فيرسل الصبح، وبينفّذ نفس قاعدة scripts/queue-push.mjs:
// مفيش إشعار غير لما السعر يتحرك تحرّك حقيقي ≥ ٠٫٥٪ عن أمس، ومفيش إشعار مرتين في نفس اليوم.
// بعد ما بيحط الإشعار في الطابور (pushQueue) بيبعته على طول، عشان مبقاش مستني GitHub.
// الهوية: Vercel OIDC ← Workload Identity Federation ← fcm-sender. مفيش أي مفتاح مخزّن.
const PROJECT = "news-13f29";
const SA = "fcm-sender@news-13f29.iam.gserviceaccount.com";
const PROVIDER = "projects/126791956987/locations/global/workloadIdentityPools/vercel/providers/vercel";
const FS = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const FCM = `https://fcm.googleapis.com/v1/projects/${PROJECT}/messages:send`;

// بعد ما اتأكدنا إنه شغال من فيرسل، الإشعار بقى للناس كلها زي الأول.
const PUSH_TO = "all";
const MIN_PCT = 0.5;
const EARLIEST_UTC = 6; // مفيش إشعار قبل ٦ الصبح UTC (٨ القاهرة) لو حد نادى الدالة بنفسه

// ---------- ١) توكن جوجل من غير أي مفتاح ----------
async function googleToken(subject) {
  if (!subject) throw new Error("no VERCEL_OIDC_TOKEN");

  // أ) Vercel OIDC ← توكن فيدرالي من Google STS
  const r = await fetch("https://sts.googleapis.com/v1/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      audience: "//iam.googleapis.com/" + PROVIDER,
      grantType: "urn:ietf:params:oauth:grant-type:token-exchange",
      requestedTokenType: "urn:ietf:params:oauth:token-type:access_token",
      scope: "https://www.googleapis.com/auth/cloud-platform",
      subjectTokenType: "urn:ietf:params:oauth:token-type:jwt",
      subjectToken: subject
    })
  });
  const txt = await r.text();
  if (!r.ok) throw new Error("sts " + r.status + " " + txt.slice(0, 300));
  const fed = JSON.parse(txt);
  if (!fed.access_token) throw new Error("sts no token");

  // ب) التوكن الفيدرالي ← توكن مؤقت لحساب fcm-sender
  const g = await fetch(`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(SA)}:generateAccessToken`, {
    method: "POST",
    headers: { Authorization: "Bearer " + fed.access_token, "Content-Type": "application/json" },
    body: JSON.stringify({ scope: ["https://www.googleapis.com/auth/cloud-platform"], lifetime: "1800s" })
  });
  const gtxt = await g.text();
  if (!g.ok) throw new Error("impersonate " + g.status + " " + gtxt.slice(0, 300));
  const out = JSON.parse(gtxt);
  if (!out.accessToken) throw new Error("impersonate no token");
  return out.accessToken;
}

async function call(token, url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", ...(opts.headers || {}) } });
  const text = await r.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null } catch { body = text }
  return { ok: r.ok, status: r.status, body };
}

// ---------- ٢) نص الإشعار ----------
const n = v => Number(v).toLocaleString("en-EG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const chg = v => v === null || v === undefined || isNaN(Number(v)) ? "" : " (" + (Number(v) > 0 ? "+" : "") + n(v) + ")";

export default async function handler(req, res) {
  const q = req.query || {};
  const dry = String(q.dry || "") === "1";
  const now = new Date();
  const isCron = !!req.headers["x-vercel-cron"] || /vercel-cron/i.test(String(req.headers["user-agent"] || ""));
  const log = [];
  // فيرسل بتحط التوكن في هيدر الطلب؛ وممكن كمان يبقى في متغيرات البيئة
  const oidc = req.headers["x-vercel-oidc-token"] || process.env.VERCEL_OIDC_TOKEN || "";

  try {
    if (!isCron && !dry && now.getUTCHours() < EARLIEST_UTC) {
      return res.status(200).json({ ok: true, skipped: "بدري على الإشعار", utc: now.toISOString() });
    }

    // أسعار النهاردة من نفس الـ API بتاعنا
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    const pr = await fetch("https://" + host + "/api/prices", { headers: { "cache-control": "no-cache" } });
    const doc = pr.ok ? await pr.json() : { days: [] };
    const days = (doc && doc.days) || [];
    const t = days[days.length - 1];
    if (!t) return res.status(200).json({ ok: false, error: "مفيش أسعار" });
    const prev = days.length > 1 ? days[days.length - 2] : null;

    // القرار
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
    if (PUSH_TO === "admin") why = "تجربة: لجهاز الأدمن بس";
    else if (!prev) why = "مفيش سعر أمس للمقارنة";
    else if (!comparable.length) why = "مفيش أرقام نقدر نقارنها";
    else if (real.length) why = "تحرّك: " + real.map(show).join(" · ");
    else { send = false; why = "مفيش تحرّك ≥ " + MIN_PCT + "% (" + moves.map(show).join(" · ") + ")" }

    const decision = (send ? "PUSH: " : "SKIP: ") + why + " | يوم " + t.day + (prev ? " مقابل " + prev.day : "");

    if (dry) {
      const token = await googleToken(oidc);
      log.push("token ok");
      const seen = await call(token, `${FS}:runQuery`, {
        method: "POST",
        body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "pushQueue" }], where: { fieldFilter: { field: { fieldPath: "tag" }, op: "EQUAL", value: { stringValue: "prices-" + t.day } } }, limit: 1 } })
      });
      log.push("firestore " + seen.status);
      const dup = seen.ok && (seen.body || []).some(x => x.document);
      return res.status(200).json({ ok: true, dry: true, decision, alreadyQueuedToday: !!dup, to: PUSH_TO, log });
    }

    if (!send) return res.status(200).json({ ok: true, decision, sent: false, log });

    const token = await googleToken(oidc);
    log.push("token ok");

    // مفيش تكرار في نفس اليوم
    const seen = await call(token, `${FS}:runQuery`, {
      method: "POST",
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "pushQueue" }], where: { fieldFilter: { field: { fieldPath: "tag" }, op: "EQUAL", value: { stringValue: "prices-" + t.day } } }, limit: 1 } })
    });
    if (!seen.ok) throw new Error("runQuery " + seen.status + " " + JSON.stringify(seen.body).slice(0, 200));
    if ((seen.body || []).some(x => x.document)) return res.status(200).json({ ok: true, decision, sent: false, note: "already queued today", log });

    // الإشعار
    const parts = [];
    if (t.gold21 != null) parts.push("عيار ٢١: " + n(t.gold21) + chg(t.gold21_chg));
    if (t.gold24 != null) parts.push("عيار ٢٤: " + n(t.gold24) + chg(t.gold24_chg));
    if (t.usd != null) parts.push("الدولار: " + n(t.usd));
    const body = parts.join(" · ");
    const title = t.src === "international" ? "أسعار الذهب النهاردة (سعر عالمي)" : "أسعار الذهب النهاردة";
    const tag = "prices-" + t.day;

    const fields = {
      title: { stringValue: title },
      body: { stringValue: body.slice(0, 300) },
      tag: { stringValue: tag },
      status: { stringValue: "pending" },
      at: { timestampValue: new Date().toISOString() },
      by: { stringValue: "vercel-cron" }
    };
    if (PUSH_TO === "admin") fields.to = { stringValue: "admin" };

    const queued = await call(token, `${FS}/pushQueue`, { method: "POST", body: JSON.stringify({ fields }) });
    if (!queued.ok) throw new Error("queue " + queued.status + " " + JSON.stringify(queued.body).slice(0, 200));
    log.push("queued");

    // ---------- ٣) البعث على طول ----------
    const devices = [];
    let pageToken = "";
    do {
      const url = `${FS}/devices?pageSize=300${pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : ""}`;
      const r = await call(token, url);
      if (!r.ok) throw new Error("devices " + r.status + " " + JSON.stringify(r.body).slice(0, 200));
      for (const d of r.body.documents || []) devices.push({ name: d.name, token: (d.fields && d.fields.t && d.fields.t.stringValue) || d.name.split("/").pop(), ua: (d.fields && d.fields.ua && d.fields.ua.stringValue) || "" });
      pageToken = r.body.nextPageToken || "";
    } while (pageToken);

    const targets = PUSH_TO === "admin" ? devices.filter(d => String(d.ua || "").indexOf("admin|") === 0) : devices;
    let ok = 0, dead = 0, fail = 0;
    for (const dev of targets) {
      const r = await call(token, FCM, {
        method: "POST",
        body: JSON.stringify({
          message: {
            token: dev.token,
            data: { title: String(title), body: String(body), url: "./", tag: String(tag) },
            webpush: { headers: { TTL: "86400", Urgency: "high" } }
          }
        })
      });
      if (r.ok) { ok++; continue }
      const code = JSON.stringify(r.body || "");
      if (r.status === 404 || /UNREGISTERED|registration-token-not-registered|INVALID_ARGUMENT/.test(code)) {
        await call(token, "https://firestore.googleapis.com/v1/" + dev.name, { method: "DELETE" });
        dead++;
      } else { fail++; log.push("send fail " + r.status + " " + code.slice(0, 120)) }
    }

    // تعليم الإشعار إنه اتبعت
    const docName = queued.body && queued.body.name;
    if (docName) {
      const path = docName.split("/documents/")[1];
      await call(token, `${FS}/${path}?updateMask.fieldPaths=status`, { method: "PATCH", body: JSON.stringify({ fields: { status: { stringValue: "sent" } } }) });
    }

    return res.status(200).json({ ok: true, decision, sent: true, title, body, to: PUSH_TO, devices: targets.length, ok_count: ok, dead, fail, log });
  } catch (e) {
    console.log("daily-push failed:", e && e.message);
    return res.status(500).json({ ok: false, error: String((e && e.message) || e), log });
  }
}

// المصادر والبعث بياخدوا وقت؛ بنسيب وقت كافي للدالة.
export const config = { maxDuration: 30 };
