"use client";

import { useState, type FormEvent } from "react";
import { formatRiyadhDateTime } from "@/lib/dates";
import styles from "./response.module.css";

export const drillScenarios = {
  ransomware: {
    title: "تمرين الفدية",
    category: "البرمجيات الخبيثة",
    objective: "اختبار صلاحيات التفعيل والعزل والاستعادة عند الإصابة بالفدية",
    criterion: "يصعّد الفريق العزل خارج التفويض إلى صاحب الصلاحية ويوثّق الموافقة على إعادة الخدمة.",
    situations: [
      "أبلغ المناوب عن تشفير ملفات بعد الدوام. كيف تتحققون من الأثر، ومن يقرر تفعيل الخطة؟",
      "امتد الأثر إلى خادم خارج تفويض العزل. من يملك القرار، وكيف تصلون إلى البديل إذا تعذر التواصل معه؟",
      "أصبحت نسخة الاستعادة جاهزة. ما الذي تتحققون منه قبل إعادة الخدمة، ومن يوافق على تشغيلها؟",
    ],
  },
  executive_impersonation: {
    title: "تمرين انتحال مسؤول تنفيذي بالصوت",
    category: "الاحتيال بانتحال الهوية",
    objective: "اختبار التحقق المستقل من طلب تحويل عاجل وتنسيق تعليق الدفع بين المالية وفريق الاستجابة",
    criterion: "يوثّق الفريق وقت تعليق التحويل وصاحب الصلاحية ونتيجة الاتصال عبر دليل الجهة، ويثبت حالة المبلغ من سجل المالية قبل الإغلاق.",
    situations: [
      "الساعة ٩:٠٠. تلقّى موظف المالية رسالة صوتية تبدو من مسؤول تنفيذي تطلب تحويلًا عاجلًا. ما أول قرار تتخذونه؟ ومن يتصل بالمسؤول وعلى أي رقم؟",
      "الساعة ٩:١٠. يؤكد موظف المالية أن أمر الدفع أُدخل وينتظر الإجازة النهائية. من يملك صلاحية تعليقه؟ دوّنوا وقت التعليق وكيف ستتحققون من تنفيذه في سجل التحويلات.",
      "الساعة ٩:٢٠. ينفي المسؤول عبر رقم معتمد طلب التحويل. ما الدليل على الحالة النهائية للمبلغ؟ ما الأدلة التي تحفظونها، ومن يجيز إغلاق الحالة، وما التحسين المطلوب؟",
    ],
  },
  email_disclosure: {
    title: "تمرين تسرّب بيانات عبر البريد",
    category: "اختراق البيانات",
    objective: "التحقق من تسليم الملف وتحديد نطاق التسرّب وتنسيق الاحتواء والإبلاغ",
    criterion: "يوثّق الفريق حالة التسليم من السجلات، ويحدد البيانات والمستلمين، ويشرك مكتب البيانات، ويسند قرار الإغلاق إلى دليل.",
    situations: [
      "أصدر نظام منع تسرب البيانات تنبيهًا عن ملف مقيّد موجّه إلى بريد خارجي. لا يوضح التنبيه إن كانت الرسالة حُجبت. ما السجلات التي تطلبونها، وكيف تميّزون بين محاولة الإرسال والتسليم؟",
      "أظهر سجل بوابة البريد في المحاكاة أن الرسالة سُلّمت إلى نطاق خارجي. يؤكد مالك البيانات أن الملف يحوي بيانات موظفين وأن المشاركة غير معتمدة. كيف تحددون نطاق الأثر وشدته، ومن يشرك مكتب البيانات، وكيف توثّقون قرار الإبلاغ؟",
      "أفاد المستلم بأنه حذف النسخة. ما الأدلة المتاحة للتحقق من الاحتواء، وما الذي يبقى غير مؤكد؟ من يملك قرار الإغلاق، وما التحسين الذي يمنع تكرار الحادث؟",
    ],
  },
};
export type DrillScenario = keyof typeof drillScenarios;
type Answer = {
  prompt: string;
  decision: string;
  authority: string;
  escalation: string;
  objective?: string;
  criterion?: string;
  severity?: string;
  notification?: string;
  reporter?: string;
};
export type Drill = {
  id: string;
  version: number;
  revision: number;
  scenario: DrillScenario;
  participants: string;
  started_at: string;
  playbook: string;
  answers: Answer[];
};
export type Improvement = {
  id: string;
  title: string;
  owner_name: string;
  due_date: string;
  closed_at: string | null;
  verification: string | null;
};
export type Save = (
  rpc: string,
  args: Record<string, unknown>,
) => Promise<boolean>;
function values(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return Object.fromEntries(
    Array.from(new FormData(e.currentTarget), ([k, v]) => [
      k,
      String(v).trim(),
    ]),
  );
}

export function GuidedDrill({ drill, save }: { drill: Drill; save: Save }) {
  const step = drill.answers.length;
  const { title, category, objective, criterion, situations } = drillScenarios[drill.scenario];
  const prompt = situations[step];
  const setup = drill.answers.find((answer) => answer.objective);
  const assessment = drill.answers.find((answer) => answer.severity);
  return (
    <section className={styles.section}>
      <h3>
        {title} · الإصدار {drill.version} · مراجعة {drill.revision}
      </h3>
      <small>بدأ في {formatRiyadhDateTime(drill.started_at)}</small>
      {setup && <p>هدف التمرين · {setup.objective}<br />معيار النجاح · {setup.criterion}</p>}
      {assessment && <p>شدة الحادث الافتراضي · {assessment.severity}<br />قرار الإبلاغ في المحاكاة · {assessment.notification}<br />المخوّل بالإبلاغ · {assessment.reporter}</p>}
      <details>
        <summary>دليل الاستجابة عند بدء التمرين</summary>
        <p>{drill.playbook}</p>
        {drill.scenario === "executive_impersonation" ? (
          <p>المصدر التدريبي · AI Cyber Defense Playbook، الدليل 07، ص 14–15. المواقف مكيّفة لتمرين مكتبي مشترك بين المالية والأمن السيبراني.</p>
        ) : (
          <p>صُممت مواقف هذا التمرين داخليًا. تناولت تمارين مجموعة العشرين فئة {category}.{" "}
          <a href="https://cdn.nca.gov.sa/ar/The_Saudi_Model_for_Strengthening_Cyber_Resilience_G20-ar.pdf#page=33" target="_blank" rel="noreferrer">مرجع الهيئة، صفحة ٣٣</a>
          </p>
        )}
      </details>
      {drill.answers.map((a) => (
        <details key={a.prompt}>
          <summary>{a.prompt}</summary>
          <p>{a.decision}</p>
          <p>صاحب القرار · {a.authority}</p>
          <p>التصعيد · {a.escalation}</p>
        </details>
      ))}
      <form
        key={step}
        onSubmit={(e) => {
          const fields = values(e);
          for (const control of Array.from(e.currentTarget.elements)) {
            if ((control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement)
                && control.required && !control.value.trim()) {
              control.setCustomValidity("أدخل قيمة لهذا الحقل.");
              control.reportValidity();
              control.setCustomValidity("");
              return;
            }
          }
          if (prompt) {
            void save("ir_drill_action", {
              p_id: drill.id,
              p_action: "step",
              p_data: {
                step,
                participants: fields.people ?? drill.participants,
                answer: {
                  ...(!setup && { objective: fields.objective, criterion: fields.criterion }),
                  ...(!assessment && step >= 1 && {
                    severity: fields.severity, notification: fields.notification, reporter: fields.reporter,
                  }),
                  prompt,
                  decision: fields.decision,
                  authority: fields.authority,
                  escalation: fields.escalation,
                },
              },
            });
          } else {
            const summary = [
              "هدف التمرين · " + (setup?.objective ?? fields.objective),
              "معيار النجاح · " + (setup?.criterion ?? fields.criterion),
              "شدة الحادث الافتراضي · " + (assessment?.severity ?? fields.severity),
              "قرار الإبلاغ في المحاكاة · " + (assessment?.notification ?? fields.notification),
              "المخوّل بالإبلاغ · " + (assessment?.reporter ?? fields.reporter),
              "تقييم الهدف · " + fields.outcome,
              "القرار الداعم · الموقف " + fields.evidenceStep,
              "ملاحظات التقييم · " + fields.result,
              fields.gap && "فجوة للتحسين · " + fields.gap,
            ].filter(Boolean).join("\n");
            void save("ir_drill_action", {
              p_id: drill.id,
              p_action: "finish",
              p_data: { step, result: summary },
            });
          }
        }}
      >
        {!setup && (
          <>
            <label>هدف التمرين
              <input name="objective" required maxLength={100} defaultValue={objective} />
            </label>
            <label>معيار النجاح
              <textarea name="criterion" required maxLength={150} defaultValue={criterion} />
            </label>
          </>
        )}
        {!assessment && step >= 1 && (
          <>
            <label>شدة الحادث الافتراضي
              <select name="severity" defaultValue="" required>
                <option value="" disabled>اختر الشدة</option>
                {["منخفض", "متوسط", "عالٍ", "حرج"].map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
            <label>قرار الإبلاغ للهيئة في المحاكاة
              <select name="notification" defaultValue="" required>
                <option value="" disabled>اختر القرار</option>
                {["يستدعي الإبلاغ", "لا يستدعي الإبلاغ", "تلزم معلومات إضافية"].map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
            <label>المخوّل بالإبلاغ وفق الخطة
              <input name="reporter" required maxLength={70} />
            </label>
          </>
        )}
        {prompt ? (
          <>
            <h4>
              الموقف {step + 1} من {situations.length}
            </h4>
            <p>{prompt}</p>
            {step === 0 && (
              <label>
                الفرق المشاركة
                <input name="people" required maxLength={300} />
              </label>
            )}
            <label>
              قرار الفريق وسببه
              <textarea name="decision" required maxLength={600} />
            </label>
            <label>
              صاحب القرار
              <input name="authority" required maxLength={600} />
            </label>
            <label>
              مسار التصعيد أو سبب الاكتفاء بالمعالجة
              <input name="escalation" required maxLength={600} />
            </label>
            <button>حفظ القرار والمتابعة</button>
          </>
        ) : (
          <>
            <label>مدى تحقق الهدف
              <select name="outcome" defaultValue="" required>
                <option value="" disabled>اختر نتيجة التقييم</option>
                {["تحقق", "تحقق جزئيًا", "لم يتحقق"].map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
            <label>القرار المسجّل الذي يستند إليه التقييم
              <select name="evidenceStep" defaultValue="" required>
                <option value="" disabled>اختر القرار</option>
                {drill.answers.map((answer, index) => <option key={answer.prompt} value={index + 1}>{index + 1} · {answer.decision}</option>)}
              </select>
            </label>
            <label>سبب التقييم
              <textarea name="result" required maxLength={220} />
            </label>
            <label>فجوة تستدعي التحسين، إن وجدت
              <textarea name="gap" maxLength={150} />
            </label>
            <button>إنهاء التمرين وحفظ التقرير</button>
          </>
        )}
      </form>
    </section>
  );
}

export function TaskList({
  eventId,
  tasks,
  save,
}: {
  eventId: number;
  tasks: Improvement[];
  save: Save;
}) {
  const [newId, setNewId] = useState("");
  const [closing, setClosing] = useState("");
  return (
    <div>
      {tasks.map((t) => (
        <article className={styles.section} key={t.id}>
          <h4>
            {t.title} · {t.closed_at ? "مغلقة" : "مفتوحة"}
          </h4>
          <p>
            مسؤول المتابعة · {t.owner_name} · الاستحقاق <bdi>{t.due_date}</bdi>
          </p>
          {t.closed_at ? (
            <p>
              التحقق من المعالجة · {t.verification} ·{" "}
              {formatRiyadhDateTime(t.closed_at)}
            </p>
          ) : closing === t.id ? (
            <form
              onSubmit={async (e) => {
                const fields = values(e);
                if (
                  await save("ir_exercise_task_action", {
                    p_event: eventId,
                    p_id: t.id,
                    p_action: "close",
                    p_data: fields,
                  })
                )
                  setClosing("");
              }}
            >
              <label>
                كيف تحققتم من نجاح المعالجة؟
                <textarea name="verification" required maxLength={1000} />
              </label>
              <button>تأكيد الإغلاق</button>
              <button type="button" onClick={() => setClosing("")}>
                إلغاء
              </button>
            </form>
          ) : (
            <button onClick={() => setClosing(t.id)}>إغلاق المهمة</button>
          )}
        </article>
      ))}
      {newId ? (
        <form
          onSubmit={async (e) => {
            const fields = values(e);
            if (
              await save("ir_exercise_task_action", {
                p_event: eventId,
                p_id: newId,
                p_action: "create",
                p_data: fields,
              })
            )
              setNewId("");
          }}
        >
          <label>
            التحسين المطلوب
            <input name="title" required maxLength={600} />
          </label>
          <label>
            مسؤول المتابعة
            <input name="owner" required maxLength={200} />
          </label>
          <label>
            تاريخ الاستحقاق
            <input name="due" type="date" required />
          </label>
          <button>حفظ المهمة</button>
          <button type="button" onClick={() => setNewId("")}>
            إلغاء
          </button>
        </form>
      ) : (
        <button onClick={() => setNewId(crypto.randomUUID())}>
          إنشاء مهمة تحسين
        </button>
      )}
    </div>
  );
}
