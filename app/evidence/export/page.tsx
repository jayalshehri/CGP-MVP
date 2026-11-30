"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { requireProfile } from "@/lib/auth";
import { formatRiyadhDateTime, riyadhIsoDate } from "@/lib/dates";
import { getEccCatalogLabel } from "@/lib/ecc-catalog-labels";
import { command, packageRequest, reasonLabels, type Control, type Preview, type Scope, type Job } from "./client";
import "./package.css";

export default function AuditEvidencePackage(){
  const [catalog,setCatalog]=useState<Control[]|null>(null);
  const [jobs,setJobs]=useState<Job[]>([]);
  const [from,setFrom]=useState("");
  const [to,setTo]=useState("");
  const [sample,setSample]=useState(false);
  const [selected,setSelected]=useState<number[]>([]);
  const [search,setSearch]=useState("");
  const [mode,setMode]=useState<Scope["mode"]>("audit");
  const [previous,setPrevious]=useState(false);
  const [preview,setPreview]=useState<Preview|null>(null);
  const [previewing,setPreviewing]=useState(false);
  const [message,setMessage]=useState("");
  const [problem,setProblem]=useState("");
  const [loadError,setLoadError]=useState("");
  const [busy,setBusy]=useState("");
  const lock=useRef(false);
  const requestKey=useRef("");
  const jobsTitle=useRef<HTMLHeadingElement>(null);

  useEffect(()=>{
    let live=true;
    void (async()=>{
      try {
        await requireProfile(["admin"]);
        const [controls,list]=await Promise.all([command<Control[]>("catalog"),command<Job[]>("list")]);
        if(!live)return;
        setCatalog(controls);
        setJobs(list);
        const today=riyadhIsoDate();
        setFrom(today.slice(0,4)+"-01-01");
        setTo(today);
      }catch(e){if(live)setLoadError(e instanceof Error&&e.message==="UNAVAILABLE"?"تعذر تحميل خدمة تصدير الأدلة. أعد المحاولة.":"ميزة التصدير متاحة لمدير النظام فقط.");}
    })();
    return()=>{live=false;};
  },[]);
  const scope=useMemo<Scope>(()=>({mode,from,to,ids:sample?[...selected].sort((a,b)=>a-b):null,previous:mode==="internal"&&previous}),[mode,from,to,sample,selected,previous]);
  const invalid=!from||!to||from>to||(sample&&!selected.length);
  useEffect(()=>{
    if(!catalog?.length||invalid)return;
    let live=true;
    const timer=window.setTimeout(()=>{
      setPreviewing(true);
      void command<Preview>("preview",{scope}).then(result=>{if(live){setPreview(result);requestKey.current=crypto.randomUUID();}})
        .catch(()=>{if(live)setProblem("تعذرت معاينة الحزمة لهذا النطاق. أعد المحاولة.");})
        .finally(()=>{if(live)setPreviewing(false);});
    },240);
    return()=>{live=false;clearTimeout(timer);};
  },[catalog,scope,invalid]);
  const refresh=useCallback(async()=>{setJobs(await command<Job[]>("list"));},[]);
  const pending=jobs.some(job=>job.status==="queued"||job.status==="building");
  useEffect(()=>{
    if(!pending)return;
    const timer=window.setInterval(()=>void refresh().catch(()=>{}),3500);
    return()=>clearInterval(timer);
  },[pending,refresh]);
  const filtered=catalog?.filter(c=>!search.trim()||(c.code+" "+getTitle(c)).includes(search.trim()))??[];
  const reset=()=>{setPreview(null);setProblem("");setMessage("");setPreviewing(false);};
  const exclusive=async(key:string,task:()=>Promise<void>)=>{
    if(lock.current)return;
    lock.current=true;setBusy(key);setProblem("");setMessage("");
    try {await task();}
    catch(e){
      const code=e instanceof Error?e.message:"";
      if(code==="PREVIEW_CHANGED"){
        setPreview(null);
        try{setPreview(await command<Preview>("preview",{scope}));requestKey.current=crypto.randomUUID();}catch{}
        setProblem("تغيّرت الأدلة منذ المعاينة. راجع القائمة المحدثة ثم جهّز الحزمة مرة أخرى.");
      }else setProblem(code==="EXPORT_LIMIT"?"يوجد طلبان قيد التجهيز. انتظر اكتمال أحدهما ثم أعد المحاولة."
        :code==="DOWNLOAD_DENIED"||code==="FORBIDDEN"?"الحزمة غير متاحة لحسابك حاليًا. قد تكون الصلاحية أو المشاركة تغيّرت."
        :"تعذر إكمال العملية. جرّب مرة أخرى.");
    }finally{lock.current=false;setBusy("");}
  };
  const retry=(id:string)=>void exclusive(id,async()=>{
    await packageRequest("start",id);
    await refresh();
    setMessage("أُرسل طلب التجهيز. ستظهر حالة الحزمة هنا.");
  });
  const create=()=>void exclusive("create",async()=>{
    if(!preview||invalid)return;
    const job=await command<{id:string}>("create",{scope,fingerprint:preview.fingerprint,requestKey:requestKey.current});
    await refresh();
    if(job.id)await packageRequest("start",job.id);
    await refresh();
    setMessage("جارٍ تجهيز الحزمة. لما تجهز يظهر زر التنزيل في القائمة.");
    jobsTitle.current?.focus();
  });
  const download=(job:Job)=>void exclusive(job.id,async()=>{
    const name="CGP-ECC-2-2024-"+job.mode+"-"+job.to+".zip";
    const browser=window as Window & {showSaveFilePicker?:(opts:{suggestedName:string})=>Promise<{createWritable:()=>Promise<WritableStream<Uint8Array>>}>};
    if(browser.showSaveFilePicker){
      try{
        const file=await browser.showSaveFilePicker({suggestedName:name});
        const response=await packageRequest("download",job.id);
        if(!response.body)throw Error("UNAVAILABLE");
        await response.body.pipeTo(await file.createWritable());
        setMessage("تم تنزيل الحزمة.");return;
      }catch(e){
        if(e instanceof DOMException&&e.name==="AbortError")return;
        if(!(e instanceof DOMException&&e.name==="SecurityError"))throw e;
      }
    }
    const response=await packageRequest("download",job.id);
    const url=URL.createObjectURL(await response.blob());
    const anchor=document.createElement("a");
    anchor.href=url;anchor.download=name;document.body.append(anchor);anchor.click();anchor.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30_000);
    setMessage("تم إرسال الحزمة للتنزيل.");
  });

  if(loadError)return <main className="workflow-page audit-export" dir="rtl"><Link href="/evidence">العودة إلى سجل الأدلة</Link><h1>حزمة أدلة التدقيق</h1><p role="alert">{loadError}</p><button onClick={()=>location.reload()}>إعادة التحميل</button></main>;
  if(!catalog)return <main className="workflow-page audit-export" dir="rtl" role="status">جارٍ تحميل حزمة أدلة التدقيق…</main>;
  if(!catalog.length)return <main className="workflow-page audit-export" dir="rtl"><Link href="/evidence">العودة إلى سجل الأدلة</Link><h1>حزمة أدلة التدقيق</h1><p>إطار ECC لهذا الإصدار غير متاح للتصدير حاليًا.</p></main>;

  return <main className="workflow-page audit-export" dir="rtl">
    <Link className="export-back" href="/evidence">سجل الأدلة <span aria-hidden="true">‹</span></Link>
    <header><h1>حزمة أدلة التدقيق</h1><p>ملف واحد مرتب بأرقام الضوابط، مع فهرس يوضح وش تم تضمينه ووش ناقص.</p></header>
    <div className="export-grid">
      <section className="export-panel" aria-labelledby="scope-title">
        <h2 id="scope-title"><span aria-hidden="true">1</span> حدّد نطاق الحزمة</h2>
        <p className="export-framework"><strong>الضوابط الأساسية للأمن السيبراني</strong> <bdi>ECC-2-2024</bdi></p>
        <label>الضوابط المطلوبة<select value={sample?"sample":"all"} onChange={e=>{reset();setSample(e.target.value==="sample");}}>
          <option value="all">كامل الإطار ({catalog.length} ضابط)</option><option value="sample">اختيار عينة من الضوابط</option>
        </select></label>
        {sample&&<div className="export-sample">
          <label>البحث في الضوابط <input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="رقم الضابط أو عنوانه"/></label>
          <p>{selected.length} محددة</p>
          <div className="export-options" role="group" aria-label="ضوابط العينة">
            {filtered.length?filtered.map(c=><label key={c.id}><input type="checkbox" checked={selected.includes(c.id)} onChange={e=>{const checked=e.target.checked;reset();setSelected(x=>checked?[...x,c.id]:x.filter(i=>i!==c.id));}}/><bdi>{c.code}</bdi><span>{getTitle(c)}</span></label>):<p>ما فيه ضابط يطابق البحث.</p>}
          </div>
        </div>}
        <div className="export-dates">
          <label>بداية فترة التدقيق<input type="date" dir="ltr" value={from} onChange={e=>{reset();setFrom(e.target.value);}}/></label>
          <label>نهاية فترة التدقيق<input type="date" dir="ltr" value={to} onChange={e=>{reset();setTo(e.target.value);}}/></label>
        </div>
        <p className="export-help">التواريخ ميلادية. نطابق الفترة التي يغطيها الدليل، مو تاريخ رفعه.</p>
        <fieldset><legend>نوع الحزمة</legend>
          <label><input type="radio" name="package-mode" checked={mode==="audit"} onChange={()=>{reset();setMode("audit");}}/><span><strong>حزمة التدقيق</strong><small>الأدلة المقبولة والمسموح بمشاركتها ضمن النطاق.</small></span></label>
          <label><input type="radio" name="package-mode" checked={mode==="internal"} onChange={()=>{reset();setMode("internal");}}/><span><strong>تصدير داخلي</strong><small>يشمل حالات مراجعة أخرى. ليس للتسليم الخارجي.</small></span></label>
          {mode==="internal"&&<label><input type="checkbox" checked={previous} onChange={e=>{reset();setPrevious(e.target.checked);}}/> تشمل الإصدارات السابقة</label>}
        </fieldset>
      </section>
      <section className="export-panel" aria-labelledby="preview-title">
        <h2 id="preview-title"><span aria-hidden="true">2</span> راجع قبل التنزيل</h2>
        <div aria-live="polite">
          {invalid?<p className="export-note">{sample&&!selected.length?"اختر ضابطًا واحدًا على الأقل.":"حدد فترة ميلادية صحيحة."}</p>
            :previewing||!preview&&!problem?<p role="status">جارٍ حساب محتويات الحزمة…</p>:null}
          {preview&&<><dl className="export-metrics"><div><dt>ضوابط في النطاق</dt><dd>{preview.controls.length}</dd></div><div><dt>ملفات داخل الحزمة</dt><dd>{preview.items.length}</dd></div><div><dt>بلا دليل مقبول مؤهل</dt><dd>{preview.missing.length}</dd></div></dl>
          <p className="export-note">{!preview.items.length?"لا توجد ملفات مؤهلة. يمكنك تنزيل الفهرس والملخص وحدهما.":preview.missing.length?"تظهر الضوابط التي ينقصها دليل مقبول في الملخص.":"لكل ضابط في النطاق دليل مقبول مؤهل. هذا لا يعني تحقق الامتثال."}</p></>}
        </div>
        {preview&&<>
          <details open><summary>محتويات الحزمة</summary><ul>{preview.items.slice(0,5).map(x=><li key={x.controlId+"-"+x.evidenceId}><bdi>{x.code}</bdi><bdi dir="auto">{x.name}</bdi></li>)}{preview.items.length>5&&<li>و{preview.items.length-5} ملفًا في الفهرس</li>}<li>فهرس وملخص التدقيق <bdi>XLSX</bdi></li></ul></details>
          {(preview.missing.length+preview.excluded.length)>0&&<details><summary>النواقص والاستبعادات ({preview.missing.length+preview.excluded.length})</summary><ul className="export-issues">{preview.missing.map(c=><li key={c.id}><bdi>{c.code}</bdi><span>بلا دليل مقبول مؤهل</span></li>)}{preview.excluded.map((x,i)=><li key={x.controlId+"-"+i}><bdi>{x.code}</bdi><bdi dir="auto">{x.name}</bdi><span>{reasonLabels[x.reason]??"غير مؤهل"}</span></li>)}</ul></details>}
        </>}
        <button type="button" className="export-primary export-prepare" disabled={!preview||invalid||!!busy} onClick={create}>{busy==="create"?"جارٍ بدء الطلب…":mode==="audit"?"تجهيز حزمة التدقيق":"تجهيز التصدير الداخلي"}</button>
        <p className="export-help">ما يُرسل أي ملف للمدقق تلقائيًا.</p>
        {problem&&<div className="export-note export-error" role="alert">{problem}{!preview&&!invalid&&<button type="button" onClick={()=>void exclusive("preview",async()=>{setPreview(await command<Preview>("preview",{scope}));requestKey.current=crypto.randomUUID();})}>إعادة المعاينة</button>}</div>}
      </section>
    </div>
    <section className="export-panel export-jobs" aria-labelledby="jobs-title">
      <div className="export-job-header"><h2 id="jobs-title" tabIndex={-1} ref={jobsTitle}>الحزم الأخيرة</h2><button type="button" className="export-secondary" disabled={!!busy} onClick={()=>void exclusive("refresh",refresh)}>تحديث الحالة</button></div>
      {message&&<p role="status">{message}</p>}
      {!jobs.length&&<p className="export-help">بعد تجهيز الحزمة تظهر هنا للتنزيل.</p>}
      {jobs.map(job=><article key={job.id} className="export-job">
        <div><strong>{job.mode==="audit"?"حزمة أدلة التدقيق":"تصدير داخلي"}</strong>
          <p className="export-help"><bdi>{job.from}</bdi> إلى <bdi>{job.to}</bdi> · {job.count} ملف · {formatRiyadhDateTime(job.createdAt)}</p>
          {job.status==="incomplete"&&<p className="export-help">
            {job.failure?.reason==="source_unavailable"?<>تعذر جلب <bdi dir="auto">{job.failure.fileName}</bdi> · <bdi>{job.failure.code}</bdi></>:job.failure?.reason==="size_limit"?"الحزمة أكبر من حد التخزين. جرّب نطاقًا أصغر.":"تعذر إكمال التجهيز."}</p>}
        </div>
        <div className="export-job-actions"><span className={"export-state "+job.status}>{statusLabel[job.status]}</span>
          {job.status==="ready"&&<button type="button" className="export-primary" disabled={!!busy} onClick={()=>download(job)}>{busy===job.id?"جارٍ التنزيل…":"تنزيل ZIP"}</button>}
          {(job.status==="incomplete"||job.status==="queued")&&<button type="button" className="export-secondary" disabled={!!busy} onClick={()=>retry(job.id)}>{job.status==="queued"?"بدء التجهيز":"إعادة المحاولة"}</button>}
        </div>
      </article>)}
    </section>
  </main>;
}
const statusLabel: Record<Job["status"],string>={queued:"بانتظار التجهيز",building:"قيد التجهيز",ready:"جاهزة",incomplete:"غير مكتملة",expired:"انتهت صلاحيتها"};
const getTitle=(c:Control)=>getEccCatalogLabel(c.code)||c.title;
