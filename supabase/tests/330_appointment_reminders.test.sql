-- Rappels automatiques : réglages, accord, numéros, ce qui part et quand, secours SMS, nouvelles, STOP, droits.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(71);

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'),
                                      'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name
$$;
-- Le jour du rendez-vous : un mardi à venir ; les messages partent donc le lundi.
create function pg_temp.day() returns date language sql as $$
  select (date_trunc('week', now() at time zone 'Africa/Porto-Novo') + interval '15 days')::date
$$;
create function pg_temp.eve(p_time time) returns timestamptz language sql as $$
  select (pg_temp.day() - 1 + p_time) at time zone 'Africa/Porto-Novo'
$$;
create function pg_temp.rdv(p_last_name text, p_time time, p_day_offset int default 0) returns uuid language sql security definer as $$
  insert into public.appointments (organization_id, facility_id, patient_id, practitioner_id, service_id, starts_at, ends_at, reason)
  select '00000000-0000-4000-8000-000000000001', pg_temp.fac(), pg_temp.pid(p_last_name), '00000000-0000-4000-8000-000000001005',
         (select id from public.services where code = 'CONS' and facility_id = pg_temp.fac()), d.at, d.at + interval '20 minutes', 'Motif secret'
  from (select (pg_temp.day() + p_day_offset + p_time) at time zone 'Africa/Porto-Novo' as at) d
  returning id
$$;
create function pg_temp.reminder(p_last_name text, p_channel text default 'WHATSAPP') returns public.appointment_reminders language sql security definer as $$
  select r.* from public.appointment_reminders r join public.appointments a on a.id = r.appointment_id
  where a.patient_id = pg_temp.pid(p_last_name) and r.channel = p_channel
$$;
create function pg_temp.settings_at() returns timestamptz language sql security definer as $$
  select updated_at from public.reminder_settings where facility_id = pg_temp.fac()
$$;
do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p
           where p.pronamespace = pg_my_temp_schema() and p.proname in ('login', 'fac', 'pid', 'day', 'eve', 'rdv', 'reminder', 'settings_at') loop
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end;
$$;

-- Numéros --------------------------------------------------------------------------
select is(app.benin_msisdn('+229 01 97 00 11 22'), '2290197001122', 'numéro à 10 chiffres avec indicatif');
select is(app.benin_msisdn('01 97 00 11 22'), '2290197001122', 'numéro à 10 chiffres sans indicatif');
select is(app.benin_msisdn('97 00 11 22'), '2290197001122', 'ancien numéro à 8 chiffres : 01 ajouté');
select is(app.benin_msisdn('00229 97001122'), '2290197001122', 'ancien numéro avec 00229');
select is(app.benin_msisdn('+228 90 12 34 56'), null, 'numéro du Togo : aucun message');
select is(app.benin_msisdn('+33 6 12 34 56 78'), null, 'numéro de France : aucun message');
select is(app.benin_msisdn('+4990123'), null, 'numéro étranger court : aucun message');
select is(app.benin_msisdn('9700112'), null, 'numéro trop court');
select is(app.benin_msisdn('97001122 / 96001122'), null, 'deux numéros dans la case');
select is(app.benin_msisdn(null), null, 'pas de numéro');

-- Réglages -------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login(2);
select is((select is_enabled from public.get_reminder_settings(pg_temp.fac())), false, 'éteints par défaut');
select is((select connected from public.get_reminder_settings(pg_temp.fac())), false, 'rien n''est relié');
select throws_ok($$select public.save_reminder_settings(pg_temp.fac(), false, '09:00', null)$$, '42501', 'Seul l''administrateur règle les rappels automatiques.', 'l''accueil ne règle pas les rappels');
select pg_temp.login(4);
select throws_ok($$select * from public.get_reminder_settings(pg_temp.fac())$$, '42501', null, 'le caissier ne lit pas les réglages');
select pg_temp.login(1);
select throws_ok($$select public.save_reminder_settings(pg_temp.fac(), true, '09:00', '01 21 00 00 00')$$, '22023', 'L''envoi des messages n''est pas encore relié : les rappels ne peuvent pas être allumés.', 'impossible d''allumer sans compte relié');
select throws_ok($$select public.save_reminder_settings(pg_temp.fac(), false, '05:00', null)$$, '22023', 'Choisissez une heure d''envoi entre 7 h et 18 h.', 'pas de message la nuit');
reset role;
select vault.create_secret('http://127.0.0.1:9', 'reminders_project_url');
select is(app.reminders_connected(), false, 'une adresse sans mot de passe ne suffit pas');
select vault.create_secret('mot-de-passe-de-test', 'reminders_secret');
set local role authenticated;
select throws_ok($$select public.save_reminder_settings(pg_temp.fac(), true, '09:00', ' ')$$, '22023', 'Indiquez le téléphone de l''établissement : le message le donne au patient.', 'le téléphone de la clinique est obligatoire');
select throws_ok($$select public.save_reminder_settings(pg_temp.fac(), true, '09:00', 'accueil')$$, '22023', 'Téléphone de l''établissement : 30 caractères au plus, des chiffres et des espaces.', 'un téléphone a des chiffres');
select lives_ok($$select public.save_reminder_settings(pg_temp.fac(), true, '09:00', '01 21 00 00 00')$$, 'l''administrateur allume les rappels');
select throws_ok($$select public.save_reminder_settings(pg_temp.fac(), false, '09:00', '01 21 00 00 00', now() - interval '1 day')$$, '40001', null, 'réglage changé entre-temps');
select is((select (is_enabled, connected, facility_phone)::text from public.get_reminder_settings(pg_temp.fac())), '(t,t,"01 21 00 00 00")', 'réglage relu avec le téléphone');
select throws_ok($$select * from public.reminder_settings$$, '42501', null, 'la table des réglages ne se lit pas directement');

-- Accord du patient ----------------------------------------------------------------
select pg_temp.login(4);
select throws_ok($$select public.set_reminder_consent(pg_temp.pid('DOSSOU'), true)$$, '42501', null, 'le caissier ne note pas l''accord');
select pg_temp.login(2);
select throws_ok($$select public.set_reminder_consent(gen_random_uuid(), true)$$, 'P0002', null, 'patient inconnu');
select throws_ok($$select public.set_reminder_consent(pg_temp.pid('DOSSOU'), null)$$, '22023', null, 'accord ou refus obligatoire');
select lives_ok($$select public.set_reminder_consent(pg_temp.pid('DOSSOU'), true)$$, 'l''accueil note l''accord');
select is((select accepts from public.patient_reminder_consents where patient_id = pg_temp.pid('DOSSOU')), true, 'l''accord se relit sur la fiche');
select throws_ok($$insert into public.patient_reminder_consents (organization_id, patient_id, accepts) values ('00000000-0000-4000-8000-000000000001', pg_temp.pid('DOSSOU'), true)$$, '42501', null, 'pas d''écriture directe');
select throws_ok($$select * from public.claim_appointment_reminders('WHATSAPP')$$, '42501', null, 'un utilisateur ne lance pas l''envoi');
select throws_ok($$select public.record_reminder_status(gen_random_uuid(), 'READ')$$, '42501', null, 'un utilisateur ne change pas l''état d''un message');
select throws_ok($$select public.stop_reminders_for_phone('2290197001122')$$, '42501', null, 'STOP est réservé aux messages reçus');
reset role;

-- Ce qui part ----------------------------------------------------------------------
select is((select count(*)::int from (select last_name from public.patients where last_name in ('DOSSOU', 'HOUNSOU', 'ADJOVI')) x), 3, 'patients de démonstration');
update public.patients set phone = '+229 01 97 00 11 99' where last_name = 'DOSSOU';
update public.patients set phone = '97 00 11 33' where last_name = 'HOUNSOU';
update public.patients set phone = '01 97 00 11 99' where last_name = 'ADJOVI';
insert into public.patient_reminder_consents (organization_id, patient_id, accepts)
select organization_id, id, true from public.patients where last_name = 'HOUNSOU';
select pg_temp.rdv('DOSSOU', '10:00');
select pg_temp.rdv('HOUNSOU', '08:20');
select pg_temp.rdv('ADJOVI', '11:00');   -- accord jamais demandé
select pg_temp.rdv('DOSSOU', '09:00', 1);  -- après-demain
set local role service_role;
select throws_ok($$select * from public.claim_appointment_reminders('PIGEON')$$, '22023', null, 'moyen inconnu');
select is((select count(*)::int from public.claim_appointment_reminders('WHATSAPP', 20, pg_temp.eve('08:59'))), 0, 'rien avant l''heure réglée');
select is((select count(*)::int from public.claim_appointment_reminders('WHATSAPP', 20, pg_temp.eve('20:00'))), 0, 'rien à partir de 20 h');
select is((select count(*)::int from public.claim_appointment_reminders('SMS', 20, pg_temp.eve('09:00'))), 0, 'pas de SMS tant que WhatsApp n''a pas été essayé');
reset role;
update public.reminder_settings set is_enabled = false;
select is((select count(*)::int from public.claim_appointment_reminders('WHATSAPP', 20, pg_temp.eve('09:00'))), 0, 'éteints : rien ne part');
update public.reminder_settings set is_enabled = true;
create temp table cancelled as select pg_temp.rdv('HOUNSOU', '15:00') as id;
update public.appointments set status = 'CANCELLED', cancelled_at = now(), cancelled_by = '00000000-0000-4000-8000-000000001002', cancel_origin = 'PATIENT', cancel_reason = 'x'
where id = (select id from cancelled);
set local role service_role;
create temp table batch as select * from public.claim_appointment_reminders('WHATSAPP', 1, pg_temp.eve('09:00'));
select results_eq($$select phone, facility_name, facility_phone, day, at_time from batch$$,
  $$values ('2290197001133'::text, 'Clinique Sainte Léonie — Cotonou'::text, '01 21 00 00 00'::text, pg_temp.day(), '08:20'::text)$$,
  'le premier message : numéro, clinique, jour et heure, rien d''autre');
insert into batch select * from public.claim_appointment_reminders('WHATSAPP', 20, pg_temp.eve('09:05'));
select is((select array_agg(at_time order by at_time) from batch), array['08:20', '10:00'], 'ni l''annulé, ni l''accord jamais demandé, ni après-demain');
select is((select count(*)::int from public.claim_appointment_reminders('WHATSAPP', 20, pg_temp.eve('09:10'))), 0, 'un message ne part qu''une fois');
reset role;

-- Résultats et secours -------------------------------------------------------------
set local role service_role;
select lives_ok($$select public.record_reminder_status((pg_temp.reminder('DOSSOU')).id, 'SENT', null, 'wamid.1')$$, 'message parti');
select lives_ok($$select public.record_reminder_status((pg_temp.reminder('HOUNSOU')).id, 'FAILED', '131026 : sans WhatsApp')$$, 'message refusé');
select is((select array_agg(at_time) from public.claim_appointment_reminders('SMS', 20, pg_temp.eve('09:15'))), array['08:20'], 'refus de WhatsApp : SMS tout de suite');
select is((select count(*)::int from public.claim_appointment_reminders('SMS', 20, pg_temp.eve('11:00'))), 0, 'moins de deux heures sans nouvelle : on attend');
select lives_ok($$select public.release_appointment_reminders(array[(pg_temp.reminder('HOUNSOU', 'SMS')).id, (pg_temp.reminder('DOSSOU')).id])$$, 'compte bloqué : on rend les messages');
select is((pg_temp.reminder('HOUNSOU', 'SMS')).id, null, 'le SMS pas parti pourra repartir');
select is((pg_temp.reminder('DOSSOU')).status::text, 'SENT', 'un message parti ne se rend pas');
select is((select count(*)::int from public.claim_appointment_reminders('SMS', 20, pg_temp.eve('11:05'))), 2, 'deux heures sans nouvelle : SMS aussi');
select lives_ok($$select public.record_reminder_status((pg_temp.reminder('DOSSOU')).id, 'READ')$$, 'lu');
select lives_ok($$select public.record_reminder_status((pg_temp.reminder('DOSSOU')).id, 'DELIVERED')$$, 'une nouvelle en retard est acceptée');
select is((pg_temp.reminder('DOSSOU')).status::text, 'READ', 'mais l''état ne recule pas');
select is((pg_temp.reminder('DOSSOU')).provider_message_id::text, 'wamid.1', 'le numéro du message reste');
select lives_ok($$select public.record_reminder_status((pg_temp.reminder('DOSSOU')).id, 'FAILED', 'x')$$, 'un échec après lecture est ignoré');
select is((pg_temp.reminder('DOSSOU')).error::text, null, 'sans erreur affichée');
select throws_ok($$select public.record_reminder_status(gen_random_uuid(), 'PERDU')$$, '22023', null, 'état inconnu');
select lives_ok($$select public.record_reminder_status(gen_random_uuid(), 'READ')$$, 'message inconnu : ignoré');
select lives_ok($$select public.record_reminder_run('WHATSAPP', '190 : clé expirée')$$, 'panne notée');

-- STOP -----------------------------------------------------------------------------
select is(public.stop_reminders_for_phone('2290197001199'), 2, 'STOP vaut pour les deux patients de ce numéro');
select is(public.stop_reminders_for_phone('2290197001199'), 0, 'un second STOP ne change rien');
select is(public.stop_reminders_for_phone('33612345678'), 0, 'numéro étranger ignoré');
reset role;

-- Lecture par l'accueil ------------------------------------------------------------
set local role authenticated;
select pg_temp.login(2);
select is((select whatsapp_problem from public.get_reminder_settings(pg_temp.fac())), '190 : clé expirée', 'la panne se voit dans les réglages');
select is((select source::text from public.patient_reminder_consents where patient_id = pg_temp.pid('ADJOVI')), 'PATIENT_MESSAGE', 'refus venu du patient');
select results_eq($$select p.last_name::text, l.accepts, l.phone_ok, l.channel, l.status from public.list_appointment_reminders(pg_temp.fac(), pg_temp.day(), pg_temp.day()) l
    join public.appointments a on a.id = l.appointment_id join public.patients p on p.id = a.patient_id where a.status = 'SCHEDULED' order by a.starts_at$$,
  $$values ('HOUNSOU', true, true, 'SMS', 'SENDING'), ('DOSSOU', false, true, 'WHATSAPP', 'READ'), ('ADJOVI', false, true, null, null)$$, 'état de chaque rappel');
select throws_ok($$select * from public.list_appointment_reminders(pg_temp.fac(), pg_temp.day(), pg_temp.day() + 60)$$, '22023', null, 'période trop longue');
select throws_ok($$select * from public.appointment_reminders$$, '42501', null, 'la table des messages ne se lit pas directement');
select pg_temp.login(4);
select throws_ok($$select * from public.list_appointment_reminders(pg_temp.fac(), pg_temp.day(), pg_temp.day())$$, '42501', null, 'le caissier ne lit pas les rappels');
reset role;

-- Lancement ------------------------------------------------------------------------
select is((select count(*)::int from cron.job where jobname = 'appointment-reminders' and active), 1, 'l''envoi est programmé');
select lives_ok($$select app.launch_reminders()$$, 'l''envoi se lance');
select is((select count(*)::int from net.http_request_queue where url = 'http://127.0.0.1:9/functions/v1/send-reminders'), 1, 'un appel est parti vers la fonction');
update public.reminder_settings set is_enabled = false;
select app.launch_reminders();
select is((select count(*)::int from net.http_request_queue where url like '%/send-reminders'), 1, 'éteints : aucun appel');

select * from finish();
rollback;
