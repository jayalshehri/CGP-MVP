import { strToU8, Zip, ZipPassThrough, zipSync } from "fflate";

export type ExportControl = { id: number; code: string; title: string };
export type ExportItem = {
  controlId: number; code: string; evidenceId: number; linkId: number | null;
  name: string; version: number | null; coverageStart: string | null; coverageEnd: string | null;
  reviewedAt: string | null; decision: string | null; bytes: number | null; source: string;
};
export type Snapshot = {
  framework: string; from: string; to: string; mode: "audit" | "internal";
  items: ExportItem[]; missing: ExportControl[]; controls: ExportControl[];
  excluded: { code: string; name: string; reason: string }[];
};
export const reasons: Record<string,string> = {
  restricted: "مقيّد للمشاركة", unclassified: "المشاركة غير مصنّفة",
  old: "إصدار سابق", not_accepted: "غير مقبول لهذا الضابط",
  undocumented: "فترة التغطية غير موثقة", outside: "خارج الفترة",
  expired: "انتهت صلاحية الدليل ضمن الفترة", file_unavailable: "لا يتوفر ملف قابل للتصدير"
};
const decisions: Record<string,string> = {
  accepted:"مقبول", rejected:"مرفوض", changes_requested:"يحتاج استكمالًا",
  under_review:"قيد المراجعة", pending_review:"بانتظار المراجعة",
};
const clean = (v: string, fallback: string) => {
  const s = v.normalize("NFC").replace(/[/\\:*?"<>|\u0000-\u001f\u007f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "_")
    .trim().replace(/^\.+|[. ]+$/g, "");
  const short = Array.from(s).slice(0, 64).join("").replace(/[. ]+$/g,"");
  return !short ? fallback : /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(short) ? "_" + short : short;
};
export function entries(s: Snapshot) {
  const used = new Set<string>();
  return s.items.map(item => {
    const dot = item.name.lastIndexOf(".");
    const extension = dot > 0 && /^[a-z0-9]{1,8}$/i.test(item.name.slice(dot + 1)) ? item.name.slice(dot) : "";
    const base = clean(extension ? item.name.slice(0, dot) : item.name, "evidence-" + item.evidenceId);
    const code = clean(item.code,"control-" + item.controlId);
    const folder = clean(s.framework,"ECC") + "/" + code + "/";
    let path = folder + base + extension;
    let i = 0;
    while (used.has(path.toLowerCase())) {
      i++;
      path = folder + base + "-v" + (item.version || 1) + "-" + item.evidenceId + (i === 1 ? "" : "-" + i) + extension;
    }
    used.add(path.toLowerCase());
    return { ...item, path };
  });
}

const esc = (value: unknown) => String(value ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
  .replace(/[&<>"']/g, v => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&apos;" })[v]!);
const hdr = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const ss = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pkg = "http://schemas.openxmlformats.org/package/2006/relationships";
const riyadh = new Intl.DateTimeFormat("en-CA",{calendar:"gregory",timeZone:"Asia/Riyadh",dateStyle:"short"});
const date = (v: string | null) => v && !Number.isNaN(Date.parse(v)) ? riyadh.format(new Date(v)) : "";

function sheet(rows: unknown[][], widths: number[]) {
  return hdr+'<worksheet xmlns="'+ss+'"><sheetViews><sheetView workbookViewId="0" rightToLeft="1"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols>'+
    widths.map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join("")+'</cols><sheetData>'+
    rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((cell,k)=>'<c r="'+String.fromCharCode(65+k)+(i+1)+'" s="'+(i===0?1:0)+'" t="inlineStr"><is><t xml:space="preserve">'+esc(cell)+'</t></is></c>').join("")+'</row>').join("")+
    '</sheetData><autoFilter ref="A1:'+String.fromCharCode(64+widths.length)+rows.length+'"/></worksheet>';
}

export function indexWorkbook(s: Snapshot, items: ReturnType<typeof entries>) {
  const rows: unknown[][]=[["رقم الضابط","الدليل","الإصدار","الحالة لهذا الضابط","بداية التغطية","نهاية التغطية","تاريخ القبول","مسار الملف في الحزمة"]];
  for (const x of items) rows.push([x.code,x.name,x.version,decisions[x.decision??""]??"غير محدد",x.coverageStart,x.coverageEnd,x.decision==="accepted"?date(x.reviewedAt):"",x.path]);
  const summary: unknown[][]=[["البند","القيمة","التفاصيل"],["الإطار",s.framework],
    ["النوع",s.mode==="audit"?"حزمة أدلة التدقيق":"تصدير داخلي — ليس للتسليم الخارجي"],
    ["من",s.from],["إلى",s.to],["الملفات داخل الحزمة",items.length],["ضوابط في النطاق",s.controls.length],
    ["بلا دليل مقبول مؤهل",s.missing.length],
    ...s.controls.map(c=>[s.missing.some(x=>x.id===c.id)?"لا يوجد دليل مقبول مؤهل":"يوجد دليل مقبول مؤهل",c.code,c.title])];
  // Internal filenames of excluded/restricted items never leave CGP in an audit package.
  const counts = new Map<string,{code:string;reason:string;count:number}>();
  for(const x of s.excluded) {
    const key=JSON.stringify([x.code,x.reason]);
    const prior=counts.get(key);
    counts.set(key,{code:x.code,reason:x.reason,count:(prior?.count??0)+1});
  }
  for(const x of counts.values()) summary.push(["استبعاد",x.code,(reasons[x.reason]??"غير مؤهل")+" · "+x.count]);
  const parts: Record<string,string> = {
    "[Content_Types].xml":hdr+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    "_rels/.rels":hdr+'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    "xl/workbook.xml":hdr+'<workbook xmlns="'+ss+'" xmlns:r="'+rel+'"><bookViews><workbookView/></bookViews><sheets><sheet name="فهرس الأدلة" sheetId="1" r:id="rId1"/><sheet name="ملخص التدقيق" sheetId="2" r:id="rId2"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels":hdr+'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="'+rel+'/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>',
    "xl/styles.xml":hdr+'<styleSheet xmlns="'+ss+'"><fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF086B62"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFill="1" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    "xl/worksheets/sheet1.xml":sheet(rows,[16,39,10,18,17,17,17,70]),
    "xl/worksheets/sheet2.xml":sheet(summary,[27,28,60]),
  };
  return zipSync(Object.fromEntries(Object.entries(parts).map(([path,value])=>[path,strToU8(value)])));
}

export class SourceUnavailable extends Error {
  constructor(public readonly code: string, public readonly fileName: string) { super("SOURCE_UNAVAILABLE"); }
}

/** Store already-compressed PDFs/images as-is. Stream bounded chunks with backpressure. */
export function archiveStream(s: Snapshot, source:(item: ExportItem)=>Promise<ReadableStream<Uint8Array>>) {
  const items=entries(s);
  // Protect ZIP32 limits and avoid promising an empty/malformed archive for unknown legacy files.
  const zipMax=0xf0000000;
  let size=0;
  let index=0;
  let zip:Zip;
  let entry:ZipPassThrough | null=null;
  let reader:ReadableStreamDefaultReader<Uint8Array> | null=null;
  let currentSize=0;
  return new ReadableStream<Uint8Array>({
    start(controller){
      zip=new Zip((err,bytes,final)=>{
        if(err) { controller.error(err); return; }
        if(bytes.length) { size+=bytes.length; if(size>zipMax) throw Error("SIZE_LIMIT"); controller.enqueue(bytes); }
        if(final) controller.close();
      });
      const xlsx=new ZipPassThrough("فهرس وملخص التدقيق.xlsx");
      zip.add(xlsx);
      xlsx.push(indexWorkbook(s,items),true);
    },
    async pull(controller){
      const item=items[index];
      try{
        if(!item){zip.end();return;}
        if(!reader){
          reader=(await source(item)).getReader();
          entry=new ZipPassThrough(item.path);
          zip.add(entry);
          currentSize=0;
        }
        const part=await reader.read();
        if(part.done){
          if(!currentSize || (item.bytes!=null && item.bytes!==currentSize)) throw new SourceUnavailable(item.code,item.name);
          entry!.push(new Uint8Array(),true);
          reader.releaseLock();
          reader=null;
          entry=null;
          index++;
        }else{currentSize+=part.value.length;entry!.push(part.value,false);}
      }catch(error){
        if(reader) await reader.cancel().catch(()=>{});
        zip.terminate();
        controller.error(error instanceof SourceUnavailable || (error instanceof Error && error.message==="SIZE_LIMIT")
          ? error : new SourceUnavailable(item?.code??"",item?.name??""));
      }
    },
    async cancel(){if(reader)await reader.cancel().catch(()=>{});zip.terminate();}
  },{highWaterMark:1});
}
