"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Area, Input, Select, assetOptions, errorMessage, nullable, number, opts, str, ui, useRegister } from "@/components/registers/RegisterUI";
import { riyadhIsoDate } from "@/lib/dates";
import { NFCRM_RISK, nfcrmLevel } from "@/lib/register-methods";
import { riskScopes } from "@/lib/risk-register";
import styles from "./registration.module.css";
import RiskSteps from "../RiskSteps";
import { mandatoryTrigger } from "../Dashboard";
import { CIAFields, readCIA, ReviewFields, SourceFields, useRiskSources } from "../GovernanceFields";

export default function RiskRegistration({ assetId, assessmentId, serviceId }: { assetId: number | null; assessmentId?: string; serviceId?:number|null }) {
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
  const [test,setTest]=useState(false);
  const [likelihood, setLikelihood] = useState<number|null>(null);
  const [impact, setImpact] = useState<number|null>(null);
  const sources=useRiskSources(!!register.role&&!register.error);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const today = riyadhIsoDate();
  const score = likelihood && impact ? Number(likelihood) * Number(impact) : null;
  const sourceService=serviceId?sources.services.find(s=>s.id===serviceId):undefined;
  const listUrl = serviceId?`/risks?view=third-parties&service=${serviceId}`:assetId ? `/risks?view=register&asset=${assetId}` : "/risks?view=register";

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    const form = event.currentTarget;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const continuePlan = submitter instanceof HTMLButtonElement && submitter.value === "continue";
    const data = new FormData(form);
    const cause = str(data, "cause"), threat = str(data, "threat"), analysis = str(data, "analysis");
    const cia=readCIA(data),basis=str(data,"likelihood_basis");
    const assessed = Boolean(score && cause && threat && analysis && cia && basis);
    const trigger = str(data,"assessment_trigger"), reference = nullable(data,"trigger_reference");
    if(!str(data,"responsible_department")||!trigger){setError("حدد الإدارة المسؤولة ومصدر تقييم الخطر.");return;}
    const linkedProject=number(data,"source_project_id"),linkedService=number(data,"source_service_id");
    if(mandatoryTrigger(trigger)&&!reference&&!linkedProject&&!linkedService){setError("أدخل مرجع المشروع أو التغيير أو الخدمة المرتبطة بالتقييم.");return;}
    if (!str(data, "title") || !str(data, "description") || !str(data, "owner")) {
      setError("أدخل عنوان الخطر والسيناريو واسم مالكه.");
      return;
    }
    if(!register.assetError&&!number(data,"asset")&&!str(data,"asset_scope_note")){setError("اختر الأصل أو وثّق نطاق الخطر إذا لم يكن الأصل مسجلًا.");return;}
    if (!assessed && (continuePlan || cause || threat || analysis || likelihood || impact || basis || ["confidentiality","integrity","availability"].some(k=>str(data,k)))) {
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
        is_test:register.role==="admin"&&data.get("is_test")==="test", source_project_id:linkedProject,source_service_id:linkedService,
        next_review_date:nullable(data,"next_review_date"),review_basis:nullable(data,"review_basis"),asset_scope_note:nullable(data,"asset_scope_note"),vulnerability_reference:nullable(data,"vulnerability_reference"),existing_controls:nullable(data,"existing_controls"),
        responsible_department:str(data,"responsible_department"),assessment_trigger:trigger,trigger_reference:reference,
        identification_date: str(data, "identified"), notes: nullable(data, "notes"),
        asset_id: register.assetError ? assetId : number(data, "asset"), risk_method: NFCRM_RISK,
        ...(assessed && { inherent_likelihood: Number(likelihood), inherent_impact: Number(impact), inherent_cia:cia,likelihood_basis:basis,
          risk_cause: cause, threat, risk_analysis: analysis, assessment_date: today, last_assessment_date: today }),
      });
      const query = new URLSearchParams({ view:"register",saved: String(record.id) });
      if(serviceId)query.set("service",String(serviceId));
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
      serviceId&&(sources.loading)?<p role="status">جارٍ تحميل الخدمة…</p>:serviceId&&(sources.error||!sourceService||sourceService.is_test&&register.role!=="admin")?<p role="alert">تعذّر تحميل الخدمة المرتبطة أو لا تملك صلاحية تصنيفها. <Link href={listUrl}>العودة للتقييم</Link></p>:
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
                {!sourceService&&register.role==="admin"&&<label>نوع السجل<select name="is_test" value={test?"test":"live"} onChange={e=>setTest(e.target.value==="test")}><option value="live">فعلي</option><option value="test">اختباري · يستبعد من التقارير</option></select></label>}
                {sourceService?<><p className={ui.note}>مصدر التقييم: خدمة طرف خارجي · {sourceService.name} · {sourceService.service} · {sourceService.is_test?"اختباري مستبعد من المؤشرات":"فعلي"}</p><input type="hidden" name="is_test" value={sourceService.is_test?"test":"live"}/><input type="hidden" name="assessment_trigger" value="third_party"/><input type="hidden" name="source_service_id" value={sourceService.id}/><input type="hidden" name="trigger_reference" value={sourceService.service_code??sourceService.name}/></>:<SourceFields key={String(test)} sources={sources} test={test}/>}
                <Select label="نطاق الخطر" name="scope" options={opts(riskScopes)} empty="اختر النطاق" required/>
                {register.assetError?<p>تعذر تحميل قائمة الأصول.</p>:<Select label="الأصل المرتبط" name="asset" options={assetOptions(register.assets)} value={assetId} empty="بدون ربط"/>}
                <Input label="نطاق التأثر عند عدم تسجيل الأصل" name="asset_scope_note" value={sourceService?.service??undefined}/>
                <ReviewFields today={today}/>
              </div>
            </section>
            <section className={styles.section}>
              <h2>تقييم الخطر الكامن</h2>
              <div className={ui.fields}>
                <Input label="سبب الخطر" name="cause"/>
                <Input label="التهديد" name="threat"/>
                <Area label="الأثر المتوقع على الأعمال (السرية والسلامة والتوافر) ومتى قد يحدث" name="analysis"/>
                <Input label="الثغرة أو مرجعها" name="vulnerability_reference"/>
                <Area label="الضوابط المطبقة حاليًا (أو لا توجد)" name="existing_controls"/>
                <CIAFields onScore={(l,i)=>{setLikelihood(l);setImpact(i)}}/>
              </div>
              <output className={styles.score} aria-live="polite">درجة الخطر الكامن
                <strong>{score === null ? "بانتظار اختيار الدرجتين" : <><bdi>{score}/25</bdi> · {nfcrmLevel(score)}</>}</strong>
              </output>
            </section>
            <details className={styles.extra}>
              <summary>تفاصيل إضافية</summary>
              <div className={ui.fields}>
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


