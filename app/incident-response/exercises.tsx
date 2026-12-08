"use client";

import { useState, type FormEvent } from "react";
import { formatRiyadhDateTime } from "@/lib/dates";
import styles from "./response.module.css";

const situations = [
  "أبلغ المناوب عن تشفير ملفات بعد الدوام. كيف تتحققون من الأثر، ومن يقرر تفعيل الخطة؟",
  "امتد الأثر إلى خادم خارج تفويض العزل. من يملك القرار، وكيف تصلون إلى البديل إذا تعذر التواصل معه؟",
  "أصبحت نسخة الاستعادة جاهزة. ما الذي تتحققون منه قبل إعادة الخدمة، ومن يوافق على تشغيلها؟",
];
type Answer = {
  prompt: string;
  decision: string;
  authority: string;
  escalation: string;
};
export type Drill = {
  id: string;
  version: number;
  revision: number;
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
  const prompt = situations[step];
  return (
    <section className={styles.section}>
      <h3>
        تمرين الفدية · الإصدار {drill.version} · مراجعة {drill.revision}
      </h3>
      <small>بدأ في {formatRiyadhDateTime(drill.started_at)}</small>
      <details>
        <summary>دليل الفدية عند بدء التمرين</summary>
        <p>{drill.playbook}</p>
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
          if (prompt) {
            void save("ir_drill_action", {
              p_id: drill.id,
              p_action: "step",
              p_data: {
                step,
                participants: fields.people ?? drill.participants,
                answer: {
                  prompt,
                  decision: fields.decision,
                  authority: fields.authority,
                  escalation: fields.escalation,
                },
              },
            });
          } else {
            void save("ir_drill_action", {
              p_id: drill.id,
              p_action: "finish",
              p_data: { step, result: fields.result },
            });
          }
        }}
      >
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
            <label>
              نتيجة التمرين
              <textarea name="result" required maxLength={1000} />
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
