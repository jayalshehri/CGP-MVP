"use client";
import { useState } from "react";
import Link from "next/link";
import { formatRiyadhDate } from "@/lib/dates";
import { percentage } from "@/lib/compliance";
import { evidenceReviewHref } from "@/lib/evidence-review";
import { evidenceState, states, type Evidence, type EvidenceState } from "@/lib/dashboard-data";
import "./dashboard-charts.css";

export function Bar({value,label,secondary=false}:{value:number; label:string; secondary?:boolean}) {
  return <div className="madar-track" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
    <i className={secondary?"madar-bar secondary":"madar-bar"} style={{width:`${value}%`}}/>
  </div>;
}
export function EvidenceChart({rows,canReview,initial="all"}:{rows:Evidence[];canReview:boolean;initial?:EvidenceState|"all"}) {
  const [selected,setSelected]=useState<EvidenceState|"all">(initial);
  const [limit,setLimit]=useState(8);
  const groups=(Object.keys(states) as EvidenceState[]).map(key=>({key,...states[key],count:rows.filter(r=>evidenceState(r.status)===key).length}));
  const visible=selected==="all"?rows:rows.filter(r=>evidenceState(r.status)===selected);
  function choose(key:typeof selected){setSelected(key);setLimit(8);}
  let offset=0;
  return <section className="madar-card" aria-label="توزيع الأدلة الحالية">
    <h2>حالة أدلة الضوابط</h2>
    <div className="madar-ring-layout"><div className="madar-ring">
      <svg viewBox="0 0 120 120" aria-hidden="true"><circle className="madar-ring-base" cx="60" cy="60" r="47"/>
        {groups.filter(g=>g.count>0).map(g=>{
          const share=g.count/rows.length*100, start=offset; offset+=share;
          return <circle key={g.key} cx="60" cy="60" r="47" pathLength="100" fill="none" stroke={g.color}
            strokeWidth={selected===g.key?15:12} opacity={selected==="all"||selected===g.key?1:.35}
            strokeDasharray={`${share} ${100-share}`} strokeDashoffset={-start} transform="rotate(-90 60 60)"
            onClick={()=>choose(g.key)}><title>{g.label} · {g.count}</title></circle>;
        })}
      </svg><div aria-live="polite"><strong>{visible.length}</strong><small>{selected==="all"?"إجمالي الأدلة":states[selected].label}</small></div></div>
      <div className="madar-legend">{groups.map(g=><button type="button" key={g.key} aria-pressed={selected===g.key} onClick={()=>choose(g.key)}>
        <i style={{background:g.color}}/>{g.label}<b>{g.count}</b></button>)}<button type="button" aria-pressed={selected==="all"} onClick={()=>choose("all")}>جميع الحالات</button></div>
    </div>
    {!!visible.length&&<div className="madar-scroll"><table className="workflow-table"><thead><tr><th>الدليل</th><th>الضابط</th><th>مالك الضابط</th><th>نهاية صلاحية الدليل</th><th>الحالة</th></tr></thead>
      <tbody>{visible.slice(0,limit).map(row=><tr key={row.id}><td><Link href={canReview?evidenceReviewHref({id:row.id,link_id:null}):`/controls/${row.controlId}`}>{row.title}</Link></td><td><bdi>{row.code}</bdi></td><td>{row.owner}</td><td>{formatRiyadhDate(row.validUntil,"غير محددة")}</td><td>{states[evidenceState(row.status)].label}</td></tr>)}</tbody></table></div>}
    {!visible.length&&<p role="status">لا توجد أدلة حالية ضمن هذا الاختيار.</p>}
    {visible.length>limit&&<button type="button" onClick={()=>setLimit(limit+20)}>عرض المزيد ({visible.length-limit})</button>}
  </section>;
}
export function Ratio({label,count,total,secondary=false}:{label:string;count:number;total:number;secondary?:boolean}){
  const pct=percentage(count,total);
  return <div className="madar-ratio"><span>{label}</span><b>{count} / {total} · {pct}%</b><Bar value={pct} label={label} secondary={secondary}/></div>;
}
