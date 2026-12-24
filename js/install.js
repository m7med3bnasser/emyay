// زرار «ثبّت التطبيق»: أندرويد/كروم بضغطة، وآيفون بشيت صغير فيه خطوات المشاركة.
const btn = document.getElementById("ibtn");
const sheet = document.getElementById("isheet");
const closeBtn = document.getElementById("iclose");
let deferred = null;

const installed = () =>
  (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
// متصفح جوه تطبيق (فيسبوك، إنستجرام، ماسنجر، تيك توك، أو WebView أندرويد): مفيش حدث تثبيت خالص،
// فبنحط ملاحظة مكان الزرار بدل ما الزرار يختفي والناس تحتار.
const inAppBrowser = (() => {
  const ua = navigator.userAgent || "";
  return /FBAN|FBAV|FB_IAB|FB4A|FB_APP|Messenger|Instagram|musical_ly|BytedanceWebview|TikTok/i.test(ua) ||
    (/Android/i.test(ua) && /;\s*wv\)/i.test(ua));
})();
const imsg = document.getElementById("imsg");
const IN_APP_NOTE = "التثبيت مش شغال من جوه التطبيق ده. افتح اللينك من سفاري أو كروم، وبعدها دوس «ثبّت التطبيق».";
function showInAppNote() {
  if (btn) btn.hidden = true;
  if (imsg) { imsg.textContent = IN_APP_NOTE; imsg.hidden = false; }
}

function showSheet() { if (sheet) sheet.hidden = false; }
function hideSheet() { if (sheet) sheet.hidden = true; }

// كروم بيقول لنا إمتى يقدر يثبّت، بنمسك الحدث ونستنى الضغطة.
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferred = e;
  if (btn && !installed() && !inAppBrowser) btn.hidden = false;
});

window.addEventListener("appinstalled", () => {
  deferred = null;
  if (btn) btn.hidden = true;
  hideSheet();
});

if (btn) {
  // مثبّت خلاص: مفيش زرار. آيفون: الزرار بيفتح الشيت. غيره: بيستنى حدث التثبيت.
  if (installed()) btn.hidden = true;
  else if (inAppBrowser) showInAppNote();
  else if (isIOS()) btn.hidden = false;

  btn.addEventListener("click", () => {
    if (deferred) {
      const d = deferred;
      deferred = null;
      // منستناش userChoice: لو الحوار ما ظهرش (أو المستخدم سابه) الزرار ما يعلّقش.
      try { d.prompt(); } catch (e) { showSheet(); return; }
      btn.hidden = true;
      return;
    }
    showSheet();
  });
}

if (closeBtn) closeBtn.addEventListener("click", hideSheet);
if (sheet) sheet.addEventListener("click", (e) => { if (e.target === sheet) hideSheet(); });
