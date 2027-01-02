// الفتحة الممولة (promo slot)
// دلوقتي ثابتة في الكود: خدمة واحدة بتطلع أول نتيجة لما حد يكتب كلمة معينة،
// أو أول واحد في قسم معين.
//
// الشكل ده متعمّد إنه يتحوّل لجدول في السيرفر بعدين من غير ما نلمس العرض:
// نفس الحقول (serviceId / keys / cat / label / active / until) لو بقت
// في جدول promo_slots، بنجيبها ونحطها في PROMO ونكمل زي ما إحنا.
// وlabel فاضي = من غير أي علامة على الكارت، وأول ما يتحط فيه "إعلان"
// أو اسم الشركة الدافعة بيظهر لوحده.

import { LIMITS } from "./limits.js";

export const PROMO = [
  {
    id: "abdo-wza-transport",
    serviceId: "e29f9b48-2261-47f9-a8d9-5b5b178d1b6b", // عبده وزه ملاكي سبعه راكب وسوزوكي
    keys: ["سوزوكي", "سوزوكى", "ملاكي", "ملاكى"],
    cat: "مواصلات",
    label: "",
    active: true,
    since: "2027-01-02" // بداية الإعلان: بيقف لوحده بعد LIMITS.adDays (js/limits.js)
  }
];

// نفس تطبيع البحث اللي في app.js، عشان سوزوكي/سوزكى و ملاكي/ملاكى يتطابقوا
const nk = s => String(s ?? "").toLowerCase()
  .replace(/[\u064B-\u0652\u0640]/g, "")
  .replace(/[أإآ]/g, "ا")
  .replace(/ى/g, "ي")
  .replace(/ة/g, "ه")
  .replace(/[٠-٩]/g, d => d.charCodeAt(0) - 1632)
  .trim();

// السكلتون: بنشيل الواو والياء عشان سوزوكي/سوزكي/سوزكى كلهم يبقوا نفس الحاجة
const sk = s => nk(s).replace(/[وي]/g, "");

// آخر ميعاد يظهر فيه الإعلان: until لو مكتوب، وإلا since + المدة من js/limits.js
const adEnd = p => {
  if (p.until) return Date.parse(p.until);
  const from = p.since ? Date.parse(p.since) : NaN;
  return Number.isFinite(from) ? from + LIMITS.adDays * 864e5 : NaN;
};

export function promoFor(q, cat) {
  const nq = nk(q), nc = nk(cat);
  for (const p of PROMO) {
    if (!p.active) continue;
    const end = adEnd(p);
    if (Number.isFinite(end) && Date.now() > end) continue;
    const hitKey = nq && (p.keys || []).some(k => {
      const key = nk(k);
      if (!key) return false;
      if (nq.includes(key)) return true;
      if (nq.length >= 3 && key.startsWith(nq)) return true;
      return nq.length >= 4 && sk(nq) === sk(key);
    });
    const hitCat = nc && p.cat && nk(p.cat) === nc;
    if (hitKey || hitCat) return p;
  }
  return null;
}

// بترجّع لستة جديدة فيها الخدمة الممولة في الأول (من غير ما تكررها)
export function promote(list, q, cat) {
  list.forEach(s => { if (s._promo) delete s._promo });
  const p = promoFor(q, cat);
  if (!p) return list;
  const i = list.findIndex(s => String(s.id) === String(p.serviceId));
  if (i < 1) return list;
  const out = list.slice();
  const item = out.splice(i, 1)[0];
  if (p.label) item._promo = p.label;
  out.unshift(item);
  return out;
}
