-- =============================================================================
-- Données de démonstration : Clinique Sainte Léonie (établissement FICTIF).
-- Chargées par `npm run db:reset`, jamais en production.
-- =============================================================================

insert into public.organizations (id, code, name, legal_name, address, phone, email, currency_code, timezone, country_code)
values ('00000000-0000-4000-8000-000000000001', 'CSL', 'Clinique Sainte Léonie',
        'Clinique Sainte Léonie SARL (fictive)', 'Cotonou, Bénin (adresse fictive)',
        '+229 01 00 00 00 00', 'contact@sainte-leonie.example', 'XOF', 'Africa/Porto-Novo', 'BJ');

insert into public.facilities (id, organization_id, code, name, facility_type, address)
values ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000001',
        'CSL-COT', 'Clinique Sainte Léonie — Cotonou', 'CLINIC', 'Cotonou, Bénin (adresse fictive)');

insert into public.departments (id, facility_id, code, name) values
  ('00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-000000000101', 'MED',  'Médecine'),
  ('00000000-0000-4000-8000-000000000202', '00000000-0000-4000-8000-000000000101', 'CHIR', 'Chirurgie'),
  ('00000000-0000-4000-8000-000000000203', '00000000-0000-4000-8000-000000000101', 'MAT',  'Mère et enfant'),
  ('00000000-0000-4000-8000-000000000204', '00000000-0000-4000-8000-000000000101', 'ADM',  'Administration et finances');

insert into public.services (facility_id, department_id, code, name, service_type) values
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000201', 'ACC',   'Accueil',               'ADMINISTRATIVE'),
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000201', 'CONST', 'Prise des constantes',  'MEDICAL'),
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000201', 'CONS',  'Consultations',         'MEDICAL'),
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000202', 'BLOC',  'Bloc opératoire',       'SURGICAL'),
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000203', 'MATER', 'Maternité',             'MEDICAL'),
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000204', 'CAISSE','Caisse',                'FINANCIAL');
