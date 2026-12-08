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
declare parts jsonb;
begin
 perform set_config('request.jwt.claim.sub',current_setting('ir_test.control_owner'),true);
 if exists(select from public.ir_plan_versions where stage='draft') then raise exception 'draft visibility'; end if;
 perform set_config('request.jwt.claim.sub',current_setting('ir_test.cybersecurity_team'),true);
 select sections into strict parts from public.ir_plan_versions where version=1;
 perform public.ir_plan_action(1,1,'save',jsonb_build_object('sections',parts));
 begin
   perform public.ir_plan_action(1,1,'submit','{}');
   raise exception 'outdated revision accepted';
 exception when others then if sqlerrm<>'stale revision' then raise; end if; end;
 perform public.ir_plan_action(1,2,'exercise','{"note":"QA exercise and improvement"}');
 perform public.ir_plan_action(1,2,'submit','{}');
 begin
   perform public.ir_plan_action(1,3,'refer','{"note":"QA review"}');
   raise exception 'team self approved';
 exception when others then if sqlerrm<>'review required' then raise; end if; end;
 perform set_config('request.jwt.claim.sub',current_setting('ir_test.cyber_director'),true);
 perform public.ir_plan_action(1,3,'refer','{"note":"QA review"}');
 perform public.ir_plan_action(1,4,'record',jsonb_build_object('reference','QA rollback','date',current_date-1,'nextReview',current_date+90));
 perform public.ir_plan_action(1,5,'create',jsonb_build_object('sections',parts));
 perform set_config('request.jwt.claim.sub',current_setting('ir_test.control_owner'),true);
 if (select count(*) from public.ir_plan_versions)<>1 or not exists(select from public.ir_plan_versions where version=1 and stage='approved')
   or exists(select from public.ir_plan_events) then raise exception 'publication scope'; end if;
end $$;
rollback;
