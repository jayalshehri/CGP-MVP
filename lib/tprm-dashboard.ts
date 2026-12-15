export type TprmSummary = {
  id:number; test:boolean; active:boolean; name:string; service:string; state:string; decision:boolean;
  needsAssessment:boolean; overdue:boolean; pendingEvidence:boolean; timingGap:boolean; high:boolean;
  inherent:[number,number]|null; residual:[number,number]|null; owner:string; due:string|null; actionCount:number;
};
export const tprmFilters:Record<string,string>={active:"الخدمات الفعلية النشطة",decisions:"بانتظار قرارك",high:"متبقي مرتفع أو كارثي",assessment:"تحتاج تقييمًا أو تحديثًا",evidence:"أدلة غير مكتملة",overdue:"متابعة مستحقة",timing:"فجوات توقيت التعاقد",tests:"بيانات الاختبار",actions:"معالجات مفتوحة"};
export const riskBand=(score:number)=>score<=2?"veryLow":score<=7?"low":score<=14?"medium":score<=19?"high":"catastrophic";
export function point(l:number|null|undefined,i:number|null|undefined):[number,number]|null{
  return typeof l==="number"&&typeof i==="number"&&Number.isInteger(l)&&Number.isInteger(i)&&l>=1&&l<=5&&i>=1&&i<=5?[l,i]:null;
}
export function tprmMatch(r:TprmSummary,key:string):boolean{
  if(key==="tests")return r.test;
  if(r.test||!r.active)return false;
  if(key==="active")return true;
  if(key==="decisions")return r.decision;
  if(key==="high")return r.high;
  if(key==="assessment")return r.needsAssessment;
  if(key==="evidence")return r.pendingEvidence;
  if(key==="overdue")return r.overdue;
  if(key==="timing")return r.timingGap;
  if(key==="actions")return r.actionCount>0;
  const match=/^(inherent|residual)-([1-5])-([1-5])$/.exec(key);
  if(match){const position=match[1]==="inherent"?r.inherent:r.residual;return !!position&&position[0]===Number(match[2])&&position[1]===Number(match[3]);}
  return false;
}
export function tprmLabel(key:string){
  const match=/^(inherent|residual)-([1-5])-([1-5])$/.exec(key);
  return tprmFilters[key]??(match?`الخطر ${match[1]==="inherent"?"الكامن":"المتبقي"} · احتمال ${match[2]} × أثر ${match[3]}`:"السجل الكامل");
}
