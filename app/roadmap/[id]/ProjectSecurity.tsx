"use client";
import { AssuranceSection, ProjectApplied } from "@/components/Assurance";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { formatRiyadhDate, formatRiyadhDateTime } from "@/lib/dates";
import {
  dueStage, emptyAnswers, executionLabels, extractCandidates, fields, fieldKeys, fieldValue, finalOutcome, missingQuestions,
  outcomeLabels, projectCompletion, scopeDiff, questionKeys, questionText, scopedAnswers, describedStage, recordedStage, type Answers, type Assessment, type Field, type Item, type Outcome,
  type ProjectFacts, type Proposal, type Template,
} from "@/lib/project-security";
import { ApplicabilityRegister, RegulatoryRef, RegulatoryQuestions } from "./RegulatoryReview";
import { ruleOutcome, declarationLabels, type Declarations } from "@/lib/project-security";
import s from "./project-security.module.css";

export type Person={user_id:string;display_name:string|null};
type Catalog={id:number;title_ar:string;requirement_code:string};
export type Evidence={id:number;project_requirement_id:number;evidence_name:string;file_name:string;file_path:string;status:string;
  is_current:boolean;version_number:number;uploaded_by:string;review_notes:string|null};
type Screen="scope"|"review"|"follow"|"templates"|"register";
type Command=(action:string,data:Record<string,unknown>,message?:string)=>Promise<boolean>;
const evidenceNames:Record<string,string>={pending_review:"بانتظار التحقق",accepted:"مقبول",rejected:"أُعيد للاستكمال"};
const rowsSelect="requirement_id,security_current,security_state,security_owner,security_due,security_note,security_exception,security_exception_reason,security_exception_decision,cybersecurity_requirements(id,title_ar,requirement_code,security_template_code,security_assessment_id,security_snapshot)";
const labels:Record<Screen,string>={register:"سجل الانطباق",scope:"تقييم المشروع",review:"مراجعة المسودة",follow:"متابعة التنفيذ",templates:"مكتبة القوالب"};
const messages:Record<string,string>={
 ps_cloud_scope:"راجع اتساق الاستضافة السحابية ووجود مزوّد خارجي.",ps_declaration:"أدخل تاريخ الإجراء ومرجعه لإثبات إفادة الفريق.",ps_ecc_source:"تعذّر التحقق من مرجع الضابط وإصداره في المكتبة.",
 ps_forbidden:"هذا الإجراء غير مسموح لحسابك أو لبند غير مسند إليك.",ps_project:"المشروع غير متاح للتعديل.",
 ps_answers:"راجع إجابات التقييم. استخدم «غير معروف» عندما لا تتوفر الإجابة.",ps_confirm:"أكدت المنصة الحاجة إلى مراجعة الإجابات قبل التوليد.",
 ps_inconsistent_answers:"خدمة SaaS تعني وجود مزوّد، ولا يمكن اختيار معالجة خارجية دون طرف خارجي.",
 ps_no_templates:"لا توجد قوالب معتمدة للتوليد. اعتمد قالبًا من المكتبة أولًا.",ps_rule:"شروط القالب غير صالحة. اختر حقولًا وقيمًا من القوائم.",
 ps_draft:"تغيّرت المسودة أو لم تعد متاحة. حدّث الصفحة.",ps_project_changed:"تغيّرت بيانات المشروع بعد إنشاء المسودة. أعد التوليد.",ps_reason:"اكتب مبررًا واضحًا للقرار.",ps_demo:"أكّد أن اعتماد القالب لغرض النسخة التجريبية.",
 ps_template_state:"لا يمكن تعديل هذا الإصدار. أنشئ إصدارًا جديدًا.",ps_template_changed:"تغيّر قالب معتمد أو مرجعه. أعد توليد المسودة.",
 ps_na_reason:"أضف قرار «لا ينطبق» مسببًا لكل بند قائم تقترح استبعاده.",ps_only_pending:"أكمل معلومة واحدة على الأقل تحسم متطلبًا قبل الاعتماد.",
 ps_item:"تغيّرت حالة البند. حدّث المتابعة.",ps_assignment:"اختر مسؤولًا نشطًا وحدد تاريخ الاستحقاق.",
 ps_evidence_file:"تعذّر توثيق الملف. تأكد من الاسم والحجم (حتى 20 ميجابايت).",ps_evidence_state:"الدليل لم يعد بانتظار المراجعة.",
 ps_exception:"لا يمكن تغيير الاستثناء في حالة البند الحالية.",
};
function localized(error:unknown){
  const report=error&&typeof error==="object"&&"message" in error?String(error.message):"";
  return Object.entries(messages).find(([code])=>report.includes(code))?.[1]??"تعذّر إكمال الإجراء. حدّث الصفحة وأعد المحاولة.";
}
const str=(d:FormData,k:string)=>String(d.get(k)??"").trim();
const toForm=(event:FormEvent<HTMLFormElement>)=>{
  event.preventDefault();
  return new FormData(event.currentTarget,(event.nativeEvent as SubmitEvent).submitter);
};
const statusText=(x:Item)=>executionLabels[x.security_state];
const displayPerson=(people:Person[],id:string|null,self:string)=>!id?"غير معيّن":id===self?"أنت":people.find(p=>p.user_id===id)?.display_name??"مسؤول مسند";

export default function ProjectSecurity({id,project,manager,user,archived,onApproved,initialRequirement=null}:{
  id:number;project:ProjectFacts;manager:boolean;user:string;archived:boolean;onApproved:()=>void;initialRequirement?:number|null;
}){
 const [libraryKind,setLibraryKind]=useState("all");
 const [screen,setScreen]=useState<Screen>(!initialRequirement&&manager&&!archived?"scope":"follow");
 const [assessment,setAssessment]=useState<Assessment|null>(null),[items,setItems]=useState<Item[]>([]);
 const [templates,setTemplates]=useState<Template[]>([]),[people,setPeople]=useState<Person[]>([]),[catalog,setCatalog]=useState<Catalog[]>([]);
 const [docs,setDocs]=useState<Evidence[]>([]);
 const [seed,setSeed]=useState<Answers|null>(null),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
 const [error,setError]=useState(""),[notice,setNotice]=useState(""),[failedRead,setFailedRead]=useState(false);
 const [selected,setSelected]=useState<number|null>(initialRequirement);
 const initialRead=useRef(true);
 const load=useCallback(async()=>{
  const [active,attachments,latest,profile,library,owners,refs]=await Promise.all([
   supabase.from("cybersecurity_project_requirements").select(rowsSelect).eq("project_id",id).not("security_current","is",null).order("requirement_id"),
   supabase.from("evidence").select("id,project_requirement_id,evidence_name,file_name,file_path,status,is_current,version_number,uploaded_by,review_notes,uploaded_at,reviewed_at,reviewer_display_name").eq("project_id",id).order("id",{ascending:false}),
   manager?supabase.from("project_security_assessments").select("id,revision,state,answers,results,approved_at,approved_by").eq("project_id",id).neq("state","superseded").order("id",{ascending:false}).limit(1).maybeSingle():null,
   manager?supabase.from("project_security_profiles").select("answers").eq("project_id",id).maybeSingle():null,
   manager?supabase.from("security_requirement_templates").select("*").order("code").order("version",{ascending:false}):null,
   manager?supabase.from("profiles").select("user_id,display_name").eq("is_active",true).in("role",["control_owner","admin","cybersecurity_team"]).order("display_name"):null,
   manager?supabase.from("cybersecurity_requirements").select("id,title_ar,requirement_code").is("project_scope_id",null).eq("status","active").order("requirement_code"):null,
  ]);
  const bad=[active,attachments,latest,profile,library,owners,refs].find(x=>x?.error)?.error;
  if(bad)throw bad;
  setItems(active.data as unknown as Item[]);setDocs(attachments.data as Evidence[]);
  const chooseInitial=initialRead.current; initialRead.current=false;
  if(!initialRequirement && manager && !archived && (latest?.data?.state==="approved" || latest?.data?.state==="draft")){
    setScreen(prev=>prev==="scope" && chooseInitial ? (latest?.data?.state==="approved"?"follow":"review") : prev);
  }
  setAssessment(latest?.data?.answers?.packs ? null : (latest?.data??null) as Assessment|null);setSeed((profile?.data?.answers??null) as Answers|null);
  setTemplates(((library?.data??[]) as Template[]).filter(t=>t.code!=="MP-SNAPSHOT"));setPeople((owners?.data??[]) as Person[]);setCatalog((refs?.data??[]) as Catalog[]);
 },[id,manager,initialRequirement,archived]);
 const refresh=useCallback(async()=>{try{await load();setFailedRead(false);}catch{setFailedRead(true);}finally{setLoading(false);}},[load]);
 useEffect(()=>{const timeout=setTimeout(()=>{void refresh();},0);return ()=>clearTimeout(timeout);},[refresh]);
 async function command(action:string,data:Record<string,unknown>,message="تم الحفظ."){
  if(busy)return false;
  setBusy(true);setError("");setNotice("");
  try{
   const r=await supabase.rpc("cgp_project_security",{p_project:id,p_action:action,p_data:data});
   if(r.error)throw r.error;
   await refresh(); setNotice(message); return true;
  }catch(e){setError(localized(e));return false;}finally{setBusy(false);}
 }
 async function submitFile(item:Item,file:File,title:string){
  if(busy)return;
  setBusy(true);setError("");setNotice("");
  const path=`projects/${id}/${item.requirement_id}/${crypto.randomUUID()}`;
  let uploaded=false;
  try{
   if(!file.size||file.size>20971520||file.name.length>240)throw Error("ps_evidence_file");
   const result=await supabase.storage.from("evidence-files").upload(path,file,{upsert:false,contentType:file.type||"application/octet-stream"});
   if(result.error)throw result.error;
   uploaded=true;
   const submit=await supabase.rpc("cgp_project_security",{p_project:id,p_action:"submit_evidence",
    p_data:{id:item.requirement_id,path,title,filename:file.name}});
   if(submit.error)throw submit.error;
   await refresh();setNotice("أُرسل الدليل للمراجعة. لا يُحسب ضمن الإنجاز حتى يُتحقق منه.");
  }catch(e){
   if(uploaded)await supabase.storage.from("evidence-files").remove([path]);
   setError(localized(e));
  }finally{setBusy(false);}
 }
 async function openFile(e:Evidence){
  setError("");
  const result=await supabase.storage.from("evidence-files").download(e.file_path);
  if(result.error||!result.data){setError("تعذّر تنزيل الدليل.");return;}
  const url=URL.createObjectURL(result.data);
  const link=document.createElement("a");link.href=url;link.download=e.file_name||"evidence";
  link.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
 }
 if(loading)return <p role="status">جارٍ تحميل متطلبات الأمن السيبراني…</p>;
 if(failedRead)return <p className={s.alert} role="alert">تعذّر تحميل متطلبات الأمن السيبراني. <button type="button" className="roadmap-secondary" onClick={()=>void refresh()}>إعادة المحاولة</button></p>;
 const screens:Screen[]=manager?(archived?["review","follow"]:["scope","review","follow"]):["follow"];
 const current=items.filter(x=>x.security_current), history=items.filter(x=>!x.security_current);
 const selectedItem=items.find(x=>x.requirement_id===selected);
 const pending=assessment?.results.filter(x=>finalOutcome(x)==="pending").length??0;
 const metrics=projectCompletion(items);
 return <section className={s.shell} dir="rtl" aria-label="متطلبات الأمن السيبراني للمشروع">
  <header className={s.header}>
   <div><h2>متطلبات الأمن السيبراني للمشروع</h2><p>تحديد النطاق، اعتماد المتطلبات، ثم التحقق من تنفيذها.</p></div>
   {manager && screen!=="register" && <button type="button" className="roadmap-secondary" onClick={()=>setScreen("register")}>سجل الانطباق</button>}
   {manager&&!archived&&<div className={s.actions}>
    {screen!=="scope"&&<button className="roadmap-primary" type="button" onClick={()=>setScreen("scope")}>تحديد المتطلبات</button>}
    {screen!=="templates"&&<button className="roadmap-secondary" type="button" onClick={()=>{setLibraryKind(extractCandidates("",project).kind??"all");setScreen("templates");}}>مكتبة القوالب</button>}
   </div>}
  </header>
  {manager&&<nav aria-label="خطوات متطلبات المشروع" className={s.steps}>{screens.map(key=>
   <button type="button" key={key} aria-current={screen===key?"step":undefined} onClick={()=>{setScreen(key);setError("");setNotice("");}}>{labels[key]}</button>)}</nav>}
  {error&&<p className={s.alert} role="alert">{error}</p>}
  {notice&&<p className={s.notice} role="status">{notice}</p>}
  {manager&&!archived&&<div hidden={screen!=="scope"}><ScopeEditor key={assessment?.id??"first"} project={project} initial={seed} prior={assessment?.results??[]}
   templates={templates} openLibrary={kind=>{setLibraryKind(kind);setScreen("templates");}} busy={busy} generate={async (answers,declarations)=>{
    if(await command("generate",{answers,declarations,confirmed:true},"حُفظت المسودة. راجع البنود قبل الاعتماد.")){setScreen("review");}
   }}/></div>}
  {screen==="review"&&manager&&<section className={s.panel}>
   <h3>مراجعة المسودة</h3>
   {!assessment?<p>لا توجد مسودة بعد. ابدأ من «تقييم المشروع».</p>:<>
    <p className={s.note}>{assessment.state==="approved"?`اعتمدت في ${formatRiyadhDateTime(assessment.approved_at)}.`:"القرار يخص المشروع، ولا يغيّر حالة تطبيق أي ضابط مؤسسي."}</p>
    <div className={s.pills}><span>{assessment.results.filter(x=>finalOutcome(x)==="applies").length} ينطبق</span>
     <span>{pending} بانتظار معلومات</span><span>{assessment.results.filter(x=>finalOutcome(x)==="not_applicable").length} لا ينطبق</span></div>
    {assessment.results.map(x=><ProposalRow key={x.id} item={x} current={current.find(item=>item.cybersecurity_requirements.security_template_code===x.code)}
      change={!archived&&assessment.state==="draft"?async(outcome,reason)=>{await command("override",{id:assessment.id,revision:assessment.revision,template_id:x.id,outcome,reason});}:undefined} busy={busy}/>)}
    {current.some(row=>!assessment.results.some(x=>x.code===row.cybersecurity_requirements.security_template_code))&&
      <p className={s.note}>توجد بنود حالية لا يغطيها قالب منشور في هذه الدورة. ستبقى كما هي.</p>}
    {assessment.state==="draft"&&!archived&&<div className={s.actions}>
     <button className="roadmap-primary" type="button" disabled={busy||pending===assessment.results.length} onClick={async()=>{
      if(await command("approve",{id:assessment.id,revision:assessment.revision},"اعتُمدت المسودة. البنود المعلّقة لم تُنشأ والسابقة محفوظة.")){setScreen("follow");onApproved();}
     }}>اعتماد المسودة</button>
     {pending>0&&<small>يمكن اعتماد البنود المحسومة. البنود المعلّقة لا تُحسب ضمن الإنجاز.</small>}
    </div>}
   </>}
  </section>}
  {screen==="follow"&&<section className={s.panel}>
   <h3>متابعة التنفيذ</h3>
   {manager?<div className={s.metrics} aria-label="مؤشرات متابعة المشروع">
    <p><strong>{metrics.percentage===null?"—":`${metrics.percentage}%`}</strong>الإنجاز المتحقق <small>{metrics.verified} من {metrics.total} بند منطبق</small></p>
    <p><strong>{metrics.pending}</strong>بانتظار التحقق</p>
    <p><strong>{pending}</strong>بانتظار معلومات في آخر تقييم</p>
    <p><strong>{metrics.exceptions}</strong>استثناء مطلوب أو معتمد</p>
   </div>:<p className={s.note}>تظهر هنا البنود المسندة إليك فقط.</p>}
   {!current.length?<p>لا توجد بنود حالية {manager?"معتمدة في هذا المشروع":"مسندة إليك"}.</p>:
    <ItemTable items={current} docs={docs} people={people} user={user} selected={selected} onSelect={setSelected}/>}
   {!!history.length&&<details className={s.disclosure}><summary>البنود السابقة والمستبعدة ({history.length})</summary>
    <ItemTable items={history} docs={docs} people={people} user={user} selected={selected} onSelect={setSelected}/>
   </details>}
   {selectedItem&&<Execution key={selectedItem.requirement_id} projectId={id} item={selectedItem}
    docs={docs.filter(e=>e.project_requirement_id===selectedItem.requirement_id)} user={user} manager={manager}
    people={people} editable={!archived&&selectedItem.security_current} busy={busy} command={command} submitFile={submitFile} openFile={openFile}/>}
  </section>}
  {screen==="register"&&manager&&<ApplicabilityRegister projectId={id} latestId={assessment?.id} items={items} docs={docs} people={people} openItem={req=>{setSelected(req);setScreen("follow");}}/>}
  {screen==="templates"&&manager&&!archived&&<TemplateLibrary initialKind={libraryKind} templates={templates} catalog={catalog} busy={busy} command={command}/>}
 </section>;
}

function ScopeEditor({project,initial,prior,busy,generate,templates,openLibrary}:{prior:Proposal[];templates:Template[];openLibrary:(kind:string)=>void;project:ProjectFacts;initial:Answers|null;busy:boolean;generate:(a:Answers,responses:Declarations)=>void}){
 const [note,setNote]=useState(""),[values,setValues]=useState<Answers>(()=>{const inferred=extractCandidates("",project);return {...emptyAnswers(),...inferred,...initial,kind:(initial?.kind && initial.kind!=="unknown" && !(initial.kind==="other" && inferred.kind==="dlp"))?initial.kind:(inferred.kind??"unknown")};});
 const [confirmed,setConfirmed]=useState(false),[ready,setReady]=useState(true);
 const [responses,setResponses]=useState<Declarations>(()=>Object.fromEntries(prior.filter(x=>x.declaration).map(x=>[x.code,x.declaration!])));
 const [stageResolved,setStageResolved]=useState(false);
 const described=describedStage(note)??describedStage(project.description_ar??"");
 const recorded=recordedStage(project.status);
 const conflict=!!(described && recorded && described!==recorded && !stageResolved);
 const eligible=templates.filter(t=>!t.conditions.kind || t.conditions.kind.includes(values.kind));
 const available=eligible.some(t=>t.state==="approved");
 const keys=questionKeys(values);
 const common:Field[]=["kind","stage","technical_work","major_change","new_service","bespoke","third_party","supplier_impact","external_cloud","integrations"];
 const commonGroup={title:"نطاق المشروع",keys:common};
 const activeResponses:Declarations=Object.fromEntries(eligible.filter(t=>t.regulatory_ref&&t.state==="approved"&&ruleOutcome(t,values)==="applies"&&responses[t.code]).map(t=>[t.code,responses[t.code]]));
 const invalid=Object.values(activeResponses).some(x=>x.status==="documented"&&(!x.note.trim()||!x.date));
 const groups:{title:string;keys:Field[]}[]=values.kind==="dlp"?[
   commonGroup,
   {title:"البيانات المشمولة",keys:["data_class"]},
   {title:"القنوات المشمولة",keys:["dlp_email","dlp_endpoint","dlp_usb","dlp_web"]},
   {title:"الإجراء حسب تصنيف البيانات",keys:["dlp_public","dlp_restricted","dlp_secret","dlp_top_secret"]},
   {title:"الاستثناءات واطلاع المزوّد",keys:["dlp_exceptions","dlp_approver","dlp_expiry","dlp_vendor"]},
 ]:[commonGroup,{title:"بيئة المشروع والبيانات",keys:keys.filter(k=>!common.includes(k))}];
 const missing=missingQuestions(values);
 const chooseStage=(v:string)=>{setValues(old=>({...old,stage:v}));setStageResolved(true);setConfirmed(false);};
 const update=(k:Field,v:string)=>{setValues(old=>scopedAnswers({...old,...(k==="third_party" && old.third_party==="no" && v!=="no"?{external_documents:"unknown"}:{}),[k]:v}));if(k==="stage")setStageResolved(v!=="unknown");setConfirmed(false);};
 return <section className={s.panel}>
  <h3>تقييم المشروع</h3>
  <p className={s.note}>يستخدم المساعد اسم المشروع ووصفه ونطاقه المسجّل. النص الحر يُحلّل في الصفحة ولا يُحفظ أو يُرسل إلى مزوّد خارجي.</p>
  <div className={s.projectFact}><strong>{project.name_ar}</strong> <bdi>{project.project_code}</bdi> {project.actual_start_date&&<small>بدأ في {formatRiyadhDate(project.actual_start_date)}</small>}</div>
  <label className={s.field}>وصف المشروع<textarea value={note} onChange={e=>{setNote(e.target.value);setConfirmed(false);setReady(false);setStageResolved(false);}} rows={3} maxLength={1800}
    placeholder="أضف ما تغيّر في نطاق المشروع أو مرحلة تنفيذه."/></label>
  <div className={s.actions}><button type="button" className="roadmap-secondary" disabled={busy} onClick={()=>{
    setValues(old=>{const found=extractCandidates(note,project);return scopedAnswers({...old,...found});});setReady(true);setConfirmed(false);
   }}>استخراج المعلومات والأسئلة</button>
   {!ready&&<button className="roadmap-secondary" type="button" onClick={()=>setReady(true)}>إدخال الإجابات يدويًا</button>}
  </div>
  {ready&&<>
   <div className={s.sectionTitle}><h4>راجع الإجابات قبل التوليد</h4><small>{missing.length} معلومات غير معروفة</small></div>
   {conflict&&<div className={s.alert} role="alert"><strong>أي مرحلة نستخدم في هذا التقييم؟</strong><p>السجل يشير إلى {dueStage(recorded!)} والوصف يشير إلى {dueStage(described!)}.</p><div className={s.actions}>
    <button type="button" className="roadmap-secondary" onClick={()=>chooseStage(recorded!)}>استخدام مرحلة السجل</button>
    <button type="button" className="roadmap-secondary" onClick={()=>chooseStage(described!)}>استخدام مرحلة الوصف</button></div></div>}
   {groups.map(group=><div key={group.title}>{group.title&&<h4>{group.title}</h4>}<div className={s.grid}>{group.keys.filter(k=>keys.includes(k)).map(k=>
    <label className={s.field} key={k}>{questionText(k,values.kind)}<select value={values[k]} onChange={e=>update(k,e.target.value)}>
     <option value="unknown">غير معروف</option>{Object.entries(fields[k].values).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>
    </label>)}</div></div>)}
   <p className={s.note}>إذا لم تتوفر الإجابة، اتركها «غير معروف». سيُعرض ما يعتمد عليها كبند معلّق.</p>
   <RegulatoryQuestions templates={eligible} answers={values} responses={responses} onChange={(code,value)=>{setResponses(old=>({...old,[code]:value}));setConfirmed(false);}} openLibrary={()=>openLibrary("regulatory")}/>
   {invalid&&<p className={s.warn}>أكمل مرجع الوثيقة وتاريخها في الأسئلة التي اخترت لها إفادة موثّقة.</p>}
   {!available&&<div className={s.note}>لا يوجد إصدار معتمد من القوالب لهذا النطاق. <button type="button" className="roadmap-secondary" onClick={()=>openLibrary(values.kind==="unknown"?"all":values.kind)}>مراجعة قوالب المشروع</button></div>}
   <label className={s.confirm}><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>راجعت القيم وأؤكد استخدامها في التقييم</label>
   <div className={s.actions}><button type="button" className="roadmap-primary" disabled={!confirmed||busy||conflict||!available||invalid} onClick={()=>generate(scopedAnswers(values),activeResponses)}>توليد مسودة المتطلبات</button></div>
  </>}
 </section>;
}

function ProposalRow({item,current,change,busy}:{item:Proposal;current?:Item;change?:(outcome:Outcome|"reset",reason:string)=>void;busy:boolean}){
 const result=finalOutcome(item);
 const reason=item.outcome==="pending"?`معلومات ناقصة: ${item.missing.map(k=>fields[k].label).join("، ")}.`:
  item.outcome==="not_applicable"?`لا يطابق نطاق المشروع شرط: ${item.mismatch.map(k=>fields[k].label).join("، ")}.`:
  `يطابق النطاق: ${item.matched.map(k=>`${fields[k].label} (${fieldValue(k,item.basis[k]??"unknown")})`).join("، ")}.`;
 return <article className={s.record}>
  <div className={s.itemHeading}><h4>{item.title}</h4><span className={s.tag} data-status={result}>{outcomeLabels[result]}</span></div>
  <p>{reason}</p>
  {item.regulatory_ref&&<p><RegulatoryRef code={item.regulatory_ref}/> · {declarationLabels[item.declaration?.status??"unknown"]} {item.declaration?.note} {item.declaration?.date}</p>}
  <div className={s.metadata}><span>{dueStage(item.due_stage)}</span><bdi>{item.code} · v{item.version}</bdi>
   {item.demo&&<span>قالب تجريبي</span>}<span>{scopeDiff(item,current)}</span></div>
  {item.override&&<p className={s.note}>قرار المراجع · {item.override.reason}</p>}
  <details className={s.disclosure}><summary>المراجع ومعيار القبول</summary>
    <p>{item.description}</p>
    <p><strong>معيار القبول</strong> {item.acceptance}</p>
    <p><strong>الدليل المتوقع</strong> {item.expected_evidence}</p>
    <References values={item.references}/>
  </details>
  {change&&<details className={s.disclosure}><summary>تعديل قرار الانطباق</summary><form onSubmit={event=>{
   const d=toForm(event);change(str(d,"outcome") as Outcome|"reset",str(d,"reason"));
  }} className={s.grid}>
   <label className={s.field}>قرار المراجع<select name="outcome" defaultValue={result}>
    {Object.entries(outcomeLabels).map(([v,l])=><option key={v} value={v}>{l}</option>)}<option value="reset">العودة إلى نتيجة القاعدة</option>
   </select></label>
   <label className={s.field}>مبرر القرار<input name="reason" required maxLength={1500}/></label>
   <div><button className="roadmap-secondary" disabled={busy}>حفظ قرار الانطباق</button></div>
  </form></details>}
 </article>;
}
function References({values}:{values:Proposal["references"]}){
 return values.length?<ul className={s.references}>{values.map(ref=><li key={ref.id}>
  <Link href={`/controls/${ref.id}`}><bdi>{ref.framework} {ref.version} · {ref.code}</bdi> {ref.title}</Link>
 </li>)}</ul>:<p className={s.warn}>لا يوجد مرجع ضابط معتمد في المكتبة لهذا القالب.</p>;
}

function ItemTable({items,docs,people,user,selected,onSelect}:{items:Item[];docs:Evidence[];people:Person[];user:string;selected:number|null;onSelect:(id:number|null)=>void}){
 return <div className={s.tableWrap}><table className={s.table}>
  <thead><tr>{["المتطلب","المسؤول","الموعد","الحالة","الدليل","الإجراء"].map(h=><th key={h}>{h}</th>)}</tr></thead>
  <tbody>{items.map(item=>{const doc=docs.find(e=>e.project_requirement_id===item.requirement_id&&e.is_current);
   return <tr key={item.requirement_id}>
    <td data-label="المتطلب"><strong>{item.cybersecurity_requirements.title_ar}</strong><small>{dueStage(item.cybersecurity_requirements.security_snapshot.due_stage)}</small></td>
    <td data-label="المسؤول">{displayPerson(people,item.security_owner,user)}</td>
    <td data-label="الموعد">{formatRiyadhDate(item.security_due,"غير محدد")}</td>
    <td data-label="الحالة"><span className={s.tag} data-status={item.security_state}>{statusText(item)}</span>
     {!item.security_current&&item.security_state!=="not_applicable"&&<small>نسخة سابقة</small>}
     {item.security_exception&&<small>{item.security_exception==="approved"?"استثناء معتمد":item.security_exception==="requested"?"استثناء قيد المراجعة":"استثناء مرفوض"}</small>}
    </td>
    <td data-label="الدليل">{doc?evidenceNames[doc.status]??doc.status:"—"}</td>
    <td data-label="الإجراء"><button type="button" className="roadmap-secondary" aria-expanded={selected===item.requirement_id}
     onClick={()=>onSelect(selected===item.requirement_id?null:item.requirement_id)}>
      {selected===item.requirement_id?"إخفاء التفاصيل":item.security_state==="to_verify"?"فتح المراجعة":"فتح البند"}
    </button></td>
   </tr>;
  })}</tbody>
 </table></div>;
}

function LabeledForm({children,busy,label,save}:{children:ReactNode;busy:boolean;label:string;save:(d:FormData)=>void}){
 return <form className={s.smallForm} aria-label={label} onSubmit={e=>{const d=toForm(e);if(!busy)save(d);}}>
  <fieldset disabled={busy}>{children}</fieldset>
 </form>;
}
export function Execution({projectId,item,docs,user,manager,people,editable,busy,command,submitFile,openFile,admin=true}:{
 admin?:boolean;
 projectId:number;item:Item;docs:Evidence[];user:string;manager:boolean;people:Person[];editable:boolean;busy:boolean;command:Command;
 submitFile:(item:Item,file:File,title:string)=>Promise<void>;openFile:(item:Evidence)=>Promise<void>;
}){
 const a=item.cybersecurity_requirements.security_snapshot, id=item.requirement_id;
 const owned=editable&&item.security_owner===user, reviewer=editable&&manager&&!owned;
 const currentDoc=docs.find(e=>e.is_current);
 const executionAllowed=owned&&item.security_exception!=="approved"&&item.security_exception!=="requested";
 const reviewState=item.security_state==="not_started"||item.security_state==="in_progress"||item.security_state==="returned";
 return <section className={s.execution} aria-label={`تفاصيل ${item.cybersecurity_requirements.title_ar}`}>
  <div className={s.itemHeading}><h4>{item.cybersecurity_requirements.title_ar}</h4><span className={s.tag} data-status={item.security_state}>{statusText(item)}</span></div>
  <p>{a.description}</p><p><strong>معيار القبول</strong> {a.acceptance}</p><p><strong>الدليل المتوقع</strong> {a.expected_evidence}</p>
  {a.demo&&<p className={s.warn}>قالب تجريبي · لا يُعد مرجعًا تنظيميًا بحد ذاته.</p>}
  <References values={a.references}/>
  {admin&&manager&&editable&&item.security_state==="verified"&&
   <AssuranceSection label="ربط بضابط مطبّق"><ProjectApplied projectId={projectId} requirementId={id}/></AssuranceSection>}
  {item.security_note&&<p className={item.security_state==="returned"?s.alert:s.note}><strong>{item.security_state==="returned"?"سبب الإعادة":"ملاحظة المراجعة"}</strong> {item.security_note}</p>}
  {item.security_exception_reason&&<p className={s.note}>مبرر طلب الاستثناء · {item.security_exception_reason}</p>}
  {item.security_exception_decision&&<p className={s.note}>سبب قرار الاستثناء · {item.security_exception_decision}</p>}
  {!!docs.length&&<details className={s.disclosure} open><summary>الأدلة ({docs.length})</summary>
   {docs.map(e=><div key={e.id} className={s.evidence}>
    <span>{e.evidence_name} <small>نسخة {e.version_number} · {evidenceNames[e.status]??e.status}</small>
     {e.review_notes&&<small>{e.review_notes}</small>}</span>
    <button type="button" className="roadmap-secondary" onClick={()=>void openFile(e)}>تنزيل الدليل</button>
   </div>)}</details>}
  {editable&&manager&&reviewState&&<details className={s.disclosure}><summary>إسناد البند وتحديد الموعد</summary>
   <LabeledForm busy={busy} label="إسناد البند" save={d=>void command("assign",{id,owner:str(d,"owner"),due:str(d,"due")})}>
    <label className={s.field}>اختر مسؤول التنفيذ<select name="owner" defaultValue={item.security_owner??""} required>
     <option value="">اختر المسؤول</option>{people.map(p=><option key={p.user_id} value={p.user_id}>{p.display_name??"حساب دون اسم"}</option>)}
    </select></label>
    <label className={s.field}>الموعد الميلادي<input type="date" dir="ltr" name="due" defaultValue={item.security_due??""} required/></label>
    <div><button className="roadmap-secondary">حفظ الإسناد</button></div>
   </LabeledForm>
  </details>}
  {executionAllowed&&item.security_state==="not_started"&&<div className={s.actions}>
   <button type="button" className="roadmap-primary" disabled={busy} onClick={()=>void command("start",{id})}>بدء التنفيذ</button>
  </div>}
  {executionAllowed&&(item.security_state==="in_progress"||item.security_state==="returned")&&item.security_exception!=="requested"&&
   <LabeledForm busy={busy} label="رفع دليل التنفيذ" save={d=>{const file=d.get("file");if(file instanceof File&&file.size)void submitFile(item,file,str(d,"title"));}}>
    <label className={s.field}>اسم دليل التنفيذ<input name="title" required maxLength={180}/></label>
    <label className={s.field}>ملف دليل التنفيذ<input type="file" name="file" required/></label>
    <div><button className="roadmap-primary">إرسال الدليل للتحقق</button></div>
   </LabeledForm>}
  {reviewer&&item.security_state==="to_verify"&&currentDoc&&currentDoc.uploaded_by!==user&&<LabeledForm busy={busy} label="مراجعة دليل التنفيذ"
   save={d=>void command("review_evidence",{id,evidence_id:currentDoc.id,decision:str(d,"decision"),reason:str(d,"reason")})}>
   <label className={s.field}>نتيجة التحقق أو سبب الإعادة<input name="reason" required maxLength={1500}/></label>
   <div className={s.actions}>
    <button name="decision" value="accepted" className="roadmap-primary">اعتماد الدليل</button>
    <button name="decision" value="rejected" className="roadmap-secondary">إعادة للاستكمال</button>
   </div>
  </LabeledForm>}
  {owned&&reviewState&&item.security_exception!=="approved"&&item.security_exception!=="requested"&&<details className={s.disclosure}><summary>طلب استثناء</summary>
    <LabeledForm busy={busy} label="طلب استثناء" save={d=>void command("request_exception",{id,reason:str(d,"reason")})}>
     <label className={s.field}>مبرر الاستثناء<input name="reason" required maxLength={1500}/></label>
     <div><button className="roadmap-secondary">إرسال طلب الاستثناء</button></div>
    </LabeledForm>
  </details>}
  {admin&&reviewer&&item.security_exception==="requested"&&<LabeledForm busy={busy} label="مراجعة الاستثناء"
    save={d=>void command("review_exception",{id,decision:str(d,"decision"),reason:str(d,"reason")})}>
    <label className={s.field}>سبب قرار الاستثناء<input name="reason" required maxLength={1500}/></label>
    <div className={s.actions}><button className="roadmap-secondary" name="decision" value="approved">اعتماد الاستثناء</button>
     <button className="roadmap-secondary" name="decision" value="rejected">رفض الاستثناء</button></div>
  </LabeledForm>}
  {admin&&reviewer&&<details className={s.disclosure}><summary>اعتماد عدم الانطباق</summary>
   <LabeledForm busy={busy} label="اعتماد عدم الانطباق" save={d=>void command("not_applicable",{id,reason:str(d,"reason")})}>
    <label className={s.field}>سبب عدم الانطباق<input name="reason" required maxLength={1500}/></label>
    <div><button className="roadmap-secondary">اعتماد «لا ينطبق»</button></div>
   </LabeledForm>
  </details>}
 </section>;
}

function TemplateLibrary({templates,catalog,busy,command,initialKind}:{initialKind:string;templates:Template[];catalog:Catalog[];busy:boolean;command:Command}){
 const [draft,setDraft]=useState<Template|null|"new">(null);
 const [kind,setKind]=useState(initialKind);
 const visible=templates.filter(t=>kind==="regulatory"?!!t.regulatory_ref:kind==="all" || !t.conditions.kind || t.conditions.kind.includes(kind));
 const regulatoryDrafts=visible.filter(t=>kind==="regulatory" && t.regulatory_ref && t.state==="draft");
 const dlpDrafts=visible.filter(t=>kind==="dlp" && t.state==="draft" && t.code.startsWith("DLP-") && t.version===1 && !t.demo);
 const states={draft:"مسودة",approved:"معتمد",retired:"متقاعد"};
 const edited=typeof draft==="object"?draft:null;
 return <section className={s.panel}>
  <div className={s.itemHeading}><h3>مكتبة القوالب</h3><button className="roadmap-secondary" type="button" onClick={()=>setDraft("new")}>قالب جديد</button></div>
  <p className={s.note}>التوليد يستخدم الإصدارات المعتمدة فقط. راجع شروط الانطباق ومعيار القبول والدليل المتوقع قبل اعتماد القالب.</p>
  <label className={s.field}>نوع المشروع<select value={kind} onChange={e=>setKind(e.target.value)}><option value="all">جميع القوالب</option><option value="regulatory">الأسئلة المرتبطة بضوابط الهيئة</option>{Object.entries(fields.kind.values).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
  {regulatoryDrafts.length>0&&<button type="button" className="roadmap-primary" disabled={busy} onClick={()=>void command("publish_ecc_pack",{ids:regulatoryDrafts.map(t=>t.id)},"اعتُمدت الأسئلة التنظيمية للتوليد.")}>اعتماد الأسئلة التنظيمية المعروضة ({regulatoryDrafts.length})</button>}
  {dlpDrafts.length>0&&<button type="button" className="roadmap-primary" disabled={busy} onClick={()=>void command("publish_dlp_pack",{ids:dlpDrafts.map(t=>t.id)},"اعتُمدت قوالب DLP المحددة وأصبحت متاحة لتوليد المسودة.")}>اعتماد قوالب DLP المعروضة ({dlpDrafts.length})</button>}
  {draft&&<TemplateEditor key={edited?.id??"new"} template={edited} catalog={catalog} busy={busy} close={()=>setDraft(null)} command={command}/>}
  {visible.map(t=><article className={s.record} key={t.id}>
   <div className={s.itemHeading}><h4>{t.title}</h4><span className={s.tag} data-status={t.state==="approved"?"verified":""}>{states[t.state]}</span></div>
   <div className={s.metadata}><bdi>{t.code} · v{t.version}</bdi><span>{dueStage(t.due_stage)}</span>{t.demo&&<span>قالب تجريبي</span>}</div>
   <details className={s.disclosure}><summary>عرض محتوى القالب</summary>
    <p>{t.description}</p>
    <ul>{Object.entries(t.conditions).map(([key,values])=><li key={key}>{fields[key as Field].label} · {values.map(x=>fieldValue(key as Field,x)).join(" أو ")}</li>)}</ul>
    <p><strong>معيار القبول</strong> {t.acceptance}</p><p><strong>الدليل المتوقع</strong> {t.expected_evidence}</p>
    {t.regulatory_ref?<p><RegulatoryRef code={t.regulatory_ref}/></p>:<p><strong>مرجع المكتبة</strong> {catalog.find(x=>x.id===t.catalog_id)?.title_ar??"لا يوجد مرجع"}</p>}
   </details>
   {t.state==="draft"&&<div className={s.actions}>
    <button className="roadmap-secondary" type="button" disabled={busy} onClick={()=>setDraft(t)}>تعديل القالب</button>
    <button className="roadmap-primary" type="button" disabled={busy}
     onClick={()=>void command("template_publish",{id:t.id,confirm_demo:t.demo},"اعتُمد إصدار القالب للتوليد.")}>{t.demo?"اعتماد للتجربة":"اعتماد القالب"}</button>
   </div>}
   {t.state==="approved"&&<div className={s.actions}><button className="roadmap-secondary" type="button" disabled={busy}
      onClick={()=>void command("template_retire",{id:t.id},"أوقف الإصدار للتوليد. البنود المعتمدة سابقًا محفوظة.")}>إيقاف الإصدار للتوليد</button></div>}
  </article>)}
 </section>;
}
function TemplateEditor({template,catalog,busy,close,command}:{template:Template|null;catalog:Catalog[];busy:boolean;close:()=>void;command:Command}){
 return <div className={s.record}>
  <LabeledForm busy={busy} label="تحرير قالب" save={async d=>{
   const conditions=Object.fromEntries(fieldKeys.map(k=>[k,d.getAll(k).map(String)]).filter(([,values])=>values.length));
   if(await command("template_save",{id:template?.id??null,code:str(d,"code"),version:Number(str(d,"version")),title:str(d,"title"),
    description:str(d,"description"),due_stage:str(d,"stage_due"),acceptance:str(d,"acceptance"),expected_evidence:str(d,"expected"),
    catalog_id:Number(str(d,"catalog"))||null,conditions}))close();
  }}>
   <div className={s.grid}>
    <label className={s.field}>الرمز الثابت<input name="code" dir="ltr" required readOnly={!!template} defaultValue={template?.code} pattern="[A-Z][A-Z0-9-]{2,35}"/></label>
    <label className={s.field}>الإصدار<input name="version" type="number" required readOnly={!!template} defaultValue={template?.version??1} min={1}/></label>
    <label className={s.field}>عنوان القالب<input name="title" required defaultValue={template?.title} maxLength={160}/></label>
    <label className={s.field}>مرحلة الاستحقاق<select name="stage_due" defaultValue={template?.due_stage??"planning"}>{Object.entries(fields.stage.values).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label>
   </div>
   <label className={s.field}>وصف المتطلب<textarea name="description" rows={2} required maxLength={1500} defaultValue={template?.description}/></label>
   <label className={s.field}>معيار القبول<textarea name="acceptance" rows={2} required maxLength={1500} defaultValue={template?.acceptance}/></label>
   <label className={s.field}>الدليل المتوقع<input name="expected" required maxLength={1000} defaultValue={template?.expected_evidence}/></label>
   <label className={s.field}>مرجع من مكتبة المتطلبات المعتمدة<select name="catalog" defaultValue={template?.catalog_id??""}>
    <option value="">لا يوجد مرجع</option>{catalog.map(c=><option key={c.id} value={c.id}>{c.title_ar} · {c.requirement_code}</option>)}
   </select></label>
   <details className={s.disclosure}><summary>شروط الانطباق</summary>
    <p className={s.note}>يجب أن يتحقق كل حقل اخترت له قيمًا. داخل الحقل، تكفي مطابقة أي قيمة مختارة.</p>
    <div className={s.grid}>{fieldKeys.map(key=><fieldset className={s.conditions} key={key}>
      <legend>{fields[key].label}</legend>{Object.entries(fields[key].values).map(([k,v])=><label key={k}>
        <input type="checkbox" name={key} value={k} defaultChecked={template?.conditions[key]?.includes(k)??false}/> {v}
      </label>)}
    </fieldset>)}</div>
   </details>
   <div className={s.actions}><button className="roadmap-primary">حفظ كمسودة</button><button className="roadmap-secondary" type="button" onClick={close}>إلغاء</button></div>
  </LabeledForm>
 </div>;
}

