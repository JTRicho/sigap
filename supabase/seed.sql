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

-- Circuit patient du MVP : constantes → caisse → consultation (l'accueil ouvre la venue).
insert into public.queues (organization_id, facility_id, service_id, code, name, step_order, serve_permission)
select '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', s.id, v.code, v.name, v.step, v.perm
from (values
  ('VITALS',       'Constantes',   1, 'CONST',  'vitals.create'),
  ('CASHIER',      'Caisse',       2, 'CAISSE', 'payment.create'),
  ('CONSULTATION', 'Consultation', 3, 'CONS',   'consultation.create')
) as v (code, name, step, service_code, perm)
join public.services s on s.facility_id = '00000000-0000-4000-8000-000000000101' and s.code = v.service_code;

-- -----------------------------------------------------------------------------
-- Comptes de démonstration : un par rôle actif du MVP (11).
-- Mot de passe commun (local uniquement) : Sigap2026!
-- -----------------------------------------------------------------------------
with demo (n, username, display_name, role_code) as (
  values
    (1, 'admin',        'Admin Système',         'ADMIN_SYSTEME'),
    (2, 'accueil',      'Awa Accueil',           'AGENT_ACCUEIL'),
    (3, 'aidesoignant', 'Koffi Aide-soignant',   'AIDE_SOIGNANT'),
    (4, 'caisse',       'Bella Caisse',          'CAISSIER'),
    (5, 'medecin',      'Dr Mensah Généraliste', 'MEDECIN_GENERALISTE'),
    (6, 'chirurgien',   'Dr Adjovi Chirurgien',  'CHIRURGIEN'),
    (7, 'anesthesiste', 'Dr Houngbo Anesthésie', 'ANESTHESISTE'),
    (8, 'sagefemme',    'Rita Sage-femme',       'SAGE_FEMME'),
    (9, 'finances',     'Paul Finances',         'DIRECTEUR_FINANCIER'),
    (10, 'gynecologue', 'Dr Dossou Gynécologue', 'GYNECOLOGUE'),
    (11, 'comptable',   'Marc Comptable',        'COMPTABLE')
),
ids as (
  select d.*, ('00000000-0000-4000-8000-0000000' || lpad((1000 + d.n)::text, 5, '0'))::uuid as id,
         d.username || '@sainte-leonie.example' as email
  from demo d
),
u as (
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, email_change, email_change_token_new, recovery_token)
  select '00000000-0000-0000-0000-000000000000', id, 'authenticated', 'authenticated', email,
         extensions.crypt('Sigap2026!', extensions.gen_salt('bf')), now(),
         '{"provider":"email","providers":["email"]}', jsonb_build_object('display_name', display_name),
         now(), now(), '', '', '', ''
  from ids
  returning id
),
i as (
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  select ids.id::text, ids.id, jsonb_build_object('sub', ids.id::text, 'email', ids.email, 'email_verified', true),
         'email', now(), now(), now()
  from ids join u on u.id = ids.id
  returning user_id
),
p as (
  insert into public.profiles (id, organization_id, default_facility_id, username, display_name)
  select ids.id, '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101',
         ids.username, ids.display_name
  from ids join i on i.user_id = ids.id
  returning id
)
-- L'administrateur a une affectation sur toute l'organisation ; les autres, sur le site de Cotonou.
insert into public.user_roles (user_id, role_id, facility_id)
select ids.id, r.id,
       -- Rôles d'organisation : l'administrateur, et le directeur financier (catalogue des prix commun).
       case when ids.role_code in ('ADMIN_SYSTEME', 'DIRECTEUR_FINANCIER') then null
            else '00000000-0000-4000-8000-000000000101'::uuid end
from ids
join p on p.id = ids.id
join public.roles r on r.code = ids.role_code;

-- -----------------------------------------------------------------------------
-- Séquences de numérotation
-- -----------------------------------------------------------------------------
insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix) values
  ('00000000-0000-4000-8000-000000000001', null,                                   'PATIENT',   'PAT'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'ENCOUNTER', 'VIS'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'INVOICE',   'FAC'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'PAYMENT',   'PAY');

-- -----------------------------------------------------------------------------
-- Caisse : modes de paiement, catalogue (prix FICTIFS, à remplacer), caisse
-- -----------------------------------------------------------------------------
insert into public.payment_methods (organization_id, code, name, method_type, requires_reference, display_order) values
  ('00000000-0000-4000-8000-000000000001', 'CASH', 'Espèces',          'CASH',         false, 1),
  ('00000000-0000-4000-8000-000000000001', 'MTN',  'MTN Mobile Money', 'MOBILE_MONEY', true,  2),
  ('00000000-0000-4000-8000-000000000001', 'MOOV', 'Moov Money',       'MOBILE_MONEY', true,  3),
  ('00000000-0000-4000-8000-000000000001', 'CARD', 'Carte bancaire',   'CARD',         true,  4);

insert into public.service_catalog (organization_id, code, name, category, unit_price) values
  ('00000000-0000-4000-8000-000000000001', 'CONS-GEN', 'Consultation générale',         'CONSULTATION', 5000),
  ('00000000-0000-4000-8000-000000000001', 'CONS-CTL', 'Consultation de contrôle',      'CONSULTATION', 3000),
  ('00000000-0000-4000-8000-000000000001', 'CPN',      'Consultation prénatale (CPN)',  'MATERNITY',    3000),
  ('00000000-0000-4000-8000-000000000001', 'PANS',     'Pansement simple',              'NURSING',      2000),
  ('00000000-0000-4000-8000-000000000001', 'INJ',      'Injection',                     'NURSING',      1000);

insert into public.cash_registers (organization_id, facility_id, code, name) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'CAISSE-1', 'Caisse principale');

-- -----------------------------------------------------------------------------
-- Patients de démonstration (fictifs). Le numéro PAT est attribué par le trigger.
-- -----------------------------------------------------------------------------
insert into public.patients (organization_id, facility_id, last_name, first_name, middle_name, gender, birth_date,
                             birth_date_is_estimated, birth_place, nationality, marital_status, occupation, phone, address)
values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'HOUNKPÈ', 'Aïcha', 'Mireille', 'F',
   '1990-04-12', false, 'Cotonou', 'Béninoise', 'MARRIED', 'Commerçante', '+229 01 97 00 11 22', 'Akpakpa, Cotonou'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'DOSSOU', 'Jean-Marc', null, 'M',
   '1985-01-01', true, null, 'Béninoise', 'SINGLE', 'Enseignant', '+229 01 96 12 34 56', 'Godomey, Abomey-Calavi'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'AGOSSOU', 'Rachidatou', null, 'F',
   '1998-09-30', false, 'Porto-Novo', 'Béninoise', 'MARRIED', 'Couturière', '+229 01 95 44 21 07', 'Ouando, Porto-Novo'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'KPADONOU', 'Sèna', null, 'M',
   '2019-06-15', false, 'Cotonou', 'Béninoise', null, null, '+229 01 97 88 00 41', 'Fidjrossè, Cotonou'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'ADJOVI', 'Félicité', 'Yabo', 'F',
   '1956-01-01', true, 'Ouidah', 'Béninoise', 'WIDOWED', 'Retraitée', null, 'Cadjèhoun, Cotonou'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'TOSSOU', 'Gildas', null, 'M',
   '1979-11-02', false, 'Abomey', 'Béninoise', 'MARRIED', 'Chauffeur', '+229 01 66 10 20 30', 'Cocotomey, Abomey-Calavi');
