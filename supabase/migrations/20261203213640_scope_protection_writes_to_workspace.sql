create or replace function private.document_control_protection(p_control bigint, p_request uuid, p_data jsonb)
returns bigint language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  applied bigint := (p_data->>'applied_id')::bigint;
  proof bigint := (p_data->>'evidence_id')::bigint;
  prior bigint;
begin
  if actor is null or not exists (select 1 from public.profiles p where p.user_id=actor and p.is_active and p.cyber_active and p.cyber_role='admin')
    or not exists(select 1 from public.controls c join public.frameworks f on f.id=c.framework_id
      where c.id=p_control and f.is_active)
  then raise exception 'ac_forbidden' using errcode='42501'; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_request::text,0));
  select l.applied_id into prior from public.control_protection_links l
    where l.request_id=p_request and l.created_by=actor and l.control_id=p_control;
  if found then return prior; end if;
  if proof is not null and not exists(select 1 from public.evidence e
    where e.id=proof and e.control_id=p_control and e.is_current)
  then raise exception 'ac_evidence' using errcode='23514'; end if;

  if applied is null then
    applied := (private.assurance_command('create_control',p_data)->>'id')::bigint;
  elsif not exists(select 1 from public.applied_controls a where a.id=applied)
  then raise exception 'ac_forbidden' using errcode='42501'; end if;

  insert into public.control_protection_links(control_id,applied_id,evidence_id,request_id,created_by)
  values(p_control,applied,proof,p_request,actor)
  on conflict(control_id,applied_id) do update set evidence_id=coalesce(excluded.evidence_id,control_protection_links.evidence_id);
  return applied;
end $$;
