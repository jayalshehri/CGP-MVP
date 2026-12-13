-- Additive metadata only. No backfill or updates to project records.
create table private.mp_project_settings (
 project_id bigint primary key references public.cybersecurity_projects(id) on delete cascade,
 kind text, responsible uuid, skip_reason text
);
create table private.mp_project_tasks (
 id bigint generated always as identity primary key, project_id bigint not null references public.cybersecurity_projects(id) on delete restrict,
 title text not null check (length(title) between 1 and 200), done boolean not null default false,
 created_by uuid not null, updated_at timestamptz not null default now()
);
create table private.mp_review_files (
 id bigint generated always as identity primary key, project_id bigint not null references public.cybersecurity_projects(id) on delete restrict,
 item_key text not null, file_path text not null unique, filename text not null, uploaded_by uuid not null, uploaded_at timestamptz not null default now()
);
alter table private.mp_project_settings enable row level security;
alter table private.mp_project_tasks enable row level security;
alter table private.mp_review_files enable row level security;
revoke all on private.mp_project_settings,private.mp_project_tasks,private.mp_review_files from public,anon,authenticated;
create index on private.mp_review_files(project_id);
create index on private.mp_project_tasks(project_id);

-- Separate draft files from formal submissions. Upload and cleanup are restricted to editors.
create function private.mp_draft_file(path text, mode text) returns boolean language plpgsql stable security definer set search_path='' as $$
declare pid bigint; role_name text;
begin
 if path is null or path !~ '^review-drafts/[1-9][0-9]{0,14}/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then return false; end if;
 pid:=split_part(path,'/',2)::bigint;
 select pr.role into role_name from public.profiles pr where pr.user_id=auth.uid() and pr.cyber_active and pr.is_active and pr.cyber_role=pr.role;
 if mode='read' then
  return role_name in ('admin','cybersecurity_team','cyber_director') and exists(select from private.mp_review_files f where f.project_id=pid and f.file_path=path);
 end if;
 return mode='upload' and role_name in ('admin','cybersecurity_team')
  and exists(select from public.cybersecurity_projects p where p.id=pid and p.archived_at is null)
  and not exists(select from private.mp_project_settings where project_id=pid and skip_reason is not null)
  and not exists(select from private.madar_project_plans where project_id=pid and phase in ('approved','submitted'))
  and not exists(select from private.mp_review_files where file_path=path);
end $$;
revoke all on function private.mp_draft_file(text,text) from public,anon;
grant execute on function private.mp_draft_file(text,text) to authenticated;
create policy mp_draft_read on storage.objects for select to authenticated using(bucket_id='evidence-files' and private.mp_draft_file(name,'read'));
create policy mp_draft_upload on storage.objects for insert to authenticated with check(bucket_id='evidence-files' and owner_id=auth.uid()::text and private.mp_draft_file(name,'upload'));
create policy mp_draft_cleanup on storage.objects for delete to authenticated using(bucket_id='evidence-files' and owner_id=auth.uid()::text and private.mp_draft_file(name,'upload'));
do $$
declare pol record;
begin
 for pol in select * from pg_policies where schemaname='storage' and tablename='objects' and permissive='RESTRICTIVE'
     and policyname in ('assigned_upload','assigned_cleanup','scoped_evidence_download') loop
   if pol.policyname='assigned_upload' then
     execute format('alter policy %I on storage.objects with check ((%s) or (bucket_id=''evidence-files'' and owner_id=auth.uid()::text and private.mp_draft_file(name,''upload'')))',pol.policyname,pol.with_check);
   else
     execute format('alter policy %I on storage.objects using ((%s) or (bucket_id=''evidence-files'' and private.mp_draft_file(name,%L)))',pol.policyname,pol.qual,
      case when pol.policyname='assigned_cleanup' then 'upload' else 'read' end);
   end if;
 end loop;
end $$;
create or replace function private.madar_project(p_id bigint,p_action text,p_body jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); actor_role text; manager boolean; director boolean;
 p public.cybersecurity_projects%rowtype; a private.madar_project_plans%rowtype;
 t public.security_requirement_templates%rowtype;
 j public.cybersecurity_project_requirements%rowtype; e public.evidence%rowtype;
 v_id bigint; v_owner uuid; v_due date; v_path text; v_size bigint; v_mime text;
 pref private.mp_project_settings%rowtype; upload jsonb; kinds text[]:=array['soc','dlp','pam','security','managed','infra','app','cloud','governance','integration','ai','sensitive'];
 reason text; choice text; p_data jsonb:=p_body;
 result jsonb; ctx jsonb; scope jsonb; items jsonb; item jsonb; entry jsonb; k text;
 refs jsonb; arr jsonb:='[]'; phase_new text; stage text; stamped bigint; rid bigint; cnt int:=0;
begin
 select pr.cyber_role into actor_role from public.profiles pr where pr.user_id=actor and pr.cyber_active and pr.is_active and pr.role=pr.cyber_role;
 if actor_role is null or actor_role not in ('admin','cybersecurity_team','cyber_director','control_owner')
  or jsonb_typeof(p_body) is distinct from 'object' or octet_length(p_body::text)>500000 then raise exception 'mp_denied'; end if;
 manager:=actor_role in ('admin','cybersecurity_team'); director:=actor_role='cyber_director';
 reason:=nullif(btrim(p_body->>'reason'),'');
 if length(reason)>1500 then raise exception 'mp_input'; end if;
 if p_action='new_project' then
  if actor_role<>'admin' then raise exception 'mp_denied'; end if;
  v_owner:=(p_body->>'owner')::uuid;
  if not exists(select from public.profiles where is_active and cyber_active and role=cyber_role and user_id=v_owner and role in ('admin','cybersecurity_team','control_owner'))
    or not(coalesce(p_body->>'kind','')=any(kinds)) or length(btrim(coalesce(p_body->>'name',''))) not between 1 and 150
    or length(p_body->>'description')>1500 or not coalesce((p_body->>'start')::date<=(p_body->>'end')::date,false)
    then raise exception 'mp_input'; end if;
  insert into public.cybersecurity_projects(project_code,name_ar,description_ar,planned_start_date,target_end_date,created_by,
      duration_unit,duration_value,work_type)
    values('PRJ-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),btrim(p_body->>'name'),nullif(btrim(p_body->>'description'),''),
      (p_body->>'start')::date,(p_body->>'end')::date,actor,'day',(p_body->>'end')::date-(p_body->>'start')::date+1,
      case p_body->>'kind' when 'governance' then 'policy_governance' when 'managed' then 'managed_service' else 'technical_project' end)
    returning id into v_id;
  insert into private.mp_project_settings(project_id,kind,responsible) values(v_id,p_body->>'kind',v_owner);
  return jsonb_build_object('id',v_id);
 elsif p_action='people' and actor_role='admin' then
  return (select coalesce(jsonb_agg(jsonb_build_object('user_id',user_id,'display_name',display_name) order by display_name),'[]')
   from public.profiles where is_active and cyber_active and role=cyber_role and role in ('admin','cybersecurity_team','control_owner'));
 end if;
 if p_action='list' then
  return (select coalesce(jsonb_agg(jsonb_build_object('id',pr.id,'name',pr.name_ar,'code',pr.project_code,
    'phase',case when manager or director then case when cfg.skip_reason is null then pl.phase else 'skipped' end end,'archived',pr.archived_at is not null) order by pr.name_ar),'[]')
    from public.cybersecurity_projects pr left join private.madar_project_plans pl on pl.project_id=pr.id left join private.mp_project_settings cfg on cfg.project_id=pr.id
    where manager or director or exists(select from public.cybersecurity_project_requirements l where l.project_id=pr.id
       and l.security_current and l.security_owner=actor));
 end if;
 if p_action in ('read','copy','extras') then
  select * into p from public.cybersecurity_projects where id=p_id;
 else
  select * into p from public.cybersecurity_projects where id=p_id for update;
 end if;
 if p.id is null or not(manager or director or exists(select from public.cybersecurity_project_requirements l
      where l.project_id=p_id and l.security_current and l.security_owner=actor)) then raise exception 'mp_denied';end if;
 ctx:=jsonb_build_object('name',p.name_ar,'code',p.project_code,'status',p.status,'scope',p.solution_scope,'description',p.description_ar);
 select * into a from private.madar_project_plans where project_id=p_id;
 if manager or director then
  select * into pref from private.mp_project_settings where project_id=p.id;
  if p_action in ('read','extras') then
   result:=jsonb_build_object('skip',pref.skip_reason,'kind',pref.kind,'responsible',pref.responsible,
    'start',p.planned_start_date,'due',coalesce(p.target_end_date,p.forecast_end_date),
    'department',case p.executive_owner_code when 'cybersecurity' then 'الأمن السيبراني' when 'it' then 'تقنية المعلومات' when 'dmo' then 'مكتب البيانات' else p.executive_owner_other end,
    'tasks',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'done',done) order by id),'[]') from private.mp_project_tasks where project_id=p.id),
    'files',(select coalesce(jsonb_agg(to_jsonb(f) order by id desc),'[]') from private.mp_review_files f where project_id=p.id),
    'history',(select coalesce(jsonb_agg(h),'[]') from (select actor_name,occurred_at,new_data->>'operation' as action from public.grc_audit_events
      where project_id=p.id and entity_type='project_security_assessments' and new_data ? 'operation' order by occurred_at desc limit 20) h));
   if p_action='extras' then return result; end if;
  end if;
 end if;
 if p_action='copy' and manager then
  return (select coalesce(jsonb_agg(jsonb_build_object('title',r.title_ar,'why',r.description_ar,
   'ref',coalesce(r.security_snapshot->>'reference_label',r.source_reference,'مرجع داخلي'),
   'accept',r.security_snapshot->>'acceptance','proof',r.security_snapshot->>'expected_evidence',
   'stage',r.security_snapshot->>'due_stage')),'[]')
   from public.cybersecurity_project_requirements l join public.cybersecurity_requirements r on r.id=l.requirement_id
   join public.project_security_assessments sa on sa.id=r.security_assessment_id and sa.state='approved'
   where l.project_id=p_id and l.security_current and l.security_state<>'not_applicable');
 end if;
 if p_action='read' then
  result:=jsonb_build_object('extra',result,'user',actor,'role',actor_role,'title',p.name_ar,'code',p.project_code,
    'archived',p.archived_at is not null,'context',case when manager or director then ctx end,
    'plan',case when (manager or director) and a.project_id is not null then to_jsonb(a) end,
    'people',case when manager or director then
      (select coalesce(jsonb_agg(jsonb_build_object('user_id',user_id,'display_name',display_name) order by display_name),'[]')
       from public.profiles where is_active and cyber_active and cyber_role=role and role in ('admin','cybersecurity_team','control_owner')) else '[]'::jsonb end,
    'library',case when manager then (select coalesce(jsonb_agg(jsonb_build_object('id',id,'code',code,'title',title,
      'why',description,'accept',acceptance,'proof',expected_evidence,'stage',due_stage,'version',version,'conditions',conditions) order by code),'[]')
      from public.security_requirement_templates where state='approved' and not demo and code<>'MP-SNAPSHOT') else '[]'::jsonb end,
    'sources',case when manager then (select coalesce(jsonb_agg(jsonb_build_object('id',pr.id,'name',pr.name_ar) order by pr.name_ar),'[]')
      from public.cybersecurity_projects pr where pr.id<>p.id and exists(select from public.cybersecurity_project_requirements l
       where l.project_id=pr.id and l.security_current)) else '[]'::jsonb end,
    'links',(select coalesce(jsonb_agg(to_jsonb(l)||jsonb_build_object('cybersecurity_requirements',to_jsonb(r)) order by r.id),'[]')
      from public.cybersecurity_project_requirements l join public.cybersecurity_requirements r on r.id=l.requirement_id
      where l.project_id=p.id and l.security_current is not null and (manager or director or (l.security_current and l.security_owner=actor))),
    'docs',(select coalesce(jsonb_agg(jsonb_build_object('id',ev.id,'project_requirement_id',ev.project_requirement_id,
       'evidence_name',ev.evidence_name,'file_name',ev.file_name,'file_path',ev.file_path,'status',ev.status,
       'is_current',ev.is_current,'version_number',ev.version_number,'uploaded_by',ev.uploaded_by,'review_notes',ev.review_notes,
       'uploaded_at',ev.uploaded_at,'reviewed_at',ev.reviewed_at,'reviewer_display_name',ev.reviewer_display_name) order by ev.id desc),'[]')
      from public.evidence ev join public.cybersecurity_project_requirements l on l.requirement_id=ev.project_requirement_id and ev.project_id=l.project_id
      where l.project_id=p.id and l.security_current is not null and (manager or director or (l.security_current and l.security_owner=actor))));
  return result;
 end if;
 if p_action in ('delete','archive','restore') then
  if actor_role<>'admin' or p_body->>'code' is distinct from p.project_code or p_body->>'name' is distinct from p.name_ar
    or (p_body->>'archived')::boolean is distinct from (p.archived_at is not null)
   then raise exception 'mp_confirm'; end if;
  if p_action='delete' then
   if p_body->>'confirm' is distinct from p.project_code then raise exception 'mp_confirm';end if;
   if exists(select from private.mp_project_tasks where project_id=p.id) or pref.skip_reason is not null
     then raise exception 'mp_linked'; end if;
   perform set_config('madar.confirm_project',p.id::text,true);
   delete from public.cybersecurity_projects where id=p.id;
   perform set_config('madar.confirm_project','',true);
  elsif p_action='archive' and p.archived_at is null and reason is not null then
   update public.cybersecurity_projects set archived_at=clock_timestamp(), archive_reason=reason where id=p.id;
  elsif p_action='restore' and p.archived_at is not null then
   update public.cybersecurity_projects set archived_at=null,archived_by=null,archive_reason=null where id=p.id;
  else raise exception 'mp_confirm';end if;
  return jsonb_build_object('done',true);
 end if;
 if p.archived_at is not null then raise exception 'mp_archived'; end if;
 if p_action in ('task_add','task_set','skip','unskip','defaults') then
  if not manager then raise exception 'mp_denied'; end if;
  if p_action='task_add' then
    if length(btrim(coalesce(p_body->>'title',''))) not between 1 and 200 then raise exception 'mp_input'; end if;
    insert into private.mp_project_tasks(project_id,title,created_by) values(p.id,btrim(p_body->>'title'),actor) returning id into v_id;
  elsif p_action='task_set' then
    update private.mp_project_tasks set done=(p_body->>'done')::boolean,updated_at=clock_timestamp()
      where project_id=p.id and id=(p_body->>'id')::bigint and done is distinct from (p_body->>'done')::boolean returning id into v_id;
    if not found then raise exception 'mp_stale';end if;
  else
    if a.phase in ('submitted','approved') or exists(select from public.cybersecurity_project_requirements l where l.project_id=p.id and l.security_current)
      or coalesce(a.revision,0) is distinct from (p_body->>'revision')::int then raise exception 'mp_stale';end if;
    if p_action='skip' and reason is null then raise exception 'mp_reason';end if;
    if p_action='defaults' then
     v_owner:=nullif(p_body->>'owner','')::uuid;
     if v_owner is not null and not exists(select from public.profiles where is_active and cyber_active and role=cyber_role and user_id=v_owner and role in ('admin','cybersecurity_team','control_owner'))
       then raise exception 'ps_assignment';end if;
     insert into private.mp_project_settings(project_id,responsible) values(p.id,v_owner)
       on conflict(project_id) do update set responsible=excluded.responsible;
    else
     insert into private.mp_project_settings(project_id,skip_reason) values(p.id,case when p_action='skip' then reason end)
       on conflict(project_id) do update set skip_reason=excluded.skip_reason;
    end if;
  end if;
  insert into public.grc_audit_events(project_id,entity_type,entity_id,action,actor_id,actor_name,new_data)
    select p.id,'project_security_assessments',p.id::text,'update',actor,pr.display_name,jsonb_build_object('operation',p_action,'reason',reason,'task',v_id)
    from public.profiles pr where pr.user_id=actor;
  return jsonb_build_object('done',true);
 end if;
 if p_action in ('save','submit','send_back','approve') then
  if pref.skip_reason is not null then raise exception 'mp_denied';end if;
  if a.revision is not null and a.phase='approved' then raise exception 'mp_stale'; end if;
  if coalesce(a.revision,0) is distinct from (p_body->>'revision')::int then raise exception 'mp_stale'; end if;
  if p_action in ('save','submit') then
   if not manager or a.phase='submitted' then raise exception 'mp_denied';end if;
   scope:=p_body->'scope';items:=p_body->'items';phase_new:=p_body->>'phase';
   if jsonb_typeof(scope) is distinct from 'object' or jsonb_typeof(scope->'packs') is distinct from 'array'
     or jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items)>200
     or coalesce(phase_new,'') not in ('scope','review') then raise exception 'mp_input';end if;
   foreach k in array array['stage','classification','host','external','externalData','internet','integrates','remote','usb'] loop
    if jsonb_typeof(scope->k) is distinct from 'string' then raise exception 'mp_input'; end if;
   end loop;
   if exists(select from jsonb_array_elements_text(scope->'packs') x where x is null or x not in
    ('soc','dlp','pam','security','managed','infra','app','cloud','governance','integration','ai','sensitive')) then raise exception 'mp_input';end if;
   if scope->>'mode'='checklist' then
    if jsonb_array_length(scope->'packs')=0 or phase_new<>'review' then raise exception 'mp_input';end if;
    if exists(select from jsonb_array_elements(items) r where coalesce(r->>'progress','') not in ('0','1','2')
      or length(r->>'note')>1000 or (p_action='submit' and btrim(r->>'reason')='' and r->>'progress'<>'2')) then raise exception 'mp_incomplete';end if;
    if p_action='submit' then phase_new:='submitted'; end if;
   elsif p_action='submit' then
    if phase_new<>'review' or jsonb_array_length(scope->'packs')=0 or scope->>'host' not in ('داخل الجهة','سحابي','هجين','لا ينطبق')
       or scope->>'stage' not in ('التخطيط','التعاقد','التصميم','التنفيذ','قبل الإطلاق','التشغيل')
       or scope->>'classification' not in ('عام','مقيد','سري','سري للغاية')
       or scope->>'external' not in ('نعم','لا') or scope->>'internet' not in ('نعم','لا') or scope->>'integrates' not in ('نعم','لا')
       or (scope->>'external'='نعم' and (scope->>'externalData' not in ('نعم','لا') or scope->>'remote' not in ('نعم','لا')))
       or (scope->'packs' ? 'dlp' and scope->>'usb' not in ('نعم','لا'))
       or (scope->'packs' ? 'managed' and scope->>'external'='لا')
       or (scope->'packs' ? 'integration' and scope->>'integrates'='لا') then raise exception 'mp_input'; end if;
    phase_new:='submitted';
   end if;
   if exists(select from jsonb_array_elements(items) x group by x->>'id' having count(*)>1)
     or exists(select from jsonb_array_elements(items) x group by btrim(x->>'title') having count(*)>1) then raise exception 'mp_duplicate';end if;
   for item in select value from jsonb_array_elements(items) loop
    foreach k in array array['id','title','why','accept','proof','ref','stage','owner','due','reason'] loop
     if jsonb_typeof(item->k) is distinct from 'string' or length(item->>k)>1500
        or (k not in ('owner','due','reason') and btrim(item->>k)='') then raise exception 'mp_input';end if;
    end loop;
    if length(item->>'title')>160 or length(item->>'proof')>1000 or (item->>'id')!~ '^[A-Za-z0-9-]{1,80}$'
       or item->>'stage' not in ('التخطيط','التعاقد','التصميم','التنفيذ','قبل الإطلاق','التشغيل') then raise exception 'mp_input';end if;
    if nullif(item->>'owner','') is not null and not exists(select from public.profiles where user_id=(item->>'owner')::uuid and is_active and cyber_active
       and role=cyber_role and role in ('admin','control_owner','cybersecurity_team')) then raise exception 'ps_assignment';end if;
    if nullif(item->>'due','') is not null then v_due:=(item->>'due')::date;end if;
    if btrim(item->>'reason')='' then cnt:=cnt+1;end if;
   end loop;
   if phase_new='submitted' and cnt=0 then raise exception 'mp_input';end if;
   if exists(select from private.mp_review_files f where f.project_id=p.id and not exists(select from jsonb_array_elements(items) x where x->>'id'=f.item_key)) then raise exception 'mp_preserve'; end if;
   if p_body ? 'upload' then
    upload:=p_body->'upload';v_path:=upload->>'path';
    if p_action<>'save' or not exists(select from jsonb_array_elements(items) x where x->>'id'=upload->>'key')
      or length(btrim(coalesce(upload->>'filename',''))) not between 1 and 240
      or not coalesce(private.mp_draft_file(v_path,'upload'),false) or split_part(v_path,'/',2)<>p.id::text
      or not exists(select from storage.objects o where o.bucket_id='evidence-files' and o.name=v_path and o.owner_id=actor::text and (o.metadata->>'size')::bigint between 1 and 20971520 for share)
      then raise exception 'ps_evidence_file'; end if;
    insert into private.mp_review_files(project_id,item_key,file_path,filename,uploaded_by)
     values(p.id,upload->>'key',v_path,upload->>'filename',actor);
   end if;
   insert into private.madar_project_plans(project_id,scope,items,phase,author,context,submitted_by)
   values(p.id,scope,items,phase_new,actor,ctx,case when phase_new='submitted' then actor end)
   on conflict(project_id) do update set scope=excluded.scope,items=excluded.items,phase=excluded.phase,author=actor,
     context=ctx,submitted_by=excluded.submitted_by,revision=private.madar_project_plans.revision+1,updated_at=clock_timestamp()
   returning revision into v_id;
  else
   if not director or a.phase is distinct from 'submitted' or a.submitted_by=actor or a.author=actor then raise exception 'mp_denied';end if;
   if p_action='send_back' then
    if reason is null then raise exception 'mp_reason';end if;
    update private.madar_project_plans set phase='review',revision=revision+1,review_note=reason,reviewed_by=actor,updated_at=clock_timestamp()
     where project_id=p.id returning revision into v_id;
   else
    if ctx is distinct from a.context then raise exception 'mp_changed';end if;
    for item in select value from jsonb_array_elements(a.items) loop
     select * into strict t from public.security_requirement_templates where code='MP-SNAPSHOT' and version=1;
     refs:='[]';
     if item->>'id' ~ '^ML[0-9]+$' then
       select * into t from public.security_requirement_templates where id=substr(item->>'id',3)::bigint and state='approved' and not demo for share;
       if not found then raise exception 'mp_template';end if;
       refs:=private.project_security_refs(t.catalog_id);
     end if;
     v_owner:=nullif(item->>'owner','')::uuid;
     if v_owner is not null and not exists(select from public.profiles where user_id=v_owner and is_active and cyber_active
        and role=cyber_role and role in ('admin','control_owner','cybersecurity_team')) then raise exception 'ps_assignment';end if;
     stage:=(jsonb_build_object('التخطيط','planning','التعاقد','contracting','التصميم','design','التنفيذ','implementation','قبل الإطلاق','go_live','التشغيل','operation'))->>(item->>'stage');
     cnt:=cnt+1;
     entry:=jsonb_build_object('id',t.id,'version',t.version,'code','MP-'||p.id||'-'||cnt,
       'title',item->>'title','description',item->>'why','reference_label',item->>'ref','due_stage',stage,
       'acceptance',item->>'accept','expected_evidence',item->>'proof','references',refs,'conditions','{}'::jsonb,
       'basis','{}'::jsonb,'matched','[]'::jsonb,'missing','[]'::jsonb,'mismatch','[]'::jsonb,'demo',false,
       'outcome',case when btrim(item->>'reason')<>'' then 'not_applicable' else 'applies' end);
     if btrim(item->>'reason')<>'' then entry:=entry||jsonb_build_object('override',jsonb_build_object('reason',item->>'reason','outcome','not_applicable','by',a.author,'at',a.updated_at));end if;
     arr:=arr||jsonb_build_array(entry);
    end loop;
    insert into public.project_security_assessments(project_id,answers,project_context,results,state,created_by,approved_by,approved_at)
    values(p.id,a.scope,ctx,arr,'approved',a.author,actor,clock_timestamp()) returning id into stamped;
    cnt:=0;
    for entry in select value from jsonb_array_elements(arr) loop
     item:=a.items->cnt;cnt:=cnt+1;
     if entry->>'outcome'='not_applicable' then continue;end if;
     insert into public.cybersecurity_requirements(requirement_code,title_ar,description_ar,source_reference,project_scope_id,status,created_by,
       security_template_id,security_template_code,security_template_version,security_snapshot,security_assessment_id)
     values('REQ-P'||p.id||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12)),entry->>'title',entry->>'description',entry->>'code',p.id,
      'active',actor,(entry->>'id')::bigint,entry->>'code',(entry->>'version')::int,entry,stamped) returning id into rid;
     insert into public.cybersecurity_project_requirements(project_id,requirement_id,coverage_type,created_by,security_current,security_state,security_owner,security_due)
      values(p.id,rid,'supporting',actor,true,'not_started',nullif(item->>'owner','')::uuid,nullif(item->>'due','')::date);
     insert into public.cybersecurity_requirement_controls(requirement_id,control_id,coverage_type,mapping_confidence,notes,created_by)
      select rid,(x->>'id')::bigint,x->>'coverage',x->>'confidence','مرجع من مكتبة المتطلبات',actor from jsonb_array_elements(entry->'references') x;
    end loop;
    update private.madar_project_plans set phase='approved',revision=revision+1,reviewed_by=actor,review_note=null,updated_at=clock_timestamp(),assessment_id=stamped
     where project_id=p.id returning revision into v_id;
   end if;
  end if;
  insert into public.grc_audit_events(project_id,entity_type,entity_id,action,actor_id,actor_name,new_data)
   select p.id,'project_security_assessments',p.id::text,'update',actor,pr.display_name,jsonb_build_object('operation',p_action,'revision',v_id,'attachment',upload->>'key')
    from public.profiles pr where pr.user_id=actor;
  return jsonb_build_object('revision',v_id);
 end if;


 if director or p_action not in ('assign','start','submit_evidence','review_evidence','request_exception','review_exception','not_applicable')
   or (p_action in ('review_exception','not_applicable') and actor_role<>'admin') then raise exception 'mp_denied';end if;
 if p_action='submit_evidence' and (nullif(btrim(p_body->>'filename'),'') is null or nullif(btrim(p_body->>'path'),'') is null) then raise exception 'ps_evidence_file';end if;
 select * into j from public.cybersecurity_project_requirements where project_id=p.id and requirement_id=(p_data->>'id')::bigint
   and security_current for update;
 if not found then raise exception 'ps_item' using errcode='22023'; end if;
 if not manager and j.security_owner is distinct from actor then raise exception 'ps_forbidden' using errcode='42501'; end if;

 if p_action='assign' then
  if not manager then raise exception 'ps_forbidden' using errcode='42501'; end if;
  v_owner:=(p_data->>'owner')::uuid; v_due:=(p_data->>'due')::date;
  if v_due is null or not exists(select 1 from public.profiles pr where pr.user_id=v_owner and pr.is_active and pr.cyber_active and pr.cyber_role=pr.role
    and pr.role in ('control_owner','admin','cybersecurity_team')) then raise exception 'ps_assignment' using errcode='22023'; end if;
  if j.security_state not in ('not_started','in_progress','returned') then raise exception 'ps_item' using errcode='22023'; end if;
  update public.cybersecurity_project_requirements set security_owner=v_owner,security_due=v_due
   where project_id=p.id and requirement_id=j.requirement_id;
 elsif p_action='start' then
  if j.security_owner is distinct from actor or j.security_state not in ('not_started','returned')
    or coalesce(j.security_exception,'') in ('approved','requested') then raise exception 'ps_forbidden' using errcode='42501'; end if;
  update public.cybersecurity_project_requirements set security_state='in_progress'
   where project_id=p.id and requirement_id=j.requirement_id;
 elsif p_action='submit_evidence' then
  v_path:=p_data->>'path';
  if j.security_owner is distinct from actor or not coalesce(private.project_security_file_scope(v_path,true),false)
   or split_part(v_path,'/',2)<>p.id::text or split_part(v_path,'/',3)<>j.requirement_id::text
  then raise exception 'ps_forbidden' using errcode='42501'; end if;
  select (o.metadata->>'size')::bigint,o.metadata->>'mimetype' into v_size,v_mime
   from storage.objects o where o.bucket_id='evidence-files' and o.name=v_path and o.owner_id=actor::text for share;
  if not found or v_size is null or v_size not between 1 and 20971520
    or nullif(btrim(p_data->>'title'),'') is null or length(p_data->>'title')>180 or length(p_data->>'filename')>240
  then raise exception 'ps_evidence_file' using errcode='22023'; end if;
  select * into e from public.evidence where project_id=p.id and project_requirement_id=j.requirement_id and is_current for update;
  if found then update public.evidence set is_current=false where id=e.id; end if;
  insert into public.evidence(project_id,project_requirement_id,evidence_name,file_name,file_path,mime_type,file_size,status,is_current,
   uploaded_by,uploader_name,uploaded_at,submitted_at,evidence_group,version_number,replaces_id)
  values(p.id,j.requirement_id,btrim(p_data->>'title'),p_data->>'filename',v_path,v_mime,v_size,'pending_review',true,
   actor,(select display_name from public.profiles where user_id=actor),clock_timestamp(),clock_timestamp(),
   coalesce(e.evidence_group,gen_random_uuid()),coalesce(e.version_number,0)+1,e.id);
  update public.cybersecurity_project_requirements set security_state='to_verify',security_note=null
   where project_id=p.id and requirement_id=j.requirement_id;
 elsif p_action='review_evidence' then
  if not manager or actor=j.security_owner then raise exception 'ps_forbidden' using errcode='42501'; end if;
  choice:=p_data->>'decision';
  if reason is null or coalesce(choice,'') not in ('accepted','rejected') then raise exception 'ps_reason' using errcode='22023'; end if;
  select * into e from public.evidence where project_id=p.id and project_requirement_id=j.requirement_id
   and id=(p_data->>'evidence_id')::bigint and is_current and status='pending_review' for update;
  if not found or j.security_state<>'to_verify' then raise exception 'ps_evidence_state' using errcode='22023'; end if;
  if e.uploaded_by=actor then raise exception 'ps_forbidden' using errcode='42501'; end if;
  update public.evidence set status=choice,review_notes=reason,reviewed_by=actor::text,reviewed_at=clock_timestamp(),
    reviewer_display_name=(select display_name from public.profiles where user_id=actor) where id=e.id;
  insert into public.evidence_reviews(evidence_id,decision,reviewer_name,review_notes) values(e.id,choice,actor::text,reason);
  update public.cybersecurity_project_requirements set security_state=case choice when 'accepted' then 'verified' else 'returned' end,
   security_note=reason where project_id=p.id and requirement_id=j.requirement_id;
 elsif p_action='request_exception' then
  if j.security_owner is distinct from actor then raise exception 'ps_forbidden' using errcode='42501'; end if;
  if j.security_state not in ('not_started','in_progress','returned') or reason is null
    or coalesce(j.security_exception,'') in ('requested','approved') then raise exception 'ps_exception' using errcode='22023'; end if;
  update public.cybersecurity_project_requirements set security_exception='requested',security_exception_reason=reason,security_exception_decision=null
   where project_id=p.id and requirement_id=j.requirement_id;
 elsif p_action='review_exception' then
  if not manager or actor=j.security_owner then raise exception 'ps_forbidden' using errcode='42501'; end if;
  choice:=p_data->>'decision';
  if j.security_exception is distinct from 'requested' or j.security_state not in ('not_started','in_progress','returned')
    or reason is null or coalesce(choice,'') not in ('approved','rejected') then raise exception 'ps_exception' using errcode='22023'; end if;
  update public.cybersecurity_project_requirements set security_exception=choice,security_exception_decision=reason
   where project_id=p.id and requirement_id=j.requirement_id;
 elsif p_action='not_applicable' then
  if not manager or actor=j.security_owner then raise exception 'ps_forbidden' using errcode='42501'; end if;
  if reason is null then raise exception 'ps_reason' using errcode='22023'; end if;
  update public.cybersecurity_project_requirements set security_current=false,security_state='not_applicable',security_note=reason
   where project_id=p.id and requirement_id=j.requirement_id;
 else raise exception 'ps_command' using errcode='22023';
 end if;
 return jsonb_build_object('id',j.requirement_id);
end $$;
notify pgrst,'reload schema';
