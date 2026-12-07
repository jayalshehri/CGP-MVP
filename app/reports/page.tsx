"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { useRouter, useSearchParams } from "next/navigation";
import AssessmentPortfolio from "@/components/AssessmentPortfolio";
import { requireProfile } from "@/lib/auth";
import { evidenceState, readPages } from "@/lib/dashboard-data";
import { formatRiyadhDate, riyadhIsoDate } from "@/lib/dates";
import { readStrategyRows } from "@/lib/strategy-read";
import { supabase } from "@/lib/supabase";
import { countControls, rate, type ControlRow } from "./report-counts";
import styles from "./report.module.css";

type Framework = { id:number; code:string; name_ar:string; version:string };
type Evidence = { id:number; link_id:number|null; control_id:number; status:string; is_current:boolean };
type Snapshot = { frameworks:Framework[]; controls:ControlRow[]; evidence:Evidence[]; date:string };
type PrintView = "summary" | "detail";

export default function ReportsPage() {
  return <Suspense fallback={<p>جاري تجهيز التقارير…</p>}><ReportContent/></Suspense>;
}

function ReportContent() {
  const router = useRouter();
  const requested = useSearchParams().get("framework");
  const [snapshot, setSnapshot] = useState<Snapshot|null>(null);
  const [error, setError] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [printView, setPrintView] = useState<PrintView>("summary");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        await requireProfile(["admin","cybersecurity_team","cyber_director"]);
      } catch (cause) {
        if (active) router.replace(cause instanceof Error && cause.message.includes("تسجيل الدخول") ? "/login" : "/");
        return;
      }
      try {
        const [controls, evidence, frameworks] = await Promise.all([
          readPages<ControlRow>((from,to) => supabase.from("controls")
            .select("id,framework_id,control_code,title_ar,domain_ar,implementation_status,evidence_status,verification_status,due_date,control_owner,frameworks!inner(is_active)",{count:"exact"})
            .eq("frameworks.is_active",true).eq("hierarchy_level","control").order("id").range(from,to)),
          readStrategyRows<Evidence>((from,to) => supabase.rpc("grc_evidence_register",{}, {count:"exact"})
            .select("id,link_id,control_id,status,is_current").order("id").order("link_id",{nullsFirst:true}).range(from,to)
            .then(({data,error,count})=>({data:Array.isArray(data)?data:null,error,count})),
            row => `${row.id}/${row.link_id??"source"}`),
          supabase.from("frameworks").select("id,code,name_ar,version").eq("is_active",true).order("id")
        ]);
        if (frameworks.error || evidence.status!=="COMPLETE") throw new Error("incomplete report");
        if (active) setSnapshot({controls,evidence:evidence.data,frameworks:frameworks.data??[],date:riyadhIsoDate()});
      } catch { if (active) setError(true); }
    }
    void load();
    return () => { active=false; };
  },[router]);

  useEffect(() => {
    const reset = () => setPrintView("summary");
    window.addEventListener("afterprint",reset);
    return () => window.removeEventListener("afterprint",reset);
  },[]);

  function print(view:PrintView) {
    flushSync(() => setPrintView(view));
    window.print();
  }

  if (error) return <main dir="rtl"><p role="alert">تعذر تحميل بيانات التقرير كاملة.</p><button onClick={()=>window.location.reload()}>إعادة المحاولة</button></main>;
  if (!snapshot) return <main dir="rtl" role="status">جاري تجهيز التقارير…</main>;
  const {controls,evidence,frameworks,date} = snapshot;
  const code = requested || frameworks.find(f=>f.code==="ECC")?.code || frameworks[0]?.code || "";
  const selected = frameworks.find(f=>f.code===code);
  const rows = controls.filter(row=>row.framework_id===selected?.id);
  const counts = countControls(rows,date);
  const ids = new Set(rows.map(row=>row.id));
  const pending = evidence.filter(item=>ids.has(item.control_id)&&item.is_current&&evidenceState(item.status)==="pending").length;
  const grouped = new Map<string,ControlRow[]>();
  for (const row of rows) {
    const name=row.domain_ar || "غير مصنف";
    if (!grouped.has(name)) grouped.set(name,[]);
    grouped.get(name)!.push(row);
  }
  const domains = Array.from(grouped,([name,items])=>({name,...countControls(items,date)}))
    .sort((a,b)=>b.overdue-a.overdue || (b.applicable-b.verified)-(a.applicable-a.verified) || a.name.localeCompare(b.name,"ar"));
  const statuses = [
    {key:"implemented", label:"مطبقة", count:counts.implemented},
    {key:"in_progress", label:"قيد التنفيذ", count:rows.filter(r=>["partially_implemented","in_progress"].includes(r.implementation_status)).length},
    {key:"not_started", label:"لم تبدأ", count:rows.filter(r=>["not_implemented","not_started"].includes(r.implementation_status)).length},
    {key:"not_applicable", label:"غير منطبقة", count:rows.length-counts.applicable}
  ];
  const controlsUrl = `/controls?framework=${encodeURIComponent(code)}`;

  function exportCsv() {
    const values=[["Control Code","Title","Domain","Implementation","Evidence","Verification","Due Date","Owner"],...rows.map(r=>[
      r.control_code,r.title_ar,r.domain_ar,r.implementation_status,r.evidence_status,r.verification_status,r.due_date||"",r.control_owner||""
    ])];
    const csv=values.map(r=>r.map(cell=>`"${String(cell??"").replaceAll('"','""')}"`).join(",")).join("\r\n");
    const url=URL.createObjectURL(new Blob(["\ufeff"+csv],{type:"text/csv;charset=utf-8"}));
    const link=document.createElement("a"); link.href=url; link.download=`CGP-${code}-Report-${date}.csv`; link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <main dir="rtl" className={styles.page} data-print={printView}>
    <header className={styles.header}><div><h1>تقارير الالتزام</h1>
      <p>{selected?.name_ar || code} {selected?.version && `· الإصدار ${selected.version}`} · تاريخ التقرير {formatRiyadhDate(date)}</p>
      <strong className={styles.printOnly}>{printView==="summary"?"ملخص تنفيذي":"تقرير تفصيلي"}</strong></div>
      <div className={styles.actions}>
        <button disabled={!selected} onClick={()=>print("summary")}>ملخص تنفيذي PDF</button>
        <button disabled={!selected} onClick={()=>print("detail")}>تقرير تفصيلي PDF</button>
        <button disabled={!selected} onClick={exportCsv}>تنزيل بيانات الضوابط (CSV)</button>
      </div></header>
    <nav className={styles.frameworks} aria-label="الإطار التنظيمي">{frameworks.map(f=>
      <Link key={f.id} aria-current={code===f.code?"page":undefined} href={`/reports?framework=${encodeURIComponent(f.code)}`} scroll={false}>{f.code}</Link>)}</nav>
    {selected ? <>
      <section className={styles.metrics} aria-label="خلاصة التقرير">
        <div><span>الضوابط المنطبقة</span><strong>{counts.applicable}</strong><small>من إجمالي {rows.length} ضابطًا</small></div>
        <div><span>الضوابط المطبقة</span><strong>{counts.implemented}</strong><small>نسبة التطبيق · {rate(counts.implemented,counts.applicable)}</small></div>
        <div><span>المطبقة والمتحقق منها</span><strong>{counts.verified}</strong><small>نسبة التطبيق المتحقق منه · {rate(counts.verified,counts.applicable)}</small></div>
      </section>
      <section className={styles.card}><h2>التطبيق والتحقق حسب المجال</h2>
        <p>تُحسب النسبتان من الضوابط المنطبقة في كل مجال.</p>
        {domains.length ? <ul className={styles.domains}>{domains.map(d=><li key={d.name}>
          <Link href={`${controlsUrl}&domain=${encodeURIComponent(d.name)}`}>{d.name}</Link>
          <div className={styles.pair}><Bar label="مطبق" count={d.implemented} total={d.applicable}/>
          <Bar label="مطبق ومتحقق منه" count={d.verified} total={d.applicable}/></div>
        </li>)}</ul> : <p>لا توجد ضوابط ضمن هذا الإطار.</p>}
      </section>
      <button className={styles.toggle} aria-expanded={expanded} aria-controls="report-analysis" onClick={()=>setExpanded(!expanded)}>
        {expanded?"إخفاء التفاصيل":"عرض التفاصيل ومقارنة الأطر"}</button>
      <div id="report-analysis" className={styles.detail} data-open={expanded}>
        <section className={styles.card}><h2>تفاصيل الضوابط حسب المجال</h2>
          <p><Link href={`${controlsUrl}&due=overdue`}>ضوابط متأخرة · {counts.overdue}</Link>　·　أدلة بانتظار المراجعة · {pending}</p>
          <div className={styles.scroll}><table><thead><tr>{["المجال","المنطبقة","المطبقة","المطبقة والمتحقق منها","المتأخرة","فجوة التطبيق"].map(label=><th key={label}>{label}</th>)}</tr></thead>
          <tbody>{domains.map(d=><tr key={d.name}><th>{d.name}</th><td>{d.applicable}</td><td>{d.implemented}</td><td>{d.verified}</td><td>{d.overdue}</td><td>{rate(d.applicable-d.implemented,d.applicable)}</td></tr>)}</tbody></table></div>
          <div className={styles.statusLinks}>{statuses.map(status=><Link key={status.key} href={`${controlsUrl}&status=${status.key}`}>{status.label} · {status.count}</Link>)}</div>
        </section>
        <section className={styles.card}><h2>مقارنة الأطر التنظيمية</h2>
          <div className={styles.scroll}><table><thead><tr><th>الإطار</th><th>الضوابط المنطبقة</th><th>نسبة التطبيق</th><th>نسبة التطبيق المتحقق منه</th></tr></thead>
          <tbody>{frameworks.map(f=>{const totals=countControls(controls.filter(r=>r.framework_id===f.id),date);return <tr key={f.id}><th><Link href={`/reports?framework=${encodeURIComponent(f.code)}`} scroll={false}>{f.code}</Link></th><td>{totals.applicable}</td><td>{rate(totals.implemented,totals.applicable)}</td><td>{rate(totals.verified,totals.applicable)}</td></tr>;})}</tbody></table></div>
        </section>
      </div>
    </> : <p>لا يوجد إطار نشط مطابق لعرض بيانات الضوابط الحالية.</p>}
    {code&&<div className={styles.portfolio}><AssessmentPortfolio key={code} framework={code}/></div>}
  </main>;
}

function Bar({label,count,total}:{label:string;count:number;total:number}) {
  return <div className={styles.bar}><span>{label}</span><bdi>{rate(count,total)}</bdi>
    <progress aria-label={label} value={count} max={total||1}/><small>{count} من {total}</small></div>;
}
