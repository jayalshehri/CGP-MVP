alter table public.ir_drills drop constraint ir_drills_scenario_check,
  add constraint ir_drills_scenario_check check (scenario in ('ransomware','email_disclosure','executive_impersonation'));

create or replace function public.ir_drill_action(p_id uuid,p_action text,p_data jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  d public.ir_drills;
  plan public.ir_plan_versions;
  people text := btrim(p_data->>'participants');
  answer jsonb := p_data->'answer';
  result_text text := btrim(p_data->>'result');
  kind text := coalesce(p_data->>'scenario','ransomware');
  event_key bigint;
  report text;
  signer text;
begin
  if not public.ir_can_rehearse() then raise exception 'forbidden'; end if;
  if p_id is null or jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>30000 then raise exception 'invalid input'; end if;
  if p_action='start' then
    select * into strict plan from public.ir_plan_versions where version=(p_data->>'version')::int for share;
    if plan.revision is distinct from (p_data->>'revision')::int then raise exception 'stale revision'; end if;
    if kind not in ('ransomware','email_disclosure','executive_impersonation') then raise exception 'invalid scenario'; end if;
    insert into public.ir_drills(id,version,revision,scenario,playbook)
      values(p_id,plan.version,plan.revision,kind,case kind
        when 'executive_impersonation' then 'في هذا التمرين المكتبي تُستخدم رسالة وسجل تحويل افتراضيان. تحقّق من صاحب الطلب عبر رقم معتمد في دليل الجهة، واحفظ مرجع الرسالة. حدّد حالة أمر الدفع من سجل المالية، واطلب من المفوّض تعليق التحويل المعلّق وتوثيق الوقت والمرجع. إذا أظهر السجل أن المبلغ صُرف، ارفع طلب الاسترداد وفق الصلاحيات وتابع نتيجته. قبل الإغلاق، طابق حالة التحويل مع السجل وعيّن مسؤولًا لأي متابعة متبقية.'
        when 'email_disclosure' then 'طابق تنبيه منع التسرب مع سجل تتبّع الرسالة وحالة التسليم. تحقّق مع مالك البيانات من تصنيف الملف والمستلمين والتصريح بالمشاركة. عند تأكد التعرّض، نسّق الاحتواء مع فريق البريد ومكتب البيانات، ووثّق قرار الإبلاغ عبر المخوّل وفق الخطة. قبل الإغلاق سجّل ما أُثبت وما بقي غير مؤكد، وحدد مسؤول التحسين. تُتخذ القرارات داخل المحاكاة فقط.'
        else plan.sections->>'playbook' end) on conflict(id) do nothing;
    if not exists(select 1 from public.ir_drills where id=p_id and scenario=kind and version=plan.version and revision=plan.revision) then
      raise exception 'stale drill';
    end if;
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
      (d.version,d.revision,'exercise',auth.uid(),signer,concat_ws(E'\n',case d.scenario when 'executive_impersonation' then 'تمرين انتحال مسؤول تنفيذي بالصوت' when 'email_disclosure' then 'تمرين تسرّب بيانات عبر البريد' else 'تمرين الفدية' end,to_char(d.started_at at time zone 'Asia/Riyadh','YYYY-MM-DD'),'الفرق المشاركة: '||d.participants,report,'النتيجة: '||result_text))
      returning id into event_key;
    update public.ir_drills set event_id=event_key where id=p_id;
  else raise exception 'invalid action'; end if;
end $$;

notify pgrst,'reload schema';
