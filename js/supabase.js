// js/supabase.js — طبقة البيانات على Supabase (REST/PostgREST).
// فايربيز فضل مسؤول عن تسجيل الدخول والإشعارات بس، والبيانات (الأنشطة، الأخبار،
// الطلبات) بقت هنا. مفيش SDK: بنكلم REST مباشرة، عشان التطبيق يفضل خفيف
// ويشتغل على شبكة موبايل ضعيفة زي الأول.
import { supabaseConfig } from "./config.js";
import * as FB from "./firebase.js";

export const configured = !!(supabaseConfig && supabaseConfig.url && supabaseConfig.key);

const rest = p => supabaseConfig.url.replace(/\/+$/, "") + "/rest/v1/" + p;
const enc = v => encodeURIComponent(String(v));

let tok = { uid: "", token: "", exp: 0 };

// التوكن: للقراءة العامة بنستخدم المفتاح العام بس. للكتابة باسم الأدمن بنبعت
// توكن فايربيز بتاع المستخدم، وSupabase بيتحقق منه ويطبق سياسات RLS.
async function headers(auth) {
  const h = { apikey: supabaseConfig.key };
  if (!auth) return h;
  const f = await FB.init();
  const u = f && f.auth ? f.auth.currentUser : null;
  if (!u) throw Object.assign(new Error("not-signed-in"), { code: "not-signed-in" });
  if (tok.uid !== u.uid || !tok.token || tok.exp - 60000 < Date.now()) {
    const r = await u.getIdTokenResult();
    tok = { uid: u.uid, token: r.token, exp: new Date(r.expirationTime).getTime() };
  }
  h.Authorization = "Bearer " + tok.token;
  return h;
}

async function req(path, o = {}) {
  const h = await headers(!!o.auth);
  if (o.body !== undefined) h["Content-Type"] = "application/json";
  if (o.prefer) h.Prefer = o.prefer;
  const res = await fetch(rest(path), {
    method: o.method || "GET",
    headers: h,
    body: o.body === undefined ? undefined : JSON.stringify(o.body)
  });
  const txt = await res.text();
  let data = null;
  try { data = txt ? JSON.parse(txt) : null } catch (e) { data = null }
  if (!res.ok) {
    const msg = (data && (data.message || data.hint)) || ("HTTP " + res.status);
    throw Object.assign(new Error(msg), { status: res.status, code: data && data.code });
  }
  return data;
}

const AUTH = { auth: true };
const nowIso = () => new Date().toISOString();
const newId = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : "s" + Date.now() + Math.random().toString(36).slice(2, 8);

// ---------- قراءة عامة ----------
export const listServices = () => req("services?select=id,n,o,c,sp,p,d,h24,away,v,ord&order=ord.asc");
export const listNews = (n) => req("news?select=id,t,b,type,at&order=at.desc&limit=" + (n || 60));

// ---------- كتابة عامة ----------
export function submitRequest(r) {
  return req("requests", {
    method: "POST",
    body: [{
      n: String(r.n || "").trim(),
      o: String(r.o || "").trim(),
      c: String(r.c || ""),
      p: String(r.p || "").replace(/\s/g, ""),
      a: String(r.a || "").trim(),
      d: String(r.d || "").trim(),
      status: "pending"
    }]
  });
}

export function submitNewsRequest(r) {
  const type = ["news", "urgent", "death"].includes(r.type) ? r.type : "news";
  return req("news_requests", {
    method: "POST",
    body: [{ t: String(r.t || "").trim(), b: String(r.b || "").trim(), type, status: "pending" }]
  });
}

// ---------- تحديث حيّ بالدوران (polling) ----------
// بنسأل السيرفر كل فترة بدل ما نفتح اتصال دائم. أرخص وأثبت على الموبايل،
// وبيوقف أول ما الشاشة تتخفي (التطبيق بيتحكم في ده من بره).
function poll(load, cb, onErr, every) {
  let stopped = false, timer = null;
  const run = async () => {
    if (stopped) return;
    try { const rows = await load(); if (!stopped) cb(rows || []) }
    catch (e) { if (onErr) onErr(e) }
    if (!stopped) timer = setTimeout(run, every);
  };
  run();
  return () => { stopped = true; if (timer) clearTimeout(timer) };
}
export const watchServices = (cb, onErr, every) => poll(listServices, cb, onErr, every || 120000);
export const watchNews = (cb, onErr, every) => poll(listNews, cb, onErr, every || 60000);

// ---------- لوحة الأدمن ----------
export const adminServices = () => req("services?select=id,n,o,c,sp,p,d,h24,away,v,ord&order=ord.asc", AUTH);
export const adminNews = () => req("news?select=id,t,b,type,at&order=at.desc&limit=60", AUTH);
export const adminRequests = () => req("requests?select=id,n,o,c,p,a,d,status,at&status=eq.pending&order=at.desc", AUTH);
export const adminNewsRequests = () => req("news_requests?select=id,t,b,type,status,at&status=eq.pending&order=at.desc", AUTH);

export async function isAdmin(uid) {
  const rows = await req("admins?select=uid&uid=eq." + enc(uid) + "&limit=1", AUTH);
  return !!(rows && rows.length);
}

export async function approveRequest(r) {
  const id = newId();
  const row = {
    id, n: r.n, o: String(r.o || "").trim(), c: r.c || "", sp: "", p: r.p || "",
    d: [r.a, r.d].filter(Boolean).join("، "),
    h24: false, away: false, v: true, ord: Date.now(), from_request: r.id
  };
  await req("services", { method: "POST", auth: true, body: [row] });
  await req("requests?id=eq." + enc(r.id), { method: "PATCH", auth: true, body: { status: "approved", reviewed_at: nowIso(), service_id: id } });
}

export function rejectRequest(id) {
  return req("requests?id=eq." + enc(id), { method: "PATCH", auth: true, body: { status: "rejected", reviewed_at: nowIso() } });
}

export async function approveNewsRequest(n) {
  const rows = await req("news?select=id", {
    method: "POST", auth: true, prefer: "return=representation",
    body: [{ t: n.t, b: n.b || "", type: n.type || "news" }]
  });
  const newsId = rows && rows[0] ? rows[0].id : null;
  await req("news_requests?id=eq." + enc(n.id), { method: "PATCH", auth: true, body: { status: "approved", reviewed_at: nowIso(), news_id: newsId } });
  return newsId;
}

export function rejectNewsRequest(id) {
  return req("news_requests?id=eq." + enc(id), { method: "PATCH", auth: true, body: { status: "rejected", reviewed_at: nowIso() } });
}

export async function addNews(d) {
  const rows = await req("news?select=id", {
    method: "POST", auth: true, prefer: "return=representation",
    body: [{ t: String(d.t || "").trim(), b: String(d.b || "").trim(), type: d.type || "news" }]
  });
  return rows && rows[0];
}

export function deleteNews(id) { return req("news?id=eq." + enc(id), { method: "DELETE", auth: true }) }

export async function saveService(id, d) {
  const row = { n: d.n, c: d.c, sp: d.sp || "", p: d.p || "", d: d.d || "", h24: !!d.h24, v: !!d.v, away: !!d.away };
  if (id) return req("services?id=eq." + enc(id), { method: "PATCH", auth: true, body: row });
  return req("services", { method: "POST", auth: true, body: [{ ...row, id: newId(), ord: Date.now() }] });
}

export function deleteService(id) { return req("services?id=eq." + enc(id), { method: "DELETE", auth: true }) }

export async function seedServices(list) {
  const rows = (list || []).map(s => ({
    id: String(s.id), n: s.n, c: s.c, sp: s.sp || "", p: s.p || "", d: s.d || "",
    h24: !!s.h24, away: !!s.away, v: !!s.v, ord: s.ord != null ? s.ord : Number(s.id) || null
  }));
  for (let i = 0; i < rows.length; i += 100) {
    await req("services", { method: "POST", auth: true, prefer: "resolution=merge-duplicates,return=minimal", body: rows.slice(i, i + 100) });
  }
  return rows.length;
}

// ---------- تفاعلات الأخبار (👍 / ❤️) ----------
// القراءة عامة، والكتابة بالمفتاح العام: كل جهاز له معرّف عشوائي محفوظ في المتصفح.
export const listReactions = () => req("news_reactions?select=news_id,kind,device");
export const setReaction = (newsId, kind, device) =>
  req("news_reactions", { method: "POST", prefer: "return=minimal", body: [{ news_id: String(newsId), device: String(device), kind: String(kind) }] });
export const clearReaction = (newsId, device) =>
  req("news_reactions?news_id=eq." + enc(newsId) + "&device=eq." + enc(device), { method: "DELETE" });

// ---------- إشعار فوري بعد موافقة الأدمن ----------
// بينادي دالة trigger_push في Supabase (Postgres + pg_net) اللي بتشغّل وركر
// الإشعارات على طول بدل ما نستنى الـ٥ دقايق. مفيش CORS ولا دالة Edge.
// لو الدالة مش موجودة أو مفيش توكن، بترجع false وبنكمل عادي (الوركر هيلقطها في ميعاده).
export async function triggerPushNow() {
  try {
    const h = await headers(true);
    const res = await fetch(rest("rpc/trigger_push"), {
      method: "POST",
      headers: { ...h, "Content-Type": "application/json" },
      body: "{}"
    });
    return res.ok;
  } catch (e) { return false }
}
// js/supabase.js — طبقة البيانات على Supabase (REST/PostgREST).
// فايربيز فضل مسؤول عن تسجيل الدخول والإشعارات بس، والبيانات (الأنشطة، الأخبار،
// الطلبات) بقت هنا. مفيش SDK: بنكلم REST مباشرة، عشان التطبيق يفضل خفيف
// ويشتغل على شبكة موبايل ضعيفة زي الأول.
import { supabaseConfig } from "./config.js";
import * as FB from "./firebase.js";

export const configured = !!(supabaseConfig && supabaseConfig.url && supabaseConfig.key);

const rest = p => supabaseConfig.url.replace(/\/+$/, "") + "/rest/v1/" + p;
const enc = v => encodeURIComponent(String(v));

let tok = { uid: "", token: "", exp: 0 };

// التوكن: للقراءة العامة بنستخدم المفتاح العام بس. للكتابة باسم الأدمن بنبعت
// توكن فايربيز بتاع المستخدم، وSupabase بيتحقق منه ويطبق سياسات RLS.
async function headers(auth) {
  const h = { apikey: supabaseConfig.key };
  if (!auth) return h;
  const f = await FB.init();
  const u = f && f.auth ? f.auth.currentUser : null;
  if (!u) throw Object.assign(new Error("not-signed-in"), { code: "not-signed-in" });
  if (tok.uid !== u.uid || !tok.token || tok.exp - 60000 < Date.now()) {
    const r = await u.getIdTokenResult();
    tok = { uid: u.uid, token: r.token, exp: new Date(r.expirationTime).getTime() };
  }
  h.Authorization = "Bearer " + tok.token;
  return h;
}

async function req(path, o = {}) {
  const h = await headers(!!o.auth);
  if (o.body !== undefined) h["Content-Type"] = "application/json";
  if (o.prefer) h.Prefer = o.prefer;
  const res = await fetch(rest(path), {
    method: o.method || "GET",
    headers: h,
    body: o.body === undefined ? undefined : JSON.stringify(o.body)
  });
  const txt = await res.text();
  let data = null;
  try { data = txt ? JSON.parse(txt) : null } catch (e) { data = null }
  if (!res.ok) {
    const msg = (data && (data.message || data.hint)) || ("HTTP " + res.status);
    throw Object.assign(new Error(msg), { status: res.status, code: data && data.code });
  }
  return data;
}

const AUTH = { auth: true };
const nowIso = () => new Date().toISOString();
const newId = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : "s" + Date.now() + Math.random().toString(36).slice(2, 8);

// ---------- قراءة عامة ----------
export const listServices = () => req("services?select=id,n,o,c,sp,p,d,h24,away,v,ord&order=ord.asc");
export const listNews = (n) => req("news?select=id,t,b,type,at&order=at.desc&limit=" + (n || 60));

// ---------- كتابة عامة ----------
export function submitRequest(r) {
  return req("requests", {
    method: "POST",
    body: [{
      n: String(r.n || "").trim(),
      o: String(r.o || "").trim(),
      c: String(r.c || ""),
      p: String(r.p || "").replace(/\s/g, ""),
      a: String(r.a || "").trim(),
      d: String(r.d || "").trim(),
      status: "pending"
    }]
  });
}

export function submitNewsRequest(r) {
  const type = ["news", "urgent", "death"].includes(r.type) ? r.type : "news";
  return req("news_requests", {
    method: "POST",
    body: [{ t: String(r.t || "").trim(), b: String(r.b || "").trim(), type, status: "pending" }]
  });
}

// ---------- تحديث حيّ بالدوران (polling) ----------
// بنسأل السيرفر كل فترة بدل ما نفتح اتصال دائم. أرخص وأثبت على الموبايل،
// وبيوقف أول ما الشاشة تتخفي (التطبيق بيتحكم في ده من بره).
function poll(load, cb, onErr, every) {
  let stopped = false, timer = null;
  const run = async () => {
    if (stopped) return;
    try { const rows = await load(); if (!stopped) cb(rows || []) }
    catch (e) { if (onErr) onErr(e) }
    if (!stopped) timer = setTimeout(run, every);
  };
  run();
  return () => { stopped = true; if (timer) clearTimeout(timer) };
}
export const watchServices = (cb, onErr, every) => poll(listServices, cb, onErr, every || 120000);
export const watchNews = (cb, onErr, every) => poll(listNews, cb, onErr, every || 60000);

// ---------- لوحة الأدمن ----------
export const adminServices = () => req("services?select=id,n,o,c,sp,p,d,h24,away,v,ord&order=ord.asc", AUTH);
export const adminNews = () => req("news?select=id,t,b,type,at&order=at.desc&limit=60", AUTH);
export const adminRequests = () => req("requests?select=id,n,o,c,p,a,d,status,at&status=eq.pending&order=at.desc", AUTH);
export const adminNewsRequests = () => req("news_requests?select=id,t,b,type,status,at&status=eq.pending&order=at.desc", AUTH);

export async function isAdmin(uid) {
  const rows = await req("admins?select=uid&uid=eq." + enc(uid) + "&limit=1", AUTH);
  return !!(rows && rows.length);
}

export async function approveRequest(r) {
  const id = newId();
  const row = {
    id, n: r.n, o: String(r.o || "").trim(), c: r.c || "", sp: "", p: r.p || "",
    d: [r.a, r.d].filter(Boolean).join("، "),
    h24: false, away: false, v: true, ord: Date.now(), from_request: r.id
  };
  await req("services", { method: "POST", auth: true, body: [row] });
  await req("requests?id=eq." + enc(r.id), { method: "PATCH", auth: true, body: { status: "approved", reviewed_at: nowIso(), service_id: id } });
}

export function rejectRequest(id) {
  return req("requests?id=eq." + enc(id), { method: "PATCH", auth: true, body: { status: "rejected", reviewed_at: nowIso() } });
}

export async function approveNewsRequest(n) {
  const rows = await req("news?select=id", {
    method: "POST", auth: true, prefer: "return=representation",
    body: [{ t: n.t, b: n.b || "", type: n.type || "news" }]
  });
  const newsId = rows && rows[0] ? rows[0].id : null;
  await req("news_requests?id=eq." + enc(n.id), { method: "PATCH", auth: true, body: { status: "approved", reviewed_at: nowIso(), news_id: newsId } });
  return newsId;
}

export function rejectNewsRequest(id) {
  return req("news_requests?id=eq." + enc(id), { method: "PATCH", auth: true, body: { status: "rejected", reviewed_at: nowIso() } });
}

export async function addNews(d) {
  const rows = await req("news?select=id", {
    method: "POST", auth: true, prefer: "return=representation",
    body: [{ t: String(d.t || "").trim(), b: String(d.b || "").trim(), type: d.type || "news" }]
  });
  return rows && rows[0];
}

export function deleteNews(id) { return req("news?id=eq." + enc(id), { method: "DELETE", auth: true }) }

export async function saveService(id, d) {
  const row = { n: d.n, c: d.c, sp: d.sp || "", p: d.p || "", d: d.d || "", h24: !!d.h24, v: !!d.v, away: !!d.away };
  if (id) return req("services?id=eq." + enc(id), { method: "PATCH", auth: true, body: row });
  return req("services", { method: "POST", auth: true, body: [{ ...row, id: newId(), ord: Date.now() }] });
}

export function deleteService(id) { return req("services?id=eq." + enc(id), { method: "DELETE", auth: true }) }

export async function seedServices(list) {
  const rows = (list || []).map(s => ({
    id: String(s.id), n: s.n, c: s.c, sp: s.sp || "", p: s.p || "", d: s.d || "",
    h24: !!s.h24, away: !!s.away, v: !!s.v, ord: s.ord != null ? s.ord : Number(s.id) || null
  }));
  for (let i = 0; i < rows.length; i += 100) {
    await req("services", { method: "POST", auth: true, prefer: "resolution=merge-duplicates,return=minimal", body: rows.slice(i, i + 100) });
  }
  return rows.length;
}

// ---------- تفاعلات الأخبار (👍 / ❤️) ----------
// القراءة عامة، والكتابة بالمفتاح العام: كل جهاز له معرّف عشوائي محفوظ في المتصفح.
export const listReactions = () => req("news_reactions?select=news_id,kind,device");
export const setReaction = (newsId, kind, device) =>
  req("news_reactions", { method: "POST", prefer: "return=minimal", body: [{ news_id: String(newsId), device: String(device), kind: String(kind) }] });
export const clearReaction = (newsId, device) =>
  req("news_reactions?news_id=eq." + enc(newsId) + "&device=eq." + enc(device), { method: "DELETE" });

// ---------- إشعار فوري بعد موافقة الأدمن ----------
// بينادي دالة Supabase اللي بتشغّل وركر الإشعارات على طول بدل ما نستنى الـ٥ دقايق.
// لو الدالة مش منشورة أو مفيش توكن، بترجع false وبنكمل عادي (الوركر هيلقطها في ميعاده).
export async function triggerPushNow() {
  try {
    const h = await headers(true);
    const res = await fetch(supabaseConfig.url.replace(/\/+$/, "") + "/functions/v1/push-now", { method: "POST", headers: h });
    return res.ok;
  } catch (e) { return false }
}
