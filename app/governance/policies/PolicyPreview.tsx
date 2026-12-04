"use client";

import { useEffect, useState } from "react";
import styles from "./policies.module.css";

export default function PolicyPreview({ source, title }: { source: string; title: string }) {
  const [html, setHtml] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function open() {
      const [response, { renderAsync }] = await Promise.all([
        fetch(source, { signal: controller.signal }), import("docx-preview")
      ]);
      if (!response.ok) throw new Error("template unavailable");
      const body = document.createElement("div");
      const sheets = document.createElement("div");
      await renderAsync(await response.blob(), body, sheets, {
        useBase64URL: true, renderAltChunks: false, ignoreWidth: true, inWrapper: false
      });
      // The sandboxed preview has its own document and does not inherit Madar’s direction.
      for (const paragraph of body.querySelectorAll("p")) {
        const text = paragraph.textContent ?? "";
        if (/\p{Script=Arabic}/u.test(text)) paragraph.dir = "rtl";
        else if (/\p{Script=Latin}/u.test(text)) paragraph.dir = "ltr";
      }
      // Some Arabic source files store the signing columns from left to right.
      for (const table of body.querySelectorAll("table")) {
        if (table.rows[0]?.cells[0]?.textContent?.trim() === "التوقيع") table.dir = "ltr";
      }
      // Word text boxes can set the alignment on an enclosing SVG rather than the paragraph.
      for (const element of body.querySelectorAll<HTMLElement | SVGElement>("[style]")) {
        if (element.style.textAlign === "left") element.style.textAlign = "start";
      }
      if (!controller.signal.aborted) setHtml(
        '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:">' +
        sheets.innerHTML + '<style>body{margin:0;background:#f4f7f6}.docx p[dir=rtl]{direction:rtl}.docx p[dir=ltr]{direction:ltr}section.docx{box-sizing:border-box;width:100%;max-width:100%;overflow:hidden;margin-bottom:12px;background:white} @media(max-width:700px){section.docx{padding-inline:5% !important}}</style></head><body>' +
        body.innerHTML + '</body></html>'
      );
    }
    void open().catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [source]);
  if (failed) return <p role="alert">تعذرت معاينة القالب. <a href={source} download>تنزيل Word</a></p>;
  return html ? <iframe sandbox="" className={styles.wordPreview} srcDoc={html} title={title}/> : <p role="status">جارٍ فتح قالب Word…</p>;
}
