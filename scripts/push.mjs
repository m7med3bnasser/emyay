// بيبعت إشعارات الأخبار من طابور pushQueue، وبيبلّغ الأدمن بأي خبر مقترح جديد.
// بيشتغل من GitHub Actions بهوية مؤقتة (Workload Identity Federation) — مفيش أي مفتاح مخزّن.
const PROJECT = process.env.PROJECT_ID || "news-13f29";
const TOKEN = process.env.ACCESS_TOKEN;
const FS = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const FCM = `https://fcm.googleapis.com/v1/projects/${PROJECT}/messages:send`;
const AUTH = { Authorization: `Bearer ${TOKEN}` };

if (!TOKEN) { console.error("no access token"); process.exit(1); }

async function call(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { ...AUTH, "Content-Type": "application/json", ...(opts.headers || {}) } });
  const text = await r.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { ok: r.ok, status: r.status, body };
}

// حصة Firestore اليومية: لو خلصت، منعملش فشل — الطابور بيفضل زي ما هو وبنبعت أول ما ترجع.
function isQuota(r) {
  return r && (r.status === 429 || /RESOURCE_EXHAUSTED/.test(JSON.stringify(r.body || "")));
}

async function runQuery(collectionId, fieldName, value, limit) {
  const q = {
    structuredQuery: {
      from: [{ collectionId }],
      where: { fieldFilter: { field: { fieldPath: fieldName }, op: "EQUAL", value: { stringValue: value } } },
      limit
    }
  };
  const r = await call(`${FS}:runQuery`, { method: "POST", body: JSON.stringify(q) });
  if (isQuota(r)) { console.log("quota exceeded — " + collectionId + " هيتأجل للتشغيل الجاي"); return null; }
  if (!r.ok) throw new Error("runQuery " + collectionId + " " + r.status + " " + JSON.stringify(r.body).slice(0, 300));
  return (r.body || []).filter(x => x.document).map(x => x.document);
}

async function listDevices(collectionId) {
  const out = [];
  let pageToken = "";
  do {
    const url = `${FS}/${collectionId}?pageSize=300${pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : ""}`;
    const r = await call(url);
    if (isQuota(r)) { console.log("quota exceeded — " + collectionId + " هيتأجل للتشغيل الجاي"); return out; }
    if (!r.ok) throw new Error(collectionId + " " + r.status + " " + JSON.stringify(r.body).slice(0, 300));
    for (const d of r.body.documents || []) out.push({ name: d.name, token: (d.fields && d.fields.t && d.fields.t.stringValue) || d.name.split("/").pop(), ua: (d.fields && d.fields.ua && d.fields.ua.stringValue) || "" });
    pageToken = r.body.nextPageToken || "";
  } while (pageToken);
  return out;
}

async function sendOne(token, data) {
  return call(FCM, {
    method: "POST",
    body: JSON.stringify({
      message: {
        token,
        data: { title: String(data.title || ""), body: String(data.body || ""), url: data.url || "./", tag: String(data.tag || "emyay-news") },
        webpush: { headers: { TTL: "86400", Urgency: "high" } }
      }
    })
  });
}

async function deleteDevice(name) {
  await call(`https://firestore.googleapis.com/v1/${name}`, { method: "DELETE" });
}

async function patchField(name, key, value) {
  const path = name.split("/documents/")[1];
  await call(`${FS}/${path}?updateMask.fieldPaths=${key}`, {
    method: "PATCH",
    body: JSON.stringify({ fields: { [key]: value } })
  });
}

function field(doc, k) {
  const f = doc.fields && doc.fields[k];
  if (!f) return "";
  return f.stringValue || f.integerValue || f.timestampValue || "";
}

async function fanout(devices, payload) {
  let ok = 0, dead = 0, fail = 0;
  for (const dev of devices) {
    const r = await sendOne(dev.token, payload);
    if (r.ok) { ok++; continue; }
    const code = JSON.stringify(r.body || "");
    if (r.status === 404 || /UNREGISTERED|registration-token-not-registered|INVALID_ARGUMENT/.test(code)) {
      await deleteDevice(dev.name);
      dead++;
    } else {
      fail++;
      console.log("send failed", r.status, code.slice(0, 160));
    }
  }
  return { ok, dead, fail };
}

// ---------- ١) أخبار الأدمن للناس ----------
const items = await runQuery("pushQueue", "status", "pending", 10);
if (items === null) process.exit(0);

if (items.length) {
  const devices = await listDevices("devices");
  console.log(`pending=${items.length} devices=${devices.length}`);
  for (const item of items) {
    const payload = { title: field(item, "title"), body: field(item, "body"), tag: field(item, "tag"), url: "./" };
    // to=admin يعني الإشعار لجهاز الأدمن بس (للتجربة)؛ غير كده للكل زي الأول.
    const targets = field(item, "to") === "admin"
      ? devices.filter(d => String(d.ua || "").indexOf("admin|") === 0)
      : devices;
    const res = await fanout(targets, payload);
    await patchField(item.name, "status", { stringValue: "sent" });
    console.log(`sent ok=${res.ok} removed=${res.dead} failed=${res.fail} item=${item.name.split("/").pop()}`);
  }
} else {
  console.log("nothing pending");
}

// ---------- ٢) تنبيه الأدمن بأي خبر مقترح جديد ----------
const reqs = await runQuery("newsRequests", "status", "pending", 10);
if (reqs && reqs.length) {
  const fresh = reqs.filter(d => !(d.fields && d.fields.notified && d.fields.notified.booleanValue));
  if (fresh.length) {
    const admins = (await listDevices("devices")).filter(d => String(d.ua || "").indexOf("admin|") === 0);
    if (!admins.length) {
      console.log("admin review: " + fresh.length + " جديدة بس مفيش جهاز أدمن مسجّل");
    } else {
      for (const item of fresh) {
        const payload = {
          title: "📨 خبر جديد محتاج مراجعة",
          body: field(item, "t").slice(0, 140),
          tag: "review-" + item.name.split("/").pop(),
          url: "./admin.html"
        };
        const res = await fanout(admins, payload);
        await patchField(item.name, "notified", { booleanValue: true });
        console.log(`admin notified ok=${res.ok} removed=${res.dead} failed=${res.fail} item=${item.name.split("/").pop()}`);
      }
    }
  }
}
