-- Ressources humaines : dossiers, annuaire, contrats proposés puis acceptés, changements de salaire, départ et retour, alertes, droits.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
set local timezone = 'Africa/Porto-Novo';
select no_plan();

-- 2 accueil · 9 DF · 12 directrice · 21 RH
create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'),
                                                            'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.pos(p_name text) returns uuid language sql security definer as $$ select id from public.positions where name = p_name $$;
create function pg_temp.emp(p_last text) returns public.employees language sql security definer as $$ select e.* from public.employees e where e.last_name = p_last $$;
create function pg_temp.con(p_last text) returns public.employment_contracts language sql security definer as $$
  select c.* from public.employment_contracts c where c.employee_id = (pg_temp.emp(p_last)).id order by c.contract_number desc limit 1
$$;
create function pg_temp.term(p_last text) returns public.contract_terms language sql security definer as $$
  select t.* from public.contract_terms t where t.contract_id = (pg_temp.con(p_last)).id order by t.term_number desc limit 1
$$;
create function pg_temp.prime(p_name text) returns uuid language sql security definer as $$ select id from public.allowance_types where name = p_name $$;
create function pg_temp.v(p_last text, p_more jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('pay_profile', 'EMPLOYEE', 'last_name', p_last, 'first_name', 'Test', 'sex', 'F', 'birth_date', '1990-05-04', 'position_id', pg_temp.pos('Sage-femme'),
                            'hire_date', current_date - 100) || p_more
$$;
create function pg_temp.c(p_type text, p_start date, p_salary bigint, p_more jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('contract_type', p_type, 'start_date', p_start, 'base_salary', p_salary, 'weekly_hours', '40') || p_more
$$;
create function pg_temp.alert(p_last text) returns text language sql as $$
  select string_agg(a.code, ', ' order by a.code) from public.hr_alerts(pg_temp.fac()) a where a.employee_id = (pg_temp.emp(p_last)).id
$$;
create function pg_temp.next_month(p_n int default 1) returns date language sql as $$ select (date_trunc('month', current_date) + make_interval(months => p_n))::date $$;

grant execute on all functions in schema pg_temp to authenticated;
set local role authenticated;

-- Dossiers ---------------------------------------------------------------------
select pg_temp.login(21);
select is((select count(*)::int from public.list_employees(pg_temp.fac())), 23, 'les RH voient les 23 agents de la démo');
select matches((select employee_number::text from public.register_employee(pg_temp.fac(), pg_temp.v('Alpha', jsonb_build_object('manager_id', (pg_temp.emp('Kpadonou')).id)), '40000000-0000-4000-8000-000000000001')),
               '^MAT-', 'un nouveau dossier reçoit son numéro');
select is((select id from public.register_employee(pg_temp.fac(), pg_temp.v('Alpha'), '40000000-0000-4000-8000-000000000001')), (pg_temp.emp('Alpha')).id, 'un double envoi ne crée pas deux dossiers');
select throws_ok($$select public.register_employee(pg_temp.fac(), pg_temp.v('ALPHA'), gen_random_uuid())$$, '22023', null, 'même nom et même naissance : à confirmer');
select throws_ok($$select public.register_employee(pg_temp.fac(), pg_temp.v('Beta', '{"birth_date":"2024-01-01"}'), gen_random_uuid())$$, '22023', null, 'un enfant ne s''embauche pas');
select throws_ok($$select public.register_employee(pg_temp.fac(), pg_temp.v('Beta', '{"last_name":""}'), gen_random_uuid())$$, '22023', 'Le nom et le prénom sont obligatoires.', 'nom obligatoire');
select throws_ok($$select public.register_employee(pg_temp.fac(), pg_temp.v('Beta', '{"position_id":null}'), gen_random_uuid())$$, '22023', 'Choisissez un poste dans la liste.', 'poste obligatoire');
select is(pg_temp.alert('Alpha'), 'LICENSE_MISSING, NO_CONTRACT', 'ni contrat ni inscription à l''ordre : deux alertes');
select throws_ok($$select public.update_employee((pg_temp.emp('Alpha')).id, pg_temp.v('Alpha'), now() - interval '1 day')$$, '40001', null, 'une version ancienne n''écrase pas');
select is((select address::text from public.update_employee((pg_temp.emp('Alpha')).id, pg_temp.v('Alpha', '{"address":"Cotonou"}'), (pg_temp.emp('Alpha')).updated_at)), 'Cotonou', 'adresse corrigée');
select throws_ok($$select public.change_employee_assignment((pg_temp.emp('Kpadonou')).id, jsonb_build_object('position_id', pg_temp.pos('Infirmier'), 'manager_id', (pg_temp.emp('Alpha')).id), current_date, null, (pg_temp.emp('Kpadonou')).updated_at)$$,
                 '22023', 'Ce responsable dépend déjà de cette personne.', 'pas de boucle entre responsables');
select lives_ok($$select public.change_employee_assignment((pg_temp.emp('Alpha')).id, jsonb_build_object('position_id', pg_temp.pos('Infirmier')), current_date, 'Mutation', (pg_temp.emp('Alpha')).updated_at)$$, 'changement de poste');
select throws_ok($$select public.change_employee_assignment((pg_temp.emp('Alpha')).id, jsonb_build_object('position_id', pg_temp.pos('Infirmier')), current_date, null, (pg_temp.emp('Alpha')).updated_at)$$, '22023', 'Rien n''a changé.', 'un changement change quelque chose');
select is((select count(*)::int from public.employee_history where employee_id = (pg_temp.emp('Alpha')).id), 2, 'l''embauche et la mutation sont dans l''historique');
select lives_ok($$select public.save_employee_qualification((pg_temp.emp('Alpha')).id, null, jsonb_build_object('kind', 'LICENSE', 'title', 'Ordre', 'expires_on', current_date + 20))$$, 'inscription à l''ordre');
select is(pg_temp.alert('Alpha'), 'NO_CONTRACT, QUALIFICATION_ENDING', 'l''inscription finit bientôt');

-- Comptes ----------------------------------------------------------------------
select throws_ok($$select public.link_employee_account((pg_temp.emp('Alpha')).id, '00000000-0000-4000-8000-000000001002')$$, '22023', null, 'un compte n''a qu''un dossier');
select lives_ok($$select public.link_employee_account((pg_temp.emp('Accueil')).id, null)$$, 'compte détaché');
select is((select count(*)::int from public.linkable_accounts(pg_temp.fac())), 2, 'le compte détaché est proposé, comme celui du magasinier (sans dossier)');
select lives_ok($$select public.link_employee_account((pg_temp.emp('Accueil')).id, '00000000-0000-4000-8000-000000001002')$$, 'compte relié à nouveau');

-- Contrats ---------------------------------------------------------------------
select throws_ok($$select public.propose_contract((pg_temp.emp('Alpha')).id, pg_temp.c('FIXED_TERM', current_date - 100, 100000), gen_random_uuid())$$, '22023', 'Indiquez la date de fin.', 'un CDD a une fin');
select throws_ok($$select public.propose_contract((pg_temp.emp('Alpha')).id, pg_temp.c('FIXED_TERM', current_date - 100, 100000, jsonb_build_object('end_date', current_date + 900)), gen_random_uuid())$$, '22023', null, 'un CDD dure deux ans au plus');
select throws_ok($$select public.propose_contract((pg_temp.emp('Alpha')).id, pg_temp.c('PERMANENT', current_date - 101, 100000), gen_random_uuid())$$, '22023', null, 'pas de contrat avant l''embauche');
select throws_ok($$select public.propose_contract((pg_temp.emp('Alpha')).id, pg_temp.c('PERMANENT', current_date - 100, 0), gen_random_uuid())$$, '22023', null, 'un salaire est demandé');
select lives_ok($$select public.propose_contract((pg_temp.emp('Alpha')).id, pg_temp.c('FIXED_TERM', current_date - 100, 50000, jsonb_build_object('end_date', current_date + 30,
  'allowances', jsonb_build_array(jsonb_build_object('allowance_type_id', pg_temp.prime('Transport'), 'amount', 10000)))), '40000000-0000-4000-8000-000000000002')$$, 'CDD proposé');
select throws_ok($$select public.propose_contract((pg_temp.emp('Alpha')).id, pg_temp.c('PERMANENT', current_date, 100000), gen_random_uuid())$$, '22023', 'Une proposition attend déjà une réponse pour cette personne.', 'une proposition à la fois');
select throws_ok($$select public.decide_contract_term((pg_temp.term('Alpha')).id, 'ACTIVE')$$, '42501', null, 'les RH n''acceptent pas un contrat');
select is((select base_salary from public.list_employees(pg_temp.fac(), (pg_temp.emp('Alpha')).id)), null, 'une proposition n''est pas encore un salaire');
select pg_temp.login(12);
select is((select below_minimum from public.contract_proposals(pg_temp.fac())), true, 'le salaire sous le SMIG est signalé au directeur');
select throws_ok($$select public.decide_contract_term((pg_temp.term('Alpha')).id, 'REFUSED')$$, '22023', 'Indiquez le motif du refus.', 'un refus a un motif');
select is((select status::text from public.decide_contract_term((pg_temp.term('Alpha')).id, 'ACTIVE')), 'ACTIVE', 'la directrice accepte');
select throws_ok($$select public.decide_contract_term((pg_temp.term('Alpha')).id, 'ACTIVE')$$, '22023', null, 'une seule réponse');
select pg_temp.login(21);
select is(pg_temp.alert('Alpha'), 'BELOW_MINIMUM_WAGE, CNSS_MISSING, CONTRACT_ENDING, QUALIFICATION_ENDING', 'alertes du contrat');
select throws_ok($$select public.propose_contract_change((pg_temp.con('Alpha')).id, pg_temp.c('FIXED_TERM', current_date, 90000), pg_temp.next_month(6), 'Augmentation')$$, '22023', null, 'pas de changement après la fin du contrat');

-- Le CDI remplace le CDD la veille de son début.
select lives_ok($$select public.propose_contract((pg_temp.emp('Alpha')).id, pg_temp.c('PERMANENT', current_date + 1, 120000), gen_random_uuid())$$, 'CDI proposé');
select pg_temp.login(9);
select lives_ok($$select public.decide_contract_term((pg_temp.term('Alpha')).id, 'ACTIVE')$$, 'le directeur financier peut aussi accepter');
select pg_temp.login(21);
select is((select c.status || ' ' || (c.ended_on - current_date) from public.employment_contracts c where c.employee_id = (pg_temp.emp('Alpha')).id and c.contract_type = 'FIXED_TERM'), 'ENDED 0', 'le CDD s''arrête la veille du CDI');
select is((select base_salary from public.list_employees(pg_temp.fac(), (pg_temp.emp('Alpha')).id)), 50000::bigint, 'aujourd''hui, l''ancien salaire compte encore');

-- Augmentation -----------------------------------------------------------------
select throws_ok($$select public.propose_contract_change((pg_temp.con('Caisse')).id, pg_temp.c('PERMANENT', current_date, 130000), current_date - extract(day from current_date)::int + 2, 'Augmentation')$$, '22023', null, 'effet au premier du mois');
select throws_ok($$select public.propose_contract_change((pg_temp.con('Caisse')).id, pg_temp.c('PERMANENT', current_date, 130000), pg_temp.next_month(), '')$$, '22023', 'Indiquez le motif du changement.', 'motif obligatoire');
select lives_ok($$select public.propose_contract_change((pg_temp.con('Caisse')).id, pg_temp.c('PERMANENT', current_date, 130000), pg_temp.next_month(), 'Augmentation')$$, 'augmentation proposée');
select is((select previous_salary from public.contract_proposals(pg_temp.fac())), 110000::bigint, 'le salaire d''avant est montré');
select lives_ok($$select public.withdraw_contract_term((pg_temp.term('Caisse')).id)$$, 'proposition retirée');
select is((select status::text from public.employment_contracts where id = (pg_temp.con('Caisse')).id), 'ACTIVE', 'le contrat, lui, reste');
select lives_ok($$select public.propose_contract_change((pg_temp.con('Ahouandjinou')).id, pg_temp.c('PERMANENT', current_date, 990000), pg_temp.next_month(), 'Augmentation')$$, 'augmentation de la directrice proposée');
select pg_temp.login(12);
select is((select is_mine from public.contract_proposals(pg_temp.fac())), true, 'la directrice voit que c''est la sienne');
select throws_ok($$select public.decide_contract_term((pg_temp.term('Ahouandjinou')).id, 'ACTIVE')$$, '42501', 'Personne ne décide de son propre contrat.', 'jamais pour soi-même');
select pg_temp.login(9);
select lives_ok($$select public.decide_contract_term((pg_temp.term('Ahouandjinou')).id, 'ACTIVE')$$, 'le directeur financier décide à sa place');

-- Départ, annulation, retour ---------------------------------------------------
select pg_temp.login(21);
select lives_ok($$select public.record_departure((pg_temp.emp('Tossou')).id, current_date - 1, 'RESIGNATION', null, (pg_temp.emp('Tossou')).updated_at)$$, 'départ noté');
select is((select is_gone and contract_type is null from public.list_employees(pg_temp.fac(), (pg_temp.emp('Tossou')).id)), true, 'parti, sans contrat');
select is((select count(*)::int from public.staff_directory(pg_temp.fac()) d where d.last_name = 'Tossou'), 0, 'il n''est plus dans l''annuaire');
select throws_ok($$select public.propose_contract((pg_temp.emp('Tossou')).id, pg_temp.c('PERMANENT', current_date, 70000), gen_random_uuid())$$, '22023', null, 'pas de contrat après un départ');
select lives_ok($$select public.cancel_departure((pg_temp.emp('Tossou')).id, 'Erreur de personne')$$, 'départ annulé');
select is((pg_temp.con('Tossou')).status::text, 'ACTIVE', 'son contrat est rouvert');
select lives_ok($$select public.record_departure((pg_temp.emp('Tossou')).id, current_date - 5, 'RESIGNATION', null, (pg_temp.emp('Tossou')).updated_at)$$, 'nouveau départ');
select lives_ok($$select public.rehire_employee((pg_temp.emp('Tossou')).id, jsonb_build_object('position_id', pg_temp.pos('Gardien')), current_date)$$, 'retour');
select is((pg_temp.emp('Tossou')).hire_date, current_date, 'l''ancienneté repart du retour');
select is(pg_temp.alert('Tossou'), 'NO_CONTRACT', 'il lui faut un nouveau contrat');
select lives_ok($$select public.record_departure((pg_temp.emp('Kpadonou')).id, current_date - 1, 'RETIREMENT', null, (pg_temp.emp('Kpadonou')).updated_at)$$, 'départ d''un responsable');
select is(pg_temp.alert('Kpadonou'), 'ACCOUNT_OPEN', 'son compte est encore ouvert');
select ok(pg_temp.alert('Mensah') like '%MANAGER_LEFT%', 'son équipe n''a plus de responsable');
select lives_ok($$select public.record_departure((pg_temp.emp('Hounsa')).id, current_date + 30, 'END_OF_CONTRACT', null, (pg_temp.emp('Hounsa')).updated_at)$$, 'départ annoncé');
select is((select is_gone from public.list_employees(pg_temp.fac(), (pg_temp.emp('Hounsa')).id)), false, 'elle travaille encore');
select is((select base_salary from public.list_employees(pg_temp.fac(), (pg_temp.emp('Hounsa')).id)), 60000::bigint, 'et garde son contrat jusque-là');

-- Détacher un compte ne rend pas le droit de décider ----------------------------
select lives_ok($$select public.link_employee_account((pg_temp.emp('Finances')).id, null)$$, 'compte du directeur financier détaché');
select lives_ok($$select public.propose_contract_change((pg_temp.con('Finances')).id, pg_temp.c('PERMANENT', current_date, 5000000), pg_temp.next_month(), 'Augmentation')$$, 'son augmentation est proposée');
select pg_temp.login(9);
select throws_ok($$select public.decide_contract_term((pg_temp.term('Finances')).id, 'ACTIVE')$$, '42501', null, 'sans dossier relié, il ne décide de rien');
select pg_temp.login(21);
select lives_ok($$select public.link_employee_account((pg_temp.emp('Accueil')).id, null)$$, 'on détache l''accueil');
select lives_ok($$select public.link_employee_account((pg_temp.emp('Accueil')).id, '00000000-0000-4000-8000-000000001009')$$, 'et on relie son compte à un autre dossier');
select pg_temp.login(9);
select is((select is_mine from public.contract_proposals(pg_temp.fac()) where employee_name like '%Finances'), true, 'SIGAP se souvient du dossier d''origine');
select throws_ok($$select public.decide_contract_term((pg_temp.term('Finances')).id, 'ACTIVE')$$, '42501', 'Personne ne décide de son propre contrat.', 'détacher ne contourne pas la règle');
select pg_temp.login(21);
select throws_ok($$select public.link_employee_account((pg_temp.emp('Finances')).id, '00000000-0000-4000-8000-000000001009')$$, '22023', null, 'un compte relié ne se relie pas ailleurs');
select lives_ok($$select public.link_employee_account((pg_temp.emp('Accueil')).id, null)$$, 'retour à la normale');
select lives_ok($$select public.link_employee_account((pg_temp.emp('Accueil')).id, '00000000-0000-4000-8000-000000001002')$$, 'compte de l''accueil');
select lives_ok($$select public.link_employee_account((pg_temp.emp('Finances')).id, '00000000-0000-4000-8000-000000001009')$$, 'compte du directeur financier');
select pg_temp.login(2);
select is((select count(*)::int from public.domain_events where entity_type in ('employee', 'employment_contract')), 0, 'l''accueil ne voit ni départs ni propositions dans les événements');

-- Accepté par erreur, puis annulé ; départ avec une suite déjà acceptée ----------
select pg_temp.login(21);
select lives_ok($$select public.register_employee(pg_temp.fac(), pg_temp.v('Delta'), gen_random_uuid())$$, 'nouveau dossier');
select lives_ok($$select public.propose_contract((pg_temp.emp('Delta')).id, pg_temp.c('FIXED_TERM', current_date - 100, 100000, jsonb_build_object('end_date', current_date + 29)), gen_random_uuid())$$, 'CDD');
select pg_temp.login(12);
select lives_ok($$select public.decide_contract_term((pg_temp.term('Delta')).id, 'ACTIVE')$$, 'accepté');
select pg_temp.login(21);
select lives_ok($$select public.propose_contract((pg_temp.emp('Delta')).id, pg_temp.c('PERMANENT', current_date + 10, 1500000), gen_random_uuid())$$, 'CDI avec un zéro de trop');
select pg_temp.login(12);
select lives_ok($$select public.decide_contract_term((pg_temp.term('Delta')).id, 'ACTIVE')$$, 'accepté trop vite');
select pg_temp.login(21);
select throws_ok($$select public.cancel_contract_term((pg_temp.term('Delta')).id, 'Erreur')$$, '42501', null, 'les RH n''annulent pas un contrat accepté');
select pg_temp.login(12);
select throws_ok($$select public.cancel_contract_term((pg_temp.term('Delta')).id, '')$$, '22023', 'Indiquez pourquoi vous annulez.', 'motif obligatoire');
select lives_ok($$select public.cancel_contract_term((pg_temp.term('Delta')).id, 'Un zéro de trop')$$, 'la directrice l''annule');
select throws_ok($$select public.cancel_contract_term((pg_temp.term('Ahouandjinou')).id, 'Erreur')$$, '42501', null, 'pas le sien');
select is((select string_agg(contract_type || ' ' || status, ', ' order by contract_number) from public.employment_contracts where employee_id = (pg_temp.emp('Delta')).id),
          'FIXED_TERM ACTIVE, PERMANENT CANCELLED', 'le CDD reprend');
select pg_temp.login(21);
select lives_ok($$select public.propose_contract((pg_temp.emp('Delta')).id, pg_temp.c('PERMANENT', current_date + 30, 150000), gen_random_uuid())$$, 'CDI corrigé');
select pg_temp.login(12);
select lives_ok($$select public.decide_contract_term((pg_temp.term('Delta')).id, 'ACTIVE')$$, 'accepté');
select pg_temp.login(21);
select lives_ok($$select public.record_departure((pg_temp.emp('Delta')).id, current_date + 5, 'RESIGNATION', null, (pg_temp.emp('Delta')).updated_at)$$, 'départ avant la fin du CDD, malgré le CDI déjà accepté');
select is((select string_agg(contract_type || ' ' || status || ' ' || coalesce((ended_on - current_date)::text, '-'), ', ' order by contract_number) from public.employment_contracts where employee_id = (pg_temp.emp('Delta')).id),
          'FIXED_TERM ENDED 5, PERMANENT CANCELLED -, PERMANENT CANCELLED -', 'le CDD est raccourci, le CDI annulé');
select throws_ok($$select public.rehire_employee((pg_temp.emp('Delta')).id, jsonb_build_object('position_id', pg_temp.pos('Infirmier')), current_date)$$, '22023', null, 'pas de retour avant le départ');
select lives_ok($$select public.cancel_departure((pg_temp.emp('Delta')).id, 'Reste finalement')$$, 'départ annulé');
select is((select string_agg(contract_type || ' ' || status || ' ' || coalesce((ended_on - current_date)::text, '-'), ', ' order by contract_number) from public.employment_contracts where employee_id = (pg_temp.emp('Delta')).id),
          'FIXED_TERM ENDED 29, PERMANENT CANCELLED -, PERMANENT ACTIVE -', 'tout est remis comme avant');

-- Date d'embauche, personne jamais venue, refus ----------------------------------
select throws_ok($$select public.correct_hire_date((pg_temp.emp('Delta')).id, current_date - 50, 'Erreur', (pg_temp.emp('Delta')).updated_at)$$, '22023', null, 'pas après le premier contrat');
select throws_ok($$select public.correct_hire_date((pg_temp.emp('Delta')).id, current_date - 900, '', (pg_temp.emp('Delta')).updated_at)$$, '22023', 'Indiquez pourquoi la date change.', 'motif obligatoire');
select is((select hire_date from public.correct_hire_date((pg_temp.emp('Delta')).id, current_date - 900, 'Mal saisie', (pg_temp.emp('Delta')).updated_at)), current_date - 900, 'date d''embauche corrigée');
select throws_ok($$select public.correct_hire_date((pg_temp.emp('Tossou')).id, current_date - 5, 'Erreur', (pg_temp.emp('Tossou')).updated_at)$$, '22023', null, 'un retour reste après le départ');
select lives_ok($$select public.register_employee(pg_temp.fac(), pg_temp.v('Omega', jsonb_build_object('hire_date', current_date + 60)), gen_random_uuid())$$, 'embauche à venir');
select lives_ok($$select public.propose_contract((pg_temp.emp('Omega')).id, pg_temp.c('PERMANENT', current_date + 60, 100000), gen_random_uuid())$$, 'contrat à venir');
select pg_temp.login(12);
select lives_ok($$select public.decide_contract_term((pg_temp.term('Omega')).id, 'ACTIVE')$$, 'accepté');
select pg_temp.login(21);
select throws_ok($$select public.record_departure((pg_temp.emp('Omega')).id, current_date + 61, 'NO_SHOW', null, (pg_temp.emp('Omega')).updated_at)$$, '22023', null, 'jamais venue : à la date d''embauche');
select lives_ok($$select public.record_departure((pg_temp.emp('Omega')).id, current_date + 60, 'NO_SHOW', null, (pg_temp.emp('Omega')).updated_at)$$, 'elle ne viendra pas');
select is((pg_temp.con('Omega')).status::text, 'CANCELLED', 'son contrat est annulé');
select lives_ok($$select public.propose_contract_change((pg_temp.con('Caisse')).id, pg_temp.c('PERMANENT', current_date, 130000), pg_temp.next_month(), 'Augmentation')$$, 'augmentation proposée');
select pg_temp.login(12);
select lives_ok($$select public.decide_contract_term((pg_temp.term('Caisse')).id, 'REFUSED', 'Pas cette année')$$, 'refusée');
select pg_temp.login(21);
select is(pg_temp.alert('Caisse'), 'PROPOSAL_REFUSED', 'les RH sont prévenues du refus');

select throws_ok($$select public.record_departure((pg_temp.emp('Comptable')).id, (pg_temp.emp('Comptable')).hire_date, 'NO_SHOW', null, (pg_temp.emp('Comptable')).updated_at)$$, '22023', null, 'jamais venue : pas pour un agent en poste depuis des années');
select lives_ok($$select public.record_departure((pg_temp.emp('Caisse')).id, current_date + 20, 'RESIGNATION', null, (pg_temp.emp('Caisse')).updated_at)$$, 'départ après un refus');
select is(pg_temp.alert('Caisse'), null, 'plus rien à proposer à qui s''en va');

-- Prestataire --------------------------------------------------------------------
select throws_ok($$select public.register_employee(pg_temp.fac(), pg_temp.v('Presta', '{"pay_profile":null}'), gen_random_uuid())$$, '22023', 'Indiquez le profil : salarié ou prestataire.', 'le profil se choisit à la création');
select lives_ok($$select public.register_employee(pg_temp.fac(), pg_temp.v('Presta', '{"pay_profile":"PROVIDER"}'), gen_random_uuid())$$, 'un prestataire');
select throws_ok($$select public.propose_contract((pg_temp.emp('Presta')).id, pg_temp.c('PERMANENT', current_date - 10, 200000), gen_random_uuid())$$, '22023', null, 'pas de CDI pour un prestataire');
select lives_ok($$select public.propose_contract((pg_temp.emp('Presta')).id, pg_temp.c('SESSIONAL', current_date - 10, 20000, '{"weekly_hours":null}'), gen_random_uuid())$$, 'des vacations');
select is((pg_temp.con('Presta')).pay_profile::text, 'PROVIDER', 'le contrat garde le profil');
select is((select pay_profile from public.contract_proposals(pg_temp.fac()) where employee_id = (pg_temp.emp('Presta')).id), 'PROVIDER', 'qui valide le voit');
select throws_ok($$select public.update_employee((pg_temp.emp('Presta')).id, pg_temp.v('Presta'), (pg_temp.emp('Presta')).updated_at)$$, '22023', null, 'profil figé pendant la proposition');
select pg_temp.login(12);
select lives_ok($$select public.decide_contract_term((pg_temp.term('Presta')).id, 'ACTIVE')$$, 'accepté');
select pg_temp.login(21);
select is(pg_temp.alert('Presta'), 'LICENSE_MISSING, TAX_ID_MISSING', 'on lui demande son IFU, pas de numéro CNSS');
select throws_ok($$select public.update_employee((pg_temp.emp('Presta')).id, pg_temp.v('Presta'), (pg_temp.emp('Presta')).updated_at)$$, '22023', null, 'profil figé pendant le contrat');
select lives_ok($$select public.update_employee((pg_temp.emp('Presta')).id, pg_temp.v('Presta', '{"pay_profile":"PROVIDER","tax_id":"DEMO-1"}'), (pg_temp.emp('Presta')).updated_at)$$, 'le reste se corrige');
select lives_ok($$select public.record_departure((pg_temp.emp('Presta')).id, current_date - 1, 'MUTUAL', null, (pg_temp.emp('Presta')).updated_at)$$, 'fin de la prestation');
select throws_ok($$select public.update_employee((pg_temp.emp('Presta')).id, pg_temp.v('Presta'), (pg_temp.emp('Presta')).updated_at)$$, '22023', 'Le départ de cette personne est noté : son profil se change après son retour, avant le nouveau contrat. Si ce départ est une erreur, annulez-le.', 'son départ peut encore s''annuler : profil figé');
select lives_ok($$select public.rehire_employee((pg_temp.emp('Presta')).id, pg_temp.v('Presta'), current_date)$$, 'elle revient');
select lives_ok($$select public.update_employee((pg_temp.emp('Presta')).id, pg_temp.v('Presta'), (pg_temp.emp('Presta')).updated_at)$$, 'cette fois comme salariée');
select lives_ok($$select public.propose_contract((pg_temp.emp('Presta')).id, pg_temp.c('PERMANENT', current_date, 200000), gen_random_uuid())$$, 'avec un CDI');
-- CDI, puis CDD fini, puis profil changé : annuler le CDD rouvre le CDI et son profil.
select lives_ok($$select public.register_employee(pg_temp.fac(), pg_temp.v('Bascule'), gen_random_uuid())$$, 'une salariée');
select lives_ok($$select public.propose_contract((pg_temp.emp('Bascule')).id, pg_temp.c('PERMANENT', current_date - 100, 200000), gen_random_uuid())$$, 'CDI');
select pg_temp.login(12);
select lives_ok($$select public.decide_contract_term((pg_temp.term('Bascule')).id, 'ACTIVE')$$, 'accepté');
select pg_temp.login(21);
select lives_ok($$select public.propose_contract((pg_temp.emp('Bascule')).id, pg_temp.c('FIXED_TERM', current_date - 30, 200000, jsonb_build_object('end_date', current_date - 5)), gen_random_uuid())$$, 'CDD déjà fini');
select pg_temp.login(12);
select lives_ok($$select public.decide_contract_term((pg_temp.term('Bascule')).id, 'ACTIVE')$$, 'accepté par erreur');
select pg_temp.login(21);
select lives_ok($$select public.update_employee((pg_temp.emp('Bascule')).id, pg_temp.v('Bascule', '{"pay_profile":"PROVIDER"}'), (pg_temp.emp('Bascule')).updated_at)$$, 'aucun contrat en cours : le profil change');
select pg_temp.login(12);
select lives_ok($$select public.cancel_contract_term((pg_temp.term('Bascule')).id, 'Erreur')$$, 'le CDD est annulé');
select pg_temp.login(21);
select is((select contract_type || ' ' || pay_profile from public.list_employees(pg_temp.fac(), (pg_temp.emp('Bascule')).id)), 'PERMANENT EMPLOYEE', 'le CDI reprend, avec son profil');

-- Listes -----------------------------------------------------------------------
select lives_ok($$select public.save_position(null, 'Kinésithérapeute', 'SUPERVISOR', true)$$, 'nouveau poste');
select throws_ok($$select public.save_position(null, 'kinésithérapeute', 'SUPERVISOR', true)$$, '22023', null, 'poste en double refusé');
select lives_ok($$select public.save_allowance_type(null, 'Garde')$$, 'nouvelle prime');

-- Droits -----------------------------------------------------------------------
select throws_ok($$update public.employees set last_name = 'X'$$, '42501', null, 'personne n''écrit directement dans les dossiers');
select pg_temp.login(2);
select ok((select count(*) from public.staff_directory(pg_temp.fac())) > 15, 'l''accueil lit l''annuaire');
select is((select count(*)::int from public.employees), 1, 'mais un seul dossier : le sien');
select is((select count(*)::int from public.contract_terms), 1, 'et son seul salaire');
select is((select count(*)::int from public.employee_history), 0, 'pas l''historique');
select throws_ok($$select public.list_employees(pg_temp.fac())$$, '42501', null, 'pas la liste du personnel');
select throws_ok($$select public.hr_alerts(pg_temp.fac())$$, '42501', null, 'pas les alertes');
select throws_ok($$select public.contract_proposals(pg_temp.fac())$$, '42501', null, 'pas les propositions');
select throws_ok($$select public.register_employee(pg_temp.fac(), pg_temp.v('Gamma'), gen_random_uuid())$$, '42501', null, 'pas d''embauche');
select throws_ok($$select public.save_position(null, 'Autre', 'WORKER', false)$$, '42501', null, 'pas de poste');
select pg_temp.login(9);
select is((select count(*)::int from public.employees), 1, 'le directeur financier ne lit pas l''identité des agents');
select ok((select count(*) from public.contract_terms) > 20, 'mais lit les salaires');
select ok((select base_salary from public.list_employees(pg_temp.fac(), (pg_temp.emp('Caisse')).id)) = 110000, 'et la liste avec les salaires');
select pg_temp.login(1);
select is((select count(*)::int from public.audit_logs where module = 'hr'), 0, 'l''administrateur ne lit pas les salaires dans le journal');

reset role;
select throws_ok($$delete from public.employees$$, '22023', null, 'un dossier ne s''efface pas');
select throws_ok($$update public.contract_terms set base_salary = 1$$, '22023', null, 'un salaire accepté ne se réécrit pas');
select * from finish();
rollback;
