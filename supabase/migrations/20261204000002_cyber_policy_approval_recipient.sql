alter table public.cyber_policy_versions
  add column assigned_approver_id uuid,
  add column assigned_approver_name text;

create function public.cyber_policy_approvers()
returns table (user_id uuid, display_name text, role_code text)
language sql stable security definer set search_path='' as $$
  select p.user_id,
    coalesce(nullif(trim(p.display_name),''), 'حساب ' || left(p.user_id::text,8)) as display_name,
    p.cyber_role::text
  from public.profiles p
  where p.is_active and p.cyber_active and p.cyber_role in ('admin','cyber_director')
    and exists (select 1 from public.profiles me where me.user_id=auth.uid() and me.is_active
      and me.cyber_active and me.cyber_role in ('admin','cyber_director','cybersecurity_team'))
  order by display_name, p.user_id
$$;
revoke all on function public.cyber_policy_approvers() from public,anon;
grant execute on function public.cyber_policy_approvers() to authenticated;

-- Replace the old RPC signature atomically so PostgREST resolves existing named calls.
drop function public.cyber_policy_action(text,integer,integer,text,text,text);

create function public.cyber_policy_action(p_action text, p_version integer, p_revision integer,
    p_filename text default null, p_content text default null, p_reference text default null, p_recipient uuid default null)
returns integer language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  actor_role text;
  policy public.cyber_policy_versions;
  recipient_name text;
  content bytea;
  new_version integer;
begin
  select p.cyber_role::text into actor_role from public.profiles p
    where p.user_id=actor and p.is_active and p.cyber_active;
  if actor_role is null or actor_role not in ('admin','cyber_director','cybersecurity_team') then
    raise exception 'forbidden' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('cyber_policy_acceptable_use',0));
  if p_action='create' then
    select version into new_version from public.cyber_policy_versions where status in ('draft','review','approved');
    if found then return new_version; end if;
    select coalesce(max(version),0)+1 into new_version from public.cyber_policy_versions;
    insert into public.cyber_policy_versions(version, filename, document_data)
    select new_version, prior.filename, prior.document_data
      from (select 1) seed left join public.cyber_policy_versions prior on prior.status='published';
    return new_version;
  end if;
  select * into policy from public.cyber_policy_versions where version=p_version for update;
  if not found or policy.revision is distinct from p_revision then raise exception 'stale'; end if;
  if p_action in ('approve','return') and policy.status='review'
     and policy.assigned_approver_id is distinct from actor then
    raise exception 'not_assigned_approver' using errcode='42501';
  end if;
  if p_action='upload' and policy.status='draft' then
    if length(p_filename) not between 1 and 160 or p_filename is null or p_content is null or length(p_content)>4194304 then raise exception 'invalid_file'; end if;
    content:=decode(p_content,'base64');
    if not ((lower(p_filename) like '%.pdf' and substring(content from 1 for 5)=decode('255044462d','hex')) or
            (lower(p_filename) like '%.docx' and substring(content from 1 for 4)=decode('504b0304','hex'))) then raise exception 'invalid_file'; end if;
    update public.cyber_policy_versions set filename=p_filename, document_data=content, revision=revision+1 where version=p_version;
  elsif p_action='submit' and policy.document_data is not null and
    (policy.status='draft' or (policy.status='review' and not exists (
      select 1 from public.cyber_policy_approvers() a where a.user_id=policy.assigned_approver_id
    ))) then
    select a.display_name into recipient_name from public.cyber_policy_approvers() a where a.user_id=p_recipient;
    if not found then raise exception 'eligible_recipient_required'; end if;
    update public.cyber_policy_versions set status='review', assigned_approver_id=p_recipient,
      assigned_approver_name=recipient_name,revision=revision+1 where version=p_version;
  elsif actor_role in ('admin','cyber_director') and p_action='return' and policy.status='review' then
    update public.cyber_policy_versions set status='draft',assigned_approver_id=null,assigned_approver_name=null,revision=revision+1 where version=p_version;
  elsif actor_role in ('admin','cyber_director') and p_action='approve' and policy.status='review' and length(trim(p_reference)) between 1 and 200 then
    update public.cyber_policy_versions set status='approved',approval_reference=trim(p_reference),approved_by=actor,approved_at=now(),revision=revision+1 where version=p_version;
  elsif actor_role in ('admin','cyber_director') and p_action='publish' and policy.status='approved' then
    update public.cyber_policy_versions set status='archived',revision=revision+1 where status='published';
    update public.cyber_policy_versions set status='published',published_at=now(),revision=revision+1 where version=p_version;
  else raise exception 'invalid_transition'; end if;
  return p_version;
end $$;
revoke all on function public.cyber_policy_action(text,integer,integer,text,text,text,uuid) from public,anon;
grant execute on function public.cyber_policy_action(text,integer,integer,text,text,text,uuid) to authenticated;
