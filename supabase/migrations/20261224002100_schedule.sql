-- =============================================================================
-- Ressources humaines (2e tranche) : planning et pointage.
--   * Le responsable direct, ou les RH, place les agents sur des horaires (matin, soir, nuit, garde) ; tout le personnel lit le planning.
--   * Chaque agent pointe lui-même son arrivée et son départ, à l'heure du serveur : jamais une heure tapée.
--   * Un agent sans compte, ou un oubli : son responsable ou les RH notent l'heure, avec un motif. Jamais pour soi-même.
--   * Retards, départs avant l'heure et absences de pointage se calculent à la lecture : rien à recopier.
-- Toute écriture passe par les fonctions de ce fichier.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.shift_types (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  code            varchar(4)   not null check (code ~ '^[A-Z0-9]{1,4}$'),
  name            varchar(60)  not null check (btrim(name) <> ''),
  start_time      time         not null,
  -- Fin le lendemain si elle ne vient pas après le début (nuit, garde de 24 heures).
  end_time        time         not null,
  break_minutes   smallint     not null default 0 check (break_minutes between 0 and 180),
  is_active       boolean      not null default true,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint shift_types_code_unique unique (organization_id, code),
  constraint shift_types_same_org unique (id, organization_id)
);
comment on table public.shift_types is 'Horaires du planning : matin, soir, nuit, garde.';

create table public.shifts (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  employee_id     uuid         not null,
  shift_type_id   uuid         not null,
  work_date       date         not null,
  -- Recopiés de l'horaire : le changer plus tard ne réécrit pas le planning passé.
  starts_at       timestamptz  not null,
  ends_at         timestamptz  not null,
  break_minutes   smallint     not null default 0,
  status          varchar(10)  not null default 'PLANNED' check (status in ('PLANNED', 'CANCELLED')),
  cancel_reason   varchar(300),
  -- Retiré parce que l'agent partait : revient si le départ est annulé ou repoussé.
  departure_cancelled boolean  not null default false,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint shifts_same_employee unique (id, employee_id),
  constraint shifts_employee foreign key (employee_id, facility_id) references public.employees (id, facility_id),
  constraint shifts_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint shifts_type foreign key (shift_type_id, organization_id) references public.shift_types (id, organization_id),
  constraint shifts_times check (ends_at > starts_at),
  constraint shifts_no_overlap exclude using gist (employee_id with =, tstzrange(starts_at, ends_at) with &&) where (status = 'PLANNED')
);
comment on table public.shifts is 'Planning : un agent, un jour, un horaire.';
create index shifts_facility_idx on public.shifts (facility_id, work_date);
create index shifts_type_idx on public.shifts (shift_type_id);

create table public.attendances (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  employee_id     uuid         not null,
  -- Vide : venu sans être au planning.
  shift_id        uuid,
  clocked_in_at   timestamptz  not null,
  clocked_out_at  timestamptz,
  -- L'agent a déclaré, en revenant, qu'il avait oublié de pointer son départ.
  forgotten_at    timestamptz,
  -- Passation : le collègue qui prend la suite.
  handed_to_id    uuid,
  status          varchar(10)  not null default 'ACTIVE' check (status in ('ACTIVE', 'CANCELLED')),
  -- Notée ou corrigée par le responsable ou les RH ; les heures d'avant restent dans le journal.
  corrected_by    uuid         references public.profiles (id),
  corrected_at    timestamptz,
  correction_reason varchar(300),
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint attendances_employee foreign key (employee_id, facility_id) references public.employees (id, facility_id),
  constraint attendances_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint attendances_shift foreign key (shift_id, employee_id) references public.shifts (id, employee_id),
  constraint attendances_handover foreign key (handed_to_id, organization_id) references public.employees (id, organization_id),
  constraint attendances_not_to_self check (handed_to_id <> employee_id),
  constraint attendances_times check (clocked_out_at > clocked_in_at),
  constraint attendances_corrected check (num_nonnulls(corrected_by, corrected_at, correction_reason) in (0, 3)),
  constraint attendances_no_overlap exclude using gist (employee_id with =, tstzrange(clocked_in_at, clocked_out_at) with &&)
    where (status = 'ACTIVE' and clocked_out_at is not null)
);
comment on table public.attendances is 'Pointages : arrivée et départ de chaque agent.';
create index attendances_employee_idx on public.attendances (employee_id, clocked_in_at desc);
-- Une seule présence en cours par personne.
create unique index attendances_one_open on public.attendances (employee_id) where (status = 'ACTIVE' and clocked_out_at is null and forgotten_at is null);
create index attendances_facility_idx on public.attendances (facility_id, clocked_in_at);
create index attendances_shift_idx on public.attendances (shift_id);
create index attendances_handover_idx on public.attendances (handed_to_id);
create index attendances_corrected_idx on public.attendances (corrected_by);

-- -----------------------------------------------------------------------------
-- Qui peut quoi
-- -----------------------------------------------------------------------------
-- Responsable direct de cet agent, tant qu'il est lui-même présent.
create or replace function app.is_manager_of(p_employee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.employees e join public.employees m on m.id = e.manager_id
                 where e.id = p_employee_id and m.profile_id = auth.uid() and m.organization_id = app.current_organization_id()
                   and not app.is_gone(m.departure_date, m.organization_id))
$$;
revoke all on function app.is_manager_of(uuid) from public;
grant execute on function app.is_manager_of(uuid) to authenticated, service_role;

do $$
declare
  t text;
begin
  foreach t in array array['shift_types', 'shifts', 'attendances'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create trigger set_created_by before insert on public.%I for each row execute function app.set_created_by()', t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function app.set_updated_at()', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit_row(''hr'')', t);
    execute format('create trigger guard_delete before delete on public.%I for each row execute function app.guard_hr_record()', t);
    execute format('create trigger guard_truncate before truncate on public.%I for each statement execute function app.guard_hr_record()', t);
  end loop;
end;
$$;

create policy shift_types_select on public.shift_types for select to authenticated using (organization_id = (select app.current_organization_id()));
create policy shifts_select on public.shifts for select to authenticated
  -- Les motifs de retrait sont privés : le planning commun se lit par schedule(), qui ne les montre pas.
  using (organization_id = (select app.current_organization_id())
         and (employee_id = (select app.current_employee_id()) or app.has_permission('hr.view', facility_id)
              or (app.is_manager_of(employee_id) and app.has_permission('hr.self', facility_id))));
create policy attendances_select on public.attendances for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (employee_id = (select app.current_employee_id()) or app.has_permission('hr.view', facility_id)
              or (app.is_manager_of(employee_id) and app.has_permission('hr.self', facility_id))));

-- Verrouille le dossier d'un agent dont on tient le planning ou les pointages.
create or replace function app.lock_team_member(p_id uuid, p_own_allowed boolean)
returns public.employees
language plpgsql
set search_path = ''
as $$
declare
  v_row public.employees;
begin
  select e.* into v_row from public.employees e
  where e.id = p_id and e.organization_id = app.current_organization_id() and e.facility_id in (select app.current_facility_ids());
  if v_row.id is null then
    raise exception 'Ce dossier est introuvable.' using errcode = 'P0002';
  end if;
  if app.is_own_record(p_id) then
    -- Un responsable se place lui-même sur le planning de son équipe, mais ne note jamais ses propres heures.
    if not p_own_allowed or not (app.has_permission('hr.manage', v_row.facility_id) or exists (select 1 from public.employees x where x.manager_id = p_id)) then
      raise exception 'Demandez à votre responsable ou aux ressources humaines : personne ne le fait pour soi-même.' using errcode = '42501';
    end if;
  elsif not (app.has_permission('hr.manage', v_row.facility_id) or app.is_manager_of(p_id)) then
    raise exception 'Seuls le responsable direct et les ressources humaines s''occupent du planning et des pointages de cette personne.' using errcode = '42501';
  end if;
  select e.* into v_row from public.employees e where e.id = p_id for update;
  return v_row;
end;
$$;

-- -----------------------------------------------------------------------------
-- Horaires
-- -----------------------------------------------------------------------------
create or replace function public.save_shift_type(
  p_id uuid, p_code text, p_name text, p_start time, p_end time, p_break_minutes int, p_is_active boolean default true, p_expected_updated_at timestamptz default null)
returns public.shift_types
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.require_org_hr();
  v_row  public.shift_types;
  v_code text := upper(app.optional_text(p_code, 4, 'Abréviation'));
  v_name text := app.optional_text(p_name, 60, 'Nom');
begin
  if v_code is null or v_code !~ '^[A-Z0-9]{1,4}$' or v_name is null or p_start is null or p_end is null then
    raise exception 'Indiquez une abréviation (1 à 4 lettres ou chiffres, sans accent), un nom, un début et une fin.' using errcode = '22023';
  end if;
  if coalesce(p_break_minutes, -1) not between 0 and 180 then
    raise exception 'La pause dure de 0 à 180 minutes.' using errcode = '22023';
  end if;
  if exists (select 1 from public.shift_types s where s.organization_id = v_org and s.code = v_code and s.id is distinct from p_id) then
    raise exception 'Un autre horaire porte déjà cette abréviation.' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.shift_types (organization_id, code, name, start_time, end_time, break_minutes, is_active)
    values (v_org, v_code, v_name, p_start, p_end, p_break_minutes, coalesce(p_is_active, true)) returning * into v_row;
    return v_row;
  end if;
  select s.* into v_row from public.shift_types s where s.id = p_id and s.organization_id = v_org for update;
  if v_row.id is null then
    raise exception 'Cet horaire est introuvable.' using errcode = 'P0002';
  end if;
  perform app.check_not_changed(v_row.updated_at, p_expected_updated_at);
  update public.shift_types set code = v_code, name = v_name, start_time = p_start, end_time = p_end, break_minutes = p_break_minutes, is_active = coalesce(p_is_active, true)
  where id = p_id returning * into v_row;
  return v_row;
end;
$$;
comment on function public.save_shift_type is 'Crée ou modifie un horaire (hr.manage, toute l''organisation) ; le planning déjà posé garde ses heures.';

-- -----------------------------------------------------------------------------
-- Planning
-- -----------------------------------------------------------------------------
-- Début et fin réels d'un horaire un jour donné, à l'heure de la clinique.
create or replace function app.shift_window(p_type public.shift_types, p_date date)
returns tstzrange
language sql
stable
set search_path = ''
as $$
  select tstzrange((p_date + p_type.start_time) at time zone o.timezone,
                   (p_date + p_type.end_time + case when p_type.end_time <= p_type.start_time then interval '1 day' else interval '0' end) at time zone o.timezone)
  from public.organizations o where o.id = p_type.organization_id
$$;

-- Rattache les pointages d'un agent à son planning : de deux heures avant le début jusqu'à la fin prévue.
create or replace function app.match_attendances(p_employee_id uuid, p_from timestamptz, p_to timestamptz)
returns void
language sql
set search_path = ''
as $$
  update public.attendances a set shift_id = m.shift_id
  from (
    select x.id, (select s.id from public.shifts s
                  where s.employee_id = x.employee_id and s.status = 'PLANNED' and x.clocked_in_at >= s.starts_at - interval '2 hours' and x.clocked_in_at < s.ends_at
                  -- Entre deux horaires qui se suivent : celui dont le début est le plus proche.
                  order by abs(extract(epoch from x.clocked_in_at - s.starts_at)) limit 1) as shift_id
    from public.attendances x where x.employee_id = p_employee_id and x.status = 'ACTIVE' and x.clocked_in_at between p_from and p_to
  ) m
  where a.id = m.id and a.shift_id is distinct from m.shift_id
$$;

create or replace function public.plan_shifts(p_employee_id uuid, p_shift_type_id uuid, p_dates date[])
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row   public.employees := app.lock_team_member(p_employee_id, true);
  v_today date := app.org_today(v_row.organization_id);
  v_type  public.shift_types;
  v_date  date;
  v_when  tstzrange;
  v_count int := 0;
begin
  select s.* into v_type from public.shift_types s where s.id = p_shift_type_id and s.organization_id = v_row.organization_id and s.is_active;
  if v_type.id is null then
    raise exception 'Choisissez un horaire dans la liste.' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_dates), 0) not between 1 and 62 or array_position(p_dates, null) is not null then
    raise exception 'Choisissez entre 1 et 62 jours.' using errcode = '22023';
  end if;
  for v_date in select distinct d from unnest(p_dates) d order by d loop
    if v_date < v_today - 31 or v_date > v_today + 185 then
      raise exception 'Le planning se remplit d''un mois en arrière à six mois en avant (%).', to_char(v_date, 'DD/MM/YYYY') using errcode = '22023';
    end if;
    if v_date < v_row.hire_date or v_date > v_row.departure_date then
      raise exception '% ne fait pas partie du personnel le %.', v_row.first_name || ' ' || v_row.last_name, to_char(v_date, 'DD/MM/YYYY') using errcode = '22023';
    end if;
    if v_date < v_today and app.is_own_record(p_employee_id) then
      raise exception 'Un jour passé ne s''ajoute pas à son propre planning : demandez à votre responsable ou aux ressources humaines.' using errcode = '42501';
    end if;
    v_when := app.shift_window(v_type, v_date);
    -- Code du travail : pas de travail de nuit (21 h à 5 h) avant 18 ans.
    if v_date < (v_row.birth_date + interval '18 years')::date
       and (v_type.end_time <= v_type.start_time or v_type.start_time < time '05:00' or v_type.end_time > time '21:00') then
      raise exception 'Une personne de moins de 18 ans ne travaille pas la nuit, entre 21 h et 5 h.' using errcode = '22023';
    end if;
    if exists (select 1 from public.shifts s where s.employee_id = p_employee_id and s.status = 'PLANNED' and tstzrange(s.starts_at, s.ends_at) && v_when) then
      raise exception '% est déjà au planning le % sur ces heures : retirez d''abord l''autre horaire.', v_row.first_name || ' ' || v_row.last_name, to_char(v_date, 'DD/MM/YYYY') using errcode = '22023';
    end if;
    insert into public.shifts (organization_id, facility_id, employee_id, shift_type_id, work_date, starts_at, ends_at, break_minutes)
    values (v_row.organization_id, v_row.facility_id, p_employee_id, p_shift_type_id, v_date, lower(v_when), upper(v_when), v_type.break_minutes);
    v_count := v_count + 1;
    perform app.match_attendances(p_employee_id, lower(v_when) - interval '2 hours', upper(v_when));
  end loop;
  return v_count;
end;
$$;
comment on function public.plan_shifts is 'Place un agent sur un horaire, un ou plusieurs jours : son responsable direct ou les RH. Tout passe, ou rien.';

create or replace function public.remove_shift(p_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.shifts;
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  select s.* into v_row from public.shifts s where s.id = p_id and s.organization_id = app.current_organization_id();
  if v_row.id is null then
    raise exception 'Cet horaire est introuvable.' using errcode = 'P0002';
  end if;
  perform app.lock_team_member(v_row.employee_id, true);
  select s.* into v_row from public.shifts s where s.id = p_id for update;
  if v_row.status <> 'PLANNED' then
    raise exception 'Cet horaire est déjà retiré du planning.' using errcode = '22023';
  end if;
  if v_row.starts_at <= now() then
    -- Retirer un horaire commencé efface un retard ou une absence : jamais pour soi, et avec un motif.
    perform app.lock_team_member(v_row.employee_id, false);
    if v_reason is null then
      raise exception 'Cet horaire a déjà commencé : indiquez pourquoi vous le retirez.' using errcode = '22023';
    end if;
  end if;
  update public.shifts set status = 'CANCELLED', cancel_reason = v_reason where id = p_id;
  perform app.match_attendances(v_row.employee_id, v_row.starts_at - interval '2 hours', v_row.ends_at);
end;
$$;
comment on function public.remove_shift is 'Retire un agent du planning ; avec un motif si l''horaire a déjà commencé.';

create or replace function public.copy_schedule_week(p_facility_id uuid, p_from date, p_to date)
returns table (copied int, skipped int)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date;
  s       record;
begin
  perform app.require_hr(p_facility_id, 'hr.self');
  v_today := app.org_today(app.current_organization_id());
  if p_from is null or p_to is null or extract(isodow from p_from) <> 1 or extract(isodow from p_to) <> 1 or p_from = p_to then
    raise exception 'Choisissez deux semaines différentes.' using errcode = '22023';
  end if;
  if p_to < date_trunc('week', v_today)::date or p_to > v_today + 178 or p_from < v_today - 185 then
    raise exception 'La semaine à remplir va de celle-ci à six mois en avant.' using errcode = '22023';
  end if;
  copied := 0;
  skipped := 0;
  for s in
    select x.employee_id, x.shift_type_id, x.work_date + (p_to - p_from) as day
    from public.shifts x join public.employees e on e.id = x.employee_id
    where x.facility_id = p_facility_id and x.status = 'PLANNED' and x.work_date between p_from and p_from + 6
      and (app.has_permission('hr.manage', p_facility_id) or app.is_manager_of(e.id)
           or (e.profile_id = auth.uid() and exists (select 1 from public.employees t where t.manager_id = e.id)))
    order by x.employee_id, x.work_date
  loop
    begin
      -- Une journée déjà passée ne se remplit pas en bloc.
      if s.day < v_today then
        skipped := skipped + 1;
      else
        perform public.plan_shifts(s.employee_id, s.shift_type_id, array[s.day]);
        copied := copied + 1;
      end if;
    exception when invalid_parameter_value then
      skipped := skipped + 1;
    end;
  end loop;
  return next;
end;
$$;
comment on function public.copy_schedule_week is 'Recopie une semaine du planning de son équipe (de tout l''établissement pour les RH) ; ce qui ne tient pas est laissé de côté et compté.';

-- Départ : les jours prévus après ne tiennent plus. Départ annulé ou repoussé : ils reviennent, sauf si la place est prise.
create or replace function app.clear_schedule_after_departure()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  update public.shifts set status = 'CANCELLED', cancel_reason = 'Départ de l''agent', departure_cancelled = true
  where employee_id = new.id and status = 'PLANNED' and work_date > new.departure_date;
  -- Un retour après un vrai départ change la date d'embauche : l'ancien planning ne revient pas.
  if new.hire_date <> old.hire_date then
    update public.shifts set departure_cancelled = false where employee_id = new.id and departure_cancelled;
  elsif old.departure_date is not null then
    for v_id in
      select s.id from public.shifts s where s.employee_id = new.id and s.departure_cancelled and s.work_date > old.departure_date
        and s.work_date <= coalesce(new.departure_date, 'infinity'::date) order by s.updated_at desc
    loop
      update public.shifts s set status = 'PLANNED', cancel_reason = null, departure_cancelled = false
      where s.id = v_id and not exists (select 1 from public.shifts x where x.employee_id = new.id and x.status = 'PLANNED' and tstzrange(x.starts_at, x.ends_at) && tstzrange(s.starts_at, s.ends_at));
    end loop;
  end if;
  perform app.match_attendances(new.id, least(old.departure_date, new.departure_date)::timestamptz - interval '1 day', now());
  return null;
end;
$$;
create trigger clear_schedule after update of departure_date on public.employees
  for each row when (new.departure_date is distinct from old.departure_date) execute function app.clear_schedule_after_departure();

-- -----------------------------------------------------------------------------
-- Pointage
-- -----------------------------------------------------------------------------
-- Fin de service d'un horaire, avec ceux qui le suivent à une heure près (matin puis soir).
create or replace function app.service_end(p_shift_id uuid)
returns timestamptz language sql stable set search_path = '' as $$
  with recursive chain as (
    select s.employee_id, s.ends_at from public.shifts s where s.id = p_shift_id
    union all
    select n.employee_id, n.ends_at from chain c join public.shifts n on n.employee_id = c.employee_id and n.status = 'PLANNED'
      and n.starts_at >= c.ends_at and n.starts_at <= c.ends_at + interval '1 hour'
  ) select max(ends_at) from chain
$$;

-- À vérifier : six heures après la fin de service, ou dix-huit heures après une arrivée hors planning. Le départ se pointe encore.
create or replace function app.is_overdue(p_row public.attendances)
returns boolean language sql stable set search_path = '' as $$
  select p_row.clocked_out_at is null and now() > coalesce(app.service_end(p_row.shift_id) + interval '6 hours', p_row.clocked_in_at + interval '18 hours')
$$;

-- Départ oublié : déclaré par l'agent, ou trente heures après l'arrivée (une garde de 24 heures et sa relève en retard tiennent dedans).
create or replace function app.is_forgotten(p_row public.attendances)
returns boolean language sql stable set search_path = '' as $$
  select p_row.clocked_out_at is null and (p_row.forgotten_at is not null
    or now() > greatest(p_row.clocked_in_at + interval '30 hours', app.service_end(p_row.shift_id) + interval '6 hours'))
$$;

-- Dossier de la personne connectée, verrouillé : deux clics ne font pas deux pointages.
create or replace function app.lock_own_employee(p_arriving boolean)
returns public.employees
language plpgsql
set search_path = ''
as $$
declare
  v_row public.employees;
begin
  select e.* into v_row from public.employees e where e.id = app.current_employee_id() for update;
  if v_row.id is null then
    raise exception 'Votre compte n''est relié à aucun dossier du personnel : demandez-le aux ressources humaines.' using errcode = '42501';
  end if;
  perform app.require_hr(v_row.facility_id, 'hr.self');
  -- La dernière nuit finit le lendemain du dernier jour : le départ se pointe toujours.
  if p_arriving and (v_row.hire_date > app.org_today(v_row.organization_id) or app.is_gone(v_row.departure_date, v_row.organization_id)) then
    raise exception 'Vous ne faites pas partie du personnel aujourd''hui : voyez les ressources humaines.' using errcode = '22023';
  end if;
  return v_row;
end;
$$;

-- Relève : un collègue du même établissement, présent dans le personnel.
create or replace function app.check_handover(p_person public.employees, p_to uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_to is not null and (p_to = p_person.id or not exists (
    select 1 from public.employees e where e.id = p_to and e.facility_id = p_person.facility_id and not app.is_gone(e.departure_date, e.organization_id))) then
    raise exception 'Choisissez dans la liste le collègue qui prend la suite.' using errcode = '22023';
  end if;
end;
$$;

create or replace function public.clock_in(p_forgot_departure boolean default false)
returns public.attendances
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me  public.employees := app.lock_own_employee(true);
  v_row public.attendances;
begin
  select a.* into v_row from public.attendances a
  where a.employee_id = v_me.id and a.status = 'ACTIVE' and a.clocked_out_at is null and not app.is_forgotten(a);
  if v_row.id is not null and not coalesce(p_forgot_departure, false) then
    raise exception 'Votre arrivée est déjà notée le %.', to_char(v_row.clocked_in_at at time zone (select o.timezone from public.organizations o where o.id = v_me.organization_id), 'DD/MM à HH24"h"MI')
      using errcode = '22023';
  end if;
  -- Le responsable ou les RH noteront l'heure du départ oublié.
  update public.attendances set forgotten_at = now() where employee_id = v_me.id and status = 'ACTIVE' and clocked_out_at is null and forgotten_at is null;
  insert into public.attendances (organization_id, facility_id, employee_id, clocked_in_at)
  values (v_me.organization_id, v_me.facility_id, v_me.id, clock_timestamp()) returning * into v_row;
  perform app.match_attendances(v_me.id, v_row.clocked_in_at, v_row.clocked_in_at);
  select a.* into v_row from public.attendances a where a.id = v_row.id;
  return v_row;
end;
$$;
comment on function public.clock_in is 'Note l''arrivée de la personne connectée, à l''heure du serveur, et la rattache à son planning ; peut déclarer un départ oublié.';

create or replace function public.clock_out(p_handed_to_id uuid default null)
returns public.attendances
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me  public.employees := app.lock_own_employee(false);
  v_row public.attendances;
begin
  select a.* into v_row from public.attendances a
  where a.employee_id = v_me.id and a.status = 'ACTIVE' and a.clocked_out_at is null and not app.is_forgotten(a) for update;
  if v_row.id is null then
    raise exception 'Aucune arrivée en cours. Si vous avez oublié de pointer, prévenez votre responsable.' using errcode = '22023';
  end if;
  perform app.check_handover(v_me, p_handed_to_id);
  update public.attendances set clocked_out_at = clock_timestamp(), handed_to_id = p_handed_to_id where id = v_row.id returning * into v_row;
  return v_row;
end;
$$;
comment on function public.clock_out is 'Note le départ de la personne connectée, avec le collègue qui prend la suite s''il y en a un.';

-- Agent sans compte, oubli, panne : le responsable ou les RH notent les heures.
create or replace function public.save_attendance(p_employee_id uuid, p_id uuid, p_in timestamptz, p_out timestamptz, p_reason text, p_expected_updated_at timestamptz default null, p_handed_to_id uuid default null)
returns public.attendances
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person public.employees := app.lock_team_member(p_employee_id, false);
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_row    public.attendances;
  v_day    date := (p_in at time zone (select o.timezone from public.organizations o where o.id = v_person.organization_id))::date;
begin
  if v_reason is null then
    raise exception 'Indiquez pourquoi vous notez ces heures.' using errcode = '22023';
  end if;
  if p_in is null or p_in > now() or p_out > now() or p_in < now() - interval '62 days' then
    raise exception 'Les heures sont passées, et de deux mois au plus.' using errcode = '22023';
  end if;
  if p_out <= p_in or p_out > p_in + interval '36 hours' then
    raise exception 'Le départ vient après l''arrivée, 36 heures plus tard au plus.' using errcode = '22023';
  end if;
  if v_day < v_person.hire_date or v_day > v_person.departure_date then
    raise exception 'Cette personne ne faisait pas partie du personnel ce jour-là.' using errcode = '22023';
  end if;
  if p_id is not null then
    select a.* into v_row from public.attendances a where a.id = p_id and a.employee_id = p_employee_id and a.status = 'ACTIVE' for update;
    if v_row.id is null then
      raise exception 'Ce pointage est introuvable.' using errcode = 'P0002';
    end if;
    perform app.check_not_changed(v_row.updated_at, p_expected_updated_at);
    if p_out is null and app.is_forgotten(v_row) then
      raise exception 'Indiquez l''heure du départ oublié.' using errcode = '22023';
    end if;
  end if;
  -- Un collègue parti depuis reste noté.
  if p_handed_to_id is distinct from v_row.handed_to_id then
    perform app.check_handover(v_person, p_handed_to_id);
  end if;
  -- Un départ oublié ailleurs ne bloque pas : seules les heures connues se comparent, et une présence en cours.
  if exists (select 1 from public.attendances a where a.employee_id = p_employee_id and a.status = 'ACTIVE' and a.id is distinct from p_id
             and (case when a.clocked_out_at is not null then tstzrange(a.clocked_in_at, a.clocked_out_at) && tstzrange(p_in, p_out)
                       when p_out is null then not app.is_forgotten(a)
                       else a.clocked_in_at < p_out and (a.clocked_in_at >= p_in or not app.is_forgotten(a)) end)) then
    raise exception 'Un autre pointage couvre déjà ces heures, ou attend encore son heure de départ : corrigez-le d''abord.' using errcode = '22023';
  end if;
  if p_out is null then
    update public.attendances set forgotten_at = now() where employee_id = p_employee_id and status = 'ACTIVE' and clocked_out_at is null and forgotten_at is null and id is distinct from p_id;
  end if;
  if p_id is null then
    insert into public.attendances (organization_id, facility_id, employee_id, clocked_in_at, clocked_out_at, handed_to_id, corrected_by, corrected_at, correction_reason)
    values (v_person.organization_id, v_person.facility_id, p_employee_id, p_in, p_out, p_handed_to_id, auth.uid(), now(), v_reason) returning * into v_row;
  else
    update public.attendances set clocked_in_at = p_in, clocked_out_at = p_out, forgotten_at = null, handed_to_id = p_handed_to_id, corrected_by = auth.uid(), corrected_at = now(), correction_reason = v_reason
    where id = p_id returning * into v_row;
  end if;
  perform app.match_attendances(p_employee_id, p_in, p_in);
  select a.* into v_row from public.attendances a where a.id = v_row.id;
  return v_row;
end;
$$;
comment on function public.save_attendance is 'Note ou corrige les heures d''un agent, avec un motif : son responsable direct ou les RH, jamais pour soi-même.';

create or replace function public.cancel_attendance(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.attendances;
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  select a.* into v_row from public.attendances a where a.id = p_id and a.organization_id = app.current_organization_id();
  if v_row.id is null then
    raise exception 'Ce pointage est introuvable.' using errcode = 'P0002';
  end if;
  perform app.lock_team_member(v_row.employee_id, false);
  if v_reason is null then
    raise exception 'Indiquez pourquoi vous annulez ce pointage.' using errcode = '22023';
  end if;
  update public.attendances set status = 'CANCELLED', shift_id = null, corrected_by = auth.uid(), corrected_at = now(), correction_reason = v_reason
  where id = p_id and status = 'ACTIVE';
  if not found then
    raise exception 'Ce pointage est déjà annulé.' using errcode = '22023';
  end if;
end;
$$;
comment on function public.cancel_attendance is 'Annule un pointage fait par erreur, avec un motif : responsable direct ou RH, jamais le sien.';

-- -----------------------------------------------------------------------------
-- Lectures
-- -----------------------------------------------------------------------------
create or replace function public.schedule(p_facility_id uuid, p_from date, p_to date)
returns table (employee_id uuid, employee_name text, position_name text, service_id uuid, service_name text, can_plan boolean, is_self boolean, shifts jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_manage boolean;
begin
  perform app.require_hr(p_facility_id, 'hr.self');
  if p_from is null or p_to is null or p_to < p_from or p_to > p_from + 41 then
    raise exception 'Période illisible : six semaines au plus.' using errcode = '22023';
  end if;
  v_manage := app.has_permission('hr.manage', p_facility_id);
  return query
  select e.id, e.last_name || ' ' || e.first_name, p.name::text, e.service_id, s.name::text,
         v_manage or app.is_manager_of(e.id) or (e.profile_id = auth.uid() and exists (select 1 from public.employees t where t.manager_id = e.id)),
         coalesce(e.profile_id = auth.uid(), false),
         (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'date', x.work_date, 'code', y.code, 'name', y.name, 'starts_at', x.starts_at, 'ends_at', x.ends_at,
                                                       'minutes', (extract(epoch from x.ends_at - x.starts_at) / 60)::int - x.break_minutes) order by x.starts_at), '[]'::jsonb)
          from public.shifts x join public.shift_types y on y.id = x.shift_type_id
          where x.employee_id = e.id and x.status = 'PLANNED' and x.work_date between p_from and p_to)
  from public.employees e join public.positions p on p.id = e.position_id left join public.services s on s.id = e.service_id
  where e.facility_id = p_facility_id and e.hire_date <= p_to and coalesce(e.departure_date, 'infinity'::date) >= p_from
  order by s.name nulls last, e.last_name, e.first_name;
end;
$$;
comment on function public.schedule is 'Planning d''un établissement, pour tout le personnel (hr.self) : qui travaille, et quand. Rien sur les pointages.';

-- Une ligne par horaire prévu et par pointage, avec les écarts. Dix minutes de tolérance.
-- Une présence qui couvre plusieurs horaires se partage au début de chacun : `continued` marque la suite ; les heures pointées restent entières.
create or replace function app.attendance_rows(p_employees uuid[], p_from date, p_to date)
returns table (
  employee_id uuid, employee_name text, service_name text, work_date date, shift_id uuid, shift_name text, starts_at timestamptz, ends_at timestamptz,
  attendance_id uuid, clocked_in_at timestamptz, clocked_out_at timestamptz, handed_to_id uuid, handed_to_name text, corrected_by_name text, correction_reason text, updated_at timestamptz,
  state text, late_minutes int, early_minutes int, worked_minutes int, planned_minutes int, continued boolean)
language sql
stable
set search_path = ''
as $$
  with people as (
    select e.*, o.timezone as tz from public.employees e join public.organizations o on o.id = e.organization_id where e.id = any (p_employees)
  ), planned as (
    select s.*, t.name as type_name from public.shifts s join public.shift_types t on t.id = s.shift_type_id
    where s.employee_id = any (p_employees) and s.status = 'PLANNED' and s.work_date between p_from and p_to
  ), presences as (
    select a.*, app.is_overdue(a) as overdue, app.is_forgotten(a) as forgotten, (a.clocked_in_at at time zone p.tz)::date as day
    from public.attendances a join people p on p.id = a.employee_id
    where a.status = 'ACTIVE' and a.clocked_in_at > p_from - 3 and a.clocked_in_at < p_to + 4
  ), parts as (
    select a.id, a.shift_id, a.clocked_in_at as part_in, false as continued from presences a
    union all
    select a.id, s.id, s.starts_at, true
    from presences a join public.shifts s on s.employee_id = a.employee_id and s.status = 'PLANNED' and s.id is distinct from a.shift_id and s.starts_at > a.clocked_in_at
      -- Rester moins d'une heure de plus, c'est attendre la relève, pas tenir l'horaire suivant. Une présence en cours ne couvre que son propre service.
      and case when a.clocked_out_at is not null then s.starts_at + interval '1 hour' <= a.clocked_out_at
               else not a.forgotten and s.starts_at + interval '10 minutes' < now() and s.starts_at < app.service_end(a.shift_id) end
  ), cut as (
    select x.*, lead(x.part_in) over (partition by x.id order by x.part_in) as next_in from parts x
  ), clocked as (
    select a.id, a.employee_id, a.day, a.clocked_in_at, a.clocked_out_at, a.handed_to_id, a.corrected_by, a.correction_reason, a.updated_at,
           x.shift_id, x.continued, x.part_in, coalesce(x.next_in, a.clocked_out_at) as part_out,
           a.overdue and x.next_in is null as overdue, a.forgotten and x.next_in is null as forgotten,
           row_number() over (partition by a.employee_id, coalesce(x.shift_id, a.id) order by x.part_in) as rank, count(*) over (partition by a.employee_id, coalesce(x.shift_id, a.id)) as total
    from cut x join presences a on a.id = x.id
  )
  select p.id, p.last_name || ' ' || p.first_name, v.name::text, coalesce(s.work_date, c.day), s.id, s.type_name::text, s.starts_at, s.ends_at,
         c.id, c.clocked_in_at, c.clocked_out_at, c.handed_to_id, h.first_name || ' ' || h.last_name, r.display_name::text, c.correction_reason::text, c.updated_at,
         case when c.id is null then case when now() < s.starts_at + interval '10 minutes' then 'UPCOMING' when now() < s.ends_at then 'EXPECTED' else 'MISSING' end
              when c.forgotten then 'FORGOTTEN' when c.overdue then 'OVERDUE' when c.part_out is null then 'PRESENT' else 'DONE' end,
         case when c.rank = 1 and c.part_in > s.starts_at + interval '10 minutes' then floor(extract(epoch from c.part_in - s.starts_at) / 60)::int else 0 end,
         case when c.rank = c.total and c.part_out < s.ends_at - interval '10 minutes' then floor(extract(epoch from s.ends_at - c.part_out) / 60)::int else 0 end,
         -- La pause se retire d'une présence continue de six heures ou plus.
         floor(extract(epoch from c.part_out - c.part_in) / 60)::int
           - case when c.total = 1 and c.part_out >= c.part_in + interval '6 hours' then coalesce(s.break_minutes, 0) else 0 end,
         case when coalesce(c.rank, 1) = 1 then floor(extract(epoch from s.ends_at - s.starts_at) / 60)::int - s.break_minutes end,
         coalesce(c.continued, false)
  from planned s full join clocked c on c.shift_id = s.id
  join people p on p.id = coalesce(s.employee_id, c.employee_id)
  left join public.services v on v.id = p.service_id left join public.employees h on h.id = c.handed_to_id left join public.profiles r on r.id = c.corrected_by
  where s.id is not null or (c.shift_id is null and c.day between p_from and p_to)
$$;

create or replace function public.own_attendance(p_from date, p_to date)
returns table (
  employee_id uuid, employee_name text, service_name text, work_date date, shift_id uuid, shift_name text, starts_at timestamptz, ends_at timestamptz,
  attendance_id uuid, clocked_in_at timestamptz, clocked_out_at timestamptz, handed_to_id uuid, handed_to_name text, corrected_by_name text, correction_reason text, updated_at timestamptz,
  state text, late_minutes int, early_minutes int, worked_minutes int, planned_minutes int, continued boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if app.current_employee_id() is null then
    return;
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to > p_from + 41 then
    raise exception 'Période illisible : six semaines au plus.' using errcode = '22023';
  end if;
  return query select x.* from app.attendance_rows(array[app.current_employee_id()], p_from, p_to) x order by x.work_date, coalesce(x.starts_at, x.clocked_in_at), x.clocked_in_at;
end;
$$;
comment on function public.own_attendance is 'Planning et pointages de la personne connectée.';

create or replace function public.team_attendance(p_facility_id uuid, p_from date, p_to date)
returns table (
  employee_id uuid, employee_name text, service_name text, work_date date, shift_id uuid, shift_name text, starts_at timestamptz, ends_at timestamptz,
  attendance_id uuid, clocked_in_at timestamptz, clocked_out_at timestamptz, handed_to_id uuid, handed_to_name text, corrected_by_name text, correction_reason text, updated_at timestamptz,
  state text, late_minutes int, early_minutes int, worked_minutes int, planned_minutes int, continued boolean, can_correct boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_view   boolean;
  v_manage boolean;
  v_ids    uuid[];
begin
  perform app.require_hr(p_facility_id, 'hr.self');
  if p_from is null or p_to is null or p_to < p_from or p_to > p_from + 41 then
    raise exception 'Période illisible : six semaines au plus.' using errcode = '22023';
  end if;
  v_view := app.has_permission('hr.view', p_facility_id);
  v_manage := app.has_permission('hr.manage', p_facility_id);
  select array_agg(e.id) into v_ids from public.employees e where e.facility_id = p_facility_id and (v_view or app.is_manager_of(e.id));
  if v_ids is null then
    raise exception 'Seuls les responsables et les ressources humaines lisent les présences.' using errcode = '42501';
  end if;
  return query
  select x.*, (v_manage or app.is_manager_of(x.employee_id)) and not app.is_own_record(x.employee_id)
  from app.attendance_rows(v_ids, p_from, p_to) x order by x.work_date, x.employee_name, coalesce(x.starts_at, x.clocked_in_at), x.clocked_in_at;
end;
$$;
comment on function public.team_attendance is 'Présences de son équipe, ou de tout l''établissement avec hr.view : prévu, pointé, retards, absences de pointage.';

create or replace function public.my_team(p_facility_id uuid)
returns table (employee_id uuid, employee_name text, has_account boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.require_hr(p_facility_id, 'hr.self');
  return query
  select e.id, e.last_name || ' ' || e.first_name, e.profile_id is not null from public.employees e
  where e.facility_id = p_facility_id and not app.is_gone(e.departure_date, e.organization_id) and e.hire_date <= app.org_today(e.organization_id)
    and (app.has_permission('hr.manage', p_facility_id) or app.is_manager_of(e.id)) and not app.is_own_record(e.id)
  order by e.last_name, e.first_name;
end;
$$;
comment on function public.my_team is 'Agents dont la personne connectée peut noter les heures ; vide si elle ne dirige personne.';

-- -----------------------------------------------------------------------------
-- Horaires de départ
-- -----------------------------------------------------------------------------
create or replace function app.install_schedule(p_org uuid)
returns void
language sql
set search_path = ''
as $$
  insert into public.shift_types (organization_id, code, name, start_time, end_time, break_minutes)
  select p_org, v.code, v.name, v.t1::time, v.t2::time, v.pause
  from (values ('J', 'Journée', '08:00', '17:00', 60), ('M', 'Matin', '07:00', '14:00', 0), ('S', 'Soir', '14:00', '21:00', 0), ('N', 'Nuit', '21:00', '07:00', 0),
               ('G', 'Garde de 24 heures', '08:00', '08:00', 0)) as v (code, name, t1, t2, pause)
  on conflict do nothing;
$$;
select app.install_schedule(o.id) from public.organizations o;

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace
      and p.proname in ('lock_team_member', 'shift_window', 'match_attendances', 'clear_schedule_after_departure', 'service_end', 'is_overdue', 'is_forgotten', 'check_handover', 'lock_own_employee', 'attendance_rows', 'install_schedule')
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  for f in
    select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('save_shift_type', 'plan_shifts', 'remove_shift', 'copy_schedule_week', 'clock_in', 'clock_out', 'save_attendance', 'cancel_attendance',
                        'schedule', 'own_attendance', 'team_attendance', 'my_team')
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
