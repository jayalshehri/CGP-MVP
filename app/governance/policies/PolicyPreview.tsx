"use client";

import { useEffect, useState } from "react";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import { loadPdfDocument, PdfPages } from "@/app/review/file-preview";

export default function PolicyPreview({ source, previewSource }: { source: string; previewSource: string }) {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let task: PDFDocumentLoadingTask | undefined;
    async function open() {
      try {
        task = await loadPdfDocument({ url: previewSource });
        if (!active) { await task.destroy(); return; }
        const result = await task.promise;
        if (active) setDocument(result);
      } catch {
        if (active) setFailed(true);
      }
    }
    void open();
    return () => { active = false; void task?.destroy().catch(() => {}); };
  }, [previewSource]);
  if (failed) return <p role="alert">تعذرت المعاينة. <a href={source} target="_blank" rel="noreferrer">فتح ملف PDF الأصلي</a></p>;
  if (!document) return <p role="status">جارٍ تحميل القالب…</p>;
  return <PdfPages document={document} label="صفحات قالب السياسة"/>;
}
