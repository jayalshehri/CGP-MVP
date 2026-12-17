import Link from "next/link";
import {useEffect,useState} from "react";
import {supabase} from "@/lib/supabase";
import {formatRiyadhDate} from "@/lib/dates";
import {riskLevel} from "@/lib/register-methods";
import {annual,dueReview,shift,type Cycle} from "@/lib/risk-cycle";
import {ui} from "@/components/registers/RegisterUI";
import s from "./risk.module.css";
type Snapshot={inherent_likelihood:number;inherent_impact:number;residual_likelihood:number;residual_impact:number;risk_method:string;review_comment?:string;review_seq?:number;risk_status?:string;decision_requested_at?:string};
type Log={id:number;actor_name:string;occurred_at:string;entity_type:string;previous_data:Snapshot|null;new_data:Snapshot};
function grade(v:Snapshot|null){
 if(!v)return "—";
 const n=v.residual_likelihood*v.residual_impact||v.inherent_likelihood*v.inherent_impact;
 return n?(v.residual_likelihood?"متبقٍ ":"كامن ")+n+" · "+riskLevel(n,v.risk_method):"غير مقيّم";
}
export default function ReviewTrail({risk,day,manage,admin,save}:{risk:Cycle&{id:number;updated_at:string;decision_requested_at?:string|null};day:string;manage:boolean;admin:boolean;save:(p:Record<string,unknown>)=>Promise<unknown>}){
 const [logs,setLogs]=useState<Log[]>([]),[error,setError]=useState(""),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
 const [links,setLinks]=useState<{control_id:number;evidence_id:number|null}[]>([]);
 const [linkError,linkFail]=useState(false);
 useEffect(()=>{let live=true;async function read(){
  const g=await supabase.from("applied_risk_guards").select("applied_id").eq("risk_id",risk.id).is("removed_at",null);
  if(g.error)throw g.error;
  if(!g.data.length){if(live)setLinks([]);return}
  const c=await supabase.from("control_protection_links").select("control_id,evidence_id").in("applied_id",g.data.map(x=>x.applied_id));
  if(c.error)throw c.error;
  if(live)setLinks(c.data);
 }void read().catch(()=>{if(live)linkFail(true)});return()=>{live=false}},[risk.id,risk.updated_at]);
 const due=dueReview(risk,day);
 useEffect(()=>{let active=true;void supabase.from("grc_audit_events").select("id,actor_name,occurred_at,previous_data,new_data,entity_type").eq("entity_id",String(risk.id)).in("entity_type",["cyber_risk_assessment","cyber_risk_review"]).order("id",{ascending:false}).limit(100).then(({data,error})=>{if(active){setLogs(data||[]);setFailed(!!error)}});return()=>{active=false}},[risk.id,risk.updated_at]);
 return <section className={s.cycle}><strong>المراجعة والمتابعة</strong>
 <p>{risk.sensitive_system?"نظام حساس · ":""}{due?((due<=day?"مستحقة · ":"الموعد الأقرب · ")+formatRiyadhDate(due)):"لم يُحدّد موعد"}{annual(risk,day)?" · يلزم تقييم سنوي":""}</p>
 {risk.reviewed_on&&<p>آخر مراجعة {formatRiyadhDate(risk.reviewed_on)} · {risk.review_comment}</p>}
 {manage&&risk.risk_status!=="closed"&&<details><summary>توثيق مراجعة</summary><form className={ui.fields} onSubmit={async e=>{
 e.preventDefault();const f=new FormData(e.currentTarget);setBusy(true);setError("");
 try{await save({review_seq:(risk.review_seq||0)+1,review_outcome:f.get("result"),review_comment:String(f.get("note")).trim(),next_review_date:f.get("next")});setError("حُفظت المراجعة");}
 catch{setError("تعذّر الحفظ. تحقق من الموعد والصلاحية وحدّث السجل.")}finally{setBusy(false)}
 }}>
 <label>النتيجة<select name="result"><option value="confirmed">استمرار المتابعة</option><option value="reassess">إعادة تقييم مطلوبة</option>{admin&&risk.decision_requested_at&&risk.risk_status!=="accepted"&&<option value="returned">إعادة طلب القبول للتصحيح</option>}</select></label>
 <label>المراجعة القادمة<input type="date" required name="next" min={new Date(Date.parse(day)+86400000).toISOString().slice(0,10)} max={risk.sensitive_system?shift(day,1):undefined}/></label>
 <label>النتيجة ومبررها<textarea name="note" required maxLength={1500}/></label><button disabled={busy} className={ui.primary}>حفظ المراجعة</button><span role="status">{error}</span></form></details>}
 {linkError?<small>تعذّر تحميل روابط الضوابط</small>:links.length>0&&<details><summary>الضوابط المرتبطة بالحماية المطبقة</summary>{links.map((l,i)=><article key={i}><Link href={"/controls/"+l.control_id}>فتح الضابط رقم {l.control_id}</Link> · {l.evidence_id?"مرجع الدليل "+l.evidence_id:"دون دليل مرتبط"}</article>)}</details>}
 <details><summary>تاريخ الدرجات والقرارات</summary>{failed?"تعذّر تحميل التاريخ":!logs.length?"لا توجد أحداث متاحة ضمن صلاحياتك":logs.map(l=><article key={l.id}><small>{formatRiyadhDate(l.occurred_at)} · {l.actor_name||"النظام"}</small><div>{l.entity_type==="cyber_risk_assessment"?grade(l.previous_data)+" ← "+grade(l.new_data):l.previous_data?.review_seq!==l.new_data.review_seq?l.new_data.review_comment:l.new_data.risk_status==="accepted"?"توثيق قبول":l.new_data.decision_requested_at?"طلب قبول":"تحديث السجل أو الخطة"}</div></article>)}{logs.length===100&&<small>آخر ١٠٠ حدث متاح</small>}</details></section>;
}
