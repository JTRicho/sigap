-- =============================================================================
-- Hospitalisation, écrans (tranche 4) : identité complète et service demandé
-- -----------------------------------------------------------------------------
--   * le tableau des lits et la liste d'attente donnent aussi le deuxième prénom et disent si la date de
--     naissance est estimée (éviter de se tromper de patient au moment de l'installer) ;
--   * le service DEMANDÉ est gardé : l'installation remplace le service par celui de la chambre, et une
--     installation annulée doit remettre la demande dans le service voulu par le médecin.
-- =============================================================================

alter table public.admissions add column requested_service_id uuid references public.services (id);
comment on column public.admissions.requested_service_id is
  'Service demandé, gardé pendant le séjour ; repris si l''installation est annulée.';

create or replace function app.keep_requested_service()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'REQUESTED' then
    if tg_op = 'UPDATE' and old.status <> 'REQUESTED' then
      new.service_id := coalesce(old.requested_service_id, new.service_id);
    end if;
    new.requested_service_id := new.service_id;
  end if;
  return new;
end;
$$;
revoke all on function app.keep_requested_service() from public;
create trigger keep_requested_service before insert or update of service_id, status on public.admissions
  for each row execute function app.keep_requested_service();

-- Identiques à 20261223000100, avec deux colonnes de plus à la fin.
drop function public.bed_board(uuid);
create function public.bed_board(p_facility_id uuid)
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
  patient_deceased        boolean,
  patient_middle_name     varchar,
  patient_birth_estimated boolean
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
         coalesce(p.status = 'DECEASED', false), p.middle_name, coalesce(p.birth_date_is_estimated, false)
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

drop function public.admissions_waiting(uuid);
create function public.admissions_waiting(p_facility_id uuid)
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
  patient_deceased      boolean,
  patient_middle_name   varchar,
  patient_birth_estimated boolean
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
         b.id, b.code, p.id, p.patient_number, p.last_name, p.first_name, p.gender, p.birth_date, p.status = 'DECEASED',
         p.middle_name, p.birth_date_is_estimated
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

revoke all on function public.bed_board(uuid), public.admissions_waiting(uuid) from public, anon, service_role;
grant execute on function public.bed_board(uuid), public.admissions_waiting(uuid) to authenticated;
