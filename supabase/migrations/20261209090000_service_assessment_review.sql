-- The service review belongs to the versioned assessment scope, which the
-- existing TPRA workflow snapshots when verifying evidence and issuing a decision.
set local lock_timeout = '5s';
alter table public.third_party_service_assessments
  drop constraint third_party_service_assessments_scope_check,
  add constraint third_party_service_assessments_scope_check check (
    jsonb_typeof(scope)='object' and octet_length((scope-'service_review')::text)<=2500
    and octet_length(scope::text)<=262144
  );

create function private.check_service_review(v jsonb, submitted boolean, approved boolean)
returns void language plpgsql immutable set search_path='' as $$
declare
  item jsonb;
  required_keys text[] := array['scope','eligibility','data','access','providers','operations','incident','continuity','exit','contract'];
  keys text[] := '{}';
begin
  if jsonb_typeof(v) is distinct from 'object'
    or jsonb_typeof(v->'criteria') is distinct from 'array'
    or jsonb_typeof(v->'risks') is distinct from 'array'
    or not (v ?& array['boundary','dependency','primaryRegisterId'])
    or jsonb_typeof(v->'boundary') is distinct from 'string'
    or jsonb_typeof(v->'dependency') is distinct from 'string'
    or jsonb_typeof(v->'primaryRegisterId') is distinct from 'string'
    or ((v->>'primaryRegisterId')<>'' and (v->>'primaryRegisterId')!~'^[1-9][0-9]{0,14}$')
    or (submitted and (btrim(v->>'boundary')='' or btrim(v->>'dependency')=''))
  then raise exception 'service_review_scope' using errcode='23514'; end if;
  for item in select jsonb_array_elements(v->'criteria') loop
    if jsonb_typeof(item) is distinct from 'object'
      or not (item ?& array['key','state','evidence','title'])
      or exists(select from jsonb_each(item) e where jsonb_typeof(e.value)<>'string')
      or item->>'key'=any(keys) or (item->>'key'<>all(required_keys) and item->>'key' not like 'custom-%')
      or item->>'state' not in ('','met','partial','open','na')
      or (submitted and (item->>'state'='' or btrim(item->>'title')='' or btrim(item->>'evidence')=''))
    then raise exception 'service_review_criteria' using errcode='23514'; end if;
    if approved and item->>'state' not in ('met','na') then raise exception 'service_review_decision' using errcode='23514'; end if;
    keys:=array_append(keys,item->>'key');
  end loop;
  if not (required_keys <@ keys) then raise exception 'service_review_criteria' using errcode='23514'; end if;
  for item in select jsonb_array_elements(v->'risks') loop
    if jsonb_typeof(item) is distinct from 'object'
      or not (item ?& array['scenario','reason','likelihood','impact','residualLikelihood','residualImpact','evidence','treatment','owner','due','registerId'])
      or exists(select from jsonb_each(item) e where jsonb_typeof(e.value)<>'string')
      or exists(select from jsonb_each_text(item) e where e.key in ('likelihood','impact','residualLikelihood','residualImpact') and e.value !~ '^[1-5]?$')
      or (item->>'registerId'<>'' and item->>'registerId'!~'^[1-9][0-9]{0,14}$')
      or (submitted and (btrim(item->>'scenario')='' or btrim(item->>'reason')='' or item->>'likelihood'='' or item->>'impact'=''))
      or (submitted and (item->>'residualLikelihood'<>'' or item->>'residualImpact'<>'') and (item->>'residualLikelihood'='' or item->>'residualImpact'='' or btrim(item->>'evidence')=''))
      or (submitted and (btrim(item->>'treatment')<>'' or btrim(item->>'owner')<>'' or item->>'due'<>'') and (btrim(item->>'owner')='' or btrim(item->>'treatment')='' or item->>'due'!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'))
    then raise exception 'service_review_risk' using errcode='23514'; end if;
    if approved and item->>'residualImpact'='' then raise exception 'service_review_decision' using errcode='23514'; end if;
  end loop;
end $$;

create function private.guard_service_review() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  v jsonb:=new.scope->'service_review';
  ref text;
begin
  if v is null then
    if tg_op='UPDATE' and old.scope ? 'service_review' then raise exception 'service_review_scope' using errcode='23514'; end if;
    return new;
  end if;
  perform private.check_service_review(v,new.state<>'draft',coalesce(new.state='decided' and new.decision='approved',false));
  for ref in select v->>'primaryRegisterId' union select r->>'registerId' from jsonb_array_elements(v->'risks') r loop
    if ref<>'' and not exists(select from public.cyber_risks where id=ref::bigint) then raise exception 'service_review_link' using errcode='23514'; end if;
  end loop;
  return new;
end $$;
revoke all on function private.guard_service_review() from public, anon, authenticated;
revoke all on function private.check_service_review(jsonb,boolean,boolean) from public, anon;
grant execute on function private.check_service_review(jsonb,boolean,boolean) to authenticated;
create trigger tpra_service_review before insert or update on public.third_party_service_assessments
for each row execute function private.guard_service_review();
