-- =============================================================================
-- Consultation médicale (dictionnaire v1.1 §27, §29 à §32) — décisions du 13/12/2026
--   * diagnostics : référentiel CIM-10 de l'OMS + diagnostic libre si le code manque ;
--   * ordonnance : médicaments choisis dans un référentiel + saisie libre ;
--   * verrouillée après signature, corrections par AVENANT (jamais d'effacement) ;
--   * lecture réservée aux soignants (consultation.view : médecin, chirurgien,
--     anesthésiste, sage-femme, gynécologue) ; pas l'aide-soignant.
-- Écarts assumés avec le dictionnaire :
--   * la consultation est rattachée à la VENUE (une consultation par venue au MVP),
--     comme les constantes et la facture ; pas de service_id ni d'appointment_id ;
--   * diagnosis_summary est remplacé par la liste consultation_diagnoses
--     (patient_diagnoses du dictionnaire, rattachée à la consultation).
-- Écriture uniquement par les fonctions ci-dessous (SECURITY DEFINER).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Référentiels (communs à l'organisation)
-- -----------------------------------------------------------------------------
create table public.diagnoses (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid         not null references public.organizations (id),
  code                  varchar(20)  not null check (code ~ '^[A-Z][0-9A-Z.]*$'),
  name                  varchar(200) not null,
  description           varchar(500),
  classification_system varchar(20)  not null default 'CIM-10',
  is_active             boolean      not null default true,
  created_at            timestamptz  not null default now(),
  created_by            uuid         default auth.uid(),
  updated_at            timestamptz  not null default now(),
  updated_by            uuid,
  constraint diagnoses_code_unique unique (organization_id, classification_system, code),
  constraint diagnoses_same_org unique (id, organization_id)
);
comment on table public.diagnoses is 'Référentiel des diagnostics (dictionnaire v1.1 §29), CIM-10 de l''OMS.';

create table public.medications (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  code            varchar(30)  not null check (code ~ '^[A-Z][A-Z0-9_-]*$'),
  name            varchar(200) not null,
  generic_name    varchar(150) not null,
  form            varchar(50)  not null,
  strength        varchar(50),
  requires_prescription boolean not null default true,
  is_active       boolean      not null default true,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint medications_code_unique unique (organization_id, code),
  constraint medications_same_org unique (id, organization_id)
);
comment on table public.medications is 'Référentiel des médicaments (dictionnaire v1.1 §32), utilisé par l''ordonnance puis la pharmacie.';

-- -----------------------------------------------------------------------------
-- Consultation
-- -----------------------------------------------------------------------------
create table public.consultations (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid          not null references public.organizations (id),
  facility_id         uuid          not null,
  patient_id          uuid          not null,
  encounter_id        uuid          not null,
  consultation_number varchar(30)   not null,
  doctor_id           uuid          not null references public.profiles (id),
  consultation_date   timestamptz   not null default now(),
  reason              varchar(500),
  clinical_notes      varchar(10000),
  treatment_plan      varchar(4000),
  follow_up_date      date,
  status              varchar(20)   not null default 'DRAFT' check (status in ('DRAFT', 'SIGNED')),
  signed_at           timestamptz,
  signed_by           uuid          references public.profiles (id),
  -- Motif de la dernière reprise du brouillon par un confrère (audité ; hors des événements).
  takeover_reason     varchar(200),
  created_at          timestamptz   not null default now(),
  created_by          uuid          default auth.uid(),
  updated_at          timestamptz   not null default now(),
  updated_by          uuid,
  constraint consultations_number_unique unique (organization_id, consultation_number),
  -- Une consultation par venue au MVP.
  constraint consultations_encounter_unique unique (encounter_id),
  -- Clés de cohérence pour les tables filles (même établissement, organisation et patient).
  constraint consultations_same_scope unique (id, facility_id, organization_id),
  constraint consultations_same_patient unique (id, facility_id, organization_id, patient_id),
  constraint consultations_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint consultations_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint consultations_encounter_coherent
    foreign key (encounter_id, facility_id, patient_id) references public.encounters (id, facility_id, patient_id),
  constraint consultations_signed_coherent
    check ((status = 'SIGNED') = (signed_at is not null) and (status = 'SIGNED') = (signed_by is not null))
);
comment on table public.consultations is 'Consultation médicale d''une venue (dictionnaire v1.1 §27). DRAFT → SIGNED, puis avenants seulement.';
comment on column public.consultations.doctor_id is 'Médecin qui rédige (l''auteur) ; change si un confrère reprend le brouillon (take_over_consultation).';

create index consultations_patient_idx on public.consultations (patient_id, consultation_date desc);
create index consultations_facility_date_idx on public.consultations (facility_id, consultation_date desc);

create table public.consultation_diagnoses (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  consultation_id uuid         not null,
  diagnosis_id    uuid,
  free_text       varchar(200),
  diagnosis_type  varchar(20)  not null check (diagnosis_type in ('PRIMARY', 'SECONDARY')),
  position        smallint     not null check (position between 1 and 10),
  notes           varchar(500),
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint consultation_diagnoses_consultation
    foreign key (consultation_id, facility_id, organization_id)
    references public.consultations (id, facility_id, organization_id) on delete cascade,
  constraint consultation_diagnoses_diagnosis_same_org
    foreign key (diagnosis_id, organization_id) references public.diagnoses (id, organization_id),
  constraint consultation_diagnoses_one_source check (num_nonnulls(diagnosis_id, free_text) = 1),
  constraint consultation_diagnoses_position_unique unique (consultation_id, position)
);
comment on table public.consultation_diagnoses is 'Diagnostics posés pendant une consultation (patient_diagnoses du dictionnaire §30) : code CIM-10 ou texte libre.';
create unique index consultation_diagnoses_one_primary on public.consultation_diagnoses (consultation_id)
  where diagnosis_type = 'PRIMARY';
create index consultation_diagnoses_diagnosis_idx on public.consultation_diagnoses (diagnosis_id);

-- -----------------------------------------------------------------------------
-- Ordonnance (une par consultation au MVP) et ses lignes
-- -----------------------------------------------------------------------------
create table public.prescriptions (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid          not null references public.organizations (id),
  facility_id         uuid          not null,
  patient_id          uuid          not null,
  consultation_id     uuid          not null,
  prescriber_id       uuid          not null references public.profiles (id),
  -- Numéro ORD attribué à la signature (un brouillon n'a pas de numéro).
  prescription_number varchar(30),
  prescription_date   timestamptz,
  instructions        varchar(1000),
  status              varchar(20)   not null default 'DRAFT' check (status in ('DRAFT', 'SIGNED')),
  created_at          timestamptz   not null default now(),
  created_by          uuid          default auth.uid(),
  updated_at          timestamptz   not null default now(),
  updated_by          uuid,
  constraint prescriptions_number_unique unique (organization_id, prescription_number),
  constraint prescriptions_consultation_unique unique (consultation_id),
  constraint prescriptions_same_scope unique (id, facility_id, organization_id),
  -- Même patient que la consultation.
  constraint prescriptions_consultation
    foreign key (consultation_id, facility_id, organization_id, patient_id)
    references public.consultations (id, facility_id, organization_id, patient_id) on delete cascade,
  constraint prescriptions_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint prescriptions_signed_coherent
    check ((status = 'SIGNED') = (prescription_number is not null)
           and (status = 'SIGNED') = (prescription_date is not null))
);
comment on table public.prescriptions is 'Ordonnance (dictionnaire v1.1 §31), une par consultation ; numéro ORD à la signature.';
create index prescriptions_patient_idx on public.prescriptions (patient_id);

create table public.prescription_items (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  prescription_id uuid         not null,
  line_number     smallint     not null check (line_number between 1 and 20),
  medication_id   uuid,
  free_text       varchar(200),
  dosage          varchar(100),
  frequency       varchar(100),
  route           varchar(50),
  duration        varchar(50),
  quantity        varchar(50),
  instructions    varchar(200),
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint prescription_items_prescription
    foreign key (prescription_id, facility_id, organization_id)
    references public.prescriptions (id, facility_id, organization_id) on delete cascade,
  constraint prescription_items_medication_same_org
    foreign key (medication_id, organization_id) references public.medications (id, organization_id),
  constraint prescription_items_one_source check (num_nonnulls(medication_id, free_text) = 1),
  constraint prescription_items_line_unique unique (prescription_id, line_number)
);
comment on table public.prescription_items is 'Lignes d''ordonnance : médicament du référentiel ou texte libre, posologie.';
create index prescription_items_medication_idx on public.prescription_items (medication_id);

-- -----------------------------------------------------------------------------
-- Avenants : la seule façon de compléter ou corriger une consultation signée.
-- -----------------------------------------------------------------------------
create table public.consultation_addenda (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid          not null references public.organizations (id),
  facility_id     uuid          not null,
  consultation_id uuid          not null,
  author_id       uuid          not null references public.profiles (id),
  content         varchar(4000) not null check (btrim(content) <> ''),
  created_at      timestamptz   not null default now(),
  created_by      uuid          default auth.uid(),
  updated_at      timestamptz   not null default now(),
  updated_by      uuid,
  constraint consultation_addenda_consultation
    foreign key (consultation_id, facility_id, organization_id)
    references public.consultations (id, facility_id, organization_id)
);
comment on table public.consultation_addenda is 'Avenants datés et signés ajoutés à une consultation signée (jamais modifiés ni effacés).';
create index consultation_addenda_consultation_idx on public.consultation_addenda (consultation_id, created_at);

-- -----------------------------------------------------------------------------
-- Déclencheurs : created_by, updated_at, numéro CON, audit (module « consultation »)
-- -----------------------------------------------------------------------------
create trigger set_created_by before insert on public.diagnoses for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.diagnoses for each row execute function app.set_updated_at();
create trigger set_created_by before insert on public.medications for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.medications for each row execute function app.set_updated_at();

create trigger assign_number before insert on public.consultations
  for each row execute function app.assign_document_number('CONSULTATION', 'consultation_number');

do $$
declare
  t text;
begin
  foreach t in array array['consultations', 'consultation_diagnoses', 'prescriptions', 'prescription_items',
                           'consultation_addenda'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
    execute format('create trigger set_updated_at before update on public.%I
                      for each row execute function app.set_updated_at()', t);
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(''consultation'')', t);
  end loop;
end;
$$;

-- Verrou en base : une consultation ou une ordonnance signée ne change plus, quel que soit
-- le chemin (fonction future, service_role…). Seul le passage DRAFT → SIGNED est permis ;
-- les avenants ne se modifient ni ne s'effacent jamais.
create or replace function app.guard_signed_consultation()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_locked boolean;
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'Les consultations ne s''effacent pas en masse.' using errcode = '22023';
  elsif tg_table_name = 'consultations' then
    v_locked := old.status = 'SIGNED';
  elsif tg_table_name = 'prescriptions' then
    if tg_op = 'INSERT' then
      -- Pas de nouvelle ordonnance sur une consultation signée.
      select c.status = 'SIGNED' into v_locked from public.consultations c where c.id = new.consultation_id;
    else
      v_locked := old.status = 'SIGNED';
    end if;
  elsif tg_table_name = 'consultation_addenda' then
    if tg_op = 'INSERT' then
      -- Un avenant ne s'ajoute qu'à une consultation signée.
      if exists (select 1 from public.consultations c where c.id = new.consultation_id and c.status <> 'SIGNED') then
        raise exception 'Cette consultation n''est pas encore signée : modifiez le brouillon.' using errcode = '22023';
      end if;
      return new;
    end if;
    v_locked := true;
  elsif tg_table_name = 'consultation_diagnoses' then
    select c.status = 'SIGNED' into v_locked from public.consultations c
    where c.id = coalesce(new.consultation_id, old.consultation_id);
  elsif tg_table_name = 'prescription_items' then
    select p.status = 'SIGNED' into v_locked from public.prescriptions p
    where p.id = coalesce(new.prescription_id, old.prescription_id);
  end if;
  if coalesce(v_locked, false) then
    raise exception 'Cette consultation est signée : ajoutez un avenant.' using errcode = '22023';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
revoke all on function app.guard_signed_consultation() from public;

create trigger guard_signed before update or delete on public.consultations
  for each row execute function app.guard_signed_consultation();
create trigger guard_signed before insert or update or delete on public.prescriptions
  for each row execute function app.guard_signed_consultation();
create trigger guard_signed before insert or update or delete on public.consultation_addenda
  for each row execute function app.guard_signed_consultation();
create trigger guard_signed before insert or update or delete on public.consultation_diagnoses
  for each row execute function app.guard_signed_consultation();
create trigger guard_signed before insert or update or delete on public.prescription_items
  for each row execute function app.guard_signed_consultation();
do $$
declare
  t text;
begin
  foreach t in array array['consultations', 'consultation_diagnoses', 'prescriptions', 'prescription_items',
                           'consultation_addenda'] loop
    execute format('create trigger guard_truncate before truncate on public.%I
                      for each statement execute function app.guard_signed_consultation()', t);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Droits : lecture seule pour les utilisateurs ; contenu clinique réservé à consultation.view.
-- -----------------------------------------------------------------------------
alter table public.diagnoses enable row level security;
alter table public.medications enable row level security;
alter table public.consultations enable row level security;
alter table public.consultation_diagnoses enable row level security;
alter table public.prescriptions enable row level security;
alter table public.prescription_items enable row level security;
alter table public.consultation_addenda enable row level security;

create policy diagnoses_select on public.diagnoses
  for select to authenticated
  using (organization_id = (select app.current_organization_id()));
create policy medications_select on public.medications
  for select to authenticated
  using (organization_id = (select app.current_organization_id()));
create policy consultations_select on public.consultations
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('consultation.view', facility_id));
create policy consultation_diagnoses_select on public.consultation_diagnoses
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('consultation.view', facility_id));
create policy prescriptions_select on public.prescriptions
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('consultation.view', facility_id));
create policy prescription_items_select on public.prescription_items
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('consultation.view', facility_id));
create policy consultation_addenda_select on public.consultation_addenda
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('consultation.view', facility_id));

revoke all on public.diagnoses, public.medications, public.consultations, public.consultation_diagnoses,
  public.prescriptions, public.prescription_items, public.consultation_addenda from anon;
revoke insert, update, delete on public.diagnoses, public.medications, public.consultations,
  public.consultation_diagnoses, public.prescriptions, public.prescription_items, public.consultation_addenda
  from authenticated;
grant select on public.diagnoses, public.medications, public.consultations, public.consultation_diagnoses,
  public.prescriptions, public.prescription_items, public.consultation_addenda to authenticated;

-- Journal d'audit : le contenu clinique n'y est visible qu'avec consultation.view.
drop policy audit_logs_select on public.audit_logs;
create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_scoped_permission('audit.view', facility_id)
         and (module not in ('patient', 'queue') or (select app.has_permission('patient.view')))
         and (module <> 'vitals' or app.has_scoped_permission('vitals.view', facility_id))
         and (module <> 'billing' or app.has_scoped_permission('billing.view', facility_id))
         and (table_name <> 'payments' or app.has_scoped_permission('payment.view', facility_id))
         and (module <> 'consultation' or app.has_scoped_permission('consultation.view', facility_id)));

-- -----------------------------------------------------------------------------
-- Aides internes
-- -----------------------------------------------------------------------------

-- Consultation verrouillée, avec contrôle d'organisation, d'établissement et de permission.
create or replace function app.lock_consultation(p_consultation_id uuid, p_permission text, p_denied text)
returns public.consultations
language plpgsql
set search_path = ''
as $$
declare
  v_row public.consultations;
begin
  select c.* into v_row from public.consultations c
  where c.id = p_consultation_id and c.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Cette consultation est introuvable.' using errcode = 'P0002';
  end if;
  if v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission(p_permission, v_row.facility_id) then
    raise exception '%', p_denied using errcode = '42501';
  end if;
  select c.* into v_row from public.consultations c where c.id = p_consultation_id for update;
  return v_row;
end;
$$;
revoke all on function app.lock_consultation(uuid, text, text) from public;

-- Texte facultatif : nettoyé, longueur maximale contrôlée avec un message clair.
create or replace function app.optional_text(p_text text, p_max integer, p_label text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  if length(coalesce(p_text, '')) > p_max then
    raise exception '% : % caractères au plus.', p_label, p_max using errcode = '22023';
  end if;
  return app.clean_text(p_text);
end;
$$;
revoke all on function app.optional_text(text, integer, text) from public;

-- Texte facultatif lu dans un objet JSON : refuse un nombre, un objet ou une liste.
create or replace function app.json_text(p_obj jsonb, p_key text, p_max integer, p_label text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  if coalesce(jsonb_typeof(p_obj -> p_key), 'null') not in ('string', 'null') then
    raise exception '% : texte attendu.', p_label using errcode = '22023';
  end if;
  return app.optional_text(p_obj ->> p_key, p_max, p_label);
end;
$$;
revoke all on function app.json_text(jsonb, text, integer, text) from public;

-- Identifiant facultatif lu dans un objet JSON (texte au format uuid, ou absent).
create or replace function app.json_uuid(p_obj jsonb, p_key text, p_label text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  if coalesce(jsonb_typeof(p_obj -> p_key), 'null') = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_obj -> p_key) <> 'string' then
    raise exception '% invalide.', p_label using errcode = '22023';
  end if;
  -- Chaîne vide (liste déroulante sans choix) = absent.
  if btrim(p_obj ->> p_key) = '' then
    return null;
  end if;
  return (p_obj ->> p_key)::uuid;
exception when invalid_text_representation then
  raise exception '% invalide.', p_label using errcode = '22023';
end;
$$;
revoke all on function app.json_uuid(jsonb, text, text) from public;

-- Verrouille la venue d'une consultation (toujours AVANT la consultation, comme
-- complete_ticket et cancel_encounter) et vérifie qu'elle est encore en cours.
-- Ne révèle rien : une consultation inconnue est signalée ensuite par lock_consultation.
create or replace function app.lock_consultation_encounter(p_consultation_id uuid)
returns public.encounters
language plpgsql
set search_path = ''
as $$
declare
  v_encounter public.encounters;
begin
  select e.* into v_encounter from public.encounters e
  where e.id = (select c.encounter_id from public.consultations c
                where c.id = p_consultation_id and c.organization_id = app.current_organization_id())
  for update;
  return v_encounter;
end;
$$;
revoke all on function app.lock_consultation_encounter(uuid) from public;

-- -----------------------------------------------------------------------------
-- start_consultation : le médecin a appelé le patient (ticket « pris en charge » au poste
-- Consultation) ; ouvre le brouillon de la venue, ou rend celui qui existe déjà.
-- -----------------------------------------------------------------------------
create or replace function public.start_consultation(p_ticket_id uuid)
returns public.consultations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket    public.queue_tickets;
  v_encounter public.encounters;
  v_row       public.consultations;
  v_author    text;
begin
  -- Même ordre de verrouillage que complete_ticket : venue, puis ticket.
  select e.* into v_encounter from public.encounters e
  where e.id = (select t.encounter_id from public.queue_tickets t
                where t.id = p_ticket_id and t.organization_id = app.current_organization_id())
  for update;
  v_ticket := app.lock_ticket_for_service(p_ticket_id);
  if not exists (select 1 from public.queues q where q.id = v_ticket.queue_id
                 and q.serve_permission = 'consultation.create') then
    raise exception 'Ce ticket n''est pas celui du poste de consultation.' using errcode = '22023';
  end if;
  if v_ticket.status <> 'IN_SERVICE' then
    raise exception 'Indiquez d''abord que le patient est présent.' using errcode = '22023';
  end if;

  -- Consultation déjà ouverte : on la rend (le médecin doit pouvoir finir de documenter
  -- les soins, même si le patient est décédé pendant la venue).
  select c.* into v_row from public.consultations c where c.encounter_id = v_encounter.id for update;
  if found then
    if v_row.status = 'DRAFT' and v_row.doctor_id <> auth.uid() then
      select p.display_name into v_author from public.profiles p where p.id = v_row.doctor_id;
      raise exception 'Cette consultation est en cours de rédaction par %. Reprenez-la si ce médecin est absent.',
        coalesce(v_author, 'un autre médecin') using errcode = '22023';
    end if;
    return v_row;
  end if;

  -- Nouvelle consultation : venue en cours et patient vivant.
  if v_encounter.status <> 'OPEN' then
    raise exception 'Cette venue est terminée ou annulée.' using errcode = '22023';
  end if;
  if exists (select 1 from public.patients p where p.id = v_ticket.patient_id and p.status = 'DECEASED') then
    raise exception 'Ce patient est enregistré comme décédé.' using errcode = '22023';
  end if;

  insert into public.consultations (organization_id, facility_id, patient_id, encounter_id, doctor_id, reason)
  values (v_encounter.organization_id, v_encounter.facility_id, v_encounter.patient_id, v_encounter.id,
          auth.uid(), v_encounter.reason)
  returning * into v_row;

  perform app.emit_event('consultation.started', 'consultation', v_row.id, v_row.facility_id,
                         jsonb_build_object('encounter_id', v_encounter.id));
  return v_row;
end;
$$;
comment on function public.start_consultation is 'Ouvre (ou rend) le brouillon de consultation de la venue du ticket (consultation.create).';

-- -----------------------------------------------------------------------------
-- take_over_consultation : un médecin reprend le brouillon d'un confrère absent (motif obligatoire).
-- -----------------------------------------------------------------------------
create or replace function public.take_over_consultation(p_consultation_id uuid, p_reason text)
returns public.consultations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row       public.consultations;
  v_encounter public.encounters;
  v_previous  uuid;
  v_reason    text;
begin
  v_encounter := app.lock_consultation_encounter(p_consultation_id);
  v_row := app.lock_consultation(p_consultation_id, 'consultation.create',
                                 'Vous n''avez pas le droit de rédiger une consultation.');
  if v_row.status <> 'DRAFT' then
    raise exception 'Cette consultation est signée : ajoutez un avenant.' using errcode = '22023';
  end if;
  if v_encounter.status <> 'OPEN' then
    raise exception 'Cette venue est terminée ou annulée : la consultation ne peut plus être modifiée.'
      using errcode = '22023';
  end if;
  if v_row.doctor_id = auth.uid() then
    raise exception 'Vous rédigez déjà cette consultation.' using errcode = '22023';
  end if;
  v_reason := app.clean_text(p_reason);
  if v_reason is null or length(v_reason) > 200 then
    raise exception 'Indiquez pourquoi vous reprenez cette consultation (200 caractères au plus).' using errcode = '22023';
  end if;
  v_previous := v_row.doctor_id;
  update public.consultations set doctor_id = auth.uid(), takeover_reason = v_reason
  where id = v_row.id returning * into v_row;
  update public.prescriptions set prescriber_id = auth.uid() where consultation_id = v_row.id;
  -- Le motif (texte libre) reste dans la consultation, lisible des seuls soignants.
  perform app.emit_event('consultation.taken_over', 'consultation', v_row.id, v_row.facility_id,
                         jsonb_build_object('previous_doctor_id', v_previous));
  return v_row;
end;
$$;
comment on function public.take_over_consultation is 'Reprise du brouillon d''un confrère absent (consultation.create), motif obligatoire.';

-- -----------------------------------------------------------------------------
-- save_consultation_draft : enregistre TOUT le brouillon (l'écran envoie toujours la saisie
-- complète) : texte, diagnostics, ordonnance. Seul l'auteur ; refus 40001 si modifié entre-temps.
-- p_diagnoses : [{"diagnosis_id": uuid | "free_text": text, "diagnosis_type": "PRIMARY"|"SECONDARY", "notes"?}]
-- p_items     : [{"medication_id": uuid | "free_text": text, "dosage", "frequency", "route",
--                 "duration", "quantity", "instructions"}]
-- -----------------------------------------------------------------------------
create or replace function public.save_consultation_draft(
  p_consultation_id          uuid,
  p_expected_updated_at      timestamptz,
  p_reason                   text  default null,
  p_clinical_notes           text  default null,
  p_treatment_plan           text  default null,
  p_follow_up_date           date  default null,
  p_diagnoses                jsonb default '[]'::jsonb,
  p_items                    jsonb default '[]'::jsonb,
  p_prescription_instructions text default null
)
returns public.consultations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row          public.consultations;
  v_encounter    public.encounters;
  v_today        date;
  v_diag         jsonb;
  v_item         jsonb;
  v_pos          smallint := 0;
  v_primary      integer := 0;
  v_seen         text[] := array[]::text[];
  v_key          text;
  v_diag_id      uuid;
  v_med_id       uuid;
  v_free         text;
  v_type         text;
  v_prescription public.prescriptions;
  v_instructions text;
begin
  v_encounter := app.lock_consultation_encounter(p_consultation_id);
  v_row := app.lock_consultation(p_consultation_id, 'consultation.create',
                                 'Vous n''avez pas le droit de rédiger une consultation.');
  if v_row.status <> 'DRAFT' then
    raise exception 'Cette consultation est signée : ajoutez un avenant.' using errcode = '22023';
  end if;
  if v_encounter.status <> 'OPEN' then
    raise exception 'Cette venue est terminée ou annulée : la consultation ne peut plus être modifiée.'
      using errcode = '22023';
  end if;
  if v_row.doctor_id <> auth.uid() then
    raise exception 'Cette consultation est rédigée par un autre médecin : reprenez-la d''abord.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette consultation a été modifiée entre-temps (autre onglet ou autre poste). Rechargez-la.'
      using errcode = '40001';
  end if;

  v_today := app.org_today(v_row.organization_id);
  -- Contrôlée seulement si elle change (un vieux brouillon garde sa date déjà passée).
  if p_follow_up_date is not null and p_follow_up_date is distinct from v_row.follow_up_date
     and (p_follow_up_date <= v_today or p_follow_up_date > v_today + 730) then
    raise exception 'La date de contrôle doit être dans les 2 prochaines années.' using errcode = '22023';
  end if;
  v_instructions := app.optional_text(p_prescription_instructions, 1000, 'Consignes de l''ordonnance');

  -- Diagnostics : remplacés en entier.
  if p_diagnoses is null or jsonb_typeof(p_diagnoses) <> 'array' then
    raise exception 'Liste de diagnostics invalide.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_diagnoses) > 10 then
    raise exception 'Dix diagnostics au plus.' using errcode = '22023';
  end if;
  delete from public.consultation_diagnoses where consultation_id = v_row.id;
  for v_diag in select value from jsonb_array_elements(p_diagnoses) loop
    if jsonb_typeof(v_diag) <> 'object' then
      raise exception 'Diagnostic invalide.' using errcode = '22023';
    end if;
    v_pos := v_pos + 1;
    v_diag_id := app.json_uuid(v_diag, 'diagnosis_id', 'Diagnostic');
    v_free := app.json_text(v_diag, 'free_text', 200, 'Diagnostic libre');
    if num_nonnulls(v_diag_id, v_free) <> 1 then
      raise exception 'Chaque diagnostic est soit choisi dans la liste, soit écrit en clair.' using errcode = '22023';
    end if;
    if v_diag_id is not null and not exists (
         select 1 from public.diagnoses d
         where d.id = v_diag_id and d.organization_id = v_row.organization_id and d.is_active) then
      raise exception 'Ce diagnostic n''existe pas dans la liste.' using errcode = '22023';
    end if;
    v_type := coalesce(app.json_text(v_diag, 'diagnosis_type', 20, 'Type de diagnostic'), 'SECONDARY');
    if v_type not in ('PRIMARY', 'SECONDARY') then
      raise exception 'Type de diagnostic invalide.' using errcode = '22023';
    end if;
    if v_type = 'PRIMARY' then
      v_primary := v_primary + 1;
      if v_primary > 1 then
        raise exception 'Un seul diagnostic principal.' using errcode = '22023';
      end if;
    end if;
    v_key := coalesce(v_diag_id::text, lower(v_free));
    if v_key = any (v_seen) then
      raise exception 'Le même diagnostic est saisi deux fois.' using errcode = '22023';
    end if;
    v_seen := v_seen || v_key;
    insert into public.consultation_diagnoses (organization_id, facility_id, consultation_id, diagnosis_id, free_text,
                                               diagnosis_type, position, notes)
    values (v_row.organization_id, v_row.facility_id, v_row.id, v_diag_id, v_free, v_type, v_pos,
            app.json_text(v_diag, 'notes', 500, 'Précision du diagnostic'));
  end loop;

  -- Ordonnance : remplacée en entier ; supprimée si elle n'a plus de ligne.
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Ordonnance invalide.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 20 then
    raise exception 'Vingt médicaments au plus sur une ordonnance.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) = 0 then
    if v_instructions is not null then
      raise exception 'Ajoutez au moins un médicament pour écrire des consignes d''ordonnance.' using errcode = '22023';
    end if;
    delete from public.prescriptions where consultation_id = v_row.id;
  else
    insert into public.prescriptions (organization_id, facility_id, patient_id, consultation_id, prescriber_id,
                                      instructions)
    values (v_row.organization_id, v_row.facility_id, v_row.patient_id, v_row.id, auth.uid(), v_instructions)
    on conflict (consultation_id) do update set instructions = excluded.instructions,
                                                prescriber_id = excluded.prescriber_id
    returning * into v_prescription;
    delete from public.prescription_items where prescription_id = v_prescription.id;
    v_pos := 0;
    for v_item in select value from jsonb_array_elements(p_items) loop
      if jsonb_typeof(v_item) <> 'object' then
        raise exception 'Ligne d''ordonnance invalide.' using errcode = '22023';
      end if;
      v_pos := v_pos + 1;
      v_med_id := app.json_uuid(v_item, 'medication_id', 'Médicament');
      v_free := app.json_text(v_item, 'free_text', 200, 'Médicament écrit en clair');
      if num_nonnulls(v_med_id, v_free) <> 1 then
        raise exception 'Chaque ligne d''ordonnance a un médicament, choisi dans la liste ou écrit en clair.'
          using errcode = '22023';
      end if;
      if v_med_id is not null and not exists (
           select 1 from public.medications m
           where m.id = v_med_id and m.organization_id = v_row.organization_id and m.is_active) then
        raise exception 'Ce médicament n''existe pas dans la liste.' using errcode = '22023';
      end if;
      insert into public.prescription_items (organization_id, facility_id, prescription_id, line_number, medication_id,
                                             free_text, dosage, frequency, route, duration, quantity, instructions)
      values (v_row.organization_id, v_row.facility_id, v_prescription.id, v_pos, v_med_id, v_free,
              app.json_text(v_item, 'dosage', 100, 'Dose'),
              app.json_text(v_item, 'frequency', 100, 'Fréquence'),
              app.json_text(v_item, 'route', 50, 'Voie'),
              app.json_text(v_item, 'duration', 50, 'Durée'),
              app.json_text(v_item, 'quantity', 50, 'Quantité'),
              app.json_text(v_item, 'instructions', 200, 'Consigne'));
    end loop;
  end if;

  update public.consultations
  set reason = app.optional_text(p_reason, 500, 'Motif'),
      clinical_notes = app.optional_text(p_clinical_notes, 10000, 'Observation'),
      treatment_plan = app.optional_text(p_treatment_plan, 4000, 'Conduite à tenir'),
      follow_up_date = p_follow_up_date
  where id = v_row.id
  returning * into v_row;
  return v_row;
end;
$$;
comment on function public.save_consultation_draft is 'Enregistre tout le brouillon (texte, diagnostics, ordonnance) ; auteur seulement ; refus 40001 si modifié entre-temps.';

-- -----------------------------------------------------------------------------
-- sign_consultation : signe (motif et diagnostic principal obligatoires), numérote
-- l'ordonnance, et peut terminer le passage au poste dans la même opération.
-- -----------------------------------------------------------------------------
create or replace function public.sign_consultation(
  p_consultation_id     uuid,
  p_expected_updated_at timestamptz,
  p_complete_ticket_id  uuid default null
)
returns public.consultations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row       public.consultations;
  v_encounter public.encounters;
begin
  -- Venue d'abord (même ordre de verrouillage que complete_ticket), puis la consultation.
  v_encounter := app.lock_consultation_encounter(p_consultation_id);
  v_row := app.lock_consultation(p_consultation_id, 'consultation.sign',
                                 'Vous n''avez pas le droit de signer une consultation.');
  if v_row.status <> 'DRAFT' then
    raise exception 'Cette consultation est déjà signée.' using errcode = '22023';
  end if;
  if v_encounter.status <> 'OPEN' then
    raise exception 'Cette venue est terminée ou annulée : la consultation ne peut plus être signée.'
      using errcode = '22023';
  end if;
  if v_row.doctor_id <> auth.uid() then
    raise exception 'Seul le médecin qui rédige la consultation peut la signer.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette consultation a été modifiée entre-temps (autre onglet ou autre poste). Rechargez-la.'
      using errcode = '40001';
  end if;
  if v_row.reason is null then
    raise exception 'Indiquez le motif de la consultation avant de signer.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.consultation_diagnoses d
                 where d.consultation_id = v_row.id and d.diagnosis_type = 'PRIMARY') then
    raise exception 'Indiquez le diagnostic principal avant de signer.' using errcode = '22023';
  end if;
  if p_complete_ticket_id is not null and not exists (
       select 1 from public.queue_tickets t join public.queues q on q.id = t.queue_id
       where t.id = p_complete_ticket_id and t.encounter_id = v_row.encounter_id
         and q.serve_permission = 'consultation.create') then
    raise exception 'Ce ticket ne correspond pas à cette consultation.' using errcode = '22023';
  end if;

  update public.prescriptions
  set status = 'SIGNED', prescription_date = now(),
      prescription_number = app.next_document_number('PRESCRIPTION', facility_id)
  where consultation_id = v_row.id and status = 'DRAFT';

  update public.consultations
  set status = 'SIGNED', signed_at = now(), signed_by = auth.uid()
  where id = v_row.id
  returning * into v_row;

  perform app.emit_event('consultation.signed', 'consultation', v_row.id, v_row.facility_id,
                         jsonb_build_object('encounter_id', v_row.encounter_id));

  -- Fin du passage au poste (mêmes contrôles que « Terminer » dans la file).
  if p_complete_ticket_id is not null then
    perform public.complete_ticket(p_complete_ticket_id);
  end if;
  return v_row;
end;
$$;
comment on function public.sign_consultation is 'Signe la consultation (consultation.sign, auteur seulement), numérote l''ordonnance, peut terminer le passage.';

-- -----------------------------------------------------------------------------
-- add_consultation_addendum : complète ou corrige une consultation signée, sans rien effacer.
-- -----------------------------------------------------------------------------
create or replace function public.add_consultation_addendum(p_consultation_id uuid, p_content text)
returns public.consultation_addenda
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row     public.consultations;
  v_addendum public.consultation_addenda;
  v_content text := app.clean_text(p_content);
begin
  v_row := app.lock_consultation(p_consultation_id, 'consultation.sign',
                                 'Vous n''avez pas le droit d''ajouter un avenant.');
  if v_row.status <> 'SIGNED' then
    raise exception 'Cette consultation n''est pas encore signée : modifiez le brouillon.' using errcode = '22023';
  end if;
  if v_content is null or length(v_content) > 4000 then
    raise exception 'Écrivez l''avenant (4 000 caractères au plus).' using errcode = '22023';
  end if;
  insert into public.consultation_addenda (organization_id, facility_id, consultation_id, author_id, content)
  values (v_row.organization_id, v_row.facility_id, v_row.id, auth.uid(), v_content)
  returning * into v_addendum;
  perform app.emit_event('consultation.addendum_added', 'consultation', v_row.id, v_row.facility_id,
                         jsonb_build_object('addendum_id', v_addendum.id));
  return v_addendum;
end;
$$;
comment on function public.add_consultation_addendum is 'Ajoute un avenant daté à une consultation signée (consultation.sign).';

-- -----------------------------------------------------------------------------
-- complete_ticket (redéfinie) : au poste Consultation, le passage ne se termine qu'une fois
-- la consultation signée (« Consulter » remplace « Terminer »). Reste identique sinon.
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
  end if;
  -- Au poste du médecin, le passage se termine par la signature de la consultation.
  if v_perm = 'consultation.create' then
    perform 1 from public.consultations c
    where c.encounter_id = v_ticket.encounter_id and c.status = 'SIGNED';
    if not found then
      raise exception 'La consultation n''est pas encore signée : utilisez « Consulter ».' using errcode = '22023';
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
-- cancel_encounter (redéfinie) : une venue dont la consultation est signée ne s'annule plus
-- (l'acte médical existe). Un brouillon n'empêche pas l'annulation (patient reparti) ; il
-- ne pourra plus être modifié ni signé (save/sign exigent une venue en cours).
-- -----------------------------------------------------------------------------
create or replace function public.cancel_encounter(p_encounter_id uuid, p_reason text)
returns public.encounters
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_encounter public.encounters;
begin
  select e.* into v_encounter from public.encounters e
  where e.id = p_encounter_id and e.organization_id = app.current_organization_id()
  for update;
  if not found then
    raise exception 'Cette venue est introuvable.' using errcode = 'P0002';
  end if;
  if v_encounter.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('queue.manage', v_encounter.facility_id) then
    raise exception 'Vous n''avez pas le droit d''annuler une venue.' using errcode = '42501';
  end if;
  if v_encounter.status <> 'OPEN' then
    raise exception 'Cette venue est déjà terminée ou annulée.' using errcode = '22023';
  end if;
  -- Une venue payée ne s'annule pas en silence : le remboursement passe d'abord par
  -- le directeur financier (annulation de la facture).
  -- Si la session de caisse est déjà clôturée, la facture ne peut plus être annulée :
  -- la venue s'annule quand même (patient reparti) et un événement le signale.
  if exists (select 1 from public.invoices i join public.cash_sessions s on s.id = i.cash_session_id
             where i.encounter_id = p_encounter_id and i.status = 'PAID' and s.status = 'OPEN') then
    raise exception 'Cette venue a été payée : faites d''abord annuler la facture par le directeur financier.'
      using errcode = '22023';
  end if;
  -- Consultation verrouillée après la venue (même ordre que sign_consultation).
  perform 1 from public.consultations c where c.encounter_id = p_encounter_id for update;
  if exists (select 1 from public.consultations c where c.encounter_id = p_encounter_id and c.status = 'SIGNED') then
    raise exception 'Le médecin a déjà signé la consultation de cette venue : elle ne peut plus être annulée.'
      using errcode = '22023';
  end if;
  if app.clean_text(p_reason) is null then
    raise exception 'Indiquez le motif de l''annulation.' using errcode = '22023';
  end if;
  if length(btrim(p_reason)) > 200 then
    raise exception 'Le motif ne doit pas dépasser 200 caractères.' using errcode = '22023';
  end if;

  update public.queue_tickets set status = 'CANCELLED'
  where encounter_id = p_encounter_id and status in ('WAITING', 'CALLED', 'IN_SERVICE');

  update public.encounters
  set status = 'CANCELLED', closed_at = now(), cancel_reason = btrim(p_reason)
  where id = p_encounter_id
  returning * into v_encounter;

  perform app.emit_event('encounter.cancelled', 'encounter', v_encounter.id, v_encounter.facility_id,
                         jsonb_build_object('paid', exists (select 1 from public.invoices i
                                                            where i.encounter_id = p_encounter_id
                                                              and i.status = 'PAID')));
  return v_encounter;
end;
$$;
comment on function public.cancel_encounter is 'Annule une venue en cours (queue.manage) ; refusée si payée (session ouverte) ou si la consultation est signée.';

revoke all on function
  public.start_consultation(uuid),
  public.take_over_consultation(uuid, text),
  public.save_consultation_draft(uuid, timestamptz, text, text, text, date, jsonb, jsonb, text),
  public.sign_consultation(uuid, timestamptz, uuid),
  public.add_consultation_addendum(uuid, text)
  from public, anon;
grant execute on function
  public.start_consultation(uuid),
  public.take_over_consultation(uuid, text),
  public.save_consultation_draft(uuid, timestamptz, text, text, text, date, jsonb, jsonb, text),
  public.sign_consultation(uuid, timestamptz, uuid),
  public.add_consultation_addendum(uuid, text)
  to authenticated, service_role;
