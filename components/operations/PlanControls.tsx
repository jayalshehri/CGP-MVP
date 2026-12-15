import { useState } from "react";
import ControlStateStrip from "@/components/ControlStateStrip";
import { supabase } from "@/lib/supabase";
import { findControl, type Control, type Requirement } from "./controls";
import s from "./plans.module.css";

export async function readControls(requirements: Requirement[]) {
  const { data, error } = await supabase
    .from("controls")
    .select(
      "id,control_code,implementation_status,evidence_status,verification_status,frameworks!inner(code,version,is_active)",
    )
    .eq("frameworks.is_active", true)
    .in("frameworks.code", [...new Set(requirements.map((r) => r[0]))])
    .in("control_code", [...new Set(requirements.map((r) => r[1]))]);
  return error ? null : ((data ?? []) as unknown as Control[]);
}

export function PlanControls({
  rows,
  main,
  related,
  critical = [],
}: {
  rows: Control[] | null;
  main: Requirement[];
  related: Requirement[];
  critical?: Requirement[];
}) {
  const [filter, setFilter] = useState("all");
  const visible = (item: Requirement) => {
    const c = findControl(rows ?? [], item);
    if (filter === "all") return true;
    if (!c) return false;
    if (filter === "missing")
      return (
        c.implementation_status !== "not_applicable" &&
        ["not_uploaded", "expired", "rejected", "changes_requested"].includes(
          c.evidence_status,
        )
      );
    return ["not_implemented", "not_started"].includes(c.implementation_status);
  };
  function list(items: Requirement[]) {
    const shown = items.filter(visible);
    if (!shown.length) return <p>لا توجد نتائج لهذا المرشح.</p>;
    return shown.map((item) => {
      const [framework, code, title, example] = item;
      const c = findControl(rows ?? [], item);
      return (
        <article key={framework + code} className={s.control}>
          <div>
            <strong>
              <bdi dir="ltr">
                {framework} {code}
              </bdi>{" "}
              {title}
            </strong>
            {c ? (
              <ControlStateStrip
                implementation={c.implementation_status ?? ""}
                evidence={c.evidence_status ?? ""}
                verification={c.verification_status ?? ""}
              />
            ) : (
              <p>السجل غير متاح لهذا الحساب أو الإصدار.</p>
            )}
            <small>دليل مقترح · {example}</small>
          </div>
          {c && <a href={`/controls/${c.id}#control-evidence`}>فتح الأدلة</a>}
        </article>
      );
    });
  }
  return (
    <section className={s.panel}>
      <div className={s.heading}>
        <h2>الضوابط والأدلة</h2>
        <select
          aria-label="تصفية الضوابط"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">جميع الحالات</option>
          <option value="gap">غير مطبق</option>
          <option value="missing">يحتاج دليلًا</option>
        </select>
      </div>
      <p>الحالات من سجل الجهة. اعتماد الخطة لا يغيّر تقييم الضوابط تلقائيًا.</p>
      {rows ? (
        <>
          {list(main)}
          {!!critical.length && (
            <>
              <h3>الأنظمة الحساسة · CSCC</h3>
              {list(critical)}
            </>
          )}
          <details>
            <summary>ضوابط مساندة بحسب نطاق الخدمة</summary>
            {list(related)}
          </details>
        </>
      ) : (
        <p role="alert">تعذّر تحميل حالات الضوابط. أعد تحميل الصفحة لاحقًا.</p>
      )}
      <a
        href="https://nca.gov.sa/ar/regulatory-documents/controls-list/ecc/"
        target="_blank"
        rel="noreferrer"
      >
        الضوابط الأساسية · ECC 2-2024
      </a>
      {!!critical.length && (
        <>
          {" "}
          ·{" "}
          <a
            href="https://nca.gov.sa/ar/regulatory-documents/controls-list/cscc/"
            target="_blank"
            rel="noreferrer"
          >
            الأنظمة الحساسة · CSCC 2-2026
          </a>
        </>
      )}
    </section>
  );
}
