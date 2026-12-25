-- =============================================================================
-- Ressources humaines (6e tranche) : états de la CNSS et des impôts, factures des prestataires, paies réglées avant la comptabilité.
--   * Les états reprennent les bulletins validés, agent par agent : le comptable les imprime, ou les enregistre pour Excel.
--   * Un prestataire est payé sur facture, comme un fournisseur : bon à payer, paiement et écriture suivent le circuit des achats.
--     Ses vacations pointées se comparent à ce qu'il facture : un dépassement se voit au moment du bon à payer.
--   * Un salaire, des cotisations ou des impôts payés avant le départ de la comptabilité se notent « déjà payés », sans écriture.
-- Toute écriture passe par les fonctions de ce fichier.
-- =============================================================================

update public.permissions
   set description = 'Payer les salaires, les avances, la CNSS et les impôts, imprimer leurs états : voit ce que chacun gagne'
 where code = 'hr.pay_salaries';

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.payroll_employer (
  organization_id uuid primary key references public.organizations (id),
  -- Numéro de la clinique à la CNSS, en tête de ses déclarations.
  cnss_number     varchar(40)  not null check (btrim(cnss_number) <> ''),
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid
);
comment on table public.payroll_employer is 'Numéro d''employeur de la clinique à la CNSS.';

-- Fiche fournisseur d'un prestataire, créée avec sa première facture.
create table public.provider_suppliers (
  employee_id     uuid primary key,
  organization_id uuid         not null references public.organizations (id),
  supplier_id     uuid         not null unique,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  constraint provider_suppliers_employee foreign key (employee_id, organization_id) references public.employees (id, organization_id),
  constraint provider_suppliers_supplier foreign key (supplier_id, organization_id) references public.pharmacy_suppliers (id, organization_id)
);
comment on table public.provider_suppliers is 'Fiche fournisseur de chaque prestataire du personnel.';

create table public.provider_invoices (
  supplier_invoice_id uuid primary key,
  organization_id     uuid         not null references public.organizations (id),
  facility_id         uuid         not null,
  employee_id         uuid         not null,
  -- Mois des vacations facturées.
  month               date         not null check (extract(day from month) = 1),
  sessions            int          not null check (sessions between 1 and 200),
  created_at          timestamptz  not null default now(),
  created_by          uuid         default auth.uid(),
  constraint provider_invoices_invoice foreign key (supplier_invoice_id, facility_id) references public.supplier_invoices (id, facility_id),
  constraint provider_invoices_employee foreign key (employee_id, facility_id) references public.employees (id, facility_id)
);
comment on table public.provider_invoices is 'Factures des prestataires : la personne, le mois et le nombre de vacations facturées.';
create index provider_invoices_employee_idx on public.provider_invoices (employee_id, month);

create table public.staff_dues_settled (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  kind            varchar(10)  not null check (kind in ('SALARY', 'CNSS', 'TAX')),
  payslip_id      uuid         references public.payslips (id),
  run_id          uuid,
  paid_on         date         not null,
  reason          varchar(300) not null,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  constraint staff_dues_settled_target check ((kind = 'SALARY') = (payslip_id is not null) and num_nonnulls(payslip_id, run_id) = 1),
  constraint staff_dues_settled_run foreign key (run_id, facility_id) references public.payroll_runs (id, facility_id),
  constraint staff_dues_settled_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.staff_dues_settled is 'Salaires, CNSS et impôts payés hors de SIGAP, avant le départ de la comptabilité.';
create unique index staff_dues_settled_once on public.staff_dues_settled (kind, coalesce(payslip_id, run_id));
create index staff_dues_settled_facility_idx on public.staff_dues_settled (facility_id);

create or replace function app.guard_staff_statement()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and tg_table_name = 'staff_dues_settled' then
    return old;
  end if;
  raise exception 'Cette ligne ne se modifie pas et ne s''efface pas.' using errcode = '22023';
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['payroll_employer', 'provider_suppliers', 'provider_invoices', 'staff_dues_settled'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create trigger set_created_by before insert on public.%I for each row execute function app.set_created_by()', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit_row(''hr'')', t);
    execute format('create trigger guard_truncate before truncate on public.%I for each statement execute function app.guard_staff_statement()', t);
    if t = 'payroll_employer' then
      execute format('create trigger set_updated_at before update on public.%I for each row execute function app.set_updated_at()', t);
      execute format('create trigger guard_delete before delete on public.%I for each row execute function app.guard_staff_statement()', t);
    else
      execute format('create trigger guard_change before update or delete on public.%I for each row execute function app.guard_staff_statement()', t);
    end if;
  end loop;
end;
$$;

create policy payroll_employer_select on public.payroll_employer for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and ((select app.has_scoped_permission('hr.view_salary', null)) or (select app.has_scoped_permission('hr.pay_salaries', null))));
create policy provider_suppliers_select on public.provider_suppliers for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and exists (select 1 from public.employees e where e.id = provider_suppliers.employee_id));
create policy provider_invoices_select on public.provider_invoices for select to authenticated
  using (organization_id = (select app.current_organization_id()) and (app.has_permission('hr.view_salary', facility_id) or app.has_permission('hr.pay_salaries', facility_id)));
create policy staff_dues_settled_select on public.staff_dues_settled for select to authenticated
  using (organization_id = (select app.current_organization_id()) and (app.has_permission('hr.view_salary', facility_id) or app.has_permission('hr.pay_salaries', facility_id)));

-- -----------------------------------------------------------------------------
-- États de la CNSS et des impôts
-- -----------------------------------------------------------------------------
create or replace function public.set_employer_cnss_number(p_number text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.current_organization_id();
  v_number text := app.optional_text(p_number, 40, 'Numéro d''employeur');
begin
  if auth.uid() is null or v_org is null or not (app.has_org_permission('hr.prepare_payroll') or app.has_org_permission('hr.pay_salaries')) then
    raise exception 'Les ressources humaines ou le comptable de toute l''organisation notent ce numéro.' using errcode = '42501';
  end if;
  if v_number is null then
    raise exception 'Recopiez le numéro d''employeur donné par la CNSS.' using errcode = '22023';
  end if;
  insert into public.payroll_employer as x (organization_id, cnss_number) values (v_org, v_number)
  on conflict (organization_id) do update set cnss_number = excluded.cnss_number where x.cnss_number <> excluded.cnss_number;
end;
$$;
comment on function public.set_employer_cnss_number is 'Note le numéro d''employeur de la clinique à la CNSS (hr.prepare_payroll ou hr.pay_salaries, toute l''organisation).';

-- Un à douze mois de bulletins validés, une ligne par agent, avec le détail de chaque mois.
create or replace function public.payroll_statement(p_facility_id uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_months int := (extract(year from p_to) - extract(year from p_from)) * 12 + extract(month from p_to) - extract(month from p_from) + 1;
begin
  perform app.require_payer(p_facility_id);
  if p_from is null or p_to is null or extract(day from p_from) <> 1 or extract(day from p_to) <> 1 or v_months not between 1 and 12 then
    raise exception 'Choisissez de un à douze mois entiers.' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'employer', (select jsonb_build_object('name', coalesce(o.legal_name, o.name), 'tax_id', o.tax_id, 'facility', f.name, 'address', coalesce(f.address, o.address), 'phone', coalesce(f.phone, o.phone),
                                           'cnss_number', (select x.cnss_number from public.payroll_employer x where x.organization_id = o.id))
                 from public.facilities f join public.organizations o on o.id = f.organization_id where f.id = p_facility_id),
    -- Un mois sans paie validée manque à l'état : il se dit.
    'months', (select jsonb_agg(jsonb_build_object('month', d::date, 'is_validated', exists (select 1 from public.payroll_runs r where r.facility_id = p_facility_id and r.month = d::date and r.status = 'VALIDATED')) order by d)
               from generate_series(p_from, p_to, interval '1 month') d),
    'rows', coalesce((
      select jsonb_agg(to_jsonb(k) order by k.name, k.number)
      from (
        -- Le dossier d'aujourd'hui : un numéro CNSS ou IFU arrivé après la paie compte.
        select e.id as employee_id, e.last_name || ' ' || e.first_name as name, e.employee_number as number, e.cnss_number, e.tax_id, p.name as position, e.hire_date, e.departure_date,
               sum(s.gross)::bigint as gross, sum(x.social_base)::bigint as social_base, sum(x.cnss)::bigint as cnss, sum(x.cnss_employer)::bigint as cnss_employer, sum(x.cnss_family)::bigint as cnss_family,
               sum(x.cnss_accident)::bigint as cnss_accident, sum(x.tax_base)::bigint as tax_base, sum(x.tax)::bigint as tax, sum(x.tv_fee)::bigint as tv_fee, sum(x.vps)::bigint as vps,
               jsonb_agg(jsonb_build_object('month', s.month, 'gross', s.gross, 'social_base', x.social_base) order by s.month) as by_month
        from public.payslips s
        join public.employees e on e.id = s.employee_id
        join public.positions p on p.id = e.position_id
        cross join lateral jsonb_to_record(s.data) x (social_base bigint, cnss bigint, cnss_employer bigint, cnss_family bigint, cnss_accident bigint, tax_base bigint, tax bigint, tv_fee bigint, vps bigint)
        where s.facility_id = p_facility_id and s.validated_at is not null and s.month between p_from and p_to
        group by e.id, p.name
      ) k), '[]'::jsonb));
end;
$$;
comment on function public.payroll_statement is 'État nominatif des salaires, de la CNSS et des impôts sur un à douze mois de paies validées (hr.pay_salaries ou hr.view_salary).';

-- -----------------------------------------------------------------------------
-- Prestataires : vacations pointées et factures
-- -----------------------------------------------------------------------------
-- Une vacation = une venue pointée, arrivée et départ, au tarif du contrat ce jour-là ; elle compte au jour de l'arrivée, comme dans la paie.
create or replace function app.provider_sessions(p_employee_id uuid, p_from date, p_to date)
returns table (day date, clocked_in_at timestamptz, clocked_out_at timestamptz, rate bigint)
language sql
stable
set search_path = ''
as $$
  select k.day, x.clocked_in_at, x.clocked_out_at, t.base_salary::bigint
  from public.attendances x
  join public.organizations o on o.id = x.organization_id
  cross join lateral (select (x.clocked_in_at at time zone o.timezone)::date as day) k
  cross join lateral app.contract_term_at(x.employee_id, k.day) t
  join public.employment_contracts c on c.id = t.contract_id and c.pay_profile = 'PROVIDER'
  where x.employee_id = p_employee_id and x.status = 'ACTIVE' and x.clocked_out_at is not null and k.day between p_from and p_to
$$;

create or replace function app.month_sessions(p_employee_id uuid, p_month date)
returns table (sessions int, amount bigint)
language sql
stable
set search_path = ''
as $$
  select count(*)::int, coalesce(sum(s.rate), 0)::bigint from app.provider_sessions(p_employee_id, p_month, (p_month + interval '1 month')::date - 1) s
$$;

-- Le prestataire d'une facture est-il la personne connectée ?
create or replace function app.is_own_provider_invoice(p_invoice_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.provider_invoices x join public.employees e on e.id = x.employee_id where x.supplier_invoice_id = p_invoice_id and e.profile_id = auth.uid())
$$;

-- Mois où un prestataire a pointé ou facturé, du plus récent au plus ancien, sur un an.
create or replace function public.provider_months(p_facility_id uuid)
returns table (employee_id uuid, employee_name text, employee_number text, has_tax_id boolean, month date, sessions int, amount bigint, unfinished int, has_supplier boolean, same_name boolean, invoices jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := app.org_today(app.current_organization_id());
  v_first date := (date_trunc('month', v_today) - interval '11 months')::date;
begin
  perform app.require_payer(p_facility_id);
  return query
  select e.id, e.last_name || ' ' || e.first_name, e.employee_number::text, e.tax_id is not null, m.month, s.sessions, s.amount, z.unfinished,
         exists (select 1 from public.provider_suppliers x where x.employee_id = e.id),
         exists (select 1 from public.pharmacy_suppliers x where x.organization_id = e.organization_id and upper(x.name) = upper(e.last_name || ' ' || e.first_name)),
         v.invoices
  from public.employees e
  cross join lateral (select d::date as month from generate_series(v_first, v_today, interval '1 month') d) m
  cross join lateral app.month_sessions(e.id, m.month) s
  cross join lateral (
    -- Arrivée sans départ : elle ne compte pas tant que personne n'a noté l'heure.
    select count(*)::int as unfinished from public.attendances x join public.organizations o on o.id = x.organization_id
    cross join lateral (select (x.clocked_in_at at time zone o.timezone)::date as day) k
    cross join lateral app.contract_term_at(e.id, k.day) t join public.employment_contracts c on c.id = t.contract_id and c.pay_profile = 'PROVIDER'
    where x.employee_id = e.id and x.status = 'ACTIVE' and x.clocked_out_at is null and k.day >= m.month and k.day < m.month + interval '1 month') z
  cross join lateral (
    select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'number', i.invoice_number, 'reference', i.supplier_reference, 'status', i.status, 'sessions', x.sessions, 'total', i.total_amount::bigint,
                                                 'paid', p.paid) order by i.recorded_at), '[]'::jsonb) as invoices
    from public.provider_invoices x join public.supplier_invoices i on i.id = x.supplier_invoice_id cross join lateral app.supplier_invoice_paid(i.id) p
    where x.employee_id = e.id and x.month = m.month and i.status <> 'CANCELLED') v
  where e.facility_id = p_facility_id and exists (select 1 from public.employment_contracts c where c.employee_id = e.id and c.pay_profile = 'PROVIDER' and c.status in ('ACTIVE', 'ENDED'))
    and (s.sessions > 0 or z.unfinished > 0 or v.invoices <> '[]'::jsonb)
  order by m.month desc, 2;
end;
$$;
comment on function public.provider_months is 'Prestataires d''un établissement : vacations pointées et factures, mois par mois sur un an (hr.pay_salaries ou hr.view_salary).';

-- Relevé des vacations d'un mois, à imprimer et à faire signer.
create or replace function public.provider_session_list(p_employee_id uuid, p_month date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.employees;
begin
  select e.* into v_row from public.employees e where e.id = p_employee_id and e.organization_id = app.current_organization_id();
  perform app.require_payer(v_row.facility_id);
  if p_month is null or extract(day from p_month) <> 1 then
    raise exception 'Choisissez un mois.' using errcode = '22023';
  end if;
  return jsonb_build_object('name', v_row.last_name || ' ' || v_row.first_name, 'number', v_row.employee_number, 'tax_id', v_row.tax_id, 'month', p_month,
    'position', (select p.name from public.positions p where p.id = v_row.position_id),
    'sessions', coalesce((select jsonb_agg(jsonb_build_object('day', s.day, 'clocked_in_at', s.clocked_in_at, 'clocked_out_at', s.clocked_out_at, 'rate', s.rate) order by s.clocked_in_at)
                          from app.provider_sessions(p_employee_id, p_month, (p_month + interval '1 month')::date - 1) s), '[]'::jsonb));
end;
$$;
comment on function public.provider_session_list is 'Relevé des vacations pointées d''un prestataire sur un mois (hr.pay_salaries ou hr.view_salary).';

-- La facture passe par le circuit des achats ; ici on y ajoute la personne, le mois et les vacations.
create or replace function public.record_provider_invoice(
  p_employee_id uuid, p_month date, p_sessions int, p_reference text, p_invoice_date date, p_due_date date, p_total bigint,
  p_aib bigint default 0, p_same_supplier boolean default null, p_submission_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person   public.employees;
  v_name     text;
  v_supplier uuid;
  v_same     uuid;
  v_aib      bigint := coalesce(p_aib, 0);
  v_invoice  public.supplier_invoices;
begin
  select e.* into v_person from public.employees e where e.id = p_employee_id and e.organization_id = app.current_organization_id();
  perform app.require_payer(v_person.facility_id);
  if not app.has_permission('purchasing.record_invoice', v_person.facility_id) then
    raise exception 'Le comptable saisit les factures des prestataires.' using errcode = '42501';
  end if;
  if v_person.profile_id = auth.uid() then
    raise exception 'Un collègue saisit votre propre facture.' using errcode = '42501';
  end if;
  if p_month is null or extract(day from p_month) <> 1 or p_month > app.org_today(v_person.organization_id) then
    raise exception 'Choisissez le mois des vacations, au plus tard ce mois-ci.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.employment_contracts c where c.employee_id = v_person.id and c.pay_profile = 'PROVIDER' and c.status in ('ACTIVE', 'ENDED')
                 and c.start_date < p_month + interval '1 month' and coalesce(least(c.ended_on, c.end_date), p_month) >= p_month) then
    raise exception 'Cette personne n''a pas de contrat de prestataire ce mois-là.' using errcode = '22023';
  end if;
  if p_sessions is null or p_sessions not between 1 and 200 then
    raise exception 'Indiquez le nombre de vacations facturées, de 1 à 200.' using errcode = '22023';
  end if;
  if p_invoice_date < p_month then
    raise exception 'La facture ne peut pas être datée d''avant le mois des vacations.' using errcode = '22023';
  end if;
  if p_due_date is null then
    raise exception 'Indiquez la date limite de paiement.' using errcode = '22023';
  end if;
  if p_total is null or p_total not between 1 and 100000000 or v_aib < 0 or v_aib >= p_total then
    raise exception 'Indiquez le total de la facture en FCFA entiers, AIB compris s''il y en a un.' using errcode = '22023';
  end if;

  -- Une seule fiche fournisseur par personne, même si deux factures arrivent ensemble.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('provider:' || v_person.id::text, 0));
  select x.supplier_id into v_supplier from public.provider_suppliers x where x.employee_id = v_person.id;
  if v_supplier is null then
    v_name := left(v_person.last_name || ' ' || v_person.first_name, 120);
    select x.id into v_same from public.pharmacy_suppliers x where x.organization_id = v_person.organization_id and upper(x.name) = upper(v_name);
    if v_same is not null and p_same_supplier is null then
      raise exception 'Un fournisseur s''appelle déjà % : dites si c''est la même personne.', v_name using errcode = '22023';
    end if;
    if v_same is not null and p_same_supplier then
      if exists (select 1 from public.provider_suppliers x where x.supplier_id = v_same) then
        raise exception 'Cette fiche fournisseur est celle d''un autre prestataire du même nom.' using errcode = '22023';
      end if;
      v_supplier := v_same;
    else
      insert into public.pharmacy_suppliers (organization_id, name, supplier_type, tax_id, status, approved_by, approved_at, notes, supplies_health_products)
      values (v_person.organization_id, v_name || case when v_same is not null then ' (' || v_person.employee_number || ')' else '' end, 'OTHER', left(v_person.tax_id, 30), 'APPROVED', auth.uid(), now(),
              'Prestataire du personnel, ' || v_person.employee_number, false)
      returning id into v_supplier;
    end if;
    insert into public.provider_suppliers (employee_id, organization_id, supplier_id) values (v_person.id, v_person.organization_id, v_supplier);
  end if;

  v_invoice := public.record_supplier_invoice(v_person.facility_id, v_supplier, p_reference, p_invoice_date,
    jsonb_build_array(jsonb_build_object('description', 'Vacations, ' || app.month_name(p_month), 'quantity', p_sessions, 'unit_price', round((p_total - v_aib)::numeric / p_sessions, 2))),
    p_total, p_due_date => p_due_date, p_aib_amount => v_aib, p_subject => 'Vacations, ' || app.month_name(p_month), p_submission_id => p_submission_id);
  -- Le même envoi répété rend la même facture.
  insert into public.provider_invoices (supplier_invoice_id, organization_id, facility_id, employee_id, month, sessions)
  values (v_invoice.id, v_person.organization_id, v_person.facility_id, v_person.id, p_month, p_sessions)
  on conflict (supplier_invoice_id) do nothing;
  return v_invoice.id;
end;
$$;
comment on function public.record_provider_invoice is 'Saisit la facture d''un prestataire pour un mois de vacations (purchasing.record_invoice et hr.pay_salaries).';

-- Deux écarts de plus : factures du mois au-delà des vacations pointées, ou de leur tarif.
alter function app.supplier_invoice_issues(public.supplier_invoices) rename to supplier_order_issues;
create function app.supplier_invoice_issues(p_invoice public.supplier_invoices)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.supplier_order_issues(p_invoice) || coalesce((
    select case when b.sessions > s.sessions then jsonb_build_array(jsonb_build_object('code', 'SESSIONS', 'line', null, 'description', null, 'expected', s.sessions, 'actual', b.sessions, 'detail', app.month_name(x.month)))
                when b.amount > e.expected + 10 then jsonb_build_array(jsonb_build_object('code', 'SESSION_AMOUNT', 'line', null, 'description', null, 'expected', e.expected, 'actual', b.amount, 'detail', app.month_name(x.month)))
                else '[]'::jsonb end
    from public.provider_invoices x
    cross join lateral app.month_sessions(x.employee_id, x.month) s
    -- Celle-ci et les précédentes du même mois ; l'AIB n'est pas un honoraire.
    cross join lateral (select sum(y.sessions)::int as sessions, sum(i.total_amount - i.aib_amount)::bigint as amount
                        from public.provider_invoices y join public.supplier_invoices i on i.id = y.supplier_invoice_id
                        where y.employee_id = x.employee_id and y.month = x.month and i.status in ('TO_APPROVE', 'APPROVED') and i.recorded_at <= p_invoice.recorded_at) b
    -- Les vacations facturées, au tarif du contrat ce mois-là.
    cross join lateral (select round(b.sessions * s.amount::numeric / nullif(s.sessions, 0))::bigint as expected) e
    where x.supplier_invoice_id = p_invoice.id and p_invoice.status in ('TO_APPROVE', 'APPROVED')), '[]'::jsonb)
$$;

-- Personne ne donne seul le bon à payer de sa propre facture : il faut alors les deux accords.
alter function app.supplier_invoice_capacity(public.supplier_invoices) rename to supplier_order_capacity;
create function app.supplier_invoice_capacity(p_invoice public.supplier_invoices)
returns text
language sql
stable
set search_path = ''
as $$
  select case when app.is_own_provider_invoice(p_invoice.id)
                   and not (p_invoice.finance_by is not null or p_invoice.direction_by is not null or cardinality(app.supplier_invoice_missing(p_invoice)) > 1) then null
              else app.supplier_order_capacity(p_invoice) end
$$;

-- De même pour signer seul son propre paiement.
create or replace function app.guard_own_supplier_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.supplier_payment_lines l where l.supplier_payment_id = new.id and app.is_own_provider_invoice(l.supplier_invoice_id)) then
    raise exception 'Ce paiement est le vôtre : l''autre signataire le signe.' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger guard_own_payment before update on public.supplier_payments
  for each row when (not new.direction_required and (new.finance_by is distinct from old.finance_by or new.direction_by is distinct from old.direction_by))
  execute function app.guard_own_supplier_payment();

-- -----------------------------------------------------------------------------
-- Payé avant le départ de la comptabilité
-- -----------------------------------------------------------------------------
alter function app.staff_dues(uuid) rename to staff_dues_all;
create function app.staff_dues(p_facility_id uuid)
returns table (kind text, target_id uuid, employee_id uuid, month date, amount bigint)
language sql
stable
set search_path = ''
as $$
  select d.* from app.staff_dues_all(p_facility_id) d
  where not exists (select 1 from public.staff_dues_settled x where x.kind = d.kind and coalesce(x.payslip_id, x.run_id) = d.target_id)
$$;

create or replace function app.require_settler(p_facility_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  perform app.require_payer(p_facility_id);
  if not app.has_permission('accounting.validate', p_facility_id) then
    raise exception 'Seul le directeur financier dit qu''une paie est déjà payée.' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.settle_staff_dues(p_facility_id uuid, p_kind text, p_targets uuid[], p_paid_on date, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.current_organization_id();
  v_reason text := app.optional_text(p_reason, 300, 'Explication');
  v_start  date;
  v_month  date;
  v_found  int;
begin
  perform app.require_settler(p_facility_id);
  perform app.lock_staff_payments(p_facility_id);
  select x.start_date into v_start from public.accounting_settings x where x.organization_id = v_org;
  if v_start is null then
    raise exception 'Démarrez d''abord la comptabilité : sa date de départ dit ce qui était déjà payé.' using errcode = '22023';
  end if;
  if p_kind is null or p_kind not in ('SALARY', 'CNSS', 'TAX') then
    raise exception 'Seuls des salaires, la CNSS ou les impôts se notent ainsi.' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_targets), 0) not between 1 and 1000 or cardinality(p_targets) <> (select count(distinct x) from unnest(p_targets) x) then
    raise exception 'Choisissez au moins une ligne, chacune une seule fois.' using errcode = '22023';
  end if;
  if p_paid_on is null or p_paid_on >= v_start then
    raise exception 'La comptabilité démarre le % : un paiement fait depuis se prépare ici, pour que son écriture passe.', to_char(v_start, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez comment c''était payé (virement du…, reçu n°…).' using errcode = '22023';
  end if;
  select count(*), max(d.month) into v_found, v_month from app.staff_dues(p_facility_id) d where d.kind = p_kind and d.target_id = any (p_targets);
  if v_found <> cardinality(p_targets) then
    raise exception 'Une ligne choisie est déjà payée ou en cours de paiement. Rechargez la page.' using errcode = '40001';
  end if;
  if p_paid_on < v_month then
    raise exception 'La paie de % ne peut pas être payée avant le début de ce mois.', app.month_name(v_month) using errcode = '22023';
  end if;
  insert into public.staff_dues_settled (organization_id, facility_id, kind, payslip_id, run_id, paid_on, reason)
  select v_org, p_facility_id, p_kind, case when p_kind = 'SALARY' then x end, case when p_kind <> 'SALARY' then x end, p_paid_on, v_reason from unnest(p_targets) x;
end;
$$;
comment on function public.settle_staff_dues is 'Note que des salaires, la CNSS ou les impôts étaient payés avant le départ de la comptabilité (accounting.validate).';

create or replace function public.unsettle_staff_due(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_facility uuid;
begin
  select x.facility_id into v_facility from public.staff_dues_settled x where x.id = p_id and x.organization_id = app.current_organization_id();
  perform app.require_settler(v_facility);
  perform app.lock_staff_payments(v_facility);
  -- L'effacement et son auteur restent dans le journal d'audit.
  delete from public.staff_dues_settled x where x.id = p_id;
end;
$$;
comment on function public.unsettle_staff_due is 'Remet à payer une ligne notée « déjà payée » (accounting.validate).';

create or replace function public.list_settled_staff_dues(p_facility_id uuid)
returns table (id uuid, kind text, employee_name text, employee_number text, month date, amount bigint, paid_on date, reason text, recorded_by_name text, recorded_at timestamptz, can_undo boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.require_payer(p_facility_id);
  return query
  select x.id, x.kind::text, e.last_name || ' ' || e.first_name, e.employee_number::text, coalesce(s.month, r.month),
         case when x.kind = 'SALARY' then s.net else (select sum(case x.kind when 'CNSS' then (p.data ->> 'cnss')::bigint + (p.data ->> 'cnss_employer')::bigint + (p.data ->> 'cnss_family')::bigint + (p.data ->> 'cnss_accident')::bigint
                                                                  else (p.data ->> 'tax')::bigint + (p.data ->> 'tv_fee')::bigint + (p.data ->> 'vps')::bigint end) from public.payslips p where p.run_id = r.id)::bigint end,
         x.paid_on, x.reason::text, u.display_name::text, x.created_at, app.has_permission('accounting.validate', p_facility_id)
  from public.staff_dues_settled x
  left join public.payslips s on s.id = x.payslip_id left join public.employees e on e.id = s.employee_id left join public.payroll_runs r on r.id = x.run_id left join public.profiles u on u.id = x.created_by
  where x.facility_id = p_facility_id
  order by 5 desc, x.kind, 3;
end;
$$;
comment on function public.list_settled_staff_dues is 'Ce qui était payé avant le départ de la comptabilité (hr.pay_salaries ou hr.view_salary).';

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace
      and p.proname in ('guard_staff_statement', 'provider_sessions', 'month_sessions', 'is_own_provider_invoice', 'supplier_order_issues', 'supplier_invoice_issues', 'supplier_order_capacity', 'supplier_invoice_capacity',
                        'guard_own_supplier_payment', 'staff_dues', 'staff_dues_all', 'require_settler')
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  for f in
    select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('set_employer_cnss_number', 'payroll_statement', 'provider_months', 'provider_session_list', 'record_provider_invoice', 'settle_staff_dues', 'unsettle_staff_due', 'list_settled_staff_dues')
  loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
