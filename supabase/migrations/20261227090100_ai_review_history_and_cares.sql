-- =============================================================================
-- Relecture par l'IA : elle lit aussi l'histoire de la maladie et les soins prescrits, ajoutés au
-- formulaire de consultation (20261227060100). Seuls ces deux ajouts changent dans la fonction.
-- =============================================================================
create or replace function app.consultation_review_content(p_consultation public.consultations)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with c as (select (p_consultation).*),
  today as (select (now() at time zone 'Africa/Porto-Novo')::date as day),
  medical as (select app.has_permission('patient.view_medical') as readable),
  none as (select s.no_known_allergies_at is not null as allergies, s.no_known_history_at is not null as history,
                  s.no_current_treatments_at is not null as treatments
           from c left join public.patient_medical_summaries s on s.patient_id = c.patient_id),
  -- Une consultation reprise aux urgences change de passage : les examens du passage d'avant comptent encore.
  visit as (select array[c.encounter_id] || coalesce((
              select v.previous_encounter_ids from public.emergency_visits v
              where v.encounter_id = c.encounter_id and v.status <> 'CANCELLED' limit 1), '{}') as encounters from c),
  -- Un relevé peut ne porter qu'une mesure : on garde la dernière valeur de chacune.
  vitals as (
    select distinct on (x.name) x.name, x.value, round(extract(epoch from now() - v.recorded_at) / 3600)::int as hours_ago
    from visit
    join public.vital_signs v on v.encounter_id = any (visit.encounters) and v.status = 'ACTIVE'
    cross join lateral (values
      ('temperature_celsius', v.temperature::text), ('heart_rate', v.heart_rate::text), ('respiratory_rate', v.respiratory_rate::text),
      ('blood_pressure', v.systolic_bp || '/' || v.diastolic_bp), ('oxygen_saturation', v.oxygen_saturation::text),
      ('weight_kg', v.weight::text), ('height_cm', v.height::text)) x (name, value)
    where x.value is not null
    order by x.name, v.recorded_at desc)
  select jsonb_build_object(
    'patient', (
      select jsonb_build_object(
        'sex', p.gender,
        'age_years', extract(year from age(today.day, p.birth_date))::int,
        'age_months', case when p.birth_date > today.day - interval '3 years'
                           then (extract(year from age(today.day, p.birth_date)) * 12
                                 + extract(month from age(today.day, p.birth_date)))::int end,
        'age_days', case when p.birth_date > today.day - 90 then today.day - p.birth_date end,
        'age_is_estimated', p.birth_date_is_estimated)
      from public.patients p, today where p.id = c.patient_id),
    'pregnancy', app.review_section(app.has_permission('maternity.view', c.facility_id), false, (
      select jsonb_build_array(jsonb_build_object('weeks', case when g.weeks between 0 and 44 then g.weeks end))
      from (select o.created_at, (today.day - coalesce(o.lmp_date, o.expected_due_date - 280)) / 7 as weeks
            from public.pregnancies o, today where o.patient_id = c.patient_id and o.status = 'ONGOING'
            order by o.created_at desc limit 1) g)),
    'allergies', app.review_section(medical.readable, none.allergies, (
      select jsonb_agg(jsonb_build_object('substance', a.substance, 'atc_code', a.atc_code, 'reaction', a.reaction, 'severity', a.severity)
                       order by a.recorded_at)
      from public.patient_allergies a where a.patient_id = c.patient_id and a.status = 'ACTIVE')),
    'allergies_noted_in_emergency', case when medical.readable then (
      select v.allergies from public.emergency_visits v where v.encounter_id = c.encounter_id and v.status <> 'CANCELLED' limit 1) end,
    'history', app.review_section(medical.readable, none.history, (
      select jsonb_agg(jsonb_build_object('category', h.category, 'label', h.label, 'notes', h.notes, 'status', h.status)
                       order by h.recorded_at)
      from public.patient_history_items h where h.patient_id = c.patient_id and h.status <> 'ENTERED_IN_ERROR')),
    'long_term_treatments', app.review_section(medical.readable, none.treatments, (
      select jsonb_agg(jsonb_build_object('medication', m.name, 'atc_code', m.atc_code, 'free_text', t.free_text, 'posology', t.posology)
                       order by t.recorded_at)
      from public.patient_treatments t left join public.medications m on m.id = t.medication_id
      where t.patient_id = c.patient_id and t.status = 'ACTIVE')),
    'vital_signs', app.review_section(app.has_permission('vitals.view', c.facility_id), false, (
      select jsonb_agg(jsonb_build_object('measure', v.name, 'reading', v.value, 'hours_ago', v.hours_ago) order by v.name) from vitals v)),
    -- Tous les examens de la venue : une consultation abandonnée a pu en demander avant celle-ci.
    'lab_tests', app.review_section(app.has_permission('lab.view', c.facility_id), false, (
      select jsonb_agg(jsonb_build_object('test', lt.name, 'status', i.status, 'results', case when i.status = 'VALIDATED' then (
               select jsonb_agg(jsonb_build_object('parameter', pa.name, 'value', coalesce(to_jsonb(r.value_numeric), to_jsonb(r.value_text)),
                                                   'unit', r.unit, 'abnormal', r.is_abnormal) order by pa.name)
               from public.lab_results r join public.lab_test_parameters pa on pa.id = r.parameter_id
               where r.lab_order_item_id = i.id and r.version = i.version) end) order by lt.name)
      from public.lab_orders o
      join public.lab_order_items i on i.lab_order_id = o.id
      join public.lab_tests lt on lt.id = i.lab_test_id
      where o.status <> 'CANCELLED'
        and (o.encounter_id = any (visit.encounters)
             or o.consultation_id in (select k.id from public.consultations k where k.encounter_id = any (visit.encounters))))),
    'imaging_exams', app.review_section(app.has_permission('imaging.view', c.facility_id), false, (
      select jsonb_agg(jsonb_build_object('exam', e.name, 'side', i.side, 'status', i.status,
                                          'conclusion', r.conclusion, 'critical', r.is_critical) order by e.name)
      from public.imaging_orders o
      join public.imaging_order_items i on i.imaging_order_id = o.id
      join public.imaging_exams e on e.id = i.imaging_exam_id
      left join public.imaging_reports r on r.imaging_order_item_id = i.id and r.version = i.version
                                        and r.validated_at is not null and i.status = 'VALIDATED'
      where o.status <> 'CANCELLED'
        and (o.encounter_id = any (visit.encounters)
             or o.consultation_id in (select k.id from public.consultations k where k.encounter_id = any (visit.encounters))))),
    'consultation', jsonb_build_object(
      'reason', c.reason, 'history_of_illness', c.history_of_illness, 'clinical_notes', c.clinical_notes, 'treatment_plan', c.treatment_plan,
      'follow_up_in_days', c.follow_up_date - today.day,
      'diagnoses', (select coalesce(jsonb_agg(jsonb_build_object('type', d.diagnosis_type, 'code', g.code, 'name', g.name,
                                                                 'free_text', d.free_text, 'notes', d.notes) order by d.position), '[]')
                    from public.consultation_diagnoses d left join public.diagnoses g on g.id = d.diagnosis_id
                    where d.consultation_id = c.id),
      'prescription', (select coalesce(jsonb_agg(jsonb_build_object(
                                'medication', m.name, 'form', m.form, 'strength', m.strength, 'atc_code', m.atc_code,
                                'free_text', i.free_text, 'dosage', i.dosage, 'frequency', i.frequency, 'route', i.route,
                                'duration', i.duration, 'quantity', i.quantity, 'instructions', i.instructions)
                              order by i.line_number), '[]')
                       from public.prescriptions p
                       join public.prescription_items i on i.prescription_id = p.id
                       left join public.medications m on m.id = i.medication_id
                       where p.consultation_id = c.id),
      'prescription_instructions', (select p.instructions from public.prescriptions p where p.consultation_id = c.id),
      'cares', (select coalesce(jsonb_agg(jsonb_build_object(
                         'care_type', k.care_type, 'label', k.label, 'dose', k.dose, 'route', k.route, 'instructions', k.instructions,
                         'sessions_planned', k.sessions_planned, 'interval_hours', k.interval_hours,
                         'starts_in_days', k.starts_on - today.day) order by k.position), '[]')
                from public.consultation_cares k where k.consultation_id = c.id)))
  from c, today, medical, none, visit
$$;
