import { strToU8, zipSync } from "fflate";
import { riskHeaders } from "./register-exports";
import { LEGACY_RISK, NFCRM_RISK } from "./register-methods";
import { riskExportValues, riskMethodLabel, riskStage, registerRiskLevel, type RiskExportRow } from "./risk-register";

type Cell=string|number|null|undefined;
type Sheet={name:string;rows:Cell[][];dateColumns?:number[];widths:number[];filter?:boolean};
const main="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const packageRel="http://schemas.openxmlformats.org/package/2006/relationships";
const contentType="application/vnd.openxmlformats-officedocument.spreadsheetml.";
const esc=(s:string)=>s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,"")
 .replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"})[c]!);
const xml=(s:string)=>strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+s);
const column=(i:number)=>String.fromCharCode(65+i);
function sheet(s:Sheet){
 const cells=s.rows.map((row,i)=>`<row r="${i+1}">${row.map((value,j)=>{
   const id=column(j)+(i+1);
   if(i>0&&s.dateColumns?.includes(j)&&typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value)){
     const serial=Date.parse(value+"T00:00:00Z")/86400000+25569;
     if(Number.isFinite(serial))return `<c r="${id}" s="2"><v>${serial}</v></c>`;
   }
   if(typeof value==="number"&&Number.isFinite(value))return `<c r="${id}"><v>${value}</v></c>`;
   return `<c r="${id}" t="inlineStr" s="${i===0?1:0}"><is><t xml:space="preserve">${esc(String(value??""))}</t></is></c>`;
 }).join("")}</row>`).join("");
 return xml(`<worksheet xmlns="${main}"><sheetViews><sheetView rightToLeft="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols>${s.widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${cells}</sheetData>${s.filter?`<autoFilter ref="A1:${column(s.widths.length-1)}${s.rows.length}"/>`:""}</worksheet>`);
}
type ExportAction={risk_id:number;description:string;owner:string;due_on:string;state:string;evidence_reference:string|null;review_note:string|null;verified_at:string|null};
export function riskRegisterWorkbook(risks:RiskExportRow[],scope:string,today:string,actions:ExportAction[]=[]){
 const levels=["منخفض جدًا","منخفض","متوسط","مرتفع","كارثي","حرج"];
 const summary:Cell[][]=[["البند","القيمة","التفاصيل"],["نطاق التصدير",scope],["تاريخ التصدير",today],["إجمالي السجلات",risks.length],
  ["طريقة الاحتساب","الاحتمالية × الأثر","يعرض السجل الخطر الكامن، ثم المعالجة ومسؤولها، ثم الخطر المتبقي."],
  ["NFCRM‑1:2025","1–2 / 3–7 / 8–14 / 15–19 / 20–25","منخفض جدًا / منخفض / متوسط / مرتفع / كارثي"],
  ["قالب الهيئة السابق","1–3 / 4–6 / 7–10 / 11–16 / 17–25","منخفض جدًا / منخفض / متوسط / مرتفع / حرج"],
  ["مرجع الإطار","https://nca.gov.sa/ar/regulatory-documents/frameworks-and-standard-list/nfcrm/"],
  ["المنهجية","مستوى الخطر المعتمد","عدد السجلات"]];
 for(const method of [NFCRM_RISK,LEGACY_RISK]){
   const selected=risks.filter(r=>r.risk_method===method);
   for(const level of [...levels,"غير مقيّم"]){
     const count=selected.filter(r=>registerRiskLevel(r).level===level).length;
     if(count)summary.push([riskMethodLabel(method),level,count]);
   }
 }
 const axes=["المنهجية","المرحلة","الاحتمالية / الأثر",1,2,3,4,5];
 const matrix:Cell[][]=[axes];
 for (const method of [NFCRM_RISK,LEGACY_RISK]){
   const included=risks.filter(r=>r.risk_method===method&&(!("risk_status" in r)||r.risk_status!=="closed"));
   for(const stage of ["inherent","residual","latest"] as const){
     const counts=new Map<number,number>();
     for(const r of included){
       const s=stage==="latest"?registerRiskLevel(r):riskStage(r,stage);if(s.likelihood==null||s.impact==null)continue;
       const k=s.likelihood*10+s.impact;counts.set(k,(counts.get(k)??0)+1);
     }
     for(const likelihood of [5,4,3,2,1])matrix.push([riskMethodLabel(method),stage==="inherent"?"الكامن":stage==="residual"?"المتبقي":"المستوى المعتمد",likelihood,...[1,2,3,4,5].map(i=>counts.get(likelihood*10+i)??0)]);
   }
 }
 const sheets:Sheet[]=[
  {name:"سجل المخاطر", rows:[riskHeaders,...risks.map(riskExportValues)],dateColumns:[3,8,16,22],filter:true,
   widths:[20,24,26,22,38,32,28,40,24,15,15,21,34,26,40,23,22,41,16,16,23,37,22,58]},
  {name:"ملخص المخاطر",rows:summary,widths:[24,76,68]},
  {name:"مصفوفة المخاطر",rows:matrix,widths:[25,19,22,11,11,11,11,11]},
 ];
 const actionCodes=new Map(risks.filter(r=>"id" in r).map(r=>[Number((r as RiskExportRow&{id:number}).id),r.risk_code]));
 const matched=actions.filter(a=>actionCodes.has(a.risk_id));
 if(matched.length)sheets.push({name:"إجراءات المعالجة",rows:[["رمز الخطر","الإجراء","المسؤول","الموعد","الحالة","مرجع الدليل","نتيجة التحقق","تاريخ التحقق"],...matched.map(a=>[actionCodes.get(a.risk_id),a.description,a.owner,a.due_on,({planned:"مخطط",in_progress:"قيد التنفيذ",submitted:"بانتظار التحقق",verified:"تم التحقق"} as Record<string,string>)[a.state]??a.state,a.evidence_reference,a.review_note,a.verified_at?.slice(0,10)])],dateColumns:[3,7],widths:[22,46,24,18,22,32,40,18],filter:true});
 const paths:Record<string,Uint8Array>={
  "[Content_Types].xml":xml(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${contentType}sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${contentType}styles+xml"/>${sheets.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="${contentType}worksheet+xml"/>`).join("")}</Types>`),
  "_rels/.rels":xml(`<Relationships xmlns="${packageRel}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
  "xl/workbook.xml":xml(`<workbook xmlns="${main}" xmlns:r="${rel}"><bookViews><workbookView/></bookViews><sheets>${sheets.map((s,i)=>`<sheet name="${esc(s.name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join("")}</sheets></workbook>`),
  "xl/_rels/workbook.xml.rels":xml(`<Relationships xmlns="${packageRel}">${sheets.map((_,i)=>`<Relationship Id="rId${i+1}" Type="${rel}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join("")}<Relationship Id="rIdStyles" Type="${rel}/styles" Target="styles.xml"/></Relationships>`),
  "xl/styles.xml":xml(`<styleSheet xmlns="${main}"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF106C63"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf fontId="0" fillId="0" borderId="0" numFmtId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf><xf fontId="1" fillId="2" borderId="0" numFmtId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment wrapText="1"/></xf><xf fontId="0" fillId="0" borderId="0" numFmtId="164" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`),
 };
 sheets.forEach((s,i)=>{paths[`xl/worksheets/sheet${i+1}.xml`]=sheet(s);});
 return zipSync(paths);
}
export function downloadRiskRegister(filename:string,risks:RiskExportRow[],scope:string,today:string,actions:ExportAction[]=[]){
 const url=URL.createObjectURL(new Blob([new Uint8Array(riskRegisterWorkbook(risks,scope,today,actions))],
  {type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
 const link=document.createElement("a");link.href=url;link.download=filename;document.body.append(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}

