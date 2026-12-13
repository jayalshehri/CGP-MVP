export const packs = {
  soc:"الرصد والاستجابة · SIEM/SOC",dlp:"منع تسرب البيانات · DLP",pam:"الحسابات المميّزة · PAM",
  infra:"البنية التحتية والشبكات",app:"التطبيقات والتطوير", cloud:"الخدمات السحابية",security:"الحلول الأمنية",
  managed:"الخدمات المدارة",ai:"الذكاء الاصطناعي",governance:"الاستشارات والحوكمة",integration:"التكامل والربط",sensitive:"الأنظمة الحساسة"
};
export type Pack=keyof typeof packs;
export type Condition="external"|"internet"|"integrates"|"externalData"|"remote"|"usb";
export const questions:Record<Condition,string>={
  external:"هل يشارك طرف خارجي؟",internet:"هل توجد مكوّنات متاحة عبر الإنترنت؟",integrates:"هل يتصل الحل بأنظمة أخرى؟",
  externalData:"هل يعالج المزوّد بيانات الجهة؟",remote:"هل يحتاج المزوّد إلى دخول عن بُعد؟",usb:"هل يشمل النطاق وسائط USB؟"
};
export type Scope={packs:Pack[]; stage:string; host:string; classification:string} & Record<Condition,string>;
export const stages=["التخطيط","التعاقد","التصميم","التنفيذ","قبل الإطلاق","التشغيل"];
export const hosts=["داخل الجهة","سحابي","هجين","لا ينطبق"];
export const classes=["عام","مقيد","سري","سري للغاية"];
export function emptyScope():Scope {
 return {packs:[],host:"",stage:"",classification:"",external:"",internet:"",integrates:"",externalData:"",remote:"",usb:""};
}
export const examples=[
 {id:"soc",title:"منصة الرصد والاستجابة",code:"SIEM/SOC",scope:{...emptyScope(),packs:["soc","managed"],host:"هجين",classification:"سري",stage:"التنفيذ",external:"نعم",externalData:"لا",internet:"لا",remote:"نعم",integrates:"نعم"}},
 {id:"dlp",title:"منع تسرب البيانات",code:"DLP",scope:{...emptyScope(),packs:["dlp","security"],host:"داخل الجهة",classification:"مقيد",stage:"التصميم",external:"لا",internet:"لا",integrates:"نعم",usb:"نعم"}},
 {id:"pam",title:"إدارة الحسابات المميّزة",code:"PAM",scope:{...emptyScope(),packs:["pam","security"],host:"داخل الجهة",classification:"سري للغاية",stage:"قبل الإطلاق",external:"لا",internet:"لا",integrates:"نعم"}}
] satisfies {id:string;title:string;code:string;scope:Scope}[];
export function guessScope(title:string):Scope{
 const patterns:[RegExp,Pack][]=[[/\b(siem|soc|mdr)\b|الرصد والاستجابة/i,"soc"],[/\bdlp\b|منع تسرب/i,"dlp"],[/\bpam\b|الحسابات الممي/i,"pam"],[/خدم\S* مدار|managed service/i,"managed"],[/سحاب|\bcloud\b/i,"cloud"],[/الذكاء الاصطناعي|\bAI\b/i,"ai"],[/تطبيقات|تطوير برمج/i,"app"],[/البنية التحتية|الشبكات/,"infra"],[/التكامل والربط/,"integration"],[/الحوكمة|استشار/,"governance"]];
 return {...emptyScope(),packs:patterns.filter(([re])=>re.test(title)).map(([,pack])=>pack)};
}

export type Rule={id:string;title:string;why:string;accept:string;proof:string;ref:string;stage:string;owner:string;due:string;reason:string};
export type Row=Rule & {state:"جديد"|"بانتظار التحقق"|"معاد"|"متحقق";evidence:string;note:string};
export const owners=["فريق الأمن السيبراني","فريق الشبكات","فريق البنية التحتية","فريق التطبيقات","فريق الهوية","فريق المشروع"];
type Entry=[string,string,string,string,string,string,number,number];
const library:Entry[]=[
 ["base","توثيق نطاق المسؤوليات","جميع المشاريع","تحديد المالك ومسؤوليات التنفيذ والمراجعة قبل التسليم.","مصفوفة مسؤوليات محدّثة","ECC · الحوكمة",0,5],
 ["soc","تغطية مصادر السجلات","الرصد والاستجابة","مطابقة المصادر ذات الأولوية مع السجلات المستلمة وإثبات وصول حدث اختباري لكل مصدر.","تقرير تغطية المصادر وعينة منزوعة البيانات الحساسة","ECC · سجلات الأحداث والمراقبة",3,0],
 ["soc","الاحتفاظ بالسجلات واسترجاعها","الرصد والاستجابة","توثيق مدة الحفظ المعتمدة وإثبات إمكانية استرجاع عينة ضمن المدة.","سياسة الاحتفاظ ونتيجة اختبار استرجاع","ECC · سجلات الأحداث والمراقبة",4,2],
 ["soc","اختبار مسار التصعيد","الرصد والاستجابة","تأكيد انتقال بلاغ تجريبي إلى المسؤول المناوب ضمن الوقت المتفق عليه.","محضر تمرين التصعيد","ECC · إدارة الحوادث",4,0],
 ["dlp","تغطية قنوات نقل البيانات","منع تسرب البيانات","تحديد القنوات المشمولة وربط كل تصنيف بقرار التقييد أو التنبيه واختباره ببيانات مصطنعة.","مصفوفة القنوات والتصنيفات ونتائج الاختبار","DCC · حماية البيانات",3,0],
 ["dlp","ضبط استثناءات منع التسرب","منع تسرب البيانات","تحديد صاحب صلاحية الاستثناء ومدته ومراجعة انتهاء الاستثناء.","سجل استثناءات تجريبي","DCC · حماية البيانات",4,0],
 ["usb","ضبط وسائط التخزين","وسائط USB ضمن النطاق","التحقق من تطبيق سياسة النقل على الوسائط المسموحة والمحظورة.","نتيجة اختبار الوسائط","DCC · وسائط التخزين",4,2],
 ["pam","حصر الحسابات المميّزة","إدارة الوصول المميّز","مطابقة قائمة الحسابات المشمولة مع حسابات الخزنة وتعيين مالك لكل حساب.","تقرير التغطية دون أسرار","ECC · الهوية والصلاحيات",2,4],
 ["pam","مراجعة الجلسات المميّزة","إدارة الوصول المميّز","إثبات ربط الجلسة بهوية مستخدم وصلاحية محددة ومراجعة سجلها.","محضر مراجعة جلسة اختبارية","ECC · الهوية والصلاحيات",4,4],
 ["pam","اختبار الوصول الطارئ","إدارة الوصول المميّز","توثيق الموافقة والإشعار وإلغاء الوصول بعد انتهاء الحاجة.","محضر اختبار الوصول الطارئ","ECC · الهوية والصلاحيات",4,4],
 ["infra","مراجعة الفصل بين الشبكات","البنية التحتية","مراجعة مسارات الاتصال المصرح بها وربطها بالحاجة التشغيلية.","مخطط معتمد وجدول الاتصالات","ECC · أمن الشبكات",2,1],
 ["app","مراجعة أمن الإصدار","تطوير التطبيقات","مراجعة نتائج اختبارات الإصدار وتوثيق معالجة الملاحظات المانعة.","تقرير مراجعة الإصدار","ECC · أمن التطبيقات",4,3],
 ["cloud","تحديد مسؤوليات الاستضافة","استضافة سحابية أو هجينة","تحديد مسؤوليات الجهة والمزوّد عن الوصول والحفظ والاستعادة.","مصفوفة المسؤولية المشتركة","CCC · الحوسبة السحابية",1,2],
 ["security","تقييد إدارة الحل الأمني","حل أمني","حصر صلاحيات الإدارة ومراجعة فصل الأدوار.","تقرير أدوار الإدارة","ECC · الهوية والصلاحيات",3,4],
 ["managed","اتفاقية الإبلاغ والتصعيد","خدمة مدارة","تعيين نقاط الاتصال واعتماد أوقات الإشعار والتصعيد.","ملحق مستوى الخدمة","ECC · الأطراف الخارجية",1,5],
 ["ai","مراجعة بيانات النموذج","استخدام الذكاء الاصطناعي","توثيق البيانات المسموح باستخدامها ومراجعة الاحتفاظ بالمدخلات والمخرجات.","تقييم استخدام البيانات","DCC · حماية البيانات",2,3],
 ["governance","ضبط تداول المخرجات","استشارات أو حوكمة","تحديد مستلمي المخرجات وتصنيفها وآلية تسليمها وإتلاف النسخ المؤقتة.","سجل تسليم المخرجات","DCC · حماية البيانات",1,5],
 ["integration","حماية نقل البيانات","التكامل مع أنظمة أخرى","مراجعة حماية قنوات الربط وهوية الأطراف وفق معيار الجهة.","محضر مراجعة إعدادات الربط","ECC · التشفير / DCC · نقل البيانات",3,1],
 ["sensitive","مراجعة استمرارية الخدمة","نظام حساس","توثيق تجربة الاستعادة ومقارنتها بالمستهدف المعتمد.","تقرير الاستعادة","CSCC · الصمود السيبراني",4,2],
 ["external","تحديد التزامات المزوّد","مشاركة طرف خارجي","توثيق المتطلبات الأمنية ونقطة الإبلاغ وإنهاء الوصول عند انتهاء العقد.","ملحق الأمن السيبراني","ECC · الأطراف الخارجية",1,5],
 ["externalData","تنظيم معالجة بيانات الجهة","معالجة خارجية للبيانات","تحديد أغراض المعالجة وحدودها وإعادة البيانات أو حذفها عند انتهاء الخدمة.","اتفاقية معالجة البيانات","DCC · الأطراف الخارجية",1,5],
 ["remote","تقييد وصول المزوّد","وصول خارجي عن بُعد","ربط كل صلاحية باسم ومدة ومراجعة سجلات الدخول وإيقافها بعد انتهاء الحاجة.","سجل مراجعة الصلاحيات","ECC · الهوية والصلاحيات",3,4],
 ["internet","مراجعة الخدمات المكشوفة","خدمة متاحة عبر الإنترنت","مراجعة الخدمات المنشورة وحصرها في النطاق الموافق عليه.","محضر مراجعة التعرض الخارجي","ECC · أمن الشبكات",4,1],
 ["data","حماية البيانات المصنفة","التصنيف أعلى من عام","توثيق ضوابط الوصول والحماية في التخزين والنقل بحسب التصنيف.","تقرير مراجعة حماية البيانات","DCC · حماية البيانات / ECC · التشفير",3,0]
];
export function visibleQuestions(s:Scope):Condition[]{
 const keys:Condition[]=["external","internet","integrates"];
 if(s.external==="نعم")keys.push("externalData","remote");
 if(s.packs.includes("dlp"))keys.push("usb");
 return keys;
}
export function suggest(s:Scope):Rule[]{
 const active=new Set<string>(["base",...s.packs]);
 if(["سحابي","هجين"].includes(s.host))active.add("cloud");
 if(s.classification&&s.classification!=="عام")active.add("data");
 for(const key of visibleQuestions(s))if(s[key]==="نعم")active.add(key==="integrates"?"integration":key);
 return library.flatMap(([key,title,why,accept,proof,ref,stage,owner],i)=>active.has(key)?[{
 id:"T"+(i+1),title,why,accept,proof,ref,stage:stages[stage],owner:owners[owner],due:"",reason:""
 }]:[]);
}
export function makeRow(rule:Rule):Row{return {...rule,state:"جديد",note:"",evidence:""}}
export function copyRow(r:Row):Row {
 return makeRow({id:r.id,title:r.title,why:r.why,ref:r.ref,accept:r.accept,proof:r.proof,stage:r.stage,owner:"",due:"",reason:""});
}
export function missing(s:Scope) {
 return [!s.packs.length?"نوع المشروع":"",!s.host?"الاستضافة":"",!s.classification?"تصنيف البيانات":"",!s.stage?"مرحلة المشروع":"",
 ...visibleQuestions(s).map(k=>!s[k]?questions[k]:"")].filter(Boolean)
}
export function reconcile(s:Scope,previous:Row[]){
 const next=suggest(s);
 return [...next.map(rule=>previous.find(row=>row.id===rule.id)??makeRow(rule)),...previous.filter(row=>row.id.startsWith("M")&&!next.some(r=>r.title===row.title))];
}

