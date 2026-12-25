-- =============================================================================
-- Ressources humaines (5e tranche) : avances sur salaire, paiement du personnel, écritures de la paie.
--   * L'agent demande une avance (ou les RH pour lui) ; la direction l'accorde, jamais à soi-même ; la paie la retient toute seule.
--   * Salaires, avances, CNSS et impôts se paient comme un fournisseur : le comptable prépare, le directeur financier et/ou le directeur
--     signent, le comptable note le départ ; des espèces sortent d'une caisse ouverte.
--   * La paie validée passe en comptabilité en un seul montant : le salaire de chacun ne s'y lit jamais.
--   * Chaque agent est un tiers « Personnel », même sans compte SIGAP ; sans le droit de lire les salaires, on ne voit que son matricule.
-- Toute écriture passe par les fonctions de ce fichier.
-- =============================================================================

insert into public.permissions (code, module, action, description) values
  ('hr.grant_advances', 'hr', 'grant_advances', 'Accorder ou refuser une avance sur salaire, en régler la limite'),
  ('hr.pay_salaries',   'hr', 'pay_salaries',   'Payer les salaires, les avances, la CNSS et les impôts : voit le net à payer de chacun');

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values ('DIRECTEUR_FINANCIER', 'hr.grant_advances'), ('DIRECTEUR', 'hr.grant_advances'), ('COMPTABLE', 'hr.pay_salaries')) as v (role_code, perm)
join public.roles r on r.code = v.role_code
join public.permissions p on p.code = v.perm;

insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix)
select s.organization_id, s.facility_id, 'STAFF_PAYMENT', 'PP' from public.numbering_sequences s where s.document_type = 'EMPLOYEE';

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.salary_advance_rules (
  organization_id uuid primary key references public.organizations (id),
  -- Total des avances pas encore retenues, en pour cent du salaire de base ; la direction le règle librement.
  max_percent     int          not null default 50 check (max_percent between 0 and 1000),
  -- Nombre de paies sur lesquelles une avance peut se retenir.
  max_months      int          not null default 3 check (max_months between 1 and 24),
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid
);
comment on table public.salary_advance_rules is 'Limite des avances sur salaire, réglée par la direction.';

create table public.salary_advances (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  employee_id     uuid         not null,
  amount          bigint       not null check (amount between 1 and 100000000),
  -- Retenue en autant de paies.
  months          int          not null check (months between 1 and 24),
  reason          varchar(300),
  status          varchar(10)  not null default 'REQUESTED' check (status in ('REQUESTED', 'APPROVED', 'REFUSED', 'CANCELLED')),
  requested_by    uuid         not null references public.profiles (id),
  requested_at    timestamptz  not null default now(),
  decided_by      uuid         references public.profiles (id),
  decided_at      timestamptz,
  decision_note   varchar(300),
  cancelled_by    uuid         references public.profiles (id),
  cancelled_at    timestamptz,
  submission_id   uuid,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint salary_advances_submission_unique unique (organization_id, submission_id),
  constraint salary_advances_same_facility unique (id, facility_id),
  constraint salary_advances_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint salary_advances_employee foreign key (employee_id, facility_id) references public.employees (id, facility_id),
  constraint salary_advances_decided check (num_nonnulls(decided_by, decided_at) in (0, 2) and (status not in ('APPROVED', 'REFUSED') or decided_by is not null)
                                            and (status <> 'REFUSED' or decision_note is not null)),
  constraint salary_advances_two_people check (decided_by <> requested_by),
  constraint salary_advances_cancelled check (num_nonnulls(cancelled_by, cancelled_at) = case status when 'CANCELLED' then 2 else 0 end)
);
comment on table public.salary_advances is 'Avances sur salaire : demandées, accordées par la direction, payées, puis retenues par la paie.';
create index salary_advances_employee_idx on public.salary_advances (employee_id, requested_at desc);
create index salary_advances_facility_idx on public.salary_advances (facility_id, status);

create table public.staff_payments (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid         not null references public.organizations (id),
  facility_id         uuid         not null,
  payment_number      varchar(30)  not null,
  -- TAX : impôt retenu, redevance et VPS, payés ensemble à l'État.
  kind                varchar(10)  not null check (kind in ('SALARY', 'ADVANCE', 'CNSS', 'TAX')),
  -- Sans aucun nom : ce texte va en comptabilité.
  subject             varchar(150) not null,
  method              varchar(15)  not null check (method in ('CASH', 'CHEQUE', 'TRANSFER', 'MOBILE_MONEY')),
  treasury_account_id uuid,
  amount              bigint       not null check (amount > 0),
  reference           varchar(60),
  -- Personne qui a reçu les espèces.
  received_by         varchar(150),
  notes               varchar(300),
  direction_required  boolean      not null,
  status              varchar(10)  not null check (status in ('TO_SIGN', 'TO_PAY', 'PAID', 'REFUSED', 'CANCELLED')),
  recorded_by         uuid         not null references public.profiles (id),
  recorded_at         timestamptz  not null default now(),
  finance_by          uuid         references public.profiles (id),
  finance_at          timestamptz,
  direction_by        uuid         references public.profiles (id),
  direction_at        timestamptz,
  fees                bigint       not null default 0 check (fees >= 0),
  paid_on             date,
  paid_at             timestamptz,
  paid_by             uuid         references public.profiles (id),
  cash_session_id     uuid,
  ended_at            timestamptz,
  ended_by            uuid         references public.profiles (id),
  end_reason          varchar(300),
  submission_id       uuid,
  submission_hash     varchar(32),
  created_at          timestamptz  not null default now(),
  created_by          uuid         default auth.uid(),
  updated_at          timestamptz  not null default now(),
  updated_by          uuid,
  constraint staff_payments_number_unique unique (organization_id, payment_number),
  constraint staff_payments_submission_unique unique (organization_id, submission_id),
  constraint staff_payments_same_facility unique (id, facility_id),
  constraint staff_payments_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint staff_payments_account foreign key (treasury_account_id, organization_id) references public.accounting_accounts (id, organization_id),
  constraint staff_payments_session foreign key (cash_session_id, facility_id) references public.cash_sessions (id, facility_id),
  constraint staff_payments_cash check ((method = 'CASH') = (treasury_account_id is null) and (method <> 'CASH' or (amount < 100000 and status <> 'TO_SIGN' and kind in ('SALARY', 'ADVANCE')))),
  constraint staff_payments_fees check (fees = 0 or (method <> 'CASH' and paid_at is not null)),
  constraint staff_payments_cash_session check ((cash_session_id is not null) = (method = 'CASH' and paid_at is not null)),
  constraint staff_payments_finance check (num_nonnulls(finance_by, finance_at) in (0, 2)),
  constraint staff_payments_direction check (num_nonnulls(direction_by, direction_at) in (0, 2)),
  constraint staff_payments_paid check (num_nonnulls(paid_on, paid_at, paid_by) in (0, 3) and (status <> 'PAID' or paid_at is not null)
                                        and (paid_at is null or status in ('PAID', 'CANCELLED'))),
  constraint staff_payments_signed
    check (method = 'CASH' or status not in ('TO_PAY', 'PAID')
           or case when direction_required then finance_by is not null and direction_by is not null else num_nonnulls(finance_by, direction_by) >= 1 end),
  constraint staff_payments_two_people
    check (finance_by <> recorded_by and direction_by <> recorded_by and finance_by <> direction_by and (method <> 'CASH' or paid_by <> recorded_by)),
  constraint staff_payments_ended
    check ((status in ('REFUSED', 'CANCELLED')) = (num_nonnulls(ended_at, ended_by, end_reason) = 3) and num_nonnulls(ended_at, ended_by, end_reason) in (0, 3))
);
comment on table public.staff_payments is 'Paiements de la paie (PP) : salaires, avances, CNSS, impôts ; préparés, signés, puis payés.';
create index staff_payments_facility_idx on public.staff_payments (facility_id, status, recorded_at desc);
create index staff_payments_session_idx on public.staff_payments (cash_session_id) where cash_session_id is not null;
create index staff_payments_account_idx on public.staff_payments (treasury_account_id);
create trigger assign_number before insert on public.staff_payments
  for each row execute function app.assign_document_number('STAFF_PAYMENT', 'payment_number');

create table public.staff_payment_lines (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid         not null references public.organizations (id),
  facility_id      uuid         not null,
  staff_payment_id uuid         not null,
  -- Ce que la ligne paie : un bulletin, une avance, ou les cotisations d'une paie entière.
  payslip_id       uuid         references public.payslips (id),
  advance_id       uuid,
  run_id           uuid,
  employee_id      uuid,
  amount           bigint       not null check (amount > 0),
  created_at       timestamptz  not null default now(),
  constraint staff_payment_lines_payment foreign key (staff_payment_id, facility_id) references public.staff_payments (id, facility_id),
  constraint staff_payment_lines_advance foreign key (advance_id, facility_id) references public.salary_advances (id, facility_id),
  constraint staff_payment_lines_run foreign key (run_id, facility_id) references public.payroll_runs (id, facility_id),
  constraint staff_payment_lines_employee foreign key (employee_id, facility_id) references public.employees (id, facility_id),
  constraint staff_payment_lines_target check (num_nonnulls(payslip_id, advance_id, run_id) = 1 and (run_id is null) = (employee_id is not null))
);
comment on table public.staff_payment_lines is 'Ce que paie un paiement de la paie : bulletins, avances ou cotisations d''un mois.';
create index staff_payment_lines_payment_idx on public.staff_payment_lines (staff_payment_id);
create index staff_payment_lines_payslip_idx on public.staff_payment_lines (payslip_id) where payslip_id is not null;
create index staff_payment_lines_advance_idx on public.staff_payment_lines (advance_id) where advance_id is not null;
create index staff_payment_lines_run_idx on public.staff_payment_lines (run_id) where run_id is not null;

-- La banque rejette le virement d'une seule personne : l'argent revient, sa ligne redevient à payer, le reste du paiement tient.
create table public.staff_payment_returns (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid         not null references public.organizations (id),
  facility_id      uuid         not null,
  staff_payment_id uuid         not null,
  line_id          uuid         not null unique references public.staff_payment_lines (id),
  returned_on      date         not null,
  reason           varchar(300) not null,
  recorded_by      uuid         not null references public.profiles (id),
  recorded_at      timestamptz  not null default now(),
  constraint staff_payment_returns_payment foreign key (staff_payment_id, facility_id) references public.staff_payments (id, facility_id)
);
comment on table public.staff_payment_returns is 'Argent revenu pour une seule ligne d''un paiement parti.';
create index staff_payment_returns_payment_idx on public.staff_payment_returns (staff_payment_id);

-- Rien ne s'efface ; un paiement parti ne peut plus que s'annuler, une avance décidée ne change plus de montant.
create or replace function app.guard_staff_payment()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_free text[] := case tg_table_name
    when 'staff_payments' then array['status', 'reference', 'received_by', 'finance_by', 'finance_at', 'direction_by', 'direction_at', 'fees', 'paid_on', 'paid_at', 'paid_by',
                                     'cash_session_id', 'ended_at', 'ended_by', 'end_reason', 'updated_at', 'updated_by']
    when 'salary_advances' then array['status', 'decided_by', 'decided_at', 'decision_note', 'cancelled_by', 'cancelled_at', 'updated_at', 'updated_by']
    else '{}' end;
  v_end  text[] := array['status', 'ended_at', 'ended_by', 'end_reason', 'updated_at', 'updated_by'];
begin
  if tg_op <> 'UPDATE' then
    raise exception 'Un paiement ou une avance ne s''efface pas : annulez avec un motif.' using errcode = '22023';
  end if;
  if tg_table_name in ('staff_payment_lines', 'staff_payment_returns') or to_jsonb(old) ->> 'status' in ('REFUSED', 'CANCELLED')
     or (to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free)
     or (to_jsonb(old) ->> 'status' = 'PAID' and (to_jsonb(new) ->> 'status' <> 'CANCELLED' or (to_jsonb(new) - v_end) <> (to_jsonb(old) - v_end))) then
    raise exception 'Un paiement ou une avance ne se modifie pas : annulez puis recommencez.' using errcode = '22023';
  end if;
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['salary_advance_rules', 'salary_advances', 'staff_payments', 'staff_payment_lines', 'staff_payment_returns'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit_row(''hr'')', t);
    if t not in ('staff_payment_lines', 'staff_payment_returns') then
      execute format('create trigger set_created_by before insert on public.%I for each row execute function app.set_created_by()', t);
      execute format('create trigger set_updated_at before update on public.%I for each row execute function app.set_updated_at()', t);
    end if;
    if t <> 'salary_advance_rules' then
      execute format('create trigger guard_change before update or delete on public.%I for each row execute function app.guard_staff_payment()', t);
      execute format('create trigger guard_truncate before truncate on public.%I for each statement execute function app.guard_staff_payment()', t);
    end if;
  end loop;
end;
$$;

-- Tout le personnel lit la limite : elle décide de ce qu'il peut demander.
create policy salary_advance_rules_select on public.salary_advance_rules for select to authenticated
  using (organization_id = (select app.current_organization_id()));
create policy salary_advances_select on public.salary_advances for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (app.has_permission('hr.view_salary', facility_id) or employee_id = (select app.current_employee_id())));
create policy staff_payments_select on public.staff_payments for select to authenticated
  using (organization_id = (select app.current_organization_id()) and (app.has_permission('hr.view_salary', facility_id) or app.has_permission('hr.pay_salaries', facility_id)));
create policy staff_payment_lines_select on public.staff_payment_lines for select to authenticated
  using (organization_id = (select app.current_organization_id()) and (app.has_permission('hr.view_salary', facility_id) or app.has_permission('hr.pay_salaries', facility_id)));

create policy staff_payment_returns_select on public.staff_payment_returns for select to authenticated
  using (organization_id = (select app.current_organization_id()) and (app.has_permission('hr.view_salary', facility_id) or app.has_permission('hr.pay_salaries', facility_id)));

-- -----------------------------------------------------------------------------
-- Avances
-- -----------------------------------------------------------------------------
-- Un seul geste à la fois sur les paiements et les avances d'un établissement ; le calcul de la paie attend aussi son tour.
create or replace function app.lock_staff_payments(p_facility_id uuid)
returns void language sql set search_path = '' as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('staff-payments:' || p_facility_id::text, 0))
$$;

-- Avances en cours d'une personne : payées ou non, avec ce que les paies validées ont déjà retenu.
create or replace function app.advance_balances(p_employee_id uuid)
returns table (id uuid, amount bigint, months int, status text, paid_on date, paid_at timestamptz, repaid bigint)
language sql
stable
set search_path = ''
as $$
  select a.id, a.amount, a.months, a.status::text, p.paid_on, p.paid_at,
         coalesce((select sum((x ->> 'amount')::bigint) from public.payslips s cross join lateral jsonb_array_elements(s.data -> 'advances') x
                   where s.employee_id = a.employee_id and s.validated_at is not null and (x ->> 'id')::uuid = a.id), 0)::bigint
  from public.salary_advances a
  left join lateral (select y.paid_on, y.paid_at from public.staff_payment_lines l join public.staff_payments y on y.id = l.staff_payment_id
                     where l.advance_id = a.id and y.status = 'PAID' and not exists (select 1 from public.staff_payment_returns z where z.line_id = l.id)) p on true
  where a.employee_id = p_employee_id and a.status in ('REQUESTED', 'APPROVED')
$$;

-- Ce qu'une personne peut encore demander.
create or replace function app.advance_room(p_employee_id uuid, p_except uuid default null)
returns table (base_salary bigint, max_percent int, max_months int, allowed bigint, in_progress bigint, available bigint)
language sql
stable
set search_path = ''
as $$
  select t.base, r.percent, r.months, k.allowed, k.used, greatest(0, k.allowed - k.used)
  from public.employees e
  cross join lateral (select coalesce(max(x.max_percent), 50) as percent, coalesce(max(x.max_months), 3) as months from public.salary_advance_rules x where x.organization_id = e.organization_id) r
  cross join lateral (select coalesce(max(case when c.contract_type <> 'SESSIONAL' then x.base_salary
                                                    -- Payé à la vacation : le brut de sa dernière paie validée.
                                                    else (select s.gross from public.payslips s where s.employee_id = e.id and s.validated_at is not null order by s.month desc limit 1) end), 0)::bigint as base
                      from public.employment_contracts c cross join lateral app.contract_term_at(e.id, app.org_today(e.organization_id)) x
                      where c.id = x.contract_id and c.pay_profile = 'EMPLOYEE') t
  cross join lateral (select floor(t.base * r.percent / 100.0)::bigint as allowed,
                             coalesce((select sum(b.amount - b.repaid) from app.advance_balances(e.id) b where b.id is distinct from p_except), 0)::bigint as used) k
  where e.id = p_employee_id
$$;

create or replace function app.check_advance(p_employee_id uuid, p_amount bigint, p_months int, p_except uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_room record;
begin
  if (select e.departure_date from public.employees e where e.id = p_employee_id) is not null then
    raise exception 'Un départ est noté pour cette personne : plus d''avance possible.' using errcode = '22023';
  end if;
  select r.* into v_room from app.advance_room(p_employee_id, p_except) r;
  if v_room.base_salary = 0 and not app.advance_stopped(p_employee_id) then
    raise exception 'La limite d''un vacataire se calcule sur sa dernière paie validée : il n''en a pas encore.' using errcode = '22023';
  elsif v_room.base_salary = 0 then
    raise exception 'Une avance se retient sur un salaire : cette personne n''a pas de contrat de salarié en cours.' using errcode = '22023';
  end if;
  if p_months is null or p_months not between 1 and v_room.max_months then
    raise exception 'Une avance se retient sur % paie(s) au plus.', v_room.max_months using errcode = '22023';
  end if;
  if p_amount is null or p_amount < 1 then
    raise exception 'Indiquez un montant en FCFA entiers.' using errcode = '22023';
  end if;
  if p_amount > v_room.available then
    raise exception 'La limite est de % FCFA, avances en cours comprises : il reste % FCFA possibles.', app.fcfa(v_room.allowed), app.fcfa(v_room.available) using errcode = '22023';
  end if;
end;
$$;

-- Plus de paie pour la retenir : départ noté, ou plus de contrat de salarié.
create or replace function app.advance_stopped(p_employee_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select e.departure_date is not null or not exists (select 1 from app.contract_term_at(e.id, app.org_today(e.organization_id)) t join public.employment_contracts c on c.id = t.contract_id
                                                     where c.pay_profile = 'EMPLOYEE')
  from public.employees e where e.id = p_employee_id
$$;
create or replace function app.check_advances_payable(p_advances uuid[])
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_name text;
begin
  select e.last_name || ' ' || e.first_name into v_name from public.salary_advances a join public.employees e on e.id = a.employee_id
  where a.id = any (p_advances) and app.advance_stopped(e.id) order by 1 limit 1;
  if v_name is not null then
    raise exception '% part ou n''a plus de contrat de salarié : aucune paie ne retiendrait cette avance. Ne la payez pas, la direction l''annule.', v_name using errcode = '22023';
  end if;
end;
$$;

create or replace function public.request_salary_advance(p_employee_id uuid, p_amount bigint, p_months int, p_reason text default null, p_submission_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason   text := app.optional_text(p_reason, 300, 'Motif');
  v_employee public.employees;
  v_id       uuid;
begin
  select e.* into v_employee from public.employees e where e.id = p_employee_id and e.organization_id = app.current_organization_id();
  if v_employee.id is null then
    raise exception 'Ce dossier est introuvable.' using errcode = 'P0002';
  end if;
  -- Pour soi, ou les RH pour un agent (sans compte, par exemple).
  if v_employee.id is distinct from app.current_employee_id() then
    perform app.require_hr(v_employee.facility_id, 'hr.prepare_payroll');
  else
    perform app.require_hr(v_employee.facility_id, 'hr.self');
  end if;
  perform app.lock_staff_payments(v_employee.facility_id);
  if p_submission_id is not null then
    select a.id into v_id from public.salary_advances a where a.organization_id = v_employee.organization_id and a.submission_id = p_submission_id and a.requested_by = auth.uid();
    if v_id is not null then
      return v_id;
    end if;
  end if;
  perform app.check_advance(p_employee_id, p_amount, p_months, null);
  insert into public.salary_advances (organization_id, facility_id, employee_id, amount, months, reason, requested_by, submission_id)
  values (v_employee.organization_id, v_employee.facility_id, p_employee_id, p_amount, p_months, v_reason, auth.uid(), p_submission_id) returning id into v_id;
  return v_id;
end;
$$;
comment on function public.request_salary_advance is 'Demande une avance pour soi (hr.self), ou pour un agent (hr.prepare_payroll).';

create or replace function app.lock_advance(p_id uuid)
returns public.salary_advances
language plpgsql
set search_path = ''
as $$
declare
  v_row public.salary_advances;
begin
  select a.* into v_row from public.salary_advances a where a.id = p_id and a.organization_id = app.current_organization_id()
    and (app.has_permission('hr.view_salary', a.facility_id) or a.employee_id = app.current_employee_id());
  if auth.uid() is null or v_row.id is null then
    raise exception 'Cette avance est introuvable.' using errcode = 'P0002';
  end if;
  perform app.lock_staff_payments(v_row.facility_id);
  select a.* into v_row from public.salary_advances a where a.id = p_id for update;
  return v_row;
end;
$$;

create or replace function public.decide_salary_advance(p_id uuid, p_decision text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  public.salary_advances := app.lock_advance(p_id);
  v_note text := app.optional_text(p_note, 300, 'Motif');
begin
  perform app.require_hr(v_row.facility_id, 'hr.grant_advances');
  perform app.check_linked_account();
  if app.is_own_record(v_row.employee_id) then
    raise exception 'Personne ne décide de sa propre avance.' using errcode = '42501';
  end if;
  if v_row.requested_by = auth.uid() then
    raise exception 'Vous avez saisi cette demande : une autre personne la décide.' using errcode = '42501';
  end if;
  if v_row.status <> 'REQUESTED' then
    raise exception 'Cette demande a déjà été traitée. Rechargez la page.' using errcode = '40001';
  end if;
  if p_decision = 'REFUSED' then
    if v_note is null then
      raise exception 'Indiquez le motif du refus.' using errcode = '22023';
    end if;
  elsif p_decision = 'APPROVED' then
    -- Le salaire, la limite ou un départ ont pu changer depuis la demande.
    perform app.check_advance(v_row.employee_id, v_row.amount, v_row.months, v_row.id);
  else
    raise exception 'Accordez ou refusez l''avance.' using errcode = '22023';
  end if;
  update public.salary_advances a set status = p_decision, decided_by = auth.uid(), decided_at = now(), decision_note = v_note where a.id = p_id;
end;
$$;
comment on function public.decide_salary_advance is 'Accorde ou refuse une avance, jamais la sienne (hr.grant_advances).';

create or replace function public.cancel_salary_advance(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.salary_advances := app.lock_advance(p_id);
begin
  if v_row.employee_id is distinct from app.current_employee_id() and v_row.requested_by <> auth.uid() and not app.has_permission('hr.grant_advances', v_row.facility_id) then
    raise exception 'Seuls l''agent, la personne qui a saisi la demande ou la direction l''annulent.' using errcode = '42501';
  end if;
  if v_row.status not in ('REQUESTED', 'APPROVED') then
    raise exception 'Cette avance est déjà refusée ou annulée.' using errcode = '40001';
  end if;
  if exists (select 1 from public.staff_payment_lines l join public.staff_payments p on p.id = l.staff_payment_id where l.advance_id = p_id and p.status in ('TO_SIGN', 'TO_PAY', 'PAID') and not exists (select 1 from public.staff_payment_returns z where z.line_id = l.id)) then
    raise exception 'Un paiement est préparé ou parti pour cette avance : il faut d''abord l''annuler.' using errcode = '22023';
  end if;
  -- Son argent est revenu après une première retenue : la payer de nouveau remet tout d'aplomb. Sans contrat, la direction tranche.
  if exists (select 1 from app.advance_balances(v_row.employee_id) b where b.id = p_id and b.repaid > 0) and not (app.advance_stopped(v_row.employee_id) and app.has_permission('hr.grant_advances', v_row.facility_id)) then
    raise exception 'La paie a déjà retenu une partie de cette avance : payez-la de nouveau au lieu de l''annuler.' using errcode = '22023';
  end if;
  update public.salary_advances a set status = 'CANCELLED', cancelled_by = auth.uid(), cancelled_at = now() where a.id = p_id;
end;
$$;
comment on function public.cancel_salary_advance is 'Annule une avance pas encore mise en paiement : l''agent, qui l''a saisie, ou la direction.';

create or replace function public.set_salary_advance_rules(p_max_percent int, p_max_months int)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
begin
  if auth.uid() is null or v_org is null or not app.has_org_permission('hr.grant_advances') then
    raise exception 'Seule la direction règle la limite des avances.' using errcode = '42501';
  end if;
  if p_max_percent is null or p_max_percent not between 0 and 1000 or p_max_months is null or p_max_months not between 1 and 24 then
    raise exception 'La limite va de 0 à 1000 %% du salaire de base, sur 1 à 24 paies.' using errcode = '22023';
  end if;
  insert into public.salary_advance_rules (organization_id, max_percent, max_months) values (v_org, p_max_percent, p_max_months)
  on conflict (organization_id) do update set max_percent = excluded.max_percent, max_months = excluded.max_months
    where (salary_advance_rules.max_percent, salary_advance_rules.max_months) is distinct from (excluded.max_percent, excluded.max_months);
end;
$$;
comment on function public.set_salary_advance_rules is 'Règle la limite des avances sur salaire (hr.grant_advances, toute l''organisation).';

-- Pour l'écran de demande : sa propre marge, ou celle d'un agent pour les RH et la direction.
create or replace function public.salary_advance_room(p_employee_id uuid)
returns table (base_salary bigint, max_percent int, max_months int, allowed bigint, in_progress bigint, available bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (select 1 from public.employees e where e.id = p_employee_id and e.organization_id = app.current_organization_id()
       and (e.id = app.current_employee_id() or app.has_permission('hr.view_salary', e.facility_id))) then
    raise exception 'Ce dossier est introuvable.' using errcode = 'P0002';
  end if;
  return query select r.* from app.advance_room(p_employee_id) r;
end;
$$;
comment on function public.salary_advance_room is 'Limite des avances d''une personne et ce qu''il en reste (elle-même, ou hr.view_salary).';

-- Sans établissement : ses propres avances.
create or replace function public.list_salary_advances(p_facility_id uuid default null)
returns table (id uuid, employee_id uuid, employee_name text, employee_number text, amount bigint, months int, reason text, status text, requested_by_name text, requested_at timestamptz,
               decided_by_name text, decided_at timestamptz, decision_note text, payment_number text, payment_status text, paid_on date, repaid bigint, is_stopped boolean, can_decide boolean, can_cancel boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_own    uuid := app.current_employee_id();
  v_grants boolean := false;
  v_reads  boolean := p_facility_id is null or app.has_permission('hr.view_salary', p_facility_id);
begin
  if auth.uid() is null then
    raise exception 'Connectez-vous.' using errcode = '42501';
  end if;
  if p_facility_id is not null then
    if not app.has_permission('hr.pay_salaries', p_facility_id) then
      perform app.require_hr(p_facility_id, 'hr.view_salary');
    elsif p_facility_id not in (select app.current_facility_ids()) then
      raise exception 'Vous n''avez pas ce droit sur le personnel de cet établissement.' using errcode = '42501';
    end if;
    v_grants := app.has_permission('hr.grant_advances', p_facility_id);
  end if;
  return query
  select a.id, a.employee_id, e.last_name || ' ' || e.first_name, e.employee_number::text, a.amount, a.months, case when v_reads then a.reason::text end, a.status::text, app.person_name(a.requested_by), a.requested_at,
         app.person_name(a.decided_by), a.decided_at, case when v_reads then a.decision_note::text end, p.payment_number::text, p.status::text, p.paid_on, coalesce(b.repaid, 0),
         -- Une avance payée se retient encore sur la dernière paie : rien à réclamer avant sa validation.
         app.advance_stopped(a.employee_id) and (p.status is distinct from 'PAID' or exists (
           select 1 from public.payroll_runs r where r.facility_id = a.facility_id and r.status = 'VALIDATED'
             and r.month >= date_trunc('month', coalesce(e.departure_date, (select max(coalesce(least(c.ended_on, c.end_date), c.start_date)) from public.employment_contracts c
                                                                             where c.employee_id = e.id and c.status in ('ACTIVE', 'ENDED') and c.pay_profile = 'EMPLOYEE')))::date)),
         v_grants and v_own is not null and a.status = 'REQUESTED' and a.requested_by <> auth.uid() and not app.is_own_record(a.employee_id),
         a.status in ('REQUESTED', 'APPROVED') and p.id is null and (a.employee_id is not distinct from v_own or a.requested_by = auth.uid() or v_grants)
  from public.salary_advances a
  join public.employees e on e.id = a.employee_id
  left join lateral (select y.id, y.payment_number, y.status, y.paid_on from public.staff_payment_lines l join public.staff_payments y on y.id = l.staff_payment_id
                     where l.advance_id = a.id and y.status in ('TO_SIGN', 'TO_PAY', 'PAID') and not exists (select 1 from public.staff_payment_returns z where z.line_id = l.id)) p on true
  left join lateral (select x.repaid from app.advance_balances(a.employee_id) x where x.id = a.id) b on true
  where case when p_facility_id is null then a.employee_id = v_own else a.facility_id = p_facility_id end
  order by (a.status = 'REQUESTED') desc, a.requested_at desc limit 300;
end;
$$;
comment on function public.list_salary_advances is 'Ses propres avances, ou celles d''un établissement (hr.view_salary ou hr.pay_salaries).';

-- -----------------------------------------------------------------------------
-- La paie retient les avances payées
-- -----------------------------------------------------------------------------
alter function app.compute_payroll(public.payroll_runs, uuid) rename to compute_payroll_base;
create function app.compute_payroll(p_run public.payroll_runs, p_only uuid default null)
returns table (employee_id uuid, data jsonb, issues jsonb)
language plpgsql
set search_path = ''
as $$
declare
  v_last    date := (p_run.month + interval '1 month')::date - 1;
  r         record;
  a         record;
  v_leaving boolean;
  v_net     bigint;
  v_take    bigint;
  v_missing bigint;
  v_rest    bigint;
  v_total   bigint;
  v_lines   jsonb;
  v_taken   jsonb;
begin
  -- Aucune avance ne se paie ni ne s'annule pendant que la paie se valide.
  perform app.lock_staff_payments(p_run.facility_id);
  for r in select b.* from app.compute_payroll_base(p_run, p_only) b loop
    v_net := (r.data ->> 'net')::bigint;
    v_total := 0;
    v_missing := 0;
    v_rest := 0;
    v_lines := '[]';
    v_taken := '[]';
    select coalesce(e.departure_date <= v_last, false) into v_leaving from public.employees e where e.id = r.employee_id;
    for a in select b.id, b.paid_on, b.amount - b.repaid as remaining, ceil(b.amount::numeric / b.months)::bigint as share
             from app.advance_balances(r.employee_id) b
             -- Une avance payée après l'envoi au directeur financier attend la paie suivante.
             where b.paid_on <= v_last and b.paid_at <= coalesce(p_run.submitted_at, 'infinity') and b.amount > b.repaid order by b.paid_on, b.id loop
      -- La dernière paie reprend tout ce qui reste ; aucune ne descend sous zéro.
      v_take := least(a.remaining, case when v_leaving then a.remaining else a.share end);
      v_missing := v_missing + greatest(0, v_take - greatest(v_net, 0));
      v_take := least(v_take, greatest(v_net, 0));
      v_rest := v_rest + a.remaining - v_take;
      continue when v_take = 0;
      v_lines := v_lines || app.payroll_line('DEDUCTION', 'ADVANCE', 'Avance du ' || to_char(a.paid_on, 'DD/MM/YYYY'), v_take);
      v_taken := v_taken || jsonb_build_object('id', a.id, 'amount', v_take);
      v_net := v_net - v_take;
      v_total := v_total + v_take;
    end loop;
    employee_id := r.employee_id;
    data := r.data;
    issues := r.issues;
    if v_total > 0 then
      data := data || jsonb_build_object('lines', (r.data -> 'lines') || v_lines, 'advances', v_taken, 'advance_total', v_total, 'net', v_net);
    end if;
    if v_missing > 0 then
      issues := issues || jsonb_build_object('code', 'ADVANCE_LEFT', 'blocking', false, 'detail', v_missing::text);
    end if;
    -- Son contrat finit sans départ noté ni renouvellement : la paie suivante pourrait ne jamais venir.
    if not v_leaving and v_rest > 0 and not exists (select 1 from app.contract_term_at(r.employee_id, v_last + 1) t join public.employment_contracts c on c.id = t.contract_id
                                                    where c.pay_profile = 'EMPLOYEE') then
      issues := issues || jsonb_build_object('code', 'ADVANCE_ENDING', 'blocking', false, 'detail', v_rest::text);
    end if;
    return next;
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Paiements
-- -----------------------------------------------------------------------------
-- Ce qui est dû et qu'aucun paiement en cours ou parti ne couvre déjà.
create or replace function app.staff_dues(p_facility_id uuid)
returns table (kind text, target_id uuid, employee_id uuid, month date, amount bigint)
language sql
stable
set search_path = ''
as $$
  with live as materialized (
    select p.kind, coalesce(l.payslip_id, l.advance_id, l.run_id) as target_id from public.staff_payment_lines l join public.staff_payments p on p.id = l.staff_payment_id
    where p.facility_id = p_facility_id and p.status in ('TO_SIGN', 'TO_PAY', 'PAID') and not exists (select 1 from public.staff_payment_returns z where z.line_id = l.id)
  ), dues as (
    select 'SALARY' as kind, s.id as target_id, s.employee_id, s.month, s.net as amount from public.payslips s where s.facility_id = p_facility_id and s.validated_at is not null
    union all
    select 'ADVANCE', a.id, a.employee_id, null, a.amount from public.salary_advances a where a.facility_id = p_facility_id and a.status = 'APPROVED'
    union all
    select k.kind, r.id, null, r.month, case k.kind when 'CNSS' then t.cnss else t.tax end
    from public.payroll_runs r
    cross join lateral (select sum((s.data ->> 'cnss')::bigint + (s.data ->> 'cnss_employer')::bigint + (s.data ->> 'cnss_family')::bigint + (s.data ->> 'cnss_accident')::bigint)::bigint as cnss,
                               sum((s.data ->> 'tax')::bigint + (s.data ->> 'tv_fee')::bigint + (s.data ->> 'vps')::bigint)::bigint as tax from public.payslips s where s.run_id = r.id) t
    cross join (values ('CNSS'), ('TAX')) k (kind)
    where r.facility_id = p_facility_id and r.status = 'VALIDATED'
  )
  select d.* from dues d where d.amount > 0 and not exists (select 1 from live x where x.kind = d.kind and x.target_id = d.target_id)
$$;

create or replace function app.require_payer(p_facility_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not (app.has_permission('hr.pay_salaries', p_facility_id) or app.has_permission('hr.view_salary', p_facility_id)) then
    raise exception 'Vous n''avez pas le droit de lire les paiements du personnel.' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.staff_to_pay(p_facility_id uuid)
returns table (kind text, target_id uuid, employee_name text, employee_number text, month date, amount bigint, is_stopped boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.require_payer(p_facility_id);
  return query
  select d.kind, d.target_id, e.last_name || ' ' || e.first_name, e.employee_number::text, d.month, d.amount, d.kind = 'ADVANCE' and app.advance_stopped(d.employee_id)
  from app.staff_dues(p_facility_id) d left join public.employees e on e.id = d.employee_id
  order by d.month nulls first, 3, d.kind;
end;
$$;
comment on function public.staff_to_pay is 'Salaires, avances accordées, CNSS et impôts pas encore mis en paiement (hr.pay_salaries ou hr.view_salary).';

-- Un numéro de chèque ne sert qu'une fois, fournisseurs et personnel confondus ; rend le paiement qui l'utilise.
create or replace function app.cheque_in_use(p_account_id uuid, p_reference text)
returns text
language plpgsql
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('cheque:' || p_account_id::text, 0));
  return (select x.number from (
    select p.payment_number::text as number, p.reference, p.treasury_account_id, p.method, p.status from public.supplier_payments p
    union all select p.payment_number::text, p.reference, p.treasury_account_id, p.method, p.status from public.staff_payments p) x
    where x.treasury_account_id = p_account_id and x.method = 'CHEQUE' and x.status in ('TO_SIGN', 'TO_PAY', 'PAID') and app.plain_reference(x.reference) = app.plain_reference(p_reference) limit 1);
end;
$$;
create or replace function app.guard_supplier_cheque()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_number text := app.cheque_in_use(new.treasury_account_id, new.reference);
begin
  if v_number is not null then
    raise exception 'Le chèque % sert déjà au paiement %. Vérifiez son numéro.', new.reference, v_number using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger guard_cheque before insert on public.supplier_payments for each row when (new.method = 'CHEQUE') execute function app.guard_supplier_cheque();

create or replace function public.record_staff_payment(p_facility_id uuid, p_kind text, p_targets uuid[], p_method text, p_treasury_account_id uuid, p_reference text,
                                                       p_notes text default null, p_submission_id uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org       uuid := app.current_organization_id();
  v_reference text := app.optional_text(p_reference, 60, 'Numéro');
  v_notes     text := app.optional_text(p_notes, 300, 'Remarques');
  v_hash      text := md5(concat_ws('|', p_facility_id, p_kind, array_to_string(p_targets, ','), p_method, p_treasury_account_id, coalesce(p_reference, ''), coalesce(p_notes, '')));
  v_row       public.staff_payments;
  v_count     int := coalesce(cardinality(p_targets), 0);
  v_found     int;
  v_total     bigint;
  v_months    date[];
  v_employee  uuid;
  v_number    text;
  v_signers   boolean;
begin
  perform app.require_treasury(p_facility_id, 'hr.pay_salaries');
  perform app.lock_staff_payments(p_facility_id);
  if p_submission_id is not null then
    select p.* into v_row from public.staff_payments p where p.organization_id = v_org and p.submission_id = p_submission_id;
    if found then
      perform app.check_resubmission(v_hash, v_row.submission_hash);
      return v_row.id;
    end if;
  end if;
  if p_kind is null or p_kind not in ('SALARY', 'ADVANCE', 'CNSS', 'TAX') or p_method is null or p_method not in ('CASH', 'CHEQUE', 'TRANSFER', 'MOBILE_MONEY') then
    raise exception 'Choisissez ce qui est payé et le moyen de paiement.' using errcode = '22023';
  end if;
  if v_count not between 1 and 1000 or v_count <> (select count(distinct x) from unnest(p_targets) x) then
    raise exception 'Choisissez au moins une ligne à payer, chacune une seule fois.' using errcode = '22023';
  end if;
  select count(*), sum(d.amount), array_agg(distinct d.month) filter (where d.month is not null), min(d.employee_id::text)::uuid into v_found, v_total, v_months, v_employee
  from app.staff_dues(p_facility_id) d where d.kind = p_kind and d.target_id = any (p_targets);
  if v_found <> v_count then
    raise exception 'Une ligne choisie est déjà payée, en cours de paiement ou annulée. Rechargez la page.' using errcode = '40001';
  end if;

  if p_kind = 'ADVANCE' then
    perform app.check_advances_payable(p_targets);
  end if;
  if p_kind in ('SALARY', 'ADVANCE') and p_method in ('CASH', 'CHEQUE') and v_count > 1 then
    raise exception 'Des espèces ou un chèque paient une seule ligne à la fois. Pour plusieurs, choisissez un virement ou le mobile money.' using errcode = '22023';
  end if;
  if p_method = 'CASH' then
    if p_kind not in ('SALARY', 'ADVANCE') then
      raise exception 'La CNSS et les impôts se paient par la banque : virement ou chèque.' using errcode = '22023';
    end if;
    if p_treasury_account_id is not null then
      raise exception 'Des espèces sortent de la caisse : aucun compte n''est à choisir.' using errcode = '22023';
    end if;
    if v_total + (select coalesce(sum(p.amount), 0) from public.staff_payments p join public.staff_payment_lines l on l.staff_payment_id = p.id
                  where l.employee_id = v_employee and p.method = 'CASH' and p.status in ('TO_PAY', 'PAID') and (p.status = 'TO_PAY' or p.paid_on = app.org_today(v_org))) >= 100000 then
      raise exception 'À partir de 100 000 FCFA, bons du jour ou en attente compris, payez cette personne par chèque, virement ou mobile money.' using errcode = '22023';
    end if;
  elsif p_method = 'MOBILE_MONEY' then
    if p_kind not in ('SALARY', 'ADVANCE') then
      raise exception 'La CNSS et les impôts se paient par la banque : virement ou chèque.' using errcode = '22023';
    end if;
    perform app.check_treasury_account(p_treasury_account_id, '^55', 'Choisissez le compte mobile money qui paie (55).');
  else
    perform app.check_treasury_account(p_treasury_account_id, '^5[23]', 'Choisissez la banque qui paie (52 ou 53).');
    if p_method = 'CHEQUE' then
      if v_reference is null then
        raise exception 'Indiquez le numéro du chèque.' using errcode = '22023';
      end if;
      v_number := app.cheque_in_use(p_treasury_account_id, v_reference);
      if v_number is not null then
        raise exception 'Le chèque % sert déjà au paiement %. Vérifiez son numéro.', v_reference, v_number using errcode = '22023';
      end if;
    end if;
  end if;

  -- Un paiement groupé qui paie aussi un signataire demande les deux signatures : aucun ne signe seul pour lui-même.
  v_signers := v_count > 1 and exists (
    select 1 from app.staff_dues(p_facility_id) d join public.employees e on e.id = d.employee_id join public.user_roles u on u.user_id = e.profile_id and u.status = 'ACTIVE'
    join public.role_permissions rp on rp.role_id = u.role_id join public.permissions pm on pm.id = rp.permission_id and pm.code in ('treasury.sign', 'treasury.sign_direction')
    where d.kind = p_kind and d.target_id = any (p_targets));
  insert into public.staff_payments (organization_id, facility_id, kind, subject, method, treasury_account_id, amount, reference, notes, direction_required, status, recorded_by, submission_id, submission_hash)
  values (v_org, p_facility_id, p_kind,
          case p_kind when 'SALARY' then 'Salaires' when 'ADVANCE' then case when v_count = 1 then 'Avance sur salaire' else 'Avances sur salaire' end when 'CNSS' then 'CNSS' else 'Impôts sur les salaires' end
          || case when cardinality(v_months) = 1 then ', ' || app.month_name(v_months[1]) else '' end,
          p_method, p_treasury_account_id, v_total, v_reference, v_notes,
          p_method <> 'CASH' and (v_total >= (select s.high_value_threshold from app.get_purchasing_settings(v_org) s) or v_signers),
          case when p_method = 'CASH' then 'TO_PAY' else 'TO_SIGN' end, auth.uid(), p_submission_id, v_hash)
  returning * into v_row;
  insert into public.staff_payment_lines (organization_id, facility_id, staff_payment_id, payslip_id, advance_id, run_id, employee_id, amount)
  select v_org, p_facility_id, v_row.id, case p_kind when 'SALARY' then d.target_id end, case p_kind when 'ADVANCE' then d.target_id end,
         case when p_kind in ('CNSS', 'TAX') then d.target_id end, d.employee_id, d.amount
  from app.staff_dues(p_facility_id) d where d.kind = p_kind and d.target_id = any (p_targets);
  return v_row.id;
end;
$$;
comment on function public.record_staff_payment is
  'Prépare le paiement de salaires, d''avances, de la CNSS ou des impôts (hr.pay_salaries) : à signer, ou à remettre par le caissier pour des espèces.';

create or replace function app.lock_staff_payment(p_id uuid)
returns public.staff_payments
language plpgsql
set search_path = ''
as $$
declare
  v_row public.staff_payments;
begin
  select p.* into v_row from public.staff_payments p where p.id = p_id and p.organization_id = app.current_organization_id();
  if v_row.id is null or auth.uid() is null
     or not (app.has_permission('hr.pay_salaries', v_row.facility_id) or app.has_permission('hr.view_salary', v_row.facility_id)
             or (v_row.method = 'CASH' and app.has_permission('cash.pay_out', v_row.facility_id))) then
    raise exception 'Ce paiement est introuvable.' using errcode = 'P0002';
  end if;
  perform app.lock_staff_payments(v_row.facility_id);
  select p.* into v_row from public.staff_payments p where p.id = p_id for update;
  return v_row;
end;
$$;

-- La personne connectée est payée par ce paiement ; p_alone : elle seule.
create or replace function app.pays_oneself(p_payment_id uuid, p_alone boolean default false)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(case when p_alone then bool_and(app.is_own_record(l.employee_id)) else bool_or(app.is_own_record(l.employee_id)) end, false)
  from public.staff_payment_lines l where l.staff_payment_id = p_payment_id and l.employee_id is not null
$$;

-- En quelle qualité la personne connectée signe ce paiement ; vide si sa signature n'est pas attendue.
create or replace function app.staff_payment_capacity(p_payment public.staff_payments)
returns text
language sql
stable
set search_path = ''
as $$
  select case when p_payment.kind in ('SALARY', 'ADVANCE') and app.current_employee_id() is null then null
              when p_payment.status <> 'TO_SIGN' or p_payment.recorded_by = auth.uid() or auth.uid() in (p_payment.finance_by, p_payment.direction_by) then null
              -- Une seule signature : jamais celle d'une personne payée. À deux, l'autre signature suffit à la contrôler.
              when not p_payment.direction_required and app.pays_oneself(p_payment.id) then null
              when p_payment.finance_by is null and app.has_permission('treasury.sign', p_payment.facility_id) then 'FINANCE'
              when p_payment.direction_by is null and app.has_permission('treasury.sign_direction', p_payment.facility_id) then 'DIRECTION' end
$$;

create or replace function public.sign_staff_payment(p_id uuid, p_decision text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row      public.staff_payments := app.lock_staff_payment(p_id);
  v_reason   text := app.optional_text(p_reason, 300, 'Motif');
  v_capacity text := app.staff_payment_capacity(v_row);
begin
  if v_row.status <> 'TO_SIGN' then
    raise exception 'Ce paiement n''attend plus de signature. Rechargez la page.' using errcode = '40001';
  end if;
  if v_row.recorded_by = auth.uid() then
    raise exception 'Celui qui a préparé le paiement ne le signe pas.' using errcode = '42501';
  end if;
  if v_row.kind in ('SALARY', 'ADVANCE') then
    perform app.check_linked_account();
  end if;
  if v_capacity is null then
    raise exception 'Votre signature n''est pas attendue sur ce paiement : il vous est destiné, vous l''avez déjà signé, ou vous n''avez pas ce droit.' using errcode = '42501';
  end if;
  if p_decision = 'REFUSED' then
    if v_reason is null then
      raise exception 'Indiquez le motif du refus.' using errcode = '22023';
    end if;
    update public.staff_payments set status = 'REFUSED', ended_at = now(), ended_by = auth.uid(), end_reason = v_reason where id = p_id;
  elsif p_decision = 'SIGNED' then
    if v_row.kind = 'ADVANCE' then
      perform app.check_advances_payable(array(select l.advance_id from public.staff_payment_lines l where l.staff_payment_id = p_id));
    end if;
    if v_capacity = 'FINANCE' then
      v_row.finance_by := auth.uid();
      v_row.finance_at := now();
    else
      v_row.direction_by := auth.uid();
      v_row.direction_at := now();
    end if;
    update public.staff_payments
       set finance_by = v_row.finance_by, finance_at = v_row.finance_at, direction_by = v_row.direction_by, direction_at = v_row.direction_at,
           status = case when not v_row.direction_required or num_nonnulls(v_row.finance_by, v_row.direction_by) = 2 then 'TO_PAY' else 'TO_SIGN' end
     where id = p_id;
  else
    raise exception 'Décision inconnue.' using errcode = '22023';
  end if;
end;
$$;
comment on function public.sign_staff_payment is 'Signe ou refuse un paiement du personnel (treasury.sign ou treasury.sign_direction ; les deux à partir du seuil des achats).';

create or replace function public.complete_staff_payment(p_id uuid, p_paid_on date, p_reference text, p_fees bigint default 0)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row       public.staff_payments := app.lock_staff_payment(p_id);
  v_start     date := app.require_treasury(v_row.facility_id, 'hr.pay_salaries');
  v_reference text := app.optional_text(p_reference, 60, 'Numéro');
  v_signed    date := (greatest(v_row.finance_at, v_row.direction_at) at time zone (select o.timezone from public.organizations o where o.id = v_row.organization_id))::date;
begin
  if v_row.method = 'CASH' then
    raise exception 'Le caissier remet les espèces depuis sa caisse.' using errcode = '22023';
  end if;
  if v_row.status <> 'TO_PAY' then
    raise exception 'Ce paiement n''est pas prêt : il attend une signature, ou il est déjà payé ou annulé.' using errcode = '40001';
  end if;
  perform app.check_treasury_date(p_paid_on, v_start, 'Date du paiement');
  if p_paid_on < v_signed then
    raise exception 'Ce paiement a été signé le % : il ne peut pas être parti avant.', to_char(v_signed, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  if v_reference is null then
    raise exception 'Indiquez le numéro du chèque, du virement ou de la transaction.' using errcode = '22023';
  end if;
  if v_row.method = 'CHEQUE' and app.plain_reference(v_reference) <> app.plain_reference(v_row.reference) then
    raise exception 'Le chèque signé porte le numéro %. S''il a changé, annulez ce paiement et préparez-en un autre.', v_row.reference using errcode = '22023';
  end if;
  if coalesce(p_fees, 0) not between 0 and 1000000 then
    raise exception 'Indiquez des frais en FCFA entiers, 1 000 000 au plus.' using errcode = '22023';
  end if;
  perform app.check_treasury_account(v_row.treasury_account_id, '^5', 'Le compte qui paie est désactivé. Réactivez-le dans le plan comptable, ou annulez ce paiement.');
  perform app.check_fees_account(p_fees);
  update public.staff_payments set status = 'PAID', fees = coalesce(p_fees, 0), paid_on = p_paid_on, paid_at = clock_timestamp(), paid_by = auth.uid(), reference = v_reference where id = p_id;
end;
$$;
comment on function public.complete_staff_payment is 'Note qu''un paiement signé est parti : date et numéro (hr.pay_salaries).';

create or replace function public.pay_out_staff_cash(p_id uuid, p_received_by text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row      public.staff_payments;
  v_session  public.cash_sessions;
  v_received text := app.optional_text(p_received_by, 150, 'Personne qui reçoit');
  v_start    date;
  v_today    date := app.org_today(app.current_organization_id());
  v_employee uuid;
begin
  -- La session d'abord, comme à la caisse : la clôture attend la fin de la remise.
  select s.* into v_session from public.cash_sessions s
  where s.cashier_id = auth.uid() and s.organization_id = app.current_organization_id() and s.status = 'OPEN' for update;
  v_row := app.lock_staff_payment(p_id);
  v_start := app.require_treasury(v_row.facility_id, 'cash.pay_out');
  if v_session.id is null or v_session.facility_id <> v_row.facility_id then
    raise exception 'Ouvrez votre session de caisse avant de remettre des espèces.' using errcode = '22023';
  end if;
  -- Réponse perdue en route : le même caissier renvoie, sa sortie est déjà enregistrée.
  if v_row.status = 'PAID' and v_row.paid_by = auth.uid() and v_row.cash_session_id = v_session.id then
    return;
  end if;
  if v_row.method <> 'CASH' or v_row.status <> 'TO_PAY' then
    raise exception 'Ce bon n''est plus à payer : il est déjà payé ou annulé. Ne remettez pas l''argent.' using errcode = '22023';
  end if;
  select l.employee_id into v_employee from public.staff_payment_lines l where l.staff_payment_id = p_id;
  perform app.check_linked_account();
  if v_row.recorded_by = auth.uid() or app.is_own_record(v_employee) then
    raise exception 'Celui qui a préparé le bon, ou qui doit recevoir l''argent, ne remet pas les espèces.' using errcode = '42501';
  end if;
  if v_row.kind = 'ADVANCE' then
    perform app.check_advances_payable(array(select l.advance_id from public.staff_payment_lines l where l.staff_payment_id = p_id));
  end if;
  perform app.check_treasury_date(v_today, v_start, 'Date du paiement');
  if v_received is null then
    raise exception 'Indiquez qui a reçu les espèces.' using errcode = '22023';
  end if;
  if app.cash_session_expected_cash(v_session.id) < v_row.amount then
    raise exception 'Il n''y a que % FCFA attendus dans votre tiroir : demandez au comptable un autre moyen de paiement.',
      app.fcfa(app.cash_session_expected_cash(v_session.id)) using errcode = '22023';
  end if;
  if v_row.amount + (select coalesce(sum(p.amount), 0) from public.staff_payments p join public.staff_payment_lines l on l.staff_payment_id = p.id
                     where l.employee_id = v_employee and p.method = 'CASH' and p.status = 'PAID' and p.paid_on = v_today) >= 100000 then
    raise exception 'Cette personne a déjà reçu des espèces aujourd''hui : avec ce bon, elle atteindrait 100 000 FCFA.' using errcode = '22023';
  end if;
  update public.staff_payments set status = 'PAID', paid_on = v_today, paid_at = clock_timestamp(), paid_by = auth.uid(), cash_session_id = v_session.id, received_by = v_received where id = p_id;
end;
$$;
comment on function public.pay_out_staff_cash is 'Le caissier remet un salaire ou une avance en espèces ; elles sortent de sa session ouverte (cash.pay_out).';

-- Qui défait un paiement parti : la direction, sauf qui l'a préparé.
create or replace function app.may_undo_staff_payment(p_payment public.staff_payments)
returns boolean
language sql
stable
set search_path = ''
as $$
  select (app.has_permission('treasury.sign', p_payment.facility_id) or app.has_permission('treasury.sign_direction', p_payment.facility_id)) and p_payment.recorded_by <> auth.uid()
     and (p_payment.kind not in ('SALARY', 'ADVANCE') or app.current_employee_id() is not null)
$$;

-- L'annuler en entier : jamais qui en a reçu l'argent, seul ou dans un groupe d'avances. Un virement de salaires paie aussi toute la direction : elle le peut.
create or replace function app.may_cancel_paid_staff_payment(p_payment public.staff_payments)
returns boolean
language sql
stable
set search_path = ''
as $$
  select app.may_undo_staff_payment(p_payment) and not app.pays_oneself(p_payment.id, p_payment.kind = 'SALARY')
$$;

create or replace function public.cancel_staff_payment(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row     public.staff_payments;
  v_reason  text := app.optional_text(p_reason, 300, 'Motif');
  v_session public.cash_sessions;
begin
  select s.* into v_session from public.cash_sessions s
  where s.id = (select p.cash_session_id from public.staff_payments p where p.id = p_id and p.organization_id = app.current_organization_id()) for update;
  v_row := app.lock_staff_payment(p_id);
  if v_row.status not in ('TO_SIGN', 'TO_PAY', 'PAID') then
    raise exception 'Ce paiement est déjà refusé ou annulé.' using errcode = '40001';
  end if;
  if v_row.status = 'PAID' and not (app.has_permission('treasury.sign', v_row.facility_id) or app.has_permission('treasury.sign_direction', v_row.facility_id)) then
    raise exception 'Ce paiement est parti : seul le directeur financier ou le directeur l''annule.' using errcode = '42501';
  elsif v_row.status = 'PAID' and v_row.recorded_by = auth.uid() then
    raise exception 'Celui qui a préparé le paiement ne l''annule pas une fois parti.' using errcode = '42501';
  elsif v_row.status = 'PAID' and not app.may_cancel_paid_staff_payment(v_row) then
    raise exception 'Ce paiement vous a payé, ou votre compte n''est relié à aucun dossier : une autre personne de la direction l''annule.' using errcode = '42501';
  elsif v_row.status <> 'PAID' and not (app.has_permission('hr.pay_salaries', v_row.facility_id) or app.has_permission('treasury.sign', v_row.facility_id)) then
    raise exception 'Vous n''avez pas le droit d''annuler ce paiement.' using errcode = '42501';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi vous annulez ce paiement.' using errcode = '22023';
  end if;
  if exists (select 1 from public.staff_payment_returns z where z.staff_payment_id = p_id) then
    raise exception 'L''argent d''une personne est déjà revenu : notez les autres retours un par un.' using errcode = '22023';
  end if;
  if v_row.cash_session_id is not null then
    if v_session.id is distinct from v_row.cash_session_id then
      raise exception 'Ce bon vient d''être payé. Relisez-le avant de l''annuler.' using errcode = '40001';
    end if;
    if v_session.status <> 'OPEN' then
      raise exception 'La caisse qui a payé ce bon est clôturée : si l''agent rend l''argent, passez une écriture.' using errcode = '22023';
    end if;
  end if;
  update public.staff_payments set status = 'CANCELLED', ended_at = now(), ended_by = auth.uid(), end_reason = v_reason where id = p_id;
end;
$$;
comment on function public.cancel_staff_payment is 'Annule un paiement du personnel : le comptable tant qu''il n''est pas parti, ensuite la direction. Ce qu''il payait redevient à payer.';

create or replace function public.return_staff_payment_line(p_line_id uuid, p_returned_on date, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_line   public.staff_payment_lines;
  v_row    public.staff_payments;
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  select l.* into v_line from public.staff_payment_lines l where l.id = p_line_id;
  v_row := app.lock_staff_payment(v_line.staff_payment_id);
  if v_row.status <> 'PAID' or v_row.method = 'CASH' or v_line.employee_id is null then
    raise exception 'Seul l''argent d''un agent, parti par la banque ou le mobile money, peut revenir.' using errcode = '22023';
  end if;
  if not app.may_undo_staff_payment(v_row) or app.is_own_record(v_line.employee_id) then
    raise exception 'Le directeur financier ou le directeur note ce retour, jamais pour lui-même ni sur un paiement qu''il a préparé.' using errcode = '42501';
  end if;
  if exists (select 1 from public.staff_payment_returns z where z.line_id = p_line_id) then
    raise exception 'Ce retour est déjà noté. Rechargez la page.' using errcode = '40001';
  end if;
  if (select count(*) from public.staff_payment_lines l where l.staff_payment_id = v_row.id) = 1 then
    raise exception 'Ce paiement ne payait qu''une ligne : annulez-le.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi l''argent est revenu.' using errcode = '22023';
  end if;
  if p_returned_on is null or p_returned_on < v_row.paid_on or p_returned_on > app.org_today(v_row.organization_id) then
    raise exception 'L''argent est revenu entre le jour du paiement (%) et aujourd''hui.', to_char(v_row.paid_on, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  insert into public.staff_payment_returns (organization_id, facility_id, staff_payment_id, line_id, returned_on, reason, recorded_by)
  values (v_row.organization_id, v_row.facility_id, v_row.id, p_line_id, p_returned_on, v_reason, auth.uid());
end;
$$;
comment on function public.return_staff_payment_line is 'Note que l''argent d''une seule personne est revenu ; sa ligne redevient à payer (direction).';

create or replace function public.list_staff_payments(p_facility_id uuid)
returns table (id uuid, payment_number text, kind text, subject text, method text, account_name text, amount bigint, fees bigint, reference text, received_by text, notes text,
               direction_required boolean, status text, recorded_by_name text, recorded_at timestamptz, finance_name text, finance_at timestamptz, direction_name text, direction_at timestamptz,
               paid_on date, paid_by_name text, ended_by_name text, ended_at timestamptz, end_reason text, lines jsonb, can_sign boolean, can_complete boolean, can_cancel boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_pays  boolean;
  v_signs boolean;
begin
  perform app.require_payer(p_facility_id);
  v_pays := app.has_permission('hr.pay_salaries', p_facility_id);
  v_signs := app.has_permission('treasury.sign', p_facility_id);
  return query
  select p.id, p.payment_number::text, p.kind::text, p.subject::text, p.method::text, a.account_name::text, p.amount, p.fees, p.reference::text, p.received_by::text, p.notes::text,
         p.direction_required, p.status::text, app.person_name(p.recorded_by), p.recorded_at, app.person_name(p.finance_by), p.finance_at, app.person_name(p.direction_by), p.direction_at,
         p.paid_on, app.person_name(p.paid_by), app.person_name(p.ended_by), p.ended_at, p.end_reason::text,
         (select jsonb_agg(jsonb_build_object('id', l.id, 'name', e.last_name || ' ' || e.first_name, 'number', e.employee_number, 'month', coalesce(s.month, r.month), 'amount', l.amount,
                                              'returned_on', z.returned_on, 'return_reason', z.reason,
                                              'can_return', p.status = 'PAID' and p.method <> 'CASH' and l.employee_id is not null and z.id is null and k.undo and not app.is_own_record(l.employee_id)
                                                            and (select count(*) from public.staff_payment_lines o where o.staff_payment_id = p.id) > 1)
                           order by e.last_name, e.first_name, coalesce(s.month, r.month))
          from public.staff_payment_lines l left join public.employees e on e.id = l.employee_id left join public.payslips s on s.id = l.payslip_id left join public.payroll_runs r on r.id = l.run_id
                 left join public.staff_payment_returns z on z.line_id = l.id
          where l.staff_payment_id = p.id),
         app.staff_payment_capacity(p) is not null, v_pays and p.status = 'TO_PAY' and p.method <> 'CASH',
         case p.status when 'PAID' then app.may_cancel_paid_staff_payment(p) and not exists (select 1 from public.staff_payment_returns z where z.staff_payment_id = p.id) else p.status in ('TO_SIGN', 'TO_PAY') and (v_pays or v_signs) end
  from public.staff_payments p left join public.accounting_accounts a on a.id = p.treasury_account_id
  cross join lateral (select p.status = 'PAID' and app.may_undo_staff_payment(p) as undo) k
  where p.facility_id = p_facility_id
  order by (p.status in ('TO_SIGN', 'TO_PAY')) desc, p.recorded_at desc limit 300;
end;
$$;
comment on function public.list_staff_payments is 'Paiements du personnel avec le détail de chacun, ceux en cours d''abord (hr.pay_salaries ou hr.view_salary).';

-- -----------------------------------------------------------------------------
-- Caisse : les espèces remises au personnel sortent du tiroir
-- -----------------------------------------------------------------------------
create or replace function app.cash_session_expected_cash(p_session_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select (s.opening_float + coalesce((
    select sum(p.amount) from public.payments p
    join public.payment_methods m on m.id = p.payment_method_id
    where p.cash_session_id = s.id and p.status = 'COMPLETED' and m.method_type = 'CASH'
  ), 0) - coalesce((select sum(x.amount) from public.supplier_payments x where x.cash_session_id = s.id and x.status = 'PAID'), 0)
    - coalesce((select sum(x.amount) from public.staff_payments x where x.cash_session_id = s.id and x.status = 'PAID'), 0))::integer
  from public.cash_sessions s where s.id = p_session_id
$$;

create or replace function app.guard_drawer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if app.cash_session_expected_cash(new.cash_session_id) < 0 then
    raise exception 'Le tiroir n''a plus assez d''espèces pour rembourser ce patient : une partie a payé un fournisseur ou un agent. Attendez d''autres encaissements.'
      using errcode = '22023';
  end if;
  return null;
end;
$$;

-- Mêmes lectures qu'avant, avec le personnel ; kind dit quelle fonction paie le bon.
drop function public.cash_payments_to_make(uuid);
create function public.cash_payments_to_make(p_facility_id uuid)
returns table (id uuid, kind text, payment_number text, supplier_name text, beneficiary text, amount bigint, invoices text, recorded_by_name text, recorded_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) or not app.has_permission('cash.pay_out', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de remettre des espèces.' using errcode = '42501';
  end if;
  return query
  select x.* from (
    select p.id, 'SUPPLIER', p.payment_number::text, p.supplier_name::text, p.beneficiary::text, p.amount,
           (select string_agg(i.supplier_reference, ', ' order by i.invoice_date) from public.supplier_payment_lines l join public.supplier_invoices i on i.id = l.supplier_invoice_id
            where l.supplier_payment_id = p.id), app.person_name(p.recorded_by), p.recorded_at
    from public.supplier_payments p
    where p.facility_id = p_facility_id and p.organization_id = app.current_organization_id() and p.method = 'CASH' and p.status = 'TO_PAY'
    union all
    select p.id, 'STAFF', p.payment_number::text, e.last_name || ' ' || e.first_name, e.last_name || ' ' || e.first_name, p.amount, p.subject::text, app.person_name(p.recorded_by), p.recorded_at
    from public.staff_payments p join public.staff_payment_lines l on l.staff_payment_id = p.id join public.employees e on e.id = l.employee_id
    where p.facility_id = p_facility_id and p.organization_id = app.current_organization_id() and p.method = 'CASH' and p.status = 'TO_PAY'
      -- Le salaire d'un collègue ne se montre qu'à la caisse ouverte.
      and exists (select 1 from public.cash_sessions s where s.cashier_id = auth.uid() and s.facility_id = p_facility_id and s.status = 'OPEN')
  ) x (id, kind, number, name, beneficiary, amount, invoices, recorder, recorded) order by x.recorded limit 200;
end;
$$;
comment on function public.cash_payments_to_make is 'Bons de sortie de caisse que le caissier peut payer, fournisseurs et personnel (cash.pay_out).';

drop function public.cash_session_payouts(uuid);
create function public.cash_session_payouts(p_session_id uuid)
returns table (id uuid, kind text, payment_number text, supplier_name text, beneficiary text, amount bigint, invoices text, paid_at timestamptz, paid_by_name text, status text, end_reason text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_session public.cash_sessions;
  v_names   boolean;
begin
  select s.* into v_session from public.cash_sessions s where s.id = p_session_id and s.organization_id = app.current_organization_id()
    and (s.cashier_id = auth.uid() or app.has_permission('cash.validate_session', s.facility_id) or app.has_permission('cash.force_close', s.facility_id)
         or app.has_permission('report.view', s.facility_id));
  if auth.uid() is null or v_session.id is null then
    raise exception 'Cette session de caisse est introuvable.' using errcode = 'P0002';
  end if;
  -- Le montant versé à un agent dit son salaire : son nom ne se montre qu'au caissier qui a payé et à qui lit les salaires.
  v_names := v_session.cashier_id = auth.uid() or app.has_permission('hr.pay_salaries', v_session.facility_id) or app.has_permission('hr.view_salary', v_session.facility_id);
  return query
  select x.* from (
    select p.id, 'SUPPLIER', p.payment_number::text, p.supplier_name::text, p.beneficiary::text, p.amount,
           (select string_agg(i.supplier_reference, ', ' order by i.invoice_date) from public.supplier_payment_lines l join public.supplier_invoices i on i.id = l.supplier_invoice_id
            where l.supplier_payment_id = p.id), p.paid_at, app.person_name(p.paid_by), p.status::text, p.end_reason::text
    from public.supplier_payments p where p.cash_session_id = p_session_id
    union all
    select p.id, 'STAFF', p.payment_number::text, case when v_names then e.last_name || ' ' || e.first_name else 'Un agent' end, case when v_names then p.received_by else '' end, p.amount,
           p.subject::text, p.paid_at, app.person_name(p.paid_by), p.status::text, case when v_names then p.end_reason::text end
    from public.staff_payments p join public.staff_payment_lines l on l.staff_payment_id = p.id join public.employees e on e.id = l.employee_id where p.cash_session_id = p_session_id
  ) x (id, kind, number, name, beneficiary, amount, invoices, paid, payer, status, reason) order by x.paid;
end;
$$;
comment on function public.cash_session_payouts is 'Espèces remises pendant une session de caisse, aux fournisseurs et au personnel.';

-- -----------------------------------------------------------------------------
-- Comptabilité : chaque agent est un tiers
-- -----------------------------------------------------------------------------
-- L'annuaire donne l'identifiant du dossier à tout le personnel : le tiers en a un autre, sinon chacun relirait les noms derrière les matricules.
alter table public.employees add column accounting_id uuid not null default gen_random_uuid() constraint employees_accounting_unique unique;
comment on column public.employees.accounting_id is 'Tiers de l''agent en comptabilité ; jamais rendu par l''annuaire.';

create or replace function app.accounting_auxiliary_exists(p_org uuid, p_type text, p_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select case p_type
    when 'PATIENT' then exists (select 1 from public.patients x where x.id = p_id and x.organization_id = p_org)
    when 'INSURER' then exists (select 1 from public.insurers x where x.id = p_id and x.organization_id = p_org)
    when 'SUPPLIER' then exists (select 1 from public.pharmacy_suppliers x where x.id = p_id and x.organization_id = p_org)
    when 'STAFF' then exists (select 1 from public.employees x where p_id in (x.id, x.accounting_id) and x.organization_id = p_org)
                      or exists (select 1 from public.profiles x where x.id = p_id and x.organization_id = p_org)
    when 'OTHER' then exists (select 1 from public.accounting_third_parties x where x.id = p_id and x.organization_id = p_org)
    else false end
$$;

-- Une personne, un seul tiers : son dossier du personnel dès qu'elle en a un. Une contre-passation garde le tiers d'origine.
create or replace function app.use_staff_record()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.accounting_entries e where e.id = new.accounting_entry_id and e.reversal_of_entry_id is not null) then
    new.auxiliary_id := coalesce((select e.accounting_id from public.employees e where new.auxiliary_id in (e.id, e.profile_id) and e.organization_id = new.organization_id), new.auxiliary_id);
  end if;
  return new;
end;
$$;
-- Avant guard_change : les déclencheurs suivent l'ordre alphabétique.
create trigger a_staff_record before insert on public.accounting_entry_lines for each row when (new.auxiliary_type = 'STAFF') execute function app.use_staff_record();

-- Une avance ou une retenue touche à la paie : le nom de l'agent demande le droit de lire ou de payer les salaires, sinon son matricule.
create or replace function app.auxiliary_name(p_type text, p_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select case p_type
    when 'PATIENT' then (select case when app.has_permission('patient.view') then x.last_name || ' ' || x.first_name || ' (' || x.patient_number || ')'
                                     else x.patient_number end from public.patients x where x.id = p_id)
    when 'INSURER' then (select x.name from public.insurers x where x.id = p_id)
    when 'SUPPLIER' then (select x.name from public.pharmacy_suppliers x where x.id = p_id)
    when 'STAFF' then coalesce((select case when app.has_permission('hr.view_salary', x.facility_id) or app.has_permission('hr.pay_salaries', x.facility_id) then x.last_name || ' ' || x.first_name || ' (' || x.employee_number || ')'
                                            else x.employee_number end from public.employees x where x.accounting_id = p_id),
                               (select x.display_name from public.profiles x where x.id = p_id))
    when 'OTHER' then (select x.name from public.accounting_third_parties x where x.id = p_id) end
$$;

alter function public.search_accounting_parties(text, text) set schema app;
alter function app.search_accounting_parties(text, text) rename to search_other_parties;
create function public.search_accounting_parties(p_auxiliary_type text, p_search text)
returns table (id uuid, name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.current_organization_id();
  v_text  text := '%' || replace(replace(replace(app.normalize_text(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%';
begin
  if p_auxiliary_type is distinct from 'STAFF' then
    return query select x.* from app.search_other_parties(p_auxiliary_type, p_search) x;
    return;
  end if;
  if v_org is null or auth.uid() is null or not app.has_permission('accounting.view') then
    raise exception 'Vous n''avez pas le droit de lire la comptabilité.' using errcode = '42501';
  end if;
  return query
  select x.id, x.name from (
    select e.accounting_id, app.auxiliary_name('STAFF', e.accounting_id) from public.employees e
    where e.organization_id = v_org and (app.normalize_text(e.employee_number) like v_text or ((app.has_permission('hr.view_salary', e.facility_id) or app.has_permission('hr.pay_salaries', e.facility_id)) and app.normalize_text(e.last_name || ' ' || e.first_name) like v_text))
    union all
    -- Un compte sans dossier, ou qui a des écritures d'avant son dossier.
    select p.id, p.display_name::text || case when d.id is not null then ' (écritures d''avant son dossier)' else '' end
    from public.profiles p left join public.employees d on d.profile_id = p.id
    where p.organization_id = v_org and app.normalize_text(p.display_name) like v_text
      and (d.id is null or exists (select 1 from public.accounting_entry_lines l where l.auxiliary_type = 'STAFF' and l.auxiliary_id = p.id))
  ) x (id, name) order by 2 limit 50;
end;
$$;
comment on function public.search_accounting_parties is 'Cherche un tiers par son nom (accounting.view) ; un patient demande au moins trois lettres.';

-- -----------------------------------------------------------------------------
-- Comptabilité : comptes de la paie
-- -----------------------------------------------------------------------------
alter function app.accounting_mapping_rule(uuid, text) rename to accounting_base_mapping_rule;
create function app.accounting_mapping_rule(p_org uuid, p_code text)
returns table (fallback text, account_class smallint, auxiliary_type text, optional boolean)
language sql
stable
set search_path = ''
as $$
  select * from app.accounting_base_mapping_rule(p_org, p_code)
  union all
  select v.fallback, v.cls::smallint, v.aux, v.optional
  from (values
    ('SALARIES', null, 6, null, false),
    -- Sans tiers : le net de chacun reste dans la paie.
    ('SALARIES_DUE', null, 4, null, false),
    ('SALARY_ADVANCES', null, 4, 'STAFF', false),
    -- Une retenue (manque de caisse, saisie…) solde ce que l'agent doit.
    ('SALARY_DEDUCTIONS', 'CASHIER_SHORTAGE', 4, 'STAFF', true),
    ('BENEFITS_IN_KIND', null, 7, null, false), ('EXPENSE_REFUNDS', null, 6, null, false),
    ('SOCIAL_CHARGES', null, 6, null, false), ('PAYROLL_TAX', null, 6, null, false),
    ('CNSS_FAMILY', null, 4, null, false), ('CNSS_ACCIDENT', null, 4, null, false), ('CNSS_RETIREMENT', null, 4, null, false),
    ('SALARY_TAX_DUE', null, 4, null, false), ('PAYROLL_TAX_DUE', null, 4, null, false)
  ) as v (code, fallback, cls, aux, optional) where v.code = p_code
$$;

create or replace function public.accounting_usages()
returns table (code text, method_name text, account_id uuid, account_class smallint, auxiliary_type text, is_optional boolean, default_code text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
begin
  if v_org is null or auth.uid() is null or not app.has_permission('accounting.view') then
    raise exception 'Vous n''avez pas le droit de lire la comptabilité.' using errcode = '42501';
  end if;
  return query
  select u.code, u.method_name, m.account_id, r.account_class, r.auxiliary_type, r.optional, r.fallback
  from (
    select x.code, null::text as method_name, x.n from unnest(array['PATIENTS', 'INSURERS', 'SUPPLIERS', 'CASH', 'MOBILE_MONEY', 'CARD', 'TRANSFER', 'CHEQUE',
      'CASH_SURPLUS', 'CASH_SHORTAGE', 'CASHIER_SHORTAGE', 'HEALTH_PURCHASES', 'VAT_COLLECTED', 'VAT_DEDUCTIBLE', 'AIB', 'BANK_FEES', 'INSURER_LOSS',
      'ASSET_SUPPLIERS', 'VAT_ASSETS', 'DEPRECIATION', 'DISPOSAL_VALUE', 'DISPOSAL_PROCEEDS', 'DISPOSAL_RECEIVABLE',
      'SALARIES', 'SALARIES_DUE', 'SALARY_ADVANCES', 'SALARY_DEDUCTIONS', 'BENEFITS_IN_KIND', 'EXPENSE_REFUNDS', 'SOCIAL_CHARGES', 'PAYROLL_TAX',
      'CNSS_FAMILY', 'CNSS_ACCIDENT', 'CNSS_RETIREMENT', 'SALARY_TAX_DUE', 'PAYROLL_TAX_DUE']) with ordinality as x (code, n)
    union all
    select 'REVENUE_' || c.name, null, 100 + c.n from unnest(app.service_categories()) with ordinality as c (name, n)
    union all
    select 'PAYMENT_' || p.code, p.name::text, 200 from public.payment_methods p where p.organization_id = v_org and p.is_active
  ) u
  cross join lateral app.accounting_mapping_rule(v_org, u.code) r
  left join public.accounting_mappings m on m.organization_id = v_org and m.code = u.code
  order by u.n, u.code;
end;
$$;

create or replace function app.install_payroll_accounting(p_org uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_parent record;
begin
  -- Un compte par organisme ; un compte général qui a déjà des écritures, ou un usage, garde tout.
  for v_parent in
    select * from (values
      ('431', array['4311', '4312', '4313', '4318'], array['CNSS, prestations familiales', 'CNSS, accidents du travail', 'CNSS, retraite', 'CNSS, autres cotisations']),
      ('447', array['4472', '4478'], array['État, impôts sur les salaires', 'État, autres impôts retenus']),
      ('641', array['6411', '6412', '6413', '6418'], array['Impôts fonciers et taxes annexes', 'Patentes, licences et taxes annexes', 'Taxes sur les salaires (VPS)', 'Autres impôts et taxes directs'])
    ) as v (number, subs, names)
  loop
    update public.accounting_accounts a set allows_posting = false
    where a.organization_id = p_org and a.account_number = v_parent.number and a.allows_posting
      and not exists (select 1 from public.accounting_entry_lines l where l.account_id = a.id)
      and not exists (select 1 from public.accounting_mappings m where m.account_id = a.id);
    insert into public.accounting_accounts (organization_id, account_number, account_name)
    select p_org, x.number, x.name from unnest(v_parent.subs, v_parent.names) x (number, name)
    where exists (select 1 from public.accounting_accounts a where a.organization_id = p_org and a.account_number = v_parent.number and not a.allows_posting)
    on conflict (organization_id, account_number) do nothing;
  end loop;
  -- 422 ne suit plus chaque agent : la paie y passe en un seul montant.
  update public.accounting_accounts a set auxiliary_type = null
  where a.organization_id = p_org and a.account_number = '422' and a.auxiliary_type = 'STAFF'
    and not exists (select 1 from public.accounting_entry_lines l where l.account_id = a.id);

  insert into public.accounting_mappings (organization_id, code, account_id)
  select p_org, v.code, a.id
  from (values ('SALARIES', array['661'], null), ('SALARIES_DUE', array['422'], null), ('SALARY_ADVANCES', array['421'], 'STAFF'), ('BENEFITS_IN_KIND', array['78'], null),
               ('EXPENSE_REFUNDS', array['638'], null), ('SOCIAL_CHARGES', array['664'], null), ('PAYROLL_TAX', array['6413', '641'], null),
               ('CNSS_FAMILY', array['4311', '431'], null), ('CNSS_ACCIDENT', array['4312', '431'], null), ('CNSS_RETIREMENT', array['4313', '431'], null),
               ('SALARY_TAX_DUE', array['4472', '447'], null), ('PAYROLL_TAX_DUE', array['442'], null)) as v (code, numbers, aux)
  cross join lateral (select x.id from public.accounting_accounts x where x.organization_id = p_org and x.account_number = any (v.numbers) and x.allows_posting and x.is_active
                        and x.auxiliary_type is not distinct from v.aux order by length(x.account_number) desc limit 1) a
  on conflict (organization_id, code) do nothing;

  -- La paie, les avances et leurs paiements passent tout seuls : ces modèles les compteraient deux fois.
  update public.accounting_entry_templates set is_active = false
  where organization_id = p_org and is_active and name in ('Salaire dû à un agent', 'Cotisations sociales de l''employeur', 'Cotisations CNSS payées par banque',
                                                          'Impôts retenus sur salaires payés par banque', 'Salaire payé par banque', 'Avance sur salaire en espèces');
end;
$$;
create or replace function app.install_payroll_accounting_on_start()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.install_payroll_accounting(new.organization_id);
  return null;
end;
$$;
-- Après les autres installations : les déclencheurs suivent l'ordre alphabétique.
create trigger install_zzz_payroll after insert on public.accounting_settings
  for each row execute function app.install_payroll_accounting_on_start();
select app.install_payroll_accounting(s.organization_id) from public.accounting_settings s;

-- -----------------------------------------------------------------------------
-- Comptabilité : écritures de la paie et de ses paiements
-- -----------------------------------------------------------------------------
alter table public.accounting_entries drop constraint accounting_entries_source_type_check;
alter table public.accounting_entries add constraint accounting_entries_source_type_check
  check (source_type in ('INVOICE', 'PAYMENT', 'WAIVER', 'CASH_SESSION', 'SUPPLIER_INVOICE', 'SUPPLIER_PAYMENT', 'INSURER_SETTLEMENT', 'FUNDS_TRANSFER',
                         'YEAR_RESULT', 'DEPRECIATION', 'ASSET_DISPOSAL', 'PAYROLL', 'STAFF_PAYMENT', 'STAFF_RETURN'));

alter function app.accounting_sources(uuid) rename to accounting_asset_sources;
create function app.accounting_sources(p_org uuid)
returns table (facility_id uuid, source_type text, source_id uuid, source_event text, operation_date date, reference text, amount bigint,
               needs_account boolean, rank int)
language sql
stable
set search_path = ''
as $$
  with s as (select x.start_date, o.timezone from public.accounting_settings x join public.organizations o on o.id = x.organization_id where x.organization_id = p_org),
  docs as (
    -- Charge du mois payé : son dernier jour, ou le jour de la validation si elle vient avant.
    select r.facility_id, 'PAYROLL' as source_type, r.id as source_id, least((r.month + interval '1 month')::date - 1, (r.validated_at at time zone s.timezone)::date) as on_date,
           'PAIE-' || to_char(r.month, 'YYYY-MM') as reference, (select sum(p.gross + p.employer_cost + (p.data ->> 'reimbursements')::bigint) from public.payslips p where p.run_id = r.id)::bigint as amount,
           true as is_ready, null::timestamptz as cancelled_at, 12 as rank
    from s, public.payroll_runs r where r.organization_id = p_org and r.status = 'VALIDATED'
    union all
    -- Les espèces attendent la validation de leur session, comme les encaissements.
    select p.facility_id, 'STAFF_PAYMENT', p.id, p.paid_on, p.payment_number::text, p.amount + p.fees, p.status = 'PAID' and (p.cash_session_id is null or c.status = 'VALIDATED'),
           case when p.status = 'CANCELLED' then p.ended_at end, 13
    from public.staff_payments p left join public.cash_sessions c on c.id = p.cash_session_id
    where p.organization_id = p_org and p.paid_at is not null
    union all
    select z.facility_id, 'STAFF_RETURN', z.id, z.returned_on, p.payment_number::text, l.amount, true, null, 13
    from public.staff_payment_returns z join public.staff_payments p on p.id = z.staff_payment_id join public.staff_payment_lines l on l.id = z.line_id
    where z.organization_id = p_org
  )
  select * from app.accounting_asset_sources(p_org)
  union all
  select d.facility_id, d.source_type, d.source_id, 'POST', d.on_date, d.reference, d.amount, false, d.rank
  from s, docs d
  where d.is_ready and d.on_date >= s.start_date
    -- Une paie sans aucun montant n'a rien à écrire.
    and d.amount > 0
    and not exists (select 1 from public.accounting_entries e where e.source_type = d.source_type and e.source_id = d.source_id and e.source_event = 'POST')
  union all
  select d.facility_id, d.source_type, d.source_id, 'CANCEL', greatest((d.cancelled_at at time zone s.timezone)::date, e.entry_date), d.reference, d.amount, false, 14
  from s, docs d
  join public.accounting_entries e on e.source_type = d.source_type and e.source_id = d.source_id and e.source_event = 'POST' and e.reversed_by_entry_id is null
  where d.cancelled_at is not null
$$;

-- Une ligne au débit ou au crédit ; rien pour un montant nul.
create or replace function app.entry_line(p_org uuid, p_usage text, p_side text, p_amount bigint, p_description text default null, p_auxiliary uuid default null)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case when coalesce(p_amount, 0) = 0 then '[]'::jsonb
              else jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('account_id', app.mapped_account(p_org, p_usage), p_side, p_amount, 'description', p_description, 'auxiliary_id', p_auxiliary))) end
$$;

create or replace function app.post_payroll(p_org uuid, p_id uuid, p_date date, p_operation_date date)
returns public.accounting_entries
language plpgsql
set search_path = ''
as $$
declare
  v_run   public.payroll_runs;
  t       record;
  r       record;
  v_lines jsonb := '[]'::jsonb;
begin
  select x.* into v_run from public.payroll_runs x where x.id = p_id;
  select sum(p.gross)::bigint as gross, sum(p.net)::bigint as net,
         sum((p.data ->> 'cnss')::bigint)::bigint as cnss, sum((p.data ->> 'tax')::bigint + (p.data ->> 'tv_fee')::bigint)::bigint as tax,
         sum((p.data ->> 'benefits')::bigint)::bigint as benefits, sum((p.data ->> 'reimbursements')::bigint)::bigint as refunds, sum((p.data ->> 'deductions')::bigint)::bigint as deductions,
         sum(coalesce((p.data ->> 'advance_total')::bigint, 0))::bigint as advances, sum((p.data ->> 'cnss_employer')::bigint)::bigint as retirement,
         sum((p.data ->> 'cnss_family')::bigint)::bigint as family, sum((p.data ->> 'cnss_accident')::bigint)::bigint as accident, sum((p.data ->> 'vps')::bigint)::bigint as vps
  into t from public.payslips p where p.run_id = p_id;
  -- Le brut devient dû, puis ce qui en est retenu.
  v_lines := app.entry_line(p_org, 'SALARIES', 'debit', t.gross, 'Salaires bruts') || app.entry_line(p_org, 'EXPENSE_REFUNDS', 'debit', t.refunds, 'Frais remboursés aux agents')
    || app.entry_line(p_org, 'SALARIES_DUE', 'credit', t.gross + t.refunds, 'Salaires dus')
    || app.entry_line(p_org, 'SALARIES_DUE', 'debit', t.cnss + t.tax + t.advances + t.deductions + t.benefits, 'Retenues sur les salaires')
    || app.entry_line(p_org, 'CNSS_RETIREMENT', 'credit', t.cnss, 'Retraite, part des agents') || app.entry_line(p_org, 'SALARY_TAX_DUE', 'credit', t.tax, 'Impôt retenu et redevance')
    || app.entry_line(p_org, 'BENEFITS_IN_KIND', 'credit', t.benefits, 'Avantages en nature');
  for r in select p.employee_id, coalesce((p.data ->> 'advance_total')::bigint, 0) as advances, (p.data ->> 'deductions')::bigint as deductions
           from public.payslips p where p.run_id = p_id order by p.payslip_number loop
    v_lines := v_lines || app.entry_line(p_org, 'SALARY_ADVANCES', 'credit', r.advances, 'Avance retenue', r.employee_id)
      || app.entry_line(p_org, 'SALARY_DEDUCTIONS', 'credit', r.deductions, 'Retenue sur salaire', r.employee_id);
  end loop;
  -- La part de la clinique.
  v_lines := v_lines || app.entry_line(p_org, 'SOCIAL_CHARGES', 'debit', t.retirement + t.family + t.accident, 'CNSS, part de la clinique') || app.entry_line(p_org, 'PAYROLL_TAX', 'debit', t.vps, 'VPS')
    || app.entry_line(p_org, 'CNSS_FAMILY', 'credit', t.family, 'Prestations familiales') || app.entry_line(p_org, 'CNSS_ACCIDENT', 'credit', t.accident, 'Accidents du travail')
    || app.entry_line(p_org, 'CNSS_RETIREMENT', 'credit', t.retirement, 'Retraite, part de la clinique') || app.entry_line(p_org, 'PAYROLL_TAX_DUE', 'credit', t.vps, 'VPS');
  return app.insert_entry(p_org, v_run.facility_id, 'OD', p_date, p_operation_date, 'PAIE-' || to_char(v_run.month, 'YYYY-MM'), 'Paie, ' || app.month_name(v_run.month), v_lines,
                          'AUTO', 'POSTED', 'PAYROLL', p_id, 'POST', null, null, null);
end;
$$;

create or replace function app.post_staff_payment(p_org uuid, p_id uuid, p_date date, p_operation_date date)
returns public.accounting_entries
language plpgsql
set search_path = ''
as $$
declare
  v_pay     public.staff_payments;
  v_account uuid;
  t         record;
  r         record;
  v_lines   jsonb := '[]'::jsonb;
begin
  select p.* into v_pay from public.staff_payments p where p.id = p_id for share;
  if v_pay.status <> 'PAID' then
    raise exception 'Le paiement % vient d''être annulé.', v_pay.payment_number using errcode = '40001';
  end if;
  v_account := coalesce(v_pay.treasury_account_id, app.cash_account(p_org));
  if v_pay.kind = 'SALARY' then
    v_lines := app.entry_line(p_org, 'SALARIES_DUE', 'debit', v_pay.amount);
  elsif v_pay.kind = 'ADVANCE' then
    for r in select l.employee_id, l.amount from public.staff_payment_lines l where l.staff_payment_id = p_id order by l.id loop
      v_lines := v_lines || app.entry_line(p_org, 'SALARY_ADVANCES', 'debit', r.amount, 'Avance sur salaire', r.employee_id);
    end loop;
  else
    select sum((s.data ->> 'cnss')::bigint + (s.data ->> 'cnss_employer')::bigint)::bigint as retirement, sum((s.data ->> 'cnss_family')::bigint)::bigint as family,
           sum((s.data ->> 'cnss_accident')::bigint)::bigint as accident, sum((s.data ->> 'tax')::bigint + (s.data ->> 'tv_fee')::bigint)::bigint as tax, sum((s.data ->> 'vps')::bigint)::bigint as vps
    into t from public.staff_payment_lines l join public.payslips s on s.run_id = l.run_id where l.staff_payment_id = p_id;
    v_lines := case v_pay.kind
      when 'CNSS' then app.entry_line(p_org, 'CNSS_FAMILY', 'debit', t.family) || app.entry_line(p_org, 'CNSS_ACCIDENT', 'debit', t.accident) || app.entry_line(p_org, 'CNSS_RETIREMENT', 'debit', t.retirement)
      else app.entry_line(p_org, 'SALARY_TAX_DUE', 'debit', t.tax) || app.entry_line(p_org, 'PAYROLL_TAX_DUE', 'debit', t.vps) end;
  end if;
  return app.insert_entry(p_org, v_pay.facility_id,
    (select case when a.account_number ~ '^5[1-4]' then 'BQ' when a.account_number ~ '^57' then 'CA' else 'MM' end from public.accounting_accounts a where a.id = v_account),
    p_date, p_operation_date, v_pay.payment_number,
    left(v_pay.subject || case v_pay.method when 'CASH' then ', en espèces' when 'CHEQUE' then ', chèque ' || v_pay.reference when 'TRANSFER' then ', virement ' || v_pay.reference
                                            else ', mobile money ' || v_pay.reference end, 200),
    v_lines || case when v_pay.fees > 0 then app.entry_line(p_org, 'BANK_FEES', 'debit', v_pay.fees) else '[]'::jsonb end
      || jsonb_build_array(jsonb_build_object('account_id', v_account, 'credit', v_pay.amount + v_pay.fees)),
    'AUTO', 'POSTED', 'STAFF_PAYMENT', p_id, 'POST', null, null, null);
end;
$$;

-- La banque a rendu l'argent d'une personne : la dette envers elle revient.
create or replace function app.post_staff_return(p_org uuid, p_id uuid, p_date date, p_operation_date date)
returns public.accounting_entries
language plpgsql
set search_path = ''
as $$
declare
  v_pay  public.staff_payments;
  v_line public.staff_payment_lines;
begin
  select l.* into v_line from public.staff_payment_returns z join public.staff_payment_lines l on l.id = z.line_id where z.id = p_id;
  select p.* into v_pay from public.staff_payments p where p.id = v_line.staff_payment_id;
  return app.insert_entry(p_org, v_pay.facility_id, (select case when a.account_number ~ '^5[1-4]' then 'BQ' else 'MM' end from public.accounting_accounts a where a.id = v_pay.treasury_account_id),
    p_date, p_operation_date, v_pay.payment_number, 'Paiement revenu : ' || v_pay.subject,
    jsonb_build_array(jsonb_build_object('account_id', v_pay.treasury_account_id, 'debit', v_line.amount))
      || case when v_line.advance_id is null then app.entry_line(p_org, 'SALARIES_DUE', 'credit', v_line.amount)
              else app.entry_line(p_org, 'SALARY_ADVANCES', 'credit', v_line.amount, 'Avance revenue', v_line.employee_id) end,
    'AUTO', 'POSTED', 'STAFF_RETURN', p_id, 'POST', null, null, null);
end;
$$;

alter function app.post_source(uuid, text, uuid, text, date, jsonb) rename to post_asset_source;
create function app.post_source(p_org uuid, p_type text, p_id uuid, p_event text, p_operation_date date, p_charges jsonb)
returns public.accounting_entries
language plpgsql
set search_path = ''
as $$
declare
  v_date date := app.accounting_open_date(p_org, p_operation_date);
begin
  -- L'annulation (même écriture en négatif) est la même pour tous.
  if p_event <> 'POST' or p_type not in ('PAYROLL', 'STAFF_PAYMENT', 'STAFF_RETURN') then
    return app.post_asset_source(p_org, p_type, p_id, p_event, p_operation_date, p_charges);
  end if;
  if v_date is null then
    raise exception 'Aucun mois n''est ouvert pour une opération du %.', to_char(p_operation_date, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  if p_type = 'PAYROLL' then
    return app.post_payroll(p_org, p_id, v_date, p_operation_date);
  end if;
  if p_type = 'STAFF_RETURN' then
    return app.post_staff_return(p_org, p_id, v_date, p_operation_date);
  end if;
  return app.post_staff_payment(p_org, p_id, v_date, p_operation_date);
end;
$$;

-- Avant de clôturer un mois : la paie de ce mois et les paiements signés jamais notés comme partis.
alter function public.accounting_period_checks(uuid) set schema app;
alter function app.accounting_period_checks(uuid) rename to accounting_earlier_checks;
create function public.accounting_period_checks(p_period_id uuid)
returns table (code text, is_blocking boolean, items bigint, detail text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.current_organization_id();
  v_period public.accounting_periods;
begin
  -- Contrôle aussi le droit et l'existence du mois.
  return query select * from app.accounting_earlier_checks(p_period_id);
  select p.* into v_period from public.accounting_periods p where p.id = p_period_id;
  return query
  select x.code, false, x.items, x.detail from (
    select 1 as n, 'PAYROLL_MISSING' as code, count(*) as items, min(f.name)::text as detail from public.facilities f
    where f.organization_id = v_org
      and exists (select 1 from public.payroll_runs r where r.facility_id = f.id and r.status <> 'CANCELLED' and r.month <= v_period.start_date)
      and not exists (select 1 from public.payroll_runs r where r.facility_id = f.id and r.status = 'VALIDATED' and r.month >= v_period.start_date)
    union all
    select 2, 'STAFF_PAYMENTS_TO_COMPLETE', count(*), min(p.payment_number) from public.staff_payments p
    where p.organization_id = v_org and p.status = 'TO_PAY' and p.method <> 'CASH' and p.recorded_at < v_period.end_date + 1
  ) x where x.items > 0 order by x.n;
end;
$$;
comment on function public.accounting_period_checks is 'Avant de clôturer un mois : ce qui bloque (is_blocking) et ce qui mérite un regard (accounting.view, toute l''organisation).';

insert into public.salary_advance_rules (organization_id) select o.id from public.organizations o on conflict do nothing;

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace
      and p.proname in ('guard_staff_payment', 'lock_staff_payments', 'advance_balances', 'advance_room', 'check_advance', 'lock_advance', 'compute_payroll', 'compute_payroll_base', 'staff_dues',
                        'require_payer', 'cheque_in_use', 'guard_supplier_cheque', 'lock_staff_payment', 'staff_payment_capacity', 'use_staff_record', 'search_other_parties',
                        'accounting_mapping_rule', 'accounting_base_mapping_rule', 'install_payroll_accounting', 'install_payroll_accounting_on_start', 'accounting_sources', 'accounting_asset_sources',
                        'advance_stopped', 'check_advances_payable', 'pays_oneself', 'may_undo_staff_payment', 'may_cancel_paid_staff_payment', 'post_staff_return', 'entry_line', 'post_payroll', 'post_staff_payment', 'post_source', 'post_asset_source', 'accounting_earlier_checks')
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  for f in
    select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('request_salary_advance', 'decide_salary_advance', 'cancel_salary_advance', 'set_salary_advance_rules', 'salary_advance_room', 'list_salary_advances', 'staff_to_pay',
                        'record_staff_payment', 'sign_staff_payment', 'complete_staff_payment', 'pay_out_staff_cash', 'cancel_staff_payment', 'return_staff_payment_line', 'list_staff_payments', 'cash_payments_to_make',
                        'cash_session_payouts', 'search_accounting_parties', 'accounting_period_checks')
  loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
