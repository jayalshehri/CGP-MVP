begin;
set local lock_timeout = '8s';

create table public.security_requirement_templates (
 id bigint generated always as identity primary key,
 code text not null check(code~'^[A-Z][A-Z0-9-]{2,35}$'),
 version integer not null check(version>0),
 title text not null check(length(btrim(title)) between 1 and 160),
 description text not null check(length(btrim(description)) between 1 and 1500),
 conditions jsonb not null,
 due_stage text not null check(due_stage in ('planning','contracting','design','implementation','go_live','operation')),
 acceptance text not null check(length(btrim(acceptance)) between 1 and 1500),
 expected_evidence text not null check(length(btrim(expected_evidence)) between 1 and 1000),
 catalog_id bigint references public.cybersecurity_requirements(id) on delete restrict,
 state text not null default 'draft' check(state in ('draft','approved','retired')),
 demo boolean not null default false,
 approved_by uuid references auth.users(id),
 approved_at timestamptz,
 unique(code,version)
);
create unique index project_security_one_published_template on public.security_requirement_templates(code) where state='approved';

create table public.project_security_profiles (
 project_id bigint primary key references public.cybersecurity_projects(id) on delete restrict,
 answers jsonb not null,
 confirmed_by uuid not null references auth.users(id),
 confirmed_at timestamptz not null default now()
);
create table public.project_security_assessments (
 id bigint generated always as identity primary key,
 project_id bigint not null references public.cybersecurity_projects(id) on delete restrict,
 answers jsonb not null,
 project_context jsonb not null,
 results jsonb not null,
 state text not null default 'draft' check(state in ('draft','approved','superseded')),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 approved_by uuid references auth.users(id),
 approved_at timestamptz,
 revision integer not null default 1
);
create unique index project_security_one_draft on public.project_security_assessments(project_id) where state='draft';
create index project_security_assessments_latest on public.project_security_assessments(project_id,id desc);

alter table public.cybersecurity_requirements
 add column security_template_id bigint references public.security_requirement_templates(id) on delete restrict,
 add column security_template_code text,
 add column security_template_version integer,
 add column security_snapshot jsonb,
 add column security_assessment_id bigint references public.project_security_assessments(id) on delete restrict;
alter table public.cybersecurity_requirements add constraint project_security_snapshot_consistency check (
 (security_template_id is null and security_snapshot is null and security_template_code is null and security_template_version is null and security_assessment_id is null)
 or (security_template_id is not null and security_snapshot is not null and security_template_code is not null and security_template_version is not null and security_assessment_id is not null and project_scope_id is not null));
alter table public.cybersecurity_project_requirements
 add column security_current boolean,
 add column security_state text check(security_state in ('not_started','in_progress','to_verify','verified','returned','not_applicable')),
 add column security_owner uuid references auth.users(id) on delete restrict,
 add column security_due date,
 add column security_note text,
 add column security_exception text check(security_exception in ('requested','approved','rejected')),
 add column security_exception_reason text,
 add column security_exception_decision text;
create index project_security_owner on public.cybersecurity_project_requirements(security_owner,project_id) where security_current is not null;

alter table public.evidence alter column control_id drop not null,
 add column project_id bigint,
 add column project_requirement_id bigint,
 add constraint project_evidence_link foreign key(project_id,project_requirement_id)
  references public.cybersecurity_project_requirements(project_id,requirement_id) on delete restrict,
 add constraint project_evidence_one_scope check (
  (control_id is not null and project_id is null and project_requirement_id is null)
  or (control_id is null and project_id is not null and project_requirement_id is not null));
create index project_evidence_by_requirement on public.evidence(project_id,project_requirement_id,id desc) where project_id is not null;
create unique index project_evidence_single_current on public.evidence(project_id,project_requirement_id) where project_id is not null and is_current;
create unique index project_evidence_storage_path on public.evidence(file_path) where project_id is not null;

do $$
declare t text;
begin
 foreach t in array array['security_requirement_templates','project_security_profiles','project_security_assessments'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
  execute format('create policy project_security_reviewers on public.%I for select to authenticated using ((select private.current_user_role()) in (''admin'',''cybersecurity_team''))',t);
 end loop;
end $$;

-- Narrow lookup used by policies, separate from legacy control ownership. No caller-supplied user IDs.
create function private.project_security_access(p_project bigint,p_requirement bigint,p_upload boolean default false)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and (
  (not p_upload and private.current_user_role() in ('admin','cybersecurity_team')) or
  (private.current_user_role() in ('admin','cybersecurity_team','control_owner') and exists(
   select 1 from public.cybersecurity_project_requirements j join public.cybersecurity_projects p on p.id=j.project_id
   where j.project_id=p_project and (p_requirement is null or j.requirement_id=p_requirement)
     and j.security_current is not null and j.security_owner=auth.uid()
     and (not p_upload or (j.security_current and p.archived_at is null and j.security_state in ('in_progress','returned')
       and coalesce(j.security_exception,'') not in ('approved','requested')))
  ))
 );
$$;
revoke all on function private.project_security_access(bigint,bigint,boolean) from public,anon,authenticated;
grant execute on function private.project_security_access(bigint,bigint,boolean) to authenticated;

create policy project_security_assigned_projects on public.cybersecurity_projects for select to authenticated
 using(private.project_security_access(id,null));
create policy project_security_scoped_requirement on public.cybersecurity_requirements as restrictive for select to authenticated
 using(security_template_id is null or private.project_security_access(project_scope_id,id));
create policy project_security_assigned_links on public.cybersecurity_project_requirements for select to authenticated
 using(security_current is not null and private.project_security_access(project_id,requirement_id));
create policy project_security_scoped_links on public.cybersecurity_project_requirements as restrictive for select to authenticated
 using(security_current is null or private.project_security_access(project_id,requirement_id));
create function private.project_security_managed(p_requirement bigint)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.cybersecurity_requirements where id=p_requirement and security_template_id is not null);
$$;
revoke all on function private.project_security_managed(bigint) from public,anon,authenticated;
grant execute on function private.project_security_managed(bigint) to authenticated;
create policy project_security_scoped_mappings on public.cybersecurity_requirement_controls as restrictive for select to authenticated
 using(not private.project_security_managed(requirement_id) or exists(select 1 from public.cybersecurity_requirements r where r.id=requirement_id));

-- Existing broad team writes must not be able to mutate workflow metadata directly.
create policy project_security_catalog_insert on public.cybersecurity_requirements as restrictive for insert to authenticated
 with check(security_template_id is null);
create policy project_security_catalog_update on public.cybersecurity_requirements as restrictive for update to authenticated
 using(security_template_id is null) with check(security_template_id is null);
create policy project_security_catalog_delete on public.cybersecurity_requirements as restrictive for delete to authenticated using(security_template_id is null);
create policy project_security_link_insert on public.cybersecurity_project_requirements as restrictive for insert to authenticated
 with check(security_current is null and security_state is null and security_owner is null and security_due is null and security_note is null
  and security_exception is null and security_exception_reason is null and security_exception_decision is null and not private.project_security_managed(requirement_id));
create policy project_security_link_update on public.cybersecurity_project_requirements as restrictive for update to authenticated
 using(security_current is null and not private.project_security_managed(requirement_id))
 with check(security_current is null and security_state is null and security_owner is null and security_due is null and security_note is null
  and security_exception is null and security_exception_reason is null and security_exception_decision is null and not private.project_security_managed(requirement_id));
create policy project_security_link_delete on public.cybersecurity_project_requirements as restrictive for delete to authenticated
 using(security_current is null and not private.project_security_managed(requirement_id));
create policy project_security_mapping_insert on public.cybersecurity_requirement_controls as restrictive for insert to authenticated
 with check(not private.project_security_managed(requirement_id));
create policy project_security_mapping_update on public.cybersecurity_requirement_controls as restrictive for update to authenticated
 using(not private.project_security_managed(requirement_id)) with check(not private.project_security_managed(requirement_id));
create policy project_security_mapping_delete on public.cybersecurity_requirement_controls as restrictive for delete to authenticated
 using(not private.project_security_managed(requirement_id));

create policy project_security_read_evidence on public.evidence for select to authenticated
 using(project_id is not null and private.project_security_access(project_id,project_requirement_id));
create policy project_security_isolate_evidence on public.evidence as restrictive for select to authenticated
 using(project_id is null or private.project_security_access(project_id,project_requirement_id));
create policy project_security_legacy_insert on public.evidence as restrictive for insert to authenticated with check(project_id is null);
create policy project_security_legacy_update on public.evidence as restrictive for update to authenticated using(project_id is null) with check(project_id is null);
create policy project_security_evidence_reviews on public.evidence_reviews for select to authenticated
 using(exists(select 1 from public.evidence e where e.id=evidence_id and e.project_id is not null));

-- Storage path uses a disjoint namespace in the private evidence-files bucket.
create function private.project_security_file_scope(p_name text,p_upload boolean)
returns boolean language plpgsql stable security definer set search_path='' as $$
begin
 if p_name !~ '^projects/[1-9][0-9]{0,14}/[1-9][0-9]{0,14}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then return false; end if;
 return private.project_security_access(split_part(p_name,'/',2)::bigint,split_part(p_name,'/',3)::bigint,p_upload);
end $$;
revoke all on function private.project_security_file_scope(text,boolean) from public,anon,authenticated;
grant execute on function private.project_security_file_scope(text,boolean) to authenticated;
create policy project_security_file_upload on storage.objects for insert to authenticated
 with check(bucket_id='evidence-files' and owner_id=(select auth.uid())::text and private.project_security_file_scope(name,true));
create policy project_security_file_read on storage.objects for select to authenticated
 using(bucket_id='evidence-files' and private.project_security_file_scope(name,false)
  and (owner_id=(select auth.uid())::text or exists(select 1 from public.evidence e where e.project_id is not null and e.file_path=name)));
create policy project_security_file_cleanup on storage.objects for delete to authenticated
 using(bucket_id='evidence-files' and owner_id=(select auth.uid())::text and private.project_security_file_scope(name,true)
  and not exists(select 1 from public.evidence e where e.project_id is not null and e.file_path=name));

-- The legacy review RPCs and evidence status calculation see only their existing control scope.
drop trigger cgp_prepare_evidence on public.evidence;
create trigger cgp_prepare_evidence before insert or update of status,review_notes on public.evidence
 for each row when(new.project_id is null) execute function private.cgp_prepare_evidence();
drop trigger cgp_sync_evidence on public.evidence;
create trigger cgp_sync_evidence after insert or update of status on public.evidence
 for each row when(new.project_id is null) execute function private.cgp_sync_evidence();

create function private.project_security_stop_evidence_cross_scope() returns trigger
language plpgsql security definer set search_path='' as $$
declare blocked boolean;
begin
 if tg_table_name='control_assessments' then
  select exists(select 1 from public.evidence e where e.id=any(new.evidence_ids) and e.project_id is not null) into blocked;
 elsif tg_table_name='assessment_findings' then
  select exists(select 1 from public.evidence e where e.id=new.verification_evidence_id and e.project_id is not null) into blocked;
 elsif tg_table_name='evidence' then
  select exists(select 1 from public.evidence e where e.id=new.replaces_id and
   row(e.project_id,e.project_requirement_id) is distinct from row(new.project_id,new.project_requirement_id)) into blocked;
 else
  select exists(select 1 from public.evidence e where e.id=new.evidence_id and e.project_id is not null) into blocked;
 end if;
 if blocked then raise exception 'ps_evidence_scope' using errcode='42501'; end if;
 return new;
end $$;
revoke all on function private.project_security_stop_evidence_cross_scope() from public,anon,authenticated;
create trigger a_project_security_stop_replace before insert or update of replaces_id on public.evidence
 for each row execute function private.project_security_stop_evidence_cross_scope();
create trigger project_security_stop_share before insert or update of evidence_id on public.evidence_control_links
 for each row execute function private.project_security_stop_evidence_cross_scope();
create trigger project_security_stop_share before insert or update of evidence_id on public.assessment_item_evidence
 for each row execute function private.project_security_stop_evidence_cross_scope();
create trigger project_security_stop_share before insert or update of evidence_ids on public.control_assessments
 for each row execute function private.project_security_stop_evidence_cross_scope();
create trigger project_security_stop_share before insert or update of verification_evidence_id on public.assessment_findings
 for each row execute function private.project_security_stop_evidence_cross_scope();

-- Project filters use the existing audit table. Legacy event shape and visibility remain intact.
alter table public.grc_audit_events add column project_id bigint;
create index project_security_audit on public.grc_audit_events(project_id,occurred_at desc,id desc) where project_id is not null;
create policy project_security_audit_read on public.grc_audit_events for select to authenticated
 using(project_id is not null and (select private.current_user_role()) in ('admin','cybersecurity_team'));
create policy project_security_audit_scope on public.grc_audit_events as restrictive for select to authenticated
 using(project_id is null or (select private.current_user_role()) in ('admin','cybersecurity_team'));

create or replace function private.grc_audit() returns trigger language plpgsql security definer set search_path='' as $$
declare before_row jsonb; after_row jsonb; row_data jsonb; cid bigint; pid bigint; actor_label text;
begin
 if TG_OP <> 'INSERT' then before_row:=to_jsonb(old); end if;
 if TG_OP <> 'DELETE' then after_row:=to_jsonb(new); end if;
 if before_row is not distinct from after_row then return new; end if;
 row_data:=coalesce(after_row,before_row);
 if TG_TABLE_NAME='controls' then cid:=(row_data->>'id')::bigint;
 elsif TG_TABLE_NAME='evidence_reviews' then select control_id into cid from public.evidence where id=(row_data->>'evidence_id')::bigint;
 elsif TG_TABLE_NAME='evidence_control_link_reviews' then select control_id into cid from public.evidence_control_links where id=(row_data->>'link_id')::bigint;
 else cid:=(row_data->>'control_id')::bigint; end if;
 if TG_TABLE_NAME='cybersecurity_projects' then pid:=(row_data->>'id')::bigint;
 elsif TG_TABLE_NAME='cybersecurity_requirements' then
   if row_data->>'security_template_id' is not null then pid:=(row_data->>'project_scope_id')::bigint; end if;
 elsif TG_TABLE_NAME='cybersecurity_requirement_controls' then
   select project_scope_id into pid from public.cybersecurity_requirements where id=(row_data->>'requirement_id')::bigint and security_template_id is not null;
 elsif TG_TABLE_NAME='evidence_reviews' then
   select project_id into pid from public.evidence where id=(row_data->>'evidence_id')::bigint;
 elsif TG_TABLE_NAME='cybersecurity_project_requirements' then
   if row_data->>'security_current' is not null then pid:=(row_data->>'project_id')::bigint; end if;
 else pid:=(row_data->>'project_id')::bigint;
 end if;
 -- Scope inputs and draft text stay in the team-only assessment rather than audit payloads.
 if TG_TABLE_NAME='project_security_assessments' then
   before_row:=before_row-array['answers','results','project_context','revision'];
   after_row:=after_row-array['answers','results','project_context','revision'];
 end if;
 if before_row is not distinct from after_row then return new; end if;
 select display_name into actor_label from public.profiles where user_id=auth.uid();
 insert into public.grc_audit_events(project_id,control_id,entity_type,entity_id,action,actor_id,actor_name,previous_data,new_data)
 values(pid,cid,TG_TABLE_NAME,coalesce(row_data->>'id',row_data->>'requirement_id'),lower(TG_OP),auth.uid(),actor_label,before_row,after_row);
 if TG_OP='DELETE' then return old; end if; return new;
end $$;
create trigger grc_audit after insert or update on public.project_security_assessments for each row execute function private.grc_audit();
create trigger grc_audit after insert or update on public.security_requirement_templates for each row execute function private.grc_audit();
create policy project_security_template_audit on public.grc_audit_events for select to authenticated
 using(entity_type='security_requirement_templates' and (select private.current_user_role()) in ('admin','cybersecurity_team'));

create function private.project_security_fields() returns jsonb language sql immutable set search_path='' as $$
 select '{
  "kind":["esign","other"],"stage":["planning","contracting","design","implementation","go_live","operation"],
  "hosting":["saas","cloud","on_prem"],"data_class":["public","restricted","secret","top_secret"],
  "internet":["yes","no"],"third_party":["yes","no"],"external_documents":["yes","no"],
  "integrations":["yes","no"]
 }'::jsonb;
$$;
create function private.project_security_normalize(p_answers jsonb) returns jsonb language plpgsql
immutable set search_path='' as $$
declare k text; v text; allowed jsonb:=private.project_security_fields(); normalized jsonb:='{}';
begin
 if jsonb_typeof(p_answers) is distinct from 'object' or octet_length(p_answers::text)>2000
    or exists(select 1 from jsonb_object_keys(p_answers) x where not allowed ? x)
 then raise exception 'ps_answers' using errcode='22023'; end if;
 for k in select jsonb_object_keys(allowed) loop
  v:=coalesce(p_answers->>k,'unknown');
  if v<>'unknown' and not (allowed->k ? v) then raise exception 'ps_answers' using errcode='22023'; end if;
  normalized:=normalized||jsonb_build_object(k,v);
 end loop;
 if normalized->>'third_party'='no' and (normalized->>'external_documents'='yes' or normalized->>'hosting'='saas')
 then raise exception 'ps_inconsistent_answers' using errcode='22023'; end if;
 if normalized->>'third_party'='no' then normalized:=jsonb_set(normalized,'{external_documents}','"no"'::jsonb); end if;
 return normalized;
end $$;
create function private.project_security_evaluate(p_answers jsonb,p_conditions jsonb) returns jsonb language plpgsql
immutable set search_path='' as $$
declare k text; v jsonb; actual text; missing jsonb:='[]'; mismatch jsonb:='[]'; matched jsonb:='[]'; basis jsonb:='{}';
 allowed jsonb:=private.project_security_fields();
begin
 if jsonb_typeof(p_conditions) is distinct from 'object' or p_conditions='{}'::jsonb
 then raise exception 'ps_rule' using errcode='22023'; end if;
 for k,v in select key,value from jsonb_each(p_conditions) order by key loop
  if not allowed ? k or jsonb_typeof(v)<>'array' or jsonb_array_length(v)=0 or not (allowed->k @> v)
  then raise exception 'ps_rule' using errcode='22023'; end if;
  actual:=coalesce(p_answers->>k,'unknown');
  basis:=basis||jsonb_build_object(k,actual);
  if actual='unknown' then missing:=missing||jsonb_build_array(k);
  elsif not v ? actual then mismatch:=mismatch||jsonb_build_array(k);
  else matched:=matched||jsonb_build_array(k); end if;
 end loop;
 return jsonb_build_object('outcome',case when mismatch<>'[]' then 'not_applicable' when missing<>'[]' then 'pending' else 'applies' end,
  'missing',missing,'mismatch',mismatch,'matched',matched,'basis',basis);
end $$;
revoke all on function private.project_security_fields(),private.project_security_normalize(jsonb),private.project_security_evaluate(jsonb,jsonb) from public,anon,authenticated;

create function private.project_security_refs(p_catalog bigint) returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'code',c.control_code,'title',c.title_ar,
   'framework',f.code,'version',f.version,'coverage',m.coverage_type,'confidence',m.mapping_confidence) order by c.id),'[]')
 from public.cybersecurity_requirement_controls m join public.controls c on c.id=m.control_id
 join public.frameworks f on f.id=c.framework_id
 join public.cybersecurity_requirements r on r.id=m.requirement_id and r.project_scope_id is null and r.status='active'
 where m.requirement_id=p_catalog and m.mapping_status='active' and f.is_active;
$$;
revoke all on function private.project_security_refs(bigint) from public,anon,authenticated;

-- All commands are caller authenticated, role checked and serialized by project.
-- Public RPC wrappers are INVOKER; the allowlisted mutation lives in a private schema.
create function private.project_security_command(p_project bigint,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); actor_role text:=private.current_user_role();
 manager boolean:=coalesce(actor_role in ('admin','cybersecurity_team'),false);
 p public.cybersecurity_projects%rowtype; a public.project_security_assessments%rowtype;
 t public.security_requirement_templates%rowtype; j public.cybersecurity_project_requirements%rowtype;
 e public.evidence%rowtype; old_snapshot jsonb; answers jsonb; items jsonb; item jsonb; v_refs jsonb; override jsonb;
 v_id bigint; r_id bigint; existing_id bigint; v_owner uuid; v_due date; reason text; choice text; v_path text; v_size bigint; v_mime text;
begin
 if actor is null or coalesce(actor_role,'') not in ('admin','cybersecurity_team','control_owner')
 or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>25000
 then raise exception 'ps_forbidden' using errcode='42501'; end if;
 reason:=nullif(btrim(p_data->>'reason'),'');
 if length(reason)>1500 then raise exception 'ps_reason' using errcode='22023'; end if;

 if p_action in ('template_save','template_publish','template_retire') then
  if not manager then raise exception 'ps_forbidden' using errcode='42501'; end if;
  v_id:=(p_data->>'id')::bigint;
  if p_action='template_save' then
   perform private.project_security_evaluate('{}',p_data->'conditions');
   r_id:=(p_data->>'catalog_id')::bigint;
   if r_id is not null and not exists(select 1 from public.cybersecurity_requirements where id=r_id and project_scope_id is null and status='active')
   then raise exception 'ps_catalog' using errcode='22023'; end if;
   if v_id is null then
    insert into public.security_requirement_templates(code,version,title,description,conditions,due_stage,acceptance,expected_evidence,catalog_id)
    values(p_data->>'code',(p_data->>'version')::int,btrim(p_data->>'title'),btrim(p_data->>'description'),p_data->'conditions',p_data->>'due_stage',
      btrim(p_data->>'acceptance'),btrim(p_data->>'expected_evidence'),r_id) returning id into v_id;
   else
    update public.security_requirement_templates set title=btrim(p_data->>'title'),description=btrim(p_data->>'description'),conditions=p_data->'conditions',
     due_stage=p_data->>'due_stage',acceptance=btrim(p_data->>'acceptance'),expected_evidence=btrim(p_data->>'expected_evidence'),catalog_id=r_id
    where id=v_id and state='draft';
    if not found then raise exception 'ps_template_state' using errcode='22023'; end if;
   end if;
  else
   select * into t from public.security_requirement_templates where id=v_id for update;
   if not found then raise exception 'ps_template_state' using errcode='22023'; end if;
   if p_action='template_publish' and t.state='draft' then
    if t.demo and p_data->'confirm_demo' is distinct from 'true'::jsonb then raise exception 'ps_demo' using errcode='22023'; end if;
    perform private.project_security_evaluate('{}',t.conditions);
    update public.security_requirement_templates set state='approved',approved_by=actor,approved_at=clock_timestamp() where id=t.id;
   elsif p_action='template_retire' and t.state='approved' then
    update public.security_requirement_templates set state='retired' where id=t.id;
   else raise exception 'ps_template_state' using errcode='22023'; end if;
  end if;
  return jsonb_build_object('id',v_id);
 end if;

 if not manager and not private.project_security_access(p_project,null) then
  raise exception 'ps_forbidden' using errcode='42501';
 end if;
 select * into p from public.cybersecurity_projects where id=p_project and archived_at is null for update;
 if not found then raise exception 'ps_project' using errcode='22023'; end if;

 if p_action in ('generate','override','approve') then
  if not manager then raise exception 'ps_forbidden' using errcode='42501'; end if;
  if p_action='generate' then
   if p_data->'confirmed' is distinct from 'true'::jsonb then raise exception 'ps_confirm' using errcode='22023'; end if;
   answers:=private.project_security_normalize(p_data->'answers');
   select coalesce(jsonb_agg(to_jsonb(t0)-array['state','approved_by','approved_at']
      ||private.project_security_evaluate(answers,t0.conditions)||jsonb_build_object('references',private.project_security_refs(t0.catalog_id))
      order by t0.code),'[]') into items
   from public.security_requirement_templates t0 where t0.state='approved';
   if items='[]' then raise exception 'ps_no_templates' using errcode='22023'; end if;
   insert into public.project_security_profiles(project_id,answers,confirmed_by,confirmed_at) values(p.id,answers,actor,clock_timestamp())
   on conflict(project_id) do update set answers=excluded.answers,confirmed_by=excluded.confirmed_by,confirmed_at=excluded.confirmed_at;
   update public.project_security_assessments set state='superseded' where project_id=p.id and state='draft';
   insert into public.project_security_assessments(project_id,answers,project_context,results,created_by)
   values(p.id,answers,jsonb_build_object('name',p.name_ar,'code',p.project_code,'status',p.status),items,actor) returning id into v_id;
   return jsonb_build_object('id',v_id);
  end if;
  select * into a from public.project_security_assessments where id=(p_data->>'id')::bigint and project_id=p.id for update;
  if not found then raise exception 'ps_draft' using errcode='22023'; end if;
  if a.state='approved' and p_action='approve' then return jsonb_build_object('id',a.id,'already_approved',true); end if;
  if a.state<>'draft' or a.revision is distinct from (p_data->>'revision')::int then raise exception 'ps_draft' using errcode='22023'; end if;
  if p_action='override' then
   choice:=p_data->>'outcome';
   if reason is null or coalesce(choice,'') not in ('applies','not_applicable','pending','reset')
   then raise exception 'ps_reason' using errcode='22023'; end if;
   select ord into v_id from jsonb_array_elements(a.results) with ordinality x(obj,ord)
     where obj->>'id'=p_data->>'template_id';
   if not found then raise exception 'ps_draft' using errcode='22023'; end if;
   override:=jsonb_build_object('outcome',choice,'reason',reason,'by',actor,'at',clock_timestamp());
   update public.project_security_assessments set results=jsonb_set(results,array[(v_id-1)::text,'override'],override,true),revision=revision+1 where id=a.id;
   -- Existing audit data captures the decision without publishing the project answers or full draft.
   insert into public.grc_audit_events(project_id,entity_type,entity_id,action,actor_id,actor_name,new_data)
   select p.id,'project_security_assessments',a.id::text,'update',actor,pr.display_name,
     jsonb_build_object('template_id',p_data->>'template_id','result',choice,'rationale',reason)
   from public.profiles pr where pr.user_id=actor;
   return jsonb_build_object('id',a.id);
  end if;
  if a.project_context is distinct from jsonb_build_object('name',p.name_ar,'code',p.project_code,'status',p.status)
  then raise exception 'ps_project_changed' using errcode='22023'; end if;
  if not exists(select 1 from jsonb_array_elements(a.results) x(candidate) where coalesce(nullif(x.candidate->'override'->>'outcome','reset'),x.candidate->>'outcome')<>'pending')
  then raise exception 'ps_only_pending' using errcode='22023'; end if;
  for item in select value from jsonb_array_elements(a.results) loop
   choice:=coalesce(nullif(item->'override'->>'outcome','reset'),item->>'outcome');
   if choice='pending' then continue; end if;
   select * into t from public.security_requirement_templates where id=(item->>'id')::bigint and state='approved' for share;
   if not found then raise exception 'ps_template_changed' using errcode='22023'; end if;
   v_refs:=private.project_security_refs(t.catalog_id);
   if v_refs is distinct from item->'references' then raise exception 'ps_template_changed' using errcode='22023'; end if;
   existing_id:=null; old_snapshot:=null;
   select r.id,r.security_snapshot into existing_id,old_snapshot
   from public.cybersecurity_project_requirements l join public.cybersecurity_requirements r on r.id=l.requirement_id
   where l.project_id=p.id and l.security_current and r.security_template_code=t.code for update of l;
   if choice='not_applicable' then
    if existing_id is not null then
     if exists(select 1 from public.cybersecurity_project_requirements where project_id=p.id and requirement_id=existing_id and security_owner=actor)
     then raise exception 'ps_forbidden' using errcode='42501'; end if;
     if nullif(btrim(item->'override'->>'reason'),'') is null or item->'override'->>'outcome'<>'not_applicable'
     then raise exception 'ps_na_reason' using errcode='22023'; end if;
     update public.cybersecurity_project_requirements set security_current=false,security_state='not_applicable',
       security_note=item->'override'->>'reason' where project_id=p.id and requirement_id=existing_id;
    end if;
    continue;
   end if;
   if existing_id is not null then
    if old_snapshot->'id'=item->'id' and old_snapshot->'basis'=item->'basis' and old_snapshot->'references'=item->'references'
      and coalesce(old_snapshot->'override'->>'outcome','reset')=coalesce(item->'override'->>'outcome','reset')
    then continue; end if;
    update public.cybersecurity_project_requirements set security_current=false where project_id=p.id and requirement_id=existing_id;
   end if;
   insert into public.cybersecurity_requirements(requirement_code,title_ar,description_ar,source_reference,project_scope_id,status,created_by,
     security_template_id,security_template_code,security_template_version,security_snapshot,security_assessment_id)
   values('REQ-P'||p.id||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)),t.title,t.description,t.code||' v'||t.version,p.id,'active',actor,
     t.id,t.code,t.version,item,a.id) returning id into r_id;
   insert into public.cybersecurity_project_requirements(project_id,requirement_id,coverage_type,created_by,security_current,security_state)
   values(p.id,r_id,'supporting',actor,true,'not_started');
   insert into public.cybersecurity_requirement_controls(requirement_id,control_id,coverage_type,mapping_confidence,notes,created_by)
   select r_id,(x->>'id')::bigint,x->>'coverage',x->>'confidence','مرجع من مكتبة القوالب؛ لا يثبت تنفيذ الضابط.',actor
   from jsonb_array_elements(v_refs) x;
  end loop;
  update public.project_security_assessments set state='approved',approved_by=actor,approved_at=clock_timestamp() where id=a.id;
  return jsonb_build_object('id',a.id);
 end if;

 select * into j from public.cybersecurity_project_requirements where project_id=p.id and requirement_id=(p_data->>'id')::bigint
   and security_current for update;
 if not found then raise exception 'ps_item' using errcode='22023'; end if;
 if not manager and j.security_owner is distinct from actor then raise exception 'ps_forbidden' using errcode='42501'; end if;

 if p_action='assign' then
  if not manager then raise exception 'ps_forbidden' using errcode='42501'; end if;
  v_owner:=(p_data->>'owner')::uuid; v_due:=(p_data->>'due')::date;
  if v_due is null or not exists(select 1 from public.profiles pr where pr.user_id=v_owner and pr.is_active
    and pr.role in ('control_owner','admin','cybersecurity_team')) then raise exception 'ps_assignment' using errcode='22023'; end if;
  if j.security_state not in ('not_started','in_progress','returned') then raise exception 'ps_item' using errcode='22023'; end if;
  update public.cybersecurity_project_requirements set security_owner=v_owner,security_due=v_due
   where project_id=p.id and requirement_id=j.requirement_id;
 elsif p_action='start' then
  if j.security_owner is distinct from actor or j.security_state not in ('not_started','returned')
    or coalesce(j.security_exception,'') in ('approved','requested') then raise exception 'ps_forbidden' using errcode='42501'; end if;
  update public.cybersecurity_project_requirements set security_state='in_progress'
   where project_id=p.id and requirement_id=j.requirement_id;
 elsif p_action='submit_evidence' then
  v_path:=p_data->>'path';
  if j.security_owner is distinct from actor or not coalesce(private.project_security_file_scope(v_path,true),false)
   or split_part(v_path,'/',2)<>p.id::text or split_part(v_path,'/',3)<>j.requirement_id::text
  then raise exception 'ps_forbidden' using errcode='42501'; end if;
  select (o.metadata->>'size')::bigint,o.metadata->>'mimetype' into v_size,v_mime
   from storage.objects o where o.bucket_id='evidence-files' and o.name=v_path and o.owner_id=actor::text for share;
  if not found or v_size is null or v_size not between 1 and 20971520
    or nullif(btrim(p_data->>'title'),'') is null or length(p_data->>'title')>180 or length(p_data->>'filename')>240
  then raise exception 'ps_evidence_file' using errcode='22023'; end if;
  select * into e from public.evidence where project_id=p.id and project_requirement_id=j.requirement_id and is_current for update;
  if found then update public.evidence set is_current=false where id=e.id; end if;
  insert into public.evidence(project_id,project_requirement_id,evidence_name,file_name,file_path,mime_type,file_size,status,is_current,
   uploaded_by,uploader_name,uploaded_at,submitted_at,evidence_group,version_number,replaces_id)
  values(p.id,j.requirement_id,btrim(p_data->>'title'),p_data->>'filename',v_path,v_mime,v_size,'pending_review',true,
   actor,(select display_name from public.profiles where user_id=actor),clock_timestamp(),clock_timestamp(),
   coalesce(e.evidence_group,gen_random_uuid()),coalesce(e.version_number,0)+1,e.id);
  update public.cybersecurity_project_requirements set security_state='to_verify',security_note=null
   where project_id=p.id and requirement_id=j.requirement_id;
 elsif p_action='review_evidence' then
  if not manager or actor=j.security_owner then raise exception 'ps_forbidden' using errcode='42501'; end if;
  choice:=p_data->>'decision';
  if reason is null or coalesce(choice,'') not in ('accepted','rejected') then raise exception 'ps_reason' using errcode='22023'; end if;
  select * into e from public.evidence where project_id=p.id and project_requirement_id=j.requirement_id
   and id=(p_data->>'evidence_id')::bigint and is_current and status='pending_review' for update;
  if not found or j.security_state<>'to_verify' then raise exception 'ps_evidence_state' using errcode='22023'; end if;
  if e.uploaded_by=actor then raise exception 'ps_forbidden' using errcode='42501'; end if;
  update public.evidence set status=choice,review_notes=reason,reviewed_by=actor::text,reviewed_at=clock_timestamp(),
    reviewer_display_name=(select display_name from public.profiles where user_id=actor) where id=e.id;
  insert into public.evidence_reviews(evidence_id,decision,reviewer_name,review_notes) values(e.id,choice,actor::text,reason);
  update public.cybersecurity_project_requirements set security_state=case choice when 'accepted' then 'verified' else 'returned' end,
   security_note=reason where project_id=p.id and requirement_id=j.requirement_id;
 elsif p_action='request_exception' then
  if j.security_owner is distinct from actor then raise exception 'ps_forbidden' using errcode='42501'; end if;
  if j.security_state not in ('not_started','in_progress','returned') or reason is null
    or coalesce(j.security_exception,'') in ('requested','approved') then raise exception 'ps_exception' using errcode='22023'; end if;
  update public.cybersecurity_project_requirements set security_exception='requested',security_exception_reason=reason,security_exception_decision=null
   where project_id=p.id and requirement_id=j.requirement_id;
 elsif p_action='review_exception' then
  if not manager or actor=j.security_owner then raise exception 'ps_forbidden' using errcode='42501'; end if;
  choice:=p_data->>'decision';
  if j.security_exception is distinct from 'requested' or j.security_state not in ('not_started','in_progress','returned')
    or reason is null or coalesce(choice,'') not in ('approved','rejected') then raise exception 'ps_exception' using errcode='22023'; end if;
  update public.cybersecurity_project_requirements set security_exception=choice,security_exception_decision=reason
   where project_id=p.id and requirement_id=j.requirement_id;
 elsif p_action='not_applicable' then
  if not manager or actor=j.security_owner then raise exception 'ps_forbidden' using errcode='42501'; end if;
  if reason is null then raise exception 'ps_reason' using errcode='22023'; end if;
  update public.cybersecurity_project_requirements set security_current=false,security_state='not_applicable',security_note=reason
   where project_id=p.id and requirement_id=j.requirement_id;
 else raise exception 'ps_command' using errcode='22023';
 end if;
 return jsonb_build_object('id',j.requirement_id);
end $$;
revoke all on function private.project_security_command(bigint,text,jsonb) from public,anon,authenticated;
grant execute on function private.project_security_command(bigint,text,jsonb) to authenticated;
create function public.cgp_project_security(p_project bigint,p_action text,p_data jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$
 select private.project_security_command(p_project,p_action,p_data);
$$;
revoke all on function public.cgp_project_security(bigint,text,jsonb) from public,anon,authenticated;
grant execute on function public.cgp_project_security(bigint,text,jsonb) to authenticated;

-- Pilot examples are drafts, never regulatory or internal policy approvals.
insert into public.security_requirement_templates(code,version,title,description,conditions,due_stage,acceptance,expected_evidence,catalog_id,demo)
select x.code,1,x.title,x.description,x.conditions,x.due_stage,x.acceptance,x.expected_evidence,r.id,true
from (values
 ('ESIGN-BASELINE','تحديد نطاق أمن منصة التوقيع','وثّق المكونات ومسؤوليات الأمن السيبراني وحدود نطاق المشروع.',
 '{"kind":["esign"]}'::jsonb,'planning','اعتمد مسؤول الأمن السيبراني نطاق المنصة ومسؤوليات التشغيل والمراجعة.','نطاق المشروع ومصفوفة المسؤوليات المعتمدة','REQ-PROJECT-CHANGE-SEC'),
 ('ESIGN-LOCATIONS','تقييم مواقع معالجة مستندات التوقيع','احصر مواقع تخزين ومعالجة المستندات والنسخ الاحتياطية والأطراف التي تصل إليها.',
 '{"kind":["esign"],"hosting":["saas"],"third_party":["yes"],"external_documents":["yes"]}'::jsonb,'contracting',
 'اعتمدت الجهة خريطة تدفق البيانات ومواقع المعالجة والنسخ الاحتياطية بعد مراجعتها.','خريطة تدفق البيانات وملحق مواقع المعالجة','REQ-DATA-LIFECYCLE'),
 ('ESIGN-CLASS','التحقق من ملاءمة SaaS لتصنيف المستندات','وثّق قيود المعالجة والمشاركة والوصول للمستندات غير العامة.',
 '{"kind":["esign"],"hosting":["saas"],"data_class":["restricted","secret","top_secret"]}'::jsonb,'design',
 'وثّقت الجهة ملاءمة التصميم للتصنيف المعتمد، وقررت ما يجوز استضافته ومشاركته.','قرار التصنيف ومراجعة تصميم حماية البيانات','REQ-DATA-CLASSIFICATION'),
 ('ESIGN-ACCESS','حماية الدخول إلى منصة التوقيع','حدّد ضوابط الدخول للأدوار الإدارية والوظائف الحساسة ومسار مراجعتها.',
 '{"kind":["esign"],"internet":["yes"]}'::jsonb,'go_live',
 'تأكد المراجع من تقييد الوصول الإداري ومراجعة حماية تسجيل الدخول.','نتائج اختبار الوصول وإعدادات الحماية','REQ-IAM'),
 ('ESIGN-VENDOR','تقييم مخاطر مزود منصة التوقيع','اربط نتيجة تقييم الطرف الخارجي بالخدمة والتزاماتها التعاقدية.',
 '{"kind":["esign"],"third_party":["yes"]}'::jsonb,'contracting',
 'وثّق صاحب الصلاحية قرار تقييم المزود وشروطه قبل التعاقد وفق مسار الجهة.','مرجع قرار تقييم الطرف الخارجي وبنود العقد','REQ-THIRD-PARTY-RISK'),
 ('ESIGN-INTEGRATION','مراجعة أمان تكاملات التوقيع','احصر نقاط التكامل والأذونات وبيانات الاعتماد المتبادلة.',
 '{"kind":["esign"],"integrations":["yes"]}'::jsonb,'implementation',
 'راجع الأمن السيبراني التكاملات والأذونات وحفظ أسرار الاتصال.','مخطط التكامل ومراجعة الأذونات','REQ-SECURE-SDLC')
) x(code,title,description,conditions,due_stage,acceptance,expected_evidence,ref)
left join public.cybersecurity_requirements r on r.requirement_code=x.ref and r.project_scope_id is null;

commit;
