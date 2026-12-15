import { createClient } from "@supabase/supabase-js";
import { type Plan, planSections, status as states } from "../model";
import { renderDocument } from "@/components/operations/document";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer "))
    return new Response(null, { status: 401, headers });

  const query = new URL(request.url).searchParams;
  const id = query.get("id") ?? "";
  const type = query.get("type");
  if (
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id) ||
    (type !== "BCP" && type !== "DRP")
  )
    return new Response(null, { status: 400, headers });
  const version = Number(query.get("version"));
  const revision = Number(query.get("revision"));
  if (
    ![version, revision].every(
      (value) => Number.isSafeInteger(value) && value > 0,
    )
  ) {
    return new Response(null, { status: 400, headers });
  }
  // Read under the caller's existing row-level permissions, including for historical versions.
  const client = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      global: { headers: { Authorization: authorization } },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  );
  const { data, error, status } = await client
    .from("cyber_bcp_versions")
    .select("id,version,revision,state,body,decision_ref,decision_on,review_on")
    .eq("id", id)
    .eq("version", version)
    .maybeSingle<Plan>();
  if (error)
    return new Response(null, {
      status: status === 401 || status === 403 ? status : 502,
      headers,
    });
  if (!data) return new Response(null, { status: 404, headers });
  if (data.revision !== revision)
    return new Response(null, { status: 409, headers });

  const pdf = await renderDocument({
    title:
      type === "BCP"
        ? "خطة استمرارية الأعمال للعمليات السيبرانية"
        : "خطة التعافي من الكوارث",
    status: `الإصدار ${version} · مراجعة ${revision} · ${states[data.state]}`,
    metadata: data.decision_ref
      ? [
          "مرجع الاعتماد · " + data.decision_ref,
          "تاريخ القرار · " + data.decision_on,
          "المراجعة القادمة · " + data.review_on,
        ]
      : [],
    blocks: planSections(data, type),
  });
  return new Response(new Uint8Array(pdf), {
    headers: {
      ...headers,
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="Madar-${type}-v${version}-${data.state}.pdf"`,
    },
  });
}
