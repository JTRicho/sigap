-- =============================================================================
-- Maternité (note de conception du 13/12/2026, décisions de Richo) :
--   * la sage-femme ou le gynécologue ouvre la grossesse (numéro GRO) et note chaque
--     consultation prénatale (CPN) ;
--   * à l'accouchement : admission (numéro ACC, salle de naissance facultative), puis UNE saisie
--     enregistre la naissance, crée le dossier patient de chaque nouveau-né vivant et passe la
--     grossesse au statut « accouchée » ; sortie de la mère = dossier d'accouchement clos ;
--   * la césarienne est opérée au bloc (par le chirurgien) : l'accouchement se rattache à
--     l'intervention, rien n'est saisi deux fois ;
--   * 5 salles de naissance de démonstration (seed).
-- Parcours :
--   grossesse      ONGOING → DELIVERED (accouchée) | ENDED (fausse couche, interruption…) | TRANSFERRED
--   accouchement   IN_LABOR (admise) → DELIVERED (né) → CLOSED (sortie) ; CANCELLED (faux travail)
-- Une CPN, un nouveau-né et un avenant ne se modifient ni ne s'effacent : une correction passe
-- par un avenant daté. Écriture uniquement par les fonctions ci-dessous (SECURITY DEFINER).
-- Choix provisoires (registre des questions) :
--   * une CPN notée pendant une venue termine le passage au poste de consultation, comme une
--     consultation signée ;
--   * une femme qui arrive en travail sans dossier de grossesse : l'admission ouvre la grossesse ;
--   * un mort-né est enregistré avec l'accouchement, sans dossier patient ;
--   * le nouveau-né s'appelle d'abord « Bébé de <prénom de la mère> » (nom de la mère),
--     l'accueil corrige ensuite l'identité ;
--   * le devenir du nouveau-né (avec sa mère, transféré, décédé) est noté à la sortie de la mère ;
--   * terme à l'accouchement obligatoire ; aucun seuil fausse couche / accouchement imposé (22 SA
--     ou 28 SA : à trancher).
-- Les événements (domain_events, lisibles par tout l'établissement) ne portent que des identifiants.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Salles de naissance
-- -----------------------------------------------------------------------------
create table public.delivery_rooms (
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
  constraint delivery_rooms_code_unique unique (facility_id, code),
  constraint delivery_rooms_same_scope unique (id, facility_id),
  constraint delivery_rooms_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.delivery_rooms is 'Salles de naissance d''un établissement.';

-- -----------------------------------------------------------------------------
-- Grossesse
-- -----------------------------------------------------------------------------
create table public.pregnancies (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid          not null references public.organizations (id),
  facility_id        uuid          not null,
  patient_id         uuid          not null,
  pregnancy_number   varchar(30)   not null,
  -- Date des dernières règles et terme prévu (DDR + 280 jours par défaut, modifiable).
  lmp_date           date,
  expected_due_date  date,
  -- Terme estimé (sans DDR : âge gestationnel estimé à l'examen ou échographie tardive).
  due_date_is_estimated boolean    not null default false,
  gravida            smallint      check (gravida between 1 and 30),
  parity             smallint      check (parity between 0 and 29),
  risk_level         varchar(10)   not null default 'LOW' check (risk_level in ('LOW', 'HIGH')),
  risk_factors       varchar(1000),
  notes              varchar(2000),
  -- CPN faites ailleurs avant le suivi ici (rang de contact, rapports).
  prior_visits_elsewhere smallint  not null default 0 check (prior_visits_elsewhere between 0 and 20),
  -- Dépistages décisifs en salle de naissance (PTME, hépatite B, syphilis).
  hiv_status         varchar(10)   check (hiv_status in ('POSITIVE', 'NEGATIVE', 'NOT_DONE')),
  hiv_tested_on      date,
  hbsag_status       varchar(10)   check (hbsag_status in ('POSITIVE', 'NEGATIVE', 'NOT_DONE')),
  hbsag_tested_on    date,
  syphilis_status    varchar(10)   check (syphilis_status in ('POSITIVE', 'NEGATIVE', 'NOT_DONE')),
  syphilis_tested_on date,
  referent_id        uuid          not null references public.profiles (id),
  -- Ouverte automatiquement à l'admission en salle de naissance (annulée avec elle si c'était une erreur).
  opened_at_admission boolean      not null default false,
  status             varchar(20)   not null default 'ONGOING'
                       check (status in ('ONGOING', 'DELIVERED', 'ENDED', 'TRANSFERRED', 'CANCELLED')),
  -- Fin sans accouchement ici : type (ENDED seulement) et motif.
  end_type           varchar(20)   check (end_type in ('MISCARRIAGE', 'TERMINATION', 'ECTOPIC', 'MATERNAL_DEATH', 'OTHER')),
  end_reason         varchar(500),
  ended_at           timestamptz,
  ended_by           uuid          references public.profiles (id),
  registered_by      uuid          not null references public.profiles (id),
  created_at         timestamptz   not null default now(),
  created_by         uuid          default auth.uid(),
  updated_at         timestamptz   not null default now(),
  updated_by         uuid,
  constraint pregnancies_number_unique unique (organization_id, pregnancy_number),
  constraint pregnancies_same_scope unique (id, facility_id, organization_id),
  constraint pregnancies_patient_scope unique (id, patient_id),
  constraint pregnancies_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint pregnancies_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint pregnancies_parity_below_gravida check (parity is null or gravida is null or parity < gravida),
  constraint pregnancies_due_after_lmp
    check (lmp_date is null or expected_due_date is null
           or expected_due_date between lmp_date + 200 and lmp_date + 320),
  constraint pregnancies_end_coherent check (
    (status in ('ENDED', 'TRANSFERRED', 'CANCELLED'))
    = (ended_at is not null and ended_by is not null and end_reason is not null)
    and (status = 'ENDED') = (end_type is not null))
);
comment on table public.pregnancies is 'Grossesse suivie (numéro GRO) : DDR, terme, gestité, parité, risque, référent.';
comment on column public.pregnancies.status is
  'ONGOING → DELIVERED (accouchée) | ENDED | TRANSFERRED (suivie ou référée ailleurs) | CANCELLED (ouverte par erreur à une admission).';
-- Une seule grossesse en cours par patiente.
create unique index pregnancies_one_ongoing on public.pregnancies (patient_id) where status = 'ONGOING';
create index pregnancies_facility_status_idx on public.pregnancies (facility_id, status, expected_due_date);
create index pregnancies_patient_idx on public.pregnancies (patient_id, created_at desc);

-- -----------------------------------------------------------------------------
-- Consultation prénatale (CPN) : signée à l'enregistrement
-- -----------------------------------------------------------------------------
create table public.antenatal_visits (
  id                       uuid primary key default gen_random_uuid(),
  organization_id          uuid          not null references public.organizations (id),
  facility_id              uuid          not null,
  pregnancy_id             uuid          not null,
  patient_id               uuid          not null,
  -- Venue pendant laquelle la CPN a été faite (facultative) : termine le passage au poste.
  encounter_id             uuid,
  visit_number             smallint      not null check (visit_number between 1 and 50),
  visited_at               timestamptz   not null,
  -- Âge gestationnel en jours (calculé depuis la DDR ou le terme prévu, si connus).
  gestational_age_days     smallint      check (gestational_age_days between 0 and 315),
  weight_kg                numeric(5, 1) check (weight_kg between 30 and 250),
  systolic_bp              smallint      check (systolic_bp between 50 and 260),
  diastolic_bp             smallint      check (diastolic_bp between 30 and 160),
  fundal_height_cm         smallint      check (fundal_height_cm between 5 and 50),
  fetal_heart_rate         smallint      check (fetal_heart_rate between 60 and 220),
  fetal_presentation       varchar(20)   check (fetal_presentation in ('CEPHALIC', 'BREECH', 'TRANSVERSE', 'UNKNOWN')),
  fetal_movements          boolean,
  edema                    boolean,
  -- Protéinurie à la bandelette (dépistage de la pré-éclampsie).
  urine_protein            varchar(10)   check (urine_protein in ('NEG', 'TRACE', '1+', '2+', '3+')),
  notes                    varchar(2000),
  next_visit_date          date,
  author_id                uuid          not null references public.profiles (id),
  created_at               timestamptz   not null default now(),
  created_by               uuid          default auth.uid(),
  updated_at               timestamptz   not null default now(),
  updated_by               uuid,
  constraint antenatal_visits_pregnancy
    foreign key (pregnancy_id, facility_id, organization_id)
    references public.pregnancies (id, facility_id, organization_id),
  constraint antenatal_visits_pregnancy_patient
    foreign key (pregnancy_id, patient_id) references public.pregnancies (id, patient_id),
  constraint antenatal_visits_encounter_coherent
    foreign key (encounter_id, facility_id, patient_id) references public.encounters (id, facility_id, patient_id),
  constraint antenatal_visits_rank_unique unique (pregnancy_id, visit_number),
  constraint antenatal_visits_bp_pair check ((systolic_bp is null) = (diastolic_bp is null)
                                             and (systolic_bp is null or systolic_bp > diastolic_bp))
);
comment on table public.antenatal_visits is 'Consultation prénatale (CPN), signée à l''enregistrement ; corrections par avenant.';
-- Une CPN par venue (le passage au poste de consultation se termine par elle).
create unique index antenatal_visits_one_per_encounter on public.antenatal_visits (encounter_id)
  where encounter_id is not null;
create index antenatal_visits_pregnancy_idx on public.antenatal_visits (pregnancy_id, visited_at);

-- -----------------------------------------------------------------------------
-- Accouchement
-- -----------------------------------------------------------------------------
create table public.deliveries (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid          not null references public.organizations (id),
  facility_id          uuid          not null,
  pregnancy_id         uuid          not null,
  patient_id           uuid          not null,
  delivery_number      varchar(30)   not null,
  delivery_room_id     uuid,
  status               varchar(20)   not null default 'IN_LABOR'
                         check (status in ('IN_LABOR', 'DELIVERED', 'CLOSED', 'CANCELLED')),
  admitted_at          timestamptz   not null,
  admitted_by          uuid          not null references public.profiles (id),
  admission_notes      varchar(1000),
  labor_started_at     timestamptz,
  -- Naissance (le premier enfant né), lieu, terme, mode, déroulé
  delivered_at         timestamptz,
  place_of_birth       varchar(20)   check (place_of_birth in ('FACILITY', 'HOME', 'EN_ROUTE', 'OTHER_FACILITY')),
  gestational_age_weeks smallint     check (gestational_age_weeks between 20 and 45),
  delivery_mode        varchar(20)   check (delivery_mode in ('VAGINAL', 'ASSISTED', 'CESAREAN')),
  -- Césarienne : l'intervention du bloc (opérée par le chirurgien).
  surgery_id           uuid,
  blood_loss_ml        integer       check (blood_loss_ml between 0 and 10000),
  perineum             varchar(20)
                         check (perineum in ('INTACT', 'TEAR_1', 'TEAR_2', 'TEAR_3', 'TEAR_4', 'EPISIOTOMY')),
  -- Prévention de l'hémorragie (GATPA : ocytocine dans la minute) et délivrance.
  oxytocin_given       boolean,
  placenta_complete    boolean,
  complications        varchar(2000),
  delivery_notes       varchar(2000),
  delivered_by         uuid          references public.profiles (id),
  recorded_at          timestamptz,
  -- Sortie de la mère (et des nouveau-nés)
  discharged_at        timestamptz,
  discharge_destination varchar(20)  check (discharge_destination in ('HOME', 'TRANSFER', 'DECEASED')),
  discharge_notes      varchar(1000),
  discharged_by        uuid          references public.profiles (id),
  -- Fin sans naissance ici : faux travail, erreur, référée ailleurs, décès maternel
  cancel_type          varchar(20)   check (cancel_type in ('FALSE_LABOR', 'ERROR', 'REFERRED', 'MATERNAL_DEATH')),
  cancel_reason        varchar(200),
  cancelled_at         timestamptz,
  cancelled_by         uuid          references public.profiles (id),
  created_at           timestamptz   not null default now(),
  created_by           uuid          default auth.uid(),
  updated_at           timestamptz   not null default now(),
  updated_by           uuid,
  constraint deliveries_number_unique unique (organization_id, delivery_number),
  constraint deliveries_same_scope unique (id, facility_id, organization_id),
  constraint deliveries_pregnancy
    foreign key (pregnancy_id, facility_id, organization_id)
    references public.pregnancies (id, facility_id, organization_id),
  constraint deliveries_pregnancy_patient
    foreign key (pregnancy_id, patient_id) references public.pregnancies (id, patient_id),
  constraint deliveries_room_same_facility
    foreign key (delivery_room_id, facility_id) references public.delivery_rooms (id, facility_id),
  constraint deliveries_surgery_same_scope
    foreign key (surgery_id, facility_id, organization_id) references public.surgeries (id, facility_id, organization_id),
  constraint deliveries_delivered_coherent check (
    (status in ('DELIVERED', 'CLOSED'))
    = (delivered_at is not null and delivery_mode is not null and delivered_by is not null and recorded_at is not null
       and place_of_birth is not null and gestational_age_weeks is not null)),
  constraint deliveries_cesarean_coherent check ((delivery_mode = 'CESAREAN') = (surgery_id is not null)),
  constraint deliveries_perineum_vaginal check (delivery_mode is distinct from 'CESAREAN' or perineum is null),
  constraint deliveries_closed_coherent check (
    (status = 'CLOSED') = (discharged_at is not null and discharge_destination is not null and discharged_by is not null)),
  constraint deliveries_cancel_coherent check (
    (status = 'CANCELLED')
    = (cancel_type is not null and cancel_reason is not null and cancelled_at is not null and cancelled_by is not null)),
  constraint deliveries_times_order check (
    (labor_started_at is null or labor_started_at <= coalesce(delivered_at, labor_started_at))
    and (discharged_at is null or discharged_at >= delivered_at))
);
comment on table public.deliveries is 'Accouchement (numéro ACC) : admission, naissance, sortie de la mère.';
comment on column public.deliveries.status is
  'IN_LABOR (admise) → DELIVERED (né) → CLOSED (sortie) ; CANCELLED (sans naissance ici : faux travail, erreur, référée, décès maternel).';
-- Une grossesse n'a qu'un accouchement (hors annulés) ; une patiente n'est admise qu'une fois à la fois ;
-- une salle de naissance n'accueille qu'une femme en travail ; une césarienne ne sert qu'à un accouchement.
create unique index deliveries_one_per_pregnancy on public.deliveries (pregnancy_id) where status <> 'CANCELLED';
create unique index deliveries_one_in_labor_per_patient on public.deliveries (patient_id) where status = 'IN_LABOR';
create unique index deliveries_one_per_room on public.deliveries (delivery_room_id)
  where status = 'IN_LABOR' and delivery_room_id is not null;
create unique index deliveries_one_per_surgery on public.deliveries (surgery_id) where surgery_id is not null;
create index deliveries_facility_status_idx on public.deliveries (facility_id, status, admitted_at desc);
create index deliveries_patient_idx on public.deliveries (patient_id, admitted_at desc);

-- -----------------------------------------------------------------------------
-- Nouveau-né : un enregistrement par enfant (jumeaux : rang 1, 2…)
-- -----------------------------------------------------------------------------
create table public.newborns (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid          not null references public.organizations (id),
  facility_id           uuid          not null,
  delivery_id           uuid          not null,
  -- Dossier patient de l'enfant (créé automatiquement ; aucun pour un mort-né).
  patient_id            uuid,
  birth_order           smallint      not null check (birth_order between 1 and 6),
  born_at               timestamptz   not null,
  sex                   varchar(1)    not null check (sex in ('M', 'F', 'U')),
  outcome               varchar(20)   not null check (outcome in ('LIVE_BIRTH', 'STILLBIRTH')),
  -- Mort-né frais (pendant le travail) ou macéré (avant le travail) : indicateur OMS.
  stillbirth_type       varchar(20)   check (stillbirth_type in ('FRESH', 'MACERATED', 'UNKNOWN')),
  presentation          varchar(20)   check (presentation in ('CEPHALIC', 'BREECH', 'TRANSVERSE', 'UNKNOWN')),
  birth_weight_g        smallint      check (birth_weight_g between 300 and 7000),
  length_cm             numeric(4, 1) check (length_cm between 20 and 65),
  head_circumference_cm numeric(4, 1) check (head_circumference_cm between 15 and 45),
  apgar_1               smallint      check (apgar_1 between 0 and 10),
  apgar_5               smallint      check (apgar_5 between 0 and 10),
  apgar_10              smallint      check (apgar_10 between 0 and 10),
  resuscitation         boolean       not null default false,
  notes                 varchar(1000),
  -- Devenir de l'enfant né vivant, noté à la sortie de la mère (seule modification permise).
  discharge_outcome     varchar(20)   check (discharge_outcome in ('WITH_MOTHER', 'TRANSFERRED', 'DECEASED')),
  discharge_at          timestamptz,
  created_at            timestamptz   not null default now(),
  created_by            uuid          default auth.uid(),
  updated_at            timestamptz   not null default now(),
  updated_by            uuid,
  constraint newborns_delivery
    foreign key (delivery_id, facility_id, organization_id) references public.deliveries (id, facility_id, organization_id),
  constraint newborns_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint newborns_rank_unique unique (delivery_id, birth_order),
  constraint newborns_patient_unique unique (patient_id),
  constraint newborns_live_has_record check ((outcome = 'LIVE_BIRTH') = (patient_id is not null)),
  constraint newborns_stillbirth_no_apgar check (outcome = 'LIVE_BIRTH' or num_nonnulls(apgar_1, apgar_5, apgar_10) = 0),
  constraint newborns_stillbirth_type check ((outcome = 'STILLBIRTH') = (stillbirth_type is not null)),
  constraint newborns_discharge_coherent check (
    (discharge_outcome is null) = (discharge_at is null) and (discharge_outcome is null or outcome = 'LIVE_BIRTH'))
);
comment on table public.newborns is 'Nouveau-né d''un accouchement : mensurations, Apgar, dossier patient créé s''il est né vivant.';

-- -----------------------------------------------------------------------------
-- Avenants (CPN, accouchement, nouveau-né)
-- -----------------------------------------------------------------------------
create table public.maternity_addenda (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid          not null references public.organizations (id),
  facility_id     uuid          not null,
  pregnancy_id    uuid          not null,
  document        varchar(20)   not null check (document in ('ANTENATAL_VISIT', 'DELIVERY', 'NEWBORN')),
  document_id     uuid          not null,
  author_id       uuid          not null references public.profiles (id),
  content         varchar(4000) not null check (btrim(content) <> ''),
  created_at      timestamptz   not null default now(),
  created_by      uuid          default auth.uid(),
  updated_at      timestamptz   not null default now(),
  updated_by      uuid,
  constraint maternity_addenda_pregnancy
    foreign key (pregnancy_id, facility_id, organization_id)
    references public.pregnancies (id, facility_id, organization_id)
);
comment on table public.maternity_addenda is 'Avenants datés à une CPN, un accouchement ou un nouveau-né (jamais modifiés ni effacés).';
create index maternity_addenda_document_idx on public.maternity_addenda (document_id, created_at);
create index maternity_addenda_pregnancy_idx on public.maternity_addenda (pregnancy_id, created_at);

-- -----------------------------------------------------------------------------
-- Déclencheurs : created_by, updated_at, numéros GRO / ACC, audit (module « maternity »)
-- -----------------------------------------------------------------------------
create trigger set_created_by before insert on public.delivery_rooms for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.delivery_rooms for each row execute function app.set_updated_at();

create trigger assign_number before insert on public.pregnancies
  for each row execute function app.assign_document_number('PREGNANCY', 'pregnancy_number');
create trigger assign_number before insert on public.deliveries
  for each row execute function app.assign_document_number('DELIVERY', 'delivery_number');

do $$
declare
  t text;
begin
  foreach t in array array['pregnancies', 'antenatal_visits', 'deliveries', 'newborns', 'maternity_addenda'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
    execute format('create trigger set_updated_at before update on public.%I
                      for each row execute function app.set_updated_at()', t);
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(''maternity'')', t);
  end loop;
end;
$$;

-- Verrou en base, quel que soit le chemin (fonction future, service_role…) :
--   * une grossesse terminée (accouchée, arrêtée, transférée) ne change plus ; jamais effacée ;
--   * un accouchement clos ou annulé ne change plus ; jamais effacé ;
--   * CPN, nouveau-nés et avenants : ni modifiés ni effacés (seule exception : le devenir d'un
--     nouveau-né, noté une fois à la sortie de la mère).
create or replace function app.guard_maternity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'Les données de la maternité ne s''effacent pas en masse.' using errcode = '22023';
  end if;
  if tg_table_name = 'pregnancies' then
    if tg_op = 'DELETE' then
      raise exception 'Une grossesse ne s''efface pas.' using errcode = '22023';
    end if;
    -- Accouchée : seuls les dépistages se complètent encore (jusqu'à la sortie, contrôlé par la fonction).
    if old.status = 'DELIVERED' and new.status = 'DELIVERED'
       and (to_jsonb(new) - array['hiv_status', 'hiv_tested_on', 'hbsag_status', 'hbsag_tested_on', 'syphilis_status',
                                  'syphilis_tested_on', 'updated_at', 'updated_by'])
           = (to_jsonb(old) - array['hiv_status', 'hiv_tested_on', 'hbsag_status', 'hbsag_tested_on', 'syphilis_status',
                                    'syphilis_tested_on', 'updated_at', 'updated_by']) then
      return new;
    end if;
    if old.status <> 'ONGOING' then
      raise exception 'Cette grossesse est terminée : ajoutez un avenant.' using errcode = '22023';
    end if;
    return new;
  end if;
  if tg_table_name = 'deliveries' then
    if tg_op = 'DELETE' then
      raise exception 'Un accouchement ne s''efface pas : annulez l''admission.' using errcode = '22023';
    end if;
    if old.status in ('CLOSED', 'CANCELLED') then
      raise exception 'Ce dossier d''accouchement est clos ou annulé : ajoutez un avenant.' using errcode = '22023';
    end if;
    return new;
  end if;
  if tg_table_name = 'newborns' and tg_op = 'UPDATE' then
    if to_jsonb(old) ->> 'discharge_outcome' is null and to_jsonb(new) ->> 'discharge_outcome' is not null
       and (to_jsonb(new) - array['discharge_outcome', 'discharge_at', 'updated_at', 'updated_by'])
           = (to_jsonb(old) - array['discharge_outcome', 'discharge_at', 'updated_at', 'updated_by']) then
      return new;
    end if;
  end if;
  -- antenatal_visits, newborns, maternity_addenda
  raise exception 'Ce document est signé : il ne se modifie pas (ajoutez un avenant).' using errcode = '22023';
end;
$$;
revoke all on function app.guard_maternity() from public;

do $$
declare
  t text;
begin
  foreach t in array array['pregnancies', 'antenatal_visits', 'deliveries', 'newborns', 'maternity_addenda'] loop
    execute format('create trigger guard_maternity before update or delete on public.%I
                      for each row execute function app.guard_maternity()', t);
    execute format('create trigger guard_truncate before truncate on public.%I
                      for each statement execute function app.guard_maternity()', t);
  end loop;
end;
$$;

-- Une venue pendant laquelle une CPN a été notée ne s'annule pas (comme une consultation signée).
create or replace function app.guard_encounter_with_antenatal_visit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'CANCELLED' and old.status <> 'CANCELLED'
     and exists (select 1 from public.antenatal_visits v where v.encounter_id = new.id) then
    raise exception 'Une consultation prénatale a été notée pendant cette venue : elle ne peut plus être annulée.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_encounter_with_antenatal_visit() from public;
create trigger guard_antenatal_visit before update of status on public.encounters
  for each row execute function app.guard_encounter_with_antenatal_visit();

-- -----------------------------------------------------------------------------
-- Droits : lecture seule avec maternity.view ; écriture par les fonctions.
-- -----------------------------------------------------------------------------
alter table public.delivery_rooms enable row level security;
alter table public.pregnancies enable row level security;
alter table public.antenatal_visits enable row level security;
alter table public.deliveries enable row level security;
alter table public.newborns enable row level security;
alter table public.maternity_addenda enable row level security;

create policy delivery_rooms_select on public.delivery_rooms
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('maternity.view', facility_id));
create policy pregnancies_select on public.pregnancies
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('maternity.view', facility_id));
create policy antenatal_visits_select on public.antenatal_visits
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('maternity.view', facility_id));
create policy deliveries_select on public.deliveries
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('maternity.view', facility_id));
create policy newborns_select on public.newborns
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('maternity.view', facility_id));
create policy maternity_addenda_select on public.maternity_addenda
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('maternity.view', facility_id));

revoke all on public.delivery_rooms, public.pregnancies, public.antenatal_visits, public.deliveries,
  public.newborns, public.maternity_addenda from anon;
revoke insert, update, delete, truncate, references, trigger on public.delivery_rooms, public.pregnancies,
  public.antenatal_visits, public.deliveries, public.newborns, public.maternity_addenda from authenticated;
grant select on public.delivery_rooms, public.pregnancies, public.antenatal_visits, public.deliveries,
  public.newborns, public.maternity_addenda to authenticated;

-- Journal d'audit : la maternité n'y est visible qu'avec maternity.view.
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
         and (module <> 'maternity' or app.has_scoped_permission('maternity.view', facility_id)));

-- -----------------------------------------------------------------------------
-- Aides internes
-- -----------------------------------------------------------------------------

-- Date du jour dans le fuseau de l'organisation, pour un instant donné.
create or replace function app.org_date(p_organization_id uuid, p_at timestamptz)
returns date
language sql
stable
set search_path = ''
as $$
  select (p_at at time zone coalesce((select o.timezone from public.organizations o where o.id = p_organization_id),
                                     'Africa/Porto-Novo'))::date
$$;
revoke all on function app.org_date(uuid, timestamptz) from public;

-- Âge gestationnel (jours) à une date : depuis le terme retenu (corrigé par l'échographie s'il
-- y a lieu ; il vaut DDR + 280 jours sinon), à défaut depuis la DDR.
create or replace function app.gestational_age_days(p_pregnancy public.pregnancies, p_on date)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case
    when p_pregnancy.expected_due_date is not null then 280 - (p_pregnancy.expected_due_date - p_on)
    when p_pregnancy.lmp_date is not null then p_on - p_pregnancy.lmp_date
  end
$$;
revoke all on function app.gestational_age_days(public.pregnancies, date) from public;

-- Grossesse verrouillée, avec contrôle d'organisation, d'établissement et de permission.
create or replace function app.lock_pregnancy(p_pregnancy_id uuid, p_permission text, p_denied text)
returns public.pregnancies
language plpgsql
set search_path = ''
as $$
declare
  v_row public.pregnancies;
begin
  select g.* into v_row from public.pregnancies g
  where g.id = p_pregnancy_id and g.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Cette grossesse est introuvable.' using errcode = 'P0002';
  end if;
  if v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission(p_permission, v_row.facility_id) then
    raise exception '%', p_denied using errcode = '42501';
  end if;
  select g.* into v_row from public.pregnancies g where g.id = p_pregnancy_id for update;
  return v_row;
end;
$$;
revoke all on function app.lock_pregnancy(uuid, text, text) from public;

-- Accouchement verrouillé (après sa grossesse : même ordre partout), avec contrôles.
create or replace function app.lock_delivery(p_delivery_id uuid, p_permission text, p_denied text)
returns public.deliveries
language plpgsql
set search_path = ''
as $$
declare
  v_row public.deliveries;
begin
  select d.* into v_row from public.deliveries d
  where d.id = p_delivery_id and d.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Cet accouchement est introuvable.' using errcode = 'P0002';
  end if;
  if v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission(p_permission, v_row.facility_id) then
    raise exception '%', p_denied using errcode = '42501';
  end if;
  perform 1 from public.pregnancies g where g.id = v_row.pregnancy_id for update;
  select d.* into v_row from public.deliveries d where d.id = p_delivery_id for update;
  return v_row;
end;
$$;
revoke all on function app.lock_delivery(uuid, text, text) from public;

-- Heure facultative (vide = maintenant), ni dans le futur ni trop ancienne.
create or replace function app.past_time(p_at timestamptz, p_max_age interval, p_label text)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_at is null then
    return now();
  end if;
  if p_at > now() + interval '5 minutes' then
    raise exception '% : l''heure ne peut pas être dans le futur.', p_label using errcode = '22023';
  end if;
  if p_at < now() - p_max_age then
    raise exception '% : heure trop ancienne.', p_label using errcode = '22023';
  end if;
  return p_at;
end;
$$;
revoke all on function app.past_time(timestamptz, interval, text) from public;

-- Heure lue dans un objet JSON : sans décalage horaire, c'est l'heure locale de l'organisation.
create or replace function app.json_local_time(p_obj jsonb, p_key text, p_organization_id uuid, p_label text)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  v_text text;
begin
  if coalesce(jsonb_typeof(p_obj -> p_key), 'null') = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_obj -> p_key) <> 'string' then
    raise exception '% : heure invalide.', p_label using errcode = '22023';
  end if;
  v_text := btrim(p_obj ->> p_key);
  if v_text = '' then
    return null;
  end if;
  if v_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}(:?[0-9]{2})?)?$' then
    raise exception '% : heure invalide.', p_label using errcode = '22023';
  end if;
  if v_text ~ '(Z|[+-][0-9]{2}(:?[0-9]{2})?)$' and v_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9]{2}:[0-9]{2}$' then
    return v_text::timestamptz;
  end if;
  return v_text::timestamp at time zone coalesce(
    (select o.timezone from public.organizations o where o.id = p_organization_id), 'Africa/Porto-Novo');
exception when invalid_datetime_format or datetime_field_overflow or invalid_text_representation then
  raise exception '% : heure invalide.', p_label using errcode = '22023';
end;
$$;
revoke all on function app.json_local_time(jsonb, text, uuid, text) from public;

-- Terme retenu : celui donné, sinon DDR + 280 jours, sinon estimé depuis l'âge gestationnel
-- (en semaines) estimé aujourd'hui par l'examen (DDR inconnue, pas encore d'échographie).
-- Contrôle aussi la gestité et la parité.
create or replace function app.check_pregnancy_dates(p_org uuid, p_lmp date, p_edd date, p_estimated_weeks integer,
                                                     p_gravida integer, p_parity integer, p_required boolean)
returns date
language plpgsql
stable
set search_path = ''
as $$
declare
  v_today date := app.org_today(p_org);
  v_edd   date := coalesce(p_edd, p_lmp + 280);
begin
  if p_estimated_weeks is not null then
    if p_lmp is not null or p_edd is not null then
      raise exception 'Âge gestationnel estimé : seulement si la DDR et le terme sont inconnus.' using errcode = '22023';
    end if;
    if p_estimated_weeks not between 4 and 44 then
      raise exception 'Âge gestationnel estimé : entre 4 et 44 semaines.' using errcode = '22023';
    end if;
    v_edd := v_today + 280 - p_estimated_weeks * 7;
  end if;
  if p_required and v_edd is null then
    raise exception 'Indiquez la date des dernières règles, le terme prévu ou l''âge gestationnel estimé.'
      using errcode = '22023';
  end if;
  if p_lmp is not null and p_lmp > v_today then
    raise exception 'La date des dernières règles ne peut pas être dans le futur.' using errcode = '22023';
  end if;
  if p_lmp is not null and p_lmp < v_today - 320 then
    raise exception 'Date des dernières règles trop ancienne (plus de 45 semaines).' using errcode = '22023';
  end if;
  if v_edd is not null and (v_edd < v_today - 60 or v_edd > v_today + 300) then
    raise exception 'Terme prévu invalide (au plus 300 jours après aujourd''hui).' using errcode = '22023';
  end if;
  if p_lmp is not null and v_edd not between p_lmp + 200 and p_lmp + 320 then
    raise exception 'Le terme prévu doit tomber entre 29 et 45 semaines après les dernières règles.' using errcode = '22023';
  end if;
  if p_required and (p_gravida is null or p_parity is null) then
    raise exception 'Indiquez la gestité et la parité.' using errcode = '22023';
  end if;
  if p_gravida is not null and p_gravida not between 1 and 30 then
    raise exception 'Gestité : entre 1 et 30.' using errcode = '22023';
  end if;
  if p_parity is not null and p_parity not between 0 and 29 then
    raise exception 'Parité : entre 0 et 29.' using errcode = '22023';
  end if;
  if p_parity is not null and p_gravida is not null and p_parity >= p_gravida then
    raise exception 'La parité doit être inférieure à la gestité (cette grossesse compte dans la gestité).'
      using errcode = '22023';
  end if;
  return v_edd;
end;
$$;
revoke all on function app.check_pregnancy_dates(uuid, date, date, integer, integer, integer, boolean) from public;

-- Patiente pouvant être suivie : de l'organisation, de sexe féminin, vivante.
create or replace function app.check_maternity_patient(p_patient_id uuid)
returns public.patients
language plpgsql
stable
set search_path = ''
as $$
declare
  v_patient public.patients;
begin
  select p.* into v_patient from public.patients p
  where p.id = p_patient_id and p.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Cette patiente est introuvable.' using errcode = 'P0002';
  end if;
  if v_patient.gender <> 'F' then
    raise exception 'Un dossier de grossesse ne concerne qu''une patiente.' using errcode = '22023';
  end if;
  if v_patient.status = 'DECEASED' then
    raise exception 'Cette patiente est enregistrée comme décédée.' using errcode = '22023';
  end if;
  return v_patient;
end;
$$;
revoke all on function app.check_maternity_patient(uuid) from public;

-- Une patiente qui vient d'accoucher (sortie non enregistrée) ne commence pas de nouvelle grossesse
-- ni de nouvelle admission (double clic, admission lancée pendant l'enregistrement de la naissance).
create or replace function app.check_no_open_delivery(p_patient_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_status text;
begin
  select d.status into v_status from public.deliveries d
  where d.patient_id = p_patient_id and d.status in ('IN_LABOR', 'DELIVERED')
  limit 1;
  if v_status = 'IN_LABOR' then
    raise exception 'Cette patiente est déjà admise en salle de naissance.' using errcode = '22023';
  end if;
  if v_status = 'DELIVERED' then
    raise exception 'Cette patiente vient d''accoucher : enregistrez d''abord sa sortie.' using errcode = '22023';
  end if;
end;
$$;
revoke all on function app.check_no_open_delivery(uuid) from public;

-- -----------------------------------------------------------------------------
-- register_pregnancy : la sage-femme ou le gynécologue ouvre le dossier de grossesse.
-- Sans DDR ni terme : âge gestationnel estimé (semaines) → terme estimé.
-- -----------------------------------------------------------------------------
create or replace function public.register_pregnancy(
  p_patient_id             uuid,
  p_facility_id            uuid,
  p_lmp_date               date,
  p_expected_due_date      date,
  p_gravida                integer,
  p_parity                 integer,
  p_risk_level             text    default 'LOW',
  p_risk_factors           text    default null,
  p_notes                  text    default null,
  p_referent_id            uuid    default null,
  p_estimated_weeks        integer default null,
  p_prior_visits_elsewhere integer default 0
)
returns public.pregnancies
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org      uuid := app.current_organization_id();
  v_patient  public.patients;
  v_edd      date;
  v_referent uuid := coalesce(p_referent_id, auth.uid());
  v_row      public.pregnancies;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('maternity.follow_pregnancy', p_facility_id) then
    raise exception 'Vous n''avez pas le droit d''ouvrir un dossier de grossesse.' using errcode = '42501';
  end if;
  v_patient := app.check_maternity_patient(p_patient_id);
  -- Verrou sur la patiente (sans bloquer les clés étrangères) : deux ouvertures simultanées
  -- ne créent pas deux grossesses en cours.
  perform 1 from public.patients p where p.id = v_patient.id for no key update;
  if exists (select 1 from public.pregnancies g where g.patient_id = v_patient.id and g.status = 'ONGOING') then
    raise exception 'Cette patiente a déjà une grossesse en cours.' using errcode = '22023';
  end if;
  perform app.check_no_open_delivery(v_patient.id);
  v_edd := app.check_pregnancy_dates(v_org, p_lmp_date, p_expected_due_date, p_estimated_weeks, p_gravida, p_parity, true);
  if p_risk_level is null or p_risk_level not in ('LOW', 'HIGH') then
    raise exception 'Niveau de risque : faible ou élevé.' using errcode = '22023';
  end if;
  if p_prior_visits_elsewhere is null or p_prior_visits_elsewhere not between 0 and 20 then
    raise exception 'CPN faites ailleurs : entre 0 et 20.' using errcode = '22023';
  end if;
  if not app.user_has_permission(v_referent, 'maternity.follow_pregnancy', p_facility_id) then
    raise exception 'Choisissez comme référent une sage-femme ou un gynécologue de l''établissement.' using errcode = '22023';
  end if;

  insert into public.pregnancies (organization_id, facility_id, patient_id, lmp_date, expected_due_date,
                                  due_date_is_estimated, gravida, parity, risk_level, risk_factors, notes,
                                  prior_visits_elsewhere, referent_id, registered_by)
  values (v_org, p_facility_id, v_patient.id, p_lmp_date, v_edd, p_estimated_weeks is not null, p_gravida, p_parity,
          p_risk_level, app.optional_text(p_risk_factors, 1000, 'Facteurs de risque'),
          app.optional_text(p_notes, 2000, 'Remarques'), p_prior_visits_elsewhere, v_referent, auth.uid())
  returning * into v_row;
  perform app.emit_event('pregnancy.registered', 'pregnancy', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.register_pregnancy is 'Ouvre le dossier de grossesse d''une patiente (maternity.follow_pregnancy).';

-- -----------------------------------------------------------------------------
-- update_pregnancy : corrige la DDR, le terme, la gestité, la parité, le risque, le référent.
-- -----------------------------------------------------------------------------
create or replace function public.update_pregnancy(
  p_pregnancy_id           uuid,
  p_expected_updated_at    timestamptz,
  p_lmp_date               date,
  p_expected_due_date      date,
  p_gravida                integer,
  p_parity                 integer,
  p_risk_level             text,
  p_risk_factors           text,
  p_notes                  text,
  p_referent_id            uuid,
  p_estimated_weeks        integer default null,
  p_prior_visits_elsewhere integer default 0
)
returns public.pregnancies
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row       public.pregnancies;
  v_edd       date;
  v_estimated boolean;
begin
  v_row := app.lock_pregnancy(p_pregnancy_id, 'maternity.follow_pregnancy',
                              'Vous n''avez pas le droit de modifier un dossier de grossesse.');
  if v_row.status <> 'ONGOING' then
    raise exception 'Cette grossesse est terminée : ajoutez un avenant.' using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Ce dossier a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  -- Terme estimé déjà enregistré et renvoyé tel quel : il reste estimé.
  v_estimated := p_estimated_weeks is not null
                 or (p_lmp_date is null and v_row.due_date_is_estimated and p_expected_due_date = v_row.expected_due_date);
  v_edd := app.check_pregnancy_dates(v_row.organization_id, p_lmp_date, p_expected_due_date, p_estimated_weeks,
                                     p_gravida, p_parity, true);
  if p_risk_level is null or p_risk_level not in ('LOW', 'HIGH') then
    raise exception 'Niveau de risque : faible ou élevé.' using errcode = '22023';
  end if;
  if p_prior_visits_elsewhere is null or p_prior_visits_elsewhere not between 0 and 20 then
    raise exception 'CPN faites ailleurs : entre 0 et 20.' using errcode = '22023';
  end if;
  if p_referent_id is null
     or not app.user_has_permission(p_referent_id, 'maternity.follow_pregnancy', v_row.facility_id) then
    raise exception 'Choisissez comme référent une sage-femme ou un gynécologue de l''établissement.' using errcode = '22023';
  end if;
  update public.pregnancies
  set lmp_date = p_lmp_date, expected_due_date = v_edd, due_date_is_estimated = v_estimated, gravida = p_gravida,
      parity = p_parity, risk_level = p_risk_level,
      risk_factors = app.optional_text(p_risk_factors, 1000, 'Facteurs de risque'),
      notes = app.optional_text(p_notes, 2000, 'Remarques'), referent_id = p_referent_id,
      prior_visits_elsewhere = p_prior_visits_elsewhere
  where id = v_row.id
  returning * into v_row;
  perform app.emit_event('pregnancy.updated', 'pregnancy', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.update_pregnancy is 'Corrige un dossier de grossesse en cours (maternity.follow_pregnancy, contrôle de version).';

-- -----------------------------------------------------------------------------
-- record_pregnancy_screening : dépistages VIH, AgHBs, syphilis (résultat et date).
-- Permis aussi pendant l'admission (résultat rendu en salle de naissance).
-- -----------------------------------------------------------------------------
create or replace function public.record_pregnancy_screening(
  p_pregnancy_id        uuid,
  p_expected_updated_at timestamptz,
  p_hiv_status          text,
  p_hiv_tested_on       date,
  p_hbsag_status        text,
  p_hbsag_tested_on     date,
  p_syphilis_status     text,
  p_syphilis_tested_on  date
)
returns public.pregnancies
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row   public.pregnancies;
  v_today date;
  v_test  record;
begin
  v_row := app.lock_pregnancy(p_pregnancy_id, 'maternity.view',
                              'Vous n''avez pas le droit de noter les dépistages.');
  if not (app.has_permission('maternity.follow_pregnancy', v_row.facility_id)
          or app.has_permission('maternity.record_delivery', v_row.facility_id)) then
    raise exception 'Vous n''avez pas le droit de noter les dépistages.' using errcode = '42501';
  end if;
  -- Résultat rendu après la naissance (PTME) : permis jusqu'à la sortie.
  if not (v_row.status = 'ONGOING'
          or (v_row.status = 'DELIVERED' and exists (select 1 from public.deliveries d
                                                     where d.pregnancy_id = v_row.id and d.status = 'DELIVERED'))) then
    raise exception 'Cette grossesse est terminée : ajoutez un avenant.' using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Ce dossier a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  v_today := app.org_today(v_row.organization_id);
  for v_test in select * from (values ('VIH', p_hiv_status, p_hiv_tested_on),
                                      ('AgHBs', p_hbsag_status, p_hbsag_tested_on),
                                      ('Syphilis', p_syphilis_status, p_syphilis_tested_on)) as t(label, status, tested_on)
  loop
    if v_test.status is not null and v_test.status not in ('POSITIVE', 'NEGATIVE', 'NOT_DONE') then
      raise exception '% : résultat inconnu.', v_test.label using errcode = '22023';
    end if;
    if v_test.tested_on is not null and (v_test.status is null or v_test.status = 'NOT_DONE') then
      raise exception '% : une date seulement avec un résultat.', v_test.label using errcode = '22023';
    end if;
    if v_test.tested_on is not null and (v_test.tested_on > v_today or v_test.tested_on < v_today - 400) then
      raise exception '% : date du test invalide.', v_test.label using errcode = '22023';
    end if;
  end loop;
  update public.pregnancies
  set hiv_status = p_hiv_status, hiv_tested_on = p_hiv_tested_on, hbsag_status = p_hbsag_status,
      hbsag_tested_on = p_hbsag_tested_on, syphilis_status = p_syphilis_status, syphilis_tested_on = p_syphilis_tested_on
  where id = v_row.id
  returning * into v_row;
  perform app.emit_event('pregnancy.updated', 'pregnancy', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.record_pregnancy_screening is 'Dépistages VIH, AgHBs, syphilis d''une grossesse en cours (sage-femme, gynécologue).';

-- -----------------------------------------------------------------------------
-- close_pregnancy : grossesse arrêtée (fausse couche, interruption, GEU…) ou suivie ailleurs.
-- -----------------------------------------------------------------------------
create or replace function public.close_pregnancy(
  p_pregnancy_id uuid,
  p_outcome      text,
  p_reason       text,
  p_end_type     text default null
)
returns public.pregnancies
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.pregnancies;
  v_reason text := app.optional_text(p_reason, 500, 'Motif');
begin
  v_row := app.lock_pregnancy(p_pregnancy_id, 'maternity.follow_pregnancy',
                              'Vous n''avez pas le droit de clore un dossier de grossesse.');
  if v_row.status <> 'ONGOING' then
    raise exception 'Cette grossesse est déjà terminée.' using errcode = '22023';
  end if;
  if p_outcome is null or p_outcome not in ('ENDED', 'TRANSFERRED') then
    raise exception 'Indiquez si la grossesse s''est arrêtée ou si elle est suivie ailleurs.' using errcode = '22023';
  end if;
  -- Le décès maternel passe par la fiche ou la sortie (pas par ce bouton).
  if p_outcome = 'ENDED' and (p_end_type is null or p_end_type not in ('MISCARRIAGE', 'TERMINATION', 'ECTOPIC', 'OTHER')) then
    raise exception 'Indiquez comment la grossesse s''est arrêtée.' using errcode = '22023';
  end if;
  if p_outcome = 'TRANSFERRED' and p_end_type is not null then
    raise exception 'Une grossesse suivie ailleurs n''a pas de type d''arrêt.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez le motif.' using errcode = '22023';
  end if;
  if exists (select 1 from public.deliveries d where d.pregnancy_id = v_row.id and d.status <> 'CANCELLED') then
    raise exception 'Un accouchement est en cours ou enregistré pour cette grossesse.' using errcode = '22023';
  end if;
  update public.pregnancies
  set status = p_outcome, end_type = p_end_type, end_reason = v_reason, ended_at = now(), ended_by = auth.uid()
  where id = v_row.id
  returning * into v_row;
  -- Ni le statut ni le type dans l'événement (lisible par tout l'établissement).
  perform app.emit_event('pregnancy.closed', 'pregnancy', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.close_pregnancy is 'Clôt une grossesse sans accouchement ici : ENDED (avec type) ou TRANSFERRED (maternity.follow_pregnancy).';

-- -----------------------------------------------------------------------------
-- record_antenatal_visit : une CPN, signée à l'enregistrement. Notée pour une venue dont la
-- patiente est au poste de consultation, elle termine ce passage (voir complete_ticket).
-- -----------------------------------------------------------------------------
create or replace function public.record_antenatal_visit(
  p_pregnancy_id       uuid,
  p_visited_at         timestamptz default null,
  p_weight_kg          numeric     default null,
  p_systolic_bp        integer     default null,
  p_diastolic_bp       integer     default null,
  p_fundal_height_cm   integer     default null,
  p_fetal_heart_rate   integer     default null,
  p_fetal_presentation text        default null,
  p_fetal_movements    boolean     default null,
  p_edema              boolean     default null,
  p_notes              text        default null,
  p_next_visit_date    date        default null,
  p_encounter_id       uuid        default null,
  p_risk_level         text        default null,
  p_urine_protein      text        default null
)
returns public.antenatal_visits
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row       public.pregnancies;
  v_encounter public.encounters;
  v_at        timestamptz;
  v_day       date;
  v_ga        integer;
  v_rank      integer;
  v_visit     public.antenatal_visits;
begin
  -- Verrou de la venue d'abord (même ordre que complete_ticket et cancel_encounter).
  if p_encounter_id is not null then
    select e.* into v_encounter from public.encounters e
    where e.id = p_encounter_id and e.organization_id = app.current_organization_id()
    for update;
  end if;
  v_row := app.lock_pregnancy(p_pregnancy_id, 'maternity.follow_pregnancy',
                              'Vous n''avez pas le droit de faire une consultation prénatale.');
  if v_row.status <> 'ONGOING' then
    raise exception 'Cette grossesse est terminée : plus de consultation prénatale.' using errcode = '22023';
  end if;
  if exists (select 1 from public.patients p where p.id = v_row.patient_id and p.status = 'DECEASED') then
    raise exception 'Cette patiente est enregistrée comme décédée.' using errcode = '22023';
  end if;
  v_at := app.past_time(p_visited_at, interval '7 days', 'Date de la consultation');
  if p_encounter_id is not null then
    if v_encounter.id is null or v_encounter.patient_id <> v_row.patient_id
       or v_encounter.facility_id <> v_row.facility_id or v_encounter.status <> 'OPEN' then
      raise exception 'Cette venue n''est pas en cours pour cette patiente.' using errcode = '22023';
    end if;
    -- Comme start_consultation : la patiente est au poste de consultation (déjà passée à la caisse).
    if not exists (select 1 from public.queue_tickets t join public.queues q on q.id = t.queue_id
                   where t.encounter_id = v_encounter.id and t.status = 'IN_SERVICE'
                     and q.serve_permission = 'consultation.create') then
      raise exception 'La patiente n''est pas au poste de consultation : appelez-la depuis la file.' using errcode = '22023';
    end if;
    if exists (select 1 from public.antenatal_visits v where v.encounter_id = p_encounter_id) then
      raise exception 'Une consultation prénatale est déjà notée pour cette venue.' using errcode = '22023';
    end if;
    if v_at < v_encounter.arrived_at - interval '5 minutes' then
      raise exception 'Une CPN faite pendant la venue ne peut pas précéder l''arrivée de la patiente.' using errcode = '22023';
    end if;
  end if;
  v_day := app.org_date(v_row.organization_id, v_at);
  if (p_systolic_bp is null) <> (p_diastolic_bp is null) then
    raise exception 'Tension : indiquez les deux chiffres (maxima et minima).' using errcode = '22023';
  end if;
  if p_systolic_bp is not null and (p_systolic_bp not between 50 and 260 or p_diastolic_bp not between 30 and 160
                                    or p_systolic_bp <= p_diastolic_bp) then
    raise exception 'Tension invalide.' using errcode = '22023';
  end if;
  if p_weight_kg is not null and p_weight_kg not between 30 and 250 then
    raise exception 'Poids : entre 30 et 250 kg.' using errcode = '22023';
  end if;
  if p_fundal_height_cm is not null and p_fundal_height_cm not between 5 and 50 then
    raise exception 'Hauteur utérine : entre 5 et 50 cm.' using errcode = '22023';
  end if;
  if p_fetal_heart_rate is not null and p_fetal_heart_rate not between 60 and 220 then
    raise exception 'Bruits du cœur fœtal : entre 60 et 220 battements par minute.' using errcode = '22023';
  end if;
  if p_fetal_presentation is not null and p_fetal_presentation not in ('CEPHALIC', 'BREECH', 'TRANSVERSE', 'UNKNOWN') then
    raise exception 'Présentation inconnue.' using errcode = '22023';
  end if;
  if p_urine_protein is not null and p_urine_protein not in ('NEG', 'TRACE', '1+', '2+', '3+') then
    raise exception 'Protéinurie : négative, traces, 1+, 2+ ou 3+.' using errcode = '22023';
  end if;
  if p_next_visit_date is not null and (p_next_visit_date <= v_day or p_next_visit_date > v_day + 120) then
    raise exception 'Prochain rendez-vous : après la consultation, dans les 4 mois.' using errcode = '22023';
  end if;
  if p_risk_level is not null and p_risk_level not in ('LOW', 'HIGH') then
    raise exception 'Niveau de risque : faible ou élevé.' using errcode = '22023';
  end if;
  v_ga := app.gestational_age_days(v_row, v_day);
  if v_ga is not null and v_ga not between 0 and 315 then
    raise exception 'Cette date ne correspond pas à la grossesse (vérifiez la DDR ou le terme).' using errcode = '22023';
  end if;
  select coalesce(max(v.visit_number), 0) + 1 into v_rank from public.antenatal_visits v where v.pregnancy_id = v_row.id;

  insert into public.antenatal_visits (organization_id, facility_id, pregnancy_id, patient_id, encounter_id,
                                       visit_number, visited_at, gestational_age_days, weight_kg, systolic_bp,
                                       diastolic_bp, fundal_height_cm, fetal_heart_rate, fetal_presentation,
                                       fetal_movements, edema, urine_protein, notes, next_visit_date, author_id)
  values (v_row.organization_id, v_row.facility_id, v_row.id, v_row.patient_id, p_encounter_id, v_rank, v_at, v_ga,
          p_weight_kg, p_systolic_bp, p_diastolic_bp, p_fundal_height_cm, p_fetal_heart_rate, p_fetal_presentation,
          p_fetal_movements, p_edema, p_urine_protein, app.optional_text(p_notes, 2000, 'Remarques'),
          p_next_visit_date, auth.uid())
  returning * into v_visit;
  -- La CPN peut faire passer la grossesse à risque élevé (jamais l'inverse sans modifier le dossier).
  if p_risk_level = 'HIGH' and v_row.risk_level <> 'HIGH' then
    update public.pregnancies set risk_level = 'HIGH' where id = v_row.id;
  end if;
  perform app.emit_event('antenatal_visit.recorded', 'pregnancy', v_row.id, v_row.facility_id,
                         jsonb_build_object('visit_id', v_visit.id));
  return v_visit;
end;
$$;
comment on function public.record_antenatal_visit is 'Enregistre une CPN signée (maternity.follow_pregnancy) ; liée à la venue au poste de consultation, elle termine ce passage.';

-- -----------------------------------------------------------------------------
-- admit_for_delivery : admission en salle de naissance. Sans dossier de grossesse en cours,
-- l'admission l'ouvre (femme arrivée en travail, non suivie ici).
-- -----------------------------------------------------------------------------
create or replace function public.admit_for_delivery(
  p_patient_id        uuid,
  p_facility_id       uuid,
  p_room_id           uuid        default null,
  p_admitted_at       timestamptz default null,
  p_labor_started_at  timestamptz default null,
  p_notes             text        default null,
  p_lmp_date          date        default null,
  p_expected_due_date date        default null,
  p_gravida           integer     default null,
  p_parity            integer     default null,
  p_estimated_weeks   integer     default null
)
returns public.deliveries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org       uuid := app.current_organization_id();
  v_patient   public.patients;
  v_pregnancy public.pregnancies;
  v_edd       date;
  v_at        timestamptz;
  v_row       public.deliveries;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('maternity.record_delivery', p_facility_id) then
    raise exception 'Vous n''avez pas le droit d''admettre une patiente en salle de naissance.' using errcode = '42501';
  end if;
  v_patient := app.check_maternity_patient(p_patient_id);
  -- Verrou sur la patiente (même ordre que register_pregnancy), puis sur la grossesse.
  perform 1 from public.patients p where p.id = v_patient.id for no key update;
  select g.* into v_pregnancy from public.pregnancies g
  where g.patient_id = v_patient.id and g.status = 'ONGOING'
  for update;
  perform app.check_no_open_delivery(v_patient.id);
  if v_pregnancy.id is not null and v_pregnancy.facility_id <> p_facility_id then
    raise exception 'La grossesse de cette patiente est suivie dans un autre établissement.' using errcode = '22023';
  end if;
  if v_pregnancy.id is not null
     and num_nonnulls(p_lmp_date, p_expected_due_date, p_gravida, p_parity, p_estimated_weeks) > 0 then
    raise exception 'Cette patiente a déjà un dossier de grossesse : corrigez-le depuis son dossier.' using errcode = '22023';
  end if;
  v_at := app.past_time(p_admitted_at, interval '2 days', 'Heure d''admission');
  if p_labor_started_at is not null then
    if p_labor_started_at > v_at + interval '5 minutes' then
      raise exception 'Début du travail : au plus tard à l''admission (notez-le ensuite sinon).' using errcode = '22023';
    end if;
    if p_labor_started_at < v_at - interval '3 days' then
      raise exception 'Début du travail : trop ancien.' using errcode = '22023';
    end if;
  end if;
  if p_room_id is not null then
    perform 1 from public.delivery_rooms r
    where r.id = p_room_id and r.facility_id = p_facility_id and r.is_active
    for update;
    if not found then
      raise exception 'Choisissez une salle de naissance de l''établissement.' using errcode = '22023';
    end if;
    if exists (select 1 from public.deliveries d where d.delivery_room_id = p_room_id and d.status = 'IN_LABOR') then
      raise exception 'Cette salle de naissance est occupée.' using errcode = '22023';
    end if;
  end if;

  if v_pregnancy.id is null then
    v_edd := app.check_pregnancy_dates(v_org, p_lmp_date, p_expected_due_date, p_estimated_weeks, p_gravida, p_parity,
                                       false);
    insert into public.pregnancies (organization_id, facility_id, patient_id, lmp_date, expected_due_date,
                                    due_date_is_estimated, gravida, parity, notes, referent_id, registered_by,
                                    opened_at_admission)
    values (v_org, p_facility_id, v_patient.id, p_lmp_date, v_edd, p_estimated_weeks is not null, p_gravida, p_parity,
            'Dossier ouvert à l''admission en salle de naissance.', auth.uid(), auth.uid(), true)
    returning * into v_pregnancy;
    perform app.emit_event('pregnancy.registered', 'pregnancy', v_pregnancy.id, v_pregnancy.facility_id, '{}'::jsonb);
  end if;

  insert into public.deliveries (organization_id, facility_id, pregnancy_id, patient_id, delivery_room_id,
                                 admitted_at, admitted_by, admission_notes, labor_started_at)
  values (v_org, p_facility_id, v_pregnancy.id, v_patient.id, p_room_id, v_at, auth.uid(),
          app.optional_text(p_notes, 1000, 'Remarques d''admission'), p_labor_started_at)
  returning * into v_row;
  perform app.emit_event('delivery.admitted', 'delivery', v_row.id, v_row.facility_id,
                         jsonb_build_object('pregnancy_id', v_row.pregnancy_id, 'room_id', p_room_id));
  return v_row;
exception when unique_violation then
  raise exception 'Cette patiente ou cette salle vient d''être prise par une autre admission. Rechargez.'
    using errcode = '40001';
end;
$$;
comment on function public.admit_for_delivery is 'Admet une patiente en salle de naissance (maternity.record_delivery), ouvre la grossesse si besoin.';

-- -----------------------------------------------------------------------------
-- update_labor : change de salle (ou la libère) et note le début du travail, tant qu'elle est admise.
-- -----------------------------------------------------------------------------
create or replace function public.update_labor(
  p_delivery_id         uuid,
  p_expected_updated_at timestamptz,
  p_room_id             uuid,
  p_labor_started_at    timestamptz,
  p_notes               text
)
returns public.deliveries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.deliveries;
begin
  v_row := app.lock_delivery(p_delivery_id, 'maternity.record_delivery',
                             'Vous n''avez pas le droit de modifier une admission en salle de naissance.');
  if v_row.status <> 'IN_LABOR' then
    raise exception 'Cette patiente n''est plus en travail.' using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Ce dossier a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  if p_labor_started_at is not null
     and (p_labor_started_at > now() + interval '5 minutes' or p_labor_started_at < v_row.admitted_at - interval '3 days') then
    raise exception 'Début du travail : ni dans le futur, ni plus de 3 jours avant l''admission.' using errcode = '22023';
  end if;
  if p_room_id is not null and p_room_id is distinct from v_row.delivery_room_id then
    perform 1 from public.delivery_rooms r
    where r.id = p_room_id and r.facility_id = v_row.facility_id and r.is_active
    for update;
    if not found then
      raise exception 'Choisissez une salle de naissance de l''établissement.' using errcode = '22023';
    end if;
    if exists (select 1 from public.deliveries d
               where d.delivery_room_id = p_room_id and d.status = 'IN_LABOR' and d.id <> v_row.id) then
      raise exception 'Cette salle de naissance est occupée.' using errcode = '22023';
    end if;
  end if;
  update public.deliveries
  set delivery_room_id = p_room_id, labor_started_at = p_labor_started_at,
      admission_notes = app.optional_text(p_notes, 1000, 'Remarques d''admission')
  where id = v_row.id
  returning * into v_row;
  perform app.emit_event('delivery.updated', 'delivery', v_row.id, v_row.facility_id,
                         jsonb_build_object('room_id', p_room_id));
  return v_row;
exception when unique_violation then
  raise exception 'Cette salle vient d''être prise. Rechargez.' using errcode = '40001';
end;
$$;
comment on function public.update_labor is 'Salle de naissance et début du travail d''une patiente admise (maternity.record_delivery).';

-- -----------------------------------------------------------------------------
-- cancel_delivery_admission : fin de l'admission SANS naissance ici (motif obligatoire) :
--   FALSE_LABOR     faux travail, renvoyée à domicile (la grossesse continue) ;
--   ERROR           admission par erreur (une grossesse ouverte par cette admission, sans CPN,
--                   est annulée avec elle) ;
--   REFERRED        référée vers un autre établissement en cours de travail (grossesse TRANSFERRED) ;
--   MATERNAL_DEATH  décès de la mère avant la naissance (fiche DECEASED, grossesse ENDED).
-- -----------------------------------------------------------------------------
create or replace function public.cancel_delivery_admission(p_delivery_id uuid, p_type text, p_reason text)
returns public.deliveries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row       public.deliveries;
  v_pregnancy public.pregnancies;
  v_reason    text := app.require_reason(p_reason);
begin
  -- Patiente d'abord (même ordre qu'admit_for_delivery) : sa fiche peut passer à « décédée ».
  perform 1 from public.patients p
  where p.id = (select d.patient_id from public.deliveries d
                where d.id = p_delivery_id and d.organization_id = app.current_organization_id())
  for no key update;
  v_row := app.lock_delivery(p_delivery_id, 'maternity.record_delivery',
                             'Vous n''avez pas le droit d''annuler une admission en salle de naissance.');
  if v_row.status <> 'IN_LABOR' then
    raise exception 'Seule une admission sans naissance enregistrée s''annule.' using errcode = '22023';
  end if;
  if p_type is null or p_type not in ('FALSE_LABOR', 'ERROR', 'REFERRED', 'MATERNAL_DEATH') then
    raise exception 'Indiquez pourquoi l''admission se termine sans naissance.' using errcode = '22023';
  end if;
  update public.deliveries
  set status = 'CANCELLED', cancel_type = p_type, cancel_reason = v_reason, cancelled_at = now(),
      cancelled_by = auth.uid()
  where id = v_row.id
  returning * into v_row;

  select g.* into v_pregnancy from public.pregnancies g where g.id = v_row.pregnancy_id;
  if v_pregnancy.status = 'ONGOING' then
    if p_type = 'REFERRED' then
      update public.pregnancies
      set status = 'TRANSFERRED', end_reason = v_reason, ended_at = now(), ended_by = auth.uid()
      where id = v_pregnancy.id;
    elsif p_type = 'MATERNAL_DEATH' then
      update public.pregnancies
      set status = 'ENDED', end_type = 'MATERNAL_DEATH', end_reason = v_reason, ended_at = now(), ended_by = auth.uid()
      where id = v_pregnancy.id;
    elsif p_type = 'ERROR' and v_pregnancy.opened_at_admission and v_pregnancy.updated_at = v_pregnancy.created_at
          and not exists (select 1 from public.antenatal_visits v where v.pregnancy_id = v_pregnancy.id)
          and not exists (select 1 from public.deliveries d where d.pregnancy_id = v_pregnancy.id and d.id <> v_row.id) then
      update public.pregnancies
      set status = 'CANCELLED', end_reason = v_reason, ended_at = now(), ended_by = auth.uid()
      where id = v_pregnancy.id;
    end if;
  end if;
  if p_type = 'MATERNAL_DEATH' then
    update public.patients set status = 'DECEASED' where id = v_row.patient_id and status <> 'DECEASED';
  end if;
  perform app.emit_event('delivery.cancelled', 'delivery', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.cancel_delivery_admission is 'Termine une admission sans naissance ici : faux travail, erreur, référée, décès maternel (maternity.record_delivery).';

-- -----------------------------------------------------------------------------
-- record_delivery : UNE saisie enregistre la naissance et chaque nouveau-né. Un enfant né
-- vivant reçoit son dossier patient (numéro PAT) ; la grossesse passe à « accouchée ».
-- p_newborns : liste, dans l'ordre de naissance, de { "born_at", "sex", "outcome",
--   "stillbirth_type", "presentation", "birth_weight_g", "length_cm", "head_circumference_cm",
--   "apgar_1", "apgar_5", "apgar_10", "resuscitation", "notes" } ; une heure sans décalage
--   horaire est l'heure locale de l'organisation.
-- Lieu : né ici (FACILITY) ou avant l'arrivée (HOME, EN_ROUTE, OTHER_FACILITY : Apgar facultatif).
-- Césarienne : p_surgery_id = l'intervention (césarienne) de la patiente, commencée au bloc
-- pendant cette admission.
-- -----------------------------------------------------------------------------
create or replace function public.record_delivery(
  p_delivery_id           uuid,
  p_expected_updated_at   timestamptz,
  p_delivery_mode         text,
  p_newborns              jsonb,
  p_gestational_age_weeks integer,
  p_place_of_birth        text    default 'FACILITY',
  p_surgery_id            uuid    default null,
  p_blood_loss_ml         integer default null,
  p_perineum              text    default null,
  p_oxytocin_given        boolean default null,
  p_placenta_complete     boolean default null,
  p_complications         text    default null,
  p_notes                 text    default null,
  p_delivered_by          uuid    default null
)
returns public.deliveries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row        public.deliveries;
  v_mother     public.patients;
  v_surgery    public.surgeries;
  v_by         uuid := coalesce(p_delivered_by, auth.uid());
  v_here       boolean;
  v_child      jsonb;
  v_count      integer;
  v_rank       integer := 0;
  v_born       timestamptz;
  v_previous   timestamptz;
  v_first      timestamptz;
  v_sex        text;
  v_outcome    text;
  v_still      text;
  v_present    text;
  v_weight     integer;
  v_length     numeric;
  v_head       numeric;
  v_apgar1     integer;
  v_apgar5     integer;
  v_apgar10    integer;
  v_resus      boolean;
  v_patient    uuid;
  v_newborn    public.newborns;
  v_ids        uuid[] := array[]::uuid[];
begin
  v_row := app.lock_delivery(p_delivery_id, 'maternity.record_delivery',
                             'Vous n''avez pas le droit d''enregistrer un accouchement.');
  if v_row.status <> 'IN_LABOR' then
    raise exception 'La naissance est déjà enregistrée, ou l''admission est close ou annulée.' using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Ce dossier a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  select p.* into v_mother from public.patients p where p.id = v_row.patient_id;
  if not app.user_has_permission(v_by, 'maternity.record_delivery', v_row.facility_id) then
    raise exception 'Accoucheur : choisissez une sage-femme ou un gynécologue de l''établissement.' using errcode = '22023';
  end if;
  if p_place_of_birth is null or p_place_of_birth not in ('FACILITY', 'HOME', 'EN_ROUTE', 'OTHER_FACILITY') then
    raise exception 'Indiquez le lieu de naissance.' using errcode = '22023';
  end if;
  v_here := p_place_of_birth = 'FACILITY';
  if p_gestational_age_weeks is null or p_gestational_age_weeks not between 20 and 45 then
    raise exception 'Indiquez le terme à l''accouchement (20 à 45 semaines).' using errcode = '22023';
  end if;
  if p_delivery_mode is null or p_delivery_mode not in ('VAGINAL', 'ASSISTED', 'CESAREAN') then
    raise exception 'Indiquez le mode d''accouchement.' using errcode = '22023';
  end if;
  if p_delivery_mode = 'CESAREAN' then
    if not v_here then
      raise exception 'Une césarienne a lieu ici : lieu de naissance « dans l''établissement ».' using errcode = '22023';
    end if;
    if p_surgery_id is null then
      raise exception 'Césarienne : choisissez l''intervention du bloc.' using errcode = '22023';
    end if;
    -- Verrou partagé : l'intervention ne change pas pendant l'enregistrement.
    select s.* into v_surgery from public.surgeries s
    join public.surgical_procedures sp on sp.id = s.procedure_id and sp.is_caesarean
    where s.id = p_surgery_id and s.patient_id = v_row.patient_id and s.facility_id = v_row.facility_id
    for share of s;
    if not found then
      raise exception 'Cette intervention n''est pas une césarienne de cette patiente.' using errcode = '22023';
    end if;
    if v_surgery.status not in ('IN_PROGRESS', 'COMPLETED', 'CLOSED') then
      raise exception 'Cette césarienne n''a pas commencé au bloc.' using errcode = '22023';
    end if;
    if v_surgery.patient_in_room_at < v_row.admitted_at - interval '1 day' then
      raise exception 'Cette césarienne a eu lieu avant cette admission.' using errcode = '22023';
    end if;
    -- Interrompue en salle : l'enfant n'est né que si l'incision a eu lieu.
    if v_surgery.aborted_reason is not null and v_surgery.incision_at is null then
      raise exception 'Cette césarienne a été interrompue avant l''incision.' using errcode = '22023';
    end if;
    if exists (select 1 from public.deliveries d where d.surgery_id = v_surgery.id and d.id <> v_row.id) then
      raise exception 'Cette césarienne est déjà rattachée à un autre accouchement.' using errcode = '22023';
    end if;
    if p_perineum is not null then
      raise exception 'Césarienne : pas d''état du périnée.' using errcode = '22023';
    end if;
  else
    if p_surgery_id is not null then
      raise exception 'Seule une césarienne se rattache à une intervention du bloc.' using errcode = '22023';
    end if;
    if p_perineum is null or p_perineum not in ('INTACT', 'TEAR_1', 'TEAR_2', 'TEAR_3', 'TEAR_4', 'EPISIOTOMY') then
      raise exception 'Indiquez l''état du périnée.' using errcode = '22023';
    end if;
  end if;
  if p_blood_loss_ml is not null and p_blood_loss_ml not between 0 and 10000 then
    raise exception 'Pertes sanguines : entre 0 et 10 000 ml.' using errcode = '22023';
  end if;
  if coalesce(jsonb_typeof(p_newborns), 'null') <> 'array' or jsonb_array_length(p_newborns) = 0 then
    raise exception 'Enregistrez au moins un nouveau-né.' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_newborns);
  if v_count > 6 then
    raise exception 'Six nouveau-nés au plus par accouchement.' using errcode = '22023';
  end if;

  for v_child in select value from jsonb_array_elements(p_newborns) loop
    v_rank := v_rank + 1;
    if jsonb_typeof(v_child) <> 'object' then
      raise exception 'Nouveau-né % : données invalides.', v_rank using errcode = '22023';
    end if;
    v_born := app.json_local_time(v_child, 'born_at', v_row.organization_id, format('Nouveau-né %s', v_rank));
    begin
      v_weight  := (v_child ->> 'birth_weight_g')::integer;
      v_length  := (v_child ->> 'length_cm')::numeric;
      v_head    := (v_child ->> 'head_circumference_cm')::numeric;
      v_apgar1  := (v_child ->> 'apgar_1')::integer;
      v_apgar5  := (v_child ->> 'apgar_5')::integer;
      v_apgar10 := (v_child ->> 'apgar_10')::integer;
      v_resus   := coalesce((v_child ->> 'resuscitation')::boolean, false);
    exception when others then
      raise exception 'Nouveau-né % : une valeur est invalide.', v_rank using errcode = '22023';
    end;
    v_sex := app.json_text(v_child, 'sex', 1, 'Sexe');
    v_outcome := app.json_text(v_child, 'outcome', 20, 'Naissance');
    v_still := app.json_text(v_child, 'stillbirth_type', 20, 'Type de mort-né');
    v_present := app.json_text(v_child, 'presentation', 20, 'Présentation');
    if v_born is null then
      raise exception 'Nouveau-né % : indiquez l''heure de naissance.', v_rank using errcode = '22023';
    end if;
    perform app.past_time(v_born, interval '7 days', format('Nouveau-né %s', v_rank));
    if v_previous is not null and v_born < v_previous then
      raise exception 'Nouveau-né % : saisissez les enfants dans l''ordre de naissance.', v_rank using errcode = '22023';
    end if;
    v_previous := v_born;
    if v_born < v_row.admitted_at - interval '1 day' then
      raise exception 'Nouveau-né % : la naissance précède l''admission de plus d''un jour.', v_rank using errcode = '22023';
    end if;
    if v_row.labor_started_at is not null and v_born < v_row.labor_started_at then
      raise exception 'Nouveau-né % : la naissance précède le début du travail noté (corrigez-le si besoin).', v_rank
        using errcode = '22023';
    end if;
    if not v_here and v_born > v_row.admitted_at + interval '5 minutes' then
      raise exception 'Nouveau-né % : né après l''admission, donc dans l''établissement.', v_rank using errcode = '22023';
    end if;
    if v_surgery.id is not null and v_born < coalesce(v_surgery.incision_at, v_surgery.patient_in_room_at) then
      raise exception 'Nouveau-né % : la naissance précède l''incision (ou l''entrée au bloc).', v_rank using errcode = '22023';
    end if;
    if v_sex is null or v_sex not in ('M', 'F', 'U') then
      raise exception 'Nouveau-né % : indiquez le sexe.', v_rank using errcode = '22023';
    end if;
    if v_outcome is null or v_outcome not in ('LIVE_BIRTH', 'STILLBIRTH') then
      raise exception 'Nouveau-né % : né vivant ou mort-né ?', v_rank using errcode = '22023';
    end if;
    if v_present is not null and v_present not in ('CEPHALIC', 'BREECH', 'TRANSVERSE', 'UNKNOWN') then
      raise exception 'Nouveau-né % : présentation inconnue.', v_rank using errcode = '22023';
    end if;
    if v_weight is null then
      raise exception 'Nouveau-né % : indiquez le poids de naissance.', v_rank using errcode = '22023';
    end if;
    if v_weight not between 300 and 7000 then
      raise exception 'Nouveau-né % : poids entre 300 et 7 000 g.', v_rank using errcode = '22023';
    end if;
    if v_length is not null and v_length not between 20 and 65 then
      raise exception 'Nouveau-né % : taille entre 20 et 65 cm.', v_rank using errcode = '22023';
    end if;
    if v_head is not null and v_head not between 15 and 45 then
      raise exception 'Nouveau-né % : périmètre crânien entre 15 et 45 cm.', v_rank using errcode = '22023';
    end if;
    if v_outcome = 'LIVE_BIRTH' then
      if v_still is not null then
        raise exception 'Nouveau-né % : le type de mort-né ne concerne pas un enfant vivant.', v_rank using errcode = '22023';
      end if;
      -- Né ici : Apgar obligatoire. Né avant l'arrivée : personne ne l'a mesuré.
      if v_here and (v_apgar1 is null or v_apgar5 is null) then
        raise exception 'Nouveau-né % : indiquez l''Apgar à 1 et 5 minutes.', v_rank using errcode = '22023';
      end if;
      if coalesce(v_apgar1, 0) not between 0 and 10 or coalesce(v_apgar5, 0) not between 0 and 10
         or coalesce(v_apgar10, 0) not between 0 and 10 then
        raise exception 'Nouveau-né % : Apgar entre 0 et 10.', v_rank using errcode = '22023';
      end if;
    else
      if num_nonnulls(v_apgar1, v_apgar5, v_apgar10) > 0 then
        raise exception 'Nouveau-né % : pas de score d''Apgar pour un mort-né.', v_rank using errcode = '22023';
      end if;
      if v_still is null or v_still not in ('FRESH', 'MACERATED', 'UNKNOWN') then
        raise exception 'Nouveau-né % : mort-né frais, macéré ou inconnu ?', v_rank using errcode = '22023';
      end if;
    end if;
    v_first := least(coalesce(v_first, v_born), v_born);

    v_patient := null;
    if v_outcome = 'LIVE_BIRTH' then
      -- Dossier patient de l'enfant : nom de la mère, prénom provisoire (l'accueil le corrige).
      insert into public.patients (organization_id, facility_id, last_name, first_name, gender, birth_date,
                                   birth_date_is_estimated, nationality, phone, address)
      values (v_row.organization_id, v_row.facility_id, v_mother.last_name,
              left(case when v_count > 1 then format('Bébé %s de %s', v_rank, v_mother.first_name)
                        else format('Bébé de %s', v_mother.first_name) end, 100),
              v_sex, app.org_date(v_row.organization_id, v_born), false, v_mother.nationality, v_mother.phone,
              v_mother.address)
      returning id into v_patient;
    end if;
    insert into public.newborns (organization_id, facility_id, delivery_id, patient_id, birth_order, born_at, sex,
                                 outcome, stillbirth_type, presentation, birth_weight_g, length_cm,
                                 head_circumference_cm, apgar_1, apgar_5, apgar_10, resuscitation, notes)
    values (v_row.organization_id, v_row.facility_id, v_row.id, v_patient, v_rank, v_born, v_sex, v_outcome, v_still,
            v_present, v_weight, v_length, v_head, v_apgar1, v_apgar5, v_apgar10, v_resus,
            app.json_text(v_child, 'notes', 1000, format('Remarques (nouveau-né %s)', v_rank)))
    returning * into v_newborn;
    v_ids := v_ids || v_newborn.id;
  end loop;

  update public.deliveries
  set status = 'DELIVERED', delivered_at = v_first, place_of_birth = p_place_of_birth,
      gestational_age_weeks = p_gestational_age_weeks, delivery_mode = p_delivery_mode, surgery_id = v_surgery.id,
      blood_loss_ml = p_blood_loss_ml, perineum = p_perineum, oxytocin_given = p_oxytocin_given,
      placenta_complete = p_placenta_complete,
      complications = app.optional_text(p_complications, 2000, 'Complications'),
      delivery_notes = app.optional_text(p_notes, 2000, 'Remarques'),
      -- La salle reste notée ; elle est libre dès la naissance (seules les femmes en travail l'occupent).
      delivered_by = v_by, recorded_at = now()
  where id = v_row.id
  returning * into v_row;
  update public.pregnancies set status = 'DELIVERED' where id = v_row.pregnancy_id;

  perform app.emit_event('delivery.recorded', 'delivery', v_row.id, v_row.facility_id,
                         jsonb_build_object('pregnancy_id', v_row.pregnancy_id, 'newborn_ids', to_jsonb(v_ids)));
  return v_row;
end;
$$;
comment on function public.record_delivery is 'Enregistre la naissance et les nouveau-nés (maternity.record_delivery) ; crée le dossier de chaque enfant né vivant.';

-- -----------------------------------------------------------------------------
-- discharge_delivery : sortie de la mère ; le dossier est clos. Le devenir de chaque enfant né
-- vivant est noté en même temps : p_newborn_outcomes = [{ "newborn_id", "outcome" }] avec
-- WITH_MOTHER (sort avec la mère), TRANSFERRED (néonatologie, autre établissement) ou DECEASED.
-- Décès maternel ou néonatal : la fiche concernée passe à « décédée ».
-- -----------------------------------------------------------------------------
create or replace function public.discharge_delivery(
  p_delivery_id         uuid,
  p_expected_updated_at timestamptz,
  p_destination         text,
  p_newborn_outcomes    jsonb       default '[]',
  p_discharged_at       timestamptz default null,
  p_notes               text        default null
)
returns public.deliveries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row     public.deliveries;
  v_at      timestamptz;
  v_baby    public.newborns;
  v_item    jsonb;
  v_outcome text;
begin
  -- Patiente d'abord (même ordre qu'admit_for_delivery) : sa fiche peut passer à « décédée ».
  perform 1 from public.patients p
  where p.id = (select d.patient_id from public.deliveries d
                where d.id = p_delivery_id and d.organization_id = app.current_organization_id())
  for no key update;
  v_row := app.lock_delivery(p_delivery_id, 'maternity.record_delivery',
                             'Vous n''avez pas le droit d''enregistrer une sortie de maternité.');
  if v_row.status <> 'DELIVERED' then
    raise exception 'La sortie s''enregistre après la naissance, une seule fois.' using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Ce dossier a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  if p_destination is null or p_destination not in ('HOME', 'TRANSFER', 'DECEASED') then
    raise exception 'Indiquez où va la mère : domicile, transfert ou décès.' using errcode = '22023';
  end if;
  v_at := app.past_time(p_discharged_at, interval '30 days', 'Heure de sortie');
  if v_at < v_row.delivered_at then
    raise exception 'La sortie ne peut pas précéder la naissance.' using errcode = '22023';
  end if;
  if coalesce(jsonb_typeof(p_newborn_outcomes), 'null') <> 'array' then
    raise exception 'Devenir des nouveau-nés : liste attendue.' using errcode = '22023';
  end if;
  -- Chaque enfant né vivant reçoit son devenir, exactement une fois.
  for v_baby in select n.* from public.newborns n
                where n.delivery_id = v_row.id and n.outcome = 'LIVE_BIRTH' order by n.birth_order loop
    select e.value into v_item from jsonb_array_elements(p_newborn_outcomes) e
    where jsonb_typeof(e.value) = 'object' and e.value ->> 'newborn_id' = v_baby.id::text;
    v_outcome := app.json_text(v_item, 'outcome', 20, format('Devenir du nouveau-né %s', v_baby.birth_order));
    if v_outcome is null or v_outcome not in ('WITH_MOTHER', 'TRANSFERRED', 'DECEASED') then
      raise exception 'Indiquez le devenir du nouveau-né % (avec sa mère, transféré ou décédé).', v_baby.birth_order
        using errcode = '22023';
    end if;
    if v_outcome = 'WITH_MOTHER' and p_destination = 'DECEASED' then
      raise exception 'Nouveau-né % : il ne peut pas sortir avec sa mère décédée.', v_baby.birth_order using errcode = '22023';
    end if;
    update public.newborns set discharge_outcome = v_outcome, discharge_at = v_at where id = v_baby.id;
    if v_outcome = 'DECEASED' then
      update public.patients set status = 'DECEASED' where id = v_baby.patient_id and status <> 'DECEASED';
    end if;
    v_item := null;
  end loop;
  if jsonb_array_length(p_newborn_outcomes) <> (select count(*) from public.newborns n
                                                where n.delivery_id = v_row.id and n.outcome = 'LIVE_BIRTH') then
    raise exception 'Devenir des nouveau-nés : un enfant inconnu ou en double.' using errcode = '22023';
  end if;
  update public.deliveries
  set status = 'CLOSED', discharged_at = v_at, discharge_destination = p_destination,
      discharge_notes = app.optional_text(p_notes, 1000, 'Remarques de sortie'), discharged_by = auth.uid()
  where id = v_row.id
  returning * into v_row;
  if p_destination = 'DECEASED' then
    update public.patients set status = 'DECEASED' where id = v_row.patient_id and status <> 'DECEASED';
  end if;
  perform app.emit_event('delivery.closed', 'delivery', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.discharge_delivery is 'Sortie de la mère après la naissance, avec le devenir de chaque enfant né vivant (maternity.record_delivery).';

-- -----------------------------------------------------------------------------
-- add_maternity_addendum : avenant daté à une CPN, un accouchement ou un nouveau-né.
-- -----------------------------------------------------------------------------
create or replace function public.add_maternity_addendum(p_document text, p_document_id uuid, p_content text)
returns public.maternity_addenda
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pregnancy_id uuid;
  v_permission   text;
  v_row          public.pregnancies;
  v_content      text;
  v_new          public.maternity_addenda;
begin
  if p_document = 'ANTENATAL_VISIT' then
    select v.pregnancy_id into v_pregnancy_id from public.antenatal_visits v
    where v.id = p_document_id and v.organization_id = app.current_organization_id();
    v_permission := 'maternity.follow_pregnancy';
  elsif p_document = 'DELIVERY' then
    select d.pregnancy_id into v_pregnancy_id from public.deliveries d
    where d.id = p_document_id and d.organization_id = app.current_organization_id() and d.status <> 'IN_LABOR';
    v_permission := 'maternity.record_delivery';
  elsif p_document = 'NEWBORN' then
    select d.pregnancy_id into v_pregnancy_id from public.newborns n join public.deliveries d on d.id = n.delivery_id
    where n.id = p_document_id and n.organization_id = app.current_organization_id();
    v_permission := 'maternity.record_delivery';
  else
    raise exception 'Document inconnu.' using errcode = '22023';
  end if;
  if v_pregnancy_id is null then
    raise exception 'Ce document est introuvable.' using errcode = 'P0002';
  end if;
  v_row := app.lock_pregnancy(v_pregnancy_id, v_permission, 'Vous n''avez pas le droit d''ajouter cet avenant.');
  v_content := app.clean_text(p_content);
  if v_content is null or length(v_content) > 4000 then
    raise exception 'Écrivez l''avenant (4 000 caractères au plus).' using errcode = '22023';
  end if;
  insert into public.maternity_addenda (organization_id, facility_id, pregnancy_id, document, document_id, author_id,
                                        content)
  values (v_row.organization_id, v_row.facility_id, v_row.id, p_document, p_document_id, auth.uid(), v_content)
  returning * into v_new;
  perform app.emit_event('maternity.addendum_added', 'pregnancy', v_row.id, v_row.facility_id,
                         jsonb_build_object('document', p_document, 'document_id', p_document_id));
  return v_new;
end;
$$;
comment on function public.add_maternity_addendum is 'Avenant à une CPN (maternity.follow_pregnancy), à un accouchement ou un nouveau-né (maternity.record_delivery).';

-- -----------------------------------------------------------------------------
-- maternity_staff : sages-femmes et gynécologues d'un établissement (référent, liste).
-- -----------------------------------------------------------------------------
create or replace function public.maternity_staff(p_facility_id uuid)
returns table (user_id uuid, display_name varchar)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('maternity.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès à la maternité de cet établissement.' using errcode = '42501';
  end if;
  return query
  select p.id, p.display_name
  from public.profiles p
  where p.organization_id = app.current_organization_id() and p.status = 'ACTIVE'
    and app.user_has_permission(p.id, 'maternity.follow_pregnancy', p_facility_id)
  order by p.display_name;
end;
$$;
comment on function public.maternity_staff is 'Sages-femmes et gynécologues actifs d''un établissement (maternity.view).';

-- -----------------------------------------------------------------------------
-- caesareans_for_delivery : césariennes de la patiente commencées pendant cette admission, pas encore rattachées.
-- -----------------------------------------------------------------------------
create or replace function public.caesareans_for_delivery(p_delivery_id uuid)
returns table (surgery_id uuid, surgery_number varchar, status varchar, patient_in_room_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.deliveries;
begin
  select d.* into v_row from public.deliveries d
  where d.id = p_delivery_id and d.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('maternity.view', v_row.facility_id) then
    raise exception 'Cet accouchement est introuvable.' using errcode = 'P0002';
  end if;
  return query
  select s.id, s.surgery_number, s.status, s.patient_in_room_at
  from public.surgeries s
  join public.surgical_procedures sp on sp.id = s.procedure_id and sp.is_caesarean
  where s.patient_id = v_row.patient_id and s.facility_id = v_row.facility_id
    and s.status in ('IN_PROGRESS', 'COMPLETED', 'CLOSED') and (s.aborted_reason is null or s.incision_at is not null)
    and s.patient_in_room_at >= v_row.admitted_at - interval '1 day'
    and not exists (select 1 from public.deliveries d where d.surgery_id = s.id and d.id <> v_row.id)
  order by s.patient_in_room_at desc;
end;
$$;
comment on function public.caesareans_for_delivery is 'Césariennes commencées de la patiente, pas encore rattachées à un accouchement (maternity.view).';

-- -----------------------------------------------------------------------------
-- complete_ticket (redéfinie) : au poste de consultation, une CPN notée pendant la venue
-- termine aussi le passage (comme une consultation signée). Le reste est inchangé.
-- -----------------------------------------------------------------------------
create or replace function public.complete_ticket(p_ticket_id uuid)
returns public.queue_tickets
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket  public.queue_tickets;
  v_step    smallint;
  v_next    public.queues;
  v_perm    text;
begin
  -- Même ordre de verrouillage que cancel_encounter (venue, puis ticket) : pas d'interblocage.
  perform 1 from public.encounters e
  where e.id = (select t.encounter_id from public.queue_tickets t
                where t.id = p_ticket_id and t.organization_id = app.current_organization_id())
  for update;
  v_ticket := app.lock_ticket_for_service(p_ticket_id);
  if v_ticket.status <> 'IN_SERVICE' then
    raise exception 'Ce patient n''est pas en cours de prise en charge.' using errcode = '22023';
  end if;
  select q.serve_permission into v_perm from public.queues q where q.id = v_ticket.queue_id;
  -- Décision du 13/12/2026 : le patient paie tout à la caisse avant de voir le médecin.
  if v_perm = 'payment.create' then
    -- Verrou partagé : une annulation de facture simultanée attend la fin du passage.
    perform 1 from public.invoices i
    where i.encounter_id = v_ticket.encounter_id and i.status = 'PAID'
    limit 1
    for share;
    if not found then
      raise exception 'Ce patient n''a pas encore payé : utilisez « Facturer ».' using errcode = '22023';
    end if;
    if exists (select 1 from public.invoices i
               where i.encounter_id = v_ticket.encounter_id and i.status = 'ISSUED') then
      raise exception 'Ce patient a encore une facture à payer (dispense en attente ou reste à payer).'
        using errcode = '22023';
    end if;
  end if;
  -- Au poste du médecin, le passage se termine par la signature de la consultation, ou par
  -- une consultation prénatale (CPN) notée pendant la venue.
  if v_perm = 'consultation.create' then
    if not exists (select 1 from public.consultations c
                   where c.encounter_id = v_ticket.encounter_id and c.status = 'SIGNED')
       and not exists (select 1 from public.antenatal_visits v where v.encounter_id = v_ticket.encounter_id) then
      raise exception 'La consultation n''est pas encore signée : utilisez « Consulter ».' using errcode = '22023';
    end if;
    -- Une CPN ne termine pas le passage par-dessus le brouillon d'un médecin.
    if exists (select 1 from public.consultations c
               where c.encounter_id = v_ticket.encounter_id and c.status = 'DRAFT') then
      raise exception 'Une consultation est en cours de rédaction pour cette venue : signez-la d''abord.'
        using errcode = '22023';
    end if;
  end if;

  update public.queue_tickets
  set status = 'COMPLETED', completed_at = now(), completed_by = auth.uid()
  where id = v_ticket.id
  returning * into v_ticket;

  select q.step_order into v_step from public.queues q where q.id = v_ticket.queue_id;
  select q.* into v_next from public.queues q
  where q.facility_id = v_ticket.facility_id and q.is_active and q.step_order > v_step
  order by q.step_order limit 1;

  if v_next.id is not null then
    insert into public.queue_tickets (organization_id, facility_id, encounter_id, patient_id, queue_id,
                                      priority, previous_ticket_id)
    values (v_ticket.organization_id, v_ticket.facility_id, v_ticket.encounter_id, v_ticket.patient_id,
            v_next.id, v_ticket.priority, v_ticket.id);
  else
    update public.encounters set status = 'COMPLETED', closed_at = now()
    where id = v_ticket.encounter_id and status = 'OPEN';
    perform app.emit_event('encounter.completed', 'encounter', v_ticket.encounter_id, v_ticket.facility_id);
  end if;
  return v_ticket;
end;
$$;

-- -----------------------------------------------------------------------------
-- Droits d'exécution
-- -----------------------------------------------------------------------------
revoke all on function
  public.register_pregnancy(uuid, uuid, date, date, integer, integer, text, text, text, uuid, integer, integer),
  public.update_pregnancy(uuid, timestamptz, date, date, integer, integer, text, text, text, uuid, integer, integer),
  public.record_pregnancy_screening(uuid, timestamptz, text, date, text, date, text, date),
  public.close_pregnancy(uuid, text, text, text),
  public.record_antenatal_visit(uuid, timestamptz, numeric, integer, integer, integer, integer, text, boolean, boolean,
                                text, date, uuid, text, text),
  public.admit_for_delivery(uuid, uuid, uuid, timestamptz, timestamptz, text, date, date, integer, integer, integer),
  public.update_labor(uuid, timestamptz, uuid, timestamptz, text),
  public.cancel_delivery_admission(uuid, text, text),
  public.record_delivery(uuid, timestamptz, text, jsonb, integer, text, uuid, integer, text, boolean, boolean, text,
                         text, uuid),
  public.discharge_delivery(uuid, timestamptz, text, jsonb, timestamptz, text),
  public.add_maternity_addendum(text, uuid, text),
  public.maternity_staff(uuid),
  public.caesareans_for_delivery(uuid)
  from public, anon;
grant execute on function
  public.register_pregnancy(uuid, uuid, date, date, integer, integer, text, text, text, uuid, integer, integer),
  public.update_pregnancy(uuid, timestamptz, date, date, integer, integer, text, text, text, uuid, integer, integer),
  public.record_pregnancy_screening(uuid, timestamptz, text, date, text, date, text, date),
  public.close_pregnancy(uuid, text, text, text),
  public.record_antenatal_visit(uuid, timestamptz, numeric, integer, integer, integer, integer, text, boolean, boolean,
                                text, date, uuid, text, text),
  public.admit_for_delivery(uuid, uuid, uuid, timestamptz, timestamptz, text, date, date, integer, integer, integer),
  public.update_labor(uuid, timestamptz, uuid, timestamptz, text),
  public.cancel_delivery_admission(uuid, text, text),
  public.record_delivery(uuid, timestamptz, text, jsonb, integer, text, uuid, integer, text, boolean, boolean, text,
                         text, uuid),
  public.discharge_delivery(uuid, timestamptz, text, jsonb, timestamptz, text),
  public.add_maternity_addendum(text, uuid, text),
  public.maternity_staff(uuid),
  public.caesareans_for_delivery(uuid)
  to authenticated, service_role;
