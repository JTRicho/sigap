-- =============================================================================
-- Comptabilité (3e tranche) : trésorerie.
--   * Paiement d'un fournisseur (PF) : seulement une facture qui a son « bon à payer », en une ou plusieurs fois.
--       - espèces : moins de 100 000 FCFA (Code général des impôts, article 21) ; le comptable prépare le bon, le
--         caissier remet l'argent, qui sort de sa session de caisse ;
--       - chèque, virement, mobile money : le comptable prépare, le directeur financier OU le directeur signe, les deux
--         à partir du seuil des achats ; le comptable note ensuite la date du paiement.
--     Jamais la même personne pour préparer et pour signer ou remettre l'argent.
--   * Règlement d'un assureur (RA) : réparti facture par facture, avec ce que l'assureur refuse de payer.
--   * Mouvement de fonds (VF) : versement des espèces à la banque, mobile money vers la banque, retrait…
--     Ces deux-là sont confirmés par le directeur financier, comme toute écriture saisie à la main.
--   * Tout passe ensuite en comptabilité tout seul, comme les autres documents.
-- =============================================================================

insert into public.permissions (code, module, action, description) values
  ('treasury.view',           'treasury', 'view',           'Lire la trésorerie : paiements, règlements des assureurs, mouvements de fonds'),
  ('treasury.record',         'treasury', 'record',         'Préparer les paiements, saisir les règlements des assureurs et les mouvements de fonds'),
  ('treasury.sign',           'treasury', 'sign',           'Signer les paiements et confirmer règlements et mouvements (directeur financier)'),
  ('treasury.sign_direction', 'treasury', 'sign_direction', 'Signer les paiements (directeur)'),
  ('cash.pay_out',            'cash',     'pay_out',        'Remettre des espèces à un fournisseur sur un bon de sortie de caisse');
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('COMPTABLE',           array['treasury.view', 'treasury.record']),
  ('DIRECTEUR_FINANCIER', array['treasury.view', 'treasury.sign']),
  ('DIRECTEUR',           array['treasury.view', 'treasury.sign_direction']),
  ('AUDITEUR',            array['treasury.view']),
  ('CAISSIER',            array['cash.pay_out'])
) as v (role_code, perms)
join public.roles r on r.code = v.role_code
join public.permissions p on p.code = any (v.perms);

-- Numéros PF, RA et VF pour les établissements qui numérotent déjà leurs factures de fournisseurs.
insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix)
select s.organization_id, s.facility_id, v.document_type, v.prefix
from public.numbering_sequences s
cross join (values ('SUPPLIER_PAYMENT', 'PF'), ('INSURER_SETTLEMENT', 'RA'), ('FUNDS_TRANSFER', 'VF')) as v (document_type, prefix)
where s.document_type = 'SUPPLIER_INVOICE';

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.supplier_payments (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid         not null references public.organizations (id),
  facility_id         uuid         not null,
  payment_number      varchar(30)  not null,
  supplier_id         uuid         not null,
  supplier_name       varchar(150) not null,
  method              varchar(15)  not null check (method in ('CASH', 'CHEQUE', 'TRANSFER', 'MOBILE_MONEY')),
  -- Banque ou compte mobile money débité ; vide pour des espèces, qui sortent de la caisse.
  treasury_account_id uuid,
  amount              bigint       not null check (amount > 0),
  -- N° du chèque, du virement ou de la transaction.
  reference           varchar(60),
  -- Personne attendue à la caisse, puis celle qui a reçu l'argent.
  beneficiary         varchar(150),
  notes               varchar(300),
  -- Seuil des achats atteint le jour de la préparation : il faut les deux signatures.
  direction_required  boolean      not null,
  -- TO_SIGN attend une signature ; TO_PAY le comptable (ou le caissier) peut payer ; PAID payé ; REFUSED, CANCELLED sans effet.
  status              varchar(10)  not null check (status in ('TO_SIGN', 'TO_PAY', 'PAID', 'REFUSED', 'CANCELLED')),
  recorded_by         uuid         not null references public.profiles (id),
  recorded_at         timestamptz  not null default now(),
  finance_by          uuid         references public.profiles (id),
  finance_at          timestamptz,
  direction_by        uuid         references public.profiles (id),
  direction_at        timestamptz,
  -- Frais pris en plus par la banque ou l'opérateur, notés au départ du paiement.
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
  constraint supplier_payments_number_unique unique (organization_id, payment_number),
  constraint supplier_payments_submission_unique unique (organization_id, submission_id),
  constraint supplier_payments_same_facility unique (id, facility_id),
  constraint supplier_payments_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint supplier_payments_supplier_same_org
    foreign key (supplier_id, organization_id) references public.pharmacy_suppliers (id, organization_id),
  constraint supplier_payments_account
    foreign key (treasury_account_id, organization_id) references public.accounting_accounts (id, organization_id),
  constraint supplier_payments_session
    foreign key (cash_session_id, facility_id) references public.cash_sessions (id, facility_id),
  constraint supplier_payments_cash
    check ((method = 'CASH') = (treasury_account_id is null) and (method <> 'CASH' or (amount < 100000 and status <> 'TO_SIGN'))),
  constraint supplier_payments_fees check (fees = 0 or (method <> 'CASH' and paid_at is not null)),
  constraint supplier_payments_cash_session check ((cash_session_id is not null) = (method = 'CASH' and paid_at is not null)),
  constraint supplier_payments_finance check (num_nonnulls(finance_by, finance_at) in (0, 2)),
  constraint supplier_payments_direction check (num_nonnulls(direction_by, direction_at) in (0, 2)),
  constraint supplier_payments_paid check (num_nonnulls(paid_on, paid_at, paid_by) in (0, 3) and (status <> 'PAID' or paid_at is not null)
                                           and (paid_at is null or status in ('PAID', 'CANCELLED'))),
  -- Un paiement par la banque n'avance jamais sans ses signatures.
  constraint supplier_payments_signed
    check (method = 'CASH' or status not in ('TO_PAY', 'PAID')
           or case when direction_required then finance_by is not null and direction_by is not null else num_nonnulls(finance_by, direction_by) >= 1 end),
  -- Jamais une seule personne pour préparer et signer, signer deux fois, ou préparer et remettre les espèces.
  constraint supplier_payments_two_people
    check (finance_by <> recorded_by and direction_by <> recorded_by and finance_by <> direction_by and (method <> 'CASH' or paid_by <> recorded_by)),
  constraint supplier_payments_ended
    check ((status in ('REFUSED', 'CANCELLED')) = (num_nonnulls(ended_at, ended_by, end_reason) = 3) and num_nonnulls(ended_at, ended_by, end_reason) in (0, 3))
);
comment on table public.supplier_payments is 'Paiements aux fournisseurs (PF) : préparés, signés, puis payés par la banque, le mobile money ou la caisse.';
create index supplier_payments_facility_idx on public.supplier_payments (facility_id, status, recorded_at desc);
create index supplier_payments_supplier_idx on public.supplier_payments (supplier_id, recorded_at desc);
create index supplier_payments_session_idx on public.supplier_payments (cash_session_id) where cash_session_id is not null;
create index supplier_payments_account_idx on public.supplier_payments (treasury_account_id);

create table public.supplier_payment_lines (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid        not null references public.organizations (id),
  facility_id         uuid        not null,
  supplier_payment_id uuid        not null,
  supplier_invoice_id uuid        not null,
  amount              bigint      not null check (amount > 0),
  created_at          timestamptz not null default now(),
  constraint supplier_payment_lines_unique unique (supplier_payment_id, supplier_invoice_id),
  constraint supplier_payment_lines_payment
    foreign key (supplier_payment_id, facility_id) references public.supplier_payments (id, facility_id),
  constraint supplier_payment_lines_invoice
    foreign key (supplier_invoice_id, facility_id) references public.supplier_invoices (id, facility_id)
);
comment on table public.supplier_payment_lines is 'Factures réglées par un paiement, et pour combien.';
create index supplier_payment_lines_invoice_idx on public.supplier_payment_lines (supplier_invoice_id);

create table public.insurer_settlements (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid         not null references public.organizations (id),
  facility_id         uuid         not null,
  settlement_number   varchar(30)  not null,
  insurer_id          uuid         not null,
  insurer_name        varchar(150) not null,
  treasury_account_id uuid         not null,
  received_on         date         not null,
  reference           varchar(60)  not null check (btrim(reference) <> ''),
  -- Somme arrivée sur le compte. Avec les frais, elle paie les lignes et ce qui date d'avant SIGAP.
  amount              bigint       not null check (amount >= 0),
  -- Retenus en route par la banque ou l'opérateur : l'assureur a payé amount + fees.
  fees                bigint       not null default 0 check (fees >= 0),
  other_amount        bigint       not null default 0 check (other_amount >= 0),
  other_note          varchar(300),
  notes               varchar(300),
  -- TO_CONFIRM attend le directeur financier ; CONFIRMED passe en comptabilité ; REFUSED, CANCELLED sans effet.
  status              varchar(10)  not null default 'TO_CONFIRM' check (status in ('TO_CONFIRM', 'CONFIRMED', 'REFUSED', 'CANCELLED')),
  recorded_by         uuid         not null references public.profiles (id),
  recorded_at         timestamptz  not null default now(),
  confirmed_by        uuid         references public.profiles (id),
  confirmed_at        timestamptz,
  ended_at            timestamptz,
  ended_by            uuid         references public.profiles (id),
  end_reason          varchar(300),
  submission_id       uuid,
  submission_hash     varchar(32),
  created_at          timestamptz  not null default now(),
  created_by          uuid         default auth.uid(),
  updated_at          timestamptz  not null default now(),
  updated_by          uuid,
  constraint insurer_settlements_number_unique unique (organization_id, settlement_number),
  constraint insurer_settlements_submission_unique unique (organization_id, submission_id),
  constraint insurer_settlements_same_facility unique (id, facility_id),
  constraint insurer_settlements_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint insurer_settlements_insurer_same_org
    foreign key (insurer_id, organization_id) references public.insurers (id, organization_id),
  constraint insurer_settlements_account
    foreign key (treasury_account_id, organization_id) references public.accounting_accounts (id, organization_id),
  constraint insurer_settlements_other check (other_amount <= amount + fees and (fees = 0 or amount > 0) and (other_amount = 0) = (other_note is null)),
  constraint insurer_settlements_confirmed
    check (num_nonnulls(confirmed_by, confirmed_at) in (0, 2) and (status <> 'CONFIRMED' or confirmed_by is not null) and confirmed_by <> recorded_by),
  constraint insurer_settlements_ended
    check ((status in ('REFUSED', 'CANCELLED')) = (num_nonnulls(ended_at, ended_by, end_reason) = 3) and num_nonnulls(ended_at, ended_by, end_reason) in (0, 3))
);
comment on table public.insurer_settlements is 'Règlements reçus des assureurs (RA), répartis entre les factures.';
create index insurer_settlements_facility_idx on public.insurer_settlements (facility_id, status, received_on desc);
create index insurer_settlements_insurer_idx on public.insurer_settlements (insurer_id, received_on desc);
create index insurer_settlements_account_idx on public.insurer_settlements (treasury_account_id);

create table public.insurer_settlement_lines (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid         not null references public.organizations (id),
  facility_id           uuid         not null,
  insurer_settlement_id uuid         not null,
  invoice_id            uuid         not null,
  amount                bigint       not null check (amount >= 0),
  -- Refusé par l'assureur et abandonné par la clinique : une perte. Ce qui n'est ni payé ni abandonné reste dû.
  loss_amount           bigint       not null default 0 check (loss_amount >= 0),
  loss_reason           varchar(200),
  created_at            timestamptz  not null default now(),
  constraint insurer_settlement_lines_unique unique (insurer_settlement_id, invoice_id),
  constraint insurer_settlement_lines_amount check (amount + loss_amount > 0 and (loss_amount = 0) = (loss_reason is null)),
  constraint insurer_settlement_lines_settlement
    foreign key (insurer_settlement_id, facility_id) references public.insurer_settlements (id, facility_id),
  constraint insurer_settlement_lines_invoice
    foreign key (invoice_id, facility_id) references public.invoices (id, facility_id)
);
comment on table public.insurer_settlement_lines is 'Ce que l''assureur a payé sur chaque facture, et ce que la clinique abandonne.';
create index insurer_settlement_lines_invoice_idx on public.insurer_settlement_lines (invoice_id);

create table public.funds_transfers (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid         not null references public.organizations (id),
  facility_id         uuid         not null,
  transfer_number     varchar(30)  not null,
  from_account_id     uuid         not null,
  to_account_id       uuid         not null,
  operation_date      date         not null,
  -- Ce qui sort du premier compte ; l'autre reçoit ce montant moins les frais.
  amount              bigint       not null check (amount > 0),
  fees                bigint       not null default 0 check (fees >= 0),
  reference           varchar(60)  not null check (btrim(reference) <> ''),
  notes               varchar(300),
  status              varchar(10)  not null default 'TO_CONFIRM' check (status in ('TO_CONFIRM', 'CONFIRMED', 'REFUSED', 'CANCELLED')),
  recorded_by         uuid         not null references public.profiles (id),
  recorded_at         timestamptz  not null default now(),
  confirmed_by        uuid         references public.profiles (id),
  confirmed_at        timestamptz,
  ended_at            timestamptz,
  ended_by            uuid         references public.profiles (id),
  end_reason          varchar(300),
  submission_id       uuid,
  submission_hash     varchar(32),
  created_at          timestamptz  not null default now(),
  created_by          uuid         default auth.uid(),
  updated_at          timestamptz  not null default now(),
  updated_by          uuid,
  constraint funds_transfers_number_unique unique (organization_id, transfer_number),
  constraint funds_transfers_submission_unique unique (organization_id, submission_id),
  constraint funds_transfers_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint funds_transfers_from
    foreign key (from_account_id, organization_id) references public.accounting_accounts (id, organization_id),
  constraint funds_transfers_to
    foreign key (to_account_id, organization_id) references public.accounting_accounts (id, organization_id),
  constraint funds_transfers_two_accounts check (from_account_id <> to_account_id),
  constraint funds_transfers_fees check (fees < amount),
  constraint funds_transfers_confirmed
    check (num_nonnulls(confirmed_by, confirmed_at) in (0, 2) and (status <> 'CONFIRMED' or confirmed_by is not null) and confirmed_by <> recorded_by),
  constraint funds_transfers_ended
    check ((status in ('REFUSED', 'CANCELLED')) = (num_nonnulls(ended_at, ended_by, end_reason) = 3) and num_nonnulls(ended_at, ended_by, end_reason) in (0, 3))
);
comment on table public.funds_transfers is 'Mouvements de fonds (VF) entre la caisse, la banque et le mobile money, avec leurs frais.';
create index funds_transfers_facility_idx on public.funds_transfers (facility_id, status, operation_date desc);
create index funds_transfers_from_idx on public.funds_transfers (from_account_id);
create index funds_transfers_to_idx on public.funds_transfers (to_account_id);

create trigger assign_number before insert on public.supplier_payments
  for each row execute function app.assign_document_number('SUPPLIER_PAYMENT', 'payment_number');
create trigger assign_number before insert on public.insurer_settlements
  for each row execute function app.assign_document_number('INSURER_SETTLEMENT', 'settlement_number');
create trigger assign_number before insert on public.funds_transfers
  for each row execute function app.assign_document_number('FUNDS_TRANSFER', 'transfer_number');

-- Rien ne s'efface ; seules les étapes prévues changent un document.
create or replace function app.guard_treasury()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_free text[] := array['status', 'reference', 'beneficiary', 'finance_by', 'finance_at', 'direction_by', 'direction_at', 'paid_on', 'paid_at', 'paid_by',
                         'cash_session_id', 'confirmed_by', 'confirmed_at', 'ended_at', 'ended_by', 'end_reason', 'updated_at', 'updated_by']
                         || case when tg_table_name = 'supplier_payments' then array['fees'] else '{}' end;
  v_end  text[] := array['status', 'ended_at', 'ended_by', 'end_reason', 'updated_at', 'updated_by'];
begin
  if tg_op <> 'UPDATE' then
    raise exception 'La trésorerie ne s''efface pas : annulez avec un motif.' using errcode = '22023';
  end if;
  if tg_table_name in ('supplier_payment_lines', 'insurer_settlement_lines') or to_jsonb(old) ->> 'status' in ('REFUSED', 'CANCELLED')
     or (to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free)
     -- Payé ou confirmé : il ne reste que l'annulation.
     or (to_jsonb(old) ->> 'status' in ('PAID', 'CONFIRMED')
         and (to_jsonb(new) ->> 'status' <> 'CANCELLED' or (to_jsonb(new) - v_end) <> (to_jsonb(old) - v_end))) then
    raise exception 'Un document de trésorerie ne se modifie pas : annulez-le puis saisissez-le de nouveau.' using errcode = '22023';
  end if;
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['supplier_payments', 'supplier_payment_lines', 'insurer_settlements', 'insurer_settlement_lines', 'funds_transfers'] loop
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit_row(''treasury'')', t);
    execute format('create trigger guard_change before update or delete on public.%I for each row execute function app.guard_treasury()', t);
    execute format('create trigger guard_truncate before truncate on public.%I for each statement execute function app.guard_treasury()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated
                      using (organization_id = (select app.current_organization_id()) and app.has_permission(''treasury.view'', facility_id))', t || '_select', t);
  end loop;
  foreach t in array array['supplier_payments', 'insurer_settlements', 'funds_transfers'] loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function app.set_updated_at()', t);
    execute format('create trigger set_created_by before insert on public.%I for each row execute function app.set_created_by()', t);
  end loop;
end;
$$;
create policy audit_logs_treasury on public.audit_logs
  as restrictive for select to authenticated
  using (module <> 'treasury' or app.has_scoped_permission('treasury.view', facility_id));

-- -----------------------------------------------------------------------------
-- Comptes : frais bancaires et créances abandonnées
-- -----------------------------------------------------------------------------
create or replace function app.accounting_mapping_rule(p_org uuid, p_code text)
returns table (fallback text, account_class smallint, auxiliary_type text, optional boolean)
language sql
stable
set search_path = ''
as $$
  select v.fallback, v.cls::smallint, v.aux, v.optional
  from (values
    ('PATIENTS', null, 4, 'PATIENT', false), ('INSURERS', null, 4, 'INSURER', false), ('SUPPLIERS', null, 4, 'SUPPLIER', false),
    ('CASH', null, 5, null, false), ('MOBILE_MONEY', null, 5, null, false), ('CARD', null, 5, null, false),
    ('TRANSFER', null, 5, null, false), ('CHEQUE', null, 5, null, false),
    ('REVENUE_OTHER', null, 7, null, false), ('CASH_SURPLUS', null, 7, null, false),
    ('CASH_SHORTAGE', null, 6, null, false), ('CASHIER_SHORTAGE', null, 4, 'STAFF', false), ('HEALTH_PURCHASES', null, 6, null, false),
    ('VAT_COLLECTED', null, 4, null, false), ('VAT_DEDUCTIBLE', null, 4, null, false), ('AIB', null, 4, null, false),
    ('BANK_FEES', null, 6, null, false), ('INSURER_LOSS', null, 6, null, false)
  ) as v (code, fallback, cls, aux, optional) where v.code = p_code
  union all
  select 'REVENUE_OTHER', 7::smallint, null, true from unnest(app.service_categories()) c where p_code = 'REVENUE_' || c and c <> 'OTHER'
  union all
  -- Un compte propre à un mode de paiement (MTN, Moov…) ; sinon celui de son type.
  select m.method_type, 5::smallint, null, true from public.payment_methods m where m.organization_id = p_org and p_code = 'PAYMENT_' || m.code
$$;

create or replace function app.install_treasury_mappings(p_org uuid)
returns void
language sql
set search_path = ''
as $$
  insert into public.accounting_mappings (organization_id, code, account_id)
  select p_org, v.code, a.id
  from (values ('BANK_FEES', '631'), ('INSURER_LOSS', '65111')) as v (code, number)
  join public.accounting_accounts a on a.organization_id = p_org and a.account_number = v.number and a.allows_posting and a.is_active
  on conflict (organization_id, code) do nothing
$$;
-- Le mouvement de fonds passe seul l'écriture d'un versement : les deux modèles d'avant la compteraient deux fois.
create or replace function app.retire_transfer_templates(p_org uuid)
returns void
language sql
set search_path = ''
as $$
  update public.accounting_entry_templates set is_active = false
  where organization_id = p_org and is_active and starts_with(name, 'Versement de la caisse à la banque : ')
$$;
create or replace function app.install_treasury_on_start()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.install_treasury_mappings(new.organization_id);
  perform app.retire_transfer_templates(new.organization_id);
  return null;
end;
$$;
create trigger install_treasury after insert on public.accounting_settings
  for each row execute function app.install_treasury_on_start();
select app.install_treasury_mappings(s.organization_id), app.retire_transfer_templates(s.organization_id) from public.accounting_settings s;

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
      'CASH_SURPLUS', 'CASH_SHORTAGE', 'CASHIER_SHORTAGE', 'HEALTH_PURCHASES', 'VAT_COLLECTED', 'VAT_DEDUCTIBLE', 'AIB', 'BANK_FEES', 'INSURER_LOSS']) with ordinality as x (code, n)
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

-- -----------------------------------------------------------------------------
-- Aides internes
-- -----------------------------------------------------------------------------
-- Droit sur l'établissement, comptabilité démarrée ; rend la date de départ.
create or replace function app.require_treasury(p_facility_id uuid, p_permission text)
returns date
language plpgsql
stable
set search_path = ''
as $$
declare
  v_start date;
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission(p_permission, p_facility_id) then
    raise exception 'Vous n''avez pas ce droit sur la trésorerie.' using errcode = '42501';
  end if;
  select s.start_date into v_start from public.accounting_settings s where s.organization_id = app.current_organization_id();
  if v_start is null then
    raise exception 'La comptabilité n''est pas encore démarrée : le directeur financier la démarre dans « Mois et réglages ».' using errcode = '22023';
  end if;
  return v_start;
end;
$$;

create or replace function app.check_treasury_date(p_date date, p_start date, p_label text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_date is null or p_date > app.org_today(app.current_organization_id()) then
    raise exception '% : indiquez une date passée ou celle d''aujourd''hui.', p_label using errcode = '22023';
  end if;
  if p_date < p_start then
    raise exception '% : la comptabilité commence le %. Ce qui précède est dans les soldes de départ.', p_label, to_char(p_start, 'DD/MM/YYYY') using errcode = '22023';
  end if;
end;
$$;

-- Compte de trésorerie utilisable, dont le numéro commence comme p_pattern.
create or replace function app.check_treasury_account(p_account_id uuid, p_pattern text, p_message text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not exists (select 1 from public.accounting_accounts a where a.id = p_account_id and a.organization_id = app.current_organization_id()
                 and a.is_active and a.allows_posting and a.account_number ~ p_pattern) then
    raise exception '%', p_message using errcode = '22023';
  end if;
end;
$$;

-- Des frais demandent un compte de frais bancaires en service.
create or replace function app.check_fees_account(p_fees bigint)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_fees > 0 then
    perform app.check_treasury_account(app.mapped_account(app.current_organization_id(), 'BANK_FEES'), '^6',
      'Le compte des frais bancaires est désactivé. Réactivez-le dans le plan comptable, ou choisissez-en un autre dans « Comptes utilisés par SIGAP ».');
  end if;
end;
$$;

-- Le même envoi répété (double clic, réseau coupé) rend le document déjà créé, sauf si son contenu a changé.
create or replace function app.check_resubmission(p_hash text, p_known text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_hash is distinct from p_known then
    raise exception 'Cette saisie a déjà été enregistrée avec un autre contenu. Rechargez la page.' using errcode = '22023';
  end if;
end;
$$;

-- Numéro de chèque ou de bordereau, sans espaces ni majuscules : pour reconnaître une double saisie.
create or replace function app.plain_reference(p_reference text)
returns text
language sql
immutable
set search_path = ''
as $$ select lower(regexp_replace(p_reference, '\s', '', 'g')) $$;

-- Compte où entrent les espèces des patients : celui d'où sortent aussi celles des fournisseurs.
create or replace function app.cash_account(p_org uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
  select app.mapped_account(p_org, coalesce((select 'PAYMENT_' || m.code from public.payment_methods m
                                             where m.organization_id = p_org and m.method_type = 'CASH' order by m.is_active desc, m.code limit 1), 'CASH'))
$$;

-- Payé, et engagé dans un paiement en cours (préparé ou signé).
create or replace function app.supplier_invoice_paid(p_invoice_id uuid)
returns table (paid bigint, in_progress bigint)
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(l.amount) filter (where p.status = 'PAID'), 0)::bigint, coalesce(sum(l.amount) filter (where p.status <> 'PAID'), 0)::bigint
  from public.supplier_payment_lines l join public.supplier_payments p on p.id = l.supplier_payment_id
  where l.supplier_invoice_id = p_invoice_id and p.status in ('TO_SIGN', 'TO_PAY', 'PAID')
$$;

-- Réglé (payé ou abandonné) par l'assureur sur une facture : confirmé, et en attente de confirmation.
create or replace function app.insurer_invoice_settled(p_invoice_id uuid)
returns table (settled bigint, in_progress bigint)
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(l.amount + l.loss_amount) filter (where s.status = 'CONFIRMED'), 0)::bigint,
         coalesce(sum(l.amount + l.loss_amount) filter (where s.status = 'TO_CONFIRM'), 0)::bigint
  from public.insurer_settlement_lines l join public.insurer_settlements s on s.id = l.insurer_settlement_id
  where l.invoice_id = p_invoice_id and s.status in ('TO_CONFIRM', 'CONFIRMED')
$$;

-- Une facture qui a un paiement, même en préparation, ne s'annule plus : on annule d'abord le paiement.
create or replace function app.guard_paid_supplier_invoice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_number text;
begin
  select p.payment_number into v_number from public.supplier_payment_lines l join public.supplier_payments p on p.id = l.supplier_payment_id
  where l.supplier_invoice_id = new.id and p.status in ('TO_SIGN', 'TO_PAY', 'PAID') order by p.recorded_at limit 1;
  if v_number is not null then
    raise exception 'Cette facture a un paiement (%) : annulez d''abord ce paiement.', v_number using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger guard_paid before update on public.supplier_invoices
  for each row when (new.status = 'CANCELLED' and old.status = 'APPROVED') execute function app.guard_paid_supplier_invoice();

-- De même pour une facture de patient que l'assureur a réglée, même en attente de confirmation.
create or replace function app.guard_settled_invoice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_number text;
begin
  select r.settlement_number into v_number from public.insurer_settlement_lines l join public.insurer_settlements r on r.id = l.insurer_settlement_id
  where l.invoice_id = new.id and r.status in ('TO_CONFIRM', 'CONFIRMED') order by r.recorded_at limit 1;
  if v_number is not null then
    raise exception 'L''assureur a réglé cette facture (%) : annulez d''abord ce règlement.', v_number using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger guard_settled before update on public.invoices
  for each row when (new.status = 'CANCELLED' and old.status <> 'CANCELLED') execute function app.guard_settled_invoice();

-- Espèces attendues dans le tiroir : fond de caisse + espèces encaissées - espèces remises aux fournisseurs.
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
  ), 0) - coalesce((select sum(x.amount) from public.supplier_payments x where x.cash_session_id = s.id and x.status = 'PAID'), 0))::integer
  from public.cash_sessions s where s.id = p_session_id
$$;

-- Annuler une facture rend l'argent au patient : le tiroir doit encore le contenir après les sorties.
create or replace function app.guard_drawer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if app.cash_session_expected_cash(new.cash_session_id) < 0 then
    raise exception 'Le tiroir n''a plus assez d''espèces pour rembourser ce patient : une partie a payé un fournisseur. Attendez d''autres encaissements.'
      using errcode = '22023';
  end if;
  return null;
end;
$$;
create trigger guard_drawer after update on public.payments
  for each row when (old.status = 'COMPLETED' and new.status = 'CANCELLED') execute function app.guard_drawer();
comment on column public.cash_sessions.expected_cash is
  'Espèces attendues à la clôture : fond de caisse + paiements en espèces non annulés - espèces remises aux fournisseurs.';

-- -----------------------------------------------------------------------------
-- Paiement d'un fournisseur
-- -----------------------------------------------------------------------------
-- p_lines = [{invoice_id, amount}].
create or replace function public.record_supplier_payment(
  p_facility_id uuid, p_supplier_id uuid, p_method text, p_treasury_account_id uuid, p_reference text, p_beneficiary text, p_lines jsonb,
  p_notes text default null, p_submission_id uuid default null
)
returns public.supplier_payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org         uuid := app.current_organization_id();
  v_reference   text := app.optional_text(p_reference, 60, 'Numéro');
  v_beneficiary text := app.optional_text(p_beneficiary, 150, 'Personne qui reçoit');
  v_notes       text := app.optional_text(p_notes, 300, 'Remarques');
  v_hash        text := md5(concat_ws('|', p_facility_id, p_supplier_id, p_method, p_treasury_account_id, coalesce(p_reference, ''), coalesce(p_beneficiary, ''), p_lines, coalesce(p_notes, '')));
  v_threshold   numeric;
  v_supplier    public.pharmacy_suppliers;
  v_rec         record;
  v_invoice     public.supplier_invoices;
  v_paid        record;
  v_total       bigint := 0;
  v_direction   boolean := false;
  v_row         public.supplier_payments;
begin
  perform app.require_treasury(p_facility_id, 'treasury.record');
  if p_method is null or p_method not in ('CASH', 'CHEQUE', 'TRANSFER', 'MOBILE_MONEY') then
    raise exception 'Choisissez le moyen de paiement.' using errcode = '22023';
  end if;
  -- Un seul paiement à la fois par fournisseur : ni double paiement, ni espèces découpées.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('supplier_payment:' || p_supplier_id::text, 0));
  if p_submission_id is not null then
    select p.* into v_row from public.supplier_payments p where p.organization_id = v_org and p.submission_id = p_submission_id;
    if found then
      perform app.check_resubmission(v_hash, v_row.submission_hash);
      return v_row;
    end if;
  end if;
  select s.* into v_supplier from public.pharmacy_suppliers s where s.id = p_supplier_id and s.organization_id = v_org;
  if v_supplier.id is null then
    raise exception 'Ce fournisseur est introuvable.' using errcode = 'P0002';
  end if;
  if p_method = 'CASH' then
    if p_treasury_account_id is not null then
      raise exception 'Des espèces sortent de la caisse : aucun compte n''est à choisir.' using errcode = '22023';
    end if;
    if v_beneficiary is null then
      raise exception 'Indiquez qui viendra chercher les espèces.' using errcode = '22023';
    end if;
  elsif p_method = 'MOBILE_MONEY' then
    perform app.check_treasury_account(p_treasury_account_id, '^55', 'Choisissez le compte mobile money qui paie (55).');
  else
    perform app.check_treasury_account(p_treasury_account_id, '^5[23]', 'Choisissez la banque qui paie (52 ou 53).');
    if p_method = 'CHEQUE' and v_reference is null then
      raise exception 'Indiquez le numéro du chèque.' using errcode = '22023';
    end if;
    if p_method = 'CHEQUE' then
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('cheque:' || p_treasury_account_id::text, 0));
      select p.* into v_row from public.supplier_payments p
      where p.organization_id = v_org and p.treasury_account_id = p_treasury_account_id and p.method = 'CHEQUE' and p.status in ('TO_SIGN', 'TO_PAY', 'PAID')
        and app.plain_reference(p.reference) = app.plain_reference(v_reference) limit 1;
      if v_row.id is not null then
        raise exception 'Le chèque % sert déjà au paiement %. Vérifiez son numéro.', v_reference, v_row.payment_number using errcode = '22023';
      end if;
    end if;
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 100 then
    raise exception 'Choisissez au moins une facture (100 au plus).' using errcode = '22023';
  end if;
  if (select count(*) <> count(distinct lower(l.value ->> 'invoice_id')) from jsonb_array_elements(p_lines) l) then
    raise exception 'La même facture est choisie deux fois, ou une ligne est illisible.' using errcode = '22023';
  end if;
  select s.high_value_threshold into v_threshold from app.get_purchasing_settings(v_org) s;

  for v_rec in
    select app.json_uuid(l.value, 'invoice_id', 'Facture') as invoice_id, app.jsonb_int(l.value -> 'amount') as amount
    from jsonb_array_elements(p_lines) l order by 1
  loop
    select i.* into v_invoice from public.supplier_invoices i
    where i.id = v_rec.invoice_id and i.facility_id = p_facility_id and i.supplier_id = p_supplier_id for update;
    if v_invoice.id is null then
      raise exception 'Une facture est introuvable chez ce fournisseur.' using errcode = 'P0002';
    end if;
    if v_invoice.status <> 'APPROVED' then
      raise exception 'La facture % n''a pas son bon à payer.', v_invoice.invoice_number using errcode = '22023';
    end if;
    if v_rec.amount is null or v_rec.amount < 1 then
      raise exception 'Facture % : indiquez un montant en FCFA entiers.', v_invoice.invoice_number using errcode = '22023';
    end if;
    select x.* into v_paid from app.supplier_invoice_paid(v_invoice.id) x;
    if v_rec.amount > v_invoice.total_amount - v_paid.paid - v_paid.in_progress then
      raise exception 'Facture % : il reste % FCFA à payer, paiements en cours déduits.', v_invoice.invoice_number,
        app.fcfa(v_invoice.total_amount - v_paid.paid - v_paid.in_progress) using errcode = '22023';
    end if;
    -- La loi vise la dépense entière : payer une partie par chèque ne permet pas de payer le reste en espèces.
    if p_method = 'CASH' and v_invoice.total_amount >= 100000 then
      raise exception 'Facture % : son total atteint 100 000 FCFA, la loi interdit de la payer en espèces, même en partie. Payez par chèque, virement ou mobile money.',
        v_invoice.invoice_number using errcode = '22023';
    end if;
    v_total := v_total + v_rec.amount;
    -- Une grosse facture payée en plusieurs fois garde ses deux signatures.
    v_direction := v_direction or v_invoice.total_amount >= v_threshold;
  end loop;
  v_direction := v_direction or v_total >= v_threshold;
  if p_method = 'CASH' and v_total + (select coalesce(sum(p.amount), 0) from public.supplier_payments p
       where p.supplier_id = p_supplier_id and p.method = 'CASH' and p.status in ('TO_PAY', 'PAID')
         and (p.status = 'TO_PAY' or p.paid_on = app.org_today(v_org))) >= 100000 then
    raise exception 'Avec ses autres bons du jour ou en attente, ce fournisseur recevrait 100 000 FCFA ou plus en espèces, ce que la loi interdit. Payez autrement, ou attendez que les bons en attente soient payés ou annulés.'
      using errcode = '22023';
  end if;

  insert into public.supplier_payments (organization_id, facility_id, supplier_id, supplier_name, method, treasury_account_id, amount, reference, beneficiary,
                                        notes, direction_required, status, recorded_by, submission_id, submission_hash)
  values (v_org, p_facility_id, p_supplier_id, v_supplier.name, p_method, p_treasury_account_id, v_total, v_reference, v_beneficiary, v_notes,
          p_method <> 'CASH' and v_direction, case when p_method = 'CASH' then 'TO_PAY' else 'TO_SIGN' end, auth.uid(), p_submission_id, v_hash)
  returning * into v_row;
  insert into public.supplier_payment_lines (organization_id, facility_id, supplier_payment_id, supplier_invoice_id, amount)
  select v_org, p_facility_id, v_row.id, (l.value ->> 'invoice_id')::uuid, app.jsonb_int(l.value -> 'amount') from jsonb_array_elements(p_lines) l;
  perform app.emit_event('treasury.payment_prepared', 'supplier_payment', v_row.id, p_facility_id, jsonb_build_object('status', v_row.status));
  return v_row;
end;
$$;
comment on function public.record_supplier_payment is
  'Prépare le paiement de factures qui ont leur bon à payer (treasury.record) : à signer, ou à remettre par le caissier pour des espèces.';

-- Verrouille un document de trésorerie après contrôle de sa lecture.
create or replace function app.lock_supplier_payment(p_id uuid)
returns public.supplier_payments
language plpgsql
set search_path = ''
as $$
declare
  v_row public.supplier_payments;
begin
  select p.* into v_row from public.supplier_payments p where p.id = p_id and p.organization_id = app.current_organization_id();
  if v_row.id is null or auth.uid() is null or v_row.facility_id not in (select app.current_facility_ids())
     or not (app.has_permission('treasury.view', v_row.facility_id) or (v_row.method = 'CASH' and app.has_permission('cash.pay_out', v_row.facility_id))) then
    raise exception 'Ce paiement est introuvable.' using errcode = 'P0002';
  end if;
  select p.* into v_row from public.supplier_payments p where p.id = p_id for update;
  return v_row;
end;
$$;

-- Signature que l'utilisateur peut encore apporter : FINANCE, DIRECTION, ou rien.
create or replace function app.supplier_payment_capacity(p_payment public.supplier_payments)
returns text
language sql
stable
set search_path = ''
as $$
  select case when p_payment.status <> 'TO_SIGN' or auth.uid() in (p_payment.recorded_by, p_payment.finance_by, p_payment.direction_by) then null
              when p_payment.finance_by is null and app.has_permission('treasury.sign', p_payment.facility_id) then 'FINANCE'
              when p_payment.direction_by is null and app.has_permission('treasury.sign_direction', p_payment.facility_id) then 'DIRECTION' end
$$;

create or replace function public.sign_supplier_payment(p_id uuid, p_decision text, p_reason text default null)
returns public.supplier_payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row      public.supplier_payments := app.lock_supplier_payment(p_id);
  v_reason   text := app.optional_text(p_reason, 300, 'Motif');
  v_capacity text := app.supplier_payment_capacity(v_row);
begin
  if v_row.status <> 'TO_SIGN' then
    raise exception 'Ce paiement n''attend plus de signature.' using errcode = '22023';
  end if;
  if v_row.recorded_by = auth.uid() then
    raise exception 'Celui qui a préparé le paiement ne le signe pas.' using errcode = '42501';
  end if;
  if v_capacity is null then
    raise exception 'Votre signature n''est pas attendue sur ce paiement.' using errcode = '42501';
  end if;
  if p_decision = 'REFUSED' then
    if v_reason is null then
      raise exception 'Indiquez le motif du refus.' using errcode = '22023';
    end if;
    update public.supplier_payments set status = 'REFUSED', ended_at = now(), ended_by = auth.uid(), end_reason = v_reason
    where id = p_id returning * into v_row;
  elsif p_decision = 'SIGNED' then
    if v_capacity = 'FINANCE' then
      v_row.finance_by := auth.uid();
      v_row.finance_at := now();
    else
      v_row.direction_by := auth.uid();
      v_row.direction_at := now();
    end if;
    update public.supplier_payments
       set finance_by = v_row.finance_by, finance_at = v_row.finance_at, direction_by = v_row.direction_by, direction_at = v_row.direction_at,
           status = case when not v_row.direction_required or num_nonnulls(v_row.finance_by, v_row.direction_by) = 2 then 'TO_PAY' else 'TO_SIGN' end
     where id = p_id returning * into v_row;
  else
    raise exception 'Décision inconnue.' using errcode = '22023';
  end if;
  perform app.emit_event('treasury.payment_signed', 'supplier_payment', p_id, v_row.facility_id, jsonb_build_object('status', v_row.status));
  return v_row;
end;
$$;
comment on function public.sign_supplier_payment is
  'Signe ou refuse un paiement par la banque (treasury.sign ou treasury.sign_direction ; les deux à partir du seuil des achats).';

-- Le chèque est remis, le virement est parti : le comptable note la date et le numéro.
create or replace function public.complete_supplier_payment(p_id uuid, p_paid_on date, p_reference text, p_fees bigint default 0)
returns public.supplier_payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row       public.supplier_payments := app.lock_supplier_payment(p_id);
  v_start     date := app.require_treasury(v_row.facility_id, 'treasury.record');
  v_reference text := app.optional_text(p_reference, 60, 'Numéro');
  v_signed    date := (greatest(v_row.finance_at, v_row.direction_at) at time zone (select o.timezone from public.organizations o where o.id = v_row.organization_id))::date;
begin
  if v_row.method = 'CASH' then
    raise exception 'Le caissier remet les espèces depuis sa caisse.' using errcode = '22023';
  end if;
  if v_row.status <> 'TO_PAY' then
    raise exception 'Ce paiement n''est pas prêt : il attend une signature, ou il est déjà payé ou annulé.' using errcode = '22023';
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
  update public.supplier_payments set status = 'PAID', fees = coalesce(p_fees, 0), paid_on = p_paid_on, paid_at = now(), paid_by = auth.uid(), reference = v_reference
  where id = p_id returning * into v_row;
  perform app.emit_event('treasury.payment_paid', 'supplier_payment', p_id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.complete_supplier_payment is 'Note qu''un paiement signé est parti : date et numéro (treasury.record).';

create or replace function public.pay_out_cash(p_id uuid, p_received_by text)
returns public.supplier_payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row      public.supplier_payments;
  v_session  public.cash_sessions;
  v_received text := app.optional_text(p_received_by, 150, 'Personne qui reçoit');
  v_start    date;
  v_today    date := app.org_today(app.current_organization_id());
begin
  -- La session d'abord, comme à la caisse : la clôture attend la fin de la remise.
  select s.* into v_session from public.cash_sessions s
  where s.cashier_id = auth.uid() and s.organization_id = app.current_organization_id() and s.status = 'OPEN' for update;
  v_row := app.lock_supplier_payment(p_id);
  v_start := app.require_treasury(v_row.facility_id, 'cash.pay_out');
  if v_session.id is null or v_session.status <> 'OPEN' or v_session.facility_id <> v_row.facility_id then
    raise exception 'Ouvrez votre session de caisse avant de remettre des espèces.' using errcode = '22023';
  end if;
  -- Réponse perdue en route : le même caissier renvoie, sa sortie est déjà enregistrée.
  if v_row.status = 'PAID' and v_row.paid_by = auth.uid() and v_row.cash_session_id = v_session.id then
    return v_row;
  end if;
  if v_row.method <> 'CASH' or v_row.status <> 'TO_PAY' then
    raise exception 'Ce bon n''est plus à payer : il est déjà payé ou annulé. Ne remettez pas l''argent.' using errcode = '22023';
  end if;
  if v_row.recorded_by = auth.uid() then
    raise exception 'Celui qui a préparé le bon ne remet pas les espèces.' using errcode = '42501';
  end if;
  perform app.check_treasury_date(v_today, v_start, 'Date du paiement');
  if v_received is null then
    raise exception 'Indiquez qui a reçu les espèces.' using errcode = '22023';
  end if;
  if app.cash_session_expected_cash(v_session.id) < v_row.amount then
    raise exception 'Il n''y a que % FCFA attendus dans votre tiroir : demandez au comptable un autre moyen de paiement.',
      app.fcfa(app.cash_session_expected_cash(v_session.id)) using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('supplier_payment:' || v_row.supplier_id::text, 0));
  if v_row.amount + (select coalesce(sum(p.amount), 0) from public.supplier_payments p
       where p.supplier_id = v_row.supplier_id and p.method = 'CASH' and p.status = 'PAID' and p.paid_on = v_today) >= 100000 then
    raise exception 'Ce fournisseur a déjà reçu des espèces aujourd''hui : avec ce bon, il atteindrait 100 000 FCFA, ce que la loi interdit.' using errcode = '22023';
  end if;
  update public.supplier_payments
     set status = 'PAID', paid_on = v_today, paid_at = now(), paid_by = auth.uid(), cash_session_id = v_session.id, beneficiary = v_received
   where id = p_id returning * into v_row;
  perform app.emit_event('treasury.payment_paid', 'supplier_payment', p_id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.pay_out_cash is 'Le caissier remet les espèces d''un bon ; elles sortent de sa session ouverte (cash.pay_out).';

create or replace function public.cancel_supplier_payment(p_id uuid, p_reason text)
returns public.supplier_payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row     public.supplier_payments;
  v_reason  text := app.optional_text(p_reason, 300, 'Motif');
  v_session public.cash_sessions;
begin
  select s.* into v_session from public.cash_sessions s
  where s.id = (select p.cash_session_id from public.supplier_payments p where p.id = p_id and p.organization_id = app.current_organization_id()) for update;
  v_row := app.lock_supplier_payment(p_id);
  if v_row.status not in ('TO_SIGN', 'TO_PAY', 'PAID') then
    raise exception 'Ce paiement est déjà refusé ou annulé.' using errcode = '22023';
  end if;
  if v_row.status = 'PAID' and not app.has_permission('treasury.sign', v_row.facility_id) then
    raise exception 'Ce paiement est parti : seul le directeur financier l''annule.' using errcode = '42501';
  elsif v_row.status = 'PAID' and v_row.recorded_by = auth.uid() then
    raise exception 'Celui qui a préparé le paiement ne l''annule pas une fois parti.' using errcode = '42501';
  elsif not (app.has_permission('treasury.record', v_row.facility_id) or app.has_permission('treasury.sign', v_row.facility_id)) then
    raise exception 'Vous n''avez pas le droit d''annuler ce paiement.' using errcode = '42501';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi vous annulez ce paiement.' using errcode = '22023';
  end if;
  if v_row.cash_session_id is not null then
    if v_session.id is distinct from v_row.cash_session_id then
      raise exception 'Ce bon vient d''être payé. Relisez-le avant de l''annuler.' using errcode = '40001';
    end if;
    -- L'argent retourne dans le tiroir : possible seulement tant que la caisse n'est pas comptée.
    if v_session.status <> 'OPEN' then
      raise exception 'La caisse qui a payé ce bon est clôturée : si le fournisseur rend l''argent, passez une écriture.' using errcode = '22023';
    end if;
  end if;
  update public.supplier_payments set status = 'CANCELLED', ended_at = now(), ended_by = auth.uid(), end_reason = v_reason
  where id = p_id returning * into v_row;
  perform app.emit_event('treasury.payment_cancelled', 'supplier_payment', p_id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.cancel_supplier_payment is
  'Annule un paiement : le comptable tant qu''il n''est pas parti, ensuite le directeur financier (chèque rejeté, virement revenu).';

-- -----------------------------------------------------------------------------
-- Règlement d'un assureur
-- -----------------------------------------------------------------------------
-- p_lines = [{invoice_id, amount, loss_amount, loss_reason}].
create or replace function public.record_insurer_settlement(
  p_facility_id uuid, p_insurer_id uuid, p_treasury_account_id uuid, p_received_on date, p_reference text, p_amount bigint, p_lines jsonb,
  p_other_amount bigint default 0, p_other_note text default null, p_notes text default null, p_submission_id uuid default null, p_fees bigint default 0
)
returns public.insurer_settlements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org       uuid := app.current_organization_id();
  v_start     date := app.require_treasury(p_facility_id, 'treasury.record');
  v_reference text := app.optional_text(p_reference, 60, 'Numéro du règlement');
  v_note      text := app.optional_text(p_other_note, 300, 'Explication');
  v_notes     text := app.optional_text(p_notes, 300, 'Remarques');
  v_hash      text := md5(concat_ws('|', p_facility_id, p_insurer_id, p_treasury_account_id, p_received_on, coalesce(p_reference, ''), p_amount, p_lines, p_other_amount, coalesce(p_other_note, ''), coalesce(p_notes, ''), coalesce(p_fees, 0)));
  v_insurer   public.insurers;
  v_rec       record;
  v_invoice   record;
  v_left      bigint;
  v_total     bigint := coalesce(p_other_amount, 0);
  v_row       public.insurer_settlements;
begin
  -- Le passage en comptabilité verrouille aussi des factures : l'un après l'autre. Puis un seul règlement à la fois par assureur.
  perform app.lock_accounting(v_org);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('insurer_settlement:' || p_insurer_id::text, 0));
  if p_submission_id is not null then
    select s.* into v_row from public.insurer_settlements s where s.organization_id = v_org and s.submission_id = p_submission_id;
    if found then
      perform app.check_resubmission(v_hash, v_row.submission_hash);
      return v_row;
    end if;
  end if;
  select i.* into v_insurer from public.insurers i where i.id = p_insurer_id and i.organization_id = v_org;
  if v_insurer.id is null then
    raise exception 'Cet assureur est introuvable.' using errcode = 'P0002';
  end if;
  perform app.check_treasury_date(p_received_on, v_start, 'Date de réception');
  perform app.check_treasury_account(p_treasury_account_id, '^(513|5[23]|55)', 'Choisissez où l''argent est arrivé : banque, chèque à encaisser ou mobile money.');
  if v_reference is null then
    raise exception 'Indiquez le numéro du virement ou du chèque de l''assureur.' using errcode = '22023';
  end if;
  if p_amount is null or p_amount not between 0 and 1000000000000 or coalesce(p_other_amount, 0) not between 0 and 1000000000000 then
    raise exception 'Indiquez les montants en FCFA entiers.' using errcode = '22023';
  end if;
  if coalesce(p_fees, 0) < 0 or coalesce(p_fees, 0) > 0 and coalesce(p_fees, 0) >= p_amount then
    raise exception 'Indiquez des frais en FCFA entiers, plus petits que la somme reçue.' using errcode = '22023';
  end if;
  select s.* into v_row from public.insurer_settlements s
  where s.facility_id = p_facility_id and s.insurer_id = p_insurer_id and s.status in ('TO_CONFIRM', 'CONFIRMED') and app.plain_reference(s.reference) = app.plain_reference(v_reference) limit 1;
  if v_row.id is not null then
    raise exception 'Le règlement % de cet assureur porte déjà le numéro %. Si c''est la suite du même, ajoutez « suite » au numéro.', v_row.settlement_number, v_row.reference
      using errcode = '22023';
  end if;
  if coalesce(p_other_amount, 0) > 0 and v_note is null then
    raise exception 'Dites ce que paie la somme sans facture dans SIGAP.' using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 500
     or (jsonb_array_length(p_lines) = 0 and coalesce(p_other_amount, 0) = 0) then
    raise exception 'Choisissez au moins une facture (500 au plus).' using errcode = '22023';
  end if;
  if (select count(*) <> count(distinct lower(l.value ->> 'invoice_id')) from jsonb_array_elements(p_lines) l) then
    raise exception 'La même facture est choisie deux fois, ou une ligne est illisible.' using errcode = '22023';
  end if;
  for v_rec in
    select app.json_uuid(l.value, 'invoice_id', 'Facture') as invoice_id, app.jsonb_int(l.value -> 'amount') as amount,
           app.jsonb_int(coalesce(l.value -> 'loss_amount', '0'::jsonb)) as loss, app.json_text(l.value, 'loss_reason', 200, 'Motif de l''abandon') as reason
    from jsonb_array_elements(p_lines) l order by 1
  loop
    select i.id, i.invoice_number, i.insurer_amount, i.status, c.status as session_status into v_invoice
    from public.invoices i join public.cash_sessions c on c.id = i.cash_session_id
    where i.id = v_rec.invoice_id and i.facility_id = p_facility_id and i.insurer_id = p_insurer_id for update of i;
    if v_invoice.id is null then
      raise exception 'Une facture est introuvable chez cet assureur.' using errcode = 'P0002';
    end if;
    -- Caisse encore ouverte : la facture peut encore être annulée.
    if v_invoice.status = 'CANCELLED' or v_invoice.session_status = 'OPEN' then
      raise exception 'La facture % est annulée, ou sa caisse n''est pas encore clôturée.', v_invoice.invoice_number using errcode = '22023';
    end if;
    if v_rec.amount is null or v_rec.loss is null or v_rec.amount + v_rec.loss < 1 then
      raise exception 'Facture % : indiquez les montants en FCFA entiers.', v_invoice.invoice_number using errcode = '22023';
    end if;
    if (v_rec.loss > 0) <> (v_rec.reason is not null) then
      raise exception 'Facture % : un abandon demande un montant et un motif.', v_invoice.invoice_number using errcode = '22023';
    end if;
    select v_invoice.insurer_amount - x.settled - x.in_progress into v_left from app.insurer_invoice_settled(v_invoice.id) x;
    if v_rec.amount + v_rec.loss > v_left then
      raise exception 'Facture % : l''assureur ne doit plus que % FCFA.', v_invoice.invoice_number, app.fcfa(v_left) using errcode = '22023';
    end if;
    v_total := v_total + v_rec.amount;
  end loop;
  if v_total <> p_amount + coalesce(p_fees, 0) then
    raise exception 'L''assureur a payé % FCFA, frais compris, mais vous avez réparti % FCFA.', app.fcfa(p_amount + coalesce(p_fees, 0)), app.fcfa(v_total) using errcode = '22023';
  end if;
  insert into public.insurer_settlements (organization_id, facility_id, insurer_id, insurer_name, treasury_account_id, received_on, reference, amount, fees, other_amount,
                                          other_note, notes, recorded_by, submission_id, submission_hash)
  values (v_org, p_facility_id, p_insurer_id, v_insurer.name, p_treasury_account_id, p_received_on, v_reference, p_amount, coalesce(p_fees, 0), coalesce(p_other_amount, 0),
          case when p_other_amount > 0 then v_note end, v_notes, auth.uid(), p_submission_id, v_hash)
  returning * into v_row;
  insert into public.insurer_settlement_lines (organization_id, facility_id, insurer_settlement_id, invoice_id, amount, loss_amount, loss_reason)
  select v_org, p_facility_id, v_row.id, (l.value ->> 'invoice_id')::uuid, app.jsonb_int(l.value -> 'amount'),
         app.jsonb_int(coalesce(l.value -> 'loss_amount', '0'::jsonb)), app.clean_text(l.value ->> 'loss_reason')
  from jsonb_array_elements(p_lines) l;
  perform app.emit_event('treasury.settlement_recorded', 'insurer_settlement', v_row.id, p_facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.record_insurer_settlement is
  'Saisit un règlement d''assureur réparti entre ses factures, avec les parts abandonnées ; le directeur financier confirme (treasury.record).';

-- -----------------------------------------------------------------------------
-- Mouvement de fonds
-- -----------------------------------------------------------------------------
create or replace function public.record_funds_transfer(
  p_facility_id uuid, p_from_account_id uuid, p_to_account_id uuid, p_operation_date date, p_amount bigint, p_fees bigint, p_reference text,
  p_notes text default null, p_submission_id uuid default null
)
returns public.funds_transfers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org       uuid := app.current_organization_id();
  v_start     date := app.require_treasury(p_facility_id, 'treasury.record');
  v_reference text := app.optional_text(p_reference, 60, 'Numéro du bordereau');
  v_notes     text := app.optional_text(p_notes, 300, 'Remarques');
  v_hash      text := md5(concat_ws('|', p_facility_id, p_from_account_id, p_to_account_id, p_operation_date, p_amount, p_fees, coalesce(p_reference, ''), coalesce(p_notes, '')));
  v_row       public.funds_transfers;
begin
  if p_submission_id is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('funds_transfer:' || p_submission_id::text, 0));
    select t.* into v_row from public.funds_transfers t where t.organization_id = v_org and t.submission_id = p_submission_id;
    if found then
      perform app.check_resubmission(v_hash, v_row.submission_hash);
      return v_row;
    end if;
  end if;
  perform app.check_treasury_date(p_operation_date, v_start, 'Date');
  perform app.check_treasury_account(p_from_account_id, '^5[1-357]', 'Choisissez le compte d''où sort l''argent.');
  perform app.check_treasury_account(p_to_account_id, '^5[1-357]', 'Choisissez le compte où arrive l''argent.');
  if p_from_account_id = p_to_account_id then
    raise exception 'L''argent doit changer de compte.' using errcode = '22023';
  end if;
  if p_amount is null or p_amount not between 1 and 1000000000000 or coalesce(p_fees, 0) not between 0 and p_amount - 1 then
    raise exception 'Indiquez un montant en FCFA entiers, et des frais plus petits que lui.' using errcode = '22023';
  end if;
  if v_reference is null then
    raise exception 'Indiquez le numéro du bordereau ou de l''opération.' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('funds_transfer:' || p_from_account_id::text || p_to_account_id::text, 0));
  select t.* into v_row from public.funds_transfers t
  where t.facility_id = p_facility_id and t.from_account_id = p_from_account_id and t.to_account_id = p_to_account_id and t.status in ('TO_CONFIRM', 'CONFIRMED')
    and app.plain_reference(t.reference) = app.plain_reference(v_reference) limit 1;
  if v_row.id is not null then
    raise exception 'Le mouvement % entre ces deux comptes porte déjà le numéro %. Si c''est bien un autre mouvement, ajoutez « suite » au numéro.', v_row.transfer_number, v_row.reference
      using errcode = '22023';
  end if;
  insert into public.funds_transfers (organization_id, facility_id, from_account_id, to_account_id, operation_date, amount, fees, reference, notes, recorded_by,
                                      submission_id, submission_hash)
  values (v_org, p_facility_id, p_from_account_id, p_to_account_id, p_operation_date, p_amount, coalesce(p_fees, 0), v_reference, v_notes, auth.uid(),
          p_submission_id, v_hash)
  returning * into v_row;
  perform app.emit_event('treasury.transfer_recorded', 'funds_transfer', v_row.id, p_facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.record_funds_transfer is
  'Saisit un mouvement entre caisse, banque et mobile money, avec ses frais ; le directeur financier confirme (treasury.record).';

-- Règlement d'assureur ou mouvement de fonds : même décision, mêmes règles.
create or replace function app.decide_treasury_document(p_table regclass, p_id uuid, p_decision text, p_reason text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_reason   text := app.optional_text(p_reason, 300, 'Motif');
  v_facility uuid;
  v_status   text;
  v_recorder uuid;
begin
  execute format('select t.facility_id, t.status, t.recorded_by from %s t where t.id = $1 and t.organization_id = $2 for update', p_table)
    into v_facility, v_status, v_recorder using p_id, app.current_organization_id();
  if v_facility is null or auth.uid() is null or v_facility not in (select app.current_facility_ids())
     or not app.has_permission('treasury.view', v_facility) then
    raise exception 'Ce document est introuvable.' using errcode = 'P0002';
  end if;
  if p_decision is null or p_decision not in ('CONFIRMED', 'REFUSED', 'CANCELLED') then
    raise exception 'Décision inconnue.' using errcode = '22023';
  end if;
  if v_status not in ('TO_CONFIRM', 'CONFIRMED') or (v_status = 'CONFIRMED' and p_decision <> 'CANCELLED') then
    raise exception 'Ce document n''attend plus cette décision.' using errcode = '22023';
  end if;
  if p_decision = 'CANCELLED' and v_status = 'TO_CONFIRM' then
    -- Le comptable retire une saisie que personne n'a encore confirmée ; le directeur financier, lui, la refuse.
    if not app.has_permission('treasury.record', v_facility) then
      raise exception 'Vous n''avez pas le droit de retirer cette saisie.' using errcode = '42501';
    end if;
  elsif not app.has_permission('treasury.sign', v_facility) then
    raise exception 'Seul le directeur financier confirme, refuse ou annule après confirmation.' using errcode = '42501';
  elsif v_recorder = auth.uid() then
    raise exception 'Celui qui a saisi ne confirme pas.' using errcode = '42501';
  end if;
  if p_decision = 'CONFIRMED' then
    execute format('update %s set status = ''CONFIRMED'', confirmed_by = $2, confirmed_at = now() where id = $1', p_table) using p_id, auth.uid();
  else
    if v_reason is null then
      raise exception 'Indiquez le motif.' using errcode = '22023';
    end if;
    execute format('update %s set status = $3, ended_by = $2, ended_at = now(), end_reason = $4 where id = $1', p_table) using p_id, auth.uid(), p_decision, v_reason;
  end if;
  perform app.emit_event('treasury.document_decided', case p_table when 'public.insurer_settlements'::regclass then 'insurer_settlement' else 'funds_transfer' end,
                         p_id, v_facility, jsonb_build_object('status', p_decision));
end;
$$;

create or replace function public.decide_insurer_settlement(p_id uuid, p_decision text, p_reason text default null)
returns public.insurer_settlements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.insurer_settlements;
begin
  perform app.decide_treasury_document('public.insurer_settlements', p_id, p_decision, p_reason);
  select s.* into v_row from public.insurer_settlements s where s.id = p_id;
  if p_decision = 'CONFIRMED' then
    perform app.check_treasury_account(v_row.treasury_account_id, '^5', 'Le compte de ce règlement est désactivé. Réactivez-le dans le plan comptable, ou refusez.');
    perform app.check_fees_account(v_row.fees);
  end if;
  return v_row;
end;
$$;
comment on function public.decide_insurer_settlement is 'Confirme, refuse ou annule un règlement d''assureur (treasury.sign ; le comptable retire sa saisie en attente).';

create or replace function public.decide_funds_transfer(p_id uuid, p_decision text, p_reason text default null)
returns public.funds_transfers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.funds_transfers;
begin
  perform app.decide_treasury_document('public.funds_transfers', p_id, p_decision, p_reason);
  select t.* into v_row from public.funds_transfers t where t.id = p_id;
  if p_decision = 'CONFIRMED' then
    perform app.check_treasury_account(x, '^5', 'Un compte de ce mouvement est désactivé. Réactivez-le dans le plan comptable, ou refusez.')
    from unnest(array[v_row.from_account_id, v_row.to_account_id]) x;
    perform app.check_fees_account(v_row.fees);
  end if;
  return v_row;
end;
$$;
comment on function public.decide_funds_transfer is 'Confirme, refuse ou annule un mouvement de fonds (treasury.sign ; le comptable retire sa saisie en attente).';

-- -----------------------------------------------------------------------------
-- Passage en comptabilité : les trois documents rejoignent ceux de la première tranche
-- -----------------------------------------------------------------------------
alter table public.accounting_entries drop constraint accounting_entries_source_type_check;
alter table public.accounting_entries add constraint accounting_entries_source_type_check
  check (source_type in ('INVOICE', 'PAYMENT', 'WAIVER', 'CASH_SESSION', 'SUPPLIER_INVOICE', 'SUPPLIER_PAYMENT', 'INSURER_SETTLEMENT', 'FUNDS_TRANSFER'));

alter function app.accounting_sources(uuid) rename to accounting_document_sources;
create function app.accounting_sources(p_org uuid)
returns table (facility_id uuid, source_type text, source_id uuid, source_event text, operation_date date, reference text, amount bigint,
               needs_account boolean, rank int)
language sql
stable
set search_path = ''
as $$
  with s as (select x.start_date, o.timezone from public.accounting_settings x join public.organizations o on o.id = x.organization_id
             where x.organization_id = p_org),
  docs as (
    -- Les espèces attendent la validation de leur session, comme les encaissements.
    select p.facility_id, 'SUPPLIER_PAYMENT' as source_type, p.id as source_id, p.paid_on as on_date, p.payment_number::text as reference, p.amount + p.fees as amount,
           p.status = 'PAID' and (p.cash_session_id is null or c.status = 'VALIDATED') as is_ready,
           case when p.status = 'CANCELLED' then p.ended_at end as cancelled_at
    from public.supplier_payments p left join public.cash_sessions c on c.id = p.cash_session_id
    where p.organization_id = p_org and p.paid_at is not null
    union all
    select r.facility_id, 'INSURER_SETTLEMENT', r.id, r.received_on, r.settlement_number::text, r.amount + r.fees + coalesce(l.loss, 0), r.status = 'CONFIRMED',
           case when r.status = 'CANCELLED' then r.ended_at end
    from public.insurer_settlements r
    left join lateral (select sum(x.loss_amount)::bigint as loss from public.insurer_settlement_lines x where x.insurer_settlement_id = r.id) l on true
    where r.organization_id = p_org and r.confirmed_at is not null
    union all
    select t.facility_id, 'FUNDS_TRANSFER', t.id, t.operation_date, t.transfer_number::text, t.amount, t.status = 'CONFIRMED',
           case when t.status = 'CANCELLED' then t.ended_at end
    from public.funds_transfers t where t.organization_id = p_org and t.confirmed_at is not null
  )
  select * from app.accounting_document_sources(p_org)
  union all
  select d.facility_id, d.source_type, d.source_id, 'POST', d.on_date, d.reference, d.amount, false, 7
  from s, docs d
  where d.is_ready and d.on_date >= s.start_date
    and not exists (select 1 from public.accounting_entries e where e.source_type = d.source_type and e.source_id = d.source_id and e.source_event = 'POST')
  union all
  select d.facility_id, d.source_type, d.source_id, 'CANCEL', greatest((d.cancelled_at at time zone s.timezone)::date, e.entry_date), d.reference, d.amount, false, 8
  from s, docs d
  join public.accounting_entries e on e.source_type = d.source_type and e.source_id = d.source_id and e.source_event = 'POST' and e.reversed_by_entry_id is null
  where d.cancelled_at is not null
$$;

alter function app.post_source(uuid, text, uuid, text, date, jsonb) rename to post_document;
create function app.post_source(p_org uuid, p_type text, p_id uuid, p_event text, p_operation_date date, p_charges jsonb)
returns public.accounting_entries
language plpgsql
set search_path = ''
as $$
declare
  v_date       date := app.accounting_open_date(p_org, p_operation_date);
  v_payment    public.supplier_payments;
  v_settlement public.insurer_settlements;
  v_transfer   public.funds_transfers;
  v_facility   uuid;
  v_reference  text;
  v_text       text;
  v_accounts   uuid[];
  v_loss       bigint;
  v_lines      jsonb;
begin
  -- L'annulation (même écriture en négatif) est la même pour tous.
  if p_event <> 'POST' or p_type not in ('SUPPLIER_PAYMENT', 'INSURER_SETTLEMENT', 'FUNDS_TRANSFER') then
    return app.post_document(p_org, p_type, p_id, p_event, p_operation_date, p_charges);
  end if;
  if v_date is null then
    raise exception 'Aucun mois n''est ouvert pour une opération du %.', to_char(p_operation_date, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  case p_type
  when 'SUPPLIER_PAYMENT' then
    select p.* into v_payment from public.supplier_payments p where p.id = p_id for share;
    if v_payment.status <> 'PAID' then
      raise exception 'Le paiement % vient d''être annulé.', v_payment.payment_number using errcode = '40001';
    end if;
    v_accounts := array[coalesce(v_payment.treasury_account_id, app.cash_account(p_org))];
    v_facility := v_payment.facility_id;
    v_reference := v_payment.payment_number;
    v_text := 'Paiement ' || case v_payment.method when 'CASH' then 'en espèces' when 'CHEQUE' then 'par chèque ' || v_payment.reference
                               when 'TRANSFER' then 'par virement ' || v_payment.reference else 'par mobile money ' || v_payment.reference end
              || ', ' || v_payment.supplier_name;
    v_lines := jsonb_build_array(
      jsonb_build_object('account_id', app.mapped_account(p_org, 'SUPPLIERS'), 'auxiliary_id', v_payment.supplier_id, 'debit', v_payment.amount),
      case when v_payment.fees > 0 then jsonb_build_object('account_id', app.mapped_account(p_org, 'BANK_FEES'), 'debit', v_payment.fees) else '{}'::jsonb end,
      jsonb_build_object('account_id', v_accounts[1], 'credit', v_payment.amount + v_payment.fees));
  when 'INSURER_SETTLEMENT' then
    select r.* into v_settlement from public.insurer_settlements r where r.id = p_id for share;
    if v_settlement.status <> 'CONFIRMED' then
      raise exception 'Le règlement % vient d''être annulé.', v_settlement.settlement_number using errcode = '40001';
    end if;
    select coalesce(sum(l.loss_amount), 0) into v_loss from public.insurer_settlement_lines l where l.insurer_settlement_id = p_id;
    v_accounts := array[v_settlement.treasury_account_id];
    v_facility := v_settlement.facility_id;
    v_reference := v_settlement.settlement_number;
    v_text := 'Règlement ' || v_settlement.reference || ', ' || v_settlement.insurer_name;
    v_lines := jsonb_build_array(
      jsonb_build_object('account_id', v_accounts[1], 'debit', v_settlement.amount),
      case when v_settlement.fees > 0 then jsonb_build_object('account_id', app.mapped_account(p_org, 'BANK_FEES'), 'debit', v_settlement.fees) else '{}'::jsonb end,
      case when v_loss > 0 then jsonb_build_object('account_id', app.mapped_account(p_org, 'INSURER_LOSS'), 'debit', v_loss,
                                                   'description', 'Refusé par l''assureur, abandonné') else '{}'::jsonb end,
      jsonb_build_object('account_id', app.mapped_account(p_org, 'INSURERS'), 'auxiliary_id', v_settlement.insurer_id, 'credit', v_settlement.amount + v_settlement.fees + v_loss));
  when 'FUNDS_TRANSFER' then
    select t.* into v_transfer from public.funds_transfers t where t.id = p_id for share;
    if v_transfer.status <> 'CONFIRMED' then
      raise exception 'Le mouvement % vient d''être annulé.', v_transfer.transfer_number using errcode = '40001';
    end if;
    v_accounts := array[v_transfer.from_account_id, v_transfer.to_account_id];
    v_facility := v_transfer.facility_id;
    v_reference := v_transfer.transfer_number;
    v_text := 'Mouvement de fonds ' || v_transfer.reference;
    v_lines := jsonb_build_array(
      jsonb_build_object('account_id', v_transfer.to_account_id, 'debit', v_transfer.amount - v_transfer.fees),
      case when v_transfer.fees > 0 then jsonb_build_object('account_id', app.mapped_account(p_org, 'BANK_FEES'), 'debit', v_transfer.fees) else '{}'::jsonb end,
      jsonb_build_object('account_id', v_transfer.from_account_id, 'credit', v_transfer.amount));
  end case;
  return app.insert_entry(p_org, v_facility,
    -- Le journal suit les comptes : la banque d'abord, puis la caisse, sinon le mobile money.
    (select case when bool_or(a.account_number ~ '^5[1-4]') then 'BQ' when bool_or(a.account_number ~ '^57') then 'CA' else 'MM' end
     from public.accounting_accounts a where a.id = any (v_accounts)),
    v_date, p_operation_date, v_reference, left(v_text, 200), v_lines, 'AUTO', 'POSTED', p_type, p_id, p_event, null, null, null);
end;
$$;

-- Comme avant, avec le fournisseur ou l'assureur des documents de trésorerie.
create or replace function public.accounting_to_post(p_facility_id uuid)
returns table (source_type text, source_id uuid, source_event text, operation_date date, reference text, party text, amount bigint,
               cost_amount bigint, reason text, message text, suggested_account_id uuid, detail text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_accounting_view(p_facility_id);
begin
  return query
  select s.source_type, s.source_id, s.source_event, s.operation_date, s.reference,
         case s.source_type
           when 'CASH_SESSION' then (select p.display_name::text from public.cash_sessions c join public.profiles p on p.id = c.cashier_id where c.id = s.source_id)
           when 'SUPPLIER_PAYMENT' then (select p.supplier_name::text from public.supplier_payments p where p.id = s.source_id)
           when 'INSURER_SETTLEMENT' then (select r.insurer_name::text from public.insurer_settlements r where r.id = s.source_id)
           else f.supplier_name::text end,
         s.amount,
         case when s.source_event = 'POST' then app.supplier_invoice_cost(f, x.recover_vat) end,
         case when app.accounting_open_date(v_org, s.operation_date) is null then 'NO_OPEN_PERIOD' when s.needs_account and s.source_event = 'CANCEL' then 'OPENING_BALANCE' when s.needs_account and s.source_type = 'CASH_SESSION' then 'DECIDE_SHORTAGE'
              when s.needs_account then 'CHOOSE_ACCOUNT'
              when e.message is not null then 'ERROR' else 'READY' end,
         e.message::text,
         -- Dernier compte utilisé pour ce fournisseur.
         case when s.needs_account and s.source_event = 'POST' then (
           select l.account_id from public.accounting_entries n
           join public.accounting_entry_lines l on l.accounting_entry_id = n.id and l.debit > 0
           join public.accounting_accounts a on a.id = l.account_id and a.account_class in (2, 6) and a.is_active and a.allows_posting
           join public.supplier_invoices z on z.id = n.source_id and z.supplier_id = f.supplier_id
           where n.organization_id = v_org and n.facility_id = s.facility_id and n.source_type = 'SUPPLIER_INVOICE' and n.source_event = 'POST'
           order by n.created_at desc, l.debit desc limit 1) end,
         left(coalesce(f.subject, (select string_agg(i.description, ', ' order by i.line_number) from public.supplier_invoice_items i where i.supplier_invoice_id = f.id)), 200)
  from app.accounting_sources(v_org) s
  join public.accounting_settings x on x.organization_id = v_org
  left join public.supplier_invoices f on s.source_type = 'SUPPLIER_INVOICE' and f.id = s.source_id
  left join public.accounting_posting_errors e on e.source_type = s.source_type and e.source_id = s.source_id and e.source_event = s.source_event
  where p_facility_id is null or s.facility_id = p_facility_id
  -- D'abord ce qui demande une action.
  order by (s.needs_account or e.message is not null) desc, s.operation_date, s.rank, s.reference limit 500;
end;
$$;

-- Avant de clôturer un mois : règlements et mouvements de ce mois encore à confirmer, paiements signés pas encore notés.
alter function public.accounting_period_checks(uuid) set schema app;
alter function app.accounting_period_checks(uuid) rename to accounting_document_checks;
create function public.accounting_period_checks(p_period_id uuid)
returns table (code text, is_blocking boolean, items bigint, detail text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
  v_end date;
begin
  -- Contrôle aussi le droit et l'existence du mois.
  return query select * from app.accounting_document_checks(p_period_id);
  select p.end_date into v_end from public.accounting_periods p where p.id = p_period_id;
  return query
  select x.code, false, x.items, x.detail from (
    select 1 as n, 'TREASURY_TO_CONFIRM' as code, count(*) as items, min(z.number) as detail from (
      select r.settlement_number::text as number from public.insurer_settlements r where r.organization_id = v_org and r.status = 'TO_CONFIRM' and r.received_on <= v_end
      union all
      select t.transfer_number::text from public.funds_transfers t where t.organization_id = v_org and t.status = 'TO_CONFIRM' and t.operation_date <= v_end) z
    union all
    select 2, 'PAYMENTS_TO_COMPLETE', count(*), min(p.payment_number) from public.supplier_payments p
    where p.organization_id = v_org and p.status = 'TO_PAY' and p.method <> 'CASH' and p.recorded_at < v_end + 1
    union all
    -- Chèque rejeté : si son règlement est annulé mais pas sa remise en banque, il reste moins que rien à encaisser.
    select 3, 'NEGATIVE_CHEQUES', count(*), min(z.account_number) from (
      select a.account_number::text as account_number from public.accounting_entries e
      join public.accounting_entry_lines l on l.accounting_entry_id = e.id join public.accounting_accounts a on a.id = l.account_id
      where e.organization_id = v_org and e.status = 'POSTED' and e.entry_date <= v_end and starts_with(a.account_number, '51')
      group by a.account_number, e.facility_id having sum(l.debit - l.credit) < 0) z
  ) x where x.items > 0 order by x.n;
end;
$$;
comment on function public.accounting_period_checks is 'Avant de clôturer un mois : ce qui bloque (is_blocking) et ce qui mérite un regard (accounting.view, toute l''organisation).';

-- -----------------------------------------------------------------------------
-- Lectures pour les écrans
-- -----------------------------------------------------------------------------
create or replace function app.person_name(p_id uuid)
returns text
language sql
stable
set search_path = ''
as $$ select p.display_name::text from public.profiles p where p.id = p_id $$;

-- Comptes de trésorerie et leur solde comptable (écritures validées), dans tout l'établissement.
create or replace function public.treasury_accounts(p_facility_id uuid)
returns table (account_id uuid, account_number text, account_name text, balance bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.require_treasury(p_facility_id, 'treasury.view');
  return query
  select a.id, a.account_number::text, a.account_name::text,
         coalesce((select sum(l.debit - l.credit) from public.accounting_entry_lines l join public.accounting_entries e on e.id = l.accounting_entry_id
                   where l.account_id = a.id and e.status = 'POSTED' and e.facility_id = p_facility_id), 0)::bigint
  from public.accounting_accounts a
  where a.organization_id = app.current_organization_id() and a.is_active and a.allows_posting and a.account_number ~ '^5[1-357]'
  order by a.account_number;
end;
$$;
comment on function public.treasury_accounts is 'Banque, caisse et mobile money avec leur solde comptable dans l''établissement (treasury.view).';

create or replace function public.supplier_invoices_to_pay(p_facility_id uuid)
returns table (invoice_id uuid, invoice_number text, supplier_reference text, supplier_id uuid, supplier_name text, invoice_date date, due_date date,
               total_amount bigint, paid_amount bigint, in_progress_amount bigint, remaining_amount bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_facility_id is null or not app.has_permission('treasury.view', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de lire la trésorerie.' using errcode = '42501';
  end if;
  return query
  select i.id, i.invoice_number::text, i.supplier_reference::text, i.supplier_id, i.supplier_name::text, i.invoice_date, i.due_date, i.total_amount::bigint,
         x.paid, x.in_progress, i.total_amount::bigint - x.paid - x.in_progress
  from public.supplier_invoices i cross join lateral app.supplier_invoice_paid(i.id) x
  where i.facility_id = p_facility_id and i.organization_id = app.current_organization_id() and i.status = 'APPROVED'
    and i.total_amount > x.paid + x.in_progress
  order by i.due_date, i.invoice_number limit 1000;
end;
$$;
comment on function public.supplier_invoices_to_pay is 'Factures avec bon à payer qui ne sont pas encore réglées, les plus pressées d''abord (treasury.view).';

-- Pour les écrans des achats : où en est le paiement de chaque facture.
create or replace function public.supplier_invoice_payments(p_invoice_ids uuid[])
returns table (invoice_id uuid, paid_amount bigint, in_progress_amount bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or cardinality(p_invoice_ids) > 500 then
    raise exception 'Demandez 500 factures au plus.' using errcode = '22023';
  end if;
  return query
  select i.id, x.paid, x.in_progress from public.supplier_invoices i cross join lateral app.supplier_invoice_paid(i.id) x
  where i.id = any (p_invoice_ids) and i.organization_id = app.current_organization_id() and app.has_permission('purchasing.view', i.facility_id);
end;
$$;
comment on function public.supplier_invoice_payments is 'Montant payé et en cours de paiement de chaque facture de fournisseur (purchasing.view).';

-- p_view : TO_SIGN, TO_PAY, DONE (payés) ou ENDED (refusés, annulés) ; ou un seul paiement avec p_payment_id.
create or replace function public.list_supplier_payments(p_facility_id uuid, p_view text default null, p_payment_id uuid default null, p_invoice_id uuid default null)
returns table (id uuid, payment_number text, supplier_id uuid, supplier_name text, method text, account_name text, amount bigint, fees bigint, reference text,
               beneficiary text, notes text, direction_required boolean, status text, recorded_by uuid, recorded_by_name text, recorded_at timestamptz, finance_by_name text, finance_at timestamptz,
               direction_by_name text, direction_at timestamptz, paid_on date, paid_by_name text, ended_by_name text, ended_at timestamptz, end_reason text,
               can_sign boolean, session_open boolean, lines jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_facility_id is null or not app.has_permission('treasury.view', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de lire la trésorerie.' using errcode = '42501';
  end if;
  return query
  select p.id, p.payment_number::text, p.supplier_id, p.supplier_name::text, p.method::text, a.account_name::text, p.amount, p.fees, p.reference::text, p.beneficiary::text,
         p.notes::text, p.direction_required, p.status::text, p.recorded_by, app.person_name(p.recorded_by), p.recorded_at, app.person_name(p.finance_by), p.finance_at,
         app.person_name(p.direction_by), p.direction_at, p.paid_on, app.person_name(p.paid_by), app.person_name(p.ended_by), p.ended_at, p.end_reason::text,
         app.supplier_payment_capacity(p) is not null, exists (select 1 from public.cash_sessions c where c.id = p.cash_session_id and c.status = 'OPEN'),
         (select jsonb_agg(jsonb_build_object('invoice_id', i.id, 'invoice_number', i.invoice_number, 'supplier_reference', i.supplier_reference,
                                              'invoice_date', i.invoice_date, 'total_amount', i.total_amount::bigint, 'amount', l.amount) order by i.invoice_date, i.invoice_number)
          from public.supplier_payment_lines l join public.supplier_invoices i on i.id = l.supplier_invoice_id where l.supplier_payment_id = p.id)
  from public.supplier_payments p left join public.accounting_accounts a on a.id = p.treasury_account_id
  where p.facility_id = p_facility_id and p.organization_id = app.current_organization_id()
    and (p_payment_id is null or p.id = p_payment_id)
    and (p_invoice_id is null or exists (select 1 from public.supplier_payment_lines l where l.supplier_payment_id = p.id and l.supplier_invoice_id = p_invoice_id))
    and (p_view is null or p.status = any (case p_view when 'DONE' then array['PAID'] when 'ENDED' then array['REFUSED', 'CANCELLED'] else array[p_view] end))
  order by p.recorded_at desc, p.payment_number desc limit 200;
end;
$$;
comment on function public.list_supplier_payments is 'Paiements aux fournisseurs avec leurs factures et leurs signatures, 200 au plus (treasury.view).';

create or replace function public.insurer_open_invoices(p_facility_id uuid, p_insurer_id uuid)
returns table (invoice_id uuid, invoice_number text, invoice_date date, patient_name text, prior_authorization_number text, insurer_amount bigint,
               settled_amount bigint, in_progress_amount bigint, remaining_amount bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_facility_id is null or not app.has_permission('treasury.view', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de lire la trésorerie.' using errcode = '42501';
  end if;
  return query
  select i.id, i.invoice_number::text, i.invoice_date, app.auxiliary_name('PATIENT', i.patient_id), i.prior_authorization_number::text, i.insurer_amount::bigint,
         x.settled, x.in_progress, i.insurer_amount::bigint - x.settled - x.in_progress
  from public.invoices i join public.cash_sessions c on c.id = i.cash_session_id cross join lateral app.insurer_invoice_settled(i.id) x
  where i.facility_id = p_facility_id and i.organization_id = app.current_organization_id() and i.insurer_id = p_insurer_id
    and i.status <> 'CANCELLED' and c.status <> 'OPEN' and i.insurer_amount > x.settled + x.in_progress
  order by i.invoice_date, i.invoice_number limit 1000;
end;
$$;
comment on function public.insurer_open_invoices is 'Factures que l''assureur n''a pas encore réglées en entier, les plus anciennes d''abord (treasury.view).';

create or replace function public.list_insurer_settlements(p_facility_id uuid)
returns table (id uuid, settlement_number text, insurer_name text, account_name text, received_on date, reference text, amount bigint, fees bigint, loss_amount bigint,
               other_amount bigint, other_note text, notes text, status text, recorded_by uuid, recorded_by_name text, recorded_at timestamptz,
               confirmed_by_name text, confirmed_at timestamptz, ended_by_name text, ended_at timestamptz, end_reason text, lines jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_facility_id is null or not app.has_permission('treasury.view', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de lire la trésorerie.' using errcode = '42501';
  end if;
  return query
  select r.id, r.settlement_number::text, r.insurer_name::text, a.account_name::text, r.received_on, r.reference::text, r.amount, r.fees,
         coalesce((select sum(l.loss_amount) from public.insurer_settlement_lines l where l.insurer_settlement_id = r.id), 0)::bigint,
         r.other_amount, r.other_note::text, r.notes::text, r.status::text, r.recorded_by, app.person_name(r.recorded_by), r.recorded_at,
         app.person_name(r.confirmed_by), r.confirmed_at, app.person_name(r.ended_by), r.ended_at, r.end_reason::text,
         coalesce((select jsonb_agg(jsonb_build_object('invoice_number', i.invoice_number, 'invoice_date', i.invoice_date, 'patient_name', app.auxiliary_name('PATIENT', i.patient_id),
                                              'insurer_amount', i.insurer_amount, 'amount', l.amount, 'loss_amount', l.loss_amount, 'loss_reason', l.loss_reason)
                            order by i.invoice_date, i.invoice_number)
          from public.insurer_settlement_lines l join public.invoices i on i.id = l.invoice_id where l.insurer_settlement_id = r.id), '[]'::jsonb)
  from public.insurer_settlements r join public.accounting_accounts a on a.id = r.treasury_account_id
  where r.facility_id = p_facility_id and r.organization_id = app.current_organization_id()
  order by (r.status = 'TO_CONFIRM') desc, r.received_on desc, r.settlement_number desc limit 200;
end;
$$;
comment on function public.list_insurer_settlements is 'Règlements des assureurs, ceux à confirmer d''abord, 200 au plus (treasury.view).';

create or replace function public.list_funds_transfers(p_facility_id uuid)
returns table (id uuid, transfer_number text, from_name text, to_name text, operation_date date, amount bigint, fees bigint, reference text, notes text, status text,
               recorded_by uuid, recorded_by_name text, recorded_at timestamptz, confirmed_by_name text, confirmed_at timestamptz, ended_by_name text,
               ended_at timestamptz, end_reason text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_facility_id is null or not app.has_permission('treasury.view', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de lire la trésorerie.' using errcode = '42501';
  end if;
  return query
  select t.id, t.transfer_number::text, f.account_name::text, d.account_name::text, t.operation_date, t.amount, t.fees, t.reference::text, t.notes::text, t.status::text,
         t.recorded_by, app.person_name(t.recorded_by), t.recorded_at, app.person_name(t.confirmed_by), t.confirmed_at, app.person_name(t.ended_by), t.ended_at, t.end_reason::text
  from public.funds_transfers t join public.accounting_accounts f on f.id = t.from_account_id join public.accounting_accounts d on d.id = t.to_account_id
  where t.facility_id = p_facility_id and t.organization_id = app.current_organization_id()
  order by (t.status = 'TO_CONFIRM') desc, t.operation_date desc, t.transfer_number desc limit 200;
end;
$$;
comment on function public.list_funds_transfers is 'Mouvements de fonds, ceux à confirmer d''abord, 200 au plus (treasury.view).';

-- Ce que le caissier voit : les bons à payer de son établissement, sans le reste de la trésorerie.
create or replace function public.cash_payments_to_make(p_facility_id uuid)
returns table (id uuid, payment_number text, supplier_name text, beneficiary text, amount bigint, invoices text, recorded_by_name text, recorded_at timestamptz)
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
  select p.id, p.payment_number::text, p.supplier_name::text, p.beneficiary::text, p.amount,
         (select string_agg(i.supplier_reference, ', ' order by i.invoice_date) from public.supplier_payment_lines l join public.supplier_invoices i on i.id = l.supplier_invoice_id
          where l.supplier_payment_id = p.id), app.person_name(p.recorded_by), p.recorded_at
  from public.supplier_payments p
  where p.facility_id = p_facility_id and p.organization_id = app.current_organization_id() and p.method = 'CASH' and p.status = 'TO_PAY'
  order by p.recorded_at limit 200;
end;
$$;
comment on function public.cash_payments_to_make is 'Bons de sortie de caisse que le caissier peut payer (cash.pay_out).';

-- Espèces sorties d'une session : pour le caissier et pour ceux qui contrôlent sa clôture.
create or replace function public.cash_session_payouts(p_session_id uuid)
returns table (id uuid, payment_number text, supplier_name text, beneficiary text, amount bigint, invoices text, paid_at timestamptz, paid_by_name text, status text, end_reason text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (
       select 1 from public.cash_sessions s where s.id = p_session_id and s.organization_id = app.current_organization_id()
         and (s.cashier_id = auth.uid() or app.has_permission('cash.validate_session', s.facility_id) or app.has_permission('cash.force_close', s.facility_id)
              or app.has_permission('report.view', s.facility_id))) then
    raise exception 'Cette session de caisse est introuvable.' using errcode = 'P0002';
  end if;
  return query
  select p.id, p.payment_number::text, p.supplier_name::text, p.beneficiary::text, p.amount,
         (select string_agg(i.supplier_reference, ', ' order by i.invoice_date) from public.supplier_payment_lines l join public.supplier_invoices i on i.id = l.supplier_invoice_id
          where l.supplier_payment_id = p.id), p.paid_at, app.person_name(p.paid_by), p.status::text, p.end_reason::text
  from public.supplier_payments p where p.cash_session_id = p_session_id order by p.paid_at;
end;
$$;
comment on function public.cash_session_payouts is 'Espèces remises aux fournisseurs pendant une session de caisse.';

-- Factures à payer, pour l'écran des achats : une facture soldée n'y est plus.
create or replace function public.unpaid_supplier_invoices(p_facility_id uuid)
returns setof public.supplier_invoices
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_facility_id is null or not app.has_permission('purchasing.view', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de lire les factures des fournisseurs.' using errcode = '42501';
  end if;
  return query
  select i.* from public.supplier_invoices i cross join lateral app.supplier_invoice_paid(i.id) x
  where i.facility_id = p_facility_id and i.organization_id = app.current_organization_id() and i.status = 'APPROVED' and i.total_amount > x.paid;
end;
$$;
comment on function public.unpaid_supplier_invoices is 'Factures avec bon à payer et pas encore entièrement payées (purchasing.view).';

-- Sommes dues : ce qui a déjà été payé n'est plus dû.
create or replace function public.supplier_balances(p_facility_id uuid)
returns table (supplier_id uuid, supplier_name text, approved_count bigint, approved_amount numeric, overdue_amount numeric,
               next_due_date date, waiting_count bigint, waiting_amount numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := app.org_today(app.current_organization_id());
begin
  if auth.uid() is null or p_facility_id is null or not app.has_permission('purchasing.view', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de lire les sommes dues.' using errcode = '42501';
  end if;
  return query
  select s.id, s.name::text, count(*) filter (where i.status = 'APPROVED'),
         coalesce(sum(i.due) filter (where i.status = 'APPROVED'), 0),
         coalesce(sum(i.due) filter (where i.status = 'APPROVED' and i.due_date < v_today), 0),
         min(i.due_date) filter (where i.status = 'APPROVED'),
         count(*) filter (where i.status = 'TO_APPROVE'),
         coalesce(sum(i.due) filter (where i.status = 'TO_APPROVE'), 0)
  from (select f.supplier_id, f.status, f.due_date, f.total_amount - x.paid as due
        from public.supplier_invoices f cross join lateral app.supplier_invoice_paid(f.id) x
        where f.facility_id = p_facility_id and f.organization_id = app.current_organization_id() and f.status in ('TO_APPROVE', 'APPROVED') and f.total_amount > x.paid) i
  join public.pharmacy_suppliers s on s.id = i.supplier_id
  group by s.id order by min(i.due_date), s.name;
end;
$$;
comment on function public.supplier_balances is 'Par fournisseur : reste à payer avec bon à payer, part en retard, prochaine date limite, montant à valider (purchasing.view).';

-- Avec ce que l'assureur a déjà réglé (ou que la clinique a abandonné) et ce qu'il doit encore.
drop function public.insurer_receivables(date, date);
create function public.insurer_receivables(p_from date default null, p_to date default null)
returns table (insurer_id uuid, insurer_code text, insurer_name text, invoice_count integer, total_amount bigint, insurer_amount bigint, patient_amount bigint,
               settled_amount bigint, remaining_amount bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if app.current_organization_id() is null
     or not (app.has_org_permission('insurance.manage') or app.has_org_permission('report.view')) then
    raise exception 'Vous n''avez pas accès aux montants dus par les assureurs.' using errcode = '42501';
  end if;
  return query
  select ins.id, ins.code::text, ins.name::text, count(*)::integer, sum(i.total_amount)::bigint, sum(i.insurer_amount)::bigint, sum(i.patient_amount)::bigint,
         sum(x.settled)::bigint, (sum(i.insurer_amount) - sum(x.settled))::bigint
  from public.invoices i join public.insurers ins on ins.id = i.insurer_id cross join lateral app.insurer_invoice_settled(i.id) x
  where i.organization_id = app.current_organization_id() and i.status <> 'CANCELLED'
    and (p_from is null or i.invoice_date >= p_from) and (p_to is null or i.invoice_date <= p_to)
  group by ins.id, ins.code, ins.name
  order by sum(i.insurer_amount) - sum(x.settled) desc, ins.code;
end;
$$;
comment on function public.insurer_receivables is
  'Par assureur, sur les factures non annulées : dû, déjà réglé ou abandonné, reste dû (insurance.manage ou report.view sur toute l''organisation).';

do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace
             and p.proname in ('guard_treasury', 'guard_drawer', 'plain_reference', 'check_fees_account', 'retire_transfer_templates', 'accounting_mapping_rule', 'install_treasury_mappings', 'install_treasury_on_start', 'require_treasury', 'check_treasury_date',
                               'check_treasury_account', 'check_resubmission', 'cash_account', 'supplier_invoice_paid', 'insurer_invoice_settled',
                               'guard_paid_supplier_invoice', 'guard_settled_invoice', 'cash_session_expected_cash', 'lock_supplier_payment', 'supplier_payment_capacity', 'decide_treasury_document',
                               'accounting_sources', 'accounting_document_sources', 'post_source', 'post_document', 'accounting_document_checks', 'person_name') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
             and p.proname in ('record_supplier_payment', 'sign_supplier_payment', 'complete_supplier_payment', 'pay_out_cash', 'cancel_supplier_payment',
                               'record_insurer_settlement', 'decide_insurer_settlement', 'record_funds_transfer', 'decide_funds_transfer', 'treasury_accounts',
                               'supplier_invoices_to_pay', 'unpaid_supplier_invoices', 'supplier_invoice_payments', 'list_supplier_payments', 'insurer_open_invoices', 'list_insurer_settlements',
                               'list_funds_transfers', 'cash_payments_to_make', 'cash_session_payouts', 'accounting_period_checks', 'insurer_receivables') loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
