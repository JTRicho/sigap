-- Urgences : arrivée, patient inconnu, tri, prise en charge, suite, départ, hospitalisation, verrous, droits.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(196);

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-00000000' || (1000 + p_n)::text,
                                      'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.usr(p_n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-00000000' || (1000 + p_n)::text)::uuid $$;
create function pg_temp.pid(p text) returns uuid language sql security definer as $$ select id from public.patients where last_name = p $$;
create function pg_temp.v(p text) returns public.emergency_visits language sql security definer as $$
  select v.* from public.emergency_visits v where v.patient_id = pg_temp.pid(p) order by v.visit_number desc limit 1
$$;
create function pg_temp.enc(p text) returns public.encounters language sql security definer as $$
  select e.* from public.encounters e where e.id = (pg_temp.v(p)).encounter_id
$$;
create function pg_temp.adm(p text) returns public.admissions language sql security definer as $$
  select a.* from public.admissions a where a.patient_id = pg_temp.pid(p) order by a.admission_number desc limit 1
$$;
create function pg_temp.come(p text) returns jsonb language sql as $$
  select public.register_emergency_arrival(pg_temp.pid(p), pg_temp.fac(), 'Accident de moto', 'RESCUE')
$$;
create function pg_temp.triage(p text, p_level int) returns jsonb language sql as $$
  select public.triage_emergency_patient((pg_temp.v(p)).id, (pg_temp.v(p)).updated_at, p_level)
$$;
create function pg_temp.care(p text) returns jsonb language sql as $$
  select public.start_emergency_care((pg_temp.v(p)).id, (pg_temp.v(p)).updated_at)
$$;
create function pg_temp.con(p text) returns public.consultations language sql security definer as $$
  select c.* from public.consultations c where c.encounter_id = (pg_temp.v(p)).encounter_id
$$;
create function pg_temp.sign(p text) returns void language plpgsql as $$
begin
  perform public.save_consultation_draft((pg_temp.con(p)).id, (pg_temp.con(p)).updated_at, 'Accident', 'Examen',
    p_diagnoses => '[{"free_text":"Traumatisme","diagnosis_type":"PRIMARY"}]');
  perform public.sign_consultation((pg_temp.con(p)).id, (pg_temp.con(p)).updated_at);
end $$;
create function pg_temp.decide(p text, p_outcome text, p_dest text default null, p_died timestamptz default null) returns jsonb
language sql as $$
  select public.decide_emergency_outcome((pg_temp.v(p)).id, (pg_temp.v(p)).updated_at, p_outcome, 'Repos', p_dest, p_died,
    (select id from public.services where code = 'HMED'), pg_temp.usr(5), 'Surveillance')
$$;
create function pg_temp.gone(p text) returns jsonb language sql as $$
  select public.confirm_emergency_departure((pg_temp.v(p)).id, (pg_temp.v(p)).updated_at)
$$;

create function pg_temp.sg(p text) returns uuid language sql security definer as $$ select id from public.emergency_triage_signs where name = p $$;

do $$
declare n text;
begin
  foreach n in array array['ZALPHA', 'ZBETA', 'ZGAMMA', 'ZDELTA', 'ZEPSI', 'ZETA', 'ZTHETA', 'ZIOTA', 'ZKAPPA', 'ZVIEUX', 'ZBLOC', 'ZBROUIL'] loop
    insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date)
    values ('00000000-0000-4000-8000-000000000001', pg_temp.fac(), n, 'Test', 'M', '1990-01-01');
  end loop;
  insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date)
  values ('00000000-0000-4000-8000-000000000001', pg_temp.fac(), 'ZBEBE', 'Test', 'F', current_date - 200);
end $$;

do $$
declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- Arrivée -----------------------------------------------------------------------
set local role authenticated;
select pg_temp.login(4);
select throws_ok($$select pg_temp.come('ZALPHA')$$, '42501', null, 'le caissier n''enregistre pas d''arrivée');
select pg_temp.login(3);
select throws_ok($$select pg_temp.come('ZALPHA')$$, '42501', null, 'l''aide-soignant n''enregistre pas d''arrivée');
select pg_temp.login(2);
select throws_ok($$select public.register_emergency_arrival(pg_temp.pid('ZALPHA'), pg_temp.fac(), ' ', 'WALK_IN')$$, '22023',
  'Indiquez le motif de l''arrivée.', 'motif obligatoire');
select throws_ok($$select public.register_emergency_arrival(pg_temp.pid('ZALPHA'), pg_temp.fac(), 'x', 'PLANE')$$, '22023', null,
  'mode d''arrivée connu');
select lives_ok($$select public.register_emergency_arrival(pg_temp.pid('ZALPHA'), pg_temp.fac(), 'Accident de moto', 'RESCUE',
  p_arrived_at => now() - interval '30 minutes', p_request_id => 'a0000000-0000-4000-8000-000000000001')$$, 'l''accueil enregistre');
select lives_ok($$select public.register_emergency_arrival(pg_temp.pid('ZALPHA'), pg_temp.fac(), 'Accident de moto', 'RESCUE',
  p_arrived_at => now() - interval '30 minutes', p_request_id => 'a0000000-0000-4000-8000-000000000001')$$, 'même envoi rejoué');
select throws_ok($$select public.register_emergency_arrival(pg_temp.pid('ZBETA'), pg_temp.fac(), 'x', 'RESCUE',
  p_request_id => 'a0000000-0000-4000-8000-000000000001')$$, '22023', null, 'rejeu avec un autre patient refusé');
select throws_ok($$select pg_temp.come('ZALPHA')$$, '22023', 'Ce patient est déjà aux urgences.', 'un seul passage en cours');
select is((select count(*)::int from public.emergency_visits), 0, 'l''accueil ne lit pas le dossier');
select is((select count(*)::int from public.emergency_board(pg_temp.fac()) where last_name = 'ZALPHA'), 1, 'mais voit le tableau');
select throws_ok($$select public.cancel_encounter((pg_temp.v('ZALPHA')).encounter_id, 'erreur')$$, '22023', null,
  'la venue ne s''annule pas depuis l''accueil');
reset role;
select matches((pg_temp.v('ZALPHA')).visit_number::text, '^URG-', 'numéro URG');
select is((pg_temp.enc('ZALPHA')).priority::text, 'URGENT', 'venue urgente');
select is((select count(*)::int from public.queue_tickets where encounter_id = (pg_temp.v('ZALPHA')).encounter_id), 0, 'aucune file d''attente');

-- Patient de la salle d'attente ---------------------------------------------------
set local role authenticated;
select pg_temp.login(2);
select lives_ok($$select public.open_encounter(pg_temp.pid('ZBETA'), pg_temp.fac(), 'Fièvre')$$, 'venue ordinaire');
select lives_ok($$select pg_temp.come('ZBETA')$$, 'il passe aux urgences');
reset role;
select is((select count(*)::int from public.encounters where patient_id = pg_temp.pid('ZBETA')), 1, 'même venue');
select is((select count(*)::int from public.queue_tickets where patient_id = pg_temp.pid('ZBETA') and status <> 'CANCELLED'), 0, 'retiré de la file');

-- Patient inconnu -----------------------------------------------------------------
set local role authenticated;
select pg_temp.login(16);
select throws_ok($$select public.register_unknown_emergency(pg_temp.fac(), 'M', null, 'Inconscient', 'POLICE')$$, '22023', null, 'âge estimé obligatoire');
select lives_ok($$select public.register_unknown_emergency(pg_temp.fac(), 'M', 40, 'Inconscient', 'POLICE',
  p_request_id => 'a0000000-0000-4000-8000-000000000002')$$, 'l''infirmier enregistre un inconnu');
select lives_ok($$select public.register_unknown_emergency(pg_temp.fac(), 'M', 40, 'Inconscient', 'POLICE',
  p_request_id => 'a0000000-0000-4000-8000-000000000002')$$, 'rejeu');
select is((select count(*)::int from public.patients where last_name = 'INCONNU'), 1, 'un seul dossier provisoire');
select ok((pg_temp.v('INCONNU')).identity_pending, 'identité à compléter');
reset role;
update public.patients set last_name = 'ZRETROUVE' where last_name = 'INCONNU';
select ok(not (pg_temp.v('ZRETROUVE')).identity_pending, 'identité complétée');

-- Tri -----------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login(2);
select throws_ok($$select pg_temp.triage('ZALPHA', 2)$$, '42501', null, 'l''accueil ne trie pas');
select pg_temp.login(16);
select throws_ok($$select pg_temp.triage('ZALPHA', 6)$$, '22023', null, 'niveau de 1 à 5');
select throws_ok($$select public.triage_emergency_patient((pg_temp.v('ZALPHA')).id, now() - interval '1 day', 2)$$, '40001', null, 'écran périmé');
select throws_ok($$select public.triage_emergency_patient((pg_temp.v('ZALPHA')).id, (pg_temp.v('ZALPHA')).updated_at, 2,
  p_vitals => '{"heart_rate":"abc"}')$$, '22023', 'Une constante est invalide.', 'constante invalide');
select throws_ok($$select public.triage_emergency_patient((pg_temp.v('ZALPHA')).id, (pg_temp.v('ZALPHA')).updated_at, 2,
  p_vitals => '{"systolic_bp":120}')$$, '22023', 'Saisissez les deux chiffres de la tension.', 'message des constantes gardé');
select lives_ok($$select public.triage_emergency_patient((pg_temp.v('ZALPHA')).id, (pg_temp.v('ZALPHA')).updated_at, 2, 'VOICE', 7,
  'Fracture ouverte', 'Pénicilline', 'Box 1', '{"heart_rate":120,"systolic_bp":95,"diastolic_bp":60}')$$, 'tri avec constantes');
select is((select heart_rate::int from public.vital_signs where encounter_id = (pg_temp.v('ZALPHA')).encounter_id), 120, 'constantes de la venue');
select is((select see_before from public.emergency_board(pg_temp.fac()) where last_name = 'ZALPHA'),
          (pg_temp.v('ZALPHA')).arrived_at + interval '10 minutes', 'heure limite depuis l''arrivée');
select is((select allergies::text from public.emergency_board(pg_temp.fac()) where last_name = 'ZALPHA'), 'Pénicilline', 'allergies au tableau');
select lives_ok($$select pg_temp.triage('ZALPHA', 1)$$, 'nouveau tri');
select is((select count(*)::int from public.emergency_triages where visit_id = (pg_temp.v('ZALPHA')).id), 2, 'les deux tris restent');
select is((pg_temp.v('ZALPHA')).allergies::text, 'Pénicilline', 'allergies gardées');
select is((select array_agg(last_name::text) from (select last_name from public.emergency_board(pg_temp.fac()) limit 3) x),
          array['ZBETA', 'ZRETROUVE', 'ZALPHA'], 'sans tri d''abord');
select pg_temp.login(3);
select is((select allergies from public.emergency_board(pg_temp.fac()) where last_name = 'ZALPHA'), null, 'l''aide-soignant ne voit pas le dossier');
select throws_ok($$select pg_temp.triage('ZBETA', 3)$$, '42501', null, 'l''aide-soignant ne trie pas');

-- Prise en charge -------------------------------------------------------------------
select pg_temp.login(16);
select throws_ok($$select pg_temp.care('ZALPHA')$$, '42501', null, 'l''infirmier ne prend pas en charge');
select throws_ok($$select public.update_emergency_visit((pg_temp.v('ZALPHA')).id, (pg_temp.v('ZALPHA')).updated_at, 'Box 1', true, null)$$,
  '22023', null, 'pas d''observation avant le médecin');
select pg_temp.login(17);
select lives_ok($$select pg_temp.care('ZALPHA')$$, 'l''urgentiste prend en charge');
select throws_ok($$select pg_temp.care('ZALPHA')$$, '22023', null, 'une seule fois');
select is((pg_temp.con('ZALPHA')).doctor_id, pg_temp.usr(17), 'consultation ouverte à son nom');
select lives_ok($$select pg_temp.care('ZRETROUVE')$$, 'possible avant le tri');
select lives_ok($$select public.update_emergency_visit((pg_temp.v('ZALPHA')).id, (pg_temp.v('ZALPHA')).updated_at, 'Box 3', true, 'Pénicilline')$$, 'observation');
select throws_ok($$select pg_temp.decide('ZALPHA', 'HOME')$$, '22023', 'Signez d''abord la consultation des urgences.', 'consultation signée d''abord');
select lives_ok($$select pg_temp.sign('ZALPHA')$$, 'consultation signée');
select is((pg_temp.enc('ZALPHA')).status::text, 'OPEN', 'la venue reste ouverte');

-- Suite et départ --------------------------------------------------------------------
select throws_ok($$select pg_temp.decide('ZALPHA', 'TRANSFERRED')$$, '22023', 'Indiquez l''établissement d''accueil.', 'transfert : où');
select throws_ok($$select pg_temp.decide('ZALPHA', 'SURGERY')$$, '22023', null, 'bloc : demande d''abord');
select throws_ok($$select pg_temp.decide('ZALPHA', 'MATERNITY')$$, '22023', null, 'maternité : pas un homme');
select throws_ok($$select pg_temp.decide('ZALPHA', 'LEFT_WITHOUT_BEING_SEEN')$$, '22023', null, 'suite réservée au départ sans soins');
select throws_ok($$select pg_temp.decide('ZALPHA', 'HOME', null, now())$$, '22023', null, 'heure de décès seulement pour un décès');
select throws_ok($$select pg_temp.gone('ZALPHA')$$, '22023', null, 'pas de départ sans décision');
select lives_ok($$select pg_temp.decide('ZALPHA', 'HOME')$$, 'retour à domicile');
select lives_ok($$select public.revoke_emergency_outcome((pg_temp.v('ZALPHA')).id, (pg_temp.v('ZALPHA')).updated_at, 'Malaise')$$, 'décision annulée');
select is((pg_temp.v('ZALPHA')).status::text, 'IN_CARE', 'de nouveau pris en charge');
select lives_ok($$select pg_temp.decide('ZALPHA', 'HOME')$$, 'nouvelle décision');
select pg_temp.login(2);
select throws_ok($$select pg_temp.gone('ZALPHA')$$, '42501', null, 'l''accueil ne confirme pas le départ');
select pg_temp.login(16);
select lives_ok($$select pg_temp.gone('ZALPHA')$$, 'l''infirmier confirme le départ');
select is((pg_temp.enc('ZALPHA')).status::text, 'COMPLETED', 'venue terminée');
select pg_temp.login(2);
select lives_ok($$select pg_temp.come('ZALPHA')$$, 'il peut revenir');

-- Hospitalisation ----------------------------------------------------------------------
select pg_temp.login(17);
select lives_ok($$select pg_temp.sign('ZRETROUVE')$$, 'consultation signée');
select throws_ok($$select public.decide_emergency_outcome((pg_temp.v('ZRETROUVE')).id, (pg_temp.v('ZRETROUVE')).updated_at, 'HOSPITALIZED')$$,
  '22023', null, 'service et motif demandés');
select lives_ok($$select pg_temp.decide('ZRETROUVE', 'HOSPITALIZED')$$, 'hospitalisation demandée');
select is((pg_temp.adm('ZRETROUVE')).status::text, 'REQUESTED', 'demande créée');
select is((pg_temp.v('ZRETROUVE')).admission_id, (pg_temp.adm('ZRETROUVE')).id, 'reliée au passage');
select throws_ok($$select pg_temp.gone('ZRETROUVE')$$, '22023', null, 'il attend son lit');
select lives_ok($$select public.revoke_emergency_outcome((pg_temp.v('ZRETROUVE')).id, (pg_temp.v('ZRETROUVE')).updated_at, 'Amélioration')$$, 'décision annulée');
select is((pg_temp.adm('ZRETROUVE')).status::text, 'CANCELLED', 'la demande aussi');
select lives_ok($$select pg_temp.decide('ZRETROUVE', 'HOSPITALIZED')$$, 'nouvelle demande');
select lives_ok($$select public.cancel_admission((pg_temp.adm('ZRETROUVE')).id, (pg_temp.adm('ZRETROUVE')).updated_at, 'Pas de lit')$$, 'demande annulée au tableau des lits');
select is((pg_temp.v('ZRETROUVE')).status::text, 'IN_CARE', 'il revient pris en charge');
select lives_ok($$select pg_temp.decide('ZRETROUVE', 'HOSPITALIZED')$$, 'troisième demande');
select pg_temp.login(16);
select lives_ok($$select public.admit_patient((pg_temp.adm('ZRETROUVE')).id, (pg_temp.adm('ZRETROUVE')).updated_at,
  (select id from public.beds where code = 'MED-1-A'))$$, 'installé dans un lit');
select is((pg_temp.v('ZRETROUVE')).status::text, 'CLOSED', 'passage terminé tout seul');
select is((pg_temp.enc('ZRETROUVE')).status::text, 'COMPLETED', 'venue terminée');
select throws_ok($$select pg_temp.come('ZRETROUVE')$$, '22023', null, 'un hospitalisé ne repasse pas par les urgences');
select lives_ok($$select public.undo_admission((pg_temp.adm('ZRETROUVE')).id, (pg_temp.adm('ZRETROUVE')).updated_at, 'Mauvais lit')$$, 'installation annulée');
select is((pg_temp.v('ZRETROUVE')).status::text, 'ORIENTED', 'passage rouvert');
select is((pg_temp.enc('ZRETROUVE')).status::text, 'OPEN', 'venue rouverte');
select lives_ok($$select public.admit_patient((pg_temp.adm('ZRETROUVE')).id, (pg_temp.adm('ZRETROUVE')).updated_at,
  (select id from public.beds where code = 'MED-1-B'))$$, 'installé dans le bon lit');
select is((pg_temp.v('ZRETROUVE')).status::text, 'CLOSED', 'passage de nouveau terminé');

-- Hospitalisé pendant la prise en charge
select pg_temp.login(17);
select lives_ok($$select pg_temp.come('ZETA')$$, 'arrivée enregistrée par le médecin');
select lives_ok($$select pg_temp.care('ZETA')$$, 'pris en charge');
select lives_ok($$select public.request_admission(pg_temp.pid('ZETA'), pg_temp.fac(), (select id from public.services where code = 'HMED'), 'URGENT', 'x', pg_temp.usr(5))$$, 'demande faite à part');
select pg_temp.login(16);
select lives_ok($$select public.admit_patient((pg_temp.adm('ZETA')).id, (pg_temp.adm('ZETA')).updated_at,
  (select id from public.beds where code = 'MED-1-C'))$$, 'installé avant la décision');
select pg_temp.login(17);
select lives_ok($$select pg_temp.sign('ZETA')$$, 'signée');
select lives_ok($$select pg_temp.decide('ZETA', 'HOSPITALIZED')$$, 'suite : hospitalisation');
select is((pg_temp.v('ZETA')).status::text, 'CLOSED', 'terminé aussitôt');

-- Départ sans soins, réorientation, annulation -------------------------------------------
select pg_temp.login(16);
select lives_ok($$select pg_temp.come('ZGAMMA')$$, 'arrivée');
select lives_ok($$select public.close_unseen_emergency((pg_temp.v('ZGAMMA')).id, (pg_temp.v('ZGAMMA')).updated_at, 'Appelé trois fois')$$, 'parti sans soins');
select is((pg_temp.v('ZGAMMA')).outcome::text, 'LEFT_WITHOUT_BEING_SEEN', 'noté comme tel');
select is((pg_temp.enc('ZGAMMA')).status::text, 'COMPLETED', 'venue terminée');
select lives_ok($$select pg_temp.come('ZDELTA')$$, 'arrivée');
select throws_ok($$select public.redirect_emergency_visit((pg_temp.v('ZDELTA')).id, (pg_temp.v('ZDELTA')).updated_at)$$, '22023', 'Triez d''abord ce patient.', 'tri avant réorientation');
select lives_ok($$select pg_temp.triage('ZDELTA', 3)$$, 'niveau 3');
select throws_ok($$select public.redirect_emergency_visit((pg_temp.v('ZDELTA')).id, (pg_temp.v('ZDELTA')).updated_at)$$, '22023', null, 'trop grave');
select lives_ok($$select pg_temp.triage('ZDELTA', 5)$$, 'niveau 5');
select lives_ok($$select public.redirect_emergency_visit((pg_temp.v('ZDELTA')).id, (pg_temp.v('ZDELTA')).updated_at)$$, 'réorienté');
select is((select q.code::text from public.queue_tickets t join public.queues q on q.id = t.queue_id
           where t.encounter_id = (pg_temp.v('ZDELTA')).encounter_id and t.status = 'WAITING'), 'VITALS', 'file ordinaire');
select is((pg_temp.enc('ZDELTA')).priority::text, 'NORMAL', 'sans priorité');
select lives_ok($$select pg_temp.come('ZDELTA')$$, 'il s''aggrave : retour aux urgences');
select is((select count(*)::int from public.encounters where patient_id = pg_temp.pid('ZDELTA')), 1, 'toujours la même venue');
select lives_ok($$select public.triage_emergency_patient((pg_temp.v('ZDELTA')).id, (pg_temp.v('ZDELTA')).updated_at, 5, p_vitals => '{"temperature":37.2}')$$, 'constantes prises');
select lives_ok($$select public.redirect_emergency_visit((pg_temp.v('ZDELTA')).id, (pg_temp.v('ZDELTA')).updated_at)$$, 'réorienté encore');
select is((select q.code::text from public.queue_tickets t join public.queues q on q.id = t.queue_id
           where t.encounter_id = (pg_temp.v('ZDELTA')).encounter_id and t.status = 'WAITING'), 'CASHIER', 'constantes déjà prises : caisse');
select lives_ok($$select pg_temp.come('ZEPSI')$$, 'arrivée');
select pg_temp.login(2);
select throws_ok($$select public.cancel_emergency_visit((pg_temp.v('ZEPSI')).id, (pg_temp.v('ZEPSI')).updated_at, ' ')$$, '22023', null, 'motif obligatoire');
select lives_ok($$select public.cancel_emergency_visit((pg_temp.v('ZEPSI')).id, (pg_temp.v('ZEPSI')).updated_at, 'Erreur de patient')$$, 'l''accueil annule');
select is((pg_temp.enc('ZEPSI')).status::text, 'CANCELLED', 'venue annulée');

-- Décès --------------------------------------------------------------------------------
select pg_temp.login(5);
select lives_ok($$select pg_temp.come('ZTHETA')$$, 'arrivée');
select lives_ok($$select pg_temp.care('ZTHETA')$$, 'le généraliste prend en charge');
select lives_ok($$select pg_temp.sign('ZTHETA')$$, 'signée');
select throws_ok($$select pg_temp.decide('ZTHETA', 'DECEASED')$$, '22023', 'Indiquez la date et l''heure du décès.', 'heure du décès');
select throws_ok($$select pg_temp.decide('ZTHETA', 'DECEASED', null, now() + interval '1 hour')$$, '22023', null, 'pas dans le futur');
select lives_ok($$select pg_temp.decide('ZTHETA', 'DECEASED', null, now() - interval '1 hour')$$, 'arrivé décédé');
select is((select status::text from public.patients where last_name = 'ZTHETA'), 'DECEASED', 'dossier à « décédé »');
select throws_ok($$select public.revoke_emergency_outcome((pg_temp.v('ZTHETA')).id, (pg_temp.v('ZTHETA')).updated_at, 'x')$$, '22023', null, 'un décès ne s''annule pas');
select lives_ok($$select pg_temp.gone('ZTHETA')$$, 'départ du corps');
select throws_ok($$select pg_temp.come('ZTHETA')$$, '22023', null, 'pas de nouvelle arrivée');

-- Échelle de Manchester adaptée : proposition et écart expliqué ------------------------------
select pg_temp.login(16);
select is((select array_agg(max_wait_minutes order by level) from public.emergency_triage_levels), array[0, 10, 60, 120, 240], 'délais de Manchester');
select lives_ok($$select pg_temp.come('ZKAPPA')$$, 'arrivée');
select is(public.suggest_emergency_triage((pg_temp.v('ZKAPPA')).id), '{"level":null,"reasons":[]}'::jsonb, 'rien de coché : aucune proposition');
select is(public.suggest_emergency_triage((pg_temp.v('ZKAPPA')).id, array[pg_temp.sg('Morsure de serpent'), pg_temp.sg('Plaie simple ou entorse')]) ->> 'level',
          '1', 'le signe le plus grave l''emporte');
select is(public.suggest_emergency_triage((pg_temp.v('ZKAPPA')).id, '{}', 'ALERT', 5) ->> 'level', '3', 'douleur modérée');
select is(public.suggest_emergency_triage((pg_temp.v('ZKAPPA')).id, '{}', 'VOICE', 2) ->> 'level', '2', 'conscience altérée');
select is(public.suggest_emergency_triage((pg_temp.v('ZKAPPA')).id, '{}', null, null, '{"oxygen_saturation":88}') ->> 'level', '2', 'oxygène bas');
select is(public.suggest_emergency_triage((pg_temp.v('ZKAPPA')).id, '{}', null, null, '{"heart_rate":120,"respiratory_rate":18,"temperature":38}') ->> 'level', null, 'constantes acceptables pour un adulte');
select throws_ok($$select public.suggest_emergency_triage((pg_temp.v('ZKAPPA')).id, '{}', null, null, '[1]')$$, '22023', 'Constantes invalides.', 'constantes mal formées');
select throws_ok($$select public.suggest_emergency_triage((pg_temp.v('ZKAPPA')).id, array[gen_random_uuid()])$$, '22023', null, 'signe inconnu');
select throws_ok($$select public.triage_emergency_patient((pg_temp.v('ZKAPPA')).id, (pg_temp.v('ZKAPPA')).updated_at, 3, p_sign_ids => array[pg_temp.sg('Crise drépanocytaire')])$$,
  '22023', null, 'moins grave que proposé : à expliquer');
select lives_ok($$select public.triage_emergency_patient((pg_temp.v('ZKAPPA')).id, (pg_temp.v('ZKAPPA')).updated_at, 3, p_sign_ids => array[pg_temp.sg('Crise drépanocytaire')],
  p_override_reason => 'Crise habituelle, déjà soulagée')$$, 'expliqué : accepté');
select is((select suggested_level::int from public.emergency_triages where visit_id = (pg_temp.v('ZKAPPA')).id), 2, 'niveau proposé gardé');
select lives_ok($$select pg_temp.triage('ZKAPPA', 1)$$, 'plus grave que proposé : toujours possible');
select is((select suggestion from public.emergency_triages where visit_id = (pg_temp.v('ZKAPPA')).id order by level desc limit 1),
          '[{"label":"Crise drépanocytaire","level":2}]'::jsonb, 'raisons gardées');
select pg_temp.login(2);
select throws_ok($$select public.suggest_emergency_triage((pg_temp.v('ZKAPPA')).id)$$, '42501', null, 'réservé à qui trie');
select throws_ok($$select public.cancel_emergency_visit((pg_temp.v('ZKAPPA')).id, (pg_temp.v('ZKAPPA')).updated_at, 'Erreur')$$, '42501', null, 'l''accueil n''annule pas un patient trié');
select pg_temp.login(4);
select is((select reason::text from public.encounters where id = (pg_temp.v('ZKAPPA')).encounter_id), 'Urgences', 'le caissier ne lit pas le motif');
-- Enfant : seuils de son âge.
select pg_temp.login(16);
select lives_ok($$select pg_temp.come('ZBEBE')$$, 'nourrisson');
select is(public.suggest_emergency_triage((pg_temp.v('ZBEBE')).id, '{}', null, null, '{"heart_rate":150}') ->> 'level', null, 'pouls normal pour son âge');
select is(public.suggest_emergency_triage((pg_temp.v('ZBEBE')).id, '{}', null, null, '{"heart_rate":190}') ->> 'level', '2', 'pouls trop rapide pour son âge');
select throws_ok($$select public.register_unknown_emergency(pg_temp.fac(), 'M', 0, 'Fièvre', 'POLICE')$$, '22023', null, 'nourrisson inconnu : âge en mois');
-- Constantes graves, relevés partiels, grossesse.
select is(public.suggest_emergency_triage((pg_temp.v('ZKAPPA')).id, '{}', null, null, '{"systolic_bp":60,"diastolic_bp":30}') ->> 'level', '1', 'tension effondrée');
select is(public.suggest_emergency_triage((pg_temp.v('ZKAPPA')).id, '{}', null, null, '{"temperature":39.5,"heart_rate":135,"respiratory_rate":32}') ->> 'level', '1', 'trois constantes anormales');
select is(public.suggest_emergency_triage((pg_temp.v('ZKAPPA')).id, '{}', null, null, '{"systolic_bp":230,"diastolic_bp":140}') ->> 'level', '3', 'tension très élevée');
select is(public.suggest_emergency_triage((pg_temp.v('ZBEBE')).id, array[pg_temp.sg('Travail en cours')], null, null, '{"systolic_bp":170,"diastolic_bp":115}') -> 'reasons' @> '[{"label":"Tension très élevée pendant la grossesse"}]', true, 'pré-éclampsie signalée');
select lives_ok($$select public.record_vital_signs(p_patient_id => pg_temp.pid('ZKAPPA'), p_facility_id => pg_temp.fac(), p_encounter_id => (pg_temp.v('ZKAPPA')).encounter_id, p_oxygen_saturation => 85)$$, 'oxygène bas relevé');
select is(public.suggest_emergency_triage((pg_temp.v('ZKAPPA')).id, '{}', null, null, '{"temperature":37}') ->> 'level', '2', 'une température seule n''efface pas l''alerte');

-- Inconnu identifié la nuit par l'infirmier -----------------------------------------------------
select lives_ok($$select public.register_unknown_emergency(pg_temp.fac(), 'F', 30, 'Accident', 'POLICE')$$, 'inconnue');
select throws_ok($$select public.identify_emergency_patient((pg_temp.v('INCONNU')).id, (pg_temp.v('INCONNU')).updated_at, 'Inconnu', 'x', 'F', '1996-01-01')$$, '22023', null, 'vrai nom demandé');
select lives_ok($$select public.identify_emergency_patient((pg_temp.v('INCONNU')).id, (pg_temp.v('INCONNU')).updated_at, 'zfemme', 'awa', 'F', '1996-01-01',
  p_contact_name => 'Mari', p_contact_phone => '+22997000000')$$, 'identité complétée par l''infirmier');
select ok(not (pg_temp.v('ZFEMME')).identity_pending, 'dossier complet');
select throws_ok($$select public.identify_emergency_patient((pg_temp.v('ZFEMME')).id, (pg_temp.v('ZFEMME')).updated_at, 'Autre', 'x', 'F', '1996-01-01')$$, '22023', null, 'une seule fois');

-- Pris en charge ailleurs pendant l'attente --------------------------------------------------------
select throws_ok($$select public.hand_over_emergency_visit((pg_temp.v('ZFEMME')).id, (pg_temp.v('ZFEMME')).updated_at)$$, '22023', null, 'personne ne l''a prise en charge');
select pg_temp.login(17);
select lives_ok($$select public.request_admission(pg_temp.pid('ZFEMME'), pg_temp.fac(), (select id from public.services where code = 'HMED'), 'URGENT', 'x', pg_temp.usr(5))$$, 'demande faite à part');
select pg_temp.login(16);
select lives_ok($$select public.admit_patient((pg_temp.adm('ZFEMME')).id, (pg_temp.adm('ZFEMME')).updated_at, (select id from public.beds where code = 'MED-2-A'))$$, 'installée pendant l''attente');
select throws_ok($$select public.close_unseen_emergency((pg_temp.v('ZFEMME')).id, (pg_temp.v('ZFEMME')).updated_at)$$, '22023', null, 'elle n''est pas partie sans soins');
select lives_ok($$select public.hand_over_emergency_visit((pg_temp.v('ZFEMME')).id, (pg_temp.v('ZFEMME')).updated_at)$$, 'prise en charge ailleurs');
select is((pg_temp.v('ZFEMME')).outcome::text, 'HOSPITALIZED', 'suite déduite');
select lives_ok($$select public.undo_admission((pg_temp.adm('ZFEMME')).id, (pg_temp.adm('ZFEMME')).updated_at, 'Erreur')$$, 'installation annulée');
select is((pg_temp.v('ZFEMME')).status::text, 'WAITING', 'elle attend de nouveau aux urgences');
reset role;
insert into public.pregnancies (organization_id, facility_id, patient_id, lmp_date, referent_id, registered_by)
select organization_id, facility_id, id, current_date - 270, pg_temp.usr(8), pg_temp.usr(8)
from public.patients where last_name = 'ZFEMME';
insert into public.deliveries (organization_id, facility_id, pregnancy_id, patient_id, admitted_at, admitted_by)
select organization_id, facility_id, id, patient_id, now(), pg_temp.usr(9) from public.pregnancies where patient_id = pg_temp.pid('ZFEMME');
set local role authenticated;
select pg_temp.login(16);
select lives_ok($$select public.hand_over_emergency_visit((pg_temp.v('ZFEMME')).id, (pg_temp.v('ZFEMME')).updated_at)$$, 'en travail : partie en maternité');
select is((pg_temp.v('ZFEMME')).outcome::text, 'MATERNITY', 'suite : maternité');

-- Venue déjà ouverte ---------------------------------------------------------------------------------
select pg_temp.login(2);
select lives_ok($$select public.open_encounter(pg_temp.pid('ZIOTA'), pg_temp.fac(), 'Toux')$$, 'il attend en consultation');
select lives_ok($$select pg_temp.come('ZIOTA')$$, 'arrivée enregistrée pour un homonyme');
select lives_ok($$select public.cancel_emergency_visit((pg_temp.v('ZIOTA')).id, (pg_temp.v('ZIOTA')).updated_at, 'Homonyme')$$, 'erreur corrigée');
select is((pg_temp.enc('ZIOTA')).status::text || (pg_temp.enc('ZIOTA')).priority::text, 'OPENNORMAL', 'sa venue continue, sans priorité');
reset role;
select is((select count(*)::int from public.queue_tickets where patient_id = pg_temp.pid('ZIOTA') and status = 'WAITING'), 1, 'il retrouve sa file');
insert into public.consultations (organization_id, facility_id, patient_id, encounter_id, doctor_id, reason)
select organization_id, facility_id, patient_id, id, pg_temp.usr(5), 'Toux' from public.encounters where patient_id = pg_temp.pid('ZIOTA');
set local role authenticated;
select pg_temp.login(16);
select lives_ok($$select pg_temp.come('ZIOTA')$$, 'malaise en pleine consultation');
select pg_temp.login(5);
select throws_ok($$select pg_temp.sign('ZIOTA')$$, '22023', 'Ce patient est passé aux urgences : le médecin des urgences continue cette consultation.', 'le premier médecin ne signe plus');
select pg_temp.login(17);
select lives_ok($$select pg_temp.care('ZIOTA')$$, 'pris en charge');
select is((pg_temp.con('ZIOTA')).doctor_id, pg_temp.usr(17), 'le brouillon continue au nom de l''urgentiste');
select lives_ok($$select public.triage_emergency_patient((pg_temp.v('ZIOTA')).id, (pg_temp.v('ZIOTA')).updated_at, 1)$$, 'trié après la prise en charge');
select is((pg_temp.v('ZIOTA')).status::text, 'IN_CARE', 'toujours pris en charge');
reset role;
insert into public.encounters (organization_id, facility_id, patient_id, arrival_date, daily_number, reason, arrived_at)
select organization_id, facility_id, id, current_date - 3, 900, 'Ancienne', now() - interval '3 days' from public.patients where last_name = 'ZVIEUX';
set local role authenticated;
select pg_temp.login(2);
select lives_ok($$select pg_temp.come('ZVIEUX')$$, 'une ancienne venue oubliée ne bloque pas');
reset role;
select is((select array_agg(status::text order by arrived_at) from public.encounters where patient_id = pg_temp.pid('ZVIEUX')), array['COMPLETED', 'OPEN'], 'elle est terminée, une nouvelle commence');
set local role authenticated;

-- Dossiers oubliés, brouillon ancien, bloc déjà terminé, décès pendant l'attente
reset role;
insert into public.encounters (organization_id, facility_id, patient_id, arrival_date, daily_number, reason, arrived_at)
select organization_id, facility_id, id, current_date - 2, 901, 'Ancienne', now() - interval '2 days' from public.patients where last_name = 'ZBROUIL';
insert into public.consultations (organization_id, facility_id, patient_id, encounter_id, doctor_id, reason)
select organization_id, facility_id, patient_id, id, pg_temp.usr(5), 'Toux' from public.encounters where patient_id = pg_temp.pid('ZBROUIL');
set local role authenticated;
select pg_temp.login(16);
select lives_ok($$select pg_temp.come('ZBROUIL')$$, 'arrivée avec un ancien brouillon');
select is((pg_temp.con('ZBROUIL')).status::text, 'DRAFT', 'le brouillon est repris');
select lives_ok($$select pg_temp.come('ZBLOC')$$, 'arrivée');
reset role;
update public.patients set status = 'DECEASED' where last_name = 'ZBLOC';
set local role authenticated;
select throws_ok($$select public.close_unseen_emergency((pg_temp.v('ZBLOC')).id, (pg_temp.v('ZBLOC')).updated_at)$$, '22023', null, 'un décédé n''est pas « parti sans soins »');

-- Réglages, droits et verrous ------------------------------------------------------------
select pg_temp.login(5);
select throws_ok($$select public.set_emergency_triage_sign(null, 'x', 2, 'LOCAL')$$, '42501', null, 'signes réservés à l''administrateur');
select throws_ok($$select public.set_emergency_triage_level(2, 'Rouge', 10)$$, '42501', null, 'réglage réservé à l''administrateur');
select pg_temp.login(1);
select throws_ok($$select public.set_emergency_triage_level(2, 'Rouge', 90)$$, '22023', null, 'délais dans l''ordre');
select lives_ok($$select public.set_emergency_triage_level(2, 'Rouge', 10)$$, 'l''administrateur règle un niveau');
select lives_ok($$select public.set_emergency_triage_sign(null, 'Piqûre de scorpion', 2, 'LOCAL')$$, 'signe ajouté');
select throws_ok($$select public.set_emergency_triage_sign(null, 'Piqûre de scorpion', 3, 'LOCAL')$$, '22023', 'Ce signe existe déjà.', 'pas deux fois');
select throws_ok($$select public.emergency_board(pg_temp.fac())$$, '42501', null, 'il ne voit pas le tableau');
select is((select count(*)::int from public.audit_logs where module = 'emergency'), 0, 'ni le journal des urgences');
select pg_temp.login(6);
select ok((select count(*) from public.emergency_visits) > 5, 'le chirurgien lit les dossiers');
select throws_ok($$select pg_temp.care('ZBETA')$$, '42501', null, 'mais ne prend pas en charge');
reset role;
select throws_ok($$delete from public.emergency_visits$$, '22023', null, 'rien ne s''efface');
select throws_ok($$update public.emergency_triages set level = 1$$, '22023', null, 'un tri ne se modifie pas');
select throws_ok($$update public.emergency_visits set reason = 'x' where status = 'CANCELLED'$$, '22023', null, 'passage annulé figé');
select is((select count(*)::int from public.domain_events where event_type like 'emergency.%' and payload::text ~* 'moto|fracture'), 0, 'aucune donnée médicale dans les événements');

select * from finish();
rollback;
