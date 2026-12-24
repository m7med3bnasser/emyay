// زرار «ثبّت التطبيق»: أندرويد/كروم بضغطة، وآيفون بشيت صغير فيه خطوات المشاركة.
const btn = document.getElementById("ibtn");
const sheet = document.getElementById("isheet");
const closeBtn = document.getElementById("iclose");
let deferred = null;

const installed = () =>
  (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function showSheet() { if (sheet) sheet.hidden = false; }
function hideSheet() { if (sheet) sheet.hidden = true; }

// كروم بيقول لنا إمتى يقدر يثبّت، بنمسك الحدث ونستنى الضغطة.
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferred = e;
  if (btn && !installed()) btn.hidden = false;
});

window.addEventListener("appinstalled", () => {
  deferred = null;
  if (btn) btn.hidden = true;
  hideSheet();
});

if (btn) {
  // مثبّت خلاص: مفيش زرار. آيفون: الزرار بيفتح الشيت. غيره: بيستنى حدث التثبيت.
  if (installed()) btn.hidden = true;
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
