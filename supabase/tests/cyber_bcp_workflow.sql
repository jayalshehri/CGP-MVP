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
 id1 uuid:=gen_random_uuid(); nonce uuid:=gen_random_uuid(); test_key uuid:=gen_random_uuid();
 b jsonb:='{"name":"اختبار مؤقت"}';
 rejected boolean; k text;
begin
 perform set_config('request.jwt.claim.sub',current_setting('ir_test.cybersecurity_team'),true);
 perform public.cyber_bcp_action(id1,1,0,'create',jsonb_build_object('body',b),nonce);
 perform public.cyber_bcp_action(id1,1,0,'create',jsonb_build_object('body',b),nonce);
 begin
  perform public.cyber_bcp_action(id1,1,1,'submit','{}',gen_random_uuid());
  raise exception 'incomplete plan accepted';
 exception when others then if sqlerrm<>'incomplete' then raise; end if; end;
 foreach k in array array['owner','alternate','coverage','dependencies','impact','trigger','authority','minimum','fallback','contacts','system','recoveryOwner','acceptance','acceptor','externalRef','center','inclusion'] loop
   b:=b||jsonb_build_object(k,'QA');
 end loop;
 b:=b||'{"maximum":"180","rto":"60","rpo":"10","critical":true,"linked":true}';
 perform public.cyber_bcp_action(id1,1,1,'save',jsonb_build_object('body',b),gen_random_uuid());
 begin
  perform public.cyber_bcp_action(id1,1,1,'save',jsonb_build_object('body',b),gen_random_uuid());
  raise exception 'concurrent edit accepted';
 exception when others then if sqlerrm<>'stale' then raise; end if; end;
 perform public.cyber_bcp_action(id1,1,2,'submit','{}',gen_random_uuid());
 begin
  perform public.cyber_bcp_action(id1,1,3,'approve','{}',gen_random_uuid());raise exception 'team approved';
 exception when others then if sqlerrm<>'forbidden' then raise; end if; end;
 perform set_config('request.jwt.claim.sub',current_setting('ir_test.cyber_director'),true);
 perform public.cyber_bcp_action(id1,1,3,'approve',jsonb_build_object('date',current_date-1,'next',current_date+60,'reference','QA'),gen_random_uuid());
 perform public.cyber_bcp_action(id1,1,4,'test',jsonb_build_object('kind','تعافٍ من الكوارث','day',current_date-1,'minutes','90','met',true,'evidence','QA report','gap','Delay','owner','QA owner','due',current_date+6),test_key);
 if not exists(select from public.cyber_bcp_tests where id=test_key and not passed and snapshot=b) then raise exception 'incorrect test result'; end if;
 perform public.cyber_bcp_action(id1,1,4,'verify',jsonb_build_object('test',test_key,'proof','Retested'),gen_random_uuid());
 perform public.cyber_bcp_action(id1,1,4,'revise','{}',gen_random_uuid());
 if not exists(select from public.cyber_bcp_versions where id=id1 and version=1 and state='approved' and body=b) or
 not exists(select from public.cyber_bcp_versions where id=id1 and version=2 and state='draft') then raise exception 'snapshot lost'; end if;
 perform set_config('request.jwt.claim.sub',current_setting('ir_test.control_owner'),true);
 if exists(select from public.cyber_bcp_versions where id=id1) or exists(select from public.cyber_bcp_tests where id=test_key) then raise exception 'records exposed'; end if;
 begin
  perform public.cyber_bcp_action(id1,2,1,'save',jsonb_build_object('body',b),gen_random_uuid());raise exception 'unauthorized write';
 exception when others then if sqlerrm<>'forbidden' then raise; end if; end;
end $$;
rollback;
