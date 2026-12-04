"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { PolicyDocument, PolicyLayout } from "./policy-document";
import styles from "./policies.module.css";

export default function DraftEditor({ noun, doc, name, busy, save, close, initialOrganization="", initialAuthor="", readOnly=false }: {
  noun: string; doc: PolicyDocument; name: string; busy: boolean;
  initialOrganization?: string; initialAuthor?: string; readOnly?: boolean;
  save: (file: File, organization:string, author:string) => Promise<boolean>; close: () => void;
}) {
  const [organization,setOrganization]=useState(initialOrganization);
  const [author,setAuthor]=useState(initialAuthor);
  const values = useRef(doc.blocks.map(block => block.text));
  const changed = useRef(new Set<number>());
  const [dirty,setDirty] = useState(false);
  const [error,setError] = useState("");

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload",warn);
    return () => window.removeEventListener("beforeunload",warn);
  }, [dirty]);

  function edit(index: number, text: string) {
    values.current[index] = text;
    if (text === doc.blocks[index].text) changed.current.delete(index);
    else changed.current.add(index);
    setDirty(changed.current.size > 0);
  }
  async function persist() {
    setError("");
    try {
      if (await save(doc.file(values.current,name),organization.trim(),author.trim())) close();
      else setError("لم تُحفظ التعديلات. إذا حُدّث الإصدار من مستخدم آخر، انسخ تعديلاتك ثم افتح أحدث نسخة.");
    } catch { setError("تعذر حفظ الملف. تعديلاتك ما زالت في المحرر."); }
  }
  function renderPart(part: PolicyLayout, key: number): ReactNode {
    if (part.type === "table") return <div key={key} className={styles.tableScroll}><table><tbody>
      {part.rows.map((row,r) => <tr key={r}>{row.map((cell,c) => <td key={c} colSpan={cell.span}>
        {cell.content.map(renderPart)}
      </td>)}</tr>)}
    </tbody></table></div>;
    if (readOnly) return <p key={key} className={styles.paragraph}>{part.indices.map(i=>doc.blocks[i].text).join(" ")}</p>;
    const heading = /^(Heading|Title)/i.test(part.style);
    return <div key={key} className={heading ? styles.sectionTitle : part.style === "PolicyLevel3" ? styles.subheading : styles.paragraph}>
      {part.indices.map(index => <span key={index} role="textbox" aria-multiline="true"
        aria-label={doc.blocks[index].text.slice(0,90) || "خلية فارغة"}
        contentEditable={busy ? false : "plaintext-only"} suppressContentEditableWarning
        onInput={e => {
          const copy=e.currentTarget.cloneNode(true) as HTMLElement;
          copy.querySelectorAll("[data-policy-field]").forEach(n=>n.replaceWith(n.getAttribute("data-policy-field") ?? ""));
          edit(index,copy.textContent ?? "");
        }}>{doc.blocks[index].text.split(/(<اسم الجهة>|<اسم مُعدّ السياسة>)/).map((part,i)=>
          part==="<اسم الجهة>" || part==="<اسم مُعدّ السياسة>"
            ? <mark key={i} data-policy-field={part} contentEditable={false}>{(part==="<اسم الجهة>" ? organization : author) || part}</mark>
            : part)}</span>)}
    </div>;
  }
  return <section className={styles.editor} aria-label={"محرر مسودة " + noun}>
    {!readOnly && <div className={styles.fields}>
      <label>اسم الجهة<input maxLength={160} value={organization} onChange={e=>setOrganization(e.target.value)} /></label>
      <label>اسم مُعدّ {noun}<input maxLength={160} value={author} onChange={e=>setAuthor(e.target.value)} /></label>
      {organization && <small>يظهر «{organization}» في جميع مواضع اسم الجهة بالنسخة المحفوظة.</small>}
    </div>}
    <div className={styles.editBar}>
      {!readOnly && <button type="button" className={styles.primary} disabled={busy} onClick={persist}>حفظ كمسودة</button>}
      <button type="button" disabled={busy} onClick={() => {
        if ((!dirty && organization===initialOrganization && author===initialAuthor) || window.confirm("إغلاق المحرر وتجاهل التعديلات غير المحفوظة؟")) close();
      }}>{readOnly ? "رجوع إلى الإصدار" : "إغلاق المحرر"}</button>
      {dirty && <small role="status">تعديلات غير محفوظة</small>}
    </div>
    {error && <p role="alert">{error}</p>}
    <article className={styles.paper} aria-label={"نص " + noun + " الكامل"} dir="rtl">
      {doc.layout.map(renderPart)}
    </article>
  </section>;
}
