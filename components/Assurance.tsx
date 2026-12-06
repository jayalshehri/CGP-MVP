"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { requireProfile } from "@/lib/auth";
import { formatRiyadhDate, formatRiyadhDateTime, riyadhIsoDate } from "@/lib/dates";
import { likelihoodValues, nfcrmLevel } from "@/lib/register-methods";
import { riskImpactValues } from "@/lib/risk-register";
import { executionLabels } from "@/lib/project-security";
import { protectionRegisterRoles, protectionRegisterTitle } from "@/lib/protection-register";
import s from "./Assurance.module.css";

type Person={user_id:string;display_name:string|null};
type Applied={id:number;name_ar:string;owner_id:string;implementation_scope:string;implementation_state:string;verification_state:string;
  verification_date:string|null;review_due:string;verification_reason:string|null};
type Evidence={id:number;evidence_name:string|null;file_name:string|null;version_number:number;uploaded_by:string|null;status:string;project_id:number|null;
  project_requirement_id:number|null;is_current:boolean};
type Requirement={project_id:number;requirement_id:number;security_owner:string|null;security_due:string|null;security_state:keyof typeof executionLabels;
  cybersecurity_projects:{name_ar:string};cybersecurity_requirements:{title_ar:string}};
type Use={id:number;assessment_item_id:number;evidence_id:number;title:string;evidence_version:number;evidence_from:string|null;evidence_until:string|null;
  evidence_date:string|null;use_scope:string;decision:string;decision_reason:string|null;reviewed_at:string|null;removed_at:string|null;
  assessment_items?:{control_code:string;title_ar:string;assessment_cycles:{scope_name:string;framework_version:string;frameworks:{code:string}}}};
type MapControl={id:number;control_code:string;frameworks:{code:string;version:string}};
type Linked={id:number;applied_id:number;applied_controls:Applied};
type Treatment={id:number;project_id:number;requirement_id:number;target_likelihood:number|null;target_impact:number|null;cybersecurity_project_requirements:Requirement};
type RiskCheck={id:number;current_likelihood:number;current_impact:number;target_likelihood:number;target_impact:number;residual_likelihood:number;
  residual_impact:number;reason:string;reviewed_at:string;evidence_id:number};
type Observation={id:number;cycle_id:number;control_id:number;owner_id:string;title:string;audit_scope:string;framework_code:string;framework_version:string;period_start:string;
  period_end:string;project_id:number;requirement_id:number;state:string;due_on:string;decision_note:string|null;reviewed_at:string|null;
  control_review_cycles?:{reviewer_id:string;status:string}|null};
type ScopeInfo={id:number;framework_id:number;scope_name:string;framework_version:string;status:string;reviewer_id:string|null;assessor_id:string|null};
type Values=Record<string,unknown>;
type Command=(action:string,d:Values)=>Promise<boolean>;
const teamRoles=["admin","cybersecurity_team"];
const stateName:Record<string,string>={planned:"مخطط",in_progress:"جارٍ التنفيذ",implemented:"مطبّق",not_verified:"لم يُتحقق منه",
 verified:"تم التحقق",returned:"أُعيد للاستكمال",pending:"بانتظار قرار",sufficient:"كافٍ لهذا النطاق",insufficient:"غير كافٍ لهذا النطاق",
 open:"مفتوحة",working:"قيد المعالجة",to_verify:"بانتظار التحقق",closed:"مغلقة"};
const errors:Record<string,string>={ac_forbidden:"الإجراء غير متاح ضمن صلاحياتك.",ac_assessment_scope:"يجب أن تكون مكلّفًا في دورة تقييم مفتوحة.",
 ac_independent:"الإجراء يحتاج صاحب الصلاحية المناسب، ولا يجوز لمقدم الدليل اعتماد دليله.",ac_scope:"تحقق من السجل المحدد وحالته.",
 ac_owner:"اختر مسؤولًا نشطًا وموعدًا صالحًا.",ac_project:"اختر متطلبًا حاليًا من المشروع.",ac_project_unverified:"تحقق من تنفيذ متطلب المشروع أولًا.",
 ac_evidence:"اختر دليلًا موجودًا ومتاحًا لك في السجل.",ac_review_proof:"يلزم دليل مقبول للمتطلب نفسه بعد تحقق مستقل، وتقييم 5×5 حالي مسجّل للخطر.",
 ac_reason:"اكتب مبررًا واضحًا للقرار.",ac_audit_cycle:"لا يمكن تسجيل الإجراء في دورة ملغاة.",ac_decided:"القرار موثق بالفعل. لا يمكن الكتابة فوقه."};
function msg(e:unknown){const detail=e&&typeof e==="object"&&"message" in e?String(e.message):"";
 return Object.entries(errors).find(([k])=>detail.includes(k))?.[1]??"تعذّر إكمال الإجراء. حدّث الصفحة وأعد المحاولة.";}
const val=(d:FormData,key:string)=>String(d.get(key)??"").trim();
const num=(d:FormData,key:string)=>Number(val(d,key))||null;
const tableRows=<T,>(r:{data:unknown;error:unknown}):T[]=>{if(r.error)throw r.error;return (r.data??[]) as T[];};
const appliedFields="id,name_ar,owner_id,implementation_scope,implementation_state,verification_state,verification_date,review_due,verification_reason";
const reqFields="project_id,requirement_id,security_owner,security_due,security_state,cybersecurity_requirements(title_ar),cybersecurity_projects(name_ar)";
const evidenceFields="id,evidence_name,file_name,version_number,uploaded_by,status,project_id,project_requirement_id,is_current";
const evidenceTitle=(e:Evidence)=>e.evidence_name??e.file_name??`دليل #${e.id}`;
const status=(x:string)=>stateName[x]??x;
const peopleQuery=()=>supabase.from("profiles").select("user_id,display_name").eq("is_active",true).in("role",["admin","cybersecurity_team","control_owner"]).order("display_name").limit(400);
const reqQuery=()=>supabase.from("cybersecurity_project_requirements").select(reqFields).eq("security_current",true).order("project_id").limit(350);
const appliedQuery=()=>supabase.from("applied_controls").select(appliedFields).order("name_ar").limit(350);
type Auth={id:string;team:boolean};
function usePanel<T>(load:(a:Auth)=>Promise<T>){
 const [value,setValue]=useState<T|null>(null),[auth,setAuth]=useState<Auth|null>(null),[fail,setFail]=useState(false),[loading,setLoading]=useState(true);
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const refresh=useCallback(async()=>{try{const {user,profile}=await requireProfile(protectionRegisterRoles);
  const next={id:user.id,team:teamRoles.includes(profile.role)};const data=await load(next);setAuth(next);setValue(data);setFail(false);
 }catch{setFail(true);}finally{setLoading(false);}},[load]);
 useEffect(()=>{const timeout=setTimeout(()=>void refresh(),0);return ()=>clearTimeout(timeout);},[refresh]);
 async function command(action:string,data:Values){
  if(busy)return false;setBusy(true);setNotice("");setError("");
  try{const result=action==="document_control_protection"
    ? await supabase.rpc(action,data)
    : await supabase.rpc("cgp_assurance",{p_action:action,p_data:data});if(result.error)throw result.error;
   await refresh();setNotice("تم الحفظ.");return true;
  }catch(e){setError(msg(e));return false;}finally{setBusy(false);}
 }
 return {value,auth,busy,command,refresh,fail,loading,error,notice};
}
type State<T>=ReturnType<typeof usePanel<T>>;
function PanelBody<T>({state,children}:{state:State<T>;children:ReactNode}){
 if(state.loading)return <p role="status" className={s.note}>جارٍ التحميل…</p>;
 if(state.fail)return <p role="alert" className={s.error}>تعذّر التحميل أو أن السجل خارج صلاحيتك. <button type="button" onClick={()=>void state.refresh()}>إعادة المحاولة</button></p>;
 return <div className={s.panel}>
  {state.error&&<p role="alert" className={s.error}>{state.error}</p>}
  {state.notice&&<p role="status" className={s.notice}>{state.notice}</p>}
  {children}
 </div>;
}
export function AssuranceSection({label,children}:{label:string;children:ReactNode}){
 const [open,setOpen]=useState(false);
 return <details className={s.section} onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary>{label}</summary>{open&&children}
 </details>;
}
function F({label,children}:{label:string;children:ReactNode}){return <label className={s.field}>{label}{children}</label>;}
function Reason({label="المبرر"}:{label?:string}){return <F label={label}><textarea name="reason" required rows={2} maxLength={1500}/></F>;}
function Badge({value}:{value:string}){return <span className={s.tag} data-tone={["verified","closed","sufficient"].includes(value)?"good":
 ["pending","insufficient","returned","to_verify"].includes(value)?"warn":undefined}>{status(value)}</span>;}
function Form({label,busy,onSubmit,children,button}:{label:string;busy:boolean;onSubmit:(d:FormData)=>void;children:ReactNode;button?:string}){
 function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(!busy)onSubmit(new FormData(e.currentTarget,(e.nativeEvent as SubmitEvent).submitter));
 }
 return <form aria-label={label} className={s.form} onSubmit={submit}><fieldset disabled={busy}>
  {children}{button&&<div><button type="submit" className="cgp-primary-button">{button}</button></div>}
 </fieldset></form>;
}
function ASelect({items}:{items:Applied[]}){return <F label="الضابط المطبّق"><select name="applied" required><option value="">اختر من السجل</option>
 {items.map(x=><option key={x.id} value={x.id}>{x.name_ar}</option>)}</select></F>;}
function RSelect({items}:{items:Requirement[]}){return <F label="متطلب المشروع"><select name="req" required><option value="">اختر متطلبًا</option>
 {items.map(x=><option key={x.requirement_id} value={`${x.project_id}:${x.requirement_id}`}>{x.cybersecurity_projects.name_ar} — {x.cybersecurity_requirements.title_ar}</option>)}
 </select></F>;}
function ESelect({items}:{items:Evidence[]}){return <F label="إصدار الدليل"><select name="evidence" required><option value="">اختر دليلًا موجودًا</option>
 {items.map(x=><option key={x.id} value={x.id}>{evidenceTitle(x)} · إصدار {x.version_number}</option>)}</select></F>;}
function reqId(d:FormData){const [project_id,requirement_id]=val(d,"req").split(":").map(Number);return {project_id,requirement_id};}
function Named({items,id}:{items:Person[];id:string|null}){return <>{id?items.find(x=>x.user_id===id)?.display_name??"مسؤول مسند":"غير معيّن"}</>;}
function Unlink({busy,command,kind,id,item}:{busy:boolean;command:Command;kind:string;id:number;item?:number}){
 return <button type="button" disabled={busy} onClick={()=>void command("unlink",{kind,id,item_id:item})}>فك الربط</button>;
}
function NewControl({people,busy,create,children}:{people:Person[];busy:boolean;create:(d:Values)=>Promise<unknown>;children?:ReactNode}){
 return <Form label="تسجيل ضابط مطبّق" busy={busy} button="حفظ الإجراء" onSubmit={d=>void create({name:val(d,"name"),scope:val(d,"scope"),owner_id:val(d,"owner"),due:val(d,"due"),evidence_id:num(d,"evidence")})}>
  <F label="اسم الإجراء الفعلي"><input name="name" required maxLength={180}/></F>
  <F label="نطاق التنفيذ"><textarea name="scope" required maxLength={1200} rows={2}/></F>
  <div className={s.grid}><F label="المسؤول"><select name="owner" required defaultValue={people.length===1?people[0].user_id:""}><option value="">اختر المسؤول</option>
   {people.map(x=><option key={x.user_id} value={x.user_id}>{x.display_name??"حساب دون اسم"}</option>)}</select></F>
   <F label="موعد المراجعة"><input name="due" type="date" lang="en-GB" dir="ltr" required/></F></div>{children}
 </Form>;
}
export function AppliedRegister(){
 const load=useCallback(async(a:Auth)=>{const [p,owners]=await Promise.all([appliedQuery(),a.team?peopleQuery():null]);
  return {rows:tableRows<Applied>(p),people:owners?tableRows<Person>(owners):[]};},[]);
 const state=usePanel(load);const [open,setOpen]=useState(false),[selected,setSelected]=useState<number|null>(null);
 const [search,setSearch]=useState(""),[due,setDue]=useState(false);
 useEffect(()=>{const id=setTimeout(()=>{const q=new URLSearchParams(location.search);setSearch(q.get("q")??"");
  setDue(q.get("due")==="1"); const item=Number(q.get("id"));if(item>0)setSelected(item);},0);return ()=>clearTimeout(id);},[]);
 function filters(q:string,d:boolean){setSearch(q);setDue(d);const url=new URL(location.href);
  if(q)url.searchParams.set("q",q);else url.searchParams.delete("q");
  if(d)url.searchParams.set("due","1");else url.searchParams.delete("due");history.replaceState(null,"",url);}
 const today=riyadhIsoDate();
 const rows=(state.value?.rows??[]).filter(x=>[x.name_ar,x.implementation_scope].join(" ").toLowerCase().includes(search.trim().toLowerCase())
  &&(!due||x.review_due<today)).sort((a,b)=>a.review_due.localeCompare(b.review_due));
 const item=state.value?.rows.find(x=>x.id===selected);
 return <main dir="rtl" className={s.panel} style={{paddingBlock:16}}>
  <div className={s.head}><div><h1 className={s.title}>{protectionRegisterTitle}</h1><p className={s.note}>وثّق إجراءات الحماية الفعلية، مثل تشفير الأجهزة، وتابع نطاقها وحالة التحقق منها.</p></div>
   {state.auth?.team&&<button type="button" className="cgp-primary-button" onClick={()=>setOpen(v=>!v)}>{open?"إلغاء الإضافة":"تسجيل إجراء حماية"}</button>}</div>
  <PanelBody state={state}>
   {open&&state.auth?.team&&<NewControl people={state.value?.people??[]} busy={state.busy} create={async d=>{if(await state.command("create_control",d))setOpen(false);}}/>}
   <div className={s.grid}><F label="بحث في إجراءات الحماية"><input value={search} onChange={e=>filters(e.target.value,due)}/></F>
     <label className={s.meta}><input type="checkbox" checked={due} onChange={e=>filters(search,e.target.checked)}/>المراجعات المتأخرة فقط</label></div>
   {!rows.length?<p className={s.note}>لا توجد إجراءات مطابقة. سجّل فعلًا قائمًا أو مخططًا لتوثيق نطاقه.</p>:
    <table className={s.table}><thead><tr>{["الإجراء","الحالة","المسؤول","المراجعة","التفاصيل"].map(x=><th key={x}>{x}</th>)}</tr></thead>
     <tbody>{rows.map(x=><tr key={x.id}><td data-label="الإجراء">{x.name_ar}</td><td data-label="الحالة"><Badge value={x.implementation_state}/></td>
      <td data-label="المسؤول"><Named items={state.value?.people??[]} id={x.owner_id}/></td><td data-label="المراجعة">{formatRiyadhDate(x.review_due)}{x.review_due<today&&" · متأخرة"}</td>
      <td data-label="التفاصيل"><button type="button" aria-expanded={selected===x.id} onClick={()=>setSelected(selected===x.id?null:x.id)}>
       {selected===x.id?"إخفاء التفاصيل":"فتح الإجراء"}</button></td></tr>)}</tbody></table>}
   {item&&<ProtectionRecord item={item} auth={state.auth} busy={state.busy} command={state.command}/>}
  </PanelBody>
 </main>;
}

function ProtectionRecord({item,auth,busy,command}:{item:Applied;auth:Auth|null;busy:boolean;command:Command}){
 return <article className={s.section} aria-label={item.name_ar}><h2 className={s.title}>{item.name_ar}</h2><p>{item.implementation_scope}</p>
    <div className={s.meta}><Badge value={item.verification_state}/>آخر تحقق {formatRiyadhDate(item.verification_date)}</div>
    {item.verification_reason&&<p>{item.verification_reason}</p>}
    {auth?.id===item.owner_id&&<Form label="تحديث التنفيذ" busy={busy} button="حفظ حالة التنفيذ"
     onSubmit={d=>void command("implementation",{applied_id:item.id,outcome:val(d,"state")})}>
     <F label="التنفيذ"><select name="state" defaultValue={item.implementation_state}>
      {["planned","in_progress","implemented"].map(x=><option key={x} value={x}>{status(x)}</option>)}</select></F>
    </Form>}
    {auth?.team&&auth.id!==item.owner_id&&item.implementation_state==="implemented"&&
     <Form label="تحقق الإجراء" busy={busy} button="تسجيل قرار التحقق"
      onSubmit={d=>void command("verify_control",{applied_id:item.id,outcome:val(d,"state"),due:val(d,"due"),reason:val(d,"reason")})}>
      <div className={s.grid}><F label="قرار التحقق"><select name="state"><option value="verified">تم التحقق</option><option value="returned">إعادة للاستكمال</option></select></F>
       <F label="المراجعة التالية"><input name="due" type="date" defaultValue={item.review_due} dir="ltr" required/></F></div><Reason/>
     </Form>}
   </article>;
}

type ControlProof = {id:number; evidence_name?:string|null; file_name?:string|null; is_current?:boolean};
type ProtectionLink = {applied_id:number; evidence_id:number|null; applied_controls:Applied};

export function ControlProtection({controlId,evidence,readOnly}:{controlId:number;evidence:ControlProof[];readOnly:boolean}){
 const load=useCallback(async(actor:Auth)=>{
  const [linked,available,owners]=await Promise.all([
   supabase.from("control_protection_links").select(`applied_id,evidence_id,applied_controls!inner(${appliedFields})`).eq("control_id",controlId),
   appliedQuery(),actor.team?peopleQuery():null,
  ]);
  return {links:tableRows<ProtectionLink>(linked),available:tableRows<Applied>(available),
   people:owners?tableRows<Person>(owners):[{user_id:actor.id,display_name:"أنا"}]};
 },[controlId]);
 const state=usePanel(load);
 const requestId=useRef<string|null>(null);
 const [mode,setMode]=useState<"new"|"link"|null>(null);
 async function save(data:Values){
  requestId.current??=crypto.randomUUID();
  if(await state.command("document_control_protection",{p_control:controlId,p_request:requestId.current,p_data:data})){
   requestId.current=null;
   setMode(null);
  }
 }
 const proofField=<F label="الدليل المرتبط"><select name="evidence"><option value="">اختياري</option>
  {evidence.filter(e=>e.is_current).map(e=><option key={e.id} value={e.id}>{e.evidence_name||e.file_name||e.id}</option>)}</select></F>;
 return <PanelBody state={state}>
  {state.value?.links.length===0&&<p>لم يُوثّق إجراء حماية لهذا الضابط بعد.</p>}
  {state.value?.links.map(link=>{
   const proof=evidence.find(e=>e.id===link.evidence_id);
   return <div key={link.applied_id}><ProtectionRecord item={link.applied_controls} auth={readOnly?null:state.auth} busy={state.busy} command={state.command}/>
    {proof&&<a href={`#control-evidence-${proof.id}`}>الدليل · {proof.evidence_name||proof.file_name||proof.id}</a>}</div>;
  })}
  {!readOnly&&state.value&&<>
   <div className={s.head}>
    <button type="button" disabled={state.busy} aria-expanded={mode==="new"} onClick={()=>setMode(mode==="new"?null:"new")}>توثيق إجراء حماية</button>
    {!!state.value.available.length&&<button type="button" disabled={state.busy} aria-expanded={mode==="link"} onClick={()=>setMode(mode==="link"?null:"link")}>ربط إجراء قائم أو تحديث دليله</button>}
   </div>
   {mode==="new"&&<NewControl people={state.value.people} busy={state.busy} create={save}>{proofField}</NewControl>}
   {mode==="link"&&<Form label="ربط إجراء بالضابط" busy={state.busy} button="حفظ الربط" onSubmit={d=>void save({applied_id:num(d,"applied"),evidence_id:num(d,"evidence")})}>
    <ASelect items={state.value.available}/>{proofField}</Form>}
  </>}
 </PanelBody>;
}

export function AssessmentAssurance({itemId,controlId,cycle,actor,role}:{itemId:number;controlId:number;cycle:ScopeInfo;actor:string;role:string}){
 if(!teamRoles.includes(role))return null;
 return <AssuranceSection label="الضوابط المطبّقة وكفاية الأدلة">
  <AssessmentLinks itemId={itemId} controlId={controlId} cycle={cycle} actor={actor}/>
 </AssuranceSection>;
}
function AssessmentLinks({itemId,controlId,cycle,actor}:{itemId:number;controlId:number;cycle:ScopeInfo;actor:string}){
 const load=useCallback(async()=>{
  const [links,uses,controls,docs,maps,fw]=await Promise.all([
   supabase.from("applied_assessments").select(`id,applied_id,applied_controls(${appliedFields})`).eq("assessment_item_id",itemId).is("removed_at",null),
   supabase.from("applied_evidence_uses").select("*").eq("assessment_item_id",itemId).order("id"),
   appliedQuery(),supabase.from("evidence").select(evidenceFields).order("id",{ascending:false}).limit(350),
   supabase.from("control_framework_links").select("id,source_control_id,target_control_id,coverage_type,relationship_type,source_note,validation_status")
    .or(`source_control_id.eq.${controlId},target_control_id.eq.${controlId}`).eq("validation_status","approved").limit(40),
   supabase.from("frameworks").select("code").eq("id",cycle.framework_id).single(),
  ]);
  const approved=tableRows<{id:number;source_control_id:number;target_control_id:number;source_note:string|null;coverage_type:string;relationship_type:string}>(maps);
  const ids=[...new Set(approved.flatMap(m=>[m.source_control_id,m.target_control_id]))];
  const mapControls=ids.length?tableRows<MapControl>(await supabase.from("controls").select("id,control_code,frameworks(code,version)").in("id",ids)):[];
  if(fw.error)throw fw.error;
  return {links:tableRows<Linked>(links),uses:tableRows<Use>(uses),controls:tableRows<Applied>(controls),docs:tableRows<Evidence>(docs),
   maps:approved,mapControls,framework:fw.data.code};
 },[controlId,itemId,cycle.framework_id]);
 const state=usePanel(load);const data=state.value;
 const active=!["approved","closed","completed"].includes(cycle.status)&&(cycle.assessor_id===actor||cycle.reviewer_id===actor);
 const canReview=active&&cycle.status==="under_review"&&cycle.reviewer_id===actor;
 return <PanelBody state={state}>
  <p className={s.note}>نطاق التقييم {cycle.scope_name} · إصدار الإطار <bdi>{data?.framework} {cycle.framework_version}</bdi>. لا يغيّر الربط أو قرار كفاية الدليل نتيجة التقييم تلقائيًا.</p>
  <section><h3>الضوابط المطبّقة</h3>
   {!data?.links.length&&<p className={s.note}>لم يُربط إجراء فعلي بهذا التقييم بعد.</p>}
   {data?.links.map(x=><div className={s.row} key={x.id}><Link href={`/applied-controls?id=${x.applied_id}`}>{x.applied_controls.name_ar}</Link>
     <div className={s.meta}><Badge value={x.applied_controls.verification_state}/>{x.applied_controls.implementation_scope}</div>
     {active&&<Unlink busy={state.busy} command={state.command} id={x.id} item={itemId} kind="assessment"/>}</div>)}
   {active&&data&&<details><summary>ربط بضابط مطبّق</summary><Form label="ربط ضابط مطبّق" busy={state.busy} button="ربط الإجراء"
    onSubmit={d=>void state.command("assessment_link",{item_id:itemId,applied_id:num(d,"applied")})}><ASelect items={data.controls}/></Form></details>}
  </section>
  <section><h3>كفاية الأدلة لهذا التقييم</h3>
   {!data?.uses.length&&<p className={s.note}>لا توجد أدلة مرتبطة لهذا النطاق.</p>}
   {data?.uses.map(u=>{const e=data.docs.find(x=>x.id===u.evidence_id);return <article className={s.row} key={u.id}>
    <div className={s.head}><h3>{u.title} · إصدار {u.evidence_version}</h3><Badge value={u.decision}/></div>
    <p>{u.use_scope}</p><p className={s.meta}>تاريخ الدليل {formatRiyadhDateTime(u.evidence_date)} · الفترة {formatRiyadhDate(u.evidence_from)} – {formatRiyadhDate(u.evidence_until)}</p>
    {u.removed_at&&<p>فُك الربط · حُفظ القرار السابق في السجل</p>}
    {u.decision_reason&&<p>{u.decision_reason} · {formatRiyadhDateTime(u.reviewed_at)}</p>}
    {e&&<Link href={e.project_id?`/roadmap/${e.project_id}?tab=security`:`/evidence?evidence=${e.id}`}>فتح سياق الدليل</Link>}
    {active&&!u.removed_at&&(u.decision==="pending"||canReview)&&<details><summary>إجراءات الربط</summary>
     <Unlink busy={state.busy} command={state.command} id={u.id} item={itemId} kind="evidence"/></details>}
    {canReview&&!u.removed_at&&u.decision==="pending"&&e?.uploaded_by&&e.uploaded_by!==actor&&
     <Form label="مراجعة كفاية الدليل" busy={state.busy} button="حفظ قرار الكفاية"
      onSubmit={d=>void state.command("evidence_review",{id:u.id,item_id:itemId,outcome:val(d,"decision"),reason:val(d,"reason")})}>
      <F label="القرار لهذا النطاق"><select name="decision"><option value="sufficient">كافٍ</option><option value="insufficient">غير كافٍ</option></select></F><Reason/>
     </Form>}
   </article>;})}
   {active&&data&&<details><summary>ربط دليل موجود</summary><Form label="ربط دليل موجود" busy={state.busy} button="ربط إصدار الدليل"
    onSubmit={d=>void state.command("evidence_link",{item_id:itemId,evidence_id:num(d,"evidence"),scope:val(d,"scope")})}>
    <ESelect items={data.docs}/><F label="نطاق استخدام الإصدار في التقييم"><input name="scope" required maxLength={1200}/></F>
   </Form></details>}
  </section>
  {!!data?.maps.length&&<details><summary>المواءمات المعتمدة ومراجعها</summary>
   <p className={s.note}>عرض مرجعي فقط. المواءمة الجزئية لا تثبت الالتزام الكامل.</p>
   <Link href="/mappings">فتح خريطة المواءمة لعرض المصدر وإصدارات الأطر والتغطية</Link>
   {data.maps.map(m=><div className={s.row} key={m.id}>
    <p>{[m.source_control_id,m.target_control_id].map((id,index)=>{const c=data.mapControls.find(x=>x.id===id);
     return <span key={id}>{index?" ← ":""}<bdi>{c?`${c.frameworks.code} ${c.frameworks.version} · ${c.control_code}`:"مرجع غير متاح"}</bdi></span>;})}</p>
    <p>{({reference:"مرجعية",partial:"جزئية",supports:"داعمة",equivalent:"مكافئة"} as Record<string,string>)[m.coverage_type]??"غير محددة"} · {m.source_note??"لم يُوثق مصدر في السجل"}</p>
   </div>)}
  </details>}
 </PanelBody>;
}

export function ProjectApplied({projectId,requirementId}:{projectId:number;requirementId:number}){
 const load=useCallback(async()=>{
  const [links,applied,people]=await Promise.all([supabase.from("applied_project_links").select(`id,applied_id,applied_controls(${appliedFields})`)
   .eq("project_id",projectId).eq("requirement_id",requirementId).is("removed_at",null),appliedQuery(),peopleQuery()]);
  return {links:tableRows<Linked>(links),applied:tableRows<Applied>(applied),people:tableRows<Person>(people)};
 },[projectId,requirementId]);
 const state=usePanel(load),data=state.value,base={project_id:projectId,requirement_id:requirementId};
 return <PanelBody state={state}>
  <p className={s.note}>اربط ما تحقق تنفيذه بالإجراء التشغيلي الفعلي. لا يُنشأ متطلب مشروع جديد.</p>
  {!data?.links.length&&<p>لا توجد ضوابط مطبّقة مرتبطة بعد.</p>}
  {data?.links.map(x=><div className={s.row} key={x.id}><Link href={`/applied-controls?id=${x.applied_id}`}>{x.applied_controls.name_ar}</Link>
   <Unlink command={state.command} busy={state.busy} id={x.id} kind="project"/></div>)}
  {data&&<><Form label="ربط الإجراء القائم" button="ربط ضابط قائم" busy={state.busy}
   onSubmit={d=>void state.command("project_link",{...base,applied_id:num(d,"applied")})}><ASelect items={data.applied}/></Form>
   <details><summary>تسجيل ضابط مطبّق جديد وربطه</summary>
    <NewControl people={data.people} busy={state.busy} create={d=>state.command("create_project_control",{...base,...d})}/></details></>}
 </PanelBody>;
}
export function AssetAssurance({assetId}:{assetId:number}){
 const load=useCallback(async()=>{
  const [links,a]=await Promise.all([supabase.from("applied_asset_links").select(`id,applied_id,confirmed,scope_note,applied_controls(${appliedFields})`)
    .eq("asset_id",assetId).is("removed_at",null),appliedQuery()]);
  return {links:tableRows<Linked&{confirmed:boolean;scope_note:string}>(links),applied:tableRows<Applied>(a)};
 },[assetId]);
 const state=usePanel(load),data=state.value;
 return <PanelBody state={state}>
  {!data?.links.some(x=>x.confirmed)&&<p className={s.note}>التغطية غير مؤكدة.</p>}
  {data?.links.map(x=><div className={s.row} key={x.id}><Link href={`/applied-controls?id=${x.applied_id}`}>{x.applied_controls.name_ar}</Link>
   <p>{x.confirmed?"تغطية مؤكدة لهذا الأصل":"التغطية غير مؤكدة"} · {x.scope_note}</p>
   {state.auth?.team&&<Unlink command={state.command} busy={state.busy} id={x.id} kind="asset"/>}</div>)}
  {state.auth?.team&&data&&<Form label="ربط الأصل بإجراء" button="ربط نطاق التغطية" busy={state.busy}
   onSubmit={d=>void state.command("asset_link",{asset_id:assetId,applied_id:num(d,"applied"),confirmed:d.has("confirmed"),reason:val(d,"reason")})}>
   <ASelect items={data.applied}/><Reason label="مرجع الجرد أو سبب عدم تأكيد التغطية"/>
   <label className={s.meta}><input type="checkbox" name="confirmed"/>تحققت من تغطية هذا الأصل في الجرد</label>
  </Form>}
 </PanelBody>;
}
const treatmentsFields=`id,project_id,requirement_id,target_likelihood,target_impact,cybersecurity_project_requirements(${reqFields})`;
const resultScore=(l:number,i:number)=>`${nfcrmLevel(l*i)} · ${l} × ${i} = ${l*i}/25`;
export function RiskAssurance({riskId,nfcrm,onReviewed,reviewEnabled=true}:{riskId:number;nfcrm:boolean;onReviewed?:()=>void;reviewEnabled?:boolean}){
 const load=useCallback(async(a:Auth)=>{
  if(!a.team)return null;
  const [x,y,z,applied,req,people,ev]=await Promise.all([
   supabase.from("applied_risk_guards").select(`id,applied_id,applied_controls(${appliedFields})`).eq("risk_id",riskId).is("removed_at",null),
   supabase.from("applied_risk_treatments").select(treatmentsFields).eq("risk_id",riskId).is("removed_at",null),
   supabase.from("applied_risk_reassessments").select("*").eq("risk_id",riskId).order("id",{ascending:false}),
   appliedQuery(),reqQuery(),peopleQuery(),supabase.from("evidence").select(evidenceFields).not("project_id","is",null).eq("is_current",true).eq("status","accepted").limit(350),
  ]);
  return {guards:tableRows<Linked>(x),treatments:tableRows<Treatment>(y),checks:tableRows<RiskCheck>(z),controls:tableRows<Applied>(applied),
   requirements:tableRows<Requirement>(req),people:tableRows<Person>(people),evidence:tableRows<Evidence>(ev)};
 },[riskId]);
 const state=usePanel(load),data=state.value;
 const last=data?.checks[0];
 return <PanelBody state={state}>
  {!state.auth?.team?<p className={s.note}>قرارات الربط وإعادة التقييم متوفرة لفريق الأمن السيبراني.</p>:<>
   {last&&<div className={s.row}><h3>آخر إعادة تقييم موثّقة</h3>
    <p>الدرجة السابقة وقت القرار {resultScore(last.current_likelihood,last.current_impact)} · المستهدف {resultScore(last.target_likelihood,last.target_impact)}</p>
    <p>المتبقي بعد التحقق {resultScore(last.residual_likelihood,last.residual_impact)}</p>
    <p>{last.reason} · دليل #{last.evidence_id} · {formatRiyadhDateTime(last.reviewed_at)}</p>
    {!!data?.checks.slice(1).length&&<details><summary>قرارات سابقة</summary>{data.checks.slice(1).map(x=>
     <p key={x.id}>{formatRiyadhDateTime(x.reviewed_at)} · {resultScore(x.residual_likelihood,x.residual_impact)} · {x.reason}</p>)}</details>}
   </div>}
   <section><h3>حماية قائمة</h3>
    {!data?.guards.length&&<p>لا توجد حماية مرتبطة.</p>}
    {data?.guards.map(x=><div className={s.row} key={x.id}>
     <Link href={`/applied-controls?id=${x.applied_id}`}>{x.applied_controls.name_ar}</Link>
     <div className={s.meta}><Badge value={x.applied_controls.implementation_state}/><Badge value={x.applied_controls.verification_state}/></div>
     <Unlink command={state.command} busy={state.busy} id={x.id} kind="risk_guard"/>
    </div>)}
    {data&&<details><summary>ربط حماية قائمة</summary><Form label="ربط حماية قائمة" button="ربط الحماية" busy={state.busy}
     onSubmit={d=>void state.command("risk_guard",{risk_id:riskId,applied_id:num(d,"applied")})}><ASelect items={data.controls.filter(x=>x.implementation_state==="implemented")}/></Form></details>}
   </section>
   <section><h3>معالجات مرتبطة بالمشاريع</h3>
    {!data?.treatments.length&&<p>لا توجد معالجة مرتبطة بمتطلب مشروع.</p>}
    {data?.treatments.map(x=>{const item=x.cybersecurity_project_requirements;
     const good=data.evidence.filter(d=>d.project_id===x.project_id&&d.project_requirement_id===x.requirement_id&&d.uploaded_by!==state.auth?.id);
     return <div className={s.row} key={x.id}>
      <Link href={`/roadmap/${x.project_id}?tab=security`}>{item.cybersecurity_requirements.title_ar} · {item.cybersecurity_projects.name_ar}</Link>
      <p>{executionLabels[item.security_state]} · <Named id={item.security_owner} items={data.people}/> · {formatRiyadhDate(item.security_due)}</p>
      <p className={s.note}>الخطر المستهدف {x.target_likelihood&&x.target_impact?resultScore(x.target_likelihood,x.target_impact):"غير مسجّل"} · إكمال المتطلب لا يخفض درجة الخطر.</p>
      {nfcrm&&reviewEnabled&&item.security_state==="verified"&&item.security_owner!==state.auth?.id&&good.length>0&&
       <details><summary>تسجيل الخطر المتبقي بعد التحقق</summary><Form label="إعادة تقييم الخطر" busy={state.busy} button="توثيق قرار إعادة التقييم" onSubmit={d=>void state.command("risk_review",{
        risk_id:riskId,id:x.id,evidence_id:num(d,"evidence"),reason:val(d,"reason"),
        target_likelihood:num(d,"tl"),target_impact:num(d,"ti"),residual_likelihood:num(d,"rl"),residual_impact:num(d,"ri"),
       }).then(ok=>{if(ok)onReviewed?.();})}><div className={s.grid}><MatrixSelect field="tl" label="الاحتمالية المستهدفة"/>
        <MatrixSelect field="ti" label="الأثر المستهدف" impact/><MatrixSelect field="rl" label="الاحتمالية المتبقية"/>
        <MatrixSelect field="ri" label="الأثر المتبقي" impact/></div><ESelect items={good}/><Reason/></Form></details>}
      <details><summary>إجراءات الربط</summary><Unlink command={state.command} busy={state.busy} id={x.id} kind="treatment"/></details>
     </div>;})}
    {data&&<details><summary>ربط متطلب مشروع كمعالجة</summary><Form label="ربط المعالجة" button="ربط متطلب المشروع" busy={state.busy}
     onSubmit={d=>void state.command("treatment_link",{risk_id:riskId,...reqId(d),target_likelihood:num(d,"tl"),target_impact:num(d,"ti")})}>
      <RSelect items={data.requirements}/>{nfcrm&&<div className={s.grid}><MatrixSelect field="tl" label="الاحتمالية المستهدفة"/><MatrixSelect field="ti" label="الأثر المستهدف" impact/></div>}
     </Form></details>}
   </section>
  </>}
 </PanelBody>;
}
function MatrixSelect({field,label,impact=false}:{field:string;label:string;impact?:boolean}){
 return <F label={label}><select name={field} required><option value="">اختر من 1 إلى 5</option>
  {(impact?riskImpactValues:likelihoodValues).map(([x,t])=><option key={x} value={x}>{t}</option>)}</select></F>;
}

export function AuditObservations({cycleId,reviewer,closed=false}:{cycleId?:number;reviewer?:string;closed?:boolean}){
 const load=useCallback(async(a:Auth)=>{
  let ob=supabase.from("applied_audit_observations").select("*,control_review_cycles(reviewer_id,status)").order("due_on").limit(100);
  if(cycleId)ob=ob.eq("cycle_id",cycleId);
  else if(!a.team)ob=ob.eq("owner_id",a.id);
  const [rows,docs,req,people]=await Promise.all([ob,
   supabase.from("evidence").select(evidenceFields).not("project_id","is",null).eq("is_current",true).eq("status","accepted").limit(350),
   a.team&&cycleId?reqQuery():null,a.team?peopleQuery():null]);
  return {rows:tableRows<Observation>(rows),evidence:tableRows<Evidence>(docs),
   requirements:req?tableRows<Requirement>(req):[],people:people?tableRows<Person>(people):[]};
 },[cycleId]);
 const state=usePanel(load),data=state.value;
 const [filter,setFilter]=useState<"all"|"review"|"late">("all");
 const today=riyadhIsoDate();
 const rows=data?.rows.filter(o=>filter==="all"||(filter==="review"?o.state==="to_verify"&&
  (reviewer??o.control_review_cycles?.reviewer_id)===state.auth?.id:o.state!=="closed"&&o.due_on<today));
 return <PanelBody state={state}>
  <p className={s.note}>ملاحظات مرتبطة بدورات التدقيق. اكتمال المتطلب أو قبول الملف لا يغلق الملاحظة تلقائيًا.</p>
  <div className={s.actions}>
   {([["all","الكل"],["review","بانتظار مراجعتي"],["late","المعالجات المتأخرة"]] as const).map(([x,y])=>
    <button type="button" key={x} hidden={x==="review"&&!state.auth?.team} aria-pressed={x===filter} onClick={()=>setFilter(x)}>{y}</button>)}
  </div>
  {!rows?.length&&<p>لا توجد ملاحظات في النطاق المختار.</p>}
  {rows?.map(o=>{
   const owns=o.owner_id===state.auth?.id;
   const userIsReviewer=state.auth?.team&&(reviewer??o.control_review_cycles?.reviewer_id)===state.auth.id&&!owns;
   const editable=!closed&&o.control_review_cycles?.status!=="cancelled";
   const good=data?.evidence.filter(e=>e.project_id===o.project_id&&e.project_requirement_id===o.requirement_id)??[];
   return <article className={s.row} key={o.id}>
    <header className={s.head}><h3>{o.title}</h3><Badge value={o.state}/></header>
    <div className={s.meta}><Named id={o.owner_id} items={data?.people??[]}/> · الاستحقاق {formatRiyadhDate(o.due_on)}
     {o.state!=="closed"&&o.due_on<today&&" · متأخرة"}</div>
    <p><bdi>{o.framework_code} {o.framework_version}</bdi> · {o.audit_scope}</p>
    <p className={s.meta}>الفترة {formatRiyadhDate(o.period_start)} – {formatRiyadhDate(o.period_end)}</p>
    {o.decision_note&&<p>{o.state==="closed"?"قرار الإغلاق":"سبب الإعادة للاستكمال"} · {o.decision_note} · {formatRiyadhDateTime(o.reviewed_at)}</p>}
    <Link href={`/roadmap/${o.project_id}?tab=security`}>فتح معالجة المشروع</Link>
    {!cycleId&&state.auth?.team&&<Link href={`/audit-schedule?control=${o.control_id}`}>فتح دورة التدقيق</Link>}
    {editable&&owns&&o.state==="open"&&<div><button type="button" disabled={state.busy}
      onClick={()=>void state.command("audit_transition",{id:o.id,outcome:"working"})}>بدء المعالجة</button></div>}
    {editable&&owns&&o.state==="working"&&<Form label="إرسال المعالجة للتحقق" button="إرسال للتحقق" busy={state.busy}
      onSubmit={d=>void state.command("audit_transition",{id:o.id,outcome:"to_verify",evidence_id:num(d,"evidence")})}>
     {good.length?<ESelect items={good}/>:<p className={s.note}>لا يوجد دليل مقبول للمتطلب. تحقق من مساحة متابعة تنفيذ المشروع.</p>}
    </Form>}
    {editable&&userIsReviewer&&o.state==="to_verify"&&<Form label="قرار ملاحظة التدقيق" busy={state.busy}
     onSubmit={d=>void state.command("audit_transition",{id:o.id,outcome:val(d,"decision"),reason:val(d,"reason")})}>
     <Reason label="مبرر الإغلاق أو سبب الإعادة"/>
     <div className={s.actions}><button className="cgp-primary-button" name="decision" value="closed">إغلاق بعد التحقق</button>
      <button name="decision" value="working">إعادة للاستكمال</button></div>
    </Form>}
   </article>;
  })}
  {state.auth?.team&&cycleId&&!closed&&data&&<details><summary>إضافة ملاحظة تدقيق</summary>
   <Form label="إضافة ملاحظة تدقيق" button="حفظ الملاحظة" busy={state.busy} onSubmit={d=>void state.command("audit_create",{
    id:cycleId,...reqId(d),name:val(d,"title"),scope:val(d,"scope"),due:val(d,"due"),period_start:val(d,"start"),period_end:val(d,"end")
   })}>
    <F label="عنوان الملاحظة"><input name="title" required maxLength={180}/></F>
    <F label="نطاق التدقيق"><textarea name="scope" rows={2} required maxLength={1200}/></F>
    <RSelect items={data.requirements.filter(x=>x.security_owner)}/>
    <p className={s.note}>مسؤول الملاحظة هو المسؤول المسند إليه تنفيذ المتطلب عند تسجيلها.</p>
    <div className={s.grid}><F label="بداية الفترة"><input name="start" type="date" dir="ltr" required/></F>
     <F label="نهاية الفترة"><input name="end" type="date" dir="ltr" required/></F>
     <F label="موعد الاستحقاق"><input name="due" type="date" dir="ltr" required/></F></div>
   </Form>
  </details>}
 </PanelBody>;
}

export function EvidenceUsage({evidenceId}:{evidenceId:number}){
 const load=useCallback(async()=>tableRows<Use>(await supabase.from("applied_evidence_uses")
   .select("*,assessment_items(control_code,title_ar,assessment_cycles(scope_name,framework_version,frameworks(code)))").eq("evidence_id",evidenceId).order("id")),
 [evidenceId]);
 const state=usePanel(load);
 return <PanelBody state={state}>
  {!state.value?.length&&<p>لم يُستخدم هذا الإصدار في أي تقييم مرتبط بعد.</p>}
  {state.value?.map(x=><div className={s.row} key={x.id}>
   <div className={s.head}><strong>{x.assessment_items?.title_ar}</strong><Badge value={x.decision}/></div>
   <p><bdi>{x.assessment_items?.assessment_cycles.frameworks.code} {x.assessment_items?.assessment_cycles.framework_version} · {x.assessment_items?.control_code}</bdi> · {x.assessment_items?.assessment_cycles.scope_name}</p>
   <p>{x.use_scope} · إصدار {x.evidence_version} · {formatRiyadhDateTime(x.evidence_date)}</p>
   {x.removed_at&&<small>أُلغي الربط · محفوظ تاريخيًا</small>}
  </div>)}
 </PanelBody>;
}
