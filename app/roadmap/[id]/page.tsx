"use client";
import { controlFrameworkLabel } from "@/lib/control-presentation";
import { formatRiyadhDateTime } from "@/lib/dates";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import ProjectEvidenceList from "./ProjectEvidenceList";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { projectIdFromPath, projectReturn, projectTabs, projectView, updateStrategyQuery } from "@/lib/strategy-navigation";
import Link from "next/link";
import { requireProfile, type UserRole } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { readStrategyRows, createReadEpoch, unavailable, type ReadStatus } from "@/lib/strategy-read";
import { ReadNotice, ReadSection } from "../read-state";
import StatusBadge from "@/components/StatusBadge";
import GrcAuditTrail from "@/components/GrcAuditTrail";
import { executionYearLabels, formatDuration, mappingCompletenessLabels, workTypeLabels, type PortfolioProject } from "@/lib/project-portfolio";
import "../roadmap.css";
import "@/app/controls/[id]/detail.css";
import styles from "./project-detail.module.css";
import ProjectRequirementEditor from "./ProjectRequirementEditor";
import {Tasks,Files,type Extras} from "../_requirements/Simple";
import {request as projectRequest,describe} from "../_requirements/service";
import Live from "../_requirements/Live";
import ProjectSecurity from "./ProjectSecurity";

// Canonical QA portfolio record (lib/project-portfolio.ts) plus detail-only fields.
type Project = PortfolioProject & {
  target_outcome: string | null;
  updated_at: string | null;
  recommended_technologies: string | null;
  actual_start_date?: string | null;
  solution_scope?: string | null;
};

type GapTreatment = {
  id: number;
  project_id: number;
  gap_title: string;
  treatment_type: "technology" | "procedure" | "policy" | "training";
  recommendation: string;
  priority: "high" | "medium" | "low";
};

type Requirement = { id: number; requirement_code: string; title_ar: string; status: string; project_scope_id?: number | null };
type ProjectRequirement = {
  project_id: number;
  requirement_id: number;
  coverage_type: "full" | "partial" | "supporting";
  notes?: string | null;
  cybersecurity_requirements: Requirement | Requirement[] | null;
};
type ControlRow = {
  id: number;
  control_code: string;
  title_ar: string;
  implementation_status: string;
  evidence_status: string;
  verification_status: string;
  frameworks: { code: string; version?: string } | { code: string; version?: string }[] | null;
};
type RequirementControl = {
  requirement_id: number;
  control_id: number;
  coverage_type: "full" | "partial" | "supporting";
  mapping_confidence: "confirmed" | "probable";
  notes?: string | null;
  controls: ControlRow | ControlRow[] | null;
};
type LegacyLink = { project_id: number; control_id: number; controls: Pick<ControlRow, "id" | "control_code" | "title_ar"> | Pick<ControlRow, "id" | "control_code" | "title_ar">[] | null };

const tabs = ["نظرة عامة", "المتطلبات", "الضوابط", "المرفقات", "المهام", "سجل التدقيق", "المراجعة الأمنية"];
const treatmentText: Record<string, string> = {
  technology: "تقنية",
  procedure: "إجراء",
  policy: "وثيقة/سياسة",
  training: "تدريب",
};
const coverageText: Record<string, string> = { full: "كاملة", partial: "جزئية", supporting: "داعمة" };
const statusText: Record<string, string> = { planned: "مخطط", in_progress: "قيد التنفيذ", on_hold: "متوقف", completed: "مكتمل" };
const priorityText: Record<string, string> = { high: "عالية", medium: "متوسطة", low: "منخفضة" };
const mappingConfidenceText: Record<string, string> = { confirmed: "مؤكد", probable: "محتمل" };
const verificationFilterText: Record<string, string> = { verified: "تم التحقق", not_verified: "غير متحقق" };
const ownerLabels = { it: "تقنية المعلومات", cybersecurity: "الأمن السيبراني", dmo: "مكتب إدارة البيانات", other: "جهة أخرى" };
const ownerText = (project: Project) => project.executive_owner_code === "other" ? project.executive_owner_other || ownerLabels.other : project.executive_owner_code ? ownerLabels[project.executive_owner_code] : "غير محددة";
const goodVerification = (value: string) => value === "verified";
const single = <T,>(value: T | T[] | null): T | null => (Array.isArray(value) ? value[0] ?? null : value);

export default function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  // Changing path identity must not retain a previous project's data or edit drafts.
  return <Suspense fallback={<p>جاري التحميل...</p>}><ProjectDetailContent key={id} id={id} /></Suspense>;
}

function ProjectDetailContent({ id }: { id: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const returnContext = projectReturn(params);
  const [project, setProject] = useState<Project | null>(null);

  const [extra,setExtra]=useState<Extras|null>(null);
  const [extraError,setExtraError]=useState("");
  async function loadExtra(){setExtra(await projectRequest<Extras>(Number(id),"extras"))}
  const [evidenceRequirement,setEvidenceRequirement] = useState<number|null>(null);
  const [projectRequirements, setProjectRequirements] = useState<ProjectRequirement[]>([]);
  const [requirementControls, setRequirementControls] = useState<RequirementControl[]>([]);
  const [legacyLinks, setLegacyLinks] = useState<LegacyLink[]>([]);
  const [treatments, setTreatments] = useState<GapTreatment[]>([]);
  const [userId, setUserId] = useState("");
  const [role, setRole] = useState<UserRole>("control_owner");
  const [loading, setLoading] = useState(true);
  const [requirementEditorOpen, setRequirementEditorOpen] = useState(false);
  const [requirementRevision, setRequirementRevision] = useState(0);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [message, setMessage] = useState("");
  const setTab = (index: number) => {if(index!==6)setEvidenceRequirement(null);updateStrategyQuery("tab", projectTabs[index])};
  const setFrameworkFilter = (value: string) => updateStrategyQuery("framework", value);
  const setCoverageFilter = (value: string) => updateStrategyQuery("coverage", value);
  const setVerificationFilter = (value: string) => updateStrategyQuery("verification", value);
  const [saving, setSaving] = useState(false);
  const tabButtons = useRef<(HTMLButtonElement | null)[]>([]);
  const [openedAudit, setOpenedAudit] = useState<Partial<Record<number, boolean>>>({});
  const [gapTitle, setGapTitle] = useState("");
  const [treatmentType, setTreatmentType] = useState<GapTreatment["treatment_type"]>("technology");
  const [recommendation, setRecommendation] = useState("");
  const [treatmentPriority, setTreatmentPriority] = useState<GapTreatment["priority"]>("medium");
  const [technologies, setTechnologies] = useState("");
  const [reads, setReads] = useState<{ requirements: ReadStatus; controls: ReadStatus; legacy: ReadStatus; treatments: ReadStatus }>({ requirements: "UNAVAILABLE", controls: "UNAVAILABLE", legacy: "UNAVAILABLE", treatments: "UNAVAILABLE" });
  const treatmentEpoch = useRef(createReadEpoch());
  const requirementsReady = reads.requirements === "COMPLETE";
  const controlsReady = requirementsReady && reads.controls === "COMPLETE";
  const treatmentsReady = reads.treatments === "COMPLETE";
  const canManage = role === "admin" || role === "cybersecurity_team";

  async function loadTreatments(projectId: number) {
    const epoch = treatmentEpoch.current.begin();
    const result = await readStrategyRows((from, to) => supabase
      .from("cybersecurity_project_gap_treatments")
      .select("id,project_id,gap_title,treatment_type,recommendation,priority", { count: "exact" })
      .eq("project_id", projectId).order("id").range(from, to), row => row.id);
    if (!treatmentEpoch.current.valid(epoch)) return;
    setTreatments(result.data as GapTreatment[]);
    setReads(previous => ({ ...previous, treatments: result.status }));
  }

  useEffect(() => {
    let active = true;
    const epoch = treatmentEpoch.current;
    (async () => {
      try {
        const { user, profile } = await requireProfile();
        if (!active) return;
        setRole(profile.role);
        setUserId(user.id);
        if(profile.role==="cybersecurity_team"||profile.role==="control_owner")return;
        const projectId = projectIdFromPath(id);
        if (projectId === null) throw new Error("رقم المشروع غير صحيح.");
        const [p, pr, legacy] = await Promise.all([
          supabase.from("cybersecurity_projects").select("*").eq("id", projectId).single(),
          readStrategyRows((from, to) => supabase
            .from("cybersecurity_project_requirements")
            .select("project_id,requirement_id,coverage_type,notes,cybersecurity_requirements(id,requirement_code,title_ar,status,project_scope_id)", { count: "exact" })
            .eq("project_id", projectId).or("security_current.is.null,security_current.eq.true").order("project_id").order("requirement_id").range(from, to),
            row => `${row.project_id}:${row.requirement_id}`),
          readStrategyRows((from, to) => supabase.from("cybersecurity_project_controls")
            .select("project_id,control_id,controls(id,control_code,title_ar)", { count: "exact" })
            .eq("project_id", projectId).order("project_id").order("control_id").range(from, to),
            row => `${row.project_id}:${row.control_id}`),
          loadTreatments(projectId),
        ]);
        if (!active) return;
        if (p.error || !p.data) throw new Error("المشروع غير موجود أو ليس ضمن صلاحيتك.");
        setProject(p.data as Project);
        setLegacyLinks(legacy.status === "COMPLETE" ? legacy.data as unknown as LegacyLink[] : []);
        setReads(previous => ({ ...previous, legacy: legacy.status === "COMPLETE" && legacy.data.every(row => single(row.controls)) ? "COMPLETE" : "UNAVAILABLE" }));
        setTechnologies((p.data as Project).recommended_technologies ?? "");
        const rows = pr.data as unknown as ProjectRequirement[];
        const requirementsComplete = !pr.error && rows.every(row => single(row.cybersecurity_requirements));
        setProjectRequirements(rows);
        setReads(previous => ({ ...previous, requirements: requirementsComplete ? "COMPLETE" : "UNAVAILABLE" }));
        if (!requirementsComplete) return;
        const requirementIds = rows.map(row => row.requirement_id);
        if (!requirementIds.length) {
          setRequirementControls([]);
          setReads(previous => ({ ...previous, controls: "COMPLETE" }));
          return;
        }
        const [rc, activeControlResult] = await Promise.all([
          readStrategyRows((from, to) => supabase
            .from("cybersecurity_requirement_controls")
            .select("requirement_id,control_id,coverage_type,mapping_confidence,notes,controls(id,control_code,title_ar,implementation_status,evidence_status,verification_status,frameworks(code,version))", { count: "exact" })
            .eq("mapping_status", "active").in("requirement_id", requirementIds)
            .order("requirement_id").order("control_id").range(from, to),
            row => `${row.requirement_id}:${row.control_id}`),
          readStrategyRows((from, to) => supabase.from("controls").select("id,frameworks!inner(is_active)", { count: "exact" })
            .eq("frameworks.is_active", true).order("id").range(from, to), row => row.id),
        ]);
        if (!active) return;
        const controlRows = rc.data as unknown as RequirementControl[];
        const complete = !rc.error && !activeControlResult.error && controlRows.every(row => {
          const control = single(row.controls);
          return control && single(control.frameworks);
        });
        const activeIds = new Set(activeControlResult.data.map(row => row.id));
        setRequirementControls(complete ? controlRows.filter(row => activeIds.has(row.control_id)) : []);
        setReads(previous => ({ ...previous, controls: complete ? "COMPLETE" : "UNAVAILABLE" }));
      } catch (cause) {
        if (!active) return;
        // Only our two safe identity messages may be shown, never service details.
        const message = cause instanceof Error ? cause.message : "";
        setError(["رقم المشروع غير صحيح.", "المشروع غير موجود أو ليس ضمن صلاحيتك."].includes(message)
          ? message : "تعذر تحميل المشروع ضمن صلاحياتك الحالية.");
        const { data } = await supabase.auth.getSession();
        if (active && !data.session) router.replace("/login");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
      epoch.cancel();
    };
  }, [id, router, requirementRevision]);

  async function addTreatment() {
    if (!project || !gapTitle.trim() || !recommendation.trim()) return;
    setSaving(true);
    setActionError("");
    try {
      const { user } = await requireProfile(["admin", "cybersecurity_team"]);
      const { error: treatmentError } = await supabase.from("cybersecurity_project_gap_treatments").insert({
        project_id: project.id,
        gap_title: gapTitle.trim(),
        treatment_type: treatmentType,
        recommendation: recommendation.trim(),
        priority: treatmentPriority,
        created_by: user.id,
      });
      if (treatmentError) throw treatmentError;
      await loadTreatments(project.id);
      setGapTitle("");
      setRecommendation("");
      setMessage("تمت إضافة معالجة الفجوة. لا تتغير حالة الالتزام إلا بعد الدليل والمراجعة.");
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "تعذر إضافة معالجة الفجوة.");
    } finally {
      setSaving(false);
    }
  }

  async function removeTreatment(treatmentId: number) {
    if (!project) return;
    setSaving(true);
    const { error: removeError } = await supabase.from("cybersecurity_project_gap_treatments").delete().eq("id", treatmentId);
    if (removeError) setActionError("تعذر حذف معالجة الفجوة.");
    else {
      await loadTreatments(project.id);
      setMessage("تم حذف معالجة الفجوة.");
    }
    setSaving(false);
  }

  async function saveTechnologies() {
    if (!project) return;
    setSaving(true);
    setActionError("");
    try {
      await requireProfile(["admin", "cybersecurity_team"]);
      const { error: updateError } = await supabase
        .from("cybersecurity_projects")
        .update({ recommended_technologies: technologies || null, updated_at: new Date().toISOString() })
        .eq("id", project.id);
      if (updateError) throw updateError;
      setProject({ ...project, recommended_technologies: technologies || null });
      setMessage("تم حفظ التقنيات المرشحة.");
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "تعذر حفظ التقنيات المرشحة.");
    } finally {
      setSaving(false);
    }
  }

  const requirementsWithStats = useMemo(
    () =>
      projectRequirements.map((pr) => {
        const requirement = single(pr.cybersecurity_requirements);
        const links = requirementControls.filter((rc) => rc.requirement_id === pr.requirement_id);
        const verifiedCount = links.filter((rc) => {
          const control = single(rc.controls);
          return control && goodVerification(control.verification_status);
        }).length;
        const confirmedCount = links.filter((rc) => rc.mapping_confidence === "confirmed").length;
        const probableCount = links.filter((rc) => rc.mapping_confidence === "probable").length;
        // A requirement with zero linked controls is "Unresolved" (Needs Control Mapping) —
        // derived live from the junction table, never a stored/guessed status. It is excluded
        // from Verified Controls / Compliance Contribution / Coverage below simply because it
        // contributes no controls to those pools.
        const mappingStatus: "mapped" | "unresolved" = links.length === 0 ? "unresolved" : "mapped";
        return { requirement, coverage: pr.coverage_type, notes: pr.notes, controlsCount: links.length, verifiedCount, confirmedCount, probableCount, mappingStatus };
      }),
    [projectRequirements, requirementControls],
  );

  const derivedControls = useMemo(() => {
    const rows: Array<{ requirementId: number; requirementCode: string; reason?: string; projectCoverage: "full" | "partial" | "supporting" | null; coverage: "full" | "partial" | "supporting"; mappingConfidence: "confirmed" | "probable"; control: ControlRow }> = [];
    for (const rc of requirementControls) {
      const control = single(rc.controls);
      if (!control) continue;
      const projectLink = projectRequirements.find(item => item.requirement_id === rc.requirement_id);
      const requirement = single(projectLink?.cybersecurity_requirements ?? null);
      rows.push({ requirementId: rc.requirement_id, requirementCode: requirement?.requirement_code ?? "—", projectCoverage: projectLink?.coverage_type ?? null, coverage: rc.coverage_type, mappingConfidence: rc.mapping_confidence, reason: requirement?.project_scope_id === project?.id ? rc.notes ?? undefined : undefined, control });
    }
    return rows;
  }, [requirementControls, projectRequirements, project?.id]);

  const uniqueControls = useMemo(() => {
    const seen = new Map<number, ControlRow>();
    for (const row of derivedControls) if (!seen.has(row.control.id)) seen.set(row.control.id, row.control);
    return Array.from(seen.values());
  }, [derivedControls]);

  const controlFrameworks = useMemo(() => {
    const set = new Set<string>();
    for (const row of derivedControls) {
      const fw = single(row.control.frameworks)?.code;
      if (fw) set.add(fw);
    }
    return Array.from(set).sort();
  }, [derivedControls]);

  const view = projectView(params, controlFrameworks);
  const canSeeProjectSecurity = canManage || role === "cyber_director" || role === "control_owner";
  useEffect(()=>{
    let live=true;
    if(userId&&(role==="admin"||role==="cyber_director"))projectRequest<Extras>(Number(id),"extras")
     .then(x=>{if(live){setExtra(x);setExtraError("")}}).catch(e=>{if(live)setExtraError(describe(e))});
    return ()=>{live=false};
  },[userId,role,id,view.tab,requirementRevision]);
  const visibleTabs = canSeeProjectSecurity ? (extra?.skip?[0,4,3]:[0,4,6,3]) : [0,1,2,3,4,5];
  const sourceTab = view.tab === "security" && !canSeeProjectSecurity ? 0 : projectTabs.indexOf(view.tab);
  const tab = canSeeProjectSecurity && sourceTab===1?6:sourceTab;
  if(!visibleTabs.includes(tab))visibleTabs.push(tab);
  const { framework: frameworkFilter, coverage: coverageFilter, verification: verificationFilter } = view;

  const filteredControlRows = derivedControls.filter(row => {
    const framework = single(row.control.frameworks);
    return (frameworkFilter === "all" || framework?.code === frameworkFilter)
      && (coverageFilter === "all" || row.coverage === coverageFilter)
      && (verificationFilter === "all"
        || (verificationFilter === "verified" ? goodVerification(row.control.verification_status) : !goodVerification(row.control.verification_status)));
  });

  const rollup = useMemo(() => {
    // Coverage and confidence describe each Requirement–Control mapping path.
    // The distinct Control count and authoritative Control state are separate.
    const full = derivedControls.filter((row) => row.coverage === "full").length;
    const partial = derivedControls.filter((row) => row.coverage === "partial").length;
    const supporting = derivedControls.filter((row) => row.coverage === "supporting").length;
    const readyForVerification = uniqueControls.filter((c) => c.evidence_status === "accepted" && c.verification_status !== "verified").length;
    const verified = uniqueControls.filter((c) => goodVerification(c.verification_status)).length;
    const contribution = uniqueControls.length ? Math.round((verified / uniqueControls.length) * 100) : null;
    const confirmedMappings = derivedControls.filter((row) => row.mappingConfidence === "confirmed").length;
    const probableMappings = derivedControls.length - confirmedMappings;
    const requirementsWithoutMapping = requirementsWithStats.filter((item) => item.mappingStatus === "unresolved").length;
    return {
      requirementsCount: new Set(projectRequirements.map(row => row.requirement_id)).size,
      totalControls: uniqueControls.length,
      full,
      partial,
      supporting,
      readyForVerification,
      verified,
      contribution,
      confirmedMappings,
      probableMappings,
      requirementsWithoutMapping,
    };
  }, [projectRequirements, uniqueControls, derivedControls, requirementsWithStats]);

  if (loading) return <main className="roadmap-page" dir="rtl"><p className="roadmap-loading">جاري تحميل المشروع…</p></main>;
  if (error || !project) return <main className="roadmap-page" dir="rtl"><p role="alert">{error}</p><Link href={returnContext.href}>العودة إلى {returnContext.label}</Link></main>;

  const clampedProgress = Math.max(0, Math.min(100, Number(project.progress_percent) || 0));
  const directReady = reads.legacy === "COMPLETE";
  const directCount = new Set(legacyLinks.map(link => link.control_id)).size;
  const relatedEmpty = controlsReady && directReady && rollup.totalControls === 0 && directCount === 0;
  const hasSummary = Boolean(project.import_staging_id) || (controlsReady && rollup.requirementsCount > 0) || (directReady && directCount > 0);

  return (
    <main className="roadmap-page" dir="rtl">
      <section className="roadmap-shell">
        <Link className="detail-back" href={returnContext.href}>← العودة إلى {returnContext.label}</Link>

        {actionError && <p className="roadmap-alert" role="alert">{actionError}</p>}
        {message && <p className="roadmap-message" role="status">{message}</p>}

        <header className={`project-detail-head ${styles.head}`}>
          <h1>{project.name_ar}</h1>
          <div className={styles.meta}>
            <bdi className={styles.code}>{project.project_code}</bdi>
            <span className={`roadmap-status ${project.status}`}>{statusText[project.status] ?? project.status}</span>
            <span>التقدم <bdi>{clampedProgress}%</bdi></span>
            {canManage && !extra?.skip && !project.archived_at && tab !== 6 && <button type="button" className="roadmap-secondary" onClick={() => setTab(6)}>المراجعة الأمنية</button>}
            {project.archived_at && <span>مؤرشف</span>}
          </div>
        </header>

        <div className={`detail-tabs ${styles.tabs}`} role="tablist" aria-label="تفاصيل المشروع" onKeyDown={event => {
          const position = visibleTabs.indexOf(tab);
          const target = event.key === "ArrowLeft" ? visibleTabs[(position + 1) % visibleTabs.length]
            : event.key === "ArrowRight" ? visibleTabs[(position + visibleTabs.length - 1) % visibleTabs.length]
              : event.key === "Home" ? visibleTabs[0] : event.key === "End" ? visibleTabs[visibleTabs.length - 1] : null;
          if (target === null) return;
          event.preventDefault();
          setTab(target);
          tabButtons.current[target]?.focus();
        }}>
          {visibleTabs.map(index => (
            <button key={projectTabs[index]} id={`project-tab-${projectTabs[index]}`} type="button" role="tab" aria-controls="project-tab-panel" aria-selected={tab === index} tabIndex={tab === index ? 0 : -1} ref={element => { tabButtons.current[index] = element; }} onClick={() => setTab(index)}>
              {tabs[index]}
            </button>
          ))}
        </div>

        {extraError&&<p role="alert">تعذّر تحميل بيانات المراجعة والمهام. {extraError}</p>}
        <div id="project-tab-panel" role="tabpanel" aria-labelledby={`project-tab-${projectTabs[tab]}`} tabIndex={0} className={styles.panel}>
            {tab === 0 && (
              <section className="detail-card">
                <h2>بيانات المشروع</h2>
                {extra?.skip&&<Live id={project.id} onSkip={()=>{setExtra(null);setTab(6)}}/>}
                {extra&&(extra.start||extra.due)&&<p>فترة المشروع · <bdi>{extra.start||"—"}</bdi> حتى <bdi>{extra.due||"—"}</bdi></p>}
                {canSeeProjectSecurity&&<details className={styles.disclosure}><summary>الضوابط وسجل التدقيق</summary>
                 <button className="roadmap-secondary" onClick={()=>setTab(2)}>الضوابط المرتبطة</button>
                 <button className="roadmap-secondary" onClick={()=>setTab(5)}>سجل التدقيق</button>
                </details>}
                <dl className={`project-facts ${styles.facts}`}>
                  <div><dt>الأولوية وسنة التنفيذ</dt><dd>{project.portfolio_priority && project.execution_year ? <><bdi>{project.portfolio_priority}</bdi> · {executionYearLabels[project.execution_year]}</> : "غير محددة"}</dd></div>
                  <div><dt>الجهة المالكة</dt><dd>{ownerText(project)}</dd></div>
                  <div><dt>المدة التقديرية</dt><dd>{formatDuration(project.duration_value, project.duration_unit)}</dd></div>
                  {project.work_type && <div><dt>نوع العمل</dt><dd>{workTypeLabels[project.work_type]}</dd></div>}
                  {project.archived_at && project.archive_reason && <div><dt>سبب الأرشفة</dt><dd>{project.archive_reason}</dd></div>}
                </dl>
                {project.description_ar?.trim() && <><h3>الوصف</h3><p>{project.description_ar}</p></>}
                {project.target_outcome?.trim() && <><h3>النتيجة المستهدفة</h3><p className="project-outcome">{project.target_outcome}</p></>}
                {!project.description_ar?.trim() && !project.target_outcome?.trim() && <p className={styles.muted}>لم يُسجَّل وصف أو نتيجة مستهدفة بعد.</p>}
                {project.updated_at && Number.isFinite(Date.parse(project.updated_at)) && <p className={styles.muted}>آخر تعديل <time dateTime={project.updated_at}>{formatRiyadhDateTime(project.updated_at)} (الرياض)</time></p>}
              </section>
            )}

            {tab===4 && extra && <Tasks id={project.id} x={extra} editable={canManage&&!project.archived_at} refresh={loadExtra}/>}
            {tab===3 && !!extra?.files.length && <div className="madar-check"><div className="panel pad col"><h2>مرفقات قائمة المراجعة</h2><Files files={extra.files}/></div></div>}
            {tab===6 && canSeeProjectSecurity && <>
              <Live key={project.id+"-"+(evidenceRequirement??"")} id={project.id} initialRequirement={evidenceRequirement}
                onSkip={r=>{setExtra(prev=>prev?{...prev,skip:r}:prev);if(r)setTab(0)}}
                onApproved={()=>setRequirementRevision(v=>v+1)}/>
              {canManage&&<details className={styles.disclosure}><summary>مكتبة القوالب وسجل التقييم التنظيمي</summary>
                <ProjectSecurity id={project.id} project={project} manager={canManage} user={userId} archived={Boolean(project.archived_at)}
                  onApproved={()=>setRequirementRevision(v=>v+1)}/>
              </details>}
            </>}
            {(tab===1 || tab===6) && <details key={"links-"+sourceTab} className={styles.disclosure} open={sourceTab===1}>
             <summary>المتطلبات المرتبطة والربط بالضوابط</summary><ReadSection available={requirementsReady}>
              <section className="requirements-tab">
                {canManage && !project.archived_at && <div className={styles.requirementsBar}><button type="button" className="roadmap-primary" onClick={() => setRequirementEditorOpen(true)}>إضافة متطلب أو ربط موجود</button></div>}
                {!requirementsWithStats.length && <p className={styles.empty}>لا توجد متطلبات مرتبطة بالمشروع بعد.</p>}
                {requirementsWithStats.map(
                  (item) =>
                    item.requirement && (
                      <article className="requirement-card" key={item.requirement.id}>
                        <header>
                          <h3>{item.requirement.title_ar}</h3><small>رمز المتطلب <span dir="ltr">{item.requirement.requirement_code}</span></small>
                          <span className="requirement-coverage-tag">تغطية المشروع {coverageText[item.coverage] ?? item.coverage}</span>
                          {item.requirement.project_scope_id === project.id && <small>خاص بهذا المشروع</small>}
                        </header>
                        {item.notes && <p className={styles.muted}>{item.notes}</p>}
                        {!controlsReady ? <p className="metric-unavailable">{unavailable}</p> : item.mappingStatus === "unresolved" ? (
                          <p className="requirement-warning">
                            <StatusBadge status="needs_control_mapping" /> لم يُربط هذا المتطلب بضابط بعد.
                          </p>
                        ) : (
                          <p className="requirement-stats">
                            {item.controlsCount} ضوابط مرتبطة · {item.confirmedCount} ربط مؤكد · {item.probableCount} ربط محتمل
                            <br />
                            التحقق: {item.verifiedCount}/{item.controlsCount}
                          </p>
                        )}
                      </article>
                    ),
                )}
              </section></ReadSection>
            </details>}

            {tab === 2 && relatedEmpty && <p className={styles.empty}>لا توجد ضوابط مرتبطة بالمشروع بعد.</p>}
            {tab === 2 && !relatedEmpty && <ReadNotice statuses={[reads.requirements, reads.controls, reads.legacy]} />}
            {tab === 2 && controlsReady && derivedControls.length > 0 && (
              <section className="controls-tab">
                <h2>ضوابط عبر المتطلبات</h2>
                <p className={styles.muted}>قد يظهر الضابط أكثر من مرة إذا ارتبط بأكثر من متطلب.</p>
                <div className="controls-table-filters">
                  <label>
                    <span>الإطار</span>
                    <select value={frameworkFilter} onChange={(event) => setFrameworkFilter(event.target.value)}>
                      <option value="all">الكل</option>
                      {controlFrameworks.map((fw) => <option key={fw} value={fw}>{fw}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>التغطية</span>
                    <select value={coverageFilter} onChange={(event) => setCoverageFilter(event.target.value)}>
                      <option value="all">الكل</option>
                      {Object.entries(coverageText).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>التحقق</span>
                    <select value={verificationFilter} onChange={(event) => setVerificationFilter(event.target.value)}>
                      <option value="all">الكل</option>
                      {Object.entries(verificationFilterText).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </label>
                </div>
                <div className="controls-table-wrap">
                  <table className="controls-table">
                    <thead>
                      <tr>
                        <th>الإطار</th>
                        <th>المتطلب وتغطية المشروع</th>
                        <th>الضابط</th>
                        <th>التغطية</th>
                        <th>جودة الربط</th>
                        <th>التطبيق</th>
                        <th>الدليل</th>
                        <th>التحقق</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredControlRows.map((row) => {
                        const framework = single(row.control.frameworks);
                        return (
                          <tr key={`${row.requirementId}:${row.control.id}`}>
                            <td dir="ltr">{framework ? controlFrameworkLabel(framework.code, framework.version) : "—"}</td>
                            <td><span dir="ltr">{row.requirementCode}</span><small> · تغطية المشروع: {row.projectCoverage ? coverageText[row.projectCoverage] : unavailable}</small></td>
                            <td>
                              <Link href={`/controls/${row.control.id}`}>
                                <span dir="ltr">{row.control.control_code}</span> — {row.control.title_ar}
                              </Link>
                              {row.reason && <details className={styles.mappingReason}><summary>سبب الربط</summary><p>{row.reason}</p></details>}
                            </td>
                            <td><span className={`coverage-pill ${row.coverage}`}>{coverageText[row.coverage] ?? row.coverage}</span></td>
                            <td><span className={`mapping-pill ${row.mappingConfidence}`}>{mappingConfidenceText[row.mappingConfidence] ?? row.mappingConfidence}</span></td>
                            <td><StatusBadge status={row.control.implementation_status} /></td>
                            <td><StatusBadge status={row.control.evidence_status} /></td>
                            <td><StatusBadge status={row.control.verification_status} /></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {!filteredControlRows.length && <p className="roadmap-empty">لا توجد ضوابط مطابقة للفلاتر الحالية.</p>}
                </div>
              </section>
            )}
            {tab === 2 && directReady && directCount > 0 && <section className="detail-card">
              <h2>ضوابط مرتبطة مباشرة</h2>
              <ul>{legacyLinks.map(link => {
                const legacyControl = single(link.controls);
                return <li key={`${link.project_id}:${link.control_id}`}><Link href={`/controls/${link.control_id}`}><bdi>{legacyControl?.control_code}</bdi> {legacyControl?.title_ar}</Link></li>;
              })}</ul>
            </section>}
            {tab === 2 && hasSummary && <details className={styles.disclosure}>
              <summary>ملخص الربط والتحقق</summary>
              <dl className={styles.summary}>
                {requirementsReady && <div><dt>المتطلبات</dt><dd>{rollup.requirementsCount}</dd></div>}
                {controlsReady && <>
                  <div><dt>ضوابط عبر المتطلبات</dt><dd>{rollup.totalControls}</dd></div>
                  <div><dt>مواءمات كاملة / جزئية / داعمة</dt><dd><bdi>{rollup.full} / {rollup.partial} / {rollup.supporting}</bdi></dd></div>
                  <div><dt>ربط مؤكد / محتمل</dt><dd><bdi>{rollup.confirmedMappings} / {rollup.probableMappings}</bdi></dd></div>
                  <div><dt>متطلبات بلا ضابط</dt><dd>{rollup.requirementsWithoutMapping}</dd></div>
                  {rollup.totalControls > 0 && <>
                    <div><dt>ضوابط متحققة</dt><dd>{rollup.verified} من {rollup.totalControls} <bdi>({rollup.contribution}%)</bdi></dd></div>
                    <div><dt>أدلة مقبولة بانتظار التحقق</dt><dd>{rollup.readyForVerification}</dd></div>
                  </>}
                </>}
                {directReady && <div><dt>روابط مباشرة</dt><dd>{directCount}</dd></div>}
              </dl>
              {project.import_staging_id && <p className={styles.muted}>{mappingCompletenessLabels[project.mapping_completeness ?? "mapping_pending"]} · {project.mapping_exact_count} من {project.mapping_reference_count} مراجع مرتبطة، {project.mapping_reference_count - project.mapping_exact_count - project.mapping_source_error_count} بانتظار المراجعة، {project.mapping_source_error_count} أخطاء في المصدر.</p>}
              <p className={styles.muted}>الربط المباشر مستقل عن الربط عبر المتطلبات. الربط وقبول الدليل لا يساويان التحقق من الضابط، ولا يثبتان أن المشروع سبّب تحققه.</p>
            </details>}

            {tab === 3 && canSeeProjectSecurity && <ProjectEvidenceList key={project.id} projectId={project.id}
              names={new Map(projectRequirements.map(row=>[row.requirement_id,single(row.cybersecurity_requirements)?.title_ar || String(row.requirement_id)]))}
              open={id=>{setEvidenceRequirement(id);setTab(6);}}/>}
            {tab === 3 && (<ReadSection available={controlsReady}>
              <section className="detail-card">
                <h2>الأدلة</h2>
                {uniqueControls.length > 0 && <p className={styles.muted}>افتح الضابط للاطلاع على أدلته أو إدارتها.</p>}
                {!uniqueControls.length ? (
                  <p className={styles.empty}>لا توجد ضوابط عبر المتطلبات لعرض أدلتها هنا.</p>
                ) : (
                  uniqueControls.map((control) => (
                    <article className="control-evidence-item" key={control.id}>
                      <b dir="ltr">{control.control_code}</b> — {control.title_ar}
                      <p>حالة الدليل: <StatusBadge status={control.evidence_status} /></p>
                      <Link className="detail-back" href={`/controls/${control.id}`}>فتح الأدلة والمراجعة ←</Link>
                    </article>
                  ))
                )}
              </section></ReadSection>
            )}

            {(tab===4 || tab===6) && <details key={"treatments-"+sourceTab} className={styles.disclosure} open={!canSeeProjectSecurity&&sourceTab===4}><summary>معالجات المشروع</summary>
              <section className="roadmap-treatments">
                <header>
                  <div>
                    <h2>معالجات الفجوات</h2>
                  </div>
                </header>
                <div className="roadmap-treatment-list">
                  {!treatmentsReady ? <p className="metric-unavailable">{unavailable} — تعذر تحميل المعالجات.</p> : treatments.length ? (
                    treatments.map((item) => (
                      <article key={item.id}>
                        <div>
                          <b>{item.gap_title}</b>
                          <p>{item.recommendation}</p>
                        </div>
                        <aside>
                          <span className={`roadmap-type ${item.treatment_type}`}>{treatmentText[item.treatment_type]}</span>
                          <small>{priorityText[item.priority]} الأولوية</small>
                          {canManage && <button type="button" onClick={() => removeTreatment(item.id)} aria-label="حذف معالجة الفجوة">×</button>}
                        </aside>
                      </article>
                    ))
                  ) : (
                    <p className="roadmap-empty">لم تسجل معالجات فجوات لهذا المشروع بعد.</p>
                  )}
                </div>
                {canManage && (
                  <details className={styles.disclosure}><summary>إضافة معالجة</summary><div className="roadmap-treatment-form">
                    <input value={gapTitle} onChange={(event) => setGapTitle(event.target.value)} aria-label="وصف الفجوة" placeholder="وصف الفجوة" />
                    <select aria-label="نوع المعالجة" value={treatmentType} onChange={(event) => setTreatmentType(event.target.value as GapTreatment["treatment_type"])}>
                      {Object.entries(treatmentText).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                    <select aria-label="الأولوية" value={treatmentPriority} onChange={(event) => setTreatmentPriority(event.target.value as GapTreatment["priority"])}>
                      {Object.entries(priorityText).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                    <textarea aria-label="المعالجة المقترحة" value={recommendation} onChange={(event) => setRecommendation(event.target.value)} placeholder="التقنية أو الإجراء المقترح لإغلاق الفجوة" />
                    <button className="roadmap-primary" type="button" disabled={saving || !gapTitle.trim() || !recommendation.trim()} onClick={addTreatment}>إضافة معالجة</button>
                  </div></details>
                )}
                {(canManage || technologies.trim()) && <details className={styles.disclosure}><summary>تقنيات مقترحة</summary><div className="technologies-field">
                  <label>
                    <span>تقنيات مرشحة لإغلاق الفجوات</span>
                    <textarea rows={2} value={technologies} disabled={!canManage} onChange={(event) => setTechnologies(event.target.value)} placeholder="لا توجد تقنيات مسجلة بعد." />
                  </label>
                  {canManage && (
                    <button type="button" className="roadmap-secondary" disabled={saving} onClick={saveTechnologies}>حفظ التقنيات</button>
                  )}
                </div></details>}
              </section>
            </details>}

            {tab === 5 && (canManage || role === "cyber_director") && <details className={styles.disclosure} open><summary>نشاط متطلبات المشروع</summary><GrcAuditTrail projectId={project.id} reliableRead compact /></details>}
            {tab === 5 && (<ReadSection available={controlsReady}>
              <section>
                {!uniqueControls.length && <p className={styles.empty}>لا توجد أحداث تدقيق مرتبطة عبر المتطلبات لعرضها هنا.</p>}
                {uniqueControls.map(control => {
                  const expanded = openedAudit[control.id] ?? uniqueControls.length === 1;
                  return <details className={styles.disclosure} key={control.id} open={expanded} onToggle={event => {
                    const next = event.currentTarget.open;
                    if (next !== expanded) setOpenedAudit(previous => ({ ...previous, [control.id]: next }));
                  }}>
                    <summary><bdi>{control.control_code}</bdi> {control.title_ar}</summary>
                    {expanded && <GrcAuditTrail controlId={control.id} reliableRead />}
                  </details>;
                })}
              </section></ReadSection>
            )}
            
        </div>
      </section>
      {requirementEditorOpen && canManage && !project.archived_at && <ProjectRequirementEditor projectId={project.id} linkedIds={projectRequirements.map(row => row.requirement_id)} onClose={() => setRequirementEditorOpen(false)} onSaved={() => {
        setRequirementEditorOpen(false);
        setMessage("تم حفظ الربط المخطط دون تغيير حالة الضوابط.");
        setRequirementRevision(value => value + 1);
      }} />}
    </main>
  );
}

