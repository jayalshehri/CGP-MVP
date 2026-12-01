begin;
set local lock_timeout='8s';

-- A published assessment is kept on the existing risk record. No baseline rows are rewritten.
alter table public.cyber_risks
 add column current_likelihood smallint check(current_likelihood between 1 and 5),
 add column current_impact smallint check(current_impact between 1 and 5),
 add column current_basis text,
 add column current_assessed_at timestamptz,
 add column target_likelihood smallint check(target_likelihood between 1 and 5),
 add column target_impact smallint check(target_impact between 1 and 5),
 add column residual_verified_at timestamptz,
 add column inherent_override_reason text,
 add constraint cyber_risk_current_complete check (
  (current_likelihood is null and current_impact is null and nullif(btrim(current_basis),'') is null) or
  (current_likelihood is not null and current_impact is not null and nullif(btrim(current_basis),'') is not null)),
 add constraint cyber_risk_target_complete check ((target_likelihood is null)=(target_impact is null));

create function private.risk_register_guard() returns trigger
language plpgsql set search_path='' as $$
declare changed_residual boolean;
begin
 if tg_op='UPDATE' then
  if new.identification_date is distinct from old.identification_date
    and (new.identification_date>(now() at time zone 'Asia/Riyadh')::date
      or new.assessment_date<new.identification_date)
  then raise exception 'risk_dates' using errcode='23514'; end if;
  if old.risk_status in ('accepted','closed') and new.risk_status=old.risk_status
    and row(new.current_likelihood,new.current_impact,new.current_basis,new.target_likelihood,new.target_impact,new.inherent_override,new.inherent_override_reason)
      is distinct from row(old.current_likelihood,old.current_impact,old.current_basis,old.target_likelihood,old.target_impact,old.inherent_override,old.inherent_override_reason)
  then raise exception 'status_transition' using errcode='23514'; end if;
  if row(new.inherent_override,new.inherent_override_reason) is distinct from row(old.inherent_override,old.inherent_override_reason)
    and new.inherent_override is not null and new.inherent_override<>'not_applicable'
    and nullif(btrim(new.inherent_override_reason),'') is null
  then raise exception 'risk_override_reason' using errcode='23514'; end if;
  changed_residual:=row(new.residual_likelihood,new.residual_impact,new.residual_risk_description,new.treatment_result)
    is distinct from row(old.residual_likelihood,old.residual_impact,old.residual_risk_description,old.treatment_result);
  if new.current_likelihood is null then new.current_assessed_at:=null;
  elsif row(new.current_likelihood,new.current_impact,new.current_basis,new.current_assessed_at) is distinct from
        row(old.current_likelihood,old.current_impact,old.current_basis,old.current_assessed_at)
  then new.current_assessed_at:=clock_timestamp(); end if;
  if new.risk_status<>old.risk_status and new.risk_status in ('accepted','closed')
    and (new.residual_verified_at is null or new.current_assessed_at>new.residual_verified_at)
  then raise exception 'risk_closure' using errcode='23514'; end if;
  -- Stamp a documented reassessment in the database, not from a supplied client timestamp.
  if new.residual_likelihood is null or new.risk_method<>'nfcrm_1_2025' then
    new.residual_verified_at:=null;
  elsif changed_residual or new.residual_verified_at is distinct from old.residual_verified_at then
    if nullif(btrim(new.treatment_result),'') is null or nullif(btrim(new.residual_risk_description),'') is null
    then raise exception 'risk_assessment' using errcode='23514'; end if;
    new.residual_verified_at:=clock_timestamp();
  end if;
 else
  if new.identification_date>(now() at time zone 'Asia/Riyadh')::date then
    raise exception 'risk_dates' using errcode='23514';
  end if;
  new.residual_verified_at:=null;
  if new.current_likelihood is not null then new.current_assessed_at:=clock_timestamp(); end if;
 end if;
 return new;
end $$;
create trigger risk_register_v2_guard before insert or update on public.cyber_risks
 for each row execute function private.risk_register_guard();

create function private.risk_register_audit() returns trigger
language plpgsql security definer set search_path='' as $$
declare before_doc jsonb; after_doc jsonb; who uuid:=auth.uid();
begin
 before_doc:=jsonb_build_object('risk_code',old.risk_code,'risk_method',old.risk_method,
  'inherent_likelihood',old.inherent_likelihood,'inherent_impact',old.inherent_impact,'inherent_override',old.inherent_override,
  'inherent_override_reason',old.inherent_override_reason,'current_likelihood',old.current_likelihood,'current_impact',old.current_impact,
  'current_assessed_at',old.current_assessed_at,'current_basis',old.current_basis,'target_likelihood',old.target_likelihood,'target_impact',old.target_impact,
  'residual_likelihood',old.residual_likelihood,'residual_impact',old.residual_impact,
  'residual_risk_description',old.residual_risk_description,'treatment_result',old.treatment_result,'residual_verified_at',old.residual_verified_at);
 after_doc:=jsonb_build_object('risk_code',new.risk_code,'risk_method',new.risk_method,
  'inherent_likelihood',new.inherent_likelihood,'inherent_impact',new.inherent_impact,'inherent_override',new.inherent_override,
  'inherent_override_reason',new.inherent_override_reason,'current_likelihood',new.current_likelihood,'current_impact',new.current_impact,
  'current_assessed_at',new.current_assessed_at,'current_basis',new.current_basis,'target_likelihood',new.target_likelihood,'target_impact',new.target_impact,
  'residual_likelihood',new.residual_likelihood,'residual_impact',new.residual_impact,
  'residual_risk_description',new.residual_risk_description,'treatment_result',new.treatment_result,'residual_verified_at',new.residual_verified_at);
 if before_doc is distinct from after_doc then
  insert into public.grc_audit_events(entity_type,entity_id,action,actor_id,actor_name,previous_data,new_data)
  values('cyber_risk_assessment',new.id::text,'update',who,(select display_name from public.profiles where user_id=who),before_doc,after_doc);
 end if;
 return new;
end $$;
revoke all on function private.risk_register_audit() from public,anon,authenticated;
create trigger risk_register_v2_audit after update on public.cyber_risks
 for each row execute function private.risk_register_audit();
create policy risk_register_assessment_audit_read on public.grc_audit_events for select to authenticated
 using(entity_type='cyber_risk_assessment' and (select private.current_user_role()) in ('admin','cybersecurity_team'));

-- Publish only an independently verified project decision, in the same transaction as the review.
-- Merely completing a project requirement never changes the register.
create function private.publish_verified_risk_review() returns trigger
language plpgsql security definer set search_path='' as $$
declare r public.cyber_risks;
begin
 select * into r from public.cyber_risks where id=new.risk_id for update;
 if not found or r.risk_method<>'nfcrm_1_2025' or r.risk_status not in ('open','treatment_in_progress')
 then raise exception 'risk_reassessment_locked' using errcode='23514'; end if;
 update public.cyber_risks set
  residual_likelihood=new.residual_likelihood,residual_impact=new.residual_impact,
  residual_risk_description=new.reason,
  treatment_result='إعادة تقييم موثّقة بدليل #'||new.evidence_id::text,
  last_assessment_date=(new.reviewed_at at time zone 'Asia/Riyadh')::date,
  residual_verified_at=clock_timestamp()
 where id=r.id;
 return new;
end $$;
revoke all on function private.publish_verified_risk_review() from public,anon,authenticated;
create trigger publish_verified_risk_review after insert on public.applied_risk_reassessments
 for each row execute function private.publish_verified_risk_review();

-- Amend only the reviewed-risk branch of the existing command and keep its independent evidence checks.
do $$
declare src text:=pg_get_functiondef('private.assurance_command(text,jsonb)'::regprocedure);
before_part text:=$s$select * into r from public.cyber_risks where id=rid for share;
  select * into tr from public.applied_risk_treatments where id=k and risk_id=rid and removed_at is null for share;
  if not found or r.risk_method is distinct from 'nfcrm_1_2025' or r.residual_likelihood is null or r.residual_impact is null$s$;
after_part text:=$s$select * into r from public.cyber_risks where id=rid for update;
  select * into tr from public.applied_risk_treatments where id=k and risk_id=rid and removed_at is null for share;
  if not found or r.risk_method is distinct from 'nfcrm_1_2025'
    or r.risk_status not in ('open','treatment_in_progress') or r.inherent_likelihood is null
    or nullif(btrim(r.treatment_description),'') is null$s$;
before_values text:=$s$values(rid,k,sid,r.residual_likelihood,r.residual_impact,(d->>'target_likelihood')::smallint,(d->>'target_impact')::smallint,$s$;
after_values text:=$s$values(rid,k,sid,case when r.current_likelihood is not null and (r.residual_verified_at is null or r.current_assessed_at>r.residual_verified_at)
      then r.current_likelihood else coalesce(r.residual_likelihood,r.current_likelihood,r.inherent_likelihood) end,
   case when r.current_impact is not null and (r.residual_verified_at is null or r.current_assessed_at>r.residual_verified_at)
      then r.current_impact else coalesce(r.residual_impact,r.current_impact,r.inherent_impact) end,(d->>'target_likelihood')::smallint,(d->>'target_impact')::smallint,$s$;
begin
 if strpos(src,before_part)=0 or strpos(src,before_values)=0 then raise exception 'assurance_command_version_mismatch'; end if;
 execute replace(replace(src,before_part,after_part),before_values,after_values);
end $$;
commit;
