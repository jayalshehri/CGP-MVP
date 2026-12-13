-- Disposable identities and fixtures. Run only in QA.
begin;
do $$
declare r text; u uuid;
begin
 foreach r in array array['admin','cyber_director','cybersecurity_team','control_owner'] loop
  u:=gen_random_uuid();insert into auth.users(id) values(u);
  insert into public.profiles(user_id,role,is_active,cyber_role,cyber_active,display_name) values(u,r,true,r,true,r)
  on conflict(user_id) do update set role=r,cyber_role=r,cyber_active=true,is_active=true;
  perform set_config('test.'||r,u::text,true);
 end loop;
end $$;
set local role authenticated;
do $$
declare p bigint; r bigint; result jsonb; body jsonb; lc jsonb; req bigint; evidence_id bigint; path text;
begin
 perform set_config('request.jwt.claim.sub',current_setting('test.admin'),true);
 insert into public.cybersecurity_projects(project_code,name_ar,created_by) values('MP-QA-1','QA',auth.uid()) returning id into p;
 if public.madar_project(p,'read')->>'plan' is not null then raise exception 'empty plan';end if;
 lc:='{"code":"MP-QA-1","name":"QA","archived":false,"confirm":"MP-QA-1","reason":"QA"}';
 perform public.madar_project(p,'archive',lc);
 perform public.madar_project(p,'restore',lc||'{"archived":true}'::jsonb);
 perform public.madar_project(p,'delete',lc);
 if exists(select from public.cybersecurity_projects where id=p) then raise exception 'not deleted';end if;
 insert into public.cybersecurity_projects(project_code,name_ar,created_by) values('MP-QA-1','QA',auth.uid()) returning id into p;
 perform set_config('request.jwt.claim.sub',current_setting('test.cybersecurity_team'),true);
 begin perform public.madar_project(p,'delete',lc);raise exception 'unsafe';exception when others then if sqlerrm<>'mp_confirm' then raise;end if;end;
 body:='{"phase":"review","revision":0,"scope":{"packs":["soc"],"stage":"التنفيذ","host":"هجين","classification":"مقيد","external":"لا","internet":"لا","integrates":"نعم","remote":"","externalData":"","usb":""},"items":[{"id":"T1","stage":"التنفيذ","title":"check","ref":"internal","why":"QA","proof":"file","accept":"check","reason":"","owner":"","due":"2027-01-30"}]}';
 body:=jsonb_set(body,'{items,0,owner}',to_jsonb(current_setting('test.control_owner')));
 perform public.madar_project(p,'save',body);
 begin perform public.madar_project(p,'submit',body);raise exception 'overwrite';exception when others then if sqlerrm<>'mp_stale' then raise;end if;end;
 perform public.madar_project(p,'submit',body||'{"revision":1}'::jsonb);
 begin perform public.madar_project(p,'approve','{"revision":2}');raise exception 'self approval';exception when others then if sqlerrm<>'mp_denied' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',current_setting('test.cyber_director'),true);
 perform public.madar_project(p,'send_back','{"revision":2,"reason":"revise"}');
 perform set_config('request.jwt.claim.sub',current_setting('test.cybersecurity_team'),true);
 perform public.madar_project(p,'submit',body||'{"revision":3}'::jsonb);
 perform set_config('request.jwt.claim.sub',current_setting('test.cyber_director'),true);
 perform public.madar_project(p,'approve','{"revision":4}');
 perform set_config('request.jwt.claim.sub',current_setting('test.admin'),true);
 begin perform public.madar_project(p,'delete',lc);raise exception 'unsafe';exception when others then if sqlerrm<>'mp_linked' then raise;end if;end;
 if jsonb_array_length(public.madar_project(p,'copy'))<>1 then raise exception 'copy';end if;
 perform set_config('request.jwt.claim.sub',current_setting('test.control_owner'),true);
 result:=public.madar_project(p,'read');
 req:=(result#>>'{links,0,requirement_id}')::bigint;
 if req is null or result->>'plan' is not null then raise exception 'owner scope';end if;
 perform public.madar_project(p,'start',jsonb_build_object('id',req));
 path:='projects/'||p||'/'||req||'/'||gen_random_uuid();
 perform set_config('test.path',path,true);
 perform set_config('test.project',p::text,true);
 perform set_config('test.req',req::text,true);
end $$;
reset role;
insert into storage.objects(bucket_id,name,owner_id,metadata)
values('evidence-files',current_setting('test.path'),current_setting('test.control_owner'),'{"size":128,"mimetype":"application/pdf"}');
set local role authenticated;
do $$
declare p bigint:=current_setting('test.project')::bigint; req bigint:=current_setting('test.req')::bigint; ev bigint; body jsonb;
begin
 perform public.madar_project(p,'submit_evidence',jsonb_build_object('id',req,'title','QA','filename','qa.pdf','path',current_setting('test.path')));
 ev:=(public.madar_project(p,'read')#>>'{docs,0,id}')::bigint;
 body:=jsonb_build_object('id',req,'decision','accepted','evidence_id',ev,'reason','QA');
 begin perform public.madar_project(p,'review_evidence',body);raise exception 'self verification';exception when others then if sqlerrm<>'ps_forbidden' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',current_setting('test.cybersecurity_team'),true);
 perform public.madar_project(p,'review_evidence',body);
 if (public.madar_project(p,'read')#>>'{links,0,security_state}') is distinct from 'verified' then raise exception 'verify';end if;
end $$;
rollback;
