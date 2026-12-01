-- Appended to the existing project and assurance fixtures within their rollback transaction.
select pg_temp.as_actor(1);
select pg_temp.assert((select residual_score=8 and residual_verified_at is not null
  and risk_status='open' and treatment_result like 'إعادة تقييم موثّقة%'
  from public.cyber_risks where id=pg_temp.cfg('ac_risk')),
 'independent review publishes verified residual on the canonical register without changing status');
select pg_temp.assert((select count(*)=1 from public.grc_audit_events
  where entity_type='cyber_risk_assessment' and entity_id=pg_temp.cfg('ac_risk')::text
    and previous_data->>'residual_likelihood'='4' and new_data->>'residual_likelihood'='2'),
 'prior assessment remains in GRC audit history');
update public.cyber_risks set current_likelihood=4,current_impact=3,current_basis='حماية قائمة جديدة تغيّر التقييم'
  where id=pg_temp.cfg('ac_risk');
select pg_temp.assert((select residual_score=8 and current_likelihood*current_impact=12 and current_assessed_at>residual_verified_at
  from public.cyber_risks where id=pg_temp.cfg('ac_risk')),
 'current assessment is separately dated and never overwrites the previous verified residual');
select pg_temp.expect_error($q$update public.cyber_risks set inherent_override='high'
  where id=pg_temp.cfg('ac_risk')$q$,'risk_override_reason');
update public.cyber_risks set inherent_override='high',inherent_override_reason='توثيق رأي مالك الخطر'
  where id=pg_temp.cfg('ac_risk');
select pg_temp.assert((select inherent_score=20 and inherent_override='high' from public.cyber_risks
  where id=pg_temp.cfg('ac_risk')),'manual opinion never rewrites the calculated inherent score');
update public.cyber_risks set risk_status='treatment_in_progress',action_due_date=current_date+1
  where id=pg_temp.cfg('ac_risk');
select pg_temp.expect_error($q$update public.cyber_risks set risk_status='closed',decision_reason='قبل إعادة التحقق'
  where id=pg_temp.cfg('ac_risk')$q$,'risk_closure');
update public.cyber_risks set residual_likelihood=3,residual_impact=4,
  treatment_result='أعيد التحقق من سجل الاختبار',residual_risk_description='متبقٍ بعد فحص الحماية الحالية'
  where id=pg_temp.cfg('ac_risk');
select pg_temp.assert((select residual_score=12 and residual_verified_at>current_assessed_at from public.cyber_risks
  where id=pg_temp.cfg('ac_risk')),'new verified assessment updates a single canonical source');
select pg_temp.as_actor(2);
select pg_temp.assert(not exists(select from public.grc_audit_events where entity_type='cyber_risk_assessment'
  and entity_id=pg_temp.cfg('ac_risk')::text),'assessment history remains team-scoped');
select pg_temp.as_actor(1);
