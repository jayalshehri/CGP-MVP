import { useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import { riyadhIsoDate, formatRiyadhDate } from "@/lib/dates";
import ui from "@/components/registers/register.module.css";
import { classifications,classRank,dataStates,kinds,levels,materialStatus,type Data,type Usage,type Material } from "./assessment";
import s from "./crypto.module.css";

function opts(values:Record<string,string>){return Object.entries(values).map(([id,label])=><option key={id} value={id}>{label}</option>);}
export function InventoryForm({data,assetId,cancel,saved}:{data:Data;assetId:number|null;cancel:()=>void;saved:(u:Usage)=>void}){
  const [asset,setAsset]=useState(assetId||0), [classification,setClass]=useState(data.assets.find(a=>a.id===assetId)?.data_classification||"");
  const [cloud,setCloud]=useState(false),[level,setLevel]=useState<Usage["level"]>("basic"),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const chosen=data.assets.find(a=>a.id===asset);
  const advanced=cloud||Math.max(classRank[classification]||0,classRank[chosen?.data_classification||""]||0)>=3;
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault();setBusy(true);setError("");
    const f=new FormData(e.currentTarget);
    try{
      const {data:row,error:err}=await supabase.from("crypto_usages").insert({
        asset_id:asset,name:String(f.get("name")).trim(),owner:String(f.get("owner")).trim(),kind:f.get("kind"),
        classification,scope:f.get("scope"),level:advanced?"advanced":level,cloud,sensitive:f.has("sensitive"),
        data_state:f.get("data_state"),is_test:f.has("is_test"),rationale:String(f.get("rationale")).trim()
      }).select().single();
      if(err)throw err;saved(row);
    }catch{setError("تعذّر حفظ الاستخدام. تحقق من صلاحياتك والحقول المطلوبة.");}finally{setBusy(false);}
  }
  return <form className={s.card} onSubmit={submit}><h2>حصر استخدام تشفير</h2>
    <p className={s.hint}>سجّل الاستخدام أولًا، ثم قيّم الإعداد الفعلي. لا تُدخل مفاتيح سرية أو كلمات مرور.</p>
    <fieldset disabled={busy} className={s.frame}><div className={s.grid}>
      <label>الأصل<select required value={asset||""} onChange={e=>{const id=Number(e.target.value);setAsset(id);setClass(data.assets.find(a=>a.id===id)?.data_classification||"");}}><option value="">اختر أصلًا</option>{data.assets.map(a=><option value={a.id} key={a.id}>{a.asset_code} · {a.name_ar}</option>)}</select></label>
      <label>اسم الاستخدام<input required name="name" maxLength={200} placeholder="مثل تشفير بوابة الخدمات"/></label>
      <label>المالك المسؤول<input key={asset} required name="owner" maxLength={150} defaultValue={chosen?.technical_owner||chosen?.business_owner||""}/></label>
      <label>نوع الاستخدام<select name="kind">{opts(kinds)}</select></label>
      <label>تصنيف البيانات<select value={classification} onChange={e=>setClass(e.target.value)}><option value="">غير محدد</option>{Object.entries(classifications).filter(([id])=>classRank[id]>=(classRank[chosen?.data_classification||""]||0)).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
      <label>حالة البيانات<select name="data_state">{opts(dataStates)}</select></label>
      <label>النطاق<select name="scope">{["داخلي","خارجي","داخلي وخارجي","معزول"].map(v=><option key={v}>{v}</option>)}</select></label>
      <label>المستوى المطلوب<select disabled={advanced} value={advanced?"advanced":level} onChange={e=>setLevel(e.target.value as Usage["level"])}>{opts(levels)}</select></label>
      <label className={s.checkbox}><input type="checkbox" checked={cloud} onChange={e=>setCloud(e.target.checked)}/>استخدام سحابي (CCC)</label>
      <label className={s.checkbox}><input type="checkbox" name="sensitive"/>نظام حساس (CSCC)</label>
      <label className={s.checkbox}><input type="checkbox" name="is_test"/>بيانات اختبار · مستبعدة من المؤشرات الفعلية</label>
      <label>مبرر المستوى والنطاق<textarea name="rationale" required maxLength={1000} rows={2}/></label>
    </div>
    {!chosen?.data_classification&&asset>0&&<p className={s.warn}>تصنيف الأصل غير محدد. يمكن حصر الاستخدام لكن لن يُعتمد تقييمه قبل استكمال التصنيف.</p>}
    {error&&<p role="alert" className={s.warn}>{error}</p>}<div className={s.actions}><button className={ui.primary} type="submit">{busy?"جارٍ الحفظ…":"حفظ الاستخدام"}</button><button type="button" className={ui.secondary} onClick={cancel}>إلغاء</button></div></fieldset>
  </form>;
}
const roles:Record<string,string>={root:"جذر CA",intermediate:"وسيط CA",end:"شهادة طرف نهائي",private:"مفتاح خاص",symmetric:"مفتاح متماثل"};
const lifecycle:Record<string,string>={active:"نشط",retired:"مستبعد",revoked:"ملغى",destroyed:"متلف"};
export function Materials({data,test,assetId,update}:{data:Data;test:boolean;assetId:number|null;update:(m:Material,replace?:boolean)=>void}){
  const usages=data.usages.filter(u=>u.is_test===test&&(!assetId||u.asset_id===assetId));
  const [editing,setEditing]=useState(false),[existing,setExisting]=useState<Material>(),[type,setType]=useState<Material["type"]>("certificate"),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const today=riyadhIsoDate();
  const materials=data.materials.filter(m=>usages.some(u=>u.id===m.usage_id));
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault();setBusy(true);setError("");
    const f=new FormData(e.currentTarget);
    const payload={usage_id:f.get("usage_id"),name:String(f.get("name")).trim(),type,role:f.get("role"),algorithm:String(f.get("algorithm")).trim(),
      protection:f.get("protection"),starts_on:f.get("starts_on"),expires_on:f.get("expires_on"),lifecycle:f.get("lifecycle"),evidence_id:Number(f.get("evidence_id"))||null};
    if(String(payload.expires_on)<=String(payload.starts_on)){setError("تاريخ الانتهاء يجب أن يلي تاريخ البدء.");setBusy(false);return;}
    try{
      const req=existing?supabase.from("crypto_materials").update(Object.fromEntries(Object.entries(payload).filter(([key])=>key!=="usage_id"))).eq("id",existing.id):supabase.from("crypto_materials").insert(payload);
      const {data:row,error:err}=await req.select().single();if(err)throw err;
      update(row,!!existing);setEditing(false);setExisting(undefined);
    }catch{setError("تعذّر حفظ السجل. تحقق من البيانات والصلاحيات.");}finally{setBusy(false);}
  }
  return <section className={s.card}>
    <div className={s.bar}><h2>المفاتيح والشهادات</h2>{data.manage&&usages.length>0&&<button className={ui.primary} onClick={()=>{setExisting(undefined);setType("certificate");setEditing(true);setError("");}}>＋ إضافة سجل</button>}</div>
    <p className={s.hint}>حصر وصلاحية ودورة حياة · NCS 5-1 و5-2 و6-1 و6-2. بيانات وصفية فقط؛ لا يُخزّن مدار المفتاح أو محتوى الشهادة أو الأسرار.</p>
    <div className={s.miniStats}><span>المفاتيح <b>{materials.filter(x=>x.type==="key").length}</b></span><span>الشهادات <b>{materials.filter(x=>x.type==="certificate").length}</b></span><span>تنبيهات <b>{materials.filter(x=>["fail","partial"].includes(materialStatus(x,usages.find(u=>u.id===x.usage_id),data,today).status)).length}</b></span></div>
    {editing&&<form onSubmit={save}><fieldset disabled={busy} className={s.frame}><div className={s.grid}>
      <label>الاستخدام<select name="usage_id" required disabled={!!existing} defaultValue={existing?.usage_id||""}><option value="">اختر استخدامًا</option>{usages.map(u=><option value={u.id} key={u.id}>{u.name}</option>)}</select></label>
      <label>الاسم / المعرّف المرجعي<input name="name" required maxLength={150} defaultValue={existing?.name}/></label>
      <label>النوع<select value={type} onChange={e=>setType(e.target.value as Material["type"])}><option value="certificate">شهادة</option><option value="key">مفتاح</option></select></label>
      <label>الدور<select key={type} name="role" defaultValue={existing?.type===type?existing.role:undefined}>{opts(Object.fromEntries(Object.entries(roles).filter(([k])=>type==="certificate"?["root","intermediate","end"].includes(k):["private","symmetric"].includes(k))))}</select></label>
      <label>الخوارزمية والمعاملات<input name="algorithm" required maxLength={150} defaultValue={existing?.algorithm} placeholder="RSA-4096 أو ML-DSA-87"/></label>
      <label>وسيلة الحماية<select name="protection" defaultValue={existing?.protection}>{opts({hsm:"HSM",software:"برمجية",unknown:"غير محددة"})}</select></label>
      <label>تاريخ التفعيل<input type="date" name="starts_on" required defaultValue={existing?.starts_on}/></label><label>تاريخ الانتهاء أو التدوير<input type="date" name="expires_on" required defaultValue={existing?.expires_on}/></label>
      <label>حالة دورة الحياة<select name="lifecycle" defaultValue={existing?.lifecycle}>{opts(lifecycle)}</select></label>
      <label>الدليل المرتبط<select name="evidence_id" defaultValue={existing?.evidence_id||""}><option value="">بدون دليل</option>{data.evidence.filter(e=>data.controls.some(c=>c.id===e.control_id)&&e.is_current).map(e=><option key={e.id} value={e.id}>{e.evidence_name}</option>)}</select></label>
    </div>{error&&<p role="alert" className={s.warn}>{error}</p>}<div className={s.actions}><button className={ui.primary} type="submit">{busy?"جارٍ الحفظ…":"حفظ"}</button><button className={ui.secondary} type="button" onClick={()=>setEditing(false)}>إلغاء</button></div></fieldset></form>}
    {!materials.length&&<p className={s.hint}>{usages.length?"أضف أول مفتاح أو شهادة مرتبطة باستخدام مسجل.":"ابدأ بحصر استخدام تشفير لربط مفاتيحه وشهاداته."}</p>}
    {materials.map(m=>{const u=usages.find(x=>x.id===m.usage_id),st=materialStatus(m,u,data,today);return <div key={m.id} className={s.entry}><span><strong>{m.name}</strong><small>{u?.name} · {roles[m.role]}</small></span><span dir="auto">{m.algorithm}<small>{lifecycle[m.lifecycle]} · {m.protection}</small></span><span>{formatRiyadhDate(m.expires_on)}<small>انتهاء / تدوير</small></span><div><b className={s[st.status]}>{st.label}</b>{data.manage&&<button className={ui.chip} onClick={()=>{setExisting(m);setType(m.type);setEditing(true);setError("");}}>تعديل</button>}</div></div>;})}
  </section>;
}
