import { supabase } from "./supabase";
import { frameworkOf, isApplicable, isImplemented, isVerified } from "./compliance";
import { riyadhIsoDate } from "./dates";

import { readStrategyRows } from "./strategy-read";

export async function readPages<T extends {id: number}>(query: (from: number, to: number) => PromiseLike<{data: T[] | null; error: unknown; count:number|null}>) {
  const result = await readStrategyRows(query,row=>row.id);
  if (result.status !== "COMPLETE") throw new Error("تعذّر تحميل جميع السجلات.");
  return result.data;
}

export async function loadControls() {
  return readPages((from, to) => supabase.from("controls")
    .select("id,control_code,title_ar,domain_ar,control_owner,implementation_status,evidence_status,verification_status,due_date,frameworks!inner(code,name_ar,is_active)",{count:"exact"})
    .eq("frameworks.is_active", true).eq("hierarchy_level", "control").order("id").range(from,to));
}
export type Control = Awaited<ReturnType<typeof loadControls>>[number];

export async function loadEvidence() {
  const rows = await readPages((from, to) => supabase.from("evidence")
    .select("id,control_id,evidence_name,file_name,status,valid_until,controls!inner(control_owner,control_code,frameworks!inner(code,is_active))",{count:"exact"})
    .eq("is_current", true).eq("controls.frameworks.is_active", true).order("id").range(from,to));
  return rows.map(row => {
    const control = Array.isArray(row.controls) ? row.controls[0] : row.controls;
    return { id: Number(row.id), controlId: Number(row.control_id), title: String(row.evidence_name || row.file_name || `دليل ${row.id}`),
      owner: String(control?.control_owner || "غير معيّن"), code: String(control?.control_code || ""), status: String(row.status),
      validUntil: row.valid_until as string | null, framework: frameworkOf(control?.frameworks).code };
  });
}
export type Evidence = Awaited<ReturnType<typeof loadEvidence>>[number];
export const states = {
  pending: { label: "بانتظار القرار", color: "#aa7623" },
  accepted: { label: "مقبولة", color: "#167265" },
  returned: { label: "تحتاج استكمالًا", color: "#885573" },
  other: { label: "حالات أخرى", color: "#687689" }
};
export type EvidenceState = keyof typeof states;
export function evidenceState(status: string): EvidenceState {
  if (["pending_review","under_review"].includes(status)) return "pending";
  if (["accepted","approved","verified"].includes(status)) return "accepted";
  if (["rejected","changes_requested"].includes(status)) return "returned";
  return "other";
}
export const controlLabels = { all: "جميع الضوابط المنطبقة", done: "ضوابط مطبقة", verified: "ضوابط تم التحقق منها",
  overdue: "ضوابط متأخرة", not_started: "ضوابط لم تبدأ", in_progress: "ضوابط قيد التنفيذ" };
export type ControlFilter = keyof typeof controlLabels;
export function filterControls(rows: Control[], filter: ControlFilter, today = riyadhIsoDate()) {
  return rows.filter(c => {
    if (!isApplicable(c.implementation_status)) return false;
    switch (filter) {
      case "done": return isImplemented(c.implementation_status);
      case "verified": return isVerified(c.verification_status);
      case "overdue": return !!c.due_date && c.due_date < today && !isImplemented(c.implementation_status);
      case "in_progress": return c.implementation_status === "in_progress";
      case "not_started": return c.implementation_status === "not_started";
      default: return true;
    }
  });
}
