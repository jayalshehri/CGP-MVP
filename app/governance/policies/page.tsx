"use client";

import { useEffect, useRef, useState } from "react";
import PolicyPreview from "./PolicyPreview";
import { requireProfile, type UserRole } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import DraftEditor from "./DraftEditor";
import type { PolicyDocument } from "./policy-document";
import styles from "./policies.module.css";

const title = "سياسة الاستخدام المقبول للأصول";
const word = "/nca/acceptable-use.docx";
const pdf = "/nca/acceptable-use.pdf";
const tabs = ["قوالب الهيئة", "المسودات", "الاعتماد", "السياسات المعتمدة"];
const labels = { draft: "مسودة", review: "قيد المراجعة", approved: "بانتظار النشر", published: "سارية", archived: "إصدار سابق" };
type Version = {
  version: number; revision: number; status: keyof typeof labels;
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
async function versions() {
  const result = await supabase.from("cyber_policy_versions")
    .select("version,revision,status,filename,approval_reference,approved_at,assigned_approver_id,assigned_approver_name").order("version", { ascending: false });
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
  const { data, error } = await supabase.from("cyber_policy_versions").select("document_data").eq("version", row.version).eq("revision",row.revision).single();
  if (error || !data?.document_data?.startsWith("\\x")) throw new Error("download");
  const hex = data.document_data.slice(2);
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(2*i,2*i+2),16);
  return bytes;
}
async function download(row: Version) {
  const url = URL.createObjectURL(new Blob([await savedBytes(row)]));
  const link = document.createElement("a");
  link.href = url;
  link.download = row.filename ?? title;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export default function PoliciesPage() {
  const [role, setRole] = useState<UserRole | null>(null);
  const [rows, setRows] = useState<Version[]>([]);
  const [tab, setTab] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [viewerId, setViewerId] = useState("");
  const [approvers, setApprovers] = useState<{user_id: string; display_name: string; role_code: string}[]>([]);
  const [directoryError, setDirectoryError] = useState(false);
  const [recipient, setRecipient] = useState("");
  const [reference, setReference] = useState("");
  const [editor,setEditor] = useState<{row: Version; doc: PolicyDocument} | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const templateEditButton = useRef<HTMLButtonElement>(null);
  const fromTemplate = useRef(false);
  function closeEditor() {
    setEditor(null);
    if (fromTemplate.current) {
      setTab(0);
      requestAnimationFrame(() => templateEditButton.current?.focus());
    }
    fromTemplate.current = false;
    void versions().then(setRows).catch(() => setMessage("حدّث الصفحة لعرض آخر إصدار."));
  }
  async function openEditor(row: Version) {
    setBusy(true);
    setMessage("");
    try {
      const { readPolicyDocument } = await import("./policy-document");
      let bytes;
      if (row.filename) bytes = await savedBytes(row);
      else {
        const response = await fetch(word);
        if (!response.ok) throw new Error("template");
        bytes = new Uint8Array(await response.arrayBuffer());
      }
      setEditor({row,doc:readPolicyDocument(bytes)});
      setTab(1);
    } catch { setMessage("تعذر فتح ملف Word. حدّث الصفحة وتحقق من النسخة المحفوظة."); }
    finally { setBusy(false); }
  }
  const approver = role === "admin" || role === "cyber_director";
  const pending = rows.find(row => stage(row) < 3);
  useEffect(() => {
    let live = true;
    (async () => {
      const {user, profile} = await requireProfile(["admin","cyber_director","cybersecurity_team","control_owner"]);
      const data = await versions();
      const directory = profile.role === "control_owner" ? null : await supabase.rpc("cyber_policy_approvers");
      if (live) {
        setViewerId(user.id);
        setApprovers(directory?.data ?? []);
        setDirectoryError(Boolean(directory?.error));
        setRows(data);
        setRole(profile.role);
        setTab(profile.role === "control_owner" ? 3 : 0);
      }
    })().catch(() => { if (live) setMessage("تعذر فتح مركز السياسات. تحقق من صلاحية الدخول ثم حدّث الصفحة."); });
    return () => { live = false; };
  }, []);
  async function act(action: string, row?: Version, file?: File) {
    if (busy) return false;
    setBusy(true);
    setMessage("");
    try {
      if (file && (!/\.(docx|pdf)$/i.test(file.name) || file.size > 3*1024*1024 || !file.size)) {
        setMessage("اختر ملف Word أو PDF بحجم أقصاه 3 ميغابايت."); return false;
      }
      const result = await supabase.rpc("cyber_policy_action", {
        p_action: action, p_version: row?.version ?? 0, p_revision: row?.revision ?? 0,
        p_content: file ? await encode(file) : null, p_filename: file?.name ?? null,
        p_reference: action === "approve" ? reference.trim() : null,
        ...(action === "submit" ? {p_recipient: recipient} : {})
      });
      if (result.error) throw result.error;
      const data = await versions();
      setRows(data);
      const current = data.find(item => item.version === result.data);
      if (current) setTab(stage(current));
      setReference("");
      if (action === "submit") setRecipient("");
      if (action === "submit" && current) setMessage("أُرسلت المسودة للاعتماد إلى " + current.assigned_approver_name + ".");
      else setMessage(action === "publish" ? "نُشرت النسخة السارية." : "حُفظت التغييرات.");
      if (action === "create" && current && editableDraft(current)) await openEditor(current);
      return true;
    } catch {
      setMessage("تعذر إكمال الإجراء. راجع حالة الإصدار والملف ثم أعد المحاولة.");
      try { if (!editor) setRows(await versions()); } catch { /* Preserve the current view. */ }
      return false;
    } finally { setBusy(false); }
  }
  function approvalForm(row: Version) {
    return <form className={styles.routing} onSubmit={event => {
      event.preventDefault();
      if (recipient) void act("submit", row);
    }}>
      <label>المُعتمِد
        <select required value={recipient} disabled={busy || !approvers.length} onChange={event => setRecipient(event.target.value)}>
          <option value="">اختر صاحب صلاحية الاعتماد</option>
          {approvers.map(person => <option key={person.user_id} value={person.user_id}>
            {person.display_name} · {person.role_code === "admin" ? "مدير المنصة" : "مدير الأمن السيبراني"}
          </option>)}
        </select>
      </label>
      <button className={styles.primary} disabled={busy || !recipient}>إرسال للاعتماد</button>
      {!approvers.length && <p role="status">{directoryError ? "تعذر تحميل أسماء المعتمدين. حدّث الصفحة للمحاولة مجددًا." : "لا يوجد حاليًا مستخدم نشط بصلاحية الاعتماد."}</p>}
    </form>;
  }
  return <main className={styles.page} dir="rtl">
    <h1>مركز السياسات</h1>
    {message && <p role="status">{message}</p>}
    {!role && !message && <p>جارٍ تحميل السياسات…</p>}
    {role && <>
      <nav className={styles.tabs} aria-label="أقسام السياسات">{tabs.map((label,index) =>
        (role !== "control_owner" || index === 3) && <button key={label} disabled={busy || Boolean(editor)} aria-current={index === tab ? "page" : undefined}
          onClick={() => {setTab(index); setMessage("");}}>{label}</button>)}</nav>
      <section hidden={tab !== 0} aria-label="قوالب الهيئة">
        {tab === 0 && previewOpen && pending?.status === "draft" && pending.filename && approvalForm(pending)}
        <div className={styles.templateLayout}>
          <div className={styles.templateList}>
            <button type="button" className={styles.templateName} aria-expanded={previewOpen}
              aria-controls="template-preview" onClick={() => setPreviewOpen(true)}>{title}</button>
          </div>
          <section id="template-preview" className={styles.preview} aria-label="معاينة قالب الهيئة">
            {previewOpen ? <>
              <div className={styles.previewHeader}>
                <h2>{title}</h2>
                <div className={styles.actions}>
                  <button className={styles.primary} ref={templateEditButton} disabled={busy} onClick={() => {
                    fromTemplate.current = true;
                    if (!pending) void act("create");
                    else if (editableDraft(pending)) void openEditor(pending);
                    else { fromTemplate.current = false; setTab(stage(pending)); }
                  }}>{pending && !editableDraft(pending) ? "فتح الإصدار قيد العمل" : "تعديل داخل مدار"}</button>
                  <details className={styles.more}><summary>المزيد</summary>
                    <div><a href={word} download>تنزيل قالب Word</a>
                    <a href={pdf} target="_blank" rel="noreferrer">فتح ملف PDF الأصلي</a></div>
                  </details>
                </div>
              </div>
              <PolicyPreview source={pdf} previewSource="/nca/acceptable-use-preview.pdf"/>
            </> : <p className={styles.previewHint}>اختر السياسة لعرض القالب.</p>}
          </section>
        </div>
      </section>
      {editor ? <article className={styles.card}>
        <h2>{title}</h2>
        <DraftEditor doc={editor.doc} name={editor.row.filename ?? title + ".docx"}
          busy={busy} save={file => act("upload",editor.row,file)} close={closeEditor}/>
      </article> : tab !== 0 && <>
        {!rows.some(row => stage(row) === tab) && <p className={styles.card}>{["","لا توجد مسودات. ابدأ من قوالب الهيئة.","لا توجد سياسات بانتظار المراجعة أو النشر.","تظهر هنا النسخة السارية بعد الاعتماد والنشر."][tab]}</p>}
        {rows.filter(row => stage(row) === tab).map(row => <article key={row.version} className={styles.card}>
          <small>{labels[row.status]} · الإصدار {row.version}</small><h2>{title}</h2>
          {row.approval_reference && <p>مرجع الاعتماد · {row.approval_reference} · {row.approved_at?.slice(0,10)}</p>}
          {row.filename && <button onClick={() => download(row).catch(() => setMessage("تعذر تنزيل نسخة السياسة."))}>تنزيل {row.filename}</button>}
          {row.status === "draft" && <>
            {editableDraft(row) && <button className={styles.primary} disabled={busy} onClick={() => {
              fromTemplate.current = false;
              void openEditor(row);
            }}>تعديل داخل مدار</button>}
            <a href={word} download>تنزيل قالب Word</a>
            <label>ملف السياسة (Word أو PDF)
              <input type="file" accept=".docx,.pdf" disabled={busy || Boolean(editor)} onChange={event => {
                const file = event.currentTarget.files?.[0]; event.currentTarget.value="";
                if (file) void act("upload",row,file);
              }}/></label>
            {row.filename && approvalForm(row)}
          </>}
          {row.status === "review" && row.assigned_approver_name && <p>بانتظار اعتماد {row.assigned_approver_name}</p>}
          {row.status === "review" && (!row.assigned_approver_id || (!directoryError && !approvers.some(person => person.user_id === row.assigned_approver_id))) && approvalForm(row)}
          {row.status === "review" && approver && row.assigned_approver_id === viewerId && <>
            <label>مرجع قرار الاعتماد<input value={reference} onChange={e => setReference(e.target.value)} maxLength={200}/></label>
            <div className={styles.actions}><button disabled={busy || !reference.trim()} className={styles.primary} onClick={() => act("approve",row)}>توثيق الاعتماد</button>
            <button disabled={busy} onClick={() => act("return",row)}>إعادة للتعديل</button></div>
          </>}
          {row.status === "approved" && approver && <div className={styles.actions}><button className={styles.primary} disabled={busy} onClick={() => act("publish",row)}>نشر النسخة المعتمدة</button></div>}
        </article>)}
      </>}
    </>}
  </main>;
}
