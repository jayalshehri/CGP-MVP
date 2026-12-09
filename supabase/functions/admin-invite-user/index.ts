import { createClient } from "npm:@supabase/supabase-js@2.112.4";

// Route QA invitations only to the stable branch preview, never production.
const PROD_ORIGIN = "https://cgp-mvp-grc13.vercel.app";
const NUDEE_QA_ORIGIN = "https://cgp-mvp-git-feature-nudee-evidence-workflow-grc13.vercel.app";
const projectHost = new URL(Deno.env.get("SUPABASE_URL")!).hostname;
const isNudeeQA = projectHost === "lkozjnpfufdpzqtzdxhe.supabase.co";
const isMadarProduction = projectHost === "ahfindosbawqfvhbcplq.supabase.co";
const madarOrigin = "https://cgp-mvp.vercel.app";
const allowedOrigin = isNudeeQA
  ? NUDEE_QA_ORIGIN
  : (Deno.env.get("CGP_APP_ORIGIN")?.replace(/\/+$/, "") || PROD_ORIGIN);
// Only Vercel-generated CGP preview hosts are admitted for QA CORS.
// Activation still uses the fixed stable QA branch origin above.
const qaPreviewOrigin = /^https:\/\/cgp-[a-z0-9]+-grc13\.vercel\.app$/;
function corsFor(req: Request) {
  const origin = req.headers.get("Origin") || "";
  const corsOrigin = origin === allowedOrigin || (isMadarProduction && origin === madarOrigin) || (isNudeeQA && qaPreviewOrigin.test(origin))
    ? origin : allowedOrigin;
  return {
    "Access-Control-Allow-Origin": corsOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Vary": "Origin",
  };
}

Deno.serve(async (req: Request) => {
  const corsHeaders = corsFor(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return Response.json({ error: "Unauthorized" }, { status: 401, headers: corsHeaders });
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const caller = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await caller.auth.getUser();
    if (userError || !userData.user) return Response.json({ error: "Unauthorized" }, { status: 401, headers: corsHeaders });
    const { data: authorized } = await caller.rpc("can_administer_workspace_users");
    if (authorized !== true) {
      return Response.json({ error: "Forbidden" }, { status: 403, headers: corsHeaders });
    }
    const body = await req.json();
    const email = String(body.email ?? "").trim().toLowerCase();
    const fullName = String(body.full_name ?? "").trim();
    const role = String(body.role ?? "control_owner");
    if (!email || !email.includes("@")) return Response.json({ error: "Invalid email" }, { status: 400, headers: corsHeaders });
    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
    if (body.action === "delete_account") {
      const {data: id, error} = await caller.rpc("workspace_account_target", {email_address:email});
      if (error || !id || id === userData.user.id) return Response.json({error:"Invalid account"}, {status:400, headers:corsHeaders});
      const deleted = await admin.auth.admin.deleteUser(id, true);
      return Response.json({ok: !deleted.error}, {status: deleted.error ? 409 : 200, headers:corsHeaders});
    }
    // Accept earlier clients during rollout while the RPC enforces the allowed role list.
    const workspace = body.workspace ?? (["data_director","data_governance_team","nudee_owner"].includes(role) ? "data" : "cyber");
    const grant = () => caller.rpc("manage_workspace_member", {workspace, action:"add", email_address:email, member_role:role, member_name:fullName});
    let result = await grant();
    if (result.error) return Response.json({error:"Invalid membership"}, {status:400, headers:corsHeaders});
    let status = result.data;
    if (status === "invite_required") {
      const invite = await admin.auth.admin.inviteUserByEmail(email, {data:{full_name:fullName}, redirectTo:`${allowedOrigin}/activate`});
      result = await grant();
      if (result.error || result.data === "invite_required") return Response.json({error:"Invitation incomplete"}, {status:409,headers:corsHeaders});
      status = invite.error ? result.data : "invited";
    }
    return Response.json({ok:true,status}, {headers:corsHeaders});
  } catch {
    return Response.json({ error: "Unexpected error" }, { status: 500, headers: corsHeaders });
  }
});
