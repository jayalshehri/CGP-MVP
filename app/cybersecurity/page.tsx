"use client";
import { riyadhIsoDate, formatRiyadhTime, formatRiyadhDate } from "@/lib/dates";
import { EvidenceChart } from "@/components/DashboardCharts";
import { controlLabels, filterControls, type ControlFilter, type Control, evidenceState, loadControls, loadEvidence, type Evidence } from "@/lib/dashboard-data";
import GrcAttention from "@/components/GrcAttention";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { requireProfile, type UserRole } from "@/lib/auth";
import { roleHomePath } from "@/lib/workspaces";
import { supabase } from "@/lib/supabase";
import { WorkflowMetric } from "@/components/WorkflowUI";
import { EVIDENCE_PRESENT, frameworkOf, isApplicable, isImplemented, isVerified } from "@/lib/compliance";

type Dashboard = { total:number; implemented:number; waiting_evidence:number; overdue:number; pending_review:number; verified:number };

export default function Home() {
  const router = useRouter();
  const [authReady, setAuthReady] = useState(false);

  const [userRole, setUserRole] = useState<UserRole>("control_owner");


  const [stats, setStats] = useState<Dashboard | null>(null);
  const [controls,setControls] = useState<Control[]>([]);
  const [pendingView,setPendingView] = useState(0);
  const [evidence,setEvidence] = useState<Evidence[]>([]);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let mounted = true;

    let running = false;
    async function loadUser() {
      if (running) return;
      running = true;
      setRefreshing(true);
      try {
        const { profile } = await requireProfile();
        if (!mounted) return;

        const homePath = roleHomePath(profile.role);
        if (homePath !== "/cybersecurity") { router.replace(homePath); return; }
        setUserRole(profile.role);

        setAuthReady(true);
        const [controls,docs] = await Promise.all([loadControls(),loadEvidence()]);
        const applicable=controls.filter(c=>isApplicable(c.implementation_status));
        const today=riyadhIsoDate();
        const dashboard:Dashboard={total:applicable.length,implemented:applicable.filter(c=>isImplemented(c.implementation_status)).length,waiting_evidence:applicable.filter(c=>!EVIDENCE_PRESENT.has((c.evidence_status||"").toLowerCase())).length,overdue:applicable.filter(c=>Boolean(c.due_date&&c.due_date<today&&!isImplemented(c.implementation_status))).length,pending_review:docs.filter(e=>evidenceState(e.status)==="pending").length,verified:applicable.filter(c=>isVerified(c.verification_status)).length};
        if (mounted) { setStats(dashboard); setControls(controls); setEvidence(docs); setError(""); setUpdatedAt(formatRiyadhTime(new Date())); }
      } catch (e) {
        if (mounted) { setStats(null); setError(e instanceof Error ? e.message : "تعذر تحميل البيانات. حاول مرة أخرى."); setAuthReady(true); }
        const { data } = await supabase.auth.getSession();
        if (!data.session && mounted) router.replace("/login/cyber");
      } finally { running = false; if (mounted) setRefreshing(false); }
    }
    void loadUser();
    const refresh = () => { if (document.visibilityState === "visible") void loadUser(); };
    window.addEventListener("focus", refresh);
    const timer = window.setInterval(refresh, 30000);
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) { setStats(null); router.replace("/login/cyber"); }
    });

    return () => {
      mounted = false;
      window.removeEventListener("focus", refresh);
      window.clearInterval(timer);
      listener.subscription.unsubscribe();
    };
  }, [router, refreshKey]);

  if (!authReady) {
    return <main dir="rtl" className="cgp-loading-screen" aria-busy="true" aria-label="جاري تحميل لوحة المتابعة"><span className="cgp-skeleton title"/><span className="cgp-skeleton" style={{width:"min(580px,90%)"}}/><div className="cgp-loading-metrics"><span className="cgp-skeleton metric"/><span className="cgp-skeleton metric"/><span className="cgp-skeleton metric"/><span className="cgp-skeleton metric"/></div></main>;
  }

  return (
    <main dir="rtl" className="cgp-ops-page">
      <div className="cgp-page-body" style={{display:"flex",minHeight:"calc(100vh - 86px)"}}>
        <section className="cgp-content cgp-ops-content">
          <header className="cgp-dashboard-hero">
            <div className="cgp-dashboard-hero-copy"><span className="cgp-dashboard-eyebrow"><i aria-hidden="true"/>متابعة تشغيلية مباشرة</span><h1>المتابعة اليومية</h1><small>{userRole==="control_owner"?"الضوابط المسندة إليك فقط":"جميع الضوابط ضمن نطاقك"}{updatedAt&&` · آخر تحديث ${updatedAt}`}</small></div>
            <div className="cgp-dashboard-hero-score"><button type="button" disabled={refreshing} onClick={()=>setRefreshKey(k=>k+1)}>{refreshing?"جاري التحديث...":"تحديث البيانات"}</button></div>
          </header>
          {error&&<div role="alert" style={{background:"#fff2f0",color:"#b42318",padding:16,marginBottom:18,borderRadius:9}}>{error}</div>}
          {userRole==="nca_external_auditor"&&stats&&<div className="workflow-metrics"><WorkflowMetric label="الضوابط المطبقة ضمن نطاق التدقيق" value={stats.implemented}/><WorkflowMetric label="الضوابط غير المطبقة ضمن نطاق التدقيق" value={stats.total-stats.implemented}/></div>}
          {stats?.total===0&&<p>لا توجد ضوابط ضمن نطاق صلاحيتك حاليًا.</p>}
          <div className="workflow-metrics cgp-ops-metrics"><WorkflowMetric label="مهام متأخرة" value={stats ? stats.overdue : "—"} tone={stats?.overdue?"danger":"neutral"} icon={<MetricIcon name="clock"/>}/><WorkflowMetric label="تحتاج دليلًا" value={stats ? stats.waiting_evidence : "—"} tone={stats?.waiting_evidence?"warning":"neutral"} icon={<MetricIcon name="evidence"/>}/><a href="#dashboard-evidence" onClick={()=>setPendingView(v=>v+1)}><WorkflowMetric label="أدلة تنتظر القرار" value={stats ? stats.pending_review : "—"} tone={stats?.pending_review?"warning":"neutral"} icon={<MetricIcon name="review"/>}/></a><WorkflowMetric label="تم التحقق" value={stats ? stats.verified : "—"} tone="success" icon={<MetricIcon name="verified"/>}/></div>
          {userRole!=="nca_external_auditor"&&userRole!=="cyber_director"&&<section className="cgp-priority-card cgp-ops-priority"><div><span className="cgp-card-eyebrow">القرار التالي</span><h2>إجراء واحد واضح</h2><p>رتّبنا الأولوية حسب التأخير، ثم قرار المراجعة، ثم الأدلة الناقصة.</p></div>{(userRole==="admin"||userRole==="cybersecurity_team"||userRole==="control_owner")&&stats&&<NextDecision stats={stats} role={userRole}/>}</section>}
          {stats&&<ControlFollowup rows={controls}/>}
          {stats&&<div id="dashboard-evidence" style={{scrollMarginTop:90}}><EvidenceChart key={pendingView} initial={pendingView?"pending":"all"} rows={evidence} canReview={["admin","cybersecurity_team","cyber_director"].includes(userRole)}/></div>}
          {userRole!=="nca_external_auditor"&&<GrcAttention key={refreshKey} compact/>}<div className="cgp-ops-actions">
            {userRole!=="nca_external_auditor"&&<Link href="/tasks" className="primary">فتح مهامي / التكليفات ←</Link>}
            <Link href="/controls" className="secondary">عرض جميع الضوابط</Link>
            {userRole==="control_owner"&&<Link href="/evidence" className="secondary">مركز الأدلة</Link>}
          </div>
        </section>
      </div>
    </main>
  );
}

function ControlFollowup({rows}:{rows:Control[]}) {
  const [framework,setFramework]=useState("all");
  const [filter,setFilter]=useState<ControlFilter>("all");
  const [limit,setLimit]=useState(10);
  const codes=Array.from(new Set(rows.map(row=>frameworkOf(row.frameworks).code))).sort();
  const scoped=rows.filter(row=>framework==="all"||frameworkOf(row.frameworks).code===framework);
  const visible=filterControls(scoped,filter);
  return <section className="madar-card" aria-labelledby="daily-controls-heading">
    <h2 id="daily-controls-heading">تفاصيل متابعة الضوابط</h2>
    <label>الإطار التنظيمي <select value={framework} onChange={e=>{setFramework(e.target.value);setLimit(10);}}>
      <option value="all">جميع الأطر</option>{codes.map(code=><option key={code}>{code}</option>)}
    </select></label>
    <div className="madar-filters">{(Object.keys(controlLabels) as ControlFilter[]).map(key=>
      <button key={key} className="madar-filter" aria-pressed={filter===key} onClick={()=>{setFilter(key);setLimit(10);}}>
        {controlLabels[key]} · {filterControls(scoped,key).length}
      </button>)}</div>
    {visible.length ? <div className="madar-scroll"><table className="workflow-table">
      <thead><tr><th>رقم الضابط</th><th>الضابط</th><th>الإطار</th><th>مالك الضابط</th><th>الموعد</th></tr></thead>
      <tbody>{visible.slice(0,limit).map(row=><tr key={row.id}>
        <td><Link href={`/controls/${row.id}`}><bdi>{row.control_code}</bdi></Link></td><td>{row.title_ar}</td>
        <td>{frameworkOf(row.frameworks).code}</td><td>{row.control_owner||"غير معيّن"}</td><td>{formatRiyadhDate(row.due_date)}</td>
      </tr>)}</tbody></table></div> : <p>لا توجد ضوابط مطابقة ضمن نطاقك.</p>}
    {visible.length>limit&&<button className="madar-filter" onClick={()=>setLimit(limit+20)}>عرض المزيد ({visible.length-limit})</button>}
  </section>;
}

function NextDecision({stats,role}:{stats:Dashboard;role:UserRole}) {
 const reviewAllowed=role==="admin"||role==="cybersecurity_team";
 const decision=stats.overdue>0?{href:"/tasks?filter=overdue",count:stats.overdue,title:"عالج المهام المتأخرة",detail:"تجاوزت موعدها وتحتاج متابعة فورية.",tone:"danger"}:reviewAllowed&&stats.pending_review>0?{href:"/review",count:stats.pending_review,title:"اتخذ قرار مراجعة الأدلة",detail:"أدلة جاهزة تنتظر القبول أو الإرجاع.",tone:"info"}:stats.waiting_evidence>0?{href:"/tasks?filter=evidence",count:stats.waiting_evidence,title:"اطلب الأدلة الناقصة",detail:"ابدأ بالضوابط التي لم يرفع لها دليل بعد.",tone:"warning"}:{href:"/controls",count:stats.verified,title:"راجع نطاق الضوابط",detail:"لا توجد عناصر عاجلة ضمن نطاقك الآن.",tone:"success"};
 return <Link href={decision.href} className={`cgp-next-decision ${decision.tone}`}><span className="cgp-next-decision-count">{decision.count}</span><span><strong>{decision.title}</strong><small>{decision.detail}</small></span><b>فتح الإجراء ←</b></Link>;
}

function MetricIcon({name}:{name:"clock"|"evidence"|"review"|"verified"}) { const paths={clock:"M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0",evidence:"M6 3h9l3 3v15H6z M9 11h6 M9 15h6",review:"M12 3l7 3v5c0 4-3 7-7 9-4-2-7-5-7-9V6z M9 12l2 2 4-4",verified:"M12 3l7 3v5c0 4-3 7-7 9-4-2-7-5-7-9V6z M9 12l2 2 4-4"}; return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>; }
