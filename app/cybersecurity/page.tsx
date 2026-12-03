"use client";
import { riyadhIsoDate, formatRiyadhTime } from "@/lib/dates";
import GrcAttention from "@/components/GrcAttention";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { requireProfile, type UserRole } from "@/lib/auth";
import { roleHomePath } from "@/lib/workspaces";
import { supabase } from "@/lib/supabase";
import { WorkflowMetric } from "@/components/WorkflowUI";
import { EVIDENCE_PRESENT, frameworkOf, isApplicable, isImplemented, isVerified, percentage } from "@/lib/compliance";

type Dashboard = { total:number; compliance:number; waiting_evidence:number; overdue:number; pending_review:number; verified:number; domains:{name:string;total:number;done:number;percentage:number}[] };
type DashboardControl = { id:number; domain_ar:string; implementation_status:string; evidence_status:string; verification_status:string; due_date:string|null; frameworks:unknown };

export default function Home() {
  const router = useRouter();
  const [authReady, setAuthReady] = useState(false);

  const [userRole, setUserRole] = useState<UserRole>("control_owner");


  const [stats, setStats] = useState<Dashboard | null>(null);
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
        const [controlResult,evidenceResult] = await Promise.all([
          supabase.from("controls").select("id,domain_ar,implementation_status,evidence_status,verification_status,due_date,frameworks!inner(code,name_ar,is_active)").eq("frameworks.is_active",true).eq("hierarchy_level","control"),
          supabase.from("evidence").select("id,controls!inner(frameworks!inner(is_active))",{count:"exact",head:true}).eq("controls.frameworks.is_active",true).eq("is_current",true).in("status",["pending_review","under_review"]),
        ]);
        if (controlResult.error || evidenceResult.error) throw controlResult.error || evidenceResult.error;
        const controls=(controlResult.data??[]) as DashboardControl[];
        const applicable=controls.filter(c=>isApplicable(c.implementation_status));
        const today=riyadhIsoDate();
        const domainMap=new Map<string,{name:string;total:number;done:number;percentage:number}>();
        applicable.forEach(c=>{const f=frameworkOf(c.frameworks);const name=`${f.code} · ${f.name_ar}`;const row=domainMap.get(name)??{name,total:0,done:0,percentage:0};row.total++;if(isImplemented(c.implementation_status))row.done++;row.percentage=percentage(row.done,row.total);domainMap.set(name,row)});
        const dashboard:Dashboard={total:applicable.length,compliance:percentage(applicable.filter(c=>isImplemented(c.implementation_status)).length,applicable.length),waiting_evidence:applicable.filter(c=>!EVIDENCE_PRESENT.has((c.evidence_status||"").toLowerCase())).length,overdue:applicable.filter(c=>Boolean(c.due_date&&c.due_date<today&&!isImplemented(c.implementation_status))).length,pending_review:evidenceResult.count??0,verified:applicable.filter(c=>isVerified(c.verification_status)).length,domains:[...domainMap.values()]};
        if (mounted) { setStats(dashboard); setError(""); setUpdatedAt(formatRiyadhTime(new Date())); }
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
            <div className="cgp-dashboard-hero-copy"><span className="cgp-dashboard-eyebrow"><i aria-hidden="true"/>متابعة تشغيلية مباشرة</span><h1>لوحة المتابعة التشغيلية</h1><p>رؤية يومية للقرارات المطلوبة، الأدلة الناقصة، وحالة الالتزام.</p><small>{userRole==="control_owner"?"الضوابط المسندة إليك فقط":"جميع الضوابط ضمن نطاقك"}{updatedAt&&` · آخر تحديث ${updatedAt}`}</small></div>
            <div className="cgp-dashboard-hero-score"><span>نسبة الالتزام</span><strong>{stats ? `${stats.compliance}%` : "—"}</strong><progress value={stats?.compliance ?? 0} max="100" aria-label="نسبة الالتزام الحالية"/><button type="button" disabled={refreshing} onClick={()=>setRefreshKey(k=>k+1)}>{refreshing?"جاري التحديث...":"تحديث البيانات"}</button></div>
          </header>
          {error&&<div role="alert" style={{background:"#fff2f0",color:"#b42318",padding:16,marginBottom:18,borderRadius:9}}>{error}</div>}
          {userRole==="nca_external_auditor"&&stats&&<div className="workflow-metrics"><WorkflowMetric label="الضوابط المطبقة ضمن نطاق التدقيق" value={stats.domains.reduce((sum,d)=>sum+d.done,0)}/><WorkflowMetric label="الضوابط غير المطبقة ضمن نطاق التدقيق" value={stats.total-stats.domains.reduce((sum,d)=>sum+d.done,0)}/></div>}
          {stats?.total===0&&<p>لا توجد ضوابط ضمن نطاق صلاحيتك حاليًا.</p>}
          <div className="workflow-metrics cgp-ops-metrics"><WorkflowMetric label="مهام متأخرة" value={stats ? stats.overdue : "—"} tone={stats?.overdue?"danger":"neutral"} icon={<MetricIcon name="clock"/>}/><WorkflowMetric label="تحتاج دليلًا" value={stats ? stats.waiting_evidence : "—"} tone={stats?.waiting_evidence?"warning":"neutral"} icon={<MetricIcon name="evidence"/>}/><WorkflowMetric label="بانتظار قرار مراجعة" value={stats ? stats.pending_review : "—"} tone={stats?.pending_review?"warning":"neutral"} icon={<MetricIcon name="review"/>}/><WorkflowMetric label="تم التحقق" value={stats ? stats.verified : "—"} tone="success" icon={<MetricIcon name="verified"/>}/></div>
          {userRole!=="nca_external_auditor"&&userRole!=="cyber_director"&&<section className="cgp-priority-card cgp-ops-priority"><div><span className="cgp-card-eyebrow">القرار التالي</span><h2>إجراء واحد واضح</h2><p>رتّبنا الأولوية حسب التأخير، ثم قرار المراجعة، ثم الأدلة الناقصة.</p></div>{(userRole==="admin"||userRole==="cybersecurity_team"||userRole==="control_owner")&&stats&&<NextDecision stats={stats} role={userRole}/>}</section>}
          <section className="cgp-ops-insight-grid" aria-label="ملخص الالتزام">
            <article className="cgp-ops-insight-card cgp-compliance-score">
              <div className="cgp-ops-insight-heading"><div><span>صورة الالتزام</span><h2>مؤشر الالتزام الحالي</h2></div>{(userRole==="admin"||userRole==="cybersecurity_team"||userRole==="cyber_director")&&<Link href="/reports">التقارير ←</Link>}</div>
              <div className="cgp-compliance-score-body"><strong>{stats ? `${stats.compliance}%` : "—"}</strong><div><progress value={stats?.compliance ?? 0} max="100" aria-label="نسبة الالتزام الحالية"/><p>{stats ? `${stats.verified} ضابطاً تم التحقق منه من أصل ${stats.total} ضمن نطاقك.` : "جاري احتساب مؤشر الالتزام."}</p></div></div>
            </article>
            <article className="cgp-ops-insight-card">
              <div className="cgp-ops-insight-heading"><div><span>التغطية التنظيمية</span><h2>حالة الأطر</h2></div><Link href="/controls">عرض الضوابط ←</Link></div>
              <div className="cgp-framework-bars">{stats?.domains.length ? stats.domains.slice(0, 5).map(domain=><div key={domain.name}><div><b>{domain.name}</b><strong>{domain.percentage}%</strong></div><progress value={domain.percentage} max="100" aria-label={`نسبة الالتزام في ${domain.name}`}/><small>{domain.done} من {domain.total} ضابط مطبق</small></div>) : <p className="cgp-ops-empty">لا توجد بيانات كافية لعرض الأطر التنظيمية.</p>}</div>
            </article>
          </section>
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

function NextDecision({stats,role}:{stats:Dashboard;role:UserRole}) {
 const reviewAllowed=role==="admin"||role==="cybersecurity_team";
 const decision=stats.overdue>0?{href:"/tasks?filter=overdue",count:stats.overdue,title:"عالج المهام المتأخرة",detail:"تجاوزت موعدها وتحتاج متابعة فورية.",tone:"danger"}:reviewAllowed&&stats.pending_review>0?{href:"/review",count:stats.pending_review,title:"اتخذ قرار مراجعة الأدلة",detail:"أدلة جاهزة تنتظر القبول أو الإرجاع.",tone:"info"}:stats.waiting_evidence>0?{href:"/tasks?filter=evidence",count:stats.waiting_evidence,title:"اطلب الأدلة الناقصة",detail:"ابدأ بالضوابط التي لم يرفع لها دليل بعد.",tone:"warning"}:{href:"/controls",count:stats.verified,title:"راجع نطاق الضوابط",detail:"لا توجد عناصر عاجلة ضمن نطاقك الآن.",tone:"success"};
 return <Link href={decision.href} className={`cgp-next-decision ${decision.tone}`}><span className="cgp-next-decision-count">{decision.count}</span><span><strong>{decision.title}</strong><small>{decision.detail}</small></span><b>فتح الإجراء ←</b></Link>;
}

function MetricIcon({name}:{name:"clock"|"evidence"|"review"|"verified"}) { const paths={clock:"M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0",evidence:"M6 3h9l3 3v15H6z M9 11h6 M9 15h6",review:"M12 3l7 3v5c0 4-3 7-7 9-4-2-7-5-7-9V6z M9 12l2 2 4-4",verified:"M12 3l7 3v5c0 4-3 7-7 9-4-2-7-5-7-9V6z M9 12l2 2 4-4"}; return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>; }
