-- =============================================================================
-- Abandon d'une consultation (observation B7 de Richo, 26/12/2026)
--   * le médecin qui rédige abandonne son brouillon, avec un motif obligatoire : DRAFT → ABANDONED ;
--   * rien ne s'efface : la consultation abandonnée reste dans le dossier, avec son motif, et ne change plus ;
--   * suite de la venue, au choix du médecin : elle se termine (END), ou le patient revient dans la file
--     (REQUEUE) et une nouvelle consultation s'ouvrira. Une venue porte donc au plus une consultation NON
--     abandonnée ;
--   * venue déjà terminée ou annulée : le brouillon oublié s'abandonne aussi (il ne pouvait plus être signé) ;
--   * aux urgences : refusé, le passage a ses propres suites (parti sans avis, transfert…) ;
--   * l'argent ne bouge pas : un remboursement reste une décision du directeur financier.
-- Ordre des verrous : venue, consultation, ticket.
-- =============================================================================

alter table public.consultations
  drop constraint consultations_status_check,
  drop constraint consultations_encounter_unique,
  add column abandoned_at timestamptz,
  add column abandoned_by uuid references public.profiles (id),
  add column abandon_reason varchar(500);
alter table public.consultations
  add constraint consultations_status_check check (status in ('DRAFT', 'SIGNED', 'ABANDONED')),
  add constraint consultations_abandoned_coherent
    check ((status = 'ABANDONED') = (abandoned_at is not null) and (status = 'ABANDONED') = (abandoned_by is not null)
           and (status = 'ABANDONED') = (abandon_reason is not null));
create unique index consultations_one_active_per_encounter on public.consultations (encounter_id)
  where status <> 'ABANDONED';
create index consultations_encounter_idx on public.consultations (encounter_id);
comment on table public.consultations is
  'Consultation médicale d''une venue (dictionnaire v1.1 §27). DRAFT → SIGNED (puis avenants seulement) ou DRAFT → ABANDONED (motif obligatoire).';
comment on column public.consultations.abandon_reason is 'Motif de l''abandon, lisible des soignants (hors des événements).';

-- Verrou en base : ni une consultation signée, ni une consultation abandonnée ne change.
create or replace function app.guard_signed_consultation()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'Les consultations ne s''effacent pas en masse.' using errcode = '22023';
  elsif tg_table_name = 'consultations' then
    v_status := old.status;
  elsif tg_table_name = 'consultation_addenda' then
    if tg_op = 'INSERT' then
      -- Un avenant ne s'ajoute qu'à une consultation signée.
      select c.status into v_status from public.consultations c where c.id = new.consultation_id;
      if v_status = 'ABANDONED' then
        raise exception 'Cette consultation a été abandonnée : elle ne se modifie plus.' using errcode = '22023';
      elsif v_status <> 'SIGNED' then
        raise exception 'Cette consultation n''est pas encore signée : modifiez le brouillon.' using errcode = '22023';
      end if;
      return new;
    end if;
    v_status := 'SIGNED';
  elsif tg_table_name = 'prescription_items' then
    select case when p.status = 'SIGNED' then 'SIGNED' else c.status end into v_status
    from public.prescriptions p join public.consultations c on c.id = p.consultation_id
    where p.id = coalesce(new.prescription_id, old.prescription_id);
  else
    -- Diagnostics et ordonnance (sign_consultation signe l'ordonnance avant la consultation).
    select c.status into v_status from public.consultations c
    where c.id = coalesce(new.consultation_id, old.consultation_id);
    -- Conditions imbriquées : la colonne status n'existe pas sur consultation_diagnoses.
    if tg_table_name = 'prescriptions' and tg_op <> 'INSERT' then
      if old.status = 'SIGNED' then
        v_status := 'SIGNED';
      end if;
    end if;
  end if;
  if v_status = 'SIGNED' then
    raise exception 'Cette consultation est signée : ajoutez un avenant.' using errcode = '22023';
  elsif v_status = 'ABANDONED' then
    raise exception 'Cette consultation a été abandonnée : elle ne se modifie plus.' using errcode = '22023';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

-- Un seul endroit pour refuser toute écriture (saisie, signature, reprise, avenant) après un abandon.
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
  if v_row.status = 'ABANDONED' then
    raise exception 'Cette consultation a été abandonnée : elle ne se modifie plus.' using errcode = '22023';
  end if;
  return v_row;
end;
$$;

-- Un onglet resté ouvert ne demande plus d'examens pour une consultation abandonnée.
create or replace function app.check_order_consultation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.consultations c where c.id = new.consultation_id and c.status = 'ABANDONED') then
    raise exception 'Cette consultation a été abandonnée : demandez les examens depuis le dossier du patient.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.check_order_consultation() from public;
create trigger check_consultation before insert on public.lab_orders
  for each row when (new.consultation_id is not null) execute function app.check_order_consultation();
create trigger check_consultation before insert on public.imaging_orders
  for each row when (new.consultation_id is not null) execute function app.check_order_consultation();

-- -----------------------------------------------------------------------------
-- abandon_consultation
-- -----------------------------------------------------------------------------
create or replace function public.abandon_consultation(
  p_consultation_id     uuid,
  p_expected_updated_at timestamptz,
  p_reason              text,
  p_next                text
)
returns public.consultations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row       public.consultations;
  v_encounter public.encounters;
  v_ticket    public.queue_tickets;
  v_reason    text;
  v_elsewhere boolean;
begin
  v_encounter := app.lock_consultation_encounter(p_consultation_id);
  v_row := app.lock_consultation(p_consultation_id, 'consultation.create',
                                 'Vous n''avez pas le droit d''abandonner une consultation.');
  if v_row.status = 'SIGNED' then
    raise exception 'Cette consultation est signée : elle ne s''abandonne plus, ajoutez un avenant.' using errcode = '22023';
  end if;
  if v_row.doctor_id <> auth.uid() then
    raise exception 'Cette consultation est rédigée par un autre médecin : reprenez-la d''abord.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette consultation a été modifiée entre-temps (autre onglet ou autre poste). Rechargez-la.'
      using errcode = '40001';
  end if;
  v_reason := app.optional_text(p_reason, 500, 'Motif de l''abandon');
  if v_reason is null then
    raise exception 'Indiquez le motif de l''abandon.' using errcode = '22023';
  end if;
  if p_next is null or p_next not in ('END', 'REQUEUE') then
    raise exception 'Indiquez ce que devient le patient.' using errcode = '22023';
  end if;
  if exists (select 1 from public.emergency_visits v
             where v.encounter_id = v_row.encounter_id and v.status in ('WAITING', 'IN_CARE', 'ORIENTED')) then
    raise exception 'Ce patient est aux urgences : signez la consultation, puis décidez la suite depuis son dossier des urgences.'
      using errcode = '22023';
  end if;

  if v_encounter.status <> 'OPEN' and p_next = 'REQUEUE' then
    raise exception 'Cette venue est déjà terminée ou annulée : pour être revu, le patient repasse par l''accueil.'
      using errcode = '22023';
  end if;

  if v_encounter.status = 'OPEN' then
    -- Le passage en cours de la venue (un seul à la fois).
    select t.* into v_ticket from public.queue_tickets t
    where t.encounter_id = v_encounter.id and t.status in ('WAITING', 'CALLED', 'IN_SERVICE')
    order by t.created_at desc limit 1
    for update;
    -- Un confrère s'occupe déjà du patient, ou il est à un autre poste (constantes, caisse) : seul le
    -- brouillon est abandonné, le passage et la venue continuent.
    v_elsewhere := v_ticket.id is not null
      and ((v_ticket.status in ('CALLED', 'IN_SERVICE') and v_ticket.called_by is distinct from auth.uid())
           or not exists (select 1 from public.queues q
                          where q.id = v_ticket.queue_id and q.serve_permission = 'consultation.create'));
    if v_elsewhere then
      null;
    elsif p_next = 'REQUEUE' then
      if v_ticket.id is null then
        raise exception 'Ce patient n''est plus dans la file d''attente : terminez sa venue.' using errcode = '22023';
      end if;
      -- Comme requeue_ticket : le patient n'est pas compté absent.
      update public.queue_tickets
      set status = 'WAITING', requeued_at = clock_timestamp(), called_at = null, called_by = null, started_at = null
      where id = v_ticket.id and status <> 'WAITING';
    else
      update public.queue_tickets
      set status = 'COMPLETED', completed_at = now(), completed_by = auth.uid()
      where id = v_ticket.id and status = 'IN_SERVICE';
      update public.queue_tickets set status = 'CANCELLED'
      where encounter_id = v_encounter.id and status in ('WAITING', 'CALLED');
      update public.encounters set status = 'COMPLETED', closed_at = now() where id = v_encounter.id;
      perform app.emit_event('encounter.completed', 'encounter', v_encounter.id, v_encounter.facility_id);
    end if;
  end if;

  update public.consultations
  set status = 'ABANDONED', abandoned_at = now(), abandoned_by = auth.uid(), abandon_reason = v_reason
  where id = v_row.id
  returning * into v_row;
  perform app.emit_event('consultation.abandoned', 'consultation', v_row.id, v_row.facility_id,
                         jsonb_build_object('encounter_id', v_row.encounter_id));
  return v_row;
end;
$$;
comment on function public.abandon_consultation is
  'Abandonne son brouillon avec un motif (consultation.create, auteur seulement) ; END : la venue se termine, REQUEUE : le patient revient dans la file.';
revoke all on function public.abandon_consultation(uuid, timestamptz, text, text) from public, anon;
grant execute on function public.abandon_consultation(uuid, timestamptz, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Fonctions redéfinies : identiques, sauf qu'une consultation abandonnée ne compte plus.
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

  -- Une consultation abandonnée ne compte pas : le patient est revenu dans la file, une nouvelle s'ouvre.
  -- Consultation déjà ouverte : on la rend (le médecin doit pouvoir finir de documenter
  -- les soins, même si le patient est décédé pendant la venue).
  select c.* into v_row from public.consultations c where c.encounter_id = v_encounter.id and c.status <> 'ABANDONED'
  for update;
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

create or replace function app.open_emergency_visit(
  p_patient public.patients, p_facility_id uuid, p_reason text, p_arrival_mode text, p_arrived_at timestamptz,
  p_accompanied_by text, p_allergies text, p_identity_pending boolean, p_request_id uuid)
returns public.emergency_visits
language plpgsql
set search_path = ''
as $$
declare
  v_reason    text := app.optional_text(p_reason, 200, 'Motif');
  v_at        timestamptz := app.stay_time(p_arrived_at, interval '12 hours', 'Heure d''arrivée');
  v_encounter public.encounters;
  v_day       date;
  v_daily     integer;
  v_resumed   boolean := false;
  v_ticket_id uuid;
  v_priority  text;
  v_row       public.emergency_visits;
begin
  if v_reason is null then
    raise exception 'Indiquez le motif de l''arrivée.' using errcode = '22023';
  end if;
  if p_arrival_mode is null
     or p_arrival_mode not in ('WALK_IN', 'AMBULANCE', 'RESCUE', 'POLICE', 'REFERRED', 'OTHER') then
    raise exception 'Indiquez comment le patient est arrivé.' using errcode = '22023';
  end if;
  if p_patient.status = 'DECEASED' then
    raise exception 'Ce patient est enregistré comme décédé.' using errcode = '22023';
  end if;
  if exists (select 1 from public.emergency_visits v
             where v.patient_id = p_patient.id and v.status in ('WAITING', 'IN_CARE', 'ORIENTED')) then
    raise exception 'Ce patient est déjà aux urgences.' using errcode = '22023';
  end if;
  if exists (select 1 from public.admissions a
             where a.patient_id = p_patient.id and a.facility_id = p_facility_id and a.status = 'ADMITTED') then
    raise exception 'Ce patient est hospitalisé : prévenez le service où il se trouve.' using errcode = '22023';
  end if;
  if exists (select 1 from public.admissions a
             where a.patient_id = p_patient.id and a.facility_id = p_facility_id and a.status = 'DISCHARGE_ORDERED') then
    raise exception 'La sortie d''hospitalisation de ce patient est décidée mais son départ n''est pas confirmé : confirmez-le d''abord dans « Hospitalisation ».'
      using errcode = '22023';
  end if;
  -- Bloc ou salle de naissance : un dossier d'hier jamais terminé, ou d'un autre établissement, n'empêche pas
  -- d'enregistrer une urgence.
  if exists (select 1 from public.surgeries s
             where s.patient_id = p_patient.id and s.facility_id = p_facility_id and s.status = 'IN_PROGRESS'
               and s.patient_in_room_at > now() - interval '24 hours')
     or exists (select 1 from public.deliveries d
                where d.patient_id = p_patient.id and d.facility_id = p_facility_id and d.status = 'IN_LABOR'
                  and d.admitted_at > now() - interval '24 hours') then
    raise exception 'Ce patient est au bloc opératoire ou en salle de naissance : prévenez ce service.' using errcode = '22023';
  end if;

  select e.* into v_encounter from public.encounters e
  where e.patient_id = p_patient.id and e.status = 'OPEN'
  for update;
  -- Patient de la salle d'attente, ou en pleine consultation, dont l'état s'aggrave : même venue, il quitte sa
  -- file. Une venue ancienne, d'un autre établissement ou dont l'acte médical est fini n'empêche jamais une
  -- arrivée : elle se termine, et une nouvelle commence. Un brouillon de consultation est toujours repris.
  if found then
    v_resumed := v_encounter.facility_id = p_facility_id
      and (exists (select 1 from public.consultations c where c.encounter_id = v_encounter.id and c.status = 'DRAFT')
           or (v_encounter.arrived_at > now() - interval '24 hours'
               and not exists (select 1 from public.consultations c where c.encounter_id = v_encounter.id and c.status <> 'ABANDONED')
               and not exists (select 1 from public.antenatal_visits a where a.encounter_id = v_encounter.id)));
    update public.queue_tickets set status = 'CANCELLED'
    where encounter_id = v_encounter.id and status in ('WAITING', 'CALLED', 'IN_SERVICE')
    returning id into v_ticket_id;
    if v_resumed then
      v_priority := v_encounter.priority;
      update public.encounters set priority = 'URGENT' where id = v_encounter.id;
      v_at := greatest(v_at, v_encounter.arrived_at);
    else
      update public.encounters set status = 'COMPLETED', closed_at = now() where id = v_encounter.id;
      perform app.emit_event('encounter.completed', 'encounter', v_encounter.id, v_encounter.facility_id);
      v_ticket_id := null;
    end if;
  end if;
  if not v_resumed then
    -- Numéro du jour : même verrou que open_encounter.
    v_day := app.org_today(p_patient.organization_id);
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('encounter_daily:' || p_facility_id::text || ':' || v_day::text, 0));
    select coalesce(max(e.daily_number), 0) + 1 into v_daily from public.encounters e
    where e.facility_id = p_facility_id and e.arrival_date = v_day;
    insert into public.encounters (organization_id, facility_id, patient_id, arrival_date, daily_number, reason, priority,
                                   arrived_at)
    values (p_patient.organization_id, p_facility_id, p_patient.id, v_day, v_daily,
            -- Le motif réel reste sur le passage : la venue se lit aussi à l'accueil et à la caisse.
            'Urgences', 'URGENT', v_at)
    returning * into v_encounter;
    perform app.emit_event('encounter.opened', 'encounter', v_encounter.id, p_facility_id,
                           jsonb_build_object('priority', 'URGENT'));
  end if;

  insert into public.emergency_visits (organization_id, facility_id, patient_id, encounter_id, arrival_mode, accompanied_by,
                                       reason, arrived_at, registered_by, identity_pending, allergies, resumed_encounter,
                                       previous_priority, withdrawn_ticket_id, client_request_id)
  values (p_patient.organization_id, p_facility_id, p_patient.id, v_encounter.id, p_arrival_mode,
          app.optional_text(p_accompanied_by, 200, 'Accompagnant'), v_reason, v_at, auth.uid(), p_identity_pending,
          app.optional_text(p_allergies, 500, 'Allergies'), v_resumed, v_priority, v_ticket_id, p_request_id)
  returning * into v_row;
  perform app.emit_event('emergency.arrived', 'emergency_visit', v_row.id, v_row.facility_id,
                         jsonb_build_object('encounter_id', v_encounter.id));
  return v_row;
end;
$$;

create or replace function public.start_emergency_care(p_visit_id uuid, p_expected_updated_at timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row          public.emergency_visits;
  v_consultation public.consultations;
begin
  v_row := app.lock_emergency_visit(p_visit_id, array['emergency.treat'],
                                    'Seul un médecin prend un patient en charge.', p_expected_updated_at);
  if v_row.status <> 'WAITING' then
    raise exception 'Ce patient est déjà pris en charge, ou son passage est terminé.' using errcode = '22023';
  end if;
  if not app.has_permission('consultation.create', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de rédiger une consultation.' using errcode = '42501';
  end if;
  -- Malaise en pleine consultation : son brouillon continue ici, au nom du médecin des urgences.
  select c.* into v_consultation from public.consultations c
  where c.encounter_id = v_row.encounter_id and c.status <> 'ABANDONED' for update;
  if not found then
    insert into public.consultations (organization_id, facility_id, patient_id, encounter_id, doctor_id, reason)
    values (v_row.organization_id, v_row.facility_id, v_row.patient_id, v_row.encounter_id, auth.uid(), v_row.reason)
    returning * into v_consultation;
  elsif v_consultation.status = 'DRAFT' and v_consultation.doctor_id <> auth.uid() then
    perform app.emit_event('consultation.taken_over', 'consultation', v_consultation.id, v_row.facility_id,
                           jsonb_build_object('previous_doctor_id', v_consultation.doctor_id));
    update public.consultations set doctor_id = auth.uid(), takeover_reason = 'Patient passé aux urgences'
    where id = v_consultation.id;
    update public.prescriptions set prescriber_id = auth.uid() where consultation_id = v_consultation.id;
  end if;
  update public.emergency_visits set status = 'IN_CARE', care_started_at = now(), care_started_by = auth.uid()
  where id = v_row.id
  returning * into v_row;
  perform app.emit_event('consultation.started', 'consultation', v_consultation.id, v_row.facility_id,
                         jsonb_build_object('encounter_id', v_row.encounter_id));
  perform app.emit_event('emergency.care_started', 'emergency_visit', v_row.id, v_row.facility_id, '{}'::jsonb);
  return app.emergency_visit_result(v_row) || jsonb_build_object('consultation_id', v_consultation.id);
end;
$$;

create or replace function public.emergency_board(p_facility_id uuid)
returns table (
  visit_id                uuid,
  visit_number            varchar,
  status                  varchar,
  updated_at              timestamptz,
  encounter_id            uuid,
  daily_number            integer,
  patient_id              uuid,
  patient_number          varchar,
  last_name               varchar,
  first_name              varchar,
  middle_name             varchar,
  gender                  varchar,
  birth_date              date,
  birth_date_is_estimated boolean,
  identity_pending        boolean,
  reason                  varchar,
  arrival_mode            varchar,
  arrived_at              timestamptz,
  triage_level            smallint,
  triage_name             varchar,
  triaged_at              timestamptz,
  -- Heure limite pour voir le médecin ; vide sans tri ou sans délai réglé.
  see_before              timestamptz,
  location                varchar,
  observation_since       timestamptz,
  care_started_at         timestamptz,
  doctor_name             varchar,
  allergies               varchar,
  outcome                 varchar,
  reserved_bed            varchar
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_record boolean;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('emergency.view', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de voir les urgences.' using errcode = '42501';
  end if;
  v_record := app.has_permission('emergency.view_record', p_facility_id);
  return query
  select v.id, v.visit_number, v.status, v.updated_at, v.encounter_id, e.daily_number, p.id, p.patient_number,
         p.last_name, p.first_name, p.middle_name, p.gender::varchar, p.birth_date, p.birth_date_is_estimated,
         v.identity_pending, v.reason, v.arrival_mode, v.arrived_at, v.triage_level, l.name, v.triaged_at,
         v.arrived_at + make_interval(mins => l.max_wait_minutes), v.location, v.observation_since, v.care_started_at,
         d.display_name::varchar,
         case when v_record then v.allergies end, case when v_record then v.outcome end, case when v_record then b.code end
  from public.emergency_visits v
  join public.encounters e on e.id = v.encounter_id
  join public.patients p on p.id = v.patient_id
  left join public.emergency_triage_levels l on l.organization_id = v.organization_id and l.level = v.triage_level
  left join public.consultations c on c.encounter_id = v.encounter_id and c.status <> 'ABANDONED'
  left join public.profiles d on d.id = c.doctor_id
  left join public.admissions a on a.id = v.admission_id
  left join public.beds b on b.id = a.reserved_bed_id
  where v.facility_id = p_facility_id and v.status in ('WAITING', 'IN_CARE', 'ORIENTED')
  order by case v.status when 'WAITING' then 0 when 'IN_CARE' then 1 else 2 end,
           v.triage_level nulls first, v.arrived_at, v.visit_number;
end;
$$;
