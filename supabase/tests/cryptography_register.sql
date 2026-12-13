-- Temporary records only, in a QA database.
begin;
do $$
declare r text; uid uuid;
begin
  foreach r in array array['admin','cyber_director','control_owner'] loop
    uid := gen_random_uuid();
    insert into auth.users(id) values(uid);
    insert into public.profiles(user_id,role,is_active,cyber_role,cyber_active) values(uid,r,true,r,true)
      on conflict(user_id) do update set role=r, cyber_role=r, is_active=true, cyber_active=true;
    perform set_config('ncs_test.'||r,uid::text,true);
  end loop;
end $$;
set local role authenticated;
do $$
declare
  asset bigint;
  use_id uuid := gen_random_uuid();
  data jsonb := '{"name":"portal","kind":"tls","level":"basic","owner":"IT","scope":"internal","classification":"internal","protocol":"TLS 1.3","algorithm":"AES","keyLength":"128","exchange":"unknown","management":"HSM","quantum":"unknown","priority":"medium","ratings":{},"extra":[]}';
begin
  perform set_config('request.jwt.claim.sub',current_setting('ncs_test.admin'),true);
  insert into public.assets(name_ar,asset_type,business_owner) values('QA','application','QA') returning id into asset;
  insert into public.crypto_assessments(asset_id,usage_id,revision,details) values(asset,use_id,1,data),(asset,gen_random_uuid(),1,data);
  insert into public.crypto_assessments(asset_id,usage_id,revision,details) values(asset,use_id,2,data);
  begin
    insert into public.crypto_assessments(asset_id,usage_id,revision,details) values(asset,use_id,2,data);
    raise exception 'duplicate revision accepted';
  exception when unique_violation then null; end;
  perform set_config('request.jwt.claim.sub',current_setting('ncs_test.cyber_director'),true);
  if (select count(*) from public.crypto_assessments where asset_id=asset)<>3 then raise exception 'director read'; end if;
  begin
    insert into public.crypto_assessments(asset_id,usage_id,revision,details) values(asset,use_id,3,data);
    raise exception 'director write';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',current_setting('ncs_test.control_owner'),true);
  if exists(select from public.crypto_assessments where usage_id=use_id) then raise exception 'access leak'; end if;
end $$;
rollback;
