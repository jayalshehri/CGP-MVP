import {useEffect,useState,useRef,type ReactNode,type FormEvent} from "react";
import {supabase} from "@/lib/supabase";
import {request,describe} from "../_requirements/service";
import {Files,type Extras} from "../_requirements/Simple";
import {packs} from "../_requirements/rules";
import {Icon} from "./panels";
import {phases,shift,type Project} from "./model";

export async function space<T>(p:Project|null,op:string,fields:Record<string,unknown>={}){
 const {data,error}=await supabase.rpc("cgp_space",{p_id:p?.id??0,p_op:op,p_data:{...fields,version:p?.version}});
 if(error){
  const messages:Record<string,string>={mp_denied:"ليس لديك صلاحية لهذا الإجراء.",mp_stale:"تغيرت البيانات. أغلق النافذة وحدّث القائمة ثم أعد المحاولة.",mp_input:"راجع الحقول والتواريخ.",mp_archived:"المشروع مؤرشف."};
  throw Error(messages[error.message]||"تعذر إتمام الطلب. تأكد من الاتصال والصلاحيات ثم أعد المحاولة.");
 }
 return data as T;
}
export function Dialog({title,close,children,wide=false,busy=false}:{title:string;close:()=>void;children:ReactNode;wide?:boolean;busy?:boolean}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const d=ref.current;d?.showModal();return()=>d?.close()},[]);
 return <dialog aria-label={title} id={wide?"dlg":"box"} ref={ref} onCancel={e=>{e.preventDefault();if(!busy)close()}}>
 <div className="dh split"><h2>{title}</h2><button className="icon" disabled={busy} aria-label="إغلاق النافذة" onClick={close}><Icon k="close"/></button></div>{children}</dialog>
}
export function Documents({id}:{id:number}){
 const [data,set]=useState<Extras>(),[error,fail]=useState("");
 useEffect(()=>{let live=true;request<Extras>(id,"extras").then(v=>{if(live)set(v)}).catch(e=>{if(live)fail(describe(e))});return()=>{live=false}},[id]);
 return <div className="madar-check">{error?<p role="alert">{error}</p>:!data?<p>جارٍ التحميل…</p>:data.files.length?<Files files={data.files}/>:<p>لم تُضف مرفقات للمراجعة بعد.</p>}</div>
}
const titles={new:"مشروع سيبراني جديد",edit:"تعديل بيانات المشروع",dates:"تحديد فترة المشروع",budget:"ميزانية المشروع",progress:"تحديث الإنجاز",risk:"إضافة معوق أو خطر",task:"إضافة مهمة",stage:"تحديث المرحلة"};
export type Editor={op:keyof typeof titles;p?:Project;days?:number};
type Person={user_id:string;display_name:string|null};
export function Form({value,close,rows,saved}:{value:Editor;close:()=>void;rows:Project[];saved:(id?:number)=>Promise<void>}){
 const {op,p,days=0}=value;
 const [error,fail]=useState(""),[busy,set]=useState(false),[people,peopleSet]=useState<Person[]>([]),[selected,choose]=useState(p?.id||0);
 const lock=useRef(false);
 useEffect(()=>{let live=true;if(op==="new")request<Person[]>(0,"people").then(x=>{if(live)peopleSet(x)}).catch(e=>{if(live)fail(describe(e))});return()=>{live=false}},[op]);
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(lock.current)return;lock.current=true;set(true);fail("");
  const d=Object.fromEntries(new FormData(e.currentTarget).entries()) as Record<string,string>;
  try{
   if(d.start&&d.end<d.start)throw Error("تاريخ النهاية يسبق البداية.");
   if(op==="budget"&&(+d.paid>+d.committed||+d.committed>+d.budget))throw Error("المصروف لا يتجاوز الملتزم به، والملتزم به لا يتجاوز الميزانية.");
   if(op==="progress"&&((+d.percent===100)!==(d.status==="completed")||(d.status==="planned"&&+d.percent>0)))throw Error("اختر «مكتمل» عند 100٪، و«قيد التنفيذ» أو «متوقف» عند الإنجاز الجزئي.");
   if(d.title!==undefined&&!d.title.trim()||d.action!==undefined&&!d.action.trim())throw Error("أكمل الحقول المطلوبة.");
   let created:number|undefined;
   if(op==="new"){created=(await request<{id:number}>(0,"new_project",d)).id}
   else if(op==="edit"&&p){
    if(!d.name.trim()||d.team==="other"&&(!d.other.trim()||/مكتب.*بيانات|^dmo$/i.test(d.other.trim())))throw Error("تحقق من اسم المشروع والجهة المالكة.");
    let query=supabase.from("cybersecurity_projects").update({name_ar:d.name.trim(),description_ar:d.description.trim()||null,executive_owner_code:d.team||null,executive_owner_other:d.team==="other"?d.other.trim():null,portfolio_priority:d.priority||null,updated_at:new Date().toISOString()}).eq("id",p.id).is("archived_at",null).or("executive_owner_code.is.null,executive_owner_code.neq.dmo");
    query=p.version?query.eq("updated_at",p.version):query.is("updated_at",null);
    const res=await query.select("id").single();if(res.error)throw Error("تعذّر حفظ التعديل. تحقق من البيانات وحدّث القائمة.");
   }else{
    const target=p??rows.find(x=>x.id===selected);if(!target)throw Error("اختر المشروع.");
    await space(target,op,d);
   }
   await saved(created);
  }catch(e){fail(describe(e));lock.current=false;set(false)}
 }
 const [dep,depSet]=useState(p?.team||"");
 return <Dialog busy={busy} title={titles[op]} close={close}><form className="fields" onSubmit={submit}>
 {p?<strong>{p.name}</strong>:op!=="new"?<label>المشروع<select required value={selected||""} onChange={e=>choose(+e.target.value)}><option value="">اختر مشروعًا</option>{rows.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>:null}
 {(op==="new"||op==="edit")&&<><label>اسم المشروع<input name="name" maxLength={150} required defaultValue={p?.name}/></label>
 {op==="new"?<><label>نوع المشروع<select name="kind" required defaultValue=""><option value="">اختر النوع</option>{Object.entries(packs).map(([k,title])=><option value={k} key={k}>{title}</option>)}</select></label>
 <label>المسؤول<select name="owner" required defaultValue=""><option value="">اختر المسؤول</option>{people.map(x=><option key={x.user_id} value={x.user_id}>{x.display_name||"حساب دون اسم"}</option>)}</select></label></>:<>
 <label>الجهة المالكة<select name="team" value={dep} onChange={e=>depSet(e.target.value)}><option value="">غير محددة</option><option value="cybersecurity">الأمن السيبراني</option><option value="it">تقنية المعلومات</option><option value="other">أخرى</option></select></label>
 {dep==="other"&&<label>اسم الجهة<input name="other" maxLength={120} required defaultValue={p?.other||""}/></label>}
 <label>الأولوية<select name="priority" defaultValue={p?.priority||""}><option value="">بلا أولوية</option>{["P1","P2","P3"].map((s,i)=><option key={s} value={s}>{s} · السنة {i+1}</option>)}</select></label></>}
 <label>وصف مختصر (اختياري)<textarea name="description" defaultValue={p?.description||""} maxLength={1500}/></label></>}
 {(op==="new"||op==="dates")&&<div className="pair"><label>تاريخ البداية<input name="start" required type="date" min="1900-01-01" max="2199-12-31" defaultValue={p?.start?shift(p.start,days):""}/></label><label>تاريخ النهاية<input name="end" required type="date" min="1900-01-01" max="2199-12-31" defaultValue={p?.end?shift(p.end,days):""}/></label></div>}
 {op==="budget"&&(["budget","committed","paid"] as const).map((k,i)=><label key={k}>{["الميزانية المعتمدة","الملتزم به شامل المصروف","المصروف"][i]} بالريال<input name={k} required type="number" min="0" max="100000000000" step="0.01" defaultValue={p?.[k]??""}/></label>)}
 {op==="progress"&&<><label>حالة التنفيذ<select name="status" defaultValue={p?.status}><option value="planned">مخطط</option><option value="in_progress">قيد التنفيذ</option><option value="on_hold">متوقف</option><option value="completed">مكتمل</option></select></label><label>نسبة الإنجاز<input required type="number" min="0" max="100" name="percent" defaultValue={p?.percent}/></label></>}
 {op==="stage"&&<><label>المرحلة الحالية<select name="stage" required defaultValue={p?.stage??""}><option value="">اختر المرحلة</option>{phases.map((s,i)=><option key={s} value={i}>{s}</option>)}</select></label><small>تحديث المرحلة مستقل عن نسبة الإنجاز وقرارات المراجعة الأمنية.</small></>}
 {op==="risk"&&<><label>المعوق أو الخطر<input name="title" maxLength={200} required/></label><label>الإجراء المطلوب<textarea name="action" maxLength={450} required/></label><label>الأولوية<select name="severity" defaultValue="1"><option value="0">عالية</option><option value="1">متوسطة</option><option value="2">منخفضة</option></select></label></>}
 {op==="task"&&<><label>عنوان المهمة<input name="title" maxLength={200} required/></label><label>اسم المسؤول (اختياري)<input name="owner" maxLength={100} defaultValue={p?.owner||""}/></label><label>الموعد (اختياري)<input type="date" name="due"/></label></>}
 {error&&<p role="alert">{error}</p>}<div className="row"><button className="primary" disabled={busy}>{busy?"جارٍ الحفظ…":op==="new"?"إنشاء المشروع":"حفظ"}</button><button type="button" disabled={busy} onClick={close}>إلغاء</button></div>
 </form></Dialog>
}
