-- =============================================================================
-- Pharmacie (1re tranche : le stock) — note de conception révisée v2.0 (18/12/2026).
-- La pharmacie de la clinique est une PHARMACIE À USAGE INTÉRIEUR (PUI), pas une officine :
-- elle approvisionne les services (consultations, soins, bloc, maternité, urgences,
-- hospitalisation, laboratoire). Aucune vente de produits au patient séparément de l'acte de
-- soin : ni ce module ni la caisse ne le permettent (une exception éventuelle sera paramétrée
-- plus tard, après validation réglementaire). La facturation des soins reste aux Finances.
-- Cette tranche pose :
--   * le rôle PHARMACIEN (actif), les droits pharmacy.view / receive / manage_stock /
--     manage_catalog, et le pharmacien responsable de chaque établissement (avec sa période) ;
--   * le référentiel des produits (catégorie, DCI, marque, unités, seuils, conservation,
--     statut actif / suspendu / retiré) relié au besoin au référentiel des médicaments ;
--   * le référentiel des fournisseurs (statut réglementaire : seul un fournisseur agréé livre) ;
--   * un magasin central par établissement : réceptions justifiées par une pièce (facture ou
--     bon de livraison), lots (fabrication, péremption, fournisseur d'origine, statut), mouvements ;
--   * les blocages (quarantaine, suspension, rappel, détérioration) et les sorties pour perte,
--     casse, péremption ou rappel.
-- Les demandes des services, la consommation par patient, l'inventaire validé par un tiers et
-- les états viendront dans les tranches suivantes ; les types de mouvement sont déjà prévus.
-- Règle du dictionnaire (§47) : la quantité disponible d'un lot est un solde matérialisé, tenu
-- UNIQUEMENT par le déclencheur des mouvements ; un mouvement ne se modifie ni ne s'efface.
-- Écriture uniquement par les fonctions ci-dessous (SECURITY DEFINER). Les événements pharmacy.*
-- ne portent que des identifiants.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Droits et rôle PHARMACIEN
-- -----------------------------------------------------------------------------
insert into public.permissions (code, module, action, description) values
  ('pharmacy.view',           'pharmacy', 'view',           'Consulter le stock de la pharmacie et ses mouvements'),
  ('pharmacy.receive',        'pharmacy', 'receive',        'Enregistrer (et annuler) la réception des livraisons'),
  ('pharmacy.manage_stock',   'pharmacy', 'manage_stock',   'Gérer les lots (blocage, correction) et les sorties pour perte, casse, péremption ou rappel'),
  ('pharmacy.manage_catalog', 'pharmacy', 'manage_catalog', 'Gérer les produits, les fournisseurs et les paramètres de la pharmacie');

update public.roles set is_active = true,
  description = 'Pharmacie à usage intérieur : réception, stock, distribution aux services'
where code = 'PHARMACIEN';

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('PHARMACIEN',          'pharmacy.view'),
  ('PHARMACIEN',          'pharmacy.receive'),
  ('PHARMACIEN',          'pharmacy.manage_stock'),
  ('PHARMACIEN',          'pharmacy.manage_catalog'),
  -- La direction et les finances suivent le stock (coûts, fournisseurs). Les soignants n'ont
  -- pas ce droit : ils verront la disponibilité des produits avec les demandes des services.
  ('DIRECTEUR',           'pharmacy.view'),
  ('DIRECTEUR_FINANCIER', 'pharmacy.view'),
  ('COMPTABLE',           'pharmacy.view')
) as v (role_code, permission_code)
join public.roles r on r.code = v.role_code
join public.permissions p on p.code = v.permission_code
on conflict do nothing;

comment on table public.roles is 'Référentiel des rôles (20 rôles, 15 actifs).';

-- -----------------------------------------------------------------------------
-- Paramètres de la pharmacie (par organisation)
-- -----------------------------------------------------------------------------
create table public.pharmacy_settings (
  id                uuid        not null default gen_random_uuid() unique,
  organization_id   uuid primary key references public.organizations (id),
  -- Délai d'alerte avant péremption, en jours.
  expiry_alert_days integer     not null default 90 check (expiry_alert_days between 1 and 730),
  updated_at        timestamptz not null default now(),
  updated_by        uuid
);
comment on table public.pharmacy_settings is 'Paramètres de la pharmacie d''une organisation (délai d''alerte de péremption).';

-- -----------------------------------------------------------------------------
-- Pharmacien responsable de chaque établissement, avec sa période de responsabilité
-- -----------------------------------------------------------------------------
create table public.pharmacy_responsibles (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  pharmacist_id   uuid         not null references public.profiles (id),
  -- Numéro d'inscription à l'Ordre des pharmaciens (ou autre justificatif d'habilitation).
  license_number  varchar(50)  not null check (btrim(license_number) <> ''),
  qualification   varchar(150),
  starts_on       date         not null,
  ends_on         date,
  end_reason      varchar(300),
  notes           varchar(500),
  designated_by   uuid         not null references public.profiles (id),
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint pharmacy_responsibles_period check (ends_on is null or ends_on >= starts_on),
  constraint pharmacy_responsibles_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.pharmacy_responsibles is
  'Pharmacien responsable de la pharmacie d''un établissement et période de sa responsabilité (une seule à la fois).';
create unique index pharmacy_responsibles_one_current on public.pharmacy_responsibles (facility_id) where ends_on is null;
create index pharmacy_responsibles_facility_idx on public.pharmacy_responsibles (facility_id, starts_on desc);

-- -----------------------------------------------------------------------------
-- Fournisseurs
-- -----------------------------------------------------------------------------
create table public.pharmacy_suppliers (
  id                       uuid primary key default gen_random_uuid(),
  organization_id          uuid         not null references public.organizations (id),
  name                     varchar(150) not null check (btrim(name) <> ''),
  -- WHOLESALER grossiste-répartiteur ; MANUFACTURER fabricant ou laboratoire ; CENTRAL_PURCHASING
  -- centrale d'achat ; OTHER autre.
  supplier_type            varchar(30)  not null
                             check (supplier_type in ('WHOLESALER', 'MANUFACTURER', 'CENTRAL_PURCHASING', 'OTHER')),
  tax_id                   varchar(30),
  address                  varchar(300),
  phone                    varchar(30),
  email                    varchar(150),
  contact_name             varchar(150),
  contact_phone            varchar(30),
  -- Justificatif d'habilitation (agrément, autorisation d'exercer…) et sa fin de validité.
  authorization_reference  varchar(100),
  authorization_expires_on date,
  -- APPROVED agréé (peut livrer) ; PENDING en attente de justificatif ; SUSPENDED suspendu.
  status                   varchar(20)  not null default 'PENDING'
                             check (status in ('APPROVED', 'PENDING', 'SUSPENDED')),
  status_reason            varchar(300),
  -- Qui a agréé le fournisseur, et quand (dernier passage au statut APPROVED).
  approved_by              uuid         references public.profiles (id),
  approved_at              timestamptz,
  notes                    varchar(500),
  created_at               timestamptz  not null default now(),
  created_by               uuid         default auth.uid(),
  updated_at               timestamptz  not null default now(),
  updated_by               uuid,
  constraint pharmacy_suppliers_same_org unique (id, organization_id),
  constraint pharmacy_suppliers_approved_has_authorization
    check (status <> 'APPROVED'
           or (authorization_reference is not null and authorization_expires_on is not null and approved_by is not null)),
  constraint pharmacy_suppliers_suspended_reason
    check (status <> 'SUSPENDED' or btrim(coalesce(status_reason, '')) <> '')
);
comment on table public.pharmacy_suppliers is
  'Fournisseurs de la pharmacie ; seul un fournisseur agréé (justificatif valable) peut livrer.';
create unique index pharmacy_suppliers_name_unique on public.pharmacy_suppliers (organization_id, upper(name));

-- -----------------------------------------------------------------------------
-- Produits
-- -----------------------------------------------------------------------------
create table public.pharmacy_products (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid         not null references public.organizations (id),
  code                  varchar(30)  not null check (code ~ '^[A-Z][A-Z0-9_-]*$'),
  name                  varchar(150) not null check (btrim(name) <> ''),
  -- MEDICATION médicament ; MEDICAL_DEVICE dispositif médical ; CONSUMABLE consommable médical ;
  -- REAGENT réactif ; LAB_PRODUCT produit de laboratoire ; OTHER autre produit de santé.
  category              varchar(20)  not null
                          check (category in ('MEDICATION', 'MEDICAL_DEVICE', 'CONSUMABLE', 'REAGENT', 'LAB_PRODUCT',
                                              'OTHER')),
  inn                   varchar(150),
  brand_name            varchar(100),
  form                  varchar(50),
  strength              varchar(50),
  -- Unité de gestion et de délivrance (comprimé, ampoule, flacon, paire…) : le stock se compte
  -- dans cette unité.
  dispensing_unit       varchar(30)  not null check (btrim(dispensing_unit) <> ''),
  -- Conditionnement d'achat (boîte, carton…) et nombre d'unités qu'il contient (facteur de
  -- conversion) : la réception peut se saisir en boîtes.
  purchase_unit         varchar(30)  check (btrim(purchase_unit) <> ''),
  units_per_purchase_unit integer    not null default 1 check (units_per_purchase_unit between 1 and 100000),
  -- Médicament du référentiel de l'ordonnance (évite les doublons entre les deux référentiels).
  medication_id         uuid,
  requires_prescription boolean      not null default false,
  storage_conditions    varchar(200),
  minimum_stock         integer      not null default 0 check (minimum_stock between 0 and 1000000),
  maximum_stock         integer      check (maximum_stock between 1 and 1000000),
  -- ACTIVE ; SUSPENDED suspendu ; WITHDRAWN retiré. Suspendu ou retiré : ni réception ni sortie
  -- normale (les sorties pour perte, casse, péremption ou rappel restent possibles).
  status                varchar(20)  not null default 'ACTIVE' check (status in ('ACTIVE', 'SUSPENDED', 'WITHDRAWN')),
  status_reason         varchar(300),
  created_at            timestamptz  not null default now(),
  created_by            uuid         default auth.uid(),
  updated_at            timestamptz  not null default now(),
  updated_by            uuid,
  constraint pharmacy_products_code_unique unique (organization_id, code),
  constraint pharmacy_products_same_org unique (id, organization_id),
  constraint pharmacy_products_max_above_min check (maximum_stock is null or maximum_stock >= minimum_stock),
  constraint pharmacy_products_medication_only check (medication_id is null or category = 'MEDICATION'),
  constraint pharmacy_products_status_reason
    check (status = 'ACTIVE' or btrim(coalesce(status_reason, '')) <> ''),
  constraint pharmacy_products_medication_same_org
    foreign key (medication_id, organization_id) references public.medications (id, organization_id)
);
comment on table public.pharmacy_products is
  'Référentiel des produits de santé de la pharmacie à usage intérieur (aucun prix de vente : la facturation est aux Finances).';
create index pharmacy_products_medication_idx on public.pharmacy_products (medication_id);

-- -----------------------------------------------------------------------------
-- Réceptions (bon de réception REC), lots et mouvements
-- -----------------------------------------------------------------------------
create table public.pharmacy_receipts (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid         not null references public.organizations (id),
  facility_id          uuid         not null,
  receipt_number       varchar(30)  not null,
  supplier_id          uuid         not null,
  -- Pièces justificatives : facture et/ou bon de livraison (au moins une), commande si elle existe.
  invoice_number       varchar(50),
  delivery_note_number varchar(50),
  order_reference      varchar(50),
  received_on          date         not null,
  notes                varchar(500),
  received_by          uuid         not null references public.profiles (id),
  request_id           uuid,
  -- Annulation d'une réception mal saisie (cancel_pharmacy_receipt), puis nouvelle saisie.
  cancelled_at         timestamptz,
  cancelled_by         uuid         references public.profiles (id),
  cancel_reason        varchar(300),
  created_at           timestamptz  not null default now(),
  created_by           uuid         default auth.uid(),
  constraint pharmacy_receipts_document check (num_nonnulls(invoice_number, delivery_note_number) >= 1),
  constraint pharmacy_receipts_cancel_coherent
    check (num_nonnulls(cancelled_at, cancelled_by, cancel_reason) in (0, 3)),
  constraint pharmacy_receipts_number_unique unique (organization_id, receipt_number),
  constraint pharmacy_receipts_request_unique unique (organization_id, request_id),
  constraint pharmacy_receipts_same_facility unique (id, facility_id),
  constraint pharmacy_receipts_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint pharmacy_receipts_supplier_same_org
    foreign key (supplier_id, organization_id) references public.pharmacy_suppliers (id, organization_id)
);
comment on table public.pharmacy_receipts is
  'Réception d''une livraison à la pharmacie (bon REC), justifiée par une facture ou un bon de livraison ; ses lignes sont les mouvements RECEIPT.';
create index pharmacy_receipts_supplier_idx on public.pharmacy_receipts (supplier_id, received_on desc);

create table public.pharmacy_batches (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid         not null references public.organizations (id),
  facility_id        uuid         not null,
  product_id         uuid         not null,
  batch_number       varchar(50)  not null check (btrim(batch_number) <> ''),
  manufactured_on    date,
  expiry_date        date         not null,
  -- Réception et fournisseur d'origine (la première livraison de ce lot).
  receipt_id         uuid         not null,
  supplier_id        uuid         not null,
  -- Dernier coût d'acquisition unitaire connu (FCFA, au dix-millième : une boîte de 1000 à
  -- 2 500 FCFA = 2,5 FCFA le comprimé), pour la valeur du stock.
  unit_cost          numeric(14,4) check (unit_cost between 0 and 100000000),
  -- Soldes matérialisés : tenus uniquement par le déclencheur des mouvements (dictionnaire §47).
  quantity_received  integer      not null default 0 check (quantity_received >= 0),
  quantity_available integer      not null default 0 check (quantity_available >= 0),
  -- AVAILABLE disponible ; QUARANTINE en quarantaine (contrôle en cours) ; SUSPENDED suspendu ;
  -- RECALLED rappelé (fabricant ou autorité) ; DAMAGED détérioré ou non conforme. Tout statut autre
  -- que AVAILABLE, comme la péremption, bloque les sorties normales.
  status             varchar(20)  not null default 'AVAILABLE'
                       check (status in ('AVAILABLE', 'QUARANTINE', 'SUSPENDED', 'RECALLED', 'DAMAGED')),
  status_reason      varchar(300),
  status_changed_at  timestamptz,
  status_changed_by  uuid         references public.profiles (id),
  -- Motif de la dernière correction du numéro ou des dates (correct_pharmacy_batch, audité).
  correction_reason  varchar(300),
  created_at         timestamptz  not null default now(),
  created_by         uuid         default auth.uid(),
  updated_at         timestamptz  not null default now(),
  updated_by         uuid,
  constraint pharmacy_batches_number_unique unique (facility_id, product_id, batch_number),
  constraint pharmacy_batches_same_scope unique (id, facility_id, product_id),
  constraint pharmacy_batches_dates check (manufactured_on is null or manufactured_on < expiry_date),
  constraint pharmacy_batches_status_reason check (status = 'AVAILABLE' or btrim(coalesce(status_reason, '')) <> ''),
  constraint pharmacy_batches_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint pharmacy_batches_product_same_org
    foreign key (product_id, organization_id) references public.pharmacy_products (id, organization_id),
  constraint pharmacy_batches_receipt
    foreign key (receipt_id, facility_id) references public.pharmacy_receipts (id, facility_id),
  constraint pharmacy_batches_supplier_same_org
    foreign key (supplier_id, organization_id) references public.pharmacy_suppliers (id, organization_id)
);
comment on table public.pharmacy_batches is
  'Lots d''un produit dans le magasin central d''un établissement (numéro du fabricant, dates, fournisseur d''origine, quantités, statut).';
comment on column public.pharmacy_batches.expiry_date is
  'Dernier jour d''utilisation (« EXP 03/2028 » = 31/03/2028) : le lot est périmé à partir du lendemain.';
create index pharmacy_batches_product_idx on public.pharmacy_batches (product_id, facility_id, expiry_date);
create index pharmacy_batches_receipt_idx on public.pharmacy_batches (receipt_id);

create table public.pharmacy_stock_movements (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid          not null references public.organizations (id),
  facility_id        uuid          not null,
  batch_id           uuid          not null,
  product_id         uuid          not null,
  -- RECEIPT réception ; RECEIPT_CANCEL annulation d'une réception mal saisie ; ISSUE_SERVICE sortie
  -- vers un service ; ISSUE_PATIENT consommation liée à un patient ; SERVICE_RETURN retour d'un
  -- service ; TRANSFER_OUT / TRANSFER_IN transfert entre magasins (plus tard) ; LOSS perte ;
  -- DAMAGE casse ou détérioration ; EXPIRY péremption ; RECALL rappel ou retrait ; ADJUSTMENT
  -- ajustement d'inventaire validé.
  movement_type      varchar(20)   not null
                       check (movement_type in ('RECEIPT', 'RECEIPT_CANCEL', 'ISSUE_SERVICE', 'ISSUE_PATIENT',
                                                'SERVICE_RETURN', 'TRANSFER_OUT', 'TRANSFER_IN', 'LOSS', 'DAMAGE',
                                                'EXPIRY', 'RECALL', 'ADJUSTMENT')),
  -- Entrée positive, sortie négative.
  quantity           integer       not null check (quantity <> 0 and quantity between -1000000 and 1000000),
  unit_cost          numeric(14,4) check (unit_cost between 0 and 100000000),
  receipt_id         uuid,
  reason             varchar(300),
  -- Date du constat (perte, casse, péremption, rappel) et justificatif éventuel (procès-verbal,
  -- avis de rappel…).
  occurred_on        date,
  document_reference varchar(100),
  performed_by       uuid          not null references public.profiles (id),
  performed_at       timestamptz   not null default now(),
  request_id         uuid,
  created_at         timestamptz   not null default now(),
  created_by         uuid          default auth.uid(),
  constraint pharmacy_stock_movements_request_unique unique (organization_id, request_id),
  constraint pharmacy_stock_movements_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint pharmacy_stock_movements_batch
    foreign key (batch_id, facility_id, product_id) references public.pharmacy_batches (id, facility_id, product_id),
  constraint pharmacy_stock_movements_receipt
    foreign key (receipt_id, facility_id) references public.pharmacy_receipts (id, facility_id),
  constraint pharmacy_stock_movements_sign check (
    case when movement_type in ('RECEIPT', 'SERVICE_RETURN', 'TRANSFER_IN') then quantity > 0
         when movement_type = 'ADJUSTMENT' then true
         else quantity < 0 end),
  constraint pharmacy_stock_movements_receipt_link
    check ((movement_type in ('RECEIPT', 'RECEIPT_CANCEL')) = (receipt_id is not null)),
  constraint pharmacy_stock_movements_reason
    check (movement_type not in ('LOSS', 'DAMAGE', 'RECALL', 'ADJUSTMENT', 'RECEIPT_CANCEL')
           or btrim(coalesce(reason, '')) <> '')
);
comment on table public.pharmacy_stock_movements is
  'Mouvements de stock de la pharmacie (entrée positive, sortie négative) ; jamais modifiés ni effacés.';
create index pharmacy_stock_movements_batch_idx on public.pharmacy_stock_movements (batch_id, performed_at);
create index pharmacy_stock_movements_facility_idx on public.pharmacy_stock_movements (facility_id, performed_at desc);
create index pharmacy_stock_movements_receipt_idx on public.pharmacy_stock_movements (receipt_id);

-- -----------------------------------------------------------------------------
-- Déclencheurs : created_by, updated_at, numéro REC, audit (module « pharmacy »)
-- -----------------------------------------------------------------------------
create trigger assign_number before insert on public.pharmacy_receipts
  for each row execute function app.assign_document_number('PHARMACY_RECEIPT', 'receipt_number');

do $$
declare
  t text;
begin
  foreach t in array array['pharmacy_responsibles', 'pharmacy_suppliers', 'pharmacy_products', 'pharmacy_batches'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
    execute format('create trigger set_updated_at before update on public.%I
                      for each row execute function app.set_updated_at()', t);
  end loop;
  execute 'create trigger set_updated_at before update on public.pharmacy_settings
             for each row execute function app.set_updated_at()';
  foreach t in array array['pharmacy_receipts', 'pharmacy_stock_movements'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
  end loop;
  foreach t in array array['pharmacy_settings', 'pharmacy_responsibles', 'pharmacy_suppliers', 'pharmacy_products',
                           'pharmacy_receipts', 'pharmacy_batches', 'pharmacy_stock_movements'] loop
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(''pharmacy'')', t);
  end loop;
end;
$$;

-- Mouvement → soldes du lot. Le lot est verrouillé ; un solde qui deviendrait négatif est refusé.
create or replace function app.apply_pharmacy_movement()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_batch    public.pharmacy_batches;
  v_unit     text;
  v_total    bigint;
  v_received bigint;
begin
  select b.* into v_batch from public.pharmacy_batches b where b.id = new.batch_id for update;
  -- Soldes = sommes des mouvements (justes aussi quand une instruction insère plusieurs
  -- mouvements du même lot : les déclencheurs AFTER voient alors déjà toutes les lignes).
  select coalesce(sum(m.quantity), 0),
         coalesce(sum(m.quantity) filter (where m.movement_type in ('RECEIPT', 'RECEIPT_CANCEL')), 0)
    into v_total, v_received
  from public.pharmacy_stock_movements m where m.batch_id = new.batch_id;
  select p.dispensing_unit into v_unit from public.pharmacy_products p where p.id = new.product_id;
  -- Sortie normale (service, patient, transfert) : jamais d'un lot bloqué ou périmé, ni d'un
  -- produit suspendu ou retiré. Les sorties pour perte, casse, péremption ou rappel restent
  -- possibles (c'est leur raison d'être).
  if new.movement_type in ('ISSUE_SERVICE', 'ISSUE_PATIENT', 'TRANSFER_OUT') then
    if v_batch.status <> 'AVAILABLE' or v_batch.expiry_date < app.org_today(v_batch.organization_id) then
      raise exception 'Le lot % est bloqué ou périmé : il ne sort pas pour les soins.', v_batch.batch_number
        using errcode = '22023';
    end if;
    if exists (select 1 from public.pharmacy_products p where p.id = new.product_id and p.status <> 'ACTIVE') then
      raise exception 'Ce produit est suspendu ou retiré : il ne sort pas pour les soins.' using errcode = '22023';
    end if;
  end if;
  if v_total < 0 then
    raise exception 'Stock insuffisant dans le lot % : il en reste % (unité : %).', v_batch.batch_number,
      v_batch.quantity_available, v_unit using errcode = '22023';
  end if;
  update public.pharmacy_batches
     set quantity_available = v_total,
         quantity_received = v_received,
         unit_cost = case when new.movement_type = 'RECEIPT' and new.unit_cost is not null then new.unit_cost
                          else unit_cost end
   where id = new.batch_id;
  return null;
end;
$$;
revoke all on function app.apply_pharmacy_movement() from public;
create trigger apply_movement after insert on public.pharmacy_stock_movements
  for each row execute function app.apply_pharmacy_movement();

-- Verrou en base, quel que soit le chemin :
--   * rien ne s'efface (un produit se suspend ou se retire, un fournisseur se suspend) ;
--   * un mouvement ne se modifie pas (une erreur se corrige par une opération inverse) ; une
--     réception ne change que pour être annulée (une seule fois) ; une désignation de pharmacien
--     responsable ne change que pour être close (une seule fois) ;
--   * un lot naît vide et disponible ou en quarantaine ; son produit, sa réception et son
--     fournisseur d'origine ne changent pas ; son numéro et ses dates ne changent que par
--     correct_pharmacy_batch (la date de fabrication peut être complétée à une réception) ; son
--     statut que par set_pharmacy_batch_status ; ses quantités sont TOUJOURS les sommes de ses
--     mouvements et son coût d'achat celui d'une de ses réceptions.
create or replace function app.guard_pharmacy()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'Les données de la pharmacie ne s''effacent pas en masse.' using errcode = '22023';
  end if;
  if tg_op = 'DELETE' then
    raise exception 'Les données de la pharmacie ne s''effacent pas (suspendez ou retirez, ou faites un mouvement).'
      using errcode = '22023';
  end if;
  if tg_table_name = 'pharmacy_stock_movements' then
    raise exception 'Un mouvement de stock ne se modifie pas : corrigez-le par une opération inverse.' using errcode = '22023';
  end if;
  if tg_table_name = 'pharmacy_receipts' then
    if old.cancelled_at is not null
       or (to_jsonb(new) - array['cancelled_at', 'cancelled_by', 'cancel_reason'])
          <> (to_jsonb(old) - array['cancelled_at', 'cancelled_by', 'cancel_reason']) then
      raise exception 'Une réception enregistrée ne se modifie pas : annulez-la puis saisissez-la de nouveau.'
        using errcode = '22023';
    end if;
    return new;
  end if;
  if tg_table_name = 'pharmacy_responsibles' then
    if old.ends_on is not null
       or (to_jsonb(new) - array['ends_on', 'end_reason', 'updated_at', 'updated_by'])
          <> (to_jsonb(old) - array['ends_on', 'end_reason', 'updated_at', 'updated_by']) then
      raise exception 'Une désignation de pharmacien responsable ne se modifie pas : clôturez-la et désignez de nouveau.'
        using errcode = '22023';
    end if;
    return new;
  end if;
  -- pharmacy_batches
  if tg_op = 'INSERT' then
    if new.quantity_available <> 0 or new.quantity_received <> 0 then
      raise exception 'Un lot n''entre en stock que par une réception.' using errcode = '22023';
    end if;
    if new.status not in ('AVAILABLE', 'QUARANTINE') then
      raise exception 'Un nouveau lot est disponible ou en quarantaine.' using errcode = '22023';
    end if;
    return new;
  end if;
  -- Lot vidé par l'annulation de toutes ses réceptions : la nouvelle réception le reprend à zéro
  -- (péremption, fabrication, réception et fournisseur d'origine, statut).
  if current_setting('sigap.pharmacy_batch_reset', true) is not distinct from old.id::text
     and old.quantity_received = 0 and old.quantity_available = 0
     and new.product_id = old.product_id and new.facility_id = old.facility_id
     and new.batch_number = old.batch_number and new.quantity_available = 0 and new.quantity_received = 0 then
    return new;
  end if;
  if new.product_id <> old.product_id or new.facility_id <> old.facility_id or new.organization_id <> old.organization_id
     or new.receipt_id <> old.receipt_id or new.supplier_id <> old.supplier_id then
    raise exception 'Le produit, la réception et le fournisseur d''origine d''un lot ne changent pas.' using errcode = '22023';
  end if;
  if (new.batch_number <> old.batch_number or new.expiry_date <> old.expiry_date
      or new.correction_reason is distinct from old.correction_reason
      or (new.manufactured_on is distinct from old.manufactured_on and old.manufactured_on is not null))
     and current_setting('sigap.pharmacy_batch_correction', true) is distinct from old.id::text then
    raise exception 'Le numéro et les dates d''un lot se corrigent par « Corriger le lot », avec un motif.'
      using errcode = '22023';
  end if;
  if (new.status <> old.status or new.status_reason is distinct from old.status_reason
      or new.status_changed_at is distinct from old.status_changed_at
      or new.status_changed_by is distinct from old.status_changed_by)
     and current_setting('sigap.pharmacy_batch_status', true) is distinct from old.id::text then
    raise exception 'Le statut d''un lot change par « Bloquer / débloquer le lot », avec un motif.' using errcode = '22023';
  end if;
  if (new.quantity_available <> old.quantity_available
      and new.quantity_available <> (select coalesce(sum(m.quantity), 0) from public.pharmacy_stock_movements m
                                     where m.batch_id = old.id))
     or (new.quantity_received <> old.quantity_received
         and new.quantity_received <> (select coalesce(sum(m.quantity), 0) from public.pharmacy_stock_movements m
                                       where m.batch_id = old.id and m.movement_type in ('RECEIPT', 'RECEIPT_CANCEL'))) then
    raise exception 'La quantité d''un lot ne change que par un mouvement de stock.' using errcode = '22023';
  end if;
  if new.unit_cost is distinct from old.unit_cost
     and new.unit_cost is not null
     and not exists (select 1 from public.pharmacy_stock_movements m
                     join public.pharmacy_receipts r on r.id = m.receipt_id
                     where m.batch_id = old.id and m.movement_type = 'RECEIPT' and m.unit_cost = new.unit_cost
                       and r.cancelled_at is null) then
    raise exception 'Le coût d''achat d''un lot vient de ses réceptions.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.guard_pharmacy() from public;

create trigger guard_pharmacy before insert or update on public.pharmacy_batches
  for each row execute function app.guard_pharmacy();
do $$
declare
  t text;
begin
  foreach t in array array['pharmacy_settings', 'pharmacy_responsibles', 'pharmacy_suppliers', 'pharmacy_products',
                           'pharmacy_receipts', 'pharmacy_batches', 'pharmacy_stock_movements'] loop
    execute format('create trigger guard_delete before delete on public.%I
                      for each row execute function app.guard_pharmacy()', t);
    execute format('create trigger guard_truncate before truncate on public.%I
                      for each statement execute function app.guard_pharmacy()', t);
  end loop;
  foreach t in array array['pharmacy_responsibles', 'pharmacy_receipts', 'pharmacy_stock_movements'] loop
    execute format('create trigger guard_update before update on public.%I
                      for each row execute function app.guard_pharmacy()', t);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Lecture : produits et paramètres pour toute l'organisation (les soignants verront les
-- produits dans leurs demandes) ; fournisseurs avec pharmacy.view (un établissement suffit) ;
-- stock, réceptions, mouvements et pharmacien responsable avec pharmacy.view sur
-- l'établissement (le responsable aussi pour qui gère les comptes). Écriture par les fonctions.
-- -----------------------------------------------------------------------------
alter table public.pharmacy_settings enable row level security;
alter table public.pharmacy_responsibles enable row level security;
alter table public.pharmacy_suppliers enable row level security;
alter table public.pharmacy_products enable row level security;
alter table public.pharmacy_receipts enable row level security;
alter table public.pharmacy_batches enable row level security;
alter table public.pharmacy_stock_movements enable row level security;

create policy pharmacy_settings_select on public.pharmacy_settings
  for select to authenticated
  using (organization_id = (select app.current_organization_id()));
create policy pharmacy_responsibles_select on public.pharmacy_responsibles
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and (app.has_permission('pharmacy.view', facility_id) or app.has_permission('admin.manage_users', facility_id)));
create policy pharmacy_suppliers_select on public.pharmacy_suppliers
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and (select app.has_permission('pharmacy.view')));
create policy pharmacy_products_select on public.pharmacy_products
  for select to authenticated
  using (organization_id = (select app.current_organization_id()));
create policy pharmacy_receipts_select on public.pharmacy_receipts
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('pharmacy.view', facility_id));
create policy pharmacy_batches_select on public.pharmacy_batches
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('pharmacy.view', facility_id));
create policy pharmacy_stock_movements_select on public.pharmacy_stock_movements
  for select to authenticated
  using (organization_id = (select app.current_organization_id()) and app.has_permission('pharmacy.view', facility_id));

revoke all on public.pharmacy_settings, public.pharmacy_responsibles, public.pharmacy_suppliers,
  public.pharmacy_products, public.pharmacy_receipts, public.pharmacy_batches, public.pharmacy_stock_movements from anon;
revoke insert, update, delete, truncate, references, trigger on public.pharmacy_settings, public.pharmacy_responsibles,
  public.pharmacy_suppliers, public.pharmacy_products, public.pharmacy_receipts, public.pharmacy_batches,
  public.pharmacy_stock_movements from authenticated;
grant select on public.pharmacy_settings, public.pharmacy_responsibles, public.pharmacy_suppliers,
  public.pharmacy_products, public.pharmacy_receipts, public.pharmacy_batches, public.pharmacy_stock_movements
  to authenticated;

-- Journal d'audit : la pharmacie n'y est visible qu'avec pharmacy.view (sinon identique à 20261216000300).
drop policy audit_logs_select on public.audit_logs;
create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (organization_id = (select app.current_organization_id())
         and app.has_scoped_permission('audit.view', facility_id)
         and (module not in ('patient', 'queue') or (select app.has_permission('patient.view')))
         and (module <> 'vitals' or app.has_scoped_permission('vitals.view', facility_id))
         and (module <> 'billing' or app.has_scoped_permission('billing.view', facility_id))
         and (table_name <> 'payments' or app.has_scoped_permission('payment.view', facility_id))
         and (module <> 'consultation' or app.has_scoped_permission('consultation.view', facility_id))
         and (module <> 'surgery' or app.has_scoped_permission('surgery.view', facility_id))
         and (table_name not in ('anesthesia_assessments', 'anesthesia_records')
              or app.has_scoped_permission('anesthesia.view', facility_id))
         and (module <> 'maternity' or app.has_scoped_permission('maternity.view', facility_id))
         and (module <> 'lab' or app.has_scoped_permission('lab.view', facility_id))
         -- Résultats et commentaires (y compris non validés) : seulement le laboratoire.
         and (table_name not in ('lab_results', 'lab_result_notes')
              or app.has_scoped_permission('lab.enter_result', facility_id))
         and (module <> 'pharmacy' or app.has_scoped_permission('pharmacy.view', facility_id)));

-- -----------------------------------------------------------------------------
-- Aides internes
-- -----------------------------------------------------------------------------

-- Délai d'alerte de péremption (jours) de l'organisation : paramètre, 90 jours par défaut.
create or replace function app.pharmacy_expiry_alert_days(p_organization_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select coalesce((select s.expiry_alert_days from public.pharmacy_settings s
                   where s.organization_id = p_organization_id), 90)
$$;
revoke all on function app.pharmacy_expiry_alert_days(uuid) from public;

create or replace function app.check_pharmacy_catalog_right()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_org uuid := app.current_organization_id();
begin
  if v_org is null or not exists (select 1 from app.current_facility_ids() f
                                  where app.has_permission('pharmacy.manage_catalog', f)) then
    raise exception 'Vous n''avez pas le droit de gérer le référentiel de la pharmacie.' using errcode = '42501';
  end if;
  return v_org;
end;
$$;
revoke all on function app.check_pharmacy_catalog_right() from public;

-- Lot verrouillé (FOR UPDATE), après contrôle de l'établissement et de la permission.
create or replace function app.lock_pharmacy_batch(p_batch_id uuid, p_permission text, p_denied text)
returns public.pharmacy_batches
language plpgsql
set search_path = ''
as $$
declare
  v_row public.pharmacy_batches;
begin
  select b.* into v_row from public.pharmacy_batches b
  where b.id = p_batch_id and b.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids()) then
    raise exception 'Ce lot est introuvable.' using errcode = 'P0002';
  end if;
  if auth.uid() is null or not app.has_permission(p_permission, v_row.facility_id) then
    if not app.has_permission('pharmacy.view', v_row.facility_id) then
      raise exception 'Ce lot est introuvable.' using errcode = 'P0002';
    end if;
    raise exception '%', p_denied using errcode = '42501';
  end if;
  select b.* into v_row from public.pharmacy_batches b where b.id = p_batch_id for update;
  return v_row;
end;
$$;
revoke all on function app.lock_pharmacy_batch(uuid, text, text) from public;

-- Date saisie : AAAA-MM-JJ, JJ/MM/AAAA, ou au mois près (AAAA-MM, MM/AAAA) = dernier jour du
-- mois (« EXP 03/2028 » = utilisable jusqu'au 31/03/2028). Null si illisible.
create or replace function app.parse_expiry_date(p_text text)
returns date
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := btrim(coalesce(p_text, ''));
begin
  if v ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    return make_date(substr(v, 1, 4)::int, substr(v, 6, 2)::int, substr(v, 9, 2)::int);
  elsif v ~ '^[0-9]{2}/[0-9]{2}/[0-9]{4}$' then
    return make_date(substr(v, 7, 4)::int, substr(v, 4, 2)::int, substr(v, 1, 2)::int);
  elsif v ~ '^[0-9]{4}-[0-9]{2}$' then
    return (make_date(substr(v, 1, 4)::int, substr(v, 6, 2)::int, 1) + interval '1 month' - interval '1 day')::date;
  elsif v ~ '^[0-9]{2}/[0-9]{4}$' then
    return (make_date(substr(v, 4, 4)::int, substr(v, 1, 2)::int, 1) + interval '1 month' - interval '1 day')::date;
  end if;
  return null;
exception when datetime_field_overflow or invalid_datetime_format then
  return null;
end;
$$;
revoke all on function app.parse_expiry_date(text) from public;
grant execute on function app.parse_expiry_date(text) to authenticated, service_role;

-- Date de fabrication saisie : jour précis, ou mois (= PREMIER jour du mois : « MFG 03/2026 »).
create or replace function app.parse_manufacturing_date(p_text text)
returns date
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := btrim(coalesce(p_text, ''));
begin
  if v ~ '^[0-9]{4}-[0-9]{2}$' then
    return make_date(substr(v, 1, 4)::int, substr(v, 6, 2)::int, 1);
  elsif v ~ '^[0-9]{2}/[0-9]{4}$' then
    return make_date(substr(v, 4, 4)::int, substr(v, 1, 2)::int, 1);
  end if;
  return app.parse_expiry_date(v);
exception when datetime_field_overflow or invalid_datetime_format then
  return null;
end;
$$;
revoke all on function app.parse_manufacturing_date(text) from public;
grant execute on function app.parse_manufacturing_date(text) to authenticated, service_role;

-- Entier positif lu dans une ligne JSON (nombre entier ou texte de chiffres), sinon null.
create or replace function app.jsonb_int(p_value jsonb)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select case when jsonb_typeof(p_value) = 'number' and p_value::text ~ '^[0-9]{1,12}$' then p_value::text::bigint
              when jsonb_typeof(p_value) = 'string' and (p_value #>> '{}') ~ '^\s*[0-9]{1,12}\s*$'
                then btrim(p_value #>> '{}')::bigint end
$$;
revoke all on function app.jsonb_int(jsonb) from public;

-- =============================================================================
-- Paramètres
-- =============================================================================
create or replace function public.set_pharmacy_settings(p_expiry_alert_days integer)
returns public.pharmacy_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.check_pharmacy_catalog_right();
  v_row public.pharmacy_settings;
begin
  if p_expiry_alert_days is null or p_expiry_alert_days not between 1 and 730 then
    raise exception 'Délai d''alerte de péremption : entre 1 et 730 jours.' using errcode = '22023';
  end if;
  insert into public.pharmacy_settings (organization_id, expiry_alert_days, updated_by)
  values (v_org, p_expiry_alert_days, auth.uid())
  on conflict (organization_id) do update
    set expiry_alert_days = excluded.expiry_alert_days, updated_by = excluded.updated_by
  returning * into v_row;
  return v_row;
end;
$$;
comment on function public.set_pharmacy_settings is 'Règle le délai d''alerte de péremption (pharmacy.manage_catalog).';

-- =============================================================================
-- Pharmacien responsable
-- =============================================================================

-- designate_pharmacy_responsible : désigne le pharmacien responsable d'un établissement à partir
-- d'une date. La désignation en cours, s'il y en a une, se termine la veille. Le pharmacien doit
-- avoir un compte actif avec le rôle PHARMACIEN sur cet établissement. Réservé à qui gère les
-- comptes de cet établissement (sur décision de la direction).
create or replace function public.designate_pharmacy_responsible(
  p_facility_id    uuid,
  p_pharmacist_id  uuid,
  p_starts_on      date,
  p_license_number text,
  p_qualification  text default null,
  p_notes          text default null
)
returns public.pharmacy_responsibles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org     uuid := app.current_organization_id();
  v_today   date;
  v_license text := app.optional_text(p_license_number, 50, 'Numéro d''inscription à l''Ordre');
  v_current public.pharmacy_responsibles;
  v_row     public.pharmacy_responsibles;
begin
  if v_org is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('admin.manage_users', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de désigner le pharmacien responsable de cet établissement.'
      using errcode = '42501';
  end if;
  v_today := app.org_today(v_org);
  if p_starts_on is null or p_starts_on < v_today - 30 or p_starts_on > v_today + 90 then
    raise exception 'Date de prise de fonction : entre il y a 30 jours et dans 90 jours.' using errcode = '22023';
  end if;
  if v_license is null then
    raise exception 'Indiquez le numéro d''inscription à l''Ordre des pharmaciens (ou le justificatif d''habilitation).'
      using errcode = '22023';
  end if;
  if p_pharmacist_id = auth.uid() then
    raise exception 'Vous ne pouvez pas vous désigner vous-même.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles pr
                 join public.user_roles ur on ur.user_id = pr.id
                 join public.roles r on r.id = ur.role_id
                 where pr.id = p_pharmacist_id and pr.organization_id = v_org and pr.status = 'ACTIVE'
                   and r.code = 'PHARMACIEN' and r.is_active and ur.status = 'ACTIVE'
                   and (ur.facility_id is null or ur.facility_id = p_facility_id)
                   and ur.valid_from <= now() and (ur.valid_to is null or ur.valid_to > greatest(now(), p_starts_on))) then
    raise exception 'Cette personne n''a pas de compte actif de pharmacien dans cet établissement.' using errcode = '22023';
  end if;

  -- Une désignation à la fois par établissement : on travaille sous verrou de l'établissement.
  perform pg_advisory_xact_lock(hashtextextended('pharmacy_responsible:' || p_facility_id::text, 0));
  select r.* into v_current from public.pharmacy_responsibles r
  where r.facility_id = p_facility_id and r.ends_on is null
  for update;
  if v_current.id is not null then
    if p_starts_on <= v_current.starts_on then
      raise exception 'La désignation en cours commence le % : la nouvelle doit commencer après.',
        to_char(v_current.starts_on, 'DD/MM/YYYY') using errcode = '22023';
    end if;
    update public.pharmacy_responsibles
       set ends_on = p_starts_on - 1, end_reason = 'Remplacé par une nouvelle désignation'
     where id = v_current.id;
  end if;
  if exists (select 1 from public.pharmacy_responsibles r
             where r.facility_id = p_facility_id and r.ends_on >= p_starts_on) then
    raise exception 'Une désignation précédente couvre déjà cette date.' using errcode = '22023';
  end if;

  insert into public.pharmacy_responsibles (organization_id, facility_id, pharmacist_id, license_number, qualification,
                                            starts_on, notes, designated_by)
  values (v_org, p_facility_id, p_pharmacist_id, v_license, app.optional_text(p_qualification, 150, 'Qualification'),
          p_starts_on, app.optional_text(p_notes, 500, 'Remarques'), auth.uid())
  returning * into v_row;
  perform app.emit_event('pharmacy.responsible_designated', 'pharmacy_responsible', v_row.id, v_row.facility_id,
                         '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.designate_pharmacy_responsible is
  'Désigne le pharmacien responsable d''un établissement à partir d''une date (admin.manage_users).';

-- end_pharmacy_responsibility : clôt la désignation en cours (départ sans remplaçant connu).
create or replace function public.end_pharmacy_responsibility(p_id uuid, p_ends_on date, p_reason text)
returns public.pharmacy_responsibles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.pharmacy_responsibles;
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  select r.* into v_row from public.pharmacy_responsibles r
  where r.id = p_id and r.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('admin.manage_users', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de clore cette désignation.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('pharmacy_responsible:' || v_row.facility_id::text, 0));
  select r.* into v_row from public.pharmacy_responsibles r where r.id = p_id for update;
  if v_row.ends_on is not null then
    raise exception 'Cette désignation est déjà close.' using errcode = '22023';
  end if;
  if p_ends_on is null or p_ends_on < v_row.starts_on or p_ends_on > app.org_today(v_row.organization_id) + 90 then
    raise exception 'Date de fin : pas avant la prise de fonction (%), ni à plus de 90 jours.',
      to_char(v_row.starts_on, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez le motif de la fin de responsabilité.' using errcode = '22023';
  end if;
  update public.pharmacy_responsibles set ends_on = p_ends_on, end_reason = v_reason where id = p_id
  returning * into v_row;
  perform app.emit_event('pharmacy.responsibility_ended', 'pharmacy_responsible', v_row.id, v_row.facility_id,
                         '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.end_pharmacy_responsibility is
  'Clôt la désignation du pharmacien responsable, avec un motif (admin.manage_users).';

-- =============================================================================
-- Fournisseurs
-- =============================================================================

-- save_pharmacy_supplier : crée (p_id vide) ou modifie un fournisseur. « Agréé » exige un
-- justificatif d'habilitation ; « suspendu » un motif.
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
  raise exception 'Un fournisseur porte déjà ce nom.' using errcode = '23505';
end;
$$;
comment on function public.save_pharmacy_supplier is 'Crée ou modifie un fournisseur de la pharmacie (pharmacy.manage_catalog).';

-- =============================================================================
-- Produits
-- =============================================================================

-- save_pharmacy_product : crée (p_id vide) ou modifie un produit. Dès qu'un produit a du stock
-- (un lot), sa nature (catégorie, forme, dosage, unité, médicament relié) ne change plus : on
-- crée un autre produit (sinon le stock changerait de produit sans bruit). Suspendre ou retirer
-- un produit exige un motif ; son stock reste en place, bloqué pour les sorties normales.
create or replace function public.save_pharmacy_product(
  p_id                      uuid,
  p_code                    text,
  p_name                    text,
  p_category                text,
  p_dispensing_unit         text,
  p_form                    text    default null,
  p_strength                text    default null,
  p_inn                     text    default null,
  p_brand_name              text    default null,
  p_medication_id           uuid    default null,
  p_requires_prescription   boolean default null,
  p_storage_conditions      text    default null,
  p_purchase_unit           text    default null,
  p_units_per_purchase_unit integer default 1,
  p_minimum_stock           integer default 0,
  p_maximum_stock           integer default null,
  p_status                  text    default 'ACTIVE',
  p_status_reason           text    default null,
  p_expected_updated_at     timestamptz default null
)
returns public.pharmacy_products
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org      uuid := app.check_pharmacy_catalog_right();
  v_row      public.pharmacy_products;
  v_code     text := upper(app.clean_text(p_code));
  v_name     text := app.clean_text(p_name);
  v_unit     text := app.clean_text(p_dispensing_unit);
  v_form     text := app.optional_text(p_form, 50, 'Forme');
  v_strength text := app.optional_text(p_strength, 50, 'Dosage');
  v_inn      text := app.optional_text(p_inn, 150, 'DCI');
  v_brand    text := app.optional_text(p_brand_name, 100, 'Nom commercial');
  v_storage  text := app.optional_text(p_storage_conditions, 200, 'Conditions de conservation');
  v_purchase text := app.optional_text(p_purchase_unit, 30, 'Conditionnement d''achat');
  v_reason   text := app.optional_text(p_status_reason, 300, 'Motif');
  v_status   text := coalesce(p_status, 'ACTIVE');
  v_rx       boolean;
begin
  if v_code is null or v_code !~ '^[A-Z][A-Z0-9_-]*$' or length(v_code) > 30 then
    raise exception 'Code : commence par une lettre ; lettres majuscules, chiffres, tiret ou tiret bas (30 caractères au plus).'
      using errcode = '22023';
  end if;
  if v_name is null or length(v_name) > 150 then
    raise exception 'Désignation : obligatoire, 150 caractères au plus.' using errcode = '22023';
  end if;
  if p_category is null
     or p_category not in ('MEDICATION', 'MEDICAL_DEVICE', 'CONSUMABLE', 'REAGENT', 'LAB_PRODUCT', 'OTHER') then
    raise exception 'Catégorie : médicament, dispositif médical, consommable médical, réactif, produit de laboratoire ou autre.'
      using errcode = '22023';
  end if;
  if v_unit is null or length(v_unit) > 30 then
    raise exception 'Unité de délivrance : obligatoire (comprimé, ampoule, flacon…), 30 caractères au plus.'
      using errcode = '22023';
  end if;
  if p_units_per_purchase_unit is null or p_units_per_purchase_unit not between 1 and 100000 then
    raise exception 'Nombre d''unités par conditionnement d''achat : entre 1 et 100 000.' using errcode = '22023';
  end if;
  if p_units_per_purchase_unit > 1 and v_purchase is null then
    raise exception 'Précisez le conditionnement d''achat (boîte, carton…).' using errcode = '22023';
  end if;
  if p_minimum_stock is null or p_minimum_stock not between 0 and 1000000 then
    raise exception 'Stock minimum : entre 0 et 1 000 000.' using errcode = '22023';
  end if;
  if p_maximum_stock is not null and (p_maximum_stock not between 1 and 1000000 or p_maximum_stock < p_minimum_stock) then
    raise exception 'Stock maximum : au moins égal au stock minimum (1 000 000 au plus).' using errcode = '22023';
  end if;
  if v_status not in ('ACTIVE', 'SUSPENDED', 'WITHDRAWN') then
    raise exception 'Statut : actif, suspendu ou retiré.' using errcode = '22023';
  end if;
  if v_status <> 'ACTIVE' and v_reason is null then
    raise exception 'Indiquez pourquoi ce produit est suspendu ou retiré.' using errcode = '22023';
  end if;
  if v_status = 'ACTIVE' then
    v_reason := null;
  end if;
  if p_medication_id is not null and p_category <> 'MEDICATION' then
    raise exception 'Seul un médicament se relie au référentiel des médicaments.' using errcode = '22023';
  end if;
  if p_medication_id is not null then
    select m.requires_prescription into v_rx from public.medications m
    where m.id = p_medication_id and m.organization_id = v_org;
    if not found then
      raise exception 'Ce médicament du référentiel est introuvable.' using errcode = '22023';
    end if;
  end if;

  if p_id is null then
    insert into public.pharmacy_products (organization_id, code, name, category, inn, brand_name, form, strength,
                                          dispensing_unit, purchase_unit, units_per_purchase_unit, medication_id,
                                          requires_prescription, storage_conditions, minimum_stock, maximum_stock,
                                          status, status_reason)
    values (v_org, v_code, v_name, p_category, v_inn, v_brand, v_form, v_strength, v_unit, v_purchase,
            p_units_per_purchase_unit, p_medication_id, coalesce(p_requires_prescription, v_rx, false), v_storage,
            p_minimum_stock, p_maximum_stock, v_status, v_reason)
    returning * into v_row;
  else
    select p.* into v_row from public.pharmacy_products p where p.id = p_id and p.organization_id = v_org for update;
    if not found then
      raise exception 'Ce produit est introuvable.' using errcode = 'P0002';
    end if;
    if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
      raise exception 'Ce produit a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
    end if;
    if exists (select 1 from public.pharmacy_batches b where b.product_id = p_id)
       and (p_category <> v_row.category or v_unit <> v_row.dispensing_unit
            or v_form is distinct from v_row.form or v_strength is distinct from v_row.strength
            or p_medication_id is distinct from v_row.medication_id) then
      raise exception 'Ce produit a déjà du stock : sa catégorie, sa forme, son dosage, son unité (%) et son médicament ne changent plus (créez un autre produit).',
        v_row.dispensing_unit using errcode = '22023';
    end if;
    update public.pharmacy_products
       set code = v_code, name = v_name, category = p_category, inn = v_inn, brand_name = v_brand, form = v_form,
           strength = v_strength, dispensing_unit = v_unit, purchase_unit = v_purchase,
           units_per_purchase_unit = p_units_per_purchase_unit, medication_id = p_medication_id,
           requires_prescription = coalesce(p_requires_prescription,
                                            case when p_medication_id is distinct from v_row.medication_id then v_rx end,
                                            v_row.requires_prescription),
           storage_conditions = v_storage, minimum_stock = p_minimum_stock, maximum_stock = p_maximum_stock,
           status = v_status, status_reason = v_reason
     where id = p_id
    returning * into v_row;
  end if;
  return v_row;
exception
  when unique_violation then
    raise exception 'Ce code de produit est déjà utilisé.' using errcode = '23505';
end;
$$;
comment on function public.save_pharmacy_product is 'Crée ou modifie un produit de la pharmacie (pharmacy.manage_catalog).';

-- =============================================================================
-- Réception d'une livraison, et son annulation
-- =============================================================================

-- record_pharmacy_receipt : enregistre une livraison d'un fournisseur agréé, justifiée par une
-- facture et/ou un bon de livraison. Chaque ligne :
--   {"product_id", "batch_number", "expiry_date", "manufactured_on" (facultatif),
--    "quantity" (en unités de délivrance) OU "packs" (en conditionnements d'achat),
--    "unit_cost" (par unité) OU "pack_cost" (par conditionnement, ramené à l'unité et arrondi au
--    franc), facultatifs, "quarantine" (true : le nouveau lot attend un contrôle avant usage)}.
-- Une clé présente mais nulle compte comme absente. Un lot déjà connu (même produit, même
-- numéro) est complété, à condition que la péremption soit la même et qu'il ne soit ni rappelé
-- ni détérioré. Un lot déjà périmé n'entre pas en stock. Les lignes sont traitées dans un ordre
-- fixe (produit, lot) pour que deux réceptions simultanées ne se bloquent pas l'une l'autre.
create or replace function public.record_pharmacy_receipt(
  p_facility_id          uuid,
  p_supplier_id          uuid,
  p_lines                jsonb,
  p_invoice_number       text default null,
  p_delivery_note_number text default null,
  p_order_reference      text default null,
  p_received_on          date default null,
  p_notes                text default null,
  p_request_id           uuid default null
)
returns public.pharmacy_receipts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org      uuid := app.current_organization_id();
  v_today    date;
  v_received date;
  v_row      public.pharmacy_receipts;
  v_supplier public.pharmacy_suppliers;
  v_rec      record;
  v_line     jsonb;
  v_label    text;
  v_product  public.pharmacy_products;
  v_batch    public.pharmacy_batches;
  v_product_id uuid;
  v_number   text;
  v_expiry   date;
  v_mfg      date;
  v_quarantine boolean;
  v_qty      bigint;
  v_cost     numeric;
  v_invoice  text := app.optional_text(p_invoice_number, 50, 'Numéro de facture');
  v_delivery text := app.optional_text(p_delivery_note_number, 50, 'Numéro du bon de livraison');
  v_seen     text[] := array[]::text[];
begin
  if v_org is null or auth.uid() is null or p_facility_id is null
     or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('pharmacy.receive', p_facility_id) then
    raise exception 'Vous n''avez pas le droit d''enregistrer une réception dans cet établissement.' using errcode = '42501';
  end if;

  -- Même réception déjà enregistrée (double clic, réseau coupé, deux envois simultanés) : même
  -- résultat, rien de plus, et aucun numéro REC consommé. Le verrou fait attendre le second envoi.
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('pharmacy_receipt:' || p_request_id::text, 0));
    select r.* into v_row from public.pharmacy_receipts r where r.organization_id = v_org and r.request_id = p_request_id;
    if v_row.id is not null then
      if v_row.received_by <> auth.uid() or v_row.facility_id <> p_facility_id then
        raise exception 'Cette opération a déjà été enregistrée par quelqu''un d''autre.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;

  v_today := app.org_today(v_org);
  v_received := coalesce(p_received_on, v_today);
  if v_received > v_today or v_received < v_today - 90 then
    raise exception 'Date de réception : aujourd''hui ou dans les 90 derniers jours.' using errcode = '22023';
  end if;
  if v_invoice is null and v_delivery is null then
    raise exception 'Indiquez la pièce qui justifie la réception : numéro de facture ou de bon de livraison.'
      using errcode = '22023';
  end if;
  -- Fournisseur verrouillé en partage : une suspension attend la fin de la réception.
  select s.* into v_supplier from public.pharmacy_suppliers s
  where s.id = p_supplier_id and s.organization_id = v_org for share;
  if v_supplier.id is null then
    raise exception 'Choisissez le fournisseur dans la liste des fournisseurs.' using errcode = '22023';
  end if;
  if v_supplier.status <> 'APPROVED' then
    raise exception 'Le fournisseur % n''est pas agréé (%) : la pharmacie ne peut pas recevoir sa livraison.',
      v_supplier.name, case v_supplier.status when 'PENDING' then 'justificatif en attente' else 'suspendu' end
      using errcode = '22023';
  end if;
  if v_supplier.authorization_expires_on < v_today then
    raise exception 'Le justificatif d''habilitation du fournisseur % a expiré le % : mettez-le à jour avant de recevoir sa livraison.',
      v_supplier.name, to_char(v_supplier.authorization_expires_on, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'Réception invalide : la liste des produits reçus est illisible.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) = 0 then
    raise exception 'Ajoutez au moins un produit reçu.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) > 100 then
    raise exception 'Une réception ne peut pas dépasser 100 lignes.' using errcode = '22023';
  end if;

  insert into public.pharmacy_receipts (organization_id, facility_id, supplier_id, invoice_number, delivery_note_number,
                                        order_reference, received_on, notes, received_by, request_id)
  values (v_org, p_facility_id, v_supplier.id, v_invoice, v_delivery,
          app.optional_text(p_order_reference, 50, 'Référence de commande'), v_received,
          app.optional_text(p_notes, 500, 'Remarques'), auth.uid(), p_request_id)
  returning * into v_row;

  for v_rec in
    select l.value as line, l.n
    from jsonb_array_elements(p_lines) with ordinality as l (value, n)
    order by case when jsonb_typeof(l.value) = 'object'
                       and (l.value ->> 'product_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                  then (l.value ->> 'product_id')::uuid end,
             case when jsonb_typeof(l.value) = 'object' then upper(app.clean_text(l.value ->> 'batch_number')) end, l.n
  loop
    v_line := v_rec.line;
    v_label := format('Ligne %s', v_rec.n);
    if jsonb_typeof(v_line) <> 'object' then
      raise exception '% : ligne illisible.', v_label using errcode = '22023';
    end if;
    begin
      v_product_id := (v_line ->> 'product_id')::uuid;
    exception when invalid_text_representation then
      v_product_id := null;
    end;
    -- Verrou partagé : une suspension ou un changement d'unité attend la fin de la réception.
    select p.* into v_product from public.pharmacy_products p
    where p.id = v_product_id and p.organization_id = v_org
    for share;
    if v_product.id is null then
      raise exception '% : produit introuvable.', v_label using errcode = '22023';
    end if;
    v_label := format('Ligne %s (%s)', v_rec.n, v_product.name);
    if v_product.status <> 'ACTIVE' then
      raise exception '% : ce produit est %, il ne se reçoit plus.', v_label,
        case v_product.status when 'SUSPENDED' then 'suspendu' else 'retiré' end using errcode = '22023';
    end if;

    if jsonb_typeof(v_line -> 'batch_number') not in ('string', 'number') then
      v_number := null;
    else
      v_number := upper(app.clean_text(v_line ->> 'batch_number'));
    end if;
    if v_number is null or length(v_number) > 50 then
      raise exception '% : numéro de lot obligatoire (50 caractères au plus).', v_label using errcode = '22023';
    end if;

    v_expiry := app.parse_expiry_date(v_line ->> 'expiry_date');
    if v_expiry is null then
      raise exception '% : date de péremption obligatoire, au format 31/03/2028 ou 03/2028.', v_label
        using errcode = '22023';
    end if;
    if v_expiry < v_today then
      raise exception '% : le lot % est périmé, il n''entre pas en stock.', v_label, v_number using errcode = '22023';
    end if;
    if v_expiry > v_today + 3653 then
      raise exception '% : date de péremption invraisemblable (plus de 10 ans).', v_label using errcode = '22023';
    end if;
    v_mfg := null;
    if coalesce(v_line -> 'manufactured_on', 'null'::jsonb) <> 'null'::jsonb then
      v_mfg := app.parse_manufacturing_date(v_line ->> 'manufactured_on');
      if v_mfg is null then
        raise exception '% : date de fabrication illisible (format 15/03/2026 ou 03/2026).', v_label
          using errcode = '22023';
      end if;
      if v_mfg > v_received or v_mfg >= v_expiry then
        raise exception '% : la date de fabrication doit précéder la réception et la péremption.', v_label
          using errcode = '22023';
      end if;
    end if;
    if coalesce(v_line -> 'quarantine', 'null'::jsonb) not in ('null'::jsonb, 'true'::jsonb, 'false'::jsonb) then
      raise exception '% : « quarantaine » vaut oui ou non.', v_label using errcode = '22023';
    end if;
    v_quarantine := coalesce((v_line ->> 'quarantine')::boolean, false);

    -- Quantité : en unités de délivrance, ou en conditionnements d'achat convertis.
    if (coalesce(v_line -> 'quantity', 'null'::jsonb) <> 'null'::jsonb)
       = (coalesce(v_line -> 'packs', 'null'::jsonb) <> 'null'::jsonb) then
      raise exception '% : indiquez la quantité reçue, soit en unités (%), soit en conditionnements (%).', v_label,
        v_product.dispensing_unit, coalesce(v_product.purchase_unit, 'non précisé') using errcode = '22023';
    end if;
    if coalesce(v_line -> 'packs', 'null'::jsonb) <> 'null'::jsonb then
      v_qty := app.jsonb_int(v_line -> 'packs') * v_product.units_per_purchase_unit;
    else
      v_qty := app.jsonb_int(v_line -> 'quantity');
    end if;
    if v_qty is null or v_qty not between 1 and 1000000 then
      raise exception '% : la quantité reçue doit être un nombre entier de 1 à 1 000 000 (unité : %).', v_label,
        v_product.dispensing_unit using errcode = '22023';
    end if;
    if coalesce(v_line -> 'unit_cost', 'null'::jsonb) <> 'null'::jsonb
       and coalesce(v_line -> 'pack_cost', 'null'::jsonb) <> 'null'::jsonb then
      raise exception '% : indiquez le coût par unité ou par conditionnement, pas les deux.', v_label
        using errcode = '22023';
    end if;
    v_cost := null;
    if coalesce(v_line -> 'pack_cost', 'null'::jsonb) <> 'null'::jsonb then
      v_cost := round(app.jsonb_int(v_line -> 'pack_cost')::numeric / v_product.units_per_purchase_unit, 4);
      if v_cost is null then
        raise exception '% : coût d''achat invalide (nombre entier de FCFA).', v_label using errcode = '22023';
      end if;
    elsif coalesce(v_line -> 'unit_cost', 'null'::jsonb) <> 'null'::jsonb then
      v_cost := app.jsonb_int(v_line -> 'unit_cost');
      if v_cost is null then
        raise exception '% : coût d''achat invalide (nombre entier de FCFA).', v_label using errcode = '22023';
      end if;
    end if;
    if v_cost > 100000000 then
      raise exception '% : coût d''achat invalide (nombre entier de FCFA).', v_label using errcode = '22023';
    end if;

    if (v_product.id::text || '|' || v_number) = any (v_seen) then
      raise exception '% : le lot % figure deux fois, regroupez les quantités.', v_label, v_number using errcode = '22023';
    end if;
    v_seen := v_seen || (v_product.id::text || '|' || v_number);

    -- Lot existant ou nouveau (verrouillé dans le déclencheur des mouvements).
    insert into public.pharmacy_batches (organization_id, facility_id, product_id, batch_number, manufactured_on,
                                         expiry_date, receipt_id, supplier_id, status, status_reason, status_changed_at,
                                         status_changed_by)
    values (v_org, p_facility_id, v_product.id, v_number, v_mfg, v_expiry, v_row.id, v_supplier.id,
            case when v_quarantine then 'QUARANTINE' else 'AVAILABLE' end,
            case when v_quarantine then 'Contrôle à réception' end,
            case when v_quarantine then now() end, case when v_quarantine then auth.uid() end)
    on conflict (facility_id, product_id, batch_number) do nothing
    returning * into v_batch;
    if v_batch.id is null then
      select b.* into v_batch from public.pharmacy_batches b
      where b.facility_id = p_facility_id and b.product_id = v_product.id and b.batch_number = v_number
      for update;
      if v_batch.quantity_received = 0 and v_batch.quantity_available = 0 then
        -- Lot vidé par l'annulation de sa réception : il repart de cette réception.
        perform set_config('sigap.pharmacy_batch_reset', v_batch.id::text, true);
        update public.pharmacy_batches
           set expiry_date = v_expiry, manufactured_on = v_mfg, receipt_id = v_row.id, supplier_id = v_supplier.id,
               unit_cost = null, correction_reason = null,
               status = case when v_quarantine then 'QUARANTINE' else 'AVAILABLE' end,
               status_reason = case when v_quarantine then 'Contrôle à réception' end,
               status_changed_at = case when v_quarantine then now() end,
               status_changed_by = case when v_quarantine then auth.uid() end
         where id = v_batch.id
        returning * into v_batch;
        perform set_config('sigap.pharmacy_batch_reset', '', true);
      end if;
      if v_batch.expiry_date <> v_expiry then
        raise exception '% : le lot % est déjà en stock avec la péremption du %. Vérifiez la date ; si la première saisie était fausse, corrigez le lot.',
          v_label, v_number, to_char(v_batch.expiry_date, 'DD/MM/YYYY') using errcode = '22023';
      end if;
      if v_batch.status in ('RECALLED', 'DAMAGED') then
        raise exception '% : le lot % est %, il ne se reçoit plus.', v_label, v_number,
          case v_batch.status when 'RECALLED' then 'rappelé' else 'détérioré' end using errcode = '22023';
      end if;
      if v_quarantine and v_batch.status <> 'QUARANTINE' then
        raise exception '% : le lot % est déjà en stock et utilisable ; pour le contrôler, mettez tout le lot en quarantaine avant de recevoir la suite.',
          v_label, v_number using errcode = '22023';
      end if;
      if v_mfg is not null and v_batch.manufactured_on is distinct from v_mfg then
        if v_batch.manufactured_on is not null then
          raise exception '% : le lot % est déjà en stock avec la date de fabrication du %. Vérifiez la date ; si la première saisie était fausse, corrigez le lot.',
            v_label, v_number, to_char(v_batch.manufactured_on, 'DD/MM/YYYY') using errcode = '22023';
        end if;
        update public.pharmacy_batches set manufactured_on = v_mfg where id = v_batch.id;
      end if;
    end if;

    insert into public.pharmacy_stock_movements (organization_id, facility_id, batch_id, product_id, movement_type,
                                                 quantity, unit_cost, receipt_id, performed_by)
    values (v_org, p_facility_id, v_batch.id, v_product.id, 'RECEIPT', v_qty, v_cost, v_row.id, auth.uid());
    v_product := null;
    v_batch := null;
  end loop;

  perform app.emit_event('pharmacy.receipt_recorded', 'pharmacy_receipt', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.record_pharmacy_receipt is
  'Enregistre une livraison d''un fournisseur agréé, justifiée par une pièce : lots, dates, quantités, coûts (pharmacy.receive).';

-- cancel_pharmacy_receipt : annule une réception mal saisie (quantité, produit, coût), dans les
-- 7 jours et tant que rien n'a été pris dans ses lots : chaque ligne repart par un mouvement
-- RECEIPT_CANCEL. On saisit ensuite la bonne réception.
create or replace function public.cancel_pharmacy_receipt(p_receipt_id uuid, p_reason text)
returns public.pharmacy_receipts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.pharmacy_receipts;
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_m      record;
begin
  select r.* into v_row from public.pharmacy_receipts r
  where r.id = p_receipt_id and r.organization_id = app.current_organization_id();
  if not found or v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission('pharmacy.view', v_row.facility_id) then
    raise exception 'Cette réception est introuvable.' using errcode = 'P0002';
  end if;
  if auth.uid() is null or not app.has_permission('pharmacy.receive', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit d''annuler une réception dans cet établissement.' using errcode = '42501';
  end if;
  select r.* into v_row from public.pharmacy_receipts r where r.id = p_receipt_id for update;
  if v_row.cancelled_at is not null then
    raise exception 'Cette réception est déjà annulée.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi vous annulez cette réception.' using errcode = '22023';
  end if;
  if v_row.created_at < now() - interval '7 days' then
    raise exception 'Une réception ne s''annule que dans les 7 jours : corrigez le stock par une sortie ou à l''inventaire.'
      using errcode = '22023';
  end if;

  -- Lots verrouillés dans un ordre fixe ; chaque lot doit encore contenir tout ce qui a été reçu.
  for v_m in
    select m.id, m.batch_id, m.product_id, m.quantity, m.created_at, b.batch_number, b.quantity_available,
           p.dispensing_unit
    from public.pharmacy_stock_movements m
    join public.pharmacy_batches b on b.id = m.batch_id
    join public.pharmacy_products p on p.id = m.product_id
    where m.receipt_id = p_receipt_id and m.movement_type = 'RECEIPT'
    order by m.product_id, b.batch_number
    for update of b
  loop
    -- Rien n'a bougé dans le lot depuis cette réception (sinon on effacerait le stock d'une autre).
    if v_m.quantity_available < v_m.quantity
       or exists (select 1 from public.pharmacy_stock_movements o
                  where o.batch_id = v_m.batch_id and o.id <> v_m.id
                    and o.created_at >= v_m.created_at) then
      raise exception 'Le lot % a bougé depuis cette réception (il en reste % sur % reçus, unité : %) : la réception ne s''annule plus ; corrigez par une sortie ou à l''inventaire.',
        v_m.batch_number, v_m.quantity_available, v_m.quantity, v_m.dispensing_unit using errcode = '22023';
    end if;
    insert into public.pharmacy_stock_movements (organization_id, facility_id, batch_id, product_id, movement_type,
                                                 quantity, receipt_id, reason, performed_by)
    values (v_row.organization_id, v_row.facility_id, v_m.batch_id, v_m.product_id, 'RECEIPT_CANCEL', -v_m.quantity,
            v_row.id, v_reason, auth.uid());
  end loop;

  update public.pharmacy_receipts
     set cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
   where id = p_receipt_id
  returning * into v_row;
  -- Coût d'achat des lots : celui de la dernière réception encore valable (ou aucun).
  update public.pharmacy_batches b
     set unit_cost = (select m.unit_cost from public.pharmacy_stock_movements m
                      join public.pharmacy_receipts r on r.id = m.receipt_id
                      where m.batch_id = b.id and m.movement_type = 'RECEIPT' and m.unit_cost is not null
                        and r.cancelled_at is null
                      order by m.performed_at desc, m.created_at desc limit 1)
   where b.id in (select m.batch_id from public.pharmacy_stock_movements m where m.receipt_id = p_receipt_id);
  perform app.emit_event('pharmacy.receipt_cancelled', 'pharmacy_receipt', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.cancel_pharmacy_receipt is
  'Annule une réception mal saisie, dans les 7 jours et si ses lots sont intacts (pharmacy.receive).';

-- =============================================================================
-- Lots : correction, blocage
-- =============================================================================

-- correct_pharmacy_batch : corrige le numéro ou les dates d'un lot mal saisis (motif
-- obligatoire, tracé dans l'audit). Les quantités ne changent pas. p_manufactured_on absent (null)
-- = inchangée ; chaîne vide = date de fabrication inconnue. La péremption ne sert pas à faire
-- revivre un lot périmé ni à déclarer périmé un lot encore valable (pour cela : quarantaine,
-- perte ou casse, avec un motif).
create or replace function public.correct_pharmacy_batch(
  p_batch_id            uuid,
  p_batch_number        text,
  p_expiry_date         text,
  p_reason              text,
  p_expected_updated_at timestamptz,
  p_manufactured_on     text default null
)
returns public.pharmacy_batches
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch  public.pharmacy_batches;
  v_number text := upper(app.clean_text(p_batch_number));
  v_expiry date := app.parse_expiry_date(p_expiry_date);
  v_mfg    date := app.parse_manufacturing_date(p_manufactured_on);
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_today  date;
  v_received date;
begin
  v_batch := app.lock_pharmacy_batch(p_batch_id, 'pharmacy.manage_stock',
                                     'Vous n''avez pas le droit de corriger un lot dans cet établissement.');
  if p_expected_updated_at is null or v_batch.updated_at <> p_expected_updated_at then
    raise exception 'Ce lot a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  if v_number is null or length(v_number) > 50 then
    raise exception 'Numéro de lot obligatoire (50 caractères au plus).' using errcode = '22023';
  end if;
  if v_expiry is null then
    raise exception 'Date de péremption obligatoire, au format 31/03/2028 ou 03/2028.' using errcode = '22023';
  end if;
  v_today := app.org_today(v_batch.organization_id);
  if v_expiry > v_today + 3653 then
    raise exception 'Date de péremption invraisemblable (plus de 10 ans).' using errcode = '22023';
  end if;
  if v_expiry <> v_batch.expiry_date and v_batch.expiry_date < v_today then
    raise exception 'Le lot % est périmé : sa péremption ne se corrige plus (sortez-le par « péremption »).',
      v_batch.batch_number using errcode = '22023';
  end if;
  if v_expiry <> v_batch.expiry_date and v_expiry < v_today then
    raise exception 'Une correction ne rend pas un lot périmé : mettez-le en quarantaine ou sortez-le par perte ou casse, avec un motif.'
      using errcode = '22023';
  end if;
  if p_manufactured_on is null then
    v_mfg := v_batch.manufactured_on;
  elsif btrim(p_manufactured_on) <> '' and v_mfg is null then
    raise exception 'Date de fabrication illisible (format 15/03/2026 ou 03/2026).' using errcode = '22023';
  end if;
  select r.received_on into v_received from public.pharmacy_receipts r where r.id = v_batch.receipt_id;
  if v_mfg is not null and (v_mfg >= v_expiry or v_mfg > v_received) then
    raise exception 'La date de fabrication doit précéder la réception du lot et sa péremption.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez le motif de la correction.' using errcode = '22023';
  end if;
  if v_number = v_batch.batch_number and v_expiry = v_batch.expiry_date
     and v_mfg is not distinct from v_batch.manufactured_on then
    raise exception 'Rien à corriger : numéro et dates sont les mêmes.' using errcode = '22023';
  end if;
  if exists (select 1 from public.pharmacy_batches b
             where b.facility_id = v_batch.facility_id and b.product_id = v_batch.product_id
               and b.batch_number = v_number and b.id <> v_batch.id) then
    raise exception 'Le lot % existe déjà pour ce produit.', v_number using errcode = '22023';
  end if;

  perform set_config('sigap.pharmacy_batch_correction', v_batch.id::text, true);
  update public.pharmacy_batches
     set batch_number = v_number, expiry_date = v_expiry, manufactured_on = v_mfg, correction_reason = v_reason
   where id = v_batch.id
  returning * into v_batch;
  perform set_config('sigap.pharmacy_batch_correction', '', true);
  perform app.emit_event('pharmacy.batch_corrected', 'pharmacy_batch', v_batch.id, v_batch.facility_id, '{}'::jsonb);
  return v_batch;
exception when unique_violation then
  raise exception 'Le lot % existe déjà pour ce produit.', v_number using errcode = '22023';
end;
$$;
comment on function public.correct_pharmacy_batch is
  'Corrige le numéro ou les dates d''un lot mal saisis, avec un motif (pharmacy.manage_stock).';

-- set_pharmacy_batch_status : bloque un lot (quarantaine, suspension, rappel, détérioration) ou
-- le remet à disposition, toujours avec un motif. Un lot rappelé ou détérioré ne revient pas :
-- son reste sort du stock par « rappel » ou « casse ».
create or replace function public.set_pharmacy_batch_status(
  p_batch_id            uuid,
  p_status              text,
  p_reason              text,
  p_expected_updated_at timestamptz
)
returns public.pharmacy_batches
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch  public.pharmacy_batches;
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
begin
  v_batch := app.lock_pharmacy_batch(p_batch_id, 'pharmacy.manage_stock',
                                     'Vous n''avez pas le droit de bloquer un lot dans cet établissement.');
  if p_expected_updated_at is null or v_batch.updated_at <> p_expected_updated_at then
    raise exception 'Ce lot a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
  end if;
  if p_status is null or p_status not in ('AVAILABLE', 'QUARANTINE', 'SUSPENDED', 'RECALLED', 'DAMAGED') then
    raise exception 'Statut : disponible, quarantaine, suspendu, rappelé ou détérioré.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez le motif (constat, contrôle, avis de rappel…).' using errcode = '22023';
  end if;
  if p_status = v_batch.status then
    raise exception 'Le lot % a déjà ce statut.', v_batch.batch_number using errcode = '22023';
  end if;
  if v_batch.status in ('RECALLED', 'DAMAGED') then
    raise exception 'Le lot % est %, il ne revient pas en stock : sortez son reste par « % ».', v_batch.batch_number,
      case v_batch.status when 'RECALLED' then 'rappelé' else 'détérioré' end,
      case v_batch.status when 'RECALLED' then 'rappel ou retrait' else 'casse' end using errcode = '22023';
  end if;

  perform set_config('sigap.pharmacy_batch_status', v_batch.id::text, true);
  update public.pharmacy_batches
     set status = p_status, status_reason = v_reason, status_changed_at = now(), status_changed_by = auth.uid()
   where id = v_batch.id
  returning * into v_batch;
  perform set_config('sigap.pharmacy_batch_status', '', true);
  perform app.emit_event('pharmacy.batch_status_changed', 'pharmacy_batch', v_batch.id, v_batch.facility_id,
                         jsonb_build_object('status', p_status));
  return v_batch;
end;
$$;
comment on function public.set_pharmacy_batch_status is
  'Bloque un lot (quarantaine, suspension, rappel, détérioration) ou le remet à disposition, avec un motif (pharmacy.manage_stock).';

-- =============================================================================
-- Sorties pour perte, casse, péremption ou rappel
-- =============================================================================

-- record_pharmacy_stock_exit : sort une quantité d'un lot, avec la date du constat et, au besoin,
-- la référence du justificatif (procès-verbal, avis de rappel…). LOSS (perte) et DAMAGE (casse,
-- détérioration, contamination) avec un motif ; EXPIRY seulement pour un lot périmé ; RECALL
-- seulement pour un lot rappelé ou un produit retiré. Péremption et rappel : tout le reste du lot
-- par défaut. Ces sorties restent possibles sur un lot bloqué (c'est leur raison d'être).
create or replace function public.record_pharmacy_stock_exit(
  p_batch_id           uuid,
  p_movement_type      text,
  p_quantity           integer default null,
  p_reason             text    default null,
  p_occurred_on        date    default null,
  p_document_reference text    default null,
  p_request_id         uuid    default null
)
returns public.pharmacy_stock_movements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch  public.pharmacy_batches;
  v_product public.pharmacy_products;
  v_today  date;
  v_qty    integer;
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_row    public.pharmacy_stock_movements;
begin
  v_batch := app.lock_pharmacy_batch(p_batch_id, 'pharmacy.manage_stock',
                                     'Vous n''avez pas le droit de sortir du stock dans cet établissement.');
  -- Même sortie déjà enregistrée (double clic, réseau coupé) : même résultat, rien de plus. Le
  -- verrou du lot fait attendre un envoi simultané jusqu'à la fin du premier.
  if p_request_id is not null then
    select m.* into v_row from public.pharmacy_stock_movements m
    where m.organization_id = v_batch.organization_id and m.request_id = p_request_id;
    if found then
      if v_row.performed_by <> auth.uid() or v_row.batch_id <> p_batch_id or v_row.movement_type <> p_movement_type
         or (p_quantity is not null and -v_row.quantity <> p_quantity) then
        raise exception 'Cette opération a déjà été enregistrée avec d''autres données.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  select p.* into v_product from public.pharmacy_products p where p.id = v_batch.product_id;
  v_today := app.org_today(v_batch.organization_id);
  if p_movement_type is null or p_movement_type not in ('LOSS', 'DAMAGE', 'EXPIRY', 'RECALL') then
    raise exception 'Type de sortie : perte, casse, péremption ou rappel.' using errcode = '22023';
  end if;
  if p_movement_type = 'EXPIRY' and v_batch.expiry_date >= v_today then
    raise exception 'Ce lot n''est pas encore périmé (utilisable jusqu''au %) : choisissez perte ou casse.',
      to_char(v_batch.expiry_date, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  if p_movement_type = 'RECALL' and v_batch.status <> 'RECALLED' and v_product.status <> 'WITHDRAWN' then
    raise exception 'Une sortie pour rappel concerne un lot marqué « rappelé » ou un produit retiré : bloquez d''abord le lot.'
      using errcode = '22023';
  end if;
  if p_movement_type in ('LOSS', 'DAMAGE', 'RECALL') and v_reason is null then
    raise exception 'Indiquez le motif de la sortie (nature de l''incident).' using errcode = '22023';
  end if;
  if p_occurred_on is not null and (p_occurred_on > v_today or p_occurred_on < v_today - 90) then
    raise exception 'Date du constat : aujourd''hui ou dans les 90 derniers jours.' using errcode = '22023';
  end if;
  if v_batch.quantity_available = 0 then
    raise exception 'Le lot % est déjà vide.', v_batch.batch_number using errcode = '22023';
  end if;
  v_qty := coalesce(p_quantity, case when p_movement_type in ('EXPIRY', 'RECALL') then v_batch.quantity_available end);
  if v_qty is null or v_qty < 1 then
    raise exception 'Quantité à sortir : au moins 1.' using errcode = '22023';
  end if;
  if v_qty > v_batch.quantity_available then
    raise exception 'Il ne reste que % dans le lot % (unité : %).', v_batch.quantity_available, v_batch.batch_number,
      v_product.dispensing_unit using errcode = '22023';
  end if;

  begin
    insert into public.pharmacy_stock_movements (organization_id, facility_id, batch_id, product_id, movement_type,
                                                 quantity, reason, occurred_on, document_reference, performed_by,
                                                 request_id)
    values (v_batch.organization_id, v_batch.facility_id, v_batch.id, v_batch.product_id, p_movement_type, -v_qty,
            coalesce(v_reason, case when p_movement_type = 'EXPIRY' then 'Lot périmé' end),
            coalesce(p_occurred_on, v_today),
            app.optional_text(p_document_reference, 100, 'Référence du justificatif'), auth.uid(), p_request_id)
    returning * into v_row;
  exception when unique_violation then
    -- Même opération envoyée en même temps pour un autre lot.
    raise exception 'Cette opération a déjà été enregistrée avec d''autres données.' using errcode = '22023';
  end;

  perform app.emit_event('pharmacy.stock_exit_recorded', 'pharmacy_batch', v_batch.id, v_batch.facility_id,
                         jsonb_build_object('movement_id', v_row.id));
  return v_row;
end;
$$;
comment on function public.record_pharmacy_stock_exit is
  'Sort du stock une quantité d''un lot pour perte, casse, péremption ou rappel (pharmacy.manage_stock).';

-- =============================================================================
-- Lecture : état du stock par produit
-- =============================================================================

-- pharmacy_stock : un produit par ligne (actifs, et suspendus ou retirés qui ont encore du
-- stock) avec :
--   * la quantité utilisable : lots disponibles et non périmés (péremption aujourd'hui ou plus tard) ;
--   * la quantité bloquée (lots non périmés en quarantaine, suspendus, rappelés ou détériorés) ;
--   * la quantité périmée encore en stock (à sortir) ;
--   * la prochaine péremption utilisable et les alertes : rupture, sous le minimum, au-dessus du
--     maximum, péremption proche (délai paramétré), lot périmé, en quarantaine, rappelé ;
--   * la valeur du stock utilisable au coût d'acquisition.
create or replace function public.pharmacy_stock(p_facility_id uuid)
returns table (
  product_id            uuid,
  code                  varchar,
  name                  varchar,
  category              varchar,
  inn                   varchar,
  form                  varchar,
  strength              varchar,
  dispensing_unit       varchar,
  requires_prescription boolean,
  status                varchar,
  minimum_stock         integer,
  maximum_stock         integer,
  quantity_available    bigint,
  quantity_blocked      bigint,
  quantity_expired      bigint,
  usable_batch_count    integer,
  next_expiry           date,
  out_of_stock          boolean,
  below_minimum         boolean,
  above_maximum         boolean,
  expiring_soon         boolean,
  has_expired_stock     boolean,
  has_quarantine        boolean,
  has_recalled          boolean,
  stock_value           bigint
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
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('pharmacy.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au stock de la pharmacie de cet établissement.' using errcode = '42501';
  end if;
  v_today := app.org_today(v_org);
  v_alert := app.pharmacy_expiry_alert_days(v_org);
  return query
  with s as (
    select b.product_id,
           coalesce(sum(b.quantity_available) filter (where b.expiry_date >= v_today and b.status = 'AVAILABLE'), 0)::bigint
             as usable,
           coalesce(sum(b.quantity_available) filter (where b.expiry_date >= v_today and b.status <> 'AVAILABLE'), 0)::bigint
             as blocked,
           coalesce(sum(b.quantity_available) filter (where b.expiry_date < v_today), 0)::bigint as expired,
           count(*) filter (where b.quantity_available > 0 and b.expiry_date >= v_today and b.status = 'AVAILABLE')::int
             as batches,
           min(b.expiry_date) filter (where b.quantity_available > 0 and b.expiry_date >= v_today
                                        and b.status = 'AVAILABLE') as next_expiry,
           bool_or(b.quantity_available > 0 and b.status = 'QUARANTINE') as quarantine,
           bool_or(b.quantity_available > 0 and b.status = 'RECALLED') as recalled,
           round(coalesce(sum(b.quantity_available * coalesce(b.unit_cost, 0))
                      filter (where b.expiry_date >= v_today and b.status = 'AVAILABLE'), 0))::bigint as value
    from public.pharmacy_batches b
    where b.facility_id = p_facility_id
    group by b.product_id
  )
  select p.id, p.code, p.name, p.category, p.inn, p.form, p.strength, p.dispensing_unit, p.requires_prescription,
         p.status, p.minimum_stock, p.maximum_stock,
         coalesce(s.usable, 0), coalesce(s.blocked, 0), coalesce(s.expired, 0), coalesce(s.batches, 0), s.next_expiry,
         p.status = 'ACTIVE' and coalesce(s.usable, 0) = 0,
         p.status = 'ACTIVE' and coalesce(s.usable, 0) < p.minimum_stock,
         p.maximum_stock is not null and coalesce(s.usable, 0) > p.maximum_stock,
         s.next_expiry is not null and s.next_expiry <= v_today + v_alert,
         coalesce(s.expired, 0) > 0,
         coalesce(s.quarantine, false),
         coalesce(s.recalled, false),
         coalesce(s.value, 0)
  from public.pharmacy_products p
  left join s on s.product_id = p.id
  where p.organization_id = v_org
    and (p.status = 'ACTIVE' or coalesce(s.usable, 0) + coalesce(s.blocked, 0) + coalesce(s.expired, 0) > 0)
  order by p.name, p.code;
end;
$$;
comment on function public.pharmacy_stock is
  'État du stock de la pharmacie d''un établissement, un produit par ligne, avec les alertes (pharmacy.view).';

-- -----------------------------------------------------------------------------
-- Droits d'exécution (utilisateurs connectés seulement : chaque geste est signé par son auteur)
-- -----------------------------------------------------------------------------
revoke all on function
  public.set_pharmacy_settings(integer),
  public.designate_pharmacy_responsible(uuid, uuid, date, text, text, text),
  public.end_pharmacy_responsibility(uuid, date, text),
  public.save_pharmacy_supplier(uuid, text, text, text, text, date, text, text, text, text, text, text, text, text,
                                timestamptz),
  public.save_pharmacy_product(uuid, text, text, text, text, text, text, text, text, uuid, boolean, text, text, integer,
                               integer, integer, text, text, timestamptz),
  public.record_pharmacy_receipt(uuid, uuid, jsonb, text, text, text, date, text, uuid),
  public.cancel_pharmacy_receipt(uuid, text),
  public.correct_pharmacy_batch(uuid, text, text, text, timestamptz, text),
  public.set_pharmacy_batch_status(uuid, text, text, timestamptz),
  public.record_pharmacy_stock_exit(uuid, text, integer, text, date, text, uuid),
  public.pharmacy_stock(uuid)
  from public, anon;
grant execute on function
  public.set_pharmacy_settings(integer),
  public.designate_pharmacy_responsible(uuid, uuid, date, text, text, text),
  public.end_pharmacy_responsibility(uuid, date, text),
  public.save_pharmacy_supplier(uuid, text, text, text, text, date, text, text, text, text, text, text, text, text,
                                timestamptz),
  public.save_pharmacy_product(uuid, text, text, text, text, text, text, text, text, uuid, boolean, text, text, integer,
                               integer, integer, text, text, timestamptz),
  public.record_pharmacy_receipt(uuid, uuid, jsonb, text, text, text, date, text, uuid),
  public.cancel_pharmacy_receipt(uuid, text),
  public.correct_pharmacy_batch(uuid, text, text, text, timestamptz, text),
  public.set_pharmacy_batch_status(uuid, text, text, timestamptz),
  public.record_pharmacy_stock_exit(uuid, text, integer, text, date, text, uuid),
  public.pharmacy_stock(uuid)
  to authenticated;
