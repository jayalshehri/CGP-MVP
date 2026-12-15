"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { readStrategyRows } from "@/lib/strategy-read";
import { formatRiyadhDate, riyadhIsoDate } from "@/lib/dates";
import ui from "@/components/registers/register.module.css";
import { InventoryForm, Materials } from "./Registry";
import Editor, { Findings } from "./Editor";
import { type Assessment, type Data, type Usage, kinds, levels, priorities, quantum, statuses, result, dataStates, classifications, requiredLevel, materialStatus } from "./assessment";
import { clauses, sections, standard, source, pageUrl } from "./standard";
import s from "./crypto.module.css";

const tabs = {home:"نظرة عامة",register:"حصر التشفير",assessment:"التقييم والتحقق",materials:"المفاتيح والشهادات",plan:"خطة المعالجة",standard:"المعيار الوطني"};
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
  const {profile,user}=await requireProfile(["admin","cyber_director"]);
  const [assets,records,evidence,risks,projects,controls,usages,materials,verifications]=await Promise.all([
    list<Data["assets"][number]>("assets","id,asset_code,name_ar,business_owner,technical_owner,data_classification"),
    list<Assessment>("crypto_assessments","*"),
    evidenceList(),
    list<Data["risks"][number]>("cyber_risks","id,risk_code,risk_title,asset_id,is_test,deleted_at"),
    list<Data["projects"][number]>("cybersecurity_projects","id,project_code,name_ar"),
    supabase.from("controls").select("id,control_code,title_ar,frameworks!inner(code)")
      .eq("frameworks.code","ECC").in("control_code",["2-8-3-1","2-8-3-2","2-8-3-3"]).order("control_code"),
    list<Usage>("crypto_usages","*"),list<Data["materials"][number]>("crypto_materials","*"),list<Data["verifications"][number]>("crypto_verifications","*")
  ]);
  if (controls.error) throw Error("controls");
  return {assets,records,evidence,risks:risks.filter(r=>!(r as typeof r & {deleted_at?:string}).deleted_at),projects,controls:controls.data,manage:profile.role==="admin",userId:user.id,usages,materials,verifications};
}

function Library({data}:{data:Data}) {
  const [search,setSearch]=useState("");
  const shown=sections.filter(([id,,title,prompt])=>[id,title,prompt,...(clauses[id]||"").split(" ").map(code=>id+"-"+code)]
    .join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  return <section className={s.card}>
    <div className={s.bar}><h2>المعايير الوطنية للتشفير</h2>
      <a href={source} target="_blank" rel="noreferrer">الوثيقة الكاملة ↗</a></div>
    <p>مرجع NCS-2:2026 والأقسام والبنود الفرعية المستخدمة في التقييم. لا يغني التقييم عن الفحص الفني والمرجع الرسمي.</p>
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
  const [tab,setTab]=useState(firstTab),[test,setTest]=useState(false),[search,setSearch]=useState(""),[filter,setFilter]=useState("");
  const [selected,select]=useState<Assessment>(),[editing,edit]=useState<Usage>(),[adding,setAdding]=useState(false),[notice,setNotice]=useState("");
  const [reviewNote,setReviewNote]=useState(""),[reviewBusy,setReviewBusy]=useState(false);
  const today=riyadhIsoDate(),assets=new Map(data.assets.map(a=>[a.id,a]));
  const usages=data.usages.filter(u=>u.is_test===test&&(!assetId||u.asset_id===assetId));
  const ids=new Set(usages.map(u=>u.id)),latest=new Map<string,Assessment>();
  for(const row of data.records)if((latest.get(row.usage_id)?.revision||0)<row.revision)latest.set(row.usage_id,row);
  const legacy=Array.from(latest.values()).filter(r=>!data.usages.some(u=>u.id===r.usage_id)&&(!assetId||r.asset_id===assetId));
  const rows=Array.from(latest.values()).filter(r=>ids.has(r.usage_id)).map(row=>({row,...result(row,data,today)}));
  const gaps=rows.filter(r=>r.gap),passed=rows.filter(r=>r.status==="pass").length,ready=rows.filter(r=>r.qReady).length;
  const late=gaps.filter(r=>r.overdue).length,urgent=gaps.filter(r=>["critical","high"].includes(r.row.details.priority)).length;
  const pending=usages.length-passed-gaps.length, assetCount=new Set(usages.map(u=>u.asset_id)).size;
  const materialAlerts=data.materials.filter(m=>ids.has(m.usage_id)&&["fail","partial"].includes(materialStatus(m,usages.find(u=>u.id===m.usage_id),data,today).status)).length;
  const percent=(n:number,total:number)=>total?Math.round(100*n/total)+"%":"—";
  const selectedUsage=selected?usages.find(u=>u.id===selected.usage_id):undefined;
  const history=selected?data.records.filter(r=>r.usage_id===selected.usage_id).sort((a,b)=>b.revision-a.revision):[];
  const canEdit=data.manage&&!!selectedUsage&&selected?.id===history[0]?.id;
  const check=selected?result(selected,data,today):undefined;
  function navigate(next:Tab,f=""){setTab(next);setSearch("");setFilter(f);select(undefined);setNotice("");setReviewNote("");}
  function open(row:Assessment){select(row);setTab("assessment");setReviewNote("");window.scrollTo(0,0);}
  const visible=(tab==="plan"?gaps:[...rows,...(!test?legacy.map(row=>({row,...result(row,data,today)})):[])]).filter(r=>
    (!filter||r.status===filter||(filter==="late"&&r.overdue)||(filter==="ready"&&r.qReady))&&
    [r.row.details.name,r.row.details.owner,assets.get(r.row.asset_id??0)?.name_ar].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  async function verify(decision:"verified"|"returned"){
    if(!selected||!reviewNote.trim())return;
    setReviewBusy(true);
    try{const {data:v,error}=await supabase.from("crypto_verifications").insert({assessment_id:selected.id,decision,note:reviewNote.trim()}).select().single();if(error)throw error;
      update({...data,verifications:[...data.verifications,v]});setNotice("حُفظ قرار المراجع المستقل.");
    }catch{setNotice("تعذّر حفظ قرار المراجعة. تحقق من الصلاحيات وتحديث البيانات.");}finally{setReviewBusy(false);}
  }
  return <main className={ui.page+" "+s.page} dir="rtl">
    <header className={ui.header}><div><span className={ui.eyebrow}>المعايير الوطنية للتشفير · <bdi>{standard}</bdi></span><h1>إدارة التشفير</h1>
      {assetId&&<p>{assets.get(assetId)?.name_ar||"أصل غير متاح"} · <Link href="/cryptography">جميع الأصول</Link></p>}</div>
      {!editing&&!adding&&data.manage&&(data.assets.length?<button className={ui.primary} onClick={()=>{if(canEdit&&selectedUsage)edit(selectedUsage);else{select(undefined);setAdding(true);}}}>{canEdit?"إعادة التقييم":"＋ حصر استخدام"}</button>:<Link className={ui.primary} href="/assets">إضافة أصل</Link>)}
    </header>
    {adding?<InventoryForm data={data} assetId={assetId} cancel={()=>setAdding(false)} saved={u=>{update({...data,usages:[...data.usages,u]});setAdding(false);setTest(u.is_test);navigate("register");setNotice("حُفظ الاستخدام. يمكنك بدء تقييمه الآن.");}}/>:editing?<Editor data={data} previous={selected} usage={editing} cancel={()=>edit(undefined)} refreshEvidence={async()=>update({...data,evidence:await evidenceList()})}
      saved={record=>{update({...data,records:[...data.records,record]});edit(undefined);open(record);setNotice("حُفظ التقييم بانتظار التحقق المستقل.");}}/>:<>
      <div className={s.scopeBar}><span>{test?"سجل الاختبار · مستبعد من المؤشرات الفعلية":"السجل الفعلي · المؤشرات من البيانات الفعلية"}</span><div className={s.actions}><button className={test?ui.secondary:ui.primary} onClick={()=>{setTest(false);navigate("home");}}>فعلي</button><button className={test?ui.primary:ui.secondary} onClick={()=>{setTest(true);navigate("home");}}>اختبار</button></div></div>
      <nav className={s.tabs} aria-label="إدارة التشفير">{Object.entries(tabs).map(([id,label])=><button key={id} aria-current={tab===id?"page":undefined} onClick={()=>navigate(id as Tab)}>{label}{id==="plan"&&gaps.length>0&&<b>{gaps.length}</b>}</button>)}</nav>
      {notice&&<p className={s.notice} role="status">{notice}</p>}
      {selected&&check?<section className={s.card}>
        <div className={s.bar}><h2>{selected.details.name}</h2><button className={ui.secondary} onClick={()=>select(undefined)}>رجوع</button></div>
        <p>{assets.get(selected.asset_id??0)?.name_ar} · {kinds[selected.details.kind]} · مراجعة {selected.revision} · {formatRiyadhDate(selected.created_at)}</p>
        <Findings row={selected} data={data}/>
        {!selectedUsage&&<p className={s.warn}>تقييم سابق خارج المؤشرات: احصر الاستخدام وأعد تقييمه وفق المنهجية الجديدة. تم الاحتفاظ بالتقييم السابق.</p>}
        {selectedUsage&&selected.id===history[0]?.id&&!check.verification&&selected.created_by!==data.userId&&selected.details.engine===2&&<div className={s.verify}><h3>مراجعة مستقلة</h3><p className={s.hint}>تحقق من الإعداد الفعلي ومن الأدلة ومن جميع البنود المنطبقة. لا يعتمد المستخدم تقييمه الخاص.</p>
          <label>ملاحظات ومحضر التحقق<textarea value={reviewNote} maxLength={1500} rows={2} onChange={e=>setReviewNote(e.target.value)}/></label><div className={s.actions}>
          <button className={ui.primary} disabled={reviewBusy||!reviewNote.trim()||!check.eligible} onClick={()=>verify("verified")}>اعتماد التحقق</button><button className={ui.secondary} disabled={reviewBusy||!reviewNote.trim()} onClick={()=>verify("returned")}>إعادة للتصحيح</button></div></div>}
        {selected.created_by===data.userId&&!check.verification&&<p className={s.hint}>بانتظار مستخدم مستقل بصلاحية مدير الأمن السيبراني أو مسؤول المنصة.</p>}
        <dl className={s.facts}>{[["المسؤول",selected.details.owner],["التصنيف",selected.details.classification],["المستوى",levels[selected.details.level]],["التقنية",selected.details.protocol],["الخوارزمية",selected.details.algorithm],["طول المفتاح",selected.details.keyLength],["تبادل المفاتيح",selected.details.exchange],["إدارة المفاتيح",selected.details.management],["الحماية الكمية",quantum[selected.details.quantum]],["معامل PQC",selected.details.quantumDetail],["المراجعة القادمة",selected.details.nextReview],["ملاحظات",selected.details.remarks]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||"—"}</dd></div>)}</dl>
        {selected.details.action&&<p>المعالجة: {selected.details.action} · {selected.details.assignee} · {formatRiyadhDate(selected.details.due)} · {priorities[selected.details.priority]}</p>}
        <div className={s.actions}>{data.projects.filter(p=>p.id===selected.project_id).map(p=><Link key={p.id} href={"/roadmap/"+p.id}>{p.name_ar}</Link>)}{data.risks.filter(r=>r.id===selected.risk_id).map(r=><Link key={r.id} href={"/risks?risk="+r.id}>{r.risk_title}</Link>)}
          {!test&&!selected.risk_id&&canEdit&&check.gap&&<Link className={ui.secondary} href={"/risks/new?asset="+selected.asset_id+"&crypto="+selected.id}>تسجيل خطر من الفجوة</Link>}</div>
        <details><summary>الأقسام والأدلة المرتبطة</summary>{check.applicable.map(([id,page,title])=>{const ev=data.evidence.find(e=>e.id===selected.details.checkEvidence?.[id]);return <div className={s.line} key={id}><a href={pageUrl(page)} target="_blank" rel="noreferrer"><bdi>{id}</bdi> · {title}</a><span>{selected.details.ratings[id]==="pass"?"مطابقة مبدئية":statuses[selected.details.ratings[id]||"pending"]} · {ev?<Link href={"/controls/"+ev.control_id}>{ev.evidence_name}</Link>:"دون دليل مرتبط"}</span></div>;})}</details>
        {history.length>1&&<details><summary>سجل المراجعات</summary>{history.map(r=><button key={r.id} className={ui.chip} onClick={()=>open(r)}>مراجعة {r.revision} · {formatRiyadhDate(r.created_at)}</button>)}</details>}
      </section>:tab==="standard"?<Library data={data}/>:tab==="materials"?<Materials data={data} test={test} assetId={assetId} update={(m,replace)=>update({...data,materials:replace?data.materials.map(x=>x.id===m.id?m:x):[...data.materials,m]})}/>:tab==="register"?<section className={s.card}>
        <div className={s.bar}><h2>حصر استخدامات التشفير · {usages.length}</h2><span className={s.hint}>مرتبط بسجل الأصول</span></div>
        <input type="search" aria-label="بحث في الحصر" placeholder="بحث بالاسم أو الأصل أو المالك" value={search} onChange={e=>setSearch(e.target.value)}/>
        {!usages.length&&<p className={s.hint}>لا توجد استخدامات مسجلة. احصر أول استخدام ثم ابدأ تقييمه.</p>}
        {usages.filter(u=>[u.name,u.owner,assets.get(u.asset_id)?.name_ar].join(" ").toLowerCase().includes(search.trim().toLowerCase())).map(u=>{const last=latest.get(u.id);const st=last?result(last,data,today).status:"pending";return <div key={u.id} className={s.entry}><span><strong>{u.name}</strong><small>{assets.get(u.asset_id)?.name_ar} · {u.owner}</small></span><span>{kinds[u.kind]}<small>{dataStates[u.data_state]} · {classifications[u.classification]||"غير محدد"}</small></span><span>{levels[requiredLevel(u,assets.get(u.asset_id))]}<small>{u.cloud?"سحابي":u.scope}{u.sensitive?" · حساس":""}</small></span><div><b className={s[st]}>{last?statuses[st]:"لم يُقيّم"}</b><div className={s.actions}>{last?<button className={ui.chip} onClick={()=>open(last)}>عرض التقييم</button>:data.manage&&<button className={ui.secondary} onClick={()=>{select(undefined);edit(u);}}>بدء التقييم</button>}</div></div></div>})}
      </section>:tab==="home"?<>
        <div className={s.metrics}>
          <button onClick={()=>navigate("register")}>استخدامات محصورة<strong>{usages.length}</strong><span>{assetCount} أصل من {assetId?Number(assets.has(assetId)):data.assets.length} أصل مسجل</span></button>
          <button onClick={()=>navigate("assessment","pass")}>مطابقة موثقة<strong>{percent(passed,usages.length)}</strong><span>{passed} معتمد من {usages.length} استخدام</span></button>
          <button onClick={()=>navigate("assessment","ready")}>الجاهزية الكمية<strong>{percent(ready,usages.length)}</strong><span>{ready} موثق ومراجع بشكل مستقل</span></button>
          <button onClick={()=>navigate("plan")}>فجوات المعالجة<strong>{gaps.length}</strong><span>{urgent} عالية أو حرجة · {late} متأخرة</span></button>
        </div>
        <div className={s.overview}>
          <section className={s.card}><h2>حالة التقييم والتحقق</h2>{Object.entries(statuses).map(([code,label])=>{const count=code==="pending"?pending:rows.filter(r=>r.status===code).length;return <button key={code} className={s.meter} onClick={()=>navigate(code==="pending"?"register":"assessment",code)}>{label}<span><i className={s[code]} style={{width:100*count/(usages.length||1)+"%"}}/></span><b>{count}</b></button>})}</section>
          <section className={s.card}><h2>ما يحتاج الإجراء</h2><button className={s.item} onClick={()=>navigate("register")}><span>استخدامات لم تكتمل مطابقتها<small>غير مقيمة أو تنتظر التحقق</small></span><b className={s.pending}>{pending}</b></button><button className={s.item} onClick={()=>navigate("plan","late")}><span>معالجات متأخرة</span><b className={s.fail}>{late}</b></button><button className={s.item} onClick={()=>navigate("materials")}><span>تنبيهات الصلاحية وتدوير المفاتيح</span><b className={s.partial}>{materialAlerts}</b></button>{!test&&legacy.length>0&&<button className={s.item} onClick={()=>navigate("assessment")}><span>تقييمات سابقة خارج المؤشرات</span><b>{legacy.length}</b></button>}</section>
          <section className={s.card}><h2>تغطية حالات البيانات</h2>{Object.entries(dataStates).map(([id,label])=>{const n=usages.filter(u=>u.data_state===id).length;return <div key={id} className={s.meter}>{label}<span><i className={s.barFill} style={{width:100*n/(usages.length||1)+"%"}}/></span><b>{n}</b></div>})}</section>
          <section className={s.card}><div className={s.bar}><h2>مستوى الحماية والنطاق</h2><a href={source} target="_blank" rel="noreferrer">{standard} ↗</a></div><div className={s.miniStats}><span>متقدم<b>{usages.filter(u=>requiredLevel(u,assets.get(u.asset_id))==="advanced").length}</b></span><span>متوسط<b>{usages.filter(u=>requiredLevel(u,assets.get(u.asset_id))==="basic").length}</b></span><span>سحابي<b>{usages.filter(u=>u.cloud).length}</b></span><span>حساس<b>{usages.filter(u=>u.sensitive).length}</b></span></div><p className={s.hint}>المطابقة تخص الاستخدامات المسجلة ولا تمثل اعتمادًا رسميًا للجهة أو تغطية جميع الأصول.</p></section>
        </div>
      </>:<section className={s.card}><div className={s.filters}><input type="search" aria-label="بحث" placeholder="ابحث بالأصل أو الاستخدام أو المالك" value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="تصفية" value={filter} onChange={e=>setFilter(e.target.value)}><option value="">جميع الحالات</option>{Object.entries(statuses).filter(([id])=>tab!=="plan"||["fail","partial"].includes(id)).map(([id,label])=><option key={id} value={id}>{label}</option>)}{tab==="plan"?<option value="late">متأخرة</option>:<option value="ready">جاهز كميًا</option>}</select></div>
        <h2>{tabs[tab]} · {visible.length}</h2>{!visible.length&&<p className={s.hint}>لا توجد نتائج ضمن هذا النطاق.</p>}
        {visible.map(({row,status,overdue})=><button key={row.id} className={s.entry} onClick={()=>open(row)}><span><strong>{row.details.name}</strong><small>{assets.get(row.asset_id??0)?.name_ar} · {kinds[row.details.kind]}{!ids.has(row.usage_id)?" · تقييم سابق":""}</small></span><span>{tab==="plan"?row.details.action:row.details.protocol}<small>{tab==="plan"?row.details.assignee:row.details.owner}</small></span><span>{tab==="plan"?priorities[row.details.priority]:levels[row.details.level]}<small className={overdue?s.late:""}>{tab==="plan"?formatRiyadhDate(row.details.due):formatRiyadhDate(row.created_at)}</small></span><b className={s[status]}>{statuses[status]}</b></button>)}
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

