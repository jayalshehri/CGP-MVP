create function private.tpra_valid_web_url(value text)
returns boolean language sql immutable strict set search_path = '' as $$
  select length(value) <= 2048
    and value ~* '^https?://(\[[0-9a-f:.]+\]|[[:alnum:]_.-]+)(:[0-9]+)?([/?#][^[:space:]]*)?$'
    and value !~ '[[:cntrl:]]' and strpos(value,chr(92)) = 0
$$;

alter table public.third_parties add column company_website text
  constraint tpra_company_website check (private.tpra_valid_web_url(company_website));

create function private.tpra_check_web_scope()
returns trigger language plpgsql set search_path='' as $$
declare
  mode text := new.scope->>'website_mode';
  url text := nullif(new.scope->>'service_url','');
begin
  if new.state = 'draft' or (new.state = 'submitted' and old.state = 'draft') then
    if (mode is not null and mode not in ('web','not_applicable'))
       or (url is not null and (mode is distinct from 'web' or not private.tpra_valid_web_url(url)))
       or (new.scope->'website_confirmed' = 'true'::jsonb and (mode is null or (mode = 'web' and url is null))) then
      raise exception 'tpra_web_scope' using errcode='23514';
    end if;
  end if;
  if new.state = 'submitted' and old.state = 'draft' then
    if mode is null or new.scope->'website_confirmed' is distinct from 'true'::jsonb then
      raise exception 'tpra_web_scope' using errcode='23514';
    end if;
    new.service_snapshot := new.service_snapshot || jsonb_build_object('company_website',
      (select p.company_website from public.third_parties p where p.id=new.service_id));
  end if;
  return new;
end
$$;

-- Runs after tprm_assessment_guard takes the service lock and builds the submitted snapshot.
create trigger zz_tpra_web_scope before insert or update on public.third_party_service_assessments
for each row execute function private.tpra_check_web_scope();
