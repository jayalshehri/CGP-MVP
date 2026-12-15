-- Keep portfolio delivery assignments separate from approved security requirements.
alter table private.mp_project_settings add column if not exists delivery_owner uuid;
alter table private.mp_project_tasks add column if not exists assignee_id uuid;
alter table private.cgp_blocker add column if not exists assignee_id uuid, add column if not exists assignee text, add column if not exists due date;

CREATE OR REPLACE FUNCTION private.cgp_space(p_id bigint, p_op text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 actor uuid:=auth.uid(); r text; actor_label text; result jsonb; task_id bigint; current_task private.mp_project_tasks;
 p public.cybersecurity_projects; dt1 date;dt2 date; v integer; task_state integer;
 assignee_id uuid; assignee_name text; team_code text; other_name text; prio text; owner_id uuid;
begin
 select pr.role,pr.display_name into r,actor_label from public.profiles pr where pr.user_id=actor and pr.is_active and pr.cyber_active and pr.cyber_role=pr.role;
 if r is null or r not in ('admin','cyber_director','cybersecurity_team','control_owner') or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>8000 then raise exception 'mp_denied';end if;
 if p_op='list' then
  if r in ('cybersecurity_team','control_owner') then
   -- A delivery assignment can show its own minimal card. It never grants review or document access.
   with allowed as (select item,(item->>'id')::bigint as id from jsonb_array_elements(private.madar_project(0,'list','{}')) item)
   select coalesce(jsonb_agg(coalesce(a.item,jsonb_build_object('id',c.id,'name',c.name_ar,'code',c.project_code,
     'archived',c.archived_at is not null,'summaryOnly',true,'percent',c.progress_percent,'end',c.target_end_date))
     || jsonb_build_object('mine', coalesce(coalesce(cfg.delivery_owner,cfg.responsible)=actor,false)) order by c.name_ar),'[]') into result
   from public.cybersecurity_projects c left join allowed a on c.id=a.id
   left join private.mp_project_settings cfg on cfg.project_id=c.id
   where (a.id is not null or (r='control_owner' and cfg.delivery_owner=actor)) and c.executive_owner_code is distinct from 'dmo' and coalesce(c.executive_owner_other,'') !~* '(مكتب.*بيانات|^\s*dmo\s*$)';
   return result;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',c.id,'code',c.project_code,'name',c.name_ar,'description',c.description_ar,'status',c.status,'percent',c.progress_percent,
    'team',c.executive_owner_code,'other',c.executive_owner_other,'year',c.execution_year,'priority',c.portfolio_priority,
    'ownerId',coalesce(cfg.delivery_owner,cfg.responsible),'deliveryId',cfg.delivery_owner,'duration',c.duration_value,'unit',c.duration_unit,
    'locked',coalesce(c.mapping_reference_count>0
   or exists(select from public.cybersecurity_project_controls where project_id=c.id)
   or exists(select from public.cybersecurity_project_requirements where project_id=c.id)
   or exists(select from public.cybersecurity_requirements where project_scope_id=c.id)
   or exists(select from public.cybersecurity_project_gap_treatments where project_id=c.id)
   or exists(select from public.assessment_findings where project_id=c.id)
   or exists(select from public.evidence where project_id=c.id)
   or exists(select from public.applied_project_links where project_id=c.id)
   or exists(select from public.applied_risk_treatments where project_id=c.id)
   or exists(select from public.applied_audit_observations where project_id=c.id)
   or exists(select from public.crypto_assessments where project_id=c.id)
   or exists(select from public.project_security_profiles where project_id=c.id)
   or exists(select from public.project_security_assessments where project_id=c.id)
   or exists(select from private.madar_project_plans where project_id=c.id)
  or cfg.skip_reason is not null or d.project_id is not null
      or exists(select from private.mp_project_tasks where project_id=c.id)
      or exists(select from private.cgp_blocker where project_id=c.id),false),
    'type',c.work_type,'owner',pr.display_name,'start',c.planned_start_date,'end',coalesce(c.target_end_date,c.forecast_end_date),
    'archived',c.archived_at is not null,'reason',c.archive_reason,'phase',case when cfg.skip_reason is null then pl.phase else 'skipped' end,
    'stage',d.phase,'budget',d.budget,'committed',d.committed,'paid',d.paid,'version',c.updated_at,
     'history',coalesce((select jsonb_agg(jsonb_build_object('month',h.m,'value',h.v) order by h.m)
     from (select distinct on (to_char(e.occurred_at at time zone 'Asia/Riyadh','YYYY-MM'))
       to_char(e.occurred_at at time zone 'Asia/Riyadh','YYYY-MM') m,(e.new_data->>'progress_percent')::numeric v
       from public.grc_audit_events e where e.entity_type='cybersecurity_projects' and e.entity_id=c.id::text
        and e.new_data->>'progress_percent' ~ '^[0-9]+([.][0-9]+)?$'
       order by to_char(e.occurred_at at time zone 'Asia/Riyadh','YYYY-MM') desc,e.occurred_at desc,e.id desc limit 13) h),'[]'),
    'risks',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'title',b.title,'action',b.response,'owner',b.assignee,'due',b.due,'severity',b.severity,'closed',b.closed)
     order by b.closed,b.severity,b.created_at) from private.cgp_blocker b where b.project_id=c.id),'[]'),
    'tasks',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'title',t.title,'state',case when t.done then 2 when t.underway then 1 else 0 end,'owner',t.assignee,'due',t.due,'version',t.updated_at) order by t.id)
     from private.mp_project_tasks t where t.project_id=c.id),'[]')
    ) order by c.archived_at nulls first,c.execution_year nulls last,c.project_code,c.id),'[]') into result
  from public.cybersecurity_projects c left join private.cgp_delivery d on c.id=d.project_id
  left join private.mp_project_settings cfg on cfg.project_id=c.id left join private.madar_project_plans pl on pl.project_id=c.id
  left join public.profiles pr on pr.user_id=coalesce(cfg.delivery_owner,cfg.responsible)
  where c.executive_owner_code is distinct from 'dmo' and coalesce(c.executive_owner_other,'') !~* '(مكتب.*بيانات|^\s*dmo\s*$)';
  return result;
 end if;
 if r<>'admin' then raise exception 'mp_denied'; end if;
 if p_op in ('new','edit','quick') then
  team_code:=nullif(p_data->>'team',''); prio:=nullif(p_data->>'priority','');
  other_name:=case when team_code='other' then nullif(btrim(p_data->>'other'),'') end;
  if team_code not in ('cybersecurity','it','other') or prio not in ('P1','P2','P3')
    or (team_code='other' and (other_name is null or length(other_name)>120 or other_name ~* '(مكتب.*بيانات|^\s*dmo\s*$)'))
    then raise exception 'mp_input';end if;
  if p_op in ('new','edit') and (length(btrim(coalesce(p_data->>'name',''))) not between 1 and 150 or length(p_data->>'description')>1500)
    then raise exception 'mp_input'; end if;
  owner_id:=nullif(p_data->>'owner','')::uuid;
  if p_op='new' then
   if (p_data->>'start')::date<date '1900-01-01' or (p_data->>'end')::date>=date '2200-01-01' then raise exception 'mp_input';end if;
   result:=private.madar_project(0,'new_project',p_data);
   p_id:=(result->>'id')::bigint;
  end if;
 end if;
 select * into p from public.cybersecurity_projects c where c.id=p_id and c.executive_owner_code is distinct from 'dmo'
   and coalesce(c.executive_owner_other,'') !~* '(مكتب.*بيانات|^\s*dmo\s*$)' for update;
 if p.id is null then raise exception 'mp_denied';end if;
 if p.archived_at is not null then raise exception 'mp_archived';end if;
 if p_op<>'new' and (p_data->>'version')::timestamptz is distinct from p.updated_at then raise exception 'mp_stale';end if;
 if p_op in ('task','risk') then
  assignee_id:=nullif(p_data->>'assignee','')::uuid;
  if assignee_id is not null then
   select coalesce(nullif(btrim(display_name),''),'حساب دون اسم') into assignee_name from public.profiles
    where user_id=assignee_id and is_active and cyber_active and cyber_role=role and role in ('admin','cybersecurity_team','control_owner');
   if not found then raise exception 'mp_input';end if;
  end if;
 end if;
 if p_op in ('quick','edit','new') then
  if owner_id is not null then
   if not exists(select from public.profiles where user_id=owner_id and is_active and cyber_active and cyber_role=role and role in ('admin','cybersecurity_team','control_owner'))
    then raise exception 'mp_input'; end if;
   insert into private.mp_project_settings(project_id,delivery_owner) values(p.id,owner_id)
     on conflict(project_id) do update set delivery_owner=excluded.delivery_owner;
  end if;
  dt1:=p.planned_start_date;dt2:=p.target_end_date;v:=p.progress_percent;
  if p_op='quick' then
   if p_data ? 'start' or p_data ? 'end' then
    dt1:=nullif(p_data->>'start','')::date;dt2:=nullif(p_data->>'end','')::date;
    if not coalesce(dt1<=dt2 and dt1>=date '1900-01-01' and dt2<date '2200-01-01',false) then raise exception 'mp_input';end if;
   end if;
   v:=(p_data->>'percent')::int;
   if v is null or v not between 0 and 100 or coalesce(p_data->>'status','') not in ('completed','planned','in_progress','on_hold')
     or (v=100)<>(p_data->>'status'='completed') or (v>0 and p_data->>'status'='planned') then raise exception 'mp_input';end if;
  end if;
  update public.cybersecurity_projects set executive_owner_code=team_code,executive_owner_other=other_name,portfolio_priority=prio,
    name_ar=case when p_op='edit' then btrim(p_data->>'name') else name_ar end,
    description_ar=case when p_op='edit' then nullif(btrim(p_data->>'description'),'') else description_ar end,
    planned_start_date=dt1,target_end_date=dt2,
    progress_percent=case when p_op='quick' then v else progress_percent end,
    status=case when p_op='quick' then p_data->>'status' else status end,updated_at=clock_timestamp() where id=p.id;
 elsif p_op='dates' then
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
  insert into private.cgp_blocker(project_id,title,response,severity,assignee_id,assignee,due) values(p.id,btrim(p_data->>'title'),btrim(p_data->>'action'),(p_data->>'severity')::int,assignee_id,assignee_name,nullif(p_data->>'due','')::date);
 elsif p_op='toggle' then
  update private.cgp_blocker set closed=not closed where project_id=p.id and id=(p_data->>'id')::uuid and closed=(p_data->>'closed')::boolean;
  if not found then raise exception 'mp_stale';end if;
 elsif p_op='task' then
  insert into private.mp_project_tasks(project_id,title,created_by,assignee,due,assignee_id)
   values(p.id,btrim(p_data->>'title'),actor,coalesce(left(assignee_name,100),nullif(btrim(p_data->>'owner'),'')),nullif(p_data->>'due','')::date,assignee_id) returning id into task_id;
 elsif p_op='move' then
  task_state:=(p_data->>'state')::int;
  if task_state is null or task_state not between 0 and 2 then raise exception 'mp_input';end if;
  select * into current_task from private.mp_project_tasks where project_id=p.id and id=(p_data->>'id')::bigint for update;
  if not found or current_task.updated_at is distinct from (p_data->>'taskVersion')::timestamptz then raise exception 'mp_stale';end if;
  update private.mp_project_tasks set done=task_state=2,underway=task_state=1,updated_at=clock_timestamp() where id=current_task.id;
 else raise exception 'mp_input';end if;
 if p_op not in ('dates','progress','quick','edit','new') then update public.cybersecurity_projects set updated_at=clock_timestamp() where id=p.id;end if;
 insert into public.grc_audit_events(project_id,entity_type,entity_id,action,actor_id,actor_name,new_data)
 values(p.id,'cybersecurity_projects',p.id::text,'update',actor,actor_label,jsonb_build_object('operation','delivery_'||p_op,'task',task_id,'item',p_data->>'id'));
 return jsonb_build_object('done',true,'id',p.id);
end $function$;
