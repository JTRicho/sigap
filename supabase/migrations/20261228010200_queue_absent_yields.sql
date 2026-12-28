-- =============================================================================
-- File d'attente : un patient absent laisse passer le suivant, même s'il est URGENT.
--
-- Avant : un URGENT absent, remis en attente, restait en tête. « Appeler le suivant »
-- ramenait donc toujours le même patient et bloquait la file.
-- Maintenant : le patient remis en attente (absent, éloigné un moment, consultation
-- abandonnée avec retour en file) CÈDE UN TOUR, dans toutes les files :
--   - un URGENT absent reprend la tête dès qu'un autre patient a été appelé ;
--   - un URGENT présent qu'un médecin remet en attente reste en tête pour ses collègues ;
--   - un patient NORMAL passe derrière ceux qui attendaient, comme avant.
-- Son heure d'arrivée réelle n'est jamais modifiée.
-- =============================================================================

alter table public.queue_tickets
  add column absent_at   timestamptz,
  add column returned_by jsonb not null default '{}'::jsonb;
comment on column public.queue_tickets.absent_at is
  'Dernière absence à l''appel : le patient cède un tour à tous les appelants.';
comment on column public.queue_tickets.returned_by is
  'Qui a remis ce patient en attente, et quand ({"<profil>": "<heure>"}) : son appel suivant ramène quelqu''un d''autre.';

-- Derniers appels de chaque personne dans chaque file (quelques lignes par file, jamais lue en direct).
create table app.queue_call_marks (
  queue_id   uuid not null references public.queues (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  called_at  timestamptz not null,
  passed_at  timestamptz,
  primary key (queue_id, profile_id)
);
alter table app.queue_call_marks enable row level security;
revoke all on app.queue_call_marks from public, anon, authenticated;
comment on table app.queue_call_marks is 'Dernier appel de chaque personne dans une file ; sert à savoir si un patient remis en attente a déjà cédé son tour.';
comment on column app.queue_call_marks.passed_at is
  'Dernier appel qui compte pour une urgence absente : un patient NORMAL appelé, ou un URGENT appelé et présent. Un URGENT absent ne compte pas : deux urgences absentes se rappelleraient sinon l''une l''autre sans fin.';

-- Des déclencheurs plutôt que chaque fonction : requeue_ticket et abandon_consultation
-- remettent en attente, call_next_ticket et call_ticket appellent.
create or replace function app.note_ticket_return()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'CALLED' then
    new.absent_at := new.requeued_at;
  end if;
  if old.called_by is not null then
    new.returned_by := new.returned_by || jsonb_build_object(old.called_by::text, new.requeued_at);
  end if;
  return new;
end;
$$;
create trigger note_ticket_return before update of status on public.queue_tickets
  for each row when (new.status = 'WAITING' and old.status in ('CALLED', 'IN_SERVICE') and new.requeued_at is not null)
  execute function app.note_ticket_return();

create or replace function app.note_ticket_call()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'CALLED' then
    insert into app.queue_call_marks as m (queue_id, profile_id, called_at, passed_at)
    values (new.queue_id, new.called_by, clock_timestamp(),
            case when new.priority = 'NORMAL' then clock_timestamp() end)
    on conflict (queue_id, profile_id) do update
      set called_at = excluded.called_at, passed_at = coalesce(excluded.passed_at, m.passed_at);
  else
    -- Patient présent : son appel (le dernier de cette personne) compte, à l'heure de l'appel.
    update app.queue_call_marks set passed_at = called_at
    where queue_id = new.queue_id and profile_id = new.called_by;
  end if;
  return null;
end;
$$;
create trigger note_ticket_call after update of status on public.queue_tickets
  for each row when (new.status in ('CALLED', 'IN_SERVICE') and old.status <> new.status and new.called_by is not null)
  execute function app.note_ticket_call();
revoke all on function app.note_ticket_return(), app.note_ticket_call() from public;

-- -----------------------------------------------------------------------------
-- ticket_call_rank : rang d'appel d'un ticket en attente, pour une personne.
-- 0 urgence, 1 normal, 2 et 3 : remis en attente et n'ayant pas encore cédé un tour :
--   - absent : tant que personne n'a appelé un autre patient depuis ;
--   - pour la personne qui l'a remis en attente : tant qu'elle n'a appelé personne d'autre.
-- SECURITY DEFINER pour lire queue_call_marks ; ne renvoie qu'un rang.
-- -----------------------------------------------------------------------------
create or replace function app.ticket_call_rank(p_ticket public.queue_tickets, p_user_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when p_ticket.requeued_at is not null and (
           (p_ticket.absent_at is not null and not exists (
              select 1 from app.queue_call_marks m
              where m.queue_id = p_ticket.queue_id
                and case when p_ticket.priority = 'URGENT' then m.passed_at else m.called_at end > p_ticket.absent_at))
           or (p_ticket.returned_by ? p_user_id::text and not exists (
              select 1 from app.queue_call_marks m
              where m.queue_id = p_ticket.queue_id and m.profile_id = p_user_id
                and case when p_ticket.priority = 'URGENT' then m.passed_at else m.called_at end
                    > (p_ticket.returned_by ->> p_user_id::text)::timestamptz)))
         then 2 else 0 end
       + case when p_ticket.priority = 'URGENT' then 0 else 1 end
$$;
comment on function app.ticket_call_rank is
  'Rang de passage d''un ticket en attente pour cette personne : 0 urgence, 1 normal, 2 et 3 remis en attente qui cèdent encore un tour.';
-- Lue par queue_board, qui s'exécute avec les droits de l'utilisateur.
revoke all on function app.ticket_call_rank(public.queue_tickets, uuid) from public;
grant execute on function app.ticket_call_rank(public.queue_tickets, uuid) to authenticated, service_role;

-- call_next_ticket (redéfinie, sinon identique à 20261224000100) : ordre par ticket_call_rank.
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
  order by app.ticket_call_rank(t, auth.uid()), coalesce(t.requeued_at, t.enqueued_at), t.enqueued_at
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
  'Appelle le patient suivant (URGENT d''abord, puis ordre d''arrivée ; un patient remis en attente cède un tour), sauf ceux qui ont rendez-vous avec un autre praticien.';

-- queue_board (redéfinie, sinon identique à 20261224000100) : même ordre que l'appel.
create or replace function public.queue_board(p_facility_id uuid)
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
  order by t.queue_id, (t.status = 'WAITING'),
           case when t.status = 'WAITING' then app.ticket_call_rank(t, auth.uid()) else 0 end,
           (t.priority = 'URGENT') desc,
           coalesce(t.requeued_at, t.enqueued_at), t.enqueued_at
$$;
