import { NFCRM_RISK, riskLevel } from "./register-methods";

export type RiskScoreFields = {
  risk_method:string; inherent_score:number|null; inherent_likelihood:number|null; inherent_impact:number|null;
  residual_score:number|null; residual_likelihood:number|null; residual_impact:number|null; residual_verified_at?:string|null; current_assessed_at?:string|null;
};
export const riskImpactValues:[string,string][]=["منخفض جدًا","منخفض","متوسط","مرتفع","كارثي"].map((label,i)=>[String(i+1),`${i+1} — ${label}`]);
export const riskScopes:Record<string,string>={it_assets:"أصول تقنية المعلومات",business_operations:"عمليات الأعمال",people:"العاملون"};
export const riskTreatments:Record<string,string>={mitigate:"الحدّ من المخاطر",avoid:"تجنّب المخاطر",transfer:"نقل المخاطر",accept:"قابلية تحمّل المخاطر"};
export const riskOverrideLabels:Record<string,string>={very_low:"منخفض جدًا",low:"منخفض",medium:"متوسط",high:"مرتفع",critical:"حرج",not_applicable:"لا ينطبق"};
export const riskMethodLabel = (method:string) => method===NFCRM_RISK ? "NFCRM‑1:2025" : "قالب الهيئة السابق";
export type RiskStage="inherent"|"residual";
export const riskStageLabels:Record<RiskStage,string>={inherent:"الكامن",residual:"المتبقي"};
export function riskStage(r:RiskScoreFields, stage:RiskStage){
  const likelihood=r[stage==="inherent"?"inherent_likelihood":"residual_likelihood"]??null;
  const impact=r[stage==="inherent"?"inherent_impact":"residual_impact"]??null;
  const score=likelihood!=null&&impact!=null?likelihood*impact:null;
  return {stage,likelihood,impact,score,level:riskLevel(score,r.risk_method)};
}
export const hasFreshResidual=(r:RiskScoreFields)=>Boolean(r.residual_verified_at&&(!r.current_assessed_at||Date.parse(r.current_assessed_at)<=Date.parse(r.residual_verified_at)));
export function registerRiskLevel(r:RiskScoreFields){
  const residual=riskStage(r,"residual");
  // Older workbook records can carry a residual without a verification timestamp.
  if(residual.score!==null && (r.risk_method===NFCRM_RISK ? hasFreshResidual(r) : !r.current_assessed_at || hasFreshResidual(r)))return residual;
  return riskStage(r,"inherent");
}
export function riskStageLabel(r:RiskScoreFields, stage:RiskStage){
  return stage==="residual" ? r.residual_verified_at?"المتبقي بعد التحقق":"المتبقي المسجّل" : riskStageLabels[stage];
}
export const riskLevelKey=(r:RiskScoreFields)=>registerRiskLevel(r).level;

export type RiskExportRow=RiskScoreFields&{
  risk_code:string;risk_owner:string;risk_scope:string;risk_description:string;identification_date:string;
  risk_cause:string|null;threat:string|null;risk_analysis:string|null;assessment_date:string|null;inherent_override:string|null;
  inherent_override_reason?:string|null;treatment_type:string|null;treatment_description:string|null;treatment_owner:string|null;
  action_due_date:string|null;residual_risk_description:string|null;next_steps:string|null;last_assessment_date:string|null;notes:string|null;
  treatment_result:string|null;decision_reference:string|null;decision_reason:string|null;
  is_test?:boolean;responsible_department?:string|null;assessment_trigger?:string|null;trigger_reference?:string|null;
};
export function riskExportValues(r:RiskExportRow){
  const inherent=riskStage(r,"inherent"),residual=riskStage(r,"residual");
  const level=registerRiskLevel(r);
  const method=riskMethodLabel(r.risk_method);
  const notes=[
    `منهجية التقييم: ${method}`,
    r.is_test?"سجل اختباري — مستبعد من المؤشرات التنفيذية":null,
    r.responsible_department?`الإدارة المسؤولة: ${r.responsible_department}`:null,
    r.trigger_reference?`مرجع التقييم: ${r.trigger_reference}`:null,
    level.score!==null?`المستوى المعتمد في السجل (${riskStageLabel(r,level.stage)}): ${level.level} · ${level.score}/25`:null,
    r.inherent_override_reason?`مبرر مراجعة التصنيف: ${r.inherent_override_reason}`:null,
    r.notes,r.treatment_result,r.decision_reference,r.decision_reason,
  ].filter(Boolean).join("\n");
  return [
    r.risk_code,riskScopes[r.risk_scope]??r.risk_scope,r.risk_owner,r.identification_date,r.risk_description,r.risk_cause,r.threat,r.risk_analysis,r.assessment_date,
    inherent.likelihood,inherent.impact,inherent.score===null?null:inherent.level,
    r.inherent_override?(riskOverrideLabels[r.inherent_override]??r.inherent_override):null,
    r.treatment_type?(riskTreatments[r.treatment_type]??r.treatment_type):null,
    r.treatment_description,r.treatment_owner,r.action_due_date,r.residual_risk_description,
    residual.likelihood,residual.impact,residual.score===null?null:residual.level,r.next_steps,r.last_assessment_date,notes,
  ];
}

