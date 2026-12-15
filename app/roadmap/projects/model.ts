import {riyadhIsoDate} from "@/lib/dates";
export type Task={id:number;title:string;due:string|null;owner:string|null;state:number;version:string};
export type Risk={owner?:string|null;due?:string|null;id:string;title:string;action:string;severity:number;closed:boolean};
export type Project={ownerId?:string|null;deliveryId?:string|null;duration?:number;unit?:string;locked?:boolean;mine?:boolean;id:number;name:string;code:string;description:string|null;owner:string|null;team:string|null;other:string|null;
 status:string;percent:number;start:string|null;end:string|null;year:number|null;priority:string|null;archived:boolean;reason:string|null;
 phase:string|null;stage:number|null;budget:number|null;paid:number|null;committed:number|null;history:{month:string;value:number}[];tasks:Task[];risks:Risk[];version:string};
export const teams:Record<string,string>={cybersecurity:"الأمن السيبراني",it:"تقنية المعلومات",other:"إدارات أخرى",none:"غير محددة"};
export const teamName=(p:Project)=>p.other||teams[p.team||'none']||teams.none;
export const states=["قيد التنفيذ","مكتملة","متأخرة","لم تبدأ","متوقفة"];
export const taskStates=["لم تبدأ","قيد التنفيذ","مكتملة"];
export const phases=["التخطيط","إعداد الكراسة","الطرح والمنافسة","الترسية والتعاقد","التنفيذ","الاختبارات والاستلام","الإغلاق"];
export const colors=["#168aba","#16ae91","#d54a5d","#7469cd","#c2822a"];
export const review=(p:Project)=>p.phase==="submitted"?"بانتظار المراجعة":p.phase==="approved"?"متابعة التنفيذ":p.phase==="skipped"?"لا تنطبق":p.phase?"مسودة":"المراجعة الأمنية";
export function status(p:Project){
 if(p.status==="completed")return 1;

 if(p.status==="on_hold")return 4;
 return p.status==="in_progress"?0:3;
}
export const overdue=(p:Project,day=riyadhIsoDate())=>p.status!=="completed"&&!!p.end&&p.end<day;
export const execution=[0,1,3,4];
export function matchesStatus(p:Project,i:number){
 return i===-1||(i===2?overdue(p):i===5?!scheduled(p):i===6?!p.ownerId:i===7?!p.year:status(p)===i);
}
export function proposedEnd(start:string,p?:Project){
 if(!start||!p?.duration||!Number.isInteger(p.duration))return "";
 const d=new Date(start+"T00:00:00Z");
 if(Number.isNaN(d.valueOf()))return "";
 if(p.unit==="day"||p.unit==="week")return shift(start,p.duration*(p.unit==="week"?7:1)-1);
 if(p.unit!=="month"&&p.unit!=="year")return "";
 const n=d.getUTCDate();
 d.setUTCMonth(d.getUTCMonth()+p.duration*(p.unit==="month"?1:12),1);
 const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
 d.setUTCDate(Math.min(n-1,last));
 return d.toISOString().slice(0,10);
}
export const scheduled=(p:Project)=>Boolean(p.start&&p.end&&p.start<=p.end);
export const num=(n:number|null)=>n===null?"—":n.toLocaleString("en-US",{maximumFractionDigits:2});
export function totals(a:Project[]){
 const known=a.filter(p=>p.budget!=null);
 const sum=(k:"budget"|"paid"|"committed")=>known.length?Math.round(known.reduce((v,p)=>v+Number(p[k]),0)*100)/100:null;
 const budget=sum("budget"),paid=sum("paid"),committed=sum("committed");
 return {known:known.length,budget,paid,committed,available:budget!==null?budget-Number(committed):null,remaining:committed!==null?committed-Number(paid):null};
}
export function csv(rows:Project[],finance=false){
 const coverage=rows.filter(p=>p.budget!=null).length+" / "+rows.length;
 const cells=finance?[["الرمز","المشروع","الجهة","الميزانية","الملتزم به شامل المصروف","المصروف","المتاح للتعاقد","المشاريع ذات الميزانية / المشاريع المصدرة","تاريخ التقرير"],...rows.map(p=>[p.code,p.name,teamName(p),p.budget,p.committed,p.paid,totals([p]).available,coverage,riyadhIsoDate()])]:[["الرمز","المشروع","الجهة","المسؤول","سنة الخطة","البداية","النهاية","حالة التنفيذ","حالة المتابعة","الإنجاز %","الميزانية","الملتزم به شامل المصروف","المصروف","المعوقات المفتوحة","الأولوية","المتاح للتعاقد","تاريخ التقرير"],...rows.map(p=>[p.code,p.name,teamName(p),p.owner,p.year,p.start,p.end,({planned:"مخطط",in_progress:"قيد التنفيذ",on_hold:"متوقف",completed:"مكتمل"} as Record<string,string>)[p.status],p.status==="completed"?"مكتمل":overdue(p)?"متأخر":p.end?"ضمن المهلة":"بلا موعد",p.percent,p.budget,p.committed,p.paid,p.risks.filter(r=>!r.closed).length,p.priority,totals([p]).available,riyadhIsoDate()])];
 return "\ufeff"+cells.map(row=>row.map(v=>{const s=String(v??"");return '"'+(/^\s*[=+@-]/.test(s)?"'":"")+s.replaceAll('"','""')+'"'}).join(",")).join("\r\n");
}
export const oneDay=86400000;
export function shift(s:string,days:number){return new Date(Date.parse(s)+oneDay*days).toISOString().slice(0,10)}
export function plan(p:Project,day:string){
 if(!scheduled(p))return null;
 const start=Date.parse(p.start!),finish=Date.parse(p.end!)+oneDay;
 return Math.max(0,Math.min(100,Math.round(100*(Date.parse(day)+oneDay-start)/(finish-start))));
}
