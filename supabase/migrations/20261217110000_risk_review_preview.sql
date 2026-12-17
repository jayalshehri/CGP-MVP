-- Preview, additive. Keep existing grants and RLS on risks, actions and audit.
alter table public.cyber_risks
 add column request_actor uuid,
 add column request_limit_id bigint,
 add column review_outcome text check(review_outcome in ('confirmed','reassess','returned')),
 add column review_comment text check(length(review_comment)<=1500),
 add column reviewed_on date,
 add column review_actor uuid,
 add column review_seq integer not null default 0,
 add column treatment_epoch timestamptz,
 add column sensitive_system boolean not null default false;
alter table public.cyber_risk_actions add column submitted_actor uuid;
create function private.risk_action_separation() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' then new.submitted_actor:=null;return new;end if;
 new.submitted_actor:=old.submitted_actor;
 if new.state='submitted' and old.state='in_progress' then new.submitted_actor:=auth.uid();end if;
 if new.state='verified' and old.state='submitted' then
  if old.submitted_actor is null or auth.uid() is null or old.submitted_actor=auth.uid()
   or row(new.description,new.owner,new.evidence_reference,new.due_on) is distinct from row(old.description,old.owner,old.evidence_reference,old.due_on)
  then raise exception 'risk_independent_verification';end if;
 end if;
 return new;
end $$;
create trigger z_action_separation before insert or update on public.cyber_risk_actions for each row execute function private.risk_action_separation();

-- Read all relevant actions even when a team's action SELECT policy hides them.
-- No public RPC, no elevated writes, and never return other records.
create function private.risk_review_gate() returns trigger language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); today date:=(now() at time zone 'Asia/Riyadh')::date;
 lim public.cyber_risk_appetite%rowtype; changed boolean; proposed integer; original integer;
begin
 if tg_op='INSERT' then
  if new.decision_requested_at is not null or new.risk_status='accepted' or new.residual_likelihood*new.residual_impact<new.inherent_likelihood*new.inherent_impact then raise exception 'risk_separate_review';end if;
  new.treatment_epoch:=clock_timestamp();new.request_actor:=null;new.request_limit_id:=null;new.review_seq:=0;new.review_actor:=null;new.reviewed_on:=null;new.review_comment:=null;new.review_outcome:=null;
  return new;
 end if;
 new.treatment_epoch:=old.treatment_epoch;
 if row(new.treatment_description,new.treatment_type,new.asset_id,new.inherent_likelihood,new.inherent_impact,new.inherent_cia) is distinct from row(old.treatment_description,old.treatment_type,old.asset_id,old.inherent_likelihood,old.inherent_impact,old.inherent_cia) then
  new.treatment_epoch:=clock_timestamp();
 end if;
 new.review_actor:=old.review_actor;new.reviewed_on:=old.reviewed_on;
 new.request_actor:=old.request_actor;new.request_limit_id:=old.request_limit_id;
 if new.review_seq is distinct from old.review_seq then
  if actor is null or new.review_seq<>old.review_seq+1 or old.risk_status='closed' or new.risk_status<>old.risk_status or new.review_outcome is null or nullif(trim(new.review_comment),'') is null
   or new.next_review_date is null or new.next_review_date<=today or (new.sensitive_system and new.next_review_date>(today+interval '1 month')::date)
  then raise exception 'risk_review_invalid';end if;
  new.review_actor:=actor;new.reviewed_on:=today;
  if new.review_outcome='returned' then
   if old.decision_requested_at is null or old.risk_status='accepted' or actor=old.request_actor or not exists(select 1 from public.profiles p where p.user_id=actor and p.is_active and p.cyber_active and p.cyber_role='admin' and p.role='admin') then raise exception 'risk_independent_review';end if;
   new.decision_requested_at:=null;new.decision_request_note:=null;
  end if;
 elsif row(new.review_comment,new.review_outcome) is distinct from row(old.review_comment,old.review_outcome) then raise exception 'risk_review_invalid';
 end if;
 changed:=row(new.asset_id,new.risk_description,new.risk_owner,new.inherent_likelihood,new.inherent_impact,new.inherent_cia,new.treatment_type,new.treatment_description,new.treatment_owner,new.residual_likelihood,new.residual_impact,new.residual_cia,new.residual_verified_at,new.is_test,new.sensitive_system)
 is distinct from row(old.asset_id,old.risk_description,old.risk_owner,old.inherent_likelihood,old.inherent_impact,old.inherent_cia,old.treatment_type,old.treatment_description,old.treatment_owner,old.residual_likelihood,old.residual_impact,old.residual_cia,old.residual_verified_at,old.is_test,old.sensitive_system);
 proposed:=new.residual_likelihood*new.residual_impact;original:=new.inherent_likelihood*new.inherent_impact;
 if proposed is not null and (changed or new.risk_status is distinct from old.risk_status and new.risk_status in ('closed','accepted')) then
  if exists(select 1 from public.cyber_risk_actions a where a.risk_id=new.id and a.state<>'verified') then raise exception 'risk_actions_pending';end if;
  if proposed<greatest(original,old.residual_likelihood*old.residual_impact)
   and not exists(select 1 from public.cyber_risk_actions a where a.risk_id=new.id and a.state='verified' and a.submitted_actor<>a.verified_by and a.verified_at>=coalesce(new.treatment_epoch,'-infinity'::timestamptz) and nullif(trim(a.review_note),'') is not null and nullif(trim(a.evidence_reference),'') is not null)
   then raise exception 'risk_effectiveness_required';end if;
 end if;
 if new.risk_status='accepted' and old.risk_status<>'accepted' then
  select * into lim from public.cyber_risk_appetite order by id desc limit 1;
  if actor is null or old.request_actor is null or old.request_actor=actor or old.decision_requested_at is null or changed
   or new.decision_requested_at is distinct from old.decision_requested_at or new.decision_request_note is distinct from old.decision_request_note
   or new.decision_review_date is null or new.decision_review_date<=today or new.decision_approved_on<(old.decision_requested_at at time zone 'Asia/Riyadh')::date
   or not exists(select 1 from public.profiles p where p.user_id=actor and p.is_active and p.cyber_active and p.cyber_role='admin' and p.role='admin')
  then raise exception 'risk_independent_review';end if;
  if not new.is_test and (lim.id is null or old.request_limit_id is distinct from lim.id or proposed is null or proposed>lim.max_score) then raise exception 'risk_limit_review';end if;
 elsif new.decision_requested_at is distinct from old.decision_requested_at and new.decision_requested_at is not null then
  if actor is null or changed or new.review_seq<>old.review_seq then raise exception 'risk_separate_review';end if;
  select * into lim from public.cyber_risk_appetite order by id desc limit 1;
  if not new.is_test and (lim.id is null or proposed is null or proposed>lim.max_score) then raise exception 'risk_limit_review';end if;
  new.request_actor:=actor;new.request_limit_id:=lim.id;
 elsif old.risk_status not in ('accepted','closed') and (changed or new.decision_request_note is distinct from old.decision_request_note or (new.review_seq<>old.review_seq and new.review_outcome='reassess')) then
  new.decision_requested_at:=null;new.decision_request_note:=null;
 end if;
 if new.decision_requested_at is null then new.request_actor:=null;new.request_limit_id:=null;end if;
 return new;
end $$;
create trigger z_risk_review_gate before insert or update on public.cyber_risks for each row execute function private.risk_review_gate();
create function private.risk_review_history() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if row(old.review_seq,old.sensitive_system,old.risk_status,old.treatment_description,old.risk_owner,old.decision_reference,old.decision_requested_at)
 is distinct from row(new.review_seq,new.sensitive_system,new.risk_status,new.treatment_description,new.risk_owner,new.decision_reference,new.decision_requested_at) then
 insert into public.grc_audit_events(entity_type,entity_id,action,actor_id,actor_name,previous_data,new_data)
 select 'cyber_risk_review',new.id::text,'update',auth.uid(),(select display_name from public.profiles where user_id=auth.uid()),
 jsonb_object_agg(k,to_jsonb(old)->k),jsonb_object_agg(k,to_jsonb(new)->k)
 from unnest(array['risk_status','review_seq','review_comment','review_outcome','reviewed_on','next_review_date','sensitive_system','risk_owner','treatment_description','decision_reference','decision_requested_at','request_limit_id']) k;
 end if;return new;
end $$;
create trigger risk_review_history after update on public.cyber_risks for each row execute function private.risk_review_history();
revoke all on function private.risk_review_gate(),private.risk_action_separation(),private.risk_review_history() from public,anon,authenticated;
