-- =============================================================================
-- Immobilisations (1re tranche) : fiches, plans d'amortissement, dotations mensuelles, sorties, écritures.
-- Note de conception : « SIGAP — Note de conception des immobilisations ».
--   * Une fiche part toujours d'une ligne d'écriture validée sur un compte d'immobilisation (21 à 24) : le registre
--     n'invente pas de valeur, et le total des fiches ne dépasse pas la ligne.
--   * Le comptable remplit, le directeur financier valide. Rien ne s'amortit avant.
--   * La dotation d'un mois est l'amortissement cumulé visé à la fin du mois, moins ce qui est déjà passé : un retard
--     se rattrape seul, et les arrondis ne s'accumulent pas.
--   * Un mois compte 30 jours. Linéaire : dès le jour de mise en service. Dégressif : dès le premier jour de ce mois.
--   * Changer une durée ne vaut que pour la suite : le reste à amortir se répartit sur la nouvelle durée.
--   * Les dotations et les sorties passent en comptabilité comme les autres documents (app.accounting_sources).
--   * La facture d'un équipement est due sur 481 (fournisseurs d'investissements), sa TVA récupérée est en 4451.
-- Toute écriture en base passe par les fonctions (ici et dans la migration suivante) ; elles prennent d'abord app.lock_accounting().
-- =============================================================================

insert into public.permissions (code, module, action, description) values
  ('asset.view',     'asset', 'view',     'Lire le registre des immobilisations et les amortissements'),
  ('asset.record',   'asset', 'record',   'Remplir les fiches, noter les déplacements, demander une révision ou une sortie'),
  ('asset.validate', 'asset', 'validate', 'Valider ou annuler les fiches, les révisions et les sorties');
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('COMPTABLE',           array['asset.view', 'asset.record']),
  ('DIRECTEUR_FINANCIER', array['asset.view', 'asset.validate']),
  ('DIRECTEUR',           array['asset.view']),
  ('AUDITEUR',            array['asset.view'])
) as v (role_code, perms)
join public.roles r on r.code = v.role_code
join public.permissions p on p.code = any (v.perms);

-- Numéros IMM (fiches) et SIM (sorties) pour les établissements qui numérotent déjà leurs factures de fournisseurs.
insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix)
select s.organization_id, s.facility_id, v.document_type, v.prefix
from public.numbering_sequences s
cross join (values ('ASSET', 'IMM'), ('ASSET_DISPOSAL', 'SIM')) as v (document_type, prefix)
where s.document_type = 'SUPPLIER_INVOICE';

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.asset_categories (
  id                      uuid primary key default gen_random_uuid(),
  organization_id         uuid         not null references public.organizations (id),
  code                    varchar(20)  not null check (code ~ '^[A-Z][A-Z0-9_]*$'),
  name                    varchar(100) not null check (btrim(name) <> ''),
  asset_account_id        uuid         not null,
  -- Vide : ne s'amortit pas (terrain).
  depreciation_account_id uuid,
  default_method          varchar(10)  not null check (default_method in ('LINEAR', 'DECLINING', 'NONE')),
  default_life_months     smallint     check (default_life_months between 1 and 1200),
  is_active               boolean      not null default true,
  created_at              timestamptz  not null default now(),
  created_by              uuid         default auth.uid(),
  updated_at              timestamptz  not null default now(),
  updated_by              uuid,
  constraint asset_categories_code_unique unique (organization_id, code),
  constraint asset_categories_same_org unique (id, organization_id),
  constraint asset_categories_account
    foreign key (asset_account_id, organization_id) references public.accounting_accounts (id, organization_id) on delete cascade,
  constraint asset_categories_depreciation_account
    foreign key (depreciation_account_id, organization_id) references public.accounting_accounts (id, organization_id) on delete cascade,
  constraint asset_categories_method check ((default_method = 'NONE') = (depreciation_account_id is null)
                                            and (default_method = 'NONE') = (default_life_months is null))
);
comment on table public.asset_categories is 'Familles d''immobilisations : leurs comptes, et la durée proposée pour une nouvelle fiche.';
create index asset_categories_account_idx on public.asset_categories (asset_account_id);
create index asset_categories_depreciation_account_idx on public.asset_categories (depreciation_account_id);

create table public.assets (
  id                      uuid primary key default gen_random_uuid(),
  organization_id         uuid         not null references public.organizations (id),
  facility_id             uuid         not null,
  asset_number            varchar(30)  not null,
  category_id             uuid         not null,
  -- Partie d'un équipement amortie à part (tube d'un appareil de radiologie…).
  parent_asset_id         uuid,
  name                    varchar(150) not null check (btrim(name) <> ''),
  -- Code propre à la clinique, collé sur le bien.
  tag                     varchar(40),
  brand                   varchar(100),
  model                   varchar(100),
  serial_number           varchar(100),
  supplier_id             uuid         references public.pharmacy_suppliers (id),
  -- Ligne d'achat principale ; le détail (transport, douane, acompte…) est dans asset_sources.
  source_line_id          uuid         not null references public.accounting_entry_lines (id),
  asset_account_id        uuid         not null,
  depreciation_account_id uuid,
  acquisition_date        date         not null,
  cost                    bigint       not null check (cost > 0),
  -- Vide : pas encore en service, donc pas encore amorti.
  in_service_date         date,
  -- Amortissements passés avant que SIGAP ne calcule : cumul à la fin de ce mois-là.
  opening_date            date,
  opening_accumulated     bigint       not null default 0 check (opening_accumulated >= 0),
  residual_value          bigint       not null default 0 check (residual_value >= 0),
  method                  varchar(10)  not null check (method in ('LINEAR', 'DECLINING', 'NONE')),
  life_months             smallint     check (life_months between 1 and 1200),
  funding                 varchar(10)  not null default 'OWN' check (funding in ('OWN', 'LOAN', 'LEASE', 'GRANT', 'DONATION')),
  service_id              uuid         references public.services (id),
  location                varchar(150),
  custodian               varchar(150),
  condition               varchar(10)  not null default 'WORKING' check (condition in ('WORKING', 'BROKEN', 'REPAIR', 'IDLE')),
  warranty_end            date,
  notes                   varchar(500),
  -- TO_VALIDATE attend le directeur financier ; ACTIVE au registre ; REFUSED à corriger ; CANCELLED mal saisie ; DISPOSED sortie.
  status                  varchar(15)  not null default 'TO_VALIDATE'
                          check (status in ('TO_VALIDATE', 'ACTIVE', 'REFUSED', 'CANCELLED', 'DISPOSED')),
  recorded_by             uuid         not null references public.profiles (id),
  recorded_at             timestamptz  not null default now(),
  decided_by              uuid         references public.profiles (id),
  decided_at              timestamptz,
  decision_note           varchar(300),
  -- Tous ceux qui ont rempli ou corrigé la fiche : aucun d'eux ne la valide.
  editors                 uuid[]       not null,
  cancelled_by            uuid         references public.profiles (id),
  cancelled_at            timestamptz,
  cancel_reason           varchar(300),
  submission_id           uuid,
  submission_hash         varchar(32),
  submission_position     smallint,
  created_at              timestamptz  not null default now(),
  created_by              uuid         default auth.uid(),
  updated_at              timestamptz  not null default now(),
  updated_by              uuid,
  constraint assets_number_unique unique (organization_id, asset_number),
  constraint assets_same_facility unique (id, facility_id),
  constraint assets_submission_unique unique (organization_id, submission_id, submission_position),
  constraint assets_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint assets_category foreign key (category_id, organization_id) references public.asset_categories (id, organization_id),
  constraint assets_parent foreign key (parent_asset_id, facility_id) references public.assets (id, facility_id),
  constraint assets_account foreign key (asset_account_id, organization_id) references public.accounting_accounts (id, organization_id),
  constraint assets_depreciation_account
    foreign key (depreciation_account_id, organization_id) references public.accounting_accounts (id, organization_id),
  constraint assets_not_own_parent check (parent_asset_id <> id),
  constraint assets_method check ((method = 'NONE') = (life_months is null) and (method = 'NONE') = (depreciation_account_id is null)),
  constraint assets_declining check (method <> 'DECLINING' or life_months >= 36),
  constraint assets_values check (residual_value + opening_accumulated <= cost),
  constraint assets_opening check (opening_accumulated = 0 or opening_date is not null),
  constraint assets_dates check (in_service_date >= acquisition_date),
  constraint assets_decided check (num_nonnulls(decided_by, decided_at) in (0, 2)
                                   and case status when 'TO_VALIDATE' then decided_by is null when 'CANCELLED' then true else decided_by is not null end),
  constraint assets_reason check (status <> 'REFUSED' or decision_note is not null),
  constraint assets_cancelled check (num_nonnulls(cancelled_by, cancelled_at, cancel_reason) = case status when 'CANCELLED' then 3 else 0 end),
  constraint assets_two_people check (recorded_by = any (editors) and (decided_by is null or decided_by <> all (editors)))
);
comment on table public.assets is 'Registre des immobilisations : une fiche par bien, issue de son écriture d''achat.';
create unique index assets_tag_unique on public.assets (organization_id, (upper(tag)))
  where tag is not null and status in ('TO_VALIDATE', 'ACTIVE');
create index assets_facility_idx on public.assets (facility_id, status);
create index assets_category_idx on public.assets (category_id);
create index assets_parent_idx on public.assets (parent_asset_id);
create index assets_source_line_idx on public.assets (source_line_id);
create index assets_supplier_idx on public.assets (supplier_id);
create index assets_service_idx on public.assets (service_id);
create index assets_account_idx on public.assets (asset_account_id);
create index assets_depreciation_account_idx on public.assets (depreciation_account_id);

-- D'où vient la valeur d'un bien : une ou plusieurs lignes d'achat du même compte (facture, transport, douane, acompte).
create table public.asset_sources (
  asset_id        uuid   not null,
  entry_line_id   uuid   not null references public.accounting_entry_lines (id),
  organization_id uuid   not null references public.organizations (id),
  facility_id     uuid   not null,
  amount          bigint not null check (amount > 0),
  primary key (asset_id, entry_line_id),
  constraint asset_sources_asset foreign key (asset_id, facility_id) references public.assets (id, facility_id),
  constraint asset_sources_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.asset_sources is 'Part de chaque ligne d''achat dans la valeur d''un bien ; leur somme est sa valeur.';
create index asset_sources_line_idx on public.asset_sources (entry_line_id);
create index asset_sources_facility_idx on public.asset_sources (facility_id);

-- Le premier plan vient de la fiche (ou de la mise en service, demandée puis validée) ; les suivants, d'une révision.
create table public.asset_plans (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid         not null references public.organizations (id),
  facility_id         uuid         not null,
  asset_id            uuid         not null,
  plan_number         smallint     not null check (plan_number > 0),
  method              varchar(10)  not null check (method in ('LINEAR', 'DECLINING')),
  -- Durée totale : elle donne le taux du dégressif.
  life_months         smallint     not null check (life_months between 1 and 1200),
  residual_value      bigint       not null check (residual_value >= 0),
  -- Fixés à la validation : premier jour amorti par ce plan, déjà amorti ce jour-là, reste à amortir, jours restants (mois de 30 jours).
  from_date           date,
  opening_accumulated bigint       check (opening_accumulated >= 0),
  depreciable_amount  bigint       check (depreciable_amount >= 0),
  duration_days       integer      check (duration_days > 0),
  reason              varchar(300),
  status              varchar(15)  not null check (status in ('TO_VALIDATE', 'ACTIVE', 'REFUSED', 'CANCELLED')),
  recorded_by         uuid         not null references public.profiles (id),
  decided_by          uuid         references public.profiles (id),
  decided_at          timestamptz,
  decision_note       varchar(300),
  created_at          timestamptz  not null default now(),
  created_by          uuid         default auth.uid(),
  updated_at          timestamptz  not null default now(),
  updated_by          uuid,
  constraint asset_plans_number_unique unique (asset_id, plan_number),
  constraint asset_plans_asset foreign key (asset_id, facility_id) references public.assets (id, facility_id),
  constraint asset_plans_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint asset_plans_active check (status <> 'ACTIVE' or num_nonnulls(from_date, opening_accumulated, depreciable_amount, duration_days) = 4),
  constraint asset_plans_revision check (plan_number = 1 or reason is not null),
  constraint asset_plans_decided check (plan_number = 1 or (status = 'TO_VALIDATE') = (decided_by is null)),
  constraint asset_plans_two_people check (plan_number = 1 or status not in ('ACTIVE', 'REFUSED') or decided_by <> recorded_by)
);
comment on table public.asset_plans is 'Plans d''amortissement d''un bien : le premier, puis chaque révision, qui ne vaut que pour la suite.';
create unique index asset_plans_one_pending on public.asset_plans (asset_id) where status = 'TO_VALIDATE';
create index asset_plans_facility_idx on public.asset_plans (facility_id, status);

-- Où est le bien, qui en répond, dans quel état : une ligne par changement, la plus récente fait foi.
create table public.asset_movements (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  asset_id        uuid         not null,
  moved_on        date         not null,
  service_id      uuid         references public.services (id),
  location        varchar(150),
  custodian       varchar(150),
  condition       varchar(10)  not null check (condition in ('WORKING', 'BROKEN', 'REPAIR', 'IDLE')),
  note            varchar(300),
  created_at      timestamptz  not null default clock_timestamp(),
  created_by      uuid         default auth.uid(),
  constraint asset_movements_asset foreign key (asset_id, facility_id) references public.assets (id, facility_id),
  constraint asset_movements_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.asset_movements is 'Historique d''un bien : service, emplacement, responsable, état de fonctionnement.';
create index asset_movements_asset_idx on public.asset_movements (asset_id, created_at desc);
create index asset_movements_facility_idx on public.asset_movements (facility_id);
create index asset_movements_service_idx on public.asset_movements (service_id);

-- Une dotation : tous les biens d'un établissement pour un mois, ou un seul le jour de sa sortie ou de son annulation.
create table public.asset_depreciations (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid        not null references public.organizations (id),
  facility_id     uuid        not null,
  depreciated_to  date        not null,
  created_at      timestamptz not null default now(),
  constraint asset_depreciations_same_facility unique (id, facility_id),
  constraint asset_depreciations_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.asset_depreciations is 'Dotations aux amortissements calculées par SIGAP ; chacune donne une écriture.';
create index asset_depreciations_facility_idx on public.asset_depreciations (facility_id, depreciated_to);

create table public.asset_depreciation_lines (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid   not null references public.organizations (id),
  facility_id     uuid   not null,
  depreciation_id uuid   not null,
  asset_id        uuid   not null,
  -- Négatif : amortissement repris (fiche annulée, sortie datée d'avant la dernière dotation).
  amount          bigint not null check (amount <> 0),
  constraint asset_depreciation_lines_unique unique (depreciation_id, asset_id),
  constraint asset_depreciation_lines_depreciation
    foreign key (depreciation_id, facility_id) references public.asset_depreciations (id, facility_id),
  constraint asset_depreciation_lines_asset foreign key (asset_id, facility_id) references public.assets (id, facility_id)
);
comment on table public.asset_depreciation_lines is 'Part de chaque bien dans une dotation.';
create index asset_depreciation_lines_asset_idx on public.asset_depreciation_lines (asset_id);

create table public.asset_disposals (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  disposal_number varchar(30)  not null,
  asset_id        uuid         not null,
  disposal_type   varchar(10)  not null check (disposal_type in ('SALE', 'SCRAP', 'LOSS', 'DONATION')),
  disposal_date   date         not null,
  -- Prix de vente, sans TVA.
  price           bigint       not null default 0 check (price >= 0),
  buyer           varchar(150),
  reason          varchar(300) not null,
  -- Figés à la validation : valeur d'achat et amortissements sortis des comptes.
  cost            bigint,
  accumulated     bigint,
  status          varchar(15)  not null default 'TO_VALIDATE' check (status in ('TO_VALIDATE', 'CONFIRMED', 'REFUSED', 'CANCELLED')),
  recorded_by     uuid         not null references public.profiles (id),
  confirmed_by    uuid         references public.profiles (id),
  confirmed_at    timestamptz,
  ended_by        uuid         references public.profiles (id),
  ended_at        timestamptz,
  end_reason      varchar(300),
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint asset_disposals_number_unique unique (organization_id, disposal_number),
  constraint asset_disposals_asset foreign key (asset_id, facility_id) references public.assets (id, facility_id),
  constraint asset_disposals_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint asset_disposals_sale check (case when disposal_type = 'SALE' then price > 0 and buyer is not null else price = 0 end),
  constraint asset_disposals_confirmed check (num_nonnulls(confirmed_by, confirmed_at, cost, accumulated) in (0, 4)
                                              and (status <> 'CONFIRMED' or confirmed_at is not null)
                                              and (status not in ('TO_VALIDATE', 'REFUSED') or confirmed_at is null)),
  constraint asset_disposals_ended check ((status in ('REFUSED', 'CANCELLED')) = (num_nonnulls(ended_by, ended_at, end_reason) = 3)
                                          and num_nonnulls(ended_by, ended_at, end_reason) in (0, 3)),
  constraint asset_disposals_two_people check (confirmed_by <> recorded_by)
);
comment on table public.asset_disposals is 'Sorties d''immobilisations : vente, mise au rebut, perte ou vol, don.';
create unique index asset_disposals_one_live on public.asset_disposals (asset_id) where status in ('TO_VALIDATE', 'CONFIRMED');
create index asset_disposals_facility_idx on public.asset_disposals (facility_id, status);

-- Ligne d'écriture que le comptable ne veut pas inscrire (reclassement entre comptes, petit matériel).
create table public.asset_ignored_lines (
  entry_line_id   uuid primary key references public.accounting_entry_lines (id),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  reason          varchar(300) not null,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  constraint asset_ignored_lines_facility foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.asset_ignored_lines is 'Lignes d''écriture laissées hors du registre des immobilisations, et pourquoi.';
create index asset_ignored_lines_facility_idx on public.asset_ignored_lines (facility_id);

-- Part d'une facture due sur 481, puis ce que chaque paiement en solde.
create table public.supplier_invoice_asset_dues (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid   not null references public.organizations (id),
  supplier_invoice_id uuid   not null references public.supplier_invoices (id),
  -- Vide : la dette ; rempli : le paiement qui en solde une part.
  supplier_payment_id uuid   references public.supplier_payments (id),
  account_id          uuid   not null references public.accounting_accounts (id),
  amount              bigint not null check (amount > 0),
  constraint supplier_invoice_asset_dues_unique unique nulls not distinct (supplier_invoice_id, supplier_payment_id)
);
comment on table public.supplier_invoice_asset_dues is
  'Part des factures de fournisseurs due au titre d''immobilisations (481), et ses paiements (usage interne).';
create index supplier_invoice_asset_dues_payment_idx on public.supplier_invoice_asset_dues (supplier_payment_id)
  where supplier_payment_id is not null;
create index supplier_invoice_asset_dues_account_idx on public.supplier_invoice_asset_dues (account_id);

create trigger assign_number before insert on public.assets
  for each row execute function app.assign_document_number('ASSET', 'asset_number');
create trigger assign_number before insert on public.asset_disposals
  for each row execute function app.assign_document_number('ASSET_DISPOSAL', 'disposal_number');

-- -----------------------------------------------------------------------------
-- Garde-fous
-- -----------------------------------------------------------------------------
create or replace function app.guard_asset()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  -- Après la validation, seuls le suivi et la description bougent.
  v_free text[] := array['name', 'tag', 'brand', 'model', 'serial_number', 'service_id', 'location', 'custodian', 'condition', 'warranty_end',
                         'notes', 'funding', 'status', 'decided_by', 'decided_at', 'decision_note', 'cancelled_by', 'cancelled_at', 'cancel_reason',
                         'updated_at', 'updated_by', 'in_service_date'];
begin
  if tg_op <> 'UPDATE' then
    raise exception 'Une fiche ne s''efface pas : elle s''annule, avec un motif.' using errcode = '22023';
  end if;
  if old.status = 'CANCELLED' then
    raise exception 'La fiche % est annulée : elle ne change plus.', old.asset_number using errcode = '22023';
  end if;
  if old.status in ('ACTIVE', 'DISPOSED')
     and ((to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free)
          or (old.in_service_date is not null and new.in_service_date is distinct from old.in_service_date)
          or new.status in ('TO_VALIDATE', 'REFUSED')) then
    raise exception 'La fiche % est validée : sa valeur et son amortissement ne se modifient pas. Révisez son plan, ou annulez la fiche.',
      old.asset_number using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger guard_change before update or delete on public.assets for each row execute function app.guard_asset();

create or replace function app.guard_asset_history()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_end text[] := array['status', 'ended_by', 'ended_at', 'end_reason', 'updated_at', 'updated_by'];
begin
  -- Une demande se décide ; une sortie validée s'annule. Rien d'autre ne bouge.
  if tg_op = 'UPDATE' and tg_table_name in ('asset_plans', 'asset_disposals') then
    if to_jsonb(old) ->> 'status' = 'TO_VALIDATE'
       or (to_jsonb(old) ->> 'status' = 'CONFIRMED' and to_jsonb(new) ->> 'status' = 'CANCELLED'
           and (to_jsonb(new) - v_end) = (to_jsonb(old) - v_end)) then
      return new;
    end if;
  end if;
  raise exception 'L''historique des immobilisations ne se modifie pas et ne s''efface pas.' using errcode = '22023';
end;
$$;

-- La valeur d'une fiche validée est figée : ses lignes d'achat aussi.
create or replace function app.guard_asset_sources()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'TRUNCATE')
     or (select a.status from public.assets a where a.id = old.asset_id) not in ('TO_VALIDATE', 'REFUSED') then
    raise exception 'La valeur d''une fiche validée ne change pas.' using errcode = '22023';
  end if;
  return old;
end;
$$;
create trigger guard_change before update or delete on public.asset_sources for each row execute function app.guard_asset_sources();
create trigger guard_truncate before truncate on public.asset_sources for each statement execute function app.guard_asset_sources();

-- Un compte qui sert encore à des biens reste ouvert : sinon, plus aucune dotation de l'établissement ne passe.
create or replace function app.guard_asset_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.assets a where new.id in (a.asset_account_id, a.depreciation_account_id) and a.status in ('TO_VALIDATE', 'REFUSED', 'ACTIVE'))
     or exists (select 1 from public.asset_categories c where new.id in (c.asset_account_id, c.depreciation_account_id) and c.is_active)
     -- Écritures du registre pas encore passées.
     or exists (select 1 from public.asset_depreciation_lines l join public.assets a on a.id = l.asset_id
                where a.depreciation_account_id = new.id and not exists (
                  select 1 from public.accounting_entries e where e.source_type = 'DEPRECIATION' and e.source_id = l.depreciation_id and e.source_event = 'POST'))
     or exists (select 1 from public.asset_disposals d join public.assets a on a.id = d.asset_id
                left join public.accounting_entries e on e.source_type = 'ASSET_DISPOSAL' and e.source_id = d.id and e.source_event = 'POST'
                where new.id in (a.asset_account_id, a.depreciation_account_id)
                  and case d.status when 'CONFIRMED' then e.id is null when 'CANCELLED' then e.id is not null and e.reversed_by_entry_id is null else false end) then
    raise exception 'Le compte % sert à une famille ou à des biens du registre des immobilisations : il reste ouvert aux écritures.', new.account_number
      using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger guard_asset_account before update on public.accounting_accounts
  for each row when (old.is_active and old.allows_posting and not (new.is_active and new.allows_posting)) execute function app.guard_asset_account();

-- Un achat dont la fiche existe ne s'annule pas avant elle.
create or replace function app.guard_asset_purchase()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_number text;
begin
  select a.asset_number into v_number
  from public.accounting_entry_lines l join public.asset_sources s on s.entry_line_id = l.id join public.assets a on a.id = s.asset_id
  where l.accounting_entry_id = new.id and a.status in ('TO_VALIDATE', 'ACTIVE', 'DISPOSED') order by a.asset_number limit 1;
  if v_number is not null then
    raise exception 'Cet achat a une fiche d''immobilisation (%) : annulez d''abord la fiche.', v_number using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger guard_asset_purchase before update of reversed_by_entry_id on public.accounting_entries
  for each row when (old.reversed_by_entry_id is null and new.reversed_by_entry_id is not null) execute function app.guard_asset_purchase();

do $$
declare
  t text;
begin
  foreach t in array array['asset_categories', 'assets', 'asset_sources', 'asset_plans', 'asset_movements', 'asset_depreciations', 'asset_depreciation_lines',
                           'asset_disposals', 'asset_ignored_lines', 'supplier_invoice_asset_dues'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    if t <> 'supplier_invoice_asset_dues' then
      execute format('grant select on public.%I to authenticated', t);
    end if;
    if t not in ('asset_categories', 'supplier_invoice_asset_dues') then
      execute format('create policy %I on public.%I for select to authenticated
                        using (organization_id = (select app.current_organization_id()) and app.has_permission(''asset.view'', facility_id))',
                     t || '_select', t);
    end if;
  end loop;
  foreach t in array array['asset_plans', 'asset_movements', 'asset_depreciations', 'asset_depreciation_lines', 'asset_disposals'] loop
    execute format('create trigger guard_change before update or delete on public.%I for each row execute function app.guard_asset_history()', t);
  end loop;
  foreach t in array array['assets', 'asset_plans', 'asset_movements', 'asset_depreciations', 'asset_depreciation_lines', 'asset_disposals'] loop
    execute format('create trigger guard_truncate before truncate on public.%I for each statement execute function app.%I()', t,
                   case t when 'assets' then 'guard_asset' else 'guard_asset_history' end);
  end loop;
  foreach t in array array['asset_categories', 'assets', 'asset_plans', 'asset_disposals'] loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function app.set_updated_at()', t);
  end loop;
  foreach t in array array['asset_categories', 'assets', 'asset_plans', 'asset_movements', 'asset_disposals', 'asset_ignored_lines'] loop
    execute format('create trigger set_created_by before insert on public.%I for each row execute function app.set_created_by()', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit_row(''asset'')', t);
  end loop;
end;
$$;
create trigger audit after insert or update or delete on public.asset_sources for each row execute function app.audit_row('asset');
create policy asset_categories_select on public.asset_categories for select to authenticated
  using (organization_id = (select app.current_organization_id()) and (select app.has_permission('asset.view')));
create policy audit_logs_asset on public.audit_logs
  as restrictive for select to authenticated
  using (module <> 'asset' or app.has_scoped_permission('asset.view', facility_id));

-- -----------------------------------------------------------------------------
-- Comptes et familles de départ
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
    ('BANK_FEES', null, 6, null, false), ('INSURER_LOSS', null, 6, null, false),
    -- Sans compte propre, un équipement reste dû sur le compte ordinaire des fournisseurs.
    ('ASSET_SUPPLIERS', 'SUPPLIERS', 4, 'SUPPLIER', true), ('VAT_ASSETS', 'VAT_DEDUCTIBLE', 4, null, true),
    ('DEPRECIATION', null, 6, null, false), ('DISPOSAL_VALUE', null, 8, null, false), ('DISPOSAL_PROCEEDS', null, 8, null, false),
    ('DISPOSAL_RECEIVABLE', null, 4, null, false)
  ) as v (code, fallback, cls, aux, optional) where v.code = p_code
  union all
  select 'REVENUE_OTHER', 7::smallint, null, true from unnest(app.service_categories()) c where p_code = 'REVENUE_' || c and c <> 'OTHER'
  union all
  -- Un compte propre à un mode de paiement (MTN, Moov…) ; sinon celui de son type.
  select m.method_type, 5::smallint, null, true from public.payment_methods m where m.organization_id = p_org and p_code = 'PAYMENT_' || m.code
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
      'ASSET_SUPPLIERS', 'VAT_ASSETS', 'DEPRECIATION', 'DISPOSAL_VALUE', 'DISPOSAL_PROCEEDS', 'DISPOSAL_RECEIVABLE']) with ordinality as x (code, n)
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

-- Un compte d'amortissement par sorte de bien (2845 pour les véhicules va à son propre poste du bilan). Un compte général
-- (281, 283, 284) qui a déjà des écritures reste en usage tel quel : on ne le subdivise pas.
create or replace function app.install_assets(p_org uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_parent record;
begin
  for v_parent in
    select * from (values
      ('281', array['2813'], array['Amortissements des logiciels et sites internet']),
      ('283', array['2831', '2834'], array['Amortissements des bâtiments', 'Amortissements des aménagements et installations']),
      ('284', array['2841', '2844', '2845'],
              array['Amortissements du matériel et outillage', 'Amortissements du matériel et mobilier', 'Amortissements du matériel de transport'])
    ) as v (number, subs, names)
  loop
    update public.accounting_accounts a set allows_posting = false
    where a.organization_id = p_org and a.account_number = v_parent.number and a.allows_posting
      and not exists (select 1 from public.accounting_entry_lines l where l.account_id = a.id)
      and not exists (select 1 from public.accounting_mappings m where m.account_id = a.id);
    insert into public.accounting_accounts (organization_id, account_number, account_name)
    select p_org, x.number, x.name from unnest(v_parent.subs, v_parent.names) x (number, name)
    where not exists (select 1 from public.accounting_accounts a
                      where a.organization_id = p_org and a.account_number = v_parent.number and a.allows_posting)
    on conflict (organization_id, account_number) do nothing;
  end loop;
  insert into public.accounting_accounts (organization_id, account_number, account_name)
  values (p_org, '4451', 'TVA récupérable sur immobilisations') on conflict (organization_id, account_number) do nothing;
  update public.accounting_accounts a set auxiliary_type = 'SUPPLIER'
  where a.organization_id = p_org and a.account_number = '481' and a.allows_posting and a.auxiliary_type is null
    and not exists (select 1 from public.accounting_entry_lines l where l.account_id = a.id);

  insert into public.accounting_mappings (organization_id, code, account_id)
  select p_org, v.code, a.id
  from (values ('ASSET_SUPPLIERS', '481', 'SUPPLIER'), ('VAT_ASSETS', '4451', null), ('DEPRECIATION', '681', null), ('DISPOSAL_VALUE', '81', null),
               ('DISPOSAL_PROCEEDS', '82', null), ('DISPOSAL_RECEIVABLE', '485', null)) as v (code, number, aux)
  join public.accounting_accounts a on a.organization_id = p_org and a.account_number = v.number and a.allows_posting and a.is_active
    and a.auxiliary_type is not distinct from v.aux
  on conflict (organization_id, code) do nothing;

  insert into public.asset_categories (organization_id, code, name, asset_account_id, depreciation_account_id, default_method, default_life_months)
  select p_org, v.code, v.name, a.id, d.id, case when v.life is null then 'NONE' else 'LINEAR' end, v.life
  from (values
    ('LAND', 'Terrains', '22', null, null, null), ('BUILDING', 'Bâtiments', '231', '2831', '283', 240),
    ('FITTINGS', 'Aménagements et installations', '234', '2834', '283', 120), ('MEDICAL', 'Matériel médical', '2411', '2841', '284', 60),
    ('OFFICE', 'Matériel de bureau', '2441', '2844', '284', 60), ('COMPUTER', 'Matériel informatique', '2442', '2844', '284', 36),
    ('FURNITURE', 'Mobilier', '2444', '2844', '284', 120), ('VEHICLE', 'Véhicules', '245', '2845', '284', 48),
    ('SOFTWARE', 'Logiciels', '213', '2813', '281', 36)
  ) as v (code, name, account, depreciation, parent, life)
  join public.accounting_accounts a on a.organization_id = p_org and a.account_number = v.account and a.allows_posting and a.is_active
  left join lateral (
    select x.id from public.accounting_accounts x
    where x.organization_id = p_org and x.account_number in (v.depreciation, v.parent) and x.allows_posting and x.is_active
    order by length(x.account_number) desc limit 1) d on true
  -- Un plan modifié peut ne plus avoir ces comptes : la famille est alors laissée de côté.
  where v.life is null or d.id is not null
  on conflict (organization_id, code) do nothing;

  -- Les dotations passent toutes seules : ce modèle les compterait deux fois.
  update public.accounting_entry_templates set is_active = false
  where organization_id = p_org and is_active and name = 'Amortissement du matériel';
end;
$$;
create or replace function app.install_assets_on_start()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.install_assets(new.organization_id);
  return null;
end;
$$;
-- Après les autres installations : les déclencheurs suivent l'ordre alphabétique.
create trigger install_zz_assets after insert on public.accounting_settings
  for each row execute function app.install_assets_on_start();
select app.install_assets(s.organization_id) from public.accounting_settings s;

-- -----------------------------------------------------------------------------
-- Calcul de l'amortissement
-- -----------------------------------------------------------------------------
-- Rang d'un jour avec des mois de 30 jours ; le dernier jour du mois est toujours le 30.
create or replace function app.day_rank(p_date date)
returns integer
language sql
immutable
set search_path = ''
as $$
  select (extract(year from p_date) * 360 + extract(month from p_date) * 30
          + case when extract(month from p_date + 1) <> extract(month from p_date) then 30 else extract(day from p_date) end)::int
$$;

-- Amorti par un plan, de son premier jour à p_date compris. Dégressif (CGI du Bénin, article 40) : taux linéaire × 1,5 sous
-- 5 ans, 2 jusqu'à 6 ans, 2,5 au-delà, sur la valeur nette au début de chaque année ; puis linéaire sur le temps restant
-- dès que c'est plus fort.
create or replace function app.plan_depreciation(p_plan public.asset_plans, p_date date)
returns bigint
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_days int := least(app.day_rank(p_date) - app.day_rank(p_plan.from_date) + 1, p_plan.duration_days);
  v_rate numeric;
  v_rest numeric := p_plan.depreciable_amount;
  v_left int := p_plan.duration_days;
  v_from date := p_plan.from_date;
  v_step int;
begin
  if p_date < p_plan.from_date then
    return 0;
  end if;
  if v_days >= p_plan.duration_days then
    return p_plan.depreciable_amount;
  end if;
  if p_plan.method = 'LINEAR' then
    return round(p_plan.depreciable_amount::numeric * v_days / p_plan.duration_days);
  end if;
  v_rate := case when p_plan.life_months < 60 then 1.5 when p_plan.life_months <= 72 then 2 else 2.5 end / (p_plan.life_months * 30);
  while v_days > 0 loop
    v_step := least(app.day_rank(make_date(extract(year from v_from)::int, 12, 31)) - app.day_rank(v_from) + 1, v_days);
    v_rest := v_rest - v_rest * greatest(v_rate, 1.0 / v_left) * v_step;
    v_left := v_left - v_step;
    v_days := v_days - v_step;
    v_from := make_date(extract(year from v_from)::int + 1, 1, 1);
  end loop;
  return round(p_plan.depreciable_amount - v_rest);
end;
$$;

-- Premier plan d'une fiche en service ; from_date vide si elle ne s'amortit pas (encore).
create or replace function app.first_asset_plan(p_asset public.assets)
returns public.asset_plans
language plpgsql
stable
set search_path = ''
as $$
declare
  v_plan  public.asset_plans;
  v_start date := case when p_asset.method = 'DECLINING' then date_trunc('month', p_asset.in_service_date)::date else p_asset.in_service_date end;
begin
  if p_asset.method = 'NONE' or p_asset.in_service_date is null then
    return v_plan;
  end if;
  v_plan.organization_id := p_asset.organization_id;
  v_plan.facility_id := p_asset.facility_id;
  v_plan.asset_id := p_asset.id;
  v_plan.plan_number := 1;
  v_plan.method := p_asset.method;
  v_plan.life_months := p_asset.life_months;
  v_plan.residual_value := p_asset.residual_value;
  v_plan.opening_accumulated := p_asset.opening_accumulated;
  v_plan.depreciable_amount := p_asset.cost - p_asset.residual_value - p_asset.opening_accumulated;
  v_plan.from_date := v_start;
  v_plan.duration_days := p_asset.life_months * 30;
  if p_asset.opening_date >= v_start then
    v_plan.from_date := p_asset.opening_date + 1;
    v_plan.duration_days := v_plan.duration_days - (app.day_rank(p_asset.opening_date) - app.day_rank(v_start) + 1);
    if v_plan.duration_days <= 0 then
      if v_plan.depreciable_amount > 0 then
        raise exception 'La durée de « % » est finie au %, mais il reste % FCFA à amortir : corrigez la durée ou l''amortissement déjà passé.',
          p_asset.name, to_char(p_asset.opening_date, 'DD/MM/YYYY'), app.fcfa(v_plan.depreciable_amount) using errcode = '22023';
      end if;
      v_plan.duration_days := 1;
    end if;
  end if;
  return v_plan;
end;
$$;

-- Cumul visé à une date, selon le dernier plan décidé qui est commencé (après une sortie annulée, il peut commencer avant le précédent). p_plans : plans en vigueur.
create or replace function app.plans_accumulated(p_plans public.asset_plans[], p_opening bigint, p_date date)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select coalesce((select x.opening_accumulated + app.plan_depreciation(x, p_date)
                   from unnest(p_plans) x where x.from_date <= p_date order by x.plan_number desc limit 1), p_opening)
$$;

create or replace function app.asset_accumulated(p_asset_id uuid, p_date date)
returns bigint
language sql
stable
set search_path = ''
as $$
  select app.plans_accumulated(array(select p from public.asset_plans p where p.asset_id = a.id and p.status = 'ACTIVE'),
                               a.opening_accumulated, p_date)
  from public.assets a where a.id = p_asset_id
$$;

-- Cumul déjà passé (avec celui d'avant SIGAP), et jusqu'à quel jour : une dotation entièrement reprise ne compte plus.
create or replace function app.asset_booked(p_asset_id uuid)
returns table (accumulated bigint, booked_to date)
language sql
stable
set search_path = ''
as $$
  select a.opening_accumulated + coalesce(sum(x.amount), 0)::bigint, max(x.depreciated_to) filter (where x.amount <> 0)
  from public.assets a
  left join lateral (
    select d.depreciated_to, sum(l.amount) as amount
    from public.asset_depreciation_lines l join public.asset_depreciations d on d.id = l.depreciation_id
    where l.asset_id = a.id group by d.depreciated_to) x on true
  where a.id = p_asset_id group by a.opening_accumulated
$$;

-- Dotation d'un seul bien, positive ou négative.
create or replace function app.insert_asset_depreciation(p_asset public.assets, p_date date, p_amount bigint)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_amount = 0 then
    return;
  end if;
  insert into public.asset_depreciations (organization_id, facility_id, depreciated_to)
  values (p_asset.organization_id, p_asset.facility_id, p_date) returning id into v_id;
  insert into public.asset_depreciation_lines (organization_id, facility_id, depreciation_id, asset_id, amount)
  values (p_asset.organization_id, p_asset.facility_id, v_id, p_asset.id, p_amount);
end;
$$;

-- Reprend ce qui a été amorti après p_after (tout, si vide), chaque dotation à sa propre date : chaque mois et chaque année
-- retrouvent leur vrai montant. Un mois clos se corrige dans le premier mois ouvert, comme toute écriture.
create or replace function app.take_back_depreciation(p_asset public.assets, p_after date)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_month record;
begin
  for v_month in
    select d.depreciated_to, sum(l.amount)::bigint as amount
    from public.asset_depreciation_lines l join public.asset_depreciations d on d.id = l.depreciation_id
    where l.asset_id = p_asset.id and (p_after is null or d.depreciated_to > p_after) group by d.depreciated_to order by d.depreciated_to
  loop
    perform app.insert_asset_depreciation(p_asset, v_month.depreciated_to, -v_month.amount);
  end loop;
end;
$$;

-- Calcule les dotations des mois finis et encore ouverts. Une fiche validée après coup y entre toute seule : un mois peut
-- donc avoir plusieurs dotations. Comptabilité déjà verrouillée.
create or replace function app.prepare_depreciations(p_org uuid, p_facility_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_month    record;
  v_facility record;
  v_id       uuid;
begin
  for v_month in
    select p.end_date from public.accounting_periods p
    where p.organization_id = p_org and p.status = 'OPEN' and p.end_date < app.org_today(p_org) order by p.start_date
  loop
    for v_facility in
      select x.facility_id, array_agg(x.id) as ids, array_agg(x.amount) as amounts
      from (
        select a.id, a.facility_id, app.asset_accumulated(a.id, v_month.end_date) - b.accumulated as amount
        from public.assets a cross join lateral app.asset_booked(a.id) b
        where a.organization_id = p_org and a.status = 'ACTIVE' and a.method <> 'NONE' and a.in_service_date <= v_month.end_date
          and (p_facility_id is null or a.facility_id = p_facility_id)
          -- Dans l'ordre : un mois resté ouvert ne reprend pas ce qu'un mois suivant contient déjà.
          and (b.booked_to is null or b.booked_to <= v_month.end_date)
          and (a.opening_date is null or a.opening_date <= v_month.end_date)
      ) x
      where x.amount <> 0 group by x.facility_id
    loop
      insert into public.asset_depreciations (organization_id, facility_id, depreciated_to)
      values (p_org, v_facility.facility_id, v_month.end_date) returning id into v_id;
      insert into public.asset_depreciation_lines (organization_id, facility_id, depreciation_id, asset_id, amount)
      select p_org, v_facility.facility_id, v_id, x.id, x.amount from unnest(v_facility.ids, v_facility.amounts) x (id, amount);
    end loop;
  end loop;
end;
$$;

-- Comme avant ; les dotations se calculent d'abord.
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
  perform app.prepare_depreciations(p_org, p_facility_id);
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

-- -----------------------------------------------------------------------------
-- Passage en comptabilité
-- -----------------------------------------------------------------------------
alter table public.accounting_entries drop constraint accounting_entries_source_type_check;
alter table public.accounting_entries add constraint accounting_entries_source_type_check
  check (source_type in ('INVOICE', 'PAYMENT', 'WAIVER', 'CASH_SESSION', 'SUPPLIER_INVOICE', 'SUPPLIER_PAYMENT', 'INSURER_SETTLEMENT', 'FUNDS_TRANSFER',
                         'YEAR_RESULT', 'DEPRECIATION', 'ASSET_DISPOSAL'));

alter function app.accounting_sources(uuid) rename to accounting_treasury_sources;
create function app.accounting_sources(p_org uuid)
returns table (facility_id uuid, source_type text, source_id uuid, source_event text, operation_date date, reference text, amount bigint,
               needs_account boolean, rank int)
language sql
stable
set search_path = ''
as $$
  select * from app.accounting_treasury_sources(p_org)
  union all
  select d.facility_id, 'DEPRECIATION', d.id, 'POST', d.depreciated_to, 'AMORT-' || to_char(d.depreciated_to, 'YYYY-MM'),
         (select abs(sum(l.amount)) from public.asset_depreciation_lines l where l.depreciation_id = d.id)::bigint, false, 9
  from public.asset_depreciations d
  where d.organization_id = p_org
    and not exists (select 1 from public.accounting_entries e where e.source_type = 'DEPRECIATION' and e.source_id = d.id and e.source_event = 'POST')
  union all
  select s.facility_id, 'ASSET_DISPOSAL', s.id, 'POST', s.disposal_date, s.disposal_number::text, s.cost, false, 10
  from public.asset_disposals s
  where s.organization_id = p_org and s.status = 'CONFIRMED'
    and not exists (select 1 from public.accounting_entries e where e.source_type = 'ASSET_DISPOSAL' and e.source_id = s.id and e.source_event = 'POST')
  union all
  -- À la date de la sortie (ou au premier mois ouvert) : une année pas encore close ne garde pas une fausse perte.
  select s.facility_id, 'ASSET_DISPOSAL', s.id, 'CANCEL', e.entry_date, s.disposal_number::text, s.cost, false, 11
  from public.asset_disposals s
  join public.accounting_entries e on e.source_type = 'ASSET_DISPOSAL' and e.source_id = s.id and e.source_event = 'POST' and e.reversed_by_entry_id is null
  where s.organization_id = p_org and s.status = 'CANCELLED'
$$;

alter function app.post_source(uuid, text, uuid, text, date, jsonb) rename to post_treasury_source;

-- Facture qui contient des immobilisations (ou une avance sur immobilisation, 25) : leur part est due sur 481 et leur TVA récupérée va en 4451.
create or replace function app.post_asset_invoice(p_org uuid, p_id uuid, p_date date, p_charges jsonb)
returns public.accounting_entries
language plpgsql
set search_path = ''
as $$
declare
  v_bill     public.supplier_invoices;
  v_vat      bigint;
  v_assets   numeric;
  v_charges  numeric;
  v_due      bigint;
  v_vat_due  bigint;
  v_supplier uuid := app.mapped_account(p_org, 'SUPPLIERS');
  v_account  uuid := app.mapped_account(p_org, 'ASSET_SUPPLIERS');
  v_entry    public.accounting_entries;
begin
  select f.* into v_bill from public.supplier_invoices f where f.id = p_id for share;
  if v_bill.status <> 'APPROVED' then
    raise exception 'La facture % n''a plus son bon à payer.', v_bill.invoice_number using errcode = '40001';
  end if;
  select sum((l.value ->> 'debit')::bigint) filter (where a.account_number ~ '^2[1-5]'), sum((l.value ->> 'debit')::bigint) into v_assets, v_charges
  from jsonb_array_elements(p_charges) l (value) join public.accounting_accounts a on a.id = (l.value ->> 'account_id')::uuid;
  select app.supplier_invoice_vat(v_bill, s.recover_vat) into v_vat from public.accounting_settings s where s.organization_id = p_org;
  v_vat_due := round(v_vat * v_assets / v_charges);
  -- Un paiement déjà passé l'a été sur le compte ordinaire : la facture entière y reste, pour se solder.
  v_due := case when v_account = v_supplier or exists (
                  select 1 from public.supplier_payment_lines l
                  join public.supplier_payments p on p.id = l.supplier_payment_id and p.status = 'PAID'
                  join public.accounting_entries e on e.source_type = 'SUPPLIER_PAYMENT' and e.source_id = p.id and e.source_event = 'POST'
                  where l.supplier_invoice_id = p_id) then 0
                else round(v_bill.total_amount * v_assets / v_charges) end;
  v_entry := app.insert_entry(p_org, v_bill.facility_id, 'AC', p_date, v_bill.invoice_date, v_bill.invoice_number,
    left('Facture ' || v_bill.supplier_reference || ', ' || v_bill.supplier_name, 200),
    p_charges || jsonb_build_array(
      case when v_vat_due > 0 then jsonb_build_object('account_id', app.mapped_account(p_org, 'VAT_ASSETS'), 'debit', v_vat_due) else '{}'::jsonb end,
      case when v_vat > v_vat_due then jsonb_build_object('account_id', app.mapped_account(p_org, 'VAT_DEDUCTIBLE'), 'debit', v_vat - v_vat_due) else '{}'::jsonb end,
      case when v_bill.aib_amount > 0 then jsonb_build_object('account_id', app.mapped_account(p_org, 'AIB'), 'debit', v_bill.aib_amount::bigint) else '{}'::jsonb end,
      case when v_due > 0 then jsonb_build_object('account_id', v_account, 'auxiliary_id', v_bill.supplier_id, 'credit', v_due) else '{}'::jsonb end,
      jsonb_build_object('account_id', v_supplier, 'auxiliary_id', v_bill.supplier_id, 'credit', v_bill.total_amount::bigint - v_due)),
    'AUTO', 'POSTED', 'SUPPLIER_INVOICE', p_id, 'POST', null, null, null);
  if v_due > 0 then
    insert into public.supplier_invoice_asset_dues (organization_id, supplier_invoice_id, account_id, amount) values (p_org, p_id, v_account, v_due);
  end if;
  return v_entry;
end;
$$;

-- Paiement de factures dues en partie sur 481 : chaque facture se solde sur ses deux comptes dans la même proportion, et le
-- dernier paiement prend le reste au franc près.
create or replace function app.post_asset_payment(p_org uuid, p_id uuid, p_date date, p_operation_date date)
returns public.accounting_entries
language plpgsql
set search_path = ''
as $$
declare
  v_payment public.supplier_payments;
  v_account uuid;
  v_dues    jsonb;
  v_total   bigint;
begin
  select p.* into v_payment from public.supplier_payments p where p.id = p_id for share;
  if v_payment.status <> 'PAID' then
    raise exception 'Le paiement % vient d''être annulé.', v_payment.payment_number using errcode = '40001';
  end if;
  insert into public.supplier_invoice_asset_dues (organization_id, supplier_invoice_id, supplier_payment_id, account_id, amount)
  select p_org, x.supplier_invoice_id, p_id, x.account_id, x.amount
  from (
    select l.supplier_invoice_id, d.account_id,
           -- Part soldée visée après ce paiement, moins celle déjà soldée : le dernier paiement tombe juste.
           least(l.amount, greatest(0, round(d.amount * (paid.total + l.amount) / f.total_amount) - paid.due)) as amount
    from public.supplier_payment_lines l
    join public.supplier_invoices f on f.id = l.supplier_invoice_id
    join public.supplier_invoice_asset_dues d on d.supplier_invoice_id = f.id and d.supplier_payment_id is null
    -- Ce que les paiements déjà passés, et pas annulés, ont soldé.
    cross join lateral (
      select coalesce(sum(o.amount), 0) as total, coalesce(sum(od.amount), 0) as due
      from public.supplier_payment_lines o
      join public.supplier_payments op on op.id = o.supplier_payment_id and op.status = 'PAID'
      join public.accounting_entries e on e.source_type = 'SUPPLIER_PAYMENT' and e.source_id = op.id and e.source_event = 'POST'
      left join public.supplier_invoice_asset_dues od on od.supplier_invoice_id = f.id and od.supplier_payment_id = op.id
      where o.supplier_invoice_id = f.id) paid
    where l.supplier_payment_id = p_id
  ) x
  where x.amount > 0;
  select jsonb_agg(jsonb_build_object('account_id', x.account_id, 'auxiliary_id', v_payment.supplier_id, 'debit', x.amount)), sum(x.amount) into v_dues, v_total
  from (select d.account_id, sum(d.amount)::bigint as amount from public.supplier_invoice_asset_dues d where d.supplier_payment_id = p_id group by d.account_id) x;
  v_account := coalesce(v_payment.treasury_account_id, app.cash_account(p_org));
  return app.insert_entry(p_org, v_payment.facility_id,
    (select case when a.account_number ~ '^5[1-4]' then 'BQ' when a.account_number ~ '^57' then 'CA' else 'MM' end
     from public.accounting_accounts a where a.id = v_account),
    p_date, p_operation_date, v_payment.payment_number,
    left('Paiement ' || case v_payment.method when 'CASH' then 'en espèces' when 'CHEQUE' then 'par chèque ' || v_payment.reference
                          when 'TRANSFER' then 'par virement ' || v_payment.reference else 'par mobile money ' || v_payment.reference end
         || ', ' || v_payment.supplier_name, 200),
    coalesce(v_dues, '[]'::jsonb) || jsonb_build_array(
      jsonb_build_object('account_id', app.mapped_account(p_org, 'SUPPLIERS'), 'auxiliary_id', v_payment.supplier_id,
                         'debit', v_payment.amount - coalesce(v_total, 0)),
      case when v_payment.fees > 0 then jsonb_build_object('account_id', app.mapped_account(p_org, 'BANK_FEES'), 'debit', v_payment.fees) else '{}'::jsonb end,
      jsonb_build_object('account_id', v_account, 'credit', v_payment.amount + v_payment.fees)),
    'AUTO', 'POSTED', 'SUPPLIER_PAYMENT', p_id, 'POST', null, null, null);
end;
$$;

create function app.post_source(p_org uuid, p_type text, p_id uuid, p_event text, p_operation_date date, p_charges jsonb)
returns public.accounting_entries
language plpgsql
set search_path = ''
as $$
declare
  v_date     date := app.accounting_open_date(p_org, p_operation_date);
  v_run      public.asset_depreciations;
  v_disposal public.asset_disposals;
  v_asset    public.assets;
begin
  if p_event <> 'POST' or v_date is null then
    return app.post_treasury_source(p_org, p_type, p_id, p_event, p_operation_date, p_charges);
  end if;
  if p_type = 'SUPPLIER_INVOICE' and exists (
       select 1 from jsonb_array_elements(p_charges) l (value) join public.accounting_accounts a on a.id = (l.value ->> 'account_id')::uuid
       where a.account_number ~ '^2[1-5]' and l.value ? 'debit') then
    return app.post_asset_invoice(p_org, p_id, v_date, p_charges);
  elsif p_type = 'SUPPLIER_PAYMENT' and exists (
       select 1 from public.supplier_payment_lines l join public.supplier_invoice_asset_dues d on d.supplier_invoice_id = l.supplier_invoice_id
       where l.supplier_payment_id = p_id and d.supplier_payment_id is null) then
    return app.post_asset_payment(p_org, p_id, v_date, p_operation_date);
  elsif p_type = 'DEPRECIATION' then
    select d.* into v_run from public.asset_depreciations d where d.id = p_id;
    return app.insert_entry(p_org, v_run.facility_id, 'OD', v_date, p_operation_date, 'AMORT-' || to_char(v_run.depreciated_to, 'YYYY-MM'),
      'Amortissements au ' || to_char(v_run.depreciated_to, 'DD/MM/YYYY'),
      -- Dotations d'un côté, reprises de l'autre : elles ne se compensent pas.
      (with sums as (
         select a.depreciation_account_id as account_id, c.account_number as number, l.amount > 0 as is_charge, abs(sum(l.amount))::bigint as amount
         from public.asset_depreciation_lines l
         join public.assets a on a.id = l.asset_id
         join public.accounting_accounts c on c.id = a.depreciation_account_id
         where l.depreciation_id = p_id group by a.depreciation_account_id, c.account_number, l.amount > 0
       ), entry_lines as (
         select 1 as n, null::text as number,
                jsonb_build_object('account_id', app.mapped_account(p_org, 'DEPRECIATION'), case when s.is_charge then 'debit' else 'credit' end, sum(s.amount)) as line
         from sums s group by s.is_charge
         union all
         select 2, s.number, jsonb_build_object('account_id', s.account_id, case when s.is_charge then 'credit' else 'debit' end, s.amount) from sums s
       )
       select jsonb_agg(z.line order by z.n, z.number) from entry_lines z),
      'AUTO', 'POSTED', p_type, p_id, p_event, null, null, null);
  elsif p_type = 'ASSET_DISPOSAL' then
    select s.* into v_disposal from public.asset_disposals s where s.id = p_id for share;
    if v_disposal.status <> 'CONFIRMED' then
      raise exception 'La sortie % vient d''être annulée.', v_disposal.disposal_number using errcode = '40001';
    end if;
    select a.* into v_asset from public.assets a where a.id = v_disposal.asset_id;
    return app.insert_entry(p_org, v_disposal.facility_id, 'OD', v_date, p_operation_date, v_disposal.disposal_number,
      left(case v_disposal.disposal_type when 'SALE' then 'Vente' when 'SCRAP' then 'Mise au rebut' when 'LOSS' then 'Perte ou vol' else 'Don' end
           || ' de ' || v_asset.asset_number || ', ' || v_asset.name || coalesce(' à ' || v_disposal.buyer, ''), 200),
      jsonb_build_array(
        case when v_disposal.accumulated > 0 then jsonb_build_object('account_id', v_asset.depreciation_account_id, 'debit', v_disposal.accumulated)
             else '{}'::jsonb end,
        jsonb_build_object('account_id', app.mapped_account(p_org, 'DISPOSAL_VALUE'), 'debit', v_disposal.cost - v_disposal.accumulated),
        jsonb_build_object('account_id', v_asset.asset_account_id, 'credit', v_disposal.cost))
      || case when v_disposal.price > 0 then jsonb_build_array(
           jsonb_build_object('account_id', app.mapped_account(p_org, 'DISPOSAL_RECEIVABLE'), 'debit', v_disposal.price),
           jsonb_build_object('account_id', app.mapped_account(p_org, 'DISPOSAL_PROCEEDS'), 'credit', v_disposal.price)) else '[]'::jsonb end,
      'AUTO', 'POSTED', p_type, p_id, p_event, null, null, null);
  end if;
  return app.post_treasury_source(p_org, p_type, p_id, p_event, p_operation_date, p_charges);
end;
$$;

do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace
             and p.proname in ('guard_asset', 'guard_asset_history', 'guard_asset_purchase', 'guard_asset_sources', 'guard_asset_account', 'accounting_mapping_rule', 'install_assets',
                               'install_assets_on_start', 'day_rank', 'plan_depreciation', 'first_asset_plan', 'plans_accumulated', 'asset_accumulated',
                               'asset_booked', 'insert_asset_depreciation', 'take_back_depreciation', 'prepare_depreciations', 'run_posting', 'accounting_sources',
                               'accounting_treasury_sources', 'post_source', 'post_treasury_source', 'post_asset_invoice', 'post_asset_payment') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end;
$$;
