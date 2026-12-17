"use client";

import ReviewTrail from "./ReviewTrail";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, Suspense, useEffect, useState } from "react";
import { AssuranceSection, RiskAssurance } from "@/components/Assurance";
import { Area, Badge, DateCell, Drawer, Editor, Entry, Facts, Group, Input, RegisterScreen, Select, assetOptions, errorMessage, nullable, number, optionsFrom, opts, str, ui, useRegister, type RecordRow } from "@/components/registers/RegisterUI";
import { supabase } from "@/lib/supabase";
import { riyadhIsoDate, formatRiyadhDate } from "@/lib/dates";
import { isRiskTreatmentOverdue, riskNeedsAction } from "@/lib/operations-followup";
import { NFCRM_RISK, riskLevel, recordId } from "@/lib/register-methods";
import { downloadRiskRegister } from "@/lib/risk-register-export";
import { hasFreshResidual, registerRiskLevel, riskLevelKey, riskMethodLabel, riskOverrideLabels, riskScopes, riskTreatments, type RiskStage } from "@/lib/risk-register";
import style from "./risk.module.css";
import RiskSteps from "./RiskSteps";
import RiskWorkspaceNav,{type WorkspaceView} from "./RiskWorkspaceNav";
import RiskMethodology from "./RiskMethodology";
import ThirdPartyRegister from "@/app/third-parties/ThirdPartyRegister";
import { useExternalPortfolio } from "./useExternalPortfolio";
import { assessmentRiskIds } from "@/lib/tprm-portfolio";
import { CIAFields, readCIA, ciaText, SourceFields, ReviewFields, RiskActions, useRiskSources, type RiskAction, type RiskGovernance } from "./GovernanceFields";
import Dashboard, { assessmentTriggers, mandatoryTrigger, department, outsideAppetite, currentStage, dashboardLabel, matchesDashboard, type DashboardRisk, type Appetite, type TrendPoint } from "./Dashboard";

type Risk = RecordRow & DashboardRisk & RiskGovernance & {asset_id:number|null};
type Action = "edit"|"measure"|"treatment"|"accept"|"close"|"reopen"|"metadata"|"request";
type Mode = "details"|"matrix"|"override"|"appetite"|"delete"|"trash"|Action;
type DeletedRisk={id:number;risk_code:string;risk_title:string;deleted_at:string;deletion_reason:string};
const states:Record<string,string>={open:"مفتوح",treatment_in_progress:"قيد المعالجة",accepted:"مقبول",closed:"مغلق"};
const title=(r:Risk)=>r.risk_title||r.risk_description.slice(0,86)+(r.risk_description.length>86?"…":"");
const headings:Record<Mode,string>={details:"",edit:"تعديل بيانات الخطر",measure:"تقييم الخطر",treatment:"خطة المعالجة",accept:"توثيق قرار القبول",close:"إغلاق الخطر",reopen:"إعادة فتح الخطر",matrix:"تحليل المخاطر",override:"مراجعة التصنيف الكامن", metadata:"تصنيف السجل ومصدر التقييم", appetite:"توثيق مستوى قبول المخاطر",delete:"حذف سجل الخطر",trash:"السجلات المحذوفة",request:"رفع طلب قبول الخطر"};
const tones:Record<string,string>={"منخفض جدًا":"veryLow","منخفض":"low","متوسط":"medium","مرتفع":"high","كارثي":"critical","حرج":"critical"};
const thresholds=["منخفض جدًا","منخفض","متوسط","مرتفع","كارثي"];
const needs=(r:Risk)=>r.inherent_score===null&&riskNeedsAction(r);
const state=(r:Risk)=>r.risk_method!==NFCRM_RISK&&riskNeedsAction(r)?"بانتظار إعادة التقييم":needs(r)?"بانتظار التقييم الكامن":states[r.risk_status]??r.risk_status;
const keyTone=(level:string)=>tones[level]??"none";
const r_legacy=(r:Risk)=>r.risk_method!==NFCRM_RISK;
function Level({row,stage}:{row:Risk;stage:RiskStage}){
  const assessment=currentStage(row,stage);
  if(!assessment)return <span className={style.tag+" "+style.none}>{stage==="residual"?"بانتظار التقييم أو التحقق":"غير مقيّم"}</span>;
  return <span className={style.tag+" "+style[keyTone(assessment.level)]}>
    {r_legacy(row)&&"سابق · "}{assessment.level}{assessment.score!==null&&<bdi>{assessment.score}/25</bdi>}
  </span>;
}
const due=(r:Risk)=>r.risk_status==="accepted"?r.decision_review_date:r.risk_status==="closed"?null:r.action_due_date;
const hasTreatment=(r:Risk)=>Boolean(r.treatment_type&&r.treatment_description?.trim()&&r.treatment_owner?.trim());
const closeCandidate=(r:Risk)=>r.risk_status==="treatment_in_progress"&&r.risk_method===NFCRM_RISK&&r.residual_score!==null&&hasFreshResidual(r);
const canClose=(r:Risk,appetite:Appetite|null)=>closeCandidate(r)&&!!appetite?.approval_authority&&!outsideAppetite(r,appetite);
const canAccept=(r:Risk)=>r.risk_method===NFCRM_RISK&&r.treatment_type==="accept"&&r.residual_score!==null&&hasFreshResidual(r);
function nextAction(r:Risk,appetite:Appetite|null):{mode:Action|"details";label:string;stage?:RiskStage}|null{
  if(r.risk_status==="accepted"||r.risk_status==="closed")return null;
  if(r.risk_method!==NFCRM_RISK||r.inherent_score===null)return {mode:"measure",label:"تقييم الخطر الكامن",stage:"inherent"};
  if(!hasTreatment(r))return {mode:"treatment",label:"أضف خطة المعالجة"};
  if(!hasFreshResidual(r))return {mode:"measure",label:"سجّل المتبقي بعد التحقق",stage:"residual"};
  if(canAccept(r))return r.decision_requested_at?{mode:"accept",label:"وثّق قرار صاحب الصلاحية"}:{mode:"request",label:"ارفع طلب قبول الخطر"};
  if(closeCandidate(r))return canClose(r,appetite)?{mode:"close",label:"راجع قرار الإغلاق"}:{mode:"details",label:appetite?"معالجة إضافية أو قرار موثّق":"بانتظار اعتماد مستوى القبول"};
  return {mode:"measure",label:"تحديث الخطر المتبقي",stage:"residual"};
}
type RowAction={label:string;owner:string|null;mode:Mode;stage?:RiskStage};
function rowAction(r:Risk,appetite:Appetite|null):RowAction{
  if(r.risk_status==="closed")return {label:"مغلق",owner:null,mode:"details"};
  if(r.risk_status==="accepted")return {label:"مراجعة قرار القبول",owner:r.risk_owner,mode:"details"};
  const step=nextAction(r,appetite);
  if(!step)return {label:"عرض تفاصيل الخطر",owner:r.risk_owner,mode:"details"};
  const owner=step.mode==="accept"?"صاحب صلاحية القبول":step.stage==="residual"?r.treatment_owner:r.risk_owner;
  return {...step,owner};
}
export default function RisksPage(){
  return <Suspense fallback={<p role="status">جارٍ تحميل سجل المخاطر…</p>}><RiskWorkspace/></Suspense>;
}
function RiskWorkspace(){
  const params=useSearchParams();
  const requested=params.get("view"),serviceId=recordId(params.get("service")),filter=params.get("filter")??"";
  const view:WorkspaceView=requested==="third-parties"||requested==="methodology"||requested==="register"?requested:
    params.has("risk")||params.has("asset")||params.has("saved")||params.has("service")||params.has("filter")?"register":"overview";
  return view==="third-parties"?<ThirdPartyRegister key={`${serviceId}|${filter}`} serviceId={serviceId} filter={filter}/>:<RiskRegister key={view} view={view}/>;
}
function RiskRegister({view}:{view:WorkspaceView}){
  const params=useSearchParams();
  const router=useRouter();
  const savedId=recordId(params.get("saved"));
  const continuePlan=params.get("next")==="treatment" && savedId!==null;
  const riskId=recordId(params.get("risk")),assetId=recordId(params.get("asset")),focus=params.get("filter");
  const register=useRegister<Risk>("cyber_risks");
  const sources=useRiskSources(!!register.role&&!register.error);
  const [actions,setActions]=useState<RiskAction[]>([]),[actionError,setActionError]=useState(false);
  const [selection,setSelection]=useState<number|null>(continuePlan?savedId:null);
  const [requestedMode,setMode]=useState<Mode|null>(continuePlan?"treatment":null);
  const [stage,setStage]=useState<RiskStage>("inherent");
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const now=riyadhIsoDate();
  const serviceId=recordId(params.get("service"));
  const canViewExternal=["admin","cyber_director"].includes(register.role);
  const external=useExternalPortfolio(canViewExternal&&!register.error&&(view==="overview"||!!serviceId||view==="register"),now,register.rows);
  const relatedService=external.services.find(s=>s.id===serviceId);
  const relatedIds=new Set(relatedService?assessmentRiskIds(relatedService):[]);
  const [appetite,setAppetite]=useState<Appetite|null>(null);
  const [appetiteState,setAppetiteState]=useState<"loading"|"ready"|"error">("loading");
  const [trend,setTrend]=useState<TrendPoint[]>([]);
  const [trendError,setTrendError]=useState(false);
  const [trash,setTrash]=useState<DeletedRisk[]>([]);
  const [trashLoading,setTrashLoading]=useState(false);
  const [trashPage,setTrashPage]=useState(0);
  const trashLimit=25;
  useEffect(()=>{
    if(!register.role||register.loading||register.error)return;
    let live=true;
    async function loadGovernance(){
      const [policy,history,actionRows]=await Promise.all([
        supabase.from("cyber_risk_appetite").select("id,max_score,approval_reference,approved_on,approval_authority").order("id",{ascending:false}).limit(1).maybeSingle(),
        supabase.rpc("cyber_risk_dashboard_trend",{p_risk_id:riskId,p_asset_id:assetId}),
        supabase.from("cyber_risk_actions").select("*",{count:"exact"}).order("id").limit(1000)
      ]);
      if(!live)return;
      setAppetite(policy.error?null:policy.data as Appetite|null);setAppetiteState(policy.error?"error":"ready");
      setActions((actionRows.data??[]) as RiskAction[]);setActionError(!!actionRows.error||(actionRows.count??0)>(actionRows.data?.length??0));
      setTrend(history.error?[]:(history.data??[]) as TrendPoint[]);setTrendError(!!history.error);
    }
    void loadGovernance().catch(()=>{if(live){setAppetite(null);setAppetiteState("error");setTrendError(true);setActionError(true);}});
    return ()=>{live=false;};
  },[register.role,register.loading,register.error,register.rows,riskId,assetId]);
  async function saveAppetite(data:FormData){
    if(register.role!=="admin")return;
    const max=number(data,"max_score"),reference=str(data,"reference"),date=str(data,"approved_on"),authority=str(data,"approval_authority");
    if(!max||!reference||!date||!authority){setError("حدد المستوى المعتمد ومرجع الاعتماد وتاريخه.");return;}
    setBusy(true);setError("");
    try{
      const {data:record,error:writeError}=await supabase.from("cyber_risk_appetite").insert({max_score:max,approval_reference:reference,approved_on:date,approval_authority:authority}).select("id,max_score,approval_reference,approved_on,approval_authority").single();
      if(writeError)throw writeError;
      setAppetite(record as Appetite);setAppetiteState("ready");dismiss();setNotice("تم توثيق مستوى قبول المخاطر المعتمد.");
    }catch{setError("تعذّر تسجيل الاعتماد. تحقق من الصلاحية والمرجع والتاريخ.");}finally{setBusy(false);}
  }
  const overdue=(r:Risk)=>isRiskTreatmentOverdue(r,now);
  const rows=register.rows.filter(r=>(!riskId||r.id===riskId)&&(!assetId||r.asset_id===assetId)&&(!serviceId||r.source_service_id===serviceId||relatedIds.has(r.id)&&r.is_test===relatedService?.is_test)).sort((a,b)=>
    Number(overdue(b))-Number(overdue(a))|| (registerRiskLevel(b).score??0)-(registerRiskLevel(a).score??0)||a.id-b.id);
  const chosen=register.rows.find(r=>r.id===selection);
  const mode = requestedMode==="treatment" && chosen && (!register.manage || chosen.risk_status==="closed" || chosen.risk_status==="accepted" || !chosen.inherent_score || chosen.risk_method!==NFCRM_RISK) ? "details" : requestedMode;
  const savedRow = savedId ? register.rows.find(r=>r.id===savedId) : null;
  const asset=(id:number|null)=>register.assets.find(a=>a.id===id);
  const start=(next:Mode,id=selection,assessment:RiskStage="inherent")=>{setMode(next);setSelection(id);setStage(assessment);setError("");};
  const dismiss=()=>{setMode(null);setSelection(null);setError("");};
  const allowAccept=register.role==="admin";
  const chosenServices=chosen?external.services.filter(s=>s.is_test===chosen.is_test&&(s.id===chosen.source_service_id||assessmentRiskIds(s).includes(chosen.id))):[];
  const chosenActions=actions.filter(a=>a.risk_id===chosen?.id);
  function deletionError(reason:unknown){
    const message=reason&&typeof reason==="object"&&"message" in reason?String(reason.message):"";
    if(message.includes("risk_delete_linked"))return "لا يمكن حذف خطر مرتبط بتقييم أو ضوابط أو مشاريع أو نتائج تدقيق. راجع الارتباطات أولًا.";
    if(message.includes("risk_delete_conflict"))return "تغيّر السجل منذ فتحه. حدّث القائمة وحاول مرة أخرى.";
    if(message.includes("risk_delete_confirmation"))return "تحقق من رمز الخطر وسبب الحذف (٣–٥٠٠ حرف).";
    if(message.includes("risk_delete_forbidden"))return "الحذف والاستعادة متاحان فقط لمدير المنصة.";
    return "تعذّرت العملية. أعد المحاولة أو راجع صلاحياتك.";
  }
  async function loadTrash(page=0){
    if(!allowAccept)return;
    setTrashLoading(true);setError("");
    try{
      const {data,error:failure}=await supabase.rpc("list_deleted_cyber_risks").range(page*trashLimit,(page+1)*trashLimit-1);
      if(failure)throw failure;
      setTrash((data??[]) as DeletedRisk[]);setTrashPage(page);
    }catch(reason){setError(deletionError(reason));}finally{setTrashLoading(false);}
  }
  async function deleteRisk(data:FormData){
    if(!allowAccept||!chosen)return;
    const code=str(data,"confirm_code"),reason=str(data,"delete_reason");
    if(code!==chosen.risk_code||reason.length<3||reason.length>500){setError("اكتب رمز الخطر الصحيح وسبب الحذف (٣–٥٠٠ حرف).");return;}
    setBusy(true);setError("");
    try{
      const {error:failure}=await supabase.rpc("archive_cyber_risk",{p_id:chosen.id,p_updated_at:chosen.updated_at,p_code:code,p_reason:reason});
      if(failure)throw failure;
      dismiss();setNotice("نُقل الخطر إلى السجلات المحذوفة. يمكن لمدير المنصة استعادته.");register.reload();
      if(riskId)router.replace("/risks");
    }catch(reason){setError(deletionError(reason));}finally{setBusy(false);}
  }
  async function restoreRisk(row:DeletedRisk){
    if(!allowAccept||busy)return;
    setBusy(true);setError("");
    try{
      const {error:failure}=await supabase.rpc("restore_cyber_risk",{p_id:row.id,p_deleted_at:row.deleted_at});
      if(failure)throw failure;
      setNotice("تمت استعادة الخطر إلى السجل.");await loadTrash(0);register.reload();
    }catch(reason){setError(deletionError(reason));}finally{setBusy(false);}
  }
  const locked=chosen?.risk_status==="accepted"||chosen?.risk_status==="closed";
  const suggested=chosen?nextAction(chosen,appetite):null;
  const proposed=suggested?.mode==="details"||suggested?.mode==="accept"&&!allowAccept?null:suggested;
  const refs=assetOptions(register.assets);
  async function save(data:FormData){
    if(!mode||mode==="matrix"||mode==="details"||mode==="appetite"||mode==="delete"||mode==="trash"||!chosen)return;
    const payload:Record<string,unknown>={};
    if(mode==="edit"){
      Object.assign(payload,{asset_scope_note:nullable(data,"asset_scope_note"),risk_title:str(data,"title"),risk_scope:str(data,"scope"),risk_owner:str(data,"owner"),risk_description:str(data,"description"),identification_date:str(data,"identified"),notes:nullable(data,"notes")});
      if(!register.assetError)payload.asset_id=number(data,"asset");
    }
    if(mode==="metadata"){
      const trigger=nullable(data,"assessment_trigger"),reference=nullable(data,"trigger_reference");
      const project=number(data,"source_project_id"),service=number(data,"source_service_id");
      if(mandatoryTrigger(trigger)&&!reference&&!project&&!service){setError("أدخل مرجع المشروع أو التغيير أو الخدمة المرتبطة بالتقييم.");return;}
      Object.assign(payload,{sensitive_system:data.has("sensitive"),responsible_department:nullable(data,"responsible_department"),assessment_trigger:trigger,trigger_reference:reference,source_project_id:project,source_service_id:service,next_review_date:nullable(data,"next_review_date"),review_basis:nullable(data,"review_basis")});
      if(allowAccept)payload.is_test=data.get("is_test")==="test";
    }
    if(mode==="override"){
      Object.assign(payload,{inherent_override:nullable(data,"override"),inherent_override_reason:nullable(data,"basis")});
      if(payload.inherent_override&&!payload.inherent_override_reason){setError("أدخل مبرر مراجعة التصنيف.");return;}
    }
    if(mode==="measure"&&chosen){
      const likelihood=number(data,"likelihood"),impact=number(data,"impact"),cia=readCIA(data),basis=str(data,"likelihood_basis");
      if(!cia||!basis||!likelihood||!impact){setError("أكمل تحليل CIA ومبرر الاحتمالية.");return;}
      if(stage==="residual"){
        if(likelihood*impact>0&&likelihood*impact<Math.max(chosen.inherent_score||0,chosen.residual_score||0)&&allowAccept&&!chosenActions.some(a=>a.state==="verified"&&a.submitted_actor&&a.verified_by&&a.verified_by!==a.submitted_actor)){setError("قبل تخفيض الدرجة، أضف إجراء معالجة بدليل وتحقق مستقل من الفعالية.");return;}
        if(actionError||chosenActions.some(a=>a.state!=="verified")){setError("أكمل التحقق من جميع إجراءات المعالجة أولًا.");return;}
        if(chosen.risk_method!==NFCRM_RISK||!chosen.inherent_score||!hasTreatment(chosen)){setError("سجّل الخطر الكامن وخطة المعالجة ومسؤولها أولًا.");return;}
        Object.assign(payload,{residual_likelihood:likelihood,residual_impact:impact,residual_cia:cia,residual_likelihood_basis:basis,residual_risk_description:str(data,"analysis"),treatment_result:str(data,"outcome"),last_assessment_date:now,residual_verified_at:new Date().toISOString()});
      }else{
        const cause=str(data,"cause"), threat=str(data,"threat"), analysis=str(data,"analysis");
        const baselineChanged=chosen.risk_method!==NFCRM_RISK || chosen.inherent_likelihood!==likelihood ||
          chosen.inherent_impact!==impact || chosen.risk_analysis!==analysis || chosen.risk_cause!==cause || chosen.threat!==threat || JSON.stringify(chosen.inherent_cia)!==JSON.stringify(cia)||chosen.likelihood_basis!==basis||chosen.vulnerability_reference!==nullable(data,"vulnerability_reference")||chosen.existing_controls!==nullable(data,"existing_controls");
        if(!baselineChanged&&!(chosen.sensitive_system&&chosen.assessment_date!==now)){start("details",chosen.id);return;}
        Object.assign(payload,{risk_method:NFCRM_RISK,inherent_cia:cia,likelihood_basis:basis,vulnerability_reference:nullable(data,"vulnerability_reference"),existing_controls:nullable(data,"existing_controls"),risk_cause:cause,threat,risk_analysis:analysis,inherent_likelihood:likelihood,inherent_impact:impact,assessment_date:now,
            residual_likelihood:null,residual_impact:null,residual_risk_description:null,treatment_result:null,inherent_override:null,inherent_override_reason:null});
        payload.last_assessment_date=now;
      }
    }
    if(mode==="treatment"&&chosen){
      const treatment=str(data,"treatment");
      if(treatment!==chosen.treatment_type || str(data,"plan")!==chosen.treatment_description){
        Object.assign(payload,{residual_likelihood:null,residual_impact:null,residual_risk_description:null,treatment_result:null});
      }
      Object.assign(payload,{treatment_type:treatment,treatment_description:str(data,"plan"),treatment_owner:str(data,"assignee"),action_due_date:str(data,"due"),next_steps:nullable(data,"next"),risk_status:treatment==="accept"?"open":"treatment_in_progress"});
    }
    if((mode==="request"||mode==="accept")&&!chosen.is_test&&(!appetite?.approval_authority||outsideAppetite(chosen,appetite))){setError("يتطلب القرار حد تقبّل معتمدًا ودرجة ضمن الحد. صعّد التجاوز للمراجعة.");return;}
    if(mode==="request")Object.assign(payload,{decision_requested_at:new Date().toISOString(),decision_request_note:str(data,"request_note")});
    if(mode==="accept"){if(!chosen.decision_requested_at||(!chosen.is_test&&!appetite?.approval_authority)){setError("ارفع طلب القبول ووثّق مستوى القبول المعتمد أولًا.");return;}Object.assign(payload,{risk_status:"accepted",decision_reference:str(data,"reference"),decision_reason:str(data,"reason"),decision_review_date:str(data,"review"),decision_authority:str(data,"authority"),decision_approved_on:str(data,"approved_on")});}
    if(mode==="close"){
      if(!canClose(chosen,appetite)){setError(appetite?"الخطر المتبقي يتجاوز المستوى المعتمد؛ يلزم معالجة إضافية أو قرار قبول موثّق.":"وثّق المستوى المقبول المعتمد قبل الإغلاق.");return;}
      Object.assign(payload,{risk_status:"closed",decision_reason:str(data,"reason")});
    }
    if(mode==="reopen")Object.assign(payload,{risk_status:"open",decision_reason:str(data,"reason")});
    setBusy(true);setError("");
    try{const next=await register.save(payload,chosen);start("details",next.id);setNotice("تم حفظ الخطر.");}
    catch(e){const msg=e&&typeof e==="object"&&"message" in e?String(e.message):"";
      setError(msg.includes("risk_limit_review")?"راجع حد التقبل المعتمد وصعّد التجاوز لصاحب الصلاحية.":msg.includes("risk_independent_review")?"يلزم موثّق مستقل عن مقدم الطلب وقرار ساري بعد تقديم الطلب.":msg.includes("risk_effectiveness_required")?"يلزم تحقق مستقل من فعالية الإجراء قبل تخفيض التقييم.":msg.includes("risk_actions_pending")?"أكمل التحقق من إجراءات المعالجة أولًا.":msg.includes("risk_approval_authority")?"أكمل طلب القبول واسم صاحب الصلاحية وتاريخ الاعتماد.":msg.includes("risk_appetite_missing")?"لم يُسجّل مستوى قبول معتمد بعد.":msg.includes("risk_appetite_exceeded")?"الخطر المتبقي خارج المستوى المعتمد. يلزم معالجة إضافية أو توثيق القبول.":errorMessage(e));}finally{setBusy(false);}
  }
  const exportRows=(r:Risk[],scope:string)=>downloadRiskRegister(`CGP-Risk-${now}.xlsx`,r,scope,now,actionError?[]:actions);
  return <RegisterScreen key={`${view}|${riskId??""}|${assetId??""}|${serviceId??""}|${focus??""}|${savedRow?.is_test||!!((riskId||serviceId)&&rows[0]?.is_test)||!!relatedService?.is_test}`} title={view==="overview"?"إدارة المخاطر السيبرانية":view==="methodology"?"منهجية إدارة المخاطر":"سجل المخاطر الموحد"} contentOnly={view==="methodology"&&!register.error&&!register.loading}
    rows={rows} defaultScope={r=>!r.is_test} initialAlternateScope={!!(savedRow?.is_test||(riskId||serviceId)&&rows[0]?.is_test||relatedService?.is_test)} defaultScopeLabel="المخاطر الفعلية" alternateScopeLabel="بيانات الاختبار" loading={register.loading} error={register.error} reload={register.reload} notice={notice || (savedRow ? `تم حفظ الخطر ${savedRow.risk_code}.` : "")}
    dashboard={view==="overview"?{match:(r,k)=>matchesDashboard(r,k,now,appetite),label:dashboardLabel,render:(list,key,select)=>
      <Dashboard rows={list} day={now} selected={key} select={value=>{select(value)}} open={id=>start("details",id)}
        manage={register.manage} accept={allowAccept} recordAcceptance={id=>start("accept",id)}
        appetite={appetite} appetiteLoading={appetiteState==="loading"} appetiteError={appetiteState==="error"} configure={allowAccept?()=>start("appetite",null):undefined} trend={trend} trendError={trendError} sources={sources} actions={actions} actionError={actionError} external={canViewExternal?external:undefined}/>}:undefined}
    section="مركز إدارة المخاطر السيبرانية"
    initialQuick={focus==="critical"||focus==="overdue"||focus==="review"||focus==="external"?focus:"all"}
    add={view!=="methodology"&&register.manage?{label:"تسجيل خطر",run:()=>router.push(serviceId?`/risks/new?service=${serviceId}`:assetId?`/risks/new?asset=${assetId}`:"/risks/new")}:undefined}
    secondary={view!=="methodology"&&!register.loading&&!register.error&&<><button className={ui.secondary} onClick={()=>start("matrix",null)}>تحليل تفصيلي</button>{allowAccept&&<button className={ui.secondary} onClick={()=>{start("trash",null);void loadTrash(0)}}>السجلات المحذوفة</button>}</>}
    tools={filtered=><details className={style.export}><summary className={ui.secondary}>تصدير Excel</summary><div>
      <button className={ui.secondary} disabled={!filtered.length} onClick={()=>exportRows(filtered,"نتائج البحث والتصفية")}>نتائج البحث ({filtered.length})</button>
      <button className={ui.secondary} disabled={!register.rows.some(r=>!r.is_test)} onClick={()=>exportRows(register.rows.filter(r=>!r.is_test),"السجل الفعلي الكامل")}>السجل الفعلي ({register.rows.filter(r=>!r.is_test).length})</button>
      </div></details>}
    context={<><RiskWorkspaceNav active={view} showExternal={canViewExternal||register.loading}/>{view==="methodology"&&!register.loading&&!register.error&&<RiskMethodology appetite={appetite} state={appetiteState} configure={allowAccept?()=>start("appetite",null):undefined}/>}
       {(riskId||assetId||serviceId)&&<p className={ui.context}>{riskId?"الخطر المرتبط":serviceId?`مخاطر الخدمة · ${relatedService?.service??sources.services.find(s=>s.id===serviceId)?.service??serviceId}`:`مخاطر الأصل ${asset(assetId)?.name_ar??""}`} · <Link href="/risks?view=register">عرض السجل الكامل</Link>{serviceId&&<> · <Link href={`/risks?view=third-parties&service=${serviceId}`}>فتح تقييم الخدمة</Link></>}</p>}
       {serviceId&&canViewExternal&&external.state!=="ready"&&<p className={ui.note}>{external.state==="loading"?"جارٍ تحميل ارتباطات التقييم…":"لم تكتمل قراءة ارتباطات التقييم؛ تظهر المخاطر المرتبطة مباشرة فقط."}</p>}</>}
    followUp={[
      {key:"treatment-missing",label:"بانتظار خطة المعالجة",match:r=>!r.is_test&&riskNeedsAction(r)&&r.inherent_score!==null&&!hasTreatment(r)},
      {key:"overdue",label:"معالجات متأخرة",match:r=>!r.is_test&&overdue(r)},
      {key:"review",label:"مراجعات مستحقة",match:r=>!r.is_test&&r.risk_status!=="closed"&&(!!r.next_review_date&&r.next_review_date<=now||r.risk_status==="accepted"&&!!r.decision_review_date&&r.decision_review_date<=now)}
    ]}
    quick={[{key:"external",label:"مخاطر الأطراف الخارجية النشطة",match:r=>!r.is_test&&r.risk_status!=="closed"&&(r.assessment_trigger==="third_party"||!!r.source_service_id||external.services.some(s=>!s.is_test&&s.service_stage!=="ended"&&assessmentRiskIds(s).includes(r.id)))},{key:focus==="critical"?"critical":"priority",label:focus==="critical"?"حرجة ومفتوحة" :"مرتفع فأعلى · أحدث تقييم",match:r=>!r.is_test&&r.risk_method===NFCRM_RISK&&riskNeedsAction(r)&&(focus==="critical"?["كارثي","حرج"]:["مرتفع","كارثي","حرج"]).includes(riskLevelKey(r))},
      {key:"missing",label:"بانتظار التقييم الكامن",match:r=>!r.is_test&&needs(r)},{key:"reassessment",label:"تحتاج إعادة تقييم",match:r=>!r.is_test&&r.risk_method!==NFCRM_RISK&&riskNeedsAction(r)}]}
    filters={[{label:"الإدارة المسؤولة",options:optionsFrom(rows,department),value:department},{label:"مصدر التقييم",options:opts(assessmentTriggers),value:r=>r.assessment_trigger??""},{label:"الحالة",options:opts(states),value:r=>r.risk_status},{label:"نطاق الخطر",options:opts(riskScopes),value:r=>r.risk_scope},{label:"مالك الخطر",options:optionsFrom(rows,r=>r.risk_owner),value:r=>r.risk_owner},{label:"أحدث مستوى مسجّل",options:optionsFrom(rows,riskLevelKey),value:riskLevelKey}]}
    searchHint="عنوان الخطر أو رقمه أو إدارته" searchText={r=>[r.risk_title,r.risk_code,r.risk_description,r.risk_owner,department(r),r.trigger_reference,sources.services.find(s=>s.id===r.source_service_id)?.service,asset(r.asset_id)?.name_ar].join(" ")}
    columns={[
      {label:"الخطر",view:r=><><Entry title={title(r)} code={r.risk_code} open={()=>start("details",r.id)}/><small className={ui.small}>{state(r)} · {department(r)} · {r.risk_owner}</small>{r.is_test&&<Badge value="اختباري" tone="warn"/>}{r.risk_method!==NFCRM_RISK&&<Badge value="تقييم سابق" tone="warn"/>}{allowAccept&&<button type="button" className={style.deleteLink} onClick={()=>start("delete",r.id)} aria-label={"حذف الخطر "+title(r)}>حذف</button>}</>},
      {label:"الخطر الكامن",view:r=><Level row={r} stage="inherent"/>},
      {label:"المعالجة ومسؤولها",view:r=><><span className={style.compactPlan}>{r.treatment_description||"بانتظار خطة المعالجة"}</span><small className={ui.small}>{r.treatment_owner||"لم يُعيّن مسؤول"}</small>{actions.some(a=>a.risk_id===r.id)&&<small className={ui.small}>تحقق {actions.filter(a=>a.risk_id===r.id&&a.state==="verified").length}/{actions.filter(a=>a.risk_id===r.id).length} إجراءات</small>}</>},
      {label:"الخطر المتبقي",view:r=><Level row={r} stage="residual"/>},
      {label:"الإجراء التالي",view:r=>{
        const step=rowAction(r,appetite);
        if(r.risk_status==="closed")return "اكتملت المتابعة";
        return <><button type="button" className={ui.textButton} onClick={()=>start(register.manage&&(step.mode!=="accept"||allowAccept)?step.mode:"details",r.id,step.stage)}>{step.label}</button>{step.owner&&step.owner!==r.treatment_owner&&<small className={ui.small}>{step.owner}</small>}</>;
      }},
      {label:"الموعد",view:r=><><DateCell value={due(r)} late={overdue(r)||(r.risk_status==="accepted"&&!!r.decision_review_date&&r.decision_review_date<now)} label={r.risk_status==="accepted"?"مراجعة القبول":due(r)?"استحقاق المعالجة":undefined}/>{r.next_review_date&&<small className={ui.small}>المراجعة: {formatRiyadhDate(r.next_review_date)}{r.next_review_date<=now?" · مستحقة":""}</small>}</>},
    ]}>
    {mode==="appetite"&&allowAccept&&<Drawer title="توثيق مستوى قبول المخاطر" busy={busy} close={dismiss}>
      <p className={ui.note}>سجّل المستوى الذي اعتمده صاحب الصلاحية رسميًا. لا يوافق مدار نيابةً عنه؛ ويحفظ كل اعتماد جديد في السجل التاريخي.</p>
      <Editor submit={saveAppetite} busy={busy} close={dismiss} error={error} label="توثيق الاعتماد">
        <Select label="أعلى مستوى متبقٍ مقبول وفق NFCRM-1:2025" name="max_score" options={[[ "2","منخفض جدًا · 1–2"],["7","منخفض · 3–7"],["14","متوسط · 8–14"],["19","مرتفع · 15–19"],["25","كارثي · 20–25"]]} empty="اختر المستوى المعتمد" required/>
        <Input label="اسم أو صفة صاحب الصلاحية المعتمد" name="approval_authority" required maxLength={200}/><Input label="مرجع اعتماد صاحب الصلاحية" name="reference" required maxLength={300}/>
        <Input label="تاريخ الاعتماد" name="approved_on" type="date" max={now} required/>
      </Editor>
    </Drawer>}
    {mode==="delete"&&allowAccept&&chosen&&<Drawer title="حذف سجل الخطر" subtitle={chosen.risk_code} busy={busy} close={dismiss}>
      <p className={style.deleteNotice}>سيُنقل الخطر «{title(chosen)}» إلى السجلات المحذوفة ويُستبعد من اللوحة والتقارير. تبقى بياناته وتاريخه محفوظة ويمكن استعادته. لا يُستخدم الحذف بدل إغلاق خطر تمت معالجته.</p>
      <Editor submit={deleteRisk} busy={busy} close={()=>start("details",chosen.id)} error={error} label="حذف السجل">
        <Input label={"أعد كتابة رمز الخطر للتأكيد: "+chosen.risk_code} name="confirm_code" required maxLength={50}/>
        <Area label="سبب الحذف" name="delete_reason" required/>
      </Editor>
    </Drawer>}
    {mode==="trash"&&allowAccept&&<Drawer title="السجلات المحذوفة" busy={busy} close={dismiss}>
      <p className={ui.note}>السجلات المحذوفة محفوظة خارج سجل المخاطر الفعلي ويمكن استعادتها بصلاحية مدير المنصة.</p>
      {error&&<p className={ui.danger} role="alert">{error}</p>}
      {trashLoading?<p role="status">جارٍ تحميل السجلات المحذوفة…</p>:trash.length===0?<p>لا توجد سجلات محذوفة في هذه الصفحة.</p>:<div className={style.trashList}>{trash.map(r=><article key={r.id}>
        <div><strong>{r.risk_title}</strong><small><bdi>{r.risk_code}</bdi> · {formatRiyadhDate(r.deleted_at.slice(0,10))}</small><p>{r.deletion_reason}</p></div>
        <button className={ui.secondary} type="button" disabled={busy} onClick={()=>void restoreRisk(r)}>استعادة</button>
      </article>)}</div>}
      <div className={ui.actions}><button type="button" className={ui.secondary} disabled={trashLoading||busy||trashPage===0} onClick={()=>void loadTrash(trashPage-1)}>السابق</button><span>صفحة {trashPage+1}</span><button type="button" className={ui.secondary} disabled={trashLoading||busy||trash.length<trashLimit} onClick={()=>void loadTrash(trashPage+1)}>التالي</button></div>
    </Drawer>}
    {mode==="matrix"&&<Drawer title="تحليل المخاطر" close={dismiss}><Matrix rows={rows} open={id=>start("details",id)}/></Drawer>}
    {mode==="details"&&chosen&&<Drawer title={title(chosen)} subtitle={chosen.risk_code} close={dismiss}>
      <div className={style.topline}><Badge value={state(chosen)} tone={needs(chosen)?"warn":"neutral"}/><bdi>{riskMethodLabel(chosen.risk_method)}</bdi>{chosen.is_test&&<Badge value="اختباري · مستبعد من اللوحة" tone="warn"/>}</div>
      <p>{chosen.risk_description}</p>
      {closeCandidate(chosen)&&!canClose(chosen,appetite)&&<p className={ui.note}>{appetite?"المتبقي خارج المستوى المقبول؛ يلزم معالجة إضافية أو توثيق قرار قبول صاحب الصلاحية.":"الإغلاق متوقف حتى توثيق مستوى المخاطر المقبول المعتمد."}</p>}
      {outsideAppetite(chosen,appetite)&&chosen.risk_status==="accepted"&&<p className={ui.note}>قبول موثّق لخطر خارج المستوى المعتمد؛ راجع القرار في الموعد المحدد.</p>}
      {register.manage&&<div className={ui.actions}>
        {proposed&&<button className={ui.primary} onClick={()=>start(proposed.mode,chosen.id,proposed.stage)}>{proposed.label}</button>}{allowAccept&&<button type="button" className={style.deleteAction} onClick={()=>start("delete",chosen.id)}>حذف السجل</button>}
        <details className={style.export}><summary className={ui.secondary}>إجراءات أخرى</summary><div>
          <button className={ui.secondary} onClick={()=>start("metadata")}>تصنيف السجل ومصدر التقييم</button>
          {locked?<button className={ui.secondary} onClick={()=>start("reopen")}>إعادة فتح الخطر</button>:<>
            <button className={ui.secondary} onClick={()=>start("edit")}>تعديل البيانات</button>
            {(proposed?.mode!=="measure"||proposed.stage==="residual")&&<button className={ui.secondary} onClick={()=>start("measure")}>تقييم الخطر الكامن</button>}
            {chosen.risk_method===NFCRM_RISK&&!!chosen.inherent_score&&hasTreatment(chosen)&&proposed?.stage!=="residual"&&<button className={ui.secondary} onClick={()=>start("measure",chosen.id,"residual")}>تقييم الخطر المتبقي</button>}
            {chosen.risk_method===NFCRM_RISK&&chosen.inherent_score!==null&&proposed?.mode!=="treatment"&&<button className={ui.secondary} onClick={()=>start("treatment")}>خطة المعالجة</button>}
            {chosen.inherent_score!==null&&<button className={ui.secondary} onClick={()=>start("override")}>مراجعة التصنيف الكامن</button>}
            {allowAccept&&canAccept(chosen)&&chosen.decision_requested_at&&proposed?.mode!=="accept"&&<button className={ui.secondary} onClick={()=>start("accept")}>توثيق قرار القبول</button>}
            {canClose(chosen,appetite)&&proposed?.mode!=="close"&&<button className={ui.secondary} onClick={()=>start("close")}>إغلاق الخطر</button>}
          </>}
        </div></details>
      </div>}
      <div className={style.topline}><strong>مالك الخطر</strong><span>{chosen.risk_owner}</span><strong>الموعد القادم</strong><DateCell value={due(chosen)} late={overdue(chosen)}/></div>
      <Group label="١. الخطر الكامن" open><Facts entries={[
        ["درجة الخطر الكامن",<Level key="inherent" row={chosen} stage="inherent"/>],
        ["النطاق",riskScopes[chosen.risk_scope]],["الإدارة المسؤولة",department(chosen)],["مصدر التقييم",chosen.assessment_trigger?assessmentTriggers[chosen.assessment_trigger]:"غير محدد"],["مرجع التقييم",chosen.trigger_reference],["الأصل",asset(chosen.asset_id)?.name_ar??null],["نطاق التأثر",chosen.asset_scope_note],["المشروع المرتبط",sources.projects.find(p=>p.id===chosen.source_project_id)?.name_ar],["الخدمة المرتبطة",chosenServices.length?<span>{chosenServices.map(s=><Link key={s.id} href={`/risks?view=third-parties&service=${s.id}`}>{s.name} · {s.service} </Link>)}</span>:chosen.source_service_id?<Link href={`/risks?view=third-parties&service=${chosen.source_service_id}`}>{sources.services.find(p=>p.id===chosen.source_service_id)?.service??"فتح الخدمة"}</Link>:null],["مراجعة دورية قادمة",formatRiyadhDate(chosen.next_review_date??null)],["أساس المراجعة",chosen.review_basis],["تحليل CIA",ciaText(chosen.inherent_cia)],["مبرر الاحتمالية",chosen.likelihood_basis],["الثغرة / المرجع",chosen.vulnerability_reference],["الضوابط الحالية",chosen.existing_controls],
        ["تاريخ التحديد",formatRiyadhDate(chosen.identification_date)],["تاريخ تحليل الخطر",formatRiyadhDate(chosen.assessment_date)],
        ["السبب",chosen.risk_cause],["التهديد",chosen.threat],["التحليل والعواقب",chosen.risk_analysis],
        ["التصنيف المعدّل (ملاحظة موثقة)",chosen.inherent_override?riskOverrideLabels[chosen.inherent_override]:null],["مبرر مراجعة التصنيف",chosen.inherent_override_reason],
      ]}/></Group>
      <Group label="٢. المعالجة ومسؤولها" open><Facts entries={[
        ["نوع المعالجة",chosen.treatment_type?riskTreatments[chosen.treatment_type]:null],["مسؤول المعالجة",chosen.treatment_owner],
        ["الخطة",chosen.treatment_description],["تاريخ الاستحقاق",formatRiyadhDate(chosen.action_due_date)],["الخطوات التالية",chosen.next_steps],
      ]}/></Group>
      <ReviewTrail key={chosen.id} risk={chosen} day={now} manage={register.manage} admin={allowAccept} save={p=>register.save(p,chosen)}/>
      <RiskActions riskId={chosen.id} actions={chosenActions} manage={allowAccept&&!actionError} locked={!!locked} reload={register.reload} today={now}/>
      {actionError&&<p role="alert">تعذر تحميل جميع إجراءات المعالجة.</p>}
      <Group label="٣. الخطر المتبقي" open><Facts entries={[
        ["درجة الخطر المتبقي",<Level key="residual" row={chosen} stage="residual"/>],["نتيجة المعالجة أو مرجع التحقق",chosen.treatment_result],["وصف المتبقي",chosen.residual_risk_description],
        ["تحليل CIA",ciaText(chosen.residual_cia)],["مبرر الاحتمالية",chosen.residual_likelihood_basis],["طلب القبول",chosen.decision_requested_at?"مرفوع · "+(chosen.decision_request_note??""):null],["صاحب الصلاحية",chosen.decision_authority],["تاريخ القرار",formatRiyadhDate(chosen.decision_approved_on??null)],["آخر تقييم",formatRiyadhDate(chosen.last_assessment_date)],["مرجع القرار",chosen.decision_reference],
        ["مبرر القرار",chosen.decision_reason],["مراجعة القبول",formatRiyadhDate(chosen.decision_review_date)],["الملاحظات",chosen.notes],
      ]}/></Group>
      <AssuranceSection label="الضوابط المطبّقة ومعالجات المشاريع">
        <RiskAssurance riskId={chosen.id} nfcrm={chosen.risk_method===NFCRM_RISK} reviewEnabled={!locked&&!!chosen.inherent_score&&hasTreatment(chosen)} onReviewed={register.reload}/>
      </AssuranceSection>
    </Drawer>}
    {mode&&mode!=="matrix"&&mode!=="details"&&mode!=="appetite"&&mode!=="delete"&&mode!=="trash"&&chosen&&<Drawer title={mode==="measure"?(stage==="residual"?"تقييم الخطر المتبقي":"تقييم الخطر الكامن"):headings[mode]} subtitle={chosen?.risk_code} busy={busy} close={dismiss}>
      {(mode==="treatment" || mode==="measure") && <RiskSteps active={mode==="treatment" ? 2 : stage==="residual" ? 3 : 1}/>}
      <Editor submit={save} busy={busy} close={()=>start("details",chosen.id)} error={error} label="حفظ التحديث">
        {mode==="edit"&&<div className={ui.fields}>
          <Input label="عنوان الخطر" name="title" value={chosen?title(chosen):null} required maxLength={200}/>
          <Select label="نطاق الخطر" name="scope" value={chosen?.risk_scope} options={opts(riskScopes)} empty="اختر النطاق" required/>
          <Input label="مالك الخطر" name="owner" value={chosen?.risk_owner} required maxLength={200}/>
          <Input label="تاريخ تحديد الخطر" name="identified" type="date" value={chosen?.identification_date??now} max={now} required/>
          {register.assetError?<p className={ui.note}>تعذر تحميل الأصول. يمكنك الحفظ دون تغيير الربط.</p>:<Select label="الأصل المرتبط" name="asset" options={refs} value={chosen?.asset_id??assetId} empty="بدون ربط"/>}
          <Input label="نطاق التأثر عند عدم تسجيل الأصل" name="asset_scope_note" value={chosen.asset_scope_note}/><Area label="وصف السيناريو وآثاره" name="description" value={chosen?.risk_description} required/>
          <Area label="ملاحظات" name="notes" value={chosen?.notes}/>
        </div>}
        {mode==="metadata"&&<div className={ui.fields}>
          <Input label="الإدارة المسؤولة عن الخطر" name="responsible_department" value={chosen.responsible_department} maxLength={200}/>
          <SourceFields sources={sources} trigger={chosen.assessment_trigger} projectId={chosen.source_project_id} serviceId={chosen.source_service_id} test={chosen.is_test} reference={chosen.trigger_reference}/><ReviewFields risk={chosen} today={now}/>
          <label><input type="checkbox" name="sensitive" defaultChecked={chosen.sensitive_system}/> نظام حساس ضمن نطاق CSCC</label>
          {allowAccept&&<Select label="نوع السجل" name="is_test" value={chosen.is_test?"test":"live"} options={[["live","فعلي"],["test","اختباري · مستبعد من اللوحة"]]}/>}
          <p className={ui.note}>يلزم توثيق المرجع عند تقييم مشروع تقني أو تغيير جوهري أو خدمة طرف خارجي أو منتج أو خدمة جديدة (ECC 1-5-3).</p>
        </div>}
        {mode==="measure"&&chosen&&<RiskMeasure risk={chosen} stage={stage}/>}
        {mode==="override"&&chosen&&<div className={ui.fields}>
          <p className={ui.wide}>يبقى الحساب الأصلي ثابتًا. يُحفظ رأي مالك الخطر ومبرره بشكل منفصل عن قبول الخطر.</p>
          <Select label="التصنيف الذي يراه المالك" name="override" value={chosen.inherent_override} options={opts(riskOverrideLabels)} empty="لا تعديل"/>
          <Area label="مبرر مراجعة التصنيف" name="basis" value={chosen.inherent_override_reason}/>
        </div>}
        {mode==="treatment"&&<div className={ui.fields}>
          <Select label="طريقة المعالجة" name="treatment" value={chosen?.treatment_type} options={opts(riskTreatments)} empty="اختر المعالجة" required/>
          <Input label="مسؤول المعالجة" name="assignee" value={chosen?.treatment_owner} required/>
          <Input label="موعد المعالجة أو القرار" name="due" value={chosen?.action_due_date} type="date" required/>
          <Area label="خطة المعالجة" name="plan" value={chosen?.treatment_description} required/>
          <Area label="الخطوات التالية" name="next" value={chosen?.next_steps}/>
        </div>}
        {mode==="request"&&<Area label="مبرر طلب القبول والتوصية" name="request_note" required/>}
        {mode==="accept"&&<div className={ui.fields}><p className={ui.note}>توثيق قرار رسمي صادر من صاحب الصلاحية، وليس اعتمادًا بصلاحية مدير المنصة.</p><Input label="اسم أو صفة صاحب صلاحية القبول" name="authority" required/><Input label="تاريخ اعتماد القرار" name="approved_on" type="date" max={now} required/><Input label="مرجع اعتماد صاحب الصلاحية" name="reference" required/><Input label="تاريخ مراجعة القبول" name="review" type="date" min={now} required/><Area label="مبرر القبول" name="reason" required/></div>}
        {(mode==="close"||mode==="reopen")&&<Area label={mode==="close"?"مبرر الإغلاق ودليله":"سبب إعادة الفتح"} name="reason" required/>}
      </Editor>
    </Drawer>}
  </RegisterScreen>;
}
function RiskMeasure({risk,stage}:{risk?:Risk;stage:RiskStage}){
  const nfcrm=risk?.risk_method===NFCRM_RISK;
  if(stage==="residual"&&risk)return <fieldset className={style.measureSection}>
    <legend>الخطر المتبقي بعد التحقق</legend>
    <div className={ui.fields}>
      <CIAFields value={risk.residual_cia} initialLikelihood={risk.residual_likelihood} initialImpact={risk.residual_impact} basis={risk.residual_likelihood_basis} required/>
      <Area label="نتيجة التحقق ومرجع الدليل" name="outcome" value={risk.treatment_result} required/>
      <Area label="وصف الخطر المتبقي ومبرر الدرجة" name="analysis" value={risk.residual_risk_description} required/>
    </div>
  </fieldset>;
  return <fieldset className={style.measureSection}>
      <legend>الخطر الكامن قبل الحماية</legend>
      <p className={ui.note}>قيّم الأثر على السرية والسّلامة والتوافر، ووثّق مبرر الدرجة والضوابط ذات العلاقة.</p>
      <div className={ui.fields}>
        <CIAFields value={nfcrm?risk.inherent_cia:null} initialLikelihood={nfcrm?risk.inherent_likelihood:null} initialImpact={nfcrm?risk.inherent_impact:null} basis={risk?.likelihood_basis} required={!!risk}/><Input label="الثغرة أو مرجعها" name="vulnerability_reference" value={risk?.vulnerability_reference}/><Area label="الضوابط المطبقة حاليًا" name="existing_controls" value={risk?.existing_controls}/>
        <Input label="سبب الخطر" name="cause" value={risk?.risk_cause} required={!!risk}/>
        <Input label="التهديد" name="threat" value={risk?.threat} required={!!risk}/>
        <Area label="التحليل والعواقب ومتى قد تحدث" name="analysis" value={risk?.risk_analysis} required={!!risk}/>
      </div>
  </fieldset>;
}
function Matrix({rows,open}:{rows:Risk[];open:(id:number)=>void}){
  const [stage,setStage]=useState<"latest"|"inherent"|"residual">("latest");
  const method=NFCRM_RISK;
  const [cell,setCell]=useState<{l:number;i:number}|null>(null);
  const scoped=rows.filter(r=>!r.is_test&&r.risk_method===method&&r.risk_status!=="closed");
  const matrixScore=(r:Risk)=>stage==="latest"?registerRiskLevel(r):currentStage(r,stage);
  const by=(l:number,i:number)=>scoped.filter(r=>{const s=matrixScore(r);return s?.likelihood===l&&s?.impact===i;});
  return <>
    <fieldset className={style.matrixTools}><legend>نطاق المصفوفة</legend>
      <p><strong>NFCRM-1:2025</strong> · الإطار الوطني لإدارة مخاطر الأمن السيبراني</p>
      <label>المرحلة<select value={stage} onChange={e=>{setStage(e.target.value as "latest"|"inherent"|"residual");setCell(null);}}><option value="latest">المستوى المعتمد في السجل</option><option value="residual">الخطر المتبقي</option><option value="inherent">الخطر الكامن</option></select></label>
    </fieldset>
    <p className={ui.note}>عدد المخاطر غير المغلقة في كل خلية. اختر خلية لفتح قائمة المخاطر فيها.</p>
    <table className={style.matrix}><caption>مصفوفة الاحتمالية × الأثر</caption><thead><tr><th scope="col">احتمال / أثر</th>{[1,2,3,4,5].map(n=><th key={n} scope="col">{n}</th>)}</tr></thead>
    <tbody>{[5,4,3,2,1].map(l=><tr key={l}><th scope="row">{l}</th>{[1,2,3,4,5].map(i=>{
      const level=riskLevel(l*i,method);
      const count=by(l,i).length;
      return <td key={i}><button type="button" className={style[keyTone(level)]} aria-pressed={cell?.l===l&&cell.i===i} aria-label={`احتمالية ${l}، أثر ${i}، ${level}، ${count} مخاطر`} onClick={()=>setCell({l,i})}>{count}</button></td>;
    })}</tr>)}</tbody></table>
    <ul className={style.legend}>{thresholds.map(level=><li key={level} className={style.tag+" "+style[keyTone(level)]}>{level}</li>)}</ul>
    <p className={ui.note}>غير مقيّمة في المرحلة المختارة: {scoped.filter(r=>matrixScore(r)?.score==null).length}</p>
    {cell&&<section className={style.matches} aria-live="polite"><h3>{`احتمالية ${cell.l} × أثر ${cell.i}`}</h3>
      {by(cell.l,cell.i).length?by(cell.l,cell.i).map(r=><Fragment key={r.id}><Entry title={title(r)} code={r.risk_code} open={()=>open(r.id)}/></Fragment>):<p>لا توجد مخاطر في هذه الخلية.</p>}
    </section>}
  </>;
}




