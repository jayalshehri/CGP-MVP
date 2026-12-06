"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import AssessmentPortfolio from "@/components/AssessmentPortfolio";
import { Bar, EvidenceChart, Ratio } from "@/components/DashboardCharts";
import { requireProfile } from "@/lib/auth";
import { frameworkOf } from "@/lib/compliance";
import { formatRiyadhDate, formatRiyadhDateTime } from "@/lib/dates";
import { controlLabels, evidenceState, filterControls, loadControls, loadEvidence,
  type Control, type ControlFilter, type Evidence } from "@/lib/dashboard-data";
import { supabase } from "@/lib/supabase";

type Cycle={id:number; framework:string; framework_version:string; scope_name:string; scope_signature?:string|null; status:string; approved_at:string|null; compliance:number|null};
type Selection=ControlFilter|"pending";

function ApprovedScore({cycles,framework,failed}:{cycles:Cycle[];framework:string;failed:boolean}) {
  const approved=cycles.filter(c=>(framework==="all"||c.framework===framework)&&["approved","closed"].includes(c.status)
    && c.approved_at && c.compliance!==null).sort((a,b)=>b.approved_at!.localeCompare(a.approved_at!)||b.id-a.id);
  const latest=approved[0];
  const history=latest?approved.filter(c=>c.framework===latest.framework&&c.scope_name===latest.scope_name&&c.framework_version===latest.framework_version&&!!latest.scope_signature&&c.scope_signature===latest.scope_signature).slice(0,8).reverse():[];
  return <section className="madar-card"><h2>آخر نتيجة التزام معتمدة</h2>
    {failed?<p role="alert">تعذر تحميل نتائج التقييم المعتمدة.</p>:latest?<><strong className="madar-score">{Math.round(latest.compliance!)}%</strong>
      <p>{latest.framework} · {latest.scope_name} · اعتماد {formatRiyadhDate(latest.approved_at)}</p>
      <div className="madar-target"><Bar value={latest.compliance!} label="نتيجة الدورة المعتمدة"/></div>
      {history.length>1&&<details><summary>تطور النتيجة لنفس النطاق والإصدار</summary><svg className="madar-history" viewBox="0 0 150 42" aria-hidden="true"><polyline points={history.map((c,i)=>`${3+i*144/(history.length-1)},${39-(c.compliance!*.36)}`).join(" ")}/></svg>
        <ul>{history.map(c=><li key={c.id}>{formatRiyadhDate(c.approved_at)} · {Math.round(c.compliance!)}%</li>)}</ul></details>}</>:<p>بانتظار نتيجة تقييم معتمدة ضمن النطاق المحدد.</p>}
    <small>المستهدف المؤسسي المرجعي · 80%</small>
  </section>;
}

export default function ExecutivePage() {
  const router=useRouter();
  const [controls,setControls]=useState<Control[]>([]);
  const [evidence,setEvidence]=useState<Evidence[]>([]);
  const [cycles,setCycles]=useState<Cycle[]>([]);
  const [cycleError,setCycleError]=useState(false);
  const [error,setError]=useState(false),[loading,setLoading]=useState(true);
  const [updated,setUpdated]=useState<Date|null>(null),[revision,setRevision]=useState(0);
  const [framework,setFramework]=useState("all"),[selection,setSelection]=useState<Selection>("all");
  const [limit,setLimit]=useState(10);
  useEffect(()=>{
    let active=true;
    async function load(){
      try{
        await requireProfile(["admin","cybersecurity_team","cyber_director"]);
        const [controlRows,docs,assessments]=await Promise.all([loadControls(),loadEvidence(),
          supabase.rpc("cgp_assessment_summary").then(r=>({data:(r.data??[]) as Cycle[],failed:!!r.error}))]);
        if(active){setControls(controlRows);setEvidence(docs);setCycles(assessments.data);setCycleError(assessments.failed);setUpdated(new Date());setError(false);}
      }catch(cause){
        if(!active)return;
        const message=cause instanceof Error?cause.message:"";
        if(message.includes("تسجيل الدخول"))router.replace("/login/cyber");
        else if(message.includes("الصلاحية")||message.includes("غير نشط"))router.replace("/");
        else setError(true);
      }finally{if(active)setLoading(false);}
    }
    void load();return()=>{active=false;};
  },[router,revision]);
  const frames=[...new Map(controls.map(c=>{const f=frameworkOf(c.frameworks);return [f.code,f] as const;})).values()].sort((a,b)=>a.code.localeCompare(b.code));
  const forFrame=(code:string)=>controls.filter(c=>code==="all"||frameworkOf(c.frameworks).code===code);
  const scoped=forFrame(framework),docs=evidence.filter(e=>framework==="all"||e.framework===framework);
  const selectedRows=filterControls(scoped,selection==="pending"?"all":selection);
  const pending=docs.filter(e=>evidenceState(e.status)==="pending");
  const domainNames=[...new Set(scoped.map(c=>c.domain_ar).filter(Boolean))];
  function chooseFrame(code:string){setFramework(code);setSelection("all");setLimit(10);}
  function choose(filter:Selection){setSelection(filter);setLimit(10);}
  function refresh(){setLoading(true);setRevision(v=>v+1);}
  return <main dir="rtl" className="exec-page cgp-visual-exec" aria-busy={loading}>
    <header className="exec-heading cgp-exec-hero"><div><span className="exec-eyebrow">ملخص الإدارة</span><h1>اللوحة التنفيذية</h1></div>
      <div className="exec-tools cgp-print-action"><button disabled={loading} onClick={refresh}>تحديث البيانات</button>
        <button disabled={!updated||loading||error} onClick={()=>window.print()}>طباعة الملخص</button></div></header>
    {loading?<p role="status">جاري تحميل المؤشرات…</p>:error?<p role="alert">تعذر تحميل المؤشرات. <button onClick={refresh}>إعادة المحاولة</button></p>:<>
    <div className="exec-dateline"><label>نطاق الإطار <select value={framework} onChange={e=>chooseFrame(e.target.value)}><option value="all">جميع الأطر</option>
      {Array.from(new Set([...frames.map(f=>f.code),...cycles.map(c=>c.framework)])).map(code=><option key={code}>{code}</option>)}</select></label><small>آخر تحديث {formatRiyadhDateTime(updated)}</small></div>
    <ApprovedScore cycles={cycles} framework={framework} failed={cycleError}/>
    <section className="madar-card"><h2>تطبيق الضوابط والتحقق منها</h2><div className="madar-frames">{frames.map(f=>{
      const rows=forFrame(f.code),total=filterControls(rows,"all").length;
      return <button key={f.code} type="button" aria-pressed={framework===f.code} onClick={()=>chooseFrame(framework===f.code?"all":f.code)}><strong>{f.name_ar} · <bdi>{f.code}</bdi></strong>
        <Ratio label="التطبيق" count={filterControls(rows,"done").length} total={total}/><Ratio label="التحقق" count={filterControls(rows,"verified").length} total={total} secondary/></button>;
    })}</div></section>
    <section className="madar-card"><h2>تفاصيل المتابعة · {framework==="all"?"جميع الأطر":framework}</h2><div className="madar-filters">
      {(Object.keys(controlLabels) as ControlFilter[]).map(key=><button className="madar-filter" key={key} aria-pressed={selection===key} onClick={()=>choose(key)}>{controlLabels[key]} · {filterControls(scoped,key).length}</button>)}
      <button className="madar-filter" aria-pressed={selection==="pending"} onClick={()=>choose("pending")}>أدلة تنتظر القرار · {pending.length}</button></div>
      {selection==="pending"?<EvidenceChart key={framework} rows={docs} canReview initial="pending"/>:<><p aria-live="polite">{controlLabels[selection]} · {selectedRows.length}</p>
        <div className="madar-scroll"><table className="workflow-table"><thead><tr><th>رقم الضابط</th><th>الضابط</th><th>الإطار</th><th>الموعد</th></tr></thead><tbody>
          {selectedRows.slice(0,limit).map(c=><tr key={c.id}><td><Link href={`/controls/${c.id}`}><bdi>{c.control_code}</bdi></Link></td><td>{c.title_ar}</td><td>{frameworkOf(c.frameworks).code}</td><td>{formatRiyadhDate(c.due_date)}</td></tr>)}</tbody></table></div>
        {!selectedRows.length&&<p>لا توجد ضوابط مطابقة.</p>}{selectedRows.length>limit&&<button onClick={()=>setLimit(limit+20)}>عرض المزيد ({selectedRows.length-limit})</button>}</>}
    </section>
    <details className="madar-card"><summary>الأداء حسب المجال</summary>{domainNames.map(name=>{
      const domain=filterControls(scoped.filter(c=>c.domain_ar===name),"all");
      return <div key={name}><Ratio label={name} count={filterControls(domain,"done").length} total={domain.length}/>
        <Link href={`/controls?framework=${framework==="all"?"":encodeURIComponent(framework)}&domain=${encodeURIComponent(name)}`}>عرض ضوابط المجال ←</Link></div>;
    })}</details><div className="madar-filters"><Link href="/reports">تقارير الالتزام ←</Link><Link href="/risks">سجل المخاطر ←</Link></div>
    <AssessmentPortfolio framework={framework==="all"?undefined:framework}/></>}
  </main>;
}
