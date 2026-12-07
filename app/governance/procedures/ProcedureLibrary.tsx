"use client";
import { useEffect, useState } from "react";
import { requireProfile, type UserRole } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import catalog from "../policies/catalog.json";
import { documentLines } from "../procedure-reviews/document-text";
import { suggest, type Finding } from "../procedure-reviews/matching";
import styles from "../policies/policies.module.css";
import ui from "../procedure-reviews/review.module.css";

type Policy={policy_id:string;version:number;revision:number;filename:string};
type Row={id:string;title:string;policy_id:string;policy_version:number;policy_revision:number;version:number;revision:number;status:keyof typeof stages};
type Review=Row & {reviewer:string|null;procedure_text:string;clauses:string[];findings:Finding[]|null};
type Decision={id:number;actor_name:string;action:string;created_at:string;version:number;note:string|null};
const stages={archived:"إصدار سابق",draft:"مسودة",review:"بانتظار مراجعة الحوكمة والالتزام",director:"بانتظار اعتماد مدير الأمن السيبراني",approved:"معتمد",returned:"معاد للتعديل"};
const actions:Record<string,string>={draft:"حفظ المسودة",submit:"إرسال للمراجعة",import_draft:"إدراج مسودة",create:"بدء المراجعة",revise:"إصدار جديد",confirm:"تأكيد التغطية",approve:"اعتماد نهائي",return:"إعادة للتعديل",save:"حفظ نتائج المراجعة",invalidate:"تغيّر إصدار السياسة"};
const states:Record<string,string>={pending:"يتطلب مراجعة",covered:"مغطى",partial:"تغطية جزئية",conflict:"تعارض",missing:"غير مغطى",context:"نص تعريفي أو خارج النطاق"};
const policyTitle=(id:string)=>catalog.find(p=>p.id===id)?.title??id;
async function readClauses(policy: Policy){
    const r=await supabase.from("cyber_policy_library_versions").select("document_data,procedure_clauses").eq("policy_id",policy.policy_id).eq("version",policy.version).eq("revision",policy.revision).single();
    const hex=r.data?.document_data;
    if(r.error||typeof hex!=="string"||!hex.startsWith("\\x")) throw new Error("تعذر قراءة النسخة المعتمدة. أعد فتح الصفحة.");
    if (Array.isArray(r.data.procedure_clauses)) return r.data.procedure_clauses as string[];
    const bytes=Uint8Array.from(hex.slice(2).match(/../g)??[],s=>parseInt(s,16));
    return documentLines(bytes,policy.filename);
}
async function register(){
  const [rows,policies]=await Promise.all([
    supabase.from("cyber_procedure_reviews").select("id,title,policy_id,policy_version,policy_revision,version,revision,status").order("updated_at",{ascending:false}),
    supabase.from("cyber_policy_library_versions").select("policy_id,version,revision,filename").in("status",["approved","published"]).in("policy_id",catalog.map(p=>p.id)).order("version",{ascending:false})
  ]);
  if(rows.error || policies.error) throw new Error("تعذر تحميل سجل المراجعة.");
  return {rows:(rows.data??[]) as Row[],policies:(policies.data??[]) as Policy[]};
}
type View = "all" | "draft" | "mine" | "approved";
type Options = {policy:string; sourceVersion:number; mine:boolean; create:boolean};
export default function ProcedureLibrary({policy,sourceVersion,mine,create}: Options){
  const [viewerId,setViewerId]=useState<string>();
  const [predecessor,setPredecessor]=useState<string|null>(null);
  const [view,setView]=useState<View>(mine?"mine":"all");
  const [role,setRole]=useState<UserRole>(),[rows,setRows]=useState<Row[]>([]),[policies,setPolicies]=useState<Policy[]>([]);
  const [current,setCurrent]=useState<Review|null>(null),[history,setHistory]=useState<Decision[]>([]),[findings,setFindings]=useState<Finding[]>([]);
  const [editing,setEditing]=useState(false),[selection,setSelection]=useState(""),[title,setTitle]=useState(""),[body,setBody]=useState("");
  const [note,setNote]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const governance=role==="cybersecurity_team";
  useEffect(()=>{let live=true;(async()=>{
    const {user,profile}=await requireProfile(["admin","cyber_director","cybersecurity_team","control_owner"]);const data=await register();
    if(live){setViewerId(user.id);setRole(profile.role);setRows(data.rows);setPolicies(data.policies);
      if(profile.role==="control_owner") setView("approved");
      if(create && profile.role==="cybersecurity_team"){
        const source=data.policies.find(p=>p.policy_id===policy && p.version===sourceVersion);
        if(source){setSelection(source.policy_id+":"+source.version);setEditing(true);}
      }
    }
  })().catch(()=>{if(live)setMessage("تعذر فتح سجل المراجعة. تحقّق من الاتصال والصلاحية.");});return ()=>{live=false;};},[create,policy,sourceVersion]);
  async function task(fn:()=>Promise<void>){
    setBusy(true);setMessage("");
    try{await fn();}catch(e){setMessage(e instanceof Error?e.message:"تعذر إتمام العملية. أعد فتح الإصدار وحدّث البيانات.");}finally{setBusy(false);}
  }
  async function open(id:string){
    const [r,h]=await Promise.all([supabase.from("cyber_procedure_reviews").select("*").eq("id",id).single(),
      supabase.from("cyber_procedure_decisions").select("id,actor_name,action,created_at,version,note").eq("review_id",id).order("id",{ascending:false})]);
    if(r.error||h.error)throw new Error("تعذر فتح تفاصيل المراجعة.");
    const row=r.data as Review;setCurrent(row);setEditing(false);setNote("");setHistory(h.data??[]);
    setFindings(row.findings??suggest(row.clauses,row.procedure_text));
  }
  function editor(row:Review|null){
    setPredecessor(null);setCurrent(row);setEditing(true);setTitle(row?.title??"");setBody(row?.procedure_text??"");setMessage("");
    const available=policies.find(p=>p.policy_id===row?.policy_id && p.version===row.policy_version)??policies.find(p=>p.policy_id===(row?.policy_id??policy)&&(!sourceVersion||p.version===sourceVersion));
    setSelection(available?available.policy_id+":"+available.version:"");
  }
  async function mutate(id:string,revision:number,action:string,data:object){
    if (action === "approve" || action === "confirm" || action === "submit") {
      const source = policies.find(p => p.policy_id === current?.policy_id && p.version === current.policy_version && p.revision === current.policy_revision);
      if (!source || !current) throw new Error("تغيّر إصدار السياسة. أعد الفحص.");
      const verified = await readClauses(source);
      if (JSON.stringify(verified) !== JSON.stringify(current.clauses)) throw new Error("اختلفت البنود عن الوثيقة المعتمدة. أعد فحص الإجراء.");
      data = {...data, clauses: verified};
    }
    const result=await supabase.rpc("cyber_procedure_review_action",{p_id:id,p_revision:revision,p_action:action,p_data:data});
    if(result.error)throw new Error("تعذر حفظ القرار. تحقّق من اكتمال التغطية والصلاحية ومن أن إصدار السياسة والإجراء ما زال ساريًا.");
    const list=await register();setRows(list.rows);setPolicies(list.policies);
    if(action==="approve" && view==="mine"){
      setCurrent(null);
      setMessage("تم اعتماد الإجراء. يمكنك فتحه من قائمة المعتمدة.");
      return;
    }
    await open(id);setMessage("تم الحفظ في سجل المراجعة.");
  }
  async function scan(){
    const policy=policies.find(p=>p.policy_id+":"+p.version===selection);
    if(!policy||!body.trim()||!title.trim())return;
    const clauses=await readClauses(policy);
    await mutate(current?.id??crypto.randomUUID(),current?.revision??0,"draft",{policy:policy.policy_id,version:policy.version,revision:policy.revision,title,text:body.trim(),clauses,replaces:predecessor});
  }
  function change(index:number,patch:Partial<Finding>){setFindings(old=>old.map((f,i)=>i===index?{...f,...patch}:f));}
  const canReview=governance&&current?.status==="review";
  const directorDecision=role==="cyber_director"&&current?.status==="director";
  const sameReviewer=directorDecision&&current.reviewer===viewerId;
  const canApprove=directorDecision&&!!current.reviewer&&!!viewerId&&!sameReviewer;
  const complete=!!current&&findings.some(f=>f.state==="covered")&&findings.every(f=>f.state==="context"?!!f.note.trim():f.state==="covered"&&!!f.quote.trim()&&current.procedure_text.includes(f.quote));
  const scoped = rows.filter(row=>(!policy || row.policy_id===policy) && (!sourceVersion || row.policy_version===sourceVersion));
  const mineStatus = governance ? "review" : role==="cyber_director" ? "director" : null;
  const visible = scoped.filter(row=>view==="all" || (view==="mine"?row.status===mineStatus:view==="draft"?["draft","returned"].includes(row.status):row.status==="approved"));
  return <main dir="rtl" className={styles.page}><h1>الإجراءات</h1>
    {policy&&<p>{policyTitle(policy)}{sourceVersion>0 && ` · إصدار السياسة ${sourceVersion}`} · <a href="/governance/procedures">عرض كل الإجراءات</a></p>}
    {message&&<p role="status">{message}</p>}
    <fieldset disabled={busy} className={ui.field}>
    {!editing&&!current&&<section className={styles.card}>
      <div className={styles.actions} aria-label="تصفية الإجراءات">
        {([["all","الكل"],["approved","المعتمدة"],["draft","المسودات والمعادة"],["mine","بانتظار مراجعتي"]] as const)
          .filter(([key])=>(role!=="control_owner" || key==="approved") && (key!=="mine"||mineStatus))
          .map(([key,label])=><button key={key} aria-pressed={view===key} className={view===key?styles.primary:undefined} onClick={()=>setView(key)}>{label}</button>)}
        {governance&&<button onClick={()=>editor(null)}>إنشاء إجراء</button>}
      </div>
      {role&&!visible.length&&<p>لا توجد إجراءات في هذا العرض.</p>}
      {visible.map(row=><button className={ui.list} key={row.id} onClick={()=>void task(()=>open(row.id))}><strong>{row.title}</strong><span>{policyTitle(row.policy_id)} · إصدار الإجراء {row.version} · {stages[row.status]}</span></button>)}
    </section>}
    {(editing||current)&&<button onClick={()=>{setEditing(false);setCurrent(null);setMessage("");}}>العودة للسجل</button>}
    {editing&&<section className={styles.card}><h2>{current?"تعديل مسودة الإجراء":"مسودة إجراء جديد"}</h2>
      <label>السياسة المعتمدة<select value={selection} onChange={e=>setSelection(e.target.value)}><option value="">اختر إصدارًا</option>{policies.map(p=><option key={p.policy_id+":"+p.version} value={p.policy_id+":"+p.version}>{policyTitle(p.policy_id)} · إصدار {p.version}</option>)}</select></label>
      {!policies.length&&<p>يلزم وجود إصدار معتمد في مركز السياسات لبدء الفحص.</p>}
      <label>اسم الإجراء<input maxLength={200} value={title} onChange={e=>setTitle(e.target.value)}/></label>
      <label>استيراد خطوات الإجراء من Word أو PDF<input type="file" accept=".docx,.pdf" onChange={e=>{const f=e.target.files?.[0];if(f)void task(async()=>{if(f.size>3*1024*1024)throw new Error("الحد الأقصى 3 ميغابايت.");setBody((await documentLines(new Uint8Array(await f.arrayBuffer()),f.name)).join("\n"));if(!title)setTitle(f.name.replace(/\.[^.]+$/,""));});}}/></label>
      <label>نص الإصدار للمراجعة<textarea rows={10} value={body} maxLength={100000} onChange={e=>setBody(e.target.value)}/></label>
      <button className={styles.primary} disabled={!title.trim()||!body.trim()||!selection} onClick={()=>void task(scan)}>حفظ المسودة</button>
    </section>}
    {!editing&&current&&<section className={styles.card}><h2>{current.title}</h2>
      <p>{policyTitle(current.policy_id)} · إصدار السياسة {current.policy_version} · إصدار الإجراء {current.version} · {stages[current.status]}</p>
      {sameReviewer&&<p role="status">أكّدتَ مراجعة هذا الإصدار. يتطلب الاعتماد النهائي مدير أمن سيبراني مخوّلًا آخر.</p>}
      <details><summary>نص الإجراء الكامل</summary><p className={ui.text}>{current.procedure_text}</p></details>
      <a href={`/governance/policies?view=approved#${current.policy_id}-${current.policy_version}`}>فتح السياسة المرتبطة</a>
      {governance && ["draft","returned","review"].includes(current.status) && <button onClick={()=>editor(current)}>تعديل الإجراء</button>}
      {governance && current.status==="approved" && <button onClick={()=>{editor(null);setPredecessor(current.id);setTitle(current.title);setBody(current.procedure_text);setSelection(current.policy_id+":"+current.policy_version);}}>إنشاء مسودة من الإجراء</button>}
      {governance && current.status==="draft" && <button className={styles.primary} onClick={()=>void task(()=>mutate(current.id,current.revision,"submit",{}))}>إرسال لمراجعة الحوكمة</button>}
      {role!=="control_owner" && <h2>مراجعة الإجراء</h2>}
      {role!=="control_owner" && <p>المطابقة المحلية تقترح شواهد نصية. يحدّد مدير الحوكمة التغطية بعد مراجعة المسؤول والتوقيت والشروط.</p>}
      {role!=="control_owner" && current.clauses.map((clause,i)=>{const f=findings[i];return <details className={ui.clause} key={i}><summary>{clause.slice(0,100)} · {states[f.state]}</summary>
        <p>{clause}</p><label>الخطوة الداعمة من الإجراء<textarea readOnly={!canReview} value={f.quote} onChange={e=>change(i,{quote:e.target.value})}/></label>
        <label>تقييم البند<select disabled={!canReview} value={f.state} onChange={e=>change(i,{state:e.target.value,note:""})}>{Object.entries(states).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label>
        <label>سبب النتيجة أو الاستبعاد<textarea readOnly={!canReview} value={f.note} onChange={e=>change(i,{note:e.target.value})}/></label></details>;})}
      <div className={styles.actions}>{canReview&&<button onClick={()=>void task(()=>mutate(current.id,current.revision,"save",{findings}))}>حفظ المراجعة للمتابعة</button>}{canReview&&<button className={styles.primary} disabled={!complete} onClick={()=>void task(()=>mutate(current.id,current.revision,"confirm",{findings}))}>تأكيد التغطية والرفع للاعتماد</button>}
      {canApprove&&<button className={styles.primary} onClick={()=>void task(()=>mutate(current.id,current.revision,"approve",{}))}>الاعتماد النهائي للإجراء</button>}</div>
      {(canReview||directorDecision)&&<label>سبب الإعادة<input maxLength={4000} value={note} onChange={e=>setNote(e.target.value)}/><button disabled={!note.trim()} onClick={()=>void task(()=>mutate(current.id,current.revision,"return",{note,findings}))}>إعادة للتعديل</button></label>}
      {role!=="control_owner" && <h2>سجل القرارات</h2>}{history.map(h=><p key={h.id}>{actions[h.action]} · {h.actor_name} · إصدار {h.version} · {new Date(h.created_at).toLocaleString("ar-SA-u-ca-gregory-nu-latn",{timeZone:"Asia/Riyadh"})} {h.note&&" — "+h.note}</p>)}
    </section>}</fieldset></main>;
}
