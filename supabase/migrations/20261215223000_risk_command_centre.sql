-- Governance metadata is additive; no risk record or existing assessment is deleted.
alter table public.cyber_risks
  add column is_test boolean not null default false,
  add column responsible_department text check (responsible_department is null or length(btrim(responsible_department)) between 1 and 200),
  add column assessment_trigger text check (assessment_trigger in ('technical_project','major_change','third_party','new_service','periodic_review','incident','other')),
  add column trigger_reference text check (trigger_reference is null or length(btrim(trigger_reference)) between 1 and 300),
  add constraint cyber_risk_trigger_reference check (assessment_trigger not in ('technical_project','major_change','third_party','new_service') or nullif(btrim(trigger_reference),'') is not null);

-- Exclude only unambiguous test titles. Admin can reverse the classification at any time.
update public.cyber_risks set is_test=true
where lower(btrim(coalesce(nullif(risk_title,''),risk_description))) in ('test','tests','test test','تست')
   or risk_title like 'اختبار مدار %';

-- Append-only history of formally approved thresholds. No presumed threshold.
create table public.cyber_risk_appetite (
  id bigint generated always as identity primary key,
  max_score smallint not null check (max_score in (2,7,14,19,25)),
  approval_reference text not null check (length(btrim(approval_reference)) between 1 and 300),
  approved_on date not null check (approved_on <= (now() at time zone 'Asia/Riyadh')::date),
  recorded_by uuid not null default auth.uid(),
  recorded_at timestamptz not null default now()
);
alter table public.cyber_risk_appetite enable row level security;
revoke all on public.cyber_risk_appetite from anon, authenticated;
grant select, insert(max_score,approval_reference,approved_on) on public.cyber_risk_appetite to authenticated;
grant usage on sequence public.cyber_risk_appetite_id_seq to authenticated;
create policy risk_appetite_read on public.cyber_risk_appetite for select to authenticated
  using ((select private.current_user_role()) in ('admin','cybersecurity_team','cyber_director'));
create policy risk_appetite_record on public.cyber_risk_appetite for insert to authenticated
  with check ((select private.current_user_role())='admin' and recorded_by=(select auth.uid()));

create function private.guard_risk_command_centre() returns trigger
language plpgsql set search_path='' as $$
declare threshold smallint;
begin
  if (case when tg_op='INSERT' then new.is_test else new.is_test is distinct from old.is_test end)
     and auth.uid() is not null and coalesce(private.current_user_role(),'') <> 'admin'
  then raise exception 'risk_test_admin' using errcode='23514'; end if;
  if tg_op='UPDATE' and new.risk_status='closed' and old.risk_status<>'closed' then
    if auth.uid() is not null and coalesce(private.current_user_role(),'') not in ('admin','cybersecurity_team') then
      raise exception 'risk_closure' using errcode='23514';
    end if;
    select a.max_score into threshold from public.cyber_risk_appetite a order by a.id desc limit 1;
    if threshold is null then raise exception 'risk_appetite_missing' using errcode='23514'; end if;
    if new.residual_likelihood is null or new.residual_impact is null
       or new.residual_likelihood * new.residual_impact > threshold then
      raise exception 'risk_appetite_exceeded' using errcode='23514';
    end if;
  end if;
  return new;
end $$;
revoke all on function private.guard_risk_command_centre() from public,anon,authenticated;
create trigger risk_command_centre_guard before insert or update on public.cyber_risks
for each row execute function private.guard_risk_command_centre();

-- Historical snapshots contain scores and status only, never descriptions or evidence.
create table public.cyber_risk_dashboard_history (
  id bigint generated always as identity primary key,
  risk_id bigint not null references public.cyber_risks(id) on delete cascade,
  recorded_at timestamptz not null default clock_timestamp(),
  active boolean not null,
  is_test boolean not null,
  residual_available boolean not null,
  residual_high boolean not null,
  latest_high boolean not null
);
create index cyber_risk_dashboard_history_risk_time_idx on public.cyber_risk_dashboard_history(risk_id,recorded_at desc,id desc);
alter table public.cyber_risk_dashboard_history enable row level security;
revoke all on public.cyber_risk_dashboard_history from anon,authenticated;
grant select on public.cyber_risk_dashboard_history to authenticated;
create policy risk_dashboard_history_read on public.cyber_risk_dashboard_history for select to authenticated
using (exists (select 1 from public.cyber_risks r where r.id=cyber_risk_dashboard_history.risk_id));

create function private.risk_dashboard_metrics(r public.cyber_risks)
returns table(active boolean,is_test boolean,residual_available boolean,residual_high boolean,latest_high boolean)
language sql stable set search_path='' as $$
  with score as (
    select case when r.risk_method='nfcrm_1_2025'
      then case when r.residual_verified_at is not null and (r.current_assessed_at is null or r.residual_verified_at>=r.current_assessed_at)
        then r.residual_likelihood*r.residual_impact end
      else case when r.current_assessed_at is null or r.residual_verified_at>=r.current_assessed_at
        then r.residual_likelihood*r.residual_impact end end as residual,
      r.inherent_likelihood*r.inherent_impact as inherent,
      case when r.risk_method='nfcrm_1_2025' then 15 else 11 end as high_min
  )
  select r.risk_status<>'closed',r.is_test,score.residual is not null,
    coalesce(score.residual>=score.high_min,false),
    coalesce(coalesce(score.residual,score.inherent)>=score.high_min,false) from score
$$;
revoke all on function private.risk_dashboard_metrics(public.cyber_risks) from public,anon,authenticated;

-- Record the actual state from today, rather than manufacturing historical scores.
insert into public.cyber_risk_dashboard_history(risk_id,active,is_test,residual_available,residual_high,latest_high)
select r.id,m.* from public.cyber_risks r cross join lateral private.risk_dashboard_metrics(r) m;

create function private.snapshot_risk_dashboard() returns trigger
language plpgsql security definer set search_path='' as $$
declare a record; b record;
begin
  select * into a from private.risk_dashboard_metrics(new);
  if tg_op='UPDATE' then
    select * into b from private.risk_dashboard_metrics(old);
    if a is not distinct from b then return new; end if;
  end if;
  insert into public.cyber_risk_dashboard_history(risk_id,active,is_test,residual_available,residual_high,latest_high)
  values(new.id,a.active,a.is_test,a.residual_available,a.residual_high,a.latest_high);
  return new;
end $$;
revoke all on function private.snapshot_risk_dashboard() from public,anon,authenticated;
create trigger risk_dashboard_snapshot after insert or update on public.cyber_risks
for each row execute function private.snapshot_risk_dashboard();

-- Scoped, invoker-security monthly point-in-time report. Null means no captured history.
create function public.cyber_risk_dashboard_trend(p_risk_id bigint default null,p_asset_id bigint default null)
returns table(month text,active integer,latest_high integer,residual_high integer,pending integer)
language sql stable security invoker set search_path='' as $$
with months as (
  select m::date as month, least((m+interval '1 month') at time zone 'Asia/Riyadh',now()) as cutoff
  from generate_series(date_trunc('month',now() at time zone 'Asia/Riyadh')-interval '5 months',
    date_trunc('month',now() at time zone 'Asia/Riyadh'),interval '1 month') m
), scoped as (
  select r.id from public.cyber_risks r
  where not r.is_test and (p_risk_id is null or r.id=p_risk_id) and (p_asset_id is null or r.asset_id=p_asset_id)
), points as (
  select m.month,h.* from months m
  join lateral (
    select distinct on (x.risk_id) x.* from public.cyber_risk_dashboard_history x join scoped s on s.id=x.risk_id
    where x.recorded_at<=m.cutoff order by x.risk_id,x.recorded_at desc,x.id desc
  ) h on true
)
select to_char(m.month,'YYYY-MM'),
  case when count(p.id)>0 then count(*) filter(where p.active and not p.is_test)::int end,
  case when count(p.id)>0 then count(*) filter(where p.active and not p.is_test and p.latest_high)::int end,
  case when count(p.id)>0 then count(*) filter(where p.active and not p.is_test and p.residual_high)::int end,
  case when count(p.id)>0 then count(*) filter(where p.active and not p.is_test and not p.residual_available)::int end
from months m left join points p on p.month=m.month group by m.month order by m.month
$$;
revoke all on function public.cyber_risk_dashboard_trend(bigint,bigint) from public,anon;
grant execute on function public.cyber_risk_dashboard_trend(bigint,bigint) to authenticated;
