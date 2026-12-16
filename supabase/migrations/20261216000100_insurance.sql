-- =============================================================================
-- Assurances (1re tranche : la base) — note de conception « Patients assurés et tarifs »
--   * assureurs (liste déroulante) et leurs taux habituels par catégorie d'actes ;
--   * patient « assuré » ou « non assuré » ; cartes d'assurance du patient (une seule active,
--     une nouvelle carte REMPLACE l'ancienne sans l'effacer) et leurs taux de prise en charge ;
--   * catalogue des prix : l'ancien prix devient le TARIF NON ASSURÉ, ajout du TARIF ASSURÉ ;
--   * droits : billing.manage_prices (prix) et insurance.manage (assureurs) pour le directeur,
--     le directeur financier, le médecin-chef et le comptable, affectés à toute l'organisation ;
--     les cartes se saisissent avec patient.update (agent d'accueil) ;
--   * historique des prix et des assureurs lisible par ceux qui les gèrent (journal d'audit).
-- Le calcul des parts patient / assureur à la caisse vient dans la tranche suivante.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Droits
-- -----------------------------------------------------------------------------
insert into public.permissions (code, module, action, description) values
  ('insurance.manage', 'insurance', 'manage', 'Gérer la liste des assureurs et leurs taux habituels');

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('DIRECTEUR',           'insurance.manage'),
  ('DIRECTEUR_FINANCIER', 'insurance.manage'),
  ('MEDECIN_CHEF',        'insurance.manage'),
  ('COMPTABLE',           'insurance.manage'),
  ('DIRECTEUR',           'billing.manage_prices'),
  ('MEDECIN_CHEF',        'billing.manage_prices'),
  ('COMPTABLE',           'billing.manage_prices')
) as v (role_code, permission_code)
join public.roles r on r.code = v.role_code
join public.permissions p on p.code = v.permission_code;

-- -----------------------------------------------------------------------------
-- Catalogue des prix : tarif assuré à côté du tarif non assuré (unit_price)
-- -----------------------------------------------------------------------------
alter table public.service_catalog add column insured_price integer;
update public.service_catalog set insured_price = unit_price;
alter table public.service_catalog
  alter column insured_price set not null,
  add constraint service_catalog_insured_price_range check (insured_price between 0 and 100000000);
comment on column public.service_catalog.unit_price is 'Tarif NON ASSURÉ (patient sans carte d''assurance valide), en FCFA.';
comment on column public.service_catalog.insured_price is 'Tarif ASSURÉ (patient avec une carte d''assurance valide le jour de la facture), en FCFA.';

-- Un acte créé sans tarif assuré prend le tarif non assuré (anciens écrans, données de démonstration).
create or replace function app.default_insured_price()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.insured_price is null then
    new.insured_price := new.unit_price;
  end if;
  return new;
end;
$$;
create trigger default_insured_price before insert on public.service_catalog
  for each row execute function app.default_insured_price();

-- Catégories d'actes (les mêmes que le catalogue) : une seule liste pour tous les contrôles.
create or replace function app.service_categories()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['CONSULTATION', 'NURSING', 'PROCEDURE', 'SURGERY', 'MATERNITY',
               'LABORATORY', 'IMAGING', 'HOSPITALIZATION', 'OTHER']
$$;

-- -----------------------------------------------------------------------------
-- Assureurs
-- -----------------------------------------------------------------------------
create table public.insurers (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid         not null references public.organizations (id),
  code                varchar(20)  not null check (code ~ '^[A-Z][A-Z0-9_-]*$'),
  name                varchar(150) not null check (btrim(name) <> ''),
  correspondent_name  varchar(150),
  correspondent_phone varchar(30),
  correspondent_email varchar(150),
  address             text,
  phone               varchar(30),
  email               varchar(150),
  is_active           boolean      not null default true,
  created_at          timestamptz  not null default now(),
  created_by          uuid         default auth.uid(),
  updated_at          timestamptz  not null default now(),
  updated_by          uuid,
  constraint insurers_code_unique unique (organization_id, code),
  constraint insurers_same_org unique (id, organization_id)
);
comment on table public.insurers is 'Compagnies d''assurance (source de la liste déroulante). On les désactive, on ne les supprime pas.';
comment on column public.insurers.correspondent_name is 'Médecin correspondant (médecin-conseil) de l''assureur.';

-- Taux habituels de l'assureur par catégorie d'actes : préremplissent les taux d'une nouvelle carte.
create table public.insurer_default_rates (
  organization_id uuid         not null,
  insurer_id      uuid         not null,
  category        varchar(20)  not null check (category = any (app.service_categories())),
  coverage_rate   numeric(5,2) not null check (coverage_rate between 0 and 100),
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint insurer_default_rates_pkey primary key (insurer_id, category),
  constraint insurer_default_rates_insurer_same_org
    foreign key (insurer_id, organization_id) references public.insurers (id, organization_id)
);
comment on table public.insurer_default_rates is 'Taux de prise en charge habituels d''un assureur (%), par catégorie d''actes. Catégorie absente = 0 %.';

-- -----------------------------------------------------------------------------
-- Patients : assuré ou non assuré
-- -----------------------------------------------------------------------------
alter table public.patients
  add column insurance_type varchar(20) not null default 'UNINSURED'
    check (insurance_type in ('INSURED', 'UNINSURED'));
comment on column public.patients.insurance_type is
  'INSURED (assuré) ou UNINSURED (non assuré). Choisi par l''accueil ; une carte expirée ne le change pas, elle est signalée.';

-- -----------------------------------------------------------------------------
-- Cartes d'assurance du patient
-- -----------------------------------------------------------------------------
create table public.patient_insurances (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  patient_id      uuid         not null,
  insurer_id      uuid         not null,
  card_number     varchar(50)  not null check (btrim(card_number) <> ''),
  policy_number   varchar(50),
  subscriber_name varchar(150),
  valid_from      date         not null,
  valid_to        date         not null,
  status          varchar(20)  not null default 'ACTIVE' check (status in ('ACTIVE', 'REPLACED', 'CANCELLED')),
  replaced_at     timestamptz,
  replaced_by     uuid         references public.profiles (id),
  replaces_id     uuid,
  cancelled_at    timestamptz,
  cancelled_by    uuid         references public.profiles (id),
  cancel_reason   varchar(200),
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint patient_insurances_same_org unique (id, organization_id),
  constraint patient_insurances_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint patient_insurances_insurer_same_org
    foreign key (insurer_id, organization_id) references public.insurers (id, organization_id),
  constraint patient_insurances_replaces_same_org
    foreign key (replaces_id, organization_id) references public.patient_insurances (id, organization_id),
  constraint patient_insurances_dates check (valid_to >= valid_from),
  constraint patient_insurances_replaced_coherent
    check ((status = 'REPLACED') = (replaced_at is not null)),
  constraint patient_insurances_cancel_coherent
    check ((status = 'CANCELLED') = (cancelled_at is not null)
           and (status <> 'CANCELLED' or (cancelled_by is not null and cancel_reason is not null)))
);
comment on table public.patient_insurances is
  'Cartes d''assurance d''un patient. Une seule ACTIVE ; une nouvelle carte remplace l''ancienne (REPLACED), qui reste pour l''historique.';
comment on column public.patient_insurances.replaces_id is 'Carte que celle-ci a remplacée (reste appliquée jusqu''à la date d''effet de la nouvelle).';
comment on column public.patient_insurances.subscriber_name is 'Entité souscriptrice (employeur, association…) qui a souscrit la police.';
create unique index patient_insurances_one_active on public.patient_insurances (patient_id) where status = 'ACTIVE';
-- Une même carte ne peut pas être active sur deux dossiers (doublon de patient probable) ;
-- comparaison sans espaces, tirets ni points (« ASD 123 » = « ASD-123 »).
create unique index patient_insurances_card_active
  on public.patient_insurances (insurer_id, regexp_replace(upper(card_number), '[^A-Z0-9]', '', 'g'))
  where status = 'ACTIVE';
create index patient_insurances_replaces_idx on public.patient_insurances (replaces_id);
create index patient_insurances_insurer_idx on public.patient_insurances (insurer_id);

-- Taux de prise en charge propres à la carte, par catégorie d'actes.
create table public.patient_insurance_rates (
  organization_id      uuid         not null,
  patient_insurance_id uuid         not null,
  category             varchar(20)  not null check (category = any (app.service_categories())),
  coverage_rate        numeric(5,2) not null check (coverage_rate between 0 and 100),
  created_at           timestamptz  not null default now(),
  created_by           uuid         default auth.uid(),
  updated_at           timestamptz  not null default now(),
  updated_by           uuid,
  constraint patient_insurance_rates_pkey primary key (patient_insurance_id, category),
  constraint patient_insurance_rates_card_same_org
    foreign key (patient_insurance_id, organization_id) references public.patient_insurances (id, organization_id)
);
comment on table public.patient_insurance_rates is 'Taux de prise en charge (%) d''une carte, par catégorie d''actes. Catégorie absente = 0 %.';

-- -----------------------------------------------------------------------------
-- Triggers communs : created_by, updated_at, audit
-- -----------------------------------------------------------------------------
do $$
declare
  t record;
begin
  for t in select * from (values
    ('insurers', 'insurance'), ('insurer_default_rates', 'insurance'),
    ('patient_insurances', 'patient'), ('patient_insurance_rates', 'patient')
  ) as v (tbl, module) loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t.tbl);
    execute format('create trigger set_updated_at before update on public.%I
                      for each row execute function app.set_updated_at()', t.tbl);
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(%L)', t.tbl, t.module);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- RLS : assureurs lisibles par toute l'organisation (liste déroulante) ;
-- cartes lisibles avec patient.view (comme le dossier) ; aucune écriture directe.
-- -----------------------------------------------------------------------------
alter table public.insurers enable row level security;
alter table public.insurer_default_rates enable row level security;
alter table public.patient_insurances enable row level security;
alter table public.patient_insurance_rates enable row level security;

create policy insurers_select on public.insurers
  for select to authenticated
  using (organization_id = (select app.current_organization_id()));
create policy insurer_default_rates_select on public.insurer_default_rates
  for select to authenticated
  using (organization_id = (select app.current_organization_id()));
create policy patient_insurances_select on public.patient_insurances
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (select app.has_permission('patient.view')));
create policy patient_insurance_rates_select on public.patient_insurance_rates
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (select app.has_permission('patient.view')));

revoke all on public.insurers, public.insurer_default_rates, public.patient_insurances,
              public.patient_insurance_rates from anon;
revoke insert, update, delete, truncate, references, trigger on public.insurers, public.insurer_default_rates,
       public.patient_insurances, public.patient_insurance_rates from authenticated;
grant select on public.insurers, public.insurer_default_rates, public.patient_insurances,
                public.patient_insurance_rates to authenticated;

-- -----------------------------------------------------------------------------
-- Contrôles communs
-- -----------------------------------------------------------------------------
-- Taux envoyés par l'écran : objet {"CONSULTATION": 80, "LABORATORY": 70, …}.
-- Refuse une catégorie inconnue ou un taux hors 0..100 ; renvoie l'objet nettoyé (taux non nuls).
create or replace function app.clean_coverage_rates(p_rates jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_key   text;
  v_value jsonb;
  v_rate  numeric;
  v_out   jsonb := '{}'::jsonb;
begin
  if p_rates is null or jsonb_typeof(p_rates) = 'null' then
    return '{}'::jsonb;
  end if;
  if jsonb_typeof(p_rates) <> 'object' then
    raise exception 'Taux de prise en charge invalides.' using errcode = '22023';
  end if;
  for v_key, v_value in select * from jsonb_each(p_rates) loop
    if not (v_key = any (app.service_categories())) then
      raise exception 'Catégorie d''actes inconnue : %.', v_key using errcode = '22023';
    end if;
    if jsonb_typeof(v_value) <> 'number' then
      raise exception 'Taux invalide pour %.', v_key using errcode = '22023';
    end if;
    v_rate := (v_value #>> '{}')::numeric;
    if v_rate not between 0 and 100 or v_rate <> round(v_rate, 2) then
      raise exception 'Le taux de % doit être compris entre 0 et 100 %% (2 décimales au plus).', v_key
        using errcode = '22023';
    end if;
    if v_rate > 0 then
      v_out := v_out || jsonb_build_object(v_key, v_rate);
    end if;
  end loop;
  return v_out;
end;
$$;

create or replace function app.check_optional_email(p_email text, p_label text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_email is not null and (length(p_email) > 150 or p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'Courriel invalide (%).', p_label using errcode = '22023';
  end if;
end;
$$;

create or replace function app.check_optional_phone(p_phone text, p_label text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_phone is not null and (length(p_phone) > 30 or p_phone !~ '^\+?[0-9 ().-]{6,30}$') then
    raise exception 'Téléphone invalide (%).', p_label using errcode = '22023';
  end if;
end;
$$;

-- Remplace les taux d'une carte par ceux donnés (les catégories absentes sont supprimées).
-- Écrit seulement ce qui change, pour un journal d'audit lisible.
create or replace function app.replace_patient_insurance_rates(p_insurance public.patient_insurances, p_rates jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.patient_insurance_rates r
  where r.patient_insurance_id = p_insurance.id and not (p_rates ? r.category);
  insert into public.patient_insurance_rates (organization_id, patient_insurance_id, category, coverage_rate)
  select p_insurance.organization_id, p_insurance.id, e.key, (e.value #>> '{}')::numeric
  from jsonb_each(p_rates) e
  on conflict (patient_insurance_id, category) do update
    set coverage_rate = excluded.coverage_rate
    where public.patient_insurance_rates.coverage_rate is distinct from excluded.coverage_rate;
end;
$$;

-- Taux habituels d'un assureur sous forme d'objet jsonb.
create or replace function app.insurer_rates_json(p_insurer_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(r.category, r.coverage_rate), '{}'::jsonb)
  from public.insurer_default_rates r
  where r.insurer_id = p_insurer_id and r.coverage_rate > 0
$$;

-- Contrôle des champs d'une carte (communs à l'ajout et à la correction).
create or replace function app.validate_insurance_card(
  p_card_number     text,
  p_policy_number   text,
  p_subscriber_name text,
  p_valid_from      date,
  p_valid_to        date
)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if app.clean_text(p_card_number) is null or length(app.clean_text(p_card_number)) > 50 then
    raise exception 'Indiquez le numéro de la carte (50 caractères au plus).' using errcode = '22023';
  end if;
  if length(app.clean_text(p_policy_number)) > 50 then
    raise exception 'Numéro de police trop long (50 caractères au plus).' using errcode = '22023';
  end if;
  if length(app.clean_text(p_subscriber_name)) > 150 then
    raise exception 'Entité souscriptrice trop longue (150 caractères au plus).' using errcode = '22023';
  end if;
  if p_valid_from is null or p_valid_to is null then
    raise exception 'Indiquez la date d''effet et la date de fin de validité de la carte.' using errcode = '22023';
  end if;
  if p_valid_to < p_valid_from then
    raise exception 'La date de fin de validité est avant la date d''effet.' using errcode = '22023';
  end if;
  if p_valid_from < date '2000-01-01' or p_valid_to > date '2100-12-31' then
    raise exception 'Dates de validité invalides.' using errcode = '22023';
  end if;
  if p_valid_to > p_valid_from + interval '5 years' then
    raise exception 'Une carte valable plus de 5 ans est sans doute une erreur de saisie : vérifiez les dates.'
      using errcode = '22023';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- save_insurer : ajoute (p_id vide) ou modifie un assureur et ses taux habituels
-- (insurance.manage, affectation sur toute l'organisation). Refus 40001 si modifié entre-temps.
-- p_default_rates : {"CONSULTATION": 80, …} ; catégorie absente = 0 %.
-- -----------------------------------------------------------------------------
create or replace function public.save_insurer(
  p_id                  uuid,
  p_code                text,
  p_name                text,
  p_correspondent_name  text        default null,
  p_correspondent_phone text        default null,
  p_correspondent_email text        default null,
  p_address             text        default null,
  p_phone               text        default null,
  p_email               text        default null,
  p_is_active           boolean     default true,
  p_default_rates       jsonb       default null,
  p_expected_updated_at timestamptz default null
)
returns public.insurers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.current_organization_id();
  v_insurer public.insurers;
  v_code    text := upper(app.clean_text(p_code));
  v_name    text := app.clean_text(p_name);
  v_rates   jsonb;
begin
  if v_org is null or not app.has_org_permission('insurance.manage') then
    raise exception 'Vous n''avez pas le droit de gérer les assureurs.' using errcode = '42501';
  end if;
  if v_code is null or v_code !~ '^[A-Z][A-Z0-9_-]*$' or length(v_code) > 20 then
    raise exception 'Code ou sigle invalide (lettres majuscules, chiffres, tiret, 20 caractères au plus).'
      using errcode = '22023';
  end if;
  if v_name is null or length(v_name) > 150 then
    raise exception 'Indiquez le nom complet de l''assureur (150 caractères au plus).' using errcode = '22023';
  end if;
  if length(app.clean_text(p_correspondent_name)) > 150 then
    raise exception 'Nom du médecin correspondant trop long (150 caractères au plus).' using errcode = '22023';
  end if;
  perform app.check_optional_phone(app.clean_text(p_correspondent_phone), 'médecin correspondant');
  perform app.check_optional_email(lower(app.clean_text(p_correspondent_email)), 'médecin correspondant');
  perform app.check_optional_phone(app.clean_text(p_phone), 'assureur');
  perform app.check_optional_email(lower(app.clean_text(p_email)), 'assureur');
  v_rates := app.clean_coverage_rates(p_default_rates);
  if exists (select 1 from public.insurers i
             where i.organization_id = v_org and i.code = v_code and i.id is distinct from p_id) then
    raise exception 'Le code % est déjà utilisé.', v_code using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.insurers (organization_id, code, name, correspondent_name, correspondent_phone,
                                 correspondent_email, address, phone, email, is_active)
    values (v_org, v_code, v_name, app.clean_text(p_correspondent_name), app.clean_text(p_correspondent_phone),
            lower(app.clean_text(p_correspondent_email)), app.clean_text(p_address), app.clean_text(p_phone),
            lower(app.clean_text(p_email)), coalesce(p_is_active, true))
    returning * into v_insurer;
  else
    select i.* into v_insurer from public.insurers i
    where i.id = p_id and i.organization_id = v_org
    for update;
    if not found then
      raise exception 'Cet assureur est introuvable.' using errcode = 'P0002';
    end if;
    if p_expected_updated_at is null or v_insurer.updated_at <> p_expected_updated_at then
      raise exception 'Cet assureur a été modifié entre-temps. Rechargez-le avant de le modifier.' using errcode = '40001';
    end if;
    update public.insurers
    set code = v_code, name = v_name, correspondent_name = app.clean_text(p_correspondent_name),
        correspondent_phone = app.clean_text(p_correspondent_phone),
        correspondent_email = lower(app.clean_text(p_correspondent_email)), address = app.clean_text(p_address),
        phone = app.clean_text(p_phone), email = lower(app.clean_text(p_email)),
        is_active = coalesce(p_is_active, true)
    where id = p_id
    returning * into v_insurer;
  end if;

  delete from public.insurer_default_rates r
  where r.insurer_id = v_insurer.id and not (v_rates ? r.category);
  insert into public.insurer_default_rates (organization_id, insurer_id, category, coverage_rate)
  select v_org, v_insurer.id, e.key, (e.value #>> '{}')::numeric
  from jsonb_each(v_rates) e
  on conflict (insurer_id, category) do update
    set coverage_rate = excluded.coverage_rate
    where public.insurer_default_rates.coverage_rate is distinct from excluded.coverage_rate;

  perform app.emit_event('insurer.saved', 'insurer', v_insurer.id, null, '{}'::jsonb, v_org);
  return v_insurer;
exception when unique_violation then
  raise exception 'Le code % est déjà utilisé.', v_code using errcode = '22023';
end;
$$;
comment on function public.save_insurer is
  'Ajoute ou modifie un assureur et ses taux habituels (insurance.manage, toute l''organisation). Refus 40001 si modifié entre-temps.';

-- -----------------------------------------------------------------------------
-- add_patient_insurance : saisit la carte d'un patient (patient.update).
-- S'il a déjà une carte active, elle est REMPLACÉE : l'écran envoie son identifiant
-- (p_replaces_id) pour ne pas remplacer une carte qu'il n'a pas vue (sinon 40001).
-- Renouvellement saisi en avance : l'ancienne carte reste appliquée jusqu'à la date d'effet
-- de la nouvelle (voir app.applicable_patient_insurance).
-- p_rates vide (null) = taux habituels de l'assureur. Au moins un taux doit être > 0.
-- Une carte déjà expirée est refusée. Le patient devient « assuré ».
-- -----------------------------------------------------------------------------
create or replace function public.add_patient_insurance(
  p_patient_id      uuid,
  p_insurer_id      uuid,
  p_card_number     text,
  p_valid_from      date,
  p_valid_to        date,
  p_policy_number   text  default null,
  p_subscriber_name text  default null,
  p_rates           jsonb default null,
  p_replaces_id     uuid  default null
)
returns public.patient_insurances
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org       uuid := app.current_organization_id();
  v_patient   public.patients;
  v_insurer   public.insurers;
  v_current   public.patient_insurances;
  v_insurance public.patient_insurances;
  v_rates     jsonb;
begin
  select p.* into v_patient from public.patients p
  where p.id = p_patient_id and p.organization_id = v_org
  for update;
  if not found or not app.has_permission('patient.update', v_patient.facility_id) then
    raise exception 'Vous n''avez pas le droit de modifier ce patient.' using errcode = '42501';
  end if;
  if v_patient.status = 'DECEASED' then
    raise exception 'Ce patient est décédé : on ne lui ajoute pas de carte.' using errcode = '22023';
  end if;

  -- Verrou partagé : une désactivation simultanée de l'assureur attend la fin de cet ajout.
  select i.* into v_insurer from public.insurers i
  where i.id = p_insurer_id and i.organization_id = v_org
  for share;
  if not found or not v_insurer.is_active then
    raise exception 'Choisissez un assureur actif de la liste.' using errcode = '22023';
  end if;
  perform app.validate_insurance_card(p_card_number, p_policy_number, p_subscriber_name, p_valid_from, p_valid_to);
  if p_valid_to < app.org_today(v_org) then
    raise exception 'Cette carte est déjà expirée : elle ne peut pas être appliquée.' using errcode = '22023';
  end if;
  v_rates := case when p_rates is null then app.insurer_rates_json(v_insurer.id)
                  else app.clean_coverage_rates(p_rates) end;
  if v_rates = '{}'::jsonb then
    raise exception 'Indiquez au moins un taux de prise en charge supérieur à 0 %%.' using errcode = '22023';
  end if;

  select pi.* into v_current from public.patient_insurances pi
  where pi.patient_id = p_patient_id and pi.status = 'ACTIVE';
  if found and p_replaces_id is distinct from v_current.id then
    raise exception 'La carte de ce patient a changé entre-temps. Rechargez la fiche avant d''enregistrer.'
      using errcode = '40001';
  elsif not found and p_replaces_id is not null then
    raise exception 'La carte à remplacer n''est plus active. Rechargez la fiche avant d''enregistrer.'
      using errcode = '40001';
  end if;
  if v_current.id is not null then
    update public.patient_insurances
    set status = 'REPLACED', replaced_at = now(), replaced_by = auth.uid()
    where id = v_current.id;
  end if;

  insert into public.patient_insurances (organization_id, patient_id, insurer_id, card_number, policy_number,
                                         subscriber_name, valid_from, valid_to, replaces_id)
  values (v_org, p_patient_id, v_insurer.id, upper(app.clean_text(p_card_number)),
          app.clean_text(p_policy_number), app.clean_text(p_subscriber_name), p_valid_from, p_valid_to,
          v_current.id)
  returning * into v_insurance;
  perform app.replace_patient_insurance_rates(v_insurance, v_rates);

  if v_patient.insurance_type <> 'INSURED' then
    update public.patients set insurance_type = 'INSURED' where id = p_patient_id;
  end if;

  perform app.emit_event('patient.insurance_added', 'patient', p_patient_id, v_patient.facility_id,
                         jsonb_build_object('patient_insurance_id', v_insurance.id));
  return v_insurance;
exception when unique_violation then
  raise exception 'Cette carte est déjà active sur le dossier d''un autre patient (doublon ?).' using errcode = '22023';
end;
$$;
comment on function public.add_patient_insurance is
  'Saisit la carte d''assurance d''un patient (patient.update) ; remplace la carte active (p_replaces_id). Le patient devient assuré.';

-- -----------------------------------------------------------------------------
-- update_patient_insurance : corrige une faute de frappe sur la carte ACTIVE (numéros,
-- souscripteur, dates, taux). Changer d'assureur = nouvelle carte (add_patient_insurance).
-- p_rates vide (null) = taux inchangés.
-- -----------------------------------------------------------------------------
create or replace function public.update_patient_insurance(
  p_insurance_id        uuid,
  p_expected_updated_at timestamptz,
  p_card_number         text,
  p_valid_from          date,
  p_valid_to            date,
  p_policy_number       text  default null,
  p_subscriber_name     text  default null,
  p_rates               jsonb default null
)
returns public.patient_insurances
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org       uuid := app.current_organization_id();
  v_insurance public.patient_insurances;
  v_patient   public.patients;
  v_rates     jsonb;
begin
  select pi.* into v_insurance from public.patient_insurances pi
  where pi.id = p_insurance_id and pi.organization_id = v_org;
  if found then
    select p.* into v_patient from public.patients p where p.id = v_insurance.patient_id for update;
    select pi.* into v_insurance from public.patient_insurances pi where pi.id = p_insurance_id for update;
  end if;
  if v_insurance.id is null or not app.has_permission('patient.update', v_patient.facility_id) then
    raise exception 'Vous n''avez pas le droit de modifier cette carte.' using errcode = '42501';
  end if;
  if v_patient.status = 'DECEASED' then
    raise exception 'Ce patient est décédé : sa carte ne se modifie plus.' using errcode = '22023';
  end if;
  if v_insurance.status <> 'ACTIVE' then
    raise exception 'Seule la carte active se corrige.' using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_insurance.updated_at <> p_expected_updated_at then
    raise exception 'Cette carte a été modifiée entre-temps. Rechargez la fiche avant d''enregistrer.'
      using errcode = '40001';
  end if;
  perform app.validate_insurance_card(p_card_number, p_policy_number, p_subscriber_name, p_valid_from, p_valid_to);
  if p_rates is not null then
    v_rates := app.clean_coverage_rates(p_rates);
    if v_rates = '{}'::jsonb then
      raise exception 'Indiquez au moins un taux de prise en charge supérieur à 0 %%.' using errcode = '22023';
    end if;
  end if;

  update public.patient_insurances
  set card_number = upper(app.clean_text(p_card_number)),
      policy_number = app.clean_text(p_policy_number), subscriber_name = app.clean_text(p_subscriber_name),
      valid_from = p_valid_from, valid_to = p_valid_to
  where id = p_insurance_id
  returning * into v_insurance;
  if v_rates is not null then
    perform app.replace_patient_insurance_rates(v_insurance, v_rates);
  end if;

  perform app.emit_event('patient.insurance_updated', 'patient', v_patient.id, v_patient.facility_id,
                         jsonb_build_object('patient_insurance_id', v_insurance.id));
  return v_insurance;
exception when unique_violation then
  raise exception 'Cette carte est déjà active sur le dossier d''un autre patient (doublon ?).' using errcode = '22023';
end;
$$;
comment on function public.update_patient_insurance is
  'Corrige la carte active d''un patient (numéros, souscripteur, dates, taux ; patient.update). Refus 40001 si modifiée entre-temps.';

-- -----------------------------------------------------------------------------
-- cancel_patient_insurance : annule la carte active saisie par erreur (motif obligatoire).
-- Si elle remplaçait une carte, celle-ci redevient la carte active.
-- -----------------------------------------------------------------------------
create or replace function public.cancel_patient_insurance(
  p_insurance_id        uuid,
  p_expected_updated_at timestamptz,
  p_reason              text
)
returns public.patient_insurances
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org       uuid := app.current_organization_id();
  v_insurance public.patient_insurances;
  v_patient   public.patients;
  v_reason    text := app.clean_text(p_reason);
begin
  select pi.* into v_insurance from public.patient_insurances pi
  where pi.id = p_insurance_id and pi.organization_id = v_org;
  if found then
    select p.* into v_patient from public.patients p where p.id = v_insurance.patient_id for update;
    select pi.* into v_insurance from public.patient_insurances pi where pi.id = p_insurance_id for update;
  end if;
  if v_insurance.id is null or not app.has_permission('patient.update', v_patient.facility_id) then
    raise exception 'Vous n''avez pas le droit de modifier cette carte.' using errcode = '42501';
  end if;
  if v_insurance.status <> 'ACTIVE' then
    raise exception 'Seule la carte active s''annule.' using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_insurance.updated_at <> p_expected_updated_at then
    raise exception 'Cette carte a été modifiée entre-temps. Rechargez la fiche avant d''enregistrer.'
      using errcode = '40001';
  end if;
  if v_reason is null or length(v_reason) > 200 then
    raise exception 'Indiquez le motif de l''annulation (200 caractères au plus).' using errcode = '22023';
  end if;

  update public.patient_insurances
  set status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
  where id = p_insurance_id
  returning * into v_insurance;
  if v_insurance.replaces_id is not null then
    update public.patient_insurances
    set status = 'ACTIVE', replaced_at = null, replaced_by = null
    where id = v_insurance.replaces_id and status = 'REPLACED';
  end if;

  perform app.emit_event('patient.insurance_cancelled', 'patient', v_patient.id, v_patient.facility_id,
                         jsonb_build_object('patient_insurance_id', v_insurance.id));
  return v_insurance;
exception when unique_violation then
  raise exception 'L''ancienne carte ne peut pas redevenir active : elle est déjà active sur un autre dossier.'
    using errcode = '22023';
end;
$$;
comment on function public.cancel_patient_insurance is
  'Annule la carte active saisie par erreur (patient.update, motif obligatoire, 40001) ; la carte qu''elle remplaçait redevient active.';

-- -----------------------------------------------------------------------------
-- set_patient_insurance_type : marque le patient assuré ou non assuré (patient.update).
-- « Non assuré » ne supprime pas la carte : elle n'est simplement plus appliquée.
-- -----------------------------------------------------------------------------
create or replace function public.set_patient_insurance_type(
  p_patient_id          uuid,
  p_expected_updated_at timestamptz,
  p_insurance_type      text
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
  select p.* into v_patient from public.patients p
  where p.id = p_patient_id and p.organization_id = v_org
  for update;
  if not found or not app.has_permission('patient.update', v_patient.facility_id) then
    raise exception 'Vous n''avez pas le droit de modifier ce patient.' using errcode = '42501';
  end if;
  if p_insurance_type is null or p_insurance_type not in ('INSURED', 'UNINSURED') then
    raise exception 'Type de patient invalide (assuré ou non assuré).' using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_patient.updated_at <> p_expected_updated_at then
    raise exception 'Cette fiche a été modifiée par quelqu''un d''autre entre-temps. Rechargez-la avant de l''enregistrer.'
      using errcode = '40001';
  end if;
  if v_patient.insurance_type is distinct from p_insurance_type then
    update public.patients set insurance_type = p_insurance_type where id = p_patient_id
    returning * into v_patient;
    perform app.emit_event('patient.updated', 'patient', v_patient.id, v_patient.facility_id);
  end if;
  return v_patient;
end;
$$;
comment on function public.set_patient_insurance_type is 'Marque un patient assuré ou non assuré (patient.update). Refus 40001 si fiche modifiée entre-temps.';

-- -----------------------------------------------------------------------------
-- Carte applicable à une date (NULL = tarif non assuré) : patient « assuré », assureur actif,
-- date dans la validité de la carte, et
--   * la carte ACTIVE ;
--   * sinon la carte qu'elle a REMPLACÉE, tant que la nouvelle n'est pas encore en vigueur
--     (renouvellement saisi en avance).
-- -----------------------------------------------------------------------------
create or replace function app.applicable_patient_insurance(p_patient_id uuid, p_on date)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.id
  from public.patient_insurances a
  join public.patients p on p.id = a.patient_id and p.insurance_type = 'INSURED'
  cross join lateral (
    select a.id, a.insurer_id, 1 as rank where p_on between a.valid_from and a.valid_to
    union all
    select o.id, o.insurer_id, 2 from public.patient_insurances o
    where o.id = a.replaces_id and o.status = 'REPLACED'
      and p_on < a.valid_from and p_on between o.valid_from and o.valid_to
  ) c
  join public.insurers i on i.id = c.insurer_id and i.is_active
  where a.patient_id = p_patient_id and a.status = 'ACTIVE'
  order by c.rank
  limit 1
$$;

-- -----------------------------------------------------------------------------
-- patient_insurance_status : état de l'assurance d'un patient pour les bandeaux de l'accueil.
--   UNINSURED        : patient non assuré ;
--   NO_CARD          : marqué assuré mais sans carte active ;
--   INSURER_INACTIVE : l'assureur de la carte est désactivé (tarif non assuré) ;
--   NOT_YET          : la carte n'est pas encore en vigueur (et aucune ancienne carte ne couvre aujourd'hui) ;
--   VALID            : carte valide ; EXPIRING : valide mais expire dans 15 jours ou moins ;
--   EXPIRED          : carte expirée.
-- Les colonnes décrivent la carte appliquée aujourd'hui (l'ancienne pendant un renouvellement
-- saisi en avance), sinon la carte active ; next_valid_from = début de la carte suivante.
-- SECURITY INVOKER : la RLS s'applique (patient.view).
-- -----------------------------------------------------------------------------
create or replace function public.patient_insurance_status(p_patient_id uuid)
returns table (
  insurance_type       text,
  state                text,
  patient_insurance_id uuid,
  insurer_id           uuid,
  insurer_code         text,
  insurer_name         text,
  card_number          text,
  valid_from           date,
  valid_to             date,
  days_left            integer,
  next_valid_from      date
)
language sql
stable
set search_path = ''
as $$
  select p.insurance_type::text,
         case
           when p.insurance_type = 'UNINSURED' then 'UNINSURED'
           when a.id is null then 'NO_CARD'
           when not i.is_active then 'INSURER_INACTIVE'
           when t.today < c.valid_from then 'NOT_YET'
           when t.today > c.valid_to then 'EXPIRED'
           when c.valid_to - t.today <= 15 then 'EXPIRING'
           else 'VALID'
         end,
         c.id, i.id, i.code::text, i.name::text, c.card_number::text, c.valid_from, c.valid_to,
         case when c.id is not null then c.valid_to - t.today end,
         case when c.id is distinct from a.id then a.valid_from end
  from public.patients p
  cross join lateral (select app.org_today(p.organization_id) as today) t
  left join public.patient_insurances a on a.patient_id = p.id and a.status = 'ACTIVE'
  left join lateral (
    select o.* from public.patient_insurances o
    where o.id = a.replaces_id and o.status = 'REPLACED'
      and t.today < a.valid_from and t.today between o.valid_from and o.valid_to
  ) prev on true
  left join lateral (select coalesce(prev.id, a.id) as id) pick on true
  left join public.patient_insurances c on c.id = pick.id
  left join public.insurers i on i.id = c.insurer_id
  where p.id = p_patient_id
$$;
comment on function public.patient_insurance_status is
  'État de l''assurance d''un patient (UNINSURED, NO_CARD, INSURER_INACTIVE, NOT_YET, VALID, EXPIRING ≤ 15 j, EXPIRED) pour les bandeaux.';

-- -----------------------------------------------------------------------------
-- Historique (journal d'audit) des prix d'un acte et d'un assureur, pour ceux qui les gèrent
-- (ou l'auditeur) : date, heure, auteur, valeurs avant / après.
-- -----------------------------------------------------------------------------
create or replace function public.catalog_item_history(p_service_id uuid)
returns table (
  occurred_at    timestamptz,
  action         text,
  user_name      text,
  changed_fields text[],
  old_values     jsonb,
  new_values     jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
begin
  if v_org is null or not (app.has_org_permission('billing.manage_prices') or app.has_org_permission('audit.view')) then
    raise exception 'Vous n''avez pas le droit de voir l''historique des prix.' using errcode = '42501';
  end if;
  return query
  select a.occurred_at, a.action::text, coalesce(pr.display_name::text, 'Système'), a.changed_fields,
         a.old_values, a.new_values
  from public.audit_logs a
  left join public.profiles pr on pr.id = a.user_id
  where a.organization_id = v_org and a.table_name = 'service_catalog' and a.record_id = p_service_id::text
  order by a.occurred_at desc, a.id desc;
end;
$$;
comment on function public.catalog_item_history is 'Historique des modifications d''un acte du catalogue (billing.manage_prices ou audit.view).';

create or replace function public.insurer_history(p_insurer_id uuid)
returns table (
  occurred_at    timestamptz,
  table_name     text,
  action         text,
  user_name      text,
  changed_fields text[],
  old_values     jsonb,
  new_values     jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
begin
  if v_org is null or not (app.has_org_permission('insurance.manage') or app.has_org_permission('audit.view')) then
    raise exception 'Vous n''avez pas le droit de voir l''historique des assureurs.' using errcode = '42501';
  end if;
  return query
  select a.occurred_at, a.table_name::text, a.action::text, coalesce(pr.display_name::text, 'Système'),
         a.changed_fields, a.old_values, a.new_values
  from public.audit_logs a
  left join public.profiles pr on pr.id = a.user_id
  where a.organization_id = v_org
    and ((a.table_name = 'insurers' and a.record_id = p_insurer_id::text)
         or (a.table_name = 'insurer_default_rates'
             and app.jsonb_uuid(coalesce(a.new_values, a.old_values), 'insurer_id') = p_insurer_id))
  order by a.occurred_at desc, a.id desc;
end;
$$;
comment on function public.insurer_history is 'Historique des modifications d''un assureur et de ses taux (insurance.manage ou audit.view).';

-- -----------------------------------------------------------------------------
-- save_catalog_item : reçoit en plus le tarif assuré (p_insured_price).
-- Vide : tarif assuré inchangé (modification) ou égal au tarif non assuré (ajout).
-- -----------------------------------------------------------------------------
drop function public.save_catalog_item(uuid, text, text, text, integer, numeric, boolean, timestamptz);
create or replace function public.save_catalog_item(
  p_id                  uuid,
  p_code                text,
  p_name                text,
  p_category            text,
  p_unit_price          integer,
  p_tax_rate            numeric     default 0,
  p_is_active           boolean     default true,
  p_expected_updated_at timestamptz default null,
  p_insured_price       integer     default null
)
returns public.service_catalog
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.current_organization_id();
  v_item public.service_catalog;
  v_code text := upper(app.clean_text(p_code));
  v_name text := app.clean_text(p_name);
begin
  -- Le catalogue est commun à toute l'organisation : droit donné sur toute l'organisation.
  if v_org is null or not app.has_org_permission('billing.manage_prices') then
    raise exception 'Vous n''avez pas le droit de modifier le catalogue des prix.' using errcode = '42501';
  end if;
  if v_code is null or v_code !~ '^[A-Z][A-Z0-9_-]*$' or length(v_code) > 30 then
    raise exception 'Code invalide (lettres majuscules, chiffres, tiret, 30 caractères au plus).' using errcode = '22023';
  end if;
  if v_name is null or length(v_name) > 150 then
    raise exception 'Indiquez le libellé de l''acte (150 caractères au plus).' using errcode = '22023';
  end if;
  if p_category is null or not (p_category = any (app.service_categories())) then
    raise exception 'Catégorie invalide.' using errcode = '22023';
  end if;
  if p_unit_price is null or p_unit_price not between 0 and 100000000 then
    raise exception 'Tarif non assuré invalide (0 à 100 000 000 FCFA).' using errcode = '22023';
  end if;
  if p_insured_price is not null and p_insured_price not between 0 and 100000000 then
    raise exception 'Tarif assuré invalide (0 à 100 000 000 FCFA).' using errcode = '22023';
  end if;
  if p_tax_rate is null or p_tax_rate not between 0 and 100 then
    raise exception 'Taux de taxe invalide (0 à 100 %%).' using errcode = '22023';
  end if;
  if exists (select 1 from public.service_catalog c
             where c.organization_id = v_org and c.code = v_code and c.id is distinct from p_id) then
    raise exception 'Le code % est déjà utilisé.', v_code using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.service_catalog (organization_id, code, name, category, unit_price, insured_price, tax_rate,
                                        is_active)
    values (v_org, v_code, v_name, p_category, p_unit_price, coalesce(p_insured_price, p_unit_price), p_tax_rate,
            coalesce(p_is_active, true))
    returning * into v_item;
  else
    select c.* into v_item from public.service_catalog c
    where c.id = p_id and c.organization_id = v_org
    for update;
    if not found then
      raise exception 'Cet acte est introuvable.' using errcode = 'P0002';
    end if;
    if p_expected_updated_at is null or v_item.updated_at <> p_expected_updated_at then
      raise exception 'Cet acte a été modifié entre-temps. Rechargez-le avant de le modifier.' using errcode = '40001';
    end if;
    update public.service_catalog
    set code = v_code, name = v_name, category = p_category, unit_price = p_unit_price,
        insured_price = coalesce(p_insured_price, v_item.insured_price), tax_rate = p_tax_rate,
        is_active = coalesce(p_is_active, true)
    where id = p_id
    returning * into v_item;
  end if;

  perform app.emit_event('catalog.saved', 'service_catalog', v_item.id, null, '{}'::jsonb, v_org);
  return v_item;
exception when unique_violation then
  raise exception 'Le code % est déjà utilisé.', v_code using errcode = '22023';
end;
$$;
comment on function public.save_catalog_item is
  'Ajoute ou modifie un acte du catalogue : tarif non assuré (p_unit_price) et tarif assuré (billing.manage_prices). Refus 40001 si modifié entre-temps.';

-- -----------------------------------------------------------------------------
-- Droits d'exécution
-- -----------------------------------------------------------------------------
revoke all on function
  app.default_insured_price(),
  app.service_categories(),
  app.clean_coverage_rates(jsonb),
  app.check_optional_email(text, text),
  app.check_optional_phone(text, text),
  app.replace_patient_insurance_rates(public.patient_insurances, jsonb),
  app.insurer_rates_json(uuid),
  app.validate_insurance_card(text, text, text, date, date),
  app.applicable_patient_insurance(uuid, date),
  public.save_insurer(uuid, text, text, text, text, text, text, text, text, boolean, jsonb, timestamptz),
  public.add_patient_insurance(uuid, uuid, text, date, date, text, text, jsonb, uuid),
  public.update_patient_insurance(uuid, timestamptz, text, date, date, text, text, jsonb),
  public.cancel_patient_insurance(uuid, timestamptz, text),
  public.set_patient_insurance_type(uuid, timestamptz, text),
  public.patient_insurance_status(uuid),
  public.catalog_item_history(uuid),
  public.insurer_history(uuid),
  public.save_catalog_item(uuid, text, text, text, integer, numeric, boolean, timestamptz, integer)
  from public, anon;
-- Les contrôles de table (catégories) doivent rester exécutables par les rôles qui écrivent.
grant execute on function app.service_categories() to authenticated, service_role;
grant execute on function
  public.save_insurer(uuid, text, text, text, text, text, text, text, text, boolean, jsonb, timestamptz),
  public.add_patient_insurance(uuid, uuid, text, date, date, text, text, jsonb, uuid),
  public.update_patient_insurance(uuid, timestamptz, text, date, date, text, text, jsonb),
  public.cancel_patient_insurance(uuid, timestamptz, text),
  public.set_patient_insurance_type(uuid, timestamptz, text),
  public.patient_insurance_status(uuid),
  public.catalog_item_history(uuid),
  public.insurer_history(uuid),
  public.save_catalog_item(uuid, text, text, text, integer, numeric, boolean, timestamptz, integer)
  to authenticated;
