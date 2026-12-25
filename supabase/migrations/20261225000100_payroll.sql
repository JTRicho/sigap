-- =============================================================================
-- Ressources humaines (4e tranche) : calcul de la paie, éléments du mois, validation, bulletins.
--   * Une paie par établissement et par mois, l'une après l'autre : les RH la préparent, le directeur financier la valide, jamais la même personne.
--   * SIGAP calcule tout depuis les contrats, les pointages, les absences et les heures supplémentaires acceptées ; les RH n'ajoutent que des éléments du mois.
--   * Une paie validée ne bouge plus : ce qui change après coup revient tout seul en régularisation dans la paie suivante (douze mois en arrière).
--   * Les taux portent un mois de début ; un nouveau taux ne touche jamais une paie validée.
--   * Un prestataire présente ses factures : il n'a pas de bulletin.
-- Toute écriture passe par les fonctions de ce fichier.
-- =============================================================================

insert into public.permissions (code, module, action, description) values
  ('hr.prepare_payroll',  'hr', 'prepare_payroll',  'Préparer la paie, choisir le taux des accidents du travail'),
  ('hr.validate_payroll', 'hr', 'validate_payroll', 'Valider la paie ou la renvoyer, régler les taux');

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values ('RH', 'hr.prepare_payroll'), ('DIRECTEUR_FINANCIER', 'hr.validate_payroll')) as v (role_code, perm)
join public.roles r on r.code = v.role_code
join public.permissions p on p.code = v.perm;

insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix)
select s.organization_id, s.facility_id, 'PAYSLIP', 'BUL' from public.numbering_sequences s where s.document_type = 'EMPLOYEE';

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.payroll_rates (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  -- Premier mois de paie où ces taux s'appliquent.
  effective_month date         not null check (extract(day from effective_month) = 1),
  -- En pour cent du brut.
  cnss_employee   numeric(5,2) not null check (cnss_employee between 0 and 50),
  cnss_employer   numeric(5,2) not null check (cnss_employer between 0 and 50),
  cnss_family     numeric(5,2) not null check (cnss_family between 0 and 50),
  -- Vide tant que les RH ne l'ont pas choisi : aucune paie ne se calcule sans lui.
  cnss_accident   numeric(5,2) check (cnss_accident between 1 and 4),
  -- En pour cent de la base de l'impôt.
  vps             numeric(5,2) not null check (vps between 0 and 50),
  -- Tranches de l'impôt : [{"up_to": 60000, "rate": 0}, …, {"up_to": null, "rate": 30}].
  its_brackets    jsonb        not null,
  -- Redevance audiovisuelle, retenue en mars et en juin ; pas en dessous du seuil.
  tv_fee_march    int          not null check (tv_fee_march between 0 and 100000),
  tv_fee_june     int          not null check (tv_fee_june between 0 and 100000),
  tv_fee_above    int          not null check (tv_fee_above between 0 and 10000000),
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint payroll_rates_unique unique (organization_id, effective_month)
);
comment on table public.payroll_rates is 'Taux de la paie, datés : cotisations, impôt sur les salaires, redevance, VPS.';

create table public.payroll_runs (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  month           date         not null check (extract(day from month) = 1),
  status          varchar(10)  not null default 'DRAFT' check (status in ('DRAFT', 'SUBMITTED', 'VALIDATED', 'CANCELLED')),
  -- Toutes les personnes qui ont calculé, complété ou envoyé cette paie : aucune ne la valide.
  prepared_by     uuid[]       not null default '{}',
  calculated_at   timestamptz,
  submitted_by    uuid         references public.profiles (id),
  submitted_at    timestamptz,
  validated_by    uuid         references public.profiles (id),
  validated_at    timestamptz,
  -- Motif du dernier renvoi aux RH.
  return_note     varchar(300),
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint payroll_runs_same_facility unique (id, facility_id),
  constraint payroll_runs_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint payroll_runs_submitted check (num_nonnulls(submitted_by, submitted_at) = case when status in ('SUBMITTED', 'VALIDATED') then 2 else 0 end),
  constraint payroll_runs_validated check (num_nonnulls(validated_by, validated_at) = case status when 'VALIDATED' then 2 else 0 end),
  constraint payroll_runs_two_people check (validated_by is null or not validated_by = any (prepared_by))
);
comment on table public.payroll_runs is 'Paie d''un mois : en préparation, envoyée, validée.';
create unique index payroll_runs_one_per_month on public.payroll_runs (facility_id, month) where status <> 'CANCELLED';
create unique index payroll_runs_one_open on public.payroll_runs (facility_id) where status in ('DRAFT', 'SUBMITTED');
create index payroll_runs_submitted_idx on public.payroll_runs (submitted_by);
create index payroll_runs_validated_idx on public.payroll_runs (validated_by);

create table public.payroll_inputs (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  run_id          uuid         not null,
  employee_id     uuid         not null,
  -- BONUS et ADJUSTMENT (en plus ou en moins) entrent dans le brut ; BENEFIT, avantage en nature, est imposé mais pas versé ;
  -- REIMBURSEMENT s'ajoute au net sans impôt ; DEDUCTION se retire du net.
  kind            varchar(13)  not null check (kind in ('BONUS', 'ADJUSTMENT', 'BENEFIT', 'REIMBURSEMENT', 'DEDUCTION')),
  label           varchar(100) not null check (btrim(label) <> ''),
  amount          bigint       not null check (abs(amount) between 1 and 100000000 and (amount > 0 or kind = 'ADJUSTMENT')),
  removed_at      timestamptz,
  created_at      timestamptz  not null default clock_timestamp(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint payroll_inputs_run foreign key (run_id, facility_id) references public.payroll_runs (id, facility_id),
  constraint payroll_inputs_employee foreign key (employee_id, facility_id) references public.employees (id, facility_id),
  constraint payroll_inputs_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.payroll_inputs is 'Éléments d''un mois ajoutés par les RH : prime, régularisation, avantage en nature, remboursement, retenue.';
create index payroll_inputs_run_idx on public.payroll_inputs (run_id, employee_id);
create index payroll_inputs_employee_idx on public.payroll_inputs (employee_id);

create table public.payslips (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  run_id          uuid         not null,
  employee_id     uuid         not null,
  month           date         not null,
  -- Donné à la validation.
  payslip_number  varchar(30),
  -- Tout le calcul : identité recopiée, lignes, totaux, heures supplémentaires payées.
  data            jsonb        not null,
  gross           bigint       not null generated always as ((data ->> 'gross')::bigint) stored,
  net             bigint       not null generated always as ((data ->> 'net')::bigint) stored,
  employer_cost   bigint       not null generated always as ((data ->> 'employer_total')::bigint) stored,
  -- Ce que les RH doivent regarder : [{"code", "blocking", "detail"}].
  issues          jsonb        not null default '[]',
  validated_at    timestamptz,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint payslips_unique unique (run_id, employee_id),
  constraint payslips_number_unique unique (organization_id, payslip_number),
  constraint payslips_run foreign key (run_id, facility_id) references public.payroll_runs (id, facility_id),
  constraint payslips_employee foreign key (employee_id, facility_id) references public.employees (id, facility_id),
  constraint payslips_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint payslips_validated check ((payslip_number is null) = (validated_at is null) and (validated_at is null or net >= 0))
);
comment on table public.payslips is 'Bulletins de paie ; définitifs une fois la paie validée.';
create index payslips_employee_idx on public.payslips (employee_id, month desc);

-- Une paie validée ne se modifie pas ; un brouillon se recalcule et s'abandonne.
create or replace function app.guard_payroll()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'TRUNCATE' or (tg_op = 'DELETE' and tg_table_name <> 'payslips') then
    raise exception 'Une paie ne s''efface pas.' using errcode = '22023';
  end if;
  if (tg_table_name = 'payslips' and to_jsonb(old) ->> 'validated_at' is not null)
     or (tg_table_name = 'payroll_runs' and to_jsonb(old) ->> 'status' in ('VALIDATED', 'CANCELLED')) then
    raise exception 'Une paie validée ne se modifie pas : la correction va dans la paie suivante.' using errcode = '22023';
  end if;
  return coalesce(new, old);
end;
$$;

-- Un élément ou un bulletin n'entre que dans une paie en préparation.
create or replace function app.guard_payroll_content()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select r.status from public.payroll_runs r where r.id = new.run_id) <> 'DRAFT' then
    raise exception 'Cette paie n''est plus en préparation.' using errcode = '22023';
  end if;
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['payroll_rates', 'payroll_runs', 'payroll_inputs', 'payslips'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create trigger set_created_by before insert on public.%I for each row execute function app.set_created_by()', t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function app.set_updated_at()', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit_row(''hr'')', t);
    execute format('create trigger guard_change before update or delete on public.%I for each row execute function app.guard_payroll()', t);
    execute format('create trigger guard_truncate before truncate on public.%I for each statement execute function app.guard_payroll()', t);
  end loop;
  create trigger guard_content before insert on public.payslips for each row execute function app.guard_payroll_content();
  create trigger guard_content before insert or update on public.payroll_inputs for each row execute function app.guard_payroll_content();
end;
$$;

create policy payroll_rates_select on public.payroll_rates for select to authenticated
  using (organization_id = (select app.current_organization_id()) and (select app.has_scoped_permission('hr.view_salary', null)));
create policy payroll_runs_select on public.payroll_runs for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('hr.view_salary', facility_id));
create policy payroll_inputs_select on public.payroll_inputs for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('hr.view_salary', facility_id));
-- L'agent lit ses bulletins validés, pas un calcul en cours.
create policy payslips_select on public.payslips for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (app.has_permission('hr.view_salary', facility_id) or (validated_at is not null and employee_id = (select app.current_employee_id()))));

-- -----------------------------------------------------------------------------
-- Taux
-- -----------------------------------------------------------------------------
create or replace function app.payroll_rates_at(p_org uuid, p_month date)
returns public.payroll_rates language sql stable set search_path = '' as $$
  select r.* from public.payroll_rates r where r.organization_id = p_org and r.effective_month <= p_month order by r.effective_month desc limit 1
$$;

create or replace function app.income_tax(p_brackets jsonb, p_base bigint)
returns bigint language sql immutable set search_path = '' as $$
  select coalesce(round(sum(greatest(0, least(p_base, coalesce(k.up_to, p_base)) - k.above) * k.rate / 100)), 0)::bigint
  from (select (b ->> 'up_to')::bigint as up_to, (b ->> 'rate')::numeric as rate, coalesce(lag((b ->> 'up_to')::bigint) over (order by n), 0) as above
        from jsonb_array_elements(p_brackets) with ordinality x (b, n)) k
$$;

-- Ligne de taux du mois choisi, copiée de la précédente si elle n'existe pas encore.
-- p_filling : le taux des accidents n'avait jamais été choisi, donc seul un mois payé avant la ligne suivante pourrait en dépendre.
create or replace function app.prepare_rates(p_org uuid, p_month date, p_filling boolean default false)
returns public.payroll_rates
language plpgsql
set search_path = ''
as $$
declare
  v_row  public.payroll_rates;
  v_next date;
begin
  if p_month is null or extract(day from p_month) <> 1 or p_month > app.org_today(p_org) + 366 or p_month < app.org_today(p_org) - 366 then
    raise exception 'Choisissez le mois à partir duquel ces taux s''appliquent.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('payroll-rates:' || p_org::text, 0));
  v_row := app.payroll_rates_at(p_org, p_month);
  if p_filling and v_row.cnss_accident is null then
    select min(r.effective_month) into v_next from public.payroll_rates r where r.organization_id = p_org and r.effective_month > p_month;
  end if;
  if exists (select 1 from public.payroll_runs r where r.organization_id = p_org and r.status = 'VALIDATED' and r.month >= p_month and r.month < coalesce(v_next, 'infinity')) then
    raise exception 'Une paie est déjà validée pour ce mois ou un mois plus tard : choisissez un mois suivant.' using errcode = '22023';
  end if;
  if v_row.id is null then
    raise exception 'Aucun taux n''est installé pour ce mois.' using errcode = 'P0002';
  end if;
  if v_row.effective_month <> p_month then
    v_row.id := gen_random_uuid();
    v_row.effective_month := p_month;
    v_row.created_at := now();
    v_row.created_by := auth.uid();
    v_row.updated_at := now();
    v_row.updated_by := null;
    insert into public.payroll_rates select v_row.*;
  end if;
  return v_row;
end;
$$;

-- Change des taux à partir d'un mois. Les mois déjà réglés plus loin suivent, taux par taux, jusqu'au premier qui en avait choisi un autre : sinon l'ancien reviendrait tout seul.
create or replace function app.apply_rates(p_from public.payroll_rates, p_values jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_left jsonb := p_values;
  r      public.payroll_rates;
begin
  for r in select x.* from public.payroll_rates x where x.organization_id = p_from.organization_id and x.effective_month >= p_from.effective_month order by x.effective_month loop
    select coalesce(jsonb_object_agg(k.key, k.value), '{}') into v_left from jsonb_each(v_left) k where to_jsonb(r) -> k.key is not distinct from to_jsonb(p_from) -> k.key;
    exit when v_left = '{}';
    update public.payroll_rates x set cnss_employee = n.cnss_employee, cnss_employer = n.cnss_employer, cnss_family = n.cnss_family, cnss_accident = n.cnss_accident, vps = n.vps,
      its_brackets = n.its_brackets, tv_fee_march = n.tv_fee_march, tv_fee_june = n.tv_fee_june, tv_fee_above = n.tv_fee_above
    from jsonb_populate_record(r, v_left) n where x.id = r.id;
  end loop;
end;
$$;

create or replace function public.set_accident_rate(p_month date, p_rate numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
  v_row public.payroll_rates;
begin
  if auth.uid() is null or v_org is null or not app.has_org_permission('hr.prepare_payroll') then
    raise exception 'Seules les ressources humaines de toute l''organisation choisissent ce taux.' using errcode = '42501';
  end if;
  if p_rate is null or p_rate not between 1 and 4 or p_rate <> round(p_rate, 2) then
    raise exception 'Le taux des accidents du travail se situe entre 1 et 4 %%.' using errcode = '22023';
  end if;
  perform app.check_linked_account();
  v_row := app.prepare_rates(v_org, p_month, true);
  perform app.apply_rates(v_row, jsonb_build_object('cnss_accident', p_rate));
end;
$$;
comment on function public.set_accident_rate is 'Choisit le taux CNSS des accidents du travail à partir d''un mois (hr.prepare_payroll, toute l''organisation).';

create or replace function public.save_payroll_rates(p_month date, p_values jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.current_organization_id();
  v_row  public.payroll_rates;
  v_last bigint := 0;
  v_rate numeric;
  b      jsonb;
  n      int := 0;
begin
  if auth.uid() is null or v_org is null or not app.has_org_permission('hr.validate_payroll') then
    raise exception 'Seul le directeur financier de toute l''organisation règle ces taux.' using errcode = '42501';
  end if;
  perform app.check_linked_account();
  if jsonb_typeof(p_values -> 'its_brackets') is distinct from 'array' or jsonb_array_length(p_values -> 'its_brackets') not between 1 and 12 then
    raise exception 'Indiquez les tranches de l''impôt.' using errcode = '22023';
  end if;
  begin
    for b in select x from jsonb_array_elements(p_values -> 'its_brackets') x loop
      n := n + 1;
      v_rate := (b ->> 'rate')::numeric;
      if v_rate is null or v_rate not between 0 and 100
         or (n < jsonb_array_length(p_values -> 'its_brackets')) <> (b ->> 'up_to' is not null) or (b ->> 'up_to')::bigint <= v_last then
        raise exception 'Les tranches de l''impôt montent, et la dernière n''a pas de limite.' using errcode = '22023';
      end if;
      v_last := (b ->> 'up_to')::bigint;
    end loop;
    v_row := app.prepare_rates(v_org, p_month);
    perform app.apply_rates(v_row, (select jsonb_object_agg(k, p_values -> k) from unnest(array['cnss_employee', 'cnss_employer', 'cnss_family', 'vps', 'tv_fee_march', 'tv_fee_june', 'tv_fee_above']) k)
      || jsonb_build_object('its_brackets', (select jsonb_agg(jsonb_build_object('up_to', (x ->> 'up_to')::bigint, 'rate', (x ->> 'rate')::numeric) order by k)
                                             from jsonb_array_elements(p_values -> 'its_brackets') with ordinality y (x, k))));
  exception when invalid_text_representation or numeric_value_out_of_range or check_violation or not_null_violation then
    raise exception 'Un taux est vide ou illisible.' using errcode = '22023';
  end;
end;
$$;
comment on function public.save_payroll_rates is 'Règle les taux de la paie à partir d''un mois jamais encore payé (hr.validate_payroll, toute l''organisation).';

-- -----------------------------------------------------------------------------
-- Heures supplémentaires, en plus rapide : la paie les relit pour tout le personnel
-- -----------------------------------------------------------------------------
-- Même résultat que la version d'avant, qui parcourait chaque minute : ici, chaque présence se coupe seulement à minuit, 5 h, 21 h et à la pause.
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
  ), bands as (
    -- Les vingt et une tranches de la semaine : nuit jusqu'à 5 h, jour, nuit à partir de 21 h.
    select x.organization_id, (d.day + b.h1) at time zone x.tz as t1, case when b.h2 is null then (d.day + 1)::timestamp at time zone x.tz else (d.day + b.h2) at time zone x.tz end as t2, b.h1 <> time '05:00' as night,
           extract(isodow from d.day) = 7 or app.is_holiday(x.organization_id, d.day) as off
    from (select distinct organization_id, tz from people) x cross join (select p_monday + n as day from generate_series(0, 6) n) d
    cross join (values (time '00:00', time '05:00'), (time '05:00', time '21:00'), (time '21:00', null)) b (h1, h2)
  ), pieces as (
    select x.employee_id, x.t1 as came_at, k.first, k.last - k.first as minutes, b.night, b.off
    from (select p.*, floor(extract(epoch from p.t2 - p.t1) / 60)::int as total, coalesce(c.minutes, 0) as net from presences p left join counted c on c.attendance_id = p.id where p.t2 is not null) x
    -- La pause se place au milieu de la présence.
    cross join lateral (values (0, x.net / 2), (x.net / 2 + (x.total - x.net), x.total)) h (first, last)
    join bands b on b.organization_id = x.organization_id and b.t1 < x.t2 and b.t2 > x.t1
    -- Une minute appartient à la tranche où elle commence.
    cross join lateral (select greatest(h.first, ceil(extract(epoch from b.t1 - x.t1) / 60)::int) as first, least(h.last, ceil(extract(epoch from b.t2 - x.t1) / 60)::int) as last) k
    where k.last > k.first
  ), summed as (
    select m.*, sum(m.minutes) over (partition by m.employee_id order by m.came_at, m.first) as upto from pieces m
  ), split as (
    -- Part de chaque morceau après la 40e heure de la semaine, puis après la 48e.
    select s.*, least(s.minutes, greatest(0, s.upto - 2400)) as over_40, least(s.minutes, greatest(0, s.upto - 2880)) as over_48 from summed s
  )
  select p.id, coalesce(sum(s.minutes), 0)::int, coalesce(sum(s.over_40 - s.over_48) filter (where not s.night and not s.off), 0)::int, coalesce(sum(s.over_48) filter (where not s.night and not s.off), 0)::int,
         coalesce(sum(s.over_40) filter (where not s.night and s.off), 0)::int, coalesce(sum(s.over_40) filter (where s.night and not s.off), 0)::int, coalesce(sum(s.over_40) filter (where s.night and s.off), 0)::int,
         exists (select 1 from presences x where x.employee_id = p.id and x.t2 is null)
  from people p left join split s on s.employee_id = p.id group by p.id
$$;

-- -----------------------------------------------------------------------------
-- Calcul
-- -----------------------------------------------------------------------------
-- Part du salaire maintenue un jour de maladie (convention collective générale) : selon l'ancienneté au début de l'arrêt et les jours de maladie des douze derniers mois.
create or replace function app.sick_pay(p_person public.employees, p_start date, p_day date)
returns numeric
language sql
stable
set search_path = ''
as $$
  select case
    -- Moins d'un an : la durée du préavis, puis rien.
    when p_start < h.hired_on + interval '1 year'
      then case when k.days <= case (select x.category from public.positions x where x.id = h.position_id) when 'WORKER' then 30 else 90 end then 1 else 0 end
    when p_start < h.hired_on + interval '5 years' then case when k.days <= 90 then 1 when k.days <= 180 then 0.5 else 0 end
    else case when k.days <= 180 then 1 else 0 end end
  from (select coalesce(sum(least(r.end_date, p_day) - greatest(r.start_date, (p_day - interval '1 year')::date + 1) + 1), 0) as days
        from public.leave_requests r join public.leave_types t on t.id = r.leave_type_id
        where r.employee_id = p_person.id and r.status = 'APPROVED' and t.category = 'SICK' and r.start_date <= p_day and r.end_date > (p_day - interval '1 year')::date) k
  -- Embauche et poste de ce jour-là : un retour ou un changement de poste ne refait pas les arrêts d'avant.
  cross join lateral (select
    case when p_start >= p_person.hire_date then p_person.hire_date
         else coalesce((select x.event_date from public.employee_history x where x.employee_id = p_person.id and x.event in ('HIRED', 'HIRE_DATE', 'RETURN') and x.event_date <= p_start
                        order by x.created_at desc limit 1), p_person.hire_date) end as hired_on,
    coalesce((select x.position_id from (
                -- Une date d'embauche corrigée ensuite vaut aussi pour le premier poste.
                select y.position_id, y.created_at, case y.event when 'ASSIGNMENT' then y.event_date else coalesce((
                  select c.event_date from public.employee_history c where c.employee_id = y.employee_id and c.event = 'HIRE_DATE' and c.created_at > y.created_at
                    and not exists (select 1 from public.employee_history b where b.employee_id = y.employee_id and b.event = 'RETURN' and b.created_at > y.created_at and b.created_at < c.created_at)
                  order by c.created_at desc limit 1), y.event_date) end as day
                from public.employee_history y where y.employee_id = p_person.id and y.event in ('HIRED', 'ASSIGNMENT', 'RETURN')) x
              order by x.day <= p_start desc, case when x.day <= p_start then x.day end desc, x.day, x.created_at desc limit 1), p_person.position_id) as position_id) h
$$;

create or replace function app.payroll_line(p_kind text, p_code text, p_label text, p_amount bigint, p_base numeric default null, p_rate numeric default null, p_quantity numeric default null, p_month date default null)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('kind', p_kind, 'code', p_code, 'label', p_label, 'amount', p_amount, 'base', p_base, 'rate', p_rate, 'quantity', p_quantity, 'month', p_month))
$$;

create or replace function app.month_name(p_month date)
returns text language sql immutable set search_path = '' as $$
  select (array['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'])[extract(month from p_month)::int] || ' ' || extract(year from p_month)
$$;

-- Salaire et primes fixes d'un mois, moins les absences non payées : la même fonction sert au mois courant et à vérifier les mois passés.
-- Un mois se partage en jours du lundi au samedi, fériés compris.
create or replace function app.payroll_fixed(p_person public.employees, p_month date)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_last   date := (p_month + interval '1 month')::date - 1;
  v_total  int;
  v_lines  jsonb := '[]'::jsonb;
  v_sum    bigint := 0;
  -- Part soumise à la CNSS : tout, sauf l'indemnité d'un stage.
  v_social bigint := 0;
  v_term   public.contract_terms;
  v_full   bigint;
  v_paid   bigint;
  v_amount bigint;
  v_days   int;
  v_from   date;
  v_to     date;
  c        record;
  a        record;
begin
  select count(*)::int into v_total from generate_series(p_month, v_last, interval '1 day') d where extract(isodow from d) <> 7;
  for c in select k.*, least(k.ended_on, k.end_date, v_last) as last_day from public.employment_contracts k
           where k.employee_id = p_person.id and k.status in ('ACTIVE', 'ENDED') and k.pay_profile = 'EMPLOYEE' and k.start_date <= v_last and coalesce(least(k.ended_on, k.end_date), v_last) >= p_month
           order by k.start_date loop
    v_from := greatest(c.start_date, p_month);
    v_to := c.last_day;
    select t.* into v_term from public.contract_terms t where t.contract_id = c.id and t.status = 'ACTIVE' and t.effective_date <= v_from order by t.effective_date desc limit 1;
    continue when v_term.id is null;
    select count(*)::int into v_days from generate_series(v_from, v_to, interval '1 day') d where extract(isodow from d) <> 7;
    if c.contract_type = 'SESSIONAL' then
      -- Une vacation = une venue pointée, arrivée et départ.
      select count(*)::int into v_paid from public.attendances x join public.organizations o on o.id = x.organization_id
      where x.employee_id = p_person.id and x.status = 'ACTIVE' and x.clocked_out_at is not null and (x.clocked_in_at at time zone o.timezone)::date between v_from and v_to;
      v_full := 0;
      v_amount := v_term.base_salary * v_paid;
      if v_paid > 0 then
        v_lines := v_lines || app.payroll_line('EARNING', 'SESSIONS', 'Vacations', v_amount, v_term.base_salary, null, v_paid);
      end if;
    else
      v_full := v_term.base_salary;
      v_amount := round(v_term.base_salary::numeric * v_days / v_total);
      v_lines := v_lines || app.payroll_line('EARNING', 'BASE', case c.contract_type when 'INTERNSHIP' then 'Indemnité de stage' else 'Salaire de base' end, v_amount, v_term.base_salary, null,
                                             case when v_days < v_total then v_days end);
    end if;
    v_paid := v_amount;
    for a in select y.name, x.amount from public.contract_allowances x join public.allowance_types y on y.id = x.allowance_type_id where x.term_id = v_term.id order by y.name loop
      v_amount := round(a.amount::numeric * v_days / v_total);
      v_lines := v_lines || app.payroll_line('EARNING', 'ALLOWANCE', a.name, v_amount, a.amount, null, case when v_days < v_total then v_days end);
      v_full := v_full + a.amount;
      v_paid := v_paid + v_amount;
    end loop;
    if c.contract_type <> 'SESSIONAL' then
      for a in
        select t.name, k.share, count(*)::int as days
        from generate_series(v_from, v_to, interval '1 day') d
        join public.leave_requests r on r.employee_id = p_person.id and r.status = 'APPROVED' and d::date between r.start_date and r.end_date
        join public.leave_types t on t.id = r.leave_type_id
        cross join lateral (select case when t.category in ('UNPAID', 'UNJUSTIFIED', 'SUSPENSION') then 0 when t.category = 'SICK' then app.sick_pay(p_person, r.start_date, d::date) else 1 end as share) k
        -- Un dimanche ne compte que s'il est toute l'absence.
        where k.share < 1 and (extract(isodow from d) <> 7 or r.start_date = r.end_date)
        group by t.name, k.share order by t.name, k.share
      loop
        v_amount := least(v_paid, round(v_full * a.days * (1 - a.share) / v_total));
        v_lines := v_lines || app.payroll_line('EARNING', 'ABSENCE', a.name || case when a.share > 0 then ' (moitié du salaire)' else ' (non payé)' end, -v_amount, v_full, null, a.days);
        v_paid := v_paid - v_amount;
      end loop;
    end if;
    v_sum := v_sum + v_paid;
    v_social := v_social + case c.contract_type when 'INTERNSHIP' then 0 else v_paid end;
  end loop;
  return jsonb_build_object('lines', v_lines, 'amount', v_sum, 'social', v_social);
end;
$$;

-- Départ de ce mois, ou des deux mois d'avant s'il a été noté après leur paie.
create or replace function app.departure_to_settle(p_person public.employees, p_month date)
returns boolean language sql stable set search_path = '' as $$
  select coalesce(p_person.departure_date >= p_month - interval '2 months' and p_person.departure_date < p_month + interval '1 month', false)
    and not exists (select 1 from public.payslips p where p.employee_id = p_person.id and p.validated_at is not null and (p.data -> 'identity' ->> 'departure_date')::date = p_person.departure_date
                    -- Un départ connu d'avance figure déjà sur les bulletins des mois d'avant, sans être réglé.
                    and p.month >= date_trunc('month', p_person.departure_date::timestamp)::date)
$$;

create or replace function app.compute_payroll(p_run public.payroll_runs, p_only uuid default null)
returns table (employee_id uuid, data jsonb, issues jsonb)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_last     date := (p_run.month + interval '1 month')::date - 1;
  v_today    date := app.org_today(p_run.organization_id);
  -- Premier mois payé avec SIGAP : rien ne se régularise avant.
  v_first    date;
  v_rates    public.payroll_rates := app.payroll_rates_at(p_run.organization_id, p_run.month);
  v_ids      uuid[];
  v_busy     uuid[];
  v_changed  jsonb := '{}'::jsonb;
  v_pending  jsonb := '{}'::jsonb;
  v_shifts   jsonb;
  v_week     date;
  v_fixed    jsonb;
  v_lines    jsonb;
  v_issues   jsonb;
  v_overtime jsonb;
  v_minutes  int[];
  v_amounts  numeric[];
  v_diff     int[];
  v_owed     numeric[];
  v_past     jsonb;
  v_intern   boolean;
  v_subject  bigint;
  v_hourly   numeric;
  v_term     public.contract_terms;
  v_contract public.employment_contracts;
  v_month    date;
  v_amount   bigint;
  v_gross    bigint;
  v_base     bigint;
  v_benefits bigint;
  v_extra    bigint;
  v_retained bigint;
  v_cnss     bigint;
  v_tax      bigint;
  v_tv       bigint;
  v_net      bigint;
  v_social   bigint;
  v_employer bigint[];
  v_count    int;
  v_balance  numeric;
  e          public.employees;
  r          record;
begin
  if v_rates.cnss_accident is null then
    raise exception 'Choisissez d''abord le taux CNSS des accidents du travail dans « Réglages de la paie ».' using errcode = '22023', hint = 'ACCIDENT_RATE';
  end if;
  select min(x.month) into v_first from public.payroll_runs x where x.facility_id = p_run.facility_id and x.status <> 'CANCELLED';
  v_first := greatest(coalesce(v_first, p_run.month), (p_run.month - interval '12 months')::date);

  select array_agg(s.id order by s.last_name, s.first_name, s.id) into v_ids from public.employees s
  where s.facility_id = p_run.facility_id and (p_only is null or s.id = p_only)
    and (exists (select 1 from public.employment_contracts c where c.employee_id = s.id and c.status in ('ACTIVE', 'ENDED') and c.pay_profile = 'EMPLOYEE'
                 and c.start_date <= v_last and coalesce(least(c.ended_on, c.end_date), v_last) >= v_first)
         or exists (select 1 from public.payroll_inputs i where i.run_id = p_run.id and i.employee_id = s.id and i.removed_at is null)
         -- Payé un des mois passés sur un contrat annulé depuis.
         or exists (select 1 from public.payslips p where p.employee_id = s.id and p.validated_at is not null and p.month >= v_first));

  -- Heures supplémentaires sans réponse, ou dont les pointages ont changé depuis la réponse. Le calcul minute par minute se limite à qui a dépassé 40 heures ou a déjà une réponse.
  -- Un pointage se corrige sur deux mois au plus : inutile de recompter plus loin.
  for v_week in select d::date from generate_series(date_trunc('week', greatest(v_first, p_run.month - interval '3 months')), v_last - 6, interval '7 days') d where d::date + 7 <= v_today and d::date + 6 >= v_first loop
    select array_agg(k.id) into v_busy from unnest(v_ids) k (id) where
      -- Sans contrat de salarié cette semaine-là, rien n'est dû et personne n'a à répondre.
      (exists (select 1 from public.overtime_weeks w where w.employee_id = k.id and w.week_start = v_week and w.status = 'APPROVED')
       or (v_week + 6 >= p_run.month and (select sum(extract(epoch from a.clocked_out_at - a.clocked_in_at)) from public.attendances a
               where a.employee_id = k.id and a.status = 'ACTIVE' and a.clocked_in_at >= v_week - 2 and a.clocked_in_at < v_week + 8) > 144000))
      and exists (select 1 from generate_series(0, 6) n where app.is_salaried(k.id, v_week + n));
    continue when v_busy is null;
    for r in select o.*, w.status, (w.worked_minutes, w.minutes_12, w.minutes_35, w.minutes_50_day, w.minutes_50_night, w.minutes_100) is distinct from (o.worked, o.m12, o.m35, o.m50_day, o.m50_night, o.m100) as differs
             from app.overtime_minutes(v_busy, v_week) o left join public.overtime_weeks w on w.employee_id = o.employee_id and w.week_start = v_week loop
      if r.status = 'APPROVED' and r.differs then
        v_changed := v_changed || jsonb_build_object(r.employee_id::text, coalesce(v_changed ->> r.employee_id::text || ', ', '') || to_char(v_week, 'DD/MM'));
      elsif r.status is null and v_week + 6 >= p_run.month and r.m12 + r.m35 + r.m50_day + r.m50_night + r.m100 > 0 then
        v_pending := v_pending || jsonb_build_object(r.employee_id::text, coalesce(v_pending ->> r.employee_id::text || ', ', '') || to_char(v_week, 'DD/MM'));
      end if;
    end loop;
  end loop;

  select coalesce(jsonb_object_agg(k.id, k.found), '{}') into v_shifts from (
    select x.employee_id as id, jsonb_build_object('missing', count(*) filter (where x.state = 'MISSING'), 'open', count(*) filter (where x.state in ('FORGOTTEN', 'OVERDUE'))) as found
    from app.attendance_rows(coalesce(v_ids, '{}'), p_run.month, least(v_last, v_today)) x where x.state in ('MISSING', 'FORGOTTEN', 'OVERDUE') group by 1) k;

  for e in select s.* from unnest(coalesce(v_ids, '{}')) with ordinality k (id, n) join public.employees s on s.id = k.id order by k.n loop
    v_issues := '[]';
    v_fixed := app.payroll_fixed(e, p_run.month);
    v_lines := v_fixed -> 'lines';
    v_gross := (v_fixed ->> 'amount')::bigint;
    v_social := (v_fixed ->> 'social')::bigint;

    -- Dernier contrat du mois, ou à défaut le dernier connu : il décide des cotisations.
    select c.* into v_contract from public.employment_contracts c
    where c.employee_id = e.id and c.status in ('ACTIVE', 'ENDED') and c.pay_profile = 'EMPLOYEE' and c.start_date <= v_last order by c.start_date desc limit 1;

    -- Contrat annulé depuis : celui du dernier bulletin.
    v_intern := coalesce(v_contract.contract_type, (select p.data -> 'identity' ->> 'contract_type' from public.payslips p
      where p.employee_id = e.id and p.validated_at is not null and p.data -> 'identity' ->> 'contract_type' is not null order by p.month desc limit 1), '') = 'INTERNSHIP';

    -- Régularisation des mois passés : ce qui serait dû aujourd'hui, moins ce qui a été payé.
    v_past := '[]';
    for v_month in select d::date from generate_series(v_first::timestamp, (p_run.month - interval '1 month'), interval '1 month') d loop
      select (k.due ->> 'amount')::bigint - k.paid, (k.due ->> 'social')::bigint - k.subject into v_amount, v_subject from (
        select app.payroll_fixed(e, v_month) as due,
               coalesce(sum(case when p.month = v_month then (p.data ->> 'fixed')::bigint else 0 end + coalesce(x.amount, 0)), 0)::bigint as paid,
               coalesce(sum(case when p.month = v_month then (p.data ->> 'fixed_social')::bigint else 0 end + coalesce(x.social, 0)), 0)::bigint as subject
        from public.payslips p
        left join lateral (select sum((l ->> 'amount')::bigint) as amount, sum((l ->> 'social')::bigint) as social from jsonb_array_elements(p.data -> 'past') l where (l ->> 'month')::date = v_month) x on true
        where p.employee_id = e.id and p.validated_at is not null and p.month >= v_month) k;
      if v_amount <> 0 or v_subject <> 0 then
        if v_amount <> 0 then
          v_lines := v_lines || app.payroll_line('EARNING', 'PAST_MONTH', 'Régularisation : ' || app.month_name(v_month), v_amount, p_month => v_month);
        end if;
        v_past := v_past || jsonb_build_object('month', v_month, 'amount', v_amount, 'social', v_subject);
        v_gross := v_gross + v_amount;
        v_social := v_social + v_subject;
      end if;
    end loop;

    -- Heures supplémentaires acceptées des semaines finies ce mois-ci (jour de fin : le dimanche), et corrections des semaines déjà payées.
    v_overtime := '[]';
    v_minutes := array[0, 0, 0, 0, 0];
    v_amounts := array[0, 0, 0, 0, 0]::numeric[];
    for r in with paid as materialized (
               select (o ->> 'week')::date as week, g.i, sum((o -> 'minutes' ->> (g.i - 1))::int)::int as minutes, sum((o -> 'amounts' ->> (g.i - 1))::numeric) as amount
               from public.payslips p cross join jsonb_array_elements(p.data -> 'overtime') o cross join generate_series(1, 5) g (i)
               where p.employee_id = e.id and p.validated_at is not null group by 1, 2
             )
             select w.week_start, case w.status when 'APPROVED' then array[w.minutes_12, w.minutes_35, w.minutes_50_day, w.minutes_50_night, w.minutes_100] else array[0, 0, 0, 0, 0] end as due,
                    coalesce(t.minutes, array[0, 0, 0, 0, 0]) as minutes, coalesce(t.amounts, array[0, 0, 0, 0, 0]::numeric[]) as amounts
             from public.overtime_weeks w left join (select q.week, array_agg(q.minutes order by q.i) as minutes, array_agg(q.amount order by q.i) as amounts from paid q group by q.week) t on t.week = w.week_start
             where w.employee_id = e.id and w.week_start + 6 between v_first and v_last order by w.week_start loop
      -- Salaire du dernier jour salarié de cette semaine ; à temps partiel, l'heure se compte sur les heures du contrat. Sans contrat de salarié, rien n'est dû.
      select t.* into v_term from public.employment_contracts c join public.contract_terms t on t.contract_id = c.id and t.status = 'ACTIVE' and t.effective_date <= least(r.week_start + 6, c.ended_on, c.end_date)
      where c.employee_id = e.id and c.status in ('ACTIVE', 'ENDED') and c.pay_profile = 'EMPLOYEE' and c.contract_type in ('PERMANENT', 'FIXED_TERM')
        and c.start_date <= r.week_start + 6 and coalesce(least(c.ended_on, c.end_date), 'infinity') >= r.week_start order by c.start_date desc, t.effective_date desc limit 1;
      v_hourly := coalesce(v_term.base_salary / round(least(coalesce(v_term.weekly_hours, 40), 40) * 52 / 12, 2), 0);
      -- Ce qui est dû aujourd'hui moins ce qui a été payé, en francs aussi : une augmentation acceptée après coup compte.
      select array_agg(case when v_term.id is null then 0 else r.due[i] end - r.minutes[i] order by i), array_agg(round(r.due[i] / 60.0 * v_hourly * (100 + (array[12, 35, 50, 50, 100])[i]) / 100, 2) - r.amounts[i] order by i)
        into v_diff, v_owed from generate_series(1, 5) i;
      continue when v_diff = array[0, 0, 0, 0, 0] and v_owed = array[0, 0, 0, 0, 0]::numeric[];
      v_overtime := v_overtime || jsonb_build_object('week', r.week_start, 'minutes', to_jsonb(v_diff), 'amounts', to_jsonb(v_owed));
      for i in 1..5 loop
        v_minutes[i] := v_minutes[i] + v_diff[i];
        v_amounts[i] := v_amounts[i] + v_owed[i];
      end loop;
    end loop;
    for i in 1..5 loop
      if v_minutes[i] <> 0 or round(v_amounts[i]) <> 0 then
        v_lines := v_lines || app.payroll_line('EARNING', 'OVERTIME', 'Heures supplémentaires ' || (array['+12 %', '+35 %', '+50 % (dimanche ou férié)', '+50 % (nuit)', '+100 % (nuit du dimanche ou férié)'])[i],
                                               round(v_amounts[i])::bigint, null, (array[12, 35, 50, 50, 100])[i], round(v_minutes[i] / 60.0, 2));
        v_gross := v_gross + round(v_amounts[i])::bigint;
        v_social := v_social + round(v_amounts[i])::bigint;
      end if;
    end loop;

    v_benefits := 0;
    v_extra := 0;
    v_retained := 0;
    for r in select i.* from public.payroll_inputs i where i.run_id = p_run.id and i.employee_id = e.id and i.removed_at is null order by i.created_at, i.id loop
      v_lines := v_lines || app.payroll_line(case r.kind when 'REIMBURSEMENT' then 'ADDITION' when 'DEDUCTION' then 'DEDUCTION' else 'EARNING' end, r.kind, r.label, r.amount);
      if r.kind in ('BONUS', 'ADJUSTMENT', 'BENEFIT') then
        v_gross := v_gross + r.amount;
        -- Un élément ajouté suit le dernier contrat : un stagiaire ne cotise pas à la CNSS.
        v_social := v_social + case when v_intern then 0 else r.amount end;
      end if;
      v_benefits := v_benefits + case r.kind when 'BENEFIT' then r.amount else 0 end;
      v_extra := v_extra + case r.kind when 'REIMBURSEMENT' then r.amount else 0 end;
      v_retained := v_retained + case r.kind when 'DEDUCTION' then r.amount else 0 end;
    end loop;
    -- Rien ce mois-ci : parti, ou arrivé le dernier dimanche, et rien à régulariser.
    continue when not exists (select 1 from jsonb_array_elements(v_lines) l where (l ->> 'amount')::bigint <> 0);

    -- La base de la CNSS ne descend pas sous zéro : ce qui n'a pas pu se déduire reste à déduire le mois suivant.
    if v_social < 0 then
      select coalesce(jsonb_agg(k.x || jsonb_build_object('social', k.social + greatest(0, least(-k.social, -v_social - k.before))) order by k.n), '[]') into v_past
      from (select x, n, (x ->> 'social')::bigint as social, coalesce(sum(greatest(0, -(x ->> 'social')::bigint)) over (order by n rows between unbounded preceding and 1 preceding), 0)::bigint as before
            from jsonb_array_elements(v_past) with ordinality y (x, n)) k;
      v_social := 0;
    end if;
    v_base := greatest(v_gross, 0) / 1000 * 1000;
    v_cnss := round(v_social * v_rates.cnss_employee / 100);
    v_tax := app.income_tax(v_rates.its_brackets, v_base);
    v_tv := case when v_base <= v_rates.tv_fee_above then 0 when extract(month from p_run.month) = 3 then v_rates.tv_fee_march when extract(month from p_run.month) = 6 then v_rates.tv_fee_june else 0 end;
    if v_benefits > 0 then
      v_lines := v_lines || app.payroll_line('DEDUCTION', 'BENEFIT_BACK', 'Avantages en nature déjà reçus', v_benefits);
    end if;
    if v_cnss > 0 then
      v_lines := v_lines || app.payroll_line('DEDUCTION', 'CNSS', 'CNSS, retraite', v_cnss, v_social, v_rates.cnss_employee);
    end if;
    if v_tax > 0 then
      v_lines := v_lines || app.payroll_line('DEDUCTION', 'ITS', 'Impôt sur les salaires (ITS)', v_tax, v_base);
    end if;
    if v_tv > 0 then
      v_lines := v_lines || app.payroll_line('DEDUCTION', 'TV_FEE', 'Redevance audiovisuelle', v_tv);
    end if;
    v_employer := array[round(v_social * v_rates.cnss_employer / 100), round(v_social * v_rates.cnss_family / 100), round(v_social * v_rates.cnss_accident / 100), round(v_base * v_rates.vps / 100)]::bigint[];
    for i in 1..4 loop
      if v_employer[i] > 0 then
        v_lines := v_lines || app.payroll_line('EMPLOYER', (array['CNSS_EMPLOYER', 'CNSS_FAMILY', 'CNSS_ACCIDENT', 'VPS'])[i],
          (array['CNSS, retraite', 'CNSS, prestations familiales', 'CNSS, accidents du travail', 'Versement patronal sur salaires (VPS)'])[i], v_employer[i],
          case i when 4 then v_base else v_social end, (array[v_rates.cnss_employer, v_rates.cnss_family, v_rates.cnss_accident, v_rates.vps])[i]);
      end if;
    end loop;
    v_net := v_gross - v_benefits - v_cnss - v_tax - v_tv + v_extra - v_retained;

    -- Ce qui bloque.
    if v_net < 0 or v_gross < 0 then
      v_issues := v_issues || jsonb_build_object('code', 'NEGATIVE', 'blocking', true, 'detail', (-least(v_net, v_gross))::text);
    end if;
    if v_changed ? e.id::text then
      v_issues := v_issues || jsonb_build_object('code', 'OVERTIME_CHANGED', 'blocking', true, 'detail', v_changed ->> e.id::text);
    end if;
    -- Ce qui se regarde avant d'envoyer.
    if v_pending ? e.id::text then
      v_issues := v_issues || jsonb_build_object('code', 'OVERTIME_PENDING', 'blocking', false, 'detail', v_pending ->> e.id::text);
    end if;
    if (v_shifts -> e.id::text ->> 'missing')::int > 0 then
      v_issues := v_issues || jsonb_build_object('code', 'SHIFTS_MISSING', 'blocking', false, 'detail', v_shifts -> e.id::text ->> 'missing');
    end if;
    if (v_shifts -> e.id::text ->> 'open')::int > 0 then
      v_issues := v_issues || jsonb_build_object('code', 'DEPARTURE_MISSING', 'blocking', false, 'detail', v_shifts -> e.id::text ->> 'open');
    end if;
    select count(*)::int into v_count from public.leave_requests q where q.employee_id = e.id and q.status in ('REQUESTED', 'MANAGER_OK') and q.start_date <= v_last and q.end_date >= p_run.month;
    if v_count > 0 then
      v_issues := v_issues || jsonb_build_object('code', 'LEAVE_PENDING', 'blocking', false);
    end if;
    select count(*)::int into v_count from public.leave_requests q join public.leave_types t on t.id = q.leave_type_id
    where q.employee_id = e.id and q.status = 'APPROVED' and t.needs_proof and q.proof_received_on is null and q.start_date <= v_last and q.end_date >= p_run.month;
    if v_count > 0 then
      v_issues := v_issues || jsonb_build_object('code', 'PROOF_MISSING', 'blocking', false);
    end if;
    select count(distinct (a.clocked_in_at at time zone o.timezone)::date)::int into v_count
    from public.attendances a join public.organizations o on o.id = a.organization_id
    join public.leave_requests q on q.employee_id = a.employee_id and q.status = 'APPROVED' and (a.clocked_in_at at time zone o.timezone)::date between q.start_date and q.end_date
    where a.employee_id = e.id and a.status = 'ACTIVE' and (a.clocked_in_at at time zone o.timezone)::date between p_run.month and v_last;
    if v_count > 0 then
      v_issues := v_issues || jsonb_build_object('code', 'WORKED_ON_LEAVE', 'blocking', false, 'detail', v_count::text);
    end if;
    if e.cnss_number is null and v_social > 0 then
      v_issues := v_issues || jsonb_build_object('code', 'CNSS_NUMBER_MISSING', 'blocking', false);
    end if;
    v_term := app.contract_term_at(e.id, least(v_last, v_contract.ended_on, v_contract.end_date));
    if v_contract.contract_type in ('PERMANENT', 'FIXED_TERM') and v_term.base_salary < round(app.minimum_wage() * least(coalesce(v_term.weekly_hours, 40), 40) / 40) then
      v_issues := v_issues || jsonb_build_object('code', 'BELOW_MINIMUM_WAGE', 'blocking', false);
    end if;
    if v_retained > 0 and v_net + v_retained > 0 then
      v_issues := v_issues || jsonb_build_object('code', 'DEDUCTIONS', 'blocking', false, 'detail', round(100.0 * v_retained / (v_net + v_retained))::text);
    end if;
    -- Départ ce mois-ci, ou noté après la dernière paie : le congé non pris se paie à la main, en prime.
    if app.departure_to_settle(e, p_run.month) then
      v_balance := app.leave_balance(e.id, e.departure_date);
      v_issues := v_issues || jsonb_strip_nulls(jsonb_build_object('code', 'LEAVING', 'blocking', false, 'detail', v_balance::text));
    end if;

    return query select e.id, jsonb_build_object(
      'identity', (select jsonb_build_object('name', e.last_name || ' ' || e.first_name, 'number', e.employee_number, 'position', x.name, 'category', x.category, 'service', s.name, 'cnss_number', e.cnss_number,
                                             'tax_id', e.tax_id, 'hire_date', e.hire_date, 'departure_date', e.departure_date, 'contract_type', v_contract.contract_type, 'weekly_hours', v_term.weekly_hours)
                   from public.positions x left join public.services s on s.id = e.service_id where x.id = e.position_id),
      'lines', v_lines, 'overtime', v_overtime, 'past', v_past, 'fixed', (v_fixed ->> 'amount')::bigint, 'fixed_social', (v_fixed ->> 'social')::bigint, 'gross', v_gross, 'social_base', v_social, 'tax_base', v_base,
      'cnss', v_cnss, 'tax', v_tax, 'tv_fee', v_tv, 'benefits', v_benefits, 'reimbursements', v_extra, 'deductions', v_retained, 'net', v_net,
      'cnss_employer', v_employer[1], 'cnss_family', v_employer[2], 'cnss_accident', v_employer[3], 'vps', v_employer[4],
      'employer_total', v_employer[1] + v_employer[2] + v_employer[3] + v_employer[4]), v_issues;
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Étapes d'une paie
-- -----------------------------------------------------------------------------
create or replace function app.lock_payroll(p_run_id uuid, p_permission text, p_status text)
returns public.payroll_runs
language plpgsql
set search_path = ''
as $$
declare
  v_run public.payroll_runs;
begin
  select r.* into v_run from public.payroll_runs r where r.id = p_run_id and r.organization_id = app.current_organization_id();
  if v_run.id is null then
    raise exception 'Cette paie est introuvable.' using errcode = 'P0002';
  end if;
  perform app.require_hr(v_run.facility_id, p_permission);
  perform app.check_linked_account();
  select r.* into v_run from public.payroll_runs r where r.id = p_run_id for update;
  if v_run.status <> p_status then
    raise exception 'Cette paie a changé d''étape entre-temps. Rechargez la page.' using errcode = '40001';
  end if;
  return v_run;
end;
$$;

-- Recalcule et range les bulletins d'une paie en préparation ; rend le nombre de bulletins qui ont changé.
create or replace function app.store_payroll(p_run public.payroll_runs, p_only uuid default null)
returns int
language plpgsql
set search_path = ''
as $$
declare
  v_changed int;
begin
  with computed as materialized (
    select c.* from app.compute_payroll(p_run, p_only) c
  ), dropped as (
    delete from public.payslips p where p.run_id = p_run.id and (p_only is null or p.employee_id = p_only) and not exists (select 1 from computed c where c.employee_id = p.employee_id) returning 1
  ), saved as (
    insert into public.payslips (organization_id, facility_id, run_id, employee_id, month, data, issues)
    -- Même ordre que les autres écritures qui touchent plusieurs dossiers.
    select p_run.organization_id, p_run.facility_id, p_run.id, c.employee_id, p_run.month, c.data, c.issues from computed c order by c.employee_id
    on conflict (run_id, employee_id) do update set data = excluded.data, issues = excluded.issues
      where (payslips.data, payslips.issues) is distinct from (excluded.data, excluded.issues) returning 1
  )
  select (select count(*) from dropped) + (select count(*) from saved) into v_changed;
  update public.payroll_runs r set calculated_at = clock_timestamp(),
    prepared_by = case when auth.uid() = any (r.prepared_by) then r.prepared_by else r.prepared_by || auth.uid() end
  where r.id = p_run.id;
  return v_changed;
end;
$$;

-- La personne connectée a préparé cette paie, avec ce compte ou avec un autre relié un jour à son dossier.
create or replace function app.prepared_payroll(p_prepared_by uuid[])
returns boolean language sql stable set search_path = '' as $$
  select auth.uid() = any (p_prepared_by)
      or exists (select 1 from public.employees e where e.id = app.current_employee_id() and e.profile_id = any (p_prepared_by))
      or exists (select 1 from public.employee_history h where h.employee_id = app.current_employee_id() and h.profile_id = any (p_prepared_by))
$$;

create or replace function public.open_payroll(p_facility_id uuid, p_month date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.require_hr(p_facility_id, 'hr.prepare_payroll');
  v_last date;
  v_run  public.payroll_runs;
begin
  perform app.check_linked_account();
  perform pg_advisory_xact_lock(hashtextextended('payroll:' || p_facility_id::text, 0));
  if exists (select 1 from public.payroll_runs r where r.facility_id = p_facility_id and r.status in ('DRAFT', 'SUBMITTED')) then
    raise exception 'Une paie est déjà en cours : terminez-la d''abord.' using errcode = '22023';
  end if;
  select max(r.month) into v_last from public.payroll_runs r where r.facility_id = p_facility_id and r.status = 'VALIDATED';
  if p_month is null or extract(day from p_month) <> 1 or p_month > app.org_today(v_org) then
    raise exception 'Choisissez un mois déjà commencé.' using errcode = '22023';
  end if;
  if p_month <> (v_last + interval '1 month')::date then
    raise exception 'Les paies se suivent : la prochaine est celle de %.', app.month_name((v_last + interval '1 month')::date) using errcode = '22023';
  end if;
  if v_last is null and p_month < app.org_today(v_org) - 92 then
    raise exception 'La première paie dans SIGAP remonte à deux mois au plus.' using errcode = '22023';
  end if;
  insert into public.payroll_runs (organization_id, facility_id, month) values (v_org, p_facility_id, p_month) returning * into v_run;
  perform app.store_payroll(v_run);
  return v_run.id;
end;
$$;
comment on function public.open_payroll is 'Ouvre et calcule la paie d''un mois, la suivante de la dernière validée (hr.prepare_payroll).';

create or replace function public.calculate_payroll(p_run_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.store_payroll(app.lock_payroll(p_run_id, 'hr.prepare_payroll', 'DRAFT'));
end;
$$;
comment on function public.calculate_payroll is 'Recalcule une paie en préparation avec les contrats, absences et heures du moment (hr.prepare_payroll).';

create or replace function public.cancel_payroll(p_run_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.payroll_runs := app.lock_payroll(p_run_id, 'hr.prepare_payroll', 'DRAFT');
begin
  -- Sinon, abandonner puis rouvrir effacerait une retenue sur sa propre paie.
  if exists (select 1 from public.payroll_inputs i where i.run_id = v_run.id and i.removed_at is null and app.is_own_record(i.employee_id)) then
    raise exception 'Un élément de cette paie vous concerne : un collègue des ressources humaines doit l''abandonner.' using errcode = '42501';
  end if;
  delete from public.payslips p where p.run_id = v_run.id;
  update public.payroll_runs r set status = 'CANCELLED' where r.id = v_run.id;
end;
$$;
comment on function public.cancel_payroll is 'Abandonne une paie en préparation, ouverte par erreur (hr.prepare_payroll).';

create or replace function public.add_payroll_input(p_run_id uuid, p_employee_id uuid, p_kind text, p_label text, p_amount bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run   public.payroll_runs := app.lock_payroll(p_run_id, 'hr.prepare_payroll', 'DRAFT');
  v_label text := app.optional_text(p_label, 100, 'Libellé');
begin
  if not exists (select 1 from public.employees e where e.id = p_employee_id and e.facility_id = v_run.facility_id) then
    raise exception 'Ce dossier est introuvable.' using errcode = 'P0002';
  end if;
  if app.is_own_record(p_employee_id) then
    raise exception 'Personne ne complète sa propre paie : demandez à un collègue des ressources humaines.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.employment_contracts c where c.employee_id = p_employee_id and c.status in ('ACTIVE', 'ENDED') and c.pay_profile = 'EMPLOYEE' and c.start_date < v_run.month + interval '1 month')
     -- Déjà payé sur un contrat annulé depuis : il faut pouvoir corriger sa paie.
     and not exists (select 1 from public.payslips p where p.employee_id = p_employee_id and (p.run_id = v_run.id or p.validated_at is not null)) then
    raise exception 'Cette personne n''a pas de contrat de salarié : un prestataire présente ses factures.' using errcode = '22023';
  end if;
  if p_kind is null or p_kind not in ('BONUS', 'ADJUSTMENT', 'BENEFIT', 'REIMBURSEMENT', 'DEDUCTION') or v_label is null then
    raise exception 'Choisissez le type et donnez un libellé, tel qu''il paraîtra sur le bulletin.' using errcode = '22023';
  end if;
  if p_amount is null or abs(p_amount) not between 1 and 100000000 or (p_amount < 0 and p_kind <> 'ADJUSTMENT') then
    raise exception 'Le montant est un nombre de francs, entre 1 et 100 000 000 ; seule une régularisation peut être négative.' using errcode = '22023';
  end if;
  insert into public.payroll_inputs (organization_id, facility_id, run_id, employee_id, kind, label, amount)
  values (v_run.organization_id, v_run.facility_id, v_run.id, p_employee_id, p_kind, v_label, p_amount);
  perform app.store_payroll(v_run, p_employee_id);
end;
$$;
comment on function public.add_payroll_input is 'Ajoute un élément du mois à la paie d''un agent, jamais à la sienne (hr.prepare_payroll).';

create or replace function public.remove_payroll_input(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.payroll_inputs;
  v_run public.payroll_runs;
begin
  select i.* into v_row from public.payroll_inputs i where i.id = p_id and i.organization_id = app.current_organization_id();
  if v_row.id is null then
    raise exception 'Cet élément est introuvable.' using errcode = 'P0002';
  end if;
  v_run := app.lock_payroll(v_row.run_id, 'hr.prepare_payroll', 'DRAFT');
  if app.is_own_record(v_row.employee_id) then
    raise exception 'Personne ne modifie sa propre paie : demandez à un collègue des ressources humaines.' using errcode = '42501';
  end if;
  update public.payroll_inputs i set removed_at = clock_timestamp() where i.id = p_id and i.removed_at is null;
  perform app.store_payroll(v_run, v_row.employee_id);
end;
$$;
comment on function public.remove_payroll_input is 'Retire un élément du mois d''une paie en préparation (hr.prepare_payroll).';

-- Rend SENT, TO_FIX ou TO_CONFIRM, avec l'heure du calcul à relire. Pas d'erreur dans les deux derniers cas : le nouveau calcul doit rester, pour que l'écran montre ce qui est à corriger ou à vérifier.
create or replace function public.submit_payroll(p_run_id uuid, p_confirmed_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run     public.payroll_runs := app.lock_payroll(p_run_id, 'hr.prepare_payroll', 'DRAFT');
  v_changed int;
  v_blocked int;
  v_warned  int;
  v_total   int;
begin
  -- Le directeur financier reçoit un calcul du moment, pas celui d'hier.
  v_changed := app.store_payroll(v_run);
  select count(*) filter (where p.issues @> '[{"blocking": true}]'), count(*) filter (where p.issues <> '[]'), count(*) into v_blocked, v_warned, v_total from public.payslips p where p.run_id = v_run.id;
  if v_total = 0 then
    raise exception 'Cette paie est vide : aucun agent n''a de contrat de salarié accepté.' using errcode = '22023';
  end if;
  if v_blocked > 0 then
    return jsonb_build_object('result', 'TO_FIX', 'calculated_at', (select r.calculated_at from public.payroll_runs r where r.id = v_run.id));
  end if;
  -- La confirmation porte sur le calcul lu, et sur aucun autre.
  if v_warned > 0 and (v_changed > 0 or p_confirmed_at is distinct from v_run.calculated_at) then
    return jsonb_build_object('result', 'TO_CONFIRM', 'calculated_at', (select r.calculated_at from public.payroll_runs r where r.id = v_run.id));
  end if;
  update public.payroll_runs r set status = 'SUBMITTED', submitted_by = auth.uid(), submitted_at = clock_timestamp(), return_note = null where r.id = v_run.id;
  return jsonb_build_object('result', 'SENT', 'calculated_at', (select r.calculated_at from public.payroll_runs r where r.id = v_run.id));
end;
$$;
comment on function public.submit_payroll is 'Recalcule la paie et l''envoie au directeur financier ; s''il reste des points à vérifier, demande de confirmer le calcul lu (hr.prepare_payroll).';

create or replace function public.withdraw_payroll(p_run_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.payroll_runs := app.lock_payroll(p_run_id, 'hr.prepare_payroll', 'SUBMITTED');
begin
  update public.payroll_runs r set status = 'DRAFT', submitted_by = null, submitted_at = null where r.id = v_run.id;
end;
$$;
comment on function public.withdraw_payroll is 'Reprend une paie envoyée, pas encore validée (hr.prepare_payroll).';

create or replace function public.decide_payroll(p_run_id uuid, p_decision text, p_note text default null, p_net_total bigint default null, p_submitted_at timestamptz default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run  public.payroll_runs := app.lock_payroll(p_run_id, 'hr.validate_payroll', 'SUBMITTED');
  v_note text := app.optional_text(p_note, 300, 'Motif');
  r      record;
begin
  if p_decision = 'RETURN' then
    if v_note is null then
      raise exception 'Expliquez aux ressources humaines ce qu''il faut corriger.' using errcode = '22023';
    end if;
    update public.payroll_runs x set status = 'DRAFT', submitted_by = null, submitted_at = null, return_note = v_note where x.id = v_run.id;
    return;
  end if;
  if p_decision is distinct from 'VALIDATE' then
    raise exception 'Validez la paie ou renvoyez-la.' using errcode = '22023';
  end if;
  if app.prepared_payroll(v_run.prepared_by) then
    raise exception 'Vous avez préparé cette paie : une autre personne la valide.' using errcode = '42501';
  end if;
  -- Aucun taux ne change pendant la validation.
  perform pg_advisory_xact_lock(hashtextextended('payroll-rates:' || v_run.organization_id::text, 0));
  -- Une paie reprise et renvoyée, un contrat, une absence ou un taux changé depuis l'envoi : ce qui serait validé n'est plus ce qui a été lu.
  if v_run.submitted_at is distinct from p_submitted_at then
    raise exception 'Les ressources humaines ont renvoyé cette paie entre-temps. Relisez-la avant de valider.' using errcode = '40001';
  end if;
  if (select sum(p.net) from public.payslips p where p.run_id = v_run.id) is distinct from p_net_total
     or exists (select 1 from app.compute_payroll(v_run) c full join (select * from public.payslips where run_id = v_run.id) p on p.employee_id = c.employee_id
                where c.data is distinct from p.data or c.issues @> '[{"blocking": true}]') then
    raise exception 'Des éléments de la paie ont changé depuis l''envoi. Renvoyez-la aux ressources humaines pour un nouveau calcul.' using errcode = '40001', hint = 'PAYROLL_CHANGED';
  end if;
  for r in select p.id from public.payslips p where p.run_id = v_run.id order by p.data -> 'identity' ->> 'name', p.id loop
    update public.payslips p set payslip_number = app.next_document_number('PAYSLIP', v_run.facility_id), validated_at = now(),
      -- L'agent lit son bulletin, pas les points que les RH ont vérifiés ; le journal les garde.
      issues = '[]' where p.id = r.id;
  end loop;
  update public.payroll_runs x set status = 'VALIDATED', validated_by = auth.uid(), validated_at = now() where x.id = v_run.id;
end;
$$;
comment on function public.decide_payroll is 'Valide la paie envoyée, ou la renvoie avec un motif ; jamais par qui l''a préparée (hr.validate_payroll).';

-- -----------------------------------------------------------------------------
-- Lectures
-- -----------------------------------------------------------------------------
create or replace function public.payroll_list(p_facility_id uuid)
returns table (
  id uuid, month date, status text, employees int, gross bigint, net bigint, employer_cost bigint, to_fix int, to_check int, calculated_at timestamptz,
  submitted_by_name text, submitted_at timestamptz, validated_by_name text, validated_at timestamptz, return_note text, can_validate boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.require_hr(p_facility_id, 'hr.view_salary');
  return query
  select r.id, r.month, r.status::text, count(p.id)::int, coalesce(sum(p.gross), 0)::bigint, coalesce(sum(p.net), 0)::bigint, coalesce(sum(p.employer_cost), 0)::bigint,
         (count(*) filter (where p.issues @> '[{"blocking": true}]'))::int, (count(*) filter (where p.issues <> '[]'))::int, r.calculated_at,
         s.display_name::text, r.submitted_at, v.display_name::text, r.validated_at, r.return_note::text,
         r.status = 'SUBMITTED' and app.has_permission('hr.validate_payroll', p_facility_id) and app.current_employee_id() is not null and not app.prepared_payroll(r.prepared_by)
  from public.payroll_runs r left join public.payslips p on p.run_id = r.id left join public.profiles s on s.id = r.submitted_by left join public.profiles v on v.id = r.validated_by
  where r.facility_id = p_facility_id and r.status <> 'CANCELLED'
  group by r.id, s.display_name, v.display_name order by r.month desc;
end;
$$;
comment on function public.payroll_list is 'Paies d''un établissement avec leurs totaux (hr.view_salary).';

create or replace function public.payroll_gaps(p_run_id uuid)
returns table (employee_id uuid, employee_name text, reason text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_run public.payroll_runs;
begin
  select r.* into v_run from public.payroll_runs r where r.id = p_run_id and r.organization_id = app.current_organization_id();
  perform app.require_hr(v_run.facility_id, 'hr.view_salary');
  return query
  select e.id, e.last_name || ' ' || e.first_name, k.why from public.employees e
  cross join lateral (select greatest(e.hire_date, v_run.month) as first, least(e.departure_date, (v_run.month + interval '1 month')::date - 1) as last) d
  cross join lateral (select case
    when d.first <= d.last and exists (select 1 from generate_series(d.first, d.last, interval '1 day') g where (app.contract_term_at(e.id, g::date)).id is null) then 'NO_CONTRACT'
    -- Départ noté après sa dernière paie : son congé restant n'est peut-être pas payé.
    when app.departure_to_settle(e, v_run.month) and not exists (select 1 from public.payslips p where p.run_id = v_run.id and p.employee_id = e.id)
      and exists (select 1 from public.payslips p where p.employee_id = e.id and p.validated_at is not null) then 'LEFT' end as why) k
  where e.facility_id = v_run.facility_id and k.why is not null
  order by e.last_name, e.first_name;
end;
$$;
comment on function public.payroll_gaps is 'Personnes présentes dans le mois sans contrat accepté sur tous leurs jours, ou parties depuis leur dernière paie (hr.view_salary).';

-- -----------------------------------------------------------------------------
-- Réglages de départ
-- -----------------------------------------------------------------------------
create or replace function app.install_payroll(p_org uuid)
returns void
language sql
set search_path = ''
as $$
  -- Taux lus sur Cleiss, Africa Paie RH et Socium (voir la note de conception) ; celui des accidents du travail reste à choisir.
  insert into public.payroll_rates (organization_id, effective_month, cnss_employee, cnss_employer, cnss_family, vps, its_brackets, tv_fee_march, tv_fee_june, tv_fee_above)
  values (p_org, '2024-01-01', 3.6, 6.4, 9, 4, '[{"up_to": 60000, "rate": 0}, {"up_to": 150000, "rate": 10}, {"up_to": 250000, "rate": 15}, {"up_to": 500000, "rate": 19}, {"up_to": null, "rate": 30}]', 1000, 3000, 60000)
  on conflict do nothing;
  -- Fixée par les RH selon la convention collective, comme toute prime du contrat.
  insert into public.allowance_types (organization_id, name) values (p_org, 'Ancienneté') on conflict do nothing;
$$;
select app.install_payroll(o.id) from public.organizations o;

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace
      and p.proname in ('guard_payroll', 'guard_payroll_content', 'departure_to_settle', 'prepared_payroll', 'payroll_rates_at', 'income_tax', 'prepare_rates', 'apply_rates', 'sick_pay', 'payroll_line', 'month_name', 'payroll_fixed', 'compute_payroll', 'lock_payroll', 'store_payroll', 'install_payroll')
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  for f in
    select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('set_accident_rate', 'save_payroll_rates', 'open_payroll', 'calculate_payroll', 'cancel_payroll', 'add_payroll_input', 'remove_payroll_input', 'submit_payroll',
                        'withdraw_payroll', 'decide_payroll', 'payroll_list', 'payroll_gaps')
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
