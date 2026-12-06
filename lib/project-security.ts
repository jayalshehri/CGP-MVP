const inScope = {yes:"ضمن النطاق",no:"خارج النطاق"};
const policyAction = {block:"منع وتسجيل",alert:"تنبيه وتسجيل",excluded:"خارج النطاق"};
export const fields = {
  kind: {label:"نوع المشروع", question:"ما نوع المشروع؟",values:{dlp:"منع تسرب البيانات (DLP)",esign:"منصة توقيع إلكتروني",other:"مشروع آخر"}},
  stage:{label:"المرحلة الحالية",question:"في أي مرحلة المشروع الآن؟",values:{planning:"التخطيط",contracting:"التعاقد",design:"التصميم",implementation:"التنفيذ",go_live:"قبل الإطلاق",operation:"التشغيل"}},
  hosting:{label:"الاستضافة",question:"كيف ستُستضاف المنصة؟",values:{saas:"خدمة سحابية جاهزة (SaaS)",cloud:"بنية سحابية تديرها الجهة",on_prem:"داخل الجهة"}},
  data_class:{label:"تصنيف المستندات",question:"ما أعلى تصنيف للمستندات داخل المنصة؟",values:{public:"عام",restricted:"مقيد",secret:"سري",top_secret:"سري للغاية"}},
  internet:{label:"الوصول من الإنترنت",question:"هل ستكون المنصة متاحة من الإنترنت؟",values:{yes:"نعم",no:"لا"}},
  third_party:{label:"طرف خارجي",question:"هل يوجد مزوّد أو طرف خارجي في نطاق المشروع؟",values:{yes:"نعم",no:"لا"}},
  external_documents:{label:"معالجة المستندات خارجيًا",question:"هل يعالج المزوّد مستندات العمل؟",values:{yes:"نعم",no:"لا"}},
  integrations:{label:"التكاملات",question:"هل تتكامل المنصة مع أنظمة أخرى؟",values:{yes:"نعم",no:"لا"}},
  technical_work:{label:"نطاق العمل التقني",question:"هل ينشئ المشروع خدمة تقنية أو يغيّر أصلًا معلوماتيًا أو تقنيًا؟",values:{yes:"نعم",no:"لا"}},
  bespoke:{label:"تطوير برمجي",question:"هل يشمل النطاق تطوير تطبيق أو مكوّن برمجي خاص بالجهة؟",values:{yes:"نعم",no:"لا"}},
  major_change:{label:"تغيير جوهري",question:"هل تتغير البنية التحتية التقنية تغييرًا جوهريًا؟",values:{yes:"نعم",no:"لا"}},
  new_service:{label:"خدمة أو منتج جديد",question:"هل سيُطلق المشروع خدمة أو منتجًا تقنيًا جديدًا؟",values:{yes:"نعم",no:"لا"}},
  external_cloud:{label:"استخدام مزوّد سحابي",question:"هل يستضيف مزوّد سحابي بيانات الجهة أو يعالجها أو يديرها ضمن المشروع؟",values:{yes:"نعم",no:"لا"}},
  supplier_impact:{label:"أثر تعطل الطرف الخارجي",question:"هل قد يؤثر إخلال الطرف الخارجي بالتزاماته على بيانات الجهة أو خدماتها؟",values:{yes:"نعم",no:"لا"}},
  dlp_email:{label:"البريد الإلكتروني",question:"هل يشمل النطاق البريد الإلكتروني؟",values:inScope},
  dlp_endpoint:{label:"الأجهزة الطرفية",question:"هل يشمل النطاق الأجهزة الطرفية؟",values:inScope},
  dlp_usb:{label:"وسائط USB",question:"هل يشمل النطاق وسائط USB؟",values:inScope},
  dlp_web:{label:"الرفع للويب",question:"هل يشمل النطاق الرفع إلى مواقع الويب؟",values:inScope},
  dlp_public:{label:"البيانات العامة",question:"كيف تُعامل البيانات العامة؟",values:policyAction},
  dlp_restricted:{label:"البيانات المقيدة",question:"كيف تُعامل البيانات المقيدة؟",values:policyAction},
  dlp_secret:{label:"البيانات السرية",question:"كيف تُعامل البيانات السرية؟",values:policyAction},
  dlp_top_secret:{label:"البيانات السرية للغاية",question:"كيف تُعامل البيانات السرية للغاية؟",values:policyAction},
  dlp_exceptions:{label:"الاستثناءات",question:"هل يُسمح باستثناءات من سياسات المنع؟",values:{yes:"نعم",no:"لا"}},
  dlp_approver:{label:"اعتماد الاستثناء",question:"من يعتمد الاستثناء؟",values:{cyber:"الأمن السيبراني",owner:"مالك البيانات",joint:"اعتماد مشترك",delegated:"صاحب الصلاحية وفق التفويض"}},
  dlp_expiry:{label:"انتهاء الاستثناء",question:"متى ينتهي الاستثناء؟",values:{date:"في تاريخ محدد",task:"عند انتهاء المهمة أو حلول الحد الزمني"}},
  dlp_vendor:{label:"اطلاع المزوّد",question:"ما الذي يستطيع المزوّد الاطلاع عليه عند التحقيق؟",values:{content:"محتوى الملف",metadata:"بيانات الحادثة فقط",none:"لا يملك صلاحية الاطلاع"}},
};
export type Field = keyof typeof fields;
export type Answers = Record<Field,string>;
export const fieldKeys = Object.keys(fields) as Field[];
export const emptyAnswers = ():Answers => Object.fromEntries(fieldKeys.map(key=>[key,"unknown"])) as Answers;
export const outcomeLabels = {applies:"ينطبق",not_applicable:"لا ينطبق وفق القاعدة",pending:"بانتظار معلومات"} as const;
export type Outcome=keyof typeof outcomeLabels;
export type Ref={id:number;code:string;title:string;framework:string;version:string;coverage:string;confidence:string};
export type Template={
  regulatory_ref?:string|null;
  id:number;code:string;version:number;title:string;description:string;conditions:Partial<Record<Field,string[]>>;due_stage:string;
  acceptance:string;expected_evidence:string;catalog_id:number|null;demo:boolean;state:"draft"|"approved"|"retired";
};
export type Proposal=Omit<Template,"state">&{
  declaration?:Declaration|null;
  references:Ref[];outcome:Outcome;missing:Field[];mismatch:Field[];matched:Field[];basis:Partial<Answers>;
  override?:{outcome:Outcome|"reset";reason:string;by:string;at:string};
};
export const finalOutcome=(x:Proposal):Outcome=>x.override&&x.override.outcome!=="reset"?x.override.outcome:x.outcome;
export type Assessment={id:number;revision:number;state:"draft"|"approved"|"superseded";answers:Answers;results:Proposal[];approved_at:string|null;approved_by:string|null};
export type Requirement={
  id:number;title_ar:string;requirement_code:string;security_template_code:string;security_assessment_id:number;security_snapshot:Proposal;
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
  function detectKind(value:string) {
    const dlp=/\bdlp\b|data loss prevention|منع تس(?:رب|ريب) البيانات/.test(value);
    const esign=/توقيع\s*(?:الكتروني|رقمي)|e[- ]?sign(?:ature|ing)/.test(value);
    return dlp===esign ? undefined : dlp ? "dlp" : "esign";
  }
  const kind=detectKind(normalize(p.name_ar)) ?? detectKind(text);
  if(kind) out.kind=kind;
  const hostingCandidates=[[/\bsaas\b|سحابي(?:ة|ه)\s+جاهز/i,"saas"],[/\bon[- ]?prem(?:ises)?\b|استضافة\s+داخلية/i,"on_prem"]] as const;
  const found=hostingCandidates.filter(([re])=>re.test(text));
  if(found.length===1&&!/(?:ليس|ليست|بدون|غير|not)\s+(?:\S+\s+)?(?:saas|استضافة)/i.test(desc))out.hosting=found[0][1];
  if(out.hosting==="saas")out.third_party="yes";
  const stage=describedStage(note) ?? describedStage(p.description_ar ?? "") ?? recordedStage(p.status);
  if(stage) out.stage=stage;
  if(/مصنف(?:ة|ه)?\s+سري\s+للغاية/.test(desc))out.data_class="top_secret";
  else if(/مصنف(?:ة|ه)?\s+سري/.test(desc))out.data_class="secret";
  else if(/مصنف(?:ة|ه)?\s+مقيد/.test(desc))out.data_class="restricted";
  else if(/مصنف(?:ة|ه)?\s+عام/.test(desc))out.data_class="public";
  return out;
}
export function recordedStage(status:string) {
  return ({planned:"planning",in_progress:"implementation"} as Record<string,string>)[status];
}
export function describedStage(text:string) {
  const value=text.replace(/[أإآ]/g,"ا").toLowerCase();
  if (/قبل (?:ال)?(?:اطلاق|تشغيل)|pre[- ]?launch/.test(value)) return "go_live";
  if (/مرحلة التخطيط|قيد التخطيط|في التخطيط/.test(value)) return "planning";
  if (/مرحلة التعاقد|قيد التعاقد/.test(value)) return "contracting";
  if (/مرحلة التصميم|قيد التصميم/.test(value)) return "design";
  if (/مرحلة التشغيل|قيد التشغيل/.test(value)) return "operation";
  if (/لم (?:يبدا|نبدا) التنفيذ/.test(value)) return undefined;
  if (/مرحلة التنفيذ|قيد التنفيذ|بدء التنفيذ|بدانا|بدا المشروع/.test(value)) return "implementation";
}
export const regulatoryFields:Field[] = ["technical_work","bespoke","major_change","new_service","external_cloud","supplier_impact"];
export function scopeVisible(key:Field, answers:Answers) {
  if (key==="supplier_impact") return answers.technical_work!=="no" && answers.third_party==="yes";
  if (key==="integrations" && answers.kind==="dlp") return answers.bespoke==="yes";
  if (regulatoryFields.includes(key) && key!=="technical_work") return answers.technical_work!=="no";
  return true;
}
export function questionKeys(answers:Answers):Field[] {
  if (answers.kind==="dlp") {
    return fieldKeys.filter(k => scopeVisible(k,answers) && (regulatoryFields.includes(k) || k==="data_class" || k==="integrations" || k==="kind" || k==="stage" || k==="third_party" ||
      (k.startsWith("dlp_") && !(k==="dlp_vendor" && answers.third_party!=="yes") &&
        !(["dlp_approver","dlp_expiry"].includes(k) && answers.dlp_exceptions!=="yes"))));
  }
  return fieldKeys.filter(k => scopeVisible(k,answers) && !k.startsWith("dlp_") && (k!=="external_documents" || answers.third_party!=="no"));
}
export function questionText(key:Field,kind:string) {
  if(kind==="esign") return fields[key].question;
  const neutral:Partial<Record<Field,string>>={
    hosting:"ما نموذج الاستضافة المستخدم في المشروع؟",data_class:"ما أعلى تصنيف للبيانات في النطاق؟",
    internet:"هل توجد مكونات متاحة من الإنترنت؟",external_documents:"هل يعالج الطرف الخارجي بيانات العمل؟",
    integrations:"هل يتكامل الحل مع أنظمة أخرى؟",
  };
  return neutral[key] ?? fields[key].question;
}
export function scopedAnswers(values:Answers):Answers {
  const result=emptyAnswers();
  for(const key of questionKeys(values)) result[key]=values[key] ?? "unknown";
  if(values.third_party==="no") result.external_documents="no";
  return result;
}
export function missingQuestions(answers:Answers){
  return questionKeys(answers).filter(key=>!answers[key] || answers[key]==="unknown");
}
export function sameSnapshot(previous:Proposal,next:Proposal){
  return (next.declaration?.status!=="gap" || previous.declaration?.status==="gap") && previous.id===next.id&&JSON.stringify(previous.basis)===JSON.stringify(next.basis)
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

export type Declaration = { status:"unknown"|"gap"|"documented"; note:string; date:string };
export type Declarations = Record<string,Declaration>;
export const declarationLabels = {unknown:"لم يُحسم",gap:"فجوة معروفة",documented:"توثيق أفاد به الفريق"};
export const eccSource = "https://cdn.nca.gov.sa/api/files/public/upload/e4c81aa9-a609-4823-abab-347283e29731_ECC-2-2024-AR-19092024-.pdf";
export function ruleOutcome(t:Template,answers:Answers):Outcome {
  let pending=false;
  for (const [key,allowed] of Object.entries(t.conditions)) {
    const answer=answers[key as Field];
    if (!answer || answer==="unknown") pending=true;
    else if (!allowed.includes(answer)) return "not_applicable";
  }
  return pending?"pending":"applies";
}
