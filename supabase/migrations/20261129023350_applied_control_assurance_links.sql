begin;
set local lock_timeout='8s';

create table public.applied_controls (
 id bigint generated always as identity primary key,
 name_ar text not null check(length(btrim(name_ar)) between 1 and 180),
 implementation_scope text not null check(length(btrim(implementation_scope)) between 1 and 1200),
 owner_id uuid not null references public.profiles(user_id),
 implementation_state text not null default 'planned' check(implementation_state in ('planned','in_progress','implemented')),
 verification_state text not null default 'not_verified' check(verification_state in ('not_verified','verified','returned')),
 verification_date date,
 verification_reason text,
 reviewed_by uuid references public.profiles(user_id),
 review_due date not null,
 created_at timestamptz not null default now()
);
create index applied_controls_owner_idx on public.applied_controls(owner_id);
create table public.applied_assessments (
 id bigint generated always as identity primary key,
 assessment_item_id bigint not null references public.assessment_items(id) on delete restrict,
 applied_id bigint not null references public.applied_controls(id) on delete restrict,
 created_by uuid not null references public.profiles(user_id),
 removed_at timestamptz,
 created_at timestamptz not null default now()
);
create unique index applied_assessments_unique on public.applied_assessments(assessment_item_id,applied_id) where removed_at is null;
create table public.applied_evidence_uses (
 id bigint generated always as identity primary key,
 assessment_item_id bigint not null references public.assessment_items(id) on delete restrict,
 evidence_id bigint not null references public.evidence(id) on delete restrict,
 title text not null,
 evidence_version integer not null,
 evidence_from date,
 evidence_until date,
 evidence_date timestamptz,
 use_scope text not null check(length(btrim(use_scope)) between 1 and 1200),
 decision text not null default 'pending' check(decision in ('pending','sufficient','insufficient')),
 decision_reason text,
 reviewed_by uuid references public.profiles(user_id),
 reviewed_at timestamptz,
 created_by uuid not null references public.profiles(user_id),
 removed_at timestamptz,
 created_at timestamptz not null default now()
);
create unique index applied_evidence_unique on public.applied_evidence_uses(assessment_item_id,evidence_id) where removed_at is null;
create index applied_evidence_usage_idx on public.applied_evidence_uses(evidence_id,assessment_item_id);

create table public.applied_project_links (
 id bigint generated always as identity primary key,
 applied_id bigint not null references public.applied_controls(id) on delete restrict,
 project_id bigint not null,
 requirement_id bigint not null,
 created_by uuid not null references public.profiles(user_id),
 removed_at timestamptz,
 created_at timestamptz not null default now(),
 foreign key(project_id,requirement_id) references public.cybersecurity_project_requirements(project_id,requirement_id) on delete restrict
);
create unique index applied_project_unique on public.applied_project_links(project_id,requirement_id,applied_id) where removed_at is null;
create table public.applied_asset_links (
 id bigint generated always as identity primary key,
 applied_id bigint not null references public.applied_controls(id) on delete restrict,
 asset_id bigint not null references public.assets(id) on delete restrict,
 confirmed boolean not null default false,
 scope_note text not null check(length(btrim(scope_note)) between 1 and 1200),
 created_by uuid not null references public.profiles(user_id),
 removed_at timestamptz,
 created_at timestamptz not null default now()
);
create unique index applied_asset_unique on public.applied_asset_links(asset_id,applied_id) where removed_at is null;
create table public.applied_risk_guards (
 id bigint generated always as identity primary key,
 applied_id bigint not null references public.applied_controls(id) on delete restrict,
 risk_id bigint not null references public.cyber_risks(id) on delete restrict,
 created_by uuid not null references public.profiles(user_id),
 removed_at timestamptz,
 created_at timestamptz not null default now()
);
create unique index applied_risk_guard_unique on public.applied_risk_guards(risk_id,applied_id) where removed_at is null;
create table public.applied_risk_treatments (
 id bigint generated always as identity primary key,
 risk_id bigint not null references public.cyber_risks(id) on delete restrict,
 project_id bigint not null,
 requirement_id bigint not null,
 target_likelihood smallint check(target_likelihood between 1 and 5),
 target_impact smallint check(target_impact between 1 and 5),
 check((target_likelihood is null)=(target_impact is null)),
 created_by uuid not null references public.profiles(user_id),
 removed_at timestamptz,
 created_at timestamptz not null default now(),
 foreign key(project_id,requirement_id) references public.cybersecurity_project_requirements(project_id,requirement_id) on delete restrict
);
create unique index applied_risk_treatment_unique on public.applied_risk_treatments(risk_id,project_id,requirement_id) where removed_at is null;
create table public.applied_risk_reassessments (
 id bigint generated always as identity primary key,
 risk_id bigint not null references public.cyber_risks(id) on delete restrict,
 treatment_id bigint not null references public.applied_risk_treatments(id) on delete restrict,
 evidence_id bigint not null references public.evidence(id) on delete restrict,
 current_likelihood smallint not null check(current_likelihood between 1 and 5),
 current_impact smallint not null check(current_impact between 1 and 5),
 target_likelihood smallint not null check(target_likelihood between 1 and 5),
 target_impact smallint not null check(target_impact between 1 and 5),
 residual_likelihood smallint not null check(residual_likelihood between 1 and 5),
 residual_impact smallint not null check(residual_impact between 1 and 5),
 reason text not null check(length(btrim(reason)) between 1 and 1500),
 reviewed_by uuid not null references public.profiles(user_id),
 reviewed_at timestamptz not null default now()
);
create index applied_risk_reassessments_idx on public.applied_risk_reassessments(risk_id,id desc);

create table public.applied_audit_observations (
 id bigint generated always as identity primary key,
 cycle_id bigint not null references public.control_review_cycles(id) on delete restrict,
 control_id bigint not null references public.controls(id) on delete restrict,
 framework_code text not null,
 framework_version text not null,
 audit_scope text not null check(length(btrim(audit_scope)) between 1 and 1200),
 period_start date not null,
 period_end date not null check(period_end>=period_start),
 title text not null check(length(btrim(title)) between 1 and 180),
 project_id bigint not null,
 requirement_id bigint not null,
 owner_id uuid not null references public.profiles(user_id),
 due_on date not null,
 state text not null default 'open' check(state in ('open','working','to_verify','closed')),
 evidence_id bigint references public.evidence(id) on delete restrict,
 submitted_by uuid references public.profiles(user_id),
 reviewed_by uuid references public.profiles(user_id),
 reviewed_at timestamptz,
 decision_note text,
 created_at timestamptz not null default now(),
 foreign key(project_id,requirement_id) references public.cybersecurity_project_requirements(project_id,requirement_id) on delete restrict
);
create unique index applied_audit_observation_unique on public.applied_audit_observations(cycle_id,project_id,requirement_id,title,period_start,period_end);
create index applied_audit_observation_cycle_idx on public.applied_audit_observations(cycle_id,state,due_on);
create index applied_audit_observation_owner_idx on public.applied_audit_observations(owner_id,state);

-- Links never change any policy on the underlying evidence, controls, or Storage.
-- Access to references is a separate, narrower policy from access to source records.
do $$
declare t text;
begin
 foreach t in array array['applied_controls','applied_assessments','applied_evidence_uses','applied_project_links','applied_asset_links',
  'applied_risk_guards','applied_risk_treatments','applied_risk_reassessments','applied_audit_observations'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
  execute format('create policy assurance_team_read on public.%I for select to authenticated using ((select private.current_user_role()) in (''admin'',''cybersecurity_team''))',t);
  execute format('create trigger grc_audit after insert or update on public.%I for each row execute function private.grc_audit()',t);
 end loop;
end $$;
create policy assurance_owner_read on public.applied_controls for select to authenticated using(
 (select private.current_user_role())='control_owner' and owner_id=(select auth.uid()));
create policy assurance_owner_read on public.applied_audit_observations for select to authenticated using(
 (select private.current_user_role())='control_owner' and owner_id=(select auth.uid()));
create policy assurance_audit_read on public.grc_audit_events for select to authenticated using (
 entity_type in ('applied_controls','applied_assessments','applied_evidence_uses','applied_project_links','applied_asset_links',
 'applied_risk_guards','applied_risk_treatments','applied_risk_reassessments','applied_audit_observations')
 and (select private.current_user_role()) in ('admin','cybersecurity_team'));
create policy assurance_audit_restrict on public.grc_audit_events as restrictive for select to authenticated using (
 entity_type not in ('applied_controls','applied_assessments','applied_evidence_uses','applied_project_links','applied_asset_links',
 'applied_risk_guards','applied_risk_treatments','applied_risk_reassessments','applied_audit_observations')
 or (select private.current_user_role()) in ('admin','cybersecurity_team'));

create function private.assurance_control_evidence(p_project bigint,p_requirement bigint,p_evidence bigint)
returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from public.evidence e join public.cybersecurity_project_requirements j
  on j.project_id=e.project_id and j.requirement_id=e.project_requirement_id
  where e.id=p_evidence and j.project_id=p_project and j.requirement_id=p_requirement and j.security_current
    and j.security_state='verified' and e.status='accepted' and e.is_current
    and e.uploaded_by is not null and e.uploaded_by<>auth.uid()
    and (e.valid_until is null or e.valid_until>=(statement_timestamp() at time zone 'Asia/Riyadh')::date));
$$;
revoke all on function private.assurance_control_evidence(bigint,bigint,bigint) from public,anon,authenticated;

create function private.assurance_command(cmd text,d jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); role_name text:=private.current_user_role();
 team boolean:=coalesce(role_name in ('admin','cybersecurity_team'),false);
 t_today date:=(statement_timestamp() at time zone 'Asia/Riyadh')::date;
 k bigint:=(d->>'id')::bigint; ap bigint:=(d->>'applied_id')::bigint;
 it bigint:=(d->>'item_id')::bigint; sid bigint:=(d->>'evidence_id')::bigint; rid bigint:=(d->>'risk_id')::bigint;
 pid bigint:=(d->>'project_id')::bigint; req bigint:=(d->>'requirement_id')::bigint;
 aid bigint:=(d->>'asset_id')::bigint; owner uuid:=(d->>'owner_id')::uuid;
 result bigint; reason text:=nullif(btrim(d->>'reason'),''); outcome text:=d->>'outcome';
 a public.assessment_cycles%rowtype; c public.applied_controls%rowtype; e public.evidence%rowtype; u public.applied_evidence_uses%rowtype;
 r public.cyber_risks%rowtype; tr public.applied_risk_treatments%rowtype; ob public.applied_audit_observations%rowtype;
 cycle public.control_review_cycles%rowtype; fw record; j public.cybersecurity_project_requirements%rowtype;
 kind text:=d->>'kind'; today_verified date;
begin
 if actor is null or coalesce(role_name,'') not in ('admin','cybersecurity_team','control_owner')
   or jsonb_typeof(d) is distinct from 'object' or octet_length(d::text)>10000 then
  raise exception 'ac_forbidden' using errcode='42501';
 end if;
 if not team and cmd not in ('implementation','audit_transition') then raise exception 'ac_forbidden' using errcode='42501'; end if;
 if length(reason)>1500 then raise exception 'ac_reason' using errcode='22023'; end if;

 if cmd in ('assessment_link','evidence_link','evidence_review') or (cmd='unlink' and kind in ('assessment','evidence')) then
  select cy.* into a from public.assessment_cycles cy join public.assessment_items i on i.cycle_id=cy.id
   join public.frameworks f on f.id=cy.framework_id and f.is_active where i.id=it for share of cy;
  if not found or a.status in ('approved','closed','completed')
    or (actor is distinct from a.assessor_id and actor is distinct from a.reviewer_id) then
    raise exception 'ac_assessment_scope' using errcode='42501';
  end if;
 end if;

 if cmd='create_control' or cmd='create_project_control' then
  if not exists(select 1 from public.profiles p where p.user_id=owner and p.is_active and p.role in ('admin','cybersecurity_team','control_owner'))
   or (d->>'due')::date is null then raise exception 'ac_owner' using errcode='22023'; end if;
  if cmd='create_project_control' then
   perform 1 from public.cybersecurity_projects p where p.id=pid and archived_at is null for update;
   if not found then raise exception 'ac_project' using errcode='23514'; end if;
   select x.id into result from public.applied_project_links x join public.applied_controls ac on ac.id=x.applied_id
    where x.project_id=pid and x.requirement_id=req and x.removed_at is null
     and ac.name_ar=btrim(d->>'name') and ac.implementation_scope=btrim(d->>'scope') and ac.owner_id=owner;
   if found then return jsonb_build_object('id',result,'unchanged',true); end if;
  end if;
  insert into public.applied_controls(name_ar,implementation_scope,owner_id,review_due)
  values(btrim(d->>'name'),btrim(d->>'scope'),owner,(d->>'due')::date) returning id into ap;
  if cmd='create_control' then return jsonb_build_object('id',ap); end if;
 end if;

 if cmd in ('implementation','verify_control') then
  select * into c from public.applied_controls where id=ap for update;
  if not found then raise exception 'ac_scope' using errcode='42501'; end if;
  if cmd='implementation' then
   if c.owner_id is distinct from actor or coalesce(outcome,'') not in ('planned','in_progress','implemented')
   then raise exception 'ac_forbidden' using errcode='42501'; end if;
   if c.implementation_state is distinct from outcome then
    update public.applied_controls set implementation_state=outcome,verification_state='not_verified',verification_date=null,
     verification_reason=null,reviewed_by=null where id=ap;
   end if;
  else
   if c.owner_id=actor or c.implementation_state<>'implemented' or reason is null or coalesce(outcome,'') not in ('verified','returned')
     or (d->>'due')::date is null or (d->>'due')::date<=t_today then raise exception 'ac_independent' using errcode='42501'; end if;
   today_verified:=case when outcome='verified' then t_today end;
   update public.applied_controls set verification_state=outcome,verification_date=today_verified,review_due=(d->>'due')::date,
    verification_reason=reason,reviewed_by=actor where id=ap;
  end if;
  result:=ap;
 elsif cmd='assessment_link' then
  insert into public.applied_assessments(assessment_item_id,applied_id,created_by) values(it,ap,actor)
   on conflict(assessment_item_id,applied_id) where removed_at is null do nothing returning id into result;
 elsif cmd='evidence_link' then
  select * into e from public.evidence where id=sid and (control_id is not null or exists(
   select 1 from public.cybersecurity_project_requirements rel where rel.project_id=evidence.project_id and rel.requirement_id=evidence.project_requirement_id));
  if not found then raise exception 'ac_evidence' using errcode='42501'; end if;
  insert into public.applied_evidence_uses(assessment_item_id,evidence_id,title,evidence_version,evidence_from,evidence_until,evidence_date,use_scope,created_by)
  values(it,e.id,coalesce(e.evidence_name,e.file_name,'دليل '||e.id),e.version_number,e.coverage_start,e.coverage_end,
   coalesce(e.submitted_at,e.uploaded_at),btrim(d->>'scope'),actor)
   on conflict(assessment_item_id,evidence_id) where removed_at is null do nothing returning id into result;
 elsif cmd='evidence_review' then
  select * into u from public.applied_evidence_uses where id=k and assessment_item_id=it and removed_at is null for update;
  if not found or a.reviewer_id is distinct from actor or a.status<>'under_review' or reason is null
   or coalesce(outcome,'') not in ('sufficient','insufficient') then raise exception 'ac_independent' using errcode='42501'; end if;
  select * into e from public.evidence where id=u.evidence_id;
  if not found or e.uploaded_by is null or e.uploaded_by=actor then raise exception 'ac_independent' using errcode='42501'; end if;
  if u.decision='pending' then
   update public.applied_evidence_uses set decision=outcome,decision_reason=reason,reviewed_by=actor,reviewed_at=clock_timestamp() where id=k;
  elsif u.decision is distinct from outcome or u.decision_reason is distinct from reason then
   raise exception 'ac_decided' using errcode='22023';
  end if;
  result:=k;
 elsif cmd in ('project_link','create_project_control','treatment_link','audit_create') then
  select * into j from public.cybersecurity_project_requirements l where l.project_id=pid and l.requirement_id=req and l.security_current
    and exists(select 1 from public.cybersecurity_projects p where p.id=pid and p.archived_at is null) for share;
  if not found then raise exception 'ac_project' using errcode='22023'; end if;
  if cmd in ('project_link','create_project_control') then
   if j.security_state<>'verified' then raise exception 'ac_project_unverified' using errcode='23514'; end if;
   insert into public.applied_project_links(applied_id,project_id,requirement_id,created_by) values(ap,pid,req,actor)
    on conflict(project_id,requirement_id,applied_id) where removed_at is null do nothing returning id into result;
  elsif cmd='treatment_link' then
   insert into public.applied_risk_treatments(risk_id,project_id,requirement_id,target_likelihood,target_impact,created_by)
    values(rid,pid,req,(d->>'target_likelihood')::smallint,(d->>'target_impact')::smallint,actor)
    on conflict(risk_id,project_id,requirement_id) where removed_at is null do nothing returning id into result;
  else
   select * into cycle from public.control_review_cycles where id=k for share;
   if not found or cycle.status='cancelled' then raise exception 'ac_audit_cycle' using errcode='22023'; end if;
   select f.code,f.version into fw from public.controls ct join public.frameworks f on f.id=ct.framework_id where ct.id=cycle.control_id;
   if not found or j.security_owner is null or (d->>'due')::date is null then raise exception 'ac_owner' using errcode='22023'; end if;
   insert into public.applied_audit_observations(cycle_id,control_id,framework_code,framework_version,audit_scope,period_start,period_end,title,
    project_id,requirement_id,owner_id,due_on)
   values(k,cycle.control_id,fw.code,fw.version,btrim(d->>'scope'),(d->>'period_start')::date,(d->>'period_end')::date,btrim(d->>'name'),pid,req,j.security_owner,(d->>'due')::date)
   on conflict(cycle_id,project_id,requirement_id,title,period_start,period_end) do nothing returning id into result;
  end if;
 elsif cmd='asset_link' then
  if not exists(select 1 from public.assets where id=aid and status<>'retired') or reason is null then raise exception 'ac_scope' using errcode='22023'; end if;
  insert into public.applied_asset_links(applied_id,asset_id,confirmed,scope_note,created_by)
  values(ap,aid,coalesce((d->>'confirmed')::boolean,false),reason,actor)
   on conflict(asset_id,applied_id) where removed_at is null do nothing returning id into result;
 elsif cmd='risk_guard' then
  if not exists(select 1 from public.applied_controls where id=ap and implementation_state='implemented') then raise exception 'ac_scope' using errcode='22023'; end if;
  insert into public.applied_risk_guards(applied_id,risk_id,created_by) values(ap,rid,actor)
   on conflict(risk_id,applied_id) where removed_at is null do nothing returning id into result;
 elsif cmd='risk_review' then
  select * into r from public.cyber_risks where id=rid for share;
  select * into tr from public.applied_risk_treatments where id=k and risk_id=rid and removed_at is null for share;
  if not found or r.risk_method is distinct from 'nfcrm_1_2025' or r.residual_likelihood is null or r.residual_impact is null
    or reason is null or not private.assurance_control_evidence(tr.project_id,tr.requirement_id,sid)
    or exists(select 1 from public.cybersecurity_project_requirements l
     where l.project_id=tr.project_id and l.requirement_id=tr.requirement_id and l.security_owner=actor)
  then raise exception 'ac_review_proof' using errcode='42501'; end if;
  insert into public.applied_risk_reassessments(risk_id,treatment_id,evidence_id,current_likelihood,current_impact,target_likelihood,target_impact,
   residual_likelihood,residual_impact,reason,reviewed_by)
  values(rid,k,sid,r.residual_likelihood,r.residual_impact,(d->>'target_likelihood')::smallint,(d->>'target_impact')::smallint,
   (d->>'residual_likelihood')::smallint,(d->>'residual_impact')::smallint,reason,actor) returning id into result;
 elsif cmd='audit_transition' then
  select * into ob from public.applied_audit_observations where id=k for update;
  if not found then raise exception 'ac_scope' using errcode='42501'; end if;
  select * into cycle from public.control_review_cycles where id=ob.cycle_id for share;
  if cycle.status='cancelled' then raise exception 'ac_audit_cycle' using errcode='22023'; end if;
  if outcome='working' and ob.state='open' and ob.owner_id=actor then
   update public.applied_audit_observations set state='working' where id=k;
  elsif outcome='to_verify' and ob.state='working' and ob.owner_id=actor then
   -- Assignment still comes from this observation; verification of the project evidence is checked by the reviewer.
   if not exists(select 1 from public.evidence source_evidence where source_evidence.id=sid and source_evidence.project_id=ob.project_id
       and source_evidence.project_requirement_id=ob.requirement_id and source_evidence.is_current and source_evidence.status='accepted')
   then raise exception 'ac_review_proof' using errcode='42501'; end if;
   update public.applied_audit_observations set state=outcome,evidence_id=sid,submitted_by=actor where id=k;
  elsif outcome in ('closed','working') and ob.state='to_verify' and team and cycle.reviewer_id=actor
    and actor<>ob.owner_id and actor<>ob.submitted_by and reason is not null then
   if outcome='closed' and not private.assurance_control_evidence(ob.project_id,ob.requirement_id,ob.evidence_id)
   then raise exception 'ac_review_proof' using errcode='42501'; end if;
   update public.applied_audit_observations set state=outcome,reviewed_by=actor,reviewed_at=clock_timestamp(),decision_note=reason where id=k;
  else raise exception 'ac_independent' using errcode='42501'; end if;
  result:=k;
 elsif cmd='unlink' then
  if kind='assessment' then update public.applied_assessments set removed_at=clock_timestamp() where id=k and assessment_item_id=it and removed_at is null;
  elsif kind='evidence' then update public.applied_evidence_uses set removed_at=clock_timestamp()
   where id=k and assessment_item_id=it and removed_at is null and (decision='pending' or a.reviewer_id=actor);
  elsif kind='project' then update public.applied_project_links set removed_at=clock_timestamp() where id=k and removed_at is null;
  elsif kind='asset' then update public.applied_asset_links set removed_at=clock_timestamp() where id=k and removed_at is null;
  elsif kind='risk_guard' then update public.applied_risk_guards set removed_at=clock_timestamp() where id=k and removed_at is null;
  elsif kind='treatment' then update public.applied_risk_treatments set removed_at=clock_timestamp() where id=k and removed_at is null;
  else raise exception 'ac_scope' using errcode='22023'; end if;
  if not found then raise exception 'ac_scope' using errcode='42501'; end if;
  result:=k;
 else raise exception 'ac_scope' using errcode='22023'; end if;
 return jsonb_build_object('id',result,'unchanged',result is null);
end $$;
revoke all on function private.assurance_command(text,jsonb) from public,anon,authenticated;
grant execute on function private.assurance_command(text,jsonb) to authenticated;
create function public.cgp_assurance(p_action text,p_data jsonb) returns jsonb
language sql security invoker set search_path='' as $$ select private.assurance_command(p_action,p_data) $$;
revoke all on function public.cgp_assurance(text,jsonb) from public,anon,authenticated;
grant execute on function public.cgp_assurance(text,jsonb) to authenticated;
commit;
