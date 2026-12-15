"use client";
import {useState,useRef,useEffect} from "react";
import Link from "next/link";
import {request,describe} from "./service";
import "./requirements.css";

export function ProjectActions({project:p,edit,reload}:{project:{id:number;name_ar:string;project_code:string;archived_at?:string|null;locked?:boolean};edit:()=>void;reload:(message:string)=>Promise<void>}){
 const modal=useRef<HTMLDialogElement>(null);
 const [action,set]=useState(""),[error,show]=useState(""),[value,update]=useState(""),[busy,lock]=useState(false);
 const archived=!!p.archived_at;
 function choose(next:string){set(next);show("");update("")}
 async function confirm(){
  if(busy)return;
  lock(true);
  try{
   await request(p.id,action,{code:p.project_code,name:p.name_ar,archived,confirm:value.trim(),reason:value.trim()});
   modal.current?.close();await reload(action==="delete"?"حُذف المشروع.":action==="archive"?"أُرشف المشروع. لاستعادته اختر «المؤرشفة» من نطاق المحفظة.":"تمت استعادة المشروع.");
  }catch(e){show(describe(e))}finally{lock(false)}
 }
 return <div className="mp">
  <button type="button" className="mp-outline" title="إجراءات المشروع" aria-label={"إجراءات "+p.name_ar} onClick={()=>{choose("");modal.current?.showModal()}}>•••</button>
  <dialog ref={modal} className="mp-menu" onCancel={e=>{if(busy)e.preventDefault()}}>
   <div className="mp-between"><h3>إجراءات المشروع</h3><button type="button" disabled={busy} onClick={()=>modal.current?.close()}>إغلاق ×</button></div>
   <p>{p.name_ar} · <bdi>{p.project_code}</bdi></p>
   {error&&<p className="mp-red" role="alert">{error}</p>}
   {!action?<><button className="mp-outline" onClick={()=>{modal.current?.close();edit()}}>تعديل المشروع</button>
    <button className="mp-outline" onClick={()=>choose(archived?"restore":"archive")}>{archived?"استعادة المشروع":"أرشفة المشروع"}</button>
    {p.locked?<small>الحذف غير متاح لوجود سجلات مرتبطة. يمكنك أرشفة المشروع.</small>:<button className="mp-red mp-outline" onClick={()=>choose("delete")}>حذف المشروع</button>}</>:
   <form onSubmit={e=>{e.preventDefault();void confirm()}}>
    {action==="delete"?<label>الحذف نهائي. اكتب رمز المشروع <bdi>{p.project_code}</bdi> للتأكيد.
     <input dir="ltr" autoComplete="off" required value={value} onChange={e=>update(e.target.value)}/></label>:
     action==="archive"?<label>سبب الأرشفة<textarea maxLength={500} required value={value} onChange={e=>update(e.target.value)}/></label>:<p>هل تريد إعادة المشروع إلى المحفظة النشطة؟</p>}
    <button className={action==="delete"?"mp-remove":"mp-main"} disabled={busy||(action==="delete"?value.trim()!==p.project_code:action==="archive"&&!value.trim())}>
     {busy?"جارٍ الحفظ…":action==="delete"?"تأكيد الحذف النهائي":action==="archive"?"تأكيد الأرشفة":"تأكيد الاستعادة"}</button>
    <button type="button" disabled={busy} onClick={()=>choose("")}>رجوع</button>
   </form>}
  </dialog>
 </div>
}

export function StaffList(){
 const [projects,set]=useState<{id:number;name:string;code:string;phase:string;archived:boolean}[]>();
 const [error,fail]=useState(""),[term,search]=useState("");
 useEffect(()=>{let valid=true;request<NonNullable<typeof projects>>(0,"list").then(r=>{if(valid)set(r)}).catch(e=>{if(valid)fail(describe(e))});return()=>{valid=false}},[]);
 const list=projects?.filter(r=>(r.name+r.code).toLowerCase().includes(term.trim().toLowerCase()));
 return <main className="mp roadmap-page" dir="rtl"><section className="mp-card"><h1>متطلبات المشاريع الأمنية</h1>
 <input type="search" value={term} placeholder="البحث باسم المشروع أو رمزه" aria-label="بحث المشاريع" onChange={e=>search(e.target.value)}/>
 {error?<p role="alert">{error}</p>:!list?<p>جارٍ التحميل…</p>:!list.length?<p>لا توجد مشاريع متاحة ضمن النطاق.</p>:list.map(r=>
  <Link className="mp-line" key={r.id} href={"/roadmap?requirements="+r.id}><strong>{r.name}</strong><bdi>{r.code}</bdi>
  <span>{r.archived?"مؤرشف":r.phase==="skipped"?"لا تنطبق":r.phase==="submitted"?"بانتظار الاعتماد":r.phase==="approved"?"متابعة التنفيذ":r.phase?"مسودة":"عرض المتطلبات"} ←</span></Link>)}</section></main>
}
