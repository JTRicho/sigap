-- =============================================================================
-- Rendez-vous (3/4) : appels de la veille restés sans réponse, et deux précautions sur les agendas.
-- =============================================================================

-- Appels sans réponse. Un rendez-vous déplacé repart de zéro : ces colonnes ne sont pas recopiées.
alter table public.appointments
  add column last_call_at     timestamptz,
  add column unanswered_calls smallint not null default 0,
  add constraint appointments_calls_coherent
    check (unanswered_calls >= 0 and (last_call_at is null) = (unanswered_calls = 0));
comment on column public.appointments.last_call_at is 'Dernier appel de l''accueil resté sans réponse.';

create function public.record_unanswered_call(p_appointment_id uuid, p_expected_updated_at timestamptz)
returns public.appointments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.appointments := app.lock_appointment(p_appointment_id, p_expected_updated_at);
begin
  if app.appointment_state(v_row) not in ('SCHEDULED', 'CONFIRMED') then
    raise exception 'Seul un rendez-vous à venir donne lieu à un appel.' using errcode = '22023';
  end if;
  update public.appointments
  set last_call_at = now(), unanswered_calls = least(unanswered_calls + 1, 999)
  where id = v_row.id returning * into v_row;
  return v_row;
end;
$$;
comment on function public.record_unanswered_call is 'L''accueil a appelé le patient, sans réponse (mêmes droits que la modification du rendez-vous).';
revoke all on function public.record_unanswered_call(uuid, timestamptz) from public, anon;
grant execute on function public.record_unanswered_call(uuid, timestamptz) to authenticated, service_role;

-- save_practitioner_agenda (sinon identique à 20261224000100) : fermeture possible quand le service a fermé.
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
                   and s.service_type in ('MEDICAL', 'SURGICAL'))
     -- Fermer un agenda reste possible même si son service a fermé avant lui.
     and not (p_is_active is false and exists (
       select 1 from public.practitioner_agendas g
       where g.practitioner_id = p_practitioner_id and g.facility_id = p_facility_id and g.service_id = p_service_id)) then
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

-- add_practitioner_absence (sinon identique à 20261224000100) : début trop ancien refusé.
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
  -- Une absence commencée se note après coup ; une année mal tapée (« 0026 »), non.
  if p_starts_at < now() - interval '1 year' then
    raise exception 'Le début de l''absence est trop ancien : vérifiez la date.' using errcode = '22023';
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

-- list_appointments (sinon identique à 20261224000100) : appels sans réponse.
drop function public.list_appointments(uuid, date, date, uuid, uuid, uuid);
create function public.list_appointments(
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
  practitioner_absent boolean, seen_by_name text, can_manage boolean, created_at timestamptz, created_by_name text,
  last_call_at timestamptz, unanswered_calls smallint)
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
         doc.manageable, a.created_at, cr.display_name::text,
         a.last_call_at, a.unanswered_calls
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
revoke all on function public.list_appointments(uuid, date, date, uuid, uuid, uuid) from public, anon;
grant execute on function public.list_appointments(uuid, date, date, uuid, uuid, uuid) to authenticated, service_role;
