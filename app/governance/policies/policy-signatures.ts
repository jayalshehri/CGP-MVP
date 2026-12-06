import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

export type PolicySignatures = {
  organization_name: string | null; document_author: string | null;
  prepared_name: string | null; prepared_at: string | null;
  approved_name: string | null; approved_at: string | null;
};
export function signatureDate(value: string | null) {
  return value ? new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", {
    timeZone: "Asia/Riyadh", dateStyle: "medium", timeStyle: "short",
  }).format(new Date(value)) : "";
}
const ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

// Match across Word's formatting runs without replacing surrounding text or field codes.
function replaceField(nodes: Element[], marker: string, value: string) {
  const text = nodes.map(node => node.textContent ?? "").join("");
  for (let pos = text.lastIndexOf(marker); pos >= 0;) {
    let start = 0;
    for (const node of nodes) {
      const part = node.textContent ?? "";
      const end = start + part.length;
      if (end > pos && start < pos + marker.length) {
        node.textContent = part.slice(0,Math.max(0,pos-start)) + (start <= pos ? value : "") +
          part.slice(Math.max(0,pos+marker.length-start));
      }
      start = end;
    }
    if (!pos) break;
    pos = text.lastIndexOf(marker,pos-1);
  }
}

export function displayWord(bytes: Uint8Array, row: PolicySignatures) {
  let expanded = 0;
  const files = unzipSync(bytes,{filter(entry) {
    expanded += entry.originalSize;
    if (expanded > 32*1024*1024) throw new Error("oversized document");
    return true;
  }});
  for (const path of Object.keys(files).filter(p => /^word\/(document|header\d+|footer\d+)\.xml$/.test(p))) {
    const doc = new DOMParser().parseFromString(strFromU8(files[path]),"application/xml");
    if (doc.doctype || doc.getElementsByTagName("parsererror").length) throw new Error("invalid document");
    for (const paragraph of Array.from(doc.getElementsByTagNameNS(ns,"p"))) {
      const nodes = Array.from(paragraph.getElementsByTagNameNS(ns,"t")).filter(n=>n.closest("p")===paragraph);
      if (row.organization_name) replaceField(nodes,"<اسم الجهة>",row.organization_name);
      if (row.document_author) replaceField(nodes,"<اسم مُعدّ السياسة>",row.document_author);
    }
    if (path === "word/document.xml" && (row.prepared_at || row.document_author)) {
      const body = doc.getElementsByTagNameNS(ns,"body")[0];
      const make = (tag: string) => doc.createElementNS(ns,"w:"+tag);
      const paragraph = (value: string) => {
        const p=make("p"), props=make("pPr"), run=make("r"), text=make("t");
        props.append(make("bidi"));text.textContent=value;run.append(text);p.append(props,run);return p;
      };
      const table = Array.from(body.getElementsByTagNameNS(ns,"tbl")).find(t=>{
        const header=t.getElementsByTagNameNS(ns,"tr")[0]?.textContent ?? "";
        return header.includes("الدور") && header.includes("التوقيع");
      });
      const entries = [
        ["إعداد",row.document_author || row.prepared_name || "",row.prepared_name,row.prepared_at],
        ["اعتماد","",row.approved_name,row.approved_at],
      ];
      if (table) {
        // Write only the new workflow rows. Retain any manually completed legacy rows.
        for (const tr of Array.from(table.children).filter(e=>e.localName==="tr").slice(1)) {
          const text=(tr.textContent ?? "").replace(/<[^>]+>|اختر الدور|اضغط هنا لإضافة تاريخ/g,"").trim();
          if (!text) tr.remove();
        }
        const headers = Array.from(table.getElementsByTagNameNS(ns,"tr")[0].getElementsByTagNameNS(ns,"tc"), cell => cell.textContent?.trim());
        for (const [role,author,signer,date] of entries) {
          const tr=make("tr");
          const fields: Record<string, string | null> = { "الدور": role, "الاسم": author || signer,
            "التاريخ": signatureDate(date), "التوقيع": date ? signer : "بانتظار التوقيع" };
          for (const header of headers) {
            const value = fields[header ?? ""];
            const tc=make("tc");tc.append(paragraph(value || "—"));tr.append(tc);
          }
          table.append(tr);
        }
      } else {
        const section=Array.from(body.children).find(e=>e.localName==="sectPr") ?? null;
        body.insertBefore(paragraph("توقيعات الإصدار"),section);
        for (const [role,author,signer,date] of entries)
          body.insertBefore(paragraph([role,author,signer,signatureDate(date)].filter(Boolean).join(" · ")),section);
      }
    }
    files[path]=strToU8(new XMLSerializer().serializeToString(doc));
  }
  return new Uint8Array(zipSync(files));
}
