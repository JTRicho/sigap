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
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000201', 'HMED',  'Hospitalisation médecine',  'MEDICAL'),
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000202', 'HCHIR', 'Hospitalisation chirurgie', 'SURGICAL'),
  ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000201', 'URG',   'Urgences',              'MEDICAL'),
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
-- Comptes de démonstration : un par rôle actif (22 comptes ; le médecin-chef est un médecin avec un rôle en plus).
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
    (13, 'medecinchef', 'Dr Kpadonou Médecin-chef', 'MEDECIN_GENERALISTE'),
    (14, 'laborantin',  'Inès Laboratoire',      'LABORANTIN'),
    (15, 'pharmacien',  'Dr Agossou Pharmacien', 'PHARMACIEN'),
    (16, 'infirmier',   'Estelle Infirmière',    'INFIRMIER'),
    (17, 'urgentiste',  'Dr Bio Urgentiste',     'URGENTISTE'),
    (18, 'radiologue',  'Dr Zinsou Radiologue',  'RADIOLOGUE'),
    (19, 'manipulateur', 'Luc Manipulateur',     'MANIPULATEUR_RADIO'),
    (20, 'acheteur',    'Nadège Achats',         'ACHETEUR'),
    (21, 'rh',          'Solange Personnel',     'RH'),
    (22, 'magasinier',  'Firmin Magasin',        'MAGASINIER')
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
       -- communs à toute l'organisation (directeur financier, directeur, comptable) ; les RH, pour les postes et les primes.
       case when ids.role_code in ('ADMIN_SYSTEME', 'DIRECTEUR_FINANCIER', 'DIRECTEUR', 'COMPTABLE', 'RH') then null
            else '00000000-0000-4000-8000-000000000101'::uuid end
from ids
join p on p.id = ids.id
join public.roles r on r.code = ids.role_code;

-- Le médecin-chef garde son rôle de médecin et reçoit en plus le rôle MEDECIN_CHEF (suivi de l'activité,
-- sans accès aux montants), sur toute l'organisation.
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
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'REFUND',    'RMB'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'CONSULTATION', 'CON'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'PRESCRIPTION', 'ORD'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'MEDICAL_DOCUMENT', 'DOC'),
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
  ('00000000-0000-4000-8000-000000000001', 'CO-GEN', 'Consultation générale',         'CONSULTATION', 5000),
  ('00000000-0000-4000-8000-000000000001', 'CO-URG', 'Consultation d''urgence',        'CONSULTATION', 7000),
  ('00000000-0000-4000-8000-000000000001', 'CO-CTL', 'Consultation de contrôle',      'CONSULTATION', 3000),
  ('00000000-0000-4000-8000-000000000001', 'CO-PNT', 'Consultation prénatale (CPN)',  'MATERNITY',    3000),
  ('00000000-0000-4000-8000-000000000001', 'PA-SIM', 'Pansement simple',              'NURSING',      2000),
  ('00000000-0000-4000-8000-000000000001', 'IN-INJ', 'Injection',                     'NURSING',      1000);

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
  ('00000000-0000-4000-8000-000000000001', 'CH-CES', 'Forfait césarienne',                    'SURGERY', 250000),
  ('00000000-0000-4000-8000-000000000001', 'CH-APP', 'Forfait appendicectomie',               'SURGERY', 200000),
  ('00000000-0000-4000-8000-000000000001', 'CH-HER', 'Forfait cure de hernie inguinale',      'SURGERY', 150000),
  ('00000000-0000-4000-8000-000000000001', 'CH-LAP', 'Forfait laparotomie exploratrice',      'SURGERY', 300000),
  ('00000000-0000-4000-8000-000000000001', 'CH-MYO', 'Forfait myomectomie',                   'SURGERY', 350000),
  ('00000000-0000-4000-8000-000000000001', 'CH-HYD', 'Forfait cure d''hydrocèle',             'SURGERY', 120000),
  ('00000000-0000-4000-8000-000000000001', 'CH-CUR', 'Forfait curetage utérin',               'SURGERY',  60000),
  ('00000000-0000-4000-8000-000000000001', 'CH-PAR', 'Forfait parage de plaie',               'SURGERY',  40000)
) as v (organization_id, code, name, category, unit_price);

insert into public.surgical_procedures (organization_id, code, name, specialty, default_duration_minutes, is_caesarean,
                                        service_catalog_id)
select '00000000-0000-4000-8000-000000000001', v.code, v.name, v.specialty, v.duration, v.is_caesarean, sc.id
from (values
  ('CESAR',   'Césarienne',                        'Obstétrique',          60, true,  'CH-CES'),
  ('APPEND',  'Appendicectomie',                   'Chirurgie viscérale',  60, false, 'CH-APP'),
  ('HERNIE',  'Cure de hernie inguinale',          'Chirurgie viscérale',  60, false, 'CH-HER'),
  ('LAPARO',  'Laparotomie exploratrice',          'Chirurgie viscérale', 120, false, 'CH-LAP'),
  ('MYOME',   'Myomectomie',                       'Gynécologie',         120, false, 'CH-MYO'),
  ('HYDRO',   'Cure d''hydrocèle',                 'Urologie',             45, false, 'CH-HYD'),
  ('CURET',   'Curetage utérin',                   'Gynécologie',          30, false, 'CH-CUR'),
  ('PARAGE',  'Parage et suture de plaie',         'Chirurgie générale',   30, false, 'CH-PAR')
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
-- La césarienne est facturée par le forfait du bloc (CH-CES).
-- -----------------------------------------------------------------------------
-- Un prix par type d'accouchement (mode × nombre d'enfants, mort-nés compris ; décision du 28/12).
-- Césarienne : forfait du bloc, plus un complément pour 2 enfants ou plus. Prix FICTIFS.
insert into public.service_catalog (organization_id, code, name, category, unit_price) values
  ('00000000-0000-4000-8000-000000000001', 'AC-VB',   'Forfait accouchement voie basse, 1 enfant',                        'MATERNITY', 35000),
  ('00000000-0000-4000-8000-000000000001', 'AC-VB2',  'Forfait accouchement voie basse, 2 enfants',                   'MATERNITY', 50000),
  ('00000000-0000-4000-8000-000000000001', 'AC-VB3',  'Forfait accouchement voie basse, 3 enfants ou plus',           'MATERNITY', 65000),
  ('00000000-0000-4000-8000-000000000001', 'AC-VBA',  'Forfait accouchement voie basse assistée, 1 enfant',          'MATERNITY', 50000),
  ('00000000-0000-4000-8000-000000000001', 'AC-VBA2', 'Forfait accouchement voie basse assistée, 2 enfants',          'MATERNITY', 65000),
  ('00000000-0000-4000-8000-000000000001', 'AC-VBA3', 'Forfait accouchement voie basse assistée, 3 enfants ou plus',  'MATERNITY', 80000),
  ('00000000-0000-4000-8000-000000000001', 'AC-CES2', 'Complément césarienne, 2 enfants (s''ajoute au forfait du bloc)','MATERNITY', 15000),
  ('00000000-0000-4000-8000-000000000001', 'AC-CES3', 'Complément césarienne, 3 enfants ou plus (s''ajoute au forfait du bloc)','MATERNITY', 30000);

insert into public.delivery_forfaits (organization_id, delivery_mode, baby_count, service_catalog_id)
select '00000000-0000-4000-8000-000000000001', v.mode, v.babies, sc.id
from (values ('VAGINAL', 1, 'AC-VB'), ('VAGINAL', 2, 'AC-VB2'), ('VAGINAL', 3, 'AC-VB3'),
             ('ASSISTED', 1, 'AC-VBA'), ('ASSISTED', 2, 'AC-VBA2'), ('ASSISTED', 3, 'AC-VBA3'),
             ('CESAREAN', 2, 'AC-CES2'), ('CESAREAN', 3, 'AC-CES3')) as v (mode, babies, code)
join public.service_catalog sc on sc.organization_id = '00000000-0000-4000-8000-000000000001' and sc.code = v.code;

-- -----------------------------------------------------------------------------
-- Assurances : tarif assuré (FICTIF) de quelques actes, assureurs de démonstration (FICTIFS)
-- et cartes : HOUNSOU (patiente assurée ajoutée ici, carte valide), DOSSOU (carte expirée).
-- Les autres actes gardent tarif assuré = tarif non assuré.
-- -----------------------------------------------------------------------------
update public.service_catalog c set insured_price = v.insured_price
from (values ('CO-GEN', 6000), ('CO-URG', 8000), ('CO-CTL', 3500), ('CO-PNT', 3500), ('PA-SIM', 2500), ('IN-INJ', 1500))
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

-- -----------------------------------------------------------------------------
-- Laboratoire : numéros LAB / PRL, 26 examens courants (prix FICTIFS) avec leurs paramètres
-- et des valeurs normales de DÉMONSTRATION (références usuelles, à faire relire par un
-- biologiste avant tout usage réel). Âges en jours : nouveau-né < 29, enfant < 5479 (15 ans).
-- -----------------------------------------------------------------------------
insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'LAB_ORDER',  'LAB'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'LAB_SAMPLE', 'PRL');

create temporary table seed_lab_tests (code text, name text, section text, sample_type text, price int,
                                       turnaround int, display_order int) on commit drop;
insert into seed_lab_tests values
  ('NFS',    'Numération formule sanguine (NFS)',      'HEMATOLOGY',   'BLOOD_EDTA',     4000,  60, 10),
  ('VS',     'Vitesse de sédimentation (VS)',          'HEMATOLOGY',   'BLOOD_CITRATE_ESR', 1000, 90, 20),
  ('TP',     'Taux de prothrombine (TP, INR)',         'HEMATOLOGY',   'BLOOD_CITRATE_COAG', 3500, 60, 25),
  ('GSRH',   'Groupe sanguin et rhésus',               'HEMATOLOGY',   'BLOOD_EDTA',     2000,  30, 30),
  ('EHB',    'Électrophorèse de l''hémoglobine',       'HEMATOLOGY',   'BLOOD_EDTA',     6000, 1440, 40),
  ('EMMEL',  'Test d''Emmel (falciformation)',         'HEMATOLOGY',   'BLOOD_EDTA',     1500, 1440, 50),
  ('GE',     'Goutte épaisse (paludisme)',             'PARASITOLOGY', 'CAPILLARY',      1500,  60, 60),
  ('TDR',    'TDR paludisme',                          'PARASITOLOGY', 'CAPILLARY',      1500,  20, 70),
  ('KAOP',   'Examen des selles (KAOP)',               'PARASITOLOGY', 'STOOL',          1500, 120, 80),
  ('GLY',    'Glycémie à jeun',                        'BIOCHEMISTRY', 'BLOOD_FLUORIDE', 1500,  30, 90),
  ('CREA',   'Créatininémie',                          'BIOCHEMISTRY', 'BLOOD_DRY',      2500,  90, 100),
  ('UREE',   'Urémie',                                 'BIOCHEMISTRY', 'BLOOD_DRY',      2500,  90, 110),
  ('TRANS',  'Transaminases (ASAT, ALAT)',             'BIOCHEMISTRY', 'BLOOD_DRY',      5000,  90, 120),
  ('CRP',    'Protéine C réactive (CRP)',              'BIOCHEMISTRY', 'BLOOD_DRY',      4000,  60, 130),
  ('IONO',   'Ionogramme sanguin (Na, K, Cl)',         'BIOCHEMISTRY', 'BLOOD_DRY',      7500, 120, 140),
  ('CHOL',   'Cholestérol total',                      'BIOCHEMISTRY', 'BLOOD_DRY',      2500,  90, 150),
  ('TG',     'Triglycérides',                          'BIOCHEMISTRY', 'BLOOD_DRY',      2500,  90, 160),
  ('URIC',   'Acide urique',                           'BIOCHEMISTRY', 'BLOOD_DRY',      2500,  90, 170),
  ('VIH',    'Sérologie VIH',                          'SEROLOGY',     'BLOOD_DRY',      3000,  60, 180),
  ('AGHBS',  'Antigène HBs (hépatite B)',              'SEROLOGY',     'BLOOD_DRY',      3000,  60, 190),
  ('VHC',    'Sérologie hépatite C',                   'SEROLOGY',     'BLOOD_DRY',      4000,  60, 200),
  ('SYPH',   'Sérologie syphilis (BW / TPHA)',         'SEROLOGY',     'BLOOD_DRY',      2500,  60, 210),
  ('WIDAL',  'Sérodiagnostic de Widal',                'SEROLOGY',     'BLOOD_DRY',      3000, 120, 220),
  ('BHCG',   'Test de grossesse (bêta-hCG)',           'HORMONOLOGY',  'BLOOD_DRY',      3000,  60, 230),
  ('BU',     'Bandelette urinaire',                    'URINE',        'URINE',          1000,  15, 240),
  ('ECBU',   'Examen cytobactériologique des urines (ECBU)', 'MICROBIOLOGY', 'URINE',     6000, 4320, 250);

insert into public.service_catalog (organization_id, code, name, category, unit_price)
select '00000000-0000-4000-8000-000000000001', 'LB-' || t.code, t.name, 'LABORATORY', t.price
from seed_lab_tests t;

insert into public.lab_tests (organization_id, code, name, section, sample_type, service_catalog_id,
                              turnaround_minutes, display_order)
select '00000000-0000-4000-8000-000000000001', t.code, t.name, t.section, t.sample_type, c.id, t.turnaround,
       t.display_order
from seed_lab_tests t
join public.service_catalog c on c.organization_id = '00000000-0000-4000-8000-000000000001' and c.code = 'LB-' || t.code;

create temporary table seed_lab_params (test text, code text, name text, result_type text, unit text, decimals int,
                                        choices text[], normal text[], required boolean, display_order int)
  on commit drop;
insert into seed_lab_params values
  ('NFS',   'HB',    'Hémoglobine',              'NUMERIC', 'g/dL',     1, null, null, true, 1),
  ('NFS',   'HT',    'Hématocrite',              'NUMERIC', '%',        1, null, null, true, 2),
  ('NFS',   'GR',    'Globules rouges',          'NUMERIC', '10⁶/µL',   2, null, null, true, 3),
  ('NFS',   'VGM',   'VGM',                      'NUMERIC', 'fL',       1, null, null, true, 4),
  ('NFS',   'TCMH',  'TCMH',                     'NUMERIC', 'pg',       1, null, null, true, 5),
  ('NFS',   'CCMH',  'CCMH',                     'NUMERIC', 'g/dL',     1, null, null, true, 6),
  ('NFS',   'GB',    'Globules blancs',          'NUMERIC', '10³/µL',   1, null, null, true, 7),
  -- Formule facultative : un automate 3 populations ne donne pas monocytes et éosinophiles.
  ('NFS',   'NEUT',  'Neutrophiles',             'NUMERIC', '%',        0, null, null, false, 8),
  ('NFS',   'NEUTA', 'Neutrophiles (absolus)',   'NUMERIC', '10³/µL',   1, null, null, false, 9),
  ('NFS',   'LYMPH', 'Lymphocytes',              'NUMERIC', '%',        0, null, null, false, 10),
  ('NFS',   'MONO',  'Monocytes',                'NUMERIC', '%',        0, null, null, false, 11),
  ('NFS',   'EOS',   'Éosinophiles',             'NUMERIC', '%',        0, null, null, false, 12),
  ('NFS',   'BASO',  'Basophiles',               'NUMERIC', '%',        0, null, null, false, 13),
  ('NFS',   'PLQ',   'Plaquettes',               'NUMERIC', '10³/µL',   0, null, null, true, 14),
  ('VS',    'VS1',   'VS 1re heure',             'NUMERIC', 'mm',       0, null, null, true, 1),
  ('TP',    'TP',    'Taux de prothrombine',     'NUMERIC', '%',        0, null, null, true, 1),
  ('TP',    'INR',   'INR',                      'NUMERIC', null,       2, null, null, true, 2),
  ('GSRH',  'ABO',   'Groupe ABO',               'CHOICE',  null,       0, '{A,B,AB,O}', null, true, 1),
  ('GSRH',  'RH',    'Rhésus (D)',               'CHOICE',  null,       0, '{Positif,Négatif}', null, true, 2),
  ('EHB',   'PHENO', 'Phénotype hémoglobinique', 'CHOICE',  null,       0, '{AA,AS,AC,SS,SC,CC,FA,FAS,FAC,FS,FSC,FC,Autre}', '{AA,FA}', true, 1),
  ('EMMEL', 'RES',   'Résultat',                 'CHOICE',  null,       0, '{Négatif,Positif}', '{Négatif}', true, 1),
  ('GE',    'RES',   'Résultat',                 'CHOICE',  null,       0, '{Négatif,Positif}', '{Négatif}', true, 1),
  ('GE',    'ESP',   'Espèce',                   'CHOICE',  null,       0, '{P. falciparum,P. malariae,P. ovale,P. vivax}', null, false, 2),
  ('GE',    'DENS',  'Densité parasitaire',      'NUMERIC', '/µL',      0, null, null, false, 3),
  ('TDR',   'RES',   'Résultat',                 'CHOICE',  null,       0, '{Négatif,Positif}', '{Négatif}', true, 1),
  ('KAOP',  'RES',   'Résultat',                 'CHOICE',  null,       0, '{Absence de parasites,Présence de parasites}', '{Absence de parasites}', true, 1),
  ('KAOP',  'PARA',  'Parasites observés',       'TEXT',    null,       0, null, null, false, 2),
  ('GLY',   'GLY',   'Glycémie',                 'NUMERIC', 'g/L',      2, null, null, true, 1),
  ('CREA',  'CREA',  'Créatinine',               'NUMERIC', 'mg/L',     1, null, null, true, 1),
  ('UREE',  'UREE',  'Urée',                     'NUMERIC', 'g/L',      2, null, null, true, 1),
  ('TRANS', 'ASAT',  'ASAT (TGO)',               'NUMERIC', 'UI/L',     0, null, null, true, 1),
  ('TRANS', 'ALAT',  'ALAT (TGP)',               'NUMERIC', 'UI/L',     0, null, null, true, 2),
  ('CRP',   'CRP',   'CRP',                      'NUMERIC', 'mg/L',     1, null, null, true, 1),
  ('IONO',  'NA',    'Sodium (Na⁺)',             'NUMERIC', 'mmol/L',   0, null, null, true, 1),
  ('IONO',  'K',     'Potassium (K⁺)',           'NUMERIC', 'mmol/L',   1, null, null, true, 2),
  ('IONO',  'CL',    'Chlore (Cl⁻)',             'NUMERIC', 'mmol/L',   0, null, null, true, 3),
  ('CHOL',  'CHOL',  'Cholestérol total',        'NUMERIC', 'g/L',      2, null, null, true, 1),
  ('TG',    'TG',    'Triglycérides',            'NUMERIC', 'g/L',      2, null, null, true, 1),
  ('URIC',  'URIC',  'Acide urique',             'NUMERIC', 'mg/L',     1, null, null, true, 1),
  ('VIH',   'RES',   'Résultat',                 'CHOICE',  null,       0, '{Négatif,Positif,Indéterminé}', '{Négatif}', true, 1),
  ('AGHBS', 'RES',   'Résultat',                 'CHOICE',  null,       0, '{Négatif,Positif}', '{Négatif}', true, 1),
  ('VHC',   'RES',   'Résultat',                 'CHOICE',  null,       0, '{Négatif,Positif}', '{Négatif}', true, 1),
  ('SYPH',  'BW',    'BW (VDRL/RPR)',            'CHOICE',  null,       0, '{Négatif,Positif}', '{Négatif}', true, 1),
  ('SYPH',  'TPHA',  'TPHA',                     'CHOICE',  null,       0, '{Négatif,Positif}', '{Négatif}', true, 2),
  ('WIDAL', 'TO',    'Antigène O (TO)',          'CHOICE',  null,       0, '{Négatif,1/20,1/40,1/80,1/160,1/320,1/640 ou plus}', '{Négatif,1/20,1/40,1/80}', true, 1),
  ('WIDAL', 'TH',    'Antigène H (TH)',          'CHOICE',  null,       0, '{Négatif,1/20,1/40,1/80,1/160,1/320,1/640 ou plus}', '{Négatif,1/20,1/40,1/80,1/160}', true, 2),
  ('WIDAL', 'AO',    'Paratyphi A (AO)',         'CHOICE',  null,       0, '{Négatif,1/20,1/40,1/80,1/160,1/320,1/640 ou plus}', '{Négatif,1/20,1/40,1/80}', false, 3),
  ('WIDAL', 'BO',    'Paratyphi B (BO)',         'CHOICE',  null,       0, '{Négatif,1/20,1/40,1/80,1/160,1/320,1/640 ou plus}', '{Négatif,1/20,1/40,1/80}', false, 4),
  ('WIDAL', 'AH',    'Paratyphi A (AH)',         'CHOICE',  null,       0, '{Négatif,1/20,1/40,1/80,1/160,1/320,1/640 ou plus}', '{Négatif,1/20,1/40,1/80,1/160}', false, 5),
  ('WIDAL', 'BH',    'Paratyphi B (BH)',         'CHOICE',  null,       0, '{Négatif,1/20,1/40,1/80,1/160,1/320,1/640 ou plus}', '{Négatif,1/20,1/40,1/80,1/160}', false, 6),
  ('BHCG',  'RES',   'Résultat',                 'CHOICE',  null,       0, '{Négatif,Positif}', null, true, 1),
  ('BU',    'PROT',  'Protéines',                'CHOICE',  null,       0, '{Négatif,Traces,+,++,+++}', '{Négatif}', true, 1),
  ('BU',    'GLU',   'Glucose',                  'CHOICE',  null,       0, '{Négatif,Traces,+,++,+++}', '{Négatif}', true, 2),
  ('BU',    'SANG',  'Sang',                     'CHOICE',  null,       0, '{Négatif,Traces,+,++,+++}', '{Négatif}', true, 3),
  ('BU',    'LEU',   'Leucocytes',               'CHOICE',  null,       0, '{Négatif,Traces,+,++,+++}', '{Négatif}', true, 4),
  ('BU',    'NIT',   'Nitrites',                 'CHOICE',  null,       0, '{Négatif,Positif}', '{Négatif}', true, 5),
  ('ECBU',  'LEU',   'Leucocytes',               'NUMERIC', '/mm³',     0, null, null, true, 1),
  ('ECBU',  'HEM',   'Hématies',                 'NUMERIC', '/mm³',     0, null, null, true, 2),
  ('ECBU',  'CULT',  'Culture',                  'CHOICE',  null,       0, '{Stérile,Positive,Contaminée}', '{Stérile}', true, 3),
  ('ECBU',  'GERME', 'Germe identifié',          'TEXT',    null,       0, null, null, false, 4),
  ('ECBU',  'ATB',   'Antibiogramme',            'TEXT',    null,       0, null, null, false, 5);

insert into public.lab_test_parameters (organization_id, lab_test_id, code, name, result_type, unit, decimals,
                                        choices, normal_choices, is_required, display_order)
select t.organization_id, t.id, p.code, p.name, p.result_type, p.unit, p.decimals, p.choices, p.normal, p.required,
       p.display_order
from seed_lab_params p
join public.lab_tests t on t.organization_id = '00000000-0000-4000-8000-000000000001' and t.code = p.test;

create temporary table seed_lab_ranges (test text, param text, sex char(1), age_min int, age_max int,
                                        low numeric, high numeric, critical_low numeric, critical_high numeric)
  on commit drop;
insert into seed_lab_ranges values
  ('NFS', 'HB',    null,    0,   29, 14,   22,   7,    null),
  ('NFS', 'HB',    null,   29, 5479, 11,   14.5, 6,    null),
  ('NFS', 'HB',    'M',  5479, null, 13,   17,   7,    20),
  ('NFS', 'HB',    'F',  5479, null, 12,   16,   7,    20),
  ('NFS', 'HB',    null, 5479, null, 12,   17,   7,    20),
  ('NFS', 'HT',    null,    0,   29, 42,   65,   null, null),
  ('NFS', 'HT',    null,   29, 5479, 33,   43,   null, null),
  ('NFS', 'HT',    'M',  5479, null, 40,   54,   null, null),
  ('NFS', 'HT',    'F',  5479, null, 36,   48,   null, null),
  ('NFS', 'HT',    null, 5479, null, 36,   54,   null, null),
  ('NFS', 'GR',    'M',  5479, null, 4.5,  5.9,  null, null),
  ('NFS', 'GR',    'F',  5479, null, 4.0,  5.2,  null, null),
  ('NFS', 'GR',    null, 5479, null, 4.0,  5.9,  null, null),
  ('NFS', 'VGM',   null,   29, 5479, 70,   90,   null, null),
  ('NFS', 'VGM',   null, 5479, null, 80,   100,  null, null),
  ('NFS', 'TCMH',  null,   29, 5479, 23,   31,   null, null),
  ('NFS', 'TCMH',  null, 5479, null, 27,   32,   null, null),
  ('NFS', 'CCMH',  null,    0, null, 32,   36,   null, null),
  ('NFS', 'GB',    null,    0,   29, 9,    30,   null, null),
  ('NFS', 'GB',    null,   29, 5479, 5,    15,   null, null),
  -- Normes adaptées à la population (neutropénie ethnique bénigne).
  ('NFS', 'GB',    null, 5479, null, 3.5,  10,   1,    30),
  ('NFS', 'NEUT',  null, 5479, null, 35,   75,   null, null),
  ('NFS', 'NEUTA', null, 5479, null, 1.2,  7.0,  0.5,  null),
  ('NFS', 'LYMPH', null, 5479, null, 20,   45,   null, null),
  ('NFS', 'MONO',  null, 5479, null, 2,    10,   null, null),
  ('NFS', 'EOS',   null, 5479, null, 1,    6,    null, null),
  ('NFS', 'BASO',  null, 5479, null, 0,    1,    null, null),
  ('NFS', 'PLQ',   null,    0, null, 150,  400,  20,   1000),
  ('TP',  'TP',    null,    0, null, 70,   null, 20,   null),
  ('TP',  'INR',   null,    0, null, 0.8,  null, null, 5),
  ('VS',  'VS1',   'M',  5479, null, null, 15,   null, null),
  ('VS',  'VS1',   'F',  5479, null, null, 20,   null, null),
  ('VS',  'VS1',   null, 5479, null, null, 20,   null, null),
  ('GLY', 'GLY',   null,    0, null, 0.70, 1.10, 0.40, 4.00),
  ('CREA','CREA',  null,   29, 5479, 2,    7,    null, null),
  ('CREA','CREA',  'M',  5479, null, 7,    13,   null, 50),
  ('CREA','CREA',  'F',  5479, null, 5,    11,   null, 50),
  ('CREA','CREA',  null, 5479, null, 5,    13,   null, 50),
  ('UREE','UREE',  null,   29, 5479, 0.10, 0.40, null, null),
  ('UREE','UREE',  null, 5479, null, 0.15, 0.45, null, 2.00),
  ('TRANS','ASAT', null,   29, 5479, null, 50,   null, null),
  ('TRANS','ASAT', null, 5479, null, null, 40,   null, null),
  ('TRANS','ALAT', null,   29, null, null, 40,   null, null),
  ('CRP', 'CRP',   null,    0, null, null, 6,    null, null),
  ('IONO','NA',    null,    0, null, 135,  145,  120,  160),
  ('IONO','K',     null,    0,   29, 3.7,  5.9,  2.5,  7.0),
  ('IONO','K',     null,   29, null, 3.5,  5.0,  2.5,  6.5),
  ('IONO','CL',    null,    0, null, 98,   107,  null, null),
  ('CHOL','CHOL',  null, 5479, null, null, 2.00, null, null),
  ('TG',  'TG',    null, 5479, null, null, 1.50, null, null),
  ('URIC','URIC',  'M',  5479, null, 35,   70,   null, null),
  ('URIC','URIC',  'F',  5479, null, 25,   60,   null, null),
  ('URIC','URIC',  null, 5479, null, 25,   70,   null, null),
  ('ECBU','LEU',   null,    0, null, null, 10,   null, null),
  ('ECBU','HEM',   null,    0, null, null, 10,   null, null);

insert into public.lab_reference_ranges (organization_id, parameter_id, sex, age_min_days, age_max_days, low, high,
                                         critical_low, critical_high)
select p.organization_id, p.id, r.sex, r.age_min, r.age_max, r.low, r.high, r.critical_low, r.critical_high
from seed_lab_ranges r
join public.lab_tests t on t.organization_id = '00000000-0000-4000-8000-000000000001' and t.code = r.test
join public.lab_test_parameters p on p.lab_test_id = t.id and p.code = r.param;

-- Bornes « impossibles » de DÉMONSTRATION (refus à la saisie, à faire relire par un biologiste).
update public.lab_test_parameters p set plausible_min = b.lo, plausible_max = b.hi
from (values ('NFS', 'HB', 1, 25), ('NFS', 'HT', 5, 80), ('NFS', 'GR', 0.3, 10), ('NFS', 'GB', 0, 500),
             ('NFS', 'PLQ', 0, 3000), ('VS', 'VS1', 0, 200), ('TP', 'TP', 1, 150), ('TP', 'INR', 0.5, 20),
             ('GLY', 'GLY', 0, 20), ('CREA', 'CREA', 1, 500), ('UREE', 'UREE', 0.05, 10),
             ('IONO', 'NA', 90, 200), ('IONO', 'K', 1, 12), ('IONO', 'CL', 60, 150), ('CRP', 'CRP', 0, 600))
     as b (test, code, lo, hi)
join public.lab_tests t on t.code = b.test and t.organization_id = '00000000-0000-4000-8000-000000000001'
where p.lab_test_id = t.id and p.code = b.code;

-- Bandelette urinaire : « Négatif » proposé d'avance (le laborantin vérifie avant d'enregistrer).
update public.lab_test_parameters p set default_choice = 'Négatif'
from public.lab_tests t
where t.id = p.lab_test_id and t.organization_id = '00000000-0000-4000-8000-000000000001' and t.code = 'BU';

update public.lab_tests set method = 'Automate d''hématologie (démo)'
where organization_id = '00000000-0000-4000-8000-000000000001' and code = 'NFS';
update public.lab_tests set interpretation = 'L''INR n''est validé que pour la surveillance des AVK. Cible habituelle sous AVK : INR entre 2 et 3 (sauf avis contraire du prescripteur).'
where organization_id = '00000000-0000-4000-8000-000000000001' and code = 'TP';

-- -----------------------------------------------------------------------------
-- Radiologie : numéro RAD, 25 examens courants (prix FICTIFS) avec leur préparation et un modèle
-- de compte rendu de DÉMONSTRATION (à faire relire par un radiologue avant tout usage réel).
-- « ___ » marque une précision à compléter : la validation est refusée tant qu'il en reste.
-- -----------------------------------------------------------------------------
insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'IMAGING_ORDER', 'RAD');

create temporary table seed_imaging (code text, name text, modality text, side boolean, contrast boolean, price int,
                                     display_order int, preparation text, technique text, findings text,
                                     conclusion text) on commit drop;
insert into seed_imaging values
  ('THORAX',   'Radiographie du thorax', 'XRAY', false, false, 8000, 10, 'Retirer bijoux et vêtements du haut.',
   'Radiographie du thorax de face, debout, en inspiration.',
   E'Parenchyme pulmonaire sans foyer visible.\nPas de pneumothorax visible.\nCuls-de-sac pleuraux libres.\nSilhouette cardiaque de taille normale.\nCadre osseux sans lésion visible.',
   'Radiographie du thorax sans anomalie visible.'),
  ('ASP',      'Radiographie de l''abdomen sans préparation', 'XRAY', false, false, 8000, 20, null,
   'Radiographie de l''abdomen de face, position : ___ (debout ou couché).',
   E'Pas de niveau hydro-aérique.\nPas de pneumopéritoine visible.\nPas de calcification anormale.',
   'Abdomen sans préparation sans anomalie visible.'),
  ('BASSIN',   'Radiographie du bassin', 'XRAY', false, false, 8000, 30, null, 'Radiographie du bassin de face.',
   E'Interlignes articulaires des hanches conservés.\nPas de trait de fracture visible.', 'Bassin sans anomalie visible.'),
  ('RACH_CERV', 'Radiographie du rachis cervical', 'XRAY', false, false, 10000, 40, 'Retirer colliers et boucles d''oreilles.',
   'Rachis cervical de face et de profil.', E'Alignement vertébral conservé.\nPas de trait de fracture ni de tassement visible.\nDisques de hauteur normale.',
   'Rachis cervical sans anomalie visible.'),
  ('RACH_LOMB', 'Radiographie du rachis lombaire', 'XRAY', false, false, 12000, 50, null, 'Rachis lombaire de face et de profil.',
   E'Alignement vertébral conservé.\nPas de trait de fracture ni de tassement visible.\nDisques de hauteur normale.', 'Rachis lombaire sans anomalie visible.'),
  ('CRANE',    'Radiographie du crâne', 'XRAY', false, false, 10000, 60, 'Retirer lunettes, barrettes et prothèses dentaires.',
   'Crâne de face et de profil.', 'Pas de trait de fracture visible.', 'Crâne sans anomalie visible.'),
  ('EPAULE',   'Radiographie de l''épaule', 'XRAY', true, false, 8000, 70, null, 'Épaule de face et de profil.',
   E'Pas de fracture ni de luxation visible.\nPas de calcification.', 'Épaule sans anomalie visible.'),
  ('HUMERUS',  'Radiographie du bras (humérus)', 'XRAY', true, false, 8000, 72, null, 'Humérus de face et de profil.',
   'Pas de trait de fracture visible.', 'Humérus sans anomalie visible.'),
  ('COUDE',    'Radiographie du coude', 'XRAY', true, false, 7000, 80, null, 'Coude de face et de profil.',
   'Pas de fracture ni de luxation visible.', 'Coude sans anomalie visible.'),
  ('AVANT_BRAS', 'Radiographie de l''avant-bras', 'XRAY', true, false, 7000, 85, null, 'Avant-bras de face et de profil.',
   'Pas de trait de fracture visible.', 'Avant-bras sans anomalie visible.'),
  ('MAIN',     'Radiographie du poignet et de la main', 'XRAY', true, false, 7000, 90, 'Retirer bagues et bracelets.',
   'Poignet et main de face et de profil.', 'Pas de trait de fracture visible.', 'Poignet et main sans anomalie visible.'),
  ('FEMUR',    'Radiographie du fémur', 'XRAY', true, false, 8000, 100, null, 'Fémur de face et de profil.',
   'Pas de trait de fracture visible.', 'Fémur sans anomalie visible.'),
  ('GENOU',    'Radiographie du genou', 'XRAY', true, false, 8000, 110, null, 'Genou de face et de profil.',
   E'Interlignes articulaires conservés.\nPas de fracture visible.\nPas d''épanchement visible.', 'Genou sans anomalie visible.'),
  ('JAMBE',    'Radiographie de la jambe (tibia et péroné)', 'XRAY', true, false, 8000, 115, null, 'Jambe de face et de profil.',
   'Pas de trait de fracture visible.', 'Jambe sans anomalie visible.'),
  ('CHEVILLE', 'Radiographie de la cheville et du pied', 'XRAY', true, false, 8000, 120, null,
   'Cheville et pied de face et de profil.', 'Pas de trait de fracture visible.', 'Cheville et pied sans anomalie visible.'),
  ('ECHO_ABDO', 'Échographie abdominale', 'ULTRASOUND', false, false, 15000, 200, 'Ne rien manger pendant les 6 heures avant l''examen ; l''eau est permise.',
   'Échographie de l''abdomen par voie transpariétale.',
   E'Foie de taille et d''échostructure normales.\nVésicule biliaire à paroi fine, sans calcul.\nPancréas et rate sans anomalie.\nReins de taille normale, sans dilatation.\nPas d''épanchement.',
   'Échographie abdominale sans anomalie visible.'),
  ('ECHO_PELV', 'Échographie pelvienne', 'ULTRASOUND', false, false, 15000, 210, 'Boire un litre d''eau une heure avant ; ne pas uriner.',
   'Échographie pelvienne, vessie pleine.',
   E'Utérus de ___ mm, régulier.\nOvaires sans anomalie visible.\nPas d''épanchement.', 'Échographie pelvienne sans anomalie visible.'),
  ('ECHO_OBS', 'Échographie obstétricale', 'ULTRASOUND', false, false, 15000, 220, 'Avant 12 SA : venir la vessie pleine.',
   'Échographie obstétricale.',
   E'Nombre de fœtus : ___.\nActivité cardiaque : ___ battements/min.\nPrésentation : ___.\nBiométrie : BIP ___ mm, PC ___ mm, PA ___ mm, LF ___ mm.\nPlacenta : ___.\nLiquide amniotique : ___.',
   'Grossesse ___ (évolutive, arrêtée ou à recontrôler), ___ SA.'),
  ('ECHO_REN', 'Échographie des reins et de la vessie', 'ULTRASOUND', false, false, 15000, 230, 'Venir la vessie pleine.',
   'Échographie rénale et vésicale.', E'Reins de taille normale, bien différenciés.\nPas de dilatation ni de calcul visible.\nVessie à paroi régulière.',
   'Reins et vessie sans anomalie visible.'),
  ('ECHO_THYR', 'Échographie de la thyroïde', 'ULTRASOUND', false, false, 15000, 240, null, 'Échographie cervicale.',
   E'Lobe droit : ___ mm.\nLobe gauche : ___ mm.\nÉchostructure homogène, sans nodule.', 'Thyroïde sans anomalie visible.'),
  ('ECHO_SEIN', 'Échographie du sein', 'ULTRASOUND', true, false, 15000, 250, null, 'Échographie mammaire et du creux axillaire.',
   E'Pas de masse suspecte visible.\nPas d''adénopathie axillaire.', 'Échographie mammaire sans anomalie suspecte. Classification ACR : ___.'),
  ('MAMMO',    'Mammographie', 'MAMMOGRAPHY', true, false, 25000, 300, 'Ne pas mettre de déodorant, de talc ni de crème.',
   'Mammographie, incidences de face et oblique.', E'Densité mammaire : ___.\nPas de masse ni de foyer de microcalcifications suspect.',
   'Mammographie sans anomalie suspecte. Classification ACR : ___.'),
  ('TDM_CER',  'Scanner cérébral sans injection', 'CT', false, false, 60000, 400, 'Retirer bijoux, lunettes et prothèses dentaires.',
   'Scanner cérébral sans injection.',
   E'Pas de saignement visible.\nPas d''hypodensité visible.\nPas de déviation de la ligne médiane.\nVentricules de taille normale.', 'Scanner cérébral sans anomalie visible (un scanner précoce n''élimine pas un AVC récent).'),
  ('TDM_THOR', 'Scanner thoracique avec injection', 'CT', false, true, 90000, 410, 'À jeun depuis 4 heures. Apporter une créatininémie récente.',
   'Scanner thoracique avec injection de produit de contraste iodé.',
   E'Artères pulmonaires : ___.\nParenchyme pulmonaire sans lésion visible.\nPas d''adénopathie médiastinale.\nPas d''épanchement.', 'Scanner thoracique sans anomalie visible.'),
  ('TDM_ABDO', 'Scanner abdomino-pelvien avec injection', 'CT', false, true, 100000, 420, 'À jeun depuis 4 heures. Apporter une créatininémie récente.',
   'Scanner abdomino-pelvien avec injection de produit de contraste iodé.',
   E'Foie, rate, pancréas et reins sans lésion visible.\nPas d''épanchement.\nPas d''adénopathie.', 'Scanner abdomino-pelvien sans anomalie visible.');

-- Code court de chaque examen dans le catalogue des prix.
create temporary table seed_imaging_codes (exam text, code text) on commit drop;
insert into seed_imaging_codes values
  ('THORAX', 'RX-THO'), ('ASP', 'RX-ABD'), ('BASSIN', 'RX-BAS'), ('RACH_CERV', 'RX-RCE'), ('RACH_LOMB',
  'RX-RLO'), ('CRANE', 'RX-CRA'), ('EPAULE', 'RX-EPA'), ('HUMERUS', 'RX-HUM'), ('COUDE', 'RX-COU'),
  ('AVANT_BRAS', 'RX-AVB'), ('MAIN', 'RX-MAI'), ('FEMUR', 'RX-FEM'), ('GENOU', 'RX-GEN'), ('JAMBE', 'RX-JAM'),
  ('CHEVILLE', 'RX-CHE'), ('ECHO_ABDO', 'EC-ABD'), ('ECHO_PELV', 'EC-PEL'), ('ECHO_OBS', 'EC-OBS'), ('ECHO_REN',
  'EC-REN'), ('ECHO_THYR', 'EC-THY'), ('ECHO_SEIN', 'EC-SEI'), ('MAMMO', 'MG-MAM'), ('TDM_CER', 'SC-CER'),
  ('TDM_THOR', 'SC-THO'), ('TDM_ABDO', 'SC-ABP');
insert into public.service_catalog (organization_id, code, name, category, unit_price)
select '00000000-0000-4000-8000-000000000001', x.code, i.name, 'IMAGING', i.price
from seed_imaging i join seed_imaging_codes x on x.exam = i.code;

insert into public.imaging_exams (organization_id, code, name, modality, requires_side, uses_contrast, preparation,
                                  report_technique, report_findings, report_conclusion, service_catalog_id, display_order)
select c.organization_id, i.code, i.name, i.modality, i.side, i.contrast, i.preparation, i.technique, i.findings,
       i.conclusion, c.id, i.display_order
from seed_imaging i
join seed_imaging_codes x on x.exam = i.code
join public.service_catalog c on c.organization_id = '00000000-0000-4000-8000-000000000001' and c.code = x.code;

-- -----------------------------------------------------------------------------
-- Pharmacie à usage intérieur : numéro REC, pharmacien responsable, fournisseurs et produits de
-- DÉMONSTRATION (fictifs, sans prix de vente : rien ne se vend au patient), et une première
-- livraison. Dates relatives au jour du chargement : un lot périmé (à sortir), un lot qui
-- périme bientôt, un lot en quarantaine, un produit sous son stock minimum, un produit jamais reçu.
-- -----------------------------------------------------------------------------
insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'PHARMACY_RECEIPT', 'REC'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'PHARMACY_REQUEST', 'DMP'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'PHARMACY_HANDOVER', 'BSP'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'PHARMACY_RETURN', 'RET'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'PHARMACY_INVENTORY', 'INV');

insert into public.pharmacy_responsibles (organization_id, facility_id, pharmacist_id, license_number, qualification,
                                          starts_on, designated_by)
values ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101',
        '00000000-0000-4000-8000-000000001015', 'ONPB-DEMO-0001 (fictif)', 'Docteur en pharmacie',
        app.org_today('00000000-0000-4000-8000-000000000001') - 20, '00000000-0000-4000-8000-000000001001');

-- Grossiste agréé par le médecin-chef (1er accord) puis confirmé par la directrice (2nd accord).
insert into public.pharmacy_suppliers (organization_id, name, supplier_type, address, phone, contact_name,
                                       authorization_reference, authorization_expires_on, status,
                                       first_approved_by, first_approved_at, approved_by, approved_at)
values
  ('00000000-0000-4000-8000-000000000001', 'Grossiste Démo (fictif)', 'WHOLESALER', 'Cotonou (adresse fictive)',
   '+229 00 00 00 00', 'M. Représentant Démo', 'AGR-DEMO-2026-01 (fictif)', app.org_today('00000000-0000-4000-8000-000000000001') + 365, 'APPROVED',
   '00000000-0000-4000-8000-000000001013', now() - interval '61 days',
   '00000000-0000-4000-8000-000000001012', now() - interval '60 days'),
  ('00000000-0000-4000-8000-000000000001', 'Centrale Démo (fictive)', 'CENTRAL_PURCHASING', null, null, null,
   null, null, 'PENDING', null, null, null, null);

create temporary table seed_pharmacy (code text, name text, category text, inn text, form text, strength text,
  unit text, medication text, rx boolean, storage text, min_stock int, max_stock int);
insert into seed_pharmacy values
  ('PARA-500',    'Paracétamol 500 mg',                 'MEDICATION', 'paracétamol', 'comprimé', '500 mg', 'comprimé', 'PARA-500', false, null, 500, 5000),
  ('IBU-400',     'Ibuprofène 400 mg',                  'MEDICATION', 'ibuprofène', 'comprimé', '400 mg', 'comprimé', 'IBU-400', false, null, 200, 2000),
  ('ACT-AL',      'Artéméther + luméfantrine 20/120 mg, adulte 24 cp', 'MEDICATION', 'artéméther + luméfantrine', 'comprimé', '20/120 mg', 'plaquette de 24', 'ACT-AL', true, null, 20, 200),
  ('ARTESUN-INJ', 'Artésunate 60 mg injectable',        'MEDICATION', 'artésunate', 'injectable', '60 mg', 'flacon', 'ARTESUN-INJ', true, null, 30, 300),
  ('AMOX-500',    'Amoxicilline 500 mg',                'MEDICATION', 'amoxicilline', 'gélule', '500 mg', 'gélule', 'AMOX-500', true, null, 300, 3000),
  ('CEFTRI-1G',   'Ceftriaxone 1 g injectable',         'MEDICATION', 'ceftriaxone', 'injectable', '1 g', 'flacon', 'CEFTRI-1G', true, null, 40, 400),
  ('GENTA-80',    'Gentamicine 80 mg injectable',       'MEDICATION', 'gentamicine', 'injectable', '80 mg', 'ampoule', 'GENTA-80', true, null, 50, 500),
  ('METRO-500',   'Métronidazole 500 mg',               'MEDICATION', 'métronidazole', 'comprimé', '500 mg', 'comprimé', 'METRO-500', true, null, 200, 2000),
  ('SRO',         'Sels de réhydratation orale',        'MEDICATION', 'sels de réhydratation orale', 'sachet', null, 'sachet', 'SRO', false, null, 100, 1000),
  ('OMEP-20',     'Oméprazole 20 mg',                   'MEDICATION', 'oméprazole', 'gélule', '20 mg', 'gélule', 'OMEP-20', false, null, 200, 2000),
  ('METOC-10',    'Métoclopramide 10 mg',               'MEDICATION', 'métoclopramide', 'comprimé', '10 mg', 'comprimé', 'METOC-10', true, null, 100, 1000),
  ('FER-FOL',     'Fer + acide folique',                'MEDICATION', 'fer + acide folique', 'comprimé', '200/0,4 mg', 'comprimé', 'FER-FOL', false, null, 300, 3000),
  ('OCYTO-5',     'Oxytocine 5 UI injectable',          'MEDICATION', 'oxytocine', 'injectable', '5 UI/ml', 'ampoule', null, true, 'Entre +2 °C et +8 °C (réfrigérateur)', 50, 500),
  ('RL-500',      'Ringer lactate 500 ml',              'MEDICATION', 'ringer lactate', 'soluté', '500 ml', 'flacon', null, true, null, 50, 500),
  ('SG5-500',     'Sérum glucosé 5 % 500 ml',           'MEDICATION', 'glucose', 'soluté', '500 ml', 'flacon', null, true, null, 50, 500),
  ('SERING-5',    'Seringue 5 ml',                      'MEDICAL_DEVICE', null, null, null, 'seringue', null, false, null, 500, 5000),
  ('CATH-22G',    'Cathéter court 22 G',                'MEDICAL_DEVICE', null, null, null, 'cathéter', null, false, null, 100, 1000),
  ('PERF-SET',    'Perfuseur',                          'MEDICAL_DEVICE', null, null, null, 'perfuseur', null, false, null, 100, 1000),
  ('GANTS-EX',    'Gants d''examen',                    'CONSUMABLE', null, null, null, 'paire', null, false, null, 500, 5000),
  ('COMP-10',     'Compresses stériles 10 x 10',        'CONSUMABLE', null, null, null, 'sachet', null, false, null, 200, 2000),
  ('ALCOOL-1L',   'Alcool à 70° 1 litre',               'CONSUMABLE', null, null, null, 'flacon', null, false, 'À l''abri de la chaleur, inflammable', 10, 100),
  ('BANDE-GLY',   'Bandelettes de glycémie',            'REAGENT', null, null, null, 'bandelette', null, false, 'Flacon bien fermé, à l''abri de l''humidité', 100, 1000);

insert into public.pharmacy_products (organization_id, code, name, category, inn, form, strength, dispensing_unit,
                                      medication_id, requires_prescription, storage_conditions, minimum_stock,
                                      maximum_stock)
select '00000000-0000-4000-8000-000000000001', s.code, s.name, s.category, s.inn, s.form, s.strength, s.unit, m.id,
       s.rx, s.storage, s.min_stock, s.max_stock
from seed_pharmacy s
left join public.medications m on m.organization_id = '00000000-0000-4000-8000-000000000001' and m.code = s.medication;

-- Conditionnements d'achat : la réception peut se saisir en boîtes ou en cartons.
update public.pharmacy_products p set purchase_unit = v.purchase_unit, units_per_purchase_unit = v.units
from (values ('PARA-500', 'boîte de 1000', 1000), ('AMOX-500', 'boîte de 100', 100), ('IBU-400', 'boîte de 100', 100),
             ('METRO-500', 'boîte de 100', 100), ('SERING-5', 'carton de 100', 100), ('GANTS-EX', 'boîte de 50', 50),
             ('RL-500', 'carton de 20', 20), ('BANDE-GLY', 'boîte de 50', 50))
  as v (code, purchase_unit, units)
where p.organization_id = '00000000-0000-4000-8000-000000000001' and p.code = v.code;

insert into public.pharmacy_receipts (organization_id, facility_id, supplier_id, invoice_number, delivery_note_number,
                                      received_on, received_by)
select '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', s.id, 'FAC-DEMO-0001',
       'BL-2026-0001', app.org_today('00000000-0000-4000-8000-000000000001') - 30, '00000000-0000-4000-8000-000000001015'
from public.pharmacy_suppliers s where s.name = 'Grossiste Démo (fictif)';

create temporary table seed_pharmacy_lots (code text, lot text, expiry date, qty int, cost int, quarantine boolean);
insert into seed_pharmacy_lots values
  ('PARA-500',    'PARA-L1', app.org_today('00000000-0000-4000-8000-000000000001') + 540, 3000, 10, false),
  ('PARA-500',    'PARA-L2', app.org_today('00000000-0000-4000-8000-000000000001') + 45,   400, 10, false),   -- périme bientôt
  ('IBU-400',     'IBU-L1', app.org_today('00000000-0000-4000-8000-000000000001') + 600, 1000, 20, false),
  ('ACT-AL',      'ACT-L1', app.org_today('00000000-0000-4000-8000-000000000001') + 400,   60, 1500, false),
  ('ARTESUN-INJ', 'ASU-L1', app.org_today('00000000-0000-4000-8000-000000000001') + 365,  100, 900, false),
  ('AMOX-500',    'AMOX-L1', app.org_today('00000000-0000-4000-8000-000000000001') + 500, 1500, 30, false),
  ('CEFTRI-1G',   'CEF-L1', app.org_today('00000000-0000-4000-8000-000000000001') + 420,  120, 700, false),
  ('CEFTRI-1G',   'CEF-L2', app.org_today('00000000-0000-4000-8000-000000000001') + 700,   50, 700, true),    -- en quarantaine (contrôle à réception)
  -- Lot périmé à sortir (cas de démonstration : un pharmacien n'accepterait pas une telle livraison).
  ('GENTA-80',    'GENTA-L1', app.org_today('00000000-0000-4000-8000-000000000001') - 10,    20, 150, false),
  ('GENTA-80',    'GENTA-L2', app.org_today('00000000-0000-4000-8000-000000000001') + 380,  200, 150, false),
  ('METRO-500',   'METRO-L1', app.org_today('00000000-0000-4000-8000-000000000001') + 450, 1000, 15, false),
  ('SRO',         'SRO-L1', app.org_today('00000000-0000-4000-8000-000000000001') + 700,   60, 100, false),   -- sous le minimum (100)
  ('OMEP-20',     'OMEP-L1', app.org_today('00000000-0000-4000-8000-000000000001') + 480,  800, 20, false),
  ('FER-FOL',     'FER-L1', app.org_today('00000000-0000-4000-8000-000000000001') + 520, 1500, 8, false),
  ('OCYTO-5',     'OCY-L1', app.org_today('00000000-0000-4000-8000-000000000001') + 300,  120, 250, false),
  ('RL-500',      'RL-L1', app.org_today('00000000-0000-4000-8000-000000000001') + 600,  150, 450, false),
  ('SG5-500',     'SG5-L1', app.org_today('00000000-0000-4000-8000-000000000001') + 600,  150, 400, false),
  ('SERING-5',    'SER-L1', app.org_today('00000000-0000-4000-8000-000000000001') + 900, 2000, 40, false),
  ('CATH-22G',    'CATH-L1', app.org_today('00000000-0000-4000-8000-000000000001') + 900,  300, 250, false),
  ('PERF-SET',    'PERF-L1', app.org_today('00000000-0000-4000-8000-000000000001') + 900,  300, 200, false),
  ('GANTS-EX',    'GANT-L1', app.org_today('00000000-0000-4000-8000-000000000001') + 800, 2000, 50, false),
  ('COMP-10',     'COMP-L1', app.org_today('00000000-0000-4000-8000-000000000001') + 800,  600, 80, false),
  ('ALCOOL-1L',   'ALC-L1', app.org_today('00000000-0000-4000-8000-000000000001') + 700,   30, 1500, false),
  ('BANDE-GLY',   'GLY-L1', app.org_today('00000000-0000-4000-8000-000000000001') + 250,  300, 120, false);

insert into public.pharmacy_batches (organization_id, facility_id, product_id, batch_number, expiry_date, receipt_id,
                                     supplier_id, status, status_reason, status_changed_at, status_changed_by)
select p.organization_id, r.facility_id, p.id, l.lot, l.expiry, r.id, r.supplier_id,
       case when l.quarantine then 'QUARANTINE' else 'AVAILABLE' end,
       case when l.quarantine then 'Contrôle à réception' end,
       case when l.quarantine then now() - interval '30 days' end,
       case when l.quarantine then r.received_by end
from seed_pharmacy_lots l
join public.pharmacy_products p on p.organization_id = '00000000-0000-4000-8000-000000000001' and p.code = l.code
cross join public.pharmacy_receipts r
where r.delivery_note_number = 'BL-2026-0001';

insert into public.pharmacy_stock_movements (organization_id, facility_id, batch_id, product_id, movement_type, quantity,
                                             unit_cost, receipt_id, performed_by, performed_at)
select b.organization_id, b.facility_id, b.id, b.product_id, 'RECEIPT', l.qty, l.cost, b.receipt_id,
       '00000000-0000-4000-8000-000000001015', now() - interval '30 days'
from seed_pharmacy_lots l
join public.pharmacy_products p on p.organization_id = '00000000-0000-4000-8000-000000000001' and p.code = l.code
join public.pharmacy_batches b on b.product_id = p.id and b.batch_number = l.lot;

-- -----------------------------------------------------------------------------
-- Hospitalisation : numéro HOS, chambres et lits de DÉMONSTRATION (fictifs).
-- -----------------------------------------------------------------------------
insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'ADMISSION', 'HOS');

with r as (
  insert into public.rooms (organization_id, facility_id, service_id, code, name, room_type, floor)
  select '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', s.id, v.code, v.name, v.room_type, v.floor
  from (values
    ('HMED',  'MED-1',  'Médecine, salle commune',    'WARD',    'Rez-de-chaussée'),
    ('HMED',  'MED-2',  'Médecine, chambre double',   'DOUBLE',  'Rez-de-chaussée'),
    ('HMED',  'MED-3',  'Médecine, chambre individuelle', 'PRIVATE', 'Rez-de-chaussée'),
    ('HCHIR', 'CHIR-1', 'Chirurgie, salle commune',   'WARD',    '1er étage'),
    ('HCHIR', 'CHIR-2', 'Chirurgie, chambre individuelle', 'PRIVATE', '1er étage'),
    ('MATER', 'MAT-1',  'Maternité, salle commune',   'WARD',    '1er étage'),
    ('MATER', 'MAT-2',  'Maternité, chambre VIP',     'VIP',     '1er étage')
  ) as v (service_code, code, name, room_type, floor)
  join public.services s on s.facility_id = '00000000-0000-4000-8000-000000000101' and s.code = v.service_code
  returning id, organization_id, facility_id, code, room_type
)
insert into public.beds (organization_id, facility_id, room_id, code)
select r.organization_id, r.facility_id, r.id, r.code || '-' || chr(64 + n)
from r cross join lateral generate_series(1, case r.room_type when 'WARD' then 4 when 'DOUBLE' then 2 else 1 end) n;

-- -----------------------------------------------------------------------------
-- Prix des nuits d'hospitalisation (FICTIFS), par catégorie de chambre.
-- -----------------------------------------------------------------------------
insert into public.service_catalog (organization_id, code, name, category, unit_price, insured_price) values
  ('00000000-0000-4000-8000-000000000001', 'HO-COL', 'Nuit en salle commune',          'HOSPITALIZATION',  5000,  6000),
  ('00000000-0000-4000-8000-000000000001', 'HO-DBL',  'Nuit en chambre à deux lits',    'HOSPITALIZATION', 10000, 12000),
  ('00000000-0000-4000-8000-000000000001', 'HO-IND',   'Nuit en chambre individuelle',   'HOSPITALIZATION', 20000, 22000),
  ('00000000-0000-4000-8000-000000000001', 'HO-VIP',     'Nuit en chambre VIP',            'HOSPITALIZATION', 40000, 45000),
  ('00000000-0000-4000-8000-000000000001', 'HO-SI',      'Nuit en soins intensifs',        'HOSPITALIZATION', 50000, 55000);
insert into public.room_night_rates (organization_id, room_type, service_catalog_id)
select '00000000-0000-4000-8000-000000000001', v.room_type, c.id
from (values ('WARD', 'HO-COL'), ('DOUBLE', 'HO-DBL'), ('PRIVATE', 'HO-IND'), ('VIP', 'HO-VIP'),
             ('INTENSIVE_CARE', 'HO-SI')) as v (room_type, code)
join public.service_catalog c on c.organization_id = '00000000-0000-4000-8000-000000000001' and c.code = v.code;

-- Prix des soins infirmiers pendant une hospitalisation (FICTIFS), par type de soin.
insert into public.service_catalog (organization_id, code, name, category, unit_price, insured_price) values
  ('00000000-0000-4000-8000-000000000001', 'SI-MED',   'Administration d''un médicament', 'NURSING',  500,  600),
  ('00000000-0000-4000-8000-000000000001', 'PE-POS',  'Perfusion',                       'NURSING', 1500, 1800),
  ('00000000-0000-4000-8000-000000000001', 'SI-SURV',  'Surveillance infirmière',         'NURSING',  300,  400),
  ('00000000-0000-4000-8000-000000000001', 'SI-HYG',   'Soin d''hygiène',                 'NURSING',  500,  600),
  ('00000000-0000-4000-8000-000000000001', 'SI-AUT', 'Autre soin infirmier',            'NURSING',  500,  600);
insert into public.care_rates (organization_id, care_type, service_catalog_id)
select '00000000-0000-4000-8000-000000000001', v.care_type, c.id
from (values ('MEDICATION', 'SI-MED'), ('INFUSION', 'PE-POS'), ('DRESSING', 'PA-SIM'), ('MONITORING', 'SI-SURV'),
             ('HYGIENE', 'SI-HYG'), ('OTHER', 'SI-AUT')) as v (care_type, code)
join public.service_catalog c on c.organization_id = '00000000-0000-4000-8000-000000000001' and c.code = v.code;

-- -----------------------------------------------------------------------------
-- Urgences : numéro URG et échelle de Manchester (cinq niveaux et délais).
-- -----------------------------------------------------------------------------
insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'EMERGENCY', 'URG');
insert into public.emergency_triage_levels (organization_id, level, name, max_wait_minutes, description) values
  ('00000000-0000-4000-8000-000000000001', 1, 'Immédiat',       0, 'Rouge : la vie est menacée maintenant'),
  ('00000000-0000-4000-8000-000000000001', 2, 'Très urgent',   10, 'Orange : risque d''aggravation rapide'),
  ('00000000-0000-4000-8000-000000000001', 3, 'Urgent',        60, 'Jaune : examens ou soins nécessaires, état stable'),
  ('00000000-0000-4000-8000-000000000001', 4, 'Standard',     120, 'Vert : soin simple, sans risque immédiat'),
  ('00000000-0000-4000-8000-000000000001', 5, 'Non urgent',   240, 'Bleu : relève de la consultation ordinaire');
-- Signes de gravité de DÉMONSTRATION, à valider par le médecin-chef.
insert into public.emergency_triage_signs (organization_id, level, category, name)
select '00000000-0000-4000-8000-000000000001', v.level, v.category, v.name
from (values
  (1, 'VITAL',     'Arrêt cardiaque ou respiratoire'),
  (1, 'VITAL',     'Voies respiratoires bouchées ou menacées'),
  (1, 'VITAL',     'Détresse respiratoire, lèvres bleues'),
  (1, 'VITAL',     'Choc : extrémités froides, pouls faible et rapide'),
  (1, 'VITAL',     'Hémorragie massive non contrôlée'),
  (1, 'VITAL',     'Convulsions en cours'),
  (1, 'VITAL',     'Glycémie très basse (moins de 0,54 g/L)'),
  (2, 'MEDICAL',   'Douleur thoracique'),
  (2, 'MEDICAL',   'Difficulté à respirer'),
  (2, 'MEDICAL',   'Paralysie ou trouble de la parole récent'),
  (2, 'MEDICAL',   'Confusion ou agitation récente'),
  (2, 'MEDICAL',   'Vomissement ou crachat de sang'),
  (2, 'MEDICAL',   'Intoxication ou surdose'),
  (2, 'MEDICAL',   'Violence ou risque suicidaire'),
  (3, 'MEDICAL',   'Vomissements ou diarrhée persistants'),
  (3, 'MEDICAL',   'Malaise avec perte de connaissance, réveillé'),
  (3, 'MEDICAL',   'Ne peut plus uriner'),
  (1, 'TRAUMA',    'Brûlure du visage ou des voies respiratoires'),
  (2, 'TRAUMA',    'Accident violent (route, chute de hauteur, arme)'),
  (2, 'TRAUMA',    'Fracture ouverte ou membre menacé'),
  (2, 'TRAUMA',    'Brûlure étendue, électrique ou chimique'),
  (2, 'TRAUMA',    'Blessure de l''œil'),
  (3, 'TRAUMA',    'Saignement contrôlé par compression'),
  (3, 'TRAUMA',    'Fracture fermée ou déformation d''un membre'),
  (3, 'TRAUMA',    'Autre brûlure'),
  (4, 'TRAUMA',    'Plaie simple ou entorse'),
  (1, 'CHILD',     'Enfant très abattu avec yeux enfoncés ou pli cutané'),
  (2, 'CHILD',     'Enfant somnolent ou pleurs inconsolables'),
  (3, 'CHILD',     'Enfant qui ne boit plus ou vomit tout'),
  (3, 'CHILD',     'Malnutrition sévère : maigreur visible ou œdèmes'),
  (1, 'PREGNANCY', 'Grossesse : convulsions ou saignement abondant'),
  (2, 'PREGNANCY', 'Grossesse : douleur du ventre, saignement ou traumatisme'),
  (2, 'PREGNANCY', 'Grossesse : fort mal de tête ou troubles de la vue'),
  (2, 'PREGNANCY', 'Travail en cours'),
  (1, 'LOCAL',     'Fièvre avec coma ou convulsions (paludisme grave, méningite)'),
  (2, 'LOCAL',     'Fièvre avec grande faiblesse, pâleur sévère ou jaunisse'),
  (2, 'LOCAL',     'Fièvre avec raideur de la nuque'),
  (1, 'LOCAL',     'Morsure de serpent'),
  (2, 'LOCAL',     'Crise drépanocytaire'),
  (2, 'LOCAL',     'Diarrhée très abondante avec déshydratation (choléra possible)'),
  (2, 'LOCAL',     'Suspicion de tétanos ou de rage'),
  (2, 'LOCAL',     'Fièvre avec saignements (fièvre hémorragique possible : isoler)')
) as v (level, category, name);
insert into public.emergency_rates (organization_id, service_catalog_id)
select '00000000-0000-4000-8000-000000000001', c.id from public.service_catalog c
where c.organization_id = '00000000-0000-4000-8000-000000000001' and c.code = 'CO-URG';

-- -----------------------------------------------------------------------------
-- Rendez-vous : numéro RDV et horaires de démonstration.
-- -----------------------------------------------------------------------------
insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'APPOINTMENT', 'RDV');
insert into public.practitioner_agendas (organization_id, facility_id, practitioner_id, service_id, slot_minutes)
select '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', pr.id, s.id, v.slot
from (values
  ('medecin',     'CONS',  20),
  ('medecinchef', 'CONS',  30),
  ('chirurgien',  'CONS',  30),
  ('gynecologue', 'MATER', 30),
  ('sagefemme',   'MATER', 30)
) as v (username, service_code, slot)
join public.profiles pr on pr.username = v.username
join public.services s on s.facility_id = '00000000-0000-4000-8000-000000000101' and s.code = v.service_code;
insert into public.practitioner_hours (organization_id, facility_id, agenda_id, weekday, start_time, end_time)
select g.organization_id, g.facility_id, g.id, d.weekday, v.start_time::time, v.end_time::time
from (values
  ('medecin',     1, 5, '08:00', '12:00'),
  ('medecin',     1, 5, '15:00', '18:00'),
  ('medecinchef', 2, 2, '09:00', '12:00'),
  ('medecinchef', 4, 4, '09:00', '12:00'),
  ('chirurgien',  1, 1, '15:00', '18:00'),
  ('chirurgien',  3, 3, '15:00', '18:00'),
  ('gynecologue', 1, 5, '09:00', '13:00'),
  ('sagefemme',   1, 6, '08:00', '13:00')
) as v (username, first_day, last_day, start_time, end_time)
join public.profiles pr on pr.username = v.username
join public.practitioner_agendas g on g.practitioner_id = pr.id
cross join lateral generate_series(v.first_day, v.last_day) as d (weekday);

-- -----------------------------------------------------------------------------
-- Achats, trésorerie et immobilisations : numéros DA, BC, BR, FF, PF, RA, VF, IMM, SIM et IPH, et deux fournisseurs FICTIFS hors produits de santé.
-- -----------------------------------------------------------------------------
insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'PURCHASE_REQUEST', 'DA'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'PURCHASE_ORDER',   'BC'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'PURCHASE_RECEIPT', 'BR'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'SUPPLIER_INVOICE', 'FF'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'SUPPLIER_PAYMENT', 'PF'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'INSURER_SETTLEMENT', 'RA'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'FUNDS_TRANSFER', 'VF'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'ASSET', 'IMM'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'ASSET_DISPOSAL', 'SIM'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'ASSET_INVENTORY', 'IPH');

insert into public.pharmacy_suppliers (organization_id, name, supplier_type, address, phone, status, approved_by, approved_at,
                                       supplies_health_products, payment_days)
values
  ('00000000-0000-4000-8000-000000000001', 'Papeterie Démo (fictive)', 'OTHER', 'Cotonou (adresse fictive)', '+229 00 00 00 01',
   'APPROVED', '00000000-0000-4000-8000-000000001020', now(), false, 30),
  ('00000000-0000-4000-8000-000000000001', 'Équipement Démo (fictif)', 'OTHER', 'Cotonou (adresse fictive)', '+229 00 00 00 02',
   'APPROVED', '00000000-0000-4000-8000-000000001020', now(), false, null);

-- -----------------------------------------------------------------------------
-- Comptabilité : démarrée au 1er janvier de cette année, plan SYSCOHADA de départ.
-- -----------------------------------------------------------------------------
select app.install_accounting('00000000-0000-4000-8000-000000000001');
insert into public.accounting_settings (organization_id, start_date)
values ('00000000-0000-4000-8000-000000000001', date_trunc('year', current_date)::date);
select app.create_fiscal_year('00000000-0000-4000-8000-000000000001', date_trunc('year', current_date)::date);

-- -----------------------------------------------------------------------------
-- Personnel FICTIF : un dossier par compte de démonstration, et deux agents sans compte. Salaires inventés.
-- -----------------------------------------------------------------------------
insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'EMPLOYEE', 'MAT'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'EMPLOYMENT_CONTRACT', 'CTR'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'PAYSLIP', 'BUL'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'STAFF_PAYMENT', 'PP');
select app.install_hr('00000000-0000-4000-8000-000000000001');
select app.install_schedule('00000000-0000-4000-8000-000000000001');
select app.install_leave('00000000-0000-4000-8000-000000000001');
select app.install_payroll('00000000-0000-4000-8000-000000000001');

create temporary table demo_staff (n int, account int, last_name text, first_name text, sex text, position_name text, service_code text, manager int, birth_year int, hired_years int, salary bigint);
insert into demo_staff values
  (1, 12, 'Ahouandjinou', 'Clarisse',  'F', 'Directeur', null, null, 1972, 9, 900000),
  (2, 9,  'Finances',     'Paul',      'M', 'Directeur financier', 'CAISSE', 1, 1978, 7, 700000),
  (3, 21, 'Personnel',    'Solange',   'F', 'Responsable des ressources humaines', null, 1, 1984, 4, 420000),
  (4, 13, 'Kpadonou',     'Bernard',   'M', 'Médecin généraliste', 'CONS', 1, 1970, 9, 800000),
  (5, 1,  'Système',      'Achille',   'M', 'Informaticien', null, 1, 1990, 3, 300000),
  (6, 2,  'Accueil',      'Awa',       'F', 'Agent d''accueil', 'ACC', 3, 1996, 2, 90000),
  (7, 3,  'Aide-soignant','Koffi',     'M', 'Aide-soignant', 'CONST', 16, 1993, 5, 95000),
  (8, 4,  'Caisse',       'Bella',     'F', 'Caissier', 'CAISSE', 2, 1994, 3, 110000),
  (9, 5,  'Mensah',       'Didier',    'M', 'Médecin généraliste', 'CONS', 4, 1982, 6, 600000),
  (10, 6, 'Adjovi',       'Serge',     'M', 'Chirurgien', 'BLOC', 4, 1975, 8, 950000),
  (11, 7, 'Houngbo',      'Irène',     'F', 'Anesthésiste', 'BLOC', 4, 1980, 5, 850000),
  (12, 8, 'Sage-femme',   'Rita',      'F', 'Sage-femme', 'MATER', 13, 1988, 6, 230000),
  (13, 10, 'Dossou',      'Léon',      'M', 'Médecin spécialiste', 'MATER', 4, 1976, 4, 850000),
  (14, 11, 'Comptable',   'Marc',      'M', 'Comptable', 'CAISSE', 2, 1987, 5, 250000),
  (15, 14, 'Laboratoire', 'Inès',      'F', 'Technicien de laboratoire', null, 4, 1991, 4, 200000),
  (16, 16, 'Infirmière',  'Estelle',   'F', 'Infirmier', 'HMED', 4, 1986, 7, 210000),
  (17, 15, 'Agossou',     'Brice',     'M', 'Pharmacien', null, 1, 1983, 3, 500000),
  (18, 17, 'Bio',         'Moussa',    'M', 'Médecin généraliste', 'URG', 4, 1985, 2, 620000),
  (19, 18, 'Zinsou',      'Aurélie',   'F', 'Médecin spécialiste', null, 4, 1979, 3, 40000),
  (20, 19, 'Manipulateur','Luc',       'M', 'Manipulateur en radiologie', null, 19, 1992, 2, 190000),
  (21, 20, 'Achats',      'Nadège',    'F', 'Acheteur', 'CAISSE', 2, 1989, 2, 240000),
  (22, null, 'Tossou',    'Prosper',   'M', 'Gardien', null, 3, 1981, 6, 65000),
  (23, null, 'Hounsa',    'Victoire',  'F', 'Agent d''entretien', null, 3, 1990, 1, 60000);
do $$
declare
  d      record;
  v_hire date;
  v_id   uuid;
  v_c    uuid;
begin
  for d in select * from demo_staff order by n loop
    v_hire := (date_trunc('year', current_date) - make_interval(years => d.hired_years))::date;
    insert into public.employees (organization_id, facility_id, employee_number, last_name, first_name, sex, birth_date, nationality, work_phone, position_id, service_id, profile_id, hire_date)
    select '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', null, d.last_name, d.first_name, d.sex, make_date(d.birth_year, 1 + d.n % 12, 1 + d.n),
           'Béninoise', '+229 00 00 01 ' || lpad(d.n::text, 2, '0'), p.id,
           (select s.id from public.services s where s.facility_id = '00000000-0000-4000-8000-000000000101' and s.code = d.service_code),
           (select x.id from public.profiles x where x.id = ('00000000-0000-4000-8000-0000000' || lpad((1000 + d.account)::text, 5, '0'))::uuid), v_hire
    from public.positions p where p.organization_id = '00000000-0000-4000-8000-000000000001' and p.name = d.position_name
    returning id into v_id;
    insert into public.employment_contracts (organization_id, facility_id, employee_id, contract_number, contract_type, pay_profile, start_date, status)
    values ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', v_id, null, case d.n when 19 then 'SESSIONAL' else 'PERMANENT' end,
            case d.n when 19 then 'PROVIDER' else 'EMPLOYEE' end, v_hire, 'ACTIVE') returning id into v_c;
    insert into public.contract_terms (organization_id, facility_id, contract_id, term_number, effective_date, base_salary, weekly_hours, status)
    values ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', v_c, 1, v_hire, d.salary, case when d.n <> 19 then 40 end, 'ACTIVE');
  end loop;
  update public.employees e set manager_id = m.id
  from demo_staff a join demo_staff b on b.n = a.manager join public.employees m on m.last_name = b.last_name and m.first_name = b.first_name
  where e.last_name = a.last_name and e.first_name = a.first_name;
  insert into public.employee_history (organization_id, facility_id, employee_id, event, event_date, position_id, service_id, manager_id)
  select e.organization_id, e.facility_id, e.id, 'HIRED', e.hire_date, e.position_id, e.service_id, e.manager_id from public.employees e;
  insert into public.employee_history (organization_id, facility_id, employee_id, event, event_date, profile_id)
  select e.organization_id, e.facility_id, e.id, 'ACCOUNT_LINKED', current_date, e.profile_id from public.employees e where e.profile_id is not null;
  -- La radiologue vient à la vacation et présente ses factures.
  update public.employees e set pay_profile = 'PROVIDER' where e.last_name = 'Zinsou';
  -- Numéros inventés ; quelques dossiers restent incomplets, pour montrer l'écran « À faire ».
  update public.employees e set cnss_number = 'DEMO-' || a.n from demo_staff a where e.last_name = a.last_name and e.first_name = a.first_name and a.n <= 21 and a.n <> 19;
  insert into public.employee_qualifications (organization_id, facility_id, employee_id, kind, title, reference)
  select e.organization_id, e.facility_id, e.id, 'LICENSE', 'Inscription à l''ordre (démonstration)', 'DEMO-' || a.n
  from demo_staff a join public.employees e on e.last_name = a.last_name and e.first_name = a.first_name join public.positions p on p.id = e.position_id
  where p.requires_license and a.n not in (13, 19);
end;
$$;
drop table demo_staff;

-- Planning de cette semaine et de la suivante, sauf le week-end pour les bureaux ; pas de pointage : chacun essaie le sien.
insert into public.shifts (organization_id, facility_id, employee_id, shift_type_id, work_date, starts_at, ends_at, break_minutes)
select e.organization_id, e.facility_id, e.id, t.id, d.day, lower(app.shift_window(t, d.day)), upper(app.shift_window(t, d.day)), t.break_minutes
from public.employees e
join public.positions p on p.id = e.position_id
cross join lateral (select (date_trunc('week', current_date)::date + n) as day, n from generate_series(0, 13) n) d
join public.shift_types t on t.organization_id = e.organization_id
  and t.code = case when p.name in ('Infirmier', 'Aide-soignant', 'Sage-femme') then (array['M', 'M', 'S', 'S', null, 'M', null])[1 + d.n % 7]
                    when p.name = 'Gardien' then case when d.n % 2 = 0 then 'N' end
                    when e.pay_profile = 'PROVIDER' then case when d.n % 7 in (1, 3) then 'J' end
                    when d.n % 7 < 5 then 'J' end
where e.organization_id = '00000000-0000-4000-8000-000000000001';

-- -----------------------------------------------------------------------------
-- Résumé médical de démonstration : une patiente renseignée ; les autres dossiers restent « non renseignés ».
-- -----------------------------------------------------------------------------
insert into public.patient_allergies (organization_id, patient_id, substance, atc_code, category, reaction, severity, recorded_by)
select p.organization_id, p.id, 'Pénicilline', 'J01C', 'MEDICATION', 'Urticaire géante, gonflement du visage', 'SEVERE', '00000000-0000-4000-8000-000000001005'
from public.patients p where p.last_name = 'ADJOVI' and p.first_name = 'Félicité';
insert into public.patient_history_items (organization_id, patient_id, category, label, diagnosis_id, onset_year, recorded_by)
select p.organization_id, p.id, v.category, coalesce(d.name, v.label), d.id, v.onset_year, '00000000-0000-4000-8000-000000001005'
from (values ('MEDICAL', null, 'I10', 2012), ('MEDICAL', null, 'E11.9', 2018), ('SURGICAL', 'Césarienne', null, 1984)) as v (category, label, code, onset_year)
join public.patients p on p.last_name = 'ADJOVI' and p.first_name = 'Félicité'
left join public.diagnoses d on d.organization_id = p.organization_id and d.code = v.code;
insert into public.patient_treatments (organization_id, patient_id, medication_id, posology, reason, started_on, recorded_by)
select p.organization_id, p.id, m.id, v.posology, v.reason, v.started_on, '00000000-0000-4000-8000-000000001005'
from (values ('AMLO-5', '1 comprimé le matin', 'Hypertension', date '2012-05-01'), ('METF-500', '1 comprimé matin et soir, pendant le repas', 'Diabète', date '2018-09-01')) as v (code, posology, reason, started_on)
join public.patients p on p.last_name = 'ADJOVI' and p.first_name = 'Félicité'
join public.medications m on m.organization_id = p.organization_id and m.code = v.code;


-- -----------------------------------------------------------------------------
-- Types de venue (liste de l'accueil), l'acte que chacun facture et qui le reçoit. Liste et prix
-- PROVISOIRES et FICTIFS, en attendant la liste des prestations de Richo. Pas de pédiatre dans la
-- démo : les généralistes reçoivent les enfants.
-- -----------------------------------------------------------------------------
insert into public.service_catalog (organization_id, code, name, category, unit_price, insured_price) values
  ('00000000-0000-4000-8000-000000000001', 'CO-PED',  'Consultation pédiatrique',   'CONSULTATION', 7000,  8000),
  ('00000000-0000-4000-8000-000000000001', 'CO-GYN',  'Consultation gynécologique', 'CONSULTATION', 10000, 12000),
  ('00000000-0000-4000-8000-000000000001', 'CO-CHIR', 'Consultation de chirurgie',  'CONSULTATION', 10000, 12000);
insert into public.visit_types (organization_id, name, kind, service_catalog_id, display_order)
select '00000000-0000-4000-8000-000000000001', v.name, v.kind, c.id, v.display_order
from (values
  ('Consultation générale',      'CONSULTATION', 'CO-GEN',  10),
  ('Consultation pédiatrique',   'CONSULTATION', 'CO-PED',  20),
  ('Consultation gynécologique', 'CONSULTATION', 'CO-GYN',  30),
  ('Consultation prénatale',     'ANTENATAL',    'CO-PNT',       40),
  ('Consultation de chirurgie',  'CONSULTATION', 'CO-CHIR', 50),
  ('Consultation de contrôle',   'FOLLOW_UP',    'CO-CTL',  60)
) as v (name, kind, code, display_order)
join public.service_catalog c on c.organization_id = '00000000-0000-4000-8000-000000000001' and c.code = v.code;
insert into public.visit_type_receivers (organization_id, visit_type_id, role_id)
select t.organization_id, t.id, r.id
from (values
  ('Consultation générale',      array['MEDECIN_GENERALISTE', 'URGENTISTE']),
  ('Consultation pédiatrique',   array['MEDECIN_GENERALISTE']),
  ('Consultation gynécologique', array['GYNECOLOGUE']),
  ('Consultation prénatale',     array['SAGE_FEMME', 'GYNECOLOGUE']),
  ('Consultation de chirurgie',  array['CHIRURGIEN']),
  ('Consultation de contrôle',   array['MEDECIN_GENERALISTE', 'URGENTISTE', 'CHIRURGIEN', 'GYNECOLOGUE', 'SAGE_FEMME'])
) as v (name, roles)
join public.visit_types t on t.organization_id = '00000000-0000-4000-8000-000000000001' and t.name = v.name
join public.roles r on r.code = any (v.roles);

-- -----------------------------------------------------------------------------
-- Catalogue par catégorie et par famille : famille des actes de démonstration, puis toutes les
-- prestations par défaut qui manquent, SANS prix (« prix à fixer »).
-- -----------------------------------------------------------------------------
update public.service_catalog c set family_code = d.family_code
from app.default_services d where d.code = c.code;
update public.service_catalog c set family_code = v.family_code
from (values
  ('CO-URG', '02-02'), ('CO-CHIR', '01-22'), ('IN-INJ', '09-02'), ('SI-SURV', '09-10'), ('SI-HYG', '09-09'),
  ('SI-AUT', '09-10'), ('HO-DBL', '03-08'), ('HO-VIP', '03-08'), ('CH-LAP', '04-02'), ('CH-HYD', '04-07'),
  ('CH-CUR', '04-03'), ('CH-PAR', '04-06'), ('AC-VB2', '05-03'), ('AC-VB3', '05-03'), ('AC-VBA2', '05-03'),
  ('AC-VBA3', '05-03'), ('AC-CES2', '05-03'), ('AC-CES3', '05-03'), ('LB-TP', '06-01'), ('LB-EHB', '06-01'),
  ('LB-EMMEL', '06-01'), ('LB-TDR', '06-06'), ('LB-TRANS', '06-02'), ('LB-WIDAL', '06-04'), ('LB-BHCG',
  '06-08'), ('RX-RCE', '07-01'), ('RX-RLO', '07-01'), ('RX-EPA', '07-01'), ('RX-HUM', '07-01'), ('RX-COU',
  '07-01'), ('RX-AVB', '07-01'), ('RX-MAI', '07-01'), ('RX-FEM', '07-01'), ('RX-GEN', '07-01'), ('RX-JAM',
  '07-01'), ('RX-CHE', '07-01'), ('EC-OBS', '07-03'), ('MG-MAM', '07-07'), ('SC-ABP', '07-05')
) as v (code, family_code)
where v.code = c.code;
select app.load_default_catalog('00000000-0000-4000-8000-000000000001');

-- -----------------------------------------------------------------------------
-- Magasin de la clinique : numéros, fournitures de DÉMONSTRATION et stock de départ. Un article est à
-- son seuil critique (toner), un autre est en rupture (ampoules). Les produits médicaux du magasin sont
-- ceux de la pharmacie (repris par déclencheur) ; quelques-uns ont un seuil.
-- -----------------------------------------------------------------------------
insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'STORE_RECEIPT', 'BEM'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'STORE_REQUEST', 'DMG'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'STORE_HANDOVER', 'BSM');

-- Emplacements : un magasin, une zone par famille, des rayonnages ; le code imprimé est celui que SIGAP assemble.
insert into public.store_locations (id, organization_id, facility_id, parent_id, level, code, full_code, name, created_by)
select ('00000000-0000-4000-8000-0000000015' || v.n)::uuid, '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101',
       ('00000000-0000-4000-8000-0000000015' || v.parent)::uuid, v.level, v.code, v.full_code, v.name, '00000000-0000-4000-8000-000000001022'
from (values
  ('01', null, 1, 'MAG01', 'MAG01',            'Magasin principal'),
  ('02', '01', 2, 'ZFOU',  'MAG01-ZFOU',       'Fournitures'),
  ('03', '01', 2, 'ZMED',  'MAG01-ZMED',       'Réserve médicale'),
  ('04', '02', 3, 'R001',  'MAG01-ZFOU-R001',  'Bureau'),
  ('05', '02', 3, 'R002',  'MAG01-ZFOU-R002',  'Entretien'),
  ('06', '02', 3, 'R003',  'MAG01-ZFOU-R003',  'Linge et petit matériel'),
  ('07', '04', 4, 'E01',   'MAG01-ZFOU-R001-E01', 'Papier et registres'),
  ('08', '04', 4, 'E02',   'MAG01-ZFOU-R001-E02', 'Stylos et consommables informatiques'),
  ('09', '03', 3, 'R001',  'MAG01-ZMED-R001',  'Perfusions et seringues')) as v (n, parent, level, code, full_code, name);

create temporary table seed_store (n int, name text, category text, unit text, pack text, per_pack int, critical int, maximum int, place text, qty int, cost int);
insert into seed_store values
  (1, 'Papier A4, ramette de 500 feuilles', 'BUR',      'ramette', 'carton', 5,  20, 100, '07', 45, 3000),
  (2, 'Stylo à bille bleu',                 'BUR',      'pièce',   'boîte',  50, 50, 500, '08', 180, 100),
  (3, 'Registre 200 pages',                 'BUR',      'pièce',   null,     1,  10, 60,  '07', 24, 2500),
  (4, 'Eau de Javel, bidon de 5 litres',    'ENT',    'bidon',   'carton', 4,  10, 60,  '05', 32, 3500),
  (5, 'Savon liquide, bidon de 5 litres',   'ENT',    'bidon',   'carton', 4,  8,  40,  '05', 18, 4500),
  (6, 'Sac poubelle 100 litres',            'ENT',    'pièce',   'rouleau', 10, 100, 1000, '05', 420, 75),
  (7, 'Toner noir pour imprimante',         'INF',          'pièce',   null,     1,  4,  15,  '08', 3, 38000),
  (8, 'Drap de lit une place',              'LIN',       'pièce',   null,     1,  20, 120, '06', 64, 5500),
  (9, 'Ampoule LED 12 W',                   'MAT', 'pièce',   null,     1,  15, 80,  '06', 0, 1500);
insert into public.store_items (organization_id, kind, category_id, name, unit_label, purchase_unit, units_per_purchase_unit, created_by)
select c.organization_id, 'GENERAL', c.id, s.name, s.unit, s.pack, s.per_pack, '00000000-0000-4000-8000-000000001022'
from seed_store s join public.store_categories c on c.code = s.category and c.organization_id = '00000000-0000-4000-8000-000000000001' order by s.n;
insert into public.store_item_rules (organization_id, facility_id, item_id, critical_level, maximum_level, created_by)
select i.organization_id, '00000000-0000-4000-8000-000000000101', i.id, coalesce(s.critical, v.critical), coalesce(s.maximum, v.maximum), '00000000-0000-4000-8000-000000001022'
from public.store_items i left join seed_store s on s.name = i.name and i.kind = 'GENERAL' left join public.pharmacy_products p on p.id = i.product_id
left join (values ('SERING-5', 1000, 10000), ('PERF-SET', 200, 2000), ('RL-500', 100, 1000)) as v (code, critical, maximum) on v.code = p.code
where coalesce(s.critical, v.critical) is not null;
insert into public.store_item_locations (organization_id, facility_id, item_id, location_id, is_primary, created_by)
select i.organization_id, '00000000-0000-4000-8000-000000000101', i.id, ('00000000-0000-4000-8000-0000000015' || coalesce(s.place, '09'))::uuid, true,
       '00000000-0000-4000-8000-000000001022'
from public.store_items i left join seed_store s on s.name = i.name left join public.pharmacy_products p on p.id = i.product_id
where s.name is not null or p.code in ('SERING-5', 'PERF-SET', 'RL-500');

with r as (
  insert into public.store_receipts (organization_id, facility_id, kind, received_on, notes, received_by, created_by)
  values ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'OPENING',
          app.org_today('00000000-0000-4000-8000-000000000001') - 10, 'Stock présent au démarrage du magasin',
          '00000000-0000-4000-8000-000000001022', '00000000-0000-4000-8000-000000001022')
  returning id, organization_id, facility_id, received_on, received_by
), l as (
  insert into public.store_lots (organization_id, facility_id, receipt_id, line_no, item_id, unit_cost, created_by)
  select r.organization_id, r.facility_id, r.id, s.n, i.id, s.cost, r.received_by
  from r cross join seed_store s join public.store_items i on i.name = s.name and i.kind = 'GENERAL' where s.qty > 0
  returning id, organization_id, facility_id, item_id, unit_cost, line_no
)
select * into temporary table seed_store_lots from l;
insert into public.store_movements (organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost, location_id, occurred_on, performed_by, created_by)
-- Les draps ne sont pas encore rangés.
select l.organization_id, l.facility_id, l.id, l.item_id, 'RECEIPT', s.qty, l.unit_cost,
       case when s.n <> 8 then ('00000000-0000-4000-8000-0000000015' || s.place)::uuid end, app.org_today(l.organization_id) - 10,
       '00000000-0000-4000-8000-000000001022', '00000000-0000-4000-8000-000000001022'
from seed_store_lots l join seed_store s on s.n = l.line_no;
drop table seed_store, seed_store_lots;
