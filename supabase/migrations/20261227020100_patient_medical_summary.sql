-- =============================================================================
-- Dossier du patient (1/3) : résumé médical — observation B8 de Richo du 26/12/2026.
-- Jusqu'ici, les allergies n'étaient que du texte dans chaque séjour, passage aux urgences ou
-- consultation pré-anesthésique, et les antécédents n'avaient pas de place. Ils appartiennent
-- maintenant au PATIENT et le suivent partout :
--   * patient_allergies      : allergies et intolérances ;
--   * patient_history_items  : antécédents (médicaux, chirurgicaux, obstétricaux, familiaux, mode de vie) ;
--   * patient_treatments     : traitements au long cours, prescrits ici ou ailleurs ;
--   * patient_medical_summaries : « aucune connue », dit et daté. Sans allergie ET sans cette
--     mention, l'allergie est NON RENSEIGNÉE : ce n'est pas la même chose que « aucune ».
-- Rien ne s'efface : une ligne fausse est marquée « saisie par erreur », avec un motif.
-- Comme la fiche patient, ces informations valent pour toute l'organisation (pas de facility_id).
-- Écriture uniquement par les fonctions ci-dessous (SECURITY DEFINER).
-- =============================================================================

insert into public.permissions (code, module, action, description) values
  ('patient.view_medical', 'patient', 'view_medical',
   'Lire le résumé médical du patient : allergies, antécédents, traitements au long cours'),
  ('patient.edit_medical', 'patient', 'edit_medical',
   'Compléter le résumé médical du patient : allergies, antécédents, traitements au long cours');

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code = 'patient.view_medical'
where r.code in ('MEDECIN_GENERALISTE', 'CHIRURGIEN', 'ANESTHESISTE', 'URGENTISTE', 'GYNECOLOGUE', 'SAGE_FEMME', 'INFIRMIER',
                 'PHARMACIEN', 'RADIOLOGUE', 'MANIPULATEUR_RADIO');

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code = 'patient.edit_medical'
where r.code in ('MEDECIN_GENERALISTE', 'CHIRURGIEN', 'ANESTHESISTE', 'URGENTISTE', 'GYNECOLOGUE', 'SAGE_FEMME', 'INFIRMIER');

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.patient_allergies (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  patient_id      uuid         not null,
  substance       varchar(200) not null check (btrim(substance) <> ''),
  -- Code ATC de l'OMS, facultatif : 7 caractères pour un principe actif, moins pour une classe.
  atc_code        varchar(7)   check (atc_code ~ '^[A-Z]([0-9]{2}([A-Z]([A-Z]([0-9]{2})?)?)?)?$'),
  category        varchar(20)  not null check (category in ('MEDICATION', 'FOOD', 'ENVIRONMENT', 'OTHER')),
  reaction        varchar(300),
  severity        varchar(10)  check (severity in ('MILD', 'MODERATE', 'SEVERE')),
  status          varchar(20)  not null default 'ACTIVE' check (status in ('ACTIVE', 'INACTIVE', 'ENTERED_IN_ERROR')),
  recorded_at     timestamptz  not null default now(),
  recorded_by     uuid         not null references public.profiles (id),
  closed_at       timestamptz,
  closed_by       uuid         references public.profiles (id),
  close_reason    varchar(300),
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint patient_allergies_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint patient_allergies_closed_coherent
    check (num_nonnulls(closed_at, closed_by, close_reason) = case when status = 'ACTIVE' then 0 else 3 end)
);
comment on table public.patient_allergies is
  'Allergies et intolérances d''un patient ; INACTIVE = écartée (test négatif…), ENTERED_IN_ERROR = saisie par erreur.';
comment on column public.patient_allergies.atc_code is
  'Code ATC de l''OMS (principe actif ou classe), pour les contrôles automatiques et l''échange avec un autre logiciel.';
create index patient_allergies_patient_idx on public.patient_allergies (patient_id);
create unique index patient_allergies_one_active on public.patient_allergies (patient_id, lower(substance))
  where status = 'ACTIVE';

create table public.patient_history_items (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  patient_id      uuid         not null,
  category        varchar(20)  not null check (category in ('MEDICAL', 'SURGICAL', 'OBSTETRIC', 'FAMILY', 'LIFESTYLE')),
  label           varchar(300) not null check (btrim(label) <> ''),
  diagnosis_id    uuid,
  onset_year      smallint     check (onset_year between 1900 and 2200),
  notes           varchar(1000),
  status          varchar(20)  not null default 'ACTIVE' check (status in ('ACTIVE', 'RESOLVED', 'ENTERED_IN_ERROR')),
  recorded_at     timestamptz  not null default now(),
  recorded_by     uuid         not null references public.profiles (id),
  closed_at       timestamptz,
  closed_by       uuid         references public.profiles (id),
  close_reason    varchar(300),
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint patient_history_items_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint patient_history_items_diagnosis_same_org
    foreign key (diagnosis_id, organization_id) references public.diagnoses (id, organization_id),
  constraint patient_history_items_closed_coherent
    check (num_nonnulls(closed_at, closed_by, close_reason) = case when status = 'ACTIVE' then 0 else 3 end)
);
comment on table public.patient_history_items is
  'Antécédents d''un patient ; RESOLVED = guéri ou terminé (reste un antécédent), ENTERED_IN_ERROR = saisi par erreur.';
create index patient_history_items_patient_idx on public.patient_history_items (patient_id);
create index patient_history_items_diagnosis_idx on public.patient_history_items (diagnosis_id);
create unique index patient_history_items_one_active on public.patient_history_items (patient_id, category, lower(label))
  where status = 'ACTIVE';

create table public.patient_treatments (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  patient_id      uuid         not null,
  medication_id   uuid,
  free_text       varchar(200) check (btrim(free_text) <> ''),
  posology        varchar(300),
  reason          varchar(200),
  started_on      date,
  ended_on        date,
  status          varchar(20)  not null default 'ACTIVE' check (status in ('ACTIVE', 'STOPPED', 'ENTERED_IN_ERROR')),
  recorded_at     timestamptz  not null default now(),
  recorded_by     uuid         not null references public.profiles (id),
  closed_at       timestamptz,
  closed_by       uuid         references public.profiles (id),
  close_reason    varchar(300),
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint patient_treatments_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint patient_treatments_medication_same_org
    foreign key (medication_id, organization_id) references public.medications (id, organization_id),
  constraint patient_treatments_one_source check (num_nonnulls(medication_id, free_text) = 1),
  constraint patient_treatments_dates check (ended_on >= started_on),
  constraint patient_treatments_closed_coherent
    check (num_nonnulls(closed_at, closed_by, close_reason) = case when status = 'ACTIVE' then 0 else 3 end
           and (status = 'STOPPED') = (ended_on is not null))
);
comment on table public.patient_treatments is
  'Traitements au long cours d''un patient, prescrits ici ou ailleurs ; une ordonnance ponctuelle n''y entre pas d''elle-même.';
create index patient_treatments_patient_idx on public.patient_treatments (patient_id);
create index patient_treatments_medication_idx on public.patient_treatments (medication_id);

create table public.patient_medical_summaries (
  patient_id               uuid primary key,
  organization_id          uuid        not null references public.organizations (id),
  no_known_allergies_at    timestamptz,
  no_known_allergies_by    uuid        references public.profiles (id),
  no_known_history_at      timestamptz,
  no_known_history_by      uuid        references public.profiles (id),
  no_current_treatments_at timestamptz,
  no_current_treatments_by uuid        references public.profiles (id),
  created_at               timestamptz not null default now(),
  created_by               uuid        default auth.uid(),
  updated_at               timestamptz not null default now(),
  updated_by               uuid,
  constraint patient_medical_summaries_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint patient_medical_summaries_coherent
    check ((no_known_allergies_at is null) = (no_known_allergies_by is null)
           and (no_known_history_at is null) = (no_known_history_by is null)
           and (no_current_treatments_at is null) = (no_current_treatments_by is null))
);
comment on table public.patient_medical_summaries is
  'Ce que le patient interrogé a répondu « aucun » : allergies, antécédents, traitements. Vide = pas renseigné.';

-- -----------------------------------------------------------------------------
-- Déclencheurs, droits de lecture
-- -----------------------------------------------------------------------------
create or replace function app.guard_patient_medical()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op in ('DELETE', 'TRUNCATE') then
    raise exception 'Le résumé médical ne s''efface pas : marquez la ligne « saisie par erreur ».' using errcode = '22023';
  end if;
  if old.status <> 'ACTIVE' then
    raise exception 'Cette ligne est déjà close.' using errcode = '22023';
  end if;
  if new.status = 'ACTIVE' or new.patient_id <> old.patient_id then
    raise exception 'Une ligne du résumé médical ne se modifie pas : marquez-la « saisie par erreur » et écrivez-en une autre.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_patient_medical() from public;

do $$
declare
  t text;
begin
  foreach t in array array['patient_allergies', 'patient_history_items', 'patient_treatments', 'patient_medical_summaries'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
    execute format('create trigger set_updated_at before update on public.%I
                      for each row execute function app.set_updated_at()', t);
    if t <> 'patient_medical_summaries' then
      execute format('create trigger audit after insert or update or delete on public.%I
                        for each row execute function app.audit_row(''patient'')', t);
      execute format('create trigger guard_medical before update or delete on public.%I
                        for each row execute function app.guard_patient_medical()', t);
      execute format('create trigger guard_truncate before truncate on public.%I
                        for each statement execute function app.guard_patient_medical()', t);
    end if;
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated
                      using (organization_id = (select app.current_organization_id())
                             and (select app.has_permission(''patient.view_medical'')))', t || '_select', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end;
$$;

-- Journal d'audit : règle ajoutée à la règle générale (qui n'est pas réécrite ici), pour que le
-- contenu médical n'y soit pas lisible avec la seule permission patient.view.
create policy audit_logs_patient_medical on public.audit_logs
  as restrictive for select to authenticated
  using (table_name not in ('patient_allergies', 'patient_history_items', 'patient_treatments')
         or (select app.has_permission('patient.view_medical')));

-- -----------------------------------------------------------------------------
-- Aides internes
-- -----------------------------------------------------------------------------

-- Patient verrouillé, si la personne peut compléter son résumé médical.
create or replace function app.lock_patient_medical(p_patient_id uuid)
returns public.patients
language plpgsql
set search_path = ''
as $$
declare
  v_patient public.patients;
begin
  if app.current_organization_id() is null or not app.has_permission('patient.edit_medical') then
    raise exception 'Vous n''avez pas le droit de compléter le résumé médical.' using errcode = '42501';
  end if;
  select p.* into v_patient from public.patients p
  where p.id = p_patient_id and p.organization_id = app.current_organization_id()
  for no key update;
  if not found then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;
  return v_patient;
end;
$$;
revoke all on function app.lock_patient_medical(uuid) from public;

-- Retire la mention « aucun » d'une rubrique : une ligne vient d'y être écrite.
create or replace function app.clear_none_known(p_patient_id uuid, p_topic text)
returns void
language sql
set search_path = ''
as $$
  update public.patient_medical_summaries
  set no_known_allergies_at    = case when p_topic <> 'ALLERGIES' then no_known_allergies_at end,
      no_known_allergies_by    = case when p_topic <> 'ALLERGIES' then no_known_allergies_by end,
      no_known_history_at      = case when p_topic <> 'HISTORY' then no_known_history_at end,
      no_known_history_by      = case when p_topic <> 'HISTORY' then no_known_history_by end,
      no_current_treatments_at = case when p_topic <> 'TREATMENTS' then no_current_treatments_at end,
      no_current_treatments_by = case when p_topic <> 'TREATMENTS' then no_current_treatments_by end
  where patient_id = p_patient_id
$$;
revoke all on function app.clear_none_known(uuid, text) from public;

-- « aucune », « aucune allergie connue », « néant », « RAS » : une réponse, pas une allergie.
create or replace function app.says_none(p_text text)
returns boolean
language sql
immutable
set search_path = ''
as $$ select coalesce(p_text ~* '^\s*(aucune?s?(\s+(allergies?|antécédents?|traitements?))?(\s+(connue?s?|en cours))?|néant|ras|non|rien)[\s.]*$', false) $$;
revoke all on function app.says_none(text) from public;

-- -----------------------------------------------------------------------------
-- Écrire une ligne
-- -----------------------------------------------------------------------------
create or replace function public.add_patient_allergy(
  p_patient_id uuid,
  p_substance  text,
  p_category   text,
  p_reaction   text default null,
  p_severity   text default null,
  p_atc_code   text default null
)
returns public.patient_allergies
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_patient   public.patients := app.lock_patient_medical(p_patient_id);
  v_substance text := app.optional_text(p_substance, 200, 'Substance');
  v_atc       text := upper(app.clean_text(p_atc_code));
  v_row       public.patient_allergies;
begin
  if v_substance is null or app.says_none(v_substance) then
    raise exception 'Écrivez à quoi le patient est allergique. S''il n''a aucune allergie, cochez « Aucune allergie connue ».'
      using errcode = '22023';
  end if;
  if coalesce(p_category, '') not in ('MEDICATION', 'FOOD', 'ENVIRONMENT', 'OTHER') then
    raise exception 'Choisissez le type d''allergie.' using errcode = '22023';
  end if;
  if p_severity is not null and p_severity not in ('MILD', 'MODERATE', 'SEVERE') then
    raise exception 'Cette gravité n''existe pas.' using errcode = '22023';
  end if;
  if v_atc is not null and v_atc !~ '^[A-Z]([0-9]{2}([A-Z]([A-Z]([0-9]{2})?)?)?)?$' then
    raise exception 'Ce code ATC n''est pas valable.' using errcode = '22023';
  end if;
  if exists (select 1 from public.patient_allergies a
             where a.patient_id = p_patient_id and a.status = 'ACTIVE' and lower(a.substance) = lower(v_substance)) then
    raise exception 'Cette allergie est déjà notée.' using errcode = '22023';
  end if;
  insert into public.patient_allergies (organization_id, patient_id, substance, atc_code, category, reaction, severity, recorded_by)
  values (v_patient.organization_id, p_patient_id, v_substance, v_atc, p_category,
          app.optional_text(p_reaction, 300, 'Réaction'), p_severity, auth.uid())
  returning * into v_row;
  perform app.clear_none_known(p_patient_id, 'ALLERGIES');
  return v_row;
end;
$$;
comment on function public.add_patient_allergy is 'Note une allergie du patient (patient.edit_medical).';

create or replace function public.add_patient_history_item(
  p_patient_id   uuid,
  p_category     text,
  p_label        text default null,
  p_diagnosis_id uuid default null,
  p_onset_year   integer default null,
  p_notes        text default null
)
returns public.patient_history_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_patient public.patients := app.lock_patient_medical(p_patient_id);
  v_label   text := app.optional_text(p_label, 300, 'Antécédent');
  v_row     public.patient_history_items;
begin
  if coalesce(p_category, '') not in ('MEDICAL', 'SURGICAL', 'OBSTETRIC', 'FAMILY', 'LIFESTYLE') then
    raise exception 'Choisissez le type d''antécédent.' using errcode = '22023';
  end if;
  if p_diagnosis_id is not null then
    select coalesce(v_label, d.name) into v_label from public.diagnoses d
    where d.id = p_diagnosis_id and d.organization_id = v_patient.organization_id;
    if not found then
      raise exception 'Ce diagnostic est introuvable.' using errcode = 'P0002';
    end if;
  end if;
  if v_label is null or app.says_none(v_label) then
    raise exception 'Écrivez l''antécédent. Si le patient n''en a aucun, cochez « Aucun antécédent connu ».' using errcode = '22023';
  end if;
  if p_onset_year is not null
     and p_onset_year not between 1900 and extract(year from now() at time zone 'Africa/Porto-Novo')::int then
    raise exception 'Vérifiez l''année.' using errcode = '22023';
  end if;
  if p_category <> 'FAMILY' and p_onset_year < extract(year from v_patient.birth_date) and not v_patient.birth_date_is_estimated then
    raise exception 'Cette année est avant la naissance du patient.' using errcode = '22023';
  end if;
  if exists (select 1 from public.patient_history_items h
             where h.patient_id = p_patient_id and h.status = 'ACTIVE' and h.category = p_category and lower(h.label) = lower(v_label)) then
    raise exception 'Cet antécédent est déjà noté.' using errcode = '22023';
  end if;
  insert into public.patient_history_items (organization_id, patient_id, category, label, diagnosis_id, onset_year, notes, recorded_by)
  values (v_patient.organization_id, p_patient_id, p_category, v_label, p_diagnosis_id, p_onset_year,
          app.optional_text(p_notes, 1000, 'Précisions'), auth.uid())
  returning * into v_row;
  perform app.clear_none_known(p_patient_id, 'HISTORY');
  return v_row;
end;
$$;
comment on function public.add_patient_history_item is 'Note un antécédent du patient, code du référentiel ou texte libre (patient.edit_medical).';

create or replace function public.add_patient_treatment(
  p_patient_id    uuid,
  p_medication_id uuid default null,
  p_free_text     text default null,
  p_posology      text default null,
  p_reason        text default null,
  p_started_on    date default null
)
returns public.patient_treatments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_patient public.patients := app.lock_patient_medical(p_patient_id);
  v_text    text := app.optional_text(p_free_text, 200, 'Traitement');
  v_row     public.patient_treatments;
begin
  if num_nonnulls(p_medication_id, v_text) <> 1 or app.says_none(v_text) then
    raise exception 'Choisissez un médicament, ou écrivez le traitement. Si le patient n''en prend aucun, cochez « Aucun traitement en cours ».'
      using errcode = '22023';
  end if;
  if p_medication_id is not null and not exists (select 1 from public.medications m
                                                 where m.id = p_medication_id and m.organization_id = v_patient.organization_id) then
    raise exception 'Ce médicament est introuvable.' using errcode = 'P0002';
  end if;
  if p_started_on > (now() at time zone 'Africa/Porto-Novo')::date then
    raise exception 'Le début du traitement ne peut pas être dans le futur.' using errcode = '22023';
  end if;
  if exists (select 1 from public.patient_treatments t
             where t.patient_id = p_patient_id and t.status = 'ACTIVE'
               and (t.medication_id = p_medication_id or lower(t.free_text) = lower(v_text))) then
    raise exception 'Ce traitement est déjà noté. Pour changer la posologie, arrêtez-le puis notez-le à nouveau.' using errcode = '22023';
  end if;
  insert into public.patient_treatments (organization_id, patient_id, medication_id, free_text, posology, reason, started_on, recorded_by)
  values (v_patient.organization_id, p_patient_id, p_medication_id, v_text, app.optional_text(p_posology, 300, 'Posologie'),
          app.optional_text(p_reason, 200, 'Motif'), p_started_on, auth.uid())
  returning * into v_row;
  perform app.clear_none_known(p_patient_id, 'TREATMENTS');
  return v_row;
end;
$$;
comment on function public.add_patient_treatment is 'Note un traitement au long cours du patient (patient.edit_medical).';

-- -----------------------------------------------------------------------------
-- Clore une ligne : écartée, guérie, arrêtée, ou saisie par erreur
-- -----------------------------------------------------------------------------
create or replace function public.close_patient_medical_item(p_kind text, p_item_id uuid, p_status text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_patient_id uuid;
  v_reason     text := app.optional_text(p_reason, 300, 'Motif');
  v_done       integer;
  v_today      date := (now() at time zone 'Africa/Porto-Novo')::date;
begin
  if coalesce(p_kind, '') not in ('ALLERGY', 'HISTORY', 'TREATMENT')
     or coalesce(p_status, '') not in ('ENTERED_IN_ERROR',
                                       case p_kind when 'ALLERGY' then 'INACTIVE' when 'HISTORY' then 'RESOLVED' else 'STOPPED' end) then
    raise exception 'Ce changement n''est pas possible.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Écrivez le motif.' using errcode = '22023';
  end if;
  -- Une ligne d'une autre organisation est introuvable (le patient aussi).
  v_patient_id := case p_kind
                    when 'ALLERGY' then (select a.patient_id from public.patient_allergies a where a.id = p_item_id)
                    when 'HISTORY' then (select h.patient_id from public.patient_history_items h where h.id = p_item_id)
                    else (select t.patient_id from public.patient_treatments t where t.id = p_item_id) end;
  perform app.lock_patient_medical(v_patient_id);
  if p_kind = 'ALLERGY' then
    update public.patient_allergies
    set status = p_status, closed_at = now(), closed_by = auth.uid(), close_reason = v_reason
    where id = p_item_id and status = 'ACTIVE';
  elsif p_kind = 'HISTORY' then
    update public.patient_history_items
    set status = p_status, closed_at = now(), closed_by = auth.uid(), close_reason = v_reason
    where id = p_item_id and status = 'ACTIVE';
  else
    update public.patient_treatments
    set status = p_status, closed_at = now(), closed_by = auth.uid(), close_reason = v_reason,
        ended_on = case when p_status = 'STOPPED' then v_today end
    where id = p_item_id and status = 'ACTIVE';
  end if;
  get diagnostics v_done = row_count;
  if v_done = 0 then
    raise exception 'Cette ligne a déjà été changée par quelqu''un d''autre.' using errcode = '40001';
  end if;
end;
$$;
comment on function public.close_patient_medical_item is
  'Clôt une ligne du résumé médical avec un motif : allergie écartée, antécédent guéri, traitement arrêté, ou saisie par erreur.';

-- -----------------------------------------------------------------------------
-- « Aucune allergie connue », « aucun antécédent », « aucun traitement »
-- -----------------------------------------------------------------------------
create or replace function public.set_patient_none_known(p_patient_id uuid, p_topic text, p_none boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_patient public.patients := app.lock_patient_medical(p_patient_id);
begin
  if coalesce(p_topic, '') not in ('ALLERGIES', 'HISTORY', 'TREATMENTS') or p_none is null then
    raise exception 'Ce changement n''est pas possible.' using errcode = '22023';
  end if;
  if not p_none then
    perform app.clear_none_known(p_patient_id, p_topic);
    return;
  end if;
  if (p_topic = 'ALLERGIES' and exists (select 1 from public.patient_allergies a where a.patient_id = p_patient_id and a.status = 'ACTIVE'))
     or (p_topic = 'HISTORY' and exists (select 1 from public.patient_history_items h
                                         where h.patient_id = p_patient_id and h.status in ('ACTIVE', 'RESOLVED')))
     or (p_topic = 'TREATMENTS' and exists (select 1 from public.patient_treatments t where t.patient_id = p_patient_id and t.status = 'ACTIVE')) then
    raise exception 'Cette rubrique contient déjà une ligne. Rechargez le dossier.' using errcode = '40001';
  end if;
  insert into public.patient_medical_summaries (patient_id, organization_id) values (p_patient_id, v_patient.organization_id)
  on conflict (patient_id) do nothing;
  update public.patient_medical_summaries
  set no_known_allergies_at    = case when p_topic = 'ALLERGIES' then now() else no_known_allergies_at end,
      no_known_allergies_by    = case when p_topic = 'ALLERGIES' then auth.uid() else no_known_allergies_by end,
      no_known_history_at      = case when p_topic = 'HISTORY' then now() else no_known_history_at end,
      no_known_history_by      = case when p_topic = 'HISTORY' then auth.uid() else no_known_history_by end,
      no_current_treatments_at = case when p_topic = 'TREATMENTS' then now() else no_current_treatments_at end,
      no_current_treatments_by = case when p_topic = 'TREATMENTS' then auth.uid() else no_current_treatments_by end
  where patient_id = p_patient_id;
end;
$$;
comment on function public.set_patient_none_known is 'Note que le patient interrogé n''a aucune allergie, aucun antécédent ou aucun traitement connu.';

-- -----------------------------------------------------------------------------
-- Ce qui a été écrit ailleurs (urgences, hospitalisation, bloc) : à relire et à reporter. Une allergie
-- notée dans un séjour ne doit pas rester cachée derrière un résumé vide.
-- Les allergies sont montrées à tous ceux qui lisent le résumé ; les antécédents et traitements de la
-- consultation pré-anesthésique, seulement avec anesthesia.view.
-- -----------------------------------------------------------------------------
create or replace function public.patient_medical_mentions(p_patient_id uuid)
returns table (topic text, content text, source text, document_number text, noted_at timestamptz, says_none boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.has_permission('patient.view_medical') then
    raise exception 'Vous n''avez pas le droit de lire le résumé médical.' using errcode = '42501';
  end if;
  return query
  select x.topic, x.content::text, x.source, x.document_number::text, x.noted_at, app.says_none(x.content)
  from (
    select 'ALLERGIES' as topic, v.allergies as content, 'EMERGENCY' as source, v.visit_number as document_number, v.arrived_at as noted_at
    from public.emergency_visits v
    where v.patient_id = p_patient_id and v.organization_id = app.current_organization_id()
      and v.allergies is not null and v.status <> 'CANCELLED'
    union all
    select 'ALLERGIES', a.allergies, 'HOSPITALIZATION', a.admission_number, coalesce(a.admitted_at, a.requested_at)
    from public.admissions a
    where a.patient_id = p_patient_id and a.organization_id = app.current_organization_id()
      and a.allergies is not null and a.status <> 'CANCELLED'
    union all
    select t.topic, t.content, 'ANESTHESIA', s.surgery_number, n.assessed_at
    from public.anesthesia_assessments n
    join public.surgeries s on s.id = n.surgery_id
    cross join lateral (values ('ALLERGIES', n.allergies), ('HISTORY', n.medical_history), ('TREATMENTS', n.current_treatments)) t (topic, content)
    where s.patient_id = p_patient_id and s.organization_id = app.current_organization_id() and t.content is not null
      and (t.topic = 'ALLERGIES' or app.has_permission('anesthesia.view', n.facility_id))
  ) x
  order by x.noted_at desc
  limit 60;
end;
$$;
comment on function public.patient_medical_mentions is
  'Allergies, antécédents et traitements écrits dans les urgences, les séjours et les consultations pré-anesthésiques du patient.';

-- -----------------------------------------------------------------------------
-- Les allergies du dossier suivent le patient : un nouveau séjour ou un passage aux urgences les
-- reçoit tout de suite, sauf si l'écran d'arrivée en a écrit d'autres.
-- -----------------------------------------------------------------------------
create or replace function app.patient_allergies_text(p_patient_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select left(coalesce(
    (select string_agg(a.substance || case when a.severity = 'SEVERE' then ' (grave)' else '' end, ', '
                       order by (a.severity = 'SEVERE') desc nulls last, a.recorded_at)
     from public.patient_allergies a where a.patient_id = p_patient_id and a.status = 'ACTIVE'),
    (select 'Aucune connue' from public.patient_medical_summaries s
     where s.patient_id = p_patient_id and s.no_known_allergies_at is not null)), 500)
$$;
revoke all on function app.patient_allergies_text(uuid) from public;

create or replace function app.prefill_allergies()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.allergies := app.patient_allergies_text(new.patient_id);
  if tg_table_name = 'admissions' and new.allergies is not null then
    new.allergies_history := new.allergies_history || jsonb_build_array(jsonb_build_object(
      'text', new.allergies, 'at', clock_timestamp(), 'by', 'Dossier du patient'));
  end if;
  return new;
end;
$$;
revoke all on function app.prefill_allergies() from public;
create trigger prefill_allergies before insert on public.admissions
  for each row when (new.allergies is null) execute function app.prefill_allergies();
create trigger prefill_allergies before insert on public.emergency_visits
  for each row when (new.allergies is null) execute function app.prefill_allergies();

-- -----------------------------------------------------------------------------
-- Droits d'exécution
-- -----------------------------------------------------------------------------
revoke all on function
  public.add_patient_allergy(uuid, text, text, text, text, text),
  public.add_patient_history_item(uuid, text, text, uuid, integer, text),
  public.add_patient_treatment(uuid, uuid, text, text, text, date),
  public.close_patient_medical_item(text, uuid, text, text),
  public.set_patient_none_known(uuid, text, boolean),
  public.patient_medical_mentions(uuid)
  from public, anon, service_role;
grant execute on function
  public.add_patient_allergy(uuid, text, text, text, text, text),
  public.add_patient_history_item(uuid, text, text, uuid, integer, text),
  public.add_patient_treatment(uuid, uuid, text, text, text, date),
  public.close_patient_medical_item(text, uuid, text, text),
  public.set_patient_none_known(uuid, text, boolean),
  public.patient_medical_mentions(uuid)
  to authenticated;
