begin;
insert into auth.users(id) values
 ('90350000-0000-4000-8000-000000000001'),('90350000-0000-4000-8000-000000000002'),
 ('90350000-0000-4000-8000-000000000003'),('90350000-0000-4000-8000-000000000004');
insert into public.profiles(user_id,display_name,role,is_active) values
 ('90350000-0000-4000-8000-000000000001','Synthetic manager','cybersecurity_team',true),
 ('90350000-0000-4000-8000-000000000002','Synthetic assigned','control_owner',true),
 ('90350000-0000-4000-8000-000000000003','Synthetic not assigned','control_owner',true),
 ('90350000-0000-4000-8000-000000000004','Synthetic dual-role','admin',true);

create function pg_temp.as_actor(n int) returns void language plpgsql as $$
declare u text:='90350000-0000-4000-8000-'||lpad(n::text,12,'0');
begin
 perform set_config('request.jwt.claim.sub',u,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated')::text,true);
end $$;
create function pg_temp.cfg(n text) returns bigint language sql as $$ select current_setting('test.ps.'||n)::bigint $$;
create function pg_temp.assert(p_ok boolean,p_msg text) returns void language plpgsql as $$
begin if p_ok is not true then raise exception 'Assertion failed: %',p_msg; end if; end $$;
create function pg_temp.expect_error(command text, signal text) returns void language plpgsql as $$
declare m text;
begin
 begin execute command; exception when others then get stacked diagnostics m=message_text; end;
 perform pg_temp.assert(m is not null and position(signal in m)>0,'Expected '||signal||', got '||coalesce(m,'no error'));
end $$;
create function pg_temp.command(a text,d jsonb) returns jsonb language sql as $$
 select public.cgp_project_security(pg_temp.cfg('project'),a,d)
$$;
create function pg_temp.file(r bigint,v int) returns text language sql as $$
 select 'projects/'||pg_temp.cfg('project')||'/'||r||'/ca3e0000-0000-4000-8000-'||lpad(v::text,12,'0')
$$;

select pg_temp.as_actor(1);
with p as (insert into public.cybersecurity_projects(project_code,name_ar,planned_year,planned_quarter)
 values('PS-SYNTHESIS-QA','منصة توقيع إلكتروني تجريبية',2027,'Q1') returning id)
select set_config('test.ps.project',id::text,true) from p;
-- Use a read-only catalog reference on hosted databases. The fixture does not
-- insert, edit, or activate regulatory controls.
select set_config('test.ps.control',coalesce((
 select c.id from public.controls c join public.frameworks f on f.id=c.framework_id and f.is_active
 where c.evidence_status='not_uploaded' and c.verification_status='not_verified'
  and not exists(select 1 from public.control_review_cycles cy where cy.control_id=c.id and cy.status='open')
 order by case when f.code='ECC' then 0 else 1 end,c.id limit 1
),0)::text,true);
select pg_temp.assert(pg_temp.cfg('control')>0,'needs an active, untouched catalog reference, without writing the catalog');
with r as (insert into public.cybersecurity_requirements(requirement_code,title_ar) values('REQ-PS-SYNTHESIS','مرجع قالب تجريبي') returning id)
select set_config('test.ps.catalog',id::text,true) from r;
insert into public.cybersecurity_requirement_controls(requirement_id,control_id,coverage_type,mapping_confidence,created_by)
values(pg_temp.cfg('catalog'),pg_temp.cfg('control'),'supporting','confirmed',auth.uid());
-- Connect only the fixture template via a read-only catalog reference. Do not alter installed templates.
insert into public.security_requirement_templates(code,version,title,description,conditions,due_stage,acceptance,expected_evidence,catalog_id)
values('QA-PS-BASE',1,'متطلب اختباري مرتبط','نطاق التوقيع','{"kind":["esign"]}','design','اعتماد نطاق موثق','مرفق',pg_temp.cfg('catalog'));
set local role authenticated;
select pg_temp.as_actor(1);
select pg_temp.command('template_publish',jsonb_build_object('id',(select id from public.security_requirement_templates where code='QA-PS-BASE')));
select pg_temp.command('template_publish',jsonb_build_object('id',id,'confirm_demo',true))
 from public.security_requirement_templates where code in ('ESIGN-LOCATIONS','ESIGN-CLASS','ESIGN-ACCESS');
select pg_temp.expect_error($q$select pg_temp.command('generate','{"answers":{"kind":"esign"}}')$q$,'ps_confirm');

select set_config('test.ps.draft',(pg_temp.command('generate','{"confirmed":true,"answers":{"kind":"esign","third_party":"yes","external_documents":"yes","internet":"yes"}}')->>'id'),true);
select pg_temp.assert(exists(select 1 from public.project_security_assessments a, jsonb_array_elements(a.results) p
 where a.id=pg_temp.cfg('draft') and p->>'code'='ESIGN-LOCATIONS' and p->>'outcome'='pending' and p->'missing' ? 'hosting'),
 'missing hosting must be pending');
select pg_temp.assert(not exists(select 1 from public.project_security_assessments a, jsonb_array_elements(a.results) p
 where a.id=pg_temp.cfg('draft') and p->>'code'='ESIGN-BASELINE'),'draft templates are not evaluated');
select pg_temp.command('approve',jsonb_build_object('id',pg_temp.cfg('draft'),'revision',1));
select pg_temp.assert((pg_temp.command('approve',jsonb_build_object('id',pg_temp.cfg('draft'),'revision',1))->>'already_approved')::boolean,
 'approval retries must be idempotent');
select pg_temp.assert((select count(*)=2 from public.cybersecurity_project_requirements where project_id=pg_temp.cfg('project')),'approval must not duplicate rows');
select set_config('test.ps.base',l.requirement_id::text,true) from public.cybersecurity_project_requirements l
 join public.cybersecurity_requirements r on r.id=l.requirement_id where l.project_id=pg_temp.cfg('project') and r.security_template_code='QA-PS-BASE';
select set_config('test.ps.second',l.requirement_id::text,true) from public.cybersecurity_project_requirements l
 join public.cybersecurity_requirements r on r.id=l.requirement_id where l.project_id=pg_temp.cfg('project') and r.security_template_code='ESIGN-ACCESS';
select pg_temp.assert(exists(select 1 from public.cybersecurity_requirement_controls where requirement_id=pg_temp.cfg('base') and control_id=pg_temp.cfg('control')),
 'approval uses canonical control link');
select pg_temp.command('assign',jsonb_build_object('id',pg_temp.cfg('base'),'owner','90350000-0000-4000-8000-000000000002','due','2040-12-31'));
select pg_temp.command('assign',jsonb_build_object('id',pg_temp.cfg('second'),'owner','90350000-0000-4000-8000-000000000004','due','2040-12-31'));

select pg_temp.as_actor(3);
select pg_temp.assert(not exists(select 1 from public.cybersecurity_projects where id=pg_temp.cfg('project')),'unassigned cannot see project');
select pg_temp.expect_error($q$select pg_temp.command('start',jsonb_build_object('id',pg_temp.cfg('base')))$q$,'ps_forbidden');
select pg_temp.as_actor(2);
select pg_temp.assert(exists(select 1 from public.cybersecurity_projects where id=pg_temp.cfg('project')),'assigned owner can see project');
select pg_temp.assert((select count(*)=1 from public.cybersecurity_project_requirements where project_id=pg_temp.cfg('project')),'assigned owner only sees their row');
select pg_temp.assert(not exists(select 1 from public.cybersecurity_requirements where id=pg_temp.cfg('second')),'unassigned snapshot inaccessible');
select pg_temp.expect_error($q$select pg_temp.command('start',jsonb_build_object('id',pg_temp.cfg('second')))$q$,'ps_forbidden');
select pg_temp.expect_error($q$select pg_temp.command('approve',jsonb_build_object('id',pg_temp.cfg('draft'),'revision',1))$q$,'ps_forbidden');
select pg_temp.command('start',jsonb_build_object('id',pg_temp.cfg('base')));
select pg_temp.expect_error($q$insert into storage.objects(bucket_id,name,owner_id,metadata)
 values('evidence-files',pg_temp.file(pg_temp.cfg('second'),1),auth.uid()::text,'{"size":5,"mimetype":"text/plain"}')$q$,'row-level security');
insert into storage.objects(bucket_id,name,owner_id,metadata)
values('evidence-files',pg_temp.file(pg_temp.cfg('base'),1),auth.uid()::text,'{"size":5,"mimetype":"text/plain"}');
select pg_temp.command('submit_evidence',jsonb_build_object('id',pg_temp.cfg('base'),'path',pg_temp.file(pg_temp.cfg('base'),1),'title','الإثبات الأول','filename','evidence.txt'));
select set_config('test.ps.doc',id::text,true) from public.evidence where project_id=pg_temp.cfg('project') and is_current;
select pg_temp.expect_error($q$select pg_temp.command('review_evidence',jsonb_build_object('id',pg_temp.cfg('base'),'evidence_id',pg_temp.cfg('doc'),
 'decision','accepted','reason','غير مخول'))$q$,'ps_forbidden');

select pg_temp.as_actor(1);
select pg_temp.assert((select count(*)=0 from public.cybersecurity_project_requirements where project_id=pg_temp.cfg('project') and security_state='verified'),
 'pending verification cannot increase verified count');
select pg_temp.command('review_evidence',jsonb_build_object('id',pg_temp.cfg('base'),'evidence_id',pg_temp.cfg('doc'),'decision','rejected','reason','الختم غير مرفق'));
select pg_temp.as_actor(2);
select pg_temp.assert(exists(select 1 from public.cybersecurity_project_requirements where requirement_id=pg_temp.cfg('base')
 and security_state='returned' and security_note='الختم غير مرفق'),'rejection is visible to assigned owner');
insert into storage.objects(bucket_id,name,owner_id,metadata)
values('evidence-files',pg_temp.file(pg_temp.cfg('base'),2),auth.uid()::text,'{"size":7,"mimetype":"text/plain"}');
select pg_temp.command('submit_evidence',jsonb_build_object('id',pg_temp.cfg('base'),'path',pg_temp.file(pg_temp.cfg('base'),2),'title','الإثبات المعدل','filename','evidence.txt'));
select set_config('test.ps.doc2',id::text,true) from public.evidence where project_id=pg_temp.cfg('project') and is_current;
select pg_temp.as_actor(1);
select pg_temp.command('review_evidence',jsonb_build_object('id',pg_temp.cfg('base'),'evidence_id',pg_temp.cfg('doc2'),'decision','accepted','reason','تم التحقق من الختم'));
select pg_temp.assert((select count(*)=2 from public.evidence where project_id=pg_temp.cfg('project') and project_requirement_id=pg_temp.cfg('base')),'old evidence version preserved');

select pg_temp.as_actor(4);
select pg_temp.command('start',jsonb_build_object('id',pg_temp.cfg('second')));
insert into storage.objects(bucket_id,name,owner_id,metadata)
values('evidence-files',pg_temp.file(pg_temp.cfg('second'),1),auth.uid()::text,'{"size":5,"mimetype":"text/plain"}');
select pg_temp.command('submit_evidence',jsonb_build_object('id',pg_temp.cfg('second'),'path',pg_temp.file(pg_temp.cfg('second'),1),'title','دليل حساب المراجع','filename','second.txt'));
select set_config('test.ps.dual',id::text,true) from public.evidence where project_requirement_id=pg_temp.cfg('second') and is_current;
select pg_temp.expect_error($q$select pg_temp.command('review_evidence',jsonb_build_object('id',pg_temp.cfg('second'),'evidence_id',pg_temp.cfg('dual'),
 'decision','accepted','reason','لا يعتمد دليله حتى لو كان مديرًا'))$q$,'ps_forbidden');
select pg_temp.as_actor(1);
select pg_temp.expect_error($q$insert into public.evidence(control_id,replaces_id,evidence_name,status)
 values(pg_temp.cfg('control'),pg_temp.cfg('doc2'),'مرفق غير مسموح','pending_review')$q$,'ps_evidence_scope');
select pg_temp.assert((select evidence_status='not_uploaded' and verification_status='not_verified' from public.controls where id=pg_temp.cfg('control')),
 'project evidence never affects control evidence or verification status');

select set_config('test.ps.next',(pg_temp.command('generate','{"confirmed":true,"answers":{"kind":"esign","hosting":"saas","third_party":"yes","external_documents":"yes","data_class":"secret","internet":"no"}}')->>'id'),true);
select pg_temp.assert(exists(select 1 from public.project_security_assessments a,jsonb_array_elements(a.results) p
 where a.id=pg_temp.cfg('next') and p->>'code'='ESIGN-CLASS' and p->>'outcome'='applies'),'changed classification proposes a new requirement');
select pg_temp.expect_error($q$select pg_temp.command('approve',jsonb_build_object('id',pg_temp.cfg('next'),'revision',1))$q$,'ps_na_reason');
select set_config('test.ps.template',(select id::text from public.security_requirement_templates where code='ESIGN-ACCESS'),true);
select pg_temp.command('override',jsonb_build_object('id',pg_temp.cfg('next'),'revision',1,'template_id',pg_temp.cfg('template'),'outcome','not_applicable','reason','أصبح الوصول داخليًا'));
select pg_temp.expect_error($q$select pg_temp.command('approve',jsonb_build_object('id',pg_temp.cfg('next'),'revision',1))$q$,'ps_draft');
select pg_temp.command('approve',jsonb_build_object('id',pg_temp.cfg('next'),'revision',2));
select pg_temp.assert(exists(select 1 from public.cybersecurity_project_requirements where requirement_id=pg_temp.cfg('second') and security_state='not_applicable' and not security_current),
 'approved exclusion is archived, not deleted');
select pg_temp.assert(exists(select 1 from public.evidence where id=pg_temp.cfg('dual')) and exists(select 1 from public.evidence where id=pg_temp.cfg('doc2') and status='accepted'),
 'scope changes preserve accepted and historical evidence');
select set_config('test.ps.exception',l.requirement_id::text,true) from public.cybersecurity_project_requirements l
 join public.cybersecurity_requirements r on r.id=l.requirement_id
 where l.project_id=pg_temp.cfg('project') and l.security_current and r.security_template_code='ESIGN-LOCATIONS';
select pg_temp.command('assign',jsonb_build_object('id',pg_temp.cfg('exception'),'owner','90350000-0000-4000-8000-000000000002','due','2040-12-31'));
select pg_temp.as_actor(2);
select pg_temp.command('request_exception',jsonb_build_object('id',pg_temp.cfg('exception'),'reason','تعذر إتاحة الدليل قبل موعد التعاقد'));
select pg_temp.expect_error($q$select pg_temp.command('review_exception',jsonb_build_object('id',pg_temp.cfg('exception'),'decision','approved','reason','مراجعة ذاتية'))$q$,'ps_forbidden');
select pg_temp.as_actor(1);
select pg_temp.command('review_exception',jsonb_build_object('id',pg_temp.cfg('exception'),'decision','approved','reason','موافقة مستقلة للاستثناء'));
select pg_temp.assert(exists(select 1 from public.cybersecurity_project_requirements where requirement_id=pg_temp.cfg('exception')
  and security_current and security_exception='approved' and security_state='not_started'),
  'exceptions remain separate from completion');
select pg_temp.assert((select count(*)>5 from public.grc_audit_events where project_id=pg_temp.cfg('project')),'approval and execution are recorded in existing audit');
select pg_temp.as_actor(3);
select pg_temp.assert(not exists(select 1 from public.evidence where project_id=pg_temp.cfg('project')),'unassigned cannot read evidence');
select pg_temp.assert(not exists(select 1 from storage.objects where name=pg_temp.file(pg_temp.cfg('base'),2)),'unassigned cannot read project file');
reset role;
select pg_temp.as_actor(1);
with cycle as (insert into public.control_review_cycles(control_id,owner_id,reviewer_id,due_date,frequency,created_by)
 values(pg_temp.cfg('control'),'90350000-0000-4000-8000-000000000002',auth.uid(),'2040-12-31','annual',auth.uid()) returning id)
 select set_config('test.ps.control_cycle',id::text,true) from cycle;
select pg_temp.expect_error($q$insert into public.control_assessments(control_id,cycle_id,result,rationale,evidence_ids,assessor_id)
 values(pg_temp.cfg('control'),pg_temp.cfg('control_cycle'),'implemented','synthetic',array[pg_temp.cfg('doc2')],auth.uid())$q$,'ps_evidence_scope');
rollback;
