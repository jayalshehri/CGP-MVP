import type { RecordRow } from "@/components/registers/RegisterUI";
import { blockerCount, decisions, type Scope, type CheckKey, type CheckValue } from "./third-party-assessment";
import { pendingRequirements, signingTrace, type Action, type ContractFields, type CycleFields, type Evidence } from "./tpra";
import { point, type TprmSummary } from "./tprm-dashboard";
export type Party = RecordRow & ContractFields & {
  is_test:boolean; company_website:string|null; name:string; service:string; relationship_owner:string|null; service_code:string|null; service_stage:string|null; contract_reference:string|null;
  business_unit:string|null; business_purpose:string|null; service_criticality:string|null; external_contact:string|null;
  risk_scenario:string|null; inherent_risk_score:number|null; residual_risk_score:number|null;
  assessment_status:string; decision:string; treatment_plan:string|null; next_review_date:string|null;
};
export type Assessment = RecordRow & CycleFields & {
  service_id:number; state:"draft"|"submitted"|"decided"; scope:Scope; checks:Partial<Record<CheckKey,CheckValue>>;
  scenario:string|null; inherent_likelihood:number|null; inherent_impact:number|null; inherent_reason:string|null; inherent_score:number|null;
  expected_likelihood:number|null; expected_impact:number|null; expected_reason:string|null; expected_score:number|null;
  verified_likelihood:number|null; verified_impact:number|null; verified_reason:string|null; verified_reference:string|null; verified_score:number|null;
  decision:string|null; decision_authority:string|null; decision_reference:string|null; decision_reason:string|null; decided_at:string|null;
  condition_owner:string|null; condition_plan:string|null; condition_due:string|null; review_due:string|null;
  service_snapshot: (NonNullable<CycleFields["service_snapshot"]>&{name:string;service:string;company_website?:string|null;owner?:string})|null;
  third_party_assessment_evidence?:Evidence[];
  third_party_assessment_actions?:Action[];
  created_by:string; submitted_by:string|null; submitted_at:string|null; return_note:string|null;
};
export type TableRow = Party & { assessment?:Assessment; history:Assessment[] };
export const isV2=(a:Assessment)=>a.rule_version==="cgp_tprm_v2";
export const evidence=(a:Assessment)=>a.third_party_assessment_evidence??[];
export const actions=(a:Assessment)=>a.third_party_assessment_actions??[];
export const outstanding=(r:TableRow)=>r.history.flatMap(actions).filter(t=>t.state!=="closed");
export const blocking=(r:TableRow,a:Assessment)=>isV2(a)?pendingRequirements(a,a.state==="decided"?{
  contract_reference:a.service_snapshot?.contract_reference??null, contract_number:a.service_snapshot?.contract_number??null,
  contract_document_ref:a.service_snapshot?.contract_document_ref??null, contract_signed_on:a.service_snapshot?.contract_signed_on??null,
}:r,evidence(a)):blockerCount(a.scope,a.checks);
export const timingGap=(r:TableRow)=>{const t=signingTrace(r,r.history);return t&&["signature_missing","missing","same_day","late"].includes(t.key)?t:null;};
export const scopedStatus=(r:TableRow)=>{
  const a=r.assessment;
  if(!a)return r.service_code?"لم يبدأ التقييم":"سجل سابق · يحتاج تقييمًا";
  if(a.state==="draft")return "مسودة تقييم";
  if(a.state==="submitted")return "بانتظار القرار";
  if(isOutdated(r))return "يحتاج إعادة تقييم";
  if(!isV2(a))return "قرار سابق · يحتاج تحديثًا";
  if(a.decision==="conditional"&&!outstanding(r).length)return "أُغلقت المعالجات · يحتاج مراجعة القرار";
  return decisions[a.decision??""]??"لم يُسجّل قرار";
};
export function isOutdated(r:TableRow){
  const a=r.assessment?.service_snapshot;
  const cycle=r.assessment;
  if(cycle?.state==="decided"&&(!cycle.scope.inherent_cia||!cycle.scope.service_review||(cycle.scope.sensitive&&cycle.scope.cloud&&!cycle.scope.sensitive_hosting_type)))return true;
  return !!a&&(a.name!==r.name||a.service!==r.service||(a.contract_reference??null)!==(r.contract_reference??null)
    ||(a.contract_number!=null&&a.contract_number!==(r.contract_number??null))||(a.stage!==r.service_stage&&r.service_stage==="renewal"));
}
export const recordDate=(r:TableRow)=>{
  const previous=r.history.find(a=>a.state==="decided");
  const candidates=[...outstanding(r).map(t=>t.due_on),previous?.review_due,
    previous&&!isV2(previous)?previous.condition_due:null,!r.assessment?r.next_review_date:null];
  return candidates.filter((x):x is string=>!!x).sort()[0]??null;
};
export function summarizeService(r:TableRow,today:string):TprmSummary{
    const a=r.assessment, current=!!a&&isV2(a)&&!isOutdated(r);
    const verified=current&&a?.state==="decided"&&!blocking(r,a);
    const residual=verified?point(a.verified_likelihood,a.verified_impact):null;
    const inherent=current&&a?.state!=="draft"?point(a?.inherent_likelihood,a?.inherent_impact):null;
    const due=recordDate(r);
    return {id:r.id,test:r.is_test,active:r.service_stage!=="ended",name:r.name,service:r.service,state:scopedStatus(r),
      decision:a?.state==="submitted",needsAssessment:!current||!!timingGap(r)||a?.state==="draft"||a?.decision==="rejected"||!!(a?.review_due&&a.review_due<=today),
      overdue:!!due&&due<=today,pendingEvidence:!!a&&current&&a.state!=="decided"&&blocking(r,a)>0,timingGap:!!timingGap(r),high:!!residual&&residual[0]*residual[1]>=15,
      inherent,residual,owner:r.relationship_owner??"غير معين",due,actionCount:outstanding(r).length};
  }

export function serviceRows(parties:Party[],assessments:Assessment[],today:string):TableRow[]{
  const byId=new Map<number,Assessment[]>();
  for(const a of [...assessments].sort((a,b)=>b.id-a.id)){
    const values=byId.get(a.service_id)??[];values.push(a);byId.set(a.service_id,values);
  }
  const late=(r:TableRow)=>r.service_stage!=="ended"&&!!recordDate(r)&&recordDate(r)!<=today;
  return parties.map(p=>{const history=byId.get(p.id)??[];return {...p,assessment:history[0],history};})
    .sort((a,b)=>Number(late(b))-Number(late(a))||Number(b.assessment?.state==="submitted")-Number(a.assessment?.state==="submitted")||b.id-a.id);
}

export function assessmentRiskIds(r:TableRow):number[]{
 const ids=new Set<number>();
 for(const a of r.history){
  const review=a.scope.service_review;
  for(const ref of [review?.primaryRegisterId,...(review?.risks??[]).map(v=>v.registerId)]){
   if(ref&&/^[1-9][0-9]*$/.test(ref)&&Number.isSafeInteger(Number(ref)))ids.add(Number(ref));
  }
 }
 return [...ids];
}
export function unmappedScenarios(r:TableRow,validRiskIds:Set<number>):number{
 const a=r.assessment;if(!a||a.state==="draft"||!isV2(a)||isOutdated(r))return 0;
 const v=a.scope.service_review;
 const linked=(id:string|undefined)=>!!id&&validRiskIds.has(Number(id));
 return (a.scenario&&!linked(v?.primaryRegisterId)?1:0)+(v?.risks??[]).filter(x=>x.scenario.trim()&&!linked(x.registerId)).length;
}
