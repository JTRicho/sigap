-- =============================================================================
-- Pharmacie (1re tranche : le stock) — note de conception de la pharmacie (18/12/2026).
-- La pharmacie sert d'abord à l'usage interne (soins, bloc, maternité). Cette tranche pose :
--   * le rôle PHARMACIEN (actif) et les droits pharmacy.* ;
--   * la catégorie PHARMACY du catalogue des prix (tarif assuré / non assuré, taux par carte) ;
--   * les produits (médicaments et consommables), reliés au besoin au référentiel des
--     médicaments de l'ordonnance et à l'acte du catalogue qui porte leur prix de vente ;
--   * un magasin unique par établissement : les lots (numéro, péremption) et leurs mouvements ;
--   * la réception d'une livraison (fournisseur en texte libre ; le module Achats viendra plus
--     tard) et les sorties pour perte, casse ou péremption.
-- La délivrance aux patients (règle des assureurs : à un patient assuré, seulement les premiers
-- soins qui suivent la consultation), les sorties vers les services et l'inventaire viendront
-- dans les tranches suivantes ; les types de mouvement correspondants sont déjà prévus.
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
  ('pharmacy.dispense',       'pharmacy', 'dispense',       'Préparer et remettre les produits (patients, services)'),
  ('pharmacy.manage_stock',   'pharmacy', 'manage_stock',   'Enregistrer les réceptions et les sorties pour perte, casse ou péremption'),
  ('pharmacy.manage_catalog', 'pharmacy', 'manage_catalog', 'Gérer les produits de la pharmacie, leurs unités et leurs seuils');

update public.roles set is_active = true,
  description = 'Pharmacie : stock, réceptions, délivrance'
where code = 'PHARMACIEN';

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('PHARMACIEN',          'patient.view'),
  ('PHARMACIEN',          'pharmacy.view'),
  ('PHARMACIEN',          'pharmacy.dispense'),
  ('PHARMACIEN',          'pharmacy.manage_stock'),
  ('PHARMACIEN',          'pharmacy.manage_catalog'),
  -- Les prescripteurs voient ce qui est disponible ; la direction et les finances suivent le stock.
  ('MEDECIN_GENERALISTE', 'pharmacy.view'),
  ('CHIRURGIEN',          'pharmacy.view'),
  ('ANESTHESISTE',        'pharmacy.view'),
  ('SAGE_FEMME',          'pharmacy.view'),
  ('GYNECOLOGUE',         'pharmacy.view'),
  ('DIRECTEUR',           'pharmacy.view'),
  ('DIRECTEUR_FINANCIER', 'pharmacy.view'),
  ('COMPTABLE',           'pharmacy.view')
) as v (role_code, permission_code)
join public.roles r on r.code = v.role_code
join public.permissions p on p.code = v.permission_code
on conflict do nothing;

comment on table public.roles is 'Référentiel des rôles (20 rôles, 15 actifs).';

-- -----------------------------------------------------------------------------
-- Catégorie PHARMACY du catalogue des prix (et des taux de prise en charge des cartes)
-- -----------------------------------------------------------------------------
create or replace function app.service_categories()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['CONSULTATION', 'NURSING', 'PROCEDURE', 'SURGERY', 'MATERNITY',
               'LABORATORY', 'IMAGING', 'HOSPITALIZATION', 'PHARMACY', 'OTHER']
$$;

alter table public.service_catalog drop constraint service_catalog_category_check;
alter table public.service_catalog add constraint service_catalog_category_check
  check (category = any (app.service_categories()));

-- -----------------------------------------------------------------------------
-- Produits
-- -----------------------------------------------------------------------------
create table public.pharmacy_products (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid         not null references public.organizations (id),
  code                  varchar(30)  not null check (code ~ '^[A-Z][A-Z0-9_-]*$'),
  name                  varchar(150) not null check (btrim(name) <> ''),
  product_type          varchar(20)  not null check (product_type in ('MEDICATION', 'CONSUMABLE')),
  form                  varchar(50),
  strength              varchar(50),
  -- Unité dans laquelle on compte, délivre et facture (comprimé, ampoule, flacon, paire…).
  dispensing_unit       varchar(30)  not null check (btrim(dispensing_unit) <> ''),
  -- Médicament du référentiel de l'ordonnance (pour retrouver les lignes prescrites).
  medication_id         uuid,
  -- Acte du catalogue des prix (catégorie PHARMACY) qui porte le prix de vente ; vide =
  -- produit à usage interne seulement (jamais vendu).
  service_catalog_id    uuid,
  requires_prescription boolean      not null default false,
  minimum_stock         integer      not null default 0 check (minimum_stock between 0 and 1000000),
  maximum_stock         integer      check (maximum_stock between 1 and 1000000),
  is_active             boolean      not null default true,
  created_at            timestamptz  not null default now(),
  created_by            uuid         default auth.uid(),
  updated_at            timestamptz  not null default now(),
  updated_by            uuid,
  constraint pharmacy_products_code_unique unique (organization_id, code),
  constraint pharmacy_products_service_unique unique (service_catalog_id),
  constraint pharmacy_products_same_org unique (id, organization_id),
  constraint pharmacy_products_max_above_min check (maximum_stock is null or maximum_stock >= minimum_stock),
  constraint pharmacy_products_medication_same_org
    foreign key (medication_id, organization_id) references public.medications (id, organization_id),
  constraint pharmacy_products_catalog_same_org
    foreign key (service_catalog_id, organization_id) references public.service_catalog (id, organization_id)
);
comment on table public.pharmacy_products is
  'Produits de la pharmacie (médicaments, consommables) ; prix de vente = acte relié du catalogue (catégorie PHARMACY).';
create index pharmacy_products_medication_idx on public.pharmacy_products (medication_id);

-- -----------------------------------------------------------------------------
-- Réceptions (bon de réception REC), lots et mouvements
-- -----------------------------------------------------------------------------
create table public.pharmacy_receipts (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid         not null references public.organizations (id),
  facility_id          uuid         not null,
  receipt_number       varchar(30)  not null,
  supplier_name        varchar(150) not null check (btrim(supplier_name) <> ''),
  delivery_note_number varchar(50),
  received_on          date         not null,
  notes                varchar(500),
  received_by          uuid         not null references public.profiles (id),
  request_id           uuid,
  created_at           timestamptz  not null default now(),
  created_by           uuid         default auth.uid(),
  constraint pharmacy_receipts_number_unique unique (organization_id, receipt_number),
  constraint pharmacy_receipts_request_unique unique (organization_id, request_id),
  constraint pharmacy_receipts_same_facility unique (id, facility_id),
  constraint pharmacy_receipts_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id)
);
comment on table public.pharmacy_receipts is 'Réception d''une livraison à la pharmacie (bon REC) ; ses lignes sont les mouvements RECEIPT.';

create table public.pharmacy_batches (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid         not null references public.organizations (id),
  facility_id        uuid         not null,
  product_id         uuid         not null,
  batch_number       varchar(50)  not null check (btrim(batch_number) <> ''),
  expiry_date        date         not null,
  -- Dernier coût d'achat unitaire connu (FCFA), pour la valeur du stock.
  unit_cost          integer      check (unit_cost between 0 and 100000000),
  -- Solde matérialisé : tenu uniquement par le déclencheur des mouvements (dictionnaire §47).
  quantity_available integer      not null default 0 check (quantity_available >= 0),
  created_at         timestamptz  not null default now(),
  created_by         uuid         default auth.uid(),
  updated_at         timestamptz  not null default now(),
  updated_by         uuid,
  constraint pharmacy_batches_number_unique unique (facility_id, product_id, batch_number),
  constraint pharmacy_batches_same_scope unique (id, facility_id, product_id),
  constraint pharmacy_batches_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint pharmacy_batches_product_same_org
    foreign key (product_id, organization_id) references public.pharmacy_products (id, organization_id)
);
comment on table public.pharmacy_batches is
  'Lots d''un produit dans le magasin de la pharmacie d''un établissement (numéro, péremption, quantité disponible).';
create index pharmacy_batches_product_idx on public.pharmacy_batches (product_id, facility_id, expiry_date);

create table public.pharmacy_stock_movements (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid          not null references public.organizations (id),
  facility_id     uuid          not null,
  batch_id        uuid          not null,
  product_id      uuid          not null,
  -- RECEIPT réception ; DISPENSE délivrance à un patient ; ISSUE_SERVICE sortie vers un service ;
  -- RETURN retour en stock ; LOSS perte ; DAMAGE casse ; EXPIRY péremption ; ADJUSTMENT inventaire.
  movement_type   varchar(20)   not null
                    check (movement_type in ('RECEIPT', 'DISPENSE', 'ISSUE_SERVICE', 'RETURN', 'LOSS', 'DAMAGE',
                                             'EXPIRY', 'ADJUSTMENT')),
  -- Entrée positive, sortie négative.
  quantity        integer       not null check (quantity <> 0 and quantity between -1000000 and 1000000),
  unit_cost       integer       check (unit_cost between 0 and 100000000),
  receipt_id      uuid,
  reason          varchar(300),
  performed_by    uuid          not null references public.profiles (id),
  performed_at    timestamptz   not null default now(),
  created_at      timestamptz   not null default now(),
  created_by      uuid          default auth.uid(),
  constraint pharmacy_stock_movements_batch
    foreign key (batch_id, facility_id, product_id) references public.pharmacy_batches (id, facility_id, product_id),
  constraint pharmacy_stock_movements_receipt
    foreign key (receipt_id, facility_id) references public.pharmacy_receipts (id, facility_id),
  constraint pharmacy_stock_movements_sign check (
    case when movement_type in ('RECEIPT', 'RETURN') then quantity > 0
         when movement_type = 'ADJUSTMENT' then true
         else quantity < 0 end),
  constraint pharmacy_stock_movements_receipt_link check ((movement_type = 'RECEIPT') = (receipt_id is not null)),
  constraint pharmacy_stock_movements_reason
    check (movement_type not in ('LOSS', 'DAMAGE', 'ADJUSTMENT') or btrim(coalesce(reason, '')) <> '')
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
  foreach t in array array['pharmacy_products', 'pharmacy_batches'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
    execute format('create trigger set_updated_at before update on public.%I
                      for each row execute function app.set_updated_at()', t);
  end loop;
  foreach t in array array['pharmacy_receipts', 'pharmacy_stock_movements'] loop
    execute format('create trigger set_created_by before insert on public.%I
                      for each row execute function app.set_created_by()', t);
  end loop;
  foreach t in array array['pharmacy_products', 'pharmacy_receipts', 'pharmacy_batches', 'pharmacy_stock_movements'] loop
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(''pharmacy'')', t);
  end loop;
end;
$$;

-- Un produit vendu est relié à un acte de la catégorie PHARMACY, et cet acte n'en change plus
-- (sinon les taux d'assurance de la pharmacie ne s'appliqueraient plus).
create or replace function app.check_pharmacy_product_service()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'pharmacy_products' then
    if new.service_catalog_id is not null
       and not exists (select 1 from public.service_catalog c
                       where c.id = new.service_catalog_id and c.category = 'PHARMACY') then
      raise exception 'Reliez le produit à un acte de la catégorie « Pharmacie » du catalogue des prix.'
        using errcode = '22023';
    end if;
  elsif new.category <> 'PHARMACY'
        and exists (select 1 from public.pharmacy_products p where p.service_catalog_id = new.id) then
    raise exception 'Cet acte est le prix d''un produit de la pharmacie : il reste dans la catégorie « Pharmacie ».'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.check_pharmacy_product_service() from public;
create trigger check_service before insert or update of service_catalog_id on public.pharmacy_products
  for each row execute function app.check_pharmacy_product_service();
create trigger check_pharmacy_product before update of category on public.service_catalog
  for each row execute function app.check_pharmacy_product_service();

-- Un acte de la catégorie PHARMACY ne se facture jamais à la main à la caisse : il se facturera
-- depuis la délivrance (tranche suivante), qui applique la règle des assureurs et sort le stock.
create or replace function app.check_pharmacy_invoice_line()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.service_catalog c where c.id = new.service_id and c.category = 'PHARMACY') then
    raise exception 'Un produit de la pharmacie se facture depuis sa délivrance par la pharmacie, pas à la main.'
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.check_pharmacy_invoice_line() from public;
create trigger check_pharmacy_line before insert on public.invoice_items
  for each row execute function app.check_pharmacy_invoice_line();

-- Mouvement → solde du lot. Le lot est verrouillé ; un solde qui deviendrait négatif est refusé.
create or replace function app.apply_pharmacy_movement()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_batch public.pharmacy_batches;
begin
  select b.* into v_batch from public.pharmacy_batches b where b.id = new.batch_id for update;
  if v_batch.quantity_available + new.quantity < 0 then
    raise exception 'Stock insuffisant dans le lot % : % disponible(s).', v_batch.batch_number, v_batch.quantity_available
      using errcode = '22023';
  end if;
  update public.pharmacy_batches
     set quantity_available = quantity_available + new.quantity,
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
--   * rien ne s'efface (un produit se désactive) ;
--   * un mouvement ou une réception ne se modifie pas (une erreur se corrige par un mouvement) ;
--   * un lot naît vide ; son produit, son numéro et sa péremption ne changent plus ; sa quantité
--     disponible ne change que par le déclencheur des mouvements.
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
    raise exception 'Les données de la pharmacie ne s''effacent pas (désactivez le produit ou faites un mouvement).'
      using errcode = '22023';
  end if;
  if tg_table_name in ('pharmacy_stock_movements', 'pharmacy_receipts') then
    raise exception 'Un mouvement de stock ne se modifie pas : corrigez-le par un autre mouvement.' using errcode = '22023';
  end if;
  if tg_table_name = 'pharmacy_batches' then
    if tg_op = 'INSERT' then
      if new.quantity_available <> 0 then
        raise exception 'Un lot entre en stock par une réception.' using errcode = '22023';
      end if;
      return new;
    end if;
    if new.product_id <> old.product_id or new.facility_id <> old.facility_id or new.organization_id <> old.organization_id
       or new.batch_number <> old.batch_number or new.expiry_date <> old.expiry_date then
      raise exception 'Le produit, le numéro et la péremption d''un lot ne changent pas.' using errcode = '22023';
    end if;
    -- Profondeur 2 : mise à jour faite par le déclencheur des mouvements.
    if (new.quantity_available <> old.quantity_available or new.unit_cost is distinct from old.unit_cost)
       and pg_trigger_depth() < 2 then
      raise exception 'La quantité d''un lot ne change que par un mouvement de stock.' using errcode = '22023';
    end if;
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
  foreach t in array array['pharmacy_products', 'pharmacy_receipts', 'pharmacy_batches', 'pharmacy_stock_movements'] loop
    execute format('create trigger guard_delete before delete on public.%I
                      for each row execute function app.guard_pharmacy()', t);
    execute format('create trigger guard_truncate before truncate on public.%I
                      for each statement execute function app.guard_pharmacy()', t);
  end loop;
  foreach t in array array['pharmacy_receipts', 'pharmacy_stock_movements'] loop
    execute format('create trigger guard_update before update on public.%I
                      for each row execute function app.guard_pharmacy()', t);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Lecture : produits pour toute l'organisation (les prescripteurs les verront à l'ordonnance) ;
-- stock, réceptions et mouvements avec pharmacy.view. Écriture par les fonctions.
-- -----------------------------------------------------------------------------
alter table public.pharmacy_products enable row level security;
alter table public.pharmacy_receipts enable row level security;
alter table public.pharmacy_batches enable row level security;
alter table public.pharmacy_stock_movements enable row level security;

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

revoke all on public.pharmacy_products, public.pharmacy_receipts, public.pharmacy_batches,
  public.pharmacy_stock_movements from anon;
revoke insert, update, delete, truncate, references, trigger on public.pharmacy_products, public.pharmacy_receipts,
  public.pharmacy_batches, public.pharmacy_stock_movements from authenticated;
grant select on public.pharmacy_products, public.pharmacy_receipts, public.pharmacy_batches,
  public.pharmacy_stock_movements to authenticated;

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

-- Délai d'alerte de péremption (jours).
create or replace function app.pharmacy_expiry_alert_days()
returns integer
language sql
immutable
set search_path = ''
as $$ select 90 $$;
revoke all on function app.pharmacy_expiry_alert_days() from public;
grant execute on function app.pharmacy_expiry_alert_days() to authenticated, service_role;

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
    raise exception 'Vous n''avez pas le droit de gérer les produits de la pharmacie.' using errcode = '42501';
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
  if not app.has_permission(p_permission, v_row.facility_id) then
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

-- =============================================================================
-- Produits
-- =============================================================================

-- save_pharmacy_product : crée (p_id vide) ou modifie un produit. Le prix de vente est celui de
-- l'acte relié ; changer ou retirer cet acte ensuite est réservé à ceux qui gèrent les prix.
create or replace function public.save_pharmacy_product(
  p_id                    uuid,
  p_code                  text,
  p_name                  text,
  p_product_type          text,
  p_dispensing_unit       text,
  p_form                  text    default null,
  p_strength              text    default null,
  p_medication_id         uuid    default null,
  p_service_catalog_id    uuid    default null,
  p_requires_prescription boolean default false,
  p_minimum_stock         integer default 0,
  p_maximum_stock         integer default null,
  p_is_active             boolean default true,
  p_expected_updated_at   timestamptz default null
)
returns public.pharmacy_products
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org   uuid := app.check_pharmacy_catalog_right();
  v_row   public.pharmacy_products;
  v_code  text := upper(app.clean_text(p_code));
  v_name  text := app.clean_text(p_name);
  v_unit  text := app.clean_text(p_dispensing_unit);
  v_stock bigint;
begin
  if v_code is null or v_code !~ '^[A-Z][A-Z0-9_-]*$' or length(v_code) > 30 then
    raise exception 'Code : lettres majuscules, chiffres, tiret (30 caractères au plus).' using errcode = '22023';
  end if;
  if v_name is null or length(v_name) > 150 then
    raise exception 'Désignation : obligatoire, 150 caractères au plus.' using errcode = '22023';
  end if;
  if p_product_type is null or p_product_type not in ('MEDICATION', 'CONSUMABLE') then
    raise exception 'Type : médicament ou consommable.' using errcode = '22023';
  end if;
  if v_unit is null or length(v_unit) > 30 then
    raise exception 'Unité de délivrance : obligatoire (comprimé, ampoule, flacon…), 30 caractères au plus.'
      using errcode = '22023';
  end if;
  if p_minimum_stock is null or p_minimum_stock not between 0 and 1000000 then
    raise exception 'Stock minimum : entre 0 et 1 000 000.' using errcode = '22023';
  end if;
  if p_maximum_stock is not null and (p_maximum_stock not between 1 and 1000000 or p_maximum_stock < p_minimum_stock) then
    raise exception 'Stock maximum : au moins égal au stock minimum (1 000 000 au plus).' using errcode = '22023';
  end if;
  if p_medication_id is not null and not exists (select 1 from public.medications m
                                                 where m.id = p_medication_id and m.organization_id = v_org) then
    raise exception 'Ce médicament du référentiel est introuvable.' using errcode = '22023';
  end if;
  if p_medication_id is not null and p_product_type <> 'MEDICATION' then
    raise exception 'Seul un médicament se relie au référentiel des médicaments.' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.pharmacy_products (organization_id, code, name, product_type, form, strength, dispensing_unit,
                                          medication_id, service_catalog_id, requires_prescription, minimum_stock,
                                          maximum_stock, is_active)
    values (v_org, v_code, v_name, p_product_type, app.optional_text(p_form, 50, 'Forme'),
            app.optional_text(p_strength, 50, 'Dosage'), v_unit, p_medication_id, p_service_catalog_id,
            coalesce(p_requires_prescription, false), p_minimum_stock, p_maximum_stock, coalesce(p_is_active, true))
    returning * into v_row;
  else
    select p.* into v_row from public.pharmacy_products p where p.id = p_id and p.organization_id = v_org for update;
    if not found then
      raise exception 'Ce produit est introuvable.' using errcode = 'P0002';
    end if;
    if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
      raise exception 'Ce produit a été modifié entre-temps. Rechargez-le.' using errcode = '40001';
    end if;
    -- Changer ou retirer l'acte relié change le prix de vente : réservé à ceux qui gèrent les
    -- prix. Relier un premier acte à un produit interne (qui devient vendable) reste possible,
    -- comme à la création.
    if v_row.service_catalog_id is not null and p_service_catalog_id is distinct from v_row.service_catalog_id
       and not app.has_org_permission('billing.manage_prices') then
      raise exception 'Seule la direction financière peut changer l''acte (le prix de vente) relié à un produit.'
        using errcode = '42501';
    end if;
    -- L'unité compte le stock existant : elle ne change plus une fois du stock reçu.
    if v_unit <> v_row.dispensing_unit
       and exists (select 1 from public.pharmacy_batches b where b.product_id = p_id) then
      raise exception 'Ce produit a déjà été reçu en « % » : son unité ne change plus (créez un autre produit).',
        v_row.dispensing_unit using errcode = '22023';
    end if;
    if not coalesce(p_is_active, true) and v_row.is_active then
      select coalesce(sum(b.quantity_available), 0) into v_stock from public.pharmacy_batches b where b.product_id = p_id;
      if v_stock > 0 then
        raise exception 'Il reste % % en stock : sortez-les avant de désactiver le produit.', v_stock, v_row.dispensing_unit
          using errcode = '22023';
      end if;
    end if;
    update public.pharmacy_products
       set code = v_code, name = v_name, product_type = p_product_type, form = app.optional_text(p_form, 50, 'Forme'),
           strength = app.optional_text(p_strength, 50, 'Dosage'), dispensing_unit = v_unit,
           medication_id = p_medication_id, service_catalog_id = p_service_catalog_id,
           requires_prescription = coalesce(p_requires_prescription, false), minimum_stock = p_minimum_stock,
           maximum_stock = p_maximum_stock, is_active = coalesce(p_is_active, true)
     where id = p_id
    returning * into v_row;
  end if;
  return v_row;
exception
  when unique_violation then
    raise exception 'Ce code de produit ou cet acte du catalogue est déjà utilisé.' using errcode = '23505';
  when foreign_key_violation then
    raise exception 'Choisissez un acte du catalogue des prix de cette organisation.' using errcode = '22023';
end;
$$;
comment on function public.save_pharmacy_product is 'Crée ou modifie un produit de la pharmacie (pharmacy.manage_catalog).';

-- =============================================================================
-- Réception d'une livraison
-- =============================================================================

-- record_pharmacy_receipt : le pharmacien enregistre une livraison :
--   p_lines = [{"product_id", "batch_number", "expiry_date", "quantity", "unit_cost"?}].
-- Un lot déjà connu (même produit, même numéro) est complété, à condition que la péremption soit
-- la même. Un lot déjà périmé n'entre pas en stock.
create or replace function public.record_pharmacy_receipt(
  p_facility_id          uuid,
  p_supplier_name        text,
  p_lines                jsonb,
  p_received_on          date default null,
  p_delivery_note_number text default null,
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
  v_row      public.pharmacy_receipts;
  v_line     jsonb;
  v_product  public.pharmacy_products;
  v_batch    public.pharmacy_batches;
  v_number   text;
  v_expiry   date;
  v_qty      integer;
  v_cost     integer;
  v_supplier text := app.clean_text(p_supplier_name);
  v_seen     text[] := array[]::text[];
begin
  if v_org is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('pharmacy.manage_stock', p_facility_id) then
    raise exception 'Vous n''avez pas le droit d''enregistrer une réception dans cet établissement.' using errcode = '42501';
  end if;

  -- Même réception déjà enregistrée (double clic, réseau coupé) : même résultat, rien de plus.
  if p_request_id is not null then
    select r.* into v_row from public.pharmacy_receipts r where r.organization_id = v_org and r.request_id = p_request_id;
    if found then
      if v_row.received_by <> auth.uid() or v_row.facility_id <> p_facility_id then
        raise exception 'Cette demande a déjà servi pour une autre réception.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;

  v_today := app.org_today(v_org);
  if v_supplier is null or length(v_supplier) > 150 then
    raise exception 'Fournisseur : obligatoire, 150 caractères au plus.' using errcode = '22023';
  end if;
  if p_received_on is not null and (p_received_on > v_today or p_received_on < v_today - 90) then
    raise exception 'Date de réception : aujourd''hui ou dans les 90 derniers jours.' using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Ajoutez au moins un produit reçu.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) > 100 then
    raise exception 'Une réception ne peut pas dépasser 100 lignes.' using errcode = '22023';
  end if;

  insert into public.pharmacy_receipts (organization_id, facility_id, supplier_name, delivery_note_number, received_on,
                                        notes, received_by, request_id)
  values (v_org, p_facility_id, v_supplier, app.optional_text(p_delivery_note_number, 50, 'Numéro du bon de livraison'),
          coalesce(p_received_on, v_today), app.optional_text(p_notes, 500, 'Remarques'), auth.uid(), p_request_id)
  returning * into v_row;

  for v_line in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(v_line) <> 'object' then
      raise exception 'Une ligne de la réception est invalide.' using errcode = '22023';
    end if;
    begin
      select p.* into v_product from public.pharmacy_products p
      where p.id = (v_line ->> 'product_id')::uuid and p.organization_id = v_org;
      v_expiry := (v_line ->> 'expiry_date')::date;
      v_qty := (v_line ->> 'quantity')::integer;
      v_cost := (v_line ->> 'unit_cost')::integer;
    exception when invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format
                   or datetime_field_overflow then
      raise exception 'Une ligne de la réception est invalide.' using errcode = '22023';
    end;
    if v_product.id is null then
      raise exception 'Un produit de la réception est introuvable.' using errcode = '22023';
    end if;
    if not v_product.is_active then
      raise exception 'Le produit « % » n''est plus actif.', v_product.name using errcode = '22023';
    end if;
    v_number := upper(app.clean_text(v_line ->> 'batch_number'));
    if v_number is null or length(v_number) > 50 then
      raise exception 'Numéro de lot obligatoire pour « % » (50 caractères au plus).', v_product.name using errcode = '22023';
    end if;
    if v_expiry is null then
      raise exception 'Date de péremption obligatoire pour « % ».', v_product.name using errcode = '22023';
    end if;
    if v_expiry <= v_today then
      raise exception 'Le lot % de « % » est périmé : il n''entre pas en stock.', v_number, v_product.name
        using errcode = '22023';
    end if;
    if v_expiry > v_today + 3653 then
      raise exception 'Date de péremption invraisemblable pour « % » (plus de 10 ans).', v_product.name
        using errcode = '22023';
    end if;
    if v_qty is null or v_qty not between 1 and 1000000 then
      raise exception 'Quantité reçue invalide pour « % » (1 à 1 000 000 %).', v_product.name, v_product.dispensing_unit
        using errcode = '22023';
    end if;
    if v_cost is not null and v_cost not between 0 and 100000000 then
      raise exception 'Coût d''achat invalide pour « % ».', v_product.name using errcode = '22023';
    end if;
    if (v_product.id::text || '|' || v_number) = any (v_seen) then
      raise exception 'Le lot % de « % » figure deux fois : regroupez les quantités.', v_number, v_product.name
        using errcode = '22023';
    end if;
    v_seen := v_seen || (v_product.id::text || '|' || v_number);

    -- Lot existant ou nouveau (verrouillé dans le déclencheur des mouvements).
    select b.* into v_batch from public.pharmacy_batches b
    where b.facility_id = p_facility_id and b.product_id = v_product.id and b.batch_number = v_number;
    if not found then
      insert into public.pharmacy_batches (organization_id, facility_id, product_id, batch_number, expiry_date)
      values (v_org, p_facility_id, v_product.id, v_number, v_expiry)
      on conflict (facility_id, product_id, batch_number) do nothing
      returning * into v_batch;
      if v_batch.id is null then
        select b.* into v_batch from public.pharmacy_batches b
        where b.facility_id = p_facility_id and b.product_id = v_product.id and b.batch_number = v_number;
      end if;
    end if;
    if v_batch.expiry_date <> v_expiry then
      raise exception 'Le lot % de « % » est déjà en stock avec la péremption du % : vérifiez la date.',
        v_number, v_product.name, to_char(v_batch.expiry_date, 'DD/MM/YYYY') using errcode = '22023';
    end if;

    insert into public.pharmacy_stock_movements (organization_id, facility_id, batch_id, product_id, movement_type,
                                                 quantity, unit_cost, receipt_id, performed_by)
    values (v_org, p_facility_id, v_batch.id, v_product.id, 'RECEIPT', v_qty, v_cost, v_row.id, auth.uid());
    v_product := null;
    v_batch := null;
  end loop;

  perform app.emit_event('pharmacy.receipt_recorded', 'pharmacy_receipt', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
exception when unique_violation then
  -- Deux envois simultanés de la même réception.
  raise exception 'Cette réception vient d''être enregistrée. Rechargez.' using errcode = '40001';
end;
$$;
comment on function public.record_pharmacy_receipt is
  'Enregistre une livraison reçue à la pharmacie : lots, péremptions, quantités (pharmacy.manage_stock).';

-- =============================================================================
-- Sorties pour perte, casse ou péremption
-- =============================================================================

-- record_pharmacy_stock_exit : sort une quantité d'un lot. LOSS (perte) et DAMAGE (casse) avec un
-- motif ; EXPIRY seulement pour un lot périmé, et alors tout le reste du lot par défaut.
create or replace function public.record_pharmacy_stock_exit(
  p_batch_id      uuid,
  p_movement_type text,
  p_quantity      integer default null,
  p_reason        text    default null
)
returns public.pharmacy_stock_movements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch  public.pharmacy_batches;
  v_qty    integer;
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_row    public.pharmacy_stock_movements;
begin
  v_batch := app.lock_pharmacy_batch(p_batch_id, 'pharmacy.manage_stock',
                                     'Vous n''avez pas le droit de sortir du stock dans cet établissement.');
  if p_movement_type is null or p_movement_type not in ('LOSS', 'DAMAGE', 'EXPIRY') then
    raise exception 'Type de sortie : perte, casse ou péremption.' using errcode = '22023';
  end if;
  if p_movement_type = 'EXPIRY' and v_batch.expiry_date > app.org_today(v_batch.organization_id) then
    raise exception 'Ce lot n''est pas encore périmé (péremption le %) : choisissez perte ou casse.',
      to_char(v_batch.expiry_date, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  if p_movement_type in ('LOSS', 'DAMAGE') and v_reason is null then
    raise exception 'Indiquez le motif de la sortie.' using errcode = '22023';
  end if;
  v_qty := coalesce(p_quantity, case when p_movement_type = 'EXPIRY' then v_batch.quantity_available end);
  if v_qty is null or v_qty < 1 then
    raise exception 'Quantité à sortir : au moins 1.' using errcode = '22023';
  end if;
  if v_qty > v_batch.quantity_available then
    raise exception 'Il ne reste que % unité(s) dans ce lot.', v_batch.quantity_available using errcode = '22023';
  end if;

  insert into public.pharmacy_stock_movements (organization_id, facility_id, batch_id, product_id, movement_type,
                                               quantity, reason, performed_by)
  values (v_batch.organization_id, v_batch.facility_id, v_batch.id, v_batch.product_id, p_movement_type, -v_qty,
          coalesce(v_reason, case when p_movement_type = 'EXPIRY' then 'Lot périmé' end), auth.uid())
  returning * into v_row;

  perform app.emit_event('pharmacy.stock_exit_recorded', 'pharmacy_batch', v_batch.id, v_batch.facility_id,
                         jsonb_build_object('movement_id', v_row.id));
  return v_row;
end;
$$;
comment on function public.record_pharmacy_stock_exit is
  'Sort du stock une quantité d''un lot pour perte, casse ou péremption (pharmacy.manage_stock).';

-- =============================================================================
-- Lecture : état du stock par produit
-- =============================================================================

-- pharmacy_stock : un produit par ligne (actifs, et inactifs qui ont encore du stock) avec la
-- quantité utilisable (lots non périmés), la quantité périmée encore en stock, la prochaine
-- péremption et les alertes (sous le minimum ; péremption dans moins de 90 jours).
create or replace function public.pharmacy_stock(p_facility_id uuid)
returns table (
  product_id            uuid,
  code                  varchar,
  name                  varchar,
  product_type          varchar,
  form                  varchar,
  strength              varchar,
  dispensing_unit       varchar,
  requires_prescription boolean,
  is_active             boolean,
  minimum_stock         integer,
  maximum_stock         integer,
  quantity_available    bigint,
  quantity_expired      bigint,
  batch_count           integer,
  next_expiry           date,
  below_minimum         boolean,
  expiring_soon         boolean,
  unit_price            integer,
  insured_price         integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('pharmacy.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au stock de la pharmacie de cet établissement.' using errcode = '42501';
  end if;
  v_today := app.org_today(app.current_organization_id());
  return query
  with s as (
    select b.product_id,
           coalesce(sum(b.quantity_available) filter (where b.expiry_date > v_today), 0)::bigint as usable,
           coalesce(sum(b.quantity_available) filter (where b.expiry_date <= v_today), 0)::bigint as expired,
           count(*) filter (where b.quantity_available > 0)::int as batches,
           min(b.expiry_date) filter (where b.quantity_available > 0 and b.expiry_date > v_today) as next_expiry
    from public.pharmacy_batches b
    where b.facility_id = p_facility_id
    group by b.product_id
  )
  select p.id, p.code, p.name, p.product_type, p.form, p.strength, p.dispensing_unit, p.requires_prescription,
         p.is_active, p.minimum_stock, p.maximum_stock,
         coalesce(s.usable, 0), coalesce(s.expired, 0), coalesce(s.batches, 0), s.next_expiry,
         p.is_active and coalesce(s.usable, 0) < p.minimum_stock,
         s.next_expiry is not null and s.next_expiry <= v_today + app.pharmacy_expiry_alert_days(),
         c.unit_price, c.insured_price
  from public.pharmacy_products p
  left join s on s.product_id = p.id
  left join public.service_catalog c on c.id = p.service_catalog_id
  where p.organization_id = app.current_organization_id()
    and (p.is_active or coalesce(s.usable, 0) + coalesce(s.expired, 0) > 0)
  order by p.name, p.code;
end;
$$;
comment on function public.pharmacy_stock is
  'État du stock de la pharmacie d''un établissement, un produit par ligne, avec les alertes (pharmacy.view).';

-- -----------------------------------------------------------------------------
-- Droits d'exécution
-- -----------------------------------------------------------------------------
revoke all on function
  public.save_pharmacy_product(uuid, text, text, text, text, text, text, uuid, uuid, boolean, integer, integer, boolean,
                               timestamptz),
  public.record_pharmacy_receipt(uuid, text, jsonb, date, text, text, uuid),
  public.record_pharmacy_stock_exit(uuid, text, integer, text),
  public.pharmacy_stock(uuid)
  from public, anon;
grant execute on function
  public.save_pharmacy_product(uuid, text, text, text, text, text, text, uuid, uuid, boolean, integer, integer, boolean,
                               timestamptz),
  public.record_pharmacy_receipt(uuid, text, jsonb, date, text, text, uuid),
  public.record_pharmacy_stock_exit(uuid, text, integer, text),
  public.pharmacy_stock(uuid)
  to authenticated, service_role;
