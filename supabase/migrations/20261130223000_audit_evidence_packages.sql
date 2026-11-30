begin;

create table private.audit_evidence_share (
 evidence_id bigint primary key references public.evidence(id) on delete cascade,
 allowed boolean not null, decided_by uuid not null, decided_at timestamptz not null default now()
);
create table private.audit_evidence_jobs (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null, request_key uuid not null,
 scope jsonb not null, snapshot jsonb not null, status text not null default 'queued'
   check (status in ('queued','building','ready','incomplete','expired')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 expires_at timestamptz not null default now() + interval '24 hours', lease uuid,
 failure jsonb, purged boolean not null default false, unique(owner_id,request_key)
);
create index audit_evidence_jobs_owner on private.audit_evidence_jobs(owner_id,created_at desc);
alter table private.audit_evidence_share enable row level security;
alter table private.audit_evidence_jobs enable row level security;
revoke all on private.audit_evidence_share,private.audit_evidence_jobs from public,anon,authenticated,service_role;

insert into storage.buckets(id,name,public)
values('audit-evidence-packages','audit-evidence-packages',false);
-- No browser storage policy: the authenticated Edge download gate is the only way out.

create policy audit_evidence_export_events_read on public.grc_audit_events for select to authenticated
 using (entity_type='audit_evidence_exports' and private.current_user_role()='admin');
create policy audit_evidence_export_events_restrict on public.grc_audit_events as restrictive for select to authenticated
 using (entity_type<>'audit_evidence_exports' or private.current_user_role()='admin');

create function private.audit_evidence_log(evt text, eid text, actor uuid, details jsonb)
returns void language sql set search_path='' as $$
 insert into public.grc_audit_events(entity_type,entity_id,action,actor_id,actor_name,new_data)
 select 'audit_evidence_exports',eid,evt,actor,
 (select display_name from public.profiles where user_id=actor),details;
$$;
revoke all on function private.audit_evidence_log(text,text,uuid,jsonb) from public,anon,authenticated,service_role;

create function private.audit_evidence_snapshot(p jsonb) returns jsonb language plpgsql set search_path='' as $$
declare
 from_date date; to_date date; selected_ids bigint[]; fid bigint; result jsonb;
 mode text:=p->>'mode'; previous boolean:=coalesce((p->>'previous')::boolean,false);
begin
 if mode is null or mode not in ('audit','internal') or
    coalesce(p->>'from','') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' or
    coalesce(p->>'to','') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' then
   raise exception 'INVALID_SCOPE' using errcode='22023';
 end if;
 from_date:=(p->>'from')::date; to_date:=(p->>'to')::date;
 if from_date>to_date then raise exception 'INVALID_SCOPE' using errcode='22023'; end if;
 select id into strict fid from public.frameworks where code='ECC' and version='2-2024' and is_active;
 if p ? 'ids' and jsonb_typeof(p->'ids') is distinct from 'null' then
   if jsonb_typeof(p->'ids') <> 'array' then raise exception 'INVALID_SCOPE' using errcode='22023'; end if;
   select array_agg(distinct x::bigint) into selected_ids from jsonb_array_elements_text(p->'ids') x;
   if coalesce(cardinality(selected_ids),0) not between 1 and 300 or exists
      (select from unnest(selected_ids) x where not exists(select from public.controls c where c.id=x and c.framework_id=fid))
   then raise exception 'INVALID_SCOPE' using errcode='22023'; end if;
 end if;
 with scope as (
  select id,control_code as code,title_ar as title from public.controls
  where framework_id=fid and (selected_ids is null or id=any(selected_ids))
 ), candidates as (
  select c.id cid,c.code,c.title,e.*,null::bigint link_id,e.status decision,e.reviewed_at decision_at
   from scope c join public.evidence e on e.control_id=c.id
   where e.project_id is null and e.project_requirement_id is null
  union all
  select c.id,c.code,c.title,e.*,l.id,l.status,l.reviewed_at
   from scope c join public.evidence_control_links l on l.control_id=c.id
   join public.evidence e on e.id=l.evidence_id
   where e.project_id is null and e.project_requirement_id is null
     and e.control_id is distinct from l.control_id
 ), eligible as (
  select k.*, case
    when s.allowed is false then 'restricted'
    when mode='audit' and s.allowed is distinct from true then 'unclassified'
    when not coalesce(k.is_current,false) and not(mode='internal' and previous) then 'old'
    when mode='audit' and k.decision is distinct from 'accepted' then 'not_accepted'
    when mode='audit' and (k.coverage_start is null or k.coverage_end is null) then 'undocumented'
    when k.coverage_start>to_date or k.coverage_end<from_date then 'outside'
    when mode='audit' and k.valid_until<to_date then 'expired'
    when k.file_path is null or k.file_path ~ '(^|/)[.]{1,2}(/|$)' or split_part(k.file_path,'/',1) is distinct from k.control_id::text
         or split_part(k.file_path,'/',2)='' or split_part(k.file_path,'/',3)<>'' then 'file_unavailable'
    else null end reason
  from candidates k left join private.audit_evidence_share s on s.evidence_id=k.id
 ), normalized as (
  select distinct on (cid,id) * from eligible order by cid,id,(reason is null) desc,link_id nulls first
 )
 select jsonb_build_object(
   'framework','ECC-2-2024','from',from_date,'to',to_date,'mode',mode,
   'controls',coalesce((select jsonb_agg(to_jsonb(c) order by c.code,c.id) from scope c),'[]'),
   'items',coalesce((select jsonb_agg(jsonb_build_object('controlId',cid,'code',code,'evidenceId',id,'linkId',link_id,
     'name',coalesce(nullif(file_name,''),'evidence-'||id),'version',version_number,'coverageStart',coverage_start,
     'coverageEnd',coverage_end,'decision',decision,'reviewedAt',decision_at,'source',file_path,'bytes',file_size)
     order by code,cid,id) from normalized where reason is null),'[]'),
   'excluded',coalesce((select jsonb_agg(jsonb_build_object('controlId',cid,'code',code,
     'name',coalesce(nullif(file_name,''),'evidence-'||id),'reason',reason) order by code,cid,id)
     from normalized where reason is not null),'[]'),
   'missing',coalesce((select jsonb_agg(to_jsonb(c) order by c.code,c.id) from scope c
      where not exists(select from normalized k where k.cid=c.id and k.reason is null
        and k.decision='accepted' and k.coverage_start is not null and k.coverage_end is not null
        and (k.valid_until is null or k.valid_until>=to_date))),'[]')
 ) into result;
 return result;
end;
$$;
revoke all on function private.audit_evidence_snapshot(jsonb) from public,anon,authenticated,service_role;

create function private.audit_evidence_public(action text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); job private.audit_evidence_jobs; snap jsonb; result jsonb; requested bigint; sha text;
begin
 if actor is null or private.current_user_role() is distinct from 'admin' then
   raise exception 'AUDIT_EXPORT_FORBIDDEN' using errcode='42501';
 end if;
 if action='catalog' then
   return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'code',c.control_code,'title',c.title_ar)
      order by c.control_code,c.id)
      from public.controls c join public.frameworks f on f.id=c.framework_id
      where f.code='ECC' and f.version='2-2024' and f.is_active),'[]');
 elsif action in ('share_get','share_set') then
   requested:=(p->>'id')::bigint;
   if not exists(select from public.evidence e join public.controls c on c.id=e.control_id
       join public.frameworks f on f.id=c.framework_id where e.id=requested and e.project_id is null
       and e.project_requirement_id is null and (f.code='ECC' or exists (
       select from public.evidence_control_links l join public.controls lc on lc.id=l.control_id
       join public.frameworks lf on lf.id=lc.framework_id where l.evidence_id=e.id and lf.code='ECC')))
   then raise exception 'EVIDENCE_NOT_FOUND' using errcode='22023'; end if;
   if action='share_set' then
     if jsonb_typeof(p->'allowed') is distinct from 'boolean' then raise exception 'INVALID_SHARING' using errcode='22023'; end if;
     insert into private.audit_evidence_share(evidence_id,allowed,decided_by)
     values(requested,(p->>'allowed')::boolean,actor)
     on conflict(evidence_id) do update set allowed=excluded.allowed,decided_by=excluded.decided_by,decided_at=now()
     where private.audit_evidence_share.allowed is distinct from excluded.allowed;
     if found then perform private.audit_evidence_log('export_share',requested::text,actor,jsonb_build_object('allowed',(p->>'allowed')::boolean)); end if;
   end if;
   return jsonb_build_object('allowed',(select allowed from private.audit_evidence_share where evidence_id=requested));
 elsif action='preview' then
   snap:=private.audit_evidence_snapshot(p->'scope');
   sha:=encode(sha256(convert_to(snap::text,'UTF8')),'hex');
   return (snap - 'items') || jsonb_build_object('fingerprint',sha,'items',
      coalesce((select jsonb_agg(i-'source') from jsonb_array_elements(snap->'items') i),'[]'));
 elsif action='create' then
   perform pg_advisory_xact_lock(hashtextextended(actor::text,173));
   select * into job from private.audit_evidence_jobs
   where owner_id=actor and request_key=(p->>'requestKey')::uuid;
   if not found then
     if (select count(*) from private.audit_evidence_jobs where owner_id=actor and expires_at>now()
         and (status='queued' or status='building' and updated_at>now()-interval '5 minutes')) >= 2
     then raise exception 'EXPORT_LIMIT' using errcode='22023'; end if;
     snap:=private.audit_evidence_snapshot(p->'scope');
     if encode(sha256(convert_to(snap::text,'UTF8')),'hex') is distinct from p->>'fingerprint'
     then raise exception 'PREVIEW_CHANGED' using errcode='40001'; end if;
     insert into private.audit_evidence_jobs(owner_id,request_key,scope,snapshot)
       values(actor,(p->>'requestKey')::uuid,p->'scope',snap) returning * into job;
     perform private.audit_evidence_log('export_create',job.id::text,actor,(job.snapshot - 'items' - 'excluded' - 'controls' - 'missing')
        ||jsonb_build_object('count',jsonb_array_length(snap->'items'),'controls',jsonb_array_length(snap->'controls')));
   elsif job.scope is distinct from p->'scope' then
     raise exception 'INVALID_SCOPE' using errcode='22023';
   end if;
   return jsonb_build_object('id',job.id,'status',job.status);
 elsif action='list' then
   select jsonb_agg(jsonb_build_object('id',j.id,'status',case when j.expires_at<=now() then 'expired'
       when j.status='building' and j.updated_at<now()-interval '5 minutes' then 'incomplete' else j.status end,
       'createdAt',j.created_at,'expiresAt',j.expires_at,'from',j.scope->>'from','to',j.scope->>'to','mode',j.scope->>'mode',
       'count',jsonb_array_length(j.snapshot->'items'),'failure',j.failure) order by j.created_at desc) into result
     from (select * from private.audit_evidence_jobs where owner_id=actor order by created_at desc limit 8) j;
   return coalesce(result,'[]');
 end if;
 raise exception 'INVALID_ACTION' using errcode='22023';
end;
$$;
revoke all on function private.audit_evidence_public(text,jsonb) from public,anon,authenticated,service_role;
grant usage on schema private to authenticated;
grant execute on function private.audit_evidence_public(text,jsonb) to authenticated;

create function public.audit_evidence_package(action text,p jsonb default '{}') returns jsonb
language sql security invoker set search_path='' as $$
 select private.audit_evidence_public(action,p);
$$;
revoke all on function public.audit_evidence_package(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.audit_evidence_package(text,jsonb) to authenticated;

create table private.audit_evidence_cleanup_secret (token text not null);
alter table private.audit_evidence_cleanup_secret enable row level security;
revoke all on private.audit_evidence_cleanup_secret from public,anon,authenticated,service_role;
insert into private.audit_evidence_cleanup_secret values (replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''));

-- Environment-specific setup is explicitly run once with the confirmed project origin.
create function private.schedule_audit_evidence_cleanup(project_url text) returns void
language plpgsql set search_path='' as $$
begin
 if project_url !~ '^https://[a-z0-9]{20}[.]supabase[.]co$' then raise exception 'INVALID_PROJECT_ORIGIN'; end if;
 perform cron.schedule('cgp-audit-evidence-cleanup','17 * * * *',format(
  'select net.http_post(url := %L, headers := jsonb_build_object(''Content-Type'',''application/json'',''x-cgp-export-cleanup'',(select token from private.audit_evidence_cleanup_secret)), body := ''{}''::jsonb, timeout_milliseconds := 30000)',
  project_url||'/functions/v1/audit-evidence-export'));
end;
$$;
revoke all on function private.schedule_audit_evidence_cleanup(text) from public,anon,authenticated,service_role;

create function public.audit_evidence_package_worker(action text,p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job private.audit_evidence_jobs; j_id uuid; lease_id uuid; actor uuid; answer jsonb;
begin
 if action='cleanup_verify' then
   return to_jsonb(exists(select from private.audit_evidence_cleanup_secret where token=p->>'token'));
 end if;
 if action='cleanup_list' then
   return coalesce((select jsonb_agg(id) from
     (select id from private.audit_evidence_jobs where expires_at<now() and not purged limit 20) x),'[]');
 end if;
 j_id:=(p->>'id')::uuid;
 if action='cleanup_done' then
   update private.audit_evidence_jobs set purged=true,status='expired',updated_at=now()
   where id=j_id and expires_at<now();
   return null;
 end if;
 if action in ('claim','download') then
   actor:=(p->>'actor')::uuid;
   if not exists(select from public.profiles where user_id=actor and role='admin' and is_active) then return null; end if;
   select * into job from private.audit_evidence_jobs
     where id=j_id and owner_id=actor and expires_at>now() for update;
   if not found then return null; end if;
   if action='download' then
     if job.status<>'ready' then return null; end if;
     -- Previously assembled external archives are invalid after a sharing decision is withdrawn.
     if job.scope->>'mode'='audit' and exists (
       select from jsonb_array_elements(job.snapshot->'items') i
       left join private.audit_evidence_share s on s.evidence_id=(i->>'evidenceId')::bigint
       where s.allowed is distinct from true
     ) then return null; end if;
     if job.scope->>'mode'='internal' and exists (
       select from jsonb_array_elements(job.snapshot->'items') i
       join private.audit_evidence_share s on s.evidence_id=(i->>'evidenceId')::bigint and not s.allowed
     ) then return null; end if;
     return job.scope || jsonb_build_object('lease',job.lease);
   end if;
   if job.status not in ('queued','incomplete') and not(job.status='building' and job.updated_at<now()-interval '5 minutes')
   then return jsonb_build_object('status',job.status); end if;
   update private.audit_evidence_jobs set status='building',updated_at=now(),lease=gen_random_uuid(),failure=null
     where id=j_id returning * into job;
   return jsonb_build_object('status','building','lease',job.lease,'snapshot',job.snapshot);
 elsif action='download_log' then
   actor:=(p->>'actor')::uuid;
   if not exists(select from public.profiles where user_id=actor and role='admin' and is_active) then return null; end if;
   select * into job from private.audit_evidence_jobs where id=j_id and owner_id=actor and status='ready';
   if found then perform private.audit_evidence_log('export_download',j_id::text,actor,(job.snapshot - 'items' - 'excluded' - 'controls' - 'missing')); return to_jsonb(true); end if;
   return to_jsonb(false);
 elsif action in ('ready','failed') then
   lease_id:=(p->>'lease')::uuid;
   update private.audit_evidence_jobs set status=case when action='ready' then 'ready' else 'incomplete' end,
     updated_at=now(), failure=case when action='failed' then p->'failure' else null end
     where id=j_id and lease=lease_id and status='building' and expires_at>now()
     returning owner_id into actor;
   if found then
     perform private.audit_evidence_log(case when action='ready' then 'export_ready' else 'export_failure' end,
        j_id::text,actor,case when action='failed' then jsonb_build_object('reason',p->'failure'->>'reason') else null end);
   end if;
   return jsonb_build_object('ok',found);
 end if;
 raise exception 'INVALID_ACTION' using errcode='22023';
end;
$$;
revoke all on function public.audit_evidence_package_worker(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.audit_evidence_package_worker(text,jsonb) to service_role;
commit;
