"use client";

import { downloadPdf } from "@/components/operations/downloadPdf";
import PlanSummary from "@/components/operations/PlanSummary";
import {
  PlanControls,
  readControls,
} from "@/components/operations/PlanControls";
import {
  dependencies,
  type Requirement,
} from "@/components/operations/controls";
import ui from "@/components/operations/plans.module.css";
import { formatRiyadhDate, riyadhIsoDate } from "@/lib/dates";
import { useEffect, useState } from "react";
import { requireProfile, type UserRole } from "@/lib/auth";
import { supabase } from "@/lib/supabase";

import {
  mapping,
  guidance,
  sections,
  stages,
  template,
  type Body,
  type Plan,
} from "./plan";
import {
  GuidedDrill,
  drillScenarios,
  type DrillScenario,
  TaskList,
  type Drill,
  type Improvement,
  type Save,
} from "./exercises";
import styles from "./response.module.css";

const actions: Record<string, string> = {
  create: "إنشاء إصدار",
  save: "تعديل المسودة",
  submit: "إرسال للمراجعة",
  refer: "رفع للجنة",
  return: "إعادة للتعديل",
  record: "توثيق قرار اللجنة",
  exercise: "تمرين مكتبي",
};
type Event = {
  ir_exercise_tasks: Improvement[];
  id: number;
  version: number;
  revision: number;
  action: string;
  actor_name: string;
  note: string;
  created_at: string;
};
const requirements: Requirement[] = mapping.map((m) => [
  "ECC",
  m.code,
  m.title,
  m.proof,
]);
const tabs = [
  "الخطة",
  "المراجعة والاعتماد",
  "التمارين",
  "الضوابط والأدلة",
] as const;

async function readWorkspace(readOnly = false) {
  const [plans, log, controls, drills] = await Promise.all([
    supabase
      .from("ir_plan_versions")
      .select(
        "version, revision, stage, sections, decision_ref, decision_date, next_review",
      )
      .order("version", { ascending: false }),
    supabase
      .from("ir_plan_events")
      .select(
        "id,version,revision,action,actor_name,note,created_at,ir_exercise_tasks(id,title,owner_name,due_date,closed_at,verification)",
      )
      .order("id", { ascending: false }),
    readControls([...requirements, ...dependencies]),
    supabase
      .from("ir_drills")
      .select(
        "id,version,revision,participants,started_at,scenario,playbook,answers",
      )
      .is("event_id", null)
      .order("started_at", { ascending: false }),
  ]);
  if (drills.error || plans.error || log.error)
    throw new Error("تعذر تحميل مساحة الاستجابة. أعد تحميل الصفحة.");
  return {
    drills: (drills.data ?? []) as Drill[],
    plans: ((plans.data ?? []) as Plan[]).filter(
      (p) => !readOnly || p.stage === "approved",
    ),
    events: (log.data ?? []) as Event[],
    controls,
  };
}

export default function IncidentResponse() {
  const [data, setData] = useState<Awaited<ReturnType<typeof readWorkspace>>>();
  const [role, setRole] = useState<UserRole>();
  const [selected, setSelected] = useState(0),
    [tab, setTab] = useState<number>(0);
  const [downloading, setDownloading] = useState(false);
  const [editing, setEditing] = useState(false),
    [draft, setDraft] = useState<Body>(template);
  const [note, setNote] = useState(""),
    [reference, setReference] = useState(""),
    [date, setDate] = useState(""),
    [nextReview, setNextReview] = useState("");
  const [expandedDrill, setExpandedDrill] = useState("");
  const [startKey, setStartKey] = useState<{
    scenario: DrillScenario;
    version: number;
    revision: number;
    id: string;
  }>();
  const [exercise, setExercise] = useState({
    day: "",
    people: "",
    scenario: "",
    result: "",
  });
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    (async () => {
      const { profile } = await requireProfile([
        "admin",
        "cybersecurity_team",
        "cyber_director",
        "control_owner",
      ]);
      const rows = await readWorkspace(profile.role === "control_owner");
      if (!active) return;
      const section = new URLSearchParams(window.location.search).get(
        "section",
      );
      const approved = rows.plans.find((p) => p.stage === "approved");
      setRole(profile.role);
      setData(rows);
      setSelected((approved ?? rows.plans[0])?.version ?? 0);
      if (section === "exercises" && profile.role !== "control_owner")
        setTab(2);
      if (sections.some((s) => s.key === section)) {
        requestAnimationFrame(() => {
          const target = document.getElementById("ir-" + section);
          if (target instanceof HTMLDetailsElement) {
            target.open = true;
            target.scrollIntoView({ block: "center" });
          }
        });
      }
    })().catch((e) => {
      if (active) setMessage(e.message);
    });
    return () => {
      active = false;
    };
  }, []);
  const latest = data?.plans[0];
  const plan = data?.plans.find((p) => p.version === selected) ?? latest;
  const activePlan = data?.plans.find((p) => p.stage === "approved");
  const canWork =
    !!role &&
    role !== "control_owner" &&
    (!plan || plan.version === latest?.version);
  const director = role === "cyber_director";
  const events = data?.events.filter((e) => e.version === plan?.version) ?? [];
  const body = editing ? draft : plan?.sections;
  const member = role !== "control_owner";
  const reports = events.filter((e) => e.action === "exercise");
  const drills = data?.drills.filter((d) => d.version === plan?.version) ?? [];
  const tasks = reports
    .flatMap((e) => e.ir_exercise_tasks ?? [])
    .filter((t) => !t.closed_at);
  const today = riyadhIsoDate();
  const overdue =
    !!plan?.next_review &&
    plan.next_review < today &&
    activePlan?.version === plan.version;
  const dirty =
    editing && sections.some(({ key }) => draft[key] !== plan?.sections[key]);
  useEffect(() => {
    if (!dirty) return;
    const protect = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [dirty]);
  async function apply(action: string, payload: object = {}) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await supabase.rpc("ir_plan_action", {
        p_version: latest?.version ?? 0,
        p_revision: latest?.revision ?? 0,
        p_action: action,
        p_data: payload,
      });
      if (result.error)
        throw new Error(
          result.error.message.includes("stale revision")
            ? "تغيّر الإصدار منذ فتح الصفحة. انسخ تعديلاتك وأعد تحميل الصفحة."
            : "تعذر الحفظ. تحقق من الصلاحية وحالة الإصدار وبيانات القرار.",
        );
      const updated = await readWorkspace();
      setData(updated);
      setSelected(updated.plans[0]?.version ?? 0);
      setEditing(false);
      if (action === "create" || action === "return") setTab(0);
      setNote("");
      setReference("");
      setDate("");
      setNextReview("");
      if (action === "exercise")
        setExercise({
          day: "",
          people: "",
          scenario: "",
          result: "",
        });
      setMessage("تم الحفظ في سجل الإصدار.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "تعذر الحفظ.");
    } finally {
      setBusy(false);
    }
  }
  const saveExercise: Save = async (rpc, args) => {
    if (busy) return false;
    setBusy(true);
    setMessage("");
    try {
      const { error } = await supabase.rpc(rpc, args);
      if (error) {
        if (
          error.message.includes("stale") ||
          error.message.includes("already closed")
        ) {
          setData(await readWorkspace());
          throw new Error("تغيّر السجل. راجع آخر تحديث قبل المتابعة.");
        }
        throw new Error(
          "تعذّر الحفظ. تحقق من الحقول والصلاحيات ثم أعد المحاولة.",
        );
      }
      setData(await readWorkspace());
      setMessage("تم الحفظ.");
      return true;
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "تعذر تحديث التمرين.");
      return false;
    } finally {
      setBusy(false);
    }
  };
  async function startDrill(scenario: DrillScenario) {
    if (!plan || busy) return;
    const id =
      startKey?.scenario === scenario &&
      startKey.version === plan.version &&
      startKey.revision === plan.revision
        ? startKey.id
        : crypto.randomUUID();
    setStartKey({
      scenario,
      version: plan.version,
      revision: plan.revision,
      id,
    });
    if (
      await saveExercise("ir_drill_action", {
        p_id: id,
        p_action: "start",
        p_data: { version: plan.version, revision: plan.revision, scenario },
      })
    ) {
      setExpandedDrill(id);
      setTab(2);
      setStartKey(undefined);
    }
  }
  async function downloadPlan(item: Plan) {
    setDownloading(true);
    setMessage("");
    try {
      await downloadPdf(
        "/incident-response/pdf",
        { version: String(item.version), revision: String(item.revision) },
        `Madar-IRP-v${item.version}-${item.stage}.pdf`,
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "تعذّر تنزيل الخطة.");
    } finally {
      setDownloading(false);
    }
  }
  const choose = (version: number) => {
    setSelected(version);
    setStartKey(undefined);
    setExpandedDrill("");
    setExercise({ day: "", people: "", scenario: "", result: "" });
    setEditing(false);
    setNote("");
    setReference("");
    setDate("");
    setNextReview("");
    setMessage("");
  };
  function exerciseNote() {
    return [
      exercise.scenario,
      exercise.day,
      "المشاركون: " + exercise.people,
      "النتيجة: " + exercise.result,
    ].join("\n");
  }
  return (
    <main dir="rtl" className={styles.page}>
      <header className={ui.hero}>
        <div>
          <h1>
            <bdi>IRP</bdi> خطة الاستجابة للحوادث السيبرانية
          </h1>
          {data && (
            <p>
              {activePlan
                ? `آخر اعتماد · الإصدار ${activePlan.version}`
                : "لا توجد نسخة معتمدة"}
              {latest && latest !== activePlan && member
                ? ` · الإصدار ${latest.version} ${stages[latest.stage]}`
                : ""}
            </p>
          )}
        </div>
        {data && member && !editing && (
          <a href="/business-continuity">خطة استمرارية الأعمال</a>
        )}
      </header>
      {message && (
        <p role="status" className={styles.notice}>
          {message}
        </p>
      )}
      {!data && !message && <p>جارٍ تحميل الخطة…</p>}
      {data && !plan && (
        <section className={styles.card}>
          {canWork ? (
            <>
              <h2>إعداد أول إصدار</h2>
              <button
                disabled={busy}
                onClick={() => void apply("create", { sections: template })}
              >
                إنشاء مسودة من النموذج
              </button>
            </>
          ) : (
            <p>لا توجد خطة معتمدة متاحة لهذا الحساب.</p>
          )}
        </section>
      )}
      {plan && body && (
        <fieldset disabled={busy} className={styles.frame}>
          <PlanSummary
            items={[
              [
                "حالة الإصدار",
                plan.stage === "approved" && plan !== activePlan
                  ? "معتمدة سابقًا"
                  : stages[plan.stage],
              ],
              [
                overdue ? "المراجعة متأخرة" : "المراجعة القادمة",
                formatRiyadhDate(plan.next_review, "غير محددة"),
                overdue,
              ],
              ...(member
                ? ([
                    ["تقارير التمارين", reports.length],
                    [
                      "تحسينات مفتوحة",
                      tasks.length,
                      tasks.some((t) => t.due_date < today),
                    ],
                  ] as [string, number, boolean?][])
                : []),
            ]}
          />
          <div className={styles.bar}>
            <label>
              الإصدار المعروض{" "}
              <select
                disabled={editing || downloading}
                value={plan.version}
                onChange={(e) => choose(Number(e.target.value))}
              >
                {data?.plans.map((p) => (
                  <option key={p.version} value={p.version}>
                    {p.version} · {stages[p.stage]}
                    {p.stage === "approved" && p.version !== activePlan?.version
                      ? " · سابق"
                      : ""}
                  </option>
                ))}
              </select>
            </label>
            {latest &&
              latest !== plan &&
              latest.stage !== "approved" &&
              member &&
              !editing && (
                <button
                  onClick={() => {
                    choose(latest.version);
                    setTab(latest.stage === "draft" ? 0 : 1);
                  }}
                >
                  متابعة الإصدار {latest.version}
                </button>
              )}
            {!editing && (
              <button
                type="button"
                className={styles.primary}
                disabled={downloading}
                onClick={() => void downloadPlan(plan)}
              >
                {downloading ? "جارٍ تجهيز الملف…" : "تنزيل الخطة (PDF)"}
              </button>
            )}
            {canWork && plan.stage === "approved" && (
              <button
                onClick={() =>
                  void apply("create", { sections: plan.sections })
                }
              >
                إنشاء مسودة تحديث
              </button>
            )}
          </div>
          <nav aria-label="أقسام الاستجابة" className={styles.tabs}>
            {tabs.map((name, i) =>
              (i === 2 || i === 1) && !member ? null : (
                <button
                  key={name}
                  disabled={editing}
                  aria-pressed={tab === i}
                  onClick={() => setTab(i)}
                >
                  {name}
                  {i === 2 && drills.length > 0 ? ` (${drills.length})` : ""}
                </button>
              ),
            )}
          </nav>
          {tab === 0 && (
            <section className={styles.card}>
              <div className={ui.heading}>
                <h2>بنود الخطة</h2>
                {canWork && plan.stage === "draft" && !editing && (
                  <button
                    className={styles.primary}
                    onClick={() => {
                      setDraft(plan.sections);
                      setEditing(true);
                    }}
                  >
                    تعديل الخطة
                  </button>
                )}
              </div>
              {plan.decision_ref && (
                <p>
                  قرار اللجنة {plan.decision_ref} · {plan.decision_date} ·
                  المراجعة القادمة {plan.next_review}
                </p>
              )}
              {sections.map((s) => (
                <details
                  className={styles.section}
                  key={s.key + String(editing)}
                  id={"ir-" + s.key}
                  open={editing || s.key === "scope"}
                >
                  <summary>
                    {s.label}
                    {!body[s.key]?.trim() && (
                      <small className={ui.warning}> · غير موثّق</small>
                    )}
                  </summary>
                  {editing ? (
                    <>
                      <small>{guidance[s.key]}</small>
                      <textarea
                        aria-label={s.label}
                        rows={4}
                        maxLength={12000}
                        value={draft[s.key] ?? ""}
                        onChange={(e) =>
                          setDraft({ ...draft, [s.key]: e.target.value })
                        }
                      />
                      {s.key === "intelligence" &&
                        !draft.intelligence?.trim() && (
                          <button
                            onClick={() =>
                              setDraft({
                                ...draft,
                                intelligence: template.intelligence,
                              })
                            }
                          >
                            إدراج صياغة مقترحة للمراجعة
                          </button>
                        )}
                    </>
                  ) : (
                    <p>{body[s.key] || guidance[s.key]}</p>
                  )}
                </details>
              ))}
              {editing && (
                <div className={styles.bar}>
                  <button
                    className={styles.primary}
                    disabled={
                      !dirty ||
                      Object.entries(draft).some(
                        ([key, v]) => key !== "intelligence" && !v?.trim(),
                      )
                    }
                    onClick={() => void apply("save", { sections: draft })}
                  >
                    حفظ التعديلات
                  </button>
                  <button
                    onClick={() => {
                      if (
                        !dirty ||
                        window.confirm("تجاهل التعديلات غير المحفوظة؟")
                      )
                        setEditing(false);
                    }}
                  >
                    إلغاء
                  </button>
                </div>
              )}
              {!editing && canWork && plan.stage !== "approved" && (
                <button onClick={() => setTab(1)}>مراجعة الإصدار</button>
              )}
            </section>
          )}
          {tab === 3 && (
            <PlanControls
              rows={data?.controls ?? null}
              main={requirements}
              related={dependencies}
            />
          )}
          {tab === 1 && member && (
            <>
              {plan.stage === "approved" && (
                <section className={styles.card}>
                  <h2>قرار الاعتماد</h2>
                  <p>
                    {plan.decision_ref} · {formatRiyadhDate(plan.decision_date)}
                  </p>
                </section>
              )}
              {canWork && plan.stage !== "approved" && (
                <section className={styles.card}>
                  <h2>مراجعة الإصدار واعتماده</h2>
                  {plan.stage === "draft" && (
                    <>
                      <p>
                        تحقّق من التفويض وقنوات الطوارئ وإجراءات البلاغ ومشاركة
                        التهديدات.
                      </p>
                      {!body.intelligence?.trim() && (
                        <p className={ui.warning}>
                          بند معلومات التهديدات غير موثّق في هذا الإصدار. أضفه من
                          تعديل الخطة أو تحقّق من مرجعه في إجراء مستقل.
                        </p>
                      )}
                      <button
                        className={styles.primary}
                        onClick={() => void apply("submit")}
                      >
                        إرسال للمراجعة
                      </button>
                    </>
                  )}
                  {plan.stage === "review" && (
                    <p>
                      تراجع الفرق المعنية مسؤولياتها وقنوات الاتصال والتفويض.
                      يسجل مدير الأمن السيبراني نتيجة المراجعة قبل الرفع للجنة.
                    </p>
                  )}
                  {director && ["review", "committee"].includes(plan.stage) && (
                    <label>
                      ملخص المراجعة أو سبب الإعادة
                      <textarea
                        value={note}
                        maxLength={5000}
                        onChange={(e) => setNote(e.target.value)}
                      />
                    </label>
                  )}
                  {director && plan.stage === "review" && (
                    <button
                      disabled={!note.trim()}
                      onClick={() => void apply("refer", { note })}
                    >
                      توثيق المراجعة والرفع للجنة
                    </button>
                  )}
                  {director && plan.stage === "committee" && (
                    <>
                      <label>
                        مرجع قرار اللجنة
                        <input
                          value={reference}
                          maxLength={200}
                          onChange={(e) => setReference(e.target.value)}
                        />
                      </label>
                      <label>
                        تاريخ القرار
                        <input
                          type="date"
                          max={today}
                          value={date}
                          onChange={(e) => setDate(e.target.value)}
                        />
                      </label>
                      <label>
                        المراجعة القادمة
                        <input
                          type="date"
                          value={nextReview}
                          onChange={(e) => setNextReview(e.target.value)}
                        />
                      </label>
                      <button
                        disabled={
                          !reference.trim() ||
                          !date ||
                          date > today ||
                          nextReview <= date
                        }
                        onClick={() =>
                          void apply("record", { reference, date, nextReview })
                        }
                      >
                        تسجيل اعتماد اللجنة
                      </button>
                    </>
                  )}
                  {director && ["review", "committee"].includes(plan.stage) && (
                    <button
                      disabled={!note.trim()}
                      onClick={() => void apply("return", { note })}
                    >
                      إعادة للتعديل
                    </button>
                  )}
                </section>
              )}
              <details className={styles.card}>
                <summary>سجل القرارات</summary>
                {events
                  .filter((e) => e.action !== "exercise")
                  .map((e) => (
                    <p key={e.id}>
                      {actions[e.action]} · {e.actor_name} ·{" "}
                      {e.created_at.slice(0, 10)} {e.note}
                    </p>
                  ))}
              </details>
            </>
          )}
          {tab === 2 && (
            <section className={styles.card}>
              <h2>التمارين والتحسينات</h2>
              {role === "control_owner" ? (
                <p>سجل التمارين متاح لفريق الاستجابة.</p>
              ) : (
                <>
                  <p>
                    للإصدار {plan.version} · {drills.length} قيد التنفيذ ·{" "}
                    {reports.length} مكتملة
                  </p>
                  <div className={styles.bar}>
                    {(Object.keys(drillScenarios) as DrillScenario[]).map(
                      (key) => (
                        <button
                          key={key}
                          disabled={busy}
                          onClick={() => void startDrill(key)}
                        >
                          بدء {drillScenarios[key].title}
                        </button>
                      ),
                    )}
                  </div>
                  {!!drills.length && <h3>استئناف تمرين</h3>}
                  {drills.map((d) => (
                    <div key={d.id} className={styles.section}>
                      {expandedDrill === d.id ? (
                        <>
                          <button onClick={() => setExpandedDrill("")}>
                            طيّ التمرين
                          </button>
                          <GuidedDrill drill={d} save={saveExercise} />
                        </>
                      ) : (
                        <button onClick={() => setExpandedDrill(d.id)}>
                          استئناف {drillScenarios[d.scenario].title} ·{" "}
                          {d.participants || "تمرين جديد"} ·{" "}
                          {d.started_at.slice(0, 10)} · {d.answers.length}/3
                        </button>
                      )}
                    </div>
                  ))}
                  {canWork && (
                    <details className={styles.section}>
                      <summary>تسجيل تمرين نُفّذ خارج مدار</summary>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void apply("exercise", { note: exerciseNote() });
                        }}
                      >
                        {(
                          [
                            ["scenario", "السيناريو"],
                            ["day", "تاريخ التمرين"],
                            ["people", "الفرق المشاركة"],
                            ["result", "القرارات والنتيجة"],
                          ] as const
                        ).map(([k, label]) => (
                          <label key={k}>
                            {label}
                            <input
                              required
                              maxLength={600}
                              type={k === "day" ? "date" : "text"}
                              max={k === "day" ? today : undefined}
                              value={exercise[k]}
                              onChange={(e) =>
                                setExercise({
                                  ...exercise,
                                  [k]: e.target.value,
                                })
                              }
                            />
                          </label>
                        ))}
                        <button>حفظ تقرير التمرين</button>
                      </form>
                    </details>
                  )}
                  {reports.map((e) => (
                    <article key={e.id} className={styles.section}>
                      <h3>
                        تقرير تمرين · إصدار {e.version} · مراجعة {e.revision}
                      </h3>
                      <p>{e.note}</p>
                      <small>وثّقه {e.actor_name}</small>
                      <TaskList
                        eventId={e.id}
                        tasks={e.ir_exercise_tasks}
                        save={saveExercise}
                      />
                    </article>
                  ))}
                  {!events.some((e) => e.action === "exercise") && (
                    <p>لا توجد تقارير تمارين مكتملة لهذا الإصدار.</p>
                  )}
                </>
              )}
            </section>
          )}
        </fieldset>
      )}
    </main>
  );
}
