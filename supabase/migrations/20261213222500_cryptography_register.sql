-- Each submission is an immutable assessment of one use, not a new asset.
create table public.crypto_assessments (
  id uuid primary key default gen_random_uuid(),
  usage_id uuid not null,
  revision integer not null check (revision > 0),
  standard text not null default 'NCS-2:2026' check (standard = 'NCS-2:2026'),
  asset_id bigint references public.assets(id) on delete set null,
  evidence_id bigint references public.evidence(id) on delete set null,
  risk_id bigint references public.cyber_risks(id) on delete set null,
  project_id bigint references public.cybersecurity_projects(id) on delete set null,
  details jsonb not null check (jsonb_typeof(details) = 'object' and octet_length(details::text) <= 50000),
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid(),
  unique (usage_id,revision)
);
create index crypto_by_asset on public.crypto_assessments(asset_id);
create index crypto_by_evidence on public.crypto_assessments(evidence_id);
create index crypto_by_risk on public.crypto_assessments(risk_id);
create index crypto_by_project on public.crypto_assessments(project_id);
alter table public.crypto_assessments enable row level security;
revoke all on public.crypto_assessments from public, anon, authenticated;
grant select on public.crypto_assessments to authenticated;
grant insert(id,usage_id,revision,asset_id,evidence_id,risk_id,project_id,details)
  on public.crypto_assessments to authenticated;

create policy crypto_read on public.crypto_assessments for select to authenticated using (
  (select private.current_user_role()) in ('admin','cyber_director')
  and exists (select 1 from public.profiles p where p.user_id=(select auth.uid())
    and p.cyber_active and p.cyber_role in ('admin','cyber_director') and p.is_active)
);
create policy crypto_record on public.crypto_assessments for insert to authenticated with check (
  created_by=(select auth.uid()) and (select private.current_user_role())='admin'
  and exists (select 1 from public.profiles p where p.user_id=(select auth.uid())
    and p.cyber_active and p.cyber_role='admin' and p.is_active)
  and exists (select 1 from public.assets a where a.id=asset_id)
  and (risk_id is null or exists (select 1 from public.cyber_risks r
    where r.id=crypto_assessments.risk_id and r.asset_id=crypto_assessments.asset_id))
  and (project_id is null or exists (select 1 from public.cybersecurity_projects p where p.id=crypto_assessments.project_id))
  and (evidence_id is null or exists (select 1 from public.evidence e where e.id=crypto_assessments.evidence_id))
);

create function private.validate_crypto_revision() returns trigger language plpgsql
  security invoker set search_path='' as $$
begin
  if new.revision > 1 and not exists (
    select from public.crypto_assessments prev where prev.usage_id=new.usage_id
    and prev.revision=new.revision-1 and prev.asset_id=new.asset_id
  ) then raise exception 'invalid previous revision'; end if;
  if exists (select from unnest(array['name','kind','level','owner','scope','classification','protocol','algorithm','keyLength','exchange','management','quantum','priority']) k
    where jsonb_typeof(new.details->k) is distinct from 'string' or btrim(new.details->>k)='')
    or new.details->>'level' not in ('basic','advanced')
    or new.details->>'quantum' not in ('unknown','none','hybrid','psk','qkd')
    or jsonb_typeof(new.details->'ratings') is distinct from 'object'
    or jsonb_typeof(new.details->'extra') is distinct from 'array'
    or exists (select from jsonb_array_elements(new.details->'extra') v where jsonb_typeof(v)<>'string')
    or exists (select from jsonb_each_text(new.details->'ratings') r where r.value is null
      or r.value not in ('pass','fail','partial','pending'))
    then raise exception 'invalid assessment'; end if;
  return new;
end $$;
create trigger crypto_revision before insert on public.crypto_assessments
  for each row execute function private.validate_crypto_revision();
notify pgrst,'reload schema';
