// limits.js — مدد ظهور الحاجات اللي ليها وقت.
// كل الأرقام هنا في مكان واحد: عايز الشريط يفضل أكتر أو أقل؟ غيّر الرقم وبس،
// مفيش أي رقم تاني متكرر في الكود.
export const LIMITS = {
  urgentHours: 24, // شريط الخبر العاجل: يختفي لوحده بعد ٢٤ ساعة من نشر الخبر
  adDays: 7        // الإعلان الممول: يختفي لوحده بعد ٧ أيام من بدايته
};

// اتحسب من إمتى؟ لو التاريخ مش موجود بنرجّع false عشان ما نختفيش حاجة غلط.
export function isExpired(startMs, limitMs) {
  const t = Number(startMs);
  return Number.isFinite(t) && t > 0 && Date.now() - t > limitMs;
}
