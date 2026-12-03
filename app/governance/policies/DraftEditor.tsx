"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { PolicyDocument, PolicyLayout } from "./policy-document";
import styles from "./policies.module.css";

export default function DraftEditor({ doc, name, busy, save, close }: {
  doc: PolicyDocument; name: string; busy: boolean;
  save: (file: File) => Promise<boolean>; close: () => void;
}) {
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
      if (await save(doc.file(values.current,name))) close();
      else setError("لم تُحفظ التعديلات. إذا حُدّث الإصدار من مستخدم آخر، انسخ تعديلاتك ثم افتح أحدث نسخة.");
    } catch { setError("تعذر حفظ الملف. تعديلاتك ما زالت في المحرر."); }
  }
  function renderPart(part: PolicyLayout, key: number): ReactNode {
    if (part.type === "table") return <div key={key} className={styles.tableScroll}><table><tbody>
      {part.rows.map((row,r) => <tr key={r}>{row.map((cell,c) => <td key={c} colSpan={cell.span}>
        {cell.content.map(renderPart)}
      </td>)}</tr>)}
    </tbody></table></div>;
    const heading = /^(Heading|Title)/i.test(part.style);
    return <div key={key} className={heading ? styles.sectionTitle : part.style === "PolicyLevel3" ? styles.subheading : styles.paragraph}>
      {part.indices.map(index => <span key={index} role="textbox" aria-multiline="true"
        aria-label={doc.blocks[index].text.slice(0,90) || "خلية فارغة"}
        contentEditable={busy ? false : "plaintext-only"} suppressContentEditableWarning
        onInput={e => edit(index,e.currentTarget.innerText)}>{doc.blocks[index].text}</span>)}
    </div>;
  }
  return <section className={styles.editor} aria-label="محرر مسودة السياسة">
    <div className={styles.editBar}>
      <button type="button" className={styles.primary} disabled={busy || !dirty} onClick={persist}>حفظ كمسودة</button>
      <button type="button" disabled={busy} onClick={() => {
        if (!dirty || window.confirm("إغلاق المحرر وتجاهل التعديلات غير المحفوظة؟")) close();
      }}>إغلاق المحرر</button>
      {dirty && <small role="status">تعديلات غير محفوظة</small>}
    </div>
    {error && <p role="alert">{error}</p>}
    <article className={styles.paper} aria-label="نص السياسة الكامل" dir="rtl">
      {doc.layout.map(renderPart)}
    </article>
  </section>;
}
