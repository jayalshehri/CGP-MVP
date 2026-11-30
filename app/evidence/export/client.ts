import { supabase } from "@/lib/supabase";

export type Control = { id: number; code: string; title: string };
export type Scope = { mode: "audit" | "internal"; from: string; to: string; ids: number[] | null; previous: boolean };
export type Preview = {
  items: { code: string; name: string; controlId: number; evidenceId: number; decision: string | null }[];
  controls: Control[]; missing: Control[]; excluded: {controlId: number;code: string;name:string;reason:string}[];
  fingerprint: string;
};
export type Job = {
  id: string; status: "queued"|"building"|"ready"|"incomplete"|"expired";
  createdAt: string; expiresAt: string; from: string; to: string; mode: Scope["mode"]; count: number;
  failure: {reason:string;code?:string;fileName?:string}|null;
};
export const reasonLabels:Record<string,string>={
  restricted:"مقيّد للمشاركة",unclassified:"المشاركة غير مصنّفة",old:"إصدار سابق",
  not_accepted:"غير مقبول لهذا الضابط",undocumented:"فترة التغطية غير موثقة",
  outside:"خارج الفترة",expired:"انتهت صلاحية الدليل ضمن الفترة",file_unavailable:"لا يتوفر ملف قابل للتصدير",
};
export async function command<T>(action:string,p:Record<string,unknown>={}):Promise<T>{
  const {data,error}=await supabase.rpc("audit_evidence_package",{action,p});
  if(error)throw new Error(error.code==="42501"?"FORBIDDEN":error.message==="PREVIEW_CHANGED"?"PREVIEW_CHANGED":error.message==="EXPORT_LIMIT"?"EXPORT_LIMIT":"UNAVAILABLE");
  return data as T;
}
export async function packageRequest(action:"start"|"download",id:string){
  const {data}=await supabase.auth.getSession();
  if(!data.session)throw new Error("FORBIDDEN");
  const result=await fetch(process.env.NEXT_PUBLIC_SUPABASE_URL+"/functions/v1/audit-evidence-export",{
    method:"POST",cache:"no-store",headers:{
      "Content-Type":"application/json","Authorization":"Bearer "+data.session.access_token,
      "apikey":process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    },body:JSON.stringify({action,id}),
  });
  if(!result.ok)throw new Error(result.status===401||result.status===403?"DOWNLOAD_DENIED":"UNAVAILABLE");
  return result;
}
