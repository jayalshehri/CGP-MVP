-- An approved snapshot stays available while its successor is under review.
create table public.ir_plan_versions (
  version integer primary key,
  revision integer not null default 1,
  stage text not null check (stage in ('draft','review','committee','approved')),
  sections jsonb not null,
  decision_ref text,
  decision_date date,
  next_review date,
  updated_at timestamptz not null default now()
);
create unique index ir_one_working_plan on public.ir_plan_versions ((true)) where stage <> 'approved';
create table public.ir_plan_events (
  id bigint generated always as identity primary key,
  version integer not null references public.ir_plan_versions,
  revision integer not null,
  action text not null,
  actor uuid not null,
  actor_name text not null,
  note text not null default '',
  created_at timestamptz not null default now()
);
create index ir_events_by_version on public.ir_plan_events(version,id);
alter table public.ir_plan_versions enable row level security;
alter table public.ir_plan_events enable row level security;
revoke all on public.ir_plan_versions, public.ir_plan_events from public,anon,authenticated;
grant select on public.ir_plan_versions, public.ir_plan_events to authenticated;
create policy ir_read_plan on public.ir_plan_versions for select to authenticated using (
  exists (select from public.profiles p where p.user_id=(select auth.uid()) and p.is_active and p.cyber_active and
    (p.cyber_role in ('admin','cybersecurity_team','cyber_director') or (stage='approved' and p.cyber_role='control_owner')))
);
create policy ir_read_history on public.ir_plan_events for select to authenticated using (
  exists (select from public.profiles p where p.user_id=(select auth.uid()) and p.is_active and p.cyber_active
    and p.cyber_role in ('admin','cybersecurity_team','cyber_director'))
);
create function public.ir_plan_action(p_version integer,p_revision integer,p_action text,p_data jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  actor_role text;
  signer text;
  item public.ir_plan_versions;
  parts jsonb := p_data->'sections';
  memo text := coalesce(trim(p_data->>'note'),'');
  decision_day date;
  review_day date;
  ref text := trim(p_data->>'reference');
begin
  select cyber_role::text,coalesce(nullif(trim(display_name),''),user_id::text) into actor_role,signer
  from public.profiles where user_id=auth.uid() and is_active and cyber_active;
  if actor_role is null or actor_role not in ('admin','cybersecurity_team','cyber_director') then raise exception 'forbidden'; end if;
  if p_data is null or jsonb_typeof(p_data)<>'object' or octet_length(p_data::text)>250000 or length(memo)>5000 then raise exception 'invalid input'; end if;
  perform pg_catalog.pg_advisory_xact_lock(68111420);
  select * into item from public.ir_plan_versions order by version desc limit 1 for update;
  if p_version is distinct from coalesce(item.version,0) or p_revision is distinct from coalesce(item.revision,0) then raise exception 'stale revision'; end if;
  if p_action in ('create','save') then
    if jsonb_typeof(parts) is distinct from 'object' or exists (
      select from unnest(array['scope','severity','roles','communications','escalation','report','playbook']) k
      where jsonb_typeof(parts->k) is distinct from 'string' or length(trim(parts->>k)) not between 1 and 12000
    ) then raise exception 'invalid sections'; end if;
  end if;
  case p_action
    when 'create' then
      if item.version is not null and item.stage <> 'approved' then raise exception 'working draft exists'; end if;
      insert into public.ir_plan_versions(version,stage,sections) values(coalesce(item.version,0)+1,'draft',parts) returning * into item;
    when 'save' then
      if item.stage is distinct from 'draft' then raise exception 'not a draft'; end if;
      update public.ir_plan_versions set sections=parts,revision=revision+1,updated_at=now() where version=p_version returning * into item;
    when 'exercise' then
      if item.version is null or length(memo)<10 then raise exception 'exercise report required'; end if;
    when 'submit' then
      if item.stage is distinct from 'draft' then raise exception 'invalid stage'; end if;
      update public.ir_plan_versions set stage='review',revision=revision+1,updated_at=now() where version=p_version returning * into item;
    when 'refer' then
      if item.stage is distinct from 'review' or actor_role<>'cyber_director' or memo='' then raise exception 'review required'; end if;
      update public.ir_plan_versions set stage='committee',revision=revision+1,updated_at=now() where version=p_version returning * into item;
    when 'return' then
      if item.stage not in ('review','committee') or item.version is null or actor_role<>'cyber_director' or memo='' then raise exception 'return reason required'; end if;
      update public.ir_plan_versions set stage='draft',revision=revision+1,updated_at=now() where version=p_version returning * into item;
    when 'record' then
      decision_day := (p_data->>'date')::date;
      review_day := (p_data->>'nextReview')::date;
      if item.stage is distinct from 'committee' or actor_role<>'cyber_director' or coalesce(length(ref),0) not between 1 and 200
        or decision_day is null or decision_day>(now() at time zone 'Asia/Riyadh')::date or review_day is null or review_day<=decision_day then raise exception 'committee decision required'; end if;
      update public.ir_plan_versions set stage='approved',revision=revision+1,decision_ref=ref,decision_date=decision_day,next_review=review_day,updated_at=now()
        where version=p_version returning * into item;
      memo := ref;
    else raise exception 'invalid action';
  end case;
  insert into public.ir_plan_events(version,revision,action,actor,actor_name,note) values(item.version,item.revision,p_action,auth.uid(),signer,memo);
end $$;
revoke all on function public.ir_plan_action(integer,integer,text,jsonb) from public,anon,authenticated;
grant execute on function public.ir_plan_action(integer,integer,text,jsonb) to authenticated;
notify pgrst,'reload schema';

-- A starter draft only. Organizational details are confirmed during review.
insert into public.ir_plan_versions(version,stage,sections) values (1,'draft',$plan${"scope":"تغطي الخطة أنظمة الجهة وخدماتها والشبكة المعزولة. يتحقق مركز العمليات من البلاغ ويقيّم نطاق التأثر. يعلن قائد الاستجابة تفعيل الخطة ويعيّن منسقًا للحادثة ووقت التحديث التالي.","severity":"حرج — تعطل خدمة حرجة أو انتشار واسع يهدد استمرارية الأعمال.\nعالٍ — تأثر نظام حساس أو عدة أجهزة مع أثر تشغيلي ملموس.\nمتوسط — حادث محصور يتطلب تنسيق أكثر من فريق.\nمنخفض — حادث محدود الأثر يمكن احتواؤه بالإجراءات المعتادة.\nيعاد التصنيف عند تغير الأثر، ويسجل سبب القرار وتوقيته.","roles":"يتولى قائد الاستجابة تنسيق القرار مع مالك الخدمة وتقنية المعلومات. يعزل مركز العمليات الأصول المشمولة بتفويض مسبق موثق ضمن حدود التفويض. يرفع ما يتجاوز التفويض إلى قائد الاستجابة لتحديد صاحب الصلاحية. يتولى فريق الشبكة المعزولة الاستجابة محليًا.","communications":"يستلم الفريق بلاغات المزود عبر القناة التشغيلية المعتمدة. عند تعطل القناة الأساسية يستخدم المناوب قناة الطوارئ البديلة ويتحقق من هوية المستلم. قبل الاعتماد، يثبت الفريق مرجع دليل الاتصال المقيد والمناوب البديل وآلية الوصول إليه عند تعطل مدار.","escalation":"يسجّل المناوب وقت الاكتشاف والأصول والأثر الأولي ويبلغ قائد الاستجابة. ينسق القائد مع مالك الخدمة واستمرارية الأعمال عند تأثر الخدمات الحرجة. يتولى المخوّل بالإبلاغ إخطار الهيئة الوطنية للأمن السيبراني وفق التعليمات السارية، ويحفظ وقت البلاغ ومرجعه والتحديثات.","report":"يتحقق مالك الخدمة مع فريق الاستجابة من سلامة التشغيل قبل إعادتها. يوثق منسق الحادثة التوقيت والنطاق والتصنيف والمشاركين والأدلة وخطوات الاحتواء والإزالة والتعافي. يراجع القائد التقرير ويسند كل تحسين إلى مسؤول وتاريخ استحقاق، ويراجع الخطة دوريًا وبعد الحوادث والتمارين.","playbook":"١. عند رصد تشفير غير معتاد، يسجل المحلل البلاغ ويتحقق من الأجهزة والخدمات المتأثرة ويبلغ قائد الاستجابة.\n٢. يصنّف القائد الأثر ويوثّق قرار العزل. ينفذ الفريق المحلي أو المزود الإجراء في حدود التفويض ويحفظ الأدلة.\n٣. ينسق القائد الإبلاغ والتحديثات مع المعنيين. تتحقق تقنية المعلومات من سلامة النسخ الاحتياطية وتعالج سبب الإصابة.\n٤. يختبر مالك الخدمة الاستعادة ويثبت موافقته على إعادة التشغيل. يراجع الفريق مؤشرات التكرار ويوثق الدروس والتحسينات."}$plan$::jsonb);
