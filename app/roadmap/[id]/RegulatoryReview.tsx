"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { formatRiyadhDate, formatRiyadhDateTime } from "@/lib/dates";
import { declarationLabels, dueStage, eccSource, executionLabels, fields, fieldValue, finalOutcome, outcomeLabels, ruleOutcome, sameSnapshot,
  type Answers, type Assessment, type Declaration, type Declarations, type Field, type Item, type Proposal, type Template } from "@/lib/project-security";
import s from "./project-security.module.css";

export function RegulatoryRef({code}:{code:string}) {
  const [family,control]=code.split(":");
  const dcc=family==="DCC";
  return <a href={dcc?"https://nca.gov.sa/ar/regulatory-documents/controls-list/dcc/":eccSource} target="_blank" rel="noreferrer"><bdi>{dcc?"DCC‑1:2022":"ECC‑2:2024"} · {control}</bdi></a>;
}

export function RegulatoryQuestions({templates,answers,responses,onChange,openLibrary}:{
  templates:Template[];answers:Answers;responses:Declarations;onChange:(code:string,value:Declaration)=>void;openLibrary:()=>void;
}) {
  const catalogue=templates.filter(t=>t.regulatory_ref && t.state!=="retired");
  if(!catalogue.length) return null;
  const available=catalogue.filter(t=>t.state==="approved");
  const visible=catalogue.filter(t=>ruleOutcome(t,answers)==="applies");
  const pending=catalogue.filter(t=>ruleOutcome(t,answers)==="pending");
  return <section className={s.panel}><h4>أسئلة التحقق التنظيمي</h4>
    <p>تظهر الأسئلة بحسب حقائق النطاق المؤكدة. يُرفع الدليل ويُراجع في متابعة التنفيذ.</p>
    {available.length<catalogue.length&&<p className={s.note}>المعتمد للتوليد {available.length} من {catalogue.length}. <button type="button" className="roadmap-secondary" onClick={openLibrary}>مراجعة الأسئلة التنظيمية واعتمادها</button></p>}
    {visible.map(t=>{
      const value=responses[t.code]??{status:"unknown",note:"",date:""};
      return <details className={s.disclosure} key={t.id}><summary>{t.title} · {declarationLabels[value.status]}</summary>
        <p><RegulatoryRef code={t.regulatory_ref!}/> · الاستحقاق {dueStage(t.due_stage)}{t.state==="draft"&&" · قالب بانتظار الاعتماد"}</p>
        <p><strong>لماذا ظهر السؤال؟ </strong>{t.description}</p>
        <p><strong>ما الذي يُراجع؟ </strong>{t.acceptance}</p>
        <p><strong>الدليل المتوقع </strong>{t.expected_evidence}</p>
        <fieldset disabled={t.state!=="approved"}><label className={s.field}>إفادة فريق المشروع<select value={value.status} onChange={e=>onChange(t.code,{...value,status:e.target.value as Declaration["status"]})}>
          {Object.entries(declarationLabels).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        <div className={s.grid}>
          <label className={s.field}>مرجع الوثيقة أو وصف الفجوة<input value={value.note} maxLength={500} onChange={e=>onChange(t.code,{...value,note:e.target.value})}/></label>
          <label className={s.field}>تاريخ الإجراء الفعلي<input type="date" value={value.date} onChange={e=>onChange(t.code,{...value,date:e.target.value})}/></label>
        </div>
        </fieldset>
        {value.status==="documented"&&(!value.note.trim()||!value.date)&&<small>أدخل المرجع والتاريخ لحفظ الإفادة كموثّقة.</small>}
        {t.regulatory_ref==="ECC:1-5-3-1" && ["implementation","go_live","operation"].includes(answers.stage) && !value.date&&
          <p className={s.warn}>المشروع تجاوز التخطيط. يلزم التحقق من تاريخ تقييم المخاطر الأولي.</p>}
      </details>;
    })}
    {pending.length>0&&<details className={s.disclosure}><summary>بانتظار تحديد النطاق ({pending.length})</summary>
      {pending.map(t=><p key={t.id}><bdi>{t.regulatory_ref}</bdi> · {t.title} · المطلوب: {Object.keys(t.conditions).filter(k=>!answers[k as Field]||answers[k as Field]==="unknown").map(k=>fields[k as Field].label).join("، ")}</p>)}</details>}
    {!visible.length&&!pending.length&&<p>لا ينطبق أي سؤال من هذه المجموعة على النطاق المحدد.</p>}
  </section>;
}

type Entry = Pick<Assessment,"id"|"state"|"approved_by"|"approved_at"> & {created_at:string;created_by:string};
export type ReviewEvidence={project_requirement_id:number|null;is_current:boolean;evidence_name:string;status:string;
  uploaded_at?:string|null;reviewed_at?:string|null;reviewer_display_name?:string|null};
export function ApplicabilityRegister({projectId,items,docs,people,latestId,openItem}:{
  projectId:number;items:Item[];docs:ReviewEvidence[];people:{user_id:string;display_name:string|null}[];
  latestId?:number;openItem:(id:number)=>void;
}) {
  const [entries,setEntries]=useState<Entry[]>([]),[selected,setSelected]=useState<number|null>(null);
  const [loaded,setLoaded]=useState<{id:number;results:Proposal[]}|null>(null),[error,setError]=useState(false);
  const [filter,setFilter]=useState("all");
  useEffect(()=>{let live=true;supabase.from("project_security_assessments").select("id,state,approved_by,approved_at,created_by,created_at")
    .eq("project_id",projectId).order("id",{ascending:false}).then(r=>{
      if(!live)return;
      if(r.error){setError(true);return;}
      const rows=r.data as Entry[];setEntries(rows);setSelected(rows[0]?.id??null);
    });return ()=>{live=false;};},[projectId,latestId]);
  useEffect(()=>{if(selected===null)return;let live=true;
    supabase.from("project_security_assessments").select("id,results").eq("project_id",projectId).eq("id",selected).single().then(r=>{
      if(!live)return;
      setError(!!r.error);if(r.data)setLoaded(r.data as {id:number;results:Proposal[]});
    });return ()=>{live=false;};},[projectId,selected]);
  const entry=entries.find(x=>x.id===selected);
  const name=(id:string)=>people.find(p=>p.user_id===id)?.display_name||id;
  const regulatory=loaded?.id===selected?loaded?.results.filter(x=>x.regulatory_ref):undefined;
  return <section className={s.panel}><h3>سجل انطباق ضوابط المشروع</h3>
    {error&&<p role="alert">تعذّر تحميل السجل. أعد فتح التبويب للمحاولة.</p>}
    {!error&&!entries.length&&<p>يظهر السجل بعد توليد تقييم للمشروع.</p>}
    {entry&&<><div className={s.grid}><label className={s.field}>نسخة التقييم<select value={entry.id} onChange={e=>setSelected(Number(e.target.value))}>
      {entries.map(x=><option key={x.id} value={x.id}>{formatRiyadhDateTime(x.created_at)} · {x.state==="approved"?"معتمد":x.state==="draft"?"مسودة":"مسودة سابقة"} · {x.id}</option>)}</select></label>
      <label className={s.field}>الانطباق<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">جميع الضوابط</option>{Object.entries(outcomeLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label></div>
      <p>أعدّ التقييم {name(entry.created_by)} · {formatRiyadhDateTime(entry.created_at)}{entry.approved_at&&entry.approved_by&&<> · اعتمده {name(entry.approved_by)} في {formatRiyadhDateTime(entry.approved_at)}</>}</p>
      {regulatory?.length===0&&<p>هذه النسخة لا تتضمن أسئلة تنظيمية. راجع اعتماد القوالب ثم أنشئ تقييمًا جديدًا.</p>}
      {regulatory?.filter(x=>filter==="all"||finalOutcome(x)===filter).map(x=>{
        const outcome=finalOutcome(x);
        const related=entry.state==="approved"&&outcome==="applies"?items.filter(i=>i.cybersecurity_requirements.security_template_code===x.code && i.cybersecurity_requirements.security_assessment_id<=entry.id).sort((a,b)=>b.cybersecurity_requirements.security_assessment_id-a.cybersecurity_requirements.security_assessment_id).find(i=>sameSnapshot(i.cybersecurity_requirements.security_snapshot,x)):undefined;
        const evidence=related?docs.find(d=>d.project_requirement_id===related.requirement_id&&d.is_current):undefined;
        return <details className={s.record} key={x.id}><summary><bdi>{x.regulatory_ref}</bdi> · {x.title} · {outcomeLabels[outcome]}</summary>
          <p><RegulatoryRef code={x.regulatory_ref!}/> · إصدار السؤال {x.version} · {dueStage(x.due_stage)}</p>
          <p>أساس القرار: {Object.entries(x.basis).map(([key,v])=>fields[key as Field].label+" — "+fieldValue(key as Field,v)).join("، ")}</p>
          {x.override&&<p>مبرر المراجع: {x.override.reason} · {name(x.override.by)} · {formatRiyadhDateTime(x.override.at)}</p>}
          <p>الإفادة عند التقييم: {declarationLabels[x.declaration?.status??"unknown"]} {x.declaration?.note} {x.declaration?.date}</p>
          <p>الدليل المتوقع: {x.expected_evidence}</p>
          {related&&<><p>حالة بند التنفيذ الآن: {executionLabels[related.security_state]}{related.security_exception&&" · يوجد قرار أو طلب استثناء"}</p>
          {evidence?<p>الدليل الحالي: {evidence.evidence_name} · {evidence.status==="accepted"?"مقبول":evidence.status==="rejected"?"معاد":"بانتظار التحقق"} · {formatRiyadhDate(evidence.uploaded_at??null,"التاريخ غير مسجل")}{evidence.reviewed_at&&" · راجعه "+(evidence.reviewer_display_name??"مراجع الدليل")+" في "+formatRiyadhDateTime(evidence.reviewed_at)}</p>:<p>لم يُرفق دليل لهذا البند بعد.</p>}
          <button type="button" className="roadmap-secondary" onClick={()=>openItem(related.requirement_id)}>فتح البند وأدلته</button></>}
        </details>;
      })}</>}
  </section>;
}
