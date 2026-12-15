-- Separate actual/test TPRM records; preserve all existing records and RLS.
alter table public.third_parties add column if not exists is_test boolean not null default false;
comment on column public.third_parties.is_test is 'Test records and associated assessment cycles are excluded from actual governance reports.';
CREATE OR REPLACE FUNCTION private.guard_third_party_service_header()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op='INSERT' then
    if new.service_stage is null or length(btrim(coalesce(new.relationship_owner,''))) not between 2 and 200
    then raise exception 'tprm_service' using errcode='23514'; end if;
    new.service_code := 'TPS-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
    new.inherent_risk_score := null; new.residual_risk_score := null;
    new.likelihood := null; new.impact := null; new.control_effectiveness := null;
    new.assessment_status := 'draft'; new.decision := 'pending';
    new.created_at := clock_timestamp();
  else
    -- Classification is fixed once a service has a workflow or linked risk.
    if new.is_test is distinct from old.is_test then
      if to_jsonb(new)-array['is_test','updated_at'] is distinct from to_jsonb(old)-array['is_test','updated_at']
        or exists(select 1 from public.third_party_service_assessments a where a.service_id=old.id)
        or exists(select 1 from public.cyber_risks r where r.source_service_id=old.id)
        or (auth.uid() is not null and private.current_user_role() is distinct from 'admin')
      then raise exception 'tprm_test_link' using errcode='23514'; end if;
      new.updated_at := clock_timestamp();
      return new;
    end if;
    -- Legacy assessment numbers and decisions are preserved, not edited through the header.
    if row(new.assessment_status,new.decision,new.inherent_risk_score,new.residual_risk_score,
        new.control_effectiveness,new.likelihood,new.impact,new.risk_scenario,new.risk_treatment,
        new.treatment_plan,new.next_review_date,new.created_by,new.created_at,new.service_code)
       is distinct from row(old.assessment_status,old.decision,old.inherent_risk_score,old.residual_risk_score,
        old.control_effectiveness,old.likelihood,old.impact,old.risk_scenario,old.risk_treatment,
        old.treatment_plan,old.next_review_date,old.created_by,old.created_at,old.service_code)
    then raise exception 'tprm_legacy_read_only' using errcode='23514'; end if;
    if new.service_stage is null or length(btrim(coalesce(new.relationship_owner,''))) not between 2 and 200
    then raise exception 'tprm_service' using errcode='23514'; end if;
    if exists(select 1 from public.third_party_service_assessments a where a.service_id=old.id and a.state='submitted')
       and to_jsonb(new)-'updated_at' is distinct from to_jsonb(old)-'updated_at'
    then raise exception 'tprm_submission_locked' using errcode='23514'; end if;
  end if;
  new.updated_at := clock_timestamp();
  return new;
end $function$;

-- A linked risk must exist in the same data scope. Existing role and workflow guards stay intact.
create or replace function private.tprm_check_linked_risk_scope()
returns trigger language plpgsql set search_path='' as $$
declare service_test boolean; ref text;
begin
  select p.is_test into service_test from public.third_parties p where p.id=new.service_id;
  if not found then raise exception 'tprm_test_link' using errcode='23514'; end if;
  if new.scope ? 'service_review' then
    for ref in select new.scope->'service_review'->>'primaryRegisterId'
      union select r->>'registerId' from jsonb_array_elements(new.scope->'service_review'->'risks') r
    loop
      if coalesce(ref,'')<>'' and not exists(select 1 from public.cyber_risks where id=ref::bigint and is_test=service_test and deleted_at is null)
      then raise exception 'tprm_test_link' using errcode='23514'; end if;
    end loop;
  end if;
  return new;
end $$;
create trigger zzzz_tprm_scope_link before insert or update on public.third_party_service_assessments
for each row execute function private.tprm_check_linked_risk_scope();

create or replace function private.risk_check_service_scope()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.source_service_id is not null and not exists(select 1 from public.third_parties p where p.id=new.source_service_id and p.is_test=new.is_test)
  then raise exception 'tprm_test_link' using errcode='23514'; end if;
  if tg_op='UPDATE' and new.is_test is distinct from old.is_test and exists(
    select 1 from public.third_party_service_assessments a
      join public.third_parties p on p.id=a.service_id
    where p.is_test<>new.is_test and
      (a.scope->'service_review'->>'primaryRegisterId'=new.id::text or exists(
        select 1 from jsonb_array_elements(coalesce(a.scope->'service_review'->'risks','[]'::jsonb)) risk
        where risk->>'registerId'=new.id::text)))
  then raise exception 'tprm_test_link' using errcode='23514'; end if;
  return new;
end $$;
create trigger zzzz_risk_service_scope before insert or update of source_service_id,is_test on public.cyber_risks
for each row execute function private.risk_check_service_scope();

-- The three CIA dimensions determine the highest impact. This is the entity's conservative scoring implementation.
create or replace function private.tprm_cia_valid(v jsonb, impact integer)
returns boolean language sql immutable set search_path='' as $$
  select case when jsonb_typeof(v)='object'
      and coalesce(v->>'confidentiality','') ~ '^[1-5]$'
      and coalesce(v->>'integrity','') ~ '^[1-5]$'
      and coalesce(v->>'availability','') ~ '^[1-5]$'
    then impact is not null and impact=greatest((v->>'confidentiality')::integer,(v->>'integrity')::integer,(v->>'availability')::integer)
    else false end
$$;
create or replace function private.tprm_check_governance()
returns trigger language plpgsql set search_path='' as $$
declare hosting text:=new.scope->>'sensitive_hosting_type';
begin
  if new.state in ('submitted','decided') then
    if new.scope->'service_review' is null then raise exception 'service_review_scope' using errcode='23514'; end if;
    if not private.tprm_cia_valid(new.scope->'inherent_cia',new.inherent_impact)
      or (new.verified_impact is not null and not private.tprm_cia_valid(new.scope->'residual_cia',new.verified_impact))
    then raise exception 'tpra_cia' using errcode='23514'; end if;
    if new.scope->>'sensitive'='true' and new.scope->>'cloud'='true' then
      if coalesce(hosting,'') not in ('entity_dc','nic','sovereign','other')
        or (new.state='decided' and new.decision in ('approved','conditional') and hosting='other')
      then raise exception 'tpra_sensitive_hosting' using errcode='23514'; end if;
    end if;
  end if;
  return new;
end $$;
create trigger zzzzz_tprm_governance before insert or update on public.third_party_service_assessments
for each row execute function private.tprm_check_governance();
revoke all on function private.tprm_check_linked_risk_scope() from public,anon;
revoke all on function private.risk_check_service_scope() from public,anon;
revoke all on function private.tprm_cia_valid(jsonb,integer) from public,anon;
grant execute on function private.tprm_cia_valid(jsonb,integer) to authenticated;
revoke all on function private.tprm_check_governance() from public,anon;

