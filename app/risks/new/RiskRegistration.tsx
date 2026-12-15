"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Area, Input, Select, assetOptions, errorMessage, nullable, number, opts, str, ui, useRegister } from "@/components/registers/RegisterUI";
import { riyadhIsoDate } from "@/lib/dates";
import { NFCRM_RISK, likelihoodValues, nfcrmLevel } from "@/lib/register-methods";
import { riskImpactValues, riskScopes } from "@/lib/risk-register";
import styles from "./registration.module.css";
import RiskSteps from "../RiskSteps";
import { assessmentTriggers, mandatoryTrigger } from "../Dashboard";

export default function RiskRegistration({ assetId, assessmentId }: { assetId: number | null; assessmentId?: string }) {
  const router = useRouter();
  const register = useRegister("cyber_risks", false);
  const [origin, setOrigin] = useState<{ name:string; remarks:string; revision:number } | null>();
  useEffect(() => {
    if (!assessmentId || !assetId) return;
    let live = true;
    void supabase.from("crypto_assessments").select("details,revision")
      .eq("id",assessmentId).eq("asset_id",assetId).maybeSingle().then(({data})=>{
        if (live) setOrigin(data ? {name:data.details.name, remarks:data.details.remarks, revision:data.revision} : null);
      });
    return () => {live=false;};
  },[assessmentId,assetId]);
  const [likelihood, setLikelihood] = useState("");
  const [impact, setImpact] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const today = riyadhIsoDate();
  const score = likelihood && impact ? Number(likelihood) * Number(impact) : null;
  const listUrl = assetId ? `/risks?asset=${assetId}` : "/risks";

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    const form = event.currentTarget;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const continuePlan = submitter instanceof HTMLButtonElement && submitter.value === "continue";
    const data = new FormData(form);
    const cause = str(data, "cause"), threat = str(data, "threat"), analysis = str(data, "analysis");
    const assessed = Boolean(score && cause && threat && analysis);
    const trigger = str(data,"assessment_trigger"), reference = nullable(data,"trigger_reference");
    if(!str(data,"responsible_department")||!trigger){setError("حدد الإدارة المسؤولة ومصدر تقييم الخطر.");return;}
    if(mandatoryTrigger(trigger)&&!reference){setError("أدخل مرجع المشروع أو التغيير أو الخدمة المرتبطة بالتقييم.");return;}
    if (!str(data, "title") || !str(data, "description") || !str(data, "owner")) {
      setError("أدخل عنوان الخطر والسيناريو واسم مالكه.");
      return;
    }
    if (!assessed && (continuePlan || cause || threat || analysis || likelihood || impact)) {
      setError(continuePlan ? "للمتابعة إلى المعالجة، أكمل السبب والتهديد والأثر المتوقع ودرجتي الاحتمالية والأثر." : "أكمل بيانات التقييم الكامن أو اتركها كلها فارغة لحفظ الخطر بانتظار التقييم.");
      return;
    }
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const record = await register.save({
        risk_title: str(data, "title"), risk_description: str(data, "description"),
        risk_owner: str(data, "owner"), risk_scope: str(data, "scope"),
        responsible_department:str(data,"responsible_department"),assessment_trigger:trigger,trigger_reference:reference,
        identification_date: str(data, "identified"), notes: nullable(data, "notes"),
        asset_id: register.assetError ? assetId : number(data, "asset"), risk_method: NFCRM_RISK,
        ...(assessed && { inherent_likelihood: Number(likelihood), inherent_impact: Number(impact),
          risk_cause: cause, threat, risk_analysis: analysis, assessment_date: today, last_assessment_date: today }),
      });
      const query = new URLSearchParams({ saved: String(record.id) });
      const linkedAsset = register.assetError ? assetId : number(data, "asset");
      if (assetId && linkedAsset) query.set("asset", String(linkedAsset));
      if (continuePlan) query.set("next", "treatment");
      router.replace(`/risks?${query}`);
    } catch (reason) {
      saving.current = false;
      setBusy(false);
      setError(errorMessage(reason));
    }
  }

  return <main dir="rtl" className={`${ui.page} ${styles.page}`}>
    <header className={ui.header}><h1>تسجيل خطر</h1></header>
    {assessmentId && assetId && origin === null ? <p role="alert">تعذّر تحميل تقييم التشفير المرتبط. <Link href="/cryptography">عودة للسجل</Link></p> :
      register.loading || (assessmentId && assetId && origin === undefined) ? <p role="status">جارٍ تحميل النموذج…</p> :
      register.error ? <p role="alert">تعذر تحميل النموذج. <button className={ui.secondary} onClick={register.reload}>إعادة المحاولة</button></p> :
      !register.manage ? <p>تتطلب إضافة خطر صلاحية إدارة السجل. <Link href={listUrl}>العودة للسجل</Link></p> :
      <>
        <RiskSteps active={1}/>
        <form onSubmit={save} className={styles.form}>
          <fieldset disabled={busy} className={ui.editor}>
            <section className={styles.section}>
              <h2>تعريف الخطر</h2>
              <div className={ui.fields}>
                <div className={ui.wide}><Input label="عنوان الخطر" name="title" value={origin ? ("فجوة تشفير · "+origin.name).slice(0,200) : ""} maxLength={200} required/></div>
                <Area label="سيناريو الخطر — ماذا قد يحدث؟" name="description" value={origin?.remarks} required/>
                <Input label="مالك الخطر" name="owner" maxLength={200} required/>
                <Input label="الإدارة المسؤولة" name="responsible_department" maxLength={200} required/>
                <Select label="مصدر أو سبب التقييم" name="assessment_trigger" options={opts(assessmentTriggers)} empty="اختر المصدر" required/>
                <Input label="مرجع المشروع أو التغيير أو الخدمة (عند انطباقه)" name="trigger_reference" maxLength={300}/>
                <Select label="نطاق الخطر" name="scope" options={opts(riskScopes)} empty="اختر النطاق" required/>
              </div>
            </section>
            <section className={styles.section}>
              <h2>تقييم الخطر الكامن</h2>
              <div className={ui.fields}>
                <Input label="سبب الخطر" name="cause"/>
                <Input label="التهديد" name="threat"/>
                <Area label="الأثر المتوقع على الأعمال (السرية والسلامة والتوافر) ومتى قد يحدث" name="analysis"/>
                <label>الاحتمالية<select name="likelihood" value={likelihood} onChange={e=>setLikelihood(e.target.value)}>
                  <option value="">اختر الدرجة</option>{likelihoodValues.map(([v,l])=><option key={v} value={v}>{l}</option>)}
                </select></label>
                <label>الأثر<select name="impact" value={impact} onChange={e=>setImpact(e.target.value)}>
                  <option value="">اختر الدرجة</option>{riskImpactValues.map(([v,l])=><option key={v} value={v}>{l}</option>)}
                </select></label>
              </div>
              <output className={styles.score} aria-live="polite">درجة الخطر الكامن
                <strong>{score === null ? "بانتظار اختيار الدرجتين" : <><bdi>{score}/25</bdi> · {nfcrmLevel(score)}</>}</strong>
              </output>
            </section>
            <details className={styles.extra}>
              <summary>تفاصيل إضافية</summary>
              <div className={ui.fields}>
                {register.assetError ? <p>تعذر تحميل قائمة الأصول.</p> : <Select label="الأصل المرتبط" name="asset" options={assetOptions(register.assets)} value={assetId} empty="بدون ربط"/>}
                <Input label="تاريخ تحديد الخطر" name="identified" type="date" value={today} max={today} required/>
                <Area label="ملاحظات" name="notes" value={origin ? "تقييم التشفير "+assessmentId+" · مراجعة "+origin.revision : ""}/>
              </div>
            </details>
          </fieldset>
          {error && <p className={ui.danger} role="alert">{error}</p>}
          <footer className={styles.actions}>
            <button className={ui.primary} disabled={busy} type="submit" value="continue">حفظ ومتابعة إلى المعالجة</button>
            <button className={ui.secondary} disabled={busy} type="submit" value="return">حفظ والعودة للسجل</button>
            {!busy && <Link href={listUrl}>إلغاء</Link>}
            {busy && <span role="status">جارٍ الحفظ…</span>}
          </footer>
        </form>
      </>}
  </main>;
}

