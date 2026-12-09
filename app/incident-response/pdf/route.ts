import { createClient } from "@supabase/supabase-js";
import type { Plan } from "../plan";
import { renderPlanPdf } from "./document";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) return new Response(null, { status: 401, headers });

  const query = new URL(request.url).searchParams;
  const version = Number(query.get("version"));
  const revision = Number(query.get("revision"));
  if (![version, revision].every(value => Number.isSafeInteger(value) && value > 0)) {
    return new Response(null, { status: 400, headers });
  }
  // Read under the caller's existing row-level permissions, including for historical versions.
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error, status } = await client.from("ir_plan_versions")
    .select("version,revision,stage,sections,decision_ref,decision_date,next_review")
    .eq("version", version).maybeSingle<Plan>();
  if (error) return new Response(null, { status: status === 401 || status === 403 ? status : 502, headers });
  if (!data) return new Response(null, { status: 404, headers });
  if (data.revision !== revision) return new Response(null, { status: 409, headers });

  const pdf = await renderPlanPdf(data);
  return new Response(new Uint8Array(pdf), { headers: {
    ...headers, "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="Madar-IRP-v${version}-${data.stage}.pdf"`,
  } });
}
