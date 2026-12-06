import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyAnswers, extractCandidates, missingQuestions, finalOutcome, projectCompletion, scopeDiff } from "../lib/project-security.ts";

const project={name_ar:"منصة توقيع إلكتروني",project_code:"QA-P01",status:"planned"};
test("local extraction does not infer SaaS or a negative from an unspecified hosting",()=>{
  const values={...emptyAnswers(),...extractCandidates("بدأنا اليوم مشروع منصة توقيع إلكتروني",project)};
  assert.equal(values.kind,"esign");
  assert.equal(values.stage,"implementation");
  assert.equal(values.hosting,"unknown");
  assert.equal(values.third_party,"unknown");
  assert.ok(missingQuestions(values).includes("hosting"));
  assert.ok(!missingQuestions({...values,third_party:"no"}).includes("external_documents"));
  assert.equal(extractCandidates("الخدمة SaaS",project).hosting,"saas");
  assert.equal(extractCandidates("الخدمة ليست SaaS",project).hosting,undefined);
});
test("verified status alone raises delivery progress, not pending, scoped exclusions, or exceptions",()=>{
  const item=(state,extra={})=>({security_state:state,security_current:true,...extra});
  assert.deepEqual(projectCompletion([item("to_verify"),item("verified"),item("in_progress",{security_exception:"approved"}),
    item("not_applicable",{security_current:false}),item("verified",{security_current:false})]),
    {total:3,verified:1,pending:1,exceptions:1,percentage:33});
  assert.equal(projectCompletion([item("to_verify")]).percentage,0);
  assert.equal(projectCompletion([]).percentage,null);
});
test("scope diff distinguishes unresolved, preserved, and replaced requirements",()=>{
  const original={id:9,basis:{data_class:"restricted"},references:[],outcome:"applies"};
  const current={cybersecurity_requirements:{security_snapshot:original}};
  assert.match(scopeDiff(original,current),/دون تغيير/);
  assert.match(scopeDiff({...original,basis:{data_class:"secret"}},current),/السابق وأدلته/);
  assert.match(scopeDiff({...original,outcome:"pending"},current),/يبقى البند الحالي/);
  assert.match(scopeDiff({...original,outcome:"not_applicable"},current),/قرارًا مسببًا/);
  assert.equal(finalOutcome({...original,override:{outcome:"reset"}}),"applies");
});

test("DLP uses the project name, scopes vendor and exception questions, and clears hidden answers", async()=>{
  const {questionKeys,questionText,scopedAnswers,describedStage,recordedStage} = await import("../lib/project-security.ts");
  const dlp={name_ar:"DLP — منع تسرب البيانات",project_code:"PF-TEST",status:"planned"};
  const note="بدأ المشروع وهو في مرحلة التنفيذ";
  const answers={...emptyAnswers(),...extractCandidates(note,dlp)};
  assert.equal(answers.kind,"dlp");
  assert.equal(describedStage(note),"implementation");
  assert.equal(recordedStage(dlp.status),"planning");
  assert.equal(questionKeys(answers).includes("hosting"),false);
  assert.ok(questionKeys(answers).every(k=>!questionText(k,answers.kind).includes("توقيع")));
  assert.ok(!questionKeys(answers).includes("dlp_vendor"));
  const scoped=scopedAnswers({...answers,third_party:"yes",dlp_vendor:"metadata",dlp_exceptions:"yes",dlp_expiry:"date"});
  assert.equal(scoped.dlp_vendor,"metadata");
  assert.equal(scoped.dlp_expiry,"date");
  assert.equal(scopedAnswers({...scoped,third_party:"no"}).dlp_vendor,"unknown");
  assert.equal(scopedAnswers({...scoped,dlp_exceptions:"no"}).dlp_expiry,"unknown");
  assert.equal(scopedAnswers({...scoped,kind:"esign"}).dlp_vendor,"unknown");
  assert.equal(extractCandidates("تكامل مع التوقيع الإلكتروني",dlp).kind,"dlp");
  assert.ok(!questionKeys({...answers,kind:"other"}).some(k=>questionText(k,"other").includes("توقيع")));
});

test("regulatory applicability follows confirmed facts and keeps missing scope pending", async()=>{
  const { ruleOutcome, scopedAnswers }=await import("../lib/project-security.ts");
  const vendor={conditions:{technical_work:["yes"],third_party:["yes"],supplier_impact:["yes"]}};
  for(const kind of ["dlp","esign","other"]){
    const answers={...emptyAnswers(),kind,technical_work:"yes",third_party:"yes"};
    assert.equal(ruleOutcome(vendor,answers),"pending");
    assert.equal(ruleOutcome(vendor,{...answers,supplier_impact:"yes"}),"applies");
    assert.equal(ruleOutcome(vendor,{...answers,third_party:"no"}),"not_applicable");
    assert.equal(scopedAnswers({...answers,supplier_impact:"yes",technical_work:"no"}).supplier_impact,"unknown");
  }
  const old={id:100,basis:{},references:[],outcome:"applies",declaration:{status:"documented"}};
  const current={cybersecurity_requirements:{security_snapshot:old}};
  assert.match(scopeDiff({...old,declaration:{status:"gap"}},current),/نسخة جديدة/);
});
