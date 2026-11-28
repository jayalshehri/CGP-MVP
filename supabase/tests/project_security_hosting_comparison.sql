-- Same synthetic project and facts. Only the hosting answer changes.
begin;
insert into auth.users(id) values ('90350000-0000-4000-8000-000000000099');
insert into public.profiles(user_id,display_name,role,is_active)
values('90350000-0000-4000-8000-000000000099','Hosting comparison reviewer','cybersecurity_team',true);
select set_config('request.jwt.claim.sub','90350000-0000-4000-8000-000000000099',true);
select set_config('request.jwt.claims','{"sub":"90350000-0000-4000-8000-000000000099","role":"authenticated"}',true);
with p as (insert into public.cybersecurity_projects(project_code,name_ar,planned_year,planned_quarter)
values('PS-HOSTING-QA','منصة توقيع إلكتروني — اختبار الاستضافة',2027,'Q1') returning id)
select set_config('test.ps.compare_project',id::text,true) from p;
set local role authenticated;
select public.cgp_project_security(null,'template_publish',jsonb_build_object('id',id,'confirm_demo',true))
from public.security_requirement_templates
where code in ('ESIGN-BASELINE','ESIGN-LOCATIONS','ESIGN-CLASS','ESIGN-ACCESS','ESIGN-VENDOR','ESIGN-INTEGRATION') and state='draft';

create function pg_temp.compare_cycle(p_hosting text) returns bigint language sql as $$
 select (public.cgp_project_security(current_setting('test.ps.compare_project')::bigint,'generate',jsonb_build_object(
  'confirmed',true,'answers',jsonb_build_object(
   'kind','esign','stage','implementation','hosting',p_hosting,'data_class','secret','internet','yes',
   'third_party','yes','external_documents','yes','integrations','yes')))->>'id')::bigint
$$;
select set_config('test.ps.compare_internal',pg_temp.compare_cycle('on_prem')::text,true);
select set_config('test.ps.compare_saas',pg_temp.compare_cycle('saas')::text,true);
select set_config('test.ps.compare_unknown',pg_temp.compare_cycle('unknown')::text,true);

create temporary view hosting_comparison as
 select i->>'code' code,i->>'title' title,i->>'outcome' internal,s->>'outcome' saas,u->>'outcome' unknown,
  i->'mismatch' internal_mismatch,u->'missing' unknown_missing
 from public.project_security_assessments ai
 join public.project_security_assessments asa on asa.id=current_setting('test.ps.compare_saas')::bigint
 join public.project_security_assessments au on au.id=current_setting('test.ps.compare_unknown')::bigint,
 jsonb_array_elements(ai.results) i,jsonb_array_elements(asa.results) s,jsonb_array_elements(au.results) u
 where ai.id=current_setting('test.ps.compare_internal')::bigint and i->>'code'=s->>'code' and s->>'code'=u->>'code';

do $$ begin
 if not exists(select 1 from public.project_security_assessments i join public.project_security_assessments s using(project_id)
  where i.id=current_setting('test.ps.compare_internal')::bigint and s.id=current_setting('test.ps.compare_saas')::bigint
   and i.answers-'hosting'=s.answers-'hosting')
 then raise exception 'Comparison changed more than hosting'; end if;
 if (select count(*) from hosting_comparison where code like 'ESIGN-%' and internal='applies' and saas='applies' and unknown='applies')<>4
 or (select count(*) from hosting_comparison where code in ('ESIGN-LOCATIONS','ESIGN-CLASS') and internal='not_applicable'
   and saas='applies' and unknown='pending' and internal_mismatch ? 'hosting' and unknown_missing ? 'hosting')<>2
 then raise exception 'Hosting scenarios returned unexpected outcomes'; end if;
end $$;
select * from hosting_comparison where code like 'ESIGN-%' order by internal<>saas desc,code;
rollback;
