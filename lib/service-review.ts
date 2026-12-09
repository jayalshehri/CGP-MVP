export const serviceCriteria = [
  ["scope", "نطاق الخدمة وتوزيع المسؤوليات"],
  ["eligibility", "أهلية المزوّد والتراخيص المنطبقة"],
  ["data", "حماية البيانات والاحتفاظ والحذف"],
  ["access", "الوصول والصلاحيات والتكامل"],
  ["providers", "المتعاقدون الفرعيون"],
  ["operations", "التشغيل والتغييرات وتغطية الأنظمة"],
  ["incident", "الإبلاغ عن الحوادث والتصعيد"],
  ["continuity", "استمرارية الخدمة واختبار التعافي"],
  ["exit", "إنهاء الخدمة واسترداد البيانات"],
  ["contract", "بنود العقد ومستوى الخدمة"],
] as const;
export const reviewStates:Record<string,string> = {
  met:"متحقق", partial:"متحقق جزئيًا", open:"بانتظار الاستكمال", na:"لا ينطبق",
};
export type CheckEntry = {key:string; title:string; state:string; evidence:string};
export type RiskEntry = {
  scenario:string; likelihood:string; impact:string; reason:string;
  residualLikelihood:string; residualImpact:string; evidence:string;
  treatment:string; owner:string; due:string; registerId:string;
};
export type ServiceReview = {
  boundary:string; dependency:string; primaryRegisterId:string;
  criteria:CheckEntry[]; risks:RiskEntry[];
};
export const newServiceReview = ():ServiceReview=>({
  boundary:"", dependency:"", primaryRegisterId:"",
  criteria:serviceCriteria.map(([key,title])=>({key,title,state:"",evidence:""})), risks:[],
});
export const newRisk = ():RiskEntry=>({
  scenario:"",likelihood:"",impact:"",reason:"",residualLikelihood:"",residualImpact:"",
  evidence:"",treatment:"",owner:"",due:"",registerId:"",
});
export function product(likelihood:string,impact:string){
  return /^[1-5]$/.test(likelihood)&&/^[1-5]$/.test(impact)?Number(likelihood)*Number(impact):null;
}

export function submissionIssue(review:ServiceReview){
  if(!review.boundary.trim()||!review.dependency.trim())return "أكمل نطاق العمل وأثر الانقطاع والبديل.";
  const incomplete=review.criteria.find(c=>!c.title.trim()||!c.state||!c.evidence.trim());
  if(incomplete)return "أكمل نتيجة المعيار ومرجع الدليل أو المبرر · "+(incomplete.title||"معيار خاص بالخدمة");
  for(const [i,r] of review.risks.entries()){
    const label="الخطر الإضافي "+(i+1)+" · ";
    if(!r.scenario.trim()||!r.reason.trim()||product(r.likelihood,r.impact)===null)return label+"أكمل وصف الخطر والتقييم الكامن ومبرره.";
    if((r.residualLikelihood||r.residualImpact)&&(product(r.residualLikelihood,r.residualImpact)===null||!r.evidence.trim()))return label+"أكمل تقييم المتبقي ودليل التحقق.";
    if((r.treatment||r.owner||r.due)&&(!r.treatment.trim()||!r.owner.trim()||!r.due))return label+"حدّد المعالجة ومسؤولها وموعدها.";
  }
  return "";
}
