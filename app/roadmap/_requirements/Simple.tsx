"use client";
import {useEffect,useState,useRef,type ReactNode,type FormEvent} from "react";
import {supabase} from "@/lib/supabase";
import {request,describe} from "./service";
import {packs,reconcile,stages,type Pack,type Row} from "./rules";
import type {Data,Plan} from "./Live";
import {paths,defaults} from "./checklistTemplates";
import "./simple.css";

type Draft = Row & {progress?:number;note?:string};
type ReviewFile={id:number;file_path:string;filename:string;item_key:string};
export type Extras={start:string|null;due:string|null;department:string|null;kind:Pack|null;responsible:string|null;skip:string|null;
 files:ReviewFile[];tasks:{id:number;title:string;done:boolean}[];history:{actor_name:string;occurred_at:string;action:string}[]};
const operations:Record<string,string>={save:"حفظ القائمة",submit:"إرسال المراجعة",approve:"الاعتماد",send_back:"الإعادة للتعديل",skip:"عدم الانطباق",unskip:"استعادة المراجعة",task_add:"إضافة مهمة",task_set:"تحديث مهمة",defaults:"تحديث المسؤول"};
const states=["لم يبدأ","قيد التنفيذ","مكتمل"],shades=["#dce5e6","#dfa13d","#118474"];
export function I({k}:{k:string}){return <svg className="ico" aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d={paths[k]||paths.task}/></svg>}
export function Kind({value,change}:{value:string;change:(v:Pack)=>void}){
 return <select required aria-label="نوع المشروع" value={value} onChange={e=>change(e.target.value as Pack)}><option disabled value="">اختر نوع المشروع</option>{Object.entries(packs).map(([k,title])=><option key={k} value={k}>{title}</option>)}</select>
}
export function Modal({title,close,busy,children}:{title:string;close:()=>void;busy:boolean;children:ReactNode}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const d=ref.current;d?.showModal();return()=>d?.close()},[]);
 return <dialog ref={ref} onCancel={e=>{e.preventDefault();if(!busy)close()}} aria-label={title}><div className="dtop spread"><h2>{title}</h2><button type="button" aria-label="إغلاق" disabled={busy} onClick={close}><I k="close"/></button></div>{children}</dialog>
}
function suggest(kind:Pack,plan:Plan):Draft[]{
 if(kind==="pam"||kind==="dlp")return defaults[kind.toUpperCase() as keyof typeof defaults].map(([title,,accept,proof],i)=>({
  id:"M-"+kind+"-"+(i+1),title,accept,proof,why:packs[kind],ref:"قائمة المشروع · "+packs[kind],stage:stages[4],owner:"",due:"",reason:""
 }));
 return reconcile({...plan.scope,packs:[kind]},[])
}
function icon(id:string){
 const [m,k,i]=id.split("-");
 return m==="M"&&(k==="pam"||k==="dlp")?defaults[k.toUpperCase() as keyof typeof defaults][Number(i)-1]?.[1]??"task":"task"
}
async function download(file:ReviewFile){
 const r=await supabase.storage.from("evidence-files").download(file.file_path);
 if(r.error||!r.data)throw Error("تعذر تنزيل الملف.");
 const link=document.createElement("a");link.href=URL.createObjectURL(r.data);link.download=file.filename;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),3000)
}
export function Files({files}:{files:ReviewFile[]}){
 const [err,set]=useState("");
 return <>{files.map(f=><button type="button" className="file has" key={f.id} onClick={()=>download(f).catch(x=>set(describe(x)))}><I k="clip"/>{f.filename}</button>)}{err&&<p role="alert">{err}</p>}</>
}
function Ring({rows}:{rows:Draft[]}){
 const n=rows.length,c=states.map((_,i)=>rows.filter(r=>Number(r.progress||0)===i).length);
 return <><h2>تقدّم المراجعة</h2><div className="ring"><svg viewBox="0 0 120 120" aria-hidden>{[2,1,0].map(i=>{
 const a=n?100*c[i]/n:0;return a>0?<circle key={i} cx="60" cy="60" r="52" fill="none" stroke={shades[i]} strokeWidth="11" pathLength="100" strokeDasharray={(a===100?100:Math.max(.1,a-.65))+" 100"} strokeDashoffset={-100*c.slice(i+1).reduce((x,y)=>x+y,0)/n} transform="rotate(-90 60 60)"/>:null
 })}</svg><div><strong dir="ltr">{n?Math.round(100*c[2]/n):0}%</strong><small>{c[2]} من {n} مكتملة</small></div></div>
 <div className="legend">{[2,1,0].map(i=><div className="spread" key={i}><span className="line"><span className="dot" style={{background:shades[i]}}/>{states[i]}</span><b>{c[i]}</b></div>)}</div></>
}
type Props={id:number;data:Data;plan:Plan;advanced:()=>void;reload:(next:Data)=>void;skipped?:(reason:string|null)=>void;approved?:()=>void;execution:()=>void};
export default function Simple({id,data,plan,advanced,reload,skipped,approved,execution}:Props){
 const x=data.extra,phase=plan.phase,submitted=phase==="submitted",accepted=phase==="approved",director=data.role==="cyber_director",manager=["admin","cybersecurity_team"].includes(data.role);
 const [kind,choose]=useState<Pack|"">(x.kind||plan.scope.packs[0]||"");
 const [panel,show]=useState(""),[editing,edit]=useState<Draft|null>(null),[reason,note]=useState(""),[busy,lock]=useState(false),[msg,tell]=useState(""),[error,fail]=useState("");
 const running=useRef(false);
 const saved=plan.items.length>0,can=manager&&!submitted&&!accepted&&!data.archived&&!x.skip;
 const rows:Draft[]=saved?plan.items:kind?suggest(kind,plan):[];
 const active=rows.filter(r=>!r.reason),done=active.length>0&&active.every(r=>r.progress===2);
 const account=x.responsible&&data.people.some(p=>p.user_id===x.responsible)?x.responsible:"";
 const name=(uid?:string)=>data.people.find(p=>p.user_id===uid)?.display_name||x.department||"غير محدد";
 const [owner,setOwner]=useState(account);
 const close=()=>{setOwner(account);show("");edit(null);note("");fail("")};
 function open(p:string,r?:Draft){if(running.current)return;setOwner(account);fail("");tell("");note("");show(p);edit(r?{...r,owner:r.owner||account,due:r.due||x.due||""}:null)}
 function field(p:Partial<Draft>){if(editing)edit({...editing,...p})}
 const matches=(r:Draft)=>x.files.filter(f=>f.item_key===r.id);
 const archived=data.archived;
 async function send(action:string,list=rows,file?:File){
  if(running.current)return;
  running.current=true;lock(true);fail("");tell("");
  let path="",committed=false;
  try{
   const body:Record<string,unknown>={revision:plan.revision,reason,owner};
   if(action==="save"||action==="submit"){
    if(!kind)throw Error("اختر نوع المشروع.");
    body.phase="review";
    body.scope={...plan.scope,packs:saved&&plan.scope.packs.length?plan.scope.packs:[kind],mode:"checklist"};
    body.items=list.map(r=>({...r,progress:r.progress??0,owner:r.owner||account,due:r.due||x.due||""}));
    if(file?.name&&editing){
     if(!file.size||file.size>20971520||file.name.length>240)throw Error("اختر ملفًا بحجم لا يتجاوز 20 ميجابايت.");
     const target="review-drafts/"+id+"/"+crypto.randomUUID();
     const res=await supabase.storage.from("evidence-files").upload(target,file,{upsert:false});
     if(res.error)throw Error("تعذّر رفع المرفق. تحقق من نوع الملف وصلاحياتك.");
     path=target;body.upload={path,key:editing.id,filename:file.name}
    }
   }
   await request(id,action,body);committed=true;
   const latest=await request<Data>(id,"read");
   reload(latest);close();tell(action==="save"?"تم الحفظ":operations[action]+" · تم الحفظ");
   if(action==="skip"||action==="unskip")skipped?.(latest.extra.skip);
   if(action==="approve")approved?.()
  }catch(e){
   if(path&&!committed)await supabase.storage.from("evidence-files").remove([path]);
   fail(committed?"تم الحفظ. حدّث الصفحة لقراءة آخر نسخة.":describe(e))
  }finally{running.current=false;lock(false)}
 }
 function saveItem(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(!editing||!can)return;
  const title=editing.title.trim();
  if(!title||rows.some(r=>r.id!==editing.id&&r.title.trim()===title)){fail("أدخل عنوانًا غير مكرر.");return}
  const row={...editing,title,reason:editing.reason.trim()};
  const items=rows.some(r=>r.id===row.id)?rows.map(r=>r.id===row.id?row:r):[...rows,row];
  const file=new FormData(e.currentTarget).get("attachment");
  void send("save",items,file instanceof File?file:undefined)
 }
 const err=error&&<p className="warn" role="alert">{error}</p>;
 const personOptions=data.people.map(q=><option key={q.user_id} value={q.user_id}>{q.display_name||"حساب دون اسم"}</option>);
 const list=(r:Draft)=><div className="record" key={r.id}>
  <button className="title" onClick={()=>open("item",r)}><span className="mini"><I k={icon(r.id)}/></span><span>{r.title}{r.note&&<small> · ملاحظة</small>}</span></button>
  <label className={"state st"+(r.progress||0)}><I k={["empty","clock","done"][r.progress||0]}/>{states[r.progress||0]}{can&&<><I k="down"/><select aria-label={"حالة "+r.title} disabled={busy} value={r.progress||0} onChange={e=>void send("save",rows.map(a=>a.id===r.id?{...a,progress:Number(e.target.value)}:a))}>{states.map((s,i)=><option key={i} value={i}>{s}</option>)}</select></>}</label>
  <button className={"file "+(matches(r).length?"has":"")} aria-label={"مرفقات "+r.title} onClick={()=>open("item",r)}><I k="clip"/>{matches(r).length||(can?"إرفاق":"عرض")}</button>
  <button className="more" aria-label={"تفاصيل "+r.title} onClick={()=>open("item",r)}><I k="next"/></button></div>;
 if(x.skip)return <div className="madar-check"><div className="box"><strong>لا تنطبق المراجعة الأمنية</strong><p>{x.skip}</p>{manager&&!archived&&<button className="btn" disabled={busy} onClick={()=>void send("unskip")}>إظهار المراجعة مجددًا</button>}{err}</div></div>;
 const traditional=submitted&&!("mode" in plan.scope);
 return <div className="madar-check" dir="rtl">
 {!panel&&err}
 {plan.review_note&&!accepted&&<div className="statusbar">ملاحظة المراجع · {plan.review_note}</div>}
 {submitted&&<div className="statusbar">بانتظار مراجعة مدير الأمن السيبراني {traditional?"· طلب سابق لاعتماد النطاق":""}</div>}
 {accepted&&<div className="statusbar">اعتمدت القائمة. التحقق من الأدلة مستقل.<button className="btn" onClick={execution}>متابعة التنفيذ والأدلة</button></div>}
 <div className="grid"><section className="panel">
 <div className="bar spread"><h2>قائمة المراجعة</h2>{can&&kind&&<button className="btn" disabled={busy} onClick={()=>open("item",{id:"M"+crypto.randomUUID(),title:"",why:"متطلب خاص بالمشروع",accept:"مراجعة تحقق البند مع مسؤول المشروع",proof:"نتيجة المراجعة",stage:stages[4],ref:"مرجع داخلي",owner:"",due:"",reason:""})}><I k="add"/>إضافة متطلب</button>}</div>
 {!saved&&can&&<div className="kind"><span>نوع المشروع</span><Kind value={kind} change={choose}/></div>}
 {!saved&&!can?<p className="no">لم تُحفظ قائمة لهذا المشروع بعد.</p>:!kind?<p className="no">اختر نوع المشروع لتظهر بنود المراجعة.</p>:<>
 <div className="record headings"><span>المتطلب الأمني</span><span>الحالة</span><span>الدليل</span></div>
 {active.map(list)}
 {rows.some(r=>r.reason)&&<details className="info"><summary>البنود المستبعدة ومبرراتها</summary>{rows.filter(r=>r.reason).map(r=><button key={r.id} onClick={()=>open("item",r)}>{r.title} · {r.reason}</button>)}</details>}</>}
 <div className="spread bottom"><span className="line" role="status">{busy?"جارٍ الحفظ…":msg||(archived?"مؤرشف":can?saved?"حفظ تلقائي":"مقترحات غير محفوظة":"للقراءة")}</span>
 <button disabled={busy} onClick={()=>open("advanced")}><I k="gear"/>خيارات متقدمة</button></div>
 </section>
 <aside className="panel pad summary"><Ring rows={saved||can?active:[]}/><div className="action">
 {can&&kind&&<button className="main" disabled={busy} onClick={()=>open(done?"submit":"remaining")}>إرسال للمراجعة</button>}
 {director&&submitted&&!archived&&<><button className="main" disabled={busy} onClick={()=>open("approve")}>اعتماد المتطلبات</button><button disabled={busy} onClick={()=>open("send_back")}>إعادة للتعديل</button></>}
 <p>الإنجاز حسب تحديث الفريق. التحقق من الأدلة يُسجّل بشكل مستقل.</p></div></aside>
 </div>

 {panel&&<Modal title={editing?.title||({item:"إضافة متطلب",advanced:"خيارات متقدمة",remaining:"قبل إرسال المراجعة",skip:"عدم انطباق المراجعة"} as Record<string,string>)[panel]||operations[panel]} busy={busy} close={close}>
 {editing?<form onSubmit={saveItem} className="dbody">
 {!rows.some(r=>r.id===editing.id)&&<label>اسم المتطلب<input required maxLength={160} value={editing.title} onChange={e=>field({title:e.target.value})}/></label>}
 <div className="box"><strong>كيف أتحقق؟</strong><p>{editing.accept}</p><p>الدليل المقترح · {editing.proof}</p></div>
 {can?<><label>الحالة<select value={editing.progress||0} onChange={e=>field({progress:Number(e.target.value)})}>{states.map((s,i)=><option key={i} value={i}>{s}</option>)}</select></label>
 <label>ملاحظة اختيارية<textarea maxLength={1000} value={editing.note||""} onChange={e=>field({note:e.target.value})}/></label>
 <label>إرفاق دليل للمراجعة<input type="file" name="attachment"/></label><small>حتى 20 ميجابايت. المرفق لا يمنح حالة «تم التحقق» تلقائيًا.</small></>:
 <><p>{states[editing.progress||0]} · {name(editing.owner)} · {editing.due||"دون موعد"}</p><p>{editing.note}</p>{editing.reason&&<p>مبرر الاستبعاد · {editing.reason}</p>}</>}
 <Files files={matches(editing)}/>
 <details open={!!editing.reason}><summary>تفاصيل المتطلب والتكليف</summary>
 <p>{editing.ref} · {editing.stage}</p><p>{editing.why}</p>
 {can&&<><label>المسؤول<select value={editing.owner} onChange={e=>field({owner:e.target.value})}><option value="">حسب المشروع</option>{personOptions}</select></label>
 <label>الموعد<input type="date" value={editing.due} onChange={e=>field({due:e.target.value})}/></label>
 <label>معيار القبول<textarea required maxLength={1500} value={editing.accept} onChange={e=>field({accept:e.target.value})}/></label>
 <label>الدليل المطلوب<input required maxLength={1000} value={editing.proof} onChange={e=>field({proof:e.target.value})}/></label>
 <label>مبرر الاستبعاد (عند عدم الانطباق)<textarea maxLength={750} value={editing.reason} onChange={e=>field({reason:e.target.value})}/></label></>}
 </details>{err}{can&&<button className="main" type="submit" disabled={busy}>حفظ التغييرات</button>}
 </form>:<div className="dbody">
 {panel==="advanced"?<>
 <div className="box"><strong>الإعدادات الافتراضية</strong><p>{name(account)} · {x.due||"لا يوجد موعد مسجل"}</p><p>{plan.scope.packs.map(k=>packs[k]).join("، ")||(kind&&packs[kind])}</p></div>
 {can&&<><label>المسؤول الافتراضي للبنود غير المسندة<select value={owner} onChange={e=>setOwner(e.target.value)}><option value="">غير مسند</option>{personOptions}</select></label>
 {owner!==account&&<button className="btn" disabled={busy} onClick={()=>void send("defaults")}>حفظ المسؤول</button>}
 {kind&&!saved&&<button className="btn" disabled={busy} onClick={()=>void send("save")}>حفظ القائمة المقترحة</button>}</>}
 {(!saved||!can||!("mode" in plan.scope))&&<button className="btn" disabled={busy} onClick={advanced}>تفاصيل النطاق والقوالب</button>}
 {can&&saved&&<button className="btn" disabled={busy} onClick={()=>open("templates")}>إضافة من القوالب المعتمدة</button>}
 {!!data.links.length&&<button className="btn" onClick={execution}>متابعة التنفيذ والأدلة</button>}
 <details><summary>سجل النشاط</summary>{!x.history.length&&<p>لا توجد تغييرات مسجلة.</p>}{x.history.map((h,i)=><p key={i}>{operations[h.action]||h.action} · {h.actor_name} · {new Date(h.occurred_at).toLocaleString("ar-SA-u-ca-gregory")}</p>)}</details>
 {can&&!data.links.some(l=>l.security_current)&&<button className="warn" onClick={()=>open("skip")}>تسجيل عدم انطباق المراجعة</button>}
 </>:panel==="templates"?<>
 <p>اختر القالب لإضافته إلى قائمة المشروع.</p>{!data.library.length&&<p>لا توجد قوالب معتمدة.</p>}
 {data.library.map(t=><button key={t.id} disabled={busy||rows.some(r=>r.id==="ML"+t.id||r.title===t.title)} className="box" onClick={()=>void send("save",[...rows,{id:"ML"+t.id,title:t.title,why:t.why||"قالب معتمد",ref:t.code+" v"+t.version,stage:stages[["planning","contracting","design","implementation","go_live","operation"].indexOf(t.stage)]||stages[4],accept:t.accept,proof:t.proof,reason:"",owner:"",due:""}])}>{t.title}</button>)}</>:panel==="remaining"?<>
 <p>أكمل البنود المتبقية قبل الإرسال. افتح البند لتحديث حالته أو توثيق سبب استبعاده.</p>{active.filter(r=>r.progress!==2).map(r=><button key={r.id} className="btn" onClick={()=>open("item",r)}>{r.title}</button>)}{!active.length&&<p>يلزم وجود بند منطبق واحد على الأقل.</p>}</>:<>
 {panel==="submit"&&<p>إرسال قائمة «{data.title}» إلى مدير الأمن السيبراني؟ سيتوقف التعديل حتى صدور القرار.</p>}
 {panel==="approve"&&<p>اعتماد {active.length} من المتطلبات لمشروع «{data.title}» وفتح متابعة التنفيذ والتحقق من الأدلة؟</p>}
 {panel==="skip"&&<p>ستبقى البنود محفوظة. يمكنك إعادة إظهار التبويب من النظرة العامة.</p>}
 {["send_back","skip"].includes(panel)&&<label>المبرر<textarea required maxLength={1000} value={reason} onChange={e=>note(e.target.value)}/></label>}
 <button className="main" disabled={busy||(["send_back","skip"].includes(panel)&&!reason.trim())} onClick={()=>void send(panel)}>تأكيد {operations[panel]}</button>
 </>}{err}</div>}
 </Modal>}</div>
}

export function Tasks({id,x,editable,refresh}:{id:number;x:Extras;editable:boolean;refresh:()=>Promise<void>}){
 const [value,set]=useState(""),[error,fail]=useState(""),[busy,lock]=useState(false);
 async function act(cmd:string,body:Record<string,unknown>){
  lock(true);fail("");try{await request(id,cmd,body);if(cmd==="task_add")set("");await refresh()}catch(e){fail(describe(e))}finally{lock(false)}
 }
 return <div className="madar-check"><section className="panel pad col"><h2>مهام المشروع</h2>
 {editable&&<form className="line" onSubmit={e=>{e.preventDefault();void act("task_add",{title:value.trim()})}}><input className="task-input" required maxLength={200} value={value} onChange={e=>set(e.target.value)} placeholder="مهمة جديدة" aria-label="مهمة جديدة"/><button className="btn" disabled={busy||!value.trim()}>إضافة مهمة</button></form>}
 {error&&<p role="alert">{error}</p>}{!x.tasks.length&&<p>لا توجد مهام بعد.</p>}
 {x.tasks.map(t=><label className="line" key={t.id}><input type="checkbox" checked={t.done} disabled={!editable||busy} onChange={()=>void act("task_set",{id:t.id,done:!t.done})}/>{t.title}</label>)}
 </section></div>
}

