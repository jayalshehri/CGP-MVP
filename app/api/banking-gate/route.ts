const destination = "https://madar-banking-lab.gritty-bard-2988.chatgpt.site/";
const headers = { "Cache-Control": "private, no-store", Vary: "Authorization" };

export async function POST(request: Request) {
  const hidden = () => new Response(null, { status: 204, headers });
  const auth = request.headers.get("authorization");
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const apikey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const allowed = new Set((process.env.MADAR_BANKING_USER_IDS || "").split(",").map(v => v.trim()).filter(Boolean));
  if (!allowed.size || !base || !apikey || !auth || !/^Bearer [^\s]+$/.test(auth)) return hidden();
  try {
    const init: RequestInit = {
      headers: { apikey, Authorization: auth },
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000)
    };
    const identity = await fetch(new URL("/auth/v1/user", base), init);
    if (!identity.ok) return hidden();
    const user = await identity.json();
    if (!user.id || user.is_anonymous || !allowed.has(user.id)) return hidden();
    const url = new URL("/rest/v1/profiles", base);
    url.search = new URLSearchParams({ user_id: "eq." + user.id, select: "is_active,user_id", limit: "2" }).toString();
    const profiles = await fetch(url, init);
    if (!profiles.ok) return hidden();
    const rows = await profiles.json();
    if (!Array.isArray(rows) || rows.length !== 1 || rows[0].user_id !== user.id || rows[0].is_active !== true) return hidden();
    return Response.json({ url: destination }, { headers });
  } catch {
    return hidden();
  }
}
