-- =============================================================================
-- Hospitalisation (1re tranche : la base) — note de conception du 23/12/2026.
--   * chambres et lits, créés par l'administrateur ;
--   * hospitalisation (numéro HOS) : REQUESTED (demandée par un médecin, en liste d'attente ou
--     avec un lit réservé) → ADMITTED (installée dans un lit) → DISCHARGE_ORDERED (sortie
--     décidée et compte rendu signé par un médecin) → DISCHARGED (départ confirmé, lit libéré) ;
--     CANCELLED (demande annulée). Une installation par erreur s'annule dans les 24 h : la demande
--     redevient « en attente » ;
--   * chaque passage dans un lit est une ligne de bed_assignments ; une contrainte d'exclusion
--     interdit deux patients dans le même lit au même moment (dictionnaire v1.1 §40), même en
--     cas d'écritures simultanées ;
--   * un lit libéré passe en nettoyage ; un soignant le remet en service.
-- Écarts assumés avec le dictionnaire (§11, §12, §39 à §42) :
--   * « occupé » et « réservé » ne sont pas des statuts du lit : ils se déduisent des occupations
--     et des demandes (jamais de contradiction) ;
--   * pas de table patient_transfers : un changement de lit est une nouvelle ligne de
--     bed_assignments, avec son motif et son auteur ;
--   * le motif, les remarques et les motifs de changement de lit sont des données médicales : lecture
--     avec hospitalization.view_record ; hospitalization.view ne donne que le tableau des lits ;
--   * le service de l'hospitalisation est celui de la chambre où se trouve le patient.
-- Décisions du 23/12/2026 (note de conception) : l'infirmier ou l'aide-soignant installe le patient
-- (la sage-femme aussi, à la maternité), pas le médecin ; pas d'acompte ; la sortie n'est jamais
-- bloquée par un reste à payer.
-- Écriture uniquement par les fonctions ci-dessous (SECURITY DEFINER). Ordre des verrous :
-- patient, hospitalisation, lits (par identifiant). Les événements ne portent que des identifiants.
-- =============================================================================
create extension if not exists btree_gist with schema extensions;

-- -----------------------------------------------------------------------------
-- Droits et rôle INFIRMIER
-- -----------------------------------------------------------------------------
insert into public.permissions (code, module, action, description) values
  ('hospitalization.view',        'hospitalization', 'view',        'Voir le tableau des lits et qui les occupe'),
  ('hospitalization.view_record', 'hospitalization', 'view_record', 'Lire le dossier d''hospitalisation (motif, historique des lits, compte rendu de sortie)'),
  ('hospitalization.request',     'hospitalization', 'request',     'Demander une hospitalisation et la mettre à jour'),
  ('hospitalization.manage_beds', 'hospitalization', 'manage_beds', 'Réserver un lit, changer de lit, confirmer le départ'),
  ('hospitalization.admit',       'hospitalization', 'admit',       'Installer dans un lit un patient dont l''hospitalisation est demandée'),
  ('hospitalization.clean_beds',  'hospitalization', 'clean_beds',  'Remettre un lit en service après nettoyage'),
  ('hospitalization.discharge',   'hospitalization', 'discharge',   'Décider la sortie et signer le compte rendu');

update public.roles set is_active = true,
  description = 'Soins infirmiers : lits, constantes, soins prescrits, produits de la pharmacie'
where code = 'INFIRMIER';

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('INFIRMIER',           array['patient.view', 'queue.view', 'queue.call', 'vitals.view', 'vitals.create', 'vitals.update',
                                'consultation.view', 'hospitalization.view', 'hospitalization.view_record',
                                'hospitalization.admit', 'hospitalization.manage_beds', 'hospitalization.clean_beds']),
  ('AIDE_SOIGNANT',       array['hospitalization.view', 'hospitalization.admit', 'hospitalization.clean_beds']),
  ('MEDECIN_GENERALISTE', array['hospitalization.view', 'hospitalization.view_record', 'hospitalization.request',
                                'hospitalization.discharge']),
  ('CHIRURGIEN',          array['hospitalization.view', 'hospitalization.view_record', 'hospitalization.request',
                                'hospitalization.discharge']),
  ('GYNECOLOGUE',         array['hospitalization.view', 'hospitalization.view_record', 'hospitalization.request',
                                'hospitalization.discharge']),
  ('SAGE_FEMME',          array['hospitalization.view', 'hospitalization.view_record', 'hospitalization.request',
                                'hospitalization.admit', 'hospitalization.manage_beds', 'hospitalization.clean_beds']),
  ('ANESTHESISTE',        array['hospitalization.view', 'hospitalization.view_record'])
) as v (role_code, codes)
join public.roles r on r.code = v.role_code
cross join lateral unnest(v.codes) as c (code)
join public.permissions p on p.code = c.code
on conflict do nothing;

comment on table public.roles is 'Référentiel des rôles (20 rôles, 16 actifs).';

-- -----------------------------------------------------------------------------
-- Chambres et lits
-- -----------------------------------------------------------------------------
create table public.rooms (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  service_id      uuid         not null references public.services (id),
  code            varchar(20)  not null check (code ~ '^[A-Z0-9][A-Z0-9-]*$'),
  name            varchar(100) not null check (btrim(name) <> ''),
  -- Catégorie : elle fixera le prix de la nuit.
  room_type       varchar(20)  not null check (room_type in ('WARD', 'DOUBLE', 'PRIVATE', 'VIP', 'INTENSIVE_CARE')),
  floor           varchar(30),
  is_active       boolean      not null default true,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint rooms_code_unique unique (facility_id, code),
  constraint rooms_same_facility unique (id, facility_id, organization_id),
  constraint rooms_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.rooms is 'Chambre d''hospitalisation (dictionnaire v1.1 §11), rattachée à un service.';
comment on column public.rooms.room_type is
  'WARD salle commune, DOUBLE chambre à deux lits, PRIVATE chambre individuelle, VIP, INTENSIVE_CARE soins intensifs.';
create index rooms_service_idx on public.rooms (service_id);

create table public.beds (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid         not null references public.organizations (id),
  facility_id       uuid         not null,
  room_id           uuid         not null,
  code              varchar(20)  not null check (code ~ '^[A-Z0-9][A-Z0-9-]*$'),
  bed_type          varchar(20)  not null default 'STANDARD' check (bed_type in ('STANDARD', 'PEDIATRIC', 'INTENSIVE')),
  status            varchar(20)  not null default 'AVAILABLE'
                      check (status in ('AVAILABLE', 'CLEANING', 'MAINTENANCE', 'OUT_OF_SERVICE')),
  status_reason     varchar(300),
  status_changed_at timestamptz,
  status_changed_by uuid         references public.profiles (id),
  created_at        timestamptz  not null default now(),
  created_by        uuid         default auth.uid(),
  updated_at        timestamptz  not null default now(),
  updated_by        uuid,
  constraint beds_code_unique unique (facility_id, code),
  constraint beds_same_facility unique (id, facility_id, organization_id),
  constraint beds_room
    foreign key (room_id, facility_id, organization_id) references public.rooms (id, facility_id, organization_id),
  constraint beds_reason_when_blocked
    check (status not in ('MAINTENANCE', 'OUT_OF_SERVICE') or btrim(coalesce(status_reason, '')) <> '')
);
comment on table public.beds is 'Lit (dictionnaire v1.1 §12). Occupé ou réservé se déduit de bed_assignments et des demandes.';
comment on column public.beds.status is
  'État matériel : AVAILABLE en service, CLEANING à nettoyer, MAINTENANCE en réparation, OUT_OF_SERVICE retiré.';
create index beds_room_idx on public.beds (room_id);

-- -----------------------------------------------------------------------------
-- Hospitalisations
-- -----------------------------------------------------------------------------
create table public.admissions (
  id                      uuid primary key default gen_random_uuid(),
  organization_id         uuid          not null references public.organizations (id),
  facility_id             uuid          not null,
  patient_id              uuid          not null,
  admission_number        varchar(30)   not null,
  status                  varchar(20)   not null default 'REQUESTED'
                            check (status in ('REQUESTED', 'ADMITTED', 'DISCHARGE_ORDERED', 'DISCHARGED', 'CANCELLED')),
  admission_type          varchar(20)   not null check (admission_type in ('SCHEDULED', 'URGENT')),
  -- Service demandé, puis service de la chambre occupée.
  service_id              uuid          not null references public.services (id),
  attending_doctor_id     uuid          not null references public.profiles (id),
  reason                  varchar(500)  not null check (btrim(reason) <> ''),
  notes                   varchar(1000),
  expected_discharge_date date,
  -- Origine éventuelle.
  encounter_id            uuid,
  surgery_id              uuid          references public.surgeries (id),
  delivery_id             uuid          references public.deliveries (id),
  -- Lit réservé, seulement pendant l'attente.
  reserved_bed_id         uuid,
  requested_at            timestamptz   not null default now(),
  requested_by            uuid          not null references public.profiles (id),
  admitted_at             timestamptz,
  admitted_by             uuid          references public.profiles (id),
  discharged_at           timestamptz,
  discharged_by           uuid          references public.profiles (id),
  cancelled_at            timestamptz,
  cancelled_by            uuid          references public.profiles (id),
  cancel_reason           varchar(500),
  created_at              timestamptz   not null default now(),
  created_by              uuid          default auth.uid(),
  updated_at              timestamptz   not null default now(),
  updated_by              uuid,
  constraint admissions_number_unique unique (organization_id, admission_number),
  constraint admissions_same_facility unique (id, facility_id, organization_id),
  constraint admissions_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint admissions_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint admissions_encounter
    foreign key (encounter_id, facility_id, patient_id) references public.encounters (id, facility_id, patient_id),
  constraint admissions_reserved_bed
    foreign key (reserved_bed_id, facility_id, organization_id) references public.beds (id, facility_id, organization_id),
  constraint admissions_one_act check (num_nonnulls(surgery_id, delivery_id) <= 1),
  constraint admissions_reserved_while_waiting check (reserved_bed_id is null or status = 'REQUESTED'),
  constraint admissions_admitted_coherent
    check ((admitted_at is null) = (admitted_by is null)
           and (status not in ('ADMITTED', 'DISCHARGE_ORDERED', 'DISCHARGED') or admitted_at is not null)
           and (status <> 'REQUESTED' or admitted_at is null)),
  constraint admissions_discharged_coherent
    check ((status = 'DISCHARGED') = (discharged_at is not null)
           and (discharged_at is null) = (discharged_by is null)
           and (discharged_at is null or discharged_at >= admitted_at)),
  constraint admissions_cancel_coherent
    check ((status = 'CANCELLED') = (num_nonnulls(cancelled_at, cancelled_by, cancel_reason) = 3))
);
comment on table public.admissions is 'Hospitalisation (numéro HOS, dictionnaire v1.1 §39).';
comment on column public.admissions.status is
  'REQUESTED (en attente d''un lit) → ADMITTED (installé) → DISCHARGE_ORDERED (sortie décidée) → DISCHARGED (parti) ; CANCELLED.';
-- Une seule hospitalisation en cours par patient ; un lit n'est réservé que pour une demande.
create unique index admissions_one_current on public.admissions (patient_id)
  where status in ('REQUESTED', 'ADMITTED', 'DISCHARGE_ORDERED');
create unique index admissions_one_reservation on public.admissions (reserved_bed_id) where reserved_bed_id is not null;
create index admissions_facility_status_idx on public.admissions (facility_id, status, requested_at);
create index admissions_patient_idx on public.admissions (patient_id, requested_at desc);

create table public.bed_assignments (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  admission_id    uuid         not null,
  bed_id          uuid         not null,
  -- Service et catégorie de la chambre, copiés à l'installation (le prix de la nuit en dépend).
  service_id      uuid         not null references public.services (id),
  room_type       varchar(20)  not null check (room_type in ('WARD', 'DOUBLE', 'PRIVATE', 'VIP', 'INTENSIVE_CARE')),
  start_at        timestamptz  not null,
  end_at          timestamptz,
  assigned_by     uuid         not null references public.profiles (id),
  -- Motif d'un changement de lit (vide pour l'installation).
  reason          varchar(500),
  status          varchar(20)  not null default 'ACTIVE' check (status in ('ACTIVE', 'ENDED', 'CANCELLED')),
  -- Installation annulée (undo_admission).
  cancel_reason   varchar(500),
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint bed_assignments_admission
    foreign key (admission_id, facility_id, organization_id) references public.admissions (id, facility_id, organization_id),
  constraint bed_assignments_bed
    foreign key (bed_id, facility_id, organization_id) references public.beds (id, facility_id, organization_id),
  constraint bed_assignments_period check (end_at is null or end_at > start_at),
  constraint bed_assignments_cancel_reason check ((status = 'CANCELLED') = (cancel_reason is not null)),
  constraint bed_assignments_status_coherent
    check ((status <> 'ACTIVE' or end_at is null) and (status <> 'ENDED' or end_at is not null)),
  -- Jamais deux patients dans le même lit au même moment…
  constraint bed_assignments_no_overlap
    exclude using gist (bed_id with =, tstzrange(start_at, end_at) with &&) where (status <> 'CANCELLED'),
  -- … ni un patient dans deux lits.
  constraint bed_assignments_one_bed
    exclude using gist (admission_id with =, tstzrange(start_at, end_at) with &&) where (status <> 'CANCELLED')
);
comment on table public.bed_assignments is
  'Occupation d''un lit (dictionnaire v1.1 §40) ; un changement de lit ferme la ligne en cours et en ouvre une autre.';
create index bed_assignments_admission_idx on public.bed_assignments (admission_id, start_at);

-- Compte rendu de sortie, signé par un médecin (il décide la sortie).
create table public.discharges (
  id                     uuid primary key default gen_random_uuid(),
  organization_id        uuid          not null references public.organizations (id),
  facility_id            uuid          not null,
  admission_id           uuid          not null,
  discharge_type         varchar(20)   not null
                           check (discharge_type in ('HOME', 'TRANSFERRED', 'AGAINST_ADVICE', 'ABSCONDED', 'DECEASED')),
  -- Établissement d'accueil, en cas de transfert.
  destination            varchar(200),
  died_at                timestamptz,
  final_diagnosis        varchar(500)  not null check (btrim(final_diagnosis) <> ''),
  summary                varchar(5000) not null check (btrim(summary) <> ''),
  follow_up_instructions varchar(2000),
  doctor_id              uuid          not null references public.profiles (id),
  signed_at              timestamptz   not null default now(),
  status                 varchar(20)   not null default 'SIGNED' check (status in ('SIGNED', 'REVOKED')),
  revoked_at             timestamptz,
  revoked_by             uuid          references public.profiles (id),
  revoke_reason          varchar(500),
  created_at             timestamptz   not null default now(),
  created_by             uuid          default auth.uid(),
  updated_at             timestamptz   not null default now(),
  updated_by             uuid,
  constraint discharges_same_facility unique (id, facility_id, organization_id),
  constraint discharges_admission
    foreign key (admission_id, facility_id, organization_id) references public.admissions (id, facility_id, organization_id),
  constraint discharges_destination check (discharge_type <> 'TRANSFERRED' or btrim(coalesce(destination, '')) <> ''),
  constraint discharges_death check ((discharge_type = 'DECEASED') = (died_at is not null)),
  constraint discharges_revoke_coherent
    check ((status = 'REVOKED') = (num_nonnulls(revoked_at, revoked_by, revoke_reason) = 3))
);
comment on table public.discharges is
  'Décision et compte rendu de sortie (dictionnaire v1.1 §42), signés par un médecin ; REVOKED si la sortie est annulée avant le départ.';
create unique index discharges_one_signed on public.discharges (admission_id) where status = 'SIGNED';

create table public.discharge_addenda (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid          not null references public.organizations (id),
  facility_id     uuid          not null,
  discharge_id    uuid          not null,
  content         varchar(2000) not null check (btrim(content) <> ''),
  author_id       uuid          not null references public.profiles (id),
  created_at      timestamptz   not null default now(),
  created_by      uuid          default auth.uid(),
  constraint discharge_addenda_discharge
    foreign key (discharge_id, facility_id, organization_id) references public.discharges (id, facility_id, organization_id)
);
comment on table public.discharge_addenda is 'Avenant : seule façon de compléter un compte rendu de sortie signé.';
create index discharge_addenda_discharge_idx on public.discharge_addenda (discharge_id, created_at);

-- -----------------------------------------------------------------------------
-- Déclencheurs : numéro HOS, traçabilité, verrous
-- -----------------------------------------------------------------------------
create trigger assign_number before insert on public.admissions
  for each row execute function app.assign_document_number('ADMISSION', 'admission_number');

do $$
declare
  t text;
begin
  foreach t in array array['rooms', 'beds', 'admissions', 'bed_assignments', 'discharges', 'discharge_addenda'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
    if t <> 'discharge_addenda' then
      execute format('create trigger set_updated_at before update on public.%I
                        for each row execute function app.set_updated_at()', t);
    end if;
    -- Chambres et lits : paramétrage, sans donnée de patient.
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(%L)',
                   t, case when t in ('rooms', 'beds') then 'admin' else 'hospitalization' end);
  end loop;
end;
$$;

-- La chambre et son service appartiennent au même établissement.
create or replace function app.check_room_service()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.services s where s.id = new.service_id and s.facility_id = new.facility_id) then
    raise exception 'Ce service n''appartient pas à cet établissement.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function app.check_room_service() from public;
create trigger check_service before insert or update of service_id, facility_id on public.rooms
  for each row execute function app.check_room_service();

-- Verrous en base, quel que soit le chemin : rien ne s'efface ; une hospitalisation terminée ou
-- annulée est figée ; une occupation close ne peut plus qu'être annulée ; un compte rendu signé ne
-- peut plus qu'être annulé (avant le départ) ; un avenant ne change jamais.
create or replace function app.guard_hospitalization()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_free text[] := array['updated_at', 'updated_by'];
begin
  if tg_op in ('DELETE', 'TRUNCATE') then
    raise exception 'Les données d''hospitalisation ne s''effacent pas.' using errcode = '22023';
  end if;
  if tg_table_name = 'admissions' then
    if old.status in ('DISCHARGED', 'CANCELLED') then
      raise exception 'Cette hospitalisation est terminée ou annulée.' using errcode = '22023';
    end if;
    if new.patient_id <> old.patient_id or new.facility_id <> old.facility_id then
      raise exception 'Une hospitalisation ne change ni de patient ni d''établissement.' using errcode = '22023';
    end if;
  elsif tg_table_name = 'bed_assignments' then
    if old.status = 'ACTIVE' then
      v_free := v_free || array['status', 'end_at', 'cancel_reason'];
    elsif old.status = 'ENDED' and new.status = 'CANCELLED' then
      v_free := v_free || array['status', 'cancel_reason'];
    end if;
    if (to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free) then
      raise exception 'Une occupation de lit enregistrée ne se modifie pas.' using errcode = '22023';
    end if;
  elsif tg_table_name = 'discharges' then
    if old.status = 'SIGNED' and new.status = 'REVOKED' then
      v_free := v_free || array['status', 'revoked_at', 'revoked_by', 'revoke_reason'];
    end if;
    if (to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free) then
      raise exception 'Ce compte rendu de sortie est signé : ajoutez un avenant.' using errcode = '22023';
    end if;
  else
    raise exception 'Un avenant ne se modifie pas.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_hospitalization() from public;

do $$
declare
  t text;
begin
  foreach t in array array['admissions', 'bed_assignments', 'discharges', 'discharge_addenda'] loop
    execute format('create trigger guard_hospitalization before update or delete on public.%I
                      for each row execute function app.guard_hospitalization()', t);
    execute format('create trigger guard_truncate before truncate on public.%I
                      for each statement execute function app.guard_hospitalization()', t);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Lecture
-- -----------------------------------------------------------------------------
alter table public.rooms enable row level security;
alter table public.beds enable row level security;
alter table public.admissions enable row level security;
alter table public.bed_assignments enable row level security;
alter table public.discharges enable row level security;
alter table public.discharge_addenda enable row level security;

create policy rooms_select on public.rooms
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and facility_id in (select app.current_facility_ids()));
create policy beds_select on public.beds
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and facility_id in (select app.current_facility_ids()));
create policy admissions_select on public.admissions
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('hospitalization.view_record', facility_id));
create policy bed_assignments_select on public.bed_assignments
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('hospitalization.view_record', facility_id));
create policy discharges_select on public.discharges
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('hospitalization.view_record', facility_id));
create policy discharge_addenda_select on public.discharge_addenda
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('hospitalization.view_record', facility_id));

revoke all on public.rooms, public.beds, public.admissions, public.bed_assignments, public.discharges,
  public.discharge_addenda from anon;
revoke insert, update, delete, truncate, references, trigger, maintain on public.rooms, public.beds, public.admissions,
  public.bed_assignments, public.discharges, public.discharge_addenda from authenticated;
grant select on public.rooms, public.beds, public.admissions, public.bed_assignments, public.discharges,
  public.discharge_addenda to authenticated;

-- Journal d'audit (sinon identique à 20261219000100).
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
         and (module <> 'hospitalization' or app.has_scoped_permission('hospitalization.view_record', facility_id)));

-- -----------------------------------------------------------------------------
-- Aides internes
-- -----------------------------------------------------------------------------

-- Hospitalisation verrouillée (patient d'abord), après contrôle de l'établissement et d'une des
-- permissions demandées. Sans accès au module : même réponse que pour un dossier inexistant.
create or replace function app.lock_admission(p_admission_id uuid, p_permissions text[], p_denied text,
                                              p_expected_updated_at timestamptz)
returns public.admissions
language plpgsql
set search_path = ''
as $$
declare
  v_row public.admissions;
begin
  select a.* into v_row from public.admissions a
  where a.id = p_admission_id and a.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('hospitalization.view', v_row.facility_id) then
    raise exception 'Cette hospitalisation est introuvable.' using errcode = 'P0002';
  end if;
  if not exists (select 1 from unnest(p_permissions) c (code) where app.has_permission(c.code, v_row.facility_id)) then
    raise exception '%', p_denied using errcode = '42501';
  end if;
  perform 1 from public.patients p where p.id = v_row.patient_id for no key update;
  select a.* into v_row from public.admissions a where a.id = p_admission_id for update;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette hospitalisation a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  return v_row;
end;
$$;
revoke all on function app.lock_admission(uuid, text[], text, timestamptz) from public;

-- Motif obligatoire, 500 caractères au plus.
create or replace function app.hospitalization_reason(p_reason text, p_max integer default 500)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_reason text := app.optional_text(p_reason, p_max, 'Motif');
begin
  if v_reason is null then
    raise exception 'Indiquez le motif.' using errcode = '22023';
  end if;
  return v_reason;
end;
$$;
revoke all on function app.hospitalization_reason(text, integer) from public;

-- Verrouille un lit et vérifie qu'il peut recevoir (ou être réservé pour) cette hospitalisation.
create or replace function app.lock_free_bed(p_bed_id uuid, p_admission public.admissions)
returns public.beds
language plpgsql
set search_path = ''
as $$
declare
  v_bed public.beds;
begin
  select b.* into v_bed from public.beds b
  where b.id = p_bed_id and b.facility_id = p_admission.facility_id
  for update;
  if not found or not exists (select 1 from public.rooms r where r.id = v_bed.room_id and r.is_active) then
    raise exception 'Choisissez un lit de l''établissement.' using errcode = '22023';
  end if;
  if exists (select 1 from public.bed_assignments ba where ba.bed_id = v_bed.id and ba.status = 'ACTIVE') then
    raise exception 'Ce lit est occupé.' using errcode = '22023';
  end if;
  if exists (select 1 from public.admissions a where a.reserved_bed_id = v_bed.id and a.id <> p_admission.id) then
    raise exception 'Ce lit est réservé pour un autre patient.' using errcode = '22023';
  end if;
  if v_bed.status = 'CLEANING' then
    raise exception 'Ce lit n''est pas encore nettoyé.' using errcode = '22023';
  elsif v_bed.status <> 'AVAILABLE' then
    raise exception 'Ce lit est hors service.' using errcode = '22023';
  end if;
  return v_bed;
end;
$$;
revoke all on function app.lock_free_bed(uuid, public.admissions) from public;

-- Ouvre une occupation (le lit est déjà verrouillé et libre).
create or replace function app.open_bed_assignment(p_admission public.admissions, p_bed public.beds, p_at timestamptz,
                                                   p_reason text)
returns public.bed_assignments
language plpgsql
set search_path = ''
as $$
declare
  v_room public.rooms;
  v_row  public.bed_assignments;
begin
  select r.* into v_room from public.rooms r where r.id = p_bed.room_id;
  insert into public.bed_assignments (organization_id, facility_id, admission_id, bed_id, service_id, room_type,
                                      start_at, assigned_by, reason)
  values (p_admission.organization_id, p_admission.facility_id, p_admission.id, p_bed.id, v_room.service_id,
          v_room.room_type, p_at, auth.uid(), p_reason)
  returning * into v_row;
  return v_row;
exception when exclusion_violation then
  raise exception 'À cette heure, ce lit était encore occupé par un autre patient. Corrigez l''heure.'
    using errcode = '22023';
end;
$$;
revoke all on function app.open_bed_assignment(public.admissions, public.beds, timestamptz, text) from public;

-- Ferme l'occupation en cours et envoie le lit au nettoyage.
create or replace function app.close_bed_assignment(p_admission_id uuid, p_at timestamptz)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_row public.bed_assignments;
begin
  select ba.* into v_row from public.bed_assignments ba
  where ba.admission_id = p_admission_id and ba.status = 'ACTIVE'
  for update;
  if not found then
    raise exception 'Ce patient n''occupe aucun lit.' using errcode = '22023';
  end if;
  if p_at <= v_row.start_at then
    raise exception 'L''heure doit être après l''installation dans le lit actuel.' using errcode = '22023';
  end if;
  update public.bed_assignments set status = 'ENDED', end_at = p_at where id = v_row.id;
  update public.beds
  set status = 'CLEANING', status_reason = null, status_changed_at = now(), status_changed_by = auth.uid()
  where id = v_row.bed_id;
end;
$$;
revoke all on function app.close_bed_assignment(uuid, timestamptz) from public;

-- Raison qui empêche d'annuler une installation faite par erreur (vide = annulable). Les tranches
-- suivantes (soins, facturation) la complètent.
create or replace function app.admission_cancel_blocker(p_admission_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case
           when exists (select 1 from public.discharges d where d.admission_id = p_admission_id)
             then 'Un compte rendu de sortie a déjà été signé pour cette hospitalisation.'
           when exists (select 1 from public.admissions a join public.patients p on p.id = a.patient_id
                        where a.id = p_admission_id and p.status = 'DECEASED')
             then 'Ce patient est enregistré comme décédé : le médecin signe la sortie.'
         end
$$;
revoke all on function app.admission_cancel_blocker(uuid) from public;

-- Heure passée, jamais après maintenant (la tolérance de past_time couvre l'horloge du poste).
create or replace function app.stay_time(p_at timestamptz, p_max_age interval, p_label text)
returns timestamptz
language sql
stable
set search_path = ''
as $$ select least(app.past_time(p_at, p_max_age, p_label), now()) $$;
revoke all on function app.stay_time(timestamptz, interval, text) from public;

-- Un patient en salle d'opération ou de naissance ne sort pas : ces modules terminent d'abord leur geste
-- (un décès y est déclaré là-bas, ce qui clôt aussi leurs dossiers).
create or replace function app.check_not_in_theatre(p_patient_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if exists (select 1 from public.surgeries s where s.patient_id = p_patient_id and s.status = 'IN_PROGRESS') then
    raise exception 'Ce patient est en salle d''opération : terminez d''abord l''intervention au bloc.'
      using errcode = '22023';
  end if;
  if exists (select 1 from public.deliveries d where d.patient_id = p_patient_id and d.status = 'IN_LABOR') then
    raise exception 'Cette patiente est en salle de naissance : terminez d''abord en maternité.' using errcode = '22023';
  end if;
end;
$$;
revoke all on function app.check_not_in_theatre(uuid) from public;

-- Contrôles communs de la demande et de sa mise à jour.
create or replace function app.check_admission_fields(p_facility_id uuid, p_type text, p_service_id uuid,
                                                      p_doctor_id uuid, p_reason text, p_expected_date date)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_type is null or p_type not in ('SCHEDULED', 'URGENT') then
    raise exception 'Indiquez si l''hospitalisation est programmée ou urgente.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.services s
                 where s.id = p_service_id and s.facility_id = p_facility_id and s.is_active
                   and exists (select 1 from public.rooms r where r.service_id = s.id and r.is_active)) then
    raise exception 'Choisissez un service qui a des chambres.' using errcode = '22023';
  end if;
  if p_doctor_id is null or not app.user_has_permission(p_doctor_id, 'hospitalization.discharge', p_facility_id) then
    raise exception 'Choisissez le médecin responsable.' using errcode = '22023';
  end if;
  if app.optional_text(p_reason, 500, 'Motif') is null then
    raise exception 'Indiquez le motif de l''hospitalisation.' using errcode = '22023';
  end if;
  if p_expected_date is not null
     and p_expected_date not between app.org_today(app.current_organization_id())
                                 and app.org_today(app.current_organization_id()) + 365 then
    raise exception 'La date prévue de sortie doit être entre aujourd''hui et un an.' using errcode = '22023';
  end if;
end;
$$;
revoke all on function app.check_admission_fields(uuid, text, uuid, uuid, text, date) from public;

-- =============================================================================
-- Parcours
-- =============================================================================

-- request_admission : un médecin (ou une sage-femme) demande l'hospitalisation d'un patient.
create or replace function public.request_admission(
  p_patient_id              uuid,
  p_facility_id             uuid,
  p_service_id              uuid,
  p_admission_type          text,
  p_reason                  text,
  p_attending_doctor_id     uuid,
  p_expected_discharge_date date default null,
  p_notes                   text default null,
  p_encounter_id            uuid default null,
  p_surgery_id              uuid default null,
  p_delivery_id             uuid default null
)
returns public.admissions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.current_organization_id();
  v_patient public.patients;
  v_row     public.admissions;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('hospitalization.request', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de demander une hospitalisation.' using errcode = '42501';
  end if;
  -- L'intervention avant le patient, comme au bloc (sinon interblocage avec un décès en salle).
  if p_surgery_id is not null then
    perform 1 from public.surgeries s where s.id = p_surgery_id and s.organization_id = v_org for key share;
  end if;
  select p.* into v_patient from public.patients p
  where p.id = p_patient_id and p.organization_id = v_org
  for no key update;
  if not found then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;
  if v_patient.status = 'DECEASED' then
    raise exception 'Ce patient est enregistré comme décédé.' using errcode = '22023';
  end if;
  if exists (select 1 from public.admissions a
             where a.patient_id = v_patient.id and a.facility_id <> p_facility_id
               and a.status in ('REQUESTED', 'ADMITTED', 'DISCHARGE_ORDERED')) then
    raise exception 'Ce patient a une hospitalisation en cours dans un autre établissement.' using errcode = '22023';
  end if;
  if exists (select 1 from public.admissions a
             where a.patient_id = v_patient.id and a.status in ('REQUESTED', 'ADMITTED', 'DISCHARGE_ORDERED')) then
    raise exception 'Ce patient a déjà une hospitalisation en cours ou demandée.' using errcode = '22023';
  end if;
  perform app.check_admission_fields(p_facility_id, p_admission_type, p_service_id, p_attending_doctor_id, p_reason,
                                     p_expected_discharge_date);
  if num_nonnulls(p_surgery_id, p_delivery_id) > 1 then
    raise exception 'Indiquez une seule origine : intervention ou accouchement.' using errcode = '22023';
  end if;
  if p_encounter_id is not null and not exists (
       select 1 from public.encounters e
       where e.id = p_encounter_id and e.patient_id = v_patient.id and e.facility_id = p_facility_id
         and e.status <> 'CANCELLED') then
    raise exception 'Cette venue ne correspond pas à ce patient.' using errcode = '22023';
  end if;
  if p_surgery_id is not null and not exists (
       select 1 from public.surgeries s
       where s.id = p_surgery_id and s.patient_id = v_patient.id and s.facility_id = p_facility_id
         and s.status <> 'CANCELLED') then
    raise exception 'Cette intervention ne correspond pas à ce patient.' using errcode = '22023';
  end if;
  if p_delivery_id is not null and not exists (
       select 1 from public.deliveries d
       where d.id = p_delivery_id and d.patient_id = v_patient.id and d.facility_id = p_facility_id
         and d.status <> 'CANCELLED') then
    raise exception 'Cet accouchement ne correspond pas à cette patiente.' using errcode = '22023';
  end if;

  insert into public.admissions (organization_id, facility_id, patient_id, admission_type, service_id,
                                 attending_doctor_id, reason, notes, expected_discharge_date, encounter_id,
                                 surgery_id, delivery_id, requested_by)
  values (v_org, p_facility_id, v_patient.id, p_admission_type, p_service_id, p_attending_doctor_id,
          app.clean_text(p_reason), app.optional_text(p_notes, 1000, 'Remarques'), p_expected_discharge_date,
          p_encounter_id, p_surgery_id, p_delivery_id, auth.uid())
  returning * into v_row;
  perform app.emit_event('admission.requested', 'admission', v_row.id, v_row.facility_id,
                         jsonb_build_object('patient_id', v_row.patient_id, 'service_id', v_row.service_id));
  return v_row;
end;
$$;
comment on function public.request_admission is 'Demande une hospitalisation (hospitalization.request) ; une seule en cours par patient.';

-- update_admission : motif, médecin responsable, date prévue ; le service seulement avant l'installation.
create or replace function public.update_admission(
  p_admission_id            uuid,
  p_expected_updated_at     timestamptz,
  p_service_id              uuid,
  p_admission_type          text,
  p_reason                  text,
  p_attending_doctor_id     uuid,
  p_expected_discharge_date date,
  p_notes                   text
)
returns public.admissions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.admissions;
begin
  v_row := app.lock_admission(p_admission_id, array['hospitalization.request'],
                              'Vous n''avez pas le droit de modifier une hospitalisation.', p_expected_updated_at);
  if v_row.status not in ('REQUESTED', 'ADMITTED') then
    raise exception 'La sortie est décidée ou l''hospitalisation est terminée.' using errcode = '22023';
  end if;
  if v_row.status = 'ADMITTED' and p_service_id is distinct from v_row.service_id then
    raise exception 'Pour changer de service, changez le patient de lit.' using errcode = '22023';
  end if;
  perform app.check_admission_fields(v_row.facility_id, p_admission_type, p_service_id, p_attending_doctor_id, p_reason,
                                     -- Une date déjà enregistrée et dépassée peut rester.
                                     nullif(p_expected_discharge_date, v_row.expected_discharge_date));
  update public.admissions
  set service_id = p_service_id, admission_type = p_admission_type, reason = app.clean_text(p_reason),
      attending_doctor_id = p_attending_doctor_id, expected_discharge_date = p_expected_discharge_date,
      notes = app.optional_text(p_notes, 1000, 'Remarques')
  where id = v_row.id
  returning * into v_row;
  perform app.emit_event('admission.updated', 'admission', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.update_admission is 'Met à jour une hospitalisation demandée ou en cours (hospitalization.request).';

-- reserve_bed : réserve un lit pour une demande en attente (p_bed_id vide = libère la réservation).
create or replace function public.reserve_bed(p_admission_id uuid, p_expected_updated_at timestamptz, p_bed_id uuid)
returns public.admissions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.admissions;
begin
  v_row := app.lock_admission(p_admission_id, array['hospitalization.manage_beds'],
                              'Vous n''avez pas le droit de réserver un lit.', p_expected_updated_at);
  if v_row.status <> 'REQUESTED' then
    raise exception 'Un lit se réserve seulement pour une demande en attente.' using errcode = '22023';
  end if;
  if p_bed_id is not null then
    if exists (select 1 from public.patients p where p.id = v_row.patient_id and p.status = 'DECEASED') then
      raise exception 'Ce patient est enregistré comme décédé : annulez la demande.' using errcode = '22023';
    end if;
    perform app.lock_free_bed(p_bed_id, v_row);
  end if;
  update public.admissions set reserved_bed_id = p_bed_id where id = v_row.id returning * into v_row;
  perform app.emit_event('admission.bed_reserved', 'admission', v_row.id, v_row.facility_id,
                         jsonb_build_object('bed_id', p_bed_id));
  return v_row;
end;
$$;
comment on function public.reserve_bed is 'Réserve un lit pour une demande en attente, ou libère la réservation (hospitalization.manage_beds).';

-- admit_patient : installe le patient dans un lit. Ne renvoie pas le dossier : l'aide-soignant, qui installe
-- aussi, ne lit pas le motif.
create or replace function public.admit_patient(p_admission_id uuid, p_expected_updated_at timestamptz, p_bed_id uuid,
                                                p_admitted_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row        public.admissions;
  v_bed        public.beds;
  v_assignment public.bed_assignments;
  v_at         timestamptz;
begin
  v_row := app.lock_admission(p_admission_id, array['hospitalization.admit'],
                              'Vous n''avez pas le droit d''installer un patient.', p_expected_updated_at);
  if v_row.status <> 'REQUESTED' then
    raise exception 'Ce patient est déjà installé, ou la demande est annulée.' using errcode = '22023';
  end if;
  if exists (select 1 from public.patients p where p.id = v_row.patient_id and p.status = 'DECEASED') then
    raise exception 'Ce patient est enregistré comme décédé : annulez la demande.' using errcode = '22023';
  end if;
  v_at := app.stay_time(p_admitted_at, interval '2 days', 'Heure d''installation');
  v_bed := app.lock_free_bed(p_bed_id, v_row);
  v_assignment := app.open_bed_assignment(v_row, v_bed, v_at, null);
  update public.admissions
  set status = 'ADMITTED', admitted_at = v_at, admitted_by = auth.uid(), reserved_bed_id = null,
      service_id = v_assignment.service_id
  where id = v_row.id
  returning * into v_row;
  perform app.emit_event('admission.admitted', 'admission', v_row.id, v_row.facility_id,
                         jsonb_build_object('patient_id', v_row.patient_id, 'bed_id', v_bed.id));
  return jsonb_build_object('id', v_row.id, 'admission_number', v_row.admission_number, 'status', v_row.status,
                            'admitted_at', v_row.admitted_at, 'updated_at', v_row.updated_at);
end;
$$;
comment on function public.admit_patient is 'Installe dans un lit un patient dont l''hospitalisation est demandée (hospitalization.admit).';

-- transfer_patient : change le patient de lit (et de service si la chambre est ailleurs).
create or replace function public.transfer_patient(p_admission_id uuid, p_expected_updated_at timestamptz, p_bed_id uuid,
                                                   p_reason text, p_at timestamptz default null)
returns public.admissions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row        public.admissions;
  v_bed        public.beds;
  v_assignment public.bed_assignments;
  v_old_bed    uuid;
  v_at         timestamptz;
  v_reason     text;
begin
  v_row := app.lock_admission(p_admission_id, array['hospitalization.manage_beds'],
                              'Vous n''avez pas le droit de changer un patient de lit.', p_expected_updated_at);
  if v_row.status not in ('ADMITTED', 'DISCHARGE_ORDERED') then
    raise exception 'Ce patient n''est pas installé dans un lit.' using errcode = '22023';
  end if;
  v_reason := app.hospitalization_reason(p_reason);
  v_at := app.stay_time(p_at, interval '2 days', 'Heure du changement de lit');
  select ba.bed_id into v_old_bed from public.bed_assignments ba
  where ba.admission_id = v_row.id and ba.status = 'ACTIVE';
  if v_old_bed = p_bed_id then
    raise exception 'Le patient est déjà dans ce lit.' using errcode = '22023';
  end if;
  -- Les deux lits, toujours dans le même ordre (deux changements croisés ne se bloquent pas).
  perform 1 from public.beds b where b.id in (v_old_bed, p_bed_id) order by b.id for update;
  v_bed := app.lock_free_bed(p_bed_id, v_row);
  perform app.close_bed_assignment(v_row.id, v_at);
  v_assignment := app.open_bed_assignment(v_row, v_bed, v_at, v_reason);
  -- updated_at change toujours : un autre écran ouvert sur ce dossier doit se recharger.
  update public.admissions set service_id = v_assignment.service_id where id = v_row.id returning * into v_row;
  perform app.emit_event('admission.transferred', 'admission', v_row.id, v_row.facility_id,
                         jsonb_build_object('from_bed_id', v_old_bed, 'to_bed_id', v_bed.id));
  return v_row;
end;
$$;
comment on function public.transfer_patient is 'Change un patient de lit, avec un motif (hospitalization.manage_beds) ; l''ancien lit part au nettoyage.';

-- cancel_admission : annule une demande en attente (et sa réservation).
create or replace function public.cancel_admission(p_admission_id uuid, p_expected_updated_at timestamptz, p_reason text)
returns public.admissions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.admissions;
  v_reason text;
begin
  v_row := app.lock_admission(p_admission_id, array['hospitalization.request', 'hospitalization.manage_beds'],
                              'Vous n''avez pas le droit d''annuler une hospitalisation.', p_expected_updated_at);
  v_reason := app.hospitalization_reason(p_reason);
  if v_row.status <> 'REQUESTED' then
    raise exception 'Seule une demande en attente s''annule : le patient est déjà installé ou parti.' using errcode = '22023';
  end if;
  update public.admissions
  set status = 'CANCELLED', reserved_bed_id = null, cancelled_at = now(), cancelled_by = auth.uid(),
      cancel_reason = v_reason
  where id = v_row.id
  returning * into v_row;
  perform app.emit_event('admission.cancelled', 'admission', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.cancel_admission is 'Annule une demande d''hospitalisation en attente (hospitalization.request ou manage_beds).';

-- undo_admission : installation faite par erreur (mauvais patient, mauvais lit, mauvaise heure) :
-- la demande redevient « en attente ». Dans les 24 h qui suivent la SAISIE, si rien d'autre n'est
-- enregistré ; les occupations sont annulées et le lit repasse au nettoyage.
create or replace function public.undo_admission(p_admission_id uuid, p_expected_updated_at timestamptz, p_reason text)
returns public.admissions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row     public.admissions;
  v_reason  text;
  v_blocker text;
begin
  v_row := app.lock_admission(p_admission_id, array['hospitalization.manage_beds'],
                              'Vous n''avez pas le droit d''annuler une installation.', p_expected_updated_at);
  v_reason := app.hospitalization_reason(p_reason);
  if v_row.status <> 'ADMITTED' then
    raise exception 'Ce patient n''est pas installé, ou sa sortie est décidée.' using errcode = '22023';
  end if;
  v_blocker := app.admission_cancel_blocker(v_row.id);
  if v_blocker is not null then
    raise exception '%', v_blocker using errcode = '22023';
  end if;
  if (select min(ba.created_at) from public.bed_assignments ba
      where ba.admission_id = v_row.id and ba.status <> 'CANCELLED') < now() - interval '24 hours' then
    raise exception 'Une installation s''annule dans les 24 heures. Ensuite, passez par la sortie.' using errcode = '22023';
  end if;
  update public.beds b
  set status = 'CLEANING', status_reason = null, status_changed_at = now(), status_changed_by = auth.uid()
  from public.bed_assignments ba
  where ba.admission_id = v_row.id and ba.status = 'ACTIVE' and b.id = ba.bed_id;
  update public.bed_assignments set status = 'CANCELLED', cancel_reason = v_reason
  where admission_id = v_row.id and status <> 'CANCELLED';
  update public.admissions set status = 'REQUESTED', admitted_at = null, admitted_by = null
  where id = v_row.id
  returning * into v_row;
  perform app.emit_event('admission.admission_undone', 'admission', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.undo_admission is 'Annule une installation faite par erreur, dans les 24 h ; la demande redevient en attente (hospitalization.manage_beds).';

-- order_discharge : un médecin décide la sortie et signe le compte rendu. Le patient garde son lit
-- jusqu'à la confirmation du départ. Un décès passe le dossier du patient à « décédé ».
create or replace function public.order_discharge(
  p_admission_id           uuid,
  p_expected_updated_at    timestamptz,
  p_discharge_type         text,
  p_final_diagnosis        text,
  p_summary                text,
  p_follow_up_instructions text        default null,
  p_destination            text        default null,
  p_died_at                timestamptz default null
)
returns public.discharges
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row         public.admissions;
  v_discharge   public.discharges;
  v_deceased    boolean;
  v_diagnosis   text := app.optional_text(p_final_diagnosis, 500, 'Diagnostic de sortie');
  v_summary     text := app.optional_text(p_summary, 5000, 'Compte rendu');
  v_destination text := app.optional_text(p_destination, 200, 'Établissement d''accueil');
begin
  v_row := app.lock_admission(p_admission_id, array['hospitalization.discharge'],
                              'Seul un médecin décide la sortie.', p_expected_updated_at);
  if v_row.status <> 'ADMITTED' then
    raise exception 'Ce patient n''est pas hospitalisé, ou sa sortie est déjà décidée.' using errcode = '22023';
  end if;
  if p_discharge_type is null
     or p_discharge_type not in ('HOME', 'TRANSFERRED', 'AGAINST_ADVICE', 'ABSCONDED', 'DECEASED') then
    raise exception 'Indiquez le type de sortie.' using errcode = '22023';
  end if;
  if v_diagnosis is null then
    raise exception 'Indiquez le diagnostic de sortie.' using errcode = '22023';
  end if;
  if v_summary is null then
    raise exception 'Rédigez le compte rendu de sortie.' using errcode = '22023';
  end if;
  if p_discharge_type = 'TRANSFERRED' and v_destination is null then
    raise exception 'Indiquez l''établissement d''accueil.' using errcode = '22023';
  end if;
  perform app.check_not_in_theatre(v_row.patient_id);
  select p.status = 'DECEASED' into v_deceased from public.patients p where p.id = v_row.patient_id;
  if v_deceased and p_discharge_type <> 'DECEASED' then
    raise exception 'Ce patient est enregistré comme décédé : choisissez « décès ».' using errcode = '22023';
  end if;
  if p_discharge_type = 'DECEASED' then
    if p_died_at is null then
      raise exception 'Indiquez la date et l''heure du décès.' using errcode = '22023';
    end if;
    if p_died_at > now() + interval '5 minutes' or p_died_at < v_row.admitted_at then
      raise exception 'L''heure du décès doit être entre l''installation et maintenant.' using errcode = '22023';
    end if;
  elsif p_died_at is not null then
    raise exception 'L''heure du décès ne se remplit que pour un décès.' using errcode = '22023';
  end if;

  insert into public.discharges (organization_id, facility_id, admission_id, discharge_type, destination, died_at,
                                 final_diagnosis, summary, follow_up_instructions, doctor_id)
  values (v_row.organization_id, v_row.facility_id, v_row.id, p_discharge_type,
          case when p_discharge_type = 'TRANSFERRED' then v_destination end,
          case when p_died_at > now() then now() else p_died_at end, v_diagnosis, v_summary,
          app.optional_text(p_follow_up_instructions, 2000, 'Consignes de sortie'), auth.uid())
  returning * into v_discharge;
  update public.admissions set status = 'DISCHARGE_ORDERED' where id = v_row.id;
  if p_discharge_type = 'DECEASED' and not v_deceased then
    update public.patients set status = 'DECEASED' where id = v_row.patient_id;
  end if;
  -- Femme enceinte (hors salle de naissance) : sa grossesse en cours se termine avec elle.
  if p_discharge_type = 'DECEASED' then
    update public.pregnancies
    set status = 'ENDED', end_type = 'MATERNAL_DEATH', end_reason = 'Décès pendant l''hospitalisation.',
        ended_at = now(), ended_by = auth.uid()
    where patient_id = v_row.patient_id and status = 'ONGOING';
  end if;
  perform app.emit_event('admission.discharge_ordered', 'admission', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_discharge;
end;
$$;
comment on function public.order_discharge is 'Décide la sortie et signe le compte rendu (hospitalization.discharge) ; un décès met à jour le dossier du patient.';

-- revoke_discharge : la sortie est annulée avant le départ (l'état du patient a changé). Jamais un décès.
create or replace function public.revoke_discharge(p_admission_id uuid, p_expected_updated_at timestamptz, p_reason text)
returns public.admissions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.admissions;
  v_reason text;
begin
  v_row := app.lock_admission(p_admission_id, array['hospitalization.discharge'],
                              'Seul un médecin annule une décision de sortie.', p_expected_updated_at);
  v_reason := app.hospitalization_reason(p_reason);
  if v_row.status <> 'DISCHARGE_ORDERED' then
    raise exception 'Aucune sortie à annuler : elle n''est pas décidée, ou le patient est déjà parti.' using errcode = '22023';
  end if;
  -- Une sortie « vivant » s'annule même si le décès vient d'être déclaré au bloc ou en maternité :
  -- le médecin signe alors la sortie par décès.
  if exists (select 1 from public.discharges d
             where d.admission_id = v_row.id and d.status = 'SIGNED' and d.discharge_type = 'DECEASED') then
    raise exception 'Un décès déclaré ne s''annule pas ici.' using errcode = '22023';
  end if;
  update public.discharges
  set status = 'REVOKED', revoked_at = now(), revoked_by = auth.uid(), revoke_reason = v_reason
  where admission_id = v_row.id and status = 'SIGNED';
  update public.admissions set status = 'ADMITTED' where id = v_row.id returning * into v_row;
  perform app.emit_event('admission.discharge_revoked', 'admission', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.revoke_discharge is 'Annule une décision de sortie avant le départ (hospitalization.discharge) ; jamais un décès.';

-- confirm_departure : le patient a quitté le lit ; l'hospitalisation se termine et le lit part au nettoyage.
create or replace function public.confirm_departure(p_admission_id uuid, p_expected_updated_at timestamptz,
                                                    p_left_at timestamptz default null)
returns public.admissions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.admissions;
  v_at  timestamptz;
begin
  v_row := app.lock_admission(p_admission_id, array['hospitalization.manage_beds'],
                              'Vous n''avez pas le droit de confirmer un départ.', p_expected_updated_at);
  if v_row.status <> 'DISCHARGE_ORDERED' then
    raise exception 'Un médecin doit d''abord décider la sortie.' using errcode = '22023';
  end if;
  perform app.check_not_in_theatre(v_row.patient_id);
  if exists (select 1 from public.patients p join public.discharges d on d.admission_id = v_row.id and d.status = 'SIGNED'
             where p.id = v_row.patient_id and p.status = 'DECEASED' and d.discharge_type <> 'DECEASED') then
    raise exception 'Ce patient est décédé depuis la décision de sortie : le médecin l''annule et signe le décès.'
      using errcode = '22023';
  end if;
  v_at := app.stay_time(p_left_at, interval '30 days', 'Heure de départ');
  if exists (select 1 from public.discharges d
             where d.admission_id = v_row.id and d.status = 'SIGNED' and d.died_at > v_at) then
    raise exception 'Le départ ne peut pas précéder l''heure du décès.' using errcode = '22023';
  end if;
  perform app.close_bed_assignment(v_row.id, v_at);
  update public.admissions
  set status = 'DISCHARGED', discharged_at = v_at, discharged_by = auth.uid()
  where id = v_row.id
  returning * into v_row;
  perform app.emit_event('admission.discharged', 'admission', v_row.id, v_row.facility_id,
                         jsonb_build_object('patient_id', v_row.patient_id));
  return v_row;
end;
$$;
comment on function public.confirm_departure is 'Confirme le départ du patient et libère le lit (hospitalization.manage_beds).';

-- add_discharge_addendum : complète un compte rendu de sortie signé (même après le départ).
create or replace function public.add_discharge_addendum(p_discharge_id uuid, p_content text)
returns public.discharge_addenda
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_discharge public.discharges;
  v_content   text := app.optional_text(p_content, 2000, 'Avenant');
  v_row       public.discharge_addenda;
begin
  select d.* into v_discharge from public.discharges d
  where d.id = p_discharge_id and d.organization_id = app.current_organization_id();
  if not found or v_discharge.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('hospitalization.view_record', v_discharge.facility_id) then
    raise exception 'Ce compte rendu est introuvable.' using errcode = 'P0002';
  end if;
  if not app.has_permission('hospitalization.discharge', v_discharge.facility_id) then
    raise exception 'Seul un médecin complète un compte rendu de sortie.' using errcode = '42501';
  end if;
  select d.* into v_discharge from public.discharges d where d.id = p_discharge_id for update;
  if v_discharge.status <> 'SIGNED' then
    raise exception 'Cette décision de sortie a été annulée.' using errcode = '22023';
  end if;
  if v_content is null then
    raise exception 'Écrivez le texte de l''avenant.' using errcode = '22023';
  end if;
  insert into public.discharge_addenda (organization_id, facility_id, discharge_id, content, author_id)
  values (v_discharge.organization_id, v_discharge.facility_id, v_discharge.id, v_content, auth.uid())
  returning * into v_row;
  perform app.emit_event('discharge.addendum_added', 'discharge', v_discharge.id, v_discharge.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.add_discharge_addendum is 'Ajoute un avenant à un compte rendu de sortie signé (hospitalization.discharge).';

-- =============================================================================
-- Lits
-- =============================================================================

-- set_bed_status : remettre en service (après nettoyage : clean_beds suffit), ou mettre en
-- nettoyage, en maintenance ou hors service (manage_beds ou administrateur). Jamais un lit occupé.
create or replace function public.set_bed_status(p_bed_id uuid, p_expected_updated_at timestamptz, p_status text,
                                                 p_reason text default null)
returns public.beds
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bed    public.beds;
  v_manage boolean;
  v_reason text;
begin
  select b.* into v_bed from public.beds b
  where b.id = p_bed_id and b.organization_id = app.current_organization_id();
  if not found or v_bed.facility_id not in (select app.current_facility_ids()) then
    raise exception 'Ce lit est introuvable.' using errcode = 'P0002';
  end if;
  v_manage := app.has_permission('hospitalization.manage_beds', v_bed.facility_id)
              or app.has_permission('admin.manage_settings', v_bed.facility_id);
  if not v_manage and not app.has_permission('hospitalization.clean_beds', v_bed.facility_id) then
    raise exception 'Vous n''avez pas le droit de changer l''état d''un lit.' using errcode = '42501';
  end if;
  select b.* into v_bed from public.beds b where b.id = p_bed_id for update;
  if p_expected_updated_at is null or v_bed.updated_at <> p_expected_updated_at then
    raise exception 'Ce lit a changé entre-temps. Rechargez.' using errcode = '40001';
  end if;
  if p_status is null or p_status not in ('AVAILABLE', 'CLEANING', 'MAINTENANCE', 'OUT_OF_SERVICE') then
    raise exception 'État du lit inconnu.' using errcode = '22023';
  end if;
  if not v_manage and not (v_bed.status = 'CLEANING' and p_status = 'AVAILABLE') then
    raise exception 'Vous pouvez seulement remettre en service un lit nettoyé.' using errcode = '42501';
  end if;
  if exists (select 1 from public.bed_assignments ba where ba.bed_id = v_bed.id and ba.status = 'ACTIVE') then
    raise exception 'Ce lit est occupé.' using errcode = '22023';
  end if;
  if p_status in ('MAINTENANCE', 'OUT_OF_SERVICE') then
    v_reason := app.hospitalization_reason(p_reason, 300);
    if exists (select 1 from public.admissions a where a.reserved_bed_id = v_bed.id) then
      raise exception 'Ce lit est réservé : libérez d''abord la réservation.' using errcode = '22023';
    end if;
  end if;
  update public.beds
  set status = p_status, status_reason = v_reason, status_changed_at = now(), status_changed_by = auth.uid()
  where id = v_bed.id
  returning * into v_bed;
  perform app.emit_event('bed.status_changed', 'bed', v_bed.id, v_bed.facility_id, jsonb_build_object('status', p_status));
  return v_bed;
end;
$$;
comment on function public.set_bed_status is 'Change l''état matériel d''un lit libre ; un lit nettoyé est remis en service avec hospitalization.clean_beds.';

-- save_room : crée (p_id vide) ou modifie une chambre (admin.manage_settings).
create or replace function public.save_room(
  p_id                  uuid,
  p_facility_id         uuid,
  p_service_id          uuid,
  p_code                text,
  p_name                text,
  p_room_type           text,
  p_floor               text,
  p_is_active           boolean,
  p_expected_updated_at timestamptz default null
)
returns public.rooms
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := upper(app.optional_text(p_code, 20, 'Code'));
  v_name text := app.optional_text(p_name, 100, 'Nom');
  v_row  public.rooms;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('admin.manage_settings', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de gérer les chambres.' using errcode = '42501';
  end if;
  if v_code is null or v_code !~ '^[A-Z0-9][A-Z0-9-]*$' then
    raise exception 'Code de la chambre : lettres sans accent, chiffres et tirets.' using errcode = '22023';
  end if;
  if v_name is null then
    raise exception 'Indiquez le nom de la chambre.' using errcode = '22023';
  end if;
  if p_room_type is null or p_room_type not in ('WARD', 'DOUBLE', 'PRIVATE', 'VIP', 'INTENSIVE_CARE') then
    raise exception 'Choisissez la catégorie de la chambre.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.services s where s.id = p_service_id and s.facility_id = p_facility_id
                 and s.service_type in ('MEDICAL', 'SURGICAL')) then
    raise exception 'Choisissez un service de soins de l''établissement.' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.rooms (organization_id, facility_id, service_id, code, name, room_type, floor, is_active)
    values (app.current_organization_id(), p_facility_id, p_service_id, v_code, v_name, p_room_type,
            app.optional_text(p_floor, 30, 'Étage'), coalesce(p_is_active, true))
    returning * into v_row;
    return v_row;
  end if;
  select r.* into v_row from public.rooms r where r.id = p_id and r.facility_id = p_facility_id for update;
  if not found then
    raise exception 'Cette chambre est introuvable.' using errcode = 'P0002';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette chambre a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  -- Les lits d'abord verrouillés : personne n'y est installé pendant la modification.
  if v_row.service_id <> p_service_id or v_row.room_type <> p_room_type or not coalesce(p_is_active, true) then
    perform 1 from public.beds b where b.room_id = v_row.id order by b.id for update;
    if exists (select 1 from public.beds b where b.room_id = v_row.id
               and (exists (select 1 from public.bed_assignments ba where ba.bed_id = b.id and ba.status = 'ACTIVE')
                    or exists (select 1 from public.admissions a where a.reserved_bed_id = b.id))) then
      raise exception 'Un lit de cette chambre est occupé ou réservé : son service, sa catégorie et son activité ne changent pas.'
        using errcode = '22023';
    end if;
  end if;
  update public.rooms
  set service_id = p_service_id, code = v_code, name = v_name, room_type = p_room_type,
      floor = app.optional_text(p_floor, 30, 'Étage'), is_active = coalesce(p_is_active, true)
  where id = v_row.id
  returning * into v_row;
  return v_row;
exception when unique_violation then
  raise exception 'Ce code de chambre existe déjà.' using errcode = '22023';
end;
$$;
comment on function public.save_room is 'Crée ou modifie une chambre (admin.manage_settings).';

-- save_bed : ajoute un lit à une chambre ou modifie son code et son type (admin.manage_settings).
create or replace function public.save_bed(p_id uuid, p_room_id uuid, p_code text, p_bed_type text,
                                           p_expected_updated_at timestamptz default null)
returns public.beds
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room public.rooms;
  v_code text := upper(app.optional_text(p_code, 20, 'Code'));
  v_row  public.beds;
begin
  select r.* into v_room from public.rooms r
  where r.id = p_room_id and r.organization_id = app.current_organization_id();
  if not found or v_room.facility_id not in (select app.current_facility_ids()) then
    raise exception 'Cette chambre est introuvable.' using errcode = 'P0002';
  end if;
  if not app.has_permission('admin.manage_settings', v_room.facility_id) then
    raise exception 'Vous n''avez pas le droit de gérer les lits.' using errcode = '42501';
  end if;
  if v_code is null or v_code !~ '^[A-Z0-9][A-Z0-9-]*$' then
    raise exception 'Code du lit : lettres sans accent, chiffres et tirets.' using errcode = '22023';
  end if;
  if p_bed_type is null or p_bed_type not in ('STANDARD', 'PEDIATRIC', 'INTENSIVE') then
    raise exception 'Choisissez le type de lit.' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.beds (organization_id, facility_id, room_id, code, bed_type)
    values (v_room.organization_id, v_room.facility_id, v_room.id, v_code, p_bed_type)
    returning * into v_row;
    return v_row;
  end if;
  select b.* into v_row from public.beds b where b.id = p_id and b.room_id = v_room.id for update;
  if not found then
    raise exception 'Ce lit est introuvable dans cette chambre.' using errcode = 'P0002';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Ce lit a changé entre-temps. Rechargez.' using errcode = '40001';
  end if;
  update public.beds set code = v_code, bed_type = p_bed_type where id = v_row.id returning * into v_row;
  return v_row;
exception when unique_violation then
  raise exception 'Ce code de lit existe déjà.' using errcode = '22023';
end;
$$;
comment on function public.save_bed is 'Ajoute un lit à une chambre, ou modifie son code et son type (admin.manage_settings).';

-- =============================================================================
-- Lecture pour les écrans
-- =============================================================================

-- bed_board : tous les lits des chambres actives, avec leur occupant ou leur réservation.
create or replace function public.bed_board(p_facility_id uuid)
returns table (
  bed_id                  uuid,
  bed_code                varchar,
  bed_type                varchar,
  bed_status              varchar,
  bed_status_reason       varchar,
  bed_updated_at          timestamptz,
  room_id                 uuid,
  room_code               varchar,
  room_name               varchar,
  room_type               varchar,
  room_floor              varchar,
  service_id              uuid,
  service_name            varchar,
  -- OCCUPIED, RESERVED, ou l'état matériel du lit.
  occupancy               text,
  admission_id            uuid,
  admission_number        varchar,
  admission_status        varchar,
  occupied_since          timestamptz,
  admitted_at             timestamptz,
  expected_discharge_date date,
  attending_doctor_name   varchar,
  patient_id              uuid,
  patient_number          varchar,
  patient_last_name       varchar,
  patient_first_name      varchar,
  patient_gender          varchar,
  patient_birth_date      date,
  -- Décès déclaré (au bloc, en maternité ou ici) alors que le lit est encore occupé ou réservé.
  patient_deceased        boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('hospitalization.view', p_facility_id)
     or not app.has_permission('patient.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès aux lits de cet établissement.' using errcode = '42501';
  end if;
  return query
  select b.id, b.code, b.bed_type, b.status, b.status_reason, b.updated_at, r.id, r.code, r.name, r.room_type, r.floor,
         s.id, s.name,
         case when ba.id is not null then 'OCCUPIED'
              when b.status = 'AVAILABLE' and a.id is not null then 'RESERVED'
              else b.status::text end,
         a.id, a.admission_number, a.status, ba.start_at, a.admitted_at, a.expected_discharge_date, d.display_name,
         p.id, p.patient_number, p.last_name, p.first_name, p.gender, p.birth_date,
         coalesce(p.status = 'DECEASED', false)
  from public.beds b
  join public.rooms r on r.id = b.room_id and r.is_active
  join public.services s on s.id = r.service_id
  left join public.bed_assignments ba on ba.bed_id = b.id and ba.status = 'ACTIVE'
  left join public.admissions a on a.id = ba.admission_id or (ba.id is null and a.reserved_bed_id = b.id)
  left join public.patients p on p.id = a.patient_id
  left join public.profiles d on d.id = a.attending_doctor_id
  where b.facility_id = p_facility_id and b.organization_id = app.current_organization_id()
  order by s.name, r.code, b.code;
end;
$$;
comment on function public.bed_board is 'Tableau des lits : état, occupant ou réservation (hospitalization.view et patient.view).';

-- admissions_waiting : demandes en attente d'un lit, urgences d'abord. Jamais le motif ni les remarques :
-- l'aide-soignant s'en sert pour installer.
create or replace function public.admissions_waiting(p_facility_id uuid)
returns table (
  admission_id          uuid,
  admission_number      varchar,
  admission_type        varchar,
  requested_at          timestamptz,
  updated_at            timestamptz,
  service_id            uuid,
  service_name          varchar,
  attending_doctor_name varchar,
  reserved_bed_id       uuid,
  reserved_bed_code     varchar,
  patient_id            uuid,
  patient_number        varchar,
  patient_last_name     varchar,
  patient_first_name    varchar,
  patient_gender        varchar,
  patient_birth_date    date,
  patient_deceased      boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('hospitalization.view', p_facility_id)
     or not app.has_permission('patient.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès aux demandes d''hospitalisation de cet établissement.' using errcode = '42501';
  end if;
  return query
  select a.id, a.admission_number, a.admission_type, a.requested_at, a.updated_at, s.id, s.name, d.display_name,
         b.id, b.code, p.id, p.patient_number, p.last_name, p.first_name, p.gender, p.birth_date, p.status = 'DECEASED'
  from public.admissions a
  join public.services s on s.id = a.service_id
  join public.patients p on p.id = a.patient_id
  join public.profiles d on d.id = a.attending_doctor_id
  left join public.beds b on b.id = a.reserved_bed_id
  where a.facility_id = p_facility_id and a.organization_id = app.current_organization_id() and a.status = 'REQUESTED'
  order by a.admission_type = 'URGENT' desc, a.requested_at;
end;
$$;
comment on function public.admissions_waiting is 'Demandes d''hospitalisation en attente, sans le motif (hospitalization.view et patient.view).';

-- hospitalization_doctors : médecins qui peuvent être responsables d'une hospitalisation.
create or replace function public.hospitalization_doctors(p_facility_id uuid)
returns table (user_id uuid, display_name varchar)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('hospitalization.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès à l''hospitalisation de cet établissement.' using errcode = '42501';
  end if;
  return query
  select pr.id, pr.display_name from public.profiles pr
  where pr.organization_id = app.current_organization_id()
    and app.user_has_permission(pr.id, 'hospitalization.discharge', p_facility_id)
  order by pr.display_name;
end;
$$;
comment on function public.hospitalization_doctors is 'Médecins qui peuvent suivre une hospitalisation (hospitalization.view).';

-- -----------------------------------------------------------------------------
-- Droits d'exécution
-- -----------------------------------------------------------------------------
revoke all on function
  public.request_admission(uuid, uuid, uuid, text, text, uuid, date, text, uuid, uuid, uuid),
  public.update_admission(uuid, timestamptz, uuid, text, text, uuid, date, text),
  public.reserve_bed(uuid, timestamptz, uuid),
  public.admit_patient(uuid, timestamptz, uuid, timestamptz),
  public.transfer_patient(uuid, timestamptz, uuid, text, timestamptz),
  public.cancel_admission(uuid, timestamptz, text),
  public.undo_admission(uuid, timestamptz, text),
  public.order_discharge(uuid, timestamptz, text, text, text, text, text, timestamptz),
  public.revoke_discharge(uuid, timestamptz, text),
  public.confirm_departure(uuid, timestamptz, timestamptz),
  public.add_discharge_addendum(uuid, text),
  public.set_bed_status(uuid, timestamptz, text, text),
  public.save_room(uuid, uuid, uuid, text, text, text, text, boolean, timestamptz),
  public.save_bed(uuid, uuid, text, text, timestamptz),
  public.bed_board(uuid),
  public.admissions_waiting(uuid),
  public.hospitalization_doctors(uuid)
  from public, anon, service_role;
grant execute on function
  public.request_admission(uuid, uuid, uuid, text, text, uuid, date, text, uuid, uuid, uuid),
  public.update_admission(uuid, timestamptz, uuid, text, text, uuid, date, text),
  public.reserve_bed(uuid, timestamptz, uuid),
  public.admit_patient(uuid, timestamptz, uuid, timestamptz),
  public.transfer_patient(uuid, timestamptz, uuid, text, timestamptz),
  public.cancel_admission(uuid, timestamptz, text),
  public.undo_admission(uuid, timestamptz, text),
  public.order_discharge(uuid, timestamptz, text, text, text, text, text, timestamptz),
  public.revoke_discharge(uuid, timestamptz, text),
  public.confirm_departure(uuid, timestamptz, timestamptz),
  public.add_discharge_addendum(uuid, text),
  public.set_bed_status(uuid, timestamptz, text, text),
  public.save_room(uuid, uuid, uuid, text, text, text, text, boolean, timestamptz),
  public.save_bed(uuid, uuid, text, text, timestamptz),
  public.bed_board(uuid),
  public.admissions_waiting(uuid),
  public.hospitalization_doctors(uuid)
  to authenticated;
