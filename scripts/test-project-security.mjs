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
