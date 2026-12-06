-- Execute as a transaction on the target. The seed and identities are isolated and rolled back.
begin;
do $setup$
declare
  uid uuid;
  r text;
  source_id text;
begin
  foreach r in array array['cybersecurity_team','cyber_director','control_owner'] loop
    uid:=gen_random_uuid();
    insert into auth.users(id) values(uid);
    insert into public.profiles(user_id,role,is_active,display_name,cyber_role,cyber_active)
      values(uid,r,true,'Procedure workflow test',r,true)
      on conflict(user_id) do update set role=r,is_active=true,cyber_role=r,cyber_active=true;
    perform set_config('proc_test.'||r,uid::text,true);
  end loop;
  select t into strict source_id from unnest(array['asset-management','backup-and-recovery','web-applications-protection','third-party-cybersecurity']) t
    where not exists(select from public.cyber_policy_library_versions where policy_id=t and status in ('draft','review','approved')) limit 1;
  insert into public.cyber_policy_library_versions(policy_id,version,filename,document_data,status,procedure_clauses)
    values(source_id,2000000000,'fixture.pdf',decode('25504446','hex'),'approved','["Fixture clause"]');
  perform set_config('proc_test.policy',source_id,true);
end $setup$;
set local role authenticated;
do $test$
declare
  id1 uuid:=gen_random_uuid();
  payload jsonb:=jsonb_build_object('policy',current_setting('proc_test.policy'),'version',2000000000,'revision',1,
    'title','Workflow fixture','text','Verify sample evidence','clauses',jsonb_build_array('Fixture clause'));
  evidence jsonb:='{"clauses":["Fixture clause"],"findings":[{"state":"covered","quote":"sample evidence","note":""}]}';
  blocked boolean:=false;
begin
  perform set_config('request.jwt.claim.sub',current_setting('proc_test.cybersecurity_team'),true);
  perform public.cyber_procedure_review_action(id1,0,'draft',payload);
  perform set_config('request.jwt.claim.sub',current_setting('proc_test.control_owner'),true);
  if exists(select from public.cyber_procedure_reviews where id=id1) then raise exception 'exposed draft'; end if;
  perform set_config('request.jwt.claim.sub',current_setting('proc_test.cybersecurity_team'),true);
  perform public.cyber_procedure_review_action(id1,1,'submit',evidence);
  perform public.cyber_procedure_review_action(id1,2,'confirm',evidence);
  begin perform public.cyber_procedure_review_action(id1,3,'approve',evidence);
  exception when others then if sqlerrm='forbidden' then blocked:=true; else raise; end if; end;
  if not blocked then raise exception 'self approval permitted'; end if;
  perform set_config('request.jwt.claim.sub',current_setting('proc_test.cyber_director'),true);
  perform public.cyber_procedure_review_action(id1,3,'return','{"note":"Revise test evidence"}');
  perform set_config('request.jwt.claim.sub',current_setting('proc_test.cybersecurity_team'),true);
  perform public.cyber_procedure_review_action(id1,4,'draft',payload);
  perform public.cyber_procedure_review_action(id1,5,'submit',evidence);
  perform public.cyber_procedure_review_action(id1,6,'confirm',evidence);
  perform set_config('request.jwt.claim.sub',current_setting('proc_test.cyber_director'),true);
  perform public.cyber_procedure_review_action(id1,7,'approve',evidence);
  if not exists(select from public.cyber_procedure_reviews where id=id1 and status='approved' and version=2)
    or (select count(*) from public.cyber_procedure_decisions where review_id=id1)<>8 then raise exception 'approval/history failed'; end if;
  perform set_config('request.jwt.claim.sub',current_setting('proc_test.control_owner'),true);
  if not exists(select from public.cyber_procedure_reviews where id=id1) or exists(select from public.cyber_procedure_decisions where review_id=id1)
    then raise exception 'published access failed'; end if;
end $test$;
rollback;
