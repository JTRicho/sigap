-- =============================================================================
-- Radiologie (imagerie) : la base — note de conception de la radiologie (23/12/2026).
-- Choix appliqués (modifiables) :
--   A. le manipulateur (rôle MANIPULATEUR_RADIO, nouveau) ou le radiologue réalise l'examen ;
--      seul le radiologue rédige, valide et corrige le compte rendu ;
--   B. une demande « Urgent » se réalise avant paiement (la facture reste due) ;
--   C. gynécologue et sage-femme demandent une échographie, ils ne la réalisent pas ici ;
--   D. les images ne sont pas enregistrées ;
--   E. rendez-vous facultatif (date et heure de la demande), sans agenda par machine ;
--   F. question de la grossesse obligatoire avant un examen à rayons X.
-- Parcours d'une demande (numéro RAD) :
--   REQUESTED → IN_PROGRESS (au moins un examen réalisé) → PARTIAL (au moins un compte rendu
--   validé) → COMPLETED (tous validés) ; CANCELLED (avant toute réalisation et toute facture).
-- Un examen demandé : PENDING → PERFORMED → REPORTED (compte rendu en brouillon) → VALIDATED ;
-- NOT_DONE (non réalisé, motif, pas facturé ; peut être remis à faire) ; un examen à refaire
-- (cliché raté, mauvais patient) repasse en PENDING, sans nouveau paiement.
-- Un compte rendu validé ne change plus : une correction crée une nouvelle version (motif).
-- Le prix d'un examen est l'acte relié du catalogue des prix (catégorie IMAGING) ; il ne se
-- facture QUE depuis une demande, deux fois si l'examen est fait des deux côtés.
-- Écriture uniquement par les fonctions ci-dessous. Les événements imaging.* ne portent que
-- des identifiants.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Droits et rôles
-- -----------------------------------------------------------------------------
insert into public.permissions (code, module, action, description) values
  ('imaging.view',             'imaging', 'view',             'Consulter les demandes d''imagerie et les comptes rendus validés'),
  ('imaging.request',          'imaging', 'request',          'Demander des examens d''imagerie'),
  ('imaging.request_external', 'imaging', 'request_external', 'Enregistrer une demande d''imagerie sur ordonnance extérieure'),
  ('imaging.perform',          'imaging', 'perform',          'Donner un rendez-vous, réaliser ou refaire un examen d''imagerie'),
  ('imaging.report',           'imaging', 'report',           'Rédiger, valider et corriger les comptes rendus d''imagerie'),
  ('imaging.manage_catalog',   'imaging', 'manage_catalog',   'Gérer les examens d''imagerie et leurs modèles de compte rendu');

update public.roles set is_active = true,
  description = 'Imagerie : réalisation des examens, rédaction et validation des comptes rendus'
where code = 'RADIOLOGUE';
insert into public.roles (code, name, description, is_active) values
  ('MANIPULATEUR_RADIO', 'Manipulateur en imagerie', 'Imagerie : rendez-vous et réalisation des examens', true);

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('RADIOLOGUE',          'patient.view'),
  ('RADIOLOGUE',          'imaging.view'),
  ('RADIOLOGUE',          'imaging.request_external'),
  ('RADIOLOGUE',          'imaging.perform'),
  ('RADIOLOGUE',          'imaging.report'),
  ('RADIOLOGUE',          'imaging.manage_catalog'),
  ('MANIPULATEUR_RADIO',  'patient.view'),
  ('MANIPULATEUR_RADIO',  'imaging.view'),
  ('MANIPULATEUR_RADIO',  'imaging.request_external'),
  ('MANIPULATEUR_RADIO',  'imaging.perform'),
  ('AGENT_ACCUEIL',       'imaging.request_external'),
  ('MEDECIN_GENERALISTE', 'imaging.view'),
  ('MEDECIN_GENERALISTE', 'imaging.request'),
  ('URGENTISTE',          'imaging.view'),
  ('URGENTISTE',          'imaging.request'),
  ('CHIRURGIEN',          'imaging.view'),
  ('CHIRURGIEN',          'imaging.request'),
  ('ANESTHESISTE',        'imaging.view'),
  ('ANESTHESISTE',        'imaging.request'),
  ('SAGE_FEMME',          'imaging.view'),
  ('SAGE_FEMME',          'imaging.request'),
  ('GYNECOLOGUE',         'imaging.view'),
  ('GYNECOLOGUE',         'imaging.request')
) as v (role_code, permission_code)
join public.roles r on r.code = v.role_code
join public.permissions p on p.code = v.permission_code;

comment on table public.roles is 'Référentiel des rôles (21 rôles, 19 actifs).';

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.imaging_exams (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid          not null references public.organizations (id),
  code               varchar(30)   not null check (code ~ '^[A-Z][A-Z0-9_-]*$'),
  name               varchar(150)  not null check (btrim(name) <> ''),
  modality           varchar(20)   not null
                       check (modality in ('XRAY', 'ULTRASOUND', 'CT', 'MRI', 'MAMMOGRAPHY', 'FLUOROSCOPY')),
  -- Rayons X : la question de la grossesse est posée avant l'examen.
  uses_radiation     boolean       generated always as (modality in ('XRAY', 'CT', 'MAMMOGRAPHY', 'FLUOROSCOPY')) stored,
  requires_side      boolean       not null default false,
  uses_contrast      boolean       not null default false,
  preparation        varchar(500),
  -- Modèle de compte rendu proposé au radiologue (modifiable à chaque examen).
  report_technique   varchar(2000),
  report_findings    varchar(10000),
  report_conclusion  varchar(4000),
  -- Acte du catalogue des prix (catégorie IMAGING) qui porte le prix de l'examen.
  service_catalog_id uuid          not null,
  display_order      smallint      not null default 0,
  is_active          boolean       not null default true,
  created_at         timestamptz   not null default now(),
  created_by         uuid          default auth.uid(),
  updated_at         timestamptz   not null default now(),
  updated_by         uuid,
  constraint imaging_exams_code_unique unique (organization_id, code),
  constraint imaging_exams_service_unique unique (service_catalog_id),
  constraint imaging_exams_same_org unique (id, organization_id),
  constraint imaging_exams_catalog_same_org
    foreign key (service_catalog_id, organization_id) references public.service_catalog (id, organization_id)
);
comment on table public.imaging_exams is
  'Examens d''imagerie ; le prix est celui de l''acte relié du catalogue des prix (catégorie IMAGING).';

create table public.imaging_orders (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid          not null references public.organizations (id),
  facility_id         uuid          not null,
  patient_id          uuid          not null,
  order_number        varchar(30)   not null,
  -- Origine : venue et, au plus, une consultation, une CPN ou une intervention.
  encounter_id        uuid,
  consultation_id     uuid,
  antenatal_visit_id  uuid,
  surgery_id          uuid,
  -- Prescripteur de la clinique OU médecin extérieur (ordonnance apportée par le patient).
  prescriber_id       uuid          references public.profiles (id),
  external_prescriber varchar(150),
  external_origin     varchar(150),
  external_contact    varchar(50),
  priority            varchar(10)   not null default 'ROUTINE' check (priority in ('ROUTINE', 'URGENT')),
  -- Motif de l'examen (obligatoire : il justifie l'examen et guide l'interprétation).
  clinical_info       varchar(1000) not null check (btrim(clinical_info) <> ''),
  scheduled_at        timestamptz,
  schedule_note       varchar(500),
  status              varchar(20)   not null default 'REQUESTED'
                        check (status in ('REQUESTED', 'IN_PROGRESS', 'PARTIAL', 'COMPLETED', 'CANCELLED')),
  requested_at        timestamptz   not null default now(),
  completed_at        timestamptz,
  cancelled_at        timestamptz,
  cancelled_by        uuid          references public.profiles (id),
  cancel_reason       varchar(500),
  -- « Vu » par le prescripteur (remis à vide à chaque compte rendu validé ou corrigé).
  results_seen_at     timestamptz,
  results_seen_by     uuid          references public.profiles (id),
  request_id          uuid,
  created_at          timestamptz   not null default now(),
  created_by          uuid          default auth.uid(),
  updated_at          timestamptz   not null default now(),
  updated_by          uuid,
  constraint imaging_orders_number_unique unique (organization_id, order_number),
  constraint imaging_orders_request_unique unique (organization_id, request_id),
  constraint imaging_orders_same_scope unique (id, facility_id, organization_id),
  constraint imaging_orders_same_patient unique (id, facility_id, patient_id),
  constraint imaging_orders_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint imaging_orders_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint imaging_orders_encounter_coherent
    foreign key (encounter_id, facility_id, patient_id) references public.encounters (id, facility_id, patient_id),
  constraint imaging_orders_consultation_coherent
    foreign key (consultation_id, facility_id, organization_id, patient_id)
    references public.consultations (id, facility_id, organization_id, patient_id),
  constraint imaging_orders_antenatal_visit_fk foreign key (antenatal_visit_id) references public.antenatal_visits (id),
  constraint imaging_orders_surgery_fk foreign key (surgery_id) references public.surgeries (id),
  constraint imaging_orders_one_source check (num_nonnulls(consultation_id, antenatal_visit_id, surgery_id) <= 1),
  constraint imaging_orders_one_prescriber check (num_nonnulls(prescriber_id, external_prescriber) = 1),
  constraint imaging_orders_external_no_source
    check (external_prescriber is null
           or (num_nonnulls(consultation_id, antenatal_visit_id, surgery_id, encounter_id) = 0
               and results_seen_at is null)),
  constraint imaging_orders_origin_external
    check ((external_origin is null and external_contact is null) or external_prescriber is not null),
  constraint imaging_orders_schedule_coherent check (schedule_note is null or scheduled_at is not null),
  constraint imaging_orders_cancel_coherent
    check ((status = 'CANCELLED') = (cancelled_at is not null and cancelled_by is not null and cancel_reason is not null)),
  constraint imaging_orders_completed_coherent check ((status = 'COMPLETED') = (completed_at is not null)),
  constraint imaging_orders_seen_coherent check ((results_seen_at is null) = (results_seen_by is null))
);
comment on table public.imaging_orders is 'Demande d''examens d''imagerie (numéro RAD).';
create index imaging_orders_facility_status_idx on public.imaging_orders (facility_id, status, priority, requested_at);
create index imaging_orders_patient_idx on public.imaging_orders (patient_id, requested_at desc);
create index imaging_orders_prescriber_idx on public.imaging_orders (prescriber_id, status) where results_seen_at is null;
create index imaging_orders_consultation_idx on public.imaging_orders (consultation_id) where consultation_id is not null;

create table public.imaging_order_items (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid          not null references public.organizations (id),
  facility_id      uuid          not null,
  imaging_order_id uuid          not null,
  imaging_exam_id  uuid          not null,
  -- Côté à examiner, pour les examens qui le demandent ; BOTH compte pour deux sur la facture.
  side             varchar(5)    check (side in ('LEFT', 'RIGHT', 'BOTH')),
  status           varchar(20)   not null default 'PENDING'
                     check (status in ('PENDING', 'PERFORMED', 'REPORTED', 'VALIDATED', 'NOT_DONE')),
  -- Réalisation en cours d'utilisation (non refusée).
  performance_id   uuid,
  -- Version du compte rendu en cours (1, puis +1 à chaque correction après validation).
  version          smallint      not null default 1 check (version between 1 and 100),
  not_done_reason  varchar(500),
  not_done_at      timestamptz,
  not_done_by      uuid          references public.profiles (id),
  created_at       timestamptz   not null default now(),
  created_by       uuid          default auth.uid(),
  updated_at       timestamptz   not null default now(),
  updated_by       uuid,
  constraint imaging_order_items_exam_unique unique (imaging_order_id, imaging_exam_id),
  constraint imaging_order_items_same_scope unique (id, facility_id, organization_id),
  constraint imaging_order_items_order
    foreign key (imaging_order_id, facility_id, organization_id)
    references public.imaging_orders (id, facility_id, organization_id),
  constraint imaging_order_items_exam_same_org
    foreign key (imaging_exam_id, organization_id) references public.imaging_exams (id, organization_id),
  constraint imaging_order_items_performance_coherent
    check ((status in ('PERFORMED', 'REPORTED', 'VALIDATED')) = (performance_id is not null)),
  constraint imaging_order_items_not_done_coherent
    check ((status = 'NOT_DONE') = (not_done_at is not null and not_done_by is not null and not_done_reason is not null))
);
comment on table public.imaging_order_items is
  'Examen d''imagerie demandé : PENDING → PERFORMED → REPORTED → VALIDATED ; NOT_DONE (non réalisé, motif).';
create index imaging_order_items_status_idx on public.imaging_order_items (facility_id, status);

create table public.imaging_performances (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid          not null references public.organizations (id),
  facility_id           uuid          not null,
  imaging_order_item_id uuid          not null,
  performed_at          timestamptz   not null,
  performed_by          uuid          not null references public.profiles (id),
  -- Côté réellement examiné, relu par le manipulateur (identique au côté demandé).
  side                  varchar(5)    check (side in ('LEFT', 'RIGHT', 'BOTH')),
  images_count          smallint      check (images_count between 1 and 9999),
  -- Dose affichée par l'appareil, avec son unité (texte : elle dépend de l'appareil).
  dose                  varchar(100),
  -- Réponse à la question de la grossesse (examens à rayons X) ; oui ou peut-être : raison et médecin.
  pregnancy             varchar(10)   check (pregnancy in ('NO', 'POSSIBLE', 'YES')),
  pregnancy_note        varchar(500),
  -- Produit de contraste injecté ; allergies et fonction rénale vérifiées avant.
  contrast_product      varchar(200),
  contrast_checked      boolean       not null default false,
  note                  varchar(1000),
  -- REJECTED : à refaire (cliché raté, mauvais côté…), motif obligatoire.
  status                varchar(10)   not null default 'DONE' check (status in ('DONE', 'REJECTED')),
  rejected_at           timestamptz,
  rejected_by           uuid          references public.profiles (id),
  reject_reason         varchar(500),
  created_at            timestamptz   not null default now(),
  created_by            uuid          default auth.uid(),
  updated_at            timestamptz   not null default now(),
  updated_by            uuid,
  constraint imaging_performances_same_item unique (id, imaging_order_item_id),
  constraint imaging_performances_item
    foreign key (imaging_order_item_id, facility_id, organization_id)
    references public.imaging_order_items (id, facility_id, organization_id),
  constraint imaging_performances_pregnancy_explained
    check (pregnancy is null or (pregnancy = 'NO') = (pregnancy_note is null)),
  constraint imaging_performances_pregnancy_note check (pregnancy is not null or pregnancy_note is null),
  constraint imaging_performances_contrast_checked check ((contrast_product is not null) = contrast_checked),
  constraint imaging_performances_reject_coherent
    check ((status = 'REJECTED') = (rejected_at is not null and rejected_by is not null and reject_reason is not null))
);
comment on table public.imaging_performances is
  'Réalisation d''un examen d''imagerie ; refusée avec un motif puis refaite (l''ancienne reste, avec sa dose).';
create index imaging_performances_item_idx on public.imaging_performances (imaging_order_item_id);
alter table public.imaging_order_items add constraint imaging_order_items_performance_same_item
  foreign key (performance_id, id) references public.imaging_performances (id, imaging_order_item_id);

create table public.imaging_reports (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid           not null references public.organizations (id),
  facility_id           uuid           not null,
  imaging_order_item_id uuid           not null,
  performance_id        uuid           not null,
  version               smallint       not null check (version between 1 and 100),
  technique             varchar(2000),
  findings              varchar(10000),
  conclusion            varchar(4000),
  -- Résultat grave à signaler tout de suite ; qui a été prévenu (obligatoire à la validation).
  is_critical           boolean        not null default false,
  critical_notice       varchar(500),
  correction_reason     varchar(500),
  written_by            uuid           not null references public.profiles (id),
  written_at            timestamptz    not null default now(),
  validated_at          timestamptz,
  validated_by          uuid           references public.profiles (id),
  created_at            timestamptz    not null default now(),
  created_by            uuid           default auth.uid(),
  updated_at            timestamptz    not null default now(),
  updated_by            uuid,
  constraint imaging_reports_version_unique unique (imaging_order_item_id, version),
  constraint imaging_reports_item
    foreign key (imaging_order_item_id, facility_id, organization_id)
    references public.imaging_order_items (id, facility_id, organization_id),
  constraint imaging_reports_performance
    foreign key (performance_id, imaging_order_item_id)
    references public.imaging_performances (id, imaging_order_item_id),
  constraint imaging_reports_correction_coherent check ((version > 1) = (correction_reason is not null)),
  constraint imaging_reports_notice_critical check (is_critical or critical_notice is null),
  constraint imaging_reports_validated_coherent check ((validated_at is null) = (validated_by is null)),
  constraint imaging_reports_validated_complete
    check (validated_at is null
           or (findings is not null and conclusion is not null and (not is_critical or critical_notice is not null)))
);
comment on table public.imaging_reports is
  'Compte rendu d''un examen, par version ; brouillon (lu par la radiologie seulement) puis validé et verrouillé.';

-- -----------------------------------------------------------------------------
-- Déclencheurs : numéro RAD, created_by, updated_at, audit (module « imaging »), verrous
-- -----------------------------------------------------------------------------
create trigger assign_number before insert on public.imaging_orders
  for each row execute function app.assign_document_number('IMAGING_ORDER', 'order_number');

-- Un examen est relié à un acte de la catégorie IMAGING, et cet acte n'en change plus.
create or replace function app.check_imaging_exam_service()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'imaging_exams' then
    if not exists (select 1 from public.service_catalog c
                   where c.id = new.service_catalog_id and c.category = 'IMAGING') then
      raise exception 'Reliez l''examen à un acte de la catégorie « Imagerie » du catalogue des prix.' using errcode = '22023';
    end if;
  elsif new.category <> 'IMAGING' and exists (select 1 from public.imaging_exams e where e.service_catalog_id = new.id) then
    raise exception 'Cet acte est le prix d''un examen d''imagerie : il reste dans la catégorie « Imagerie ».'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger check_service before insert or update of service_catalog_id on public.imaging_exams
  for each row execute function app.check_imaging_exam_service();
create trigger check_imaging_exam before update of category on public.service_catalog
  for each row execute function app.check_imaging_exam_service();

-- Verrou en base, quel que soit le chemin : rien ne s'efface (sauf un brouillon de compte rendu,
-- quand l'examen est à refaire) ; une demande annulée, une réalisation refusée et un compte rendu
-- validé ne changent plus ; une réalisation ne change que pour être refusée.
create or replace function app.guard_imaging()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_free text[] := array['updated_at', 'updated_by', 'status', 'rejected_at', 'rejected_by', 'reject_reason'];
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'Les données de la radiologie ne s''effacent pas en masse.' using errcode = '22023';
  end if;
  if tg_table_name = 'imaging_reports' then
    if old.validated_at is not null then
      raise exception 'Un compte rendu validé ne change plus : faites une correction.' using errcode = '22023';
    end if;
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    raise exception 'Les données de la radiologie ne s''effacent pas (désactivez ou annulez).' using errcode = '22023';
  end if;
  if tg_table_name = 'imaging_orders' then
    if old.status = 'CANCELLED' then
      raise exception 'Cette demande est annulée.' using errcode = '22023';
    end if;
  elsif tg_table_name = 'imaging_performances' then
    if old.status = 'REJECTED' or (to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free) then
      raise exception 'Un examen réalisé ne se modifie pas : notez-le « à refaire ».' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['imaging_exams', 'imaging_orders', 'imaging_order_items', 'imaging_performances', 'imaging_reports'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
    execute format('create trigger set_updated_at before update on public.%I
                      for each row execute function app.set_updated_at()', t);
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(''imaging'')', t);
    execute format('create trigger guard_imaging before update or delete on public.%I
                      for each row execute function app.guard_imaging()', t);
    execute format('create trigger guard_truncate before truncate on public.%I
                      for each statement execute function app.guard_imaging()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate, references, trigger, maintain on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Lecture : liste des examens pour toute l'organisation ; demandes avec imaging.view ;
-- brouillon de compte rendu seulement avec imaging.report.
-- -----------------------------------------------------------------------------
create policy imaging_exams_select on public.imaging_exams
  for select to authenticated using (organization_id = (select app.current_organization_id()));
create policy imaging_orders_select on public.imaging_orders
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('imaging.view', facility_id));
create policy imaging_order_items_select on public.imaging_order_items
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('imaging.view', facility_id));
create policy imaging_performances_select on public.imaging_performances
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('imaging.view', facility_id));
create policy imaging_reports_select on public.imaging_reports
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('imaging.view', facility_id)
         and (validated_at is not null or app.has_permission('imaging.report', facility_id)));

-- Journal d'audit (sinon identique à 20261223000800).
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
              or app.has_scoped_permission('anesthesia.view', facility_id))
         and (module <> 'maternity' or app.has_scoped_permission('maternity.view', facility_id))
         and (module <> 'lab' or app.has_scoped_permission('lab.view', facility_id))
         and (table_name not in ('lab_results', 'lab_result_notes')
              or app.has_scoped_permission('lab.enter_result', facility_id))
         and (module <> 'pharmacy' or app.has_scoped_permission('pharmacy.view', facility_id))
         and (table_name not in ('pharmacy_requests', 'pharmacy_request_items', 'pharmacy_administrations')
              or (select app.has_permission('patient.view')))
         and (module <> 'hospitalization' or app.has_scoped_permission('hospitalization.view_record', facility_id))
         and (module <> 'emergency' or app.has_scoped_permission('emergency.view_record', facility_id))
         and (module <> 'imaging' or app.has_scoped_permission('imaging.view', facility_id))
         -- Comptes rendus (y compris les brouillons) : seulement la radiologie.
         and (table_name <> 'imaging_reports' or app.has_scoped_permission('imaging.report', facility_id)));

-- -----------------------------------------------------------------------------
-- Lien facture → demande d'imagerie (même mécanisme que le laboratoire)
-- -----------------------------------------------------------------------------
alter table public.invoices add column imaging_order_id uuid;
alter table public.invoices add constraint invoices_imaging_order_same_facility
  foreign key (imaging_order_id, facility_id, patient_id) references public.imaging_orders (id, facility_id, patient_id);
alter table public.invoices drop constraint invoices_one_forfait_link;
alter table public.invoices add constraint invoices_one_forfait_link
  check (num_nonnulls(delivery_id, surgery_id, lab_order_id, admission_id, emergency_visit_id, imaging_order_id) <= 1);
comment on column public.invoices.imaging_order_id is
  'Demande d''imagerie que la facture règle (rempli seulement par bill_imaging_order / request_imaging_order_waiver).';
-- Une demande n'a qu'une facture non annulée.
create unique index invoices_one_per_imaging_order on public.invoices (imaging_order_id)
  where imaging_order_id is not null and status <> 'CANCELLED';

create or replace function app.billing_imaging_order_id()
returns uuid
language sql
stable
set search_path = ''
as $$ select nullif(current_setting('sigap.billing_imaging_order_id', true), '')::uuid $$;

-- link_imaging_order passe avant one_open_invoice_per_encounter (ordre alphabétique) : pas de venue.
create or replace function app.link_invoice_to_imaging_order()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.imaging_order_id := app.billing_imaging_order_id();
  if new.imaging_order_id is not null then
    if not exists (select 1 from public.imaging_orders o
                   where o.id = new.imaging_order_id and o.patient_id = new.patient_id and o.facility_id = new.facility_id) then
      raise exception 'Cette facture ne correspond pas au patient de la demande d''imagerie.' using errcode = '22023';
    end if;
    new.encounter_id := null;
  end if;
  return new;
end;
$$;
create trigger link_imaging_order before insert on public.invoices
  for each row execute function app.link_invoice_to_imaging_order();

-- L'acte d'un examen ne figure que sur la facture d'une demande qui contient cet examen, et
-- cette facture ne contient rien d'autre.
create or replace function app.check_imaging_invoice_line()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_order_id uuid;
begin
  select i.imaging_order_id into v_order_id from public.invoices i where i.id = new.invoice_id;
  if v_order_id is null then
    if exists (select 1 from public.imaging_exams e where e.service_catalog_id = new.service_id) then
      raise exception 'Un examen d''imagerie se facture depuis sa demande (liste « Examens à encaisser » de la caisse).'
        using errcode = '22023';
    end if;
  elsif not exists (select 1 from public.imaging_order_items it join public.imaging_exams e on e.id = it.imaging_exam_id
                    where it.imaging_order_id = v_order_id and e.service_catalog_id = new.service_id) then
    raise exception 'Cet acte ne fait pas partie de la demande d''imagerie facturée.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger check_imaging_line before insert on public.invoice_items
  for each row execute function app.check_imaging_invoice_line();

-- Demande annulée : sa facture ne s'encaisse plus et ne reçoit plus de dispense. Une facture émise
-- (dispense refusée) ne s'encaisse pas non plus si l'un de ses examens a été noté non réalisé depuis.
create or replace function app.guard_cancelled_imaging_invoice()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
begin
  if tg_table_name = 'invoice_waivers' and new.status not in ('REQUESTED', 'GRANTED') then
    return new;
  end if;
  select o.status into v_status from public.invoices i join public.imaging_orders o on o.id = i.imaging_order_id
  where i.id = new.invoice_id
  for share of o;
  if v_status = 'CANCELLED' then
    raise exception 'Cette demande d''imagerie a été annulée : elle ne s''encaisse plus.' using errcode = '22023';
  end if;
  if tg_table_name = 'payment_allocations' and exists (
       select 1 from public.invoices i
       join public.imaging_order_items it on it.imaging_order_id = i.imaging_order_id and it.status = 'NOT_DONE'
       join public.imaging_exams e on e.id = it.imaging_exam_id
       join public.invoice_items l on l.invoice_id = i.id and l.service_id = e.service_catalog_id
       where i.id = new.invoice_id) then
    raise exception 'Un examen de cette facture n''a pas été réalisé : le directeur financier l''annule, puis refaites la facture sans cet examen.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger guard_cancelled_imaging before insert on public.payment_allocations
  for each row execute function app.guard_cancelled_imaging_invoice();
create trigger guard_cancelled_imaging before insert or update of status on public.invoice_waivers
  for each row execute function app.guard_cancelled_imaging_invoice();

-- -----------------------------------------------------------------------------
-- Aides internes
-- -----------------------------------------------------------------------------

-- État du paiement d'une demande : NOT_BILLED, DUE, WAIVER_PENDING, PAID, WAIVED.
create or replace function app.imaging_payment(p_order_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select case when i.status = 'PAID' and exists (select 1 from public.invoice_waivers w
                                                    where w.invoice_id = i.id and w.status = 'GRANTED') then 'WAIVED'
                 when i.status = 'PAID' then 'PAID'
                 when exists (select 1 from public.invoice_waivers w
                              where w.invoice_id = i.id and w.status = 'REQUESTED') then 'WAIVER_PENDING'
                 else 'DUE' end
     from public.invoices i where i.imaging_order_id = p_order_id and i.status <> 'CANCELLED'), 'NOT_BILLED')
$$;

-- Demande verrouillée (FOR UPDATE), après contrôle de l'établissement et de la permission.
create or replace function app.lock_imaging_order(p_order_id uuid, p_permission text, p_denied text)
returns public.imaging_orders
language plpgsql
set search_path = ''
as $$
declare
  v_row public.imaging_orders;
begin
  select o.* into v_row from public.imaging_orders o
  where o.id = p_order_id and o.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids()) then
    raise exception 'Cette demande d''imagerie est introuvable.' using errcode = 'P0002';
  end if;
  if not app.has_permission(p_permission, v_row.facility_id) then
    -- Sans aucun accès à la radiologie : même réponse que pour une demande inexistante.
    if not app.has_permission('imaging.view', v_row.facility_id) then
      raise exception 'Cette demande d''imagerie est introuvable.' using errcode = 'P0002';
    end if;
    raise exception '%', p_denied using errcode = '42501';
  end if;
  select o.* into v_row from public.imaging_orders o where o.id = p_order_id for update;
  return v_row;
end;
$$;

-- Examen demandé verrouillé avec sa demande (ordre : demande, puis examen) ; 40001 s'il a changé.
create or replace function app.lock_imaging_item(p_item_id uuid, p_permission text, p_denied text,
                                                 p_expected_updated_at timestamptz)
returns public.imaging_order_items
language plpgsql
set search_path = ''
as $$
declare
  v_item  public.imaging_order_items;
  v_order public.imaging_orders;
begin
  select i.* into v_item from public.imaging_order_items i
  where i.id = p_item_id and i.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Cet examen est introuvable.' using errcode = 'P0002';
  end if;
  v_order := app.lock_imaging_order(v_item.imaging_order_id, p_permission, p_denied);
  if v_order.status = 'CANCELLED' then
    raise exception 'Cette demande d''imagerie est annulée.' using errcode = '22023';
  end if;
  select i.* into v_item from public.imaging_order_items i where i.id = p_item_id for update;
  if p_expected_updated_at is null or v_item.updated_at <> p_expected_updated_at then
    raise exception 'Cet examen a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  return v_item;
end;
$$;

-- Statut de la demande recalculé à partir de ses examens (après chaque geste).
create or replace function app.refresh_imaging_order_status(p_order_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_total     integer;
  v_validated integer;
  v_started   boolean;
  v_status    text;
begin
  -- Un examen non réalisé ne compte pas : la demande se termine avec les autres.
  select count(*) filter (where i.status <> 'NOT_DONE'), count(*) filter (where i.status = 'VALIDATED'),
         bool_or(i.status <> 'PENDING'
                 or exists (select 1 from public.imaging_performances p where p.imaging_order_item_id = i.id))
    into v_total, v_validated, v_started
  from public.imaging_order_items i where i.imaging_order_id = p_order_id;
  v_status := case when v_validated = v_total then 'COMPLETED'
                   when v_validated > 0 then 'PARTIAL'
                   when v_started then 'IN_PROGRESS'
                   else 'REQUESTED' end;
  update public.imaging_orders
     set status = v_status, completed_at = case when v_status = 'COMPLETED' then now() end
   where id = p_order_id and status <> v_status;
end;
$$;

-- Un nouveau compte rendu (ou un examen non réalisé) : le prescripteur doit relire.
create or replace function app.imaging_results_changed(p_order_id uuid)
returns void
language sql
set search_path = ''
as $$
  update public.imaging_orders set results_seen_at = null, results_seen_by = null
  where id = p_order_id and results_seen_at is not null
$$;

-- Motif obligatoire (500 caractères au plus).
create or replace function app.imaging_reason(p_reason text, p_missing text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_reason text := app.optional_text(p_reason, 500, 'Motif');
begin
  if v_reason is null then
    raise exception '%', p_missing using errcode = '22023';
  end if;
  return v_reason;
end;
$$;

-- Motif de l'examen, obligatoire.
create or replace function app.imaging_clinical_info(p_text text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_text text := app.optional_text(p_text, 1000, 'Motif de l''examen');
begin
  if v_text is null then
    raise exception 'Écrivez le motif de l''examen : ce que le médecin cherche.' using errcode = '22023';
  end if;
  return v_text;
end;
$$;

-- Grossesse : la question se pose de 12 à 55 ans, 5 ans de marge si l'âge est estimé (sauf sexe masculin), ou si une grossesse suivie
-- à la clinique est en cours (un dossier jamais clos, terme passé de 3 semaines, ne compte plus).
create or replace function app.imaging_pregnancy(p_patient_id uuid, out question boolean, out known boolean)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_patient public.patients;
  v_today   date;
  v_age     integer;
  v_margin  integer;
begin
  select p.* into v_patient from public.patients p where p.id = p_patient_id;
  v_today := app.org_today(v_patient.organization_id);
  v_age := extract(year from age(v_today, v_patient.birth_date));
  -- Âge estimé : marge de 5 ans de chaque côté.
  v_margin := case when v_patient.birth_date_is_estimated then 5 else 0 end;
  known := v_patient.gender <> 'M' and exists (
    select 1 from public.pregnancies g
    where g.patient_id = p_patient_id and g.status = 'ONGOING'
      and coalesce(g.expected_due_date, g.lmp_date + 280, app.org_date(g.organization_id, g.created_at) + 280) >= v_today - 21);
  question := known or (v_patient.gender <> 'M' and v_age between 12 - v_margin and 55 + v_margin);
end;
$$;

-- Contrôles communs à une demande (clinique ou ordonnance extérieure) : patient, priorité.
create or replace function app.check_imaging_request(p_patient_id uuid, p_priority text)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_status text;
begin
  select p.status into v_status from public.patients p
  where p.id = p_patient_id and p.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;
  if v_status = 'DECEASED' then
    raise exception 'Ce patient est enregistré comme décédé : pas de nouvelle demande d''imagerie.' using errcode = '22023';
  end if;
  if p_priority is null or p_priority not in ('ROUTINE', 'URGENT') then
    raise exception 'Priorité : normale ou urgente.' using errcode = '22023';
  end if;
end;
$$;

-- Examens d'une demande. p_items : [{"exam_id", "side": "LEFT"|"RIGHT"|"BOTH"|null}].
create or replace function app.add_imaging_items(p_order public.imaging_orders, p_items jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_item jsonb;
  v_exam public.imaging_exams;
  v_side text;
  v_seen uuid[] := array[]::uuid[];
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Choisissez au moins un examen.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 15 then
    raise exception 'Une demande ne peut pas dépasser 15 examens.' using errcode = '22023';
  end if;
  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Les examens demandés sont mal formés.' using errcode = '22023';
    end if;
    select e.* into v_exam from public.imaging_exams e
    where e.id = app.json_uuid(v_item, 'exam_id', 'Examen') and e.organization_id = p_order.organization_id;
    if not found then
      raise exception 'Cet examen est introuvable.' using errcode = 'P0002';
    end if;
    if not v_exam.is_active then
      raise exception 'L''examen « % » n''est plus proposé.', v_exam.name using errcode = '22023';
    end if;
    if v_exam.id = any (v_seen) then
      raise exception 'L''examen « % » est demandé deux fois : pour les deux côtés, choisissez « les deux ».', v_exam.name
        using errcode = '22023';
    end if;
    v_seen := v_seen || v_exam.id;
    v_side := app.json_text(v_item, 'side', 10, 'Côté');
    if v_exam.requires_side and (v_side is null or v_side not in ('LEFT', 'RIGHT', 'BOTH')) then
      raise exception 'Précisez le côté pour « % » : droit, gauche ou les deux.', v_exam.name using errcode = '22023';
    end if;
    if not v_exam.requires_side and v_side is not null then
      raise exception 'L''examen « % » n''a pas de côté.', v_exam.name using errcode = '22023';
    end if;
    insert into public.imaging_order_items (organization_id, facility_id, imaging_order_id, imaging_exam_id, side)
    values (p_order.organization_id, p_order.facility_id, p_order.id, v_exam.id, v_side);
  end loop;
end;
$$;

-- =============================================================================
-- Demande
-- =============================================================================

-- request_imaging_order : le soignant demande des examens, depuis une consultation, une CPN ou
-- une intervention (au plus une ; facultatif). La demande part tout de suite à la caisse et en radiologie.
create or replace function public.request_imaging_order(
  p_patient_id         uuid,
  p_facility_id        uuid,
  p_items              jsonb,
  p_clinical_info      text,
  p_priority           text default 'ROUTINE',
  p_consultation_id    uuid default null,
  p_antenatal_visit_id uuid default null,
  p_surgery_id         uuid default null,
  p_request_id         uuid default null
)
returns public.imaging_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org       uuid := app.current_organization_id();
  v_row       public.imaging_orders;
  v_encounter uuid;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('imaging.request', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de demander des examens d''imagerie dans cet établissement.'
      using errcode = '42501';
  end if;
  -- Même demande déjà enregistrée (double clic, réseau coupé) : même résultat, rien de plus.
  if p_request_id is not null then
    select o.* into v_row from public.imaging_orders o where o.organization_id = v_org and o.request_id = p_request_id;
    if found then
      if v_row.prescriber_id is distinct from auth.uid() or v_row.patient_id is distinct from p_patient_id
         or v_row.facility_id is distinct from p_facility_id then
        raise exception 'Cette demande a déjà servi pour d''autres examens.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  perform app.check_imaging_request(p_patient_id, p_priority);
  if num_nonnulls(p_consultation_id, p_antenatal_visit_id, p_surgery_id) > 1 then
    raise exception 'Une demande vient d''une seule consultation, CPN ou intervention.' using errcode = '22023';
  end if;

  -- Origine : même patient, même établissement ; la venue suit.
  if p_consultation_id is not null then
    select c.encounter_id into v_encounter from public.consultations c
    where c.id = p_consultation_id and c.patient_id = p_patient_id and c.facility_id = p_facility_id;
    if not found then
      raise exception 'Cette consultation ne correspond pas à ce patient.' using errcode = '22023';
    end if;
  elsif p_antenatal_visit_id is not null then
    select v.encounter_id into v_encounter from public.antenatal_visits v
    where v.id = p_antenatal_visit_id and v.patient_id = p_patient_id and v.facility_id = p_facility_id;
    if not found then
      raise exception 'Cette consultation prénatale ne correspond pas à cette patiente.' using errcode = '22023';
    end if;
  elsif p_surgery_id is not null then
    perform 1 from public.surgeries s
    where s.id = p_surgery_id and s.patient_id = p_patient_id and s.facility_id = p_facility_id
      and s.status <> 'CANCELLED';
    if not found then
      raise exception 'Cette intervention ne correspond pas à ce patient ou a été annulée.' using errcode = '22023';
    end if;
  end if;

  insert into public.imaging_orders (organization_id, facility_id, patient_id, encounter_id, consultation_id,
                                     antenatal_visit_id, surgery_id, prescriber_id, priority, clinical_info, request_id)
  values (v_org, p_facility_id, p_patient_id, v_encounter, p_consultation_id, p_antenatal_visit_id, p_surgery_id,
          auth.uid(), p_priority, app.imaging_clinical_info(p_clinical_info), p_request_id)
  returning * into v_row;
  perform app.add_imaging_items(v_row, p_items);
  perform app.emit_event('imaging.order_requested', 'imaging_order', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
exception when unique_violation then
  -- Deux envois simultanés de la même demande.
  raise exception 'Cette demande vient d''être enregistrée. Rechargez.' using errcode = '40001';
end;
$$;
comment on function public.request_imaging_order is
  'Demande des examens d''imagerie pour un patient (imaging.request), avec leur motif.';

-- request_external_imaging_order : patient venu avec l'ordonnance d'un médecin extérieur. « Urgent »
-- ouvre l'examen avant paiement : seule la radiologie (imaging.perform) en décide.
create or replace function public.request_external_imaging_order(
  p_patient_id    uuid,
  p_facility_id   uuid,
  p_items         jsonb,
  p_clinical_info text,
  p_prescriber    text,
  p_origin        text default null,
  p_contact       text default null,
  p_priority      text default 'ROUTINE',
  p_request_id    uuid default null
)
returns public.imaging_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org        uuid := app.current_organization_id();
  v_row        public.imaging_orders;
  v_prescriber text := app.optional_text(p_prescriber, 150, 'Prescripteur');
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('imaging.request_external', p_facility_id) then
    raise exception 'Vous n''avez pas le droit d''enregistrer une ordonnance extérieure dans cet établissement.'
      using errcode = '42501';
  end if;
  if p_request_id is not null then
    select o.* into v_row from public.imaging_orders o where o.organization_id = v_org and o.request_id = p_request_id;
    if found then
      if v_row.created_by is distinct from auth.uid() or v_row.patient_id is distinct from p_patient_id
         or v_row.facility_id is distinct from p_facility_id or v_row.external_prescriber is null then
        raise exception 'Cette demande a déjà servi pour d''autres examens.' using errcode = '22023';
      end if;
      -- Sans imaging.view (accueil) : rien de ce que la radiologie a noté depuis.
      if not app.has_permission('imaging.view', p_facility_id) then
        v_row.status := 'REQUESTED';
        v_row.scheduled_at := null;
        v_row.schedule_note := null;
        v_row.completed_at := null;
        v_row.cancelled_at := null;
        v_row.cancelled_by := null;
        v_row.cancel_reason := null;
      end if;
      return v_row;
    end if;
  end if;
  perform app.check_imaging_request(p_patient_id, p_priority);
  if v_prescriber is null or length(v_prescriber) < 3 then
    raise exception 'Indiquez le nom du médecin qui a rédigé l''ordonnance.' using errcode = '22023';
  end if;
  if p_priority = 'URGENT' and not app.has_permission('imaging.perform', p_facility_id) then
    raise exception 'Seule la radiologie marque une ordonnance extérieure « urgente ».' using errcode = '42501';
  end if;
  insert into public.imaging_orders (organization_id, facility_id, patient_id, external_prescriber, external_origin,
                                     external_contact, priority, clinical_info, request_id)
  values (v_org, p_facility_id, p_patient_id, v_prescriber, app.optional_text(p_origin, 150, 'Établissement'),
          app.optional_text(p_contact, 50, 'Téléphone du prescripteur'), p_priority,
          app.imaging_clinical_info(p_clinical_info), p_request_id)
  returning * into v_row;
  perform app.add_imaging_items(v_row, p_items);
  perform app.emit_event('imaging.order_requested', 'imaging_order', v_row.id, v_row.facility_id,
                         jsonb_build_object('external', true));
  return v_row;
exception when unique_violation then
  raise exception 'Cette demande vient d''être enregistrée. Rechargez.' using errcode = '40001';
end;
$$;
comment on function public.request_external_imaging_order is
  'Enregistre une demande d''imagerie sur ordonnance extérieure (imaging.request_external).';

-- imaging_pending_exams : parmi les examens cochés, ceux déjà demandés et pas encore rendus pour
-- ce patient (numéro de demande seulement), pour ne pas les faire payer deux fois.
create or replace function public.imaging_pending_exams(p_patient_id uuid, p_facility_id uuid, p_exam_ids uuid[])
returns table (imaging_exam_id uuid, order_number varchar)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not (app.has_permission('imaging.request_external', p_facility_id)
             or app.has_permission('imaging.view', p_facility_id)) then
    raise exception 'Vous n''avez pas accès à la radiologie de cet établissement.' using errcode = '42501';
  end if;
  if cardinality(p_exam_ids) > 15 then
    raise exception 'Une demande ne peut pas dépasser 15 examens.' using errcode = '22023';
  end if;
  return query
  select distinct on (i.imaging_exam_id) i.imaging_exam_id, o.order_number
  from public.imaging_orders o join public.imaging_order_items i on i.imaging_order_id = o.id
  where o.patient_id = p_patient_id and o.facility_id = p_facility_id
    and o.organization_id = app.current_organization_id()
    and o.status not in ('CANCELLED', 'COMPLETED') and i.status not in ('VALIDATED', 'NOT_DONE')
    and i.imaging_exam_id = any (coalesce(p_exam_ids, '{}'))
  order by i.imaging_exam_id, o.requested_at;
end;
$$;
comment on function public.imaging_pending_exams is
  'Examens d''imagerie déjà demandés et pas encore rendus pour un patient (imaging.request_external ou imaging.view).';

-- imaging_pregnancy_check : faut-il poser la question de la grossesse, et une grossesse suivie à la
-- clinique est-elle en cours ? Pour le prescripteur, et pour la radiologie si elle a une demande.
create or replace function public.imaging_pregnancy_check(p_patient_id uuid, p_facility_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_check record;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not exists (select 1 from public.patients p where p.id = p_patient_id
                    and p.organization_id = app.current_organization_id())
     or not (app.has_permission('imaging.request', p_facility_id)
             or (app.has_permission('imaging.perform', p_facility_id)
                 and exists (select 1 from public.imaging_orders o where o.patient_id = p_patient_id
                             and o.facility_id = p_facility_id and o.status <> 'CANCELLED'
                             and exists (select 1 from public.imaging_order_items i
                                         join public.imaging_exams e on e.id = i.imaging_exam_id
                                         where i.imaging_order_id = o.id and i.status = 'PENDING' and e.uses_radiation)))) then
    raise exception 'Vous n''avez pas accès à cette information.' using errcode = '42501';
  end if;
  select * into v_check from app.imaging_pregnancy(p_patient_id);
  return jsonb_build_object('question', v_check.question, 'known', v_check.known);
end;
$$;
comment on function public.imaging_pregnancy_check is
  'Question de la grossesse à poser avant un examen à rayons X, et grossesse suivie en cours (imaging.request ou imaging.perform).';

-- cancel_imaging_order : avant toute réalisation, et tant qu'il n'y a pas de facture.
create or replace function public.cancel_imaging_order(p_order_id uuid, p_reason text)
returns public.imaging_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.imaging_orders;
  v_number text;
begin
  select o.* into v_row from public.imaging_orders o
  where o.id = p_order_id and o.organization_id = app.current_organization_id();
  v_row := app.lock_imaging_order(
    p_order_id, case when app.has_permission('imaging.perform', v_row.facility_id) then 'imaging.perform' else 'imaging.request' end,
    'Vous n''avez pas le droit d''annuler une demande d''imagerie.');
  if v_row.status = 'CANCELLED' then
    raise exception 'Cette demande est déjà annulée.' using errcode = '22023';
  end if;
  if v_row.status <> 'REQUESTED' then
    raise exception 'Un examen a déjà été réalisé ou noté non réalisé : la demande ne s''annule plus.' using errcode = '22023';
  end if;
  -- Toute nouvelle facture passe par le verrou de la demande (pris ci-dessus).
  select i.invoice_number into v_number from public.invoices i
  where i.imaging_order_id = v_row.id and i.status <> 'CANCELLED';
  if found then
    raise exception 'Cette demande est facturée (%) : le directeur financier doit d''abord annuler la facture.', v_number
      using errcode = '22023';
  end if;
  update public.imaging_orders
     set status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid(),
         cancel_reason = app.imaging_reason(p_reason, 'Indiquez le motif de l''annulation.')
   where id = v_row.id
  returning * into v_row;
  perform app.emit_event('imaging.order_cancelled', 'imaging_order', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.cancel_imaging_order is
  'Annule une demande d''imagerie avant toute réalisation et toute facture (imaging.request ou imaging.perform).';

-- schedule_imaging_order : fixe, change ou retire (p_scheduled_at vide) le rendez-vous.
create or replace function public.schedule_imaging_order(
  p_order_id uuid, p_expected_updated_at timestamptz, p_scheduled_at timestamptz, p_note text default null)
returns public.imaging_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  public.imaging_orders;
  v_note text := app.optional_text(p_note, 500, 'Consigne');
begin
  v_row := app.lock_imaging_order(p_order_id, 'imaging.perform', 'Vous n''avez pas le droit de donner un rendez-vous.');
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette demande a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  if not exists (select 1 from public.imaging_order_items i where i.imaging_order_id = v_row.id and i.status = 'PENDING')
     or v_row.status = 'CANCELLED' then
    raise exception 'Cette demande n''a plus d''examen à réaliser.' using errcode = '22023';
  end if;
  if p_scheduled_at is null and v_note is not null then
    raise exception 'Indiquez la date et l''heure du rendez-vous.' using errcode = '22023';
  end if;
  if p_scheduled_at is distinct from v_row.scheduled_at
     and (p_scheduled_at < now() - interval '5 minutes' or p_scheduled_at > now() + interval '1 year') then
    raise exception 'Rendez-vous : choisissez une date à venir, dans l''année.' using errcode = '22023';
  end if;
  update public.imaging_orders set scheduled_at = p_scheduled_at, schedule_note = v_note
  where id = v_row.id returning * into v_row;
  perform app.emit_event('imaging.order_scheduled', 'imaging_order', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.schedule_imaging_order is
  'Fixe, change ou retire le rendez-vous d''une demande d''imagerie (imaging.perform).';

-- =============================================================================
-- Réalisation
-- =============================================================================

create or replace function public.perform_imaging_exam(
  p_item_id             uuid,
  p_expected_updated_at timestamptz,
  p_performed_at        timestamptz default null,
  p_side                text        default null,
  p_images_count        integer     default null,
  p_dose                text        default null,
  p_pregnancy           text        default null,
  p_pregnancy_note      text        default null,
  p_contrast_product    text        default null,
  p_contrast_checked    boolean     default false,
  p_note                text        default null
)
returns public.imaging_order_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item      public.imaging_order_items;
  v_order     public.imaging_orders;
  v_exam      public.imaging_exams;
  v_check     record;
  v_perf_id   uuid;
  v_at        timestamptz;
  v_preg_note text := app.optional_text(p_pregnancy_note, 500, 'Grossesse');
  v_contrast  text := app.optional_text(p_contrast_product, 200, 'Produit de contraste');
  v_note      text := app.optional_text(p_note, 1000, 'Remarque');
begin
  v_item := app.lock_imaging_item(p_item_id, 'imaging.perform', 'Vous n''avez pas le droit de réaliser un examen d''imagerie.',
                                  p_expected_updated_at);
  if v_item.status <> 'PENDING' then
    raise exception '%', case v_item.status when 'NOT_DONE' then 'Cet examen est noté non réalisé.'
                                            else 'Cet examen est déjà réalisé.' end using errcode = '22023';
  end if;
  select o.* into v_order from public.imaging_orders o where o.id = v_item.imaging_order_id;
  select e.* into v_exam from public.imaging_exams e where e.id = v_item.imaging_exam_id;
  if v_order.priority <> 'URGENT' and app.imaging_payment(v_order.id) not in ('PAID', 'WAIVED') then
    raise exception 'Ces examens ne sont pas encore payés : le patient passe d''abord à la caisse.' using errcode = '22023';
  end if;
  v_at := app.past_time(p_performed_at, interval '2 days', 'Examen');
  if v_at < v_order.requested_at - interval '5 minutes' then
    raise exception 'Examen : l''heure est avant la demande.' using errcode = '22023';
  end if;
  if exists (select 1 from public.imaging_performances p
             where p.imaging_order_item_id = v_item.id and p.performed_at > v_at) then
    raise exception 'Examen refait : l''heure est avant celle de l''examen refusé.' using errcode = '22023';
  end if;
  if p_side is distinct from v_item.side then
    raise exception '%', case
        when v_item.side is null then 'Cet examen n''a pas de côté.'
        when p_side is null then 'Confirmez le côté examiné.'
        else 'Côté différent de la demande (' || case v_item.side when 'LEFT' then 'gauche' when 'RIGHT' then 'droit' else 'les deux' end
             || ') : vérifiez avec le patient et le prescripteur.' end
      using errcode = '22023', hint = 'SIDE';
  end if;
  if p_images_count is not null and p_images_count not between 1 and 9999 then
    raise exception 'Nombre d''images : entre 1 et 9999.' using errcode = '22023';
  end if;

  -- Grossesse : question obligatoire avant des rayons X ; oui ou peut-être se justifie.
  if v_exam.uses_radiation then
    select * into v_check from app.imaging_pregnancy(v_order.patient_id);
    if p_pregnancy is not null and p_pregnancy not in ('NO', 'POSSIBLE', 'YES') then
      raise exception 'Grossesse : répondez non, peut-être ou oui.' using errcode = '22023';
    end if;
    if v_check.question and p_pregnancy is null then
      raise exception 'Demandez à la patiente si elle est ou peut être enceinte avant cet examen à rayons X. Si elle ne peut pas répondre, choisissez « peut-être ».'
        using errcode = '22023', hint = 'PREGNANCY';
    end if;
    if v_check.known and p_pregnancy <> 'YES' then
      raise exception 'Une grossesse en cours est suivie à la clinique pour cette patiente : répondez « oui » et indiquez le médecin qui a donné son accord.'
        using errcode = '22023', hint = 'PREGNANCY';
    end if;
    if p_pregnancy in ('POSSIBLE', 'YES') and v_preg_note is null then
      raise exception 'Grossesse possible ou en cours : écrivez pourquoi l''examen est nécessaire et quel médecin a donné son accord.'
        using errcode = '22023', hint = 'PREGNANCY';
    end if;
    if p_pregnancy = 'NO' or p_pregnancy is null then
      v_preg_note := null;
    end if;
  else
    p_pregnancy := null;
    v_preg_note := null;
  end if;

  if v_contrast is not null and not coalesce(p_contrast_checked, false) then
    raise exception 'Avant une injection, vérifiez les allergies et la fonction des reins, puis cochez la case.'
      using errcode = '22023';
  end if;
  if v_exam.uses_contrast and v_contrast is null and v_note is null then
    raise exception 'Cet examen prévoit un produit de contraste : indiquez le produit, ou expliquez dans la remarque pourquoi il n''a pas été injecté.'
      using errcode = '22023';
  end if;

  insert into public.imaging_performances (organization_id, facility_id, imaging_order_item_id, performed_at, performed_by,
                                           side, images_count, dose, pregnancy, pregnancy_note, contrast_product,
                                           contrast_checked, note)
  values (v_item.organization_id, v_item.facility_id, v_item.id, v_at, auth.uid(), v_item.side, p_images_count,
          app.optional_text(p_dose, 100, 'Dose'), p_pregnancy, v_preg_note, v_contrast, v_contrast is not null, v_note)
  returning id into v_perf_id;
  update public.imaging_order_items set status = 'PERFORMED', performance_id = v_perf_id
  where id = v_item.id returning * into v_item;
  perform app.refresh_imaging_order_status(v_order.id);
  perform app.emit_event('imaging.exam_performed', 'imaging_order', v_order.id, v_order.facility_id,
                         jsonb_build_object('item_id', v_item.id));
  return v_item;
end;
$$;
comment on function public.perform_imaging_exam is
  'Note un examen d''imagerie réalisé (payé ou urgent), avec la question de la grossesse et du contraste (imaging.perform).';

-- redo_imaging_exam : examen à refaire (cliché raté, mauvais côté, mauvais patient…), sans nouveau
-- paiement. La réalisation refusée reste lisible avec sa dose ; un brouillon de compte rendu
-- s'efface. Après validation (radiologue seulement), l'ancien compte rendu reste lisible mais sa
-- réalisation est refusée : il est annulé, et le suivant sera une nouvelle version.
create or replace function public.redo_imaging_exam(p_item_id uuid, p_expected_updated_at timestamptz, p_reason text)
returns public.imaging_order_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item      public.imaging_order_items;
  v_reason    text := app.imaging_reason(p_reason, 'Indiquez pourquoi l''examen est à refaire.');
  v_perf      uuid;
  v_validated boolean;
begin
  v_item := app.lock_imaging_item(p_item_id, 'imaging.perform', 'Vous n''avez pas le droit de faire refaire un examen.',
                                  p_expected_updated_at);
  if v_item.status not in ('PERFORMED', 'REPORTED', 'VALIDATED') then
    raise exception 'Cet examen n''est pas encore réalisé.' using errcode = '22023';
  end if;
  if v_item.status <> 'PERFORMED' and not app.has_permission('imaging.report', v_item.facility_id) then
    raise exception 'Le radiologue a commencé ou validé le compte rendu : lui seul peut faire refaire cet examen.'
      using errcode = '42501';
  end if;
  v_perf := v_item.performance_id;
  v_validated := v_item.status = 'VALIDATED';
  if v_validated and v_item.version >= 100 then
    raise exception 'Trop de corrections pour cet examen.' using errcode = '22023';
  end if;
  delete from public.imaging_reports r where r.imaging_order_item_id = v_item.id and r.validated_at is null;
  update public.imaging_order_items
     set status = 'PENDING', performance_id = null, version = version + case when v_validated then 1 else 0 end
   where id = v_item.id returning * into v_item;
  update public.imaging_performances
     set status = 'REJECTED', rejected_at = now(), rejected_by = auth.uid(), reject_reason = v_reason
   where id = v_perf;
  if v_validated then
    perform app.imaging_results_changed(v_item.imaging_order_id);
  end if;
  perform app.refresh_imaging_order_status(v_item.imaging_order_id);
  perform app.emit_event(case when v_validated then 'imaging.report_cancelled' else 'imaging.exam_rejected' end,
                         'imaging_order', v_item.imaging_order_id, v_item.facility_id,
                         jsonb_build_object('item_id', v_item.id));
  return v_item;
end;
$$;
comment on function public.redo_imaging_exam is
  'Note un examen réalisé comme « à refaire », avec un motif (imaging.perform ; imaging.report si le compte rendu est commencé ou validé).';

-- mark_imaging_item_not_done : examen impossible (panne, patient absent ou qui refuse…). Un
-- remboursement éventuel passe par le directeur financier, comme au laboratoire.
create or replace function public.mark_imaging_item_not_done(p_item_id uuid, p_expected_updated_at timestamptz, p_reason text)
returns public.imaging_order_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item   public.imaging_order_items;
  v_reason text := app.imaging_reason(p_reason, 'Indiquez pourquoi l''examen n''a pas été réalisé.');
begin
  v_item := app.lock_imaging_item(p_item_id, 'imaging.perform', 'Vous n''avez pas le droit de noter un examen non réalisé.',
                                  p_expected_updated_at);
  if v_item.status <> 'PENDING' then
    raise exception '%', case v_item.status when 'NOT_DONE' then 'Cet examen est déjà noté non réalisé.'
                                            else 'Cet examen est déjà réalisé.' end using errcode = '22023';
  end if;
  update public.imaging_order_items
     set status = 'NOT_DONE', not_done_reason = v_reason, not_done_at = now(), not_done_by = auth.uid()
   where id = v_item.id returning * into v_item;
  perform app.imaging_results_changed(v_item.imaging_order_id);
  perform app.refresh_imaging_order_status(v_item.imaging_order_id);
  perform app.emit_event('imaging.item_not_done', 'imaging_order', v_item.imaging_order_id, v_item.facility_id,
                         jsonb_build_object('item_id', v_item.id));
  return v_item;
end;
$$;
comment on function public.mark_imaging_item_not_done is
  'Note un examen d''imagerie non réalisé, avec un motif (imaging.perform).';

-- restore_imaging_item : l'examen noté non réalisé redevient possible (appareil réparé, patient
-- revenu), sans nouveau paiement s'il a été facturé.
create or replace function public.restore_imaging_item(p_item_id uuid, p_expected_updated_at timestamptz)
returns public.imaging_order_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.imaging_order_items;
begin
  v_item := app.lock_imaging_item(p_item_id, 'imaging.perform', 'Vous n''avez pas le droit de remettre un examen à faire.',
                                  p_expected_updated_at);
  if v_item.status <> 'NOT_DONE' then
    raise exception 'Cet examen n''est pas noté non réalisé.' using errcode = '22023';
  end if;
  -- Facturée après coup, la demande ne comprend pas cet examen : il n'a pas été payé.
  if exists (select 1 from public.invoices i where i.imaging_order_id = v_item.imaging_order_id and i.status <> 'CANCELLED')
     and not exists (
       select 1 from public.invoices i
       join public.invoice_items l on l.invoice_id = i.id
       join public.imaging_exams e on e.service_catalog_id = l.service_id
       where i.imaging_order_id = v_item.imaging_order_id and i.status <> 'CANCELLED' and e.id = v_item.imaging_exam_id) then
    raise exception 'Cet examen ne figure pas sur la facture de la demande : faites une nouvelle demande.' using errcode = '22023';
  end if;
  update public.imaging_order_items
     set status = 'PENDING', not_done_reason = null, not_done_at = null, not_done_by = null
   where id = v_item.id returning * into v_item;
  perform app.refresh_imaging_order_status(v_item.imaging_order_id);
  perform app.emit_event('imaging.item_restored', 'imaging_order', v_item.imaging_order_id, v_item.facility_id,
                         jsonb_build_object('item_id', v_item.id));
  return v_item;
end;
$$;
comment on function public.restore_imaging_item is
  'Remet à faire un examen noté non réalisé, s''il n''a pas été écarté de la facture (imaging.perform).';

-- =============================================================================
-- Compte rendu
-- =============================================================================

-- Brouillon enregistré (créé ou remplacé) pour la version en cours.
create or replace function public.save_imaging_report(
  p_item_id             uuid,
  p_expected_updated_at timestamptz,
  p_technique           text,
  p_findings            text,
  p_conclusion          text,
  p_is_critical         boolean default false,
  p_critical_notice     text    default null
)
returns public.imaging_order_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item       public.imaging_order_items;
  v_technique  text := app.optional_text(p_technique, 2000, 'Technique');
  v_findings   text := app.optional_text(p_findings, 10000, 'Résultats');
  v_conclusion text := app.optional_text(p_conclusion, 4000, 'Conclusion');
  v_critical   boolean := coalesce(p_is_critical, false);
  v_notice     text := app.optional_text(p_critical_notice, 500, 'Personne prévenue');
begin
  v_item := app.lock_imaging_item(p_item_id, 'imaging.report', 'Seul le radiologue rédige un compte rendu.', p_expected_updated_at);
  if v_item.status not in ('PERFORMED', 'REPORTED') then
    raise exception '%', case v_item.status when 'VALIDATED' then 'Ce compte rendu est déjà validé : faites une correction.'
                                            when 'NOT_DONE' then 'Cet examen est noté non réalisé.'
                                            else 'Cet examen n''est pas encore réalisé.' end using errcode = '22023';
  end if;
  if num_nonnulls(v_technique, v_findings, v_conclusion) = 0 then
    raise exception 'Écrivez au moins une partie du compte rendu.' using errcode = '22023';
  end if;
  insert into public.imaging_reports (organization_id, facility_id, imaging_order_item_id, performance_id, version, technique,
                                      findings, conclusion, is_critical, critical_notice, correction_reason, written_by)
  values (v_item.organization_id, v_item.facility_id, v_item.id, v_item.performance_id, v_item.version, v_technique,
          v_findings, v_conclusion, v_critical, case when v_critical then v_notice end,
          -- Version suivante avant validation : l'examen a été refait après un compte rendu validé.
          case when v_item.version > 1 then 'Examen refait' end, auth.uid())
  on conflict (imaging_order_item_id, version) do update
    set technique = excluded.technique, findings = excluded.findings, conclusion = excluded.conclusion,
        is_critical = excluded.is_critical, critical_notice = excluded.critical_notice,
        written_by = excluded.written_by, written_at = now();
  -- updated_at change à chaque enregistrement : un autre écran ouvert reçoit 40001.
  update public.imaging_order_items set status = 'REPORTED' where id = v_item.id returning * into v_item;
  return v_item;
end;
$$;
comment on function public.save_imaging_report is
  'Enregistre le brouillon du compte rendu d''un examen réalisé (imaging.report).';

-- Compte rendu complet avant validation.
create or replace function app.check_imaging_report(p_technique text, p_findings text, p_conclusion text, p_is_critical boolean, p_notice text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_findings is null or p_conclusion is null then
    raise exception 'Un compte rendu validé contient les résultats et la conclusion.' using errcode = '22023';
  end if;
  if concat(p_technique, p_findings, p_conclusion) like '%\_\_\_%' then
    raise exception 'Le compte rendu contient encore « ___ » : complétez ou effacez ces passages du modèle.' using errcode = '22023';
  end if;
  if p_is_critical and p_notice is null then
    raise exception 'Résultat à signaler tout de suite : écrivez qui a été prévenu et à quelle heure.' using errcode = '22023';
  end if;
end;
$$;

create or replace function public.validate_imaging_report(p_item_id uuid, p_expected_updated_at timestamptz)
returns public.imaging_order_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item   public.imaging_order_items;
  v_report public.imaging_reports;
begin
  v_item := app.lock_imaging_item(p_item_id, 'imaging.report', 'Seul le radiologue valide un compte rendu.', p_expected_updated_at);
  if v_item.status <> 'REPORTED' then
    raise exception '%', case v_item.status when 'VALIDATED' then 'Ce compte rendu est déjà validé.'
                                            else 'Rédigez d''abord le compte rendu.' end using errcode = '22023';
  end if;
  select r.* into v_report from public.imaging_reports r
  where r.imaging_order_item_id = v_item.id and r.version = v_item.version;
  perform app.check_imaging_report(v_report.technique, v_report.findings, v_report.conclusion, v_report.is_critical, v_report.critical_notice);
  update public.imaging_reports set validated_at = now(), validated_by = auth.uid() where id = v_report.id;
  update public.imaging_order_items set status = 'VALIDATED' where id = v_item.id returning * into v_item;
  perform app.imaging_results_changed(v_item.imaging_order_id);
  perform app.refresh_imaging_order_status(v_item.imaging_order_id);
  perform app.emit_event('imaging.report_validated', 'imaging_order', v_item.imaging_order_id, v_item.facility_id,
                         jsonb_build_object('item_id', v_item.id));
  return v_item;
end;
$$;
comment on function public.validate_imaging_report is
  'Valide un compte rendu : visible du prescripteur, verrouillé (imaging.report).';

-- correct_imaging_report : nouvelle version complète, validée d'office, avec un motif.
create or replace function public.correct_imaging_report(
  p_item_id             uuid,
  p_expected_updated_at timestamptz,
  p_technique           text,
  p_findings            text,
  p_conclusion          text,
  p_is_critical         boolean,
  p_critical_notice     text,
  p_reason              text
)
returns public.imaging_order_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item       public.imaging_order_items;
  v_reason     text := app.imaging_reason(p_reason, 'Indiquez le motif de la correction.');
  v_technique  text := app.optional_text(p_technique, 2000, 'Technique');
  v_findings   text := app.optional_text(p_findings, 10000, 'Résultats');
  v_conclusion text := app.optional_text(p_conclusion, 4000, 'Conclusion');
  v_critical   boolean := coalesce(p_is_critical, false);
  v_notice     text := app.optional_text(p_critical_notice, 500, 'Personne prévenue');
begin
  v_item := app.lock_imaging_item(p_item_id, 'imaging.report', 'Seul le radiologue corrige un compte rendu.', p_expected_updated_at);
  if v_item.status <> 'VALIDATED' then
    raise exception 'Ce compte rendu n''est pas encore validé : modifiez simplement le brouillon.' using errcode = '22023';
  end if;
  if v_item.version >= 100 then
    raise exception 'Trop de corrections pour cet examen.' using errcode = '22023';
  end if;
  perform app.check_imaging_report(v_technique, v_findings, v_conclusion, v_critical, v_notice);
  insert into public.imaging_reports (organization_id, facility_id, imaging_order_item_id, performance_id, version, technique,
                                      findings, conclusion, is_critical, critical_notice, correction_reason, written_by,
                                      validated_at, validated_by)
  values (v_item.organization_id, v_item.facility_id, v_item.id, v_item.performance_id, v_item.version + 1, v_technique,
          v_findings, v_conclusion, v_critical, case when v_critical then v_notice end, v_reason, auth.uid(), now(), auth.uid());
  update public.imaging_order_items set version = version + 1 where id = v_item.id returning * into v_item;
  perform app.imaging_results_changed(v_item.imaging_order_id);
  perform app.emit_event('imaging.report_corrected', 'imaging_order', v_item.imaging_order_id, v_item.facility_id,
                         jsonb_build_object('item_id', v_item.id));
  return v_item;
end;
$$;
comment on function public.correct_imaging_report is
  'Corrige un compte rendu validé : nouvelle version avec un motif, l''ancienne reste lisible (imaging.report).';

-- mark_imaging_results_seen : le médecin confirme ce qu'il a VU ([{id, status, version}] des examens
-- rendus, non réalisés, ou refaits après un compte rendu annulé : version > 1) ; 40001 si la radiologie a rendu ou corrigé un compte rendu entre-temps.
create or replace function public.mark_imaging_results_seen(p_order_id uuid, p_seen jsonb)
returns public.imaging_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row     public.imaging_orders;
  v_current jsonb;
  v_given   jsonb;
begin
  v_row := app.lock_imaging_order(p_order_id, 'imaging.request', 'Vous n''avez pas le droit de marquer ces comptes rendus comme vus.');
  if v_row.prescriber_id is null then
    raise exception 'Demande d''un prescripteur extérieur : le compte rendu est remis au patient.' using errcode = '22023';
  end if;
  if p_seen is null or jsonb_typeof(p_seen) <> 'array' then
    raise exception 'Indiquez les comptes rendus lus.' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'status', i.status, 'version', i.version) order by i.id), '[]')
    into v_current
  from public.imaging_order_items i
  where i.imaging_order_id = v_row.id and (i.status in ('VALIDATED', 'NOT_DONE') or i.version > 1);
  if v_current = '[]'::jsonb then
    raise exception 'Aucun compte rendu validé pour cette demande.' using errcode = '22023';
  end if;
  begin
    select coalesce(jsonb_agg(jsonb_build_object('id', (e ->> 'id')::uuid, 'status', e ->> 'status',
                                                 'version', (e ->> 'version')::int) order by (e ->> 'id')::uuid), '[]')
      into v_given
    from jsonb_array_elements(p_seen) e;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'Les comptes rendus lus sont mal formés.' using errcode = '22023';
  end;
  if v_current <> v_given then
    raise exception 'La radiologie a rendu ou corrigé un compte rendu entre-temps : relisez la demande.' using errcode = '40001';
  end if;
  if v_row.results_seen_at is null then
    update public.imaging_orders set results_seen_at = now(), results_seen_by = auth.uid()
    where id = v_row.id returning * into v_row;
    perform app.emit_event('imaging.results_seen', 'imaging_order', v_row.id, v_row.facility_id,
                           '{}'::jsonb);
  end if;
  return v_row;
end;
$$;
comment on function public.mark_imaging_results_seen is
  'Marque les comptes rendus d''une demande comme vus (imaging.request), s''ils n''ont pas changé depuis la lecture (40001).';

-- imaging_worklist : demandes en cours, et terminées depuis p_since (par défaut aujourd'hui).
-- Urgentes d'abord, puis par rendez-vous ou heure de demande.
create or replace function public.imaging_worklist(p_facility_id uuid, p_since date default null)
returns table (
  imaging_order_id   uuid,
  order_number       varchar,
  priority           varchar,
  status             varchar,
  requested_at       timestamptz,
  scheduled_at       timestamptz,
  completed_at       timestamptz,
  patient_id         uuid,
  patient_number     varchar,
  patient_name       text,
  patient_gender     varchar,
  patient_birth_date date,
  prescriber_name    text,
  payment            text,
  can_perform        boolean,
  items              jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_since date := coalesce(p_since, app.org_today(app.current_organization_id()));
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('imaging.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès à la radiologie de cet établissement.' using errcode = '42501';
  end if;
  return query
  select o.id, o.order_number, o.priority, o.status, o.requested_at, o.scheduled_at, o.completed_at,
         pa.id, pa.patient_number, (pa.last_name || ' ' || pa.first_name)::text, pa.gender::varchar, pa.birth_date,
         coalesce(pr.display_name::text, o.external_prescriber || ' (extérieur)'),
         pay.payment,
         exists (select 1 from public.imaging_order_items i where i.imaging_order_id = o.id and i.status = 'PENDING')
           and (o.priority = 'URGENT' or pay.payment in ('PAID', 'WAIVED')),
         (select jsonb_agg(jsonb_build_object('id', i.id, 'name', e.name, 'modality', e.modality, 'side', i.side,
                                              'status', i.status) order by e.display_order, e.name)
          from public.imaging_order_items i join public.imaging_exams e on e.id = i.imaging_exam_id
          where i.imaging_order_id = o.id)
  from public.imaging_orders o
  join public.patients pa on pa.id = o.patient_id
  left join public.profiles pr on pr.id = o.prescriber_id
  cross join lateral (select app.imaging_payment(o.id) as payment) pay
  where o.facility_id = p_facility_id
    and (o.status in ('REQUESTED', 'IN_PROGRESS', 'PARTIAL')
         or (o.status = 'COMPLETED' and app.org_date(o.organization_id, o.completed_at) >= v_since))
  order by o.priority = 'URGENT' desc, coalesce(o.scheduled_at, o.requested_at), o.order_number;
end;
$$;
comment on function public.imaging_worklist is
  'Liste de travail de la radiologie : demandes en cours et terminées depuis une date, avec l''état du paiement (imaging.view).';

-- =============================================================================
-- Caisse
-- =============================================================================

-- Demande verrouillée pour la facturer (ordre : demande, puis session de caisse).
create or replace function app.lock_imaging_order_for_billing(p_order_id uuid, p_request_id uuid)
returns public.imaging_orders
language plpgsql
set search_path = ''
as $$
declare
  v_row     public.imaging_orders;
  v_invoice public.invoices;
begin
  v_row := app.lock_imaging_order(p_order_id, 'billing.create', 'Vous n''avez pas le droit de facturer dans cet établissement.');
  if p_request_id is not null then
    select i.* into v_invoice from public.invoices i
    where i.organization_id = v_row.organization_id and i.request_id = p_request_id;
    if found then
      if v_invoice.imaging_order_id is distinct from p_order_id then
        raise exception 'Cette demande a déjà servi pour une autre facture.' using errcode = '22023';
      end if;
      if v_invoice.status = 'CANCELLED' then
        raise exception 'La facture % de ces examens a été annulée entre-temps : rouvrez la facturation depuis la caisse.',
          v_invoice.invoice_number using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  if v_row.status = 'CANCELLED' then
    raise exception 'Cette demande d''imagerie a été annulée : rien à facturer.' using errcode = '22023';
  end if;
  select i.* into v_invoice from public.invoices i where i.imaging_order_id = p_order_id and i.status <> 'CANCELLED';
  if found then
    raise exception 'Ces examens sont déjà facturés (%).', v_invoice.invoice_number using errcode = '22023';
  end if;
  return v_row;
end;
$$;

-- Lignes de la facture : un acte par examen, sauf les non réalisés (deux si les deux côtés), prix lu au moment de la
-- facture. Vide si la demande est déjà facturée (double clic : la caisse rend la même facture).
create or replace function app.imaging_billing_items(p_order public.imaging_orders, p_request_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_name  text;
  v_items jsonb;
begin
  if p_request_id is not null
     and exists (select 1 from public.invoices i where i.organization_id = p_order.organization_id
                 and i.request_id = p_request_id) then
    return '[]'::jsonb;
  end if;
  select c.name into v_name
  from public.imaging_order_items i join public.imaging_exams e on e.id = i.imaging_exam_id
  join public.service_catalog c on c.id = e.service_catalog_id
  where i.imaging_order_id = p_order.id and i.status <> 'NOT_DONE' and not c.is_active
  limit 1;
  if found then
    raise exception 'L''acte « % » n''est plus proposé au catalogue des prix : prévenez le directeur financier.', v_name
      using errcode = '22023';
  end if;
  select jsonb_agg(jsonb_build_object('service_id', e.service_catalog_id,
                                      'quantity', case when i.side = 'BOTH' then 2 else 1 end)
                   order by e.display_order, e.name)
    into v_items
  from public.imaging_order_items i join public.imaging_exams e on e.id = i.imaging_exam_id
  where i.imaging_order_id = p_order.id and i.status <> 'NOT_DONE';
  if v_items is null then
    raise exception 'Tous les examens de cette demande sont notés non réalisés : rien à facturer.' using errcode = '22023';
  end if;
  return v_items;
end;
$$;

create or replace function public.bill_imaging_order(
  p_order_id                uuid,
  p_payment_method_id       uuid,
  p_amount_received         integer default null,
  p_reference               text    default null,
  p_expected_total          integer default null,
  p_request_id              uuid    default null,
  p_expected_patient_amount integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.imaging_orders;
  v_result jsonb;
begin
  v_row := app.lock_imaging_order_for_billing(p_order_id, p_request_id);
  perform set_config('sigap.billing_imaging_order_id', v_row.id::text, true);
  v_result := public.create_invoice_and_pay(
    p_patient_id        => v_row.patient_id,
    p_facility_id       => v_row.facility_id,
    p_items             => app.imaging_billing_items(v_row, p_request_id),
    p_payment_method_id => p_payment_method_id,
    p_amount_received   => p_amount_received,
    p_reference         => p_reference,
    p_expected_total    => p_expected_total,
    p_request_id        => p_request_id,
    p_expected_patient_amount => p_expected_patient_amount);
  perform set_config('sigap.billing_imaging_order_id', '', true);
  return v_result || jsonb_build_object('imaging_order_id', v_row.id);
end;
$$;
comment on function public.bill_imaging_order is
  'Encaisse la part du patient pour une demande d''imagerie (billing.create + payment.create), une seule facture par demande.';

create or replace function public.request_imaging_order_waiver(
  p_order_id                uuid,
  p_reason_type             text,
  p_comment                 text,
  p_expected_total          integer default null,
  p_request_id              uuid    default null,
  p_expected_patient_amount integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.imaging_orders;
  v_result jsonb;
begin
  v_row := app.lock_imaging_order_for_billing(p_order_id, p_request_id);
  perform set_config('sigap.billing_imaging_order_id', v_row.id::text, true);
  v_result := public.request_invoice_waiver(
    p_patient_id     => v_row.patient_id,
    p_facility_id    => v_row.facility_id,
    p_items          => app.imaging_billing_items(v_row, p_request_id),
    p_reason_type    => p_reason_type,
    p_comment        => p_comment,
    p_expected_total => p_expected_total,
    p_request_id     => p_request_id,
    p_expected_patient_amount => p_expected_patient_amount);
  perform set_config('sigap.billing_imaging_order_id', '', true);
  return v_result || jsonb_build_object('imaging_order_id', v_row.id);
end;
$$;
comment on function public.request_imaging_order_waiver is
  'Facture une demande d''imagerie sans encaisser et demande une dispense sur la part du patient (billing.create + payment.create).';

-- Demandes sans facture. Le caissier voit les examens et leur prix, jamais le motif ni le compte rendu.
create or replace function public.imaging_orders_to_bill(p_facility_id uuid)
returns table (
  imaging_order_id uuid,
  order_number     varchar,
  priority         varchar,
  status           varchar,
  requested_at     timestamptz,
  patient_id       uuid,
  patient_number   varchar,
  patient_name     text,
  prescriber_name  text,
  items            jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.create', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer dans cet établissement.' using errcode = '42501';
  end if;
  return query
  select o.id, o.order_number, o.priority, o.status, o.requested_at,
         pa.id, pa.patient_number, (pa.last_name || ' ' || pa.first_name)::text,
         coalesce(pr.display_name::text, o.external_prescriber || ' (extérieur)'),
         (select jsonb_agg(jsonb_build_object('service_id', c.id, 'name', c.name, 'unit_price', c.unit_price,
                                              'insured_price', c.insured_price, 'tax_rate', c.tax_rate,
                                              'service_active', c.is_active,
                                              'quantity', case when i.side = 'BOTH' then 2 else 1 end)
                           order by e.display_order, e.name)
          from public.imaging_order_items i join public.imaging_exams e on e.id = i.imaging_exam_id
          join public.service_catalog c on c.id = e.service_catalog_id
          where i.imaging_order_id = o.id and i.status <> 'NOT_DONE')
  from public.imaging_orders o
  join public.patients pa on pa.id = o.patient_id
  left join public.profiles pr on pr.id = o.prescriber_id
  where o.facility_id = p_facility_id
    and o.status <> 'CANCELLED'
    and not exists (select 1 from public.invoices i where i.imaging_order_id = o.id and i.status <> 'CANCELLED')
    -- Rien n'a pu être réalisé avant paiement : rien à encaisser.
    and exists (select 1 from public.imaging_order_items i where i.imaging_order_id = o.id and i.status <> 'NOT_DONE')
  order by o.priority = 'URGENT' desc, o.status = 'REQUESTED', o.requested_at, o.order_number;
end;
$$;
comment on function public.imaging_orders_to_bill is
  'Demandes d''imagerie sans facture, urgentes d''abord (billing.create).';

-- imaging_order_billing : où en est le paiement (imaging.view), pour qui n'a pas accès aux factures.
create or replace function public.imaging_order_billing(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.imaging_orders;
begin
  select o.* into v_row from public.imaging_orders o
  where o.id = p_order_id and o.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('imaging.view', v_row.facility_id) then
    raise exception 'Cette demande d''imagerie est introuvable.' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'status', app.imaging_payment(p_order_id),
    'invoice_number', (select i.invoice_number from public.invoices i
                       where i.imaging_order_id = p_order_id and i.status <> 'CANCELLED'));
end;
$$;
comment on function public.imaging_order_billing is 'État du paiement d''une demande d''imagerie (imaging.view).';

-- =============================================================================
-- Liste des examens (imaging.manage_catalog)
-- =============================================================================
create or replace function public.save_imaging_exam(
  p_id                  uuid,
  p_service_catalog_id  uuid,
  p_code                text,
  p_name                text,
  p_modality            text,
  p_requires_side       boolean default false,
  p_uses_contrast       boolean default false,
  p_preparation         text    default null,
  p_report_technique    text    default null,
  p_report_findings     text    default null,
  p_report_conclusion   text    default null,
  p_display_order       integer default 0,
  p_is_active           boolean default true,
  p_expected_updated_at timestamptz default null
)
returns public.imaging_exams
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org         uuid := app.current_organization_id();
  v_row         public.imaging_exams;
  v_code        text := upper(app.clean_text(p_code));
  v_name        text := app.optional_text(p_name, 150, 'Nom de l''examen');
  v_preparation text := app.optional_text(p_preparation, 500, 'Préparation');
  v_technique   text := app.optional_text(p_report_technique, 2000, 'Modèle, technique');
  v_findings    text := app.optional_text(p_report_findings, 10000, 'Modèle, résultats');
  v_conclusion  text := app.optional_text(p_report_conclusion, 4000, 'Modèle, conclusion');
begin
  if v_org is null or not exists (select 1 from app.current_facility_ids() f
                                  where app.has_permission('imaging.manage_catalog', f)) then
    raise exception 'Vous n''avez pas le droit de gérer les examens d''imagerie.' using errcode = '42501';
  end if;
  if v_code is null or v_code !~ '^[A-Z][A-Z0-9_-]*$' or length(v_code) > 30 then
    raise exception 'Code : lettres majuscules, chiffres, tiret (30 caractères au plus).' using errcode = '22023';
  end if;
  if v_name is null then
    raise exception 'Donnez un nom à l''examen.' using errcode = '22023';
  end if;
  if p_modality is null or p_modality not in ('XRAY', 'ULTRASOUND', 'CT', 'MRI', 'MAMMOGRAPHY', 'FLUOROSCOPY') then
    raise exception 'Choisissez le type d''appareil.' using errcode = '22023';
  end if;
  if p_display_order is null or p_display_order not between 0 and 9999 then
    raise exception 'Ordre d''affichage : entre 0 et 9999.' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.imaging_exams (organization_id, code, name, modality, requires_side, uses_contrast, preparation,
                                      report_technique, report_findings, report_conclusion, service_catalog_id,
                                      display_order, is_active)
    values (v_org, v_code, v_name, p_modality, coalesce(p_requires_side, false), coalesce(p_uses_contrast, false),
            v_preparation, v_technique, v_findings, v_conclusion, p_service_catalog_id, p_display_order,
            coalesce(p_is_active, true))
    returning * into v_row;
    return v_row;
  end if;
  select e.* into v_row from public.imaging_exams e where e.id = p_id and e.organization_id = v_org for update;
  if not found then
    raise exception 'Cet examen est introuvable.' using errcode = 'P0002';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cet examen a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  -- Changer l'acte relié change le prix : réservé à ceux qui gèrent les prix.
  if p_service_catalog_id is distinct from v_row.service_catalog_id
     and not app.has_org_permission('billing.manage_prices') then
    raise exception 'Seule la direction financière peut changer l''acte (le prix) relié à un examen.' using errcode = '42501';
  end if;
  -- Un examen déjà demandé garde son type d'appareil (la question de la grossesse en dépend).
  if p_modality is distinct from v_row.modality
     and exists (select 1 from public.imaging_order_items i where i.imaging_exam_id = p_id) then
    raise exception 'Cet examen a déjà été demandé : son type d''appareil ne change plus (désactivez-le et créez-en un autre).'
      using errcode = '22023';
  end if;
  update public.imaging_exams
     set code = v_code, name = v_name, modality = p_modality, requires_side = coalesce(p_requires_side, false),
         uses_contrast = coalesce(p_uses_contrast, false), preparation = v_preparation, report_technique = v_technique,
         report_findings = v_findings, report_conclusion = v_conclusion, service_catalog_id = p_service_catalog_id,
         display_order = p_display_order, is_active = coalesce(p_is_active, true)
   where id = p_id
  returning * into v_row;
  return v_row;
exception
  when unique_violation then
    raise exception 'Ce code d''examen ou cet acte du catalogue est déjà utilisé.' using errcode = '23505';
  when foreign_key_violation or not_null_violation then
    raise exception 'Choisissez l''acte du catalogue des prix qui porte le prix de l''examen.'
      using errcode = '22023';
end;
$$;
comment on function public.save_imaging_exam is 'Crée ou modifie un examen d''imagerie et son modèle de compte rendu (imaging.manage_catalog).';

-- =============================================================================
-- Caisse : une facture liée à un séjour, une intervention, un accouchement ou une demande
-- d'examens ne cherche pas la venue en cours du patient. Un seul endroit à compléter pour les
-- prochains modules ; create_invoice_and_pay et request_invoice_waiver sont sinon identiques à
-- 20261223000300.
-- =============================================================================
create or replace function app.billing_without_encounter()
returns boolean
language sql
stable
set search_path = ''
as $$
  select num_nonnulls(app.billing_surgery_id(), app.billing_delivery_id(), app.billing_lab_order_id(),
                      app.billing_admission_id(), app.billing_imaging_order_id()) > 0
$$;

create or replace function public.create_invoice_and_pay(
  p_patient_id         uuid,
  p_facility_id        uuid,
  p_items              jsonb,
  p_payment_method_id  uuid,
  p_encounter_id       uuid    default null,
  p_amount_received    integer default null,
  p_reference          text    default null,
  p_complete_ticket_id uuid    default null,
  p_expected_total     integer default null,
  p_request_id         uuid    default null,
  p_expected_patient_amount integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org          uuid := app.current_organization_id();
  v_session      public.cash_sessions;
  v_encounter_id uuid := p_encounter_id;
  v_encounter    public.encounters;
  v_method       public.payment_methods;
  v_price        record;
  v_invoice      public.invoices;
  v_payment      public.payments;
  v_item         jsonb;
  v_service      public.service_catalog;
  v_qty          integer;
  v_total        bigint := 0;
  v_line         smallint := 0;
  v_seen         uuid[] := array[]::uuid[];
  v_reference    text := app.clean_text(p_reference);
  v_used         text;
begin
  if v_org is null or p_facility_id is null
     or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.create', p_facility_id)
     or not app.has_permission('payment.create', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer et d''encaisser dans cet établissement.'
      using errcode = '42501';
  end if;

  -- La session ouverte du caissier, dans cet établissement (verrouillée : une clôture
  -- simultanée attend la fin de l'encaissement, et une demande renvoyée attend la première).
  select s.* into v_session from public.cash_sessions s
  where s.cashier_id = auth.uid() and s.status = 'OPEN' and s.facility_id = p_facility_id
  for update;

  -- Même demande déjà enregistrée (double clic, réseau coupé) : même résultat, rien de plus.
  if p_request_id is not null then
    select i.* into v_invoice from public.invoices i
    where i.organization_id = v_org and i.request_id = p_request_id;
    if found then
      if v_invoice.issued_by <> auth.uid() or v_invoice.patient_id <> p_patient_id then
        raise exception 'Cette demande a déjà servi pour une autre facture.' using errcode = '22023';
      end if;
      return app.invoice_payment_result(v_invoice.id);
    end if;
  end if;

  if v_session.id is null then
    if exists (select 1 from public.cash_sessions s where s.cashier_id = auth.uid() and s.status = 'OPEN') then
      raise exception 'Votre session de caisse est ouverte dans un autre établissement.' using errcode = '22023';
    end if;
    raise exception 'Ouvrez d''abord votre session de caisse.' using errcode = '22023';
  end if;

  if not exists (select 1 from public.patients p where p.id = p_patient_id and p.organization_id = v_org) then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;

  -- Sans venue précisée : la venue en cours du patient dans cet établissement, s'il en a une.
  -- Facture liée à un séjour, un forfait ou une demande d'examens : pas de venue.
  if v_encounter_id is null and not app.billing_without_encounter() then
    select e.id into v_encounter_id from public.encounters e
    where e.patient_id = p_patient_id and e.facility_id = p_facility_id and e.status = 'OPEN';
  end if;
  if v_encounter_id is not null then
    -- Verrou sur la venue (même ordre que complete_ticket / cancel_encounter).
    select e.* into v_encounter from public.encounters e
    where e.id = v_encounter_id and e.organization_id = v_org
    for update;
    if not found then
      raise exception 'Cette venue est introuvable.' using errcode = 'P0002';
    end if;
    if v_encounter.patient_id <> p_patient_id or v_encounter.facility_id <> p_facility_id then
      raise exception 'Cette venue ne correspond pas à ce patient.' using errcode = '22023';
    end if;
    if v_encounter.status = 'CANCELLED' then
      raise exception 'Cette venue a été annulée : facturez sans venue ou ouvrez une nouvelle venue.'
        using errcode = '22023';
    end if;
  end if;
  -- Le ticket à terminer est celui du poste de caisse, pour cette venue, en cours de service.
  if p_complete_ticket_id is not null then
    if v_encounter_id is null or not exists (
         select 1 from public.queue_tickets t join public.queues q on q.id = t.queue_id
         where t.id = p_complete_ticket_id and t.encounter_id = v_encounter_id
           and q.serve_permission = 'payment.create') then
      raise exception 'Ce ticket ne correspond pas à cette venue.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.queue_tickets t where t.id = p_complete_ticket_id and t.status = 'IN_SERVICE') then
      raise exception 'Ce patient n''est plus en cours de prise en charge à la caisse : rappelez-le depuis la file.'
        using errcode = '22023';
    end if;
  end if;
  -- Venue déjà payée et patient encore au poste de caisse : pas de seconde facture par
  -- erreur ; le passage se termine avec « Déjà payé » (un acte en plus se facture depuis
  -- la fiche du patient).
  if p_complete_ticket_id is not null then
    select i.invoice_number into v_used from public.invoices i
    where i.encounter_id = v_encounter_id and i.status = 'PAID'
    limit 1;
    if found then
      raise exception 'Cette venue est déjà payée (%) : utilisez « Déjà payé » dans la file d''attente.', v_used
        using errcode = '22023';
    end if;
  end if;

  -- Mode de paiement
  select m.* into v_method from public.payment_methods m
  where m.id = p_payment_method_id and m.organization_id = v_org;
  if not found or not v_method.is_active then
    raise exception 'Choisissez un mode de paiement valide.' using errcode = '22023';
  end if;
  -- Référence et montant remis : contrôlés après le calcul des parts (rien à encaisser si la
  -- part du patient est nulle).

  -- Lignes
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Ajoutez au moins un acte à la facture.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 50 then
    raise exception 'Une facture ne peut pas dépasser 50 lignes.' using errcode = '22023';
  end if;

  insert into public.invoices (organization_id, facility_id, patient_id, encounter_id, cash_session_id,
                               invoice_date, issued_by, request_id)
  values (v_org, p_facility_id, p_patient_id, v_encounter_id, v_session.id, app.org_today(v_org), auth.uid(),
          p_request_id)
  returning * into v_invoice;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Une ligne de la facture est invalide.' using errcode = '22023';
    end if;
    begin
      v_qty := case when v_item ? 'quantity' then (v_item ->> 'quantity')::integer else 1 end;
      select c.* into v_service from public.service_catalog c
      where c.id = (v_item ->> 'service_id')::uuid and c.organization_id = v_org;
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'Une ligne de la facture est invalide.' using errcode = '22023';
    end;
    if v_service.id is null then
      raise exception 'Un acte de la facture est introuvable.' using errcode = '22023';
    end if;
    if not v_service.is_active then
      raise exception 'L''acte « % » n''est plus proposé : retirez-le de la facture.', v_service.name
        using errcode = '22023';
    end if;
    if v_service.id = any (v_seen) then
      raise exception 'L''acte « % » est en double : modifiez plutôt la quantité.', v_service.name
        using errcode = '22023';
    end if;
    if v_qty is null or v_qty not between 1 and 100 then
      raise exception 'Quantité invalide pour « % » (1 à 100).', v_service.name using errcode = '22023';
    end if;
    -- Plafond sur le prix réellement appliqué (tarif assuré ou non), calculé en bigint avant
    -- l'écriture de la ligne (pas d'erreur technique de dépassement).
    select * into v_price from app.price_line(v_invoice.patient_insurance_id, v_service.id, v_qty);
    v_total := v_total + v_price.line_total;
    if v_total > 100000000 then
      raise exception 'Montant trop élevé pour une facture (100 000 000 FCFA au plus).' using errcode = '22023';
    end if;
    v_seen := v_seen || v_service.id;
    v_line := v_line + 1;
    insert into public.invoice_items (organization_id, facility_id, invoice_id, service_id, line_number,
                                      description, quantity, unit_price, tax_rate)
    values (v_org, p_facility_id, v_invoice.id, v_service.id, v_line,
            v_service.name, v_qty, v_service.unit_price, v_service.tax_rate);
    v_service := null;
  end loop;

  update public.invoices i
  set subtotal = t.subtotal, tax_amount = t.tax, total_amount = t.subtotal + t.tax
  from (select coalesce(sum(line_subtotal), 0)::integer as subtotal, coalesce(sum(tax_amount), 0)::integer as tax
        from public.invoice_items where invoice_id = v_invoice.id) t
  where i.id = v_invoice.id
  returning i.* into v_invoice;

  if v_invoice.total_amount = 0 then
    raise exception 'Le total de la facture est nul : rien à encaisser.' using errcode = '22023';
  end if;
  if p_expected_total is not null and p_expected_total <> v_invoice.total_amount then
    raise exception 'Les prix ont changé depuis l''affichage : vérifiez le nouveau total (% FCFA).',
      v_invoice.total_amount using errcode = '40001';
  end if;
  if p_expected_patient_amount is not null and p_expected_patient_amount <> v_invoice.patient_amount then
    raise exception 'La part du patient a changé depuis l''affichage (carte ou taux modifiés) : vérifiez la nouvelle part (% FCFA).',
      v_invoice.patient_amount using errcode = '40001';
  end if;
  -- Mode de paiement : référence et montant remis, seulement s'il y a quelque chose à encaisser.
  if v_invoice.patient_amount > 0 then
    if v_method.requires_reference and v_reference is null then
      raise exception 'Saisissez la référence de la transaction (%).', v_method.name using errcode = '22023';
    end if;
    if length(coalesce(v_reference, '')) > 100 then
      raise exception 'La référence ne doit pas dépasser 100 caractères.' using errcode = '22023';
    end if;
    if v_reference is not null then
      select p.payment_number into v_used from public.payments p
      where p.organization_id = v_org and p.payment_method_id = v_method.id and p.status = 'COMPLETED'
        and upper(p.reference) = upper(v_reference);
      if found then
        raise exception 'Cette référence a déjà été utilisée (%).', v_used using errcode = '22023';
      end if;
    end if;
    if v_method.method_type <> 'CASH' and p_amount_received is not null then
      raise exception 'Le montant remis ne se saisit que pour les espèces.' using errcode = '22023';
    end if;
  end if;
  -- Le patient ne paie que sa part (le reste est dû par l'assureur).
  if v_invoice.patient_amount > 0 and v_method.method_type = 'CASH'
     and (p_amount_received is null or p_amount_received < v_invoice.patient_amount) then
    if v_invoice.insurer_amount > 0 then
      raise exception 'Le montant remis doit couvrir la part du patient (% FCFA).', v_invoice.patient_amount
        using errcode = '22023';
    end if;
    raise exception 'Le montant remis doit couvrir le total (% FCFA).', v_invoice.total_amount using errcode = '22023';
  end if;
  if p_amount_received > 1000000000 then
    raise exception 'Montant remis invalide.' using errcode = '22023';
  end if;

  -- Paiement complet de la part du patient (il paie tout avant de voir le médecin). Part
  -- patient nulle (prise en charge à 100 %) : aucun encaissement, la facture est réglée.
  if v_invoice.patient_amount > 0 then
    insert into public.payments (organization_id, facility_id, patient_id, cash_session_id, payment_method_id,
                                 amount, amount_received, reference, received_by)
    values (v_org, p_facility_id, p_patient_id, v_session.id, v_method.id,
            v_invoice.patient_amount, case when v_method.method_type = 'CASH' then p_amount_received end,
            v_reference, auth.uid())
    returning * into v_payment;

    insert into public.payment_allocations (organization_id, facility_id, payment_id, invoice_id, amount)
    values (v_org, p_facility_id, v_payment.id, v_invoice.id, v_payment.amount);
  end if;

  update public.invoices set status = 'PAID' where id = v_invoice.id returning * into v_invoice;

  perform app.emit_event('invoice.paid', 'invoice', v_invoice.id, p_facility_id,
                         jsonb_build_object('encounter_id', v_encounter_id, 'payment_id', v_payment.id));

  -- Fin du passage à la caisse (mêmes contrôles que le bouton « Terminer » de la file).
  if p_complete_ticket_id is not null then
    perform public.complete_ticket(p_complete_ticket_id);
  end if;

  return app.invoice_payment_result(v_invoice.id);
exception when unique_violation then
  -- Deux caisses ont saisi la même référence au même instant.
  raise exception 'Cette référence ou cette demande vient d''être utilisée par un autre encaissement.'
    using errcode = '22023';
end;
$$;

create or replace function public.request_invoice_waiver(
  p_patient_id     uuid,
  p_facility_id    uuid,
  p_items          jsonb,
  p_reason_type    text,
  p_comment        text,
  p_encounter_id   uuid    default null,
  p_expected_total integer default null,
  p_request_id     uuid    default null,
  p_expected_patient_amount integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_price        record;
  v_org          uuid := app.current_organization_id();
  v_session      public.cash_sessions;
  v_encounter_id uuid := p_encounter_id;
  v_encounter    public.encounters;
  v_invoice      public.invoices;
  v_waiver       public.invoice_waivers;
  v_item         jsonb;
  v_service      public.service_catalog;
  v_qty          integer;
  v_total        bigint := 0;
  v_line         smallint := 0;
  v_seen         uuid[] := array[]::uuid[];
  v_comment      text := app.clean_text(p_comment);
  v_used         text;
begin
  if v_org is null or p_facility_id is null
     or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.create', p_facility_id)
     or not app.has_permission('payment.create', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer dans cet établissement.' using errcode = '42501';
  end if;

  select s.* into v_session from public.cash_sessions s
  where s.cashier_id = auth.uid() and s.status = 'OPEN' and s.facility_id = p_facility_id
  for update;

  -- Même demande déjà enregistrée (double clic) : même résultat.
  if p_request_id is not null then
    select i.* into v_invoice from public.invoices i
    where i.organization_id = v_org and i.request_id = p_request_id;
    if found then
      if v_invoice.issued_by <> auth.uid() or v_invoice.patient_id <> p_patient_id then
        raise exception 'Cette demande a déjà servi pour une autre facture.' using errcode = '22023';
      end if;
      select w.* into v_waiver from public.invoice_waivers w where w.invoice_id = v_invoice.id
      order by w.requested_at limit 1;
      if v_waiver.id is null then
        raise exception 'Cette demande a déjà servi pour une autre facture.' using errcode = '22023';
      end if;
      return jsonb_build_object('invoice_id', v_invoice.id, 'invoice_number', v_invoice.invoice_number,
                                'total_amount', v_invoice.total_amount, 'waiver_id', v_waiver.id);
    end if;
  end if;

  if v_session.id is null then
    raise exception 'Ouvrez d''abord votre session de caisse.' using errcode = '22023';
  end if;
  if p_reason_type is null or p_reason_type not in ('EMERGENCY', 'INDIGENT') then
    raise exception 'Choisissez le motif de la dispense (urgence ou patient sans ressources).' using errcode = '22023';
  end if;
  if v_comment is null or length(v_comment) > 500 then
    raise exception 'Expliquez la situation du patient (500 caractères au plus).' using errcode = '22023';
  end if;
  if not exists (select 1 from public.patients p where p.id = p_patient_id and p.organization_id = v_org) then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;

  -- Facture liée à un séjour, un forfait ou une demande d'examens : pas de venue.
  if v_encounter_id is null and not app.billing_without_encounter() then
    select e.id into v_encounter_id from public.encounters e
    where e.patient_id = p_patient_id and e.facility_id = p_facility_id and e.status = 'OPEN';
  end if;
  if v_encounter_id is not null then
    select e.* into v_encounter from public.encounters e
    where e.id = v_encounter_id and e.organization_id = v_org
    for update;
    if not found then
      raise exception 'Cette venue est introuvable.' using errcode = 'P0002';
    end if;
    if v_encounter.patient_id <> p_patient_id or v_encounter.facility_id <> p_facility_id then
      raise exception 'Cette venue ne correspond pas à ce patient.' using errcode = '22023';
    end if;
    if v_encounter.status = 'CANCELLED' then
      raise exception 'Cette venue a été annulée.' using errcode = '22023';
    end if;
    select i.invoice_number into v_used from public.invoices i
    join public.invoice_waivers w on w.invoice_id = i.id and w.status = 'REQUESTED'
    where i.encounter_id = v_encounter_id and i.status = 'ISSUED'
    limit 1;
    if found then
      raise exception 'Une demande de dispense est déjà en attente pour cette venue (%).', v_used using errcode = '22023';
    end if;
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Ajoutez au moins un acte à la facture.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 50 then
    raise exception 'Une facture ne peut pas dépasser 50 lignes.' using errcode = '22023';
  end if;

  insert into public.invoices (organization_id, facility_id, patient_id, encounter_id, cash_session_id,
                               invoice_date, issued_by, request_id)
  values (v_org, p_facility_id, p_patient_id, v_encounter_id, v_session.id, app.org_today(v_org), auth.uid(),
          p_request_id)
  returning * into v_invoice;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Une ligne de la facture est invalide.' using errcode = '22023';
    end if;
    begin
      v_qty := case when v_item ? 'quantity' then (v_item ->> 'quantity')::integer else 1 end;
      select c.* into v_service from public.service_catalog c
      where c.id = (v_item ->> 'service_id')::uuid and c.organization_id = v_org;
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'Une ligne de la facture est invalide.' using errcode = '22023';
    end;
    if v_service.id is null then
      raise exception 'Un acte de la facture est introuvable.' using errcode = '22023';
    end if;
    if not v_service.is_active then
      raise exception 'L''acte « % » n''est plus proposé : retirez-le de la facture.', v_service.name
        using errcode = '22023';
    end if;
    if v_service.id = any (v_seen) then
      raise exception 'L''acte « % » est en double : modifiez plutôt la quantité.', v_service.name
        using errcode = '22023';
    end if;
    if v_qty is null or v_qty not between 1 and 100 then
      raise exception 'Quantité invalide pour « % » (1 à 100).', v_service.name using errcode = '22023';
    end if;
    select * into v_price from app.price_line(v_invoice.patient_insurance_id, v_service.id, v_qty);
    v_total := v_total + v_price.line_total;
    if v_total > 100000000 then
      raise exception 'Montant trop élevé pour une facture (100 000 000 FCFA au plus).' using errcode = '22023';
    end if;
    v_seen := v_seen || v_service.id;
    v_line := v_line + 1;
    insert into public.invoice_items (organization_id, facility_id, invoice_id, service_id, line_number,
                                      description, quantity, unit_price, tax_rate)
    values (v_org, p_facility_id, v_invoice.id, v_service.id, v_line,
            v_service.name, v_qty, v_service.unit_price, v_service.tax_rate);
    v_service := null;
  end loop;

  update public.invoices i
  set subtotal = t.subtotal, tax_amount = t.tax, total_amount = t.subtotal + t.tax
  from (select coalesce(sum(line_subtotal), 0)::integer as subtotal, coalesce(sum(tax_amount), 0)::integer as tax
        from public.invoice_items where invoice_id = v_invoice.id) t
  where i.id = v_invoice.id
  returning i.* into v_invoice;

  if v_invoice.total_amount = 0 then
    raise exception 'Le total de la facture est nul : aucune dispense à demander.' using errcode = '22023';
  end if;
  if p_expected_total is not null and p_expected_total <> v_invoice.total_amount then
    raise exception 'Les prix ont changé depuis l''affichage : vérifiez le nouveau total (% FCFA).',
      v_invoice.total_amount using errcode = '40001';
  end if;
  if p_expected_patient_amount is not null and p_expected_patient_amount <> v_invoice.patient_amount then
    raise exception 'La part du patient a changé depuis l''affichage (carte ou taux modifiés) : vérifiez la nouvelle part (% FCFA).',
      v_invoice.patient_amount using errcode = '40001';
  end if;
  if v_invoice.patient_amount = 0 then
    raise exception 'La part du patient est nulle (prise en charge à 100 %%) : aucune dispense à demander.'
      using errcode = '22023';
  end if;

  insert into public.invoice_waivers (organization_id, facility_id, invoice_id, reason_type, request_comment,
                                      requested_by)
  values (v_org, p_facility_id, v_invoice.id, p_reason_type, v_comment, auth.uid())
  returning * into v_waiver;

  perform app.emit_event('invoice.waiver_requested', 'invoice', v_invoice.id, p_facility_id,
                         jsonb_build_object('waiver_id', v_waiver.id, 'encounter_id', v_encounter_id));
  return jsonb_build_object('invoice_id', v_invoice.id, 'invoice_number', v_invoice.invoice_number,
                            'total_amount', v_invoice.total_amount, 'waiver_id', v_waiver.id);
exception when unique_violation then
  raise exception 'Cette demande vient d''être enregistrée par un autre poste.' using errcode = '22023';
end;
$$;

-- -----------------------------------------------------------------------------
-- Droits d'exécution
-- -----------------------------------------------------------------------------
revoke all on function
  app.add_imaging_items,
  app.billing_imaging_order_id,
  app.billing_without_encounter,
  app.check_imaging_exam_service,
  app.check_imaging_invoice_line,
  app.check_imaging_report,
  app.check_imaging_request,
  app.guard_cancelled_imaging_invoice,
  app.guard_imaging,
  app.imaging_billing_items,
  app.imaging_clinical_info,
  app.imaging_payment,
  app.imaging_pregnancy,
  app.imaging_reason,
  app.imaging_results_changed,
  app.link_invoice_to_imaging_order,
  app.lock_imaging_item,
  app.lock_imaging_order,
  app.lock_imaging_order_for_billing,
  app.refresh_imaging_order_status
  from public;
revoke all on function
  public.request_imaging_order,
  public.request_external_imaging_order,
  public.imaging_pending_exams,
  public.imaging_pregnancy_check,
  public.cancel_imaging_order,
  public.schedule_imaging_order,
  public.perform_imaging_exam,
  public.redo_imaging_exam,
  public.mark_imaging_item_not_done,
  public.restore_imaging_item,
  public.save_imaging_report,
  public.validate_imaging_report,
  public.correct_imaging_report,
  public.mark_imaging_results_seen,
  public.imaging_worklist,
  public.bill_imaging_order,
  public.request_imaging_order_waiver,
  public.imaging_orders_to_bill,
  public.imaging_order_billing,
  public.save_imaging_exam
  from public, anon;
grant execute on function
  public.request_imaging_order,
  public.request_external_imaging_order,
  public.imaging_pending_exams,
  public.imaging_pregnancy_check,
  public.cancel_imaging_order,
  public.schedule_imaging_order,
  public.perform_imaging_exam,
  public.redo_imaging_exam,
  public.mark_imaging_item_not_done,
  public.restore_imaging_item,
  public.save_imaging_report,
  public.validate_imaging_report,
  public.correct_imaging_report,
  public.mark_imaging_results_seen,
  public.imaging_worklist,
  public.bill_imaging_order,
  public.request_imaging_order_waiver,
  public.imaging_orders_to_bill,
  public.imaging_order_billing,
  public.save_imaging_exam
  to authenticated, service_role;
