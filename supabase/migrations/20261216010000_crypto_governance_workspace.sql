-- Additive governance registers. The prior assessment history is preserved.
create table public.crypto_usages (
 id uuid primary key default gen_random_uuid(),
 asset_id bigint not null references public.assets(id),
 name text not null check(length(btrim(name)) between 1 and 200),
 owner text not null check(length(btrim(owner)) between 1 and 150),
 kind text not null check(kind in ('tls','ipsec','storage','certificates','signing','keys','ssh','dns','bluetooth','mobile','wifi','kerberos','e2ee','rng','other')),
 classification text not null check(classification in ('','public','internal','confidential','restricted')),
 scope text not null check(scope in ('داخلي','خارجي','داخلي وخارجي','معزول')),
 level text not null check(level in ('basic','advanced')),
 cloud boolean not null default false,
 sensitive boolean not null default false,
 data_state text not null check(data_state in ('transit','rest','processing','other')),
 is_test boolean not null default false,
 rationale text not null check(length(btrim(rationale)) between 1 and 1000),
 created_at timestamptz not null default now(),
 created_by uuid not null default auth.uid() references auth.users(id),
 check((not cloud and classification not in ('confidential','restricted')) or level='advanced')
);
create index crypto_usages_asset_idx on public.crypto_usages(asset_id);
create table public.crypto_materials (
 id uuid primary key default gen_random_uuid(),
 usage_id uuid not null references public.crypto_usages(id),
 name text not null check(length(btrim(name)) between 1 and 150),
 type text not null check(type in ('certificate','key')),
 role text not null,
 algorithm text not null check(length(btrim(algorithm)) between 1 and 150),
 protection text not null check(protection in ('hsm','software','unknown')),
 starts_on date not null,
 expires_on date not null check(expires_on>starts_on),
 lifecycle text not null check(lifecycle in ('active','retired','revoked','destroyed')),
 evidence_id bigint references public.evidence(id),
 created_at timestamptz not null default now(),
 created_by uuid not null default auth.uid() references auth.users(id),
 updated_at timestamptz not null default now(),
 check((type='certificate' and role in ('root','intermediate','end')) or (type='key' and role in ('private','symmetric')))
);
create index crypto_materials_usage_idx on public.crypto_materials(usage_id);
create index crypto_materials_evidence_idx on public.crypto_materials(evidence_id) where evidence_id is not null;
create table public.crypto_verifications (
 id uuid primary key default gen_random_uuid(),
 assessment_id uuid not null unique references public.crypto_assessments(id),
 reviewer uuid not null default auth.uid() references auth.users(id),
 decision text not null check(decision in ('verified','returned')),
 note text not null check(length(btrim(note)) between 1 and 1500),
 created_at timestamptz not null default now()
);
alter table public.crypto_usages enable row level security;
alter table public.crypto_materials enable row level security;
alter table public.crypto_verifications enable row level security;
revoke all on public.crypto_usages,public.crypto_materials,public.crypto_verifications from anon,authenticated;
grant select,insert on public.crypto_usages,public.crypto_materials,public.crypto_verifications to authenticated;
grant update(name,type,role,algorithm,protection,starts_on,expires_on,lifecycle,evidence_id) on public.crypto_materials to authenticated;
create policy crypto_usage_read on public.crypto_usages for select to authenticated using (((select private.current_user_role()) in ('admin','cyber_director') and exists(select 1 from public.profiles p where p.user_id=(select auth.uid()) and p.is_active and p.cyber_active and p.cyber_role in ('admin','cyber_director'))));
create policy crypto_usage_insert on public.crypto_usages for insert to authenticated with check (((select private.current_user_role())='admin' and exists(select 1 from public.profiles p where p.user_id=(select auth.uid()) and p.is_active and p.cyber_active and p.cyber_role='admin')) and created_by=(select auth.uid()));
create policy crypto_material_read on public.crypto_materials for select to authenticated using (((select private.current_user_role()) in ('admin','cyber_director') and exists(select 1 from public.profiles p where p.user_id=(select auth.uid()) and p.is_active and p.cyber_active and p.cyber_role in ('admin','cyber_director'))));
create policy crypto_material_insert on public.crypto_materials for insert to authenticated with check (((select private.current_user_role())='admin' and exists(select 1 from public.profiles p where p.user_id=(select auth.uid()) and p.is_active and p.cyber_active and p.cyber_role='admin')) and created_by=(select auth.uid()));
create policy crypto_material_update on public.crypto_materials for update to authenticated using (((select private.current_user_role())='admin' and exists(select 1 from public.profiles p where p.user_id=(select auth.uid()) and p.is_active and p.cyber_active and p.cyber_role='admin'))) with check (((select private.current_user_role())='admin' and exists(select 1 from public.profiles p where p.user_id=(select auth.uid()) and p.is_active and p.cyber_active and p.cyber_role='admin')));
create policy crypto_verification_read on public.crypto_verifications for select to authenticated using (((select private.current_user_role()) in ('admin','cyber_director') and exists(select 1 from public.profiles p where p.user_id=(select auth.uid()) and p.is_active and p.cyber_active and p.cyber_role in ('admin','cyber_director'))));
create policy crypto_verification_insert on public.crypto_verifications for insert to authenticated with check (((select private.current_user_role()) in ('admin','cyber_director') and exists(select 1 from public.profiles p where p.user_id=(select auth.uid()) and p.is_active and p.cyber_active and p.cyber_role in ('admin','cyber_director'))) and reviewer=(select auth.uid()));
create or replace function private.crypto_class_rank(v text) returns integer language sql immutable set search_path='' as $$
 select case v when 'public' then 1 when 'internal' then 2 when 'confidential' then 3 when 'restricted' then 4 else 0 end
$$;
create or replace function private.crypto_usage_guard() returns trigger language plpgsql set search_path='' as $$
declare c text;
begin
 select data_classification into c from public.assets where id=new.asset_id;
 if not found then raise exception 'invalid asset'; end if;
 if private.crypto_class_rank(new.classification)<private.crypto_class_rank(c) then raise exception 'classification below asset'; end if;
 if (new.cloud or private.crypto_class_rank(c)>=3) and new.level<>'advanced' then raise exception 'advanced level required'; end if;
 return new;
end $$;
create trigger crypto_usage_guard before insert on public.crypto_usages for each row execute function private.crypto_usage_guard();
create or replace function private.crypto_material_guard() returns trigger language plpgsql set search_path='' as $$
begin
 if new.evidence_id is not null and not exists(select 1 from public.evidence e join public.controls c on c.id=e.control_id join public.frameworks f on f.id=c.framework_id where e.id=new.evidence_id and f.code='ECC' and c.control_code in ('2-8-3-1','2-8-3-2','2-8-3-3')) then raise exception 'invalid material evidence'; end if;
 new.updated_at=now(); return new;
end $$;
create trigger crypto_material_guard before insert or update on public.crypto_materials for each row execute function private.crypto_material_guard();
create or replace function private.crypto_v2_assessment_guard() returns trigger language plpgsql set search_path='' as $$
declare u public.crypto_usages%rowtype; c text; ev record;
begin
 if new.details->>'engine' is distinct from '2' then return new; end if; -- legacy client during deployment; legacy records never count as verified
 select * into u from public.crypto_usages where id=new.usage_id;
 if not found or new.asset_id is distinct from u.asset_id or new.details->>'kind' is distinct from u.kind then raise exception 'invalid inventory relation'; end if;
 select data_classification into c from public.assets where id=u.asset_id;
 if new.details->>'level' is distinct from (case when u.cloud or private.crypto_class_rank(c)>=3 or private.crypto_class_rank(u.classification)>=3 then 'advanced' else u.level end) then raise exception 'invalid required level'; end if;
 if new.risk_id is not null and not exists(select 1 from public.cyber_risks r where r.id=new.risk_id and r.asset_id=u.asset_id and r.is_test=u.is_test and r.deleted_at is null) then raise exception 'invalid risk scope'; end if;
 if jsonb_typeof(new.details->'checkEvidence') is distinct from 'object' then raise exception 'invalid evidence references'; end if;
 for ev in select * from jsonb_each_text(new.details->'checkEvidence') loop
   if ev.value='0' then continue; end if;
   if ev.value !~ '^[0-9]+$' or not exists(select 1 from public.evidence e join public.controls c on c.id=e.control_id join public.frameworks f on f.id=c.framework_id where e.id=ev.value::bigint and f.code='ECC' and c.control_code in ('2-8-3-1','2-8-3-2','2-8-3-3')) then raise exception 'invalid assessment evidence'; end if;
 end loop;
 return new;
end $$;
create trigger crypto_v2_assessment_guard before insert on public.crypto_assessments for each row execute function private.crypto_v2_assessment_guard();
create or replace function private.crypto_verification_guard() returns trigger language plpgsql set search_path='' as $$
declare a public.crypto_assessments%rowtype; u public.crypto_usages%rowtype; section text; required text[]; c text; d jsonb;
begin
 select * into a from public.crypto_assessments where id=new.assessment_id;
 if not found or a.created_by is null or new.reviewer=a.created_by or a.details->>'engine' is distinct from '2' or exists(select 1 from public.crypto_assessments later where later.usage_id=a.usage_id and later.revision>a.revision) then raise exception 'independent latest revision required'; end if;
 select * into u from public.crypto_usages where id=a.usage_id;
 if not found then raise exception 'inventory required'; end if;
 if new.decision='returned' then return new; end if;
 d=a.details;
 select data_classification into c from public.assets where id=u.asset_id;
 if private.crypto_class_rank(c)=0 or private.crypto_class_rank(u.classification)<private.crypto_class_rank(c) or coalesce(d->>'nextReview','')='' or (d->>'nextReview')::date < (now() at time zone 'Asia/Riyadh')::date then raise exception 'classification or review date incomplete'; end if;
 if (u.cloud or private.crypto_class_rank(c)>=3 or private.crypto_class_rank(u.classification)>=3 or u.level='advanced') and d->>'level' is distinct from 'advanced' then raise exception 'advanced protection required'; end if;
 if d->>'quantum' is distinct from 'hybrid' or d->>'activated' is distinct from 'true' or d->>'combiner' is distinct from 'true' or coalesce(upper(d->>'quantumDetail'),'') not in ('ML-KEM-768','ML-KEM-1024','FRODOKEM-976','FRODOKEM-1344') or (d->>'level'='advanced' and coalesce(upper(d->>'quantumDetail'),'') not in ('ML-KEM-1024','FRODOKEM-1344')) then raise exception 'quantum mechanism incomplete'; end if;
 -- Only supported, explicit technical profiles can be approved in this release.
 if u.kind='tls' then
   if u.data_state<>'transit' or d->>'downgrade' is distinct from 'true' then raise exception 'TLS scope/downgrade incomplete'; end if;
   if upper(d->>'protocol')='TLS 1.3' then
     if not ((upper(d->>'algorithm')='TLS_AES_128_GCM_SHA256' and d->>'keyLength'='128' and d->>'level'='basic') or (upper(d->>'algorithm') in ('TLS_AES_256_GCM_SHA384','TLS_CHACHA20_POLY1305_SHA256') and d->>'keyLength'='256')) then raise exception 'TLS suite not supported'; end if;
   elsif upper(d->>'protocol')='TLS 1.2' then
     if coalesce(btrim(d->>'legacyReason'),'')='' or d->>'downgrade' is distinct from 'true' or not ((upper(d->>'algorithm') in ('TLS_ECDHE_ECDSA_WITH_AES_128_GCM_SHA256','TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256') and d->>'keyLength'='128' and d->>'level'='basic') or (upper(d->>'algorithm')='TLS_ECDHE_ECDSA_WITH_AES_256_GCM_SHA384' and d->>'keyLength'='256')) then raise exception 'legacy TLS requirements incomplete'; end if;
   else raise exception 'unsupported TLS version'; end if;
   required:=array['1-2','2-5','6-1','6-2','3-6','4-1','4-3','5-1','5-2','2-4','3-2'];
 elsif u.kind='ipsec' then
   if u.data_state<>'transit' or upper(d->>'protocol')<>'IKEV2 / ESP' or upper(d->>'algorithm') not in ('ENCR_AES_GCM_16','ENCR_AES_CCM_16') or d->>'keyLength' not in ('128','192','256') or (d->>'level'='advanced' and d->>'keyLength'<>'256') then raise exception 'IPsec parameters unsupported'; end if;
   required:=array['1-2','2-5','6-1','6-2','3-6','4-1','4-2','2-4','2-2','3-2'];
 elsif u.kind='storage' then
   if u.data_state<>'rest' then raise exception 'storage scope incomplete'; end if;
   if upper(d->>'algorithm') not in ('AES-GCM','AES-XTS','AES-CCM') or d->>'keyLength' not in ('128','192','256') or (d->>'level'='advanced' and d->>'keyLength'<>'256') or (upper(d->>'algorithm')='AES-XTS' and d->>'protocol' !~* 'disk|volume|قرص|وحدة تخزين') then raise exception 'storage parameters unsupported'; end if;
   required:=array['1-2','2-5','6-1','6-2','3-1','2-4','2-2'];
   if upper(d->>'algorithm') in ('AES-GCM','AES-CCM') then required:=array_append(required,'3-2'); end if;
 else raise exception 'specialist verification required'; end if;
 if (d->>'algorithm') ~* 'AES|Camellia|Serpent' then required:=array_append(required,'2-2'); end if;
 if (d->>'algorithm') ~* 'ChaCha20|SNOW|SOSEMANUK' then required:=array_append(required,'2-1'); end if;
 if (concat(d->>'algorithm',' ',d->>'exchange',' ',d->>'protocol')) ~* '\m(MD5|SHA[- ]?1|RC4|DES|3DES|RC2|NULL)\M' then raise exception 'legacy algorithm'; end if;
 required:=required||array(select jsonb_array_elements_text(d->'extra'));
 foreach section in array required loop
   if d->'ratings'->>section is distinct from 'pass' or coalesce(d->'checkEvidence'->>section,'') !~ '^[0-9]+$' or not exists(
      select 1 from public.evidence e join public.controls c on c.id=e.control_id join public.frameworks f on f.id=c.framework_id
      where e.id=(d->'checkEvidence'->>section)::bigint and e.status='accepted' and e.is_current and (e.valid_until is null or e.valid_until>=(now() at time zone 'Asia/Riyadh')::date) and f.code='ECC'
      and ((section like '6-%' and c.control_code='2-8-3-2') or (section not like '6-%' and c.control_code in ('2-8-3-1','2-8-3-3')))) then raise exception 'section evidence incomplete: %',section; end if;
 end loop;
 return new;
end $$;
create trigger crypto_verification_guard before insert on public.crypto_verifications for each row execute function private.crypto_verification_guard();
revoke execute on function private.crypto_usage_guard(),private.crypto_material_guard(),private.crypto_v2_assessment_guard(),private.crypto_verification_guard() from public,anon,authenticated;
