"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { requireProfile, type UserRole } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { eccImplementationGuideUrl } from "@/lib/ecc-strategy-example";
import { mapping, sections, stages, template, type Body, type Plan } from "./plan";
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
type Control = { id: number; control_code: string };
const tabs = ["الخطة", "أدلة الاستجابة", "التمارين والتحسينات"] as const;

async function readWorkspace() {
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
    supabase
      .from("controls")
      .select("id,control_code,frameworks!inner(code,is_active,version)")
      .eq("frameworks.code", "ECC")
      .eq("frameworks.version", "2-2024")
      .eq("frameworks.is_active", true)
      .in(
        "control_code",
        mapping.map((item) => item.code),
      ),
    supabase
      .from("ir_drills")
      .select("id,version,revision,participants,started_at,scenario,playbook,answers")
      .is("event_id", null)
      .order("started_at", { ascending: false }),
  ]);
  if (drills.error || plans.error || log.error || controls.error)
    throw new Error("تعذر تحميل مساحة الاستجابة. أعد تحميل الصفحة.");
  return {
    drills: (drills.data ?? []) as Drill[],
    plans: (plans.data ?? []) as Plan[],
    events: (log.data ?? []) as Event[],
    controls: (controls.data ?? []) as Control[],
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
  const [startKey, setStartKey] = useState<{ scenario: DrillScenario; version: number; revision: number; id: string }>();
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
      const rows = await readWorkspace();
      if (!active) return;
      const section = new URLSearchParams(window.location.search).get(
        "section",
      );
      const approved = rows.plans.find((p) => p.stage === "approved");
      setRole(profile.role);
      setData(rows);
      setSelected(
        ((section ? approved : undefined) ?? rows.plans[0])?.version ?? 0,
      );
      if (section === "exercises") setTab(2);
      if (sections.some((s) => s.key === section)) {
        if (section === "playbook") setTab(1);
        requestAnimationFrame(() =>
          document
            .getElementById("ir-" + section)
            ?.scrollIntoView({ block: "center" }),
        );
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
    const id = startKey?.scenario === scenario && startKey.version === plan.version &&
      startKey.revision === plan.revision ? startKey.id : crypto.randomUUID();
    setStartKey({ scenario, version: plan.version, revision: plan.revision, id });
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
      const { data } = await supabase.auth.getSession();
      if (!data.session) throw new Error("سجّل الدخول مجددًا لتنزيل الخطة.");
      const query = new URLSearchParams({
        version: String(item.version),
        revision: String(item.revision),
      });
      const response = await fetch(`/incident-response/pdf?${query}`, {
        headers: { Authorization: `Bearer ${data.session.access_token}` },
        cache: "no-store",
      });
      if (response.status === 409) {
        throw new Error("تغيّرت النسخة المعروضة. حدّث الصفحة ثم نزّل الخطة.");
      }
      if (!response.ok || response.headers.get("content-type") !== "application/pdf") {
        throw new Error("تعذّر تنزيل الخطة. أعد المحاولة.");
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `Madar-IRP-v${item.version}-${item.stage}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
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
      <header>
        <h1>الاستجابة للحوادث</h1>
        <p>
          {!data
            ? ""
            : activePlan
              ? `الخطة السارية · الإصدار ${activePlan.version}`
              : "لم يصدر اعتماد لخطة الاستجابة بعد."}
        </p>
      </header>
      {message && (
        <p role="status" className={styles.notice}>
          {message}
        </p>
      )}
      {!data && !message && <p>جارٍ تحميل الخطة…</p>}
      {data && !plan && <p>لا توجد خطة متاحة لهذا الحساب.</p>}
      {plan && body && (
        <fieldset disabled={busy} className={styles.frame}>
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
            {!editing && (
              <button type="button" disabled={downloading} onClick={() => void downloadPlan(plan)}>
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
              i === 2 && role === "control_owner" ? null : (
                <button
                  key={name}
                  disabled={editing}
                  aria-pressed={tab === i}
                  onClick={() => setTab(i)}
                >
                  {name}
                </button>
              ),
            )}
          </nav>
          {tab !== 2 && (
            <section className={styles.card}>
              <h2>
                {tab === 0
                  ? "خطة الاستجابة للحوادث السيبرانية"
                  : "أدلة الاستجابة التفصيلية"}
              </h2>
              {plan.decision_ref && (
                <p>
                  قرار اللجنة {plan.decision_ref} · {plan.decision_date} ·
                  المراجعة القادمة {plan.next_review}
                </p>
              )}
              {sections
                .filter((s) =>
                  tab === 1 ? s.key === "playbook" : s.key !== "playbook",
                )
                .map((s) => (
                  <section
                    key={s.key}
                    id={"ir-" + s.key}
                    className={styles.section}
                  >
                    <h3>{s.label}</h3>
                    {editing && s.key === "roles" && (
                      <p>
                        حدّد لكل قرار حساس صاحب الصلاحية، وحدود تفويضه، وبديله
                        بعد الدوام.
                      </p>
                    )}
                    {editing ? (
                      <textarea
                        aria-label={s.label}
                        rows={5}
                        maxLength={12000}
                        value={draft[s.key]}
                        onChange={(e) =>
                          setDraft({ ...draft, [s.key]: e.target.value })
                        }
                      />
                    ) : (
                      <p>{body[s.key]}</p>
                    )}
                  </section>
                ))}
              {tab === 1 && !editing && role !== "control_owner" && (
                <button disabled={busy} onClick={() => void startDrill("ransomware")}>ابدأ تمرين الفدية</button>
              )}
              {tab === 1 &&
                data?.controls
                  .filter((c) => c.control_code === "2-13-3-1")
                  .map((c) => (
                    <Link
                      key={c.id}
                      href={`/controls/${c.id}#control-evidence`}
                    >
                      أدلة تطبيق سيناريو الفدية في سجل الضابط
                    </Link>
                  ))}
              {canWork && plan.stage === "draft" && (
                <div className={styles.bar}>
                  {editing ? (
                    <>
                      <button
                        disabled={Object.values(draft).some((v) => !v.trim())}
                        onClick={() => void apply("save", { sections: draft })}
                      >
                        حفظ التعديلات
                      </button>
                      <button onClick={() => setEditing(false)}>إلغاء</button>
                    </>
                  ) : (
                    <button
                      onClick={() => {
                        setDraft(plan.sections);
                        setEditing(true);
                      }}
                    >
                      تعديل {tab === 1 ? "الدليل" : "الخطة"}
                    </button>
                  )}
                </div>
              )}
            </section>
          )}
          {tab === 0 && !editing && (
            <>
              <section className={styles.card}>
                <h2>الضوابط والأدلة المرتبطة</h2>
                {mapping.map((m) => {
                  const control = data?.controls.find(
                    (c) => c.control_code === m.code,
                  );
                  return (
                    <div className={styles.row} key={m.code}>
                      <span>
                        <bdi>{m.code}</bdi> · {m.title}
                      </span>
                      {control ? (
                        <Link href={`/controls/${control.id}#control-evidence`}>
                          فتح الضابط وأدلته
                        </Link>
                      ) : (
                        <small>تعذر العثور على الضابط في الإصدار النشط</small>
                      )}
                    </div>
                  );
                })}
                <a
                  href={eccImplementationGuideUrl + "#page=106"}
                  target="_blank"
                  rel="noreferrer"
                >
                  دليل تطبيق الضوابط الأساسية · صفحة 106
                </a>
              </section>
              {canWork && plan.stage !== "approved" && (
                <section className={styles.card}>
                  <h2>مراجعة الإصدار واعتماده</h2>
                  {plan.stage === "draft" && (
                    <button onClick={() => void apply("submit")}>
                      إرسال للمراجعة
                    </button>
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
                          !reference.trim() || !date || nextReview <= date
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
              {role !== "control_owner" && (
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
              )}
            </>
          )}
          {tab === 2 && (
            <section className={styles.card}>
              <h2>التمارين والتحسينات</h2>
              {role === "control_owner" ? (
                <p>سجل التمارين متاح لفريق الاستجابة.</p>
              ) : (
                <>
                  <section className={styles.section}>
                    <h3>{drillScenarios.email_disclosure.title}</h3>
                    <p>{drillScenarios.email_disclosure.situations[0]}</p>
                    <button disabled={busy} onClick={() => void startDrill("email_disclosure")}>ابدأ تمرين تسرّب البيانات</button>
                  </section>
                  <section className={styles.section}>
                    <h3>{drillScenarios.executive_impersonation.title}</h3>
                    <p>{drillScenarios.executive_impersonation.objective}</p>
                    <button disabled={busy} onClick={() => void startDrill("executive_impersonation")}>ابدأ تمرين الانتحال الصوتي</button>
                  </section>
                  {data?.drills
                    .filter((d) => d.version === plan.version)
                    .map((d) => (
                      <div key={d.id}>
                        {expandedDrill === d.id ? (
                          <GuidedDrill drill={d} save={saveExercise} />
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
                  {events
                    .filter((e) => e.action === "exercise")
                    .map((e) => (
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
