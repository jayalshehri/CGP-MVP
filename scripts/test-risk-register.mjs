import { registerHooks } from "node:module";
import assert from "node:assert/strict";
import test from "node:test";
import { unzipSync, strFromU8 } from "fflate";
const hooks=registerHooks({resolve(spec,context,next){
  if(spec.startsWith("./")&&!/\.[cm]?[jt]sx?$/.test(spec)&&context.parentURL?.includes("/lib/"))
    return next(spec+".ts",context);
  return next(spec,context);
}});
const {riskStage,registerRiskLevel,riskExportValues}=await import("../lib/risk-register.ts");
const {riskRegisterWorkbook}=await import("../lib/risk-register-export.ts");
hooks.deregister();
const base={
  id:9,risk_code:"QA-RISK-9",risk_method:"nfcrm_1_2025",risk_owner:"مالك اختبار",risk_scope:"it_assets",risk_description:"=1+1",
  identification_date:"2026-01-02",assessment_date:"2026-01-03",risk_cause:"سبب",threat:"تهديد",
  risk_analysis:"عاقبة",inherent_likelihood:4,inherent_impact:5,inherent_score:20,
  current_likelihood:4,current_impact:4,current_assessed_at:"2026-01-04T04:00:00Z",
  target_likelihood:1,target_impact:2,
  residual_score:12,residual_likelihood:3,residual_impact:4,residual_verified_at:"2026-01-09T04:00:00Z",
  treatment_type:"mitigate",treatment_description:"خطة",treatment_owner:"المنفذ",action_due_date:"2026-01-08",
  residual_risk_description:"المتبقي",next_steps:"متابعة",last_assessment_date:"2026-01-09",
};
test("canonical score agrees across modern and legacy exports while retaining methodology",()=>{
  assert.equal(registerRiskLevel(base).level,"متوسط");
  assert.equal(riskExportValues(base)[20],"متوسط");
  assert.equal(riskExportValues(base).length,24);
  const older={...base,risk_method:"legacy_nca_workbook"};
  assert.equal(registerRiskLevel(older).level,"مرتفع");
  assert.equal(riskExportValues(older)[20],"مرتفع");
  assert.equal(riskStage(base,"inherent").level,"كارثي");
});
test("an outdated residual falls back to inherent and archived ratings do not appear in the workbook",()=>{
  const planOnly={...base,target_likelihood:1,target_impact:1};
  assert.equal(registerRiskLevel(planOnly).score,12);
  const recent={...planOnly,current_assessed_at:"2026-01-10T04:00:00Z"};
  assert.equal(registerRiskLevel(recent).score,20);
  assert.match(riskExportValues(recent)[23],/الكامن/);
  assert.doesNotMatch(riskExportValues(recent)[23],/الحالي|المستهدف/);
  assert.equal(riskExportValues(recent)[20],"متوسط");
});
test("export has Arabic RTL workbook, no external formula links, dates are date-typed",()=>{
  const files=unzipSync(riskRegisterWorkbook([base],"نتائج البحث والتصفية","2026-01-10"));
  const strings=Object.fromEntries(Object.entries(files).map(([key,v])=>[key,strFromU8(v)]));
  const risk=strings["xl/worksheets/sheet1.xml"];
  assert.match(risk,/<c r="D2" s="2"><v>\d+<\/v><\/c>/);
  assert.match(risk,/rightToLeft="1"/);
  assert.match(risk,/autoFilter ref="A1:X2"/);
  assert.match(risk,/=1\+1/);
  assert.doesNotMatch(risk,/<f[> ]/);
  assert.match(strings["xl/worksheets/sheet2.xml"],/نتائج البحث والتصفية/);
  assert.match(strings["xl/worksheets/sheet3.xml"],/المستوى المعتمد/);
  assert.ok(Object.keys(strings).every(name=>!name.includes("externalLink")));
});
