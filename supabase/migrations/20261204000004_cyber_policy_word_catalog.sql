-- Old clients continue to see the acceptable-use policy during rollout.
alter table public.cyber_policy_versions rename to cyber_policy_library_versions;
alter table public.cyber_policy_library_versions
  add column policy_id text not null default 'acceptable-use' check (policy_id in (
    'corporate-cybersecurity',
    'compliance-with-cybersecurity-legislation-and-regulations',
    'configuration-and-hardening',
    'anti-malware',
    'servers-security',
    'network-security',
    'email-security',
    'acceptable-use',
    'cybersecurity-review-and-audit',
    'identity-and-access-management',
    'human-resources',
    'cybersecurity-event-logs-and-monitoring-management',
    'patch-management',
    'workstations-and-mobile-devices-and-byod-security',
    'third-party-cybersecurity',
    'penetration-testing',
    'vulnerabilities-management',
    'cybersecurity-incident-and-threat-management',
    'database-security',
    'web-applications-protection',
    'cryptography',
    'cybersecurity-risk-management',
    'cloud-computing-and-hosting-cybersecurity',
    'cybersecurity-business-continuity',
    'physical-security',
    'cybersecurity-industrial-controls-systems',
    'asset-management',
    'backup-and-recovery',
    'data-cybersecurity',
    'ssdlc',
    'storage-media-policy'
  )),
  drop constraint cyber_policy_versions_pkey,
  add primary key (policy_id, version);
drop index public.cyber_policy_one_pending;
drop index public.cyber_policy_one_published;
create unique index cyber_policy_one_pending on public.cyber_policy_library_versions (policy_id)
  where status in ('draft','review','approved');
create unique index cyber_policy_one_published on public.cyber_policy_library_versions (policy_id)
  where status='published';

create view public.cyber_policy_versions with (security_invoker=true) as
  select version,status,revision,filename,document_data,owner_id,approval_reference,approved_by,
    approved_at,published_at,assigned_approver_id,assigned_approver_name,organization_name,
    document_author,prepared_by,prepared_name,prepared_at,approved_name
  from public.cyber_policy_library_versions where policy_id='acceptable-use';
revoke all on public.cyber_policy_versions from public,anon,authenticated;
grant select on public.cyber_policy_versions to authenticated;

create function public.cyber_policy_catalog_action(p_policy text, p_action text, p_version integer, p_revision integer,
    p_filename text default null, p_content text default null, p_reference text default null, p_recipient uuid default null)
returns integer language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  actor_role text;
  actor_name text;
  fields jsonb;
  policy public.cyber_policy_library_versions;
  recipient_name text;
  content bytea;
  new_version integer;
begin
  select p.cyber_role::text, coalesce(nullif(trim(p.display_name),''),'حساب ' || left(actor::text,8)) into actor_role, actor_name from public.profiles p
    where p.user_id=actor and p.is_active and p.cyber_active;
  if actor_role is null or actor_role not in ('admin','cyber_director','cybersecurity_team') then
    raise exception 'forbidden' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('cyber_policy_' || p_policy,0));
  if p_action='create' then
    select version into new_version from public.cyber_policy_library_versions where policy_id=p_policy and status in ('draft','review','approved');
    if found then return new_version; end if;
    select coalesce(max(version),0)+1 into new_version from public.cyber_policy_library_versions where policy_id=p_policy;
    insert into public.cyber_policy_library_versions(policy_id, version, filename, document_data, organization_name, document_author)
    select p_policy, new_version, prior.filename, prior.document_data, prior.organization_name, prior.document_author
      from (select 1) seed left join public.cyber_policy_library_versions prior on prior.policy_id=p_policy and prior.status='published';
    return new_version;
  end if;
  select * into policy from public.cyber_policy_library_versions where policy_id=p_policy and version=p_version for update;
  if not found or policy.revision is distinct from p_revision then raise exception 'stale'; end if;
  if p_action in ('approve','manager_sign','return') and policy.status='review'
     and policy.assigned_approver_id is distinct from actor then
    raise exception 'not_assigned_approver' using errcode='42501';
  end if;
  if p_action in ('upload','save_draft') and policy.status='draft' then
    if length(p_filename) not between 1 and 160 or p_filename is null or p_content is null or length(p_content)>4194304 then raise exception 'invalid_file'; end if;
    content:=decode(p_content,'base64');
    if not ((lower(p_filename) like '%.pdf' and substring(content from 1 for 5)=decode('255044462d','hex')) or
            (lower(p_filename) like '%.docx' and substring(content from 1 for 4)=decode('504b0304','hex'))) then raise exception 'invalid_file'; end if;
    if p_action='save_draft' then
      fields := p_reference::jsonb;
      if coalesce(length(trim(fields->>'organization')),0) > 160 or coalesce(length(trim(fields->>'author')),0) > 160 then
        raise exception 'invalid_fields';
      end if;
    end if;
    update public.cyber_policy_library_versions set organization_name=nullif(trim(fields->>'organization'),''),
      document_author=nullif(trim(fields->>'author'),''),filename=p_filename, document_data=content, revision=revision+1 where policy_id=p_policy and version=p_version;
  elsif p_action='preparer_sign' and policy.document_data is not null and
    (policy.status='draft' or (policy.status='review' and not exists (
      select 1 from public.cyber_policy_approvers() a where a.user_id=policy.assigned_approver_id
    ))) then
    if p_recipient=actor then raise exception 'separate_signers_required'; end if;
    if policy.prepared_at is not null then raise exception 'return_before_resigning'; end if;
    select a.display_name into recipient_name from public.cyber_policy_approvers() a where a.user_id=p_recipient;
    if not found then raise exception 'eligible_recipient_required'; end if;
    update public.cyber_policy_library_versions set status='review',
      prepared_by=actor,
      prepared_name=actor_name,
      prepared_at=now(),
      assigned_approver_id=p_recipient,
      assigned_approver_name=recipient_name,revision=revision+1 where policy_id=p_policy and version=p_version;
  elsif actor_role in ('admin','cyber_director') and p_action='return' and policy.status='review' then
    update public.cyber_policy_library_versions set status='draft',prepared_by=null,prepared_name=null,prepared_at=null,assigned_approver_id=null,assigned_approver_name=null,revision=revision+1 where policy_id=p_policy and version=p_version;
  elsif p_action='recover_draft' and policy.status='review'
    and not exists (select 1 from public.cyber_policy_approvers() a where a.user_id=policy.assigned_approver_id) then
    update public.cyber_policy_library_versions set status='draft',assigned_approver_id=null,assigned_approver_name=null,
      prepared_by=null,prepared_name=null,prepared_at=null,revision=revision+1 where policy_id=p_policy and version=p_version;
  elsif actor_role in ('admin','cyber_director') and p_action='manager_sign' and policy.status='review'
    and policy.prepared_at is not null and actor<>policy.prepared_by then
    update public.cyber_policy_library_versions set status='archived', revision=revision+1 where policy_id=p_policy and status='published';
    update public.cyber_policy_library_versions set status='published',approved_by=actor,approved_name=actor_name,
      approved_at=now(),published_at=now(),revision=revision+1 where policy_id=p_policy and version=p_version;
  elsif actor_role in ('admin','cyber_director') and policy.prepared_at is null and p_action='approve' and policy.status='review' and length(trim(p_reference)) between 1 and 200 then
    update public.cyber_policy_library_versions set status='approved',approval_reference=trim(p_reference),approved_by=actor,approved_at=now(),revision=revision+1 where policy_id=p_policy and version=p_version;
  elsif actor_role in ('admin','cyber_director') and p_action='publish' and policy.status='approved' then
    update public.cyber_policy_library_versions set status='archived',revision=revision+1 where policy_id=p_policy and status='published';
    update public.cyber_policy_library_versions set status='published',published_at=now(),revision=revision+1 where policy_id=p_policy and version=p_version;
  else raise exception 'invalid_transition'; end if;
  return p_version;
end $$;

revoke all on function public.cyber_policy_catalog_action(text,text,integer,integer,text,text,text,uuid) from public,anon;
grant execute on function public.cyber_policy_catalog_action(text,text,integer,integer,text,text,text,uuid) to authenticated;

create or replace function public.cyber_policy_action(p_action text, p_version integer, p_revision integer,
    p_filename text default null, p_content text default null, p_reference text default null, p_recipient uuid default null)
returns integer language sql security invoker set search_path='' as $$
  select public.cyber_policy_catalog_action('acceptable-use',p_action,p_version,p_revision,p_filename,p_content,p_reference,p_recipient)
$$;
notify pgrst, 'reload schema';
