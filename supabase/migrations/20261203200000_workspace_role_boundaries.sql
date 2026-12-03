-- Explicit workspace lists prevent a future table from receiving access implicitly.
do $matrix$
declare
  relation_name text;
  group_name text;
  director text;
  allowed text[];
  select_roles text;
  director_rule record;
begin
  for group_name, relation_name in
    select g, unnest(tables) from (values
      ('office', array['data_assets', 'data_governance_controls', 'data_governance_domains', 'data_governance_frameworks', 'data_governance_request_events', 'data_governance_requests', 'data_quality_assessments', 'data_sharing_requests', 'privacy_processing_activities']),
      ('nudee', array['nudee_action_signoffs', 'nudee_approval_rules', 'nudee_assignments', 'nudee_audit', 'nudee_cycle_events', 'nudee_cycles', 'nudee_final_review', 'nudee_final_review_audit', 'nudee_improvements', 'nudee_mapping_decisions', 'nudee_question_decisions', 'nudee_requirements', 'nudee_specifications', 'nudee_submissions']),
      ('governance', array['assessment_cycles', 'assessment_findings', 'assessment_item_evidence', 'assessment_items', 'control_assessments', 'control_framework_links', 'control_review_cycles', 'controls', 'cscc_assessment_results', 'cscc_systems', 'dcc_assessment_results', 'evidence', 'evidence_control_link_reviews', 'evidence_control_links', 'evidence_requests', 'evidence_reviews', 'frameworks', 'grc_audit_events', 'grc_corrective_actions', 'grc_findings', 'osmacc_assessment_results', 'shared_control_framework_mappings', 'shared_controls', 'tcc_assessment_results']),
      ('operations', array['applied_assessments', 'applied_asset_links', 'applied_audit_observations', 'applied_controls', 'applied_evidence_uses', 'applied_project_links', 'applied_risk_guards', 'applied_risk_reassessments', 'applied_risk_treatments', 'assets', 'cyber_risk_events', 'cyber_risks', 'cybersecurity_project_controls', 'cybersecurity_project_gap_treatments', 'cybersecurity_project_requirements', 'cybersecurity_projects', 'cybersecurity_requirement_controls', 'cybersecurity_requirements', 'portfolio_import_batches', 'portfolio_import_projects', 'portfolio_mapping_reviews', 'project_security_assessments', 'project_security_profiles', 'security_requirement_templates', 'third_parties', 'third_party_assessment_actions', 'third_party_assessment_evidence', 'third_party_service_assessments', 'vulnerabilities', 'vulnerability_register_events'])
    ) as workspace(g,tables)
  loop
    director := case when group_name in ('office','nudee') then 'data_director' else 'cyber_director' end;
    allowed := case group_name
      when 'office' then array['admin','data_director']
      when 'nudee' then array['admin','data_director','data_governance_team','nudee_owner']
      when 'operations' then array['admin','cyber_director']
      else array['admin','cyber_director','cybersecurity_team','control_owner','nca_external_auditor']
    end;
    if group_name='governance' and relation_name not in ('controls','frameworks','evidence','evidence_reviews','evidence_control_links','evidence_requests','control_review_cycles','control_assessments') then
      allowed := array['admin','cyber_director','cybersecurity_team'];
    end if;
    execute format('create policy workspace_boundary on public.%I as restrictive for all to authenticated using ((select private.current_user_role()) = any (%L::text[])) with check ((select private.current_user_role()) = any (%L::text[]))',relation_name,allowed,allowed);
    -- Operations and legacy office registers retain their current administrator permissions.
    execute format('create policy director_read on public.%I for select to authenticated using ((select private.current_user_role()) = %L)',relation_name,director);
    -- Scope-specific SELECT restrictions for legacy roles must also allow the read-only director.
    for director_rule in select policyname,qual from pg_policies
      where schemaname='public' and tablename=relation_name and permissive='RESTRICTIVE' and cmd='SELECT'
        and policyname <> 'audit_evidence_export_events_restrict'
    loop
      execute format('alter policy %I on public.%I using ((%s) or (select private.current_user_role())=%L)',director_rule.policyname,relation_name,director_rule.qual,director);
    end loop;
    -- Explicit write boundaries also cover existing owner- or assignee-based policies.
    select_roles := case group_name
      when 'operations' then 'admin' when 'office' then 'admin'
      when 'nudee' then 'admin,data_governance_team,nudee_owner'
      else 'admin,cybersecurity_team,control_owner' end;
    execute format('create policy workflow_insert on public.%I as restrictive for insert to authenticated with check ((select private.current_user_role()) = any (%L::text[]))',relation_name,string_to_array(select_roles,','));
    execute format('create policy workflow_update on public.%I as restrictive for update to authenticated using ((select private.current_user_role()) = any (%L::text[])) with check ((select private.current_user_role()) = any (%L::text[]))',relation_name,string_to_array(select_roles,','),string_to_array(select_roles,','));
    execute format('create policy workflow_delete on public.%I as restrictive for delete to authenticated using ((select private.current_user_role()) = any (%L::text[]))',relation_name,string_to_array(select_roles,','));
  end loop;
end;
$matrix$;

-- Project records and project uploads are outside the compliance manager's control workflow.
create policy control_workflow_evidence on public.evidence as restrictive for all to authenticated
 using (project_id is null or (select private.current_user_role()) in ('admin','cyber_director'))
 with check (project_id is null or (select private.current_user_role())='admin');
create policy evidence_submitter on public.evidence as restrictive for insert to authenticated
 with check ((select private.current_user_role()) in ('admin','control_owner'));
create policy control_audit_scope on public.grc_audit_events as restrictive for select to authenticated
 using ((select private.current_user_role()) in ('admin','cyber_director') or
 (project_id is null and entity_type not like 'applied_%' and entity_type not like 'portfolio_%'
 and entity_type not like 'cybersecurity_project%' and entity_type not in ('cyber_risk_assessment','security_requirement_templates','audit_evidence_exports')));
create policy director_profile_directory on public.profiles for select to authenticated using (
  ((select private.current_user_role())='data_director' and role in ('data_director','data_governance_team','nudee_owner')) or
  ((select private.current_user_role())='cyber_director' and role in ('cyber_director','cybersecurity_team','control_owner','nca_external_auditor'))
);
create policy scoped_evidence_download on storage.objects as restrictive for select to authenticated using (
 case (select private.current_user_role())
 when 'admin' then true
 when 'cyber_director' then bucket_id='evidence-files'
 when 'data_director' then bucket_id='nudee-evidence'
 when 'data_governance_team' then bucket_id='nudee-evidence'
 when 'nudee_owner' then bucket_id='nudee-evidence'
 when 'control_owner' then bucket_id='evidence-files' and (exists(select 1 from public.evidence e where e.file_path=objects.name) or (owner_id=(select auth.uid())::text and exists(select 1 from public.controls c where c.control_owner_id=(select auth.uid()) and c.id::text=split_part(objects.name,'/',1))))
 else bucket_id='evidence-files' and exists(select 1 from public.evidence e where e.file_path=objects.name and e.project_id is null)
 end
);
create policy directors_read_files on storage.objects for select to authenticated using (
 ((select private.current_user_role())='cyber_director' and bucket_id='evidence-files' and exists (select 1 from public.evidence e where e.file_path=objects.name))
 or ((select private.current_user_role())='data_director' and bucket_id='nudee-evidence' and exists (select 1 from public.nudee_submissions s where s.storage_path=objects.name))
);
create policy assigned_upload on storage.objects as restrictive for insert to authenticated with check (
 (select private.current_user_role())='admin'
 or ((select private.current_user_role())='nudee_owner' and bucket_id='nudee-evidence')
 or ((select private.current_user_role())='control_owner' and bucket_id='evidence-files'
   and exists(select 1 from public.controls c where c.control_owner_id=(select auth.uid()) and c.id::text=split_part(objects.name,'/',1)))
);
create policy assigned_cleanup on storage.objects as restrictive for delete to authenticated using (
 (select private.current_user_role()) in ('admin','control_owner','nudee_owner')
);
-- The existing RPCs run with their owner's rights. Preserve each implementation and
-- its original checks, and add an entry guard before it can read or change records.
do $guard$
declare
  target record;
  definition text;
  checked text;
begin
  for target in select f::regprocedure as routine, rule from (values
    ('private.nudee_office_record(text,jsonb)', 'private.current_user_role() = ''admin'''),
    ('public.nudee_set_final_review_progress(numeric,text)', 'private.current_user_role() = ''admin'''),
    ('private.nudee_question_decide(text,text,text,boolean,bigint)', 'private.current_user_role() = ''admin'''),
    ('private.project_security_command(bigint,text,jsonb)', 'private.current_user_role() = ''admin'''),
    ('private.assurance_command(text,jsonb)', 'private.current_user_role() = ''admin'''),
    ('public.transition_data_governance_request(bigint,text,text)', 'private.current_user_role() = ''admin'''),
    ('private.grc_command(text,bigint,jsonb)', 'private.current_user_role() = ''admin'' or (private.current_user_role() = ''control_owner'' and p_action=''submit'') or (private.current_user_role() = ''cybersecurity_team'' and p_action <> ''submit'')'),
    ('private.assessment_command(text,bigint,jsonb)', 'private.current_user_role() in (''admin'',''cybersecurity_team'')'),
    ('private.grc_finding_command(text,bigint,jsonb)', 'private.current_user_role() in (''admin'',''cybersecurity_team'')')
  ) as gates(f,rule)
  loop
    definition := pg_get_functiondef(target.routine);
    checked := regexp_replace(definition,'(\mBEGIN\M)', E'\\1\n  if not coalesce((' || target.rule || '), false) then raise insufficient_privilege; end if;', 'i');
    if checked=definition then raise exception 'Missing entry block in %',target.routine; end if;
    execute checked;
  end loop;
end;
$guard$;

-- Read the owner directory without granting the director the office review predicate.
create or replace function public.nudee_assignees()
returns table(user_id uuid,display_name text,role text)
language plpgsql stable security definer set search_path='' as $$
begin
 if coalesce(private.current_user_role(),'') not in ('admin','data_governance_team','data_director') then raise insufficient_privilege; end if;
 return query select p.user_id,p.display_name,p.role from public.profiles p
 where p.is_active and p.role='nudee_owner' order by p.display_name nulls last,p.user_id;
end;
$$;

