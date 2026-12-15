-- Recoverable deletion. Risk records, linked audit evidence and score history are retained.
alter table public.cyber_risks
  add column deleted_at timestamptz,
  add column deleted_by uuid,
  add column deletion_reason text,
  add constraint cyber_risks_deleted_complete check (
    (deleted_at is null and deleted_by is null and deletion_reason is null) or
    (deleted_at is not null and deleted_by is not null and length(btrim(deletion_reason)) between 3 and 500)
  );
create policy cyber_risks_live_select on public.cyber_risks as restrictive for select to authenticated using(deleted_at is null);
create policy cyber_risks_live_insert on public.cyber_risks as restrictive for insert to authenticated
with check(deleted_at is null and deleted_by is null and deletion_reason is null);
create policy cyber_risks_live_update on public.cyber_risks as restrictive for update to authenticated
using(deleted_at is null) with check(deleted_at is null and deleted_by is null and deletion_reason is null);
create policy cyber_risks_block_direct_delete on public.cyber_risks as restrictive for delete to authenticated using(false);
revoke delete on public.cyber_risks from anon,authenticated;

create function private.archive_cyber_risk(p_id bigint,p_updated_at timestamptz,p_code text,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare r public.cyber_risks%rowtype; actor uuid:=auth.uid();
begin
  if actor is null or coalesce(private.current_user_role(),'') <> 'admin' then
    raise exception 'risk_delete_forbidden' using errcode='42501';
  end if;
  if p_updated_at is null or p_code is null or p_reason is null or length(btrim(p_reason)) not between 3 and 500 then
    raise exception 'risk_delete_confirmation' using errcode='23514';
  end if;
  select * into r from public.cyber_risks where id=p_id for update;
  if not found or r.deleted_at is not null or r.updated_at is distinct from p_updated_at then
    raise exception 'risk_delete_conflict' using errcode='40001';
  end if;
  if r.risk_code is distinct from btrim(p_code) then raise exception 'risk_delete_confirmation' using errcode='23514'; end if;
  if exists(select 1 from public.applied_risk_guards where risk_id=r.id)
    or exists(select 1 from public.applied_risk_treatments where risk_id=r.id)
    or exists(select 1 from public.applied_risk_reassessments where risk_id=r.id)
    or exists(select 1 from public.crypto_assessments where risk_id=r.id)
    or exists(select 1 from public.grc_findings where risk_id=r.id)
  then raise exception 'risk_delete_linked' using errcode='23514'; end if;
  update public.cyber_risks set deleted_at=clock_timestamp(),deleted_by=actor,deletion_reason=btrim(p_reason) where id=r.id;
  insert into public.grc_audit_events(entity_type,entity_id,action,actor_id,actor_name,previous_data,new_data)
  values('cyber_risk',r.id::text,'delete',actor,(select display_name from public.profiles where user_id=actor),
    jsonb_build_object('risk_code',r.risk_code,'risk_status',r.risk_status,'risk_method',r.risk_method,'is_test',r.is_test),
    jsonb_build_object('reason',btrim(p_reason),'recoverable',true));
end $$;

create function private.restore_cyber_risk(p_id bigint,p_deleted_at timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare r public.cyber_risks%rowtype; actor uuid:=auth.uid();
begin
  if actor is null or coalesce(private.current_user_role(),'') <> 'admin' then
    raise exception 'risk_delete_forbidden' using errcode='42501';
  end if;
  select * into r from public.cyber_risks where id=p_id for update;
  if not found or r.deleted_at is null or r.deleted_at is distinct from p_deleted_at then
    raise exception 'risk_delete_conflict' using errcode='40001';
  end if;
  update public.cyber_risks set deleted_at=null,deleted_by=null,deletion_reason=null where id=r.id;
  insert into public.grc_audit_events(entity_type,entity_id,action,actor_id,actor_name,previous_data,new_data)
  values('cyber_risk',r.id::text,'restore',actor,(select display_name from public.profiles where user_id=actor),
    jsonb_build_object('risk_code',r.risk_code,'reason',r.deletion_reason,'deleted_at',r.deleted_at),
    jsonb_build_object('restored',true));
end $$;
create function private.list_deleted_cyber_risks()
returns table(id bigint,risk_code text,risk_title text,deleted_at timestamptz,deletion_reason text)
language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or coalesce(private.current_user_role(),'') <> 'admin' then
    raise exception 'risk_delete_forbidden' using errcode='42501';
  end if;
  return query select r.id,r.risk_code,coalesce(r.risk_title,left(r.risk_description,200)),r.deleted_at,r.deletion_reason
  from public.cyber_risks r where r.deleted_at is not null order by r.deleted_at desc,r.id desc;
end $$;
revoke all on function private.archive_cyber_risk(bigint,timestamptz,text,text),private.restore_cyber_risk(bigint,timestamptz),private.list_deleted_cyber_risks() from public,anon,authenticated;
grant execute on function private.archive_cyber_risk(bigint,timestamptz,text,text),private.restore_cyber_risk(bigint,timestamptz),private.list_deleted_cyber_risks() to authenticated;

create function public.archive_cyber_risk(p_id bigint,p_updated_at timestamptz,p_code text,p_reason text)
returns void language sql security invoker set search_path='' as $$
  select private.archive_cyber_risk(p_id,p_updated_at,p_code,p_reason)
$$;
create function public.restore_cyber_risk(p_id bigint,p_deleted_at timestamptz)
returns void language sql security invoker set search_path='' as $$
  select private.restore_cyber_risk(p_id,p_deleted_at)
$$;
create function public.list_deleted_cyber_risks()
returns table(id bigint,risk_code text,risk_title text,deleted_at timestamptz,deletion_reason text)
language sql stable security invoker set search_path='' as $$
  select * from private.list_deleted_cyber_risks()
$$;
revoke all on function public.archive_cyber_risk(bigint,timestamptz,text,text),public.restore_cyber_risk(bigint,timestamptz),public.list_deleted_cyber_risks() from public,anon,authenticated;
grant execute on function public.archive_cyber_risk(bigint,timestamptz,text,text),public.restore_cyber_risk(bigint,timestamptz),public.list_deleted_cyber_risks() to authenticated;

-- Reject new links to a removed risk (including stale client sessions).
create function private.guard_live_risk_link() returns trigger
language plpgsql security definer set search_path='' as $$
declare removed timestamptz;
begin
 if new.risk_id is null then return new; end if;
 select deleted_at into removed from public.cyber_risks where id=new.risk_id for key share;
 if removed is not null then raise exception 'risk_delete_linked' using errcode='23514'; end if;
 return new;
end $$;
revoke all on function private.guard_live_risk_link() from public,anon,authenticated;
create trigger risk_live_link_guard before insert or update of risk_id on public.applied_risk_guards for each row execute function private.guard_live_risk_link();
create trigger risk_live_link_guard before insert or update of risk_id on public.applied_risk_treatments for each row execute function private.guard_live_risk_link();
create trigger risk_live_link_guard before insert or update of risk_id on public.applied_risk_reassessments for each row execute function private.guard_live_risk_link();
create trigger risk_live_link_guard before insert or update of risk_id on public.crypto_assessments for each row execute function private.guard_live_risk_link();
create trigger risk_live_link_guard before insert or update of risk_id on public.grc_findings for each row execute function private.guard_live_risk_link();

-- The executive report uses NFCRM exclusively. Legacy scores remain in the register
-- and are counted as awaiting reassessment, never silently reclassified.
create or replace function private.risk_dashboard_metrics(r public.cyber_risks)
returns table(active boolean,is_test boolean,residual_available boolean,residual_high boolean,latest_high boolean)
language sql stable set search_path='' as $$
  with score as (
    select case when r.risk_method='nfcrm_1_2025' and r.residual_verified_at is not null
      and (r.current_assessed_at is null or r.residual_verified_at>=r.current_assessed_at)
      then r.residual_likelihood*r.residual_impact end as residual,
      case when r.risk_method='nfcrm_1_2025' then r.inherent_likelihood*r.inherent_impact end as inherent
  )
  select r.risk_status<>'closed' and r.deleted_at is null,r.is_test,score.residual is not null,
    coalesce(score.residual>=15,false),coalesce(coalesce(score.residual,score.inherent)>=15,false) from score
$$;
insert into public.cyber_risk_dashboard_history(risk_id,active,is_test,residual_available,residual_high,latest_high)
select r.id,m.* from public.cyber_risks r cross join lateral private.risk_dashboard_metrics(r) m;
