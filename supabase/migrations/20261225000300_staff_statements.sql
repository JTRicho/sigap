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
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null unique references public.organizations (id),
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
  id              uuid primary key default gen_random_uuid(),
  employee_id     uuid         not null unique,
  organization_id uuid         not null references public.organizations (id),
  supplier_id     uuid         not null unique,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  constraint provider_suppliers_employee foreign key (employee_id, organization_id) references public.employees (id, organization_id),
  constraint provider_suppliers_supplier foreign key (supplier_id, organization_id) references public.pharmacy_suppliers (id, organization_id)
);
comment on table public.provider_suppliers is 'Fiche fournisseur de chaque prestataire du personnel.';

create table public.provider_invoices (
  id                  uuid primary key default gen_random_uuid(),
  supplier_invoice_id uuid         not null unique,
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
create or replace function public.set_employer_number(p_kind text, p_number text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.current_organization_id();
  v_number text;
begin
  if auth.uid() is null or v_org is null or not (app.has_org_permission('hr.prepare_payroll') or app.has_org_permission('hr.pay_salaries')) then
    raise exception 'Les ressources humaines ou le comptable de toute l''organisation notent ce numéro.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('CNSS', 'TAX') then
    raise exception 'Choisissez le numéro d''employeur à la CNSS ou le numéro IFU.' using errcode = '22023';
  end if;
  v_number := app.optional_text(p_number, case p_kind when 'CNSS' then 40 else 30 end, 'Numéro');
  if v_number is null then
    raise exception 'Recopiez le numéro donné par la CNSS ou par les impôts.' using errcode = '22023';
  end if;
  if p_kind = 'TAX' then
    update public.organizations o set tax_id = v_number where o.id = v_org and o.tax_id is distinct from v_number;
    return;
  end if;
  insert into public.payroll_employer as x (organization_id, cnss_number) values (v_org, v_number)
  on conflict (organization_id) do update set cnss_number = excluded.cnss_number where x.cnss_number <> excluded.cnss_number;
end;
$$;
comment on function public.set_employer_number is 'Note le numéro d''employeur de la clinique à la CNSS, ou son numéro IFU (hr.prepare_payroll ou hr.pay_salaries, toute l''organisation).';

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

-- Contrat de prestataire en cours à un moment du mois.
create or replace function app.is_provider_in(p_employee_id uuid, p_month date)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.employment_contracts c where c.employee_id = p_employee_id and c.pay_profile = 'PROVIDER' and c.status in ('ACTIVE', 'ENDED')
                 and c.start_date < p_month + interval '1 month' and coalesce(least(c.ended_on, c.end_date), p_month) >= p_month)
$$;

-- Ce fournisseur est-il la personne connectée ? Un compte délié du dossier compte encore.
create or replace function app.is_own_supplier(p_supplier_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.provider_suppliers x where x.supplier_id = p_supplier_id and app.is_own_record(x.employee_id))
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
    -- Une facture annulée reste à corriger.
    and (s.sessions > 0 or z.unfinished > 0 or exists (select 1 from public.provider_invoices x where x.employee_id = e.id and x.month = m.month)
         -- Rien de pointé : la facture peut quand même arriver, et l'écart se verra.
         or (m.month >= date_trunc('month', v_today) - interval '2 months' and app.is_provider_in(e.id, m.month)))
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

-- Une facture de prestataire saisie dans « Achats » échapperait à la comparaison avec les pointages : elle y est refusée.
alter function public.record_supplier_invoice(uuid, uuid, text, date, jsonb, bigint, uuid, date, bigint, bigint, text, text, uuid, bigint, boolean, uuid) set schema app;
alter function app.record_supplier_invoice(uuid, uuid, text, date, jsonb, bigint, uuid, date, bigint, bigint, text, text, uuid, bigint, boolean, uuid) rename to record_any_supplier_invoice;
create function public.record_supplier_invoice(
  p_facility_id        uuid,
  p_supplier_id        uuid,
  p_supplier_reference text,
  p_invoice_date       date,
  p_lines              jsonb,
  p_total_amount       bigint,
  p_purchase_order_id  uuid default null,
  p_due_date           date default null,
  p_delivery_fee       bigint default 0,
  p_aib_amount         bigint default 0,
  p_subject            text default null,
  p_notes              text default null,
  p_submission_id      uuid default null,
  p_deduction          bigint default 0,
  p_prices_include_tax boolean default false,
  p_replaces_id        uuid default null
)
returns public.supplier_invoices
language plpgsql
security definer
set search_path = ''
as $$
begin
  if app.has_permission('purchasing.record_invoice', p_facility_id) then
    if app.is_own_supplier(p_supplier_id) then
      raise exception 'Un collègue saisit votre propre facture.' using errcode = '42501';
    end if;
    -- Avant sa première facture, sa fiche n'est pas encore reliée : le nom alerte.
    if p_purchase_order_id is null and (exists (select 1 from public.provider_suppliers x where x.supplier_id = p_supplier_id and x.organization_id = app.current_organization_id())
       or exists (select 1 from public.pharmacy_suppliers s join public.employees e on e.organization_id = s.organization_id and upper(s.name) = upper(e.last_name || ' ' || e.first_name)
                  where s.id = p_supplier_id and s.organization_id = app.current_organization_id()
                    and exists (select 1 from public.employment_contracts c where c.employee_id = e.id and c.pay_profile = 'PROVIDER' and c.status in ('ACTIVE', 'ENDED'))
                    and not exists (select 1 from public.provider_suppliers x where x.employee_id = e.id))) then
      raise exception 'Ce nom est celui d''un prestataire du personnel : saisissez sa facture dans « Personnel », « Prestataires ». Si elle vend autre chose que ses vacations, passez d''abord un bon de commande.'
        using errcode = '22023';
    end if;
  end if;
  return app.record_any_supplier_invoice(p_facility_id, p_supplier_id, p_supplier_reference, p_invoice_date, p_lines, p_total_amount, p_purchase_order_id, p_due_date, p_delivery_fee,
    p_aib_amount, p_subject, p_notes, p_submission_id, p_deduction, p_prices_include_tax, p_replaces_id);
end;
$$;
comment on function public.record_supplier_invoice is
  'Saisit une facture de fournisseur, avec ou sans bon de commande (purchasing.record_invoice). Celle d''un prestataire passe par record_provider_invoice.';

-- La facture passe par le circuit des achats ; ici on y ajoute la personne, le mois et les vacations.
create or replace function public.record_provider_invoice(
  p_employee_id uuid, p_month date, p_sessions int, p_reference text, p_invoice_date date, p_due_date date, p_total bigint,
  p_aib bigint default 0, p_same_supplier boolean default null, p_submission_id uuid default null, p_replaces_id uuid default null)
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
  if app.is_own_record(v_person.id) then
    raise exception 'Un collègue saisit votre propre facture.' using errcode = '42501';
  end if;
  if p_month is null or extract(day from p_month) <> 1 or p_month > app.org_today(v_person.organization_id) then
    raise exception 'Choisissez le mois des vacations, au plus tard ce mois-ci.' using errcode = '22023';
  end if;
  if not app.is_provider_in(v_person.id, p_month) then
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
      insert into public.pharmacy_suppliers (organization_id, name, supplier_type, tax_id, status, approved_by, approved_at, supplies_health_products)
      values (v_person.organization_id, v_name || case when v_same is not null then ' (' || v_person.employee_number || ')' else '' end, 'OTHER', left(v_person.tax_id, 30), 'APPROVED', auth.uid(), now(), false)
      returning id into v_supplier;
    end if;
    insert into public.provider_suppliers (employee_id, organization_id, supplier_id) values (v_person.id, v_person.organization_id, v_supplier);
  end if;

  if p_replaces_id is not null and not exists (select 1 from public.supplier_invoices i where i.id = p_replaces_id and i.supplier_id = v_supplier) then
    raise exception 'La facture à corriger n''est pas celle de cette personne.' using errcode = '22023';
  end if;
  v_invoice := app.record_any_supplier_invoice(v_person.facility_id, v_supplier, p_reference, p_invoice_date,
    jsonb_build_array(jsonb_build_object('description', 'Vacations, ' || app.month_name(p_month), 'quantity', p_sessions, 'unit_price', round((p_total - v_aib)::numeric / p_sessions, 2))),
    p_total, p_due_date => p_due_date, p_aib_amount => v_aib, p_subject => 'Vacations, ' || app.month_name(p_month), p_submission_id => p_submission_id, p_replaces_id => p_replaces_id);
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
  with mine as (
    select x.*, app.month_name(x.month) as label from public.provider_invoices x where x.supplier_invoice_id = p_invoice.id and p_invoice.status in ('TO_APPROVE', 'APPROVED')
  ), billed as (
    -- Celle-ci et les précédentes du même mois ; l'AIB n'est pas un honoraire.
    select sum(y.sessions)::int as sessions, sum(i.total_amount - i.aib_amount)::bigint as amount
    from mine x join public.provider_invoices y on y.employee_id = x.employee_id and y.month = x.month
    join public.supplier_invoices i on i.id = y.supplier_invoice_id
    where i.status in ('TO_APPROVE', 'APPROVED') and i.recorded_at <= p_invoice.recorded_at
  ), clocked as (
    select s.rate, row_number() over (order by s.rate desc) as n from mine x, app.provider_sessions(x.employee_id, x.month, (x.month + interval '1 month')::date - 1) s
  ), top as (
    -- Rien de pointé : le tarif du contrat ce mois-là.
    select count(*)::int as sessions, coalesce(max(c.rate), (select max(t.base_salary)::bigint from mine x cross join lateral (values (x.month), ((x.month + interval '1 month')::date - 1)) d (day)
                                                             cross join lateral app.contract_term_at(x.employee_id, d.day) t
                                                             join public.employment_contracts k on k.id = t.contract_id and k.pay_profile = 'PROVIDER')) as rate from clocked c
  ), expected as (
    -- Autant de vacations que facturées, les mieux payées d'abord ; une vacation non pointée au meilleur tarif.
    select coalesce((select sum(c.rate) from clocked c where c.n <= b.sessions), 0) + greatest(b.sessions - t.sessions, 0) * t.rate as amount from billed b, top t
  )
  select coalesce((
    -- Deux mois facturés au même montant ne sont ni un doublon, ni une facture déjà refusée.
    select jsonb_agg(k.issue order by k.n) from jsonb_array_elements(app.supplier_order_issues(p_invoice)) with ordinality k (issue, n)
    where not (k.issue ->> 'code' in ('DUPLICATE', 'ALREADY_REFUSED', 'ALREADY_APPROVED') and exists (
      select 1 from mine x join public.provider_invoices y on y.employee_id = x.employee_id and y.month <> x.month join public.supplier_invoices i on i.id = y.supplier_invoice_id
      where i.reference_key <> p_invoice.reference_key and starts_with(k.issue ->> 'detail', i.invoice_number || ' (' || i.supplier_reference || ')')))), '[]'::jsonb)
    || coalesce((select jsonb_build_array(jsonb_build_object('code', 'SESSIONS', 'line', null, 'description', null, 'expected', t.sessions, 'actual', b.sessions, 'detail', x.label))
                 from mine x, billed b, top t where b.sessions > t.sessions), '[]'::jsonb)
    || coalesce((select jsonb_build_array(jsonb_build_object('code', 'SESSION_AMOUNT', 'line', null, 'description', null, 'expected', e.amount, 'actual', b.amount, 'detail', x.label))
                 from mine x, billed b, expected e where b.amount > e.amount + 10), '[]'::jsonb)
$$;

-- Le prestataire donne lui-même des bons à payer : la direction donne aussi son accord, quel que soit le montant.
alter function app.supplier_invoice_missing(public.supplier_invoices) rename to supplier_order_missing;
create function app.supplier_invoice_missing(p_invoice public.supplier_invoices)
returns text[]
language sql
stable
set search_path = ''
as $$
  select case when p_invoice.status = 'TO_APPROVE' and p_invoice.direction_by is null and not 'DIRECTION' = any (m.missing)
                   and exists (select 1 from public.provider_suppliers x cross join lateral (select e.profile_id from public.employees e where e.id = x.employee_id
                                                                                            union select h.profile_id from public.employee_history h where h.employee_id = x.employee_id) a
                               where x.supplier_id = p_invoice.supplier_id and a.profile_id is not null and app.user_has_permission(a.profile_id, 'purchasing.approve_invoice', p_invoice.facility_id))
              then m.missing || 'DIRECTION'::text else m.missing end
  from (select app.supplier_order_missing(p_invoice) as missing) m
$$;

-- Personne ne donne seul le bon à payer de sa propre facture : il faut alors les deux accords.
alter function app.supplier_invoice_capacity(public.supplier_invoices) rename to supplier_order_capacity;
create function app.supplier_invoice_capacity(p_invoice public.supplier_invoices)
returns text
language sql
stable
set search_path = ''
as $$
  select case when app.is_own_supplier(p_invoice.supplier_id)
                   and not (p_invoice.finance_by is not null or p_invoice.direction_by is not null or cardinality(app.supplier_invoice_missing(p_invoice)) > 1) then null
              else app.supplier_order_capacity(p_invoice) end
$$;

-- Un compte sans dossier pourrait être celui du prestataire : il ne décide pas de sa facture.
create or replace function app.guard_provider_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.provider_suppliers x where x.supplier_id = new.supplier_id) then
    perform app.check_linked_account();
  end if;
  return new;
end;
$$;
create trigger guard_provider_approval before update on public.supplier_invoices
  for each row when (new.finance_by is distinct from old.finance_by or new.direction_by is distinct from old.direction_by)
  execute function app.guard_provider_approval();

-- De même, personne ne signe seul son propre paiement ni ne se remet l'argent de la caisse.
create or replace function app.guard_own_supplier_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_signs boolean := new.finance_by is distinct from old.finance_by or new.direction_by is distinct from old.direction_by;
begin
  if v_signs and exists (select 1 from public.provider_suppliers x where x.supplier_id = new.supplier_id) then
    perform app.check_linked_account();
  end if;
  if app.is_own_supplier(new.supplier_id) then
    if v_signs and not new.direction_required then
      raise exception 'Ce paiement est le vôtre : l''autre signataire le signe.' using errcode = '42501';
    end if;
    if new.method = 'CASH' and new.paid_by is distinct from old.paid_by then
      raise exception 'Cet argent est pour vous : un autre caissier vous le remet.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger guard_own_payment before update on public.supplier_payments
  for each row when (new.finance_by is distinct from old.finance_by or new.direction_by is distinct from old.direction_by or new.paid_by is distinct from old.paid_by)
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

-- Avancer le départ ferait passer l'écriture d'une paie dont le paiement, lui, n'en aurait jamais.
create or replace function app.guard_accounting_start()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.staff_dues_settled x where x.organization_id = new.organization_id and x.paid_on >= new.start_date) then
    raise exception 'Des paies sont notées « déjà payées » après cette date. Remettez-les d''abord à payer dans « Personnel », « Paiements ».' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger guard_settled_dues before update on public.accounting_settings
  for each row when (new.start_date < old.start_date) execute function app.guard_accounting_start();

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
      and p.proname in ('guard_staff_statement', 'provider_sessions', 'month_sessions', 'is_provider_in', 'is_own_supplier', 'record_any_supplier_invoice', 'supplier_order_missing', 'supplier_invoice_missing', 'guard_provider_approval', 'guard_accounting_start', 'supplier_order_issues', 'supplier_invoice_issues', 'supplier_order_capacity', 'supplier_invoice_capacity',
                        'guard_own_supplier_payment', 'staff_dues', 'staff_dues_all', 'require_settler')
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  for f in
    select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('set_employer_number', 'payroll_statement', 'provider_months', 'provider_session_list', 'record_supplier_invoice', 'record_provider_invoice', 'settle_staff_dues', 'unsettle_staff_due', 'list_settled_staff_dues')
  loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
