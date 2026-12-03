create table public.control_protection_links (
  control_id bigint not null references public.controls(id),
  applied_id bigint not null references public.applied_controls(id),
  evidence_id bigint references public.evidence(id),
  request_id uuid not null unique,
  created_by uuid not null references public.profiles(user_id),
  primary key (control_id, applied_id)
);
alter table public.control_protection_links enable row level security;
revoke all on public.control_protection_links from public, anon, authenticated;
grant select on public.control_protection_links to authenticated;
create policy read_visible_protection on public.control_protection_links for select to authenticated
using (exists (select 1 from public.controls c where c.id=control_id)
  and exists (select 1 from public.applied_controls a where a.id=applied_id));
create index control_protection_applied_idx on public.control_protection_links(applied_id);

create function private.document_control_protection(p_control bigint, p_request uuid, p_data jsonb)
returns bigint language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  role_name text := private.current_user_role();
  applied bigint := (p_data->>'applied_id')::bigint;
  proof bigint := (p_data->>'evidence_id')::bigint;
  prior bigint;
begin
  if actor is null or coalesce(role_name,'') not in ('admin','cybersecurity_team','control_owner')
    or not exists(select 1 from public.controls c join public.frameworks f on f.id=c.framework_id
      where c.id=p_control and f.is_active and (role_name<>'control_owner' or c.control_owner_id=actor))
  then raise exception 'ac_forbidden' using errcode='42501'; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_request::text,0));
  select l.applied_id into prior from public.control_protection_links l
    where l.request_id=p_request and l.created_by=actor and l.control_id=p_control;
  if found then return prior; end if;
  if proof is not null and not exists(select 1 from public.evidence e
    where e.id=proof and e.control_id=p_control and e.is_current)
  then raise exception 'ac_evidence' using errcode='23514'; end if;

  if applied is null then
    if role_name='control_owner' then
      insert into public.applied_controls(name_ar,implementation_scope,owner_id,review_due)
      values(btrim(p_data->>'name'),btrim(p_data->>'scope'),actor,(p_data->>'due')::date)
      returning id into applied;
    else
      applied := (private.assurance_command('create_control',p_data)->>'id')::bigint;
    end if;
  elsif not exists(select 1 from public.applied_controls a where a.id=applied
    and (role_name<>'control_owner' or a.owner_id=actor))
  then raise exception 'ac_forbidden' using errcode='42501'; end if;

  insert into public.control_protection_links(control_id,applied_id,evidence_id,request_id,created_by)
  values(p_control,applied,proof,p_request,actor)
  on conflict(control_id,applied_id) do update set evidence_id=coalesce(excluded.evidence_id,control_protection_links.evidence_id);
  return applied;
end $$;
revoke all on function private.document_control_protection(bigint,uuid,jsonb) from public, anon;
grant execute on function private.document_control_protection(bigint,uuid,jsonb) to authenticated;
create function public.document_control_protection(p_control bigint,p_request uuid,p_data jsonb)
returns bigint language sql security invoker set search_path='' as $$
 select private.document_control_protection(p_control,p_request,p_data)
$$;
revoke all on function public.document_control_protection(bigint,uuid,jsonb) from public, anon;
grant execute on function public.document_control_protection(bigint,uuid,jsonb) to authenticated;
