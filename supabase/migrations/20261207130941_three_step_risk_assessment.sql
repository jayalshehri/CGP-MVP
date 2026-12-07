set local lock_timeout = '5s';

-- Project evidence reviews can now publish a residual assessment without a target.
alter table public.applied_risk_reassessments
  alter column target_likelihood drop not null,
  alter column target_impact drop not null,
  add constraint reassessment_target_pair check ((target_likelihood is null) = (target_impact is null));

-- Applies to direct register saves and to residuals published by project reviews.
create function private.require_risk_treatment_owner() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.risk_method = 'nfcrm_1_2025' and new.residual_likelihood is not null
     and (new.inherent_likelihood is null or new.treatment_type is null
       or nullif(btrim(new.treatment_description),'') is null
       or nullif(btrim(new.treatment_owner),'') is null) then
    raise exception 'risk_assessment' using errcode='23514';
  end if;
  return new;
end $$;
create trigger risk_residual_requires_treatment before insert or update of
  residual_likelihood, residual_impact, residual_verified_at, treatment_owner, treatment_description, treatment_type
on public.cyber_risks for each row execute function private.require_risk_treatment_owner();
