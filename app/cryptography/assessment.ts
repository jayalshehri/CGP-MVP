import { sections } from "./standard";

export const kinds = {
  tls: "اتصال TLS أو HTTPS", ipsec: "ربط IPsec", storage: "تشفير التخزين",
  certificates: "شهادة رقمية", signing: "توقيع رقمي", keys: "إدارة مفاتيح",
  ssh: "وصول SSH", dns: "DNSSEC", bluetooth: "Bluetooth", mobile: "اتصالات متنقلة",
  wifi: "شبكة لاسلكية", kerberos: "Kerberos", e2ee: "تشفير من طرف إلى طرف",
  rng: "توليد أعداد عشوائية", other: "استخدام آخر"
};
export const levels = {basic:"أساسي", advanced:"متقدم"};
export const quantum = {
  unknown:"بانتظار التحقق", none:"لا توجد حماية مثبتة في الإعداد الحالي",
  hybrid:"تشفير ما بعد الكم بتصميم هجين", psk:"مفاتيح مشتركة مسبقًا", qkd:"توزيع كمي للمفاتيح"
};
export const statuses = {pending:"بانتظار التحقق", pass:"متوافق", partial:"متوافق جزئيًا", fail:"غير متوافق"};
export const priorities = {critical:"حرجة",high:"عالية",medium:"متوسطة",low:"منخفضة"};
export const classifications: Record<string,string> = {public:"عام",internal:"داخلي",confidential:"سري",restricted:"سري للغاية"};
export type Rating = keyof typeof statuses;
export type Info = {
  name:string; owner:string; classification:string; scope:string; kind:keyof typeof kinds;
  level:keyof typeof levels; quantum:keyof typeof quantum; protocol:string; algorithm:string;
  keyLength:string; exchange:string; management:string; proof:string; remarks:string;
  ratings:Record<string,Rating>; extra:string[]; priority:keyof typeof priorities;
  action:string; assignee:string; due:string;
};
export type Assessment = {
  id:string; usage_id:string; revision:number; asset_id:number|null; created_at:string;
  evidence_id:number|null; project_id:number|null; risk_id:number|null; details:Info;
};
export type Asset = {id:number; asset_code:string; name_ar:string; business_owner:string;
  technical_owner:string|null; data_classification:string|null};
export type Evidence = {id:number; evidence_name:string; control_id:number; is_current:boolean;
  valid_until:string|null; status:string};
export type Data = {
  assets:Asset[]; records:Assessment[]; evidence:Evidence[];
  controls:{id:number; control_code:string; title_ar:string}[];
  projects:{id:number; project_code:string; name_ar:string}[];
  risks:{id:number; risk_code:string; risk_title:string; asset_id:number|null}[];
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

export function review(d:Info, hasEvidence:boolean) {
  const mandatory=requiredSections(d);
  const applicable=sections.filter(([id])=>mandatory.has(id)||d.extra.includes(id));
  const issues: {id:string; text:string}[]=[];
  const advanced=d.level==="advanced";
  const bits=Number(d.keyLength);
  if (d.quantum==="none") issues.push({id:"2-5-1",text:"حدّد مسارًا معتمدًا للحماية ضد الحوسبة الكمية وفعّله."});
  if (d.kind==="tls" && /^(TLS\s*v?1(\.0|\.1)?|SSL.*)$/i.test(d.protocol.trim()))
    issues.push({id:"4-3-1",text:"راجع إصدار TLS واعتمد إصدارًا مقبولًا مع حزم التشفير المناسبة."});
  if (d.kind==="ssh" && /^SSH[ -]?1$/i.test(d.protocol.trim()))
    issues.push({id:"4-5-1",text:"راجع الترقية إلى SSH-2."});
  if (/^AES\b/i.test(d.algorithm) && bits>0 && !(advanced?[256]:[128,192,256]).includes(bits))
    issues.push({id:"2-2-1",text:"راجع طول مفتاح AES وفق مستوى الحماية المطلوب."});
  if (/^RSA\b/i.test(d.algorithm) && (advanced || (bits>0 && bits<3072)))
    issues.push({id:"2-4-1",text:"راجع اختيار RSA وطول المفتاح مقابل المستوى المطلوب."});
  const ready=(id:string)=>d.ratings[id]==="pass";
  const quantChecks=applicable.filter(([id])=>["2-5","4-1","5-1","8-1","8-2"].includes(id));
  const qReady=d.quantum!=="unknown" && d.quantum!=="none" && hasEvidence && quantChecks.every(([id])=>ready(id));
  const ratings=applicable.map(([id])=>d.ratings[id]??"pending");
  let status:Rating="pending";
  if (issues.length || ratings.includes("fail")) status="fail";
  else if (ratings.includes("partial")) status="partial";
  else if (qReady && ratings.every(value=>value==="pass")) status="pass";
  const gap=status==="fail" || status==="partial";
  return {status,issues,applicable,gap,qReady};
}

export function result(row:Assessment, data:Data, today:string) {
  const evidence=data.evidence.find(e=>e.id===row.evidence_id);
  const valid=evidence?.is_current && (!evidence.valid_until || evidence.valid_until>=today) && evidence.status==="accepted";
  const assessment=review(row.details,Boolean(valid || row.details.proof?.trim()));
  const overdue=assessment.gap && !!row.details.due && row.details.due<today;
  return {...assessment,overdue};
}
