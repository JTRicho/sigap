-- =============================================================================
-- Ressources humaines (3e tranche) : congés, absences, jours fériés, heures supplémentaires.
--   * L'agent demande ; son responsable direct donne un premier accord ; les RH décident, ou la direction pour un membre des RH. Jamais pour soi-même.
--   * Un congé accepté retire l'agent du planning ; l'annuler ou l'écourter l'y remet. Les collègues voient « absent », jamais la raison.
--   * Aucun motif médical : SIGAP note seulement qu'un justificatif a été reçu.
--   * Les heures supplémentaires se calculent semaine par semaine d'après les pointages ; elles ne comptent qu'une fois acceptées.
-- Toute écriture passe par les fonctions de ce fichier.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.public_holidays (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  holiday_date    date         not null,
  name            varchar(80)  not null check (btrim(name) <> ''),
  is_active       boolean      not null default true,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint public_holidays_unique unique (organization_id, holiday_date)
);
comment on table public.public_holidays is 'Jours fériés, chômés et payés.';

create table public.leave_types (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  -- Ce que SIGAP en fait : solde de congé, règles de salaire.
  category        varchar(13)  not null check (category in ('ANNUAL', 'MATERNITY', 'SICK', 'WORK_ACCIDENT', 'FAMILY', 'UNPAID', 'UNJUSTIFIED', 'SUSPENSION')),
  name            varchar(80)  not null check (btrim(name) <> ''),
  -- Jours ouvrables (lundi à samedi, sans les fériés) ou jours du calendrier.
  day_unit        varchar(8)   not null check (day_unit in ('WORKING', 'CALENDAR')),
  max_days        smallint     check (max_days between 1 and 366),
  needs_proof     boolean      not null default false,
  is_active       boolean      not null default true,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint leave_types_name_unique unique (organization_id, name),
  constraint leave_types_same_org unique (id, organization_id)
);
comment on table public.leave_types is 'Congés et absences possibles, avec leur durée légale.';

create table public.leave_requests (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  employee_id     uuid         not null,
  leave_type_id   uuid         not null,
  start_date      date         not null,
  end_date        date         not null,
  note            varchar(300),
  status          varchar(12)  not null default 'REQUESTED' check (status in ('REQUESTED', 'MANAGER_OK', 'APPROVED', 'REFUSED', 'CANCELLED')),
  -- Premier accord.
  manager_by      uuid         references public.profiles (id),
  manager_at      timestamptz,
  -- Décision, ou refus à la première étape.
  decided_by      uuid         references public.profiles (id),
  decided_at      timestamptz,
  decision_note   varchar(300),
  cancelled_by    uuid         references public.profiles (id),
  cancelled_at    timestamptz,
  cancel_reason   varchar(300),
  -- Retirée parce que l'agent partait : revient si le départ est annulé.
  departure_cancelled varchar(12),
  -- Raccourcie par le départ : la fin prévue, rendue si le départ est annulé.
  departure_end   date,
  proof_received_on date,
  created_at      timestamptz  not null default clock_timestamp(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint leave_requests_employee foreign key (employee_id, facility_id) references public.employees (id, facility_id),
  constraint leave_requests_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint leave_requests_type foreign key (leave_type_id, organization_id) references public.leave_types (id, organization_id),
  constraint leave_requests_dates check (end_date >= start_date and end_date <= start_date + 366),
  constraint leave_requests_decided check ((status in ('APPROVED', 'REFUSED')) <= (decided_at is not null)),
  constraint leave_requests_no_overlap exclude using gist (employee_id with =, daterange(start_date, end_date, '[]') with &&)
    where (status in ('REQUESTED', 'MANAGER_OK', 'APPROVED'))
);
comment on table public.leave_requests is 'Congés et absences : demandés, acceptés, refusés ou annulés.';
create index leave_requests_facility_idx on public.leave_requests (facility_id, start_date);
create index leave_requests_type_idx on public.leave_requests (leave_type_id);
create index leave_requests_manager_idx on public.leave_requests (manager_by);
create index leave_requests_decided_idx on public.leave_requests (decided_by);
create index leave_requests_cancelled_idx on public.leave_requests (cancelled_by);

create table public.leave_balances (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  employee_id     uuid         not null,
  -- Jours restants au soir de cette date ; SIGAP compte à partir du lendemain.
  as_of           date         not null,
  days            numeric(5,1) not null check (days between -60 and 200),
  reason          varchar(300) not null,
  created_at      timestamptz  not null default clock_timestamp(),
  created_by      uuid         default auth.uid(),
  constraint leave_balances_employee foreign key (employee_id, facility_id) references public.employees (id, facility_id),
  constraint leave_balances_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.leave_balances is 'Solde de congé relevé par les RH ; le dernier fait foi, les autres restent.';
create index leave_balances_employee_idx on public.leave_balances (employee_id, created_at desc);

create table public.overtime_weeks (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  employee_id     uuid         not null,
  week_start      date         not null check (extract(isodow from week_start) = 1),
  -- Minutes telles que calculées au moment de la décision.
  worked_minutes  int          not null check (worked_minutes >= 0),
  minutes_12      int          not null check (minutes_12 >= 0),
  minutes_35      int          not null check (minutes_35 >= 0),
  minutes_50_day  int          not null check (minutes_50_day >= 0),
  minutes_50_night int         not null check (minutes_50_night >= 0),
  minutes_100     int          not null check (minutes_100 >= 0),
  status          varchar(10)  not null check (status in ('APPROVED', 'REFUSED')),
  decision_note   varchar(300),
  decided_by      uuid         not null references public.profiles (id),
  decided_at      timestamptz  not null default now(),
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint overtime_weeks_unique unique (employee_id, week_start),
  constraint overtime_weeks_employee foreign key (employee_id, facility_id) references public.employees (id, facility_id),
  constraint overtime_weeks_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint overtime_weeks_refused check (status = 'APPROVED' or decision_note is not null)
);
comment on table public.overtime_weeks is 'Heures supplémentaires d''une semaine, acceptées ou refusées : la paie lit les acceptées.';
create index overtime_weeks_facility_idx on public.overtime_weeks (facility_id, week_start);
create index overtime_weeks_decided_idx on public.overtime_weeks (decided_by);

-- Horaire retiré par un congé : revient si le congé est annulé ou écourté.
alter table public.shifts add column leave_id uuid references public.leave_requests (id);
create index shifts_leave_idx on public.shifts (leave_id);

-- -----------------------------------------------------------------------------
-- Lecture directe des tables
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['public_holidays', 'leave_types', 'leave_requests', 'leave_balances', 'overtime_weeks'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create trigger set_created_by before insert on public.%I for each row execute function app.set_created_by()', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit_row(''hr'')', t);
    execute format('create trigger guard_delete before delete on public.%I for each row execute function app.guard_hr_record()', t);
    execute format('create trigger guard_truncate before truncate on public.%I for each statement execute function app.guard_hr_record()', t);
    if t <> 'leave_balances' then
      execute format('create trigger set_updated_at before update on public.%I for each row execute function app.set_updated_at()', t);
    end if;
  end loop;
end;
$$;

create policy public_holidays_select on public.public_holidays for select to authenticated using (organization_id = (select app.current_organization_id()));
create policy leave_types_select on public.leave_types for select to authenticated using (organization_id = (select app.current_organization_id()));
do $$
declare
  t text;
begin
  foreach t in array array['leave_requests', 'leave_balances', 'overtime_weeks'] loop
    execute format($f$create policy %1$s_select on public.%1$I for select to authenticated
      using (organization_id = (select app.current_organization_id())
             and (employee_id = (select app.current_employee_id()) or app.has_permission('hr.view', facility_id)
                  or (app.is_manager_of(employee_id) and app.has_permission('hr.self', facility_id))))$f$, t);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Jours fériés
-- -----------------------------------------------------------------------------
-- Dimanche de Pâques (calendrier grégorien).
create or replace function app.easter(p_year int)
returns date
language plpgsql
immutable
set search_path = ''
as $$
declare
  a int := p_year % 19;
  b int := p_year / 100;
  c int := p_year % 100;
  h int;
  l int;
  m int;
  n int;
begin
  h := (19 * a + b - b / 4 - (b - (b + 8) / 25 + 1) / 3 + 15) % 30;
  l := (32 + 2 * (b % 4) + 2 * (c / 4) - h - c % 4) % 7;
  m := (a + 11 * h + 22 * l) / 451;
  n := h + l - 7 * m + 114;
  return make_date(p_year, n / 31, n % 31 + 1);
end;
$$;

-- Jours fériés du Bénin dont la date se calcule. Le Ramadan, la Tabaski et le Maouloud dépendent de la lune : les RH les ajoutent.
create or replace function app.install_holidays(p_org uuid, p_year int, p_from date default '-infinity')
returns void
language sql
set search_path = ''
as $$
  insert into public.public_holidays (organization_id, holiday_date, name)
  select p_org, v.day, v.name
  from (select app.easter(p_year) as easter, make_date(p_year, 1, 1) + ((5 - extract(isodow from make_date(p_year, 1, 1))::int + 7) % 7) + 7 as vodun) k
  cross join lateral (values
    (make_date(p_year, 1, 1), 'Jour de l''an'), (k.vodun - 1, 'Veille de la fête du Vodun'), (k.vodun, 'Fête du Vodun'), (k.easter + 1, 'Lundi de Pâques'),
    (make_date(p_year, 5, 1), 'Fête du travail'), (k.easter + 39, 'Ascension'), (k.easter + 50, 'Lundi de Pentecôte'), (make_date(p_year, 8, 1), 'Fête nationale'),
    (make_date(p_year, 8, 15), 'Assomption'), (make_date(p_year, 11, 1), 'Toussaint'), (make_date(p_year, 12, 25), 'Noël')) as v (day, name)
  where v.day >= p_from
  on conflict do nothing;
$$;

create or replace function public.prepare_holidays(p_year int)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_org_hr();
begin
  if p_year is null or p_year not between extract(year from app.org_today(v_org))::int and extract(year from app.org_today(v_org))::int + 2 then
    raise exception 'Choisissez une année proche.' using errcode = '22023';
  end if;
  perform app.install_holidays(v_org, p_year, app.org_today(v_org) - 60);
end;
$$;
comment on function public.prepare_holidays is 'Ajoute les jours fériés calculables d''une année (hr.manage, toute l''organisation).';

-- Chaque mois : l'année suivante se remplit toute seule, une seule fois (les RH peuvent ensuite la corriger).
create or replace function app.install_next_holidays()
returns void language sql set search_path = '' as $$
  select app.install_holidays(o.id, y.n) from public.organizations o cross join lateral (select extract(year from app.org_today(o.id))::int + 1 as n) y
  where exists (select 1 from public.leave_types t where t.organization_id = o.id)
    and not exists (select 1 from public.public_holidays h where h.organization_id = o.id and h.holiday_date = make_date(y.n, 1, 1))
$$;
select cron.schedule('next-year-holidays', '0 3 1 * *', 'select app.install_next_holidays()');

create or replace function public.save_holiday(p_id uuid, p_date date, p_name text, p_is_active boolean default true, p_expected_updated_at timestamptz default null)
returns public.public_holidays
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.require_org_hr();
  v_row  public.public_holidays;
  v_name text := app.optional_text(p_name, 80, 'Nom');
begin
  if v_name is null or p_date is null or p_date not between app.org_today(v_org) - 60 and app.org_today(v_org) + 800 then
    raise exception 'Indiquez le nom et une date proche : au plus deux mois en arrière, car les soldes et les heures déjà comptés changeraient.' using errcode = '22023';
  end if;
  if exists (select 1 from public.public_holidays h where h.organization_id = v_org and h.holiday_date = p_date and h.id is distinct from p_id) then
    raise exception 'Un jour férié est déjà noté à cette date : modifiez-le.' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.public_holidays (organization_id, holiday_date, name, is_active) values (v_org, p_date, v_name, coalesce(p_is_active, true)) returning * into v_row;
    return v_row;
  end if;
  select h.* into v_row from public.public_holidays h where h.id = p_id and h.organization_id = v_org for update;
  if v_row.id is null then
    raise exception 'Ce jour férié est introuvable.' using errcode = 'P0002';
  end if;
  if v_row.holiday_date < app.org_today(v_org) - 60 then
    raise exception 'Ce jour férié est passé depuis plus de deux mois : il ne change plus.' using errcode = '22023';
  end if;
  perform app.check_not_changed(v_row.updated_at, p_expected_updated_at);
  update public.public_holidays set holiday_date = p_date, name = v_name, is_active = coalesce(p_is_active, true) where id = p_id returning * into v_row;
  return v_row;
end;
$$;
comment on function public.save_holiday is 'Ajoute, déplace ou retire un jour férié (hr.manage, toute l''organisation).';

create or replace function app.is_holiday(p_org uuid, p_date date)
returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from public.public_holidays h where h.organization_id = p_org and h.holiday_date = p_date and h.is_active)
$$;

create or replace function app.count_leave_days(p_org uuid, p_unit text, p_from date, p_to date)
returns int language sql stable set search_path = '' as $$
  select case when p_to < p_from then 0 when p_unit = 'CALENDAR' then p_to - p_from + 1
    else (select count(*)::int from generate_series(p_from, p_to, interval '1 day') d where extract(isodow from d) <> 7 and not app.is_holiday(p_org, d::date)) end
$$;

create or replace function public.save_leave_type(
  p_id uuid, p_name text, p_max_days int, p_needs_proof boolean, p_is_active boolean default true, p_expected_updated_at timestamptz default null)
returns public.leave_types
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.require_org_hr();
  v_row  public.leave_types;
  v_name text := app.optional_text(p_name, 80, 'Nom');
begin
  select t.* into v_row from public.leave_types t where t.id = p_id and t.organization_id = v_org for update;
  if p_id is not null and v_row.id is null then
    raise exception 'Ce type d''absence est introuvable.' using errcode = 'P0002';
  end if;
  if v_name is null or p_max_days not between 1 and 366 or (p_id is null and p_max_days is null) then
    raise exception 'Indiquez un nom et une durée de 1 à 366 jours.' using errcode = '22023';
  end if;
  if exists (select 1 from public.leave_types t where t.organization_id = v_org and lower(t.name) = lower(v_name) and t.id is distinct from p_id) then
    raise exception 'Ce type d''absence existe déjà.' using errcode = '22023';
  end if;
  if p_id is null then
    -- Les seuls à ajouter : des permissions payées pour un événement. Les autres suivent des règles écrites dans SIGAP.
    insert into public.leave_types (organization_id, category, name, day_unit, max_days, needs_proof, is_active)
    values (v_org, 'FAMILY', v_name, 'WORKING', p_max_days, coalesce(p_needs_proof, false), coalesce(p_is_active, true)) returning * into v_row;
    return v_row;
  end if;
  if v_row.max_days is not null and p_max_days is null then
    raise exception 'Cette absence a une durée maximale : indiquez-la.' using errcode = '22023';
  end if;
  perform app.check_not_changed(v_row.updated_at, p_expected_updated_at);
  update public.leave_types set name = v_name, max_days = p_max_days, needs_proof = coalesce(p_needs_proof, false), is_active = coalesce(p_is_active, true)
  where id = p_id returning * into v_row;
  return v_row;
end;
$$;
comment on function public.save_leave_type is 'Règle un type d''absence, ou ajoute une permission payée (hr.manage, toute l''organisation).';

-- -----------------------------------------------------------------------------
-- Solde de congé
-- -----------------------------------------------------------------------------
-- Salarié en CDI ou CDD : lui seul gagne des congés et des heures supplémentaires.
create or replace function app.is_salaried(p_employee_id uuid, p_date date)
returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from public.employment_contracts c where c.employee_id = p_employee_id and c.status in ('ACTIVE', 'ENDED') and c.pay_profile = 'EMPLOYEE'
                 and c.contract_type in ('PERMANENT', 'FIXED_TERM') and p_date >= c.start_date and p_date <= coalesce(least(c.ended_on, c.end_date), 'infinity'::date))
$$;

-- Jours gagnés entre deux dates : deux jours ouvrables par mois complet (deux et demi avant 18 ans), et 2, 4 ou 6 jours à chaque anniversaire après 20, 25 ou 30 ans.
-- Une absence non payée de trente jours en tout coûte un mois.
create or replace function app.leave_earned(p_person public.employees, p_after date, p_to date)
returns numeric
language sql
stable
set search_path = ''
as $$
  -- Un mois compte s'il est couvert par un contrat de salarié, à cinq jours près (coupure entre deux contrats) : pas les mois de vacations ou de stage.
  with months as (
    select n, (p_person.hire_date + make_interval(months => n))::date as done from generate_series(1, 720) n
    where p_person.hire_date + make_interval(months => n) > p_after and p_person.hire_date + make_interval(months => n) <= p_to
      and (select coalesce(sum(greatest(0, least(c.ended_on, c.end_date, k.last) - greatest(c.start_date, k.first) + 1)), 0) >= k.last - k.first + 1 - 5
           from public.employment_contracts c cross join (select (p_person.hire_date + make_interval(months => n - 1))::date as first, (p_person.hire_date + make_interval(months => n))::date - 1 as last) k
           where c.employee_id = p_person.id and c.status in ('ACTIVE', 'ENDED') and c.pay_profile = 'EMPLOYEE' and c.contract_type in ('PERMANENT', 'FIXED_TERM') group by k.first, k.last)
  ), unpaid as (
    select coalesce(sum(greatest(0, least(r.end_date, p_to) - greatest(r.start_date, p_after + 1) + 1)), 0)::int as days
    from public.leave_requests r join public.leave_types t on t.id = r.leave_type_id
    where r.employee_id = p_person.id and r.status = 'APPROVED' and t.category in ('UNPAID', 'UNJUSTIFIED', 'SUSPENSION') and r.start_date <= p_to and r.end_date > p_after
  )
  select greatest(0, coalesce(sum(case when m.done <= p_person.birth_date + interval '18 years' then 2.5 else 2 end), 0) - 2 * ((select days from unpaid) / 30))
       + coalesce(sum(case when n % 12 <> 0 then 0 when n / 12 >= 30 then 6 when n / 12 >= 25 then 4 when n / 12 >= 20 then 2 else 0 end), 0)
  from months m
$$;

-- Solde à une date, sans les congés pris après p_taken_to (cette date, sauf mention) ; vide si les RH doivent d'abord le relever (agent embauché longtemps avant son dossier) ou si l'agent n'y a pas droit.
create or replace function app.leave_balance(p_employee_id uuid, p_date date, p_except uuid default null, p_taken_to date default null)
returns numeric
language plpgsql
stable
set search_path = ''
as $$
declare
  v_person public.employees;
  v_start  public.leave_balances;
  v_after  date;
  v_to     date;
begin
  select e.* into v_person from public.employees e where e.id = p_employee_id;
  if not app.is_salaried(p_employee_id, least(p_date, v_person.departure_date)) then
    return null;
  end if;
  select b.* into v_start from public.leave_balances b where b.employee_id = p_employee_id and b.as_of >= v_person.hire_date order by b.created_at desc limit 1;
  if v_start.id is null and v_person.hire_date < v_person.created_at::date - 31 then
    return null;
  end if;
  v_after := coalesce(v_start.as_of, v_person.hire_date - 1);
  v_to := least(p_date, v_person.departure_date);
  return coalesce(v_start.days, 0) + app.leave_earned(v_person, v_after, v_to)
    - coalesce((select sum(app.count_leave_days(r.organization_id, t.day_unit, greatest(r.start_date, v_after + 1), least(r.end_date, coalesce(p_taken_to, p_date))))
                from public.leave_requests r join public.leave_types t on t.id = r.leave_type_id
                where r.employee_id = p_employee_id and r.status = 'APPROVED' and t.category = 'ANNUAL' and r.end_date > v_after and r.id is distinct from p_except), 0);
end;
$$;

-- Jours qu'on peut prendre à une date sans entamer un congé déjà accepté pour plus tard.
create or replace function app.leave_available(p_employee_id uuid, p_date date, p_except uuid default null)
returns numeric language sql stable set search_path = '' as $$
  select case when k.balance is null then null else least(k.balance,
    (select min(app.leave_balance(p_employee_id, r.start_date, p_except, r.end_date)) from public.leave_requests r join public.leave_types t on t.id = r.leave_type_id
     where r.employee_id = p_employee_id and r.status = 'APPROVED' and t.category = 'ANNUAL' and r.start_date > p_date and r.id is distinct from p_except)) end
  from (select app.leave_balance(p_employee_id, p_date, p_except) as balance) k
$$;

-- Sans dossier relié, SIGAP ne peut pas vérifier que personne ne décide pour soi-même.
create or replace function app.check_linked_account()
returns void language plpgsql stable set search_path = '' as $$
begin
  if app.current_employee_id() is null then
    raise exception 'Votre compte n''est relié à aucun dossier du personnel : demandez-le d''abord aux ressources humaines.' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.set_leave_balance(p_employee_id uuid, p_as_of date, p_days numeric, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person public.employees := app.lock_employee(p_employee_id, 'hr.manage');
  v_today  date := app.org_today(v_person.organization_id);
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  perform app.check_linked_account();
  if app.is_own_record(p_employee_id) then
    raise exception 'Personne ne règle son propre solde de congé : demandez à un collègue des ressources humaines.' using errcode = '42501';
  end if;
  if not app.is_salaried(p_employee_id, v_today) then
    raise exception 'Seul un salarié en CDI ou en CDD a un solde de congé.' using errcode = '22023';
  end if;
  if p_as_of is null or p_as_of > v_today or p_as_of < greatest(v_person.hire_date, v_today - 366) then
    raise exception 'La date du relevé se situe dans l''année passée, après l''embauche.' using errcode = '22023';
  end if;
  if p_days is null or p_days not between -60 and 200 or p_days * 2 <> trunc(p_days * 2) then
    raise exception 'Le solde se compte en jours ou demi-jours, entre -60 et 200.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez d''où vient ce solde.' using errcode = '22023';
  end if;
  insert into public.leave_balances (organization_id, facility_id, employee_id, as_of, days, reason)
  values (v_person.organization_id, v_person.facility_id, p_employee_id, p_as_of, p_days, v_reason);
end;
$$;
comment on function public.set_leave_balance is 'Relève le solde de congé d''un agent à une date ; SIGAP compte ensuite tout seul (hr.manage, jamais le sien).';

-- -----------------------------------------------------------------------------
-- Qui décide
-- -----------------------------------------------------------------------------
-- Décision finale : les RH, ou la direction (lit les dossiers et valide). Pour un membre des RH, la direction seule. Jamais pour soi-même.
create or replace function app.is_hr_member(p_person public.employees)
returns boolean language sql stable set search_path = '' as $$
  -- Tous les comptes que ce dossier a eus, même suspendus : détacher un compte ne contourne pas la règle.
  select exists (
    select 1 from public.user_roles ur join public.role_permissions rp on rp.role_id = ur.role_id join public.permissions pm on pm.id = rp.permission_id
    where pm.code = 'hr.manage' and ur.status = 'ACTIVE' and (ur.facility_id is null or ur.facility_id = p_person.facility_id) and (ur.valid_to is null or ur.valid_to > now())
      and (ur.user_id = p_person.profile_id or ur.user_id in (select h.profile_id from public.employee_history h where h.employee_id = p_person.id)))
$$;

create or replace function app.can_decide_leave(p_person public.employees)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_person.organization_id = app.current_organization_id() and p_person.facility_id in (select app.current_facility_ids())
    and app.current_employee_id() is not null and not app.is_own_record(p_person.id)
    and ((app.has_permission('hr.view', p_person.facility_id) and app.has_permission('hr.validate', p_person.facility_id))
         or (app.has_permission('hr.manage', p_person.facility_id)
             and not app.is_hr_member(p_person)))
$$;

create or replace function app.lock_leave_person(p_employee_id uuid)
returns public.employees
language plpgsql
set search_path = ''
as $$
declare
  v_row public.employees;
begin
  select e.* into v_row from public.employees e
  where e.id = p_employee_id and e.organization_id = app.current_organization_id() and e.facility_id in (select app.current_facility_ids())
    and app.has_permission('hr.self', e.facility_id)
    and (e.id = app.current_employee_id() or app.is_manager_of(e.id) or app.has_permission('hr.view', e.facility_id)) for update;
  if v_row.id is null then
    raise exception 'Ce dossier est introuvable.' using errcode = 'P0002';
  end if;
  return v_row;
end;
$$;

create or replace function app.lock_leave(p_id uuid)
returns public.leave_requests
language plpgsql
set search_path = ''
as $$
declare
  v_row public.leave_requests;
begin
  select r.* into v_row from public.leave_requests r where r.id = p_id and r.organization_id = app.current_organization_id();
  if v_row.id is null then
    raise exception 'Cette demande est introuvable.' using errcode = 'P0002';
  end if;
  -- Le dossier d'abord, toujours dans le même ordre.
  perform app.lock_leave_person(v_row.employee_id);
  select r.* into v_row from public.leave_requests r where r.id = p_id for update;
  return v_row;
end;
$$;

-- Le planning suit le congé : retire les jours couverts, rend ceux qui ne le sont plus. Un jour déjà pointé reste.
create or replace function app.sync_leave_shifts(p_leave public.leave_requests)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_leave.status = 'APPROVED' then
    update public.shifts s set status = 'CANCELLED', cancel_reason = null, leave_id = p_leave.id
    where s.employee_id = p_leave.employee_id and s.status = 'PLANNED' and s.work_date between p_leave.start_date and p_leave.end_date
      and not exists (select 1 from public.attendances a where a.shift_id = s.id);
  end if;
  -- Les jours d'après un départ ne reviennent pas ; ils reviendront avec le reste du planning si le départ est annulé.
  update public.shifts s set leave_id = null, departure_cancelled = true, cancel_reason = 'Départ de l''agent' from public.employees e
  where e.id = s.employee_id and s.leave_id = p_leave.id and s.status = 'CANCELLED' and s.work_date > e.departure_date
    and (p_leave.status <> 'APPROVED' or s.work_date not between p_leave.start_date and p_leave.end_date);
  for v_id in
    select s.id from public.shifts s where s.leave_id = p_leave.id and s.status = 'CANCELLED' and (p_leave.status <> 'APPROVED' or s.work_date not between p_leave.start_date and p_leave.end_date)
  loop
    update public.shifts s set status = 'PLANNED', leave_id = null
    where s.id = v_id and not exists (select 1 from public.shifts x where x.employee_id = s.employee_id and x.status = 'PLANNED' and tstzrange(x.starts_at, x.ends_at) && tstzrange(s.starts_at, s.ends_at));
  end loop;
  perform app.match_attendances(p_leave.employee_id, p_leave.start_date::timestamptz - interval '1 day', now());
end;
$$;

-- Pas de planning pendant un congé accepté.
create or replace function app.check_shift_leave()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_leave uuid;
begin
  select r.id into v_leave from public.leave_requests r
  where r.employee_id = new.employee_id and r.status = 'APPROVED' and new.work_date between r.start_date and r.end_date;
  if v_leave is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    raise exception 'Cette personne est absente le % : son congé est accepté.', to_char(new.work_date, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  -- Un départ annulé rend le planning, sauf les jours de congé.
  new.status := 'CANCELLED';
  new.leave_id := v_leave;
  return new;
end;
$$;
create trigger check_leave_insert before insert on public.shifts for each row when (new.status = 'PLANNED') execute function app.check_shift_leave();
create trigger check_leave_update before update of status on public.shifts for each row when (new.status = 'PLANNED' and old.status <> 'PLANNED') execute function app.check_shift_leave();

-- Un pointage annulé ou déplacé pendant un congé : l'horaire qu'il retenait quitte le planning. À la fin de l'opération, une fois les pointages rattachés.
create or replace function app.release_leave_shift()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.shifts s set status = 'CANCELLED', cancel_reason = null, leave_id = r.id from public.leave_requests r
  where s.id = old.shift_id and s.status = 'PLANNED' and r.employee_id = s.employee_id and r.status = 'APPROVED' and s.work_date between r.start_date and r.end_date
    and not exists (select 1 from public.attendances a where a.shift_id = s.id);
  return null;
end;
$$;
create constraint trigger release_leave_shift after update of shift_id, status on public.attendances deferrable initially deferred
  for each row when (old.shift_id is not null and new.shift_id is distinct from old.shift_id) execute function app.release_leave_shift();

-- Départ : les absences d'après n'ont plus d'objet ; annulé ou repoussé, elles reviennent.
create or replace function app.clear_leave_after_departure()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.leave_requests;
begin
  for v_row in select r.* from public.leave_requests r where r.employee_id = new.id and r.status in ('REQUESTED', 'MANAGER_OK', 'APPROVED') and r.start_date > new.departure_date loop
    update public.leave_requests set departure_cancelled = status, status = 'CANCELLED', cancel_reason = 'Départ de l''agent' where id = v_row.id returning * into v_row;
    perform app.sync_leave_shifts(v_row);
  end loop;
  if new.hire_date <> old.hire_date then
    update public.leave_requests set departure_cancelled = null, departure_end = null where employee_id = new.id and (departure_cancelled is not null or departure_end is not null);
  elsif old.departure_date is not null then
    for v_row in select r.* from public.leave_requests r where r.employee_id = new.id and r.departure_cancelled is not null and r.start_date <= coalesce(new.departure_date, 'infinity'::date) loop
      update public.leave_requests r set status = r.departure_cancelled, departure_cancelled = null, cancel_reason = null
      where r.id = v_row.id and not exists (select 1 from public.leave_requests x where x.employee_id = r.employee_id and x.status in ('REQUESTED', 'MANAGER_OK', 'APPROVED')
                                            and daterange(x.start_date, x.end_date, '[]') && daterange(r.start_date, r.end_date, '[]')) returning * into v_row;
      if v_row.id is not null then
        perform app.sync_leave_shifts(v_row);
      end if;
    end loop;
    for v_row in select r.* from public.leave_requests r where r.employee_id = new.id and r.departure_end is not null and r.status in ('REQUESTED', 'MANAGER_OK', 'APPROVED')
                   and coalesce(new.departure_date, 'infinity'::date) > r.end_date loop
      update public.leave_requests r set end_date = least(r.departure_end, new.departure_date), departure_end = case when new.departure_date < r.departure_end then r.departure_end end
      where r.id = v_row.id returning * into v_row;
      perform app.sync_leave_shifts(v_row);
    end loop;
  end if;
  -- Un congé en cours au départ s'arrête avec lui : les jours d'après ne sont pas pris.
  for v_row in select r.* from public.leave_requests r where r.employee_id = new.id and r.status in ('REQUESTED', 'MANAGER_OK', 'APPROVED') and new.departure_date >= r.start_date and new.departure_date < r.end_date loop
    update public.leave_requests set departure_end = coalesce(departure_end, end_date), end_date = new.departure_date where id = v_row.id returning * into v_row;
    perform app.sync_leave_shifts(v_row);
  end loop;
  return null;
end;
$$;
-- Passe avant « clear_schedule » (ordre alphabétique) : le planning rendu tient compte des congés rendus.
create trigger clear_leave after update of departure_date on public.employees
  for each row when (new.departure_date is distinct from old.departure_date) execute function app.clear_leave_after_departure();

-- -----------------------------------------------------------------------------
-- Demander et décider
-- -----------------------------------------------------------------------------
create or replace function app.check_leave(p_person public.employees, p_type public.leave_types, p_start date, p_end date)
returns int
language plpgsql
stable
set search_path = ''
as $$
declare
  v_days int;
begin
  if p_start is null or p_end is null or p_end < p_start then
    raise exception 'Indiquez le premier et le dernier jour d''absence.' using errcode = '22023';
  end if;
  if not isfinite(p_start) or not isfinite(p_end) or p_end > p_start + 366 then
    raise exception 'Une absence dure un an au plus.' using errcode = '22023';
  end if;
  if p_start < p_person.hire_date or p_end > p_person.departure_date then
    raise exception 'Cette personne ne fait pas partie du personnel à ces dates.' using errcode = '22023';
  end if;
  if p_type.category = 'MATERNITY' and p_person.sex <> 'F' then
    raise exception 'Le congé de maternité ne concerne pas cette personne.' using errcode = '22023';
  end if;
  if p_type.category = 'ANNUAL' and not app.is_salaried(p_person.id, p_start) then
    raise exception 'Le congé annuel concerne les salariés en CDI ou en CDD.' using errcode = '22023';
  end if;
  v_days := app.count_leave_days(p_person.organization_id, p_type.day_unit, p_start, p_end);
  if v_days = 0 then
    raise exception 'Ces jours sont déjà des jours de repos : aucun congé n''est nécessaire.' using errcode = '22023';
  end if;
  if v_days > p_type.max_days then
    raise exception '« % » dure % jour% au plus : demandez un autre congé pour le reste.', p_type.name, p_type.max_days, case when p_type.max_days > 1 then 's' else '' end using errcode = '22023';
  end if;
  return v_days;
end;
$$;

create or replace function public.request_leave(p_employee_id uuid, p_type_id uuid, p_start date, p_end date, p_note text default null)
returns public.leave_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person public.employees := app.lock_leave_person(coalesce(p_employee_id, app.current_employee_id()));
  v_today  date := app.org_today(v_person.organization_id);
  v_own    boolean := app.is_own_record(v_person.id);
  v_type   public.leave_types;
  v_row    public.leave_requests;
  v_note   text := app.optional_text(p_note, 300, 'Remarque');
  v_final  boolean := app.can_decide_leave(v_person) and app.has_permission('hr.manage', v_person.facility_id);
begin
  if not v_own then
    perform app.check_linked_account();
  end if;
  if not (v_own or v_final or app.is_manager_of(v_person.id) or app.has_permission('hr.manage', v_person.facility_id)) then
    raise exception 'Seuls l''agent, son responsable direct et les ressources humaines notent une absence.' using errcode = '42501';
  end if;
  select t.* into v_type from public.leave_types t where t.id = p_type_id and t.organization_id = v_person.organization_id and t.is_active;
  if v_type.id is null or (v_own and v_type.category in ('UNJUSTIFIED', 'SUSPENSION')) then
    raise exception 'Choisissez le type d''absence dans la liste.' using errcode = '22023';
  end if;
  perform app.check_leave(v_person, v_type, p_start, p_end);
  if p_start < v_today - (case when v_own then 31 else 185 end) or p_start > v_today + 366 then
    raise exception 'Cette date est trop loin : voyez les ressources humaines.' using errcode = '22023';
  end if;
  if exists (select 1 from public.leave_requests r where r.employee_id = v_person.id and r.status in ('REQUESTED', 'MANAGER_OK', 'APPROVED')
             and daterange(r.start_date, r.end_date, '[]') && daterange(p_start, p_end, '[]')) then
    raise exception 'Une autre absence couvre déjà une partie de ces jours.' using errcode = '22023';
  end if;
  -- Notée par les RH pour un agent : décidée d'office. Le congé annuel passe toujours par le contrôle du solde.
  v_final := v_final and v_type.category <> 'ANNUAL';
  insert into public.leave_requests (organization_id, facility_id, employee_id, leave_type_id, start_date, end_date, note, status, manager_by, manager_at, decided_by, decided_at)
  values (v_person.organization_id, v_person.facility_id, v_person.id, v_type.id, p_start, p_end, v_note,
          case when v_final then 'APPROVED' when v_own then 'REQUESTED' else 'MANAGER_OK' end,
          case when not v_own then auth.uid() end, case when not v_own then now() end, case when v_final then auth.uid() end, case when v_final then now() end)
  returning * into v_row;
  perform app.sync_leave_shifts(v_row);
  return v_row;
end;
$$;
comment on function public.request_leave is 'Demande un congé pour soi, ou note l''absence d''un agent (responsable direct, RH).';

create or replace function public.decide_leave(p_id uuid, p_decision text, p_note text default null, p_expected_updated_at timestamptz default null, p_confirm_balance boolean default false)
returns public.leave_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.leave_requests := app.lock_leave(p_id);
  v_person public.employees;
  v_type   public.leave_types;
  v_note   text := app.optional_text(p_note, 300, 'Motif');
  v_final  boolean;
  v_left   numeric;
  v_days   int;
begin
  select e.* into v_person from public.employees e where e.id = v_row.employee_id;
  select t.* into v_type from public.leave_types t where t.id = v_row.leave_type_id;
  v_final := app.can_decide_leave(v_person);
  if app.is_own_record(v_person.id) then
    raise exception 'Personne ne décide de son propre congé.' using errcode = '42501';
  end if;
  if not v_final and not (app.is_manager_of(v_person.id) and v_row.status = 'REQUESTED') then
    raise exception 'Ce n''est pas à vous de répondre à cette demande.' using errcode = '42501';
  end if;
  if v_row.status not in ('REQUESTED', 'MANAGER_OK') then
    raise exception 'Cette demande a déjà reçu une réponse.' using errcode = '22023';
  end if;
  perform app.check_not_changed(v_row.updated_at, p_expected_updated_at);
  if p_decision = 'REFUSE' then
    if v_note is null then
      raise exception 'Indiquez pourquoi vous refusez.' using errcode = '22023';
    end if;
    update public.leave_requests set status = 'REFUSED', decided_by = auth.uid(), decided_at = now(), decision_note = v_note where id = p_id returning * into v_row;
    return v_row;
  elsif p_decision is distinct from 'ACCEPT' then
    raise exception 'Répondez oui ou non.' using errcode = '22023';
  end if;
  v_days := app.check_leave(v_person, v_type, v_row.start_date, v_row.end_date);
  if not v_final then
    update public.leave_requests set status = 'MANAGER_OK', manager_by = auth.uid(), manager_at = now(), decision_note = v_note where id = p_id returning * into v_row;
    return v_row;
  end if;
  if v_type.category = 'ANNUAL' and not coalesce(p_confirm_balance, false) then
    v_left := app.leave_available(v_person.id, v_row.start_date);
    if v_left is null then
      raise exception 'Le solde de congé de cette personne n''est pas encore relevé.' using errcode = '22023', hint = 'CONFIRM_BALANCE';
    elsif v_left < v_days then
      raise exception 'Il lui reste % jour(s) à prendre à cette date, congés déjà acceptés compris, et la demande en prend %.', replace(trim_scale(v_left)::text, '.', ','), v_days using errcode = '22023', hint = 'CONFIRM_BALANCE';
    end if;
  end if;
  -- Raccourcie par un départ : seuls les jours vus ici sont acceptés, même si le départ est annulé ensuite.
  update public.leave_requests set status = 'APPROVED', departure_end = null, decided_by = auth.uid(), decided_at = now(), decision_note = v_note where id = p_id returning * into v_row;
  perform app.sync_leave_shifts(v_row);
  return v_row;
end;
$$;
comment on function public.decide_leave is 'Premier accord du responsable direct, ou décision des RH (de la direction pour un membre des RH). Refuser demande un motif.';

create or replace function public.cancel_leave(p_id uuid, p_reason text, p_expected_updated_at timestamptz default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.leave_requests := app.lock_leave(p_id);
  v_person public.employees;
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  select e.* into v_person from public.employees e where e.id = v_row.employee_id;
  if v_row.status not in ('REQUESTED', 'MANAGER_OK', 'APPROVED') then
    raise exception 'Cette demande est déjà fermée.' using errcode = '22023';
  end if;
  if not (app.can_decide_leave(v_person) or (v_row.status <> 'APPROVED' and v_row.created_by = auth.uid())) then
    raise exception 'Une absence acceptée, ou notée par quelqu''un d''autre, s''annule auprès des ressources humaines.' using errcode = '42501';
  end if;
  perform app.check_not_changed(v_row.updated_at, p_expected_updated_at);
  if v_reason is null and v_row.status = 'APPROVED' then
    raise exception 'Indiquez pourquoi vous annulez ce congé.' using errcode = '22023';
  end if;
  update public.leave_requests set status = 'CANCELLED', cancelled_by = auth.uid(), cancelled_at = now(), cancel_reason = v_reason where id = p_id returning * into v_row;
  perform app.sync_leave_shifts(v_row);
end;
$$;
comment on function public.cancel_leave is 'Retire sa demande avant la réponse, ou annule un congé accepté (RH, direction) : le planning revient.';

create or replace function public.change_leave_end(p_id uuid, p_end date, p_reason text, p_expected_updated_at timestamptz default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.leave_requests := app.lock_leave(p_id);
  v_person public.employees;
  v_type   public.leave_types;
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  select e.* into v_person from public.employees e where e.id = v_row.employee_id;
  select t.* into v_type from public.leave_types t where t.id = v_row.leave_type_id;
  if not app.can_decide_leave(v_person) then
    raise exception 'La fin d''un congé se change auprès des ressources humaines.' using errcode = '42501';
  end if;
  perform app.check_not_changed(v_row.updated_at, p_expected_updated_at);
  if v_row.status <> 'APPROVED' or p_end is null or p_end < v_row.start_date or p_end = v_row.end_date or v_reason is null then
    raise exception 'Indiquez le nouveau dernier jour d''absence, et le motif.' using errcode = '22023';
  end if;
  if p_end > v_row.end_date then
    if v_type.category in ('ANNUAL', 'FAMILY') then
      raise exception 'Ce congé ne se prolonge pas : notez une nouvelle demande pour les jours en plus.' using errcode = '22023';
    end if;
    -- Maternité : quatre semaines de plus au besoin (code du travail, art. 170).
    if v_type.category = 'MATERNITY' then
      v_type.max_days := v_type.max_days + 28;
    end if;
    perform app.check_leave(v_person, v_type, v_row.start_date, p_end);
    if exists (select 1 from public.leave_requests r where r.employee_id = v_person.id and r.id <> p_id and r.status in ('REQUESTED', 'MANAGER_OK', 'APPROVED')
               and daterange(r.start_date, r.end_date, '[]') && daterange(v_row.end_date + 1, p_end, '[]')) then
      raise exception 'Une autre absence couvre déjà une partie de ces jours.' using errcode = '22023';
    end if;
  end if;
  update public.leave_requests set end_date = p_end, departure_end = null, decided_by = auth.uid(), decided_at = now(), decision_note = v_reason where id = p_id returning * into v_row;
  perform app.sync_leave_shifts(v_row);
end;
$$;
comment on function public.change_leave_end is 'Retour plus tôt que prévu, ou absence prolongée : le planning suit (RH, direction).';

create or replace function public.record_leave_proof(p_id uuid, p_date date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.leave_requests := app.lock_leave(p_id);
begin
  perform app.require_hr(v_row.facility_id, 'hr.manage');
  perform app.check_linked_account();
  if app.is_own_record(v_row.employee_id) then
    raise exception 'Personne ne reçoit son propre justificatif.' using errcode = '42501';
  end if;
  if v_row.status not in ('REQUESTED', 'MANAGER_OK', 'APPROVED') or p_date > app.org_today(v_row.organization_id) or p_date < v_row.created_at::date - 185 then
    raise exception 'Le justificatif se note à la date où vous l''avez reçu, sur une demande ouverte ou acceptée.' using errcode = '22023';
  end if;
  update public.leave_requests set proof_received_on = p_date where id = p_id;
end;
$$;
comment on function public.record_leave_proof is 'Note qu''un justificatif a été reçu (hr.manage) ; jamais ce qu''il dit. Date vide : noté par erreur.';

-- -----------------------------------------------------------------------------
-- Lectures des congés
-- -----------------------------------------------------------------------------
create or replace function public.leaves(p_facility_id uuid, p_from date, p_to date, p_own boolean default false)
returns table (
  id uuid, employee_id uuid, employee_name text, service_name text, type_name text, category text, day_unit text, needs_proof boolean, start_date date, end_date date, days int,
  note text, status text, manager_name text, manager_by_name text, decided_by_name text, decision_note text, cancel_reason text, proof_received_on date,
  created_at timestamptz, created_by_name text, updated_at timestamptz, is_mine boolean, can_answer boolean, is_final boolean, balance numeric, manager_is_me boolean,
  for_direction boolean, can_cancel boolean, can_record_proof boolean, worked_days int)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_view boolean;
begin
  perform app.require_hr(p_facility_id, 'hr.self');
  if p_from is null or p_to is null or p_to < p_from or p_to > p_from + 800 then
    raise exception 'Période illisible.' using errcode = '22023';
  end if;
  v_view := app.has_permission('hr.view', p_facility_id);
  return query
  select r.id, e.id, e.last_name || ' ' || e.first_name, s.name::text, t.name::text, t.category::text, t.day_unit::text, t.needs_proof, r.start_date, r.end_date,
         app.count_leave_days(r.organization_id, t.day_unit, r.start_date, r.end_date), r.note::text, r.status::text, m.first_name || ' ' || m.last_name,
         mp.display_name::text, dp.display_name::text, r.decision_note::text, r.cancel_reason::text, r.proof_received_on, r.created_at, cp.display_name::text, r.updated_at,
         k.mine, k.open and not k.mine and (k.final or (r.status = 'REQUESTED' and app.is_manager_of(e.id))), k.final,
         case when k.open and t.category = 'ANNUAL' then app.leave_available(e.id, r.start_date) end,
         app.is_manager_of(e.id), app.is_hr_member(e), (k.open or r.status = 'APPROVED') and (k.final or (k.open and r.created_by = auth.uid())),
         (k.open or r.status = 'APPROVED') and t.needs_proof and not k.mine and app.current_employee_id() is not null and app.has_permission('hr.manage', p_facility_id),
         -- Pointé pendant l'absence : à vérifier par les RH.
         case when r.status = 'APPROVED' then (select count(distinct (a.clocked_in_at at time zone o.timezone)::date)::int from public.attendances a
           where a.employee_id = e.id and a.status = 'ACTIVE' and (a.clocked_in_at at time zone o.timezone)::date between r.start_date and r.end_date) else 0 end
  from public.leave_requests r join public.employees e on e.id = r.employee_id join public.leave_types t on t.id = r.leave_type_id
  join public.organizations o on o.id = r.organization_id
  cross join lateral (select app.is_own_record(e.id) as mine, app.can_decide_leave(e) as final, r.status in ('REQUESTED', 'MANAGER_OK') as open) k
  left join public.services s on s.id = e.service_id left join public.employees m on m.id = e.manager_id
  left join public.profiles mp on mp.id = r.manager_by left join public.profiles dp on dp.id = r.decided_by left join public.profiles cp on cp.id = r.created_by
  where r.facility_id = p_facility_id and r.start_date <= p_to and r.end_date >= p_from
    and case when p_own then e.id = app.current_employee_id() else e.id is distinct from app.current_employee_id() and (v_view or app.is_manager_of(e.id)) end
  order by k.open desc, r.start_date desc, e.last_name;
end;
$$;
comment on function public.leaves is 'Congés et absences : les siens, ou ceux de son équipe (de tous avec hr.view).';

create or replace function public.leave_preview(p_employee_id uuid, p_type_id uuid, p_start date, p_end date)
returns table (days int, balance numeric, back_on date)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_person public.employees;
  v_type   public.leave_types;
begin
  select e.* into v_person from public.employees e where e.id = coalesce(p_employee_id, app.current_employee_id()) and e.organization_id = app.current_organization_id()
    and app.has_permission('hr.self', e.facility_id) and (e.id = app.current_employee_id() or app.is_manager_of(e.id) or app.has_permission('hr.view', e.facility_id));
  select t.* into v_type from public.leave_types t where t.id = p_type_id and t.organization_id = v_person.organization_id;
  if v_person.id is null or v_type.id is null then
    raise exception 'Ce dossier est introuvable.' using errcode = 'P0002';
  end if;
  days := app.check_leave(v_person, v_type, p_start, p_end);
  balance := case when v_type.category = 'ANNUAL' then app.leave_available(v_person.id, p_start) end;
  -- Premier jour qui n'est ni un dimanche ni un jour férié.
  select min(d::date) into back_on from generate_series(p_end + 1, p_end + 15, interval '1 day') d
  where extract(isodow from d) <> 7 and not app.is_holiday(v_person.organization_id, d::date);
  return next;
end;
$$;
comment on function public.leave_preview is 'Durée d''une absence et solde à cette date, avant d''envoyer la demande.';

create or replace function public.leave_balances_today(p_facility_id uuid, p_own boolean default false)
returns table (employee_id uuid, employee_name text, service_name text, hire_date date, balance numeric, reserved int, as_of date, set_by_name text, reason text, can_set boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date;
  v_view  boolean;
begin
  perform app.require_hr(p_facility_id, 'hr.self');
  v_today := app.org_today(app.current_organization_id());
  v_view := app.has_permission('hr.view', p_facility_id);
  return query
  select e.id, e.last_name || ' ' || e.first_name, s.name::text, e.hire_date, app.leave_balance(e.id, v_today),
         (select coalesce(sum(app.count_leave_days(r.organization_id, t.day_unit, greatest(r.start_date, v_today + 1), r.end_date)), 0)::int from public.leave_requests r join public.leave_types t on t.id = r.leave_type_id
          where r.employee_id = e.id and r.status = 'APPROVED' and t.category = 'ANNUAL' and r.end_date > v_today), b.as_of, p.display_name::text, b.reason::text,
         app.has_permission('hr.manage', p_facility_id) and app.current_employee_id() is not null and not app.is_own_record(e.id)
  from public.employees e left join public.services s on s.id = e.service_id
  left join lateral (select x.* from public.leave_balances x where x.employee_id = e.id and x.as_of >= e.hire_date order by x.created_at desc limit 1) b on true
  left join public.profiles p on p.id = b.created_by
  where e.facility_id = p_facility_id and not app.is_gone(e.departure_date, e.organization_id) and app.is_salaried(e.id, v_today)
    and case when p_own then e.id = app.current_employee_id() else v_view or app.is_manager_of(e.id) end
  order by e.last_name, e.first_name;
end;
$$;
comment on function public.leave_balances_today is 'Soldes de congé du jour : le sien, ou ceux de son équipe (de tous avec hr.view). Vide : à relever par les RH.';

create or replace function public.absences(p_facility_id uuid, p_from date, p_to date)
returns table (employee_id uuid, start_date date, end_date date)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.require_hr(p_facility_id, 'hr.self');
  if p_from is null or p_to is null or p_to < p_from or p_to > p_from + 41 then
    raise exception 'Période illisible : six semaines au plus.' using errcode = '22023';
  end if;
  -- Bornées à la période demandée : la durée entière trahirait la raison. Au-delà de deux mois en arrière, chacun ne voit que ses agents et lui-même.
  return query select r.employee_id, greatest(r.start_date, k.first), least(r.end_date, p_to) from public.leave_requests r
  cross join lateral (select case when r.employee_id = app.current_employee_id() or app.is_manager_of(r.employee_id) or app.has_permission('hr.view', p_facility_id) then p_from
                                  else greatest(p_from, app.org_today(r.organization_id) - 60) end as first) k
  where r.facility_id = p_facility_id and r.status = 'APPROVED' and r.start_date <= p_to and r.end_date >= k.first and k.first <= p_to;
end;
$$;
comment on function public.absences is 'Qui est absent, pour le planning commun : jamais la raison.';

-- -----------------------------------------------------------------------------
-- Heures supplémentaires
-- -----------------------------------------------------------------------------
-- Minutes d'une semaine (lundi 0 h à dimanche 24 h) : les quarante premières heures sont normales, les suivantes se majorent dans l'ordre où elles sont faites
-- (code du travail, art. 147) : nuit de 21 h à 5 h 50 %, dimanche ou férié 50 %, les deux 100 %, sinon 12 % jusqu'à la 48e heure et 35 % après.
create or replace function app.overtime_minutes(p_employees uuid[], p_monday date)
returns table (employee_id uuid, worked int, m12 int, m35 int, m50_day int, m50_night int, m100 int, unfinished boolean)
language sql
stable
set search_path = ''
as $$
  with people as (
    select e.id, e.organization_id, o.timezone as tz from public.employees e join public.organizations o on o.id = e.organization_id where e.id = any (p_employees)
  ), presences as (
    -- Une présence en cours à la fin de la semaine d'avant peut déborder sur celle-ci.
    select a.id, a.employee_id, a.clocked_in_at as t1, a.clocked_out_at as t2, p.organization_id, p.tz
    from public.attendances a join people p on p.id = a.employee_id
    where a.status = 'ACTIVE' and a.clocked_in_at < (p_monday + 7)::timestamp at time zone p.tz and coalesce(a.clocked_out_at, a.clocked_in_at + interval '30 hours') >= p_monday::timestamp at time zone p.tz
  ), counted as (
    -- Même temps de travail que l'écran des présences, pause comprise.
    select r.attendance_id, sum(r.worked_minutes)::int as minutes from app.attendance_rows(p_employees, p_monday - 3, p_monday + 8) r where r.attendance_id is not null group by 1
  ), minutes as (
    select x.employee_id, x.organization_id, (d.at at time zone x.tz) as local_at, d.at
    from (select p.*, floor(extract(epoch from p.t2 - p.t1) / 60)::int as total, coalesce(c.minutes, 0) as net from presences p left join counted c on c.attendance_id = p.id where p.t2 is not null) x
    cross join lateral (select x.t1 + make_interval(mins => n) as at from generate_series(0, x.total - 1) n
                        -- La pause se place au milieu de la présence.
                        where n < x.net / 2 or n >= x.net / 2 + (x.total - x.net)) d
    where (d.at at time zone x.tz)::date between p_monday and p_monday + 6
  ), ranked as (
    select m.*, row_number() over (partition by m.employee_id order by m.at) as n,
           m.local_at::time >= time '21:00' or m.local_at::time < time '05:00' as night, h.off
    from minutes m join (select p.organization_id, d::date as day, extract(isodow from d) = 7 or app.is_holiday(p.organization_id, d::date) as off
                         from (select distinct organization_id from people) p cross join generate_series(p_monday, p_monday + 6, interval '1 day') d) h
      on h.organization_id = m.organization_id and h.day = m.local_at::date
  )
  select p.id, count(r.n)::int, (count(*) filter (where r.n > 2400 and r.n <= 2880 and not r.night and not r.off))::int, (count(*) filter (where r.n > 2880 and not r.night and not r.off))::int,
         (count(*) filter (where r.n > 2400 and not r.night and r.off))::int, (count(*) filter (where r.n > 2400 and r.night and not r.off))::int,
         (count(*) filter (where r.n > 2400 and r.night and r.off))::int,
         exists (select 1 from presences x where x.employee_id = p.id and x.t2 is null)
  from people p left join ranked r on r.employee_id = p.id group by p.id
$$;

create or replace function app.can_decide_overtime(p_person public.employees)
returns boolean language sql stable set search_path = '' as $$
  select app.current_employee_id() is not null and not app.is_own_record(p_person.id) and (app.has_permission('hr.manage', p_person.facility_id) or app.is_manager_of(p_person.id))
$$;

create or replace function public.team_overtime(p_facility_id uuid, p_monday date)
returns table (
  employee_id uuid, employee_name text, service_name text, worked int, minutes_12 int, minutes_35 int, minutes_50_day int, minutes_50_night int, minutes_100 int, total int,
  unfinished boolean, state text, decided_total int, decided_by_name text, decision_note text, year_minutes int, can_decide boolean, decided_version timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_view boolean;
  v_ids  uuid[];
begin
  perform app.require_hr(p_facility_id, 'hr.self');
  if p_monday is null or extract(isodow from p_monday) <> 1 then
    raise exception 'Choisissez une semaine.' using errcode = '22023';
  end if;
  v_view := app.has_permission('hr.view', p_facility_id);
  select array_agg(e.id) into v_ids from public.employees e
  where e.facility_id = p_facility_id and (v_view or app.is_manager_of(e.id)) and exists (select 1 from generate_series(0, 6) n where app.is_salaried(e.id, p_monday + n));
  return query
  select e.id, e.last_name || ' ' || e.first_name, s.name::text, o.worked, o.m12, o.m35, o.m50_day, o.m50_night, o.m100, k.total, o.unfinished,
         case when w.id is null then case when k.total = 0 then 'NONE' when p_monday + 7 > app.org_today(e.organization_id) then 'RUNNING' else 'TO_DECIDE' end
              when (w.worked_minutes, w.minutes_12, w.minutes_35, w.minutes_50_day, w.minutes_50_night, w.minutes_100) is distinct from (o.worked, o.m12, o.m35, o.m50_day, o.m50_night, o.m100) then 'CHANGED'
              else w.status::text end,
         w.minutes_12 + w.minutes_35 + w.minutes_50_day + w.minutes_50_night + w.minutes_100, p.display_name::text, w.decision_note::text,
         (select coalesce(sum(y.minutes_12 + y.minutes_35 + y.minutes_50_day + y.minutes_50_night + y.minutes_100), 0)::int from public.overtime_weeks y
          where y.employee_id = e.id and y.status = 'APPROVED' and y.week_start <> p_monday and extract(isoyear from y.week_start) = extract(isoyear from p_monday)),
         app.can_decide_overtime(e) and p_monday + 7 <= app.org_today(e.organization_id) and (p_monday >= app.org_today(e.organization_id) - 100 or w.id is not null), w.updated_at
  from app.overtime_minutes(coalesce(v_ids, '{}'), p_monday) o join public.employees e on e.id = o.employee_id
  cross join lateral (select o.m12 + o.m35 + o.m50_day + o.m50_night + o.m100 as total) k
  left join public.services s on s.id = e.service_id left join public.overtime_weeks w on w.employee_id = e.id and w.week_start = p_monday left join public.profiles p on p.id = w.decided_by
  where k.total > 0 or w.id is not null or o.unfinished
  order by e.last_name, e.first_name;
end;
$$;
comment on function public.team_overtime is 'Heures supplémentaires d''une semaine, calculées sur les pointages, avec la décision : son équipe, ou tous avec hr.view.';

create or replace function public.decide_overtime(p_employee_id uuid, p_monday date, p_decision text, p_note text, p_minutes int[], p_expected_updated_at timestamptz default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person public.employees := app.lock_leave_person(p_employee_id);
  v_note   text := app.optional_text(p_note, 300, 'Motif');
  v_row    public.overtime_weeks;
  o        record;
begin
  if not app.can_decide_overtime(v_person) then
    raise exception 'Le responsable direct ou les ressources humaines répondent, jamais l''agent lui-même.' using errcode = '42501';
  end if;
  select w.* into v_row from public.overtime_weeks w where w.employee_id = p_employee_id and w.week_start = p_monday for update;
  if p_monday is null or extract(isodow from p_monday) <> 1 or p_monday + 7 > app.org_today(v_person.organization_id) or (p_monday < app.org_today(v_person.organization_id) - 100 and v_row.id is null) then
    raise exception 'Répondez une fois la semaine finie, dans les trois mois.' using errcode = '22023';
  end if;
  if p_decision is null or p_decision not in ('ACCEPT', 'REFUSE') or (p_decision = 'REFUSE' and v_note is null) then
    raise exception 'Répondez oui ou non ; un refus demande un motif.' using errcode = '22023';
  end if;
  select x.* into o from app.overtime_minutes(array[p_employee_id], p_monday) x;
  if o.unfinished then
    raise exception 'Un départ n''est pas noté cette semaine-là : corrigez-le d''abord dans « Présences ».' using errcode = '22023';
  end if;
  -- Ce que l'écran montrait, taux par taux, et la réponse déjà donnée.
  if array[o.m12, o.m35, o.m50_day, o.m50_night, o.m100] is distinct from p_minutes or v_row.updated_at is distinct from p_expected_updated_at then
    raise exception 'Les heures ou la réponse ont changé entre-temps. Rechargez la page, puis recommencez.' using errcode = '40001';
  end if;
  if not exists (select 1 from generate_series(0, 6) n where app.is_salaried(p_employee_id, p_monday + n)) then
    raise exception 'Les heures supplémentaires concernent les salariés en CDI ou en CDD.' using errcode = '22023';
  end if;
  insert into public.overtime_weeks (organization_id, facility_id, employee_id, week_start, worked_minutes, minutes_12, minutes_35, minutes_50_day, minutes_50_night, minutes_100, status, decision_note, decided_by)
  values (v_person.organization_id, v_person.facility_id, p_employee_id, p_monday, o.worked, o.m12, o.m35, o.m50_day, o.m50_night, o.m100,
          case p_decision when 'ACCEPT' then 'APPROVED' else 'REFUSED' end, v_note, auth.uid())
  on conflict (employee_id, week_start) do update set worked_minutes = excluded.worked_minutes, minutes_12 = excluded.minutes_12, minutes_35 = excluded.minutes_35,
    minutes_50_day = excluded.minutes_50_day, minutes_50_night = excluded.minutes_50_night, minutes_100 = excluded.minutes_100, status = excluded.status,
    decision_note = excluded.decision_note, decided_by = excluded.decided_by, decided_at = now();
end;
$$;
comment on function public.decide_overtime is 'Accepte ou refuse les heures supplémentaires d''une semaine finie : responsable direct ou RH, jamais les siennes.';

-- -----------------------------------------------------------------------------
-- Types et jours fériés de départ
-- -----------------------------------------------------------------------------
create or replace function app.install_leave(p_org uuid)
returns void
language sql
set search_path = ''
as $$
  insert into public.leave_types (organization_id, category, name, day_unit, max_days, needs_proof)
  select p_org, v.category, v.name, v.unit, v.days, v.proof
  from (values ('ANNUAL', 'Congé annuel', 'WORKING', null::int, false), ('MATERNITY', 'Congé de maternité', 'CALENDAR', 98, true), ('SICK', 'Maladie', 'CALENDAR', null, true), ('WORK_ACCIDENT', 'Accident du travail', 'CALENDAR', null, true),
               ('FAMILY', 'Mariage de l''agent', 'WORKING', 3, true), ('FAMILY', 'Naissance d''un enfant', 'WORKING', 3, true),
               ('FAMILY', 'Décès du conjoint, d''un parent ou d''un enfant', 'WORKING', 3, true), ('FAMILY', 'Décès d''un frère, d''une sœur ou d''un beau-parent', 'WORKING', 2, true),
               ('FAMILY', 'Mariage d''un enfant, d''un frère ou d''une sœur', 'WORKING', 1, true), ('UNPAID', 'Congé sans solde', 'CALENDAR', null, false),
               ('UNJUSTIFIED', 'Absence non justifiée', 'CALENDAR', null, false), ('SUSPENSION', 'Mise à pied', 'CALENDAR', null, false)) as v (category, name, unit, days, proof)
  on conflict do nothing;
  select app.install_holidays(p_org, y) from generate_series(extract(year from app.org_today(p_org))::int, extract(year from app.org_today(p_org))::int + 1) y;
$$;
select app.install_leave(o.id) from public.organizations o;

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace
      and p.proname in ('easter', 'install_holidays', 'is_holiday', 'count_leave_days', 'is_salaried', 'leave_earned', 'leave_balance', 'leave_available', 'check_linked_account', 'is_hr_member', 'release_leave_shift', 'install_next_holidays', 'can_decide_leave', 'lock_leave_person', 'lock_leave',
                        'sync_leave_shifts', 'check_shift_leave', 'clear_leave_after_departure', 'check_leave', 'overtime_minutes', 'can_decide_overtime', 'install_leave')
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  for f in
    select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('prepare_holidays', 'save_holiday', 'save_leave_type', 'set_leave_balance', 'request_leave', 'decide_leave', 'cancel_leave', 'change_leave_end', 'record_leave_proof',
                        'leaves', 'leave_preview', 'leave_balances_today', 'absences', 'team_overtime', 'decide_overtime')
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
