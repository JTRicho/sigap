-- Ressources humaines : calcul de la paie, régularisations, étapes, bulletins, taux, droits.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
set local timezone = 'Africa/Porto-Novo';
select no_plan();

-- 2 accueil · 4 caisse · 9 DF · 11 comptable · 12 directrice · 21 RH
create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'), 'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.org() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.emp(p_last text) returns uuid language sql security definer as $$ select e.id from public.employees e where e.last_name = p_last $$;
create function pg_temp.brackets() returns jsonb language sql as $$ select its_brackets from public.payroll_rates limit 1 $$;
create function pg_temp.m(p_back int) returns date language sql as $$ select (date_trunc('month', current_date) - make_interval(months => p_back))::date $$;
-- Calcul seul, sans rien enregistrer : une paie du mois voulu.
create function pg_temp.calc(p_last text, p_month date) returns jsonb language plpgsql as $$
declare r public.payroll_runs; v jsonb;
begin
  r.id := gen_random_uuid(); r.organization_id := pg_temp.org(); r.facility_id := pg_temp.fac(); r.month := p_month;
  select c.data || jsonb_build_object('issues', (select string_agg(i ->> 'code', ' ' order by i ->> 'code') from jsonb_array_elements(c.issues) i)) into v from app.compute_payroll(r, pg_temp.emp(p_last)) c;
  return v;
end $$;
create function pg_temp.line(p jsonb, p_code text) returns bigint language sql as $$ select sum((l ->> 'amount')::bigint)::bigint from jsonb_array_elements(p -> 'lines') l where l ->> 'code' = p_code $$;
create function pg_temp.off(p_last text, p_category text, p_from date, p_to date) returns void language sql security definer as $$
  insert into public.leave_requests (organization_id, facility_id, employee_id, leave_type_id, start_date, end_date, status, decided_at, decided_by)
  select e.organization_id, e.facility_id, e.id, (select t.id from public.leave_types t where t.category = p_category limit 1), p_from, p_to, 'APPROVED', now(), '00000000-0000-4000-8000-000000001009' from public.employees e where e.last_name = p_last
$$;
create function pg_temp.work(p_last text, p_day date, p_start time, p_hours int) returns void language sql security definer as $$
  insert into public.attendances (organization_id, facility_id, employee_id, clocked_in_at, clocked_out_at)
  select organization_id, facility_id, id, (p_day + p_start) at time zone 'Africa/Porto-Novo', (p_day + p_start) at time zone 'Africa/Porto-Novo' + make_interval(hours => p_hours) from public.employees where last_name = p_last
$$;
-- Semaine acceptée telle que calculée.
create function pg_temp.approve(p_last text, p_monday date) returns void language sql security definer as $$
  insert into public.overtime_weeks (organization_id, facility_id, employee_id, week_start, worked_minutes, minutes_12, minutes_35, minutes_50_day, minutes_50_night, minutes_100, status, decided_by)
  select e.organization_id, e.facility_id, e.id, p_monday, o.worked, o.m12, o.m35, o.m50_day, o.m50_night, o.m100, 'APPROVED', '00000000-0000-4000-8000-000000001009'
  from public.employees e cross join lateral app.overtime_minutes(array[e.id], p_monday) o where e.last_name = p_last
  on conflict (employee_id, week_start) do update set worked_minutes = excluded.worked_minutes, minutes_12 = excluded.minutes_12, minutes_35 = excluded.minutes_35, minutes_50_day = excluded.minutes_50_day
$$;
grant execute on all functions in schema pg_temp to authenticated;

alter table public.shifts disable trigger guard_delete;
delete from public.shifts;
alter table public.shifts enable trigger guard_delete;
update public.public_holidays set is_active = false;
-- Des contrats anciens, pour calculer sur des mois fixes de 2026 quelle que soit la date du test.
alter table public.employment_contracts disable trigger user;
alter table public.contract_terms disable trigger user;
update public.employees set hire_date = '2015-01-01';
update public.employment_contracts set start_date = '2015-01-01';
update public.contract_terms set effective_date = '2015-01-01';
update public.contract_terms set base_salary = 300000 where contract_id = (select id from public.employment_contracts where employee_id = pg_temp.emp('Caisse'));

-- Impôt : formule donnée par Richo ------------------------------------------------
select is(app.income_tax(pg_temp.brackets(), 60000), 0::bigint, 'pas d''impôt jusqu''à 60 000');
select is(app.income_tax(pg_temp.brackets(), 61000), 100::bigint, '10 % ensuite');
select is(app.income_tax(pg_temp.brackets(), 150000), 9000::bigint, '150 000');
select is(app.income_tax(pg_temp.brackets(), 250000), 24000::bigint, '250 000');
select is(app.income_tax(pg_temp.brackets(), 300000), 33500::bigint, '300 000 : l''exemple de la note');
select is(app.income_tax(pg_temp.brackets(), 500000), 71500::bigint, '500 000');
select is(app.income_tax(pg_temp.brackets(), 1000000), 221500::bigint, '30 % au-delà');

-- Taux ----------------------------------------------------------------------------
select throws_ok($$select pg_temp.calc('Caisse', '2026-07-01')$$, '22023', null, 'sans taux accidents, aucun calcul');
set local role authenticated;
select pg_temp.login(21);
select throws_ok($$select public.set_accident_rate(pg_temp.m(2), 5)$$, '22023', null, 'entre 1 et 4 %');
select lives_ok($$select public.set_accident_rate(pg_temp.m(2), 2)$$, 'les RH choisissent le taux');
select throws_ok($$select public.save_payroll_rates(pg_temp.m(2), '{}')$$, '42501', null, 'mais pas les autres taux');
select pg_temp.login(4);
select throws_ok($$select public.set_accident_rate(pg_temp.m(2), 1)$$, '42501', null, 'un caissier ne règle rien');
select is((select count(*)::int from public.payroll_rates), 0, 'et ne lit pas les taux');
reset role;
update public.payroll_rates set cnss_accident = 1;

-- L'exemple de la note ---------------------------------------------------------------
create temporary table k as select pg_temp.calc('Caisse', '2026-07-01') as d;
select is((select array[(d ->> 'gross')::int, (d ->> 'cnss')::int, (d ->> 'tax')::int, (d ->> 'net')::int, (d ->> 'employer_total')::int] from k), array[300000, 10800, 33500, 255700, 61200], 'brut 300 000 : net 255 700, la clinique ajoute 61 200');
select is((pg_temp.calc('Caisse', '2026-03-01') ->> 'net')::int, 254700, 'redevance de mars');
select is((pg_temp.calc('Caisse', '2026-06-01') ->> 'net')::int, 252700, 'redevance de juin');
select is((pg_temp.calc('Hounsa', '2026-06-01') ->> 'tv_fee')::int, 0, 'pas de redevance à 60 000');
select is(pg_temp.calc('Zinsou', '2026-06-01'), null, 'un prestataire n''a pas de bulletin');

-- Mois incomplet : juin 2026 compte 26 jours du lundi au samedi ------------------------
savepoint partial;
update public.employment_contracts set start_date = '2026-06-16' where employee_id = pg_temp.emp('Caisse');
update public.contract_terms set effective_date = '2026-06-16' where contract_id = (select id from public.employment_contracts where employee_id = pg_temp.emp('Caisse'));
select is((pg_temp.calc('Caisse', '2026-06-01') ->> 'gross')::int, 150000, 'embauche le 16 : 13 jours sur 26');
insert into public.employment_contracts select (jsonb_populate_record(c, jsonb_build_object('id', gen_random_uuid(), 'contract_number', 'T1', 'start_date', '2026-01-01', 'ended_on', '2026-06-15', 'status', 'ENDED', 'submission_id', null))).* from public.employment_contracts c where employee_id = pg_temp.emp('Caisse');
insert into public.contract_terms (organization_id, facility_id, contract_id, term_number, effective_date, base_salary, weekly_hours, status) select organization_id, facility_id, id, 1, '2026-01-01', 200000, 40, 'ACTIVE' from public.employment_contracts where contract_number = 'T1';
select is((pg_temp.calc('Caisse', '2026-06-01') ->> 'gross')::int, 250000, 'deux contrats dans le mois : chacun ses jours');
rollback to partial;

-- Absences ---------------------------------------------------------------------------
savepoint absent;
select pg_temp.off('Caisse', 'ANNUAL', '2026-06-01', '2026-06-06');
select is((pg_temp.calc('Caisse', '2026-06-01') ->> 'gross')::int, 300000, 'congé annuel : salaire maintenu');
select pg_temp.off('Caisse', 'UNJUSTIFIED', '2026-06-08', '2026-06-14');
select is(pg_temp.line(pg_temp.calc('Caisse', '2026-06-01'), 'ABSENCE'), round(-300000 * 6 / 26.0)::bigint, 'une semaine non justifiée : six jours, sans le dimanche');
select pg_temp.off('Caisse', 'UNPAID', '2026-06-21', '2026-06-21');
select is(pg_temp.line(pg_temp.calc('Caisse', '2026-06-01'), 'ABSENCE'), round(-300000 * 6 / 26.0)::bigint - round(300000 / 26.0)::bigint, 'un dimanche seul compte pour un jour');
rollback to absent;
select pg_temp.off('Caisse', 'UNPAID', '2026-05-20', '2026-07-10');
select is((pg_temp.calc('Caisse', '2026-06-01') ->> 'net')::int, 0, 'un mois entier sans solde : rien, et rien de négatif');
rollback to absent;

-- Maladie : au-delà de cinq ans, six mois entiers ; de un à cinq ans, trois mois entiers puis trois à moitié ; avant un an, la durée du préavis.
create function pg_temp.sick(p_hire date, p_day date) returns numeric language plpgsql as $$
declare e public.employees; begin select * into e from public.employees where id = pg_temp.emp('Caisse'); e.hire_date := p_hire; return app.sick_pay(e, '2026-01-01', p_day); end $$;
select pg_temp.off('Caisse', 'SICK', '2026-01-01', '2026-10-31');
select is(array[pg_temp.sick('2015-01-01', '2026-06-29'), pg_temp.sick('2015-01-01', '2026-06-30')], array[1, 0]::numeric[], 'plus de cinq ans : 180 jours');
select is(array[pg_temp.sick('2023-01-01', '2026-03-31'), pg_temp.sick('2023-01-01', '2026-04-01'), pg_temp.sick('2023-01-01', '2026-06-29'), pg_temp.sick('2023-01-01', '2026-06-30')], array[1, 0.5, 0.5, 0]::numeric[], 'de un à cinq ans : 90 jours entiers, 90 à moitié');
select is(array[pg_temp.sick('2025-06-01', '2026-01-30'), pg_temp.sick('2025-06-01', '2026-01-31')], array[1, 0]::numeric[], 'avant un an, agent d''exécution : 30 jours');
update public.employees set hire_date = '2023-01-01' where last_name = 'Caisse';
select is((pg_temp.calc('Caisse', '2026-05-01') ->> 'gross')::int, 150000, 'un mois à moitié');
select ok(pg_temp.calc('Caisse', '2026-05-01') ->> 'issues' like '%PROOF_MISSING%', 'certificat attendu');
rollback to absent;

-- Retour après un départ, ou autre poste : les arrêts d'avant gardent leurs règles.
select pg_temp.off('Caisse', 'SICK', '2026-04-01', '2026-06-30');
insert into public.employee_history (organization_id, facility_id, employee_id, event, event_date, position_id) select organization_id, facility_id, id, 'HIRED', '2015-01-01', position_id from public.employees where last_name = 'Caisse';
update public.employees set hire_date = '2026-07-15' where last_name = 'Caisse';
select is((pg_temp.calc('Caisse', '2026-06-01') ->> 'gross')::int, 300000, 'réembauché en juillet : l''arrêt de juin reste payé en entier');
rollback to absent;

-- Vacataire salarié, stagiaire ----------------------------------------------------------
update public.employment_contracts set contract_type = 'SESSIONAL', pay_profile = 'EMPLOYEE' where employee_id = pg_temp.emp('Zinsou');
update public.contract_terms set base_salary = 20000 where contract_id = (select id from public.employment_contracts where employee_id = pg_temp.emp('Zinsou'));
select is(pg_temp.calc('Zinsou', '2026-06-01'), null, 'aucune vacation : pas de bulletin');
select pg_temp.work('Zinsou', '2026-06-02', '08:00', 5);
select pg_temp.work('Zinsou', '2026-06-30', '21:00', 10);
select is((pg_temp.calc('Zinsou', '2026-06-01') ->> 'gross')::int, 40000, 'deux venues, celle qui finit en juillet comprise');
update public.employment_contracts set contract_type = 'INTERNSHIP', end_date = '2027-01-01' where employee_id = pg_temp.emp('Caisse');
select is((select array[(d ->> 'cnss')::int, (d ->> 'cnss_employer')::int, (d ->> 'tax')::int] from (select pg_temp.calc('Caisse', '2026-07-01') as d) x), array[0, 0, 33500], 'stagiaire : pas de CNSS');
update public.employment_contracts set end_date = '2026-06-15' where employee_id = pg_temp.emp('Caisse');
insert into public.employment_contracts select (jsonb_populate_record(c, jsonb_build_object('id', gen_random_uuid(), 'contract_number', 'T2', 'contract_type', 'PERMANENT', 'start_date', '2026-06-16', 'end_date', null, 'submission_id', null))).* from public.employment_contracts c where employee_id = pg_temp.emp('Caisse');
insert into public.contract_terms (organization_id, facility_id, contract_id, term_number, effective_date, base_salary, weekly_hours, status) select organization_id, facility_id, id, 1, '2026-06-16', 300000, 40, 'ACTIVE' from public.employment_contracts where contract_number = 'T2';
select is((select array[(d ->> 'gross')::int, (d ->> 'social_base')::int] from (select pg_temp.calc('Caisse', '2026-06-01') as d) x), array[300000, 150000], 'stagiaire puis salarié : CNSS sur la seconde moitié seulement');
rollback to absent;

-- Heures supplémentaires : semaine du 1er au 7 juin, puis du 29 juin au 5 juillet ------------------------
select pg_temp.work('Caisse', d::date, '08:00', 10) from generate_series('2026-06-01'::date, '2026-06-05', interval '1 day') d;
select ok(pg_temp.calc('Caisse', '2026-06-01') ->> 'issues' like '%OVERTIME_PENDING%', 'heures sans réponse : signalées');
select is(pg_temp.line(pg_temp.calc('Caisse', '2026-06-01'), 'OVERTIME'), null, 'et pas payées');
select pg_temp.approve('Caisse', '2026-06-01');
select is(pg_temp.line(pg_temp.calc('Caisse', '2026-06-01'), 'OVERTIME'), round(300000 / 173.33 * (8 * 1.12 + 2 * 1.35))::bigint, 'huit heures à 12 %, deux à 35 %');
select pg_temp.work('Caisse', '2026-06-06', '08:00', 2);
select ok(pg_temp.calc('Caisse', '2026-06-01') ->> 'issues' like '%OVERTIME_CHANGED%', 'pointage corrigé après la réponse : bloqué');
select pg_temp.work('Caisse', d::date, '08:00', 10) from generate_series('2026-06-29'::date, '2026-07-03', interval '1 day') d;
select pg_temp.approve('Caisse', '2026-06-29');
select is(jsonb_array_length(pg_temp.calc('Caisse', '2026-06-01') -> 'overtime'), 1, 'une semaine à cheval se paie avec le mois de son dimanche');
select is(pg_temp.calc('Caisse', '2026-07-01') #>> '{overtime,0,week}', '2026-06-29', 'donc en juillet');
rollback to absent;
update public.contract_terms set weekly_hours = 20 where contract_id = (select id from public.employment_contracts where employee_id = pg_temp.emp('Caisse'));
select pg_temp.work('Caisse', d::date, '08:00', 9) from generate_series('2026-06-01'::date, '2026-06-05', interval '1 day') d;
select pg_temp.approve('Caisse', '2026-06-01');
select is(pg_temp.line(pg_temp.calc('Caisse', '2026-06-01'), 'OVERTIME'), round(300000 / 86.67 * 5 * 1.12)::bigint, 'à temps partiel, l''heure se compte sur les heures du contrat');
rollback to absent;

-- Étapes ---------------------------------------------------------------------------------------
alter table public.employment_contracts enable trigger user;
alter table public.contract_terms enable trigger user;
update public.payroll_rates set tv_fee_march = 0, tv_fee_june = 0;
create function pg_temp.run() returns uuid language sql security definer as $$ select id from public.payroll_runs where status <> 'CANCELLED' order by month desc limit 1 $$;
create function pg_temp.slip(p_last text) returns public.payslips language sql security definer as $$ select p.* from public.payslips p where p.run_id = pg_temp.run() and p.employee_id = pg_temp.emp(p_last) $$;
create function pg_temp.net() returns bigint language sql security definer as $$ select sum(net)::bigint from public.payslips where run_id = pg_temp.run() $$;
-- Envoi en confirmant le calcul affiché ; validation de l'envoi affiché.
create function pg_temp.seen() returns timestamptz language sql security definer as $$ select coalesce(submitted_at, calculated_at) from public.payroll_runs where id = pg_temp.run() $$;
create function pg_temp.send() returns text language sql as $$ select public.submit_payroll(pg_temp.run(), pg_temp.seen()) ->> 'result' $$;
create function pg_temp.accept() returns void language sql as $$ select public.decide_payroll(pg_temp.run(), 'VALIDATE', null, pg_temp.net(), pg_temp.seen()) $$;
grant execute on all functions in schema pg_temp to authenticated;
set local role authenticated;
select pg_temp.login(9);
select throws_ok($$select public.open_payroll(pg_temp.fac(), pg_temp.m(2))$$, '42501', null, 'le directeur financier ne prépare pas la paie');
select pg_temp.login(21);
select throws_ok($$select public.open_payroll(pg_temp.fac(), pg_temp.m(-1))$$, '22023', null, 'pas un mois à venir');
select throws_ok($$select public.open_payroll(pg_temp.fac(), pg_temp.m(4))$$, '22023', null, 'ni un mois trop ancien');
select lives_ok($$select public.open_payroll(pg_temp.fac(), pg_temp.m(1))$$, 'ouverte sur le mauvais mois');
select lives_ok($$select public.cancel_payroll(pg_temp.run())$$, 'abandonnée');
select lives_ok($$select public.open_payroll(pg_temp.fac(), pg_temp.m(2))$$, 'paie ouverte');
select throws_ok($$select public.open_payroll(pg_temp.fac(), pg_temp.m(1))$$, '22023', null, 'une seule à la fois');
select is((pg_temp.slip('Caisse')).net, 255700::bigint, 'bulletin calculé');
select is((select count(*)::int from public.payroll_gaps(pg_temp.run())), 0, 'personne sans contrat');
select throws_ok($$select public.add_payroll_input(pg_temp.run(), pg_temp.emp('Personnel'), 'BONUS', 'Prime', 10000)$$, '42501', null, 'jamais sa propre paie');
select throws_ok($$select public.add_payroll_input(pg_temp.run(), pg_temp.emp('Zinsou'), 'BONUS', 'Prime', 10000)$$, '22023', null, 'un prestataire n''a pas de paie');
select throws_ok($$select public.add_payroll_input(pg_temp.run(), pg_temp.emp('Caisse'), 'BONUS', 'Prime', -10000)$$, '22023', null, 'une prime est positive');
select lives_ok($$select public.add_payroll_input(pg_temp.run(), pg_temp.emp('Caisse'), 'BONUS', 'Prime de caisse', 20000)$$, 'prime');
select lives_ok($$select public.add_payroll_input(pg_temp.run(), pg_temp.emp('Caisse'), 'BENEFIT', 'Logement fourni', 30000)$$, 'avantage en nature');
select lives_ok($$select public.add_payroll_input(pg_temp.run(), pg_temp.emp('Caisse'), 'REIMBURSEMENT', 'Frais de mission', 5000)$$, 'remboursement');
select lives_ok($$select public.add_payroll_input(pg_temp.run(), pg_temp.emp('Caisse'), 'DEDUCTION', 'Prêt', 15000)$$, 'retenue');
-- Brut 350 000 : CNSS 12 600, ITS 43 000 ; net = 350 000 - 30 000 - 12 600 - 43 000 + 5 000 - 15 000.
select is((pg_temp.slip('Caisse')).gross, 350000::bigint, 'prime et avantage dans le brut');
select is((pg_temp.slip('Caisse')).net, 254400::bigint, 'net');
select lives_ok($$select public.add_payroll_input(pg_temp.run(), pg_temp.emp('Caisse'), 'DEDUCTION', 'Trop', 900000)$$, 'retenue trop forte');
select is(pg_temp.send(), 'TO_FIX', 'un net négatif bloque l''envoi');
select lives_ok($$select public.remove_payroll_input((select id from public.payroll_inputs where label = 'Trop'))$$, 'retirée');
select is(public.submit_payroll(pg_temp.run()) ->> 'result', 'TO_CONFIRM', 'des points à vérifier : confirmation demandée');
create temporary table seen as select pg_temp.seen() as at;
select lives_ok($$select public.add_payroll_input(pg_temp.run(), pg_temp.emp('Caisse'), 'BONUS', 'Oubli', 1000)$$, 'un élément ajouté entre-temps');
select is(public.submit_payroll(pg_temp.run(), (select at from seen)) ->> 'result', 'TO_CONFIRM', 'la confirmation d''un ancien calcul ne vaut plus');
select lives_ok($$select public.remove_payroll_input((select id from public.payroll_inputs where label = 'Oubli'))$$, 'retiré');
select throws_ok($$select pg_temp.accept()$$, '42501', null, 'les RH ne valident pas');
select is(pg_temp.send(), 'SENT', 'envoyée');
select throws_ok($$select public.add_payroll_input(pg_temp.run(), pg_temp.emp('Caisse'), 'BONUS', 'Prime', 1)$$, '40001', null, 'envoyée : plus rien ne s''ajoute');
select lives_ok($$select public.withdraw_payroll(pg_temp.run())$$, 'reprise');
select is(pg_temp.send(), 'SENT', 'renvoyée');
select pg_temp.login(4);
select is((select count(*)::int from public.payslips), 0, 'l''agent ne lit pas un calcul en cours');
select throws_ok($$select * from public.payroll_list(pg_temp.fac())$$, '42501', null, 'ni la liste des paies');
select pg_temp.login(12);
select throws_ok($$select pg_temp.accept()$$, '42501', null, 'la directrice lit, sans valider');
select is((select count(*)::int from public.payroll_list(pg_temp.fac())), 1, 'elle lit');
select pg_temp.login(9);
select is((select can_validate from public.payroll_list(pg_temp.fac())), true, 'au directeur financier de valider');
select throws_ok($$select public.decide_payroll(pg_temp.run(), 'RETURN', ' ')$$, '22023', null, 'un renvoi demande un motif');
select lives_ok($$select public.decide_payroll(pg_temp.run(), 'RETURN', 'Vérifier les primes')$$, 'renvoyée aux RH');
select pg_temp.login(21);
select is((select return_note from public.payroll_list(pg_temp.fac())), 'Vérifier les primes', 'le motif est lu');
select is(pg_temp.send(), 'SENT', 'nouvel envoi');
select pg_temp.login(9);
select throws_ok($$select public.decide_payroll(pg_temp.run(), 'VALIDATE', null, 1, pg_temp.seen())$$, '40001', null, 'le total lu n''est plus le bon');
select throws_ok($$select public.decide_payroll(pg_temp.run(), 'VALIDATE', null, pg_temp.net(), (select at from seen))$$, '40001', null, 'même total, mais un autre envoi que celui lu');
reset role;
savepoint moved;
select pg_temp.off('Caisse', 'UNPAID', pg_temp.m(2), pg_temp.m(2) + 6);
set local role authenticated;
select throws_ok($$select pg_temp.accept()$$, '40001', null, 'une absence acceptée depuis l''envoi : à recalculer');
reset role;
rollback to moved;
set local role authenticated;
select lives_ok($$select pg_temp.accept()$$, 'validée');
select is((select count(*)::int from public.payslips where issues <> '[]'), 0, 'les points vérifiés ne restent pas sur le bulletin');
select matches((pg_temp.slip('Caisse')).payslip_number::text, '^BUL', 'bulletin numéroté');
select throws_ok($$select public.save_payroll_rates(pg_temp.m(2), '{"its_brackets": [{"up_to": null, "rate": 1}]}')$$, '22023', null, 'les taux d''un mois payé ne bougent plus');
select pg_temp.login(4);
select is((select count(*)::int from public.payslips), 1, 'l''agent lit son bulletin, et lui seul');
reset role;
select throws_ok($$update public.payslips set data = data || '{"net": 1}' where employee_id = pg_temp.emp('Caisse')$$, '22023', null, 'un bulletin validé ne change pas');
select throws_ok($$delete from public.payslips$$, '22023', null, 'et ne s''efface pas');
select throws_ok($$update public.payroll_runs set status = 'DRAFT' where status = 'VALIDATED'$$, '22023', null, 'la paie non plus');
select throws_ok($$update public.payroll_runs set status = 'DRAFT'$$, '22023', null, 'ni une paie abandonnée');

-- Taux du mois suivant ---------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login(9);
create function pg_temp.values(p jsonb) returns jsonb language sql as $$
  select '{"cnss_employee": 3.6, "cnss_employer": 6.4, "cnss_family": 9, "vps": 4, "tv_fee_march": 0, "tv_fee_june": 0, "tv_fee_above": 60000, "its_brackets": [{"up_to": 60000, "rate": 0}, {"up_to": null, "rate": 10}]}'::jsonb || p
$$;
select throws_ok($$select public.save_payroll_rates(pg_temp.m(1), pg_temp.values('{"its_brackets": [{"up_to": 60000, "rate": 0}, {"up_to": 50000, "rate": 5}, {"up_to": null, "rate": 10}]}'))$$, '22023', null, 'des tranches dans le désordre');
select throws_ok($$select public.save_payroll_rates(pg_temp.m(1), pg_temp.values('{"vps": null}'))$$, '22023', 'Un taux est vide ou illisible.', 'un taux vide');
select throws_ok($$select public.save_payroll_rates(pg_temp.m(1), pg_temp.values('{"vps": "abc"}'))$$, '22023', 'Un taux est vide ou illisible.', 'un taux illisible');
savepoint rates;
select pg_temp.login(21);
select pg_temp.login(9);
select throws_ok($$select public.set_accident_rate(pg_temp.m(0), 3)$$, '42501', null, 'le taux accidents revient aux RH');
select pg_temp.login(21);
select lives_ok($$select public.set_accident_rate(pg_temp.m(0), 3)$$, 'accidents : 3 % à partir de ce mois');
select pg_temp.login(9);
select lives_ok($$select public.save_payroll_rates(pg_temp.m(1), pg_temp.values('{}'))$$, 'nouveaux taux un mois plus tôt');
select is((select jsonb_array_length(its_brackets) || ' ' || cnss_accident from public.payroll_rates where effective_month = pg_temp.m(0)), '2 3.00', 'le mois suivant les reprend, et garde son taux accidents');
-- Un taux changé suit plus loin, même si une autre case y diffère déjà.
select public.save_payroll_rates(pg_temp.m(0), pg_temp.values('{"vps": 5}'));
select public.save_payroll_rates(pg_temp.m(1), pg_temp.values('{"cnss_employee": 4}'));
select is((select cnss_employee || ' ' || vps from public.payroll_rates where effective_month = pg_temp.m(0)), '4.00 5.00', 'chaque taux suit séparément');
select public.save_payroll_rates(pg_temp.m(-1), pg_temp.values('{"cnss_employee": 4, "vps": 6}'));
select public.save_payroll_rates(pg_temp.m(-2), pg_temp.values('{"cnss_employee": 4, "vps": 5}'));
select public.save_payroll_rates(pg_temp.m(0), pg_temp.values('{"cnss_employee": 4, "vps": 7}'));
select is((select string_agg(vps::text, ' ' order by effective_month) from public.payroll_rates where effective_month >= pg_temp.m(0)), '7.00 6.00 5.00', 'et s''arrête au premier mois qui avait un autre taux');
rollback to rates;

-- Régularisation du mois passé --------------------------------------------------------------------
reset role;
select pg_temp.off('Caisse', 'UNPAID', pg_temp.m(2), pg_temp.m(1) - 1);
update public.payroll_rates set cnss_accident = 1;
set local role authenticated;
select pg_temp.login(21);
select throws_ok($$select public.open_payroll(pg_temp.fac(), pg_temp.m(0))$$, '22023', null, 'pas de mois sauté');
select lives_ok($$select public.open_payroll(pg_temp.fac(), pg_temp.m(1))$$, 'mois suivant');
select is(pg_temp.line((pg_temp.slip('Caisse')).data, 'PAST_MONTH'), -300000::bigint, 'le mois sans solde accepté après coup se retient');
select is(pg_temp.line((pg_temp.slip('Accueil')).data, 'PAST_MONTH'), null, 'rien pour les autres');
select lives_ok($$select public.add_payroll_input(pg_temp.run(), pg_temp.emp('Caisse'), 'ADJUSTMENT', 'Étalement de la retenue', 200000)$$, 'les RH étalent la retenue');
select is(pg_temp.send(), 'SENT', 'envoyée');
select pg_temp.login(9);
select lives_ok($$select pg_temp.accept()$$, 'validée');
select pg_temp.login(21);
select lives_ok($$select public.open_payroll(pg_temp.fac(), pg_temp.m(0))$$, 'troisième mois');
select is(pg_temp.line((pg_temp.slip('Caisse')).data, 'PAST_MONTH'), null, 'la même retenue ne revient pas');

-- Heures supplémentaires acceptées après la paie, puis corrigées ------------------------------------
reset role;
create function pg_temp.late() returns date language sql as $$ select (date_trunc('week', (pg_temp.m(1) + 9)::timestamp))::date $$;
select pg_temp.work('Accueil', d::date, '08:00', 10) from generate_series(pg_temp.late(), pg_temp.late() + 4, interval '1 day') d;
select pg_temp.approve('Accueil', pg_temp.late());
set local role authenticated;
select pg_temp.login(21);
select lives_ok($$select public.calculate_payroll(pg_temp.run())$$, 'recalculée');
select ok(pg_temp.line((pg_temp.slip('Accueil')).data, 'OVERTIME') > 0, 'des heures acceptées trop tard se paient le mois suivant');

-- Personne absente des contrats --------------------------------------------------------------------
reset role;
alter table public.employment_contracts disable trigger user;
update public.employment_contracts set status = 'CANCELLED' where employee_id = pg_temp.emp('Tossou');
set local role authenticated;
select is((select string_agg(employee_name, ',') from public.payroll_gaps(pg_temp.run())), 'Tossou Prosper', 'présent sans contrat : signalé');
select lives_ok($$select public.calculate_payroll(pg_temp.run())$$, 'recalcul');
select is((pg_temp.slip('Tossou')).issues -> 0 ->> 'code', 'NEGATIVE', 'un contrat annulé après deux paies : à corriger');
select lives_ok($$select public.add_payroll_input(pg_temp.run(), pg_temp.emp('Tossou'), 'ADJUSTMENT', 'Trop-perçu réclamé à part', ((pg_temp.slip('Tossou')).issues -> 0 ->> 'detail')::bigint)$$, 'une régularisation reste possible sans contrat');
select is((pg_temp.slip('Tossou')).net, 0::bigint, 'et débloque la paie');

-- Augmentation acceptée après coup : les heures supplémentaires déjà payées suivent -----------------
select is(pg_temp.send(), 'SENT', 'envoyée');
select pg_temp.login(9);
select lives_ok($$select pg_temp.accept()$$, 'validée');
reset role;
alter table public.contract_terms disable trigger user;
create temporary table paid as select pg_temp.line((pg_temp.slip('Accueil')).data, 'OVERTIME') as amount;
select is(pg_temp.line(pg_temp.calc('Accueil', pg_temp.m(-1)), 'OVERTIME'), null, 'heures déjà payées : plus rien');
update public.contract_terms set base_salary = base_salary * 2 where contract_id = (select id from public.employment_contracts where employee_id = pg_temp.emp('Accueil'));
select ok(abs(pg_temp.line(pg_temp.calc('Accueil', pg_temp.m(-1)), 'OVERTIME') - (select amount from paid)) <= 1, 'salaire doublé : autant à ajouter');
update public.overtime_weeks set status = 'REFUSED', decision_note = 'Refusées après coup' where employee_id = pg_temp.emp('Accueil');
select is(pg_temp.line(pg_temp.calc('Accueil', pg_temp.m(-1)), 'OVERTIME'), -(select amount from paid), 'refusées : on retient ce qui a été payé, pas plus');
-- Départ connu d'avance : son mois le rappelle, même si les bulletins d'avant le montraient déjà.
savepoint leaving;
alter table public.payslips disable trigger user;
update public.payslips set data = jsonb_set(data, '{identity,departure_date}', to_jsonb((pg_temp.m(-1) + 14)::text)) where employee_id = pg_temp.emp('Laboratoire');
update public.employees set departure_date = pg_temp.m(-1) + 14, departure_reason = 'RESIGNATION' where last_name = 'Laboratoire';
select ok(pg_temp.calc('Laboratoire', pg_temp.m(-1)) ->> 'issues' like '%LEAVING%', 'congé restant à régler le mois du départ');
rollback to leaving;
-- CDI payé, devenu stage après coup : la CNSS retenue en trop se rattrape dès que la base le permet.
alter table public.employment_contracts disable trigger user;
update public.employment_contracts set contract_type = 'INTERNSHIP', end_date = '2099-01-01' where employee_id = pg_temp.emp('Laboratoire');
select is((select array[(d ->> 'social_base')::bigint, (select sum((x ->> 'social')::bigint)::bigint from jsonb_array_elements(d -> 'past') x)] from (select pg_temp.calc('Laboratoire', pg_temp.m(-1)) as d) k), array[0, 0]::bigint[], 'rien à déduire ce mois-ci : le reste attend, sans se perdre');
select throws_ok($$insert into public.payroll_inputs (organization_id, facility_id, run_id, employee_id, kind, label, amount) select organization_id, facility_id, run_id, employee_id, 'BONUS', 'x', 1 from public.payslips limit 1$$, '22023', null, 'rien n''entre dans une paie validée');
select * from finish();
rollback;
