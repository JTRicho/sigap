-- Bloc opératoire : demande, programmation, consultation pré-anesthésique, check-list,
-- heures clés, feuille d'anesthésie, compte rendu, clôture, avenants, annulation, droits.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(138);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name
$$;
create function pg_temp.proc(p_code text) returns uuid language sql security definer as $$
  select id from public.surgical_procedures where code = p_code
$$;
create function pg_temp.room(p_code text) returns uuid language sql security definer as $$
  select id from public.operating_rooms where code = p_code
$$;
-- Dernière intervention d'un patient (lue sans RLS).
create function pg_temp.surg(p_last_name text) returns public.surgeries language sql security definer as $$
  select s.* from public.surgeries s join public.patients p on p.id = s.patient_id
  where p.last_name = p_last_name order by s.created_at desc, s.surgery_number desc limit 1
$$;
create function pg_temp.sid(p_last_name text) returns uuid language sql security definer as $$
  select (pg_temp.surg(p_last_name)).id
$$;
create function pg_temp.report(p_last_name text) returns public.operative_reports language sql security definer as $$
  select r.* from public.operative_reports r where r.surgery_id = pg_temp.sid(p_last_name)
$$;
create function pg_temp.anest(p_last_name text) returns public.anesthesia_records language sql security definer as $$
  select a.* from public.anesthesia_records a where a.surgery_id = pg_temp.sid(p_last_name)
$$;
-- Réponses complètes de la check-list pour un temps donné.
create function pg_temp.items(p_phase text) returns jsonb language sql as $$
  select jsonb_object_agg(item, 'YES') from app.safety_check_items(p_phase)
$$;
create function pg_temp.schedule(p_last_name text, p_room text, p_start timestamptz, p_team jsonb default '[]')
returns public.surgeries language sql as $$
  select public.schedule_surgery(pg_temp.sid(p_last_name), (pg_temp.surg(p_last_name)).updated_at, pg_temp.room(p_room),
                                 p_start, 60, '00000000-0000-4000-8000-000000001006',
                                 '00000000-0000-4000-8000-000000001007', p_team)
$$;
grant execute on function pg_temp.login(text), pg_temp.pid(text), pg_temp.proc(text), pg_temp.room(text),
  pg_temp.surg(text), pg_temp.sid(text), pg_temp.report(text), pg_temp.anest(text), pg_temp.items(text),
  pg_temp.schedule(text, text, timestamptz, jsonb) to authenticated;
grant execute on function app.safety_check_items(text) to authenticated;

select ok((select count(*) from public.operating_rooms where is_active) = 5, '5 salles d''opération de démonstration');
select ok((select count(*) from public.surgical_procedures sp join public.service_catalog sc on sc.id = sp.service_catalog_id
           where sc.category = 'SURGERY') >= 8, 'interventions reliées à un forfait du catalogue des prix');
select ok((select is_caesarean from public.surgical_procedures where code = 'CESAR'), 'la césarienne est repérée');

-- Un second chirurgien (le médecin-chef reçoit le rôle CHIRURGIEN pour ce test).
insert into public.user_roles (user_id, role_id, facility_id)
select '00000000-0000-4000-8000-000000001013', r.id, '00000000-0000-4000-8000-000000000101'
from public.roles r where r.code = 'CHIRURGIEN';
create function pg_temp.patient_status(p_last_name text) returns text language sql security definer as $$
  select status from public.patients where last_name = p_last_name
$$;
grant execute on function pg_temp.patient_status(text) to authenticated;

set local role authenticated;

-- ---------------------------------------------------------------------------
-- Demande
-- ---------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001003');
select throws_ok($$select public.request_surgery(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                                 pg_temp.proc('APPEND'), 'ELECTIVE', 'Appendicite')$$, '42501',
                 'Vous n''avez pas le droit de demander une intervention.', 'l''aide-soignant ne demande pas d''intervention');

select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select public.request_surgery(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                                 pg_temp.proc('APPEND'), 'ELECTIVE', '   ')$$, '22023',
                 'Indiquez l''indication opératoire.', 'indication obligatoire');
select throws_ok($$select public.request_surgery(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                                 pg_temp.proc('APPEND'), 'SOON', 'Appendicite')$$, '22023',
                 'Indiquez le degré d''urgence.', 'degré d''urgence contrôlé');
select throws_ok($$select public.request_surgery(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                                 gen_random_uuid(), 'ELECTIVE', 'Appendicite')$$, '22023',
                 'Choisissez une intervention du catalogue.', 'intervention du catalogue obligatoire');
select throws_ok($$select public.request_surgery(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                                 pg_temp.proc('APPEND'), 'ELECTIVE', 'Appendicite', null, gen_random_uuid())$$,
                 '22023', 'Cette venue n''est pas en cours pour ce patient.', 'venue inconnue refusée');
select throws_ok($$select public.request_surgery(gen_random_uuid(), '00000000-0000-4000-8000-000000000101',
                                                 pg_temp.proc('APPEND'), 'ELECTIVE', 'Appendicite')$$, 'P0002',
                 'Ce patient est introuvable.', 'patient inconnu');
select lives_ok($$select public.request_surgery(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                                pg_temp.proc('APPEND'), 'ELECTIVE', 'Appendicite aiguë', 'À jeun depuis hier')$$,
                'le médecin demande une appendicectomie');
select is(array[(pg_temp.surg('DOSSOU')).status::text, (pg_temp.surg('DOSSOU')).requested_by::text],
          array['REQUESTED', '00000000-0000-4000-8000-000000001005'], 'demande enregistrée');
select ok((pg_temp.surg('DOSSOU')).surgery_number like 'INT-2026-%', 'numéro INT attribué');
select is((select count(*)::int from public.surgeries), 1, 'le médecin voit l''intervention (surgery.view)');

-- ---------------------------------------------------------------------------
-- Programmation
-- ---------------------------------------------------------------------------
select throws_ok($$select pg_temp.schedule('DOSSOU', 'BLOC-1', now() + interval '1 day')$$, '42501',
                 'Vous n''avez pas le droit de programmer une intervention.', 'le médecin ne programme pas');

select pg_temp.login('00000000-0000-4000-8000-000000001006');
select throws_ok($$select public.schedule_surgery(pg_temp.sid('DOSSOU'), now() - interval '1 day', pg_temp.room('BLOC-1'),
                     now() + interval '1 day', 60, '00000000-0000-4000-8000-000000001006',
                     '00000000-0000-4000-8000-000000001007')$$, '40001',
                 'Cette intervention a été modifiée entre-temps. Rechargez-la.', 'version périmée refusée');
select throws_ok($$select public.schedule_surgery(pg_temp.sid('DOSSOU'), (pg_temp.surg('DOSSOU')).updated_at,
                     pg_temp.room('BLOC-1'), now() + interval '1 day', 60, '00000000-0000-4000-8000-000000001005',
                     '00000000-0000-4000-8000-000000001007')$$, '22023',
                 'Choisissez un chirurgien de l''établissement.', 'un médecin généraliste n''opère pas (césarienne comprise)');
select throws_ok($$select public.schedule_surgery(pg_temp.sid('DOSSOU'), (pg_temp.surg('DOSSOU')).updated_at,
                     pg_temp.room('BLOC-1'), now() + interval '1 day', 60, '00000000-0000-4000-8000-000000001006',
                     '00000000-0000-4000-8000-000000001006')$$, '22023',
                 'Choisissez un anesthésiste de l''établissement.', 'l''anesthésiste doit avoir anesthesia.record');
select throws_ok($$select pg_temp.schedule('DOSSOU', 'BLOC-1', now() - interval '1 day')$$, '22023',
                 'Choisissez une date et une heure à venir.', 'date passée refusée');
select throws_ok($$select public.schedule_surgery(pg_temp.sid('DOSSOU'), (pg_temp.surg('DOSSOU')).updated_at,
                     pg_temp.room('BLOC-1'), now() + interval '1 day', 5, '00000000-0000-4000-8000-000000001006',
                     '00000000-0000-4000-8000-000000001007')$$, '22023',
                 'Durée prévue : entre 15 minutes et 12 heures.', 'durée contrôlée');
select throws_ok($$select public.schedule_surgery(pg_temp.sid('DOSSOU'), (pg_temp.surg('DOSSOU')).updated_at,
                     gen_random_uuid(), now() + interval '1 day', 60, '00000000-0000-4000-8000-000000001006',
                     '00000000-0000-4000-8000-000000001007')$$, '22023',
                 'Choisissez une salle d''opération de l''établissement.', 'salle inconnue refusée');
select throws_ok($$select pg_temp.schedule('DOSSOU', 'BLOC-1', now() + interval '1 day',
                                           '[{"role": "ASSISTANT", "name": "Kossi", "user_id": "00000000-0000-4000-8000-000000001003"}]')$$,
                 '22023', 'Équipe : choisissez un compte OU écrivez un nom.', 'membre : compte ou nom, pas les deux');
select throws_ok($$select pg_temp.schedule('DOSSOU', 'BLOC-1', now() + interval '1 day',
                                           '[{"role": "ASSISTANT", "user_id": "00000000-0000-4000-8000-000000001006"}]')$$,
                 '22023', 'Équipe : une même personne figure deux fois.', 'pas de doublon dans l''équipe');
select throws_ok($$select pg_temp.schedule('DOSSOU', 'BLOC-1', now() + interval '1 day',
                                           '[{"role": "SURGEON", "name": "Dr X"}]')$$,
                 '22023', 'Rôle dans l''équipe : aide, infirmier ou autre.', 'un seul chirurgien, celui de l''intervention');
select throws_ok($$select pg_temp.schedule('DOSSOU', 'BLOC-1', now() + interval '1 day',
                                           '[{"role": "NURSE", "user_id": "00000000-0000-4000-8000-000000001003"}]')$$,
                 '22023', 'Équipe : ce compte n''a pas accès au bloc de l''établissement.',
                 'un compte sans accès au bloc n''entre pas dans l''équipe');
select lives_ok($$select pg_temp.schedule('DOSSOU', 'BLOC-1', now() + interval '1 day',
                    '[{"role": "NURSE", "name": "Kossi AHOUANDJINOU"},
                      {"role": "ASSISTANT", "user_id": "00000000-0000-4000-8000-000000001005"}]')$$,
                'le chirurgien programme en salle 1 avec son équipe');
select is(array[(pg_temp.surg('DOSSOU')).status::text, (pg_temp.surg('DOSSOU')).surgeon_id::text,
                (pg_temp.surg('DOSSOU')).anesthetist_id::text],
          array['SCHEDULED', '00000000-0000-4000-8000-000000001006', '00000000-0000-4000-8000-000000001007'],
          'intervention programmée');
select is((select array_agg(team_role order by team_role) from public.surgery_team_members
           where surgery_id = pg_temp.sid('DOSSOU')),
          array['ANESTHETIST', 'ASSISTANT', 'NURSE', 'SURGEON']::varchar[], 'équipe de 4 personnes');

-- Césarienne demandée par la sage-femme ; conflits de salle et de chirurgien.
select pg_temp.login('00000000-0000-4000-8000-000000001008');
select lives_ok($$select public.request_surgery(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
                                                pg_temp.proc('CESAR'), 'URGENT', 'Bassin rétréci')$$,
                'la sage-femme demande une césarienne');
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select throws_ok($$select pg_temp.schedule('HOUNKPÈ', 'BLOC-1', now() + interval '1 day 30 minutes')$$, '22023',
                 'Cette salle est déjà réservée sur ce créneau.', 'salle déjà réservée');
select throws_ok($$select pg_temp.schedule('HOUNKPÈ', 'BLOC-2', now() + interval '1 day 30 minutes')$$, '22023',
                 'Ce chirurgien opère déjà sur ce créneau.', 'chirurgien déjà pris');
select lives_ok($$select pg_temp.schedule('HOUNKPÈ', 'BLOC-1', now() + interval '1 day 1 hour')$$,
                'créneau suivant libre (bout à bout)');
select lives_ok($$select pg_temp.schedule('HOUNKPÈ', 'BLOC-2', now() + interval '1 day 2 hours')$$,
                'reprogrammation dans une autre salle');
select is((pg_temp.surg('HOUNKPÈ')).operating_room_id, pg_temp.room('BLOC-2'), 'salle changée');

-- ---------------------------------------------------------------------------
-- Consultation pré-anesthésique et entrée en salle
-- ---------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001007');
select throws_ok($$select public.start_surgery(pg_temp.sid('DOSSOU'))$$, '22023',
                 'La consultation pré-anesthésique doit déclarer le patient apte avant l''entrée en salle.',
                 'pas d''entrée en salle sans consultation pré-anesthésique');
select throws_ok($$select public.record_anesthesia_assessment(pg_temp.sid('DOSSOU'), 7, 2, true, 'FIT')$$, '22023',
                 'Indiquez la classe ASA (1 à 6).', 'classe ASA contrôlée');
select throws_ok($$select public.record_anesthesia_assessment(pg_temp.sid('DOSSOU'), 2, 2, false, 'DEFERRED')$$, '22023',
                 'Expliquez pourquoi le patient n''est pas apte.', 'motif obligatoire si pas apte');
select lives_ok($$select public.record_anesthesia_assessment(pg_temp.sid('DOSSOU'), 2, 2, false, 'DEFERRED',
                    'Pénicilline', null, null, null, 'Pas à jeun')$$, 'consultation : à revoir (pas à jeun)');
select throws_ok($$select public.start_surgery(pg_temp.sid('DOSSOU'))$$, '22023',
                 'La consultation pré-anesthésique doit déclarer le patient apte avant l''entrée en salle.',
                 'patient à revoir : pas d''entrée en salle');
select lives_ok($$select public.record_anesthesia_assessment(pg_temp.sid('DOSSOU'), 2, 2, true, 'FIT', 'Pénicilline')$$,
                'nouvelle consultation : apte');

select pg_temp.login('00000000-0000-4000-8000-000000001005');
select is((select count(*)::int from public.anesthesia_assessments), 0,
          'le médecin ne lit pas les documents d''anesthésie');
select throws_ok($$select public.start_surgery(pg_temp.sid('DOSSOU'))$$, '42501',
                 'Vous n''avez pas le droit de renseigner une intervention.', 'le médecin ne renseigne pas le déroulé');

select pg_temp.login('00000000-0000-4000-8000-000000001006');
select is((select count(*)::int from public.anesthesia_assessments where surgery_id = pg_temp.sid('DOSSOU')), 2,
          'le chirurgien lit les deux consultations pré-anesthésiques');
select lives_ok($$select public.start_surgery(pg_temp.sid('DOSSOU'))$$, 'le patient entre en salle');
select is((pg_temp.surg('DOSSOU')).status::text, 'IN_PROGRESS', 'intervention en cours');
select is((pg_temp.anest('DOSSOU')).status::text, 'DRAFT', 'feuille d''anesthésie ouverte');
select throws_ok($$select public.record_anesthesia_assessment(pg_temp.sid('DOSSOU'), 2, 2, true, 'FIT')$$, '42501',
                 'Vous n''avez pas le droit de faire la consultation pré-anesthésique.',
                 'le chirurgien ne fait pas la consultation pré-anesthésique');
select throws_ok($$select pg_temp.schedule('DOSSOU', 'BLOC-3', now() + interval '2 days')$$, '22023',
                 'Cette intervention a commencé, est terminée ou annulée.', 'pas de reprogrammation une fois commencée');

-- ---------------------------------------------------------------------------
-- Check-list et heures clés
-- ---------------------------------------------------------------------------
select throws_ok($$select public.record_surgery_time(pg_temp.sid('DOSSOU'), 'ANESTHESIA_START')$$, '22023',
                 'Remplissez d''abord la check-list « avant l''anesthésie ».', 'pas d''anesthésie sans check-list');
select throws_ok($$select public.complete_safety_check(pg_temp.sid('DOSSOU'), 'TIME_OUT', pg_temp.items('TIME_OUT'))$$,
                 '22023', 'Remplissez d''abord le temps « avant l''anesthésie ».', 'la check-list se remplit dans l''ordre');
select throws_ok($$select public.complete_safety_check(pg_temp.sid('DOSSOU'), 'SIGN_IN',
                                                       pg_temp.items('SIGN_IN') - 'consent_signed')$$,
                 '22023', 'Check-list incomplète : tous les points doivent être vérifiés (consent_signed).',
                 'point manquant refusé');
select throws_ok($$select public.complete_safety_check(pg_temp.sid('DOSSOU'), 'SIGN_IN',
                                                       pg_temp.items('SIGN_IN') || '{"consent_signed": "NA"}')$$,
                 '22023', 'Check-list incomplète : tous les points doivent être vérifiés (consent_signed).',
                 '« sans objet » refusé pour le consentement');
select throws_ok($$select public.complete_safety_check(pg_temp.sid('DOSSOU'), 'SIGN_IN',
                                                       pg_temp.items('SIGN_IN') || '{"identity_confirmed": true}')$$,
                 '22023', 'Check-list incomplète : tous les points doivent être vérifiés (identity_confirmed).',
                 'réponse non textuelle refusée');
select throws_ok($$select public.complete_safety_check(pg_temp.sid('DOSSOU'), 'SIGN_IN',
                                                       pg_temp.items('SIGN_IN') || '{"chocolat": "YES"}')$$,
                 '22023', 'Check-list : point inconnu (chocolat).', 'point inconnu refusé');

select pg_temp.login('00000000-0000-4000-8000-000000001007');
select lives_ok($$select public.complete_safety_check(pg_temp.sid('DOSSOU'), 'SIGN_IN',
                                                      pg_temp.items('SIGN_IN') || '{"site_marked": "NA"}')$$,
                'l''anesthésiste remplit « avant l''anesthésie » (site sans objet)');
select throws_ok($$select public.complete_safety_check(pg_temp.sid('DOSSOU'), 'SIGN_IN', pg_temp.items('SIGN_IN'))$$,
                 '22023', 'Ce temps de la check-list est déjà rempli.', 'un temps ne se remplit qu''une fois');
select throws_ok($$select public.record_surgery_time(pg_temp.sid('DOSSOU'), 'INCISION')$$, '22023',
                 'Notez d''abord le début de l''anesthésie.', 'heures dans l''ordre');
select throws_ok($$select public.record_surgery_time(pg_temp.sid('DOSSOU'), 'ANESTHESIA_START', now() + interval '1 hour')$$,
                 '22023', 'L''heure ne peut pas être dans le futur.', 'heure future refusée');
select throws_ok($$select public.record_surgery_time(pg_temp.sid('DOSSOU'), 'ANESTHESIA_START', now() - interval '1 hour')$$,
                 '22023', 'Cette heure est antérieure à l''étape précédente.', 'heure avant l''entrée en salle refusée');
select lives_ok($$select public.record_surgery_time(pg_temp.sid('DOSSOU'), 'ANESTHESIA_START')$$, 'début de l''anesthésie');
select throws_ok($$select public.record_surgery_time(pg_temp.sid('DOSSOU'), 'INCISION')$$, '22023',
                 'Remplissez d''abord la check-list « avant l''incision ».', 'pas d''incision sans « avant l''incision »');

select pg_temp.login('00000000-0000-4000-8000-000000001006');
select lives_ok($$select public.complete_safety_check(pg_temp.sid('DOSSOU'), 'TIME_OUT', pg_temp.items('TIME_OUT'))$$,
                'le chirurgien remplit « avant l''incision »');
select lives_ok($$select public.record_surgery_time(pg_temp.sid('DOSSOU'), 'INCISION')$$, 'incision');
select lives_ok($$select public.record_surgery_time(pg_temp.sid('DOSSOU'), 'CLOSURE')$$, 'fermeture');
select throws_ok($$select public.record_surgery_time(pg_temp.sid('DOSSOU'), 'PATIENT_OUT', null, 'WARD')$$, '22023',
                 'Remplissez d''abord la check-list « avant la sortie de salle ».', 'pas de sortie sans « avant la sortie »');
select throws_ok($$select public.abort_surgery(pg_temp.sid('DOSSOU'), 'Raccourci', 'WARD')$$, '22023',
                 'La fermeture est notée : utilisez la sortie de salle (check-list « avant la sortie »).',
                 'pas d''interruption après la fermeture (check-list de sortie obligatoire)');
select lives_ok($$select public.complete_safety_check(pg_temp.sid('DOSSOU'), 'SIGN_OUT', pg_temp.items('SIGN_OUT'))$$,
                'check-list « avant la sortie de salle »');

-- Compte rendu commencé pendant l'intervention ; la signature attend la sortie de salle.
select lives_ok($$select public.save_operative_report(pg_temp.sid('DOSSOU'), null, 'Appendicectomie', 'Voie de McBurney')$$,
                'brouillon du compte rendu');
select throws_ok($$select public.save_operative_report(pg_temp.sid('DOSSOU'), null, 'Appendicectomie', 'Voie')$$, '40001',
                 'Ce compte rendu a été modifié entre-temps (autre onglet ou autre poste). Rechargez-le.',
                 'deuxième création concurrente refusée');
select throws_ok($$select public.sign_operative_report(pg_temp.sid('DOSSOU'), (pg_temp.report('DOSSOU')).updated_at)$$,
                 '22023', 'Le compte rendu se signe après la sortie de salle.', 'pas de signature avant la sortie');

select throws_ok($$select public.record_surgery_time(pg_temp.sid('DOSSOU'), 'PATIENT_OUT')$$, '22023',
                 'Indiquez où va le patient à la sortie de salle.', 'destination obligatoire');
select lives_ok($$select public.record_surgery_time(pg_temp.sid('DOSSOU'), 'PATIENT_OUT', null, 'WARD')$$,
                'sortie de salle vers le service');
select is((pg_temp.surg('DOSSOU')).status::text, 'COMPLETED', 'intervention terminée');

-- ---------------------------------------------------------------------------
-- Documents : compte rendu, feuille d'anesthésie, clôture, avenants
-- ---------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001007');
select throws_ok($$select public.save_operative_report(pg_temp.sid('DOSSOU'), null, 'X', 'Y')$$, '42501',
                 'Vous n''avez pas le droit de rédiger le compte rendu opératoire.', 'l''anesthésiste ne rédige pas le compte rendu');
select throws_ok($$select public.sign_anesthesia_record(pg_temp.sid('DOSSOU'), (pg_temp.anest('DOSSOU')).updated_at)$$,
                 '22023', 'Indiquez le type d''anesthésie et les médicaments avant de signer.', 'feuille vide non signable');
select lives_ok($$select public.save_anesthesia_record(pg_temp.sid('DOSSOU'), (pg_temp.anest('DOSSOU')).updated_at,
                    'SPINAL', 'Bupivacaïne 10 mg', 'Ringer 1 l', 'Stable', null, 150)$$, 'feuille d''anesthésie remplie');

select pg_temp.login('00000000-0000-4000-8000-000000001006');
select throws_ok($$select public.sign_operative_report(pg_temp.sid('DOSSOU'), now() - interval '1 day')$$, '40001',
                 'Ce compte rendu a été modifié entre-temps (autre onglet ou autre poste). Rechargez-le.',
                 'signature sur une version périmée refusée');
select lives_ok($$select public.sign_operative_report(pg_temp.sid('DOSSOU'), (pg_temp.report('DOSSOU')).updated_at)$$,
                'le chirurgien signe le compte rendu');
select is((pg_temp.surg('DOSSOU')).status::text, 'COMPLETED', 'pas encore close : feuille d''anesthésie non signée');
select throws_ok($$select public.save_operative_report(pg_temp.sid('DOSSOU'), (pg_temp.report('DOSSOU')).updated_at, 'X', 'Y')$$,
                 '22023', 'Ce compte rendu est signé : ajoutez un avenant.', 'compte rendu signé figé');

select pg_temp.login('00000000-0000-4000-8000-000000001007');
select lives_ok($$select public.sign_anesthesia_record(pg_temp.sid('DOSSOU'), (pg_temp.anest('DOSSOU')).updated_at)$$,
                'l''anesthésiste signe la feuille');
select is(array[(pg_temp.surg('DOSSOU')).status::text, ((pg_temp.surg('DOSSOU')).closed_at is not null)::text],
          array['CLOSED', 'true'], 'intervention close quand les deux documents sont signés');
select lives_ok($$select public.add_surgery_addendum(pg_temp.sid('DOSSOU'), 'ANESTHESIA_RECORD', 'Nausées en salle de réveil')$$,
                'avenant à la feuille d''anesthésie');
select throws_ok($$select public.add_surgery_addendum(pg_temp.sid('DOSSOU'), 'OPERATIVE_REPORT', 'Correction')$$, '42501',
                 'Vous n''avez pas le droit d''ajouter un avenant à ce document.',
                 'l''anesthésiste ne complète pas le compte rendu');
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select lives_ok($$select public.add_surgery_addendum(pg_temp.sid('DOSSOU'), 'OPERATIVE_REPORT', 'Pièce envoyée en anatomopathologie')$$,
                'avenant au compte rendu');

-- ---------------------------------------------------------------------------
-- Urgence vitale : entrée en salle sans consultation pré-anesthésique
-- ---------------------------------------------------------------------------
select lives_ok($$select public.request_surgery(pg_temp.pid('AGOSSOU'), '00000000-0000-4000-8000-000000000101',
                                                pg_temp.proc('LAPARO'), 'EMERGENCY', 'Hémopéritoine')$$,
                'le chirurgien demande une laparotomie en urgence vitale');
select lives_ok($$select pg_temp.schedule('AGOSSOU', 'BLOC-3', now())$$, 'programmée tout de suite en salle 3');
select lives_ok($$select public.start_surgery(pg_temp.sid('AGOSSOU'))$$, 'urgence vitale : entrée en salle sans attendre');
select pg_temp.login('00000000-0000-4000-8000-000000001007');
select throws_ok($$select public.sign_anesthesia_record(pg_temp.sid('AGOSSOU'), (pg_temp.anest('AGOSSOU')).updated_at)$$,
                 '22023', 'La feuille d''anesthésie se signe après la sortie de salle.', 'pas de signature en cours d''intervention');
select lives_ok($$select public.save_anesthesia_record(pg_temp.sid('AGOSSOU'), (pg_temp.anest('AGOSSOU')).updated_at,
                    null, 'Midazolam 2 mg (prémédication)')$$, 'prémédication notée sans type d''anesthésie');
select lives_ok($$select public.abort_surgery(pg_temp.sid('AGOSSOU'), 'Transfert vers le CNHU', 'TRANSFER')$$,
                'intervention interrompue avant l''anesthésie');
select throws_ok($$select public.sign_anesthesia_record(pg_temp.sid('AGOSSOU'), (pg_temp.anest('AGOSSOU')).updated_at)$$,
                 '22023', 'Indiquez le type d''anesthésie et les médicaments avant de signer.',
                 'médicaments notés : le type d''anesthésie est exigé');

-- ---------------------------------------------------------------------------
-- Annulation
-- ---------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001008');
select throws_ok($$select public.cancel_surgery(pg_temp.sid('HOUNKPÈ'), 'Accouchement par voie basse')$$, '42501',
                 'Vous n''avez pas le droit d''annuler cette intervention.',
                 'la demandeuse ne peut plus annuler une intervention programmée');
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select throws_ok($$select public.cancel_surgery(pg_temp.sid('HOUNKPÈ'), ' ')$$, '22023',
                 'Indiquez le motif de l''annulation.', 'motif obligatoire');
select lives_ok($$select public.cancel_surgery(pg_temp.sid('HOUNKPÈ'), 'Accouchement par voie basse')$$,
                'le chirurgien annule la césarienne');
select throws_ok($$select public.cancel_surgery(pg_temp.sid('AGOSSOU'), 'Erreur')$$, '22023',
                 'Cette intervention a commencé, est terminée ou déjà annulée.', 'pas d''annulation une fois commencée');
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select lives_ok($$select public.request_surgery(pg_temp.pid('KPADONOU'), '00000000-0000-4000-8000-000000000101',
                                                pg_temp.proc('HYDRO'), 'ELECTIVE', 'Hydrocèle')$$, 'nouvelle demande du médecin');
select lives_ok($$select public.cancel_surgery(pg_temp.sid('KPADONOU'), 'Demande faite par erreur')$$,
                'le médecin retire sa propre demande non programmée');

-- ---------------------------------------------------------------------------
-- Contrôles complémentaires : césarienne, patient déjà au bloc, urgence vitale « inapte »,
-- heures saisies après coup, intervention interrompue.
-- ---------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select throws_ok($$select public.request_surgery(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                                 pg_temp.proc('CESAR'), 'URGENT', 'Erreur de dossier')$$, '22023',
                 'Une césarienne ne concerne qu''une patiente.', 'pas de césarienne pour un homme');
select lives_ok($$select public.request_surgery(pg_temp.pid('TOSSOU'), '00000000-0000-4000-8000-000000000101',
                                                pg_temp.proc('HERNIE'), 'ELECTIVE', 'Hernie inguinale')$$, 'demande de cure de hernie');
select lives_ok($$select public.schedule_surgery(pg_temp.sid('TOSSOU'), (pg_temp.surg('TOSSOU')).updated_at,
                    pg_temp.room('BLOC-4'), now() + interval '3 days', 60, '00000000-0000-4000-8000-000000001013',
                    '00000000-0000-4000-8000-000000001007')$$, 'programmée avec le second chirurgien');
select lives_ok($$select public.request_surgery(pg_temp.pid('TOSSOU'), '00000000-0000-4000-8000-000000000101',
                                                pg_temp.proc('PARAGE'), 'EMERGENCY', 'Plaie profonde')$$, 'urgence vitale pour le même patient');
select throws_ok($$select pg_temp.schedule('TOSSOU', 'BLOC-5', now() + interval '3 days 30 minutes')$$, '22023',
                 'Ce patient a déjà une intervention sur ce créneau.', 'un patient ne peut pas être dans deux salles');
select lives_ok($$select public.schedule_surgery(pg_temp.sid('TOSSOU'), (pg_temp.surg('TOSSOU')).updated_at,
                    pg_temp.room('BLOC-5'), now(), 60, '00000000-0000-4000-8000-000000001013',
                    '00000000-0000-4000-8000-000000001007')$$, 'urgence programmée tout de suite avec le second chirurgien');
select pg_temp.login('00000000-0000-4000-8000-000000001007');
select lives_ok($$select public.record_anesthesia_assessment(pg_temp.sid('TOSSOU'), 5, 3, false, 'UNFIT', null, null, null,
                                                             null, 'Instabilité hémodynamique')$$, 'anesthésiste : inapte');
select throws_ok($$select public.start_surgery(pg_temp.sid('TOSSOU'))$$, '22023',
                 'La consultation pré-anesthésique doit déclarer le patient apte avant l''entrée en salle.',
                 'urgence vitale : jamais contre un avis « inapte »');
select lives_ok($$select public.record_anesthesia_assessment(pg_temp.sid('TOSSOU'), 4, 3, false, 'FIT', null, null, null,
                                                            null, 'Risque accepté : urgence vitale')$$, 'nouvel avis : apte');
select throws_ok($$select public.start_surgery(pg_temp.sid('TOSSOU'), now() - interval '30 minutes')$$, '22023',
                 'L''entrée en salle ne peut pas précéder la consultation pré-anesthésique.',
                 'entrée en salle antidatée avant l''avis « apte » refusée');
select throws_ok($$select public.start_surgery(pg_temp.sid('TOSSOU'), now() + interval '1 hour')$$, '22023',
                 'L''heure ne peut pas être dans le futur.', 'entrée en salle future refusée');
select lives_ok($$select public.start_surgery(pg_temp.sid('TOSSOU'), now() - interval '3 minutes')$$,
                'entrée en salle saisie après coup');
select throws_ok($$select public.complete_safety_check(pg_temp.sid('TOSSOU'), 'SIGN_IN', pg_temp.items('SIGN_IN'), null,
                                                       now() - interval '4 minutes')$$, '22023',
                 'Cette heure est antérieure à l''étape précédente.', 'check-list avant l''entrée en salle refusée');
select lives_ok($$select public.complete_safety_check(pg_temp.sid('TOSSOU'), 'SIGN_IN', pg_temp.items('SIGN_IN'), null,
                                                      now() - interval '2 minutes')$$, 'check-list saisie après coup');
select throws_ok($$select public.record_surgery_time(pg_temp.sid('TOSSOU'), 'ANESTHESIA_START', now() - interval '150 seconds')$$,
                 '22023', 'Cette heure est antérieure à l''étape précédente.',
                 'pas d''anesthésie antidatée avant la check-list');
select lives_ok($$select public.record_surgery_time(pg_temp.sid('TOSSOU'), 'ANESTHESIA_START', now() - interval '1 minute')$$,
                'début de l''anesthésie après la check-list');
select throws_ok($$select public.abort_surgery(pg_temp.sid('TOSSOU'), '', 'DECEASED')$$, '22023',
                 'Indiquez le motif de l''interruption (200 caractères au plus).', 'motif obligatoire pour interrompre');
select throws_ok($$select public.abort_surgery(pg_temp.sid('TOSSOU'), 'Arrêt', 'WARD', now() - interval '90 seconds')$$, '22023',
                 'Cette heure est antérieure à l''étape précédente.', 'sortie antidatée avant l''anesthésie refusée');
select lives_ok($$select public.abort_surgery(pg_temp.sid('TOSSOU'), 'Arrêt cardiaque à l''induction', 'DECEASED')$$,
                'intervention interrompue');
select is(array[(pg_temp.surg('TOSSOU')).status::text, (pg_temp.surg('TOSSOU')).aborted_reason::text,
                pg_temp.patient_status('TOSSOU')],
          array['COMPLETED', 'Arrêt cardiaque à l''induction', 'DECEASED'],
          'sortie de salle sans fermeture ; dossier du patient marqué décédé');
select throws_ok($$select public.sign_anesthesia_record(pg_temp.sid('TOSSOU'), (pg_temp.anest('TOSSOU')).updated_at)$$,
                 '22023', 'Indiquez le type d''anesthésie et les médicaments avant de signer.',
                 'anesthésie commencée : la feuille doit être remplie');
select pg_temp.login('00000000-0000-4000-8000-000000001013');
select throws_ok($$select public.start_surgery((select id from public.surgeries s where s.patient_id = pg_temp.pid('TOSSOU')
                                                and s.status = 'SCHEDULED'))$$, '22023', 'Ce patient est décédé.',
                 'les autres interventions d''un patient décédé ne commencent pas');

-- ---------------------------------------------------------------------------
-- Lecture et listes
-- ---------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001003');
select is((select count(*)::int from public.surgeries), 0, 'l''aide-soignant ne voit pas le bloc');
select throws_ok($$select * from public.surgery_staff('00000000-0000-4000-8000-000000000101')$$, '42501',
                 'Vous n''avez pas accès au bloc opératoire de cet établissement.', 'liste du personnel réservée au bloc');
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select is((select array_agg(user_id::text || ':' || is_surgeon || ':' || is_anesthetist order by user_id)
           from public.surgery_staff('00000000-0000-4000-8000-000000000101')),
          array['00000000-0000-4000-8000-000000001006:true:false', '00000000-0000-4000-8000-000000001007:false:true',
                '00000000-0000-4000-8000-000000001013:true:false'],
          'liste des chirurgiens et anesthésistes');
select pg_temp.login('00000000-0000-4000-8000-000000001001');
select is((select count(*)::int from public.audit_logs where module = 'surgery'), 0,
          'l''administrateur ne lit pas l''audit du bloc (pas de surgery.view)');

reset role;
select is((select count(*)::int from public.domain_events where event_type = 'surgery.closed'), 1, 'événement de clôture émis');

-- ---------------------------------------------------------------------------
-- Verrous en base (même sans passer par les fonctions)
-- ---------------------------------------------------------------------------
select throws_ok($$update public.surgeries set indication = 'X' where id = pg_temp.sid('DOSSOU')$$, '22023',
                 'Cette intervention est close ou annulée : ajoutez un avenant.', 'intervention close figée');
select throws_ok($$delete from public.surgeries where id = pg_temp.sid('AGOSSOU')$$, '22023',
                 'Une intervention ne s''efface pas : annulez-la.', 'intervention jamais effacée');
select throws_ok($$update public.anesthesia_assessments set asa_class = 1$$, '22023',
                 'Ce document est signé : il ne se modifie pas.', 'consultation pré-anesthésique figée');
select throws_ok($$delete from public.operative_reports$$, '22023',
                 'Ce document est signé : ajoutez un avenant.', 'compte rendu signé jamais effacé');
select throws_ok($$delete from public.surgery_team_members where surgery_id = pg_temp.sid('DOSSOU')$$, '22023',
                 'L''équipe d''une intervention terminée ne change plus.', 'équipe figée après l''intervention');
select throws_ok($$truncate public.surgical_safety_checks cascade$$, '22023',
                 'Les données du bloc opératoire ne s''effacent pas en masse.', 'pas d''effacement en masse');

-- ---------------------------------------------------------------------------
-- Décès déclaré par erreur : corrigé par le chirurgien ou l'anesthésiste de l'intervention
-- ---------------------------------------------------------------------------
create function pg_temp.dead() returns uuid language sql security definer as $$
  select s.id from public.surgeries s where s.patient_id = pg_temp.pid('TOSSOU') and s.aborted_reason is not null
$$;
grant execute on function pg_temp.dead() to authenticated;
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select throws_ok($$select public.correct_surgery_death(pg_temp.dead(), 'Erreur', 'ICU')$$, '42501',
                 'Seuls le chirurgien et l''anesthésiste de l''intervention corrigent un décès.', 'un autre chirurgien ne corrige pas');
select pg_temp.login('00000000-0000-4000-8000-000000001007');
select throws_ok($$select public.correct_surgery_death(pg_temp.dead(), ' ', 'ICU')$$, '22023',
                 'Indiquez le motif de la correction (200 caractères au plus).', 'motif obligatoire');
select throws_ok($$select public.correct_surgery_death(pg_temp.dead(), 'Erreur', 'DECEASED')$$, '22023',
                 'Indiquez où est allé le patient à la sortie de salle.', 'vraie destination obligatoire');
-- Intervention close : tout reste figé, sauf cette correction.
reset role;
update public.surgeries set status = 'CLOSED', closed_at = now() where id = pg_temp.dead();
select throws_ok($$update public.surgeries set outcome_destination = 'ICU' where id = pg_temp.dead()$$, '22023',
                 'Cette intervention est close ou annulée : ajoutez un avenant.', 'close : pas de changement sans correction tracée');
-- Décès aussi déclaré ailleurs : il ne s'efface pas d'ici.
update public.surgeries set outcome_destination = 'DECEASED' where patient_id = pg_temp.pid('TOSSOU') and status = 'SCHEDULED';
set local role authenticated;
select throws_ok($$select public.correct_surgery_death(pg_temp.dead(), 'Erreur', 'ICU')$$, '22023',
                 'Le décès est aussi déclaré sur une autre intervention : il ne se corrige pas seulement ici.', 'décès déclaré à deux endroits');
reset role;
update public.surgeries set outcome_destination = null where patient_id = pg_temp.pid('TOSSOU') and status = 'SCHEDULED';
set local role authenticated;
select lives_ok($$select public.correct_surgery_death(pg_temp.dead(), 'Patient réanimé, erreur de saisie', 'ICU')$$,
                'l''anesthésiste corrige, même intervention close');
reset role;
select is((select array[s.outcome_destination::text, s.death_corrected_by::text, s.death_correction_reason::text, s.status::text,
                        pg_temp.patient_status('TOSSOU')] from public.surgeries s where s.id = pg_temp.dead()),
          array['ICU', '00000000-0000-4000-8000-000000001007', 'Patient réanimé, erreur de saisie', 'CLOSED', 'ACTIVE'],
          'destination, auteur et motif gardés ; dossier de nouveau actif');
set local role authenticated;
select throws_ok($$select public.correct_surgery_death(pg_temp.dead(), 'Encore', 'WARD')$$, '22023',
                 'Aucun décès n''est déclaré sur cette intervention.', 'une seule correction');

select * from finish();
rollback;
