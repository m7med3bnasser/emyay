// خدمات امياي — public app.
// Data source: Firestore when js/config.js is filled in, otherwise the bundled data.js.
import * as DB from "./supabase.js";
import * as FB from "./firebase.js";
import { CATS } from "./cats.js";
import { promote } from "./promo.js";
import { LIMITS, isExpired } from "./limits.js";

const DATA_MISSING = typeof window.SERVICES === "undefined";
let SERVICES = (window.SERVICES || []).map(s => ({ ...s, id: String(s.id), ord: s.ord ?? s.id }));

const ADMIN = "الأدمن";
const EMG = [["الإسعاف","123"],["النجدة","122"],["المطافي","180"]];
// الأخبار بتيجي من السيرفر بس. مفيش أي أخبار مكتوبة جوه الكود،
// عشان مفيش حاجة تظهر للناس مش نازلة من الإدارة فعلاً.
let NEWS = [];
// newsState: loading (بنجيب) | ok (وصلت) | offline (مفيش نت) | error (السيرفر مش راضي)
let newsState = DB.configured ? "loading" : "ok";
function newsEmpty(){
  if(newsState==="loading") return '<div class="empty">بنجيب الأخبار…</div>';
  if(newsState==="offline") return '<div class="empty">مفيش نت دلوقتي.<br>الأخبار هتظهر أول ما الاتصال يرجع.</div>';
  if(newsState==="error") return '<div class="empty">مش قادرين نجيب الأخبار دلوقتي.<br>جرّب تحديث الصفحة بعد شوية.</div>';
  return '<div class="empty">مفيش أخبار جديدة دلوقتي.<br>أي خبر جديد تنزله الإدارة هيظهر هنا.</div>';
}

const $ = i => document.getElementById(i);
const esc = s => String(s ?? "").replace(/[&<>"]/g, m => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[m]));
function norm(s){s=String(s).toLowerCase().replace(/[\u064B-\u0652\u0640]/g,"").replace(/[أإآ]/g,"ا").replace(/ى/g,"ي").replace(/ة/g,"ه");
  return s.replace(/[٠-٩]/g,d=>d.charCodeAt(0)-1632)}
function wa(p){let d=p.replace(/\D/g,"");if(d.indexOf("0020")==0)d=d.slice(2);if(d.indexOf("20")==0)return d;return "20"+d.replace(/^0/,"")}
const ms = t => typeof t === "number" ? t : typeof t === "string" ? (Date.parse(t) || Date.now()) : (t && typeof t.toMillis === "function" ? t.toMillis() : Date.now());
function ago(t){const m=Math.floor((Date.now()-ms(t))/6e4);if(m<60)return "من "+Math.max(m,1)+" دقيقة";const h=Math.floor(m/60);if(h<24)return "من "+h+" ساعة";return "من "+Math.floor(h/24)+" يوم"}

const st = {q:"",cat:"",fav:false,nt:"",lim:30,sig:""};
let favs = [];
try { favs = JSON.parse(localStorage.getItem("fav") || "[]").map(String) } catch (e) {}
const saveFavs = () => { try { localStorage.setItem("fav", JSON.stringify(favs)) } catch (e) {} };
function toast(m){const t=$("toast");t.textContent=m;t.classList.add("on");setTimeout(()=>t.classList.remove("on"),3000)}

function index(){ SERVICES.forEach(s=>{s.kn=norm(s.n);s.kc=norm(s.c);s.ksp=norm(s.sp||"");s.kd=norm(s.d||"");s.k=norm(s.n+" "+s.c+" "+(s.sp||"")+" "+(s.d||""))}); SERVICES.sort((a,b)=>(a.ord||0)-(b.ord||0)) }
function rank(s,q){ if(!q) return 0;
  if(s.kn.indexOf(q)>-1) return 1;
  if(s.kc.indexOf(q)>-1) return 2;
  if(s.ksp.indexOf(q)>-1) return 3;
  if(s.kd.indexOf(q)>-1) return 4;
  return -1 }
function rankSort(list,q){ if(!q) return list;
  return list.map(s=>[rank(s,q),s]).filter(x=>x[0]>0)
    .sort((a,b)=>a[0]-b[0]||((a[1].ord||0)-(b[1].ord||0))).map(x=>x[1]) }

function svc(s){const f=favs.includes(s.id),m=/^01[0125]\d{8}$/.test(s.p||"");
  let a=s.p?'<a class="call" href="tel:'+esc(s.p)+'">📞 اتصال</a>'+(m?'<a class="wa" href="https://wa.me/'+wa(s.p)+'">💬 واتساب</a>':''):'';
  a+='<a href="https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(s.n+" امياي")+'">📍 الموقع</a>';
  return '<div class="card"><div class="row"><h3>'+esc(s.n)+'</h3><button class="heart" data-f="'+esc(s.id)+'" aria-label="مفضلة">'+(f?"❤️":"🤍")+'</button></div>'+
  '<div><span class="tag">'+esc(s.c)+'</span>'+(s.sp&&s.sp.trim()!==(s.c||'').trim()?'<span class="tag">'+esc(s.sp)+'</span>':'')+(s._promo?'<span class="tag">'+esc(s._promo)+'</span>':'')+(s.h24?'<span class="tag">🕐 24 ساعة</span>':'')+'</div>'+
  (s.o?'<p class="own" style="margin:2px 0 6px;font-size:.82rem">صاحب النشاط: '+esc(s.o)+'</p>':'')+
  (s.d?'<p>'+esc(s.d)+'</p>':'')+'<div class="acts">'+a+'</div></div>'}
const DEV=(()=>{try{let d=localStorage.getItem("emyay-device");if(!d){d=(window.crypto&&crypto.randomUUID)?crypto.randomUUID():"d"+Date.now().toString(36)+Math.random().toString(36).slice(2,8);localStorage.setItem("emyay-device",d)}return d}catch(e){return "d"+Date.now().toString(36)}})();
let RX={},MY={};   // RX: news_id -> {like,heart} عدد، MY: news_id -> التفاعل بتاعي
function rxRow(n){
  const c=RX[n.id]||{like:0,heart:0}, mine=MY[n.id];
  return '<div class="rxs">'+
    '<button class="rx" data-rx="like" data-id="'+esc(n.id)+'" aria-pressed="'+(mine==="like")+'" aria-label="أعجبني">👍 <b>'+(c.like||0)+'</b></button>'+
    '<button class="rx" data-rx="heart" data-id="'+esc(n.id)+'" aria-pressed="'+(mine==="heart")+'" aria-label="قلب">❤️ <b>'+(c.heart||0)+'</b></button>'+
  '</div>';
}
function nw(n){const lbl={urgent:"عاجل",death:"وفيات",news:"خبر"}[n.type]||"خبر";
  return '<article class="news" data-nid="'+esc(n.id)+'"><span class="tag t-'+esc(n.type)+'">'+lbl+'</span><time>'+esc(ADMIN)+' · '+ago(n.at)+'</time><h3>'+esc(n.t)+'</h3><p>'+esc(n.b)+'</p>'+rxRow(n)+'</article>'}
const rxQ={};
function rxSync(id,fn){const p=(rxQ[id]||Promise.resolve()).then(fn,fn);rxQ[id]=p.catch(()=>{});return p}
let lastRx=0;
async function loadReactions(){
  if(!DB.configured)return;
  if(Date.now()-lastRx<15000)return;
  lastRx=Date.now();
  try{
    const rows=await DB.listReactions();
    const rx={},my={};
    (rows||[]).forEach(r=>{const o=rx[r.news_id]||(rx[r.news_id]={like:0,heart:0});o[r.kind]=(o[r.kind]||0)+1;if(r.device===DEV)my[r.news_id]=r.kind});
    RX=rx;MY=my;rerender();
  }catch(e){}
}
document.addEventListener("click",async e=>{
  const b=e.target.closest&&e.target.closest("[data-rx]");
  if(!b||!DB.configured)return;
  e.preventDefault();
  const id=b.dataset.id,kind=b.dataset.rx,cur=MY[id];
  const c=RX[id]||(RX[id]={like:0,heart:0});
  if(cur===kind){c[kind]=Math.max(0,(c[kind]||0)-1);delete MY[id]}
  else{if(cur)c[cur]=Math.max(0,(c[cur]||0)-1);c[kind]=(c[kind]||0)+1;MY[id]=kind}
  rerender();
  // الطلبات بتتنفذ بالترتيب لكل خبر، عشان الضغط السريع ما يخلّيش نتيجة قديمة تغلب الجديدة.
  const want=MY[id]||"";
  rxSync(id,async()=>{await DB.clearReaction(id,DEV);if(want)await DB.setReaction(id,want,DEV)})
    .catch(err=>console.warn("reaction",err));
});
const byNew = (a,b) => ms(b.at) - ms(a.at);

// ---------- كارت «النهاردة» ----------
// ليه ده في التطبيق: الناس تفتح امياي كل يوم مش بس لما تحتاج صنايعي.
// مواقيت الصلاة بتتحسب على الجهاز نفسه — مفيش أي خدمة مدفوعة ولا طلب نت،
// والحساب مكتوب هنا بالكامل عشان أي حد يقدر يراجعه:
//   الطريقة: الهيئة المصرية العامة للمساحة — الفجر 19.5°، العشاء 17.5°،
//            والعصر لما ظل الشيء يساوي طوله (مذهب الشافعي).
//   المكان الافتراضي: القاهرة، خط عرض 30.0444 وخط طول 31.2357.
//   التوقيت: توقيت القاهرة (Africa/Cairo) — التوقيت الصيفي بيتحسب لوحده من المتصفح.
const PLACE = { name: "القاهرة", lat: 30.0444, lng: 31.2357 };
const TZ = "Africa/Cairo";
const PRAYERS = [["fajr", "الفجر"], ["dhuhr", "الظهر"], ["asr", "العصر"], ["maghrib", "المغرب"], ["isha", "العشاء"]];
const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
const fixA = (a, b) => { const r = a - b * Math.floor(a / b); return r < 0 ? r + b : r };
function julian(y, m, d) {
  if (m <= 2) { y -= 1; m += 12 }
  const A = Math.floor(y / 100), B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5;
}
function sunPos(jd) {
  const D = jd - 2451545.0;
  const g = fixA(357.529 + 0.98560028 * D, 360);
  const q = fixA(280.459 + 0.98564736 * D, 360);
  const L = fixA(q + 1.915 * Math.sin(rad(g)) + 0.020 * Math.sin(rad(2 * g)), 360);
  const e = 23.439 - 0.00000036 * D;
  const RA = fixA(deg(Math.atan2(Math.cos(rad(e)) * Math.sin(rad(L)), Math.cos(rad(L)))) / 15, 24);
  return { decl: deg(Math.asin(Math.sin(rad(e)) * Math.sin(rad(L)))), eqt: q / 15 - RA };
}
// بترجع ساعات اليوم بالساعة العالمية (UTC) لكل صلاة
function prayerHours(y, m, d) {
  const lat = PLACE.lat, lng = PLACE.lng;
  const jd = julian(y, m, d) - lng / (15 * 24);
  const midDay = t => fixA(12 - sunPos(jd + t).eqt - lng / 15, 24);
  const angleTime = (angle, t, ccw) => {
    const decl = sunPos(jd + t).decl;
    const cosH = (-Math.sin(rad(angle)) - Math.sin(rad(decl)) * Math.sin(rad(lat))) / (Math.cos(rad(decl)) * Math.cos(rad(lat)));
    const t2 = deg(Math.acos(Math.min(1, Math.max(-1, cosH)))) / 15;
    return midDay(t) + (ccw ? -t2 : t2);
  };
  const decl = sunPos(jd + 13 / 24).decl;
  const asrAngle = -deg(Math.atan(1 / (1 + Math.tan(rad(Math.abs(lat - decl))))));
  return {
    fajr: angleTime(19.5, 5 / 24, true),
    dhuhr: midDay(12 / 24),
    asr: angleTime(asrAngle, 13 / 24, false),
    maghrib: angleTime(0.833, 18 / 24, false),
    isha: angleTime(17.5, 18 / 24, false)
  };
}
function todayPrayers(now) {
  const base = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const h = prayerHours(now.getFullYear(), now.getMonth() + 1, now.getDate());
  return PRAYERS.map(([k, n]) => ({ k, n, at: new Date(base + h[k] * 3600e3) }));
}
// الوقت بيتعرض ١٢ ساعة مع ص/م — أسرع في الفهم من ١٤:٤٥
const hhmm = d => {
  const s = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: TZ }).format(d);
  return s.replace(/\s?AM/i, " ص").replace(/\s?PM/i, " م");
};
function left(d, now) {
  let m = Math.max(0, Math.round((d - now) / 6e4));
  const h = Math.floor(m / 60); m = m % 60;
  return (h ? h + " ساعة" + (m ? " و" : "") : "") + (m || !h ? m + " دقيقة" : "");
}
const AR_MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const AR_DAYS = ["الأحد", "الاتنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const arDay = d => AR_DAYS[d.getDay()] + " " + d.getDate() + " " + AR_MONTHS[d.getMonth()];
const dayName = s => { const p = String(s || "").split("-").map(Number); return p.length === 3 ? arDay(new Date(p[0], p[1] - 1, p[2])) : "" };

// أسعار اليوم: بتيجي من ملف prices.json في نفس الموقع، اللي بيتحدّث لوحده كل يوم
// من GitHub Action (scripts/prices.mjs). مفيش أي رقم مكتوب في الكود.
// آخر نسخة بتتخزن على الجهاز عشان الكارت يفضل شغال لو النت قطع.
const PRICE_ROWS = [["usd", "الدولار", "جنيه"], ["gold24", "عيار ٢٤", "جنيه/جرام"], ["gold21", "عيار ٢١", "جنيه/جرام"]];
let PD = null;          // {days:[...]} مرتب من القديم للجديد
let pricesState = "loading";
try { const c = JSON.parse(localStorage.getItem("emyay-prices") || "null"); if (c && c.days && c.days.length) PD = c } catch (e) {}
function savePricesLocal(d) { try { localStorage.setItem("emyay-prices", JSON.stringify(d)) } catch (e) {} }
const money = v => Number(v).toLocaleString("en-EG", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
function chgHTML(v) {
  if (v === null || v === undefined || isNaN(Number(v)) || Number(v) === 0) return "";
  const n = Number(v), up = n > 0;
  return '<em class="' + (up ? "up" : "down") + '">' + (up ? "▲" : "▼") + " " + money(Math.abs(n)) + "</em>";
}
function pricesHTML() {
  const days = PD && PD.days ? PD.days : [];
  const t = days[days.length - 1], p = days[days.length - 2];
  if (!t) {
    if (pricesState === "loading") return '<div class="tdnote">بنجيب أسعار اليوم…</div>';
    return '<div class="tdnote">أسعار اليوم لسه ما نزلتش.<br>بتنزل لوحدها كل يوم الصبح.</div>';
  }
  // التغيّر لازم يبقى معقول: لو طلع أكبر من ٢٠٪ من السعر بنرميه بدل ما نعرض رقم غريب
  const sane = (c, v) => (c === null || c === undefined || isNaN(Number(c)) || Math.abs(Number(c)) > v * 0.2) ? null : c;
  const val = (row, k) => { const v = t[k]; if (v === null || v === undefined) return null;
    const fromPrev = (p && p[k] != null) ? Math.round((v - p[k]) * 100) / 100 : null;
    let c = sane(t[k + "_chg"], v);
    if (c === null) c = sane(fromPrev, v);
    return { v, c } };
  const row = (label, unit, r) => '<div class="tdp"><span>' + label + '</span><b>' + money(r.v) + '</b><i>' + unit + '</i>' + chgHTML(r.c) + '</div>';
  const usd = val(t, "usd"), g24 = val(t, "gold24"), g21 = val(t, "gold21");
  const world = t.src === "international";
  const srcName = world ? "" : (t.src || "");
  const when = t.fetched_at ? new Date(t.fetched_at) : null;
  const whenTxt = when && !isNaN(when) ? arDay(when) + " " + hhmm(when) : "";
  return '<div class="tdps">' +
      (usd ? row("الدولار", "جنيه", usd) : "") +
      (g24 || g21 ? '<div class="tdphead">الذهب (' + (world ? "سعر عالمي" : "سعر السوق المصري") + ')</div>' : "") +
      (g24 ? row("عيار ٢٤", "جنيه/جرام", g24) : "") +
      (g21 ? row("عيار ٢١", "جنيه/جرام", g21) : "") +
    '</div>' +
    (world ? '<div class="tdnote">ده سعر السوق العالمي مش سعر المحل. سعر السوق المصري بيزيد عليه بهامش محلي (مصنعية وشغل)، فسعر المحل بيبقى أعلى.</div>' : "") +
    '<div class="tdnote tdwhen">' + (srcName ? "المصدر: " + esc(srcName) + " · " : "") + (whenTxt ? "آخر تحديث: " + whenTxt : "") + '</div>';
}
function renderToday() {
  const box = $("today"); if (!box) return;
  const now = new Date();
  const ps = todayPrayers(now);
  const next = ps.filter(p => p.at > now)[0];
  const list = ps.map(p => '<span' + (next && p.k === next.k ? ' class="on"' : '') + '><i>' + p.n + '</i><b>' + hhmm(p.at) + '</b></span>').join("");
  const head = next
    ? '<div class="tdnext"><span>الصلاة الجاية</span><b>' + next.n + '</b><em>' + hhmm(next.at) + '</em><i>بعد ' + left(next.at, now) + '</i></div>'
    : '<div class="tdnext"><span>خلصت صلوات النهاردة</span><b>الفجر</b><em>' + hhmm(ps[0].at) + '</em><i>بعد ' + left(new Date(ps[0].at.getTime() + 864e5), now) + '</i></div>';
  const n = NEWS.slice().sort(byNew)[0];
  const news = n ? '<a class="tdnews" href="#news"' + (n.id ? ' data-nid="' + esc(n.id) + '"' : '') + '><span>آخر خبر</span><b>' + esc(n.t) + '</b></a>' : "";
  box.innerHTML = '<div class="today"><div class="tdhead"><b>النهاردة</b><span>' + arDay(now) + ' · ' + PLACE.name + '</span></div>' +
    head + '<div class="tdtimes">' + list + '</div>' +
    '<div class="tdsep"></div>' + pricesHTML() + news + '</div>';
}

// شريط الخبر العاجل: بيظهر لآخر خبر عاجل بس، وبعد المدة المكتوبة في js/limits.js
// بيختفي لوحده من غير ما حد يمسحه. الخبر نفسه بيفضل في صفحة الأخبار.
function renderAlert(){
  const box=$("alert"); if(!box) return;
  const u=NEWS.filter(n=>n.type=="urgent"&&!isExpired(ms(n.at),LIMITS.urgentHours*36e5)).sort(byNew)[0];
  const miss=DATA_MISSING&&!SERVICES.length?'<div class="alert" role="alert">ملف البيانات data.js مش متحمّل. اتأكد إنه مرفوع في نفس مكان index.html وباسم data.js بالظبط.</div>':"";
  box.innerHTML=miss+(u?(u.id?'<a class="alert tap" href="#news" role="alert" data-nid="'+esc(u.id)+'">⚠️ '+esc(u.t)+'</a>':'<div class="alert" role="alert">⚠️ '+esc(u.t)+'</div>'):"");
}
function renderHome(){
  renderToday();
  renderAlert();
  $("cats").innerHTML=CATS.map(c=>'<button class="cat" data-c="'+c[0]+'"><i style="background:'+c[2]+'22">'+c[1]+'</i>'+c[0]+'</button>').join("");
  $("hnews").innerHTML=NEWS.slice().sort(byNew).slice(0,2).map(nw).join("")||newsEmpty();
  $("emg").innerHTML=EMG.map(e=>'<a href="tel:'+e[1]+'">'+e[0]+'<b>'+e[1]+'</b></a>').join("");
}
function renderExplore(){
  const cs=[["","الكل"]].concat(CATS.map(c=>[c[0],c[0]]));
  $("chips").innerHTML=cs.map(c=>'<button class="chip" data-c="'+c[0]+'" aria-pressed="'+(st.cat==c[0]&&!st.fav)+'">'+c[1]+'</button>').join("")+'<button class="chip" data-fav="1" aria-pressed="'+st.fav+'">❤️ المفضلة</button>';
  const sig=st.cat+"|"+st.fav+"|"+st.q;if(sig!==st.sig){st.sig=sig;st.lim=30}
  const nq=norm(st.q);
  // الفتحة الممولة: الخدمة اللي دافعة/متفق عليها تطلع أول واحدة
  const r=promote(rankSort(SERVICES.filter(s=>!s.away&&(!st.cat||s.c==st.cat)&&(!st.fav||favs.includes(s.id))),nq),st.q,st.cat);
  const emptyMsg = st.cat && !st.q
    ? '<div class="empty">لسه مفيش حاجة متسجلة في القسم ده.<br>لو تعرف حد أو مكان يستفيد الناس منه، ابعتلنا اسمه من «ضيف منشأتك» وإحنا نضيفه.</div>'
    : '<div class="empty">مفيش نتائج. جرّب كلمة تانية أو قسم تاني.</div>';
  $("list").innerHTML=r.length?'<div class="empty" style="padding:2px 0 8px">'+r.length+' نتيجة</div>'+r.slice(0,st.lim).map(svc).join("")+(r.length>st.lim?'<button class="go" id="more" style="width:100%">عرض المزيد</button>':''):emptyMsg;
}
function renderNews(){
  const ts=[["","الكل"],["urgent","عاجل"],["news","أخبار"],["death","وفيات"]];
  $("nchips").innerHTML=ts.map(t=>'<button class="chip" data-t="'+t[0]+'" aria-pressed="'+(st.nt==t[0])+'">'+t[1]+'</button>').join("");
  const list=NEWS.filter(n=>!st.nt||n.type==st.nt).sort(byNew);
  $("nlist").innerHTML=list.map(nw).join("")||(NEWS.length?'<div class="empty">مفيش أخبار في القسم ده دلوقتي.</div>':newsEmpty());
}
let view="home";
const VIEWS=["home","explore","news","add","market"];
function route(){let v=(location.hash||"#home").slice(1);if(!VIEWS.includes(v))v="home";view=v;
  VIEWS.forEach(x=>{$("v-"+x).hidden=x!=v});
  document.querySelectorAll("nav a").forEach(a=>a.classList.toggle("on",a.dataset.v==v));
  if(v=="explore")renderExplore();if(v=="news")renderNews();
  const hr=$("hres"); if(hr && v!="home") hr.hidden=true;
  window.scrollTo(0,0);
  // شاشة السوق بتقرأ إعلاناتها بنفسها لما تفتح (js/market.js)
  try{document.dispatchEvent(new CustomEvent("emyay:view",{detail:v}))}catch(e){}}
function rerender(){renderHome();if(view=="explore")renderExplore();if(view=="news")renderNews()}
window.addEventListener("hashchange",route);

document.addEventListener("click",e=>{let b;
  if(b=e.target.closest(".cat")){st.cat=b.dataset.c;st.fav=false;st.q="";$("q").value="";location.hash="#explore";renderExplore()}
  else if(b=e.target.closest("#chips .chip")){if(b.dataset.fav){st.fav=!st.fav}else{st.cat=b.dataset.c;st.fav=false}renderExplore()}
  else if(b=e.target.closest("#more")){st.lim+=30;renderExplore()}
  else if(b=e.target.closest("#nchips .chip")){st.nt=b.dataset.t;renderNews()}
  else if(b=e.target.closest(".heart")){const id=b.dataset.f,i=favs.indexOf(id);if(i>-1)favs.splice(i,1);else favs.push(id);saveFavs();renderExplore()}
  else if(b=e.target.closest("#hres a")){e.preventDefault();st.q=$("hq").value.trim();st.cat="";st.fav=false;$("q").value=st.q;hres.hidden=true;location.hash="#explore";renderExplore()}
});
// البحث من الرئيسية: النتائج تظهر تحت الصندوق على طول
const hres = $("hres");
function renderHomeSearch(){
  if(!hres) return;
  const raw = $("hq").value.trim(), q = norm(raw);
  if(!q){ hres.hidden = true; hres.innerHTML = ""; return }
  const r = promote(rankSort(SERVICES.filter(s => !s.away), q), raw, "");
  hres.hidden = false;
  if(!r.length){ hres.innerHTML = '<div class="none">مفيش نتائج لـ "'+esc(raw)+'". جرّب كلمة تانية.</div>'; return }
  hres.innerHTML = r.slice(0,6).map(s => '<a href="#explore" data-hs="1"><b>'+esc(s.n)+'</b><span>'+esc(s.c)+(s.p?' · '+esc(s.p):'')+'</span></a>').join("")
    + (r.length>6 ? '<a href="#explore" class="all" data-hs="1">عرض كل الـ'+r.length+' نتيجة</a>' : "");
}
$("hq").addEventListener("input", renderHomeSearch);
$("hq").addEventListener("keydown",function(e){if(e.key=="Enter"){st.q=this.value;st.cat="";st.fav=false;$("q").value=this.value;location.hash="#explore";renderExplore()}});
$("q").addEventListener("input",function(){st.q=this.value;renderExplore()});
$("fc").innerHTML=CATS.map(c=>"<option>"+c[0]+"</option>").join("");

$("f").addEventListener("submit",async e=>{e.preventDefault();const form=e.target,d=new FormData(form);if(d.get("website"))return;
  const btn=form.querySelector("button[type=submit]");btn.disabled=true;
  try{
    if(!DB.configured){toast("تم الاستلام (تجريبي: لسه مش متوصل بقاعدة البيانات)");form.reset();return}
    await DB.submitRequest(Object.fromEntries(d));
    toast("✅ تم إرسال طلبك، هيظهر بعد مراجعة الأدمن");form.reset();
  }catch(err){console.error(err);toast("حصلت مشكلة في الإرسال، جرّب تاني")}
  finally{btn.disabled=false}
});

$("nf2").addEventListener("submit",async e=>{
  e.preventDefault();const form=e.target,d=new FormData(form);if(d.get("website"))return;
  const btn=form.querySelector("button[type=submit]");btn.disabled=true;
  try{
    if(!DB.configured){toast("تم الاستلام (تجريبي: لسه مش متوصل بقاعدة البيانات)");form.reset();return}
    await DB.submitNewsRequest(Object.fromEntries(d));
    toast("✅ وصلنا خبرك، هيظهر بعد مراجعة الأدمن");form.reset();
  }catch(err){console.error(err);toast("حصلت مشكلة في الإرسال، جرّب تاني")}
  finally{btn.disabled=false}
});

// ---------- شارة الأدمن ----------
// بتظهر بس لو الجهاز داخل بحساب أدمن: عدد الطلبات والأخبار المقترحة المستنية موافقة.
let badgeBusy = false;
async function refreshAdminBadge(){
  const a=$("abtn"), b=$("abadge");
  if(!a||!b||!DB.configured||badgeBusy)return;
  badgeBusy=true;
  try{
    const f=await FB.init();
    const u=f&&f.auth?f.auth.currentUser:null;
    if(!u){a.hidden=true;return}
    const ok=await DB.isAdmin(u.uid);
    if(!ok){a.hidden=true;return}
    a.hidden=false;
    const res=await Promise.all([DB.adminRequests(),DB.adminNewsRequests(),DB.adminMarketPending()]);
    const n=(res[0]?res[0].length:0)+(res[1]?res[1].length:0)+(res[2]?res[2].length:0);
    b.textContent=n>99?"99+":String(n);
    b.hidden=n===0;
  }catch(e){console.warn("admin badge",e)}
  finally{badgeBusy=false}
}
document.addEventListener("visibilitychange",()=>{if(!document.hidden)refreshAdminBadge()});
window.addEventListener("focus",refreshAdminBadge);
setInterval(()=>{if(!document.hidden)refreshAdminBadge()},45000);

function setSync(t){const el=$("sync");if(el)el.textContent=t}

index();renderHome();route();refreshAdminBadge();

// أسعار اليوم بتتقرأ لوحدها، مش مع الأخبار، عشان أي مشكلة فيها ما توقفش حاجة تانية.
// api/prices هو المصدر الأول (بيتحسب على فيرسل وبيتكاش ١٠ دقايق)،
// وprices.json هو الاحتياطي لو الـ API وقع أو التطبيق فتح من غير سيرفر.
let pricesAt = 0, pricesBusy = false;
function loadPrices() {
  if (pricesBusy || Date.now() - pricesAt < 600000) return;
  pricesBusy = true; pricesAt = Date.now();
  const use = d => {
    if (d && d.days && d.days.length) { PD = d; savePricesLocal(d); }
    else { PD = null; try { localStorage.removeItem("emyay-prices") } catch (e) {} }
    pricesState = "ok";
  };
  const grab = url => fetch(url, { cache: "no-store" })
    .then(r => r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status)));
  grab("api/prices")
    .then(use)
    .catch(() => grab("prices.json").then(use))
    .catch(() => { pricesState = "ok" })
    .finally(() => { pricesBusy = false; renderToday() });
}

if(DB.configured){
  // التحديث الحيّ بيشتغل بس والتطبيق ظاهر على الشاشة، وبيقف أول ما المستخدم يخرج أو التاب يتخفي.
  let unsubS = null, unsubN = null;
  const liveOn = () => !!(unsubS || unsubN);
  const startLive = () => {
    if (liveOn() || document.hidden) return;
    setSync("⏳ جاري التحديث…");
    unsubS = DB.watchServices(list=>{
      if(list.length){SERVICES=list;index();rerender()}
      setSync(navigator.onLine?"🟢 محدّث":"📴 بدون إنترنت — آخر نسخة محفوظة");
    },err=>{console.error(err);setSync("⚠️ تعذّر الاتصال — بيانات محفوظة")});
    unsubN = DB.watchNews(list=>{NEWS=list;newsState="ok";rerender();loadReactions()},
      err=>{console.error(err);newsState=navigator.onLine?"error":"offline";rerender()});
  };
  const stopLive = () => {
    try { if(unsubS) unsubS(); if(unsubN) unsubN(); } catch(e) {}
    unsubS = unsubN = null;
  };
  document.addEventListener("visibilitychange", () => { document.hidden ? stopLive() : startLive(); });
  window.addEventListener("pagehide", stopLive);
  window.addEventListener("offline", ()=>{newsState="offline";rerender()});
  window.addEventListener("online", ()=>{newsState="loading";rerender()});
  startLive();
}else{
  setSync("وضع تجريبي (بيانات محلية)");
}

// كل دقيقة بنحدّث كارت «النهاردة» عشان العدّاد والصلاة الجاية يفضلوا صح.
setInterval(()=>{if(!document.hidden){renderToday();renderAlert()}},60000);

// أسعار اليوم: طلب صغير بعد أول رسم، عشان ما يبطّئش فتح التطبيق.
setTimeout(loadPrices, 300);
document.addEventListener("visibilitychange", () => { if (!document.hidden) loadPrices() });

// فتح خبر معيّن: بنروح للأخبار، نظهر كل الأنواع عشان الخبر يبقى موجود،
// وبعدين ننزل عليه ونلمّع عليه شوية عشان العين تلاقيه.
function openNews(id){
  id = String(id || "");
  if(!id) return;
  if(st.nt){ st.nt = "" }
  if(location.hash === "#news"){ route() } else { location.hash = "#news" }
  setTimeout(() => {
    const el = document.querySelector('#nlist [data-nid="' + id.replace(/"/g, "") + '"]');
    if(!el) return;
    el.scrollIntoView({behavior:"smooth", block:"center"});
    el.classList.add("flash");
    setTimeout(() => el.classList.remove("flash"), 2400);
  }, 140);
}
// أي حاجة على الشاشة شايلة data-nid بتفتح الخبر بتاعها (البانر الأحمر، آخر خبر…)
document.addEventListener("click", e => {
  const t = e.target.closest("[data-nid]");
  if(!t) return;
  // كارت الخبر نفسه: الزراير اللي جواه (إعجاب/قلب) متفتحش حاجة
  if(t.tagName === "ARTICLE" && e.target.closest("button, a")) return;
  e.preventDefault();
  openNews(t.getAttribute("data-nid"));
});

// زرار + في الشريط السفلي: بيسأل الأول تحب تضيف إيه (خبر / نشاط / سوق)
// وكل اختيار بيفتح نفس الفورم الموجود أصلاً، مفيش فورم جديد.
const addSheet = $("addsheet");
function openAdd(){ if(addSheet) addSheet.hidden = false }
function closeAdd(){ if(addSheet) addSheet.hidden = true }
const fabBtn = $("fabadd");
if(fabBtn) fabBtn.addEventListener("click", openAdd);
if(addSheet){
  addSheet.addEventListener("click", e => { if(e.target === addSheet) closeAdd() });
  const ac = $("addclose"); if(ac) ac.addEventListener("click", closeAdd);
  document.addEventListener("keydown", e => { if(e.key === "Escape" && !addSheet.hidden) closeAdd() });
  addSheet.querySelectorAll("[data-add]").forEach(b => b.addEventListener("click", () => {
    const k = b.getAttribute("data-add");
    closeAdd();
    if(k === "service"){ if(location.hash === "#add"){ route() } else { location.hash = "#add" } return }
    if(k === "news"){
      if(location.hash === "#news"){ route() } else { location.hash = "#news" }
      setTimeout(() => { const d = document.querySelector("#v-news details.newsbox"); if(d){ d.open = true; d.scrollIntoView({behavior:"smooth",block:"start"}) } }, 80);
      return;
    }
    if(k === "market"){
      if(location.hash === "#market"){ route() } else { location.hash = "#market" }
      setTimeout(() => { const f = $("mkf"), a = $("mkadd"); if(f && f.hidden && a) a.click() }, 80);
    }
  }));
}

if("serviceWorker" in navigator&&location.protocol.indexOf("http")==0){navigator.serviceWorker.register("sw.js").catch(()=>{})}
