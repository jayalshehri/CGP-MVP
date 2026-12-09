-- Isolated transaction on a QA database with the initial IR draft.
begin;
do $$
declare r text; uid uuid;
begin
 foreach r in array array['cybersecurity_team','cyber_director','control_owner'] loop
   uid := gen_random_uuid();
   insert into auth.users(id) values(uid);
   insert into public.profiles(user_id,role,is_active,cyber_role,cyber_active) values(uid,r,true,r,true)
     on conflict(user_id) do update set role=r,cyber_role=r,is_active=true,cyber_active=true;
   perform set_config('ir_test.'||r,uid::text,true);
 end loop;
end $$;
set local role authenticated;
do $$
declare
  d uuid:=gen_random_uuid(); t uuid:=gen_random_uuid(); p public.ir_plan_versions;
  email_drill uuid := gen_random_uuid();
  voice_drill uuid := gen_random_uuid();
  recorded bigint; step_data jsonb; i integer;
begin
  perform set_config('request.jwt.claim.sub',current_setting('ir_test.cybersecurity_team'),true);
  select * into strict p from public.ir_plan_versions order by version desc limit 1;
  perform public.ir_drill_action(d,'start',jsonb_build_object('version',p.version,'revision',p.revision));
  for i in 0..2 loop
    step_data:=jsonb_build_object('step',i,'participants','QA team','answer',jsonb_build_object('prompt','Decision '||i,'authority','IR lead','decision','Escalate','escalation','on call'));
    perform public.ir_drill_action(d,'step',step_data);
    begin
      perform public.ir_drill_action(d,'step',step_data); raise exception 'duplicate accepted';
    exception when others then if sqlerrm<>'stale drill' then raise; end if; end;
  end loop;
  perform public.ir_drill_action(d,'finish','{"step":3,"result":"exercise completed"}');
  perform public.ir_drill_action(d,'finish','{"step":3,"result":"exercise completed"}');
  select event_id into strict recorded from public.ir_drills where id=d;
  if not exists(select 1 from public.ir_plan_events where id=recorded and revision=p.revision and note like '%Decision 2%')
    or exists(select from public.ir_exercise_tasks where event_id=recorded) then raise exception 'incorrect reporting'; end if;
  perform public.ir_exercise_task_action(t,recorded,'create',jsonb_build_object('owner','QA owner','title','Check contacts','due',current_date+5));
  begin
    perform public.ir_exercise_task_action(t,recorded,'close','{}'); raise exception 'unverified closure';
  exception when others then if sqlerrm<>'verification required' then raise; end if; end;
  perform public.ir_exercise_task_action(t,recorded,'close','{"verification":"Repeated contact exercise"}');
  if not exists(select from public.ir_exercise_tasks where id=t and closed_at is not null and closed_by=auth.uid())
    then raise exception 'task not closed'; end if;
  perform public.ir_drill_action(email_drill,'start',jsonb_build_object('version',p.version,'revision',p.revision,'scenario','email_disclosure'));
  if not exists(select from public.ir_drills where id=email_drill and scenario='email_disclosure' and playbook like '%البريد%')
    or not exists(select from public.ir_drills where id=d and scenario='ransomware') then raise exception 'incorrect scenario'; end if;
  for i in 0..2 loop
    perform public.ir_drill_action(email_drill,'step',jsonb_build_object('step',i,'participants','QA team','answer',
      jsonb_build_object('prompt','Email decision '||i,'authority','IR lead','decision','Check mail logs','escalation','Data office')));
  end loop;
  perform public.ir_drill_action(email_drill,'finish','{"step":3,"result":"email rehearsal complete"}');
  if not exists(select from public.ir_drills d2 join public.ir_plan_events e on e.id=d2.event_id
      where d2.id=email_drill and e.note like 'تمرين تسرّب بيانات عبر البريد%' and e.note like '%Email decision 2%')
    then raise exception 'incorrect email report'; end if;
  perform public.ir_drill_action(voice_drill,'start',jsonb_build_object('version',p.version,'revision',p.revision,'scenario','executive_impersonation'));
  if not exists(select from public.ir_drills where id=voice_drill and scenario='executive_impersonation' and playbook like '%سجل المالية%')
    then raise exception 'incorrect voice exercise'; end if;
  for i in 0..2 loop
    perform public.ir_drill_action(voice_drill,'step',jsonb_build_object('step',i,'participants','Finance and IR','answer',
      jsonb_build_object('prompt','Payment decision '||i,'authority','Finance lead','decision','Record ledger state','escalation','IR lead')));
  end loop;
  perform public.ir_drill_action(voice_drill,'finish','{"step":3,"result":"verified simulated hold"}');
  if not exists(select from public.ir_drills d2 join public.ir_plan_events e on e.id=d2.event_id
      where d2.id=voice_drill and e.note like 'تمرين انتحال مسؤول تنفيذي بالصوت%' and e.note like '%Payment decision 2%' and e.note like '%verified simulated hold%')
    then raise exception 'incorrect voice report'; end if;
  perform set_config('request.jwt.claim.sub',current_setting('ir_test.control_owner'),true);
  if exists(select from public.ir_drills where id=d) or exists(select from public.ir_exercise_tasks where id=t)
    then raise exception 'restricted data exposed'; end if;
  begin
    perform public.ir_drill_action(d,'finish','{}'); raise exception 'unauthorized operation';
  exception when others then if sqlerrm<>'forbidden' then raise; end if; end;
end $$;
rollback;
