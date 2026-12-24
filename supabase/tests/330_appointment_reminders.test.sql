-- Rappels automatiques : réglages, accord, numéros, ce qui part et quand, secours SMS, nouvelles, STOP, droits.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(107);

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
select throws_ok($$select public.save_reminder_settings(pg_temp.fac(), false, '05:00', null)$$, '22023', 'Choisissez une heure d''envoi entre 7 h et 17 h.', 'pas de message la nuit');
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
select lives_ok($$select public.save_reminder_settings(pg_temp.fac(), true, '10:00', null, pg_temp.settings_at())$$, 'heure changée, téléphone pas touché');
select is((select facility_phone from public.get_reminder_settings(pg_temp.fac())), '01 21 00 00 00', 'le téléphone reste');
select throws_ok($$select public.save_reminder_settings(pg_temp.fac(), true, '18:00', null, pg_temp.settings_at())$$, '22023', null, 'trop tard pour laisser le temps au SMS');
select lives_ok($$select public.save_reminder_settings(pg_temp.fac(), true, '09:00', null, pg_temp.settings_at())$$, 'retour à 9 h');

-- Accord du patient ----------------------------------------------------------------
select pg_temp.login(4);
select throws_ok($$select public.set_reminder_consent(pg_temp.pid('DOSSOU'), true)$$, '42501', null, 'le caissier ne note pas l''accord');
select pg_temp.login(2);
select throws_ok($$select public.set_reminder_consent(gen_random_uuid(), true)$$, 'P0002', null, 'patient inconnu');
select throws_ok($$select public.set_reminder_consent(pg_temp.pid('DOSSOU'), null)$$, '22023', null, 'accord ou refus obligatoire');
select throws_ok($$select public.set_reminder_consent(pg_temp.pid('ADJOVI'), true)$$, '22023', 'Notez d''abord un numéro du Bénin dans la fiche du patient : l''accord vaut pour ce numéro.', 'pas d''accord sans numéro');
select lives_ok($$select public.set_reminder_consent(pg_temp.pid('DOSSOU'), true)$$, 'l''accueil note l''accord');
select is((select accepts from public.get_reminder_consent(pg_temp.pid('DOSSOU'))), true, 'l''accord se relit sur la fiche');
select throws_ok($$select * from public.patient_reminder_consents$$, '42501', null, 'la table des accords ne se lit pas directement');
select throws_ok($$insert into public.patient_reminder_consents (organization_id, patient_id, accepts) values ('00000000-0000-4000-8000-000000000001', pg_temp.pid('DOSSOU'), true)$$, '42501', null, 'pas d''écriture directe');
select throws_ok($$select * from public.claim_appointment_reminders('WHATSAPP')$$, '42501', null, 'un utilisateur ne lance pas l''envoi');
select throws_ok($$select public.record_reminder_status(gen_random_uuid(), 'READ')$$, '42501', null, 'un utilisateur ne change pas l''état d''un message');
select throws_ok($$select public.stop_reminders_for_phone('2290197001122')$$, '42501', null, 'STOP est réservé aux messages reçus');
reset role;

-- Ce qui part ----------------------------------------------------------------------
select is((select count(*)::int from (select last_name from public.patients where last_name in ('DOSSOU', 'HOUNSOU', 'ADJOVI')) x), 3, 'patients de démonstration');
update public.patients set phone = '+229 01 97 00 11 99' where last_name = 'DOSSOU';
select is(app.reminder_consent(pg_temp.pid('DOSSOU')), null, 'numéro changé : l''accord est à redemander');
update public.patient_reminder_consents set phone = '2290197001199' where patient_id = pg_temp.pid('DOSSOU');
update public.patients set phone = '97 00 11 33' where last_name = 'HOUNSOU';
update public.patients set phone = '01 97 00 11 99' where last_name = 'ADJOVI';
insert into public.patient_reminder_consents (organization_id, patient_id, accepts, phone)
select organization_id, id, true, '2290197001133' from public.patients where last_name = 'HOUNSOU';
select pg_temp.rdv('DOSSOU', '10:00');
select pg_temp.rdv('HOUNSOU', '08:20');
select pg_temp.rdv('ADJOVI', '11:00');   -- accord jamais demandé
select pg_temp.rdv('DOSSOU', '09:00', 1);  -- après-demain
update public.facilities set name = E'Clinique\n  Sainte Léonie — Cotonou' where id = pg_temp.fac();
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

-- Résultats, pannes et secours -----------------------------------------------------
set local role service_role;
select lives_ok($$select public.record_reminder_status((pg_temp.reminder('DOSSOU')).id, 'SENT', null, 'wamid.1')$$, 'message parti');
select lives_ok($$select public.record_reminder_status((pg_temp.reminder('HOUNSOU')).id, 'FAILED', '131026 : sans WhatsApp')$$, 'message refusé');
select is((select array_agg(at_time) from public.claim_appointment_reminders('SMS', 20, pg_temp.eve('09:15'))), array['08:20'], 'refus de WhatsApp : SMS tout de suite');
select is((select count(*)::int from public.claim_appointment_reminders('SMS', 20, pg_temp.eve('10:55'))), 0, 'moins de deux heures sans nouvelle : on attend');
-- Le compte SMS est en panne : le message attend, puis repart une seule fois.
select lives_ok($$select public.record_reminder_status((pg_temp.reminder('HOUNSOU', 'SMS')).id, 'WAITING', 'facture')$$, 'compte en panne : le message attend');
select ok((pg_temp.reminder('HOUNSOU', 'SMS')).next_try_at > now() + interval '14 minutes', 'nouvel essai dans un quart d''heure');
reset role;
update public.appointment_reminders set next_try_at = pg_temp.eve('09:30') where status = 'WAITING';
set local role service_role;
select is((select count(*)::int from public.claim_appointment_reminders('SMS', 20, pg_temp.eve('09:25'))), 0, 'pas avant l''heure prévue');
select is((select array_agg(at_time) from public.claim_appointment_reminders('SMS', 20, pg_temp.eve('09:30'))), array['08:20'], 'nouvel essai');
select is((pg_temp.reminder('HOUNSOU', 'SMS')).status::text, 'SENDING', 'le même message est repris');
select is((select count(*)::int from public.claim_appointment_reminders('SMS', 20, pg_temp.eve('09:35'))), 0, 'une seule fois');
select is((select count(*)::int from public.claim_appointment_reminders('SMS', 20, pg_temp.eve('11:05'))), 1, 'deux heures sans nouvelle de WhatsApp : SMS');
select lives_ok($$select public.record_reminder_status((pg_temp.reminder('DOSSOU')).id, 'WAITING', '131042', 'wamid.0')$$, 'échec d''un ancien essai');
select is((pg_temp.reminder('DOSSOU')).status::text, 'SENT', 'il ne touche pas au nouvel envoi');
select lives_ok($$select public.record_reminder_status((pg_temp.reminder('DOSSOU')).id, 'WAITING', '131042 : facture', 'wamid.1')$$, 'WhatsApp annonce après coup que le compte est bloqué');
select is((pg_temp.reminder('DOSSOU')).status::text, 'WAITING', 'le message attend');
reset role;
update public.appointment_reminders set next_try_at = pg_temp.eve('09:30') where status = 'WAITING';
select is((select count(*)::int from public.claim_appointment_reminders('WHATSAPP', 20, pg_temp.eve('11:10'))), 0, 'déjà passé par SMS : WhatsApp ne repart pas');
set local role service_role;
select lives_ok($$select public.record_reminder_status((pg_temp.reminder('DOSSOU')).id, 'READ')$$, 'lu');
select lives_ok($$select public.record_reminder_status((pg_temp.reminder('DOSSOU')).id, 'DELIVERED')$$, 'une nouvelle en retard est acceptée');
select is((pg_temp.reminder('DOSSOU')).status::text, 'READ', 'mais l''état ne recule pas');
select lives_ok($$select public.record_reminder_status((pg_temp.reminder('DOSSOU')).id, 'FAILED', 'x')$$, 'un échec après lecture est ignoré');
select is((pg_temp.reminder('DOSSOU')).error::text, null, 'sans erreur affichée');
select throws_ok($$select public.record_reminder_status(gen_random_uuid(), 'PERDU')$$, '22023', null, 'état inconnu');
select lives_ok($$select public.record_reminder_status(gen_random_uuid(), 'READ')$$, 'message inconnu : ignoré');
reset role;

-- Fin de journée, message en attente derrière les autres, agenda fermé ------------------
delete from public.appointment_reminders;
select is((select array_agg(at_time) from public.claim_appointment_reminders('WHATSAPP', 1, pg_temp.eve('17:05'))), array['08:20'], 'le premier du jour');
select public.record_reminder_status((pg_temp.reminder('HOUNSOU')).id, 'WAITING', 'x');
update public.appointment_reminders set next_try_at = pg_temp.eve('17:10');
select is((select array_agg(at_time) from public.claim_appointment_reminders('WHATSAPP', 1, pg_temp.eve('17:15'))), array['10:00'], 'un message en attente ne bloque pas les autres');
select is((select array_agg(at_time) from public.claim_appointment_reminders('SMS', 20, pg_temp.eve('17:40'))), array['08:20'], 'à partir de 17 h, une demi-heure suffit pour passer au SMS');
-- Nouvelles tardives d'un essai refusé, et message cru perdu.
delete from public.appointment_reminders;
select public.claim_appointment_reminders('WHATSAPP', 1, pg_temp.eve('12:00'));
select public.record_reminder_status((pg_temp.reminder('HOUNSOU')).id, 'SENT', null, 'w1');
select public.record_reminder_status((pg_temp.reminder('HOUNSOU')).id, 'WAITING', 'x', 'w1');
update public.appointment_reminders set next_try_at = pg_temp.eve('12:00');
select public.claim_appointment_reminders('WHATSAPP', 2, pg_temp.eve('12:01'));
select public.record_reminder_status((pg_temp.reminder('HOUNSOU')).id, 'WAITING', 'x', 'w1');
select is((pg_temp.reminder('HOUNSOU')).status::text, 'SENDING', 'l''échec répété de l''essai précédent est ignoré');
select is((select problem from public.reminder_channel_health where channel = 'WHATSAPP' and problem = 'y'), null, 'un ennui isolé n''annonce pas de panne');
select public.record_reminder_status((pg_temp.reminder('HOUNSOU')).id, 'WAITING', 'y');
select is((select problem::text from public.reminder_channel_health where channel = 'WHATSAPP'), 'y', 'le même message bloqué deux fois : panne du compte');
select public.record_reminder_status((pg_temp.reminder('HOUNSOU')).id, 'SENT', null, 'w2');
select is((pg_temp.reminder('HOUNSOU')).status::text, 'SENT', 'finalement parti : il ne repartira pas');
delete from public.reminder_channel_health;
-- Même téléphone, même heure : un seul message.
delete from public.appointment_reminders;
select pg_temp.rdv('HOUNSOU', '08:20');
select is((select count(*)::int from public.claim_appointment_reminders('WHATSAPP', 1, pg_temp.eve('12:00'))), 1, 'premier rendez-vous de 8 h 20');
select is((select array_agg(at_time) from public.claim_appointment_reminders('WHATSAPP', 20, pg_temp.eve('12:01'))), array['10:00'], 'le second, à la même heure, ne double pas le message');
select is((select count(*)::int from public.appointments a where a.patient_id = pg_temp.pid('HOUNSOU') and a.status = 'SCHEDULED' and app.same_reminder_sent(a)), 1, 'le second est marqué comme déjà prévenu');
update public.appointments set status = 'CANCELLED', cancelled_at = now(), cancelled_by = '00000000-0000-4000-8000-000000001002', cancel_origin = 'CLINIC', cancel_reason = 'x'
where id = (select id from public.appointments where patient_id = pg_temp.pid('HOUNSOU') and status = 'SCHEDULED' order by appointment_number desc limit 1);
delete from public.appointment_reminders;
update public.practitioner_agendas set is_active = false where practitioner_id = '00000000-0000-4000-8000-000000001005';
select is((select count(*)::int from public.claim_appointment_reminders('WHATSAPP', 20, pg_temp.eve('12:00'))), 0, 'agenda fermé : le rendez-vous est à déplacer, aucun rappel');
update public.practitioner_agendas set is_active = true where practitioner_id = '00000000-0000-4000-8000-000000001005';
update public.patients set status = 'DECEASED' where last_name = 'HOUNSOU';
select is((select array_agg(at_time) from public.claim_appointment_reminders('WHATSAPP', 20, pg_temp.eve('12:00'))), array['10:00'], 'jamais de message à un patient décédé');
update public.patients set status = 'ACTIVE' where last_name = 'HOUNSOU';
select public.record_reminder_status((pg_temp.reminder('DOSSOU')).id, 'READ');

-- État de l'envoi --------------------------------------------------------------------
select is(app.reminders_work(pg_temp.fac()), true, 'vient d''être allumé');
select public.record_reminder_run('WHATSAPP', '190 : clé expirée');
select is(app.reminders_work(pg_temp.fac()), false, 'panne du compte');
select public.record_reminder_run('WHATSAPP');
select is(app.reminders_work(pg_temp.fac()), false, 'un passage sans envoi ne lève pas la panne');
select public.record_reminder_run('WHATSAPP', null, 3);
select is(app.reminders_work(pg_temp.fac()), true, 'des messages partent : panne levée');
update public.reminder_channel_health set last_run_at = now() - interval '1 hour';
alter table public.reminder_settings disable trigger set_updated_at;
update public.reminder_settings set updated_at = now() - interval '1 day';
alter table public.reminder_settings enable trigger set_updated_at;
select is(app.reminders_work(pg_temp.fac()), false, 'plus aucun passage depuis vingt minutes : panne');
select public.record_reminder_run('WHATSAPP', '190 : clé expirée');

-- STOP -----------------------------------------------------------------------------
select is(public.stop_reminders_for_phone('2290197001199'), 2, 'STOP vaut pour les deux patients de ce numéro');
select is(public.stop_reminders_for_phone('2290197001199'), 0, 'un second STOP ne change rien');
select is(public.stop_reminders_for_phone('33612345678'), 0, 'numéro étranger ignoré');
reset role;
update public.patients set phone = '97 00 11 99' where last_name = 'HOUNSOU';
select is(app.reminder_consent(pg_temp.pid('HOUNSOU')), false, 'STOP suit le numéro, même sur une autre fiche');
update public.patients set phone = '97 00 11 33' where last_name = 'HOUNSOU';

-- Lecture par l'accueil ------------------------------------------------------------
set local role authenticated;
select pg_temp.login(1);
select is((select problem from public.get_reminder_settings(pg_temp.fac())), 'WHATSAPP : 190 : clé expirée', 'l''administrateur lit le détail de la panne');
select throws_ok($$select * from public.get_reminder_consent(pg_temp.pid('ADJOVI'))$$, '42501', null, 'mais pas les patients');
select pg_temp.login(2);
select is((select (working, problem is null)::text from public.get_reminder_settings(pg_temp.fac())), '(f,t)', 'l''accueil sait que l''envoi est en panne, sans le détail');
select results_eq($$select p.last_name::text, l.plan, l.channel, l.status from public.list_appointment_reminders(pg_temp.fac(), pg_temp.day(), pg_temp.day()) l
    join public.appointments a on a.id = l.appointment_id join public.patients p on p.id = a.patient_id order by a.starts_at, a.status$$,
  $$values ('HOUNSOU', 'NONE', null, null), ('HOUNSOU', 'BROKEN', null, null), ('DOSSOU', null, 'WHATSAPP', 'READ'), ('ADJOVI', 'REFUSED', null, null), ('HOUNSOU', 'NONE', null, null)$$, 'état ou raison pour chaque rendez-vous');
select throws_ok($$select public.set_reminder_consent(pg_temp.pid('ADJOVI'), true)$$, '22023', 'Ce numéro a répondu STOP. Notez l''accord seulement si le patient redemande lui-même les messages.', 'après STOP, l''accord se confirme');
select lives_ok($$select public.set_reminder_consent(pg_temp.pid('ADJOVI'), true, true)$$, 'le patient redemande les messages');
select is((select (accepts, stopped_at is null, phone_ok)::text from public.get_reminder_consent(pg_temp.pid('ADJOVI'))), '(t,t,t)', 'accord noté, STOP levé');
select is((select accepts from public.get_reminder_consent(pg_temp.pid('DOSSOU'))), false, 'l''autre patient du numéro garde son refus');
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
