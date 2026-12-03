-- A version belongs to the single acceptable-use pilot policy.
create table public.cyber_policy_versions (
  version integer primary key check (version > 0),
  status text not null default 'draft' check (status in ('draft','review','approved','published','archived')),
  revision integer not null default 1,
  filename text,
  document_data bytea,
  owner_id uuid default auth.uid(),
  approval_reference text,
  approved_by uuid,
  approved_at timestamptz,
  published_at timestamptz,
  check ((filename is null) = (document_data is null))
);
create unique index cyber_policy_one_pending on public.cyber_policy_versions ((true)) where status in ('draft','review','approved');
create unique index cyber_policy_one_published on public.cyber_policy_versions ((true)) where status='published';
alter table public.cyber_policy_versions enable row level security;
revoke all on public.cyber_policy_versions from anon, authenticated, public;
grant select on public.cyber_policy_versions to authenticated;
create policy cyber_policy_read on public.cyber_policy_versions for select to authenticated using (
  exists (select 1 from public.profiles p where p.user_id=auth.uid() and p.is_active and p.cyber_active
    and (p.cyber_role in ('admin','cyber_director','cybersecurity_team') or (p.cyber_role='control_owner' and status='published')))
);

create function public.cyber_policy_action(p_action text, p_version integer, p_revision integer,
    p_filename text default null, p_content text default null, p_reference text default null)
returns integer language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  actor_role text;
  policy public.cyber_policy_versions;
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
  if p_action='upload' and policy.status='draft' then
    if length(p_filename) not between 1 and 160 or p_filename is null or p_content is null or length(p_content)>4194304 then raise exception 'invalid_file'; end if;
    content:=decode(p_content,'base64');
    if not ((lower(p_filename) like '%.pdf' and substring(content from 1 for 5)=decode('255044462d','hex')) or
            (lower(p_filename) like '%.docx' and substring(content from 1 for 4)=decode('504b0304','hex'))) then raise exception 'invalid_file'; end if;
    update public.cyber_policy_versions set filename=p_filename, document_data=content, revision=revision+1 where version=p_version;
  elsif p_action='submit' and policy.status='draft' and policy.document_data is not null then
    update public.cyber_policy_versions set status='review',revision=revision+1 where version=p_version;
  elsif actor_role in ('admin','cyber_director') and p_action='return' and policy.status='review' then
    update public.cyber_policy_versions set status='draft',revision=revision+1 where version=p_version;
  elsif actor_role in ('admin','cyber_director') and p_action='approve' and policy.status='review' and length(trim(p_reference)) between 1 and 200 then
    update public.cyber_policy_versions set status='approved',approval_reference=trim(p_reference),approved_by=actor,approved_at=now(),revision=revision+1 where version=p_version;
  elsif actor_role in ('admin','cyber_director') and p_action='publish' and policy.status='approved' then
    update public.cyber_policy_versions set status='archived',revision=revision+1 where status='published';
    update public.cyber_policy_versions set status='published',published_at=now(),revision=revision+1 where version=p_version;
  else raise exception 'invalid_transition'; end if;
  return p_version;
end $$;
revoke all on function public.cyber_policy_action(text,integer,integer,text,text,text) from public,anon;
grant execute on function public.cyber_policy_action(text,integer,integer,text,text,text) to authenticated;

-- Start the pilot as an unpublished draft of the official template.
insert into public.cyber_policy_versions(version) values (1);
