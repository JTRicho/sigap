-- =============================================================================
-- Certificats et attestations (étape 1, note acceptée par Richo le 28/12/2026)
-- « Délivrer un document » : certificat médical, certificat de repos, certificat de décès,
-- attestations d'hospitalisation, de soins et de présence.
--   * les faits (dates d'examen, de séjour, de venue, de décès) viennent du dossier, jamais de la saisie ;
--   * la date du document est celle du jour : personne ne la choisit ;
--   * un document signé garde une copie figée de ce qui s'imprime ; il s'annule ou se remplace, avec un motif ;
--   * la signature reste manuscrite, sur le papier (code de déontologie, article 25) ;
--   * aucun diagnostic sur un arrêt ou une attestation, sauf demande du patient, notée ;
--   * chaque impression laisse une trace ; après la première, la feuille porte « Duplicata ».
-- =============================================================================

-- -----------------------------------------------------------------------------
-- NPI du patient (numéro personnel d'identification), repris sur le certificat de décès
-- -----------------------------------------------------------------------------
alter table public.patients add column national_id varchar(15)
  constraint patients_national_id_digits check (national_id ~ '^[0-9]{8,15}$');
comment on column public.patients.national_id is 'Numéro personnel d''identification (NPI) : chiffres seulement, facultatif, unique dans l''organisation.';
create unique index patients_national_id_unique on public.patients (organization_id, national_id) where national_id is not null;

create function app.clean_national_id(p_national_id text, p_patient_id uuid default null)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_value text := nullif(regexp_replace(coalesce(p_national_id, ''), '\s', '', 'g'), '');
  v_other text;
begin
  if v_value is null then
    return null;
  end if;
  if v_value !~ '^[0-9]{8,15}$' then
    raise exception 'Le NPI ne contient que des chiffres (8 à 15).' using errcode = '22023';
  end if;
  -- Verrou : deux fiches enregistrées en même temps ne prennent pas le même numéro.
  perform pg_advisory_xact_lock(hashtextextended(app.current_organization_id()::text || v_value, 1));
  select p.patient_number into v_other from public.patients p
  where p.organization_id = app.current_organization_id() and p.national_id = v_value and p.id is distinct from p_patient_id;
  if v_other is not null then
    raise exception 'Ce NPI est déjà celui du dossier %.', v_other using errcode = '22023';
  end if;
  return v_value;
end;
$$;
revoke all on function app.clean_national_id(text, uuid) from public, anon, authenticated;

-- Identiques aux versions précédentes, plus le NPI.
drop function public.create_patient(uuid, text, text, text, date, boolean, text, text, text, text, text, text, text, text, text, text, text, text);
drop function public.update_patient(uuid, timestamptz, text, text, text, date, boolean, text, text, text, text, text, text, text, text, text, text, text, text);
create function public.create_patient(
  p_facility_id uuid,
  p_last_name text,
  p_first_name text,
  p_gender text,
  p_birth_date date,
  p_birth_date_is_estimated boolean default false,
  p_middle_name text default null,
  p_phone text default null,
  p_email text default null,
  p_address text default null,
  p_birth_place text default null,
  p_nationality text default null,
  p_marital_status text default null,
  p_occupation text default null,
  p_blood_group text default null,
  p_contact_name text default null,
  p_contact_relationship text default null,
  p_contact_phone text default null,
  p_national_id text default null
)
returns public.patients
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.current_organization_id();
  v_patient public.patients;
begin
  if v_org is null or p_facility_id is null
     or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('patient.create', p_facility_id) then
    raise exception 'Vous n''avez pas le droit d''enregistrer un patient dans cet établissement.'
      using errcode = '42501';
  end if;

  perform app.validate_patient_fields(p_last_name, p_first_name, p_gender, p_birth_date, p_phone, p_email,
                                     p_middle_name, p_birth_place, p_nationality, p_marital_status, p_occupation,
                                     p_blood_group, p_contact_name, p_contact_relationship, p_contact_phone);

  insert into public.patients (
    organization_id, facility_id, last_name, first_name, middle_name, gender, birth_date,
    birth_date_is_estimated, birth_place, nationality, marital_status, occupation, phone, email,
    address, blood_group, national_id
  ) values (
    v_org, p_facility_id, upper(btrim(p_last_name)), initcap(btrim(p_first_name)),
    initcap(app.clean_text(p_middle_name)), p_gender, p_birth_date, coalesce(p_birth_date_is_estimated, false),
    app.clean_text(p_birth_place), app.clean_text(p_nationality), upper(app.clean_text(p_marital_status)),
    app.clean_text(p_occupation), app.clean_text(p_phone), lower(app.clean_text(p_email)),
    app.clean_text(p_address), upper(app.clean_text(p_blood_group)),
    app.clean_national_id(p_national_id)
  )
  returning * into v_patient;

  if app.clean_text(p_contact_name) is not null then
    insert into public.patient_contacts (organization_id, patient_id, name, relationship, phone, is_primary)
    values (v_org, v_patient.id, btrim(p_contact_name), app.clean_text(p_contact_relationship),
            app.clean_text(p_contact_phone), true);
  end if;

  perform app.emit_event('patient.registered', 'patient', v_patient.id, p_facility_id);
  return v_patient;
end;
$$
;
create function public.update_patient(
  p_patient_id uuid,
  p_expected_updated_at timestamptz,
  p_last_name text,
  p_first_name text,
  p_gender text,
  p_birth_date date,
  p_birth_date_is_estimated boolean default false,
  p_middle_name text default null,
  p_phone text default null,
  p_email text default null,
  p_address text default null,
  p_birth_place text default null,
  p_nationality text default null,
  p_marital_status text default null,
  p_occupation text default null,
  p_blood_group text default null,
  p_contact_name text default null,
  p_contact_relationship text default null,
  p_contact_phone text default null,
  p_national_id text default null
)
returns public.patients
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.current_organization_id();
  v_patient public.patients;
begin
  select * into v_patient from public.patients p
  where p.id = p_patient_id and p.organization_id = v_org
  for update;

  if not found or not app.has_permission('patient.update', v_patient.facility_id) then
    raise exception 'Vous n''avez pas le droit de modifier ce patient.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_patient.updated_at <> p_expected_updated_at then
    raise exception 'Cette fiche a été modifiée par quelqu''un d''autre entre-temps. Rechargez-la avant de l''enregistrer.'
      using errcode = '40001';
  end if;

  perform app.validate_patient_fields(p_last_name, p_first_name, p_gender, p_birth_date, p_phone, p_email,
                                     p_middle_name, p_birth_place, p_nationality, p_marital_status, p_occupation,
                                     p_blood_group, p_contact_name, p_contact_relationship, p_contact_phone);

  update public.patients set
    last_name = upper(btrim(p_last_name)),
    first_name = initcap(btrim(p_first_name)),
    middle_name = initcap(app.clean_text(p_middle_name)),
    gender = p_gender,
    birth_date = p_birth_date,
    birth_date_is_estimated = coalesce(p_birth_date_is_estimated, false),
    birth_place = app.clean_text(p_birth_place),
    nationality = app.clean_text(p_nationality),
    marital_status = upper(app.clean_text(p_marital_status)),
    occupation = app.clean_text(p_occupation),
    phone = app.clean_text(p_phone),
    email = lower(app.clean_text(p_email)),
    address = app.clean_text(p_address),
    blood_group = upper(app.clean_text(p_blood_group)),
    -- Absent (écran pas encore rechargé) : inchangé ; vide : effacé.
    national_id = case when p_national_id is null then national_id else app.clean_national_id(p_national_id, p_patient_id) end
  where id = p_patient_id
  returning * into v_patient;

  if app.clean_text(p_contact_name) is not null then
    update public.patient_contacts set
      name = btrim(p_contact_name),
      relationship = app.clean_text(p_contact_relationship),
      phone = app.clean_text(p_contact_phone)
    where patient_id = p_patient_id and is_primary and status = 'ACTIVE';
    if not found then
      insert into public.patient_contacts (organization_id, patient_id, name, relationship, phone, is_primary)
      values (v_org, p_patient_id, btrim(p_contact_name), app.clean_text(p_contact_relationship),
              app.clean_text(p_contact_phone), true);
    end if;
  else
    update public.patient_contacts set status = 'INACTIVE'
    where patient_id = p_patient_id and is_primary and status = 'ACTIVE';
  end if;

  perform app.emit_event('patient.updated', 'patient', v_patient.id, v_patient.facility_id);
  return v_patient;
end;
$$
;
comment on function public.create_patient is 'Enregistre un patient (numéro attribué automatiquement). Permission patient.create.';
comment on function public.update_patient is 'Modifie la fiche d''un patient (remplace toutes les informations). Permission patient.update.';
revoke all on function
  public.create_patient(uuid, text, text, text, date, boolean, text, text, text, text, text, text, text, text, text, text, text, text, text),
  public.update_patient(uuid, timestamptz, text, text, text, date, boolean, text, text, text, text, text, text, text, text, text, text, text, text, text)
  from public, anon;
grant execute on function
  public.create_patient(uuid, text, text, text, date, boolean, text, text, text, text, text, text, text, text, text, text, text, text, text),
  public.update_patient(uuid, timestamptz, text, text, text, date, boolean, text, text, text, text, text, text, text, text, text, text, text, text, text)
  to authenticated;

-- -----------------------------------------------------------------------------
-- Droits et numérotation
-- -----------------------------------------------------------------------------
insert into public.permissions (code, module, action, description) values
  ('document.issue_medical',  'document', 'issue_medical',  'Rédiger et signer les certificats et attestations médicales'),
  ('document.issue_presence', 'document', 'issue_presence', 'Délivrer l''attestation de présence'),
  ('document.view',           'document', 'view',           'Lire les certificats et attestations délivrés'),
  ('document.cancel_any',     'document', 'cancel_any',     'Annuler le document délivré par un autre'),
  ('document.view_register',  'document', 'view_register',  'Consulter le registre des documents délivrés');

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('MEDECIN_GENERALISTE', array['document.issue_medical', 'document.issue_presence', 'document.view']),
  ('URGENTISTE',          array['document.issue_medical', 'document.issue_presence', 'document.view']),
  ('CHIRURGIEN',          array['document.issue_medical', 'document.issue_presence', 'document.view']),
  ('ANESTHESISTE',        array['document.issue_medical', 'document.issue_presence', 'document.view']),
  ('GYNECOLOGUE',         array['document.issue_medical', 'document.issue_presence', 'document.view']),
  ('SAGE_FEMME',          array['document.issue_presence', 'document.view']),
  ('INFIRMIER',           array['document.issue_presence', 'document.view']),
  ('AGENT_ACCUEIL',       array['document.issue_presence']),
  ('MEDECIN_CHEF',        array['document.view', 'document.cancel_any', 'document.view_register']),
  ('DIRECTEUR',           array['document.view_register'])
) as v (role_code, perms)
join public.roles r on r.code = v.role_code
join public.permissions p on p.code = any (v.perms);

insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix)
select s.organization_id, s.facility_id, 'MEDICAL_DOCUMENT', 'DOC'
from public.numbering_sequences s where s.document_type = 'CONSULTATION';

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.medical_documents (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid          not null references public.organizations (id),
  facility_id         uuid          not null,
  patient_id          uuid          not null,
  document_number     varchar(30)   not null,
  kind                varchar(20)   not null
                        check (kind in ('GENERAL', 'REST', 'HOSPITALIZATION', 'CARE', 'PRESENCE', 'DEATH')),
  status              varchar(20)   not null default 'ISSUED' check (status in ('ISSUED', 'CANCELLED')),
  -- D'où viennent les faits du document.
  consultation_id     uuid          references public.consultations (id),
  admission_id        uuid          references public.admissions (id),
  encounter_id        uuid          references public.encounters (id),
  -- Tout ce qui s'imprime, figé à la signature (identité, établissement, signataire, faits).
  content             jsonb         not null,
  rest_from           date,
  rest_until          date,
  extends_document_id uuid          references public.medical_documents (id),
  replaces_id         uuid          unique references public.medical_documents (id),
  signed_at           timestamptz   not null default now(),
  signed_by           uuid          not null references public.profiles (id),
  cancelled_at        timestamptz,
  cancelled_by        uuid          references public.profiles (id),
  cancel_reason       varchar(300),
  client_request_id   uuid          not null,
  created_at          timestamptz   not null default now(),
  created_by          uuid          default auth.uid(),
  updated_at          timestamptz   not null default now(),
  updated_by          uuid,
  constraint medical_documents_facility_same_org foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint medical_documents_patient_same_org foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint medical_documents_number_unique unique (facility_id, document_number),
  constraint medical_documents_request_unique unique (signed_by, client_request_id),
  constraint medical_documents_rest check ((kind = 'REST') = (rest_from is not null) and (kind = 'REST') = (rest_until is not null)
                                           and rest_until >= rest_from and (extends_document_id is null or kind = 'REST')),
  constraint medical_documents_cancel_coherent
    check (num_nonnulls(cancelled_at, cancelled_by, cancel_reason) = case when status = 'CANCELLED' then 3 else 0 end)
);
comment on table public.medical_documents is
  'Certificats et attestations délivrés. Écriture par issue_medical_document et cancel_medical_document ; le contenu signé ne change plus.';
create index medical_documents_patient_idx on public.medical_documents (patient_id, signed_at desc);
create index medical_documents_register_idx on public.medical_documents (organization_id, signed_at desc);
create unique index medical_documents_one_death on public.medical_documents (patient_id) where kind = 'DEATH' and status = 'ISSUED';

create table public.medical_document_prints (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid        not null references public.organizations (id),
  facility_id     uuid        not null,
  document_id     uuid        not null references public.medical_documents (id),
  -- REPRINT : la première feuille était ratée.
  kind            varchar(10) not null check (kind in ('ORIGINAL', 'REPRINT', 'DUPLICATE')),
  printed_at      timestamptz not null default now(),
  printed_by      uuid        not null references public.profiles (id),
  constraint medical_document_prints_facility_same_org foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.medical_document_prints is 'Trace de chaque impression d''un certificat ou d''une attestation. Ne se modifie pas.';
create index medical_document_prints_document_idx on public.medical_document_prints (document_id, printed_at);
create unique index medical_document_prints_one_original on public.medical_document_prints (document_id) where kind = 'ORIGINAL';

create function app.guard_medical_document()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_free text[] := array['status', 'cancelled_at', 'cancelled_by', 'cancel_reason', 'updated_at', 'updated_by'];
begin
  if tg_op <> 'UPDATE' or tg_table_name = 'medical_document_prints' then
    raise exception 'Un document délivré et la trace de ses impressions ne s''effacent pas.' using errcode = '22023';
  end if;
  if old.status <> 'ISSUED' or (to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free) then
    raise exception 'Un document signé ne se modifie pas : annulez-le ou remplacez-le.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_medical_document() from public;

create trigger set_created_by before insert on public.medical_documents for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.medical_documents for each row execute function app.set_updated_at();
create trigger assign_number before insert on public.medical_documents
  for each row execute function app.assign_document_number('MEDICAL_DOCUMENT', 'document_number');
create trigger audit after insert or update or delete on public.medical_documents for each row execute function app.audit_row('document');
create trigger guard_document before update or delete on public.medical_documents for each row execute function app.guard_medical_document();
create trigger guard_truncate before truncate on public.medical_documents for each statement execute function app.guard_medical_document();
create trigger audit after insert or update or delete on public.medical_document_prints for each row execute function app.audit_row('document');
create trigger guard_print before update or delete on public.medical_document_prints for each row execute function app.guard_medical_document();
create trigger guard_truncate before truncate on public.medical_document_prints for each statement execute function app.guard_medical_document();

-- L'accueil lit l'attestation de présence, jamais un document médical.
create function app.can_read_document(p_kind text, p_facility_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.has_permission('document.view', p_facility_id)
      or (p_kind = 'PRESENCE' and app.has_permission('document.issue_presence', p_facility_id))
$$;
revoke all on function app.can_read_document(text, uuid) from public, anon;
grant execute on function app.can_read_document(text, uuid) to authenticated;

alter table public.medical_documents enable row level security;
alter table public.medical_document_prints enable row level security;
create policy medical_documents_select on public.medical_documents for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.can_read_document(kind, facility_id));
create policy medical_document_prints_select on public.medical_document_prints for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and exists (select 1 from public.medical_documents d where d.id = document_id));
revoke all on public.medical_documents, public.medical_document_prints from anon;
revoke insert, update, delete on public.medical_documents, public.medical_document_prints from authenticated;
grant select on public.medical_documents, public.medical_document_prints to authenticated;

-- Le journal des actions garde le contenu : même barrière que les documents.
create policy audit_logs_documents on public.audit_logs as restrictive for select to authenticated
  using (module <> 'document' or app.has_scoped_permission('document.view', facility_id));

-- -----------------------------------------------------------------------------
-- Faits lus dans le dossier
-- -----------------------------------------------------------------------------
-- Décès déclaré : où, et à quelle heure quand elle a été notée.
create function app.patient_death(p_patient_id uuid)
returns table (facility_id uuid, died_at timestamptz, arrived_at timestamptz, declared_at timestamptz)
language sql
stable
set search_path = ''
as $$
  select x.facility_id, x.died_at, x.arrived_at, x.declared_at
  from (
    select v.facility_id, v.died_at, v.arrived_at, v.outcome_at as declared_at
    from public.emergency_visits v where v.patient_id = p_patient_id and v.outcome = 'DECEASED'
    union all
    select d.facility_id, d.died_at, a.admitted_at, d.signed_at
    from public.discharges d join public.admissions a on a.id = d.admission_id
    where a.patient_id = p_patient_id and d.status = 'SIGNED' and d.discharge_type = 'DECEASED'
    union all
    -- Maternité et bloc : le décès est noté, pas son heure exacte. Le médecin l'écrit, entre l'arrivée et la déclaration.
    select d.facility_id, null, d.admitted_at, coalesce(d.discharged_at, d.cancelled_at) from public.deliveries d
    where d.patient_id = p_patient_id and (d.discharge_destination = 'DECEASED' or d.cancel_type = 'MATERNAL_DEATH')
    union all
    select n.facility_id, null, n.born_at, n.discharge_at from public.newborns n where n.patient_id = p_patient_id and n.discharge_outcome = 'DECEASED'
    union all
    select s.facility_id, null, s.patient_in_room_at, coalesce(s.closed_at, s.patient_out_room_at)
    from public.surgeries s where s.patient_id = p_patient_id and s.outcome_destination = 'DECEASED'
  ) x
  order by x.died_at nulls last
  limit 1
$$;

-- Dernier examen fait par le signataire pendant un séjour : sa visite, ou la sortie qu'il a signée.
create function app.own_stay_exam(p_admission_id uuid)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select max(x.at) from (
    select v.visited_at as at from public.inpatient_visits v
    where v.admission_id = p_admission_id and v.doctor_id = auth.uid() and v.status = 'RECORDED'
    union all
    select d.signed_at from public.discharges d
    where d.admission_id = p_admission_id and d.doctor_id = auth.uid() and d.status = 'SIGNED'
  ) x
$$;

-- Jours de soins, dits sans détail médical.
create function app.patient_care_days(p_patient_id uuid)
returns table (facility_id uuid, day date, label text)
language sql
stable
set search_path = ''
as $$
  select distinct x.facility_id, (x.at at time zone o.timezone)::date, x.label
  from (
    select c.organization_id, c.facility_id, c.consultation_date as at, 'Consultation' as label
    from public.consultations c where c.patient_id = p_patient_id and c.status = 'SIGNED'
    union all
    select a.organization_id, a.facility_id, a.visited_at, 'Consultation'
    from public.antenatal_visits a where a.patient_id = p_patient_id
    union all
    select s.organization_id, s.facility_id, s.performed_at, 'Soins infirmiers'
    from public.consultation_care_sessions s join public.consultation_cares c on c.id = s.care_id
    where c.patient_id = p_patient_id and s.outcome = 'DONE' and s.status = 'RECORDED'
    union all
    select v.organization_id, v.facility_id, v.care_started_at, 'Prise en charge aux urgences'
    from public.emergency_visits v where v.patient_id = p_patient_id and v.care_started_at is not null
    union all
    -- Accouchement et intervention : libellé neutre, l'acte ne se devine pas.
    select d.organization_id, d.facility_id, d.admitted_at, 'Prise en charge dans l''établissement'
    from public.deliveries d where d.patient_id = p_patient_id and d.status in ('DELIVERED', 'CLOSED')
    union all
    select s.organization_id, s.facility_id, s.patient_in_room_at, 'Prise en charge dans l''établissement'
    from public.surgeries s where s.patient_id = p_patient_id and s.patient_in_room_at is not null and s.status <> 'CANCELLED'
  ) x
  join public.organizations o on o.id = x.organization_id
$$;
revoke all on function app.patient_death(uuid), app.own_stay_exam(uuid), app.patient_care_days(uuid) from public, anon, authenticated;

-- Ce que le formulaire peut proposer : seulement des dates et des lieux, aucun contenu médical.
create function public.document_sources(p_patient_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.current_organization_id();
  v_medical boolean := app.has_permission('document.issue_medical');
  v_patient public.patients;
begin
  if v_org is null or not (v_medical or app.has_permission('document.issue_presence')) then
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
      select jsonb_agg(jsonb_build_object('id', c.id, 'examined_at', c.consultation_date, 'draft', c.status = 'DRAFT') order by c.consultation_date desc)
      from (select * from public.consultations c where c.patient_id = p_patient_id and c.status in ('DRAFT', 'SIGNED')
              and c.doctor_id = auth.uid() and app.has_permission('document.issue_medical', c.facility_id)
            order by c.consultation_date desc limit 20) c), '[]') end,
    'admissions', case when v_medical then coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'admitted_at', a.admitted_at, 'discharged_at', a.discharged_at,
                                          'examined_at', app.own_stay_exam(a.id),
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
    'death', case when v_medical and v_patient.status = 'DECEASED' then (
      select jsonb_build_object('died_at', d.died_at, 'national_id', v_patient.national_id,
        'issued_number', (select m.document_number from public.medical_documents m
                          where m.patient_id = p_patient_id and m.kind = 'DEATH' and m.status = 'ISSUED'))
      from app.patient_death(p_patient_id) d where app.has_permission('document.issue_medical', d.facility_id)) end);
end;
$$;
comment on function public.document_sources is 'Venues, examens, séjours et décès sur lesquels un document peut s''appuyer, selon les droits de la personne.';

-- Un repos déjà prolongé ne disparaît pas sous sa prolongation, qui cite son numéro.
create function app.refuse_if_extended(p_document_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_number text;
begin
  select d.document_number into v_number from public.medical_documents d
  where d.extends_document_id = p_document_id and d.status = 'ISSUED' order by d.signed_at limit 1;
  if v_number is not null then
    raise exception 'Ce repos est prolongé par le certificat % : annulez d''abord la prolongation.', v_number using errcode = '22023';
  end if;
end;
$$;
revoke all on function app.refuse_if_extended(uuid) from public;

-- -----------------------------------------------------------------------------
-- issue_medical_document : relire (p_preview) puis signer
-- -----------------------------------------------------------------------------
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
  p_still_present       boolean     default null
)
returns public.medical_documents
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org        uuid := app.current_organization_id();
  v_permission text := case when p_kind = 'PRESENCE' then 'document.issue_presence' else 'document.issue_medical' end;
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
begin
  if v_org is null or not app.has_permission(v_permission) then
    raise exception 'Vous n''avez pas le droit de délivrer ce document.' using errcode = '42501';
  end if;
  if coalesce(p_kind, '') not in ('GENERAL', 'REST', 'HOSPITALIZATION', 'CARE', 'PRESENCE', 'DEATH') then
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
  if p_kind in ('GENERAL', 'REST') then
    if num_nonnulls(p_consultation_id, p_admission_id) <> 1 then
      raise exception 'Choisissez l''examen sur lequel s''appuie le certificat.' using errcode = '22023';
    end if;
    if p_consultation_id is not null then
      select c.facility_id, c.consultation_date into v_facility, v_exam from public.consultations c
      where c.id = p_consultation_id and c.patient_id = p_patient_id and c.status in ('DRAFT', 'SIGNED') and c.doctor_id = auth.uid();
      if not found then
        raise exception 'Un certificat s''appuie sur votre propre consultation de ce patient.' using errcode = '22023';
      end if;
    else
      select a.facility_id, app.own_stay_exam(a.id) into v_facility, v_exam from public.admissions a
      where a.id = p_admission_id and a.patient_id = p_patient_id and a.admitted_at is not null and a.status <> 'CANCELLED';
      if v_facility is not null and v_exam is null then
        raise exception 'Vous n''avez noté aucune visite pendant ce séjour : notez-la d''abord.' using errcode = '22023';
      end if;
    end if;
    if v_facility is null then
      raise exception 'Cet examen est introuvable pour ce patient.' using errcode = '22023';
    end if;
    v_facts := jsonb_build_object('examined_on', (v_exam at time zone v_tz)::date);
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
                                        encounter_id, content, rest_from, rest_until, extends_document_id, replaces_id, signed_by, client_request_id)
  values (v_org, v_facility, p_patient_id, p_kind,
          case when p_kind in ('GENERAL', 'REST') then p_consultation_id end,
          case when p_kind in ('GENERAL', 'REST', 'HOSPITALIZATION') then p_admission_id end,
          case when p_kind = 'PRESENCE' then p_encounter_id end,
          v_row.content, v_row.rest_from, v_row.rest_until, case when p_kind = 'REST' then p_extends_id end, v_old.id, auth.uid(), p_request_id)
  returning * into v_row;
  perform app.emit_event('document.issued', 'medical_document', v_row.id, v_facility);
  return v_row;
exception when unique_violation then
  get stacked diagnostics v_constraint = constraint_name;
  if v_constraint not in ('medical_documents_one_death', 'medical_documents_replaces_id_key') then
    raise;
  end if;
  -- Deux médecins signent le même certificat de décès au même moment.
  raise exception 'Ce document vient d''être délivré par quelqu''un d''autre. Rechargez la page.' using errcode = '40001';
end;
$$;
comment on function public.issue_medical_document is
  'Délivre un certificat ou une attestation. p_preview : rend le document tel qu''il sera, sans rien enregistrer.';

-- -----------------------------------------------------------------------------
-- Annuler, imprimer, lister
-- -----------------------------------------------------------------------------
create function public.cancel_medical_document(p_document_id uuid, p_reason text)
returns public.medical_documents
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.medical_documents;
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  select d.* into v_row from public.medical_documents d
  where d.id = p_document_id and d.organization_id = app.current_organization_id() for update;
  if not found or not app.can_read_document(v_row.kind, v_row.facility_id) then
    raise exception 'Ce document est introuvable.' using errcode = 'P0002';
  end if;
  if v_row.signed_by is distinct from auth.uid() and not app.has_permission('document.cancel_any', v_row.facility_id) then
    raise exception 'Seuls le signataire et le médecin-chef annulent ce document.' using errcode = '42501';
  end if;
  if v_row.status = 'CANCELLED' then
    raise exception 'Ce document est déjà annulé.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez le motif de l''annulation.' using errcode = '22023';
  end if;
  perform app.refuse_if_extended(v_row.id);
  update public.medical_documents set status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
  where id = v_row.id returning * into v_row;
  perform app.emit_event('document.cancelled', 'medical_document', v_row.id, v_row.facility_id);
  return v_row;
end;
$$;
comment on function public.cancel_medical_document is 'Annule un document délivré, avec un motif : son signataire ou le médecin-chef.';

create function public.record_document_print(p_document_id uuid, p_spoiled boolean default false)
returns public.medical_document_prints
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_doc public.medical_documents;
  v_row public.medical_document_prints;
  v_kind text := 'ORIGINAL';
begin
  -- Verrou : deux impressions en même temps ne donnent pas deux originaux.
  select d.* into v_doc from public.medical_documents d
  where d.id = p_document_id and d.organization_id = app.current_organization_id() for update;
  if not found or not app.can_read_document(v_doc.kind, v_doc.facility_id) then
    raise exception 'Ce document est introuvable.' using errcode = 'P0002';
  end if;
  if v_doc.status <> 'ISSUED' then
    raise exception 'Ce document est annulé : il ne s''imprime plus.' using errcode = '22023';
  end if;
  if exists (select 1 from public.medical_document_prints p where p.document_id = v_doc.id) then
    v_kind := 'DUPLICATE';
    if coalesce(p_spoiled, false) then
      -- Le signataire le jour même, ou la personne qui vient d'imprimer (feuille coincée, impression annulée).
      if not (v_doc.signed_by = auth.uid() and app.org_today(v_doc.organization_id) =
                (select (v_doc.signed_at at time zone o.timezone)::date from public.organizations o where o.id = v_doc.organization_id))
         and not exists (select 1 from (select p.* from public.medical_document_prints p where p.document_id = v_doc.id order by p.printed_at desc limit 1) l
                         where l.printed_by = auth.uid() and l.kind <> 'DUPLICATE' and l.printed_at > now() - interval '15 minutes') then
        raise exception 'Une feuille ratée se refait par le signataire le jour même, ou tout de suite par la personne qui l''a imprimée. Imprimez un duplicata.'
          using errcode = '42501';
      end if;
      v_kind := 'REPRINT';
    end if;
  end if;
  insert into public.medical_document_prints (organization_id, facility_id, document_id, kind, printed_by)
  values (v_doc.organization_id, v_doc.facility_id, v_doc.id, v_kind, auth.uid())
  returning * into v_row;
  return v_row;
end;
$$;
comment on function public.record_document_print is 'Trace une impression, juste avant d''imprimer : original, feuille refaite ou duplicata.';

-- Dossier du patient. L'accueil voit le type, le numéro et la date de tous les documents, sans les ouvrir.
create function public.patient_documents(p_patient_id uuid)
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
  select d.id, d.document_number::text, d.kind::text, d.status::text, d.signed_at, d.content -> 'signer' ->> 'name',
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
comment on function public.patient_documents is 'Documents délivrés à un patient, sans leur contenu ; can_open : la personne peut les lire.';

-- Registre : le directeur voit le nombre, le type et le signataire ; le nom du patient reste aux soignants.
create function public.document_register(p_from date, p_to date)
returns table (
  id uuid, document_number text, kind text, status text, signed_at timestamptz, signer_name text,
  facility_name text, prints integer, patient_name text, can_open boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text;
begin
  if not app.has_permission('document.view_register') then
    raise exception 'Vous n''avez pas le droit de consulter le registre des documents.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then
    raise exception 'Choisissez une période d''un an au plus.' using errcode = '22023';
  end if;
  select o.timezone into v_tz from public.organizations o where o.id = app.current_organization_id();
  return query
  select d.id, d.document_number::text, d.kind::text, d.status::text, d.signed_at, d.content -> 'signer' ->> 'name', f.name::text,
         (select count(*)::integer from public.medical_document_prints p where p.document_id = d.id),
         case when app.has_permission('document.view', d.facility_id)
              then (d.content -> 'patient' ->> 'last_name') || ' ' || (d.content -> 'patient' ->> 'first_name') end,
         app.has_permission('document.view', d.facility_id)
  from public.medical_documents d join public.facilities f on f.id = d.facility_id
  where d.organization_id = app.current_organization_id() and app.has_permission('document.view_register', d.facility_id)
    and d.signed_at >= p_from::timestamp at time zone v_tz and d.signed_at < (p_to + 1)::timestamp at time zone v_tz
  order by d.signed_at desc;
end;
$$;
comment on function public.document_register is 'Registre des documents délivrés (document.view_register), sans contenu médical.';

-- Décès déclaré par erreur, puis corrigé : son certificat ne vaut plus rien. Si le décès reste déclaré ailleurs,
-- seul un certificat qui dit la même heure et le même lieu reste valable.
create function app.cancel_death_certificate(p_patient_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.medical_documents;
begin
  update public.medical_documents d
  set status = 'CANCELLED', cancelled_at = now(), cancelled_by = coalesce(auth.uid(), d.signed_by),
      cancel_reason = 'Décès déclaré par erreur, corrigé dans le dossier'
  where d.patient_id = p_patient_id and d.kind = 'DEATH' and d.status = 'ISSUED'
    and not exists (select 1 from app.patient_death(p_patient_id) x where x.facility_id = d.facility_id
                      and coalesce(x.died_at, (d.content -> 'facts' ->> 'died_at')::timestamptz) = (d.content -> 'facts' ->> 'died_at')::timestamptz)
  returning * into v_row;
  if v_row.id is not null then
    perform app.emit_event('document.cancelled', 'medical_document', v_row.id, v_row.facility_id);
  end if;
end;
$$;
revoke all on function app.cancel_death_certificate(uuid) from public;

create or replace function app.reactivate_patient(p_patient_id uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_place text := app.declared_death_place(p_patient_id);
begin
  if v_place is null then
    update public.patients set status = 'ACTIVE' where id = p_patient_id and status = 'DECEASED';
    update public.pregnancies
    set status = 'ONGOING', end_type = null, end_reason = null, ended_at = null, ended_by = null
    where patient_id = p_patient_id and status = 'ENDED' and end_type = 'MATERNAL_DEATH';
  end if;
  perform app.cancel_death_certificate(p_patient_id);
  return jsonb_build_object('still_declared', v_place);
end;
$$;

-- Un document délivré garde sa source : on l'annule avant d'abandonner la consultation ou d'annuler l'installation.
create function app.keep_document_source()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_number text;
begin
  select d.document_number into v_number from public.medical_documents d
  where d.status = 'ISSUED' and new.id = case tg_table_name when 'consultations' then d.consultation_id else d.admission_id end
  order by d.signed_at limit 1;
  if v_number is not null then
    raise exception 'Le document % s''appuie sur cette page du dossier : annulez-le d''abord.', v_number using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.keep_document_source() from public;
create index medical_documents_consultation_idx on public.medical_documents (consultation_id) where consultation_id is not null;
create index medical_documents_admission_idx on public.medical_documents (admission_id) where admission_id is not null;
create trigger keep_document_source before update of status on public.consultations
  for each row when (new.status = 'ABANDONED' and old.status <> 'ABANDONED') execute function app.keep_document_source();
create trigger keep_document_source before update on public.admissions
  for each row when (old.admitted_at is not null and (new.admitted_at is null or (new.status = 'CANCELLED' and old.status <> 'CANCELLED')))
  execute function app.keep_document_source();

revoke all on function
  public.document_sources(uuid), public.cancel_medical_document(uuid, text), public.record_document_print(uuid, boolean),
  public.patient_documents(uuid), public.document_register(date, date),
  public.issue_medical_document(uuid, text, uuid, boolean, uuid, uuid, uuid, text, text, boolean, date, integer, uuid, boolean,
                                date, date, timestamptz, timestamptz, boolean, uuid, text, boolean)
  from public, anon;
grant execute on function
  public.document_sources(uuid), public.cancel_medical_document(uuid, text), public.record_document_print(uuid, boolean),
  public.patient_documents(uuid), public.document_register(date, date),
  public.issue_medical_document(uuid, text, uuid, boolean, uuid, uuid, uuid, text, text, boolean, date, integer, uuid, boolean,
                                date, date, timestamptz, timestamptz, boolean, uuid, text, boolean)
  to authenticated;
