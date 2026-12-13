"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { readStrategyRows } from "@/lib/strategy-read";
import { formatRiyadhDate, riyadhIsoDate } from "@/lib/dates";
import ui from "@/components/registers/register.module.css";
import Editor, { Findings } from "./Editor";
import { type Assessment, type Data, kinds, levels, priorities, quantum, statuses, result } from "./assessment";
import { clauses, sections, standard, source, pageUrl } from "./standard";
import s from "./crypto.module.css";

const tabs = {home:"نظرة عامة",register:"سجل التشفير",standard:"تقييم المعايير",plan:"خطة المعالجة"};
type Tab = keyof typeof tabs;

async function list<T extends {id:number|string}>(table:string,columns:string) {
  const response=await readStrategyRows((from,to)=>supabase.from(table).select(columns,{count:"exact"})
    .order("id").range(from,to),item=>(item as unknown as T).id);
  if (response.error) throw Error(table);
  return response.data as unknown as T[];
}

async function evidenceList() {
  return list<Data["evidence"][number]>("evidence","id,evidence_name,control_id,status,is_current,valid_until");
}

async function loadData():Promise<Data> {
  const {profile}=await requireProfile(["admin","cyber_director"]);
  const [assets,records,evidence,risks,projects,controls]=await Promise.all([
    list<Data["assets"][number]>("assets","id,asset_code,name_ar,business_owner,technical_owner,data_classification"),
    list<Assessment>("crypto_assessments","*"),
    evidenceList(),
    list<Data["risks"][number]>("cyber_risks","id,risk_code,risk_title,asset_id"),
    list<Data["projects"][number]>("cybersecurity_projects","id,project_code,name_ar"),
    supabase.from("controls").select("id,control_code,title_ar,frameworks!inner(code)")
      .eq("frameworks.code","ECC").in("control_code",["2-8-3-1","2-8-3-2","2-8-3-3"]).order("control_code")
  ]);
  if (controls.error) throw Error("controls");
  return {assets,records,evidence,risks,projects,controls:controls.data,manage:profile.role==="admin"};
}

function Library({data}:{data:Data}) {
  const [search,setSearch]=useState("");
  const shown=sections.filter(([id,,title,prompt])=>[id,title,prompt,...(clauses[id]||"").split(" ").map(code=>id+"-"+code)]
    .join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  return <section className={s.card}>
    <div className={s.bar}><h2>المعايير الوطنية للتشفير</h2>
      <a href={source} target="_blank" rel="noreferrer">الوثيقة الكاملة ↗</a></div>
    <p>اختر «إضافة تقييم» لتطبيق الأسئلة على أحد الأصول، أو افتح القسم لمراجعة أرقام البنود والمرجع.</p>
    <div className={s.actions}>{data.controls.map(c=>
      <Link key={c.id} href={"/controls/"+c.id} className={ui.chip} title={c.title_ar}><bdi>ECC {c.control_code}</bdi></Link>)}</div>
    <input type="search" aria-label="بحث في المعيار" placeholder="ابحث عن قسم أو رقم بند" value={search} onChange={e=>setSearch(e.target.value)}/>
    {!shown.length && <p>لم نجد بندًا مطابقًا.</p>}
    {shown.map(([id,page,title,prompt])=><details key={id}>
      <summary><bdi>{id}</bdi> · {title}</summary>
      <p>{prompt}</p>
      <div className={s.refs}>{clauses[id]?.split(" ").map(code=><bdi key={code}>{id}-{code}</bdi>)}</div>
      <a href={pageUrl(page)} target="_blank" rel="noreferrer">المرجع الرسمي · ص {page} ↗</a>
    </details>)}
  </section>;
}

function Register({data,assetId,firstTab,update}:{data:Data;assetId:number|null;firstTab:Tab;update:(data:Data)=>void}) {
  const [tab,setTab]=useState(firstTab);
  const [search,setSearch]=useState("");
  const [filter,setFilter]=useState("");
  const [selected,select]=useState<Assessment>();
  const [editing,edit]=useState(false);
  const [notice,setNotice]=useState("");
  const today=riyadhIsoDate();
  const assets=new Map(data.assets.map(a=>[a.id,a]));
  const currentAsset=assetId?assets.get(assetId):null;
  const latest=new Map<string,Assessment>();
  for (const row of data.records) {
    if ((latest.get(row.usage_id)?.revision??0)<row.revision) latest.set(row.usage_id,row);
  }
  const rows=Array.from(latest.values()).filter(row=>!assetId||row.asset_id===assetId)
    .sort((a,b)=>b.created_at.localeCompare(a.created_at))
    .map(row=>({row,asset:assets.get(row.asset_id??0),...result(row,data,today)}));
  const gaps=rows.filter(r=>r.gap).sort((a,b)=>a.row.details.due.localeCompare(b.row.details.due));
  const evaluated=rows.filter(r=>r.status!=="pending").length;
  const passed=rows.filter(r=>r.status==="pass").length;
  const ready=rows.filter(r=>r.qReady).length;
  const late=gaps.filter(r=>r.overdue).length;
  const urgent=gaps.filter(r=>["critical","high"].includes(r.row.details.priority)).length;
  const percent=(value:number,total:number)=>total?Math.round(100*value/total)+"%":"—";
  const history=selected?data.records.filter(r=>r.usage_id===selected.usage_id).sort((a,b)=>b.revision-a.revision):[];
  const canEdit=data.manage && (!selected || (!!selected.asset_id && selected.id===history[0]?.id));
  function navigate(next:Tab,status="") {
    setTab(next);setSearch("");setFilter(status);select(undefined);setNotice("");
  }
  function open(row:Assessment) {
    select(row);
    window.scrollTo(0,0);
  }
  const visible=(tab==="plan"?gaps:rows).filter(r=>
    (!filter||r.status===filter|| (filter==="late"&&r.overdue) || (filter==="ready"&&r.qReady)) &&
    [r.row.details.name,r.row.details.owner,r.row.details.assignee,r.asset?.name_ar,r.asset?.asset_code,r.row.details.algorithm]
      .join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  const info=selected?.details;
  const evidence=data.evidence.find(e=>e.id===selected?.evidence_id);
  const linkedProject=data.projects.find(p=>p.id===selected?.project_id);
  const linkedRisk=data.risks.find(r=>r.id===selected?.risk_id);
  return <main className={ui.page+" "+s.page} dir="rtl">
    <header className={ui.header}>
      <div><span className={ui.eyebrow}>المعايير الوطنية للتشفير · <bdi>{standard}</bdi></span>
        <h1>إدارة التشفير</h1>
        {assetId && <p>{currentAsset?.name_ar||"الأصل غير متاح"} · <Link href="/cryptography">جميع الأصول</Link></p>}
      </div>
      {!editing && canEdit && (data.assets.length?
        <button className={ui.primary} onClick={()=>{edit(true);setNotice("");}}>{selected?"إعادة التقييم":"＋ إضافة تقييم"}</button>:
        <Link className={ui.primary} href="/assets">إضافة أصل</Link>)}
    </header>
    {editing?<Editor data={data} previous={selected} assetId={currentAsset?.id??null} cancel={()=>edit(false)}
      refreshEvidence={async()=>update({...data,evidence:await evidenceList()})}
      saved={record=>{
        update({...data,records:[...data.records,record]});edit(false);navigate("register");open(record);
        setNotice("حُفظ التقييم في سجل التشفير.");
      }}/>:<>
      <nav className={s.tabs} aria-label="إدارة التشفير">{Object.entries(tabs).map(([key,title])=>
        <button key={key} aria-current={tab===key?"page":undefined} onClick={()=>navigate(key as Tab)}>{title}
          {key==="plan" && gaps.length>0 && <b>{gaps.length}</b>}</button>)}</nav>
      {notice && <p role="status" className={s.notice}>{notice}</p>}
      {selected && info?<section className={s.card}>
        <div className={s.bar}><h2>{info.name}</h2><button className={ui.secondary} onClick={()=>{select(undefined);setNotice("");}}>رجوع</button></div>
        <p>{assets.get(selected.asset_id??0)?.name_ar||"أصل غير متاح"} · {kinds[info.kind]} · مراجعة {selected.revision} · {formatRiyadhDate(selected.created_at)}</p>
        <Findings row={selected} data={data}/>
        <dl className={s.facts}>{[
          ["المسؤول",info.owner],["النطاق",info.scope],["التصنيف",info.classification],["المستوى",levels[info.level]],
          ["التقنية",info.protocol],["الخوارزمية",info.algorithm],["طول المفتاح",info.keyLength],["تبادل المفاتيح",info.exchange],
          ["إدارة المفاتيح",info.management],["المسار الكمي",quantum[info.quantum]],["مرجع الدليل",info.proof],["الملاحظات",info.remarks]
        ].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||"—"}</dd></div>)}</dl>
        {evidence && <p>الدليل المرتبط · <Link href={"/controls/"+evidence.control_id}>{evidence.evidence_name}</Link></p>}
        {info.action && <p>{info.action} · {info.assignee} · {formatRiyadhDate(info.due)} · أولوية {priorities[info.priority]}</p>}
        <div className={s.actions}>
          {linkedProject && <Link href={"/roadmap/"+linkedProject.id}>{linkedProject.name_ar}</Link>}
          {linkedRisk && <Link href={"/risks?risk="+linkedRisk.id}>{linkedRisk.risk_title}</Link>}
          {!linkedRisk && canEdit && result(selected,data,today).gap &&
            <Link className={ui.secondary} href={"/risks/new?asset="+selected.asset_id+"&crypto="+selected.id}>تسجيل خطر من الفجوة</Link>}
        </div>
        <details><summary>الأقسام المشمولة بالتقييم</summary>
          {result(selected,data,today).applicable.map(([id,page,title])=>
            <div className={s.line} key={id}><a href={pageUrl(page)} target="_blank" rel="noreferrer"><bdi>{id}</bdi> · {title}</a>
              <span>{statuses[info.ratings[id]||"pending"]}</span></div>)}
        </details>
        {history.length>1 && <details><summary>سجل المراجعات</summary>
          {history.map(r=><button key={r.id} className={ui.chip} onClick={()=>open(r)}>مراجعة {r.revision} · {formatRiyadhDate(r.created_at)}</button>)}
        </details>}
      </section>:tab==="standard"?<Library data={data}/>:tab==="home"?<>
        <div className={s.metrics}>
          <button onClick={()=>navigate("register")}>استخدامات التشفير<strong>{rows.length}</strong><span>اكتمل تقييم {evaluated} من {rows.length}</span></button>
          <button onClick={()=>navigate("register","pass")}>الالتزام بالمعيار<strong>{percent(passed,evaluated)}</strong><span>{passed} متوافق من {evaluated} مقيّم</span></button>
          <button onClick={()=>navigate("register","ready")}>الجاهزية الكمية<strong>{percent(ready,rows.length)}</strong><span>{ready} موثّق من {rows.length}</span></button>
          <button onClick={()=>navigate("plan")}>فجوات المعالجة<strong>{gaps.length}</strong><span>{urgent} بأولوية عالية أو حرجة</span></button>
        </div>
        <div className={s.overview}>
          <section className={s.card}><h2>نتائج التقييم</h2>
            {Object.entries(statuses).map(([code,label])=>{
              const count=rows.filter(r=>r.status===code).length;
              return <button key={code} className={s.meter} onClick={()=>navigate("register",code)}>
                {label}<span><i className={s[code]} style={{width:(100*count/(rows.length||1))+"%"}}/></span><b>{count}</b></button>;
            })}
          </section>
          <section className={s.card}>
            <div className={s.bar}><h2>أقرب الاستحقاقات</h2><button className={ui.chip} onClick={()=>navigate("plan","late")}>متأخرة · {late}</button></div>
            {!gaps.length && <p className={s.hint}>{rows.length?"لا توجد فجوات مسجّلة حاليًا.":"ابدأ بإضافة تقييم لاستخدام واحد، مثل اتصال بوابة الخدمات، ثم حدّد مسؤول المعالجة إذا ظهرت فجوة."}</p>}
            {gaps.slice(0,4).map(({row,overdue})=><button className={s.item} key={row.id} onClick={()=>open(row)}>
              <span>{row.details.name}<small>{row.details.assignee}</small></span>
              <b className={overdue?s.fail:s.pending}>{formatRiyadhDate(row.details.due)}</b></button>)}
          </section>
        </div>
      </>:<section className={s.card}>
        <div className={s.filters}>
          <input aria-label="البحث في الاستخدامات" type="search" placeholder="ابحث بالأصل أو الاستخدام أو المسؤول" value={search} onChange={e=>setSearch(e.target.value)}/>
          <select aria-label="تصفية النتائج" value={filter} onChange={e=>setFilter(e.target.value)}>
            <option value="">جميع الحالات</option>
            {Object.entries(statuses).filter(([id])=>tab!=="plan"||["fail","partial"].includes(id)).map(([id,label])=><option key={id} value={id}>{label}</option>)}
            {tab==="plan"?<option value="late">متأخرة</option>:<option value="ready">جاهز كميًا</option>}
          </select>
        </div>
        <h2>{tabs[tab]} · {visible.length}</h2>
        {!visible.length && <p>لا توجد نتائج ضمن هذا النطاق.</p>}
        {visible.map(({row,asset,status,overdue})=>{
          const d=row.details;
          return <button key={row.id} className={s.entry} onClick={()=>open(row)}>
            <span><strong>{d.name}</strong><small>{asset?.name_ar||"أصل غير متاح"} · {kinds[d.kind]}</small></span>
            <span>{tab==="plan"?d.action:d.protocol}<small>{tab==="plan"?d.assignee:d.owner}</small></span>
            <span>{tab==="plan"?priorities[d.priority]:levels[d.level]}<small className={overdue?s.late:""}>{tab==="plan"?formatRiyadhDate(d.due):formatRiyadhDate(row.created_at)}</small></span>
            <b className={s[status]}>{statuses[status]}</b>
          </button>;
        })}
      </section>}
    </>}
  </main>;
}

function Workspace() {
  const params=useSearchParams();
  const [data,setData]=useState<Data>();
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    let live=true;
    loadData().then(value=>{if(live)setData(value);}).catch(()=>{if(live)setFailed(true);});
    return ()=>{live=false;};
  },[]);
  if (failed) return <div className={ui.page} role="alert">تعذّر تحميل سجل التشفير كاملًا. <button className={ui.secondary} onClick={()=>location.reload()}>إعادة المحاولة</button></div>;
  if (!data) return <p role="status">جارٍ تحميل سجل التشفير…</p>;
  const firstTab=params.get("tab")==="standard"?"standard":params.has("asset")?"register":"home";
  return <Register key={params.toString()} firstTab={firstTab} assetId={Number(params.get("asset"))||null} data={data} update={setData}/>;
}

export default function CryptographyPage() {
  return <Suspense fallback={<p>جارٍ التحميل…</p>}><Workspace/></Suspense>;
}
