-- =============================================================================
-- Bloc opératoire (note de conception du 13/12/2026, décisions de Richo) :
--   * 5 salles d'opération de démonstration, catalogue des interventions relié au catalogue
--     des prix (forfait par acte, facturation dans une PR suivante) ;
--   * césarienne par le chirurgien seulement (seul rôle à détenir surgery.sign) ;
--   * check-list de sécurité OBLIGATOIRE : pas d'anesthésie sans « avant l'anesthésie »,
--     pas d'incision sans « avant l'incision », pas de sortie de salle sans « avant la sortie » ;
--   * pas d'INFIRMIER pour l'instant : un aide ou un infirmier sans compte s'inscrit par son nom.
-- Parcours : REQUESTED → SCHEDULED → IN_PROGRESS → COMPLETED → CLOSED (feuille d'anesthésie et
-- compte rendu signés), ou CANCELLED avant le début. Les documents signés ne changent plus :
-- on les complète par un avenant. Écriture uniquement par les fonctions ci-dessous.
-- Choix provisoires (registre des questions) : l'anesthésiste est obligatoire à la
-- programmation ; ni le chirurgien ni le patient ne peuvent être dans deux salles à la fois ;
-- une intervention interrompue en salle se termine par abort_surgery (motif obligatoire).
-- Les événements (domain_events, lisibles par tout l'établissement) ne portent que des identifiants.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Référentiels : salles et catalogue des interventions
-- -----------------------------------------------------------------------------
create table public.operating_rooms (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  code            varchar(20)  not null check (code ~ '^[A-Z][A-Z0-9_-]*$'),
  name            varchar(100) not null check (btrim(name) <> ''),
  is_active       boolean      not null default true,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint operating_rooms_code_unique unique (facility_id, code),
  constraint operating_rooms_same_scope unique (id, facility_id),
  constraint operating_rooms_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.operating_rooms is 'Salles d''opération d''un établissement.';

create table public.surgical_procedures (
  id                       uuid primary key default gen_random_uuid(),
  organization_id          uuid         not null references public.organizations (id),
  code                     varchar(30)  not null check (code ~ '^[A-Z][A-Z0-9_-]*$'),
  name                     varchar(150) not null check (btrim(name) <> ''),
  specialty                varchar(50)  not null,
  default_duration_minutes smallint     not null default 60 check (default_duration_minutes between 15 and 720),
  is_caesarean             boolean      not null default false,
  -- Prix du forfait : lu dans le catalogue des prix (facturation au forfait, PR suivante).
  service_catalog_id       uuid,
  is_active                boolean      not null default true,
  created_at               timestamptz  not null default now(),
  created_by               uuid         default auth.uid(),
  updated_at               timestamptz  not null default now(),
  updated_by               uuid,
  constraint surgical_procedures_code_unique unique (organization_id, code),
  constraint surgical_procedures_same_org unique (id, organization_id),
  constraint surgical_procedures_catalog_same_org
    foreign key (service_catalog_id, organization_id) references public.service_catalog (id, organization_id)
);
comment on table public.surgical_procedures is 'Catalogue des interventions ; le prix du forfait vient du catalogue des prix (service_catalog).';

-- -----------------------------------------------------------------------------
-- Intervention
-- -----------------------------------------------------------------------------
create table public.surgeries (
  id                       uuid primary key default gen_random_uuid(),
  organization_id          uuid          not null references public.organizations (id),
  facility_id              uuid          not null,
  patient_id               uuid          not null,
  -- Venue pendant laquelle l'intervention a été demandée (facultative).
  encounter_id             uuid,
  surgery_number           varchar(30)   not null,
  procedure_id             uuid          not null,
  indication               varchar(500)  not null check (btrim(indication) <> ''),
  request_notes            varchar(1000),
  urgency                  varchar(20)   not null check (urgency in ('ELECTIVE', 'URGENT', 'EMERGENCY')),
  status                   varchar(20)   not null default 'REQUESTED'
                             check (status in ('REQUESTED', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'CANCELLED')),
  requested_by             uuid          not null references public.profiles (id),
  requested_at             timestamptz   not null default now(),
  -- Programmation
  operating_room_id        uuid,
  planned_start_at         timestamptz,
  planned_duration_minutes smallint      check (planned_duration_minutes between 15 and 720),
  surgeon_id               uuid          references public.profiles (id),
  anesthetist_id           uuid          references public.profiles (id),
  scheduled_by             uuid          references public.profiles (id),
  scheduled_at             timestamptz,
  -- Heures clés
  patient_in_room_at       timestamptz,
  anesthesia_start_at      timestamptz,
  incision_at              timestamptz,
  closure_at               timestamptz,
  patient_out_room_at      timestamptz,
  outcome_destination      varchar(20)   check (outcome_destination in ('WARD', 'HOME', 'ICU', 'TRANSFER', 'DECEASED')),
  -- Intervention interrompue en salle (abort_surgery) : motif obligatoire.
  aborted_reason           varchar(200),
  closed_at                timestamptz,
  cancel_reason            varchar(200),
  cancelled_at             timestamptz,
  cancelled_by             uuid          references public.profiles (id),
  created_at               timestamptz   not null default now(),
  created_by               uuid          default auth.uid(),
  updated_at               timestamptz   not null default now(),
  updated_by               uuid,
  constraint surgeries_number_unique unique (organization_id, surgery_number),
  constraint surgeries_same_scope unique (id, facility_id, organization_id),
  constraint surgeries_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint surgeries_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint surgeries_encounter_coherent
    foreign key (encounter_id, facility_id, patient_id) references public.encounters (id, facility_id, patient_id),
  constraint surgeries_procedure_same_org
    foreign key (procedure_id, organization_id) references public.surgical_procedures (id, organization_id),
  constraint surgeries_room_same_facility
    foreign key (operating_room_id, facility_id) references public.operating_rooms (id, facility_id),
  -- Une intervention programmée a tout ce qu'il faut : salle, horaire, durée, chirurgien, anesthésiste.
  constraint surgeries_schedule_complete check (
    status in ('REQUESTED', 'CANCELLED')
    or num_nonnulls(operating_room_id, planned_start_at, planned_duration_minutes, surgeon_id,
                    anesthetist_id, scheduled_by, scheduled_at) = 7),
  constraint surgeries_started_coherent
    check ((status in ('IN_PROGRESS', 'COMPLETED', 'CLOSED')) = (patient_in_room_at is not null)),
  constraint surgeries_completed_coherent
    check ((status in ('COMPLETED', 'CLOSED'))
           = (patient_out_room_at is not null and outcome_destination is not null)),
  constraint surgeries_closed_coherent check ((status = 'CLOSED') = (closed_at is not null)),
  constraint surgeries_cancel_coherent
    check ((status = 'CANCELLED') = (cancel_reason is not null and cancelled_at is not null and cancelled_by is not null)),
  constraint surgeries_times_order check (
    (anesthesia_start_at is null or anesthesia_start_at >= patient_in_room_at)
    and (incision_at is null or incision_at >= coalesce(anesthesia_start_at, patient_in_room_at))
    and (closure_at is null or closure_at >= incision_at)
    and (patient_out_room_at is null
         or patient_out_room_at >= coalesce(closure_at, incision_at, anesthesia_start_at, patient_in_room_at))),
  -- Sortie de salle normale : après la fermeture ; sinon, l'intervention a été interrompue.
  constraint surgeries_out_coherent
    check (patient_out_room_at is null or closure_at is not null or aborted_reason is not null)
);
comment on table public.surgeries is 'Intervention chirurgicale (numéro INT) : demande, programmation, déroulé, clôture.';
comment on column public.surgeries.status is 'REQUESTED → SCHEDULED → IN_PROGRESS → COMPLETED → CLOSED ; CANCELLED avant le début.';

create index surgeries_patient_idx on public.surgeries (patient_id, requested_at desc);
create index surgeries_facility_status_idx on public.surgeries (facility_id, status);
create index surgeries_room_planning_idx on public.surgeries (operating_room_id, planned_start_at)
  where status in ('SCHEDULED', 'IN_PROGRESS');
create index surgeries_surgeon_idx on public.surgeries (surgeon_id, planned_start_at);

create table public.surgery_team_members (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  surgery_id      uuid         not null,
  team_role       varchar(20)  not null check (team_role in ('SURGEON', 'ASSISTANT', 'ANESTHETIST', 'NURSE', 'OTHER')),
  user_id         uuid         references public.profiles (id),
  -- Personne sans compte (aide, infirmier de bloc…), inscrite par son nom.
  external_name   varchar(100),
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint surgery_team_members_surgery
    foreign key (surgery_id, facility_id, organization_id)
    references public.surgeries (id, facility_id, organization_id) on delete cascade,
  constraint surgery_team_members_one_source check (num_nonnulls(user_id, external_name) = 1),
  constraint surgery_team_members_user_unique unique (surgery_id, user_id),
  -- Chirurgien et anesthésiste sont toujours des comptes (ceux de l'intervention).
  constraint surgery_team_members_lead_has_account
    check (team_role not in ('SURGEON', 'ANESTHETIST') or user_id is not null)
);
comment on table public.surgery_team_members is 'Équipe opératoire : chirurgien et anesthésiste (comptes), aides et autres (compte ou nom).';
create unique index surgery_team_members_one_surgeon on public.surgery_team_members (surgery_id) where team_role = 'SURGEON';
create unique index surgery_team_members_one_anesthetist on public.surgery_team_members (surgery_id)
  where team_role = 'ANESTHETIST';
create index surgery_team_members_user_idx on public.surgery_team_members (user_id);

-- -----------------------------------------------------------------------------
-- Consultation pré-anesthésique (plusieurs possibles : la plus récente compte)
-- -----------------------------------------------------------------------------
create table public.anesthesia_assessments (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid          not null references public.organizations (id),
  facility_id        uuid          not null,
  surgery_id         uuid          not null,
  anesthetist_id     uuid          not null references public.profiles (id),
  -- clock_timestamp : deux consultations de la même transaction restent ordonnées.
  assessed_at        timestamptz   not null default clock_timestamp(),
  asa_class          smallint      not null check (asa_class between 1 and 6),
  mallampati         smallint      check (mallampati between 1 and 4),
  allergies          varchar(500),
  medical_history    varchar(2000),
  current_treatments varchar(1000),
  airway_notes       varchar(1000),
  fasting_confirmed  boolean       not null,
  decision           varchar(20)   not null check (decision in ('FIT', 'UNFIT', 'DEFERRED')),
  decision_notes     varchar(1000),
  created_at         timestamptz   not null default now(),
  created_by         uuid          default auth.uid(),
  updated_at         timestamptz   not null default now(),
  updated_by         uuid,
  constraint anesthesia_assessments_surgery
    foreign key (surgery_id, facility_id, organization_id)
    references public.surgeries (id, facility_id, organization_id),
  constraint anesthesia_assessments_reason_if_not_fit
    check (decision = 'FIT' or decision_notes is not null)
);
comment on table public.anesthesia_assessments is 'Consultation pré-anesthésique, signée à l''enregistrement (ASA, Mallampati, jeûne, décision). La plus récente compte.';
create index anesthesia_assessments_surgery_idx on public.anesthesia_assessments (surgery_id, assessed_at desc);

-- -----------------------------------------------------------------------------
-- Check-list de sécurité (OMS) : trois temps, chacun une seule fois
-- -----------------------------------------------------------------------------
create table public.surgical_safety_checks (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid          not null references public.organizations (id),
  facility_id     uuid          not null,
  surgery_id      uuid          not null,
  phase           varchar(20)   not null check (phase in ('SIGN_IN', 'TIME_OUT', 'SIGN_OUT')),
  items           jsonb         not null check (jsonb_typeof(items) = 'object'),
  notes           varchar(1000),
  completed_by    uuid          not null references public.profiles (id),
  completed_at    timestamptz   not null default now(),
  created_at      timestamptz   not null default now(),
  created_by      uuid          default auth.uid(),
  updated_at      timestamptz   not null default now(),
  updated_by      uuid,
  constraint surgical_safety_checks_surgery
    foreign key (surgery_id, facility_id, organization_id)
    references public.surgeries (id, facility_id, organization_id),
  constraint surgical_safety_checks_phase_unique unique (surgery_id, phase)
);
comment on table public.surgical_safety_checks is 'Check-list OMS : SIGN_IN (avant l''anesthésie), TIME_OUT (avant l''incision), SIGN_OUT (avant la sortie de salle).';

-- -----------------------------------------------------------------------------
-- Feuille d'anesthésie et compte rendu opératoire (brouillon puis signature)
-- -----------------------------------------------------------------------------
create table public.anesthesia_records (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid          not null references public.organizations (id),
  facility_id      uuid          not null,
  surgery_id       uuid          not null,
  anesthetist_id   uuid          not null references public.profiles (id),
  anesthesia_type  varchar(20)   check (anesthesia_type in ('GENERAL', 'SPINAL', 'EPIDURAL', 'LOCAL', 'SEDATION')),
  drugs            varchar(4000),
  fluids           varchar(2000),
  monitoring_notes varchar(4000),
  incidents        varchar(2000),
  blood_loss_ml    integer       check (blood_loss_ml between 0 and 20000),
  status           varchar(20)   not null default 'DRAFT' check (status in ('DRAFT', 'SIGNED')),
  signed_at        timestamptz,
  signed_by        uuid          references public.profiles (id),
  created_at       timestamptz   not null default now(),
  created_by       uuid          default auth.uid(),
  updated_at       timestamptz   not null default now(),
  updated_by       uuid,
  constraint anesthesia_records_surgery_unique unique (surgery_id),
  constraint anesthesia_records_surgery
    foreign key (surgery_id, facility_id, organization_id)
    references public.surgeries (id, facility_id, organization_id),
  constraint anesthesia_records_signed_coherent
    check ((status = 'SIGNED') = (signed_at is not null) and (status = 'SIGNED') = (signed_by is not null)),
  -- Contenu exigé à la signature : contrôlé par sign_anesthesia_record (une intervention
  -- interrompue avant l'anesthésie a une feuille sans médicament).
  constraint anesthesia_records_signed_type
    check (status = 'DRAFT' or anesthesia_type is not null or drugs is null)
);
comment on table public.anesthesia_records is 'Feuille d''anesthésie (une par intervention), signée par l''anesthésiste de l''intervention.';

create table public.operative_reports (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid          not null references public.organizations (id),
  facility_id           uuid          not null,
  surgery_id            uuid          not null,
  surgeon_id            uuid          not null references public.profiles (id),
  procedure_performed   varchar(500),
  findings              varchar(4000),
  technique             varchar(8000),
  complications         varchar(2000),
  specimens             varchar(1000),
  postoperative_orders  varchar(4000),
  status                varchar(20)   not null default 'DRAFT' check (status in ('DRAFT', 'SIGNED')),
  signed_at             timestamptz,
  signed_by             uuid          references public.profiles (id),
  created_at            timestamptz   not null default now(),
  created_by            uuid          default auth.uid(),
  updated_at            timestamptz   not null default now(),
  updated_by            uuid,
  constraint operative_reports_surgery_unique unique (surgery_id),
  constraint operative_reports_surgery
    foreign key (surgery_id, facility_id, organization_id)
    references public.surgeries (id, facility_id, organization_id),
  constraint operative_reports_signed_coherent
    check ((status = 'SIGNED') = (signed_at is not null) and (status = 'SIGNED') = (signed_by is not null)),
  constraint operative_reports_signed_complete
    check (status = 'DRAFT' or (procedure_performed is not null and technique is not null))
);
comment on table public.operative_reports is 'Compte rendu opératoire (un par intervention), signé par le chirurgien de l''intervention.';

create table public.surgery_addenda (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid          not null references public.organizations (id),
  facility_id     uuid          not null,
  surgery_id      uuid          not null,
  document        varchar(20)   not null check (document in ('OPERATIVE_REPORT', 'ANESTHESIA_RECORD')),
  author_id       uuid          not null references public.profiles (id),
  content         varchar(4000) not null check (btrim(content) <> ''),
  created_at      timestamptz   not null default now(),
  created_by      uuid          default auth.uid(),
  updated_at      timestamptz   not null default now(),
  updated_by      uuid,
  constraint surgery_addenda_surgery
    foreign key (surgery_id, facility_id, organization_id)
    references public.surgeries (id, facility_id, organization_id)
);
comment on table public.surgery_addenda is 'Avenants datés au compte rendu ou à la feuille d''anesthésie signés (jamais modifiés ni effacés).';
create index surgery_addenda_surgery_idx on public.surgery_addenda (surgery_id, created_at);

-- -----------------------------------------------------------------------------
-- Déclencheurs : created_by, updated_at, numéro INT, audit (module « surgery »)
-- -----------------------------------------------------------------------------
create trigger set_created_by before insert on public.operating_rooms for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.operating_rooms for each row execute function app.set_updated_at();
create trigger set_created_by before insert on public.surgical_procedures for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.surgical_procedures for each row execute function app.set_updated_at();

create trigger assign_number before insert on public.surgeries
  for each row execute function app.assign_document_number('SURGERY', 'surgery_number');

do $$
declare
  t text;
begin
  foreach t in array array['surgeries', 'surgery_team_members', 'anesthesia_assessments', 'surgical_safety_checks',
                           'anesthesia_records', 'operative_reports', 'surgery_addenda'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
    execute format('create trigger set_updated_at before update on public.%I
                      for each row execute function app.set_updated_at()', t);
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(''surgery'')', t);
  end loop;
end;
$$;

-- Verrou en base, quel que soit le chemin (fonction future, service_role…) :
--   * une intervention terminée par CLOSED ou CANCELLED ne change plus ; jamais effacée ;
--   * consultation pré-anesthésique, check-list et avenants : ni modifiés ni effacés ;
--   * feuille d'anesthésie et compte rendu signés : figés (seul DRAFT → SIGNED est permis) ;
--   * l'équipe ne change plus une fois l'intervention terminée.
create or replace function app.guard_surgery()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'Les données du bloc opératoire ne s''effacent pas en masse.' using errcode = '22023';
  end if;
  if tg_table_name = 'surgeries' then
    if tg_op = 'DELETE' then
      raise exception 'Une intervention ne s''efface pas : annulez-la.' using errcode = '22023';
    end if;
    if old.status in ('CLOSED', 'CANCELLED') then
      raise exception 'Cette intervention est close ou annulée : ajoutez un avenant.' using errcode = '22023';
    end if;
    return new;
  end if;
  if tg_table_name in ('anesthesia_assessments', 'surgical_safety_checks', 'surgery_addenda') then
    if tg_op <> 'INSERT' then
      raise exception 'Ce document est signé : il ne se modifie pas.' using errcode = '22023';
    end if;
    return new;
  end if;
  if tg_table_name in ('anesthesia_records', 'operative_reports') then
    if tg_op = 'DELETE' or old.status = 'SIGNED' then
      raise exception 'Ce document est signé : ajoutez un avenant.' using errcode = '22023';
    end if;
    return new;
  end if;
  -- surgery_team_members
  select s.status into v_status from public.surgeries s
  where s.id = coalesce(new.surgery_id, old.surgery_id);
  if v_status in ('COMPLETED', 'CLOSED', 'CANCELLED') then
    raise exception 'L''équipe d''une intervention terminée ne change plus.' using errcode = '22023';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
revoke all on function app.guard_surgery() from public;

do $$
declare
  t text;
begin
  foreach t in array array['surgeries', 'surgery_team_members', 'anesthesia_assessments', 'surgical_safety_checks',
                           'anesthesia_records', 'operative_reports', 'surgery_addenda'] loop
    execute format('create trigger guard_surgery before %s on public.%I
                      for each row execute function app.guard_surgery()',
                   case when t = 'surgery_team_members' then 'insert or update or delete' else 'update or delete' end, t);
    execute format('create trigger guard_truncate before truncate on public.%I
                      for each statement execute function app.guard_surgery()', t);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Droits : lecture seule ; déroulé et compte rendu = surgery.view ; documents
-- d'anesthésie = anesthesia.view.
-- -----------------------------------------------------------------------------
alter table public.operating_rooms enable row level security;
alter table public.surgical_procedures enable row level security;
alter table public.surgeries enable row level security;
alter table public.surgery_team_members enable row level security;
alter table public.anesthesia_assessments enable row level security;
alter table public.surgical_safety_checks enable row level security;
alter table public.anesthesia_records enable row level security;
alter table public.operative_reports enable row level security;
alter table public.surgery_addenda enable row level security;

create policy operating_rooms_select on public.operating_rooms
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('surgery.view', facility_id));
create policy surgical_procedures_select on public.surgical_procedures
  for select to authenticated
  using (organization_id = (select app.current_organization_id()));
create policy surgeries_select on public.surgeries
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('surgery.view', facility_id));
create policy surgery_team_members_select on public.surgery_team_members
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('surgery.view', facility_id));
create policy surgical_safety_checks_select on public.surgical_safety_checks
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('surgery.view', facility_id));
create policy operative_reports_select on public.operative_reports
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('surgery.view', facility_id));
create policy anesthesia_assessments_select on public.anesthesia_assessments
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('anesthesia.view', facility_id));
create policy anesthesia_records_select on public.anesthesia_records
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('anesthesia.view', facility_id));
-- Un avenant se lit avec le document qu'il complète.
create policy surgery_addenda_select on public.surgery_addenda
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission(case document when 'ANESTHESIA_RECORD' then 'anesthesia.view' else 'surgery.view' end,
                                facility_id));

revoke all on public.operating_rooms, public.surgical_procedures, public.surgeries, public.surgery_team_members,
  public.anesthesia_assessments, public.surgical_safety_checks, public.anesthesia_records, public.operative_reports,
  public.surgery_addenda from anon;
revoke insert, update, delete on public.operating_rooms, public.surgical_procedures, public.surgeries,
  public.surgery_team_members, public.anesthesia_assessments, public.surgical_safety_checks, public.anesthesia_records,
  public.operative_reports, public.surgery_addenda from authenticated;
grant select on public.operating_rooms, public.surgical_procedures, public.surgeries, public.surgery_team_members,
  public.anesthesia_assessments, public.surgical_safety_checks, public.anesthesia_records, public.operative_reports,
  public.surgery_addenda to authenticated;

-- Journal d'audit : le bloc n'y est visible qu'avec surgery.view (et anesthesia.view pour l'anesthésie).
drop policy audit_logs_select on public.audit_logs;
create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_scoped_permission('audit.view', facility_id)
         and (module not in ('patient', 'queue') or (select app.has_permission('patient.view')))
         and (module <> 'vitals' or app.has_scoped_permission('vitals.view', facility_id))
         and (module <> 'billing' or app.has_scoped_permission('billing.view', facility_id))
         and (table_name <> 'payments' or app.has_scoped_permission('payment.view', facility_id))
         and (module <> 'consultation' or app.has_scoped_permission('consultation.view', facility_id))
         and (module <> 'surgery' or app.has_scoped_permission('surgery.view', facility_id))
         and (table_name not in ('anesthesia_assessments', 'anesthesia_records')
              or app.has_scoped_permission('anesthesia.view', facility_id)));

-- -----------------------------------------------------------------------------
-- Aides internes
-- -----------------------------------------------------------------------------

-- Un AUTRE utilisateur (actif, de mon organisation) a-t-il la permission sur cet établissement ?
create or replace function app.user_has_permission(p_user_id uuid, p_permission text, p_facility_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id and r.is_active
    join public.profiles p on p.id = ur.user_id and p.status = 'ACTIVE'
    join public.role_permissions rp on rp.role_id = r.id
    join public.permissions pm on pm.id = rp.permission_id
    left join public.facilities f on f.id = ur.facility_id
    where ur.user_id = p_user_id
      and p.organization_id = app.current_organization_id()
      and pm.code = p_permission
      and ur.status = 'ACTIVE'
      and ur.valid_from <= now()
      and (ur.valid_to is null or ur.valid_to > now())
      and (ur.facility_id is null or (ur.facility_id = p_facility_id and f.status = 'ACTIVE'))
  )
$$;
revoke all on function app.user_has_permission(uuid, text, uuid) from public;

-- Intervention verrouillée, avec contrôle d'organisation, d'établissement et de permission.
create or replace function app.lock_surgery(p_surgery_id uuid, p_permission text, p_denied text)
returns public.surgeries
language plpgsql
set search_path = ''
as $$
declare
  v_row public.surgeries;
begin
  select s.* into v_row from public.surgeries s
  where s.id = p_surgery_id and s.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Cette intervention est introuvable.' using errcode = 'P0002';
  end if;
  if v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission(p_permission, v_row.facility_id) then
    raise exception '%', p_denied using errcode = '42501';
  end if;
  select s.* into v_row from public.surgeries s where s.id = p_surgery_id for update;
  return v_row;
end;
$$;
revoke all on function app.lock_surgery(uuid, text, text) from public;

-- L'utilisateur connecté fait-il partie de l'équipe (avec un compte) ?
create or replace function app.is_surgery_team_member(p_surgery_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.surgery_team_members m
                 where m.surgery_id = p_surgery_id and m.user_id = auth.uid())
$$;
revoke all on function app.is_surgery_team_member(uuid) from public;

-- Éléments obligatoires de chaque temps de la check-list (OMS). Valeur « YES » ; « NA »
-- (sans objet) seulement pour les éléments qui le permettent.
create or replace function app.safety_check_items(p_phase text)
returns table (item text, allows_na boolean)
language sql
immutable
set search_path = ''
as $$
  select i.item, i.allows_na from (values
    ('SIGN_IN',  'identity_confirmed',              false),
    ('SIGN_IN',  'site_marked',                     true),
    ('SIGN_IN',  'consent_signed',                  false),
    ('SIGN_IN',  'anesthesia_safety_check',         false),
    ('SIGN_IN',  'pulse_oximeter_working',          false),
    ('SIGN_IN',  'allergies_checked',               false),
    ('SIGN_IN',  'airway_risk_prepared',            false),
    ('SIGN_IN',  'blood_loss_risk_prepared',        false),
    ('TIME_OUT', 'team_introduced',                 false),
    ('TIME_OUT', 'patient_procedure_site_confirmed', false),
    ('TIME_OUT', 'antibiotic_prophylaxis',          true),
    ('TIME_OUT', 'critical_events_reviewed',        false),
    ('TIME_OUT', 'imaging_displayed',               true),
    ('SIGN_OUT', 'procedure_recorded',              false),
    ('SIGN_OUT', 'counts_correct',                  false),
    ('SIGN_OUT', 'specimens_labelled',              true),
    ('SIGN_OUT', 'equipment_problems_addressed',    false),
    ('SIGN_OUT', 'recovery_concerns_reviewed',      false)
  ) as i(phase, item, allows_na)
  where i.phase = p_phase
$$;
revoke all on function app.safety_check_items(text) from public;
grant execute on function app.safety_check_items(text) to authenticated, service_role;

-- Équipe complémentaire (aides, infirmiers, autres) : liste JSON [{ "role", "user_id" | "name" }].
create or replace function app.replace_surgery_team(p_surgery public.surgeries, p_team jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_member jsonb;
  v_role   text;
  v_user   uuid;
  v_name   text;
begin
  if coalesce(jsonb_typeof(p_team), 'null') not in ('array', 'null') then
    raise exception 'Équipe : liste attendue.' using errcode = '22023';
  end if;
  if jsonb_array_length(coalesce(p_team, '[]')) > 10 then
    raise exception 'Équipe : 10 personnes au plus en plus du chirurgien et de l''anesthésiste.' using errcode = '22023';
  end if;
  delete from public.surgery_team_members where surgery_id = p_surgery.id;
  insert into public.surgery_team_members (organization_id, facility_id, surgery_id, team_role, user_id)
  values (p_surgery.organization_id, p_surgery.facility_id, p_surgery.id, 'SURGEON', p_surgery.surgeon_id),
         (p_surgery.organization_id, p_surgery.facility_id, p_surgery.id, 'ANESTHETIST', p_surgery.anesthetist_id);
  for v_member in select * from jsonb_array_elements(coalesce(p_team, '[]')) loop
    if jsonb_typeof(v_member) <> 'object' then
      raise exception 'Équipe : membre invalide.' using errcode = '22023';
    end if;
    v_role := app.json_text(v_member, 'role', 20, 'Rôle dans l''équipe');
    if v_role is null or v_role not in ('ASSISTANT', 'NURSE', 'OTHER') then
      raise exception 'Rôle dans l''équipe : aide, infirmier ou autre.' using errcode = '22023';
    end if;
    v_user := app.json_uuid(v_member, 'user_id', 'Membre de l''équipe');
    v_name := app.json_text(v_member, 'name', 100, 'Nom du membre de l''équipe');
    if num_nonnulls(v_user, v_name) <> 1 then
      raise exception 'Équipe : choisissez un compte OU écrivez un nom.' using errcode = '22023';
    end if;
    if v_user is not null and not app.user_has_permission(v_user, 'surgery.view', p_surgery.facility_id) then
      raise exception 'Équipe : ce compte n''a pas accès au bloc de l''établissement.' using errcode = '22023';
    end if;
    if v_user in (p_surgery.surgeon_id, p_surgery.anesthetist_id)
       or exists (select 1 from public.surgery_team_members m where m.surgery_id = p_surgery.id and m.user_id = v_user) then
      raise exception 'Équipe : une même personne figure deux fois.' using errcode = '22023';
    end if;
    insert into public.surgery_team_members (organization_id, facility_id, surgery_id, team_role, user_id, external_name)
    values (p_surgery.organization_id, p_surgery.facility_id, p_surgery.id, v_role, v_user, v_name);
  end loop;
end;
$$;
revoke all on function app.replace_surgery_team(public.surgeries, jsonb) from public;

-- Les deux documents signés ? L'intervention est alors close.
create or replace function app.close_surgery_if_complete(p_surgery_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_row public.surgeries;
begin
  if exists (select 1 from public.anesthesia_records a where a.surgery_id = p_surgery_id and a.status = 'SIGNED')
     and exists (select 1 from public.operative_reports r where r.surgery_id = p_surgery_id and r.status = 'SIGNED') then
    update public.surgeries set status = 'CLOSED', closed_at = now()
    where id = p_surgery_id and status = 'COMPLETED'
    returning * into v_row;
    if found then
      perform app.emit_event('surgery.closed', 'surgery', v_row.id, v_row.facility_id, '{}'::jsonb);
    end if;
  end if;
end;
$$;
revoke all on function app.close_surgery_if_complete(uuid) from public;

-- Sortie de salle avec la destination « décédé » : le dossier du patient passe à DECEASED.
create or replace function app.mark_patient_deceased(p_surgery public.surgeries)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_surgery.outcome_destination = 'DECEASED' then
    update public.patients set status = 'DECEASED' where id = p_surgery.patient_id and status <> 'DECEASED';
  end if;
end;
$$;
revoke all on function app.mark_patient_deceased(public.surgeries) from public;

-- -----------------------------------------------------------------------------
-- request_surgery : un médecin, un chirurgien, une sage-femme ou un gynécologue demande
-- une intervention (césarienne comprise).
-- -----------------------------------------------------------------------------
create or replace function public.request_surgery(
  p_patient_id   uuid,
  p_facility_id  uuid,
  p_procedure_id uuid,
  p_urgency      text,
  p_indication   text,
  p_notes        text default null,
  p_encounter_id uuid default null
)
returns public.surgeries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org        uuid := app.current_organization_id();
  v_patient    public.patients;
  v_indication text := app.optional_text(p_indication, 500, 'Indication');
  v_row        public.surgeries;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('surgery.request', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de demander une intervention.' using errcode = '42501';
  end if;
  select p.* into v_patient from public.patients p where p.id = p_patient_id and p.organization_id = v_org;
  if not found then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;
  if v_patient.status = 'DECEASED' then
    raise exception 'Ce patient est décédé.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.surgical_procedures sp
                 where sp.id = p_procedure_id and sp.organization_id = v_org and sp.is_active) then
    raise exception 'Choisissez une intervention du catalogue.' using errcode = '22023';
  end if;
  if v_patient.gender <> 'F' and exists (select 1 from public.surgical_procedures sp
                                         where sp.id = p_procedure_id and sp.is_caesarean) then
    raise exception 'Une césarienne ne concerne qu''une patiente.' using errcode = '22023';
  end if;
  if p_urgency is null or p_urgency not in ('ELECTIVE', 'URGENT', 'EMERGENCY') then
    raise exception 'Indiquez le degré d''urgence.' using errcode = '22023';
  end if;
  if v_indication is null then
    raise exception 'Indiquez l''indication opératoire.' using errcode = '22023';
  end if;
  if p_encounter_id is not null and not exists (
       select 1 from public.encounters e
       where e.id = p_encounter_id and e.patient_id = p_patient_id and e.facility_id = p_facility_id
         and e.status = 'OPEN') then
    raise exception 'Cette venue n''est pas en cours pour ce patient.' using errcode = '22023';
  end if;

  insert into public.surgeries (organization_id, facility_id, patient_id, encounter_id, procedure_id,
                                indication, request_notes, urgency, requested_by)
  values (v_org, p_facility_id, p_patient_id, p_encounter_id, p_procedure_id, v_indication,
          app.optional_text(p_notes, 1000, 'Remarques'), p_urgency, auth.uid())
  returning * into v_row;
  perform app.emit_event('surgery.requested', 'surgery', v_row.id, v_row.facility_id,
                         jsonb_build_object('patient_id', v_row.patient_id));
  return v_row;
end;
$$;
comment on function public.request_surgery is 'Demande une intervention (surgery.request) pour un patient vivant.';

-- -----------------------------------------------------------------------------
-- schedule_surgery : le chirurgien programme (ou reprogramme) : salle, horaire, durée,
-- chirurgien, anesthésiste, équipe. Refuse une salle ou un chirurgien déjà pris.
-- -----------------------------------------------------------------------------
create or replace function public.schedule_surgery(
  p_surgery_id          uuid,
  p_expected_updated_at timestamptz,
  p_room_id             uuid,
  p_planned_start_at    timestamptz,
  p_duration_minutes    integer,
  p_surgeon_id          uuid,
  p_anesthetist_id      uuid,
  p_team                jsonb default '[]'
)
returns public.surgeries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row   public.surgeries;
  v_range tstzrange;
  v_was   text;
begin
  v_row := app.lock_surgery(p_surgery_id, 'surgery.schedule', 'Vous n''avez pas le droit de programmer une intervention.');
  v_was := v_row.status;
  if v_row.status not in ('REQUESTED', 'SCHEDULED') then
    raise exception 'Cette intervention a commencé, est terminée ou annulée.' using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette intervention a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  if exists (select 1 from public.patients p where p.id = v_row.patient_id and p.status = 'DECEASED') then
    raise exception 'Ce patient est décédé.' using errcode = '22023';
  end if;
  -- Salle : verrouillée pour que deux programmations simultanées ne se chevauchent pas.
  perform 1 from public.operating_rooms r
  where r.id = p_room_id and r.facility_id = v_row.facility_id and r.is_active
  for update;
  if not found then
    raise exception 'Choisissez une salle d''opération de l''établissement.' using errcode = '22023';
  end if;
  if p_planned_start_at is null or p_planned_start_at < now() - interval '1 hour' then
    raise exception 'Choisissez une date et une heure à venir.' using errcode = '22023';
  end if;
  if p_planned_start_at > now() + interval '1 year' then
    raise exception 'La date est trop lointaine (un an au plus).' using errcode = '22023';
  end if;
  if p_duration_minutes is null or p_duration_minutes not between 15 and 720 then
    raise exception 'Durée prévue : entre 15 minutes et 12 heures.' using errcode = '22023';
  end if;
  if p_surgeon_id is null or not app.user_has_permission(p_surgeon_id, 'surgery.sign', v_row.facility_id) then
    raise exception 'Choisissez un chirurgien de l''établissement.' using errcode = '22023';
  end if;
  if p_anesthetist_id is null or not app.user_has_permission(p_anesthetist_id, 'anesthesia.record', v_row.facility_id) then
    raise exception 'Choisissez un anesthésiste de l''établissement.' using errcode = '22023';
  end if;
  if p_surgeon_id = p_anesthetist_id then
    raise exception 'Le chirurgien et l''anesthésiste doivent être deux personnes différentes.' using errcode = '22023';
  end if;
  -- Verrous dans un ordre fixe (intervention, salle, chirurgien, patient) : deux programmations
  -- simultanées du même chirurgien ou du même patient attendent l'une l'autre.
  perform pg_advisory_xact_lock(hashtextextended('sigap.surgery.surgeon:' || p_surgeon_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('sigap.surgery.patient:' || v_row.patient_id::text, 0));

  v_range := tstzrange(p_planned_start_at, p_planned_start_at + make_interval(mins => p_duration_minutes));
  if exists (select 1 from public.surgeries s
             where s.operating_room_id = p_room_id and s.id <> v_row.id and s.status in ('SCHEDULED', 'IN_PROGRESS')
               and tstzrange(s.planned_start_at, s.planned_start_at + make_interval(mins => s.planned_duration_minutes))
                   && v_range) then
    raise exception 'Cette salle est déjà réservée sur ce créneau.' using errcode = '22023';
  end if;
  if exists (select 1 from public.surgeries s
             where s.surgeon_id = p_surgeon_id and s.id <> v_row.id and s.status in ('SCHEDULED', 'IN_PROGRESS')
               and tstzrange(s.planned_start_at, s.planned_start_at + make_interval(mins => s.planned_duration_minutes))
                   && v_range) then
    raise exception 'Ce chirurgien opère déjà sur ce créneau.' using errcode = '22023';
  end if;
  if exists (select 1 from public.surgeries s
             where s.patient_id = v_row.patient_id and s.id <> v_row.id and s.status in ('SCHEDULED', 'IN_PROGRESS')
               and tstzrange(s.planned_start_at, s.planned_start_at + make_interval(mins => s.planned_duration_minutes))
                   && v_range) then
    raise exception 'Ce patient a déjà une intervention sur ce créneau.' using errcode = '22023';
  end if;

  update public.surgeries
  set status = 'SCHEDULED', operating_room_id = p_room_id, planned_start_at = p_planned_start_at,
      planned_duration_minutes = p_duration_minutes, surgeon_id = p_surgeon_id, anesthetist_id = p_anesthetist_id,
      scheduled_by = auth.uid(), scheduled_at = now()
  where id = v_row.id
  returning * into v_row;
  perform app.replace_surgery_team(v_row, p_team);

  perform app.emit_event(case when v_was = 'SCHEDULED' then 'surgery.rescheduled' else 'surgery.scheduled' end,
                         'surgery', v_row.id, v_row.facility_id,
                         jsonb_build_object('room_id', p_room_id));
  return v_row;
end;
$$;
comment on function public.schedule_surgery is 'Programme ou reprogramme une intervention (surgery.schedule) : salle, horaire, chirurgien, anesthésiste, équipe.';

-- -----------------------------------------------------------------------------
-- cancel_surgery : avant le début seulement. Le programmateur annule toute intervention ;
-- le demandeur peut retirer sa propre demande non programmée.
-- -----------------------------------------------------------------------------
create or replace function public.cancel_surgery(p_surgery_id uuid, p_reason text)
returns public.surgeries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.surgeries;
  v_reason text := app.require_reason(p_reason);
begin
  v_row := app.lock_surgery(p_surgery_id, 'surgery.view', 'Vous n''avez pas le droit d''annuler une intervention.');
  if not (app.has_permission('surgery.schedule', v_row.facility_id)
          or (v_row.status = 'REQUESTED' and v_row.requested_by = auth.uid()
              and app.has_permission('surgery.request', v_row.facility_id))) then
    raise exception 'Vous n''avez pas le droit d''annuler cette intervention.' using errcode = '42501';
  end if;
  if v_row.status not in ('REQUESTED', 'SCHEDULED') then
    raise exception 'Cette intervention a commencé, est terminée ou déjà annulée.' using errcode = '22023';
  end if;
  update public.surgeries
  set status = 'CANCELLED', cancel_reason = v_reason, cancelled_at = now(), cancelled_by = auth.uid()
  where id = v_row.id
  returning * into v_row;
  perform app.emit_event('surgery.cancelled', 'surgery', v_row.id, v_row.facility_id,
                         '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.cancel_surgery is 'Annule une intervention non commencée (programmateur, ou demandeur pour sa demande non programmée).';

-- -----------------------------------------------------------------------------
-- record_anesthesia_assessment : consultation pré-anesthésique (signée à l'enregistrement).
-- -----------------------------------------------------------------------------
create or replace function public.record_anesthesia_assessment(
  p_surgery_id         uuid,
  p_asa_class          integer,
  p_mallampati         integer,
  p_fasting_confirmed  boolean,
  p_decision           text,
  p_allergies          text default null,
  p_medical_history    text default null,
  p_current_treatments text default null,
  p_airway_notes       text default null,
  p_decision_notes     text default null
)
returns public.anesthesia_assessments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row   public.surgeries;
  v_new   public.anesthesia_assessments;
  v_notes text := app.optional_text(p_decision_notes, 1000, 'Commentaire de la décision');
begin
  v_row := app.lock_surgery(p_surgery_id, 'anesthesia.assess',
                            'Vous n''avez pas le droit de faire la consultation pré-anesthésique.');
  if v_row.status not in ('REQUESTED', 'SCHEDULED') then
    raise exception 'Cette intervention a commencé, est terminée ou annulée.' using errcode = '22023';
  end if;
  if p_asa_class is null or p_asa_class not between 1 and 6 then
    raise exception 'Indiquez la classe ASA (1 à 6).' using errcode = '22023';
  end if;
  if p_mallampati is not null and p_mallampati not between 1 and 4 then
    raise exception 'Le score de Mallampati va de 1 à 4.' using errcode = '22023';
  end if;
  if p_fasting_confirmed is null then
    raise exception 'Indiquez si le jeûne est respecté.' using errcode = '22023';
  end if;
  if p_decision is null or p_decision not in ('FIT', 'UNFIT', 'DEFERRED') then
    raise exception 'Indiquez la décision : apte, inapte ou à revoir.' using errcode = '22023';
  end if;
  if p_decision <> 'FIT' and v_notes is null then
    raise exception 'Expliquez pourquoi le patient n''est pas apte.' using errcode = '22023';
  end if;
  insert into public.anesthesia_assessments (organization_id, facility_id, surgery_id, anesthetist_id, asa_class,
    mallampati, allergies, medical_history, current_treatments, airway_notes, fasting_confirmed, decision, decision_notes)
  values (v_row.organization_id, v_row.facility_id, v_row.id, auth.uid(), p_asa_class, p_mallampati,
          app.optional_text(p_allergies, 500, 'Allergies'),
          app.optional_text(p_medical_history, 2000, 'Antécédents'),
          app.optional_text(p_current_treatments, 1000, 'Traitements en cours'),
          app.optional_text(p_airway_notes, 1000, 'Voies aériennes'),
          p_fasting_confirmed, p_decision, v_notes)
  returning * into v_new;
  perform app.emit_event('surgery.anesthesia_assessed', 'surgery', v_row.id, v_row.facility_id,
                         jsonb_build_object('assessment_id', v_new.id));
  return v_new;
end;
$$;
comment on function public.record_anesthesia_assessment is 'Consultation pré-anesthésique (anesthesia.assess), avant le début ; la plus récente compte.';

-- -----------------------------------------------------------------------------
-- start_surgery : le patient entre en salle. Membre de l'équipe ; patient jugé apte par
-- la dernière consultation pré-anesthésique, sauf urgence vitale (EMERGENCY).
-- -----------------------------------------------------------------------------
create or replace function public.start_surgery(p_surgery_id uuid, p_at timestamptz default null)
returns public.surgeries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row      public.surgeries;
  v_decision text;
  v_assessed timestamptz;
  v_at       timestamptz := coalesce(p_at, now());
begin
  v_row := app.lock_surgery(p_surgery_id, 'surgery.perform', 'Vous n''avez pas le droit de renseigner une intervention.');
  if v_row.status <> 'SCHEDULED' then
    raise exception 'Seule une intervention programmée peut commencer.' using errcode = '22023';
  end if;
  if not app.is_surgery_team_member(v_row.id) then
    raise exception 'Seule l''équipe de l''intervention peut la renseigner.' using errcode = '42501';
  end if;
  if exists (select 1 from public.patients p where p.id = v_row.patient_id and p.status = 'DECEASED') then
    raise exception 'Ce patient est décédé.' using errcode = '22023';
  end if;
  select a.decision, a.assessed_at into v_decision, v_assessed from public.anesthesia_assessments a
  where a.surgery_id = v_row.id order by a.assessed_at desc, a.created_at desc limit 1;
  -- Urgence vitale : on peut entrer sans consultation, jamais contre un avis « inapte » ou « à revoir ».
  if (v_row.urgency <> 'EMERGENCY' or v_decision is not null) and coalesce(v_decision, '') <> 'FIT' then
    raise exception 'La consultation pré-anesthésique doit déclarer le patient apte avant l''entrée en salle.'
      using errcode = '22023';
  end if;
  -- Heure saisie après coup (dossier papier) : ni future, ni avant la programmation.
  if v_at > now() + interval '5 minutes' then
    raise exception 'L''heure ne peut pas être dans le futur.' using errcode = '22023';
  end if;
  if v_at < v_row.scheduled_at - interval '1 hour' or v_at < now() - interval '24 hours' then
    raise exception 'Heure d''entrée en salle trop ancienne.' using errcode = '22023';
  end if;
  -- (tolérance de 5 minutes, comme pour les heures futures : horloges des postes)
  if v_at < v_assessed - interval '5 minutes' then
    raise exception 'L''entrée en salle ne peut pas précéder la consultation pré-anesthésique.' using errcode = '22023';
  end if;
  update public.surgeries set status = 'IN_PROGRESS', patient_in_room_at = v_at
  where id = v_row.id
  returning * into v_row;
  insert into public.anesthesia_records (organization_id, facility_id, surgery_id, anesthetist_id)
  values (v_row.organization_id, v_row.facility_id, v_row.id, v_row.anesthetist_id)
  on conflict (surgery_id) do nothing;
  perform app.emit_event('surgery.started', 'surgery', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.start_surgery is 'Entrée du patient en salle (surgery.perform, équipe) ; ouvre la feuille d''anesthésie.';

-- -----------------------------------------------------------------------------
-- complete_safety_check : un temps de la check-list, dans l'ordre, tous les éléments cochés.
-- -----------------------------------------------------------------------------
create or replace function public.complete_safety_check(p_surgery_id uuid, p_phase text, p_items jsonb,
                                                        p_notes text default null,
                                                        p_completed_at timestamptz default null)
returns public.surgical_safety_checks
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row     public.surgeries;
  v_new     public.surgical_safety_checks;
  v_missing text;
  v_extra   text;
  v_at      timestamptz := coalesce(p_completed_at, now());
  v_prev    timestamptz;
begin
  v_row := app.lock_surgery(p_surgery_id, 'surgery.perform', 'Vous n''avez pas le droit de renseigner une intervention.');
  if not app.is_surgery_team_member(v_row.id) then
    raise exception 'Seule l''équipe de l''intervention peut la renseigner.' using errcode = '42501';
  end if;
  if v_row.status <> 'IN_PROGRESS' then
    raise exception 'La check-list se remplit pendant l''intervention.' using errcode = '22023';
  end if;
  if p_phase is null or p_phase not in ('SIGN_IN', 'TIME_OUT', 'SIGN_OUT') then
    raise exception 'Temps de la check-list inconnu.' using errcode = '22023';
  end if;
  if exists (select 1 from public.surgical_safety_checks c where c.surgery_id = v_row.id and c.phase = p_phase) then
    raise exception 'Ce temps de la check-list est déjà rempli.' using errcode = '22023';
  end if;
  if p_phase = 'TIME_OUT' and not exists (select 1 from public.surgical_safety_checks c
                                          where c.surgery_id = v_row.id and c.phase = 'SIGN_IN') then
    raise exception 'Remplissez d''abord le temps « avant l''anesthésie ».' using errcode = '22023';
  end if;
  if p_phase = 'SIGN_OUT' and not exists (select 1 from public.surgical_safety_checks c
                                          where c.surgery_id = v_row.id and c.phase = 'TIME_OUT') then
    raise exception 'Remplissez d''abord le temps « avant l''incision ».' using errcode = '22023';
  end if;
  if p_phase = 'SIGN_OUT' and v_row.closure_at is null then
    raise exception 'Notez d''abord la fermeture.' using errcode = '22023';
  end if;
  -- Heure du temps de check-list : après l'entrée en salle et le temps précédent, pas dans le futur,
  -- et avant l'étape qu'il autorise si celle-ci est déjà notée (impossible ici : l'ordre l'interdit).
  select max(c.completed_at) into v_prev from public.surgical_safety_checks c where c.surgery_id = v_row.id;
  v_prev := greatest(v_row.patient_in_room_at, v_prev,
                     case when p_phase = 'TIME_OUT' then v_row.anesthesia_start_at end,
                     case when p_phase = 'SIGN_OUT' then v_row.closure_at end);
  if v_at > now() + interval '5 minutes' then
    raise exception 'L''heure ne peut pas être dans le futur.' using errcode = '22023';
  end if;
  if v_at < v_prev then
    raise exception 'Cette heure est antérieure à l''étape précédente.' using errcode = '22023';
  end if;
  if coalesce(jsonb_typeof(p_items), 'null') <> 'object' then
    raise exception 'Check-list : réponses attendues.' using errcode = '22023';
  end if;
  select string_agg(i.item, ', ') into v_missing
  from app.safety_check_items(p_phase) i
  where not (p_items ->> i.item = 'YES' or (i.allows_na and p_items ->> i.item = 'NA'))
     or jsonb_typeof(p_items -> i.item) is distinct from 'string';
  if v_missing is not null then
    raise exception 'Check-list incomplète : tous les points doivent être vérifiés (%).', v_missing using errcode = '22023';
  end if;
  select string_agg(k, ', ') into v_extra
  from jsonb_object_keys(p_items) k
  where k not in (select i.item from app.safety_check_items(p_phase) i);
  if v_extra is not null then
    raise exception 'Check-list : point inconnu (%).', v_extra using errcode = '22023';
  end if;
  insert into public.surgical_safety_checks (organization_id, facility_id, surgery_id, phase, items, notes, completed_by,
                                             completed_at)
  values (v_row.organization_id, v_row.facility_id, v_row.id, p_phase, p_items,
          app.optional_text(p_notes, 1000, 'Remarques'), auth.uid(), v_at)
  returning * into v_new;
  perform app.emit_event('surgery.safety_check_completed', 'surgery', v_row.id, v_row.facility_id,
                         jsonb_build_object('phase', p_phase));
  return v_new;
end;
$$;
comment on function public.complete_safety_check is 'Remplit un temps de la check-list OMS (équipe, dans l''ordre, tous les points vérifiés).';

-- -----------------------------------------------------------------------------
-- record_surgery_time : heures clés, dans l'ordre. La sortie de salle termine l'intervention.
-- -----------------------------------------------------------------------------
create or replace function public.record_surgery_time(p_surgery_id uuid, p_event text,
                                                      p_at timestamptz default null,
                                                      p_destination text default null)
returns public.surgeries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  public.surgeries;
  v_at    timestamptz := coalesce(p_at, now());
  v_prev  timestamptz;
  v_check text;
begin
  v_row := app.lock_surgery(p_surgery_id, 'surgery.perform', 'Vous n''avez pas le droit de renseigner une intervention.');
  if not app.is_surgery_team_member(v_row.id) then
    raise exception 'Seule l''équipe de l''intervention peut la renseigner.' using errcode = '42501';
  end if;
  if v_row.status <> 'IN_PROGRESS' then
    raise exception 'Cette intervention n''est pas en cours.' using errcode = '22023';
  end if;
  if v_at > now() + interval '5 minutes' then
    raise exception 'L''heure ne peut pas être dans le futur.' using errcode = '22023';
  end if;
  if p_event = 'ANESTHESIA_START' then
    if v_row.anesthesia_start_at is not null then
      raise exception 'Le début de l''anesthésie est déjà noté.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.surgical_safety_checks c where c.surgery_id = v_row.id and c.phase = 'SIGN_IN') then
      raise exception 'Remplissez d''abord la check-list « avant l''anesthésie ».' using errcode = '22023';
    end if;
    v_prev := v_row.patient_in_room_at;
    v_check := 'SIGN_IN';
  elsif p_event = 'INCISION' then
    if v_row.incision_at is not null then
      raise exception 'L''incision est déjà notée.' using errcode = '22023';
    end if;
    if v_row.anesthesia_start_at is null then
      raise exception 'Notez d''abord le début de l''anesthésie.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.surgical_safety_checks c where c.surgery_id = v_row.id and c.phase = 'TIME_OUT') then
      raise exception 'Remplissez d''abord la check-list « avant l''incision ».' using errcode = '22023';
    end if;
    v_prev := v_row.anesthesia_start_at;
    v_check := 'TIME_OUT';
  elsif p_event = 'CLOSURE' then
    if v_row.closure_at is not null then
      raise exception 'La fermeture est déjà notée.' using errcode = '22023';
    end if;
    if v_row.incision_at is null then
      raise exception 'Notez d''abord l''incision.' using errcode = '22023';
    end if;
    v_prev := v_row.incision_at;
  elsif p_event = 'PATIENT_OUT' then
    if v_row.closure_at is null then
      raise exception 'Notez d''abord la fermeture.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.surgical_safety_checks c where c.surgery_id = v_row.id and c.phase = 'SIGN_OUT') then
      raise exception 'Remplissez d''abord la check-list « avant la sortie de salle ».' using errcode = '22023';
    end if;
    if p_destination is null or p_destination not in ('WARD', 'HOME', 'ICU', 'TRANSFER', 'DECEASED') then
      raise exception 'Indiquez où va le patient à la sortie de salle.' using errcode = '22023';
    end if;
    if p_destination = 'DECEASED' and auth.uid() not in (v_row.surgeon_id, v_row.anesthetist_id) then
      raise exception 'Seuls le chirurgien et l''anesthésiste de l''intervention déclarent un décès.' using errcode = '42501';
    end if;
    v_prev := v_row.closure_at;
    v_check := 'SIGN_OUT';
  else
    raise exception 'Étape inconnue.' using errcode = '22023';
  end if;
  -- L'étape suit toujours le temps de check-list qui l'autorise (pas d'heure antidatée avant lui).
  if v_check is not null then
    select greatest(v_prev, c.completed_at) into v_prev from public.surgical_safety_checks c
    where c.surgery_id = v_row.id and c.phase = v_check;
  end if;
  if v_at < v_prev then
    raise exception 'Cette heure est antérieure à l''étape précédente.' using errcode = '22023';
  end if;

  update public.surgeries
  set anesthesia_start_at = case when p_event = 'ANESTHESIA_START' then v_at else anesthesia_start_at end,
      incision_at         = case when p_event = 'INCISION' then v_at else incision_at end,
      closure_at          = case when p_event = 'CLOSURE' then v_at else closure_at end,
      patient_out_room_at = case when p_event = 'PATIENT_OUT' then v_at else patient_out_room_at end,
      outcome_destination = case when p_event = 'PATIENT_OUT' then p_destination else outcome_destination end,
      status              = case when p_event = 'PATIENT_OUT' then 'COMPLETED' else status end
  where id = v_row.id
  returning * into v_row;
  if p_event = 'PATIENT_OUT' then
    perform app.emit_event('surgery.completed', 'surgery', v_row.id, v_row.facility_id, '{}'::jsonb);
    perform app.mark_patient_deceased(v_row);
  end if;
  return v_row;
end;
$$;
comment on function public.record_surgery_time is 'Note une heure clé (ANESTHESIA_START, INCISION, CLOSURE, PATIENT_OUT) ; la sortie termine l''intervention.';

-- -----------------------------------------------------------------------------
-- abort_surgery : intervention interrompue en salle (incident, décès, décision de l'équipe).
-- Le patient sort de salle sans fermeture ; motif et destination obligatoires. Les deux
-- documents restent à signer pour clore le dossier.
-- -----------------------------------------------------------------------------
create or replace function public.abort_surgery(p_surgery_id uuid, p_reason text, p_destination text,
                                                p_at timestamptz default null)
returns public.surgeries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.surgeries;
  v_reason text := app.clean_text(p_reason);
  v_at     timestamptz := coalesce(p_at, now());
  v_last   timestamptz;
begin
  if v_reason is null or length(v_reason) > 200 then
    raise exception 'Indiquez le motif de l''interruption (200 caractères au plus).' using errcode = '22023';
  end if;
  v_row := app.lock_surgery(p_surgery_id, 'surgery.perform', 'Vous n''avez pas le droit de renseigner une intervention.');
  if not app.is_surgery_team_member(v_row.id) then
    raise exception 'Seule l''équipe de l''intervention peut la renseigner.' using errcode = '42501';
  end if;
  if v_row.status <> 'IN_PROGRESS' then
    raise exception 'Cette intervention n''est pas en cours.' using errcode = '22023';
  end if;
  if p_destination is null or p_destination not in ('WARD', 'HOME', 'ICU', 'TRANSFER', 'DECEASED') then
    raise exception 'Indiquez où va le patient à la sortie de salle.' using errcode = '22023';
  end if;
  if v_at > now() + interval '5 minutes' then
    raise exception 'L''heure ne peut pas être dans le futur.' using errcode = '22023';
  end if;
  if v_row.closure_at is not null then
    raise exception 'La fermeture est notée : utilisez la sortie de salle (check-list « avant la sortie »).'
      using errcode = '22023';
  end if;
  if p_destination = 'DECEASED' and auth.uid() not in (v_row.surgeon_id, v_row.anesthetist_id) then
    raise exception 'Seuls le chirurgien et l''anesthésiste de l''intervention déclarent un décès.' using errcode = '42501';
  end if;
  select max(c.completed_at) into v_last from public.surgical_safety_checks c where c.surgery_id = v_row.id;
  if v_at < greatest(v_row.incision_at, v_row.anesthesia_start_at, v_row.patient_in_room_at, v_last) then
    raise exception 'Cette heure est antérieure à l''étape précédente.' using errcode = '22023';
  end if;
  update public.surgeries
  set patient_out_room_at = v_at, outcome_destination = p_destination, aborted_reason = v_reason,
      status = 'COMPLETED'
  where id = v_row.id
  returning * into v_row;
  perform app.emit_event('surgery.aborted', 'surgery', v_row.id, v_row.facility_id, '{}'::jsonb);
  perform app.mark_patient_deceased(v_row);
  return v_row;
end;
$$;
comment on function public.abort_surgery is 'Interrompt une intervention en cours (équipe, surgery.perform) : sortie de salle sans fermeture, motif obligatoire.';

-- -----------------------------------------------------------------------------
-- Feuille d'anesthésie : brouillon puis signature (l'anesthésiste de l'intervention).
-- -----------------------------------------------------------------------------
create or replace function public.save_anesthesia_record(
  p_surgery_id          uuid,
  p_expected_updated_at timestamptz,
  p_anesthesia_type     text,
  p_drugs               text,
  p_fluids              text default null,
  p_monitoring_notes    text default null,
  p_incidents           text default null,
  p_blood_loss_ml       integer default null
)
returns public.anesthesia_records
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.surgeries;
  v_doc public.anesthesia_records;
begin
  v_row := app.lock_surgery(p_surgery_id, 'anesthesia.record', 'Vous n''avez pas le droit de tenir la feuille d''anesthésie.');
  if v_row.anesthetist_id is distinct from auth.uid() then
    raise exception 'Seul l''anesthésiste de l''intervention tient la feuille d''anesthésie.' using errcode = '42501';
  end if;
  select a.* into v_doc from public.anesthesia_records a where a.surgery_id = v_row.id for update;
  if not found or v_row.status not in ('IN_PROGRESS', 'COMPLETED') then
    raise exception 'La feuille d''anesthésie s''ouvre à l''entrée du patient en salle.' using errcode = '22023';
  end if;
  if v_doc.status = 'SIGNED' then
    raise exception 'Cette feuille d''anesthésie est signée : ajoutez un avenant.' using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_doc.updated_at <> p_expected_updated_at then
    raise exception 'Cette feuille a été modifiée entre-temps (autre onglet ou autre poste). Rechargez-la.'
      using errcode = '40001';
  end if;
  if p_anesthesia_type is not null and p_anesthesia_type not in ('GENERAL', 'SPINAL', 'EPIDURAL', 'LOCAL', 'SEDATION') then
    raise exception 'Type d''anesthésie inconnu.' using errcode = '22023';
  end if;
  if p_blood_loss_ml is not null and p_blood_loss_ml not between 0 and 20000 then
    raise exception 'Pertes sanguines : entre 0 et 20 000 ml.' using errcode = '22023';
  end if;
  update public.anesthesia_records
  set anesthesia_type = p_anesthesia_type,
      drugs = app.optional_text(p_drugs, 4000, 'Médicaments et doses'),
      fluids = app.optional_text(p_fluids, 2000, 'Solutés et transfusions'),
      monitoring_notes = app.optional_text(p_monitoring_notes, 4000, 'Surveillance'),
      incidents = app.optional_text(p_incidents, 2000, 'Incidents'),
      blood_loss_ml = p_blood_loss_ml
  where id = v_doc.id
  returning * into v_doc;
  return v_doc;
end;
$$;
comment on function public.save_anesthesia_record is 'Enregistre le brouillon de la feuille d''anesthésie (anesthésiste de l''intervention, 40001 si modifiée).';

create or replace function public.sign_anesthesia_record(p_surgery_id uuid, p_expected_updated_at timestamptz)
returns public.anesthesia_records
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.surgeries;
  v_doc public.anesthesia_records;
begin
  v_row := app.lock_surgery(p_surgery_id, 'anesthesia.record', 'Vous n''avez pas le droit de signer la feuille d''anesthésie.');
  if v_row.anesthetist_id is distinct from auth.uid() then
    raise exception 'Seul l''anesthésiste de l''intervention signe la feuille d''anesthésie.' using errcode = '42501';
  end if;
  if v_row.status <> 'COMPLETED' then
    raise exception 'La feuille d''anesthésie se signe après la sortie de salle.' using errcode = '22023';
  end if;
  select a.* into v_doc from public.anesthesia_records a where a.surgery_id = v_row.id for update;
  if v_doc.status = 'SIGNED' then
    raise exception 'Cette feuille d''anesthésie est déjà signée.' using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_doc.updated_at <> p_expected_updated_at then
    raise exception 'Cette feuille a été modifiée entre-temps (autre onglet ou autre poste). Rechargez-la.'
      using errcode = '40001';
  end if;
  if (v_row.anesthesia_start_at is not null and (v_doc.anesthesia_type is null or v_doc.drugs is null))
     or (v_doc.drugs is not null and v_doc.anesthesia_type is null) then
    raise exception 'Indiquez le type d''anesthésie et les médicaments avant de signer.' using errcode = '22023';
  end if;
  update public.anesthesia_records set status = 'SIGNED', signed_at = now(), signed_by = auth.uid()
  where id = v_doc.id
  returning * into v_doc;
  perform app.emit_event('surgery.anesthesia_record_signed', 'surgery', v_row.id, v_row.facility_id, '{}'::jsonb);
  perform app.close_surgery_if_complete(v_row.id);
  return v_doc;
end;
$$;
comment on function public.sign_anesthesia_record is 'Signe la feuille d''anesthésie après la sortie de salle ; clôt l''intervention si le compte rendu est signé.';

-- -----------------------------------------------------------------------------
-- Compte rendu opératoire : brouillon (dès l'entrée en salle) puis signature (après la
-- sortie de salle), par le chirurgien de l'intervention.
-- -----------------------------------------------------------------------------
create or replace function public.save_operative_report(
  p_surgery_id           uuid,
  p_expected_updated_at  timestamptz,
  p_procedure_performed  text,
  p_technique            text,
  p_findings             text default null,
  p_complications        text default null,
  p_specimens            text default null,
  p_postoperative_orders text default null
)
returns public.operative_reports
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.surgeries;
  v_doc public.operative_reports;
begin
  v_row := app.lock_surgery(p_surgery_id, 'surgery.sign', 'Vous n''avez pas le droit de rédiger le compte rendu opératoire.');
  if v_row.surgeon_id is distinct from auth.uid() then
    raise exception 'Seul le chirurgien de l''intervention rédige le compte rendu.' using errcode = '42501';
  end if;
  if v_row.status not in ('IN_PROGRESS', 'COMPLETED') then
    raise exception 'Le compte rendu se rédige pendant ou après l''intervention.' using errcode = '22023';
  end if;
  select r.* into v_doc from public.operative_reports r where r.surgery_id = v_row.id for update;
  if found then
    if v_doc.status = 'SIGNED' then
      raise exception 'Ce compte rendu est signé : ajoutez un avenant.' using errcode = '22023';
    end if;
    if p_expected_updated_at is null or v_doc.updated_at <> p_expected_updated_at then
      raise exception 'Ce compte rendu a été modifié entre-temps (autre onglet ou autre poste). Rechargez-le.'
        using errcode = '40001';
    end if;
  elsif p_expected_updated_at is not null then
    raise exception 'Ce compte rendu a été modifié entre-temps (autre onglet ou autre poste). Rechargez-le.'
      using errcode = '40001';
  else
    insert into public.operative_reports (organization_id, facility_id, surgery_id, surgeon_id)
    values (v_row.organization_id, v_row.facility_id, v_row.id, v_row.surgeon_id)
    returning * into v_doc;
  end if;
  update public.operative_reports
  set procedure_performed = app.optional_text(p_procedure_performed, 500, 'Intervention réalisée'),
      technique = app.optional_text(p_technique, 8000, 'Technique'),
      findings = app.optional_text(p_findings, 4000, 'Constatations'),
      complications = app.optional_text(p_complications, 2000, 'Complications'),
      specimens = app.optional_text(p_specimens, 1000, 'Prélèvements'),
      postoperative_orders = app.optional_text(p_postoperative_orders, 4000, 'Consignes postopératoires')
  where id = v_doc.id
  returning * into v_doc;
  return v_doc;
end;
$$;
comment on function public.save_operative_report is 'Enregistre le brouillon du compte rendu (chirurgien de l''intervention ; p_expected_updated_at vide à la création).';

create or replace function public.sign_operative_report(p_surgery_id uuid, p_expected_updated_at timestamptz)
returns public.operative_reports
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.surgeries;
  v_doc public.operative_reports;
begin
  v_row := app.lock_surgery(p_surgery_id, 'surgery.sign', 'Vous n''avez pas le droit de signer le compte rendu opératoire.');
  if v_row.surgeon_id is distinct from auth.uid() then
    raise exception 'Seul le chirurgien de l''intervention signe le compte rendu.' using errcode = '42501';
  end if;
  if v_row.status <> 'COMPLETED' then
    raise exception 'Le compte rendu se signe après la sortie de salle.' using errcode = '22023';
  end if;
  select r.* into v_doc from public.operative_reports r where r.surgery_id = v_row.id for update;
  if not found then
    raise exception 'Rédigez d''abord le compte rendu.' using errcode = '22023';
  end if;
  if v_doc.status = 'SIGNED' then
    raise exception 'Ce compte rendu est déjà signé.' using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_doc.updated_at <> p_expected_updated_at then
    raise exception 'Ce compte rendu a été modifié entre-temps (autre onglet ou autre poste). Rechargez-le.'
      using errcode = '40001';
  end if;
  if v_doc.procedure_performed is null or v_doc.technique is null then
    raise exception 'Indiquez l''intervention réalisée et la technique avant de signer.' using errcode = '22023';
  end if;
  update public.operative_reports set status = 'SIGNED', signed_at = now(), signed_by = auth.uid()
  where id = v_doc.id
  returning * into v_doc;
  perform app.emit_event('surgery.report_signed', 'surgery', v_row.id, v_row.facility_id, '{}'::jsonb);
  perform app.close_surgery_if_complete(v_row.id);
  return v_doc;
end;
$$;
comment on function public.sign_operative_report is 'Signe le compte rendu après la sortie de salle ; clôt l''intervention si la feuille d''anesthésie est signée.';

-- -----------------------------------------------------------------------------
-- add_surgery_addendum : complète un document signé, sans rien effacer.
-- -----------------------------------------------------------------------------
create or replace function public.add_surgery_addendum(p_surgery_id uuid, p_document text, p_content text)
returns public.surgery_addenda
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row     public.surgeries;
  v_new     public.surgery_addenda;
  v_content text := app.clean_text(p_content);
begin
  if p_document is null or p_document not in ('OPERATIVE_REPORT', 'ANESTHESIA_RECORD') then
    raise exception 'Document inconnu.' using errcode = '22023';
  end if;
  v_row := app.lock_surgery(p_surgery_id,
                            case p_document when 'OPERATIVE_REPORT' then 'surgery.sign' else 'anesthesia.record' end,
                            'Vous n''avez pas le droit d''ajouter un avenant à ce document.');
  if p_document = 'OPERATIVE_REPORT'
     and not exists (select 1 from public.operative_reports r where r.surgery_id = v_row.id and r.status = 'SIGNED') then
    raise exception 'Le compte rendu n''est pas encore signé : modifiez le brouillon.' using errcode = '22023';
  end if;
  if p_document = 'ANESTHESIA_RECORD'
     and not exists (select 1 from public.anesthesia_records a where a.surgery_id = v_row.id and a.status = 'SIGNED') then
    raise exception 'La feuille d''anesthésie n''est pas encore signée : modifiez le brouillon.' using errcode = '22023';
  end if;
  if v_content is null or length(v_content) > 4000 then
    raise exception 'Écrivez l''avenant (4 000 caractères au plus).' using errcode = '22023';
  end if;
  insert into public.surgery_addenda (organization_id, facility_id, surgery_id, document, author_id, content)
  values (v_row.organization_id, v_row.facility_id, v_row.id, p_document, auth.uid(), v_content)
  returning * into v_new;
  perform app.emit_event('surgery.addendum_added', 'surgery', v_row.id, v_row.facility_id,
                         jsonb_build_object('addendum_id', v_new.id, 'document', p_document));
  return v_new;
end;
$$;
comment on function public.add_surgery_addendum is 'Ajoute un avenant au compte rendu (surgery.sign) ou à la feuille d''anesthésie (anesthesia.record) signés.';

-- -----------------------------------------------------------------------------
-- surgery_staff : chirurgiens et anesthésistes d'un établissement (listes de programmation).
-- -----------------------------------------------------------------------------
create or replace function public.surgery_staff(p_facility_id uuid)
returns table (user_id uuid, display_name varchar, is_surgeon boolean, is_anesthetist boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('surgery.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au bloc opératoire de cet établissement.' using errcode = '42501';
  end if;
  return query
  select p.id, p.display_name,
         app.user_has_permission(p.id, 'surgery.sign', p_facility_id),
         app.user_has_permission(p.id, 'anesthesia.record', p_facility_id)
  from public.profiles p
  where p.organization_id = app.current_organization_id() and p.status = 'ACTIVE'
    and (app.user_has_permission(p.id, 'surgery.sign', p_facility_id)
         or app.user_has_permission(p.id, 'anesthesia.record', p_facility_id))
  order by p.display_name;
end;
$$;
comment on function public.surgery_staff is 'Chirurgiens et anesthésistes actifs d''un établissement (surgery.view).';

revoke all on function
  public.request_surgery(uuid, uuid, uuid, text, text, text, uuid),
  public.schedule_surgery(uuid, timestamptz, uuid, timestamptz, integer, uuid, uuid, jsonb),
  public.cancel_surgery(uuid, text),
  public.record_anesthesia_assessment(uuid, integer, integer, boolean, text, text, text, text, text, text),
  public.start_surgery(uuid, timestamptz),
  public.complete_safety_check(uuid, text, jsonb, text, timestamptz),
  public.abort_surgery(uuid, text, text, timestamptz),
  public.record_surgery_time(uuid, text, timestamptz, text),
  public.save_anesthesia_record(uuid, timestamptz, text, text, text, text, text, integer),
  public.sign_anesthesia_record(uuid, timestamptz),
  public.save_operative_report(uuid, timestamptz, text, text, text, text, text, text),
  public.sign_operative_report(uuid, timestamptz),
  public.add_surgery_addendum(uuid, text, text),
  public.surgery_staff(uuid)
  from public, anon;
grant execute on function
  public.request_surgery(uuid, uuid, uuid, text, text, text, uuid),
  public.schedule_surgery(uuid, timestamptz, uuid, timestamptz, integer, uuid, uuid, jsonb),
  public.cancel_surgery(uuid, text),
  public.record_anesthesia_assessment(uuid, integer, integer, boolean, text, text, text, text, text, text),
  public.start_surgery(uuid, timestamptz),
  public.complete_safety_check(uuid, text, jsonb, text, timestamptz),
  public.abort_surgery(uuid, text, text, timestamptz),
  public.record_surgery_time(uuid, text, timestamptz, text),
  public.save_anesthesia_record(uuid, timestamptz, text, text, text, text, text, integer),
  public.sign_anesthesia_record(uuid, timestamptz),
  public.save_operative_report(uuid, timestamptz, text, text, text, text, text, text),
  public.sign_operative_report(uuid, timestamptz),
  public.add_surgery_addendum(uuid, text, text),
  public.surgery_staff(uuid)
  to authenticated, service_role;
