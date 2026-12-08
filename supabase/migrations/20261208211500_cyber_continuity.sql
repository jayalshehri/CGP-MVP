create table public.cyber_bcp_versions (
  id uuid not null, version integer not null, revision integer not null default 1,
  state text not null default 'draft' check(state in ('draft','review','approved')),
  body jsonb not null, decision_ref text, decision_on date, review_on date, review_note text,
  primary key(id,version)
);
create unique index cyber_bcp_one_draft on public.cyber_bcp_versions(id) where state<>'approved';
create table public.cyber_bcp_tests (
  id uuid primary key, plan_id uuid not null, version integer not null,revision integer not null,
  snapshot jsonb not null, day date not null,kind text not null check(kind in ('استمرارية التشغيل','تعافٍ من الكوارث','تعافٍ حي')),
  minutes integer not null check(minutes>=0),passed boolean not null,evidence text not null,
  gap text,owner text,due date,verified text,
  foreign key(plan_id,version) references public.cyber_bcp_versions(id,version)
);
create index cyber_bcp_test_lookup on public.cyber_bcp_tests(plan_id,version,day desc);
create table public.cyber_bcp_log (
  request_id uuid primary key,plan_id uuid not null,version integer not null,action text not null,
  actor uuid not null,at timestamptz not null default now()
);
alter table public.cyber_bcp_versions enable row level security;
alter table public.cyber_bcp_tests enable row level security;
alter table public.cyber_bcp_log enable row level security;
revoke all on public.cyber_bcp_versions,public.cyber_bcp_tests,public.cyber_bcp_log from public,anon,authenticated;
grant select on public.cyber_bcp_versions,public.cyber_bcp_tests,public.cyber_bcp_log to authenticated;
create policy bcp_read on public.cyber_bcp_versions for select to authenticated using ((select public.ir_can_rehearse()));
create policy bcp_read_tests on public.cyber_bcp_tests for select to authenticated using ((select public.ir_can_rehearse()));
create policy bcp_read_log on public.cyber_bcp_log for select to authenticated using ((select public.ir_can_rehearse()));

create function public.cyber_bcp_action(p_id uuid,p_version integer,p_revision integer,p_action text,p_data jsonb,p_request uuid)
returns void language plpgsql security definer set search_path='' as $$
declare
  item public.cyber_bcp_versions; b jsonb:=p_data->'body'; k text; req text[];
  today date:=(now() at time zone 'Asia/Riyadh')::date;
  the_day date; due_day date; elapsed integer; success boolean; is_director boolean;
begin
  if not public.ir_can_rehearse() then raise exception 'forbidden'; end if;
  if p_request is null or p_id is null or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>150000 then raise exception 'invalid input'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  if exists(select from public.cyber_bcp_log where request_id=p_request and plan_id=p_id and actor=auth.uid() and action=p_action) then return; end if;
  select * into item from public.cyber_bcp_versions where id=p_id and version=p_version for update;
  if p_action in ('save','create') then
    if jsonb_typeof(b) is distinct from 'object' or coalesce(length(btrim(b->>'name')),0) not between 1 and 160 then raise exception 'name required'; end if;
    for k in select jsonb_object_keys(b) loop
      if k in ('noData','linked','critical') then
        if jsonb_typeof(b->k)<>'boolean' then raise exception 'invalid option'; end if;
      elsif jsonb_typeof(b->k)<>'string' or length(b->>k)>3500 then raise exception 'invalid field'; end if;
    end loop;
  end if;
  if p_action='create' then
    if p_version<>1 or p_revision<>0 or exists(select from public.cyber_bcp_versions where id=p_id) then raise exception 'stale'; end if;
    insert into public.cyber_bcp_versions(id,version,body) values(p_id,1,b);
  else
    if item.id is null or item.revision is distinct from p_revision then raise exception 'stale'; end if;
    select cyber_role='cyber_director' into is_director from public.profiles where user_id=auth.uid();
    case p_action
      when 'save' then
        if item.state<>'draft' then raise exception 'not draft'; end if;
        update public.cyber_bcp_versions set body=b,revision=revision+1 where id=p_id and version=p_version;
      when 'submit' then
        if item.state<>'draft' then raise exception 'not draft'; end if;
        b:=item.body;
        req:=array['name','owner','alternate','coverage','dependencies','impact','maximum','rto','trigger','authority','minimum','fallback','contacts','system','recoveryOwner','acceptance','acceptor'];
        if coalesce((b->>'linked')::boolean,false) then req:=req||array['externalRef']; else req:=req||array['environment','steps']; end if;
        if not coalesce((b->>'noData')::boolean,false) then
          req:=req||array['rpo'];
          if not coalesce((b->>'linked')::boolean,false) then req:=req||array['source']; end if;
        end if;
        if coalesce((b->>'critical')::boolean,false) then req:=req||array['center','inclusion']; end if;
        foreach k in array req loop
          if coalesce(length(btrim(b->>k)),0)=0 then raise exception 'incomplete'; end if;
          if k in ('rto','rpo','maximum') and (b->>k)!~'^\d{1,8}$' then raise exception 'invalid objective'; end if;
        end loop;
        if (b->>'rto')::int<1 or (b->>'rto')::int>(b->>'maximum')::int then raise exception 'invalid objective'; end if;
        update public.cyber_bcp_versions set state='review',revision=revision+1 where id=p_id and version=p_version;
      when 'approve','return' then
        if not is_director or item.state<>'review' then raise exception 'forbidden'; end if;
        if p_action='approve' then
          the_day:=(p_data->>'date')::date; due_day:=(p_data->>'next')::date;
          if the_day is null or the_day>today or due_day is null or due_day<=the_day or coalesce(length(btrim(p_data->>'reference')),0) not between 1 and 200 then raise exception 'invalid decision'; end if;
          update public.cyber_bcp_versions set state='approved',revision=revision+1,decision_ref=btrim(p_data->>'reference'),decision_on=the_day,review_on=due_day where id=p_id and version=p_version;
        else
          if coalesce(length(btrim(p_data->>'reason')),0) not between 1 and 1000 then raise exception 'reason required'; end if;
          update public.cyber_bcp_versions set state='draft',review_note=btrim(p_data->>'reason'),revision=revision+1 where id=p_id and version=p_version;
        end if;
      when 'revise' then
        if item.state<>'approved' or exists(select from public.cyber_bcp_versions where id=p_id and version>p_version) then raise exception 'stale'; end if;
        insert into public.cyber_bcp_versions(id,version,body) values(p_id,p_version+1,item.body);
      when 'test' then
        the_day:=(p_data->>'day')::date;
        if the_day is null or the_day>today or coalesce(p_data->>'minutes','')!~'^\d{1,8}$' or coalesce(item.body->>'rto','')!~'^\d{1,8}$' or
          coalesce(length(btrim(p_data->>'evidence')),0) not between 1 and 1500 or jsonb_typeof(p_data->'met') is distinct from 'boolean' then raise exception 'invalid test'; end if;
        elapsed:=(p_data->>'minutes')::int;
        if (item.body->>'rto')::int<1 then raise exception 'invalid objective'; end if;
        success:=(p_data->>'met')::boolean and elapsed<=(item.body->>'rto')::int;
        if not success then
          due_day:=(p_data->>'due')::date;
          if coalesce(length(btrim(p_data->>'gap')),0) not between 1 and 1500 or coalesce(length(btrim(p_data->>'owner')),0) not between 1 and 200 or due_day is null or due_day<the_day then raise exception 'improvement required'; end if;
        end if;
        insert into public.cyber_bcp_tests(id,plan_id,version,revision,snapshot,day,kind,minutes,passed,evidence,gap,owner,due)
          values(p_request,p_id,p_version,p_revision,item.body,the_day,p_data->>'kind',elapsed,success,btrim(p_data->>'evidence'),
            case when not success then p_data->>'gap' end,case when not success then p_data->>'owner' end,due_day);
      when 'verify' then
        if coalesce(length(btrim(p_data->>'proof')),0) not between 1 and 1500 then raise exception 'proof required'; end if;
        update public.cyber_bcp_tests set verified=btrim(p_data->>'proof') where id=(p_data->>'test')::uuid and plan_id=p_id and version=p_version and not passed and verified is null;
        if not found then raise exception 'stale'; end if;
      else raise exception 'invalid action';
    end case;
  end if;
  insert into public.cyber_bcp_log(request_id,plan_id,version,actor,action) values(p_request,p_id,p_version,auth.uid(),p_action);
end $$;
revoke all on function public.cyber_bcp_action(uuid,integer,integer,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.cyber_bcp_action(uuid,integer,integer,text,jsonb,uuid) to authenticated;
notify pgrst,'reload schema';
