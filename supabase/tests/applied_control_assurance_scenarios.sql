-- Append inside the synthetic project-security acceptance transaction, before its ROLLBACK.
-- All writes roll back together. Uses the active reference selected by that fixture without editing it.
create function pg_temp.ac(a text,d jsonb) returns jsonb language sql as $$select public.cgp_assurance(a,d)$$;
select pg_temp.as_actor(1);
with c as (insert into public.assessment_cycles(framework_id,framework_version,scope_name,status,assessor_id,reviewer_id,created_by)
 select f.id,f.version,scope_name,'under_review','90350000-0000-4000-8000-000000000004',auth.uid(),auth.uid()
 from public.controls ctrl join public.frameworks f on f.id=ctrl.framework_id
 cross join (values ('أجهزة الموظفين المقيّدة بإدارة MDM'),('خوادم الإنتاج المركزية')) scopes(scope_name)
 where ctrl.id=pg_temp.cfg('control') returning id,scope_name),
 i as (insert into public.assessment_items(cycle_id,control_id,control_code,title_ar,description_ar,domain_ar,subdomain_code,is_scoring)
 select c.id,ctrl.id,ctrl.control_code,ctrl.title_ar,ctrl.description_ar,ctrl.domain_ar,'QA',true from c,public.controls ctrl
 where ctrl.id=pg_temp.cfg('control') returning id,cycle_id)
 select set_config(case when c.scope_name like 'أجهزة%' then 'test.ps.staff' else 'test.ps.servers' end,i.id::text,true)
 from i join c on c.id=i.cycle_id;
set local role authenticated;
select set_config('test.ps.applied',(pg_temp.ac('create_control',jsonb_build_object('name','تشفير أجهزة الموظفين عبر MDM',
 'scope','أجهزة الموظفين فقط؛ لا يشمل الخوادم','owner_id','90350000-0000-4000-8000-000000000002','due','2040-12-31'))->>'id'),true);
select pg_temp.ac('assessment_link',jsonb_build_object('item_id',pg_temp.cfg('staff'),'applied_id',pg_temp.cfg('applied')));
select pg_temp.assert((pg_temp.ac('assessment_link',jsonb_build_object('item_id',pg_temp.cfg('staff'),'applied_id',pg_temp.cfg('applied')))->>'unchanged')::boolean,
 'repeat applied control link is idempotent');
select set_config('test.ps.staff_use',(pg_temp.ac('evidence_link',jsonb_build_object('item_id',pg_temp.cfg('staff'),'evidence_id',pg_temp.cfg('doc2'),'scope','أجهزة الموظفين المشمولة بتقرير MDM'))->>'id'),true);
select set_config('test.ps.server_use',(pg_temp.ac('evidence_link',jsonb_build_object('item_id',pg_temp.cfg('servers'),'evidence_id',pg_temp.cfg('doc2'),'scope','التحقق مما إذا كان تقرير MDM يثبت تشفير الخوادم'))->>'id'),true);
select pg_temp.assert((pg_temp.ac('evidence_link',jsonb_build_object('item_id',pg_temp.cfg('staff'),'evidence_id',pg_temp.cfg('doc2'),'scope','نفس الإصدار'))->>'unchanged')::boolean,
 'same evidence version cannot be attached twice to the same evaluation');
select pg_temp.ac('evidence_review',jsonb_build_object('id',pg_temp.cfg('staff_use'),'item_id',pg_temp.cfg('staff'),'outcome','sufficient','reason','التقرير يغطي أجهزة الموظفين المخصصة'));
select pg_temp.ac('evidence_review',jsonb_build_object('id',pg_temp.cfg('server_use'),'item_id',pg_temp.cfg('servers'),'outcome','insufficient','reason','التقرير لا يغطي الخوادم'));
select pg_temp.assert((select count(*)=2 and count(distinct evidence_id)=1 and count(distinct decision)=2
 from public.applied_evidence_uses where id in(pg_temp.cfg('staff_use'),pg_temp.cfg('server_use'))),'one immutable evidence version, distinct scope decisions');
select pg_temp.assert((select count(*)=2 from public.assessment_items where id in(pg_temp.cfg('staff'),pg_temp.cfg('servers')) and compliance_status is null and review_status='pending'),
 'assurance never updates the assessment outcomes');
select pg_temp.as_actor(3);
select pg_temp.assert(not exists(select 1 from public.applied_evidence_uses where evidence_id=pg_temp.cfg('doc2')),'link metadata hidden from unassigned owner');
select pg_temp.assert(not exists(select 1 from public.evidence where id=pg_temp.cfg('doc2')),'link does not make original evidence readable');
select pg_temp.assert(not exists(select 1 from storage.objects where name=pg_temp.file(pg_temp.cfg('base'),2)),'link does not grant a download');
select pg_temp.expect_error($q$select pg_temp.ac('evidence_link',jsonb_build_object('item_id',pg_temp.cfg('staff'),'evidence_id',pg_temp.cfg('doc2'),'scope','غير مخوّل'))$q$,'ac_forbidden');
select pg_temp.as_actor(2);
select pg_temp.ac('implementation',jsonb_build_object('applied_id',pg_temp.cfg('applied'),'outcome','implemented'));
select pg_temp.expect_error($q$select pg_temp.ac('verify_control',jsonb_build_object('applied_id',pg_temp.cfg('applied'),'outcome','verified','reason','تحقق ذاتي','due','2040-12-30'))$q$,'ac_forbidden');

select pg_temp.as_actor(1);
select pg_temp.ac('verify_control',jsonb_build_object('applied_id',pg_temp.cfg('applied'),'outcome','verified','reason','راجعنا نطاق أجهزة الموظفين','due','2040-12-30'));
select pg_temp.ac('project_link',jsonb_build_object('applied_id',pg_temp.cfg('applied'),'project_id',pg_temp.cfg('project'),'requirement_id',pg_temp.cfg('base')));
reset role;
insert into public.security_requirement_templates(code,version,title,description,conditions,due_stage,acceptance,expected_evidence)
values('QA-AC-DRM',1,'حماية الملفات السرية بـ DRM قبل مشاركتها خارج الجهة','فحص حماية المستندات',
 '{"kind":["esign"]}','design','اختبار حماية ملف سري قبل المشاركة','نتيجة الاختبار');
with r as (insert into public.cyber_risks(risk_code,risk_scope,risk_owner,risk_title,risk_description,risk_cause,threat,risk_analysis,
 risk_method,inherent_likelihood,inherent_impact,residual_likelihood,residual_impact,assessment_date,last_assessment_date,
 treatment_type,treatment_description,treatment_result,treatment_owner,residual_risk_description,created_by)
 values('QA-AC-DRM','business_operations','Synthetic owner','مشاركة ملف سري دون حماية','عدم تطبيق DRM قبل المشاركة','قاعدة مشاركة مفقودة',
 'إفصاح خارج الجهة','أثر اختبار','nfcrm_1_2025',4,5,4,4,current_date,current_date,'mitigate','نشر DRM','لم ينفذ بعد','Synthetic owner','مخاطر حالية',auth.uid()) returning id)
 select set_config('test.ps.ac_risk',id::text,true) from r;
set local role authenticated;
select pg_temp.command('template_publish',jsonb_build_object('id',(select id from public.security_requirement_templates where code='QA-AC-DRM')));
select set_config('test.ps.drm_draft',(pg_temp.command('generate','{"confirmed":true,"answers":{"kind":"esign","hosting":"saas","third_party":"yes","external_documents":"yes","data_class":"secret","internet":"no"}}')->>'id'),true);
select pg_temp.command('approve',jsonb_build_object('id',pg_temp.cfg('drm_draft'),'revision',1));
select set_config('test.ps.drm',l.requirement_id::text,true) from public.cybersecurity_project_requirements l
 join public.cybersecurity_requirements r on r.id=l.requirement_id
 where l.project_id=pg_temp.cfg('project') and l.security_current and r.security_template_code='QA-AC-DRM';
select pg_temp.command('assign',jsonb_build_object('id',pg_temp.cfg('drm'),'owner','90350000-0000-4000-8000-000000000002','due','2040-12-31'));
select pg_temp.expect_error($q$select pg_temp.ac('project_link',jsonb_build_object('applied_id',pg_temp.cfg('applied'),
 'project_id',pg_temp.cfg('project'),'requirement_id',pg_temp.cfg('drm')))$q$,'ac_project_unverified');
select pg_temp.ac('risk_guard',jsonb_build_object('risk_id',pg_temp.cfg('ac_risk'),'applied_id',pg_temp.cfg('applied')));
select set_config('test.ps.risk_treatment',(pg_temp.ac('treatment_link',jsonb_build_object('risk_id',pg_temp.cfg('ac_risk'),'project_id',pg_temp.cfg('project'),
 'requirement_id',pg_temp.cfg('drm'),'target_likelihood',2,'target_impact',4))->>'id'),true);
select set_config('test.ps.observation',(pg_temp.ac('audit_create',jsonb_build_object('id',pg_temp.cfg('control_cycle'),'project_id',pg_temp.cfg('project'),
 'requirement_id',pg_temp.cfg('drm'),'scope','ملفات سرية تُشارك خارج الجهة','name','توثيق حماية الملفات قبل المشاركة',
 'period_start','2040-08-01','period_end','2040-09-30','due','2040-12-31'))->>'id'),true);
select pg_temp.expect_error($q$select pg_temp.ac('audit_transition',jsonb_build_object('id',pg_temp.cfg('observation'),'outcome','closed','reason','لا يوجد تحقق'))$q$,'ac_independent');

select pg_temp.as_actor(2);
select pg_temp.ac('audit_transition',jsonb_build_object('id',pg_temp.cfg('observation'),'outcome','working'));
select pg_temp.command('start',jsonb_build_object('id',pg_temp.cfg('drm')));
insert into storage.objects(bucket_id,name,owner_id,metadata)
values('evidence-files',pg_temp.file(pg_temp.cfg('drm'),1),auth.uid()::text,'{"size":12,"mimetype":"text/plain"}');
select pg_temp.command('submit_evidence',jsonb_build_object('id',pg_temp.cfg('drm'),'path',pg_temp.file(pg_temp.cfg('drm'),1),'title','مخرجات اختبار DRM','filename','drm.txt'));
select set_config('test.ps.drm_evidence',id::text,true) from public.evidence where project_requirement_id=pg_temp.cfg('drm') and is_current;
select pg_temp.expect_error($q$select pg_temp.ac('audit_transition',jsonb_build_object('id',pg_temp.cfg('observation'),'outcome','to_verify','evidence_id',pg_temp.cfg('drm_evidence')))$q$,'ac_review_proof');

select pg_temp.as_actor(1);
select pg_temp.command('review_evidence',jsonb_build_object('id',pg_temp.cfg('drm'),'evidence_id',pg_temp.cfg('drm_evidence'),'decision','accepted','reason','طابق نتيجة الاختبار'));
select pg_temp.assert((select residual_score=16 from public.cyber_risks where id=pg_temp.cfg('ac_risk')),'project completion did not decrease risk');
select pg_temp.assert((select state='working' from public.applied_audit_observations where id=pg_temp.cfg('observation')),'project completion did not close audit observation');
select pg_temp.ac('risk_review',jsonb_build_object('risk_id',pg_temp.cfg('ac_risk'),'id',pg_temp.cfg('risk_treatment'),'evidence_id',pg_temp.cfg('drm_evidence'),
 'target_likelihood',2,'target_impact',4,'residual_likelihood',2,'residual_impact',4,'reason','نجحت حماية المستندات قبل المشاركة في نطاق الاختبار'));
select pg_temp.assert(exists(select 1 from public.applied_risk_reassessments where risk_id=pg_temp.cfg('ac_risk') and residual_likelihood*residual_impact=8
 and current_likelihood*current_impact=16 and target_likelihood*target_impact=8 and evidence_id=pg_temp.cfg('drm_evidence')),
 'independent 5x5 reassessment records current, target and verified residual');
select pg_temp.as_actor(2);
select pg_temp.ac('audit_transition',jsonb_build_object('id',pg_temp.cfg('observation'),'outcome','to_verify','evidence_id',pg_temp.cfg('drm_evidence')));
select pg_temp.expect_error($q$select pg_temp.ac('audit_transition',jsonb_build_object('id',pg_temp.cfg('observation'),'outcome','closed','reason','إغلاق ذاتي'))$q$,'ac_independent');
select pg_temp.as_actor(1);
select pg_temp.ac('audit_transition',jsonb_build_object('id',pg_temp.cfg('observation'),'outcome','working','reason','أعد توثيق نطاق الاختبار'));
select pg_temp.as_actor(2);
select pg_temp.assert((select decision_note='أعد توثيق نطاق الاختبار' and state='working' from public.applied_audit_observations where id=pg_temp.cfg('observation')),
 'audit return includes a reason visible to the owner');
select pg_temp.ac('audit_transition',jsonb_build_object('id',pg_temp.cfg('observation'),'outcome','to_verify','evidence_id',pg_temp.cfg('drm_evidence')));
select pg_temp.as_actor(1);
select pg_temp.ac('audit_transition',jsonb_build_object('id',pg_temp.cfg('observation'),'outcome','closed','reason','راجع المدقق صحة الإثبات والنطاق'));
select pg_temp.assert(exists(select 1 from public.applied_audit_observations where id=pg_temp.cfg('observation') and state='closed' and reviewed_by=auth.uid()),
 'audit closes only through its separate review decision');
select pg_temp.assert(exists(select 1 from public.grc_audit_events where entity_type='applied_audit_observations' and entity_id=pg_temp.cfg('observation')::text
 and new_data->>'state'='closed'),'close is in the existing system audit');
