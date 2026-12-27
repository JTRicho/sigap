-- Ressources humaines : congés, absences, jours fériés, soldes, heures supplémentaires, droits.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
set local timezone = 'Africa/Porto-Novo';
select no_plan();

-- 2 accueil (responsable : RH) · 4 caisse (responsable : DF) · 9 DF · 12 directrice · 21 RH
create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'),
                                                            'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.org() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.emp(p_last text) returns uuid language sql security definer as $$ select e.id from public.employees e where e.last_name = p_last $$;
create function pg_temp.lt(p_name text) returns uuid language sql security definer as $$ select id from public.leave_types where name = p_name $$;
create function pg_temp.lv(p_last text) returns public.leave_requests language sql security definer as $$
  select r.* from public.leave_requests r where r.employee_id = pg_temp.emp(p_last) order by r.created_at desc, r.start_date desc limit 1
$$;
create function pg_temp.st(p_code text) returns uuid language sql security definer as $$ select id from public.shift_types where code = p_code $$;
-- Lundi, trois semaines plus tard.
create function pg_temp.monday() returns date language sql as $$ select date_trunc('week', current_date)::date + 21 $$;
create function pg_temp.planned(p_last text) returns int language sql security definer as $$
  select count(*)::int from public.shifts where employee_id = pg_temp.emp(p_last) and status = 'PLANNED' and work_date between pg_temp.monday() and pg_temp.monday() + 6
$$;
alter table public.shifts disable trigger guard_delete;
delete from public.shifts;
alter table public.shifts enable trigger guard_delete;
-- Les jours fériés réels ne doivent pas changer les comptes selon la date du test.
alter table public.public_holidays disable trigger guard_delete;
delete from public.public_holidays;
alter table public.public_holidays enable trigger guard_delete;

-- Prochain mois complet après la période testée : le solde ne bouge pas en cours de route.
update public.employees set hire_date = (current_date - 1 - interval '5 years')::date where last_name = 'Caisse';

-- Calculs ------------------------------------------------------------------------
select is(app.easter(2026) || ' ' || app.easter(2027) || ' ' || app.easter(2038), '2026-04-05 2027-03-28 2038-04-25', 'dimanches de Pâques');
select app.install_holidays(pg_temp.org(), 2027);
select is((select string_agg(to_char(holiday_date, 'DD/MM'), ' ' order by holiday_date) from public.public_holidays), '01/01 07/01 08/01 29/03 01/05 06/05 17/05 01/08 15/08 01/11 25/12', 'jours fériés de 2027, dont les deux jours du Vodun');
select is(app.count_leave_days(pg_temp.org(), 'WORKING', '2027-01-04', '2027-01-10'), 4, 'une semaine sans le dimanche ni deux fériés');
select is(app.count_leave_days(pg_temp.org(), 'CALENDAR', '2027-01-04', '2027-01-10'), 7, 'en jours du calendrier');
update public.public_holidays set is_active = false;

-- Un contrat plus ancien que toutes les embauches essayées ici.
alter table public.employment_contracts disable trigger user;
update public.employment_contracts set start_date = '1990-01-01' where employee_id = pg_temp.emp('Caisse');
alter table public.employment_contracts enable trigger user;
create function pg_temp.earned(p_hire date, p_birth date, p_to date) returns numeric language plpgsql as $$
declare e public.employees; begin e.id := pg_temp.emp('Caisse'); e.hire_date := p_hire; e.birth_date := p_birth; return app.leave_earned(e, p_hire - 1, p_to); end $$;
select is(pg_temp.earned('2020-01-31', '1980-01-01', '2021-01-30'), 22::numeric, 'onze mois : vingt-deux jours');
select is(pg_temp.earned('2020-01-31', '1980-01-01', '2021-01-31'), 24::numeric, 'un an : vingt-quatre jours');
select is(pg_temp.earned('2000-01-01', '1970-01-01', '2020-01-01') - 480, 2::numeric, 'deux jours de plus au vingtième anniversaire');
select is(pg_temp.earned('2000-08-31', '1970-01-01', '2021-08-31') - pg_temp.earned('2000-08-31', '1970-01-01', '2020-08-31'), 26::numeric, 'embauche un 31 : le bonus compte une fois');
select is(pg_temp.earned('2000-02-29', '1970-01-01', '2021-02-28') - pg_temp.earned('2000-02-29', '1970-01-01', '2020-02-29'), 26::numeric, 'embauche un 29 février aussi');
select is(pg_temp.earned('1989-06-01', '1970-01-01', '1990-03-01'), 4::numeric, 'les mois d''avant le contrat de salarié ne comptent pas');
select is(pg_temp.earned('2026-01-01', '2009-01-01', '2027-01-01'), 30::numeric, 'avant dix-huit ans : trente jours par an');

-- Coupure entre deux contrats : un ou deux jours ne coûtent rien, une longue coupure coûte un mois.
savepoint contracts;
alter table public.employment_contracts disable trigger user;
update public.employment_contracts set start_date = '2024-01-01', end_date = null, ended_on = null where employee_id = pg_temp.emp('Caisse');
create function pg_temp.gap(p_end date, p_start date) returns numeric language plpgsql as $$
declare v numeric;
begin
  update public.employment_contracts set start_date = p_start where employee_id = pg_temp.emp('Caisse');
  insert into public.employment_contracts select (jsonb_populate_record(c, jsonb_build_object('id', gen_random_uuid(), 'contract_number', 'T' || p_end, 'start_date', '2024-01-01', 'ended_on', p_end, 'end_reason', 'x', 'status', 'ENDED', 'submission_id', null))).*
  from public.employment_contracts c where c.employee_id = pg_temp.emp('Caisse') and c.status = 'ACTIVE';
  v := pg_temp.earned('2025-01-01', '1980-01-01', '2026-01-01');
  delete from public.employment_contracts where employee_id = pg_temp.emp('Caisse') and status = 'ENDED';
  return v;
end $$;
select is(pg_temp.gap('2025-06-29', '2025-07-02'), 24::numeric, 'deux jours de coupure, à cheval sur deux mois : rien de perdu');
select is(pg_temp.gap('2025-06-02', '2025-06-29'), 22::numeric, 'vingt-six jours de coupure : un mois de moins');
rollback to savepoint contracts;

grant execute on all functions in schema pg_temp to authenticated;
set local role authenticated;

-- Réglages -------------------------------------------------------------------------
select pg_temp.login(21);
select lives_ok($$select public.save_holiday(null, current_date + 200, 'Tabaski')$$, 'les RH ajoutent une fête');
select throws_ok($$select public.save_holiday(null, current_date + 200, 'Autre')$$, '22023', null, 'une seule par jour');
select lives_ok($$select public.save_leave_type(null, 'Déménagement', 1, false)$$, 'et une permission');
select throws_ok($$select public.save_leave_type(null, 'Déménagement', 1, false)$$, '22023', null, 'pas deux fois');
select pg_temp.login(9);
select throws_ok($$select public.save_holiday(null, current_date + 201, 'Pont')$$, '42501', null, 'pas le directeur financier');

-- Solde ----------------------------------------------------------------------------
select pg_temp.login(21);
select ok((select balance is null from public.leave_balances_today(pg_temp.fac()) where employee_id = pg_temp.emp('Caisse')), 'agent ancien : solde à relever');
select lives_ok($$select public.set_leave_balance(pg_temp.emp('Caisse'), current_date, 10, 'Registre papier')$$, 'les RH le relèvent');
select is((select balance from public.leave_balances_today(pg_temp.fac()) where employee_id = pg_temp.emp('Caisse')), 10::numeric, 'dix jours');
select throws_ok($$select public.set_leave_balance(pg_temp.emp('Personnel'), current_date, 90, 'Moi')$$, '42501', null, 'jamais le sien');
select throws_ok($$select public.set_leave_balance(pg_temp.emp('Zinsou'), current_date, 10, 'x')$$, '22023', null, 'pas un prestataire');

-- Demande, accord, décision ---------------------------------------------------------
select lives_ok($$select public.plan_shifts(pg_temp.emp('Caisse'), pg_temp.st('J'), array(select pg_temp.monday() + n from generate_series(0, 6) n))$$, 'planning posé');
select pg_temp.login(4);
select is((select days || ' ' || balance from public.leave_preview(null, pg_temp.lt('Congé annuel'), pg_temp.monday(), pg_temp.monday() + 6)), '6 10.0', 'six jours ouvrables, solde de dix');
select is((select back_on from public.leave_preview(null, pg_temp.lt('Congé annuel'), pg_temp.monday(), pg_temp.monday() + 5)), pg_temp.monday() + 7, 'retour le lundi');
select throws_ok($$select public.request_leave(null, pg_temp.lt('Absence non justifiée'), current_date, current_date)$$, '22023', null, 'pas ce type pour soi');
select throws_ok($$select public.request_leave(null, pg_temp.lt('Mariage de l''agent'), pg_temp.monday(), pg_temp.monday() + 4)$$, '22023', null, 'trois jours au plus');
select throws_ok($$select public.request_leave(null, pg_temp.lt('Congé annuel'), pg_temp.monday() + 6, pg_temp.monday() + 6)$$, '22023', null, 'un dimanche seul ne se demande pas');
select throws_ok($$select public.request_leave(pg_temp.emp('Accueil'), pg_temp.lt('Congé annuel'), pg_temp.monday(), pg_temp.monday())$$, 'P0002', null, 'ni pour un collègue');
select lives_ok($$select public.request_leave(null, pg_temp.lt('Congé annuel'), pg_temp.monday(), pg_temp.monday() + 5, 'Famille')$$, 'elle demande une semaine');
select throws_ok($$select public.request_leave(null, pg_temp.lt('Maladie'), pg_temp.monday() + 5, pg_temp.monday() + 8)$$, '22023', null, 'jours déjà demandés');
select throws_ok($$select public.decide_leave((pg_temp.lv('Caisse')).id, 'ACCEPT', null, (pg_temp.lv('Caisse')).updated_at)$$, '42501', null, 'elle ne se répond pas');
select is(pg_temp.planned('Caisse'), 7, 'rien ne change avant la décision');
select pg_temp.login(9);
select is((select can_answer::text || is_final::text from public.leaves(pg_temp.fac(), current_date, current_date + 60) where employee_id = pg_temp.emp('Caisse')), 'truefalse', 'son responsable répond d''abord');
select throws_ok($$select public.decide_leave((pg_temp.lv('Caisse')).id, 'REFUSE', '', (pg_temp.lv('Caisse')).updated_at)$$, '22023', 'Indiquez pourquoi vous refusez.', 'refuser demande un motif');
select throws_ok($$select public.decide_leave((pg_temp.lv('Caisse')).id, 'ACCEPT', null, now() - interval '1 day')$$, '40001', null, 'version périmée');
select lives_ok($$select public.decide_leave((pg_temp.lv('Caisse')).id, 'ACCEPT', null, (pg_temp.lv('Caisse')).updated_at)$$, 'premier accord');
select is((pg_temp.lv('Caisse')).status, 'MANAGER_OK', 'pas encore accepté');
select throws_ok($$select public.decide_leave((pg_temp.lv('Caisse')).id, 'ACCEPT', null, (pg_temp.lv('Caisse')).updated_at)$$, '42501', null, 'il ne décide pas à la place des RH');
select pg_temp.login(21);
select lives_ok($$select public.decide_leave((pg_temp.lv('Caisse')).id, 'ACCEPT', null, (pg_temp.lv('Caisse')).updated_at)$$, 'les RH acceptent');
select is(pg_temp.planned('Caisse'), 1, 'elle quitte le planning ces jours-là');
select throws_ok($$select public.plan_shifts(pg_temp.emp('Caisse'), pg_temp.st('M'), array[pg_temp.monday()])$$, '22023', null, 'et ne s''y remet pas');
select is(k, '10.0 6', 'dix jours, dont six réservés') from (select balance || ' ' || reserved as k from public.leave_balances_today(pg_temp.fac()) where employee_id = pg_temp.emp('Caisse')) x;
select pg_temp.login(2);
select is((select count(*)::int from public.absences(pg_temp.fac(), pg_temp.monday(), pg_temp.monday() + 6)), 0, 'ses collègues ne lisent pas ses absences');
select is((select count(*)::int from public.leave_requests), 0, 'sans lire la demande');
select is((select count(*)::int from public.leaves(pg_temp.fac(), current_date, current_date + 60)), 0, 'ni la liste');
select pg_temp.login(4);
select throws_ok($$select public.cancel_leave((pg_temp.lv('Caisse')).id, 'Changé d''avis', (pg_temp.lv('Caisse')).updated_at)$$, '42501', null, 'accepté : elle passe par les RH');
select pg_temp.login(21);
select lives_ok($$select public.change_leave_end((pg_temp.lv('Caisse')).id, pg_temp.monday() + 2, 'Rappelée', (pg_temp.lv('Caisse')).updated_at)$$, 'retour plus tôt');
select is(pg_temp.planned('Caisse'), 4, 'les jours rendus reviennent au planning');
select throws_ok($$select public.cancel_leave((pg_temp.lv('Caisse')).id, '', (pg_temp.lv('Caisse')).updated_at)$$, '22023', null, 'annuler demande un motif');
select lives_ok($$select public.cancel_leave((pg_temp.lv('Caisse')).id, 'Reporté', (pg_temp.lv('Caisse')).updated_at)$$, 'annulé');
select is(pg_temp.planned('Caisse'), 7, 'tout le planning revient');

-- Un congé lointain n'empêche pas d'en prendre un proche, tant que le total tient
select lives_ok($$select public.request_leave(pg_temp.emp('Caisse'), pg_temp.lt('Congé annuel'), pg_temp.monday() + 140, pg_temp.monday() + 151)$$, 'onze jours dans cinq mois');
select lives_ok($$select public.decide_leave((pg_temp.lv('Caisse')).id, 'ACCEPT', null, (pg_temp.lv('Caisse')).updated_at)$$, 'couverts par les mois à venir');
select is((select balance || ' ' || reserved from public.leave_balances_today(pg_temp.fac()) where employee_id = pg_temp.emp('Caisse')), '10.0 11', 'le solde du jour ne baisse pas encore');
select ok((select balance between 8 and 14 from public.leave_preview(pg_temp.emp('Caisse'), pg_temp.lt('Congé annuel'), pg_temp.monday(), pg_temp.monday())), 'et il reste de quoi prendre des jours avant');
select lives_ok($$select public.cancel_leave((pg_temp.lv('Caisse')).id, 'Essai', (pg_temp.lv('Caisse')).updated_at)$$, 'annulé');
select throws_ok($$select public.leave_preview(pg_temp.emp('Caisse'), pg_temp.lt('Congé annuel'), current_date, 'infinity')$$, '22023', 'Une absence dure un an au plus.', 'pas de calcul sans fin');

-- Solde dépassé, retrait
select pg_temp.login(4);
select lives_ok($$select public.request_leave(null, pg_temp.lt('Congé annuel'), pg_temp.monday(), pg_temp.monday() + 20)$$, 'trois semaines, plus que le solde');
select pg_temp.login(21);
select throws_ok($$select public.decide_leave((pg_temp.lv('Caisse')).id, 'ACCEPT', null, (pg_temp.lv('Caisse')).updated_at)$$, '22023', null, 'les RH sont prévenues');
select lives_ok($$select public.decide_leave((pg_temp.lv('Caisse')).id, 'ACCEPT', null, (pg_temp.lv('Caisse')).updated_at, true)$$, 'et peuvent confirmer, même sans le responsable');
select lives_ok($$select public.cancel_leave((pg_temp.lv('Caisse')).id, 'Essai', (pg_temp.lv('Caisse')).updated_at)$$, 'annulé');
select pg_temp.login(4);
select lives_ok($$select public.request_leave(null, pg_temp.lt('Congé sans solde'), pg_temp.monday() + 30, pg_temp.monday() + 31)$$, 'nouvelle demande');
select lives_ok($$select public.cancel_leave((select id from public.leave_requests where status = 'REQUESTED'), null, (select updated_at from public.leave_requests where status = 'REQUESTED'))$$, 'retirée avant la réponse, sans motif');

-- Les RH : la direction décide
select pg_temp.login(21);
select lives_ok($$select public.request_leave(null, pg_temp.lt('Congé annuel'), pg_temp.monday(), pg_temp.monday())$$, 'la RH demande un jour');
select throws_ok($$select public.decide_leave((pg_temp.lv('Personnel')).id, 'ACCEPT', null, (pg_temp.lv('Personnel')).updated_at, true)$$, '42501', null, 'elle ne se l''accorde pas');
select pg_temp.login(12);
select lives_ok($$select public.decide_leave((pg_temp.lv('Personnel')).id, 'ACCEPT', null, (pg_temp.lv('Personnel')).updated_at, true)$$, 'la directrice décide');

-- Absence notée par les RH, justificatif
select pg_temp.login(21);
select throws_ok($$select public.request_leave(pg_temp.emp('Tossou'), pg_temp.lt('Congé de maternité'), current_date, current_date + 97)$$, '22023', null, 'pas de maternité pour un homme');
select lives_ok($$select public.request_leave(pg_temp.emp('Tossou'), pg_temp.lt('Maladie'), current_date - 1, current_date + 1)$$, 'un agent sans compte est malade');
select is((pg_temp.lv('Tossou')).status, 'APPROVED', 'noté par les RH : accepté d''office');
select lives_ok($$select public.record_leave_proof((pg_temp.lv('Tossou')).id, current_date)$$, 'certificat reçu');
select throws_ok($$select public.record_leave_proof((pg_temp.lv('Tossou')).id, current_date + 1)$$, '22023', null, 'pas dans le futur');
select pg_temp.login(9);
select lives_ok($$select public.request_leave(pg_temp.emp('Caisse'), pg_temp.lt('Absence non justifiée'), current_date - 2, current_date - 2)$$, 'le responsable note une absence');
select is((pg_temp.lv('Caisse')).status, 'MANAGER_OK', 'les RH la confirment');
select throws_ok($$select public.record_leave_proof((pg_temp.lv('Caisse')).id, current_date)$$, '42501', null, 'le justificatif, c''est aux RH');
select pg_temp.login(4);
select throws_ok($$select public.cancel_leave((pg_temp.lv('Caisse')).id, null, (pg_temp.lv('Caisse')).updated_at)$$, '42501', null, 'l''agente n''efface pas ce qu''un autre a noté');
select is((select can_cancel from public.leaves(pg_temp.fac(), current_date - 5, current_date, true)), false, 'et l''écran ne le lui propose pas');
select pg_temp.login(9);
select is((select can_cancel from public.leaves(pg_temp.fac(), current_date - 5, current_date)), true, 'celui qui l''a notée peut la retirer');
select throws_ok($$update public.leave_requests set status = 'APPROVED'$$, '42501', null, 'aucune écriture directe');

-- Maternité prolongée de quatre semaines au plus ; les collègues ne voient pas la durée
select pg_temp.login(21);
select lives_ok($$select public.request_leave(pg_temp.emp('Accueil'), pg_temp.lt('Congé de maternité'), pg_temp.monday(), pg_temp.monday() + 97)$$, 'quatorze semaines');
select throws_ok($$select public.change_leave_end((pg_temp.lv('Accueil')).id, pg_temp.monday() + 126, 'Suites', (pg_temp.lv('Accueil')).updated_at)$$, '22023', null, 'pas plus de quatre semaines en plus');
select lives_ok($$select public.change_leave_end((pg_temp.lv('Accueil')).id, pg_temp.monday() + 125, 'Suites', (pg_temp.lv('Accueil')).updated_at)$$, 'prolongée');
select throws_ok($$select public.save_leave_type(id, name, null, true, true, updated_at) from public.leave_types where category = 'MATERNITY'$$, '22023', null, 'sa durée ne s''efface pas');
select pg_temp.login(4);
select is((select count(*)::int from public.absences(pg_temp.fac(), pg_temp.monday() + 7, pg_temp.monday() + 13) where employee_id = pg_temp.emp('Accueil')), 0, 'une collègue ne lit pas son absence');
select pg_temp.login(21);
select is((select start_date || ' ' || end_date from public.absences(pg_temp.fac(), pg_temp.monday() + 7, pg_temp.monday() + 13) where employee_id = pg_temp.emp('Accueil')), (pg_temp.monday() + 7) || ' ' || (pg_temp.monday() + 13), 'les RH la voient, bornée à la semaine demandée');
-- Le responsable sans droit RH voit les absences de son équipe, pas celles des autres
reset role;
update public.leave_requests set status = 'APPROVED', decided_by = '00000000-0000-4000-8000-000000001021', decided_at = now() where id = (pg_temp.lv('Caisse')).id;
set local role authenticated;
select pg_temp.login(9);
select ok(exists(select 1 from public.absences(pg_temp.fac(), current_date - 5, current_date) where employee_id = pg_temp.emp('Caisse')), 'le responsable voit l''absence de son équipe');
select is((select count(*)::int from public.absences(pg_temp.fac(), pg_temp.monday() + 7, pg_temp.monday() + 13) where employee_id = pg_temp.emp('Accueil')), 0, 'mais pas celle d''un autre service');
reset role;
update public.leave_requests set status = 'MANAGER_OK', decided_by = null, decided_at = null where id = (pg_temp.lv('Caisse')).id;
set local role authenticated;

-- Compte non relié, compte détaché : aucune règle contournée
select pg_temp.login(21);
select lives_ok($$select public.request_leave(null, pg_temp.lt('Congé sans solde'), pg_temp.monday() + 40, pg_temp.monday() + 41)$$, 'la RH demande deux jours');
reset role;
update public.employees set profile_id = null where last_name = 'Personnel';
set local role authenticated;
select throws_ok($$select public.request_leave(pg_temp.emp('Tossou'), pg_temp.lt('Maladie'), current_date + 3, current_date + 3)$$, '42501', null, 'compte non relié : aucune absence notée');
select throws_ok($$select public.set_leave_balance(pg_temp.emp('Hounsa'), current_date, 10, 'x')$$, '42501', null, 'aucun solde');
select ok((select bool_and(not can_answer) from public.leaves(pg_temp.fac(), current_date - 30, current_date + 90)), 'aucune réponse');
reset role;
select ok(app.is_hr_member(e), 'un dossier détaché reste celui d''un membre des RH') from public.employees e where e.last_name = 'Personnel';
update public.employees set profile_id = '00000000-0000-4000-8000-000000001021' where last_name = 'Personnel';
set local role authenticated;
select pg_temp.login(21);

-- Départ : les congés d'après tombent, puis reviennent
select pg_temp.login(21);
select lives_ok($$select public.plan_shifts(pg_temp.emp('Tossou'), pg_temp.st('N'), array[pg_temp.monday(), pg_temp.monday() + 2])$$, 'deux nuits');
select lives_ok($$select public.request_leave(pg_temp.emp('Tossou'), pg_temp.lt('Congé sans solde'), pg_temp.monday(), pg_temp.monday())$$, 'une absence le lundi');
select lives_ok($$select public.record_departure(e.id, current_date + 5, 'RESIGNATION', null, e.updated_at) from public.employees e where e.last_name = 'Tossou'$$, 'il part avant');
select is((pg_temp.lv('Tossou')).status || pg_temp.planned('Tossou'), 'CANCELLED0', 'plus d''absence ni de nuit');
select lives_ok($$select public.cancel_departure(pg_temp.emp('Tossou'), 'Erreur')$$, 'départ annulé');
select is((pg_temp.lv('Tossou')).status || pg_temp.planned('Tossou'), 'APPROVED1', 'l''absence revient, et la seule nuit qu''elle ne couvre pas');

-- Départ pendant un congé : il s'arrête ce jour-là
select lives_ok($$select public.plan_shifts(pg_temp.emp('Hounsa'), pg_temp.st('J'), array(select pg_temp.monday() + n from generate_series(0, 5) n))$$, 'une semaine de planning');
select lives_ok($$select public.request_leave(pg_temp.emp('Hounsa'), pg_temp.lt('Maladie'), pg_temp.monday(), pg_temp.monday() + 5)$$, 'malade toute la semaine');
select lives_ok($$select public.record_departure(e.id, pg_temp.monday() + 2, 'RESIGNATION', null, e.updated_at) from public.employees e where e.last_name = 'Hounsa'$$, 'elle part le mercredi');
select is((pg_temp.lv('Hounsa')).end_date, pg_temp.monday() + 2, 'son absence s''arrête avec elle');
select lives_ok($$select public.cancel_departure(pg_temp.emp('Hounsa'), 'Erreur')$$, 'départ annulé');
select is((pg_temp.lv('Hounsa')).end_date || ' ' || pg_temp.planned('Hounsa'), (pg_temp.monday() + 5) || ' 0', 'l''absence reprend sa durée');
select lives_ok($$select public.record_departure(e.id, pg_temp.monday() + 2, 'RESIGNATION', null, e.updated_at) from public.employees e where e.last_name = 'Hounsa'$$, 'elle part encore');
select lives_ok($$select public.cancel_leave((pg_temp.lv('Hounsa')).id, 'Erreur', (pg_temp.lv('Hounsa')).updated_at)$$, 'l''absence est annulée entre-temps');
select is(pg_temp.planned('Hounsa'), 3, 'trois jours reviennent');
select lives_ok($$select public.cancel_departure(pg_temp.emp('Hounsa'), 'Erreur')$$, 'puis le départ');
select is(pg_temp.planned('Hounsa'), 6, 'et le reste du planning avec lui');

-- Départ avancé puis repoussé : l'absence retrouve sa durée, et pas plus que le départ
reset role;
insert into public.leave_requests (organization_id, facility_id, employee_id, leave_type_id, start_date, end_date, status, decided_at)
select organization_id, facility_id, id, pg_temp.lt('Maladie'), current_date + 50, current_date + 65, 'APPROVED', now() from public.employees where last_name = 'Hounsa';
update public.employees set departure_date = current_date + 55, departure_reason = 'RESIGNATION' where last_name = 'Hounsa';
update public.employees set departure_date = current_date + 48, departure_reason = 'RESIGNATION' where last_name = 'Hounsa';
update public.employees set departure_date = current_date + 60, departure_reason = 'RESIGNATION' where last_name = 'Hounsa';
select is((pg_temp.lv('Hounsa')).status || (pg_temp.lv('Hounsa')).end_date, 'APPROVED' || current_date + 60, 'jusqu''au nouveau départ');
update public.employees set departure_date = null, departure_reason = null where last_name = 'Hounsa';
select is((pg_temp.lv('Hounsa')).end_date, current_date + 65, 'puis en entier');
-- Acceptée pendant un départ : seuls les jours vus sont acceptés
update public.leave_requests set status = 'MANAGER_OK' where id = (pg_temp.lv('Hounsa')).id;
update public.employees set departure_date = current_date + 52, departure_reason = 'RESIGNATION' where last_name = 'Hounsa';
set local role authenticated;
select lives_ok($$select public.decide_leave((pg_temp.lv('Hounsa')).id, 'ACCEPT', null, (pg_temp.lv('Hounsa')).updated_at)$$, 'acceptée raccourcie');
reset role;
update public.employees set departure_date = null, departure_reason = null where last_name = 'Hounsa';
select is((pg_temp.lv('Hounsa')).end_date, current_date + 52, 'elle ne s''allonge pas toute seule');
set local role authenticated;

-- Pointage annulé pendant une absence : l'horaire quitte le planning
reset role;
insert into public.shifts (organization_id, facility_id, employee_id, shift_type_id, work_date, starts_at, ends_at, break_minutes)
select organization_id, facility_id, id, pg_temp.st('M'), current_date - 5, (current_date - 5 + time '07:00') at time zone 'Africa/Porto-Novo', (current_date - 5 + time '14:00') at time zone 'Africa/Porto-Novo', 0 from public.employees where last_name = 'Hounsa';
insert into public.attendances (organization_id, facility_id, employee_id, shift_id, clocked_in_at, clocked_out_at)
select s.organization_id, s.facility_id, s.employee_id, s.id, s.starts_at, s.ends_at from public.shifts s where s.employee_id = pg_temp.emp('Hounsa') and s.work_date = current_date - 5;
set local role authenticated;
select lives_ok($$select public.request_leave(pg_temp.emp('Hounsa'), pg_temp.lt('Maladie'), current_date - 5, current_date - 5)$$, 'absente un jour pourtant pointé');
select is((select worked_days from public.leaves(pg_temp.fac(), current_date - 5, current_date - 5) where employee_id = pg_temp.emp('Hounsa')), 1, 'les RH en sont averties');
select lives_ok($$select public.cancel_attendance((select id from public.attendances where employee_id = pg_temp.emp('Hounsa')), 'Erreur')$$, 'pointage annulé');
set constraints all immediate;
select is((select status from public.shifts where employee_id = pg_temp.emp('Hounsa') and work_date = current_date - 5), 'CANCELLED', 'elle n''est pas « sans pointage » ce jour-là');

-- Heures supplémentaires -----------------------------------------------------------
reset role;
create function pg_temp.last_monday() returns date language sql as $$ select date_trunc('week', current_date)::date - 14 $$;
create function pg_temp.work(p_last text, p_day int, p_from time, p_hours numeric) returns void language sql security definer as $$
  insert into public.attendances (organization_id, facility_id, employee_id, clocked_in_at, clocked_out_at)
  select organization_id, facility_id, id, (pg_temp.last_monday() + p_day + p_from) at time zone 'Africa/Porto-Novo', (pg_temp.last_monday() + p_day + p_from) at time zone 'Africa/Porto-Novo' + p_hours * interval '1 hour'
  from public.employees where last_name = p_last
$$;
create function pg_temp.ot(p_last text) returns text language sql security definer as $$
  select concat_ws(' ', worked, m12, m35, m50_day, m50_night, m100) from app.overtime_minutes(array[pg_temp.emp(p_last)], pg_temp.last_monday())
$$;
grant execute on all functions in schema pg_temp to authenticated;
-- Cinq jours de dix heures : 41e à 48e à 12 %, puis 35 %.
select pg_temp.work('Caisse', n, '08:00', 10) from generate_series(0, 4) n;
select is(pg_temp.ot('Caisse'), '3000 480 120 0 0 0', 'cinquante heures de jour');
select pg_temp.work('Caisse', 6, '08:00', 2);
select is(pg_temp.ot('Caisse'), '3120 480 120 120 0 0', 'deux heures un dimanche : 50 %');
-- Quatre nuits de dix heures font quarante heures normales ; la cinquième se majore, minuit compris.
select pg_temp.work('Accueil', n, '21:00', 10) from generate_series(0, 4) n;
select is(pg_temp.ot('Accueil'), '3000 0 120 0 480 0', 'la cinquième nuit : huit heures de nuit, puis deux de jour après la 48e');
select pg_temp.work('Accueil', 6, '21:00', 10);
select is(pg_temp.ot('Accueil'), '3180 0 120 0 480 180', 'nuit du dimanche : trois heures avant minuit, le reste à la semaine suivante');
insert into public.public_holidays (organization_id, holiday_date, name) values (pg_temp.org(), pg_temp.last_monday() + 5, 'Fête') on conflict (organization_id, holiday_date) do update set is_active = true;
select is(pg_temp.ot('Accueil'), '3180 0 0 120 180 480', 'samedi férié : la nuit après minuit à 100 %');
-- La pause d'un horaire se retire comme dans les présences.
insert into public.shifts (organization_id, facility_id, employee_id, shift_type_id, work_date, starts_at, ends_at, break_minutes)
select organization_id, facility_id, id, pg_temp.st('J'), pg_temp.last_monday(), (pg_temp.last_monday() + time '08:00') at time zone 'Africa/Porto-Novo', (pg_temp.last_monday() + time '17:00') at time zone 'Africa/Porto-Novo', 60
from public.employees where last_name = 'Caisse';
select app.match_attendances(pg_temp.emp('Caisse'), pg_temp.last_monday()::timestamptz, now());
select is(pg_temp.ot('Caisse'), '3060 480 60 120 0 0', 'une heure de pause en moins');

set local role authenticated;
select pg_temp.login(9);
select is((select state || ' ' || total || ' ' || can_decide from public.team_overtime(pg_temp.fac(), pg_temp.last_monday()) where employee_id = pg_temp.emp('Caisse')), 'TO_DECIDE 660 true', 'le responsable les voit');
select ok(not exists (select 1 from public.team_overtime(pg_temp.fac(), pg_temp.last_monday()) where employee_id = pg_temp.emp('Accueil')), 'mais pas celles d''une autre équipe');
select throws_ok($$select public.decide_overtime(pg_temp.emp('Caisse'), pg_temp.last_monday(), 'ACCEPT', null, array[540, 0, 120, 0, 0])$$, '40001', null, 'même total, autres taux');
select throws_ok($$select public.decide_overtime(pg_temp.emp('Caisse'), pg_temp.last_monday(), 'REFUSE', '', array[480, 60, 120, 0, 0])$$, '22023', null, 'refuser demande un motif');
select throws_ok($$select public.decide_overtime(pg_temp.emp('Caisse'), date_trunc('week', current_date)::date, 'ACCEPT', null, array[0, 0, 0, 0, 0])$$, '22023', null, 'pas avant la fin de la semaine');
select lives_ok($$select public.decide_overtime(pg_temp.emp('Caisse'), pg_temp.last_monday(), 'ACCEPT', null, array[480, 60, 120, 0, 0])$$, 'acceptées');
select throws_ok($$select public.decide_overtime(pg_temp.emp('Caisse'), pg_temp.last_monday(), 'REFUSE', 'Non', array[480, 60, 120, 0, 0])$$, '40001', null, 'un écran périmé n''écrase pas la réponse');
select is((select state || ' ' || year_minutes from public.team_overtime(pg_temp.fac(), pg_temp.last_monday()) where employee_id = pg_temp.emp('Caisse')), 'APPROVED 0', 'l''année compte les autres semaines');
select pg_temp.login(4);
select is((select count(*)::int from public.overtime_weeks), 1, 'elle lit les siennes');
select throws_ok($$select public.decide_overtime(pg_temp.emp('Caisse'), pg_temp.last_monday(), 'ACCEPT', null, array[480, 60, 120, 0, 0])$$, '42501', null, 'sans pouvoir y répondre');
reset role;
select pg_temp.work('Caisse', 5, '08:00', 1);
set local role authenticated;
select pg_temp.login(9);
select is((select state from public.team_overtime(pg_temp.fac(), pg_temp.last_monday()) where employee_id = pg_temp.emp('Caisse')), 'CHANGED', 'un pointage corrigé après coup se voit');
reset role;
insert into public.attendances (organization_id, facility_id, employee_id, clocked_in_at) select organization_id, facility_id, id, (pg_temp.last_monday() + 6 + time '15:00') at time zone 'Africa/Porto-Novo' from public.employees where last_name = 'Caisse';
set local role authenticated;
select throws_ok($$select public.decide_overtime(pg_temp.emp('Caisse'), pg_temp.last_monday(), 'ACCEPT', null, array[480, 60, 180, 0, 0])$$, '22023', null, 'un départ manque : à corriger d''abord');

reset role;
insert into public.attendances (organization_id, facility_id, employee_id, clocked_in_at) select organization_id, facility_id, id, (pg_temp.last_monday() - 1 + time '21:00') at time zone 'Africa/Porto-Novo' from public.employees where last_name = 'Hounsa';
select ok((select unfinished from app.overtime_minutes(array[pg_temp.emp('Hounsa')], pg_temp.last_monday())), 'la nuit du dimanche d''avant sans départ bloque aussi cette semaine');
select throws_ok($$delete from public.leave_requests$$, '22023', null, 'une demande ne s''efface pas');
select * from finish();
rollback;
