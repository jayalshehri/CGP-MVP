"use client";
import { useEffect, useRef, useState } from "react";
import { requireProfile, type UserRole } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { formatRiyadhDate } from "@/lib/dates";
import {
  download,
  mdr,
  status,
  type Body,
  type Plan,
  type Test,
} from "./model";
import { Editor, Review, Tests, type Control } from "./forms";
import s from "./styles.module.css";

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
    supabase
      .from("controls")
      .select("id,control_code,frameworks!inner(code,version,is_active)")
      .in("frameworks.code", ["ECC", "CSCC"])
      .eq("frameworks.is_active", true)
      .like("control_code", "3-1%"),
  ]);
  if (plans.error || tests.error || controls.error)
    throw new Error("تعذر تحميل السجل. أعد المحاولة.");
  return {
    plans: (plans.data ?? []) as Plan[],
    tests: (tests.data ?? []) as Test[],
    controls: (controls.data ?? []) as unknown as Control[],
  };
}
const tabs = ["إعداد الخطة", "المراجعة والضوابط", "الاختبارات"];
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
  function select(p: Plan) {
    if (!canLeave()) return;
    setId(p.id);
    setVersion(p.version);
    setBody(p.body);
    setDirty(false);
    setStep(0);
    setTab(0);
    setInfo("");
    focus();
  }
  function start(example: boolean) {
    setId(crypto.randomUUID());
    setVersion(1);
    setBody(example ? { ...mdr } : {});
    setDirty(example);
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
  const approvedCount = new Set(
    data?.plans.filter((p) => p.state === "approved").map((p) => p.id),
  ).size;
  return (
    <main dir="rtl" className={s.page}>
      <header className={s.hero}>
        <div>
          {id && (
            <button className={s.back} disabled={busy} onClick={home}>
              العودة إلى سجل الخطط
            </button>
          )}
          <h1 id="bcp-title" tabIndex={-1}>
            {id ? body.name || "خطة جديدة" : "استمرارية العمليات السيبرانية"}
          </h1>
          <p>
            {id
              ? `الإصدار ${version} · ${plan ? status[plan.state] : "مسودة جديدة"}`
              : "خطط استمرار الوظائف الأمنية والتعافي من الانقطاع"}
          </p>
        </div>
        {!id && data && (
          <button className={s.primary} onClick={() => start(false)}>
            إنشاء خطة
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
          <div className={s.metrics}>
            {[
              ["العمليات المسجّلة", latest.length],
              ["عمليات لها خطة معتمدة", approvedCount],
              [
                "معالجات مفتوحة",
                data.tests.filter((t) => t.gap && !t.verified).length,
              ],
            ].map(([l, n]) => (
              <div key={l}>
                <strong>{n}</strong>
                <span>{l}</span>
              </div>
            ))}
          </div>
          <section className={s.card}>
            <div className={s.sectionTitle}>
              <h2>سجل الخطط</h2>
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
              <div className={s.empty}>
                <strong>ابدأ بأول عملية أمنية</strong>
                <p>
                  اختر نموذج انقطاع الربط مع مزوّد المراقبة لتخصيصه، أو أنشئ خطة
                  فارغة.
                </p>
                <button onClick={() => start(true)}>
                  استخدام نموذج انقطاع MDR
                </button>
              </div>
            ) : (
              latest
                .filter((p) =>
                  (p.body.name + " " + p.body.owner).includes(q.trim()),
                )
                .map((p) => {
                  const lastTest = data.tests.find((test) => test.plan_id === p.id && test.version === p.version);
                  return (
                  <div className={s.line} key={p.id}>
                    <div>
                      <button
                        className={s.textButton}
                        onClick={() => select(p)}
                      >
                        {p.body.name}
                      </button>
                      <p>
                        {p.body.owner || "لم يُحدّد المسؤول"} · الإصدار{" "}
                        {p.version}
                      </p>
                    </div>
                    <div>
                      <span className={s.pill}>{status[p.state]}</span>
                      <p>{lastTest ? `آخر اختبار · ${lastTest.kind} · ${lastTest.passed ? "حقق الهدف" : "لم يحقق الهدف"} · ${lastTest.day}` : "لم يُسجّل اختبار لهذا الإصدار"}</p>
                    </div>
                  </div>
                );})
            )}
            {!!latest.length &&
              !latest.some((p) =>
                (p.body.name + " " + p.body.owner).includes(q.trim()),
              ) && <p>لا توجد خطط تطابق البحث.</p>}
            {!!latest.length && (
              <button onClick={() => start(true)}>
                استخدام نموذج انقطاع MDR
              </button>
            )}
          </section>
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
              <button disabled={dirty} onClick={() => download(plan, "BCP")}>
                تنزيل خطة الاستمرارية
              </button>
              <button disabled={dirty} onClick={() => download(plan, "DRP")}>
                تنزيل خطة التعافي
              </button>
              {plan.state === "approved" &&
                versions[0]?.version === version && (
                  <button onClick={() => void act("revise")}>
                    إنشاء إصدار جديد
                  </button>
                )}
            </div>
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
              احفظ المسودة لفتح المراجعة والاختبارات.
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
              controls={data.controls}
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
