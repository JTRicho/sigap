-- Maternité : grossesse, CPN (avec la file d'attente), admission, accouchement (voie basse,
-- jumeaux, mort-né, césarienne reliée au bloc), sortie, avenants, verrous, droits.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(160);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name and first_name not like 'Bébé%'
$$;
create function pg_temp.room(p_code text) returns uuid language sql security definer as $$
  select id from public.delivery_rooms where code = p_code
$$;
create function pg_temp.preg(p_last_name text) returns public.pregnancies language sql security definer as $$
  select g.* from public.pregnancies g where g.patient_id = pg_temp.pid(p_last_name)
  order by g.created_at desc, g.pregnancy_number desc limit 1
$$;
create function pg_temp.deliv(p_last_name text) returns public.deliveries language sql security definer as $$
  select d.* from public.deliveries d where d.patient_id = pg_temp.pid(p_last_name)
  order by d.created_at desc, d.delivery_number desc limit 1
$$;
create function pg_temp.baby(p_last_name text, p_order int default 1) returns public.newborns
language sql security definer as $$
  select n.* from public.newborns n where n.delivery_id = (pg_temp.deliv(p_last_name)).id and n.birth_order = p_order
$$;
create function pg_temp.patient_row(p_id uuid) returns public.patients language sql security definer as $$
  select * from public.patients where id = p_id
$$;
-- Un nouveau-né vivant, né maintenant.
create function pg_temp.live(p_sex text default 'F', p_weight int default 3200) returns jsonb language sql as $$
  select jsonb_build_object('born_at', now(), 'sex', p_sex, 'outcome', 'LIVE_BIRTH', 'birth_weight_g', p_weight,
                            'length_cm', 49.5, 'head_circumference_cm', 34, 'apgar_1', 8, 'apgar_5', 10)
$$;
-- Enregistre la naissance (terme 39 SA) avec les options courantes.
create function pg_temp.deliver(p_last_name text, p_mode text, p_babies jsonb, p_perineum text default null,
                                p_surgery uuid default null, p_place text default 'FACILITY',
                                p_by uuid default null)
returns public.deliveries language sql as $$
  select public.record_delivery((pg_temp.deliv(p_last_name)).id, (pg_temp.deliv(p_last_name)).updated_at, p_mode,
                                p_babies, 39, p_place, p_surgery, p_perineum => p_perineum, p_delivered_by => p_by)
$$;
grant execute on function pg_temp.deliver(text, text, jsonb, text, uuid, text, uuid) to authenticated;
grant execute on function pg_temp.login(text), pg_temp.pid(text), pg_temp.room(text), pg_temp.preg(text),
  pg_temp.deliv(text), pg_temp.baby(text, int), pg_temp.patient_row(uuid), pg_temp.live(text, int) to authenticated;

select ok((select count(*) from public.delivery_rooms where is_active) = 5, '5 salles de naissance de démonstration');

set local role authenticated;

-- ---------------------------------------------------------------------------
-- Dossier de grossesse
-- ---------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select public.register_pregnancy(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
                                                    current_date - 70, null, 2, 1)$$, '42501',
                 'Vous n''avez pas le droit d''ouvrir un dossier de grossesse.',
                 'le médecin généraliste n''ouvre pas de dossier de grossesse');

select pg_temp.login('00000000-0000-4000-8000-000000001008');
select throws_ok($$select public.register_pregnancy(pg_temp.pid('DOSSOU'), '00000000-0000-4000-8000-000000000101',
                                                    current_date - 70, null, 2, 1)$$, '22023',
                 'Un dossier de grossesse ne concerne qu''une patiente.', 'jamais pour un homme');
select throws_ok($$select public.register_pregnancy(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
                                                    null, null, 2, 1)$$, '22023',
                 'Indiquez la date des dernières règles, le terme prévu ou l''âge gestationnel estimé.',
                 'DDR, terme ou âge estimé obligatoire');
select throws_ok($$select public.register_pregnancy(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
                                                    current_date + 3, null, 2, 1)$$, '22023',
                 'La date des dernières règles ne peut pas être dans le futur.', 'DDR future refusée');
select throws_ok($$select public.register_pregnancy(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
                                                    current_date - 70, null, 2, 2)$$, '22023',
                 'La parité doit être inférieure à la gestité (cette grossesse compte dans la gestité).',
                 'parité < gestité');
select throws_ok($$select public.register_pregnancy(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
                                                    current_date - 70, current_date - 70 + 100, 2, 1)$$, '22023',
                 'Le terme prévu doit tomber entre 29 et 45 semaines après les dernières règles.',
                 'terme incohérent avec la DDR');
select throws_ok($$select public.register_pregnancy(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
                                                    current_date - 70, null, 2, 1, 'LOW', null, null,
                                                    '00000000-0000-4000-8000-000000001005')$$, '22023',
                 'Choisissez comme référent une sage-femme ou un gynécologue de l''établissement.',
                 'le référent suit les grossesses');
select lives_ok($$select public.register_pregnancy(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
                                                   current_date - 70, null, 2, 1, 'LOW', 'Aucun', null,
                                                   '00000000-0000-4000-8000-000000001010')$$,
                'la sage-femme ouvre la grossesse (référent : le gynécologue)');
select matches((pg_temp.preg('HOUNKPÈ')).pregnancy_number, '^GRO-', 'numéro GRO attribué');
select is((pg_temp.preg('HOUNKPÈ')).expected_due_date, current_date - 70 + 280, 'terme calculé : DDR + 280 jours');
select is((pg_temp.preg('HOUNKPÈ')).status, 'ONGOING', 'grossesse en cours');
select is((pg_temp.preg('HOUNKPÈ')).registered_by, '00000000-0000-4000-8000-000000001008'::uuid, 'ouverte par la sage-femme');
select throws_ok($$select public.register_pregnancy(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
                                                    current_date - 70, null, 2, 1)$$, '22023',
                 'Cette patiente a déjà une grossesse en cours.', 'une seule grossesse en cours');

-- Lecture
select is((select count(*)::int from public.pregnancies), 1, 'la sage-femme voit la grossesse');
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select is((select count(*)::int from public.pregnancies), 1, 'le médecin la voit aussi (maternity.view)');
select pg_temp.login('00000000-0000-4000-8000-000000001004');
select is((select count(*)::int from public.pregnancies), 0, 'le caissier ne voit rien de clinique');
select is((select count(*)::int from public.delivery_rooms), 0, 'ni les salles de naissance');
select pg_temp.login('00000000-0000-4000-8000-000000001003');
select is((select count(*)::int from public.pregnancies), 0, 'l''aide-soignant non plus');

-- Modification (gynécologue), contrôle de version
select pg_temp.login('00000000-0000-4000-8000-000000001010');
select throws_ok($$select public.update_pregnancy((pg_temp.preg('HOUNKPÈ')).id, now() - interval '1 day',
                                                  current_date - 70, null, 2, 1, 'HIGH', 'HTA', null,
                                                  '00000000-0000-4000-8000-000000001010')$$, '40001',
                 'Ce dossier a été modifié entre-temps. Rechargez-le.', 'modification refusée sur une version périmée');
select lives_ok($$select public.update_pregnancy((pg_temp.preg('HOUNKPÈ')).id, (pg_temp.preg('HOUNKPÈ')).updated_at,
                                                 current_date - 72, null, 2, 1, 'HIGH', 'Hypertension', 'Suivi rapproché',
                                                 '00000000-0000-4000-8000-000000001010')$$,
                'le gynécologue corrige la DDR et passe le risque à élevé');
select is((pg_temp.preg('HOUNKPÈ')).expected_due_date, current_date - 72 + 280, 'terme recalculé depuis la nouvelle DDR');
select is((pg_temp.preg('HOUNKPÈ')).risk_level, 'HIGH', 'risque élevé');
select throws_ok($$select public.record_pregnancy_screening((pg_temp.preg('HOUNKPÈ')).id,
                    (pg_temp.preg('HOUNKPÈ')).updated_at, 'NOT_DONE', current_date, null, null, null, null)$$, '22023',
                 'VIH : une date seulement avec un résultat.', 'pas de date pour un test non fait');
select lives_ok($$select public.record_pregnancy_screening((pg_temp.preg('HOUNKPÈ')).id,
                    (pg_temp.preg('HOUNKPÈ')).updated_at, 'NEGATIVE', current_date - 20, 'NEGATIVE', current_date - 20,
                    'NOT_DONE', null)$$, 'dépistages VIH, AgHBs, syphilis notés');
select is((pg_temp.preg('HOUNKPÈ')).hiv_status, 'NEGATIVE', 'VIH négatif noté');

-- Écriture directe interdite
select throws_ok($$update public.pregnancies set risk_level = 'LOW'$$, '42501', null,
                 'pas de modification directe d''une grossesse');
select throws_ok($$insert into public.antenatal_visits (organization_id, facility_id, pregnancy_id, patient_id,
                     visit_number, visited_at, author_id) values ('00000000-0000-4000-8000-000000000001',
                     '00000000-0000-4000-8000-000000000101', (pg_temp.preg('HOUNKPÈ')).id, pg_temp.pid('HOUNKPÈ'), 1,
                     now(), '00000000-0000-4000-8000-000000001010')$$, '42501', null,
                 'pas d''insertion directe d''une CPN');

-- ---------------------------------------------------------------------------
-- CPN
-- ---------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select public.record_antenatal_visit((pg_temp.preg('HOUNKPÈ')).id)$$, '42501',
                 'Vous n''avez pas le droit de faire une consultation prénatale.', 'le médecin ne fait pas de CPN');

select pg_temp.login('00000000-0000-4000-8000-000000001008');
select throws_ok($$select public.record_antenatal_visit((pg_temp.preg('HOUNKPÈ')).id, p_systolic_bp => 120)$$, '22023',
                 'Tension : indiquez les deux chiffres (maxima et minima).', 'tension : deux chiffres');
select throws_ok($$select public.record_antenatal_visit((pg_temp.preg('HOUNKPÈ')).id, p_systolic_bp => 80,
                                                        p_diastolic_bp => 90)$$, '22023',
                 'Tension invalide.', 'maxima > minima');
select throws_ok($$select public.record_antenatal_visit((pg_temp.preg('HOUNKPÈ')).id, p_fetal_heart_rate => 300)$$,
                 '22023', 'Bruits du cœur fœtal : entre 60 et 220 battements par minute.', 'BCF plausibles');
select throws_ok($$select public.record_antenatal_visit((pg_temp.preg('HOUNKPÈ')).id, p_visited_at => now() + interval '1 hour')$$,
                 '22023', 'Date de la consultation : l''heure ne peut pas être dans le futur.', 'pas de CPN future');
select throws_ok($$select public.record_antenatal_visit((pg_temp.preg('HOUNKPÈ')).id, p_next_visit_date => current_date)$$,
                 '22023', 'Prochain rendez-vous : après la consultation, dans les 4 mois.', 'rendez-vous après la CPN');
select lives_ok($$select public.record_antenatal_visit((pg_temp.preg('HOUNKPÈ')).id, now() - interval '3 days', 64.5,
                                                       120, 80, 12, 145, 'CEPHALIC', true, false, 'RAS',
                                                       current_date + 28)$$, 'CPN 1 notée (3 jours plus tôt)');
select lives_ok($$select public.record_antenatal_visit((pg_temp.preg('HOUNKPÈ')).id, p_weight_kg => 65,
                                                       p_risk_level => 'HIGH')$$, 'CPN 2 notée');
select is((select array_agg(visit_number order by visit_number) from public.antenatal_visits
           where pregnancy_id = (pg_temp.preg('HOUNKPÈ')).id), array[1, 2]::smallint[], 'rangs 1 et 2');
select ok((select gestational_age_days from public.antenatal_visits
           where pregnancy_id = (pg_temp.preg('HOUNKPÈ')).id and visit_number = 2) between 71 and 73,
          'âge gestationnel calculé depuis la DDR (~10 SA)');
select throws_ok($$update public.antenatal_visits set notes = 'x'$$, '42501', null, 'CPN non modifiable par l''API');

-- CPN dans le circuit : venue → constantes → caisse → poste de consultation, terminé par la CPN.
reset role;
insert into public.encounters (organization_id, facility_id, patient_id, encounter_number, arrival_date, daily_number, status)
values ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', pg_temp.pid('HOUNKPÈ'),
        'VIS-TEST-901', current_date, 901, 'OPEN');
insert into public.queue_tickets (organization_id, facility_id, encounter_id, patient_id, queue_id, status,
                                  called_at, started_at)
select e.organization_id, e.facility_id, e.id, e.patient_id, q.id, 'IN_SERVICE', now(), now()
from public.encounters e, public.queues q
where e.daily_number = 901 and q.code = 'CONSULTATION';
create function pg_temp.enc() returns uuid language sql security definer as $$
  select id from public.encounters where daily_number = 901
$$;
create function pg_temp.ticket() returns uuid language sql security definer as $$
  select id from public.queue_tickets where encounter_id = pg_temp.enc()
$$;
grant execute on function pg_temp.enc(), pg_temp.ticket() to authenticated;
set local role authenticated;

select pg_temp.login('00000000-0000-4000-8000-000000001008');
reset role;
update public.queue_tickets set status = 'WAITING', called_at = null, started_at = null where id = pg_temp.ticket();
set local role authenticated;
select throws_ok($$select public.record_antenatal_visit((pg_temp.preg('HOUNKPÈ')).id, p_encounter_id => pg_temp.enc())$$,
                 '22023', 'La patiente n''est pas au poste de consultation : appelez-la depuis la file.',
                 'CPN liée à une venue : seulement au poste de consultation');
reset role;
update public.queue_tickets set status = 'IN_SERVICE', called_at = now(), started_at = now() where id = pg_temp.ticket();
set local role authenticated;
select throws_ok($$select public.complete_ticket(pg_temp.ticket())$$, '22023',
                 'La consultation n''est pas encore signée : utilisez « Consulter ».',
                 'le passage ne se termine pas sans CPN ni consultation');
select throws_ok($$select public.record_antenatal_visit((pg_temp.preg('HOUNKPÈ')).id,
                                                        p_encounter_id => '00000000-0000-4000-8000-0000000000ff')$$,
                 '22023', 'Cette venue n''est pas en cours pour cette patiente.', 'venue d''une autre patiente refusée');
select throws_ok($$select public.record_antenatal_visit((pg_temp.preg('HOUNKPÈ')).id, p_urine_protein => '4+',
                                                        p_encounter_id => pg_temp.enc())$$, '22023',
                 'Protéinurie : négative, traces, 1+, 2+ ou 3+.', 'protéinurie à la bandelette');
select lives_ok($$select public.record_antenatal_visit((pg_temp.preg('HOUNKPÈ')).id, p_weight_kg => 65.5,
                                                       p_urine_protein => 'TRACE',
                                                       p_encounter_id => pg_temp.enc())$$, 'CPN 3 notée pendant la venue');
select throws_ok($$select public.record_antenatal_visit((pg_temp.preg('HOUNKPÈ')).id, p_encounter_id => pg_temp.enc())$$,
                 '22023', 'Une consultation prénatale est déjà notée pour cette venue.', 'une CPN par venue');
select lives_ok($$select public.complete_ticket(pg_temp.ticket())$$, 'la CPN termine le passage au poste de consultation');
reset role;
select is((select status from public.encounters where id = pg_temp.enc()), 'COMPLETED', 'la venue est terminée');
update public.encounters set status = 'OPEN', closed_at = null where id = pg_temp.enc();
select throws_ok($$update public.encounters set status = 'CANCELLED', cancel_reason = 'test', closed_at = now()
                   where id = pg_temp.enc()$$, '22023',
                 'Une consultation prénatale a été notée pendant cette venue : elle ne peut plus être annulée.',
                 'une venue avec CPN ne s''annule pas');
update public.encounters set status = 'COMPLETED', closed_at = now() where id = pg_temp.enc();
set local role authenticated;

-- ---------------------------------------------------------------------------
-- Admission en salle de naissance
-- ---------------------------------------------------------------------------
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select public.admit_for_delivery(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101')$$,
                 '42501', 'Vous n''avez pas le droit d''admettre une patiente en salle de naissance.',
                 'le médecin n''admet pas en salle de naissance');

select pg_temp.login('00000000-0000-4000-8000-000000001008');
select throws_ok($$select public.admit_for_delivery(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
                                                    p_gravida => 3, p_parity => 1)$$, '22023',
                 'Cette patiente a déjà un dossier de grossesse : corrigez-le depuis son dossier.',
                 'pas de second dossier à l''admission');
select throws_ok($$select public.admit_for_delivery(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
                                                    p_labor_started_at => now() + interval '1 hour')$$, '22023',
                 'Début du travail : au plus tard à l''admission (notez-le ensuite sinon).', 'début du travail futur refusé');
select lives_ok($$select public.admit_for_delivery(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
                                                   pg_temp.room('SN-1'), now() - interval '3 hours',
                                                   now() - interval '5 hours', 'Contractions régulières')$$,
                'admission en salle 1 (travail commencé 2 h avant)');
select matches((pg_temp.deliv('HOUNKPÈ')).delivery_number, '^ACC-', 'numéro ACC attribué');
select is((pg_temp.deliv('HOUNKPÈ')).pregnancy_id, (pg_temp.preg('HOUNKPÈ')).id, 'rattachée à la grossesse suivie');
select throws_ok($$select public.admit_for_delivery(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101')$$,
                 '22023', 'Cette patiente est déjà admise en salle de naissance.', 'pas deux admissions à la fois');

-- Femme arrivée en travail sans dossier : l'admission ouvre la grossesse ; salle occupée refusée.
select throws_ok($$select public.admit_for_delivery(pg_temp.pid('ADJOVI'), '00000000-0000-4000-8000-000000000101',
                                                    pg_temp.room('SN-1'))$$, '22023',
                 'Cette salle de naissance est occupée.', 'salle occupée refusée');
select lives_ok($$select public.admit_for_delivery(pg_temp.pid('ADJOVI'), '00000000-0000-4000-8000-000000000101',
                                                   pg_temp.room('SN-2'), p_gravida => 4, p_parity => 3)$$,
                'admission sans dossier : grossesse ouverte au passage');
select is((pg_temp.preg('ADJOVI')).status, 'ONGOING', 'grossesse créée à l''admission');
select is((pg_temp.preg('ADJOVI')).gravida, 4::smallint, 'avec la gestité donnée');
select ok((pg_temp.preg('ADJOVI')).lmp_date is null and (pg_temp.preg('ADJOVI')).expected_due_date is null,
          'DDR et terme inconnus acceptés à l''admission');

-- Changement de salle, puis faux travail (annulation)
select throws_ok($$select public.update_labor((pg_temp.deliv('ADJOVI')).id, (pg_temp.deliv('ADJOVI')).updated_at,
                                              pg_temp.room('SN-1'), null, null)$$, '22023',
                 'Cette salle de naissance est occupée.', 'pas de déménagement dans une salle occupée');
select lives_ok($$select public.update_labor((pg_temp.deliv('ADJOVI')).id, (pg_temp.deliv('ADJOVI')).updated_at,
                                             pg_temp.room('SN-3'), null, 'Transférée en salle 3')$$, 'changement de salle');
select is((pg_temp.deliv('ADJOVI')).delivery_room_id, pg_temp.room('SN-3'), 'nouvelle salle notée');
select throws_ok($$select public.cancel_delivery_admission((pg_temp.deliv('ADJOVI')).id, 'FALSE_LABOR', '  ')$$, '22023',
                 'Indiquez le motif de l''annulation.', 'motif d''annulation obligatoire');
select throws_ok($$select public.cancel_delivery_admission((pg_temp.deliv('ADJOVI')).id, null, 'x')$$, '22023',
                 'Indiquez pourquoi l''admission se termine sans naissance.', 'type de fin obligatoire');
select lives_ok($$select public.cancel_delivery_admission((pg_temp.deliv('ADJOVI')).id, 'FALSE_LABOR', 'Faux travail')$$,
                'faux travail : admission annulée');
select is((pg_temp.preg('ADJOVI')).status, 'ONGOING', 'la grossesse reste en cours');
select lives_ok($$select public.admit_for_delivery(pg_temp.pid('ADJOVI'), '00000000-0000-4000-8000-000000000101',
                                                   pg_temp.room('SN-3'))$$, 'nouvelle admission après un faux travail');
select is((pg_temp.deliv('ADJOVI')).pregnancy_id, (pg_temp.preg('ADJOVI')).id, 'même grossesse, nouvel accouchement');

-- ---------------------------------------------------------------------------
-- Accouchement par voie basse (une fille)
-- ---------------------------------------------------------------------------
select throws_ok($$select pg_temp.deliver('HOUNKPÈ', 'VAGINAL', jsonb_build_array(pg_temp.live()))$$, '22023',
                 'Indiquez l''état du périnée.', 'périnée obligatoire par voie basse');
select throws_ok($$select public.record_delivery((pg_temp.deliv('HOUNKPÈ')).id, (pg_temp.deliv('HOUNKPÈ')).updated_at,
                    'VAGINAL', jsonb_build_array(pg_temp.live()), null, p_perineum => 'INTACT')$$, '22023',
                 'Indiquez le terme à l''accouchement (20 à 45 semaines).', 'terme à l''accouchement obligatoire');
select throws_ok($$select pg_temp.deliver('HOUNKPÈ', 'VAGINAL', '[]'::jsonb, 'INTACT')$$, '22023',
                 'Enregistrez au moins un nouveau-né.', 'au moins un nouveau-né');
select throws_ok($$select pg_temp.deliver('HOUNKPÈ', 'VAGINAL', jsonb_build_array(pg_temp.live() - 'apgar_5'), 'INTACT')$$,
                 '22023', 'Nouveau-né 1 : indiquez l''Apgar à 1 et 5 minutes.', 'Apgar obligatoire pour un enfant né ici');
select throws_ok($$select pg_temp.deliver('HOUNKPÈ', 'VAGINAL', jsonb_build_array(pg_temp.live('X')), 'INTACT')$$,
                 '22023', 'Nouveau-né 1 : indiquez le sexe.', 'sexe M, F ou indéterminé');
select throws_ok($$select pg_temp.deliver('HOUNKPÈ', 'VAGINAL', jsonb_build_array(pg_temp.live('F', 9000)), 'INTACT')$$,
                 '22023', 'Nouveau-né 1 : poids entre 300 et 7 000 g.', 'poids plausible');
select throws_ok($$select pg_temp.deliver('HOUNKPÈ', 'VAGINAL', jsonb_build_array(pg_temp.live() || jsonb_build_object(
                    'born_at', now() - interval '6 hours')), 'INTACT')$$,
                 '22023', 'Nouveau-né 1 : la naissance précède le début du travail noté (corrigez-le si besoin).', 'naissance après le début du travail');
select throws_ok($$select pg_temp.deliver('HOUNKPÈ', 'VAGINAL', jsonb_build_array(pg_temp.live() || '{"apgar_1": "huit"}'),
                                          'INTACT')$$,
                 '22023', 'Nouveau-né 1 : une valeur est invalide.', 'valeur non numérique refusée proprement');
select throws_ok($$select pg_temp.deliver('HOUNKPÈ', 'VAGINAL', jsonb_build_array(pg_temp.live() || '{"born_at": "2026-12-13"}'),
                                          'INTACT')$$,
                 '22023', 'Nouveau-né 1 : heure invalide.', 'une date sans heure est refusée');
select throws_ok($$select pg_temp.deliver('HOUNKPÈ', 'VAGINAL', jsonb_build_array(pg_temp.live()), 'INTACT', null, 'HOME')$$,
                 '22023', 'Nouveau-né 1 : né après l''admission, donc dans l''établissement.',
                 'pas de naissance « à domicile » après l''admission');
select throws_ok($$select pg_temp.deliver('HOUNKPÈ', 'VAGINAL', jsonb_build_array(pg_temp.live() || '{"born_at": "hier"}'),
                                          'INTACT')$$,
                 '22023', 'Nouveau-né 1 : heure invalide.', 'heure illisible refusée proprement');
select throws_ok($$select pg_temp.deliver('HOUNKPÈ', 'VAGINAL', jsonb_build_array(pg_temp.live()), 'INTACT',
                                          gen_random_uuid())$$,
                 '22023', 'Seule une césarienne se rattache à une intervention du bloc.', 'pas d''intervention par voie basse');
select throws_ok($$select pg_temp.deliver('HOUNKPÈ', 'VAGINAL', jsonb_build_array(pg_temp.live()), 'INTACT', null,
                                          'FACILITY', '00000000-0000-4000-8000-000000001005')$$,
                 '22023', 'Accoucheur : choisissez une sage-femme ou un gynécologue de l''établissement.',
                 'l''accoucheur est une sage-femme ou un gynécologue');
select lives_ok($$select public.record_delivery((pg_temp.deliv('HOUNKPÈ')).id, (pg_temp.deliv('HOUNKPÈ')).updated_at,
                    'VAGINAL', jsonb_build_array(pg_temp.live('F', 3150) || '{"presentation": "CEPHALIC"}'), 39,
                    p_blood_loss_ml => 350, p_perineum => 'TEAR_1', p_oxytocin_given => true,
                    p_placenta_complete => true, p_notes => 'Délivrance complète',
                    p_delivered_by => '00000000-0000-4000-8000-000000001010')$$,
                'naissance saisie par la sage-femme (accouchement fait par le gynécologue)');
select is((pg_temp.deliv('HOUNKPÈ')).status, 'DELIVERED', 'accouchement : né');
select is((pg_temp.preg('HOUNKPÈ')).status, 'DELIVERED', 'grossesse : accouchée');
select is((pg_temp.deliv('HOUNKPÈ')).delivered_by, '00000000-0000-4000-8000-000000001010'::uuid, 'accoucheur choisi noté');
select is((pg_temp.deliv('HOUNKPÈ')).gestational_age_weeks, 39::smallint, 'terme à l''accouchement noté');
select ok((pg_temp.baby('HOUNKPÈ')).patient_id is not null, 'dossier patient créé pour le nouveau-né');
select matches((pg_temp.patient_row((pg_temp.baby('HOUNKPÈ')).patient_id)).patient_number, '^PAT-',
               'le nouveau-né a un numéro patient normal');
select is((pg_temp.patient_row((pg_temp.baby('HOUNKPÈ')).patient_id)).first_name, 'Bébé de Aïcha',
          'prénom provisoire « Bébé de <mère> »');
select is((pg_temp.patient_row((pg_temp.baby('HOUNKPÈ')).patient_id)).last_name, 'HOUNKPÈ', 'nom de la mère');
select is((pg_temp.patient_row((pg_temp.baby('HOUNKPÈ')).patient_id)).gender, 'F', 'sexe reporté sur le dossier');
select is((pg_temp.patient_row((pg_temp.baby('HOUNKPÈ')).patient_id)).birth_date,
          (now() at time zone 'Africa/Porto-Novo')::date, 'né aujourd''hui (heure de Porto-Novo)');
select lives_ok($$select public.record_pregnancy_screening((pg_temp.preg('HOUNKPÈ')).id,
                    (pg_temp.preg('HOUNKPÈ')).updated_at, 'NEGATIVE', current_date - 20, 'NEGATIVE', current_date - 20,
                    'NEGATIVE', current_date)$$, 'dépistage rendu après la naissance : noté avant la sortie');
select throws_ok($$select pg_temp.deliver('HOUNKPÈ', 'VAGINAL', jsonb_build_array(pg_temp.live()), 'INTACT')$$,
                 '22023', 'La naissance est déjà enregistrée, ou l''admission est close ou annulée.', 'pas deux fois');
select throws_ok($$select public.cancel_delivery_admission((pg_temp.deliv('HOUNKPÈ')).id, 'ERROR', 'erreur')$$, '22023',
                 'Seule une admission sans naissance enregistrée s''annule.', 'naissance enregistrée : plus d''annulation');
select throws_ok($$select public.admit_for_delivery(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
                                                    p_gravida => 3, p_parity => 2)$$, '22023',
                 'Cette patiente vient d''accoucher : enregistrez d''abord sa sortie.',
                 'pas de nouvelle admission avant la sortie (double clic)');
select throws_ok($$select public.register_pregnancy(pg_temp.pid('HOUNKPÈ'), '00000000-0000-4000-8000-000000000101',
                                                    null, null, 3, 2, p_estimated_weeks => 6)$$, '22023',
                 'Cette patiente vient d''accoucher : enregistrez d''abord sa sortie.',
                 'ni de nouvelle grossesse avant la sortie');
select lives_ok($$select public.admit_for_delivery(pg_temp.pid('AGOSSOU'), '00000000-0000-4000-8000-000000000101',
                                                   pg_temp.room('SN-1'), p_lmp_date => current_date - 270,
                                                   p_gravida => 1, p_parity => 0)$$,
                'la salle 1 est libre dès la naissance');
select throws_ok($$select public.record_antenatal_visit((pg_temp.preg('HOUNKPÈ')).id)$$, '22023',
                 'Cette grossesse est terminée : plus de consultation prénatale.', 'plus de CPN après l''accouchement');
select throws_ok($$select public.close_pregnancy((pg_temp.preg('HOUNKPÈ')).id, 'ENDED', 'x', 'OTHER')$$, '22023',
                 'Cette grossesse est déjà terminée.', 'une grossesse accouchée ne se clôt pas autrement');

-- Sortie, avec le devenir de l'enfant
select throws_ok($$select public.discharge_delivery((pg_temp.deliv('HOUNKPÈ')).id, (pg_temp.deliv('HOUNKPÈ')).updated_at,
                    'HOME', jsonb_build_array(jsonb_build_object('newborn_id', (pg_temp.baby('HOUNKPÈ')).id,
                                                                 'outcome', 'WITH_MOTHER')),
                    now() - interval '1 day')$$, '22023',
                 'La sortie ne peut pas précéder la naissance.', 'sortie après la naissance');
select throws_ok($$select public.discharge_delivery((pg_temp.deliv('HOUNKPÈ')).id, (pg_temp.deliv('HOUNKPÈ')).updated_at,
                                                    'HOME')$$, '22023',
                 'Indiquez le devenir du nouveau-né 1 (avec sa mère, transféré ou décédé).',
                 'devenir de chaque enfant né vivant obligatoire');
select lives_ok($$select public.discharge_delivery((pg_temp.deliv('HOUNKPÈ')).id, (pg_temp.deliv('HOUNKPÈ')).updated_at,
                   'HOME', jsonb_build_array(jsonb_build_object('newborn_id', (pg_temp.baby('HOUNKPÈ')).id,
                                                                'outcome', 'WITH_MOTHER')),
                   null, 'Mère et enfant en bonne santé')$$, 'sortie à domicile avec l''enfant');
select is((pg_temp.deliv('HOUNKPÈ')).status, 'CLOSED', 'dossier d''accouchement clos');
select is((pg_temp.baby('HOUNKPÈ')).discharge_outcome, 'WITH_MOTHER', 'devenir de l''enfant noté');
select throws_ok($$select public.discharge_delivery((pg_temp.deliv('HOUNKPÈ')).id, (pg_temp.deliv('HOUNKPÈ')).updated_at,
                                                    'HOME')$$, '22023',
                 'La sortie s''enregistre après la naissance, une seule fois.', 'une seule sortie');

-- Avenants
select lives_ok($$select public.add_maternity_addendum('DELIVERY', (pg_temp.deliv('HOUNKPÈ')).id,
                                                       'Pertes sanguines réévaluées à 400 ml.')$$,
                'avenant à l''accouchement clos');
select lives_ok($$select public.add_maternity_addendum('NEWBORN', (pg_temp.baby('HOUNKPÈ')).id,
                                                       'Vitamine K administrée.')$$, 'avenant au nouveau-né');
select lives_ok($$select public.add_maternity_addendum('ANTENATAL_VISIT',
                    (select id from public.antenatal_visits where visit_number = 1
                     and pregnancy_id = (pg_temp.preg('HOUNKPÈ')).id), 'Groupe sanguin : O+.')$$, 'avenant à une CPN');
select throws_ok($$select public.add_maternity_addendum('DELIVERY', (pg_temp.deliv('AGOSSOU')).id, 'x')$$, 'P0002',
                 'Ce document est introuvable.', 'pas d''avenant à une admission en cours (on modifie le dossier)');
select is((select count(*)::int from public.maternity_addenda), 3, 'trois avenants');
select pg_temp.login('00000000-0000-4000-8000-000000001005');
select throws_ok($$select public.add_maternity_addendum('NEWBORN', (pg_temp.baby('HOUNKPÈ')).id, 'x')$$, '42501',
                 'Vous n''avez pas le droit d''ajouter cet avenant.', 'le médecin n''ajoute pas d''avenant');
select pg_temp.login('00000000-0000-4000-8000-000000001008');

-- ---------------------------------------------------------------------------
-- Jumeaux dont un mort-né (ADJOVI), puis décès maternel à la sortie
-- ---------------------------------------------------------------------------
select throws_ok($$select pg_temp.deliver('ADJOVI', 'ASSISTED', jsonb_build_array(pg_temp.live('M', 2400),
                    jsonb_build_object('born_at', now(), 'sex', 'U', 'outcome', 'STILLBIRTH', 'birth_weight_g', 1900)),
                    'EPISIOTOMY')$$, '22023', 'Nouveau-né 2 : mort-né frais, macéré ou inconnu ?',
                 'type de mort-né obligatoire');
select throws_ok($$select pg_temp.deliver('ADJOVI', 'ASSISTED', jsonb_build_array(pg_temp.live('M', 2400),
                    pg_temp.live('F', 2300) || jsonb_build_object('born_at', now() - interval '10 minutes')),
                    'EPISIOTOMY')$$, '22023', 'Nouveau-né 2 : saisissez les enfants dans l''ordre de naissance.',
                 'jumeaux : dans l''ordre de naissance');
select lives_ok($$select public.record_delivery((pg_temp.deliv('ADJOVI')).id, (pg_temp.deliv('ADJOVI')).updated_at,
                    'ASSISTED', jsonb_build_array(pg_temp.live('M', 2400),
                      jsonb_build_object('born_at', now(), 'sex', 'U', 'outcome', 'STILLBIRTH', 'birth_weight_g', 1900,
                                         'stillbirth_type', 'MACERATED')),
                    36, p_blood_loss_ml => 900, p_perineum => 'EPISIOTOMY',
                    p_complications => 'Hémorragie de la délivrance')$$, 'jumeaux : un vivant, un mort-né macéré');
select is((pg_temp.patient_row((pg_temp.baby('ADJOVI', 1)).patient_id)).first_name, 'Bébé 1 de Félicité',
          'rang dans le prénom provisoire des jumeaux');
select ok((pg_temp.baby('ADJOVI', 2)).patient_id is null, 'pas de dossier patient pour un mort-né');
select throws_ok($$select public.discharge_delivery((pg_temp.deliv('ADJOVI')).id, (pg_temp.deliv('ADJOVI')).updated_at,
                    'DECEASED', jsonb_build_array(jsonb_build_object('newborn_id', (pg_temp.baby('ADJOVI', 1)).id,
                                                                     'outcome', 'WITH_MOTHER')))$$, '22023',
                 'Nouveau-né 1 : il ne peut pas sortir avec sa mère décédée.', 'pas de sortie avec une mère décédée');
select throws_ok($$select public.discharge_delivery((pg_temp.deliv('ADJOVI')).id, (pg_temp.deliv('ADJOVI')).updated_at,
                    'DECEASED', jsonb_build_array(
                      jsonb_build_object('newborn_id', (pg_temp.baby('ADJOVI', 1)).id, 'outcome', 'TRANSFERRED'),
                      jsonb_build_object('newborn_id', (pg_temp.baby('ADJOVI', 2)).id, 'outcome', 'TRANSFERRED')))$$,
                 '22023', 'Devenir des nouveau-nés : un enfant inconnu ou en double.', 'pas de devenir pour un mort-né');
select lives_ok($$select public.discharge_delivery((pg_temp.deliv('ADJOVI')).id, (pg_temp.deliv('ADJOVI')).updated_at,
                   'DECEASED', jsonb_build_array(jsonb_build_object('newborn_id', (pg_temp.baby('ADJOVI', 1)).id,
                                                                    'outcome', 'DECEASED')))$$,
                'décès maternel et néonatal déclarés à la sortie');
select is((pg_temp.patient_row(pg_temp.pid('ADJOVI'))).status, 'DECEASED', 'la fiche de la mère passe à décédée');
select is((pg_temp.patient_row((pg_temp.baby('ADJOVI', 1)).patient_id)).status, 'DECEASED',
          'la fiche de l''enfant décédé aussi');

-- ---------------------------------------------------------------------------
-- Césarienne reliée au bloc (AGOSSOU, admise plus haut)
-- ---------------------------------------------------------------------------
select throws_ok($$select pg_temp.deliver('AGOSSOU', 'CESAREAN', jsonb_build_array(pg_temp.live()))$$, '22023',
                 'Césarienne : choisissez l''intervention du bloc.', 'césarienne : intervention obligatoire');
select lives_ok($$select public.request_surgery(pg_temp.pid('AGOSSOU'), '00000000-0000-4000-8000-000000000101',
                    (select id from public.surgical_procedures where code = 'CESAR'), 'EMERGENCY',
                    'Souffrance fœtale aiguë')$$, 'la sage-femme demande la césarienne');
create function pg_temp.cesar() returns public.surgeries language sql security definer as $$
  select s.* from public.surgeries s where s.patient_id = pg_temp.pid('AGOSSOU') order by s.created_at desc limit 1
$$;
reset role;
grant execute on function pg_temp.cesar() to authenticated;
set local role authenticated;
select is((select count(*)::int from public.caesareans_for_delivery((pg_temp.deliv('AGOSSOU')).id)), 0,
          'pas encore de césarienne commencée');
select throws_ok($$select pg_temp.deliver('AGOSSOU', 'CESAREAN', jsonb_build_array(pg_temp.live()), null,
                                          (pg_temp.cesar()).id)$$,
                 '22023', 'Cette césarienne n''a pas commencé au bloc.', 'césarienne pas encore commencée');
select pg_temp.login('00000000-0000-4000-8000-000000001006');
select lives_ok($$select public.schedule_surgery((pg_temp.cesar()).id, (pg_temp.cesar()).updated_at,
                    (select id from public.operating_rooms where code = 'BLOC-1'), now(), 60,
                    '00000000-0000-4000-8000-000000001006', '00000000-0000-4000-8000-000000001007')$$,
                'le chirurgien programme la césarienne');
select lives_ok($$select public.start_surgery((pg_temp.cesar()).id)$$, 'la patiente entre au bloc (urgence vitale)');
select pg_temp.login('00000000-0000-4000-8000-000000001010');
select is((select surgery_id from public.caesareans_for_delivery((pg_temp.deliv('AGOSSOU')).id)), (pg_temp.cesar()).id,
          'la césarienne commencée est proposée');
select throws_ok($$select pg_temp.deliver('AGOSSOU', 'CESAREAN', jsonb_build_array(pg_temp.live()), 'INTACT',
                                          (pg_temp.cesar()).id)$$, '22023',
                 'Césarienne : pas d''état du périnée.', 'pas de périnée pour une césarienne');
select throws_ok($$select pg_temp.deliver('AGOSSOU', 'CESAREAN', jsonb_build_array(pg_temp.live()), null,
                                          (pg_temp.cesar()).id, 'HOME')$$, '22023',
                 'Une césarienne a lieu ici : lieu de naissance « dans l''établissement ».', 'césarienne : née ici');
select lives_ok($$select pg_temp.deliver('AGOSSOU', 'CESAREAN', jsonb_build_array(pg_temp.live('M', 3600)), null,
                                         (pg_temp.cesar()).id)$$,
                'le gynécologue enregistre la naissance par césarienne');
select is((pg_temp.deliv('AGOSSOU')).surgery_id, (pg_temp.cesar()).id, 'accouchement rattaché à l''intervention');
select is((pg_temp.deliv('AGOSSOU')).delivery_mode, 'CESAREAN', 'mode : césarienne');

-- ---------------------------------------------------------------------------
-- Grossesse arrêtée
-- ---------------------------------------------------------------------------
reset role;
insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date)
values ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'ZINSOU', 'Mariam', 'F',
        '1995-03-03');
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001008');
select lives_ok($$select public.register_pregnancy(pg_temp.pid('ZINSOU'), '00000000-0000-4000-8000-000000000101',
                                                   current_date - 60, null, 1, 0)$$, 'nouvelle grossesse');
select throws_ok($$select public.close_pregnancy((pg_temp.preg('ZINSOU')).id, 'ENDED', 'Saignements')$$, '22023',
                 'Indiquez comment la grossesse s''est arrêtée.', 'type d''arrêt obligatoire');
select throws_ok($$select public.close_pregnancy((pg_temp.preg('ZINSOU')).id, 'TRANSFERRED', '  ')$$, '22023',
                 'Indiquez le motif.', 'motif obligatoire');
select lives_ok($$select public.close_pregnancy((pg_temp.preg('ZINSOU')).id, 'ENDED', 'Fausse couche à 8 SA', 'MISCARRIAGE')$$,
                'fausse couche enregistrée');
select is((pg_temp.preg('ZINSOU')).status, 'ENDED', 'grossesse arrêtée');
select throws_ok($$select public.register_pregnancy(pg_temp.pid('ZINSOU'), '00000000-0000-4000-8000-000000000101',
                                                    current_date - 40, null, 2, 0, p_estimated_weeks => 6)$$, '22023',
                 'Âge gestationnel estimé : seulement si la DDR et le terme sont inconnus.', 'estimation ou DDR, pas les deux');
select lives_ok($$select public.register_pregnancy(pg_temp.pid('ZINSOU'), '00000000-0000-4000-8000-000000000101',
                                                   null, null, 2, 0, p_estimated_weeks => 20)$$,
                'DDR inconnue : ouverture avec l''âge gestationnel estimé');
select is((pg_temp.preg('ZINSOU')).expected_due_date, current_date + 140, 'terme estimé (20 SA aujourd''hui)');
select ok((pg_temp.preg('ZINSOU')).due_date_is_estimated, 'terme signalé comme estimé');

-- Admission par erreur : la grossesse qu'elle avait ouverte est annulée avec elle.
-- Référée en cours de travail : la grossesse passe à « suivie ailleurs ». Naissance à domicile : sans Apgar.
reset role;
insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'GBÈDO', 'Afi', 'F', '1992-01-01'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'SAGBO', 'Ella', 'F', '1993-01-01'),
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'HOUESSOU', 'Lucie', 'F', '1994-01-01');
set local role authenticated;
select pg_temp.login('00000000-0000-4000-8000-000000001008');
select lives_ok($$select public.admit_for_delivery(pg_temp.pid('GBÈDO'), '00000000-0000-4000-8000-000000000101')$$,
                'admission (grossesse ouverte au passage)');
select lives_ok($$select public.cancel_delivery_admission((pg_temp.deliv('GBÈDO')).id, 'ERROR', 'Mauvaise patiente')$$,
                'admission par erreur annulée');
select is((pg_temp.preg('GBÈDO')).status, 'CANCELLED', 'la grossesse ouverte par erreur est annulée');
select lives_ok($$select public.admit_for_delivery(pg_temp.pid('SAGBO'), '00000000-0000-4000-8000-000000000101')$$,
                'admission');
select lives_ok($$select public.cancel_delivery_admission((pg_temp.deliv('SAGBO')).id, 'REFERRED', 'Dystocie : CHU')$$,
                'référée en cours de travail');
select is((pg_temp.preg('SAGBO')).status, 'TRANSFERRED', 'grossesse suivie ailleurs');
select lives_ok($$select public.admit_for_delivery(pg_temp.pid('HOUESSOU'), '00000000-0000-4000-8000-000000000101',
                                                   p_admitted_at => now() - interval '1 hour')$$,
                'admission après une naissance à domicile');
select lives_ok($$select pg_temp.deliver('HOUESSOU', 'VAGINAL', jsonb_build_array(pg_temp.live('M', 3000)
                    - 'apgar_1' - 'apgar_5' || jsonb_build_object('born_at', to_char(now() at time zone 'Africa/Porto-Novo'
                    - interval '3 hours', 'YYYY-MM-DD HH24:MI'))), 'INTACT', null, 'HOME')$$,
                'née à domicile : Apgar facultatif, heure locale sans fuseau');
select ok(abs(extract(epoch from (pg_temp.baby('HOUESSOU')).born_at - (now() - interval '3 hours'))) < 120,
          'l''heure sans fuseau est lue à l''heure de Porto-Novo');

-- ---------------------------------------------------------------------------
-- Verrous en base (même pour le propriétaire des tables) et événements
-- ---------------------------------------------------------------------------
reset role;
select throws_ok($$update public.deliveries set blood_loss_ml = 1 where id = (pg_temp.deliv('HOUNKPÈ')).id$$, '22023',
                 'Ce dossier d''accouchement est clos ou annulé : ajoutez un avenant.', 'accouchement clos figé');
select throws_ok($$update public.newborns set birth_weight_g = 3000$$, '22023',
                 'Ce document est signé : il ne se modifie pas (ajoutez un avenant).', 'nouveau-né figé');
select throws_ok($$delete from public.antenatal_visits$$, '22023',
                 'Ce document est signé : il ne se modifie pas (ajoutez un avenant).', 'CPN jamais effacée');
select throws_ok($$update public.pregnancies set notes = 'x' where id = (pg_temp.preg('HOUNKPÈ')).id$$, '22023',
                 'Cette grossesse est terminée : ajoutez un avenant.', 'grossesse terminée figée');
select throws_ok($$truncate public.newborns cascade$$, '22023',
                 'Les données de la maternité ne s''effacent pas en masse.', 'pas d''effacement en masse');
select is_empty($$select 1 from public.domain_events
                  where event_type like any (array['pregnancy.%', 'delivery.%', 'antenatal_visit.%', 'maternity.%'])
                    and (payload::text ~* 'aïcha|hounkp|bébé|souffrance|fausse')$$,
                'les événements de la maternité ne portent ni nom ni donnée médicale');
select ok((select count(*) from public.audit_logs where module = 'maternity') > 0, 'la maternité est auditée');

select * from finish();
rollback;
