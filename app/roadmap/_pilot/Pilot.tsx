"use client";
import {useState,useEffect,useRef,type FormEvent} from "react";
import {packs,classes,hosts,stages,owners,examples,emptyScope,suggest,visibleQuestions,questions,guessScope,missing,makeRow,copyRow,reconcile,type Scope,type Pack,type Row} from "./rules";
import "./pilot.css";

type RecordSet={scope:Scope;rows:Row[];phase:"scope"|"review"|"submitted"|"approved";log:string[];origin:string;step:number};
type Sample={id:string;title:string;code:string;scope:Scope};
type Context={name_ar:string;project_code:string;status:string;description_ar?:string|null;solution_scope?:string|null};
const labels=["تحديد النطاق","مراجعة المتطلبات","متابعة التنفيذ"];
const statuses={scope:"تحديد النطاق",review:"مسودة",submitted:"بانتظار المراجعة",approved:"قيد التنفيذ"};
const tabs=["نظرة عامة","المتطلبات الأمنية","الضوابط","الأدلة","سجل التدقيق"];
const values=(arr:string[])=>arr.map(o=><option key={o}>{o}</option>);
const blank=(sample:Sample):RecordSet=>({phase:"scope",scope:sample.scope,rows:[],origin:"التقييم حسب النطاق",step:0,log:[]});
const allPacks=Object.keys(packs) as Pack[];
const resetMessage="إعادة ضبط تجربة هذا المشروع فقط؟ ستُحذف مسودته التجريبية من هذه الجلسة.";
function choice(row:Row){
 return row.reason?"مستبعد":row.state;
}
function Field({label,options,value,onChange}:{label:string;options:string[];value:string;onChange:(v:string)=>void}){
 return <label>{label}<select value={value} onChange={e=>onChange(e.target.value)}><option value="">غير محدد</option>{values(options)}</select></label>
}

export function TrialPage(){
 const [index,pick]=useState(0);
 const [tab,open]=useState(1);
 const project=examples[index];
 return <main dir="rtl" className="mp mp-stage">
  <header className="mp-top"><div className="mp-wrap mp-between">
   <div className="mp-row"><span className="mp-brand">مدار</span><span className="mp-division">المشاريع السيبرانية</span></div>
   <span className="mp-demo">تجربة معزولة · بيانات افتراضية</span>
  </div></header>
  <div className="mp-wrap">
   <div className="mp-head mp-between"><div><small>محفظة المشاريع　 /　 تفاصيل المشروع</small><h1>{project.title} <bdi>{project.code}</bdi></h1></div>
    <div className="mp-switch" aria-label="مشروع التجربة">{examples.map((x,i)=><button key={x.id} type="button" dir="ltr" aria-pressed={i===index} onClick={()=>{pick(i);open(1)}}>{x.code}</button>)}</div>
   </div>
   <nav className="mp-tabs" aria-label="أقسام المشروع">{tabs.map((label,i)=><button type="button" key={label} aria-current={tab===i?"page":undefined} onClick={()=>open(i)}>{label}</button>)}</nav>
   <Pilot key={project.id} project={project} tab={tab} open={open}/>
   <footer>مساحة تجربة محلية · لا ترسل تكليفات أو ملفات إلى الجهة، ولا تغيّر سجلات مدار. استخدم بيانات افتراضية فقط.</footer>
  </div>
 </main>
}
export function ProjectPilot({project,user}:{project:Context;user:string}){
 const scope=guessScope([project.name_ar,project.solution_scope,project.description_ar].join(" "));
 scope.stage=({planned:"التخطيط",in_progress:"التنفيذ",completed:"التشغيل"} as Record<string,string>)[project.status]??"";
 return <div className="mp" dir="rtl"><Pilot project={{title:project.name_ar,code:project.project_code,id:"context-"+user+"-"+project.project_code,scope}} embedded/></div>
}

function Pilot({project,tab=1,open,embedded=false}:{project:Sample;tab?:number;open?:(tab:number)=>void;embedded?:boolean}){
 const key="madar:projects:trial:3:"+project.id;
 const [d,set]=useState(()=>blank(project)),[ready,init]=useState(false);
 const [alert,tell]=useState(""),[bad,storageFail]=useState(false);
 const [editor,edit]=useState<Row|null>(null),[source,sourceSet]=useState(""),[filter,filterSet]=useState("الكل");
 const [search,searchSet]=useState(""),[drawerError,deny]=useState("");
 const dialog=useRef<HTMLDialogElement>(null),anchor=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const timer=setTimeout(()=>{
   try{
    const stored=sessionStorage.getItem(key);
    if(stored){const data=JSON.parse(stored) as RecordSet;
     if(data.scope&&Array.isArray(data.rows)&&Array.isArray(data.log)&&Object.prototype.hasOwnProperty.call(statuses,data.phase)){
      set({...data,step:data.phase==="approved"?2:data.step});tell("استعدنا آخر نسخة في هذه الجلسة.");
     }}
   }catch{storageFail(true)}
   init(true);
  },0);return ()=>clearTimeout(timer)
 },[key]);
 useEffect(()=>{if(editor&&!dialog.current?.open)dialog.current?.showModal()},[editor]);
 function save(patch:Partial<RecordSet>,event="",hint=""){
  const next={...d,...patch,log:event?[new Date().toLocaleString("ar-SA-u-ca-gregory-nu-latn",{hour:"2-digit",minute:"2-digit"})+" · "+event,...d.log]:d.log};
  set(next);tell(hint);
  try{sessionStorage.setItem(key,JSON.stringify(next));storageFail(false)}catch{storageFail(true)}
 }
 function go(step:number,patch:Partial<RecordSet>={},event=""){
  filterSet("الكل");searchSet("");save({...patch,step},event,event);
  anchor.current?.scrollIntoView({block:"start"});
 }
 function reset(){
  if(!window.confirm(resetMessage))return;
  try{sessionStorage.removeItem(key)}catch{storageFail(true)}
  set(blank(project));tell("أعيد ضبط هذا المثال.");filterSet("الكل");searchSet("");sourceSet("");
 }
 function start(r:Row){deny("");edit(r)}
 const {scope:s,phase,step,rows}=d;
 const frozen=phase==="approved"||phase==="submitted";
 const approved=phase==="approved";
 const gaps=missing(s);
 if(s.packs.includes("managed")&&s.external==="لا")gaps.push("راجع اختيار الخدمة المدارة مع غياب الطرف الخارجي");
 if(s.packs.includes("integration")&&s.integrates==="لا")gaps.push("راجع اختيار التكامل مع إجابة الربط");
 const applicable=rows.filter(r=>!r.reason);
 const confirmed=applicable.filter(r=>r.state==="متحقق").length;
 const next=reconcile(s,rows);
 const today=new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Riyadh"});
 const late=(r:Row)=>!!r.due&&r.due<today&&r.state!=="متحقق";
 const backlog=applicable.filter(r=>!r.owner||!r.due);
 const mode=step===2;
 const filtered=(mode?applicable:rows).filter(r=>(filter==="الكل"||filter===choice(r)||(filter==="متأخر"&&late(r))||(filter==="دون تكليف"&&(!r.owner||!r.due)))&&[r.title,r.owner,r.ref].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
 function update(p:Partial<Scope>){
  if(frozen)return;
  const scope={...s,...p};
  if(scope.external!=="نعم"){scope.externalData="";scope.remote=""}
  if(!scope.packs.includes("dlp"))scope.usb="";
  save({scope,phase:"scope"})
 }
 function generate(){
  if(frozen||!s.packs.length)return;
  if(rows.some(x=>!next.some(y=>x.id===y.id))&&!window.confirm("تغيّر النطاق. ستُزال اقتراحات خرجت من النطاق من المسودة فقط. هل تريد المتابعة؟"))return;
  go(1,{rows:next,phase:"review"},"تم إعداد مسودة للمراجعة.");
 }
 function useSource(){
  const sample=examples.find(e=>e.id===source);
  if(!sample||frozen)return;
  let previous:Row[]=suggest(sample.scope).map(makeRow);
  let provenance="المثال "+sample.code;
  if(!embedded)try{
   const other=JSON.parse(sessionStorage.getItem("madar:projects:trial:3:"+sample.id)||"null") as RecordSet|null;
   if(other?.phase==="approved"){previous=other.rows.filter(r=>!r.reason);provenance="تجربة "+sample.code}
  }catch{storageFail(true)}
  const merged=[...rows];
  for(const row of previous)if(!merged.some(x=>x.title===row.title||x.id===row.id)){
   const copied=copyRow(row);
   merged.push({...copied,id:"M-"+sample.id+"-"+row.id,why:"من "+provenance+" · راجع الانطباق على النطاق الحالي"});
  }
  sourceSet("");save({rows:merged,phase:"scope",origin:"نسخ من "+provenance},"استيراد بنود من "+provenance,"نُسخت البنود دون أدلة أو قرارات أو تكليفات. راجعها في الخطوة التالية.");
 }
 function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(!editor||frozen||step!==1)return;
  if(!editor.title.trim()||!editor.proof.trim()||!editor.accept.trim()||!editor.why.trim()){deny("أكمل الحقول المطلوبة.");return}
  if(rows.some(r=>r.id!==editor.id&&r.title.trim()===editor.title.trim())){deny("يوجد متطلب بنفس العنوان.");return}
  const exists=rows.some(r=>r.id===editor.id);
  save({rows:exists?rows.map(r=>r.id===editor.id?editor:r):[...rows,editor]},(editor.reason?"استبعاد":exists?"تعديل":"إضافة")+" · "+editor.title,"تم حفظ التغييرات.");edit(null)
 }
 function track(patch:Partial<Row>,event:string){
  if(!approved||!editor||editor.reason||step!==2)return;
  save({rows:rows.map(r=>r.id===editor.id?{...editor,...patch}:r)},event+" · "+editor.title,event);edit(null)
 }
 if(!ready)return <p role="status">جارٍ تحميل التجربة…</p>;
 if(tab!==1)return <section className="mp-card mp-other">
  <h2>{tabs[tab]}</h2>
  {tab===0&&<><h3>{project.title} · {statuses[phase]}</h3><p>{s.packs.map(p=>packs[p]).join("، ")} · {s.host} · {s.classification}</p>
  <p>{approved?confirmed+" من "+applicable.length+" متطلب تم التحقق منه":phase==="scope"?"المشروع قيد تحديد النطاق":"المتطلبات قيد المراجعة"}</p></>}
  {tab===2&&<><p>ارتباطات موضوعية مقترحة للتجربة، تحتاج مراجعة أرقام الضوابط قبل الاستخدام الرسمي.</p>
  {(phase==="scope"?next:applicable).map(r=><div className="mp-line" key={r.id}><strong>{r.title}</strong><span>{r.ref}</span></div>)}</>}
  {tab===3&&(!rows.some(r=>r.evidence)?<p>لم تُسجّل أدلة تجريبية حتى الآن.</p>:rows.filter(r=>r.evidence).map(r=><div className="mp-line" key={r.id}>{r.title} · {r.evidence} · {r.state}</div>))}
  {tab===4&&(d.log.length?d.log.map((line,i)=><p key={i} className="mp-line">{line}</p>):<p>لم تُسجّل إجراءات في هذه الجلسة.</p>)}
  <button className="mp-main" onClick={()=>open?.(1)}>العودة للمتطلبات</button></section>;
 const editable=!frozen&&step===1;
 const percent=applicable.length?Math.round(confirmed/applicable.length*100):0;
 const change=(patch:Partial<Row>)=>{if(editor)edit({...editor,...patch});deny("")};
 return <div ref={anchor} className="mp-body">
  <div className="mp-between mp-title"><div className="mp-row"><h2>المتطلبات الأمنية</h2><span className="mp-tag">{statuses[phase]}</span></div>
   <div className="mp-row"><small>{bad?"الحفظ غير متاح في هذا المتصفح":"حفظ تلقائي في جلسة التبويب"}</small><button className="mp-link" onClick={reset}>إعادة التجربة</button></div>
  </div>
  {embedded&&<p className="mp-banner">محاكاة محلية على نطاق المشروع · لا تتغير متطلباته الفعلية. استخدم بيانات تجريبية فقط.</p>}
  <nav className="mp-steps" aria-label="مراحل المتطلبات">{labels.map((l,i)=><button key={i} type="button" aria-current={step===i?"step":undefined} disabled={i===1&&phase==="scope"||i===2&&!approved} onClick={()=>go(i)}><b>{step>i?"✓":i+1}</b>{l}</button>)}</nav>
  {alert&&<p className="mp-banner" role="status">{alert}</p>}
  {bad&&<p role="alert">الحفظ المحلي غير متاح. لن يستمر التقدم بعد مغادرة الصفحة.</p>}
  {step===0?<div className="mp-layout"><section className="mp-card">
   <div className="mp-between"><h3>نطاق المشروع</h3>{!frozen&&<button className="mp-link" onClick={()=>{if(window.confirm("هل تريد إعادة إدخال النطاق من البداية؟"))update(emptyScope())}}>بدء تقييم فارغ</button>}</div>
   <p>{embedded?"راجع القيم المقترحة من سجل المشروع.":"عبّأنا بيانات المثال. عدّل ما ينطبق على مشروعك وشاهد أثره على عدد المتطلبات."}</p>
   <fieldset disabled={frozen}><legend>نوع المشروع <small>يمكن اختيار أكثر من نوع</small></legend>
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
   {!frozen?<><button className="mp-main" disabled={!s.packs.length} onClick={generate}>اقتراح المتطلبات الأمنية　←</button>
   <button className="mp-outline" onClick={()=>save({},"حفظ النطاق","حُفظ النطاق في هذا التبويب. يمكنك العودة أو تحديث الصفحة.")}>حفظ واستكمال لاحقًا</button></>:<button className="mp-main" onClick={()=>go(approved?2:1)}>العودة إلى {approved?"المتابعة":"المراجعة"}</button>}
  </section>
  {!frozen&&<details className="mp-card"><summary>القوالب ونسخ المتطلبات</summary><p>اختر قالبًا لإضافة قواعده إلى النطاق أو انسخ بنود مثال سابق دون تكليفاته وأدلته.</p>
   <select value={source} aria-label="اختيار مصدر" onChange={e=>sourceSet(e.target.value)}><option value="">اختر مثالًا</option>{examples.map(e=><option key={e.id} value={e.id}>{e.code}</option>)}</select>
   <button disabled={!source} className="mp-outline" onClick={()=>{const sample=examples.find(e=>e.id===source);if(sample){update({packs:[...new Set([...s.packs,...sample.scope.packs])]});sourceSet("");tell("تمت إضافة أنواع القالب إلى نطاق المشروع.")}}}>إضافة قالب</button>
   <button className="mp-link" disabled={!source||source===project.id} onClick={useSource}>نسخ بنود مشروع آخر</button>
  </details>}</aside>
 </div>:<>
  {mode&&<div className="mp-stats">{[["نسبة التحقق",percent+"%"],["تم التحقق",confirmed],["بانتظار التحقق",applicable.filter(x=>x.state==="بانتظار التحقق").length],["متأخر",applicable.filter(late).length]].map(([name,num])=><div className="mp-card" key={name}><small>{name}</small><b>{num}</b></div>)}</div>}
  <section className="mp-card">
   <div className="mp-between"><h3>{mode?"متابعة التنفيذ":"متطلبات المشروع"} · {applicable.length}</h3>
    {editable&&<button className="mp-outline" onClick={()=>start(makeRow({id:"M"+crypto.randomUUID(),title:"",why:"",ref:"متطلب داخلي",stage:stages[4],accept:"",proof:"",owner:"",due:"",reason:""}))}>＋ إضافة متطلب</button>}</div>
   <p>{mode?"افتح البند لتحديد المسؤول والموعد، ثم جرّب تقديم الدليل ومراجعته.":frozen?"يمكن استعراض البنود وأسباب الانطباق.":"افتح المتطلب لمراجعة سبب اقتراحه ومعيار القبول والدليل. الاستبعاد يتطلب مبررًا."}</p>
   <div className="mp-toolbar"><input type="search" aria-label="البحث في المتطلبات" value={search} onChange={e=>searchSet(e.target.value)} placeholder="ابحث بالمتطلب أو المرجع أو المسؤول"/>
    <select aria-label="تصفية البنود" value={filter} onChange={e=>filterSet(e.target.value)}>{values(mode?["الكل","دون تكليف","متأخر","جديد","بانتظار التحقق","معاد","متحقق"]:["الكل","مستبعد","جديد"])}</select></div>
   <div className="mp-record mp-captions"><span>المتطلب</span><span>{mode?"المسؤول":"مرحلة الاستحقاق"}</span><span>{mode?"الموعد":"الانطباق"}</span><span>{mode?"الحالة":"الإجراء"}</span></div>
   {filtered.map(r=><button key={r.id} className="mp-record" type="button" onClick={()=>start(r)}>
     <span><strong>{r.title}</strong><small>{mode?r.evidence||"لم يُقدّم دليل":r.ref}</small></span>
     <span>{mode?r.owner||"غير مسند":r.stage}</span>
     <span className={mode&&late(r)?"mp-red":""}>{mode?r.due||"لم يُحدد":r.reason?"مستبعد":"ينطبق"}</span>
     <span className="mp-tag" data-state={choice(r)}>{mode?r.state:editable?"مراجعة وتعديل":"التفاصيل"}　←</span></button>)}
   {!filtered.length&&<p>لا توجد نتائج لهذا الاختيار.</p>}
   {mode&&backlog.length>0&&<button className="mp-link" onClick={()=>{filterSet("دون تكليف");searchSet("")}}>استكمال الإسناد والموعد ({backlog.length})</button>}
   {!mode&&<div className="mp-bottom">
    {gaps.length>0&&<p className="mp-red">استكمل النطاق قبل الإرسال · {gaps.join("، ")}</p>}
    {!applicable.length&&<p>أعد إدراج متطلب واحد على الأقل.</p>}
    {editable?<><button className="mp-outline" onClick={()=>go(0)}>تعديل النطاق</button><button className="mp-main" disabled={!!gaps.length||!applicable.length} onClick={()=>go(1,{phase:"submitted"},"محاكاة الإرسال إلى مدير الأمن السيبراني. لم يُرسل أي إشعار.")}>إرسال للمراجعة التجريبية</button></>:
     approved?<button className="mp-main" onClick={()=>go(2)}>متابعة التنفيذ</button>:<>
      <button className="mp-outline" onClick={()=>go(1,{phase:"review"},"أُعيدت المسودة للتعديل.")}>إعادة للتعديل</button>
      <button className="mp-main" onClick={()=>go(2,{phase:"approved"},"تمت محاكاة اعتماد المتطلبات. لا يُحتسب التنفيذ حتى التحقق من الدليل.")}>محاكاة اعتماد المدير</button>
     </>}
   </div>}
  </section>
  {mode&&<details className="mp-card"><summary>معالجات المشروع · {applicable.filter(r=>r.state==="معاد").length}</summary>
    <p>البنود المعادة لاستكمال الدليل وسبب الإعادة</p>{applicable.filter(r=>r.state==="معاد").map(r=><button key={r.id} className="mp-link" onClick={()=>start(r)}>{r.title} · {r.note}</button>)}</details>}
 </>}
 {editor&&<dialog ref={dialog} className="mp-drawer" aria-label="تفاصيل المتطلب" onCancel={()=>edit(null)}>
  <div className="mp-between"><h2>{editable?"تحرير المتطلب":"تفاصيل المتطلب"}</h2><button className="mp-outline" onClick={()=>edit(null)}>إغلاق ×</button></div>
  <form onSubmit={submit}>
   {editable?<>{(["title","why","ref","accept","proof"] as const).map((k,i)=><label key={k}>{["عنوان المتطلب","سبب الانطباق","المرجع المقترح","معيار القبول","الدليل المطلوب"][i]}
    <textarea rows={k==="accept"?3:2} maxLength={750} required value={editor[k]} onChange={e=>change({[k]:e.target.value})}/></label>)}
    <Field label="مرحلة الاستحقاق" value={editor.stage} options={stages} onChange={stage=>change({stage})}/>
    <label>مبرر الاستبعاد <small>اتركه فارغًا إذا كان المتطلب ينطبق</small>
     <textarea value={editor.reason} maxLength={750} onChange={e=>change({reason:e.target.value.trimStart()})}/></label>
    </>:<><h3>{editor.title}</h3><p>{editor.ref} · {editor.stage}</p>
    <h4>سبب الاقتراح</h4><p>{editor.why}</p>
    {editor.reason&&<p>سبب الاستبعاد · {editor.reason}</p>}<h4>معيار القبول</h4><p>{editor.accept}</p>
    <h4>الدليل المطلوب</h4><p>{editor.proof}</p></>}
   {(editable||mode&&editor.state!=="متحقق"&&editor.state!=="بانتظار التحقق")?<div className="mp-pair">
    <Field label="المسؤول" options={owners} value={editor.owner} onChange={owner=>change({owner})}/>
    <label>تاريخ الاستحقاق<input type="date" value={editor.due} onChange={e=>change({due:e.target.value})}/></label>
   </div>:<p>{editor.owner||"غير مسند"} · {editor.due||"الموعد غير محدد"}</p>}
   {drawerError&&<p role="alert" className="mp-red">{drawerError}</p>}
   {editable&&<button type="submit" className="mp-main">{editor.reason?"حفظ الاستبعاد":"حفظ المتطلب"}</button>}
  </form>
  {mode&&<>
    {editor.state==="متحقق"?<p className="mp-banner">تم التحقق من الدليل التجريبي · {editor.evidence} · {editor.note}</p>:
     editor.state==="بانتظار التحقق"?<>
      <p className="mp-banner">محاكاة دور المراجع · {editor.evidence}</p>
      <label>نتيجة المراجعة أو سبب الإعادة<textarea maxLength={500} value={editor.note} onChange={e=>change({note:e.target.value})}/></label>
      <button disabled={!editor.note.trim()} className="mp-main" onClick={()=>track({state:"متحقق"},"تم التحقق تجريبيًا")}>محاكاة قبول الدليل</button>
      <button disabled={!editor.note.trim()} className="mp-outline" onClick={()=>track({state:"معاد"},"إعادة للاستكمال · "+editor.note)}>إعادة للاستكمال</button>
     </>:<>
      <button className="mp-outline" disabled={!editor.owner||!editor.due} onClick={()=>track({evidence:rows.find(x=>x.id===editor.id)?.evidence||""},"حُفظ التكليف التجريبي")}>حفظ التكليف</button>
      {editor.note&&<p className="mp-red">سبب الإعادة · {editor.note}</p>}
      <label>اسم الدليل التجريبي<input type="text" value={editor.evidence} maxLength={180} onChange={e=>change({evidence:e.target.value})} placeholder="مثال · محضر الاختبار"/></label>
      <p>حدّد المسؤول والموعد واسم الدليل. لا يُرفع أي ملف فعلي.</p>
      <button className="mp-main" disabled={!editor.owner||!editor.due||!editor.evidence.trim()} onClick={()=>track({state:"بانتظار التحقق",note:""},"الدليل التجريبي بانتظار التحقق")}>إرسال الدليل التجريبي للتحقق</button>
     </>}
   </>}
 </dialog>}
 </div>
}
