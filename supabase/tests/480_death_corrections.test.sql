-- Décès déclaré par erreur aux urgences, en hospitalisation ou en maternité : corrigé par son auteur ou par
-- le médecin-chef ; le dossier redevient actif quand plus aucun décès n'est déclaré.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(42);

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-00000000' || (1000 + p_n)::text,
                                      'role', 'authenticated')::text, true)
$$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.usr(p_n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-00000000' || (1000 + p_n)::text)::uuid $$;
create function pg_temp.pid(p text) returns uuid language sql security definer as $$ select id from public.patients where last_name = p and first_name = 'Test' $$;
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

create function pg_temp.st(p text) returns text language sql security definer as $$ select status::text from public.patients where last_name = p and first_name = 'Test' $$;
create function pg_temp.preg(p text) returns public.pregnancies language sql security definer as $$
  select g.* from public.pregnancies g where g.patient_id = pg_temp.pid(p)
$$;
create function pg_temp.deliv(p text) returns public.deliveries language sql security definer as $$
  select d.* from public.deliveries d where d.patient_id = pg_temp.pid(p)
$$;
create function pg_temp.baby(p text) returns public.newborns language sql security definer as $$
  select n.* from public.newborns n where n.delivery_id = (pg_temp.deliv(p)).id
$$;
create function pg_temp.fix_urg(p text, p_reason text default 'Erreur de saisie', p_outcome text default null, p_dest text default null)
returns jsonb language sql as $$
  select public.correct_emergency_death((pg_temp.v(p)).id, (pg_temp.v(p)).updated_at, p_reason, p_outcome, p_dest)
$$;
create function pg_temp.fix_hosp(p text, p_type text default null, p_summary text default null) returns jsonb language sql as $$
  select public.correct_discharge_death((pg_temp.adm(p)).id, (pg_temp.adm(p)).updated_at, 'Erreur de saisie', p_type, 'Paludisme', p_summary)
$$;
create function pg_temp.fix_mat(p text, p_outcome text, p_baby uuid default null) returns jsonb language sql as $$
  select public.correct_delivery_death((pg_temp.deliv(p)).id, (pg_temp.deliv(p)).updated_at, 'Erreur de saisie', p_outcome, p_baby)
$$;
create function pg_temp.die_urg(p text) returns void language plpgsql as $$
begin
  perform pg_temp.come(p); perform pg_temp.care(p); perform pg_temp.sign(p);
  perform pg_temp.decide(p, 'DECEASED', null, now());
end $$;
create function pg_temp.install(p text, p_bed text) returns void language plpgsql as $$
begin
  perform public.request_admission(pg_temp.pid(p), pg_temp.fac(), (select id from public.services where code = 'HMED'), 'URGENT', 'Paludisme', pg_temp.usr(5));
  perform pg_temp.login(16);
  perform public.admit_patient((pg_temp.adm(p)).id, (pg_temp.adm(p)).updated_at, (select id from public.beds where code = p_bed), now() - interval '1 hour');
  perform pg_temp.login(5);
end $$;
create function pg_temp.die_hosp(p text) returns void language plpgsql as $$
begin
  perform public.order_discharge((pg_temp.adm(p)).id, (pg_temp.adm(p)).updated_at, 'DECEASED', 'Choc', 'Décès', p_died_at => now());
end $$;

do $$
declare n text;
begin
  foreach n in array array['ZURG', 'ZPARTI', 'ZLIT', 'ZSORTI', 'ZDOUBLE'] loop
    insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date)
    values ('00000000-0000-4000-8000-000000000001', pg_temp.fac(), n, 'Test', 'M', '1990-01-01');
  end loop;
  foreach n in array array['ZMERE', 'ZTRAVAIL', 'ZAILLEURS', 'ZENCEINTE'] loop
    insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date)
    values ('00000000-0000-4000-8000-000000000001', pg_temp.fac(), n, 'Test', 'F', '1990-01-01');
  end loop;
  for n in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to authenticated', n);
  end loop;
end $$;

-- Urgences ----------------------------------------------------------------------
set local role authenticated;
select pg_temp.login(17);
select pg_temp.die_urg('ZURG');
select is(pg_temp.st('ZURG'), 'DECEASED', 'décès déclaré aux urgences');
select throws_ok($$select pg_temp.fix_urg('ZURG', '  ')$$, '22023', 'Indiquez le motif de la correction (200 caractères au plus).', 'motif obligatoire');
select throws_ok($$select public.correct_emergency_death((pg_temp.v('ZURG')).id, now() - interval '1 day', 'Erreur')$$, '40001', null, 'version dépassée');
select pg_temp.login(5);
select throws_ok($$select pg_temp.fix_urg('ZURG')$$, '42501', 'Seuls la personne qui a déclaré ce décès et le médecin-chef le corrigent.',
                 'un autre médecin ne corrige pas');
select pg_temp.login(2);
select throws_ok($$select pg_temp.fix_urg('ZURG')$$, '42501', null, 'l''accueil ne corrige pas');
select pg_temp.login(17);
select is(pg_temp.fix_urg('ZURG'), '{"still_declared": null}', 'l''auteur corrige');
select is(array[(pg_temp.v('ZURG')).status::text, (pg_temp.v('ZURG')).outcome::text, (pg_temp.v('ZURG')).death_correction_reason::text,
                (pg_temp.v('ZURG')).death_corrected_by::text, pg_temp.st('ZURG')],
          array['IN_CARE', null, 'Erreur de saisie', pg_temp.usr(17)::text, 'ACTIVE'], 'encore là : de nouveau pris en charge, trace gardée');
select throws_ok($$select pg_temp.fix_urg('ZURG')$$, '22023', 'Aucun décès n''est déclaré sur ce passage.', 'rien à corriger deux fois');
select lives_ok($$select pg_temp.decide('ZURG', 'HOME')$$, 'le médecin décide la vraie suite');

select pg_temp.die_urg('ZPARTI');
select pg_temp.gone('ZPARTI');
select pg_temp.login(13);
select throws_ok($$select pg_temp.fix_urg('ZPARTI')$$, '22023', 'Indiquez où est allé le patient en quittant les urgences.', 'parti : vraie suite obligatoire');
select throws_ok($$select pg_temp.fix_urg('ZPARTI', 'Erreur', 'TRANSFERRED')$$, '22023', 'Indiquez l''établissement d''accueil.', 'transfert : où ?');
select is(pg_temp.fix_urg('ZPARTI', 'Erreur', 'TRANSFERRED', 'CNHU'), '{"still_declared": null}', 'le médecin-chef corrige à la place de l''auteur');
select is(array[(pg_temp.v('ZPARTI')).status::text, (pg_temp.v('ZPARTI')).outcome::text, (pg_temp.v('ZPARTI')).destination::text,
                (pg_temp.v('ZPARTI')).died_at::text, pg_temp.st('ZPARTI')],
          array['CLOSED', 'TRANSFERRED', 'CNHU', null, 'ACTIVE'], 'le passage reste terminé, avec la vraie suite');
reset role;
select throws_ok($$update public.emergency_visits set outcome = 'HOME', destination = null where id = (pg_temp.v('ZPARTI')).id$$, '22023',
                 'Ce passage aux urgences est terminé ou annulé.', 'le verrou tient hors correction');

-- Hospitalisation, et grossesse arrêtée par le décès ------------------------------
set local role authenticated;
select pg_temp.login(8);
select public.register_pregnancy(pg_temp.pid('ZENCEINTE'), pg_temp.fac(), current_date - 70, null, 2, 1);
select pg_temp.login(5);
select pg_temp.install('ZLIT', 'MED-1-A');
select pg_temp.die_hosp('ZLIT');
select pg_temp.login(6);
select throws_ok($$select pg_temp.fix_hosp('ZLIT')$$, '42501', null, 'un autre médecin ne corrige pas');
select pg_temp.login(5);
select is(pg_temp.fix_hosp('ZLIT'), '{"still_declared": null}', 'l''auteur corrige');
select is(array[(pg_temp.adm('ZLIT')).status::text, pg_temp.st('ZLIT'),
                (select d.status || ' ' || d.revoke_reason from public.discharges d where d.admission_id = (pg_temp.adm('ZLIT')).id)],
          array['ADMITTED', 'ACTIVE', 'REVOKED Décès déclaré par erreur : Erreur de saisie'], 'encore au lit : la sortie par décès est annulée');

select pg_temp.install('ZENCEINTE', 'MED-1-B');
select pg_temp.die_hosp('ZENCEINTE');
select is((pg_temp.preg('ZENCEINTE')).end_type::text, 'MATERNAL_DEATH', 'grossesse arrêtée par le décès');
select pg_temp.fix_hosp('ZENCEINTE');
select is(array[(pg_temp.preg('ZENCEINTE')).status::text, (pg_temp.preg('ZENCEINTE')).end_type::text], array['ONGOING', null], 'la grossesse reprend');

select pg_temp.install('ZSORTI', 'MED-1-C');
select pg_temp.die_hosp('ZSORTI');
select pg_temp.login(16);
select public.confirm_departure((pg_temp.adm('ZSORTI')).id, (pg_temp.adm('ZSORTI')).updated_at);
select throws_ok($$select pg_temp.fix_hosp('ZSORTI', 'HOME', 'Guéri')$$, '42501', null, 'l''infirmier ne corrige pas');
select pg_temp.login(13);
select throws_ok($$select pg_temp.fix_hosp('ZSORTI')$$, '22023', 'Indiquez le vrai type de sortie.', 'lit libéré : vraie sortie obligatoire');
select throws_ok($$select pg_temp.fix_hosp('ZSORTI', 'HOME')$$, '22023', 'Rédigez le compte rendu de sortie.', 'nouveau compte rendu obligatoire');
select is(pg_temp.fix_hosp('ZSORTI', 'HOME', 'Guéri'), '{"still_declared": null}', 'le médecin-chef corrige');
select is(array[(pg_temp.adm('ZSORTI')).status::text, pg_temp.st('ZSORTI'),
                (select d.discharge_type || ' ' || d.doctor_id from public.discharges d
                 where d.admission_id = (pg_temp.adm('ZSORTI')).id and d.status = 'SIGNED')],
          array['DISCHARGED', 'ACTIVE', 'HOME ' || pg_temp.usr(13)], 'séjour toujours terminé, vraie sortie signée');

-- Décès déclaré à deux endroits : chacun se corrige, le dossier revient à la fin ----
select pg_temp.login(17);
select pg_temp.die_urg('ZDOUBLE');
reset role;
insert into public.surgeries (organization_id, facility_id, patient_id, procedure_id, surgeon_id, requested_by, indication, urgency, status, outcome_destination)
select '00000000-0000-4000-8000-000000000001', pg_temp.fac(), pg_temp.pid('ZDOUBLE'), p.id, pg_temp.usr(6), pg_temp.usr(6), 'Test', 'EMERGENCY', 'REQUESTED', 'DECEASED'
from public.surgical_procedures p limit 1;
set local role authenticated;
select pg_temp.login(17);
select is(pg_temp.fix_urg('ZDOUBLE'), '{"still_declared": "au bloc opératoire"}', 'corrigé ici, encore déclaré au bloc');
select is(pg_temp.st('ZDOUBLE'), 'DECEASED', 'le dossier reste décédé');
select pg_temp.login(6);
select is((select public.correct_surgery_death(s.id, 'Erreur', 'ICU') from public.surgeries s where s.patient_id = pg_temp.pid('ZDOUBLE')),
          '{"still_declared": null}', 'puis corrigé au bloc');
select is(pg_temp.st('ZDOUBLE'), 'ACTIVE', 'le dossier redevient actif');

-- Maternité ---------------------------------------------------------------------
select pg_temp.login(8);
select public.admit_for_delivery(pg_temp.pid('ZMERE'), pg_temp.fac(), p_gravida => 2, p_parity => 1);
select public.record_delivery((pg_temp.deliv('ZMERE')).id, (pg_temp.deliv('ZMERE')).updated_at, 'VAGINAL',
  jsonb_build_array(jsonb_build_object('born_at', now(), 'sex', 'F', 'outcome', 'LIVE_BIRTH', 'birth_weight_g', 3200, 'apgar_1', 8, 'apgar_5', 10)),
  39, 'FACILITY', null, p_perineum => 'INTACT');
select public.discharge_delivery((pg_temp.deliv('ZMERE')).id, (pg_temp.deliv('ZMERE')).updated_at, 'DECEASED',
  jsonb_build_array(jsonb_build_object('newborn_id', (pg_temp.baby('ZMERE')).id, 'outcome', 'DECEASED')));
select throws_ok($$select pg_temp.fix_mat('ZMERE', 'WITH_MOTHER', (pg_temp.baby('ZMERE')).id)$$, '22023', null, 'pas avec une mère notée décédée');
select throws_ok($$select pg_temp.fix_mat('ZMERE', 'DECEASED')$$, '22023', 'Indiquez où est allée la mère.', 'vraie destination de la mère');
select pg_temp.login(10);
select throws_ok($$select pg_temp.fix_mat('ZMERE', 'HOME')$$, '42501', null, 'un autre soignant ne corrige pas');
select pg_temp.login(8);
select is(pg_temp.fix_mat('ZMERE', 'HOME'), '{"still_declared": null}', 'la sage-femme corrige le décès de la mère');
select is(array[pg_temp.st('ZMERE'), (pg_temp.deliv('ZMERE')).discharge_destination::text,
                (select p.status::text from public.patients p where p.id = (pg_temp.baby('ZMERE')).patient_id)],
          array['ACTIVE', 'HOME', 'DECEASED'], 'mère active ; l''enfant se corrige à part');
select pg_temp.login(13);
select is(pg_temp.fix_mat('ZMERE', 'WITH_MOTHER', (pg_temp.baby('ZMERE')).id), '{"still_declared": null}', 'le médecin-chef corrige pour l''enfant');
select is(array[(pg_temp.baby('ZMERE')).discharge_outcome::text, (select p.status::text from public.patients p where p.id = (pg_temp.baby('ZMERE')).patient_id)],
          array['WITH_MOTHER', 'ACTIVE'], 'dossier de l''enfant actif');
select throws_ok($$select pg_temp.fix_mat('ZMERE', 'HOME')$$, '22023', 'Aucun décès de la mère n''est déclaré sur ce dossier.', 'plus rien à corriger');

select pg_temp.login(8);
select public.admit_for_delivery(pg_temp.pid('ZTRAVAIL'), pg_temp.fac(), (select id from public.delivery_rooms where code = 'SN-3'), p_gravida => 2, p_parity => 1);
select public.cancel_delivery_admission((pg_temp.deliv('ZTRAVAIL')).id, 'MATERNAL_DEATH', 'Arrêt cardiaque');
select public.admit_for_delivery(pg_temp.pid('ZAILLEURS'), pg_temp.fac(), (select id from public.delivery_rooms where code = 'SN-3'), p_gravida => 2, p_parity => 1);
select is(pg_temp.fix_mat('ZTRAVAIL', 'IN_LABOR'), '{"still_declared": null}', 'décès déclaré par erreur pendant le travail');
select is(array[(pg_temp.deliv('ZTRAVAIL')).status::text, (pg_temp.deliv('ZTRAVAIL')).delivery_room_id::text, (pg_temp.preg('ZTRAVAIL')).status::text, pg_temp.st('ZTRAVAIL')],
          array['IN_LABOR', null, 'ONGOING', 'ACTIVE'], 'le travail reprend ; sa salle, donnée à une autre, est à choisir de nouveau');
select public.cancel_delivery_admission((pg_temp.deliv('ZAILLEURS')).id, 'MATERNAL_DEATH', 'Arrêt cardiaque');
select is(pg_temp.fix_mat('ZAILLEURS', 'REFERRED'), '{"still_declared": null}', 'patiente en réalité transférée');
select is(array[(pg_temp.deliv('ZAILLEURS')).cancel_type::text, (pg_temp.preg('ZAILLEURS')).status::text, pg_temp.st('ZAILLEURS')],
          array['REFERRED', 'TRANSFERRED', 'ACTIVE'], 'grossesse suivie ailleurs');
reset role;
select throws_ok($$update public.deliveries set discharge_destination = 'TRANSFER' where id = (pg_temp.deliv('ZMERE')).id$$, '22023', null, 'accouchement clos : verrou');
select throws_ok($$update public.newborns set discharge_outcome = 'TRANSFERRED' where id = (pg_temp.baby('ZMERE')).id$$, '22023', null, 'nouveau-né : verrou');

select * from finish();
rollback;
