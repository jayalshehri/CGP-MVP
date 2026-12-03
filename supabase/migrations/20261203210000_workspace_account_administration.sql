-- Primary profile.role remains the legacy cybersecurity role when a user has both roles.
alter table public.profiles
 add column cyber_role text check (cyber_role in ('admin','cyber_director','cybersecurity_team','control_owner','nca_external_auditor')),
 add column data_role text check (data_role in ('admin','data_director','data_governance_team','nudee_owner')),
 add column cyber_active boolean not null default false,
 add column data_active boolean not null default false;
update public.profiles set
 cyber_role=case when role not in ('data_director','data_governance_team','nudee_owner') then role end,
 data_role=case when role in ('admin','data_director','data_governance_team','nudee_owner') then role end,
 cyber_active=is_active and role not in ('data_director','data_governance_team','nudee_owner'),
 data_active=is_active and role in ('admin','data_director','data_governance_team','nudee_owner');

create table private.workspace_administrator (
 singleton boolean primary key default true check(singleton),
 user_id uuid not null unique references auth.users(id) on delete restrict
);
revoke all on private.workspace_administrator from public,anon,authenticated;
-- Provision this singleton with the verified existing account in each environment.
create function public.can_administer_workspace_users() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.workspace_administrator a join public.profiles p using (user_id)
  where a.user_id=auth.uid() and p.role='admin' and p.is_active)
$$;

revoke insert,update,delete,truncate on public.profiles from public,anon,authenticated;
drop policy if exists "Admins can update profiles" on public.profiles;

create view private.data_workspace_profiles with (security_invoker=true) as
 select user_id, display_name, data_role as role, (is_active and data_active) as is_active,
 created_at, updated_at from public.profiles where data_role is not null;
grant select on private.data_workspace_profiles to authenticated,service_role;
create function private.data_workspace_role() returns text
language sql stable security definer set search_path='' as $$
 select role from private.data_workspace_profiles where user_id=auth.uid() and is_active
$$;
revoke all on function private.data_workspace_role() from public,anon;
grant execute on function private.data_workspace_role() to authenticated,service_role;
-- Resolve access at the table/bucket boundary, including direct REST and storage requests.
do $$
declare r record; u text; c text; helper text; ddl text;
begin
 for r in select * from pg_policies where
 (schemaname='public' and (tablename like 'nudee\_%' escape '\' or tablename in
 ('data_assets','data_governance_controls','data_governance_domains','data_governance_frameworks',
 'data_governance_request_events','data_governance_requests','data_quality_assessments','data_sharing_requests','privacy_processing_activities')))
 or (schemaname='storage' and tablename='objects')
 loop
  helper := case when r.schemaname='storage' then
   '(case when bucket_id=''nudee-evidence'' then private.data_workspace_role() else private.current_user_role() end)'
   else 'private.data_workspace_role()' end;
  u:=replace(r.qual,'private.current_user_role()',helper);
  c:=replace(r.with_check,'private.current_user_role()',helper);
  if r.schemaname='public' or r.policyname like 'nudee%' then
   u:=regexp_replace(u,'FROM (public\.)?profiles\M','FROM private.data_workspace_profiles','gi');
   c:=regexp_replace(c,'FROM (public\.)?profiles\M','FROM private.data_workspace_profiles','gi');
   -- PostgreSQL can deparse an unaliased FROM as "profiles", with qualified column references.
   u:=replace(u,'profiles.','data_workspace_profiles.');
   c:=replace(c,'profiles.','data_workspace_profiles.');
  end if;
  if u is distinct from r.qual or c is distinct from r.with_check then
   execute format('alter policy %I on %I.%I%s%s',r.policyname,r.schemaname,r.tablename,
    case when u is null then '' else ' using ('||u||')' end,case when c is null then '' else ' with check ('||c||')' end);
  end if;
 end loop;
 for r in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','private') and (p.proname like 'nudee\_%' escape '\' or p.proname='transition_data_governance_request')
  and (p.prosrc like '%public.profiles%' or p.prosrc like '%private.current_user_role()%')
 loop
  ddl:=pg_get_functiondef(r.oid);
  execute replace(replace(ddl,'public.profiles','private.data_workspace_profiles'),'private.current_user_role()','private.data_workspace_role()');
 end loop;
end $$;
-- Direct profile policies still apply to the invoker view.
create policy data_director_workspace_directory on public.profiles for select to authenticated
 using ((select private.data_workspace_role())='data_director' and data_role is not null);

create policy workspace_admin_scope_insert on public.external_auditor_framework_scopes as restrictive for insert to authenticated
 with check ((select public.can_administer_workspace_users()));
create policy workspace_admin_scope_update on public.external_auditor_framework_scopes as restrictive for update to authenticated
 using ((select public.can_administer_workspace_users())) with check ((select public.can_administer_workspace_users()));
create policy workspace_admin_scope_delete on public.external_auditor_framework_scopes as restrictive for delete to authenticated
 using ((select public.can_administer_workspace_users()));

create function public.manage_workspace_member(
 workspace text, action text, member_id uuid default null, email_address text default null,
 member_role text default null, member_name text default null
) returns text language plpgsql security definer set search_path='' as $$
declare target uuid; p public.profiles%rowtype; assigned text; data_space boolean; enabled boolean;
begin
 if not public.can_administer_workspace_users() then raise insufficient_privilege; end if;
 if workspace is null or workspace not in ('cyber','data') or action is null or action not in ('add','change','remove','enable','disable') then raise invalid_parameter_value; end if;
 data_space:=workspace='data';
 if action in ('add','change') and (member_role is null or not (case when data_space then
 member_role in ('data_director','data_governance_team','nudee_owner') else
 member_role in ('cyber_director','cybersecurity_team','control_owner','nca_external_auditor') end)) then raise invalid_parameter_value; end if;
 if action='add' then
  select id into target from auth.users where lower(email)=lower(btrim(email_address)) and deleted_at is null for update;
  if target is null then return 'invite_required'; end if;
 else
  select id into strict target from auth.users where id=member_id and deleted_at is null for update;
 end if;
 if target=auth.uid() then raise exception 'Protected administrator'; end if;
 if action='add' then
  insert into public.profiles(user_id,display_name,role,is_active) values(target,coalesce(nullif(btrim(member_name),''),email_address),member_role,false)
  on conflict(user_id) do nothing;
 end if;
 select * into strict p from public.profiles where user_id=target for update;
 assigned:=case when data_space then p.data_role else p.cyber_role end;
 enabled:=case when data_space then p.data_active else p.cyber_active end;
 if action='add' and assigned is not null then return 'already_member'; end if;
 if action<>'add' and assigned is null then raise exception 'Not a member'; end if;
 if action in ('add','change') then assigned:=member_role; elsif action='remove' then assigned:=null; end if;
 if action in ('remove','disable') then enabled:=false; elsif action in ('enable','add') then enabled:=true; end if;
 if data_space then p.data_role:=assigned; p.data_active:=enabled;
 else p.cyber_role:=assigned; p.cyber_active:=enabled; end if;
 if not data_space and (p.cyber_role is distinct from 'nca_external_auditor' or action='remove') then
  delete from public.external_auditor_framework_scopes where auditor_id=target;
 end if;
 update public.profiles set cyber_role=p.cyber_role,data_role=p.data_role,cyber_active=p.cyber_active,data_active=p.data_active,
  is_active=p.cyber_active or p.data_active,
  role=case when p.cyber_active then p.cyber_role when p.data_active then
    case when p.data_role='admin' then 'data_director' else p.data_role end
    else coalesce(p.cyber_role,nullif(p.data_role,'admin'),'control_owner') end where user_id=target;
 return 'saved';
end $$;

-- Soft deletion through Auth preserves referenced audit identities. Disable both grants in the same transaction.
create function private.retire_workspace_identity() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from private.workspace_administrator where user_id=new.id) then raise exception 'Protected administrator'; end if;
 update public.profiles set role='control_owner',data_role=null,cyber_role=null,data_active=false,cyber_active=false,is_active=false,display_name='حساب محذوف' where user_id=new.id;
 delete from public.external_auditor_framework_scopes where auditor_id=new.id;
 return new;
end $$;
create trigger retire_workspace_identity after update of deleted_at on auth.users for each row
 when (old.deleted_at is null and new.deleted_at is not null) execute function private.retire_workspace_identity();
create function public.workspace_account_target(email_address text) returns uuid language plpgsql stable security definer set search_path='' as $$
declare target uuid;
begin
 if not public.can_administer_workspace_users() then raise insufficient_privilege; end if;
 select id into target from auth.users where lower(email)=lower(btrim(email_address)) and deleted_at is null;
 if target=auth.uid() then raise exception 'Protected administrator'; end if;
 return target;
end $$;
revoke all on function public.can_administer_workspace_users(),public.manage_workspace_member(text,text,uuid,text,text,text),public.workspace_account_target(text) from public,anon;
grant execute on function public.can_administer_workspace_users(),public.manage_workspace_member(text,text,uuid,text,text,text),public.workspace_account_target(text) to authenticated;
