-- =============================================================================
-- Venues (encounters) et files d'attente (queues, queue_tickets)
-- Conception : document « moteur de parcours patient » §4 à §18, version MVP :
--   accueil → constantes → caisse → médecin, un circuit linéaire par établissement.
--
-- - Une VENUE (encounter) = un passage du patient à la clinique (numéro VIS-AAAA-NNNNNN,
--   et un numéro du jour « N° 7 » appelé à voix haute).
-- - Une FILE (queue) = un poste (constantes, caisse, consultation), dans l'ordre du circuit.
-- - Un TICKET = la place du patient dans une file. Une venue n'a qu'un ticket actif à la fois.
--
-- Statuts d'un ticket : WAITING (en attente) → CALLED (appelé) → IN_SERVICE (pris en charge)
--   → COMPLETED (terminé ; un ticket est créé dans la file suivante).
--   CALLED → WAITING si le patient ne répond pas (« absent ») : l'heure d'arrivée réelle
--   est gardée, on note seulement l'heure de remise en file (§15 : ne jamais la modifier).
--   CANCELLED si la venue est annulée.
-- Priorité : NORMAL ou URGENT (le document en prévoit six ; deux suffisent au MVP,
--   la liste pourra s'allonger). Un URGENT passe devant les NORMAL.
--
-- Écriture uniquement par les fonctions ci-dessous (SECURITY DEFINER), lecture par RLS.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- queues : paramétrage des postes du circuit (un par établissement et par étape)
-- -----------------------------------------------------------------------------
create table public.queues (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid         not null references public.organizations (id),
  facility_id      uuid         not null,
  service_id       uuid         references public.services (id),
  code             varchar(30)  not null check (code ~ '^[A-Z][A-Z0-9_]*$'),
  name             varchar(100) not null check (btrim(name) <> ''),
  step_order       smallint     not null check (step_order > 0),
  serve_permission varchar(100) not null references public.permissions (code),
  is_active        boolean      not null default true,
  created_at       timestamptz  not null default now(),
  created_by       uuid         default auth.uid(),
  updated_at       timestamptz  not null default now(),
  updated_by       uuid,
  constraint queues_code_unique unique (facility_id, code),
  constraint queues_step_unique unique (facility_id, step_order),
  constraint queues_id_facility_unique unique (id, facility_id),
  constraint queues_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.queues is 'Files d''attente (postes du circuit patient), dans l''ordre step_order.';
comment on column public.queues.step_order is 'Ordre dans le circuit : à la fin d''un ticket, le patient passe à la file active suivante.';
comment on column public.queues.serve_permission is 'Permission métier exigée (en plus de queue.call) pour appeler et servir les patients de cette file.';

create trigger set_created_by before insert on public.queues
  for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.queues
  for each row execute function app.set_updated_at();
create trigger audit after insert or update or delete on public.queues
  for each row execute function app.audit_row('admin');

-- -----------------------------------------------------------------------------
-- encounters : venues
-- -----------------------------------------------------------------------------
create table public.encounters (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid         not null references public.organizations (id),
  facility_id      uuid         not null,
  patient_id       uuid         not null,
  encounter_number varchar(30)  not null,
  arrival_date     date         not null,
  daily_number     integer      not null check (daily_number > 0),
  reason           varchar(200),
  priority         varchar(10)  not null default 'NORMAL' check (priority in ('NORMAL', 'URGENT')),
  status           varchar(20)  not null default 'OPEN' check (status in ('OPEN', 'COMPLETED', 'CANCELLED')),
  arrived_at       timestamptz  not null default now(),
  closed_at        timestamptz,
  cancel_reason    varchar(200),
  created_at       timestamptz  not null default now(),
  created_by       uuid         default auth.uid(),
  updated_at       timestamptz  not null default now(),
  updated_by       uuid,
  constraint encounters_number_unique unique (organization_id, encounter_number),
  constraint encounters_daily_unique unique (facility_id, arrival_date, daily_number),
  constraint encounters_ticket_target unique (id, facility_id, patient_id),
  constraint encounters_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint encounters_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint encounters_closed_coherent check ((status = 'OPEN') = (closed_at is null)),
  constraint encounters_cancel_reason check (status <> 'CANCELLED' or cancel_reason is not null)
);
comment on table public.encounters is 'Venues (épisodes de soins, doc. parcours §4). Écriture via open_encounter / complete_ticket / cancel_encounter.';
comment on column public.encounters.daily_number is 'Numéro du jour dans l''établissement (appelé à voix haute), repart à 1 chaque jour.';
comment on column public.encounters.arrival_date is 'Date d''arrivée à l''heure de l''organisation.';

create index encounters_patient_idx on public.encounters (patient_id, arrived_at desc);
create index encounters_facility_status_idx on public.encounters (facility_id, status);
-- Une seule venue en cours par patient.
create unique index encounters_one_open_idx on public.encounters (patient_id) where status = 'OPEN';

create trigger set_created_by before insert on public.encounters
  for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.encounters
  for each row execute function app.set_updated_at();
create trigger assign_number before insert on public.encounters
  for each row execute function app.assign_document_number('ENCOUNTER', 'encounter_number');
create trigger audit after insert or update or delete on public.encounters
  for each row execute function app.audit_row('queue');

-- -----------------------------------------------------------------------------
-- queue_tickets : place d'un patient dans une file
-- -----------------------------------------------------------------------------
create table public.queue_tickets (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid        not null references public.organizations (id),
  facility_id        uuid        not null,
  encounter_id       uuid        not null,
  patient_id         uuid        not null,
  queue_id           uuid        not null,
  priority           varchar(10) not null default 'NORMAL' check (priority in ('NORMAL', 'URGENT')),
  status             varchar(20) not null default 'WAITING'
                       check (status in ('WAITING', 'CALLED', 'IN_SERVICE', 'COMPLETED', 'CANCELLED')),
  enqueued_at        timestamptz not null default now(),
  requeued_at        timestamptz,
  no_show_count      smallint    not null default 0 check (no_show_count >= 0),
  called_at          timestamptz,
  called_by          uuid        references public.profiles (id),
  started_at         timestamptz,
  completed_at       timestamptz,
  completed_by       uuid        references public.profiles (id),
  previous_ticket_id uuid        references public.queue_tickets (id),
  created_at         timestamptz not null default now(),
  created_by         uuid        default auth.uid(),
  updated_at         timestamptz not null default now(),
  updated_by         uuid,
  -- Même établissement et même patient que la venue ; file du même établissement.
  constraint queue_tickets_encounter_coherent
    foreign key (encounter_id, facility_id, patient_id) references public.encounters (id, facility_id, patient_id),
  constraint queue_tickets_queue_same_facility
    foreign key (queue_id, facility_id) references public.queues (id, facility_id),
  constraint queue_tickets_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint queue_tickets_called_coherent check (status not in ('CALLED', 'IN_SERVICE') or called_at is not null),
  constraint queue_tickets_completed_coherent check ((status = 'COMPLETED') = (completed_at is not null))
);
comment on table public.queue_tickets is 'Tickets de file d''attente. Écriture via les fonctions open_encounter, call_next_ticket, call_ticket, start_ticket, requeue_ticket, complete_ticket, cancel_encounter.';
comment on column public.queue_tickets.enqueued_at is 'Heure réelle d''entrée dans la file (jamais modifiée).';
comment on column public.queue_tickets.requeued_at is 'Dernière remise en file après un appel sans réponse ; sert à l''ordre de passage.';

-- Un seul ticket actif par venue.
create unique index queue_tickets_one_active_idx on public.queue_tickets (encounter_id)
  where status in ('WAITING', 'CALLED', 'IN_SERVICE');
-- Ordre de passage dans une file.
create index queue_tickets_order_idx on public.queue_tickets
  (queue_id, (priority = 'URGENT') desc, (coalesce(requeued_at, enqueued_at)))
  where status = 'WAITING';
create index queue_tickets_facility_active_idx on public.queue_tickets (facility_id)
  where status in ('WAITING', 'CALLED', 'IN_SERVICE');
create index queue_tickets_encounter_idx on public.queue_tickets (encounter_id);
create index queue_tickets_patient_idx on public.queue_tickets (patient_id);

create trigger set_created_by before insert on public.queue_tickets
  for each row execute function app.set_created_by();
create trigger set_updated_at before update on public.queue_tickets
  for each row execute function app.set_updated_at();
create trigger audit after insert or update or delete on public.queue_tickets
  for each row execute function app.audit_row('queue');

-- -----------------------------------------------------------------------------
-- RLS : lecture pour qui a queue.view sur l'établissement ; aucune écriture directe.
-- -----------------------------------------------------------------------------
alter table public.queues enable row level security;
alter table public.encounters enable row level security;
alter table public.queue_tickets enable row level security;

create policy queues_select on public.queues
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('queue.view', facility_id));
create policy encounters_select on public.encounters
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('queue.view', facility_id));
create policy queue_tickets_select on public.queue_tickets
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('queue.view', facility_id));

revoke all on public.queues, public.encounters, public.queue_tickets from anon;
revoke insert, update, delete on public.queues, public.encounters, public.queue_tickets from authenticated;
grant select on public.queues, public.encounters, public.queue_tickets to authenticated;

-- Temps réel : les écrans de file sont prévenus de chaque changement de ticket
-- (Supabase Realtime applique la RLS ci-dessus à chaque abonné).
do $$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.queue_tickets;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Aides internes
-- -----------------------------------------------------------------------------

-- Date du jour à l'heure de l'organisation.
create or replace function app.org_today(p_organization_id uuid)
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone coalesce(
            (select o.timezone from public.organizations o where o.id = p_organization_id),
            'Africa/Porto-Novo'))::date
$$;

-- Contrôle du droit de servir la file du ticket, PUIS verrou sur le ticket (quelqu'un
-- sans ce droit ne peut donc pas bloquer un ticket). Lève une erreur claire sinon.
create or replace function app.lock_ticket_for_service(p_ticket_id uuid)
returns public.queue_tickets
language plpgsql
set search_path = ''
as $$
declare
  v_ticket public.queue_tickets;
  v_perm   text;
begin
  select t.* into v_ticket
  from public.queue_tickets t
  where t.id = p_ticket_id and t.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Ce ticket est introuvable.' using errcode = 'P0002';
  end if;
  select q.serve_permission into v_perm from public.queues q where q.id = v_ticket.queue_id;
  if v_ticket.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('queue.call', v_ticket.facility_id)
     or not app.has_permission(v_perm, v_ticket.facility_id) then
    raise exception 'Vous ne pouvez pas servir les patients de cette file.' using errcode = '42501';
  end if;
  select t.* into v_ticket from public.queue_tickets t where t.id = p_ticket_id for update;
  return v_ticket;
end;
$$;

-- Un appel à la fois par personne et par file : un double clic attend la fin du premier
-- appel (et voit alors le patient déjà appelé) au lieu d'appeler un second patient.
create or replace function app.lock_caller(p_queue_id uuid)
returns void
language sql
set search_path = ''
as $$
  select pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('queue_call:' || p_queue_id::text || ':' || auth.uid()::text, 0))
$$;

revoke all on function app.org_today(uuid), app.lock_ticket_for_service(uuid), app.lock_caller(uuid) from public;
grant execute on function app.org_today(uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- open_encounter : l'accueil ouvre une venue et place le patient dans la première file
-- (ou dans la file choisie, ex. directement en consultation pour une urgence).
-- -----------------------------------------------------------------------------
create or replace function public.open_encounter(
  p_patient_id     uuid,
  p_facility_id    uuid,
  p_reason         text default null,
  p_priority       text default 'NORMAL',
  p_first_queue_id uuid default null
)
returns public.encounters
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org       uuid := app.current_organization_id();
  v_patient   public.patients;
  v_queue     public.queues;
  v_today     date;
  v_daily     integer;
  v_encounter public.encounters;
  v_priority  text := upper(btrim(coalesce(p_priority, 'NORMAL')));
begin
  if v_org is null or p_facility_id is null
     or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('queue.manage', p_facility_id) then
    raise exception 'Vous n''avez pas le droit d''orienter des patients dans cet établissement.'
      using errcode = '42501';
  end if;
  if v_priority not in ('NORMAL', 'URGENT') then
    raise exception 'Priorité inconnue.' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_reason, ''))) > 200 then
    raise exception 'Le motif ne doit pas dépasser 200 caractères.' using errcode = '22023';
  end if;

  -- Verrou sur le patient : deux clics simultanés ne créent pas deux venues.
  select p.* into v_patient
  from public.patients p
  where p.id = p_patient_id and p.organization_id = v_org
  for update;
  if not found then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;
  if v_patient.status = 'DECEASED' then
    raise exception 'Ce patient est enregistré comme décédé.' using errcode = '22023';
  end if;
  if exists (select 1 from public.encounters e where e.patient_id = p_patient_id and e.status = 'OPEN') then
    raise exception 'Ce patient a déjà une venue en cours.' using errcode = '22023';
  end if;

  if p_first_queue_id is null then
    select q.* into v_queue from public.queues q
    where q.facility_id = p_facility_id and q.is_active
    order by q.step_order limit 1;
  else
    select q.* into v_queue from public.queues q
    where q.id = p_first_queue_id and q.facility_id = p_facility_id and q.is_active;
  end if;
  if v_queue.id is null then
    raise exception 'Aucune file d''attente active pour cet établissement.' using errcode = '22023';
  end if;

  -- Numéro du jour : verrou par établissement et par jour, puis le suivant.
  v_today := app.org_today(v_org);
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('encounter_daily:' || p_facility_id::text || ':' || v_today::text, 0));
  select coalesce(max(e.daily_number), 0) + 1 into v_daily
  from public.encounters e
  where e.facility_id = p_facility_id and e.arrival_date = v_today;

  insert into public.encounters (organization_id, facility_id, patient_id, arrival_date, daily_number, reason, priority)
  values (v_org, p_facility_id, p_patient_id, v_today, v_daily, app.clean_text(p_reason), v_priority)
  returning * into v_encounter;

  insert into public.queue_tickets (organization_id, facility_id, encounter_id, patient_id, queue_id, priority)
  values (v_org, p_facility_id, v_encounter.id, p_patient_id, v_queue.id, v_priority);

  perform app.emit_event('encounter.opened', 'encounter', v_encounter.id, p_facility_id,
                         jsonb_build_object('queue_code', v_queue.code, 'priority', v_priority));
  return v_encounter;
end;
$$;
comment on function public.open_encounter is 'Ouvre une venue et place le patient dans la première file active (ou p_first_queue_id). Permission queue.manage.';

-- -----------------------------------------------------------------------------
-- call_next_ticket : appeler le patient suivant d'une file.
-- Si l'utilisateur a déjà un patient appelé ou en cours dans cette file, on le lui
-- renvoie au lieu d'en appeler un autre (double clic, page rechargée).
-- Renvoie NULL si personne n'attend.
-- -----------------------------------------------------------------------------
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
comment on function public.call_next_ticket is 'Appelle le patient suivant (URGENT d''abord, puis ordre d''arrivée). Permissions queue.call + celle de la file.';

-- -----------------------------------------------------------------------------
-- call_ticket : appeler un patient précis de la file (ex. urgence vue en salle).
-- -----------------------------------------------------------------------------
create or replace function public.call_ticket(p_ticket_id uuid)
returns public.queue_tickets
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket public.queue_tickets := app.lock_ticket_for_service(p_ticket_id);
begin
  perform app.lock_caller(v_ticket.queue_id);
  if v_ticket.status <> 'WAITING' then
    raise exception 'Ce patient n''est plus en attente.' using errcode = '22023';
  end if;
  if exists (select 1 from public.queue_tickets t
             where t.queue_id = v_ticket.queue_id and t.status in ('CALLED', 'IN_SERVICE')
               and t.called_by = auth.uid()) then
    raise exception 'Terminez d''abord le patient que vous avez appelé.' using errcode = '22023';
  end if;
  update public.queue_tickets
  set status = 'CALLED', called_at = now(), called_by = auth.uid()
  where id = v_ticket.id
  returning * into v_ticket;
  return v_ticket;
end;
$$;
comment on function public.call_ticket is 'Appelle un patient précis de la file. Permissions queue.call + celle de la file.';

-- -----------------------------------------------------------------------------
-- start_ticket : le patient appelé s'est présenté, sa prise en charge commence.
-- -----------------------------------------------------------------------------
create or replace function public.start_ticket(p_ticket_id uuid)
returns public.queue_tickets
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket public.queue_tickets := app.lock_ticket_for_service(p_ticket_id);
begin
  if v_ticket.status <> 'CALLED' then
    raise exception 'Ce patient n''a pas été appelé.' using errcode = '22023';
  end if;
  update public.queue_tickets
  set status = 'IN_SERVICE', started_at = now()
  where id = v_ticket.id
  returning * into v_ticket;
  return v_ticket;
end;
$$;
comment on function public.start_ticket is 'Patient présent : CALLED → IN_SERVICE.';

-- -----------------------------------------------------------------------------
-- requeue_ticket : le patient appelé ne répond pas, il retourne en attente
-- (derrière ceux qui attendent déjà ; son heure d'arrivée réelle est gardée).
-- -----------------------------------------------------------------------------
create or replace function public.requeue_ticket(p_ticket_id uuid)
returns public.queue_tickets
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket public.queue_tickets := app.lock_ticket_for_service(p_ticket_id);
begin
  if v_ticket.status <> 'CALLED' then
    raise exception 'Seul un patient appelé peut être remis en attente.' using errcode = '22023';
  end if;
  update public.queue_tickets
  set status = 'WAITING', requeued_at = clock_timestamp(), no_show_count = no_show_count + 1,
      called_at = null, called_by = null
  where id = v_ticket.id
  returning * into v_ticket;
  return v_ticket;
end;
$$;
comment on function public.requeue_ticket is 'Patient absent à l''appel : CALLED → WAITING, en fin de file.';

-- -----------------------------------------------------------------------------
-- complete_ticket : fin du passage au poste. Le patient passe à la file suivante
-- du circuit ; s'il n'y en a plus, la venue est terminée.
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
comment on function public.complete_ticket is 'Termine le passage au poste et envoie le patient à la file suivante (ou clôt la venue).';

-- -----------------------------------------------------------------------------
-- cancel_encounter : l'accueil annule une venue (patient reparti, erreur…).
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

  perform app.emit_event('encounter.cancelled', 'encounter', v_encounter.id, v_encounter.facility_id);
  return v_encounter;
end;
$$;
comment on function public.cancel_encounter is 'Annule une venue en cours et retire le patient de sa file. Permission queue.manage.';

-- -----------------------------------------------------------------------------
-- queue_board : tickets actifs d'un établissement, avec le patient et la venue,
-- dans l'ordre de passage. SECURITY INVOKER : la RLS de chaque table s'applique.
-- -----------------------------------------------------------------------------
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
  birth_date_is_estimated boolean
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
         p.birth_date, p.birth_date_is_estimated
  from public.queue_tickets t
  join public.encounters e on e.id = t.encounter_id
  join public.patients p on p.id = t.patient_id
  left join public.profiles pr on pr.id = t.called_by
  where t.facility_id = p_facility_id
    and t.status in ('WAITING', 'CALLED', 'IN_SERVICE')
  order by t.queue_id, (t.status = 'WAITING'), (t.priority = 'URGENT') desc,
           coalesce(t.requeued_at, t.enqueued_at), t.enqueued_at
$$;
comment on function public.queue_board is 'Tickets actifs d''un établissement (appelés et en cours d''abord, puis ordre de passage).';

-- Droits d'exécution : utilisateurs connectés seulement.
revoke all on function public.open_encounter(uuid, uuid, text, text, uuid), public.call_next_ticket(uuid),
  public.call_ticket(uuid), public.start_ticket(uuid), public.requeue_ticket(uuid), public.complete_ticket(uuid),
  public.cancel_encounter(uuid, text), public.queue_board(uuid) from public, anon;
grant execute on function public.open_encounter(uuid, uuid, text, text, uuid), public.call_next_ticket(uuid),
  public.call_ticket(uuid), public.start_ticket(uuid), public.requeue_ticket(uuid), public.complete_ticket(uuid),
  public.cancel_encounter(uuid, text), public.queue_board(uuid) to authenticated, service_role;

-- L'historique d'audit des venues et tickets contient l'identifiant du patient :
-- il suit la même règle que celui des patients (patient.view en plus de audit.view).
drop policy audit_logs_select on public.audit_logs;
create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_scoped_permission('audit.view', facility_id)
         and (module not in ('patient', 'queue') or (select app.has_permission('patient.view'))));
