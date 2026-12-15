import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { test } from "node:test";
const read=async name=>stripTypeScriptTypes(await readFile(new URL("../app/cryptography/"+name,import.meta.url),"utf8"));
const lib="data:text/javascript,"+encodeURIComponent(await read("standard.ts"));
const {technical,result,requiredSections,materialStatus}=await import("data:text/javascript,"+encodeURIComponent((await read("assessment.ts")).replace('"./standard"',JSON.stringify(lib))));
const today="2026-12-16";
const details={name:"Fixture",owner:"Fixture",kind:"tls",classification:"سري",scope:"داخلي",level:"advanced",quantum:"hybrid",quantumDetail:"ML-KEM-1024",activated:true,combiner:true,protocol:"TLS 1.3",algorithm:"TLS_AES_256_GCM_SHA384",keyLength:"256",exchange:"ECDH",management:"HSM",proof:"text-only",remarks:"",priority:"medium",action:"",assignee:"",due:"",engine:2,nextReview:"2027-01-01",downgrade:true,extra:[],ratings:{},checkEvidence:{}};
const u={id:"u",asset_id:1,classification:"confidential",kind:"tls",cloud:false,level:"advanced",data_state:"transit"};
for(const id of requiredSections(details)){details.ratings[id]="pass";details.checkEvidence[id]=id.startsWith("6-")?2:1;}
const row={id:"r",usage_id:"u",asset_id:1,created_by:"author",details};
const data={usages:[u],assets:[{id:1,data_classification:"confidential"}],evidence:[{id:1,control_id:1,status:"accepted",is_current:true,valid_until:null},{id:2,control_id:2,status:"accepted",is_current:true,valid_until:null}],controls:[{id:1,control_code:"2-8-3-1"},{id:2,control_code:"2-8-3-2"}],verifications:[{assessment_id:"r",reviewer:"independent",decision:"verified"}]};
test("an approved, evidenced, supported assessment can be verified",()=>assert.equal(result(row,data,today).status,"pass"));
test("text proof, no evidence, self approval, expired or unrelated evidence never pass",()=>{
  for(const d of [{...data,evidence:[]},{...data,verifications:[]},{...data,verifications:[{assessment_id:"r",reviewer:"author",decision:"verified"}]},{...data,evidence:data.evidence.map(e=>({...e,valid_until:"2026-12-01"}))},{...data,controls:[]}])assert.notEqual(result(row,d,today).status,"pass");
});
test("unknown protocols, legacy TLS and invalid advanced suites fail closed",()=>{
 assert.notEqual(result({...row,details:{...details,algorithm:"MD5",keyLength:""}},data,today).status,"pass");
 assert.ok(technical({...details,protocol:"TLS 1.2",algorithm:"TLS_ECDHE_ECDSA_WITH_AES_256_GCM_SHA384",legacyReason:"",downgrade:false}).issues.length);
 assert.ok(technical({...details,algorithm:"TLS_AES_128_GCM_SHA256",keyLength:"128"}).issues.length);
 assert.ok(technical({...details,quantum:"psk"}).incomplete.length);
 assert.ok(technical({...details,kind:"ipsec"}).incomplete.length);
 assert.equal(technical({...details,kind:"ipsec",protocol:"IKEv2 / ESP",algorithm:"ENCR_AES_GCM_16"}).incomplete.length,0);
 assert.ok(technical({...details,algorithm:"TLS_CHACHA20_POLY1305_SHA256",downgrade:false}).issues.length);
});
test("old assessments, unknown classification, downgrade and expired review never pass",()=>{
 assert.notEqual(result({...row,details:{...details,engine:1}},data,today).status,"pass");
 assert.notEqual(result(row,{...data,assets:[{id:1,data_classification:null}]},today).status,"pass");
 assert.notEqual(result({...row,details:{...details,level:"basic"}},data,today).status,"pass");
 assert.notEqual(result({...row,details:{...details,nextReview:"2026-12-01"}},data,today).status,"pass");
});
test("key expiration and HSM policy warnings are independent of compliance",()=>{
 const m={type:"key",role:"private",lifecycle:"active",protection:"software",starts_on:"2026-01-01",expires_on:"2027-01-01"};
 assert.equal(materialStatus(m,u,data,today).status,"fail");
 assert.equal(materialStatus({...m,protection:"hsm"},u,data,today).status,"partial");
});
