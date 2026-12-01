import { pathToFileURL } from "node:url";
const modulePath = process.env.CGP_PGLITE_MODULE;
if (!modulePath) throw Error("Set CGP_PGLITE_MODULE to the installed PGlite dist/index.js path.");
const { PGlite } = await import(pathToFileURL(modulePath).href);
import { readFile, readdir } from 'node:fs/promises';
export async function database(){
 const db=new PGlite();
 await db.exec(`
 create schema auth;
 create schema storage;
 create role authenticated; create role anon; create role service_role;
 grant usage on schema auth,storage to authenticated,anon,service_role;
 create table auth.users(id uuid primary key, email text, raw_app_meta_data jsonb default '{}', raw_user_meta_data jsonb default '{}');
 create function auth.uid() returns uuid stable language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create function auth.role() returns text stable language sql as $$select current_user::text$$;
 create function auth.jwt() returns jsonb stable language sql as $$select jsonb_build_object('sub',auth.uid(),'role',auth.role())$$;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid default gen_random_uuid() primary key,bucket_id text,name text,owner_id text,metadata jsonb,unique(bucket_id,name));
 alter table storage.objects enable row level security;
 grant select,insert,update,delete on storage.objects to authenticated;
 create function storage.foldername(text) returns text[] language sql immutable as $$select string_to_array($1,'/')$$;
 `);
 const selected=[
 '20260903000000_cgp_baseline_schema','20260903222239_secure_cgp_workflow','20260906000000_add_feedback_collection','20260907060000_add_cscc_assessments','20260908195919_add_vulnerability_register','20260908235500_add_nca_cyber_risk_register','20260911230000_add_cyber_risk_lifecycle_and_audit_events','20260911231000_secure_cyber_risk_audit_function','20260911300000_add_asset_register','20260911301000_link_assets_to_risks_and_vulnerabilities','20260910010000_add_dcc_assessment_results','20260910100000_add_tcc_osmacc_assessment_results','20260911090000_add_framework_control_mappings','20260911100000_add_shared_evidence_links',
 '20260911120000_add_control_audit_schedule','20260914020000_add_external_nca_auditor_role','20260914021000_grant_authenticated_policy_helpers','20260915000000_create_cybersecurity_roadmap_projects','20260915010000_add_roadmap_recommended_technologies','20260915020000_create_roadmap_gap_treatments',
 '20260916101814_grc_review_lifecycle','20260916190939_unified_assessment_engine','20260919150000_add_cybersecurity_requirements_layer','20260920000000_add_surrogate_id_to_requirement_junctions','20260920020000_add_grc_audit_trigger_to_cybersecurity_projects','20260920060000_add_mapping_confidence','20260921000000_enforce_compliance_state_via_workflow','20260921010000_prod_safe_enforce_compliance_state_via_workflow','20260922010000_prod_safe_review_schedule_open_cycle_guard',
 ];
 // Auth/storage platform fixture only. Core evidence, role, audit and project schema use the real migration chain.
 const files=await readdir('supabase/migrations');
 for(const prefix of selected){
  const f=files.find(x=>x.startsWith(prefix));
  try {await db.exec(await readFile('supabase/migrations/'+f,'utf8'));}
  catch(e){console.error('MIGRATION',f,e.message);throw new Error(e.message);}
 }
 // Additional production columns used by the feature, reproduced in fixture without portfolio seeds.
 await db.exec(`
 grant usage on schema private to authenticated;
 grant execute on function private.current_user_role(),private.is_cgp_admin() to authenticated;
 with f as (insert into public.frameworks(code,name_ar,name_en,version)
 values('PS-FIXTURE','مرجع اختباري','Fixture reference','1') returning id)
 insert into public.controls(framework_id,control_code,title_ar,domain_ar)
 select f.id,'QA-44','ضابط اختبار','مجال اختباري' from f;
 alter table public.cybersecurity_projects add column archived_at timestamptz;
 alter table public.cybersecurity_requirement_controls add column mapping_status text not null default 'active';
 `);
 for(const prefix of ['20261127234659_project_requirement_workflow','20261128221205_project_security_requirements','20261128102244_operations_register_workflows','20261129023350_applied_control_assurance_links','20261202000000_risk_register_assessment_consistency']){
  const f=files.find(x=>x.startsWith(prefix));
  try {await db.exec(await readFile('supabase/migrations/'+f,'utf8'));}
  catch(e){console.error('MIGRATION',f,e.message);throw new Error(e.message);}
 }
 return db;
}
const db=await database();
try {
 const fixture=await readFile('supabase/tests/project_security_requirements.sql','utf8');
 const assurance=await readFile('supabase/tests/applied_control_assurance_scenarios.sql','utf8');
 const risk=await readFile('supabase/tests/risk_register_publication.sql','utf8');
 const acceptance=await db.exec(fixture.replace(/rollback;\s*$/i,()=>assurance+"\n"+risk+"\nrollback;"));
 const comparison=await db.exec(await readFile('supabase/tests/project_security_hosting_comparison.sql','utf8'));
 const rowset=comparison.find(x=>x.rows?.some(row=>row.internal_mismatch));
 console.log('PASS: MDM per-assessment decisions and DRM independent risk and audit acceptance ('+acceptance.length+' statements)');
 console.table(rowset.rows.map(({code,internal,saas,unknown})=>({code,internal,saas,unknown})));
} catch (e) {
 console.error(e.message,e.detail??'',e.where??'');
 process.exitCode=1;
} finally {
 await db.close();
}
