import {useEffect,useState,useRef,type ReactNode,type FormEvent} from "react";
import {supabase} from "@/lib/supabase";
import {request,describe} from "../_requirements/service";
import {Files,type Extras} from "../_requirements/Simple";
import {packs} from "../_requirements/rules";
import {Icon} from "./panels";
import {phases,shift,proposedEnd,type Project} from "./model";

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
const titles={quick:"تحديث سريع",new:"مشروع سيبراني جديد",edit:"تعديل بيانات المشروع",dates:"تحديد فترة المشروع",budget:"ميزانية المشروع",progress:"تحديث الإنجاز",risk:"إضافة معوق أو خطر",task:"إضافة مهمة",stage:"تحديث المرحلة"};
export type Editor={op:keyof typeof titles;p?:Project;days?:number};
type Person={user_id:string;display_name:string|null};
export function Form({value,close,rows,saved}:{value:Editor;close:()=>void;rows:Project[];saved:(id?:number)=>Promise<void>}){
 const {op,p,days=0}=value;
 const [error,fail]=useState(""),[busy,set]=useState(false),[people,peopleSet]=useState<Person[]>([]),[selected,choose]=useState(p?.id||0);
 const lock=useRef(false);
 const [ready,loaded]=useState(false);
 useEffect(()=>{let live=true;if(["new","edit","quick","task","risk"].includes(op))request<Person[]>(0,"people").then(x=>{if(live){peopleSet(x);loaded(true)}}).catch(e=>{if(live)fail(describe(e))});return()=>{live=false}},[op]);
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(lock.current)return;lock.current=true;set(true);fail("");
  const d=Object.fromEntries(new FormData(e.currentTarget).entries()) as Record<string,string>;
  try{
   if(op==="quick"&&p&&d.start===(p.start||"")&&d.end===(p.end||"")){delete d.start;delete d.end}
   if((d.start&&!d.end)||(!d.start&&d.end))throw Error("أدخل تاريخي البداية والنهاية معًا.");
   if(d.start&&d.end<d.start)throw Error("تاريخ النهاية يسبق البداية.");
   if(op==="budget"&&(+d.paid>+d.committed||+d.committed>+d.budget))throw Error("المصروف لا يتجاوز الملتزم به، والملتزم به لا يتجاوز الميزانية.");
   if((op==="progress"||op==="quick")&&((+d.percent===100)!==(d.status==="completed")||(d.status==="planned"&&+d.percent>0)))throw Error("اختر «مكتمل» عند 100٪، و«قيد التنفيذ» أو «متوقف» عند الإنجاز الجزئي.");
   if(d.title!==undefined&&!d.title.trim()||d.action!==undefined&&!d.action.trim())throw Error("أكمل الحقول المطلوبة.");
   let created:number|undefined;
   if(["new","edit","quick"].includes(op)){
    if((d.name!==undefined&&!d.name.trim())||(d.team==="other"&&(!d.other?.trim()||/مكتب.*بيانات|^dmo$/i.test(d.other.trim()))))throw Error("تحقق من اسم المشروع والجهة المالكة.");
    if(p&&d.owner===p.ownerId)delete d.owner;
   }
   if(op==="new"){created=(await space<{id:number}>(null,"new",d)).id}
   else{
    const target=p??rows.find(x=>x.id===selected);if(!target)throw Error("اختر المشروع.");
    await space(target,op,d);
   }
   await saved(created);
  }catch(e){fail(describe(e));lock.current=false;set(false)}
 }
 const [stage,setStage]=useState(p?.stage??-1);
 const [dep,depSet]=useState(p?.team||"");
 const project=p??rows.find(r=>r.id===selected);
 const initial=(s?:string|null)=>s?shift(s,days):"";
 const [start,setStart]=useState(initial(p?.start)),[end,setEnd]=useState(initial(p?.end));
 const [manual,override]=useState(!!p?.end);
 const [percent,progress]=useState(String(p?.percent??0)),[state,changeState]=useState(p?.status??"planned");
 const [who,setWho]=useState<string>();
 const assignment=["task","risk"].includes(op);
 const person=who??(people.some(x=>x.user_id===project?.ownerId)?project?.ownerId:"")??"";
 const peopleNeeded=assignment||["new","quick","edit"].includes(op);
 return <Dialog busy={busy} title={titles[op]} close={close}><form className="fields" onSubmit={submit}>
 {p?<strong>{p.name}</strong>:op!=="new"?<label>المشروع<select required value={selected||""} onChange={e=>{choose(+e.target.value);setWho(undefined)}}><option value="">اختر مشروعًا</option>{rows.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>:null}
 {(op==="new"||op==="edit")&&<><label>اسم المشروع<input name="name" maxLength={150} required defaultValue={p?.name}/></label>
 {op==="new"&&<label>نوع المشروع<select name="kind" required defaultValue=""><option value="">اختر النوع</option>{Object.entries(packs).map(([k,title])=><option key={k} value={k}>{title}</option>)}</select></label>}</>}
 {peopleNeeded&&<label>{op==="task"?"مسؤول المهمة":assignment?"مسؤول الإجراء":"مسؤول المشروع"}<select name={assignment?"assignee":"owner"} required={op==="new"||(!assignment&&!!project?.ownerId&&people.some(x=>x.user_id===project.ownerId))} value={person} disabled={!ready} onChange={e=>setWho(e.target.value)}>
 <option value="">{!ready?"تحميل الحسابات…":!assignment&&project?.ownerId?"الإبقاء على المسؤول الحالي":"اختر المسؤول"}</option>{people.map(x=><option key={x.user_id} value={x.user_id}>{x.display_name||"حساب دون اسم"}</option>)}</select>
 {!assignment&&<small>تظهر لمالك الضابط المشاريع التي تتضمن متطلبًا أمنيًا نشطًا مسندًا إليه. إسناد مسؤولية المشروع وحده لا يغيّر صلاحيات الاطّلاع.</small>}</label>}
 {["new","edit","quick"].includes(op)&&<><div className="pair"><label>الجهة المالكة<select name="team" value={dep} onChange={e=>depSet(e.target.value)}><option value="">غير محددة</option><option value="cybersecurity">الأمن السيبراني</option><option value="it">تقنية المعلومات</option><option value="other">أخرى</option></select></label>

 <label>الأولوية<select name="priority" defaultValue={p?.priority||""}><option value="">بلا أولوية</option>{["P1","P2","P3"].map((s,i)=><option key={s} value={s}>{s} · السنة {i+1}</option>)}</select></label></div>
 {dep==="other"&&<label>اسم الجهة<input name="other" maxLength={120} required defaultValue={p?.other||""}/></label>}
 {op!=="quick"&&<label>وصف مختصر (اختياري)<textarea name="description" defaultValue={p?.description||""} maxLength={1500}/></label>}</>}
 {["new","dates","quick"].includes(op)&&<><div className="pair">
 <label>تاريخ البداية<input name="start" required={op!=="quick"} type="date" min="1900-01-01" max="2199-12-31" value={start} onChange={e=>{setStart(e.target.value);if(!manual)setEnd(proposedEnd(e.target.value,p))}}/></label>
 <label>تاريخ النهاية<input name="end" required={op!=="quick"} type="date" min="1900-01-01" max="2199-12-31" value={end} onChange={e=>{override(true);setEnd(e.target.value)}}/></label></div>
 {p?.duration&&start&&proposedEnd(start,p)&&<small>{!manual?"النهاية مقترحة حسب المدة التقديرية ويمكن تعديلها.":<button className="link" type="button" onClick={()=>{override(false);setEnd(proposedEnd(start,p))}}>استخدام النهاية المقترحة · {proposedEnd(start,p)}</button>}</small>}</>}
 {op==="budget"&&(["budget","committed","paid"] as const).map((k,i)=><label key={k}>{["الميزانية المعتمدة","الملتزم به شامل المصروف","المصروف"][i]} بالريال<input name={k} required type="number" min="0" max="100000000000" step="0.01" defaultValue={p?.[k]??""}/></label>)}
 {(op==="progress"||op==="quick")&&<div className="pair"><label>حالة التنفيذ<select name="status" value={state} onChange={e=>{const s=e.target.value;changeState(s);if(s==="completed")progress("100");else if(s==="planned"||percent==="100")progress("0")}}><option value="planned">مخطط</option><option value="in_progress">قيد التنفيذ</option><option value="on_hold">متوقف</option><option value="completed">مكتمل</option></select></label><label>نسبة الإنجاز<input required type="number" min="0" max="100" name="percent" value={percent} onChange={e=>{const v=e.target.value;progress(v);if(+v===100)changeState("completed");else if(state==="completed"||(+v>0&&state==="planned"))changeState("in_progress")}}/></label></div>}
 {(op==="quick"||op==="progress")&&state==="completed"&&p?.stage===0&&<p role="status">المشروع ما زال في مرحلة التخطيط. راجع مرحلته قبل حفظ الإكمال.</p>}
 {op==="stage"&&<><label>المرحلة الحالية<select name="stage" required value={stage<0?"":stage} onChange={e=>setStage(e.target.value===""?-1:+e.target.value)}><option value="">اختر المرحلة</option>{phases.map((s,i)=><option key={s} value={i}>{s}</option>)}</select></label><small>{stage===6&&p?.percent!==100?"تنبيه، لم يصل الإنجاز إلى 100٪. الإغلاق لا يغيّر نسبة الإنجاز.":"تحديث المرحلة مستقل عن نسبة الإنجاز وقرارات المراجعة الأمنية."}</small></>}
 {op==="risk"&&<><label>المعوق أو الخطر<input name="title" maxLength={200} required/></label><label>الإجراء المطلوب<textarea name="action" maxLength={450} required/></label><label>الأولوية<select name="severity" defaultValue="1"><option value="0">عالية</option><option value="1">متوسطة</option><option value="2">منخفضة</option></select></label></>}
 {op==="task"&&<><label>عنوان المهمة<input name="title" maxLength={200} required/></label></>}
 {assignment&&<label>الموعد (اختياري)<input type="date" name="due"/></label>}
 {error&&<p role="alert">{error}</p>}<div className="row"><button className="primary" disabled={busy||peopleNeeded&&!ready}>{busy?"جارٍ الحفظ…":op==="new"?"إنشاء المشروع":"حفظ"}</button><button type="button" disabled={busy} onClick={close}>إلغاء</button></div>
 </form></Dialog>
}
