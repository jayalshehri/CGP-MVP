-- The published PDF can carry a transcribed, numbered index for accessible clause review.
alter table public.cyber_policy_library_versions add column procedure_clauses jsonb
  check (procedure_clauses is null or jsonb_typeof(procedure_clauses)='array');
create function public.clear_changed_policy_index() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.document_data is distinct from old.document_data then new.procedure_clauses := null; end if;
  return new;
end $$;
create trigger clear_changed_policy_index before update of document_data on public.cyber_policy_library_versions
for each row execute function public.clear_changed_policy_index();

alter table public.cyber_procedure_reviews drop constraint cyber_procedure_reviews_status_check;
alter table public.cyber_procedure_reviews add constraint cyber_procedure_reviews_status_check
  check(status in ('draft','review','director','approved','returned','archived'));
alter table public.cyber_procedure_reviews add column replaces uuid references public.cyber_procedure_reviews(id);
create unique index cyber_procedure_one_successor on public.cyber_procedure_reviews(replaces) where replaces is not null;
create policy read_effective_procedures on public.cyber_procedure_reviews for select to authenticated using (
  status='approved' and exists(select 1 from public.profiles where user_id=(select auth.uid()) and is_active and cyber_active and cyber_role='control_owner'));
alter policy read_cyber_review_history on public.cyber_procedure_decisions using (
  exists(select 1 from public.profiles where user_id=(select auth.uid()) and is_active and cyber_active
  and cyber_role in ('cyber_director','cybersecurity_team','admin')));

-- Keep prior action semantics and grants behind a single public entry point.
alter function public.cyber_procedure_review_action(uuid,int,text,jsonb) rename to cyber_procedure_review_decide;
revoke all on function public.cyber_procedure_review_decide(uuid,int,text,jsonb) from public,anon,authenticated;
create function public.cyber_procedure_review_action(p_id uuid,p_revision int,p_action text,p_data jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  item public.cyber_procedure_reviews;
  prior public.cyber_procedure_reviews;
  source public.cyber_policy_library_versions;
  signer text;
  actor_role text;
  body text := trim(p_data->>'text');
  heading text := trim(p_data->>'title');
  terms jsonb := p_data->'clauses';
begin
  select cyber_role::text,coalesce(nullif(trim(display_name),''),user_id::text) into actor_role,signer
    from public.profiles where user_id=auth.uid() and is_active and cyber_active;
  if actor_role is null or actor_role not in ('cybersecurity_team','cyber_director') then raise exception 'forbidden'; end if;
  if p_id is null or p_data is null or octet_length(p_data::text)>2000000 then raise exception 'invalid request'; end if;
  select * into item from public.cyber_procedure_reviews where id=p_id for update;
  if p_revision is distinct from coalesce(item.revision,0) then raise exception 'stale revision'; end if;

  if p_action in ('draft','submit','create','revise','approve','confirm') then
    if p_action in ('draft','create','revise') then
      select * into source from public.cyber_policy_library_versions where policy_id=p_data->>'policy'
        and version=(p_data->>'version')::int and revision=(p_data->>'revision')::int for share;
    else
      select * into source from public.cyber_policy_library_versions where policy_id=item.policy_id
        and version=item.policy_version and revision=item.policy_revision for share;
    end if;
    if source.policy_id is null or source.status not in ('approved','published') or source.document_data is null
       or source.policy_id like 'standard-%' then raise exception 'policy changed'; end if;
    if source.procedure_clauses is not null and terms is distinct from source.procedure_clauses then raise exception 'policy clauses changed'; end if;
  end if;

  if p_action='draft' then
    if actor_role<>'cybersecurity_team' or coalesce(length(heading),0) not between 1 and 200 or coalesce(length(body),0) not between 1 and 100000
       or jsonb_typeof(terms) is distinct from 'array' then raise exception 'invalid draft'; end if;
    if jsonb_array_length(terms) not between 1 and 2000 or exists (
       select from jsonb_array_elements(terms) c where jsonb_typeof(c)<>'string' or trim(c#>>'{}')='') then raise exception 'invalid clauses'; end if;
    if item.id is null then
      if p_data->>'replaces' is not null then
        select * into strict prior from public.cyber_procedure_reviews where id=(p_data->>'replaces')::uuid and status='approved' and policy_id=source.policy_id for update;
      end if;
      insert into public.cyber_procedure_reviews(id,policy_id,policy_version,policy_revision,title,procedure_text,clauses,status,replaces,version)
        values(p_id,source.policy_id,source.version,source.revision,heading,body,terms,'draft',prior.id,coalesce(prior.version+1,1));
    else
      if item.status not in ('draft','returned','review') or (item.replaces is not null and item.policy_id<>source.policy_id) then raise exception 'cannot edit this version'; end if;
      update public.cyber_procedure_reviews set title=heading,procedure_text=body,policy_id=source.policy_id,policy_version=source.version,
        policy_revision=source.revision,findings=case when body=procedure_text and terms=clauses then findings end,
        clauses=terms,reviewer=null,status='draft',revision=revision+1,updated_at=now(),
        version=case when item.status='draft' then version else version+1 end where id=p_id;
    end if;
  elsif p_action='submit' then
    if actor_role<>'cybersecurity_team' or item.status is distinct from 'draft' or item.clauses is distinct from terms then raise exception 'cannot submit'; end if;
    update public.cyber_procedure_reviews set status='review',revision=revision+1,updated_at=now() where id=p_id;
  else
    if item.status in ('draft','archived') or (item.status='approved' and p_action='revise') then raise exception 'invalid transition'; end if;
    perform public.cyber_procedure_review_decide(p_id,p_revision,p_action,p_data);
    if p_action='approve' and item.replaces is not null then
      update public.cyber_procedure_reviews set status='archived',revision=revision+1,updated_at=now() where id=item.replaces and status='approved';
    end if;
    return;
  end if;
  insert into public.cyber_procedure_decisions(review_id,version,actor,actor_name,action,snapshot)
    select id,version,auth.uid(),signer,p_action,jsonb_build_object('title',title,'text',procedure_text,'policy',policy_id,
      'policy_version',policy_version,'policy_revision',policy_revision,'clauses',clauses) from public.cyber_procedure_reviews where id=p_id;
end $$;
revoke all on function public.cyber_procedure_review_action(uuid,int,text,jsonb) from public,anon;
grant execute on function public.cyber_procedure_review_action(uuid,int,text,jsonb) to authenticated;
notify pgrst,'reload schema';
