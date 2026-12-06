-- Verify the authenticated workflow using isolated catalogue and project records.
begin;
insert into public.frameworks(code,version,name_ar,name_en) values
 ('ECC','2-2024','اختبار','Fixture'),('DCC','1-2022','اختبار','Fixture')
 on conflict(code) do update set version=excluded.version,is_active=true;
insert into public.controls(framework_id,control_code,title_ar,domain_ar)
 select f.id,split_part(t.regulatory_ref,':',2),'ضابط اختباري','مشاريع'
 from public.security_requirement_templates t join public.frameworks f on f.code=split_part(t.regulatory_ref,':',1)
 on conflict(framework_id,control_code) do nothing;
insert into auth.users(id) values('aa060000-0000-4000-8000-000000000001');
insert into public.profiles(user_id,display_name,role,is_active) values('aa060000-0000-4000-8000-000000000001','مدير اختباري','admin',true);
select set_config('request.jwt.claim.sub','aa060000-0000-4000-8000-000000000001',true);
with p as (insert into public.cybersecurity_projects(project_code,name_ar,planned_year,planned_quarter)
 values('QA-REG','مشروع اختبار',2027,'Q1') returning id)
select set_config('test.reg_project',id::text,true) from p;
set local role authenticated;
select public.cgp_project_security(null,'publish_ecc_pack',jsonb_build_object('ids',jsonb_agg(id)))
from public.security_requirement_templates where regulatory_ref is not null;
do $$
declare p bigint:=current_setting('test.reg_project')::bigint; draft bigint; result jsonb; kind text;
 scope jsonb:='{"technical_work":"yes","data_class":"restricted","third_party":"no","bespoke":"no","stage":"implementation"}';
 declaration jsonb:='{"ECC24-1-5-3-1":{"status":"documented","date":"2026-11-20","note":"RA-02"}}';
begin
 foreach kind in array array['dlp','esign','other'] loop
  draft:=(public.cgp_project_security(p,'generate',jsonb_build_object('confirmed',true,'answers',scope||jsonb_build_object('kind',kind),'declarations',declaration))->>'id')::bigint;
  select a.results into result from public.project_security_assessments a where id=draft;
  if not result @> '[{"regulatory_ref":"ECC:1-5-3-1","outcome":"applies","declaration":{"note":"RA-02","date":"2026-11-20"}},{"regulatory_ref":"ECC:4-2-3-1","outcome":"pending"},{"regulatory_ref":"ECC:1-6-3-4","outcome":"not_applicable"}]' then raise exception 'Unexpected regulatory decisions %',kind; end if;
  if exists(select from jsonb_array_elements(result) x where jsonb_array_length(x->'references')<>1 or (x->'references'->0->>'framework')||':'||(x->'references'->0->>'code')<>x->>'regulatory_ref') then raise exception 'Incorrect reference'; end if;
  if (result @> '[{"regulatory_ref":"DCC:2-4-1-2","outcome":"applies"}]')<>(kind='dlp') then raise exception 'Incorrect DLP scope'; end if;
 end loop;
 perform public.cgp_project_security(p,'approve',jsonb_build_object('id',draft,'revision',1));
 if not exists(select from public.cybersecurity_project_requirements where project_id=p and security_state='not_started') or exists(select from public.cybersecurity_project_requirements where project_id=p and security_state='verified') then raise exception 'Declaration counted as evidence'; end if;
 begin
  perform public.cgp_project_security(p,'generate',jsonb_build_object('confirmed',true,'answers',scope,'declarations','{"ECC24-1-5-3-1":{"status":"documented"}}'::jsonb));
  raise exception 'Missing date and document accepted';
 exception when others then if sqlerrm<>'ps_declaration' then raise; end if; end;
end $$;
rollback;
