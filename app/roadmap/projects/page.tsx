"use client";
import {useState,useRef,useEffect,useCallback} from "react";
import Link from "next/link";
import CyberSpaceSwitch from "@/components/CyberSpaceSwitch";
import { cyberSpacesPath } from "@/lib/workspaces";
import Image from "next/image";
import {requireProfile,type AuthProfile} from "@/lib/auth";
import {supabase} from "@/lib/supabase";
import {roleLabels} from "@/lib/role-labels";
import {formatRiyadhDate,riyadhIsoDate} from "@/lib/dates";
import {describe,request} from "../_requirements/service";
import {ProjectActions} from "../_requirements/ProjectActions";
import {states,teams,teamName,phases,status,execution,matchesStatus,taskStates,scheduled,review,num,totals,csv,type Project,type Task} from "./model";
import {Dialog,Documents,Form,space,type Editor} from "./forms";
import {Icon,ExecutiveReport,Stats,Summary,Card,Chip,Progress,Table,Tabs,Roadmap,Gantt,Tasks,Empty} from "./panels";
import "./space.css";

const pages=["الرئيسية","محفظة المشاريع","خارطة الطريق","الجدول الزمني","المهام","الميزانية","المعوقات والمخاطر","التقارير","الأرشيف"];
const glyphs=["home","folder","route","time","tasks","wallet","risk","report","archive"];
const tabs=["نظرة عامة","المراحل","المهام","الميزانية","المراجعة الأمنية","المستندات"];
const values=["الميزانية المعتمدة","الملتزم به شامل المصروف","المصروف","المتاح للتعاقد"];
const exportRows=(rows:Project[],finance=false)=>{
 const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv(rows,finance)],{type:"text/csv;charset=utf-8"}));
 a.download=(finance?"Madar-Budget-":"Madar-Cyber-Projects-")+riyadhIsoDate()+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
};
export default function CyberProjects(){
 const [profile,account]=useState<AuthProfile>(),[db,set]=useState<Project[]>([]),[error,fail]=useState(""),[loading,wait]=useState(true);
 const [page,nav]=useState(0),[mobile,menu]=useState(false),[view,show]=useState(1),[group,team]=useState(""),[filter,choose]=useState(-1),[q,search]=useState("");
 const [selected,select]=useState<number>(),[tab,switchTab]=useState(0),[editor,edit]=useState<Editor>(),[busy,lock]=useState(false);
 const [mine,onlyMine]=useState(false);
 const sessionKey=useRef("");
 const epoch=useRef(0),saving=useRef(false),find=useRef<HTMLInputElement>(null);
 const load=useCallback(async(signal?:AbortSignal)=>{
  const n=++epoch.current;wait(true);fail("");
  try{
   const {profile,user}=await requireProfile(["admin","cyber_director","cybersecurity_team","control_owner"]);
   const result=await space<Project[]>(null,"list");
   if(!signal?.aborted&&n===epoch.current){if(signal){
    sessionKey.current="madar-portfolio:"+user.id+":"+profile.role;
    try{
     const last=JSON.parse(sessionStorage.getItem(sessionKey.current)||"null");
     sessionStorage.removeItem(sessionKey.current);
     if(last&&last.until>Date.now()&&Number.isInteger(last.page)&&pages[last.page]){
      nav(last.page);show(last.view);team(last.group);choose(last.filter);search(last.q);onlyMine(!!last.mine);
      requestAnimationFrame(()=>window.scrollTo(0,last.y));
     }
    }catch{/* Storage is optional. */}
   }
   account(profile);set(result)}
  }catch(e){if(!signal?.aborted&&n===epoch.current){set([]);account(undefined);fail(describe(e))}}
  finally{if(!signal?.aborted&&n===epoch.current)wait(false)}
 },[]);
 useEffect(()=>{const controller=new AbortController();queueMicrotask(()=>{if(!controller.signal.aborted)void load(controller.signal)});return()=>controller.abort()},[load]);
 const limited=profile?.role==="control_owner"||profile?.role==="cybersecurity_team",admin=profile?.role==="admin";
 function remember(){
  try{sessionStorage.setItem(sessionKey.current,JSON.stringify({page,view,group,filter,q,mine,y:window.scrollY,until:Date.now()+900000}))}catch{/* Private browsing. */}
 }
 async function signOut(){
  lock(true);
  try{const {error}=await supabase.auth.signOut();if(error)throw error;window.location.replace("/")}
  catch{menu(false);fail("تعذر تسجيل الخروج. حاول مرة أخرى.");lock(false)}
 }
 const rows=db.filter(p=>!p.archived),current=db.find(p=>p.id===selected);
 const go=useCallback((index:number,scope="",state=-1)=>{
  nav(index);team(scope);choose(state);show(1);onlyMine(false);search("");menu(false);select(undefined);fail("");window.scrollTo(0,0);
 },[]);
 useEffect(()=>{
  function key(e:KeyboardEvent){
   if(e.key==="Escape")menu(false);
   if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==="k"&&!document.querySelector("dialog[open]")){
    e.preventDefault();go(1);requestAnimationFrame(()=>find.current?.focus());
   }
  }
  window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key)
 },[go]);
 function open(p:Project,i=0){select(p.id);switchTab(i);fail("")}
 async function change(p:Project,op:string,data:Record<string,unknown>){
  if(saving.current||loading||!admin||p.archived)return;saving.current=true;lock(true);fail("");
  try{await space(p,op,data);await load()}catch(e){fail(describe(e))}finally{saving.current=false;lock(false)}
 }
 const move=(p:Project,t:Task,state:number)=>void change(p,"move",{id:t.id,state,taskVersion:t.version});
 function dates(p:Project,days:number){edit({p,op:"dates",days})}
 if(!profile)return <main className="cp-space cp-loading" dir="rtl">{error?<div role="alert">{error}<button className="link" onClick={()=>void load()}>إعادة المحاولة</button><Link href="/cybersecurity">العودة إلى مدار</Link></div>:"جارٍ تحميل المشاريع السيبرانية…"}</main>;
 const list=db.filter(p=>p.archived===(page===8)&&(!group||(p.team||"none")===group)&&(!limited||!mine||p.mine)&&(limited||matchesStatus(p,filter))&&[p.name,p.code,p.owner].join(" ").toLowerCase().includes(q.toLowerCase().trim()));
 const risks=limited?[]:rows.flatMap(p=>p.risks.map(r=>({p,r}))).sort((a,b)=>Number(a.r.closed)-Number(b.r.closed)||a.r.severity-b.r.severity);
 const count=risks.filter(x=>!x.r.closed).length,submitted=rows.filter(p=>p.phase==="submitted");
 const money=limited?null:totals(list);
 const teamMember=profile.role==="cybersecurity_team";
 const portfolioLabel=teamMember?"مشاريع الفريق":"مشاريعي";
 const title=limited?(page===8?"الأرشيف":portfolioLabel):page===0?"نظرة عامة":pages[page];
 const add=(op:Editor["op"],label:string,p?:Project)=>admin&&!p?.archived&&<button className="primary" disabled={loading||busy} onClick={()=>edit({op,p})}><Icon k={["task","new","risk"].includes(op)?"plus":"edit"}/>{label}</button>;
 const editable=admin&&!current?.archived&&!loading&&!busy;
 const notices=error&&<p role="alert">{error}</p>;
 function riskList(p?:Project){
  const l=p?p.risks.map(r=>({p,r})):risks;
  return l.length?<section className="panel">{l.map(({p:item,r})=><div className="entry split wrap" key={r.id}>
   {!p&&<button className="plain" onClick={()=>open(item)}>{item.name}</button>}
   <div><strong>{r.title}</strong><p>{r.action}</p><small>{r.owner||"بلا مسؤول"} · {r.due||"بلا موعد"} · </small><small>{r.closed?"مغلق":"مفتوح"} · أولوية {["عالية","متوسطة","منخفضة"][r.severity]}</small></div>
   {admin&&!item.archived&&<button disabled={busy||loading} className="outline" onClick={()=>change(item,"toggle",{id:r.id,closed:r.closed})}>{r.closed?"إعادة الفتح":"إغلاق المعوق"}</button>}
  </div>)}</section>:<Empty>لا توجد معوقات مسجلة</Empty>
 }
 const picker=<div className="split wrap toolbar"><div className="row wrap">
 <label className="query"><Icon k="search"/><input ref={find} type="search" placeholder="ابحث بالاسم أو الرمز" aria-label="البحث في المشاريع" value={q} onChange={e=>search(e.target.value)}/></label>
 {teamMember&&<Tabs names={["كل الفريق","المسندة إليّ"]} index={mine?1:0} change={i=>onlyMine(!!i)}/>}
 {!limited&&<><select aria-label="حالة المشروع" value={filter} onChange={e=>choose(+e.target.value)}><option value="-1">كل الحالات</option>{states.map((s,i)=><option value={i} key={s}>{s}</option>)}</select>
 <select aria-label="الجهة المالكة" value={group} onChange={e=>team(e.target.value)}><option value="">كل الجهات</option>{Object.entries(teams).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></>}
 <small>{list.length} مشروعًا</small></div>{!limited&&page===1&&<Tabs names={["بطاقات","جدول","لوحة","زمني"]} index={view} change={show}/>}</div>;
 return <div className={"cp-space"+(mobile?" menu-open":"")} dir="rtl">
 <button id="mask" aria-label="إغلاق القائمة" onClick={()=>menu(false)}/>
 <aside><Link href={cyberSpacesPath} className="logo"><Image src="/projects-orbit.svg" width={48} height={41} unoptimized alt=""/>مدار</Link>
 <button className="space" onClick={()=>go(limited?1:0)}><Icon k="grid"/>المشاريع السيبرانية</button>
 <nav aria-label="التنقل في المشاريع">{pages.map((s,i)=>i===3||limited&&![1,8].includes(i)?null:<div key={i}>{i===(limited?1:0)&&<small>إدارة المشاريع</small>}{i===4&&<small>متابعة التنفيذ</small>}{i===7&&<small>التقارير والسجلات</small>}
 <button className={(limited&&page===0?1:page===3?2:page)===i?"selected":""} onClick={()=>go(i)}><Icon k={glyphs[i]}/>{limited&&i===1?portfolioLabel:i===2?"الخطة والجدول الزمني":s}{i===6&&count>0&&<span className="count">{count}</span>}</button></div>)}</nav>
 <div className="sky"><svg viewBox="0 0 230 135"><g fill="none" transform="rotate(-28 120 85)" stroke="#41619c" strokeWidth=".8">{[0,1,2,3].map(i=><ellipse key={i} cx="110" cy="80" rx={96+i*17} ry={35+i*10}/>)}
 <circle cx="110" cy="35" r="4" fill="#efbf69"/><circle cx="203" cy="104" r="3" fill="#679bff"/></g></svg></div>
 <footer><Link href={cyberSpacesPath}><Icon k="grid"/>تبديل مساحة العمل</Link><button disabled={loading||busy} onClick={signOut}>تسجيل الخروج</button></footer></aside>
 <div id="shell">
 <header><div className="row"><button className="icon mob" aria-label="القائمة" onClick={()=>menu(true)}><Icon k="menu"/></button><span className="crumb">المشاريع السيبرانية</span><span className="crumb"><Icon k="left"/></span><b>{title}</b></div>
 <div className="row tools"><CyberSpaceSwitch projects /><button className="finder" aria-label="بحث في المشاريع" onClick={()=>{go(1);requestAnimationFrame(()=>find.current?.focus())}}><Icon k="search"/><span>بحث في المشاريع</span><kbd dir="ltr">⌘ K</kbd></button>
 <button className="icon" aria-label="تحديث البيانات" onClick={()=>void load()} disabled={loading||busy}><Icon k="reset"/></button>
 <div className="avatar">{(profile.display_name||"مدار").split(" ").slice(0,2).map(s=>s[0]).join(" ")}</div><div className="who">{profile.display_name}<small>{roleLabels[profile.role]}</small></div></div></header>
 <main><div className="split heading wrap"><div><h1>{title}</h1><p>{limited?"المشاريع المتاحة حسب صلاحيات الحساب":["ملخص محفظة المشاريع السيبرانية","متابعة المشاريع وتحديث بياناتها","التوزيع حسب سنوات الخطة المعتمدة","الجدولة حسب تواريخ المشاريع المسجلة","متابعة مهام التنفيذ","جميع المبالغ بالريال السعودي","الإجراءات المطلوبة ومتابعة الإغلاق","التقرير التنفيذي للمحفظة","المشاريع المؤرشفة"][page]}</p></div>
 <div className="row wrap">{!limited&&page===0&&<span className="outline row"><Icon k="cal"/>{formatRiyadhDate(riyadhIsoDate())}</span>}
 {[0,1,2,3].includes(page)&&add("new","مشروع جديد")}
 {page===4&&rows.length>0&&add("task","مهمة جديدة")}{page===6&&rows.length>0&&add("risk","إضافة معوق")}
 {page===7&&<button className="outline" onClick={()=>window.print()}>طباعة التقرير</button>}
 {!limited&&[1,5,7].includes(page)&&<button className="outline" disabled={!list.length} onClick={()=>exportRows(list,page===5)}><Icon k="download"/>{page===5?"تصدير الميزانية":"تصدير النتائج"}</button>}</div></div>
 {loading&&<p role="status">جارٍ التحديث…</p>}{!current&&notices}
 {limited?<>{picker}<div className="cards">{list.map(p=>p.summaryOnly?<article className="panel card" key={p.id}><bdi>{p.code}</bdi><strong>{p.name}</strong><small>مسؤول المشروع · الإنجاز {p.percent}% · {p.end||"بلا موعد"}</small><small>لا توجد متطلبات مسندة إليك للمراجعة</small></article>:<Link onClick={remember} className="panel card" key={p.id} href={"/roadmap?from=projects&requirements="+p.id}><bdi>{p.code}</bdi><strong>{p.name}</strong><span className="link">{review(p)} ←</span></Link>)}</div>{!list.length&&<Empty>لا توجد مشاريع متاحة في هذا النطاق</Empty>}</>:
 <>
 {page===0&&<>
 <Stats rows={rows} filter={i=>go(1,"",i)}/>
 {page===0&&submitted.length>0&&<div className="panel pad toolbar"><h2>بانتظار المراجعة الأمنية</h2>{submitted.map(p=><button key={p.id} className="link" onClick={()=>open(p,4)}>{p.name} ←</button>)}</div>}
 <Summary rows={rows} open={open} go={go} group={g=>go(1,g)}/>
 </>}
 {page===7&&<>{picker}<ExecutiveReport rows={list} open={open}/></>}
 {(page===1||page===8)&&<>{picker}{!list.length?<Empty>لا توجد مشاريع مطابقة</Empty>:page===8||view===1?<Table rows={list} open={open} quick={editable&&page===1?p=>edit({op:"quick",p}):undefined}/>:view===0?<div className="cards">{list.map(p=><Card key={p.id} p={p} open={open}/>)}</div>:view===2?<div className="board">{execution.map(i=>{const s=states[i],a=list.filter(p=>status(p)===i);return <div key={s}><h3>{s} · {a.length}</h3>{a.map(p=><Card key={p.id} p={p} open={open}/>)}</div>})}</div>:<Gantt rows={list} open={open} edit={admin} dates={dates}/>}</>}
 {(page===2||page===3)&&<div className="row toolbar"><Tabs names={["خارطة الطريق","الجدول الزمني"]} index={page-2} change={i=>go(2+i)}/></div>}
 {page===2&&<>{rows.some(p=>!p.year)&&<button className="outline toolbar" onClick={()=>go(1,"",7)}>تحديد أولوية المشاريع بلا سنة · {rows.filter(p=>!p.year).length}</button>}<Roadmap rows={rows} open={open}/></>}
 {page===3&&<Gantt rows={rows} open={open} edit={admin} dates={dates}/>}
 {page===4&&<Tasks rows={rows} open={open} move={move} edit={editable}/>}
 {page===5&&money&&<>{picker}<div className="cash">{[money.budget,money.committed,money.paid,money.available].map((v,i)=><div className="panel pad" key={i}>{values[i]}<strong>{num(v)}</strong></div>)}</div>
 <p className="toolbar">تغطي المجاميع {money.known} من {list.length} مشروعًا. تشير الشرطة إلى مبلغ غير مسجل.</p><Table rows={list} open={open} cost/></>}
 {page===6&&riskList()}
 </>}</main></div>
 {current&&!limited&&<Dialog wide title={current.name} close={()=>{select(undefined);fail("")}} busy={busy}>
 <div className="tabs">{tabs.map((s,i)=><button className={tab===i?"on":""} key={i} onClick={()=>switchTab(i)}>{s}</button>)}</div>
 <div className="fields">{notices}<div className="split wrap"><bdi>{current.code}</bdi><Chip p={current}/>
 {admin&&!current.archived&&<ProjectActions project={{id:current.id,name_ar:current.name,project_code:current.code,archived_at:null,locked:current.locked}} edit={()=>edit({p:current,op:"edit"})} reload={async()=>{select(undefined);await load()}}/>}
 {admin&&current.archived&&<button className="outline" disabled={busy} onClick={async()=>{lock(true);try{await request(current.id,"restore",{code:current.code,name:current.name,archived:true});select(undefined);await load()}catch(e){fail(describe(e))}finally{lock(false)}}}>استعادة المشروع</button>}</div>
 {tab===0&&<><section className="sub"><div className="split"><h3>تقدّم المشروع</h3>{add("progress","تحديث الإنجاز",current)}</div><Progress p={current}/><p>{current.description}</p>
 <div className="facts">{[["المسؤول",current.owner],["الجهة المالكة",teamName(current)],["تاريخ البداية",current.start],["تاريخ النهاية",current.end],["المدة المحسوبة",scheduled(current)?(1+(Date.parse(current.end!)-Date.parse(current.start!))/86400000)+" يوم":"—"],["الأولوية",current.priority],["المرحلة",phases[current.stage??-1]]].map(([s,v])=><div key={s}><small>{s}</small><bdi>{v||"—"}</bdi></div>)}</div></section>
 {current.archived?<p>سبب الأرشفة · {current.reason||"—"}</p>:<div className="row wrap">{add("dates",scheduled(current)?"تعديل الفترة":"تحديد الفترة",current)}{add("edit","تعديل البيانات",current)}</div>}
 <div className="split wrap"><h3>المعوقات والمخاطر</h3>{add("risk","إضافة معوق",current)}</div>{riskList(current)}
 <Link onClick={remember} className="link" href={"/roadmap/"+current.id+"?from=projects"}>السجل التفصيلي والروابط ←</Link></>}
 {tab===1&&<>{phases.map((s,i)=><div className={"phase "+(current.stage===i?"on":"")} key={s}>{i+1} · {s} {current.stage===i&&" — المرحلة الحالية"}</div>)}{current.stage===null&&<small>لم تحدد مرحلة لهذا المشروع</small>}{add("stage","تحديث المرحلة",current)}</>}
 {tab===2&&<>{current.tasks.map(t=><div className="entry split wrap" key={t.id}><div>{t.title}<small>{t.owner} · {t.due||"بلا موعد"}</small></div><select disabled={!editable} aria-label={"حالة "+t.title} value={t.state} onChange={e=>move(current,t,+e.target.value)}>{taskStates.map((s,i)=><option key={s} value={i}>{s}</option>)}</select></div>)}{!current.tasks.length&&<Empty>لا توجد مهام مسجلة</Empty>}{add("task","إضافة مهمة",current)}</>}
 {tab===3&&<>{[current.budget,current.committed,current.paid,totals([current]).available].map((v,i)=><div className="amount" key={i}>{values[i]}<bdi>{num(v)} ر.س</bdi></div>)}{current.budget===null&&<small>لم تُسجّل الميزانية بعد</small>}{add("budget","تحديث الميزانية",current)}</>}
 {tab===4&&<><h3>{review(current)}</h3><p>افتح قائمة المراجعة لمتابعة البنود والأدلة والقرارات حسب صلاحياتك.</p><Link onClick={remember} className="link" href={"/roadmap/"+current.id+"?tab=security&from=projects"}>فتح المراجعة الأمنية ←</Link></>}
 {tab===5&&<><h3>مرفقات المراجعة</h3><Documents key={current.id} id={current.id}/><Link onClick={remember} className="link" href={"/roadmap/"+current.id+"?tab=security&from=projects"}>متابعة الأدلة والمرفقات ←</Link></>}
 </div></Dialog>}
 {editor&&<Form value={editor} rows={rows} close={()=>edit(undefined)} saved={async id=>{edit(undefined);if(id){go(1);select(id);switchTab(0)}await load()}}/>}
 </div>
}
