-- =============================================================================
-- Caisse (dictionnaire v1.1 : service_catalog, invoices, invoice_items, payments,
-- payment_allocations, payment_methods, cash_registers, cash_sessions)
-- Note de conception : « SIGAP — Conception de la caisse (MVP) ».
--
-- Choix du MVP :
--   * un seul tarif : le prix du catalogue (pas de price_lists, pas de remise) ;
--   * montants en FCFA (XOF), nombres entiers, taux de change 1 ;
--   * un paiement = une facture (payment_allocations reste en place pour la suite) ;
--   * montant payé et reste à payer CALCULÉS (vue invoice_balances), jamais saisis ;
--   * le caissier encaisse dans SA session ouverte ; le directeur financier valide les
--     clôtures et il est le seul à annuler (séparation des tâches, décision du 13/12/2026) ;
--   * écart assumé au dictionnaire : la facture est rattachée à la VENUE (encounter_id),
--     comme les constantes, car la consultation n'existe pas encore au passage en caisse.
-- Écriture uniquement par les fonctions serveur (RPC) ci-dessous.
-- =============================================================================

-- Gestion du catalogue des prix (décision : le directeur financier).
insert into public.permissions (code, module, action, description) values
  ('billing.manage_prices', 'billing', 'manage_prices', 'Gérer le catalogue des actes et leurs prix');
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.code = 'DIRECTEUR_FINANCIER' and p.code = 'billing.manage_prices';

-- -----------------------------------------------------------------------------
-- Modes de paiement (organisation)
-- -----------------------------------------------------------------------------
create table public.payment_methods (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid         not null references public.organizations (id),
  code               varchar(30)  not null check (code ~ '^[A-Z][A-Z0-9_]*$'),
  name               varchar(100) not null,
  method_type        varchar(20)  not null check (method_type in ('CASH', 'MOBILE_MONEY', 'CARD', 'TRANSFER', 'CHEQUE')),
  requires_reference boolean      not null default false,
  is_active          boolean      not null default true,
  display_order      smallint     not null default 0,
  created_at         timestamptz  not null default now(),
  created_by         uuid         default auth.uid(),
  updated_at         timestamptz  not null default now(),
  updated_by         uuid,
  constraint payment_methods_code_unique unique (organization_id, code),
  constraint payment_methods_same_org unique (id, organization_id),
  -- Seules les espèces se comptent dans le tiroir ; les autres modes laissent une trace.
  constraint payment_methods_cash_no_reference check (method_type <> 'CASH' or not requires_reference)
);
comment on table public.payment_methods is 'Modes de paiement (espèces, mobile money, carte…).';

-- -----------------------------------------------------------------------------
-- Catalogue des actes (organisation) : un seul prix au MVP.
-- -----------------------------------------------------------------------------
create table public.service_catalog (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  code            varchar(30)  not null check (code ~ '^[A-Z][A-Z0-9_-]*$'),
  name            varchar(150) not null check (btrim(name) <> ''),
  category        varchar(20)  not null default 'CONSULTATION'
                    check (category in ('CONSULTATION', 'NURSING', 'PROCEDURE', 'SURGERY', 'MATERNITY',
                                        'LABORATORY', 'IMAGING', 'HOSPITALIZATION', 'OTHER')),
  unit_price      integer      not null check (unit_price between 0 and 100000000),
  tax_rate        numeric(5,2) not null default 0 check (tax_rate between 0 and 100),
  is_active       boolean      not null default true,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint service_catalog_code_unique unique (organization_id, code),
  constraint service_catalog_same_org unique (id, organization_id)
);
comment on table public.service_catalog is 'Catalogue des actes facturables et de leur prix (FCFA). Modifié par save_catalog_item.';
comment on column public.service_catalog.unit_price is 'Prix en FCFA (entier). Le prix est recopié sur la ligne de facture : le changer ne modifie pas les factures émises.';

-- -----------------------------------------------------------------------------
-- Caisses (établissement) et sessions de caisse
-- -----------------------------------------------------------------------------
create table public.cash_registers (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  code            varchar(30)  not null,
  name            varchar(100) not null,
  is_active       boolean      not null default true,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint cash_registers_code_unique unique (facility_id, code),
  constraint cash_registers_same_facility unique (id, facility_id),
  constraint cash_registers_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.cash_registers is 'Caisses (postes d''encaissement) d''un établissement.';

create table public.cash_sessions (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid         not null references public.organizations (id),
  facility_id      uuid         not null,
  cash_register_id uuid         not null,
  cashier_id       uuid         not null references public.profiles (id),
  status           varchar(20)  not null default 'OPEN' check (status in ('OPEN', 'CLOSED', 'VALIDATED')),
  opened_at        timestamptz  not null default now(),
  opening_float    integer      not null check (opening_float between 0 and 100000000),
  closed_at        timestamptz,
  closed_by        uuid         references public.profiles (id),
  expected_cash    integer,
  counted_cash     integer      check (counted_cash between 0 and 1000000000),
  cash_difference  integer      generated always as (counted_cash - expected_cash) stored,
  closing_notes    varchar(500),
  validated_at     timestamptz,
  validated_by     uuid         references public.profiles (id),
  validation_notes varchar(500),
  created_at       timestamptz  not null default now(),
  created_by       uuid         default auth.uid(),
  updated_at       timestamptz  not null default now(),
  updated_by       uuid,
  constraint cash_sessions_same_facility unique (id, facility_id),
  constraint cash_sessions_register_same_facility
    foreign key (cash_register_id, facility_id) references public.cash_registers (id, facility_id),
  constraint cash_sessions_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint cash_sessions_closed_coherent
    check ((status = 'OPEN') = (closed_at is null)
           and (status = 'OPEN') = (counted_cash is null)
           and (status = 'OPEN') = (expected_cash is null)
           and (status = 'OPEN') = (closed_by is null)),
  constraint cash_sessions_validated_coherent
    check ((status = 'VALIDATED') = (validated_at is not null)
           and (status = 'VALIDATED') = (validated_by is not null))
);
comment on table public.cash_sessions is 'Session de caisse : ouverte (fond de caisse), clôturée par le caissier (montant compté), validée par le directeur financier.';
comment on column public.cash_sessions.expected_cash is 'Espèces attendues à la clôture : fond de caisse + paiements en espèces non annulés de la session.';

-- Une seule session ouverte par caisse, et par caissier.
create unique index cash_sessions_one_open_per_register on public.cash_sessions (cash_register_id) where status = 'OPEN';
create unique index cash_sessions_one_open_per_cashier on public.cash_sessions (cashier_id) where status = 'OPEN';
create index cash_sessions_facility_idx on public.cash_sessions (facility_id, opened_at desc);

-- -----------------------------------------------------------------------------
-- Factures et lignes de facture
-- -----------------------------------------------------------------------------
create table public.invoices (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid          not null references public.organizations (id),
  facility_id     uuid          not null,
  patient_id      uuid          not null,
  encounter_id    uuid,
  cash_session_id uuid          not null,
  invoice_number  varchar(30)   not null,
  invoice_date    date          not null,
  currency_code   char(3)       not null default 'XOF' check (currency_code = 'XOF'),
  exchange_rate   numeric(12,6) not null default 1 check (exchange_rate = 1),
  subtotal        integer       not null default 0 check (subtotal >= 0),
  tax_amount      integer       not null default 0 check (tax_amount >= 0),
  total_amount    integer       not null default 0 check (total_amount >= 0),
  status          varchar(20)   not null default 'ISSUED' check (status in ('ISSUED', 'PAID', 'CANCELLED')),
  issued_by       uuid          not null references public.profiles (id),
  issued_at       timestamptz   not null default now(),
  cancelled_at    timestamptz,
  cancelled_by    uuid          references public.profiles (id),
  cancel_reason   varchar(200),
  request_id      uuid,
  created_at      timestamptz   not null default now(),
  created_by      uuid          default auth.uid(),
  updated_at      timestamptz   not null default now(),
  updated_by      uuid,
  constraint invoices_number_unique unique (organization_id, invoice_number),
  -- Identifiant de la demande envoyé par l'écran : un double clic ne facture pas deux fois.
  constraint invoices_request_unique unique (organization_id, request_id),
  constraint invoices_same_facility unique (id, facility_id),
  constraint invoices_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint invoices_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint invoices_encounter_coherent
    foreign key (encounter_id, facility_id, patient_id) references public.encounters (id, facility_id, patient_id),
  constraint invoices_session_same_facility
    foreign key (cash_session_id, facility_id) references public.cash_sessions (id, facility_id),
  constraint invoices_total_coherent check (total_amount = subtotal + tax_amount),
  constraint invoices_cancel_coherent
    check ((status = 'CANCELLED') = (cancelled_at is not null)
           and (status <> 'CANCELLED' or (cancelled_by is not null and cancel_reason is not null)))
);
comment on table public.invoices is 'Factures (FCFA). Montant payé et reste à payer : vue invoice_balances. Écriture via create_invoice_and_pay / cancel_invoice.';
comment on column public.invoices.encounter_id is 'Venue facturée (écart assumé au dictionnaire : pas encore de consultation au passage en caisse).';

create index invoices_patient_idx on public.invoices (patient_id, issued_at desc);
create index invoices_encounter_idx on public.invoices (encounter_id);
create index invoices_session_idx on public.invoices (cash_session_id);
create index invoices_facility_date_idx on public.invoices (facility_id, invoice_date desc);

create table public.invoice_items (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  invoice_id      uuid         not null,
  service_id      uuid         not null,
  line_number     smallint     not null check (line_number > 0),
  description     varchar(150) not null,
  quantity        smallint     not null check (quantity between 1 and 100),
  unit_price      integer      not null check (unit_price >= 0),
  tax_rate        numeric(5,2) not null default 0 check (tax_rate between 0 and 100),
  line_subtotal   integer      generated always as (quantity * unit_price) stored,
  tax_amount      integer      generated always as (round(quantity * unit_price * tax_rate / 100)::integer) stored,
  line_total      integer      generated always as (quantity * unit_price
                                                    + round(quantity * unit_price * tax_rate / 100)::integer) stored,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint invoice_items_line_unique unique (invoice_id, line_number),
  constraint invoice_items_invoice_same_facility
    foreign key (invoice_id, facility_id) references public.invoices (id, facility_id),
  constraint invoice_items_service_same_org
    foreign key (service_id, organization_id) references public.service_catalog (id, organization_id)
);
comment on table public.invoice_items is 'Lignes de facture : libellé, prix et taxe recopiés du catalogue au moment de la facture.';
create index invoice_items_invoice_idx on public.invoice_items (invoice_id);

-- -----------------------------------------------------------------------------
-- Paiements et affectations (un paiement n'a pas de invoice_id : correction v1.1)
-- -----------------------------------------------------------------------------
create table public.payments (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid         not null references public.organizations (id),
  facility_id       uuid         not null,
  patient_id        uuid         not null,
  cash_session_id   uuid         not null,
  payment_method_id uuid         not null,
  payment_number    varchar(30)  not null,
  amount            integer      not null check (amount > 0),
  amount_received   integer      check (amount_received >= amount),
  change_given      integer      generated always as (amount_received - amount) stored,
  reference         varchar(100),
  paid_at           timestamptz  not null default now(),
  received_by       uuid         not null references public.profiles (id),
  status            varchar(20)  not null default 'COMPLETED' check (status in ('COMPLETED', 'CANCELLED')),
  cancelled_at      timestamptz,
  cancelled_by      uuid         references public.profiles (id),
  cancel_reason     varchar(200),
  created_at        timestamptz  not null default now(),
  created_by        uuid         default auth.uid(),
  updated_at        timestamptz  not null default now(),
  updated_by        uuid,
  constraint payments_number_unique unique (organization_id, payment_number),
  constraint payments_same_facility unique (id, facility_id),
  constraint payments_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint payments_patient_same_org
    foreign key (patient_id, organization_id) references public.patients (id, organization_id),
  constraint payments_session_same_facility
    foreign key (cash_session_id, facility_id) references public.cash_sessions (id, facility_id),
  constraint payments_method_same_org
    foreign key (payment_method_id, organization_id) references public.payment_methods (id, organization_id),
  constraint payments_cancel_coherent
    check ((status = 'CANCELLED') = (cancelled_at is not null)
           and (status <> 'CANCELLED' or (cancelled_by is not null and cancel_reason is not null)))
);
comment on table public.payments is 'Encaissements (FCFA). Rattachés aux factures par payment_allocations.';
comment on column public.payments.amount_received is 'Espèces remises par le patient (monnaie rendue = change_given). Vide pour les autres modes.';
create index payments_session_idx on public.payments (cash_session_id);
-- Une référence de transaction (mobile money, carte) ne sert qu'une fois.
create unique index payments_reference_unique on public.payments (organization_id, payment_method_id, upper(reference))
  where status = 'COMPLETED' and reference is not null;
create index payments_patient_idx on public.payments (patient_id, paid_at desc);

create table public.payment_allocations (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid        not null references public.organizations (id),
  facility_id     uuid        not null,
  payment_id      uuid        not null,
  invoice_id      uuid        not null,
  amount          integer     not null check (amount > 0),
  -- Recopie l'état du paiement : le montant payé se calcule sans lire les paiements
  -- (un utilisateur qui voit les factures sans voir les paiements obtient le bon solde).
  status          varchar(20) not null default 'ACTIVE' check (status in ('ACTIVE', 'CANCELLED')),
  created_at      timestamptz not null default now(),
  created_by      uuid        default auth.uid(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid,
  constraint payment_allocations_unique unique (payment_id, invoice_id),
  constraint payment_allocations_payment_same_facility
    foreign key (payment_id, facility_id) references public.payments (id, facility_id),
  constraint payment_allocations_invoice_same_facility
    foreign key (invoice_id, facility_id) references public.invoices (id, facility_id)
);
comment on table public.payment_allocations is 'Part d''un paiement affectée à une facture (au MVP : un paiement = une facture).';
create index payment_allocations_invoice_idx on public.payment_allocations (invoice_id);

-- -----------------------------------------------------------------------------
-- Triggers communs : created_by, updated_at, audit, numéros FAC / PAY
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['payment_methods', 'service_catalog', 'cash_registers', 'cash_sessions', 'invoices',
                           'invoice_items', 'payments', 'payment_allocations'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
    execute format('create trigger set_updated_at before update on public.%I
                      for each row execute function app.set_updated_at()', t);
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(''billing'')', t);
  end loop;
end;
$$;

create trigger assign_number before insert on public.invoices
  for each row execute function app.assign_document_number('INVOICE', 'invoice_number');
create trigger assign_number before insert on public.payments
  for each row execute function app.assign_document_number('PAYMENT', 'payment_number');

-- -----------------------------------------------------------------------------
-- Lecture (RLS). Aucune écriture directe : tout passe par les RPC.
-- -----------------------------------------------------------------------------
alter table public.payment_methods     enable row level security;
alter table public.service_catalog     enable row level security;
alter table public.cash_registers      enable row level security;
alter table public.cash_sessions       enable row level security;
alter table public.invoices            enable row level security;
alter table public.invoice_items       enable row level security;
alter table public.payments            enable row level security;
alter table public.payment_allocations enable row level security;

-- Référentiels : lisibles par tout membre de l'organisation (aucune donnée patient).
create policy payment_methods_select on public.payment_methods
  for select to authenticated
  using (organization_id = (select app.current_organization_id()));
create policy service_catalog_select on public.service_catalog
  for select to authenticated
  using (organization_id = (select app.current_organization_id()));
create policy cash_registers_select on public.cash_registers
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and facility_id in (select app.current_facility_ids()));

-- Sessions : le caissier voit les siennes ; le contrôle (directeur financier) et la
-- direction voient celles de l'établissement.
create policy cash_sessions_select on public.cash_sessions
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (cashier_id = (select auth.uid())
              or app.has_permission('cash.validate_session', facility_id)
              or app.has_permission('report.view', facility_id)));

create policy invoices_select on public.invoices
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('billing.view', facility_id));
create policy invoice_items_select on public.invoice_items
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('billing.view', facility_id));
create policy payments_select on public.payments
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('payment.view', facility_id));
create policy payment_allocations_select on public.payment_allocations
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (app.has_permission('payment.view', facility_id) or app.has_permission('billing.view', facility_id)));

revoke all on public.payment_methods, public.service_catalog, public.cash_registers, public.cash_sessions,
  public.invoices, public.invoice_items, public.payments, public.payment_allocations from anon;
revoke insert, update, delete on public.payment_methods, public.service_catalog, public.cash_registers,
  public.cash_sessions, public.invoices, public.invoice_items, public.payments, public.payment_allocations
  from authenticated;
grant select on public.payment_methods, public.service_catalog, public.cash_registers, public.cash_sessions,
  public.invoices, public.invoice_items, public.payments, public.payment_allocations to authenticated;

-- Montant payé et reste à payer, calculés (jamais saisis). La vue applique la RLS de
-- l'utilisateur (security_invoker) : on ne voit que les factures qu'on a le droit de voir.
create view public.invoice_balances
with (security_invoker = true) as
select i.id as invoice_id,
       i.facility_id,
       i.status,
       i.total_amount,
       coalesce(sum(a.amount) filter (where a.status = 'ACTIVE'), 0)::integer as amount_paid,
       (i.total_amount - coalesce(sum(a.amount) filter (where a.status = 'ACTIVE'), 0))::integer as balance_due
from public.invoices i
left join public.payment_allocations a on a.invoice_id = i.id
group by i.id;
comment on view public.invoice_balances is 'Montant payé et reste à payer par facture (paiements non annulés).';
revoke all on public.invoice_balances from anon;
revoke insert, update, delete on public.invoice_balances from authenticated;
grant select on public.invoice_balances to authenticated;

-- -----------------------------------------------------------------------------
-- Aides internes
-- -----------------------------------------------------------------------------
-- Espèces attendues dans le tiroir : fond de caisse + espèces encaissées non annulées.
create or replace function app.cash_session_expected_cash(p_session_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select s.opening_float + coalesce((
    select sum(p.amount) from public.payments p
    join public.payment_methods m on m.id = p.payment_method_id
    where p.cash_session_id = s.id and p.status = 'COMPLETED' and m.method_type = 'CASH'
  ), 0)::integer
  from public.cash_sessions s where s.id = p_session_id
$$;
revoke all on function app.cash_session_expected_cash(uuid) from public;

-- Motif d'annulation : obligatoire, 200 caractères au plus.
create or replace function app.require_reason(p_reason text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  if app.clean_text(p_reason) is null then
    raise exception 'Indiquez le motif de l''annulation.' using errcode = '22023';
  end if;
  if length(btrim(p_reason)) > 200 then
    raise exception 'Le motif ne doit pas dépasser 200 caractères.' using errcode = '22023';
  end if;
  return btrim(p_reason);
end;
$$;
revoke all on function app.require_reason(text) from public;

-- -----------------------------------------------------------------------------
-- open_cash_session : le caissier ouvre sa session en déclarant le fond de caisse.
-- -----------------------------------------------------------------------------
create or replace function public.open_cash_session(p_cash_register_id uuid, p_opening_float integer)
returns public.cash_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_register public.cash_registers;
  v_session  public.cash_sessions;
begin
  select r.* into v_register from public.cash_registers r
  where r.id = p_cash_register_id and r.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Cette caisse est introuvable.' using errcode = 'P0002';
  end if;
  if v_register.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('cash.open_session', v_register.facility_id) then
    raise exception 'Vous n''avez pas le droit d''ouvrir une session de caisse.' using errcode = '42501';
  end if;
  if not v_register.is_active then
    raise exception 'Cette caisse est désactivée.' using errcode = '22023';
  end if;
  if p_opening_float is null or p_opening_float not between 0 and 100000000 then
    raise exception 'Fond de caisse invalide (0 à 100 000 000 FCFA).' using errcode = '22023';
  end if;
  -- Verrous sur le caissier puis sur la caisse : deux ouvertures simultanées ne passent pas.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('cash_session:' || auth.uid()::text, 0));
  perform 1 from public.cash_registers r where r.id = p_cash_register_id for update;
  if exists (select 1 from public.cash_sessions s where s.cashier_id = auth.uid() and s.status = 'OPEN') then
    raise exception 'Vous avez déjà une session de caisse ouverte. Clôturez-la d''abord.' using errcode = '22023';
  end if;
  if exists (select 1 from public.cash_sessions s where s.cash_register_id = p_cash_register_id and s.status = 'OPEN') then
    raise exception 'Une session est déjà ouverte sur cette caisse.' using errcode = '22023';
  end if;

  insert into public.cash_sessions (organization_id, facility_id, cash_register_id, cashier_id, opening_float)
  values (v_register.organization_id, v_register.facility_id, v_register.id, auth.uid(), p_opening_float)
  returning * into v_session;

  perform app.emit_event('cash_session.opened', 'cash_session', v_session.id, v_session.facility_id);
  return v_session;
end;
$$;
comment on function public.open_cash_session is 'Ouvre la session de caisse de l''utilisateur (cash.open_session).';

-- -----------------------------------------------------------------------------
-- close_cash_session : le caissier clôture SA session en déclarant les espèces comptées.
-- Les espèces attendues sont figées à la clôture ; l'écart est calculé.
-- -----------------------------------------------------------------------------
create or replace function public.close_cash_session(p_session_id uuid, p_counted_cash integer, p_notes text default null)
returns public.cash_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.cash_sessions;
begin
  select s.* into v_session from public.cash_sessions s
  where s.id = p_session_id and s.organization_id = app.current_organization_id()
  for update;
  if not found then
    raise exception 'Cette session de caisse est introuvable.' using errcode = 'P0002';
  end if;
  if v_session.cashier_id <> auth.uid()
     or v_session.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('cash.close_session', v_session.facility_id) then
    raise exception 'Vous ne pouvez clôturer que votre propre session de caisse.' using errcode = '42501';
  end if;
  if v_session.status <> 'OPEN' then
    raise exception 'Cette session est déjà clôturée.' using errcode = '22023';
  end if;
  if p_counted_cash is null or p_counted_cash not between 0 and 1000000000 then
    raise exception 'Indiquez le montant des espèces comptées.' using errcode = '22023';
  end if;
  if length(coalesce(p_notes, '')) > 500 then
    raise exception 'La remarque ne doit pas dépasser 500 caractères.' using errcode = '22023';
  end if;

  update public.cash_sessions
  set status = 'CLOSED', closed_at = now(), closed_by = auth.uid(), counted_cash = p_counted_cash,
      expected_cash = app.cash_session_expected_cash(p_session_id), closing_notes = app.clean_text(p_notes)
  where id = p_session_id
  returning * into v_session;

  perform app.emit_event('cash_session.closed', 'cash_session', v_session.id, v_session.facility_id);
  return v_session;
end;
$$;
comment on function public.close_cash_session is 'Clôture la session de l''utilisateur (cash.close_session) : espèces comptées, attendues, écart.';

-- -----------------------------------------------------------------------------
-- validate_cash_session : le directeur financier contrôle une clôture.
-- Commentaire obligatoire si l'écart n'est pas nul. On ne valide pas sa propre session.
-- -----------------------------------------------------------------------------
create or replace function public.validate_cash_session(p_session_id uuid, p_notes text default null)
returns public.cash_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.cash_sessions;
begin
  select s.* into v_session from public.cash_sessions s
  where s.id = p_session_id and s.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Cette session de caisse est introuvable.' using errcode = 'P0002';
  end if;
  if v_session.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('cash.validate_session', v_session.facility_id) then
    raise exception 'Vous n''avez pas le droit de valider une clôture de caisse.' using errcode = '42501';
  end if;
  if v_session.cashier_id = auth.uid() then
    raise exception 'Vous ne pouvez pas valider votre propre session de caisse.' using errcode = '42501';
  end if;
  if v_session.closed_by = auth.uid() then
    raise exception 'Vous avez clôturé cette session vous-même : un autre responsable doit la valider.'
      using errcode = '42501';
  end if;
  select s.* into v_session from public.cash_sessions s where s.id = p_session_id for update;
  if v_session.status <> 'CLOSED' then
    raise exception 'Seule une session clôturée et pas encore validée peut être validée.' using errcode = '22023';
  end if;
  if v_session.cash_difference <> 0 and app.clean_text(p_notes) is null then
    raise exception 'Il y a un écart de caisse : indiquez un commentaire.' using errcode = '22023';
  end if;
  if length(coalesce(p_notes, '')) > 500 then
    raise exception 'Le commentaire ne doit pas dépasser 500 caractères.' using errcode = '22023';
  end if;

  update public.cash_sessions
  set status = 'VALIDATED', validated_at = now(), validated_by = auth.uid(), validation_notes = app.clean_text(p_notes)
  where id = p_session_id
  returning * into v_session;

  perform app.emit_event('cash_session.validated', 'cash_session', v_session.id, v_session.facility_id);
  return v_session;
end;
$$;
comment on function public.validate_cash_session is 'Valide une clôture de caisse (cash.validate_session), commentaire obligatoire si écart.';

-- -----------------------------------------------------------------------------
-- force_close_cash_session : le directeur financier clôture la session d'un caissier
-- absent (oubli, maladie), après avoir compté le tiroir. Motif obligatoire.
-- -----------------------------------------------------------------------------
create or replace function public.force_close_cash_session(p_session_id uuid, p_counted_cash integer, p_reason text)
returns public.cash_sessions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session public.cash_sessions;
  v_reason  text;
begin
  select s.* into v_session from public.cash_sessions s
  where s.id = p_session_id and s.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Cette session de caisse est introuvable.' using errcode = 'P0002';
  end if;
  if v_session.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('cash.validate_session', v_session.facility_id) then
    raise exception 'Vous n''avez pas le droit de clôturer la session d''un caissier.' using errcode = '42501';
  end if;
  if v_session.cashier_id = auth.uid() then
    raise exception 'Clôturez votre propre session depuis l''écran de caisse.' using errcode = '42501';
  end if;
  if app.clean_text(p_reason) is null then
    raise exception 'Indiquez le motif de la clôture.' using errcode = '22023';
  end if;
  v_reason := app.require_reason(p_reason);
  if p_counted_cash is null or p_counted_cash not between 0 and 1000000000 then
    raise exception 'Indiquez le montant des espèces comptées.' using errcode = '22023';
  end if;
  select s.* into v_session from public.cash_sessions s where s.id = p_session_id for update;
  if v_session.status <> 'OPEN' then
    raise exception 'Cette session est déjà clôturée.' using errcode = '22023';
  end if;

  update public.cash_sessions
  set status = 'CLOSED', closed_at = now(), closed_by = auth.uid(), counted_cash = p_counted_cash,
      expected_cash = app.cash_session_expected_cash(p_session_id),
      closing_notes = 'Clôturée par le directeur financier : ' || v_reason
  where id = p_session_id
  returning * into v_session;

  perform app.emit_event('cash_session.closed', 'cash_session', v_session.id, v_session.facility_id,
                         jsonb_build_object('forced', true));
  return v_session;
end;
$$;
comment on function public.force_close_cash_session is 'Clôture la session d''un caissier absent (cash.validate_session), motif obligatoire.';

-- Résultat d'un encaissement (aussi renvoyé tel quel quand l'écran renvoie la même demande).
create or replace function app.invoice_payment_result(p_invoice_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'invoice_id', i.id, 'invoice_number', i.invoice_number,
    'status', i.status, 'payment_id', p.id, 'payment_number', p.payment_number,
    'total_amount', i.total_amount, 'amount_received', p.amount_received, 'change_given', p.change_given)
  from public.invoices i
  left join public.payment_allocations a on a.invoice_id = i.id
  left join public.payments p on p.id = a.payment_id
  where i.id = p_invoice_id
  limit 1
$$;
revoke all on function app.invoice_payment_result(uuid) from public;

-- -----------------------------------------------------------------------------
-- create_invoice_and_pay : en UNE opération, crée la facture (prix du catalogue),
-- encaisse le paiement complet dans la session ouverte du caissier et, si demandé,
-- termine le passage à la caisse (le patient part dans la file suivante).
-- p_items : [{"service_id": "...", "quantity": 1}, ...]
-- p_encounter_id : venue facturée ; vide = la venue en cours du patient s'il en a une.
--   Une venue terminée reste facturable (urgence vue avant de payer, acte ajouté après).
-- p_amount_received : espèces remises (espèces seulement ; la monnaie est calculée).
-- p_expected_total : total affiché au caissier ; refus 40001 si un prix a changé.
-- p_request_id : identifiant de la demande ; la renvoyer rend le même résultat (double clic).
-- Retour : identifiants et numéros de la facture et du paiement, total, monnaie.
-- -----------------------------------------------------------------------------
create or replace function public.create_invoice_and_pay(
  p_patient_id         uuid,
  p_facility_id        uuid,
  p_items              jsonb,
  p_payment_method_id  uuid,
  p_encounter_id       uuid    default null,
  p_amount_received    integer default null,
  p_reference          text    default null,
  p_complete_ticket_id uuid    default null,
  p_expected_total     integer default null,
  p_request_id         uuid    default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org          uuid := app.current_organization_id();
  v_session      public.cash_sessions;
  v_encounter_id uuid := p_encounter_id;
  v_encounter    public.encounters;
  v_method       public.payment_methods;
  v_invoice      public.invoices;
  v_payment      public.payments;
  v_item         jsonb;
  v_service      public.service_catalog;
  v_qty          integer;
  v_total        bigint := 0;
  v_line         smallint := 0;
  v_seen         uuid[] := array[]::uuid[];
  v_reference    text := app.clean_text(p_reference);
  v_used         text;
begin
  if v_org is null or p_facility_id is null
     or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.create', p_facility_id)
     or not app.has_permission('payment.create', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de facturer et d''encaisser dans cet établissement.'
      using errcode = '42501';
  end if;

  -- La session ouverte du caissier, dans cet établissement (verrouillée : une clôture
  -- simultanée attend la fin de l'encaissement, et une demande renvoyée attend la première).
  select s.* into v_session from public.cash_sessions s
  where s.cashier_id = auth.uid() and s.status = 'OPEN' and s.facility_id = p_facility_id
  for update;

  -- Même demande déjà enregistrée (double clic, réseau coupé) : même résultat, rien de plus.
  if p_request_id is not null then
    select i.* into v_invoice from public.invoices i
    where i.organization_id = v_org and i.request_id = p_request_id;
    if found then
      if v_invoice.issued_by <> auth.uid() or v_invoice.patient_id <> p_patient_id then
        raise exception 'Cette demande a déjà servi pour une autre facture.' using errcode = '22023';
      end if;
      return app.invoice_payment_result(v_invoice.id);
    end if;
  end if;

  if v_session.id is null then
    if exists (select 1 from public.cash_sessions s where s.cashier_id = auth.uid() and s.status = 'OPEN') then
      raise exception 'Votre session de caisse est ouverte dans un autre établissement.' using errcode = '22023';
    end if;
    raise exception 'Ouvrez d''abord votre session de caisse.' using errcode = '22023';
  end if;

  if not exists (select 1 from public.patients p where p.id = p_patient_id and p.organization_id = v_org) then
    raise exception 'Ce patient est introuvable.' using errcode = 'P0002';
  end if;

  -- Sans venue précisée : la venue en cours du patient dans cet établissement, s'il en a une.
  if v_encounter_id is null then
    select e.id into v_encounter_id from public.encounters e
    where e.patient_id = p_patient_id and e.facility_id = p_facility_id and e.status = 'OPEN';
  end if;
  if v_encounter_id is not null then
    -- Verrou sur la venue (même ordre que complete_ticket / cancel_encounter).
    select e.* into v_encounter from public.encounters e
    where e.id = v_encounter_id and e.organization_id = v_org
    for update;
    if not found then
      raise exception 'Cette venue est introuvable.' using errcode = 'P0002';
    end if;
    if v_encounter.patient_id <> p_patient_id or v_encounter.facility_id <> p_facility_id then
      raise exception 'Cette venue ne correspond pas à ce patient.' using errcode = '22023';
    end if;
    if v_encounter.status = 'CANCELLED' then
      raise exception 'Cette venue a été annulée : facturez sans venue ou ouvrez une nouvelle venue.'
        using errcode = '22023';
    end if;
  end if;
  -- Le ticket à terminer est celui du poste de caisse, pour cette venue, en cours de service.
  if p_complete_ticket_id is not null then
    if v_encounter_id is null or not exists (
         select 1 from public.queue_tickets t join public.queues q on q.id = t.queue_id
         where t.id = p_complete_ticket_id and t.encounter_id = v_encounter_id
           and q.serve_permission = 'payment.create') then
      raise exception 'Ce ticket ne correspond pas à cette venue.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.queue_tickets t where t.id = p_complete_ticket_id and t.status = 'IN_SERVICE') then
      raise exception 'Ce patient n''est plus en cours de prise en charge à la caisse : rappelez-le depuis la file.'
        using errcode = '22023';
    end if;
  end if;

  -- Mode de paiement
  select m.* into v_method from public.payment_methods m
  where m.id = p_payment_method_id and m.organization_id = v_org;
  if not found or not v_method.is_active then
    raise exception 'Choisissez un mode de paiement valide.' using errcode = '22023';
  end if;
  if v_method.requires_reference and v_reference is null then
    raise exception 'Saisissez la référence de la transaction (%).', v_method.name using errcode = '22023';
  end if;
  if length(coalesce(v_reference, '')) > 100 then
    raise exception 'La référence ne doit pas dépasser 100 caractères.' using errcode = '22023';
  end if;
  if v_reference is not null then
    select p.payment_number into v_used from public.payments p
    where p.organization_id = v_org and p.payment_method_id = v_method.id and p.status = 'COMPLETED'
      and upper(p.reference) = upper(v_reference);
    if found then
      raise exception 'Cette référence a déjà été utilisée (%).', v_used using errcode = '22023';
    end if;
  end if;
  if v_method.method_type <> 'CASH' and p_amount_received is not null then
    raise exception 'Le montant remis ne se saisit que pour les espèces.' using errcode = '22023';
  end if;

  -- Lignes
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Ajoutez au moins un acte à la facture.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 50 then
    raise exception 'Une facture ne peut pas dépasser 50 lignes.' using errcode = '22023';
  end if;

  insert into public.invoices (organization_id, facility_id, patient_id, encounter_id, cash_session_id,
                               invoice_date, issued_by, request_id)
  values (v_org, p_facility_id, p_patient_id, v_encounter_id, v_session.id, app.org_today(v_org), auth.uid(),
          p_request_id)
  returning * into v_invoice;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Une ligne de la facture est invalide.' using errcode = '22023';
    end if;
    begin
      v_qty := case when v_item ? 'quantity' then (v_item ->> 'quantity')::integer else 1 end;
      select c.* into v_service from public.service_catalog c
      where c.id = (v_item ->> 'service_id')::uuid and c.organization_id = v_org;
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'Une ligne de la facture est invalide.' using errcode = '22023';
    end;
    if v_service.id is null then
      raise exception 'Un acte de la facture est introuvable.' using errcode = '22023';
    end if;
    if not v_service.is_active then
      raise exception 'L''acte « % » n''est plus proposé : retirez-le de la facture.', v_service.name
        using errcode = '22023';
    end if;
    if v_service.id = any (v_seen) then
      raise exception 'L''acte « % » est en double : modifiez plutôt la quantité.', v_service.name
        using errcode = '22023';
    end if;
    if v_qty is null or v_qty not between 1 and 100 then
      raise exception 'Quantité invalide pour « % » (1 à 100).', v_service.name using errcode = '22023';
    end if;
    -- Plafond avant tout calcul en entier (pas d'erreur technique de dépassement).
    v_total := v_total + v_qty::bigint * v_service.unit_price * (100 + v_service.tax_rate) / 100;
    if v_total > 100000000 then
      raise exception 'Montant trop élevé pour une facture (100 000 000 FCFA au plus).' using errcode = '22023';
    end if;
    v_seen := v_seen || v_service.id;
    v_line := v_line + 1;
    insert into public.invoice_items (organization_id, facility_id, invoice_id, service_id, line_number,
                                      description, quantity, unit_price, tax_rate)
    values (v_org, p_facility_id, v_invoice.id, v_service.id, v_line,
            v_service.name, v_qty, v_service.unit_price, v_service.tax_rate);
    v_service := null;
  end loop;

  update public.invoices i
  set subtotal = t.subtotal, tax_amount = t.tax, total_amount = t.subtotal + t.tax
  from (select coalesce(sum(line_subtotal), 0)::integer as subtotal, coalesce(sum(tax_amount), 0)::integer as tax
        from public.invoice_items where invoice_id = v_invoice.id) t
  where i.id = v_invoice.id
  returning i.* into v_invoice;

  if v_invoice.total_amount = 0 then
    raise exception 'Le total de la facture est nul : rien à encaisser.' using errcode = '22023';
  end if;
  if p_expected_total is not null and p_expected_total <> v_invoice.total_amount then
    raise exception 'Les prix ont changé depuis l''affichage : vérifiez le nouveau total (% FCFA).',
      v_invoice.total_amount using errcode = '40001';
  end if;
  if v_method.method_type = 'CASH' and (p_amount_received is null or p_amount_received < v_invoice.total_amount) then
    raise exception 'Le montant remis doit couvrir le total (% FCFA).', v_invoice.total_amount using errcode = '22023';
  end if;
  if p_amount_received > 1000000000 then
    raise exception 'Montant remis invalide.' using errcode = '22023';
  end if;

  -- Paiement complet (au MVP, le patient paie tout avant de voir le médecin).
  insert into public.payments (organization_id, facility_id, patient_id, cash_session_id, payment_method_id,
                               amount, amount_received, reference, received_by)
  values (v_org, p_facility_id, p_patient_id, v_session.id, v_method.id,
          v_invoice.total_amount, p_amount_received, v_reference, auth.uid())
  returning * into v_payment;

  insert into public.payment_allocations (organization_id, facility_id, payment_id, invoice_id, amount)
  values (v_org, p_facility_id, v_payment.id, v_invoice.id, v_payment.amount);

  update public.invoices set status = 'PAID' where id = v_invoice.id returning * into v_invoice;

  perform app.emit_event('invoice.paid', 'invoice', v_invoice.id, p_facility_id,
                         jsonb_build_object('encounter_id', v_encounter_id, 'payment_id', v_payment.id));

  -- Fin du passage à la caisse (mêmes contrôles que le bouton « Terminer » de la file).
  if p_complete_ticket_id is not null then
    perform public.complete_ticket(p_complete_ticket_id);
  end if;

  return app.invoice_payment_result(v_invoice.id);
exception when unique_violation then
  -- Deux caisses ont saisi la même référence au même instant.
  raise exception 'Cette référence ou cette demande vient d''être utilisée par un autre encaissement.'
    using errcode = '22023';
end;
$$;
comment on function public.create_invoice_and_pay is 'Facture au prix du catalogue et encaisse le total dans la session ouverte (billing.create + payment.create) ; peut terminer le passage à la caisse.';

-- -----------------------------------------------------------------------------
-- cancel_invoice : le directeur financier annule une facture et son paiement
-- (billing.cancel + payment.cancel), motif obligatoire. Rien n'est supprimé.
-- Le paiement n'est annulable que tant que sa session de caisse est ouverte :
-- les espèces sont alors rendues et sortent des espèces attendues de la session.
-- -----------------------------------------------------------------------------
create or replace function public.cancel_invoice(p_invoice_id uuid, p_reason text)
returns public.invoices
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_invoice public.invoices;
  v_reason  text;
begin
  select i.* into v_invoice from public.invoices i
  where i.id = p_invoice_id and i.organization_id = app.current_organization_id();
  if not found then
    raise exception 'Cette facture est introuvable.' using errcode = 'P0002';
  end if;
  if v_invoice.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('billing.cancel', v_invoice.facility_id) then
    raise exception 'Vous n''avez pas le droit d''annuler une facture.' using errcode = '42501';
  end if;
  v_reason := app.require_reason(p_reason);

  -- Ordre de verrouillage : sessions, puis facture, puis paiements.
  perform 1 from public.cash_sessions s
  where s.id in (select p.cash_session_id from public.payment_allocations a
                 join public.payments p on p.id = a.payment_id where a.invoice_id = p_invoice_id)
  order by s.id
  for update;
  select i.* into v_invoice from public.invoices i where i.id = p_invoice_id for update;
  if v_invoice.status = 'CANCELLED' then
    raise exception 'Cette facture est déjà annulée.' using errcode = '22023';
  end if;

  if exists (select 1 from public.payment_allocations a join public.payments p on p.id = a.payment_id
             where a.invoice_id = p_invoice_id and p.status = 'COMPLETED') then
    if not app.has_permission('payment.cancel', v_invoice.facility_id) then
      raise exception 'Vous n''avez pas le droit d''annuler le paiement de cette facture.' using errcode = '42501';
    end if;
    -- Séparation des tâches, même si une personne cumule les rôles.
    if exists (select 1 from public.payment_allocations a join public.payments p on p.id = a.payment_id
               where a.invoice_id = p_invoice_id and p.status = 'COMPLETED' and p.received_by = auth.uid()) then
      raise exception 'Vous ne pouvez pas annuler un paiement que vous avez encaissé vous-même.' using errcode = '42501';
    end if;
    if exists (select 1 from public.payment_allocations a
               join public.payments p on p.id = a.payment_id
               join public.cash_sessions s on s.id = p.cash_session_id
               where a.invoice_id = p_invoice_id and p.status = 'COMPLETED' and s.status <> 'OPEN') then
      raise exception 'La session de caisse de ce paiement est clôturée : l''annulation n''est plus possible.'
        using errcode = '22023';
    end if;
    update public.payments p
    set status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
    where p.status = 'COMPLETED'
      and p.id in (select a.payment_id from public.payment_allocations a where a.invoice_id = p_invoice_id);
    update public.payment_allocations set status = 'CANCELLED'
    where invoice_id = p_invoice_id and status = 'ACTIVE';
  end if;

  update public.invoices
  set status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
  where id = p_invoice_id
  returning * into v_invoice;

  perform app.emit_event('invoice.cancelled', 'invoice', v_invoice.id, v_invoice.facility_id);
  return v_invoice;
end;
$$;
comment on function public.cancel_invoice is 'Annule une facture et son paiement (billing.cancel + payment.cancel), motif obligatoire, session ouverte.';

-- -----------------------------------------------------------------------------
-- save_catalog_item : ajoute (p_id vide) ou modifie un acte du catalogue
-- (billing.manage_prices). Refus si l'acte a été modifié entre-temps (40001).
-- -----------------------------------------------------------------------------
create or replace function public.save_catalog_item(
  p_id                  uuid,
  p_code                text,
  p_name                text,
  p_category            text,
  p_unit_price          integer,
  p_tax_rate            numeric     default 0,
  p_is_active           boolean     default true,
  p_expected_updated_at timestamptz default null
)
returns public.service_catalog
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.current_organization_id();
  v_item public.service_catalog;
  v_code text := upper(app.clean_text(p_code));
  v_name text := app.clean_text(p_name);
begin
  -- Le catalogue est commun à toute l'organisation : droit donné sur toute l'organisation.
  if v_org is null or not app.has_org_permission('billing.manage_prices') then
    raise exception 'Vous n''avez pas le droit de modifier le catalogue des prix.' using errcode = '42501';
  end if;
  if v_code is null or v_code !~ '^[A-Z][A-Z0-9_-]*$' or length(v_code) > 30 then
    raise exception 'Code invalide (lettres majuscules, chiffres, tiret, 30 caractères au plus).' using errcode = '22023';
  end if;
  if v_name is null or length(v_name) > 150 then
    raise exception 'Indiquez le libellé de l''acte (150 caractères au plus).' using errcode = '22023';
  end if;
  if p_category is null or p_category not in ('CONSULTATION', 'NURSING', 'PROCEDURE', 'SURGERY', 'MATERNITY',
                                              'LABORATORY', 'IMAGING', 'HOSPITALIZATION', 'OTHER') then
    raise exception 'Catégorie invalide.' using errcode = '22023';
  end if;
  if p_unit_price is null or p_unit_price not between 0 and 100000000 then
    raise exception 'Prix invalide (0 à 100 000 000 FCFA).' using errcode = '22023';
  end if;
  if p_tax_rate is null or p_tax_rate not between 0 and 100 then
    raise exception 'Taux de taxe invalide (0 à 100 %%).' using errcode = '22023';
  end if;
  if exists (select 1 from public.service_catalog c
             where c.organization_id = v_org and c.code = v_code and c.id is distinct from p_id) then
    raise exception 'Le code % est déjà utilisé.', v_code using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.service_catalog (organization_id, code, name, category, unit_price, tax_rate, is_active)
    values (v_org, v_code, v_name, p_category, p_unit_price, p_tax_rate, coalesce(p_is_active, true))
    returning * into v_item;
  else
    select c.* into v_item from public.service_catalog c
    where c.id = p_id and c.organization_id = v_org
    for update;
    if not found then
      raise exception 'Cet acte est introuvable.' using errcode = 'P0002';
    end if;
    if p_expected_updated_at is null or v_item.updated_at <> p_expected_updated_at then
      raise exception 'Cet acte a été modifié entre-temps. Rechargez-le avant de le modifier.' using errcode = '40001';
    end if;
    update public.service_catalog
    set code = v_code, name = v_name, category = p_category, unit_price = p_unit_price, tax_rate = p_tax_rate,
        is_active = coalesce(p_is_active, true)
    where id = p_id
    returning * into v_item;
  end if;

  perform app.emit_event('catalog.saved', 'service_catalog', v_item.id, null, '{}'::jsonb, v_org);
  return v_item;
exception when unique_violation then
  raise exception 'Le code % est déjà utilisé.', v_code using errcode = '22023';
end;
$$;
comment on function public.save_catalog_item is 'Ajoute ou modifie un acte du catalogue des prix (billing.manage_prices). Refus 40001 si modifié entre-temps.';

revoke all on function
  public.open_cash_session(uuid, integer),
  public.close_cash_session(uuid, integer, text),
  public.validate_cash_session(uuid, text),
  public.create_invoice_and_pay(uuid, uuid, jsonb, uuid, uuid, integer, text, uuid, integer, uuid),
  public.force_close_cash_session(uuid, integer, text),
  public.cancel_invoice(uuid, text),
  public.save_catalog_item(uuid, text, text, text, integer, numeric, boolean, timestamptz)
  from public, anon;
grant execute on function
  public.open_cash_session(uuid, integer),
  public.close_cash_session(uuid, integer, text),
  public.validate_cash_session(uuid, text),
  public.create_invoice_and_pay(uuid, uuid, jsonb, uuid, uuid, integer, text, uuid, integer, uuid),
  public.force_close_cash_session(uuid, integer, text),
  public.cancel_invoice(uuid, text),
  public.save_catalog_item(uuid, text, text, text, integer, numeric, boolean, timestamptz)
  to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- cancel_encounter (redéfinie) : refuse d'annuler une venue déjà payée.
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
  -- Une venue payée ne s'annule pas en silence : le remboursement passe d'abord par
  -- le directeur financier (annulation de la facture).
  -- Si la session de caisse est déjà clôturée, la facture ne peut plus être annulée :
  -- la venue s'annule quand même (patient reparti) et un événement le signale.
  if exists (select 1 from public.invoices i join public.cash_sessions s on s.id = i.cash_session_id
             where i.encounter_id = p_encounter_id and i.status = 'PAID' and s.status = 'OPEN') then
    raise exception 'Cette venue a été payée : faites d''abord annuler la facture par le directeur financier.'
      using errcode = '22023';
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

  perform app.emit_event('encounter.cancelled', 'encounter', v_encounter.id, v_encounter.facility_id,
                         jsonb_build_object('paid', exists (select 1 from public.invoices i
                                                            where i.encounter_id = p_encounter_id
                                                              and i.status = 'PAID')));
  return v_encounter;
end;
$$;

-- Journal d'audit : montants et identifiants de patients de la caisse visibles seulement
-- avec billing.view (en plus de audit.view).
drop policy audit_logs_select on public.audit_logs;
create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_scoped_permission('audit.view', facility_id)
         and (module not in ('patient', 'queue') or (select app.has_permission('patient.view')))
         and (module <> 'vitals' or app.has_scoped_permission('vitals.view', facility_id))
         and (module <> 'billing' or app.has_scoped_permission('billing.view', facility_id))
         and (table_name <> 'payments' or app.has_scoped_permission('payment.view', facility_id)));
