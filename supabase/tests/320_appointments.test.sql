-- Rendez-vous : horaires, absences, prise (points à confirmer), confirmation, déplacement,
-- annulation, absents, arrivée (venue), file d'attente, contrôles à programmer, droits, verrous.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(171);

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'),
                                      'role', 'authenticated')::text, true)
$$;
create function pg_temp.uid(p_n int) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'))::uuid
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name
$$;
create function pg_temp.sid(p_code text) returns uuid language sql security definer as $$
  select id from public.services where code = p_code and facility_id = pg_temp.fac()
$$;
create function pg_temp.qid(p_code text) returns uuid language sql security definer as $$
  select id from public.queues where code = p_code and facility_id = pg_temp.fac()
$$;
-- Un lundi à venir (au moins une semaine plus tard), et une heure de ce lundi au Bénin.
create function pg_temp.monday() returns date language sql as $$
  select (date_trunc('week', now() at time zone 'Africa/Porto-Novo') + interval '14 days')::date
$$;
create function pg_temp.at(p_time time) returns timestamptz language sql as $$
  select (pg_temp.monday() + p_time) at time zone 'Africa/Porto-Novo'
$$;
-- Dernier rendez-vous créé pour ce patient, et son statut réel (lus sans RLS). now() ne bouge pas
-- pendant le test : le numéro départage.
create function pg_temp.rdv(p_last_name text) returns public.appointments language sql security definer as $$
  select a.* from public.appointments a where a.patient_id = pg_temp.pid(p_last_name)
  order by a.appointment_number desc limit 1
$$;
create function pg_temp.state(p_last_name text) returns text language sql security definer as $$
  select app.appointment_state(pg_temp.rdv(p_last_name))
$$;
create function pg_temp.absence() returns uuid language sql security definer as $$
  select id from public.practitioner_absences limit 1
$$;
create function pg_temp.agenda_at(p_n int) returns timestamptz language sql security definer as $$
  select updated_at from public.practitioner_agendas where practitioner_id = pg_temp.uid(p_n)
$$;
-- Rendez-vous d'aujourd'hui à minuit (l'heure est donc passée) : book_appointment refuse le passé.
create function pg_temp.today(p_last_name text, p_n int) returns void language sql security definer as $$
  insert into public.appointments (organization_id, facility_id, patient_id, practitioner_id, service_id, starts_at, ends_at, reason)
  select '00000000-0000-4000-8000-000000000001', pg_temp.fac(), pg_temp.pid(p_last_name), pg_temp.uid(p_n), pg_temp.sid('CONS'),
         d.at, d.at + interval '20 minutes', 'Essai'
  from (select date_trunc('day', now() at time zone 'Africa/Porto-Novo') at time zone 'Africa/Porto-Novo' as at) d
$$;
-- Envoie le patient directement à la file du médecin (constantes et caisse testées ailleurs).
create function pg_temp.to_consultation(p_last_name text) returns void language sql security definer as $$
  update public.queue_tickets set queue_id = pg_temp.qid('CONSULTATION'), requeued_at = clock_timestamp()
  where patient_id = pg_temp.pid(p_last_name) and status = 'WAITING'
$$;
create function pg_temp.hint(p_sql text) returns text language plpgsql as $$
declare
  v_hint text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_hint = pg_exception_hint;
  return v_hint;
end;
$$;
create function pg_temp.consult(p_ticket uuid, p_follow_up date) returns void language plpgsql as $$
declare
  c public.consultations := public.start_consultation(p_ticket);
begin
  c := public.save_consultation_draft(c.id, c.updated_at, 'Motif', null, null, p_follow_up,
         jsonb_build_array(jsonb_build_object('free_text', 'Bilan', 'diagnosis_type', 'PRIMARY')));
  perform public.sign_consultation(c.id, c.updated_at, p_ticket);
end;
$$;

-- Les fonctions d'aide ci-dessus sont appelées sous le rôle authenticated.
do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p
           where p.pronamespace = pg_my_temp_schema() and p.proname in
             ('login', 'uid', 'fac', 'pid', 'sid', 'qid', 'monday', 'at', 'rdv', 'state', 'absence', 'agenda_at', 'today',
              'to_consultation', 'hint', 'consult') loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- Droits et horaires de démonstration ------------------------------------------------
select is((select array_agg(r.code::text order by r.code) from public.role_permissions rp join public.roles r on r.id = rp.role_id join public.permissions p on p.id = rp.permission_id where p.code = 'appointment.manage_own'), array['CHIRURGIEN', 'GYNECOLOGUE', 'MEDECIN_GENERALISTE', 'SAGE_FEMME'], 'quatre rôles reçoivent sur rendez-vous');
set local role authenticated;
-- Accueil : praticiens et créneaux --------------------------------------
select pg_temp.login(2);
select is((select count(*)::int from public.bookable_practitioners(pg_temp.fac())), 5, 'cinq praticiens reçoivent sur rendez-vous (ni urgentiste, ni anesthésiste)');
select is((select bool_and(can_manage) from public.bookable_practitioners(pg_temp.fac())), true, 'l''accueil gère tous les agendas');
select is((select jsonb_array_length(hours) from public.bookable_practitioners(pg_temp.fac()) where practitioner_id = pg_temp.uid(5)), 10, 'le généraliste a deux plages par jour, du lundi au vendredi');
select is((select count(*)::int from public.appointment_slots(pg_temp.uid(5), pg_temp.fac(), pg_temp.monday(), pg_temp.monday())), 21, 'un lundi : 12 créneaux le matin, 9 l''après-midi');
select is((select min(starts_at) from public.appointment_slots(pg_temp.uid(5), pg_temp.fac(), pg_temp.monday(), pg_temp.monday())), pg_temp.at('08:00'), 'le premier créneau est à 8 h, heure du Bénin');
select is((select count(*)::int from public.appointment_slots(pg_temp.uid(5), pg_temp.fac(), pg_temp.monday() + 5, pg_temp.monday() + 6)), 0, 'aucun créneau le week-end');
select throws_ok($$select * from public.appointment_slots(pg_temp.uid(5), pg_temp.fac(), pg_temp.monday(), pg_temp.monday() + 60)$$, '22023', 'Choisissez une période de six semaines au plus.', 'une période trop longue est refusée');
-- Prise de rendez-vous --------------------------------------------------
select pg_temp.login(2);
select lives_ok($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('DOSSOU'), pg_temp.uid(5), pg_temp.at('08:00'), 'Contrôle', p_request_id => '30000000-0000-4000-8000-000000000001')$$, 'l''accueil donne un rendez-vous');
select matches((pg_temp.rdv('DOSSOU')).appointment_number::text, '^RDV-[0-9]{4}-[0-9]{6}$', 'il reçoit un numéro RDV');
select is((pg_temp.rdv('DOSSOU')).ends_at, pg_temp.at('08:20'), 'sa durée est celle de l''agenda');
select lives_ok($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('DOSSOU'), pg_temp.uid(5), pg_temp.at('08:00'), 'Contrôle', p_request_id => '30000000-0000-4000-8000-000000000001')$$, 'la même demande rejouée (double clic) est acceptée');
select is((select count(*)::int from public.appointments), 1, 'sans créer de second rendez-vous');
select throws_ok($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('DOSSOU'), pg_temp.uid(5), pg_temp.at('09:00'), 'Contrôle', p_request_id => '30000000-0000-4000-8000-000000000001')$$, '22023', 'Cette demande a déjà servi pour un autre rendez-vous. Rechargez la page.', 'le même identifiant ne sert pas à un autre rendez-vous');
select is((select array_agg(taken order by starts_at) from (select * from public.appointment_slots(pg_temp.uid(5), pg_temp.fac(), pg_temp.monday(), pg_temp.monday()) limit 2) s), array[true, false], 'le créneau est marqué pris');
select throws_ok($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('AGOSSOU'), pg_temp.uid(5), pg_temp.at('08:10'), 'Contrôle')$$, '22023', 'Le praticien a déjà un rendez-vous à cette heure.', 'une heure déjà prise demande une confirmation');
select is(pg_temp.hint($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('AGOSSOU'), pg_temp.uid(5), pg_temp.at('08:10'), 'Contrôle')$$), 'CONFIRM:SLOT_TAKEN', 'l''indice dit quoi confirmer');
select is(pg_temp.hint($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('DOSSOU'), pg_temp.uid(5), pg_temp.at('07:50'), 'Contrôle', p_confirmed => array['SLOT_TAKEN'])$$), 'CONFIRM:OUTSIDE_HOURS,SLOT_TAKEN,SAME_DAY', 'une confirmation ne vaut que pour les points déjà vus');
select lives_ok($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('AGOSSOU'), pg_temp.uid(5), pg_temp.at('08:10'), 'Contrôle', p_confirmed => array['SLOT_TAKEN'])$$, 'après confirmation, deux patients à la même heure');
select lives_ok($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('TOSSOU'), pg_temp.uid(5), pg_temp.at('08:30'), 'Contrôle')$$, 'un rendez-vous qui commence à la fin du précédent n''est pas un doublon');
select is(pg_temp.hint($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('HOUNKPÈ'), pg_temp.uid(5), pg_temp.at('11:50'), 'Contrôle')$$), 'CONFIRM:OUTSIDE_HOURS', 'un rendez-vous qui déborde de la plage est hors horaires');
select throws_ok($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('HOUNKPÈ'), pg_temp.uid(5), now() - interval '1 day', 'Contrôle')$$, '22023', 'Choisissez une date à venir, dans les deux ans.', 'pas de rendez-vous dans le passé');
select throws_ok($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('HOUNKPÈ'), pg_temp.uid(5), 'infinity', 'Contrôle')$$, '22023', 'Indiquez la date et l''heure du rendez-vous.', 'une date infinie est refusée');
select throws_ok($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('HOUNKPÈ'), pg_temp.uid(5), pg_temp.at('23:50'), 'Contrôle', p_duration_minutes => 30)$$, '22023', 'Le rendez-vous doit se terminer le même jour.', 'un rendez-vous ne passe pas minuit');
select throws_ok($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('HOUNKPÈ'), pg_temp.uid(5), pg_temp.at('10:00'), ' ')$$, '22023', 'Indiquez le motif.', 'le motif est obligatoire');
select throws_ok($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('HOUNKPÈ'), pg_temp.uid(5), pg_temp.at('10:00'), 'Contrôle', 'AUTRE')$$, '22023', 'Type de rendez-vous inconnu.', 'un type inconnu est refusé');
select throws_ok($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('DOSSOU'), pg_temp.uid(8), pg_temp.at('10:00'), 'Contrôle', 'ANTENATAL')$$, '22023', 'Une consultation prénatale concerne une patiente.', 'pas de CPN pour un homme');
select throws_ok($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('HOUNKPÈ'), pg_temp.uid(7), pg_temp.at('10:00'), 'Contrôle')$$, '22023', 'Ce praticien ne reçoit pas sur rendez-vous.', 'l''anesthésiste ne reçoit pas sur rendez-vous');
-- Un praticien ne gère que son agenda -----------------------------------
select pg_temp.login(5);
select lives_ok($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('HOUNKPÈ'), pg_temp.uid(5), pg_temp.at('10:00'), 'Contrôle', 'FOLLOW_UP')$$, 'le médecin donne un contrôle dans son agenda');
select throws_ok($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('HOUNKPÈ'), pg_temp.uid(6), pg_temp.at('16:00'), 'Contrôle')$$, '42501', 'Vous n''avez pas le droit de gérer les rendez-vous de ce praticien.', 'pas dans l''agenda d''un collègue');
select is((select array_agg(practitioner_id) from public.bookable_practitioners(pg_temp.fac()) where can_manage), array[pg_temp.uid(5)], 'il ne peut régler que ses horaires');
select is((select count(*)::int from public.list_appointments(pg_temp.fac(), pg_temp.monday(), pg_temp.monday())), 4, 'mais il voit tous les rendez-vous du jour');
select throws_ok($$select public.reschedule_appointment((pg_temp.rdv('HOUNKPÈ')).id, (pg_temp.rdv('HOUNKPÈ')).updated_at, pg_temp.uid(6), pg_temp.at('16:00'))$$, '42501', 'Vous n''avez pas le droit de gérer les rendez-vous de ce praticien.', 'il ne déplace pas son patient chez un collègue');
-- Un autre praticien ----------------------------------------------------
select pg_temp.login(6);
select throws_ok($$select public.cancel_appointment((pg_temp.rdv('HOUNKPÈ')).id, (pg_temp.rdv('HOUNKPÈ')).updated_at, 'CLINIC', 'Erreur')$$, '42501', 'Vous n''avez pas le droit de gérer les rendez-vous de ce praticien.', 'le chirurgien n''annule pas le rendez-vous du généraliste');
-- Caissier --------------------------------------------------------------
select pg_temp.login(4);
select throws_ok($$select * from public.list_appointments(pg_temp.fac(), pg_temp.monday(), pg_temp.monday())$$, '42501', 'Vous n''avez pas accès aux rendez-vous.', 'le caissier ne voit pas l''agenda');
select is((select count(*)::int from public.appointments), 0, 'ni la table');
select throws_ok($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('HOUNKPÈ'), pg_temp.uid(5), pg_temp.at('10:40'), 'Contrôle')$$, '42501', 'Vous n''avez pas le droit de gérer les rendez-vous de ce praticien.', 'et ne donne pas de rendez-vous');
select throws_ok($$select * from public.follow_ups_to_book(pg_temp.fac())$$, '42501', 'Vous n''avez pas le droit de programmer des contrôles.', 'ni la liste des contrôles');
-- Anesthésiste : lecture seule ------------------------------------------
select pg_temp.login(7);
select is((select count(*)::int from public.list_appointments(pg_temp.fac(), pg_temp.monday(), pg_temp.monday())), 4, 'il voit l''agenda');
select throws_ok($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('HOUNKPÈ'), pg_temp.uid(7), pg_temp.at('10:40'), 'Contrôle')$$, '42501', 'Vous n''avez pas le droit de gérer les rendez-vous de ce praticien.', 'sans pouvoir donner de rendez-vous');
-- Confirmer, modifier, déplacer, annuler --------------------------------
select pg_temp.login(2);
select throws_ok($$select public.confirm_appointment((pg_temp.rdv('DOSSOU')).id, now() - interval '1 hour')$$, '40001', 'Ce rendez-vous a été modifié entre-temps. Rechargez-le.', 'un écran périmé est refusé');
select lives_ok($$select public.confirm_appointment((pg_temp.rdv('DOSSOU')).id, (pg_temp.rdv('DOSSOU')).updated_at)$$, 'le patient confirme sa venue');
select is(pg_temp.state('DOSSOU'), 'CONFIRMED', 'le rendez-vous est confirmé');
select lives_ok($$select public.confirm_appointment((pg_temp.rdv('DOSSOU')).id, (pg_temp.rdv('DOSSOU')).updated_at, false)$$, 'une confirmation notée par erreur se retire');
select is(pg_temp.state('DOSSOU'), 'SCHEDULED', 'le rendez-vous redevient à confirmer');
select lives_ok($$select public.update_appointment((pg_temp.rdv('DOSSOU')).id, (pg_temp.rdv('DOSSOU')).updated_at, 'FOLLOW_UP', 'Tension', 'Vient avec sa fille')$$, 'on corrige le type, le motif et la remarque');
select is((pg_temp.rdv('DOSSOU')).reason::text, 'Tension', 'le motif est corrigé');
select lives_ok($$select public.confirm_appointment((pg_temp.rdv('DOSSOU')).id, (pg_temp.rdv('DOSSOU')).updated_at)$$, 'de nouveau confirmé');
select throws_ok($$select public.reschedule_appointment((pg_temp.rdv('DOSSOU')).id, (pg_temp.rdv('DOSSOU')).updated_at, pg_temp.uid(5), pg_temp.at('08:00'))$$, '22023', 'Choisissez une autre date, une autre heure, une autre durée ou un autre praticien.', 'déplacer à la même heure n''a pas de sens');
select lives_ok($$select public.reschedule_appointment((pg_temp.rdv('DOSSOU')).id, (pg_temp.rdv('DOSSOU')).updated_at, pg_temp.uid(5), pg_temp.at('08:10'), null, array['SLOT_TAKEN'])$$, 'on déplace de dix minutes : l''ancien rendez-vous ne se gêne pas lui-même');
select is(pg_temp.state('DOSSOU'), 'SCHEDULED', 'le nouveau rendez-vous est à confirmer');
select is((select a.status::text from public.appointments a where a.id = (pg_temp.rdv('DOSSOU')).rescheduled_from_id), 'RESCHEDULED', 'l''ancien reste, marqué déplacé');
select is((select previous_starts_at from public.list_appointments(pg_temp.fac(), p_appointment_id => (pg_temp.rdv('DOSSOU')).id)), pg_temp.at('08:00'), 'la fiche rappelle l''ancienne heure');
select throws_ok($$select public.cancel_appointment((pg_temp.rdv('DOSSOU')).rescheduled_from_id, now(), 'PATIENT', 'x')$$, '22023', 'Seul un rendez-vous à venir peut être annulé.', 'un rendez-vous déplacé ne s''annule plus');
select throws_ok($$select public.cancel_appointment((pg_temp.rdv('DOSSOU')).id, (pg_temp.rdv('DOSSOU')).updated_at, 'PATIENT', '')$$, '22023', 'Indiquez le motif.', 'annuler demande un motif');
select throws_ok($$select public.cancel_appointment((pg_temp.rdv('DOSSOU')).id, (pg_temp.rdv('DOSSOU')).updated_at, 'AUTRE', 'x')$$, '22023', 'Indiquez qui annule : le patient ou la clinique.', 'et qui annule');
select lives_ok($$select public.cancel_appointment((pg_temp.rdv('DOSSOU')).id, (pg_temp.rdv('DOSSOU')).updated_at, 'PATIENT', 'En voyage')$$, 'le patient annule');
select is(pg_temp.state('DOSSOU'), 'CANCELLED', 'le rendez-vous est annulé');
select throws_ok($$select public.mark_appointment_no_show((pg_temp.rdv('TOSSOU')).id, (pg_temp.rdv('TOSSOU')).updated_at)$$, '22023', 'L''heure du rendez-vous n''est pas encore passée.', 'pas d''absent avant l''heure');
select throws_ok($$select public.check_in_appointment((pg_temp.rdv('TOSSOU')).id, (pg_temp.rdv('TOSSOU')).updated_at)$$, '22023', 'Ce rendez-vous n''est pas prévu aujourd''hui : déplacez-le, ou ouvrez une venue sans rendez-vous.', 'l''arrivée se note le jour même');
-- Absences du praticien -------------------------------------------------
select pg_temp.login(2);
select lives_ok($$select public.add_practitioner_absence(pg_temp.uid(5), pg_temp.fac(), pg_temp.at('08:00'), pg_temp.at('09:00'), 'Formation')$$, 'l''accueil note une absence');
select throws_ok($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('HOUNKPÈ'), pg_temp.uid(5), pg_temp.at('08:40'), 'Contrôle', p_confirmed => array['SLOT_TAKEN','SAME_DAY','OUTSIDE_HOURS'])$$, '22023', 'Le praticien est absent à cette date. Choisissez un autre moment.', 'une absence ne se contourne pas');
select is((select array_agg(last_name order by starts_at, last_name) from public.list_appointments(pg_temp.fac(), pg_temp.monday(), pg_temp.monday()) where practitioner_absent), array['AGOSSOU', 'TOSSOU'], 'les rendez-vous déjà donnés sont signalés à déplacer');
select is((select count(*)::int from public.appointment_slots(pg_temp.uid(5), pg_temp.fac(), pg_temp.monday(), pg_temp.monday()) where absent), 3, 'les créneaux de l''absence sont marqués');
select throws_ok($$select public.add_practitioner_absence(pg_temp.uid(5), pg_temp.fac(), pg_temp.at('08:10'), pg_temp.at('08:50'))$$, '22023', 'Une absence est déjà notée sur cette période.', 'une absence déjà couverte n''est pas notée deux fois');
-- Le motif d'une absence reste discret ----------------------------------
select pg_temp.login(6);
select is((select count(*)::int from public.practitioner_absences), 0, 'un collègue ne lit pas les absences');
select throws_ok($$select public.cancel_practitioner_absence(pg_temp.absence())$$, 'P0002', 'Cette absence est introuvable.', 'ni ne les retire');
-- Le praticien concerné -------------------------------------------------
select pg_temp.login(5);
select is((select reason::text from public.practitioner_absences), 'Formation', 'le praticien lit la sienne');
select lives_ok($$select public.cancel_practitioner_absence(pg_temp.absence())$$, 'et la retire');
select throws_ok($$select public.cancel_practitioner_absence(pg_temp.absence())$$, '22023', 'Cette absence est déjà retirée.', 'une seule fois');
-- Horaires --------------------------------------------------------------
select pg_temp.login(5);
select lives_ok($$select public.save_practitioner_agenda(pg_temp.uid(5), pg_temp.fac(), pg_temp.sid('CONS'), 20, '[{"weekday": 1, "start": "08:00", "end": "12:00"}]', pg_temp.agenda_at(5), true)$$, 'le médecin règle ses horaires');
select is((select count(*)::int from public.appointment_slots(pg_temp.uid(5), pg_temp.fac(), pg_temp.monday(), pg_temp.monday() + 6)), 12, 'la semaine est remplacée');
select throws_ok($$select public.save_practitioner_agenda(pg_temp.uid(5), pg_temp.fac(), pg_temp.sid('CONS'), 20, '[{"weekday": 1, "start": "08:00", "end": "12:00"}]', null, true)$$, '40001', 'Ces horaires ont été modifiés entre-temps. Rechargez-les.', 'un écran périmé est refusé');
select throws_ok($$select public.save_practitioner_agenda(pg_temp.uid(6), pg_temp.fac(), pg_temp.sid('CONS'), 20, '[{"weekday": 1, "start": "08:00", "end": "12:00"}]', pg_temp.agenda_at(6), true)$$, '42501', 'Vous n''avez pas le droit de gérer les rendez-vous de ce praticien.', 'pas ceux d''un collègue');
select throws_ok($$select public.save_practitioner_agenda(pg_temp.uid(5), pg_temp.fac(), pg_temp.sid('CONS'), 20, '[{"weekday": 1, "start": "08:00", "end": "12:00"}, {"weekday": 1, "start": "11:00", "end": "13:00"}]', pg_temp.agenda_at(5), true)$$, '22023', 'Deux plages du même jour se chevauchent.', 'deux plages ne se chevauchent pas');
select throws_ok($$select public.save_practitioner_agenda(pg_temp.uid(5), pg_temp.fac(), pg_temp.sid('CONS'), 20, '[{"weekday": 1, "start": "08:00", "end": "08:10"}]', pg_temp.agenda_at(5), true)$$, '22023', 'Chaque plage doit durer au moins un rendez-vous (de 08:00 à 08:10).', 'une plage dure au moins un rendez-vous');
select throws_ok($$select public.save_practitioner_agenda(pg_temp.uid(5), pg_temp.fac(), pg_temp.sid('CONS'), 120, '[{"weekday": 1, "start": "23:00", "end": "23:55"}]', pg_temp.agenda_at(5), true)$$, '22023', 'Chaque plage doit durer au moins un rendez-vous (de 23:00 à 23:55).', 'même tard le soir (pas de retour à zéro à minuit)');
select throws_ok($$select public.save_practitioner_agenda(pg_temp.uid(5), pg_temp.fac(), pg_temp.sid('CONS'), 20, '[{"weekday": 8, "start": "08:00", "end": "12:00"}]', pg_temp.agenda_at(5), true)$$, '22023', 'Horaires : indiquez le jour, le début et la fin de chaque plage, par pas de 5 minutes.', 'un jour inconnu est refusé');
select throws_ok($$select public.save_practitioner_agenda(pg_temp.uid(5), pg_temp.fac(), pg_temp.sid('CAISSE'), 20, '[{"weekday": 1, "start": "08:00", "end": "12:00"}]', pg_temp.agenda_at(5), true)$$, '22023', 'Choisissez le service où le praticien reçoit.', 'la caisse n''est pas un service de consultation');
select throws_ok($$select public.save_practitioner_agenda(pg_temp.uid(5), pg_temp.fac(), pg_temp.sid('CONS'), 20, '[]', pg_temp.agenda_at(5), true)$$, '22023', 'Indiquez au moins une plage de consultation.', 'un agenda ouvert a des horaires');
select lives_ok($$select public.save_practitioner_agenda(pg_temp.uid(5), pg_temp.fac(), pg_temp.sid('CONS'), 20, '[]', pg_temp.agenda_at(5), false)$$, 'un agenda peut être fermé');
select throws_ok($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('HOUNKPÈ'), pg_temp.uid(5), pg_temp.at('11:00'), 'Contrôle')$$, '22023', 'Ce praticien n''a pas encore d''horaires de rendez-vous : enregistrez-les d''abord.', 'un agenda fermé ne prend plus de rendez-vous');
select lives_ok($$select public.save_practitioner_agenda(pg_temp.uid(5), pg_temp.fac(), pg_temp.sid('CONS'), 20, '[{"weekday": 1, "start": "08:00", "end": "12:00"}]', pg_temp.agenda_at(5), true)$$, 'puis rouvert');
-- Arrivée : la venue s’ouvre --------------------------------------------
select pg_temp.login(2);
select pg_temp.today('DOSSOU', 5); select pg_temp.today('AGOSSOU', 6); select pg_temp.today('HOUNKPÈ', 5); select pg_temp.today('TOSSOU', 5);
select lives_ok($$select public.mark_appointment_no_show((pg_temp.rdv('DOSSOU')).id, (pg_temp.rdv('DOSSOU')).updated_at)$$, 'un patient en retard est marqué absent');
select is(pg_temp.state('DOSSOU'), 'NO_SHOW', 'il est absent');
select lives_ok($$select public.check_in_appointment((pg_temp.rdv('DOSSOU')).id, (pg_temp.rdv('DOSSOU')).updated_at)$$, 'il arrive finalement le même jour');
select is(pg_temp.state('DOSSOU'), 'ARRIVED', 'il est arrivé');
select is((select q.code || '/' || e.reason from public.queue_tickets t join public.queues q on q.id = t.queue_id join public.encounters e on e.id = t.encounter_id where t.patient_id = pg_temp.pid('DOSSOU') and t.status = 'WAITING'), 'VITALS/Rendez-vous', 'il attend aux constantes ; la caisse ne lit pas le motif du rendez-vous');
select throws_ok($$select public.check_in_appointment((pg_temp.rdv('DOSSOU')).id, (pg_temp.rdv('DOSSOU')).updated_at)$$, '22023', 'L''arrivée de ce patient est déjà notée, ou le rendez-vous n''est plus valable.', 'on ne note pas deux arrivées');
select throws_ok($$select public.cancel_appointment((pg_temp.rdv('DOSSOU')).id, (pg_temp.rdv('DOSSOU')).updated_at, 'PATIENT', 'x')$$, '22023', 'Seul un rendez-vous à venir peut être annulé.', 'un patient arrivé ne s''annule plus ici');
select lives_ok($$select public.cancel_encounter((pg_temp.rdv('DOSSOU')).encounter_id, 'Reparti')$$, 'le patient repart : la venue est annulée');
select is(pg_temp.state('DOSSOU'), 'SCHEDULED', 'le rendez-vous redevient à venir');
select lives_ok($$select public.check_in_appointment((pg_temp.rdv('DOSSOU')).id, (pg_temp.rdv('DOSSOU')).updated_at)$$, 'il revient dans la journée');
select is(pg_temp.state('DOSSOU'), 'ARRIVED', 'avec une nouvelle venue');
select lives_ok($$select public.open_encounter(pg_temp.pid('HOUNKPÈ'), pg_temp.fac(), 'Contrôle')$$, 'un patient envoyé en file sans passer par son rendez-vous');
select lives_ok($$select public.check_in_appointment((pg_temp.rdv('HOUNKPÈ')).id, (pg_temp.rdv('HOUNKPÈ')).updated_at)$$, 'son arrivée relie la venue déjà ouverte');
select is((select count(*)::int from public.encounters where patient_id = pg_temp.pid('HOUNKPÈ')), 1, 'sans en créer une seconde');
select lives_ok($$select public.check_in_appointment((pg_temp.rdv('AGOSSOU')).id, (pg_temp.rdv('AGOSSOU')).updated_at)$$, 'un patient du chirurgien arrive');
-- Seul l’accueil note l’arrivée -----------------------------------------
select pg_temp.login(5);
select throws_ok($$select public.check_in_appointment((pg_temp.rdv('TOSSOU')).id, (pg_temp.rdv('TOSSOU')).updated_at)$$, '42501', 'Vous n''avez pas le droit de noter l''arrivée des patients.', 'pas le médecin');
-- File d’attente du médecin ---------------------------------------------
select pg_temp.login(5);
select pg_temp.to_consultation('AGOSSOU'); select pg_temp.to_consultation('DOSSOU');
select is((select appointment_practitioner_name from public.queue_board(pg_temp.fac()) where patient_id = pg_temp.pid('AGOSSOU')), 'Dr Adjovi Chirurgien', 'la file affiche le praticien attendu');
select is((select patient_id from public.call_next_ticket(pg_temp.qid('CONSULTATION'))), pg_temp.pid('DOSSOU'), 'le généraliste saute le patient du chirurgien, pourtant arrivé avant');
select lives_ok($$select public.start_ticket(t.id) from public.queue_tickets t where t.patient_id = pg_temp.pid('DOSSOU') and t.status = 'CALLED'$$, 'il reçoit le sien');
select is(pg_temp.state('DOSSOU'), 'IN_PROGRESS', 'le rendez-vous passe en consultation');
select lives_ok($$select pg_temp.consult((select t.id from public.queue_tickets t where t.patient_id = pg_temp.pid('DOSSOU') and t.status = 'IN_SERVICE'), pg_temp.monday() + 30)$$, 'il signe, avec un contrôle demandé');
select is(pg_temp.state('DOSSOU'), 'COMPLETED', 'le rendez-vous est terminé');
select is((public.call_next_ticket(pg_temp.qid('CONSULTATION'))).id, null, 'il ne reste que le patient du chirurgien : personne à appeler');
select lives_ok($$select public.requeue_ticket((public.call_ticket((select t.id from public.queue_tickets t where t.patient_id = pg_temp.pid('AGOSSOU') and t.status = 'WAITING'))).id)$$, 'il peut l''appeler par son nom');
-- Caissier : l’heure du rendez-vous dans la file ------------------------
select pg_temp.login(4);
select is((select appointment_at is not null from public.queue_board(pg_temp.fac()) where patient_id = pg_temp.pid('AGOSSOU')), true, 'il voit l''heure sans avoir accès à l''agenda');
-- Le chirurgien ---------------------------------------------------------
select pg_temp.login(6);
select is((select patient_id from public.call_next_ticket(pg_temp.qid('CONSULTATION'))), pg_temp.pid('AGOSSOU'), 'le chirurgien appelle son patient');
-- Contrôles à programmer ------------------------------------------------
select pg_temp.login(2);
select is((select last_name || '/' || practitioner_name || '/' || (due_date - pg_temp.monday()) from public.follow_ups_to_book(pg_temp.fac())), 'DOSSOU/Dr Mensah Généraliste/30', 'l''accueil voit le contrôle demandé');
-- Contrôles d’un collègue -----------------------------------------------
select pg_temp.login(6);
select is((select count(*)::int from public.follow_ups_to_book(pg_temp.fac())), 0, 'un praticien ne voit que ses propres demandes');
-- Le contrôle est programmé ---------------------------------------------
select pg_temp.login(2);
select lives_ok($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('DOSSOU'), pg_temp.uid(5), pg_temp.at('09:00'), 'Contrôle')$$, 'on donne le rendez-vous');
select is((select count(*)::int from public.follow_ups_to_book(pg_temp.fac())), 0, 'le contrôle quitte la liste');
-- Relecture : ce qui ne doit pas faire disparaître un contrôle, ni bloquer un patient ----
reset role;
update public.appointments set status = 'NO_SHOW', no_show_at = now(), no_show_by = pg_temp.uid(2)
where id = (pg_temp.rdv('DOSSOU')).id;
set local role authenticated;
select pg_temp.login(2);
select is((select count(*)::int from public.follow_ups_to_book(pg_temp.fac())), 1, 'un contrôle manqué revient dans la liste');
select lives_ok($$select public.book_appointment(pg_temp.fac(), pg_temp.pid('DOSSOU'), pg_temp.uid(6), pg_temp.at('16:00'), 'Hernie')$$, 'un rendez-vous chez le chirurgien, pour autre chose');
select is((select count(*)::int from public.follow_ups_to_book(pg_temp.fac())), 1, 'ne remplace pas le contrôle du généraliste');
select lives_ok($$select public.update_appointment((pg_temp.rdv('DOSSOU')).id, (pg_temp.rdv('DOSSOU')).updated_at, 'FOLLOW_UP', 'Contrôle')$$, 'sauf si c''est un contrôle, assuré par un collègue');
select is((select count(*)::int from public.follow_ups_to_book(pg_temp.fac())), 1, 'mais un mois trop tôt : le contrôle reste à programmer');
select lives_ok($$select public.reschedule_appointment((pg_temp.rdv('DOSSOU')).id, (pg_temp.rdv('DOSSOU')).updated_at, pg_temp.uid(6), pg_temp.at('16:00') + interval '28 days')$$, 'à la date prévue');
select is((select count(*)::int from public.follow_ups_to_book(pg_temp.fac())), 0, 'le contrôle quitte alors la liste');
select lives_ok($$select public.reschedule_appointment((pg_temp.rdv('DOSSOU')).id, (pg_temp.rdv('DOSSOU')).updated_at, pg_temp.uid(6), pg_temp.at('16:00'))$$, 'on le ramène');
select lives_ok($$select public.reschedule_appointment((pg_temp.rdv('DOSSOU')).id, (pg_temp.rdv('DOSSOU')).updated_at, pg_temp.uid(6), pg_temp.at('16:00'), 60)$$, 'on allonge un rendez-vous sans changer l''heure');
select lives_ok($$select public.reschedule_appointment((pg_temp.rdv('DOSSOU')).id, (pg_temp.rdv('DOSSOU')).updated_at, pg_temp.uid(6), pg_temp.at('17:00'))$$, 'puis on le déplace');
select is((pg_temp.rdv('DOSSOU')).ends_at, pg_temp.at('18:00'), 'il garde sa durée');
select throws_ok($$select * from public.appointment_slots(pg_temp.uid(5), pg_temp.fac(), 'infinity', 'infinity')$$, '22023', 'Choisissez une période de six semaines au plus.', 'une période infinie est refusée');
select is((select seen_by_name from public.list_appointments(pg_temp.fac(), app_day.d, app_day.d) l where l.patient_id = pg_temp.pid('DOSSOU') and l.status = 'COMPLETED'), 'Dr Mensah Généraliste', 'un rendez-vous terminé dit qui a vu le patient')
from (select (now() at time zone 'Africa/Porto-Novo')::date as d) app_day;
-- Praticien absent : son patient déjà arrivé n'est plus réservé. Le chirurgien l'avait appelé : on le remet en file.
select pg_temp.login(6);
select lives_ok($$select public.requeue_ticket((select t.id from public.queue_tickets t where t.patient_id = pg_temp.pid('AGOSSOU') and t.status = 'CALLED'))$$, 'le chirurgien doit partir, il remet son patient en file');
select throws_ok($$select public.mark_appointment_no_show((pg_temp.rdv('DOSSOU')).id, (pg_temp.rdv('DOSSOU')).updated_at)$$, '42501', 'C''est l''accueil qui note les patients absents.', 'un praticien ne note pas les absents');
select lives_ok($$select public.add_practitioner_absence(pg_temp.uid(6), pg_temp.fac(), now() - interval '1 minute', now() + interval '1 hour')$$, 'il note son absence');
select lives_ok($$select public.add_practitioner_absence(pg_temp.uid(6), pg_temp.fac(), now() - interval '1 minute', now() + interval '3 hours')$$, 'et la prolonge');
select pg_temp.login(2);
select is((select l.practitioner_absent from public.list_appointments(pg_temp.fac(), p_appointment_id => (pg_temp.rdv('AGOSSOU')).id) l), true, 'l''accueil voit le patient arrivé à confier à un autre');
select pg_temp.login(5);
select is((select patient_id from public.call_next_ticket(pg_temp.qid('CONSULTATION'))), pg_temp.pid('AGOSSOU'), 'le généraliste le reçoit en appelant le suivant');
select lives_ok($$select public.start_ticket(t.id) from public.queue_tickets t where t.patient_id = pg_temp.pid('AGOSSOU') and t.status = 'CALLED'$$, 'et commence');
-- Vu sans que le rendez-vous soit pointé --------------------------------
select lives_ok($$select pg_temp.consult((select t.id from public.queue_tickets t where t.patient_id = pg_temp.pid('AGOSSOU') and t.status = 'IN_SERVICE'), null)$$, 'il signe');
reset role;
select pg_temp.today('AGOSSOU', 5);
set local role authenticated;
select pg_temp.login(2);
select lives_ok($$select public.check_in_appointment((pg_temp.rdv('AGOSSOU')).id, (pg_temp.rdv('AGOSSOU')).updated_at)$$, 'un second rendez-vous du jour, première venue terminée');
select is((select count(*)::int from public.encounters where patient_id = pg_temp.pid('AGOSSOU')), 2, 'ouvre sa propre venue');
-- Patient absent : nouveau rendez-vous ----------------------------------
select pg_temp.login(2);
select lives_ok($$select public.open_encounter(pg_temp.pid('TOSSOU'), pg_temp.fac(), 'Contrôle')$$, 'le patient passe par la file, sans son rendez-vous');
select throws_ok($$select public.mark_appointment_no_show((pg_temp.rdv('TOSSOU')).id, (pg_temp.rdv('TOSSOU')).updated_at)$$, '22023', 'Ce patient est venu à la clinique ce jour-là : notez son arrivée, ou déplacez le rendez-vous.', 'il n''est donc pas absent');
select pg_temp.to_consultation('TOSSOU');
select pg_temp.login(5);
select lives_ok($$select public.start_ticket((public.call_next_ticket(pg_temp.qid('CONSULTATION'))).id)$$, 'son médecin le reçoit');
select lives_ok($$select pg_temp.consult((select t.id from public.queue_tickets t where t.patient_id = pg_temp.pid('TOSSOU') and t.status = 'IN_SERVICE'), null)$$, 'et signe');
select pg_temp.login(2);
select lives_ok($$select public.check_in_appointment((pg_temp.rdv('TOSSOU')).id, (pg_temp.rdv('TOSSOU')).updated_at)$$, 'l''accueil pointe le rendez-vous après coup');
select is(pg_temp.state('TOSSOU') || (select count(*)::text from public.encounters where patient_id = pg_temp.pid('TOSSOU')), 'COMPLETED1', 'il est terminé, sans seconde venue');
reset role;
update public.encounters set arrived_at = now() - interval '1 minute' where patient_id = pg_temp.pid('TOSSOU');
select pg_temp.today('TOSSOU', 5);
set local role authenticated;
select lives_ok($$select public.check_in_appointment((pg_temp.rdv('TOSSOU')).id, (pg_temp.rdv('TOSSOU')).updated_at)$$, '« revenez cet après-midi » : le patient revient');
select is(pg_temp.state('TOSSOU') || (select count(*)::text from public.queue_tickets where patient_id = pg_temp.pid('TOSSOU') and status = 'WAITING'), 'ARRIVED1', 'il attend bien dans la file');
select lives_ok($$select public.cancel_encounter((pg_temp.rdv('TOSSOU')).encounter_id, 'Reparti')$$, 'il repart sans attendre');
select lives_ok($$select public.mark_appointment_no_show((pg_temp.rdv('TOSSOU')).id, (pg_temp.rdv('TOSSOU')).updated_at)$$, 'il ne vient pas à un autre rendez-vous');
select lives_ok($$select public.reschedule_appointment((pg_temp.rdv('TOSSOU')).id, (pg_temp.rdv('TOSSOU')).updated_at, pg_temp.uid(5), pg_temp.at('10:20'), null, array['SAME_DAY'])$$, 'on lui redonne une date');
select is((select a.status::text from public.appointments a where a.id = (pg_temp.rdv('TOSSOU')).rescheduled_from_id), 'NO_SHOW', 'l''absence reste notée');
select throws_ok($$select public.check_in_appointment((pg_temp.rdv('TOSSOU')).rescheduled_from_id, now())$$, '22023', 'Un nouveau rendez-vous a déjà été donné à la place de celui-ci.', 'l''ancien rendez-vous ne sert plus');
create temp table first_missed as select (pg_temp.rdv('TOSSOU')).rescheduled_from_id as id;
select lives_ok($$select public.reschedule_appointment((pg_temp.rdv('TOSSOU')).id, (pg_temp.rdv('TOSSOU')).updated_at, pg_temp.uid(5), pg_temp.at('10:40'), null, array['SAME_DAY'])$$, 'son nouveau rendez-vous est déplacé à son tour');
select throws_ok($$select public.check_in_appointment((select id from first_missed), (select updated_at from public.appointments where id = (select id from first_missed)))$$, '22023', 'Un nouveau rendez-vous a déjà été donné à la place de celui-ci.', 'l''ancien ne sert toujours plus');
-- Appels de la veille ----------------------------------------------------------------
select lives_ok($$select public.record_unanswered_call((pg_temp.rdv('TOSSOU')).id, (pg_temp.rdv('TOSSOU')).updated_at)$$, 'un appel sans réponse se note');
select throws_ok($$select public.record_unanswered_call((pg_temp.rdv('TOSSOU')).id, (pg_temp.rdv('TOSSOU')).updated_at - interval '1 second')$$, '40001', null, 'pas sur une version périmée');
select is((select l.unanswered_calls::int from public.list_appointments(pg_temp.fac(), p_appointment_id => (pg_temp.rdv('TOSSOU')).id) l where l.last_call_at is not null), 1, 'l''agenda montre l''appel');
select lives_ok($$select public.reschedule_appointment((pg_temp.rdv('TOSSOU')).id, (pg_temp.rdv('TOSSOU')).updated_at, pg_temp.uid(5), pg_temp.at('11:00'), null, array['SAME_DAY'])$$, 'on déplace ce rendez-vous');
select is((pg_temp.rdv('TOSSOU')).unanswered_calls::int, 0, 'le nouveau n''a pas encore donné lieu à un appel');
select throws_ok($$select public.record_unanswered_call((pg_temp.rdv('TOSSOU')).rescheduled_from_id, (select updated_at from public.appointments where id = (pg_temp.rdv('TOSSOU')).rescheduled_from_id))$$, '22023', 'Seul un rendez-vous à venir donne lieu à un appel.', 'ni l''ancien');
select throws_ok($$select public.add_practitioner_absence(pg_temp.uid(5), pg_temp.fac(), '0026-12-30', now() + interval '3 days')$$, '22023', 'Le début de l''absence est trop ancien : vérifiez la date.', 'année mal tapée refusée');
reset role;
update public.services set is_active = false where id = pg_temp.sid('CONS');
set local role authenticated;
select throws_ok($$select public.save_practitioner_agenda(pg_temp.uid(5), pg_temp.fac(), pg_temp.sid('CONS'), 20, '[{"weekday":1,"start":"08:00","end":"12:00"}]', pg_temp.agenda_at(5))$$, '22023', 'Choisissez le service où le praticien reçoit.', 'service fermé : pas de nouveaux horaires');
select lives_ok($$select public.save_practitioner_agenda(pg_temp.uid(5), pg_temp.fac(), pg_temp.sid('CONS'), 20, '[]', pg_temp.agenda_at(5), false)$$, 'mais l''agenda peut être fermé');
reset role;
update public.services set is_active = true where id = pg_temp.sid('CONS');
update public.practitioner_agendas set is_active = true where practitioner_id = pg_temp.uid(5);
set local role authenticated;
select throws_ok($$select public.save_practitioner_agenda(pg_temp.uid(5), pg_temp.fac(), pg_temp.sid('MATER'), 20, '[]', pg_temp.agenda_at(5))$$, '22023', 'Indiquez au moins une plage de consultation.', 'un agenda ouvert garde des horaires');
-- Rendez-vous d'hier resté « à venir » -----------------------------------
reset role;
insert into public.appointments (organization_id, facility_id, patient_id, practitioner_id, service_id, starts_at, ends_at, reason, created_at)
select '00000000-0000-4000-8000-000000000001', pg_temp.fac(), pg_temp.pid('HOUNKPÈ'), pg_temp.uid(5), pg_temp.sid('CONS'),
       now() - interval '1 day', now() - interval '1 day' + interval '20 minutes', 'Hier', now() - interval '3 days';
set local role authenticated;
select throws_ok($$select public.check_in_appointment((pg_temp.rdv('HOUNKPÈ')).id, (pg_temp.rdv('HOUNKPÈ')).updated_at)$$, '22023', 'Ce rendez-vous n''est pas prévu aujourd''hui : déplacez-le, ou ouvrez une venue sans rendez-vous.', 'pas d''arrivée le lendemain, même si le patient a une venue ouverte');
select lives_ok($$select public.mark_appointment_no_show((pg_temp.rdv('HOUNKPÈ')).id, (pg_temp.rdv('HOUNKPÈ')).updated_at)$$, 'mais l''absence d''hier se note');
-- Verrous en base --------------------------------------------------------------------
select throws_ok($$insert into public.appointments (reason) values ('x')$$, '42501', null, 'aucune écriture directe');
select throws_ok($$delete from public.practitioner_hours$$, '42501', null, 'ni suppression');
reset role;
select throws_ok($$delete from public.appointments$$, '22023', 'Les rendez-vous ne s''effacent pas (annulez).', 'même le propriétaire de la base n''efface pas un rendez-vous');
select throws_ok($$update public.appointments set starts_at = starts_at + interval '1 minute' where status = 'SCHEDULED'$$, '22023', 'Un rendez-vous ne se réécrit pas : déplacez-le.', 'ni ne change son heure');
select throws_ok($$update public.appointments set notes = 'x' where status = 'RESCHEDULED'$$, '22023', 'Ce rendez-vous est annulé ou déplacé : il ne change plus.', 'un rendez-vous déplacé est figé');
select throws_ok($$truncate public.practitioner_hours$$, '22023', 'Les rendez-vous ne s''effacent pas (annulez).', 'pas d''effacement en masse');
select is((select count(*)::int from public.domain_events where event_type like 'appointment.%' and payload ?| array['reason', 'patient_id', 'last_name']), 0, 'les événements ne portent que des identifiants');
select is((select count(*)::int from public.audit_logs where table_name = 'appointments' and module <> 'appointment'), 0, 'le journal range les rendez-vous dans leur module');

select * from finish();
rollback;
