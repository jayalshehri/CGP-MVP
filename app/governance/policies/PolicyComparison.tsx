"use client";

import { diffArrays } from "diff";
import { readPolicyDocument } from "./policy-document";
import styles from "./policies.module.css";

export function compareDocuments(before: Uint8Array, after: Uint8Array) {
  function lines(bytes: Uint8Array) {
    return readPolicyDocument(bytes).blocks.flatMap(block => block.text.split("\n")).filter(line => line.trim());
  }
  const changes = diffArrays(lines(before), lines(after), { timeout: 1500 });
  if (!changes) throw new Error("comparison too large");
  return changes.filter(change => change.added || change.removed);
}
export type Comparison = {
  heading: string; baseline: string; version: number; changes: ReturnType<typeof compareDocuments>;
};

export default function PolicyComparison({ comparison, close }: { comparison: Comparison; close: () => void }) {
  return <section className={styles.card} aria-label="مقارنة الإصدارات">
    <h2>{comparison.heading}</h2>
    <p>{comparison.baseline} ← الإصدار {comparison.version}</p>
    {comparison.changes.length === 0 && <p>لا توجد تغييرات في النص المقارن.</p>}
    {comparison.changes.map((change, index) => <section key={index} className={change.added ? styles.additions : styles.deletions}>
      <strong>{change.added ? "أُضيف" : "حُذف"}</strong>
      {change.value.map((line, n) => <p key={n}>{line}</p>)}
    </section>)}
    <button onClick={close}>إغلاق المقارنة</button>
  </section>;
}
