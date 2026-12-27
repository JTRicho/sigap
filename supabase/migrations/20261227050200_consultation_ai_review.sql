-- =============================================================================
-- Relecture d'une consultation par l'IA avant la signature — observation A5 de Richo du 26/12/2026.
-- L'IA signale des oublis et des incohérences. Elle n'écrit, ne prescrit et ne signe rien : le
-- médecin retient ou écarte chaque remarque, et peut signer sans relecture.
--   1. Le navigateur appelle la fonction « review-consultation », avec le compte du médecin.
--   2. request_consultation_review contrôle les droits, note la demande et rend le contenu à relire,
--      sans l'identité du patient (« identifiers » sert seulement à masquer les noms dans les textes
--      libres, dans notre fonction, avant l'envoi à l'IA).
--   3. complete_consultation_review range les remarques (clé secrète du projet seulement).
-- Éteinte par défaut : seul un établissement noté dans ai_settings s'en sert.
-- =============================================================================

create table public.ai_settings (
  id                          uuid primary key default gen_random_uuid(),
  organization_id             uuid        not null references public.organizations (id),
  facility_id                 uuid        not null,
  consultation_review_enabled boolean     not null default false,
  created_at                  timestamptz not null default now(),
  created_by                  uuid        default auth.uid(),
  updated_at                  timestamptz not null default now(),
  updated_by                  uuid,
  constraint ai_settings_facility_unique unique (facility_id),
  constraint ai_settings_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.ai_settings is 'Usages de l''IA par établissement : éteints tant qu''aucune ligne ne les allume.';

create table public.consultation_reviews (
  id                      uuid primary key default gen_random_uuid(),
  organization_id         uuid         not null references public.organizations (id),
  facility_id             uuid         not null,
  consultation_id         uuid         not null,
  requested_by            uuid         not null references public.profiles (id),
  requested_at            timestamptz  not null default now(),
  consultation_updated_at timestamptz  not null,
  status                  varchar(10)  not null default 'PENDING' check (status in ('PENDING', 'DONE', 'FAILED')),
  completed_at            timestamptz,
  model                   varchar(100),
  problem                 varchar(300),
  constraint consultation_reviews_consultation
    foreign key (consultation_id, facility_id, organization_id)
    references public.consultations (id, facility_id, organization_id) on delete cascade,
  constraint consultation_reviews_same_scope unique (id, facility_id, organization_id),
  constraint consultation_reviews_completed_coherent check ((status = 'PENDING') = (completed_at is null)),
  constraint consultation_reviews_problem_coherent check ((status = 'FAILED') = (problem is not null))
);
comment on table public.consultation_reviews is 'Relectures par l''IA demandées par le médecin avant la signature.';
comment on column public.consultation_reviews.consultation_updated_at is 'Version du brouillon qui a été relue.';
create index consultation_reviews_consultation_idx on public.consultation_reviews (consultation_id, requested_at desc);

create table public.consultation_review_remarks (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid          not null references public.organizations (id),
  facility_id     uuid          not null,
  review_id       uuid          not null,
  position        smallint      not null check (position between 1 and 12),
  kind            varchar(15)   not null check (kind in ('OMISSION', 'INCONSISTENCY')),
  section         varchar(15)   not null check (section in ('REASON', 'NOTES', 'DIAGNOSIS', 'PRESCRIPTION', 'PLAN')),
  message         varchar(500)  not null,
  explanation     varchar(1000) not null,
  decision        varchar(10)   check (decision in ('ACCEPTED', 'DISMISSED')),
  decided_at      timestamptz,
  decided_by      uuid          references public.profiles (id),
  constraint consultation_review_remarks_review
    foreign key (review_id, facility_id, organization_id)
    references public.consultation_reviews (id, facility_id, organization_id) on delete cascade,
  constraint consultation_review_remarks_position_unique unique (review_id, position),
  constraint consultation_review_remarks_decided_coherent
    check ((decision is null) = (decided_at is null) and (decision is null) = (decided_by is null))
);
comment on table public.consultation_review_remarks is
  'Remarques de l''IA. ACCEPTED = le médecin en tient compte, DISMISSED = il l''écarte ; rien n''est modifié tout seul.';

create trigger set_created_by before insert on public.ai_settings for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.ai_settings for each row execute function app.set_updated_at();
create trigger audit after insert or update or delete on public.ai_settings
  for each row execute function app.audit_row('admin');

do $$
declare
  t text;
begin
  foreach t in array array['consultation_reviews', 'consultation_review_remarks'] loop
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(''consultation'')', t);
  end loop;
  foreach t in array array['ai_settings', 'consultation_reviews', 'consultation_review_remarks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end;
$$;

create policy ai_settings_select on public.ai_settings for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and facility_id in (select app.current_facility_ids()));

-- Une aide personnelle au médecin qui l'a demandée : ses confrères ne la lisent pas.
create policy consultation_reviews_select on public.consultation_reviews for select to authenticated
  using (requested_by = (select auth.uid())
         and organization_id = (select app.current_organization_id())
         and app.has_permission('consultation.view', facility_id));
create policy consultation_review_remarks_select on public.consultation_review_remarks for select to authenticated
  using (exists (select 1 from public.consultation_reviews r where r.id = review_id));

-- Les remarques ne se lisent pas non plus par le journal d'audit, qui les garde quand même.
create policy audit_logs_consultation_reviews on public.audit_logs
  as restrictive for select to authenticated
  using (table_name not in ('consultation_reviews', 'consultation_review_remarks'));

-- -----------------------------------------------------------------------------
-- Contenu à relire : âge, sexe et données médicales, jamais l'identité.
-- Chaque rubrique dit son état : une rubrique vide n'est pas une réponse « aucun ».
-- -----------------------------------------------------------------------------
create function app.review_section(p_readable boolean, p_none_known boolean, p_items jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when not p_readable then '{"state": "NOT_READABLE"}'::jsonb
              when p_items is not null then jsonb_build_object('state', 'LISTED', 'items', p_items)
              when p_none_known then '{"state": "NONE_KNOWN"}'
              else '{"state": "NOT_RECORDED"}' end
$$;
revoke all on function app.review_section(boolean, boolean, jsonb) from public;

create function app.consultation_review_content(p_consultation public.consultations)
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
      'reason', c.reason, 'clinical_notes', c.clinical_notes, 'treatment_plan', c.treatment_plan,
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
      'prescription_instructions', (select p.instructions from public.prescriptions p where p.consultation_id = c.id)))
  from c, today, medical, none, visit
$$;
revoke all on function app.consultation_review_content(public.consultations) from public;

create function public.request_consultation_review(p_consultation_id uuid, p_expected_updated_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.consultations;
  v_review public.consultation_reviews;
begin
  v_row := app.lock_consultation(p_consultation_id, 'consultation.sign', 'Vous n''avez pas le droit de faire relire une consultation.');
  if v_row.doctor_id <> auth.uid() then
    raise exception 'Seul le médecin qui rédige la consultation peut la faire relire.' using errcode = '42501';
  end if;
  if v_row.status <> 'DRAFT' then
    raise exception 'Seule une consultation en cours de rédaction peut être relue.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.ai_settings s
                 where s.facility_id = v_row.facility_id and s.consultation_review_enabled) then
    raise exception 'La relecture par l''IA n''est pas activée dans cet établissement.' using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette consultation a été modifiée entre-temps (autre onglet ou autre poste). Rechargez-la.' using errcode = '40001';
  end if;
  -- Au-delà de trois minutes, la fonction s'est arrêtée sans répondre : la demande est perdue.
  update public.consultation_reviews
  set status = 'FAILED', completed_at = now(), problem = 'Aucune réponse reçue.'
  where consultation_id = v_row.id and status = 'PENDING' and requested_at < now() - interval '3 minutes';
  if exists (select 1 from public.consultation_reviews r where r.consultation_id = v_row.id and r.status = 'PENDING') then
    raise exception 'Une relecture est déjà en cours. Attendez sa réponse.' using errcode = '22023';
  end if;
  -- Chaque relecture est payante.
  if (select count(*) from public.consultation_reviews r where r.consultation_id = v_row.id and r.status = 'DONE') >= 10 then
    raise exception 'Cette consultation a déjà été relue 10 fois.' using errcode = '22023';
  end if;
  if (select count(*) from public.consultation_reviews r
      where r.consultation_id = v_row.id and r.status = 'FAILED' and r.requested_at > now() - interval '1 hour') >= 10 then
    raise exception 'La relecture par l''IA ne répond pas. Réessayez dans une heure ; vous pouvez signer sans elle.' using errcode = '22023';
  end if;
  insert into public.consultation_reviews (organization_id, facility_id, consultation_id, requested_by, consultation_updated_at)
  values (v_row.organization_id, v_row.facility_id, v_row.id, auth.uid(), v_row.updated_at)
  returning * into v_review;
  return jsonb_build_object(
    'review_id', v_review.id,
    'content', app.consultation_review_content(v_row),
    'identifiers', (
      select jsonb_build_object(
        'names', to_jsonb(array_remove(array[p.last_name, p.first_name, p.middle_name]::text[]
          || array(select k.name::text from public.patient_contacts k where k.patient_id = p.id)
          || array(select n.subscriber_name::text from public.patient_insurances n where n.patient_id = p.id), null)),
        'companions', to_jsonb(array(select v.accompanied_by::text from public.emergency_visits v
                                     where v.patient_id = p.id and v.accompanied_by is not null)),
        'numbers', to_jsonb(array_remove(array[p.patient_number, p.phone]::text[]
          || array(select k.phone::text from public.patient_contacts k where k.patient_id = p.id)
          || array(select unnest(array[n.card_number, n.policy_number]::text[]) from public.patient_insurances n
                   where n.patient_id = p.id), null)),
        -- Pour un bébé, sa date de naissance se confond avec les dates des soins.
        'dates', case when p.birth_date < current_date - 365 and not p.birth_date_is_estimated
                      then jsonb_build_array(to_char(p.birth_date, 'DDMMYYYY'), to_char(p.birth_date, 'FMDDFMMMYYYY'),
                                             to_char(p.birth_date, 'YYYYMMDD'), to_char(p.birth_date, 'DDMMYY'))
                      else '[]' end)
      from public.patients p where p.id = v_row.patient_id));
end;
$$;
comment on function public.request_consultation_review is
  'Demande la relecture de son brouillon par l''IA et rend le contenu à relire, sans l''identité (consultation.sign).';

create function public.complete_consultation_review(p_review_id uuid, p_model text, p_remarks jsonb default '[]', p_problem text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_review public.consultation_reviews;
begin
  update public.consultation_reviews
  set status = case when p_problem is null then 'DONE' else 'FAILED' end,
      completed_at = now(), model = left(p_model, 100), problem = left(p_problem, 300)
  where id = p_review_id and status = 'PENDING'
  returning * into v_review;
  if not found then
    raise exception 'Cette relecture est introuvable ou déjà terminée.' using errcode = 'P0002';
  end if;
  if p_problem is null then
    insert into public.consultation_review_remarks (organization_id, facility_id, review_id, position, kind, section, message, explanation)
    select v_review.organization_id, v_review.facility_id, v_review.id, x.n, x.remark ->> 'kind', x.remark ->> 'section',
           x.remark ->> 'message', x.remark ->> 'explanation'
    from jsonb_array_elements(p_remarks) with ordinality x (remark, n);
  end if;
end;
$$;
comment on function public.complete_consultation_review is 'Range la réponse de l''IA (clé secrète du projet seulement).';

create function public.decide_review_remark(p_remark_id uuid, p_decision text)
returns public.consultation_review_remarks
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_review public.consultation_reviews;
  v_row    public.consultations;
  v_remark public.consultation_review_remarks;
begin
  select r.* into v_review
  from public.consultation_reviews r join public.consultation_review_remarks k on k.review_id = r.id
  where k.id = p_remark_id and r.requested_by = auth.uid();
  if not found then
    raise exception 'Cette remarque est introuvable.' using errcode = 'P0002';
  end if;
  v_row := app.lock_consultation(v_review.consultation_id, 'consultation.sign', 'Vous n''avez pas le droit de répondre à cette remarque.');
  if v_row.status <> 'DRAFT' or v_row.doctor_id <> auth.uid() then
    raise exception 'Cette consultation n''est plus en cours de rédaction.' using errcode = '22023';
  end if;
  if coalesce(p_decision, '') not in ('ACCEPTED', 'DISMISSED') then
    raise exception 'Retenez ou écartez la remarque.' using errcode = '22023';
  end if;
  update public.consultation_review_remarks
  set decision = p_decision, decided_at = now(), decided_by = auth.uid()
  where id = p_remark_id
  returning * into v_remark;
  return v_remark;
end;
$$;
comment on function public.decide_review_remark is 'Le médecin retient ou écarte une remarque de l''IA ; la consultation n''est pas modifiée.';

revoke all on function public.request_consultation_review(uuid, timestamptz),
                       public.complete_consultation_review(uuid, text, jsonb, text),
                       public.decide_review_remark(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.request_consultation_review(uuid, timestamptz), public.decide_review_remark(uuid, text) to authenticated;
grant execute on function public.complete_consultation_review(uuid, text, jsonb, text) to service_role;
