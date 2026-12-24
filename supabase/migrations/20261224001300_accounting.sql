-- =============================================================================
-- Comptabilité (1re tranche) : plan comptable, exercices et mois, écritures, balance et grand livre.
-- Note de conception : « SIGAP — Note de conception de la comptabilité ».
--   * SYSCOHADA révisé, exercice du 1er janvier au 31 décembre. Plan, exercices et journaux sont communs à
--     l'organisation ; chaque écriture porte son établissement.
--   * Les documents (factures, encaissements, dispenses, écarts de caisse, factures des fournisseurs) passent en
--     comptabilité tout seuls, APRÈS coup : rien ici ne s'exécute pendant l'encaissement, donc une erreur
--     comptable n'empêche jamais d'encaisser. L'opération attend dans « à comptabiliser », avec la raison.
--   * La caisse passe en comptabilité quand le directeur financier a validé la clôture de la session.
--   * Une écriture est équilibrée ou n'existe pas. Validée, elle ne change plus : elle s'annule en négatif.
--   * Un mois clos ne reçoit plus rien ; un document en retard s'inscrit au premier jour ouvert suivant.
--   * Le comptable saisit les écritures manuelles, le directeur financier les valide (jamais les siennes).
-- Toute écriture en base passe par les fonctions ci-dessous ; elles prennent d'abord app.lock_accounting().
-- =============================================================================

insert into public.permissions (code, module, action, description) values
  ('accounting.view',            'accounting', 'view',            'Lire la comptabilité : journaux, grand livre, balance'),
  ('accounting.record',          'accounting', 'record',          'Comptabiliser les documents et saisir des écritures'),
  ('accounting.validate',        'accounting', 'validate',        'Valider ou refuser les écritures saisies à la main'),
  ('accounting.manage_accounts', 'accounting', 'manage_accounts', 'Gérer le plan comptable et les comptes utilisés par défaut'),
  ('accounting.close',           'accounting', 'close',           'Démarrer la comptabilité, ouvrir un exercice, clôturer un mois');
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('COMPTABLE',           array['accounting.view', 'accounting.record', 'accounting.manage_accounts']),
  ('DIRECTEUR_FINANCIER', array['accounting.view', 'accounting.validate', 'accounting.close']),
  ('DIRECTEUR',           array['accounting.view']),
  ('AUDITEUR',            array['accounting.view'])
) as v (role_code, perms)
join public.roles r on r.code = v.role_code
join public.permissions p on p.code = any (v.perms);

-- -----------------------------------------------------------------------------
-- Réglages, plan comptable, comptes par usage, journaux
-- -----------------------------------------------------------------------------
create table public.accounting_settings (
  organization_id uuid        primary key references public.organizations (id),
  -- Les opérations d'avant cette date sont dans les soldes de départ, saisis à la main.
  start_date      date        not null,
  -- TPS (taxe professionnelle synthétique) ou REAL (régime du réel : IS ou IBA) ; vide tant que le directeur financier n'a pas choisi.
  tax_regime      varchar(10) check (tax_regime in ('TPS', 'REAL')),
  -- Faux : la TVA des fournisseurs fait partie du coût. Même au réel, elle ne se récupère que pour des activités taxées.
  recover_vat     boolean     not null default false,
  created_at      timestamptz not null default now(),
  created_by      uuid        default auth.uid(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid,
  constraint accounting_settings_vat check (not recover_vat or tax_regime is not distinct from 'REAL')
);
comment on table public.accounting_settings is 'Comptabilité démarrée (une ligne par organisation) : date de départ, régime fiscal, TVA récupérée ou non.';

create table public.accounting_accounts (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  account_number  varchar(10)  not null check (account_number ~ '^[1-8][0-9]{1,9}$'),
  account_name    varchar(150) not null check (btrim(account_name) <> ''),
  account_class   smallint     not null generated always as (left(account_number, 1)::smallint) stored,
  -- Faux : compte de regroupement, on n'y écrit pas.
  allows_posting  boolean      not null default true,
  -- Compte collectif : chaque ligne nomme son tiers (patient, assureur, fournisseur, membre du personnel, autre).
  auxiliary_type  varchar(10)  check (auxiliary_type in ('PATIENT', 'INSURER', 'SUPPLIER', 'STAFF', 'OTHER')),
  is_active       boolean      not null default true,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint accounting_accounts_number_unique unique (organization_id, account_number),
  constraint accounting_accounts_same_org unique (id, organization_id),
  constraint accounting_accounts_auxiliary check (auxiliary_type is null or (allows_posting and left(account_number, 1) = '4'))
);
comment on table public.accounting_accounts is 'Plan comptable de l''organisation (SYSCOHADA révisé, à compléter par la clinique).';

-- Débiteurs et créditeurs divers : bailleur, associé, administration… Les autres tiers ont déjà leur table.
create table public.accounting_third_parties (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  name            varchar(150) not null check (btrim(name) <> ''),
  is_active       boolean      not null default true,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid
);
comment on table public.accounting_third_parties is 'Débiteurs et créditeurs divers suivis un par un en comptabilité.';
create unique index accounting_third_parties_name_unique on public.accounting_third_parties (organization_id, (upper(btrim(name))));

create table public.accounting_mappings (
  id              uuid        not null default gen_random_uuid() unique,
  organization_id uuid        not null references public.organizations (id),
  code            varchar(50) not null check (code ~ '^[A-Z][A-Z0-9_]*$'),
  account_id      uuid        not null,
  created_at      timestamptz not null default now(),
  created_by      uuid        default auth.uid(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid,
  primary key (organization_id, code),
  constraint accounting_mappings_account
    foreign key (account_id, organization_id) references public.accounting_accounts (id, organization_id)
);
comment on table public.accounting_mappings is
  'Compte utilisé par les écritures automatiques pour chaque usage (PATIENTS, CASH, REVENUE_LABORATORY, PAYMENT_MTN…).';
create index accounting_mappings_account_idx on public.accounting_mappings (account_id);

create table public.accounting_journals (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  code            varchar(5)   not null check (code ~ '^[A-Z]{2,5}$'),
  name            varchar(100) not null,
  -- Ventes et achats ne viennent que des documents.
  accepts_manual  boolean      not null,
  display_order   smallint     not null,
  constraint accounting_journals_code_unique unique (organization_id, code),
  constraint accounting_journals_same_org unique (id, organization_id)
);
comment on table public.accounting_journals is 'Journaux : ventes, achats, caisse, mobile money, banque, opérations diverses, à-nouveaux.';

-- -----------------------------------------------------------------------------
-- Exercices et mois
-- -----------------------------------------------------------------------------
create table public.fiscal_years (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid        not null references public.organizations (id),
  code            varchar(4)  not null check (code ~ '^[0-9]{4}$'),
  start_date      date        not null,
  end_date        date        not null,
  status          varchar(10) not null default 'OPEN' check (status in ('OPEN', 'CLOSED')),
  created_at      timestamptz not null default now(),
  created_by      uuid        default auth.uid(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid,
  constraint fiscal_years_code_unique unique (organization_id, code),
  constraint fiscal_years_same_org unique (id, organization_id),
  -- L'exercice est l'année civile, même quand la tenue dans SIGAP démarre en cours d'année (ses mois commencent alors au départ).
  constraint fiscal_years_calendar check (start_date = make_date(code::int, 1, 1) and end_date = make_date(code::int, 12, 31))
);
comment on table public.fiscal_years is 'Exercices comptables (année civile).';

create table public.accounting_periods (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid        not null references public.organizations (id),
  fiscal_year_id  uuid        not null,
  period_number   smallint    not null check (period_number between 1 and 12),
  start_date      date        not null,
  end_date        date        not null,
  status          varchar(10) not null default 'OPEN' check (status in ('OPEN', 'CLOSED')),
  closed_at       timestamptz,
  closed_by       uuid        references public.profiles (id),
  reopened_at     timestamptz,
  reopened_by     uuid        references public.profiles (id),
  reopen_reason   varchar(300),
  created_at      timestamptz not null default now(),
  created_by      uuid        default auth.uid(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid,
  constraint accounting_periods_unique unique (organization_id, start_date),
  constraint accounting_periods_same_year unique (id, fiscal_year_id, organization_id),
  constraint accounting_periods_year
    foreign key (fiscal_year_id, organization_id) references public.fiscal_years (id, organization_id),
  constraint accounting_periods_dates check (end_date >= start_date),
  constraint accounting_periods_closed check ((status = 'CLOSED') = (num_nonnulls(closed_at, closed_by) = 2)
                                              and num_nonnulls(closed_at, closed_by) in (0, 2)),
  constraint accounting_periods_reopened check (num_nonnulls(reopened_at, reopened_by, reopen_reason) in (0, 3))
);
comment on table public.accounting_periods is 'Mois d''un exercice, ouverts ou clos, clôturés dans l''ordre.';

-- Dernier numéro de chaque journal dans l'exercice : une numérotation sans trou, qui repart à 1 chaque année.
create table public.accounting_journal_counters (
  organization_id uuid    not null references public.organizations (id),
  journal_id      uuid    not null,
  fiscal_year_id  uuid    not null,
  last_number     integer not null check (last_number > 0),
  primary key (journal_id, fiscal_year_id),
  constraint accounting_journal_counters_journal
    foreign key (journal_id, organization_id) references public.accounting_journals (id, organization_id),
  constraint accounting_journal_counters_year
    foreign key (fiscal_year_id, organization_id) references public.fiscal_years (id, organization_id)
);
comment on table public.accounting_journal_counters is 'Compteur interne des numéros d''écriture, par journal et par exercice.';

-- -----------------------------------------------------------------------------
-- Écritures
-- -----------------------------------------------------------------------------
create table public.accounting_entries (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid         not null references public.organizations (id),
  facility_id          uuid         not null,
  journal_id           uuid         not null,
  fiscal_year_id       uuid         not null,
  accounting_period_id uuid         not null,
  -- Attribué à la validation : une écriture refusée ne laisse pas de trou.
  entry_number         varchar(20),
  entry_date           date         not null,
  -- Date du document, différente de entry_date quand son mois était déjà clos.
  document_date        date         not null,
  document_reference   varchar(60)  not null check (btrim(document_reference) <> ''),
  description          varchar(200) not null check (btrim(description) <> ''),
  origin               varchar(10)  not null check (origin in ('AUTO', 'MANUAL')),
  source_type          varchar(20)  check (source_type in ('INVOICE', 'PAYMENT', 'WAIVER', 'CASH_SESSION', 'SUPPLIER_INVOICE')),
  source_id            uuid,
  source_event         varchar(10)  check (source_event in ('POST', 'CANCEL')),
  -- TO_VALIDATE attend le directeur financier ; POSTED validée et numérotée ; REFUSED, CANCELLED sans effet.
  status               varchar(15)  not null check (status in ('TO_VALIDATE', 'POSTED', 'REFUSED', 'CANCELLED')),
  reversal_of_entry_id uuid,
  reversed_by_entry_id uuid,
  recorded_by          uuid         references public.profiles (id),
  posted_at            timestamptz,
  -- Vide : passée automatiquement.
  posted_by            uuid         references public.profiles (id),
  decided_by           uuid         references public.profiles (id),
  decided_at           timestamptz,
  decision_note        varchar(300),
  submission_id        uuid,
  submission_hash      varchar(32),
  created_at           timestamptz  not null default now(),
  updated_at           timestamptz  not null default now(),
  constraint accounting_entries_number_unique unique (organization_id, entry_number),
  constraint accounting_entries_submission_unique unique (organization_id, submission_id),
  constraint accounting_entries_same_org unique (id, organization_id),
  constraint accounting_entries_facility
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint accounting_entries_journal
    foreign key (journal_id, organization_id) references public.accounting_journals (id, organization_id),
  constraint accounting_entries_period
    foreign key (accounting_period_id, fiscal_year_id, organization_id)
    references public.accounting_periods (id, fiscal_year_id, organization_id),
  constraint accounting_entries_reversal_of
    foreign key (reversal_of_entry_id, organization_id) references public.accounting_entries (id, organization_id),
  constraint accounting_entries_reversed_by
    foreign key (reversed_by_entry_id, organization_id) references public.accounting_entries (id, organization_id),
  constraint accounting_entries_source
    check ((origin = 'AUTO') = (num_nonnulls(source_type, source_id, source_event) = 3)
           and num_nonnulls(source_type, source_id, source_event) in (0, 3)),
  constraint accounting_entries_auto_posted check (origin = 'MANUAL' or status = 'POSTED'),
  constraint accounting_entries_posted
    check ((status = 'POSTED') = (entry_number is not null) and (status = 'POSTED') = (posted_at is not null)),
  constraint accounting_entries_manual check (origin = 'AUTO' or recorded_by is not null),
  constraint accounting_entries_decided check (num_nonnulls(decided_by, decided_at) in (0, 2)),
  constraint accounting_entries_manual_decided
    check (origin = 'AUTO' or (status = 'TO_VALIDATE') = (decided_by is null)),
  constraint accounting_entries_reason check (status not in ('REFUSED', 'CANCELLED') or decision_note is not null),
  -- Celui qui saisit ne valide pas ; il peut retirer sa propre saisie.
  constraint accounting_entries_two_people check (status not in ('POSTED', 'REFUSED') or decided_by <> recorded_by)
);
comment on table public.accounting_entries is 'Écritures comptables, automatiques (issues d''un document) ou manuelles. Validées, elles ne changent plus.';
-- Un document ne passe en comptabilité qu'une fois, et ne s'annule qu'une fois.
create unique index accounting_entries_source_unique on public.accounting_entries (source_type, source_id, source_event)
  where source_type is not null;
-- Une écriture n'est contre-passée qu'une fois.
create unique index accounting_entries_one_reversal on public.accounting_entries (reversal_of_entry_id)
  where reversal_of_entry_id is not null and status in ('TO_VALIDATE', 'POSTED');
create index accounting_entries_date_idx on public.accounting_entries (organization_id, entry_date, entry_number);
create index accounting_entries_period_idx on public.accounting_entries (accounting_period_id, status);
create index accounting_entries_facility_idx on public.accounting_entries (facility_id, status);

create table public.accounting_entry_lines (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid         not null,
  accounting_entry_id uuid         not null,
  line_number         smallint     not null check (line_number > 0),
  account_id          uuid         not null,
  auxiliary_type      varchar(10)  check (auxiliary_type in ('PATIENT', 'INSURER', 'SUPPLIER', 'STAFF', 'OTHER')),
  auxiliary_id        uuid,
  description         varchar(200),
  -- Francs entiers. Négatifs seulement pour annuler une écriture : une erreur se corrige par inscription en négatif
  -- (AUDCIF, article 20), sans gonfler les mouvements du compte.
  debit               bigint       not null default 0,
  credit              bigint       not null default 0,
  created_at          timestamptz  not null default now(),
  constraint accounting_entry_lines_number_unique unique (accounting_entry_id, line_number),
  constraint accounting_entry_lines_entry
    foreign key (accounting_entry_id, organization_id) references public.accounting_entries (id, organization_id),
  constraint accounting_entry_lines_account
    foreign key (account_id, organization_id) references public.accounting_accounts (id, organization_id),
  constraint accounting_entry_lines_one_side check ((debit <> 0) <> (credit <> 0)),
  constraint accounting_entry_lines_auxiliary check (num_nonnulls(auxiliary_type, auxiliary_id) in (0, 2))
);
comment on table public.accounting_entry_lines is 'Lignes d''écriture : un compte, un débit OU un crédit, et le tiers pour un compte collectif.';
create index accounting_entry_lines_account_idx on public.accounting_entry_lines (account_id);
create index accounting_entry_lines_auxiliary_idx on public.accounting_entry_lines (auxiliary_type, auxiliary_id) where auxiliary_id is not null;

-- Dernier échec de l'écriture automatique d'un document ; effacé dès qu'elle passe.
create table public.accounting_posting_errors (
  organization_id uuid         not null references public.organizations (id),
  source_type     varchar(20)  not null,
  source_id       uuid         not null,
  source_event    varchar(10)  not null,
  message         varchar(500) not null,
  attempted_at    timestamptz  not null default now(),
  primary key (source_type, source_id, source_event)
);
comment on table public.accounting_posting_errors is 'Pourquoi un document n''a pas pu passer en comptabilité (lu par accounting_to_post).';

-- Document d'avant le départ que le comptable a rattaché aux soldes de départ : il ne passe pas en comptabilité.
create table public.accounting_opening_documents (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  source_type     varchar(20)  not null check (source_type in ('INVOICE', 'SUPPLIER_INVOICE')),
  source_id       uuid         not null,
  source_event    varchar(10)  not null check (source_event in ('POST', 'CANCEL')),
  reason          varchar(300) not null,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  constraint accounting_opening_documents_unique unique (source_type, source_id, source_event),
  constraint accounting_opening_documents_facility
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.accounting_opening_documents is
  'Documents d''avant le départ, ou leur annulation, traités dans les soldes de départ : qui l''a dit et pourquoi.';
create index accounting_opening_documents_facility_idx on public.accounting_opening_documents (facility_id);

-- Un manque de caisse est une perte de la clinique, ou une dette du caissier : le directeur financier décide.
create table public.accounting_cash_shortages (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid         not null references public.organizations (id),
  facility_id        uuid         not null,
  cash_session_id    uuid         not null unique references public.cash_sessions (id),
  charged_to_cashier boolean      not null,
  reason             varchar(300) not null,
  created_at         timestamptz  not null default now(),
  created_by         uuid         default auth.uid(),
  updated_at         timestamptz  not null default now(),
  updated_by         uuid,
  constraint accounting_cash_shortages_facility
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.accounting_cash_shortages is 'Décision du directeur financier sur un manque de caisse : à la charge du caissier ou de la clinique.';
create index accounting_cash_shortages_facility_idx on public.accounting_cash_shortages (facility_id);

-- Dispenses déjà déduites de l'écriture de leur facture. Toute autre dispense accordée passe à part : on retient ce que
-- l'écriture contient, car comparer des heures en perdrait une décidée pendant un passage.
create table public.accounting_netted_waivers (
  waiver_id           uuid primary key references public.invoice_waivers (id),
  accounting_entry_id uuid not null references public.accounting_entries (id)
);
comment on table public.accounting_netted_waivers is 'Dispenses comprises dans le montant net de l''écriture de leur facture (usage interne).';
create index accounting_netted_waivers_entry_idx on public.accounting_netted_waivers (accounting_entry_id);

-- -----------------------------------------------------------------------------
-- Garde-fous
-- -----------------------------------------------------------------------------
create or replace function app.guard_accounting_entry()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_period public.accounting_periods;
  v_free   text[] := array['status', 'entry_number', 'posted_at', 'posted_by', 'decided_by', 'decided_at', 'decision_note',
                           'reversed_by_entry_id', 'updated_at'];
begin
  if tg_op in ('DELETE', 'TRUNCATE') then
    raise exception 'Une écriture ne s''efface pas : elle se contre-passe.' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' then
    if (to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free)
       or old.status in ('REFUSED', 'CANCELLED')
       -- Validée : seul le lien vers sa contre-passation s'ajoute, une fois.
       or (old.status = 'POSTED' and ((to_jsonb(new) - array['reversed_by_entry_id', 'updated_at'])
                                      <> (to_jsonb(old) - array['reversed_by_entry_id', 'updated_at'])
                                      or old.reversed_by_entry_id is not null)) then
      raise exception 'Une écriture enregistrée ne se modifie pas : contre-passez-la.' using errcode = '22023';
    end if;
  end if;
  if tg_op = 'INSERT' or (new.status = 'POSTED' and old.status <> 'POSTED') then
    select p.* into v_period from public.accounting_periods p where p.id = new.accounting_period_id for share;
    if new.entry_date not between v_period.start_date and v_period.end_date then
      raise exception 'La date de l''écriture n''est pas dans son mois.' using errcode = '22023';
    end if;
    if v_period.status <> 'OPEN' then
      raise exception 'Le mois % est clos : il ne reçoit plus d''écriture.', to_char(v_period.start_date, 'MM/YYYY') using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
create trigger guard_change before insert or update or delete on public.accounting_entries
  for each row execute function app.guard_accounting_entry();
create trigger guard_truncate before truncate on public.accounting_entries
  for each statement execute function app.guard_accounting_entry();

-- Une ligne s'écrit en même temps que son écriture, sur un compte utilisable, avec le bon tiers.
create or replace function app.guard_accounting_line()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_account  public.accounting_accounts;
  v_reversal boolean;
begin
  if tg_op <> 'INSERT' then
    raise exception 'Une ligne d''écriture ne se modifie pas et ne s''efface pas : contre-passez l''écriture.' using errcode = '22023';
  end if;
  select e.reversal_of_entry_id is not null into v_reversal from public.accounting_entries e
  where e.id = new.accounting_entry_id and e.created_at = now();
  if not found then
    raise exception 'On n''ajoute pas de ligne à une écriture déjà enregistrée.' using errcode = '22023';
  end if;
  if (new.debit < 0 or new.credit < 0) <> v_reversal then
    raise exception 'Un montant négatif ne sert qu''à annuler une écriture.' using errcode = '22023';
  end if;
  select a.* into v_account from public.accounting_accounts a where a.id = new.account_id for share;
  -- Une contre-passation reprend les comptes d'origine, même désactivés depuis.
  if not (v_account.allows_posting and v_account.is_active) and not v_reversal then
    raise exception 'Le compte % (%) ne reçoit pas d''écriture.', v_account.account_number, v_account.account_name using errcode = '22023';
  end if;
  if new.auxiliary_type is distinct from v_account.auxiliary_type then
    raise exception 'Le compte % (%) %.', v_account.account_number, v_account.account_name,
      case v_account.auxiliary_type when 'PATIENT' then 'demande un patient' when 'INSURER' then 'demande un assureur'
           when 'SUPPLIER' then 'demande un fournisseur' when 'STAFF' then 'demande un membre du personnel'
           when 'OTHER' then 'demande un débiteur ou un créditeur' else 'ne prend pas de tiers' end using errcode = '22023';
  end if;
  if new.auxiliary_id is not null and not app.accounting_auxiliary_exists(new.organization_id, new.auxiliary_type, new.auxiliary_id) then
    raise exception 'Le tiers de cette ligne est introuvable.' using errcode = '22023';
  end if;
  return new;
end;
$$;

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
    when 'STAFF' then exists (select 1 from public.profiles x where x.id = p_id and x.organization_id = p_org)
    when 'OTHER' then exists (select 1 from public.accounting_third_parties x where x.id = p_id and x.organization_id = p_org)
    else false end
$$;
create trigger guard_change before insert or update or delete on public.accounting_entry_lines
  for each row execute function app.guard_accounting_line();
create trigger guard_truncate before truncate on public.accounting_entry_lines
  for each statement execute function app.guard_accounting_line();

-- Un compte qui a des écritures garde son numéro et sa nature : ils donnent leur sens aux écritures passées.
create or replace function app.guard_accounting_account()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.organization_id, new.account_number, new.allows_posting) is distinct from (old.organization_id, old.account_number, old.allows_posting)
     or new.auxiliary_type is distinct from old.auxiliary_type then
    if exists (select 1 from public.accounting_entry_lines l where l.account_id = old.id) then
      raise exception 'Ce compte a déjà des écritures : seuls son nom et son activité changent.' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
create trigger guard_change before update on public.accounting_accounts
  for each row execute function app.guard_accounting_account();

-- Débit = crédit, vérifié à la fin de la transaction, d'où que vienne l'écriture. Security definer : à ce moment-là,
-- le contrôle ne doit pas dépendre de ce que la personne connectée a le droit de lire.
create or replace function app.check_entry_balanced()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_debit numeric;
  v_credit numeric;
  v_lines int;
begin
  select coalesce(sum(l.debit), 0), coalesce(sum(l.credit), 0), count(*) into v_debit, v_credit, v_lines
  from public.accounting_entry_lines l where l.accounting_entry_id = new.id;
  if v_lines < 2 or v_debit <> v_credit then
    raise exception 'Écriture déséquilibrée : débit % FCFA, crédit % FCFA.', app.fcfa(v_debit), app.fcfa(v_credit) using errcode = '23514';
  end if;
  return null;
end;
$$;
create constraint trigger check_balanced after insert on public.accounting_entries
  deferrable initially deferred for each row execute function app.check_entry_balanced();

do $$
declare
  t text;
begin
  foreach t in array array['accounting_opening_documents', 'accounting_cash_shortages'] loop
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit_row(''accounting'')', t);
  end loop;
  execute 'create trigger set_updated_at before update on public.accounting_cash_shortages for each row execute function app.set_updated_at()';
  foreach t in array array['accounting_settings', 'accounting_accounts', 'accounting_third_parties', 'accounting_mappings', 'fiscal_years', 'accounting_periods',
                           'accounting_opening_documents', 'accounting_cash_shortages'] loop
    execute format('create trigger set_created_by before insert on public.%I for each row execute function app.set_created_by()', t);
  end loop;
  foreach t in array array['accounting_settings', 'accounting_accounts', 'accounting_third_parties', 'accounting_mappings', 'fiscal_years', 'accounting_periods', 'accounting_entries'] loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function app.set_updated_at()', t);
    -- Les lignes ne changent jamais : elles sont leur propre trace.
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit_row(''accounting'')', t);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Lecture (RLS)
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['accounting_settings', 'accounting_accounts', 'accounting_mappings', 'accounting_journals', 'fiscal_years', 'accounting_periods',
                           'accounting_journal_counters', 'accounting_entries', 'accounting_entry_lines', 'accounting_posting_errors',
                           'accounting_opening_documents', 'accounting_cash_shortages', 'accounting_third_parties', 'accounting_netted_waivers'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    if t not in ('accounting_journal_counters', 'accounting_posting_errors', 'accounting_netted_waivers') then
      execute format('grant select on public.%I to authenticated', t);
    end if;
  end loop;
  -- Référentiels communs à l'organisation.
  foreach t in array array['accounting_settings', 'accounting_accounts', 'accounting_third_parties', 'accounting_mappings', 'accounting_journals', 'fiscal_years',
                           'accounting_periods'] loop
    execute format('create policy %I on public.%I for select to authenticated
                      using (organization_id = (select app.current_organization_id()) and (select app.has_permission(''accounting.view'')))', t || '_select', t);
  end loop;
end;
$$;
create policy accounting_entries_select on public.accounting_entries
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('accounting.view', facility_id));
create policy accounting_opening_documents_select on public.accounting_opening_documents
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('accounting.view', facility_id));
create policy accounting_cash_shortages_select on public.accounting_cash_shortages
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('accounting.view', facility_id));
create policy accounting_entry_lines_select on public.accounting_entry_lines
  for select to authenticated
  using (exists (select 1 from public.accounting_entries e where e.id = accounting_entry_lines.accounting_entry_id));
create policy audit_logs_accounting on public.audit_logs
  as restrictive for select to authenticated
  using (module <> 'accounting' or app.has_scoped_permission('accounting.view', facility_id));

-- -----------------------------------------------------------------------------
-- Aides internes
-- -----------------------------------------------------------------------------
-- Une seule opération comptable à la fois par organisation : numéros sans trou, clôture sans course.
create or replace function app.lock_accounting(p_org uuid)
returns void
language sql
set search_path = ''
as $$ select pg_advisory_xact_lock(hashtextextended('accounting:' || p_org::text, 0)) $$;

-- Usages connus : compte de secours quand rien n'est réglé, classe et tiers exigés.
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
    ('VAT_COLLECTED', null, 4, null, false), ('VAT_DEDUCTIBLE', null, 4, null, false), ('AIB', null, 4, null, false)
  ) as v (code, fallback, cls, aux, optional) where v.code = p_code
  union all
  select 'REVENUE_OTHER', 7::smallint, null, true from unnest(app.service_categories()) c where p_code = 'REVENUE_' || c and c <> 'OTHER'
  union all
  -- Un compte propre à un mode de paiement (MTN, Moov…) ; sinon celui de son type.
  select m.method_type, 5::smallint, null, true from public.payment_methods m where m.organization_id = p_org and p_code = 'PAYMENT_' || m.code
$$;

create or replace function app.mapped_account(p_org uuid, p_code text)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select m.account_id into v_id from public.accounting_mappings m where m.organization_id = p_org and m.code = p_code;
  if v_id is null then
    select m.account_id into v_id
    from app.accounting_mapping_rule(p_org, p_code) r
    join public.accounting_mappings m on m.organization_id = p_org and m.code = r.fallback;
  end if;
  if v_id is null then
    raise exception 'Aucun compte n''est choisi pour l''usage %.', p_code using errcode = '22023';
  end if;
  return v_id;
end;
$$;

-- Mois où s'inscrit une opération : le sien s'il est ouvert, sinon le premier ouvert ensuite.
create or replace function app.accounting_open_date(p_org uuid, p_date date)
returns date
language sql
stable
set search_path = ''
as $$
  select greatest(p.start_date, p_date) from public.accounting_periods p
  where p.organization_id = p_org and p.status = 'OPEN' and p.end_date >= p_date
    -- Un exercice manquant ne se saute pas : l'opération attend son ouverture.
    and exists (select 1 from public.fiscal_years y where y.organization_id = p_org and p_date <= y.end_date
                and (p_date >= y.start_date or y.start_date = (select min(z.start_date) from public.fiscal_years z where z.organization_id = p_org)))
  order by p.start_date limit 1
$$;

-- Insère l'écriture et ses lignes. p_lines = [{account_id, auxiliary_id, description, debit, credit}] ; le type de
-- tiers vient du compte. Numérotée tout de suite si p_status = POSTED.
create or replace function app.insert_entry(
  p_org uuid, p_facility_id uuid, p_journal text, p_entry_date date, p_document_date date, p_reference text, p_description text,
  p_lines jsonb, p_origin text, p_status text, p_source_type text, p_source_id uuid, p_source_event text, p_reversal_of uuid,
  p_submission_id uuid, p_submission_hash text
)
returns public.accounting_entries
language plpgsql
set search_path = ''
as $$
declare
  v_period  public.accounting_periods;
  v_journal public.accounting_journals;
  v_entry   public.accounting_entries;
begin
  select p.* into v_period from public.accounting_periods p
  where p.organization_id = p_org and p_entry_date between p.start_date and p.end_date;
  if v_period.id is null then
    raise exception 'Aucun exercice n''est ouvert au %.', to_char(p_entry_date, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  select j.* into v_journal from public.accounting_journals j where j.organization_id = p_org and j.code = p_journal;
  insert into public.accounting_entries (organization_id, facility_id, journal_id, fiscal_year_id, accounting_period_id, entry_number, entry_date,
                                         document_date, document_reference, description, origin, source_type, source_id, source_event, status,
                                         reversal_of_entry_id, recorded_by, posted_at, posted_by, submission_id, submission_hash)
  values (p_org, p_facility_id, v_journal.id, v_period.fiscal_year_id, v_period.id,
          case when p_status = 'POSTED' then app.next_entry_number(v_journal.id, v_period.fiscal_year_id) end, p_entry_date,
          p_document_date, p_reference, p_description, p_origin, p_source_type, p_source_id, p_source_event, p_status,
          p_reversal_of, auth.uid(), case when p_status = 'POSTED' then now() end, case when p_status = 'POSTED' then auth.uid() end,
          p_submission_id, p_submission_hash)
  returning * into v_entry;
  insert into public.accounting_entry_lines (organization_id, accounting_entry_id, line_number, account_id, auxiliary_type, auxiliary_id,
                                             description, debit, credit)
  select p_org, v_entry.id, row_number() over (order by l.n), a.id, case when l.value ->> 'auxiliary_id' is not null then coalesce(a.auxiliary_type, 'PATIENT') end,
         (l.value ->> 'auxiliary_id')::uuid, l.value ->> 'description',
         coalesce((l.value ->> 'debit')::bigint, 0), coalesce((l.value ->> 'credit')::bigint, 0)
  from jsonb_array_elements(p_lines) with ordinality as l (value, n)
  join public.accounting_accounts a on a.id = (l.value ->> 'account_id')::uuid and a.organization_id = p_org
  -- Les lignes automatiques à zéro (pas de part assureur, pas de TVA) disparaissent.
  where coalesce((l.value ->> 'debit')::bigint, 0) <> 0 or coalesce((l.value ->> 'credit')::bigint, 0) <> 0;
  -- Contrôlé ici aussi : un document déséquilibré échoue seul, sans annuler tout le passage au moment du commit.
  if (select count(*) < 2 or sum(l.debit) <> sum(l.credit) from public.accounting_entry_lines l where l.accounting_entry_id = v_entry.id) then
    raise exception 'Écriture déséquilibrée pour % : elle n''est pas enregistrée.', p_reference using errcode = '23514';
  end if;
  return v_entry;
end;
$$;

create or replace function app.next_entry_number(p_journal_id uuid, p_fiscal_year_id uuid)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_number integer;
begin
  insert into public.accounting_journal_counters as c (organization_id, journal_id, fiscal_year_id, last_number)
  select j.organization_id, j.id, p_fiscal_year_id, 1 from public.accounting_journals j where j.id = p_journal_id
  on conflict (journal_id, fiscal_year_id) do update set last_number = c.last_number + 1
  returning last_number into v_number;
  return (select j.code || '-' || y.code || '-' || case when v_number < 1000000 then lpad(v_number::text, 6, '0') else v_number::text end
          from public.accounting_journals j, public.fiscal_years y where j.id = p_journal_id and y.id = p_fiscal_year_id);
end;
$$;

-- Lignes d'une écriture, en négatif : même compte, même côté, montant opposé.
create or replace function app.reversed_lines(p_entry_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_agg(jsonb_build_object('account_id', l.account_id, 'auxiliary_id', l.auxiliary_id, 'description', l.description,
                                      'debit', -l.debit, 'credit', -l.credit) order by l.line_number)
  from public.accounting_entry_lines l where l.accounting_entry_id = p_entry_id
$$;

-- Dispenses accordées sur une facture : au passage de la facture, elles la réduisent ; les suivantes passent à part.
create or replace function app.invoice_waived(p_invoice_id uuid)
returns bigint
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(w.amount), 0)::bigint from public.invoice_waivers w
  where w.invoice_id = p_invoice_id and w.status = 'GRANTED'
$$;

-- Répartit une dispense entre les activités (et la TVA) selon la part du patient ; la part de l'assureur ne bouge pas.
-- Arrondi cumulé : la somme est exacte au franc.
create or replace function app.waiver_split(p_invoice_id uuid, p_amount bigint)
returns table (code text, amount bigint)
language sql
stable
set search_path = ''
as $$
  with shares as (
    select 'REVENUE_' || c.category as code, sum(coalesce(l.patient_amount::numeric * l.line_subtotal / nullif(l.line_total, 0), 0)) as share
    from public.invoice_items l join public.service_catalog c on c.id = l.service_id where l.invoice_id = p_invoice_id group by 1
    union all
    select 'VAT_COLLECTED', sum(coalesce(l.patient_amount::numeric * l.tax_amount / nullif(l.line_total, 0), 0))
    from public.invoice_items l where l.invoice_id = p_invoice_id
  ), running as (
    select s.code, s.share, sum(s.share) over (order by s.code) as upto, sum(s.share) over () as total from shares s
  )
  select r.code, (round(p_amount * r.upto / r.total) - round(p_amount * (r.upto - r.share) / r.total))::bigint from running r where r.total > 0
$$;

-- -----------------------------------------------------------------------------
-- Documents à comptabiliser
-- -----------------------------------------------------------------------------
-- Tout document prêt et pas encore passé. needs_account : le comptable choisit d'abord la charge, ou rattache le document
-- aux soldes de départ.
-- La caisse (factures, encaissements, dispenses, écart) attend la validation de sa session.
create or replace function app.accounting_sources(p_org uuid)
returns table (facility_id uuid, source_type text, source_id uuid, source_event text, operation_date date, reference text, amount bigint,
               needs_account boolean, rank int)
language sql
stable
set search_path = ''
as $$
  with s as (select x.start_date, o.timezone from public.accounting_settings x join public.organizations o on o.id = x.organization_id
             where x.organization_id = p_org),
  docs as (
    select i.facility_id, 'INVOICE' as source_type, i.id as source_id, 'POST' as source_event, i.invoice_date as operation_date,
           i.invoice_number::text as reference, i.total_amount::bigint - app.invoice_waived(i.id) as amount, false as needs_account, 1 as rank
    from s, public.invoices i join public.cash_sessions c on c.id = i.cash_session_id
    -- Une dispense est une réduction : seul le net compte. Dispensée en entier, la facture ne donne aucune écriture.
    where i.organization_id = p_org and i.status <> 'CANCELLED' and i.total_amount > app.invoice_waived(i.id) and c.status = 'VALIDATED' and i.invoice_date >= s.start_date
    union all
    select p.facility_id, 'PAYMENT', p.id, 'POST', (p.paid_at at time zone s.timezone)::date, p.payment_number::text, p.amount::bigint, false, 2
    from s, public.payments p join public.cash_sessions c on c.id = p.cash_session_id
    where p.organization_id = p_org and p.status = 'COMPLETED' and c.status = 'VALIDATED' and (p.paid_at at time zone s.timezone)::date >= s.start_date
    union all
    -- Dispense accordée après le passage de sa facture (ou sur une facture d'avant le départ) : réduction à part.
    select w.facility_id, 'WAIVER', w.id, 'POST', (w.decided_at at time zone s.timezone)::date, i.invoice_number::text, w.amount::bigint, false, 3
    from s, public.invoice_waivers w join public.invoices i on i.id = w.invoice_id join public.cash_sessions c on c.id = i.cash_session_id
    where w.organization_id = p_org and w.status = 'GRANTED' and c.status = 'VALIDATED' and (w.decided_at at time zone s.timezone)::date >= s.start_date
      and (i.invoice_date < s.start_date
           or exists (select 1 from public.accounting_entries e
                      where e.source_type = 'INVOICE' and e.source_id = i.id and e.source_event = 'POST'))
      and not exists (select 1 from public.accounting_netted_waivers n where n.waiver_id = w.id)
    union all
    select c.facility_id, 'CASH_SESSION', c.id, 'POST', (c.closed_at at time zone s.timezone)::date,
           'Clôture du ' || to_char(c.closed_at at time zone s.timezone, 'DD/MM/YYYY'), abs(c.cash_difference)::bigint,
           -- Un manque attend la décision du directeur financier.
           c.cash_difference < 0 and not exists (select 1 from public.accounting_cash_shortages x where x.cash_session_id = c.id), 4
    from s, public.cash_sessions c
    where c.organization_id = p_org and c.status = 'VALIDATED' and c.cash_difference <> 0 and (c.closed_at at time zone s.timezone)::date >= s.start_date
    union all
    -- Datée d'avant le départ mais acceptée après : elle n'est peut-être pas dans les soldes de départ, le comptable décide.
    select f.facility_id, 'SUPPLIER_INVOICE', f.id, 'POST', greatest(f.invoice_date, s.start_date), f.invoice_number::text, f.total_amount::bigint,
           f.invoice_date < s.start_date or f.deduction > 0 or o.id is null or o.kind <> 'HEALTH'
             or exists (select 1 from public.supplier_invoice_items l where l.supplier_invoice_id = f.id and l.purchase_order_item_id is null), 5
    from s, public.supplier_invoices f left join public.purchase_orders o on o.id = f.purchase_order_id
    where f.organization_id = p_org and f.status = 'APPROVED'
      and (f.invoice_date >= s.start_date or (f.approved_at at time zone s.timezone)::date >= s.start_date)
  ), cancelled as (
    -- Document annulé après son passage : écriture inverse, à la date de l'annulation.
    select e.facility_id, e.source_type::text, e.source_id, 'CANCEL', greatest(d.on_date, e.entry_date), e.document_reference::text,
           (select sum(l.debit) from public.accounting_entry_lines l where l.accounting_entry_id = e.id)::bigint, false, 6
    from s, public.accounting_entries e
    join lateral (
      select (i.cancelled_at at time zone s.timezone)::date as on_date from public.invoices i
      where e.source_type = 'INVOICE' and i.id = e.source_id and i.status = 'CANCELLED'
      union all
      select (p.cancelled_at at time zone s.timezone)::date from public.payments p
      where e.source_type = 'PAYMENT' and p.id = e.source_id and p.status = 'CANCELLED'
      union all
      select (w.cancelled_at at time zone s.timezone)::date from public.invoice_waivers w
      where e.source_type = 'WAIVER' and w.id = e.source_id and w.status = 'CANCELLED'
      union all
      select (f.ended_at at time zone s.timezone)::date from public.supplier_invoices f
      where e.source_type = 'SUPPLIER_INVOICE' and f.id = e.source_id and f.status = 'CANCELLED'
    ) d on true
    where e.organization_id = p_org and e.source_event = 'POST' and e.reversed_by_entry_id is null
  ), opening_cancelled as (
    -- Document compris dans les soldes de départ et annulé depuis : rien ne peut passer seul, le comptable corrige le solde.
    select i.facility_id, 'INVOICE', i.id, 'CANCEL', (i.cancelled_at at time zone s.timezone)::date, i.invoice_number::text, i.total_amount::bigint - w.waived, true, 6
    from s, public.invoices i
    -- Le solde de départ contient le net. L'annulation de la facture a aussi annulé ses dispenses : leur montant reste lisible.
    cross join lateral (select coalesce(sum(x.amount), 0)::bigint as waived from public.invoice_waivers x
                        where x.invoice_id = i.id and x.amount is not null and (x.decided_at at time zone s.timezone)::date < s.start_date) w
    where i.organization_id = p_org and i.status = 'CANCELLED' and i.invoice_date < s.start_date and i.total_amount > w.waived
      and (i.cancelled_at at time zone s.timezone)::date >= s.start_date
    union all
    select f.facility_id, 'SUPPLIER_INVOICE', f.id, 'CANCEL', (f.ended_at at time zone s.timezone)::date, f.invoice_number::text, f.total_amount::bigint, true, 6
    from s, public.supplier_invoices f
    where f.organization_id = p_org and f.status = 'CANCELLED' and f.invoice_date < s.start_date and f.approved_at is not null
      and (f.ended_at at time zone s.timezone)::date >= s.start_date
      and ((f.approved_at at time zone s.timezone)::date < s.start_date
           or exists (select 1 from public.accounting_opening_documents x
                      where x.source_type = 'SUPPLIER_INVOICE' and x.source_id = f.id and x.source_event = 'POST'))
  ), pending as (
    select d.* from docs d
    where not exists (select 1 from public.accounting_entries e
                      where e.source_type = d.source_type and e.source_id = d.source_id and e.source_event = 'POST')
    union all
    select * from cancelled
    union all
    select * from opening_cancelled
  )
  select p.* from pending p
  where not exists (select 1 from public.accounting_opening_documents x
                    where x.source_type = p.source_type and x.source_id = p.source_id and x.source_event = p.source_event)
$$;

-- Passe UN document. p_charges = [{account_id, amount, description}] : répartition choisie par le comptable (fournisseur).
create or replace function app.post_source(p_org uuid, p_type text, p_id uuid, p_event text, p_operation_date date, p_charges jsonb)
returns public.accounting_entries
language plpgsql
set search_path = ''
as $$
declare
  v_date     date := app.accounting_open_date(p_org, p_operation_date);
  v_vat      boolean;
  v_lines    jsonb;
  v_origin   public.accounting_entries;
  v_entry    public.accounting_entries;
  v_journal  text;
  v_code     text;
  v_treasury uuid;
  v_invoice  public.invoices;
  v_payment  public.payments;
  v_waiver   public.invoice_waivers;
  v_session  public.cash_sessions;
  v_bill     public.supplier_invoices;
  v_waived   bigint;
begin
  if v_date is null then
    raise exception 'Aucun mois n''est ouvert pour une opération du %.', to_char(p_operation_date, 'DD/MM/YYYY') using errcode = '22023';
  end if;

  if p_event = 'CANCEL' then
    select e.* into v_origin from public.accounting_entries e
    where e.source_type = p_type and e.source_id = p_id and e.source_event = 'POST' for update;
    v_entry := app.insert_entry(p_org, v_origin.facility_id, (select j.code from public.accounting_journals j where j.id = v_origin.journal_id),
      v_date, p_operation_date, v_origin.document_reference, 'Annulation : ' || left(v_origin.description, 180), app.reversed_lines(v_origin.id),
      'AUTO', 'POSTED', p_type, p_id, 'CANCEL', v_origin.id, null, null);
    update public.accounting_entries set reversed_by_entry_id = v_entry.id where id = v_origin.id;
    return v_entry;
  end if;

  case p_type
  when 'INVOICE' then
    select i.* into v_invoice from public.invoices i where i.id = p_id for share;
    if v_invoice.status = 'CANCELLED' then
      raise exception 'La facture % vient d''être annulée.', v_invoice.invoice_number using errcode = '40001';
    end if;
    v_waived := app.invoice_waived(p_id);
    select jsonb_build_array(
             jsonb_build_object('account_id', app.mapped_account(p_org, 'PATIENTS'), 'auxiliary_id', v_invoice.patient_id, 'debit', v_invoice.patient_amount - v_waived),
             case when v_invoice.insurer_amount > 0 then
               jsonb_build_object('account_id', app.mapped_account(p_org, 'INSURERS'), 'auxiliary_id', v_invoice.insurer_id, 'debit', v_invoice.insurer_amount)
             else '{}'::jsonb end)
           || jsonb_agg(jsonb_build_object('account_id', app.mapped_account(p_org, x.code), 'credit', x.amount - coalesce(w.amount, 0)) order by x.code)
      into v_lines
    from (select 'REVENUE_' || c.category as code, sum(l.line_subtotal)::bigint as amount
          from public.invoice_items l join public.service_catalog c on c.id = l.service_id where l.invoice_id = p_id group by 1
          union all
          select 'VAT_COLLECTED', v_invoice.tax_amount::bigint where v_invoice.tax_amount > 0) x
    left join app.waiver_split(p_id, v_waived) w on w.code = x.code;
    v_entry := app.insert_entry(p_org, v_invoice.facility_id, 'VE', v_date, p_operation_date, v_invoice.invoice_number,
      'Facture ' || v_invoice.invoice_number || case when v_waived > 0 then ', réduction accordée de ' || app.fcfa(v_waived) || ' FCFA' else '' end,
      v_lines, 'AUTO', 'POSTED', p_type, p_id, p_event, null, null, null);
    -- La facture est verrouillée : aucune dispense n'a pu s'ajouter depuis le calcul du net.
    insert into public.accounting_netted_waivers (waiver_id, accounting_entry_id)
    select w.id, v_entry.id from public.invoice_waivers w where w.invoice_id = p_id and w.status = 'GRANTED';
  when 'PAYMENT' then
    select p.* into v_payment from public.payments p where p.id = p_id for share;
    if v_payment.status <> 'COMPLETED' then
      raise exception 'L''encaissement % vient d''être annulé.', v_payment.payment_number using errcode = '40001';
    end if;
    select 'PAYMENT_' || m.code into v_code from public.payment_methods m where m.id = v_payment.payment_method_id;
    v_treasury := app.mapped_account(p_org, v_code);
    -- Le journal suit le compte : caisse (57), monnaie électronique (55), sinon banque.
    select case left(a.account_number, 2) when '57' then 'CA' when '55' then 'MM' else 'BQ' end into v_journal
    from public.accounting_accounts a where a.id = v_treasury;
    v_entry := app.insert_entry(p_org, v_payment.facility_id, v_journal, v_date, p_operation_date, v_payment.payment_number,
      'Encaissement ' || v_payment.payment_number, jsonb_build_array(
        jsonb_build_object('account_id', v_treasury, 'debit', v_payment.amount),
        jsonb_build_object('account_id', app.mapped_account(p_org, 'PATIENTS'), 'auxiliary_id', v_payment.patient_id, 'credit', v_payment.amount)),
      'AUTO', 'POSTED', p_type, p_id, p_event, null, null, null);
  when 'WAIVER' then
    -- La facture d'abord, comme à la caisse : pas d'interblocage avec son annulation.
    select i.* into v_invoice from public.invoices i
    where i.id = (select w.invoice_id from public.invoice_waivers w where w.id = p_id) for share;
    select w.* into v_waiver from public.invoice_waivers w where w.id = p_id for share;
    if v_waiver.status <> 'GRANTED' then
      raise exception 'Cette dispense vient d''être annulée.' using errcode = '40001';
    end if;
    select jsonb_agg(jsonb_build_object('account_id', app.mapped_account(p_org, x.code), 'debit', x.amount) order by x.code)
           || jsonb_build_array(jsonb_build_object('account_id', app.mapped_account(p_org, 'PATIENTS'), 'auxiliary_id', v_invoice.patient_id, 'credit', v_waiver.amount))
      into v_lines
    from app.waiver_split(v_invoice.id, v_waiver.amount) x;
    v_entry := app.insert_entry(p_org, v_waiver.facility_id, 'VE', v_date, p_operation_date, v_invoice.invoice_number,
      'Réduction accordée après la facture ' || v_invoice.invoice_number, v_lines, 'AUTO', 'POSTED', p_type, p_id, p_event, null, null, null);
  when 'CASH_SESSION' then
    select c.* into v_session from public.cash_sessions c where c.id = p_id;
    -- Le même compte que les encaissements en espèces.
    select 'PAYMENT_' || m.code into v_code from public.payment_methods m
    where m.organization_id = p_org and m.method_type = 'CASH' order by m.is_active desc, m.code limit 1;
    v_treasury := app.mapped_account(p_org, coalesce(v_code, 'CASH'));
    v_entry := app.insert_entry(p_org, v_session.facility_id, 'CA', v_date, p_operation_date,
      'Clôture du ' || to_char(p_operation_date, 'DD/MM/YYYY'),
      case when v_session.cash_difference < 0 then 'Manque à la clôture de caisse' else 'Excédent à la clôture de caisse' end,
      case when v_session.cash_difference < 0 then jsonb_build_array(
        case when (select x.charged_to_cashier from public.accounting_cash_shortages x where x.cash_session_id = p_id) then
          jsonb_build_object('account_id', app.mapped_account(p_org, 'CASHIER_SHORTAGE'), 'auxiliary_id', v_session.cashier_id, 'debit', -v_session.cash_difference)
        else jsonb_build_object('account_id', app.mapped_account(p_org, 'CASH_SHORTAGE'), 'debit', -v_session.cash_difference) end,
        jsonb_build_object('account_id', v_treasury, 'credit', -v_session.cash_difference))
      else jsonb_build_array(
        jsonb_build_object('account_id', v_treasury, 'debit', v_session.cash_difference),
        jsonb_build_object('account_id', app.mapped_account(p_org, 'CASH_SURPLUS'), 'credit', v_session.cash_difference)) end,
      'AUTO', 'POSTED', p_type, p_id, p_event, null, null, null);
  when 'SUPPLIER_INVOICE' then
    select f.* into v_bill from public.supplier_invoices f where f.id = p_id for share;
    if v_bill.status <> 'APPROVED' then
      raise exception 'La facture % n''a plus son bon à payer.', v_bill.invoice_number using errcode = '40001';
    end if;
    select x.recover_vat into v_vat from public.accounting_settings x where x.organization_id = p_org;
    v_lines := coalesce(p_charges, jsonb_build_array(jsonb_build_object('account_id', app.mapped_account(p_org, 'HEALTH_PURCHASES'),
                                                                        'debit', app.supplier_invoice_cost(v_bill, v_vat))));
    if app.supplier_invoice_vat(v_bill, v_vat) > 0 then
      v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', app.mapped_account(p_org, 'VAT_DEDUCTIBLE'), 'debit', app.supplier_invoice_vat(v_bill, v_vat)));
    end if;
    if v_bill.aib_amount > 0 then
      v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', app.mapped_account(p_org, 'AIB'), 'debit', v_bill.aib_amount::bigint));
    end if;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', app.mapped_account(p_org, 'SUPPLIERS'),
                                                               'auxiliary_id', v_bill.supplier_id, 'credit', v_bill.total_amount::bigint));
    v_entry := app.insert_entry(p_org, v_bill.facility_id, 'AC', v_date, v_bill.invoice_date, v_bill.invoice_number,
      left('Facture ' || v_bill.supplier_reference || ', ' || v_bill.supplier_name, 200), v_lines, 'AUTO', 'POSTED', p_type, p_id, p_event, null, null, null);
  end case;
  return v_entry;
end;
$$;

-- TVA récupérée d'une facture. Une remise ou un acompte se déduit taxes comprises : la TVA baisse dans la même proportion.
create or replace function app.supplier_invoice_vat(p_invoice public.supplier_invoices, p_recover_vat boolean)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select case when not p_recover_vat then 0
              when p_invoice.deduction = 0 then p_invoice.tax_amount
              else greatest(0, round(p_invoice.tax_amount * (p_invoice.total_amount - p_invoice.aib_amount)
                                                     / (p_invoice.total_amount - p_invoice.aib_amount + p_invoice.deduction))) end::bigint
$$;

-- Part d'une facture de fournisseur qui est une charge : tout, sauf l'AIB (avance d'impôt) et la TVA récupérée.
create or replace function app.supplier_invoice_cost(p_invoice public.supplier_invoices, p_recover_vat boolean)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select (p_invoice.total_amount - p_invoice.aib_amount)::bigint - app.supplier_invoice_vat(p_invoice, p_recover_vat)
$$;

-- Passe tout ce qui est prêt. Un document en échec n'arrête pas les autres : sa raison est gardée.
create or replace function app.run_posting(p_org uuid, p_facility_id uuid, p_limit int)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_rec    record;
  v_posted int := 0;
  v_errors int := 0;
begin
  perform app.lock_accounting(p_org);
  for v_rec in
    select s.* from app.accounting_sources(p_org) s
    left join public.accounting_posting_errors x on x.source_type = s.source_type and x.source_id = s.source_id and x.source_event = s.source_event
    where not s.needs_account and (p_facility_id is null or s.facility_id = p_facility_id)
    -- Dans l'ordre des dates ; les échecs connus après les autres, le plus ancien essai d'abord, pour que chacun ait son tour.
    order by x.attempted_at nulls first, s.operation_date, s.rank, s.reference
    limit p_limit
  loop
    begin
      perform app.post_source(p_org, v_rec.source_type, v_rec.source_id, v_rec.source_event, v_rec.operation_date, null);
      delete from public.accounting_posting_errors x
      where x.source_type = v_rec.source_type and x.source_id = v_rec.source_id and x.source_event = v_rec.source_event;
      v_posted := v_posted + 1;
    exception when others then
      insert into public.accounting_posting_errors (organization_id, source_type, source_id, source_event, message)
      values (p_org, v_rec.source_type, v_rec.source_id, v_rec.source_event, left(sqlerrm, 500))
      on conflict (source_type, source_id, source_event) do update set message = excluded.message, attempted_at = now();
      v_errors := v_errors + 1;
    end;
  end loop;
  return jsonb_build_object('posted', v_posted, 'errors', v_errors);
end;
$$;

-- Toutes les quinze minutes, sans utilisateur connecté. Le premier passage revient au comptable (post_pending_entries) :
-- tant que rien n'est écrit, une date de départ erronée se corrige encore.
create or replace function app.post_all_pending_entries()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  for v_org in select s.organization_id from public.accounting_settings s join public.organizations o on o.id = s.organization_id and o.status = 'ACTIVE'
               where exists (select 1 from public.accounting_entries e where e.organization_id = s.organization_id and e.origin = 'AUTO') loop
    begin
      perform app.run_posting(v_org, null, 500);
    exception when others then
      -- Une organisation en échec n'arrête pas les autres.
      raise warning 'Passage comptable impossible pour l''organisation % (%)', v_org, sqlstate;
    end;
  end loop;
end;
$$;
select cron.schedule('accounting-posting', '*/15 * * * *', 'select app.post_all_pending_entries()');

-- -----------------------------------------------------------------------------
-- Plan comptable de départ (SYSCOHADA révisé ; les subdivisions à cinq chiffres sont propres à la clinique)
-- -----------------------------------------------------------------------------
create or replace function app.install_accounting(p_org uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  insert into public.accounting_accounts (organization_id, account_number, account_name, allows_posting, auxiliary_type)
  select p_org, v.number, v.name, v.posting, v.aux
  from (values
    ('10', 'Capital', false, null), ('101', 'Capital social', true, null), ('103', 'Capital personnel', true, null), ('104', 'Compte de l''exploitant', true, null),
    ('11', 'Réserves', true, null),
    ('12', 'Report à nouveau', false, null), ('121', 'Report à nouveau créditeur', true, null), ('129', 'Report à nouveau débiteur', true, null),
    ('13', 'Résultat net de l''exercice', false, null), ('131', 'Résultat net : bénéfice', true, null), ('139', 'Résultat net : perte', true, null),
    ('14', 'Subventions d''investissement', true, null),
    ('15', 'Provisions réglementées et fonds assimilés', false, null),
    ('16', 'Emprunts et dettes assimilées', false, null), ('162', 'Emprunts auprès des établissements de crédit', true, null), ('168', 'Autres emprunts et dettes assimilées', true, null),
    ('17', 'Dettes de location-acquisition', false, null), ('18', 'Dettes liées à des participations et comptes de liaison des établissements', false, null),
    ('19', 'Provisions pour risques et charges', true, null),
    ('21', 'Immobilisations incorporelles', false, null), ('213', 'Logiciels et sites internet', true, null),
    ('22', 'Terrains', true, null),
    ('23', 'Bâtiments, installations techniques et agencements', false, null), ('231', 'Bâtiments', true, null), ('234', 'Aménagements, agencements et installations techniques', true, null),
    ('24', 'Matériel, mobilier et actifs biologiques', false, null), ('241', 'Matériel et outillage', false, null), ('2411', 'Matériel médical', true, null),
    ('244', 'Matériel et mobilier', false, null), ('2441', 'Matériel de bureau', true, null), ('2442', 'Matériel informatique', true, null), ('2444', 'Mobilier de bureau', true, null),
    ('245', 'Matériel de transport', true, null),
    ('25', 'Avances et acomptes versés sur immobilisations', false, null), ('26', 'Titres de participation', false, null),
    ('27', 'Autres immobilisations financières', false, null), ('275', 'Dépôts et cautionnements versés', true, null),
    ('28', 'Amortissements', false, null), ('281', 'Amortissements des immobilisations incorporelles', true, null), ('283', 'Amortissements des bâtiments et installations', true, null), ('284', 'Amortissements du matériel', true, null),
    ('29', 'Dépréciations des immobilisations', false, null),
    ('31', 'Marchandises', false, null), ('32', 'Matières premières et fournitures liées', false, null),
    ('33', 'Autres approvisionnements', false, null), ('331', 'Matières consommables', false, null), ('3311', 'Stock de médicaments et consommables médicaux', true, null), ('334', 'Stock de fournitures de bureau', true, null),
    ('34', 'Produits en cours', false, null), ('35', 'Services en cours', false, null), ('36', 'Produits finis', false, null), ('37', 'Produits intermédiaires et résiduels', false, null),
    ('38', 'Stocks en cours de route, en consignation ou en dépôt', false, null), ('39', 'Dépréciations des stocks', false, null),
    ('40', 'Fournisseurs et comptes rattachés', false, null), ('401', 'Fournisseurs, dettes en compte', false, null), ('4011', 'Fournisseurs', true, 'SUPPLIER'),
    ('408', 'Fournisseurs, factures non parvenues', true, null), ('409', 'Fournisseurs débiteurs', false, null), ('4091', 'Fournisseurs, avances et acomptes versés', true, 'SUPPLIER'),
    ('41', 'Clients et comptes rattachés', false, null), ('411', 'Clients', false, null), ('4111', 'Clients', false, null), ('41111', 'Patients', true, 'PATIENT'), ('41112', 'Assureurs', true, 'INSURER'),
    ('416', 'Créances litigieuses ou douteuses', true, null), ('419', 'Clients créditeurs', false, null), ('4191', 'Clients, avances et acomptes reçus', true, 'PATIENT'),
    ('42', 'Personnel', false, null), ('421', 'Personnel, avances et acomptes', true, 'STAFF'), ('422', 'Personnel, rémunérations dues', true, 'STAFF'),
    ('423', 'Personnel, oppositions, saisies-arrêts', true, 'STAFF'),
    ('43', 'Organismes sociaux', false, null), ('431', 'Sécurité sociale (CNSS)', true, null),
    ('44', 'État et collectivités publiques', false, null), ('441', 'État, impôt sur les bénéfices', true, null), ('442', 'État, autres impôts et taxes', true, null),
    ('443', 'État, TVA facturée', false, null), ('4432', 'TVA facturée sur prestations de services', true, null), ('444', 'État, TVA due ou crédit de TVA', true, null),
    ('445', 'État, TVA récupérable', false, null), ('4452', 'TVA récupérable sur achats', true, null),
    ('447', 'État, impôts retenus à la source', true, null), ('449', 'État, créances et dettes diverses', false, null), ('4492', 'État, avances et acomptes versés sur impôts (AIB)', true, null),
    ('45', 'Organismes internationaux', false, null),
    ('46', 'Apporteurs, associés et groupe', false, null), ('462', 'Associés, comptes courants', true, null),
    ('47', 'Débiteurs et créditeurs divers', false, null), ('471', 'Débiteurs et créditeurs divers', false, null), ('4711', 'Débiteurs divers', true, 'OTHER'), ('4712', 'Créditeurs divers', true, 'OTHER'), ('476', 'Charges constatées d''avance', true, null), ('477', 'Produits constatés d''avance', true, null),
    ('48', 'Créances et dettes hors activités ordinaires', false, null), ('481', 'Fournisseurs d''investissements', true, null), ('485', 'Créances sur cessions d''immobilisations', true, null),
    ('49', 'Dépréciations et provisions (tiers)', false, null), ('491', 'Dépréciations des comptes clients', true, null),
    ('50', 'Titres de placement', false, null),
    ('51', 'Valeurs à encaisser', false, null), ('513', 'Chèques à encaisser', true, null), ('515', 'Cartes de crédit à encaisser', true, null),
    ('52', 'Banques', false, null), ('521', 'Banques locales', false, null), ('5211', 'Banque principale', true, null),
    ('53', 'Établissements financiers et assimilés', false, null), ('54', 'Instruments de trésorerie', false, null),
    ('55', 'Instruments de monnaie électronique', false, null), ('552', 'Monnaie électronique, téléphone portable', true, null),
    ('56', 'Banques, crédits de trésorerie et d''escompte', false, null),
    ('57', 'Caisse', false, null), ('571', 'Caisse siège social', false, null), ('5711', 'Caisse en francs CFA', true, null),
    ('58', 'Régies d''avances et virements internes', false, null), ('585', 'Virements de fonds', true, null),
    ('59', 'Dépréciations et provisions pour risques à court terme', false, null),
    ('60', 'Achats et variations de stocks', false, null), ('603', 'Variations des stocks de biens achetés', false, null), ('6033', 'Variations des stocks d''autres approvisionnements', true, null),
    ('604', 'Achats stockés de matières et fournitures consommables', false, null), ('6041', 'Matières consommables', false, null), ('60411', 'Médicaments et consommables médicaux', true, null),
    ('6043', 'Produits d''entretien', true, null), ('6047', 'Fournitures de bureau', true, null),
    ('605', 'Autres achats', false, null), ('6051', 'Eau', true, null), ('6052', 'Électricité', true, null), ('6053', 'Autres énergies (carburant, gaz)', true, null), ('6056', 'Petit matériel et outillage', true, null),
    ('6057', 'Études et prestations de services', true, null), ('6058', 'Travaux, matériels et équipements', true, null),
    ('61', 'Transports', false, null), ('618', 'Autres frais de transport', true, null),
    ('62', 'Services extérieurs', false, null), ('621', 'Sous-traitance générale', true, null), ('622', 'Locations et charges locatives', true, null), ('624', 'Entretien, réparations et maintenance', true, null), ('625', 'Primes d''assurance', true, null),
    ('626', 'Études, recherches et documentation', true, null), ('627', 'Publicité, publications, relations publiques', true, null), ('628', 'Frais de télécommunications', true, null),
    ('63', 'Autres services extérieurs', false, null), ('631', 'Frais bancaires', true, null), ('632', 'Rémunérations d''intermédiaires et de conseils (honoraires)', true, null), ('633', 'Frais de formation du personnel', true, null),
    ('634', 'Redevances pour brevets, licences et logiciels', true, null), ('637', 'Rémunérations de personnel extérieur', true, null), ('638', 'Autres charges externes', true, null),
    ('64', 'Impôts et taxes', false, null), ('641', 'Impôts et taxes directs', true, null), ('645', 'Impôts et taxes indirects', true, null), ('646', 'Droits d''enregistrement et timbre', true, null), ('647', 'Pénalités et amendes fiscales', true, null),
    ('65', 'Autres charges', false, null), ('651', 'Pertes sur créances', false, null), ('6511', 'Pertes sur créances clients', false, null), ('65111', 'Créances irrécouvrables', true, null),
    ('658', 'Charges diverses', false, null), ('6588', 'Autres charges diverses', false, null), ('65881', 'Manques de caisse', true, null), ('65888', 'Charges diverses', true, null),
    ('659', 'Charges pour dépréciations à court terme', true, null),
    ('66', 'Charges de personnel', false, null), ('661', 'Rémunérations versées au personnel', true, null), ('664', 'Charges sociales', true, null), ('668', 'Autres charges sociales', true, null),
    ('67', 'Frais financiers et charges assimilées', true, null),
    ('68', 'Dotations aux amortissements', false, null), ('681', 'Dotations aux amortissements d''exploitation', true, null),
    ('69', 'Dotations aux provisions et aux dépréciations', true, null),
    ('70', 'Ventes', false, null), ('706', 'Services vendus', false, null), ('7061', 'Services vendus dans la région', false, null),
    ('70611', 'Consultations', true, null), ('70612', 'Soins infirmiers', true, null), ('70613', 'Actes médicaux', true, null), ('70614', 'Bloc opératoire', true, null), ('70615', 'Maternité', true, null),
    ('70616', 'Laboratoire', true, null), ('70617', 'Imagerie', true, null), ('70618', 'Hospitalisation', true, null), ('70619', 'Autres prestations', true, null),
    ('707', 'Produits accessoires', true, null),
    ('71', 'Subventions d''exploitation', true, null),
    ('72', 'Production immobilisée', false, null), ('73', 'Variations des stocks de biens et de services produits', false, null),
    ('75', 'Autres produits', false, null), ('758', 'Produits divers', false, null), ('7588', 'Autres produits divers', false, null), ('75881', 'Excédents de caisse', true, null), ('75888', 'Produits divers', true, null),
    ('759', 'Reprises de dépréciations à court terme', true, null),
    ('77', 'Revenus financiers et produits assimilés', true, null), ('78', 'Transferts de charges', true, null), ('79', 'Reprises de provisions et de dépréciations', true, null),
    ('81', 'Valeurs comptables des cessions d''immobilisations', true, null), ('82', 'Produits des cessions d''immobilisations', true, null), ('83', 'Charges hors activités ordinaires', true, null),
    ('84', 'Produits hors activités ordinaires', true, null), ('85', 'Dotations hors activités ordinaires', false, null), ('86', 'Reprises hors activités ordinaires', false, null),
    ('87', 'Participation des travailleurs', true, null), ('88', 'Subventions d''équilibre', false, null), ('89', 'Impôts sur le résultat', true, null)
  ) as v (number, name, posting, aux)
  on conflict (organization_id, account_number) do nothing;

  insert into public.accounting_mappings (organization_id, code, account_id)
  select p_org, v.code, a.id
  from (values
    ('PATIENTS', '41111'), ('INSURERS', '41112'), ('SUPPLIERS', '4011'), ('CASH', '5711'), ('MOBILE_MONEY', '552'), ('CARD', '515'),
    ('TRANSFER', '5211'), ('CHEQUE', '513'), ('REVENUE_CONSULTATION', '70611'), ('REVENUE_NURSING', '70612'), ('REVENUE_PROCEDURE', '70613'),
    ('REVENUE_SURGERY', '70614'), ('REVENUE_MATERNITY', '70615'), ('REVENUE_LABORATORY', '70616'), ('REVENUE_IMAGING', '70617'),
    ('REVENUE_HOSPITALIZATION', '70618'), ('REVENUE_OTHER', '70619'), ('CASH_SURPLUS', '75881'), ('CASH_SHORTAGE', '65881'), ('CASHIER_SHORTAGE', '423'),
    ('HEALTH_PURCHASES', '60411'), ('VAT_COLLECTED', '4432'), ('VAT_DEDUCTIBLE', '4452'), ('AIB', '4492')
  ) as v (code, number)
  join public.accounting_accounts a on a.organization_id = p_org and a.account_number = v.number
  on conflict (organization_id, code) do nothing;

  insert into public.accounting_journals (organization_id, code, name, accepts_manual, display_order) values
    (p_org, 'VE', 'Ventes', false, 1), (p_org, 'AC', 'Achats', false, 2), (p_org, 'CA', 'Caisse', true, 3), (p_org, 'MM', 'Mobile money', true, 4),
    (p_org, 'BQ', 'Banque', true, 5), (p_org, 'OD', 'Opérations diverses', true, 6), (p_org, 'AN', 'À-nouveaux', true, 7)
  on conflict (organization_id, code) do nothing;
end;
$$;

-- L'exercice couvre l'année ; ses mois commencent à p_start.
create or replace function app.create_fiscal_year(p_org uuid, p_start date)
returns public.fiscal_years
language plpgsql
set search_path = ''
as $$
declare
  v_year public.fiscal_years;
begin
  insert into public.fiscal_years (organization_id, code, start_date, end_date)
  values (p_org, extract(year from p_start)::text, make_date(extract(year from p_start)::int, 1, 1), make_date(extract(year from p_start)::int, 12, 31))
  returning * into v_year;
  insert into public.accounting_periods (organization_id, fiscal_year_id, period_number, start_date, end_date)
  select p_org, v_year.id, m, greatest(p_start, make_date(v_year.code::int, m, 1)), (make_date(v_year.code::int, m, 1) + interval '1 month - 1 day')::date
  from generate_series(extract(month from p_start)::int, 12) m;
  return v_year;
end;
$$;

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace
      and p.proname in ('guard_accounting_entry', 'guard_accounting_line', 'accounting_auxiliary_exists', 'check_entry_balanced', 'lock_accounting',
                        'accounting_mapping_rule', 'mapped_account', 'accounting_open_date', 'insert_entry', 'next_entry_number', 'reversed_lines',
                        'accounting_sources', 'post_source', 'supplier_invoice_cost', 'supplier_invoice_vat', 'guard_accounting_account', 'invoice_waived', 'waiver_split', 'run_posting', 'post_all_pending_entries', 'install_accounting',
                        'create_fiscal_year')
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Démarrage, exercices, clôture d'un mois
-- -----------------------------------------------------------------------------
-- Organisation de la personne connectée si elle a ce droit sur toute l'organisation ; comptabilité démarrée et verrouillée.
create or replace function app.require_accounting(p_permission text)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
begin
  if v_org is null or auth.uid() is null or not app.has_org_permission(p_permission) then
    raise exception 'Vous n''avez pas ce droit sur la comptabilité de toute l''organisation.' using errcode = '42501';
  end if;
  perform app.lock_accounting(v_org);
  if not exists (select 1 from public.accounting_settings s where s.organization_id = v_org) then
    raise exception 'La comptabilité n''est pas encore démarrée.' using errcode = '22023';
  end if;
  return v_org;
end;
$$;
revoke all on function app.require_accounting(text) from public;

create or replace function public.start_accounting(p_start_date date)
returns public.accounting_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.current_organization_id();
  v_today date;
  v_row   public.accounting_settings;
begin
  if v_org is null or auth.uid() is null or not app.has_org_permission('accounting.close') then
    raise exception 'Vous n''avez pas le droit de démarrer la comptabilité.' using errcode = '42501';
  end if;
  perform app.lock_accounting(v_org);
  -- Une date de départ erronée se corrige tant que rien n'est enregistré.
  if exists (select 1 from public.accounting_entries e where e.organization_id = v_org)
     or exists (select 1 from public.accounting_opening_documents x where x.organization_id = v_org) then
    raise exception 'La comptabilité a déjà des écritures ou des documents rattachés aux soldes de départ : sa date de départ ne change plus.' using errcode = '22023';
  end if;
  v_today := app.org_today(v_org);
  if p_start_date is null or p_start_date > v_today or p_start_date < make_date(extract(year from v_today)::int - 1, 1, 1)
     or extract(day from p_start_date) <> 1 then
    raise exception 'La comptabilité démarre le premier jour d''un mois, cette année ou l''année dernière.' using errcode = '22023';
  end if;
  perform app.install_accounting(v_org);
  delete from public.accounting_periods p where p.organization_id = v_org;
  delete from public.fiscal_years y where y.organization_id = v_org;
  delete from public.accounting_posting_errors x where x.organization_id = v_org;
  insert into public.accounting_settings (organization_id, start_date) values (v_org, p_start_date)
  on conflict (organization_id) do update set start_date = excluded.start_date
  returning * into v_row;
  perform app.create_fiscal_year(v_org, p_start_date);
  if extract(year from p_start_date) < extract(year from v_today) then
    perform app.create_fiscal_year(v_org, make_date(extract(year from v_today)::int, 1, 1));
  end if;
  perform app.emit_event('accounting.started', 'accounting_settings', v_org, null, '{}'::jsonb, v_org);
  return v_row;
end;
$$;
comment on function public.start_accounting is
  'Installe le plan comptable et ouvre le premier exercice (accounting.close, toute l''organisation). Les opérations d''avant cette date restent dans les soldes de départ. La date se corrige tant qu''il n''y a pas d''écriture.';

create or replace function public.open_fiscal_year()
returns public.fiscal_years
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.require_accounting('accounting.close');
  v_next date;
  v_year public.fiscal_years;
begin
  select max(y.end_date) + 1 into v_next from public.fiscal_years y where y.organization_id = v_org;
  if v_next > app.org_today(v_org) + 60 then
    raise exception 'L''exercice % s''ouvre au plus tôt deux mois avant son début.', extract(year from v_next) using errcode = '22023';
  end if;
  v_year := app.create_fiscal_year(v_org, v_next);
  perform app.emit_event('fiscal_year.opened', 'fiscal_year', v_year.id, null, '{}'::jsonb, v_org);
  return v_year;
end;
$$;
comment on function public.open_fiscal_year is 'Ouvre l''exercice suivant et ses douze mois (accounting.close).';

create or replace function public.close_accounting_period(p_period_id uuid)
returns public.accounting_periods
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org      uuid := app.require_accounting('accounting.close');
  v_row      public.accounting_periods;
  v_count    int;
  v_example  text;
begin
  select p.* into v_row from public.accounting_periods p where p.id = p_period_id and p.organization_id = v_org for update;
  if v_row.id is null then
    raise exception 'Ce mois est introuvable.' using errcode = 'P0002';
  end if;
  if v_row.status = 'CLOSED' then
    raise exception 'Ce mois est déjà clos.' using errcode = '22023';
  end if;
  if v_row.end_date >= app.org_today(v_org) then
    raise exception 'Un mois se clôture une fois terminé.' using errcode = '22023';
  end if;
  if exists (select 1 from public.accounting_periods p where p.organization_id = v_org and p.start_date < v_row.start_date and p.status = 'OPEN') then
    raise exception 'Clôturez d''abord les mois précédents.' using errcode = '22023';
  end if;
  select count(*) into v_count from public.cash_sessions c join public.organizations o on o.id = c.organization_id
  where c.organization_id = v_org and c.status <> 'VALIDATED' and (c.opened_at at time zone o.timezone)::date <= v_row.end_date
    -- Close avant le départ : elle appartient aux soldes de départ.
    and (c.closed_at is null or (c.closed_at at time zone o.timezone)::date
                                >= (select x.start_date from public.accounting_settings x where x.organization_id = v_org));
  if v_count > 0 then
    raise exception 'Des sessions de caisse de ce mois ne sont pas encore validées (%).', v_count using errcode = '22023';
  end if;
  perform app.run_posting(v_org, null, 1000);
  select count(*), min(s.reference) into v_count, v_example from app.accounting_sources(v_org) s where s.operation_date <= v_row.end_date;
  if v_count > 0 then
    raise exception 'Des documents de ce mois attendent encore d''être comptabilisés (%, dont %).', v_count, v_example using errcode = '22023';
  end if;
  select count(*) into v_count from public.accounting_entries e where e.accounting_period_id = p_period_id and e.status = 'TO_VALIDATE';
  if v_count > 0 then
    raise exception 'Des écritures de ce mois attendent d''être validées (%).', v_count using errcode = '22023';
  end if;
  update public.accounting_periods set status = 'CLOSED', closed_at = now(), closed_by = auth.uid() where id = p_period_id returning * into v_row;
  perform app.emit_event('accounting_period.closed', 'accounting_period', p_period_id, null, '{}'::jsonb, v_org);
  return v_row;
end;
$$;
comment on function public.close_accounting_period is
  'Clôt un mois terminé : mois précédents clos, caisses validées, documents comptabilisés, écritures validées (accounting.close).';

create or replace function public.reopen_accounting_period(p_period_id uuid, p_reason text)
returns public.accounting_periods
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.require_accounting('accounting.close');
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_row    public.accounting_periods;
begin
  select p.* into v_row from public.accounting_periods p where p.id = p_period_id and p.organization_id = v_org for update;
  if v_row.id is null then
    raise exception 'Ce mois est introuvable.' using errcode = 'P0002';
  end if;
  if v_row.status <> 'CLOSED' or exists (select 1 from public.accounting_periods p
       where p.organization_id = v_org and p.start_date > v_row.start_date and p.status = 'CLOSED') then
    raise exception 'Seul le dernier mois clos se rouvre.' using errcode = '22023';
  end if;
  if exists (select 1 from public.fiscal_years y where y.id = v_row.fiscal_year_id and y.status = 'CLOSED') then
    raise exception 'L''exercice est clos : ses mois ne se rouvrent pas.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi vous rouvrez ce mois.' using errcode = '22023';
  end if;
  update public.accounting_periods
     set status = 'OPEN', closed_at = null, closed_by = null, reopened_at = now(), reopened_by = auth.uid(), reopen_reason = v_reason
   where id = p_period_id returning * into v_row;
  perform app.emit_event('accounting_period.reopened', 'accounting_period', p_period_id, null, '{}'::jsonb, v_org);
  return v_row;
end;
$$;
comment on function public.reopen_accounting_period is 'Rouvre le dernier mois clos, avec un motif (accounting.close).';

-- -----------------------------------------------------------------------------
-- Plan comptable et réglages
-- -----------------------------------------------------------------------------
create or replace function public.save_accounting_account(
  p_id uuid, p_account_number text, p_account_name text, p_allows_posting boolean default true, p_auxiliary_type text default null,
  p_is_active boolean default true, p_expected_updated_at timestamptz default null
)
returns public.accounting_accounts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.require_accounting('accounting.manage_accounts');
  v_number text := app.clean_text(p_account_number);
  v_name   text := app.optional_text(p_account_name, 150, 'Nom du compte');
  v_row    public.accounting_accounts;
  v_other  text;
begin
  if v_number is null or v_number !~ '^[1-8][0-9]{1,9}$' then
    raise exception 'Un numéro de compte a de 2 à 10 chiffres et commence par 1 à 8.' using errcode = '22023';
  end if;
  if v_name is null then
    raise exception 'Donnez un nom au compte.' using errcode = '22023';
  end if;
  if p_auxiliary_type is not null and (p_auxiliary_type not in ('PATIENT', 'INSURER', 'SUPPLIER', 'STAFF', 'OTHER') or left(v_number, 1) <> '4' or not coalesce(p_allows_posting, true)) then
    raise exception 'Seul un compte de tiers (classe 4) qui reçoit des écritures suit des tiers.' using errcode = '22023';
  end if;
  if p_id is null then
    -- Subdivision d'un compte du plan : « 52112 » demande « 521 » ou « 5211 ».
    if not exists (select 1 from public.accounting_accounts a where a.organization_id = v_org and a.account_number <> v_number
                     and starts_with(v_number, a.account_number)) then
      raise exception 'Le compte % ne prolonge aucun compte du plan.', v_number using errcode = '22023';
    end if;
    select a.account_number into v_other from public.accounting_accounts a
    where a.organization_id = v_org and a.allows_posting and a.account_number <> v_number and starts_with(v_number, a.account_number) limit 1;
    if v_other is not null then
      raise exception 'Le compte % reçoit des écritures : il ne se subdivise pas. Faites-en d''abord un compte de regroupement, ou créez un compte à côté.', v_other
        using errcode = '22023';
    end if;
    begin
      insert into public.accounting_accounts (organization_id, account_number, account_name, allows_posting, auxiliary_type, is_active)
      values (v_org, v_number, v_name, coalesce(p_allows_posting, true), p_auxiliary_type, coalesce(p_is_active, true)) returning * into v_row;
    exception when unique_violation then
      raise exception 'Le compte % existe déjà.', v_number using errcode = '23505';
    end;
    if v_row.allows_posting and exists (select 1 from public.accounting_accounts a where a.organization_id = v_org and a.account_number <> v_number
                                          and starts_with(a.account_number, v_number)) then
      raise exception 'Le compte % a des subdivisions : il ne reçoit pas d''écriture.', v_number using errcode = '22023';
    end if;
    return v_row;
  end if;
  select a.* into v_row from public.accounting_accounts a where a.id = p_id and a.organization_id = v_org for update;
  if v_row.id is null then
    raise exception 'Ce compte est introuvable.' using errcode = 'P0002';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Ce compte a changé entre-temps. Relisez-le avant de l''enregistrer.' using errcode = '40001';
  end if;
  if v_row.account_number <> v_number then
    raise exception 'Le numéro d''un compte ne change pas : créez-en un autre.' using errcode = '22023';
  end if;
  if coalesce(p_allows_posting, true) and not v_row.allows_posting
     and exists (select 1 from public.accounting_accounts a where a.organization_id = v_org and a.account_number <> v_number
                   and starts_with(a.account_number, v_number)) then
    raise exception 'Le compte % a des subdivisions : il ne reçoit pas d''écriture.', v_number using errcode = '22023';
  end if;
  if not (coalesce(p_is_active, true) and coalesce(p_allows_posting, true)) or v_row.auxiliary_type is distinct from p_auxiliary_type then
    if exists (select 1 from public.accounting_mappings m where m.account_id = p_id) then
      raise exception 'Ce compte sert aux écritures automatiques : choisissez-en d''abord un autre pour cet usage.' using errcode = '22023';
    end if;
  end if;
  update public.accounting_accounts
     set account_name = v_name, allows_posting = coalesce(p_allows_posting, true), auxiliary_type = p_auxiliary_type, is_active = coalesce(p_is_active, true)
   where id = p_id returning * into v_row;
  return v_row;
end;
$$;
comment on function public.save_accounting_account is 'Ajoute une subdivision au plan comptable, ou renomme, désactive un compte (accounting.manage_accounts).';

create or replace function public.save_accounting_third_party(
  p_id uuid, p_name text, p_is_active boolean default true, p_expected_updated_at timestamptz default null
)
returns public.accounting_third_parties
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.require_accounting('accounting.manage_accounts');
  v_name text := app.optional_text(p_name, 150, 'Nom');
  v_row  public.accounting_third_parties;
begin
  if v_name is null then
    raise exception 'Donnez un nom à ce débiteur ou créditeur.' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.accounting_third_parties (organization_id, name, is_active) values (v_org, v_name, coalesce(p_is_active, true)) returning * into v_row;
    return v_row;
  end if;
  select x.* into v_row from public.accounting_third_parties x where x.id = p_id and x.organization_id = v_org for update;
  if v_row.id is null then
    raise exception 'Ce débiteur ou créditeur est introuvable.' using errcode = 'P0002';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette fiche a changé entre-temps. Relisez-la avant de l''enregistrer.' using errcode = '40001';
  end if;
  update public.accounting_third_parties set name = v_name, is_active = coalesce(p_is_active, true) where id = p_id returning * into v_row;
  return v_row;
exception when unique_violation then
  raise exception '« % » existe déjà.', v_name using errcode = '23505';
end;
$$;
comment on function public.save_accounting_third_party is 'Ajoute, renomme ou désactive un débiteur ou créditeur divers (accounting.manage_accounts).';

create or replace function public.set_accounting_mapping(p_code text, p_account_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.require_accounting('accounting.manage_accounts');
  v_rule    record;
  v_account public.accounting_accounts;
begin
  select r.* into v_rule from app.accounting_mapping_rule(v_org, p_code) r;
  if not found then
    raise exception 'Usage inconnu.' using errcode = '22023';
  end if;
  if p_account_id is null then
    if not v_rule.optional then
      raise exception 'Cet usage a toujours besoin d''un compte.' using errcode = '22023';
    end if;
    delete from public.accounting_mappings m where m.organization_id = v_org and m.code = p_code;
    return;
  end if;
  select a.* into v_account from public.accounting_accounts a where a.id = p_account_id and a.organization_id = v_org for share;
  if v_account.id is null or not v_account.allows_posting or not v_account.is_active
     or v_account.account_class <> v_rule.account_class or v_account.auxiliary_type is distinct from v_rule.auxiliary_type then
    raise exception 'Ce compte ne convient pas à cet usage : il faut un compte actif de la classe %.', v_rule.account_class using errcode = '22023';
  end if;
  insert into public.accounting_mappings (organization_id, code, account_id) values (v_org, p_code, p_account_id)
  on conflict (organization_id, code) do update set account_id = excluded.account_id;
end;
$$;
comment on function public.set_accounting_mapping is
  'Choisit le compte d''un usage des écritures automatiques ; sans compte, un usage facultatif revient au compte général (accounting.manage_accounts).';

create or replace function public.set_accounting_tax_regime(p_tax_regime text, p_recover_vat boolean)
returns public.accounting_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_accounting('accounting.close');
  v_row public.accounting_settings;
begin
  if p_tax_regime is null or p_tax_regime not in ('TPS', 'REAL') or p_recover_vat is null then
    raise exception 'Choisissez le régime fiscal (TPS ou réel) et dites si la TVA des fournisseurs est récupérée.' using errcode = '22023';
  end if;
  if p_tax_regime = 'TPS' and p_recover_vat then
    raise exception 'Avec la TPS, la TVA des fournisseurs ne se récupère pas : elle fait partie du coût.' using errcode = '22023';
  end if;
  update public.accounting_settings set tax_regime = p_tax_regime, recover_vat = p_recover_vat where organization_id = v_org returning * into v_row;
  return v_row;
end;
$$;
comment on function public.set_accounting_tax_regime is
  'Régime fiscal et TVA des fournisseurs, récupérée ou comprise dans le coût (accounting.close, directeur financier) ; pour les prochaines écritures.';

-- Droit sur un établissement. Un établissement suspendu ne bloque pas la clôture : ses écritures restent
-- à traiter par qui a le droit sur toute l'organisation.
create or replace function app.can_account(p_permission text, p_facility_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select auth.uid() is not null and case when p_facility_id in (select app.current_facility_ids()) then app.has_permission(p_permission, p_facility_id)
              else app.has_org_permission(p_permission) end
$$;
revoke all on function app.can_account(text, uuid) from public;

create or replace function app.emit_accounting_event(p_type text, p_entry public.accounting_entries, p_payload jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_facility uuid := case when p_entry.facility_id in (select app.current_facility_ids()) then p_entry.facility_id end;
begin
  perform app.emit_event(p_type, 'accounting_entry', p_entry.id, v_facility, p_payload, p_entry.organization_id);
end;
$$;
revoke all on function app.emit_accounting_event(text, public.accounting_entries, jsonb) from public;

-- -----------------------------------------------------------------------------
-- Comptabiliser
-- -----------------------------------------------------------------------------
create or replace function public.post_pending_entries(p_facility_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('accounting.record', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de comptabiliser.' using errcode = '42501';
  end if;
  return app.run_posting(app.current_organization_id(), p_facility_id, 500);
end;
$$;
comment on function public.post_pending_entries is
  'Passe les documents prêts (500 à la fois) sans attendre le passage automatique : {posted, errors} (accounting.record).';

-- p_lines = [{account_id, amount, description}] : la somme est la charge de la facture (accounting_to_post.cost_amount).
create or replace function public.post_supplier_invoice(p_invoice_id uuid, p_lines jsonb)
returns public.accounting_entries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.current_organization_id();
  v_invoice public.supplier_invoices;
  v_source  record;
  v_rec     record;
  v_label   text;
  v_account public.accounting_accounts;
  v_amount  bigint;
  v_sum     numeric := 0;
  v_cost    bigint;
  v_lines   jsonb := '[]'::jsonb;
  v_entry   public.accounting_entries;
begin
  select f.* into v_invoice from public.supplier_invoices f where f.id = p_invoice_id and f.organization_id = v_org;
  if v_invoice.id is null or not app.can_account('accounting.record', v_invoice.facility_id) then
    raise exception 'Cette facture est introuvable.' using errcode = 'P0002';
  end if;
  perform app.lock_accounting(v_org);
  select s.* into v_source from app.accounting_sources(v_org) s
  where s.source_type = 'SUPPLIER_INVOICE' and s.source_id = p_invoice_id and s.source_event = 'POST';
  if not found then
    raise exception 'Cette facture est déjà comptabilisée, ou elle n''a pas son bon à payer.' using errcode = '22023';
  end if;
  select app.supplier_invoice_cost(v_invoice, x.recover_vat) into v_cost from public.accounting_settings x where x.organization_id = v_org;
  -- Sans charge (un acompte couvre tout sauf l'AIB), aucun compte n'est à choisir.
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between (v_cost <> 0)::int and 50 then
    raise exception 'Choisissez au moins un compte (50 au plus).' using errcode = '22023';
  end if;
  for v_rec in select l.value as line, l.n from jsonb_array_elements(p_lines) with ordinality as l (value, n) order by l.n loop
    v_label := format('Ligne %s', v_rec.n);
    if jsonb_typeof(v_rec.line) <> 'object' then
      raise exception '% : ligne illisible.', v_label using errcode = '22023';
    end if;
    select a.* into v_account from public.accounting_accounts a
    where a.id = app.json_uuid(v_rec.line, 'account_id', v_label || ' : compte') and a.organization_id = v_org;
    -- Charge (sauf variations de stocks et dotations), immobilisation, acompte, charge d'avance ; report à nouveau
    -- seulement pour une dépense d'avant le départ de la comptabilité.
    if v_account.id is null or not (v_account.account_number ~ '^(6|2|83|4091|476)' and v_account.account_number !~ '^(603|68|69|28|29)'
         or v_account.account_number ~ '^12' and v_invoice.invoice_date < (select x.start_date from public.accounting_settings x where x.organization_id = v_org)) then
      raise exception '% : choisissez un compte de charge, d''immobilisation, d''acompte versé (4091) ou de charge constatée d''avance (476).', v_label using errcode = '22023';
    end if;
    v_amount := app.jsonb_int(v_rec.line -> 'amount');
    if v_amount is null or v_amount < 1 then
      raise exception '% (%) : indiquez un montant en FCFA entiers.', v_label, v_account.account_number using errcode = '22023';
    end if;
    v_sum := v_sum + v_amount;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', v_account.id, case when v_cost < 0 then 'credit' else 'debit' end, v_amount,
      'auxiliary_id', case when v_account.auxiliary_type = 'SUPPLIER' then v_invoice.supplier_id end,
      'description', app.json_text(v_rec.line, 'description', 200, v_label || ' : libellé')));
  end loop;
  -- Déduction plus forte que la facture : la différence vient en moins des charges, au crédit.
  if v_sum <> abs(v_cost) then
    raise exception 'Les lignes font % FCFA, la charge de la facture est % FCFA.', app.fcfa(v_sum), app.fcfa(v_cost) using errcode = '22023';
  end if;
  v_entry := app.post_source(v_org, 'SUPPLIER_INVOICE', p_invoice_id, 'POST', v_source.operation_date, v_lines);
  delete from public.accounting_posting_errors x where x.source_type = 'SUPPLIER_INVOICE' and x.source_id = p_invoice_id and x.source_event = 'POST';
  return v_entry;
end;
$$;
comment on function public.post_supplier_invoice is
  'Comptabilise une facture de fournisseur sur les comptes choisis par le comptable (accounting.record).';

create or replace function public.decide_cash_shortage(p_cash_session_id uuid, p_charged_to_cashier boolean, p_reason text)
returns public.accounting_cash_shortages
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.current_organization_id();
  v_reason  text := app.optional_text(p_reason, 300, 'Motif');
  v_session public.cash_sessions;
  v_row     public.accounting_cash_shortages;
begin
  select c.* into v_session from public.cash_sessions c where c.id = p_cash_session_id and c.organization_id = v_org;
  if v_session.id is null or not app.can_account('accounting.view', v_session.facility_id) then
    raise exception 'Cette session de caisse est introuvable.' using errcode = 'P0002';
  end if;
  if not app.can_account('accounting.validate', v_session.facility_id) or v_session.cashier_id = auth.uid() then
    raise exception 'Le directeur financier décide qui supporte un manque, jamais le caissier concerné.' using errcode = '42501';
  end if;
  perform app.lock_accounting(v_org);
  if v_session.status <> 'VALIDATED' or v_session.cash_difference >= 0 then
    raise exception 'Seul le manque d''une session validée se décide.' using errcode = '22023';
  end if;
  if exists (select 1 from public.accounting_entries e where e.source_type = 'CASH_SESSION' and e.source_id = p_cash_session_id) then
    raise exception 'Ce manque est déjà en comptabilité : corrigez-le par une écriture d''opérations diverses (OD).' using errcode = '22023';
  end if;
  if not exists (select 1 from app.accounting_sources(v_org) s where s.source_type = 'CASH_SESSION' and s.source_id = p_cash_session_id) then
    raise exception 'Cette session date d''avant le départ de la comptabilité : son manque est dans les soldes de départ.' using errcode = '22023';
  end if;
  if p_charged_to_cashier is null or v_reason is null then
    raise exception 'Dites qui supporte ce manque, et pourquoi.' using errcode = '22023';
  end if;
  insert into public.accounting_cash_shortages (organization_id, facility_id, cash_session_id, charged_to_cashier, reason)
  values (v_org, v_session.facility_id, p_cash_session_id, p_charged_to_cashier, v_reason)
  on conflict (cash_session_id) do update set charged_to_cashier = excluded.charged_to_cashier, reason = excluded.reason
  returning * into v_row;
  return v_row;
end;
$$;
comment on function public.decide_cash_shortage is
  'Met un manque de caisse à la charge du caissier ou de la clinique (accounting.validate) ; se change tant qu''il n''est pas comptabilisé.';

create or replace function public.settle_opening_document(p_source_type text, p_source_id uuid, p_source_event text, p_reason text)
returns public.accounting_opening_documents
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.current_organization_id();
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_source record;
  v_row    public.accounting_opening_documents;
begin
  perform app.lock_accounting(v_org);
  select s.* into v_source from app.accounting_sources(v_org) s
  where s.source_type = p_source_type and s.source_id = p_source_id and s.source_event = p_source_event;
  if not found or not app.can_account('accounting.view', v_source.facility_id) then
    raise exception 'Ce document est introuvable parmi ceux à comptabiliser.' using errcode = 'P0002';
  end if;
  -- Ce document échappera à la comptabilité : c'est une décision du directeur financier, jamais de celui qui l'a saisi.
  if not app.can_account('accounting.validate', v_source.facility_id)
     or exists (select 1 from public.supplier_invoices f where f.id = p_source_id and f.recorded_by = auth.uid()) then
    raise exception 'Seul le directeur financier dit qu''un document est déjà dans les soldes de départ, et jamais pour une facture qu''il a saisie.' using errcode = '42501';
  end if;
  if not v_source.needs_account
     or (p_source_event = 'POST' and not exists (select 1 from public.supplier_invoices f join public.accounting_settings x on x.organization_id = f.organization_id
                                                 where f.id = p_source_id and f.invoice_date < x.start_date)) then
    raise exception 'Seul un document d''avant le départ de la comptabilité peut être dans les soldes de départ.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez comment ce document est traité (soldes de départ, écriture passée).' using errcode = '22023';
  end if;
  insert into public.accounting_opening_documents (organization_id, facility_id, source_type, source_id, source_event, reason)
  values (v_org, v_source.facility_id, p_source_type, p_source_id, p_source_event, v_reason) returning * into v_row;
  perform app.emit_event('accounting_document.settled', 'accounting_opening_document', v_row.id,
    case when v_row.facility_id in (select app.current_facility_ids()) then v_row.facility_id end, '{}'::jsonb, v_org);
  return v_row;
end;
$$;
comment on function public.settle_opening_document is
  'Retire de la liste un document d''avant le départ déjà compris dans les soldes de départ, ou son annulation une fois le solde corrigé (accounting.validate).';

create or replace function public.unsettle_opening_document(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
  v_row public.accounting_opening_documents;
begin
  perform app.lock_accounting(v_org);
  select x.* into v_row from public.accounting_opening_documents x where x.id = p_id and x.organization_id = v_org for update;
  if v_row.id is null or not app.can_account('accounting.view', v_row.facility_id) then
    raise exception 'Ce document est introuvable.' using errcode = 'P0002';
  end if;
  if not app.can_account('accounting.validate', v_row.facility_id) then
    raise exception 'Vous n''avez pas ce droit sur ce document.' using errcode = '42501';
  end if;
  -- Une facture annulée depuis n'a plus rien à comptabiliser : c'est ce rattachement qui rappelle de corriger le solde.
  if v_row.source_event = 'POST' and exists (select 1 from public.supplier_invoices f where f.id = v_row.source_id and f.status = 'CANCELLED') then
    raise exception 'Cette facture est annulée depuis : elle ne se remet pas dans la liste.' using errcode = '22023';
  end if;
  -- L'effacement et son auteur restent dans le journal d'audit.
  delete from public.accounting_opening_documents x where x.id = p_id;
  perform app.emit_event('accounting_document.unsettled', 'accounting_opening_document', p_id,
    case when v_row.facility_id in (select app.current_facility_ids()) then v_row.facility_id end, '{}'::jsonb, v_org);
end;
$$;
comment on function public.unsettle_opening_document is 'Remet dans la liste un document rattaché par erreur aux soldes de départ (accounting.validate).';

-- -----------------------------------------------------------------------------
-- Écritures manuelles
-- -----------------------------------------------------------------------------
-- p_lines = [{account_id, auxiliary_id, description, debit, credit}]
create or replace function public.record_manual_entry(
  p_facility_id uuid, p_journal_code text, p_document_date date, p_reference text, p_description text, p_lines jsonb, p_submission_id uuid default null
)
returns public.accounting_entries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org         uuid := app.current_organization_id();
  v_reference   text := app.optional_text(p_reference, 60, 'Numéro de pièce');
  v_description text := app.optional_text(p_description, 200, 'Libellé');
  v_hash        text;
  v_date        date;
  v_rec         record;
  v_label       text;
  v_account_id  uuid;
  v_debit       bigint;
  v_credit      bigint;
  v_debits      numeric := 0;
  v_credits     numeric := 0;
  v_lines       jsonb := '[]'::jsonb;
  v_entry       public.accounting_entries;
begin
  if not exists (select 1 from public.facilities f where f.id = p_facility_id and f.organization_id = v_org)
     or not app.can_account('accounting.record', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de saisir une écriture.' using errcode = '42501';
  end if;
  perform app.lock_accounting(v_org);
  if p_submission_id is not null then
    v_hash := md5(jsonb_build_array(p_facility_id, p_journal_code, p_document_date, p_reference, p_description, p_lines)::text);
    select e.* into v_entry from public.accounting_entries e where e.organization_id = v_org and e.submission_id = p_submission_id;
    if v_entry.id is not null then
      if v_entry.recorded_by <> auth.uid() or v_entry.submission_hash is distinct from v_hash then
        raise exception 'Cette saisie est déjà enregistrée. Pour la corriger, retirez-la puis saisissez-la de nouveau.' using errcode = '22023';
      end if;
      return v_entry;
    end if;
  end if;
  if not exists (select 1 from public.accounting_settings s where s.organization_id = v_org) then
    raise exception 'La comptabilité n''est pas encore démarrée.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.accounting_journals j where j.organization_id = v_org and j.code = p_journal_code and j.accepts_manual) then
    raise exception 'Choisissez un journal ouvert à la saisie. Les ventes et les achats viennent des factures.' using errcode = '22023';
  end if;
  if p_document_date is null or p_document_date > app.org_today(v_org) or p_document_date < app.org_today(v_org) - 730 then
    raise exception 'Indiquez la date de la pièce : au plus tard aujourd''hui, au plus tôt il y a deux ans.' using errcode = '22023';
  end if;
  if p_document_date < (select s.start_date from public.accounting_settings s where s.organization_id = v_org) then
    raise exception 'Cette pièce date d''avant le départ de la comptabilité : elle fait partie des soldes de départ. Si elle n''y est pas, datez-la du premier jour et écrivez sa vraie date dans le libellé.' using errcode = '22023';
  end if;
  -- Trois dates : celle de la pièce, celle de la saisie (created_at, automatique et figée), et celle de la comptabilité,
  -- qui est la date de la pièce ou, si son mois est clos, le premier jour ouvert ensuite.
  v_date := app.accounting_open_date(v_org, p_document_date);
  if v_date is null then
    raise exception 'Aucun mois n''est ouvert pour une pièce du %.', to_char(p_document_date, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  if p_journal_code = 'AN' and (v_date <> p_document_date or p_document_date <> (select s.start_date from public.accounting_settings s where s.organization_id = v_org)) then
    raise exception 'Les soldes de départ se datent du premier jour de la comptabilité. Pour les corriger plus tard, passez une écriture d''opérations diverses (OD).' using errcode = '22023';
  end if;
  if v_reference is null then
    raise exception 'Indiquez le numéro de la pièce (relevé, bordereau, décision…).' using errcode = '22023';
  end if;
  if v_description is null then
    raise exception 'Écrivez ce que dit cette écriture.' using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 2 and 200 then
    raise exception 'Une écriture a de 2 à 200 lignes.' using errcode = '22023';
  end if;
  for v_rec in select l.value as line, l.n from jsonb_array_elements(p_lines) with ordinality as l (value, n) order by l.n loop
    v_label := format('Ligne %s', v_rec.n);
    if jsonb_typeof(v_rec.line) <> 'object' then
      raise exception '% : ligne illisible.', v_label using errcode = '22023';
    end if;
    v_account_id := app.json_uuid(v_rec.line, 'account_id', v_label || ' : compte');
    if not exists (select 1 from public.accounting_accounts a where a.id = v_account_id and a.organization_id = v_org) then
      raise exception '% : choisissez un compte.', v_label using errcode = '22023';
    end if;
    v_debit := case when coalesce(v_rec.line -> 'debit', 'null'::jsonb) = 'null'::jsonb then 0 else app.jsonb_int(v_rec.line -> 'debit') end;
    v_credit := case when coalesce(v_rec.line -> 'credit', 'null'::jsonb) = 'null'::jsonb then 0 else app.jsonb_int(v_rec.line -> 'credit') end;
    if v_debit is null or v_credit is null or v_debit not between 0 and 100000000000 or v_credit not between 0 and 100000000000
       or (v_debit > 0) = (v_credit > 0) then
      raise exception '% : un débit ou un crédit, en FCFA entiers.', v_label using errcode = '22023';
    end if;
    -- Seulement à la saisie : une annulation doit rester possible sur un tiers désactivé depuis.
    if exists (select 1 from public.accounting_third_parties x join public.accounting_accounts a on a.id = v_account_id and a.auxiliary_type = 'OTHER'
               where x.organization_id = v_org and x.id = app.json_uuid(v_rec.line, 'auxiliary_id', v_label || ' : tiers') and not x.is_active) then
      raise exception '% : ce débiteur ou créditeur est désactivé. Réactivez-le d''abord.', v_label using errcode = '22023';
    end if;
    v_debits := v_debits + v_debit;
    v_credits := v_credits + v_credit;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', v_account_id, 'debit', v_debit, 'credit', v_credit,
      'auxiliary_id', app.json_uuid(v_rec.line, 'auxiliary_id', v_label || ' : tiers'),
      'description', app.json_text(v_rec.line, 'description', 200, v_label || ' : libellé')));
  end loop;
  if v_debits <> v_credits then
    raise exception 'Écriture déséquilibrée : débit % FCFA, crédit % FCFA.', app.fcfa(v_debits), app.fcfa(v_credits) using errcode = '22023';
  end if;
  -- Un relevé porte plusieurs opérations : seules la même pièce, la même date et la même somme font un doublon.
  if exists (select 1 from public.accounting_entries e join public.accounting_journals j on j.id = e.journal_id
             where e.organization_id = v_org and e.facility_id = p_facility_id and j.code = p_journal_code and e.document_date = p_document_date
               and upper(btrim(e.document_reference)) = upper(v_reference) and e.origin = 'MANUAL' and e.status in ('TO_VALIDATE', 'POSTED')
               and e.reversal_of_entry_id is null and e.reversed_by_entry_id is null
               and (select sum(l.debit) from public.accounting_entry_lines l where l.accounting_entry_id = e.id) = v_debits) then
    raise exception 'La pièce % est déjà saisie dans ce journal, à cette date et pour cette somme.', v_reference using errcode = '23505';
  end if;
  v_entry := app.insert_entry(v_org, p_facility_id, p_journal_code, v_date, p_document_date, v_reference, v_description, v_lines,
                              'MANUAL', 'TO_VALIDATE', null, null, null, null, p_submission_id, v_hash);
  perform app.emit_accounting_event('accounting_entry.recorded', v_entry, '{}'::jsonb);
  return v_entry;
end;
$$;
comment on function public.record_manual_entry is
  'Saisit une écriture (accounting.record) ; elle ne compte qu''une fois validée par une autre personne.';

-- Écriture lisible par la personne connectée, comptabilité verrouillée.
create or replace function app.lock_entry(p_id uuid, p_permission text)
returns public.accounting_entries
language plpgsql
set search_path = ''
as $$
declare
  v_row public.accounting_entries;
begin
  select e.* into v_row from public.accounting_entries e where e.id = p_id and e.organization_id = app.current_organization_id();
  if v_row.id is null or not app.can_account('accounting.view', v_row.facility_id) then
    raise exception 'Cette écriture est introuvable.' using errcode = 'P0002';
  end if;
  if not app.can_account(p_permission, v_row.facility_id) then
    raise exception 'Vous n''avez pas ce droit sur cette écriture.' using errcode = '42501';
  end if;
  perform app.lock_accounting(v_row.organization_id);
  select e.* into v_row from public.accounting_entries e where e.id = p_id for update;
  return v_row;
end;
$$;
revoke all on function app.lock_entry(uuid, text) from public;

create or replace function public.decide_manual_entry(p_id uuid, p_decision text, p_reason text default null)
returns public.accounting_entries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.accounting_entries := app.lock_entry(p_id, 'accounting.validate');
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  if v_row.status <> 'TO_VALIDATE' then
    raise exception 'Cette écriture n''attend plus de décision.' using errcode = '22023';
  end if;
  if v_row.recorded_by = auth.uid() then
    raise exception 'Celui qui a saisi l''écriture ne la valide pas.' using errcode = '42501';
  end if;
  if p_decision = 'REFUSED' then
    if v_reason is null then
      raise exception 'Indiquez le motif du refus.' using errcode = '22023';
    end if;
    update public.accounting_entries set status = 'REFUSED', decided_by = auth.uid(), decided_at = now(), decision_note = v_reason
    where id = p_id returning * into v_row;
  elsif p_decision = 'POSTED' then
    update public.accounting_entries
       set status = 'POSTED', decided_by = auth.uid(), decided_at = now(), decision_note = v_reason, posted_at = now(), posted_by = auth.uid(),
           entry_number = app.next_entry_number(v_row.journal_id, v_row.fiscal_year_id)
     where id = p_id returning * into v_row;
    if v_row.reversal_of_entry_id is not null then
      update public.accounting_entries set reversed_by_entry_id = v_row.id where id = v_row.reversal_of_entry_id;
    end if;
  else
    raise exception 'Décision inconnue.' using errcode = '22023';
  end if;
  perform app.emit_accounting_event('accounting_entry.decided', v_row, jsonb_build_object('status', v_row.status));
  return v_row;
end;
$$;
comment on function public.decide_manual_entry is 'Valide (POSTED, numéro attribué) ou refuse une écriture manuelle (accounting.validate), jamais la sienne.';

create or replace function public.cancel_manual_entry(p_id uuid, p_reason text)
returns public.accounting_entries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.accounting_entries := app.lock_entry(p_id, 'accounting.record');
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  if v_row.status <> 'TO_VALIDATE' then
    raise exception 'Seule une écriture qui attend sa validation se retire. Une écriture validée se contre-passe.' using errcode = '22023';
  end if;
  if v_row.recorded_by <> auth.uid() then
    raise exception 'Seule la personne qui a saisi cette écriture la retire ; le directeur financier peut la refuser.' using errcode = '42501';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi vous retirez cette écriture.' using errcode = '22023';
  end if;
  update public.accounting_entries set status = 'CANCELLED', decided_by = auth.uid(), decided_at = now(), decision_note = v_reason
  where id = p_id returning * into v_row;
  perform app.emit_accounting_event('accounting_entry.decided', v_row, jsonb_build_object('status', v_row.status));
  return v_row;
end;
$$;
comment on function public.cancel_manual_entry is 'Retire sa propre écriture pas encore validée (accounting.record).';

create or replace function public.request_entry_reversal(p_id uuid, p_entry_date date, p_reason text)
returns public.accounting_entries
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.accounting_entries := app.lock_entry(p_id, 'accounting.record');
  v_reason text := app.optional_text(p_reason, 150, 'Motif');
  v_entry  public.accounting_entries;
begin
  if v_row.status <> 'POSTED' or v_row.reversed_by_entry_id is not null or v_row.reversal_of_entry_id is not null then
    raise exception 'Seule une écriture validée, et pas déjà contre-passée, se contre-passe.' using errcode = '22023';
  end if;
  if v_row.origin = 'AUTO' then
    raise exception 'Cette écriture vient d''un document : annulez le document, ou passez une écriture de reclassement.' using errcode = '22023';
  end if;
  if exists (select 1 from public.accounting_entries e where e.reversal_of_entry_id = p_id and e.status = 'TO_VALIDATE') then
    raise exception 'La contre-passation de cette écriture attend déjà sa validation.' using errcode = '22023';
  end if;
  if p_entry_date is null or p_entry_date < v_row.entry_date or p_entry_date > app.org_today(v_row.organization_id) then
    raise exception 'La contre-passation est datée entre l''écriture d''origine et aujourd''hui.' using errcode = '22023';
  end if;
  if exists (select 1 from public.accounting_journals j where j.id = v_row.journal_id and j.code = 'AN')
     and (p_entry_date <> v_row.entry_date
          or exists (select 1 from public.accounting_periods p where p.id = v_row.accounting_period_id and p.status = 'CLOSED')) then
    raise exception 'Un solde de départ s''annule à la date du départ (%), si ce mois est ouvert. Sinon, corrigez-le par une écriture d''opérations diverses (OD).',
      to_char(v_row.entry_date, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi vous contre-passez cette écriture.' using errcode = '22023';
  end if;
  v_entry := app.insert_entry(v_row.organization_id, v_row.facility_id, (select j.code from public.accounting_journals j where j.id = v_row.journal_id),
    p_entry_date, v_row.document_date, v_row.document_reference, 'Contre-passation de ' || v_row.entry_number || ' : ' || v_reason,
    app.reversed_lines(p_id), 'MANUAL', 'TO_VALIDATE', null, null, null, p_id, null, null);
  perform app.emit_accounting_event('accounting_entry.recorded', v_entry, '{}'::jsonb);
  return v_entry;
end;
$$;
comment on function public.request_entry_reversal is
  'Prépare l''annulation, en négatif, d''une écriture manuelle validée (accounting.record) ; elle attend la validation du directeur financier.';

-- -----------------------------------------------------------------------------
-- Lectures
-- -----------------------------------------------------------------------------
-- p_facility_id vide : toute l'organisation, pour qui a le droit partout.
create or replace function app.require_accounting_view(p_facility_id uuid)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
begin
  if v_org is null or auth.uid() is null or not app.has_scoped_permission('accounting.view', p_facility_id)
     or (p_facility_id is not null and p_facility_id not in (select app.current_facility_ids())) then
    raise exception 'Vous n''avez pas le droit de lire cette comptabilité.' using errcode = '42501';
  end if;
  return v_org;
end;
$$;
revoke all on function app.require_accounting_view(uuid) from public;

-- Nom d'un tiers ; celui d'un patient seulement avec le droit de voir les patients.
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
    when 'STAFF' then (select x.display_name from public.profiles x where x.id = p_id)
    when 'OTHER' then (select x.name from public.accounting_third_parties x where x.id = p_id) end
$$;
revoke all on function app.auxiliary_name(text, uuid) from public;

create or replace function public.accounting_to_post(p_facility_id uuid)
returns table (source_type text, source_id uuid, source_event text, operation_date date, reference text, party text, amount bigint,
               cost_amount bigint, reason text, message text, suggested_account_id uuid)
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
         f.supplier_name::text, s.amount,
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
           order by n.created_at desc, l.debit desc limit 1) end
  from app.accounting_sources(v_org) s
  join public.accounting_settings x on x.organization_id = v_org
  left join public.supplier_invoices f on s.source_type = 'SUPPLIER_INVOICE' and f.id = s.source_id
  left join public.accounting_posting_errors e on e.source_type = s.source_type and e.source_id = s.source_id and e.source_event = s.source_event
  where p_facility_id is null or s.facility_id = p_facility_id
  -- D'abord ce qui demande une action.
  order by (s.needs_account or e.message is not null) desc, s.operation_date, s.rank, s.reference limit 500;
end;
$$;
comment on function public.accounting_to_post is
  'Documents pas encore en comptabilité et pourquoi : READY (au prochain passage), CHOOSE_ACCOUNT, DECIDE_SHORTAGE (manque de caisse : decide_cash_shortage), OPENING_BALANCE (annulé depuis le départ : corriger le solde, puis settle_opening_document), NO_OPEN_PERIOD, ERROR (accounting.view).';

-- Mouvements validés, avec ce qui compte comme solde d'ouverture : les comptes de bilan (1 à 5) se suivent d'année en
-- année ; les charges et produits (6 à 8) repartent de zéro à chaque exercice. Les soldes de départ (journal AN) sont
-- toujours une ouverture, jamais un mouvement.
create or replace function app.accounting_movements(p_org uuid, p_facility_id uuid, p_year_start date, p_to date)
returns table (account_id uuid, account_class smallint, auxiliary_type text, auxiliary_id uuid, entry_date date, is_opening boolean, previous_year boolean, debit bigint, credit bigint)
language sql
stable
set search_path = ''
as $$
  select l.account_id, a.account_class, l.auxiliary_type::text, l.auxiliary_id, e.entry_date, j.code = 'AN', e.entry_date < p_year_start, l.debit, l.credit
  from public.accounting_entries e
  join public.accounting_entry_lines l on l.accounting_entry_id = e.id
  join public.accounting_accounts a on a.id = l.account_id
  join public.accounting_journals j on j.id = e.journal_id
  where e.organization_id = p_org and e.status = 'POSTED' and e.entry_date <= p_to and (p_facility_id is null or e.facility_id = p_facility_id)
$$;
revoke all on function app.accounting_movements(uuid, uuid, date, date) from public;

-- Début de l'exercice qui contient toute la période demandée.
create or replace function app.accounting_year_start(p_org uuid, p_from date, p_to date)
returns date
language plpgsql
stable
set search_path = ''
as $$
declare
  v_start date;
begin
  select y.start_date into v_start from public.fiscal_years y
  where y.organization_id = p_org and p_from between y.start_date and y.end_date and p_to between p_from and y.end_date;
  if v_start is null then
    raise exception 'Choisissez une période à l''intérieur d''un seul exercice ouvert.' using errcode = '22023';
  end if;
  return v_start;
end;
$$;
revoke all on function app.accounting_year_start(uuid, date, date) from public;

create or replace function public.trial_balance(p_from date, p_to date, p_facility_id uuid default null)
returns table (account_id uuid, account_number text, account_name text, opening_debit bigint, opening_credit bigint, debit bigint, credit bigint,
               closing_debit bigint, closing_credit bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.require_accounting_view(p_facility_id);
  v_year date := app.accounting_year_start(v_org, p_from, p_to);
begin
  return query
  with moves as (
    -- Résultat des exercices passés pas encore clos : une ligne à part, sans compte, pour que la balance reste juste.
    select case when m.previous_year and m.account_class >= 6 then null else m.account_id end as account_id,
           sum(m.debit - m.credit) filter (where m.entry_date < p_from or m.is_opening) as opening,
           sum(m.debit) filter (where m.entry_date >= p_from and not m.is_opening) as debit, sum(m.credit) filter (where m.entry_date >= p_from and not m.is_opening) as credit
    from app.accounting_movements(v_org, p_facility_id, v_year, p_to) m
    group by 1
  ), totals as (
    select m.account_id, coalesce(m.opening, 0) as opening, coalesce(m.debit, 0) as debit, coalesce(m.credit, 0) as credit from moves m
  )
  select a.id, coalesce(a.account_number, '13')::text, coalesce(a.account_name, 'Résultat des exercices précédents, pas encore clos')::text,
         greatest(t.opening, 0)::bigint, greatest(-t.opening, 0)::bigint, t.debit::bigint, t.credit::bigint,
         greatest(t.opening + t.debit - t.credit, 0)::bigint, greatest(-(t.opening + t.debit - t.credit), 0)::bigint
  from totals t left join public.accounting_accounts a on a.id = t.account_id
  where t.opening <> 0 or t.debit <> 0 or t.credit <> 0
  order by 2;
end;
$$;
comment on function public.trial_balance is
  'Balance des comptes entre deux dates d''un même exercice : soldes d''ouverture, mouvements, soldes de clôture (accounting.view).';

-- La première ligne (sans écriture) porte le solde d'ouverture. balance : débit moins crédit.
create or replace function public.general_ledger(
  p_account_id uuid, p_from date, p_to date, p_facility_id uuid default null, p_auxiliary_id uuid default null
)
returns table (entry_id uuid, entry_number text, entry_date date, journal_code text, document_reference text, description text,
               auxiliary_name text, debit bigint, credit bigint, balance bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.require_accounting_view(p_facility_id);
  v_year    date := app.accounting_year_start(v_org, p_from, p_to);
  v_class   smallint;
  v_opening bigint;
begin
  select a.account_class into v_class from public.accounting_accounts a where a.id = p_account_id and a.organization_id = v_org;
  if v_class is null then
    raise exception 'Ce compte est introuvable.' using errcode = 'P0002';
  end if;
  select coalesce(sum(m.debit - m.credit), 0) into v_opening
  from app.accounting_movements(v_org, p_facility_id, v_year, p_to) m
  where m.account_id = p_account_id and (m.entry_date < p_from or m.is_opening) and (v_class < 6 or not m.previous_year) and (p_auxiliary_id is null or m.auxiliary_id = p_auxiliary_id);
  return query
  select null::uuid, null::text, p_from, null::text, null::text, 'Solde d''ouverture'::text, null::text,
         greatest(v_opening, 0), greatest(-v_opening, 0), v_opening
  union all
  (select e.id, e.entry_number::text, e.entry_date, j.code::text, e.document_reference::text, coalesce(l.description, e.description)::text,
          app.auxiliary_name(l.auxiliary_type, l.auxiliary_id), l.debit, l.credit,
          (v_opening + sum(l.debit - l.credit) over (order by e.entry_date, e.posted_at, e.entry_number, l.line_number rows unbounded preceding))::bigint
   from public.accounting_entries e
   join public.accounting_entry_lines l on l.accounting_entry_id = e.id
   join public.accounting_journals j on j.id = e.journal_id
   where e.organization_id = v_org and e.status = 'POSTED' and l.account_id = p_account_id and e.entry_date between p_from and p_to and j.code <> 'AN'
     and (p_facility_id is null or e.facility_id = p_facility_id) and (p_auxiliary_id is null or l.auxiliary_id = p_auxiliary_id)
   order by e.entry_date, e.posted_at, e.entry_number, l.line_number);
end;
$$;
comment on function public.general_ledger is 'Grand livre d''un compte (et d''un tiers) avec solde progressif (accounting.view).';

create or replace function public.auxiliary_balance(p_auxiliary_type text, p_date date, p_facility_id uuid default null)
returns table (auxiliary_id uuid, auxiliary_name text, account_number text, debit bigint, credit bigint, balance bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.require_accounting_view(p_facility_id);
begin
  if p_auxiliary_type is null or p_auxiliary_type not in ('PATIENT', 'INSURER', 'SUPPLIER', 'STAFF', 'OTHER') or p_date is null then
    raise exception 'Choisissez une sorte de tiers et une date.' using errcode = '22023';
  end if;
  return query
  select m.auxiliary_id, app.auxiliary_name(p_auxiliary_type, m.auxiliary_id), a.account_number::text,
         sum(m.debit)::bigint, sum(m.credit)::bigint, sum(m.debit - m.credit)::bigint
  from app.accounting_movements(v_org, p_facility_id, p_date, p_date) m join public.accounting_accounts a on a.id = m.account_id
  where m.auxiliary_type = p_auxiliary_type
  group by m.auxiliary_id, a.account_number
  having sum(m.debit - m.credit) <> 0
  order by abs(sum(m.debit - m.credit)) desc, 2;
end;
$$;
comment on function public.auxiliary_balance is
  'Ce que doit ou à quoi a droit chaque patient, assureur, fournisseur, membre du personnel ou autre tiers, à une date (accounting.view). Soldes à zéro omis.';

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('start_accounting', 'open_fiscal_year', 'close_accounting_period', 'reopen_accounting_period', 'save_accounting_account',
                        'set_accounting_mapping', 'set_accounting_tax_regime', 'save_accounting_third_party', 'decide_cash_shortage', 'post_pending_entries', 'post_supplier_invoice', 'settle_opening_document', 'unsettle_opening_document', 'record_manual_entry',
                        'decide_manual_entry', 'cancel_manual_entry', 'request_entry_reversal', 'accounting_to_post', 'trial_balance',
                        'general_ledger', 'auxiliary_balance')
  loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
