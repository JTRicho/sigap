-- Ressources humaines : planning, pointage de l'arrivée et du départ, corrections, écarts, droits.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
set local timezone = 'Africa/Porto-Novo';
select no_plan();

-- 2 accueil · 4 caisse · 9 DF (responsable de la caisse) · 12 directrice · 21 RH (responsable de l'accueil)
create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'),
                                                            'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.emp(p_last text) returns uuid language sql security definer as $$ select e.id from public.employees e where e.last_name = p_last $$;
create function pg_temp.st(p_code text) returns uuid language sql security definer as $$ select id from public.shift_types where code = p_code $$;
create function pg_temp.sh(p_last text, p_day date) returns public.shifts language sql security definer as $$
  select s.* from public.shifts s where s.employee_id = pg_temp.emp(p_last) and s.work_date = p_day order by s.status desc, s.created_at desc limit 1
$$;
create function pg_temp.at(p_last text) returns public.attendances language sql security definer as $$
  select a.* from public.attendances a where a.employee_id = pg_temp.emp(p_last) and a.status = 'ACTIVE' order by a.clocked_in_at desc limit 1
$$;
create function pg_temp.sheet(p_last text, p_day date) returns text language sql as $$
  select string_agg(t.state || ' ' || coalesce(t.late_minutes::text, '-') || ' ' || coalesce(t.early_minutes::text, '-') || ' ' || coalesce(t.worked_minutes::text, '-'), ', ')
  from public.team_attendance(pg_temp.fac(), p_day, p_day) t where t.employee_id = pg_temp.emp(p_last)
$$;
-- Lundi de la semaine dernière : tout y est déjà passé.
create function pg_temp.monday() returns date language sql as $$ select date_trunc('week', current_date)::date - 7 $$;
alter table public.shifts disable trigger guard_delete;
delete from public.shifts;
alter table public.shifts enable trigger guard_delete;

grant execute on all functions in schema pg_temp to authenticated;
set local role authenticated;

-- Horaires ---------------------------------------------------------------------
select pg_temp.login(21);
select is((select count(*)::int from public.shift_types), 5, 'cinq horaires de départ');
select lives_ok($$select public.save_shift_type(null, 'a', 'Après-midi', '13:00', '19:00', 0)$$, 'nouvel horaire');
select throws_ok($$select public.save_shift_type(null, 'A', 'Autre', '13:00', '19:00', 0)$$, '22023', 'Un autre horaire porte déjà cette abréviation.', 'abréviation unique');
select throws_ok($$select public.save_shift_type(null, 'É', 'Autre', '13:00', '19:00', 0)$$, '22023', null, 'abréviation sans accent');
select pg_temp.login(9);
select throws_ok($$select public.save_shift_type(null, 'Z', 'Autre', '13:00', '19:00', 0)$$, '42501', null, 'seules les RH règlent les horaires');

-- Planning ---------------------------------------------------------------------
select is(public.plan_shifts(pg_temp.emp('Caisse'), pg_temp.st('M'), array[pg_temp.monday(), pg_temp.monday() + 1, pg_temp.monday() + 1]), 2, 'le responsable place son équipe, sans doublon');
select is((pg_temp.sh('Caisse', pg_temp.monday())).starts_at, (pg_temp.monday() + time '07:00') at time zone 'Africa/Porto-Novo', 'à l''heure de la clinique');
select throws_ok($$select public.plan_shifts(pg_temp.emp('Caisse'), pg_temp.st('J'), array[pg_temp.monday() + 2, pg_temp.monday()])$$, '22023', null, 'heures déjà prises');
select is((select count(*)::int from public.shifts where work_date = pg_temp.monday() + 2), 0, 'et rien n''est posé à moitié');
select lives_ok($$select public.plan_shifts(pg_temp.emp('Caisse'), pg_temp.st('S'), array[pg_temp.monday()])$$, 'matin puis soir le même jour');
select throws_ok($$select public.plan_shifts(pg_temp.emp('Accueil'), pg_temp.st('M'), array[current_date])$$, '42501', null, 'pas l''équipe d''un autre');
select lives_ok($$select public.plan_shifts(pg_temp.emp('Finances'), pg_temp.st('J'), array[pg_temp.monday()])$$, 'un responsable se place lui-même');
select throws_ok($$select public.plan_shifts(pg_temp.emp('Caisse'), pg_temp.st('M'), array[current_date + 200])$$, '22023', null, 'pas trop loin');
select throws_ok($$select public.plan_shifts(pg_temp.emp('Caisse'), pg_temp.st('M'), array[]::date[])$$, '22023', null, 'au moins un jour');
select pg_temp.login(4);
select throws_ok($$select public.plan_shifts(pg_temp.emp('Caisse'), pg_temp.st('M'), array[current_date])$$, '42501', null, 'un agent ne se place pas');
select ok((select jsonb_array_length(shifts) from public.schedule(pg_temp.fac(), pg_temp.monday(), pg_temp.monday() + 6) where employee_name like 'Finances%') = 1, 'mais lit le planning de tous');
select is((select count(*)::int from public.schedule(pg_temp.fac(), pg_temp.monday(), pg_temp.monday() + 6) where can_plan), 0, 'sans rien pouvoir y changer');
select pg_temp.login(21);
select lives_ok($$select public.plan_shifts(pg_temp.emp('Tossou'), pg_temp.st('N'), array[pg_temp.monday()])$$, 'les RH placent un agent sans compte');
select is((pg_temp.sh('Tossou', pg_temp.monday())).ends_at, (pg_temp.monday() + 1 + time '07:00') at time zone 'Africa/Porto-Novo', 'la nuit finit le lendemain');
select throws_ok($$select public.plan_shifts(pg_temp.emp('Tossou'), pg_temp.st('G'), array[pg_temp.monday()])$$, '22023', null, 'une garde ne couvre pas une nuit');

-- Moins de 18 ans
reset role;
update public.employees set birth_date = (current_date - interval '17 years')::date, hire_date = current_date - 60 where last_name = 'Hounsa';
set local role authenticated;
select throws_ok($$select public.plan_shifts(pg_temp.emp('Hounsa'), pg_temp.st('N'), array[current_date])$$, '22023', 'Une personne de moins de 18 ans ne travaille pas la nuit, entre 21 h et 5 h.', 'pas de nuit avant 18 ans');
select lives_ok($$select public.plan_shifts(pg_temp.emp('Hounsa'), pg_temp.st('M'), array[current_date])$$, 'le matin, oui');

-- Copie de semaine : la semaine prochaine reçoit celle d'avant ; ce qui est pris est laissé.
select pg_temp.login(9);
select is((select copied || '/' || skipped from public.copy_schedule_week(pg_temp.fac(), pg_temp.monday(), pg_temp.monday() + 14)), '4/0', 'le DF recopie son équipe et lui, pas les autres');
select is((select copied || '/' || skipped from public.copy_schedule_week(pg_temp.fac(), pg_temp.monday(), pg_temp.monday() + 14)), '0/4', 'une seconde fois : tout est déjà pris');
select throws_ok($$select * from public.copy_schedule_week(pg_temp.fac(), pg_temp.monday(), pg_temp.monday() - 7)$$, '22023', null, 'pas vers le passé');
select lives_ok($$select public.remove_shift((pg_temp.sh('Caisse', pg_temp.monday() + 14)).id)$$, 'un horaire à venir se retire sans motif');
select throws_ok($$select public.remove_shift((pg_temp.sh('Caisse', pg_temp.monday() + 1)).id)$$, '22023', null, 'commencé : il faut un motif');
select throws_ok($$select public.remove_shift((pg_temp.sh('Finances', pg_temp.monday())).id, 'Oubli')$$, '42501', null, 'et jamais pour soi');

-- Heures notées par le responsable ----------------------------------------------
select is(pg_temp.sheet('Caisse', pg_temp.monday() + 1), 'MISSING 0 0 -', 'prévue, jamais pointée');
select throws_ok($$select public.save_attendance(pg_temp.emp('Caisse'), null, (pg_temp.monday() + 1 + time '07:25') at time zone 'Africa/Porto-Novo', null, '')$$, '22023', 'Indiquez pourquoi vous notez ces heures.', 'motif obligatoire');
select lives_ok($$select public.save_attendance(pg_temp.emp('Caisse'), null, (pg_temp.monday() + 1 + time '07:25') at time zone 'Africa/Porto-Novo',
  (pg_temp.monday() + 1 + time '13:30') at time zone 'Africa/Porto-Novo', 'Oubli de pointer')$$, 'le responsable note les heures');
select is(pg_temp.sheet('Caisse', pg_temp.monday() + 1), 'DONE 25 30 365', '25 minutes de retard, partie 30 minutes avant');
select throws_ok($$select public.save_attendance(pg_temp.emp('Caisse'), null, (pg_temp.monday() + 1 + time '12:00') at time zone 'Africa/Porto-Novo',
  (pg_temp.monday() + 1 + time '15:00') at time zone 'Africa/Porto-Novo', 'Encore')$$, '22023', 'Un autre pointage couvre déjà ces heures.', 'pas deux fois les mêmes heures');
select throws_ok($$select public.save_attendance(pg_temp.emp('Finances'), null, (pg_temp.monday() + time '08:00') at time zone 'Africa/Porto-Novo', null, 'Oubli')$$, '42501', null, 'jamais pour soi-même');
select throws_ok($$select public.save_attendance(pg_temp.emp('Caisse'), (pg_temp.at('Caisse')).id, now() - interval '1 hour', null, 'x', now() - interval '1 day')$$, '40001', null, 'version périmée');
select lives_ok($$select public.save_attendance(pg_temp.emp('Caisse'), (pg_temp.at('Caisse')).id, (pg_temp.monday() + 1 + time '07:05') at time zone 'Africa/Porto-Novo',
  (pg_temp.monday() + 1 + time '14:05') at time zone 'Africa/Porto-Novo', 'Vu avec elle', (pg_temp.at('Caisse')).updated_at)$$, 'corrigé');
select is(pg_temp.sheet('Caisse', pg_temp.monday() + 1), 'DONE 0 0 420', 'moins de dix minutes : pas de retard');
select lives_ok($$select public.remove_shift((pg_temp.sh('Caisse', pg_temp.monday() + 1)).id, 'Mauvais jour')$$, 'horaire retiré après coup');
select ok((pg_temp.at('Caisse')).shift_id is null, 'le pointage reste, hors planning');
select lives_ok($$select public.plan_shifts(pg_temp.emp('Caisse'), pg_temp.st('M'), array[pg_temp.monday() + 1])$$, 'remis au planning');
select ok((pg_temp.at('Caisse')).shift_id is not null, 'le pointage s''y rattache');
select lives_ok($$select public.cancel_attendance((pg_temp.at('Caisse')).id, 'Ce n''était pas elle')$$, 'pointage annulé');
select is(pg_temp.sheet('Caisse', pg_temp.monday() + 1), 'MISSING 0 0 -', 'de nouveau non pointée');

-- Pause : retirée d'une journée continue
select pg_temp.login(12);
select lives_ok($$select public.save_attendance(pg_temp.emp('Finances'), null, (pg_temp.monday() + time '08:00') at time zone 'Africa/Porto-Novo',
  (pg_temp.monday() + time '17:00') at time zone 'Africa/Porto-Novo', 'Réunion dehors')$$, 'la directrice note les heures du DF');
select is(pg_temp.sheet('Finances', pg_temp.monday()), 'DONE 0 0 480', 'neuf heures, dont une de pause');

-- Chacun pointe -----------------------------------------------------------------
select pg_temp.login(4);
select throws_ok($$select public.clock_out()$$, '22023', null, 'pas de départ sans arrivée');
select lives_ok($$select public.clock_in()$$, 'elle arrive');
select throws_ok($$select public.clock_in()$$, '22023', null, 'une seule arrivée');
select throws_ok($$select public.clock_out(pg_temp.emp('Caisse'))$$, '22023', null, 'on ne se passe pas la suite à soi-même');
select lives_ok($$select public.clock_out(pg_temp.emp('Accueil'))$$, 'elle part et passe la suite');
select is((select handed_to_name from public.own_attendance(current_date - 1, current_date) where attendance_id is not null), 'Awa Accueil', 'la passation est notée');
select throws_ok($$select public.cancel_attendance((pg_temp.at('Caisse')).id, 'Erreur')$$, '42501', null, 'elle ne l''efface pas');
select is((select count(*)::int from public.attendances where employee_id <> app.current_employee_id()), 0, 'et ne lit pas les pointages des autres');
select throws_ok($$select * from public.team_attendance(pg_temp.fac(), current_date, current_date)$$, '42501', null, 'ni les présences de l''équipe');
select throws_ok($$update public.attendances set clocked_in_at = now()$$, '42501', null, 'aucune écriture directe');

-- Départ oublié : une nouvelle arrivée reste possible, le départ oublié se corrige
reset role;
insert into public.attendances (organization_id, facility_id, employee_id, clocked_in_at)
select organization_id, facility_id, id, now() - interval '20 hours' from public.employees where last_name = 'Accueil';
set local role authenticated;
select pg_temp.login(2);
select throws_ok($$select public.clock_out()$$, '22023', null, 'vingt heures plus tard, le départ ne se pointe plus');
select lives_ok($$select public.clock_in()$$, 'mais la nouvelle arrivée, oui');
select pg_temp.login(21);
select is((select count(*)::int from public.team_attendance(pg_temp.fac(), current_date - 2, current_date) where employee_id = pg_temp.emp('Accueil') and state = 'FORGOTTEN'), 1, 'les RH voient l''oubli');
select lives_ok($$select public.save_attendance(a.employee_id, a.attendance_id, a.clocked_in_at, a.clocked_in_at + interval '8 hours', 'Oubli', a.updated_at)
  from public.team_attendance(pg_temp.fac(), current_date - 2, current_date) a where a.employee_id = pg_temp.emp('Accueil') and a.state = 'FORGOTTEN'$$, 'et le corrigent');
select throws_ok($$select public.save_attendance(pg_temp.emp('Accueil'), null, now() - interval '1 minute', null, 'x')$$, '22023', null, 'une présence en cours occupe déjà ces heures');

-- Équipe -------------------------------------------------------------------------
select ok((select count(*) from public.my_team(pg_temp.fac())) = 22, 'les RH : tout le monde sauf soi');
select pg_temp.login(9);
select is((select count(*)::int from public.my_team(pg_temp.fac())), 3, 'le DF : ses trois agents');
select ok(not exists (select 1 from public.team_attendance(pg_temp.fac(), pg_temp.monday(), current_date) where employee_id = pg_temp.emp('Tossou')), 'et seulement leurs présences');
select pg_temp.login(4);
select is((select count(*)::int from public.my_team(pg_temp.fac())), 0, 'une caissière : personne');

-- Départ d'un agent : le planning d'après tombe
select pg_temp.login(21);
select lives_ok($$select public.plan_shifts(pg_temp.emp('Tossou'), pg_temp.st('N'), array[current_date + 3, current_date + 8])$$, 'deux nuits à venir');
select lives_ok($$select public.record_departure(e.id, current_date + 5, 'RESIGNATION', null, e.updated_at) from public.employees e where e.last_name = 'Tossou'$$, 'il part entre les deux');
select is((pg_temp.sh('Tossou', current_date + 3)).status || ' ' || (pg_temp.sh('Tossou', current_date + 8)).status, 'PLANNED CANCELLED', 'la seconde est retirée');
select throws_ok($$select public.plan_shifts(pg_temp.emp('Tossou'), pg_temp.st('N'), array[current_date + 6])$$, '22023', null, 'plus rien après son départ');

reset role;
select throws_ok($$delete from public.attendances$$, '22023', null, 'un pointage ne s''efface pas');
select * from finish();
rollback;
