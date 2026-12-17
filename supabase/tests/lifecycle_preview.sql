-- Empty disposable PostgreSQL service only.
begin;
create role authenticated;
create role anon;
create schema auth;
create schema private;
create function auth.uid() returns uuid language sql as $$select current_setting('fixture.uid')::uuid$$;
create table profiles(user_id uuid,display_name text,role text,cyber_role text,is_active boolean,cyber_active boolean);
insert into profiles select ('00000000-0000-0000-0000-00000000000'||i)::uuid,'tester','admin','admin',true,true from generate_series(1,2)i;
create table cyber_risk_appetite(id bigint,max_score int);
insert into cyber_risk_appetite values(1,7);
create table grc_audit_events(entity_type text,entity_id text,action text,actor_id uuid,actor_name text,previous_data jsonb,new_data jsonb);
create table cyber_risks(id bigint primary key,risk_status text,asset_id bigint,risk_description text,risk_owner text,inherent_likelihood int,inherent_impact int,inherent_cia jsonb,treatment_type text,treatment_description text,treatment_owner text,residual_likelihood int,residual_impact int,residual_cia jsonb,residual_verified_at timestamptz,is_test boolean,next_review_date date,decision_requested_at timestamptz,decision_request_note text,decision_review_date date,decision_approved_on date,decision_reference text,assessment_date date);
create table cyber_risk_actions(risk_id bigint,state text,verified_by uuid,verified_at timestamptz,review_note text,evidence_reference text,description text,owner text,due_on date);
alter table cyber_risks enable row level security;
grant select on cyber_risks to authenticated;
create policy fixture on cyber_risks for select to authenticated using(id=1);
\ir ../migrations/20261217110000_risk_review_preview.sql
set fixture.uid='00000000-0000-0000-0000-000000000001';
insert into cyber_risks(id,risk_status,inherent_likelihood,inherent_impact,is_test) values(1,'open',4,5,false),(2,'open',3,4,false);
grant usage on schema private to authenticated;
set role authenticated;
do $$begin if (select count(*) from cyber_risks)<>1 or has_function_privilege('authenticated','private.risk_review_gate()','EXECUTE') then raise exception 'RLS';end if;end$$;
reset role;
do $$begin
 begin update cyber_risks set residual_likelihood=1,residual_impact=3 where id=1;raise exception 'unverified';exception when others then if sqlerrm<>'risk_effectiveness_required' then raise;end if;end;
 insert into cyber_risk_actions(risk_id,state,evidence_reference) values(1,'in_progress','e');
 update cyber_risk_actions set state='submitted';
 begin update cyber_risk_actions set state='verified';raise exception 'self';exception when others then if sqlerrm<>'risk_independent_verification' then raise;end if;end;
end$$;
set fixture.uid='00000000-0000-0000-0000-000000000002';
update cyber_risk_actions set state='verified',verified_by=auth.uid(),verified_at=clock_timestamp(),review_note='check';
update cyber_risks set residual_likelihood=2,residual_impact=3 where id=1;
update cyber_risks set decision_requested_at=now(),decision_request_note='test' where id=1;
do $$begin
 begin update cyber_risks set risk_status='accepted',decision_review_date=current_date+90,decision_approved_on=(now() at time zone 'Asia/Riyadh')::date where id=1;raise exception 'self';exception when others then if sqlerrm<>'risk_independent_review' then raise;end if;end;
end$$;
set fixture.uid='00000000-0000-0000-0000-000000000001';
update cyber_risks set risk_status='accepted',decision_review_date=current_date+90,decision_approved_on=(now() at time zone 'Asia/Riyadh')::date where id=1;
update cyber_risks set review_seq=1,review_outcome='confirmed',review_comment='monthly',next_review_date=current_date+20,sensitive_system=true where id=2;
do $$begin if (select count(*) from grc_audit_events)<3 then raise exception 'audit';end if;end$$;
rollback;
