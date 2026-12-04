import { readPolicyDocument } from "../policies/policy-document";
export async function documentLines(bytes: Uint8Array, filename: string) {
  if (/\.docx$/i.test(filename)) {
    return readPolicyDocument(bytes).blocks.map(b=>b.text.trim()).filter(Boolean);
  }
  if (!/\.pdf$/i.test(filename)) throw new Error("صيغة الملف غير مدعومة.");
  const pdf=await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdf.GlobalWorkerOptions.workerSrc=new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs",import.meta.url).toString();
  const loading=pdf.getDocument({data:bytes,useSystemFonts:true,disableFontFace:true});
  const doc=await loading.promise;
  try {
    const lines:string[]=[];
    for(let n=1;n<=doc.numPages;n++){
      const page=await doc.getPage(n);
      const content=await page.getTextContent();
      let line="";
      const start=lines.length;
      for(const item of content.items) if("str" in item){
        line += item.str+" ";
        if(item.hasEOL && line.trim()){lines.push(line.trim());line="";}
      }
      if(line.trim()) lines.push(line.trim());
      if(lines.length===start) throw new Error("تحتوي الوثيقة على صفحة بلا نص قابل للفحص. استخدم نسخة نصية معتمدة.");
    }
    return lines;
  } finally {await loading.destroy();}
}
