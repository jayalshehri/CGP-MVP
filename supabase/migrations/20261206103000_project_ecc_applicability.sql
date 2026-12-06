alter table public.security_requirement_templates add column regulatory_ref text;
-- A source identifier belongs to this template version, independently of the delivery catalogue.
create function private.ps_ecc_refs(ref text, catalog bigint) returns jsonb language sql stable set search_path='' as $$
 select case when ref is null then private.project_security_refs(catalog) else
   (select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'code',c.control_code,'title',c.title_ar,
    'framework',f.code,'version',f.version,'coverage','supporting','confidence','confirmed') order by c.id),'[]')
    from public.controls c join public.frameworks f on f.id=c.framework_id
    where f.is_active and f.code=split_part(ref,':',1) and f.version=case f.code when 'ECC' then '2-2024' when 'DCC' then '1-2022' end and c.control_code=split_part(ref,':',2)) end;
$$;
revoke all on function private.ps_ecc_refs(text,bigint) from public,anon,authenticated;

create function private.ps_declaration(value jsonb) returns jsonb language plpgsql immutable set search_path='' as $$
declare d text:=value->>'date'; note text:=trim(coalesce(value->>'note','')); status text:=value->>'status';
begin
 if value is null or value='null'::jsonb then return null; end if;
 if jsonb_typeof(value)<>'object' or coalesce(status,'') not in ('documented','gap','unknown')
    or length(note)>500 or (status='documented' and (note='' or coalesce(d,'')=''))
    or (coalesce(d,'')<>'' and (d !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or to_char(d::date,'YYYY-MM-DD')<>d)) then
   raise exception 'ps_declaration'; end if;
 return jsonb_build_object('status',status,'date',coalesce(d,''),'note',note);
end $$;
revoke all on function private.ps_declaration(jsonb) from public,anon,authenticated;

do $migration$
declare
 definition text:=pg_get_functiondef('private.project_security_command(bigint,text,jsonb)'::regprocedure);
 fields jsonb:=private.project_security_fields();
begin
 fields:=fields||'{"technical_work": ["yes", "no"], "bespoke": ["yes", "no"], "major_change": ["yes", "no"], "new_service": ["yes", "no"], "external_cloud": ["yes", "no"], "supplier_impact": ["yes", "no"]}'::jsonb;
 execute format('create or replace function private.project_security_fields() returns jsonb language sql immutable set search_path='''' as %L',format('select %L::jsonb',fields::text));
 if strpos(definition,'private.project_security_refs(t0.catalog_id)')=0
    or strpos(definition,'private.project_security_refs(t.catalog_id)')=0
    or strpos(definition,'||private.project_security_project_result(answers,t0.conditions,t0.code)')=0
    or strpos(definition,'if t.demo and p_data')=0
    or strpos(definition,'if v_refs is distinct from')=0
    or strpos(definition,'if p_action=''publish_dlp_pack'' then')=0 then raise exception 'Unexpected project security command version'; end if;
 definition:=replace(definition,'private.project_security_refs(t0.catalog_id)','private.ps_ecc_refs(t0.regulatory_ref,t0.catalog_id)');
 definition:=replace(definition,'private.project_security_refs(t.catalog_id)','private.ps_ecc_refs(t.regulatory_ref,t.catalog_id)');
 definition:=replace(definition,'||private.project_security_project_result(answers,t0.conditions,t0.code)',
   $q$||case when t0.regulatory_ref is not null and private.project_security_evaluate(answers,t0.conditions)->>'outcome'='applies'
     then jsonb_build_object('declaration',private.ps_declaration(p_data->'declarations'->t0.code)) else '{}'::jsonb end
    ||private.project_security_project_result(answers,t0.conditions,t0.code)$q$);
 definition:=replace(definition,'if p_action=''publish_dlp_pack'' then',$q$if p_action='publish_ecc_pack' then
   if not manager or jsonb_typeof(p_data->'ids') is distinct from 'array' then raise exception 'ps_forbidden'; end if;
   if jsonb_array_length(p_data->'ids') not between 1 and 80 then raise exception 'ps_template_state'; end if;
   for v_id in select distinct value::bigint from jsonb_array_elements_text(p_data->'ids') order by 1 loop
    select * into t from public.security_requirement_templates where id=v_id for update;
    if not found or t.regulatory_ref is null or t.state='retired' then raise exception 'ps_template_state'; end if;
    if t.state='draft' then perform private.project_security_command(p_project,'template_publish',jsonb_build_object('id',t.id)); end if;
   end loop;
   return jsonb_build_object('published',true);
 end if;
 if p_action='publish_dlp_pack' then$q$);
 definition:=replace(definition,'if t.demo and p_data', $q$if t.regulatory_ref is not null and jsonb_array_length(private.ps_ecc_refs(t.regulatory_ref,null))<>1
    then raise exception 'ps_ecc_source'; end if;
    if t.demo and p_data$q$);
 definition:=replace(definition,'if v_refs is distinct from', 'if t.regulatory_ref is not null and jsonb_array_length(v_refs)<>1 then raise exception ''ps_ecc_source''; end if; if v_refs is distinct from');
 definition:=replace(definition,'answers:=private.project_security_normalize(p_data->''answers'');',$q$answers:=private.project_security_normalize(p_data->'answers');
   if (answers->>'external_cloud'='yes' and answers->>'third_party'='no') or
     (answers->>'hosting'='saas' and answers->>'external_cloud'='no') then raise exception 'ps_cloud_scope'; end if;$q$);
 definition:=replace(definition,'if old_snapshot->''id''=item->''id''','if (coalesce(item->''declaration''->>''status'','''')<>''gap'' or old_snapshot->''declaration''->>''status''=''gap'') and old_snapshot->''id''=item->''id''');
 execute definition;
end $migration$;

insert into public.security_requirement_templates(code,version,regulatory_ref,conditions,due_stage,title,description,acceptance,expected_evidence)
values
('ECC24-1-6-1',1,'ECC:1-6-1','{"technical_work": ["yes"]}'::jsonb,'planning','أين أُدرجت متطلبات الأمن السيبراني في وثائق المشروع ومراحل تنفيذه؟','المشروع ينشئ أو يغيّر مكوّنًا تقنيًا.','تتبّع المخاطر والمتطلبات من تحديد النطاق إلى التحقق من التنفيذ.','وثيقة نطاق أو خطة مشروع توضّح المتطلبات ومسؤوليات معالجتها'),
('ECC24-1-5-3-1',1,'ECC:1-5-3-1','{"technical_work": ["yes"]}'::jsonb,'planning','متى أُجري تقييم المخاطر الأولي للمشروع، وما القرارات الناتجة عنه؟','يلزم فحص المخاطر مبكرًا في دورة المشروع التقني.','قارن تاريخ التقييم الفعلي بخطة المشروع ووثّق أي تأخير وإجراء معالجته.','تقييم مخاطر مؤرخ وسجل المعالجة'),
('ECC24-1-6-2-1',1,'ECC:1-6-2-1','{"technical_work": ["yes"]}'::jsonb,'implementation','ما الثغرات التي قيّمها الفريق على المكوّنات الداخلة في النطاق، وكيف عولجت؟','المشروع يضيف أصولًا أو يغيّرها.','حدّد نطاق التقييم ونتائجه والمعالجات، وأرفق ما يثبت التحقق من الإقفال والفجوات المفتوحة.','تقرير تقييم الثغرات وسجل المعالجة والتحقق'),
('ECC24-1-6-2-2',1,'ECC:1-6-2-2','{"technical_work": ["yes"]}'::jsonb,'go_live','هل روجعت إعدادات المكوّنات والتحصين وحزم التحديث قبل الإطلاق؟','إطلاق مكوّن أو تغيير تقني يستدعي مراجعة جاهزيته.','طابق النسخة المزمع إطلاقها مع قائمة التحصين والتحديثات، وسجّل تاريخ المراجعة ونتائجها.','مراجعة الإعدادات والتحديثات مؤرخة ومربوطة بالإصدار'),
('ECC24-1-5-3-2',1,'ECC:1-5-3-2','{"technical_work": ["yes"], "major_change": ["yes"]}'::jsonb,'design','هل قُيّمت مخاطر تغيير البنية التحتية قبل تنفيذه؟','أكد الفريق وجود تغيير جوهري في البنية التحتية.','اربط قرار التغيير وتاريخه بنتيجة تقييم المخاطر السابق للتنفيذ.','طلب التغيير وتقييم المخاطر وخطة المعالجة'),
('ECC24-1-5-3-4',1,'ECC:1-5-3-4','{"technical_work": ["yes"], "new_service": ["yes"]}'::jsonb,'go_live','أين تقييم المخاطر عند التخطيط للخدمة الجديدة وقبل إطلاقها؟','النطاق يتضمن إطلاق خدمة أو منتج تقني جديد.','تحقق من التقييم عند التخطيط ومن مراجعته قبل الإصدار، مع توثيق التغيرات في المخاطر.','سجل التقييم في المرحلتين وقرار الإطلاق'),
('ECC24-1-5-3-3',1,'ECC:1-5-3-3','{"technical_work": ["yes"], "third_party": ["yes"]}'::jsonb,'planning','هل قُيّمت مخاطر الحصول على خدمات الطرف الخارجي أثناء التخطيط؟','يتضمن المشروع خدمات طرف خارجي.','حدّد الخدمة والبيانات والصلاحيات والمخاطر المرتبطة بالمزوّد أثناء التخطيط.','تقييم مخاطر المزوّد المرتبط بنطاق الخدمة وتاريخه'),
('ECC24-1-6-3-1',1,'ECC:1-6-3-1','{"technical_work": ["yes"], "bespoke": ["yes"]}'::jsonb,'implementation','ما معيار التطوير الآمن الذي اتبعه الفريق في المكوّن المخصص؟','يتضمن المشروع تطوير برمجيات خاصة بالجهة.','حدّد المعيار المعتمد وتتبّع تطبيقه على مراجعة من الإصدار الحالي.','معيار التطوير وسجل مراجعة الشفرة'),
('ECC24-1-6-3-2',1,'ECC:1-6-3-2','{"technical_work": ["yes"], "bespoke": ["yes"]}'::jsonb,'implementation','كيف تحقّق الفريق من موثوقية مصادر أدوات التطوير والمكتبات وتراخيصها؟','يتضمن المشروع تطوير برمجيات خاصة بالجهة.','افحص مصادر التبعيات والأدوات وتراخيصها في الإصدار المراد تسليمه.','قائمة التبعيات والأدوات ومراجعة المصادر والتراخيص'),
('ECC24-1-6-3-3',1,'ECC:1-6-3-3','{"technical_work": ["yes"], "bespoke": ["yes"]}'::jsonb,'go_live','كيف اختُبر التطبيق مقابل متطلبات الجهة الأمنية؟','يتضمن المشروع تطوير برمجيات خاصة بالجهة.','اربط المتطلبات بحالات اختبار ونتائج فعلية وملاحظات المعالجة.','مصفوفة المتطلبات وتقرير اختبار الإصدار'),
('ECC24-1-6-3-4',1,'ECC:1-6-3-4','{"technical_work": ["yes"], "bespoke": ["yes"], "integrations": ["yes"]}'::jsonb,'implementation','كيف تحقّق الفريق من أمن التكامل بين التطبيق والأنظمة المرتبطة؟','يتضمن المشروع تطوير برمجيات خاصة بالجهة مع تكاملات بين الأنظمة.','حدّد حدود الثقة والصلاحيات وقنوات الاتصال واختبر التكاملات المحددة.','مخطط التكامل ونتائج اختبار الصلاحيات والاتصال'),
('ECC24-1-6-3-5',1,'ECC:1-6-3-5','{"technical_work": ["yes"], "bespoke": ["yes"]}'::jsonb,'go_live','هل روجعت إعدادات التطبيق والتحصين والتحديثات قبل إصدار المنتج؟','يتضمن المشروع تطوير برمجيات خاصة بالجهة.','اربط المراجعة بنسخة المنتج وتاريخ الإطلاق.','قائمة جاهزية الإصدار ومراجعة إعدادات التطبيق'),
('ECC24-4-1-2-1',1,'ECC:4-1-2-1','{"technical_work": ["yes"], "third_party": ["yes"], "supplier_impact": ["yes"]}'::jsonb,'contracting','أين التزامات السرية والإزالة الآمنة لبيانات الجهة عند نهاية الخدمة؟','إخلال المزوّد بالتزاماته قد يؤثر على بيانات الجهة أو خدماتها.','راجع بنود السرية والإزالة ونطاق البيانات والمسؤوليات في العقد.','مرجع البند في العقد أو الملحق الأمني المراجع'),
('ECC24-4-1-2-2',1,'ECC:4-1-2-2','{"technical_work": ["yes"], "third_party": ["yes"], "supplier_impact": ["yes"]}'::jsonb,'contracting','كيف يتواصل الطرف الخارجي مع الجهة عند وقوع حادثة سيبرانية؟','إخلال المزوّد بالتزاماته قد يؤثر على بيانات الجهة أو خدماتها.','حدّد آلية الإشعار ونقاط الاتصال والتصعيد في الاتفاقية.','مرجع البند في العقد أو الملحق الأمني المراجع'),
('ECC24-4-1-2-3',1,'ECC:4-1-2-3','{"technical_work": ["yes"], "third_party": ["yes"], "supplier_impact": ["yes"]}'::jsonb,'contracting','ما البند الذي يُلزم المزوّد بمتطلبات الجهة وسياساتها والمتطلبات التنظيمية ذات الصلة؟','إخلال المزوّد بالتزاماته قد يؤثر على بيانات الجهة أو خدماتها.','راجع التزامات الطرف الخارجي في العقد وملحقاته مقابل المتطلبات المعتمدة.','مرجع البند في العقد أو الملحق الأمني المراجع'),
('ECC24-4-2-3-1',1,'ECC:4-2-3-1','{"technical_work": ["yes"], "external_cloud": ["yes"]}'::jsonb,'contracting','كيف يحمي المزوّد البيانات بحسب تصنيفها وكيف ستُستعاد بصيغة قابلة للاستخدام عند نهاية الخدمة؟','تُستضاف البيانات أو تعالج أو تدار لدى مزوّد سحابي.','وثّق التصنيف والحماية وآلية الاسترجاع والصيغة وكيفية التحقق من قابليتها للاستخدام.','مصفوفة التصنيف والحماية وخطة خروج واستعادة'),
('ECC24-4-2-3-2',1,'ECC:4-2-3-2','{"technical_work": ["yes"], "external_cloud": ["yes"]}'::jsonb,'design','ما الدليل على فصل بيئة الجهة عن بيئات العملاء الآخرين لدى المزوّد؟','تشمل الخدمة بيئة لدى مزوّد سحابي.','راجع آليات الفصل في المعمارية ونطاق ضمانات المزوّد.','مخطط الفصل أو تقرير ضمان موثّق يغطي الخدمة'),
('DCC22-DLP-RIGHTS',1,'DCC:2-4-1-2','{"kind":["dlp"],"technical_work":["yes"],"data_class":["restricted","secret","top_secret"]}'::jsonb,'implementation','كيف اختُبر منع تسرب البيانات وإدارة حقوق استخدامها للتصنيفات المشمولة؟','النطاق يشمل مشروع منع التسرب وبيانات مقيدة أو سرية أو سرية للغاية.','تتبع عينة من سياسة التصنيف إلى قواعد منع التسرب وحقوق الاستخدام ونتيجة الاختبار. وثّق أي جزء تنفذه خدمة أخرى وأرفق دليله.','سياسة التصنيف وعينة إعدادات DLP وإدارة الحقوق ونتائج اختبار ببيانات تجريبية');
