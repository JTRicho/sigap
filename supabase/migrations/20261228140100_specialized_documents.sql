-- =============================================================================
-- Certificats et attestations (étape 2, note acceptée par Richo le 28/12/2026) : documents spécialisés
--   * grossesse et accouchement : médecin ou sage-femme ;
--   * aptitude, constatation, accident du travail, reprise du travail : le médecin qui a examiné le patient ;
--   * compte rendu médical et compte rendu opératoire : leur auteur, copie de ce qu'il a déjà signé.
-- Mêmes règles que l'étape 1 : faits lus dans le dossier, copie figée, duplicata, annulation avec motif.
-- =============================================================================

insert into public.permissions (code, module, action, description) values
  ('document.issue_maternity', 'document', 'issue_maternity', 'Rédiger et signer les certificats de grossesse et d''accouchement');
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r cross join public.permissions p
where p.code = 'document.issue_maternity'
  and r.code in ('MEDECIN_GENERALISTE', 'URGENTISTE', 'CHIRURGIEN', 'ANESTHESISTE', 'GYNECOLOGUE', 'SAGE_FEMME');

alter table public.medical_documents
  drop constraint medical_documents_kind_check,
  add constraint medical_documents_kind_check
    check (kind in ('GENERAL', 'REST', 'HOSPITALIZATION', 'CARE', 'PRESENCE', 'DEATH', 'PREGNANCY', 'DELIVERY',
                    'FITNESS', 'INJURY', 'WORK_ACCIDENT', 'WORK_RETURN', 'MEDICAL_REPORT', 'OPERATIVE_REPORT')),
  add column antenatal_visit_id uuid references public.antenatal_visits (id),
  add column pregnancy_id       uuid references public.pregnancies (id),
  add column delivery_id        uuid references public.deliveries (id),
  add column surgery_id         uuid references public.surgeries (id);
create index medical_documents_pregnancy_idx on public.medical_documents (pregnancy_id) where pregnancy_id is not null;
create unique index medical_documents_one_delivery on public.medical_documents (delivery_id) where kind = 'DELIVERY' and status = 'ISSUED';
create unique index medical_documents_one_medical_report on public.medical_documents (consultation_id) where kind = 'MEDICAL_REPORT' and status = 'ISSUED';
create unique index medical_documents_one_operative_report on public.medical_documents (surgery_id) where kind = 'OPERATIVE_REPORT' and status = 'ISSUED';

-- Un document tiré d'un module ne se lit que par qui lit ce module ; le médecin-chef lit tout.
create or replace function app.can_read_document(p_kind text, p_facility_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_kind = 'PRESENCE' and app.has_permission('document.issue_presence', p_facility_id) then true
    when not app.has_permission('document.view', p_facility_id) then false
    when app.has_permission('document.cancel_any', p_facility_id) then true
    when p_kind in ('PREGNANCY', 'DELIVERY') then app.has_permission('maternity.view', p_facility_id)
    when p_kind = 'OPERATIVE_REPORT' then app.has_permission('surgery.view', p_facility_id)
    when p_kind in ('MEDICAL_REPORT', 'INJURY', 'WORK_ACCIDENT', 'FITNESS', 'WORK_RETURN') then app.has_permission('consultation.view', p_facility_id)
    else true end
$$;

-- Tous les examens faits par le signataire pendant un séjour : il choisit celui qu'il certifie.
create function app.own_stay_exams(p_admission_id uuid)
returns setof timestamptz
language sql
stable
set search_path = ''
as $$
  select v.visited_at from public.inpatient_visits v
  where v.admission_id = p_admission_id and v.doctor_id = auth.uid() and v.status = 'RECORDED'
  union
  select d.signed_at from public.discharges d
  where d.admission_id = p_admission_id and d.doctor_id = auth.uid() and d.status = 'SIGNED'
$$;
revoke all on function app.own_stay_exams(uuid) from public, anon, authenticated;

-- Date envoyée par le formulaire : vide si elle manque, refusée si elle est mal écrite.
create function app.document_day(p_details jsonb, p_key text)
returns date
language plpgsql
stable
set search_path = ''
as $$
declare
  v_text text := app.json_text(p_details, p_key, 10, 'Date');
begin
  if v_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'Date incorrecte.' using errcode = '22023';
  end if;
  return to_date(v_text, 'YYYY-MM-DD');
exception when datetime_field_overflow or invalid_datetime_format then
  raise exception 'Date incorrecte.' using errcode = '22023';
end;
$$;
-- Rubriques d'un compte rendu : seules celles qui sont remplies s'impriment.
create function app.document_sections(p_titles text[], p_texts text[])
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('title', x.title, 'text', x.txt) order by x.n), '[]')
  from unnest(p_titles, p_texts) with ordinality as x (title, txt, n) where btrim(x.txt) <> ''
$$;
revoke all on function app.document_day(jsonb, text), app.document_sections(text[], text[]) from public;

-- Identique à l'étape 1, plus les examens prénatals, la grossesse, les accouchements et les comptes rendus.
create or replace function public.document_sources(p_patient_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.current_organization_id();
  v_medical boolean := app.has_permission('document.issue_medical');
  v_maternity boolean := app.has_permission('document.issue_maternity');
  v_patient public.patients;
begin
  if v_org is null or not (v_medical or v_maternity or app.has_permission('document.issue_presence')) then
    raise exception 'Vous n''avez pas le droit de délivrer un document.' using errcode = '42501';
  end if;
  select p.* into v_patient from public.patients p where p.id = p_patient_id and p.organization_id = v_org;
  if not found then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'identity_pending', exists (select 1 from public.emergency_visits v where v.patient_id = p_patient_id and v.identity_pending),
    'encounters', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'arrived_at', e.arrived_at, 'closed_at', e.closed_at) order by e.arrived_at desc)
      from (select * from public.encounters e where e.patient_id = p_patient_id and e.status <> 'CANCELLED'
              and app.has_permission('document.issue_presence', e.facility_id) order by e.arrived_at desc limit 20) e), '[]'),
    -- Un certificat dit ce que le signataire a constaté : ses propres consultations seulement.
    'consultations', case when v_medical then coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'examined_at', c.consultation_date, 'draft', c.status = 'DRAFT',
          'report_number', (select m.document_number from public.medical_documents m where m.consultation_id = c.id and m.kind = 'MEDICAL_REPORT' and m.status = 'ISSUED')) order by c.consultation_date desc)
      from (select * from public.consultations c where c.patient_id = p_patient_id and c.status in ('DRAFT', 'SIGNED')
              and c.doctor_id = auth.uid() and app.has_permission('document.issue_medical', c.facility_id)
            order by c.consultation_date desc limit 100) c), '[]') end,
    'admissions', case when v_medical then coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'admitted_at', a.admitted_at, 'discharged_at', a.discharged_at,
                                          'exams', coalesce((select jsonb_agg(e order by e desc) from app.own_stay_exams(a.id) e), '[]'),
                                          'service', (select s.name from public.services s where s.id = a.service_id)) order by a.admitted_at desc)
      from (select * from public.admissions a where a.patient_id = p_patient_id and a.admitted_at is not null and a.status <> 'CANCELLED'
              and app.has_permission('document.issue_medical', a.facility_id) order by a.admitted_at desc limit 20) a), '[]') end,
    'care_days', case when v_medical then coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'label', d.label) order by d.day desc, d.label)
      from (select distinct x.day, x.label from app.patient_care_days(p_patient_id) x
            where app.has_permission('document.issue_medical', x.facility_id) order by x.day desc, x.label limit 200) d), '[]') end,
    'rests', case when v_medical then coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'number', r.document_number, 'rest_from', r.rest_from, 'rest_until', r.rest_until) order by r.rest_until desc)
      from (select * from public.medical_documents r where r.patient_id = p_patient_id and r.kind = 'REST' and r.status = 'ISSUED'
              and app.has_permission('document.view', r.facility_id) order by r.rest_until desc limit 10) r), '[]') end,
    'antenatal_visits', case when v_maternity then coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'examined_at', a.visited_at) order by a.visited_at desc)
      from (select * from public.antenatal_visits a where a.patient_id = p_patient_id and a.author_id = auth.uid()
              and app.has_permission('document.issue_maternity', a.facility_id) order by a.visited_at desc limit 20) a), '[]') end,
    'pregnancy', case when v_maternity then (
      select jsonb_build_object('number', g.pregnancy_number, 'due_on', g.expected_due_date)
      from public.pregnancies g where g.patient_id = p_patient_id and g.status = 'ONGOING' limit 1) end,
    'deliveries', case when v_maternity then coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'number', d.delivery_number, 'delivered_at', d.delivered_at,
        'has_addenda', exists (select 1 from public.maternity_addenda a where a.pregnancy_id = d.pregnancy_id and a.document in ('DELIVERY', 'NEWBORN')),
        'issued_number', (select m.document_number from public.medical_documents m where m.delivery_id = d.id and m.kind = 'DELIVERY' and m.status = 'ISSUED'))
        order by d.delivered_at desc)
      from public.deliveries d where d.patient_id = p_patient_id and d.status in ('DELIVERED', 'CLOSED')
        and app.has_permission('document.issue_maternity', d.facility_id)), '[]') end,
    'surgeries', case when v_medical then coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'number', s.surgery_number, 'operated_at', s.patient_in_room_at,
        'issued_number', (select m.document_number from public.medical_documents m where m.surgery_id = s.id and m.kind = 'OPERATIVE_REPORT' and m.status = 'ISSUED'))
        order by s.patient_in_room_at desc)
      from public.surgeries s join public.operative_reports r on r.surgery_id = s.id and r.status = 'SIGNED' and r.signed_by = auth.uid()
      where s.patient_id = p_patient_id and app.has_permission('document.issue_medical', s.facility_id)), '[]') end,
    'death', case when v_medical and v_patient.status = 'DECEASED' then (
      select jsonb_build_object('died_at', d.died_at, 'national_id', v_patient.national_id,
        'issued_number', (select m.document_number from public.medical_documents m
                          where m.patient_id = p_patient_id and m.kind = 'DEATH' and m.status = 'ISSUED'))
      from app.patient_death(p_patient_id) d where app.has_permission('document.issue_medical', d.facility_id)) end);
end;
$$;

-- Identique à l'étape 1, plus les huit documents spécialisés. p_details : réponses propres à chacun.
drop function public.issue_medical_document(uuid, text, uuid, boolean, uuid, uuid, uuid, text, text, boolean, date, integer, uuid, boolean,
                                       date, date, timestamptz, timestamptz, boolean, uuid, text, boolean);
create function public.issue_medical_document(
  p_patient_id          uuid,
  p_kind                text,
  p_request_id          uuid,
  p_preview             boolean     default false,
  p_consultation_id     uuid        default null,
  p_admission_id        uuid        default null,
  p_encounter_id        uuid        default null,
  p_body                text        default null,
  p_diagnosis           text        default null,
  p_diagnosis_requested boolean     default false,
  p_rest_from           date        default null,
  p_rest_days           integer     default null,
  p_extends_id          uuid        default null,
  p_confirm_long        boolean     default false,
  p_care_from           date        default null,
  p_care_to             date        default null,
  p_died_at             timestamptz default null,
  p_examined_at         timestamptz default null,
  p_legal_obstacle      boolean     default null,
  p_replaces_id         uuid        default null,
  p_replace_reason      text        default null,
  p_still_present       boolean     default null,
  p_antenatal_visit_id  uuid        default null,
  p_delivery_id         uuid        default null,
  p_surgery_id          uuid        default null,
  p_details             jsonb       default null
)
returns public.medical_documents
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org        uuid := app.current_organization_id();
  v_permission text := case when p_kind = 'PRESENCE' then 'document.issue_presence'
                            when p_kind in ('PREGNANCY', 'DELIVERY') then 'document.issue_maternity' else 'document.issue_medical' end;
  v_today      date := app.org_today(app.current_organization_id());
  v_tz         text;
  v_patient    public.patients;
  v_row        public.medical_documents;
  v_old        public.medical_documents;
  v_previous   public.medical_documents;
  v_admission  public.admissions;
  v_encounter  public.encounters;
  v_death      record;
  v_facility   uuid;
  v_exam       timestamptz;
  v_facts      jsonb := '{}'::jsonb;
  v_body       text := app.optional_text(p_body, 4000, 'Constatations');
  v_diagnosis  text := app.optional_text(p_diagnosis, 500, 'Diagnostic');
  v_reason     text := app.optional_text(p_replace_reason, 300, 'Motif du remplacement');
  v_died       timestamptz;
  v_left       timestamptz;
  v_items      jsonb;
  v_constraint text;
  v_details    jsonb := coalesce(p_details, '{}'::jsonb);
  v_pregnancy  public.pregnancies;
  v_delivery   public.deliveries;
  v_consult    public.consultations;
  v_surgery    public.surgeries;
  v_report     public.operative_reports;
  v_conclusion text;
  v_limits     text;
  v_declared   text;
  v_incapacity integer;
  v_day        date;
  v_source     uuid;
  v_number     text;
begin
  if v_org is null or not app.has_permission(v_permission) then
    raise exception 'Vous n''avez pas le droit de délivrer ce document.' using errcode = '42501';
  end if;
  if coalesce(p_kind, '') not in ('GENERAL', 'REST', 'HOSPITALIZATION', 'CARE', 'PRESENCE', 'DEATH', 'PREGNANCY', 'DELIVERY',
                                    'FITNESS', 'INJURY', 'WORK_ACCIDENT', 'WORK_RETURN', 'MEDICAL_REPORT', 'OPERATIVE_REPORT') then
    raise exception 'Choisissez le document à délivrer.' using errcode = '22023';
  end if;
  if p_request_id is null then
    raise exception 'Envoi incomplet : rechargez la page.' using errcode = '22023';
  end if;
  select o.timezone into v_tz from public.organizations o where o.id = v_org;

  -- Un double clic ou un envoi répété ne crée pas deux documents.
  if not coalesce(p_preview, false) then
    perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text || p_request_id::text, 0));
    select d.* into v_row from public.medical_documents d where d.signed_by = auth.uid() and d.client_request_id = p_request_id;
    if found then
      if v_row.patient_id <> p_patient_id or v_row.kind <> p_kind then
        raise exception 'Envoi incohérent : rechargez la page.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;

  select p.* into v_patient from public.patients p where p.id = p_patient_id and p.organization_id = v_org for share;
  if not found then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;

  if exists (select 1 from public.emergency_visits v where v.patient_id = p_patient_id and v.identity_pending) then
    raise exception 'L''identité de ce patient est provisoire : complétez-la avant de délivrer un document.' using errcode = '22023';
  end if;

  -- Les faits, lus dans le dossier. L'établissement du document est celui où ils ont eu lieu.
  if p_kind in ('GENERAL', 'REST', 'PREGNANCY', 'FITNESS', 'INJURY', 'WORK_ACCIDENT', 'WORK_RETURN') then
    if num_nonnulls(p_consultation_id, p_admission_id, p_antenatal_visit_id) <> 1 then
      raise exception 'Choisissez l''examen sur lequel s''appuie le certificat.' using errcode = '22023';
    end if;
    if p_consultation_id is not null then
      select c.facility_id, c.consultation_date into v_facility, v_exam from public.consultations c
      where c.id = p_consultation_id and c.patient_id = p_patient_id and c.status in ('DRAFT', 'SIGNED') and c.doctor_id = auth.uid();
      if not found then
        raise exception 'Un certificat s''appuie sur votre propre consultation de ce patient.' using errcode = '22023';
      end if;
    elsif p_antenatal_visit_id is not null then
      select a.facility_id, a.visited_at, a.pregnancy_id into v_facility, v_exam, v_pregnancy.id from public.antenatal_visits a
      where a.id = p_antenatal_visit_id and a.patient_id = p_patient_id and a.author_id = auth.uid();
      if not found then
        raise exception 'Un certificat s''appuie sur une consultation prénatale que vous avez faite.' using errcode = '22023';
      end if;
    else
      select a.facility_id, x.at into v_facility, v_exam from public.admissions a
      left join lateral (select e as at from app.own_stay_exams(a.id) e where p_examined_at is null or e = p_examined_at order by e desc limit 1) x on true
      where a.id = p_admission_id and a.patient_id = p_patient_id and a.admitted_at is not null and a.status <> 'CANCELLED';
      if v_facility is not null and v_exam is null then
        raise exception '%', case when p_examined_at is null then 'Vous n''avez noté aucune visite pendant ce séjour : notez-la d''abord.'
          else 'Choisissez une visite que vous avez notée pendant ce séjour.' end using errcode = '22023';
      end if;
    end if;
    if v_facility is null then
      raise exception 'Cet examen est introuvable pour ce patient.' using errcode = '22023';
    end if;
    v_facts := jsonb_build_object('examined_on', (v_exam at time zone v_tz)::date, 'examined_at', v_exam);
  end if;

  if p_kind = 'GENERAL' then
    if v_body is null then
      raise exception 'Écrivez ce que vous avez constaté.' using errcode = '22023';
    end if;
    v_facts := v_facts || jsonb_build_object('body', v_body);

  elsif p_kind = 'REST' then
    if v_patient.status = 'DECEASED' then
      raise exception 'Ce patient est décédé : pas de certificat de repos.' using errcode = '22023';
    end if;
    if p_rest_from is null or coalesce(p_rest_days, 0) not between 1 and 365 then
      raise exception 'Indiquez le premier jour de repos et sa durée (1 à 365 jours).' using errcode = '22023';
    end if;
    if p_rest_from < (v_exam at time zone v_tz)::date and p_extends_id is null
       and not (p_admission_id is not null and exists (
         select 1 from public.admissions a where a.id = p_admission_id and p_rest_from >= (a.admitted_at at time zone v_tz)::date)) then
      raise exception 'Le repos ne commence pas avant l''examen du %.', to_char(v_exam at time zone v_tz, 'DD/MM/YYYY') using errcode = '22023';
    end if;
    if (v_exam at time zone v_tz)::date < v_today - 30 then
      raise exception 'Cet examen date de plus de 30 jours : revoyez le patient avant de prescrire un repos.' using errcode = '22023';
    end if;
    if p_rest_from > v_today + 30 then
      raise exception 'Le repos commence dans les 30 jours.' using errcode = '22023';
    end if;
    if p_extends_id is not null then
      select d.* into v_previous from public.medical_documents d
      where d.id = p_extends_id and d.patient_id = p_patient_id and d.kind = 'REST' and d.status = 'ISSUED'
        and d.id is distinct from p_replaces_id for share;
      if not found then
        raise exception 'Le repos à prolonger est introuvable ou annulé.' using errcode = '22023';
      end if;
      -- Une prolongation suit le repos d'avant sans trou, et l'examen a lieu avant ou autour de sa fin.
      if p_rest_from <> v_previous.rest_until + 1 then
        raise exception 'La prolongation commence le %, lendemain du repos précédent.', to_char(v_previous.rest_until + 1, 'DD/MM/YYYY')
          using errcode = '22023';
      end if;
      if (v_exam at time zone v_tz)::date <= (v_previous.content -> 'facts' ->> 'examined_on')::date then
        raise exception 'Une prolongation demande un nouvel examen, après celui du %.',
          to_char((v_previous.content -> 'facts' ->> 'examined_on')::date, 'DD/MM/YYYY') using errcode = '22023';
      end if;
      if (v_exam at time zone v_tz)::date > p_rest_from then
        raise exception 'L''examen a eu lieu après la fin du repos précédent : faites un nouveau certificat, sans prolongation.' using errcode = '22023';
      end if;
      v_facts := v_facts || jsonb_build_object('extends_number', v_previous.document_number);
    end if;
    if p_rest_days > 30 and not coalesce(p_confirm_long, false) then
      raise exception 'Ce repos dure plus de 30 jours (% jours). Confirmez la durée.', p_rest_days using errcode = '22023', hint = 'CONFIRM_LONG_REST';
    end if;
    v_row.rest_from := p_rest_from;
    v_row.rest_until := p_rest_from + p_rest_days - 1;
    v_facts := v_facts || jsonb_build_object('rest_from', p_rest_from, 'rest_until', v_row.rest_until, 'rest_days', p_rest_days);

  elsif p_kind = 'HOSPITALIZATION' then
    select a.* into v_admission from public.admissions a
    where a.id = p_admission_id and a.patient_id = p_patient_id and a.admitted_at is not null and a.status <> 'CANCELLED';
    if not found then
      raise exception 'Choisissez un séjour où le patient a été installé dans un lit.' using errcode = '22023';
    end if;
    v_facility := v_admission.facility_id;
    if v_patient.status = 'DECEASED' and v_admission.discharged_at is null then
      -- Le séjour s'arrête au décès, même si le départ du corps n'est pas encore noté.
      select d.died_at into v_admission.discharged_at from app.patient_death(p_patient_id) d;
      if v_admission.discharged_at is null then
        raise exception 'Ce patient est décédé : confirmez d''abord la fin du séjour.' using errcode = '22023';
      end if;
    end if;
    v_facts := jsonb_build_object('admitted_at', v_admission.admitted_at, 'discharged_at', v_admission.discharged_at,
      'service', (select s.name from public.services s where s.id = v_admission.service_id));

  elsif p_kind = 'CARE' then
    if p_care_from is null or p_care_to is null or p_care_from > p_care_to or p_care_to > v_today or p_care_to - p_care_from > 366 then
      raise exception 'Indiquez la période des soins (un an au plus, sans jour à venir).' using errcode = '22023';
    end if;
    -- Un seul établissement par attestation : celui des soins les plus récents de la période.
    select d.facility_id into v_facility from app.patient_care_days(p_patient_id) d
    where d.day between p_care_from and p_care_to and app.has_permission(v_permission, d.facility_id) order by d.day desc, d.facility_id limit 1;
    select jsonb_agg(jsonb_build_object('day', d.day, 'label', d.label) order by d.day, d.label) into v_items
    from app.patient_care_days(p_patient_id) d where d.day between p_care_from and p_care_to and d.facility_id = v_facility;
    if v_items is null then
      raise exception 'Aucun soin noté dans le dossier pendant cette période.' using errcode = '22023';
    end if;
    v_facts := jsonb_build_object('care_days', v_items);

  elsif p_kind = 'PRESENCE' then
    select e.* into v_encounter from public.encounters e
    where e.id = p_encounter_id and e.patient_id = p_patient_id and e.status <> 'CANCELLED';
    if not found then
      raise exception 'Choisissez la venue du patient.' using errcode = '22023';
    end if;
    v_facility := v_encounter.facility_id;
    -- L'heure de départ : celle des urgences si elle est notée, sinon la clôture de la venue le jour même.
    -- Une venue fermée un autre jour, ou suivie d'un séjour, ne dit pas quand le patient est parti.
    select case
        when exists (select 1 from public.admissions a where a.patient_id = p_patient_id and a.status <> 'CANCELLED'
                       and a.admitted_at >= v_encounter.arrived_at and a.admitted_at <= coalesce(v_encounter.closed_at, now()) + interval '1 day') then null
        when v.id is not null then v.departed_at
        when (v_encounter.closed_at at time zone v_tz)::date = v_encounter.arrival_date then v_encounter.closed_at end
    into v_left
    from (select 1) one left join public.emergency_visits v on v.encounter_id = v_encounter.id and v.status <> 'CANCELLED';
    if v_encounter.closed_at is null and v_encounter.arrival_date = v_today and v_patient.status <> 'DECEASED' and v_left is null
       and p_still_present is null then
      raise exception 'Dites si le patient est encore là.' using errcode = '22023';
    end if;
    v_facts := jsonb_build_object('arrived_at', v_encounter.arrived_at, 'left_at', v_left,
      'present_at', case when v_encounter.closed_at is null and v_encounter.arrival_date = v_today and v_patient.status <> 'DECEASED'
                              and v_left is null and p_still_present then now() end);

  elsif p_kind = 'PREGNANCY' then
    if v_patient.status = 'DECEASED' then
      raise exception 'Cette patiente est décédée : pas de certificat de grossesse.' using errcode = '22023';
    end if;
    select g.* into v_pregnancy from public.pregnancies g
    where g.patient_id = p_patient_id and g.status = 'ONGOING' and (v_pregnancy.id is null or g.id = v_pregnancy.id) for share;
    if not found then
      raise exception 'Cette patiente n''a pas de grossesse en cours dans SIGAP.' using errcode = '22023';
    end if;
    if v_pregnancy.expected_due_date is null then
      raise exception 'Le terme prévu n''est pas noté : complétez d''abord le dossier de grossesse.' using errcode = '22023';
    end if;
    v_facts := v_facts || jsonb_build_object('due_on', v_pregnancy.expected_due_date, 'due_is_estimated', v_pregnancy.due_date_is_estimated,
      'gestational_days', 280 - (v_pregnancy.expected_due_date - (v_exam at time zone v_tz)::date));
    -- Un examen ancien ou fait trop tôt ne dit rien de la grossesse d'aujourd'hui.
    if (v_exam at time zone v_tz)::date < v_today - 30 then
      raise exception 'Cet examen date de plus de 30 jours : revoyez la patiente avant de certifier la grossesse.' using errcode = '22023';
    end if;
    if (v_facts ->> 'gestational_days')::integer not between 35 and 315 then
      raise exception 'Cet examen ne correspond pas à la grossesse en cours : choisissez-en un autre, ou vérifiez le terme prévu.' using errcode = '22023';
    end if;

  elsif p_kind = 'DELIVERY' then
    select d.* into v_delivery from public.deliveries d
    where d.id = p_delivery_id and d.patient_id = p_patient_id and d.status in ('DELIVERED', 'CLOSED') for share;
    if not found then
      raise exception 'Choisissez un accouchement déjà enregistré.' using errcode = '22023';
    end if;
    v_facility := v_delivery.facility_id;
    v_source := v_delivery.id;
    v_facts := jsonb_build_object('delivered_at', v_delivery.delivered_at, 'delivery_number', v_delivery.delivery_number,
      'outside', v_delivery.place_of_birth <> 'FACILITY',
      'babies', (select jsonb_agg(jsonb_build_object('born_at', n.born_at, 'sex', n.sex, 'alive', n.outcome = 'LIVE_BIRTH') order by n.birth_order)
                 from public.newborns n where n.delivery_id = v_delivery.id));

  elsif p_kind in ('FITNESS', 'WORK_RETURN') then
    if v_patient.status = 'DECEASED' then
      raise exception 'Ce patient est décédé : ce certificat n''est pas possible.' using errcode = '22023';
    end if;
    if (v_exam at time zone v_tz)::date < v_today - 30 then
      raise exception 'Cet examen date de plus de 30 jours : revoyez le patient avant de conclure.' using errcode = '22023';
    end if;
    v_limits := app.json_text(v_details, 'limits', 500, 'Réserves');
    if p_kind = 'WORK_RETURN' then
      v_day := app.document_day(v_details, 'return_on');
      if v_day is null or v_day < (v_exam at time zone v_tz)::date or v_day > v_today + 30 then
        raise exception 'La reprise a lieu après l''examen, dans les 30 jours.' using errcode = '22023';
      end if;
      v_facts := v_facts || jsonb_strip_nulls(jsonb_build_object('return_on', v_day, 'limits', v_limits));
    else
      v_conclusion := app.json_text(v_details, 'conclusion', 20, 'Conclusion');
      if coalesce(app.json_text(v_details, 'purpose', 20, 'Type d''aptitude'), '') not in ('SPORT', 'WORK') then
        raise exception 'Dites si l''aptitude est sportive ou professionnelle.' using errcode = '22023';
      end if;
      if app.json_text(v_details, 'activity', 200, 'Activité') is null then
        raise exception 'Écrivez le sport ou le poste concerné.' using errcode = '22023';
      end if;
      if coalesce(v_conclusion, '') not in ('FIT', 'LIMITED', 'UNFIT') then
        raise exception 'Choisissez la conclusion : apte, apte avec réserves ou inapte.' using errcode = '22023';
      end if;
      if (v_conclusion = 'LIMITED') <> (v_limits is not null) then
        raise exception 'Les réserves s''écrivent seulement pour une aptitude avec réserves.' using errcode = '22023';
      end if;
      v_facts := v_facts || jsonb_strip_nulls(jsonb_build_object('purpose', app.json_text(v_details, 'purpose', 20, 'Type d''aptitude'),
        'activity', app.json_text(v_details, 'activity', 200, 'Activité'), 'conclusion', v_conclusion, 'limits', v_limits));
    end if;

  elsif p_kind in ('INJURY', 'WORK_ACCIDENT') then
    v_declared := app.json_text(v_details, 'declared', 2000, 'Déclarations');
    if v_declared is null then
      raise exception 'Écrivez ce que le patient déclare.' using errcode = '22023';
    end if;
    if v_body is null then
      raise exception 'Écrivez ce que vous avez constaté.' using errcode = '22023';
    end if;
    if coalesce(jsonb_typeof(v_details -> 'incapacity_days'), 'null') not in ('number', 'null')
       or coalesce(v_details ->> 'incapacity_days', '0') !~ '^[0-9]{1,3}$' or coalesce((v_details ->> 'incapacity_days')::integer, 0) > 365 then
      raise exception 'L''incapacité se compte en jours, de 0 à 365.' using errcode = '22023';
    end if;
    v_incapacity := (v_details ->> 'incapacity_days')::integer;
    if p_kind = 'WORK_ACCIDENT' then
      v_day := app.document_day(v_details, 'occurred_on');
      if v_day is null or v_day > (v_exam at time zone v_tz)::date or v_day < v_patient.birth_date then
        raise exception 'Vérifiez la date de l''accident : elle ne suit pas l''examen.' using errcode = '22023';
      end if;
    end if;
    -- L'heure de l'examen compte pour la justice : elle vient du dossier.
    v_facts := v_facts || jsonb_strip_nulls(jsonb_build_object('declared', v_declared, 'body', v_body,
      'occurred_on', v_day, 'incapacity_days', v_incapacity,
      'requisition', case when p_kind = 'INJURY' then app.json_text(v_details, 'requisition', 300, 'Réquisition') end));

  elsif p_kind in ('MEDICAL_REPORT', 'OPERATIVE_REPORT') then
    -- Copie de ce que l'auteur a déjà signé dans le dossier, avenants compris : rien ne se réécrit ici.
    if v_patient.status = 'DECEASED' then
      raise exception 'Ce patient est décédé : son compte rendu ne se remet pas depuis cet écran.' using errcode = '22023';
    end if;
    if p_kind = 'MEDICAL_REPORT' then
      select c.* into v_consult from public.consultations c
      where c.id = p_consultation_id and c.patient_id = p_patient_id and c.doctor_id = auth.uid() and c.status = 'SIGNED';
      if not found then
        raise exception 'Choisissez une de vos consultations déjà signées.' using errcode = '22023';
      end if;
      v_facility := v_consult.facility_id;
      v_source := v_consult.id;
      v_facts := jsonb_build_object('examined_on', (v_consult.consultation_date at time zone v_tz)::date,
        'sections', app.document_sections(array['Motif', 'Histoire de la maladie', 'Examen', 'Diagnostic', 'Conduite à tenir', 'Prochain rendez-vous'],
          array[v_consult.reason, v_consult.history_of_illness, v_consult.clinical_notes,
            -- Le diagnostic, seulement si le patient l'a demandé.
            case when p_diagnosis_requested then (select string_agg(coalesce(x.name, cd.free_text), E'\n' order by cd.position) from public.consultation_diagnoses cd
             left join public.diagnoses x on x.id = cd.diagnosis_id where cd.consultation_id = v_consult.id) end,
            v_consult.treatment_plan, to_char(v_consult.follow_up_date, 'DD/MM/YYYY')]),
        'diagnosis_requested', coalesce(p_diagnosis_requested, false),
        'addenda', coalesce((select jsonb_agg(jsonb_build_object('at', a.created_at, 'author', p.display_name, 'text', a.content) order by a.created_at)
                             from public.consultation_addenda a join public.profiles p on p.id = a.author_id where a.consultation_id = v_consult.id), '[]'));
    else
      select s.* into v_surgery from public.surgeries s where s.id = p_surgery_id and s.patient_id = p_patient_id;
      select r.* into v_report from public.operative_reports r where r.surgery_id = v_surgery.id and r.status = 'SIGNED' and r.signed_by = auth.uid();
      if not found then
        raise exception 'Choisissez une intervention dont vous avez signé le compte rendu.' using errcode = '22023';
      end if;
      v_facility := v_surgery.facility_id;
      v_source := v_surgery.id;
      v_facts := jsonb_build_object('examined_on', (v_surgery.patient_in_room_at at time zone v_tz)::date, 'surgery_number', v_surgery.surgery_number,
        'sections', app.document_sections(
          array['Intervention réalisée', 'Indication (demande d''intervention)', 'Anesthésiste', 'Constatations', 'Technique', 'Complications', 'Prélèvements', 'Consignes postopératoires'],
          array[v_report.procedure_performed, v_surgery.indication, (select p.display_name from public.profiles p where p.id = v_surgery.anesthetist_id),
            v_report.findings, v_report.technique, v_report.complications, v_report.specimens, v_report.postoperative_orders]),
        'addenda', coalesce((select jsonb_agg(jsonb_build_object('at', a.created_at, 'author', p.display_name, 'text', a.content) order by a.created_at)
                             from public.surgery_addenda a join public.profiles p on p.id = a.author_id
                             where a.surgery_id = v_surgery.id and a.document = 'OPERATIVE_REPORT'), '[]'));
    end if;

  else -- DEATH
    if v_patient.status <> 'DECEASED' then
      raise exception 'Le décès de ce patient n''est pas déclaré dans SIGAP.' using errcode = '22023';
    end if;
    select * into v_death from app.patient_death(p_patient_id);
    if v_death.facility_id is null then
      raise exception 'Le lieu du décès n''est pas noté dans le dossier.' using errcode = '22023';
    end if;
    v_facility := v_death.facility_id;
    v_died := coalesce(v_death.died_at, p_died_at);
    if v_died is null or p_examined_at is null then
      raise exception 'Indiquez l''heure du décès et celle du constat.' using errcode = '22023';
    end if;
    -- Le constat se note à la minute : même minute que le décès, c'est possible.
    if v_died > now() or p_examined_at > now() or p_examined_at < date_trunc('minute', v_died) then
      raise exception 'Le constat suit le décès, et aucun des deux n''est dans le futur.' using errcode = '22023';
    end if;
    if v_death.died_at is null and (v_died < date_trunc('minute', v_death.arrived_at) or v_died > v_death.declared_at) then
      raise exception 'Le décès a eu lieu entre l''arrivée du patient et sa déclaration : vérifiez l''heure.' using errcode = '22023';
    end if;
    if p_examined_at < date_trunc('minute', v_death.arrived_at) then
      raise exception 'Le constat se fait dans l''établissement, après l''arrivée du patient.' using errcode = '22023';
    end if;
    if p_legal_obstacle is null then
      raise exception 'Dites s''il existe un obstacle judiciaire à l''inhumation.' using errcode = '22023';
    end if;
    v_facts := jsonb_build_object('died_at', v_died, 'examined_at', p_examined_at, 'legal_obstacle', p_legal_obstacle,
      -- Patient arrivé déjà décédé : l'heure est rapportée, le médecin ne l'a pas constatée.
      'before_arrival', v_died < date_trunc('minute', v_death.arrived_at));
  end if;

  if not app.has_permission(v_permission, v_facility) or v_facility not in (select app.current_facility_ids()) then
    raise exception 'Vous n''avez pas le droit de délivrer ce document dans cet établissement.' using errcode = '42501';
  end if;

  -- Secret médical : le diagnostic seulement si le patient l'a demandé.
  if v_diagnosis is not null then
    if p_kind not in ('REST', 'HOSPITALIZATION', 'CARE') then
      raise exception 'Ce document ne porte pas de diagnostic.' using errcode = '22023';
    elsif v_patient.status = 'DECEASED' then
      raise exception 'Ce patient est décédé : son diagnostic ne s''écrit pas.' using errcode = '22023';
    elsif not coalesce(p_diagnosis_requested, false) then
      raise exception 'Le diagnostic ne s''écrit que si le patient le demande : cochez sa demande.' using errcode = '22023';
    end if;
    v_facts := v_facts || jsonb_build_object('diagnosis', v_diagnosis, 'diagnosis_requested', true);
  end if;

  if p_replaces_id is not null then
    select d.* into v_old from public.medical_documents d
    where d.id = p_replaces_id and d.patient_id = p_patient_id and d.kind = p_kind and d.status = 'ISSUED' for update;
    if not found then
      raise exception 'Le document à remplacer est introuvable ou déjà annulé.' using errcode = '22023';
    end if;
    if v_old.signed_by <> auth.uid() and not app.has_permission('document.cancel_any', v_old.facility_id) then
      raise exception 'Seuls le signataire et le médecin-chef remplacent ce document.' using errcode = '42501';
    end if;
    if v_reason is null then
      raise exception 'Indiquez le motif du remplacement.' using errcode = '22023';
    end if;
    perform app.refuse_if_extended(v_old.id);
    v_facts := v_facts || jsonb_build_object('replaces_number', v_old.document_number);
  elsif p_kind = 'DEATH' and exists (
    select 1 from public.medical_documents d where d.patient_id = p_patient_id and d.kind = 'DEATH' and d.status = 'ISSUED') then
    raise exception 'Un certificat de décès existe déjà : réimprimez-le, ou remplacez-le.' using errcode = '22023';
  end if;

  -- Un seul document valable par accouchement ou par compte rendu : les autres feuilles sont des duplicata.
  if v_source is not null then
    select d.document_number into v_number from public.medical_documents d
    where d.kind = p_kind and d.status = 'ISSUED' and d.id is distinct from v_old.id
      and v_source = case p_kind when 'DELIVERY' then d.delivery_id when 'MEDICAL_REPORT' then d.consultation_id else d.surgery_id end;
    if v_number is not null then
      raise exception 'Ce document existe déjà (%) : imprimez un duplicata, ou remplacez-le.', v_number using errcode = '22023';
    end if;
  end if;

  v_row.organization_id := v_org;
  v_row.facility_id := v_facility;
  v_row.patient_id := p_patient_id;
  v_row.kind := p_kind;
  v_row.status := 'ISSUED';
  v_row.signed_at := now();
  v_row.signed_by := auth.uid();
  v_row.content := jsonb_build_object(
    'patient', jsonb_strip_nulls(jsonb_build_object(
      'last_name', v_patient.last_name, 'first_name', v_patient.first_name, 'middle_name', v_patient.middle_name,
      'gender', v_patient.gender, 'birth_date', v_patient.birth_date, 'birth_date_is_estimated', v_patient.birth_date_is_estimated,
      'deceased', case when v_patient.status = 'DECEASED' then true end, 'birth_place', v_patient.birth_place, 'patient_number', v_patient.patient_number,
      'national_id', case when p_kind = 'DEATH' then v_patient.national_id end)),
    'facility', (select jsonb_strip_nulls(jsonb_build_object('name', f.name, 'address', f.address, 'phone', f.phone))
                 from public.facilities f where f.id = v_facility),
    'signer', jsonb_strip_nulls(jsonb_build_object(
      'name', (select p.display_name from public.profiles p where p.id = auth.uid()),
      -- La fonction qui donne le droit de signer ce document.
      -- Sur une attestation de présence, elle trahirait le service (« sage-femme »).
      'title', (select string_agg(distinct r.name, ', ') from app.current_user_roles() cur
                join public.roles r on r.id = cur.role_id
                join public.role_permissions rp on rp.role_id = r.id
                join public.permissions pm on pm.id = rp.permission_id and pm.code = v_permission
                where p_kind <> 'PRESENCE' and (cur.facility_id is null or cur.facility_id = v_facility)),
      'license', (select q.reference from public.employee_qualifications q join public.employees e on e.id = q.employee_id
                  where e.profile_id = auth.uid() and q.kind = 'LICENSE' and q.is_active and q.reference is not null
                    and (q.expires_on is null or q.expires_on >= v_today)
                  order by q.issued_on desc nulls last limit 1))),
    'facts', v_facts);

  if coalesce(p_preview, false) then
    return v_row;
  end if;

  if v_old.id is not null then
    update public.medical_documents set status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
    where id = v_old.id;
  end if;
  insert into public.medical_documents (organization_id, facility_id, patient_id, kind, consultation_id, admission_id,
                                        encounter_id, content, rest_from, rest_until, extends_document_id, replaces_id, signed_by, client_request_id,
                                        antenatal_visit_id, pregnancy_id, delivery_id, surgery_id)
  values (v_org, v_facility, p_patient_id, p_kind,
          case when p_kind in ('GENERAL', 'REST', 'PREGNANCY', 'FITNESS', 'INJURY', 'WORK_ACCIDENT', 'WORK_RETURN', 'MEDICAL_REPORT') then p_consultation_id end,
          case when p_kind in ('GENERAL', 'REST', 'HOSPITALIZATION', 'PREGNANCY', 'FITNESS', 'INJURY', 'WORK_ACCIDENT', 'WORK_RETURN') then p_admission_id end,
          case when p_kind = 'PRESENCE' then p_encounter_id end,
          v_row.content, v_row.rest_from, v_row.rest_until, case when p_kind = 'REST' then p_extends_id end, v_old.id, auth.uid(), p_request_id,
          case when p_kind in ('GENERAL', 'REST', 'PREGNANCY', 'FITNESS', 'INJURY', 'WORK_ACCIDENT', 'WORK_RETURN') then p_antenatal_visit_id end,
          case when p_kind = 'PREGNANCY' then v_pregnancy.id end, v_delivery.id, v_surgery.id)
  returning * into v_row;
  perform app.emit_event('document.issued', 'medical_document', v_row.id, v_facility);
  return v_row;
exception when unique_violation then
  get stacked diagnostics v_constraint = constraint_name;
  if v_constraint not in ('medical_documents_one_death', 'medical_documents_replaces_id_key', 'medical_documents_one_delivery',
                          'medical_documents_one_medical_report', 'medical_documents_one_operative_report') then
    raise;
  end if;
  -- Deux personnes délivrent le même document au même moment.
  raise exception 'Ce document vient d''être délivré par quelqu''un d''autre. Rechargez la page.' using errcode = '40001';
end;
$$;
comment on function public.issue_medical_document is
  'Délivre un certificat, une attestation ou un compte rendu. p_preview : rend le document tel qu''il sera, sans rien enregistrer.';
revoke all on function public.issue_medical_document(uuid, text, uuid, boolean, uuid, uuid, uuid, text, text, boolean, date, integer, uuid, boolean,
                                       date, date, timestamptz, timestamptz, boolean, uuid, text, boolean, uuid, uuid, uuid, jsonb) from public, anon;
grant execute on function public.issue_medical_document(uuid, text, uuid, boolean, uuid, uuid, uuid, text, text, boolean, date, integer, uuid, boolean,
                                       date, date, timestamptz, timestamptz, boolean, uuid, text, boolean, uuid, uuid, uuid, jsonb) to authenticated;

create or replace function public.patient_documents(p_patient_id uuid)
returns table (
  id uuid, document_number text, kind text, status text, signed_at timestamptz, signer_name text,
  cancel_reason text, replaced_by_number text, prints integer, can_open boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (app.has_permission('document.view') or app.has_permission('document.issue_presence')) then
    raise exception 'Vous n''avez pas le droit de voir les documents délivrés.' using errcode = '42501';
  end if;
  return query
  select d.id, d.document_number::text,
         -- Le type seul trahirait une grossesse ou des coups : l'accueil lit « document médical ».
         case when o.readable or d.kind in ('GENERAL', 'REST', 'HOSPITALIZATION', 'CARE', 'PRESENCE', 'DEATH') then d.kind::text else 'OTHER' end, d.status::text, d.signed_at, case when o.readable or d.kind in ('GENERAL', 'REST', 'HOSPITALIZATION', 'CARE', 'PRESENCE', 'DEATH') then d.content -> 'signer' ->> 'name' end,
         case when o.readable then d.cancel_reason::text end,
         (select n.document_number::text from public.medical_documents n where n.replaces_id = d.id),
         (select count(*)::integer from public.medical_document_prints p where p.document_id = d.id),
         o.readable
  from public.medical_documents d
  cross join lateral (select app.can_read_document(d.kind, d.facility_id) as readable) o
  where d.patient_id = p_patient_id and d.organization_id = app.current_organization_id()
    and (o.readable or app.has_permission('document.issue_presence', d.facility_id))
  order by d.signed_at desc;
end;
$$;

-- Une grossesse citée par un certificat valable ne s'annule pas comme une erreur de saisie.
create or replace function app.keep_document_source()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_number text;
begin
  select d.document_number into v_number from public.medical_documents d
  where d.status = 'ISSUED' and new.id = case tg_table_name when 'consultations' then d.consultation_id when 'pregnancies' then d.pregnancy_id else d.admission_id end
  order by d.signed_at limit 1;
  if v_number is not null then
    raise exception 'Le document % s''appuie sur cette page du dossier : annulez-le d''abord.', v_number using errcode = '22023';
  end if;
  return new;
end;
$$;
drop function app.own_stay_exam(uuid);
-- Le journal garde le contenu de tous les types : seul qui lit tous les documents le voit.
alter policy audit_logs_documents on public.audit_logs
  using (module <> 'document' or app.has_scoped_permission('document.cancel_any', facility_id));
create trigger keep_document_source before update of status on public.pregnancies
  for each row when (new.status = 'CANCELLED' and old.status <> 'CANCELLED') execute function app.keep_document_source();
