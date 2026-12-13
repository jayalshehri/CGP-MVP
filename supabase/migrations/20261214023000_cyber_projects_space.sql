-- Operational details only. No changes to existing projects or their review workflow.
create table private.cgp_delivery (
 project_id bigint primary key references public.cybersecurity_projects(id) on delete restrict,
 phase smallint check(phase between 0 and 6),
 budget numeric(15,2), committed numeric(15,2), paid numeric(15,2),
 check (num_nonnulls(budget,committed,paid)=0 or
 (num_nonnulls(budget,committed,paid)=3 and paid>=0 and paid<=committed and committed<=budget and budget<=100000000000))
);
create table private.cgp_blocker (
 id uuid primary key default gen_random_uuid(),
 project_id bigint not null references public.cybersecurity_projects(id) on delete restrict,
 title text not null check(length(title) between 1 and 200), response text not null check(length(response) between 1 and 450),
 severity smallint not null check(severity between 0 and 2), closed boolean not null default false, created_at timestamptz not null default now()
);
create index on private.cgp_blocker(project_id);
alter table private.cgp_delivery enable row level security;
alter table private.cgp_blocker enable row level security;
revoke all on private.cgp_delivery,private.cgp_blocker from public,anon,authenticated;
alter table private.mp_project_tasks add column underway boolean not null default false,
 add column assignee text check(length(assignee)<=100),add column due date;
create function private.cgp_space(p_id bigint,p_op text,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $fn$
declare
 actor uuid:=auth.uid(); r text; actor_label text; result jsonb; task_id bigint; current_task private.mp_project_tasks;
 p public.cybersecurity_projects; dt1 date;dt2 date; v integer; task_state integer;
begin
 select pr.role,pr.display_name into r,actor_label from public.profiles pr where pr.user_id=actor and pr.is_active and pr.cyber_active and pr.cyber_role=pr.role;
 if r is null or r not in ('admin','cyber_director','cybersecurity_team','control_owner') or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>8000 then raise exception 'mp_denied';end if;
 if p_op='list' then
  if r in ('cybersecurity_team','control_owner') then
   select coalesce(jsonb_agg(item),'[]') into result from jsonb_array_elements(private.madar_project(0,'list','{}')) item
   join public.cybersecurity_projects c on c.id=(item->>'id')::bigint
   where c.executive_owner_code is distinct from 'dmo' and coalesce(c.executive_owner_other,'') !~* '(مكتب.*بيانات|^\s*dmo\s*$)';
   return result;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',c.id,'code',c.project_code,'name',c.name_ar,'description',c.description_ar,'status',c.status,'percent',c.progress_percent,
    'team',c.executive_owner_code,'other',c.executive_owner_other,'year',c.execution_year,'priority',c.portfolio_priority,
    'type',c.work_type,'owner',pr.display_name,'start',c.planned_start_date,'end',coalesce(c.target_end_date,c.forecast_end_date),
    'archived',c.archived_at is not null,'reason',c.archive_reason,'phase',case when cfg.skip_reason is null then pl.phase else 'skipped' end,
    'stage',d.phase,'budget',d.budget,'committed',d.committed,'paid',d.paid,'version',c.updated_at,
     'history',coalesce((select jsonb_agg(jsonb_build_object('month',h.m,'value',h.v) order by h.m)
     from (select distinct on (to_char(e.occurred_at at time zone 'Asia/Riyadh','YYYY-MM'))
       to_char(e.occurred_at at time zone 'Asia/Riyadh','YYYY-MM') m,(e.new_data->>'progress_percent')::numeric v
       from public.grc_audit_events e where e.entity_type='cybersecurity_projects' and e.entity_id=c.id::text
        and e.new_data->>'progress_percent' ~ '^[0-9]+([.][0-9]+)?$'
       order by to_char(e.occurred_at at time zone 'Asia/Riyadh','YYYY-MM') desc,e.occurred_at desc,e.id desc limit 13) h),'[]'),
    'risks',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'title',b.title,'action',b.response,'severity',b.severity,'closed',b.closed)
     order by b.closed,b.severity,b.created_at) from private.cgp_blocker b where b.project_id=c.id),'[]'),
    'tasks',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'title',t.title,'state',case when t.done then 2 when t.underway then 1 else 0 end,'owner',t.assignee,'due',t.due,'version',t.updated_at) order by t.id)
     from private.mp_project_tasks t where t.project_id=c.id),'[]')
    ) order by c.archived_at nulls first,c.execution_year nulls last,c.project_code,c.id),'[]') into result
  from public.cybersecurity_projects c left join private.cgp_delivery d on c.id=d.project_id
  left join private.mp_project_settings cfg on cfg.project_id=c.id left join private.madar_project_plans pl on pl.project_id=c.id
  left join public.profiles pr on pr.user_id=cfg.responsible
  where c.executive_owner_code is distinct from 'dmo' and coalesce(c.executive_owner_other,'') !~* '(مكتب.*بيانات|^\s*dmo\s*$)';
  return result;
 end if;
 if r<>'admin' then raise exception 'mp_denied'; end if;
 select * into p from public.cybersecurity_projects c where c.id=p_id and c.executive_owner_code is distinct from 'dmo'
   and coalesce(c.executive_owner_other,'') !~* '(مكتب.*بيانات|^\s*dmo\s*$)' for update;
 if p.id is null then raise exception 'mp_denied';end if;
 if p.archived_at is not null then raise exception 'mp_archived';end if;
 if (p_data->>'version')::timestamptz is distinct from p.updated_at then raise exception 'mp_stale';end if;
 if p_op='dates' then
  dt1:=(p_data->>'start')::date;dt2:=(p_data->>'end')::date;
  if not coalesce(dt1<=dt2 and dt1>=date '1900-01-01' and dt2<date '2200-01-01',false) then raise exception 'mp_input';end if;
  update public.cybersecurity_projects set planned_start_date=dt1,target_end_date=dt2,updated_at=clock_timestamp() where id=p.id;
 elsif p_op='progress' then
  v:=(p_data->>'percent')::int;
  if v is null or v not between 0 and 100 or coalesce(p_data->>'status','') not in ('completed','planned','in_progress','on_hold')
   or (v=100)<>(p_data->>'status'='completed') or (v>0 and p_data->>'status'='planned') then raise exception 'mp_input';end if;
  update public.cybersecurity_projects set progress_percent=v,status=p_data->>'status',updated_at=clock_timestamp() where id=p.id;
 elsif p_op='stage' then
  v:=(p_data->>'stage')::int;
  if v is null or v not between 0 and 6 then raise exception 'mp_input';end if;
  insert into private.cgp_delivery(project_id,phase) values(p.id,v) on conflict(project_id) do update set phase=excluded.phase;
 elsif p_op='budget' then
  if num_nonnulls(p_data->>'budget',p_data->>'committed',p_data->>'paid')<>3 then raise exception 'mp_input';end if;
  insert into private.cgp_delivery(project_id,budget,committed,paid) values(p.id,(p_data->>'budget')::numeric,(p_data->>'committed')::numeric,(p_data->>'paid')::numeric)
    on conflict(project_id) do update set budget=excluded.budget,committed=excluded.committed,paid=excluded.paid;
 elsif p_op='risk' then
  insert into private.cgp_blocker(project_id,title,response,severity) values(p.id,btrim(p_data->>'title'),btrim(p_data->>'action'),(p_data->>'severity')::int);
 elsif p_op='toggle' then
  update private.cgp_blocker set closed=not closed where project_id=p.id and id=(p_data->>'id')::uuid and closed=(p_data->>'closed')::boolean;
  if not found then raise exception 'mp_stale';end if;
 elsif p_op='task' then
  insert into private.mp_project_tasks(project_id,title,created_by,assignee,due)
   values(p.id,btrim(p_data->>'title'),actor,nullif(btrim(p_data->>'owner'),''),nullif(p_data->>'due','')::date) returning id into task_id;
 elsif p_op='move' then
  task_state:=(p_data->>'state')::int;
  if task_state is null or task_state not between 0 and 2 then raise exception 'mp_input';end if;
  select * into current_task from private.mp_project_tasks where project_id=p.id and id=(p_data->>'id')::bigint for update;
  if not found or current_task.updated_at is distinct from (p_data->>'taskVersion')::timestamptz then raise exception 'mp_stale';end if;
  update private.mp_project_tasks set done=task_state=2,underway=task_state=1,updated_at=clock_timestamp() where id=current_task.id;
 else raise exception 'mp_input';end if;
 if p_op not in ('dates','progress') then update public.cybersecurity_projects set updated_at=clock_timestamp() where id=p.id;end if;
 insert into public.grc_audit_events(project_id,entity_type,entity_id,action,actor_id,actor_name,new_data)
 values(p.id,'cybersecurity_projects',p.id::text,'update',actor,actor_label,jsonb_build_object('operation','delivery_'||p_op,'task',task_id,'item',p_data->>'id'));
 return jsonb_build_object('done',true);
end $fn$;
revoke all on function private.cgp_space(bigint,text,jsonb) from public,anon;
grant execute on function private.cgp_space(bigint,text,jsonb) to authenticated;
create function public.cgp_space(p_id bigint,p_op text,p_data jsonb) returns jsonb
 language sql security invoker set search_path='' as $$ select private.cgp_space(p_id,p_op,p_data) $$;
revoke all on function public.cgp_space(bigint,text,jsonb) from public,anon;
grant execute on function public.cgp_space(bigint,text,jsonb) to authenticated;
notify pgrst,'reload schema';
