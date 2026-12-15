import {useRef,useState,type CSSProperties,type ReactNode} from "react";
import {riyadhIsoDate} from "@/lib/dates";
import {paths} from "./icons";
import {overdue,execution,review,colors,states,taskStates,teams,teamName,totals,num,plan,shift,status,scheduled,oneDay,type Project,type Task} from "./model";
export function Icon({k}:{k:string}){return <svg className="ic" aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={paths[k]}/></svg>}
export const tint=(c:string)=>({"--c":c} as CSSProperties);
export const dot=(c:string)=><i className="dot" style={{background:c}}/>;
export function Progress({p}:{p:Project}){return <span className="prog"><span className="track"><i style={{width:p.percent+"%",background:status(p)===1?colors[1]:"#3266e9"}}/></span><bdi>{p.percent}%</bdi></span>}
export function Chip({p}:{p:Project}){const n=status(p);return <span className="project-state"><span className="pill" data-status={p.status} style={tint(colors[n])}>{dot(colors[n])}{states[n]}</span>{overdue(p)&&<span className="pill" style={tint(colors[2])}>متأخر</span>}</span>}
export function Empty({children}:{children:ReactNode}){return <div className="empty"><Icon k="folder"/><p>{children}</p></div>}
type Open=(p:Project,i?:number)=>void;
export function Tabs({names,index,change}:{names:string[];index:number;change:(i:number)=>void}){
 return <div className="seg">{names.map((s,i)=><button key={s} aria-pressed={index===i} className={index===i?"on":""} onClick={()=>change(i)}>{s}</button>)}</div>
}
export function Stats({rows,filter}:{rows:Project[];filter:(s:number)=>void}){
 const active=rows.filter(p=>p.status!=="completed"),dated=active.filter(p=>p.end),late=dated.filter(p=>overdue(p));
 return <><div className="stats">{[-1,...execution].map((i,n)=><button key={i} style={tint(colors[i]||"#3465e5")} className="panel stat" onClick={()=>filter(i)}>
 <span>{n?states[i]:"إجمالي المشاريع"}<strong>{n?rows.filter(p=>status(p)===i).length:rows.length}</strong></span><span className="tile" style={tint(colors[i]||"#3465e5")}><Icon k={["stack","pie","check","clock","time"][n]}/></span></button>)}</div>
 {active.length>0&&<div className="coverage panel split wrap">{dated.length?<button className="link" onClick={()=>filter(2)}>متأخرة · {late.length} من {dated.length} لها موعد نهاية</button>:<strong>لا يمكن حساب التأخير قبل تحديد مواعيد النهاية</strong>}
 {rows.some(p=>!scheduled(p))&&<button className="link" onClick={()=>filter(5)}>تحتاج جدولة · {rows.filter(p=>!scheduled(p)).length}</button>}
 {rows.some(p=>!p.ownerId)&&<button className="link" onClick={()=>filter(6)}>بلا مسؤول · {rows.filter(p=>!p.ownerId).length}</button>}</div>}</>
}
function History({rows,day}:{rows:Project[];day:string}){
 const [months,set]=useState(6);
 const finish=Date.parse(day+"T00:00:00Z"), year=new Date(finish).getUTCFullYear(), month=new Date(finish).getUTCMonth();
 const series=Array.from({length:months},(_,i)=>{
  const d=i===months-1?day:new Date(Date.UTC(year,month-months+2+i,0)).toISOString().slice(0,10);
  const values=rows.map(p=>d===day?p.percent:p.history.filter(h=>h.month<=d.slice(0,7)).at(-1)?.value).filter((x):x is number=>x!=null);
  const plans=rows.map(p=>plan(p,d)).filter((v):v is number=>v!==null);
  const mean=(a:number[])=>a.length?Math.round(a.reduce((x,y)=>x+y,0)/a.length):null;
  return {d,x:52+i*470/(months-1),actual:mean(values),planned:mean(plans),n:values.length};
 });
 const path=(k:"actual"|"planned")=>series.map((v,i)=>v[k]===null?"":(i===0||series[i-1][k]===null?"M":"L")+v.x+" "+(171-1.55*v[k])).join(" ");
 return <><div className="row wrap legend"><span><i/>الفعلي</span>{series.some(v=>v.planned!==null)&&<span><i/>المخطط الزمني</span>}
 <select aria-label="مدة العرض" value={months} onChange={e=>set(+e.target.value)}>{[3,6,12].map(n=><option value={n} key={n}>{n===12?"آخر سنة":"آخر "+n+" أشهر"}</option>)}</select></div>
 <div className="plot" dir="ltr"><svg viewBox="0 0 560 206" role="img" aria-label="متوسط الإنجاز الشهري للمشاريع التي لها سجل">
 {[0,25,50,75,100].map(t=><g key={t}><text x={38} textAnchor="end" y={175-t*1.55}>{t}%</text><path d={"M46 "+(171-t*1.55)+"H534"} stroke="#dce4f0" strokeDasharray="4 4"/></g>)}
 <path d={path("planned")} stroke="#e4a238" strokeDasharray="6 4" strokeWidth={3} fill="none"/><path d={path("actual")} stroke="#3266e9" strokeWidth={3} fill="none"/>
 {series.map((v,i)=><g key={v.d}>{v.actual!==null&&<circle stroke="#3266e9" strokeWidth={3} fill="white" r={4} cx={v.x} cy={171-1.55*v.actual}><title>{v.d+" · "+v.actual+"% · "+v.n+" مشروعًا"}</title></circle>}{(months<12||i%2===1)&&<text textAnchor="middle" x={v.x} y={198}>{new Intl.DateTimeFormat("ar-SA",{calendar:"gregory",month:"short",timeZone:"UTC"}).format(Date.parse(v.d))}</text>}</g>)}
 </svg></div><small>الفعلي حسب آخر إنجاز مسجّل لكل مشروع حتى نهاية الشهر. الفترات بلا سجل تبقى فارغة.</small></>
}
export function Summary({rows,group,go,open}:{rows:Project[];group:(v:string)=>void;go:(i:number)=>void;open:Open}){
 const groups=Object.keys(teams).map((k,i)=>({k,color:["#3465e5","#24b5ac","#9b8fe8","#db9e39"][i],n:rows.filter(p=>(p.team||"none")===k).length})).filter(x=>x.n);
 const tasks=rows.flatMap(p=>p.risks.filter(b=>!b.closed).map(b=>({p,b}))).sort((a,b)=>a.b.severity-b.b.severity);
 const money=totals(rows), amounts=[money.paid,money.remaining,money.available], today=riyadhIsoDate();
 const avg=(a:number[])=>a.length?Math.round(a.reduce((x,y)=>x+y,0)/a.length):null;
 const planned=rows.filter(scheduled),actual=avg(rows.map(p=>p.percent));
 const years=[1,2,3,null].map(y=>({y,items:rows.filter(p=>p.year===y)})).filter(x=>x.items.length);
 return <div className="panels"><section className="panel chart"><div className="split"><h2>تقدّم المحفظة</h2><button className="link" onClick={()=>go(2)}>خارطة الطريق ←</button></div>
 <div className="row wrap"><strong className="big">{actual===null?"—":actual+"%"}</strong><small>متوسط الإنجاز الفعلي</small></div>
 {planned.length>0&&<p>المخطط الزمني حتى اليوم {avg(planned.map(p=>plan(p,today)!))}% مقابل إنجاز {avg(planned.map(p=>p.percent))}% للمشاريع المجدولة ({planned.length})</p>}
 {rows.some(p=>p.history.some(h=>h.month<today.slice(0,7)))?<History rows={rows} day={today}/>:years.map(({y,items})=>{const pc=avg(items.map(p=>p.percent));return <div key={String(y)} className="yearLine"><span>{y?"السنة "+["الأولى","الثانية","الثالثة"][y-1]:"بلا سنة"} <small>{items.length} مشروعًا</small></span><span className="track"><i style={{background:"#3366de",width:pc+"%"}}/></span><bdi>{pc}%</bdi></div>})}
</section>
 <section className="panel donut"><h2>توزيع المشاريع حسب الجهة</h2><div className="dist"><div className="ring">
 <svg viewBox="0 0 160 160">{groups.map(({k,color,n},i)=><circle key={k} cx="80" cy="80" r="68" fill="none" stroke={color} strokeWidth="18" pathLength="100" strokeDasharray={Math.max(.1,n*100/rows.length-(groups.length>1?.55:0))+" 100"} strokeDashoffset={-groups.slice(0,i).reduce((s,x)=>s+x.n,0)*100/rows.length} transform="rotate(-90 80 80)"/>)}</svg>
 <div><strong>{rows.length}</strong><small>مشروعًا</small></div></div><div className="departments">{groups.map(g=><button key={g.k} className="dept" onClick={()=>group(g.k)}>{dot(g.color)}{teams[g.k]}<b>{g.n}</b></button>)}</div></div></section>
 <section className="panel attention"><div className="split"><h2>مشاريع بمعوقات مفتوحة <span className="tally">{new Set(tasks.map(o=>o.p.id)).size}</span></h2><button className="link" onClick={()=>go(6)}>عرض الكل</button></div>
 {tasks.length?<><div className="drow labels"><span>المشروع</span><span>الإنجاز</span><span>المعوق</span><span>الإجراء المطلوب</span></div>{tasks.slice(0,5).map(({p,b})=><button className="drow" key={b.id} onClick={()=>open(p)}><span title={p.name}><bdi>{p.code}</bdi></span><Progress p={p}/><span>{b.title}</span><span>{b.action}</span><Icon k="left"/></button>)}</>:<Empty>لا توجد معوقات مفتوحة حاليًا</Empty>}</section>
 <section className="panel"><div className="split"><h2>ملخص الميزانية</h2><button className="link" onClick={()=>go(5)}>التفاصيل</button></div>
 {money.known?<><div className="big">{num(money.budget)} <small>ريال سعودي · {money.known} من {rows.length} مشروعًا</small></div><div className="meter">{amounts.map((a,i)=><i key={i} style={{background:["#3465e5","#24b5ac","#dae3f3"][i],width:100*Number(a)/(money.budget||1)+"%"}}/>)}</div>{["المصروف","الملتزم به غير المصروف","المتاح للتعاقد"].map((label,i)=><div className="amount" key={label}>{label}<bdi>{num(amounts[i])}</bdi></div>)}</>:<Empty>لم تُسجّل ميزانيات للمشاريع بعد</Empty>}</section></div>;
}
export function Table({rows,open,cost=false,quick}:{rows:Project[];open:Open;cost?:boolean;quick?:(p:Project)=>void}){
 return rows.length?<div className="panel scroll"><table><thead><tr>{["المشروع","الجهة",...(cost?["الميزانية","الملتزم به","المصروف","المتاح"]:["المسؤول","الحالة","التقدم","النهاية",...(quick?["تحديث"]:[])])].map(k=><th key={k}>{k}</th>)}</tr></thead><tbody>{rows.map(p=><tr key={p.id}><td><button className="plain projectBtn" onClick={()=>open(p,cost?3:0)}><bdi>{p.code}</bdi> {p.name}</button></td><td>{teamName(p)}</td>{cost?[p.budget,p.committed,p.paid,totals([p]).available].map((a,i)=><td key={i}>{num(a)}</td>):<><td>{p.owner||"غير محدد"}</td><td><Chip p={p}/></td><td><Progress p={p}/></td><td><bdi>{p.end||"—"}</bdi></td>{quick&&<td><button type="button" className="outline" aria-label={"تحديث سريع "+p.name} onClick={()=>quick(p)}><Icon k="edit"/>تحديث سريع</button></td>}</>}</tr>)}</tbody></table></div>:<Empty>لا توجد مشاريع في هذا النطاق</Empty>
}
export function Card({p,open}:{p:Project;open:Open}){
 return <button className="panel card" onClick={()=>open(p)}><span className="split"><bdi>{p.code}</bdi><Chip p={p}/></span><strong>{p.name}</strong><small>{teamName(p)} · {p.owner||"بلا مسؤول مسجّل"}</small><Progress p={p}/><span className="split"><small>{p.year?"السنة "+p.year:"بلا سنة"}</small><small>{p.end||"تحتاج جدولة"}</small></span>{p.phase==="submitted"&&<span className="link">بانتظار المراجعة الأمنية</span>}</button>
}
const roadmapYearColors=["#168aba","#16ae91","#d54a5d","#7469cd"];
export function Roadmap({rows,open}:{rows:Project[];open:Open}){
 return <div className="board three">{[1,2,3,null].map((v,i)=>{const a=rows.filter(p=>p.year===v);return v||a.length?<div key={i}><h3>{dot(roadmapYearColors[i])}{["السنة الأولى","السنة الثانية","السنة الثالثة","لم تحدد السنة"][i]} · {a.length}</h3>{a.map(p=><Card key={p.id} p={p} open={open}/>)}</div>:null})}</div>
}
export function Gantt({rows,open,dates,edit}:{rows:Project[];open:Open;dates:(p:Project,shift:number)=>void;edit:boolean}){
 const [unit,set]=useState(1),[selected,choose]=useState(0),drag=useRef<{x:number;id:number}|null>(null);
 const valid=rows.filter(scheduled),rest=rows.filter(p=>!scheduled(p));
 const yr=Number(riyadhIsoDate().slice(0,4)),lo=Math.min(yr,...valid.map(p=>+p.start!.slice(0,4))),hi=Math.max(yr+1,...valid.map(p=>+p.end!.slice(0,4)));
 const year=selected||Number(valid.map(p=>p.start!).sort()[0]?.slice(0,4))||yr;
 const from=Date.UTC(unit===2?lo:year,0),to=Date.UTC((unit===2?hi:year)+1,0);
 const cols=unit===2?Array.from({length:hi-lo+1},(_,i)=>lo+i):unit?["الربع الأول","الربع الثاني","الربع الثالث","الربع الرابع"]:Array.from({length:12},(_,i)=>new Intl.DateTimeFormat("ar-SA",{month:"short",calendar:"gregory",timeZone:"UTC"}).format(Date.UTC(year,i,1)));
 const pos=(s:string,d=0)=>Math.max(0,Math.min(100,(Date.parse(s)+d*oneDay-from)*100/(to-from)));
 const visible=valid.filter(p=>pos(p.start!)<100&&pos(p.end!,1)>0);
 return <>{valid.length>0&&<><div className="row wrap toolbar"><Tabs names={["شهري","ربع سنوي","سنوي"]} index={unit} change={set}/>{unit!==2&&<select aria-label="سنة العرض" value={year} onChange={e=>choose(+e.target.value)}>{Array.from({length:hi-lo+1},(_,i)=><option key={i}>{lo+i}</option>)}</select>}{edit&&<small>اضغط على الشريط لتعديل الفترة أو اسحبه لنقلها.</small>}</div>
 <div className="panel scroll"><div style={{"--cols":cols.length,minWidth:Math.max(760,240+cols.length*81)} as CSSProperties}><div className="gline labels"><b>المشروع</b><div className="ghead">{cols.map(c=><b key={c}>{c}</b>)}</div></div>
 {visible.map(p=>{const right=pos(p.start!),width=pos(p.end!,1)-right;return <div className="gline" key={p.id}><button className="plain" title={p.name} onClick={()=>open(p)}>{p.name}</button><div className="lane">
 <button aria-label={"فترة "+p.name} title={p.start+" – "+p.end} className="gbar" style={{...tint(colors[status(p)]),right:Math.min(98,right)+"%",width:Math.max(2,width)+"%"}}
 onPointerDown={e=>{if(edit&&e.button===0){e.currentTarget.setPointerCapture(e.pointerId);drag.current={x:e.clientX,id:p.id}}}}
 onPointerMove={e=>{if(drag.current?.id===p.id)e.currentTarget.style.transform="translateX("+(e.clientX-drag.current.x)+"px)"}}
 onPointerCancel={e=>{e.currentTarget.style.transform="";drag.current=null}}
 onPointerUp={e=>{const prev=drag.current;drag.current=null;e.currentTarget.style.transform="";if(!prev||prev.id!==p.id)return;
 const diff=prev.x-e.clientX,days=Math.round(diff*(to-from)/oneDay/e.currentTarget.parentElement!.clientWidth);
 if(Math.abs(diff)>5&&days&&shift(p.start!,days)>="1900-01-01"&&shift(p.end!,days)<"2200-01-01"){e.currentTarget.addEventListener("click",ev=>ev.stopPropagation(),{once:true});dates(p,days)}}}
 onClick={()=>edit?dates(p,0):open(p)}><i style={{width:p.percent+"%"}}/><bdi>{width>6?p.percent+"%":""}</bdi></button></div></div>})}
 {!visible.length&&<Empty>لا توجد مشاريع مجدولة في هذه الفترة</Empty>}</div></div></>}
 {rest.length>0&&<><h2 className="spaced">تحتاج جدولة · {rest.length}</h2><div className="panel">{rest.map(p=><div className="entry split wrap" key={p.id}><button className="plain" onClick={()=>open(p)}>{p.name}</button><small>{p.year?"السنة "+p.year:"غير محددة"}</small>{edit&&<button className="outline" onClick={()=>dates(p,0)}>تحديد الفترة</button>}</div>)}</div></>}
 {!rows.length&&<Empty>لا توجد مشاريع</Empty>}</>
}
export function Tasks({rows,open,move,edit}:{rows:Project[];open:Open;move:(p:Project,t:Task,n:number)=>void;edit:boolean}){
 const [scope,filter]=useState("all");
 const a=rows.flatMap(p=>p.tasks.map(t=>({p,t}))).filter(({t})=>scope==="all"||(scope==="missing"?!t.due:t.state!==2&&t.due&&t.due<riyadhIsoDate()));
 return <><div className="row wrap toolbar"><select aria-label="تصفية المهام" value={scope} onChange={e=>filter(e.target.value)}><option value="all">كل المهام</option><option value="missing">بلا موعد</option><option value="late">متأخرة</option></select><small>{a.length} مهمة</small></div><div className="board three">{taskStates.map((s,i)=>{const list=a.filter(x=>x.t.state===i);return <div key={s} onDragOver={e=>{if(edit)e.preventDefault()}} onDrop={e=>{e.preventDefault();const item=a.find(x=>String(x.t.id)===e.dataTransfer.getData("application/x-madar-task"));if(edit&&item&&item.t.state!==i)move(item.p,item.t,i)}}>
 <h3>{dot(colors[[3,0,1][i]])}{s} · {list.length}</h3>{list.map(({t,p})=><section className="panel card" draggable={edit} key={t.id} onDragStart={e=>e.dataTransfer.setData("application/x-madar-task",String(t.id))}>
 <button className="link" onClick={()=>open(p,2)}>{p.name}</button><strong>{t.title}</strong><small>{t.owner||"غير مسندة"} · {t.due||"بلا موعد"}</small>{edit&&<select aria-label={"حالة "+t.title} value={i} onChange={e=>move(p,t,+e.target.value)}>{taskStates.map((t,n)=><option key={n} value={n}>{t}</option>)}</select>}</section>)}</div>})}</div></>
}

export function ExecutiveReport({rows,open}:{rows:Project[];open:Open}){
 const late=rows.filter(p=>overdue(p)), reviewQueue=rows.filter(p=>p.phase==="submitted");
 const blocked=rows.filter(p=>p.risks.some(r=>!r.closed)),paused=rows.filter(p=>p.status==="on_hold");
 const money=totals(rows),today=riyadhIsoDate();
 const attention=rows.filter(p=>late.includes(p)||reviewQueue.includes(p)||blocked.includes(p)||paused.includes(p));
 const dated=rows.filter(p=>p.status!=="completed"&&p.end).length;
 return <>
 <section className="panel pad report-intro"><div className="split wrap"><h2>ملخص القرار</h2><bdi>{today}</bdi></div>
 <p>يشمل التقرير {rows.length} مشروعًا · مجدولة {rows.filter(scheduled).length} · لها مسؤول {rows.filter(p=>p.ownerId).length} · لها ميزانية {money.known}</p>
 {money.known>0&&<p>المصروف {num(money.paid)} ر.س · المتاح للتعاقد {num(money.available)} ر.س</p>}
 {!dated&&rows.some(p=>p.status!=="completed")&&<p>لا يمكن قياس التأخير دون مواعيد نهاية.</p>}</section>
 <div className="cash">{[["متأخرة",dated?late.length:"—"],["متوقفة",paused.length],["مشاريع بمعوقات مفتوحة",blocked.length],["بانتظار المراجعة",reviewQueue.length]].map(([name,value])=><div className="panel pad" key={name}>{name}<strong>{value}</strong></div>)}</div>
 <h2 className="spaced">مشاريع تحتاج متابعة · {attention.length}</h2>
 {attention.length?<div className="panel pad">{attention.map(p=><div key={p.id} className="entry split wrap"><button className="plain" onClick={()=>open(p,p.phase==="submitted"?4:0)}>{p.name}</button><span>{[late.includes(p)&&"تجاوز الموعد",paused.includes(p)&&"متوقف",reviewQueue.includes(p)&&review(p),...p.risks.filter(r=>!r.closed).map(r=>[r.action,r.owner,r.due].filter(Boolean).join(" · "))].filter(Boolean).join("، ")}</span></div>)}</div>:<Empty>لا توجد حالات متابعة مسجلة ضمن النطاق</Empty>}
 <h2 className="spaced">تفاصيل المحفظة</h2><Table rows={rows} open={open}/>
 </>
}
