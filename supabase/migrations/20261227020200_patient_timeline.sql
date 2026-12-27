-- =============================================================================
-- Dossier du patient (2/3) : chronologie complète — observation B8 de Richo du 26/12/2026.
-- Une seule fonction rassemble tous les événements médicaux du patient, du plus récent au plus
-- ancien. Elle est SECURITY INVOKER : ce sont les règles d'accès de chaque table qui décident de ce
-- que voit la personne connectée (un infirmier n'y trouve pas les examens de laboratoire, par
-- exemple). Elle n'ouvre donc aucun accès nouveau, et ne copie rien : la chronologie est toujours à jour.
-- L'export du dossier (3/3) s'appuiera sur les mêmes données.
-- Ce qui est noté « saisi par erreur » ou une sortie annulée n'y figure pas ; une demande ou une
-- intervention annulée y reste, avec son état. Un document complété par un avenant montre l'avenant.
-- =============================================================================

create or replace function public.patient_timeline(p_patient_id uuid, p_kinds text[] default null, p_limit integer default 200,
                                                   p_before timestamptz default null)
returns table (occurred_at timestamptz, kind text, ref_id uuid, ref_number text, status text, author_name text, details jsonb)
language sql
stable
security invoker
set search_path = ''
as $$
  select e.occurred_at, e.kind, e.ref_id, e.ref_number::text, e.status::text, author.display_name::text, e.details
  from (
    -- Consultations, avec leurs diagnostics et, si elle a été abandonnée, le motif.
    select c.consultation_date as occurred_at, 'CONSULTATION' as kind, c.id as ref_id, c.consultation_number as ref_number,
           c.status as status, c.doctor_id as author_id,
           jsonb_build_object(
             'reason', c.reason, 'follow_up_date', c.follow_up_date, 'abandon_reason', c.abandon_reason,
             'addenda', (select jsonb_agg(jsonb_build_object('at', x.created_at, 'content', x.content) order by x.created_at)
                         from public.consultation_addenda x where x.consultation_id = c.id),
             'diagnoses', coalesce((
               select jsonb_agg(jsonb_build_object('label', coalesce(d.name, cd.free_text), 'code', d.code, 'type', cd.diagnosis_type)
                                order by cd.diagnosis_type, cd.position)
               from public.consultation_diagnoses cd left join public.diagnoses d on d.id = cd.diagnosis_id
               where cd.consultation_id = c.id), '[]'::jsonb)) as details
    from public.consultations c
    where c.patient_id = p_patient_id and (p_kinds is null or 'CONSULTATION' = any (p_kinds))

    union all
    -- Ordonnances signées (un brouillon n'est pas un document).
    select coalesce(c.signed_at, c.consultation_date), 'PRESCRIPTION', p.id, p.prescription_number, p.status, p.prescriber_id,
           jsonb_build_object(
             'consultation_id', p.consultation_id, 'instructions', p.instructions,
             'items', coalesce((
               select jsonb_agg(jsonb_build_object(
                 'label', coalesce(m.name, i.free_text), 'dosage', i.dosage,
                 'frequency', i.frequency, 'route', i.route, 'duration', i.duration, 'quantity', i.quantity,
                 'instructions', i.instructions) order by i.line_number)
               from public.prescription_items i left join public.medications m on m.id = i.medication_id
               where i.prescription_id = p.id), '[]'::jsonb))
    from public.prescriptions p
    join public.consultations c on c.id = p.consultation_id
    where p.patient_id = p_patient_id and p.status = 'SIGNED' and (p_kinds is null or 'PRESCRIPTION' = any (p_kinds))

    union all
    select v.recorded_at, 'VITALS', v.id, null, v.status, v.recorded_by,
           jsonb_build_object(
             'temperature', v.temperature, 'heart_rate', v.heart_rate, 'respiratory_rate', v.respiratory_rate,
             'systolic_bp', v.systolic_bp, 'diastolic_bp', v.diastolic_bp, 'oxygen_saturation', v.oxygen_saturation,
             'weight', v.weight, 'height', v.height, 'notes', v.notes)
    from public.vital_signs v
    where v.patient_id = p_patient_id and v.status = 'ACTIVE' and (p_kinds is null or 'VITALS' = any (p_kinds))

    union all
    -- Laboratoire : les examens et, parmi les résultats validés en vigueur, ceux qui ne sont pas
    -- dans les normes : hors des normes, ou sans norme pour ce patient (flag vide). Ne jamais confondre les deux.
    select o.requested_at, 'LAB', o.id, o.order_number, o.status, o.prescriber_id,
           jsonb_build_object(
             'external_prescriber', o.external_prescriber, 'clinical_info', o.clinical_info, 'cancel_reason', o.cancel_reason,
             'tests', coalesce((
               select jsonb_agg(jsonb_build_object('name', t.name, 'status', i.status, 'validated_at', i.validated_at,
                                                   'version', i.version, 'correction_reason', i.correction_reason)
                                order by t.display_order, t.name)
               from public.lab_order_items i join public.lab_tests t on t.id = i.lab_test_id
               where i.lab_order_id = o.id), '[]'::jsonb),
             'results', coalesce((
               select jsonb_agg(jsonb_build_object('name', q.name, 'value_numeric', r.value_numeric, 'value_text', r.value_text,
                                                   'unit', r.unit, 'flag', r.flag)
                                order by t.display_order, t.name, q.display_order)
               from public.lab_order_items i
               join public.lab_tests t on t.id = i.lab_test_id
               join public.lab_results r on r.lab_order_item_id = i.id and r.version = i.version
               join public.lab_test_parameters q on q.id = r.parameter_id
               where i.lab_order_id = o.id and i.status = 'VALIDATED' and r.flag is distinct from 'NORMAL'), '[]'::jsonb))
    from public.lab_orders o
    where o.patient_id = p_patient_id and (p_kinds is null or 'LAB' = any (p_kinds))

    union all
    -- Radiologie : la conclusion du compte rendu validé en vigueur.
    select o.requested_at, 'IMAGING', o.id, o.order_number, o.status, o.prescriber_id,
           jsonb_build_object(
             'external_prescriber', o.external_prescriber, 'clinical_info', o.clinical_info, 'cancel_reason', o.cancel_reason,
             'exams', coalesce((
               select jsonb_agg(jsonb_build_object(
                 'name', x.name, 'side', i.side, 'status', i.status, 'version', i.version, 'validated_at', r.validated_at,
                 'conclusion', r.conclusion, 'critical', coalesce(r.is_critical, false),
                 'files', (select count(*) from public.imaging_files f
                           where f.performance_id = i.performance_id and f.status = 'ACTIVE' and i.status = 'VALIDATED'))
                 order by x.display_order, x.name)
               from public.imaging_order_items i
               join public.imaging_exams x on x.id = i.imaging_exam_id
               left join public.imaging_reports r
                 on r.imaging_order_item_id = i.id and r.version = i.version and i.status = 'VALIDATED' and r.validated_at is not null
               where i.imaging_order_id = o.id), '[]'::jsonb))
    from public.imaging_orders o
    where o.patient_id = p_patient_id and (p_kinds is null or 'IMAGING' = any (p_kinds))

    union all
    select coalesce(a.admitted_at, a.requested_at), 'ADMISSION', a.id, a.admission_number, a.status, a.attending_doctor_id,
           jsonb_build_object('service', s.name, 'reason', a.reason, 'admitted_at', a.admitted_at, 'discharged_at', a.discharged_at,
                              'cancel_reason', a.cancel_reason, 'notes', a.notes)
    from public.admissions a
    left join public.services s on s.id = a.service_id
    where a.patient_id = p_patient_id and (p_kinds is null or 'ADMISSION' = any (p_kinds))

    union all
    select coalesce(a.discharged_at, d.died_at, d.signed_at), 'DISCHARGE', a.id, a.admission_number, d.discharge_type, d.doctor_id,
           jsonb_build_object('final_diagnosis', d.final_diagnosis, 'destination', d.destination, 'signed_at', d.signed_at,
                              'died_at', d.died_at, 'departed', a.discharged_at is not null,
                              'addenda', (select jsonb_agg(jsonb_build_object('at', x.created_at, 'content', x.content) order by x.created_at)
                         from public.discharge_addenda x where x.discharge_id = d.id))
    from public.discharges d
    join public.admissions a on a.id = d.admission_id
    where a.patient_id = p_patient_id and d.status = 'SIGNED' and (p_kinds is null or 'DISCHARGE' = any (p_kinds))

    union all
    select coalesce(s.patient_in_room_at, s.planned_start_at, s.requested_at), 'SURGERY', s.id, s.surgery_number, s.status,
           coalesce(s.surgeon_id, s.requested_by),
           jsonb_build_object(
             'procedure', p.name, 'indication', s.indication, 'started_at', s.patient_in_room_at, 'planned_at', s.planned_start_at,
             'destination', s.outcome_destination, 'aborted_reason', s.aborted_reason, 'cancel_reason', s.cancel_reason,
             'report_signed', r.id is not null, 'procedure_performed', r.procedure_performed, 'complications', r.complications,
             'addenda', (select jsonb_agg(jsonb_build_object('at', x.created_at, 'content', x.content) order by x.created_at)
                         from public.surgery_addenda x where x.surgery_id = s.id and x.document = 'OPERATIVE_REPORT'))
    from public.surgeries s
    join public.surgical_procedures p on p.id = s.procedure_id
    left join public.operative_reports r on r.surgery_id = s.id and r.status = 'SIGNED'
    where s.patient_id = p_patient_id and (p_kinds is null or 'SURGERY' = any (p_kinds))

    union all
    select v.arrived_at, 'EMERGENCY', v.id, v.visit_number, v.status, coalesce(v.care_started_by, v.registered_by),
           jsonb_build_object('reason', v.reason, 'triage_level', v.triage_level, 'outcome', v.outcome, 'outcome_at', v.outcome_at,
                              'outcome_notes', v.outcome_notes, 'destination', v.destination, 'cancel_reason', v.cancel_reason,
                              -- Ce que le dernier tri a constaté.
                              'triage', (select jsonb_build_object('consciousness', t.consciousness, 'pain_score', t.pain_score, 'notes', t.notes)
                                         from public.emergency_triages t where t.visit_id = v.id order by t.triaged_at desc limit 1),
                              'pending_cares', case when v.status in ('WAITING', 'IN_CARE', 'ORIENTED') then (
                                select jsonb_agg(jsonb_build_object('label', ec.label, 'dose', ec.dose, 'route', ec.route,
                                                                    'instructions', ec.instructions) order by ec.ordered_at)
                                from public.emergency_cares ec where ec.visit_id = v.id and ec.status = 'ORDERED') end)
    from public.emergency_visits v
    where v.patient_id = p_patient_id and (p_kinds is null or 'EMERGENCY' = any (p_kinds))

    union all
    select v.visited_at, 'ANTENATAL', v.pregnancy_id, g.pregnancy_number, null, v.author_id,
           jsonb_build_object('visit_number', v.visit_number, 'gestational_age_days', v.gestational_age_days, 'weight', v.weight_kg,
                              'systolic_bp', v.systolic_bp, 'diastolic_bp', v.diastolic_bp, 'fetal_heart_rate', v.fetal_heart_rate,
                              'fundal_height_cm', v.fundal_height_cm, 'fetal_presentation', v.fetal_presentation,
                              'fetal_movements', v.fetal_movements, 'edema', v.edema, 'urine_protein', v.urine_protein,
                              'notes', v.notes, 'next_visit_date', v.next_visit_date,
                              'addenda', (select jsonb_agg(jsonb_build_object('at', x.created_at, 'content', x.content) order by x.created_at)
                         from public.maternity_addenda x where x.document = 'ANTENATAL_VISIT' and x.document_id = v.id))
    from public.antenatal_visits v
    join public.pregnancies g on g.id = v.pregnancy_id
    where v.patient_id = p_patient_id and (p_kinds is null or 'ANTENATAL' = any (p_kinds))

    union all
    -- Grossesse suivie ici : une grossesse en cours change ce qu'on peut prescrire, même sans visite prénatale.
    select g.created_at, 'PREGNANCY', g.id, g.pregnancy_number, g.status, g.registered_by,
           jsonb_build_object('lmp_date', g.lmp_date, 'expected_due_date', g.expected_due_date, 'due_date_is_estimated', g.due_date_is_estimated,
                              'gravida', g.gravida, 'parity', g.parity, 'risk_level', g.risk_level, 'risk_factors', g.risk_factors,
                              'notes', g.notes)
    from public.pregnancies g
    where g.patient_id = p_patient_id and g.status <> 'CANCELLED' and (p_kinds is null or 'PREGNANCY' = any (p_kinds))

    union all
    -- Grossesse terminée sans accouchement (fausse couche, grossesse extra-utérine…).
    select g.ended_at, 'PREGNANCY_END', g.id, g.pregnancy_number, coalesce(g.end_type, g.status), g.ended_by,
           jsonb_build_object('reason', g.end_reason)
    from public.pregnancies g
    where g.patient_id = p_patient_id and g.status in ('ENDED', 'TRANSFERRED') and (p_kinds is null or 'PREGNANCY_END' = any (p_kinds))

    union all
    select coalesce(d.delivered_at, d.admitted_at), 'DELIVERY', d.id, d.delivery_number, d.status, coalesce(d.delivered_by, d.admitted_by),
           jsonb_build_object(
             'mode', d.delivery_mode, 'gestational_age_weeks', d.gestational_age_weeks, 'complications', d.complications,
             'blood_loss_ml', d.blood_loss_ml, 'perineum', d.perineum, 'placenta_complete', d.placenta_complete, 'notes', d.delivery_notes,
             'cancel_type', d.cancel_type, 'cancel_reason', d.cancel_reason,
             'destination', d.discharge_destination, 'discharged_at', d.discharged_at,
             'addenda', (select jsonb_agg(jsonb_build_object('at', x.created_at, 'content', x.content) order by x.created_at)
                         from public.maternity_addenda x where x.document = 'DELIVERY' and x.document_id = d.id),
             'newborns', coalesce((
               select jsonb_agg(jsonb_build_object('sex', n.sex, 'outcome', n.outcome, 'weight_g', n.birth_weight_g,
                                                   'discharge_outcome', n.discharge_outcome, 'discharge_at', n.discharge_at)
                                order by n.birth_order)
               from public.newborns n where n.delivery_id = d.id), '[]'::jsonb))
    from public.deliveries d
    where d.patient_id = p_patient_id and d.cancel_type is distinct from 'ERROR' and (p_kinds is null or 'DELIVERY' = any (p_kinds))

    union all
    -- Dossier d'un enfant né ici : sa propre naissance.
    select n.born_at, 'BIRTH', n.delivery_id, d.delivery_number, n.outcome, d.delivered_by,
           jsonb_build_object('mode', d.delivery_mode, 'gestational_age_weeks', d.gestational_age_weeks, 'weight_g', n.birth_weight_g,
                              'apgar_1', n.apgar_1, 'apgar_5', n.apgar_5, 'apgar_10', n.apgar_10, 'resuscitation', n.resuscitation, 'notes', n.notes,
                              'discharge_outcome', n.discharge_outcome, 'discharge_at', n.discharge_at,
                              'addenda', (select jsonb_agg(jsonb_build_object('at', x.created_at, 'content', x.content) order by x.created_at)
                         from public.maternity_addenda x where x.document = 'NEWBORN' and x.document_id = n.id))
    from public.newborns n
    join public.deliveries d on d.id = n.delivery_id
    where n.patient_id = p_patient_id and (p_kinds is null or 'BIRTH' = any (p_kinds))

    union all
    -- Pendant le séjour : visites du médecin et transmissions infirmières.
    select w.visited_at, 'WARD_VISIT', a.id, a.admission_number, null, w.doctor_id,
           jsonb_build_object('observations', w.observations, 'plan', w.plan)
    from public.inpatient_visits w
    join public.admissions a on a.id = w.admission_id
    where a.patient_id = p_patient_id and w.status = 'RECORDED' and (p_kinds is null or 'WARD_VISIT' = any (p_kinds))

    union all
    select n.noted_at, 'NURSING_NOTE', a.id, a.admission_number, null, n.author_id,
           jsonb_build_object('topic', n.topic, 'content', n.content, 'important', n.is_important)
    from public.nursing_notes n
    join public.admissions a on a.id = n.admission_id
    where a.patient_id = p_patient_id and n.status = 'RECORDED' and (p_kinds is null or 'NURSING_NOTE' = any (p_kinds))

    union all
    -- Soins d'hospitalisation : une ligne par séjour et par jour, sinon la chronologie serait illisible.
    select max(x.last_at), 'CARE', x.admission_id, x.admission_number, 'HOSPITALIZATION', null::uuid,
           jsonb_build_object('items', jsonb_agg(jsonb_build_object('label', x.label, 'dose', x.dose, 'done', x.done, 'not_done', x.not_done,
                                                                    'remarks', x.remarks)
                                                 order by x.label))
    from (
      select a.id as admission_id, a.admission_number, (cp.performed_at at time zone 'Africa/Porto-Novo')::date as care_day,
             co.label, co.dose, max(cp.performed_at) as last_at,
             count(*) filter (where cp.outcome = 'DONE') as done, count(*) filter (where cp.outcome = 'NOT_DONE') as not_done,
             jsonb_agg(jsonb_build_object('at', cp.performed_at, 'result', cp.result, 'not_done_reason', cp.not_done_reason, 'note', cp.note)
                       order by cp.performed_at) filter (where num_nonnulls(cp.result, cp.not_done_reason, cp.note) > 0) as remarks
      from public.admissions a
      join public.care_orders co on co.admission_id = a.id and co.status <> 'ENTERED_IN_ERROR'
      join public.care_performances cp on cp.care_order_id = co.id and cp.status = 'RECORDED'
      where a.patient_id = p_patient_id and (p_kinds is null or 'CARE' = any (p_kinds))
      group by a.id, a.admission_number, care_day, co.label, co.dose
    ) x
    group by x.admission_id, x.admission_number, x.care_day

    union all
    -- Soins faits aux urgences : une ligne par passage et par jour.
    select max(x.last_at), 'CARE', x.visit_id, x.visit_number, 'EMERGENCY', null::uuid,
           jsonb_build_object('items', jsonb_agg(jsonb_build_object('label', x.label, 'dose', x.dose, 'done', x.done, 'not_done', x.not_done,
                                                                    'remarks', x.remarks)
                                                 order by x.label))
    from (
      select v.id as visit_id, v.visit_number, (ec.performed_at at time zone 'Africa/Porto-Novo')::date as care_day,
             ec.label, coalesce(ec.dose_given, ec.dose) as dose, max(ec.performed_at) as last_at,
             count(*) filter (where ec.status = 'DONE') as done, count(*) filter (where ec.status = 'NOT_DONE') as not_done,
             jsonb_agg(jsonb_build_object('at', ec.performed_at, 'result', ec.result, 'not_done_reason', ec.not_done_reason, 'note', ec.note)
                       order by ec.performed_at) filter (where num_nonnulls(ec.result, ec.not_done_reason, ec.note) > 0) as remarks
      from public.emergency_visits v
      join public.emergency_cares ec on ec.visit_id = v.id and ec.status in ('DONE', 'NOT_DONE')
      where v.patient_id = p_patient_id and (p_kinds is null or 'CARE' = any (p_kinds))
      group by v.id, v.visit_number, care_day, ec.label, coalesce(ec.dose_given, ec.dose)
    ) x
    group by x.visit_id, x.visit_number, x.care_day

    union all
    -- Produits administrés hors d'un soin d'hospitalisation ou des urgences (bloc, maternité, consultation).
    select pa.administered_at, 'MEDICATION', pa.id, null, pa.status, pa.administered_by,
           jsonb_build_object('product', pp.name, 'quantity', pa.quantity, 'unit', pp.dispensing_unit, 'note', pa.note)
    from public.pharmacy_administrations pa
    join public.pharmacy_products pp on pp.id = pa.product_id
    where pa.patient_id = p_patient_id and pa.status = 'RECORDED' and (p_kinds is null or 'MEDICATION' = any (p_kinds))
      and not exists (select 1 from public.care_performance_products l where l.pharmacy_administration_id = pa.id)
      and not exists (select 1 from public.emergency_care_products l where l.pharmacy_administration_id = pa.id)
  ) e
  left join public.profiles author on author.id = e.author_id
  -- Borne comprise : plusieurs événements peuvent porter la même heure, l'écran écarte ceux qu'il a déjà.
  where p_before is null or e.occurred_at <= p_before
  order by e.occurred_at desc, e.kind, e.ref_id
  limit least(greatest(coalesce(p_limit, 200), 1), 1000)
$$;
comment on function public.patient_timeline is
  'Chronologie médicale du patient, du plus récent au plus ancien ; chaque profil n''y voit que ce que les règles d''accès des tables lui ouvrent.';

revoke all on function public.patient_timeline(uuid, text[], integer, timestamptz) from public, anon, service_role;
grant execute on function public.patient_timeline(uuid, text[], integer, timestamptz) to authenticated;
