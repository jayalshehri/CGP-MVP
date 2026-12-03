"use client";

import { useState } from "react";
import type { PolicyDocument } from "./policy-document";
import styles from "./policies.module.css";

export default function DraftEditor({ doc, name, busy, save, close }: {
  doc: PolicyDocument; name: string; busy: boolean;
  save: (file: File) => Promise<boolean>; close: () => void;
}) {
  const [values,setValues] = useState(() => doc.blocks.map(block => block.text));
  const [index,setIndex] = useState(() => Math.max(0,doc.blocks.findIndex(b => b.text.startsWith("الغرض من هذه السياسة"))));
  const [error,setError] = useState("");
  const dirty = values.some((value,i) => doc.blocks[i].text !== value);
  async function persist() {
    setError("");
    try {
      if (await save(doc.file(values,name))) close();
      else setError("لم تُحفظ التعديلات. إذا حُدّث الإصدار من مستخدم آخر، انسخ تعديلاتك ثم افتح أحدث نسخة.");
    } catch { setError("تعذر حفظ الملف. تعديلاتك ما زالت في المحرر."); }
  }
  return <section className={styles.editor} aria-label="محرر مسودة السياسة">
    <label>اختر الفقرة<select value={index} disabled={busy} onChange={e => setIndex(Number(e.target.value))}>
      {doc.blocks.map((block,i) => <option key={i} value={i}>{i+1} · {block.text.slice(0,85)}</option>)}
    </select></label>
    <label>نص الفقرة<textarea dir="auto" rows={5} value={values[index]} disabled={busy} onChange={e => {
      const next = values.slice(); next[index] = e.target.value; setValues(next);
    }}/></label>
    <div className={styles.actions}>
      <button disabled={busy || !dirty} className={styles.primary} onClick={persist}>حفظ المسودة</button>
      <button disabled={busy} onClick={() => { if (!dirty || window.confirm("إغلاق المحرر وتجاهل التعديلات غير المحفوظة؟")) close(); }}>إغلاق المحرر</button>
    </div>
    {error && <p role="alert">{error}</p>}
  </section>;
}
