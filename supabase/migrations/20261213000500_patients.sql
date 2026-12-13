-- =============================================================================
-- Domaine Patient (dictionnaire v1.1 §19 et §20) : fiche patient et personnes à prévenir.
-- Écriture uniquement par les fonctions métier create_patient / update_patient ;
-- lecture par la RLS (permission patient.view, portée organisation).
-- =============================================================================

create extension if not exists unaccent with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- Texte normalisé pour la recherche : minuscules, sans accents, espaces simplifiés.
-- Déclarée IMMUTABLE pour servir dans une colonne générée (le dictionnaire unaccent est fixe).
create or replace function app.normalize_text(p_text text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select btrim(regexp_replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(p_text, ''))),
                              '\s+', ' ', 'g'))
$$;
comment on function app.normalize_text(text) is 'Minuscules, sans accents, espaces simplifiés (recherche). '
  'Si le dictionnaire unaccent change, recalculer patients.search_text (UPDATE … SET last_name = last_name).';

-- Chiffres seuls d'un téléphone, sans l'indicatif du Bénin (229) : « +229 01 97 00 11 22 » → « 0197001122 ».
create or replace function app.phone_digits(p_phone text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select nullif(regexp_replace(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), '^(00)?229(?=[0-9]{8,})', ''), '')
$$;
revoke all on function app.phone_digits(text) from public;
grant execute on function app.phone_digits(text) to authenticated, service_role;
revoke all on function app.normalize_text(text) from public;
grant execute on function app.normalize_text(text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- patients
-- -----------------------------------------------------------------------------
create table public.patients (
  id                      uuid primary key default gen_random_uuid(),
  organization_id         uuid         not null references public.organizations (id),
  facility_id             uuid         not null,
  patient_number          varchar(30)  not null,
  last_name               varchar(100) not null check (btrim(last_name) <> ''),
  first_name              varchar(100) not null check (btrim(first_name) <> ''),
  middle_name             varchar(100),
  gender                  varchar(20)  not null check (gender in ('M', 'F', 'U')),
  birth_date              date         not null check (birth_date >= date '1900-01-01'),
  birth_date_is_estimated boolean      not null default false,
  birth_place             varchar(150),
  nationality             varchar(100),
  marital_status          varchar(30)
                            check (marital_status in ('SINGLE', 'MARRIED', 'COHABITING', 'DIVORCED', 'WIDOWED')),
  occupation              varchar(150),
  phone                   varchar(30),
  email                   varchar(150),
  address                 text,
  blood_group             varchar(10)
                            check (blood_group in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
  photo_path              text,
  status                  varchar(30)  not null default 'ACTIVE'
                            check (status in ('ACTIVE', 'INACTIVE', 'DECEASED')),
  search_text             text generated always as (
                            app.normalize_text(last_name || ' ' || first_name || ' ' || coalesce(middle_name, '')
                                               || ' ' || patient_number || ' ' || coalesce(phone, '')
                                               || ' ' || coalesce(app.phone_digits(phone), ''))
                          ) stored,
  created_at              timestamptz  not null default now(),
  created_by              uuid         default auth.uid(),
  updated_at              timestamptz  not null default now(),
  updated_by              uuid,
  constraint patients_number_unique unique (organization_id, patient_number),
  constraint patients_id_org_unique unique (id, organization_id),
  -- L'établissement d'enregistrement appartient à l'organisation du patient.
  constraint patients_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.patients is 'Fiche patient (dictionnaire v1.1 §19.1). Écriture via create_patient / update_patient.';
comment on column public.patients.facility_id is 'Établissement où le patient a été enregistré pour la première fois.';
comment on column public.patients.gender is 'M (masculin), F (féminin), U (indéterminé, ex. nouveau-né).';
comment on column public.patients.birth_date_is_estimated is 'Vrai si la date de naissance est estimée (âge déclaré).';
comment on column public.patients.search_text is 'Nom, prénoms, numéro et téléphone normalisés, pour la recherche.';

create index patients_facility_id_idx on public.patients (facility_id);
create index patients_org_name_idx on public.patients (organization_id, last_name, first_name);
create index patients_org_created_idx on public.patients (organization_id, created_at desc);
create index patients_search_trgm_idx on public.patients using gin (search_text extensions.gin_trgm_ops);
-- Doublons : nom normalisé et 8 derniers chiffres du téléphone.
create index patients_name_trgm_idx on public.patients
  using gin (app.normalize_text(last_name || ' ' || first_name) extensions.gin_trgm_ops);
create index patients_phone_tail_idx on public.patients (organization_id, right(app.phone_digits(phone), 8));

create trigger set_created_by before insert on public.patients
  for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.patients
  for each row execute function app.set_updated_at();
create trigger assign_number before insert on public.patients
  for each row execute function app.assign_document_number('PATIENT', 'patient_number');
create trigger audit after insert or update or delete on public.patients
  for each row execute function app.audit_row('patient');

-- -----------------------------------------------------------------------------
-- patient_contacts : personnes à prévenir
-- -----------------------------------------------------------------------------
create table public.patient_contacts (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid         not null references public.organizations (id),
  patient_id           uuid         not null,
  name                 varchar(200) not null check (btrim(name) <> ''),
  relationship         varchar(50),
  phone                varchar(30),
  email                varchar(150),
  address              text,
  is_emergency_contact boolean      not null default true,
  is_primary           boolean      not null default false,
  status               varchar(30)  not null default 'ACTIVE' check (status in ('ACTIVE', 'INACTIVE')),
  created_at           timestamptz  not null default now(),
  created_by           uuid         default auth.uid(),
  updated_at           timestamptz  not null default now(),
  updated_by           uuid,
  -- Le contact appartient à la même organisation que son patient.
  constraint patient_contacts_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id)
);
comment on table public.patient_contacts is 'Personnes à prévenir d''un patient (dictionnaire v1.1 §20).';
create index patient_contacts_patient_id_idx on public.patient_contacts (patient_id);
-- Un seul contact principal actif par patient.
create unique index patient_contacts_one_primary_idx on public.patient_contacts (patient_id)
  where is_primary and status = 'ACTIVE';

create trigger set_created_by before insert on public.patient_contacts
  for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.patient_contacts
  for each row execute function app.set_updated_at();
create trigger audit after insert or update or delete on public.patient_contacts
  for each row execute function app.audit_row('patient');

-- -----------------------------------------------------------------------------
-- RLS : lecture dans toute l'organisation pour qui a patient.view ;
-- aucune écriture directe (fonctions métier uniquement).
-- -----------------------------------------------------------------------------
alter table public.patients enable row level security;
alter table public.patient_contacts enable row level security;

create policy patients_select on public.patients
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (select app.has_permission('patient.view')));
create policy patient_contacts_select on public.patient_contacts
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (select app.has_permission('patient.view')));

revoke all on public.patients, public.patient_contacts from anon;
revoke insert, update, delete on public.patients, public.patient_contacts from authenticated;
grant select on public.patients, public.patient_contacts to authenticated;

-- -----------------------------------------------------------------------------
-- Contrôles communs aux fonctions métier
-- -----------------------------------------------------------------------------
create or replace function app.validate_patient_fields(
  p_last_name text, p_first_name text, p_gender text, p_birth_date date, p_phone text, p_email text,
  p_middle_name text, p_birth_place text, p_nationality text, p_marital_status text, p_occupation text,
  p_blood_group text, p_contact_name text, p_contact_relationship text, p_contact_phone text
)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_today date := (now() at time zone coalesce(
                    (select o.timezone from public.organizations o where o.id = app.current_organization_id()),
                    'Africa/Porto-Novo'))::date;
begin
  if btrim(coalesce(p_last_name, '')) = '' or btrim(coalesce(p_first_name, '')) = '' then
    raise exception 'Le nom et le prénom sont obligatoires.' using errcode = '22023';
  end if;
  if length(btrim(p_last_name)) > 100 or length(btrim(p_first_name)) > 100 or length(btrim(coalesce(p_middle_name, ''))) > 100 then
    raise exception 'Le nom et les prénoms ne doivent pas dépasser 100 caractères.' using errcode = '22023';
  end if;
  if p_gender is null or p_gender not in ('M', 'F', 'U') then
    raise exception 'Le sexe est obligatoire (M, F ou U).' using errcode = '22023';
  end if;
  if p_birth_date is null then
    raise exception 'La date de naissance est obligatoire (estimée si inconnue).' using errcode = '22023';
  end if;
  if p_birth_date > v_today then
    raise exception 'La date de naissance ne peut pas être dans le futur.' using errcode = '22023';
  end if;
  if p_birth_date < date '1900-01-01' then
    raise exception 'La date de naissance est trop ancienne.' using errcode = '22023';
  end if;
  if app.clean_text(p_phone) is not null and (btrim(p_phone) !~ '^\+?[0-9][0-9 ().-]*$'
                                               or length(app.phone_digits(p_phone)) not between 8 and 15) then
    raise exception 'Le numéro de téléphone n''est pas valide (8 à 15 chiffres).' using errcode = '22023';
  end if;
  if app.clean_text(p_contact_phone) is not null and (btrim(p_contact_phone) !~ '^\+?[0-9][0-9 ().-]*$'
                                                       or length(app.phone_digits(p_contact_phone)) not between 8 and 15) then
    raise exception 'Le numéro de la personne à prévenir n''est pas valide (8 à 15 chiffres).' using errcode = '22023';
  end if;
  if app.clean_text(p_email) is not null and (btrim(p_email) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(btrim(p_email)) > 150) then
    raise exception 'L''adresse e-mail n''est pas valide.' using errcode = '22023';
  end if;
  if app.clean_text(p_marital_status) is not null
     and upper(btrim(p_marital_status)) not in ('SINGLE', 'MARRIED', 'COHABITING', 'DIVORCED', 'WIDOWED') then
    raise exception 'Situation matrimoniale inconnue.' using errcode = '22023';
  end if;
  if app.clean_text(p_blood_group) is not null
     and upper(btrim(p_blood_group)) not in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-') then
    raise exception 'Groupe sanguin inconnu.' using errcode = '22023';
  end if;
  if length(coalesce(p_birth_place, '')) > 150 or length(coalesce(p_nationality, '')) > 100
     or length(coalesce(p_occupation, '')) > 150 or length(coalesce(p_contact_name, '')) > 200
     or length(coalesce(p_contact_relationship, '')) > 50 then
    raise exception 'Un des champs est trop long.' using errcode = '22023';
  end if;
  if app.clean_text(p_contact_name) is null
     and (app.clean_text(p_contact_relationship) is not null or app.clean_text(p_contact_phone) is not null) then
    raise exception 'Indiquez le nom de la personne à prévenir.' using errcode = '22023';
  end if;
end;
$$;
revoke all on function app.validate_patient_fields(text, text, text, date, text, text, text, text, text, text, text, text, text, text, text) from public;

-- Texte vide → NULL, espaces retirés.
create or replace function app.clean_text(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$ select nullif(btrim(p_text), '') $$;
revoke all on function app.clean_text(text) from public;
grant execute on function app.clean_text(text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- create_patient : enregistre un patient (et sa personne à prévenir, si fournie).
-- Le nom est mis en majuscules, les prénoms avec une majuscule initiale.
-- -----------------------------------------------------------------------------
create or replace function public.create_patient(
  p_facility_id             uuid,
  p_last_name               text,
  p_first_name              text,
  p_gender                  text,
  p_birth_date              date,
  p_birth_date_is_estimated boolean default false,
  p_middle_name             text default null,
  p_phone                   text default null,
  p_email                   text default null,
  p_address                 text default null,
  p_birth_place             text default null,
  p_nationality             text default null,
  p_marital_status          text default null,
  p_occupation              text default null,
  p_blood_group             text default null,
  p_contact_name            text default null,
  p_contact_relationship    text default null,
  p_contact_phone           text default null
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
    address, blood_group
  ) values (
    v_org, p_facility_id, upper(btrim(p_last_name)), initcap(btrim(p_first_name)),
    initcap(app.clean_text(p_middle_name)), p_gender, p_birth_date, coalesce(p_birth_date_is_estimated, false),
    app.clean_text(p_birth_place), app.clean_text(p_nationality), upper(app.clean_text(p_marital_status)),
    app.clean_text(p_occupation), app.clean_text(p_phone), lower(app.clean_text(p_email)),
    app.clean_text(p_address), upper(app.clean_text(p_blood_group))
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
$$;
comment on function public.create_patient is 'Enregistre un patient (numéro attribué automatiquement). Permission patient.create.';

-- -----------------------------------------------------------------------------
-- update_patient : REMPLACE toutes les informations modifiables de la fiche
-- (l'écran envoie toujours la fiche complète ; un champ absent est vidé).
-- p_expected_updated_at : date de dernière modification lue par l'écran. Si quelqu'un
-- a modifié la fiche entre-temps, on refuse plutôt que d'écraser son travail.
-- Personne à prévenir : nom fourni → contact principal créé ou mis à jour ;
-- nom vide → le contact principal est désactivé.
-- -----------------------------------------------------------------------------
create or replace function public.update_patient(
  p_patient_id              uuid,
  p_expected_updated_at     timestamptz,
  p_last_name               text,
  p_first_name              text,
  p_gender                  text,
  p_birth_date              date,
  p_birth_date_is_estimated boolean default false,
  p_middle_name             text default null,
  p_phone                   text default null,
  p_email                   text default null,
  p_address                 text default null,
  p_birth_place             text default null,
  p_nationality             text default null,
  p_marital_status          text default null,
  p_occupation              text default null,
  p_blood_group             text default null,
  p_contact_name            text default null,
  p_contact_relationship    text default null,
  p_contact_phone           text default null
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
    blood_group = upper(app.clean_text(p_blood_group))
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
$$;
comment on function public.update_patient is 'Modifie la fiche d''un patient. Permission patient.update sur son établissement.';

-- -----------------------------------------------------------------------------
-- search_patients : recherche sans accents, par mots (nom, prénoms, numéro, téléphone).
-- SECURITY INVOKER : la RLS s'applique, on ne voit que ce qu'on a le droit de voir.
-- -----------------------------------------------------------------------------
create or replace function public.search_patients(p_query text, p_limit integer default 20)
returns setof public.patients
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_text  text := app.normalize_text(p_query);
  v_where text := '';
  v_word  text;
begin
  if length(v_text) < 2 then
    return;
  end if;
  -- Une condition LIKE par mot (au plus 5), pour que l'index trigram serve.
  -- Les caractères spéciaux de LIKE sont neutralisés, et chaque motif est cité (%L).
  foreach v_word in array (array_remove(string_to_array(v_text, ' '), ''))[1:5] loop
    v_where := v_where || format(' and p.search_text like %L',
                                 '%' || replace(replace(replace(v_word, '\', '\\'), '%', '\%'), '_', '\_') || '%');
  end loop;
  return query execute
    'select p.* from public.patients p where true' || v_where
    || ' order by extensions.similarity(p.search_text, $1) desc, p.last_name, p.first_name limit $2'
    using v_text, least(greatest(coalesce(p_limit, 20), 1), 50);
end;
$$;
comment on function public.search_patients is 'Recherche de patients (sans accents, par mots). Soumise à la RLS.';

-- -----------------------------------------------------------------------------
-- find_patient_duplicates : patients qui ressemblent à une saisie (avant création).
-- Même téléphone, ou nom très proche avec une date de naissance proche.
-- -----------------------------------------------------------------------------
create or replace function public.find_patient_duplicates(
  p_last_name  text,
  p_first_name text,
  p_birth_date date default null,
  p_phone      text default null
)
returns setof public.patients
language sql
stable
security invoker
set search_path = ''
as $$
  with input as (
    select app.normalize_text(coalesce(p_last_name, '') || ' ' || coalesce(p_first_name, '')) as name,
           right(app.phone_digits(p_phone), 8) as phone_tail
  )
  select p.*
  from public.patients p, input i
  where (i.phone_tail is not null and length(i.phone_tail) = 8
         and right(app.phone_digits(p.phone), 8) = i.phone_tail)
     or (length(i.name) >= 3
         and app.normalize_text(p.last_name || ' ' || p.first_name) operator(extensions.%) i.name
         and extensions.similarity(app.normalize_text(p.last_name || ' ' || p.first_name), i.name) >= 0.6
         and (p_birth_date is null or abs(p.birth_date - p_birth_date) <= 366))
  order by extensions.similarity(app.normalize_text(p.last_name || ' ' || p.first_name), i.name) desc
  limit 5
$$;
comment on function public.find_patient_duplicates is 'Doublons possibles avant création d''un patient. Soumise à la RLS.';

revoke all on function public.create_patient(uuid, text, text, text, date, boolean, text, text, text, text, text, text, text, text, text, text, text, text),
                       public.update_patient(uuid, timestamptz, text, text, text, date, boolean, text, text, text, text, text, text, text, text, text, text, text, text),
                       public.search_patients(text, integer),
                       public.find_patient_duplicates(text, text, date, text)
  from public, anon;
grant execute on function public.create_patient(uuid, text, text, text, date, boolean, text, text, text, text, text, text, text, text, text, text, text, text),
                          public.update_patient(uuid, timestamptz, text, text, text, date, boolean, text, text, text, text, text, text, text, text, text, text, text, text),
                          public.search_patients(text, integer),
                          public.find_patient_duplicates(text, text, date, text)
  to authenticated;

-- -----------------------------------------------------------------------------
-- Journal d'audit : les lignes du module patient contiennent des données nominatives.
-- On ne les montre qu'à qui a AUSSI le droit de voir les patients (l'administrateur
-- système, qui a audit.view sans patient.view, ne les voit donc pas).
-- -----------------------------------------------------------------------------
drop policy audit_logs_select on public.audit_logs;
create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_scoped_permission('audit.view', facility_id)
         and (module <> 'patient' or (select app.has_permission('patient.view'))));

-- -----------------------------------------------------------------------------
-- Numérotation : un utilisateur ne peut plus « consommer » des numéros en appelant
-- directement app.next_document_number (trous dans la séquence). Seul le trigger,
-- qui s'exécute désormais avec les droits de son propriétaire, l'appelle.
-- -----------------------------------------------------------------------------
alter function app.assign_document_number() security definer;
revoke execute on function app.next_document_number(text, uuid, uuid) from authenticated;
