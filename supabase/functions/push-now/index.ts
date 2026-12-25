// push-now — بينادي عليه الأدمن بعد ما يوافق/ينشر خبر، عشان الإشعار يطلع فورًا
// بدل ما يستنى تشغيل الوركر كل ٥ دقايق. الدالة بتتحقق إن اللي بينادي أدمن،
// وبعدين بتعمل dispatch لورك فلو push.yml في GitHub (الوركر نفسه هو اللي بيبعت).
//
// الأسرار المطلوبة في Supabase (Project → Edge Functions → Secrets):
//   GITHUB_TOKEN  = fine-grained PAT على ريبو m7med3bnasser/emyay بصلاحية Actions: Read and write
//   GITHUB_REPO   = m7med3bnasser/emyay   (اختياري، ده الافتراضي)
//   GITHUB_WORKFLOW = push.yml            (اختياري، ده الافتراضي)
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const ANON = Deno.env.get("SUPABASE_ANON_KEY") || "";
const GH = Deno.env.get("GITHUB_TOKEN") || "";
const REPO = Deno.env.get("GITHUB_REPO") || "m7med3bnasser/emyay";
const WORKFLOW = Deno.env.get("GITHUB_WORKFLOW") || "push.yml";

const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });

function subOf(jwt: string): string {
  try {
    const part = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const pad = part + "=".repeat((4 - (part.length % 4)) % 4);
    return JSON.parse(atob(pad)).sub || "";
  } catch { return ""; }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return json({ error: "auth" }, 401);
  if (!GH) return json({ error: "missing-secret", need: "GITHUB_TOKEN" }, 500);

  const uid = subOf(auth.slice(7));
  if (!uid) return json({ error: "auth" }, 401);

  // اللي بينادي لازم يكون في جدول admins — بنسأل PostgREST بتوكنه هو نفسه، فالـRLS هي اللي بتحكم.
  const r = await fetch(
    `${SUPABASE_URL}/rest/v1/admins?select=uid&uid=eq.${encodeURIComponent(uid)}&limit=1`,
    { headers: { apikey: ANON, Authorization: auth } }
  );
  const rows = r.ok ? await r.json() : [];
  if (!Array.isArray(rows) || rows.length === 0) return json({ error: "not-admin" }, 403);

  const d = await fetch(
    `https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${GH}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
        "User-Agent": "emyay-push-now"
      },
      body: JSON.stringify({ ref: "main" })
    }
  );
  if (d.status !== 204) {
    const t = await d.text();
    return json({ dispatched: false, status: d.status, detail: t.slice(0, 300) }, 502);
  }
  return json({ dispatched: true, status: 204 });
});
