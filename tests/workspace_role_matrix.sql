-- Run as a single transaction with the database owner. No account is invited or committed.
begin;
do $$
declare r text; u uuid;
begin
 foreach r in array array['admin','cyber_director','cybersecurity_team','control_owner','nca_external_auditor','data_director','data_governance_team','nudee_owner'] loop
  u:=gen_random_uuid();
  insert into auth.users(id) values(u);
  insert into public.profiles(user_id,role,is_active,display_name) values(u,r,true,'Role check')
  on conflict(user_id) do update set role=excluded.role,is_active=true;
  perform set_config('matrix.' || r,u::text,true);
 end loop;
 perform set_config('matrix.control',(select c.id::text from public.controls c join public.frameworks f on f.id=c.framework_id where f.is_active and c.hierarchy_level='control' and c.control_owner_id is null order by c.id limit 1),true);
 perform set_config('matrix.requirement',(select r.id::text from public.nudee_requirements r where not exists (select 1 from public.nudee_assignments a where a.requirement_id=r.id) order by r.id limit 1),true);
end $$;
set local role authenticated;
do $$
declare r text; c bigint:=current_setting('matrix.control')::bigint; req bigint:=current_setting('matrix.requirement')::bigint;
 a bigint; e bigint; sub_id bigint; cycle_id_test bigint; request_id_test bigint; path text; v integer;
begin
 if c is null or req is null then raise exception 'Missing test input'; end if;
 foreach r in array array['admin','cyber_director','cybersecurity_team','control_owner','nca_external_auditor','data_director','data_governance_team','nudee_owner'] loop
  perform set_config('request.jwt.claim.sub',current_setting('matrix.'||r),true);
  if private.current_user_role() is distinct from r then raise exception 'Incorrect identity %',r; end if;
  if (exists(select 1 from public.controls)) <> (r in ('admin','cyber_director','cybersecurity_team')) then raise exception 'Control isolation %',r; end if;
  if (exists(select 1 from public.nudee_requirements)) <> (r in ('admin','data_director','data_governance_team')) then raise exception 'Nudee isolation %',r; end if;
  if (exists(select 1 from public.cybersecurity_projects)) <> (r in ('admin','cyber_director')) then raise exception 'Project isolation %',r; end if;
  if r<>'admin' then
    update public.profiles set role='admin' where user_id=auth.uid();
    get diagnostics v=row_count;
    if v<>0 then raise exception 'Role management granted to %',r; end if;
  end if;
  if r in ('cyber_director','data_director','nca_external_auditor') then
   update public.controls set control_owner_id=auth.uid() where id=c;
   get diagnostics v=row_count;
   if v<>0 then raise exception 'Read-only account changed control'; end if;
  end if;
 end loop;
 perform set_config('request.jwt.claim.sub',current_setting('matrix.cybersecurity_team'),true);
 update public.controls set control_owner_id=current_setting('matrix.control_owner')::uuid where id=c;
 if not found then raise exception 'Control assignment failed'; end if;
 cycle_id_test:=(public.cgp_grc_command('open_cycle',c,jsonb_build_object('reviewer_id',auth.uid(),'due_date',current_date+1,'frequency','quarterly'))->>'id')::bigint;
 select id into strict request_id_test from public.evidence_requests where cycle_id=cycle_id_test;
 begin
  perform private.project_security_command(-1,'profile','{}');
  raise exception 'GRC accessed project command';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',current_setting('matrix.control_owner'),true);
 if (select count(*) from public.controls)<>1 then raise exception 'Owner scope failed'; end if;
 path:=c::text||'/'||gen_random_uuid()||'.pdf';
 insert into storage.objects(bucket_id,name,owner_id) values('evidence-files',path,auth.uid()::text);
 e:=(public.cgp_grc_command('submit',c,jsonb_build_object('file_path',path,'file_name','role-test.pdf','file_size',10,'evidence_name','Role test','mime_type','application/pdf','request_id',request_id_test))->>'id')::bigint;
 perform set_config('request.jwt.claim.sub',current_setting('matrix.cyber_director'),true);
 begin
  perform public.cgp_review_evidence(e,'accepted','test');
  raise exception 'Director approved evidence';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',current_setting('matrix.cybersecurity_team'),true);
 perform public.cgp_review_evidence(e,'accepted','Role matrix regression');
 perform public.cgp_grc_command('assess',c,jsonb_build_object('cycle_id',cycle_id_test,'result','implemented','reason','Regression','evidence_ids',jsonb_build_array(e)));
 if not exists(select 1 from public.controls where id=c and verification_status='verified') then raise exception 'GRC final control approval failed'; end if;
 if not exists(select 1 from public.evidence where id=e and status='accepted' and reviewed_by=auth.uid()::text) then raise exception 'Missing final review'; end if;
 perform set_config('request.jwt.claim.sub',current_setting('matrix.admin'),true);
 insert into public.external_auditor_framework_scopes(auditor_id,framework_id,ends_on) select current_setting('matrix.nca_external_auditor')::uuid,framework_id,current_date+1 from public.controls where id=c;
 perform set_config('request.jwt.claim.sub',current_setting('matrix.nca_external_auditor'),true);
 if not exists(select 1 from storage.objects where bucket_id='evidence-files' and name=path) or not exists(select 1 from public.controls where id=c) or exists(select 1 from public.controls where not private.can_external_auditor_view_framework(framework_id)) then raise exception 'Auditor scope mismatch'; end if;
 perform set_config('request.jwt.claim.sub',current_setting('matrix.data_governance_team'),true);
 a:=public.nudee_assign(req,current_setting('matrix.nudee_owner')::uuid,current_date+1);
 perform set_config('request.jwt.claim.sub',current_setting('matrix.nudee_owner'),true);
 if (select count(*) from public.nudee_requirements)<>1 then raise exception 'Nudee owner scope'; end if;
 path:=a::text||'/'||gen_random_uuid()||'.pdf';
 insert into storage.objects(bucket_id,name,owner_id) values('nudee-evidence',path,auth.uid()::text);
 perform public.nudee_submit_with_locator(a,path,'role-test.pdf','p1');
 select id into strict sub_id from public.nudee_submissions where assignment_id=a;
 perform set_config('request.jwt.claim.sub',current_setting('matrix.data_director'),true);
 if not exists(select 1 from public.nudee_submissions where id=sub_id) then raise exception 'Office director cannot read evidence'; end if;
 begin
  perform public.nudee_review_version(a,sub_id,'approved','test');
  raise exception 'Office director approved evidence';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',current_setting('matrix.data_governance_team'),true);
 perform public.nudee_review_version(a,sub_id,'changes_requested','Add evidence detail');
 if not exists(select 1 from public.nudee_assignments where id=a and status='changes_requested') then raise exception 'Coordinator cannot return'; end if;
 perform set_config('request.jwt.claim.sub',current_setting('matrix.nudee_owner'),true);
 path:=a::text||'/'||gen_random_uuid()||'.pdf';
 insert into storage.objects(bucket_id,name,owner_id) values('nudee-evidence',path,auth.uid()::text);
 perform public.nudee_submit_with_locator(a,path,'revision.pdf','p2');
 select max(id) into sub_id from public.nudee_submissions where assignment_id=a;
 perform set_config('request.jwt.claim.sub',current_setting('matrix.data_governance_team'),true);
 perform public.nudee_review_version(a,sub_id,'approved','Reviewed');
 if not exists(select 1 from public.nudee_assignments where id=a and status='approved') then raise exception 'Coordinator cannot approve'; end if;
end $$;
select 'eight roles and both evidence workflows passed' as result;
rollback;
