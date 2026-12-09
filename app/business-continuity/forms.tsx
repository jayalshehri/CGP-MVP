import { useState, type FormEvent } from "react";
import {
  fieldsFor,
  groups,
  validField,
  type Body,
  type Key,
  type Plan,
  type Test,
} from "./model";
import { formatRiyadhDate, riyadhIsoDate } from "@/lib/dates";
import s from "./styles.module.css";
export type Act = (
  action: string,
  data?: Record<string, unknown>,
) => Promise<boolean>;
export type Control = {
  id: number;
  control_code: string;
  frameworks: { code: string; version: string };
};
function formData(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return Object.fromEntries(
    Array.from(new FormData(e.currentTarget), ([k, v]) => [
      k,
      String(v).trim(),
    ]),
  );
}

export function Editor({
  body,
  update,
  editable,
  step,
  onStep,
  save,
  dirty,
}: {
  body: Body;
  update: (b: Body) => void;
  editable: boolean;
  step: number;
  onStep: (i: number) => void;
  save: () => void;
  dirty: boolean;
}) {
  const numeric = ["maximum", "rto", "rpo"];
  const short = [
    "name",
    "owner",
    "alternate",
    "coverage",
    "authority",
    "system",
    "recoveryOwner",
    "acceptor",
    "center",
  ];
  const flags: [keyof Pick<Body, "critical" | "noData" | "linked">, string][] =
    step === 0
      ? [
          ["critical", "يشمل نظامًا حساسًا ضمن نطاق CSCC"],
          ["noData", "استعادة البيانات لا تنطبق على هذه العملية"],
        ]
      : step === 2
        ? [["linked", "استخدام خطة تعافٍ معتمدة لدى مالك النظام"]]
        : [];
  const setField = (k: Key, v: string) => update({ ...body, [k]: v });
  return (
    <section className={s.card}>
      <nav className={s.steps} aria-label="أقسام إعداد الخطة">
        {groups.map((g, i) => (
          <button
            key={g.name}
            aria-current={i === step ? "step" : undefined}
            onClick={() => onStep(i)}
          >
            <span>{i + 1}</span>
            {g.name}
          </button>
        ))}
      </nav>
      <div className={s.sectionTitle}>
        <h2>{groups[step].name}</h2>
        <small>الخطوة {step + 1} من 3</small>
      </div>
      <div className={s.options}>
        {flags.map(([k, title]) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={!!body[k]}
              disabled={!editable}
              onChange={(e) => update({ ...body, [k]: e.target.checked })}
            />
            {title}
          </label>
        ))}
      </div>
      <div className={s.grid}>
        {fieldsFor(step, body).map(([k, label]) => (
          <label
            className={
              short.includes(k) || numeric.includes(k) ? s.field : s.wide
            }
            key={k}
          >
            <span>{label}</span>
            {editable ? (
              short.includes(k) || numeric.includes(k) ? (
                <input
                  value={body[k] || ""}
                  inputMode={numeric.includes(k) ? "numeric" : "text"}
                  maxLength={
                    numeric.includes(k) ? 8 : k === "name" ? 160 : 3500
                  }
                  onChange={(e) =>
                    setField(
                      k,
                      numeric.includes(k)
                        ? e.target.value.replace(/[٠-٩]/g, (c) =>
                            String(c.charCodeAt(0) - 1632),
                          )
                        : e.target.value,
                    )
                  }
                />
              ) : (
                <textarea
                  rows={2}
                  maxLength={3500}
                  value={body[k] || ""}
                  onChange={(e) => setField(k, e.target.value)}
                />
              )
            ) : (
              <p className={s.read}>{body[k] || "غير محدد"}</p>
            )}
          </label>
        ))}
      </div>
      <div className={s.actions}>
        {editable && (
          <button
            className={s.primary}
            disabled={!dirty || !body.name?.trim()}
            onClick={save}
          >
            حفظ المسودة
          </button>
        )}
        {step < 2 && (
          <button onClick={() => onStep(step + 1)}>
            التالي · {groups[step + 1].name}
          </button>
        )}
        {step > 0 && <button onClick={() => onStep(step - 1)}>السابق</button>}
        {editable && dirty && <small>تعديلات غير محفوظة</small>}
      </div>
    </section>
  );
}

export function Review({
  plan,
  director,
  act,
  fix,
  controls,
}: {
  plan: Plan;
  director: boolean;
  act: Act;
  fix: (i: number) => void;
  controls: Control[];
}) {
  const b = plan.body;
  const missing = groups.map((_, i) =>
    fieldsFor(i, b)
      .filter(([k]) => !validField(k, b))
      .map(([, name]) => name),
  );
  const badTime =
    validField("rto", b) &&
    validField("maximum", b) &&
    Number(b.rto) > Number(b.maximum);
  const complete = missing.every((x) => !x.length) && !badTime;
  const map: [string, string, string][] = [
    ["ECC", "3-1-1", "توثيق المتطلبات واعتمادها"],
    ["ECC", "3-1-2", "إثبات التطبيق"],
    ["ECC", "3-1-3-1", "استمرار الأنظمة والإجراءات الأمنية"],
    ["ECC", "3-1-3-2", "خطة الحوادث المؤثرة على الاستمرارية"],
    ["ECC", "3-1-3-3", "خطط التعافي من الكوارث"],
    ["ECC", "3-1-4", "المراجعة الدورية"],
  ];
  if (b.critical)
    map.push(
      ["CSCC", "3-1-1-1", "مركز التعافي"],
      ["CSCC", "3-1-1-2", "إدراج النظام في الخطة"],
      ["CSCC", "3-1-1-3", "اختبار فعالية التعافي سنويًا على الأقل"],
      ["CSCC", "3-1-1-4", "توصية بإجراء اختبار تعافٍ حي"],
    );
  return (
    <>
      <section className={s.card}>
        <h2>مراجعة الخطة واعتمادها</h2>
        {plan.state === "draft" && (
          <>
            <p>
              {complete
                ? "اكتملت بيانات الإصدار ويمكن إرساله للمراجعة."
                : "أكمل الحقول التالية لإرسال المسودة للمراجعة."}
            </p>
            {missing.map(
              (list, i) =>
                list.length > 0 && (
                  <div className={s.line} key={i}>
                    <div>
                      <strong>{groups[i].name}</strong>
                      <p>{list.join("، ")}</p>
                    </div>
                    <button onClick={() => fix(i)}>إكمال القسم</button>
                  </div>
                ),
            )}
            {badTime && (
              <p role="alert">
                زمن الاستعادة المستهدف يتجاوز أقصى مدة انقطاع مقبولة. راجع أهداف
                العملية.
              </p>
            )}
            {plan.review_note && <p>ملاحظات المراجعة · {plan.review_note}</p>}
            <button
              disabled={!complete}
              className={s.primary}
              onClick={() => void act("submit")}
            >
              إرسال للمراجعة
            </button>
          </>
        )}
        {plan.state === "review" &&
          (director ? (
            <>
              <form
                className={s.form}
                onSubmit={(e) => void act("approve", formData(e))}
              >
                <h3>توثيق قرار صاحب الصلاحية</h3>
                <label>
                  مرجع قرار الاعتماد
                  <input name="reference" required maxLength={200} />
                </label>
                <label>
                  تاريخ قرار الاعتماد
                  <input
                    name="date"
                    type="date"
                    required
                    max={riyadhIsoDate()}
                  />
                </label>
                <label>
                  المراجعة القادمة
                  <input name="next" type="date" required />
                </label>
                <button className={s.primary}>تسجيل اعتماد الخطة</button>
              </form>
              <details>
                <summary>إعادة المسودة للتعديل</summary>
                <form
                  className={s.form}
                  onSubmit={(e) => void act("return", formData(e))}
                >
                  <label>
                    سبب الإعادة
                    <input name="reason" required maxLength={1000} />
                  </label>
                  <button>إعادة للتعديل</button>
                </form>
              </details>
            </>
          ) : (
            <p>بانتظار مدير الأمن السيبراني لتوثيق القرار أو إعادة المسودة.</p>
          ))}
        {plan.state === "approved" && (
          <p>
            مرجع القرار · {plan.decision_ref} ·{" "}
            {formatRiyadhDate(plan.decision_on)}
            <br />
            المراجعة القادمة · {formatRiyadhDate(plan.review_on)}
          </p>
        )}
      </section>
      <section className={s.card}>
        <h2>الضوابط والأدلة المرتبطة</h2>
        {map.map(([f, code, title]) => {
          const c = controls.find(
            (c) =>
              c.frameworks.code === f &&
              c.frameworks.version === (f === "ECC" ? "2-2024" : "2-2026") &&
              c.control_code === code,
          );
          return (
            <div key={f + code} className={s.line}>
              <span>
                <bdi className={s.code}>
                  {f} {code}
                </bdi>{" "}
                {title}
              </span>
              {c ? (
                <a href={"/controls/" + c.id + "#control-evidence"}>
                  فتح الأدلة
                </a>
              ) : (
                <small>الضابط غير متاح في السجل</small>
              )}
            </div>
          );
        })}
        <a href="/incident-response">فتح خطة الاستجابة للحوادث المرتبطة</a>
      </section>
    </>
  );
}

export function Tests({
  plan,
  tests,
  act,
}: {
  plan: Plan;
  tests: Test[];
  act: Act;
}) {
  const [open, setOpen] = useState(false),
    [elapsed, setElapsed] = useState(""),
    [result, setResult] = useState("");
  const rto = Number(plan.body.rto);
  const gap = result === "no" || (elapsed !== "" && Number(elapsed) > rto);
  const dr = tests.find((t) => t.kind !== "استمرارية التشغيل");
  let next = "";
  if (dr) {
    const d = new Date(dr.day + "T12:00:00Z");
    d.setUTCFullYear(d.getUTCFullYear() + 1);
    next = d.toISOString().slice(0, 10);
  }
  return (
    <section className={s.card}>
      <div className={s.sectionTitle}>
        <h2>الاختبارات والتحسينات</h2>
        {!open && (
          <button
            className={s.primary}
            disabled={!(rto > 0)}
            onClick={() => {
              setResult("");
              setElapsed("");
              setOpen(true);
            }}
          >
            تسجيل اختبار
          </button>
        )}
      </div>
      {!(rto > 0) && (
        <p>
          أدخل زمن الاستعادة المستهدف في الخطة لتتمكن من مقارنة نتيجة الاختبار
          به.
        </p>
      )}
      {plan.body.critical && (
        <p className={s.notice}>
          {next
            ? "استحقاق الاختبار السنوي التالي لهذا الإصدار · " +
              formatRiyadhDate(next) +
              (next < riyadhIsoDate() ? " · متأخر" : "")
            : "لم يُسجّل اختبار تعافٍ للنظام الحساس في هذا الإصدار."}
        </p>
      )}
      {open && (
        <form
          className={s.form}
          onSubmit={async (e) => {
            const data = formData(e);
            if (result !== "yes" && result !== "no") return;
            if (await act("test", { ...data, met: result === "yes" })) {
              setOpen(false);
            }
          }}
        >
          <label>
            نوع الاختبار
            <select name="kind">
              {["استمرارية التشغيل", "تعافٍ من الكوارث", "تعافٍ حي"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            تاريخ الاختبار
            <input
              required
              type="date"
              name="day"
              defaultValue={riyadhIsoDate()}
              max={riyadhIsoDate()}
            />
          </label>
          <label>
            وقت الاستعادة الفعلي (بالدقائق)
            <input
              required
              name="minutes"
              type="number"
              min="0"
              max="99999999"
              value={elapsed}
              onChange={(e) => setElapsed(e.target.value)}
            />
          </label>
          <label>
            نتيجة التحقق من معايير القبول
            <select
              required
              value={result}
              onChange={(e) => setResult(e.target.value)}
            >
              <option value="" disabled>اختر النتيجة</option>
              <option value="yes">تحققت المعايير</option>
              <option value="no">توجد فجوة</option>
            </select>
          </label>
          <label>
            دليل الاختبار ومرجع التقرير
            <textarea required name="evidence" maxLength={1500} />
          </label>
          {gap && (
            <>
              <label>
                الفجوة والمعالجة المطلوبة
                <textarea name="gap" required maxLength={1500} />
              </label>
              <label>
                مسؤول المعالجة
                <input required name="owner" maxLength={200} />
              </label>
              <label>
                موعد المعالجة
                <input name="due" required type="date" />
              </label>
            </>
          )}
          <div className={s.actions}>
            <button className={s.primary}>حفظ نتيجة الاختبار</button>
            <button type="button" onClick={() => setOpen(false)}>
              إلغاء
            </button>
          </div>
        </form>
      )}
      {!tests.length && !open && <p>لم يُسجّل اختبار لهذا الإصدار بعد.</p>}
      {tests.map((t) => (
        <article key={t.id} className={s.result}>
          <strong>
            {t.kind} · {formatRiyadhDate(t.day)}
          </strong>
          <p>
            {t.passed ? "تحقق الهدف" : "ظهرت فجوة"} · الاستعادة الفعلية{" "}
            {t.minutes} دقيقة · مراجعة {t.revision}
          </p>
          <p>{t.evidence}</p>
          {t.gap && (
            <>
              <p>
                {t.gap} · {t.owner} · {formatRiyadhDate(t.due)}
              </p>
              {t.verified ? (
                <p>أُغلقت المعالجة · {t.verified}</p>
              ) : (
                <details>
                  <summary>إغلاق المعالجة</summary>
                  <form
                    className={s.form}
                    onSubmit={(e) =>
                      void act("verify", { ...formData(e), test: t.id })
                    }
                  >
                    <label>
                      دليل التحقق من المعالجة
                      <input name="proof" required maxLength={1500} />
                    </label>
                    <button>توثيق الإغلاق</button>
                  </form>
                </details>
              )}
            </>
          )}
        </article>
      ))}
    </section>
  );
}
