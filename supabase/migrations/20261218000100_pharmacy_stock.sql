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
  -- Conditionnement d'achat (boîte, carton…) et nombre d'unités de délivrance qu'il contient :
  -- la réception peut se saisir en boîtes, le stock reste compté en unités de délivrance.
  purchase_unit         varchar(30)  check (btrim(purchase_unit) <> ''),
  units_per_purchase_unit integer    not null default 1 check (units_per_purchase_unit between 1 and 100000),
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
  constraint pharmacy_products_medication_only check (medication_id is null or product_type = 'MEDICATION'),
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
  -- Annulation d'une réception mal saisie (cancel_pharmacy_receipt), puis nouvelle saisie.
  cancelled_at         timestamptz,
  cancelled_by         uuid         references public.profiles (id),
  cancel_reason        varchar(300),
  created_at           timestamptz  not null default now(),
  created_by           uuid         default auth.uid(),
  constraint pharmacy_receipts_cancel_coherent
    check (num_nonnulls(cancelled_at, cancelled_by, cancel_reason) in (0, 3)),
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
  -- Motif de la dernière correction du numéro ou de la péremption (correct_pharmacy_batch, audité).
  correction_reason  varchar(300),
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
comment on column public.pharmacy_batches.expiry_date is
  'Dernier jour d''utilisation (« EXP 03/2028 » = 31/03/2028) : le lot est périmé à partir du lendemain.';
create index pharmacy_batches_product_idx on public.pharmacy_batches (product_id, facility_id, expiry_date);

create table public.pharmacy_stock_movements (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid          not null references public.organizations (id),
  facility_id     uuid          not null,
  batch_id        uuid          not null,
  product_id      uuid          not null,
  -- RECEIPT réception ; RECEIPT_CANCEL annulation d'une réception mal saisie ; DISPENSE délivrance
  -- à un patient ; ISSUE_SERVICE sortie vers un service ; RETURN retour en stock ; LOSS perte ;
  -- DAMAGE casse ; EXPIRY péremption ; ADJUSTMENT inventaire.
  movement_type   varchar(20)   not null
                    check (movement_type in ('RECEIPT', 'RECEIPT_CANCEL', 'DISPENSE', 'ISSUE_SERVICE', 'RETURN',
                                             'LOSS', 'DAMAGE', 'EXPIRY', 'ADJUSTMENT')),
  -- Entrée positive, sortie négative.
  quantity        integer       not null check (quantity <> 0 and quantity between -1000000 and 1000000),
  unit_cost       integer       check (unit_cost between 0 and 100000000),
  receipt_id      uuid,
  reason          varchar(300),
  performed_by    uuid          not null references public.profiles (id),
  performed_at    timestamptz   not null default now(),
  request_id      uuid,
  created_at      timestamptz   not null default now(),
  created_by      uuid          default auth.uid(),
  constraint pharmacy_stock_movements_request_unique unique (organization_id, request_id),
  constraint pharmacy_stock_movements_facility_same_org
    foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint pharmacy_stock_movements_batch
    foreign key (batch_id, facility_id, product_id) references public.pharmacy_batches (id, facility_id, product_id),
  constraint pharmacy_stock_movements_receipt
    foreign key (receipt_id, facility_id) references public.pharmacy_receipts (id, facility_id),
  constraint pharmacy_stock_movements_sign check (
    case when movement_type in ('RECEIPT', 'RETURN') then quantity > 0
         when movement_type = 'ADJUSTMENT' then true
         else quantity < 0 end),
  constraint pharmacy_stock_movements_receipt_link
    check ((movement_type in ('RECEIPT', 'RECEIPT_CANCEL')) = (receipt_id is not null)),
  constraint pharmacy_stock_movements_reason
    check (movement_type not in ('LOSS', 'DAMAGE', 'ADJUSTMENT', 'RECEIPT_CANCEL') or btrim(coalesce(reason, '')) <> '')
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
-- (sinon les taux d'assurance de la pharmacie ne s'appliqueraient plus). Un acte PHARMACY ne
-- sert jamais de forfait du bloc, d'accouchement ou d'examen (il ne se facture qu'à la pharmacie).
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
  elsif tg_table_name in ('delivery_forfaits', 'surgical_procedures') then
    if exists (select 1 from public.service_catalog c where c.id = new.service_catalog_id and c.category = 'PHARMACY') then
      raise exception 'Un acte de la catégorie « Pharmacie » ne peut pas servir de forfait.' using errcode = '22023';
    end if;
  elsif new.category <> 'PHARMACY'
        and exists (select 1 from public.pharmacy_products p where p.service_catalog_id = new.id) then
    raise exception 'Cet acte est le prix d''un produit de la pharmacie : il reste dans la catégorie « Pharmacie ».'
      using errcode = '22023';
  elsif new.category = 'PHARMACY'
        and (exists (select 1 from public.delivery_forfaits f where f.service_catalog_id = new.id)
             or exists (select 1 from public.surgical_procedures p where p.service_catalog_id = new.id)) then
    raise exception 'Cet acte sert de forfait (bloc ou accouchement) : il ne peut pas passer dans la catégorie « Pharmacie ».'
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
create trigger check_pharmacy_service before insert or update of service_catalog_id on public.delivery_forfaits
  for each row execute function app.check_pharmacy_product_service();
create trigger check_pharmacy_service before insert or update of service_catalog_id on public.surgical_procedures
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
  v_unit  text;
  v_total bigint;
begin
  select b.* into v_batch from public.pharmacy_batches b where b.id = new.batch_id for update;
  -- Solde = somme des mouvements (juste aussi quand une instruction insère plusieurs mouvements
  -- du même lot : les déclencheurs AFTER voient alors déjà toutes les lignes).
  select coalesce(sum(m.quantity), 0) into v_total from public.pharmacy_stock_movements m where m.batch_id = new.batch_id;
  if v_total < 0 then
    select p.dispensing_unit into v_unit from public.pharmacy_products p where p.id = new.product_id;
    raise exception 'Stock insuffisant dans le lot % : % % disponible(s).', v_batch.batch_number,
      v_batch.quantity_available, v_unit using errcode = '22023';
  end if;
  update public.pharmacy_batches
     set quantity_available = v_total,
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
--   * un mouvement ne se modifie pas (une erreur se corrige par un autre mouvement) ; une
--     réception ne change que pour être annulée (une seule fois) ;
--   * un lot naît vide ; son produit ne change pas ; son numéro et sa péremption ne changent que
--     par correct_pharmacy_batch ; sa quantité disponible est TOUJOURS la somme de ses mouvements
--     et son coût d'achat celui d'une de ses réceptions.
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
  if tg_table_name = 'pharmacy_stock_movements' then
    raise exception 'Un mouvement de stock ne se modifie pas : corrigez-le par un autre mouvement.' using errcode = '22023';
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
  -- pharmacy_batches
  if tg_op = 'INSERT' then
    if new.quantity_available <> 0 then
      raise exception 'Un lot entre en stock par une réception.' using errcode = '22023';
    end if;
    return new;
  end if;
  if new.product_id <> old.product_id or new.facility_id <> old.facility_id or new.organization_id <> old.organization_id then
    raise exception 'Le produit d''un lot ne change pas.' using errcode = '22023';
  end if;
  if (new.batch_number <> old.batch_number or new.expiry_date <> old.expiry_date
      or new.correction_reason is distinct from old.correction_reason)
     and current_setting('sigap.pharmacy_batch_correction', true) is distinct from old.id::text then
    raise exception 'Le numéro et la péremption d''un lot se corrigent par « Corriger le lot », avec un motif.'
      using errcode = '22023';
  end if;
  if new.quantity_available <> old.quantity_available
     and new.quantity_available <> (select coalesce(sum(m.quantity), 0) from public.pharmacy_stock_movements m
                                    where m.batch_id = old.id) then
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
-- Aides : date de péremption, lignes de réception
-- =============================================================================

-- Date de péremption saisie : AAAA-MM-JJ, JJ/MM/AAAA, ou au mois près (AAAA-MM, MM/AAAA) =
-- dernier jour du mois (« EXP 03/2028 » = utilisable jusqu'au 31/03/2028). Null si illisible.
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
-- Produits
-- =============================================================================

-- save_pharmacy_product : crée (p_id vide) ou modifie un produit. Le prix de vente est celui de
-- l'acte relié ; changer ou retirer cet acte ensuite est réservé à ceux qui gèrent les prix.
-- Dès qu'un produit a un prix ou du stock, sa nature (type, forme, dosage, unité, médicament
-- relié) ne change plus : on crée un autre produit (sinon le stock ou le prix changeraient de
-- produit sans bruit).
create or replace function public.save_pharmacy_product(
  p_id                      uuid,
  p_code                    text,
  p_name                    text,
  p_product_type            text,
  p_dispensing_unit         text,
  p_form                    text    default null,
  p_strength                text    default null,
  p_medication_id           uuid    default null,
  p_service_catalog_id      uuid    default null,
  p_requires_prescription   boolean default null,
  p_minimum_stock           integer default 0,
  p_maximum_stock           integer default null,
  p_is_active               boolean default true,
  p_expected_updated_at     timestamptz default null,
  p_purchase_unit           text    default null,
  p_units_per_purchase_unit integer default 1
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
  v_purchase text := app.optional_text(p_purchase_unit, 30, 'Conditionnement d''achat');
  v_rx       boolean;
  v_stock    bigint;
begin
  if v_code is null or v_code !~ '^[A-Z][A-Z0-9_-]*$' or length(v_code) > 30 then
    raise exception 'Code : commence par une lettre ; lettres majuscules, chiffres, tiret ou tiret bas (30 caractères au plus).'
      using errcode = '22023';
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
  if p_medication_id is not null and p_product_type <> 'MEDICATION' then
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
    insert into public.pharmacy_products (organization_id, code, name, product_type, form, strength, dispensing_unit,
                                          medication_id, service_catalog_id, requires_prescription, purchase_unit,
                                          units_per_purchase_unit, minimum_stock, maximum_stock, is_active)
    values (v_org, v_code, v_name, p_product_type, v_form, v_strength, v_unit, p_medication_id, p_service_catalog_id,
            coalesce(p_requires_prescription, v_rx, false), v_purchase, p_units_per_purchase_unit, p_minimum_stock,
            p_maximum_stock, coalesce(p_is_active, true))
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
    if (v_row.service_catalog_id is not null or exists (select 1 from public.pharmacy_batches b where b.product_id = p_id))
       and (p_product_type <> v_row.product_type or v_unit <> v_row.dispensing_unit
            or v_form is distinct from v_row.form or v_strength is distinct from v_row.strength
            or p_medication_id is distinct from v_row.medication_id) then
      raise exception 'Ce produit a déjà un prix ou du stock : son type, sa forme, son dosage, son unité (%) et son médicament ne changent plus (créez un autre produit).',
        v_row.dispensing_unit using errcode = '22023';
    end if;
    if not coalesce(p_is_active, true) and v_row.is_active then
      select coalesce(sum(b.quantity_available), 0) into v_stock from public.pharmacy_batches b where b.product_id = p_id;
      if v_stock > 0 then
        raise exception 'Il reste % %(s) en stock (lots périmés compris) : sortez-les avant de désactiver le produit.',
          v_stock, v_row.dispensing_unit using errcode = '22023';
      end if;
    end if;
    update public.pharmacy_products
       set code = v_code, name = v_name, product_type = p_product_type, form = v_form, strength = v_strength,
           dispensing_unit = v_unit, medication_id = p_medication_id, service_catalog_id = p_service_catalog_id,
           requires_prescription = coalesce(p_requires_prescription,
                                            case when p_medication_id is distinct from v_row.medication_id then v_rx end,
                                            v_row.requires_prescription),
           purchase_unit = v_purchase, units_per_purchase_unit = p_units_per_purchase_unit,
           minimum_stock = p_minimum_stock, maximum_stock = p_maximum_stock, is_active = coalesce(p_is_active, true)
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
-- Réception d'une livraison, et son annulation
-- =============================================================================

-- record_pharmacy_receipt : le pharmacien enregistre une livraison. Chaque ligne :
--   {"product_id", "batch_number", "expiry_date",
--    "quantity" (en unités de délivrance) OU "packs" (en conditionnements d'achat),
--    "unit_cost" (par unité de délivrance) OU "pack_cost" (par conditionnement, ramené à l'unité
--    et arrondi au franc), facultatifs}. Une clé présente mais nulle compte comme absente.
-- Un lot déjà connu (même produit, même numéro) est complété, à condition que la péremption soit
-- la même. Un lot déjà périmé n'entre pas en stock. Les lignes sont traitées dans un ordre fixe
-- (produit, lot) pour que deux réceptions simultanées ne se bloquent pas l'une l'autre.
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
  v_rec      record;
  v_line     jsonb;
  v_label    text;
  v_product  public.pharmacy_products;
  v_batch    public.pharmacy_batches;
  v_product_id uuid;
  v_number   text;
  v_expiry   date;
  v_qty      bigint;
  v_cost     bigint;
  v_supplier text := app.clean_text(p_supplier_name);
  v_seen     text[] := array[]::text[];
begin
  if v_org is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('pharmacy.manage_stock', p_facility_id) then
    raise exception 'Vous n''avez pas le droit d''enregistrer une réception dans cet établissement.' using errcode = '42501';
  end if;

  v_today := app.org_today(v_org);
  if v_supplier is null or length(v_supplier) > 150 then
    raise exception 'Fournisseur : obligatoire, 150 caractères au plus.' using errcode = '22023';
  end if;
  if p_received_on is not null and (p_received_on > v_today or p_received_on < v_today - 90) then
    raise exception 'Date de réception : aujourd''hui ou dans les 90 derniers jours.' using errcode = '22023';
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

  -- Même réception déjà enregistrée (double clic, réseau coupé, deux envois simultanés) : même
  -- résultat, rien de plus. L'index unique sur request_id fait attendre le second envoi.
  insert into public.pharmacy_receipts (organization_id, facility_id, supplier_name, delivery_note_number, received_on,
                                        notes, received_by, request_id)
  values (v_org, p_facility_id, v_supplier, app.optional_text(p_delivery_note_number, 50, 'Numéro du bon de livraison'),
          coalesce(p_received_on, v_today), app.optional_text(p_notes, 500, 'Remarques'), auth.uid(), p_request_id)
  on conflict (organization_id, request_id) do nothing
  returning * into v_row;
  if v_row.id is null then
    select r.* into v_row from public.pharmacy_receipts r where r.organization_id = v_org and r.request_id = p_request_id;
    if v_row.received_by <> auth.uid() or v_row.facility_id <> p_facility_id then
      raise exception 'Cette demande a déjà servi.' using errcode = '22023';
    end if;
    return v_row;
  end if;

  for v_rec in
    select l.value as line, l.n
    from jsonb_array_elements(p_lines) with ordinality as l (value, n)
    order by case when jsonb_typeof(l.value) = 'object'
                       and (l.value ->> 'product_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                  then (l.value ->> 'product_id')::uuid end,
             case when jsonb_typeof(l.value) = 'object' then upper(btrim(l.value ->> 'batch_number')) end, l.n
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
    -- Verrou partagé : une désactivation ou un changement d'unité attend la fin de la réception.
    select p.* into v_product from public.pharmacy_products p
    where p.id = v_product_id and p.organization_id = v_org
    for share;
    if v_product.id is null then
      raise exception '% : produit introuvable.', v_label using errcode = '22023';
    end if;
    v_label := format('Ligne %s (%s)', v_rec.n, v_product.name);
    if not v_product.is_active then
      raise exception '% : ce produit n''est plus actif.', v_label using errcode = '22023';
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

    -- Quantité : en unités de délivrance, ou en conditionnements d'achat convertis.
    if (coalesce(v_line -> 'quantity', 'null'::jsonb) <> 'null'::jsonb)
       = (coalesce(v_line -> 'packs', 'null'::jsonb) <> 'null'::jsonb) then
      raise exception '% : indiquez la quantité reçue, soit en %(s), soit en %(s).', v_label, v_product.dispensing_unit,
        coalesce(v_product.purchase_unit, 'conditionnement') using errcode = '22023';
    end if;
    if coalesce(v_line -> 'packs', 'null'::jsonb) <> 'null'::jsonb then
      v_qty := app.jsonb_int(v_line -> 'packs') * v_product.units_per_purchase_unit;
    else
      v_qty := app.jsonb_int(v_line -> 'quantity');
    end if;
    if v_qty is null or v_qty not between 1 and 1000000 then
      raise exception '% : la quantité reçue doit être un nombre entier de %(s), de 1 à 1 000 000.', v_label,
        v_product.dispensing_unit using errcode = '22023';
    end if;
    if coalesce(v_line -> 'unit_cost', 'null'::jsonb) <> 'null'::jsonb
       and coalesce(v_line -> 'pack_cost', 'null'::jsonb) <> 'null'::jsonb then
      raise exception '% : indiquez le coût par % ou par %, pas les deux.', v_label, v_product.dispensing_unit,
        coalesce(v_product.purchase_unit, 'conditionnement') using errcode = '22023';
    end if;
    v_cost := null;
    if coalesce(v_line -> 'pack_cost', 'null'::jsonb) <> 'null'::jsonb then
      v_cost := round(app.jsonb_int(v_line -> 'pack_cost')::numeric / v_product.units_per_purchase_unit);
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
    insert into public.pharmacy_batches (organization_id, facility_id, product_id, batch_number, expiry_date)
    values (v_org, p_facility_id, v_product.id, v_number, v_expiry)
    on conflict (facility_id, product_id, batch_number) do nothing
    returning * into v_batch;
    if v_batch.id is null then
      select b.* into v_batch from public.pharmacy_batches b
      where b.facility_id = p_facility_id and b.product_id = v_product.id and b.batch_number = v_number;
    end if;
    if v_batch.expiry_date <> v_expiry then
      raise exception '% : le lot % est déjà en stock avec la péremption du %. Vérifiez la date ; si la première saisie était fausse, corrigez le lot.',
        v_label, v_number, to_char(v_batch.expiry_date, 'DD/MM/YYYY') using errcode = '22023';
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
  'Enregistre une livraison reçue à la pharmacie : lots, péremptions, quantités (pharmacy.manage_stock).';

-- cancel_pharmacy_receipt : annule une réception mal saisie (quantité, produit, coût), dans les
-- 7 jours et tant que rien n'a été pris dans ses lots : chaque ligne repart par un mouvement
-- RECEIPT_CANCEL. Le pharmacien saisit ensuite la bonne réception.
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
  if not app.has_permission('pharmacy.manage_stock', v_row.facility_id) then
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
    select m.batch_id, m.product_id, m.quantity, b.batch_number, b.quantity_available, p.dispensing_unit
    from public.pharmacy_stock_movements m
    join public.pharmacy_batches b on b.id = m.batch_id
    join public.pharmacy_products p on p.id = m.product_id
    where m.receipt_id = p_receipt_id and m.movement_type = 'RECEIPT'
    order by m.product_id, b.batch_number
    for update of b
  loop
    if v_m.quantity_available < v_m.quantity then
      raise exception 'Le lot % a déjà servi (% %(s) restant(s) sur % reçu(s)) : la réception ne s''annule plus ; corrigez par une sortie ou à l''inventaire.',
        v_m.batch_number, v_m.quantity_available, v_m.dispensing_unit, v_m.quantity using errcode = '22023';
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
  'Annule une réception mal saisie, dans les 7 jours et si ses lots sont intacts (pharmacy.manage_stock).';

-- correct_pharmacy_batch : corrige le numéro ou la péremption d'un lot mal saisis (motif
-- obligatoire, tracé dans l'audit). Les quantités ne changent pas.
create or replace function public.correct_pharmacy_batch(
  p_batch_id            uuid,
  p_batch_number        text,
  p_expiry_date         text,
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
  v_number text := upper(app.clean_text(p_batch_number));
  v_expiry date := app.parse_expiry_date(p_expiry_date);
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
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
  if v_expiry > app.org_today(v_batch.organization_id) + 3653 then
    raise exception 'Date de péremption invraisemblable (plus de 10 ans).' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez le motif de la correction.' using errcode = '22023';
  end if;
  if v_number = v_batch.batch_number and v_expiry = v_batch.expiry_date then
    raise exception 'Rien à corriger : numéro et péremption sont les mêmes.' using errcode = '22023';
  end if;
  if exists (select 1 from public.pharmacy_batches b
             where b.facility_id = v_batch.facility_id and b.product_id = v_batch.product_id
               and b.batch_number = v_number and b.id <> v_batch.id) then
    raise exception 'Le lot % existe déjà pour ce produit.', v_number using errcode = '22023';
  end if;

  perform set_config('sigap.pharmacy_batch_correction', v_batch.id::text, true);
  update public.pharmacy_batches
     set batch_number = v_number, expiry_date = v_expiry, correction_reason = v_reason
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
  'Corrige le numéro ou la péremption d''un lot mal saisis, avec un motif (pharmacy.manage_stock).';

-- =============================================================================
-- Sorties pour perte, casse ou péremption
-- =============================================================================

-- record_pharmacy_stock_exit : sort une quantité d'un lot. LOSS (perte) et DAMAGE (casse) avec un
-- motif ; EXPIRY seulement pour un lot périmé, et alors tout le reste du lot par défaut.
create or replace function public.record_pharmacy_stock_exit(
  p_batch_id      uuid,
  p_movement_type text,
  p_quantity      integer default null,
  p_reason        text    default null,
  p_request_id    uuid    default null
)
returns public.pharmacy_stock_movements
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_batch  public.pharmacy_batches;
  v_unit   text;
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
      if v_row.performed_by <> auth.uid() or v_row.batch_id <> p_batch_id then
        raise exception 'Cette demande a déjà servi.' using errcode = '22023';
      end if;
      return v_row;
    end if;
  end if;
  select p.dispensing_unit into v_unit from public.pharmacy_products p where p.id = v_batch.product_id;
  if p_movement_type is null or p_movement_type not in ('LOSS', 'DAMAGE', 'EXPIRY') then
    raise exception 'Type de sortie : perte, casse ou péremption.' using errcode = '22023';
  end if;
  if p_movement_type = 'EXPIRY' and v_batch.expiry_date >= app.org_today(v_batch.organization_id) then
    raise exception 'Ce lot n''est pas encore périmé (utilisable jusqu''au %) : choisissez perte ou casse.',
      to_char(v_batch.expiry_date, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  if p_movement_type in ('LOSS', 'DAMAGE') and v_reason is null then
    raise exception 'Indiquez le motif de la sortie.' using errcode = '22023';
  end if;
  if v_batch.quantity_available = 0 then
    raise exception 'Le lot % est déjà vide.', v_batch.batch_number using errcode = '22023';
  end if;
  v_qty := coalesce(p_quantity, case when p_movement_type = 'EXPIRY' then v_batch.quantity_available end);
  if v_qty is null or v_qty < 1 then
    raise exception 'Quantité à sortir : au moins 1.' using errcode = '22023';
  end if;
  if v_qty > v_batch.quantity_available then
    raise exception 'Il ne reste que % %(s) dans le lot %.', v_batch.quantity_available, v_unit, v_batch.batch_number
      using errcode = '22023';
  end if;

  begin
    insert into public.pharmacy_stock_movements (organization_id, facility_id, batch_id, product_id, movement_type,
                                                 quantity, reason, performed_by, request_id)
    values (v_batch.organization_id, v_batch.facility_id, v_batch.id, v_batch.product_id, p_movement_type, -v_qty,
            coalesce(v_reason, case when p_movement_type = 'EXPIRY' then 'Lot périmé' end), auth.uid(), p_request_id)
    returning * into v_row;
  exception when unique_violation then
    -- Même demande envoyée en même temps pour un autre lot.
    raise exception 'Cette demande a déjà servi.' using errcode = '22023';
  end;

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
-- quantité utilisable (lots non périmés : péremption aujourd'hui ou plus tard), la quantité
-- périmée encore en stock, la prochaine péremption et les alertes (sous le minimum ; au-dessus
-- du maximum ; péremption dans moins de 90 jours ; lots périmés à sortir) et la valeur du stock
-- utilisable au coût d'achat.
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
  usable_batch_count    integer,
  next_expiry           date,
  below_minimum         boolean,
  above_maximum         boolean,
  expiring_soon         boolean,
  has_expired_stock     boolean,
  stock_value           bigint,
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
           coalesce(sum(b.quantity_available) filter (where b.expiry_date >= v_today), 0)::bigint as usable,
           coalesce(sum(b.quantity_available) filter (where b.expiry_date < v_today), 0)::bigint as expired,
           count(*) filter (where b.quantity_available > 0 and b.expiry_date >= v_today)::int as batches,
           min(b.expiry_date) filter (where b.quantity_available > 0 and b.expiry_date >= v_today) as next_expiry,
           coalesce(sum(b.quantity_available::bigint * coalesce(b.unit_cost, 0))
                      filter (where b.expiry_date >= v_today), 0)::bigint as value
    from public.pharmacy_batches b
    where b.facility_id = p_facility_id
    group by b.product_id
  )
  select p.id, p.code, p.name, p.product_type, p.form, p.strength, p.dispensing_unit, p.requires_prescription,
         p.is_active, p.minimum_stock, p.maximum_stock,
         coalesce(s.usable, 0), coalesce(s.expired, 0), coalesce(s.batches, 0), s.next_expiry,
         p.is_active and coalesce(s.usable, 0) < p.minimum_stock,
         p.maximum_stock is not null and coalesce(s.usable, 0) > p.maximum_stock,
         s.next_expiry is not null and s.next_expiry <= v_today + app.pharmacy_expiry_alert_days(),
         coalesce(s.expired, 0) > 0,
         coalesce(s.value, 0),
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
                               timestamptz, text, integer),
  public.record_pharmacy_receipt(uuid, text, jsonb, date, text, text, uuid),
  public.cancel_pharmacy_receipt(uuid, text),
  public.correct_pharmacy_batch(uuid, text, text, text, timestamptz),
  public.record_pharmacy_stock_exit(uuid, text, integer, text, uuid),
  public.pharmacy_stock(uuid)
  from public, anon;
grant execute on function
  public.save_pharmacy_product(uuid, text, text, text, text, text, text, uuid, uuid, boolean, integer, integer, boolean,
                               timestamptz, text, integer),
  public.record_pharmacy_receipt(uuid, text, jsonb, date, text, text, uuid),
  public.cancel_pharmacy_receipt(uuid, text),
  public.correct_pharmacy_batch(uuid, text, text, text, timestamptz),
  public.record_pharmacy_stock_exit(uuid, text, integer, text, uuid),
  public.pharmacy_stock(uuid)
  to authenticated, service_role;
