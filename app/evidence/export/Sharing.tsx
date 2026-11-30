"use client";

import { useEffect, useState } from "react";
import { command } from "./client";

export default function EvidenceExportSharing({id}:{id:number}){
  const [allowed,setAllowed]=useState<boolean|null>(null);
  const [draft,setDraft]=useState("");
  const [ready,setReady]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [saved,setSaved]=useState(false);
  useEffect(()=>{
    let active=true;
    void command<{allowed:boolean|null}>("share_get",{id}).then(value=>{
      if(active){setAllowed(value.allowed);setDraft(value.allowed==null?"":String(value.allowed));setReady(true);}
    }).catch(()=>{if(active)setError("لا يمكن تحديد مشاركة هذا الإصدار في حزمة ECC.");});
    return()=>{active=false;};
  },[id]);
  const save=async()=>{
    if(!ready||busy||!draft)return;
    setBusy(true);setSaved(false);setError("");
    try{const value=await command<{allowed:boolean}>("share_set",{id,allowed:draft==="true"});setAllowed(value.allowed);setSaved(true);}
    catch{setError("تعذر حفظ قرار المشاركة.");}
    finally{setBusy(false);}
  };
  return <section className="evidence-export-sharing">
    <h3>المشاركة في حزمة التدقيق</h3>
    <p>{ready?"لا يدخل الدليل في الحزمة الخارجية دون قرار صريح. القرار يخص هذا الإصدار فقط.":"جارٍ التحقق من قرار المشاركة…"}</p>
    {ready&&<div className="evidence-header-actions">
      <label><span className="sr-only">قرار مشاركة إصدار الدليل</span><select value={draft} disabled={busy} onChange={e=>{setDraft(e.target.value);setSaved(false);}}>
        <option value="" disabled={allowed!==null}>غير مصنّف</option><option value="true">مسموح للمشاركة مع المدقق</option><option value="false">مقيّد — لا يُصدّر</option>
      </select></label>
      <button type="button" className="evidence-button" disabled={busy||!draft||draft===String(allowed)} onClick={()=>void save()}>حفظ القرار</button>
    </div>}
    {saved&&<p role="status">تم حفظ قرار المشاركة.</p>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}
