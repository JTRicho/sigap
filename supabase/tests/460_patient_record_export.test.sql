-- Export du dossier : contenu signé seulement, sous les droits de l'appelant, avec une trace qui ne s'efface pas.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(28);

-- Un dossier rempli directement (sans les parcours, déjà testés ailleurs) : un événement de chaque sorte.
set local session_replication_role = replica;
create function pg_temp.u(p_n int) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-0000000' || lpad((1000 + p_n)::text, 5, '0'))::uuid
$$;
create function pg_temp.id(p_n int) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-9000-' || lpad(p_n::text, 12, '0'))::uuid
$$;
do $$
declare
  v_org uuid; v_fac uuid; v_mother uuid; v_child uuid; v_day timestamptz := date_trunc('day', now()) + interval '8 hours';
  v_item uuid; v_product uuid; v_service uuid;
begin
  select p.organization_id, p.id into v_org, v_mother from public.patients p where p.last_name = 'ADJOVI';
  select f.id into v_fac from public.facilities f where f.organization_id = v_org order by f.created_at limit 1;
  select p.id into v_child from public.patients p where p.last_name = 'TOSSOU';
  select p.id into v_product from public.pharmacy_products p where p.code = 'CEFTRI-1G' and p.organization_id = v_org;
  select s.id into v_service from public.services s where s.code = 'HMED' and s.facility_id = v_fac;

  insert into public.consultations (id, organization_id, facility_id, patient_id, encounter_id, consultation_number, doctor_id, consultation_date, reason, status, signed_at, signed_by)
  values (pg_temp.id(1), v_org, v_fac, v_mother, pg_temp.id(900), 'CS-TEST-1', pg_temp.u(5), v_day - interval '40 days', 'Fièvre et maux de tête', 'SIGNED', v_day - interval '40 days' + interval '1 hour', pg_temp.u(5)),
         (pg_temp.id(2), v_org, v_fac, v_mother, pg_temp.id(901), 'CS-TEST-2', pg_temp.u(13), v_day - interval '1 day', 'Contrôle de la tension', 'DRAFT', null, null);
  insert into public.consultations (id, organization_id, facility_id, patient_id, encounter_id, consultation_number, doctor_id, consultation_date, reason, status, abandon_reason, abandoned_at, abandoned_by)
  values (pg_temp.id(5), v_org, v_fac, v_mother, pg_temp.id(905), 'CS-TEST-3', pg_temp.u(5), v_day - interval '2 days', 'Toux', 'ABANDONED', 'Patiente partie avant la fin', v_day - interval '2 days', pg_temp.u(5));
  insert into public.consultation_diagnoses (organization_id, facility_id, consultation_id, diagnosis_id, free_text, diagnosis_type, position)
  values (v_org, v_fac, pg_temp.id(1), null, 'Anémie à explorer', 'SECONDARY', 2),
         (v_org, v_fac, pg_temp.id(1), (select d.id from public.diagnoses d where d.code = 'B54' and d.organization_id = v_org), null, 'PRIMARY', 1);
  insert into public.prescriptions (id, organization_id, facility_id, patient_id, consultation_id, prescriber_id, prescription_number, prescription_date, status)
  values (pg_temp.id(3), v_org, v_fac, v_mother, pg_temp.id(1), pg_temp.u(5), 'OR-TEST-1', (v_day - interval '40 days')::date, 'SIGNED'),
         (pg_temp.id(4), v_org, v_fac, v_mother, pg_temp.id(2), pg_temp.u(13), null, null, 'DRAFT');
  insert into public.prescription_items (organization_id, facility_id, prescription_id, line_number, medication_id, free_text, dosage, frequency, duration)
  values (v_org, v_fac, pg_temp.id(3), 1, (select m.id from public.medications m where m.code = 'ACT-AL' and m.organization_id = v_org), null, '4 comprimés', '2 fois par jour', '3 jours'),
         (v_org, v_fac, pg_temp.id(3), 2, null, 'Moustiquaire imprégnée', null, null, null);
  insert into public.vital_signs (organization_id, facility_id, patient_id, recorded_by, recorded_at, temperature, heart_rate, systolic_bp, diastolic_bp, status)
  values (v_org, v_fac, v_mother, pg_temp.u(3), v_day - interval '40 days' - interval '10 minutes', 39.2, 98, 150, 95, 'ACTIVE'),
         (v_org, v_fac, v_mother, pg_temp.u(3), v_day - interval '40 days' - interval '20 minutes', 31.2, 98, 150, 95, 'ENTERED_IN_ERROR');

  -- Laboratoire : résultat corrigé (la version 1, critique, ne compte plus), et un examen pas encore validé.
  insert into public.lab_orders (id, organization_id, facility_id, patient_id, order_number, prescriber_id, status, requested_at)
  values (pg_temp.id(10), v_org, v_fac, v_mother, 'LAB-TEST-1', pg_temp.u(5), 'PARTIAL', v_day - interval '39 days');
  insert into public.lab_order_items (id, organization_id, facility_id, lab_order_id, lab_test_id, status, sample_id, version, entered_at, entered_by, validated_at, validated_by, correction_reason)
  values (pg_temp.id(11), v_org, v_fac, pg_temp.id(10), (select t.id from public.lab_tests t where t.code = 'NFS' and t.organization_id = v_org), 'VALIDATED', pg_temp.id(13), 2,
          v_day - interval '39 days', pg_temp.u(14), v_day - interval '39 days' + interval '2 hours', pg_temp.u(14), 'Erreur de saisie'),
         (pg_temp.id(12), v_org, v_fac, pg_temp.id(10), (select t.id from public.lab_tests t where t.code = 'VS' and t.organization_id = v_org), 'COLLECTED', pg_temp.id(13), 1, null, null, null, null, null);
  insert into public.lab_samples (id, organization_id, facility_id, lab_order_id, sample_number, sample_type, collected_at, collected_by)
  values (pg_temp.id(13), v_org, v_fac, pg_temp.id(10), 'PRL-TEST-1', 'BLOOD_EDTA', v_day - interval '39 days', pg_temp.u(14));
  insert into public.lab_results (organization_id, facility_id, lab_order_item_id, parameter_id, version, value_numeric, unit, reference_low, reference_high, flag, entered_by)
  select v_org, v_fac, pg_temp.id(11), q.id, x.version, x.value, q.unit, x.low::numeric, x.high::numeric, x.flag, pg_temp.u(14)
  from (values ('HB', 1, 4.1, 12, 16, 'CRITICAL_LOW'), ('HB', 2, 9.4, 12, 16, 'LOW'), ('GB', 2, 6.2, 4, 10, 'NORMAL'), ('NEUT', 2, 12, null, null, null)) x (code, version, value, low, high, flag)
  join public.lab_test_parameters q on q.code = x.code and q.organization_id = v_org
  join public.lab_tests t on t.id = q.lab_test_id and t.code = 'NFS';

  insert into public.imaging_orders (id, organization_id, facility_id, patient_id, order_number, prescriber_id, clinical_info, status, requested_at, completed_at)
  values (pg_temp.id(20), v_org, v_fac, v_mother, 'IMG-TEST-1', pg_temp.u(5), 'Toux depuis un mois', 'PARTIAL', v_day - interval '38 days', null);
  insert into public.imaging_order_items (id, organization_id, facility_id, imaging_order_id, imaging_exam_id, status, performance_id, version)
  values (pg_temp.id(21), v_org, v_fac, pg_temp.id(20), (select x.id from public.imaging_exams x where x.code = 'THORAX' and x.organization_id = v_org), 'VALIDATED', pg_temp.id(22), 1),
         (pg_temp.id(23), v_org, v_fac, pg_temp.id(20), (select x.id from public.imaging_exams x where x.code = 'ASP' and x.organization_id = v_org), 'REPORTED', pg_temp.id(24), 1);
  insert into public.imaging_performances (id, organization_id, facility_id, imaging_order_item_id, performed_at, performed_by)
  values (pg_temp.id(22), v_org, v_fac, pg_temp.id(21), v_day - interval '38 days', pg_temp.u(19)),
         (pg_temp.id(24), v_org, v_fac, pg_temp.id(23), v_day - interval '38 days', pg_temp.u(19));
  insert into public.imaging_reports (organization_id, facility_id, imaging_order_item_id, performance_id, version, findings, conclusion, written_by, validated_at, validated_by)
  values (v_org, v_fac, pg_temp.id(21), pg_temp.id(22), 1, 'Champs pulmonaires clairs.', 'Pas de foyer pulmonaire.', pg_temp.u(18), v_day - interval '37 days', pg_temp.u(18)),
         (v_org, v_fac, pg_temp.id(23), pg_temp.id(24), 1, 'En cours', 'Brouillon à ne pas montrer', pg_temp.u(18), null, null);

  insert into public.emergency_visits (id, organization_id, facility_id, patient_id, encounter_id, visit_number, status, arrival_mode, reason, arrived_at, registered_by, triage_level, triaged_at,
                                       care_started_at, care_started_by, outcome, outcome_at, outcome_by, admission_id, departed_at, departed_by)
  values (pg_temp.id(30), v_org, v_fac, v_mother, pg_temp.id(902), 'URG-TEST-1', 'CLOSED', 'WALK_IN', 'Fièvre élevée', v_day - interval '10 days', pg_temp.u(2), 2, v_day - interval '10 days',
          v_day - interval '10 days', pg_temp.u(17), 'HOSPITALIZED', v_day - interval '10 days' + interval '1 hour', pg_temp.u(17), pg_temp.id(40), v_day - interval '10 days' + interval '2 hours', pg_temp.u(17));
  insert into public.emergency_cares (organization_id, facility_id, visit_id, care_type, label, dose, status, ordered_by, performed_at, performed_by, recorded_at)
  values (v_org, v_fac, pg_temp.id(30), 'INFUSION', 'Sérum glucosé', '500 ml', 'DONE', pg_temp.u(17), v_day - interval '10 days' + interval '30 minutes', pg_temp.u(16), v_day - interval '10 days' + interval '30 minutes');
  insert into public.admissions (id, organization_id, facility_id, patient_id, admission_number, status, admission_type, service_id, attending_doctor_id, reason, requested_at, requested_by, admitted_at, admitted_by, discharged_at, discharged_by)
  values (pg_temp.id(40), v_org, v_fac, v_mother, 'HOS-TEST-1', 'DISCHARGED', 'URGENT', v_service, pg_temp.u(5), 'Paludisme grave', v_day - interval '10 days', pg_temp.u(17),
          v_day - interval '10 days' + interval '2 hours', pg_temp.u(16), v_day - interval '7 days', pg_temp.u(16));
  insert into public.care_orders (id, organization_id, facility_id, admission_id, care_type, label, product_id, dose, route, schedule_type, interval_minutes, start_at, prescribed_by, status)
  values (pg_temp.id(41), v_org, v_fac, pg_temp.id(40), 'MEDICATION', 'Ceftriaxone', v_product, '1 g', 'intraveineuse', 'INTERVAL', 720, v_day - interval '10 days', pg_temp.u(5), 'ACTIVE'),
         (pg_temp.id(42), v_org, v_fac, pg_temp.id(40), 'OTHER', 'Erreur de patient', null, null, null, 'INTERVAL', 720, v_day - interval '10 days', pg_temp.u(5), 'ACTIVE');
  update public.care_orders set status = 'ENTERED_IN_ERROR', stopped_at = now(), stopped_by = pg_temp.u(5), stop_reason = 'Erreur' where id = pg_temp.id(42);
  insert into public.care_performances (id, organization_id, facility_id, care_order_id, outcome, performed_at, performed_by, not_done_reason)
  values (pg_temp.id(43), v_org, v_fac, pg_temp.id(41), 'DONE', v_day - interval '9 days', pg_temp.u(16), null),
         (pg_temp.id(44), v_org, v_fac, pg_temp.id(41), 'NOT_DONE', v_day - interval '9 days' + interval '12 hours', pg_temp.u(16), 'Patiente absente'),
         (pg_temp.id(45), v_org, v_fac, pg_temp.id(41), 'DONE', v_day - interval '8 days', pg_temp.u(16), null),
         (pg_temp.id(46), v_org, v_fac, pg_temp.id(42), 'DONE', v_day - interval '8 days', pg_temp.u(16), null);
  insert into public.pharmacy_administrations (id, organization_id, facility_id, request_item_id, product_id, batch_id, patient_id, quantity, administered_at, administered_by)
  values (pg_temp.id(50), v_org, v_fac, pg_temp.id(903), v_product, pg_temp.id(904), v_mother, 1, v_day - interval '9 days', pg_temp.u(16)),
         (pg_temp.id(51), v_org, v_fac, pg_temp.id(903), v_product, pg_temp.id(904), v_mother, 2, v_day - interval '40 days' + interval '2 hours', pg_temp.u(16));
  insert into public.care_performance_products (organization_id, facility_id, care_performance_id, pharmacy_administration_id)
  values (v_org, v_fac, pg_temp.id(43), pg_temp.id(50));
  insert into public.discharges (organization_id, facility_id, admission_id, discharge_type, final_diagnosis, summary, doctor_id, signed_at, status, revoked_at, revoked_by, revoke_reason)
  values (v_org, v_fac, pg_temp.id(40), 'HOME', 'Paludisme grave guéri', 'Bonne évolution', pg_temp.u(5), v_day - interval '7 days' - interval '1 hour', 'SIGNED', null, null, null),
         (v_org, v_fac, pg_temp.id(40), 'HOME', 'Sortie trop tôt', 'Annulée', pg_temp.u(5), v_day - interval '8 days', 'REVOKED', v_day - interval '8 days', pg_temp.u(5), 'Fièvre revenue');

  insert into public.surgeries (id, organization_id, facility_id, patient_id, surgery_number, procedure_id, indication, urgency, status, requested_by, requested_at, cancel_reason, cancelled_at, cancelled_by)
  values (pg_temp.id(60), v_org, v_fac, v_mother, 'BLO-TEST-1', (select p.id from public.surgical_procedures p where p.code = 'APPEND' and p.organization_id = v_org), 'Douleur abdominale', 'ELECTIVE', 'CANCELLED',
          pg_temp.u(6), v_day - interval '6 days', 'Douleur disparue', v_day - interval '5 days', pg_temp.u(6));

  insert into public.pregnancies (id, organization_id, facility_id, patient_id, pregnancy_number, referent_id, registered_by, status, end_type, end_reason, ended_at, ended_by)
  values (pg_temp.id(70), v_org, v_fac, v_mother, 'GRO-TEST-1', pg_temp.u(8), pg_temp.u(8), 'DELIVERED', null, null, null, null),
         (pg_temp.id(71), v_org, v_fac, v_mother, 'GRO-TEST-0', pg_temp.u(8), pg_temp.u(8), 'ENDED', 'MISCARRIAGE', 'Fausse couche à 9 semaines', v_day - interval '900 days', pg_temp.u(10));
  insert into public.antenatal_visits (organization_id, facility_id, pregnancy_id, patient_id, visit_number, visited_at, gestational_age_days, systolic_bp, diastolic_bp, author_id)
  values (v_org, v_fac, pg_temp.id(70), v_mother, 1, v_day - interval '400 days', 90, 120, 70, pg_temp.u(8));
  insert into public.deliveries (id, organization_id, facility_id, pregnancy_id, patient_id, delivery_number, status, admitted_at, admitted_by, delivered_at, place_of_birth, gestational_age_weeks, delivery_mode, delivered_by, recorded_at)
  values (pg_temp.id(72), v_org, v_fac, pg_temp.id(70), v_mother, 'ACC-TEST-1', 'DELIVERED', v_day - interval '210 days', pg_temp.u(8), v_day - interval '210 days' + interval '6 hours', 'FACILITY', 39, 'VAGINAL', pg_temp.u(8), v_day - interval '210 days' + interval '7 hours');
  insert into public.newborns (organization_id, facility_id, delivery_id, patient_id, birth_order, born_at, sex, outcome, birth_weight_g, apgar_1, apgar_5)
  values (v_org, v_fac, pg_temp.id(72), v_child, 1, v_day - interval '210 days' + interval '6 hours', 'F', 'LIVE_BIRTH', 3150, 8, 10);

  -- Pendant le séjour ; les lignes saisies par erreur ne comptent pas.
  insert into public.inpatient_visits (organization_id, facility_id, admission_id, visited_at, doctor_id, observations, plan, status, error_reason, error_at)
  values (v_org, v_fac, pg_temp.id(40), v_day - interval '9 days', pg_temp.u(5), 'Fièvre en baisse', 'Continuer', 'RECORDED', null, null),
         (v_org, v_fac, pg_temp.id(40), v_day - interval '9 days', pg_temp.u(5), 'Autre patient', null, 'ENTERED_IN_ERROR', 'Erreur', now());
  insert into public.nursing_notes (organization_id, facility_id, admission_id, noted_at, author_id, content, is_important)
  values (v_org, v_fac, pg_temp.id(40), v_day - interval '9 days', pg_temp.u(16), 'Refuse de manger', true);
  insert into public.consultation_addenda (organization_id, facility_id, consultation_id, author_id, content)
  values (v_org, v_fac, pg_temp.id(1), pg_temp.u(5), 'Diagnostic corrigé : typhoïde');
  -- Admission en salle de naissance notée par erreur, et décès du nouveau-né avant la sortie.
  insert into public.deliveries (organization_id, facility_id, pregnancy_id, patient_id, delivery_number, status, admitted_at, admitted_by, cancel_type, cancel_reason, cancelled_at, cancelled_by)
  values (v_org, v_fac, pg_temp.id(70), v_mother, 'ACC-TEST-0', 'CANCELLED', v_day - interval '220 days', pg_temp.u(8), 'ERROR', 'Mauvaise patiente', v_day - interval '220 days', pg_temp.u(8));
  update public.newborns set discharge_outcome = 'DECEASED', discharge_at = v_day - interval '209 days' where delivery_id = pg_temp.id(72);

  -- Séjour en cours : une dose unique donnée et un traitement terminé ne sont plus « en cours ».
  insert into public.admissions (id, organization_id, facility_id, patient_id, admission_number, status, admission_type, service_id, attending_doctor_id, reason, requested_at, requested_by, admitted_at, admitted_by)
  values (pg_temp.id(80), v_org, v_fac, v_child, 'HOS-TEST-2', 'ADMITTED', 'URGENT', v_service, pg_temp.u(5), 'Fièvre', v_day - interval '3 days', pg_temp.u(5), v_day - interval '3 days', pg_temp.u(16));
  insert into public.care_orders (id, organization_id, facility_id, admission_id, care_type, label, dose, schedule_type, interval_minutes, start_at, end_at, prescribed_by, status)
  values (pg_temp.id(81), v_org, v_fac, pg_temp.id(80), 'MEDICATION', 'Dose unique donnée', '1 g', 'ONCE', null, v_day - interval '3 days', null, pg_temp.u(5), 'ACTIVE'),
         (pg_temp.id(82), v_org, v_fac, pg_temp.id(80), 'MEDICATION', 'Dose unique refusée', '1 g', 'ONCE', null, v_day - interval '2 days', null, pg_temp.u(5), 'ACTIVE'),
         (pg_temp.id(83), v_org, v_fac, pg_temp.id(80), 'MEDICATION', 'Terminé hier', '1 g', 'INTERVAL', 480, v_day - interval '3 days', now() - interval '1 day', pg_temp.u(5), 'ACTIVE'),
         (pg_temp.id(84), v_org, v_fac, pg_temp.id(80), 'MEDICATION', 'Encore trois jours', '1 g', 'INTERVAL', 480, v_day - interval '1 day', now() + interval '3 days', pg_temp.u(5), 'ACTIVE');
  insert into public.care_performances (organization_id, facility_id, care_order_id, outcome, performed_at, performed_by, not_done_reason)
  values (v_org, v_fac, pg_temp.id(81), 'DONE', v_day - interval '3 days', pg_temp.u(16), null),
         (v_org, v_fac, pg_temp.id(82), 'NOT_DONE', v_day - interval '2 days', pg_temp.u(16), 'Refus');
end;
$$;
set local session_replication_role = origin;

create function pg_temp.pid(p_name text) returns uuid language sql stable security definer as $$
  select id from public.patients where last_name = p_name
$$;
create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p_n), 'role', 'authenticated')::text, true);
$$;

do $$
begin
  execute (select string_agg(format('grant execute on function %s to authenticated', p.oid::regprocedure), ';')
           from pg_proc p where p.pronamespace = pg_my_temp_schema());
end;
$$;

set local role authenticated;
select pg_temp.login(5);
create temp table export on commit drop as select public.patient_export_data(pg_temp.pid('ADJOVI')) as d;

select is((select d #>> '{author,id}' from export)::uuid, pg_temp.u(5), 'l''export dit qui l''a fait');
select is((select jsonb_agg(c ->> 'number' order by c ->> 'number') from export, jsonb_array_elements(d -> 'consultations') c),
          '["CS-TEST-1", "CS-TEST-3"]'::jsonb, 'consultations signées et abandonnées, sans le brouillon');
select is((select (d ->> 'unsigned_consultations')::int from export), 1, 'le brouillon est compté, pour que le lecteur le sache');
select is((select c #>> '{addenda,0,content}' from export, jsonb_array_elements(d -> 'consultations') c where c ->> 'number' = 'CS-TEST-1'),
          'Diagnostic corrigé : typhoïde', 'un avenant part avec la consultation');
select is((select c #>> '{diagnoses,0,code}' from export, jsonb_array_elements(d -> 'consultations') c where c ->> 'number' = 'CS-TEST-1'),
          'B54', 'le diagnostic garde son code');
select is((select jsonb_array_length(d -> 'prescriptions') from export), 1, 'ordonnances signées');
select is((select jsonb_array_length(d #> '{lab}') from export), 1, 'seul l''examen validé sort, pas celui en attente');
select is((select jsonb_array_length(d #> '{lab,0,results}') from export), 3, 'valeurs normales comprises, sans l''ancienne version');
select ok((select d #> '{lab,0,results}' @> '[{"name": "Hémoglobine", "loinc_code": "718-7", "value_numeric": 9.4}]' from export), 'chaque valeur garde son code LOINC');
select is((select jsonb_array_length(d -> 'imaging') from export), 1, 'comptes rendus de radiologie validés');
select is((select d #>> '{stays,0,discharge,final_diagnosis}' from export), 'Paludisme grave guéri', 'compte rendu de sortie signé');
select is((select jsonb_array_length(d -> 'surgeries') from export), 0, 'une intervention annulée n''est pas une intervention faite');

-- Les traitements du séjour en cours, et ce que l'auteur peut lire
create temp table child on commit drop as select public.patient_export_data(pg_temp.pid('TOSSOU')) as d;
select is((select jsonb_agg(c ->> 'label' order by c ->> 'label') from child, jsonb_array_elements(d -> 'active_cares') c),
          '["Dose unique refusée", "Encore trois jours"]'::jsonb, 'ni la dose unique donnée, ni le traitement terminé');
select ok((select bool_or(c ->> 'end_at' is not null) from child, jsonb_array_elements(d -> 'active_cares') c), 'la date de fin prévue part avec le traitement');
select is((select d #>> '{access,consultation.view}' from export), 'ALL', 'ce que l''auteur peut lire est dit');
select is((select d -> 'access' ? 'pharmacy.dispense' from export), app.has_permission('pharmacy.dispense'), 'un droit absent n''est pas annoncé');

-- La trace
select lives_ok($$select public.record_patient_export(pg_temp.pid('ADJOVI'), 'PDF', 'PATIENT_REQUEST')$$, 'remis au patient : pas de destinataire à écrire');
select lives_ok($$select public.record_patient_export(pg_temp.pid('ADJOVI'), 'FHIR', 'TRANSFER', ' CNHU ')$$, 'transfert');
select results_eq($$select format::text, recipient::text, exported_by from public.patient_record_exports order by format$$,
                  $$values ('FHIR', 'CNHU', pg_temp.u(5)), ('PDF', null, pg_temp.u(5))$$, 'qui, quoi, pour qui');
select throws_ok($$select public.record_patient_export(pg_temp.pid('ADJOVI'), 'PDF', 'TRANSFER', ' ')$$, '22023', 'Écrivez à qui le dossier est destiné.');
select throws_ok($$select public.record_patient_export(pg_temp.pid('ADJOVI'), 'WORD', 'TRANSFER', 'CNHU')$$, '22023', 'Choisissez le format.');
select throws_ok($$select public.record_patient_export(pg_temp.pid('ADJOVI'), 'PDF', null, 'CNHU')$$, '22023', 'Choisissez le motif.');
select throws_ok($$select public.record_patient_export(pg_temp.id(999), 'PDF', 'PATIENT_REQUEST')$$, 'P0002', 'Ce patient est introuvable.');

-- Les autres profils
select pg_temp.login(16);
select throws_ok($$select public.patient_export_data(pg_temp.pid('ADJOVI'))$$, '42501', 'Vous n''avez pas le droit d''exporter le dossier médical.', 'l''infirmier n''exporte pas');
select throws_ok($$select public.record_patient_export(pg_temp.pid('ADJOVI'), 'PDF', 'PATIENT_REQUEST')$$, '42501', 'Vous n''avez pas le droit d''exporter le dossier médical.');
select pg_temp.login(2);
select is_empty($$select 1 from public.patient_record_exports$$, 'l''accueil ne voit pas les exports');

reset role;
select throws_ok($$update public.patient_record_exports set recipient = 'autre'$$, '22023', 'La trace d''un export ne se modifie pas et ne s''efface pas.');
select throws_ok($$delete from public.patient_record_exports$$, '22023', 'La trace d''un export ne se modifie pas et ne s''efface pas.');

select * from finish();
rollback;
