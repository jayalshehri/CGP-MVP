import { sections } from "./standard";

export const kinds = {
  tls: "اتصال TLS أو HTTPS", ipsec: "ربط IPsec", storage: "تشفير التخزين",
  certificates: "شهادة رقمية", signing: "توقيع رقمي", keys: "إدارة مفاتيح",
  ssh: "وصول SSH", dns: "DNSSEC", bluetooth: "Bluetooth", mobile: "اتصالات متنقلة",
  wifi: "شبكة لاسلكية", kerberos: "Kerberos", e2ee: "تشفير من طرف إلى طرف",
  rng: "توليد أعداد عشوائية", other: "استخدام آخر"
};
export const levels = {basic:"متوسط", advanced:"متقدم"};
export const quantum = {
  unknown:"بانتظار التحقق", none:"لا توجد حماية مثبتة في الإعداد الحالي",
  hybrid:"تشفير ما بعد الكم بتصميم هجين", psk:"مفاتيح مشتركة مسبقًا", qkd:"توزيع كمي للمفاتيح"
};
export const statuses = {pending:"بانتظار التحقق", pass:"متوافق", partial:"متوافق جزئيًا", fail:"غير متوافق"};
export const priorities = {critical:"حرجة",high:"عالية",medium:"متوسطة",low:"منخفضة"};
export const classifications: Record<string,string> = {public:"عام",internal:"مقيد",confidential:"سري",restricted:"سري للغاية"};
export type Rating = keyof typeof statuses;
export type Info = {
  name:string; owner:string; classification:string; scope:string; kind:keyof typeof kinds;
  level:keyof typeof levels; quantum:keyof typeof quantum; protocol:string; algorithm:string;
  keyLength:string; exchange:string; management:string; proof:string; remarks:string;
  ratings:Record<string,Rating>; checkEvidence?:Record<string,number>; quantumDetail?:string; legacyReason?:string; downgrade?:boolean; activated?:boolean; combiner?:boolean; nextReview?:string; engine?:number; extra:string[]; priority:keyof typeof priorities;
  action:string; assignee:string; due:string;
};
export type Assessment = {
  id:string; usage_id:string; revision:number; created_by?:string; asset_id:number|null; created_at:string;
  evidence_id:number|null; project_id:number|null; risk_id:number|null; details:Info;
};
export type Asset = {id:number; asset_code:string; name_ar:string; business_owner:string;
  technical_owner:string|null; data_classification:string|null};
export type Evidence = {id:number; evidence_name:string; control_id:number; is_current:boolean;
  valid_until:string|null; status:string};
export type Usage = {id:string; asset_id:number; name:string; owner:string; kind:Info["kind"]; classification:string; scope:string; level:Info["level"]; cloud:boolean; sensitive:boolean; data_state:string; is_test:boolean; rationale:string; created_at:string};
export type Material = {id:string; usage_id:string; name:string; type:"certificate"|"key"; role:string; algorithm:string; protection:string; starts_on:string; expires_on:string; lifecycle:string; evidence_id:number|null; created_at:string};
export type Verification = {id:string; assessment_id:string; reviewer:string; decision:"verified"|"returned"; note:string; created_at:string};
export const dataStates:Record<string,string>={transit:"أثناء النقل",rest:"أثناء التخزين",processing:"أثناء المعالجة",other:"استخدام آخر"};
export const classRank:Record<string,number>={public:1,internal:2,confidential:3,restricted:4};
export function requiredLevel(u:Usage,asset?:Asset):Info["level"] {
  return u.cloud || Math.max(classRank[u.classification]||0,classRank[asset?.data_classification||""]||0)>=3 ? "advanced":u.level;
}
export type Data = { usages:Usage[]; materials:Material[]; verifications:Verification[]; userId:string;
  assets:Asset[]; records:Assessment[]; evidence:Evidence[];
  controls:{id:number; control_code:string; title_ar:string}[];
  projects:{id:number; project_code:string; name_ar:string}[];
  risks:{id:number; risk_code:string; risk_title:string; asset_id:number|null; is_test:boolean}[];
  manage:boolean;
};

const profiles: Record<Info["kind"],string> = {
  tls:"3-6 4-1 4-3 5-1 5-2", ipsec:"3-6 4-1 4-2", storage:"3-1",
  certificates:"3-8 5-1 5-2", signing:"3-8", keys:"3-4 3-5",
  ssh:"3-6 4-1 4-5", dns:"4-1 4-4", bluetooth:"4-1 4-6", mobile:"4-1 4-7",
  wifi:"4-1 4-8", kerberos:"4-1 4-9", e2ee:"3-6 3-9 4-1", rng:"7-1 7-2", other:""
};

export function requiredSections(d:Info) {
  const codes = new Set(["1-2","2-5","6-1","6-2",...(profiles[d.kind] || "").split(" ")]);
  if (d.quantum==="qkd") { codes.add("8-1"); codes.add("8-2"); }
  if (d.quantum==="hybrid") codes.add("2-4");
  if (/AES|Camellia|Serpent/i.test(d.algorithm)) codes.add("2-2");
  if (/ChaCha20|SNOW|SOSEMANUK/i.test(d.algorithm)) codes.add("2-1");
  if (/RSA|ECDH|FFDH/i.test(d.algorithm+" "+d.exchange)) codes.add("2-4");
  if (/GCM|CCM|Poly1305/i.test(d.algorithm)) codes.add("3-2");
  return codes;
}

// Only explicitly supported profiles can pass automated checks. Unknown configurations require specialist review.
const tls13:Record<string,number>={TLS_AES_128_GCM_SHA256:128,TLS_AES_256_GCM_SHA384:256,TLS_CHACHA20_POLY1305_SHA256:256};
const tls12:Record<string,number>={TLS_ECDHE_ECDSA_WITH_AES_128_GCM_SHA256:128,TLS_ECDHE_ECDSA_WITH_AES_256_GCM_SHA384:256,TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256:128};
const weak=/\b(MD5|SHA[- ]?1|RC4|DES|3DES|RC2|NULL)\b/i;
export function technical(d:Info) {
  const issues:{id:string;text:string}[]=[];
  const incomplete:string[]=[];
  const fail=(id:string,text:string)=>issues.push({id,text});
  const advanced=d.level==="advanced";
  const alg=d.algorithm.trim().toUpperCase(), proto=d.protocol.trim().toUpperCase(), bits=Number(d.keyLength);
  if(weak.test([d.algorithm,d.exchange,d.protocol].join(" "))) fail("2-2 / 2-3","خوارزمية قديمة أو غير مقبولة لهذا الاستخدام؛ راجع المرجع.");
  if(!Number.isInteger(bits)||bits<=0) incomplete.push("طول المفتاح غير محدد أو غير صالح.");
  if(d.kind==="tls"){
    const suite=proto==="TLS 1.3"?tls13[alg]:proto==="TLS 1.2"?tls12[alg]:undefined;
    if(/^(SSL|TLS ?1(?:\.0|\.1)?$)/i.test(proto)) fail("4-3-1","إصدار TLS/SSL قديم.");
    else if(!suite) incomplete.push("حزمة أو إصدار TLS خارج قائمة التحقق الآلي؛ يلزم تحقق تخصصي.");
    else if(bits!==suite || (advanced&&suite<256)) fail("4-3","حزمة التشفير أو طول المفتاح لا يطابق المستوى المحدد.");
    if(proto==="TLS 1.2" && !d.legacyReason?.trim()) fail("4-3-1","TLS 1.2 يتطلب توثيق الحاجة للأنظمة القديمة.");
    if(!d.downgrade) fail("4-3-2","يجب التحقق من منع خفض الإصدار والحزم الضعيفة.");
  }else if(d.kind==="ipsec"){
    if(proto!=="IKEV2 / ESP") incomplete.push("صيغة التحقق المدعومة: IKEv2 / ESP (مع التحقق من السرية والتوثيق).");
    if(!["ENCR_AES_GCM_16","ENCR_AES_CCM_16"].includes(alg)) incomplete.push("حزمة IPsec غير مشمولة بالتحقق الآلي.");
    else if(!(advanced?[256]:[128,192,256]).includes(bits)) fail("4-2 / 2-2","طول مفتاح IPsec لا يطابق مستوى الحماية.");
  }else if(d.kind==="storage"){
    if(!/^(AES-GCM|AES-XTS|AES-CCM)$/.test(alg)) incomplete.push("نمط التخزين غير مشمول بالتحقق الآلي.");
    else if(!(advanced?[256]:[128,192,256]).includes(bits)) fail("2-2","طول مفتاح AES لا يطابق المستوى (لكل مفتاح في XTS).");
    if(alg==="AES-XTS"&&!/disk|volume|قرص|وحدة تخزين/i.test(d.protocol)) incomplete.push("يقتصر XTS على استخدام التخزين الملائم؛ وضّح التقنية.");
  }else{
    incomplete.push("هذا النوع يتطلب تحققًا تخصصيًا من جميع معاملات البروتوكول؛ لا يُعتمد آليًا.");
  }
  if(d.quantum==="none") fail("2-5-1","لا توجد حماية كمية مثبتة؛ حدّد إجراء المعالجة.");
  else if(d.quantum==="unknown"||!d.activated) incomplete.push("مسار الحماية الكمية المطبق غير مثبت.");
  else if(d.quantum==="hybrid"){
    const q=(d.quantumDetail||"").trim().toUpperCase();
    if(!(advanced?["ML-KEM-1024","FRODOKEM-1344"]:["ML-KEM-768","ML-KEM-1024","FRODOKEM-976","FRODOKEM-1344"]).includes(q)||!d.combiner)
      incomplete.push("وثّق معاملات KEM المعتمدة ودمج المفتاحين التقليدي وما بعد الكمي.");
  }else incomplete.push("مسار PSK/QKD يحتاج تحققًا تخصصيًا من ملاءمته، ولا يكفي اختياره لإثبات الجاهزية.");
  return {issues,incomplete};
}

export function evidenceValid(id:number|undefined,data:Data,today:string,section?:string){
  const e=data.evidence.find(x=>x.id===id);
  const codes=section?.startsWith("6-")?["2-8-3-2"]:section==="1-2"?["2-8-3-1","2-8-3-3"]:["2-8-3-1","2-8-3-3"];
  return !!e&&e.status==="accepted"&&e.is_current&&(!e.valid_until||e.valid_until>=today)&&data.controls.some(c=>c.id===e.control_id&&codes.includes(c.control_code));
}
export function result(row:Assessment,data:Data,today:string){
  const d=row.details;
  const u=data.usages.find(x=>x.id===row.usage_id);
  const asset=data.assets.find(a=>a.id===row.asset_id);
  const level=u?requiredLevel(u,asset):d.level;
  const effective={...d,level};
  const {issues,incomplete}=technical(effective);
  const applicable=sections.filter(([id])=>requiredSections(effective).has(id)||(d.extra||[]).includes(id));
  const ratings=applicable.map(([id])=>d.ratings?.[id]||"pending");
  const missing=applicable.filter(([id])=>d.ratings?.[id]!=="pass"||!evidenceValid(d.checkEvidence?.[id],data,today,id));
  if(!u||d.engine!==2) incomplete.push("تقييم قديم؛ يلزم حصر الاستخدام وإعادة تقييمه بالمنهجية الجديدة.");
  if(!asset||!classRank[asset.data_classification||""]||!u||!classRank[u.classification]||(classRank[u.classification]||0)<(classRank[asset.data_classification||""]||0)||d.level!==level)
    incomplete.push("تصنيف الأصل أو مستوى الحماية يحتاج إلى إعادة تحقق.");
  if(!d.nextReview||d.nextReview<today) incomplete.push("موعد المراجعة غير محدد أو مستحق.");
  const verification=data.verifications.find(v=>v.assessment_id===row.id);
  if((u?.kind==="tls"||u?.kind==="ipsec")&&u.data_state!=="transit"||u?.kind==="storage"&&u.data_state!=="rest") incomplete.push("حالة البيانات لا تطابق نوع الاستخدام.");
  const eligible=!!u&&issues.length===0&&!incomplete.length&&!missing.length&&ratings.every(x=>x==="pass");
  const approved=verification?.decision==="verified"&&!!row.created_by&&verification.reviewer!==row.created_by;
  let status:Rating="pending";
  if(issues.length||ratings.includes("fail")) status="fail";
  else if(ratings.includes("partial")) status="partial";
  else if(eligible&&approved) status="pass";
  const gap=status==="fail"||status==="partial";
  return {status,issues,incomplete,applicable,missing,gap,qReady:status==="pass",eligible,verification,overdue:gap&&!!d.due&&d.due<today};
}
export function materialStatus(m:Material,u:Usage|undefined,data:Data,today:string) {
  if(m.lifecycle!=="active") return {label:"غير نشط",status:"pending"};
  if(m.starts_on>today) return {label:"لم يبدأ التفعيل",status:"pending"};
  if(m.expires_on<today) return {label:"منتهي",status:"fail"};
  const advanced=u&&requiredLevel(u,data.assets.find(a=>a.id===u.asset_id))==="advanced";
  if(m.type==="certificate" && /^RSA[- ]?(\d+)$/i.test(m.algorithm) && Number(m.algorithm.match(/\d+/)?.[0])<(m.role==="root"?4096:3072)) return {label:"راجع طول مفتاح الشهادة",status:"fail"};
  const max=m.type==="certificate"?(m.role==="root"?20:m.role==="intermediate"?5:advanced?1:2):m.protection==="hsm"?(advanced?3:5):2;
  const limit=new Date(m.starts_on+"T00:00:00Z");limit.setUTCFullYear(limit.getUTCFullYear()+max);
  if(m.expires_on>limit.toISOString().slice(0,10)||m.type==="key"&&advanced&&m.protection!=="hsm")
    return {label:"راجع مدة الصلاحية والحماية",status:"fail"};
  if((Date.parse(m.expires_on)-Date.parse(today))/86400000<=30) return {label:"ينتهي خلال 30 يومًا",status:"partial"};
  return {label:"ساري زمنيًا · ليس اعتمادًا",status:"pending"};
}
