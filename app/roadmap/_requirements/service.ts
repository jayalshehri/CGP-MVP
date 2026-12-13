import {supabase} from "@/lib/supabase";
export async function request<T>(id:number,action:string,body:Record<string,unknown>={}):Promise<T>{
 const {data,error}=await supabase.rpc("madar_project",{p_id:id,p_action:action,p_body:body});
 if(error){
  const reasons:Record<string,string>={
   mp_preserve:"يوجد مرفق على بند سيحذف. احتفظ بالبند وسجّل استبعاده.",mp_incomplete:"أكمل الحالات المنطبقة قبل الإرسال.",mp_denied:"لا تملك صلاحية هذا الإجراء.",mp_archived:"المشروع مؤرشف.",mp_input:"راجع الحقول المطلوبة وبيانات النطاق.",mp_reason:"أدخل المبرر.",
   mp_linked:"لا يمكن حذف المشروع لوجود سجلات مرتبطة به. يمكنك أرشفته بدلًا من ذلك.",mp_confirm:"تغيّرت بيانات المشروع أو لم يتطابق الرمز. حدّث السجل.",
   mp_stale:"تم تعديل النسخة في جلسة أخرى. حدّث الصفحة لمراجعة أحدث نسخة.",mp_changed:"تغيّرت بيانات المشروع. أعد المسودة للموظف لمراجعة النطاق.",
   mp_template:"تغير القالب المعتمد. أعد المسودة للمراجعة.",mp_duplicate:"يوجد متطلب مكرر. راجع العناوين.",
   ps_assignment:"راجع صلاحية المسؤول وتاريخ الاستحقاق.",ps_forbidden:"هذه العملية لصاحب الصلاحية فقط.",ps_evidence_state:"تغيّرت حالة الدليل. حدّث الصفحة.",
   ps_item:"راجع حالة المتطلب أو حدّث الصفحة.",ps_reason:"أدخل مبرر القرار.",ps_evidence_file:"تحقق من الملف وعنوانه وحجمه."
  };
  throw Error(reasons[error.message]??(error.code==="23503"?"المشروع مرتبط بسجل آخر. استخدم الأرشفة.":"تعذّر إكمال العملية. تحقق من الاتصال وحدّث الصفحة."));
 }
 return data as T;
}
export const describe=(e:unknown)=>e instanceof Error?e.message:"تعذّر إكمال العملية.";

