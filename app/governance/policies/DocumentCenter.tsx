"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import policies from "./catalog.json";
import standards from "../standards/catalog.json";
import PolicyComparison, { type Comparison, compareDocuments } from "./PolicyComparison";
import PolicyPreview from "./PolicyPreview";
import { requireProfile, type UserRole } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import DraftEditor from "./DraftEditor";
import type { PolicyDocument } from "./policy-document";
import { displayWord, signatureDate, type PolicySignatures } from "./policy-signatures";
import styles from "./policies.module.css";

type Kind = "policy" | "standard";
const catalogs = { policy: policies, standard: standards };
const templates = new Map([...policies, ...standards].map(template => [template.id, template]));
function policyTitle(id: string) { return templates.get(id)?.title ?? id; }
function wordUrl(id: string) { return "/nca/" + encodeURIComponent(id) + ".docx"; }
async function templateBytes(id: string) {
  const response = await fetch(wordUrl(id));
  if (!response.ok) throw new Error("template");
  return new Uint8Array(await response.arrayBuffer());
}

const labels = { draft: "مسودة", review: "بانتظار توقيع المدير", approved: "بانتظار النشر", published: "معتمدة", archived: "إصدار سابق" };
type Version = PolicySignatures & {
  policy_id: string; version: number; revision: number; status: keyof typeof labels;
  assigned_approver_id: string | null; assigned_approver_name: string | null;
  filename: string | null; approval_reference: string | null; approved_at: string | null;
};
function editableDraft(row: Version) {
  return row.status === "draft" && (!row.filename || row.filename.toLowerCase().endsWith(".docx"));
}
function stage(row: Version) {
  if (row.status === "draft") return 1;
  if (row.status === "review" || row.status === "approved") return 2;
  return 3;
}
async function versions(kind: Kind) {
  const result = await supabase.from("cyber_policy_library_versions")
    .select("policy_id,version,revision,status,filename,approval_reference,approved_at,organization_name,document_author,prepared_name,prepared_at,approved_name,assigned_approver_id,assigned_approver_name")
    .in("policy_id", catalogs[kind].map(item => item.id)).order("version", { ascending: false });
  if (result.error) throw result.error;
  return (result.data ?? []) as Version[];
}
async function encode(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("file"));
    reader.readAsDataURL(file);
  });
}
async function savedBytes(row: Version) {
  const { data, error } = await supabase.from("cyber_policy_library_versions").select("document_data").eq("policy_id", row.policy_id).eq("version", row.version).eq("revision",row.revision).single();
  if (error || !data?.document_data?.startsWith("\\x")) throw new Error("download");
  const hex = data.document_data.slice(2);
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(2*i,2*i+2),16);
  return bytes;
}
async function versionBytes(row: Version) {
  const bytes = await savedBytes(row);
  return row.filename?.toLowerCase().endsWith(".docx") ? displayWord(bytes,row) : bytes;
}
async function download(row: Version) {
  const url = URL.createObjectURL(new Blob([await versionBytes(row)]));
  const link = document.createElement("a");
  link.href = url;
  link.download = row.filename ?? policyTitle(row.policy_id);
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export default function DocumentCenter({ kind }: { kind: Kind }) {
  const isStandard = kind === "standard";
  const noun = isStandard ? "المعيار" : "السياسة";
  const plural = isStandard ? "المعايير" : "السياسات";
  const catalog = catalogs[kind];
  const tabs = ["قوالب الهيئة", "المسودات", "الاعتماد", plural + " المعتمدة"];
  const [role, setRole] = useState<UserRole | null>(null);
  const [rows, setRows] = useState<Version[]>([]);
  const [tab, setTab] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [viewerName,setViewerName] = useState("");
  const [viewerId, setViewerId] = useState("");
  const [approvers, setApprovers] = useState<{user_id: string; display_name: string; role_code: string}[]>([]);
  const [directoryError, setDirectoryError] = useState(false);
  const [recipient, setRecipient] = useState("");
  const [reference, setReference] = useState("");
  const [editor,setEditor] = useState<{row: Version; doc: PolicyDocument; readOnly: boolean} | null>(null);
  const [selected, setSelected] = useState<string | null>(isStandard ? standards[0].id : null);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [recipientRow, setRecipientRow] = useState("");
  const [referenceRow, setReferenceRow] = useState("");
  async function compare(row: Version) {
    setBusy(true);
    setMessage("");
    try {
      const older = rows.find(item => item.policy_id === row.policy_id && item.version < row.version);
      const [before, after] = await Promise.all([
        older?.filename ? versionBytes(older) : templateBytes(row.policy_id),
        versionBytes(row),
      ]);
      setComparison({ heading: policyTitle(row.policy_id), version: row.version,
        baseline: older?.filename ? "الإصدار " + older.version : "قالب الهيئة", changes: compareDocuments(before, after) });
    } catch { setMessage("تعذرت مقارنة نص ملفّي Word. حدّث الصفحة وحاول مجددًا."); }
    finally { setBusy(false); }
  }
  const templateEditButton = useRef<HTMLButtonElement>(null);
  const fromTemplate = useRef(false);
  function closeEditor() {
    setEditor(null);
    if (fromTemplate.current) {
      setTab(0);
      requestAnimationFrame(() => templateEditButton.current?.focus());
    }
    fromTemplate.current = false;
    void versions(kind).then(setRows).catch(() => setMessage("حدّث الصفحة لعرض آخر إصدار."));
  }
  async function openEditor(row: Version, readOnly=false) {
    setBusy(true);
    setMessage("");
    try {
      const { readPolicyDocument } = await import("./policy-document");
      let bytes;
      if (row.filename) bytes = readOnly ? await versionBytes(row) : await savedBytes(row);
      else {
        bytes = await templateBytes(row.policy_id);
      }
      setEditor({row,doc:readPolicyDocument(bytes),readOnly});
      setTab(stage(row));
    } catch { setMessage("تعذر فتح ملف Word. حدّث الصفحة وتحقق من النسخة المحفوظة."); }
    finally { setBusy(false); }
  }
  const approver = role === "admin" || role === "cyber_director";
  const pending = rows.find(row => row.policy_id === selected && stage(row) < 3);
  useEffect(() => {
    let live = true;
    (async () => {
      const {user, profile} = await requireProfile(["admin","cyber_director","cybersecurity_team","control_owner"]);
      const data = await versions(kind);
      const directory = profile.role === "control_owner" ? null : await supabase.rpc("cyber_policy_approvers");
      if (live) {
        const query = new URLSearchParams(window.location.search);
        const template = query.get("template");
        if (profile.role !== "control_owner" && catalog.some(item => item.id === template)) setSelected(template);
        setViewerName(profile.display_name ?? "");
        setViewerId(user.id);
        setApprovers(directory?.data ?? []);
        setDirectoryError(Boolean(directory?.error));
        setRows(data);
        setRole(profile.role);
        setTab(profile.role === "control_owner" || query.get("view") === "approved" ? 3 : 0);
      }
    })().catch(() => { if (live) setMessage("تعذر فتح مركز " + plural + ". تحقق من صلاحية الدخول ثم حدّث الصفحة."); });
    return () => { live = false; };
  }, [kind, catalog, plural]);
  async function act(action: string, row?: Version, file?: File, fields?: {organization:string;author:string}) {
    if (busy) return false;
    setBusy(true);
    setMessage("");
    try {
      if (file && (!/\.docx$/i.test(file.name) || file.size > 3*1024*1024 || !file.size)) {
        setMessage("اختر ملف Word بحجم أقصاه 3 ميغابايت."); return false;
      }
      const result = await supabase.rpc("cyber_policy_catalog_action", {
        p_policy: row?.policy_id ?? selected,
        p_action: action, p_version: row?.version ?? 0, p_revision: row?.revision ?? 0,
        p_content: file ? await encode(file) : null, p_filename: file?.name ?? null,
        p_reference: action === "approve" ? reference.trim() : fields ? JSON.stringify(fields) : null,
        ...(action === "preparer_sign" ? {p_recipient: recipient} : {})
      });
      if (result.error) throw result.error;
      const data = await versions(kind);
      setRows(data);
      const current = data.find(item => item.policy_id === (row?.policy_id ?? selected) && item.version === result.data);
      if (current) setTab(stage(current));
      setReference("");
      if (action === "preparer_sign") setRecipient("");
      if (action === "preparer_sign" && current) setMessage("أُرسلت المسودة للاعتماد إلى " + current.assigned_approver_name + ".");
      else if (action === "manager_sign") setMessage("اكتمل اعتماد " + noun + " بتوقيع المدير.");
      else setMessage(action === "publish" ? "نُشرت النسخة السارية." : "حُفظت التغييرات.");
      if (action === "create" && current && editableDraft(current)) await openEditor(current);
      return true;
    } catch {
      setMessage("تعذر إكمال الإجراء. راجع حالة الإصدار والملف ثم أعد المحاولة.");
      try { if (!editor) setRows(await versions(kind)); } catch { /* Preserve the current view. */ }
      return false;
    } finally { setBusy(false); }
  }
  const choices=approvers.filter(person=>person.user_id!==viewerId);
  function approvalForm(row: Version) {
    const rowKey = row.policy_id + ":" + row.version;
    const selectedRecipient = recipientRow === rowKey ? recipient : "";
    return <form className={styles.routing} onSubmit={event => {
      event.preventDefault();
      if (selectedRecipient) void act("preparer_sign", row);
    }}>
      <label>المُعتمِد
        <select required value={selectedRecipient} disabled={busy || !choices.length} onChange={event => {setRecipientRow(rowKey); setRecipient(event.target.value);}}>
          <option value="">اختر صاحب صلاحية الاعتماد</option>
          {choices.map(person => <option key={person.user_id} value={person.user_id}>
            {person.display_name} · {person.role_code === "admin" ? "مدير المنصة" : "مدير الأمن السيبراني"}
          </option>)}
        </select>
      </label>
      <button className={styles.primary} disabled={busy || !selectedRecipient}>توقيع وإرسال للمدير</button>
      {!choices.length && <p role="status">{directoryError ? "تعذر تحميل أسماء المعتمدين. حدّث الصفحة للمحاولة مجددًا." : "يلزم وجود مُعتمِد نشط آخر للتوقيع بعدك."}</p>}
    </form>;
  }
  return <main className={styles.page} dir="rtl">
    <h1>مركز {plural}</h1>
    {isStandard && (role === "admin" || role === "cyber_director") && (
      <p><Link href="/cryptography?tab=standard">المعايير الوطنية للتشفير · <bdi>NCS-2:2026</bdi> · استعراض البنود والتقييم</Link></p>
    )}
    {message && <p role="status">{message}</p>}
    {!role && !message && <p>جارٍ تحميل {plural}…</p>}
    {role && <>
      <nav className={styles.tabs} aria-label={"أقسام " + plural}>{tabs.map((label,index) =>
        (role !== "control_owner" || index === 3) && <button key={label} disabled={busy || Boolean(editor)} aria-current={index === tab ? "page" : undefined}
          onClick={() => {setTab(index); setMessage(""); setComparison(null);}}>{label}</button>)}</nav>
      <section hidden={tab !== 0} aria-label="قوالب الهيئة">

        <div className={styles.templateLayout}>
          <div className={styles.templateList}>
            {catalog.map(item => <button key={item.id} type="button" disabled={busy || Boolean(editor)} className={styles.templateName}
              aria-expanded={selected === item.id} aria-controls="template-preview" onClick={() => setSelected(item.id)}>
              {item.title}
            </button>)}
          </div>
          <section id="template-preview" className={styles.preview} aria-label="معاينة قالب الهيئة">
            {selected ? <>
              <div className={styles.previewHeader}>
                <h2>{policyTitle(selected)}</h2>
                <div className={styles.actions}>
                  <button className={styles.primary} ref={templateEditButton} disabled={busy} onClick={() => {
                    fromTemplate.current = true;
                    if (!pending) void act("create");
                    else if (editableDraft(pending)) void openEditor(pending);
                    else { fromTemplate.current = false; setTab(stage(pending)); }
                  }}>{pending && !editableDraft(pending) ? "فتح الإصدار قيد العمل" : pending ? "تعديل داخل مدار" : "إنشاء مسودة"}</button>
                  {selected === "standard-network-security" && <a href="/governance/policies?template=network-security">سياسة أمن الشبكات</a>}
                  <a href={wordUrl(selected)} download>تنزيل قالب Word</a>
                </div>
              </div>
              <PolicyPreview key={selected} source={wordUrl(selected)} title={policyTitle(selected)}/>
            </> : <p className={styles.previewHint}>اختر {noun} لعرض القالب.</p>}
          </section>
        </div>
      </section>
      {comparison ? <PolicyComparison comparison={comparison} close={() => setComparison(null)}/> : editor ? <article className={styles.card}>
        <h2>{policyTitle(editor.row.policy_id)}</h2>
        <DraftEditor noun={noun} key={editor.row.version+":"+editor.row.revision} initialOrganization={editor.row.organization_name ?? ""} initialAuthor={editor.row.document_author ?? viewerName} readOnly={editor.readOnly} doc={editor.doc} name={editor.row.filename ?? policyTitle(editor.row.policy_id) + ".docx"}
          busy={busy} save={async (file,organization,author) => {
            const saved=await act("save_draft",editor.row,file,{organization,author});
            if (saved) fromTemplate.current=false;
            return saved;
          }} close={closeEditor}/>
      </article> : tab !== 0 && <>
        {!rows.some(row => stage(row) === tab) && <p className={styles.card}>{["","لا توجد مسودات. ابدأ من قوالب الهيئة.","لا توجد وثائق بانتظار المراجعة أو النشر.","تظهر هنا النسخة السارية بعد الاعتماد والنشر."][tab]}</p>}
        {rows.filter(row => stage(row) === tab).map(row => <article key={row.policy_id + ":" + row.version} id={row.policy_id + "-" + row.version} className={styles.card}>
          <small>{isStandard && row.status === "published" ? "معتمد" : labels[row.status]} · الإصدار {row.version}</small><h2>{policyTitle(row.policy_id)}</h2>
          {row.prepared_at && <section className={styles.signatures} aria-label="توقيعات الإصدار">
            <div><strong>توقيع المُعدّ</strong><span>{row.prepared_name}</span><small>{signatureDate(row.prepared_at)}</small></div>
            <div><strong>توقيع المدير</strong><span>{row.approved_name || ("بانتظار "+row.assigned_approver_name)}</span><small>{signatureDate(row.approved_at)}</small></div>
          </section>}
          {row.filename?.toLowerCase().endsWith(".docx") && <button disabled={busy} onClick={()=>void openEditor(row,true)}>معاينة الإصدار المحفوظ</button>}
          {row.filename?.toLowerCase().endsWith(".docx") && <button disabled={busy} onClick={() => void compare(row)}>مقارنة التغييرات</button>}
          {!isStandard && row.status === "published" && <div className={styles.actions}>
            <a href={`/governance/procedures?policy=${encodeURIComponent(row.policy_id)}&version=${row.version}`}>الإجراءات المرتبطة</a>
            {role === "cybersecurity_team" && <a href={`/governance/procedures?policy=${encodeURIComponent(row.policy_id)}&version=${row.version}&create=1`}>إنشاء إجراء مرتبط</a>}
          </div>}
          {row.approval_reference && <p>مرجع الاعتماد · {row.approval_reference} · {row.approved_at?.slice(0,10)}</p>}
          {row.filename && <button onClick={() => download(row).catch(() => setMessage("تعذر تنزيل نسخة الوثيقة."))}>تنزيل {row.filename}</button>}
          {row.status === "draft" && <>
            {editableDraft(row) && <button className={styles.primary} disabled={busy} onClick={() => {
              fromTemplate.current = false;
              void openEditor(row);
            }}>تعديل داخل مدار</button>}
            <a href={wordUrl(row.policy_id)} download>تنزيل قالب Word</a>
            <label>ملف {noun} (Word)
              <input type="file" accept=".docx" disabled={busy || Boolean(editor)} onChange={event => {
                const file = event.currentTarget.files?.[0]; event.currentTarget.value="";
                if (file) void act("upload",row,file);
              }}/></label>
            {row.filename && approvalForm(row)}
          </>}
          {row.status === "review" && row.assigned_approver_name && <p>بانتظار اعتماد {row.assigned_approver_name}</p>}
          {row.status === "review" && !directoryError && !approvers.some(person => person.user_id === row.assigned_approver_id) && <button disabled={busy} onClick={()=>act("recover_draft",row)}>إرجاع للمسودات واختيار مدير</button>}
          {row.status === "review" && approver && row.assigned_approver_id === viewerId && <>
            {!row.prepared_at && <label>مرجع قرار الاعتماد<input value={referenceRow === row.policy_id ? reference : ""} onChange={e => {setReferenceRow(row.policy_id); setReference(e.target.value);}} maxLength={200}/></label>}
            <div className={styles.actions}><button disabled={busy || (!row.prepared_at && (referenceRow !== row.policy_id || !reference.trim()))} className={styles.primary} onClick={() => act(row.prepared_at ? "manager_sign" : "approve",row)}>{row.prepared_at ? "توقيع واعتماد" : "توثيق الاعتماد"}</button>
            <button disabled={busy} onClick={() => act("return",row)}>إعادة للتعديل</button></div>
          </>}
          {row.status === "approved" && approver && <div className={styles.actions}><button className={styles.primary} disabled={busy} onClick={() => act("publish",row)}>نشر النسخة المعتمدة</button></div>}
        </article>)}
      </>}
    </>}
  </main>;
}
