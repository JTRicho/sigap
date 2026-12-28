-- Assurances (base) : droits, assureurs et taux habituels, cartes des patients (ajout,
-- remplacement, correction, annulation), type assuré / non assuré, état pour les bandeaux,
-- carte applicable à une date, tarif assuré du catalogue, historiques des prix et des assureurs.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(104);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name
$$;
create function pg_temp.patient(p_last_name text) returns public.patients language sql security definer as $$
  select * from public.patients where last_name = p_last_name
$$;
create function pg_temp.ins(p_code text) returns public.insurers language sql security definer as $$
  select * from public.insurers where code = p_code
$$;
create function pg_temp.card(p_last_name text) returns public.patient_insurances language sql security definer as $$
  select * from public.patient_insurances where patient_id = pg_temp.pid(p_last_name) and status = 'ACTIVE'
$$;
create function pg_temp.rates(p_insurance_id uuid) returns text language sql security definer as $$
  select coalesce(string_agg(category || '=' || coverage_rate::integer, ',' order by category), '')
  from public.patient_insurance_rates where patient_insurance_id = p_insurance_id
$$;
create function pg_temp.default_rates(p_code text) returns text language sql security definer as $$
  select coalesce(string_agg(r.category || '=' || r.coverage_rate::integer, ',' order by r.category), '')
  from public.insurer_default_rates r join public.insurers i on i.id = r.insurer_id where i.code = p_code
$$;
create function pg_temp.svc(p_code text) returns public.service_catalog language sql security definer as $$
  select * from public.service_catalog where code = p_code
$$;
create function pg_temp.state(p_last_name text) returns text language sql as $$
  select s.state from public.patient_insurance_status(pg_temp.pid(p_last_name)) s
$$;
grant execute on function pg_temp.login(text), pg_temp.pid(text), pg_temp.patient(text), pg_temp.ins(text),
  pg_temp.card(text), pg_temp.rates(uuid), pg_temp.default_rates(text), pg_temp.svc(text), pg_temp.state(text)
  to authenticated;

-- Structure et référentiel ---------------------------------------------------------
select has_table('public', 'insurers', 'la table des assureurs existe');
select has_table('public', 'patient_insurances', 'la table des cartes d''assurance existe');
select ok((select bool_and(c.relrowsecurity) from pg_class c
           where c.oid in ('public.insurers'::regclass, 'public.insurer_default_rates'::regclass,
                           'public.patient_insurances'::regclass, 'public.patient_insurance_rates'::regclass)),
          'RLS active sur les 4 tables d''assurance');
select is(
  (select array_agg(r.code::text order by r.code) from public.role_permissions rp
   join public.roles r on r.id = rp.role_id join public.permissions p on p.id = rp.permission_id
   where p.code = 'insurance.manage'),
  array['COMPTABLE', 'DIRECTEUR', 'DIRECTEUR_FINANCIER'],
  'insurance.manage : directeur, directeur financier, comptable');
select is(
  (select array_agg(r.code::text order by r.code) from public.role_permissions rp
   join public.roles r on r.id = rp.role_id join public.permissions p on p.id = rp.permission_id
   where p.code = 'billing.manage_prices'),
  array['COMPTABLE', 'DIRECTEUR', 'DIRECTEUR_FINANCIER'],
  'billing.manage_prices : les mêmes trois rôles');
select is((pg_temp.svc('PA-SIM')).insured_price, 2500, 'tarif assuré de démonstration du pansement');
select is((pg_temp.svc('CH-CES')).insured_price, (pg_temp.svc('CH-CES')).unit_price,
          'sans tarif assuré fourni, il vaut le tarif non assuré');
insert into public.service_catalog (organization_id, code, name, category, unit_price)
values ('00000000-0000-4000-8000-000000000001', 'TEST-DEF', 'Acte de test', 'OTHER', 1234);
select is((pg_temp.svc('TEST-DEF')).insured_price, 1234, 'un acte ajouté sans tarif assuré prend le tarif non assuré');
select is((select insurance_type::text from public.patients where last_name = 'HOUNKPÈ'), 'UNINSURED',
          'par défaut, un patient est non assuré');

set local role authenticated;

-- Assureurs -----------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001004');  -- caissier
select is((select count(*)::integer from public.insurers), 3, 'le caissier voit la liste des assureurs');
select throws_ok($$select public.save_insurer(null, 'NEW', 'Nouvel assureur')$$, '42501',
                 'Vous n''avez pas le droit de gérer les assureurs.', 'le caissier ne gère pas les assureurs');
select pg_temp.login('00000000-0000-4000-8000-000000001002');  -- accueil
select throws_ok($$select public.save_insurer(null, 'NEW', 'Nouvel assureur')$$, '42501',
                 'Vous n''avez pas le droit de gérer les assureurs.', 'l''accueil ne gère pas les assureurs');

select pg_temp.login('00000000-0000-4000-8000-000000001009');  -- directeur financier
select lives_ok($$select public.save_insurer(null, ' new-1 ', 'Nouvel Assureur (fictif)', 'Dr Test', '+229 01 00 00 00',
                                             'Medecin@Test.example', 'Cotonou', null, null, true,
                                             '{"CONSULTATION": 75, "LABORATORY": 50.5, "IMAGING": 0}')$$,
                'le directeur financier ajoute un assureur avec ses taux');
select is((pg_temp.ins('NEW-1')).correspondent_email::text, 'medecin@test.example', 'code en majuscules, courriel en minuscules');
select is(pg_temp.default_rates('NEW-1'), 'CONSULTATION=75,LABORATORY=51',
          'les taux à 0 ne sont pas enregistrés');
select throws_ok($$select public.save_insurer(null, 'NEW-1', 'Doublon')$$, '22023', 'Le code NEW-1 est déjà utilisé.',
                 'code d''assureur unique');
select throws_ok($$select public.save_insurer(null, '1AB', 'Mauvais code')$$, '22023', null, 'code invalide refusé');
select throws_ok($$select public.save_insurer(null, 'X', 'X', p_default_rates => '{"DENTAL": 50}')$$, '22023',
                 'Catégorie d''actes inconnue : DENTAL.', 'catégorie inconnue refusée');
select throws_ok($$select public.save_insurer(null, 'X', 'X', p_default_rates => '{"NURSING": 120}')$$, '22023', null,
                 'taux supérieur à 100 % refusé');
select throws_ok($$select public.save_insurer(null, 'X', 'X', p_email => 'pas-un-courriel')$$, '22023',
                 'Courriel invalide (assureur).', 'courriel invalide refusé');
select throws_ok($$select public.save_insurer((pg_temp.ins('NEW-1')).id, 'NEW-1', 'Renommé', p_expected_updated_at => now() - interval '1 day')$$,
                 '40001', null, 'modification refusée si l''assureur a changé entre-temps');

select pg_temp.login('00000000-0000-4000-8000-000000001011');  -- comptable
select lives_ok($$select public.save_insurer((pg_temp.ins('NEW-1')).id, 'NEW-1', 'Nouvel Assureur renommé (fictif)',
                                             p_default_rates => '{"CONSULTATION": 60, "SURGERY": 40}',
                                             p_expected_updated_at => (pg_temp.ins('NEW-1')).updated_at)$$,
                'le comptable modifie l''assureur');
select is(pg_temp.default_rates('NEW-1'), 'CONSULTATION=60,SURGERY=40', 'les taux sont remplacés (laboratoire retiré)');
select pg_temp.login('00000000-0000-4000-8000-000000001012');  -- directeur
select lives_ok($$select public.save_insurer(null, 'DIR', 'Assureur du directeur (fictif)')$$, 'le directeur ajoute un assureur');
select pg_temp.login('00000000-0000-4000-8000-000000001013');  -- médecin-chef
select throws_ok($$select public.save_insurer(null, 'CHEF', 'Assureur')$$, '42501',
                 'Vous n''avez pas le droit de gérer les assureurs.', 'le médecin-chef ne gère pas les assureurs');
select throws_ok($$select public.save_catalog_item(null, 'CHEF', 'Acte', 'OTHER', 100)$$, '42501', null, 'ni les prix');
select pg_temp.login('00000000-0000-4000-8000-000000001012');  -- directeur
select lives_ok($$select public.save_insurer((pg_temp.ins('DIR')).id, 'DIR', 'Assureur désactivé (fictif)',
                                             p_is_active => false, p_expected_updated_at => (pg_temp.ins('DIR')).updated_at)$$,
                'le directeur désactive un assureur');

-- Un rôle de gestion limité à un établissement ne suffit pas (catalogue et assureurs communs).
reset role;
insert into public.user_roles (user_id, role_id, facility_id)
select '00000000-0000-4000-8000-000000001005', r.id, '00000000-0000-4000-8000-000000000101'
from public.roles r where r.code = 'DIRECTEUR';
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select public.save_insurer(null, 'LOC', 'Local')$$, '42501', null,
                 'directeur affecté à un seul établissement : refusé');
select throws_ok($$select public.save_catalog_item(null, 'LOC', 'Local', 'OTHER', 100)$$, '42501', null,
                 'ni le catalogue des prix');

-- Cartes des patients ---------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001004');  -- caissier : voit, ne modifie pas
select is((pg_temp.card('HOUNSOU')).card_number::text, 'ASD-000123', 'le caissier voit la carte du patient');
select throws_ok($$select public.add_patient_insurance(pg_temp.pid('KPADONOU'), (pg_temp.ins('ASD')).id, 'C1',
                                                       current_date, current_date + 30, p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                 '42501', 'Vous n''avez pas le droit de modifier ce patient.', 'le caissier ne saisit pas de carte');

select pg_temp.login('00000000-0000-4000-8000-000000001002');  -- accueil
select is(pg_temp.state('KPADONOU'), 'UNINSURED', 'patient non assuré');
select lives_ok($$select public.add_patient_insurance(pg_temp.pid('KPADONOU'), (pg_temp.ins('ASD')).id, ' asd-555 ',
                                                      current_date - 10, current_date + 355, 'POL-1', 'Employeur (fictif)')$$,
                'l''accueil saisit la carte d''un patient');
select is((pg_temp.card('KPADONOU')).card_number::text, 'ASD-555', 'numéro de carte nettoyé et en majuscules');
select is(pg_temp.rates((pg_temp.card('KPADONOU')).id), pg_temp.default_rates('ASD'),
          'sans taux fournis, la carte prend les taux habituels de l''assureur');
select is((pg_temp.patient('KPADONOU')).insurance_type::text, 'INSURED', 'le patient devient assuré');
select is(pg_temp.state('KPADONOU'), 'VALID', 'carte valide');

select throws_ok($$select public.add_patient_insurance(pg_temp.pid('HOUNKPÈ'), (pg_temp.ins('DIR')).id, 'C2',
                                                       current_date, current_date + 30, p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                 '22023', 'Choisissez un assureur actif de la liste.', 'assureur désactivé refusé');
select throws_ok($$select public.add_patient_insurance(pg_temp.pid('HOUNKPÈ'), (pg_temp.ins('ASD')).id, 'C2',
                                                       current_date, current_date - 1, p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                 '22023', 'La date de fin de validité est avant la date d''effet.', 'dates incohérentes refusées');
select throws_ok($$select public.add_patient_insurance(pg_temp.pid('HOUNKPÈ'), (pg_temp.ins('ASD')).id, ' ',
                                                       current_date, current_date + 1, p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                 '22023', 'Indiquez le numéro de la carte (50 caractères au plus).', 'numéro de carte obligatoire');
select throws_ok($$select public.add_patient_insurance(pg_temp.pid('HOUNKPÈ'), (pg_temp.ins('ASD')).id, 'asd-555',
                                                       current_date, current_date + 30, p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                 '22023', 'Cette carte est déjà active sur le dossier d''un autre patient (doublon ?).',
                 'une même carte ne peut pas être active sur deux dossiers');
select throws_ok($$select public.add_patient_insurance(pg_temp.pid('HOUNKPÈ'), (pg_temp.ins('ASD')).id, 'C2',
                                                       current_date, current_date + 30, p_rates => '{"OTHER": -1}', p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                 '22023', null, 'taux négatif refusé');

-- Remplacement de la carte expirée de DOSSOU.
select is(pg_temp.state('DOSSOU'), 'EXPIRED', 'la carte de démonstration de DOSSOU est expirée');
select throws_ok($$select public.add_patient_insurance(pg_temp.pid('DOSSOU'), (pg_temp.ins('MSL')).id, 'MSL-NEW',
                                                       current_date, current_date + 365, p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                 '40001', null, 'remplacer une carte sans dire laquelle : refusé (carte non vue)');
create temporary table old_card on commit drop as select (pg_temp.card('DOSSOU')).id as id;
grant select on old_card to authenticated;
select lives_ok($$select public.add_patient_insurance(pg_temp.pid('DOSSOU'), (pg_temp.ins('MSL')).id, 'MSL-NEW',
                                                      current_date, current_date + 10,
                                                      p_rates => '{"CONSULTATION": 50, "MATERNITY": 100}',
                                                      p_replaces_id => (select id from old_card), p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                'nouvelle carte qui remplace l''ancienne');
select is((select status::text from public.patient_insurances where id = (select id from old_card)), 'REPLACED',
          'l''ancienne carte est gardée, marquée remplacée');
select ok((select replaced_by = '00000000-0000-4000-8000-000000001002'::uuid from public.patient_insurances
           where id = (select id from old_card)), 'qui a remplacé la carte est noté');
select is(pg_temp.rates((pg_temp.card('DOSSOU')).id), 'CONSULTATION=50,MATERNITY=100', 'taux propres à la nouvelle carte');
select is(pg_temp.state('DOSSOU'), 'EXPIRING', 'carte qui expire dans 10 jours : bandeau orange');
select is((select s.days_left from public.patient_insurance_status(pg_temp.pid('DOSSOU')) s), 10, 'jours restants');
select is((select count(*)::integer from public.patient_insurances where patient_id = pg_temp.pid('DOSSOU')), 2,
          'historique : deux cartes pour DOSSOU');

-- Correction de la carte active.
select throws_ok($$select public.update_patient_insurance((pg_temp.card('DOSSOU')).id, now() - interval '1 day',
                                                          'MSL-NEW2', current_date, current_date + 365, p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                 '40001', null, 'correction refusée si la carte a changé entre-temps');
select lives_ok($$select public.update_patient_insurance((pg_temp.card('DOSSOU')).id, (pg_temp.card('DOSSOU')).updated_at,
                                                         'MSL-NEW2', current_date + 5, current_date + 365, p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                'correction sans renvoyer les taux');
select is(pg_temp.rates((pg_temp.card('DOSSOU')).id), 'CONSULTATION=50,MATERNITY=100',
          'une correction sans taux garde les taux de la carte');
select lives_ok($$select public.update_patient_insurance((pg_temp.card('DOSSOU')).id, (pg_temp.card('DOSSOU')).updated_at,
                                                         'msl-1', current_date + 5, current_date + 365,
                                                         p_rates => '{"CONSULTATION": 90}', p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                'correction du numéro et des taux');
select is((pg_temp.card('DOSSOU')).card_number::text, 'MSL-1', 'numéro corrigé');
select is(pg_temp.rates((pg_temp.card('DOSSOU')).id), 'CONSULTATION=90', 'taux remplacés');
select is(pg_temp.state('DOSSOU'), 'NOT_YET', 'carte pas encore en vigueur (l''ancienne est expirée)');
select throws_ok($$select public.update_patient_insurance((pg_temp.card('DOSSOU')).id, (pg_temp.card('DOSSOU')).updated_at,
                                                          'MSL-1', current_date, current_date + 30,
                                                          p_rates => '{"CONSULTATION": 0}', p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                 '22023', 'Indiquez au moins un taux de prise en charge supérieur à 0 %.', 'carte à 0 % partout refusée');
select throws_ok($$select public.update_patient_insurance((pg_temp.card('DOSSOU')).id, (pg_temp.card('DOSSOU')).updated_at,
                                                          'MSL-1', current_date, current_date + 2000, p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                 '22023', 'Une carte valable plus de 5 ans est sans doute une erreur de saisie : vérifiez les dates.',
                 'durée de validité anormale refusée');
select throws_ok($$select public.update_patient_insurance((select id from old_card), now(), 'X', current_date, current_date, p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                 '22023', 'Seule la carte active se corrige.', 'une carte remplacée ne se corrige pas');
select throws_ok($$select public.add_patient_insurance(pg_temp.pid('HOUNKPÈ'), (pg_temp.ins('ASD')).id, 'OLD-1',
                                                       current_date - 60, current_date - 1, p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                 '22023', 'Cette carte est déjà expirée : elle ne peut pas être appliquée.', 'carte déjà expirée refusée');
select throws_ok($$select public.add_patient_insurance(pg_temp.pid('HOUNKPÈ'), (pg_temp.ins('ASD')).id, 'Z',
                                                       current_date, current_date + 30, p_rates => '{}', p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                 '22023', 'Indiquez au moins un taux de prise en charge supérieur à 0 %.', 'à l''ajout aussi');
select throws_ok($$select public.add_patient_insurance(pg_temp.pid('HOUNKPÈ'), (pg_temp.ins('ASD')).id, 'ASD 555',
                                                       current_date, current_date + 30, p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                 '22023', 'Cette carte est déjà active sur le dossier d''un autre patient (doublon ?).',
                 'doublon détecté malgré les espaces et tirets');

-- Renouvellement saisi en avance : l'ancienne carte reste appliquée jusqu'au début de la nouvelle.
create temporary table k_old on commit drop as select (pg_temp.card('KPADONOU')).id as id;
grant select on k_old to authenticated;
select lives_ok($$select public.add_patient_insurance(pg_temp.pid('KPADONOU'), (pg_temp.ins('ASD')).id, 'ASD-556',
                                                      current_date + 20, current_date + 385,
                                                      p_replaces_id => (select id from k_old), p_policy_number => 'POL-T', p_subscriber_name => 'Employeur (fictif)')$$,
                'nouvelle carte qui commence dans 20 jours');
select is(pg_temp.state('KPADONOU'), 'VALID', 'le patient reste couvert par l''ancienne carte');
select ok((select s.patient_insurance_id = (select id from k_old) and s.next_valid_from = current_date + 20
           from public.patient_insurance_status(pg_temp.pid('KPADONOU')) s),
          'l''état montre l''ancienne carte et la date de début de la nouvelle');
reset role;
select is(app.applicable_patient_insurance(pg_temp.pid('KPADONOU'), current_date), (select id from k_old),
          'aujourd''hui : l''ancienne carte s''applique');
select is(app.applicable_patient_insurance(pg_temp.pid('KPADONOU'), current_date + 20), (pg_temp.card('KPADONOU')).id,
          'dès la date d''effet : la nouvelle carte s''applique');
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select throws_ok($$select public.cancel_patient_insurance((pg_temp.card('KPADONOU')).id, now() - interval '1 day', 'Erreur')$$,
                 '40001', null, 'annulation refusée si la carte a changé entre-temps');
select lives_ok($$select public.cancel_patient_insurance((pg_temp.card('KPADONOU')).id, (pg_temp.card('KPADONOU')).updated_at,
                                                         'Saisie en double')$$, 'annulation de la nouvelle carte');
select is((pg_temp.card('KPADONOU')).id, (select id from k_old), 'la carte qu''elle remplaçait redevient active');

-- Carte applicable à une date (servira à la caisse).
reset role;
select is(app.applicable_patient_insurance(pg_temp.pid('HOUNSOU'), current_date), (pg_temp.card('HOUNSOU')).id,
          'carte valide aujourd''hui : applicable');
select is(app.applicable_patient_insurance(pg_temp.pid('HOUNSOU'), current_date + 400), null,
          'après la fin de validité : tarif non assuré');
select is(app.applicable_patient_insurance(pg_temp.pid('DOSSOU'), current_date), null,
          'avant la date d''effet : tarif non assuré');
select is(app.applicable_patient_insurance(pg_temp.pid('HOUNKPÈ'), current_date), null, 'non assuré : aucune carte');
select is((select count(*)::integer from information_schema.routine_privileges
           where routine_schema = 'app' and routine_name = 'applicable_patient_insurance' and grantee = 'authenticated'), 0,
          'la carte applicable n''est pas appelable directement par les utilisateurs');
set local role authenticated;

-- Non assuré / annulation.
select pg_temp.login('00000000-0000-4000-8000-000000001002');
select lives_ok($$select public.set_patient_insurance_type(pg_temp.pid('HOUNSOU'), (pg_temp.patient('HOUNSOU')).updated_at,
                                                           'UNINSURED')$$, 'l''accueil marque le patient non assuré');
select is(pg_temp.state('HOUNSOU'), 'UNINSURED', 'non assuré');
select is((pg_temp.card('HOUNSOU')).status::text, 'ACTIVE', 'la carte reste enregistrée');
select throws_ok($$select public.set_patient_insurance_type(pg_temp.pid('HOUNSOU'), now() - interval '1 day', 'INSURED')$$,
                 '40001', null, 'type refusé si la fiche a changé entre-temps');
select throws_ok($$select public.set_patient_insurance_type(pg_temp.pid('HOUNSOU'), (pg_temp.patient('HOUNSOU')).updated_at,
                                                            'MAYBE')$$, '22023', null, 'type inconnu refusé');
select lives_ok($$select public.set_patient_insurance_type(pg_temp.pid('HOUNSOU'), (pg_temp.patient('HOUNSOU')).updated_at,
                                                           'INSURED')$$, 'de nouveau assuré');
select throws_ok($$select public.cancel_patient_insurance((pg_temp.card('HOUNSOU')).id, (pg_temp.card('HOUNSOU')).updated_at,
                                                          '  ')$$, '22023', null,
                 'motif d''annulation obligatoire');
select lives_ok($$select public.cancel_patient_insurance((pg_temp.card('HOUNSOU')).id, (pg_temp.card('HOUNSOU')).updated_at,
                                                         'Carte saisie sur le mauvais dossier')$$,
                'annulation d''une carte saisie par erreur');
select is(pg_temp.state('HOUNSOU'), 'NO_CARD', 'assuré sans carte active : signalé');

-- Lecture : sans patient.view, pas de carte.
select pg_temp.login('00000000-0000-4000-8000-000000001001');  -- administrateur système
select is((select count(*)::integer from public.patient_insurances), 0, 'l''administrateur système ne voit pas les cartes');
select is((select count(*)::integer from public.patient_insurance_status(pg_temp.pid('DOSSOU'))), 0,
          'ni leur état');
select throws_ok($$insert into public.insurers (organization_id, code, name)
                   values ('00000000-0000-4000-8000-000000000001', 'HACK', 'Hack')$$, '42501', null,
                 'aucune écriture directe dans les assureurs');

-- Catalogue : tarif assuré et historique ------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001011');  -- comptable
select lives_ok($$select public.save_catalog_item((pg_temp.svc('IN-INJ')).id, 'IN-INJ', 'Injection', 'NURSING', 1200, 0, true,
                                                  (pg_temp.svc('IN-INJ')).updated_at, 1800)$$,
                'le comptable modifie les deux tarifs');
select is(array[(pg_temp.svc('IN-INJ')).unit_price, (pg_temp.svc('IN-INJ')).insured_price], array[1200, 1800],
          'tarif non assuré et tarif assuré enregistrés');
select lives_ok($$select public.save_catalog_item((pg_temp.svc('IN-INJ')).id, 'IN-INJ', 'Injection', 'NURSING', 1300, 0, true,
                                                  (pg_temp.svc('IN-INJ')).updated_at)$$,
                'ancien écran (sans tarif assuré)');
select is((pg_temp.svc('IN-INJ')).insured_price, 1800, 'sans tarif assuré envoyé, il reste inchangé');
select throws_ok($$select public.save_catalog_item((pg_temp.svc('IN-INJ')).id, 'IN-INJ', 'Injection', 'NURSING', 1300, 0, true,
                                                   (pg_temp.svc('IN-INJ')).updated_at, -5)$$,
                 '22023', 'Tarif assuré invalide (0 à 100 000 000 FCFA).', 'tarif assuré négatif refusé');
select is((select array_agg(h.user_name order by h.occurred_at) from public.catalog_item_history((pg_temp.svc('IN-INJ')).id) h
           where h.action = 'UPDATE'), array['Système', 'Système', 'Marc Comptable', 'Marc Comptable'],
          'historique des prix : qui a modifié (le seed, tarif et famille, puis le comptable deux fois)');
select ok((select h.old_values ->> 'insured_price' = '1500' and h.new_values ->> 'insured_price' = '1800'
           from public.catalog_item_history((pg_temp.svc('IN-INJ')).id) h
           where 'insured_price' = any (h.changed_fields) and h.user_name = 'Marc Comptable'),
          'historique des prix : valeur avant et après');
select ok((select count(*) = 1 from public.insurer_history((pg_temp.ins('NEW-1')).id) h
           where h.table_name = 'insurer_default_rates' and h.action = 'DELETE'),
          'historique de l''assureur : taux retiré');
select pg_temp.login('00000000-0000-4000-8000-000000001004');  -- caissier
select throws_ok($$select * from public.catalog_item_history((pg_temp.svc('IN-INJ')).id)$$, '42501', null,
                 'le caissier ne voit pas l''historique des prix');
select throws_ok($$select * from public.insurer_history((pg_temp.ins('ASD')).id)$$, '42501', null,
                 'ni celui des assureurs');

-- Assureur désactivé : ses cartes ne s'appliquent plus.
select pg_temp.login('00000000-0000-4000-8000-000000001009');
select lives_ok($$select public.save_insurer((pg_temp.ins('ASD')).id, 'ASD', (pg_temp.ins('ASD')).name, p_is_active => false,
                                             p_default_rates => '{"CONSULTATION": 80}',
                                             p_expected_updated_at => (pg_temp.ins('ASD')).updated_at)$$,
                'le directeur financier suspend un assureur');
select is(pg_temp.state('KPADONOU'), 'INSURER_INACTIVE', 'bandeau : assureur suspendu');
reset role;
select is(app.applicable_patient_insurance(pg_temp.pid('KPADONOU'), current_date), null,
          'assureur désactivé : tarif non assuré');

-- Historique lisible avec audit.view seul (administrateur système, affecté à toute l'organisation).
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001001');
select ok((select count(*) > 0 from public.catalog_item_history((pg_temp.svc('IN-INJ')).id)),
          'avec audit.view seul, on lit l''historique des prix');
select ok((select count(*) > 0 from public.insurer_history((pg_temp.ins('ASD')).id)), 'et celui des assureurs');

select * from finish();
rollback;
