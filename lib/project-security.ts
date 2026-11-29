export const fields = {
  kind: {label:"نوع المشروع", question:"هل المشروع منصة توقيع إلكتروني؟",values:{esign:"منصة توقيع إلكتروني",other:"مشروع آخر"}},
  stage:{label:"المرحلة الحالية",question:"في أي مرحلة المشروع الآن؟",values:{planning:"التخطيط",contracting:"التعاقد",design:"التصميم",implementation:"التنفيذ",go_live:"قبل الإطلاق",operation:"التشغيل"}},
  hosting:{label:"الاستضافة",question:"كيف ستُستضاف المنصة؟",values:{saas:"خدمة سحابية جاهزة (SaaS)",cloud:"بنية سحابية تديرها الجهة",on_prem:"داخل الجهة"}},
  data_class:{label:"تصنيف المستندات",question:"ما أعلى تصنيف للمستندات داخل المنصة؟",values:{public:"عام",restricted:"مقيد",secret:"سري",top_secret:"سري للغاية"}},
  internet:{label:"الوصول من الإنترنت",question:"هل ستكون المنصة متاحة من الإنترنت؟",values:{yes:"نعم",no:"لا"}},
  third_party:{label:"طرف خارجي",question:"هل يوجد مزوّد أو طرف خارجي في نطاق المشروع؟",values:{yes:"نعم",no:"لا"}},
  external_documents:{label:"معالجة المستندات خارجيًا",question:"هل يعالج المزوّد مستندات العمل؟",values:{yes:"نعم",no:"لا"}},
  integrations:{label:"التكاملات",question:"هل تتكامل المنصة مع أنظمة أخرى؟",values:{yes:"نعم",no:"لا"}},
};
export type Field = keyof typeof fields;
export type Answers = Record<Field,string>;
export const fieldKeys = Object.keys(fields) as Field[];
export const emptyAnswers = ():Answers => Object.fromEntries(fieldKeys.map(key=>[key,"unknown"])) as Answers;
export const outcomeLabels = {applies:"ينطبق",not_applicable:"لا ينطبق وفق القاعدة",pending:"بانتظار معلومات"} as const;
export type Outcome=keyof typeof outcomeLabels;
export type Ref={id:number;code:string;title:string;framework:string;version:string;coverage:string;confidence:string};
export type Template={
  id:number;code:string;version:number;title:string;description:string;conditions:Partial<Record<Field,string[]>>;due_stage:string;
  acceptance:string;expected_evidence:string;catalog_id:number|null;demo:boolean;state:"draft"|"approved"|"retired";
};
export type Proposal=Omit<Template,"state">&{
  references:Ref[];outcome:Outcome;missing:Field[];mismatch:Field[];matched:Field[];basis:Partial<Answers>;
  override?:{outcome:Outcome|"reset";reason:string;by:string;at:string};
};
export const finalOutcome=(x:Proposal):Outcome=>x.override&&x.override.outcome!=="reset"?x.override.outcome:x.outcome;
export type Assessment={id:number;revision:number;state:"draft"|"approved"|"superseded";answers:Answers;results:Proposal[];approved_at:string|null;approved_by:string|null};
export type Requirement={
  id:number;title_ar:string;requirement_code:string;security_template_code:string;security_snapshot:Proposal;
};
export type Item={
  requirement_id:number;security_current:boolean;security_state:"not_started"|"in_progress"|"to_verify"|"verified"|"returned"|"not_applicable";
  security_owner:string|null;security_due:string|null;security_note:string|null;
  security_exception:"requested"|"approved"|"rejected"|null;security_exception_reason:string|null;security_exception_decision:string|null;
  cybersecurity_requirements:Requirement;
};
export const executionLabels:Record<Item["security_state"],string>={not_started:"لم يبدأ",in_progress:"جارٍ التنفيذ",
  to_verify:"نُفّذ وبانتظار التحقق",verified:"تم التحقق",returned:"أُعيد للاستكمال",not_applicable:"لا ينطبق · معتمد"};
export type ProjectFacts={name_ar:string;project_code:string;description_ar?:string|null;solution_scope?:string|null;status:string;actual_start_date?:string|null};
export const fieldValue=(k:Field,v:string)=>v==="unknown"?"غير معروف":(fields[k].values as Record<string,string>)[v]??"غير معروف";
export const dueStage=(v:string)=>fieldValue("stage",v);

export function extractCandidates(note:string,p:ProjectFacts):Partial<Answers>{
  // Deliberately conservative. No files, external model, invented negatives or writes.
  const normalize=(value:string)=>value.normalize("NFKC").replace(/[\u064b-\u065f\u0670]/g,"").replace(/[إأآ]/g,"ا").toLowerCase();
  const desc=normalize(note);
  const text=normalize([note,p.name_ar,p.description_ar,p.solution_scope].filter(Boolean).join(" "));
  const out:Partial<Answers>={};
  if(/توقيع\s*(?:الكتروني|رقمي)|e[- ]?sign(?:ature|ing)/i.test(text))out.kind="esign";
  const hostingCandidates=[[/\bsaas\b|سحابي(?:ة|ه)\s+جاهز/i,"saas"],[/\bon[- ]?prem(?:ises)?\b|استضافة\s+داخلية/i,"on_prem"]] as const;
  const found=hostingCandidates.filter(([re])=>re.test(text));
  if(found.length===1&&!/(?:ليس|ليست|بدون|غير|not)\s+(?:\S+\s+)?(?:saas|استضافة)/i.test(desc))out.hosting=found[0][1];
  if(out.hosting==="saas")out.third_party="yes";
  if(/قبل\s+(?:اطلاق|التشغيل)|pre[- ]?launch/.test(desc))out.stage="go_live";
  else if(/بدأنا|بدانا|بدء التنفيذ|قيد التنفيذ/.test(desc)||p.status==="in_progress")out.stage="implementation";
  else if(p.status==="planned")out.stage="planning";
  if(/مصنف(?:ة|ه)?\s+سري\s+للغاية/.test(desc))out.data_class="top_secret";
  else if(/مصنف(?:ة|ه)?\s+سري/.test(desc))out.data_class="secret";
  else if(/مصنف(?:ة|ه)?\s+مقيد/.test(desc))out.data_class="restricted";
  else if(/مصنف(?:ة|ه)?\s+عام/.test(desc))out.data_class="public";
  return out;
}
export function missingQuestions(answers:Answers){
  return fieldKeys.filter(key=>answers[key]==="unknown" && (key!=="external_documents"||answers.third_party!=="no"));
}
export function sameSnapshot(previous:Proposal,next:Proposal){
  return previous.id===next.id&&JSON.stringify(previous.basis)===JSON.stringify(next.basis)
    &&JSON.stringify(previous.references)===JSON.stringify(next.references)
    &&(previous.override?.outcome??"reset")===(next.override?.outcome??"reset");
}
export function scopeDiff(candidate:Proposal,current?:Item){
  const outcome=finalOutcome(candidate);
  if(outcome==="pending")return current?"معلّق · يبقى البند الحالي":"معلّق لحين استكمال المعلومات";
  if(outcome==="not_applicable")return current?"استبعاد مقترح · يحتاج قرارًا مسببًا":"لا يُنشأ بند جديد";
  if(!current)return "بند جديد";
  return sameSnapshot(current.cybersecurity_requirements.security_snapshot,candidate)?"دون تغيير":"نسخة جديدة · يبقى السجل السابق وأدلته";
}
export function projectCompletion(items:Item[]){
  const active=items.filter(x=>x.security_current&&x.security_state!=="not_applicable");
  const verified=active.filter(x=>x.security_state==="verified"&&x.security_exception!=="approved").length;
  return {total:active.length,verified,pending:active.filter(x=>x.security_state==="to_verify").length,
    exceptions:active.filter(x=>x.security_exception==="approved"||x.security_exception==="requested").length,
    percentage:active.length?Math.round(100*verified/active.length):null};
}
