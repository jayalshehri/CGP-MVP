"use client";

import { ServiceReviewFields, RegisterLink, reviewReport, ratingLabel, type RiskChoice } from "./service-review-fields";
import { newServiceReview, product, submissionIssue } from "@/lib/service-review";
import TprmDashboard from "./TprmDashboard";
import { point, tprmMatch, tprmLabel, type TprmSummary } from "@/lib/tprm-dashboard";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { requireProfile } from "@/lib/auth";
import { formatRiyadhDateTime, riyadhIsoDate } from "@/lib/dates";
import { readStrategyRows } from "@/lib/strategy-read";
import { NFCRM_RISK, httpLink, likelihoodValues, nfcrmLevel, riskTone, severityValues } from "@/lib/register-methods";
import { applicableChecks, blockerCount, scopeComplete, accessLevels, kinds, stages, decisions, dataLevels, yesNo, type Scope, type CheckKey, type CheckValue } from "@/lib/third-party-assessment";
import { Area, Badge, DateCell, Drawer, Editor, Entry, Facts, Group, Input, RegisterScreen, Select, errorMessage, nullable, number, optionsFrom, opts, str, ui, type RecordRow } from "@/components/registers/RegisterUI";
import { criticality, cycleReasons, pendingRequirements, requirements, signingTrace, timingLabels, type Action, type ContractFields, type CycleFields, type Evidence } from "@/lib/tpra";
import { ActionsPanel, EvidencePanel } from "./tpra-workflow";
import s from "./third-parties.module.css";

type Party = RecordRow & ContractFields & {
  is_test:boolean; company_website:string|null; name:string; service:string; relationship_owner:string|null; service_code:string|null; service_stage:string|null; contract_reference:string|null;
  business_unit:string|null; business_purpose:string|null; service_criticality:string|null; external_contact:string|null;
  risk_scenario:string|null; inherent_risk_score:number|null; residual_risk_score:number|null;
  assessment_status:string; decision:string; treatment_plan:string|null; next_review_date:string|null;
};
type Assessment = RecordRow & CycleFields & {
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
type TableRow = Party & { assessment?:Assessment; history:Assessment[] };
type Mode = "new"|"edit"|"details"|"assess"|"decision"|"return";
const headings:Record<Mode,string>={new:"إضافة خدمة خارجية",edit:"تعديل بيانات الخدمة",details:"",assess:"تقييم مخاطر الخدمة",decision:"تسجيل القرار",return:"إعادة التقييم للتعديل"};
const legacyStates:Record<string,string>={draft:"مسودة",in_review:"قيد التقييم",completed:"مكتمل",expired:"منتهي"};
const isV2=(a:Assessment)=>a.rule_version==="cgp_tprm_v2";
const evidence=(a:Assessment)=>a.third_party_assessment_evidence??[];
const actions=(a:Assessment)=>a.third_party_assessment_actions??[];
const outstanding=(r:TableRow)=>r.history.flatMap(actions).filter(t=>t.state!=="closed");
const blocking=(r:TableRow,a:Assessment)=>isV2(a)?pendingRequirements(a,a.state==="decided"?{
  contract_reference:a.service_snapshot?.contract_reference??null, contract_number:a.service_snapshot?.contract_number??null,
  contract_document_ref:a.service_snapshot?.contract_document_ref??null, contract_signed_on:a.service_snapshot?.contract_signed_on??null,
}:r,evidence(a)):blockerCount(a.scope,a.checks);
const timingGap=(r:TableRow)=>{const t=signingTrace(r,r.history);return t&&["signature_missing","missing","same_day","late"].includes(t.key)?t:null;};
const scopedStatus=(r:TableRow)=>{
  const a=r.assessment;
  if(!a)return r.service_code?"لم يبدأ التقييم":"سجل سابق · يحتاج تقييمًا";
  if(a.state==="draft")return "مسودة تقييم";
  if(a.state==="submitted")return "بانتظار القرار";
  if(isOutdated(r))return "يحتاج إعادة تقييم";
  if(!isV2(a))return "قرار سابق · يحتاج تحديثًا";
  if(a.decision==="conditional"&&!outstanding(r).length)return "أُغلقت المعالجات · يحتاج مراجعة القرار";
  return decisions[a.decision??""]??"لم يُسجّل قرار";
};
function isOutdated(r:TableRow){
  const a=r.assessment?.service_snapshot;
  const cycle=r.assessment;
  if(cycle?.state==="decided"&&(!cycle.scope.inherent_cia||!cycle.scope.service_review||(cycle.scope.sensitive&&cycle.scope.cloud&&!cycle.scope.sensitive_hosting_type)))return true;
  return !!a&&(a.name!==r.name||a.service!==r.service||(a.contract_reference??null)!==(r.contract_reference??null)
    ||(a.contract_number!=null&&a.contract_number!==(r.contract_number??null))||(a.stage!==r.service_stage&&r.service_stage==="renewal"));
}
const recordDate=(r:TableRow)=>{
  const previous=r.history.find(a=>a.state==="decided");
  const candidates=[...outstanding(r).map(t=>t.due_on),previous?.review_due,
    previous&&!isV2(previous)?previous.condition_due:null,!r.assessment?r.next_review_date:null];
  return candidates.filter((x):x is string=>!!x).sort()[0]??null;
};
const ciaSummary=(v:Scope["inherent_cia"])=>v?"السرية "+v.confidentiality+" · السلامة "+v.integrity+" · التوافر "+v.availability:"غير موثق";
const hostingLabels:Record<string,string>={entity_dc:"مركز بيانات خاص بالجهة",nic:"مركز المعلومات الوطني",sovereign:"سحابة سيادية",other:"غير ذلك"};
const impactValues: [string,string][] = severityValues.map(([key,label])=>[key,key==="5"?"5 — كارثي":label]);
const score=(v:number|null)=>v===null?"لم يُقيّم":`${nfcrmLevel(v)} · ${v}/25`;
function checkedUrl(value:string|null|undefined){
  if(!value || !/^https?:\/\/[^\s\\]+$/i.test(value) || value.length>2048)return null;
  const link=httpLink(value);
  return link&&link.length<=2048?link:null;
}
function Website({value}:{value?:string|null}){
  const url=checkedUrl(value);
  return url?<a className={s.website} href={url} target="_blank" rel="noopener noreferrer"><bdi>{value}</bdi></a>:"غير مسجّل";
}
function scopeSite(scope?:Scope){
  return scope?.website_mode==="not_applicable"?"لا ينطبق":scope?.service_url||"غير محدد";
}
function AssessmentScope({a,party}:{a:Assessment;party:Party}){
  const header=a.state==="draft"?party:a.service_snapshot;
  return <Facts entries={[["الشركة",header?.name],["الخدمة",header?.service],["الموقع الرسمي للشركة",<Website key="company" value={header?.company_website}/>],
    ["الموقع ضمن نطاق التقييم",a.scope.website_mode==="web"?<Website key="service" value={a.scope.service_url}/>:scopeSite(a.scope)],
    ["تأكيد النطاق",a.scope.website_confirmed?"أكّده المُقيّم":"غير مؤكّد"]]}/>;
}
function AssessmentReport({a,party}:{a:Assessment;party:Party}){
  const header=a.state==="draft"?party:a.service_snapshot;
  function printReport(){
    const win=window.open("","_blank");
    if(!win)return;
    win.opener=null;
    const doc=win.document;
    doc.documentElement.lang="ar";doc.documentElement.dir="rtl";doc.title="تقرير تقييم مخاطر الطرف الخارجي";
    const style=doc.createElement("style");
    style.textContent="body{font:16px/1.6 system-ui;color:#183e43;max-width:800px;margin:2rem auto;padding:1rem}h1{font-size:1.5rem}dl{display:grid;grid-template-columns:1fr 2fr}dt,dd{border-bottom:1px solid #ccd8db;margin:0;padding:6px;overflow-wrap:anywhere}dt{font-weight:bold}";
    doc.head.append(style);
    const heading=doc.createElement("h1");heading.textContent=doc.title;doc.body.append(heading);
    const fields=[
      ["نوع السجل",party.is_test?"اختباري — ليس تقريرًا فعليًا":"فعلي"],["المنهجية","NFCRM-1:2025 · ECC-2:2024 · CSCC-2:2026 / CCC-2:2024 عند الانطباق"],["رقم التقييم",String(a.id)],["الطرف الخارجي",header?.name],["الخدمة",header?.service],["الموقع الرسمي للشركة",header?.company_website],
      ["الموقع ضمن نطاق التقييم",scopeSite(a.scope)],["تأكيد النطاق",a.scope.website_confirmed?"أكّده المُقيّم":"غير مؤكّد"],
      ["الحالة",a.state==="draft"?"مسودة":a.state==="submitted"?"بانتظار القرار":"صدر القرار"],["سيناريو الخطر",a.scenario],
      ["الخطر الكامن",score(a.inherent_score)],["الأثر الكامن CIA",ciaSummary(a.scope.inherent_cia)],["الأثر المتبقي CIA",ciaSummary(a.scope.residual_cia)],["المتبقي المتوقع",score(a.expected_score)],["المتبقي بعد التحقق",score(a.verified_score)],
      ["القرار",decisions[a.decision??""]],["صاحب الصلاحية",a.decision_authority],["مرجع القرار",a.decision_reference],["مبرر القرار",a.decision_reason],
      ["سبب التقييم",cycleReasons[a.review_trigger??""]],["مرجع التغيير",a.trigger_reference],
      ["رقم أو مرجع العقد",header?.contract_number??header?.contract_reference],["تاريخ التوقيع",header?.contract_signed_on],
      ["موقع الاستضافة",a.scope.hosting_location],["نوع استضافة النظام الحساس",hostingLabels[a.scope.sensitive_hosting_type??""]],
      ...requirements(a.scope,a.verified_likelihood!=null).map(q=>[q.reference+" · "+q.title,evidence(a).filter(e=>e.check_key===q.key).map(e=>e.state+" · "+e.document_title+" · "+e.document_ref).join(" / ")||"لم يوثق"]),
      ...actions(a).map(t=>["إجراء المعالجة",t.description+" · "+t.owner+" · "+t.due_on+" · "+t.state+" · "+(t.closure_ref??"")]),
      ...(a.scope.service_review?reviewReport(a.scope.service_review):[]),
      ["تاريخ القرار",a.decided_at?formatRiyadhDateTime(a.decided_at):null],["المراجعة القادمة",a.review_due]
    ];
    const list=doc.createElement("dl");
    for(const [label,value] of fields){
      const term=doc.createElement("dt"),detail=doc.createElement("dd");
      term.textContent=label??"";detail.textContent=value||"غير مسجّل";detail.dir="auto";list.append(term,detail);
    }
    doc.body.append(list);win.focus();win.print();
  }
  return <button type="button" className={ui.secondary} onClick={printReport}>طباعة تقرير التقييم</button>;
}
function exportServices(rows:TableRow[]){
  const csv=(value:unknown)=>{const raw=String(value??"");return '"'+(/^[=+@-]|^[\t\r\n]/.test(raw)?"'"+raw:raw).replaceAll('"','""')+'"';};
  const data=[["نوع السجل","رمز الخدمة","الطرف الخارجي","الخدمة","مالك العلاقة","المرحلة","الحالة","الخطر الكامن","المتبقي المتحقق","الأدلة غير المكتملة","حالة القرار","الموعد القادم"],
    ...rows.map(r=>[r.is_test?"اختباري":"فعلي",r.service_code??r.id,r.name,r.service,r.relationship_owner,stages[r.service_stage??""],scopedStatus(r),r.assessment?.inherent_score!=null&&isV2(r.assessment)&&!isOutdated(r)?score(r.assessment.inherent_score):"غير مقيّم",r.assessment?.verified_score!=null&&isV2(r.assessment)&&!isOutdated(r)&&r.assessment.state==="decided"&&!blocking(r,r.assessment)?score(r.assessment.verified_score):"غير متحقق",r.assessment?blocking(r,r.assessment):"",r.assessment?.decision?decisions[r.assessment.decision]:"",recordDate(r)])];
  const url=URL.createObjectURL(new Blob(["\uFEFF"+data.map(row=>row.map(csv).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}));
  const a=document.createElement("a");a.href=url;a.download="Madar-TPRM-"+(rows.every(r=>r.is_test)?"TEST":"LIVE")+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const missingRole="tprm_role";
function messageFor(e:unknown){
  const textValue=e instanceof Error?e.message:e&&typeof e==="object"&&"message" in e?String(e.message):"";
  const errors:Record<string,string>={
    service_review_scope:"أكمل نطاق المشروع وأثر الانقطاع قبل إرسال التقييم.",
    service_review_criteria:"حدّد نتيجة كل معيار ومرجع الدليل أو سبب عدم الانطباق أو الاستكمال.",
    service_review_risk:"أكمل السيناريو والدرجات ومبررها. عند تقدير المتبقي سجّل دليل التحقق، وعند تحديد معالجة سجّل مسؤولها وموعدها.",
    service_review_decision:"تتطلب الموافقة تحقق المعايير والأدلة وقياس المتبقي لكل سيناريو. أعد التقييم أو سجّل القرار المناسب.",
    service_review_link:"تحقق من رقم الخطر المرتبط في سجل المخاطر.",
    [missingRole]:"لا تملك صلاحية تنفيذ هذا الإجراء.",
    tpra_web_scope:"حدّد موقع الخدمة أو اختر «لا ينطبق»، ثم أكّد النطاق قبل الإرسال.",
    tpra_company_website:"أدخل رابطًا صحيحًا لموقع الشركة يبدأ بـ https:// أو http://.",
    tprm_service:"أكمل مالك العلاقة ومرحلة التعاقد. لا يمكن تقييم خدمة منتهية.",
    tprm_scope:"أكمل فرز نطاق الخدمة وسجّل التقييم الكامن قبل الإرسال.",
    tprm_rating:"سجّل الاحتمالية والأثر معًا، وأضف مبرر التقييم. التحقق يتطلب مرجعًا.",
    tprm_blocker:"هناك متطلبات منطبقة غير مستوفاة أو لا يوجد لها مرجع. لا يمكن تسجيل اعتماد.",
    tprm_decision:"أضف صاحب الصلاحية ومرجع القرار ومبرره.",
    tprm_verification:"الاعتماد الكامل يتطلب تقييمًا متبقيًا بعد التحقق ومرجعًا له.",
    tprm_condition:"أكمل التقييم المتبقي والشروط والمسؤول والاستحقاق قبل موعد المراجعة.",
    tprm_review_due:"حدّد موعد مراجعة مستقبليًا.",
    tprm_independent:"يسجّل القرار مدير نظام مختلف عن معدّ التقييم ومرسله.",
    tprm_submission_locked:"التقييم قيد المراجعة. أعده للتعديل قبل تغيير بياناته.",
    tprm_immutable:"هذا القرار محفوظ في السجل ولا يمكن تعديله.",
    tprm_return:"اكتب سبب إعادة التقييم للتعديل.",
    tprm_transition:"حالة التقييم تغيّرت. حدّث السجل وأعد المحاولة.",
    tpra_cia:"أكمل تحليل أثر السرية والسلامة والتوافر، وتأكد من اتساق درجة الأثر.",
    tprm_test_link:"لا يمكن ربط بيانات الاختبار بسجل فعلي أو العكس.",
    tpra_sensitive_hosting:"حدّد نوع استضافة النظام الحساس وحقق متطلبات CSCC-2:2026 قبل الاعتماد.",
    tpra_contract_date_and_ref:"أضف رقم العقد ومرجع وثيقة التوقيع، وتأكد أن التاريخ ليس في المستقبل.",
    tpra_cycle:"حدّد سبب التقييم. إذا تغيّرت متطلبات تنظيمية، أضف مرجع التغيير.",
    tpra_contract_identity:"أضف رقم العقد أو مرجع طلب الشراء قبل إرسال تقييم الإسناد أو الخدمة المدارة.",
    tpra_evidence_locked:"لا يمكن تعديل دليل سبق التحقق منه أو دليل دورة مُقررة.",
    tpra_evidence_exists:"يوجد دليل لهذا البند في النطاق نفسه.",
    tpra_evidence_stage:"تُضاف الأدلة أثناء إعداد المسودة.",
    tpra_evidence_scope:"تغيّر نطاق التقييم أو مرجعه. اربط دليلًا للنطاق الحالي.",
    tpra_independent_evidence:"يجب أن يراجع الدليل عضو مختلف عن مَن ربطه.",
    tpra_review_note:"سجّل نتيجة التحقق أو سبب الإعادة.",
    tpra_action_stage:"تغيّرت حالة الإجراء أو موعده. حدّث السجل وتحقق من المدخلات.",
    tpra_independent_action:"يتحقق من الإغلاق مدير نظام مختلف عن مرسل التنفيذ.",
    tpra_condition_action:"أضف إجراء معالجة مفتوحًا، واضبط استحقاق كل إجراء مفتوح بعد اليوم وقبل المراجعة أو في موعدها.",
    tpra_actions_open:"توجد إجراءات في هذه الدورة لم تُغلق بتحقق. اختر الاعتماد المشروط أو أعد التقييم للمتابعة.",
  };
  for(const [k,v] of Object.entries(errors))if(textValue.includes(k))return v;
  if(e&&typeof e==="object"&&"code" in e&&e.code==="23505")return "توجد دورة مفتوحة لهذه الخدمة. حدّث السجل.";
  return errorMessage(e);
}

const assessmentSelect="*,third_party_assessment_evidence(*),third_party_assessment_actions(*)";
async function read<T extends RecordRow>(table:string,fields="*"){
  const r=await readStrategyRows((from,to)=>supabase.from(table).select(fields,{count:"exact"}).order("id").range(from,to),row=>Number((row as unknown as RecordRow).id));
  if(r.status!=="COMPLETE")throw new Error("read_incomplete");
  return r.data as unknown as T[];
}
async function write<T extends RecordRow>(table:string, values:Record<string,unknown>, prior?:Pick<RecordRow,"id"|"updated_at">){
  await requireProfile(["admin","cybersecurity_team"]);
  const q=prior?supabase.from(table).update(values).eq("id",prior.id).eq("updated_at",prior.updated_at):supabase.from(table).insert(values);
  const {data,error}=await q.select("*").maybeSingle();
  if(error)throw error;
  if(!data)throw new Error("register_conflict");
  return data as T;
}

export default function ThirdPartiesPage(){
  
  const [pick,setPick]=useState(false);
  const [parties,setParties]=useState<Party[]>([]),[assessments,setAssessments]=useState<Assessment[]>([]);
  const [riskChoices,setRiskChoices]=useState<RiskChoice[]>([]),[riskChoicesError,setRiskChoicesError]=useState(false);
  const [account,setAccount]=useState<{id:string;role:string}|null>(null);
  const [loading,setLoading]=useState(true),[loadError,setLoadError]=useState(false),[revision,setRevision]=useState(0);
  const [current,setCurrent]=useState<number|null>(null),[mode,setMode]=useState<Mode|null>(null);
  const [newCycle,setNewCycle]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  useEffect(()=>{
    let live=true;
    void (async()=>{
      try {
        const session=await requireProfile(["admin","cyber_director"]);
        const [p,a,riskList]=await Promise.all([read<Party>("third_parties"),read<Assessment>("third_party_service_assessments",assessmentSelect),read<RiskChoice & RecordRow>("cyber_risks","id,risk_code,risk_title,is_test,deleted_at,updated_at").catch(()=>null)]);
        if(live){setParties(p);setAssessments(a);setRiskChoices((riskList??[]).filter(r=>!r.deleted_at));setRiskChoicesError(riskList===null);setAccount({id:session.user.id,role:session.profile.role});setLoadError(false);}
      } catch {if(live)setLoadError(true);}
      finally {if(live)setLoading(false);}
    })();
    return ()=>{live=false;};
  },[revision]);
  const byId=new Map<number,Assessment[]>();
  for(const a of [...assessments].sort((a,b)=>b.id-a.id)){
    const values=byId.get(a.service_id)??[];values.push(a);byId.set(a.service_id,values);
  }
  const today=riyadhIsoDate();
  const late=(r:TableRow)=>r.service_stage!=="ended"&&!!recordDate(r)&&recordDate(r)!<=today;
  const rows=parties.map(p=>{const history=byId.get(p.id)??[];return {...p,assessment:history[0],history};})
    .sort((a,b)=>Number(late(b))-Number(late(a))||Number(b.assessment?.state==="submitted")-Number(a.assessment?.state==="submitted")||b.id-a.id);
  const summary=(r:TableRow):TprmSummary=>{
    const a=r.assessment, current=!!a&&isV2(a)&&!isOutdated(r);
    const verified=current&&a?.state==="decided"&&!blocking(r,a);
    const residual=verified?point(a.verified_likelihood,a.verified_impact):null;
    const inherent=current&&a?.state!=="draft"?point(a?.inherent_likelihood,a?.inherent_impact):null;
    const due=recordDate(r);
    return {id:r.id,test:r.is_test,active:r.service_stage!=="ended",name:r.name,service:r.service,state:scopedStatus(r),
      decision:a?.state==="submitted",needsAssessment:!current||!!timingGap(r)||a?.state==="draft"||a?.decision==="rejected"||!!(a?.review_due&&a.review_due<=today),
      overdue:!!due&&due<=today,pendingEvidence:!!a&&current&&a.state!=="decided"&&blocking(r,a)>0,timingGap:!!timingGap(r),high:!!residual&&residual[0]*residual[1]>=15,
      inherent,residual,owner:r.relationship_owner??"غير معين",due,actionCount:outstanding(r).length};
  };
  const chosen=rows.find(r=>r.id===current);
  const a=chosen?.assessment;
  const displayedAssessment=mode==="assess"&&newCycle?undefined:a;
  const canReview=!!(a?.state==="submitted"&&account?.role==="admin"&&account.id!==a.submitted_by&&account.id!==a.created_by);
  const blocked=a&&chosen?blocking(chosen,a):0;
  const trace=chosen?signingTrace(chosen,chosen.history):null;
  const begin=(m:Mode,id=current)=>{setMode(m);setCurrent(id);setError("");setNotice("");setNewCycle(false);};
  const dismiss=()=>{setCurrent(null);setMode(null);setError("");};
  const afterService=(p:Party)=>setParties(old=>old.some(x=>x.id===p.id)?old.map(x=>x.id===p.id?p:x):[...old,p]);
  const afterAssessment=(next:Assessment)=>setAssessments(old=>old.some(x=>x.id===next.id)?old.map(x=>x.id===next.id?{...x,...next}:x):[...old,next]);

  async function changeWorkflow(table:string,values:Record<string,unknown>,prior?:{id:number;updated_at:string}){
    try {
      const result=await write<RecordRow&{assessment_id:number}>(table,values,prior);
      const key=table==="third_party_assessment_evidence"?"third_party_assessment_evidence":"third_party_assessment_actions";
      setAssessments(old=>old.map(a=>{
        if(a.id!==result.assessment_id)return a;
        const items=a[key]??[];
        return {...a,[key]:[...items.filter(x=>x.id!==result.id),result]};
      }));
    } catch(e){throw new Error(messageFor(e));}
  }

  async function saveHeader(d:FormData){
    setBusy(true);setError("");
    try{
      const website=nullable(d,"website");
      if(website&&!checkedUrl(website))throw new Error("tpra_company_website");
      const next=await write<Party>("third_parties",{ ...(mode==="new"?{is_test:str(d,"record_type")==="test"}:{}), company_website:checkedUrl(website),name:str(d,"name"),service:str(d,"service"),relationship_owner:str(d,"owner"),
        service_stage:str(d,"stage"),contract_reference:nullable(d,"contract"),
        contract_number:nullable(d,"contractNumber"),contract_signed_on:nullable(d,"signedOn"),contract_document_ref:nullable(d,"signedDoc"),
        business_unit:nullable(d,"unit"),business_purpose:nullable(d,"purpose"),service_criticality:nullable(d,"criticality"),external_contact:nullable(d,"contact") },mode==="edit"?chosen:undefined);
      afterService(next);begin(mode==="new"&&next.service_stage!=="ended"?"assess":"details",next.id);setNotice("تم حفظ بيانات الخدمة.");
    }catch(e){setError(messageFor(e));}finally{setBusy(false);}
  }
  async function saveAssessment(data:FormData, scope:Scope, submit:boolean){
    if(!chosen)return;
    if(scope.service_url&&!checkedUrl(scope.service_url)){setError("أدخل رابطًا صحيحًا للموقع ضمن نطاق التقييم.");return;}
    if(submit&&(!scope.website_confirmed||!scope.website_mode||(scope.website_mode==="web"&&!checkedUrl(scope.service_url)))){
      setError(messageFor(new Error("tpra_web_scope")));return;
    }
    if(submit&&(!scopeComplete(scope)||!number(data,"il")||!number(data,"ii")||!str(data,"scenario")||!str(data,"ir"))){
      setError("أكمل نطاق الخدمة والسيناريو والاحتمالية والأثر قبل الإرسال.");return;
    }
    if(submit&&(!scope.inherent_cia||(number(data,"vl")&&!scope.residual_cia))){setError("أكمل تقييم أثر السرية والسلامة والتوافر.");return;}
    if(submit&&scope.cloud&&scope.sensitive&&!scope.sensitive_hosting_type){setError(messageFor(new Error("tpra_sensitive_hosting")));return;}
    if(submit&&scope.service_review){
      const issue=submissionIssue(scope.service_review);
      if(issue){setError(issue);return;}
    }
    const payload:Record<string,unknown>={
      scope:{...scope,service_url:checkedUrl(scope.service_url)??undefined},review_trigger:nullable(data,"cycle"),trigger_reference:nullable(data,"triggerRef"),scenario:nullable(data,"scenario"),inherent_likelihood:number(data,"il"),inherent_impact:number(data,"ii"),
      inherent_reason:nullable(data,"ir"),expected_likelihood:number(data,"el"),expected_impact:number(data,"ei"),expected_reason:nullable(data,"er"),
      verified_likelihood:number(data,"vl"),verified_impact:number(data,"vi"),verified_reference:nullable(data,"vr"),verified_reason:nullable(data,"vb"),
    };
    setBusy(true);setError("");
    try{
      const previous=displayedAssessment;
      const upgrade=previous&&!isV2(previous);
      const next=await write<Assessment>("third_party_service_assessments",previous?
        {...payload,state:submit?"submitted":"draft",...(upgrade?{rule_version:"cgp_tprm_v2"}:{})}:
        {...payload,service_id:chosen.id},previous);
      afterAssessment(next);
      begin("details",chosen.id);setNotice(submit?"تم إرسال التقييم للمراجعة.":"تم حفظ مسودة التقييم.");
    }catch(e){setError(messageFor(e));}finally{setBusy(false);}
  }
  async function saveDecision(d:FormData) {
    if(!a||!canReview)return;
    setBusy(true);setError("");
    try{
      const next=await write<Assessment>("third_party_service_assessments",mode==="return"
        ?{state:"draft",return_note:str(d,"reason")}
        :{state:"decided",decision:str(d,"decision"),decision_authority:str(d,"authority"),decision_reference:str(d,"reference"),
          decision_reason:str(d,"reason"),review_due:nullable(d,"review")},a);
      afterAssessment(next);begin("details",a.service_id);setNotice(mode==="return"?"أُعيد التقييم للتعديل.":"تم توثيق القرار في السجل.");
    }catch(e){setError(messageFor(e));}finally{setBusy(false);}
  }

  return <RegisterScreen section="المخاطر" title="إدارة مخاطر الأطراف الخارجية" registryTitle="سجل الخدمات والتقييمات" emptyActual="لا توجد خدمات فعلية مسجلة بعد. أضف خدمة لبدء تقييم مخاطرها."
    rows={rows} loading={loading} error={loadError} reload={()=>{setLoading(true);setRevision(v=>v+1);}} notice={notice}
    defaultScope={r=>!r.is_test} defaultScopeLabel="الخدمات الفعلية" alternateScopeLabel="بيانات الاختبار"
    dashboard={{match:(row,key)=>tprmMatch(summary(row),key),label:tprmLabel,render:(all,selected,select)=><TprmDashboard rows={all.map(summary)} selected={selected} select={select} open={id=>begin("details",id)}/>}}
    add={account?.role==="admin"?{label:"إضافة خدمة وتقييم",run:()=>begin("new",null)}:undefined}
    secondary={account?.role==="admin"&&!loading&&!loadError&&<button className={ui.secondary} onClick={()=>setPick(true)}>بدء تقييم خدمة مسجلة</button>}
    tools={filtered=><button type="button" className={ui.secondary} disabled={!filtered.length} onClick={()=>exportServices(filtered)}>تصدير السجل</button>}
    searchHint="اسم الطرف أو الخدمة أو المالك أو مرجع العقد"
    searchText={r=>[r.name,r.service,r.company_website,r.assessment?.scope.service_url,r.relationship_owner,r.service_code,r.contract_reference,r.contract_number].join(" ")}
    quick={[{key:"pre",label:"قبل التعاقد",match:r=>r.service_stage==="pre_contract"},{key:"pending",label:"بانتظار القرار",match:r=>r.assessment?.state==="submitted"},
      {key:"late",label:"متابعة متأخرة",match:late},{key:"unassessed",label:"يحتاج تقييمًا",match:r=>r.service_stage!=="ended"&&(!r.assessment||isOutdated(r)||!!timingGap(r)||!isV2(r.assessment))}]}
    filters={[{label:"مرحلة العلاقة",options:[...opts(stages),["legacy","غير محددة"]],value:r=>r.service_stage??"legacy"},
      {label:"مالك العلاقة",options:optionsFrom(rows,r=>r.relationship_owner),value:r=>r.relationship_owner??""},
      {label:"الحالة أو القرار",options:optionsFrom(rows,scopedStatus),value:scopedStatus}]}
    columns={[
      {label:"الطرف والخدمة",view:r=><><Entry title={r.service} code={r.service_code??`سجل سابق ${r.id}`} open={()=>begin("details",r.id)}/><span className={ui.small}>{r.name}</span>{r.is_test&&<Badge value="اختباري" tone="warn"/>}{r.company_website&&<span className={ui.small}><Website value={r.company_website}/></span>}</>},
      {label:"الخطر الكامن الأساسي",view:r=>summary(r).inherent&&r.assessment?.inherent_score!=null?<Badge value={score(r.assessment.inherent_score)} tone={riskTone(r.assessment.inherent_score,NFCRM_RISK)}/>:<Badge value="لم يُقيّم"/>},
      {label:"أهمية الخدمة",view:r=>criticality[r.service_criticality??""]??"غير محددة"},
      {label:"مالك العلاقة",view:r=>r.relationship_owner??"غير معيّن"},
      {label:"الخطر المتبقي المتحقق",view:r=>summary(r).residual&&r.assessment?.verified_score!=null?
        <Badge value={score(r.assessment.verified_score)} tone={riskTone(r.assessment.verified_score,NFCRM_RISK)}/>:<Badge value="لم يُتحقق منه"/>},
      {label:"الحالة أو القرار",view:r=><><Badge value={scopedStatus(r)} tone={r.assessment?.state==="submitted"?"warn":r.assessment?.decision==="approved"&&isV2(r.assessment)&&!isOutdated(r)&&!timingGap(r)?"good":"neutral"}/>
        {r.assessment?.state==="submitted"&&blocking(r,r.assessment)>0&&<span className={s.flag}>بانتظار التحقق من الأدلة</span>}
        {timingGap(r)&&<span className={s.flag}>{timingLabels[timingGap(r)!.key]}</span>}</>},
      {label:"الموعد القادم",view:r=><DateCell value={recordDate(r)} late={late(r)} label={outstanding(r).length?"معالجة مفتوحة":!r.assessment&&r.next_review_date?"موعد سابق":undefined}/>},
    ]}>
    {pick&&<Drawer title="بدء تقييم خدمة" close={()=>setPick(false)}>
      <form onSubmit={event=>{
        event.preventDefault();
        const id=Number(new FormData(event.currentTarget).get("service"));
        const row=rows.find(r=>r.id===id);
        if(!row)return;
        setPick(false);
        if(!row.service_stage||row.assessment?.state==="submitted"){begin("details",id);return;}
        begin("assess",id);setNewCycle(row.assessment?.state==="decided");
      }}>
        <div className={ui.fields}><label>الخدمة والمزوّد<select name="service" required defaultValue="">
          <option value="">اختر خدمة مسجّلة</option>{rows.filter(r=>r.service_stage!=="ended").map(r=><option key={r.id} value={r.id}>{r.service} · {r.name} · {r.service_code??r.id}{r.is_test?" · اختباري":""}</option>)}
        </select></label></div>
        <div className={ui.actions}><button type="submit" className={ui.primary}>فتح التقييم</button>
        <button type="button" className={ui.secondary} onClick={()=>{setPick(false);begin("new",null);}}>إضافة خدمة ومزوّد جديدين</button></div>
      </form>
    </Drawer>}
    {(mode==="new"||mode==="edit")&&<Drawer key="header" title={headings[mode]} subtitle={chosen?.service_code??undefined} busy={busy} close={dismiss}>
      <Editor submit={saveHeader} close={dismiss} busy={busy} error={error} label="حفظ الخدمة">
        <div className={ui.fields}>
          <Input label="اسم الطرف الخارجي" name="name" value={chosen?.name} required maxLength={200}/>
          <label>الموقع الرسمي للشركة<input name="website" type="url" dir="ltr" maxLength={2048} placeholder="https://company.example" defaultValue={chosen?.company_website??""}/></label>
          <Input label="الخدمة المقدمة" name="service" value={chosen?.service} required/>
          <Input label="مالك العلاقة" name="owner" value={chosen?.relationship_owner} required maxLength={200}/>
          <Select label="مرحلة التعاقد" name="stage" options={opts(stages)} value={chosen?.service_stage??"pre_contract"} required/>
           {mode==="new"?<Select name="record_type" label="نوع السجل" options={[["live","فعلي"],["test","اختباري · مستبعد من المؤشرات"]]} value="live"/>:chosen?.is_test?<p className={ui.note}>سجل اختباري · لا يدخل ضمن المؤشرات الفعلية.</p>:null}
        </div>
        <Group label="العقد ومرجع الشراء" open={mode==="edit"?true:undefined}>
          <Input label="مرجع طلب الشراء أو مسودة العقد" name="contract" value={chosen?.contract_reference}/>
          <Input label="رقم العقد" name="contractNumber" value={chosen?.contract_number} maxLength={200}/>
          <label>تاريخ توقيع العقد<input name="signedOn" type="date" dir="ltr" defaultValue={chosen?.contract_signed_on??""} max={today}/></label>
          <Input label="مرجع وثيقة العقد الموقّع" name="signedDoc" value={chosen?.contract_document_ref}/>
        </Group>
        <Group label="بيانات الخدمة الإضافية">
          <Input label="الإدارة المستفيدة" name="unit" value={chosen?.business_unit} maxLength={200}/>
          <Select label="أهمية الخدمة للأعمال" name="criticality" value={chosen?.service_criticality} options={opts(criticality)} empty="غير محددة"/>
          <Input label="جهة اتصال الطرف الخارجي" name="contact" value={chosen?.external_contact}/>
          <Input label="الغرض من الخدمة" name="purpose" value={chosen?.business_purpose} maxLength={1000}/>
        </Group>
      </Editor>
    </Drawer>}
    {mode==="details"&&chosen&&<Drawer key="details" title={chosen.service} subtitle={chosen.service_code??undefined} close={dismiss}>
      <Facts entries={[["الطرف الخارجي",chosen.name],["الموقع الرسمي للشركة",<Website key="website" value={chosen.company_website}/>],["مالك العلاقة",chosen.relationship_owner],["المرحلة",stages[chosen.service_stage??""]],["مرجع العقد",chosen.contract_number??chosen.contract_reference],["الحالة",scopedStatus(chosen)],["الموعد القادم",<DateCell key="next" value={recordDate(chosen)} late={late(chosen)}/>]]}/>
      {isOutdated(chosen)&&<p className={s.blocker}>تغيّر نطاق العلاقة أو متطلبات التقييم. القرار السابق مرجع تاريخي وليس اعتمادًا للتغييرات.</p>}
      <Group label="بيانات التعاقد وإثبات التوقيت" open={trace?true:undefined}>
        <div className={s.data}>
          {trace&&<div>
            <Badge value={timingLabels[trace.key]} tone={trace.key==="confirmed"?"good":timingGap(chosen)?"warn":"neutral"}/>
            <p className={ui.note}>يخص هذا المؤشر الإسناد والخدمات المُدارة. قرار قبول المخاطر لا يُعدّ بحد ذاته إثباتًا لتوقيت التقييم.</p>
          </div>}
          <Facts entries={[["رقم العقد",chosen.contract_number],["مرجع الشراء أو المسودة",chosen.contract_reference],
            ["تاريخ التوقيع",<DateCell key="signed" value={chosen.contract_signed_on??null}/>],["مرجع العقد الموقّع",chosen.contract_document_ref],
            ...(trace?.at?[["وقت توثيق قرار التقييم",formatRiyadhDateTime(trace.at)] as [string,string]]:[]),
            ["الإدارة المستفيدة",chosen.business_unit],["الأهمية للأعمال",criticality[chosen.service_criticality??""]],
            ["جهة الاتصال",chosen.external_contact],["الغرض من الخدمة",chosen.business_purpose]]}/>
        </div>
      </Group>
       {a?<><AssessmentScope a={a} party={chosen}/><AssessmentReport a={a} party={chosen}/><AssessmentDetails a={a}/></>:<p className={ui.note}>لا يوجد تقييم في المسار الجديد. حدّد نطاق الخدمة ثم سجّل تقييمها.</p>}
      {a&&isV2(a)&&account&&<>
        <EvidencePanel a={a} party={a.state==="decided"?{
          contract_reference:a.service_snapshot?.contract_reference??null,contract_number:a.service_snapshot?.contract_number??null,
          contract_signed_on:a.service_snapshot?.contract_signed_on??null,contract_document_ref:a.service_snapshot?.contract_document_ref??null,
        }:chosen} items={evidence(a)} actor={account} change={changeWorkflow}/>
        <ActionsPanel a={a} items={actions(a)} actor={account} change={changeWorkflow}/>
      </>}
      {account&&chosen.history.filter(x=>x.id!==a?.id&&actions(x).some(t=>t.state!=="closed")).map(h=>
        <ActionsPanel key={h.id} a={h} items={actions(h)} actor={account} change={changeWorkflow} prior/>)}
      {a?.state==="submitted"&&<p className={ui.note}>أُرسل في {formatRiyadhDateTime(a.submitted_at)}. يسجّل القرار مدير نظام مختلف عن معدّ التقييم ومرسله.</p>}
      {a?.return_note&&a.state==="draft"&&<p className={s.blocker}>سبب الإعادة للتعديل · {a.return_note}</p>}
      {chosen.history.filter(x=>x.id!==a?.id).length>0&&<Group label="التقييمات السابقة">
        <div className={s.history}>{chosen.history.filter(x=>x.id!==a?.id).map(h=><article key={h.id}>
          <h3>{decisions[h.decision??""]} · {formatRiyadhDateTime(h.decided_at)}</h3>
          <AssessmentScope a={h} party={chosen}/><AssessmentReport a={h} party={chosen}/>
          <p>{h.decision_authority} · {h.decision_reference}</p><p>{h.decision_reason}</p>
          {h.condition_plan&&<p>{h.condition_plan} · {h.condition_owner} · <DateCell value={h.condition_due}/></p>}
        </article>)}</div>
      </Group>}
      {!chosen.service_code&&<Group label="البيانات السابقة">
        <div className={s.data}><Facts entries={[["الحالة السابقة",legacyStates[chosen.assessment_status]],["القرار السابق",decisions[chosen.decision]??"بانتظار القرار"],["الخطر الكامن السابق",chosen.inherent_risk_score],["المتبقي بالطريقة السابقة",chosen.residual_risk_score]]}/>
          <p>{chosen.risk_scenario}</p><p>{chosen.treatment_plan}</p><p className={ui.note}>لم تُرحّل الدرجات القديمة إلى التقييم المتحقق.</p>
        </div>
      </Group>}
      {account?.role==="admin"&&<div className={ui.actions}>
        {a?.state!=="submitted"&&<button className={ui.secondary} onClick={()=>begin("edit")}>تعديل بيانات الخدمة</button>}
        {chosen.service_stage&&chosen.service_stage!=="ended"&&a?.state!=="submitted"&&
          <button className={ui.primary} onClick={()=>{begin("assess");if(a?.state==="decided")setNewCycle(true);}}>{a?.state==="draft"?"إكمال التقييم":a?.state==="decided"?"بدء تقييم جديد":"بدء التقييم"}</button>}
        {canReview&&<>{a&&isV2(a)&&<button className={ui.primary} onClick={()=>begin("decision")}>تسجيل القرار</button>}<button className={ui.secondary} onClick={()=>begin("return")}>إعادة للتعديل</button></>}
      </div>}
    </Drawer>}
    {mode==="assess"&&chosen&&<Drawer key="assess" title={headings[mode]} subtitle={chosen.service_code??undefined} busy={busy} close={dismiss}>
      <Facts entries={[["الشركة",chosen.name],["الخدمة",chosen.service],["الموقع الرسمي للشركة",<Website key="website" value={chosen.company_website}/>]]}/>
      <AssessmentEditor key={displayedAssessment?.id??"fresh"} extended={true} riskChoices={riskChoices.filter(r=>r.is_test===chosen.is_test)} riskChoicesError={riskChoicesError} initial={displayedAssessment} initialScope={newCycle?{...a?.scope,inherent_cia:undefined,residual_cia:undefined}:undefined} defaultCycle={chosen.service_stage==="renewal"?"renewal":newCycle?"periodic":"initial"} close={dismiss} busy={busy} error={error} save={saveAssessment}/>
    </Drawer>}
    {(mode==="decision"||mode==="return")&&chosen&&a&&canReview&&<Drawer key={mode} title={headings[mode]} subtitle={chosen.service_code??undefined} busy={busy} close={dismiss}>
      <AssessmentScope a={a} party={chosen}/>
      {mode==="return"?<Editor submit={saveDecision} close={dismiss} busy={busy} error={error} label="إعادة للتعديل"><Area name="reason" label="سبب الإعادة" required/></Editor>:
        <DecisionEditor a={a} blocked={blocked} close={dismiss} busy={busy} error={error} save={saveDecision}/>}
    </Drawer>}
  </RegisterScreen>;
}

function AssessmentDetails({a}:{a:Assessment}){
  const list=applicableChecks(a.scope);
  const blocked=blockerCount(a.scope,a.checks);
  return <>
    <Facts entries={[["الخطر الكامن",score(a.inherent_score)],["الخطر المتبقي المتوقع",score(a.expected_score)],["الخطر المتبقي بعد التحقق",score(a.verified_score)],["سبب التقييم",cycleReasons[a.review_trigger??""]]]}/>
    <Group label="النطاق والتقييم">
      <div className={s.data}><Facts entries={[
        ["نوع الخدمة",kinds[a.scope.kind??""]],["الوصول",accessLevels[a.scope.access??""]],
        ["تصنيف البيانات",a.scope.data?dataLevels[a.scope.data_class??""]:"لا توجد بيانات ضمن النطاق"],
        ["النظام الحساس",a.scope.system_reference],["الاستضافة",a.scope.hosting_location],["نوع استضافة النظام الحساس",hostingLabels[a.scope.sensitive_hosting_type??""]],["المتعاقدون الفرعيون",a.scope.subcontractor_details],
        ["المنهجية","NFCRM‑1:2025"],["الأثر الكامن CIA",ciaSummary(a.scope.inherent_cia)],["الأثر المتبقي CIA",ciaSummary(a.scope.residual_cia)],["مرجع سبب التقييم",a.trigger_reference],["سيناريو الخطر",a.scenario],["مبرر التقييم الكامن",a.inherent_reason],["أساس المتبقي المتوقع",a.expected_reason],
        ["مرجع التحقق",a.verified_reference],["نتيجة التحقق",a.verified_reason]
      ]}/></div>
    </Group>
    {a.scope.service_review&&<Group label="تفاصيل تقييم الخدمة والسيناريوهات">
      <div className={s.data}><dl>{reviewReport(a.scope.service_review).map(([label,value],i)=><div key={i}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {Array.from(new Set([a.scope.service_review.primaryRegisterId,...a.scope.service_review.risks.map(r=>r.registerId)].filter(Boolean))).map(id=><RegisterLink key={id} id={id}/>)}</div>
    </Group>}
    {!isV2(a)&&<Group label={`المتطلبات السابقة${blocked?` · ${blocked} غير مستوفاة`:""}`} open={a.state==="submitted"&&blocked>0?true:undefined}>
      <div className={s.checks}>
        {!list.length&&<p>لم تُحدد بنود إضافية من قائمة الفرز وفق هذا النطاق.</p>}
        {list.map(c=>{
          const v=a.checks[c.key],met=v?.status==="met"&&v.reference?.trim();
          return <article className={s.check} key={c.key}>
            <h3>{c.title} · <bdi>{c.reference}</bdi></h3>
            <Badge value={met?"مستوفى بمرجع":"يمنع الاعتماد"} tone={met?"good":"warn"}/>
            {v?.reference&&<p>{v.reference}</p>}
          </article>;
        })}
      </div>
    </Group>}
    {a.state==="decided"&&<Group label="القرار والمتابعة" open>
      <div className={s.data}><Facts entries={[
        ["القرار",decisions[a.decision??""]],["صاحب الصلاحية / اللجنة",a.decision_authority],
        ["المرجع",a.decision_reference],["وقت التوثيق",formatRiyadhDateTime(a.decided_at)],["مبرر القرار",a.decision_reason],
        ...(!isV2(a)&&a.condition_plan?[
          ["الشروط",a.condition_plan],["مسؤول الشروط",a.condition_owner],["استحقاق الشروط",<DateCell key="condition" value={a.condition_due}/>],
        ] as [string,React.ReactNode][]:[]),
        ["المراجعة التالية",<DateCell key="review" value={a.review_due}/>],
      ]}/></div>
    </Group>}
  </>;
}

function AssessmentEditor({extended,riskChoices,riskChoicesError,initial,initialScope,defaultCycle,close,busy,error,save}:{
  extended:boolean;riskChoices:RiskChoice[];riskChoicesError:boolean;initial?:Assessment;initialScope?:Scope;defaultCycle:string;close:()=>void;busy:boolean;error:string;
  save:(form:FormData,scope:Scope,submit:boolean)=>void;
}){
  const [scope,setScope]=useState<Scope>(()=>initial?.scope??{...initialScope,website_confirmed:false});
  const [review,setReview]=useState(()=>initial?.scope.service_review??newServiceReview());
  const [ratings,setRatings]=useState<Record<string,string>>(()=>({
    il:String(initial?.inherent_likelihood??""),ii:String(initial?.inherent_impact??""),
    vl:String(initial?.verified_likelihood??""),vi:String(initial?.verified_impact??"")
  }));
  const [cia,setCia]=useState<Record<string,string>>(()=>Object.fromEntries(["confidentiality","integrity","availability"].map(k=>[k,String(initial?.scope.inherent_cia?.[k as keyof NonNullable<Scope["inherent_cia"]>]??"")])));
  const [resCia,setResCia]=useState<Record<string,string>>(()=>Object.fromEntries(["confidentiality","integrity","availability"].map(k=>[k,String(initial?.scope.residual_cia?.[k as keyof NonNullable<Scope["residual_cia"]>]??"")])));
  const ciaScore=(v:Record<string,string>)=>Object.values(v).every(n=>/^[1-5]$/.test(n))?Math.max(...Object.values(v).map(Number)):null;
  const ciaObject=(v:Record<string,string>)=>ciaScore(v)?{confidentiality:Number(v.confidentiality),integrity:Number(v.integrity),availability:Number(v.availability)}:undefined;
  const ciaSelect=(v:Record<string,string>,set:(v:Record<string,string>)=>void,label:string)=><div className={ui.wide}><strong>{label}</strong><div className={s.ciaGrid}>{([["confidentiality","السرية"],["integrity","السلامة"],["availability","التوافر"]] as const).map(([k,title])=><label key={k}>{title}<select value={v[k]} onChange={e=>set({...v,[k]:e.target.value})}><option value="">اختر</option>{impactValues.map(([code,name])=><option value={code} key={code}>{name}</option>)}</select></label>)}</div><small>الأثر النهائي: {ciaScore(v)??"—"} · أعلى أثر من الأبعاد الثلاثة</small></div>;
  const [cycle,setCycle]=useState(initial?.review_trigger??defaultCycle);
  const isManaged=scope.kind==="managed";
  const radioKeys = [
    ["data","هل يصل الطرف إلى بيانات الجهة أو يعالجها؟"],
    ["service_impact","هل يؤثر الطرف على استمرارية خدمة للجهة؟"],
    ["sensitive","هل الخدمة ضمن نطاق نظام حساس؟"],
    ["cloud","هل تشمل الخدمة استضافة أو حوسبة سحابية؟"],
    ["subcontractors","هل تشمل متعاقدين فرعيين؟"],
    ...(isManaged?[["remote_soc","هل تشمل تشغيلًا أو مراقبة أمنية عن بُعد؟"]]:[]),
  ] as [keyof Scope,string][];
  const updateScope=(delta:Partial<Scope>)=>setScope(x=>({...x,...delta}));
  function changeKind(value:string){updateScope({kind:value,remote_soc:value==="managed"?scope.remote_soc:false});}
  return <form onChange={e=>{
    const el=e.target;
    if(el instanceof HTMLSelectElement && ["il","ii","vl","vi"].includes(el.name))setRatings(prev=>({...prev,[el.name]:el.value}));
  }} onSubmit={e=>{
    e.preventDefault();
    if(busy)return;
    const emit=(e.nativeEvent as SubmitEvent).submitter?.getAttribute("value")==="review";
    const sanitized:Scope={...scope,inherent_cia:ciaObject(cia),residual_cia:ciaObject(resCia),service_review:extended?review:undefined,remote_soc:isManaged?scope.remote_soc:false,
      data_class:scope.data?scope.data_class:undefined,system_reference:scope.sensitive?scope.system_reference?.trim():undefined,
      hosting_location:scope.cloud?scope.hosting_location?.trim():undefined,sensitive_hosting_type:scope.cloud&&scope.sensitive?scope.sensitive_hosting_type:undefined,
      subcontractor_details:scope.subcontractors?scope.subcontractor_details?.trim():undefined};
    save(new FormData(e.currentTarget),sanitized,emit);
  }}>
    <fieldset className={ui.editor} disabled={busy}>
      <section className={s.fieldset} aria-label="نطاق الخدمة"><h3>1. نطاق الخدمة</h3>
        <div className={ui.fields}>
          <label>الموقع ضمن نطاق التقييم<select value={scope.website_mode??""} onChange={e=>updateScope({website_mode:(e.target.value||undefined) as Scope["website_mode"],service_url:undefined,website_confirmed:false})}>
            <option value="">حدّد نطاق الموقع</option><option value="web">موقع أو بوابة خدمة</option><option value="not_applicable">لا ينطبق (مثل خدمة ميدانية أو داخلية بلا موقع)</option></select></label>
          {scope.website_mode==="web"&&<label>رابط الخدمة المراد تقييمها<input type="url" dir="ltr" maxLength={2048} placeholder="https://portal.example" value={scope.service_url??""} onChange={e=>updateScope({service_url:e.target.value.trim(),website_confirmed:false})}/></label>}
          {scope.website_mode&&<label className={s.confirm}><input type="checkbox" checked={!!scope.website_confirmed} disabled={scope.website_mode==="web"&&!checkedUrl(scope.service_url)} onChange={e=>updateScope({website_confirmed:e.target.checked})}/>أؤكد أن نطاق الموقع يخص هذه الخدمة</label>}
          <label>سبب التقييم<select name="cycle" value={cycle} onChange={e=>setCycle(e.target.value)}>{opts(cycleReasons).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label>
          {cycle==="regulatory_change"&&<Input label="مرجع المتطلب التنظيمي المتغيّر" name="triggerRef" value={initial?.trigger_reference}/>}
          <label>نوع الخدمة<select value={scope.kind??""} onChange={e=>changeKind(e.target.value)}><option value="">اختر النوع</option>{opts(kinds).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label>
          <label>مستوى الوصول<select value={scope.access??""} onChange={e=>updateScope({access:e.target.value})}><option value="">اختر المستوى</option>{opts(accessLevels).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label>
          {radioKeys.map(([key,label])=><label key={key}>{label}<select value={String(scope[key]??"")} onChange={e=>updateScope({[key]:e.target.value===""?undefined:e.target.value==="true"})}>
            <option value="">لم يحدد</option>{yesNo.map(([k,v])=><option value={k} key={k}>{v}</option>)}
          </select></label>)}
          {scope.data&&<label>تصنيف البيانات<select value={scope.data_class??""} onChange={e=>updateScope({data_class:e.target.value})}><option value="">اختر التصنيف</option>{opts(dataLevels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
          {scope.sensitive&&<label>مرجع النظام الحساس<input maxLength={250} value={scope.system_reference??""} onChange={e=>updateScope({system_reference:e.target.value})}/></label>}
          {scope.cloud&&<label>موقع الاستضافة أو معالجة البيانات<input maxLength={250} value={scope.hosting_location??""} onChange={e=>updateScope({hosting_location:e.target.value})}/></label>}
          {scope.cloud&&scope.sensitive&&<label>نوع استضافة النظام الحساس · CSCC-2:2026<select value={scope.sensitive_hosting_type??""} onChange={e=>updateScope({sensitive_hosting_type:e.target.value||undefined})}><option value="">اختر النوع</option><option value="entity_dc">مركز بيانات خاص بالجهة</option><option value="nic">مركز المعلومات الوطني</option><option value="sovereign">سحابة سيادية</option><option value="other">غير ذلك · يلزم معالجة الفجوة</option></select></label>}
          {scope.subcontractors&&<label className={ui.wide}>المتعاقدون الفرعيون ونطاقهم<textarea rows={2} maxLength={450} value={scope.subcontractor_details??""} onChange={e=>updateScope({subcontractor_details:e.target.value})}/></label>}
        </div>
      </section>
      <section className={s.fieldset} aria-label="التقييم الكامن"><h3>2. التقييم الكامن</h3>
        <div className={ui.fields}>
          <Area label="سيناريو الخطر والسبب والأثر" name="scenario" value={initial?.scenario}/>
          <Select label="الاحتمالية الكامنة" name="il" options={likelihoodValues} value={initial?.inherent_likelihood} empty="غير مقيّمة"/>
          {ciaSelect(cia,setCia,"تحليل الأثر الكامن CIA")}<input type="hidden" name="ii" value={ciaScore(cia)??""}/>
          <output aria-live="polite">درجة الخطر الكامن · {ratingLabel(product(ratings.il,String(ciaScore(cia)??"")))}</output>
          <Area label="مبرر تقدير الاحتمالية والأثر" name="ir" value={initial?.inherent_reason}/>
        </div>
      </section>
      <Group label="3. المتبقي المتوقع وبعد التحقق">
        <p className={ui.wide}>سجّل المتوقع عند التخطيط. سجّل المتحقق فقط بعد مراجعة دليل الضوابط ونتيجتها.</p>
        <Select label="الاحتمالية المتوقعة" name="el" options={likelihoodValues} value={initial?.expected_likelihood} empty="غير مقيّمة"/>
        <Select label="الأثر المتوقع" name="ei" options={impactValues} value={initial?.expected_impact} empty="غير مقيّم"/>
        <Area label="أساس التقدير المتوقع" name="er" value={initial?.expected_reason}/>
        <Select label="الاحتمالية بعد التحقق" name="vl" options={likelihoodValues} value={initial?.verified_likelihood} empty="غير مقيّمة"/>
        {ciaSelect(resCia,setResCia,"تحليل الأثر بعد التحقق CIA")}<input type="hidden" name="vi" value={ciaScore(resCia)??""}/>
        <output aria-live="polite">درجة الخطر المتبقي · {ratingLabel(product(ratings.vl,String(ciaScore(resCia)??"")))}</output>
        <Input label="مرجع التحقق من الضوابط" name="vr" value={initial?.verified_reference}/>
        <Area label="نتيجة التحقق من الضوابط" name="vb" value={initial?.verified_reason}/>
      </Group>
      {extended&&<ServiceReviewFields value={review} change={setReview} risks={riskChoices} riskError={riskChoicesError}/>}
      <p className={ui.note}>احفظ المسودة لإضافة الأدلة وإجراءات المعالجة من تفاصيل التقييم. يمكن للمراجع التحقق من الأدلة قبل توثيق القرار.</p>
    </fieldset>
    {error&&<p className={ui.danger} role="alert">{error}</p>}
    <div className={ui.formActions}>
      <button className={initial&&isV2(initial)?ui.secondary:ui.primary} type="submit" value="draft" disabled={busy}>حفظ مسودة</button>
      {initial&&isV2(initial)&&<button className={ui.primary} type="submit" value="review" disabled={busy}>إرسال للمراجعة</button>}
      <button className={ui.secondary} type="button" disabled={busy} onClick={close}>إلغاء</button>
    </div>
  </form>;
}

function DecisionEditor({a,blocked,close,busy,error,save}:{
  a:Assessment;blocked:number;close:()=>void;busy:boolean;error:string;save:(f:FormData)=>void;
}){
  const [decision,setDecision]=useState("");
  const today=riyadhIsoDate();
  const remaining=actions(a).filter(t=>t.state!=="closed");
  const acceptable=!blocked&&(!a.scope.cloud||!a.scope.sensitive||["entity_dc","nic","sovereign"].includes(a.scope.sensitive_hosting_type??""));
  const extended=a.scope.service_review;
  const readyForApproval=!extended||(extended.criteria.every(c=>c.state==="met"||c.state==="na")&&extended.risks.every(r=>product(r.residualLikelihood,r.residualImpact)!==null));
  return <Editor submit={save} close={close} busy={busy} error={error} label="توثيق القرار">
    {a.scope.cloud&&a.scope.sensitive&&!["entity_dc","nic","sovereign"].includes(a.scope.sensitive_hosting_type??"")&&<p className={s.blocker}>استضافة النظام الحساس لا تحقق الخيارات المحددة في CSCC-2:2026. لا يمكن اعتمادها.</p>}
    {blocked>0&&<p className={s.blocker} role="status">{blocked} من المتطلبات المنطبقة بلا تحقق موثق. أعد التقييم للتعديل أو سجّل عدم الاعتماد.</p>}
    {!readyForApproval&&<p className={s.blocker}>تحتاج الموافقة الكاملة إلى استيفاء المعايير المنطبقة وتقييم المتبقي لكل خطر.</p>}
    {!!remaining.length&&<p className={ui.note}>{remaining.length} إجراء معالجة مفتوح. تُربط الإجراءات تلقائيًا بالقرار المشروط.</p>}
    <div className={ui.fields}>
      <label>القرار<select name="decision" value={decision} onChange={e=>setDecision(e.target.value)} required>
        <option value="">اختر القرار</option>
        <option value="approved" disabled={!acceptable||!readyForApproval||a.verified_score===null||remaining.length>0}>معتمد</option>
        <option value="conditional" disabled={!acceptable||!remaining.length||(a.verified_score===null&&a.expected_score===null)}>اعتماد مشروط</option>
        <option value="rejected">غير معتمد</option>
      </select></label>
      <Input label="اسم صاحب الصلاحية أو اللجنة" name="authority" required maxLength={200}/>
      <Input label="مرجع الاعتماد أو القرار" name="reference" required/>
      {decision&&decision!=="rejected"&&<Input label="موعد المراجعة القادمة" name="review" type="date" min={today} required/>}
      <Area label="مبرر القرار" name="reason" required/>
    </div>
  </Editor>;
}

