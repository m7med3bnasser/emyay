// Firebase layer shared by the public app and the admin panel.
import { firebaseConfig } from "./config.js";

const V = "10.12.2";
// Three independent CDNs: if one is blocked on a mobile network, the next is tried.
const BASES = [
  `https://www.gstatic.com/firebasejs/${V}/`,
  `https://cdn.jsdelivr.net/npm/firebase@${V}/`,
  `https://esm.sh/firebase@${V}/`
];
export let sdkBase = null;
async function loadSDK() {
  const errors = [];
  for (const base of BASES) {
    let urls;
    if (base.indexOf("esm.sh") > -1) urls = [base + "app", base + "firestore", base + "auth"];
    else if (base.indexOf("jsdelivr") > -1) urls = [base + "app/+esm", base + "firestore/+esm", base + "auth/+esm"];
    else urls = [base + "firebase-app.js", base + "firebase-firestore.js", base + "firebase-auth.js"];
    try {
      const mods = await Promise.all(urls.map(u => import(u)));
      sdkBase = base;
      return { app: mods[0], fs: mods[1], au: mods[2] };
    } catch (e) {
      errors.push(base + " -> " + ((e && e.message) || e));
    }
  }
  throw new Error("مكتبة Firebase ما نزلتش من أي مصدر: " + errors.join(" | "));
}
export const configured = !!firebaseConfig.apiKey && !/^YOUR_/.test(firebaseConfig.apiKey);

let fb = null; // { app, db, auth, fs, au }

export async function init() {
  if (!configured) return null;
  if (fb) return fb;
  const sdk = await loadSDK();
  const { initializeApp } = sdk.app;
  const fs = sdk.fs, au = sdk.au;
  const app = initializeApp(firebaseConfig);
  let db;
  try {
    // Offline cache: the app keeps working without internet.
    db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
  } catch (e) {
    db = fs.getFirestore(app);
  }
  fb = { app, db, auth: au.getAuth(app), fs, au };
  return fb;
}

// ---------- Public reads (live) ----------
export async function watchServices(cb, onErr) {
  const f = await init(); if (!f) return () => {};
  const { collection, onSnapshot } = f.fs;
  return onSnapshot(collection(f.db, "services"),
    s => cb(s.docs.map(d => ({ ...d.data(), id: d.id }))), onErr);
}
export async function watchNews(cb, onErr) {
  const f = await init(); if (!f) return () => {};
  const { collection, onSnapshot, query, orderBy, limit } = f.fs;
  return onSnapshot(query(collection(f.db, "news"), orderBy("at", "desc"), limit(100)),
    s => cb(s.docs.map(d => ({ ...d.data(), id: d.id }))), onErr);
}

// ---------- Public write: business submission ----------
export async function submitRequest(r) {
  const f = await init(); if (!f) throw new Error("not-configured");
  const { collection, addDoc, serverTimestamp } = f.fs;
  const doc = { n: r.n.trim(), c: r.c, p: r.p.replace(/\s/g, ""), a: r.a.trim(), d: (r.d || "").trim(), status: "pending", at: serverTimestamp() };
  return addDoc(collection(f.db, "requests"), doc);
}

// ---------- Public write: news submission (needs admin approval) ----------
export async function submitNewsRequest(r) {
  const f = await init(); if (!f) throw new Error("not-configured");
  const { collection, addDoc, serverTimestamp } = f.fs;
  const doc = {
    t: String(r.t || "").trim(),
    b: String(r.b || "").trim(),
    type: ["news", "urgent", "death"].includes(r.type) ? r.type : "news",
    status: "pending",
    at: serverTimestamp()
  };
  return addDoc(collection(f.db, "newsRequests"), doc);
}
