"use client";
import { useState } from "react";
import { tprmMatch, tprmLabel, riskBand, type TprmSummary } from "@/lib/tprm-dashboard";
import s from "./third-parties.module.css";

const ar=(n:number)=>n.toLocaleString("ar-SA",{numberingSystem:"arab"});
const keys=["active","decisions","high","assessment","overdue","timing"];
export default function TprmDashboard({rows,selected,select,open}:{rows:TprmSummary[];selected:string;select:(k:string)=>void;open:(id:number)=>void}){
  const [matrix,setMatrix]=useState<"inherent"|"residual">("residual");
  const live=rows.filter(r=>tprmMatch(r,"active"));
  const count=(key:string)=>rows.filter(r=>tprmMatch(r,key)).length;
  const evaluated=live.filter(r=>r[matrix]).length;
  const needs=live.filter(r=>r.decision||r.overdue||r.timingGap);
  const ordered=[...needs].sort((a,b)=>Number(b.decision)-Number(a.decision)||Number(b.overdue)-Number(a.overdue)||String(a.due??"9999").localeCompare(b.due??"9999"));
  const tests=count("tests");
  return <section className={s.workspace} aria-label="لوحة مخاطر الأطراف الخارجية">
    <div className={s.overviewHead}><div><h2>نظرة تنفيذية</h2><p>NFCRM-1:2025 · ECC-2:2024 · CSCC-2:2026 · CCC-2:2024 عند الانطباق</p></div>
      {tests>0&&<button className={s.testChip} type="button" onClick={()=>select("tests")}>{ar(tests)} سجلات اختبارية مستبعدة</button>}</div>
    <div className={s.cards}>{keys.map(key=><button className={s.metric} data-tone={key} key={key} type="button" aria-pressed={selected===key} onClick={()=>select(key===selected?"":key)}>
      <span>{tprmLabel(key)}</span><strong>{key==="high"&&!live.some(r=>r.residual)?"—":ar(count(key))}</strong>
      <small>{({active:`${ar(new Set(live.map(r=>r.name)).size)} طرف خارجي`,decisions:"تقييمات مرسلة للمراجعة",high:"الخطر الأساسي المتحقق",assessment:"لم يبدأ / يحتاج إعادة تقييم",overdue:"مراجعات أو معالجات",timing:"الإسناد والخدمات المدارة"} as Record<string,string>)[key]}</small>
    </button>)}</div>
    <div className={s.dashboardGrid}>
      <section className={s.dashPanel}><div className={s.panelHeading}><div><h3>خريطة المخاطر ٥×٥</h3><small>{ar(evaluated)} من {ar(live.length)} خدمات · الخطر الأساسي</small></div><div className={s.switcher} role="group" aria-label="نوع الخطر">{(["residual","inherent"] as const).map(m=><button key={m} type="button" aria-pressed={matrix===m} onClick={()=>{setMatrix(m);if(/^(inherent|residual)-/.test(selected))select("");}}>{m==="residual"?"المتبقي المتحقق":"الكامن"}</button>)}</div></div>
        <div className={s.matrixWrap}><div className={s.matrixAxis}>الأثر ←</div><div className={s.matrixGrid}>
          <span/>{[1,2,3,4,5].map(i=><span key={i}>{ar(i)}</span>)}
          {[5,4,3,2,1].map(l=><div className={s.matrixRow} key={l}><span>{ar(l)}</span>{[1,2,3,4,5].map(i=>{const key=`${matrix}-${l}-${i}`,n=count(key);return <button type="button" key={i} className={s.cell} data-band={riskBand(l*i)} aria-label={tprmLabel(key)+" · "+ar(n)} title={`درجة ${l*i}/25 · ${n} خدمات`} aria-pressed={selected===key} onClick={()=>select(selected===key?"":key)}>{n?ar(n):"–"}</button>})}</div>)}
        </div><div className={s.axisBottom}>الاحتمالية على المحور الرأسي</div></div>
        <div className={s.legend}>{[["veryLow","منخفض جدًا"],["low","منخفض"],["medium","متوسط"],["high","مرتفع"],["catastrophic","كارثي"]].map(([k,v])=><span key={k}><i data-band={k}/>{v}</span>)}</div>
        {!evaluated&&<p className={s.muted}>لا توجد درجات {matrix==="residual"?"متبقية متحققة":"كامنة حديثة"} في السجل الفعلي.</p>}
      </section>
      <section className={s.dashPanel}><div className={s.panelHeading}><div><h3>القرارات والمتابعة</h3><small>الأولوية للإجراءات التي تحتاج تدخلاً</small></div><span className={s.counter}>{ar(needs.length)}</span></div>
        {ordered.length?<div className={s.queue}>{ordered.slice(0,5).map(r=><button type="button" className={s.queueItem} key={r.id} onClick={()=>open(r.id)}><span><b>{r.service}</b><small>{r.name} · {r.owner}</small></span><span className={s.queueTag}>{r.decision?"بانتظار القرار":r.overdue?"متابعة مستحقة":"فجوة توقيت"}</span></button>)}</div>:<div className={s.emptyQueue}><strong>لا توجد قرارات أو متابعات مستحقة</strong><span>{live.length?"تعكس اللوحة السجل الفعلي فقط.":"أضف خدمة فعلية لبدء التقييم ومتابعة القرارات."}</span></div>}
        <div className={s.followMetrics}>{["evidence","actions"].map(k=><button type="button" key={k} aria-pressed={selected===k} onClick={()=>select(selected===k?"":k)}><strong>{ar(count(k))}</strong><span>{tprmLabel(k)}</span></button>)}</div>
      </section>
    </div>
    <details className={s.nca}><summary>مرجعية الهيئة ومتطلبات التقييم</summary><div><span><b>ECC 1-5-3-3</b> التقييم أثناء التخطيط للحصول على الخدمة.</span><span><b>ECC 4-1-1 · 4-1-2</b> متطلبات التعاقد المعتمدة، السرية، الحذف، الإبلاغ والالتزام.</span><span><b>ECC 4-1-3-1 · 4-1-3-2</b> تقييم الإسناد والخدمات المدارة قبل التوقيع وتحقق موقع التشغيل عن بُعد.</span><span><b>ECC 4-1-4</b> مراجعة دورية لمتطلبات الأطراف الخارجية.</span><span><b>ECC 4-2 · CCC</b> حماية وعزل البيانات عند استخدام الحوسبة السحابية.</span><span><b>CSCC-2:2026 4-1 · 4-2</b> المسح الأمني، الجهات الوطنية وموقع الاستضافة للأنظمة الحساسة.</span></div><p>الربط بالضوابط والأدلة يدعم التقييم ولا يمثل اعتمادًا من الهيئة أو إثباتًا تلقائيًا للالتزام.</p></details>
  </section>;
}
