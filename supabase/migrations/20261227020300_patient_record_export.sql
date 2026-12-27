-- =============================================================================
-- Dossier du patient (3/3) : export — observation B8 de Richo du 26/12/2026.
-- Le médecin remet le dossier au patient ou à un confrère : un PDF à lire, ou un fichier
-- HL7 FHIR R4 (résumé patient international) qu'un autre logiciel médical sait importer.
--   * patient_export_data : tout ce que la chronologie ne détaille pas (texte des consultations,
--     résultats de laboratoire complets et leurs codes, comptes rendus). SECURITY INVOKER : les
--     règles d'accès de chaque table décident, l'export ne donne rien de plus que l'écran.
--     Seuls les documents signés ou validés y sont : un brouillon ne quitte pas la clinique.
--   * patient_record_exports : qui a sorti quel dossier, quand, sous quel format, pourquoi et pour
--     qui. Une donnée de santé qui sort laisse une trace, qui ne s'efface pas.
-- Le fichier est fabriqué dans le navigateur ; la base n'en garde pas de copie.
-- =============================================================================

insert into public.permissions (code, module, action, description) values
  ('patient.export_medical', 'patient', 'export_medical', 'Exporter le dossier médical du patient (PDF, format d''échange)');

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code = 'patient.export_medical'
where r.code in ('MEDECIN_GENERALISTE', 'CHIRURGIEN', 'ANESTHESISTE', 'URGENTISTE', 'GYNECOLOGUE');

create table public.patient_record_exports (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  patient_id      uuid         not null,
  format          varchar(10)  not null check (format in ('PDF', 'FHIR')),
  reason          varchar(20)  not null check (reason in ('PATIENT_REQUEST', 'TRANSFER', 'SECOND_OPINION', 'LEGAL', 'OTHER')),
  recipient       varchar(200) check (btrim(recipient) <> ''),
  exported_at     timestamptz  not null default now(),
  exported_by     uuid         not null references public.profiles (id),
  constraint patient_record_exports_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint patient_record_exports_recipient check (reason = 'PATIENT_REQUEST' or recipient is not null)
);
comment on table public.patient_record_exports is
  'Trace de chaque export du dossier médical : qui, quand, format, motif, destinataire. Ne se modifie pas.';
create index patient_record_exports_patient_idx on public.patient_record_exports (patient_id, exported_at desc);
create index patient_record_exports_exported_by_idx on public.patient_record_exports (exported_by);

create or replace function app.guard_patient_record_export()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'La trace d''un export ne se modifie pas et ne s''efface pas.' using errcode = '22023';
end;
$$;
revoke all on function app.guard_patient_record_export() from public;
create trigger guard_export before update or delete on public.patient_record_exports
  for each row execute function app.guard_patient_record_export();
create trigger guard_truncate before truncate on public.patient_record_exports
  for each statement execute function app.guard_patient_record_export();
create trigger audit after insert on public.patient_record_exports
  for each row execute function app.audit_row('patient');

alter table public.patient_record_exports enable row level security;
create policy patient_record_exports_select on public.patient_record_exports for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (select app.has_permission('patient.view_medical')));
revoke all on public.patient_record_exports from anon;
revoke insert, update, delete on public.patient_record_exports from authenticated;
grant select on public.patient_record_exports to authenticated;

-- -----------------------------------------------------------------------------
-- Laisser la trace : appelée juste avant de remettre le fichier.
-- -----------------------------------------------------------------------------
create or replace function public.record_patient_export(
  p_patient_id uuid,
  p_format     text,
  p_reason     text,
  p_recipient  text default null
)
returns public.patient_record_exports
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recipient text := app.optional_text(p_recipient, 200, 'Destinataire');
  v_row       public.patient_record_exports;
begin
  if app.current_organization_id() is null or not app.has_permission('patient.export_medical') then
    raise exception 'Vous n''avez pas le droit d''exporter le dossier médical.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.patients p
                 where p.id = p_patient_id and p.organization_id = app.current_organization_id()) then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;
  if coalesce(p_format, '') not in ('PDF', 'FHIR') then
    raise exception 'Choisissez le format.' using errcode = '22023';
  end if;
  if coalesce(p_reason, '') not in ('PATIENT_REQUEST', 'TRANSFER', 'SECOND_OPINION', 'LEGAL', 'OTHER') then
    raise exception 'Choisissez le motif.' using errcode = '22023';
  end if;
  if p_reason <> 'PATIENT_REQUEST' and v_recipient is null then
    raise exception 'Écrivez à qui le dossier est destiné.' using errcode = '22023';
  end if;
  insert into public.patient_record_exports (organization_id, patient_id, format, reason, recipient, exported_by)
  values (app.current_organization_id(), p_patient_id, p_format, p_reason, v_recipient, auth.uid())
  returning * into v_row;
  return v_row;
end;
$$;
comment on function public.record_patient_export is 'Trace un export du dossier médical (patient.export_medical).';

-- -----------------------------------------------------------------------------
-- Les données à exporter
-- -----------------------------------------------------------------------------
create or replace function public.patient_export_data(p_patient_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not app.has_permission('patient.export_medical') then
    raise exception 'Vous n''avez pas le droit d''exporter le dossier médical.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.patients p where p.id = p_patient_id) then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'generated_at', now(),
    'author', (select jsonb_build_object('id', a.id, 'name', a.display_name) from public.profiles a where a.id = auth.uid()),
    'organization', (select jsonb_build_object('id', o.id, 'name', o.name, 'address', o.address, 'phone', o.phone, 'email', o.email)
                     from public.patients p join public.organizations o on o.id = p.organization_id where p.id = p_patient_id),
    -- Droits du moment (et non ceux lus à la connexion) : ALL partout, SOME dans certains établissements seulement.
    -- Un droit absent d'ici = rubrique non lisible, à ne pas confondre avec une rubrique vide.
    'access', (
      select coalesce(jsonb_object_agg(x.code, case when x.everywhere then 'ALL' else 'SOME' end), '{}'::jsonb)
      from (
        select c.code, bool_and(app.has_permission(c.code, f.id)) as everywhere
        from unnest(array['consultation.view', 'lab.view', 'imaging.view', 'emergency.view_record', 'hospitalization.view_record', 'surgery.view',
                          'maternity.view', 'vitals.view', 'pharmacy.administer', 'pharmacy.dispense', 'pharmacy.view']) c (code)
        cross join public.facilities f
        where f.organization_id = app.current_organization_id()
        group by c.code
        having bool_or(app.has_permission(c.code, f.id))) x),
    -- Ce qui n'est pas signé reste à la clinique, mais le lecteur doit savoir que cela existe.
    'unsigned_consultations', (select count(*) from public.consultations c where c.patient_id = p_patient_id and c.status = 'DRAFT'),
    'consultations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'number', c.consultation_number, 'at', c.consultation_date, 'status', c.status, 'doctor', doc.display_name,
        'doctor_id', c.doctor_id, 'reason', c.reason, 'notes', c.clinical_notes, 'plan', c.treatment_plan,
        'follow_up_date', c.follow_up_date, 'abandon_reason', c.abandon_reason,
        'diagnoses', coalesce((
          select jsonb_agg(jsonb_build_object('id', cd.id, 'label', coalesce(d.name, cd.free_text), 'code', d.code, 'system', d.classification_system,
                                              'type', cd.diagnosis_type, 'notes', cd.notes) order by cd.diagnosis_type, cd.position)
          from public.consultation_diagnoses cd left join public.diagnoses d on d.id = cd.diagnosis_id
          where cd.consultation_id = c.id), '[]'::jsonb),
        'addenda', coalesce((select jsonb_agg(jsonb_build_object('at', x.created_at, 'content', x.content) order by x.created_at)
                             from public.consultation_addenda x where x.consultation_id = c.id), '[]'::jsonb))
        order by c.consultation_date desc)
      from public.consultations c left join public.profiles doc on doc.id = c.doctor_id
      where c.patient_id = p_patient_id and c.status <> 'DRAFT'), '[]'::jsonb),
    'prescriptions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'number', p.prescription_number, 'at', coalesce(c.signed_at, c.consultation_date), 'consultation_id', c.id,
        'doctor', doc.display_name, 'doctor_id', p.prescriber_id, 'instructions', p.instructions,
        'items', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', i.id, 'label', coalesce(m.name, i.free_text), 'atc_code', m.atc_code, 'dosage', i.dosage, 'frequency', i.frequency,
            'route', i.route, 'duration', i.duration, 'quantity', i.quantity, 'instructions', i.instructions) order by i.line_number)
          from public.prescription_items i left join public.medications m on m.id = i.medication_id
          where i.prescription_id = p.id), '[]'::jsonb))
        order by coalesce(c.signed_at, c.consultation_date) desc)
      from public.prescriptions p
      join public.consultations c on c.id = p.consultation_id
      left join public.profiles doc on doc.id = p.prescriber_id
      where p.patient_id = p_patient_id and p.status = 'SIGNED'), '[]'::jsonb),
    -- Soins prescrits au séjour en cours : ils font partie des traitements du moment.
    'active_cares', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', k.id, 'care_type', k.care_type, 'label', k.label, 'dose', k.dose, 'route', k.route, 'instructions', k.instructions,
        'schedule_type', k.schedule_type, 'daily_times', k.daily_times, 'interval_minutes', k.interval_minutes,
        'as_needed_reason', k.as_needed_reason, 'min_interval_minutes', k.min_interval_minutes, 'max_per_24h', k.max_per_24h,
        'start_at', k.start_at, 'end_at', k.end_at, 'doctor', doc.display_name, 'doctor_id', k.prescribed_by, 'admission_number', a.admission_number)
        order by k.start_at)
      from public.care_orders k
      join public.admissions a on a.id = k.admission_id
      left join public.profiles doc on doc.id = k.prescribed_by
      where a.patient_id = p_patient_id and a.status in ('ADMITTED', 'DISCHARGE_ORDERED')
        and k.status = 'ACTIVE' and (k.end_at is null or k.end_at > now())
        -- Une dose unique déjà donnée n'est plus un traitement en cours (l'ordre reste ACTIVE jusqu'à la sortie).
        and not (k.schedule_type = 'ONCE' and exists (
          select 1 from public.care_performances cp where cp.care_order_id = k.id and cp.status = 'RECORDED' and cp.outcome = 'DONE'))), '[]'::jsonb),
    -- Laboratoire : tous les résultats validés en vigueur, normaux ou non.
    'lab', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'order_number', o.order_number, 'requested_at', o.requested_at, 'name', t.name, 'loinc_code', t.loinc_code,
        'collected_at', s.collected_at, 'validated_at', i.validated_at, 'validator', val.display_name, 'validator_id', i.validated_by,
        'corrected', i.version > 1, 'correction_reason', i.correction_reason,
        'comment', (select n.comment from public.lab_result_notes n where n.lab_order_item_id = i.id and n.version = i.version),
        'results', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', r.id, 'name', q.name, 'loinc_code', q.loinc_code, 'value_numeric', r.value_numeric, 'value_text', r.value_text,
            'unit', r.unit, 'reference_low', r.reference_low, 'reference_high', r.reference_high, 'reference_text', r.reference_text,
            'flag', r.flag) order by q.display_order, q.name)
          from public.lab_results r join public.lab_test_parameters q on q.id = r.parameter_id
          where r.lab_order_item_id = i.id and r.version = i.version), '[]'::jsonb))
        order by o.requested_at desc, t.display_order, t.name)
      from public.lab_orders o
      join public.lab_order_items i on i.lab_order_id = o.id
      join public.lab_tests t on t.id = i.lab_test_id
      left join public.lab_samples s on s.id = i.sample_id
      left join public.profiles val on val.id = i.validated_by
      where o.patient_id = p_patient_id and i.status = 'VALIDATED'), '[]'::jsonb),
    'imaging', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'order_number', o.order_number, 'requested_at', o.requested_at, 'name', x.name, 'modality', x.modality, 'side', i.side,
        'performed_at', f.performed_at, 'validated_at', r.validated_at, 'validator', val.display_name, 'validator_id', r.validated_by,
        'corrected', r.version > 1, 'correction_reason', r.correction_reason,
        'technique', r.technique, 'findings', r.findings, 'conclusion', r.conclusion, 'critical', r.is_critical,
        'files', (select count(*) from public.imaging_files g where g.performance_id = i.performance_id and g.status = 'ACTIVE'))
        order by o.requested_at desc, x.display_order, x.name)
      from public.imaging_orders o
      join public.imaging_order_items i on i.imaging_order_id = o.id
      join public.imaging_exams x on x.id = i.imaging_exam_id
      join public.imaging_reports r on r.imaging_order_item_id = i.id and r.version = i.version and r.validated_at is not null
      left join public.imaging_performances f on f.id = i.performance_id
      left join public.profiles val on val.id = r.validated_by
      where o.patient_id = p_patient_id and i.status = 'VALIDATED'), '[]'::jsonb),
    'stays', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'number', a.admission_number, 'admitted_at', a.admitted_at, 'discharged_at', a.discharged_at, 'service', s.name,
        'reason', a.reason, 'doctor', doc.display_name, 'doctor_id', a.attending_doctor_id,
        'discharge', (
          select jsonb_build_object('type', d.discharge_type, 'destination', d.destination, 'died_at', d.died_at,
                                    'final_diagnosis', d.final_diagnosis, 'summary', d.summary, 'follow_up', d.follow_up_instructions,
                                    'signed_at', d.signed_at,
                                    'addenda', coalesce((select jsonb_agg(jsonb_build_object('at', y.created_at, 'content', y.content) order by y.created_at)
                                                         from public.discharge_addenda y where y.discharge_id = d.id), '[]'::jsonb))
          from public.discharges d where d.admission_id = a.id and d.status = 'SIGNED'))
        order by a.admitted_at desc)
      from public.admissions a
      left join public.services s on s.id = a.service_id
      left join public.profiles doc on doc.id = a.attending_doctor_id
      where a.patient_id = p_patient_id and a.admitted_at is not null and a.status <> 'CANCELLED'), '[]'::jsonb),
    'surgeries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id, 'number', g.surgery_number, 'started_at', g.patient_in_room_at, 'ended_at', g.patient_out_room_at,
        'name', p.name, 'indication', g.indication, 'aborted_reason', g.aborted_reason, 'surgeon', doc.display_name, 'surgeon_id', g.surgeon_id,
        'report', (
          select jsonb_build_object('performed', r.procedure_performed, 'findings', r.findings, 'technique', r.technique,
                                    'complications', r.complications, 'specimens', r.specimens, 'orders', r.postoperative_orders,
                                    'signed_at', r.signed_at)
          from public.operative_reports r where r.surgery_id = g.id and r.status = 'SIGNED'),
        'addenda', coalesce((select jsonb_agg(jsonb_build_object('at', y.created_at, 'content', y.content) order by y.created_at)
                             from public.surgery_addenda y where y.surgery_id = g.id and y.document = 'OPERATIVE_REPORT'), '[]'::jsonb))
        order by g.patient_in_room_at desc)
      from public.surgeries g
      left join public.surgical_procedures p on p.id = g.procedure_id
      left join public.profiles doc on doc.id = g.surgeon_id
      where g.patient_id = p_patient_id and g.patient_in_room_at is not null), '[]'::jsonb));
end;
$$;
comment on function public.patient_export_data is
  'Contenu détaillé du dossier pour l''export, documents signés ou validés seulement, sous les règles d''accès de l''appelant.';

revoke all on function public.record_patient_export(uuid, text, text, text), public.patient_export_data(uuid)
  from public, anon, service_role;
grant execute on function public.record_patient_export(uuid, text, text, text), public.patient_export_data(uuid) to authenticated;
