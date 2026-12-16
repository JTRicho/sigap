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
-- Comptes de démonstration : un par rôle actif (13 comptes ; le médecin-chef est un médecin avec un rôle en plus).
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
    (11, 'comptable',   'Marc Comptable',        'COMPTABLE'),
    (12, 'directeur',   'Mme Ahouandjinou Directrice', 'DIRECTEUR'),
    -- Médecin-chef : un médecin généraliste qui a EN PLUS le rôle MEDECIN_CHEF (ajouté plus bas).
    (13, 'medecinchef', 'Dr Kpadonou Médecin-chef', 'MEDECIN_GENERALISTE')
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
       -- Rôles d'organisation : l'administrateur, et ceux qui gèrent le catalogue des prix et les assureurs,
       -- communs à toute l'organisation (directeur financier, directeur, comptable).
       case when ids.role_code in ('ADMIN_SYSTEME', 'DIRECTEUR_FINANCIER', 'DIRECTEUR', 'COMPTABLE') then null
            else '00000000-0000-4000-8000-000000000101'::uuid end
from ids
join p on p.id = ids.id
join public.roles r on r.code = ids.role_code;

-- Le médecin-chef garde son rôle de médecin et reçoit en plus le rôle MEDECIN_CHEF (dispenses de paiement,
-- prix et assureurs), sur toute l'organisation car le catalogue des prix est commun.
insert into public.user_roles (user_id, role_id, facility_id)
select '00000000-0000-4000-8000-000000001013', r.id, null
from public.roles r where r.code = 'MEDECIN_CHEF';

-- -----------------------------------------------------------------------------
-- Séquences de numérotation
-- -----------------------------------------------------------------------------
insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix) values
  ('00000000-0000-4000-8000-000000000001', null,                                   'PATIENT',   'PAT'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'ENCOUNTER', 'VIS'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'INVOICE',   'FAC'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'PAYMENT',   'PAY'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'CONSULTATION', 'CON'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'PRESCRIPTION', 'ORD'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'SURGERY',      'INT');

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

-- -----------------------------------------------------------------------------
-- Consultation : diagnostics fréquents (CIM-10 de l'OMS) et médicaments courants.
-- Listes de DÉMONSTRATION, à compléter et faire valider par l'équipe médicale.
-- -----------------------------------------------------------------------------
insert into public.diagnoses (organization_id, code, name)
select '00000000-0000-4000-8000-000000000001', v.code, v.name
from (values
  ('B50.9', 'Paludisme à Plasmodium falciparum, sans précision'),
  ('B54',   'Paludisme, sans précision'),
  ('B50.0', 'Paludisme grave à Plasmodium falciparum avec complications cérébrales'),
  ('A09',   'Diarrhée et gastro-entérite d''origine présumée infectieuse'),
  ('A01.0', 'Fièvre typhoïde'),
  ('A06.0', 'Dysenterie amibienne aiguë'),
  ('B82.9', 'Parasitose intestinale, sans précision'),
  ('J00',   'Rhinopharyngite aiguë (rhume banal)'),
  ('J02.9', 'Pharyngite aiguë, sans précision'),
  ('J03.9', 'Amygdalite aiguë, sans précision'),
  ('J06.9', 'Infection aiguë des voies respiratoires supérieures, sans précision'),
  ('J18.9', 'Pneumopathie, sans précision'),
  ('J20.9', 'Bronchite aiguë, sans précision'),
  ('J45.9', 'Asthme, sans précision'),
  ('H66.9', 'Otite moyenne, sans précision'),
  ('H10.9', 'Conjonctivite, sans précision'),
  ('I10',   'Hypertension essentielle (primitive)'),
  ('E11.9', 'Diabète de type 2, sans complication'),
  ('E10.9', 'Diabète de type 1, sans complication'),
  ('D50.9', 'Anémie par carence en fer, sans précision'),
  ('D64.9', 'Anémie, sans précision'),
  ('D57.1', 'Drépanocytose sans crise'),
  ('D57.0', 'Drépanocytose avec crise'),
  ('E44.0', 'Malnutrition protéino-énergétique modérée'),
  ('E86',   'Déshydratation'),
  ('N39.0', 'Infection des voies urinaires, siège non précisé'),
  ('N76.0', 'Vaginite aiguë'),
  ('A54.9', 'Infection gonococcique, sans précision'),
  ('B20',   'Maladie due au VIH'),
  ('A15.0', 'Tuberculose pulmonaire, confirmée'),
  ('K29.7', 'Gastrite, sans précision'),
  ('K30',   'Dyspepsie'),
  ('K59.0', 'Constipation'),
  ('R51',   'Céphalée'),
  ('R50.9', 'Fièvre, sans précision'),
  ('R10.4', 'Douleurs abdominales, autres et non précisées'),
  ('M54.5', 'Lombalgie basse'),
  ('M79.1', 'Myalgie'),
  ('L30.9', 'Dermatite, sans précision'),
  ('B35.4', 'Dermatophytose du corps (teigne)'),
  ('T14.1', 'Plaie ouverte d''une partie du corps non précisée'),
  ('Z34.9', 'Surveillance d''une grossesse normale, sans précision'),
  ('O21.0', 'Hyperémèse gravidique bénigne'),
  ('Z00.0', 'Examen médical général')
) as v (code, name);

insert into public.medications (organization_id, code, name, generic_name, form, strength)
select '00000000-0000-4000-8000-000000000001', v.code, v.name, v.generic_name, v.form, v.strength
from (values
  ('ACT-AL',      'Artéméther + luméfantrine 20/120 mg, comprimé', 'Artéméther + luméfantrine', 'comprimé', '20/120 mg'),
  ('ACT-ASAQ',    'Artésunate + amodiaquine 100/270 mg, comprimé', 'Artésunate + amodiaquine', 'comprimé', '100/270 mg'),
  ('ARTESUN-INJ', 'Artésunate 60 mg, poudre injectable',        'Artésunate',               'injectable', '60 mg'),
  ('QUIN-300',    'Quinine 300 mg, comprimé',                    'Quinine',                  'comprimé', '300 mg'),
  ('PARA-500',    'Paracétamol 500 mg, comprimé',                'Paracétamol',              'comprimé', '500 mg'),
  ('PARA-SIR',    'Paracétamol 120 mg/5 ml, sirop',              'Paracétamol',              'sirop', '120 mg/5 ml'),
  ('IBU-400',     'Ibuprofène 400 mg, comprimé',                 'Ibuprofène',               'comprimé', '400 mg'),
  ('DICLO-50',    'Diclofénac 50 mg, comprimé',                  'Diclofénac',               'comprimé', '50 mg'),
  ('AMOX-500',    'Amoxicilline 500 mg, gélule',                 'Amoxicilline',             'gélule', '500 mg'),
  ('AMOX-SIR',    'Amoxicilline 250 mg/5 ml, suspension buvable', 'Amoxicilline',            'suspension', '250 mg/5 ml'),
  ('AMOXCLAV',    'Amoxicilline + acide clavulanique 1 g, comprimé', 'Amoxicilline + acide clavulanique', 'comprimé', '1 g'),
  ('COTRI-960',   'Cotrimoxazole 800/160 mg, comprimé',          'Sulfaméthoxazole + triméthoprime', 'comprimé', '800/160 mg'),
  ('CIPRO-500',   'Ciprofloxacine 500 mg, comprimé',             'Ciprofloxacine',           'comprimé', '500 mg'),
  ('METRO-500',   'Métronidazole 500 mg, comprimé',              'Métronidazole',            'comprimé', '500 mg'),
  ('DOXY-100',    'Doxycycline 100 mg, comprimé',                'Doxycycline',              'comprimé', '100 mg'),
  ('AZITH-500',   'Azithromycine 500 mg, comprimé',              'Azithromycine',            'comprimé', '500 mg'),
  ('CEFTRI-1G',   'Ceftriaxone 1 g, poudre injectable',          'Ceftriaxone',              'injectable', '1 g'),
  ('GENTA-80',    'Gentamicine 80 mg, injectable',               'Gentamicine',              'injectable', '80 mg'),
  ('ALBEN-400',   'Albendazole 400 mg, comprimé',                'Albendazole',              'comprimé', '400 mg'),
  ('MEBEN-100',   'Mébendazole 100 mg, comprimé',                'Mébendazole',              'comprimé', '100 mg'),
  ('SRO',         'Sels de réhydratation orale, sachet',         'Sels de réhydratation orale', 'sachet', null),
  ('ZINC-20',     'Zinc 20 mg, comprimé dispersible',            'Zinc',                     'comprimé', '20 mg'),
  ('OMEP-20',     'Oméprazole 20 mg, gélule',                    'Oméprazole',               'gélule', '20 mg'),
  ('HYDRO-AL',    'Hydroxyde d''aluminium et de magnésium, suspension', 'Hydroxyde d''aluminium + magnésium', 'suspension', null),
  ('BUTYL-10',    'Butylscopolamine 10 mg, comprimé',            'Butylscopolamine',         'comprimé', '10 mg'),
  ('METOC-10',    'Métoclopramide 10 mg, comprimé',              'Métoclopramide',           'comprimé', '10 mg'),
  ('AMLO-5',      'Amlodipine 5 mg, comprimé',                   'Amlodipine',               'comprimé', '5 mg'),
  ('HCTZ-25',     'Hydrochlorothiazide 25 mg, comprimé',         'Hydrochlorothiazide',      'comprimé', '25 mg'),
  ('CAPTO-25',    'Captopril 25 mg, comprimé',                   'Captopril',                'comprimé', '25 mg'),
  ('METF-500',    'Metformine 500 mg, comprimé',                 'Metformine',               'comprimé', '500 mg'),
  ('GLIB-5',      'Glibenclamide 5 mg, comprimé',                'Glibenclamide',            'comprimé', '5 mg'),
  ('FER-FOL',     'Fer + acide folique 200/0,4 mg, comprimé',    'Sulfate ferreux + acide folique', 'comprimé', '200/0,4 mg'),
  ('FOL-5',       'Acide folique 5 mg, comprimé',                'Acide folique',            'comprimé', '5 mg'),
  ('SALBU-INH',   'Salbutamol 100 µg/dose, aérosol',             'Salbutamol',               'aérosol', '100 µg/dose'),
  ('PRED-5',      'Prednisolone 5 mg, comprimé',                 'Prednisolone',             'comprimé', '5 mg'),
  ('CHLORPH-4',   'Chlorphénamine 4 mg, comprimé',               'Chlorphénamine',           'comprimé', '4 mg'),
  ('LORAT-10',    'Loratadine 10 mg, comprimé',                  'Loratadine',               'comprimé', '10 mg'),
  ('CLOTRI-CR',   'Clotrimazole 1 %, crème',                     'Clotrimazole',             'crème', '1 %'),
  ('CLOTRI-OV',   'Clotrimazole 500 mg, ovule',                  'Clotrimazole',             'ovule', '500 mg'),
  ('NYST-SUSP',   'Nystatine 100 000 UI/ml, suspension buvable', 'Nystatine',                'suspension', '100 000 UI/ml'),
  ('TETRA-POM',   'Tétracycline 1 %, pommade ophtalmique',       'Tétracycline',             'pommade ophtalmique', '1 %'),
  ('VITB-CO',     'Vitamines du groupe B, comprimé',             'Vitamine B complexe',      'comprimé', null)
) as v (code, name, generic_name, form, strength);

-- -----------------------------------------------------------------------------
-- Bloc opératoire : 5 salles d'opération et un catalogue d'interventions de DÉMONSTRATION.
-- Les forfaits (prix FICTIFS, à remplacer) sont dans le catalogue des prix (catégorie SURGERY) ;
-- ils se facturent seulement depuis l'intervention (caisse : « Forfaits du bloc à facturer »).
-- -----------------------------------------------------------------------------
insert into public.operating_rooms (organization_id, facility_id, code, name)
select '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'BLOC-' || n, 'Salle d''opération ' || n
from generate_series(1, 5) as n;

insert into public.service_catalog (organization_id, code, name, category, unit_price, is_active)
select organization_id::uuid, code, name, category, unit_price, true from (values
  ('00000000-0000-4000-8000-000000000001', 'CHIR-CESAR',   'Forfait césarienne',                    'SURGERY', 250000),
  ('00000000-0000-4000-8000-000000000001', 'CHIR-APPEND',  'Forfait appendicectomie',               'SURGERY', 200000),
  ('00000000-0000-4000-8000-000000000001', 'CHIR-HERNIE',  'Forfait cure de hernie inguinale',      'SURGERY', 150000),
  ('00000000-0000-4000-8000-000000000001', 'CHIR-LAPARO',  'Forfait laparotomie exploratrice',      'SURGERY', 300000),
  ('00000000-0000-4000-8000-000000000001', 'CHIR-MYOME',   'Forfait myomectomie',                   'SURGERY', 350000),
  ('00000000-0000-4000-8000-000000000001', 'CHIR-HYDRO',   'Forfait cure d''hydrocèle',             'SURGERY', 120000),
  ('00000000-0000-4000-8000-000000000001', 'CHIR-CURET',   'Forfait curetage utérin',               'SURGERY',  60000),
  ('00000000-0000-4000-8000-000000000001', 'CHIR-PARAGE',  'Forfait parage de plaie',               'SURGERY',  40000)
) as v (organization_id, code, name, category, unit_price);

insert into public.surgical_procedures (organization_id, code, name, specialty, default_duration_minutes, is_caesarean,
                                        service_catalog_id)
select '00000000-0000-4000-8000-000000000001', v.code, v.name, v.specialty, v.duration, v.is_caesarean, sc.id
from (values
  ('CESAR',   'Césarienne',                        'Obstétrique',          60, true,  'CHIR-CESAR'),
  ('APPEND',  'Appendicectomie',                   'Chirurgie viscérale',  60, false, 'CHIR-APPEND'),
  ('HERNIE',  'Cure de hernie inguinale',          'Chirurgie viscérale',  60, false, 'CHIR-HERNIE'),
  ('LAPARO',  'Laparotomie exploratrice',          'Chirurgie viscérale', 120, false, 'CHIR-LAPARO'),
  ('MYOME',   'Myomectomie',                       'Gynécologie',         120, false, 'CHIR-MYOME'),
  ('HYDRO',   'Cure d''hydrocèle',                 'Urologie',             45, false, 'CHIR-HYDRO'),
  ('CURET',   'Curetage utérin',                   'Gynécologie',          30, false, 'CHIR-CURET'),
  ('PARAGE',  'Parage et suture de plaie',         'Chirurgie générale',   30, false, 'CHIR-PARAGE')
) as v (code, name, specialty, duration, is_caesarean, catalog_code)
join public.service_catalog sc on sc.organization_id = '00000000-0000-4000-8000-000000000001' and sc.code = v.catalog_code;

-- -----------------------------------------------------------------------------
-- Maternité : 5 salles de naissance de démonstration et numéros GRO (grossesse) / ACC (accouchement).
-- -----------------------------------------------------------------------------
insert into public.delivery_rooms (organization_id, facility_id, code, name)
select '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'SN-' || n,
       'Salle de naissance ' || n
from generate_series(1, 5) as n;

insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'PREGNANCY', 'GRO'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'DELIVERY',  'ACC');

-- -----------------------------------------------------------------------------
-- Maternité : forfaits d'accouchement par voie basse (prix FICTIFS, à remplacer). Ils se
-- facturent seulement depuis l'accouchement (caisse : « Forfaits d'accouchement à facturer »).
-- La césarienne est facturée par le forfait du bloc (CHIR-CESAR).
-- -----------------------------------------------------------------------------
insert into public.service_catalog (organization_id, code, name, category, unit_price) values
  ('00000000-0000-4000-8000-000000000001', 'ACC-VB',  'Forfait accouchement voie basse',          'MATERNITY', 35000),
  ('00000000-0000-4000-8000-000000000001', 'ACC-VBA', 'Forfait accouchement voie basse assistée', 'MATERNITY', 50000);

insert into public.delivery_forfaits (organization_id, delivery_mode, service_catalog_id)
select '00000000-0000-4000-8000-000000000001', v.mode, sc.id
from (values ('VAGINAL', 'ACC-VB'), ('ASSISTED', 'ACC-VBA')) as v (mode, code)
join public.service_catalog sc on sc.organization_id = '00000000-0000-4000-8000-000000000001' and sc.code = v.code;

-- -----------------------------------------------------------------------------
-- Assurances : tarif assuré (FICTIF) de quelques actes, assureurs de démonstration (FICTIFS)
-- et cartes : HOUNSOU (patiente assurée ajoutée ici, carte valide), DOSSOU (carte expirée).
-- Les autres actes gardent tarif assuré = tarif non assuré.
-- -----------------------------------------------------------------------------
update public.service_catalog c set insured_price = v.insured_price
from (values ('CONS-GEN', 6000), ('CONS-CTL', 3500), ('CPN', 3500), ('PANS', 2500), ('INJ', 1500))
  as v (code, insured_price)
where c.organization_id = '00000000-0000-4000-8000-000000000001' and c.code = v.code;

insert into public.insurers (organization_id, code, name, correspondent_name, correspondent_phone, address, phone, email)
values
  ('00000000-0000-4000-8000-000000000001', 'ASD', 'Assurances Santé Démo (fictif)', 'Dr Codjo Démo',
   '+229 01 90 00 00 01', 'Haie Vive, Cotonou', '+229 01 90 00 00 00', 'contact@asd.example'),
  ('00000000-0000-4000-8000-000000000001', 'MSL', 'Mutuelle Santé Lumière (fictif)', 'Dr Afi Exemple',
   '+229 01 91 00 00 01', 'Jéricho, Cotonou', '+229 01 91 00 00 00', 'contact@msl.example'),
  ('00000000-0000-4000-8000-000000000001', 'GPS', 'Groupe Prévoyance Santé (fictif)', null,
   null, 'Ganhi, Cotonou', '+229 01 92 00 00 00', null);

insert into public.insurer_default_rates (organization_id, insurer_id, category, coverage_rate)
select i.organization_id, i.id, v.category, v.rate
from (values
  ('ASD', 'CONSULTATION', 80), ('ASD', 'NURSING', 80), ('ASD', 'PROCEDURE', 80), ('ASD', 'SURGERY', 80),
  ('ASD', 'MATERNITY', 80), ('ASD', 'LABORATORY', 70), ('ASD', 'IMAGING', 70), ('ASD', 'HOSPITALIZATION', 80),
  ('MSL', 'CONSULTATION', 70), ('MSL', 'NURSING', 70), ('MSL', 'MATERNITY', 100), ('MSL', 'SURGERY', 60),
  ('GPS', 'CONSULTATION', 90), ('GPS', 'SURGERY', 90), ('GPS', 'MATERNITY', 90), ('GPS', 'HOSPITALIZATION', 90)
) as v (code, category, rate)
join public.insurers i on i.organization_id = '00000000-0000-4000-8000-000000000001' and i.code = v.code;

insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date, birth_place,
                             nationality, marital_status, occupation, phone, address, insurance_type)
values ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'HOUNSOU', 'Bernadette', 'F',
        '1988-02-21', 'Cotonou', 'Béninoise', 'MARRIED', 'Comptable', '+229 01 94 31 75 20', 'Gbégamey, Cotonou',
        'INSURED');

update public.patients set insurance_type = 'INSURED'
where organization_id = '00000000-0000-4000-8000-000000000001' and last_name = 'DOSSOU';

insert into public.patient_insurances (organization_id, patient_id, insurer_id, card_number, policy_number,
                                       subscriber_name, valid_from, valid_to)
select p.organization_id, p.id, i.id, v.card, v.policy, v.subscriber, v.valid_from, v.valid_to
from (values
  ('HOUNSOU', 'ASD', 'ASD-000123', 'POL-2026-0042', 'Société Béninoise de Démo (fictif)',
   current_date - 180, current_date + 185),
  ('DOSSOU',  'MSL', 'MSL-778899', 'POL-ENS-0007',  'Amicale des enseignants (fictif)',
   current_date - 400, current_date - 35)
) as v (last_name, insurer_code, card, policy, subscriber, valid_from, valid_to)
join public.patients p on p.organization_id = '00000000-0000-4000-8000-000000000001' and p.last_name = v.last_name
join public.insurers i on i.organization_id = p.organization_id and i.code = v.insurer_code;

insert into public.patient_insurance_rates (organization_id, patient_insurance_id, category, coverage_rate)
select pi.organization_id, pi.id, r.category, r.coverage_rate
from public.patient_insurances pi
join public.insurer_default_rates r on r.insurer_id = pi.insurer_id;
