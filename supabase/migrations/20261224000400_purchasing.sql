-- =============================================================================
-- Achats et fournisseurs (1re tranche : la base) — note de conception du 24/12/2026.
-- Parcours : demande d'achat (DA) → validation → devis → bon de commande (BC) → réception.
-- La facture du fournisseur viendra dans une tranche suivante, le paiement avec la comptabilité.
--   * Une demande porte SOIT des produits de santé (kind HEALTH : produits de la pharmacie, demandés
--     par le pharmacien), SOIT autre chose (kind GENERAL : fournitures, matériel, entretien, en texte).
--   * Une commande de produits de santé se reçoit par la pharmacie (record_pharmacy_receipt : lots,
--     péremptions, stock) ; les autres par un bon de réception BR. Rien n'est doublé.
--   * Séparation des tâches : personne ne valide sa demande ni une commande qu'il a passée ;
--     celui qui a validé une demande ne la commande pas ; celui qui commande ne reçoit pas.
--   * Un seul référentiel de fournisseurs : pharmacy_suppliers. L'agrément du pharmacien reste
--     exigé pour les produits de santé ; les autres fournisseurs sont gérés par les achats.
-- L'avancement d'une commande (reçue en partie, en totalité) se CALCULE à partir des réceptions
-- non annulées : il n'est jamais saisi. Montants en FCFA entiers. Écriture par les fonctions
-- seulement ; les événements purchasing.* ne portent que des identifiants et des statuts.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Droits et rôle ACHETEUR (responsable des achats)
-- -----------------------------------------------------------------------------
insert into public.permissions (code, module, action, description) values
  ('purchasing.view',             'purchasing', 'view',             'Consulter toutes les demandes d''achat, les devis et les commandes'),
  ('purchasing.request',          'purchasing', 'request',          'Demander un achat et suivre ses demandes'),
  ('purchasing.approve',          'purchasing', 'approve',          'Valider les demandes d''achat (finances)'),
  ('purchasing.approve_high',     'purchasing', 'approve_high',     'Valider les demandes d''achat (direction ; obligatoire à partir du seuil)'),
  ('purchasing.order',            'purchasing', 'order',            'Noter les devis et passer les commandes'),
  ('purchasing.receive',          'purchasing', 'receive',          'Noter les livraisons hors pharmacie à la place du demandeur'),
  ('purchasing.manage_suppliers', 'purchasing', 'manage_suppliers', 'Gérer les fournisseurs hors pharmacie et les délais de paiement'),
  ('purchasing.manage_settings',  'purchasing', 'manage_settings',  'Régler le seuil de double validation et les règles des achats');

insert into public.roles (code, name, description, is_active) values
  ('ACHETEUR', 'Responsable des achats', 'Fournisseurs, devis et commandes', true);

-- Le seuil protège du pouvoir d'un seul valideur : c'est le directeur, pas les finances, qui le règle.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('ACHETEUR',            array['purchasing.view', 'purchasing.order', 'purchasing.manage_suppliers']),
  ('DIRECTEUR_FINANCIER', array['purchasing.view', 'purchasing.approve']),
  ('DIRECTEUR',           array['purchasing.view', 'purchasing.approve_high', 'purchasing.request', 'purchasing.manage_settings']),
  ('COMPTABLE',           array['purchasing.view']),
  ('AUDITEUR',            array['purchasing.view']),
  ('AGENT_ACCUEIL',       array['purchasing.request', 'purchasing.receive']),
  ('ADMIN_SYSTEME',       array['purchasing.request']),
  ('PHARMACIEN',          array['purchasing.request']),
  ('LABORANTIN',          array['purchasing.request']),
  ('RADIOLOGUE',          array['purchasing.request']),
  ('MANIPULATEUR_RADIO',  array['purchasing.request']),
  ('INFIRMIER',           array['purchasing.request']),
  ('SAGE_FEMME',          array['purchasing.request']),
  ('GYNECOLOGUE',         array['purchasing.request']),
  ('MEDECIN_GENERALISTE', array['purchasing.request']),
  ('MEDECIN_CHEF',        array['purchasing.request']),
  ('CHIRURGIEN',          array['purchasing.request']),
  ('ANESTHESISTE',        array['purchasing.request']),
  ('URGENTISTE',          array['purchasing.request'])
) as v (role_code, perms)
join public.roles r on r.code = v.role_code
cross join lateral unnest(v.perms) as perm (code)
join public.permissions p on p.code = perm.code;

comment on table public.roles is 'Référentiel des rôles (22 rôles, 20 actifs).';

-- -----------------------------------------------------------------------------
-- Fournisseurs : le référentiel de la pharmacie sert à toute la clinique
-- -----------------------------------------------------------------------------
alter table public.pharmacy_suppliers
  add column supplies_health_products boolean not null default true,
  -- Délai de paiement accordé, en jours après la facture (0 = comptant ; vide = non précisé).
  add column payment_days integer check (payment_days between 0 and 365);
comment on column public.pharmacy_suppliers.supplies_health_products is
  'Vrai : fournisseur de produits de santé, agréé par le pharmacien. Faux : autres achats, géré par les achats.';
comment on table public.pharmacy_suppliers is
  'Fournisseurs de la clinique ; pour les produits de santé, seul un fournisseur agréé par le pharmacien (justificatif valable) peut livrer.';

-- Le justificatif d'habilitation n'est exigé que pour les produits de santé.
alter table public.pharmacy_suppliers drop constraint pharmacy_suppliers_approved_has_authorization;
alter table public.pharmacy_suppliers add constraint pharmacy_suppliers_approved_has_authorization
  check (status <> 'APPROVED'
         or (approved_by is not null
             and (not supplies_health_products
                  or (authorization_reference is not null and authorization_expires_on is not null))));

-- La pharmacie ne reçoit jamais d'un fournisseur « autres achats », quel que soit le chemin.
create or replace function app.check_pharmacy_receipt_supplier()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.pharmacy_suppliers s
                 where s.id = new.supplier_id and s.supplies_health_products) then
    raise exception 'Ce fournisseur ne livre pas de produits de santé : le pharmacien doit d''abord l''ajouter à ses fournisseurs et l''agréer.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.check_pharmacy_receipt_supplier() from public;
create trigger check_supplier before insert on public.pharmacy_receipts
  for each row execute function app.check_pharmacy_receipt_supplier();

-- save_pharmacy_supplier : la même qu'avant (migration 20261218000100), mais le pharmacien ne touche
-- pas à la fiche d'un fournisseur tenu par les achats (il lèverait une suspension) : il l'ajoute
-- d'abord à sa liste avec add_health_supplier.
create or replace function public.save_pharmacy_supplier(
  p_id                       uuid,
  p_name                     text,
  p_supplier_type            text,
  p_status                   text,
  p_authorization_reference  text default null,
  p_authorization_expires_on date default null,
  p_status_reason            text default null,
  p_tax_id                   text default null,
  p_address                  text default null,
  p_phone                    text default null,
  p_email                    text default null,
  p_contact_name             text default null,
  p_contact_phone            text default null,
  p_notes                    text default null,
  p_expected_updated_at      timestamptz default null
)
returns public.pharmacy_suppliers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.check_pharmacy_catalog_right();
  v_row    public.pharmacy_suppliers;
  v_name   text := app.optional_text(p_name, 150, 'Raison sociale');
  v_auth   text := app.optional_text(p_authorization_reference, 100, 'Justificatif d''habilitation');
  v_reason text := app.optional_text(p_status_reason, 300, 'Motif');
  v_email  text := app.optional_text(p_email, 150, 'Courriel');
  v_old_status text;
begin
  if v_name is null then
    raise exception 'Raison sociale : obligatoire.' using errcode = '22023';
  end if;
  if p_supplier_type is null or p_supplier_type not in ('WHOLESALER', 'MANUFACTURER', 'CENTRAL_PURCHASING', 'OTHER') then
    raise exception 'Catégorie : grossiste-répartiteur, fabricant, centrale d''achat ou autre.' using errcode = '22023';
  end if;
  if p_status is null or p_status not in ('APPROVED', 'PENDING', 'SUSPENDED') then
    raise exception 'Statut : agréé, en attente de justificatif ou suspendu.' using errcode = '22023';
  end if;
  if p_status = 'APPROVED' and v_auth is null then
    raise exception 'Un fournisseur agréé a un justificatif d''habilitation (numéro d''agrément ou d''autorisation).'
      using errcode = '22023';
  end if;
  if p_status = 'APPROVED' and p_authorization_expires_on is null then
    raise exception 'Indiquez jusqu''à quand le justificatif d''habilitation est valable.' using errcode = '22023';
  end if;
  if p_status = 'APPROVED' and p_authorization_expires_on < app.org_today(v_org) then
    raise exception 'Le justificatif d''habilitation a expiré le % : il ne permet pas d''agréer ce fournisseur.',
      to_char(p_authorization_expires_on, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  if p_status = 'SUSPENDED' and v_reason is null then
    raise exception 'Indiquez pourquoi ce fournisseur est suspendu.' using errcode = '22023';
  end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Courriel invalide.' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.pharmacy_suppliers (organization_id, name, supplier_type, tax_id, address, phone, email,
                                           contact_name, contact_phone, authorization_reference,
                                           authorization_expires_on, status, status_reason, approved_by, approved_at,
                                           notes)
    values (v_org, v_name, p_supplier_type, app.optional_text(p_tax_id, 30, 'Numéro IFU'),
            app.optional_text(p_address, 300, 'Adresse'), app.optional_text(p_phone, 30, 'Téléphone'), v_email,
            app.optional_text(p_contact_name, 150, 'Représentant'),
            app.optional_text(p_contact_phone, 30, 'Téléphone du représentant'), v_auth, p_authorization_expires_on,
            p_status, v_reason, case when p_status = 'APPROVED' then auth.uid() end,
            case when p_status = 'APPROVED' then now() end, app.optional_text(p_notes, 500, 'Remarques'))
    returning * into v_row;
    perform app.emit_event('pharmacy.supplier_status_changed', 'pharmacy_supplier', v_row.id, null,
                           jsonb_build_object('status', v_row.status), v_org);
  else
    select s.* into v_row from public.pharmacy_suppliers s where s.id = p_id and s.organization_id = v_org for update;
    if not found then
      raise exception 'Ce fournisseur est introuvable.' using errcode = 'P0002';
    end if;
    if not v_row.supplies_health_products then
      raise exception 'Ce fournisseur est tenu par les achats : ajoutez-le d''abord aux fournisseurs de la pharmacie.'
        using errcode = '42501';
    end if;
    if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
      raise exception 'Ce fournisseur a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
    end if;
    v_old_status := v_row.status;
    update public.pharmacy_suppliers
       set name = v_name, supplier_type = p_supplier_type, tax_id = app.optional_text(p_tax_id, 30, 'Numéro IFU'),
           address = app.optional_text(p_address, 300, 'Adresse'), phone = app.optional_text(p_phone, 30, 'Téléphone'),
           email = v_email, contact_name = app.optional_text(p_contact_name, 150, 'Représentant'),
           contact_phone = app.optional_text(p_contact_phone, 30, 'Téléphone du représentant'),
           authorization_reference = v_auth, authorization_expires_on = p_authorization_expires_on,
           status = p_status, status_reason = v_reason, notes = app.optional_text(p_notes, 500, 'Remarques'),
           -- Un nouvel agrément (ou un nouveau justificatif) est signé par celui qui le donne.
           approved_by = case when p_status <> 'APPROVED' then null
                              when status <> 'APPROVED' or authorization_reference is distinct from v_auth
                                   or authorization_expires_on is distinct from p_authorization_expires_on
                                then auth.uid() else approved_by end,
           approved_at = case when p_status <> 'APPROVED' then null
                              when status <> 'APPROVED' or authorization_reference is distinct from v_auth
                                   or authorization_expires_on is distinct from p_authorization_expires_on
                                then now() else approved_at end
     where id = p_id
    returning * into v_row;
    if v_row.status <> v_old_status then
      perform app.emit_event('pharmacy.supplier_status_changed', 'pharmacy_supplier', v_row.id, null,
                             jsonb_build_object('status', v_row.status), v_org);
    end if;
  end if;
  return v_row;
exception when unique_violation then
  if exists (select 1 from public.pharmacy_suppliers s
             where s.organization_id = v_org and lower(s.name) = lower(v_name) and not s.supplies_health_products) then
    raise exception 'Ce fournisseur existe déjà pour les autres achats : ajoutez-le aux fournisseurs de la pharmacie.'
      using errcode = '23505';
  end if;
  raise exception 'Un fournisseur porte déjà ce nom.' using errcode = '23505';
end;
$$;

-- -----------------------------------------------------------------------------
-- Paramètres (par organisation)
-- -----------------------------------------------------------------------------
create table public.purchasing_settings (
  id                      uuid          not null default gen_random_uuid() unique,
  organization_id         uuid          primary key references public.organizations (id),
  -- À partir de ce montant : validation du directeur EN PLUS des finances, et devis à comparer.
  high_value_threshold    numeric(18,2) not null default 500000 check (high_value_threshold between 0 and 1000000000),
  -- Dépassement toléré entre le montant validé et le montant commandé, en %.
  order_tolerance_percent integer       not null default 10 check (order_tolerance_percent between 0 and 100),
  -- Nombre de devis attendus à partir du seuil (sinon : une raison écrite).
  quotes_required         integer       not null default 3 check (quotes_required between 1 and 10),
  updated_at              timestamptz   not null default now(),
  updated_by              uuid
);
comment on table public.purchasing_settings is
  'Règles des achats d''une organisation : seuil de double validation, tolérance, nombre de devis.';

-- -----------------------------------------------------------------------------
-- Demandes d'achat
-- -----------------------------------------------------------------------------
create table public.purchase_requests (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid          not null references public.organizations (id),
  facility_id     uuid          not null,
  request_number  varchar(30)   not null,
  -- HEALTH produits de santé (référentiel de la pharmacie) ; GENERAL autres achats.
  kind            varchar(10)   not null check (kind in ('HEALTH', 'GENERAL')),
  service_id      uuid          references public.services (id),
  reason          varchar(500)  not null check (btrim(reason) <> ''),
  priority        varchar(10)   not null default 'NORMAL' check (priority in ('NORMAL', 'URGENT')),
  needed_by       date,
  -- Somme des lignes, taxes comprises : estimée, puis figée à la validation.
  estimated_total numeric(18,2) not null check (estimated_total >= 0),
  -- SUBMITTED à valider ; CHANGES_REQUESTED renvoyée au demandeur ; APPROVED validée, à commander ;
  -- REFUSED refusée ; CANCELLED retirée par le demandeur ; CLOSED close par les achats (le reste
  -- ne sera pas commandé).
  status          varchar(20)   not null default 'SUBMITTED'
                    check (status in ('SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED', 'REFUSED', 'CANCELLED', 'CLOSED')),
  -- Numéro de la version soumise : une modification annule les validations déjà données.
  round           integer       not null default 1 check (round >= 1),
  -- Seuil de double validation en vigueur à la soumission : le changer ensuite ne joue que sur
  -- les demandes suivantes.
  approval_threshold numeric(18,2) not null check (approval_threshold >= 0),
  requested_by    uuid          not null references public.profiles (id),
  requested_at    timestamptz   not null default now(),
  approved_at     timestamptz,
  ended_at        timestamptz,
  ended_by        uuid          references public.profiles (id),
  end_reason      varchar(300),
  submission_id   uuid,
  created_at      timestamptz   not null default now(),
  created_by      uuid          default auth.uid(),
  updated_at      timestamptz   not null default now(),
  updated_by      uuid,
  constraint purchase_requests_number_unique unique (organization_id, request_number),
  constraint purchase_requests_submission_unique unique (organization_id, submission_id),
  constraint purchase_requests_same_facility unique (id, facility_id),
  constraint purchase_requests_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint purchase_requests_approved check (status <> 'APPROVED' or approved_at is not null),
  constraint purchase_requests_ended
    check ((status in ('CANCELLED', 'CLOSED')) = (num_nonnulls(ended_at, ended_by, end_reason) = 3))
);
comment on table public.purchase_requests is 'Demandes d''achat (DA) des services, avant toute commande.';
create index purchase_requests_facility_idx on public.purchase_requests (facility_id, status, requested_at desc);
create index purchase_requests_requester_idx on public.purchase_requests (requested_by, requested_at desc);

create table public.purchase_request_items (
  id                   uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  facility_id uuid not null,
  purchase_request_id  uuid          not null references public.purchase_requests (id),
  line_number          integer       not null check (line_number >= 1),
  product_id           uuid          references public.pharmacy_products (id),
  description          varchar(200)  not null check (btrim(description) <> ''),
  -- Unité d'achat (boîte de 100, carton, pièce…) et nombre d'unités de stock qu'elle contient.
  unit_label           varchar(30)   not null check (btrim(unit_label) <> ''),
  units_per_unit       integer       not null default 1 check (units_per_unit between 1 and 100000),
  quantity             integer       not null check (quantity between 1 and 1000000),
  estimated_unit_price numeric(18,2) not null check (estimated_unit_price between 1 and 1000000000),
  estimated_total      numeric(18,2) generated always as (quantity * estimated_unit_price) stored,
  notes                varchar(300),
  created_at           timestamptz   not null default now(),
  constraint purchase_request_items_line_unique unique (purchase_request_id, line_number),
  constraint purchase_request_items_product_unique unique (purchase_request_id, product_id),
  constraint purchase_request_items_same_request unique (id, purchase_request_id),
  constraint purchase_request_items_facility
    foreign key (purchase_request_id, facility_id) references public.purchase_requests (id, facility_id),
  constraint purchase_request_items_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.purchase_request_items is 'Lignes d''une demande d''achat ; prix estimés, taxes comprises.';
create index purchase_request_items_product_idx on public.purchase_request_items (product_id);

-- -----------------------------------------------------------------------------
-- Devis des fournisseurs
-- -----------------------------------------------------------------------------
create table public.purchase_quotes (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid          not null references public.organizations (id),
  facility_id         uuid          not null,
  purchase_request_id uuid          not null,
  supplier_id         uuid          not null,
  supplier_name       varchar(150)  not null,
  quote_reference     varchar(50),
  quoted_on           date          not null,
  valid_until         date,
  total_amount        numeric(18,2) not null check (total_amount between 1 and 100000000000),
  delivery_days       integer       check (delivery_days between 0 and 365),
  notes               varchar(500),
  -- ACTIVE en cours ; REPLACED remplacé par un nouveau devis du même fournisseur ; WITHDRAWN retiré.
  status              varchar(20)   not null default 'ACTIVE' check (status in ('ACTIVE', 'REPLACED', 'WITHDRAWN')),
  withdraw_reason     varchar(300),
  recorded_by         uuid          not null references public.profiles (id),
  created_at          timestamptz   not null default now(),
  created_by          uuid          default auth.uid(),
  updated_at          timestamptz   not null default now(),
  updated_by          uuid,
  constraint purchase_quotes_validity check (valid_until is null or valid_until >= quoted_on),
  constraint purchase_quotes_withdrawn check (status <> 'WITHDRAWN' or btrim(coalesce(withdraw_reason, '')) <> ''),
  constraint purchase_quotes_same_request unique (id, purchase_request_id, supplier_id),
  constraint purchase_quotes_request
    foreign key (purchase_request_id, facility_id) references public.purchase_requests (id, facility_id),
  constraint purchase_quotes_supplier_same_org
    foreign key (supplier_id, organization_id) references public.pharmacy_suppliers (id, organization_id)
);
comment on table public.purchase_quotes is 'Devis reçus pour une demande d''achat (montant total, taxes comprises).';
-- Un seul devis en cours par fournisseur et par demande : trois devis = trois fournisseurs.
create unique index purchase_quotes_one_active on public.purchase_quotes (purchase_request_id, supplier_id)
  where status = 'ACTIVE';

-- -----------------------------------------------------------------------------
-- Bons de commande
-- -----------------------------------------------------------------------------
create table public.purchase_orders (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid          not null references public.organizations (id),
  facility_id         uuid          not null,
  order_number        varchar(30)   not null,
  purchase_request_id uuid          not null,
  kind                varchar(10)   not null check (kind in ('HEALTH', 'GENERAL')),
  -- Copie de l'auteur de la demande : il suit la commande et peut recevoir les achats généraux.
  requested_by        uuid          not null references public.profiles (id),
  supplier_id         uuid          not null,
  supplier_name       varchar(150)  not null,
  quote_id            uuid,
  selection_reason    varchar(500),
  order_date          date          not null,
  expected_on         date,
  payment_days        integer       check (payment_days between 0 and 365),
  notes               varchar(500),
  subtotal            numeric(18,2) not null check (subtotal >= 0),
  tax_amount          numeric(18,2) not null check (tax_amount >= 0),
  -- Frais de livraison du fournisseur, taxes comprises (jamais dans le prix des produits).
  delivery_fee        numeric(18,2) not null default 0 check (delivery_fee >= 0),
  total_amount        numeric(18,2) not null check (total_amount > 0),
  -- TO_APPROVE dépasse le montant validé, à revalider ; ISSUED passée au fournisseur ;
  -- REFUSED dépassement refusé ; CANCELLED annulée avant toute réception ; CLOSED soldée (le
  -- reste n'est plus attendu).
  status              varchar(20)   not null check (status in ('TO_APPROVE', 'ISSUED', 'REFUSED', 'CANCELLED', 'CLOSED')),
  -- Montant à revalider : total de toutes les commandes de la demande, celle-ci comprise.
  approval_amount     numeric(18,2),
  -- Les autres commandes comptées dans ce montant : si l'une est ensuite refusée ou annulée, l'accord
  -- donné ne couvre plus sa part.
  approval_order_ids  uuid[]        not null default '{}',
  ordered_by          uuid          not null references public.profiles (id),
  ordered_at          timestamptz   not null default now(),
  issued_at           timestamptz,
  ended_at            timestamptz,
  ended_by            uuid          references public.profiles (id),
  end_reason          varchar(300),
  -- Dernière réouverture d'une commande soldée trop tôt (l'historique est dans le journal d'audit).
  reopened_at         timestamptz,
  reopened_by         uuid          references public.profiles (id),
  reopen_reason       varchar(300),
  submission_id       uuid,
  created_at          timestamptz   not null default now(),
  created_by          uuid          default auth.uid(),
  updated_at          timestamptz   not null default now(),
  updated_by          uuid,
  constraint purchase_orders_reopened check (num_nonnulls(reopened_at, reopened_by, reopen_reason) in (0, 3)),
  constraint purchase_orders_number_unique unique (organization_id, order_number),
  constraint purchase_orders_submission_unique unique (organization_id, submission_id),
  constraint purchase_orders_same_facility unique (id, facility_id),
  constraint purchase_orders_same_request unique (id, purchase_request_id),
  constraint purchase_orders_total check (total_amount = subtotal + tax_amount + delivery_fee),
  constraint purchase_orders_expected check (expected_on is null or expected_on >= order_date),
  constraint purchase_orders_issued check (status not in ('ISSUED', 'CLOSED') or issued_at is not null),
  constraint purchase_orders_to_approve check (status not in ('TO_APPROVE', 'REFUSED') or approval_amount is not null),
  constraint purchase_orders_ended
    check ((status in ('REFUSED', 'CANCELLED', 'CLOSED')) = (num_nonnulls(ended_at, ended_by, end_reason) = 3)),
  constraint purchase_orders_request
    foreign key (purchase_request_id, facility_id) references public.purchase_requests (id, facility_id),
  constraint purchase_orders_quote
    foreign key (quote_id, purchase_request_id, supplier_id)
    references public.purchase_quotes (id, purchase_request_id, supplier_id),
  constraint purchase_orders_supplier_same_org
    foreign key (supplier_id, organization_id) references public.pharmacy_suppliers (id, organization_id)
);
comment on table public.purchase_orders is 'Bons de commande (BC) passés aux fournisseurs, toujours à partir d''une demande validée.';
create index purchase_orders_facility_idx on public.purchase_orders (facility_id, status, ordered_at desc);
create index purchase_orders_request_idx on public.purchase_orders (purchase_request_id);
create index purchase_orders_supplier_idx on public.purchase_orders (supplier_id, order_date desc);

create table public.purchase_order_items (
  id                       uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  facility_id uuid not null,
  purchase_order_id        uuid          not null,
  purchase_request_id      uuid          not null,
  purchase_request_item_id uuid          not null,
  line_number              integer       not null check (line_number >= 1),
  product_id               uuid          references public.pharmacy_products (id),
  description              varchar(200)  not null,
  unit_label               varchar(30)   not null,
  units_per_unit           integer       not null check (units_per_unit between 1 and 100000),
  quantity                 integer       not null check (quantity between 1 and 1000000),
  -- Prix hors taxes, remise déduite ; taxe au franc entier.
  unit_price               numeric(18,2) not null check (unit_price between 1 and 1000000000),
  tax_rate                 numeric(5,2)  not null default 0 check (tax_rate between 0 and 100),
  line_subtotal            numeric(18,2) generated always as (quantity * unit_price) stored,
  line_tax                 numeric(18,2) generated always as (round(quantity * unit_price * tax_rate / 100)) stored,
  created_at               timestamptz   not null default now(),
  constraint purchase_order_items_line_unique unique (purchase_order_id, line_number),
  constraint purchase_order_items_request_item_unique unique (purchase_order_id, purchase_request_item_id),
  constraint purchase_order_items_same_order unique (id, purchase_order_id),
  constraint purchase_order_items_order
    foreign key (purchase_order_id, purchase_request_id) references public.purchase_orders (id, purchase_request_id),
  constraint purchase_order_items_request_item
    foreign key (purchase_request_item_id, purchase_request_id)
    references public.purchase_request_items (id, purchase_request_id),
  constraint purchase_order_items_facility
    foreign key (purchase_order_id, facility_id) references public.purchase_orders (id, facility_id),
  constraint purchase_order_items_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.purchase_order_items is 'Lignes d''un bon de commande, chacune issue d''une ligne de la demande validée.';
create index purchase_order_items_request_item_idx on public.purchase_order_items (purchase_request_item_id);
create index purchase_order_items_product_idx on public.purchase_order_items (product_id);

-- -----------------------------------------------------------------------------
-- Validations (demandes, et commandes qui dépassent le montant validé)
-- -----------------------------------------------------------------------------
create table public.purchase_approvals (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid          not null references public.organizations (id),
  facility_id         uuid          not null,
  purchase_request_id uuid          not null,
  -- Rempli quand c'est une commande qui est validée (dépassement).
  purchase_order_id   uuid,
  round               integer       not null check (round >= 1),
  -- FINANCE directeur financier ; DIRECTION directeur.
  capacity            varchar(10)   not null check (capacity in ('FINANCE', 'DIRECTION')),
  decision            varchar(20)   not null check (decision in ('APPROVED', 'REFUSED', 'CHANGES_REQUESTED')),
  amount              numeric(18,2) not null check (amount >= 0),
  reason              varchar(300),
  decided_by          uuid          not null references public.profiles (id),
  decided_at          timestamptz   not null default now(),
  created_at          timestamptz   not null default now(),
  constraint purchase_approvals_reason check (decision = 'APPROVED' or btrim(coalesce(reason, '')) <> ''),
  constraint purchase_approvals_request
    foreign key (purchase_request_id, facility_id) references public.purchase_requests (id, facility_id),
  constraint purchase_approvals_order
    foreign key (purchase_order_id, purchase_request_id) references public.purchase_orders (id, purchase_request_id)
);
comment on table public.purchase_approvals is 'Validations, refus et renvois des demandes d''achat et des commandes en dépassement ; jamais modifiés.';
create index purchase_approvals_request_idx on public.purchase_approvals (purchase_request_id, decided_at);
-- Pour une même version : une seule validation par qualité, et jamais deux par la même personne.
create unique index purchase_approvals_one_per_capacity on public.purchase_approvals
  (purchase_request_id, coalesce(purchase_order_id, '00000000-0000-0000-0000-000000000000'::uuid), round, capacity)
  where decision = 'APPROVED';
create unique index purchase_approvals_one_per_person on public.purchase_approvals
  (purchase_request_id, coalesce(purchase_order_id, '00000000-0000-0000-0000-000000000000'::uuid), round, decided_by)
  where decision = 'APPROVED';

-- -----------------------------------------------------------------------------
-- Réceptions
-- -----------------------------------------------------------------------------
-- Produits de santé : la réception est celle de la pharmacie, reliée ici à sa commande.
create table public.purchase_order_pharmacy_receipts (
  id                  uuid        not null default gen_random_uuid() unique,
  pharmacy_receipt_id uuid        primary key,
  purchase_order_id   uuid        not null,
  organization_id     uuid        not null references public.organizations (id),
  facility_id         uuid        not null,
  created_at          timestamptz not null default now(),
  created_by          uuid        default auth.uid(),
  constraint purchase_order_pharmacy_receipts_receipt
    foreign key (pharmacy_receipt_id, facility_id) references public.pharmacy_receipts (id, facility_id),
  constraint purchase_order_pharmacy_receipts_order
    foreign key (purchase_order_id, facility_id) references public.purchase_orders (id, facility_id)
);
comment on table public.purchase_order_pharmacy_receipts is 'Lien entre une réception de la pharmacie (REC) et le bon de commande livré.';
create index purchase_order_pharmacy_receipts_order_idx on public.purchase_order_pharmacy_receipts (purchase_order_id);

-- Autres achats : bon de réception BR.
create table public.purchase_receipts (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid         not null references public.organizations (id),
  facility_id          uuid         not null,
  receipt_number       varchar(30)  not null,
  purchase_order_id    uuid         not null,
  received_on          date         not null,
  delivery_note_number varchar(50),
  notes                varchar(500),
  received_by          uuid         not null references public.profiles (id),
  submission_id        uuid,
  cancelled_at         timestamptz,
  cancelled_by         uuid         references public.profiles (id),
  cancel_reason        varchar(300),
  created_at           timestamptz  not null default now(),
  created_by           uuid         default auth.uid(),
  constraint purchase_receipts_number_unique unique (organization_id, receipt_number),
  constraint purchase_receipts_submission_unique unique (organization_id, submission_id),
  constraint purchase_receipts_same_order unique (id, purchase_order_id),
  constraint purchase_receipts_same_facility unique (id, facility_id),
  constraint purchase_receipts_cancel_coherent
    check (num_nonnulls(cancelled_at, cancelled_by, cancel_reason) in (0, 3)),
  constraint purchase_receipts_order
    foreign key (purchase_order_id, facility_id) references public.purchase_orders (id, facility_id)
);
comment on table public.purchase_receipts is 'Réceptions des achats hors pharmacie (bon BR) ; se corrigent par annulation puis nouvelle saisie.';
create index purchase_receipts_order_idx on public.purchase_receipts (purchase_order_id);

create table public.purchase_receipt_items (
  id                     uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id),
  facility_id uuid not null,
  purchase_receipt_id    uuid         not null,
  purchase_order_id      uuid         not null,
  purchase_order_item_id uuid         not null,
  quantity_received      integer      not null check (quantity_received between 0 and 1000000),
  -- Livré mais refusé et rendu tout de suite (cassé, non conforme) : reste à livrer.
  quantity_rejected      integer      not null default 0 check (quantity_rejected between 0 and 1000000),
  reject_reason          varchar(300),
  created_at             timestamptz  not null default now(),
  constraint purchase_receipt_items_unique unique (purchase_receipt_id, purchase_order_item_id),
  constraint purchase_receipt_items_something check (quantity_received + quantity_rejected > 0),
  constraint purchase_receipt_items_reject check (quantity_rejected = 0 or btrim(coalesce(reject_reason, '')) <> ''),
  constraint purchase_receipt_items_receipt
    foreign key (purchase_receipt_id, purchase_order_id) references public.purchase_receipts (id, purchase_order_id),
  constraint purchase_receipt_items_order_item
    foreign key (purchase_order_item_id, purchase_order_id) references public.purchase_order_items (id, purchase_order_id),
  constraint purchase_receipt_items_facility
    foreign key (purchase_receipt_id, facility_id) references public.purchase_receipts (id, facility_id),
  constraint purchase_receipt_items_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.purchase_receipt_items is 'Quantités reçues et refusées, ligne par ligne du bon de commande.';
create index purchase_receipt_items_order_item_idx on public.purchase_receipt_items (purchase_order_item_id);

-- -----------------------------------------------------------------------------
-- Déclencheurs : numéros, created_by, updated_at, audit (module « purchasing »)
-- -----------------------------------------------------------------------------
create trigger assign_number before insert on public.purchase_requests
  for each row execute function app.assign_document_number('PURCHASE_REQUEST', 'request_number');
create trigger assign_number before insert on public.purchase_orders
  for each row execute function app.assign_document_number('PURCHASE_ORDER', 'order_number');
create trigger assign_number before insert on public.purchase_receipts
  for each row execute function app.assign_document_number('PURCHASE_RECEIPT', 'receipt_number');

-- Verrous en base, quel que soit le chemin : rien ne s'efface (sauf les lignes d'une demande pas
-- encore validée, remplacées par leur auteur) ; une validation, une ligne de commande ou de
-- réception ne se modifie pas ; une réception ne change que pour être annulée, une seule fois ;
-- le contenu d'une commande et d'une demande validée est figé.
create or replace function app.guard_purchasing()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
  v_free   text[] := array['status', 'issued_at', 'ended_at', 'ended_by', 'end_reason', 'reopened_at', 'reopened_by',
                           'reopen_reason', 'updated_at', 'updated_by'];
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'Les données des achats ne s''effacent pas en masse.' using errcode = '22023';
  end if;
  if tg_table_name = 'purchase_request_items' then
    if tg_op = 'UPDATE' then
      raise exception 'Une ligne de demande d''achat ne se modifie pas : la demande est soumise de nouveau.' using errcode = '22023';
    end if;
    select r.status into v_status from public.purchase_requests r
    where r.id = case when tg_op = 'INSERT' then new.purchase_request_id else old.purchase_request_id end;
    if v_status not in ('SUBMITTED', 'CHANGES_REQUESTED') then
      raise exception 'Les lignes d''une demande d''achat validée ou close ne changent plus.' using errcode = '22023';
    end if;
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'Les données des achats ne s''effacent pas : annulez avec un motif.' using errcode = '22023';
  end if;
  if tg_table_name = 'purchase_receipts' then
    if old.cancelled_at is not null
       or (to_jsonb(new) - array['cancelled_at', 'cancelled_by', 'cancel_reason'])
          <> (to_jsonb(old) - array['cancelled_at', 'cancelled_by', 'cancel_reason']) then
      raise exception 'Une réception enregistrée ne se modifie pas : annulez-la puis saisissez-la de nouveau.'
        using errcode = '22023';
    end if;
    return new;
  end if;
  if tg_table_name = 'purchase_orders' then
    -- Une commande soldée peut seulement être rouverte.
    if old.status in ('REFUSED', 'CANCELLED') or (old.status = 'CLOSED' and new.status <> 'ISSUED')
       or (to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free) then
      raise exception 'Un bon de commande ne se modifie pas : annulez-le et faites-en un autre.' using errcode = '22023';
    end if;
    return new;
  end if;
  if tg_table_name = 'purchase_requests' then
    if old.status in ('REFUSED', 'CANCELLED', 'CLOSED')
       or (old.status = 'APPROVED' and (to_jsonb(new) - v_free) <> (to_jsonb(old) - v_free)) then
      raise exception 'Une demande d''achat validée ou close ne se modifie plus.' using errcode = '22023';
    end if;
    return new;
  end if;
  raise exception 'Cette ligne des achats ne se modifie pas.' using errcode = '22023';
end;
$$;
revoke all on function app.guard_purchasing() from public;

do $$
declare
  t text;
begin
  foreach t in array array['purchase_requests', 'purchase_quotes', 'purchase_orders'] loop
    execute format('create trigger set_updated_at before update on public.%I
                      for each row execute function app.set_updated_at()', t);
  end loop;
  execute 'create trigger set_updated_at before update on public.purchasing_settings
             for each row execute function app.set_updated_at()';
  foreach t in array array['purchase_requests', 'purchase_quotes', 'purchase_orders', 'purchase_receipts',
                           'purchase_order_pharmacy_receipts'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
  end loop;
  foreach t in array array['purchasing_settings', 'purchase_requests', 'purchase_request_items', 'purchase_quotes',
                           'purchase_orders', 'purchase_order_items', 'purchase_approvals',
                           'purchase_order_pharmacy_receipts', 'purchase_receipts', 'purchase_receipt_items'] loop
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(''purchasing'')', t);
    execute format('create trigger guard_truncate before truncate on public.%I
                      for each statement execute function app.guard_purchasing()', t);
  end loop;
  foreach t in array array['purchase_requests', 'purchase_quotes', 'purchase_orders', 'purchase_order_items',
                           'purchase_approvals', 'purchase_order_pharmacy_receipts', 'purchase_receipts',
                           'purchase_receipt_items'] loop
    execute format('create trigger guard_delete before delete on public.%I
                      for each row execute function app.guard_purchasing()', t);
  end loop;
  foreach t in array array['purchase_requests', 'purchase_orders', 'purchase_order_items', 'purchase_approvals',
                           'purchase_order_pharmacy_receipts', 'purchase_receipts', 'purchase_receipt_items'] loop
    execute format('create trigger guard_update before update on public.%I
                      for each row execute function app.guard_purchasing()', t);
  end loop;
end;
$$;
create trigger guard_lines before insert or update or delete on public.purchase_request_items
  for each row execute function app.guard_purchasing();

-- Réceptions de la pharmacie liées à une commande : une livraison qui porte le numéro d'une commande
-- en cours passe par cette commande ; celui qui a commandé n'annule pas la réception.
create or replace function app.check_ordered_pharmacy_receipt()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_order public.purchase_orders;
begin
  if tg_op = 'INSERT' then
    if new.order_reference is not null and coalesce(current_setting('sigap.purchase_order_receipt', true), '') <> 'on' then
      select o.* into v_order from public.purchase_orders o
      where o.facility_id = new.facility_id and upper(o.order_number) = upper(btrim(new.order_reference));
      if v_order.status = 'TO_APPROVE' then
        raise exception 'La commande % attend encore une validation : elle ne se reçoit pas.', v_order.order_number using errcode = '22023';
      elsif v_order.status in ('REFUSED', 'CANCELLED') then
        raise exception 'La commande % est refusée ou annulée : voyez avec le responsable des achats.', v_order.order_number
          using errcode = '22023';
      elsif v_order.status = 'CLOSED' then
        raise exception 'La commande % est soldée : demandez au responsable des achats de la rouvrir, ou recevez cette livraison sans indiquer le numéro de commande.',
          v_order.order_number using errcode = '22023';
      elsif exists (select 1 from public.purchase_order_items i where i.purchase_order_id = v_order.id
                    and app.purchase_item_received(i.id) < i.quantity::bigint * i.units_per_unit) then
        -- Entièrement reçue : ce qui arrive en plus (unités gratuites) peut porter son numéro.
        raise exception 'La commande % est en cours : enregistrez cette livraison depuis la commande.', v_order.order_number
          using errcode = '22023';
      end if;
    end if;
    return new;
  end if;
  if old.cancelled_at is null and new.cancelled_at is not null then
    select o.* into v_order
    from public.purchase_order_pharmacy_receipts l join public.purchase_orders o on o.id = l.purchase_order_id
    where l.pharmacy_receipt_id = new.id;
    if v_order.ordered_by = auth.uid() then
      raise exception 'Celui qui a passé la commande n''annule pas la réception.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function app.check_ordered_pharmacy_receipt() from public;
create trigger check_order before insert or update on public.pharmacy_receipts
  for each row execute function app.check_ordered_pharmacy_receipt();

-- -----------------------------------------------------------------------------
-- Lecture : tout avec purchasing.view sur l'établissement ; le demandeur suit ses demandes, leurs
-- commandes et leurs réceptions ; la pharmacie suit les achats de produits de santé ; les devis ne
-- sont lus qu'avec purchasing.view. L'accueil, qui note des livraisons, n'a pas les tables mais
-- la fonction purchase_deliveries (sans les prix). Écriture par les fonctions.
-- -----------------------------------------------------------------------------
create or replace function app.can_read_purchase(p_facility_id uuid, p_requested_by uuid, p_kind text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select app.has_permission('purchasing.view', p_facility_id)
      or (p_requested_by = (select auth.uid()) and app.has_permission('purchasing.request', p_facility_id))
      or (p_kind = 'HEALTH' and app.has_permission('pharmacy.receive', p_facility_id))
$$;
revoke all on function app.can_read_purchase(uuid, uuid, text) from public;
grant execute on function app.can_read_purchase(uuid, uuid, text) to authenticated, service_role;

alter table public.purchasing_settings enable row level security;
alter table public.purchase_requests enable row level security;
alter table public.purchase_request_items enable row level security;
alter table public.purchase_quotes enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.purchase_order_items enable row level security;
alter table public.purchase_approvals enable row level security;
alter table public.purchase_order_pharmacy_receipts enable row level security;
alter table public.purchase_receipts enable row level security;
alter table public.purchase_receipt_items enable row level security;

create policy purchasing_settings_select on public.purchasing_settings
  for select to authenticated using (organization_id = (select app.current_organization_id()));
create policy purchase_requests_select on public.purchase_requests
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.can_read_purchase(facility_id, requested_by, kind));
create policy purchase_orders_select on public.purchase_orders
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.can_read_purchase(facility_id, requested_by, kind));
create policy purchase_quotes_select on public.purchase_quotes
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_permission('purchasing.view', facility_id));
-- Lignes, validations et réceptions : visibles avec leur demande ou leur commande (la politique de
-- la table parente s'applique dans la sous-requête).
create policy purchase_request_items_select on public.purchase_request_items
  for select to authenticated
  using (exists (select 1 from public.purchase_requests r where r.id = purchase_request_items.purchase_request_id));
create policy purchase_order_items_select on public.purchase_order_items
  for select to authenticated
  using (exists (select 1 from public.purchase_orders o where o.id = purchase_order_items.purchase_order_id));
create policy purchase_approvals_select on public.purchase_approvals
  for select to authenticated
  using (exists (select 1 from public.purchase_requests r where r.id = purchase_approvals.purchase_request_id));
create policy purchase_order_pharmacy_receipts_select on public.purchase_order_pharmacy_receipts
  for select to authenticated
  using (exists (select 1 from public.purchase_orders o where o.id = purchase_order_pharmacy_receipts.purchase_order_id));
create policy purchase_receipts_select on public.purchase_receipts
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (received_by = (select auth.uid())
              or exists (select 1 from public.purchase_orders o where o.id = purchase_receipts.purchase_order_id)));
create policy purchase_receipt_items_select on public.purchase_receipt_items
  for select to authenticated
  using (exists (select 1 from public.purchase_receipts r where r.id = purchase_receipt_items.purchase_receipt_id));
-- Les achats lisent aussi les fournisseurs.
create policy pharmacy_suppliers_select_purchasing on public.pharmacy_suppliers
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and (select app.has_permission('purchasing.view')));

revoke all on public.purchasing_settings, public.purchase_requests, public.purchase_request_items, public.purchase_quotes,
  public.purchase_orders, public.purchase_order_items, public.purchase_approvals,
  public.purchase_order_pharmacy_receipts, public.purchase_receipts, public.purchase_receipt_items
  from anon, authenticated;
grant select on public.purchasing_settings, public.purchase_requests, public.purchase_request_items, public.purchase_quotes,
  public.purchase_orders, public.purchase_order_items, public.purchase_approvals,
  public.purchase_order_pharmacy_receipts, public.purchase_receipts, public.purchase_receipt_items
  to authenticated;

-- Journal d'audit : les achats n'y sont visibles qu'avec purchasing.view. Politique RESTRICTIVE :
-- elle s'ajoute à audit_logs_select sans la réécrire.
create policy audit_logs_purchasing on public.audit_logs
  as restrictive for select to authenticated
  using (module <> 'purchasing' or app.has_scoped_permission('purchasing.view', facility_id));

-- -----------------------------------------------------------------------------
-- Aides internes
-- -----------------------------------------------------------------------------
create or replace function app.get_purchasing_settings(p_organization_id uuid)
returns table (high_value_threshold numeric, order_tolerance_percent integer, quotes_required integer)
language sql
stable
set search_path = ''
as $$
  select coalesce(s.high_value_threshold, 500000), coalesce(s.order_tolerance_percent, 10), coalesce(s.quotes_required, 3)
  from (select 1) x
  left join public.purchasing_settings s on s.organization_id = p_organization_id
$$;
revoke all on function app.get_purchasing_settings(uuid) from public;

-- Montant lisible dans un message : 1 250 000.
create or replace function app.fcfa(p_amount numeric)
returns text
language sql
immutable
set search_path = ''
as $$
  select replace(to_char(p_amount, 'FM999,999,999,999,990'), ',', ' ')
$$;
revoke all on function app.fcfa(numeric) from public;

-- Demande verrouillée, après contrôle de la lecture (sinon « introuvable »).
create or replace function app.lock_purchase_request(p_id uuid)
returns public.purchase_requests
language plpgsql
set search_path = ''
as $$
declare
  v_row public.purchase_requests;
begin
  select r.* into v_row from public.purchase_requests r
  where r.id = p_id and r.organization_id = app.current_organization_id();
  if v_row.id is null or auth.uid() is null or v_row.facility_id not in (select app.current_facility_ids())
     or not app.can_read_purchase(v_row.facility_id, v_row.requested_by, v_row.kind) then
    raise exception 'Cette demande d''achat est introuvable.' using errcode = 'P0002';
  end if;
  select r.* into v_row from public.purchase_requests r where r.id = p_id for update;
  return v_row;
end;
$$;
revoke all on function app.lock_purchase_request(uuid) from public;

-- Commande verrouillée. Ordre des verrous partout : la demande d'abord, puis la commande.
create or replace function app.lock_purchase_order(p_id uuid)
returns public.purchase_orders
language plpgsql
set search_path = ''
as $$
declare
  v_row public.purchase_orders;
begin
  select o.* into v_row from public.purchase_orders o
  where o.id = p_id and o.organization_id = app.current_organization_id();
  if v_row.id is null or auth.uid() is null or v_row.facility_id not in (select app.current_facility_ids())
     or not (app.can_read_purchase(v_row.facility_id, v_row.requested_by, v_row.kind)
             or (v_row.kind = 'GENERAL' and app.has_permission('purchasing.receive', v_row.facility_id))) then
    raise exception 'Cette commande est introuvable.' using errcode = 'P0002';
  end if;
  perform 1 from public.purchase_requests r where r.id = v_row.purchase_request_id for update;
  select o.* into v_row from public.purchase_orders o where o.id = p_id for update;
  return v_row;
end;
$$;
revoke all on function app.lock_purchase_order(uuid) from public;

-- Quantité reçue d'une ligne de commande, en unités de stock (unités d'achat × units_per_unit) :
-- réceptions non annulées, de la pharmacie ou du bon BR.
create or replace function app.purchase_item_received(p_order_item_id uuid)
returns bigint
language sql
stable
set search_path = ''
as $$
  select (coalesce((select sum(ri.quantity_received::bigint * oi.units_per_unit)
                    from public.purchase_receipt_items ri
                    join public.purchase_receipts r on r.id = ri.purchase_receipt_id and r.cancelled_at is null
                    where ri.purchase_order_item_id = oi.id), 0)
        + coalesce((select sum(m.quantity)
                    from public.purchase_order_pharmacy_receipts l
                    join public.pharmacy_receipts pr on pr.id = l.pharmacy_receipt_id and pr.cancelled_at is null
                    join public.pharmacy_stock_movements m on m.receipt_id = pr.id and m.movement_type = 'RECEIPT'
                                                           and m.product_id = oi.product_id
                    where l.purchase_order_id = oi.purchase_order_id), 0))::bigint
  from public.purchase_order_items oi
  where oi.id = p_order_item_id
$$;
revoke all on function app.purchase_item_received(uuid) from public;

-- Quantité d'une ligne de demande déjà engagée, en unités d'achat : commandes en cours, et ce qui
-- a vraiment été reçu des commandes soldées (le reste peut être recommandé ailleurs).
create or replace function app.purchase_item_ordered(p_request_item_id uuid)
returns bigint
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(case when o.status = 'CLOSED'
                             then ceil(app.purchase_item_received(oi.id)::numeric / oi.units_per_unit)
                           else oi.quantity end), 0)::bigint
  from public.purchase_order_items oi
  join public.purchase_orders o on o.id = oi.purchase_order_id
  where oi.purchase_request_item_id = p_request_item_id and o.status in ('TO_APPROVE', 'ISSUED', 'CLOSED')
$$;
revoke all on function app.purchase_item_ordered(uuid) from public;

-- Montant engagé d'une demande : commandes en cours, et la part reçue des commandes soldées (frais de
-- livraison compris).
create or replace function app.purchase_committed_amount(p_request_id uuid, p_supplier_id uuid default null)
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(case when o.status = 'CLOSED'
           then (select coalesce(sum(round((i.line_subtotal + i.line_tax) * app.purchase_item_received(i.id)
                                           / (i.quantity::numeric * i.units_per_unit))), 0)
                 from public.purchase_order_items i where i.purchase_order_id = o.id) + o.delivery_fee
           else o.total_amount end), 0)
  from public.purchase_orders o
  where o.purchase_request_id = p_request_id and o.status in ('TO_APPROVE', 'ISSUED', 'CLOSED')
    and (p_supplier_id is null or o.supplier_id = p_supplier_id)
$$;
revoke all on function app.purchase_committed_amount(uuid, uuid) from public;

-- Montant que les commandes d'une demande peuvent atteindre sans nouvelle validation : le montant
-- validé + la tolérance (qui ne fait jamais franchir le seuil de double validation), ou un
-- dépassement déjà accepté pour une commande toujours en cours ou soldée.
create or replace function app.purchase_authorized_amount(p_request public.purchase_requests)
returns numeric
language sql
stable
set search_path = ''
as $$
  select greatest(
    case when p_request.estimated_total < p_request.approval_threshold
           then least(floor(p_request.estimated_total * (100 + s.order_tolerance_percent) / 100),
                      greatest(p_request.approval_threshold - 1, p_request.estimated_total))
         else floor(p_request.estimated_total * (100 + s.order_tolerance_percent) / 100) end,
    (select coalesce(max(o.approval_amount - (select coalesce(sum(x.total_amount), 0) from public.purchase_orders x
                                              where x.id = any (o.approval_order_ids)
                                                and x.status in ('REFUSED', 'CANCELLED'))), 0)
     from public.purchase_orders o
     where o.purchase_request_id = p_request.id and o.status in ('ISSUED', 'CLOSED')))
  from app.get_purchasing_settings(p_request.organization_id) s
$$;
revoke all on function app.purchase_authorized_amount(public.purchase_requests) from public;

-- Qualités encore attendues pour valider p_amount : sous le seuil, une seule validation (finances
-- ou direction) ; à partir du seuil, les deux, par deux personnes différentes. La demande du
-- directeur lui-même vaut accord de la direction pour le montant demandé, jamais pour un dépassement ;
-- les finances la valident toujours.
create or replace function app.purchase_missing_capacities(
  p_request public.purchase_requests, p_order_id uuid, p_round integer, p_amount numeric
)
returns text[]
language plpgsql
stable
set search_path = ''
as $$
declare
  v_given        text[];
  v_by_direction boolean := app.user_has_permission(p_request.requested_by, 'purchasing.approve_high', p_request.facility_id);
  v_missing      text[] := array[]::text[];
begin
  select coalesce(array_agg(a.capacity::text), '{}') into v_given
  from public.purchase_approvals a
  where a.purchase_request_id = p_request.id and a.purchase_order_id is not distinct from p_order_id
    and a.round = p_round and a.decision = 'APPROVED';
  if p_amount < p_request.approval_threshold then
    if 'FINANCE' = any (v_given) or (cardinality(v_given) > 0 and not v_by_direction) then
      return v_missing;
    end if;
    return case when v_by_direction then array['FINANCE'] else array['FINANCE', 'DIRECTION'] end;
  end if;
  if not 'FINANCE' = any (v_given) then
    v_missing := v_missing || 'FINANCE'::text;
  end if;
  if not 'DIRECTION' = any (v_given) and not (v_by_direction and p_order_id is null) then
    v_missing := v_missing || 'DIRECTION'::text;
  end if;
  return v_missing;
end;
$$;
revoke all on function app.purchase_missing_capacities(public.purchase_requests, uuid, integer, numeric) from public;

-- Qualité au titre de laquelle la personne connectée décide, parmi celles attendues (sinon refus).
create or replace function app.purchase_decider_capacity(p_facility_id uuid, p_missing text[])
returns text
language plpgsql
stable
set search_path = ''
as $$
begin
  if 'FINANCE' = any (p_missing) and app.has_permission('purchasing.approve', p_facility_id) then
    return 'FINANCE';
  elsif 'DIRECTION' = any (p_missing) and app.has_permission('purchasing.approve_high', p_facility_id) then
    return 'DIRECTION';
  end if;
  raise exception 'La validation attendue est celle %.',
    case when 'FINANCE' = any (p_missing) then 'du directeur financier' else 'du directeur' end using errcode = '42501';
end;
$$;
revoke all on function app.purchase_decider_capacity(uuid, text[]) from public;

-- Fournisseur utilisable pour une commande (verrouillé en partage : une suspension attend).
create or replace function app.check_purchase_supplier(p_organization_id uuid, p_supplier_id uuid, p_kind text)
returns public.pharmacy_suppliers
language plpgsql
set search_path = ''
as $$
declare
  v_row public.pharmacy_suppliers;
begin
  select s.* into v_row from public.pharmacy_suppliers s
  where s.id = p_supplier_id and s.organization_id = p_organization_id for share;
  if v_row.id is null then
    raise exception 'Choisissez le fournisseur dans la liste des fournisseurs.' using errcode = '22023';
  end if;
  if v_row.status = 'SUSPENDED' then
    raise exception 'Le fournisseur % est suspendu (%).', v_row.name, v_row.status_reason using errcode = '22023';
  end if;
  if p_kind = 'HEALTH' and (not v_row.supplies_health_products or v_row.status <> 'APPROVED'
                            or v_row.authorization_expires_on < app.org_today(p_organization_id)) then
    raise exception 'Le fournisseur % n''est pas agréé par le pharmacien pour les produits de santé, ou son justificatif a expiré.',
      v_row.name using errcode = '22023';
  end if;
  return v_row;
end;
$$;
revoke all on function app.check_purchase_supplier(uuid, uuid, text) from public;

-- Lignes d'une demande : contrôle, insertion ; rend le total estimé.
create or replace function app.insert_purchase_request_items(p_request public.purchase_requests, p_lines jsonb)
returns numeric
language plpgsql
set search_path = ''
as $$
declare
  v_rec     record;
  v_line    jsonb;
  v_label   text;
  v_product public.pharmacy_products;
  v_desc    text;
  v_unit    text;
  v_factor  integer;
  v_qty     bigint;
  v_price   bigint;
  v_total   numeric := 0;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'Demande invalide : la liste des articles est illisible.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 100 then
    raise exception 'Une demande contient de 1 à 100 articles.' using errcode = '22023';
  end if;
  for v_rec in select l.value as line, l.n from jsonb_array_elements(p_lines) with ordinality as l (value, n) order by l.n loop
    v_line := v_rec.line;
    v_label := format('Ligne %s', v_rec.n);
    if jsonb_typeof(v_line) <> 'object' then
      raise exception '% : ligne illisible.', v_label using errcode = '22023';
    end if;
    v_product := null;
    if p_request.kind = 'HEALTH' then
      select p.* into v_product from public.pharmacy_products p
      where p.id = app.json_uuid(v_line, 'product_id', v_label || ' : produit') and p.organization_id = p_request.organization_id
      for share;
      if v_product.id is null then
        raise exception '% : choisissez un produit de la pharmacie.', v_label using errcode = '22023';
      end if;
      v_label := format('Ligne %s (%s)', v_rec.n, v_product.name);
      if v_product.status <> 'ACTIVE' then
        raise exception '% : ce produit est suspendu ou retiré, il ne s''achète plus.', v_label using errcode = '22023';
      end if;
      if exists (select 1 from public.purchase_request_items i
                 where i.purchase_request_id = p_request.id and i.product_id = v_product.id) then
        raise exception '% : ce produit figure deux fois, regroupez les quantités.', v_label using errcode = '22023';
      end if;
      v_desc := v_product.name;
      v_unit := coalesce(v_product.purchase_unit, v_product.dispensing_unit);
      v_factor := v_product.units_per_purchase_unit;
    else
      if coalesce(jsonb_typeof(v_line -> 'product_id'), 'null') <> 'null' then
        raise exception '% : les produits de la pharmacie se demandent dans une demande de produits de santé.', v_label
          using errcode = '22023';
      end if;
      v_desc := app.json_text(v_line, 'description', 200, v_label || ' : désignation');
      if v_desc is null then
        raise exception '% : écrivez ce qu''il faut acheter.', v_label using errcode = '22023';
      end if;
      v_unit := coalesce(app.json_text(v_line, 'unit_label', 30, v_label || ' : unité'), 'unité');
      v_factor := 1;
    end if;
    v_qty := app.jsonb_int(v_line -> 'quantity');
    if v_qty is null or v_qty not between 1 and 1000000 then
      raise exception '% : la quantité est un nombre entier de 1 à 1 000 000 (unité : %).', v_label, v_unit
        using errcode = '22023';
    end if;
    v_price := app.jsonb_int(v_line -> 'estimated_unit_price');
    if v_price is null or v_price not between 1 and 1000000000 then
      raise exception '% : donnez un prix estimé, en FCFA entiers, taxes comprises (unité : %).', v_label, v_unit
        using errcode = '22023';
    end if;
    insert into public.purchase_request_items (organization_id, facility_id, purchase_request_id, line_number, product_id,
                                               description, unit_label, units_per_unit, quantity, estimated_unit_price, notes)
    values (p_request.organization_id, p_request.facility_id, p_request.id, v_rec.n, v_product.id, v_desc, v_unit, v_factor, v_qty, v_price,
            app.json_text(v_line, 'notes', 300, v_label || ' : précision'));
    v_total := v_total + v_qty::numeric * v_price;
  end loop;
  if v_total > 100000000000 then
    raise exception 'Le total estimé (% FCFA) est trop grand : vérifiez les quantités et les prix.', app.fcfa(v_total)
      using errcode = '22023';
  end if;
  return v_total;
end;
$$;
revoke all on function app.insert_purchase_request_items(public.purchase_requests, jsonb) from public;

-- =============================================================================
-- Paramètres et fournisseurs
-- =============================================================================
create or replace function public.set_purchasing_settings(
  p_high_value_threshold bigint, p_order_tolerance_percent integer, p_quotes_required integer
)
returns public.purchasing_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
  v_row public.purchasing_settings;
begin
  -- Règle commune à toute l'organisation : il faut le droit sur l'organisation entière.
  if v_org is null or auth.uid() is null or not app.has_org_permission('purchasing.manage_settings') then
    raise exception 'Vous n''avez pas le droit de régler les achats.' using errcode = '42501';
  end if;
  if p_high_value_threshold is null or p_high_value_threshold not between 0 and 1000000000 then
    raise exception 'Le seuil est un montant de 0 à 1 000 000 000 FCFA.' using errcode = '22023';
  end if;
  if p_order_tolerance_percent is null or p_order_tolerance_percent not between 0 and 100 then
    raise exception 'La tolérance est un pourcentage de 0 à 100.' using errcode = '22023';
  end if;
  if p_quotes_required is null or p_quotes_required not between 1 and 10 then
    raise exception 'Le nombre de devis va de 1 à 10.' using errcode = '22023';
  end if;
  insert into public.purchasing_settings (organization_id, high_value_threshold, order_tolerance_percent, quotes_required,
                                          updated_by)
  values (v_org, p_high_value_threshold, p_order_tolerance_percent, p_quotes_required, auth.uid())
  on conflict (organization_id) do update
    set high_value_threshold = excluded.high_value_threshold,
        order_tolerance_percent = excluded.order_tolerance_percent,
        quotes_required = excluded.quotes_required
  returning * into v_row;
  return v_row;
end;
$$;
comment on function public.set_purchasing_settings is 'Règle le seuil de double validation, la tolérance et le nombre de devis (purchasing.manage_settings).';

create or replace function app.check_supplier_manager()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
begin
  if v_org is null or auth.uid() is null or not app.has_permission('purchasing.manage_suppliers') then
    raise exception 'Vous n''avez pas le droit de gérer les fournisseurs.' using errcode = '42501';
  end if;
  return v_org;
end;
$$;
revoke all on function app.check_supplier_manager() from public;

-- save_general_supplier : crée ou modifie un fournisseur HORS produits de santé.
create or replace function public.save_general_supplier(
  p_id                  uuid,
  p_name                text,
  p_supplier_type       text,
  p_suspended           boolean default false,
  p_status_reason       text default null,
  p_tax_id              text default null,
  p_address             text default null,
  p_phone               text default null,
  p_email               text default null,
  p_contact_name        text default null,
  p_contact_phone       text default null,
  p_payment_days        integer default null,
  p_notes               text default null,
  p_expected_updated_at timestamptz default null
)
returns public.pharmacy_suppliers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.check_supplier_manager();
  v_row    public.pharmacy_suppliers;
  v_name   text := app.optional_text(p_name, 150, 'Raison sociale');
  v_reason text := app.optional_text(p_status_reason, 300, 'Motif');
  v_email  text := app.optional_text(p_email, 150, 'Courriel');
  v_status text := case when coalesce(p_suspended, false) then 'SUSPENDED' else 'APPROVED' end;
begin
  if v_name is null then
    raise exception 'Raison sociale : obligatoire.' using errcode = '22023';
  end if;
  if p_supplier_type is null or p_supplier_type not in ('WHOLESALER', 'MANUFACTURER', 'CENTRAL_PURCHASING', 'OTHER') then
    raise exception 'Catégorie : grossiste, fabricant, centrale d''achat ou autre (commerçant, prestataire de services…).' using errcode = '22023';
  end if;
  if v_status = 'SUSPENDED' and v_reason is null then
    raise exception 'Indiquez pourquoi ce fournisseur est suspendu.' using errcode = '22023';
  end if;
  if v_status = 'APPROVED' then
    v_reason := null;
  end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Courriel invalide.' using errcode = '22023';
  end if;
  if p_payment_days not between 0 and 365 then
    raise exception 'Le délai de paiement va de 0 à 365 jours.' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.pharmacy_suppliers (organization_id, name, supplier_type, tax_id, address, phone, email, contact_name,
                                           contact_phone, status, status_reason, approved_by, approved_at, notes,
                                           supplies_health_products, payment_days)
    values (v_org, v_name, p_supplier_type, app.optional_text(p_tax_id, 30, 'Numéro IFU'),
            app.optional_text(p_address, 300, 'Adresse'), app.optional_text(p_phone, 30, 'Téléphone'), v_email,
            app.optional_text(p_contact_name, 150, 'Représentant'),
            app.optional_text(p_contact_phone, 30, 'Téléphone du représentant'), v_status, v_reason,
            case when v_status = 'APPROVED' then auth.uid() end, case when v_status = 'APPROVED' then now() end,
            app.optional_text(p_notes, 500, 'Remarques'), false, p_payment_days)
    returning * into v_row;
    return v_row;
  end if;
  select s.* into v_row from public.pharmacy_suppliers s where s.id = p_id and s.organization_id = v_org for update;
  if v_row.id is null then
    raise exception 'Ce fournisseur est introuvable.' using errcode = 'P0002';
  end if;
  if v_row.supplies_health_products then
    raise exception 'Ce fournisseur livre des produits de santé : sa fiche est tenue par le pharmacien.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Ce fournisseur a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  update public.pharmacy_suppliers
     set name = v_name, supplier_type = p_supplier_type, tax_id = app.optional_text(p_tax_id, 30, 'Numéro IFU'),
         address = app.optional_text(p_address, 300, 'Adresse'), phone = app.optional_text(p_phone, 30, 'Téléphone'),
         email = v_email, contact_name = app.optional_text(p_contact_name, 150, 'Représentant'),
         contact_phone = app.optional_text(p_contact_phone, 30, 'Téléphone du représentant'),
         status = v_status, status_reason = v_reason,
         approved_by = case when v_status = 'SUSPENDED' then null when status = 'APPROVED' then approved_by else auth.uid() end,
         approved_at = case when v_status = 'SUSPENDED' then null when status = 'APPROVED' then approved_at else now() end,
         notes = app.optional_text(p_notes, 500, 'Remarques'), payment_days = p_payment_days
   where id = p_id
  returning * into v_row;
  return v_row;
exception when unique_violation then
  raise exception 'Un fournisseur porte déjà ce nom.' using errcode = '23505';
end;
$$;
comment on function public.save_general_supplier is 'Crée ou modifie un fournisseur hors produits de santé (purchasing.manage_suppliers).';

-- Délai de paiement négocié : pour tout fournisseur, même tenu par le pharmacien.
create or replace function public.set_supplier_payment_days(
  p_supplier_id uuid, p_payment_days integer, p_expected_updated_at timestamptz
)
returns public.pharmacy_suppliers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.check_supplier_manager();
  v_row public.pharmacy_suppliers;
begin
  if p_payment_days not between 0 and 365 then
    raise exception 'Le délai de paiement va de 0 à 365 jours.' using errcode = '22023';
  end if;
  select s.* into v_row from public.pharmacy_suppliers s where s.id = p_supplier_id and s.organization_id = v_org for update;
  if v_row.id is null then
    raise exception 'Ce fournisseur est introuvable.' using errcode = 'P0002';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Ce fournisseur a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  update public.pharmacy_suppliers set payment_days = p_payment_days where id = p_supplier_id returning * into v_row;
  return v_row;
end;
$$;
comment on function public.set_supplier_payment_days is 'Note le délai de paiement accordé par un fournisseur (purchasing.manage_suppliers).';

-- Un fournisseur « autres achats » qui se met à livrer des produits de santé : le pharmacien le prend
-- dans sa liste ; il attend alors son justificatif (save_pharmacy_supplier pour l'agréer).
create or replace function public.add_health_supplier(p_supplier_id uuid)
returns public.pharmacy_suppliers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.check_pharmacy_catalog_right();
  v_row public.pharmacy_suppliers;
begin
  select s.* into v_row from public.pharmacy_suppliers s where s.id = p_supplier_id and s.organization_id = v_org for update;
  if v_row.id is null then
    raise exception 'Ce fournisseur est introuvable.' using errcode = 'P0002';
  end if;
  if v_row.supplies_health_products then
    return v_row;
  end if;
  if v_row.status = 'SUSPENDED' then
    raise exception 'Ce fournisseur est suspendu par les achats (%).', v_row.status_reason using errcode = '22023';
  end if;
  update public.pharmacy_suppliers
     set supplies_health_products = true, status = 'PENDING', approved_by = null, approved_at = null
   where id = p_supplier_id returning * into v_row;
  return v_row;
end;
$$;
comment on function public.add_health_supplier is 'Le pharmacien ajoute à sa liste un fournisseur des autres achats, en attente d''agrément (pharmacy.manage_catalog).';

-- =============================================================================
-- Demandes d'achat
-- =============================================================================
create or replace function app.check_purchase_request_fields(
  p_organization_id uuid, p_facility_id uuid, p_reason text, p_priority text, p_service_id uuid, p_needed_by date
)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_reason is null then
    raise exception 'Indiquez pourquoi cet achat est nécessaire.' using errcode = '22023';
  end if;
  if p_priority is null or p_priority not in ('NORMAL', 'URGENT') then
    raise exception 'Priorité : normale ou urgente.' using errcode = '22023';
  end if;
  if p_needed_by < app.org_today(p_organization_id) then
    raise exception 'La date souhaitée est déjà passée.' using errcode = '22023';
  end if;
  if p_service_id is not null
     and not exists (select 1 from public.services s where s.id = p_service_id and s.facility_id = p_facility_id and s.is_active) then
    raise exception 'Ce service n''existe pas dans cet établissement.' using errcode = '22023';
  end if;
end;
$$;
revoke all on function app.check_purchase_request_fields(uuid, uuid, text, text, uuid, date) from public;

create or replace function public.submit_purchase_request(
  p_facility_id   uuid,
  p_kind          text,
  p_reason        text,
  p_lines         jsonb,
  p_service_id    uuid default null,
  p_needed_by     date default null,
  p_priority      text default 'NORMAL',
  p_submission_id uuid default null
)
returns public.purchase_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.current_organization_id();
  v_reason text := app.optional_text(p_reason, 500, 'Raison de l''achat');
  v_row    public.purchase_requests;
  v_total  numeric;
begin
  if v_org is null or auth.uid() is null or p_facility_id is null
     or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('purchasing.request', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de demander un achat dans cet établissement.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('HEALTH', 'GENERAL') then
    raise exception 'Type d''achat : produits de santé ou autres achats.' using errcode = '22023';
  end if;
  if p_kind = 'HEALTH' and not app.has_permission('pharmacy.manage_stock', p_facility_id) then
    raise exception 'Seul le pharmacien demande l''achat de produits de santé.' using errcode = '42501';
  end if;
  if p_submission_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('purchase_request:' || p_submission_id::text, 0));
    select r.* into v_row from public.purchase_requests r where r.organization_id = v_org and r.submission_id = p_submission_id;
    if v_row.id is not null then
      if v_row.requested_by <> auth.uid() or v_row.facility_id <> p_facility_id then
        raise exception 'Cette opération a déjà été enregistrée par quelqu''un d''autre.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  perform app.check_purchase_request_fields(v_org, p_facility_id, v_reason, p_priority, p_service_id, p_needed_by);
  insert into public.purchase_requests (organization_id, facility_id, kind, service_id, reason, priority, needed_by,
                                        estimated_total, approval_threshold, requested_by, submission_id)
  select v_org, p_facility_id, p_kind, p_service_id, v_reason, p_priority, p_needed_by, 0, s.high_value_threshold, auth.uid(),
         p_submission_id
  from app.get_purchasing_settings(v_org) s
  returning * into v_row;
  v_total := app.insert_purchase_request_items(v_row, p_lines);
  update public.purchase_requests set estimated_total = v_total where id = v_row.id returning * into v_row;
  perform app.emit_event('purchasing.request_submitted', 'purchase_request', v_row.id, v_row.facility_id,
                         jsonb_build_object('kind', v_row.kind));
  return v_row;
end;
$$;
comment on function public.submit_purchase_request is 'Demande un achat ; les produits de santé sont réservés au pharmacien (purchasing.request).';

-- update_purchase_request : remplace le contenu et soumet de nouveau ; les validations et les devis déjà
-- donnés tombent. Un pharmacien reprend la demande d'un collègue absent : il en devient le demandeur.
create or replace function public.update_purchase_request(
  p_id                  uuid,
  p_reason              text,
  p_lines               jsonb,
  p_service_id          uuid,
  p_needed_by           date,
  p_priority            text,
  p_expected_updated_at timestamptz
)
returns public.purchase_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.purchase_requests := app.lock_purchase_request(p_id);
  v_reason text := app.optional_text(p_reason, 500, 'Raison de l''achat');
  v_total  numeric;
begin
  if not app.has_permission('purchasing.request', v_row.facility_id)
     or (v_row.kind = 'GENERAL' and v_row.requested_by <> auth.uid())
     or (v_row.kind = 'HEALTH' and not app.has_permission('pharmacy.manage_stock', v_row.facility_id)) then
    raise exception 'Seul le demandeur modifie sa demande d''achat (ou un autre pharmacien, pour les produits de santé).'
      using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette demande a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  if v_row.status not in ('SUBMITTED', 'CHANGES_REQUESTED') then
    raise exception 'Cette demande ne se modifie plus.' using errcode = '22023';
  end if;
  perform app.check_purchase_request_fields(v_row.organization_id, v_row.facility_id, v_reason, p_priority, p_service_id,
                                            case when p_needed_by is distinct from v_row.needed_by then p_needed_by end);
  delete from public.purchase_request_items i where i.purchase_request_id = p_id;
  v_total := app.insert_purchase_request_items(v_row, p_lines);
  update public.purchase_requests
     set reason = v_reason, service_id = p_service_id, needed_by = p_needed_by, priority = p_priority,
         estimated_total = v_total, status = 'SUBMITTED', round = round + 1, requested_by = auth.uid(),
         approval_threshold = (select s.high_value_threshold from app.get_purchasing_settings(v_row.organization_id) s)
   where id = p_id returning * into v_row;
  -- Les devis portaient sur l'ancien contenu.
  update public.purchase_quotes set status = 'WITHDRAWN', withdraw_reason = 'La demande a été modifiée'
  where purchase_request_id = p_id and status = 'ACTIVE';
  perform app.emit_event('purchasing.request_submitted', 'purchase_request', v_row.id, v_row.facility_id,
                         jsonb_build_object('kind', v_row.kind));
  return v_row;
end;
$$;
comment on function public.update_purchase_request is 'Le demandeur corrige et soumet de nouveau sa demande, tant qu''elle n''est pas validée.';

create or replace function public.cancel_purchase_request(p_id uuid, p_reason text)
returns public.purchase_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.purchase_requests := app.lock_purchase_request(p_id);
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  if v_row.requested_by <> auth.uid()
     and not (v_row.kind = 'HEALTH' and app.has_permission('purchasing.request', v_row.facility_id)
              and app.has_permission('pharmacy.manage_stock', v_row.facility_id)) then
    raise exception 'Seul le demandeur retire sa demande d''achat (ou un autre pharmacien, pour les produits de santé).'
      using errcode = '42501';
  end if;
  if v_row.status not in ('SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED') then
    raise exception 'Cette demande est déjà terminée.' using errcode = '22023';
  end if;
  if exists (select 1 from public.purchase_orders o where o.purchase_request_id = p_id
             and o.status in ('TO_APPROVE', 'ISSUED', 'CLOSED')) then
    raise exception 'Une commande a déjà été passée pour cette demande : voyez avec le responsable des achats.'
      using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi vous retirez cette demande.' using errcode = '22023';
  end if;
  update public.purchase_requests
     set status = 'CANCELLED', ended_at = now(), ended_by = auth.uid(), end_reason = v_reason
   where id = p_id returning * into v_row;
  perform app.emit_event('purchasing.request_cancelled', 'purchase_request', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.cancel_purchase_request is 'Le demandeur retire sa demande tant que rien n''est commandé.';

-- decide_purchase_request : APPROVED, REFUSED ou CHANGES_REQUESTED (motif obligatoire pour les deux derniers).
create or replace function public.decide_purchase_request(
  p_id uuid, p_decision text, p_reason text, p_expected_updated_at timestamptz
)
returns public.purchase_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row      public.purchase_requests := app.lock_purchase_request(p_id);
  v_reason   text := app.optional_text(p_reason, 300, 'Motif');
  v_capacity text;
begin
  if not (app.has_permission('purchasing.approve', v_row.facility_id)
          or app.has_permission('purchasing.approve_high', v_row.facility_id)) then
    raise exception 'Vous n''avez pas le droit de valider une demande d''achat.' using errcode = '42501';
  end if;
  -- created_by : la demande d'un pharmacien reprise par un collègue reste aussi la sienne.
  if auth.uid() in (v_row.requested_by, v_row.created_by) then
    raise exception 'Personne ne valide sa propre demande d''achat.' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('APPROVED', 'REFUSED', 'CHANGES_REQUESTED') then
    raise exception 'Décision : valider, refuser ou renvoyer au demandeur.' using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette demande a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  -- Une demande renvoyée dont l'auteur ne répond plus peut encore être refusée.
  if v_row.status <> 'SUBMITTED' and not (v_row.status = 'CHANGES_REQUESTED' and p_decision = 'REFUSED') then
    raise exception 'Cette demande n''est pas à valider.' using errcode = '22023';
  end if;
  if p_decision <> 'APPROVED' and v_reason is null then
    raise exception 'Indiquez le motif, le demandeur le lira.' using errcode = '22023';
  end if;
  if v_row.status = 'SUBMITTED'
     and exists (select 1 from public.purchase_approvals a
             where a.purchase_request_id = p_id and a.purchase_order_id is null and a.round = v_row.round
               and a.decision = 'APPROVED' and a.decided_by = auth.uid()) then
    raise exception 'Vous avez déjà validé cette demande : une autre personne doit la valider.' using errcode = '22023';
  end if;
  v_capacity := app.purchase_decider_capacity(
    v_row.facility_id,
    case when v_row.status = 'CHANGES_REQUESTED' then array['FINANCE', 'DIRECTION']
         else app.purchase_missing_capacities(v_row, null, v_row.round, v_row.estimated_total) end);
  insert into public.purchase_approvals (organization_id, facility_id, purchase_request_id, round, capacity, decision,
                                         amount, reason, decided_by)
  values (v_row.organization_id, v_row.facility_id, p_id, v_row.round, v_capacity, p_decision, v_row.estimated_total,
          v_reason, auth.uid());
  if p_decision <> 'APPROVED' then
    update public.purchase_requests set status = p_decision where id = p_id returning * into v_row;
  elsif cardinality(app.purchase_missing_capacities(v_row, null, v_row.round, v_row.estimated_total)) = 0 then
    update public.purchase_requests set status = 'APPROVED', approved_at = now() where id = p_id returning * into v_row;
  else
    -- Première des deux validations : l'autre décideur doit recharger la demande.
    update public.purchase_requests set updated_at = now() where id = p_id returning * into v_row;
  end if;
  perform app.emit_event('purchasing.request_decided', 'purchase_request', v_row.id, v_row.facility_id,
                         jsonb_build_object('decision', p_decision, 'status', v_row.status));
  return v_row;
end;
$$;
comment on function public.decide_purchase_request is
  'Valide, refuse ou renvoie une demande ; à partir du seuil, finances ET direction (purchasing.approve, purchasing.approve_high).';

create or replace function public.close_purchase_request(p_id uuid, p_reason text)
returns public.purchase_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.purchase_requests := app.lock_purchase_request(p_id);
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  if not app.has_permission('purchasing.order', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de clore une demande d''achat.' using errcode = '42501';
  end if;
  if v_row.status <> 'APPROVED' then
    raise exception 'Seule une demande validée se clôt.' using errcode = '22023';
  end if;
  if exists (select 1 from public.purchase_orders o where o.purchase_request_id = p_id and o.status = 'TO_APPROVE') then
    raise exception 'Une commande de cette demande attend encore une validation.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez le motif de la clôture.' using errcode = '22023';
  end if;
  update public.purchase_requests
     set status = 'CLOSED', ended_at = now(), ended_by = auth.uid(), end_reason = v_reason
   where id = p_id returning * into v_row;
  perform app.emit_event('purchasing.request_closed', 'purchase_request', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.close_purchase_request is
  'Le responsable des achats clôt une demande : le reste ne sera pas commandé ; ses commandes en cours continuent (purchasing.order).';

-- =============================================================================
-- Devis
-- =============================================================================
create or replace function public.record_purchase_quote(
  p_purchase_request_id uuid,
  p_supplier_id         uuid,
  p_total_amount        bigint,
  p_quoted_on           date default null,
  p_quote_reference     text default null,
  p_valid_until         date default null,
  p_delivery_days       integer default null,
  p_notes               text default null
)
returns public.purchase_quotes
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req      public.purchase_requests := app.lock_purchase_request(p_purchase_request_id);
  v_supplier public.pharmacy_suppliers;
  v_today    date := app.org_today(v_req.organization_id);
  v_on       date := coalesce(p_quoted_on, v_today);
  v_row      public.purchase_quotes;
begin
  if not app.has_permission('purchasing.order', v_req.facility_id) then
    raise exception 'Vous n''avez pas le droit de noter un devis.' using errcode = '42501';
  end if;
  if v_req.status not in ('SUBMITTED', 'APPROVED') then
    raise exception 'Les devis se notent sur une demande à valider ou validée.' using errcode = '22023';
  end if;
  v_supplier := app.check_purchase_supplier(v_req.organization_id, p_supplier_id, v_req.kind);
  if p_total_amount is null or p_total_amount not between 1 and 100000000000 then
    raise exception 'Indiquez le montant total du devis, en FCFA entiers, taxes comprises.' using errcode = '22023';
  end if;
  if v_on > v_today or v_on < v_today - 365 then
    raise exception 'Date du devis : dans les 12 derniers mois.' using errcode = '22023';
  end if;
  if p_valid_until < v_on then
    raise exception 'La fin de validité du devis précède sa date.' using errcode = '22023';
  end if;
  if p_delivery_days not between 0 and 365 then
    raise exception 'Le délai de livraison va de 0 à 365 jours.' using errcode = '22023';
  end if;
  -- Un nouveau devis du même fournisseur remplace le précédent, qui reste au dossier.
  select q.* into v_row from public.purchase_quotes q
  where q.purchase_request_id = p_purchase_request_id and q.supplier_id = p_supplier_id and q.status = 'ACTIVE';
  if v_row.id is not null then
    if v_on < v_row.quoted_on or p_valid_until < v_today then
      raise exception 'Ce devis est plus ancien que celui déjà noté pour %, ou il est périmé.', v_supplier.name using errcode = '22023';
    end if;
    if p_total_amount > v_row.total_amount and app.optional_text(p_notes, 500, 'Remarques') is null then
      raise exception 'Ce devis est plus cher que le précédent de % (% FCFA) : écrivez pourquoi dans les remarques.',
        v_supplier.name, app.fcfa(v_row.total_amount) using errcode = '22023';
    end if;
  end if;
  update public.purchase_quotes set status = 'REPLACED'
  where purchase_request_id = p_purchase_request_id and supplier_id = p_supplier_id and status = 'ACTIVE';
  insert into public.purchase_quotes (organization_id, facility_id, purchase_request_id, supplier_id, supplier_name,
                                      quote_reference, quoted_on, valid_until, total_amount, delivery_days, notes, recorded_by)
  values (v_req.organization_id, v_req.facility_id, p_purchase_request_id, p_supplier_id, v_supplier.name,
          app.optional_text(p_quote_reference, 50, 'Référence du devis'), v_on, p_valid_until, p_total_amount, p_delivery_days,
          app.optional_text(p_notes, 500, 'Remarques'), auth.uid())
  returning * into v_row;
  return v_row;
end;
$$;
comment on function public.record_purchase_quote is 'Note le devis d''un fournisseur sur une demande à valider ou validée ; remplace son devis précédent (purchasing.order).';

create or replace function public.withdraw_purchase_quote(p_quote_id uuid, p_reason text)
returns public.purchase_quotes
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.purchase_quotes;
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  select q.* into v_row from public.purchase_quotes q
  where q.id = p_quote_id and q.organization_id = app.current_organization_id();
  if v_row.id is null or not app.has_permission('purchasing.view', v_row.facility_id) then
    raise exception 'Ce devis est introuvable.' using errcode = 'P0002';
  end if;
  perform app.lock_purchase_request(v_row.purchase_request_id);
  if not app.has_permission('purchasing.order', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de retirer un devis.' using errcode = '42501';
  end if;
  select q.* into v_row from public.purchase_quotes q where q.id = p_quote_id for update;
  if v_row.status <> 'ACTIVE' then
    raise exception 'Ce devis est déjà retiré ou remplacé.' using errcode = '22023';
  end if;
  if exists (select 1 from public.purchase_orders o where o.purchase_request_id = v_row.purchase_request_id
             and o.status in ('TO_APPROVE', 'ISSUED', 'CLOSED')) then
    raise exception 'Une commande a été passée au vu de ces devis : ils restent au dossier. Un nouveau devis du même fournisseur remplace l''ancien.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi vous retirez ce devis.' using errcode = '22023';
  end if;
  update public.purchase_quotes set status = 'WITHDRAWN', withdraw_reason = v_reason where id = p_quote_id returning * into v_row;
  return v_row;
end;
$$;
comment on function public.withdraw_purchase_quote is 'Retire un devis mal saisi ou périmé, avec un motif, avant toute commande (purchasing.order).';

-- =============================================================================
-- Commandes
-- =============================================================================
-- create_purchase_order : p_lines = [{request_item_id, quantity, unit_price (hors taxes), tax_rate}].
-- Passée tout de suite (ISSUED) si le total des commandes de la demande reste dans le montant
-- validé (+ tolérance) ou dans un dépassement déjà accepté ; sinon TO_APPROVE.
create or replace function public.create_purchase_order(
  p_purchase_request_id uuid,
  p_supplier_id         uuid,
  p_lines               jsonb,
  p_expected_total      bigint,
  p_expected_on         date default null,
  p_selection_reason    text default null,
  p_notes               text default null,
  p_submission_id       uuid default null,
  p_delivery_fee        bigint default 0
)
returns public.purchase_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req        public.purchase_requests := app.lock_purchase_request(p_purchase_request_id);
  v_cfg        record;
  v_supplier   public.pharmacy_suppliers;
  v_today      date := app.org_today(v_req.organization_id);
  v_selection  text := app.optional_text(p_selection_reason, 500, 'Raison du choix');
  v_row        public.purchase_orders;
  v_quote      public.purchase_quotes;
  v_quotes     integer;
  v_cheapest   numeric;
  v_rec        record;
  v_label      text;
  v_item       public.purchase_request_items;
  v_lines      jsonb := '[]'::jsonb;
  v_seen       uuid[] := array[]::uuid[];
  v_qty        bigint;
  v_price      bigint;
  v_rate       numeric;
  v_left       bigint;
  v_subtotal   numeric := 0;
  v_tax        numeric := 0;
  v_fee        numeric := coalesce(p_delivery_fee, 0);
  v_total      numeric;
  v_supplied   numeric;
  v_committed  numeric;
  v_over       boolean;
begin
  if not app.has_permission('purchasing.order', v_req.facility_id) then
    raise exception 'Vous n''avez pas le droit de passer une commande.' using errcode = '42501';
  end if;
  if p_submission_id is not null then
    -- La demande est verrouillée : deux envois simultanés se suivent.
    select o.* into v_row from public.purchase_orders o
    where o.organization_id = v_req.organization_id and o.submission_id = p_submission_id;
    if v_row.id is not null then
      if v_row.ordered_by <> auth.uid() or v_row.purchase_request_id <> p_purchase_request_id then
        raise exception 'Cette opération a déjà été enregistrée pour une autre commande.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  if v_req.status <> 'APPROVED' then
    raise exception 'Seule une demande validée se commande.' using errcode = '22023';
  end if;
  if exists (select 1 from public.purchase_approvals a where a.purchase_request_id = v_req.id
             and a.decided_by = auth.uid() and a.decision = 'APPROVED') then
    raise exception 'Vous avez validé cette demande : une autre personne doit passer la commande.' using errcode = '42501';
  end if;
  if p_expected_on < v_today then
    raise exception 'La date de livraison prévue est déjà passée.' using errcode = '22023';
  end if;
  select * into v_cfg from app.get_purchasing_settings(v_req.organization_id);
  v_supplier := app.check_purchase_supplier(v_req.organization_id, p_supplier_id, v_req.kind);

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'Commande invalide : la liste des articles est illisible.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 100 then
    raise exception 'Une commande contient de 1 à 100 articles.' using errcode = '22023';
  end if;
  for v_rec in select l.value as line, l.n from jsonb_array_elements(p_lines) with ordinality as l (value, n) order by l.n loop
    v_label := format('Ligne %s', v_rec.n);
    if jsonb_typeof(v_rec.line) <> 'object' then
      raise exception '% : ligne illisible.', v_label using errcode = '22023';
    end if;
    select i.* into v_item from public.purchase_request_items i
    where i.id = app.json_uuid(v_rec.line, 'request_item_id', v_label || ' : article') and i.purchase_request_id = v_req.id;
    if v_item.id is null then
      raise exception '% : cet article ne vient pas de la demande validée.', v_label using errcode = '22023';
    end if;
    v_label := format('Ligne %s (%s)', v_rec.n, v_item.description);
    if v_item.id = any (v_seen) then
      raise exception '% : cet article figure deux fois.', v_label using errcode = '22023';
    end if;
    v_seen := v_seen || v_item.id;
    if v_item.product_id is not null
       and not exists (select 1 from public.pharmacy_products p where p.id = v_item.product_id and p.status = 'ACTIVE') then
      raise exception '% : ce produit est suspendu ou retiré, il ne se commande plus.', v_label using errcode = '22023';
    end if;
    if v_item.product_id is not null
       and not exists (select 1 from public.pharmacy_products p
                       where p.id = v_item.product_id and p.units_per_purchase_unit = v_item.units_per_unit) then
      raise exception '% : le conditionnement de ce produit a changé depuis la demande. Le pharmacien doit le redemander.', v_label
        using errcode = '22023';
    end if;
    v_qty := app.jsonb_int(v_rec.line -> 'quantity');
    if v_qty is null or v_qty < 1 then
      raise exception '% : la quantité est un nombre entier positif.', v_label using errcode = '22023';
    end if;
    v_left := greatest(v_item.quantity - app.purchase_item_ordered(v_item.id), 0);
    if v_qty > v_left then
      raise exception '% : il reste % à commander sur les % validés (unité : %).', v_label, v_left,
        v_item.quantity, v_item.unit_label using errcode = '22023';
    end if;
    v_price := app.jsonb_int(v_rec.line -> 'unit_price');
    if v_price is null or v_price not between 1 and 1000000000 then
      raise exception '% : indiquez le prix hors taxes, en FCFA entiers.', v_label using errcode = '22023';
    end if;
    v_rate := 0;
    if coalesce(jsonb_typeof(v_rec.line -> 'tax_rate'), 'null') <> 'null' then
      if (v_rec.line ->> 'tax_rate') !~ '^[0-9]{1,3}(\.[0-9]{1,2})?$' then
        raise exception '% : taux de taxe illisible.', v_label using errcode = '22023';
      end if;
      v_rate := (v_rec.line ->> 'tax_rate')::numeric;
      if v_rate > 100 then
        raise exception '% : le taux de taxe va de 0 à 100.', v_label using errcode = '22023';
      end if;
    end if;
    v_subtotal := v_subtotal + v_qty * v_price;
    v_tax := v_tax + round(v_qty * v_price * v_rate / 100);
    v_lines := v_lines || jsonb_build_object('item', v_item.id, 'n', v_rec.n, 'qty', v_qty, 'price', v_price, 'rate', v_rate);
  end loop;
  if v_fee not between 0 and 1000000000 then
    raise exception 'Les frais de livraison sont un montant positif, en FCFA entiers.' using errcode = '22023';
  end if;
  v_total := v_subtotal + v_tax + v_fee;
  if v_total > 100000000000 then
    raise exception 'Le total (% FCFA) est trop grand : vérifiez les quantités et les prix.', app.fcfa(v_total) using errcode = '22023';
  end if;
  -- Le total vu à l'écran est bien celui qui sera enregistré.
  if p_expected_total is distinct from v_total::bigint then
    raise exception 'Le total a changé (% FCFA) : vérifiez la commande avant de l''enregistrer.', app.fcfa(v_total)
      using errcode = '40001';
  end if;
  v_committed := app.purchase_committed_amount(v_req.id) + v_total;

  -- Devis encore valables. À partir du seuil (sur la demande et toutes ses commandes, pour qu'un achat
  -- découpé n'y échappe pas), il en faut assez, sinon une raison ; et une raison aussi si le
  -- choix n'est pas le moins cher, n'a pas de devis, ou dépasse son propre devis.
  select count(*), min(q.total_amount) into v_quotes, v_cheapest
  from public.purchase_quotes q
  where q.purchase_request_id = v_req.id and q.status = 'ACTIVE' and (q.valid_until is null or q.valid_until >= v_today);
  select q.* into v_quote from public.purchase_quotes q
  where q.purchase_request_id = v_req.id and q.supplier_id = p_supplier_id and q.status = 'ACTIVE'
    and (q.valid_until is null or q.valid_until >= v_today);
  if v_selection is null then
    if greatest(v_req.estimated_total, v_committed) >= v_cfg.high_value_threshold and v_quotes < v_cfg.quotes_required then
      raise exception 'À partir de % FCFA, il faut % devis valables (il y en a %) ou une raison écrite.',
        app.fcfa(v_cfg.high_value_threshold), v_cfg.quotes_required, v_quotes using errcode = '22023';
    end if;
    if v_quotes > 0 and v_quote.id is null then
      raise exception 'Aucun devis valable de % n''est noté : notez-le, ou écrivez pourquoi vous choisissez ce fournisseur.',
        v_supplier.name using errcode = '22023';
    end if;
    if v_quote.total_amount > v_cheapest then
      raise exception 'Ce fournisseur n''a pas fait l''offre la moins chère : écrivez pourquoi vous le choisissez.'
        using errcode = '22023';
    end if;
    v_supplied := v_total + app.purchase_committed_amount(v_req.id, p_supplier_id);
    if v_supplied > v_quote.total_amount then
      raise exception 'Avec cette commande, % dépasse son devis (% FCFA au lieu de %) : écrivez pourquoi.',
        v_supplier.name, app.fcfa(v_supplied), app.fcfa(v_quote.total_amount) using errcode = '22023';
    end if;
  end if;
  v_over := v_committed > app.purchase_authorized_amount(v_req);

  insert into public.purchase_orders (organization_id, facility_id, purchase_request_id, kind, requested_by, supplier_id,
                                      supplier_name, quote_id, selection_reason, order_date, expected_on, payment_days, notes,
                                      subtotal, tax_amount, delivery_fee, total_amount, status, approval_amount,
                                      approval_order_ids, ordered_by, issued_at,
                                      submission_id)
  values (v_req.organization_id, v_req.facility_id, v_req.id, v_req.kind, v_req.requested_by, p_supplier_id,
          v_supplier.name, v_quote.id, v_selection, v_today, p_expected_on, v_supplier.payment_days,
          app.optional_text(p_notes, 500, 'Remarques'), v_subtotal, v_tax, v_fee, v_total,
          case when v_over then 'TO_APPROVE' else 'ISSUED' end, case when v_over then v_committed end,
          case when v_over then array(select o.id from public.purchase_orders o where o.purchase_request_id = v_req.id
                                      and o.status in ('TO_APPROVE', 'ISSUED', 'CLOSED')) else '{}' end, auth.uid(),
          case when not v_over then now() end, p_submission_id)
  returning * into v_row;
  insert into public.purchase_order_items (organization_id, facility_id, purchase_order_id, purchase_request_id, purchase_request_item_id, line_number,
                                           product_id, description, unit_label, units_per_unit, quantity, unit_price, tax_rate)
  select v_row.organization_id, v_row.facility_id, v_row.id, v_req.id, i.id, (l.value ->> 'n')::int, i.product_id, i.description, i.unit_label, i.units_per_unit,
         (l.value ->> 'qty')::int, (l.value ->> 'price')::numeric, (l.value ->> 'rate')::numeric
  from jsonb_array_elements(v_lines) l join public.purchase_request_items i on i.id = (l.value ->> 'item')::uuid;
  perform app.emit_event('purchasing.order_created', 'purchase_order', v_row.id, v_row.facility_id,
                         jsonb_build_object('status', v_row.status));
  return v_row;
end;
$$;
comment on function public.create_purchase_order is
  'Passe une commande sur une demande validée ; un dépassement du montant validé attend une nouvelle validation (purchasing.order).';

create or replace function public.decide_purchase_order(
  p_id uuid, p_decision text, p_reason text, p_expected_updated_at timestamptz
)
returns public.purchase_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row      public.purchase_orders := app.lock_purchase_order(p_id);
  v_req      public.purchase_requests;
  v_reason   text := app.optional_text(p_reason, 300, 'Motif');
  v_capacity text;
  v_missing  text[];
begin
  if not (app.has_permission('purchasing.approve', v_row.facility_id)
          or app.has_permission('purchasing.approve_high', v_row.facility_id)) then
    raise exception 'Vous n''avez pas le droit de valider une commande.' using errcode = '42501';
  end if;
  -- Exception : le directeur qui a fait la demande donne lui-même l'accord de la direction sur un
  -- dépassement ; les finances valident de toute façon.
  select r.* into v_req from public.purchase_requests r where r.id = v_row.purchase_request_id;
  if auth.uid() = v_row.ordered_by
     or (auth.uid() = v_req.created_by and auth.uid() <> v_row.requested_by)
     or (auth.uid() = v_row.requested_by and not app.has_permission('purchasing.approve_high', v_row.facility_id)) then
    raise exception 'Ni le demandeur ni celui qui passe la commande ne la valident.' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('APPROVED', 'REFUSED') then
    raise exception 'Décision : valider ou refuser.' using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette commande a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  if v_row.status <> 'TO_APPROVE' then
    raise exception 'Cette commande n''est pas à valider.' using errcode = '22023';
  end if;
  if p_decision = 'REFUSED' and v_reason is null then
    raise exception 'Indiquez le motif du refus.' using errcode = '22023';
  end if;
  if exists (select 1 from public.purchase_approvals a where a.purchase_order_id = p_id
             and a.decision = 'APPROVED' and a.decided_by = auth.uid()) then
    raise exception 'Vous avez déjà validé cette commande : une autre personne doit la valider.' using errcode = '22023';
  end if;
  v_missing := app.purchase_missing_capacities(v_req, p_id, 1, v_row.approval_amount);
  if auth.uid() = v_row.requested_by then
    v_missing := array_remove(v_missing, 'FINANCE');
    if cardinality(v_missing) = 0 then
      raise exception 'Vous avez fait la demande : le directeur financier valide cette commande.' using errcode = '42501';
    end if;
  end if;
  v_capacity := app.purchase_decider_capacity(v_row.facility_id, v_missing);
  if p_decision = 'APPROVED' then
    perform app.check_purchase_supplier(v_row.organization_id, v_row.supplier_id, v_row.kind);
  end if;
  insert into public.purchase_approvals (organization_id, facility_id, purchase_request_id, purchase_order_id, round,
                                         capacity, decision, amount, reason, decided_by)
  values (v_row.organization_id, v_row.facility_id, v_row.purchase_request_id, p_id, 1, v_capacity, p_decision,
          v_row.approval_amount, v_reason, auth.uid());
  if p_decision = 'REFUSED' then
    update public.purchase_orders set status = 'REFUSED', ended_at = now(), ended_by = auth.uid(), end_reason = v_reason
    where id = p_id returning * into v_row;
  elsif cardinality(app.purchase_missing_capacities(v_req, p_id, 1, v_row.approval_amount)) = 0 then
    update public.purchase_orders set status = 'ISSUED', issued_at = now() where id = p_id returning * into v_row;
  else
    update public.purchase_orders set updated_at = now() where id = p_id returning * into v_row;
  end if;
  perform app.emit_event('purchasing.order_decided', 'purchase_order', v_row.id, v_row.facility_id,
                         jsonb_build_object('decision', p_decision, 'status', v_row.status));
  return v_row;
end;
$$;
comment on function public.decide_purchase_order is 'Valide ou refuse une commande qui dépasse le montant validé (mêmes règles que la demande).';

-- end_purchase_order : annule (rien reçu) ou solde (reçue en partie, le reste n'est plus attendu).
create or replace function public.end_purchase_order(p_id uuid, p_reason text)
returns public.purchase_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row      public.purchase_orders := app.lock_purchase_order(p_id);
  v_reason   text := app.optional_text(p_reason, 300, 'Motif');
  v_received boolean;
  v_complete boolean;
begin
  if not app.has_permission('purchasing.order', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit d''annuler ou de solder une commande.' using errcode = '42501';
  end if;
  if v_row.status not in ('TO_APPROVE', 'ISSUED') then
    raise exception 'Cette commande est déjà terminée.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez le motif.' using errcode = '22023';
  end if;
  select bool_or(app.purchase_item_received(i.id) > 0),
         bool_and(app.purchase_item_received(i.id) >= i.quantity::bigint * i.units_per_unit)
    into v_received, v_complete
  from public.purchase_order_items i where i.purchase_order_id = p_id;
  if v_complete then
    raise exception 'Cette commande est entièrement reçue : rien à solder.' using errcode = '22023';
  end if;
  update public.purchase_orders
     set status = case when v_received then 'CLOSED' else 'CANCELLED' end, ended_at = now(), ended_by = auth.uid(),
         end_reason = v_reason
   where id = p_id returning * into v_row;
  perform app.emit_event('purchasing.order_ended', 'purchase_order', v_row.id, v_row.facility_id,
                         jsonb_build_object('status', v_row.status));
  return v_row;
end;
$$;
comment on function public.end_purchase_order is
  'Annule une commande dont rien n''est reçu, ou solde une commande reçue en partie (purchasing.order).';

-- reopen_purchase_order : une commande soldée trop tôt attend de nouveau sa livraison (reste enfin
-- livré, réception à corriger), si ce reste n'a pas été recommandé entre-temps.
create or replace function public.reopen_purchase_order(p_id uuid, p_reason text)
returns public.purchase_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.purchase_orders := app.lock_purchase_order(p_id);
  v_req    public.purchase_requests;
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_name   text;
begin
  if not app.has_permission('purchasing.order', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de rouvrir une commande.' using errcode = '42501';
  end if;
  if v_row.status <> 'CLOSED' then
    raise exception 'Seule une commande soldée se rouvre.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi vous rouvrez cette commande.' using errcode = '22023';
  end if;
  perform app.check_purchase_supplier(v_row.organization_id, v_row.supplier_id, v_row.kind);
  update public.purchase_orders
     set status = 'ISSUED', ended_at = null, ended_by = null, end_reason = null, reopened_at = now(), reopened_by = auth.uid(),
         reopen_reason = v_reason
   where id = p_id returning * into v_row;
  -- Elle compte de nouveau en entier : quantités et montant doivent encore tenir.
  select i.description into v_name
  from public.purchase_order_items i join public.purchase_request_items r on r.id = i.purchase_request_item_id
  where i.purchase_order_id = p_id and app.purchase_item_ordered(r.id) > r.quantity limit 1;
  if found then
    raise exception 'Le reste a déjà été recommandé ailleurs (%) : cette commande ne se rouvre pas.', v_name using errcode = '22023';
  end if;
  select r.* into v_req from public.purchase_requests r where r.id = v_row.purchase_request_id;
  if exists (select 1 from public.purchase_orders o where o.purchase_request_id = v_req.id and o.id <> p_id
             and o.status in ('TO_APPROVE', 'ISSUED', 'CLOSED'))
     and app.purchase_committed_amount(v_req.id) > app.purchase_authorized_amount(v_req) then
    raise exception 'Avec les autres commandes de la demande, le montant validé serait dépassé : cette commande ne se rouvre pas.'
      using errcode = '22023';
  end if;
  perform app.emit_event('purchasing.order_reopened', 'purchase_order', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.reopen_purchase_order is
  'Rouvre une commande soldée trop tôt, si le reste n''a pas été recommandé (purchasing.order).';

-- =============================================================================
-- Réceptions
-- =============================================================================
-- Commande soldée dont une réception a été annulée depuis et pas encore ressaisie : une réception de
-- remplacement par réception annulée, pas plus.
create or replace function app.purchase_order_correctable(p_order_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select o.status = 'CLOSED'
         and count(*) filter (where x.cancelled_at >= o.ended_at)
             > count(*) filter (where x.cancelled_at is null and x.created_at >= o.ended_at)
  from public.purchase_orders o
  join (select r.purchase_order_id, r.cancelled_at, r.created_at from public.purchase_receipts r
        union all
        select l.purchase_order_id, pr.cancelled_at, pr.created_at
        from public.purchase_order_pharmacy_receipts l join public.pharmacy_receipts pr on pr.id = l.pharmacy_receipt_id) x
    on x.purchase_order_id = o.id
  where o.id = p_order_id
  group by o.id
$$;
revoke all on function app.purchase_order_correctable(uuid) from public;

create or replace function app.check_purchase_reception(p_order public.purchase_orders, p_received_on date)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_order.ordered_by = auth.uid() then
    raise exception 'Celui qui a passé la commande ne reçoit pas la livraison.' using errcode = '42501';
  end if;
  if p_order.status = 'CLOSED' and not coalesce(app.purchase_order_correctable(p_order.id), false) then
    raise exception 'Cette commande est soldée : demandez au responsable des achats de la rouvrir.' using errcode = '22023';
  elsif p_order.status not in ('ISSUED', 'CLOSED') then
    raise exception 'Cette commande n''attend pas de livraison (à valider, refusée ou annulée).' using errcode = '22023';
  end if;
  if p_received_on > app.org_today(p_order.organization_id) or p_received_on < p_order.order_date then
    raise exception 'Date de réception : entre la commande (%) et aujourd''hui.', to_char(p_order.order_date, 'DD/MM/YYYY')
      using errcode = '22023';
  end if;
end;
$$;
revoke all on function app.check_purchase_reception(public.purchase_orders, date) from public;

-- Après la correction d'une réception d'une commande soldée : ce qui a été recommandé ailleurs entre-temps
-- et ce qui est reçu ici ne dépassent pas la demande.
create or replace function app.check_corrected_reception(p_order public.purchase_orders)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_name text;
  v_req  public.purchase_requests;
begin
  if p_order.status = 'CLOSED' then
    select i.description into v_name
    from public.purchase_order_items i join public.purchase_request_items r on r.id = i.purchase_request_item_id
    where i.purchase_order_id = p_order.id and app.purchase_item_ordered(r.id) > r.quantity limit 1;
    if found then
      raise exception '% : le reste a été recommandé ailleurs, la quantité reçue ici dépasserait la demande.', v_name
        using errcode = '22023';
    end if;
    select r.* into v_req from public.purchase_requests r where r.id = p_order.purchase_request_id;
    if exists (select 1 from public.purchase_orders o where o.purchase_request_id = v_req.id and o.id <> p_order.id
               and o.status in ('TO_APPROVE', 'ISSUED', 'CLOSED'))
       and app.purchase_committed_amount(v_req.id) > app.purchase_authorized_amount(v_req) then
      raise exception 'Avec les autres commandes de la demande, le montant validé serait dépassé : voyez avec le responsable des achats.'
        using errcode = '22023';
    end if;
  end if;
end;
$$;
revoke all on function app.check_corrected_reception(public.purchase_orders) from public;

-- receive_purchase_order : achats généraux. p_lines = [{order_item_id, quantity_received,
-- quantity_rejected, reject_reason}]. Par le demandeur, ou par purchasing.receive (accueil).
create or replace function public.receive_purchase_order(
  p_order_id             uuid,
  p_lines                jsonb,
  p_received_on          date default null,
  p_delivery_note_number text default null,
  p_notes                text default null,
  p_submission_id        uuid default null
)
returns public.purchase_receipts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order    public.purchase_orders := app.lock_purchase_order(p_order_id);
  v_on       date := coalesce(p_received_on, app.org_today(v_order.organization_id));
  v_row      public.purchase_receipts;
  v_rec      record;
  v_label    text;
  v_item     public.purchase_order_items;
  v_qty      bigint;
  v_rejected bigint;
  v_reason   text;
  v_left     bigint;
begin
  if v_order.kind <> 'GENERAL' then
    raise exception 'Cette commande de produits de santé se reçoit à la pharmacie.' using errcode = '22023';
  end if;
  if not (app.has_permission('purchasing.receive', v_order.facility_id)
          or (v_order.requested_by = auth.uid() and app.has_permission('purchasing.request', v_order.facility_id))) then
    raise exception 'La livraison est notée par le demandeur ou par l''accueil.' using errcode = '42501';
  end if;
  if p_submission_id is not null then
    select r.* into v_row from public.purchase_receipts r
    where r.organization_id = v_order.organization_id and r.submission_id = p_submission_id;
    if v_row.id is not null then
      if v_row.received_by <> auth.uid() or v_row.purchase_order_id <> p_order_id then
        raise exception 'Cette opération a déjà été enregistrée pour une autre livraison.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  perform app.check_purchase_reception(v_order, v_on);
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'Réception invalide : la liste des articles est illisible.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 100 then
    raise exception 'Indiquez de 1 à 100 articles livrés.' using errcode = '22023';
  end if;
  insert into public.purchase_receipts (organization_id, facility_id, purchase_order_id, received_on, delivery_note_number,
                                        notes, received_by, submission_id)
  values (v_order.organization_id, v_order.facility_id, p_order_id, v_on,
          app.optional_text(p_delivery_note_number, 50, 'Numéro du bon de livraison'),
          app.optional_text(p_notes, 500, 'Remarques'), auth.uid(), p_submission_id)
  returning * into v_row;
  for v_rec in select l.value as line, l.n from jsonb_array_elements(p_lines) with ordinality as l (value, n) order by l.n loop
    v_label := format('Ligne %s', v_rec.n);
    if jsonb_typeof(v_rec.line) <> 'object' then
      raise exception '% : ligne illisible.', v_label using errcode = '22023';
    end if;
    select i.* into v_item from public.purchase_order_items i
    where i.id = app.json_uuid(v_rec.line, 'order_item_id', v_label || ' : article') and i.purchase_order_id = p_order_id;
    if v_item.id is null then
      raise exception '% : cet article n''est pas dans la commande.', v_label using errcode = '22023';
    end if;
    v_label := format('Ligne %s (%s)', v_rec.n, v_item.description);
    if exists (select 1 from public.purchase_receipt_items ri
               where ri.purchase_receipt_id = v_row.id and ri.purchase_order_item_id = v_item.id) then
      raise exception '% : cet article figure deux fois.', v_label using errcode = '22023';
    end if;
    v_qty := app.jsonb_int(v_rec.line -> 'quantity_received');
    v_rejected := case when coalesce(jsonb_typeof(v_rec.line -> 'quantity_rejected'), 'null') = 'null' then 0
                       else app.jsonb_int(v_rec.line -> 'quantity_rejected') end;
    if v_qty is null or v_rejected is null or v_qty > 1000000 or v_rejected > 1000000 or v_qty + v_rejected = 0 then
      raise exception '% : indiquez la quantité reçue ou refusée, en nombres entiers.', v_label using errcode = '22023';
    end if;
    v_left := greatest(v_item.quantity - app.purchase_item_received(v_item.id), 0);
    if v_qty > v_left then
      raise exception '% : il reste % à recevoir sur les % commandés (unité : %).', v_label, v_left,
        v_item.quantity, v_item.unit_label using errcode = '22023';
    end if;
    v_reason := app.json_text(v_rec.line, 'reject_reason', 300, v_label || ' : motif du refus');
    if v_rejected > 0 and v_reason is null then
      raise exception '% : indiquez pourquoi des articles sont refusés.', v_label using errcode = '22023';
    end if;
    insert into public.purchase_receipt_items (organization_id, facility_id, purchase_receipt_id, purchase_order_id, purchase_order_item_id,
                                               quantity_received, quantity_rejected, reject_reason)
    values (v_order.organization_id, v_order.facility_id, v_row.id, p_order_id, v_item.id, v_qty, v_rejected, case when v_rejected > 0 then v_reason end);
  end loop;
  perform app.check_corrected_reception(v_order);
  perform app.emit_event('purchasing.order_received', 'purchase_order', p_order_id, v_order.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.receive_purchase_order is
  'Note une livraison hors pharmacie, en une ou plusieurs fois (demandeur ou purchasing.receive, jamais celui qui a commandé).';

create or replace function public.cancel_purchase_receipt(p_receipt_id uuid, p_reason text)
returns public.purchase_receipts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.purchase_receipts;
  v_order  public.purchase_orders;
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  select r.* into v_row from public.purchase_receipts r
  where r.id = p_receipt_id and r.organization_id = app.current_organization_id();
  if v_row.id is null then
    raise exception 'Cette réception est introuvable.' using errcode = 'P0002';
  end if;
  v_order := app.lock_purchase_order(v_row.purchase_order_id);
  if v_order.ordered_by = auth.uid()
     or not (app.has_permission('purchasing.receive', v_order.facility_id)
             or (v_order.requested_by = auth.uid() and app.has_permission('purchasing.request', v_order.facility_id))) then
    raise exception 'Vous n''avez pas le droit d''annuler cette réception.' using errcode = '42501';
  end if;
  select r.* into v_row from public.purchase_receipts r where r.id = p_receipt_id for update;
  if v_row.cancelled_at is not null then
    raise exception 'Cette réception est déjà annulée.' using errcode = '22023';
  end if;
  if v_row.created_at < now() - interval '7 days' then
    raise exception 'Une réception ne s''annule que dans les 7 jours.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi vous annulez cette réception.' using errcode = '22023';
  end if;
  update public.purchase_receipts set cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
  where id = p_receipt_id returning * into v_row;
  perform app.emit_event('purchasing.receipt_cancelled', 'purchase_order', v_order.id, v_order.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.cancel_purchase_receipt is 'Annule une réception mal saisie, dans les 7 jours, même si la commande est soldée (la bonne quantité se saisit ensuite).';

-- receive_pharmacy_order : livraison d'une commande de produits de santé. Même saisie que
-- record_pharmacy_receipt (qui fait l'entrée en stock et tous ses contrôles) ; le fournisseur et la
-- référence viennent de la commande ; sans coût saisi, le prix commandé (taxes comprises) sert.
create or replace function public.receive_pharmacy_order(
  p_order_id             uuid,
  p_lines                jsonb,
  p_invoice_number       text default null,
  p_delivery_note_number text default null,
  p_received_on          date default null,
  p_notes                text default null,
  p_submission_id        uuid default null
)
returns public.pharmacy_receipts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.purchase_orders := app.lock_purchase_order(p_order_id);
  v_on    date := coalesce(p_received_on, app.org_today(v_order.organization_id));
  v_row   public.pharmacy_receipts;
  v_lines jsonb := p_lines;
  v_bad   record;
begin
  if v_order.kind <> 'HEALTH' then
    raise exception 'Cette commande ne contient pas de produits de santé.' using errcode = '22023';
  end if;
  if not app.has_permission('pharmacy.receive', v_order.facility_id) then
    raise exception 'Vous n''avez pas le droit d''enregistrer une réception dans cet établissement.' using errcode = '42501';
  end if;
  if p_submission_id is not null then
    select pr.* into v_row from public.pharmacy_receipts pr
    where pr.organization_id = v_order.organization_id and pr.request_id = p_submission_id;
    if v_row.id is not null then
      if v_row.received_by <> auth.uid()
         or not exists (select 1 from public.purchase_order_pharmacy_receipts l
                        where l.pharmacy_receipt_id = v_row.id and l.purchase_order_id = p_order_id) then
        raise exception 'Cette opération a déjà été enregistrée pour une autre livraison.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  perform app.check_purchase_reception(v_order, v_on);
  if jsonb_typeof(p_lines) = 'array' then
    -- Une « boîte » d'aujourd'hui n'est plus celle qui a été commandée : seules les unités sont sûres.
    select p.name into v_bad
    from jsonb_array_elements(p_lines) l
    join public.purchase_order_items i on i.purchase_order_id = p_order_id and jsonb_typeof(l) = 'object'
                                          and i.product_id::text = lower(l ->> 'product_id')
    join public.pharmacy_products p on p.id = i.product_id and p.units_per_purchase_unit <> i.units_per_unit
    where coalesce(jsonb_typeof(l -> 'packs'), 'null') <> 'null' or coalesce(jsonb_typeof(l -> 'pack_cost'), 'null') <> 'null'
    limit 1;
    if found then
      raise exception '% : le conditionnement a changé depuis la commande, saisissez la quantité et le coût en unités.', v_bad.name
        using errcode = '22023';
    end if;
    select coalesce(jsonb_agg(
             case when i.id is not null
                       and coalesce(jsonb_typeof(l.value -> 'unit_cost'), 'null') = 'null'
                       and coalesce(jsonb_typeof(l.value -> 'pack_cost'), 'null') = 'null'
                  then l.value || jsonb_build_object('pack_cost', round((i.line_subtotal + i.line_tax) / i.quantity)::bigint)
                  else l.value end order by l.n), '[]'::jsonb)
      into v_lines
    from jsonb_array_elements(p_lines) with ordinality as l (value, n)
    left join public.purchase_order_items i
      on i.purchase_order_id = p_order_id and jsonb_typeof(l.value) = 'object'
         and i.product_id::text = lower(l.value ->> 'product_id')
         -- Seulement si le conditionnement du produit n'a pas changé depuis la commande.
         and i.units_per_unit = (select p.units_per_purchase_unit from public.pharmacy_products p where p.id = i.product_id);
  end if;
  perform set_config('sigap.purchase_order_receipt', 'on', true);
  v_row := public.record_pharmacy_receipt(v_order.facility_id, v_order.supplier_id, v_lines, p_invoice_number,
                                          p_delivery_note_number, v_order.order_number, v_on, p_notes, p_submission_id);
  perform set_config('sigap.purchase_order_receipt', '', true);
  insert into public.purchase_order_pharmacy_receipts (pharmacy_receipt_id, purchase_order_id, organization_id, facility_id)
  values (v_row.id, p_order_id, v_order.organization_id, v_order.facility_id);
  -- Seulement ce qui est commandé, et pas plus.
  select p.name into v_bad
  from public.pharmacy_stock_movements m join public.pharmacy_products p on p.id = m.product_id
  where m.receipt_id = v_row.id
    and not exists (select 1 from public.purchase_order_items i where i.purchase_order_id = p_order_id and i.product_id = m.product_id)
  limit 1;
  if found then
    raise exception '% n''est pas dans la commande % : recevez-le à part, sans commande.', v_bad.name, v_order.order_number
      using errcode = '22023';
  end if;
  select i.description, i.quantity::bigint * i.units_per_unit as ordered, app.purchase_item_received(i.id) as received into v_bad
  from public.purchase_order_items i
  where i.purchase_order_id = p_order_id and app.purchase_item_received(i.id) > i.quantity::bigint * i.units_per_unit
  limit 1;
  if found then
    raise exception '% : % unités reçues en tout pour % commandées. Ce qui est en plus (unités gratuites…) se reçoit à part, sans indiquer le numéro de commande.',
      v_bad.description, v_bad.received, v_bad.ordered using errcode = '22023';
  end if;
  perform app.check_corrected_reception(v_order);
  perform app.emit_event('purchasing.order_received', 'purchase_order', p_order_id, v_order.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.receive_pharmacy_order is
  'Reçoit à la pharmacie une commande de produits de santé : entrée en stock et lien avec la commande (pharmacy.receive).';

-- =============================================================================
-- Lecture : avancement, livraisons attendues, besoins de la pharmacie
-- =============================================================================
create or replace function public.purchase_request_progress(p_request_id uuid)
returns table (request_item_id uuid, line_number integer, quantity integer, quantity_ordered bigint, quantity_left bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (
       select 1 from public.purchase_requests r
       where r.id = p_request_id and r.organization_id = app.current_organization_id()
         and app.can_read_purchase(r.facility_id, r.requested_by, r.kind)) then
    raise exception 'Cette demande d''achat est introuvable.' using errcode = 'P0002';
  end if;
  return query
  select i.id, i.line_number, i.quantity, x.ordered, greatest(i.quantity - x.ordered, 0)
  from public.purchase_request_items i
  cross join lateral (select app.purchase_item_ordered(i.id) as ordered) x
  where i.purchase_request_id = p_request_id order by i.line_number;
end;
$$;
comment on function public.purchase_request_progress is 'Quantités demandées, commandées et restantes d''une demande, en unités d''achat.';

create or replace function public.purchase_order_progress(p_order_id uuid)
returns table (order_item_id uuid, line_number integer, units_ordered bigint, units_received bigint, units_left bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (
       select 1 from public.purchase_orders o
       where o.id = p_order_id and o.organization_id = app.current_organization_id()
         and app.can_read_purchase(o.facility_id, o.requested_by, o.kind)) then
    raise exception 'Cette commande est introuvable.' using errcode = 'P0002';
  end if;
  return query
  select i.id, i.line_number, i.quantity::bigint * i.units_per_unit, x.received,
         greatest(i.quantity::bigint * i.units_per_unit - x.received, 0)
  from public.purchase_order_items i
  cross join lateral (select app.purchase_item_received(i.id) as received) x
  where i.purchase_order_id = p_order_id order by i.line_number;
end;
$$;
comment on function public.purchase_order_progress is
  'Quantités commandées, reçues et attendues d''une commande, en unités de stock (unités d''achat × units_per_unit).';

-- purchase_deliveries : livraisons hors pharmacie attendues, SANS les prix (demandeur, accueil,
-- ou purchasing.view).
create or replace function public.purchase_deliveries(p_facility_id uuid)
returns table (
  order_id uuid, order_number varchar, supplier_name varchar, order_date date, expected_on date, requester_name varchar,
  can_receive boolean, order_item_id uuid, line_number integer, description varchar, unit_label varchar,
  quantity_ordered integer, quantity_received bigint, quantity_left bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_receive boolean;
  v_request boolean;
  v_view    boolean;
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) then
    raise exception 'Vous n''avez pas accès aux livraisons de cet établissement.' using errcode = '42501';
  end if;
  v_receive := app.has_permission('purchasing.receive', p_facility_id);
  v_request := app.has_permission('purchasing.request', p_facility_id);
  v_view := app.has_permission('purchasing.view', p_facility_id);
  if not (v_receive or v_request or v_view) then
    raise exception 'Vous n''avez pas accès aux livraisons de cet établissement.' using errcode = '42501';
  end if;
  return query
  select o.id, o.order_number, o.supplier_name, o.order_date, o.expected_on, pr.display_name::varchar,
         o.ordered_by <> auth.uid() and (v_receive or (v_request and o.requested_by = auth.uid())),
         i.id, i.line_number, i.description, i.unit_label, i.quantity, x.received, i.quantity - x.received
  from public.purchase_orders o
  join public.profiles pr on pr.id = o.requested_by
  join public.purchase_order_items i on i.purchase_order_id = o.id
  cross join lateral (select app.purchase_item_received(i.id) as received) x
  where o.facility_id = p_facility_id and o.kind = 'GENERAL'
    and (o.status = 'ISSUED' or (o.status = 'CLOSED' and app.purchase_order_correctable(o.id)))
    and (v_receive or v_view or o.requested_by = auth.uid())
    and exists (select 1 from public.purchase_order_items j
                where j.purchase_order_id = o.id and app.purchase_item_received(j.id) < j.quantity)
  order by o.expected_on nulls last, o.order_number, i.line_number;
end;
$$;
comment on function public.purchase_deliveries is 'Livraisons hors pharmacie encore attendues, sans les prix (demandeur, accueil ou purchasing.view).';

-- pharmacy_purchase_needs : produits sous leur stock minimum, ce qui est déjà demandé ou commandé, et
-- la quantité proposée (jusqu'au stock maximum, sinon deux fois le minimum), en unités d'achat.
create or replace function public.pharmacy_purchase_needs(p_facility_id uuid)
returns table (
  product_id uuid, code varchar, name varchar, unit_label varchar, units_per_unit integer, minimum_stock integer,
  maximum_stock integer, quantity_available bigint, quantity_expected bigint, suggested_quantity bigint, last_unit_cost bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.current_organization_id();
  v_today date;
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('pharmacy.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au stock de la pharmacie de cet établissement.' using errcode = '42501';
  end if;
  v_today := app.org_today(v_org);
  return query
  with need as (
    select p.id, p.code, p.name, coalesce(p.purchase_unit, p.dispensing_unit) as unit_label,
           p.units_per_purchase_unit as factor, p.minimum_stock, p.maximum_stock,
           (select coalesce(sum(b.quantity_available), 0) from public.pharmacy_batches b
            where b.facility_id = p_facility_id and b.product_id = p.id and b.status = 'AVAILABLE'
              and b.expiry_date >= v_today)::bigint as available,
           -- Attendu : lignes de demandes en cours pas encore commandées, et commandes pas encore reçues.
           (select coalesce(sum(greatest(i.quantity - app.purchase_item_ordered(i.id), 0) * i.units_per_unit), 0)
            from public.purchase_request_items i join public.purchase_requests r on r.id = i.purchase_request_id
            where i.product_id = p.id and r.facility_id = p_facility_id
              and r.status in ('SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED'))::bigint
           + (select coalesce(sum(greatest(i.quantity::bigint * i.units_per_unit - app.purchase_item_received(i.id), 0)), 0)
              from public.purchase_order_items i join public.purchase_orders o on o.id = i.purchase_order_id
              where i.product_id = p.id and o.facility_id = p_facility_id and o.status in ('TO_APPROVE', 'ISSUED'))::bigint
             as expected,
           (select b.unit_cost from public.pharmacy_batches b
            join public.pharmacy_receipts pr on pr.id = b.receipt_id
            where b.facility_id = p_facility_id and b.product_id = p.id and b.unit_cost is not null
            order by pr.received_on desc, b.created_at desc limit 1) as cost
    from public.pharmacy_products p
    where p.organization_id = v_org and p.status = 'ACTIVE' and p.minimum_stock > 0
  )
  select n.id, n.code, n.name, n.unit_label, n.factor, n.minimum_stock, n.maximum_stock, n.available, n.expected,
         ceil(greatest(coalesce(n.maximum_stock, n.minimum_stock::bigint * 2) - n.available - n.expected, 0)::numeric
              / n.factor)::bigint,
         round(n.cost * n.factor)::bigint
  from need n
  where n.available < n.minimum_stock
  order by n.name;
end;
$$;
comment on function public.pharmacy_purchase_needs is
  'Produits de la pharmacie sous leur minimum, quantité attendue et quantité proposée à l''achat (pharmacy.view).';

-- -----------------------------------------------------------------------------
-- Droits d'exécution (utilisateurs connectés seulement : chaque geste est signé par son auteur)
-- -----------------------------------------------------------------------------
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('set_purchasing_settings', 'save_general_supplier', 'set_supplier_payment_days', 'add_health_supplier',
                        'submit_purchase_request', 'update_purchase_request', 'cancel_purchase_request',
                        'decide_purchase_request', 'close_purchase_request', 'record_purchase_quote',
                        'withdraw_purchase_quote', 'create_purchase_order', 'decide_purchase_order', 'end_purchase_order', 'reopen_purchase_order',
                        'receive_purchase_order', 'cancel_purchase_receipt', 'receive_pharmacy_order',
                        'purchase_request_progress', 'purchase_order_progress', 'purchase_deliveries',
                        'pharmacy_purchase_needs')
  loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
