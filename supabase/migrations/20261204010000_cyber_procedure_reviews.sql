create table public.cyber_procedure_reviews (
  id uuid primary key, policy_id text not null, policy_version int not null,
  policy_revision int not null, title text not null, procedure_text text not null,
  clauses jsonb not null, findings jsonb, version int not null default 1,
  revision int not null default 1, status text not null default 'review'
    check(status in ('review','director','approved','returned')),
  reviewer uuid, updated_at timestamptz not null default now(),
  foreign key(policy_id,policy_version) references public.cyber_policy_library_versions(policy_id,version)
);
create table public.cyber_procedure_decisions (
  id bigint generated always as identity primary key,
  review_id uuid not null references public.cyber_procedure_reviews,
  version int not null, actor uuid, actor_name text not null,
  action text not null, note text, snapshot jsonb not null, created_at timestamptz not null default now()
);
create index cyber_procedure_decision_history on public.cyber_procedure_decisions(review_id,id);
alter table public.cyber_procedure_reviews enable row level security;
alter table public.cyber_procedure_decisions enable row level security;
revoke all on public.cyber_procedure_reviews, public.cyber_procedure_decisions from public,anon,authenticated;
grant select on public.cyber_procedure_reviews, public.cyber_procedure_decisions to authenticated;
create policy read_cyber_reviews on public.cyber_procedure_reviews for select to authenticated using
(exists(select 1 from public.profiles p where p.user_id=(select auth.uid()) and p.is_active and p.cyber_active
 and p.cyber_role in ('cyber_director','cybersecurity_team','admin')));
create policy read_cyber_review_history on public.cyber_procedure_decisions for select to authenticated using
(exists(select 1 from public.cyber_procedure_reviews r where r.id=review_id));

create function public.cyber_procedure_review_action(p_id uuid,p_revision int,p_action text,p_data jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
 actor uuid := auth.uid(); role_code text; signer text; item public.cyber_procedure_reviews;
 source public.cyber_policy_library_versions; line jsonb; n int; decisions jsonb := p_data->'findings';
begin
 select p.cyber_role::text,coalesce(nullif(trim(p.display_name),''),p.user_id::text) into role_code,signer
 from public.profiles p where p.user_id=actor and p.is_active and p.cyber_active;
 if role_code is null or role_code not in ('cybersecurity_team','cyber_director') then raise exception 'forbidden'; end if;
 if p_id is null or p_data is null or octet_length(p_data::text)>2000000 then raise exception 'invalid request'; end if;
 select * into item from public.cyber_procedure_reviews where id=p_id for update;
 if p_action='create' then
   if found or p_revision is distinct from 0 then raise exception 'stale'; end if;
 elsif not found or p_revision is distinct from item.revision then raise exception 'stale'; end if;
 if p_action in ('create','revise') then
   if role_code<>'cybersecurity_team' then raise exception 'forbidden'; end if;
   select * into source from public.cyber_policy_library_versions where policy_id=p_data->>'policy'
    and version=(p_data->>'version')::int and revision=(p_data->>'revision')::int
    and status in ('approved','published') and policy_id not like 'standard-%' for share;
   if not found or source.document_data is null then raise exception 'policy changed'; end if;
   if coalesce(length(trim(p_data->>'title')),0) not between 1 and 200
     or coalesce(length(trim(p_data->>'text')),0) not between 1 and 100000
     or jsonb_typeof(p_data->'clauses') is distinct from 'array' then raise exception 'invalid document'; end if;
   if jsonb_array_length(p_data->'clauses') not between 1 and 2000
     or exists(select from jsonb_array_elements(p_data->'clauses') c where jsonb_typeof(c)<>'string' or trim(c#>>'{}')='')
     then raise exception 'invalid clauses'; end if;
   if p_action='create' then
     insert into public.cyber_procedure_reviews(id,policy_id,policy_version,policy_revision,title,procedure_text,clauses)
     values(p_id,source.policy_id,source.version,source.revision,trim(p_data->>'title'),p_data->>'text',p_data->'clauses');
   else
     update public.cyber_procedure_reviews set policy_id=source.policy_id,policy_version=source.version,policy_revision=source.revision,
       title=trim(p_data->>'title'),procedure_text=p_data->>'text',clauses=p_data->'clauses',version=version+1,
       revision=revision+1,updated_at=now(),findings=null,reviewer=null,status='review' where id=p_id;
   end if;
 elsif p_action in ('save','return') then
   if p_action='save' and (item.status<>'review' or role_code<>'cybersecurity_team') then raise exception 'forbidden'; end if;
   if item.status='review' then
     if jsonb_typeof(decisions) is distinct from 'array' or jsonb_array_length(decisions)<>jsonb_array_length(item.clauses)
       or exists(select from jsonb_array_elements(decisions) f where jsonb_typeof(f) is distinct from 'object'
         or coalesce(f->>'state','') not in ('pending','covered','partial','conflict','missing','context')
         or jsonb_typeof(f->'quote') is distinct from 'string' or jsonb_typeof(f->'note') is distinct from 'string')
       then raise exception 'invalid findings'; end if;
   end if;
   if p_action='save' then
     update public.cyber_procedure_reviews set findings=decisions,revision=revision+1,updated_at=now() where id=p_id;
   else
   if not ((item.status='review' and role_code='cybersecurity_team') or
           (item.status='director' and role_code='cyber_director')) or coalesce(length(trim(p_data->>'note')),0) not between 1 and 4000
     then raise exception 'return not allowed'; end if;
   update public.cyber_procedure_reviews set status='returned',reviewer=null,findings=case when item.status='review' then decisions else findings end,revision=revision+1,updated_at=now() where id=p_id;
   end if;
 elsif p_action in ('confirm','approve') then
   perform 1 from public.cyber_policy_library_versions where policy_id=item.policy_id and version=item.policy_version
    and revision=item.policy_revision and status in ('approved','published') for share;
   if not found then raise exception 'policy changed'; end if;
   if item.clauses is distinct from p_data->'clauses' then raise exception 'policy text changed'; end if;
   if p_action='confirm' then
     if item.status<>'review' or role_code<>'cybersecurity_team' then raise exception 'forbidden'; end if;
     if jsonb_typeof(decisions) is distinct from 'array' or jsonb_array_length(decisions)<>jsonb_array_length(item.clauses)
       then raise exception 'incomplete coverage'; end if;
     n:=0;
     for line in select value from jsonb_array_elements(decisions) loop
       if line->>'state'='covered' and length(trim(line->>'quote'))>0 and strpos(item.procedure_text,line->>'quote')>0 then n:=n+1;
       elsif line->>'state'='context' and length(trim(line->>'note'))>0 then null;
       else raise exception 'unresolved finding'; end if;
     end loop;
     if n=0 then raise exception 'no covered requirements'; end if;
     update public.cyber_procedure_reviews set findings=decisions,reviewer=actor,status='director',revision=revision+1,updated_at=now() where id=p_id;
   else
     if role_code<>'cyber_director' or item.status<>'director' or item.reviewer is null or actor=item.reviewer then raise exception 'forbidden'; end if;
     update public.cyber_procedure_reviews set status='approved',revision=revision+1,updated_at=now() where id=p_id;
   end if;
 else raise exception 'unknown action'; end if;
 insert into public.cyber_procedure_decisions(review_id,version,actor,actor_name,action,note,snapshot)
 select id,version,auth.uid(),signer,p_action,left(p_data->>'note',4000),
   case when p_action in ('create','revise') then jsonb_build_object('policy',policy_id,'version',policy_version,'revision',policy_revision,'title',title,'text',procedure_text,'clauses',clauses)
        when p_action in ('confirm','save','return','approve') then jsonb_build_object('policy',policy_id,'policy_version',policy_version,'policy_revision',policy_revision,'findings',findings) else '{}'::jsonb end
 from public.cyber_procedure_reviews where id=p_id;
end $$;
revoke all on function public.cyber_procedure_review_action(uuid,int,text,jsonb) from public,anon;
grant execute on function public.cyber_procedure_review_action(uuid,int,text,jsonb) to authenticated;

-- Preserve earlier decisions but withdraw readiness as soon as the reviewed source changes.
create function public.cyber_procedure_source_changed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  with invalidated as (
    update public.cyber_procedure_reviews set status='returned',reviewer=null,revision=revision+1,updated_at=now()
    where policy_id=old.policy_id and policy_version=old.version and status<>'returned'
    returning id,version,policy_revision
  )
  insert into public.cyber_procedure_decisions(review_id,version,actor,actor_name,action,note,snapshot)
  select id,version,auth.uid(),'مدار','invalidate','تغيّر إصدار السياسة المرجعي. يلزم إعادة الفحص.',
    jsonb_build_object('policy',old.policy_id,'policy_version',old.version,'previous_revision',policy_revision,'new_revision',new.revision)
    from invalidated;
  return new;
end $$;
revoke all on function public.cyber_procedure_source_changed() from public,anon,authenticated;
create trigger cyber_procedure_source_changed after update on public.cyber_policy_library_versions
for each row when (old.status in ('approved','published') and (old.revision is distinct from new.revision or old.status is distinct from new.status or old.document_data is distinct from new.document_data))
execute function public.cyber_procedure_source_changed();
notify pgrst, 'reload schema';
