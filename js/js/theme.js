// وضع الليل/النهار: بيحفظ اختيار المستخدم في localStorage، وبيتبع إعداد الجهاز لو مفيش اختيار.
(function () {
  var KEY = "theme";
  var root = document.documentElement;
  var mq = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  var COLOR = { light: "#0f4c45", dark: "#12302a" };
  var LABEL = { light: "الوضع الليلي", dark: "الوضع النهاري" };
  var ICON = { light: "🌙", dark: "☀️" };

  function stored() {
    try { var v = localStorage.getItem(KEY); return (v === "light" || v === "dark") ? v : null; }
    catch (e) { return null; }
  }

  function apply(t) {
    root.setAttribute("data-theme", t);
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", COLOR[t] || COLOR.light);
    var b = document.getElementById("tbtn");
    if (b) {
      b.textContent = ICON[t] || ICON.light;
      b.setAttribute("aria-pressed", t === "dark" ? "true" : "false");
      b.setAttribute("aria-label", LABEL[t] || LABEL.light);
      b.title = LABEL[t] || LABEL.light;
    }
  }

  function effective() {
    var s = stored();
    if (s) return s;
    return (mq && mq.matches) ? "dark" : "light";
  }

  apply(effective());

  document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest ? e.target.closest("#tbtn") : null;
    if (!b) return;
    var next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    try { localStorage.setItem(KEY, next); } catch (_) {}
    apply(next);
  });

  if (mq && mq.addEventListener) {
    mq.addEventListener("change", function () { if (!stored()) apply(mq.matches ? "dark" : "light"); });
  }
})();
