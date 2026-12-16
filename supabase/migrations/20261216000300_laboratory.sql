-- =============================================================================
-- Laboratoire (1re tranche : la base) — note de conception du laboratoire (16/12/2026),
-- six recommandations acceptées par Richo :
--   A. le laborantin valide lui-même ses résultats (son nom figure sur le compte rendu) ;
--   B. une demande marquée « Urgent » peut être prélevée avant paiement (la facture reste due) ;
--   C. le laborantin gère les paramètres et les valeurs normales (lab.manage_catalog) ; les prix
--      restent dans le catalogue des prix (billing.manage_prices) ;
--   D. valeurs normales par sexe et tranche d'âge ;
--   E. patient venu seulement pour des examens : plus tard (dernière tranche) ;
--   F. pas de file d'attente : une liste de travail (urgents d'abord).
-- Parcours d'une demande (numéro LAB) :
--   REQUESTED (envoyée ; « à payer » ou « à prélever » selon le paiement)
--   → IN_PROGRESS (au moins un prélèvement) → PARTIAL (au moins un examen validé)
--   → COMPLETED (tous validés) ; CANCELLED (avant tout prélèvement et toute facture).
-- Un examen demandé : PENDING → COLLECTED → ENTERED (résultats saisis) → VALIDATED ; un
-- prélèvement refusé (hémolysé…) remet ses examens non validés en PENDING.
-- Un résultat validé ne change plus : une correction crée une nouvelle version (motif), les
-- anciennes restent lisibles.
-- Le prix d'un examen est l'acte du catalogue des prix qui lui est relié (catégorie LABORATORY) :
-- tarif assuré et part assureur s'appliquent comme ailleurs. Cet acte ne se facture QUE depuis
-- une demande d'examens (liste « Examens à encaisser » de la caisse), jamais à la main.
-- Écriture uniquement par les fonctions ci-dessous (SECURITY DEFINER). Les événements lab.* ne
-- portent que des identifiants.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Droits et rôle LABORANTIN
-- -----------------------------------------------------------------------------
insert into public.permissions (code, module, action, description) values
  ('lab.view',           'lab', 'view',           'Consulter les demandes d''examens et les résultats validés'),
  ('lab.request',        'lab', 'request',        'Demander des examens de laboratoire'),
  ('lab.collect',        'lab', 'collect',        'Enregistrer ou refuser un prélèvement'),
  ('lab.enter_result',   'lab', 'enter_result',   'Saisir les résultats (et lire ceux qui ne sont pas encore validés)'),
  ('lab.validate',       'lab', 'validate',       'Valider ou corriger les résultats'),
  ('lab.manage_catalog', 'lab', 'manage_catalog', 'Gérer les examens, leurs paramètres et les valeurs normales');

update public.roles set is_active = true,
  description = 'Laboratoire : prélèvements, saisie et validation des résultats'
where code = 'LABORANTIN';

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('LABORANTIN',          'patient.view'),
  ('LABORANTIN',          'lab.view'),
  ('LABORANTIN',          'lab.collect'),
  ('LABORANTIN',          'lab.enter_result'),
  ('LABORANTIN',          'lab.validate'),
  ('LABORANTIN',          'lab.manage_catalog'),
  ('MEDECIN_GENERALISTE', 'lab.view'),
  ('MEDECIN_GENERALISTE', 'lab.request'),
  ('CHIRURGIEN',          'lab.view'),
  ('CHIRURGIEN',          'lab.request'),
  ('ANESTHESISTE',        'lab.view'),
  ('ANESTHESISTE',        'lab.request'),
  ('SAGE_FEMME',          'lab.view'),
  ('SAGE_FEMME',          'lab.request'),
  ('GYNECOLOGUE',         'lab.view'),
  ('GYNECOLOGUE',         'lab.request')
) as v (role_code, permission_code)
join public.roles r on r.code = v.role_code
join public.permissions p on p.code = v.permission_code
on conflict do nothing;

comment on table public.roles is 'Référentiel des rôles (20 rôles, 14 actifs).';

-- -----------------------------------------------------------------------------
-- Catalogue des examens
-- -----------------------------------------------------------------------------
create table public.lab_tests (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid         not null references public.organizations (id),
  code               varchar(30)  not null check (code ~ '^[A-Z][A-Z0-9_-]*$'),
  name               varchar(150) not null check (btrim(name) <> ''),
  section            varchar(20)  not null
                       check (section in ('HEMATOLOGY', 'BIOCHEMISTRY', 'SEROLOGY', 'PARASITOLOGY',
                                          'MICROBIOLOGY', 'URINE', 'HORMONOLOGY', 'OTHER')),
  sample_type        varchar(20)  not null
                       check (sample_type in ('BLOOD_EDTA', 'BLOOD_DRY', 'BLOOD_CITRATE', 'BLOOD_FLUORIDE',
                                              'CAPILLARY', 'URINE', 'STOOL', 'SWAB', 'OTHER')),
  -- Acte du catalogue des prix (catégorie LABORATORY) qui porte le prix de l'examen.
  service_catalog_id uuid         not null,
  turnaround_minutes integer      check (turnaround_minutes between 5 and 43200),
  display_order      smallint     not null default 0,
  is_active          boolean      not null default true,
  created_at         timestamptz  not null default now(),
  created_by         uuid         default auth.uid(),
  updated_at         timestamptz  not null default now(),
  updated_by         uuid,
  constraint lab_tests_code_unique unique (organization_id, code),
  constraint lab_tests_service_unique unique (service_catalog_id),
  constraint lab_tests_same_org unique (id, organization_id),
  constraint lab_tests_catalog_same_org
    foreign key (service_catalog_id, organization_id) references public.service_catalog (id, organization_id)
);
comment on table public.lab_tests is
  'Examens de laboratoire ; le prix est celui de l''acte relié du catalogue des prix (catégorie LABORATORY).';

create table public.lab_test_parameters (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid          not null references public.organizations (id),
  lab_test_id     uuid          not null,
  code            varchar(30)   not null check (code ~ '^[A-Z][A-Z0-9_-]*$'),
  name            varchar(100)  not null check (btrim(name) <> ''),
  -- NUMERIC : nombre (unité, décimales) ; CHOICE : une valeur de la liste ; TEXT : texte libre.
  result_type     varchar(10)   not null check (result_type in ('NUMERIC', 'CHOICE', 'TEXT')),
  unit            varchar(20),
  decimals        smallint      not null default 0 check (decimals between 0 and 4),
  choices         text[],
  -- Valeurs de la liste considérées comme normales (vide : aucune n'est signalée).
  normal_choices  text[],
  is_required     boolean       not null default true,
  display_order   smallint      not null default 0,
  is_active       boolean       not null default true,
  created_at      timestamptz   not null default now(),
  created_by      uuid          default auth.uid(),
  updated_at      timestamptz   not null default now(),
  updated_by      uuid,
  constraint lab_test_parameters_code_unique unique (lab_test_id, code),
  constraint lab_test_parameters_test_same_org
    foreign key (lab_test_id, organization_id) references public.lab_tests (id, organization_id),
  constraint lab_test_parameters_choices_coherent check (
    (result_type = 'CHOICE') = (choices is not null and cardinality(choices) between 2 and 20)
    and (normal_choices is null or (result_type = 'CHOICE' and normal_choices <@ choices))),
  constraint lab_test_parameters_unit_numeric check (result_type = 'NUMERIC' or (unit is null and decimals = 0))
);
comment on table public.lab_test_parameters is 'Paramètres d''un examen (la NFS en a une dizaine, la glycémie un seul).';
create index lab_test_parameters_test_idx on public.lab_test_parameters (lab_test_id, display_order);

create table public.lab_reference_ranges (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid          not null references public.organizations (id),
  parameter_id    uuid          not null references public.lab_test_parameters (id),
  -- Sexe concerné (vide : les deux) et tranche d'âge en jours [age_min_days, age_max_days[.
  sex             char(1)       check (sex in ('M', 'F')),
  age_min_days    integer       not null default 0 check (age_min_days between 0 and 54750),
  age_max_days    integer       check (age_max_days between 1 and 54750),
  low             numeric(12,4),
  high            numeric(12,4),
  critical_low    numeric(12,4),
  critical_high   numeric(12,4),
  created_at      timestamptz   not null default now(),
  created_by      uuid          default auth.uid(),
  constraint lab_reference_ranges_age check (age_max_days is null or age_max_days > age_min_days),
  constraint lab_reference_ranges_bounds check (
    (low is not null or high is not null)
    and (low is null or high is null or low <= high)
    and (critical_low is null or critical_low <= coalesce(low, high))
    and (critical_high is null or critical_high >= coalesce(high, low))
    and (critical_low is null or critical_high is null or critical_low < critical_high))
);
comment on table public.lab_reference_ranges is
  'Valeurs normales d''un paramètre numérique, par sexe et tranche d''âge ; seuils d''alerte facultatifs.';
create index lab_reference_ranges_parameter_idx on public.lab_reference_ranges (parameter_id);

-- -----------------------------------------------------------------------------
-- Demandes, examens demandés, prélèvements, résultats
-- -----------------------------------------------------------------------------
create table public.lab_orders (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid          not null references public.organizations (id),
  facility_id        uuid          not null,
  patient_id         uuid          not null,
  order_number       varchar(30)   not null,
  -- Origine : venue et, au plus, une consultation, une CPN ou une intervention.
  encounter_id       uuid,
  consultation_id    uuid,
  antenatal_visit_id uuid,
  surgery_id         uuid,
  prescriber_id      uuid          not null references public.profiles (id),
  priority           varchar(10)   not null default 'ROUTINE' check (priority in ('ROUTINE', 'URGENT')),
  clinical_info      varchar(1000),
  status             varchar(20)   not null default 'REQUESTED'
                       check (status in ('REQUESTED', 'IN_PROGRESS', 'PARTIAL', 'COMPLETED', 'CANCELLED')),
  requested_at       timestamptz   not null default now(),
  completed_at       timestamptz,
  cancelled_at       timestamptz,
  cancelled_by       uuid          references public.profiles (id),
  cancel_reason      varchar(500),
  -- « Vu » par le prescripteur (remis à vide à chaque nouveau résultat validé ou corrigé).
  results_seen_at    timestamptz,
  results_seen_by    uuid          references public.profiles (id),
  request_id         uuid,
  created_at         timestamptz   not null default now(),
  created_by         uuid          default auth.uid(),
  updated_at         timestamptz   not null default now(),
  updated_by         uuid,
  constraint lab_orders_number_unique unique (organization_id, order_number),
  constraint lab_orders_request_unique unique (organization_id, request_id),
  constraint lab_orders_same_scope unique (id, facility_id, organization_id),
  constraint lab_orders_same_patient unique (id, facility_id, patient_id),
  constraint lab_orders_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint lab_orders_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint lab_orders_encounter_coherent
    foreign key (encounter_id, facility_id, patient_id) references public.encounters (id, facility_id, patient_id),
  constraint lab_orders_consultation_coherent
    foreign key (consultation_id, facility_id, organization_id, patient_id)
    references public.consultations (id, facility_id, organization_id, patient_id),
  constraint lab_orders_antenatal_visit_fk foreign key (antenatal_visit_id) references public.antenatal_visits (id),
  constraint lab_orders_surgery_fk foreign key (surgery_id) references public.surgeries (id),
  constraint lab_orders_one_source
    check (num_nonnulls(consultation_id, antenatal_visit_id, surgery_id) <= 1),
  constraint lab_orders_cancel_coherent
    check ((status = 'CANCELLED') = (cancelled_at is not null and cancelled_by is not null and cancel_reason is not null)),
  constraint lab_orders_completed_coherent check ((status = 'COMPLETED') = (completed_at is not null)),
  constraint lab_orders_seen_coherent check ((results_seen_at is null) = (results_seen_by is null))
);
comment on table public.lab_orders is 'Demande d''examens de laboratoire (numéro LAB).';
comment on column public.lab_orders.status is
  'REQUESTED (à payer ou à prélever) → IN_PROGRESS → PARTIAL → COMPLETED ; CANCELLED avant tout prélèvement.';
create index lab_orders_facility_status_idx on public.lab_orders (facility_id, status, priority, requested_at);
create index lab_orders_patient_idx on public.lab_orders (patient_id, requested_at desc);
create index lab_orders_prescriber_idx on public.lab_orders (prescriber_id, status) where results_seen_at is null;
create index lab_orders_consultation_idx on public.lab_orders (consultation_id) where consultation_id is not null;

create table public.lab_samples (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid          not null references public.organizations (id),
  facility_id     uuid          not null,
  lab_order_id    uuid          not null,
  sample_number   varchar(30)   not null,
  sample_type     varchar(20)   not null
                    check (sample_type in ('BLOOD_EDTA', 'BLOOD_DRY', 'BLOOD_CITRATE', 'BLOOD_FLUORIDE',
                                           'CAPILLARY', 'URINE', 'STOOL', 'SWAB', 'OTHER')),
  collected_at    timestamptz   not null,
  collected_by    uuid          not null references public.profiles (id),
  status          varchar(10)   not null default 'COLLECTED' check (status in ('COLLECTED', 'REJECTED')),
  rejected_at     timestamptz,
  rejected_by     uuid          references public.profiles (id),
  reject_reason   varchar(500),
  created_at      timestamptz   not null default now(),
  created_by      uuid          default auth.uid(),
  updated_at      timestamptz   not null default now(),
  updated_by      uuid,
  constraint lab_samples_number_unique unique (organization_id, sample_number),
  constraint lab_samples_same_order unique (id, lab_order_id),
  constraint lab_samples_order
    foreign key (lab_order_id, facility_id, organization_id) references public.lab_orders (id, facility_id, organization_id),
  constraint lab_samples_reject_coherent
    check ((status = 'REJECTED') = (rejected_at is not null and rejected_by is not null and reject_reason is not null))
);
comment on table public.lab_samples is 'Prélèvement (numéro PRL), un par type de tube ; refusé avec motif puis reprélevé.';
create index lab_samples_order_idx on public.lab_samples (lab_order_id);

create table public.lab_order_items (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid          not null references public.organizations (id),
  facility_id       uuid          not null,
  lab_order_id      uuid          not null,
  lab_test_id       uuid          not null,
  status            varchar(20)   not null default 'PENDING'
                      check (status in ('PENDING', 'COLLECTED', 'ENTERED', 'VALIDATED', 'NOT_DONE')),
  -- Prélèvement en cours d'utilisation (non refusé).
  sample_id         uuid,
  -- Version des résultats en cours (1, puis +1 à chaque correction après validation).
  version           smallint      not null default 1 check (version between 1 and 100),
  entered_at        timestamptz,
  entered_by        uuid          references public.profiles (id),
  validated_at      timestamptz,
  validated_by      uuid          references public.profiles (id),
  correction_reason varchar(500),
  -- Examen non réalisé (réactif manquant, panne, tube perdu…) : motif obligatoire.
  not_done_reason   varchar(500),
  not_done_at       timestamptz,
  not_done_by       uuid          references public.profiles (id),
  created_at        timestamptz   not null default now(),
  created_by        uuid          default auth.uid(),
  updated_at        timestamptz   not null default now(),
  updated_by        uuid,
  constraint lab_order_items_test_unique unique (lab_order_id, lab_test_id),
  constraint lab_order_items_same_scope unique (id, facility_id, organization_id),
  constraint lab_order_items_order
    foreign key (lab_order_id, facility_id, organization_id) references public.lab_orders (id, facility_id, organization_id),
  constraint lab_order_items_test_same_org
    foreign key (lab_test_id, organization_id) references public.lab_tests (id, organization_id),
  constraint lab_order_items_sample_same_order
    foreign key (sample_id, lab_order_id) references public.lab_samples (id, lab_order_id),
  constraint lab_order_items_sample_coherent check (status = 'NOT_DONE' or (status = 'PENDING') = (sample_id is null)),
  constraint lab_order_items_not_done_coherent
    check ((status = 'NOT_DONE') = (not_done_at is not null and not_done_by is not null and not_done_reason is not null)),
  constraint lab_order_items_entered_coherent
    check ((status in ('ENTERED', 'VALIDATED')) = (entered_at is not null and entered_by is not null)),
  constraint lab_order_items_validated_coherent
    check ((status = 'VALIDATED') = (validated_at is not null and validated_by is not null)),
  constraint lab_order_items_correction_coherent check ((version > 1) = (correction_reason is not null))
);
comment on table public.lab_order_items is
  'Examen demandé : PENDING → COLLECTED → ENTERED → VALIDATED (corrections : nouvelle version) ; NOT_DONE (non réalisé, motif).';
create index lab_order_items_order_idx on public.lab_order_items (lab_order_id);
create index lab_order_items_status_idx on public.lab_order_items (facility_id, status);

create table public.lab_results (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid          not null references public.organizations (id),
  facility_id       uuid          not null,
  lab_order_item_id uuid          not null,
  parameter_id      uuid          not null references public.lab_test_parameters (id),
  version           smallint      not null check (version between 1 and 100),
  value_numeric     numeric(14,4),
  value_text        varchar(500),
  -- Unité et normes recopiées au moment de la saisie (changer une norme ne change pas un ancien résultat).
  unit              varchar(20),
  reference_low     numeric(12,4),
  reference_high    numeric(12,4),
  critical_low      numeric(12,4),
  critical_high     numeric(12,4),
  reference_text    varchar(200),
  -- NORMAL, LOW, HIGH, CRITICAL_LOW, CRITICAL_HIGH, ABNORMAL (choix hors des valeurs normales) ;
  -- vide : pas de norme connue.
  flag              varchar(20)   check (flag in ('NORMAL', 'LOW', 'HIGH', 'CRITICAL_LOW', 'CRITICAL_HIGH', 'ABNORMAL')),
  -- Vide quand aucune norme ne s'applique (« pas de norme », jamais « normal »).
  is_abnormal       boolean       generated always as (flag <> 'NORMAL') stored,
  entered_at        timestamptz   not null default now(),
  entered_by        uuid          not null references public.profiles (id),
  created_at        timestamptz   not null default now(),
  created_by        uuid          default auth.uid(),
  constraint lab_results_unique unique (lab_order_item_id, parameter_id, version),
  constraint lab_results_item
    foreign key (lab_order_item_id, facility_id, organization_id)
    references public.lab_order_items (id, facility_id, organization_id),
  constraint lab_results_one_value check (num_nonnulls(value_numeric, value_text) = 1)
);
comment on table public.lab_results is
  'Valeur d''un paramètre pour une version des résultats d''un examen ; normes recopiées, anomalie calculée.';
create index lab_results_item_idx on public.lab_results (lab_order_item_id, version);

-- Commentaire du laboratoire pour une version des résultats d'un examen (mêmes règles de lecture
-- que les résultats : caché au prescripteur tant que la version n'est pas validée).
create table public.lab_result_notes (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid          not null references public.organizations (id),
  facility_id       uuid          not null,
  lab_order_item_id uuid          not null,
  version           smallint      not null check (version between 1 and 100),
  comment           varchar(1000) not null check (btrim(comment) <> ''),
  created_at        timestamptz   not null default now(),
  created_by        uuid          default auth.uid(),
  constraint lab_result_notes_unique unique (lab_order_item_id, version),
  constraint lab_result_notes_item
    foreign key (lab_order_item_id, facility_id, organization_id)
    references public.lab_order_items (id, facility_id, organization_id)
);
comment on table public.lab_result_notes is
  'Commentaire du laboratoire sur une version des résultats d''un examen (lu comme les résultats).';

-- -----------------------------------------------------------------------------
-- Déclencheurs : created_by, updated_at, numéros LAB / PRL, audit (module « lab »)
-- -----------------------------------------------------------------------------
create trigger assign_number before insert on public.lab_orders
  for each row execute function app.assign_document_number('LAB_ORDER', 'order_number');
create trigger assign_number before insert on public.lab_samples
  for each row execute function app.assign_document_number('LAB_SAMPLE', 'sample_number');

do $$
declare
  t text;
begin
  foreach t in array array['lab_tests', 'lab_test_parameters', 'lab_orders', 'lab_samples', 'lab_order_items'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
    execute format('create trigger set_updated_at before update on public.%I
                      for each row execute function app.set_updated_at()', t);
  end loop;
  foreach t in array array['lab_tests', 'lab_test_parameters', 'lab_reference_ranges', 'lab_orders', 'lab_samples',
                           'lab_order_items', 'lab_results', 'lab_result_notes'] loop
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(''lab'')', t);
  end loop;
end;
$$;
create trigger set_created_by before insert on public.lab_reference_ranges
  for each row execute function app.set_created_by();
create trigger set_created_by before insert on public.lab_results
  for each row execute function app.set_created_by();
create trigger set_created_by before insert on public.lab_result_notes
  for each row execute function app.set_created_by();

-- Un examen est relié à un acte de la catégorie LABORATORY, et cet acte n'en change plus
-- (sinon les taux d'assurance du laboratoire ne s'appliqueraient plus).
create or replace function app.check_lab_test_service()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'lab_tests' then
    if not exists (select 1 from public.service_catalog c
                   where c.id = new.service_catalog_id and c.category = 'LABORATORY') then
      raise exception 'Reliez l''examen à un acte de la catégorie « Laboratoire » du catalogue des prix.'
        using errcode = '22023';
    end if;
  elsif new.category <> 'LABORATORY'
        and exists (select 1 from public.lab_tests t where t.service_catalog_id = new.id) then
    raise exception 'Cet acte est le prix d''un examen de laboratoire : il reste dans la catégorie « Laboratoire ».'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.check_lab_test_service() from public;
create trigger check_service before insert or update of service_catalog_id on public.lab_tests
  for each row execute function app.check_lab_test_service();
create trigger check_lab_test before update of category on public.service_catalog
  for each row execute function app.check_lab_test_service();

-- Verrou en base, quel que soit le chemin :
--   * rien ne s'efface (examens et paramètres se désactivent) ; une norme se remplace ;
--   * une demande annulée ou terminée ne change plus, sauf « vu » et le retour en PARTIAL
--     d'une demande terminée dont un résultat est corrigé (géré par les fonctions) ;
--   * un résultat d'une version validée ne change plus ni ne s'efface ; un résultat saisi
--     non validé se remplace (nouvelle saisie) ;
--   * un prélèvement refusé ne change plus.
create or replace function app.guard_lab()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'Les données du laboratoire ne s''effacent pas en masse.' using errcode = '22023';
  end if;
  if tg_table_name = 'lab_reference_ranges' then
    return coalesce(new, old);
  end if;
  if tg_table_name in ('lab_results', 'lab_result_notes') then
    if tg_op = 'UPDATE' then
      raise exception 'Un résultat ne se modifie pas : saisissez-le de nouveau ou corrigez-le.' using errcode = '22023';
    end if;
    if exists (select 1 from public.lab_order_items i
               where i.id = old.lab_order_item_id and (i.status = 'VALIDATED' or i.version <> old.version)) then
      raise exception 'Un résultat validé ne s''efface pas : faites une correction.' using errcode = '22023';
    end if;
    return old;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'Les données du laboratoire ne s''effacent pas (désactivez ou annulez).' using errcode = '22023';
  end if;
  if tg_table_name = 'lab_orders' then
    if old.status = 'CANCELLED' then
      raise exception 'Cette demande est annulée.' using errcode = '22023';
    end if;
  elsif tg_table_name = 'lab_samples' then
    if old.status = 'REJECTED' then
      raise exception 'Ce prélèvement a été refusé.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function app.guard_lab() from public;

do $$
declare
  t text;
begin
  foreach t in array array['lab_tests', 'lab_test_parameters', 'lab_reference_ranges', 'lab_orders', 'lab_samples',
                           'lab_order_items', 'lab_results', 'lab_result_notes'] loop
    execute format('create trigger guard_lab before update or delete on public.%I
                      for each row execute function app.guard_lab()', t);
    execute format('create trigger guard_truncate before truncate on public.%I
                      for each statement execute function app.guard_lab()', t);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Lecture : catalogue pour toute l'organisation ; demandes avec lab.view ; résultats non
-- validés seulement avec lab.enter_result. Écriture par les fonctions.
-- -----------------------------------------------------------------------------
alter table public.lab_tests enable row level security;
alter table public.lab_test_parameters enable row level security;
alter table public.lab_reference_ranges enable row level security;
alter table public.lab_orders enable row level security;
alter table public.lab_samples enable row level security;
alter table public.lab_order_items enable row level security;
alter table public.lab_results enable row level security;
alter table public.lab_result_notes enable row level security;

create policy lab_tests_select on public.lab_tests
  for select to authenticated
  using (organization_id = (select app.current_organization_id()));
create policy lab_test_parameters_select on public.lab_test_parameters
  for select to authenticated
  using (organization_id = (select app.current_organization_id()));
create policy lab_reference_ranges_select on public.lab_reference_ranges
  for select to authenticated
  using (organization_id = (select app.current_organization_id()));
create policy lab_orders_select on public.lab_orders
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('lab.view', facility_id));
create policy lab_samples_select on public.lab_samples
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('lab.view', facility_id));
create policy lab_order_items_select on public.lab_order_items
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('lab.view', facility_id));
create policy lab_results_select on public.lab_results
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('lab.view', facility_id)
         and (app.has_permission('lab.enter_result', facility_id)
              or exists (select 1 from public.lab_order_items i
                         where i.id = lab_order_item_id
                           and (i.status = 'VALIDATED' or lab_results.version < i.version))));
create policy lab_result_notes_select on public.lab_result_notes
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('lab.view', facility_id)
         and (app.has_permission('lab.enter_result', facility_id)
              or exists (select 1 from public.lab_order_items i
                         where i.id = lab_order_item_id
                           and (i.status = 'VALIDATED' or lab_result_notes.version < i.version))));

revoke all on public.lab_tests, public.lab_test_parameters, public.lab_reference_ranges, public.lab_orders,
  public.lab_samples, public.lab_order_items, public.lab_results, public.lab_result_notes from anon;
revoke insert, update, delete, truncate, references, trigger on public.lab_tests, public.lab_test_parameters,
  public.lab_reference_ranges, public.lab_orders, public.lab_samples, public.lab_order_items, public.lab_results,
  public.lab_result_notes from authenticated;
grant select on public.lab_tests, public.lab_test_parameters, public.lab_reference_ranges, public.lab_orders,
  public.lab_samples, public.lab_order_items, public.lab_results, public.lab_result_notes to authenticated;

-- Journal d'audit : le laboratoire n'y est visible qu'avec lab.view.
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
         -- Résultats et commentaires (y compris non validés) : seulement le laboratoire.
         and (table_name not in ('lab_results', 'lab_result_notes')
              or app.has_scoped_permission('lab.enter_result', facility_id)));

-- -----------------------------------------------------------------------------
-- Lien facture → demande d'examens (même mécanisme que le bloc et l'accouchement)
-- -----------------------------------------------------------------------------
alter table public.invoices add column lab_order_id uuid;
alter table public.invoices add constraint invoices_lab_order_same_facility
  foreign key (lab_order_id, facility_id, patient_id) references public.lab_orders (id, facility_id, patient_id);
alter table public.invoices drop constraint invoices_one_forfait_link;
alter table public.invoices add constraint invoices_one_forfait_link
  check (num_nonnulls(delivery_id, surgery_id, lab_order_id) <= 1);
comment on column public.invoices.lab_order_id is
  'Demande d''examens que la facture règle (rempli seulement par bill_lab_order / request_lab_order_waiver).';
-- Une demande n'a qu'une facture non annulée.
create unique index invoices_one_per_lab_order on public.invoices (lab_order_id)
  where lab_order_id is not null and status <> 'CANCELLED';

create or replace function app.billing_lab_order_id()
returns uuid
language sql
stable
set search_path = ''
as $$ select nullif(current_setting('sigap.billing_lab_order_id', true), '')::uuid $$;
revoke all on function app.billing_lab_order_id() from public;

-- Le déclencheur link_lab_order passe après link_delivery et avant link_surgery et
-- one_open_invoice_per_encounter (ordre alphabétique) : la facture n'a pas de venue.
create or replace function app.link_invoice_to_lab_order()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.lab_order_id := app.billing_lab_order_id();
  if new.lab_order_id is not null then
    if not exists (select 1 from public.lab_orders o
                   where o.id = new.lab_order_id and o.patient_id = new.patient_id and o.facility_id = new.facility_id) then
      raise exception 'Cette facture ne correspond pas au patient de la demande d''examens.' using errcode = '22023';
    end if;
    new.encounter_id := null;
  end if;
  return new;
end;
$$;
revoke all on function app.link_invoice_to_lab_order() from public;
create trigger link_lab_order before insert on public.invoices
  for each row execute function app.link_invoice_to_lab_order();

-- L'acte d'un examen ne figure que sur la facture d'une demande qui contient cet examen.
create or replace function app.check_lab_invoice_line()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_order_id uuid;
begin
  if exists (select 1 from public.lab_tests t where t.service_catalog_id = new.service_id) then
    select i.lab_order_id into v_order_id from public.invoices i where i.id = new.invoice_id;
    if v_order_id is null then
      raise exception 'Un examen de laboratoire se facture depuis sa demande (liste « Examens à encaisser » de la caisse).'
        using errcode = '22023';
    end if;
    if not exists (select 1 from public.lab_order_items it join public.lab_tests t on t.id = it.lab_test_id
                   where it.lab_order_id = v_order_id and t.service_catalog_id = new.service_id) then
      raise exception 'Cet examen ne fait pas partie de la demande facturée.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function app.check_lab_invoice_line() from public;
create trigger check_lab_line before insert on public.invoice_items
  for each row execute function app.check_lab_invoice_line();

-- Demande annulée : sa facture ne s'encaisse plus et ne reçoit plus de dispense.
create or replace function app.guard_cancelled_lab_order_invoice()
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
  select o.status into v_status from public.invoices i join public.lab_orders o on o.id = i.lab_order_id
  where i.id = new.invoice_id
  for share of o;
  if v_status = 'CANCELLED' then
    raise exception 'Cette demande d''examens a été annulée : elle ne s''encaisse plus.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_cancelled_lab_order_invoice() from public;
create trigger guard_cancelled_lab_order before insert on public.payment_allocations
  for each row execute function app.guard_cancelled_lab_order_invoice();
create trigger guard_cancelled_lab_order before insert or update of status on public.invoice_waivers
  for each row execute function app.guard_cancelled_lab_order_invoice();

-- -----------------------------------------------------------------------------
-- Aides internes
-- -----------------------------------------------------------------------------

-- La demande est-elle payée (facture payée, y compris par dispense) ?
create or replace function app.lab_order_is_paid(p_order_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.invoices i where i.lab_order_id = p_order_id and i.status = 'PAID')
$$;
revoke all on function app.lab_order_is_paid(uuid) from public;

-- Demande verrouillée (FOR UPDATE), après contrôle de l'établissement et de la permission.
create or replace function app.lock_lab_order(p_order_id uuid, p_permission text, p_denied text)
returns public.lab_orders
language plpgsql
set search_path = ''
as $$
declare
  v_row public.lab_orders;
begin
  select o.* into v_row from public.lab_orders o
  where o.id = p_order_id and o.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids()) then
    raise exception 'Cette demande d''examens est introuvable.' using errcode = 'P0002';
  end if;
  if not app.has_permission(p_permission, v_row.facility_id) then
    -- Sans aucun accès au laboratoire : même réponse que pour une demande inexistante.
    if not app.has_permission('lab.view', v_row.facility_id) and p_permission <> 'billing.create' then
      raise exception 'Cette demande d''examens est introuvable.' using errcode = 'P0002';
    end if;
    raise exception '%', p_denied using errcode = '42501';
  end if;
  select o.* into v_row from public.lab_orders o where o.id = p_order_id for update;
  return v_row;
end;
$$;
revoke all on function app.lock_lab_order(uuid, text, text) from public;

-- Examen demandé verrouillé avec sa demande (ordre : demande, puis examen).
create or replace function app.lock_lab_item(p_item_id uuid, p_permission text, p_denied text)
returns public.lab_order_items
language plpgsql
set search_path = ''
as $$
declare
  v_item  public.lab_order_items;
  v_order public.lab_orders;
begin
  select i.* into v_item from public.lab_order_items i
  where i.id = p_item_id and i.organization_id = app.current_organization_id();
  if not found or v_item.facility_id not in (select app.current_facility_ids()) then
    raise exception 'Cet examen est introuvable.' using errcode = 'P0002';
  end if;
  v_order := app.lock_lab_order(v_item.lab_order_id, p_permission, p_denied);
  if v_order.status = 'CANCELLED' then
    raise exception 'Cette demande d''examens est annulée.' using errcode = '22023';
  end if;
  select i.* into v_item from public.lab_order_items i where i.id = p_item_id for update;
  return v_item;
end;
$$;
revoke all on function app.lock_lab_item(uuid, text, text) from public;

-- Statut de la demande recalculé à partir de ses examens (après chaque geste).
create or replace function app.refresh_lab_order_status(p_order_id uuid)
returns public.lab_orders
language plpgsql
set search_path = ''
as $$
declare
  v_row       public.lab_orders;
  v_total     integer;
  v_validated integer;
  v_started   boolean;
  v_status    text;
begin
  select o.* into v_row from public.lab_orders o where o.id = p_order_id;
  if v_row.status = 'CANCELLED' then
    return v_row;
  end if;
  -- Un examen non réalisé ne compte pas : la demande se termine avec les autres.
  select count(*) filter (where i.status <> 'NOT_DONE'), count(*) filter (where i.status = 'VALIDATED'),
         bool_or(i.status <> 'PENDING')
    into v_total, v_validated, v_started
  from public.lab_order_items i where i.lab_order_id = p_order_id;
  v_started := coalesce(v_started, false)
               or exists (select 1 from public.lab_samples s where s.lab_order_id = p_order_id);
  v_status := case when v_validated = v_total and (v_total > 0 or v_started) then 'COMPLETED'
                   when v_validated > 0 then 'PARTIAL'
                   when v_started then 'IN_PROGRESS'
                   else 'REQUESTED' end;
  if v_status is distinct from v_row.status then
    update public.lab_orders
       set status = v_status,
           completed_at = case when v_status = 'COMPLETED' then coalesce(completed_at, now()) end
     where id = p_order_id
    returning * into v_row;
  end if;
  return v_row;
end;
$$;
revoke all on function app.refresh_lab_order_status(uuid) from public;

-- Valeurs normales d'un paramètre pour un patient (sexe, âge en jours) : la plus précise.
create or replace function app.lab_reference_range(p_parameter_id uuid, p_sex text, p_age_days integer)
returns public.lab_reference_ranges
language sql
stable
set search_path = ''
as $$
  select r.* from public.lab_reference_ranges r
  where r.parameter_id = p_parameter_id
    and (r.sex is null or r.sex = p_sex)
    and p_age_days >= r.age_min_days
    and (r.age_max_days is null or p_age_days < r.age_max_days)
  order by coalesce(r.age_max_days, 100000) - r.age_min_days, (r.sex is not null) desc, r.age_min_days desc
  limit 1
$$;
revoke all on function app.lab_reference_range(uuid, text, integer) from public;

-- Enregistre les valeurs d'une version des résultats d'un examen (remplace une saisie non
-- validée de la même version). p_values : [{"parameter_id", "value"}] (nombre ou texte ; vide =
-- non rendu). Renvoie le nombre de valeurs enregistrées.
create or replace function app.write_lab_values(p_item public.lab_order_items, p_version integer, p_values jsonb)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_order   public.lab_orders;
  v_patient public.patients;
  v_sample  public.lab_samples;
  v_age     integer;
  v_val     jsonb;
  v_param   public.lab_test_parameters;
  v_range   public.lab_reference_ranges;
  v_raw     jsonb;
  v_text    text;
  v_num     numeric;
  v_flag    text;
  v_ref     text;
  v_seen    uuid[] := array[]::uuid[];
  v_count   integer := 0;
begin
  if p_values is null or jsonb_typeof(p_values) <> 'array' then
    raise exception 'Les résultats sont mal formés.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_values) > 60 then
    raise exception 'Trop de valeurs pour un examen.' using errcode = '22023';
  end if;
  select o.* into v_order from public.lab_orders o where o.id = p_item.lab_order_id;
  select p.* into v_patient from public.patients p where p.id = v_order.patient_id;
  select s.* into v_sample from public.lab_samples s where s.id = p_item.sample_id;
  -- Âge au moment du prélèvement (normes de l'enfant, de l'adulte).
  v_age := greatest(0, app.org_date(v_order.organization_id, coalesce(v_sample.collected_at, now()))
                       - v_patient.birth_date);

  delete from public.lab_results r where r.lab_order_item_id = p_item.id and r.version = p_version;

  for v_val in select * from jsonb_array_elements(p_values) loop
    if jsonb_typeof(v_val) <> 'object' then
      raise exception 'Les résultats sont mal formés.' using errcode = '22023';
    end if;
    select pa.* into v_param from public.lab_test_parameters pa
    where pa.id = app.jsonb_uuid(v_val, 'parameter_id') and pa.lab_test_id = p_item.lab_test_id;
    if not found then
      raise exception 'Ce paramètre ne fait pas partie de cet examen.' using errcode = '22023';
    end if;
    if v_param.id = any (v_seen) then
      raise exception 'Le paramètre « % » est saisi deux fois.', v_param.name using errcode = '22023';
    end if;
    v_seen := v_seen || v_param.id;
    v_raw := v_val -> 'value';
    if v_raw is null or jsonb_typeof(v_raw) = 'null'
       or (jsonb_typeof(v_raw) = 'string' and btrim(v_raw #>> '{}') = '') then
      continue;
    end if;
    if not v_param.is_active then
      raise exception 'Le paramètre « % » n''est plus utilisé.', v_param.name using errcode = '22023';
    end if;
    v_text := null; v_num := null; v_flag := null; v_ref := null;
    v_range := null;
    if v_param.result_type = 'NUMERIC' then
      begin
        v_num := replace(btrim(v_raw #>> '{}'), ',', '.')::numeric;
      exception when invalid_text_representation or numeric_value_out_of_range then
        raise exception '« % » : saisissez un nombre.', v_param.name using errcode = '22023';
      end;
      if v_num is null or v_num = 'NaN'::numeric or abs(v_num) >= 10000000000 then
        raise exception '« % » : valeur impossible.', v_param.name using errcode = '22023';
      end if;
      if v_num <> round(v_num, v_param.decimals) then
        raise exception '« % » : % décimale(s) au plus.', v_param.name, v_param.decimals using errcode = '22023';
      end if;
      v_range := app.lab_reference_range(v_param.id, v_patient.gender, v_age);
      if v_range.id is not null then
        v_flag := case
          when v_range.critical_low is not null and v_num < v_range.critical_low then 'CRITICAL_LOW'
          when v_range.critical_high is not null and v_num > v_range.critical_high then 'CRITICAL_HIGH'
          when v_range.low is not null and v_num < v_range.low then 'LOW'
          when v_range.high is not null and v_num > v_range.high then 'HIGH'
          else 'NORMAL' end;
      end if;
    elsif v_param.result_type = 'CHOICE' then
      v_text := btrim(v_raw #>> '{}');
      if not (v_text = any (v_param.choices)) then
        raise exception '« % » : choisissez une valeur de la liste.', v_param.name using errcode = '22023';
      end if;
      if v_param.normal_choices is not null then
        v_flag := case when v_text = any (v_param.normal_choices) then 'NORMAL' else 'ABNORMAL' end;
        v_ref := array_to_string(v_param.normal_choices, ', ');
      end if;
    else
      v_text := app.optional_text(v_raw #>> '{}', 500, v_param.name);
    end if;

    insert into public.lab_results (organization_id, facility_id, lab_order_item_id, parameter_id, version,
                                    value_numeric, value_text, unit, reference_low, reference_high,
                                    critical_low, critical_high, reference_text, flag, entered_by)
    values (p_item.organization_id, p_item.facility_id, p_item.id, v_param.id, p_version,
            v_num, v_text, v_param.unit, v_range.low, v_range.high, v_range.critical_low, v_range.critical_high,
            v_ref, v_flag, auth.uid());
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function app.write_lab_values(public.lab_order_items, integer, jsonb) from public;

-- Tous les paramètres obligatoires (actifs) d'un examen ont une valeur dans cette version.
create or replace function app.check_lab_values_complete(p_item public.lab_order_items, p_version integer)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_missing text;
begin
  select string_agg(pa.name, ', ' order by pa.display_order) into v_missing
  from public.lab_test_parameters pa
  where pa.lab_test_id = p_item.lab_test_id and pa.is_active and pa.is_required
    and not exists (select 1 from public.lab_results r
                    where r.lab_order_item_id = p_item.id and r.version = p_version and r.parameter_id = pa.id);
  if v_missing is not null then
    raise exception 'Résultats incomplets : %.', v_missing using errcode = '22023';
  end if;
end;
$$;
revoke all on function app.check_lab_values_complete(public.lab_order_items, integer) from public;

-- Commentaire d'une version des résultats (remplace celui d'une saisie non validée).
create or replace function app.write_lab_note(p_item public.lab_order_items, p_version integer, p_comment text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_comment text := app.optional_text(p_comment, 1000, 'Commentaire');
begin
  delete from public.lab_result_notes n where n.lab_order_item_id = p_item.id and n.version = p_version;
  if v_comment is not null then
    insert into public.lab_result_notes (organization_id, facility_id, lab_order_item_id, version, comment)
    values (p_item.organization_id, p_item.facility_id, p_item.id, p_version, v_comment);
  end if;
end;
$$;
revoke all on function app.write_lab_note(public.lab_order_items, integer, text) from public;

-- =============================================================================
-- Demande d'examens (prescripteur)
-- =============================================================================

-- request_lab_order : le soignant demande des examens pour un patient, depuis une consultation,
-- une CPN ou une intervention (au plus une ; facultatif). La demande part tout de suite au
-- laboratoire et à la caisse.
create or replace function public.request_lab_order(
  p_patient_id         uuid,
  p_facility_id        uuid,
  p_test_ids           uuid[],
  p_priority           text    default 'ROUTINE',
  p_clinical_info      text    default null,
  p_consultation_id    uuid    default null,
  p_antenatal_visit_id uuid    default null,
  p_surgery_id         uuid    default null,
  p_request_id         uuid    default null
)
returns public.lab_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org       uuid := app.current_organization_id();
  v_patient   public.patients;
  v_row       public.lab_orders;
  v_encounter uuid;
  v_test      public.lab_tests;
  v_id        uuid;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('lab.request', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de demander des examens dans cet établissement.' using errcode = '42501';
  end if;

  -- Même demande déjà enregistrée (double clic, réseau coupé) : même résultat, rien de plus.
  if p_request_id is not null then
    select o.* into v_row from public.lab_orders o where o.organization_id = v_org and o.request_id = p_request_id;
    if found then
      if v_row.prescriber_id <> auth.uid() or v_row.patient_id is distinct from p_patient_id then
        raise exception 'Cette demande a déjà servi pour d''autres examens.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;

  select p.* into v_patient from public.patients p where p.id = p_patient_id and p.organization_id = v_org;
  if not found then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;
  if v_patient.status = 'DECEASED' then
    raise exception 'Ce patient est enregistré comme décédé : pas de nouvelle demande d''examens.' using errcode = '22023';
  end if;
  if p_priority is null or p_priority not in ('ROUTINE', 'URGENT') then
    raise exception 'Priorité : normale ou urgente.' using errcode = '22023';
  end if;
  if p_test_ids is null or cardinality(p_test_ids) = 0 then
    raise exception 'Choisissez au moins un examen.' using errcode = '22023';
  end if;
  if cardinality(p_test_ids) > 30 then
    raise exception 'Une demande ne peut pas dépasser 30 examens.' using errcode = '22023';
  end if;
  if array_position(p_test_ids, null) is not null
     or (select count(distinct t) from unnest(p_test_ids) t) <> cardinality(p_test_ids) then
    raise exception 'Chaque examen ne se demande qu''une fois.' using errcode = '22023';
  end if;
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

  insert into public.lab_orders (organization_id, facility_id, patient_id, encounter_id, consultation_id,
                                 antenatal_visit_id, surgery_id, prescriber_id, priority, clinical_info, request_id)
  values (v_org, p_facility_id, p_patient_id, v_encounter, p_consultation_id, p_antenatal_visit_id, p_surgery_id,
          auth.uid(), p_priority, app.optional_text(p_clinical_info, 1000, 'Renseignements cliniques'), p_request_id)
  returning * into v_row;

  foreach v_id in array p_test_ids loop
    select t.* into v_test from public.lab_tests t where t.id = v_id and t.organization_id = v_org;
    if not found then
      raise exception 'Cet examen est introuvable.' using errcode = 'P0002';
    end if;
    if not v_test.is_active then
      raise exception 'L''examen « % » n''est plus proposé.', v_test.name using errcode = '22023';
    end if;
    if not exists (select 1 from public.lab_test_parameters pa where pa.lab_test_id = v_test.id and pa.is_active) then
      raise exception 'L''examen « % » n''a pas encore de paramètre de résultat : prévenez le laboratoire.', v_test.name
        using errcode = '22023';
    end if;
    insert into public.lab_order_items (organization_id, facility_id, lab_order_id, lab_test_id)
    values (v_org, p_facility_id, v_row.id, v_test.id);
  end loop;

  perform app.emit_event('lab.order_requested', 'lab_order', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
exception when unique_violation then
  -- Deux envois simultanés de la même demande.
  raise exception 'Cette demande vient d''être enregistrée. Rechargez.' using errcode = '40001';
end;
$$;
comment on function public.request_lab_order is
  'Demande des examens pour un patient (lab.request), depuis une consultation, une CPN ou une intervention.';

-- cancel_lab_order : annule une demande (prescripteur ou laboratoire), avant tout prélèvement
-- et tant qu'elle n'a pas de facture (le directeur financier annule d'abord la facture).
create or replace function public.cancel_lab_order(p_order_id uuid, p_reason text)
returns public.lab_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.lab_orders;
  v_reason text := app.clean_text(p_reason);
  v_number text;
begin
  select o.* into v_row from public.lab_orders o
  where o.id = p_order_id and o.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids()) then
    raise exception 'Cette demande d''examens est introuvable.' using errcode = 'P0002';
  end if;
  if not (app.has_permission('lab.request', v_row.facility_id) or app.has_permission('lab.collect', v_row.facility_id)) then
    raise exception 'Vous n''avez pas le droit d''annuler une demande d''examens.' using errcode = '42501';
  end if;
  select o.* into v_row from public.lab_orders o where o.id = p_order_id for update;
  if v_reason is null then
    raise exception 'Indiquez le motif de l''annulation.' using errcode = '22023';
  end if;
  if length(v_reason) > 500 then
    raise exception 'Motif : 500 caractères au plus.' using errcode = '22023';
  end if;
  if v_row.status = 'CANCELLED' then
    raise exception 'Cette demande est déjà annulée.' using errcode = '22023';
  end if;
  if v_row.status <> 'REQUESTED' or exists (select 1 from public.lab_samples s where s.lab_order_id = v_row.id) then
    raise exception 'Un prélèvement a déjà été fait : la demande ne s''annule plus.' using errcode = '22023';
  end if;
  -- Toute nouvelle facture passe par le verrou de la demande (pris ci-dessus) : pas de verrou
  -- sur la facture, sinon interblocage avec une dispense décidée au même moment.
  select i.invoice_number into v_number from public.invoices i
  where i.lab_order_id = v_row.id and i.status <> 'CANCELLED';
  if found then
    raise exception 'Cette demande est facturée (%) : le directeur financier doit d''abord annuler la facture.', v_number
      using errcode = '22023';
  end if;
  update public.lab_orders
     set status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
   where id = v_row.id
  returning * into v_row;
  perform app.emit_event('lab.order_cancelled', 'lab_order', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.cancel_lab_order is
  'Annule une demande d''examens avant tout prélèvement et toute facture (lab.request ou lab.collect).';

-- mark_lab_results_seen : le prescripteur (ou un confrère) a vu les résultats disponibles.
create or replace function public.mark_lab_results_seen(p_order_id uuid)
returns public.lab_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.lab_orders;
begin
  v_row := app.lock_lab_order(p_order_id, 'lab.request', 'Vous n''avez pas le droit de marquer ces résultats comme vus.');
  if v_row.status not in ('PARTIAL', 'COMPLETED') then
    raise exception 'Aucun résultat validé pour cette demande.' using errcode = '22023';
  end if;
  if v_row.results_seen_at is null then
    update public.lab_orders set results_seen_at = now(), results_seen_by = auth.uid()
    where id = v_row.id returning * into v_row;
  end if;
  return v_row;
end;
$$;
comment on function public.mark_lab_results_seen is 'Marque les résultats d''une demande comme vus (lab.request).';

-- =============================================================================
-- Caisse
-- =============================================================================

-- Demande verrouillée pour la facturer (ordre : demande, puis session de caisse).
create or replace function app.lock_lab_order_for_billing(p_order_id uuid, p_request_id uuid)
returns public.lab_orders
language plpgsql
set search_path = ''
as $$
declare
  v_row     public.lab_orders;
  v_invoice public.invoices;
begin
  v_row := app.lock_lab_order(p_order_id, 'billing.create', 'Vous n''avez pas le droit de facturer dans cet établissement.');

  if p_request_id is not null then
    select i.* into v_invoice from public.invoices i
    where i.organization_id = v_row.organization_id and i.request_id = p_request_id;
    if found then
      if v_invoice.lab_order_id is distinct from p_order_id then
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
    raise exception 'Cette demande d''examens a été annulée : rien à facturer.' using errcode = '22023';
  end if;
  select i.* into v_invoice from public.invoices i
  where i.lab_order_id = p_order_id and i.status <> 'CANCELLED';
  if found then
    raise exception 'Ces examens sont déjà facturés (%).', v_invoice.invoice_number using errcode = '22023';
  end if;
  return v_row;
end;
$$;
revoke all on function app.lock_lab_order_for_billing(uuid, uuid) from public;

-- Lignes de la facture : un acte par examen demandé (prix lu au moment de la facture).
create or replace function app.lab_order_billing_items(p_order public.lab_orders, p_request_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_name  text;
  v_items jsonb;
begin
  -- Demande déjà facturée (double clic) : la fonction de caisse rend la même facture sans lire
  -- les lignes ; un acte désactivé entre-temps ne fait pas échouer le rejeu.
  if p_request_id is not null
     and exists (select 1 from public.invoices i where i.organization_id = p_order.organization_id
                 and i.request_id = p_request_id) then
    return '[]'::jsonb;
  end if;
  select c.name into v_name
  from public.lab_order_items i join public.lab_tests t on t.id = i.lab_test_id
  join public.service_catalog c on c.id = t.service_catalog_id
  where i.lab_order_id = p_order.id and not c.is_active
  limit 1;
  if found then
    raise exception 'L''acte « % » n''est plus proposé au catalogue des prix : prévenez le directeur financier.', v_name
      using errcode = '22023';
  end if;
  select jsonb_agg(jsonb_build_object('service_id', t.service_catalog_id, 'quantity', 1) order by t.display_order, t.name)
    into v_items
  from public.lab_order_items i join public.lab_tests t on t.id = i.lab_test_id
  where i.lab_order_id = p_order.id;
  return v_items;
end;
$$;
revoke all on function app.lab_order_billing_items(public.lab_orders, uuid) from public;

-- bill_lab_order : le caissier encaisse la part du patient pour une demande d'examens, dans SA
-- session ouverte (mêmes contrôles que create_invoice_and_pay). La facture n'a pas de venue.
create or replace function public.bill_lab_order(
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
  v_row    public.lab_orders;
  v_result jsonb;
begin
  v_row := app.lock_lab_order_for_billing(p_order_id, p_request_id);
  perform set_config('sigap.billing_lab_order_id', v_row.id::text, true);
  v_result := public.create_invoice_and_pay(
    p_patient_id        => v_row.patient_id,
    p_facility_id       => v_row.facility_id,
    p_items             => app.lab_order_billing_items(v_row, p_request_id),
    p_payment_method_id => p_payment_method_id,
    p_amount_received   => p_amount_received,
    p_reference         => p_reference,
    p_expected_total    => p_expected_total,
    p_request_id        => p_request_id,
    p_expected_patient_amount => p_expected_patient_amount);
  perform set_config('sigap.billing_lab_order_id', '', true);
  return v_result || jsonb_build_object('lab_order_id', v_row.id);
end;
$$;
comment on function public.bill_lab_order is
  'Encaisse la part du patient pour une demande d''examens (billing.create + payment.create), une seule facture par demande.';

-- request_lab_order_waiver : le caissier facture la demande SANS encaisser et demande une
-- dispense (urgence, patient sans ressources), comme request_invoice_waiver.
create or replace function public.request_lab_order_waiver(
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
  v_row    public.lab_orders;
  v_result jsonb;
begin
  v_row := app.lock_lab_order_for_billing(p_order_id, p_request_id);
  perform set_config('sigap.billing_lab_order_id', v_row.id::text, true);
  v_result := public.request_invoice_waiver(
    p_patient_id     => v_row.patient_id,
    p_facility_id    => v_row.facility_id,
    p_items          => app.lab_order_billing_items(v_row, p_request_id),
    p_reason_type    => p_reason_type,
    p_comment        => p_comment,
    p_expected_total => p_expected_total,
    p_request_id     => p_request_id,
    p_expected_patient_amount => p_expected_patient_amount);
  perform set_config('sigap.billing_lab_order_id', '', true);
  return v_result || jsonb_build_object('lab_order_id', v_row.id);
end;
$$;
comment on function public.request_lab_order_waiver is
  'Facture une demande d''examens sans encaisser et demande une dispense sur la part du patient (billing.create + payment.create).';

-- lab_orders_to_bill : demandes d'examens sans facture (billing.create). Urgentes d'abord (dont
-- celles déjà prélevées avant paiement), puis par heure de demande. Le caissier voit les examens
-- et leur prix, jamais les résultats ni les renseignements cliniques.
create or replace function public.lab_orders_to_bill(p_facility_id uuid)
returns table (
  lab_order_id   uuid,
  order_number   varchar,
  priority       varchar,
  status         varchar,
  requested_at   timestamptz,
  patient_id     uuid,
  patient_number varchar,
  patient_name   text,
  prescriber_name text,
  items          jsonb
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
         pr.display_name::text,
         (select jsonb_agg(jsonb_build_object('service_id', c.id, 'name', c.name, 'unit_price', c.unit_price,
                                              'insured_price', c.insured_price, 'tax_rate', c.tax_rate,
                                              'service_active', c.is_active)
                           order by t.display_order, t.name)
          from public.lab_order_items i join public.lab_tests t on t.id = i.lab_test_id
          join public.service_catalog c on c.id = t.service_catalog_id
          where i.lab_order_id = o.id)
  from public.lab_orders o
  join public.patients pa on pa.id = o.patient_id
  join public.profiles pr on pr.id = o.prescriber_id
  where o.facility_id = p_facility_id
    and o.status <> 'CANCELLED'
    and not exists (select 1 from public.invoices i where i.lab_order_id = o.id and i.status <> 'CANCELLED')
  order by o.priority = 'URGENT' desc, o.status = 'REQUESTED', o.requested_at, o.order_number;
end;
$$;
comment on function public.lab_orders_to_bill is
  'Demandes d''examens sans facture, urgentes d''abord (billing.create).';

-- lab_order_billing : où en est le paiement d'une demande (lab.view), pour le laboratoire et
-- les soignants qui n'ont pas accès aux factures : NOT_BILLED, DUE, WAIVER_PENDING, PAID, WAIVED.
create or replace function public.lab_order_billing(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row     public.lab_orders;
  v_invoice public.invoices;
  v_waived  integer;
  v_pending boolean;
begin
  select o.* into v_row from public.lab_orders o
  where o.id = p_order_id and o.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('lab.view', v_row.facility_id) then
    raise exception 'Cette demande d''examens est introuvable.' using errcode = 'P0002';
  end if;
  select i.* into v_invoice from public.invoices i
  where i.lab_order_id = p_order_id and i.status <> 'CANCELLED';
  if not found then
    return jsonb_build_object('status', 'NOT_BILLED', 'invoice_number', null);
  end if;
  select coalesce(sum(w.amount) filter (where w.status = 'GRANTED'), 0)::int, bool_or(w.status = 'REQUESTED')
    into v_waived, v_pending
  from public.invoice_waivers w where w.invoice_id = v_invoice.id;
  return jsonb_build_object(
    'status', case when v_invoice.status = 'PAID' and v_waived > 0 then 'WAIVED'
                   when v_invoice.status = 'PAID' then 'PAID'
                   when coalesce(v_pending, false) then 'WAIVER_PENDING'
                   else 'DUE' end,
    'invoice_number', v_invoice.invoice_number,
    'waived_in_full', v_waived > 0 and v_waived >= v_invoice.patient_amount);
end;
$$;
comment on function public.lab_order_billing is
  'État du paiement d''une demande d''examens (lab.view) : NOT_BILLED, DUE, WAIVER_PENDING, PAID ou WAIVED.';

-- =============================================================================
-- Laboratoire : prélèvements, saisie, validation, correction
-- =============================================================================

-- collect_lab_samples : le laborantin enregistre les prélèvements d'une demande, un par type de
-- tube : [{"sample_type", "collected_at"?}]. Demande payée (ou dispensée), ou urgente.
create or replace function public.collect_lab_samples(p_order_id uuid, p_samples jsonb)
returns setof public.lab_samples
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.lab_orders;
  v_s      jsonb;
  v_type   text;
  v_at     timestamptz;
  v_sample public.lab_samples;
  v_types  text[] := array[]::text[];
begin
  v_row := app.lock_lab_order(p_order_id, 'lab.collect', 'Vous n''avez pas le droit d''enregistrer un prélèvement.');
  if v_row.status = 'CANCELLED' then
    raise exception 'Cette demande d''examens est annulée.' using errcode = '22023';
  end if;
  if v_row.priority <> 'URGENT' and not app.lab_order_is_paid(v_row.id) then
    raise exception 'Ces examens ne sont pas encore payés : le patient passe d''abord à la caisse.' using errcode = '22023';
  end if;
  if p_samples is null or jsonb_typeof(p_samples) <> 'array' or jsonb_array_length(p_samples) = 0 then
    raise exception 'Indiquez au moins un prélèvement.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_samples) > 10 then
    raise exception 'Trop de prélèvements à la fois.' using errcode = '22023';
  end if;
  for v_s in select * from jsonb_array_elements(p_samples) loop
    if jsonb_typeof(v_s) <> 'object' then
      raise exception 'Les prélèvements sont mal formés.' using errcode = '22023';
    end if;
    v_type := v_s ->> 'sample_type';
    if v_type is null or v_type = any (v_types) then
      raise exception 'Un seul prélèvement par type de tube.' using errcode = '22023';
    end if;
    v_types := v_types || v_type;
    if not exists (select 1 from public.lab_order_items i join public.lab_tests t on t.id = i.lab_test_id
                   where i.lab_order_id = v_row.id and i.status = 'PENDING' and t.sample_type = v_type) then
      raise exception 'Aucun examen de cette demande n''attend ce type de prélèvement.' using errcode = '22023';
    end if;
    begin
      v_at := app.past_time((v_s ->> 'collected_at')::timestamptz, interval '2 days', 'Prélèvement');
    exception when invalid_datetime_format or datetime_field_overflow then
      raise exception 'Prélèvement : heure invalide.' using errcode = '22023';
    end;
    if v_at < v_row.requested_at - interval '5 minutes' then
      raise exception 'Prélèvement : l''heure est avant la demande.' using errcode = '22023';
    end if;
    insert into public.lab_samples (organization_id, facility_id, lab_order_id, sample_type, collected_at, collected_by)
    values (v_row.organization_id, v_row.facility_id, v_row.id, v_type, v_at, auth.uid())
    returning * into v_sample;
    update public.lab_order_items i set status = 'COLLECTED', sample_id = v_sample.id
    from public.lab_tests t
    where t.id = i.lab_test_id and i.lab_order_id = v_row.id and i.status = 'PENDING' and t.sample_type = v_type;
    perform app.emit_event('lab.sample_collected', 'lab_order', v_row.id, v_row.facility_id,
                           jsonb_build_object('sample_id', v_sample.id));
    return next v_sample;
  end loop;
  perform app.refresh_lab_order_status(v_row.id);
  return;
end;
$$;
comment on function public.collect_lab_samples is
  'Enregistre les prélèvements d''une demande payée ou urgente, un par type de tube (lab.collect).';

-- reject_lab_sample : prélèvement inutilisable (hémolysé, insuffisant…) : ses examens non validés
-- repassent « à prélever » et leurs résultats saisis s'effacent.
create or replace function public.reject_lab_sample(p_sample_id uuid, p_reason text)
returns public.lab_samples
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sample public.lab_samples;
  v_row    public.lab_orders;
  v_reason text := app.clean_text(p_reason);
begin
  select s.* into v_sample from public.lab_samples s
  where s.id = p_sample_id and s.organization_id = app.current_organization_id();
  if not found or v_sample.facility_id not in (select app.current_facility_ids()) then
    raise exception 'Ce prélèvement est introuvable.' using errcode = 'P0002';
  end if;
  v_row := app.lock_lab_order(v_sample.lab_order_id, 'lab.collect', 'Vous n''avez pas le droit de refuser un prélèvement.');
  select s.* into v_sample from public.lab_samples s where s.id = p_sample_id for update;
  if v_sample.status <> 'COLLECTED' then
    raise exception 'Ce prélèvement est déjà refusé.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez le motif du refus.' using errcode = '22023';
  end if;
  if length(v_reason) > 500 then
    raise exception 'Motif : 500 caractères au plus.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.lab_order_items i
                 where i.sample_id = v_sample.id and i.status in ('COLLECTED', 'ENTERED')) then
    raise exception 'Tous les examens de ce prélèvement sont déjà validés.' using errcode = '22023';
  end if;
  -- Les examens déjà validés gardent leurs résultats ; les autres sont à reprélever.
  delete from public.lab_results r
  using public.lab_order_items i
  where i.sample_id = v_sample.id and i.status in ('COLLECTED', 'ENTERED')
    and r.lab_order_item_id = i.id and r.version = i.version;
  delete from public.lab_result_notes n
  using public.lab_order_items i
  where i.sample_id = v_sample.id and i.status in ('COLLECTED', 'ENTERED')
    and n.lab_order_item_id = i.id and n.version = i.version;
  update public.lab_order_items
     set status = 'PENDING', sample_id = null, entered_at = null, entered_by = null
   where sample_id = v_sample.id and status in ('COLLECTED', 'ENTERED');
  update public.lab_samples
     set status = 'REJECTED', rejected_at = now(), rejected_by = auth.uid(), reject_reason = v_reason
   where id = v_sample.id
  returning * into v_sample;
  perform app.emit_event('lab.sample_rejected', 'lab_order', v_row.id, v_row.facility_id,
                         jsonb_build_object('sample_id', v_sample.id));
  perform app.refresh_lab_order_status(v_row.id);
  return v_sample;
end;
$$;
comment on function public.reject_lab_sample is
  'Refuse un prélèvement (motif) : ses examens non validés sont à reprélever (lab.collect).';

-- enter_lab_results : le laborantin saisit (ou ressaisit) les résultats d'un examen prélevé,
-- avant validation. p_values : [{"parameter_id", "value"}].
create or replace function public.enter_lab_results(
  p_item_id             uuid,
  p_values              jsonb,
  p_comment             text,
  p_expected_updated_at timestamptz
)
returns public.lab_order_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.lab_order_items;
begin
  v_item := app.lock_lab_item(p_item_id, 'lab.enter_result', 'Vous n''avez pas le droit de saisir des résultats.');
  if v_item.status = 'NOT_DONE' then
    raise exception 'Cet examen est noté non réalisé.' using errcode = '22023';
  end if;
  if v_item.status = 'PENDING' then
    raise exception 'Cet examen n''est pas encore prélevé.' using errcode = '22023';
  end if;
  if v_item.status = 'VALIDATED' then
    raise exception 'Cet examen est déjà validé : faites une correction.' using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_item.updated_at <> p_expected_updated_at then
    raise exception 'Cet examen a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  if app.write_lab_values(v_item, v_item.version, p_values) = 0 then
    raise exception 'Saisissez au moins un résultat.' using errcode = '22023';
  end if;
  perform app.write_lab_note(v_item, v_item.version, p_comment);
  update public.lab_order_items
     set status = 'ENTERED', entered_at = now(), entered_by = auth.uid()
   where id = v_item.id
  returning * into v_item;
  perform app.refresh_lab_order_status(v_item.lab_order_id);
  return v_item;
end;
$$;
comment on function public.enter_lab_results is
  'Saisit ou ressaisit les résultats d''un examen prélevé, avant validation (lab.enter_result).';

-- validate_lab_results : le laborantin valide les résultats saisis d'un examen ; ils deviennent
-- visibles du prescripteur et ne changent plus (choix A : il peut valider sa propre saisie).
create or replace function public.validate_lab_results(p_item_id uuid, p_expected_updated_at timestamptz)
returns public.lab_order_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.lab_order_items;
begin
  v_item := app.lock_lab_item(p_item_id, 'lab.validate', 'Vous n''avez pas le droit de valider des résultats.');
  if v_item.status <> 'ENTERED' then
    raise exception '%', case v_item.status when 'VALIDATED' then 'Cet examen est déjà validé.'
                                            else 'Saisissez d''abord les résultats.' end
      using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_item.updated_at <> p_expected_updated_at then
    raise exception 'Cet examen a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  perform app.check_lab_values_complete(v_item, v_item.version);
  update public.lab_order_items set status = 'VALIDATED', validated_at = now(), validated_by = auth.uid()
  where id = v_item.id returning * into v_item;
  update public.lab_orders set results_seen_at = null, results_seen_by = null
  where id = v_item.lab_order_id and results_seen_at is not null;
  perform app.refresh_lab_order_status(v_item.lab_order_id);
  perform app.emit_event('lab.result_validated', 'lab_order', v_item.lab_order_id, v_item.facility_id,
                         jsonb_build_object('item_id', v_item.id));
  return v_item;
end;
$$;
comment on function public.validate_lab_results is
  'Valide les résultats d''un examen : visibles du prescripteur, verrouillés (lab.validate).';

-- correct_lab_results : correction après validation : nouvelle version complète des résultats,
-- validée d'office, avec un motif ; les versions précédentes restent lisibles ; le prescripteur
-- voit de nouveau la demande dans « Résultats disponibles ».
create or replace function public.correct_lab_results(
  p_item_id             uuid,
  p_values              jsonb,
  p_comment             text,
  p_reason              text,
  p_expected_updated_at timestamptz
)
returns public.lab_order_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item   public.lab_order_items;
  v_reason text := app.clean_text(p_reason);
begin
  v_item := app.lock_lab_item(p_item_id, 'lab.validate', 'Vous n''avez pas le droit de corriger des résultats.');
  if v_item.status <> 'VALIDATED' then
    raise exception 'Cet examen n''est pas encore validé : modifiez simplement la saisie.' using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_item.updated_at <> p_expected_updated_at then
    raise exception 'Cet examen a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  if v_reason is null then
    raise exception 'Indiquez le motif de la correction.' using errcode = '22023';
  end if;
  if length(v_reason) > 500 then
    raise exception 'Motif : 500 caractères au plus.' using errcode = '22023';
  end if;
  if v_item.version >= 100 then
    raise exception 'Trop de corrections pour cet examen.' using errcode = '22023';
  end if;
  if app.write_lab_values(v_item, v_item.version + 1, p_values) = 0 then
    raise exception 'Saisissez au moins un résultat.' using errcode = '22023';
  end if;
  perform app.check_lab_values_complete(v_item, v_item.version + 1);
  perform app.write_lab_note(v_item, v_item.version + 1, p_comment);
  update public.lab_order_items
     set version = version + 1, correction_reason = v_reason,
         entered_at = now(), entered_by = auth.uid(), validated_at = now(), validated_by = auth.uid()
   where id = v_item.id
  returning * into v_item;
  update public.lab_orders set results_seen_at = null, results_seen_by = null
  where id = v_item.lab_order_id and results_seen_at is not null;
  perform app.emit_event('lab.result_corrected', 'lab_order', v_item.lab_order_id, v_item.facility_id,
                         jsonb_build_object('item_id', v_item.id));
  return v_item;
end;
$$;
comment on function public.correct_lab_results is
  'Corrige des résultats validés : nouvelle version validée avec motif, anciennes lisibles (lab.validate).';

-- mark_lab_item_not_done : un examen ne peut pas être réalisé (réactif manquant, panne, tube
-- perdu…) : motif obligatoire ; la demande se termine sans lui. Le remboursement éventuel passe
-- par le directeur financier (annulation de la facture), comme aujourd'hui.
create or replace function public.mark_lab_item_not_done(p_item_id uuid, p_reason text)
returns public.lab_order_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item   public.lab_order_items;
  v_reason text := app.clean_text(p_reason);
begin
  v_item := app.lock_lab_item(p_item_id, 'lab.validate', 'Vous n''avez pas le droit de noter un examen non réalisé.');
  if v_item.status in ('VALIDATED', 'NOT_DONE') then
    raise exception '%', case v_item.status when 'VALIDATED' then 'Cet examen est déjà validé.'
                                            else 'Cet examen est déjà noté non réalisé.' end
      using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi l''examen n''a pas été réalisé.' using errcode = '22023';
  end if;
  if length(v_reason) > 500 then
    raise exception 'Motif : 500 caractères au plus.' using errcode = '22023';
  end if;
  delete from public.lab_results r where r.lab_order_item_id = v_item.id and r.version = v_item.version;
  delete from public.lab_result_notes n where n.lab_order_item_id = v_item.id and n.version = v_item.version;
  update public.lab_order_items
     set status = 'NOT_DONE', entered_at = null, entered_by = null,
         not_done_reason = v_reason, not_done_at = now(), not_done_by = auth.uid()
   where id = v_item.id
  returning * into v_item;
  update public.lab_orders set results_seen_at = null, results_seen_by = null
  where id = v_item.lab_order_id and results_seen_at is not null;
  perform app.refresh_lab_order_status(v_item.lab_order_id);
  perform app.emit_event('lab.item_not_done', 'lab_order', v_item.lab_order_id, v_item.facility_id,
                         jsonb_build_object('item_id', v_item.id));
  return v_item;
end;
$$;
comment on function public.mark_lab_item_not_done is
  'Note un examen non réalisé avec un motif ; la demande se termine sans lui (lab.validate).';

-- lab_worklist : liste de travail du laboratoire (lab.view) : demandes en cours, et terminées
-- depuis p_since (par défaut aujourd'hui). Urgentes d'abord, puis par heure de demande.
-- payment = NOT_BILLED, DUE, WAIVER_PENDING, PAID, WAIVED (une demande se prélève si PAID ou
-- WAIVED, ou si elle est urgente).
create or replace function public.lab_worklist(p_facility_id uuid, p_since date default null)
returns table (
  lab_order_id    uuid,
  order_number    varchar,
  priority        varchar,
  status          varchar,
  requested_at    timestamptz,
  completed_at    timestamptz,
  patient_id      uuid,
  patient_number  varchar,
  patient_name    text,
  patient_gender  varchar,
  patient_birth_date date,
  prescriber_name text,
  payment         text,
  can_collect     boolean,
  pending_count   integer,
  collected_count integer,
  entered_count   integer,
  validated_count integer,
  not_done_count  integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_since date;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('lab.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au laboratoire de cet établissement.' using errcode = '42501';
  end if;
  v_since := coalesce(p_since, app.org_today(app.current_organization_id()));
  return query
  with pay as (
    select o.id,
           (select case when i.status = 'PAID' and exists (select 1 from public.invoice_waivers w
                                                          where w.invoice_id = i.id and w.status = 'GRANTED') then 'WAIVED'
                        when i.status = 'PAID' then 'PAID'
                        when exists (select 1 from public.invoice_waivers w
                                     where w.invoice_id = i.id and w.status = 'REQUESTED') then 'WAIVER_PENDING'
                        else 'DUE' end
            from public.invoices i where i.lab_order_id = o.id and i.status <> 'CANCELLED') as payment
    from public.lab_orders o
    where o.facility_id = p_facility_id
      and (o.status in ('REQUESTED', 'IN_PROGRESS', 'PARTIAL')
           or (o.status = 'COMPLETED' and app.org_date(o.organization_id, o.completed_at) >= v_since))
  )
  select o.id, o.order_number, o.priority, o.status, o.requested_at, o.completed_at,
         pa.id, pa.patient_number, (pa.last_name || ' ' || pa.first_name)::text, pa.gender, pa.birth_date,
         pr.display_name::text,
         coalesce(pay.payment, 'NOT_BILLED'),
         o.status <> 'COMPLETED' and (o.priority = 'URGENT' or coalesce(pay.payment in ('PAID', 'WAIVED'), false)),
         (count(*) filter (where i.status = 'PENDING'))::int,
         (count(*) filter (where i.status = 'COLLECTED'))::int,
         (count(*) filter (where i.status = 'ENTERED'))::int,
         (count(*) filter (where i.status = 'VALIDATED'))::int,
         (count(*) filter (where i.status = 'NOT_DONE'))::int
  from pay
  join public.lab_orders o on o.id = pay.id
  join public.patients pa on pa.id = o.patient_id
  join public.profiles pr on pr.id = o.prescriber_id
  join public.lab_order_items i on i.lab_order_id = o.id
  group by o.id, pa.id, pr.id, pay.payment
  order by o.priority = 'URGENT' desc, o.requested_at, o.order_number;
end;
$$;
comment on function public.lab_worklist is
  'Liste de travail du laboratoire : demandes en cours et terminées depuis une date, avec l''état du paiement (lab.view).';

-- =============================================================================
-- Catalogue des examens (lab.manage_catalog, sur toute l'organisation ou l'établissement)
-- =============================================================================

create or replace function app.check_lab_catalog_right()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
begin
  if v_org is null or not exists (select 1 from app.current_facility_ids() f
                                  where app.has_permission('lab.manage_catalog', f)) then
    raise exception 'Vous n''avez pas le droit de gérer le catalogue du laboratoire.' using errcode = '42501';
  end if;
  return v_org;
end;
$$;
revoke all on function app.check_lab_catalog_right() from public;

-- save_lab_test : crée (p_id vide) ou modifie un examen. Le prix est celui de l'acte relié.
create or replace function public.save_lab_test(
  p_id                  uuid,
  p_service_catalog_id  uuid,
  p_code                text,
  p_name                text,
  p_section             text,
  p_sample_type         text,
  p_turnaround_minutes  integer default null,
  p_display_order       integer default 0,
  p_is_active           boolean default true,
  p_expected_updated_at timestamptz default null
)
returns public.lab_tests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.check_lab_catalog_right();
  v_row  public.lab_tests;
  v_code text := upper(app.clean_text(p_code));
  v_name text := app.clean_text(p_name);
begin
  if v_code is null or v_code !~ '^[A-Z][A-Z0-9_-]*$' or length(v_code) > 30 then
    raise exception 'Code : lettres majuscules, chiffres, tiret (30 caractères au plus).' using errcode = '22023';
  end if;
  if v_name is null or length(v_name) > 150 then
    raise exception 'Nom de l''examen : obligatoire, 150 caractères au plus.' using errcode = '22023';
  end if;
  if p_display_order is null or p_display_order not between 0 and 9999 then
    raise exception 'Ordre d''affichage : entre 0 et 9999.' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.lab_tests (organization_id, code, name, section, sample_type, service_catalog_id,
                                  turnaround_minutes, display_order, is_active)
    values (v_org, v_code, v_name, p_section, p_sample_type, p_service_catalog_id, p_turnaround_minutes,
            p_display_order, coalesce(p_is_active, true))
    returning * into v_row;
  else
    select t.* into v_row from public.lab_tests t where t.id = p_id and t.organization_id = v_org for update;
    if not found then
      raise exception 'Cet examen est introuvable.' using errcode = 'P0002';
    end if;
    if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
      raise exception 'Cet examen a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
    end if;
    -- Changer l'acte relié change le prix : réservé à ceux qui gèrent les prix.
    if p_service_catalog_id is distinct from v_row.service_catalog_id
       and not app.has_org_permission('billing.manage_prices') then
      raise exception 'Seule la direction financière peut changer l''acte (le prix) relié à un examen.'
        using errcode = '42501';
    end if;
    update public.lab_tests
       set code = v_code, name = v_name, section = p_section, sample_type = p_sample_type,
           service_catalog_id = p_service_catalog_id, turnaround_minutes = p_turnaround_minutes,
           display_order = p_display_order, is_active = coalesce(p_is_active, true)
     where id = p_id
    returning * into v_row;
  end if;
  return v_row;
exception
  when unique_violation then
    raise exception 'Ce code d''examen ou cet acte du catalogue est déjà utilisé.' using errcode = '23505';
  when check_violation then
    raise exception 'Rubrique, type de prélèvement ou délai invalide.' using errcode = '22023';
  when foreign_key_violation or not_null_violation then
    raise exception 'Choisissez l''acte du catalogue des prix qui porte le prix de l''examen.' using errcode = '22023';
end;
$$;
comment on function public.save_lab_test is 'Crée ou modifie un examen de laboratoire (lab.manage_catalog).';

-- save_lab_parameter : crée (p_id vide) ou modifie un paramètre d'examen. Un paramètre déjà
-- utilisé dans un résultat ne change plus de type (on le désactive et on en crée un autre).
create or replace function public.save_lab_parameter(
  p_id                  uuid,
  p_lab_test_id         uuid,
  p_code                text,
  p_name                text,
  p_result_type         text,
  p_unit                text    default null,
  p_decimals            integer default 0,
  p_choices             text[]  default null,
  p_normal_choices      text[]  default null,
  p_is_required         boolean default true,
  p_display_order       integer default 0,
  p_is_active           boolean default true,
  p_expected_updated_at timestamptz default null
)
returns public.lab_test_parameters
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.check_lab_catalog_right();
  v_row     public.lab_test_parameters;
  v_code    text := upper(app.clean_text(p_code));
  v_name    text := app.clean_text(p_name);
  v_unit    text := app.clean_text(p_unit);
  v_choices text[];
  v_normal  text[];
  v_old_unit text;
begin
  if v_code is null or v_code !~ '^[A-Z][A-Z0-9_-]*$' or length(v_code) > 30 then
    raise exception 'Code : lettres majuscules, chiffres, tiret (30 caractères au plus).' using errcode = '22023';
  end if;
  if v_name is null or length(v_name) > 100 then
    raise exception 'Nom du paramètre : obligatoire, 100 caractères au plus.' using errcode = '22023';
  end if;
  if length(coalesce(v_unit, '')) > 20 then
    raise exception 'Unité : 20 caractères au plus.' using errcode = '22023';
  end if;
  if p_display_order is null or p_display_order not between 0 and 9999 then
    raise exception 'Ordre d''affichage : entre 0 et 9999.' using errcode = '22023';
  end if;
  if p_result_type = 'CHOICE' then
    select array_agg(distinct btrim(c)) filter (where btrim(c) <> '') into v_choices from unnest(p_choices) c;
    select array_agg(distinct btrim(c)) filter (where btrim(c) <> '') into v_normal from unnest(p_normal_choices) c;
    if exists (select 1 from unnest(v_choices) c where length(c) > 50) then
      raise exception 'Chaque choix : 50 caractères au plus.' using errcode = '22023';
    end if;
    -- Ordre saisi conservé.
    select array_agg(c order by o) into v_choices
    from (select btrim(c) c, min(o) o from unnest(p_choices) with ordinality as u (c, o)
          where btrim(c) <> '' group by btrim(c)) s;
    if v_normal is not null and not (v_normal <@ coalesce(v_choices, array[]::text[])) then
      raise exception 'Les valeurs normales doivent faire partie des choix.' using errcode = '22023';
    end if;
  end if;
  if not exists (select 1 from public.lab_tests t where t.id = p_lab_test_id and t.organization_id = v_org) then
    raise exception 'Cet examen est introuvable.' using errcode = 'P0002';
  end if;
  if p_id is null then
    insert into public.lab_test_parameters (organization_id, lab_test_id, code, name, result_type, unit, decimals,
                                            choices, normal_choices, is_required, display_order, is_active)
    values (v_org, p_lab_test_id, v_code, v_name, p_result_type,
            case when p_result_type = 'NUMERIC' then v_unit end,
            case when p_result_type = 'NUMERIC' then coalesce(p_decimals, 0) else 0 end,
            v_choices, v_normal, coalesce(p_is_required, true), p_display_order, coalesce(p_is_active, true))
    returning * into v_row;
  else
    select pa.* into v_row from public.lab_test_parameters pa
    where pa.id = p_id and pa.organization_id = v_org and pa.lab_test_id = p_lab_test_id for update;
    if not found then
      raise exception 'Ce paramètre est introuvable.' using errcode = 'P0002';
    end if;
    if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
      raise exception 'Ce paramètre a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
    end if;
    v_old_unit := v_row.unit;
    if not coalesce(p_is_active, true) and v_row.is_active
       and not exists (select 1 from public.lab_test_parameters o
                       where o.lab_test_id = p_lab_test_id and o.id <> p_id and o.is_active)
       and exists (select 1 from public.lab_order_items i
                   where i.lab_test_id = p_lab_test_id and i.status in ('PENDING', 'COLLECTED', 'ENTERED')) then
      raise exception 'C''est le dernier paramètre de cet examen et des demandes sont en cours : ajoutez d''abord un autre paramètre.'
        using errcode = '22023';
    end if;
    if p_result_type is distinct from v_row.result_type
       and exists (select 1 from public.lab_results r where r.parameter_id = p_id) then
      raise exception 'Ce paramètre a déjà des résultats : son type ne change plus (désactivez-le et créez-en un autre).'
        using errcode = '22023';
    end if;
    update public.lab_test_parameters
       set code = v_code, name = v_name, result_type = p_result_type,
           unit = case when p_result_type = 'NUMERIC' then v_unit end,
           decimals = case when p_result_type = 'NUMERIC' then coalesce(p_decimals, 0) else 0 end,
           choices = v_choices, normal_choices = v_normal, is_required = coalesce(p_is_required, true),
           display_order = p_display_order, is_active = coalesce(p_is_active, true)
     where id = p_id
    returning * into v_row;
  end if;
  -- Les normes ne valent que pour un nombre dans cette unité.
  if p_result_type <> 'NUMERIC' or (p_id is not null and v_unit is distinct from v_old_unit) then
    delete from public.lab_reference_ranges r where r.parameter_id = v_row.id;
  end if;
  return v_row;
exception
  when unique_violation then
    raise exception 'Ce code de paramètre est déjà utilisé dans cet examen.' using errcode = '23505';
  when check_violation then
    raise exception 'Type de résultat, décimales (0 à 4) ou choix (2 à 20) invalides.' using errcode = '22023';
end;
$$;
comment on function public.save_lab_parameter is 'Crée ou modifie un paramètre d''examen (lab.manage_catalog).';

-- set_lab_reference_ranges : remplace toutes les valeurs normales d'un paramètre numérique.
-- p_ranges : [{"sex": "M"|"F"|null, "age_min_days", "age_max_days", "low", "high",
-- "critical_low", "critical_high"}]. Deux tranches d'un même sexe ne se chevauchent pas.
create or replace function public.set_lab_reference_ranges(p_parameter_id uuid, p_ranges jsonb)
returns setof public.lab_reference_ranges
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.check_lab_catalog_right();
  v_param public.lab_test_parameters;
  v_r     jsonb;
begin
  select pa.* into v_param from public.lab_test_parameters pa
  where pa.id = p_parameter_id and pa.organization_id = v_org for update;
  if not found then
    raise exception 'Ce paramètre est introuvable.' using errcode = 'P0002';
  end if;
  if v_param.result_type <> 'NUMERIC' then
    raise exception 'Les valeurs normales ne concernent qu''un paramètre numérique.' using errcode = '22023';
  end if;
  if p_ranges is null or jsonb_typeof(p_ranges) <> 'array' or jsonb_array_length(p_ranges) > 20 then
    raise exception 'Les valeurs normales sont mal formées (20 tranches au plus).' using errcode = '22023';
  end if;
  delete from public.lab_reference_ranges r where r.parameter_id = p_parameter_id;
  begin
    for v_r in select * from jsonb_array_elements(p_ranges) loop
      insert into public.lab_reference_ranges (organization_id, parameter_id, sex, age_min_days, age_max_days,
                                               low, high, critical_low, critical_high)
      values (v_org, p_parameter_id, nullif(v_r ->> 'sex', ''), coalesce((v_r ->> 'age_min_days')::int, 0),
              (v_r ->> 'age_max_days')::int, (v_r ->> 'low')::numeric, (v_r ->> 'high')::numeric,
              (v_r ->> 'critical_low')::numeric, (v_r ->> 'critical_high')::numeric);
    end loop;
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range
              or string_data_right_truncation then
    raise exception 'Valeurs normales invalides : bornes (basse ≤ haute, alertes au-delà), âges en jours.'
      using errcode = '22023';
  end;
  if exists (select 1 from public.lab_reference_ranges a join public.lab_reference_ranges b
               on b.parameter_id = a.parameter_id and b.id <> a.id
              and (a.sex is not distinct from b.sex)
              and a.age_min_days < coalesce(b.age_max_days, 100000)
              and b.age_min_days < coalesce(a.age_max_days, 100000)
             where a.parameter_id = p_parameter_id) then
    raise exception 'Deux tranches d''âge se chevauchent pour le même sexe.' using errcode = '22023';
  end if;
  update public.lab_test_parameters set updated_at = now() where id = p_parameter_id;
  return query select r.* from public.lab_reference_ranges r where r.parameter_id = p_parameter_id
               order by r.sex nulls first, r.age_min_days;
end;
$$;
comment on function public.set_lab_reference_ranges is
  'Remplace les valeurs normales d''un paramètre numérique, par sexe et tranche d''âge (lab.manage_catalog).';

-- =============================================================================
-- create_invoice_and_pay et request_invoice_waiver (redéfinies, sinon identiques à
-- 20261216000200) : pour une demande d'examens, elles ne cherchent PAS la venue en cours du
-- patient (ni verrou, ni contrôle « une facture à payer par venue », ni venue dans l'événement).
-- =============================================================================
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
  -- Forfait du bloc ou d'accouchement : pas de venue (voir 20261213001400 et 20261213001600).
  if v_encounter_id is null and app.billing_surgery_id() is null and app.billing_delivery_id() is null
     and app.billing_lab_order_id() is null then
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

  -- Forfait du bloc ou d'accouchement : pas de venue (voir 20261213001400 et 20261213001600).
  if v_encounter_id is null and app.billing_surgery_id() is null and app.billing_delivery_id() is null
     and app.billing_lab_order_id() is null then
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
  app.billing_lab_order_id(),
  app.link_invoice_to_lab_order(),
  app.check_lab_invoice_line(),
  app.guard_cancelled_lab_order_invoice(),
  app.lab_order_is_paid(uuid),
  app.lock_lab_order(uuid, text, text),
  app.lock_lab_item(uuid, text, text),
  app.refresh_lab_order_status(uuid),
  app.lab_reference_range(uuid, text, integer),
  app.write_lab_values(public.lab_order_items, integer, jsonb),
  app.check_lab_values_complete(public.lab_order_items, integer),
  app.lock_lab_order_for_billing(uuid, uuid),
  app.lab_order_billing_items(public.lab_orders, uuid),
  app.write_lab_note(public.lab_order_items, integer, text),
  app.check_lab_catalog_right(),
  public.request_lab_order(uuid, uuid, uuid[], text, text, uuid, uuid, uuid, uuid),
  public.cancel_lab_order(uuid, text),
  public.mark_lab_results_seen(uuid),
  public.bill_lab_order(uuid, uuid, integer, text, integer, uuid, integer),
  public.request_lab_order_waiver(uuid, text, text, integer, uuid, integer),
  public.lab_orders_to_bill(uuid),
  public.lab_order_billing(uuid),
  public.collect_lab_samples(uuid, jsonb),
  public.reject_lab_sample(uuid, text),
  public.enter_lab_results(uuid, jsonb, text, timestamptz),
  public.validate_lab_results(uuid, timestamptz),
  public.correct_lab_results(uuid, jsonb, text, text, timestamptz),
  public.mark_lab_item_not_done(uuid, text),
  public.lab_worklist(uuid, date),
  public.save_lab_test(uuid, uuid, text, text, text, text, integer, integer, boolean, timestamptz),
  public.save_lab_parameter(uuid, uuid, text, text, text, text, integer, text[], text[], boolean, integer, boolean,
                            timestamptz),
  public.set_lab_reference_ranges(uuid, jsonb)
  from public, anon;
grant execute on function
  public.request_lab_order(uuid, uuid, uuid[], text, text, uuid, uuid, uuid, uuid),
  public.cancel_lab_order(uuid, text),
  public.mark_lab_results_seen(uuid),
  public.bill_lab_order(uuid, uuid, integer, text, integer, uuid, integer),
  public.request_lab_order_waiver(uuid, text, text, integer, uuid, integer),
  public.lab_orders_to_bill(uuid),
  public.lab_order_billing(uuid),
  public.collect_lab_samples(uuid, jsonb),
  public.reject_lab_sample(uuid, text),
  public.enter_lab_results(uuid, jsonb, text, timestamptz),
  public.validate_lab_results(uuid, timestamptz),
  public.correct_lab_results(uuid, jsonb, text, text, timestamptz),
  public.mark_lab_item_not_done(uuid, text),
  public.lab_worklist(uuid, date),
  public.save_lab_test(uuid, uuid, text, text, text, text, integer, integer, boolean, timestamptz),
  public.save_lab_parameter(uuid, uuid, text, text, text, text, integer, text[], text[], boolean, integer, boolean,
                            timestamptz),
  public.set_lab_reference_ranges(uuid, jsonb)
  to authenticated, service_role;
