begin;
do $test$
declare
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c1 bigint; c2 bigint;
 shared bigint; unclassified bigint; old bigint; outperiod bigint;
 p jsonb; s jsonb; x jsonb; k uuid:=gen_random_uuid(); j text; claim jsonb;
begin
 select min(id),max(id) into c1,c2 from (
  select c.id from public.controls c join public.frameworks f on c.framework_id=f.id
  where f.code='ECC' and f.version='2-2024' and f.is_active order by c.id limit 2) x;
 assert c1 is distinct from c2;
 insert into auth.users(id,email,is_sso_user,is_anonymous)
 values(a,a::text||'@example.invalid',false,false),(b,b::text||'@example.invalid',false,false);
 insert into public.profiles(user_id,display_name,role,is_active) values(a,'Audit export QA Admin','admin',true),(b,'Audit export QA Owner','control_owner',true);
 perform set_config('request.jwt.claim.sub',a::text,true);
 insert into storage.objects(bucket_id,name,owner_id)
 values ('evidence-files',c1||'/test-share',a::text),('evidence-files',c1||'/test-unclassified',a::text),
 ('evidence-files',c1||'/test-old',a::text),('evidence-files',c2||'/test-outside',a::text);
 insert into public.evidence(control_id,evidence_name,file_name,file_path,file_size,coverage_start,coverage_end,status,uploaded_by)
 values(c1,'QA shared','QA-shared.pdf',c1||'/test-share',3,'2026-07-01','2026-09-30','pending_review',a) returning id into shared;
 insert into public.evidence(control_id,evidence_name,file_name,file_path,file_size,coverage_start,coverage_end,status,uploaded_by)
 values(c1,'QA unclassified','QA-unclassified.pdf',c1||'/test-unclassified',3,'2026-07-01','2026-09-30','pending_review',a) returning id into unclassified;
 insert into public.evidence(control_id,evidence_name,file_name,file_path,file_size,coverage_start,coverage_end,status,uploaded_by)
 values(c1,'QA old','QA-old.pdf',c1||'/test-old',3,'2026-07-01','2026-09-30','pending_review',a) returning id into old;
 insert into public.evidence(control_id,evidence_name,file_name,file_path,file_size,coverage_start,coverage_end,status,uploaded_by)
 values(c2,'QA outside','QA-outside.pdf',c2||'/test-outside',3,'2027-07-01','2027-09-30','pending_review',a) returning id into outperiod;
 update public.profiles set role='cybersecurity_team' where user_id=b;
 perform set_config('request.jwt.claim.sub',b::text,true);
 update public.evidence set status='accepted',review_notes='QA review' where id in(shared,unclassified,old,outperiod);
 update public.evidence set is_current=false where id=old;
 update public.profiles set role='control_owner' where user_id=b;
 -- Isolated fixture represents a previously reviewed link without creating a regulatory mapping.
 perform set_config('request.jwt.claim.sub','',true);
 insert into public.evidence_control_links(evidence_id,control_id,status,created_by) values(shared,c2,'rejected',a);
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.audit_evidence_package('share_set',jsonb_build_object('id',shared,'allowed',true));
 perform public.audit_evidence_package('share_set',jsonb_build_object('id',old,'allowed',true));
 perform public.audit_evidence_package('share_set',jsonb_build_object('id',outperiod,'allowed',true));
 s:=jsonb_build_object('mode','audit','from','2026-07-01','to','2026-09-30','ids',jsonb_build_array(c1,c2),'previous',false);
 p:=public.audit_evidence_package('preview',jsonb_build_object('scope',s));
 assert jsonb_array_length(p->'controls')=2;
 assert exists(select from jsonb_array_elements(p->'items') i
  where (i->>'evidenceId')::bigint=shared and (i->>'controlId')::bigint=c1 and not i ? 'source'), 'accepted control and no exposed path';
 assert not exists(select from jsonb_array_elements(p->'items') i
  where (i->>'evidenceId')::bigint in(unclassified,old,outperiod) or
   ((i->>'evidenceId')::bigint=shared and (i->>'controlId')::bigint=c2)), 'unclassified, old, outside and rejected excluded';
 assert exists(select from jsonb_array_elements(public.audit_evidence_package('preview',jsonb_build_object('scope',
 s||jsonb_build_object('mode','internal','previous',true)))->'items') i where (i->>'evidenceId')::bigint=old), 'internal old evidence';
 begin
  perform public.audit_evidence_package('create',jsonb_build_object('scope',s,'fingerprint','old','requestKey',k));
  raise exception 'stale preview accepted';
 exception when serialization_failure then null; end;
 x:=jsonb_build_object('scope',s,'fingerprint',p->>'fingerprint','requestKey',k);
 j:=public.audit_evidence_package('create',x)->>'id';
 assert j=public.audit_evidence_package('create',x)->>'id','idempotency';
 claim:=public.audit_evidence_package_worker('claim',jsonb_build_object('id',j,'actor',a));
 assert claim->>'lease' is not null,'claim snapshot';
 assert public.audit_evidence_package_worker('claim',jsonb_build_object('id',j,'actor',a))->>'lease' is null,'no duplicate claim';
 perform public.audit_evidence_package_worker('ready',jsonb_build_object('id',j,'lease',claim->>'lease'));
 assert public.audit_evidence_package_worker('download',jsonb_build_object('id',j,'actor',a)) is not null,'authorized download';
 perform public.audit_evidence_package('share_set',jsonb_build_object('id',shared,'allowed',false));
 assert public.audit_evidence_package_worker('download',jsonb_build_object('id',j,'actor',a)) is null,'revoked sharing blocks bundle';
 update public.profiles set is_active=false where user_id=a;
 assert public.audit_evidence_package_worker('download',jsonb_build_object('id',j,'actor',a)) is null,'inactive admin';
 perform set_config('request.jwt.claim.sub',b::text,true);
 begin
  perform public.audit_evidence_package('catalog');
  raise exception 'owner role should not have access';
 exception when insufficient_privilege then null; end;
 assert public.audit_evidence_package_worker('download',jsonb_build_object('id',j,'actor',b)) is null;
 assert not has_function_privilege('authenticated','public.audit_evidence_package_worker(text,jsonb)','execute');
 assert not has_table_privilege('authenticated','private.audit_evidence_jobs','select');
 assert not (select public from storage.buckets where id='audit-evidence-packages');
end
$test$;
select 'PASS: audit evidence package SQL and permission scenarios' as result;
rollback;
