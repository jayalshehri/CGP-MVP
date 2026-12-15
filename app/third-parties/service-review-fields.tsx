"use client";
import Link from "next/link";
import { nfcrmLevel, likelihoodValues, severityValues } from "@/lib/register-methods";
import { newRisk, product, reviewStates, type ServiceReview, type RiskEntry } from "@/lib/service-review";
import { ui } from "@/components/registers/RegisterUI";
import s from "./third-parties.module.css";

export function ratingLabel(value:number|null){
  return value===null?"بانتظار الاحتمالية والأثر":nfcrmLevel(value)+" · "+value+"/25";
}
export function RegisterLink({id}:{id:string}){
  return /^[1-9]\d*$/.test(id)?<Link href={"/risks?risk="+id}>عرض الخطر رقم {id} في السجل</Link>:null;
}
export type RiskChoice={id:number;risk_code:string;risk_title:string;is_test:boolean;deleted_at:string|null;source_service_id?:number|null};
export function ServiceReviewFields({value,change,risks,riskError}:{value:ServiceReview;change:(next:ServiceReview)=>void;risks:RiskChoice[];riskError:boolean}){
  const riskSelector=(id:string,label:string,onChange:(id:string)=>void)=><label>{label}<select value={id} onChange={e=>onChange(e.target.value)}><option value="">بدون ربط</option>{id&&!risks.some(r=>String(r.id)===id)&&<option value={id}>مرجع سابق · {id} (تحقق منه)</option>}{risks.map(r=><option key={r.id} value={r.id}>{r.risk_code} · {r.risk_title}</option>)}</select></label>;
  function patchRisk(index:number, patch:Partial<RiskEntry>){
    change({...value,risks:value.risks.map((risk,i)=>i===index?{...risk,...patch}:risk)});
  }
  return <>
    <details className={s.fieldset}><summary>نطاق العمل وأثر الانقطاع</summary>
      <div className={ui.fields}>
        <label>نطاق المشروع والأنظمة والبيانات ومواقع التشغيل<textarea value={value.boundary} maxLength={1200} onChange={e=>change({...value,boundary:e.target.value})}/></label>
        <label>الأعمال المتأثرة والمدة المقبولة والبديل<textarea value={value.dependency} maxLength={1200} onChange={e=>change({...value,dependency:e.target.value})}/></label>
        {riskSelector(value.primaryRegisterId,"ربط الخطر الأساسي بسجل المخاطر (اختياري)",id=>change({...value,primaryRegisterId:id}))}{riskError&&<p className={ui.note}>تعذر تحميل سجل المخاطر؛ أعد تحميل الصفحة قبل الربط.</p>}
      </div>
    </details>
    <details className={s.fieldset}><summary>معايير تقييم الخدمة وأدلتها</summary>
      {value.criteria.map((c,i)=>{
        const update=(patch:Partial<typeof c>)=>change({...value,criteria:value.criteria.map((v,n)=>n===i?{...v,...patch}:v)});
        return <section className={s.check} key={c.key}><h4>{c.title||"معيار خاص بالخدمة"}</h4>
          <div className={ui.fields}>
            {c.key.startsWith("custom-")&&<label>اسم المعيار<input value={c.title} maxLength={200} onChange={e=>update({title:e.target.value})}/></label>}
            <label>نتيجة التحقق<select value={c.state} onChange={e=>update({state:e.target.value})}><option value="">اختر النتيجة</option>{Object.entries(reviewStates).map(([k,t])=><option key={k} value={k}>{t}</option>)}</select></label>
            <label>مرجع الدليل أو سبب عدم الانطباق<input value={c.evidence} maxLength={500} onChange={e=>update({evidence:e.target.value})}/></label>
          </div>
          {c.key.startsWith("custom-")&&<button type="button" className={ui.secondary} onClick={()=>change({...value,criteria:value.criteria.filter((_,n)=>i!==n)})}>حذف المعيار</button>}
        </section>;
      })}
      <button type="button" className={ui.secondary} onClick={()=>change({...value,criteria:[...value.criteria,{key:"custom-"+crypto.randomUUID(),title:"",state:"",evidence:""}]})}>إضافة معيار خاص</button>
    </details>
    <section className={s.fieldset}><h3>سيناريوهات مخاطر إضافية</h3>
      {value.risks.map((r,i)=>{
        const field=(k:keyof RiskEntry,label:string,type="text")=><label>{label}<input type={type} value={r[k]} maxLength={k==="registerId"?15:1000} pattern={k==="registerId"?"[1-9][0-9]*":undefined} onChange={e=>patchRisk(i,{[k]:e.target.value})}/></label>;
        const rating=(k:keyof RiskEntry,label:string,likelihood:boolean)=><label>{label}<select value={r[k]} onChange={e=>patchRisk(i,{[k]:e.target.value})}><option value="">اختر الدرجة</option>{(likelihood?likelihoodValues:severityValues).map(([v,t])=><option key={v} value={v}>{!likelihood&&v==="5"?"5 — كارثي":t}</option>)}</select></label>;
        return <fieldset className={s.check} key={i}><legend>خطر إضافي {i+1}</legend>
          <div className={ui.fields}>
            {field("scenario","سيناريو الخطر وأثره")}{rating("likelihood","الاحتمالية الكامنة",true)}{rating("impact","الأثر الكامن",false)}
            <output>الخطر الكامن · {ratingLabel(product(r.likelihood,r.impact))}</output>
            {field("reason","مبرر الاحتمالية والأثر")}{field("treatment","إجراء المعالجة")}{field("owner","مسؤول المعالجة")}{field("due","الموعد","date")}
            {rating("residualLikelihood","الاحتمالية بعد التحقق",true)}{rating("residualImpact","الأثر بعد التحقق",false)}
            <output>الخطر المتبقي · {ratingLabel(product(r.residualLikelihood,r.residualImpact))}</output>
            {field("evidence","الضابط ومرجع التحقق من فعاليته")}{riskSelector(r.registerId,"ربط الخطر بسجل المخاطر (اختياري)",id=>patchRisk(i,{registerId:id}))}
          </div><button type="button" className={ui.secondary} onClick={()=>change({...value,risks:value.risks.filter((_,n)=>n!==i)})}>حذف السيناريو</button>
        </fieldset>;
      })}
      <button type="button" className={ui.secondary} onClick={()=>change({...value,risks:[...value.risks,newRisk()]})}>إضافة سيناريو خطر</button>
    </section>
  </>;
}
export function reviewReport(v:ServiceReview):string[][]{
  const fields=[["نطاق المشروع",v.boundary],["أثر الانقطاع والبديل",v.dependency],["رقم الخطر الأساسي في السجل",v.primaryRegisterId]];
  for(const c of v.criteria)fields.push([c.title,[reviewStates[c.state]||"لم يُقيّم",c.evidence].filter(Boolean).join(" · ")]);
  for(const [i,r] of v.risks.entries()){
    fields.push(["سيناريو إضافي "+(i+1),r.scenario],["الخطر الكامن",ratingLabel(product(r.likelihood,r.impact))],["مبرر التقييم",r.reason],
      ["المعالجة والمسؤول والموعد",[r.treatment,r.owner,r.due].filter(Boolean).join(" · ")],
      ["الخطر المتبقي",ratingLabel(product(r.residualLikelihood,r.residualImpact))],["دليل التحقق",r.evidence],["رقم الخطر في السجل",r.registerId]);
  }
  return fields.filter(([,v])=>v);
}

