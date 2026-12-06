"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { readPages } from "@/lib/dashboard-data";
import StatusBadge from "@/components/StatusBadge";

type Row={id:number; project_requirement_id:number; evidence_name:string|null; file_name:string|null; status:string};
export default function ProjectEvidenceList({projectId,names,open}:{projectId:number; names:Map<number,string>; open:(id:number)=>void}){
  const [rows,setRows]=useState<Row[]|null>(null),[failed,setFailed]=useState(false);
  useEffect(()=>{
    let active=true;
    readPages<Row>((from,to)=>supabase.from("evidence").select("id,project_requirement_id,evidence_name,file_name,status",{count:"exact"})
      .eq("project_id",projectId).eq("is_current",true).not("project_requirement_id","is",null).order("id").range(from,to))
      .then(data=>{if(active)setRows(data);},()=>{if(active)setFailed(true);});
    return()=>{active=false;};
  },[projectId]);
  return <section className="workflow-card"><h2>أدلة تنفيذ متطلبات المشروع</h2>
    {failed?<p role="alert">تعذر تحميل أدلة المشروع.</p>:!rows?<p role="status">جاري تحميل الأدلة…</p>:!rows.length?<p>لا توجد أدلة حالية مرتبطة بمتطلبات هذا المشروع.</p>:
      <div style={{overflowX:"auto"}}><table className="workflow-table"><thead><tr><th>الدليل</th><th>المتطلب</th><th>حالة المراجعة</th></tr></thead>
      <tbody>{rows.map(row=><tr key={row.id}><td><button type="button" className="roadmap-secondary" onClick={()=>open(row.project_requirement_id)}>{row.evidence_name||row.file_name||`دليل ${row.id}`}</button></td>
        <td>{names.get(row.project_requirement_id)||`متطلب ${row.project_requirement_id}`}</td><td><StatusBadge status={row.status}/></td></tr>)}</tbody></table></div>}</section>;
}
