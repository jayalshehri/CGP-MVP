import { ui } from "@/components/registers/RegisterUI";
import { nfcrmLevel } from "@/lib/register-methods";
import { formatRiyadhDate } from "@/lib/dates";
import type { Appetite } from "./Dashboard";
import s from "./risk-workspace.module.css";
export default function RiskMethodology({appetite,state,configure}:{appetite:Appetite|null;state:"loading"|"ready"|"error";configure?:()=>void}){
 return <div className={s.method}>
 <section><h2>مراحل إدارة الخطر</h2><div className={s.steps}>
 <div><strong>١. الخطر الكامن</strong>تحديد السيناريو والتهديد ونطاق التأثر والأثر والاحتمالية قبل المعالجة.</div>
 <div><strong>٢. المعالجة ومسؤولها</strong>تحديد استراتيجية المعالجة والمالك والإجراءات والمواعيد وأدلة التنفيذ.</div>
 <div><strong>٣. الخطر المتبقي</strong>إعادة قياس الخطر بعد التحقق من المعالجة، ومقارنته بمستوى القبول المعتمد.</div>
 </div></section>
 <section><h2>منهجية التقييم الكمي · NFCRM-1:2025</h2><p>الاحتمالية (١–٥) × الأثر (١–٥). يستخدم مدار أعلى درجة من أثر السرية والسلامة والتوافر كقيمة الأثر، مع توثيق مبرر الاحتمالية.</p><div className={s.bands}>{[[1,2],[3,7],[8,14],[15,19],[20,25]].map(([a,b])=><span key={a}>{nfcrmLevel(a)} · {a}–{b}</span>)}</div><p>تُستخدم المصفوفة الموحدة للمخاطر المسجلة؛ أما تقييمات الخدمات فتبقى أدلة ودورات تقييم تخصصية، ولا تُحتسب كسجلات مخاطر جديدة تلقائيًا.</p></section>
 <section><h2>مستوى قبول المخاطر</h2>{state==="loading"?<p>جارٍ تحميل مستوى القبول…</p>:state==="error"?<p role="alert">تعذّر تحميل مستوى القبول.</p>:appetite?<p><strong>{nfcrmLevel(appetite.max_score)} · {appetite.max_score}/25</strong> · مرجع الاعتماد: {appetite.approval_reference} · {formatRiyadhDate(appetite.approved_on)} · {appetite.approval_authority||"صاحب الصلاحية غير موثق"}</p>:<p>لم يُوثّق مستوى قبول معتمد حتى الآن.</p>}{configure&&state==="ready"&&<button type="button" className={ui.secondary} onClick={configure}>توثيق مستوى القبول المعتمد</button>}</section>
 <section><h2>المواءمة التنظيمية</h2><p>يدعم السجل إجراءات إدارة المخاطر وفق ECC-2:2024 (١-٥)، وتقييم الأطراف الخارجية وفق (٤-١) والحوسبة السحابية والاستضافة وفق (٤-٢)، مع مراعاة CSCC والضوابط ذات الصلة عندما تنطبق. التقييم والتوثيق لا يعنيان بذاتهما إثبات الالتزام أو اعتماد القرار.</p></section>
 </div>;
}
