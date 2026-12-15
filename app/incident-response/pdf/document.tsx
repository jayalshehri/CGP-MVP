import { sections, stages, type Plan } from "../plan";
import { renderDocument } from "@/components/operations/document";

export function renderPlanPdf(plan: Plan) {
  return renderDocument({
    title: "خطة الاستجابة للحوادث السيبرانية",
    status: `الإصدار ${plan.version} · مراجعة ${plan.revision} · ${stages[plan.stage]}`,
    metadata: [
      ...(plan.decision_ref ? ["مرجع قرار اللجنة · " + plan.decision_ref] : []),
      ...(plan.decision_date ? ["تاريخ القرار · " + plan.decision_date] : []),
      ...(plan.next_review ? ["المراجعة القادمة · " + plan.next_review] : []),
    ],
    blocks: sections
      .filter(({ key }) => plan.sections[key]?.trim())
      .map(({ key, label }) => ({ label, text: plan.sections[key] ?? "" })),
  });
}
