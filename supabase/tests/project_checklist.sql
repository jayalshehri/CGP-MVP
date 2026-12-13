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
 body:=jsonb_build_object('kind','pam','name','QA','owner',current_setting('test.control_owner'),'start','2026-12-15','end','2027-01-29');
 p:=(public.madar_project(0,'new_project',body)->>'id')::bigint;
 if public.madar_project(p,'extras')->>'responsible' is distinct from current_setting('test.control_owner') then raise exception 'new project';end if;
 perform set_config('request.jwt.claim.sub',current_setting('test.cybersecurity_team'),true);
 perform public.madar_project(p,'task_add','{"title":"Review"}');
 perform public.madar_project(p,'skip','{"reason":"Test","revision":0}');
 if public.madar_project(p,'read')#>>'{extra,skip}' is distinct from 'Test' then raise exception 'skip'; end if;
 perform public.madar_project(p,'unskip','{"revision":0}');
 path:='review-drafts/'||p||'/'||gen_random_uuid();
 insert into storage.objects(bucket_id,name,owner_id,metadata) values('evidence-files',path,auth.uid()::text,'{"size":128,"mimetype":"application/pdf"}');
 body:='{"phase":"review","revision":0,"scope":{"mode":"checklist","packs":["pam"],"stage":"","host":"","classification":"","external":"","internet":"","integrates":"","remote":"","externalData":"","usb":""},"items":[{"id":"MP1","stage":"التنفيذ","title":"check","ref":"internal","why":"QA","proof":"file","accept":"check","reason":"","owner":"","due":"","progress":1,"note":"test"}]}';
 perform public.madar_project(p,'save',body||jsonb_build_object('upload',jsonb_build_object('path',path,'key','MP1','filename','test.pdf')));
 body:=body||'{"revision":1}'::jsonb;
 begin perform public.madar_project(p,'submit',body);raise exception 'incomplete';exception when others then if sqlerrm<>'mp_incomplete' then raise;end if;end;
 body:=jsonb_set(body,'{items,0,progress}','2');
 perform public.madar_project(p,'submit',body);
 begin perform public.madar_project(p,'skip','{"revision":2,"reason":"QA"}');raise exception 'hide';exception when others then if sqlerrm<>'mp_stale' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',current_setting('test.control_owner'),true);
 if exists(select from storage.objects where name=path) then raise exception 'file leak';end if;
 perform set_config('request.jwt.claim.sub',current_setting('test.cyber_director'),true);
 if not exists(select from storage.objects where name=path) then raise exception 'unreadable';end if;
 perform public.madar_project(p,'approve','{"revision":2}');
 result:=public.madar_project(p,'read');
 if (result#>>'{links,0,security_state}') is distinct from 'not_started' or (result#>>'{plan,items,0,progress}') is distinct from '2' then raise exception 'verified without evidence';end if;
end $$;
rollback;
