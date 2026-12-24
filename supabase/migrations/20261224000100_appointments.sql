-- =============================================================================
-- Rendez-vous : la base — note de conception des rendez-vous (24/12/2026).
-- Choix appliqués (modifiables) :
--   A. l'accueil (appointment.manage) gère tous les rendez-vous ; un praticien
--      (appointment.manage_own, nouveau droit) gère les siens, ses horaires et ses absences ;
--   B. heure déjà prise, hors horaires ou deuxième rendez-vous le même jour : possible après
--      confirmation ; pendant une absence du praticien : refusé ;
--   C. pas de priorité dans la file : l'heure du rendez-vous y est affichée, et « appeler le
--      suivant » saute un patient attendu par un autre praticien (sauf URGENT) ;
--   D. rien à payer à la réservation ;
--   E. rappel par l'accueil (appel) ET par message automatique (décision du 24/12/2026 ; les
--      messages viendront dans une migration à part) ;
--   F. l'accueil note les absents.
-- Statuts enregistrés : SCHEDULED → CONFIRMED → ARRIVED (venue ouverte) ; NO_SHOW ; CANCELLED ;
--   RESCHEDULED (déplacé : un nouveau rendez-vous le remplace, relié par rescheduled_from_id).
-- « En consultation » (IN_PROGRESS) et « Terminé » (COMPLETED) se DÉDUISENT de la venue
--   (app.appointment_state) : les autres modules n'ont rien à recopier ici. Une venue annulée
--   rend le rendez-vous « à venir ».
-- Confidentialité : le motif et la remarque sont lus par ceux qui voient l'agenda (accueil et
--   praticiens), jamais par la caisse : la venue ouverte à l'arrivée porte « Rendez-vous ».
-- Écriture uniquement par les fonctions ci-dessous. Les événements appointment.* ne portent
-- que des identifiants.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Droits
-- -----------------------------------------------------------------------------
insert into public.permissions (code, module, action, description) values
  ('appointment.manage_own', 'appointment', 'manage_own',
   'Recevoir sur rendez-vous : gérer ses propres rendez-vous, ses horaires et ses absences');

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code = 'appointment.manage_own'
where r.code in ('MEDECIN_GENERALISTE', 'CHIRURGIEN', 'GYNECOLOGUE', 'SAGE_FEMME');

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.practitioner_agendas (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid        not null references public.organizations (id),
  facility_id      uuid        not null,
  practitioner_id  uuid        not null references public.profiles (id),
  service_id       uuid        not null references public.services (id),
  slot_minutes     smallint    not null check (slot_minutes between 5 and 240 and slot_minutes % 5 = 0),
  is_active        boolean     not null default true,
  created_at       timestamptz not null default now(),
  created_by       uuid        default auth.uid(),
  updated_at       timestamptz not null default now(),
  updated_by       uuid,
  constraint practitioner_agendas_one_per_facility unique (facility_id, practitioner_id),
  constraint practitioner_agendas_same_scope unique (id, facility_id, organization_id),
  constraint practitioner_agendas_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.practitioner_agendas is
  'Agenda d''un praticien dans un établissement : service où il reçoit et durée habituelle d''un rendez-vous.';

create table public.practitioner_hours (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid        not null references public.organizations (id),
  facility_id      uuid        not null,
  agenda_id        uuid        not null,
  -- 1 = lundi … 7 = dimanche.
  weekday          smallint    not null check (weekday between 1 and 7),
  start_time       time        not null,
  end_time         time        not null,
  created_at       timestamptz not null default now(),
  created_by       uuid        default auth.uid(),
  updated_at       timestamptz not null default now(),
  updated_by       uuid,
  constraint practitioner_hours_order check (start_time < end_time),
  constraint practitioner_hours_unique unique (agenda_id, weekday, start_time),
  constraint practitioner_hours_agenda
    foreign key (agenda_id, facility_id, organization_id)
    references public.practitioner_agendas (id, facility_id, organization_id)
);
comment on table public.practitioner_hours is
  'Plages de consultation de la semaine, à l''heure de l''organisation (remplacées en bloc par save_practitioner_agenda).';

create table public.practitioner_absences (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid         not null references public.organizations (id),
  facility_id      uuid         not null,
  practitioner_id  uuid         not null references public.profiles (id),
  starts_at        timestamptz  not null,
  ends_at          timestamptz  not null,
  reason           varchar(200),
  status           varchar(10)  not null default 'ACTIVE' check (status in ('ACTIVE', 'CANCELLED')),
  created_at       timestamptz  not null default now(),
  created_by       uuid         default auth.uid(),
  updated_at       timestamptz  not null default now(),
  updated_by       uuid,
  constraint practitioner_absences_order check (starts_at < ends_at),
  constraint practitioner_absences_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.practitioner_absences is
  'Absences d''un praticien. Le motif n''est lu que par l''accueil et par le praticien lui-même.';
create index practitioner_absences_idx on public.practitioner_absences (practitioner_id, facility_id, starts_at)
  where status = 'ACTIVE';

create table public.appointments (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid         not null references public.organizations (id),
  facility_id         uuid         not null,
  appointment_number  varchar(30)  not null,
  patient_id          uuid         not null,
  practitioner_id     uuid         not null references public.profiles (id),
  service_id          uuid         not null references public.services (id),
  appointment_type    varchar(20)  not null default 'CONSULTATION'
                        check (appointment_type in ('CONSULTATION', 'FOLLOW_UP', 'ANTENATAL')),
  starts_at           timestamptz  not null,
  ends_at             timestamptz  not null,
  -- Lu par l'accueil et les praticiens (jamais recopié dans la venue, que la caisse lit) : pas de diagnostic.
  reason              varchar(200) not null check (btrim(reason) <> ''),
  notes               varchar(500),
  status              varchar(20)  not null default 'SCHEDULED'
                        check (status in ('SCHEDULED', 'CONFIRMED', 'ARRIVED', 'NO_SHOW', 'CANCELLED', 'RESCHEDULED')),
  confirmed_at        timestamptz,
  confirmed_by        uuid         references public.profiles (id),
  arrived_at          timestamptz,
  encounter_id        uuid,
  no_show_at          timestamptz,
  no_show_by          uuid         references public.profiles (id),
  cancelled_at        timestamptz,
  cancelled_by        uuid         references public.profiles (id),
  cancel_origin       varchar(10)  check (cancel_origin in ('PATIENT', 'CLINIC')),
  cancel_reason       varchar(200),
  rescheduled_from_id uuid,
  request_id          uuid,
  created_at          timestamptz  not null default now(),
  created_by          uuid         default auth.uid(),
  updated_at          timestamptz  not null default now(),
  updated_by          uuid,
  constraint appointments_number_unique unique (organization_id, appointment_number),
  constraint appointments_request_unique unique (organization_id, request_id),
  constraint appointments_same_patient unique (id, facility_id, patient_id),
  -- Un rendez-vous ne se remplace qu'une fois ; une venue ne sert qu'un rendez-vous.
  constraint appointments_replaced_once unique (rescheduled_from_id),
  constraint appointments_encounter_unique unique (encounter_id),
  constraint appointments_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint appointments_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint appointments_encounter_coherent
    foreign key (encounter_id, facility_id, patient_id) references public.encounters (id, facility_id, patient_id),
  constraint appointments_rescheduled_from
    foreign key (rescheduled_from_id, facility_id, patient_id) references public.appointments (id, facility_id, patient_id),
  constraint appointments_duration check (ends_at > starts_at and ends_at <= starts_at + interval '4 hours'),
  constraint appointments_confirmed_coherent
    check ((confirmed_at is null) = (confirmed_by is null) and (status <> 'CONFIRMED' or confirmed_at is not null)
           and (status <> 'SCHEDULED' or confirmed_at is null)),
  constraint appointments_arrived_coherent
    check ((arrived_at is null) = (encounter_id is null) and (status <> 'ARRIVED' or encounter_id is not null)),
  constraint appointments_no_show_coherent
    check ((status = 'NO_SHOW') = (no_show_at is not null) and (no_show_at is null) = (no_show_by is null)),
  constraint appointments_cancel_coherent
    check ((status = 'CANCELLED') = (cancelled_at is not null and cancelled_by is not null
                                     and cancel_origin is not null and cancel_reason is not null))
);
comment on table public.appointments is
  'Rendez-vous (numéro RDV). Le statut affiché vient de app.appointment_state : « en consultation » et « terminé » se déduisent de la venue.';
create index appointments_facility_day_idx on public.appointments (facility_id, starts_at);
create index appointments_practitioner_day_idx on public.appointments (practitioner_id, facility_id, starts_at)
  where status in ('SCHEDULED', 'CONFIRMED', 'ARRIVED');
create index appointments_patient_idx on public.appointments (patient_id, starts_at desc);

create trigger assign_number before insert on public.appointments
  for each row execute function app.assign_document_number('APPOINTMENT', 'appointment_number');

-- Verrou en base : rien ne s'efface (sauf les plages horaires, remplacées en bloc) ; un rendez-vous
-- annulé ou déplacé ne change plus ; le patient, le praticien et l'heure ne changent jamais
-- (on déplace : l'ancien rendez-vous reste).
create or replace function app.guard_appointments()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op in ('DELETE', 'TRUNCATE') then
    raise exception 'Les rendez-vous ne s''effacent pas (annulez).' using errcode = '22023';
  end if;
  if tg_table_name = 'appointments' then
    if old.status in ('CANCELLED', 'RESCHEDULED') then
      raise exception 'Ce rendez-vous est annulé ou déplacé : il ne change plus.' using errcode = '22023';
    end if;
    if (new.patient_id, new.practitioner_id, new.facility_id, new.starts_at, new.ends_at, new.appointment_number)
       is distinct from
       (old.patient_id, old.practitioner_id, old.facility_id, old.starts_at, old.ends_at, old.appointment_number) then
      raise exception 'Un rendez-vous ne se réécrit pas : déplacez-le.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function app.guard_appointments() from public;

do $$
declare
  t text;
begin
  foreach t in array array['practitioner_agendas', 'practitioner_hours', 'practitioner_absences', 'appointments'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
    execute format('create trigger set_updated_at before update on public.%I
                      for each row execute function app.set_updated_at()', t);
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(''appointment'')', t);
    if t <> 'practitioner_hours' then
      execute format('create trigger guard_appointments before update or delete on public.%I
                        for each row execute function app.guard_appointments()', t);
    end if;
    execute format('create trigger guard_truncate before truncate on public.%I
                      for each statement execute function app.guard_appointments()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate, references, trigger, maintain on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end;
$$;

create policy practitioner_agendas_select on public.practitioner_agendas
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('appointment.view', facility_id));
create policy practitioner_hours_select on public.practitioner_hours
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('appointment.view', facility_id));
-- Le motif d'une absence peut être personnel : l'accueil et le praticien seulement.
create policy practitioner_absences_select on public.practitioner_absences
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (app.has_permission('appointment.manage', facility_id)
              or (practitioner_id = (select auth.uid()) and app.has_permission('appointment.manage_own', facility_id))));
create policy appointments_select on public.appointments
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('appointment.view', facility_id));

-- Journal d'audit (sinon identique à 20261223001200).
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
         and (table_name <> 'imaging_reports' or app.has_scoped_permission('imaging.report', facility_id))
         and (module <> 'appointment' or app.has_scoped_permission('appointment.view', facility_id))
         and (table_name <> 'practitioner_absences' or app.has_scoped_permission('appointment.manage', facility_id)));

-- -----------------------------------------------------------------------------
-- Aides internes
-- -----------------------------------------------------------------------------

-- Droit d'agir sur l'agenda d'un praticien : l'accueil pour tous, le praticien pour lui-même.
create or replace function app.can_manage_agenda(p_facility_id uuid, p_practitioner_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(p_facility_id in (select app.current_facility_ids())
                  and (app.has_permission('appointment.manage', p_facility_id)
                       or (p_practitioner_id = auth.uid()
                           and app.has_permission('appointment.manage_own', p_facility_id))), false)
$$;

create or replace function app.check_agenda_right(p_facility_id uuid, p_practitioner_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not app.can_manage_agenda(p_facility_id, p_practitioner_id) then
    raise exception 'Vous n''avez pas le droit de gérer les rendez-vous de ce praticien.' using errcode = '42501';
  end if;
end;
$$;

-- user_has_permission (redéfinie depuis 20261218000200) : le compte doit être de la même
-- organisation que l'établissement ; un rôle valable « partout » ne déborde plus chez une autre.
create or replace function app.user_has_permission(p_user_id uuid, p_permission text, p_facility_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id and r.is_active
    join public.profiles pr on pr.id = ur.user_id and pr.status = 'ACTIVE'
    join public.facilities f on f.id = p_facility_id and f.organization_id = pr.organization_id
    join public.role_permissions rp on rp.role_id = r.id
    join public.permissions pm on pm.id = rp.permission_id
    where ur.user_id = p_user_id and pm.code = p_permission and ur.status = 'ACTIVE'
      and (ur.facility_id is null or ur.facility_id = p_facility_id)
      and ur.valid_from <= now() and (ur.valid_to is null or ur.valid_to > now()))
$$;

-- Reçoit sur rendez-vous : il a ce droit ET peut appeler les patients de la file de consultation.
create or replace function app.is_bookable(p_practitioner_id uuid, p_facility_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select app.user_has_permission(p_practitioner_id, 'appointment.manage_own', p_facility_id)
         and app.user_has_permission(p_practitioner_id, 'consultation.create', p_facility_id)
$$;

-- Moment lu à l'heure de l'organisation.
create or replace function app.org_local(p_organization_id uuid, p_at timestamptz)
returns timestamp
language sql
stable
set search_path = ''
as $$
  select p_at at time zone coalesce(
           (select o.timezone from public.organizations o where o.id = p_organization_id), 'Africa/Porto-Novo')
$$;

-- Statut réel : « en consultation » et « terminé » viennent de la venue ; une venue annulée
-- (patient reparti, erreur) rend le rendez-vous à venir.
create or replace function app.appointment_state(p_appointment public.appointments)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_appointment.status <> 'ARRIVED' then p_appointment.status::text
    else (
      select case
        when e.status = 'CANCELLED' then
          case when p_appointment.confirmed_at is null then 'SCHEDULED' else 'CONFIRMED' end
        when e.status = 'COMPLETED' then 'COMPLETED'
        when exists (select 1 from public.queue_tickets t join public.queues q on q.id = t.queue_id
                     where t.encounter_id = e.id and q.serve_permission = 'consultation.create'
                       and t.status in ('IN_SERVICE', 'COMPLETED')) then 'IN_PROGRESS'
        else 'ARRIVED' end
      from public.encounters e where e.id = p_appointment.encounter_id)
  end
$$;

create or replace function app.practitioner_is_absent(
  p_practitioner_id uuid, p_facility_id uuid, p_from timestamptz, p_to timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.practitioner_absences a
                 where a.practitioner_id = p_practitioner_id and a.facility_id = p_facility_id
                   and a.status = 'ACTIVE' and a.starts_at < p_to and a.ends_at > p_from)
$$;

-- Praticiens qui ont réellement vu le patient pendant une venue (consultation signée ou CPN).
create or replace function app.encounter_seen_by(p_encounter_id uuid)
returns setof uuid
language sql
stable
set search_path = ''
as $$
  select c.doctor_id from public.consultations c where c.encounter_id = p_encounter_id and c.status = 'SIGNED'
  union
  select v.author_id from public.antenatal_visits v where v.encounter_id = p_encounter_id
$$;

-- Trouve, contrôle le droit, PUIS verrouille le rendez-vous et vérifie qu'il n'a pas changé.
create or replace function app.lock_appointment(p_appointment_id uuid, p_expected_updated_at timestamptz)
returns public.appointments
language plpgsql
set search_path = ''
as $$
declare
  v_row public.appointments;
begin
  select a.* into v_row from public.appointments a
  where a.id = p_appointment_id and a.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Ce rendez-vous est introuvable.' using errcode = 'P0002';
  end if;
  perform app.check_agenda_right(v_row.facility_id, v_row.practitioner_id);
  select a.* into v_row from public.appointments a where a.id = p_appointment_id for update;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Ce rendez-vous a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  return v_row;
end;
$$;

create or replace function app.appointment_reason(p_reason text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_reason text := app.optional_text(p_reason, 200, 'Motif');
begin
  if v_reason is null then
    raise exception 'Indiquez le motif.' using errcode = '22023';
  end if;
  return v_reason;
end;
$$;

-- Crée un rendez-vous après tous les contrôles (nouveau ou déplacé). Les points à confirmer
-- (heure prise, hors horaires, déjà un rendez-vous ce jour-là) sont renvoyés dans l'indice
-- « CONFIRM:CODE,CODE » ; l'écran les renvoie dans p_confirmed. Un point nouveau, apparu
-- entre-temps, est redemandé.
create or replace function app.insert_appointment(
  p_facility_id uuid, p_patient_id uuid, p_practitioner_id uuid, p_starts_at timestamptz,
  p_duration_minutes integer, p_type text, p_reason text, p_notes text, p_confirmed text[],
  p_replaces uuid, p_request_id uuid)
returns public.appointments
language plpgsql
set search_path = ''
as $$
declare
  v_org      uuid := app.current_organization_id();
  v_patient  public.patients;
  v_agenda   public.practitioner_agendas;
  v_type     text := upper(btrim(coalesce(p_type, 'CONSULTATION')));
  v_reason   text := app.appointment_reason(p_reason);
  v_notes    text := app.optional_text(p_notes, 500, 'Remarque');
  v_ends_at  timestamptz;
  v_start    timestamp;
  v_end      timestamp;
  v_codes    text[] := array[]::text[];
  v_texts    text[] := array[]::text[];
  v_row      public.appointments;
begin
  if v_type not in ('CONSULTATION', 'FOLLOW_UP', 'ANTENATAL') then
    raise exception 'Type de rendez-vous inconnu.' using errcode = '22023';
  end if;

  -- La durée est bornée à 4 heures : la borne basse sur starts_at évite de relire tout l'historique.
  -- Verrous toujours dans cet ordre : patient, puis agenda (deux réservations simultanées
  -- de la même heure passent l'une après l'autre).
  select p.* into v_patient from public.patients p
  where p.id = p_patient_id and p.organization_id = v_org for no key update;
  if not found then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;
  if v_patient.status = 'DECEASED' then
    raise exception 'Ce patient est enregistré comme décédé.' using errcode = '22023';
  end if;
  if v_type = 'ANTENATAL' and v_patient.gender = 'M' then
    raise exception 'Une consultation prénatale concerne une patiente.' using errcode = '22023';
  end if;
  if not app.is_bookable(p_practitioner_id, p_facility_id) then
    raise exception 'Ce praticien ne reçoit pas sur rendez-vous.' using errcode = '22023';
  end if;
  select g.* into v_agenda from public.practitioner_agendas g
  where g.practitioner_id = p_practitioner_id and g.facility_id = p_facility_id and g.organization_id = v_org for update;
  if not found or not v_agenda.is_active then
    raise exception 'Ce praticien n''a pas encore d''horaires de rendez-vous : enregistrez-les d''abord.' using errcode = '22023';
  end if;

  if p_starts_at is null or not isfinite(p_starts_at) then
    raise exception 'Indiquez la date et l''heure du rendez-vous.' using errcode = '22023';
  end if;
  if p_starts_at < now() - interval '5 minutes' or p_starts_at > now() + interval '2 years' then
    raise exception 'Choisissez une date à venir, dans les deux ans.' using errcode = '22023';
  end if;
  if p_starts_at <> date_trunc('minute', p_starts_at) then
    raise exception 'L''heure du rendez-vous s''indique à la minute.' using errcode = '22023';
  end if;
  if coalesce(p_duration_minutes, v_agenda.slot_minutes) not between 5 and 240 then
    raise exception 'Durée : entre 5 minutes et 4 heures.' using errcode = '22023';
  end if;
  v_ends_at := p_starts_at + make_interval(mins => coalesce(p_duration_minutes, v_agenda.slot_minutes));
  v_start := app.org_local(v_org, p_starts_at);
  v_end := app.org_local(v_org, v_ends_at);
  if v_end > v_start::date + 1 then
    raise exception 'Le rendez-vous doit se terminer le même jour.' using errcode = '22023';
  end if;
  if app.practitioner_is_absent(p_practitioner_id, p_facility_id, p_starts_at, v_ends_at) then
    raise exception 'Le praticien est absent à cette date. Choisissez un autre moment.' using errcode = '22023';
  end if;

  if not exists (select 1 from public.practitioner_hours h
                 where h.agenda_id = v_agenda.id and h.weekday = extract(isodow from v_start)
                   and v_start >= v_start::date + h.start_time and v_end <= v_start::date + h.end_time) then
    v_codes := v_codes || 'OUTSIDE_HOURS'::text;
    v_texts := v_texts || 'Cette heure est en dehors des horaires du praticien.'::text;
  end if;
  if exists (select 1 from public.appointments a
             where a.practitioner_id = p_practitioner_id and a.facility_id = p_facility_id
               and a.status in ('SCHEDULED', 'CONFIRMED', 'ARRIVED') and a.id is distinct from p_replaces
               and a.starts_at < v_ends_at and a.starts_at > p_starts_at - interval '4 hours'
               and a.ends_at > p_starts_at) then
    v_codes := v_codes || 'SLOT_TAKEN'::text;
    v_texts := v_texts || 'Le praticien a déjà un rendez-vous à cette heure.'::text;
  end if;
  if exists (select 1 from public.appointments a
             where a.patient_id = p_patient_id and a.id is distinct from p_replaces
               and a.status in ('SCHEDULED', 'CONFIRMED', 'ARRIVED')
               and app.org_local(v_org, a.starts_at)::date = v_start::date) then
    v_codes := v_codes || 'SAME_DAY'::text;
    v_texts := v_texts || 'Ce patient a déjà un rendez-vous ce jour-là.'::text;
  end if;
  if not v_codes <@ coalesce(p_confirmed, '{}') then
    raise exception '%', array_to_string(v_texts, ' ')
      using errcode = '22023', hint = 'CONFIRM:' || array_to_string(v_codes, ',');
  end if;

  insert into public.appointments (organization_id, facility_id, patient_id, practitioner_id, service_id,
                                   appointment_type, starts_at, ends_at, reason, notes, rescheduled_from_id, request_id)
  values (v_org, p_facility_id, p_patient_id, p_practitioner_id, v_agenda.service_id,
          v_type, p_starts_at, v_ends_at, v_reason, v_notes, p_replaces, p_request_id)
  returning * into v_row;
  return v_row;
end;
$$;

-- Rejeu d'une demande déjà enregistrée (réponse perdue par le réseau, double clic).
create or replace function app.replayed_appointment(
  p_request_id uuid, p_patient_id uuid, p_practitioner_id uuid, p_starts_at timestamptz, p_replaces uuid)
returns public.appointments
language plpgsql
set search_path = ''
as $$
declare
  v_row public.appointments;
begin
  if p_request_id is null then
    return null;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('appointment:' || p_request_id::text, 0));
  select a.* into v_row from public.appointments a
  where a.request_id = p_request_id and a.organization_id = app.current_organization_id();
  if not found then
    return null;
  end if;
  if (v_row.patient_id, v_row.practitioner_id, v_row.starts_at) is distinct from (p_patient_id, p_practitioner_id, p_starts_at)
     or v_row.rescheduled_from_id is distinct from p_replaces then
    raise exception 'Cette demande a déjà servi pour un autre rendez-vous. Rechargez la page.' using errcode = '22023';
  end if;
  return v_row;
end;
$$;

revoke all on function app.can_manage_agenda(uuid, uuid), app.check_agenda_right(uuid, uuid), app.is_bookable(uuid, uuid),
  app.org_local(uuid, timestamptz), app.appointment_state(public.appointments),
  app.practitioner_is_absent(uuid, uuid, timestamptz, timestamptz), app.lock_appointment(uuid, timestamptz),
  app.appointment_reason(text), app.encounter_seen_by(uuid),
  app.insert_appointment(uuid, uuid, uuid, timestamptz, integer, text, text, text, text[], uuid, uuid),
  app.replayed_appointment(uuid, uuid, uuid, timestamptz, uuid) from public;

-- =============================================================================
-- Horaires et absences
-- =============================================================================

-- p_hours : [{"weekday": 1, "start": "08:00", "end": "12:00"}, …] ; remplace toute la semaine.
create or replace function public.save_practitioner_agenda(
  p_practitioner_id     uuid,
  p_facility_id         uuid,
  p_service_id          uuid,
  p_slot_minutes        integer,
  p_hours               jsonb,
  p_expected_updated_at timestamptz default null,
  p_is_active           boolean     default true
)
returns public.practitioner_agendas
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.current_organization_id();
  v_row    public.practitioner_agendas;
  v_item   jsonb;
begin
  perform app.check_agenda_right(p_facility_id, p_practitioner_id);
  -- Un praticien parti : son agenda peut encore être fermé.
  if not app.is_bookable(p_practitioner_id, p_facility_id)
     and not (p_is_active is false and exists (
       select 1 from public.practitioner_agendas g
       where g.practitioner_id = p_practitioner_id and g.facility_id = p_facility_id)) then
    raise exception 'Ce compte ne reçoit pas sur rendez-vous.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.services s
                 where s.id = p_service_id and s.facility_id = p_facility_id and s.is_active
                   and s.service_type in ('MEDICAL', 'SURGICAL')) then
    raise exception 'Choisissez le service où le praticien reçoit.' using errcode = '22023';
  end if;
  if p_slot_minutes is null or p_slot_minutes not between 5 and 240 or p_slot_minutes % 5 <> 0 then
    raise exception 'Durée d''un rendez-vous : de 5 minutes à 4 heures, par pas de 5 minutes.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_hours) is distinct from 'array' or jsonb_array_length(p_hours) > 28 then
    raise exception 'Horaires non reconnus.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_hours) = 0 and coalesce(p_is_active, true) then
    raise exception 'Indiquez au moins une plage de consultation.' using errcode = '22023';
  end if;
  for v_item in select value from jsonb_array_elements(p_hours) loop
    if coalesce(v_item ->> 'weekday', '') !~ '^[1-7]$'
       or coalesce(v_item ->> 'start', '') !~ '^([01][0-9]|2[0-3]):[0-5][05]$'
       or coalesce(v_item ->> 'end', '') !~ '^([01][0-9]|2[0-3]):[0-5][05]$' then
      raise exception 'Horaires : indiquez le jour, le début et la fin de chaque plage, par pas de 5 minutes.' using errcode = '22023';
    end if;
    -- Différence, pas addition : « 23:00 + 2 h » repasserait par minuit.
    if (v_item ->> 'end')::time - (v_item ->> 'start')::time < make_interval(mins => p_slot_minutes) then
      raise exception 'Chaque plage doit durer au moins un rendez-vous (de % à %).', v_item ->> 'start', v_item ->> 'end'
        using errcode = '22023';
    end if;
  end loop;
  if exists (
       select 1
       from jsonb_array_elements(p_hours) with ordinality a (v, n)
       join jsonb_array_elements(p_hours) with ordinality b (v, n) on a.n < b.n and a.v ->> 'weekday' = b.v ->> 'weekday'
       where (a.v ->> 'start')::time < (b.v ->> 'end')::time and (b.v ->> 'start')::time < (a.v ->> 'end')::time) then
    raise exception 'Deux plages du même jour se chevauchent.' using errcode = '22023';
  end if;

  select g.* into v_row from public.practitioner_agendas g
  where g.practitioner_id = p_practitioner_id and g.facility_id = p_facility_id for update;
  if found then
    if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
      raise exception 'Ces horaires ont été modifiés entre-temps. Rechargez-les.' using errcode = '40001';
    end if;
    update public.practitioner_agendas
    set service_id = p_service_id, slot_minutes = p_slot_minutes, is_active = coalesce(p_is_active, true)
    where id = v_row.id returning * into v_row;
    delete from public.practitioner_hours h where h.agenda_id = v_row.id;
  else
    insert into public.practitioner_agendas (organization_id, facility_id, practitioner_id, service_id, slot_minutes, is_active)
    values (v_org, p_facility_id, p_practitioner_id, p_service_id, p_slot_minutes, coalesce(p_is_active, true))
    on conflict (facility_id, practitioner_id) do nothing
    returning * into v_row;
    if v_row.id is null then
      raise exception 'Ces horaires ont été modifiés entre-temps. Rechargez-les.' using errcode = '40001';
    end if;
  end if;
  insert into public.practitioner_hours (organization_id, facility_id, agenda_id, weekday, start_time, end_time)
  select v_org, p_facility_id, v_row.id, (h ->> 'weekday')::smallint, (h ->> 'start')::time, (h ->> 'end')::time
  from jsonb_array_elements(p_hours) h;
  perform app.emit_event('appointment.agenda_saved', 'practitioner_agenda', v_row.id, p_facility_id);
  return v_row;
end;
$$;
comment on function public.save_practitioner_agenda is
  'Enregistre les horaires d''un praticien (appointment.manage, ou lui-même avec manage_own). Les rendez-vous déjà donnés ne bougent pas.';

create or replace function public.add_practitioner_absence(
  p_practitioner_id uuid, p_facility_id uuid, p_starts_at timestamptz, p_ends_at timestamptz, p_reason text default null)
returns public.practitioner_absences
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := app.optional_text(p_reason, 200, 'Motif');
  v_row    public.practitioner_absences;
begin
  perform app.check_agenda_right(p_facility_id, p_practitioner_id);
  -- Même verrou que les réservations : aucun rendez-vous n'est donné pendant ce temps.
  perform 1 from public.practitioner_agendas g
  where g.practitioner_id = p_practitioner_id and g.facility_id = p_facility_id for update;
  if not found then
    raise exception 'Ce praticien n''a pas encore d''horaires de rendez-vous.' using errcode = '22023';
  end if;
  if p_starts_at is null or p_ends_at is null or not isfinite(p_starts_at) or not isfinite(p_ends_at)
     or p_ends_at <= p_starts_at then
    raise exception 'La fin de l''absence doit suivre son début.' using errcode = '22023';
  end if;
  if p_ends_at <= now() or p_ends_at > now() + interval '3 years' then
    raise exception 'Indiquez une absence en cours ou à venir, dans les trois ans.' using errcode = '22023';
  end if;
  -- Une absence plus longue se note par-dessus l'ancienne (prolongation, sans trou réservable).
  if exists (select 1 from public.practitioner_absences a
             where a.practitioner_id = p_practitioner_id and a.facility_id = p_facility_id and a.status = 'ACTIVE'
               and a.starts_at <= p_starts_at and a.ends_at >= p_ends_at) then
    raise exception 'Une absence est déjà notée sur cette période.' using errcode = '22023';
  end if;
  insert into public.practitioner_absences (organization_id, facility_id, practitioner_id, starts_at, ends_at, reason)
  values (app.current_organization_id(), p_facility_id, p_practitioner_id, p_starts_at, p_ends_at, v_reason)
  returning * into v_row;
  perform app.emit_event('appointment.absence_added', 'practitioner_absence', v_row.id, p_facility_id);
  return v_row;
end;
$$;
comment on function public.add_practitioner_absence is
  'Note une absence. Les rendez-vous déjà donnés restent : list_appointments les signale (practitioner_absent).';

create or replace function public.cancel_practitioner_absence(p_absence_id uuid)
returns public.practitioner_absences
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.practitioner_absences;
begin
  select a.* into v_row from public.practitioner_absences a
  where a.id = p_absence_id and a.organization_id = app.current_organization_id();
  if not found or not app.can_manage_agenda(v_row.facility_id, v_row.practitioner_id) then
    raise exception 'Cette absence est introuvable.' using errcode = 'P0002';
  end if;
  update public.practitioner_absences set status = 'CANCELLED'
  where id = p_absence_id and status = 'ACTIVE' returning * into v_row;
  if not found then
    raise exception 'Cette absence est déjà retirée.' using errcode = '22023';
  end if;
  perform app.emit_event('appointment.absence_cancelled', 'practitioner_absence', v_row.id, v_row.facility_id);
  return v_row;
end;
$$;
comment on function public.cancel_practitioner_absence is 'Retire une absence notée par erreur ou écourtée.';

-- Praticiens qui reçoivent (ou peuvent recevoir) sur rendez-vous, avec leurs horaires.
create or replace function public.bookable_practitioners(p_facility_id uuid)
returns table (
  practitioner_id uuid, display_name text, agenda_id uuid, service_id uuid, service_name text,
  slot_minutes smallint, is_active boolean, receives boolean, hours jsonb, updated_at timestamptz, can_manage boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('appointment.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès aux rendez-vous.' using errcode = '42501';
  end if;
  return query
  select pr.id, pr.display_name::text, g.id, g.service_id, s.name::text, g.slot_minutes,
         coalesce(g.is_active, false), app.is_bookable(pr.id, p_facility_id),
         coalesce((select jsonb_agg(jsonb_build_object('weekday', h.weekday, 'start', to_char(h.start_time, 'HH24:MI'),
                                                       'end', to_char(h.end_time, 'HH24:MI'))
                                    order by h.weekday, h.start_time)
                   from public.practitioner_hours h where h.agenda_id = g.id), '[]'::jsonb),
         g.updated_at, app.can_manage_agenda(p_facility_id, pr.id)
  from public.profiles pr
  left join public.practitioner_agendas g on g.practitioner_id = pr.id and g.facility_id = p_facility_id
  left join public.services s on s.id = g.service_id
  where pr.organization_id = app.current_organization_id()
    and (g.is_active or app.is_bookable(pr.id, p_facility_id))
  order by pr.display_name, pr.id;
end;
$$;
comment on function public.bookable_practitioners is
  'Praticiens recevant sur rendez-vous et leurs horaires (appointment.view). agenda_id vide : horaires pas encore réglés ; receives faux : parti, agenda à fermer.';

-- Créneaux d'un praticien entre deux jours, avec ceux déjà pris et ceux pendant une absence.
create or replace function public.appointment_slots(
  p_practitioner_id uuid, p_facility_id uuid, p_from date, p_to date)
returns table (starts_at timestamptz, ends_at timestamptz, taken boolean, absent boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('appointment.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès aux rendez-vous.' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
     or p_to < p_from or p_to > p_from + 41 then
    raise exception 'Choisissez une période de six semaines au plus.' using errcode = '22023';
  end if;
  if not app.is_bookable(p_practitioner_id, p_facility_id) then
    return;
  end if;
  return query
  with s as materialized (
    select o.day_start + (h.start_time - time '00:00') + make_interval(mins => n * g.slot_minutes) as s_at,
           o.day_start + (h.start_time - time '00:00') + make_interval(mins => (n + 1) * g.slot_minutes) as e_at
    from public.practitioner_agendas g
    join public.practitioner_hours h on h.agenda_id = g.id
    join generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d (day) on extract(isodow from d.day) = h.weekday
    cross join lateral (select app.org_day_start(v_org, d.day::date) as day_start) o
    cross join lateral generate_series(0, (extract(epoch from h.end_time - h.start_time) / 60)::integer / g.slot_minutes - 1) n
    where g.practitioner_id = p_practitioner_id and g.facility_id = p_facility_id and g.organization_id = v_org and g.is_active
  )
  select s.s_at, s.e_at,
         exists (select 1 from public.appointments a
                 where a.practitioner_id = p_practitioner_id and a.facility_id = p_facility_id
                   and a.status in ('SCHEDULED', 'CONFIRMED', 'ARRIVED')
                   and a.starts_at < s.e_at and a.starts_at > s.s_at - interval '4 hours' and a.ends_at > s.s_at),
         app.practitioner_is_absent(p_practitioner_id, p_facility_id, s.s_at, s.e_at)
  from s
  order by s.s_at;
end;
$$;
comment on function public.appointment_slots is 'Créneaux d''un praticien : pris (taken) ou pendant une absence (absent). Permission appointment.view.';

-- =============================================================================
-- Vie d'un rendez-vous
-- =============================================================================

create or replace function public.book_appointment(
  p_facility_id      uuid,
  p_patient_id       uuid,
  p_practitioner_id  uuid,
  p_starts_at        timestamptz,
  p_reason           text,
  p_type             text    default 'CONSULTATION',
  p_duration_minutes integer default null,
  p_notes            text    default null,
  p_confirmed        text[]  default '{}',
  p_request_id       uuid    default null
)
returns public.appointments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.appointments;
begin
  perform app.check_agenda_right(p_facility_id, p_practitioner_id);
  v_row := app.replayed_appointment(p_request_id, p_patient_id, p_practitioner_id, p_starts_at, null);
  if v_row.id is not null then
    return v_row;
  end if;
  v_row := app.insert_appointment(p_facility_id, p_patient_id, p_practitioner_id, p_starts_at, p_duration_minutes,
                                  p_type, p_reason, p_notes, p_confirmed, null, p_request_id);
  perform app.emit_event('appointment.booked', 'appointment', v_row.id, v_row.facility_id);
  return v_row;
end;
$$;
comment on function public.book_appointment is
  'Donne un rendez-vous (appointment.manage, ou le praticien pour lui-même). Indice CONFIRM:… : points à confirmer dans p_confirmed.';

create or replace function public.update_appointment(
  p_appointment_id uuid, p_expected_updated_at timestamptz, p_type text, p_reason text, p_notes text default null)
returns public.appointments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.appointments := app.lock_appointment(p_appointment_id, p_expected_updated_at);
  v_type   text := upper(btrim(coalesce(p_type, '')));
  v_reason text := app.appointment_reason(p_reason);
  v_notes  text := app.optional_text(p_notes, 500, 'Remarque');
begin
  if app.appointment_state(v_row) not in ('SCHEDULED', 'CONFIRMED') then
    raise exception 'Seul un rendez-vous à venir peut être modifié.' using errcode = '22023';
  end if;
  if v_type not in ('CONSULTATION', 'FOLLOW_UP', 'ANTENATAL') then
    raise exception 'Type de rendez-vous inconnu.' using errcode = '22023';
  end if;
  if v_type = 'ANTENATAL' and exists (select 1 from public.patients p where p.id = v_row.patient_id and p.gender = 'M') then
    raise exception 'Une consultation prénatale concerne une patiente.' using errcode = '22023';
  end if;
  update public.appointments set appointment_type = v_type, reason = v_reason, notes = v_notes
  where id = v_row.id returning * into v_row;
  return v_row;
end;
$$;
comment on function public.update_appointment is 'Corrige le type, le motif ou la remarque d''un rendez-vous à venir.';

create or replace function public.confirm_appointment(
  p_appointment_id uuid, p_expected_updated_at timestamptz, p_confirmed boolean default true)
returns public.appointments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.appointments := app.lock_appointment(p_appointment_id, p_expected_updated_at);
begin
  if p_confirmed and exists (select 1 from public.patients p where p.id = v_row.patient_id and p.status = 'DECEASED') then
    raise exception 'Ce patient est enregistré comme décédé : annulez le rendez-vous.' using errcode = '22023';
  end if;
  if app.appointment_state(v_row) <> (case when p_confirmed then 'SCHEDULED' else 'CONFIRMED' end) then
    raise exception '%', case when p_confirmed then 'Seul un rendez-vous à venir, pas encore confirmé, peut être confirmé.'
                              else 'Ce rendez-vous n''est pas confirmé.' end using errcode = '22023';
  end if;
  update public.appointments
  set status = case when p_confirmed then 'CONFIRMED' else 'SCHEDULED' end,
      confirmed_at = case when p_confirmed then now() end,
      confirmed_by = case when p_confirmed then auth.uid() end
  where id = v_row.id returning * into v_row;
  perform app.emit_event(case when p_confirmed then 'appointment.confirmed' else 'appointment.unconfirmed' end,
                         'appointment', v_row.id, v_row.facility_id);
  return v_row;
end;
$$;
comment on function public.confirm_appointment is 'Le patient a dit qu''il viendra (p_confirmed faux : retire une confirmation notée par erreur).';

create or replace function public.reschedule_appointment(
  p_appointment_id      uuid,
  p_expected_updated_at timestamptz,
  p_practitioner_id     uuid,
  p_starts_at           timestamptz,
  p_duration_minutes    integer default null,
  p_confirmed           text[]  default '{}',
  p_request_id          uuid    default null
)
returns public.appointments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old     public.appointments;
  v_new     public.appointments;
  v_minutes integer;
begin
  select a.* into v_old from public.appointments a
  where a.id = p_appointment_id and a.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Ce rendez-vous est introuvable.' using errcode = 'P0002';
  end if;
  perform app.check_agenda_right(v_old.facility_id, v_old.practitioner_id);
  perform app.check_agenda_right(v_old.facility_id, p_practitioner_id);
  v_new := app.replayed_appointment(p_request_id, v_old.patient_id, p_practitioner_id, p_starts_at, v_old.id);
  if v_new.id is not null then
    return v_new;
  end if;

  v_old := app.lock_appointment(p_appointment_id, p_expected_updated_at);
  if app.appointment_state(v_old) not in ('SCHEDULED', 'CONFIRMED', 'NO_SHOW') then
    raise exception 'Ce rendez-vous ne peut plus être déplacé.' using errcode = '22023';
  end if;
  -- Sans durée indiquée, le rendez-vous garde la sienne.
  v_minutes := coalesce(p_duration_minutes, (extract(epoch from v_old.ends_at - v_old.starts_at) / 60)::integer);
  if exists (select 1 from public.appointments a where a.rescheduled_from_id = v_old.id) then
    raise exception 'Un nouveau rendez-vous a déjà été donné à la place de celui-ci.' using errcode = '22023';
  end if;
  if (v_old.practitioner_id, v_old.starts_at) is not distinct from (p_practitioner_id, p_starts_at)
     and v_minutes = extract(epoch from v_old.ends_at - v_old.starts_at) / 60 then
    raise exception 'Choisissez une autre date, une autre heure, une autre durée ou un autre praticien.' using errcode = '22023';
  end if;
  v_new := app.insert_appointment(v_old.facility_id, v_old.patient_id, p_practitioner_id, p_starts_at, v_minutes,
                                  v_old.appointment_type, v_old.reason, v_old.notes, p_confirmed, v_old.id, p_request_id);
  -- Un patient absent reste noté absent : son nouveau rendez-vous est relié à l'ancien.
  if v_old.status <> 'NO_SHOW' then
    update public.appointments set status = 'RESCHEDULED' where id = v_old.id;
  end if;
  perform app.emit_event('appointment.rescheduled', 'appointment', v_new.id, v_new.facility_id,
                         jsonb_build_object('previous_id', v_old.id));
  return v_new;
end;
$$;
comment on function public.reschedule_appointment is
  'Déplace un rendez-vous (ou en redonne un à un patient absent) : l''ancien reste, le nouveau y est relié et doit être reconfirmé.';

create or replace function public.cancel_appointment(
  p_appointment_id uuid, p_expected_updated_at timestamptz, p_origin text, p_reason text)
returns public.appointments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.appointments := app.lock_appointment(p_appointment_id, p_expected_updated_at);
  v_reason text := app.appointment_reason(p_reason);
begin
  if app.appointment_state(v_row) not in ('SCHEDULED', 'CONFIRMED') then
    raise exception 'Seul un rendez-vous à venir peut être annulé.' using errcode = '22023';
  end if;
  if p_origin is null or p_origin not in ('PATIENT', 'CLINIC') then
    raise exception 'Indiquez qui annule : le patient ou la clinique.' using errcode = '22023';
  end if;
  update public.appointments
  set status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid(), cancel_origin = p_origin, cancel_reason = v_reason
  where id = v_row.id returning * into v_row;
  perform app.emit_event('appointment.cancelled', 'appointment', v_row.id, v_row.facility_id,
                         jsonb_build_object('origin', p_origin));
  return v_row;
end;
$$;
comment on function public.cancel_appointment is 'Annule un rendez-vous à venir, avec qui annule et le motif.';

create or replace function public.mark_appointment_no_show(p_appointment_id uuid, p_expected_updated_at timestamptz)
returns public.appointments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.appointments := app.lock_appointment(p_appointment_id, p_expected_updated_at);
begin
  if not app.has_permission('appointment.manage', v_row.facility_id) then
    raise exception 'C''est l''accueil qui note les patients absents.' using errcode = '42501';
  end if;
  if app.appointment_state(v_row) not in ('SCHEDULED', 'CONFIRMED') then
    raise exception 'Ce rendez-vous n''attend plus le patient.' using errcode = '22023';
  end if;
  if v_row.starts_at > now() then
    raise exception 'L''heure du rendez-vous n''est pas encore passée.' using errcode = '22023';
  end if;
  -- Venu ce jour-là (après la prise du rendez-vous) sans être pointé : il n'est pas absent. Un jour
  -- passé, seulement si ce praticien l'a vu : l'arrivée peut alors être notée après coup.
  if exists (select 1 from public.encounters e
             where e.patient_id = v_row.patient_id and e.facility_id = v_row.facility_id and e.status <> 'CANCELLED'
               and e.arrival_date = app.org_local(v_row.organization_id, v_row.starts_at)::date
               and e.arrived_at >= v_row.created_at
               and (e.arrival_date = app.org_today(v_row.organization_id)
                    or v_row.practitioner_id in (select app.encounter_seen_by(e.id)))
               and not exists (select 1 from public.appointments a where a.encounter_id = e.id)) then
    raise exception 'Ce patient est venu à la clinique ce jour-là : notez son arrivée, ou déplacez le rendez-vous.'
      using errcode = '22023';
  end if;
  update public.appointments set status = 'NO_SHOW', no_show_at = now(), no_show_by = auth.uid()
  where id = v_row.id returning * into v_row;
  perform app.emit_event('appointment.no_show', 'appointment', v_row.id, v_row.facility_id);
  return v_row;
end;
$$;
comment on function public.mark_appointment_no_show is
  'Le patient n''est pas venu. S''il arrive en retard le même jour, check_in_appointment reste possible.';

-- L'accueil note l'arrivée : ouvre la venue (première file) ou relie celle que le patient a déjà.
create or replace function public.check_in_appointment(p_appointment_id uuid, p_expected_updated_at timestamptz)
returns public.appointments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org       uuid := app.current_organization_id();
  v_row       public.appointments;
  v_day       date;
  v_seen      public.encounters;
  v_encounter public.encounters;
begin
  if not exists (select 1 from public.appointments a
                 where a.id = p_appointment_id and a.organization_id = v_org
                   and a.facility_id in (select app.current_facility_ids())
                   and app.has_permission('appointment.manage', a.facility_id)
                   and app.has_permission('queue.manage', a.facility_id)) then
    raise exception 'Vous n''avez pas le droit de noter l''arrivée des patients.' using errcode = '42501';
  end if;
  v_row := app.lock_appointment(p_appointment_id, p_expected_updated_at);
  if app.appointment_state(v_row) not in ('SCHEDULED', 'CONFIRMED', 'NO_SHOW') then
    raise exception 'L''arrivée de ce patient est déjà notée, ou le rendez-vous n''est plus valable.' using errcode = '22023';
  end if;
  v_day := app.org_local(v_org, v_row.starts_at)::date;
  -- NO KEY : une consultation ou une facture créée au même moment (clé étrangère) ne bloque pas.
  perform 1 from public.patients p where p.id = v_row.patient_id for no key update;
  -- Venue terminée où ce praticien a vu le patient, sans que le rendez-vous soit pointé. Arrivée
  -- APRÈS la prise du rendez-vous : « revenez cet après-midi » n'est pas le passage du matin.
  select e.* into v_seen from public.encounters e
  where e.patient_id = v_row.patient_id and e.facility_id = v_row.facility_id and e.status = 'COMPLETED'
    and e.arrival_date = v_day and e.arrived_at >= v_row.created_at
    and v_row.practitioner_id in (select app.encounter_seen_by(e.id))
    and not exists (select 1 from public.appointments a where a.encounter_id = e.id)
  order by e.arrived_at desc limit 1;
  -- Un jour passé : seulement pour régulariser une telle venue.
  if v_day > app.org_today(v_org) or (v_day < app.org_today(v_org) and v_seen.id is null) then
    raise exception 'Ce rendez-vous n''est pas prévu aujourd''hui : déplacez-le, ou ouvrez une venue sans rendez-vous.'
      using errcode = '22023';
  end if;
  -- Toute la suite des déplacements : le remplaçant a pu être déplacé à son tour.
  if exists (with recursive chain as (
               select a.id, a.status from public.appointments a where a.rescheduled_from_id = v_row.id
               union all
               select a.id, a.status from public.appointments a join chain c on a.rescheduled_from_id = c.id)
             select 1 from chain c where c.status not in ('CANCELLED', 'RESCHEDULED')) then
    raise exception 'Un nouveau rendez-vous a déjà été donné à la place de celui-ci.' using errcode = '22023';
  end if;

  select e.* into v_encounter from public.encounters e
  where e.patient_id = v_row.patient_id and e.status = 'OPEN' and v_day = app.org_today(v_org) for update;
  if found then
    -- Déjà envoyé en file aujourd'hui (sans passer par le rendez-vous) : on relie sa venue.
    if v_encounter.facility_id <> v_row.facility_id or v_encounter.arrival_date <> app.org_today(v_org)
       or not exists (select 1 from public.queue_tickets t
                      where t.encounter_id = v_encounter.id and t.status in ('WAITING', 'CALLED', 'IN_SERVICE')) then
      raise exception 'Ce patient a déjà une venue en cours (urgences, hospitalisation ou venue d''un autre jour) : terminez-la d''abord.'
        using errcode = '22023';
    end if;
    -- Déjà reçu, ou en train de l'être, pour autre chose : ce passage n'est pas ce rendez-vous.
    if exists (select 1 from public.appointments a where a.encounter_id = v_encounter.id)
       or exists (select 1 from public.queue_tickets t join public.queues q on q.id = t.queue_id
                  where t.encounter_id = v_encounter.id and q.serve_permission = 'consultation.create'
                    and t.status in ('IN_SERVICE', 'COMPLETED') and t.called_by is distinct from v_row.practitioner_id) then
      raise exception 'Ce patient est déjà en cours de passage pour une autre consultation : notez cette arrivée quand elle sera terminée.'
        using errcode = '22023';
    end if;
  else
    v_encounter := v_seen;
    if v_encounter.id is null then
      -- Libellé neutre : la caisse lit le motif de la venue.
      v_encounter := public.open_encounter(v_row.patient_id, v_row.facility_id, 'Rendez-vous');
    end if;
  end if;
  update public.appointments
  set status = 'ARRIVED', arrived_at = now(), encounter_id = v_encounter.id, no_show_at = null, no_show_by = null
  where id = v_row.id returning * into v_row;
  perform app.emit_event('appointment.arrived', 'appointment', v_row.id, v_row.facility_id,
                         jsonb_build_object('encounter_id', v_encounter.id));
  return v_row;
end;
$$;
comment on function public.check_in_appointment is
  'Le patient est arrivé : ouvre sa venue et le place dans la première file (appointment.manage et queue.manage).';

-- =============================================================================
-- Lecture
-- =============================================================================

-- Rendez-vous d'une période (un praticien ou tous), ou d'un patient (p_patient_id, sans période).
create or replace function public.list_appointments(
  p_facility_id     uuid,
  p_from            date default null,
  p_to              date default null,
  p_practitioner_id uuid default null,
  p_patient_id      uuid default null,
  p_appointment_id  uuid default null
)
returns table (
  id uuid, appointment_number text, status text, appointment_type text, starts_at timestamptz, ends_at timestamptz,
  reason text, notes text, updated_at timestamptz,
  practitioner_id uuid, practitioner_name text, service_id uuid, service_name text,
  patient_id uuid, patient_number text, last_name text, first_name text, gender text, birth_date date,
  birth_date_is_estimated boolean, phone text, patient_status text,
  confirmed_at timestamptz, arrived_at timestamptz, encounter_id uuid,
  cancel_origin text, cancel_reason text, cancelled_at timestamptz,
  rescheduled_from_id uuid, previous_starts_at timestamptz, replaced_by_id uuid, replaced_starts_at timestamptz,
  practitioner_absent boolean, seen_by_name text, can_manage boolean, created_at timestamptz, created_by_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.current_organization_id();
  v_from timestamptz := app.org_day_start(v_org, p_from);
  v_to   timestamptz := app.org_day_start(v_org, p_to + 1);
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('appointment.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès aux rendez-vous.' using errcode = '42501';
  end if;
  if p_patient_id is null and p_appointment_id is null
     and (p_from is null or p_to is null or p_to < p_from or p_to > p_from + 61) then
    raise exception 'Choisissez une période de deux mois au plus.' using errcode = '22023';
  end if;
  -- Jamais de liste coupée sans le dire.
  if (select count(*) from (
        select 1 from public.appointments a
        where a.facility_id = p_facility_id and a.organization_id = v_org
          and (p_appointment_id is null or a.id = p_appointment_id)
          and (p_patient_id is null or a.patient_id = p_patient_id)
          and (p_practitioner_id is null or a.practitioner_id = p_practitioner_id)
          and (v_from is null or a.starts_at >= v_from) and (v_to is null or a.starts_at < v_to)
        limit 2001) x) > 2000 then
    raise exception 'Trop de rendez-vous sur cette période : choisissez une période plus courte ou un seul praticien.'
      using errcode = '22023';
  end if;
  return query
  with doctors as materialized (
    -- Une fois par praticien, pas une fois par rendez-vous.
    select d.pid, app.can_manage_agenda(p_facility_id, d.pid) as manageable,
           app.is_bookable(d.pid, p_facility_id)
             and exists (select 1 from public.practitioner_agendas g
                         where g.practitioner_id = d.pid and g.facility_id = p_facility_id and g.is_active) as receives
    from (select distinct a.practitioner_id as pid from public.appointments a
          where a.facility_id = p_facility_id and a.organization_id = v_org
            and (v_from is null or a.starts_at >= v_from) and (v_to is null or a.starts_at < v_to)
            and (p_appointment_id is null or a.id = p_appointment_id)
            and (p_patient_id is null or a.patient_id = p_patient_id)
            and (p_practitioner_id is null or a.practitioner_id = p_practitioner_id)) d
  )
  select a.id, a.appointment_number::text, st.state, a.appointment_type::text, a.starts_at, a.ends_at,
         a.reason::text, a.notes::text, a.updated_at,
         a.practitioner_id, pr.display_name::text, a.service_id, s.name::text,
         p.id, p.patient_number::text, p.last_name::text, p.first_name::text, p.gender::text, p.birth_date,
         p.birth_date_is_estimated, p.phone::text, p.status::text,
         a.confirmed_at, a.arrived_at, a.encounter_id,
         a.cancel_origin::text, a.cancel_reason::text, a.cancelled_at,
         a.rescheduled_from_id, prev.starts_at, next.id, next.starts_at,
         -- À déplacer, ou (patient arrivé) à confier à un autre praticien.
         case when st.state in ('SCHEDULED', 'CONFIRMED') and a.ends_at > now()
                then not doc.receives or app.practitioner_is_absent(a.practitioner_id, a.facility_id, a.starts_at, a.ends_at)
              when st.state = 'ARRIVED'
                then not app.is_bookable(a.practitioner_id, a.facility_id)
                     or app.practitioner_is_absent(a.practitioner_id, a.facility_id, now(), now() + interval '1 second')
              else false end,
         case when st.state in ('IN_PROGRESS', 'COMPLETED')
              then (select string_agg(sp.display_name, ', ' order by sp.display_name)::text
                    from app.encounter_seen_by(a.encounter_id) sb (uid) join public.profiles sp on sp.id = sb.uid) end,
         doc.manageable, a.created_at, cr.display_name::text
  from public.appointments a
  cross join lateral (select app.appointment_state(a) as state) st
  join doctors doc on doc.pid = a.practitioner_id
  join public.patients p on p.id = a.patient_id
  join public.profiles pr on pr.id = a.practitioner_id
  join public.services s on s.id = a.service_id
  left join public.profiles cr on cr.id = a.created_by
  left join public.appointments prev on prev.id = a.rescheduled_from_id
  left join public.appointments next on next.rescheduled_from_id = a.id
  where a.facility_id = p_facility_id and a.organization_id = v_org
    and (p_appointment_id is null or a.id = p_appointment_id)
    and (p_patient_id is null or a.patient_id = p_patient_id)
    and (p_practitioner_id is null or a.practitioner_id = p_practitioner_id)
    and (v_from is null or a.starts_at >= v_from) and (v_to is null or a.starts_at < v_to)
  order by a.starts_at, pr.display_name, a.appointment_number;
end;
$$;
comment on function public.list_appointments is
  'Rendez-vous d''une période, d''un patient ou un seul (appointment.view). practitioner_absent : à déplacer ou à confier à un autre ; seen_by_name vide sur un rendez-vous terminé : reparti sans être vu.';

-- Contrôles et prochaines visites demandés à la fin d'une consultation ou d'une CPN, sans rendez-vous.
-- Seule la date est montrée : ni le diagnostic, ni le fait qu'il s'agit d'une grossesse.
create or replace function public.follow_ups_to_book(p_facility_id uuid)
returns table (
  patient_id uuid, patient_number text, last_name text, first_name text, phone text,
  practitioner_id uuid, practitioner_name text, practitioner_bookable boolean, due_date date, requested_on date)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.current_organization_id();
  v_today date := app.org_today(v_org);
  v_all   boolean;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not (app.has_permission('appointment.manage', p_facility_id)
             or app.has_permission('appointment.manage_own', p_facility_id)) then
    raise exception 'Vous n''avez pas le droit de programmer des contrôles.' using errcode = '42501';
  end if;
  v_all := app.has_permission('appointment.manage', p_facility_id);
  return query
  with source as (
    select c.patient_id as pid, c.doctor_id as uid, c.follow_up_date as due, app.org_local(v_org, c.signed_at)::date as asked, c.signed_at as at
    from public.consultations c
    where c.facility_id = p_facility_id and c.organization_id = v_org and c.status = 'SIGNED'
    union all
    select v.patient_id, v.author_id, v.next_visit_date, app.org_local(v_org, v.visited_at)::date, v.visited_at
    from public.antenatal_visits v
    -- Grossesse terminée (accouchement, perte, transfert) : on ne rappelle pas la patiente.
    join public.pregnancies g on g.id = v.pregnancy_id and g.status = 'ONGOING'
    where v.facility_id = p_facility_id and v.organization_id = v_org
  ), latest as (
    -- La dernière date demandée par ce praticien remplace les précédentes.
    select distinct on (s.pid, s.uid) s.* from source s where s.due is not null order by s.pid, s.uid, s.at desc
  )
  select p.id, p.patient_number::text, p.last_name::text, p.first_name::text, p.phone::text,
         pr.id, pr.display_name::text,
         app.is_bookable(pr.id, p_facility_id)
           and exists (select 1 from public.practitioner_agendas g
                       where g.practitioner_id = pr.id and g.facility_id = p_facility_id and g.is_active),
         l.due, l.asked
  from latest l
  join public.patients p on p.id = l.pid and p.status = 'ACTIVE'
  join public.profiles pr on pr.id = l.uid
  where l.due >= v_today - 30
    and (v_all or l.uid = auth.uid())
    -- Revu par ce praticien vers la date prévue (un passage bien plus tôt, pour autre chose, ne compte pas).
    and not exists (select 1 from source s where s.pid = l.pid and s.uid = l.uid and s.at > l.at
                      and app.org_local(v_org, s.at)::date >= l.due - 14)
    -- Programmé chez lui, ou comme contrôle chez un collègue vers la date prévue. Un rendez-vous manqué ne compte pas :
    -- ce patient est à rappeler.
    and not exists (select 1 from public.appointments a
                    cross join lateral (select app.appointment_state(a) as state) st
                    where a.patient_id = l.pid and a.facility_id = p_facility_id
                      and (a.practitioner_id = l.uid
                           or (a.appointment_type in ('FOLLOW_UP', 'ANTENATAL')
                               and app.org_local(v_org, a.starts_at)::date between l.due - 14 and l.due + 30))
                      and app.org_local(v_org, a.starts_at)::date > l.asked
                      and ((st.state in ('SCHEDULED', 'CONFIRMED') and app.org_local(v_org, a.starts_at)::date >= v_today)
                           or st.state in ('ARRIVED', 'IN_PROGRESS')
                           or (st.state = 'COMPLETED' and a.appointment_type in ('FOLLOW_UP', 'ANTENATAL')
                               and exists (select 1 from app.encounter_seen_by(a.encounter_id)))))
  order by l.due, p.last_name, p.first_name
  limit 500;
end;
$$;
comment on function public.follow_ups_to_book is
  'Contrôles demandés par un praticien et pas encore programmés (dépassés de 30 jours au plus). Sans raison médicale.';

-- =============================================================================
-- File d'attente : heure du rendez-vous affichée ; « appeler le suivant » laisse à chaque
-- praticien ses patients.
-- =============================================================================

-- Rendez-vous des venues en cours, pour toute personne qui voit la file (heure et praticien seulement).
create or replace function app.encounter_appointments(p_facility_id uuid)
returns table (encounter_id uuid, starts_at timestamptz, practitioner_id uuid, practitioner_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.encounter_id, a.starts_at, a.practitioner_id, pr.display_name::text
  from public.appointments a
  join public.encounters e on e.id = a.encounter_id and e.status = 'OPEN'
  join public.profiles pr on pr.id = a.practitioner_id
  where a.facility_id = p_facility_id and a.status = 'ARRIVED'
    and a.organization_id = app.current_organization_id() and app.has_permission('queue.view', p_facility_id)
$$;
revoke all on function app.encounter_appointments(uuid) from public;
grant execute on function app.encounter_appointments(uuid) to authenticated, service_role;

-- queue_board (redéfinie, sinon identique à 20261213000600) : heure et praticien du rendez-vous.
drop function public.queue_board(uuid);
create function public.queue_board(p_facility_id uuid)
returns table (
  ticket_id               uuid,
  queue_id                uuid,
  status                  text,
  priority                text,
  enqueued_at             timestamptz,
  requeued_at             timestamptz,
  no_show_count           smallint,
  called_at               timestamptz,
  called_by               uuid,
  called_by_name          text,
  started_at              timestamptz,
  encounter_id            uuid,
  encounter_number        text,
  daily_number            integer,
  reason                  text,
  arrived_at              timestamptz,
  patient_id              uuid,
  patient_number          text,
  last_name               text,
  first_name              text,
  gender                  text,
  birth_date              date,
  birth_date_is_estimated boolean,
  appointment_at          timestamptz,
  appointment_practitioner_id   uuid,
  appointment_practitioner_name text
)
language sql
stable
security invoker
set search_path = ''
as $$
  select t.id, t.queue_id, t.status::text, t.priority::text, t.enqueued_at, t.requeued_at, t.no_show_count,
         t.called_at, t.called_by, pr.display_name::text, t.started_at,
         e.id, e.encounter_number::text, e.daily_number, e.reason::text, e.arrived_at,
         p.id, p.patient_number::text, p.last_name::text, p.first_name::text, p.gender::text,
         p.birth_date, p.birth_date_is_estimated,
         ra.starts_at, ra.practitioner_id, ra.practitioner_name
  from public.queue_tickets t
  join public.encounters e on e.id = t.encounter_id
  join public.patients p on p.id = t.patient_id
  left join public.profiles pr on pr.id = t.called_by
  left join app.encounter_appointments(p_facility_id) ra on ra.encounter_id = e.id
  where t.facility_id = p_facility_id
    and t.status in ('WAITING', 'CALLED', 'IN_SERVICE')
  order by t.queue_id, (t.status = 'WAITING'), (t.priority = 'URGENT') desc,
           coalesce(t.requeued_at, t.enqueued_at), t.enqueued_at
$$;
comment on function public.queue_board is
  'Tickets actifs d''un établissement (appelés et en cours d''abord, puis ordre de passage), avec le rendez-vous éventuel.';

-- call_next_ticket (redéfinie, sinon identique à 20261213000600).
create or replace function public.call_next_ticket(p_queue_id uuid)
returns public.queue_tickets
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_queue  public.queues;
  v_ticket public.queue_tickets;
begin
  select q.* into v_queue from public.queues q
  where q.id = p_queue_id and q.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Cette file est introuvable.' using errcode = 'P0002';
  end if;
  if v_queue.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('queue.call', v_queue.facility_id)
     or not app.has_permission(v_queue.serve_permission, v_queue.facility_id) then
    raise exception 'Vous ne pouvez pas appeler les patients de cette file.' using errcode = '42501';
  end if;
  perform app.lock_caller(p_queue_id);

  select t.* into v_ticket from public.queue_tickets t
  where t.queue_id = p_queue_id and t.status in ('CALLED', 'IN_SERVICE') and t.called_by = auth.uid()
  order by t.called_at limit 1;
  if found then
    return v_ticket;
  end if;

  -- SKIP LOCKED : deux postes qui appellent en même temps n'obtiennent pas le même patient.
  select t.* into v_ticket from public.queue_tickets t
  where t.queue_id = p_queue_id and t.status = 'WAITING'
    -- Chez le médecin : le patient attendu par un autre praticien lui est laissé (sauf URGENT) ;
    -- call_ticket permet toujours de l'appeler par son nom.
    and (v_queue.serve_permission <> 'consultation.create' or t.priority = 'URGENT'
         or not exists (select 1 from public.appointments a
                        where a.encounter_id = t.encounter_id and a.status = 'ARRIVED'
                          and a.practitioner_id <> auth.uid()
                          -- Praticien absent ou parti : son patient n'est plus réservé, un autre le prend.
                          and app.is_bookable(a.practitioner_id, a.facility_id)
                          and not app.practitioner_is_absent(a.practitioner_id, a.facility_id, now(), now() + interval '1 second')))
  order by (t.priority = 'URGENT') desc, coalesce(t.requeued_at, t.enqueued_at), t.enqueued_at
  limit 1
  for update skip locked;
  if not found then
    return null;
  end if;

  update public.queue_tickets
  set status = 'CALLED', called_at = now(), called_by = auth.uid()
  where id = v_ticket.id
  returning * into v_ticket;
  return v_ticket;
end;
$$;
comment on function public.call_next_ticket is
  'Appelle le patient suivant (URGENT d''abord, puis ordre d''arrivée), sauf ceux qui ont rendez-vous avec un autre praticien.';

-- -----------------------------------------------------------------------------
-- Droits d'exécution
-- -----------------------------------------------------------------------------
do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname in
             ('save_practitioner_agenda', 'add_practitioner_absence', 'cancel_practitioner_absence', 'bookable_practitioners',
              'appointment_slots', 'book_appointment', 'update_appointment', 'confirm_appointment', 'reschedule_appointment',
              'cancel_appointment', 'mark_appointment_no_show', 'check_in_appointment', 'list_appointments',
              'follow_ups_to_book', 'queue_board') loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end;
$$;
