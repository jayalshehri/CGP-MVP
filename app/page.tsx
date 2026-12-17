"use client";
import {useState} from "react";
import Dashboard,{matchesDashboard, type DashboardRisk} from "./risks/Dashboard";
import {dueReview,shift} from "@/lib/risk-cycle";
import {nfcrmLevel,NFCRM_RISK} from "@/lib/register-methods";
const day="2026-12-17";
const examples=[
 ["توقف بوابة الخدمات","البنية التحتية",5,5,4,5,"mitigate","2026-12-10"],
 ["تعطل استعادة النسخ الاحتياطية","استمرارية الأعمال",4,5,3,5,"mitigate","2026-12-24"],
 ["تأخر إلغاء صلاحيات المغادرين","إدارة الهوية",4,4,2,3,"accept","2027-01-15"],
 ["تسرب ملفات مصنفة","حماية البيانات",5,4,3,4,"mitigate","2026-12-26"],
 ["انقطاع منصة المراقبة","العمليات السيبرانية",3,4,2,2,"accept","2026-12-12"],
 ["ضعف حماية البريد الإلكتروني","تقنية المعلومات",4,4,0,0,"mitigate","2026-12-13"],
 ["تأخر تحديث محطات العمل","تقنية المعلومات",4,3,1,2,"mitigate","2027-01-15"]
] as const;
const initial=examples.map(([name,owner,l,i,x,y,method,date],n)=>({
 id:n+1,risk_code:"DEMO-0"+(n+1),risk_title:name,risk_description:name,risk_method:NFCRM_RISK,risk_owner:owner,responsible_department:owner,risk_status:n===4?"accepted":method==="accept"?"open":"treatment_in_progress",
 inherent_likelihood:l,inherent_impact:i,inherent_score:l*i,residual_likelihood:x||null,residual_impact:y||null,residual_score:x*y||null,residual_verified_at:x?"2026-11-15":null,
 treatment_owner:owner,treatment_type:method,treatment_description:["اختبار التحول للموقع البديل","اختبار الاستعادة المعزول","مراجعة دورية للحسابات","تطبيق منع تسرب البيانات","مراقبة التوافر","تفعيل حماية البريد","توزيع التحديثات"][n],action_due_date:date,next_review_date:date,assessment_date:n===0?"2025-10-15":"2026-10-15",reviewed_on:"2026-11-10",sensitive_system:n<2,
 decision_requested_at:n===2?"2026-12-12":null,decision_review_date:n===4?date:null
} as unknown as DashboardRisk));
export default function Demo(){
 const [rows,setRows]=useState(initial),[selected,set]=useState(""),[id,choose]=useState(3),[max,limit]=useState(7),[role,setRole]=useState("review"),[log,write]=useState<Record<number,string[]>>({}),[submitted,submit]=useState(""),[verified,verify]=useState(false);
 const a={id:1,max_score:max,approved_on:day,approval_reference:"مثال تدريبي",approval_authority:"لجنة افتراضية"};
 const r=rows.find(v=>v.id===id)!;
 function open(n:number){choose(n);document.getElementById("review")?.scrollIntoView({behavior:"smooth"})}
 function change(p:Partial<DashboardRisk>,note:string){setRows(rows.map(v=>v.id===id?{...v,...p}:v));write({...log,[id]:[note,...log[id]||[]]})}
 return <main dir="rtl" style={{maxWidth:1350,margin:"auto",padding:"2vw",color:"#153b43",background:"#f6f9f9",minHeight:"100vh"}}>
 <style>{".demoBar{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;margin:12px 0}.demoBar button,.demoBar select,.demoBar input,.demoList button{border:1px solid #b9cecb;border-radius:8px;background:white;color:#145a52;padding:9px;font:inherit;cursor:pointer;max-width:100%}.demoBar button:disabled{opacity:.45;cursor:default}.demoList button{text-align:right;width:100%;margin:4px 0}.demoList button[aria-current=true]{background:#e1f0ec;border-color:#267971}.demoGrid{display:grid;grid-template-columns:1fr 1.4fr;gap:16px}.demoGrid article{background:white;border:1px solid #dce5e6;border-radius:14px;padding:18px;min-width:0}.demoGrid h2{font-size:19px;margin:0 0 12px}.demoGrid p{margin:12px 0;overflow-wrap:anywhere}.demoBar button.ok{background:#165d54;color:white}@media(max-width:740px){.demoGrid{grid-template-columns:1fr}}"} </style>
 <header style={{padding:"18px 22px",background:"#20474b",color:"white",borderRadius:14,marginBottom:18}}><b style={{color:"#ead6a7"}}>مدار　 /　 معاينة معزولة</b><h1 style={{fontSize:26,fontWeight:700}}>إدارة المخاطر السيبرانية</h1><small>بيانات افتراضية في ١٧ ديسمبر ٢٠٢٦ · تُمسح التعديلات عند تحديث الصفحة</small></header>
 <div className="demoBar"><label>حد التقبّل التجريبي　<select value={max} onChange={e=>limit(+e.target.value)}>{[2,7,14,19,25].map(n=><option key={n} value={n}>{nfcrmLevel(n)} · {n}</option>)}</select></label>
 <label>محاكاة الدور　<select value={role} onChange={e=>setRole(e.target.value)}><option value="review">المراجع المستقل</option><option value="submit">مقدم الطلب</option><option value="read">قراءة فقط</option></select></label>
 <button onClick={()=>open(3)}>تجربة طلب قبول</button><button onClick={()=>open(6)}>تجربة التحقق من الفعالية</button></div>
 <Dashboard rows={rows} day={day} selected={selected} select={k=>{set(k);document.getElementById("review")?.scrollIntoView()}} open={open} manage={role!=="read"} accept={role==="review"} recordAcceptance={open} appetite={a}/>
 <div id="review" className="demoGrid"><article className="demoList"><div className="demoBar"><h2>سجل المخاطر</h2><button onClick={()=>set("")}>عرض الكل</button></div>
 {rows.filter(v=>!selected||matchesDashboard(v,selected,day,a)).map(v=><button key={v.id} aria-current={id===v.id} onClick={()=>choose(v.id)}>{v.risk_title}　·　{v.residual_score??"بانتظار التحقق"}</button>)}
 {!rows.some(v=>!selected||matchesDashboard(v,selected,day,a))&&<p>لا توجد نتائج لهذا المرشح</p>}</article>
 <article key={id}><h2>{r.risk_title}</h2><small>{r.risk_owner} · {r.risk_code}</small><p>الكامن {r.inherent_score}　←　المتبقي {r.residual_score??"لم يُعتمد"}　·　{r.risk_status==="accepted"?"مقبول":r.residual_score&&r.residual_score>max?"خارج الحد · تصعيد":r.decision_requested_at?"بانتظار القرار":"قيد المتابعة"}</p>
 <p>المعالجة · {r.treatment_description}</p><p>{r.sensitive_system?"نظام حساس · متابعة شهرية وتقييم سنوي":"المراجعة القادمة"}　{dueReview(r,day)}</p>
 {role!=="read"&&<form className="demoBar" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);change({reviewed_on:day,next_review_date:String(f.get("date"))},"متابعة دورية · "+f.get("note"));e.currentTarget.reset()}}><input aria-label="نتيجة المراجعة" name="note" required pattern=".*[^ ].*" placeholder="نتيجة المراجعة"/><input name="date" aria-label="موعد المتابعة" type="date" required min="2026-12-18" max={r.sensitive_system?shift(day,1):undefined} defaultValue={shift(day,1)}/><button>توثيق متابعة</button></form>}
 {id===6&&!r.residual_score&&<><p>اختبار فعالية حماية البريد · يُرسل المنفّذ دليلًا ثم يراجعه مستخدم آخر.</p><div className="demoBar">
 <button disabled={!!submitted||role!=="submit"} onClick={()=>{submit("TEST-06");change({},"إرسال دليل اختبار البريد TEST-06")}}>إرسال دليل تجريبي</button>
 <button disabled={!submitted||verified||role!=="review"} onClick={()=>{verify(true);change({},"تحقق مستقل من فعالية الإجراء")}}>تأكيد الفعالية</button>
 <button className="ok" disabled={!verified||role==="read"} onClick={()=>change({residual_likelihood:2,residual_impact:3,residual_score:6,residual_verified_at:day},"تقييم متبقٍ ٢ × ٣ = ٦")}>تسجيل المتبقي ٦</button></div></>}
 {id===3&&r.risk_status!=="accepted"&&<div className="demoBar">{r.decision_requested_at?<><button className="ok" disabled={role!=="review"||max<6} onClick={()=>change({risk_status:"accepted",decision_review_date:"2027-01-17",decision_requested_at:null},"توثيق قرار قبول تجريبي · مراجعة ١٧ يناير")}>توثيق قبول تجريبي</button><button disabled={role!=="review"} onClick={()=>change({decision_requested_at:null},"إعادة الطلب لاستكمال المبررات")}>إعادة للتصحيح</button></>:<button disabled={role!=="submit"||max<6} onClick={()=>change({decision_requested_at:day},"رفع طلب قبول جديد")}>رفع الطلب</button>}</div>}
 <hr/><p><b>تاريخ التقييم والقرارات</b></p>{log[id]?.map((line,i)=><p key={i}>{line}</p>)}<small>تسجيل الكامن · {r.inherent_score}　{initial[id-1].residual_score?"ثم المتبقي · "+initial[id-1].residual_score:""}</small></article></div></main>
}
