-- Preserve the playbook and revision that participants actually rehearsed.
create table public.ir_drills (
  id uuid primary key,
  version integer not null references public.ir_plan_versions,
  revision integer not null,
  playbook text not null,
  participants text not null default '',
  answers jsonb not null default '[]',
  started_at timestamptz not null default now(),
  event_id bigint unique references public.ir_plan_events
);
create table public.ir_exercise_tasks (
  id uuid primary key,
  event_id bigint not null references public.ir_plan_events,
  title text not null,
  owner_name text not null,
  due_date date not null,
  created_by uuid not null,
  verification text,
  closed_by uuid,
  closed_at timestamptz
);
create index ir_drill_version on public.ir_drills(version,started_at);
create index ir_tasks_event on public.ir_exercise_tasks(event_id);

create function public.ir_can_rehearse() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select from public.profiles where user_id=auth.uid() and is_active and cyber_active
    and cyber_role in ('admin','cybersecurity_team','cyber_director'))
$$;
alter table public.ir_drills enable row level security;
alter table public.ir_exercise_tasks enable row level security;
revoke all on public.ir_drills,public.ir_exercise_tasks from public,anon,authenticated;
grant select on public.ir_drills,public.ir_exercise_tasks to authenticated;
create policy ir_drill_read on public.ir_drills for select to authenticated using ((select public.ir_can_rehearse()));
create policy ir_task_read on public.ir_exercise_tasks for select to authenticated using ((select public.ir_can_rehearse()));

create function public.ir_drill_action(p_id uuid,p_action text,p_data jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  d public.ir_drills;
  plan public.ir_plan_versions;
  people text := btrim(p_data->>'participants');
  answer jsonb := p_data->'answer';
  result_text text := btrim(p_data->>'result');
  event_key bigint;
  report text;
  signer text;
begin
  if not public.ir_can_rehearse() then raise exception 'forbidden'; end if;
  if p_id is null or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>30000 then raise exception 'invalid input'; end if;
  if p_action='start' then
    select * into strict plan from public.ir_plan_versions where version=(p_data->>'version')::int for share;
    if plan.revision is distinct from (p_data->>'revision')::int then raise exception 'stale revision'; end if;
    insert into public.ir_drills(id,version,revision,playbook) values(p_id,plan.version,plan.revision,plan.sections->>'playbook') on conflict(id) do nothing;
    return;
  end if;
  select * into strict d from public.ir_drills where id=p_id for update;
  if p_action='finish' and d.event_id is not null then return; end if;
  if d.event_id is not null or jsonb_array_length(d.answers) is distinct from (p_data->>'step')::int then raise exception 'stale drill'; end if;
  if p_action='step' then
    if jsonb_array_length(d.answers)>=3 or coalesce(length(people),0) not between 1 and 300 or
      exists(select from unnest(array['prompt','decision','authority','escalation']) k
        where jsonb_typeof(answer->k) is distinct from 'string' or length(btrim(answer->>k)) not between 1 and 600)
      then raise exception 'invalid step'; end if;
    update public.ir_drills set participants=people,answers=answers||jsonb_build_array(answer) where id=p_id;
  elsif p_action='finish' then
    if jsonb_array_length(d.answers)<>3 or coalesce(length(result_text),0) not between 1 and 1000 then raise exception 'invalid result'; end if;
    select string_agg(concat_ws(E'\n',value->>'prompt','القرار وسببه: '||(value->>'decision'),'صاحب القرار: '||(value->>'authority'),'التصعيد: '||(value->>'escalation')),E'\n\n' order by ordinality)
      into report from jsonb_array_elements(d.answers) with ordinality;
    select coalesce(nullif(trim(display_name),''),user_id::text) into signer from public.profiles where user_id=auth.uid();
    insert into public.ir_plan_events(version,revision,action,actor,actor_name,note) values
      (d.version,d.revision,'exercise',auth.uid(),signer,concat_ws(E'\n','تمرين الفدية',to_char(d.started_at at time zone 'Asia/Riyadh','YYYY-MM-DD'),'الفرق المشاركة: '||d.participants,report,'النتيجة: '||result_text))
      returning id into event_key;
    update public.ir_drills set event_id=event_key where id=p_id;
  else raise exception 'invalid action'; end if;
end $$;

create function public.ir_exercise_task_action(p_id uuid,p_event bigint,p_action text,p_data jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  title_text text := btrim(p_data->>'title');
  owner_text text := btrim(p_data->>'owner');
  proof text := btrim(p_data->>'verification');
  due date := (p_data->>'due')::date;
begin
  if not public.ir_can_rehearse() then raise exception 'forbidden'; end if;
  if not exists(select from public.ir_plan_events where id=p_event and action='exercise') then raise exception 'exercise required'; end if;
  if p_action='create' then
    if coalesce(length(title_text),0) not between 1 and 600 or coalesce(length(owner_text),0) not between 1 and 200 or due is null then raise exception 'invalid task'; end if;
    insert into public.ir_exercise_tasks(id,event_id,title,owner_name,due_date,created_by)
      values(p_id,p_event,title_text,owner_text,due,auth.uid()) on conflict(id) do nothing;
  elsif p_action='close' then
    if coalesce(length(proof),0) not between 1 and 1000 then raise exception 'verification required'; end if;
    update public.ir_exercise_tasks set verification=proof,closed_by=auth.uid(),closed_at=now()
      where id=p_id and event_id=p_event and closed_at is null;
    if not found then raise exception 'task already closed or unavailable'; end if;
  else raise exception 'invalid action'; end if;
end $$;
revoke all on function public.ir_can_rehearse(), public.ir_drill_action(uuid,text,jsonb), public.ir_exercise_task_action(uuid,bigint,text,jsonb) from public,anon,authenticated;
grant execute on function public.ir_can_rehearse(), public.ir_drill_action(uuid,text,jsonb), public.ir_exercise_task_action(uuid,bigint,text,jsonb) to authenticated;
notify pgrst,'reload schema';
