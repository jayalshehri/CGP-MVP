import { useState } from "react";
import { formatRiyadhDate } from "@/lib/dates";
import { LEGACY_RISK, NFCRM_RISK, riskLevel } from "@/lib/register-methods";
import { hasFreshResidual, riskMethodLabel, riskStage, type RiskStage, type RiskExportRow } from "@/lib/risk-register";
import { isRiskTreatmentOverdue, riskNeedsAction } from "@/lib/operations-followup";
import s from "./dashboard.module.css";

export type DashboardRisk = RiskExportRow & {
  id:number; risk_title:string|null; risk_status:string; decision_review_date:string|null;
};
export const riskTitle=(r:DashboardRisk)=>r.risk_title || r.risk_description;
const ar=(n:number)=>n.toLocaleString("ar-EG");
const stages={inherent:"الكامن",residual:"المتبقي"};
const cards={
  high:"مخاطر متبقية مرتفعة فأعلى", late:"معالجات متأخرة",
  acceptance:"مخاطر جاهزة لقرار القبول", review:"مراجعات قبول مستحقة"
};
type Key=keyof typeof cards;
const cardKeys=Object.keys(cards) as Key[];
const levels=["منخفض جدًا","منخفض","متوسط","مرتفع","كارثي"];
const color=(level:string)=>[s.minimal,s.low,s.medium,s.high,s.critical][level==="حرج"?4:levels.indexOf(level)]??s.neutral;

export function currentStage(r:DashboardRisk,stage:RiskStage){
  const value=riskStage(r,stage);
  if(value.score===null || (stage==="residual" && r.current_assessed_at && !hasFreshResidual(r)))return null;
  return value;
}
export function readyToAccept(r:DashboardRisk){
  return riskNeedsAction(r)&&r.risk_method===NFCRM_RISK&&r.inherent_score!==null&&r.treatment_type==="accept"&&
    !!r.treatment_description?.trim()&&!!r.treatment_owner?.trim()&&r.residual_score!==null&&hasFreshResidual(r);
}
const reviewDue=(r:DashboardRisk,day:string)=>r.risk_status==="accepted"&&!!r.decision_review_date&&r.decision_review_date<=day;
export function matchesDashboard(r:DashboardRisk,key:string,day:string){
  if(r.risk_status==="closed")return false;
  switch(key){
    case "high":return ["مرتفع","كارثي","حرج"].includes(currentStage(r,"residual")?.level??"");
    case "late":return isRiskTreatmentOverdue(r,day);
    case "acceptance":return readyToAccept(r);
    case "review":return reviewDue(r,day);
  }
  const [kind,method,stage,l,i]=key.split(":");
  if(r.risk_method!==method || (stage!=="residual"&&stage!=="inherent"))return false;
  const value=currentStage(r,stage);
  return kind==="pending"?value===null:kind==="cell"&&value?.likelihood===Number(l)&&value.impact===Number(i);
}
export function dashboardLabel(key:string){
  if(key in cards)return cards[key as Key];
  const [kind,method,stage,l,i]=key.split(":");
  return [riskMethodLabel(method),stages[stage as RiskStage],kind==="pending"?"بانتظار التقييم أو التحقق":`احتمالية ${ar(+l)} × أثر ${ar(+i)}`].join(" · ");
}
function decisionReasons(r:DashboardRisk,day:string){
  const reasons:string[]=[];
  if(readyToAccept(r))reasons.push("توثيق قرار القبول بعد التحقق من الخطر المتبقي");
  if(reviewDue(r,day))reasons.push("حلّ موعد مراجعة القبول في "+formatRiyadhDate(r.decision_review_date));
  if(isRiskTreatmentOverdue(r,day))reasons.push("متابعة تأخر المعالجة المستحقة في "+formatRiyadhDate(r.action_due_date));
  return reasons;
}
export function RiskSummary({row:r}:{row:DashboardRisk}){
  const score=currentStage(r,"residual");
  return <dl className={s.facts}>{[
    ["مالك الخطر",r.risk_owner],["الخطر المتبقي",score?`${score.level} · ${ar(score.score!)} / ٢٥`:"بانتظار التقييم أو التحقق"],
    ["مسؤول المعالجة",r.treatment_owner],["موعد المعالجة",formatRiyadhDate(r.action_due_date)],
    ["خطة المعالجة",r.treatment_description],["الخطوة التالية",r.next_steps]
  ].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||"غير مسجّل"}</dd></div>)}</dl>;
}
type Props={rows:DashboardRisk[];day:string;selected:string;select:(key:string)=>void;open:(id:number)=>void;manage:boolean;accept:boolean;recordAcceptance:(id:number)=>void};
export default function Dashboard({rows,day,selected,select,open,manage,accept,recordAcceptance}:Props){
  const active=rows.filter(r=>r.risk_status!=="closed");
  const [chosenMethod,setMethod]=useState(""),[stage,setStage]=useState<RiskStage>("residual"),[expanded,setExpanded]=useState<number|null>(null),[all,setAll]=useState(false);
  const method=chosenMethod || (active.length&&active.every(r=>r.risk_method===LEGACY_RISK)?LEGACY_RISK:NFCRM_RISK);
  const pool=active.filter(r=>r.risk_method===method);
  const counts=Array.from({length:5},()=>Array<number>(5).fill(0));
  let rated=0;
  for(const r of pool){
    const v=currentStage(r,stage);
    if(v?.likelihood && v.impact){counts[v.likelihood-1][v.impact-1]++;rated++}
  }
  const queue=active.map(r=>({r,reasons:decisionReasons(r,day),score:currentStage(r,"residual")?.score??-1})).filter(x=>x.reasons.length)
    .sort((a,b)=>b.score-a.score||a.r.id-b.r.id);
  const changeMatrix=()=>{if(selected.startsWith("cell:")||selected.startsWith("pending:"))select("")};
  return <section className={s.dashboard} aria-label="لوحة مخاطر الأمن السيبراني">
    <div className={s.banner}><div><span>مدار · الأمن السيبراني</span><h2>لوحة المخاطر والقرارات</h2></div><span>المخاطر غير المغلقة · {ar(active.length)}</span></div>
    <div className={s.cards}>{cardKeys.map(key=><button type="button" key={key} aria-pressed={selected===key} onClick={()=>select(key)}><span>{cards[key]}</span><strong>{ar(active.filter(r=>matchesDashboard(r,key,day)).length)}</strong></button>)}</div>
    <div className={s.panels}><section className={s.panel}><header><h2>خريطة المخاطر</h2><div className={s.switcher}>{(["residual","inherent"] as const).map(k=><button type="button" key={k} aria-pressed={k===stage} onClick={()=>{setStage(k);changeMatrix()}}>{stages[k]}</button>)}</div></header>
    <label className={s.method}>منهجية التقييم <select value={method} onChange={e=>{setMethod(e.target.value);changeMatrix()}}>{[NFCRM_RISK,LEGACY_RISK].map(m=><option key={m} value={m}>{riskMethodLabel(m)} · {ar(active.filter(r=>r.risk_method===m).length)}</option>)}</select></label>
    <p>عدد المخاطر في كل خلية. اضغط لتصفيتها في السجل.</p>
    <div className={s.axis}>الاحتمالية ↑</div><table dir="ltr" className={s.matrix} aria-label="خريطة الاحتمالية والأثر خمسة في خمسة"><tbody>{[5,4,3,2,1].map(l=><tr key={l}><th scope="row">{ar(l)}</th>{[1,2,3,4,5].map(i=>{
      const key=`cell:${method}:${stage}:${l}:${i}`,level=riskLevel(l*i,method),n=counts[l-1][i-1];
      return <td key={i}><button type="button" className={color(level)} aria-pressed={selected===key} aria-label={`احتمالية ${ar(l)}، أثر ${ar(i)}، ${level}، عدد المخاطر ${ar(n)}`} onClick={()=>select(key)}>{n?ar(n):"–"}</button></td>
    })}</tr>)}</tbody><tfoot><tr><td/>{[1,2,3,4,5].map(i=><th scope="col" key={i}>{ar(i)}</th>)}</tr></tfoot></table>
    <div className={s.axisCenter}>الأثر · من ١ إلى ٥ باتجاه اليمين</div>
    <div className={s.legend}>{levels.map((level,i)=><span className={color(level)} key={level}>{i===4&&method===LEGACY_RISK?"حرج":level}</span>)}</div>
    <footer><span>على الخريطة {ar(rated)} من {ar(pool.length)}</span><button type="button" onClick={()=>select(`pending:${method}:${stage}`)}>بانتظار التقييم أو التحقق · {ar(pool.length-rated)}</button></footer></section>
    <section className={s.panel}><header><h2>{accept?"مخاطر تحتاج قراري":"مخاطر تحتاج متابعة القرار"}</h2><b className={s.count}>{ar(queue.length)}</b></header><p>المخاطر المستحقة للمتابعة، مرتبة حسب آخر درجة متبقية متاحة.</p>
    {!queue.length&&<p className={s.empty}>لا توجد حالات مستحقة ضمن السجلات المتاحة.</p>}
    {(all?queue:queue.slice(0,4)).map(({r,reasons})=><article className={s.item} key={r.id}><button type="button" aria-expanded={expanded===r.id} onClick={()=>setExpanded(expanded===r.id?null:r.id)}><b>{riskTitle(r)}</b><span>{reasons.join(" · ")}</span><small>{r.risk_owner} · <bdi>{r.risk_code}</bdi></small></button>
      {expanded===r.id&&<div><RiskSummary row={r}/><button type="button" onClick={()=>open(r.id)}>فتح السجل الكامل</button>{manage&&accept&&readyToAccept(r)&&<button type="button" onClick={()=>recordAcceptance(r.id)}>توثيق قرار القبول</button>}</div>}</article>)}
    {queue.length>4&&<button className={s.more} type="button" onClick={()=>setAll(!all)}>{all?"عرض أقل":`عرض جميع الحالات (${ar(queue.length)})`}</button>}</section></div>
  </section>
}
