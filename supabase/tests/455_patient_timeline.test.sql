-- Chronologie du patient : un événement de chaque sorte, bon ordre, erreurs de saisie écartées, droits par profil.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(41);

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

  insert into public.pregnancies (id, organization_id, facility_id, patient_id, pregnancy_number, referent_id, registered_by, status, end_type, end_reason, ended_at, ended_by, created_at, risk_level, risk_factors)
  values (pg_temp.id(70), v_org, v_fac, v_mother, 'GRO-TEST-1', pg_temp.u(8), pg_temp.u(8), 'DELIVERED', null, null, null, null, v_day - interval '400 days', 'LOW', null),
         (pg_temp.id(71), v_org, v_fac, v_mother, 'GRO-TEST-0', pg_temp.u(8), pg_temp.u(8), 'ENDED', 'MISCARRIAGE', 'Fausse couche à 9 semaines', v_day - interval '900 days', pg_temp.u(10), v_day - interval '910 days', 'LOW', null);
  -- Grossesse en cours, sans aucune visite prénatale (autre patiente).
  insert into public.pregnancies (organization_id, facility_id, patient_id, pregnancy_number, referent_id, registered_by, status, risk_level, risk_factors)
  values (v_org, v_fac, v_child, 'GRO-TEST-2', pg_temp.u(8), pg_temp.u(8), 'ONGOING', 'HIGH', 'Pré-éclampsie antérieure');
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
  values (v_org, v_fac, pg_temp.id(40), v_day - interval '9 days', pg_temp.u(16), 'Refuse de manger', true),
         (v_org, v_fac, pg_temp.id(40), v_day - interval '9 days', pg_temp.u(16), 'Famille prévenue', false);
  insert into public.consultation_addenda (organization_id, facility_id, consultation_id, author_id, content)
  values (v_org, v_fac, pg_temp.id(1), pg_temp.u(5), 'Diagnostic corrigé : typhoïde');
  -- Admission en salle de naissance notée par erreur, et décès du nouveau-né avant la sortie.
  insert into public.deliveries (organization_id, facility_id, pregnancy_id, patient_id, delivery_number, status, admitted_at, admitted_by, cancel_type, cancel_reason, cancelled_at, cancelled_by)
  values (v_org, v_fac, pg_temp.id(70), v_mother, 'ACC-TEST-0', 'CANCELLED', v_day - interval '220 days', pg_temp.u(8), 'ERROR', 'Mauvaise patiente', v_day - interval '220 days', pg_temp.u(8));
  update public.newborns set discharge_outcome = 'DECEASED', discharge_at = v_day - interval '209 days' where delivery_id = pg_temp.id(72);
end;
$$;
set local session_replication_role = origin;

create function pg_temp.login(p_n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p_n), 'role', 'authenticated')::text, true)
$$;
create function pg_temp.pid(p_last_name text) returns uuid language sql security definer as $$
  select id from public.patients where last_name = p_last_name
$$;
create function pg_temp.kinds(p_kinds text[] default null) returns text[] language sql as $$
  select array_agg(distinct t.kind order by t.kind) from public.patient_timeline(pg_temp.pid('ADJOVI'), p_kinds) t
$$;
create function pg_temp.event(p_kind text, p_number text default null) returns jsonb language sql as $$
  select to_jsonb(t) from public.patient_timeline(pg_temp.pid('ADJOVI'), array[p_kind]) t
  where p_number is null or t.ref_number = p_number order by t.occurred_at desc limit 1
$$;
do $$
begin
  execute (select string_agg(format('grant execute on function %s to authenticated', p.oid::regprocedure), ';')
           from pg_proc p where p.pronamespace = pg_my_temp_schema());
end;
$$;

select ok(not (select p.prosecdef from pg_proc p where p.oid = 'public.patient_timeline(uuid, text[], integer, timestamptz)'::regprocedure),
          'la chronologie suit les règles d''accès des tables (security invoker)');
select ok(not has_function_privilege('anon', 'public.patient_timeline(uuid, text[], integer, timestamptz)', 'execute'), 'fermée sans connexion');

set local role authenticated;

-- Médecin : tout, dans l'ordre -------------------------------------------------------------------
select pg_temp.login(5);
select is(pg_temp.kinds(),
          array['ADMISSION', 'ANTENATAL', 'CARE', 'CONSULTATION', 'DELIVERY', 'DISCHARGE', 'EMERGENCY', 'IMAGING', 'LAB', 'MEDICATION',
                'NURSING_NOTE', 'PREGNANCY', 'PREGNANCY_END', 'PRESCRIPTION', 'SURGERY', 'VITALS', 'WARD_VISIT'], 'le médecin voit toutes les sortes d''événements');
select is((select count(*)::int from public.patient_timeline(pg_temp.pid('ADJOVI'))), 23, 'vingt-trois événements');
select ok((select bool_and(x.ok) from (select t.occurred_at <= lag(t.occurred_at) over () or lag(t.occurred_at) over () is null as ok
           from public.patient_timeline(pg_temp.pid('ADJOVI')) t) x), 'du plus récent au plus ancien');
select is((select count(*)::int from public.patient_timeline(pg_temp.pid('ADJOVI'), null, 3)), 3, 'nombre d''événements limité à la demande');
select is(pg_temp.kinds(array['LAB', 'IMAGING']), array['IMAGING', 'LAB'], 'filtre par sorte');
select is((select count(*)::int from public.patient_timeline(pg_temp.pid('DOSSOU'))), 0, 'rien d''un autre patient');

select is(pg_temp.event('CONSULTATION', 'CS-TEST-1') #>> '{details,diagnoses,0,label}', 'Paludisme, sans précision', 'diagnostic principal d''abord');
select is(pg_temp.event('CONSULTATION', 'CS-TEST-1') #>> '{details,diagnoses,1,label}', 'Anémie à explorer', 'puis les diagnostics associés, même en texte libre');
select is(pg_temp.event('CONSULTATION', 'CS-TEST-2') ->> 'status', 'DRAFT', 'une consultation non signée garde son état');
select is(pg_temp.event('CONSULTATION', 'CS-TEST-3') #>> '{details,abandon_reason}', 'Patiente partie avant la fin', 'une consultation abandonnée garde son motif');
select is((select count(*)::int from public.patient_timeline(pg_temp.pid('ADJOVI'), array['PRESCRIPTION'])), 1, 'une ordonnance en brouillon n''y est pas');
select is(jsonb_array_length(pg_temp.event('PRESCRIPTION') #> '{details,items}'), 2, 'les lignes de l''ordonnance');
select is((select count(*)::int from public.patient_timeline(pg_temp.pid('ADJOVI'), array['VITALS'])), 1, 'des constantes saisies par erreur n''y sont pas');

select is(pg_temp.event('LAB') #> '{details,results}' -> 0 ->> 'flag', 'LOW', 'résultat corrigé : la version en vigueur');
select is(jsonb_array_length(pg_temp.event('LAB') #> '{details,results}'), 2, 'ni l''ancienne version, ni les valeurs normales');
select ok(pg_temp.event('LAB') #> '{details,results}' @> '[{"name": "Neutrophiles", "flag": null}]', 'une valeur sans norme est rendue, à part : elle n''est pas « normale »');
select is(pg_temp.event('IMAGING') #>> '{details,exams,0,conclusion}', 'Pas de foyer pulmonaire.', 'conclusion validée');
select is(pg_temp.event('IMAGING') #>> '{details,exams,1,conclusion}', null, 'un compte rendu en brouillon ne se lit pas');

select is((select count(*)::int from public.patient_timeline(pg_temp.pid('ADJOVI'), array['CARE']) t where t.status = 'HOSPITALIZATION'), 2,
          'soins du séjour : une ligne par jour, sans le soin saisi par erreur');
select ok((select t.details -> 'items' -> 0 @> '{"done": 1, "not_done": 1}' from public.patient_timeline(pg_temp.pid('ADJOVI'), array['CARE']) t
           where t.status = 'HOSPITALIZATION' order by t.occurred_at limit 1), 'faits et non faits comptés');
select is((select count(*)::int from public.patient_timeline(pg_temp.pid('ADJOVI'), array['MEDICATION'])), 1,
          'un produit déjà compté dans un soin n''est pas répété');
select is(pg_temp.event('DISCHARGE') #>> '{details,final_diagnosis}', 'Paludisme grave guéri', 'une sortie annulée n''y est pas');
select is(pg_temp.event('SURGERY') ->> 'status', 'CANCELLED', 'une intervention annulée y reste, avec son état');
select is((select t.details ->> 'weight_g' from public.patient_timeline(pg_temp.pid('TOSSOU')) t where t.kind = 'BIRTH'), '3150',
          'l''enfant né ici a sa naissance dans son dossier');

select is(pg_temp.event('CONSULTATION', 'CS-TEST-1') #>> '{details,addenda,0,content}', 'Diagnostic corrigé : typhoïde', 'un avenant se lit avec la consultation');
select is((select count(*)::int from public.patient_timeline(pg_temp.pid('ADJOVI'), array['WARD_VISIT'])), 1, 'visites du séjour, sans celle saisie par erreur');
select is((select count(*)::int from public.patient_timeline(pg_temp.pid('ADJOVI'), array['DELIVERY'])), 1, 'une admission en salle de naissance saisie par erreur n''y est pas');
select is(pg_temp.event('DELIVERY') #>> '{details,newborns,0,discharge_outcome}', 'DECEASED', 'le décès du nouveau-né se lit dans le dossier de la mère');
select is((select t.details ->> 'discharge_outcome' from public.patient_timeline(pg_temp.pid('TOSSOU')) t where t.kind = 'BIRTH'), 'DECEASED', 'et dans le sien');
select ok((select count(*) = 2 from public.patient_timeline(pg_temp.pid('ADJOVI'), null, 200, date_trunc('day', now()) - interval '500 days')), 'page suivante : seulement ce qui est plus ancien');

select is((select t.details ->> 'risk_factors' from public.patient_timeline(pg_temp.pid('TOSSOU'), array['PREGNANCY']) t where t.status = 'ONGOING'),
          'Pré-éclampsie antérieure', 'une grossesse en cours est dite, même sans visite prénatale');
select is((select count(*)::int from public.patient_timeline(pg_temp.pid('ADJOVI'), array['NURSING_NOTE'])), 2, 'deux transmissions de la même minute');
select is((select count(*)::int from public.patient_timeline(pg_temp.pid('ADJOVI'), array['PREGNANCY'])), 2, 'grossesses déclarées');
select is((select t.details #>> '{items,0,remarks,0,not_done_reason}' from public.patient_timeline(pg_temp.pid('ADJOVI'), array['CARE']) t
           where t.details #>> '{items,0,not_done}' = '1'), 'Patiente absente', 'la raison d''un soin non fait est rendue');

-- Chaque profil ne voit que ce que ses droits ouvrent ----------------------------------------------
select pg_temp.login(16);
select is(pg_temp.kinds(array['LAB', 'IMAGING', 'SURGERY', 'DELIVERY', 'CONSULTATION', 'CARE']), array['CARE', 'CONSULTATION'],
          'l''infirmier ne lit ni les examens, ni le bloc, ni la maternité');
select pg_temp.login(18);
select is(pg_temp.kinds(), array['IMAGING'], 'le radiologue ne lit que la radiologie');
select pg_temp.login(15);
select is(pg_temp.kinds(), array['MEDICATION'], 'le pharmacien ne lit que les produits administrés');
select pg_temp.login(2);
select is(pg_temp.kinds(), null, 'l''accueil n''y lit rien');
select set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
select is(pg_temp.kinds(), null, 'un compte inconnu n''y lit rien');

select * from finish();
rollback;
