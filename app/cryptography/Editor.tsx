import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { riyadhIsoDate } from "@/lib/dates";
import ui from "@/components/registers/register.module.css";
import { classifications, kinds, levels, priorities, quantum, requiredSections, result, statuses,
  type Assessment, type Data, type Info, type Rating } from "./assessment";
import { pageUrl, sections } from "./standard";
import s from "./crypto.module.css";

const steps = ["معلومات الاستخدام","التقييم الفني","النتيجة والمعالجة"];
const initial:Info = {
  name:"", owner:"", classification:"", scope:"", kind:"tls", level:"basic", quantum:"unknown",
  protocol:"", algorithm:"", keyLength:"", exchange:"", management:"", proof:"", remarks:"",
  ratings:{}, extra:[], priority:"medium", action:"", assignee:"", due:""
};

function options(labels:Record<string,string>) {
  return Object.entries(labels).map(([code,label])=><option key={code} value={code}>{label}</option>);
}

export function Findings({row,data}:{row:Assessment;data:Data}) {
  const check=result(row,data,riyadhIsoDate());
  return <>
    <div className={s.summary}>
      <strong className={s[check.status]}>{statuses[check.status]}</strong>
      <span>الأمان ضد الحوسبة الكمية · {check.qReady?"موثّق":row.details.quantum==="none"?"بحاجة إلى معالجة":"يتطلب تحققًا"}</span>
    </div>
    {check.issues.map(issue=><p key={issue.id} className={s.warn}><bdi>{issue.id}</bdi> · {issue.text}</p>)}
    {check.applicable.filter(([id])=>row.details.ratings[id]!=="pass").map(([id,page,title])=>
      <div className={s.line} key={id}>
        <a href={pageUrl(page)} target="_blank" rel="noreferrer"><bdi>{id}</bdi> · {title}</a>
        <span>{statuses[row.details.ratings[id] || "pending"]}</span>
      </div>)}
    {check.status==="pending" && <p className={s.hint}>تتطلب المطابقة اكتمال مراجعة الأقسام وتحديد آلية الحماية الكمية وتوثيق دليل ساري.</p>}
  </>;
}

type Props = {data:Data; previous?:Assessment; assetId:number|null; cancel:()=>void; saved:(row:Assessment)=>void; refreshEvidence:()=>Promise<void>};
export default function Editor({data,previous,assetId,cancel,saved,refreshEvidence}:Props) {
  const [step,setStep]=useState(0);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [row,setRow]=useState<Assessment>(()=>{
    const asset=data.assets.find(a=>a.id===assetId);
    return {
      id:crypto.randomUUID(), usage_id:previous?.usage_id ?? crypto.randomUUID(),
      revision:(previous?.revision??0)+1, asset_id:previous?.asset_id??assetId, created_at:"",
      evidence_id:previous?.evidence_id??null, project_id:previous?.project_id??null, risk_id:previous?.risk_id??null,
      details:previous?{...previous.details,ratings:{}}:{...initial, owner:asset?.technical_owner||asset?.business_owner||"",
        classification:classifications[asset?.data_classification??""]||""}
    };
  });
  const heading=useRef<HTMLHeadingElement>(null);
  const saving=useRef(false);
  const d=row.details;
  const asset=data.assets.find(a=>a.id===row.asset_id);
  const mandatory=requiredSections(d);
  const check=result(row,data,riyadhIsoDate());
  function change(patch:Partial<Info>) {
    setRow({...row,details:{...d,...patch}});
  }
  function field(key:keyof Omit<Info,"extra"|"ratings">,label:string,placeholder="",required=true) {
    return <label>{label}<input dir="auto" required={required} maxLength={240} value={d[key]} placeholder={placeholder}
      onChange={e=>change({[key]:e.target.value})}/></label>;
  }
  function move(next:number) {
    setStep(next);
    setError("");
    requestAnimationFrame(()=>heading.current?.focus());
  }
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving.current) return;
    for (const input of e.currentTarget.querySelectorAll<HTMLInputElement>("input[required],textarea[required]")) {
      if (!input.value.trim()) { input.focus(); setError("أكمل الحقول المطلوبة."); return; }
    }
    if (!asset) {setError("اختر أصلًا من السجل."); return;}
    if (step===1 && check.issues.length && !d.remarks.trim()) {
      setError("وثّق الفجوات في ملاحظات التحقق.");
      return;
    }
    if (step<2) {move(step+1);return;}
    saving.current=true;
    setBusy(true);
    setError("");
    try {
      const payload={
        id:row.id, usage_id:row.usage_id, revision:row.revision, asset_id:row.asset_id,
        project_id:row.project_id, evidence_id:row.evidence_id, risk_id:row.risk_id,
        details:{...d, ...(check.status==="pass" && {action:"",assignee:"",due:""}),
          ratings:Object.fromEntries(check.applicable.map(([id])=>[id,d.ratings[id]||"pending"]))}
      };
      const written=await supabase.from("crypto_assessments").insert(payload).select().single();
      if (written.error?.code==="23505") {
        const existing=await supabase.from("crypto_assessments").select().eq("id",row.id).maybeSingle();
        if (existing.data) {saved(existing.data);return;}
        setError("حُفظت مراجعة أحدث. حدّث الصفحة وافتح آخر مراجعة.");
      } else if (written.error) setError("تعذّر حفظ التقييم. تحقق من صلاحياتك والروابط المحددة ثم أعد المحاولة.");
      else saved(written.data);
    } catch {setError("تعذّر الاتصال. يمكنك إعادة المحاولة.");}
    finally {saving.current=false;setBusy(false);}
  }
  return <form className={s.card} onSubmit={submit}>
    <ol className={s.steps}>{steps.map((label,i)=>
      <li key={label} aria-current={step===i?"step":undefined}><b>{i+1}</b>{label}</li>)}</ol>
    <h2 tabIndex={-1} ref={heading}>{steps[step]}{step>0 && " · "+d.name}</h2>
    <fieldset key={step} disabled={busy} className={s.frame}>
      {step===0 && <div className={s.grid}>
        <label>الأصل المرتبط<select required disabled={!!previous} value={row.asset_id??""} onChange={e=>{
          const chosen=data.assets.find(a=>a.id===Number(e.target.value));
          setRow({...row,asset_id:chosen?.id??null,risk_id:null,details:{...d,
            owner:chosen?.technical_owner||chosen?.business_owner||"",
            classification:classifications[chosen?.data_classification??""]||""}});
        }}>
          <option value="">اختر من سجل الأصول</option>
          {data.assets.map(a=><option key={a.id} value={a.id}>{a.name_ar} · {a.asset_code}</option>)}
        </select></label>
        {field("name","اسم الاستخدام","مثال · اتصال بوابة الخدمات بقاعدة البيانات")}
        <label>نوع الاستخدام<select value={d.kind} onChange={e=>change({kind:e.target.value as Info["kind"],ratings:{},extra:[],protocol:""})}>{options(kinds)}</select></label>
        {field("owner","المسؤول عن الاستخدام")}
        {field("classification","تصنيف البيانات")}
        <label>النطاق<select required value={d.scope} onChange={e=>change({scope:e.target.value})}>
          <option value="">اختر النطاق</option>{["داخلي","خارجي","داخلي وخارجي","معزول"].map(x=><option key={x}>{x}</option>)}
        </select></label>
        <label>مستوى الحماية المطلوب<select value={d.level} onChange={e=>change({level:e.target.value as Info["level"],ratings:{}})}>{options(levels)}</select></label>
        <p className={s.hint}>راجع المستوى حسب الحساسية وتقييم المخاطر. تتطلب كل مراجعة جديدة إعادة التحقق من الأقسام.</p>
      </div>}
      {step===1 && <>
        <div className={s.grid}>
          {field("protocol","البروتوكول أو التقنية والإصدار","مثال · TLS 1.3")}
          {field("algorithm","الخوارزمية ونمط التشغيل","مثال · AES-GCM")}
          {field("keyLength","طول المفتاح بالبت","مثال · 256")}
          {field("exchange","آلية التبادل أو إنشاء المفاتيح")}
          {field("management","إدارة المفاتيح وحمايتها","اسم الحل أو مرجع الإجراء")}
          <label>الحماية المطبقة ضد الحوسبة الكمية<select value={d.quantum}
            onChange={e=>change({quantum:e.target.value as Info["quantum"],ratings:{...d.ratings,"2-5":"pending","4-1":"pending","5-1":"pending"}})}>
            {options(quantum)}</select></label>
        </div>
        {check.issues.map(issue=><p key={issue.id} className={s.warn}><bdi>{issue.id}</bdi> · {issue.text}</p>)}
        <h3>التحقق من الأقسام المنطبقة</h3>
        <p className={s.hint}>راجع البنود الفرعية في مرجع كل قسم. تُسجّل النتيجة للقسم كاملًا. وثّق آليات الحماية دون إدخال أي مفتاح سري.</p>
        {check.applicable.map(([id,page,title,prompt])=>
          <div key={id} className={s.question}>
            <div><a href={pageUrl(page)} target="_blank" rel="noreferrer"><bdi>{id}</bdi> · {title} ↗</a>
              <p>{prompt}</p></div>
            <select aria-label={title} value={d.ratings[id]??"pending"}
              onChange={e=>change({ratings:{...d.ratings,[id]:e.target.value as Rating}})}>{options(statuses)}</select>
          </div>)}
        <details><summary>تحديد أقسام إضافية</summary>
          <div className={s.grid}>{sections.filter(([id])=>!mandatory.has(id)).map(([id,,label])=>
            <label className={s.checkbox} key={id}><input type="checkbox" checked={d.extra.includes(id)}
              onChange={e=>change({extra:e.target.checked?[...d.extra,id]:d.extra.filter(k=>k!==id)})}/>
              <bdi>{id}</bdi> {label}</label>)}</div>
        </details>
        <h3>أدلة التقييم</h3>
        <p className={s.hint}>ارفع الدليل على الضابط المعني في نافذة مستقلة ثم حدّث القائمة لاختياره.</p>
        <div className={s.actions}>
          {data.controls.map(c=><a key={c.id} className={ui.chip} href={"/controls/"+c.id+"/evidence/new"}
            target="_blank" rel="noreferrer" title={c.title_ar}>رفع دليل · <bdi>ECC {c.control_code}</bdi> ↗</a>)}
          <button type="button" className={ui.secondary} onClick={async()=>{
            setBusy(true);setError("");
            try {await refreshEvidence();}
            catch {setError("تعذّر تحديث قائمة الأدلة.");}
            finally {setBusy(false);}
          }}>تحديث الأدلة</button>
        </div>
        <div className={s.grid}>
          <label>دليل من سجل الأدلة<select value={row.evidence_id??""} onChange={e=>setRow({...row,evidence_id:Number(e.target.value)||null})}>
            <option value="">اختر دليلًا مسجلًا</option>
            {data.evidence.filter(e=>e.is_current||e.id===row.evidence_id).map(e=>
              <option key={e.id} value={e.id}>{e.evidence_name} · {e.id}</option>)}
          </select></label>
          {field("proof","مرجع دليل داخلي إضافي","رقم محضر التحقق أو مرجع التقرير",false)}
        </div>
        <label>ملاحظات التحقق وأرقام البنود المتأثرة<textarea maxLength={1800} rows={3} value={d.remarks}
          onChange={e=>change({remarks:e.target.value})} required={check.gap}/></label>
      </>}
      {step===2 && <>
        <Findings row={row} data={data}/>
        {check.gap && <>
          <h3>خطة المعالجة</h3>
          <label>الإجراء المطلوب<textarea required rows={2} maxLength={1000} value={d.action} onChange={e=>change({action:e.target.value})}/></label>
          <div className={s.grid}>
            {field("assignee","مسؤول المعالجة")}
            <label>تاريخ الاستحقاق<input type="date" required value={d.due} onChange={e=>change({due:e.target.value})}/></label>
            <label>أولوية المعالجة<select value={d.priority} onChange={e=>change({priority:e.target.value as Info["priority"]})}>{options(priorities)}</select></label>
          </div>
        </>}
        <div className={s.grid}>
          <label>المشروع المرتبط<select value={row.project_id??""} onChange={e=>setRow({...row,project_id:Number(e.target.value)||null})}>
            <option value="">بدون ربط</option>{data.projects.map(p=><option key={p.id} value={p.id}>{p.project_code} · {p.name_ar}</option>)}
          </select></label>
          <label>خطر مسجّل على الأصل<select value={row.risk_id??""} onChange={e=>setRow({...row,risk_id:Number(e.target.value)||null})}>
            <option value="">بدون ربط</option>{data.risks.filter(r=>r.asset_id===row.asset_id).map(r=><option key={r.id} value={r.id}>{r.risk_code} · {r.risk_title}</option>)}
          </select></label>
        </div>
      </>}
      {error && <p role="alert" className={s.warn}>{error}</p>}
      <div className={s.actions}>
        <button className={ui.primary} type="submit">{busy?"جارٍ الحفظ…":step===2?"حفظ التقييم":"التالي"}</button>
        {step>0 && <button className={ui.secondary} type="button" onClick={()=>move(step-1)}>السابق</button>}
        <button type="button" className={ui.secondary} onClick={cancel}>إلغاء</button>
        {!data.assets.length && <Link href="/assets">سجّل أصلًا أولًا</Link>}
      </div>
    </fieldset>
  </form>;
}
