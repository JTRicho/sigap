-- =============================================================================
-- SIGAP — Organisation, établissements, départements, services, profils
-- Source : dictionnaire des données v1.1 (§7 à §10, §13.1, §6.1).
-- Les droits d'écriture arrivent avec les rôles et permissions (migration suivante) :
-- ici, seule la lecture est ouverte aux utilisateurs connectés de la même organisation.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- organizations : entité juridique principale (§7.1)
-- -----------------------------------------------------------------------------
create table public.organizations (
  id                  uuid primary key default gen_random_uuid(),
  code                varchar(30)  not null unique,
  name                varchar(200) not null,
  legal_name          varchar(250),
  tax_id              varchar(100),               -- IFU au Bénin
  registration_number varchar(100),               -- RCCM
  address             text,
  phone               varchar(30),
  email               varchar(150),
  website             varchar(200),
  currency_code       varchar(3)   not null default 'XOF',
  timezone            varchar(100) not null default 'Africa/Porto-Novo',
  country_code        varchar(2)   not null default 'BJ',
  logo_path           text,
  status              varchar(30)  not null default 'ACTIVE'
                        check (status in ('ACTIVE', 'SUSPENDED', 'CLOSED')),
  created_at          timestamptz  not null default now(),
  created_by          uuid         default auth.uid(),
  updated_at          timestamptz  not null default now(),
  updated_by          uuid,
  constraint organizations_currency_code_format check (currency_code ~ '^[A-Z]{3}$'),
  constraint organizations_country_code_format check (country_code ~ '^[A-Z]{2}$')
);
comment on table public.organizations is 'Entité juridique ou organisationnelle principale (dictionnaire v1.1 §7.1).';

-- -----------------------------------------------------------------------------
-- facilities : établissement ou site hospitalier (§8)
-- -----------------------------------------------------------------------------
create table public.facilities (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  code            varchar(30)  not null,
  name            varchar(200) not null,
  facility_type   varchar(30)  not null default 'CLINIC'
                    check (facility_type in ('HOSPITAL', 'CLINIC', 'HEALTH_CENTER', 'MATERNITY', 'LABORATORY', 'OTHER')),
  address         text,
  phone           varchar(30),
  email           varchar(150),
  status          varchar(30)  not null default 'ACTIVE'
                    check (status in ('ACTIVE', 'SUSPENDED', 'CLOSED')),
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  unique (organization_id, code),
  unique (id, organization_id)   -- cible des clés étrangères composites (même organisation)
);
comment on table public.facilities is 'Établissement ou site hospitalier (dictionnaire v1.1 §8).';
create index facilities_organization_id_idx on public.facilities (organization_id);

-- -----------------------------------------------------------------------------
-- departments (§9)
-- -----------------------------------------------------------------------------
create table public.departments (
  id          uuid primary key default gen_random_uuid(),
  facility_id uuid         not null references public.facilities (id),
  code        varchar(30)  not null,
  name        varchar(200) not null,
  description text,
  is_active   boolean      not null default true,
  created_at  timestamptz  not null default now(),
  created_by  uuid         default auth.uid(),
  updated_at  timestamptz  not null default now(),
  updated_by  uuid,
  unique (facility_id, code)
);
comment on table public.departments is 'Départements d''un établissement (dictionnaire v1.1 §9).';
create index departments_facility_id_idx on public.departments (facility_id);

-- -----------------------------------------------------------------------------
-- services : services fonctionnels ou médicaux (§10)
-- -----------------------------------------------------------------------------
create table public.services (
  id            uuid primary key default gen_random_uuid(),
  facility_id   uuid         not null references public.facilities (id),
  department_id uuid         references public.departments (id),
  code          varchar(30)  not null,
  name          varchar(200) not null,
  service_type  varchar(30)  not null
                  check (service_type in ('MEDICAL', 'SURGICAL', 'DIAGNOSTIC', 'PHARMACY',
                                          'ADMINISTRATIVE', 'FINANCIAL', 'LOGISTICS', 'OTHER')),
  description   text,
  is_active     boolean      not null default true,
  created_at    timestamptz  not null default now(),
  created_by    uuid         default auth.uid(),
  updated_at    timestamptz  not null default now(),
  updated_by    uuid,
  unique (facility_id, code)
);
comment on table public.services is 'Services fonctionnels ou médicaux (dictionnaire v1.1 §10).';
create index services_facility_id_idx on public.services (facility_id);
create index services_department_id_idx on public.services (department_id);

-- Un service et son département appartiennent au même établissement.
create or replace function app.check_service_department_facility()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.department_id is not null and not exists (
    select 1 from public.departments d
    where d.id = new.department_id and d.facility_id = new.facility_id
  ) then
    raise exception 'Le département % n''appartient pas à l''établissement %', new.department_id, new.facility_id
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger check_department_facility
  before insert or update of department_id, facility_id on public.services
  for each row execute function app.check_service_department_facility();

-- -----------------------------------------------------------------------------
-- profiles : compte applicatif lié à Supabase Auth (§13.1, table « users »)
-- Le mot de passe reste dans auth.users, jamais ici.
-- -----------------------------------------------------------------------------
create table public.profiles (
  id                  uuid primary key references auth.users (id) on delete restrict,
  organization_id     uuid         not null references public.organizations (id),
  default_facility_id uuid         references public.facilities (id),
  username            extensions.citext not null unique,
  display_name        varchar(200) not null,
  phone               varchar(30),
  status              varchar(30)  not null default 'ACTIVE'
                        check (status in ('ACTIVE', 'SUSPENDED', 'DISABLED')),
  last_login_at       timestamptz,
  created_at          timestamptz  not null default now(),
  created_by          uuid         default auth.uid(),
  updated_at          timestamptz  not null default now(),
  updated_by          uuid,
  -- L'établissement par défaut appartient à l'organisation du profil.
  constraint profiles_default_facility_same_org
    foreign key (default_facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.profiles is 'Compte applicatif lié à auth.users (dictionnaire v1.1 §13.1).';
comment on column public.profiles.default_facility_id is 'Établissement ouvert par défaut à la connexion.';
create index profiles_organization_id_idx on public.profiles (organization_id);

-- -----------------------------------------------------------------------------
-- Fuseau horaire valide (sinon la numérotation des documents échouerait plus tard)
-- -----------------------------------------------------------------------------
create or replace function app.check_organization_timezone()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'Fuseau horaire inconnu : %', new.timezone using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger check_timezone
  before insert or update of timezone on public.organizations
  for each row execute function app.check_organization_timezone();

-- -----------------------------------------------------------------------------
-- created_by : toujours l'utilisateur connecté (impossible à falsifier via l'API).
-- Sans utilisateur connecté (migration, seed, service), la valeur fournie est gardée.
-- -----------------------------------------------------------------------------
create or replace function app.set_created_by()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    new := jsonb_populate_record(new, jsonb_build_object('created_by', auth.uid()));
  end if;
  return new;
end;
$$;

create trigger set_created_by before insert on public.organizations
  for each row execute function app.set_created_by();
create trigger set_created_by before insert on public.facilities
  for each row execute function app.set_created_by();
create trigger set_created_by before insert on public.departments
  for each row execute function app.set_created_by();
create trigger set_created_by before insert on public.services
  for each row execute function app.set_created_by();
create trigger set_created_by before insert on public.profiles
  for each row execute function app.set_created_by();

-- -----------------------------------------------------------------------------
-- updated_at / updated_by automatiques
-- -----------------------------------------------------------------------------
create trigger set_updated_at before update on public.organizations
  for each row execute function app.set_updated_at();
create trigger set_updated_at before update on public.facilities
  for each row execute function app.set_updated_at();
create trigger set_updated_at before update on public.departments
  for each row execute function app.set_updated_at();
create trigger set_updated_at before update on public.services
  for each row execute function app.set_updated_at();
create trigger set_updated_at before update on public.profiles
  for each row execute function app.set_updated_at();

-- -----------------------------------------------------------------------------
-- Fonction d'accès : organisation de l'utilisateur connecté.
-- SECURITY DEFINER pour lire profiles sans repasser par sa propre RLS.
-- -----------------------------------------------------------------------------
create or replace function app.current_organization_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.organization_id
  from public.profiles p
  join public.organizations o on o.id = p.organization_id and o.status = 'ACTIVE'
  where p.id = auth.uid()
    and p.status = 'ACTIVE'
$$;
comment on function app.current_organization_id() is 'Organisation (active) du profil actif connecté, ou NULL.';

revoke all on function app.current_organization_id() from public;
grant execute on function app.current_organization_id() to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- RLS : lecture limitée à l'organisation de l'utilisateur.
-- Aucune politique d'écriture pour l'instant : seules les migrations,
-- le seed et service_role écrivent dans ces tables.
-- -----------------------------------------------------------------------------
alter table public.organizations enable row level security;
alter table public.facilities    enable row level security;
alter table public.departments   enable row level security;
alter table public.services      enable row level security;
alter table public.profiles      enable row level security;

create policy organizations_select_own on public.organizations
  for select to authenticated
  using (id = (select app.current_organization_id()));

create policy facilities_select_same_org on public.facilities
  for select to authenticated
  using (organization_id = (select app.current_organization_id()));

create policy departments_select_same_org on public.departments
  for select to authenticated
  using (exists (
    select 1 from public.facilities f
    where f.id = departments.facility_id
      and f.organization_id = (select app.current_organization_id())
  ));

create policy services_select_same_org on public.services
  for select to authenticated
  using (exists (
    select 1 from public.facilities f
    where f.id = services.facility_id
      and f.organization_id = (select app.current_organization_id())
  ));

create policy profiles_select_same_org on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or organization_id = (select app.current_organization_id()));

-- L'API anonyme n'a accès à rien.
revoke all on public.organizations, public.facilities, public.departments,
              public.services, public.profiles from anon;
