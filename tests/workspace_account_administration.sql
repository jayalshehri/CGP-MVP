-- Run as a rollback-only fixture. It neither sends invitations nor edits a real membership.
begin;
do $test$
declare a uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); other uuid:=gen_random_uuid();
 mail text:=u::text||'@example.invalid'; res text;
begin
 insert into auth.users(id,email) values(a,a::text||'@example.invalid'),(u,mail),(other,other::text||'@example.invalid');
 insert into public.profiles(user_id,role,is_active,cyber_role,cyber_active,data_role,data_active)
 values(a,'admin',true,'admin',true,'admin',true),(other,'admin',true,'admin',true,'admin',true);
 delete from private.workspace_administrator;
 insert into private.workspace_administrator(user_id) values(a);
 perform set_config('request.jwt.claim.sub',a::text,true);
 if not public.can_administer_workspace_users() then raise exception 'Owner rejected'; end if;
 res:=public.manage_workspace_member('cyber','add',null,mail,'control_owner');
 if res<>'saved' then raise exception 'First workspace grant'; end if;
 perform public.manage_workspace_member('data','add',null,mail,'nudee_owner');
 if public.manage_workspace_member('data','add',null,mail,'data_director')<>'already_member' then raise exception 'Duplicate grant'; end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 if private.current_user_role()<>'control_owner' or private.data_workspace_role()<>'nudee_owner' then raise exception 'Dual workspace roles'; end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.manage_workspace_member('data','change',u,null,'data_governance_team');
 perform set_config('request.jwt.claim.sub',u::text,true);
 if not public.nudee_is_office() then raise exception 'Reviewer does not have review access'; end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.manage_workspace_member('data','disable',u);
 perform public.manage_workspace_member('data','enable',u);
 perform public.manage_workspace_member('cyber','remove',u);
 perform set_config('request.jwt.claim.sub',u::text,true);
 if private.current_user_role() in ('admin','cybersecurity_team','control_owner','cyber_director','nca_external_auditor') or not public.nudee_is_office() then raise exception 'Cyber removal leaked or removed data access'; end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.manage_workspace_member('cyber','add',null,mail,'control_owner');
 perform public.manage_workspace_member('data','remove',u);
 perform set_config('request.jwt.claim.sub',u::text,true);
 if private.current_user_role()<>'control_owner' or private.data_workspace_role() is not null or public.nudee_is_office() then raise exception 'Data removal leaked or removed cyber access'; end if;
 perform set_config('request.jwt.claim.sub',other::text,true);
 if public.can_administer_workspace_users() then raise exception 'Second administrator authorized'; end if;
 begin perform public.manage_workspace_member('cyber','remove',u); raise exception 'Unauthorized change'; exception when insufficient_privilege then null; end;
 if has_table_privilege('authenticated','public.profiles','UPDATE') then raise exception 'Direct profile update available'; end if;
 perform set_config('request.jwt.claim.sub',a::text,true);
 begin perform public.manage_workspace_member('cyber','change',u,null,'admin'); raise exception 'Unexpected promotion'; exception when invalid_parameter_value then null; end;
 if public.workspace_account_target(mail)<>u then raise exception 'Global account lookup'; end if;
 update auth.users set deleted_at=now() where id=u;
 if exists(select 1 from public.profiles where user_id=u and (is_active or data_role is not null or cyber_role is not null)) then raise exception 'Deleted account retains role'; end if;
end $test$;
select 'passed' as workspace_account_tests;
rollback;
