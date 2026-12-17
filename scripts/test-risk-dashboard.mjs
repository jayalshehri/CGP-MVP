import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import ts from "typescript";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
const require=createRequire(import.meta.url);
function load(name){
  if(name.endsWith(".css"))return new Proxy({}, {get:(_,key)=>String(key)});
  if(!name.startsWith("app/")&&!name.startsWith("lib/"))return require(name);
  const file=fs.existsSync(name+".ts")?name+".ts":name+".tsx";
  const out={};
  const code=ts.transpileModule(fs.readFileSync(file,"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
  Function("require","exports",code)(id=>load(id.startsWith(".")?path.join(path.dirname(file),id):id.replace(/^@\//,"")),out);
  return out;
}
const {currentStage,readyToAccept,matchesDashboard:m,decisionReasons,outsideAppetite,default:Dashboard}=load("app/risks/Dashboard");
const day="2026-12-15",n="nfcrm_1_2025",l="legacy_nca_workbook";
const appetite={id:1,max_score:7,approval_reference:"QA only",approved_on:day};
const base={id:1,risk_title:"Risk A",risk_description:"desc",risk_code:"X",risk_status:"open",risk_method:n,inherent_score:20,inherent_likelihood:4,inherent_impact:5,residual_score:16,residual_likelihood:4,residual_impact:4,action_due_date:"2026-12-10",current_assessed_at:"2026-11-01",residual_verified_at:"2026-11-02",treatment_type:"accept",treatment_description:"plan",treatment_owner:"Owner",responsible_department:"IT"};
const stale={...base,id:2,residual_verified_at:"2026-10-05"},legacy={...base,id:3,risk_method:l,current_assessed_at:null,residual_verified_at:null},closed={...base,id:4,risk_status:"closed"},accepted={...base,id:5,risk_status:"accepted",decision_review_date:day},test={...base,id:6,is_test:true};
assert(m(base,"high",day)&&m(base,"late",day)&&readyToAccept(base));
assert(outsideAppetite(base,appetite)&&!outsideAppetite(base,null)&&!outsideAppetite(legacy,appetite));
assert(m(base,"outside",day,appetite)&&m(base,"department:IT",day));
assert(!m(stale,"high",day)&&m(stale,"awaiting",day)&&m(stale,"latest-high",day)&&!readyToAccept(stale));
assert.equal(currentStage({...base,current_assessed_at:null,residual_verified_at:null},"residual"),null);
assert(decisionReasons({...stale,action_due_date:null,treatment_owner:null},day,appetite).some(x=>x.includes("كامنة مرتفعة")));
assert(!m(closed,"late",day)&&!m(closed,"high",day)&&!readyToAccept(closed));
assert(m(accepted,"review",day)&&!m(accepted,"acceptance",day));
assert(m(stale,"pending:"+n+":residual",day));assert(!m(legacy,"cell:"+n+":residual:4:4",day));assert(!m(legacy,"cell:"+l+":residual:4:4",day));
assert.equal(currentStage(legacy,"residual").score,16);assert(m(legacy,"legacy",day)&&m(legacy,"awaiting",day)&&!m(legacy,"high",day)&&!m(legacy,"latest-high",day));
assert(m(test,"tests",day)&&!m(test,"active",day)&&!m(test,"high",day)&&!m(test,"late",day)&&!readyToAccept(test)&&!decisionReasons(test,day,appetite).length);
function html(rows,accept=false){return renderToStaticMarkup(React.createElement(Dashboard,{rows,selected:"",day,manage:accept,accept,select(){},open(){},recordAcceptance(){},appetite,trend:[{month:"2026-11",active:null,latest_high:null,pending:null,residual_high:null},{month:"2026-12",active:1,latest_high:1,pending:0,residual_high:1}]}))}
for(const rows of [[],[legacy],[base,stale,legacy,closed,accepted,test]]){const s=html(rows);assert.equal(s.match(/aria-label="احتمالية/g).length,25);assert(s.includes("مخاطر تحتاج متابعة القرار"));assert(s.includes("اكتمال التقييم المتبقي"));assert(s.includes("NFCRM-1:2025"));assert(!s.includes("<select"))}
assert(html([base],true).includes("مخاطر تحتاج قراري"));assert(html([]).includes("لا توجد حالات مستحقة"));assert(html([test]).includes("سجلات اختبارية مستبعدة"));assert(html([legacy]).includes("تحتاج إعادة تقييم"));
console.log("PASS risk command centre: score validity, coverage, tests, appetite, decisions, departments, trend and 25-cell rendering");
assert(html([test]).includes("لا توجد مخاطر فعلية نشطة"));
assert(m({...base,next_review_date:day},"periodic-review",day));
assert(m({...base,assessment_trigger:"technical_project",source_project_id:null},"source-missing",day));
assert(!m({...base,assessment_trigger:"technical_project",source_project_id:42},"source-missing",day));
assert(m({...base,decision_requested_at:"2026-12-15T01:00:00Z"},"decision-pending",day));
assert(!m({...test,next_review_date:day},"periodic-review",day));
console.log("PASS governance: review, linked-source completeness, decision request, test isolation and empty actual data");

const sampleService={id:77,name:"Actual service provider",service:"Actual service",is_test:false,service_stage:"pre_contract",history:[]};
const fakeService={...sampleService,id:78,name:"Test provider excluded",is_test:true};
const endedService={...sampleService,id:79,name:"Ended provider excluded",service_stage:"ended"};
const merged=renderToStaticMarkup(React.createElement(Dashboard,{rows:[{...base,assessment_trigger:"third_party",source_service_id:77},test],selected:"",day,manage:true,accept:true,select(){},open(){},recordAcceptance(){},appetite,external:{state:"ready",services:[sampleService,fakeService,endedService]}}));
assert.equal((merged.match(/aria-label="احتمالية/g)||[]).length,25);
assert(merged.includes("مؤشرات الأطراف الخارجية"));
assert(merged.includes("مخاطر الأطراف الخارجية النشطة المسجلة"));
assert(merged.includes("سيناريوهات تقييم غير مرتبطة بالسجل"));
assert(merged.includes("الخريطة تعرض المخاطر المقيّدة في السجل الموحد فقط"));
assert(!merged.includes("Test provider excluded")&&!merged.includes("Ended provider excluded"));
console.log("PASS unified risk workspace: exactly one matrix, external indicators, excluded test and ended services");


const {shift,annual,dueReview}=load("lib/risk-cycle");
assert.equal(shift("2028-01-31",1),"2028-02-29");
assert.equal(shift("2028-02-29",12),"2029-02-28");
const sensitive={...base,sensitive_system:true,reviewed_on:"2026-11-15",assessment_date:"2025-12-15",next_review_date:"2027-09-10"};
assert.equal(dueReview(sensitive,day),day);
assert.equal(annual(sensitive,day),true);
assert.equal(m(sensitive,"sensitive",day),true);
assert.equal(m({...sensitive,is_test:true},"sensitive",day),false);
assert.equal(m({...sensitive,risk_status:"closed"},"sensitive",day),false);
assert.equal(m({...sensitive,reviewed_on:day},"periodic-review",day),true);
for(let i=1;i<=5;i++)for(let j=1;j<=5;j++){
 const r={...base,residual_likelihood:i,residual_impact:j,residual_score:i*j};
 assert.equal(currentStage(r,"residual").score,i*j);
 for(const max_score of [2,7,14,19,25])assert.equal(outsideAppetite(r,{...appetite,max_score}),i*j>max_score);
}
console.log("PASS monthly, annual, scope, 25 scores and 125 appetite comparisons");
