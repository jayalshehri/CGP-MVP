"use client";
import { useEffect, useRef, useState } from "react";
import { requireProfile, type UserRole } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { formatRiyadhDate, riyadhIsoDate } from "@/lib/dates";
import {
  download,
  scenarios,
  status,
  type Body,
  type Plan,
  type Test,
} from "./model";
import { Editor, Review, Tests } from "./forms";
import s from "./styles.module.css";
import PlanSummary from "@/components/operations/PlanSummary";
import {
  PlanControls,
  readControls,
} from "@/components/operations/PlanControls";
import {
  continuity,
  recovery,
  sensitive,
} from "@/components/operations/controls";
import ui from "@/components/operations/plans.module.css";
import { downloadPdf } from "@/components/operations/downloadPdf";

async function read() {
  const [plans, tests, controls] = await Promise.all([
    supabase
      .from("cyber_bcp_versions")
      .select("*")
      .order("version", { ascending: false }),
    supabase
      .from("cyber_bcp_tests")
      .select(
        "id,plan_id,version,revision,day,kind,minutes,passed,evidence,gap,owner,due,verified",
      )
      .order("day", { ascending: false }),
    readControls([...continuity, ...recovery, ...sensitive]),
  ]);
  if (plans.error || tests.error)
    throw new Error("تعذر تحميل السجل. أعد المحاولة.");
  return {
    plans: (plans.data ?? []) as Plan[],
    tests: (tests.data ?? []) as Test[],
    controls,
  };
}
const tabs = ["الخطة", "المراجعة والاعتماد", "الاختبارات", "الضوابط والأدلة"];
const messages: Record<string, string> = {
  stale: "تغيّر السجل. أعد تحميل البيانات قبل المحاولة.",
  incomplete: "أكمل حقول الخطة قبل إرسالها.",
  forbidden: "لا تملك صلاحية تنفيذ هذا الإجراء.",
  "invalid decision":
    "تحقق من تاريخ القرار ومرجعه. يجب أن تكون المراجعة بعد تاريخ الاعتماد.",
  "improvement required":
    "أدخل المعالجة ومسؤولها وموعدًا يوافق تاريخ الاختبار أو يليه.",
  "invalid objective": "راجع مدد الاستعادة والانقطاع.",
  "invalid test": "راجع تاريخ الاختبار وزمن الاستعادة ودليل النتيجة.",
};
export default function Continuity() {
  const [data, setData] = useState<Awaited<ReturnType<typeof read>>>(),
    [role, setRole] = useState<UserRole>();
  const [id, setId] = useState(""),
    [version, setVersion] = useState(1),
    [body, setBody] = useState<Body>({}),
    [dirty, setDirty] = useState(false);
  const [step, setStep] = useState(0),
    [tab, setTab] = useState(0),
    [q, setQ] = useState(""),
    [busy, setBusy] = useState(false),
    [info, setInfo] = useState("");
  const [showControls, setShowControls] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const lock = useRef(false),
    retry = useRef<{ key: string; nonce: string } | null>(null);
  useEffect(() => {
    let active = true;
    (async () => {
      const { profile } = await requireProfile([
        "admin",
        "cyber_director",
        "cybersecurity_team",
      ]);
      const rows = await read();
      if (active) {
        setRole(profile.role);
        setData(rows);
      }
    })().catch((e) => {
      if (active) setInfo(e.message);
    });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const protect = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [dirty]);
  const plan = data?.plans.find((p) => p.id === id && p.version === version);
  const versions = data?.plans.filter((p) => p.id === id) ?? [];
  const latest = Array.from(
    new Map(
      (data?.plans ?? [])
        .slice()
        .reverse()
        .map((p) => [p.id, p]),
    ).values(),
  );
  const tests =
    data?.tests.filter((t) => t.plan_id === id && t.version === version) ?? [];
  const canLeave = () =>
    !dirty ||
    window.confirm("لديك تعديلات غير محفوظة. هل تريد مغادرة المسودة؟");
  function focus() {
    requestAnimationFrame(() => document.getElementById("bcp-title")?.focus());
  }
  function select(p: Plan, section = 0) {
    if (!canLeave()) return;
    setId(p.id);
    setVersion(p.version);
    setBody(p.body);
    setDirty(false);
    setStep(0);
    setTab(section);
    setInfo("");
    focus();
  }
  function start(example?: Body) {
    setId(crypto.randomUUID());
    setVersion(1);
    setBody({ ...example });
    setDirty(!!example);
    setStep(0);
    setTab(0);
    setInfo("");
    focus();
  }
  function home() {
    if (!canLeave()) return;
    setDirty(false);
    setId("");
    setInfo("");
    focus();
  }
  async function act(action: string, payload: Record<string, unknown> = {}) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setInfo("");
    const key = JSON.stringify([id, version, plan?.revision, action, payload]);
    if (retry.current?.key !== key)
      retry.current = { key, nonce: crypto.randomUUID() };
    try {
      const res = await supabase.rpc("cyber_bcp_action", {
        p_id: id,
        p_version: version,
        p_revision: plan?.revision ?? 0,
        p_action: action,
        p_data: payload,
        p_request: retry.current.nonce,
      });
      if (res.error)
        throw new Error(
          messages[res.error.message] ??
            "تعذر الحفظ. تحقق من الحقول وحاول مجددًا.",
        );
      const rows = await read();
      const v = action === "revise" ? version + 1 : version,
        p = rows.plans.find((x) => x.id === id && x.version === v);
      if (!p) throw new Error("تعذر تأكيد تحديث السجل.");
      retry.current = null;
      setData(rows);
      setVersion(v);
      setBody(p.body);
      setDirty(false);
      if (action === "revise") {
        setTab(0);
        setStep(0);
      }
      setInfo(
        action === "submit"
          ? "أُرسلت الخطة للمراجعة."
          : action === "approve"
            ? "تم توثيق اعتماد هذا الإصدار."
            : "تم الحفظ.",
      );
      return true;
    } catch (e) {
      setInfo(e instanceof Error ? e.message : "تعذر الحفظ.");
      return false;
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  function switchTab(i: number) {
    if (i === tab) return;
    if (dirty) {
      setInfo("احفظ المسودة قبل الانتقال إلى هذا القسم.");
      return;
    }
    setTab(i);
    setInfo("");
  }
  const approved = (key: string) =>
    data?.plans.find((p) => p.id === key && p.state === "approved");
  const current = latest
    .map((p) => approved(p.id))
    .filter((p): p is Plan => !!p);
  const today = riyadhIsoDate();
  const late = (p: Plan) => !!p.review_on && p.review_on < today;
  async function pdf(item: Plan, type: "BCP" | "DRP") {
    setDownloading(true);
    setInfo("");
    try {
      await downloadPdf(
        "/business-continuity/pdf",
        {
          id: item.id,
          version: String(item.version),
          revision: String(item.revision),
          type,
        },
        `Madar-${type}-${item.id.slice(0, 8)}-v${item.version}-${item.state}.pdf`,
      );
    } catch (e) {
      setInfo(e instanceof Error ? e.message : "تعذّر التنزيل.");
    } finally {
      setDownloading(false);
    }
  }
  const templates = (
    <div className={s.templates}>
      {scenarios.map(({ title, summary, body }) => (
        <button key={title} onClick={() => start(body)}>
          <strong>{title}</strong>
          <span>{summary}</span>
          <small>استخدام النموذج ←</small>
        </button>
      ))}
    </div>
  );
  return (
    <main dir="rtl" className={s.page}>
      <header className={ui.hero}>
        <div>
          {id && (
            <button className={s.back} disabled={busy} onClick={home}>
              العودة إلى سجل الخطط
            </button>
          )}
          <h1 id="bcp-title" tabIndex={-1}>
            <bdi>BCP</bdi>{" "}
            {id ? body.name || "خطة جديدة" : "خطة استمرارية الأعمال"}
          </h1>
          <p>
            {id
              ? `الإصدار ${version} · ${plan ? status[plan.state] : "مسودة جديدة"}`
              : "نطاق الخطة · العمليات السيبرانية"}
          </p>
        </div>
        {!id && data && (
          <button className={s.primary} onClick={() => start()}>
            إنشاء خطة استمرارية
          </button>
        )}
      </header>
      {info && (
        <p role="status" className={s.notice}>
          {info}{" "}
          {(!data || info.includes("أعد تحميل")) && (
            <button onClick={() => window.location.reload()}>
              إعادة التحميل
            </button>
          )}
        </p>
      )}
      {!data && !info && <p role="status">جارٍ تحميل خطط الاستمرارية…</p>}
      {data && !id && (
        <>
          {latest.length > 0 && (
            <PlanSummary
              items={[
                ["العمليات", latest.length],
                ["لها خطة معتمدة", current.length],
                [
                  "مراجعات متأخرة",
                  current.filter(late).length,
                  current.some(late),
                ],
                [
                  "معالجات مفتوحة",
                  data.tests.filter((t) => t.gap && !t.verified).length,
                ],
              ]}
            />
          )}
          <section className={s.card}>
            <div className={s.sectionTitle}>
              <h2>{latest.length ? "سجل الخطط" : "إعداد أول خطة"}</h2>
              {latest.length > 0 && (
                <input
                  aria-label="بحث في الخطط"
                  placeholder="ابحث بالعملية أو المسؤول"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              )}
            </div>
            {!latest.length ? (
              <>
                <p>
                  ما زال السجل فارغًا. اختر نموذجًا لتخصيصه أو أنشئ خطة جديدة.
                </p>
                {templates}
              </>
            ) : (
              latest
                .filter((p) =>
                  [p, approved(p.id)].some(
                    (item) =>
                      item &&
                      [item.body.name, item.body.owner]
                        .join(" ")
                        .includes(q.trim()),
                  ),
                )
                .map((p) => {
                  const active = approved(p.id);
                  const viewed = active ?? p;
                  const lastTest = data.tests.find(
                    (test) =>
                      test.plan_id === viewed.id &&
                      test.version === viewed.version &&
                      test.revision === viewed.revision,
                  );
                  return (
                    <div className={s.line} key={p.id}>
                      <div>
                        <button
                          className={s.textButton}
                          onClick={() => select(viewed)}
                        >
                          {viewed.body.name}
                        </button>
                        <p>
                          {viewed.body.owner || "لم يُحدّد المسؤول"} · الإصدار{" "}
                          {viewed.version}
                        </p>
                      </div>
                      <div>
                        <span className={s.pill}>{status[viewed.state]}</span>
                        {active && (
                          <p className={late(active) ? ui.warning : undefined}>
                            {late(active)
                              ? "المراجعة متأخرة"
                              : "المراجعة القادمة"}{" "}
                            · {formatRiyadhDate(active.review_on)}
                          </p>
                        )}
                        {viewed !== p && (
                          <button
                            onClick={() =>
                              select(p, p.state === "review" ? 1 : 0)
                            }
                          >
                            متابعة الإصدار {p.version} · {status[p.state]}
                          </button>
                        )}
                        <p>
                          {lastTest
                            ? `آخر اختبار · ${lastTest.kind} · ${lastTest.passed ? "حقق الهدف" : "لم يحقق الهدف"} · ${lastTest.day}`
                            : "لا يوجد اختبار على المراجعة الحالية"}
                        </p>
                      </div>
                    </div>
                  );
                })
            )}
            {!!latest.length &&
              !latest.some((p) =>
                [p, approved(p.id)].some(
                  (item) =>
                    item &&
                    [item.body.name, item.body.owner]
                      .join(" ")
                      .includes(q.trim()),
                ),
              ) && <p>لا توجد خطط تطابق البحث.</p>}
            {!!latest.length && (
              <details>
                <summary>نماذج الاستمرارية</summary>
                {templates}
              </details>
            )}
          </section>
          <div className={ui.heading}>
            <button
              aria-expanded={showControls}
              onClick={() => setShowControls(!showControls)}
            >
              الضوابط والأدلة
            </button>
            <a href="/incident-response">خطة الاستجابة للحوادث</a>
          </div>
          {showControls && (
            <PlanControls
              rows={data.controls}
              main={continuity}
              related={recovery}
              critical={
                latest.some(
                  (p) => p.body.critical || approved(p.id)?.body.critical,
                )
                  ? sensitive
                  : []
              }
            />
          )}
        </>
      )}
      {data && id && (
        <fieldset disabled={busy} className={s.frame}>
          {plan && (
            <div className={s.tools}>
              <label>
                الإصدار{" "}
                <select
                  value={version}
                  onChange={(e) => {
                    const p = versions.find(
                      (v) => v.version === Number(e.target.value),
                    );
                    if (p) select(p);
                  }}
                >
                  {versions.map((p) => (
                    <option key={p.version} value={p.version}>
                      {p.version} · {status[p.state]}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className={s.primary}
                disabled={dirty || downloading}
                onClick={() => void pdf(plan, "BCP")}
              >
                تنزيل الخطة (PDF)
              </button>
              <button
                disabled={dirty || downloading}
                onClick={() => void pdf(plan, "DRP")}
              >
                تنزيل التعافي (PDF)
              </button>
              <details>
                <summary>نسخة نصية</summary>
                <button disabled={dirty} onClick={() => download(plan, "BCP")}>
                  الاستمرارية
                </button>
                <button disabled={dirty} onClick={() => download(plan, "DRP")}>
                  التعافي
                </button>
              </details>
              {plan.state === "approved" &&
                versions[0]?.version === version && (
                  <button onClick={() => void act("revise")}>
                    إنشاء إصدار جديد
                  </button>
                )}
            </div>
          )}
          {plan && (
            <PlanSummary
              items={[
                ["مسؤول العملية", plan.body.owner || "غير محدد"],
                [
                  "زمن الاستعادة المستهدف",
                  plan.body.rto ? `${plan.body.rto} دقيقة` : "غير محدد",
                ],
                [
                  "أقصى فقد للبيانات",
                  plan.body.noData
                    ? "لا ينطبق"
                    : plan.body.rpo
                      ? `${plan.body.rpo} دقيقة`
                      : "غير محدد",
                ],
                [
                  "معالجات مفتوحة",
                  tests.filter((t) => t.gap && !t.verified).length,
                ],
              ]}
            />
          )}
          <nav
            className={s.tabs}
            aria-label="أقسام الخطة"
            aria-describedby={!plan ? "bcp-first-save" : undefined}
          >
            {tabs.map((label, i) => (
              <button
                key={label}
                aria-pressed={tab === i}
                disabled={!plan && i !== 0}
                onClick={() => switchTab(i)}
              >
                {label}
              </button>
            ))}
          </nav>
          {!plan && (
            <p id="bcp-first-save" className={s.notice}>
              احفظ المسودة لفتح المراجعة والاختبارات والأدلة.
            </p>
          )}
          {tab === 0 && (
            <Editor
              body={body}
              update={(b) => {
                setBody(b);
                setDirty(true);
              }}
              editable={!plan || plan.state === "draft"}
              step={step}
              onStep={setStep}
              dirty={dirty}
              save={() => void act(plan ? "save" : "create", { body })}
            />
          )}
          {tab === 1 && plan && (
            <Review
              plan={plan}
              director={role === "cyber_director"}
              act={act}
              fix={(i) => {
                setTab(0);
                setStep(i);
              }}
            />
          )}
          {tab === 3 && plan && (
            <PlanControls
              rows={data.controls}
              main={continuity}
              related={recovery}
              critical={plan.body.critical ? sensitive : []}
            />
          )}
          {tab === 2 && plan && (
            <Tests
              key={id + ":" + version}
              plan={plan}
              tests={tests}
              act={act}
            />
          )}
          {tab === 0 && plan?.state === "approved" && (
            <p>المراجعة القادمة · {formatRiyadhDate(plan.review_on)}</p>
          )}
        </fieldset>
      )}
    </main>
  );
}
