import { useEffect, useState } from "react";
import { Area, Input, Select, ui, type RecordRow } from "@/components/registers/RegisterUI";
import { supabase } from "@/lib/supabase";
import { likelihoodValues } from "@/lib/register-methods";
import type { RiskStage } from "@/lib/risk-register";
import s from "./risk.module.css";

export type CIA = {confidentiality:number;integrity:number;availability:number};
export type SourceProject = {id:number;project_code:string;name_ar:string;work_type:string|null};
export type SourceService = {id:number;name:string;service:string|null;service_code:string|null;is_test:boolean};
export type RiskSources={projects:SourceProject[];services:SourceService[];error:boolean;loading:boolean};
export type RiskGovernance={inherent_cia?:CIA|null;residual_cia?:CIA|null;likelihood_basis?:string|null;residual_likelihood_basis?:string|null;vulnerability_reference?:string|null;existing_controls?:string|null;asset_scope_note?:string|null;source_project_id?:number|null;source_service_id?:number|null;next_review_date?:string|null;review_basis?:string|null;decision_authority?:string|null;decision_approved_on?:string|null;decision_requested_at?:string|null;decision_request_note?:string|null;decision_recorded_by?:string|null};
export function useRiskSources(enabled:boolean):RiskSources{
 const [data,setData]=useState<RiskSources>({projects:[],services:[],error:false,loading:true});
 useEffect(()=>{if(!enabled)return;let live=true;async function read(){
  const [p,t]=await Promise.all([supabase.from("cybersecurity_projects").select("id,project_code,name_ar,work_type",{count:"exact"}).is("archived_at",null).order("name_ar").limit(1000),supabase.from("third_parties").select("id,name,service,service_code,is_test",{count:"exact"}).order("name").limit(1000)]);
  if(live)setData({projects:(p.data??[]) as SourceProject[],services:(t.data??[]) as SourceService[],loading:false,error:!!p.error||!!t.error||(p.count??0)>(p.data?.length??0)||(t.count??0)>(t.data?.length??0)});
 }void read().catch(()=>{if(live)setData({projects:[],services:[],loading:false,error:true})});return()=>{live=false};},[enabled]);
 return data;
}
const axes=[["confidentiality","السرية","إفصاح أو تسريب البيانات"],["integrity","السلامة","تغيير أو عبث بالأصول"],["availability","التوافر","توقف الأصول أو الخدمة"]] as const;
const impacts=["١ — أثر معدوم أو غير مؤثر","٢ — أثر طفيف","٣ — أثر ملموس","٤ — أثر كبير","٥ — أثر لا يمكن تحمله أو وطني"];
const likelihoodGuide=["ظروف استثنائية، أو لا توجد قابلية استغلال حاليًا","احتمال نادر، أو استغلال غير مباشر محتمل","قد يحدث أحيانًا أو يتطلب شروطًا خاصة","متوقع قرابة مرة سنويًا أو يتطلب قدرات متقدمة","قد يتكرر خلال السنة أو يسهل استغلاله"];
export function CIAFields({value,initialLikelihood,initialImpact,basis,required=false,onScore}:{value?:CIA|null;initialLikelihood?:number|null;initialImpact?:number|null;basis?:string|null;required?:boolean;onScore?:(likelihood:number|null,impact:number|null)=>void}){
 const [l,setL]=useState(initialLikelihood?String(initialLikelihood):"");
 const [v,setV]=useState<Record<string,string>>(Object.fromEntries(axes.map(([k])=>[k,value?String(value[k]):""])));
 const impact=axes.every(([k])=>v[k])?Math.max(...axes.map(([k])=>Number(v[k]))):null;
 const publish=(nl:string,nv:Record<string,string>)=>onScore?.(nl?Number(nl):null,axes.every(([k])=>nv[k])?Math.max(...axes.map(([k])=>Number(nv[k]))):null);
 return <div className={ui.wide+" "+s.cia}>
  <label>الاحتمالية<select name="likelihood" value={l} required={required} onChange={e=>{setL(e.target.value);publish(e.target.value,v)}}><option value="">اختر الدرجة</option>{likelihoodValues.map(([k,x])=><option key={k} value={k}>{x}</option>)}</select></label>
  {l&&<small>{likelihoodGuide[Number(l)-1]}</small>}
  <Input name="likelihood_basis" label="مبرر الاحتمالية (التكرار أو قابلية الاستغلال)" required={required} value={basis}/>
  <strong>تحليل الأثر CIA</strong>
  <div className={s.ciaGrid}>{axes.map(([k,label,hint])=><label key={k}>{label}<small>{hint}</small><select name={k} required={required} value={v[k]} onChange={e=>{const next={...v,[k]:e.target.value};setV(next);publish(l,next)}}><option value="">اختر</option>{impacts.map((a,i)=><option key={i} value={i+1}>{a}</option>)}</select></label>)}</div>
  <input type="hidden" name="impact" value={impact??""}/>
  <output className={s.ciaResult}>الأثر النهائي: {impact??"—"} · أعلى أثر من الأبعاد الثلاثة {l&&impact?(" · درجة الخطر "+Number(l)*impact+"/25"):""}</output>
  {!value&&initialImpact&&<small>التقييم السابق أثره {initialImpact}/5. اختر الأبعاد لتوثيق التقييم المحدث.</small>}
 </div>;
}
export function readCIA(d:FormData):CIA|null{
 const values=axes.map(([k])=>Number(d.get(k)));
 return values.every(n=>Number.isInteger(n)&&n>=1&&n<=5)?{confidentiality:values[0],integrity:values[1],availability:values[2]}:null;
}
export const ciaText=(x:CIA|null|undefined)=>x?axes.map(([key,label])=>label+" "+x[key]+"/5").join(" · "):"لم يوثّق تفصيل الأثر";
export function SourceFields({sources,trigger,projectId,serviceId,reference,test=false}:{sources:RiskSources;trigger?:string|null;projectId?:number|null;serviceId?:number|null;reference?:string|null;test?:boolean}){
 const [t,setT]=useState(trigger??"");
 const kinds=[["technical_project","مشروع تقني"],["major_change","تغيير جوهري في البنية التقنية"],["third_party","خدمة طرف خارجي"],["new_service","منتج أو خدمة تقنية جديدة"],["periodic_review","مراجعة دورية"],["incident","حادثة أو تهديد أو ثغرة"],["other","سبب آخر"]];
 return <>
 <label>مصدر التقييم<select name="assessment_trigger" required value={t} onChange={e=>setT(e.target.value)}><option value="">اختر المصدر</option>{kinds.map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 {["technical_project","major_change","new_service"].includes(t)&&<Select name="source_project_id" label="ربط المشروع أو التغيير بسجل المشاريع" value={projectId} empty="اختر المشروع (إن كان مسجلًا)" options={sources.projects.filter(p=>t==="major_change"?p.work_type==="technical_change"||p.id===projectId:t==="technical_project"?p.work_type==="technical_project"||p.id===projectId:true).map(p=>[String(p.id),p.name_ar+" · "+p.project_code])}/>}
 {t==="third_party"&&<Select name="source_service_id" label="الخدمة الخارجية المرتبطة" value={serviceId} empty="اختر الخدمة (إن كانت مسجلة)" options={sources.services.filter(p=>p.is_test===test).map(p=>[String(p.id),[p.name,p.service,p.service_code].filter(Boolean).join(" · ")])}/>}
 <Input name="trigger_reference" label="مرجع التقييم / سبب عدم وجود سجل مرتبط" value={reference}/>
 {sources.error&&<p className={ui.note}>تعذّر تحميل كل السجلات المرتبطة؛ لا يُعد المرجع النصي ربطًا مكتملًا.</p>}
 </>;
}
export function ReviewFields({risk,today}:{risk?:RiskGovernance;today:string}){
 return <><Input name="next_review_date" label="تاريخ المراجعة الدورية القادمة" value={risk?.next_review_date} type="date" min={today}/><Input name="review_basis" label="أساس الموعد أو سبب إعادة التقييم" value={risk?.review_basis}/></>;
}
export type RiskAction=RecordRow&{submitted_actor?:string|null;verified_by?:string|null;risk_id:number;description:string;owner:string;due_on:string;state:"planned"|"in_progress"|"submitted"|"verified";evidence_reference:string|null;review_note:string|null;verified_at:string|null};
export const actionStatus:Record<RiskAction["state"],string>={planned:"مخطط",in_progress:"قيد التنفيذ",submitted:"بانتظار التحقق",verified:"تم التحقق"};
export function actionStats(actions:RiskAction[],today:string){return {total:actions.length,verified:actions.filter(a=>a.state==="verified").length,late:actions.filter(a=>a.state!=="verified"&&a.due_on<today).length}}
export function RiskActions({riskId,actions,manage,locked,reload,today}:{riskId:number;actions:RiskAction[];manage:boolean;locked:boolean;reload:()=>void;today:string}){
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[editing,setEditing]=useState<number|null>(null);
 const stats=actionStats(actions,today);
 async function write(d:FormData,a?:RiskAction){
  setBusy(true);setError("");
  try{
   const state=String(d.get("state")??"planned");
   const values:Record<string,unknown>=a?{state,evidence_reference:String(d.get("evidence")??a.evidence_reference??"").trim()||null,review_note:String(d.get("review")??"").trim()||null}:{risk_id:riskId,description:String(d.get("description")??"").trim(),owner:String(d.get("owner")??"").trim(),due_on:String(d.get("due")??"")};
   const result=a?await supabase.from("cyber_risk_actions").update(values).eq("id",a.id).eq("updated_at",a.updated_at).select("id").maybeSingle():await supabase.from("cyber_risk_actions").insert(values).select("id").single();
   if(result.error||!result.data)throw new Error(result.error?.message||"conflict");
   setEditing(null);reload();
  }catch{setError("تعذّر الحفظ. يحتاج التحقق لمستخدم مستقل عن مُرسل الدليل. أعد إرسال الأدلة القديمة عند الحاجة.");}finally{setBusy(false);}
 }
 return <section className={s.actionSection}>
  <header><strong>إجراءات المعالجة</strong><span>{stats.verified} / {stats.total} تم التحقق · {stats.late} متأخرة</span></header>
  <progress max={stats.total||1} value={stats.verified} aria-label="الإجراءات المتحقق منها"/>
  {!stats.total&&<p className={ui.note}>لم تُسجّل إجراءات تنفيذ منفصلة بعد.</p>}
  {actions.map(a=><article key={a.id} className={s.actionItem}><strong>{a.description}</strong><small>{a.owner} · {a.due_on} · {actionStatus[a.state]} {a.state!=="verified"&&a.due_on<today?" · متأخر":""}</small>{a.evidence_reference&&<small>الدليل: {a.evidence_reference}</small>}{a.review_note&&<small>التحقق: {a.review_note}</small>}
  {manage&&!locked&&<button type="button" className={ui.secondary} onClick={()=>setEditing(editing===a.id?null:a.id)}>تحديث الحالة</button>}
  {editing===a.id&&<form onSubmit={e=>{e.preventDefault();void write(new FormData(e.currentTarget),a)}} className={ui.fields}>
   <Select label="الحالة التالية" name="state" required empty="اختر الحالة" options={(a.state==="planned"?["in_progress"]:a.state==="in_progress"?["submitted"]:a.state==="submitted"?["verified","in_progress"]:["in_progress"]).map(k=>[k,actionStatus[k as RiskAction["state"]]])}/>
   <Area name="evidence" label="مرجع دليل التنفيذ (مطلوب للإرسال والتحقق)" value={a.evidence_reference}/>
   <Area name="review" label="نتيجة تحقق الأمن السيبراني (مطلوبة للتحقق)"/>
   <button className={ui.primary} disabled={busy}>حفظ الحالة</button>
  </form>}
  </article>)}
  {manage&&!locked&&<details><summary>+ إضافة إجراء معالجة</summary><form className={ui.fields} onSubmit={e=>{e.preventDefault();void write(new FormData(e.currentTarget))}}><Area label="الإجراء" name="description" required/><Input label="مسؤول التنفيذ" name="owner" required/><Input label="موعد الاستحقاق" name="due" type="date" required/><button className={ui.primary} disabled={busy}>إضافة الإجراء</button></form></details>}
  {error&&<p role="alert" className={ui.danger}>{error}</p>}
 </section>;
}
export function ciaForStage(r:RiskGovernance,stage:RiskStage){return stage==="inherent"?r.inherent_cia:r.residual_cia}


