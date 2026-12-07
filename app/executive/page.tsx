"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { assessmentPath } from "@/components/AssessmentPortfolio";
import { Bar } from "@/components/DashboardCharts";
import { requireProfile } from "@/lib/auth";
import { formatRiyadhDate, formatRiyadhDateTime } from "@/lib/dates";
import { supabase } from "@/lib/supabase";

type Cycle={id:number; framework:string; framework_version:string; scope_name:string; scope_signature?:string|null; status:string; approved_at:string|null; compliance:number|null};

function ApprovedScore({cycles,framework}:{cycles:Cycle[];framework:string}) {
  const approved=cycles.filter(c=>(framework==="all"||c.framework===framework)&&["approved","closed"].includes(c.status)
    && c.approved_at && c.compliance!==null).sort((a,b)=>b.approved_at!.localeCompare(a.approved_at!)||b.id-a.id);
  const latest=approved[0];
  const history=latest?approved.filter(c=>c.framework===latest.framework&&c.scope_name===latest.scope_name&&c.framework_version===latest.framework_version&&!!latest.scope_signature&&c.scope_signature===latest.scope_signature).slice(0,8).reverse():[];
  const reportFramework = latest?.framework ?? framework;
  return <section className="madar-card"><h2>آخر نتيجة التزام معتمدة</h2>
    {latest?<><strong className="madar-score">{Math.round(latest.compliance!)}%</strong>
      <p>{latest.framework} · {latest.scope_name} · اعتماد {formatRiyadhDate(latest.approved_at)}</p>
      <div className="madar-target"><Bar value={latest.compliance!} label="نتيجة الدورة المعتمدة"/></div>
      <p><Link href={`${assessmentPath(latest.framework)}?cycle=${latest.id}`}>عرض الدورة المعتمدة</Link></p>
      {history.length>1&&<p>التغير عن الدورة السابقة لنفس النطاق والإصدار · <bdi>{Number((latest.compliance!-history[history.length-2].compliance!).toFixed(1)).toLocaleString("en",{signDisplay:"exceptZero"})}</bdi> نقطة مئوية</p>}
      {history.length>1&&<details><summary>تطور النتيجة لنفس النطاق والإصدار</summary><svg className="madar-history" viewBox="0 0 150 42" aria-hidden="true"><polyline points={history.map((c,i)=>`${3+i*144/(history.length-1)},${39-(c.compliance!*.36)}`).join(" ")}/></svg>
        <ul>{history.map(c=><li key={c.id}>{formatRiyadhDate(c.approved_at)} · {Math.round(c.compliance!)}%</li>)}</ul></details>}</>:<p>بانتظار نتيجة تقييم معتمدة ضمن النطاق المحدد.</p>}
    <small>المستهدف المؤسسي المرجعي · 80%</small>
    <p><Link href={reportFramework!=="all" ? `/reports?framework=${encodeURIComponent(reportFramework)}` : "/reports"}>عرض تقرير الالتزام</Link></p>
  </section>;
}

export default function ExecutivePage() {
  const router=useRouter();
  const [cycles,setCycles]=useState<Cycle[]>([]);
  const [error,setError]=useState(false),[loading,setLoading]=useState(true);
  const [updated,setUpdated]=useState<Date|null>(null),[revision,setRevision]=useState(0);
  const [framework,setFramework]=useState("all");
  useEffect(()=>{
    let active=true;
    async function load(){
      try{
        await requireProfile(["admin","cybersecurity_team","cyber_director"]);
        const result=await supabase.rpc("cgp_assessment_summary");
        if(result.error) throw result.error;
        if(active){setCycles(result.data??[]);setUpdated(new Date());setError(false);}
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
  function refresh(){setLoading(true);setRevision(v=>v+1);}
  return <main dir="rtl" className="exec-page cgp-visual-exec" aria-busy={loading}>
    <header className="exec-heading cgp-exec-hero"><div><span className="exec-eyebrow">ملخص الإدارة</span><h1>اللوحة التنفيذية</h1></div>
      <div className="exec-tools cgp-print-action"><button disabled={loading} onClick={refresh}>تحديث البيانات</button>
        <button disabled={!updated||loading||error} onClick={()=>window.print()}>طباعة الملخص</button></div></header>
    {loading?<p role="status">جاري تحميل المؤشرات…</p>:error?<p role="alert">تعذر تحميل المؤشرات. <button onClick={refresh}>إعادة المحاولة</button></p>:<>
    <div className="exec-dateline"><label>نطاق الإطار <select value={framework} onChange={e=>setFramework(e.target.value)}><option value="all">جميع الأطر</option>
      {Array.from(new Set(cycles.map(c=>c.framework))).sort().map(code=><option key={code}>{code}</option>)}</select></label><small>آخر تحديث {formatRiyadhDateTime(updated)}</small></div>
    <ApprovedScore cycles={cycles} framework={framework}/>
    <div className="madar-filters"><Link href="/risks">سجل المخاطر</Link></div></>}
  </main>;
}
