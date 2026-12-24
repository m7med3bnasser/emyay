// بيبعت إشعارات الأخبار من طابور pushQueue.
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

async function pendingItems() {
  const q = {
    structuredQuery: {
      from: [{ collectionId: "pushQueue" }],
      where: { fieldFilter: { field: { fieldPath: "status" }, op: "EQUAL", value: { stringValue: "pending" } } },
      orderBy: [{ field: { fieldPath: "at" }, direction: "ASCENDING" }],
      limit: 10
    }
  };
  const r = await call(`${FS}:runQuery`, { method: "POST", body: JSON.stringify(q) });
  if (!r.ok) throw new Error("runQuery " + r.status + " " + JSON.stringify(r.body).slice(0, 300));
  return (r.body || []).filter(x => x.document).map(x => x.document);
}

async function allDevices() {
  const out = [];
  let pageToken = "";
  do {
    const url = `${FS}/devices?pageSize=300${pageToken ? "&pageToken=" + encodeURIComponent(pageToken) : ""}`;
    const r = await call(url);
    if (!r.ok) throw new Error("devices " + r.status + " " + JSON.stringify(r.body).slice(0, 300));
    for (const d of r.body.documents || []) out.push({ name: d.name, token: (d.fields && d.fields.t && d.fields.t.stringValue) || d.name.split("/").pop() });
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
        data: { title: data.title, body: data.body, url: "./", tag: data.tag || "emyay-news" },
        webpush: { headers: { TTL: "86400", Urgency: "high" } }
      }
    })
  });
}

async function deleteDevice(name) {
  await call(`https://firestore.googleapis.com/v1/${name}`, { method: "DELETE" });
}

async function markSent(name) {
  await call(`https://firestore.googleapis.com/v1/${name}?updateMask.fieldPaths=status`, {
    method: "PATCH",
    body: JSON.stringify({ fields: { status: { stringValue: "sent" } } })
  });
}

function field(doc, k) {
  const f = doc.fields && doc.fields[k];
  if (!f) return "";
  return f.stringValue || f.integerValue || f.timestampValue || "";
}

const items = await pendingItems();
if (!items.length) { console.log("nothing pending"); process.exit(0); }
const devices = await allDevices();
console.log(`pending=${items.length} devices=${devices.length}`);

for (const item of items) {
  const payload = { title: field(item, "title"), body: field(item, "body"), tag: field(item, "tag") };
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
  await markSent(item.name);
  console.log(`sent ok=${ok} removed=${dead} failed=${fail} item=${item.name.split("/").pop()}`);
}
