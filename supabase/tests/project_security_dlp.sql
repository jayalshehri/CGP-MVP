-- Isolated acceptance scenario: both template families are available to the same manager.
begin;
insert into auth.users(id) values ('90350000-0000-4000-8000-000000000094');
insert into public.profiles(user_id,display_name,role,is_active)
values('90350000-0000-4000-8000-000000000094','DLP fixture manager','cybersecurity_team',true);
select set_config('request.jwt.claim.sub','90350000-0000-4000-8000-000000000094',true);
with p as (insert into public.cybersecurity_projects(project_code,name_ar,planned_year,planned_quarter)
values('QA-DLP','DLP fixture',2027,'Q1') returning id)
select set_config('test.ps.dlp_project',id::text,true) from p;
set local role authenticated;
select public.cgp_project_security(null,'template_publish',jsonb_build_object('id',id,'confirm_demo',true))
from public.security_requirement_templates where code='ESIGN-BASELINE';
select public.cgp_project_security(null,'publish_dlp_pack',jsonb_build_object('ids',jsonb_agg(id)))
from public.security_requirement_templates where code like 'DLP-%';
do $$
declare
 project bigint:=current_setting('test.ps.dlp_project')::bigint;
 answers jsonb:='{"kind":"dlp","stage":"implementation","third_party":"yes","dlp_vendor":"metadata","dlp_usb":"no","dlp_email":"yes","dlp_restricted":"block","dlp_exceptions":"yes","dlp_approver":"cyber","dlp_expiry":"date"}';
 draft bigint; results jsonb; first_basis jsonb;
begin
 draft:=(public.cgp_project_security(project,'generate',jsonb_build_object('confirmed',true,'answers',answers))->>'id')::bigint;
 select a.results into results from public.project_security_assessments a where a.id=draft;
 if jsonb_array_length(results)<>18
   or exists(select from jsonb_array_elements(results) x where x->>'code' not like 'DLP-%')
   or not results @> '[{"code":"DLP-EMAIL","outcome":"applies"},{"code":"DLP-USB","outcome":"not_applicable"},{"code":"DLP-WEB","outcome":"pending"},{"code":"DLP-RESTRICTED-BLOCK","outcome":"applies"},{"code":"DLP-RESTRICTED-ALERT","outcome":"not_applicable"},{"code":"DLP-VENDOR-METADATA","outcome":"applies"},{"code":"DLP-EXCEPTION","outcome":"applies"}]'
 then raise exception 'Unexpected DLP scope'; end if;
 perform public.cgp_project_security(project,'approve',jsonb_build_object('id',draft,'revision',1));
 select x->'basis' into first_basis from jsonb_array_elements(results) x where x->>'code'='DLP-EMAIL';
 answers:=answers||'{"dlp_restricted":"alert","dlp_usb":"yes","dlp_vendor":"content"}';
 draft:=(public.cgp_project_security(project,'generate',jsonb_build_object('confirmed',true,'answers',answers))->>'id')::bigint;
 select a.results into results from public.project_security_assessments a where a.id=draft;
 if not results @> '[{"code":"DLP-USB","outcome":"applies"},{"code":"DLP-RESTRICTED-ALERT","outcome":"applies"},{"code":"DLP-VENDOR-CONTENT","outcome":"applies"}]'
   or exists(select from jsonb_array_elements(results) x where x->>'code'='DLP-EMAIL' and x->'basis'=first_basis)
 then raise exception 'Updated policy or channel did not change acceptance scope'; end if;
end $$;
rollback;
