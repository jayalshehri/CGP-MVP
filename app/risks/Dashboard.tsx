import { useState } from "react";
import { formatRiyadhDate } from "@/lib/dates";
import { NFCRM_RISK, riskLevel } from "@/lib/register-methods";
import { hasFreshResidual, riskMethodLabel, riskStage, type RiskStage, type RiskExportRow } from "@/lib/risk-register";
import { isRiskTreatmentOverdue, riskNeedsAction } from "@/lib/operations-followup";
import s from "./dashboard.module.css";

export type DashboardRisk = RiskExportRow & {
  id:number; risk_title:string|null; risk_status:string; decision_review_date:string|null;
  is_test?:boolean; responsible_department?:string|null; assessment_trigger?:string|null; trigger_reference?:string|null;
};
export type Appetite = {id:number;max_score:number;approval_reference:string;approved_on:string};
export type TrendPoint = {month:string;active:number|null;latest_high:number|null;residual_high:number|null;pending:number|null};
export const assessmentTriggers:Record<string,string> = {
  technical_project:"مشروع تقني", major_change:"تغيير جوهري في البنية التقنية", third_party:"خدمة طرف خارجي",
  new_service:"منتج أو خدمة تقنية جديدة", periodic_review:"مراجعة دورية", incident:"حادثة أو تهديد أو ثغرة", other:"سبب آخر"
};
export const mandatoryTrigger=(v:string|null|undefined)=>["technical_project","major_change","third_party","new_service"].includes(v??"");
export const riskTitle=(r:DashboardRisk)=>r.risk_title || r.risk_description;
export const department=(r:DashboardRisk)=>r.responsible_department?.trim()||"غير محددة";
const ar=(n:number)=>n.toLocaleString("ar-EG");
const pct=(n:number,d:number)=>d?ar(Math.round(n*100/d))+"٪":"—";
const stages={inherent:"الكامن",residual:"المتبقي"};
const cards={
  active:"المخاطر النشطة", high:"المتبقي المرتفع والكارثي", awaiting:"بانتظار تقييم المتبقي",
  late:"معالجات متأخرة", outside:"خارج مستوى القبول", acceptance:"جاهزة لتوثيق القبول", review:"مراجعات قبول مستحقة",
  "latest-high":"مرتفعة فأعلى · آخر تقييم", "plan-missing":"بانتظار خطة مكتملة", "plan-verified":"متبقي متاح", "plan-progress":"خطة بانتظار التحقق", "tests":"سجلات اختبارية", "legacy":"تحتاج إعادة تقييم وفق NFCRM"
};
const levels=["منخفض جدًا","منخفض","متوسط","مرتفع","كارثي"];
const color=(level:string)=>[s.minimal,s.low,s.medium,s.high,s.critical][level==="حرج"?4:levels.indexOf(level)]??s.neutral;
const highLevel=(level:string|undefined)=>["مرتفع","كارثي","حرج"].includes(level??"");
const completePlan=(r:DashboardRisk)=>!!r.treatment_type&&!!r.treatment_description?.trim()&&!!r.treatment_owner?.trim()&&!!r.action_due_date;
export function currentStage(r:DashboardRisk,stage:RiskStage){
  const value=riskStage(r,stage);
  if(value.score===null || (stage==="residual" && (r.risk_method===NFCRM_RISK ? !hasFreshResidual(r) : !!r.current_assessed_at&&!hasFreshResidual(r))))return null;
  return value;
}
export function approvedStage(r:DashboardRisk,stage:RiskStage){return r.risk_method===NFCRM_RISK?currentStage(r,stage):null}
export function latestStage(r:DashboardRisk){return approvedStage(r,"residual")??approvedStage(r,"inherent")}
export function outsideAppetite(r:DashboardRisk,appetite:Appetite|null|undefined){
  const score=currentStage(r,"residual")?.score;
  return !!appetite&&r.risk_method===NFCRM_RISK&&score!=null&&score>appetite.max_score;
}
export function readyToAccept(r:DashboardRisk){
  return !r.is_test&&riskNeedsAction(r)&&r.risk_method===NFCRM_RISK&&r.inherent_score!==null&&r.treatment_type==="accept"&&
    !!r.treatment_description?.trim()&&!!r.treatment_owner?.trim()&&r.residual_score!==null&&hasFreshResidual(r);
}
const reviewDue=(r:DashboardRisk,day:string)=>r.risk_status==="accepted"&&!!r.decision_review_date&&r.decision_review_date<=day;
export function matchesDashboard(r:DashboardRisk,key:string,day:string,appetite?:Appetite|null){
  if(key==="tests")return !!r.is_test;
  if(r.is_test||r.risk_status==="closed")return false;
  switch(key){
    case "active":return true;
    case "high":return highLevel(approvedStage(r,"residual")?.level);
    case "awaiting":return !approvedStage(r,"residual");
    case "legacy":return r.risk_method!==NFCRM_RISK;
    case "late":return isRiskTreatmentOverdue(r,day);
    case "acceptance":return readyToAccept(r);
    case "review":return reviewDue(r,day);
    case "outside":return outsideAppetite(r,appetite);
    case "latest-high":return highLevel(latestStage(r)?.level);
    case "plan-missing":return !completePlan(r);
    case "plan-verified":return !!approvedStage(r,"residual");
    case "plan-progress":return completePlan(r)&&!approvedStage(r,"residual");
  }
  if(key.startsWith("department:"))return department(r)===key.slice("department:".length);
  const [kind,method,stage,l,i]=key.split(":");
  if(method!==NFCRM_RISK||r.risk_method!==method || (stage!=="residual"&&stage!=="inherent"))return false;
  const value=currentStage(r,stage);
  return kind==="pending"?value===null:kind==="cell"&&value?.likelihood===Number(l)&&value.impact===Number(i);
}
export function dashboardLabel(key:string){
  if(key in cards)return cards[key as keyof typeof cards];
  if(key.startsWith("department:"))return "الإدارة المسؤولة · "+key.slice("department:".length);
  const [kind,method,stage,l,i]=key.split(":");
  return [riskMethodLabel(method),stages[stage as RiskStage],kind==="pending"?"بانتظار التقييم أو التحقق":`احتمالية ${ar(+l)} × أثر ${ar(+i)}`].join(" · ");
}
export function decisionReasons(r:DashboardRisk,day:string,appetite?:Appetite|null){
  const reasons:string[]=[];
  if(r.is_test||r.risk_status==="closed")return reasons;
  const residual=approvedStage(r,"residual");
  if(r.risk_method!==NFCRM_RISK)reasons.push("يحتاج إعادة تقييم وفق NFCRM-1:2025");
  if(outsideAppetite(r,appetite))reasons.push(r.risk_status==="accepted"?"متبقي خارج مستوى القبول · قبول مسجّل":"خارج مستوى القبول · يتطلب قرارًا أو معالجة إضافية");
  if(highLevel(latestStage(r)?.level))reasons.push(residual?"مخاطر مرتفعة وفق التقييم المتبقي":"مخاطر كامنة مرتفعة · المتبقي غير متاح");
  if(readyToAccept(r))reasons.push("توثيق قرار القبول من صاحب الصلاحية");
  if(reviewDue(r,day))reasons.push("استحقت مراجعة القبول");
  if(isRiskTreatmentOverdue(r,day))reasons.push("تأخرت المعالجة منذ "+formatRiyadhDate(r.action_due_date));
  if(riskNeedsAction(r)&&!completePlan(r)&&highLevel(latestStage(r)?.level))reasons.push("خطة المعالجة أو المسؤول أو الموعد غير مكتمل");
  return reasons;
}
export function RiskSummary({row:r}:{row:DashboardRisk}){
  const score=currentStage(r,"residual");
  return <dl className={s.facts}>{[
    ["مالك الخطر",r.risk_owner],["الإدارة المسؤولة",department(r)],
    ["الخطر المتبقي",score?`${r.risk_method!==NFCRM_RISK?"تقييم سابق · ":""}${score.level} · ${ar(score.score!)} / ٢٥`:"بانتظار التقييم أو التحقق"],
    ["مسؤول المعالجة",r.treatment_owner],["موعد المعالجة",formatRiyadhDate(r.action_due_date)],
    ["خطة المعالجة",r.treatment_description],["الخطوة التالية",r.next_steps]
  ].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||"غير مسجّل"}</dd></div>)}</dl>;
}
type Props={rows:DashboardRisk[];day:string;selected:string;select:(key:string)=>void;open:(id:number)=>void;manage:boolean;accept:boolean;recordAcceptance:(id:number)=>void;
  appetite?:Appetite|null; appetiteLoading?:boolean; appetiteError?:boolean; configure?:()=>void; trend?:TrendPoint[]; trendError?:boolean;};
export default function Dashboard({rows,day,selected,select,open,manage,accept,recordAcceptance,appetite,appetiteLoading,appetiteError,configure,trend=[],trendError}:Props){
  const active=rows.filter(r=>!r.is_test&&r.risk_status!=="closed");
  const tests=rows.filter(r=>r.is_test).length;
  const [stage,setStage]=useState<RiskStage>("residual"),[expanded,setExpanded]=useState<number|null>(null),[all,setAll]=useState(false);
  const method=NFCRM_RISK;
  const pool=active.filter(r=>r.risk_method===method);
  const counts=Array.from({length:5},()=>Array<number>(5).fill(0));
  let rated=0;
  for(const r of pool){
    const v=currentStage(r,stage);
    if(v?.likelihood && v.impact){counts[v.likelihood-1][v.impact-1]++;rated++}
  }
  const available=active.filter(r=>approvedStage(r,"residual")).length;
  const legacy=active.length-pool.length;
  const appetiteEligible=available;
  const queue=active.map(r=>({r,reasons:decisionReasons(r,day,appetite),score:latestStage(r)})).filter(x=>x.reasons.length)
    .sort((a,b)=>Number(outsideAppetite(b.r,appetite))-Number(outsideAppetite(a.r,appetite))||
    (levels.indexOf((b.score?.level==="حرج"?"كارثي":b.score?.level)??"")-levels.indexOf((a.score?.level==="حرج"?"كارثي":a.score?.level)??""))||
    (b.score?.score??-1)-(a.score?.score??-1)||a.r.id-b.r.id);
  const changeMatrix=()=>{if(selected.startsWith("cell:")||selected.startsWith("pending:"))select("")};
  const keyCount=(key:string)=>active.filter(r=>matchesDashboard(r,key,day,appetite)).length;
  const cardKeys=["active","high","awaiting","late","outside","acceptance"] as const;
  const groups=Array.from(active.reduce((acc,r)=>{const key=department(r);acc.set(key,(acc.get(key)??0)+1);return acc},new Map<string,number>())).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
  const missingPlan=active.filter(r=>!completePlan(r)).length, progress=active.filter(r=>completePlan(r)&&!approvedStage(r,"residual")).length;
  const completed=active.filter(r=>completePlan(r)&&approvedStage(r,"residual")).length;
  const points=trend.filter(t=>t.active!==null);
  const maxTrend=Math.max(1,...points.map(t=>t.active??0));
  return <section className={s.dashboard} aria-label="لوحة مخاطر الأمن السيبراني">
    <div className={s.governance}>
      <div><strong>مستوى قبول المخاطر</strong><span>{appetiteLoading?"جارٍ التحميل…":appetiteError?"تعذّر تحميل المستوى المعتمد":appetite?`حتى ${riskLevel(appetite.max_score,NFCRM_RISK)} · ${ar(appetite.max_score)}/٢٥`:"بانتظار اعتماد المستوى المقبول"}</span></div>
      {appetite&&<small>مرجع الاعتماد: {appetite.approval_reference} · {formatRiyadhDate(appetite.approved_on)}</small>}
      {configure&&<button type="button" onClick={configure}>{appetite?"تحديث اعتماد المستوى":"توثيق المستوى المعتمد"}</button>}
      {tests>0&&<button type="button" onClick={()=>select("tests")}>{ar(tests)} سجلات اختبارية مستبعدة</button>}
    </div>
    <div className={s.cards}>{cardKeys.map(key=><button type="button" key={key} className={s["metric-"+key]} aria-pressed={selected===key} disabled={key==="outside"&&!appetite} onClick={()=>select(key)}>
      <span>{cards[key]}</span><strong>{key==="outside"&&!appetite?"—":ar(keyCount(key))}</strong>
      <small>{key==="high"?`المتبقي المتاح ${ar(available)} من ${ar(active.length)}`:key==="awaiting"?"تقييم أو تحقق غير مكتمل":key==="outside"?appetite?`تم تقييم ${ar(appetiteEligible)} وفق NFCRM`:"المستوى غير محدد":key==="acceptance"?"يتطلب اعتمادًا موثقًا":key==="late"?"تجاوزت الموعد":"دون السجلات الاختبارية"}</small>
    </button>)}</div>
    <div className={s.coverage}><div><strong>اكتمال التقييم المتبقي</strong><span>{ar(available)} من {ar(active.length)} · {pct(available,active.length)}</span></div>
      <div className={s.coverageTrack} role="progressbar" aria-label="اكتمال التقييم المتبقي" aria-valuemin={0} aria-valuemax={active.length||1} aria-valuenow={available}><i style={{width:active.length?`${available/active.length*100}%`:"0%"}}/></div>
      <small>{ar(available)} تقييم متبقٍ موثّق وفق NFCRM{legacy>0&&<> · <button className={s.legacyLink} type="button" onClick={()=>select("legacy")}>{ar(legacy)} تحتاج إعادة تقييم</button></>}</small>
    </div>
    <div className={s.panels}><section className={s.panel}><header><h2>خريطة المخاطر ٥×٥</h2><div className={s.switcher}>{(["residual","inherent"] as const).map(k=><button type="button" key={k} aria-pressed={k===stage} onClick={()=>{setStage(k);changeMatrix()}}>{stages[k]}</button>)}</div></header>
    <div className={s.method}><strong><bdi>NFCRM-1:2025</bdi></strong><span>الإطار الوطني لإدارة مخاطر الأمن السيبراني</span></div>
    <div className={s.axis}>الاحتمالية ↑</div><table dir="ltr" className={s.matrix} aria-label="خريطة الاحتمالية والأثر خمسة في خمسة"><tbody>{[5,4,3,2,1].map(l=><tr key={l}><th scope="row">{ar(l)}</th>{[1,2,3,4,5].map(i=>{
      const key=`cell:${method}:${stage}:${l}:${i}`,level=riskLevel(l*i,method),n=counts[l-1][i-1];
      return <td key={i}><button type="button" className={color(level)} aria-pressed={selected===key} aria-label={`احتمالية ${ar(l)}، أثر ${ar(i)}، ${level}، عدد المخاطر ${ar(n)}`} onClick={()=>select(key)}>{ar(n)}</button></td>
    })}</tr>)}</tbody><tfoot><tr><td/>{[1,2,3,4,5].map(i=><th scope="col" key={i}>{ar(i)}</th>)}</tr></tfoot></table>
    <div className={s.axisCenter}>الأثر · من ١ إلى ٥ باتجاه اليمين</div>
    <div className={s.legend}>{levels.map(level=><span className={color(level)} key={level}>{level}</span>)}</div>
    <footer><span>على الخريطة {ar(rated)} من {ar(pool.length)}</span><button type="button" onClick={()=>select(`pending:${method}:${stage}`)}>غير مقيّمة · {ar(pool.length-rated)}</button></footer></section>
    <section className={s.panel}><header><h2>{accept?"مخاطر تحتاج قراري":"مخاطر تحتاج متابعة القرار"}</h2><b className={s.count}>{ar(queue.length)}</b></header><p>حسب آخر تقييم متاح، مع أسباب التصعيد والاستحقاق.</p>
    {!queue.length&&<p className={s.empty}>لا توجد حالات مستحقة ضمن السجلات المتاحة.</p>}
    {(all?queue:queue.slice(0,4)).map(({r,reasons,score})=><article className={s.item} key={r.id}><button type="button" aria-expanded={expanded===r.id} onClick={()=>setExpanded(expanded===r.id?null:r.id)}><span className={s.itemTitle}><b>{riskTitle(r)}</b><em className={color(score?.level??"")}>{score?`${score.level} · ${ar(score.score!)}`:"غير مقيّم"}</em></span><small>{r.risk_method!==NFCRM_RISK?"تقييم سابق":approvedStage(r,"residual")?"المتبقي":"الكامن"} · {department(r)} · <bdi>{r.risk_code}</bdi></small><span>{reasons.join(" · ")}</span></button>
      {expanded===r.id&&<div><RiskSummary row={r}/><button type="button" onClick={()=>open(r.id)}>فتح السجل الكامل</button>{manage&&accept&&readyToAccept(r)&&<button type="button" onClick={()=>recordAcceptance(r.id)}>توثيق قرار القبول</button>}</div>}</article>)}
    {queue.length>4&&<button className={s.more} type="button" onClick={()=>setAll(!all)}>{all?"عرض أقل":`عرض جميع الحالات (${queue.length})`}</button>}
    <footer><button type="button" onClick={()=>select("review")}>مراجعات قبول مستحقة · {ar(keyCount("review"))}</button></footer></section></div>
    <div className={s.analytics}>
      <section className={s.panel}><header><h2>اتجاه المخاطر</h2><span>٦ أشهر</span></header>
        {trendError?<p className={s.empty}>تعذّر تحميل السجل التاريخي.</p>:!points.length?<p className={s.empty}>يبدأ تسجيل الاتجاه من أول لقطة فعلية؛ لا توجد سلسلة تاريخية مكتملة.</p>:<>
        <div className={s.trend} role="group" aria-label="الاتجاه الشهري لآخر تقييم متاح">
          {trend.map(t=><div className={s.month} key={t.month}><div className={s.monthBars} role="img" aria-label={t.active===null?"لا توجد لقطة تاريخية":`نشطة ${ar(t.active)} · مرتفعة ${ar(t.latest_high??0)} · متبقٍ غير متاح ${ar(t.pending??0)}`} title={t.active===null?"لا توجد لقطة تاريخية":`نشطة ${ar(t.active)} · مرتفعة ${ar(t.latest_high??0)} · متبقٍ غير متاح ${ar(t.pending??0)}`}>
            {t.active===null?<span className={s.noPoint}>—</span>:<><i className={s.barActive} style={{height:`${(t.active??0)/maxTrend*100}%`}}/><i className={s.barHigh} style={{height:`${(t.latest_high??0)/maxTrend*100}%`}}/></>}
          </div><small>{t.month.slice(5)}/{t.month.slice(2,4)}</small><b>{t.active===null?"—":ar(t.active)}</b></div>)}
        </div><div className={s.chartLegend}><span>■ نشطة</span><span>■ مرتفعة فأعلى · آخر تقييم</span></div>
        <p>{points.length===1?"خط الأساس: أول لقطة متاحة. الأشهر السابقة لا تتوفر لها لقطات.":"الأشهر بلا لقطة تظهر بشرطة؛ آخر شهر حتى اليوم."}</p></>}
      </section>
      <section className={s.panel}><header><h2>حسب الإدارة المسؤولة</h2><span>{ar(groups.length)} مجموعات</span></header>
        {groups.length?groups.map(([name,n])=><button key={name} type="button" className={s.dept} aria-pressed={selected==="department:"+name} onClick={()=>select("department:"+name)}><span>{name}</span><span className={s.track}><i style={{width:`${n/Math.max(1,groups[0][1])*100}%`}}/></span><b>{ar(n)}</b></button>):<p className={s.empty}>لا توجد مخاطر نشطة.</p>}
      </section>
      <section className={s.panel}><header><h2>متابعة المعالجة</h2><span>{ar(active.length)} نشطة</span></header>
        <div className={s.treatmentBar} aria-label="توزيع حالة خطط المعالجة">{[completed,progress,missingPlan].map((n,i)=><i key={i} className={[s.complete,s.progress,s.missing][i]} style={{width:`${active.length?n/active.length*100:0}%`}}/>)}</div>
        <div className={s.treatmentStats}><div><span>خطة مكتملة ومتَبقٍ متاح</span><b>{ar(completed)}</b></div><button type="button" onClick={()=>select("plan-progress")}><span>خطة بانتظار التحقق</span><b>{ar(progress)}</b></button><button type="button" onClick={()=>select("plan-missing")}><span>خطة غير مكتملة</span><b>{ar(missingPlan)}</b></button></div>
        <footer><span>اكتمال بيانات الخطة</span><strong>{pct(active.length-missingPlan,active.length)}</strong></footer>
      </section>
    </div>
  </section>
}
