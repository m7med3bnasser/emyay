// خدمات امياي — Google Analytics 4 (gtag).
// بيحمّل الوسم وبيبعت أحداث للشاشات والأفعال المهمة (بحث، أقسام، اتصال/واتساب، مفضلة، تفاعل أخبار، إرسال طلب).
(function () {
  var ID = (document.currentScript && document.currentScript.getAttribute("data-ga")) || "G-XEXV5NQ7FV";
  var VIEWS = { home: "الرئيسية", explore: "استكشف", news: "الأخبار", add: "إضافة منشأة", market: "السوق" };

  var s = document.createElement("script");
  s.async = true;
  s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(ID);
  document.head.appendChild(s);

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  window.gtag = window.gtag || gtag;
  gtag("js", new Date());
  gtag("config", ID, { anonymize_ip: true, send_page_view: true });

  function ev(name, params) {
    try { window.gtag("event", name, params || {}); } catch (e) {}
  }
  function view() {
    var v = (location.hash || "#home").slice(1);
    if (!VIEWS[v]) v = "home";
    return v;
  }
  function txt(el) { return el ? (el.textContent || "").trim().slice(0, 80) : ""; }

  // الشاشة المفتوحة
  var lastView = null;
  function sendView() {
    var v = view();
    if (v === lastView) return;
    lastView = v;
    ev("view_open", { view: v, view_name: VIEWS[v] });
  }
  sendView();
  window.addEventListener("hashchange", function () { setTimeout(sendView, 0); });

  // البحث (من الرئيسية ومن صفحة استكشف)
  var tmr = null;
  function onSearch(e) {
    var input = e.target;
    if (!input || (input.id !== "hq" && input.id !== "q")) return;
    clearTimeout(tmr);
    tmr = setTimeout(function () {
      var term = (input.value || "").trim();
      if (term.length < 2) return;
      ev("search", { search_term: term.slice(0, 60), search_from: input.id === "hq" ? "home" : "explore" });
    }, 900);
  }
  document.addEventListener("input", onSearch, true);

  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t || !t.closest) return;

    var cat = t.closest(".cat") || t.closest("#chips .chip");
    if (cat) {
      if (cat.dataset.fav) { ev("filter_favorites", {}); }
      else if (cat.dataset.c !== undefined) { ev("category_open", { category: cat.dataset.c || "الكل" }); }
      return;
    }

    var call = t.closest("a.call");
    if (call) {
      var card = call.closest(".card");
      ev("contact_click", { method: "call", service: card ? txt(card.querySelector("h3")) : "" });
      return;
    }
    var wa = t.closest("a.wa");
    if (wa) {
      var c2 = wa.closest(".card");
      ev("contact_click", { method: "whatsapp", service: c2 ? txt(c2.querySelector("h3")) : "" });
      return;
    }
    var maps = t.closest('.acts a[href*="google.com/maps"]');
    if (maps) {
      var c3 = maps.closest(".card");
      ev("contact_click", { method: "maps", service: c3 ? txt(c3.querySelector("h3")) : "" });
      return;
    }

    var heart = t.closest(".heart");
    if (heart) {
      setTimeout(function () {
        ev("favorite_toggle", { action: txt(heart) === "❤️" ? "add" : "remove" });
      }, 0);
      return;
    }

    var rx = t.closest("[data-rx]");
    if (rx) {
      setTimeout(function () {
        ev("news_reaction", { reaction: rx.dataset.rx, active: rx.getAttribute("aria-pressed") === "true" });
      }, 0);
      return;
    }

    if (t.closest("#ibtn")) { ev("install_open", {}); return; }
    if (t.closest("#nbtn")) {
      setTimeout(function () {
        ev("notifications_click", { granted: (window.Notification && Notification.permission) === "granted" });
      }, 1500);
      return;
    }
  }, true);

  // إرسال طلب منشأة أو خبر (بعد ما يظهر تأكيد الإرسال)
  var toastEl = document.getElementById("toast");
  if (toastEl && window.MutationObserver) {
    var seen = "";
    new MutationObserver(function () {
      var m = (toastEl.textContent || "").trim();
      if (!m || m === seen) return;
      seen = m;
      if (m.indexOf("✅") === -1) return;
      if (m.indexOf("إعلانك") > -1) ev("market_post", {});
      else if (m.indexOf("طلبك") > -1) ev("business_request", {});
      else if (m.indexOf("خبرك") > -1) ev("news_request", {});
    }).observe(toastEl, { childList: true, characterData: true, subtree: true });
  }

  // تثبيت التطبيق فعليًا
  window.addEventListener("appinstalled", function () { ev("app_install", {}); });
})();
