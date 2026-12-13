"use client";
import {useState,useEffect,useEffectEvent,useRef,type FormEvent} from "react";
import {supabase} from "@/lib/supabase";
import {riyadhIsoDate} from "@/lib/dates";
import {executionLabels,projectCompletion,type Item} from "@/lib/project-security";
import {Execution,type Evidence,type Person} from "../[id]/ProjectSecurity";
import {packs,classes,hosts,stages,visibleQuestions,questions,guessScope,missing,reconcile,makeRow,type Scope,type Pack,type Row} from "./rules";
import {request,describe} from "./service";
import "./requirements.css";
import Simple,{Tasks,Files,type Extras} from "./Simple";
const labels=["تحديد النطاق","مراجعة المتطلبات","متابعة التنفيذ"];
const statuses={scope:"تحديد النطاق",review:"مسودة",submitted:"بانتظار المراجعة",approved:"قيد التنفيذ"};
const values=(arr:string[])=>arr.map(o=><option key={o}>{o}</option>);
const allPacks=Object.keys(packs) as Pack[];
function Field({label,options,value,onChange}:{label:string;options:string[];value:string;onChange:(v:string)=>void}){
 return <label>{label}<select value={value} onChange={e=>onChange(e.target.value)}><option value="">غير محدد</option>{values(options)}</select></label>
}
type Phase=keyof typeof statuses;
export type Plan={scope:Scope;items:Row[];phase:Phase;revision:number;review_note:string|null};
type Source=Pick<Row,"title"|"why"|"ref"|"stage"|"proof"|"accept">;
type Lib=Source&{id:number;code:string;version:number};
export type Data={extra:Extras;user:string;role:string;archived:boolean;title:string;code:string;context:{name:string;description?:string;scope?:string;status:string}|null;
 plan:Plan|null;people:Person[];links:Item[];docs:Evidence[];library:Lib[];sources:{id:number;name:string}[]};
const stageNames:Record<string,string>={planning:stages[0],contracting:stages[1],design:stages[2],implementation:stages[3],go_live:stages[4],operation:stages[5]};
function initial(data:Data){
 if(data.plan?.scope && Array.isArray(data.plan.items))return data.plan;
 const ctx=data.context;
 const scope=guessScope([data.title,ctx?.description,ctx?.scope].join(" "));
 scope.stage=({planned:"التخطيط",in_progress:"التنفيذ",completed:"التشغيل"} as Record<string,string>)[ctx?.status??""]??"";
 return {scope,items:[],phase:"scope" as const,revision:0,review_note:null};
}
export default function Live({id,initialRequirement=null,staff=false,onApproved,onSkip}:{onSkip?:(r:string|null)=>void;id:number;initialRequirement?:number|null;staff?:boolean;onApproved?:()=>void}){
 const [section,view]=useState(2);
 const [more,expand]=useState(false),[count,inc]=useState(0);
 const [data,set]=useState<Data>(),[error,fail]=useState("");
 useEffect(()=>{let ok=true;request<Data>(id,"read").then(d=>{if(ok)set(d)}).catch(e=>{if(ok)fail(describe(e))});return()=>{ok=false}},[id,count]);
 if(error)return <p role="alert">{error}</p>;
 if(!data)return <p role="status">جارٍ تحميل متطلبات المشروع…</p>;
 const primary=!initialRequirement&&data.role!=="control_owner"&&!(!data.plan&&data.links.length>0);
 if(primary&&!more){
  const current=data.extra.skip&&section===2?0:section;
  const main=<Simple id={id} data={data} plan={initial(data)} reload={set} advanced={()=>expand(true)} execution={()=>expand(true)} approved={onApproved} skipped={onSkip}/>;
  if(!staff)return main;
  return <div className="madar-check">
   <h1>{data.title} <bdi>{data.code}</bdi></h1>
   <nav className="staff-tabs" aria-label="أقسام المشروع">{["نظرة عامة","المهام","المراجعة الأمنية","المرفقات"].map((title,i)=>data.extra.skip&&i===2?null:
    <button key={i} aria-current={current===i?"page":undefined} onClick={()=>view(i)}>{title}</button>)}</nav>
   {current===0&&<div className="panel pad col"><h2>بيانات المشروع</h2><p>{data.context?.description||data.title}</p>
    <p>{data.extra.department} · {data.extra.due||"لا يوجد موعد مسجل"}</p>{data.extra.skip&&main}</div>}
   {current===1&&<Tasks id={id} x={data.extra} editable={!data.archived} refresh={async()=>set(await request<Data>(id,"read"))}/>}
   {current===2&&main}
   {current===3&&<div className="panel pad col"><h2>مرفقات المراجعة</h2>{data.extra.files.length?<Files files={data.extra.files}/>:<p>لم تُرفق ملفات بالقائمة بعد.</p>}
   {!!data.links.length&&<button className="btn" onClick={()=>expand(true)}>متابعة التنفيذ والأدلة</button>}</div>}
  </div>
 }
 return <div dir="rtl" className="mp">{primary&&<button className="mp-outline" onClick={()=>{expand(false);set(undefined);inc(v=>v+1)}}>العودة إلى قائمة المراجعة</button>}{staff&&<h1>{data.title} <bdi>{data.code}</bdi></h1>}
  <Workspace key={id} id={id} first={data} initialRequirement={initialRequirement} approvedEvent={onApproved}/></div>
}
function Workspace({id,first,initialRequirement,approvedEvent}:{id:number;first:Data;initialRequirement:number|null;approvedEvent?:()=>void}){
 const [data,refresh]=useState(first),[d,set]=useState<Plan>(()=>initial(first));
 const [step,jump]=useState(()=>initialRequirement||first.role==="control_owner"||first.plan?.phase==="approved"||(!first.plan&&first.links.length)?2:first.plan&&first.plan.phase!=="scope"?1:0);
 const [busy,lock]=useState(false),[dirty,mark]=useState(false),[error,fail]=useState(""),[alert,tell]=useState("");
 const [source,sourceSet]=useState(""),[template,choose]=useState(""),[memo,reason]=useState("");
 const [search,searchSet]=useState(""),[filter,filterSet]=useState("الكل");
 const [editor,edit]=useState<Row|null>(null),[drawerError,deny]=useState(""),[selected,select]=useState<number|null>(initialRequirement);
 const dialog=useRef<HTMLDialogElement>(null),anchor=useRef<HTMLDivElement>(null),running=useRef(false);
 const {scope:s,phase,items:rows}=d;
 const manager=["admin","cybersecurity_team"].includes(data.role),director=data.role==="cyber_director",owner=data.role==="control_owner";
 const approved=phase==="approved", frozen=!manager||data.archived||phase==="submitted"||approved,editable=!frozen&&step===1;
 const selectedItem=data.links.find(l=>l.requirement_id===selected);
 const applicable=rows.filter(r=>!r.reason),next=reconcile(s,rows);
 const current=data.links.filter(l=>l.security_current),metrics=projectCompletion(current);
 const person=(uid:string|null)=>!uid?"غير مسند":uid===data.user?"أنت":data.people.find(p=>p.user_id===uid)?.display_name||"حساب مسند";
 const today=riyadhIsoDate();
 const late=(item:Item)=>!!item.security_due&&item.security_due<today&&item.security_state!=="verified"&&item.security_exception!=="approved";
 const gaps=missing(s);
 if(s.packs.includes("managed")&&s.external==="لا")gaps.push("راجع اختيار الخدمة المدارة مع غياب الطرف الخارجي");
 if(s.packs.includes("integration")&&s.integrates==="لا")gaps.push("راجع اختيار التكامل مع إجابة الربط");
 useEffect(()=>{if((editor||selectedItem)&&!dialog.current?.open)dialog.current?.showModal()},[editor,selectedItem]);
 useEffect(()=>{if(!dirty)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=""};window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn)},[dirty]);
 function go(n:number){filterSet("الكل");searchSet("");jump(n);anchor.current?.scrollIntoView({block:"start"})}
 function patch(p:Partial<Plan>){set({...d,...p});mark(true);tell("")}
 function update(p:Partial<Scope>){
  if(frozen||busy)return;
  const scope={...s,...p};
  if(scope.external!=="نعم"){scope.externalData="";scope.remote=""}
  if(!scope.packs.includes("dlp"))scope.usb="";
  patch({scope,phase:"scope"})
 }
 async function perform<T>(task:()=>Promise<T>){
  if(running.current)return;
  running.current=true;lock(true);fail("");tell("");
  try{return await task()}catch(e){fail(describe(e));return}finally{lock(false);running.current=false}
 }
 async function write(action:string,doc=d){
  if(action==="approve"&&!window.confirm("اعتماد المتطلبات المنطبقة على "+data.title+" وبدء متابعة التنفيذ؟"))return;
  if(action==="submit"&&!window.confirm("إرسال مسودة "+data.title+" إلى مدير الأمن السيبراني للمراجعة؟"))return;
  if(action==="save"||action==="submit"){set(doc);mark(true)}
  await perform(async()=>{
   const result=await request<{revision:number}>(id,action,{revision:doc.revision,scope:doc.scope,items:doc.items,phase:doc.phase,reason:memo});
   const nextPhase=action==="approve"?"approved":action==="send_back"?"review":action==="submit"?"submitted":doc.phase;
   set({...doc,revision:result.revision,phase:nextPhase,review_note:action==="send_back"?memo:doc.review_note});
   mark(false);edit(null);
   if(action!=="save"){
    const latest=await request<Data>(id,"read");refresh(latest);set(initial(latest));
    if(action==="approve"){go(2);approvedEvent?.()}
   }else if(doc.phase==="review"&&step===0)go(1);
   tell(action==="submit"?"أُرسلت المسودة للمراجعة.":action==="approve"?"اعتمدت المتطلبات وبدأت المتابعة.":action==="send_back"?"أعيدت للموظف مع الملاحظات.":"حُفظت المسودة في سجل المشروع.")
  })
 }
 const autosave=useEffectEvent(()=>{void write("save")});
 useEffect(()=>{
  if(!dirty||frozen||busy||step!==0||error||editor)return;
  const timer=setTimeout(()=>autosave(),1600);
  return ()=>clearTimeout(timer)
 },[d,dirty,frozen,busy,step,error,editor]);
 function generate(){
  if(frozen||!s.packs.length)return;
  if(rows.some(x=>!next.some(y=>x.id===y.id))&&!window.confirm("ستُزال الاقتراحات الخارجة عن النطاق من المسودة. متابعة؟"))return;
  void write("save",{...d,items:next,phase:"review"});
 }
 function start(r:Row){deny("");edit(r)}
 const change=(p:Partial<Row>)=>{if(editor)edit({...editor,...p});deny("")};
 function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(!editor||!editable)return;
  if(!editor.title.trim()||!editor.proof.trim()||!editor.accept.trim()||!editor.why.trim()||!editor.stage){deny("أكمل الحقول المطلوبة.");return}
  if(rows.some(r=>r.id!==editor.id&&r.title.trim()===editor.title.trim())){deny("عنوان مكرر.");return}
  const items=rows.some(r=>r.id===editor.id)?rows.map(r=>r.id===editor.id?editor:r):[...rows,editor];
  void write("save",{...d,items});
 }
 function addFrom(list:Source[],lib?:Lib){
  const items=[...rows];let count=0;
  for(const row of list){
   const rid=lib?"ML"+lib.id:"M"+crypto.randomUUID();
   if([...items,...next].some(x=>x.id===rid||x.title.trim()===row.title.trim()))continue;
   items.push({id:rid,title:row.title,stage:stageNames[row.stage]||stages[4],why:row.why||"راجع الانطباق",ref:lib?lib.code+" v"+lib.version:row.ref||"مرجع داخلي",
    accept:row.accept,proof:row.proof,owner:"",due:"",reason:""});count++
  }
  if(count)patch({items,phase:"scope"});
  tell(count?"أضيفت "+count+" من البنود إلى النطاق دون نقل تكليفات أو أدلة. احفظ المسودة أو راجع الاقتراحات.":"لا توجد بنود جديدة غير مكررة.")
 }
 const command=async(action:string,body:Record<string,unknown>)=>!!await perform(async()=>{
  await request(id,action,body);refresh(await request<Data>(id,"read"));select(null);tell("حُدّث المتطلب.");return true
 });
 async function upload(item:Item,file:File,title:string){
  await perform(async()=>{
   if(!file.size||file.size>20971520||file.name.length>240||!title.trim())throw Error("تحقق من العنوان والحجم المسموح حتى 20 ميجابايت.");
   const path="projects/"+id+"/"+item.requirement_id+"/"+crypto.randomUUID();
   const storage=supabase.storage.from("evidence-files");
   const res=await storage.upload(path,file,{upsert:false,contentType:file.type||"application/octet-stream"});
   if(res.error)throw Error("تعذّر رفع الملف. تحقق من الإسناد وحالة التنفيذ.");
   try{await request(id,"submit_evidence",{id:item.requirement_id,path,title,filename:file.name})}catch(e){await storage.remove([path]);throw e}
   refresh(await request<Data>(id,"read"));select(null);tell("أُرسل الدليل للتحقق.")
  })
 }
 async function download(e:Evidence){
  await perform(async()=>{
   const result=await supabase.storage.from("evidence-files").download(e.file_path);
   if(result.error||!result.data)throw Error("تعذّر تنزيل الدليل.");
   const link=document.createElement("a");link.href=URL.createObjectURL(result.data);link.download=e.file_name||"evidence";link.click();setTimeout(()=>URL.revokeObjectURL(link.href),3000)
  })
 }
 const matches=(text:string)=>text.toLowerCase().includes(search.trim().toLowerCase());
 const work=current.filter(r=>matches(r.cybersecurity_requirements.title_ar+" "+person(r.security_owner))&&
  (filter==="الكل"||executionLabels[r.security_state]===filter||(filter==="متأخر"&&late(r))||(filter==="دون تكليف"&&(!r.security_owner||!r.security_due))));
 const filtered=rows.filter(r=>matches(r.title+" "+r.ref+" "+person(r.owner))&&(filter==="الكل"||(r.reason?"مستبعد":"ينطبق")===filter));
 return <div ref={anchor} className="mp-body">
 <div className="mp-between mp-title"><div className="mp-row"><h2>{owner?"متطلباتي":"المتطلبات الأمنية"}</h2>
  <span className="mp-tag">{data.archived?"مؤرشف":owner?"التنفيذ":statuses[phase]}</span></div>
  {manager&&!frozen&&<button className="mp-outline" disabled={busy} onClick={()=>void write("save")}>{busy?"جارٍ الحفظ…":dirty?"حفظ التغييرات":"حفظ واستكمال لاحقًا"}</button>}
 </div>
 {!owner&&<nav className="mp-steps" aria-label="مراحل المتطلبات">{labels.map((l,i)=><button key={i} type="button" aria-current={step===i?"step":undefined} disabled={busy||i===1&&phase==="scope"||i===2&&!approved&&!current.length} onClick={()=>go(i)}><b>{step>i?"✓":i+1}</b>{l}</button>)}</nav>}
 {alert&&<p className="mp-banner" role="status">{alert}</p>}
 {error&&<p className="mp-error" role="alert">{error}</p>}
 {dirty&&<small>تغييرات غير محفوظة. احفظها قبل مغادرة المشروع.</small>}
 {d.review_note&&!approved&&<p className="mp-banner">ملاحظة المراجع · {d.review_note}</p>}
 {step===0?<div className="mp-layout"><section className="mp-card">
 <h3>نطاق المشروع</h3><p>راجع بيانات المشروع وحدّد ما ينطبق. الاقتراحات تحتاج مراجعة الفريق قبل الاعتماد.</p>
   <fieldset disabled={frozen||busy}><legend>نوع المشروع <small>يمكن اختيار أكثر من نوع</small></legend>
   <div className="mp-picks">{allPacks.filter(k=>s.packs.includes(k)).map(k=><button key={k} type="button" onClick={()=>update({packs:s.packs.filter(v=>v!==k)})} aria-label={"إزالة "+packs[k]}>{packs[k]}　×</button>)}
   <select aria-label="إضافة نوع المشروع" value="" onChange={e=>{if(e.target.value)update({packs:[...s.packs,e.target.value as Pack]})}}><option value="">＋ إضافة نوع</option>
   {allPacks.filter(k=>!s.packs.includes(k)).map(k=><option key={k} value={k}>{packs[k]}</option>)}</select></div>
   <div className="mp-grid"><Field label="مرحلة المشروع" options={stages} value={s.stage} onChange={stage=>update({stage})}/>
   <Field label="الاستضافة" options={hosts} value={s.host} onChange={host=>update({host})}/>
   <Field label="أعلى تصنيف للبيانات" options={classes} value={s.classification} onChange={classification=>update({classification})}/></div>
   {visibleQuestions(s).map(q=><div key={q} className="mp-question"><strong>{questions[q]}</strong>
    <div className="mp-switch" role="group" aria-label={questions[q]}>{["نعم","لا",""].map(v=><button key={v} type="button" aria-pressed={s[q]===v} onClick={()=>update({[q]:v})}>{v||"غير معروف"}</button>)}</div></div>)}
   </fieldset>
  </section>
  <aside><section className="mp-card mp-summary"><h3>ملخص النطاق</h3><div className="mp-count"><b>{next.length}</b> متطلبات مقترحة</div>
   <p>{gaps.length?"معلومات تحتاج مراجعة قبل الإرسال":"اكتملت معلومات النطاق"}</p>
   {gaps.length>0&&<ul>{gaps.map(g=><li key={g}>{g}</li>)}</ul>}
 {!frozen?<><button className="mp-main" disabled={busy||!s.packs.length} onClick={generate}>اقتراح المتطلبات الأمنية　←</button>
 <button className="mp-outline" disabled={busy} onClick={()=>void write("save")}>حفظ واستكمال لاحقًا</button></>:<p>{phase==="scope"?"لم تُرسل مسودة للمراجعة بعد.":"يمكن استعراض النطاق من هنا."}</p>}
 </section>
 {!frozen&&<details className="mp-card"><summary>القوالب ونسخ المتطلبات</summary>
 <p>تظهر القوالب المعتمدة في المكتبة. راجع انطباقها قبل إضافتها.</p>
 <select value={template} aria-label="قالب معتمد" onChange={e=>choose(e.target.value)}><option value="">اختر من المكتبة</option>{data.library.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</select>
 <button className="mp-outline" disabled={busy||!template} onClick={()=>{const t=data.library.find(x=>x.id===Number(template));if(t)addFrom([t],t)}}>إضافة من المكتبة</button>
 <select value={source} aria-label="مصدر النسخ" onChange={e=>sourceSet(e.target.value)}><option value="">مشروع سابق</option>{data.sources.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>
 <button className="mp-link" disabled={busy||!source} onClick={()=>void perform(async()=>addFrom(await request<Source[]>(Number(source),"copy")))}>نسخ البنود المعتمدة فقط</button>
 {!data.sources.length&&<small>ستظهر المشاريع بعد اعتماد متطلباتها.</small>}
 </details>}</aside></div>:step===1?<section className="mp-card">
 <div className="mp-between"><h3>مراجعة المتطلبات · {applicable.length} من {rows.length} ينطبق</h3>
    {editable&&<button className="mp-outline" onClick={()=>start(makeRow({id:"M"+crypto.randomUUID(),title:"",why:"",ref:"متطلب داخلي",stage:stages[4],accept:"",proof:"",owner:"",due:"",reason:""}))}>＋ إضافة متطلب</button>}</div>
 <p>راجع المرجع المقترح ومعيار القبول والدليل. تتطلب الاستبعادات مبررًا. اعتماد المتطلب لا يعني تحقق الضابط.</p>
 <div className="mp-toolbar"><input type="search" aria-label="البحث في المتطلبات" onChange={e=>searchSet(e.target.value)} value={search} placeholder="ابحث بالمتطلب أو المسؤول أو المرجع"/>
 <select aria-label="تصفية الانطباق" value={filter} onChange={e=>filterSet(e.target.value)}>{values(["الكل","ينطبق","مستبعد"])}</select></div>
 <div className="mp-record mp-captions"><span>المتطلب</span><span>المسؤول</span><span>الانطباق</span><span>الإجراء</span></div>
 {filtered.map(r=><button type="button" className="mp-record" key={r.id} onClick={()=>start(r)}>
  <span><strong>{r.title}</strong><small>{r.ref}</small></span><span>{person(r.owner)}<small>{r.due||r.stage}</small></span>
  <span>{r.reason?"مستبعد":"ينطبق"}</span><span className="mp-tag">{editable?"مراجعة وتعديل":"التفاصيل"} ←</span></button>)}
 {!filtered.length&&<p>لا توجد نتائج.</p>}
 <div className="mp-bottom">
 {gaps.length>0&&<p className="mp-red">استكمل النطاق · {gaps.join("، ")}</p>}
 {editable&&<><button className="mp-outline" onClick={()=>go(0)}>تعديل النطاق</button>
 <button className="mp-main" disabled={busy||!!gaps.length||!applicable.length} onClick={()=>void write("submit")}>إرسال لمدير الأمن السيبراني</button></>}
 {director&&phase==="submitted"&&!data.archived&&<>
 <label>سبب الإعادة عند طلب التعديل<input value={memo} maxLength={1000} onChange={e=>reason(e.target.value)}/></label>
 <button className="mp-outline" disabled={busy||!memo.trim()} onClick={()=>void write("send_back")}>إعادة للتعديل</button>
 <button className="mp-main" disabled={busy} onClick={()=>void write("approve")}>اعتماد المتطلبات</button></>}
 {approved&&<button className="mp-main" onClick={()=>go(2)}>متابعة التنفيذ</button>}
 </div></section>:<>

  <div className="mp-stats">{[["نسبة التحقق",metrics.percentage===null?"—":metrics.percentage+"%"],["تم التحقق",metrics.verified],["بانتظار التحقق",metrics.pending],["متأخر",current.filter(late).length]].map(([title,v])=><div className="mp-card" key={title}><small>{title}</small><b>{v}</b></div>)}</div>
  <section className="mp-card"><h3>متابعة التنفيذ · {metrics.total}</h3>
  <div className="mp-toolbar"><input type="search" placeholder="ابحث بالمتطلب أو المسؤول" aria-label="البحث في التنفيذ" value={search} onChange={e=>searchSet(e.target.value)}/>
  <select aria-label="حالة التنفيذ" value={filter} onChange={e=>filterSet(e.target.value)}>{values(["الكل","متأخر","دون تكليف",...Object.values(executionLabels).slice(0,5)])}</select></div>
  <div className="mp-record mp-captions"><span>المتطلب</span><span>المسؤول</span><span>الموعد</span><span>الحالة والإجراء</span></div>
  {work.map(l=><button type="button" key={l.requirement_id} className="mp-record" onClick={()=>select(l.requirement_id)}>
   <span><strong>{l.cybersecurity_requirements.title_ar}</strong><small>{l.cybersecurity_requirements.security_snapshot.expected_evidence}</small></span>
   <span>{person(l.security_owner)}</span><span className={late(l)?"mp-red":""}>{l.security_due||"لم يُحدد"}</span>
   <span className="mp-tag">{executionLabels[l.security_state]} {l.security_exception==="requested"?"· طلب استثناء":l.security_exception==="approved"?"· استثناء معتمد":""} ←</span>
  </button>)}
  {!work.length&&<p>لا توجد متطلبات مطابقة.</p>}
  </section>
 </>}
 {editor&&<dialog ref={dialog} className="mp-drawer" aria-label="تفاصيل المتطلب" onCancel={e=>busy?e.preventDefault():edit(null)}>
  <div className="mp-between"><h2>{editable?"تحرير المتطلب":"تفاصيل المتطلب"}</h2><button className="mp-outline" disabled={busy} onClick={()=>edit(null)}>إغلاق ×</button></div>
  <form onSubmit={submit}>
   {editable?<>{(["title","why","ref","accept","proof"] as const).map((k,i)=><label key={k}>{["عنوان المتطلب","سبب الانطباق","المرجع المقترح","معيار القبول","الدليل المطلوب"][i]}
    <textarea rows={k==="accept"?3:2} maxLength={k==="title"?160:k==="proof"?1000:1500} required value={editor[k]} onChange={e=>change({[k]:e.target.value})}/></label>)}
    <Field label="مرحلة الاستحقاق" value={editor.stage} options={stages} onChange={stage=>change({stage})}/>
    <label>مبرر الاستبعاد <small>اتركه فارغًا إذا كان المتطلب ينطبق</small>
     <textarea value={editor.reason} maxLength={750} onChange={e=>change({reason:e.target.value.trimStart()})}/></label>
    </>:<><h3>{editor.title}</h3><p>{editor.ref} · {editor.stage}</p>
    <h4>سبب الاقتراح</h4><p>{editor.why}</p>
    {editor.reason&&<p>سبب الاستبعاد · {editor.reason}</p>}<h4>معيار القبول</h4><p>{editor.accept}</p>
    <h4>الدليل المطلوب</h4><p>{editor.proof}</p></>}
 {editable?<div className="mp-pair">
 <label>المسؤول<select value={editor.owner} onChange={e=>change({owner:e.target.value})}><option value="">يُسند لاحقًا</option>{data.people.map(p=><option key={p.user_id} value={p.user_id}>{p.display_name||"حساب دون اسم"}</option>)}</select></label>
    <label>تاريخ الاستحقاق<input type="date" value={editor.due} onChange={e=>change({due:e.target.value})}/></label>
   </div>:<p>{person(editor.owner)} · {editor.due||"الموعد غير محدد"}</p>}
   {drawerError&&<p role="alert" className="mp-red">{drawerError}</p>}
   {editable&&<button type="submit" disabled={busy} className="mp-main">{editor.reason?"حفظ الاستبعاد":"حفظ المتطلب"}</button>}
  </form>
 {error&&<p role="alert" className="mp-red">{error}</p>}
 </dialog>}
 {selectedItem&&<dialog ref={dialog} className="mp-drawer" aria-label="متابعة المتطلب" onCancel={e=>busy?e.preventDefault():select(null)}>
 <div className="mp-between"><h2>متابعة المتطلب</h2><button type="button" disabled={busy} className="mp-outline" onClick={()=>select(null)}>إغلاق ×</button></div>
 {error&&<p role="alert" className="mp-red">{error}</p>}
 <Execution key={selectedItem.requirement_id} projectId={id} item={selectedItem} docs={data.docs.filter(e=>e.project_requirement_id===selected)}
 user={data.user} manager={manager} admin={data.role==="admin"} people={data.people} editable={!data.archived&&selectedItem.security_current&&!director}
 busy={busy} command={command} submitFile={upload} openFile={download}/>
 </dialog>}
 </div>
}
