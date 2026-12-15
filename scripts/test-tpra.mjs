import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";

const path = new URL("../lib/tpra.ts", import.meta.url);
const source = await readFile(path,"utf8");
const helper = new URL("./third-party-assessment.ts",path).href;
const {requirements,evidenceMatches,pendingRequirements,signingTrace} = await import(
  "data:text/javascript,"+encodeURIComponent(stripTypeScriptTypes(source.replace('"./third-party-assessment"', JSON.stringify(helper))))
);
const normal={kind:"standard",access:"none",data:false,service_impact:false,sensitive:false,cloud:false,subcontractors:false,remote_soc:false};
const scope={...normal,kind:"managed",sensitive:true,cloud:true,remote_soc:true};
const contract={contract_number:"A",contract_reference:"PR-1",contract_signed_on:"2026-11-29",contract_document_ref:"SIGNED-1",service_stage:"active"};
const cycle={scope,rule_version:"cgp_tprm_v2",review_trigger:"initial",trigger_reference:null,decision:"approved",decided_at:"2026-11-28T10:00:00Z",
  service_snapshot:{contract_reference:"PR-1",contract_number:null},verified_likelihood:null};
test("apply ECC to a basic service and add applicable cloud and CSCC checks only",()=>{
  assert.deepEqual(requirements(normal).map(x=>x.key),["contract_requirements"]);
  assert.deepEqual(requirements(scope,true).map(x=>x.key),["contract_requirements","confidentiality","secure_deletion","incident_response","policy","risk_controls","local_soc","vetting","national_provider","cloud_requirements","cloud_data","cloud_isolation","cloud_review","sensitive_hosting","residual"]);
});
test("only independently accepted evidence bound to the current scope qualifies",()=>{
  const a={...cycle,scope:normal};
  const e={check_key:"contract_requirements",state:"accepted",verification_context:{
    scope:Object.fromEntries(Object.entries(normal).reverse()),contract:"A",reference:"PR-1",
    contract_document:"SIGNED-1",trigger:"initial",trigger_reference:null,
  }};
  assert.equal(evidenceMatches(e,a,contract),true);
  assert.equal(pendingRequirements(a,contract,[e]),0);
  assert.equal(pendingRequirements(a,contract,[{...e,state:"pending"}]),1);
  assert.equal(pendingRequirements(a,{...contract,contract_number:"B"},[e]),1);
});
test("signing uses audited decisions, same-day ambiguity and Riyadh time",()=>{
  assert.equal(signingTrace(contract,[cycle]).key,"confirmed");
  assert.equal(signingTrace(contract,[{...cycle,decided_at:"2026-11-28T22:30:00Z"}]).key,"same_day");
  assert.equal(signingTrace(contract,[{...cycle,decided_at:"2026-11-30T10:00:00Z"}]).key,"late");
  assert.equal(signingTrace(contract,[{...cycle,review_trigger:"periodic"}]).key,"missing");
  assert.equal(signingTrace(contract,[{...cycle,rule_version:"cgp_tprm_v1"}]).key,"missing");
  assert.equal(signingTrace({...contract,service_stage:"renewal"},[cycle]).key,"missing");
  assert.equal(signingTrace({...contract,contract_signed_on:null},[cycle]).key,"signature_missing");
  assert.equal(signingTrace({...contract,service_stage:"pre_contract",contract_signed_on:null},[cycle]).key,"before_signature");
  assert.equal(signingTrace({...contract,contract_reference:"PR-2"},[cycle]).key,"missing");
  assert.equal(signingTrace(contract,[{...cycle,scope:normal}]),null);
});


const {tprmMatch,riskBand,point,tprmLabel}=await import("../lib/tprm-dashboard.ts");
test("TPRM dashboard excludes test and ended services from all factual indicators",()=>{
  const live={id:1,test:false,active:true,decision:true,high:true,inherent:[4,5],residual:[3,5],needsAssessment:false,timingGap:false,overdue:true,pendingEvidence:true,actionCount:1};
  const testing={...live,test:true},ended={...live,active:false};
  for(const key of ["active","decisions","high","evidence","overdue","actions","inherent-4-5","residual-3-5"]){
    assert.equal(tprmMatch(live,key),true);
    assert.equal(tprmMatch(testing,key),false);
    assert.equal(tprmMatch(ended,key),false);
  }
  assert.equal(tprmMatch(testing,"tests"),true);
  assert.equal(tprmMatch(live,"tests"),false);
  assert.equal(tprmMatch(live,"residual-5-5"),false);
  assert.match(tprmLabel("inherent-4-5"),/4 × أثر 5/);
});
test("NFCRM threshold and validated matrix coordinates",()=>{
  assert.deepEqual([2,3,7,8,14,15,19,20,25].map(riskBand),["veryLow","low","low","medium","medium","high","high","catastrophic","catastrophic"]);
  assert.deepEqual(point(5,4),[5,4]);assert.equal(point(6,1),null);assert.equal(point(0,0),null);assert.equal(point(null,5),null);
});
test("CSCC 2:2026 identifies sovereign, entity DC and NIC hosting",()=>{
  const item=requirements(scope).find(x=>x.key==="sensitive_hosting");
  assert.match(item.reference,/CSCC-2:2026/);
  assert.match(item.title,/سحابة سيادية/);
});

const portfolioSource=await readFile(new URL("../lib/tprm-portfolio.ts",import.meta.url),"utf8");
const tpraUrl="data:text/javascript,"+encodeURIComponent(stripTypeScriptTypes(source.replace('"./third-party-assessment"',JSON.stringify(helper))));
const portfolio=await import("data:text/javascript,"+encodeURIComponent(stripTypeScriptTypes(portfolioSource
  .replace('"./third-party-assessment"',JSON.stringify(helper))
  .replace('"./tpra"',JSON.stringify(tpraUrl))
  .replace('"./tprm-dashboard"',JSON.stringify(new URL("../lib/tprm-dashboard.ts",import.meta.url).href)))));
test("unified portfolio deduplicates historical register links without counting service scenarios as risks",()=>{
  const p={id:7,name:"Provider",service:"Service",service_stage:"pre_contract",is_test:false};
  const review={primaryRegisterId:"11",risks:[{scenario:"A",registerId:"11"},{scenario:"B",registerId:"12"},{scenario:"C",registerId:""}]};
  const current={id:5,service_id:7,state:"submitted",rule_version:"cgp_tprm_v2",scenario:"Primary",scope:{...normal,service_review:review},service_snapshot:null};
  const older={...current,id:2,scope:{...normal,service_review:{...review,primaryRegisterId:"13"}}};
  const [row]=portfolio.serviceRows([p],[older,current],"2026-12-16");
  assert.equal(row.assessment.id,5);
  assert.deepEqual(portfolio.assessmentRiskIds(row).sort((a,b)=>a-b),[11,12,13]);
  assert.equal(portfolio.unmappedScenarios(row,new Set([11,12,13])),1);
  assert.equal(portfolio.unmappedScenarios(row,new Set([11,13])),2);
  assert.equal(portfolio.unmappedScenarios({...row,assessment:{...current,state:"draft"}},new Set()),0);
});
