export type Cycle={review_seq?:number;reviewed_on?:string|null;review_outcome?:string|null;review_comment?:string|null;sensitive_system?:boolean;assessment_date?:string|null;next_review_date?:string|null;decision_review_date?:string|null;risk_status:string};
export function shift(day:string,months:number){
 const d=new Date(day+"T00:00:00Z"),n=d.getUTCDate();
 d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+months+1);d.setUTCDate(0);
 d.setUTCDate(Math.min(n,d.getUTCDate()));return d.toISOString().slice(0,10);
}
export function dueReview(r:Cycle,today:string){
 const dates=[r.next_review_date,r.risk_status==="accepted"?r.decision_review_date:null];
 if(r.sensitive_system) dates.push(r.reviewed_on?shift(r.reviewed_on,1):today,r.assessment_date?shift(r.assessment_date,12):today);
 return dates.filter((d):d is string=>!!d).sort()[0]||null;
}
export function annual(r:Cycle,today:string){return !!r.sensitive_system&&(!r.assessment_date||shift(r.assessment_date,12)<=today)}
