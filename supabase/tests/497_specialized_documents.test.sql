-- Certificats, étape 2 : grossesse, accouchement, aptitude, constatation, accident du travail, reprise, comptes rendus.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(65);

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims',
                    json_build_object('sub', '00000000-0000-4000-8000-00000000' || (1000 + p_n)::text, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.org() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.fac() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000101'::uuid $$;
create function pg_temp.usr(p_n int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-00000000' || (1000 + p_n)::text)::uuid $$;
create function pg_temp.pid(p text) returns uuid language sql security definer as $$ select id from public.patients where last_name = p and first_name = 'Test' $$;
create function pg_temp.today() returns date language sql as $$ select app.org_today(pg_temp.org()) $$;
create function pg_temp.con(p text) returns public.consultations language sql security definer as $$
  select c.* from public.consultations c where c.patient_id = pg_temp.pid(p) order by c.consultation_date desc limit 1
$$;
create function pg_temp.cpn(p text) returns public.antenatal_visits language sql security definer as $$
  select a.* from public.antenatal_visits a where a.patient_id = pg_temp.pid(p) order by a.visited_at desc limit 1
$$;
create function pg_temp.preg(p text) returns public.pregnancies language sql security definer as $$
  select g.* from public.pregnancies g where g.patient_id = pg_temp.pid(p) order by g.created_at desc limit 1
$$;
create function pg_temp.deliv(p text) returns public.deliveries language sql security definer as $$
  select d.* from public.deliveries d where d.patient_id = pg_temp.pid(p) limit 1
$$;
create function pg_temp.surg(p text) returns public.surgeries language sql security definer as $$
  select s.* from public.surgeries s where s.patient_id = pg_temp.pid(p) limit 1
$$;
create function pg_temp.doc(p text, p_kind text) returns public.medical_documents language sql security definer as $$
  select d.* from public.medical_documents d where d.patient_id = pg_temp.pid(p) and d.kind = p_kind order by d.document_number desc limit 1
$$;
create function pg_temp.facts(p text, p_kind text) returns jsonb language sql as $$ select (pg_temp.doc(p, p_kind)).content -> 'facts' $$;
-- Document appuyé sur la dernière consultation du patient.
create function pg_temp.give(p text, p_kind text, p_details jsonb default null, p_body text default null, p_replaces uuid default null)
returns public.medical_documents language sql as $$
  select public.issue_medical_document(pg_temp.pid(p), p_kind, gen_random_uuid(), p_consultation_id => (pg_temp.con(p)).id, p_details => p_details,
    p_body => p_body, p_replaces_id => p_replaces, p_replace_reason => case when p_replaces is not null then 'Avenant ajouté' end)
$$;
create function pg_temp.birth(p text) returns public.medical_documents language sql as $$
  select public.issue_medical_document(pg_temp.pid(p), 'DELIVERY', gen_random_uuid(), p_delivery_id => (pg_temp.deliv(p)).id)
$$;
create function pg_temp.report(p text) returns public.medical_documents language sql as $$
  select public.issue_medical_document(pg_temp.pid(p), 'OPERATIVE_REPORT', gen_random_uuid(), p_surgery_id => (pg_temp.surg(p)).id)
$$;

do $$
declare
  n text;
  v_enc uuid;
  v_n int := 0;
begin
  foreach n in array array['ZMERE', 'ZACC', 'ZERREUR', 'ZTOT', 'ZOPERE', 'ZVIEUX', 'ZMORT'] loop
    insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date)
    values (pg_temp.org(), pg_temp.fac(), n, 'Test', case when n in ('ZMERE', 'ZACC', 'ZERREUR', 'ZTOT') then 'F' else 'M' end, '1995-01-01');
  end loop;
  -- Faits du dossier posés directement : les parcours eux-mêmes sont testés ailleurs.
  set local session_replication_role = replica;
  foreach n in array array['ZMERE', 'ZERREUR', 'ZTOT', 'ZOPERE', 'ZVIEUX', 'ZMORT'] loop
    v_n := v_n + 1;
    insert into public.encounters (organization_id, facility_id, patient_id, encounter_number, daily_number, arrived_at, arrival_date)
    values (pg_temp.org(), pg_temp.fac(), pg_temp.pid(n), 'T-' || n, 9000 + v_n, now() - interval '1 hour', pg_temp.today()) returning id into v_enc;
    insert into public.consultations (organization_id, facility_id, patient_id, encounter_id, consultation_number, doctor_id, consultation_date,
                                      reason, clinical_notes, treatment_plan, status, signed_at, signed_by)
    values (pg_temp.org(), pg_temp.fac(), pg_temp.pid(n), v_enc, 'T-' || n, pg_temp.usr(5), now() - case when n = 'ZVIEUX' then interval '40 days' else interval '1 minute' end,
            'Douleur', 'Examen normal', null, 'SIGNED', now(), pg_temp.usr(5));
  end loop;
  insert into public.surgeries (organization_id, facility_id, patient_id, surgery_number, procedure_id, indication, urgency, status, requested_by,
                                operating_room_id, planned_start_at, planned_duration_minutes, surgeon_id, anesthetist_id, scheduled_by, scheduled_at,
                                patient_in_room_at, incision_at, closure_at, patient_out_room_at, outcome_destination, closed_at)
  select pg_temp.org(), pg_temp.fac(), pg_temp.pid('ZOPERE'), 'T-INT', p.id, 'Appendicite', 'URGENT', 'CLOSED', pg_temp.usr(5),
         (select id from public.operating_rooms limit 1), now(), 60, pg_temp.usr(6), pg_temp.usr(7), pg_temp.usr(6), now(),
         now() - interval '3 hours', now() - interval '3 hours', now() - interval '2 hours', now() - interval '2 hours', 'WARD', now()
  from public.surgical_procedures p where p.code = 'APPEND';
  insert into public.operative_reports (organization_id, facility_id, surgery_id, surgeon_id, procedure_performed, technique, status, signed_at, signed_by)
  values (pg_temp.org(), pg_temp.fac(), (pg_temp.surg('ZOPERE')).id, pg_temp.usr(6), 'Appendicectomie', 'Voie de McBurney', 'SIGNED', now(), pg_temp.usr(6));
  -- Séjour : coups vus il y a trois jours, dernière visite aujourd'hui.
  insert into public.admissions (organization_id, facility_id, patient_id, admission_number, admission_type, service_id, attending_doctor_id, reason,
                                 requested_by, admitted_at, admitted_by, status)
  values (pg_temp.org(), pg_temp.fac(), pg_temp.pid('ZOPERE'), 'T-SEJ', 'URGENT', (select id from public.services limit 1), pg_temp.usr(5), 'Chute',
          pg_temp.usr(5), now() - interval '4 days', pg_temp.usr(5), 'ADMITTED');
  insert into public.inpatient_visits (organization_id, facility_id, admission_id, visited_at, doctor_id, observations)
  select pg_temp.org(), pg_temp.fac(), a.id, now() - x.d, pg_temp.usr(5), 'Vu' from public.admissions a, (values (interval '3 days'), (interval '2 minutes')) x(d)
  where a.admission_number = 'T-SEJ';
  insert into public.consultation_diagnoses (organization_id, facility_id, consultation_id, free_text, position, diagnosis_type)
  values (pg_temp.org(), pg_temp.fac(), (pg_temp.con('ZOPERE')).id, 'Paludisme', 1, 'PRIMARY');
  update public.patients set status = 'DECEASED' where last_name = 'ZMORT';
  set local session_replication_role = origin;
  for n in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to authenticated', n);
  end loop;
end $$;

-- Droits -------------------------------------------------------------------------
select is((select array_agg(r.code::text order by r.code) from public.role_permissions rp join public.roles r on r.id = rp.role_id
           join public.permissions p on p.id = rp.permission_id where p.code = 'document.issue_maternity'),
  array['ANESTHESISTE', 'CHIRURGIEN', 'GYNECOLOGUE', 'MEDECIN_GENERALISTE', 'SAGE_FEMME', 'URGENTISTE'], 'médecins et sage-femme signent grossesse et accouchement');

-- Grossesse ------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login(5);
select throws_ok($$select pg_temp.give('ZMERE', 'PREGNANCY')$$, '22023', 'Cette patiente n''a pas de grossesse en cours dans SIGAP.', 'pas de certificat sans dossier de grossesse');
select pg_temp.login(8);
select public.register_pregnancy(pg_temp.pid('ZMERE'), pg_temp.fac(), pg_temp.today() - 73, null, 2, 1);
select public.record_antenatal_visit((pg_temp.preg('ZMERE')).id, now() - interval '3 days', 64.5);
select is(jsonb_array_length(public.document_sources(pg_temp.pid('ZMERE')) -> 'antenatal_visits'), 1, 'la sage-femme se voit proposer sa consultation prénatale');
select is(public.document_sources(pg_temp.pid('ZMERE')) -> 'consultations', 'null'::jsonb, '… mais pas les consultations des médecins');
select lives_ok($$select public.issue_medical_document(pg_temp.pid('ZMERE'), 'PREGNANCY', gen_random_uuid(), p_antenatal_visit_id => (pg_temp.cpn('ZMERE')).id)$$,
  'la sage-femme délivre le certificat de grossesse');
select is(pg_temp.facts('ZMERE', 'PREGNANCY') ->> 'gestational_days', '70', 'l''âge de la grossesse est celui du jour de l''examen');
select is(pg_temp.facts('ZMERE', 'PREGNANCY') ->> 'due_on', (pg_temp.today() - 73 + 280)::text, 'le terme prévu vient du dossier');
select is((pg_temp.doc('ZMERE', 'PREGNANCY')).content -> 'signer' ->> 'title', 'Sage-femme', 'la fonction est celle qui signe');
select throws_ok($$select public.issue_medical_document(pg_temp.pid('ZMERE'), 'REST', gen_random_uuid(), p_antenatal_visit_id => (pg_temp.cpn('ZMERE')).id,
  p_rest_from => pg_temp.today(), p_rest_days => 3)$$, '42501', null, 'la sage-femme ne signe pas d''arrêt de travail');
select throws_ok($$select public.issue_medical_document(pg_temp.pid('ZMERE'), 'INJURY', gen_random_uuid(), p_antenatal_visit_id => (pg_temp.cpn('ZMERE')).id)$$,
  '42501', null, '… ni de constatation');
select public.admit_for_delivery(pg_temp.pid('ZERREUR'), pg_temp.fac(), p_lmp_date => pg_temp.today() - 270);
select pg_temp.login(5);
select lives_ok($$select pg_temp.give('ZERREUR', 'PREGNANCY')$$, 'grossesse ouverte à l''admission : le médecin la certifie');
select pg_temp.login(8);
select throws_ok($$select public.cancel_delivery_admission((pg_temp.deliv('ZERREUR')).id, 'ERROR', 'Mauvaise patiente')$$, '22023',
  'Le document ' || (pg_temp.doc('ZERREUR', 'PREGNANCY')).document_number || ' s''appuie sur cette page du dossier : annulez-le d''abord.',
  'une grossesse citée par un certificat ne s''annule pas');
select public.register_pregnancy(pg_temp.pid('ZTOT'), pg_temp.fac(), pg_temp.today() - 20, null, 1, 0);
select pg_temp.login(5);
select throws_ok($$select pg_temp.give('ZTOT', 'PREGNANCY')$$, '22023', 'Cet examen ne correspond pas à la grossesse en cours : choisissez-en un autre, ou vérifiez le terme prévu.',
  'trop tôt pour certifier une grossesse');
select pg_temp.login(8);
select pg_temp.login(10);
select throws_ok($$select public.issue_medical_document(pg_temp.pid('ZMERE'), 'PREGNANCY', gen_random_uuid(), p_antenatal_visit_id => (pg_temp.cpn('ZMERE')).id)$$,
  '22023', 'Un certificat s''appuie sur une consultation prénatale que vous avez faite.', 'personne ne certifie l''examen d''un confrère');
select pg_temp.login(5);
select lives_ok($$select pg_temp.give('ZMERE', 'PREGNANCY')$$, 'le médecin s''appuie sur sa consultation');
select pg_temp.login(2);
select is((select array_agg(distinct d.kind) from public.patient_documents(pg_temp.pid('ZMERE')) d), array['OTHER'], 'l''accueil ne lit pas qu''il s''agit d''une grossesse');
select is((select count(d.signer_name) from public.patient_documents(pg_temp.pid('ZMERE')) d), 0::bigint, '… ni qu''une sage-femme a signé');
select pg_temp.login(16);
select is((select count(*) from public.medical_documents where patient_id = pg_temp.pid('ZMERE')), 0::bigint, 'l''infirmier, sans accès à la maternité, ne lit pas ces certificats');
select throws_ok($$select pg_temp.give('ZMERE', 'PREGNANCY')$$, '42501', null, '… et n''en délivre pas');
select pg_temp.login(8);
select is((select array_agg(distinct d.kind) from public.patient_documents(pg_temp.pid('ZMERE')) d), array['PREGNANCY'], 'la sage-femme, si');

-- Accouchement ---------------------------------------------------------------------
select public.admit_for_delivery(pg_temp.pid('ZACC'), pg_temp.fac(), p_lmp_date => pg_temp.today() - 273);
select throws_ok($$select pg_temp.birth('ZACC')$$, '22023', 'Choisissez un accouchement déjà enregistré.', 'pas de certificat pendant le travail');
select public.record_delivery((pg_temp.deliv('ZACC')).id, (pg_temp.deliv('ZACC')).updated_at, 'VAGINAL', jsonb_build_array(
  jsonb_build_object('born_at', now(), 'sex', 'F', 'outcome', 'LIVE_BIRTH', 'birth_weight_g', 3100, 'apgar_1', 8, 'apgar_5', 10),
  jsonb_build_object('born_at', now(), 'sex', 'M', 'outcome', 'STILLBIRTH', 'stillbirth_type', 'FRESH', 'birth_weight_g', 2100)), 39, 'FACILITY', p_perineum => 'INTACT');
select lives_ok($$select pg_temp.birth('ZACC')$$, 'la sage-femme délivre le certificat d''accouchement');
select is(jsonb_path_query_array(pg_temp.facts('ZACC', 'DELIVERY'), '$.babies[*].alive'), '[true, false]', 'né vivant et mort-né');
select is(jsonb_path_query_array(pg_temp.facts('ZACC', 'DELIVERY'), '$.babies[*].sex'), '["F", "M"]', '… avec leur sexe');
select ok(not pg_temp.facts('ZACC', 'DELIVERY') ? 'delivery_mode', 'le mode d''accouchement ne s''écrit pas');
select is(pg_temp.facts('ZACC', 'DELIVERY') ->> 'outside', 'false', 'né dans l''établissement');
select throws_ok($$select pg_temp.birth('ZACC')$$, '22023', null, 'un seul certificat valable par accouchement');
select is(public.document_sources(pg_temp.pid('ZACC')) -> 'deliveries' -> 0 ->> 'issued_number', (pg_temp.doc('ZACC', 'DELIVERY')).document_number::text, 'le formulaire dit qu''il existe déjà');
select throws_ok($$select public.issue_medical_document(pg_temp.pid('ZMERE'), 'DELIVERY', gen_random_uuid(), p_delivery_id => (pg_temp.deliv('ZACC')).id)$$,
  '22023', null, 'l''accouchement d''une autre patiente est refusé');

-- Aptitude et reprise --------------------------------------------------------------
select pg_temp.login(5);
select lives_ok($$select pg_temp.give('ZOPERE', 'FITNESS', '{"purpose":"SPORT","activity":"Football","conclusion":"FIT"}')$$, 'aptitude sportive');
select throws_ok($$select pg_temp.give('ZOPERE', 'FITNESS', '{"purpose":"SPORT","activity":"Football","conclusion":"LIMITED"}')$$, '22023', null, 'des réserves annoncées s''écrivent');
select throws_ok($$select pg_temp.give('ZOPERE', 'FITNESS', '{"purpose":"SPORT","activity":"Football","conclusion":"FIT","limits":"Pas de saut"}')$$, '22023', null, 'apte sans réserve n''en porte pas');
select throws_ok($$select pg_temp.give('ZOPERE', 'FITNESS', '{"purpose":"SPORT","conclusion":"FIT"}')$$, '22023', null, 'le sport ou le poste est obligatoire');
select throws_ok($$select pg_temp.give('ZVIEUX', 'FITNESS', '{"purpose":"SPORT","activity":"Football","conclusion":"FIT"}')$$, '22023', null, 'un examen de plus de 30 jours ne suffit pas');
select throws_ok($$select pg_temp.give('ZMORT', 'FITNESS', '{"purpose":"SPORT","activity":"Football","conclusion":"FIT"}')$$, '22023', null, 'jamais pour un patient décédé');
select lives_ok($$select pg_temp.give('ZOPERE', 'WORK_RETURN', jsonb_build_object('return_on', pg_temp.today() + 2, 'limits', 'Pas de port de charge'))$$, 'reprise avec réserves');
select is(pg_temp.facts('ZOPERE', 'WORK_RETURN') ->> 'return_on', (pg_temp.today() + 2)::text, 'la date de reprise s''écrit');
select throws_ok($$select pg_temp.give('ZOPERE', 'WORK_RETURN', jsonb_build_object('return_on', pg_temp.today() - 3))$$, '22023', null, 'pas de reprise avant l''examen');
select throws_ok($$select pg_temp.give('ZOPERE', 'WORK_RETURN', '{"return_on":"2026-99-99"}')$$, '22023', null, 'une date mal écrite est refusée');
select throws_ok($$select pg_temp.give('ZOPERE', 'WORK_RETURN', '{"return_on":"2026-12"}')$$, '22023', 'Date incorrecte.', '… une date incomplète aussi');

-- Constatation et accident du travail ----------------------------------------------
select lives_ok($$select pg_temp.give('ZOPERE', 'INJURY', '{"declared":"Coup de poing reçu hier","incapacity_days":5}', 'Hématome de 3 cm, joue gauche')$$, 'certificat de constatation');
select is((pg_temp.facts('ZOPERE', 'INJURY') ->> 'examined_at')::timestamptz, (pg_temp.con('ZOPERE')).consultation_date, 'la date et l''heure de l''examen viennent du dossier');
select throws_ok($$select pg_temp.give('ZOPERE', 'INJURY', '{}', 'Hématome')$$, '22023', 'Écrivez ce que le patient déclare.', 'les déclarations sont séparées des constatations');
select throws_ok($$select pg_temp.give('ZOPERE', 'INJURY', '{"declared":"Coup","incapacity_days":-2}', 'Hématome')$$, '22023', null, 'une incapacité négative est refusée');
select throws_ok($$select pg_temp.give('ZOPERE', 'WORK_ACCIDENT', '{"declared":"Chute d''échelle"}', 'Plaie')$$, '22023', null, 'la date de l''accident est obligatoire');
select throws_ok($$select pg_temp.give('ZOPERE', 'WORK_ACCIDENT', jsonb_build_object('declared', 'Chute', 'occurred_on', pg_temp.today() + 1), 'Plaie')$$, '22023', null, '… et ne suit pas l''examen');
select lives_ok($$select pg_temp.give('ZOPERE', 'WORK_ACCIDENT', jsonb_build_object('declared', 'Chute', 'occurred_on', pg_temp.today()), 'Plaie')$$, 'certificat d''accident du travail');

select throws_ok($$select pg_temp.give('ZOPERE', 'WORK_ACCIDENT', '{"declared":"Chute","occurred_on":"0012-05-20"}', 'Plaie')$$, '22023', null, 'une année mal tapée est refusée');
select lives_ok($$select pg_temp.give('ZOPERE', 'INJURY', '{"declared":"Coup","requisition":"Commissariat, PV 12"}', 'Hématome')$$, 'constatation sur réquisition');
select is(pg_temp.facts('ZOPERE', 'INJURY') ->> 'requisition', 'Commissariat, PV 12', '… l''autorité s''écrit');
select is(jsonb_array_length(public.document_sources(pg_temp.pid('ZOPERE')) -> 'admissions' -> 0 -> 'exams'), 2, 'chaque visite du séjour est proposée');
create function pg_temp.stay(p_at timestamptz) returns public.medical_documents language sql as $$
  select public.issue_medical_document(pg_temp.pid('ZOPERE'), 'INJURY', gen_random_uuid(), p_admission_id => (select id from public.admissions where admission_number = 'T-SEJ'),
    p_examined_at => p_at, p_body => 'Hématome', p_details => '{"declared":"Coup"}')
$$;
select lives_ok($$select pg_temp.stay(now() - interval '3 days')$$, 'le médecin choisit la visite où il a vu les coups');
select is((pg_temp.facts('ZOPERE', 'INJURY') ->> 'examined_at')::timestamptz, now() - interval '3 days', '… et c''est elle que dit le certificat');
select throws_ok($$select pg_temp.stay(now() - interval '1 day')$$, '22023', 'Choisissez une visite que vous avez notée pendant ce séjour.', 'une visite qui n''existe pas est refusée');

-- Comptes rendus -------------------------------------------------------------------
select lives_ok($$select pg_temp.give('ZOPERE', 'MEDICAL_REPORT')$$, 'le médecin délivre le compte rendu de sa consultation signée');
select is(jsonb_path_query_array(pg_temp.facts('ZOPERE', 'MEDICAL_REPORT'), '$.sections[*].title'), '["Motif", "Examen"]', 'seules les rubriques remplies s''impriment, sans le diagnostic');
select ok(jsonb_path_query_array((public.issue_medical_document(pg_temp.pid('ZOPERE'), 'MEDICAL_REPORT', gen_random_uuid(), true, (pg_temp.con('ZOPERE')).id, p_diagnosis_requested => true,
  p_replaces_id => (pg_temp.doc('ZOPERE', 'MEDICAL_REPORT')).id, p_replace_reason => 'Diagnostic demandé')).content,
  '$.facts.sections[*].text') ? 'Paludisme', 'le diagnostic s''écrit si le patient le demande');
select public.add_consultation_addendum((pg_temp.con('ZOPERE')).id, 'Résultat reçu');
select throws_ok($$select pg_temp.give('ZOPERE', 'MEDICAL_REPORT')$$, '22023', null, 'un seul compte rendu valable par consultation');
select lives_ok($$select pg_temp.give('ZOPERE', 'MEDICAL_REPORT', p_replaces => (pg_temp.doc('ZOPERE', 'MEDICAL_REPORT')).id)$$, 'après un avenant, on le remplace');
select is(pg_temp.facts('ZOPERE', 'MEDICAL_REPORT') -> 'addenda' -> 0 ->> 'text', 'Résultat reçu', '… et l''avenant s''imprime');
select throws_ok($$select pg_temp.report('ZOPERE')$$, '22023', 'Choisissez une intervention dont vous avez signé le compte rendu.', 'le compte rendu opératoire est délivré par son auteur');
select pg_temp.login(6);
select lives_ok($$select pg_temp.report('ZOPERE')$$, '… le chirurgien qui l''a signé');
select pg_temp.login(16);
select is((select array_agg(distinct kind order by kind) from public.medical_documents where patient_id = pg_temp.pid('ZOPERE') and kind like '%REPORT'), array['MEDICAL_REPORT']::varchar[], 'l''infirmier lit la consultation, pas le bloc');
select pg_temp.login(6);
select is(pg_temp.facts('ZOPERE', 'OPERATIVE_REPORT') -> 'sections' -> 0 ->> 'text', 'Appendicectomie', 'son contenu est celui du bloc');
select throws_ok($$select pg_temp.give('ZOPERE', 'MEDICAL_REPORT')$$, '22023', null, 'personne ne délivre le compte rendu d''un confrère');

reset role;
select * from finish();
rollback;
