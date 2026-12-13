"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, Suspense, useState } from "react";
import { AssuranceSection, RiskAssurance } from "@/components/Assurance";
import { Area, Badge, DateCell, Drawer, Editor, Entry, Facts, Group, Input, RegisterScreen, Select, assetOptions, errorMessage, nullable, number, optionsFrom, opts, str, ui, useRegister, type RecordRow } from "@/components/registers/RegisterUI";
import { requireProfile } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { riyadhIsoDate, formatRiyadhDate } from "@/lib/dates";
import { isRiskTreatmentOverdue, riskNeedsAction } from "@/lib/operations-followup";
import { NFCRM_RISK, riskLevel, likelihoodValues, recordId } from "@/lib/register-methods";
import { downloadRiskRegister } from "@/lib/risk-register-export";
import { hasFreshResidual, registerRiskLevel, riskLevelKey, riskImpactValues, riskMethodLabel, riskOverrideLabels, riskScopes, riskStage, riskTreatments, type RiskExportRow, type RiskStage } from "@/lib/risk-register";
import style from "./risk.module.css";
import RiskSteps from "./RiskSteps";

type Risk = RecordRow & RiskExportRow & {
  risk_title:string|null; risk_status:string; asset_id:number|null; treatment_result:string|null; decision_review_date:string|null;
};
type Action = "edit"|"measure"|"treatment"|"accept"|"close"|"reopen";
type Mode = "details"|"delete"|"matrix"|"override"|Action;
const states:Record<string,string>={open:"مفتوح",treatment_in_progress:"قيد المعالجة",accepted:"مقبول",closed:"مغلق"};
const title=(r:Risk)=>r.risk_title||r.risk_description.slice(0,86)+(r.risk_description.length>86?"…":"");
const headings:Record<Mode,string>={details:"",delete:"تأكيد حذف الخطر",edit:"تعديل بيانات الخطر",measure:"تقييم الخطر",treatment:"خطة المعالجة",accept:"توثيق قرار القبول",close:"إغلاق الخطر",reopen:"إعادة فتح الخطر",matrix:"تحليل المخاطر",override:"مراجعة التصنيف الكامن"};
const tones:Record<string,string>={"منخفض جدًا":"veryLow","منخفض":"low","متوسط":"medium","مرتفع":"high","كارثي":"critical","حرج":"critical"};
const thresholds=["منخفض جدًا","منخفض","متوسط","مرتفع","كارثي"];
const needs=(r:Risk)=>r.inherent_score===null&&riskNeedsAction(r);
const state=(r:Risk)=>needs(r)?"بانتظار التقييم الكامن":states[r.risk_status]??r.risk_status;
const keyTone=(level:string)=>tones[level]??"none";
const inherentBands = ["كارثي","مرتفع","متوسط","منخفض","منخفض جدًا","غير مقيّم"];
function inherentBand(row:Risk){
  if(row.risk_status==="closed")return "";
  const {level}=riskStage(row,"inherent");
  return level==="حرج"?"كارثي":level;
}
function InherentRisks({rows,selected,select}:{rows:Risk[];selected:string;select:(value:string)=>void}){
  const counts=new Map<string,number>();
  let total=0;
  for(const row of rows){
    const band=inherentBand(row);
    if(band){counts.set(band,(counts.get(band)??0)+1);total++;}
  }
  const peak=Math.max(1,...counts.values());
  const assessed=total-(counts.get("غير مقيّم")??0);
  if(!assessed&&!selected)return <p className={style.coverage} role="status">{total?`اكتمل التقييم الكامن لـ 0 من ${total} مخاطر غير مغلقة`:"لا توجد مخاطر غير مغلقة ضمن النتائج"}</p>;
  return <details className={style.distribution}>
    <summary>توزيع المخاطر الكامنة · اكتمل تقييم {assessed} من {total}{selected&&` · ${selected}`}</summary>
    <section className={style.chart} aria-label="توزيع المخاطر الكامنة">
    <header><div><h2>توزيع المخاطر الكامنة</h2><p>المخاطر غير المغلقة حسب مستوى الخطر الكامن. اختر مستوى لعرض سجلاته.</p></div><strong>الإجمالي {total}</strong></header>
    {inherentBands.map(band=>{
      const count=counts.get(band)??0;
      const label=band==="كارثي"?"كارثي / حرج":band==="غير مقيّم"?"بانتظار التقييم الكامن":band;
      return <button type="button" key={band} aria-pressed={selected===band} disabled={!count&&selected!==band} onClick={()=>select(band)}>
        <span>{label}</span><span aria-hidden="true" className={style.track}><i className={style[keyTone(band)]} style={{width:(100*count/peak)+"%"}}/></span><b>{count}</b>
      </button>;
    })}
    {selected&&<button type="button" className={style.clearBand} onClick={()=>select(selected)}>إلغاء تصفية الرسم</button>}
  </section></details>;
}
function Level({row,stage}:{row:Risk;stage:RiskStage}){
  const assessment=riskStage(row,stage);
  return <span className={style.tag+" "+style[keyTone(assessment.level)]}>
    {assessment.level}{assessment.score!==null&&<bdi>{assessment.score}/25</bdi>}
  </span>;
}
const due=(r:Risk)=>r.risk_status==="accepted"?r.decision_review_date:r.risk_status==="closed"?null:r.action_due_date;
const hasTreatment=(r:Risk)=>Boolean(r.treatment_type&&r.treatment_description?.trim()&&r.treatment_owner?.trim());
const canClose=(r:Risk)=>r.risk_status==="treatment_in_progress"&&r.risk_method===NFCRM_RISK&&r.residual_score!==null&&hasFreshResidual(r);
const canAccept=(r:Risk)=>r.risk_method===NFCRM_RISK&&r.treatment_type==="accept"&&r.residual_score!==null&&hasFreshResidual(r);
function nextAction(r:Risk):{mode:Action;label:string;stage?:RiskStage}|null{
  if(r.risk_status==="accepted"||r.risk_status==="closed")return null;
  if(r.risk_method!==NFCRM_RISK||r.inherent_score===null)return {mode:"measure",label:"تقييم الخطر الكامن",stage:"inherent"};
  if(!hasTreatment(r))return {mode:"treatment",label:"أضف خطة المعالجة"};
  if(!hasFreshResidual(r))return {mode:"measure",label:"سجّل المتبقي بعد التحقق",stage:"residual"};
  if(canAccept(r))return {mode:"accept",label:"وثّق قرار القبول"};
  return canClose(r)?{mode:"close",label:"راجع قرار الإغلاق"}:{mode:"measure",label:"تحديث الخطر المتبقي",stage:"residual"};
}
type RowAction={label:string;owner:string|null;mode:Mode;stage?:RiskStage};
function rowAction(r:Risk):RowAction{
  if(r.risk_status==="closed")return {label:"مغلق",owner:null,mode:"details"};
  if(r.risk_status==="accepted")return {label:"مراجعة قرار القبول",owner:r.risk_owner,mode:"details"};
  const step=nextAction(r);
  if(!step)return {label:"عرض تفاصيل الخطر",owner:r.risk_owner,mode:"details"};
  const owner=step.mode==="accept"?"صاحب صلاحية القبول":step.stage==="residual"?r.treatment_owner:r.risk_owner;
  return {...step,owner};
}
export default function RisksPage(){
  return <Suspense fallback={<p role="status">جارٍ تحميل سجل المخاطر…</p>}><RiskRegister/></Suspense>;
}
function RiskRegister(){
  const params=useSearchParams();
  const router=useRouter();
  const savedId=recordId(params.get("saved"));
  const continuePlan=params.get("next")==="treatment" && savedId!==null;
  const riskId=recordId(params.get("risk")),assetId=recordId(params.get("asset")),focus=params.get("filter");
  const register=useRegister<Risk>("cyber_risks");
  const [selection,setSelection]=useState<number|null>(continuePlan?savedId:null);
  const [requestedMode,setMode]=useState<Mode|null>(continuePlan?"treatment":null);
  const [stage,setStage]=useState<RiskStage>("inherent");
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const now=riyadhIsoDate();
  const overdue=(r:Risk)=>isRiskTreatmentOverdue(r,now);
  const rows=register.rows.filter(r=>(!riskId||r.id===riskId)&&(!assetId||r.asset_id===assetId)).sort((a,b)=>
    Number(overdue(b))-Number(overdue(a))|| (registerRiskLevel(b).score??0)-(registerRiskLevel(a).score??0)||a.id-b.id);
  const chosen=register.rows.find(r=>r.id===selection);
  const mode = requestedMode==="treatment" && chosen && (!register.manage || chosen.risk_status==="closed" || chosen.risk_status==="accepted" || !chosen.inherent_score || chosen.risk_method!==NFCRM_RISK) ? "details" : requestedMode;
  const savedRow = savedId ? register.rows.find(r=>r.id===savedId) : null;
  const asset=(id:number|null)=>register.assets.find(a=>a.id===id);
  const start=(next:Mode,id=selection,assessment:RiskStage="inherent")=>{setMode(next);setSelection(id);setStage(assessment);setError("");};
  const dismiss=()=>{setMode(null);setSelection(null);setError("");};
  const allowAccept=register.role==="admin";
  const locked=chosen?.risk_status==="accepted"||chosen?.risk_status==="closed";
  const suggested=chosen?nextAction(chosen):null;
  const proposed=suggested?.mode==="accept"&&!allowAccept?null:suggested;
  const refs=assetOptions(register.assets);
  async function save(data:FormData){
    if(!mode||mode==="matrix"||mode==="details"||mode==="delete"||!chosen)return;
    const payload:Record<string,unknown>={};
    if(mode==="edit"){
      Object.assign(payload,{risk_title:str(data,"title"),risk_scope:str(data,"scope"),risk_owner:str(data,"owner"),risk_description:str(data,"description"),identification_date:str(data,"identified"),notes:nullable(data,"notes")});
      if(!register.assetError)payload.asset_id=number(data,"asset");
    }
    if(mode==="override"){
      Object.assign(payload,{inherent_override:nullable(data,"override"),inherent_override_reason:nullable(data,"basis")});
      if(payload.inherent_override&&!payload.inherent_override_reason){setError("أدخل مبرر مراجعة التصنيف.");return;}
    }
    if(mode==="measure"&&chosen){
      const likelihood=number(data,"likelihood"),impact=number(data,"impact");
      if(stage==="residual"){
        if(chosen.risk_method!==NFCRM_RISK||!chosen.inherent_score||!hasTreatment(chosen)){setError("سجّل الخطر الكامن وخطة المعالجة ومسؤولها أولًا.");return;}
        Object.assign(payload,{residual_likelihood:likelihood,residual_impact:impact,residual_risk_description:str(data,"analysis"),treatment_result:str(data,"outcome"),last_assessment_date:now,residual_verified_at:new Date().toISOString()});
      }else{
        const cause=str(data,"cause"), threat=str(data,"threat"), analysis=str(data,"analysis");
        const baselineChanged=chosen.risk_method!==NFCRM_RISK || chosen.inherent_likelihood!==likelihood ||
          chosen.inherent_impact!==impact || chosen.risk_analysis!==analysis || chosen.risk_cause!==cause || chosen.threat!==threat;
        if(!baselineChanged){start("details",chosen.id);return;}
        Object.assign(payload,{risk_method:NFCRM_RISK,risk_cause:cause,threat,risk_analysis:analysis,inherent_likelihood:likelihood,inherent_impact:impact,assessment_date:now,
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
    if(mode==="accept")Object.assign(payload,{risk_status:"accepted",decision_reference:str(data,"reference"),decision_reason:str(data,"reason"),decision_review_date:str(data,"review")});
    if(mode==="close")Object.assign(payload,{risk_status:"closed",decision_reason:str(data,"reason")});
    if(mode==="reopen")Object.assign(payload,{risk_status:"open",decision_reason:str(data,"reason")});
    setBusy(true);setError("");
    try{const next=await register.save(payload,chosen);start("details",next.id);setNotice("تم حفظ الخطر.");}
    catch(e){setError(errorMessage(e));}finally{setBusy(false);}
  }
  async function deleteRisk() {
    if (!chosen || register.role !== "admin" || busy) return;
    setBusy(true);
    setError("");
    try {
      await requireProfile(["admin"]);
      const result = await supabase.from("cyber_risks").delete()
        .eq("id", chosen.id).eq("updated_at", chosen.updated_at).select("id").maybeSingle();
      if (result.error?.code === "23503") {
        setError("تعذر الحذف لوجود سجلات مرتبطة بهذا الخطر. راجع الارتباطات في تفاصيله.");
        return;
      }
      if (result.error) throw result.error;
      if (result.data?.id !== chosen.id) {
        setError("تعذر حذف هذه النسخة. حدّث السجل وتحقق من بيانات الخطر وصلاحية الحذف.");
        return;
      }
      dismiss();
      setNotice(`تم حذف الخطر ${chosen.risk_code}.`);
      register.reload();
    } catch {
      setError("تعذر تأكيد الحذف. حدّث السجل وتحقق من الاتصال وصلاحية الحذف.");
    } finally {
      setBusy(false);
    }
  }
  const exportRows=(r:Risk[],scope:string)=>downloadRiskRegister(`CGP-Risk-${now}.xlsx`,r,scope,now);
  return <RegisterScreen key={`${riskId??""}|${assetId??""}|${focus??""}`} title="سجل مخاطر الأمن السيبراني"
    rows={rows} loading={register.loading} error={register.error} reload={register.reload} notice={notice || (savedRow ? `تم حفظ الخطر ${savedRow.risk_code}.` : "")}
    section="المخاطر" chart={{match:(r,k)=>inherentBand(r)===k,render:(list,k,select)=><InherentRisks rows={list} selected={k} select={select}/>}}
    initialQuick={focus==="critical"||focus==="overdue"?focus:"all"}
    add={register.manage?{label:"تسجيل خطر",run:()=>router.push(assetId?`/risks/new?asset=${assetId}`:"/risks/new")}:undefined}
    secondary={!register.loading&&!register.error&&<button className={ui.secondary} onClick={()=>start("matrix",null)}>تحليل المخاطر</button>}
    tools={filtered=><details className={style.export}><summary className={ui.secondary}>تصدير Excel</summary><div>
      <button className={ui.secondary} disabled={!filtered.length} onClick={()=>exportRows(filtered,"نتائج البحث والتصفية")}>نتائج البحث ({filtered.length})</button>
      <button className={ui.secondary} disabled={!register.rows.length} onClick={()=>exportRows(register.rows,"كامل السجل المتاح")}>السجل الكامل ({register.rows.length})</button>
      </div></details>}
    context={(riskId||assetId)?<p className={ui.context}>{riskId?"الخطر المرتبط بالتنبيه":`مخاطر الأصل ${asset(assetId)?.name_ar??""}`} · <Link href="/risks">عرض السجل الكامل</Link></p>:undefined}
    followUp={[
      {key:"treatment-missing",label:"بانتظار خطة المعالجة",match:r=>riskNeedsAction(r)&&r.inherent_score!==null&&!hasTreatment(r)},
      {key:"overdue",label:"معالجات متأخرة",match:overdue},
      {key:"review-due",label:"قرارات قبول مستحقة للمراجعة",match:r=>r.risk_status==="accepted"&&!!r.decision_review_date&&r.decision_review_date<=now}
    ]}
    quick={[{key:focus==="critical"?"critical":"priority",label:focus==="critical"?"حرجة ومفتوحة" :"مرتفع فأعلى · أحدث تقييم",match:r=>riskNeedsAction(r)&&(focus==="critical"?["كارثي","حرج"]:["مرتفع","كارثي","حرج"]).includes(riskLevelKey(r))},
      {key:"missing",label:"بانتظار التقييم الكامن",match:needs}]}
    filters={[{label:"الحالة",options:opts(states),value:r=>r.risk_status},{label:"نطاق الخطر",options:opts(riskScopes),value:r=>r.risk_scope},{label:"مالك الخطر",options:optionsFrom(rows,r=>r.risk_owner),value:r=>r.risk_owner},{label:"أحدث مستوى مسجّل",options:optionsFrom(rows,riskLevelKey),value:riskLevelKey}]}
    searchHint="عنوان الخطر أو رقمه أو مالكه" searchText={r=>[r.risk_title,r.risk_code,r.risk_description,r.risk_owner,asset(r.asset_id)?.name_ar].join(" ")}
    columns={[
      {label:"الخطر",view:r=><><Entry title={title(r)} code={r.risk_code} open={()=>start("details",r.id)}/><small className={ui.small}>{state(r)} · {r.risk_owner}</small></>},
      {label:"الخطر الكامن",view:r=><Level row={r} stage="inherent"/>},
      {label:"المعالجة ومسؤولها",view:r=><>{r.treatment_description||"بانتظار خطة المعالجة"}<small className={ui.small}>{r.treatment_owner||"لم يُعيّن مسؤول"}</small></>},
      {label:"الخطر المتبقي",view:r=><Level row={r} stage="residual"/>},
      {label:"الإجراء التالي",view:r=>{
        const step=rowAction(r);
        if(r.risk_status==="closed")return "اكتملت المتابعة";
        return <><button type="button" className={ui.textButton} onClick={()=>start(register.manage&&(step.mode!=="accept"||allowAccept)?step.mode:"details",r.id,step.stage)}>{step.label}</button>{step.owner&&step.owner!==r.treatment_owner&&<small className={ui.small}>{step.owner}</small>}</>;
      }},
      {label:"الموعد",view:r=><DateCell value={due(r)} late={overdue(r)||(r.risk_status==="accepted"&&!!r.decision_review_date&&r.decision_review_date<now)} label={r.risk_status==="accepted"?"مراجعة القبول":due(r)?"استحقاق المعالجة":undefined}/>},
    ]}>
    {mode==="matrix"&&<Drawer title="تحليل المخاطر" close={dismiss}><Matrix rows={rows} open={id=>start("details",id)}/></Drawer>}
    {mode==="details"&&chosen&&<Drawer title={title(chosen)} subtitle={chosen.risk_code} close={dismiss}>
      <div className={style.topline}><Badge value={state(chosen)} tone={needs(chosen)?"warn":"neutral"}/><bdi>{riskMethodLabel(chosen.risk_method)}</bdi></div>
      <p>{chosen.risk_description}</p>
      {register.manage&&<div className={ui.actions}>
        {proposed&&<button className={ui.primary} onClick={()=>start(proposed.mode,chosen.id,proposed.stage)}>{proposed.label}</button>}
        <details className={style.export}><summary className={ui.secondary}>إجراءات أخرى</summary><div>
          {locked?<button className={ui.secondary} onClick={()=>start("reopen")}>إعادة فتح الخطر</button>:<>
            <button className={ui.secondary} onClick={()=>start("edit")}>تعديل البيانات</button>
            {(proposed?.mode!=="measure"||proposed.stage==="residual")&&<button className={ui.secondary} onClick={()=>start("measure")}>تقييم الخطر الكامن</button>}
            {chosen.risk_method===NFCRM_RISK&&!!chosen.inherent_score&&hasTreatment(chosen)&&proposed?.stage!=="residual"&&<button className={ui.secondary} onClick={()=>start("measure",chosen.id,"residual")}>تقييم الخطر المتبقي</button>}
            {chosen.risk_method===NFCRM_RISK&&chosen.inherent_score!==null&&proposed?.mode!=="treatment"&&<button className={ui.secondary} onClick={()=>start("treatment")}>خطة المعالجة</button>}
            {chosen.inherent_score!==null&&<button className={ui.secondary} onClick={()=>start("override")}>مراجعة التصنيف الكامن</button>}
            {allowAccept&&canAccept(chosen)&&proposed?.mode!=="accept"&&<button className={ui.secondary} onClick={()=>start("accept")}>توثيق قرار القبول</button>}
            {canClose(chosen)&&proposed?.mode!=="close"&&<button className={ui.secondary} onClick={()=>start("close")}>إغلاق الخطر</button>}
          </>}
        </div></details>
        {register.role==="admin"&&<button type="button" className={`${ui.secondary} ${style.deleteAction}`} onClick={()=>start("delete")}>حذف الخطر</button>}
      </div>}
      <div className={style.topline}><strong>مالك الخطر</strong><span>{chosen.risk_owner}</span><strong>الموعد القادم</strong><DateCell value={due(chosen)} late={overdue(chosen)}/></div>
      <Group label="١. الخطر الكامن" open><Facts entries={[
        ["درجة الخطر الكامن",<Level key="inherent" row={chosen} stage="inherent"/>],
        ["النطاق",riskScopes[chosen.risk_scope]],["الأصل",asset(chosen.asset_id)?.name_ar??null],
        ["تاريخ التحديد",formatRiyadhDate(chosen.identification_date)],["تاريخ تحليل الخطر",formatRiyadhDate(chosen.assessment_date)],
        ["السبب",chosen.risk_cause],["التهديد",chosen.threat],["التحليل والعواقب",chosen.risk_analysis],
        ["التصنيف المعدّل (ملاحظة موثقة)",chosen.inherent_override?riskOverrideLabels[chosen.inherent_override]:null],["مبرر مراجعة التصنيف",chosen.inherent_override_reason],
      ]}/></Group>
      <Group label="٢. المعالجة ومسؤولها" open><Facts entries={[
        ["نوع المعالجة",chosen.treatment_type?riskTreatments[chosen.treatment_type]:null],["مسؤول المعالجة",chosen.treatment_owner],
        ["الخطة",chosen.treatment_description],["تاريخ الاستحقاق",formatRiyadhDate(chosen.action_due_date)],["الخطوات التالية",chosen.next_steps],
      ]}/></Group>
      <Group label="٣. الخطر المتبقي" open><Facts entries={[
        ["درجة الخطر المتبقي",<Level key="residual" row={chosen} stage="residual"/>],["نتيجة المعالجة أو مرجع التحقق",chosen.treatment_result],["وصف المتبقي",chosen.residual_risk_description],
        ["آخر تقييم",formatRiyadhDate(chosen.last_assessment_date)],["مرجع القرار",chosen.decision_reference],
        ["مبرر القرار",chosen.decision_reason],["مراجعة القبول",formatRiyadhDate(chosen.decision_review_date)],["الملاحظات",chosen.notes],
      ]}/></Group>
      <AssuranceSection label="الضوابط المطبّقة ومعالجات المشاريع">
        <RiskAssurance riskId={chosen.id} nfcrm={chosen.risk_method===NFCRM_RISK} reviewEnabled={!locked&&!!chosen.inherent_score&&hasTreatment(chosen)} onReviewed={register.reload}/>
      </AssuranceSection>
    </Drawer>}
    {mode==="delete"&&chosen&&register.role==="admin"&&<Drawer title={headings.delete} subtitle={chosen.risk_code} busy={busy} close={()=>start("details")}>
      <p>هل تريد حذف «{title(chosen)}»؟ سيُحذف الخطر وسجل أحداثه نهائيًا.</p>
      {error&&<p className={ui.danger} role="alert">{error}</p>}
      <div className={ui.actions}>
        <button type="button" className={ui.secondary} disabled={busy} onClick={()=>start("details")}>إلغاء</button>
        <button type="button" className={`${ui.secondary} ${style.deleteAction}`} disabled={busy} onClick={deleteRisk}>{busy?"جارٍ الحذف…":"تأكيد الحذف النهائي"}</button>
      </div>
    </Drawer>}
    {mode&&mode!=="matrix"&&mode!=="details"&&mode!=="delete"&&chosen&&<Drawer title={mode==="measure"?(stage==="residual"?"تقييم الخطر المتبقي":"تقييم الخطر الكامن"):headings[mode]} subtitle={chosen?.risk_code} busy={busy} close={dismiss}>
      {(mode==="treatment" || mode==="measure") && <RiskSteps active={mode==="treatment" ? 2 : stage==="residual" ? 3 : 1}/>}
      <Editor submit={save} busy={busy} close={()=>start("details",chosen.id)} error={error} label="حفظ التحديث">
        {mode==="edit"&&<div className={ui.fields}>
          <Input label="عنوان الخطر" name="title" value={chosen?title(chosen):null} required maxLength={200}/>
          <Select label="نطاق الخطر" name="scope" value={chosen?.risk_scope} options={opts(riskScopes)} empty="اختر النطاق" required/>
          <Input label="مالك الخطر" name="owner" value={chosen?.risk_owner} required maxLength={200}/>
          <Input label="تاريخ تحديد الخطر" name="identified" type="date" value={chosen?.identification_date??now} max={now} required/>
          {register.assetError?<p className={ui.note}>تعذر تحميل الأصول. يمكنك الحفظ دون تغيير الربط.</p>:<Select label="الأصل المرتبط" name="asset" options={refs} value={chosen?.asset_id??assetId} empty="بدون ربط"/>}
          <Area label="وصف السيناريو وآثاره" name="description" value={chosen?.risk_description} required/>
          <Area label="ملاحظات" name="notes" value={chosen?.notes}/>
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
        {mode==="accept"&&<div className={ui.fields}><Input label="مرجع اعتماد صاحب الصلاحية" name="reference" required/><Input label="تاريخ مراجعة القبول" name="review" type="date" min={now} required/><Area label="مبرر القبول" name="reason" required/></div>}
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
      <Select label="الاحتمالية" name="likelihood" options={likelihoodValues} empty="اختر الدرجة" value={risk.residual_likelihood} required/>
      <Select label="الأثر" name="impact" options={riskImpactValues} empty="اختر الدرجة" value={risk.residual_impact} required/>
      <Area label="نتيجة التحقق ومرجع الدليل" name="outcome" value={risk.treatment_result} required/>
      <Area label="وصف الخطر المتبقي ومبرر الدرجة" name="analysis" value={risk.residual_risk_description} required/>
    </div>
  </fieldset>;
  return <fieldset className={style.measureSection}>
      <legend>الخطر الكامن قبل الحماية</legend>
      <div className={ui.fields}>
        <Select label="الاحتمالية" name="likelihood" options={likelihoodValues} empty="اختر الدرجة" value={nfcrm?risk.inherent_likelihood:null} required={!!risk}/>
        <Select label="الأثر" name="impact" options={riskImpactValues} empty="اختر الدرجة" value={nfcrm?risk.inherent_impact:null} required={!!risk}/>
        <Input label="سبب الخطر" name="cause" value={risk?.risk_cause} required={!!risk}/>
        <Input label="التهديد" name="threat" value={risk?.threat} required={!!risk}/>
        <Area label="التحليل والعواقب ومتى قد تحدث" name="analysis" value={risk?.risk_analysis} required={!!risk}/>
      </div>
  </fieldset>;
}
function Matrix({rows,open}:{rows:Risk[];open:(id:number)=>void}){
  const [stage,setStage]=useState<"latest"|"inherent"|"residual">("latest");
  const [method,setMethod]=useState(NFCRM_RISK);
  const [cell,setCell]=useState<{l:number;i:number}|null>(null);
  const scoped=rows.filter(r=>r.risk_method===method&&r.risk_status!=="closed");
  const matrixScore=(r:Risk)=>stage==="latest"?registerRiskLevel(r):riskStage(r,stage);
  const by=(l:number,i:number)=>scoped.filter(r=>{const s=matrixScore(r);return s.likelihood===l&&s.impact===i;});
  const selectMethod=(m:string)=>{setMethod(m);setCell(null);};
  return <>
    <fieldset className={style.matrixTools}><legend>نطاق المصفوفة</legend>
      <label>المنهجية<select value={method} onChange={e=>selectMethod(e.target.value)}><option value={NFCRM_RISK}>NFCRM-1:2025</option><option value="legacy_nca_workbook">قالب الهيئة السابق</option></select></label>
      <label>المرحلة<select value={stage} onChange={e=>{setStage(e.target.value as "latest"|"inherent"|"residual");setCell(null);}}><option value="latest">المستوى المعتمد في السجل</option><option value="residual">الخطر المتبقي</option><option value="inherent">الخطر الكامن</option></select></label>
    </fieldset>
    <p className={ui.note}>عدد المخاطر غير المغلقة في كل خلية. اختر خلية لفتح قائمة المخاطر فيها.</p>
    <table className={style.matrix}><caption>مصفوفة الاحتمالية × الأثر</caption><thead><tr><th scope="col">احتمال / أثر</th>{[1,2,3,4,5].map(n=><th key={n} scope="col">{n}</th>)}</tr></thead>
    <tbody>{[5,4,3,2,1].map(l=><tr key={l}><th scope="row">{l}</th>{[1,2,3,4,5].map(i=>{
      const level=riskLevel(l*i,method);
      const count=by(l,i).length;
      return <td key={i}><button type="button" className={style[keyTone(level)]} aria-pressed={cell?.l===l&&cell.i===i} aria-label={`احتمالية ${l}، أثر ${i}، ${level}، ${count} مخاطر`} onClick={()=>setCell({l,i})}>{count}</button></td>;
    })}</tr>)}</tbody></table>
    <ul className={style.legend}>{[...thresholds.slice(0,-1),method===NFCRM_RISK?"كارثي":"حرج"].map(level=><li key={level} className={style.tag+" "+style[keyTone(level)]}>{level}</li>)}</ul>
    <p className={ui.note}>غير مقيّمة في المرحلة المختارة: {scoped.filter(r=>matrixScore(r).score===null).length}</p>
    {cell&&<section className={style.matches} aria-live="polite"><h3>{`احتمالية ${cell.l} × أثر ${cell.i}`}</h3>
      {by(cell.l,cell.i).length?by(cell.l,cell.i).map(r=><Fragment key={r.id}><Entry title={title(r)} code={r.risk_code} open={()=>open(r.id)}/></Fragment>):<p>لا توجد مخاطر في هذه الخلية.</p>}
    </section>}
  </>;
}
