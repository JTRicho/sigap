-- =============================================================================
-- SIGAP - Magasin de la clinique (étape 1 du circuit voulu par Richo, 28/12/2026)
-- Le magasin alimente d'une part la pharmacie en produits médicaux et consommables, d'autre part
-- tous les services en fournitures (entretien, bureau, informatique…).
--   * Un article (store_items) est MEDICAL (un produit de la pharmacie : nom, unités et statut
--     viennent de sa fiche, tenue par le pharmacien) ou GENERAL (fiche tenue par le magasinier).
--     Le magasinier règle le seuil critique des deux.
--   * Une ligne d'entrée = un lot (store_lots). Les produits médicaux ont un numéro de lot et une
--     péremption, et ne viennent que d'un fournisseur agréé.
--   * Les services demandent des fournitures (GENERAL), la pharmacie demande des produits médicaux.
--     Le magasinier sert, lot par lot, et n'est jamais celui qui demande ni celui qui reçoit.
--   * Un envoi à la pharmacie est EN ROUTE jusqu'au contrôle du pharmacien : ce qu'il accepte entre
--     dans le stock de la pharmacie (réception REC), ce qu'il refuse revient au magasin.
--   * Une remise, un envoi pas encore contrôlé ou une perte notés par erreur s'annulent (7 jours).
-- La demande d'achat au seuil critique (avis motivé, accord du directeur) et la réception des
-- commandes au magasin viendront dans les étapes suivantes. D'ici là, la pharmacie peut encore
-- recevoir directement une commande de produits de santé.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Rôle, droits, numéros
-- -----------------------------------------------------------------------------
insert into public.permissions (code, module, action, description) values
  ('store.view',           'store', 'view',           'Consulter le stock du magasin, ses entrées et ses sorties'),
  ('store.manage_catalog', 'store', 'manage_catalog', 'Tenir les fiches des fournitures et régler les seuils critiques'),
  ('store.receive',        'store', 'receive',        'Enregistrer les entrées au magasin'),
  ('store.issue',          'store', 'issue',          'Servir les demandes des services et de la pharmacie'),
  ('store.manage_stock',   'store', 'manage_stock',   'Bloquer un lot, noter une perte, une casse ou une péremption'),
  ('store.request',        'store', 'request',        'Demander des fournitures au magasin');

insert into public.roles (code, name, description, is_active) values
  ('MAGASINIER', 'Magasinier', 'Stock du magasin : entrées, sorties vers la pharmacie et les services, seuils critiques', true);
comment on table public.roles is 'Référentiel des rôles (23 rôles, 22 actifs).';

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('MAGASINIER',          array['store.view', 'store.manage_catalog', 'store.receive', 'store.issue', 'store.manage_stock', 'hr.self']),
  ('ACHETEUR',            array['store.view', 'store.request']),
  ('DIRECTEUR_FINANCIER', array['store.view', 'store.request']),
  ('DIRECTEUR',           array['store.view', 'store.request']),
  ('COMPTABLE',           array['store.view', 'store.request']),
  ('AUDITEUR',            array['store.view'])
) as v (role_code, perms)
join public.roles r on r.code = v.role_code
cross join lateral unnest(v.perms) as perm (code)
join public.permissions p on p.code = perm.code;
-- Tous les services demandent des fournitures.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r cross join public.permissions p
where p.code = 'store.request' and r.code not in ('MAGASINIER', 'AUDITEUR')
on conflict do nothing;

insert into public.numbering_sequences (organization_id, facility_id, document_type, prefix)
select s.organization_id, s.facility_id, v.document_type, v.prefix
from public.numbering_sequences s
cross join (values ('STORE_RECEIPT', 'BEM'), ('STORE_REQUEST', 'DMG'), ('STORE_HANDOVER', 'BSM')) as v (document_type, prefix)
where s.document_type = 'PHARMACY_RECEIPT';

-- -----------------------------------------------------------------------------
-- Articles
-- -----------------------------------------------------------------------------
create table public.store_items (
  id                      uuid primary key default gen_random_uuid(),
  organization_id         uuid         not null references public.organizations (id),
  kind                    varchar(10)  not null check (kind in ('MEDICAL', 'GENERAL')),
  -- Produit de la pharmacie (MEDICAL) : name, unités et statut en sont la copie, tenue par déclencheur.
  product_id              uuid,
  -- CLEANING entretien ; OFFICE bureau ; IT informatique ; LINEN linge ; MAINTENANCE petites
  -- réparations ; OTHER autre. Vide pour un produit médical (la catégorie est celle du produit).
  category                varchar(20)  check (category in ('CLEANING', 'OFFICE', 'IT', 'LINEN', 'MAINTENANCE', 'OTHER')),
  name                    varchar(150) not null check (btrim(name) <> ''),
  -- Unité dans laquelle le stock se compte et se remet (ramette, flacon, pièce…).
  unit_label              varchar(30)  not null check (btrim(unit_label) <> ''),
  purchase_unit           varchar(30)  check (btrim(purchase_unit) <> ''),
  units_per_purchase_unit integer      not null default 1 check (units_per_purchase_unit between 1 and 100000),
  -- Seuil critique : l'alerte part dès que le stock l'atteint. 0 = article non surveillé.
  critical_level          integer      not null default 0 check (critical_level between 0 and 1000000),
  maximum_level           integer      check (maximum_level between 1 and 1000000),
  storage_location        varchar(100),
  notes                   varchar(300),
  status                  varchar(20)  not null default 'ACTIVE' check (status in ('ACTIVE', 'SUSPENDED', 'WITHDRAWN')),
  status_reason           varchar(300),
  created_at              timestamptz  not null default now(),
  created_by              uuid         default auth.uid(),
  updated_at              timestamptz  not null default now(),
  updated_by              uuid,
  constraint store_items_same_org unique (id, organization_id),
  constraint store_items_product_unique unique (product_id),
  constraint store_items_kind check ((kind = 'MEDICAL') = (product_id is not null) and (kind = 'GENERAL') = (category is not null)),
  constraint store_items_levels check (maximum_level is null or maximum_level > critical_level),
  constraint store_items_status_reason check (status = 'ACTIVE' or btrim(coalesce(status_reason, '')) <> ''),
  constraint store_items_product_same_org
    foreign key (product_id, organization_id) references public.pharmacy_products (id, organization_id)
);
comment on table public.store_items is
  'Articles du magasin : produits médicaux (copie de la fiche de la pharmacie) et fournitures (entretien, bureau, informatique…), avec leur seuil critique.';
create unique index store_items_name_unique on public.store_items (organization_id, lower(name)) where kind = 'GENERAL';

-- -----------------------------------------------------------------------------
-- Entrées, lots
-- -----------------------------------------------------------------------------
create table public.store_receipts (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid         not null references public.organizations (id),
  facility_id          uuid         not null,
  receipt_number       varchar(30)  not null,
  -- DELIVERY livraison d'un fournisseur, justifiée par une pièce ; OPENING stock déjà présent au
  -- démarrage du magasin (pour un produit médical : fournisseur d'origine, lot et péremption).
  kind                 varchar(10)  not null check (kind in ('DELIVERY', 'OPENING')),
  supplier_id          uuid,
  invoice_number       varchar(50),
  delivery_note_number varchar(50),
  received_on          date         not null,
  notes                varchar(500),
  received_by          uuid         not null references public.profiles (id),
  request_id           uuid,
  cancelled_at         timestamptz,
  cancelled_by         uuid         references public.profiles (id),
  cancel_reason        varchar(300),
  created_at           timestamptz  not null default now(),
  created_by           uuid         default auth.uid(),
  constraint store_receipts_number_unique unique (organization_id, receipt_number),
  constraint store_receipts_request_unique unique (organization_id, request_id),
  constraint store_receipts_same_facility unique (id, facility_id),
  constraint store_receipts_document
    check (case when kind = 'DELIVERY' then supplier_id is not null and num_nonnulls(invoice_number, delivery_note_number) >= 1
                else num_nonnulls(invoice_number, delivery_note_number) = 0 end),
  constraint store_receipts_cancel check (num_nonnulls(cancelled_at, cancelled_by, cancel_reason) in (0, 3)),
  constraint store_receipts_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint store_receipts_supplier_same_org
    foreign key (supplier_id, organization_id) references public.pharmacy_suppliers (id, organization_id)
);
comment on table public.store_receipts is 'Entrée au magasin (bon BEM) : livraison d''un fournisseur ou stock de départ ; ses lignes sont les lots.';
create index store_receipts_facility_idx on public.store_receipts (facility_id, received_on desc);
create index store_receipts_supplier_idx on public.store_receipts (supplier_id);

create table public.store_lots (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid          not null references public.organizations (id),
  facility_id        uuid          not null,
  receipt_id         uuid          not null,
  line_no            integer       not null check (line_no >= 1),
  item_id            uuid          not null,
  -- Produits médicaux : numéro du fabricant et dernier jour d'utilisation. Vides pour une fourniture.
  batch_number       varchar(50)   check (btrim(batch_number) <> ''),
  expiry_date        date,
  unit_cost          numeric(14,4) check (unit_cost between 0 and 100000000),
  -- Soldes tenus par le déclencheur des mouvements.
  quantity_received  integer       not null default 0 check (quantity_received >= 0),
  quantity_available integer       not null default 0 check (quantity_available >= 0),
  -- Lot bloqué (doute, rappel) : il ne sort plus que pour perte, casse ou péremption.
  blocked_at         timestamptz,
  blocked_by         uuid          references public.profiles (id),
  block_reason       varchar(300),
  -- Pourquoi le numéro ou la péremption a été corrigé (correct_store_lot, ou correction à la pharmacie).
  correction_reason  varchar(300),
  created_at         timestamptz   not null default now(),
  created_by         uuid          default auth.uid(),
  updated_at         timestamptz   not null default now(),
  updated_by         uuid,
  constraint store_lots_line_unique unique (receipt_id, line_no),
  constraint store_lots_same_scope unique (id, facility_id, item_id),
  constraint store_lots_batch check (batch_number is null or expiry_date is not null),
  constraint store_lots_blocked check (num_nonnulls(blocked_at, blocked_by, block_reason) in (0, 3)),
  constraint store_lots_receipt foreign key (receipt_id, facility_id) references public.store_receipts (id, facility_id),
  constraint store_lots_item_same_org foreign key (item_id, organization_id) references public.store_items (id, organization_id),
  constraint store_lots_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.store_lots is 'Lots du magasin : une ligne d''entrée, avec son coût et ce qu''il en reste.';
comment on column public.store_lots.expiry_date is 'Dernier jour d''utilisation : le lot est périmé à partir du lendemain.';
create index store_lots_item_idx on public.store_lots (facility_id, item_id) where quantity_available > 0;
create index store_lots_item_all_idx on public.store_lots (item_id);

-- -----------------------------------------------------------------------------
-- Demandes, remises
-- -----------------------------------------------------------------------------
create table public.store_requests (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid          not null references public.organizations (id),
  facility_id     uuid          not null,
  request_number  varchar(30)   not null,
  -- SERVICE fournitures pour un service ; PHARMACY réassort de la pharmacie en produits médicaux.
  destination     varchar(10)   not null check (destination in ('SERVICE', 'PHARMACY')),
  service_id      uuid          references public.services (id),
  requested_by    uuid          not null references public.profiles (id),
  requested_at    timestamptz   not null default now(),
  priority        varchar(10)   not null default 'NORMAL' check (priority in ('NORMAL', 'URGENT')),
  reason          varchar(500)  not null check (btrim(reason) <> ''),
  -- SUBMITTED à servir ; PARTIALLY_SERVED servie en partie ; SERVED servie ; REFUSED non servie, avec
  -- un motif ; CLOSED le reste ne sera pas servi ; CANCELLED retirée par le demandeur.
  status          varchar(20)   not null default 'SUBMITTED'
                    check (status in ('SUBMITTED', 'PARTIALLY_SERVED', 'SERVED', 'REFUSED', 'CLOSED', 'CANCELLED')),
  ended_at        timestamptz,
  ended_by        uuid          references public.profiles (id),
  end_reason      varchar(300),
  request_id      uuid,
  created_at      timestamptz   not null default now(),
  created_by      uuid          default auth.uid(),
  updated_at      timestamptz   not null default now(),
  updated_by      uuid,
  constraint store_requests_number_unique unique (organization_id, request_number),
  constraint store_requests_request_unique unique (organization_id, request_id),
  constraint store_requests_same_facility unique (id, facility_id),
  constraint store_requests_service check ((destination = 'SERVICE') = (service_id is not null)),
  constraint store_requests_ended
    check ((status in ('REFUSED', 'CLOSED', 'CANCELLED')) = (num_nonnulls(ended_at, ended_by, end_reason) = 3)),
  constraint store_requests_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.store_requests is 'Demande au magasin (DMG) : fournitures d''un service, ou réassort de la pharmacie.';
create index store_requests_facility_idx on public.store_requests (facility_id, status, requested_at desc);
create index store_requests_requester_idx on public.store_requests (requested_by, requested_at desc);
create index store_requests_service_idx on public.store_requests (service_id);

create table public.store_request_items (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid         not null references public.organizations (id),
  store_request_id   uuid         not null references public.store_requests (id),
  line_no            integer      not null check (line_no between 1 and 50),
  -- Vide : l'article demandé n'est pas tenu en stock, il est décrit en toutes lettres.
  item_id            uuid,
  description        varchar(200) not null check (btrim(description) <> ''),
  unit_label         varchar(30)  not null check (btrim(unit_label) <> ''),
  quantity_requested integer      not null check (quantity_requested between 1 and 100000),
  -- Remis, moins ce que la pharmacie a refusé.
  quantity_served    integer      not null default 0 check (quantity_served >= 0),
  note               varchar(300),
  created_at         timestamptz  not null default now(),
  created_by         uuid         default auth.uid(),
  updated_at         timestamptz  not null default now(),
  updated_by         uuid,
  constraint store_request_items_line_unique unique (store_request_id, line_no),
  constraint store_request_items_item_unique unique (store_request_id, item_id),
  constraint store_request_items_id_item unique (id, item_id),
  constraint store_request_items_served check (quantity_served <= quantity_requested and (item_id is not null or quantity_served = 0)),
  constraint store_request_items_item_same_org
    foreign key (item_id, organization_id) references public.store_items (id, organization_id)
);
comment on table public.store_request_items is 'Ligne d''une demande au magasin : article du stock, ou article non stocké décrit en toutes lettres.';
create index store_request_items_item_idx on public.store_request_items (item_id);

create table public.store_handovers (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid         not null references public.organizations (id),
  facility_id       uuid         not null,
  handover_number   varchar(30)  not null,
  store_request_id  uuid         not null,
  handed_by         uuid         not null references public.profiles (id),
  handed_at         timestamptz  not null default now(),
  -- IN_TRANSIT envoyé à la pharmacie, à contrôler ; RECEIVED reçu ; CANCELLED annulé (erreur de saisie,
  -- envoi repris) : tout est revenu dans les lots.
  status            varchar(20)  not null check (status in ('IN_TRANSIT', 'RECEIVED', 'CANCELLED')),
  received_by       uuid         references public.profiles (id),
  received_at       timestamptz,
  cancelled_at      timestamptz,
  cancelled_by      uuid         references public.profiles (id),
  cancel_reason     varchar(300),
  client_request_id uuid,
  created_at        timestamptz  not null default now(),
  created_by        uuid         default auth.uid(),
  constraint store_handovers_number_unique unique (organization_id, handover_number),
  constraint store_handovers_request_unique unique (organization_id, client_request_id),
  constraint store_handovers_same_facility unique (id, facility_id),
  constraint store_handovers_received check (num_nonnulls(received_by, received_at) in (0, 2)
                                                and case status when 'RECEIVED' then received_at is not null when 'IN_TRANSIT' then received_at is null else true end),
  constraint store_handovers_cancelled check (num_nonnulls(cancelled_at, cancelled_by, cancel_reason) = case status when 'CANCELLED' then 3 else 0 end),
  constraint store_handovers_two_people check (received_by <> handed_by),
  constraint store_handovers_store_request
    foreign key (store_request_id, facility_id) references public.store_requests (id, facility_id),
  constraint store_handovers_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.store_handovers is 'Remise du magasin (bon de sortie BSM) à un service ou à la pharmacie ; ses lignes sont les mouvements.';
create index store_handovers_request_idx on public.store_handovers (store_request_id);
create index store_handovers_transit_idx on public.store_handovers (facility_id) where status = 'IN_TRANSIT';

create table public.store_movements (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid          not null references public.organizations (id),
  facility_id     uuid          not null,
  lot_id          uuid          not null,
  item_id         uuid          not null,
  -- RECEIPT entrée ; RECEIPT_CANCEL entrée annulée ; ISSUE_SERVICE remise à un service ;
  -- TRANSFER_PHARMACY envoi à la pharmacie ; TRANSFER_REFUSED retour de ce qu'elle a refusé ;
  -- LOSS perte ; DAMAGE casse ; EXPIRY péremption ; ISSUE_CANCEL remise ou envoi annulé ;
  -- EXIT_CANCEL perte, casse ou péremption annulée.
  movement_type   varchar(20)   not null
                    check (movement_type in ('RECEIPT', 'RECEIPT_CANCEL', 'ISSUE_SERVICE', 'TRANSFER_PHARMACY',
                                             'TRANSFER_REFUSED', 'LOSS', 'DAMAGE', 'EXPIRY', 'ISSUE_CANCEL', 'EXIT_CANCEL')),
  quantity        integer       not null check (quantity <> 0 and quantity between -1000000 and 1000000),
  unit_cost       numeric(14,4),
  handover_id     uuid,
  request_item_id uuid,
  -- Sortie que ce retour corrige, une seule fois.
  corrected_movement_id uuid    unique references public.store_movements (id),
  reason          varchar(300),
  occurred_on     date,
  performed_by    uuid          not null references public.profiles (id),
  performed_at    timestamptz   not null default now(),
  request_id      uuid,
  created_at      timestamptz   not null default now(),
  created_by      uuid          default auth.uid(),
  constraint store_movements_request_unique unique (organization_id, request_id),
  constraint store_movements_lot foreign key (lot_id, facility_id, item_id) references public.store_lots (id, facility_id, item_id),
  constraint store_movements_handover foreign key (handover_id, facility_id) references public.store_handovers (id, facility_id),
  constraint store_movements_request_item foreign key (request_item_id, item_id) references public.store_request_items (id, item_id),
  constraint store_movements_sign check ((movement_type in ('RECEIPT', 'TRANSFER_REFUSED', 'ISSUE_CANCEL', 'EXIT_CANCEL')) = (quantity > 0)),
  -- Une casse ou une perte constatée par la pharmacie garde le bon de l'envoi.
  constraint store_movements_handover_link
    check (case when movement_type in ('ISSUE_SERVICE', 'TRANSFER_PHARMACY', 'TRANSFER_REFUSED', 'ISSUE_CANCEL') then num_nonnulls(handover_id, request_item_id) = 2
                when movement_type in ('LOSS', 'DAMAGE') then request_item_id is null
                else num_nonnulls(handover_id, request_item_id) = 0 end),
  constraint store_movements_corrected check ((movement_type in ('TRANSFER_REFUSED', 'ISSUE_CANCEL', 'EXIT_CANCEL')) = (corrected_movement_id is not null)),
  constraint store_movements_reason
    check (movement_type in ('RECEIPT', 'ISSUE_SERVICE', 'TRANSFER_PHARMACY', 'EXPIRY') or btrim(coalesce(reason, '')) <> '')
);
comment on table public.store_movements is 'Mouvements de stock du magasin (entrée positive, sortie négative) ; jamais modifiés ni effacés.';
create index store_movements_lot_idx on public.store_movements (lot_id);
create index store_movements_facility_idx on public.store_movements (facility_id, performed_at desc);
create index store_movements_handover_idx on public.store_movements (handover_id);
create index store_movements_request_item_idx on public.store_movements (request_item_id);

-- Réception de la pharmacie qui vient du magasin.
alter table public.pharmacy_receipts
  add column store_handover_id uuid,
  add constraint pharmacy_receipts_store_handover
    foreign key (store_handover_id, facility_id) references public.store_handovers (id, facility_id);
comment on column public.pharmacy_receipts.store_handover_id is 'Bon de sortie du magasin (BSM) contrôlé par le pharmacien ; vide pour une livraison directe d''un fournisseur.';
create index pharmacy_receipts_store_handover_idx on public.pharmacy_receipts (store_handover_id) where store_handover_id is not null;

-- -----------------------------------------------------------------------------
-- Déclencheurs : numéros, auteurs, majuscules, audit (module « store »)
-- -----------------------------------------------------------------------------
create trigger assign_number before insert on public.store_receipts
  for each row execute function app.assign_document_number('STORE_RECEIPT', 'receipt_number');
create trigger assign_number before insert on public.store_requests
  for each row execute function app.assign_document_number('STORE_REQUEST', 'request_number');
create trigger assign_number before insert on public.store_handovers
  for each row execute function app.assign_document_number('STORE_HANDOVER', 'handover_number');
create trigger a_capitalize before insert or update on public.store_items
  for each row execute function app.capitalize_columns('name');
create trigger a_capitalize before insert or update on public.store_request_items
  for each row execute function app.capitalize_columns('description');

-- Mouvement → soldes du lot, recalculés à partir de tous ses mouvements.
create or replace function app.apply_store_movement()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_lot      public.store_lots;
  v_total    bigint;
  v_received bigint;
begin
  select l.* into v_lot from public.store_lots l where l.id = new.lot_id for update;
  select coalesce(sum(m.quantity), 0),
         coalesce(sum(m.quantity) filter (where m.movement_type in ('RECEIPT', 'RECEIPT_CANCEL')), 0)
    into v_total, v_received
  from public.store_movements m where m.lot_id = new.lot_id;
  if new.movement_type in ('ISSUE_SERVICE', 'TRANSFER_PHARMACY') and not app.store_lot_usable(v_lot) then
    raise exception 'Ce lot est bloqué, rappelé ou périmé : il ne sort pas du magasin.' using errcode = '22023';
  end if;
  if v_total < 0 then
    raise exception 'Stock insuffisant : il ne reste que % dans ce lot.', v_lot.quantity_available using errcode = '22023';
  end if;
  update public.store_lots set quantity_available = v_total, quantity_received = v_received where id = new.lot_id;
  return null;
end;
$$;

-- Un lot peut sortir : ni bloqué, ni périmé, ni rappelé à la pharmacie (même produit, même numéro).
create or replace function app.store_lot_usable(p_lot public.store_lots)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_lot.blocked_at is null
     and (p_lot.expiry_date is null or p_lot.expiry_date >= app.org_today(p_lot.organization_id))
     and (p_lot.batch_number is null
          or not exists (select 1 from public.store_items i
                         join public.pharmacy_batches b on b.product_id = i.product_id and b.batch_number = p_lot.batch_number
                         where i.id = p_lot.item_id and b.status = 'RECALLED'))
$$;
create trigger apply_movement after insert on public.store_movements
  for each row execute function app.apply_store_movement();

-- Verrou du stock des articles, toujours pris dans le même ordre : deux opérations simultanées sur
-- plusieurs lots ne se bloquent pas l'une l'autre.
create or replace function app.lock_store_stock(p_facility_id uuid, p_items uuid[])
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  for v_id in select distinct x.id from unnest(p_items) as x (id) order by x.id loop
    perform pg_advisory_xact_lock(hashtextextended('store_stock:' || p_facility_id::text || ':' || v_id::text, 0));
  end loop;
end;
$$;

-- Verrou en base, quel que soit le chemin : rien ne s'efface ; un mouvement et une ligne d'entrée ne
-- se modifient pas ; une entrée ne change que pour être annulée ; une remise que pour être reçue ou annulée ;
-- les soldes sont toujours les sommes des mouvements.
create or replace function app.guard_store()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_free text[];
begin
  if tg_op <> 'UPDATE' then
    raise exception 'Les données du magasin ne s''effacent pas (retirez l''article, ou faites l''opération inverse).' using errcode = '22023';
  end if;
  v_free := case tg_table_name
    when 'store_receipts' then case when to_jsonb(old) ->> 'cancelled_at' is null then array['cancelled_at', 'cancelled_by', 'cancel_reason'] end
    when 'store_lots' then array['quantity_received', 'quantity_available', 'blocked_at', 'blocked_by', 'block_reason', 'updated_at', 'updated_by']
      || case when current_setting('sigap.store_lot_correction', true) = 'on' then array['batch_number', 'expiry_date', 'correction_reason'] else array[]::text[] end
    when 'store_requests' then array['status', 'ended_at', 'ended_by', 'end_reason', 'updated_at', 'updated_by']
    -- Un article décrit en toutes lettres se rattache une fois à un article du magasin.
    when 'store_request_items' then array['quantity_served', 'updated_at', 'updated_by']
      || case when to_jsonb(old) ->> 'item_id' is null then array['item_id', 'description', 'unit_label', 'quantity_requested', 'note'] else array[]::text[] end
    when 'store_handovers' then case when to_jsonb(old) ->> 'status' = 'IN_TRANSIT' then array['status', 'received_by', 'received_at', 'cancelled_at', 'cancelled_by', 'cancel_reason']
                                      when to_jsonb(old) ->> 'status' = 'RECEIVED' and to_jsonb(new) ->> 'status' = 'CANCELLED'
                                      then array['status', 'cancelled_at', 'cancelled_by', 'cancel_reason'] end
    when 'store_items' then array['name', 'category', 'unit_label', 'purchase_unit', 'units_per_purchase_unit', 'critical_level', 'maximum_level',
                                  'storage_location', 'notes', 'status', 'status_reason', 'updated_at', 'updated_by']
  end;
  if (to_jsonb(new) - coalesce(v_free, array[]::text[])) <> (to_jsonb(old) - coalesce(v_free, array[]::text[])) then
    raise exception 'Cette donnée du magasin ne se modifie pas : faites l''opération inverse.' using errcode = '22023';
  end if;
  if tg_table_name = 'store_lots' then
    if (new.quantity_available, new.quantity_received) is distinct from (old.quantity_available, old.quantity_received)
       and (new.quantity_available, new.quantity_received)
           <> (select coalesce(sum(m.quantity), 0)::integer,
                                    coalesce(sum(m.quantity) filter (where m.movement_type in ('RECEIPT', 'RECEIPT_CANCEL')), 0)::integer
                             from public.store_movements m where m.lot_id = old.id) then
      raise exception 'La quantité d''un lot ne change que par un mouvement de stock.' using errcode = '22023';
    end if;
  elsif tg_table_name = 'store_request_items' then
    if new.quantity_served <> old.quantity_served
       and new.quantity_served <> (select coalesce(-sum(m.quantity), 0) from public.store_movements m where m.request_item_id = old.id) then
      raise exception 'La quantité servie ne change que par une remise.' using errcode = '22023';
    end if;
  elsif tg_table_name = 'store_items' then
    -- Une fiche déjà utilisée garde son unité : le stock et les demandes sont comptés dedans.
    if new.unit_label <> old.unit_label
       and (exists (select 1 from public.store_lots l where l.item_id = old.id)
            or exists (select 1 from public.store_request_items i where i.item_id = old.id)) then
      raise exception '« % » a déjà des mouvements ou des demandes au magasin : son unité ne change plus. Retirez cet article et créez-en un autre.', old.name
        using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['store_items', 'store_receipts', 'store_lots', 'store_requests', 'store_request_items',
                           'store_handovers', 'store_movements'] loop
    execute format('create trigger set_created_by before insert on public.%I for each row execute function app.set_created_by()', t);
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(''store'')', t);
    execute format('create trigger guard_change before update or delete on public.%I for each row execute function app.guard_store()', t);
    execute format('create trigger guard_truncate before truncate on public.%I for each statement execute function app.guard_store()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate, references, trigger on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
  foreach t in array array['store_items', 'store_lots', 'store_requests', 'store_request_items'] loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function app.set_updated_at()', t);
  end loop;
end;
$$;

-- Produits de la pharmacie → articles MEDICAL du magasin.
create or replace function app.sync_store_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.store_items (organization_id, kind, product_id, name, unit_label, purchase_unit, units_per_purchase_unit, status, status_reason)
    values (new.organization_id, 'MEDICAL', new.id, new.name, new.dispensing_unit, new.purchase_unit, new.units_per_purchase_unit, new.status, new.status_reason);
  else
    update public.store_items
       set name = new.name, unit_label = new.dispensing_unit, purchase_unit = new.purchase_unit,
           units_per_purchase_unit = new.units_per_purchase_unit, status = new.status, status_reason = new.status_reason
     where product_id = new.id;
  end if;
  return null;
end;
$$;
insert into public.store_items (organization_id, kind, product_id, name, unit_label, purchase_unit, units_per_purchase_unit, status, status_reason)
select p.organization_id, 'MEDICAL', p.id, p.name, p.dispensing_unit, p.purchase_unit, p.units_per_purchase_unit, p.status, p.status_reason
from public.pharmacy_products p;
create trigger sync_store_item_insert after insert on public.pharmacy_products
  for each row execute function app.sync_store_item();
create trigger sync_store_item_update after update on public.pharmacy_products
  for each row when ((new.name, new.dispensing_unit, new.purchase_unit, new.units_per_purchase_unit, new.status, new.status_reason)
                     is distinct from (old.name, old.dispensing_unit, old.purchase_unit, old.units_per_purchase_unit, old.status, old.status_reason))
  execute function app.sync_store_item();

-- Ce lot du magasin est passé à la pharmacie, qui en a accepté au moins une partie.
create or replace function app.store_lot_at_pharmacy(p_lot_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.store_movements m
                 join public.store_handovers h on h.id = m.handover_id and h.status = 'RECEIVED'
                 left join public.store_movements x on x.corrected_movement_id = m.id
                 where m.lot_id = p_lot_id and m.movement_type = 'TRANSFER_PHARMACY' and -m.quantity > coalesce(x.quantity, 0))
$$;

create or replace function app.store_lot_in_transit(p_lot_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.store_movements m join public.store_handovers h on h.id = m.handover_id
                 where m.lot_id = p_lot_id and h.status = 'IN_TRANSIT')
$$;

-- Un même numéro de lot a une seule péremption : date différente tenue par un autre lot du magasin,
-- en stock ou en route.
create or replace function app.store_other_expiry(p_facility_id uuid, p_item_id uuid, p_batch text, p_expiry date, p_except uuid[])
returns date
language sql
stable
set search_path = ''
as $$
  select l.expiry_date from public.store_lots l
  where l.facility_id = p_facility_id and l.item_id = p_item_id and l.batch_number = p_batch and l.expiry_date <> p_expiry
    and l.id <> all (p_except) and (l.quantity_available > 0 or app.store_lot_in_transit(l.id))
  limit 1
$$;

-- Lot corrigé à la pharmacie (correct_pharmacy_batch) : le magasin suit, pour qu'un rappel le retrouve.
-- Une date corrigée vaut pour toutes les entrées du même numéro ; un numéro corrigé, pour celles
-- d'où viennent les produits de la pharmacie. Un lot qui repart d'une nouvelle réception ne touche à rien.
create or replace function app.sync_store_lot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item  uuid;
  v_lots  uuid[];
  v_other date;
begin
  if coalesce(current_setting('sigap.pharmacy_batch_correction', true), '') <> new.id::text then
    return null;
  end if;
  select i.id into v_item from public.store_items i where i.product_id = new.product_id;
  select coalesce(array_agg(l.id), array[]::uuid[]) into v_lots from public.store_lots l
  where l.facility_id = new.facility_id and l.item_id = v_item and l.batch_number = old.batch_number
    and (new.batch_number = old.batch_number or app.store_lot_at_pharmacy(l.id));
  v_other := app.store_other_expiry(new.facility_id, v_item, new.batch_number, new.expiry_date, v_lots);
  if v_other is not null then
    raise exception 'Le magasin a le lot % avec la péremption du %. Vérifiez les boîtes avec le magasinier : un même lot n''a qu''une date.',
      new.batch_number, to_char(v_other, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  perform set_config('sigap.store_lot_correction', 'on', true);
  update public.store_lots set batch_number = new.batch_number, expiry_date = new.expiry_date, correction_reason = 'Corrigé à la pharmacie'
  where id = any (v_lots) and (batch_number, expiry_date) is distinct from (new.batch_number, new.expiry_date);
  perform set_config('sigap.store_lot_correction', '', true);
  return null;
end;
$$;
create trigger sync_store_lot after update on public.pharmacy_batches
  for each row when ((new.batch_number, new.expiry_date) is distinct from (old.batch_number, old.expiry_date)) execute function app.sync_store_lot();

-- La même livraison n'entre pas au magasin puis à la pharmacie (record_store_receipt fait le contrôle inverse).
create or replace function app.check_receipt_not_at_store()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_twin text;
begin
  perform pg_advisory_xact_lock(hashtextextended('store_delivery:' || new.supplier_id::text, 0));
  select r.receipt_number into v_twin from public.store_receipts r
  where r.facility_id = new.facility_id and r.supplier_id = new.supplier_id and r.cancelled_at is null
    and (lower(r.invoice_number), lower(r.delivery_note_number)) is not distinct from (lower(new.invoice_number), lower(new.delivery_note_number)) limit 1;
  if v_twin is not null then
    raise exception 'Le magasin a déjà enregistré cette livraison (%). La pharmacie la reçoit par un envoi du magasin.', v_twin using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger check_not_at_store before insert on public.pharmacy_receipts
  for each row when (new.store_handover_id is null) execute function app.check_receipt_not_at_store();

-- Une réception venue du magasin ne s'annule pas à la pharmacie : le stock serait perdu des deux côtés.
create or replace function app.guard_store_transfer_receipt()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Cette réception vient du magasin : elle ne s''annule pas. Le pharmacien contrôle les produits avant de les accepter.'
    using errcode = '22023';
end;
$$;
create trigger guard_store_transfer before update on public.pharmacy_receipts
  for each row when (old.store_handover_id is not null) execute function app.guard_store_transfer_receipt();

-- -----------------------------------------------------------------------------
-- Lecture
-- -----------------------------------------------------------------------------
create policy store_items_select on public.store_items
  for select to authenticated
  using (organization_id = (select app.current_organization_id()));
create policy store_receipts_select on public.store_receipts
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('store.view', facility_id));
create policy store_lots_select on public.store_lots
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('store.view', facility_id));
create policy store_movements_select on public.store_movements
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('store.view', facility_id));
-- Une demande : le magasin, le demandeur, et toute la pharmacie pour ses propres réassorts.
create policy store_requests_select on public.store_requests
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and facility_id in (select app.current_facility_ids())
         and (requested_by = (select auth.uid()) or app.has_permission('store.view', facility_id)
              or (destination = 'PHARMACY' and app.has_permission('pharmacy.view', facility_id))));
create policy store_request_items_select on public.store_request_items
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and exists (select 1 from public.store_requests r where r.id = store_request_items.store_request_id));
create policy store_handovers_select on public.store_handovers
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         -- La personne nommée comme receveur le voit : elle peut signaler une erreur.
         and (received_by = (select auth.uid())
              or exists (select 1 from public.store_requests r where r.id = store_handovers.store_request_id)));
create policy audit_logs_store on public.audit_logs
  as restrictive for select to authenticated
  using (module <> 'store' or app.has_scoped_permission('store.view', facility_id));

-- =============================================================================
-- Articles : fiches et seuils
-- =============================================================================
create or replace function app.check_store_catalog_right()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
begin
  if auth.uid() is null or app.current_organization_id() is null or not app.has_permission('store.manage_catalog') then
    raise exception 'Vous n''avez pas le droit de modifier les articles du magasin.' using errcode = '42501';
  end if;
  return app.current_organization_id();
end;
$$;

create or replace function app.check_store_levels(p_critical integer, p_maximum integer)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_critical is null or p_critical not between 0 and 1000000 then
    raise exception 'Seuil critique : entre 0 (article non surveillé) et 1 000 000.' using errcode = '22023';
  end if;
  if p_maximum is not null and (p_maximum not between 1 and 1000000 or p_maximum <= p_critical) then
    raise exception 'Stock maximum : au-dessus du seuil critique (1 000 000 au plus).' using errcode = '22023';
  end if;
end;
$$;

-- save_store_item : fiche d'une fourniture (les produits médicaux se créent à la pharmacie).
create or replace function public.save_store_item(
  p_id                      uuid,
  p_name                    text,
  p_category                text,
  p_unit_label              text,
  p_critical_level          integer default 0,
  p_maximum_level           integer default null,
  p_purchase_unit           text default null,
  p_units_per_purchase_unit integer default 1,
  p_storage_location        text default null,
  p_notes                   text default null,
  p_status                  text default 'ACTIVE',
  p_status_reason           text default null,
  p_expected_updated_at     timestamptz default null
)
returns public.store_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.check_store_catalog_right();
  v_name   text := app.optional_text(p_name, 150, 'Nom de l''article');
  v_unit   text := app.optional_text(p_unit_label, 30, 'Unité');
  v_pack   text := app.optional_text(p_purchase_unit, 30, 'Conditionnement d''achat');
  v_reason text := app.optional_text(p_status_reason, 300, 'Motif');
  v_row    public.store_items;
begin
  if v_name is null or v_unit is null then
    raise exception 'Indiquez le nom de l''article et son unité (pièce, ramette, flacon…).' using errcode = '22023';
  end if;
  if p_category is null or p_category not in ('CLEANING', 'OFFICE', 'IT', 'LINEN', 'MAINTENANCE', 'OTHER') then
    raise exception 'Choisissez la catégorie de l''article.' using errcode = '22023';
  end if;
  perform app.check_store_levels(p_critical_level, p_maximum_level);
  if p_units_per_purchase_unit is null or p_units_per_purchase_unit not between 1 and 100000 then
    raise exception 'Nombre d''unités par conditionnement : entre 1 et 100 000.' using errcode = '22023';
  end if;
  if v_pack is null and p_units_per_purchase_unit <> 1 then
    raise exception 'Nommez le conditionnement d''achat (carton, boîte…).' using errcode = '22023';
  end if;
  if p_status is null or p_status not in ('ACTIVE', 'WITHDRAWN') then
    raise exception 'Statut : actif ou retiré.' using errcode = '22023';
  end if;
  if p_status = 'WITHDRAWN' and v_reason is null then
    raise exception 'Indiquez pourquoi cet article est retiré.' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.store_items (organization_id, kind, category, name, unit_label, purchase_unit, units_per_purchase_unit,
                                    critical_level, maximum_level, storage_location, notes, status, status_reason)
    values (v_org, 'GENERAL', p_category, v_name, v_unit, v_pack, p_units_per_purchase_unit, p_critical_level, p_maximum_level,
            app.optional_text(p_storage_location, 100, 'Emplacement'), app.optional_text(p_notes, 300, 'Remarques'),
            p_status, case when p_status <> 'ACTIVE' then v_reason end)
    returning * into v_row;
    return v_row;
  end if;
  select i.* into v_row from public.store_items i where i.id = p_id and i.organization_id = v_org for update;
  if v_row.id is null then
    raise exception 'Cet article est introuvable.' using errcode = 'P0002';
  end if;
  if v_row.kind <> 'GENERAL' then
    raise exception 'La fiche d''un produit médical est tenue par le pharmacien ; au magasin, seuls son seuil et son emplacement se règlent.'
      using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cet article a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  update public.store_items
     set name = v_name, category = p_category, unit_label = v_unit, purchase_unit = v_pack,
         units_per_purchase_unit = p_units_per_purchase_unit, critical_level = p_critical_level, maximum_level = p_maximum_level,
         storage_location = app.optional_text(p_storage_location, 100, 'Emplacement'),
         notes = app.optional_text(p_notes, 300, 'Remarques'), status = p_status,
         status_reason = case when p_status <> 'ACTIVE' then v_reason end
   where id = p_id returning * into v_row;
  return v_row;
exception when unique_violation then
  raise exception 'Un article porte déjà ce nom.' using errcode = '23505';
end;
$$;
comment on function public.save_store_item is 'Crée ou modifie la fiche d''une fourniture du magasin (store.manage_catalog).';

create or replace function public.set_store_item_levels(
  p_id uuid, p_critical_level integer, p_maximum_level integer, p_storage_location text, p_expected_updated_at timestamptz
)
returns public.store_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.check_store_catalog_right();
  v_row public.store_items;
begin
  perform app.check_store_levels(p_critical_level, p_maximum_level);
  select i.* into v_row from public.store_items i where i.id = p_id and i.organization_id = v_org for update;
  if v_row.id is null then
    raise exception 'Cet article est introuvable.' using errcode = 'P0002';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cet article a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  update public.store_items
     set critical_level = p_critical_level, maximum_level = p_maximum_level,
         storage_location = app.optional_text(p_storage_location, 100, 'Emplacement')
   where id = p_id returning * into v_row;
  return v_row;
end;
$$;
comment on function public.set_store_item_levels is 'Règle le seuil critique, le stock maximum et l''emplacement d''un article, médical ou non (store.manage_catalog).';

-- =============================================================================
-- Entrées
-- =============================================================================

-- record_store_receipt : chaque ligne {"item_id", "quantity" (unités) OU "packs" (conditionnements),
-- "unit_cost" OU "pack_cost" (FCFA entiers, facultatif), et pour un produit médical "batch_number",
-- "expiry_date"} devient un lot.
create or replace function public.record_store_receipt(
  p_facility_id          uuid,
  p_kind                 text,
  p_lines                jsonb,
  p_supplier_id          uuid default null,
  p_invoice_number       text default null,
  p_delivery_note_number text default null,
  p_received_on          date default null,
  p_notes                text default null,
  p_request_id           uuid default null
)
returns public.store_receipts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.current_organization_id();
  v_today   date;
  v_on      date;
  v_row     public.store_receipts;
  v_rec     record;
  v_line    jsonb;
  v_label   text;
  v_item    public.store_items;
  v_lot     uuid;
  v_batch   text;
  v_expiry  date;
  v_qty     bigint;
  v_cost    numeric;
  v_medical boolean := false;
  v_twin    text;
  v_invoice text := app.optional_text(p_invoice_number, 50, 'Numéro de facture');
  v_note    text := app.optional_text(p_delivery_note_number, 50, 'Numéro du bon de livraison');
begin
  if v_org is null or auth.uid() is null or p_facility_id is null
     or p_facility_id not in (select app.current_facility_ids()) or not app.has_permission('store.receive', p_facility_id) then
    raise exception 'Vous n''avez pas le droit d''enregistrer une entrée au magasin.' using errcode = '42501';
  end if;
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('store_receipt:' || p_request_id::text, 0));
    select r.* into v_row from public.store_receipts r where r.organization_id = v_org and r.request_id = p_request_id;
    if v_row.id is not null then
      if v_row.received_by <> auth.uid() or v_row.facility_id <> p_facility_id then
        raise exception 'Cette opération a déjà été enregistrée par quelqu''un d''autre.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  v_today := app.org_today(v_org);
  v_on := coalesce(p_received_on, v_today);
  if v_on > v_today or v_on < v_today - 90 then
    raise exception 'Date d''entrée : aujourd''hui ou dans les 90 derniers jours.' using errcode = '22023';
  end if;
  if p_kind is null or p_kind not in ('DELIVERY', 'OPENING') then
    raise exception 'Entrée : livraison d''un fournisseur ou stock de départ.' using errcode = '22023';
  end if;
  if p_kind = 'DELIVERY' and v_invoice is null and v_note is null then
    raise exception 'Indiquez la pièce qui justifie la livraison : numéro de facture ou de bon de livraison.' using errcode = '22023';
  end if;
  if p_kind = 'OPENING' and num_nonnulls(v_invoice, v_note) > 0 then
    raise exception 'Le stock de départ n''a ni facture ni bon de livraison.' using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'Entrée invalide : la liste des articles est illisible.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 100 then
    raise exception 'Une entrée contient de 1 à 100 articles.' using errcode = '22023';
  end if;
  if p_kind = 'DELIVERY' or p_supplier_id is not null then
    perform app.check_purchase_supplier(v_org, p_supplier_id, 'GENERAL');
  end if;
  -- La même livraison n'entre pas deux fois, au magasin ou à la pharmacie.
  if v_invoice is not null or v_note is not null then
    perform pg_advisory_xact_lock(hashtextextended('store_delivery:' || p_supplier_id::text, 0));
    select x.receipt_number into v_twin from (
      select r.receipt_number from public.store_receipts r
      where r.facility_id = p_facility_id and r.supplier_id = p_supplier_id and r.cancelled_at is null
        and (lower(r.invoice_number), lower(r.delivery_note_number)) is not distinct from (lower(v_invoice), lower(v_note))
      union all
      select r.receipt_number from public.pharmacy_receipts r
      where r.facility_id = p_facility_id and r.supplier_id = p_supplier_id and r.cancelled_at is null
        and (lower(r.invoice_number), lower(r.delivery_note_number)) is not distinct from (lower(v_invoice), lower(v_note))) x limit 1;
    if v_twin is not null then
      raise exception 'Cette livraison est déjà enregistrée (%). Si c''en est une autre, indiquez aussi son numéro de bon de livraison.', v_twin
        using errcode = '22023';
    end if;
  end if;

  insert into public.store_receipts (organization_id, facility_id, kind, supplier_id, invoice_number, delivery_note_number,
                                     received_on, notes, received_by, request_id)
  values (v_org, p_facility_id, p_kind, p_supplier_id, v_invoice, v_note, v_on, app.optional_text(p_notes, 500, 'Remarques'),
          auth.uid(), p_request_id)
  returning * into v_row;

  for v_rec in select l.value as line, l.n from jsonb_array_elements(p_lines) with ordinality as l (value, n) order by l.n loop
    v_line := v_rec.line;
    v_label := format('Ligne %s', v_rec.n);
    if jsonb_typeof(v_line) <> 'object' then
      raise exception '% : ligne illisible.', v_label using errcode = '22023';
    end if;
    select i.* into v_item from public.store_items i
    where i.id = app.json_uuid(v_line, 'item_id', v_label || ' : article') and i.organization_id = v_org for share;
    if v_item.id is null then
      raise exception '% : choisissez un article du magasin.', v_label using errcode = '22023';
    end if;
    v_label := format('Ligne %s (%s)', v_rec.n, v_item.name);
    if v_item.status <> 'ACTIVE' then
      raise exception '% : cet article est suspendu ou retiré, il ne se reçoit plus.', v_label using errcode = '22023';
    end if;
    if v_item.kind = 'MEDICAL' and not v_medical then
      if p_supplier_id is null then
        raise exception '% : pour un produit médical, indiquez le fournisseur agréé qui l''a livré.', v_label using errcode = '22023';
      end if;
      perform app.check_purchase_supplier(v_org, p_supplier_id, 'HEALTH');
      v_medical := true;
    end if;

    -- Le stock de départ se note avant tout le reste ; ensuite, il cacherait un manquant.
    if p_kind = 'OPENING' and exists (
         select 1 from public.store_movements m join public.store_lots l on l.id = m.lot_id join public.store_receipts r on r.id = l.receipt_id
         where m.facility_id = p_facility_id and m.item_id = v_item.id and r.cancelled_at is null and (r.kind = 'DELIVERY' or m.movement_type <> 'RECEIPT')) then
      raise exception '% : cet article a déjà des livraisons ou des sorties, son stock de départ ne se note plus.', v_label using errcode = '22023';
    end if;

    v_batch := upper(app.clean_text(app.json_text(v_line, 'batch_number', 50, v_label || ' : numéro de lot')));
    if v_item.kind = 'MEDICAL' and v_batch is null then
      raise exception '% : numéro de lot obligatoire.', v_label using errcode = '22023';
    end if;
    v_expiry := app.parse_expiry_date(v_line ->> 'expiry_date');
    if v_expiry is null and (v_item.kind = 'MEDICAL' or btrim(coalesce(v_line ->> 'expiry_date', '')) <> '') then
      raise exception '% : date de péremption%, au format 31/03/2028 ou 03/2028.', v_label,
        case when v_item.kind = 'MEDICAL' then ' obligatoire' else ' illisible' end using errcode = '22023';
    end if;
    if v_expiry < v_today then
      raise exception '% : cet article est périmé, il n''entre pas en stock.', v_label using errcode = '22023';
    end if;
    if v_expiry > v_today + 3653 then
      raise exception '% : date de péremption invraisemblable (plus de 10 ans).', v_label using errcode = '22023';
    end if;
    if v_item.kind = 'MEDICAL' then
      if exists (select 1 from public.pharmacy_batches b
                 where b.organization_id = v_org and b.product_id = v_item.product_id and b.batch_number = v_batch and b.status = 'RECALLED') then
        raise exception '% : le lot % est rappelé, il ne se reçoit plus.', v_label, v_batch using errcode = '22023';
      end if;
      -- Un même numéro de lot a une seule péremption, au magasin comme à la pharmacie.
      if app.store_other_expiry(p_facility_id, v_item.id, v_batch, v_expiry, array[]::uuid[]) is not null
         or exists (select 1 from public.pharmacy_batches b where b.facility_id = p_facility_id and b.product_id = v_item.product_id
                      and b.batch_number = v_batch and b.quantity_received > 0 and b.expiry_date <> v_expiry) then
        raise exception '% : le lot % est déjà connu avec une autre date de péremption. Vérifiez la boîte, puis corrigez la date ici ou sur la fiche de l''article.', v_label, v_batch
          using errcode = '22023';
      end if;
    elsif v_batch is not null then
      raise exception '% : une fourniture n''a pas de numéro de lot.', v_label using errcode = '22023';
    end if;

    if (coalesce(v_line -> 'quantity', 'null'::jsonb) <> 'null'::jsonb) = (coalesce(v_line -> 'packs', 'null'::jsonb) <> 'null'::jsonb) then
      raise exception '% : indiquez la quantité, en unités (%) ou en conditionnements.', v_label, v_item.unit_label using errcode = '22023';
    end if;
    v_qty := coalesce(app.jsonb_int(v_line -> 'quantity'), app.jsonb_int(v_line -> 'packs') * v_item.units_per_purchase_unit);
    if v_qty is null or v_qty not between 1 and 1000000 then
      raise exception '% : la quantité est un nombre entier de 1 à 1 000 000 (unité : %).', v_label, v_item.unit_label using errcode = '22023';
    end if;
    v_cost := null;
    if coalesce(v_line -> 'pack_cost', 'null'::jsonb) <> 'null'::jsonb and coalesce(v_line -> 'unit_cost', 'null'::jsonb) <> 'null'::jsonb then
      raise exception '% : indiquez le coût par unité ou par conditionnement, pas les deux.', v_label using errcode = '22023';
    elsif coalesce(v_line -> 'pack_cost', v_line -> 'unit_cost', 'null'::jsonb) <> 'null'::jsonb
          or coalesce(v_line -> 'unit_cost', 'null'::jsonb) <> 'null'::jsonb then
      v_cost := coalesce(round(app.jsonb_int(v_line -> 'pack_cost')::numeric / v_item.units_per_purchase_unit, 4),
                         app.jsonb_int(v_line -> 'unit_cost'));
      if v_cost is null or v_cost not between 0 and 100000000 then
        raise exception '% : coût d''achat invalide (nombre entier de FCFA).', v_label using errcode = '22023';
      end if;
    end if;

    insert into public.store_lots (organization_id, facility_id, receipt_id, line_no, item_id, batch_number, expiry_date, unit_cost)
    values (v_org, p_facility_id, v_row.id, v_rec.n, v_item.id, v_batch, v_expiry, v_cost) returning id into v_lot;
    insert into public.store_movements (organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost, occurred_on, performed_by)
    values (v_org, p_facility_id, v_lot, v_item.id, 'RECEIPT', v_qty, v_cost, v_on, auth.uid());
  end loop;
  perform app.emit_event('store.receipt_recorded', 'store_receipt', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.record_store_receipt is
  'Enregistre une entrée au magasin : livraison justifiée d''un fournisseur, ou stock de départ (store.receive).';

create or replace function public.cancel_store_receipt(p_id uuid, p_reason text)
returns public.store_receipts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_row    public.store_receipts;
begin
  select r.* into v_row from public.store_receipts r where r.id = p_id and r.organization_id = app.current_organization_id() for update;
  if v_row.id is null then
    raise exception 'Cette entrée est introuvable.' using errcode = 'P0002';
  end if;
  if v_row.facility_id not in (select app.current_facility_ids()) or not app.has_permission('store.receive', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit d''annuler une entrée au magasin.' using errcode = '42501';
  end if;
  if v_row.cancelled_at is not null then
    raise exception 'Cette entrée est déjà annulée.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi cette entrée est annulée.' using errcode = '22023';
  end if;
  if v_row.created_at < now() - interval '7 days' then
    raise exception 'Une entrée s''annule dans les 7 jours.' using errcode = '22023';
  end if;
  perform app.lock_store_stock(v_row.facility_id, array(select l.item_id from public.store_lots l where l.receipt_id = p_id));
  perform 1 from public.store_lots l where l.receipt_id = p_id order by l.id for update;
  if exists (select 1 from public.store_lots l where l.receipt_id = p_id and l.quantity_available <> l.quantity_received) then
    raise exception 'Des articles de cette entrée sont déjà sortis : elle ne s''annule plus.' using errcode = '22023';
  end if;
  insert into public.store_movements (organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost, reason, performed_by)
  select l.organization_id, l.facility_id, l.id, l.item_id, 'RECEIPT_CANCEL', -l.quantity_received, l.unit_cost, v_reason, auth.uid()
  from public.store_lots l where l.receipt_id = p_id;
  update public.store_receipts set cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
  where id = p_id returning * into v_row;
  perform app.emit_event('store.receipt_cancelled', 'store_receipt', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.cancel_store_receipt is 'Annule une entrée mal saisie, dans les 7 jours et si rien n''en est sorti (store.receive).';

-- =============================================================================
-- Demandes
-- =============================================================================

-- store_availability : ce que le magasin peut remettre, pour qui prépare une demande (sans coût).
-- Déjà demandé = reste à servir des demandes en cours.
create or replace function public.store_availability(p_facility_id uuid, p_destination text)
returns table (item_id uuid, category varchar, name varchar, unit_label varchar, quantity_available bigint, quantity_awaited bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not (app.has_permission('store.view', p_facility_id)
             or app.has_permission(case p_destination when 'PHARMACY' then 'pharmacy.manage_stock' else 'store.request' end, p_facility_id)) then
    raise exception 'Vous n''avez pas le droit de demander au magasin de cet établissement.' using errcode = '42501';
  end if;
  return query
  select i.id, coalesce(i.category, p.category), i.name, i.unit_label,
         (select coalesce(sum(l.quantity_available), 0) from public.store_lots l
          where l.facility_id = p_facility_id and l.item_id = i.id and l.quantity_available > 0 and app.store_lot_usable(l))::bigint,
         app.store_awaited(p_facility_id, i.id)
  from public.store_items i left join public.pharmacy_products p on p.id = i.product_id
  where i.organization_id = app.current_organization_id() and i.status = 'ACTIVE'
    and i.kind = case p_destination when 'PHARMACY' then 'MEDICAL' else 'GENERAL' end
  order by i.name;
end;
$$;
comment on function public.store_availability is 'Articles que le magasin peut remettre à un service ou à la pharmacie, sans les coûts.';

create or replace function app.store_awaited(p_facility_id uuid, p_item_id uuid)
returns bigint
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(ri.quantity_requested - ri.quantity_served), 0)::bigint
  from public.store_request_items ri join public.store_requests r on r.id = ri.store_request_id
  where ri.item_id = p_item_id and r.facility_id = p_facility_id and r.status in ('SUBMITTED', 'PARTIALLY_SERVED')
$$;

create or replace function public.submit_store_request(
  p_facility_id uuid,
  p_destination text,
  p_reason      text,
  p_lines       jsonb,
  p_service_id  uuid default null,
  p_priority    text default 'NORMAL',
  p_request_id  uuid default null
)
returns public.store_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.current_organization_id();
  v_reason text := app.optional_text(p_reason, 500, 'Motif de la demande');
  v_row    public.store_requests;
  v_rec    record;
  v_label  text;
  v_item   public.store_items;
  v_id     uuid;
  v_desc   text;
  v_unit   text;
  v_qty    bigint;
begin
  if p_destination is null or p_destination not in ('SERVICE', 'PHARMACY') then
    raise exception 'La demande est pour un service ou pour la pharmacie.' using errcode = '22023';
  end if;
  if v_org is null or auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission(case p_destination when 'PHARMACY' then 'pharmacy.manage_stock' else 'store.request' end, p_facility_id) then
    raise exception 'Vous n''avez pas le droit de demander au magasin de cet établissement.' using errcode = '42501';
  end if;
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('store_request:' || p_request_id::text, 0));
    select r.* into v_row from public.store_requests r where r.organization_id = v_org and r.request_id = p_request_id;
    if v_row.id is not null then
      if v_row.requested_by <> auth.uid() or v_row.facility_id <> p_facility_id then
        raise exception 'Cette opération a déjà été enregistrée par quelqu''un d''autre.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  if p_destination = 'SERVICE' and not exists (select 1 from public.services s where s.id = p_service_id and s.facility_id = p_facility_id
                                               and s.is_active) then
    raise exception 'Choisissez le service qui demande.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez le motif de la demande.' using errcode = '22023';
  end if;
  if p_priority is null or p_priority not in ('NORMAL', 'URGENT') then
    raise exception 'Priorité : normale ou urgente.' using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 50 then
    raise exception 'Une demande contient de 1 à 50 articles.' using errcode = '22023';
  end if;
  insert into public.store_requests (organization_id, facility_id, destination, service_id, requested_by, priority, reason, request_id)
  values (v_org, p_facility_id, p_destination, case when p_destination = 'SERVICE' then p_service_id end, auth.uid(), p_priority, v_reason, p_request_id)
  returning * into v_row;
  for v_rec in select l.value as line, l.n from jsonb_array_elements(p_lines) with ordinality as l (value, n) order by l.n loop
    v_label := format('Ligne %s', v_rec.n);
    if jsonb_typeof(v_rec.line) <> 'object' then
      raise exception '% : ligne illisible.', v_label using errcode = '22023';
    end if;
    v_item := null;
    v_id := app.json_uuid(v_rec.line, 'item_id', v_label || ' : article');
    if v_id is not null then
      select i.* into v_item from public.store_items i where i.id = v_id and i.organization_id = v_org for share;
      if v_item.id is null or v_item.status <> 'ACTIVE' then
        raise exception '% : choisissez un article du magasin.', v_label using errcode = '22023';
      end if;
      if (v_item.kind = 'MEDICAL') <> (p_destination = 'PHARMACY') then
        raise exception '% : %', format('Ligne %s (%s)', v_rec.n, v_item.name),
          case when v_item.kind = 'MEDICAL' then 'un produit médical se demande à la pharmacie, pas au magasin.'
               else 'la pharmacie se réapprovisionne en produits médicaux ; demandez les fournitures pour votre service.' end
          using errcode = '22023';
      end if;
      if exists (select 1 from public.store_request_items x where x.store_request_id = v_row.id and x.item_id = v_id) then
        raise exception 'Ligne % (%) : cet article figure deux fois.', v_rec.n, v_item.name using errcode = '22023';
      end if;
      v_desc := v_item.name;
      v_unit := v_item.unit_label;
    else
      if p_destination = 'PHARMACY' then
        raise exception '% : choisissez un produit de la pharmacie.', v_label using errcode = '22023';
      end if;
      v_desc := app.json_text(v_rec.line, 'description', 200, v_label || ' : article');
      v_unit := coalesce(app.json_text(v_rec.line, 'unit_label', 30, v_label || ' : unité'), 'pièce');
      if v_desc is null then
        raise exception '% : choisissez un article, ou décrivez celui qui n''est pas dans la liste.', v_label using errcode = '22023';
      end if;
    end if;
    v_qty := app.jsonb_int(v_rec.line -> 'quantity');
    if v_qty is null or v_qty not between 1 and 100000 then
      raise exception 'Ligne % (%) : la quantité est un nombre entier de 1 à 100 000.', v_rec.n, v_desc using errcode = '22023';
    end if;
    insert into public.store_request_items (organization_id, store_request_id, line_no, item_id, description, unit_label, quantity_requested, note)
    values (v_org, v_row.id, v_rec.n, v_item.id, v_desc, v_unit, v_qty, app.json_text(v_rec.line, 'note', 300, v_label || ' : précision'));
  end loop;
  perform app.emit_event('store.request_submitted', 'store_request', v_row.id, v_row.facility_id, jsonb_build_object('destination', p_destination));
  return v_row;
end;
$$;
comment on function public.submit_store_request is
  'Demande des fournitures pour un service (store.request) ou un réassort de la pharmacie (pharmacy.manage_stock) ; un article non stocké se décrit en toutes lettres.';

create or replace function app.lock_store_request(p_id uuid)
returns public.store_requests
language plpgsql
set search_path = ''
as $$
declare
  v_row public.store_requests;
begin
  select r.* into v_row from public.store_requests r
  where r.id = p_id and r.organization_id = app.current_organization_id() and r.facility_id in (select app.current_facility_ids())
  for update;
  if v_row.id is null then
    raise exception 'Cette demande au magasin est introuvable.' using errcode = 'P0002';
  end if;
  return v_row;
end;
$$;

-- end_store_request : le demandeur retire sa demande tant que rien n'est servi ; le magasinier dit que
-- le reste (ou toute la demande) ne sera pas servi, avec le motif.
create or replace function public.end_store_request(p_id uuid, p_reason text)
returns public.store_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.store_requests := app.lock_store_request(p_id);
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_mine   boolean := v_row.requested_by = auth.uid()
                      or (v_row.destination = 'PHARMACY' and app.has_permission('pharmacy.manage_stock', v_row.facility_id));
begin
  if not v_mine and not app.has_permission('store.issue', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de clore cette demande.' using errcode = '42501';
  end if;
  if v_row.status not in ('SUBMITTED', 'PARTIALLY_SERVED') then
    raise exception 'Cette demande est déjà terminée.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez le motif.' using errcode = '22023';
  end if;
  update public.store_requests
     set status = case when v_row.status = 'PARTIALLY_SERVED' then 'CLOSED' when v_mine then 'CANCELLED' else 'REFUSED' end,
         ended_at = now(), ended_by = auth.uid(), end_reason = v_reason
   where id = p_id returning * into v_row;
  perform app.emit_event('store.request_ended', 'store_request', v_row.id, v_row.facility_id, jsonb_build_object('status', v_row.status));
  return v_row;
end;
$$;
comment on function public.end_store_request is 'Retire une demande (demandeur) ou clôt ce qui ne sera pas servi (store.issue), avec un motif.';

-- L'état d'une demande en cours suit ses quantités servies.
create or replace function app.refresh_store_request(p_id uuid)
returns void
language sql
set search_path = ''
as $$
  update public.store_requests r
     set status = case when x.missing = 0 then 'SERVED' when x.served > 0 then 'PARTIALLY_SERVED' else 'SUBMITTED' end
    from (select count(*) filter (where i.quantity_served < i.quantity_requested) as missing, sum(i.quantity_served) as served
          from public.store_request_items i where i.store_request_id = p_id) x
   where r.id = p_id and r.status in ('SUBMITTED', 'PARTIALLY_SERVED', 'SERVED')
$$;

-- Qui peut recevoir au nom d'un service : quelqu'un qui peut demander au magasin.
create or replace function public.store_receivers(p_facility_id uuid)
returns table (user_id uuid, display_name varchar, roles text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) or not app.has_permission('store.issue', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de remettre des articles dans cet établissement.' using errcode = '42501';
  end if;
  return query
  select p.id, p.display_name,
         (select string_agg(distinct r.name, ', ' order by r.name)
          from public.user_roles ur join public.roles r on r.id = ur.role_id and r.is_active
          where ur.user_id = p.id and ur.status = 'ACTIVE' and (ur.facility_id is null or ur.facility_id = p_facility_id)
            and ur.valid_from <= now() and (ur.valid_to is null or ur.valid_to > now()))::text
  from public.profiles p
  where p.organization_id = app.current_organization_id() and p.id <> auth.uid()
    and app.user_has_permission(p.id, 'store.request', p_facility_id)
  order by p.display_name;
end;
$$;
comment on function public.store_receivers is 'Personnes à qui le magasinier peut remettre des articles (store.issue).';

-- serve_store_request : p_items = [{"request_item_id", "quantity"}]. Sortie du lot qui périme le
-- premier, sinon du plus ancien. Vers un service : remis à p_received_by. Vers la pharmacie : en route.
create or replace function public.serve_store_request(p_id uuid, p_items jsonb, p_received_by uuid default null, p_request_id uuid default null)
returns public.store_handovers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row      public.store_requests := app.lock_store_request(p_id);
  v_handover public.store_handovers;
  v_pharmacy boolean := v_row.destination = 'PHARMACY';
  v_line     record;
  v_item     public.store_request_items;
  v_lot      record;
  v_qty      bigint;
  v_left     bigint;
  v_take     integer;
  v_seen     uuid[] := array[]::uuid[];
begin
  if not app.has_permission('store.issue', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de remettre des articles dans cet établissement.' using errcode = '42501';
  end if;
  if v_row.requested_by = auth.uid() then
    raise exception 'Vous ne pouvez pas servir votre propre demande.' using errcode = '42501';
  end if;
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('store_handover:' || p_request_id::text, 0));
    select h.* into v_handover from public.store_handovers h
    where h.organization_id = v_row.organization_id and h.client_request_id = p_request_id;
    if v_handover.id is not null then
      if v_handover.handed_by <> auth.uid() or v_handover.store_request_id <> p_id
         or (not v_pharmacy and v_handover.received_by is distinct from p_received_by)
         or (select jsonb_object_agg(x.id, x.quantity) from (select m.request_item_id as id, -sum(m.quantity) as quantity from public.store_movements m
               where m.handover_id = v_handover.id and m.movement_type in ('ISSUE_SERVICE', 'TRANSFER_PHARMACY') group by m.request_item_id) x)
            is distinct from (select jsonb_object_agg(coalesce(l.value ->> 'request_item_id', ''), l.value -> 'quantity')
                              from jsonb_array_elements(case jsonb_typeof(p_items) when 'array' then p_items end) l) then
        raise exception 'Cette remise est déjà enregistrée, avec d''autres quantités ou une autre personne. Rechargez la page.' using errcode = '22023';
      end if;
      if v_handover.status = 'CANCELLED' then
        raise exception 'Cette remise a été annulée. Rechargez la page.' using errcode = '40001';
      end if;
      return v_handover;
    end if;
  end if;
  if v_row.status not in ('SUBMITTED', 'PARTIALLY_SERVED') then
    raise exception 'Cette demande n''est pas à servir.' using errcode = '22023';
  end if;
  if not v_pharmacy and (p_received_by is null or p_received_by = auth.uid()
                         or not exists (select 1 from public.profiles pr where pr.id = p_received_by and pr.organization_id = v_row.organization_id)
                         or not app.user_has_permission(p_received_by, 'store.request', v_row.facility_id)) then
    raise exception 'Indiquez la personne du service qui reçoit les articles.' using errcode = '22023';
  end if;
  if v_pharmacy and p_received_by is not null then
    raise exception 'La pharmacie confirme elle-même la réception après contrôle.' using errcode = '22023';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0
     or exists (select 1 from jsonb_array_elements(p_items) l where jsonb_typeof(l.value) <> 'object') then
    raise exception 'Indiquez au moins un article remis.' using errcode = '22023';
  end if;
  insert into public.store_handovers (organization_id, facility_id, store_request_id, handed_by, status, received_by, received_at, client_request_id)
  values (v_row.organization_id, v_row.facility_id, p_id, auth.uid(), case when v_pharmacy then 'IN_TRANSIT' else 'RECEIVED' end,
          p_received_by, case when not v_pharmacy then now() end, p_request_id)
  returning * into v_handover;
  -- Dans l'ordre des articles : deux remises simultanées ne se bloquent pas l'une l'autre.
  for v_line in
    select l.value as line, i.id from jsonb_array_elements(p_items) l
    left join public.store_request_items i on i.store_request_id = p_id and i.id::text = l.value ->> 'request_item_id'
    order by i.item_id nulls first
  loop
    select i.* into v_item from public.store_request_items i where i.id = v_line.id for update;
    if v_item.id is null or v_item.item_id is null then
      raise exception 'Un article remis ne vient pas de cette demande, ou n''est pas tenu en stock.' using errcode = '22023';
    end if;
    if v_item.id = any (v_seen) then
      raise exception '% : cet article figure deux fois.', v_item.description using errcode = '22023';
    end if;
    v_seen := v_seen || v_item.id;
    v_qty := app.jsonb_int(v_line.line -> 'quantity');
    if v_qty is null or v_qty < 1 or v_qty > v_item.quantity_requested - v_item.quantity_served then
      raise exception '% : quantité remise entre 1 et % (unité : %).', v_item.description,
        v_item.quantity_requested - v_item.quantity_served, v_item.unit_label using errcode = '22023';
    end if;
    if exists (select 1 from public.store_items i where i.id = v_item.item_id and i.status <> 'ACTIVE') then
      raise exception '% : cet article est suspendu ou retiré, il ne sort plus du magasin.', v_item.description using errcode = '22023';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('store_stock:' || v_row.facility_id::text || ':' || v_item.item_id::text, 0));
    v_left := v_qty;
    for v_lot in
      select l.id, l.quantity_available, l.unit_cost from public.store_lots l join public.store_receipts r on r.id = l.receipt_id
      where l.facility_id = v_row.facility_id and l.item_id = v_item.item_id and l.quantity_available > 0 and app.store_lot_usable(l)
      order by l.expiry_date nulls last, r.received_on, l.created_at, l.id
      for update of l
    loop
      exit when v_left = 0;
      v_take := least(v_left, v_lot.quantity_available);
      insert into public.store_movements (organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost,
                                          handover_id, request_item_id, performed_by)
      values (v_row.organization_id, v_row.facility_id, v_lot.id, v_item.item_id,
              case when v_pharmacy then 'TRANSFER_PHARMACY' else 'ISSUE_SERVICE' end, -v_take, v_lot.unit_cost, v_handover.id, v_item.id, auth.uid());
      v_left := v_left - v_take;
    end loop;
    if v_left > 0 then
      raise exception '% : il n''en reste que % au magasin (unité : %).', v_item.description, v_qty - v_left, v_item.unit_label
        using errcode = '22023';
    end if;
    update public.store_request_items set quantity_served = quantity_served + v_qty where id = v_item.id;
  end loop;
  perform app.refresh_store_request(p_id);
  perform app.emit_event('store.request_served', 'store_request', p_id, v_row.facility_id, jsonb_build_object('handover_id', v_handover.id));
  return v_handover;
end;
$$;
comment on function public.serve_store_request is
  'Remet au service, ou envoie à la pharmacie, tout ou partie d''une demande ; le lot qui périme le premier sort le premier (store.issue).';

-- Lignes d'une remise (lots, sans coût) : le magasin, le demandeur, le receveur, la pharmacie pour ses réassorts.
create or replace function public.store_handover_lines(p_handover_id uuid)
returns table (movement_id uuid, item_id uuid, product_id uuid, name varchar, unit_label varchar, batch_number varchar, expiry_date date,
               quantity integer, quantity_refused integer, refusal_reason varchar, usable boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.store_handovers h join public.store_requests r on r.id = h.store_request_id
                 where h.id = p_handover_id and h.organization_id = app.current_organization_id()
                   and h.facility_id in (select app.current_facility_ids())
                   and (auth.uid() in (r.requested_by, h.received_by) or app.has_permission('store.view', h.facility_id)
                        or (r.destination = 'PHARMACY' and app.has_permission('pharmacy.view', h.facility_id)))) then
    raise exception 'Cette remise est introuvable.' using errcode = 'P0002';
  end if;
  return query
  select m.id, i.id, i.product_id, i.name, i.unit_label, l.batch_number, l.expiry_date, -m.quantity, coalesce(x.quantity, 0), x.reason, app.store_lot_usable(l)
  from public.store_movements m
  join public.store_items i on i.id = m.item_id
  join public.store_lots l on l.id = m.lot_id
  left join public.store_movements x on x.corrected_movement_id = m.id and x.movement_type = 'TRANSFER_REFUSED'
  where m.handover_id = p_handover_id and m.movement_type in ('ISSUE_SERVICE', 'TRANSFER_PHARMACY')
  order by i.name, l.expiry_date;
end;
$$;
comment on function public.store_handover_lines is 'Lots remis par le magasin, sans les coûts, avec ce que la pharmacie a refusé.';

-- receive_store_transfer : le pharmacien contrôle CHAQUE ligne de l'envoi :
-- [{"movement_id", "accepted" (0 à la quantité envoyée), "outcome" et "reason" (si une part est refusée), "quarantine"}].
-- L'accepté entre dans le stock de la pharmacie, une réception REC par fournisseur d'origine. Le refusé
-- revient dans son lot au magasin ; il en ressort aussitôt en casse (outcome DAMAGED) ou en perte
-- (MISSING : pas arrivé), et n'est de nouveau disponible que s'il est bon à remettre (RETURNED).
create or replace function public.receive_store_transfer(p_handover_id uuid, p_lines jsonb)
returns public.store_handovers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row        public.store_handovers;
  v_request    uuid;
  v_rec        record;
  v_label      text;
  v_accepted   bigint;
  v_reason     text;
  v_quarantine boolean;
  v_outcome    text;
  v_lot        public.store_lots;
  v_receipt    uuid;
  v_batch      public.pharmacy_batches;
begin
  select h.store_request_id into v_request from public.store_handovers h where h.id = p_handover_id;
  perform app.lock_store_request(v_request);
  select h.* into v_row from public.store_handovers h where h.id = p_handover_id for update;
  if not app.has_permission('pharmacy.receive', v_row.facility_id) then
    raise exception 'Seule la pharmacie contrôle et reçoit cet envoi.' using errcode = '42501';
  end if;
  if v_row.status <> 'IN_TRANSIT' then
    raise exception '%', case v_row.status when 'CANCELLED' then 'Le magasin a annulé cet envoi.' else 'Cet envoi est déjà reçu.' end using errcode = '22023';
  end if;
  if v_row.handed_by = auth.uid() then
    raise exception 'La personne qui a préparé l''envoi ne le reçoit pas.' using errcode = '42501';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array'
     or exists (select 1 from jsonb_array_elements(p_lines) l where jsonb_typeof(l.value) <> 'object')
     or (select count(*) from jsonb_array_elements(p_lines)) <> (select count(*) from public.store_movements m
                                                                where m.handover_id = p_handover_id and m.movement_type = 'TRANSFER_PHARMACY') then
    raise exception 'Contrôlez chaque ligne de l''envoi avant de confirmer.' using errcode = '22023';
  end if;
  perform app.lock_store_stock(v_row.facility_id, array(select m.item_id from public.store_movements m where m.handover_id = p_handover_id));
  -- Un même lot venu de deux entrées a deux lignes, mais un seul état à la pharmacie.
  if exists (
       select 1 from jsonb_array_elements(p_lines) e
       join public.store_movements m on m.id::text = e.value ->> 'movement_id' and m.handover_id = p_handover_id
       join public.store_lots l on l.id = m.lot_id
       where app.jsonb_int(e.value -> 'accepted') > 0
       group by l.item_id, l.batch_number having count(distinct coalesce(e.value ->> 'quarantine', 'false')) > 1) then
    raise exception 'Le même lot figure sur deux lignes : mettez les deux en quarantaine, ou aucune.' using errcode = '22023';
  end if;
  for v_rec in
    select m.*, l.batch_number, l.expiry_date, l.unit_cost as lot_cost, i.name, i.product_id, i.status as item_status, r.supplier_id, x.line
    from public.store_movements m
    join public.store_lots l on l.id = m.lot_id
    join public.store_items i on i.id = m.item_id
    join public.store_receipts r on r.id = l.receipt_id
    left join lateral (select e.value as line from jsonb_array_elements(p_lines) e where e.value ->> 'movement_id' = m.id::text limit 1) x on true
    where m.handover_id = p_handover_id and m.movement_type = 'TRANSFER_PHARMACY'
    order by i.product_id, l.batch_number, m.id
  loop
    v_label := format('%s, lot %s', v_rec.name, v_rec.batch_number);
    if v_rec.line is null then
      raise exception '% : contrôlez cette ligne avant de confirmer.', v_label using errcode = '22023';
    end if;
    v_accepted := app.jsonb_int(v_rec.line -> 'accepted');
    if v_accepted is null or v_accepted not between 0 and -v_rec.quantity then
      raise exception '% : la quantité acceptée va de 0 à %.', v_label, -v_rec.quantity using errcode = '22023';
    end if;
    v_reason := app.json_text(v_rec.line, 'reason', 300, v_label || ' : motif');
    if coalesce(v_rec.line -> 'quarantine', 'null'::jsonb) not in ('null'::jsonb, 'true'::jsonb, 'false'::jsonb) then
      raise exception '% : « quarantaine » vaut oui ou non.', v_label using errcode = '22023';
    end if;
    v_quarantine := coalesce((v_rec.line ->> 'quarantine')::boolean, false);
    if v_accepted < -v_rec.quantity then
      if v_reason is null then
        raise exception '% : indiquez pourquoi une partie est refusée.', v_label using errcode = '22023';
      end if;
      v_outcome := v_rec.line ->> 'outcome';
      if v_outcome is null or v_outcome not in ('RETURNED', 'DAMAGED', 'MISSING') then
        raise exception '% : dites si le reste est rendu en bon état, abîmé, ou manquant à l''arrivée.', v_label using errcode = '22023';
      end if;
      insert into public.store_movements (organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost,
                                          handover_id, request_item_id, corrected_movement_id, reason, performed_by)
      values (v_rec.organization_id, v_rec.facility_id, v_rec.lot_id, v_rec.item_id, 'TRANSFER_REFUSED', -v_rec.quantity - v_accepted,
              v_rec.unit_cost, p_handover_id, v_rec.request_item_id, v_rec.id, v_reason, auth.uid());
      if v_outcome <> 'RETURNED' then
        insert into public.store_movements (organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost, handover_id, reason, occurred_on, performed_by)
        values (v_rec.organization_id, v_rec.facility_id, v_rec.lot_id, v_rec.item_id, case v_outcome when 'DAMAGED' then 'DAMAGE' else 'LOSS' end,
                v_rec.quantity + v_accepted, v_rec.unit_cost, p_handover_id,
                left(format('%s par la pharmacie (%s) : %s', case v_outcome when 'DAMAGED' then 'Refusé' else 'Pas reçu' end, v_row.handover_number, v_reason), 300),
                app.org_today(v_rec.organization_id), auth.uid());
      end if;
      update public.store_request_items set quantity_served = quantity_served - (-v_rec.quantity - v_accepted)::integer where id = v_rec.request_item_id;
    end if;
    continue when v_accepted = 0;

    if v_rec.item_status <> 'ACTIVE' then
      raise exception '% : ce produit est suspendu ou retiré. Refusez cette ligne.', v_label using errcode = '22023';
    end if;
    if v_rec.expiry_date < app.org_today(v_rec.organization_id) then
      raise exception '% : ce lot est périmé. Refusez cette ligne.', v_label using errcode = '22023';
    end if;
    -- Bloqué au magasin, ou rappelé, pendant le trajet.
    select l.* into v_lot from public.store_lots l where l.id = v_rec.lot_id for update;
    if not app.store_lot_usable(v_lot) then
      raise exception '% : ce lot vient d''être bloqué ou rappelé. Refusez cette ligne.', v_label using errcode = '22023';
    end if;
    select r.id into v_receipt from public.pharmacy_receipts r where r.store_handover_id = p_handover_id and r.supplier_id = v_rec.supplier_id;
    if v_receipt is null then
      insert into public.pharmacy_receipts (organization_id, facility_id, supplier_id, delivery_note_number, received_on, notes, received_by, store_handover_id)
      values (v_rec.organization_id, v_rec.facility_id, v_rec.supplier_id, v_row.handover_number, app.org_today(v_rec.organization_id),
              'Reçu du magasin de la clinique', auth.uid(), p_handover_id)
      returning id into v_receipt;
    end if;
    v_batch := null;
    insert into public.pharmacy_batches (organization_id, facility_id, product_id, batch_number, expiry_date, receipt_id, supplier_id,
                                         status, status_reason, status_changed_at, status_changed_by)
    values (v_rec.organization_id, v_rec.facility_id, v_rec.product_id, v_rec.batch_number, v_rec.expiry_date, v_receipt, v_rec.supplier_id,
            case when v_quarantine then 'QUARANTINE' else 'AVAILABLE' end, case when v_quarantine then 'Contrôle à réception' end,
            case when v_quarantine then now() end, case when v_quarantine then auth.uid() end)
    on conflict (facility_id, product_id, batch_number) do nothing
    returning * into v_batch;
    if v_batch.id is null then
      select b.* into v_batch from public.pharmacy_batches b
      where b.facility_id = v_rec.facility_id and b.product_id = v_rec.product_id and b.batch_number = v_rec.batch_number for update;
      -- Lot vidé par l'annulation de sa réception : il repart de celle-ci.
      if v_batch.quantity_received = 0 and v_batch.quantity_available = 0 then
        perform set_config('sigap.pharmacy_batch_reset', v_batch.id::text, true);
        update public.pharmacy_batches
           set expiry_date = v_rec.expiry_date, manufactured_on = null, receipt_id = v_receipt, supplier_id = v_rec.supplier_id,
               unit_cost = null, correction_reason = null, status = case when v_quarantine then 'QUARANTINE' else 'AVAILABLE' end,
               status_reason = case when v_quarantine then 'Contrôle à réception' end,
               status_changed_at = case when v_quarantine then now() end, status_changed_by = case when v_quarantine then auth.uid() end
         where id = v_batch.id returning * into v_batch;
        perform set_config('sigap.pharmacy_batch_reset', '', true);
      end if;
      if v_batch.expiry_date <> v_rec.expiry_date then
        raise exception '% : la pharmacie connaît ce lot avec la péremption du %. Vérifiez la boîte, puis corrigez le lot ou refusez la ligne.',
          v_label, to_char(v_batch.expiry_date, 'DD/MM/YYYY') using errcode = '22023';
      end if;
      if v_batch.status in ('RECALLED', 'DAMAGED') then
        raise exception '% : ce lot est rappelé ou détérioré à la pharmacie. Refusez cette ligne.', v_label using errcode = '22023';
      end if;
      if v_quarantine and v_batch.status <> 'QUARANTINE' then
        raise exception '% : ce lot est déjà en stock et utilisable ; mettez d''abord tout le lot en quarantaine.', v_label using errcode = '22023';
      end if;
    end if;
    insert into public.pharmacy_stock_movements (organization_id, facility_id, batch_id, product_id, movement_type, quantity, unit_cost, receipt_id, performed_by)
    values (v_rec.organization_id, v_rec.facility_id, v_batch.id, v_rec.product_id, 'RECEIPT', v_accepted, v_rec.lot_cost, v_receipt, auth.uid());
  end loop;
  update public.store_handovers set status = 'RECEIVED', received_by = auth.uid(), received_at = now()
  where id = p_handover_id returning * into v_row;
  perform app.refresh_store_request(v_request);
  perform app.emit_event('store.transfer_received', 'store_handover', p_handover_id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.receive_store_transfer is
  'Le pharmacien contrôle un envoi du magasin : l''accepté entre en stock à la pharmacie, le refusé revient au magasin (pharmacy.receive).';

-- cancel_store_handover : une remise mal notée, ou un envoi que la pharmacie n'a pas encore contrôlé,
-- revient entièrement dans ses lots.
create or replace function public.cancel_store_handover(p_handover_id uuid, p_reason text)
returns public.store_handovers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason  text := app.optional_text(p_reason, 300, 'Motif');
  v_request uuid;
  v_row     public.store_handovers;
begin
  select h.store_request_id into v_request from public.store_handovers h where h.id = p_handover_id;
  perform app.lock_store_request(v_request);
  select h.* into v_row from public.store_handovers h where h.id = p_handover_id for update;
  if not app.has_permission('store.issue', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit d''annuler une remise du magasin.' using errcode = '42501';
  end if;
  if auth.uid() = v_row.received_by or exists (select 1 from public.store_requests r where r.id = v_request and r.requested_by = auth.uid()) then
    raise exception 'Vous avez demandé ou reçu ces articles : une autre personne annule cette remise.' using errcode = '42501';
  end if;
  if v_row.status = 'CANCELLED' then
    raise exception 'Cette remise est déjà annulée.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi cette remise est annulée.' using errcode = '22023';
  end if;
  if exists (select 1 from public.store_requests r where r.id = v_request and r.destination = 'PHARMACY') and v_row.status = 'RECEIVED' then
    raise exception 'La pharmacie a déjà contrôlé cet envoi : il ne s''annule plus.' using errcode = '22023';
  end if;
  if v_row.handed_at < now() - interval '7 days' then
    raise exception 'Une remise s''annule dans les 7 jours.' using errcode = '22023';
  end if;
  perform app.lock_store_stock(v_row.facility_id, array(select m.item_id from public.store_movements m where m.handover_id = p_handover_id));
  insert into public.store_movements (organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost,
                                      handover_id, request_item_id, corrected_movement_id, reason, performed_by)
  select m.organization_id, m.facility_id, m.lot_id, m.item_id, 'ISSUE_CANCEL', -m.quantity, m.unit_cost, m.handover_id, m.request_item_id, m.id, v_reason, auth.uid()
  from public.store_movements m where m.handover_id = p_handover_id and m.movement_type in ('ISSUE_SERVICE', 'TRANSFER_PHARMACY') order by m.lot_id;
  update public.store_request_items i set quantity_served = i.quantity_served - x.quantity
  from (select m.request_item_id, -sum(m.quantity)::integer as quantity from public.store_movements m
        where m.handover_id = p_handover_id and m.movement_type in ('ISSUE_SERVICE', 'TRANSFER_PHARMACY') group by m.request_item_id) x
  where i.id = x.request_item_id;
  update public.store_handovers set status = 'CANCELLED', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
  where id = p_handover_id returning * into v_row;
  -- Le magasin avait clos le reste : la demande redevient à servir. Close par le demandeur, elle le reste.
  update public.store_requests set status = 'SUBMITTED', ended_at = null, ended_by = null, end_reason = null
  where id = v_request and status = 'CLOSED' and ended_by in (v_row.handed_by, auth.uid());
  perform app.refresh_store_request(v_request);
  perform app.emit_event('store.handover_cancelled', 'store_handover', p_handover_id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.cancel_store_handover is
  'Annule une remise mal notée (7 jours), ou un envoi que la pharmacie n''a pas encore contrôlé : tout revient dans les lots (store.issue).';

-- link_store_request_item : l'article demandé en toutes lettres a maintenant sa fiche au magasin.
create or replace function public.link_store_request_item(p_request_item_id uuid, p_item_id uuid, p_quantity integer)
returns public.store_request_items
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.store_requests;
  v_row     public.store_request_items;
  v_item    public.store_items;
begin
  v_request := app.lock_store_request((select i.store_request_id from public.store_request_items i where i.id = p_request_item_id));
  if not app.has_permission('store.issue', v_request.facility_id) then
    raise exception 'Vous n''avez pas le droit de servir les demandes de cet établissement.' using errcode = '42501';
  end if;
  if v_request.requested_by = auth.uid() then
    raise exception 'Vous ne pouvez pas servir votre propre demande.' using errcode = '42501';
  end if;
  if v_request.status not in ('SUBMITTED', 'PARTIALLY_SERVED') then
    raise exception 'Cette demande est terminée.' using errcode = '22023';
  end if;
  select i.* into v_row from public.store_request_items i where i.id = p_request_item_id for update;
  if v_row.item_id is not null then
    raise exception 'Cet article est déjà rattaché au magasin. Rechargez la page.' using errcode = '40001';
  end if;
  select i.* into v_item from public.store_items i where i.id = p_item_id and i.organization_id = v_request.organization_id for share;
  if v_item.id is null or v_item.kind <> 'GENERAL' or v_item.status <> 'ACTIVE' then
    raise exception 'Choisissez une fourniture du magasin.' using errcode = '22023';
  end if;
  if exists (select 1 from public.store_request_items i where i.store_request_id = v_request.id and i.item_id = p_item_id) then
    raise exception '« % » figure déjà dans cette demande.', v_item.name using errcode = '22023';
  end if;
  if p_quantity is null or p_quantity not between 1 and 100000 then
    raise exception 'La quantité est un nombre entier de 1 à 100 000 (unité : %).', v_item.unit_label using errcode = '22023';
  end if;
  update public.store_request_items
     set item_id = v_item.id, description = v_item.name, unit_label = v_item.unit_label, quantity_requested = p_quantity,
         note = left(format('Demandé : %s, %s %s', v_row.description, v_row.quantity_requested, v_row.unit_label) || coalesce(' · ' || v_row.note, ''), 300)
   where id = p_request_item_id returning * into v_row;
  return v_row;
end;
$$;
comment on function public.link_store_request_item is
  'Rattache un article demandé en toutes lettres à une fourniture du magasin, une seule fois, avec la quantité dans son unité (store.issue).';

-- =============================================================================
-- Lots : blocage, pertes
-- =============================================================================
create or replace function app.lock_store_lot(p_id uuid)
returns public.store_lots
language plpgsql
set search_path = ''
as $$
declare
  v_row public.store_lots;
begin
  select l.* into v_row from public.store_lots l where l.id = p_id and l.organization_id = app.current_organization_id() for update;
  if v_row.id is null then
    raise exception 'Ce lot est introuvable.' using errcode = 'P0002';
  end if;
  if v_row.facility_id not in (select app.current_facility_ids()) or not app.has_permission('store.manage_stock', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de gérer le stock du magasin.' using errcode = '42501';
  end if;
  return v_row;
end;
$$;

create or replace function public.set_store_lot_blocked(p_lot_id uuid, p_blocked boolean, p_reason text)
returns public.store_lots
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.store_lots := app.lock_store_lot(p_lot_id);
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  if p_blocked is null or p_blocked = (v_row.blocked_at is not null) then
    raise exception 'Ce lot a déjà cet état. Rechargez la page.' using errcode = '40001';
  end if;
  if p_blocked and v_reason is null then
    raise exception 'Indiquez pourquoi ce lot est bloqué.' using errcode = '22023';
  end if;
  update public.store_lots
     set blocked_at = case when p_blocked then now() end, blocked_by = case when p_blocked then auth.uid() end,
         block_reason = case when p_blocked then v_reason end
   where id = p_lot_id returning * into v_row;
  return v_row;
end;
$$;
comment on function public.set_store_lot_blocked is 'Bloque ou débloque un lot du magasin (store.manage_stock).';

-- correct_store_lot : numéro ou péremption mal recopiés. Une date seule se corrige dans toutes les
-- entrées de ce numéro ; un numéro, dans l'entrée choisie. Dès que la pharmacie a reçu ce lot, c'est elle
-- qui corrige et le magasin suit. Un lot en route ne change pas : le pharmacien contrôle ce qu'il a lu.
create or replace function public.correct_store_lot(p_lot_id uuid, p_batch_number text, p_expiry_date text, p_reason text)
returns public.store_lots
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason  text := app.optional_text(p_reason, 300, 'Motif');
  v_batch   text := upper(app.optional_text(p_batch_number, 50, 'Numéro de lot'));
  v_expiry  date := app.parse_expiry_date(p_expiry_date);
  v_product uuid;
  v_today   date;
  v_lots    uuid[];
  v_row     public.store_lots;
begin
  select l.* into v_row from public.store_lots l where l.id = p_lot_id and l.organization_id = app.current_organization_id();
  if v_row.id is not null then
    perform app.lock_store_stock(v_row.facility_id, array[v_row.item_id]);
  end if;
  v_row := app.lock_store_lot(p_lot_id);
  select i.product_id into v_product from public.store_items i where i.id = v_row.item_id;
  if v_row.batch_number is null then
    raise exception 'Cette entrée n''a pas de numéro de lot à corriger.' using errcode = '22023';
  end if;
  if v_batch is null or v_expiry is null then
    raise exception 'Indiquez le numéro de lot et la péremption écrits sur la boîte (31/03/2028 ou 03/2028).' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi ce lot est corrigé.' using errcode = '22023';
  end if;
  if (v_batch, v_expiry) is not distinct from (v_row.batch_number::text, v_row.expiry_date) then
    raise exception 'Rien n''a changé.' using errcode = '22023';
  end if;
  v_today := app.org_today(v_row.organization_id);
  if v_expiry > v_today + 3653 then
    raise exception 'Date de péremption invraisemblable (plus de 10 ans).' using errcode = '22023';
  end if;
  -- Mêmes règles qu'à la pharmacie : une correction ne ranime pas un lot périmé et n'en périme pas un.
  if v_expiry <> v_row.expiry_date and v_row.expiry_date < v_today then
    raise exception 'Le lot % est périmé : sa péremption ne se corrige plus (sortez-le par « péremption »).', v_row.batch_number using errcode = '22023';
  end if;
  if v_expiry <> v_row.expiry_date and v_expiry < v_today then
    raise exception 'Une correction ne rend pas un lot périmé : bloquez-le, ou sortez-le par perte ou casse, avec un motif.' using errcode = '22023';
  end if;
  if app.store_lot_at_pharmacy(p_lot_id) then
    raise exception 'La pharmacie a déjà reçu ce lot : c''est elle qui le corrige, et le magasin suit.' using errcode = '22023';
  end if;
  select array_agg(l.id) into v_lots from public.store_lots l
  where l.facility_id = v_row.facility_id and l.item_id = v_row.item_id
    and (l.id = p_lot_id or (v_batch = v_row.batch_number and l.batch_number = v_row.batch_number));
  if exists (select 1 from unnest(v_lots) as x (id) where app.store_lot_in_transit(x.id)) then
    raise exception 'Ce lot est en route vers la pharmacie : annulez l''envoi, ou attendez son contrôle.' using errcode = '22023';
  end if;
  if exists (select 1 from public.pharmacy_batches b where b.facility_id = v_row.facility_id and b.product_id = v_product
               and b.batch_number = v_batch and b.quantity_received > 0 and b.expiry_date <> v_expiry)
     or app.store_other_expiry(v_row.facility_id, v_row.item_id, v_batch, v_expiry, v_lots) is not null then
    raise exception 'Le lot % est déjà connu avec une autre date de péremption. Vérifiez la boîte.', v_batch using errcode = '22023';
  end if;
  perform set_config('sigap.store_lot_correction', 'on', true);
  update public.store_lots set batch_number = v_batch, expiry_date = v_expiry, correction_reason = v_reason where id = any (v_lots);
  perform set_config('sigap.store_lot_correction', '', true);
  select l.* into v_row from public.store_lots l where l.id = p_lot_id;
  return v_row;
end;
$$;
comment on function public.correct_store_lot is
  'Corrige le numéro ou la péremption d''un lot mal recopié, tant que la pharmacie ne l''a pas reçu (store.manage_stock).';

create or replace function public.record_store_exit(
  p_lot_id uuid, p_movement_type text, p_quantity integer, p_reason text default null, p_occurred_on date default null, p_request_id uuid default null
)
returns public.store_movements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lot    public.store_lots := app.lock_store_lot(p_lot_id);
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_today  date := app.org_today(v_lot.organization_id);
  v_row    public.store_movements;
begin
  if p_request_id is not null then
    select m.* into v_row from public.store_movements m where m.organization_id = v_lot.organization_id and m.request_id = p_request_id;
    if v_row.id is not null then
      if v_row.performed_by <> auth.uid() or v_row.lot_id <> p_lot_id or v_row.movement_type <> p_movement_type or -v_row.quantity <> p_quantity then
        raise exception 'Cette opération a déjà été enregistrée avec d''autres données.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  if p_movement_type is null or p_movement_type not in ('LOSS', 'DAMAGE', 'EXPIRY') then
    raise exception 'Type de sortie : perte, casse ou péremption.' using errcode = '22023';
  end if;
  if p_movement_type = 'EXPIRY' and (v_lot.expiry_date is null or v_lot.expiry_date >= v_today) then
    raise exception 'Ce lot n''est pas périmé : choisissez perte ou casse.' using errcode = '22023';
  end if;
  if p_movement_type <> 'EXPIRY' and v_reason is null then
    raise exception 'Indiquez ce qui s''est passé.' using errcode = '22023';
  end if;
  if p_occurred_on is not null and (p_occurred_on > v_today or p_occurred_on < v_today - 90) then
    raise exception 'Date du constat : aujourd''hui ou dans les 90 derniers jours.' using errcode = '22023';
  end if;
  if p_quantity is null or p_quantity not between 1 and v_lot.quantity_available then
    raise exception 'Quantité à sortir : entre 1 et ce qui reste dans le lot (%).', v_lot.quantity_available using errcode = '22023';
  end if;
  insert into public.store_movements (organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost, reason, occurred_on, performed_by, request_id)
  values (v_lot.organization_id, v_lot.facility_id, v_lot.id, v_lot.item_id, p_movement_type, -p_quantity, v_lot.unit_cost,
          coalesce(v_reason, 'Lot périmé'), coalesce(p_occurred_on, v_today), auth.uid(), p_request_id)
  returning * into v_row;
  perform app.emit_event('store.exit_recorded', 'store_lot', v_lot.id, v_lot.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.record_store_exit is 'Sort du magasin une quantité perdue, cassée ou périmée (store.manage_stock).';

create or replace function public.cancel_store_exit(p_movement_id uuid, p_reason text)
returns public.store_movements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_lot    public.store_lots;
  v_old    public.store_movements;
  v_row    public.store_movements;
begin
  v_lot := app.lock_store_lot((select m.lot_id from public.store_movements m where m.id = p_movement_id));
  select m.* into v_old from public.store_movements m where m.id = p_movement_id;
  if v_old.movement_type not in ('LOSS', 'DAMAGE', 'EXPIRY') then
    raise exception 'Seule une perte, une casse ou une péremption s''annule ici.' using errcode = '22023';
  end if;
  if v_old.movement_type = 'DAMAGE' and v_old.handover_id is not null then
    raise exception 'La pharmacie a constaté cette casse à la réception : le magasin ne l''annule pas.' using errcode = '22023';
  end if;
  if exists (select 1 from public.store_movements m where m.corrected_movement_id = p_movement_id) then
    raise exception 'Cette sortie est déjà annulée.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi cette sortie est annulée.' using errcode = '22023';
  end if;
  if v_old.performed_at < now() - interval '7 days' then
    raise exception 'Une sortie s''annule dans les 7 jours.' using errcode = '22023';
  end if;
  insert into public.store_movements (organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost, corrected_movement_id, reason, performed_by)
  values (v_lot.organization_id, v_lot.facility_id, v_lot.id, v_lot.item_id, 'EXIT_CANCEL', -v_old.quantity, v_old.unit_cost, v_old.id, v_reason, auth.uid())
  returning * into v_row;
  perform app.emit_event('store.exit_cancelled', 'store_lot', v_lot.id, v_lot.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.cancel_store_exit is 'Annule, dans les 7 jours, une perte, une casse ou une péremption notée par erreur (store.manage_stock).';

-- Fournisseurs vus du magasin : sans leurs coordonnées ni leurs conditions.
create or replace function public.store_suppliers(p_facility_id uuid)
returns table (id uuid, name varchar, status varchar, supplies_health_products boolean, authorization_expires_on date)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) or not app.has_permission('store.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au magasin de cet établissement.' using errcode = '42501';
  end if;
  return query select s.id, s.name, s.status, s.supplies_health_products, s.authorization_expires_on
  from public.pharmacy_suppliers s where s.organization_id = app.current_organization_id() order by s.name;
end;
$$;
comment on function public.store_suppliers is 'Fournisseurs que le magasin peut choisir, sans leurs coordonnées (store.view).';

-- Lots d'un article que la pharmacie a rappelés : le magasin ne lit pas les lots de la pharmacie.
create or replace function public.store_recalled_lots(p_facility_id uuid, p_item_id uuid)
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) or not app.has_permission('store.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au magasin de cet établissement.' using errcode = '42501';
  end if;
  return query select l.id from public.store_lots l
  join public.store_items i on i.id = l.item_id
  where l.facility_id = p_facility_id and l.item_id = p_item_id and l.quantity_available > 0
    and exists (select 1 from public.pharmacy_batches b where b.product_id = i.product_id and b.batch_number = l.batch_number and b.status = 'RECALLED');
end;
$$;
comment on function public.store_recalled_lots is 'Lots du magasin rappelés par la pharmacie (store.view).';

-- =============================================================================
-- État du stock
-- =============================================================================
create or replace function public.store_stock(p_facility_id uuid)
returns table (
  item_id uuid, kind varchar, category varchar, code varchar, name varchar, unit_label varchar, purchase_unit varchar, units_per_purchase_unit integer,
  status varchar, storage_location varchar, critical_level integer, maximum_level integer,
  quantity_available bigint, quantity_blocked bigint, quantity_expired bigint, quantity_awaited bigint, next_expiry date,
  at_critical boolean, out_of_stock boolean, expiring_soon boolean, stock_value bigint, updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.current_organization_id();
  v_today date;
  v_alert integer;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) or not app.has_permission('store.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au stock du magasin de cet établissement.' using errcode = '42501';
  end if;
  v_today := app.org_today(v_org);
  v_alert := app.pharmacy_expiry_alert_days(v_org);
  return query
  with lots as (
    select l.item_id, l.quantity_available as qty, l.unit_cost, l.expiry_date, app.store_lot_usable(l) as usable,
           coalesce(l.expiry_date < v_today, false) as expired
    from public.store_lots l where l.facility_id = p_facility_id
  ), s as (
    select l.item_id, coalesce(sum(l.qty) filter (where l.usable), 0)::bigint as usable,
           coalesce(sum(l.qty) filter (where not l.usable and not l.expired), 0)::bigint as blocked,
           coalesce(sum(l.qty) filter (where l.expired), 0)::bigint as expired,
           min(l.expiry_date) filter (where l.usable and l.qty > 0) as next_expiry,
           round(coalesce(sum(l.qty * l.unit_cost) filter (where l.usable), 0))::bigint as value
    from lots l group by l.item_id
  )
  select i.id, i.kind, coalesce(i.category, p.category), p.code, i.name, i.unit_label, i.purchase_unit, i.units_per_purchase_unit,
         i.status, i.storage_location, i.critical_level, i.maximum_level,
         coalesce(s.usable, 0), coalesce(s.blocked, 0), coalesce(s.expired, 0), app.store_awaited(p_facility_id, i.id), s.next_expiry,
         i.status = 'ACTIVE' and i.critical_level > 0 and coalesce(s.usable, 0) <= i.critical_level,
         -- Rupture : un article surveillé ou déjà tenu au magasin, pas un produit que seule la pharmacie connaît.
         i.status = 'ACTIVE' and coalesce(s.usable, 0) = 0 and (i.critical_level > 0 or s.item_id is not null),
         coalesce(s.next_expiry <= v_today + v_alert, false), coalesce(s.value, 0), i.updated_at
  from public.store_items i
  left join public.pharmacy_products p on p.id = i.product_id
  left join s on s.item_id = i.id
  where i.organization_id = v_org and (i.status = 'ACTIVE' or coalesce(s.usable + s.blocked + s.expired, 0) > 0)
  order by i.name;
end;
$$;
comment on function public.store_stock is 'État du stock du magasin, un article par ligne : utilisable, bloqué, périmé, attendu, seuil critique atteint (store.view).';

-- -----------------------------------------------------------------------------
-- Tableau de bord du magasinier ; envois à contrôler dans celui du pharmacien
-- -----------------------------------------------------------------------------
create or replace function app.dashboard_magasinier(p_facility_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  w record;
begin
  select * into w from app.dash_periods(app.current_organization_id());
  return (
    with stock as (select * from public.store_stock(p_facility_id))
    select jsonb_build_object(
      'tasks', jsonb_build_array(
        (select app.dash_task('store_requests_to_serve', count(*), count(*) filter (where r.priority = 'URGENT'))
         from public.store_requests r where r.facility_id = p_facility_id and r.status in ('SUBMITTED', 'PARTIALLY_SERVED')),
        app.dash_task('store_at_critical', count(*) filter (where s.at_critical), count(*) filter (where s.at_critical and s.out_of_stock)),
        (select app.dash_task('store_in_transit', count(*)) from public.store_handovers h where h.facility_id = p_facility_id and h.status = 'IN_TRANSIT'),
        app.dash_task('store_expired', count(*) filter (where s.quantity_expired > 0), count(*) filter (where s.quantity_expired > 0)),
        app.dash_task('store_expiring', count(*) filter (where s.expiring_soon)),
        app.dash_task('store_without_level', count(*) filter (where s.status = 'ACTIVE' and s.critical_level = 0
                                                              and s.quantity_available + s.quantity_blocked + s.quantity_expired > 0))),
      'figures', jsonb_build_array(
        app.dash_figure('store_out_of_stock', count(*) filter (where s.out_of_stock), null, count(*) filter (where s.status = 'ACTIVE')),
        app.dash_figure('store_value', coalesce(sum(s.stock_value), 0)),
        (select app.dash_figure('store_loss_month', coalesce(round(-sum(m.quantity * m.unit_cost)), 0))
         from public.store_movements m
         where m.facility_id = p_facility_id and m.movement_type in ('LOSS', 'DAMAGE', 'EXPIRY') and m.performed_at >= w.month_start
           and not exists (select 1 from public.store_movements x where x.corrected_movement_id = m.id))),
      'chart', (
        select jsonb_build_object('key', 'store_issues', 'points',
                                  coalesce(jsonb_agg(jsonb_build_object('label', x.label, 'values', jsonb_build_array(x.value)) order by x.value desc, x.label), '[]'::jsonb))
        from (select coalesce(sv.name, 'Pharmacie') as label, round(-sum(m.quantity * m.unit_cost))::bigint as value
              from public.store_movements m
              join public.store_handovers h on h.id = m.handover_id
              join public.store_requests r on r.id = h.store_request_id
              left join public.services sv on sv.id = r.service_id
              where m.facility_id = p_facility_id and m.performed_at >= w.month_start and m.request_item_id is not null
              group by sv.name) x where x.value > 0))
    from stock s);
end;
$$;

CREATE OR REPLACE FUNCTION app.dashboard_pharmacien(p_facility_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $$
declare
  w record;
  d record;
begin
  select * into w from app.dash_periods(app.current_organization_id());
  select * into d from public.pharmacy_dashboard(p_facility_id, date_trunc('month', w.today)::date, w.today);
  return jsonb_build_object(
    'tasks', (
      select jsonb_build_array(
        app.dash_task('requests_to_review', d.submitted_request_count, count(*) filter (where r.status = 'SUBMITTED')),
        app.dash_task('requests_to_serve', d.to_serve_request_count, count(*) filter (where r.status <> 'SUBMITTED')),
        (select app.dash_task('store_transfers_to_receive', count(*)) from public.store_handovers h
         where h.facility_id = p_facility_id and h.status = 'IN_TRANSIT'),
        app.dash_task('out_of_stock', d.out_of_stock_count, d.out_of_stock_count),
        app.dash_task('batches_expired', d.expired_batch_count, d.expired_batch_count),
        app.dash_task('batches_expiring', d.expiring_batch_count))
      from public.pharmacy_requests r
      where r.facility_id = p_facility_id and r.priority = 'URGENT' and r.status in ('SUBMITTED', 'APPROVED', 'PARTIALLY_SERVED')),
    'figures', jsonb_build_array(
      app.dash_figure('below_minimum', d.below_minimum_count, null, d.active_product_count),
      app.dash_figure('stock_value', d.stock_value),
      app.dash_figure('stock_loss_month', d.loss_value)),
    'chart', (
      -- Un service qui a plus rendu que reçu n'est pas une sortie.
      select jsonb_build_object('key', 'issues_by_service', 'points',
                                coalesce(jsonb_agg(jsonb_build_object('label', s ->> 'service_name', 'values', jsonb_build_array((s ->> 'value')::bigint))
                                                   order by (s ->> 'value')::bigint desc, s ->> 'service_name'), '[]'::jsonb))
      from jsonb_array_elements(d.service_issues) s where (s ->> 'value')::bigint > 0));
end;
$$;

CREATE OR REPLACE FUNCTION public.dashboard(p_facility_id uuid, p_role text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  -- Profils qui ont un tableau de bord, dans l'ordre des onglets.
  v_built text[] := array['AGENT_ACCUEIL', 'AIDE_SOIGNANT', 'INFIRMIER', 'CAISSIER', 'MEDECIN_GENERALISTE', 'URGENTISTE',
                           'CHIRURGIEN', 'ANESTHESISTE', 'SAGE_FEMME', 'GYNECOLOGUE',
                           'LABORANTIN', 'RADIOLOGUE', 'MANIPULATEUR_RADIO', 'PHARMACIEN', 'MAGASINIER',
                           'DIRECTEUR', 'MEDECIN_CHEF', 'DIRECTEUR_FINANCIER', 'COMPTABLE', 'ACHETEUR', 'RH', 'ADMIN_SYSTEME', 'AUDITEUR'];
  v_roles jsonb;
  v_role  text;
  v_body  jsonb;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) then
    raise exception 'Vous n''avez pas accès au tableau de bord de cet établissement.' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('code', x.code, 'name', x.name) order by x.rank), '[]'::jsonb), min(x.code) filter (where x.first)
    into v_roles, v_role
  from (select r.code, r.name, array_position(v_built, r.code::text) as rank,
               row_number() over (order by array_position(v_built, r.code::text)) = 1 as first
        from public.roles r
        where r.code = any (v_built)
          and exists (select 1 from app.current_user_roles() c
                      where c.role_id = r.id and (c.facility_id is null or c.facility_id = p_facility_id))) x;
  if p_role is not null then
    if not v_roles @> jsonb_build_array(jsonb_build_object('code', p_role)) then
      raise exception 'Vous n''avez pas ce profil dans cet établissement.' using errcode = '42501';
    end if;
    v_role := p_role;
  end if;
  v_body := case v_role
              when 'AGENT_ACCUEIL'       then app.dashboard_agent_accueil(p_facility_id)
              when 'AIDE_SOIGNANT'       then app.dashboard_aide_soignant(p_facility_id)
              when 'INFIRMIER'           then app.dashboard_infirmier(p_facility_id)
              when 'CAISSIER'            then app.dashboard_caissier(p_facility_id)
              when 'MEDECIN_GENERALISTE' then app.dashboard_medecin_generaliste(p_facility_id)
              when 'URGENTISTE'          then app.dashboard_urgentiste(p_facility_id)
              when 'CHIRURGIEN'          then app.dashboard_chirurgien(p_facility_id)
              when 'ANESTHESISTE'        then app.dashboard_anesthesiste(p_facility_id)
              when 'SAGE_FEMME'          then app.dashboard_sage_femme(p_facility_id)
              when 'GYNECOLOGUE'         then app.dashboard_gynecologue(p_facility_id)
              when 'LABORANTIN'          then app.dashboard_laborantin(p_facility_id)
              when 'RADIOLOGUE'          then app.dashboard_radiologue(p_facility_id)
              when 'MANIPULATEUR_RADIO'  then app.dashboard_manipulateur_radio(p_facility_id)
              when 'PHARMACIEN'          then app.dashboard_pharmacien(p_facility_id)
              when 'MAGASINIER'          then app.dashboard_magasinier(p_facility_id)
              when 'DIRECTEUR'           then app.dashboard_directeur(p_facility_id)
              when 'MEDECIN_CHEF'        then app.dashboard_medecin_chef(p_facility_id)
              when 'DIRECTEUR_FINANCIER' then app.dashboard_directeur_financier(p_facility_id)
              when 'COMPTABLE'           then app.dashboard_comptable(p_facility_id)
              when 'ACHETEUR'            then app.dashboard_acheteur(p_facility_id)
              when 'RH'                  then app.dashboard_rh(p_facility_id)
              when 'ADMIN_SYSTEME'       then app.dashboard_admin_systeme(p_facility_id)
              when 'AUDITEUR'            then app.dashboard_auditeur(p_facility_id)
              else jsonb_build_object('tasks', '[]'::jsonb, 'figures', '[]'::jsonb, 'chart', null) end;
  return v_body || jsonb_build_object('role', v_role, 'roles', v_roles, 'own', app.dashboard_own(p_facility_id), 'computed_at', now());
end;
$$;

-- -----------------------------------------------------------------------------
-- Droits d'exécution
-- -----------------------------------------------------------------------------
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('save_store_item', 'set_store_item_levels', 'record_store_receipt', 'cancel_store_receipt', 'store_availability',
                        'submit_store_request', 'end_store_request', 'store_receivers', 'serve_store_request', 'store_handover_lines',
                        'receive_store_transfer', 'set_store_lot_blocked', 'record_store_exit', 'store_stock',
                        'cancel_store_handover', 'link_store_request_item', 'cancel_store_exit', 'correct_store_lot', 'store_suppliers', 'store_recalled_lots')
  loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'app'::regnamespace
      and p.proname in ('apply_store_movement', 'store_lot_usable', 'guard_store', 'sync_store_item', 'sync_store_lot', 'guard_store_transfer_receipt',
                        'check_store_catalog_right', 'check_store_levels', 'store_awaited', 'lock_store_request', 'refresh_store_request',
                        'lock_store_lot', 'lock_store_stock', 'dashboard_magasinier',
                        'store_lot_at_pharmacy', 'store_lot_in_transit', 'store_other_expiry', 'check_receipt_not_at_store')
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end;
$$;
