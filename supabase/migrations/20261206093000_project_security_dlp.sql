-- New profiles extend the existing, versioned project requirements workflow.
create or replace function private.project_security_fields() returns jsonb language sql immutable set search_path='' as $$
 select '{
 "kind": [
  "dlp",
  "esign",
  "other"
 ],
 "stage": [
  "planning",
  "contracting",
  "design",
  "implementation",
  "go_live",
  "operation"
 ],
 "hosting": [
  "saas",
  "cloud",
  "on_prem"
 ],
 "data_class": [
  "public",
  "restricted",
  "secret",
  "top_secret"
 ],
 "internet": [
  "yes",
  "no"
 ],
 "third_party": [
  "yes",
  "no"
 ],
 "external_documents": [
  "yes",
  "no"
 ],
 "integrations": [
  "yes",
  "no"
 ],
 "dlp_email": [
  "yes",
  "no"
 ],
 "dlp_endpoint": [
  "yes",
  "no"
 ],
 "dlp_usb": [
  "yes",
  "no"
 ],
 "dlp_web": [
  "yes",
  "no"
 ],
 "dlp_exceptions": [
  "yes",
  "no"
 ],
 "dlp_public": [
  "block",
  "alert",
  "excluded"
 ],
 "dlp_restricted": [
  "block",
  "alert",
  "excluded"
 ],
 "dlp_secret": [
  "block",
  "alert",
  "excluded"
 ],
 "dlp_top_secret": [
  "block",
  "alert",
  "excluded"
 ],
 "dlp_approver": [
  "cyber",
  "owner",
  "joint",
  "delegated"
 ],
 "dlp_expiry": [
  "date",
  "task"
 ],
 "dlp_vendor": [
  "content",
  "metadata",
  "none"
 ]
}'::jsonb;
$$;

-- Include the acceptance scope in the snapshot so a changed channel or
-- data policy cannot silently keep previously verified delivery evidence.
create function private.project_security_project_result(
  answers jsonb, conditions jsonb, template_code text
) returns jsonb language plpgsql immutable set search_path='' as $$
declare
  result jsonb := private.project_security_evaluate(answers,conditions);
  keys text[]; k text; basis jsonb := result->'basis';
  channels text[] := array['dlp_email','dlp_endpoint','dlp_usb','dlp_web'];
  classes text[] := array['dlp_public','dlp_restricted','dlp_secret','dlp_top_secret'];
begin
  if answers->>'kind'='dlp' and template_code like 'DLP-%' then
    if conditions ?| channels then keys:=classes;
    elsif conditions ?| classes then keys:=channels;
    elsif template_code='DLP-SCOPE' then keys:=channels||classes;
    end if;
    foreach k in array coalesce(keys,'{}'::text[]) loop
      basis:=basis||jsonb_build_object(k,coalesce(answers->>k,'unknown'));
    end loop;
    result:=jsonb_set(result,'{basis}',basis);
    if conditions ?| classes and result->>'outcome'='applies'
       and not exists(select 1 from unnest(channels) c where answers->>c='yes') then
      if exists(select 1 from unnest(channels) c where coalesce(answers->>c,'unknown')='unknown') then
        result:=result||jsonb_build_object('outcome','pending','missing',
          (select jsonb_agg(c) from unnest(channels) c where coalesce(answers->>c,'unknown')='unknown'));
      else
        result:=result||jsonb_build_object('outcome','not_applicable','mismatch',to_jsonb(channels));
      end if;
    end if;
  end if;
  return result;
end $$;
revoke all on function private.project_security_project_result(jsonb,jsonb,text) from public,anon,authenticated;

-- Apply only the new branch in the deployed command, preserving intervening changes
-- to ownership, evidence, audit, approval and exception handling.
do $migration$
declare
 command_definition text := pg_get_functiondef('private.project_security_command(bigint,text,jsonb)'::regprocedure);
 old_filter text := 'from public.security_requirement_templates t0 where t0.state=''approved'';';
 new_filter text := $filter$from public.security_requirement_templates t0 where t0.state='approved'
     and (not (t0.conditions ? 'kind') or (t0.conditions->'kind') ? (answers->>'kind')
       or exists(select 1 from public.cybersecurity_project_requirements link
         join public.cybersecurity_requirements req on req.id=link.requirement_id
         where link.project_id=p.id and link.security_current and req.security_template_code=t0.code));$filter$;
 anchor text := 'if p_action in (''template_save'',''template_publish'',''template_retire'') then';
 bulk text := $body$if p_action='publish_dlp_pack' then
    if not manager or jsonb_typeof(p_data->'ids') is distinct from 'array' then raise exception 'ps_forbidden'; end if;
    if jsonb_array_length(p_data->'ids') not between 1 and 30 then raise exception 'ps_template_state'; end if;
    for v_id in select distinct value::bigint from jsonb_array_elements_text(p_data->'ids') order by 1 loop
      select * into t from public.security_requirement_templates where id=v_id for update;
      if not found or t.code not like 'DLP-%' or t.version<>1 or t.demo
        or t.conditions->'kind' is distinct from '["dlp"]'::jsonb or t.state not in ('approved','draft')
        then raise exception 'ps_template_state'; end if;
      if t.state='draft' then
        perform private.project_security_command(p_project,'template_publish',jsonb_build_object('id',t.id));
      end if;
    end loop;
    return jsonb_build_object('published',true);
  end if;
  $body$;
begin
 if strpos(command_definition,'private.project_security_evaluate(answers,t0.conditions)')=0 or strpos(command_definition,old_filter)=0 or strpos(command_definition,anchor)=0 then
   raise exception 'Unexpected project security command version';
 end if;
 command_definition:=replace(command_definition,'private.project_security_evaluate(answers,t0.conditions)','private.project_security_project_result(answers,t0.conditions,t0.code)');
 execute replace(replace(command_definition,old_filter,new_filter),anchor,bulk||anchor);
end $migration$;

-- Draft templates. Publishing records the authenticated manager through the existing command.

insert into public.security_requirement_templates(code,version,title,description,conditions,due_stage,acceptance,expected_evidence,catalog_id)
select v.code,1,v.title,v.acceptance,v.conditions,v.stage,v.acceptance,v.evidence,
  (select id from public.cybersecurity_requirements where requirement_code='REQ-DLP' and project_scope_id is null and status='active')
from (values
('DLP-SCOPE', 'تثبيت نطاق اختبار منع تسرب البيانات', 'design', '{"kind": ["dlp"]}'::jsonb, 'وثّق القنوات والفئات المشمولة والاستبعادات ومالك الاختبار قبل تنفيذ حالات القبول.', 'مصفوفة نطاق واختبارات DLP'),
('DLP-EMAIL', 'اختبار تغطية البريد الإلكتروني', 'implementation', '{"kind": ["dlp"], "dlp_email": ["yes"]}'::jsonb, 'نفّذ حالة مسموحة وحالة خاضعة للسياسة عبر إرسال رسالة بمرفق تجريبي عبر البريد، وطابق النتيجة وسجل الحدث مع الإجراء المعتمد لكل تصنيف.', 'نتيجة اختبار البريد الإلكتروني ومعرّف الحدث ضمن تقرير الاختبار'),
('DLP-ENDPOINT', 'اختبار تغطية الأجهزة الطرفية', 'implementation', '{"kind": ["dlp"], "dlp_endpoint": ["yes"]}'::jsonb, 'نفّذ حالة مسموحة وحالة خاضعة للسياسة عبر نقل ملف تجريبي عبر تطبيق طرفي مشمول بالسياسة، وطابق النتيجة وسجل الحدث مع الإجراء المعتمد لكل تصنيف.', 'نتيجة اختبار الأجهزة الطرفية ومعرّف الحدث ضمن تقرير الاختبار'),
('DLP-USB', 'اختبار تغطية وسائط USB', 'implementation', '{"kind": ["dlp"], "dlp_usb": ["yes"]}'::jsonb, 'نفّذ حالة مسموحة وحالة خاضعة للسياسة عبر نسخ ملف تجريبي إلى وسيط USB، وطابق النتيجة وسجل الحدث مع الإجراء المعتمد لكل تصنيف.', 'نتيجة اختبار وسائط USB ومعرّف الحدث ضمن تقرير الاختبار'),
('DLP-WEB', 'اختبار تغطية الرفع للويب', 'implementation', '{"kind": ["dlp"], "dlp_web": ["yes"]}'::jsonb, 'نفّذ حالة مسموحة وحالة خاضعة للسياسة عبر رفع ملف تجريبي إلى وجهة ويب ضمن نطاق الاختبار، وطابق النتيجة وسجل الحدث مع الإجراء المعتمد لكل تصنيف.', 'نتيجة اختبار الرفع للويب ومعرّف الحدث ضمن تقرير الاختبار'),
('DLP-PUBLIC-BLOCK', 'منع تسرب البيانات العامة', 'go_live', '{"kind": ["dlp"], "dlp_public": ["block"]}'::jsonb, 'اختبر ملفًا تجريبيًا يحمل تصنيف البيانات العامة على القنوات المشمولة. النتيجة المتوقعة: تُمنع العملية المخالفة ويُسجّل الحدث.', 'مصفوفة نتائج القنوات وسجل حدث موثّق للتصنيف المختار'),
('DLP-PUBLIC-ALERT', 'تنبيه تسرب البيانات العامة', 'go_live', '{"kind": ["dlp"], "dlp_public": ["alert"]}'::jsonb, 'اختبر ملفًا تجريبيًا يحمل تصنيف البيانات العامة على القنوات المشمولة. النتيجة المتوقعة: تكتمل العملية ويصدر تنبيه مسجّل.', 'مصفوفة نتائج القنوات وسجل حدث موثّق للتصنيف المختار'),
('DLP-RESTRICTED-BLOCK', 'منع تسرب البيانات المقيدة', 'go_live', '{"kind": ["dlp"], "dlp_restricted": ["block"]}'::jsonb, 'اختبر ملفًا تجريبيًا يحمل تصنيف البيانات المقيدة على القنوات المشمولة. النتيجة المتوقعة: تُمنع العملية المخالفة ويُسجّل الحدث.', 'مصفوفة نتائج القنوات وسجل حدث موثّق للتصنيف المختار'),
('DLP-RESTRICTED-ALERT', 'تنبيه تسرب البيانات المقيدة', 'go_live', '{"kind": ["dlp"], "dlp_restricted": ["alert"]}'::jsonb, 'اختبر ملفًا تجريبيًا يحمل تصنيف البيانات المقيدة على القنوات المشمولة. النتيجة المتوقعة: تكتمل العملية ويصدر تنبيه مسجّل.', 'مصفوفة نتائج القنوات وسجل حدث موثّق للتصنيف المختار'),
('DLP-SECRET-BLOCK', 'منع تسرب البيانات السرية', 'go_live', '{"kind": ["dlp"], "dlp_secret": ["block"]}'::jsonb, 'اختبر ملفًا تجريبيًا يحمل تصنيف البيانات السرية على القنوات المشمولة. النتيجة المتوقعة: تُمنع العملية المخالفة ويُسجّل الحدث.', 'مصفوفة نتائج القنوات وسجل حدث موثّق للتصنيف المختار'),
('DLP-SECRET-ALERT', 'تنبيه تسرب البيانات السرية', 'go_live', '{"kind": ["dlp"], "dlp_secret": ["alert"]}'::jsonb, 'اختبر ملفًا تجريبيًا يحمل تصنيف البيانات السرية على القنوات المشمولة. النتيجة المتوقعة: تكتمل العملية ويصدر تنبيه مسجّل.', 'مصفوفة نتائج القنوات وسجل حدث موثّق للتصنيف المختار'),
('DLP-TOP-SECRET-BLOCK', 'منع تسرب البيانات السرية للغاية', 'go_live', '{"kind": ["dlp"], "dlp_top_secret": ["block"]}'::jsonb, 'اختبر ملفًا تجريبيًا يحمل تصنيف البيانات السرية للغاية على القنوات المشمولة. النتيجة المتوقعة: تُمنع العملية المخالفة ويُسجّل الحدث.', 'مصفوفة نتائج القنوات وسجل حدث موثّق للتصنيف المختار'),
('DLP-TOP-SECRET-ALERT', 'تنبيه تسرب البيانات السرية للغاية', 'go_live', '{"kind": ["dlp"], "dlp_top_secret": ["alert"]}'::jsonb, 'اختبر ملفًا تجريبيًا يحمل تصنيف البيانات السرية للغاية على القنوات المشمولة. النتيجة المتوقعة: تكتمل العملية ويصدر تنبيه مسجّل.', 'مصفوفة نتائج القنوات وسجل حدث موثّق للتصنيف المختار'),
('DLP-EXCEPTION', 'التحقق من الاستثناء المؤقت', 'go_live', '{"kind": ["dlp"], "dlp_exceptions": ["yes"], "dlp_approver": ["cyber", "owner", "joint", "delegated"], "dlp_expiry": ["date", "task"]}'::jsonb, 'تحقق من اعتماد الجهة المحددة في التقييم، ومن حصر الاستثناء في المستخدم والقناة والمدة المحددة. اختبر عودة السياسة بعد الانتهاء.', 'طلب استثناء تجريبي وقرار الموافقة ونتيجتا الاختبار قبل الانتهاء وبعده'),
('DLP-NO-EXCEPTION', 'التحقق من استمرار السياسة دون استثناء', 'go_live', '{"kind": ["dlp"], "dlp_exceptions": ["no"]}'::jsonb, 'تحقق من عدم تفعيل استثناء على حالات الاختبار الممنوعة.', 'مراجعة إعداد الاستثناءات ونتيجة الاختبار'),
('DLP-VENDOR-CONTENT', 'ضبط اطلاع المزوّد على المحتوى', 'implementation', '{"kind": ["dlp"], "third_party": ["yes"], "dlp_vendor": ["content"]}'::jsonb, 'اقتصر الاطلاع على الصلاحيات المخولة ووُثق كل فتح للمحتوى.', 'مصفوفة صلاحيات المزوّد ونتيجة اختبار وصول بحساب تجريبي'),
('DLP-VENDOR-METADATA', 'حصر اطلاع المزوّد في بيانات الحادثة', 'implementation', '{"kind": ["dlp"], "third_party": ["yes"], "dlp_vendor": ["metadata"]}'::jsonb, 'تظهر بيانات الحدث للمزوّد ويُحجب محتوى الملف عنه.', 'مصفوفة صلاحيات المزوّد ونتيجة اختبار وصول بحساب تجريبي'),
('DLP-VENDOR-NONE', 'حجب وصول المزوّد إلى تفاصيل التحقيق', 'implementation', '{"kind": ["dlp"], "third_party": ["yes"], "dlp_vendor": ["none"]}'::jsonb, 'تحقق من أن حساب المزوّد لا يستطيع الاطلاع على محتوى التحقيق أو تفاصيله.', 'مصفوفة صلاحيات المزوّد ونتيجة اختبار وصول بحساب تجريبي')
) v(code,title,stage,conditions,acceptance,evidence);
