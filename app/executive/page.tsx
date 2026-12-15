"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { assessmentPath } from "@/components/AssessmentPortfolio";
import { Bar } from "@/components/DashboardCharts";
import { requireProfile } from "@/lib/auth";
import { formatRiyadhDate, formatRiyadhDateTime } from "@/lib/dates";
import { frameworkOf, isApplicable, isImplemented } from "@/lib/compliance";
import { readPages } from "@/lib/dashboard-data";
import { registerRiskLevel, riskStageLabel, type RiskScoreFields } from "@/lib/risk-register";
import styles from "./summary.module.css";
import { supabase } from "@/lib/supabase";

type Cycle={id:number; framework:string; framework_version:string; scope_name:string; scope_signature?:string|null; status:string; approved_at:string|null; due_date:string|null; compliance:number|null};

type Risk = RiskScoreFields & {id:number; risk_title:string|null; risk_description:string; risk_owner:string|null};
type Implementation = {id:number; implementation_status:string|null; frameworks:unknown};

async function loadOpenRisks():Promise<Risk[]> {
  return readPages((from,to)=>supabase.from("cyber_risks")
    .select("id,risk_title,risk_description,risk_owner,risk_method,inherent_score,inherent_likelihood,inherent_impact,residual_score,residual_likelihood,residual_impact,residual_verified_at,current_assessed_at",{count:"exact"})
    .eq("is_test",false).in("risk_status",["open","treatment_in_progress"]).order("id").range(from,to));
}

async function loadImplementation():Promise<Implementation[]> {
  return readPages((from,to)=>supabase.from("controls")
    .select("id,implementation_status,frameworks!inner(code,is_active)",{count:"exact"})
    .eq("frameworks.is_active",true).eq("hierarchy_level","control").order("id").range(from,to));
}

function RiskSummary({rows}:{rows:Risk[]|null}) {
  const ranked=(rows??[]).map(r=>({risk:r,rating:registerRiskLevel(r)}))
    .sort((a,b)=>(b.rating.score??-1)-(a.rating.score??-1)||a.risk.id-b.risk.id);
  return <section className={styles.panel} aria-labelledby="exec-risks">
    <header><h2 id="exec-risks">أبرز المخاطر المفتوحة</h2>{rows&&<b>{rows.length}</b>}</header>
    <p className={styles.note}>على مستوى سجل المخاطر ضمن صلاحياتك</p>
    {rows===null?<p role="alert">تعذر تحميل سجل المخاطر.</p>:rows.length===0?<p>لا توجد مخاطر مفتوحة ضمن نطاقك.</p>:
      <ul>{ranked.slice(0,3).map(({risk,rating})=><li key={risk.id}>
        <Link href={`/risks?risk=${risk.id}`}>{risk.risk_title||risk.risk_description}</Link>
        <small>{risk.risk_owner||"مالك غير معيّن"} · {rating.score===null?"بانتظار التقييم":<>{riskStageLabel(risk,rating.stage)} · {rating.level} <bdi>{rating.score}/25</bdi></>}</small>
      </li>)}</ul>}
    <Link href="/risks">عرض سجل المخاطر</Link>
  </section>;
}

function AssessmentQueue({cycles}:{cycles:Cycle[]|null}) {
  const [showAll,setShowAll]=useState(false);
  const pending=cycles?.filter(c=>c.status==="completed").sort((a,b)=>(a.due_date||"9999").localeCompare(b.due_date||"9999")||a.id-b.id);
  return <section className={styles.panel} aria-labelledby="exec-decisions"><header><h2 id="exec-decisions">تقييمات تنتظر الاعتماد</h2>{pending&&<b>{pending.length}</b>}</header>
    {!pending?<p role="alert">تعذر تحميل التقييمات.</p>:pending.length===0?<p>لا توجد تقييمات جاهزة للاعتماد ضمن الإطار المحدد.</p>:
      <ul>{(showAll?pending:pending.slice(0,3)).map(c=><li key={c.id}><Link href={`${assessmentPath(c.framework)}?cycle=${c.id}`}>{c.scope_name} · <bdi>{c.framework}</bdi></Link>
        <small>دورة <bdi>#{c.id}</bdi>{c.due_date&&` · الموعد ${formatRiyadhDate(c.due_date)}`}</small></li>)}</ul>}
    {pending&&pending.length>3&&<button type="button" className="madar-filter" aria-expanded={showAll} onClick={()=>setShowAll(v=>!v)}>{showAll?"عرض أقل":`عرض جميع التقييمات (${pending.length})`}</button>}
  </section>;
}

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
  const [cycles,setCycles]=useState<Cycle[]|null>(null);
  const [risks,setRisks]=useState<Risk[]|null>(null);
  const [implementation,setImplementation]=useState<Implementation[]|null>(null);
  const [error,setError]=useState(false),[loading,setLoading]=useState(true);
  const [updated,setUpdated]=useState<Date|null>(null),[revision,setRevision]=useState(0);
  const [framework,setFramework]=useState("all");
  useEffect(()=>{
    let active=true;
    async function load(){
      try{
        await requireProfile(["admin","cybersecurity_team","cyber_director"]);
        const [assessment, riskRead, controlRead]=await Promise.allSettled([
          supabase.rpc("cgp_assessment_summary"), loadOpenRisks(), loadImplementation()
        ]);
        if(active){
          setCycles(assessment.status==="fulfilled"&&!assessment.value.error?assessment.value.data??[]:null);
          setRisks(riskRead.status==="fulfilled"?riskRead.value:null);
          setImplementation(controlRead.status==="fulfilled"?controlRead.value:null);
          setUpdated(new Date());setError(false);
        }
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
  const frames=Array.from(new Set([...(cycles??[]).map(c=>c.framework),...(implementation??[]).map(c=>frameworkOf(c.frameworks).code)])).sort();
  const scopedCycles=cycles?.filter(c=>framework==="all"||c.framework===framework)??null;
  const applicable=implementation?.filter(c=>(framework==="all"||frameworkOf(c.frameworks).code===framework)&&isApplicable(c.implementation_status));
  const applied=applicable?.filter(c=>isImplemented(c.implementation_status)).length??0;
  return <main dir="rtl" className="exec-page cgp-visual-exec" aria-busy={loading}>
    <header className="exec-heading cgp-exec-hero"><div><span className="exec-eyebrow">ملخص الإدارة</span><h1>اللوحة التنفيذية</h1></div>
      <div className="exec-tools cgp-print-action"><button disabled={loading} onClick={refresh}>تحديث البيانات</button>
        <button disabled={!updated||loading||error} onClick={()=>window.print()}>طباعة الملخص</button></div></header>
    {loading?<p role="status">جاري تحميل المؤشرات…</p>:error?<p role="alert">تعذر تحميل المؤشرات. <button onClick={refresh}>إعادة المحاولة</button></p>:<>
    <div className="exec-dateline"><label>إطار الالتزام <select value={framework} onChange={e=>setFramework(e.target.value)}><option value="all">جميع الأطر</option>
      {frames.map(code=><option key={code}>{code}</option>)}</select></label><small>آخر تحديث {formatRiyadhDateTime(updated)}</small></div>
    <div className={styles.grid}>
      {cycles?<ApprovedScore cycles={cycles} framework={framework}/>:<section className={styles.panel}><h2>آخر نتيجة التزام معتمدة</h2><p role="alert">تعذر تحميل النتائج المعتمدة.</p></section>}
      <section className={styles.panel}><h2>تقدّم تطبيق الضوابط</h2>
        {applicable===undefined?<p role="alert">تعذر تحميل حالة الضوابط.</p>:applicable.length===0?<p>لا توجد ضوابط منطبقة ضمن الإطار المحدد.</p>:<>
          <strong className="madar-score"><bdi>{applied} / {applicable.length}</bdi></strong>
          <p>ضوابط مطبقة من إجمالي الضوابط المنطبقة</p>
          <progress aria-label="تقدّم التطبيق" value={applied} max={applicable.length}/>
        </>}
      </section>
      <RiskSummary rows={risks}/><AssessmentQueue cycles={scopedCycles}/>
    </div></>}
  </main>;
}
