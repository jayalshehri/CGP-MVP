-- Introduce the two director roles without assigning any existing account.
alter table public.profiles drop constraint profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (
  role in ('admin', 'cyber_director', 'cybersecurity_team', 'control_owner',
           'nca_external_auditor', 'data_director', 'data_governance_team', 'nudee_owner')
);
