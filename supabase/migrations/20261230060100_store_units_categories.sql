-- =============================================================================
-- Paramètres du magasin, suite : unités et conditionnements, catégories
-- =============================================================================
--   * store_units : liste des unités et des conditionnements de l'organisation ;
--   * store_item_units : ce que contient un carton, une boîte… POUR UN ARTICLE. Une valeur ne se
--     modifie pas : elle se ferme et une nouvelle s'ouvre. Les entrées, sorties et demandes déjà
--     faites gardent leurs quantités, écrites dans l'unité de l'article ;
--   * store_categories : catégories et sous-catégories, médicales et non médicales séparées.
--     Elles remplacent la liste figée des fournitures ; les catégories médicales suivent celles de
--     la pharmacie, qui restent la référence des autres modules ;
--   * le stock se compte toujours, en entiers, dans l'unité de l'article (unit_label). Les autres
--     unités ne servent qu'à compter à la saisie ;
--   * le magasinier règle les fournitures (store.manage_settings), le pharmacien les produits
--     médicaux (pharmacy.manage_catalog).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Listes
-- -----------------------------------------------------------------------------
create table public.store_units (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  name            varchar(30)  not null check (btrim(name) <> ''),
  description     varchar(300),
  is_active       boolean      not null default true,
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid
);
comment on table public.store_units is
  'Unités et conditionnements proposés sur les fiches (pièce, boîte, carton…). Le nom est recopié sur les fiches, les demandes et les commandes.';
create unique index store_units_name_unique on public.store_units (organization_id, app.normalize_text(name));

create table public.store_categories (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid         not null references public.organizations (id),
  kind             varchar(10)  not null check (kind in ('MEDICAL', 'GENERAL')),
  -- Deux niveaux : catégorie (sans parent) et sous-catégorie.
  parent_id        uuid,
  -- Catégorie de la pharmacie que celle-ci représente : elle ne se modifie pas.
  product_category varchar(20)  check (product_category in ('MEDICATION', 'MEDICAL_DEVICE', 'CONSUMABLE', 'REAGENT', 'LAB_PRODUCT', 'OTHER')),
  code             varchar(12)  not null check (code ~ '^[A-Z0-9][A-Z0-9_-]*$'),
  name             varchar(100) not null check (btrim(name) <> ''),
  description      varchar(300),
  is_active        boolean      not null default true,
  created_at       timestamptz  not null default now(),
  created_by       uuid         default auth.uid(),
  updated_at       timestamptz  not null default now(),
  updated_by       uuid,
  constraint store_categories_same_org unique (id, organization_id),
  constraint store_categories_same_kind unique (id, organization_id, kind),
  constraint store_categories_code_unique unique (organization_id, code),
  constraint store_categories_product_unique unique (organization_id, product_category),
  constraint store_categories_medical_root check ((product_category is not null) = (kind = 'MEDICAL' and parent_id is null)),
  constraint store_categories_parent foreign key (parent_id, organization_id, kind) references public.store_categories (id, organization_id, kind)
);
comment on table public.store_categories is 'Catégories et sous-catégories des articles du magasin.';
create unique index store_categories_name_unique
  on public.store_categories (organization_id, kind, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), app.normalize_text(name));
create index store_categories_parent_idx on public.store_categories (parent_id);

create table public.store_item_units (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid        not null references public.organizations (id),
  item_id         uuid        not null,
  unit_label      varchar(30) not null check (btrim(unit_label) <> ''),
  -- Unité de l'article à ce moment-là.
  stock_unit      varchar(30) not null check (btrim(stock_unit) <> ''),
  -- 1 carton = 1000 gants (units) ; si smaller, l'inverse : 1 flacon = 500 millilitres.
  units           integer     not null check (units between 1 and 100000),
  smaller         boolean     not null default false,
  valid_from      timestamptz not null default now(),
  valid_to        timestamptz,
  replaces_id     uuid        unique references public.store_item_units (id),
  created_at      timestamptz not null default now(),
  created_by      uuid        default auth.uid(),
  constraint store_item_units_item foreign key (item_id, organization_id) references public.store_items (id, organization_id),
  constraint store_item_units_period check (valid_to >= valid_from)
);
comment on table public.store_item_units is
  'Équivalences propres à un article, avec leur période : une valeur changée ferme la ligne et en ouvre une autre.';
create unique index store_item_units_open on public.store_item_units (item_id, app.normalize_text(unit_label)) where valid_to is null;
create index store_item_units_item_idx on public.store_item_units (item_id);

alter table public.store_items
  add column category_id uuid,
  add column issue_unit varchar(30),
  add column consumption_unit varchar(30);
comment on column public.store_items.unit_label is 'Unité de stock : le stock se compte dedans, en entiers.';
comment on column public.store_items.purchase_unit is 'Unité d''achat ; vide : l''unité de stock. Son contenu est units_per_purchase_unit.';
comment on column public.store_items.issue_unit is 'Unité de distribution proposée aux demandes et aux remises ; vide : l''unité de stock.';
comment on column public.store_items.consumption_unit is 'Unité de consommation, plus petite que l''unité de stock (millilitre d''un flacon) ; vide : l''unité de stock.';

-- Ce qui a été compté : « 3 cartons de 1000 ». La quantité, elle, est toujours en unités de stock.
alter table public.store_lots
  add column counted_unit varchar(30),
  add column counted_factor integer check (counted_factor between 1 and 100000),
  add constraint store_lots_counted check ((counted_unit is null) = (counted_factor is null));
alter table public.store_request_items
  add column asked_unit varchar(30),
  add column asked_factor integer check (asked_factor between 1 and 100000),
  add constraint store_request_items_asked check ((asked_unit is null) = (asked_factor is null));
comment on column public.store_lots.counted_unit is 'Unité dans laquelle l''entrée a été comptée, et son contenu ce jour-là ; vide : l''unité de stock.';
comment on column public.store_request_items.asked_unit is 'Unité dans laquelle la demande a été faite, et son contenu ce jour-là ; vide : l''unité de stock.';

-- =============================================================================
-- Outils internes
-- =============================================================================
create or replace function app.store_unit_uses(p_organization_id uuid, p_name text)
returns bigint
language sql
stable
set search_path = ''
as $$
  select count(*) from public.store_items i
  where i.organization_id = p_organization_id
    and (app.normalize_text(p_name) in (app.normalize_text(i.unit_label), app.normalize_text(i.purchase_unit), app.normalize_text(i.issue_unit), app.normalize_text(i.consumption_unit))
         or exists (select 1 from public.store_item_units u where u.item_id = i.id and app.normalize_text(u.unit_label) = app.normalize_text(p_name)))
$$;

-- Le nom tel qu'il est écrit dans la liste. Une unité désactivée reste sur la fiche qui l'a déjà.
create or replace function app.store_unit_name(p_organization_id uuid, p_name text, p_current text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_row public.store_units;
begin
  if p_name is null or p_name = p_current then
    return p_name;
  end if;
  select u.* into v_row from public.store_units u
  where u.organization_id = p_organization_id and app.normalize_text(u.name) = app.normalize_text(p_name) for share;
  if v_row.id is null then
    raise exception 'L''unité « % » n''est pas dans la liste. Ajoutez-la d''abord dans « Unités et conditionnements ».', p_name using errcode = '22023';
  end if;
  if not v_row.is_active then
    raise exception 'L''unité « % » est désactivée. Choisissez-en une autre.', v_row.name using errcode = '22023';
  end if;
  return v_row.name;
end;
$$;

create or replace function app.check_store_item_category(p_organization_id uuid, p_kind text, p_category_id uuid, p_current uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_row public.store_categories;
begin
  select c.* into v_row from public.store_categories c where c.id = p_category_id and c.organization_id = p_organization_id for share;
  if v_row.id is null or v_row.kind <> p_kind then
    raise exception 'Choisissez la catégorie de l''article.' using errcode = '22023';
  end if;
  if not v_row.is_active and p_category_id is distinct from p_current then
    raise exception 'La catégorie « % » est désactivée. Choisissez-en une autre.', v_row.name using errcode = '22023';
  end if;
end;
$$;

create or replace function app.store_unit_text(p_row jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'label', (select i.name from public.store_items i where i.id = (p_row ->> 'item_id')::uuid) || ' · ' || (p_row ->> 'unit_label'),
    'equivalence', case when (p_row ->> 'smaller')::boolean then format('1 %s = %s %s', p_row ->> 'stock_unit', p_row ->> 'units', p_row ->> 'unit_label')
                        else format('1 %s = %s %s', p_row ->> 'unit_label', p_row ->> 'units', p_row ->> 'stock_unit') end)
$$;

create or replace function app.store_units_json(p_item_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('unit', u.unit_label, 'units', u.units, 'smaller', u.smaller) order by u.smaller, u.units desc, u.unit_label), '[]'::jsonb)
  from public.store_item_units u where u.item_id = p_item_id and u.valid_to is null
$$;

-- Écrit l'équivalence d'un article ; ne fait rien si elle n'a pas changé.
create or replace function app.set_store_item_unit(p_item public.store_items, p_unit text, p_units integer, p_smaller boolean)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_old public.store_item_units;
begin
  select u.* into v_old from public.store_item_units u
  where u.item_id = p_item.id and u.valid_to is null and app.normalize_text(u.unit_label) = app.normalize_text(p_unit) for update;
  if v_old.id is not null and (v_old.units, v_old.smaller, v_old.stock_unit) = (p_units, p_smaller, p_item.unit_label) then
    return;
  end if;
  update public.store_item_units set valid_to = now() where id = v_old.id;
  insert into public.store_item_units (organization_id, item_id, unit_label, stock_unit, units, smaller, replaces_id)
  values (p_item.organization_id, p_item.id, p_unit, p_item.unit_label, p_units, p_smaller, v_old.id);
end;
$$;

-- Une ligne comptée dans une autre unité que celle de l'article. « units_per_unit » est le contenu que la personne
-- avait à l'écran : s'il a changé entre-temps, rien n'est enregistré.
create or replace function app.store_counted(p_item public.store_items, p_line jsonb, p_label text, out unit varchar, out factor integer)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_name text := app.json_text(p_line, 'unit', 30, p_label || ' : unité');
begin
  factor := 1;
  if coalesce(p_line -> 'packs', 'null'::jsonb) <> 'null'::jsonb then
    if v_name is not null then
      raise exception '% : indiquez l''unité comptée une seule fois.', p_label using errcode = '22023';
    end if;
    factor := p_item.units_per_purchase_unit;
    unit := p_item.purchase_unit;
  -- Fiches d'avant : un conditionnement peut porter le nom de l'unité (« 1 seringue = 10 seringues ») ; son contenu le distingue.
  elsif v_name is not null and (app.normalize_text(v_name) <> app.normalize_text(p_item.unit_label)
                                or coalesce(p_line -> 'units_per_unit', '1'::jsonb) not in ('1'::jsonb, 'null'::jsonb)) then
    select u.unit_label, u.units into unit, factor from public.store_item_units u
    where u.item_id = p_item.id and u.valid_to is null and not u.smaller and app.normalize_text(u.unit_label) = app.normalize_text(v_name);
    if unit is null then
      raise exception '% : cet article ne se compte pas en « % ». Rechargez la page.', p_label, v_name using errcode = '22023';
    end if;
  end if;
  if coalesce(p_line -> 'units_per_unit', 'null'::jsonb) <> 'null'::jsonb and app.jsonb_int(p_line -> 'units_per_unit') is distinct from factor then
    raise exception '% : le contenu de « % » a changé entre-temps (maintenant % %). Rechargez la page.', p_label, coalesce(unit, p_item.unit_label), factor, p_item.unit_label
      using errcode = '22023';
  end if;
end;
$$;

-- Demande d'achat ou commande en cours : la livraison attendue est comptée dans l'unité de l'article.
create or replace function app.store_item_on_order(p_item_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.purchase_request_items i join public.purchase_requests r on r.id = i.purchase_request_id
                 where i.store_item_id = p_item_id and r.status not in ('REFUSED', 'CANCELLED', 'CLOSED'))
      or exists (select 1 from public.purchase_order_items i join public.purchase_orders o on o.id = i.purchase_order_id
                 where i.store_item_id = p_item_id and o.status not in ('REFUSED', 'CANCELLED', 'CLOSED'));
$$;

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
    when 'store_items' then array['name', 'category_id', 'unit_label', 'purchase_unit', 'units_per_purchase_unit', 'issue_unit', 'consumption_unit',
                                  'critical_level', 'maximum_level', 'notes', 'status', 'status_reason', 'updated_at', 'updated_by']
    when 'store_locations' then array['parent_id', 'level', 'code', 'full_code', 'name', 'description', 'is_active', 'updated_at', 'updated_by']
    when 'store_code_rules' then array['prefix', 'digits', 'separator', 'updated_at', 'updated_by']
    when 'store_units' then array['name', 'description', 'is_active', 'updated_at', 'updated_by']
    when 'store_categories' then array['parent_id', 'code', 'name', 'description', 'is_active', 'updated_at', 'updated_by']
    -- Une équivalence se ferme une fois ; la nouvelle valeur est une nouvelle ligne.
    when 'store_item_units' then case when to_jsonb(old) ->> 'valid_to' is null then array['valid_to'] end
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
            or exists (select 1 from public.store_request_items i where i.item_id = old.id)
            or app.store_item_on_order(old.id)) then
      raise exception '« % » a déjà des mouvements, des demandes ou une commande en cours : son unité ne change plus. Retirez cet article et créez-en un autre.', old.name
        using errcode = '22023';
    end if;
  elsif tg_table_name = 'store_units' then
    -- Le nom est recopié sur les fiches, les demandes et les commandes : utilisé, il ne change plus de sens.
    if app.normalize_text(new.name) <> app.normalize_text(old.name) and app.store_unit_uses(old.organization_id, old.name) > 0 then
      raise exception 'L''unité « % » est utilisée par des articles : son nom ne change plus. Désactivez-la et créez-en une autre.', old.name using errcode = '22023';
    end if;
  elsif tg_table_name = 'store_locations' then
    if (new.parent_id, new.level, new.code) is distinct from (old.parent_id, old.level, old.code)
       and (exists (select 1 from public.store_locations l where l.parent_id = old.id)
            or exists (select 1 from public.store_movements m where m.location_id = old.id)) then
      raise exception 'L''emplacement % a déjà servi : son code, son type et sa place ne changent plus.', old.full_code using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Listes de départ d'une organisation
-- -----------------------------------------------------------------------------
create or replace function app.create_store_lists(p_organization_id uuid)
returns void
language sql
set search_path = ''
as $$
  insert into public.store_units (organization_id, name)
  select p_organization_id, n from unnest(array['pièce', 'unité', 'boîte', 'paquet', 'carton', 'flacon', 'ampoule', 'comprimé', 'gélule', 'sachet', 'litre', 'millilitre',
                                                'kilogramme', 'gramme', 'rouleau', 'paire', 'ramette', 'bidon']) n;
  insert into public.store_categories (organization_id, kind, product_category, code, name)
  select p_organization_id, v.kind, v.product_category, v.code, v.name
  from (values ('MEDICAL', 'MEDICATION',     'MED',  'Médicaments'),
               ('MEDICAL', 'MEDICAL_DEVICE', 'DIS',  'Dispositifs médicaux'),
               ('MEDICAL', 'CONSUMABLE',     'CONS', 'Consommables médicaux'),
               ('MEDICAL', 'REAGENT',        'REA',  'Réactifs'),
               ('MEDICAL', 'LAB_PRODUCT',    'LAB',  'Produits de laboratoire'),
               ('MEDICAL', 'OTHER',          'SAN',  'Autres produits de santé'),
               ('GENERAL', null,             'BUR',  'Fournitures et consommables de bureau'),
               ('GENERAL', null,             'INF',  'Fournitures et consommables informatiques'),
               ('GENERAL', null,             'ENT',  'Produits d''entretien et d''hygiène'),
               ('GENERAL', null,             'MAT',  'Petits matériels, outillages et pièces de rechange'),
               ('GENERAL', null,             'LIN',  'Linge'),
               ('GENERAL', null,             'AUT',  'Autres fournitures')) as v (kind, product_category, code, name);
$$;

create or replace function app.organization_store_lists()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.create_store_lists(new.id);
  return null;
end;
$$;
create trigger store_lists after insert on public.organizations
  for each row execute function app.organization_store_lists();

-- -----------------------------------------------------------------------------
-- Reprise : unités et catégories déjà sur les fiches
-- -----------------------------------------------------------------------------
select app.create_store_lists(o.id) from public.organizations o;

insert into public.store_units (organization_id, name)
select distinct on (x.organization_id, app.normalize_text(x.name)) x.organization_id, x.name
from (select i.organization_id, i.unit_label as name from public.store_items i
      union all select i.organization_id, i.purchase_unit from public.store_items i where i.purchase_unit is not null) x
order by x.organization_id, app.normalize_text(x.name), x.name
on conflict do nothing;

-- La reprise n'est pas une modification des fiches : ni date ni auteur ne changent, rien ne s'écrit au journal.
alter table public.store_items disable trigger user;
update public.store_items i set category_id = c.id
from public.store_categories c
where c.organization_id = i.organization_id and c.parent_id is null
  and case when i.kind = 'MEDICAL' then c.product_category = (select p.category from public.pharmacy_products p where p.id = i.product_id)
           else c.kind = 'GENERAL' and c.code = case i.category when 'CLEANING' then 'ENT' when 'OFFICE' then 'BUR' when 'IT' then 'INF' when 'LINEN' then 'LIN'
                                                               when 'MAINTENANCE' then 'MAT' else 'AUT' end end;
alter table public.store_items enable trigger user;

insert into public.store_item_units (organization_id, item_id, unit_label, stock_unit, units, valid_from)
select i.organization_id, i.id, i.purchase_unit, i.unit_label, i.units_per_purchase_unit, i.created_at
from public.store_items i
where i.purchase_unit is not null and (app.normalize_text(i.purchase_unit) <> app.normalize_text(i.unit_label) or i.units_per_purchase_unit <> 1);

-- La fonction save_store_item lisait cette colonne ; elle est refaite plus bas.
drop function public.save_store_item(uuid, text, text, text, integer, integer, text, integer, text, text, text, timestamptz);
drop function public.store_stock(uuid);
drop function public.store_availability(uuid, text);
alter table public.store_items
  drop constraint store_items_kind,
  drop column category,
  alter column category_id set not null,
  add constraint store_items_kind check ((kind = 'MEDICAL') = (product_id is not null)),
  add constraint store_items_category foreign key (category_id, organization_id, kind) references public.store_categories (id, organization_id, kind);
create index store_items_category_idx on public.store_items (category_id);

-- -----------------------------------------------------------------------------
-- Fiches : la catégorie et les équivalences suivent, quel que soit le chemin
-- -----------------------------------------------------------------------------
create or replace function app.prepare_store_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_root uuid;
begin
  if new.kind = 'MEDICAL' then
    -- Une sous-catégorie choisie par le pharmacien reste tant que la catégorie du produit ne change pas.
    select c.id into v_root from public.store_categories c join public.pharmacy_products p on p.id = new.product_id and p.category = c.product_category
    where c.organization_id = new.organization_id;
    if new.category_id is null or not exists (select 1 from public.store_categories c where c.id = new.category_id and v_root in (c.id, c.parent_id)) then
      new.category_id := v_root;
    end if;
  end if;
  if tg_op = 'UPDATE' and new.kind = 'MEDICAL' and app.normalize_text(new.unit_label) <> app.normalize_text(old.unit_label) then
    -- La fiche du produit ne dit rien des autres unités : elles étaient définies par rapport à l'ancienne.
    if new.issue_unit is not distinct from old.issue_unit then new.issue_unit := null; end if;
    if new.consumption_unit is not distinct from old.consumption_unit then new.consumption_unit := null; end if;
  end if;
  -- Devenue le conditionnement d'achat (fiche du produit), une unité n'est plus une fraction de l'unité de stock.
  if app.normalize_text(new.consumption_unit) = app.normalize_text(new.purchase_unit) then new.consumption_unit := null; end if;
  return new;
end;
$$;
create trigger b_prepare before insert or update on public.store_items
  for each row execute function app.prepare_store_item();

create or replace function app.sync_store_item_units()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Une unité désactivée ne se choisit plus ; une fiche qui l'avait la garde.
  if exists (select 1 from public.store_units u join unnest(array[new.unit_label, new.purchase_unit]) n on app.normalize_text(n) = app.normalize_text(u.name)
             where u.organization_id = new.organization_id and not u.is_active
               and (tg_op = 'INSERT' or app.normalize_text(u.name) not in (app.normalize_text(old.unit_label), app.normalize_text(old.purchase_unit)))) then
    raise exception 'Cette unité est désactivée. Choisissez-en une autre, ou remettez-la en service dans « Unités et conditionnements ».' using errcode = '22023';
  end if;
  -- Une unité écrite par le pharmacien sur la fiche d'un produit s'ajoute à la liste.
  insert into public.store_units (organization_id, name)
  select new.organization_id, n from unnest(array[new.unit_label, new.purchase_unit]) n where n is not null
  on conflict do nothing;
  if tg_op = 'UPDATE' then
    if app.normalize_text(new.unit_label) <> app.normalize_text(old.unit_label) then
      update public.store_item_units set valid_to = now() where item_id = new.id and valid_to is null;
    elsif new.kind = 'MEDICAL' and app.normalize_text(new.purchase_unit) <> app.normalize_text(old.purchase_unit)
          and app.normalize_text(old.purchase_unit) <> app.normalize_text(new.issue_unit) then
      -- Le conditionnement remplacé sur la fiche du produit ne sert plus.
      update public.store_item_units set valid_to = now()
      where item_id = new.id and valid_to is null and app.normalize_text(unit_label) = app.normalize_text(old.purchase_unit);
    end if;
  end if;
  if new.purchase_unit is not null
     and (app.normalize_text(new.purchase_unit) <> app.normalize_text(new.unit_label) or new.units_per_purchase_unit <> 1) then
    perform app.set_store_item_unit(new, new.purchase_unit, new.units_per_purchase_unit, false);
  end if;
  return null;
end;
$$;
create trigger sync_units_insert after insert on public.store_items
  for each row execute function app.sync_store_item_units();
create trigger sync_units_update after update on public.store_items
  for each row when ((new.unit_label, new.purchase_unit, new.units_per_purchase_unit) is distinct from (old.unit_label, old.purchase_unit, old.units_per_purchase_unit))
  execute function app.sync_store_item_units();

-- La catégorie du produit fait partie de ce que le magasin suit.
drop trigger sync_store_item_update on public.pharmacy_products;
create trigger sync_store_item_update after update on public.pharmacy_products
  for each row when ((new.name, new.category, new.dispensing_unit, new.purchase_unit, new.units_per_purchase_unit, new.status, new.status_reason)
                     is distinct from (old.name, old.category, old.dispensing_unit, old.purchase_unit, old.units_per_purchase_unit, old.status, old.status_reason))
  execute function app.sync_store_item();

-- -----------------------------------------------------------------------------
-- Journal, verrous, lecture
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['store_units', 'store_categories', 'store_item_units'] loop
    execute format('create trigger set_created_by before insert on public.%I for each row execute function app.set_created_by()', t);
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(''store'')', t);
    execute format('create trigger guard_change before update or delete on public.%I for each row execute function app.guard_store()', t);
    execute format('create trigger guard_truncate before truncate on public.%I for each statement execute function app.guard_store()', t);
    if t <> 'store_item_units' then
      execute format('create trigger set_updated_at before update on public.%I for each row execute function app.set_updated_at()', t);
    end if;
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate, references, trigger on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated
                      using (organization_id = (select app.current_organization_id())
                             and ((select app.has_permission(''store.view'')) or (select app.has_permission(''pharmacy.view''))))', t || '_select', t);
  end loop;
end;
$$;
create trigger a_capitalize before insert or update on public.store_categories
  for each row execute function app.capitalize_columns('name');
drop index public.audit_logs_store_settings_idx;
create index audit_logs_store_settings_idx on public.audit_logs (organization_id, occurred_at desc)
  where table_name in ('store_locations', 'store_code_rules', 'store_item_locations', 'services', 'store_items', 'store_units', 'store_categories', 'store_item_units');

-- =============================================================================
-- Régler les listes
-- =============================================================================
-- p_kind vide : les unités, communes au magasin et à la pharmacie.
create or replace function app.check_store_list_right(p_kind text default null)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
begin
  if auth.uid() is null or app.current_organization_id() is null
     or not ((p_kind is distinct from 'MEDICAL' and app.has_permission('store.manage_settings'))
             or (p_kind is distinct from 'GENERAL' and app.has_permission('pharmacy.manage_catalog'))) then
    raise exception '%', case p_kind when 'MEDICAL' then 'Les unités et les catégories des produits médicaux sont réglées par le pharmacien.'
                                     when 'GENERAL' then 'Les unités et les catégories des fournitures sont réglées par le magasinier.'
                                     else 'Vous n''avez pas le droit de régler les unités du magasin.' end using errcode = '42501';
  end if;
  return app.current_organization_id();
end;
$$;

create or replace function public.save_store_unit(p_id uuid, p_name text, p_description text default null, p_expected_updated_at timestamptz default null)
returns public.store_units
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org  uuid := app.check_store_list_right();
  v_name text := app.optional_text(p_name, 30, 'Nom de l''unité');
  v_desc text := app.optional_text(p_description, 300, 'Description');
  v_row  public.store_units;
begin
  if v_name is null then
    raise exception 'Donnez un nom à cette unité (boîte, carton, flacon…).' using errcode = '22023';
  end if;
  -- « Carton » devient « carton » ; un sigle (UI, mL) reste tel quel.
  if v_name ~ '^[[:upper:]][[:lower:]]' then
    v_name := lower(left(v_name, 1)) || substr(v_name, 2);
  end if;
  if p_id is null then
    insert into public.store_units (organization_id, name, description) values (v_org, v_name, v_desc) returning * into v_row;
    return v_row;
  end if;
  select u.* into v_row from public.store_units u where u.id = p_id and u.organization_id = v_org for update;
  if v_row.id is null then
    raise exception 'Cette unité est introuvable.' using errcode = 'P0002';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette unité a été modifiée entre-temps. Rechargez la page.' using errcode = '40001';
  end if;
  update public.store_units set name = v_name, description = v_desc where id = p_id returning * into v_row;
  return v_row;
exception when unique_violation then
  raise exception 'Une unité porte déjà ce nom.' using errcode = '23505';
end;
$$;
comment on function public.save_store_unit is 'Crée ou modifie une unité de la liste (store.manage_settings ou pharmacy.manage_catalog).';

create or replace function public.set_store_unit_active(p_id uuid, p_active boolean, p_reason text, p_expected_updated_at timestamptz)
returns public.store_units
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.check_store_list_right();
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_row    public.store_units;
begin
  select u.* into v_row from public.store_units u where u.id = p_id and u.organization_id = v_org for update;
  if v_row.id is null then
    raise exception 'Cette unité est introuvable.' using errcode = 'P0002';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at or p_active is null or p_active = v_row.is_active then
    raise exception 'Cette unité a été modifiée entre-temps. Rechargez la page.' using errcode = '40001';
  end if;
  if not p_active and v_reason is null then
    raise exception 'Indiquez pourquoi cette unité est désactivée.' using errcode = '22023';
  end if;
  perform app.set_audit_reason(v_reason);
  update public.store_units set is_active = p_active where id = p_id returning * into v_row;
  perform app.set_audit_reason(null);
  return v_row;
end;
$$;
comment on function public.set_store_unit_active is 'Désactive une unité (elle reste sur les fiches qui l''ont déjà), ou la remet en service.';

create or replace function public.save_store_category(
  p_id                  uuid,
  p_kind                text,
  p_parent_id           uuid,
  p_code                text,
  p_name                text,
  p_description         text default null,
  p_expected_updated_at timestamptz default null
)
returns public.store_categories
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid;
  v_name   text := app.optional_text(p_name, 100, 'Nom de la catégorie');
  v_desc   text := app.optional_text(p_description, 300, 'Description');
  v_code   text := upper(app.optional_text(p_code, 12, 'Code'));
  v_row    public.store_categories;
  v_parent public.store_categories;
  v_base   text;
  v_n      integer := 0;
begin
  if p_kind is null or p_kind not in ('MEDICAL', 'GENERAL') then
    raise exception 'Une catégorie est médicale ou non médicale.' using errcode = '22023';
  end if;
  v_org := app.check_store_list_right(p_kind);
  if v_name is null then
    raise exception 'Donnez un nom à cette catégorie.' using errcode = '22023';
  end if;
  -- Les codes proposés et les contrôles de parent se suivent.
  perform pg_advisory_xact_lock(hashtextextended('store_categories:' || v_org::text, 0));
  if p_id is not null then
    select c.* into v_row from public.store_categories c where c.id = p_id and c.organization_id = v_org and c.kind = p_kind for update;
    if v_row.id is null then
      raise exception 'Cette catégorie est introuvable.' using errcode = 'P0002';
    end if;
    if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
      raise exception 'Cette catégorie a été modifiée entre-temps. Rechargez la page.' using errcode = '40001';
    end if;
    if v_row.product_category is not null then
      raise exception 'Cette catégorie est celle de la pharmacie : elle ne se modifie pas. Ajoutez-lui des sous-catégories.' using errcode = '22023';
    end if;
    if (p_parent_id is null) <> (v_row.parent_id is null) or (p_kind = 'MEDICAL' and p_parent_id <> v_row.parent_id) then
      raise exception '%', case when p_kind = 'MEDICAL' then 'Une sous-catégorie médicale reste dans sa catégorie.'
                                else 'Une catégorie reste une catégorie, une sous-catégorie reste une sous-catégorie.' end using errcode = '22023';
    end if;
  elsif p_kind = 'MEDICAL' and p_parent_id is null then
    raise exception 'Les catégories médicales sont celles de la pharmacie. Choisissez celle où ajouter une sous-catégorie.' using errcode = '22023';
  end if;
  if p_parent_id is not null then
    select c.* into v_parent from public.store_categories c where c.id = p_parent_id and c.organization_id = v_org and c.kind = p_kind and c.parent_id is null;
    if v_parent.id is null then
      raise exception 'Choisissez la catégorie qui la contient.' using errcode = '22023';
    end if;
    if not v_parent.is_active and p_parent_id is distinct from v_row.parent_id then
      raise exception 'La catégorie « % » est désactivée.', v_parent.name using errcode = '22023';
    end if;
  end if;
  if v_code is null then
    if p_id is not null then
      raise exception 'Donnez un code à cette catégorie.' using errcode = '22023';
    end if;
    -- BUR-01, BUR-02… sous une catégorie ; les premières lettres du nom sinon.
    v_base := case when v_parent.id is not null then left(v_parent.code, 9) || '-'
                   else coalesce(nullif(upper(left(regexp_replace(app.normalize_text(v_name), '[^a-z0-9]', '', 'g'), 4)), ''), 'CAT') end;
    loop
      v_n := v_n + 1;
      v_code := v_base || case when v_parent.id is not null then lpad(v_n::text, greatest(2, length(v_n::text)), '0') when v_n > 1 then v_n::text else '' end;
      exit when not exists (select 1 from public.store_categories c where c.organization_id = v_org and c.code = v_code);
    end loop;
  elsif v_code !~ '^[A-Z0-9][A-Z0-9_-]*$' then
    raise exception 'Code : lettres sans accent, chiffres et tirets seulement.' using errcode = '22023';
  end if;
  if exists (select 1 from public.store_categories c where c.organization_id = v_org and c.code = v_code and c.id is distinct from p_id) then
    raise exception 'Une catégorie porte déjà le code %.', v_code using errcode = '23505';
  end if;
  if p_id is null then
    insert into public.store_categories (organization_id, kind, parent_id, code, name, description)
    values (v_org, p_kind, p_parent_id, v_code, v_name, v_desc) returning * into v_row;
  else
    update public.store_categories set parent_id = p_parent_id, code = v_code, name = v_name, description = v_desc where id = p_id returning * into v_row;
  end if;
  return v_row;
exception when unique_violation then
  if sqlerrm like 'Une catégorie%' then raise; end if;
  raise exception 'Une catégorie porte déjà ce nom à cet endroit.' using errcode = '23505';
end;
$$;
comment on function public.save_store_category is
  'Crée ou modifie une catégorie ou une sous-catégorie : non médicale (store.manage_settings), sous-catégorie médicale (pharmacy.manage_catalog).';

create or replace function public.set_store_category_active(p_id uuid, p_active boolean, p_reason text, p_expected_updated_at timestamptz)
returns public.store_categories
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_row    public.store_categories;
begin
  perform app.check_store_list_right();
  select c.* into v_row from public.store_categories c where c.id = p_id and c.organization_id = app.current_organization_id();
  if v_row.id is null then
    raise exception 'Cette catégorie est introuvable.' using errcode = 'P0002';
  end if;
  perform app.check_store_list_right(v_row.kind);
  perform pg_advisory_xact_lock(hashtextextended('store_categories:' || v_row.organization_id::text, 0));
  select c.* into v_row from public.store_categories c where c.id = p_id for update;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at or p_active is null or p_active = v_row.is_active then
    raise exception 'Cette catégorie a été modifiée entre-temps. Rechargez la page.' using errcode = '40001';
  end if;
  if v_row.product_category is not null then
    raise exception 'Cette catégorie est celle de la pharmacie : elle ne se désactive pas.' using errcode = '22023';
  end if;
  if p_active then
    if exists (select 1 from public.store_categories c where c.id = v_row.parent_id and not c.is_active) then
      raise exception 'Remettez d''abord en service la catégorie qui la contient.' using errcode = '22023';
    end if;
  else
    if v_reason is null then
      raise exception 'Indiquez pourquoi cette catégorie est désactivée.' using errcode = '22023';
    end if;
    if exists (select 1 from public.store_categories c where c.parent_id = p_id and c.is_active) then
      raise exception '« % » contient des sous-catégories actives : désactivez-les d''abord.', v_row.name using errcode = '22023';
    end if;
  end if;
  perform app.set_audit_reason(v_reason);
  update public.store_categories set is_active = p_active where id = p_id returning * into v_row;
  perform app.set_audit_reason(null);
  return v_row;
end;
$$;
comment on function public.set_store_category_active is 'Désactive une catégorie (les articles classés dedans y restent), ou la remet en service.';

-- =============================================================================
-- Unités et classement d'un article
-- =============================================================================
create or replace function public.store_item_sheet(p_item_id uuid default null, p_product_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_row public.store_items;
begin
  if auth.uid() is null or not (app.has_permission('store.view') or app.has_permission('pharmacy.view')) then
    raise exception 'Vous n''avez pas accès aux unités des articles.' using errcode = '42501';
  end if;
  select i.* into v_row from public.store_items i
  where i.organization_id = app.current_organization_id() and case when p_item_id is not null then i.id = p_item_id else i.product_id = p_product_id end;
  if v_row.id is null then
    raise exception 'Cet article est introuvable.' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'item_id', v_row.id, 'product_id', v_row.product_id, 'kind', v_row.kind, 'name', v_row.name, 'status', v_row.status, 'updated_at', v_row.updated_at,
    'unit_label', v_row.unit_label, 'purchase_unit', v_row.purchase_unit, 'issue_unit', v_row.issue_unit, 'consumption_unit', v_row.consumption_unit,
    'category_id', v_row.category_id,
    'can_edit', app.has_permission(case v_row.kind when 'MEDICAL' then 'pharmacy.manage_catalog' else 'store.manage_settings' end),
    -- L'unité de stock ne change que tant que rien n'est compté dedans ; celle d'un produit médical, sur sa fiche.
    'unit_locked', v_row.kind = 'MEDICAL' or exists (select 1 from public.store_lots l where l.item_id = v_row.id)
                   or exists (select 1 from public.store_request_items r where r.item_id = v_row.id) or app.store_item_on_order(v_row.id),
    'units', app.store_units_json(v_row.id),
    'past', (select coalesce(jsonb_agg(jsonb_build_object('text', app.store_unit_text(to_jsonb(u)) -> 'equivalence', 'from', u.valid_from, 'to', u.valid_to) order by u.valid_to desc, u.unit_label), '[]'::jsonb)
             from public.store_item_units u where u.item_id = v_row.id and u.valid_to is not null));
end;
$$;
comment on function public.store_item_sheet is 'Unités, équivalences (en cours et passées) et catégorie d''un article, désigné par lui-même ou par son produit de pharmacie.';

create or replace function public.save_store_item_units(
  p_item_id             uuid,
  p_unit_label          text,
  p_purchase_unit       text,
  p_issue_unit          text,
  p_consumption_unit    text,
  p_equivalences        jsonb,
  p_reason              text,
  p_expected_updated_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row     public.store_items;
  v_reason  text := app.optional_text(p_reason, 300, 'Motif');
  v_unit    text := app.optional_text(p_unit_label, 30, 'Unité de stock');
  v_buy     text := app.optional_text(p_purchase_unit, 30, 'Unité d''achat');
  v_issue   text := app.optional_text(p_issue_unit, 30, 'Unité de distribution');
  v_use     text := app.optional_text(p_consumption_unit, 30, 'Unité de consommation');
  v_line    jsonb;
  v_name    text;
  v_units   bigint;
  v_smaller boolean;
  v_new     jsonb := '[]'::jsonb;
  v_factor  integer := 1;
  v_known   public.store_item_units;
  v_rec     record;
begin
  perform app.check_store_list_right();
  select i.* into v_row from public.store_items i where i.id = p_item_id and i.organization_id = app.current_organization_id() for update;
  if v_row.id is null then
    raise exception 'Cet article est introuvable.' using errcode = 'P0002';
  end if;
  perform app.check_store_list_right(v_row.kind);
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cet article a été modifié entre-temps. Rechargez la page.' using errcode = '40001';
  end if;
  if v_unit is null then
    raise exception 'Indiquez l''unité dans laquelle le stock se compte.' using errcode = '22023';
  end if;
  v_unit := app.store_unit_name(v_row.organization_id, v_unit, v_row.unit_label);
  if p_equivalences is null or jsonb_typeof(p_equivalences) <> 'array' or jsonb_array_length(p_equivalences) > 20 then
    raise exception 'Indiquez au plus 20 équivalences.' using errcode = '22023';
  end if;
  for v_line in select l.value from jsonb_array_elements(p_equivalences) l loop
    if jsonb_typeof(v_line) <> 'object' then
      raise exception 'Équivalence illisible.' using errcode = '22023';
    end if;
    v_name := app.json_text(v_line, 'unit', 30, 'Unité');
    v_units := app.jsonb_int(v_line -> 'units');
    v_smaller := coalesce(v_line -> 'smaller' = 'true'::jsonb, false);
    if v_name is null then
      raise exception 'Choisissez l''unité de chaque équivalence.' using errcode = '22023';
    end if;
    select u.* into v_known from public.store_item_units u where u.item_id = p_item_id and u.valid_to is null and app.normalize_text(u.unit_label) = app.normalize_text(v_name);
    v_name := app.store_unit_name(v_row.organization_id, v_name, v_known.unit_label);
    if app.normalize_text(v_name) = app.normalize_text(v_unit) then
      raise exception '« % » est déjà l''unité de stock de cet article.', v_name using errcode = '22023';
    end if;
    if v_units is null or v_units not between 1 and 100000 then
      raise exception '« % » : le contenu est un nombre entier de 1 à 100 000.', v_name using errcode = '22023';
    end if;
    if exists (select 1 from jsonb_array_elements(v_new) n where app.normalize_text(n.value ->> 'unit') = app.normalize_text(v_name)) then
      raise exception '« % » figure deux fois.', v_name using errcode = '22023';
    end if;
    v_new := v_new || jsonb_build_object('unit', v_name, 'units', v_units, 'smaller', v_smaller);
  end loop;
  -- Achat et distribution : l'unité de stock (vide), ou un conditionnement plus grand décrit juste au-dessus.
  if app.normalize_text(v_buy) = app.normalize_text(v_unit) then v_buy := null; end if;
  if app.normalize_text(v_issue) = app.normalize_text(v_unit) then v_issue := null; end if;
  if app.normalize_text(v_use) = app.normalize_text(v_unit) then v_use := null; end if;
  for v_rec in select * from (values (v_buy, false, 'l''achat'), (v_issue, false, 'la distribution'), (v_use, true, 'la consommation')) as x (unit, smaller, what) where x.unit is not null loop
    if not exists (select 1 from jsonb_array_elements(v_new) n
                   where app.normalize_text(n.value ->> 'unit') = app.normalize_text(v_rec.unit) and (n.value ->> 'smaller')::boolean = v_rec.smaller) then
      raise exception 'Indiquez d''abord ce que vaut « % » : c''est l''unité choisie pour %.', v_rec.unit, v_rec.what using errcode = '22023';
    end if;
  end loop;
  select n.value ->> 'unit' into v_issue from jsonb_array_elements(v_new) n where app.normalize_text(n.value ->> 'unit') = app.normalize_text(v_issue);
  select n.value ->> 'unit' into v_use from jsonb_array_elements(v_new) n where app.normalize_text(n.value ->> 'unit') = app.normalize_text(v_use);
  if v_buy is not null then
    select n.value ->> 'unit', (n.value ->> 'units')::integer into v_buy, v_factor from jsonb_array_elements(v_new) n
    where app.normalize_text(n.value ->> 'unit') = app.normalize_text(v_buy);
  end if;
  if v_row.kind = 'MEDICAL' then
    if (v_unit, v_factor) is distinct from (v_row.unit_label::text, v_row.units_per_purchase_unit)
       or app.normalize_text(v_buy) <> app.normalize_text(case when app.normalize_text(v_row.purchase_unit) <> app.normalize_text(v_row.unit_label) then v_row.purchase_unit end) then
      raise exception 'L''unité de stock et le conditionnement d''achat de ce produit se règlent sur sa fiche, à la pharmacie.' using errcode = '22023';
    end if;
    v_buy := v_row.purchase_unit;
  end if;
  -- Changer ou retirer une équivalence en service se justifie ; en ajouter une, non.
  if v_reason is null and (v_unit <> v_row.unit_label or exists (
       select 1 from public.store_item_units u where u.item_id = p_item_id and u.valid_to is null
         and not exists (select 1 from jsonb_array_elements(v_new) n where app.normalize_text(n.value ->> 'unit') = app.normalize_text(u.unit_label)
                           and (n.value ->> 'units')::integer = u.units and (n.value ->> 'smaller')::boolean = u.smaller))) then
    raise exception 'Indiquez pourquoi cette équivalence change.' using errcode = '22023';
  end if;
  perform app.set_audit_reason(v_reason);
  update public.store_items
     set unit_label = v_unit, purchase_unit = v_buy, units_per_purchase_unit = v_factor, issue_unit = v_issue, consumption_unit = v_use
   where id = p_item_id returning * into v_row;
  update public.store_item_units u set valid_to = now()
  where u.item_id = p_item_id and u.valid_to is null
    and not exists (select 1 from jsonb_array_elements(v_new) n where app.normalize_text(n.value ->> 'unit') = app.normalize_text(u.unit_label));
  perform app.set_store_item_unit(v_row, n.value ->> 'unit', (n.value ->> 'units')::integer, (n.value ->> 'smaller')::boolean)
  from jsonb_array_elements(v_new) n;
  perform app.set_audit_reason(null);
  return public.store_item_sheet(p_item_id);
end;
$$;
comment on function public.save_store_item_units is
  'Règle les unités d''un article et ce que contient chacune : fourniture (store.manage_settings), produit médical (pharmacy.manage_catalog). Les mouvements passés ne changent pas.';

create or replace function public.set_store_item_category(p_item_id uuid, p_category_id uuid, p_expected_updated_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.store_items;
begin
  perform app.check_store_list_right();
  select i.* into v_row from public.store_items i where i.id = p_item_id and i.organization_id = app.current_organization_id() for update;
  if v_row.id is null then
    raise exception 'Cet article est introuvable.' using errcode = 'P0002';
  end if;
  perform app.check_store_list_right(v_row.kind);
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cet article a été modifié entre-temps. Rechargez la page.' using errcode = '40001';
  end if;
  perform app.check_store_item_category(v_row.organization_id, v_row.kind, p_category_id, v_row.category_id);
  if v_row.kind = 'MEDICAL' and not exists (
       select 1 from public.store_categories c join public.store_categories r on r.id = coalesce(c.parent_id, c.id)
       join public.pharmacy_products p on p.id = v_row.product_id and p.category = r.product_category where c.id = p_category_id) then
    raise exception 'Choisissez une sous-catégorie de la catégorie du produit ; la catégorie elle-même se règle sur sa fiche.' using errcode = '22023';
  end if;
  update public.store_items set category_id = p_category_id where id = p_item_id;
end;
$$;
comment on function public.set_store_item_category is 'Classe un article dans une sous-catégorie (store.manage_settings, ou pharmacy.manage_catalog pour un produit médical).';

create or replace function public.save_store_item(
  p_id                      uuid,
  p_name                    text,
  p_category_id             uuid,
  p_unit_label              text,
  p_critical_level          integer default 0,
  p_maximum_level           integer default null,
  p_purchase_unit           text default null,
  p_units_per_purchase_unit integer default 1,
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
    if app.normalize_text(v_pack) = app.normalize_text(v_unit) then
      raise exception 'Le conditionnement d''achat est un autre emballage que l''unité de l''article ; laissez-le vide si l''article s''achète à l''unité.' using errcode = '22023';
    end if;
    perform app.check_store_item_category(v_org, 'GENERAL', p_category_id, null);
    v_unit := app.store_unit_name(v_org, v_unit, null);
    v_pack := app.store_unit_name(v_org, v_pack, null);
    insert into public.store_items (organization_id, kind, category_id, name, unit_label, purchase_unit, units_per_purchase_unit,
                                    critical_level, maximum_level, notes, status, status_reason)
    values (v_org, 'GENERAL', p_category_id, v_name, v_unit, v_pack, p_units_per_purchase_unit, p_critical_level, p_maximum_level,
            app.optional_text(p_notes, 300, 'Remarques'),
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
  if (v_unit, v_pack, p_units_per_purchase_unit) is distinct from (v_row.unit_label::text, v_row.purchase_unit::text, v_row.units_per_purchase_unit) then
    raise exception 'Les unités de cet article se changent dans « Unités et conditionnements », où le changement est justifié et gardé.' using errcode = '22023';
  end if;
  perform app.check_store_item_category(v_org, 'GENERAL', p_category_id, v_row.category_id);
  update public.store_items
     set name = v_name, category_id = p_category_id, critical_level = p_critical_level, maximum_level = p_maximum_level,
         notes = app.optional_text(p_notes, 300, 'Remarques'), status = p_status,
         status_reason = case when p_status <> 'ACTIVE' then v_reason end
   where id = p_id returning * into v_row;
  return v_row;
exception when unique_violation then
  raise exception 'Un article porte déjà ce nom.' using errcode = '23505';
end;
$$;
comment on function public.save_store_item is
  'Crée ou modifie la fiche d''une fourniture du magasin (store.manage_catalog). Ses unités, une fois la fiche créée, se changent par save_store_item_units.';

-- -----------------------------------------------------------------------------
-- save_pharmacy_product : identique, plus la raison d'un changement de conditionnement (un paramètre de plus, donc
-- l'ancienne version est supprimée), et un conditionnement qui ne porte pas le nom de l'unité.
-- -----------------------------------------------------------------------------
drop function public.save_pharmacy_product(uuid, text, text, text, text, text, text, text, text, uuid, boolean, text, text, integer,
                                  integer, integer, text, text, timestamptz, uuid);
create function public.save_pharmacy_product(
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
  p_expected_updated_at     timestamptz default null,
  p_national_product_id     uuid    default null,
  p_change_reason           text    default null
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
  v_change   text := app.optional_text(p_change_reason, 300, 'Raison du changement');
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
  if p_units_per_purchase_unit > 1 and app.normalize_text(v_purchase) = app.normalize_text(v_unit) then
    raise exception 'Le conditionnement d''achat porte le même nom que l''unité de délivrance : donnez-lui un autre nom (boîte, carton…).' using errcode = '22023';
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

  if p_national_product_id is not null
     and not exists (select 1 from public.national_products n
                     where n.id = p_national_product_id and n.organization_id = v_org) then
    raise exception 'Ce produit du répertoire national est introuvable.' using errcode = '22023';
  end if;

  if p_id is null then
    insert into public.pharmacy_products (organization_id, code, name, category, inn, brand_name, form, strength,
                                          dispensing_unit, purchase_unit, units_per_purchase_unit, medication_id,
                                          requires_prescription, storage_conditions, minimum_stock, maximum_stock,
                                          status, status_reason, national_product_id)
    values (v_org, v_code, v_name, p_category, v_inn, v_brand, v_form, v_strength, v_unit, v_purchase,
            p_units_per_purchase_unit, p_medication_id, coalesce(p_requires_prescription, v_rx, false), v_storage,
            p_minimum_stock, p_maximum_stock, v_status, v_reason, p_national_product_id)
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
    -- Ce que contient le conditionnement change : comme au magasin, on dit pourquoi.
    if v_change is null and v_row.purchase_unit is not null
       and (coalesce(app.normalize_text(v_purchase), ''), p_units_per_purchase_unit) is distinct from (app.normalize_text(v_row.purchase_unit), v_row.units_per_purchase_unit) then
      raise exception 'Le conditionnement d''achat change : indiquez pourquoi.' using errcode = '22023';
    end if;
    perform app.set_audit_reason(v_change);
    update public.pharmacy_products
       set code = v_code, name = v_name, category = p_category, inn = v_inn, brand_name = v_brand, form = v_form,
           strength = v_strength, dispensing_unit = v_unit, purchase_unit = v_purchase,
           units_per_purchase_unit = p_units_per_purchase_unit, medication_id = p_medication_id,
           requires_prescription = coalesce(p_requires_prescription,
                                            case when p_medication_id is distinct from v_row.medication_id then v_rx end,
                                            v_row.requires_prescription),
           storage_conditions = v_storage, minimum_stock = p_minimum_stock, maximum_stock = p_maximum_stock,
           status = v_status, status_reason = v_reason, national_product_id = p_national_product_id
     where id = p_id
    returning * into v_row;
    perform app.set_audit_reason(null);
  end if;
  return v_row;
exception
  when unique_violation then
    raise exception 'Ce code de produit est déjà utilisé.' using errcode = '23505';
end;
$$;
comment on function public.save_pharmacy_product is 'Crée ou modifie un produit de la pharmacie (pharmacy.manage_catalog).';

revoke all on function public.save_pharmacy_product(uuid, text, text, text, text, text, text, text, text, uuid, boolean, text, text, integer,
                                  integer, integer, text, text, timestamptz, uuid, text) from public, anon;
grant execute on function public.save_pharmacy_product(uuid, text, text, text, text, text, text, text, text, uuid, boolean, text, text, integer,
                                  integer, integer, text, text, timestamptz, uuid, text) to authenticated;

create or replace function public.store_settings_history(
  p_facility_id uuid,
  p_section     text default null,
  p_search      text default null,
  p_from        date default null,
  p_to          date default null,
  p_before_id   bigint default null,
  p_limit       integer default 50
)
returns table (id bigint, occurred_at timestamptz, author varchar, section text, action varchar, label text, changes jsonb, reason varchar)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  -- Le pharmacien, qui règle le médical, lit les rubriques des unités et des catégories.
  v_lists  boolean := not app.has_permission('store.manage_settings', p_facility_id) and app.has_permission('pharmacy.manage_catalog', p_facility_id)
                      and p_facility_id in (select app.current_facility_ids());
  v_org    uuid := case when v_lists then app.check_store_list_right('MEDICAL') else app.check_store_settings_right(p_facility_id) end;
  v_search text := app.normalize_text(app.optional_text(p_search, 100, 'Recherche'));
begin
  if p_section is not null and p_section not in ('LOCATIONS', 'CODE_RULES', 'ITEM_LOCATIONS', 'DESTINATIONS', 'ITEMS', 'UNITS', 'CATEGORIES') then
    raise exception 'Rubrique inconnue.' using errcode = '22023';
  end if;
  if v_lists and p_section not in ('UNITS', 'CATEGORIES') then
    raise exception 'Cette rubrique est réservée au magasinier.' using errcode = '42501';
  end if;
  return query
  with raw as (
    -- Une équivalence changée ferme une ligne et en ouvre une autre : l'historique n'en montre qu'une, avec l'ancienne valeur.
    -- Fermée sans être remplacée, elle est retirée.
    select a.id, a.occurred_at, a.table_name, a.record_id, a.user_id, a.reason, a.facility_id,
           case when a.table_name <> 'store_item_units' then a.action when a.action = 'UPDATE' then 'DELETE'
                when a.new_values ->> 'replaces_id' is not null then 'UPDATE' else a.action end as action,
           case when a.table_name <> 'store_item_units' then a.old_values
                when a.action = 'UPDATE' then app.store_unit_text(a.old_values)
                else (select app.store_unit_text(to_jsonb(r)) from public.store_item_units r where r.id = (a.new_values ->> 'replaces_id')::uuid) end as old_values,
           case when a.table_name <> 'store_item_units' then a.new_values
                when a.action = 'INSERT' then app.store_unit_text(a.new_values) end as new_values
    from public.audit_logs a
    where a.organization_id = v_org
      and a.table_name in ('store_locations', 'store_code_rules', 'store_item_locations', 'services', 'store_items', 'store_units', 'store_categories', 'store_item_units')
      -- Les listes de départ et la reprise ne sont pas des réglages.
      and not (a.user_id is null and a.action = 'INSERT' and a.table_name in ('store_units', 'store_categories', 'store_item_units'))
      and not (a.table_name = 'store_item_units' and a.action = 'UPDATE'
               and exists (select 1 from public.store_item_units r where r.replaces_id = a.record_id::uuid))
      and (p_before_id is null or a.id < p_before_id)
      -- Heure du Bénin.
      and (p_from is null or a.occurred_at >= p_from::timestamp at time zone 'Africa/Porto-Novo')
      and (p_to is null or a.occurred_at < (p_to + 1)::timestamp at time zone 'Africa/Porto-Novo')
  ), logs as (
    -- La première fois qu'une règle de code change, l'ancienne valeur est celle de départ.
    select a.id, a.occurred_at, (case when a.table_name = 'store_code_rules' then 'UPDATE' else a.action end)::varchar as action, a.table_name, a.record_id,
           case when a.table_name = 'store_code_rules' and a.action = 'INSERT'
                then (select to_jsonb(r) from app.store_code_rule(null, (a.new_values ->> 'level')::integer) r) else a.old_values end as old_values,
           a.new_values, a.reason, coalesce(a.new_values, a.old_values) as v,
           coalesce(p.display_name, 'SIGAP') as author,
           case a.table_name when 'store_locations' then 'LOCATIONS' when 'store_code_rules' then 'CODE_RULES'
                             when 'store_item_locations' then 'ITEM_LOCATIONS' when 'services' then 'DESTINATIONS'
                             when 'store_units' then 'UNITS' when 'store_item_units' then 'UNITS' when 'store_categories' then 'CATEGORIES' else 'ITEMS' end as section
    from raw a left join public.profiles p on p.id = a.user_id
    where a.facility_id = p_facility_id or a.table_name in ('store_items', 'store_units', 'store_categories', 'store_item_units')
  ), named as (
    select l.*, case l.section
             when 'LOCATIONS' then (l.v ->> 'full_code') || ' · ' || (l.v ->> 'name')
             when 'CODE_RULES' then l.v ->> 'level'
             when 'ITEM_LOCATIONS' then (select i.name from public.store_items i where i.id = (l.v ->> 'item_id')::uuid) || ' · '
                                        || (select s.full_code from public.store_locations s where s.id = (l.v ->> 'location_id')::uuid)
             when 'UNITS' then coalesce(l.v ->> 'label', l.v ->> 'name')
             when 'CATEGORIES' then (l.v ->> 'code') || ' · ' || (l.v ->> 'name')
             when 'DESTINATIONS' then (l.v ->> 'code') || ' · ' || (l.v ->> 'name')
             else l.v ->> 'name' end as label
    from logs l where (p_section is null or l.section = p_section) and (not v_lists or l.section in ('UNITS', 'CATEGORIES'))
  )
  select n.id, n.occurred_at, n.author, n.section, n.action, n.label,
         (select coalesce(jsonb_agg(jsonb_build_object(
                   'field', f.key,
                   'before', case when f.key = 'manager_id' then (select to_jsonb(p.display_name) from public.profiles p where p.id = (n.old_values ->> f.key)::uuid and p.organization_id = v_org)
                                  when f.key in ('category_id', 'parent_id') then (select to_jsonb(c.name) from public.store_categories c where c.id = (n.old_values ->> f.key)::uuid and c.organization_id = v_org)
                                  else n.old_values -> f.key end,
                   'after', case when f.key = 'manager_id' then (select to_jsonb(p.display_name) from public.profiles p where p.id = (n.new_values ->> f.key)::uuid and p.organization_id = v_org)
                                 when f.key in ('category_id', 'parent_id') then (select to_jsonb(c.name) from public.store_categories c where c.id = (n.new_values ->> f.key)::uuid and c.organization_id = v_org)
                                 else n.new_values -> f.key end) order by f.rank), '[]'::jsonb)
          from unnest(case n.section
                 when 'LOCATIONS' then array['full_code', 'name', 'description', 'is_active']
                 when 'CODE_RULES' then array['prefix', 'digits', 'separator']
                 when 'ITEM_LOCATIONS' then array['is_primary']
                 when 'DESTINATIONS' then array['code', 'name', 'service_type', 'description', 'manager_id', 'store_destination', 'is_active']
                 when 'UNITS' then array['name', 'equivalence', 'description', 'is_active']
                 when 'CATEGORIES' then array['code', 'name', 'parent_id', 'description', 'is_active']
                 else array['name', 'category', 'category_id', 'unit_label', 'purchase_unit', 'units_per_purchase_unit', 'issue_unit', 'consumption_unit', 'critical_level', 'maximum_level',
                            'storage_location', 'notes', 'status', 'status_reason'] end) with ordinality as f (key, rank)
          where coalesce(n.old_values -> f.key, 'null'::jsonb) <> coalesce(n.new_values -> f.key, 'null'::jsonb)),
         n.reason
  from named n
  where (v_search = '' or strpos(app.normalize_text(n.label), v_search) > 0 or strpos(app.normalize_text(n.author), v_search) > 0)
  order by n.id desc limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

-- =============================================================================
-- Entrées, livraisons, demandes : compter en cartons, en boîtes…
-- =============================================================================
create or replace function app.insert_store_receipt(
  p_facility_id          uuid,
  p_kind                 text,
  p_lines                jsonb,
  p_supplier_id          uuid,
  p_invoice_number       text,
  p_delivery_note_number text,
  p_received_on          date,
  p_notes                text,
  p_request_id           uuid,
  p_purchase_order_id    uuid
)
returns public.store_receipts
language plpgsql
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
  v_place   uuid;
  v_batch   text;
  v_expiry  date;
  v_qty     bigint;
  v_cost    numeric;
  v_counted record;
  v_medical boolean := false;
  v_twin    text;
  v_order   record;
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
      if v_row.received_by <> auth.uid() or v_row.facility_id <> p_facility_id
         or v_row.purchase_order_id is distinct from p_purchase_order_id then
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
  -- Ce qui a été commandé se reçoit même si le fournisseur ou la fourniture a été suspendu depuis (pas un produit médical).
  if p_purchase_order_id is null and (p_kind = 'DELIVERY' or p_supplier_id is not null) then
    perform app.check_purchase_supplier(v_org, p_supplier_id, 'GENERAL');
  end if;
  -- La même livraison n'entre pas deux fois, au magasin ou à la pharmacie.
  if v_invoice is not null or v_note is not null then
    perform pg_advisory_xact_lock(hashtextextended('store_delivery:' || p_supplier_id::text, 0));
    select x.receipt_number into v_twin from (
      select r.receipt_number from public.store_receipts r
      where r.facility_id = p_facility_id and r.supplier_id = p_supplier_id and r.cancelled_at is null
        and (lower(r.invoice_number), lower(r.delivery_note_number)) is not distinct from (lower(v_invoice), lower(v_note))
        -- Un même bon de livraison peut couvrir deux commandes.
        and (p_purchase_order_id is null or r.purchase_order_id is null or r.purchase_order_id = p_purchase_order_id)
      union all
      select r.receipt_number from public.pharmacy_receipts r
      where r.facility_id = p_facility_id and r.supplier_id = p_supplier_id and r.cancelled_at is null
        and (lower(r.invoice_number), lower(r.delivery_note_number)) is not distinct from (lower(v_invoice), lower(v_note))) x limit 1;
    if v_twin is not null then
      raise exception 'Cette livraison est déjà enregistrée (%). Si c''en est une autre, indiquez aussi son numéro de bon de livraison ; pour des unités gratuites, ajoutez « gratuit » à ce numéro.', v_twin
        using errcode = '22023';
    end if;
  end if;

  insert into public.store_receipts (organization_id, facility_id, kind, supplier_id, invoice_number, delivery_note_number,
                                     received_on, notes, received_by, request_id, purchase_order_id)
  values (v_org, p_facility_id, p_kind, p_supplier_id, v_invoice, v_note, v_on, app.optional_text(p_notes, 500, 'Remarques'),
          auth.uid(), p_request_id, p_purchase_order_id)
  returning * into v_row;

  for v_rec in select l.value as line, l.n from jsonb_array_elements(p_lines) with ordinality as l (value, n) order by l.n loop
    v_line := v_rec.line;
    v_label := format('Ligne %s', coalesce(v_line ->> 'line', v_rec.n::text));
    if jsonb_typeof(v_line) <> 'object' then
      raise exception '% : ligne illisible.', v_label using errcode = '22023';
    end if;
    select i.* into v_item from public.store_items i
    where i.id = app.json_uuid(v_line, 'item_id', v_label || ' : article') and i.organization_id = v_org for share;
    if v_item.id is null then
      raise exception '% : choisissez un article du magasin.', v_label using errcode = '22023';
    end if;
    v_label := format('Ligne %s (%s)', coalesce(v_line ->> 'line', v_rec.n::text), v_item.name);
    if v_item.status <> 'ACTIVE' and (p_purchase_order_id is null or v_item.kind = 'MEDICAL') then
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
         where m.facility_id = p_facility_id and m.item_id = v_item.id and r.cancelled_at is null and (r.kind = 'DELIVERY' or m.movement_type not in ('RECEIPT', 'MOVE_OUT', 'MOVE_IN'))) then
      raise exception '% : cet article a déjà des livraisons ou des sorties, son stock de départ ne se note plus.', v_label using errcode = '22023';
    end if;

    -- Un article commandé se reçoit sur sa commande, sinon elle resterait à livrer.
    if p_kind = 'DELIVERY' and p_purchase_order_id is null then
      select o.order_number, o.status into v_order
      from public.purchase_orders o join public.purchase_order_items oi on oi.purchase_order_id = o.id
      where o.facility_id = p_facility_id and o.supplier_id = p_supplier_id and o.status in ('TO_APPROVE', 'TO_SIGN', 'ISSUED') and oi.store_item_id = v_item.id
        and app.purchase_item_received(oi.id) < oi.quantity::bigint * oi.units_per_unit
      order by o.ordered_at limit 1;
      if v_order.status = 'ISSUED' then
        raise exception '% : la commande % de ce fournisseur attend cet article. Notez la livraison depuis cette commande.', v_label, v_order.order_number
          using errcode = '22023';
      elsif v_order.status is not null then
        raise exception '% : la commande % de ce fournisseur comprend cet article et n''est pas encore signée. Prévenez le directeur financier : la livraison se note une fois le bon signé.',
          v_label, v_order.order_number using errcode = '22023';
      end if;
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
    -- Compté en cartons ou en boîtes : le stock, lui, se tient toujours dans l'unité de l'article.
    v_counted := app.store_counted(v_item, v_line, v_label);
    v_qty := coalesce(app.jsonb_int(v_line -> 'quantity'), app.jsonb_int(v_line -> 'packs')) * v_counted.factor;
    if v_qty is null or v_qty not between 1 and 1000000 then
      raise exception '% : la quantité est un nombre entier de 1 à 1 000 000 (unité : %).', v_label, v_item.unit_label using errcode = '22023';
    end if;
    -- Sans emplacement, l'article est « à ranger ».
    v_place := app.store_open_location(p_facility_id, app.json_uuid(v_line, 'location_id', v_label || ' : emplacement'), v_label);
    v_cost := null;
    if p_purchase_order_id is not null then
      -- Prix de la commande, taxes comprises.
      select round((oi.line_subtotal + oi.line_tax) / (oi.quantity::numeric * oi.units_per_unit), 4) into v_cost
      from public.purchase_order_items oi where oi.purchase_order_id = p_purchase_order_id and oi.store_item_id = v_item.id;
    end if;
    if coalesce(v_line -> 'pack_cost', 'null'::jsonb) <> 'null'::jsonb and coalesce(v_line -> 'unit_cost', 'null'::jsonb) <> 'null'::jsonb then
      raise exception '% : indiquez le coût par unité ou par conditionnement, pas les deux.', v_label using errcode = '22023';
    elsif coalesce(v_line -> 'pack_cost', v_line -> 'unit_cost', 'null'::jsonb) <> 'null'::jsonb
          or coalesce(v_line -> 'unit_cost', 'null'::jsonb) <> 'null'::jsonb then
      v_cost := coalesce(round(app.jsonb_int(v_line -> 'pack_cost')::numeric / case when v_counted.unit is null then v_item.units_per_purchase_unit else v_counted.factor end, 4),
                         app.jsonb_int(v_line -> 'unit_cost'));
      if v_cost is null or v_cost not between 0 and 100000000 then
        raise exception '% : coût d''achat invalide (nombre entier de FCFA).', v_label using errcode = '22023';
      end if;
    end if;

    insert into public.store_lots (organization_id, facility_id, receipt_id, line_no, item_id, batch_number, expiry_date, unit_cost,
                                   counted_unit, counted_factor)
    values (v_org, p_facility_id, v_row.id, v_rec.n, v_item.id, v_batch, v_expiry, v_cost, v_counted.unit, case when v_counted.unit is not null then v_counted.factor end) returning id into v_lot;
    insert into public.store_movements (organization_id, facility_id, lot_id, item_id, movement_type, quantity, unit_cost, location_id, occurred_on, performed_by)
    values (v_org, p_facility_id, v_lot, v_item.id, 'RECEIPT', v_qty, v_cost, v_place, v_on, auth.uid());
  end loop;
  perform app.emit_event('store.receipt_recorded', 'store_receipt', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;

create or replace function public.receive_store_order(
  p_order_id             uuid,
  p_lines                jsonb,
  p_invoice_number       text default null,
  p_delivery_note_number text default null,
  p_received_on          date default null,
  p_notes                text default null,
  p_submission_id        uuid default null
)
returns table (store_receipt_id uuid, store_receipt_number varchar, receipt_id uuid, receipt_number varchar)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_order    public.purchase_orders := app.lock_purchase_order(p_order_id);
  v_on       date := coalesce(p_received_on, app.org_today(v_order.organization_id));
  v_stock    public.store_receipts;
  v_other    public.purchase_receipts;
  v_rec      record;
  v_label    text;
  v_item     public.purchase_order_items;
  v_packs    bigint;
  v_units    bigint;
  v_rejected bigint;
  v_reason   text;
  v_in       jsonb := '[]'::jsonb;
  v_out      jsonb := '{}'::jsonb;
  v_old      jsonb;
begin
  if not app.has_permission('store.receive', v_order.facility_id) then
    raise exception 'Vous n''avez pas le droit de recevoir une livraison au magasin.' using errcode = '42501';
  end if;
  if p_submission_id is not null then
    -- La commande est verrouillée : deux envois simultanés se suivent.
    select r.* into v_stock from public.store_receipts r where r.organization_id = v_order.organization_id and r.request_id = p_submission_id;
    select r.* into v_other from public.purchase_receipts r where r.organization_id = v_order.organization_id and r.submission_id = p_submission_id;
    if v_stock.id is not null or v_other.id is not null then
      if coalesce(v_stock.received_by, v_other.received_by) <> auth.uid()
         or coalesce(v_stock.purchase_order_id, v_other.purchase_order_id) is distinct from p_order_id then
        raise exception 'Cette opération a déjà été enregistrée pour une autre livraison.' using errcode = '22023';
      end if;
      return query select v_stock.id, v_stock.receipt_number, v_other.id, v_other.receipt_number;
      return;
    end if;
  end if;
  perform app.check_purchase_reception(v_order, v_on);
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'Réception invalide : la liste des articles est illisible.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 100 then
    raise exception 'Indiquez de 1 à 100 articles livrés.' using errcode = '22023';
  end if;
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
    -- Reçu : en unités d'achat (packs), ou en unités de stock pour une boîte entamée (quantity).
    if coalesce(v_rec.line -> 'packs', 'null'::jsonb) <> 'null'::jsonb and coalesce(v_rec.line -> 'quantity', 'null'::jsonb) <> 'null'::jsonb then
      raise exception '% : indiquez la quantité en unités ou en conditionnements, pas les deux.', v_label using errcode = '22023';
    end if;
    v_packs := case when coalesce(v_rec.line -> 'packs', 'null'::jsonb) = 'null'::jsonb then 0 else app.jsonb_int(v_rec.line -> 'packs') end;
    v_units := case when coalesce(v_rec.line -> 'quantity', 'null'::jsonb) = 'null'::jsonb then v_packs * v_item.units_per_unit
                    else app.jsonb_int(v_rec.line -> 'quantity') end;
    v_rejected := case when coalesce(v_rec.line -> 'quantity_rejected', 'null'::jsonb) = 'null'::jsonb then 0
                       else app.jsonb_int(v_rec.line -> 'quantity_rejected') end;
    if v_packs > 0 and v_item.store_item_id is not null
       and not exists (select 1 from public.store_items s where s.id = v_item.store_item_id and s.units_per_purchase_unit = v_item.units_per_unit) then
      raise exception '% : le conditionnement a changé depuis la commande. Comptez ce qui arrive en unités.', v_label using errcode = '22023';
    end if;
    if v_units is null or v_rejected is null or v_packs > 1000000 or v_units > 1000000 or v_rejected > 1000000 or v_units + v_rejected = 0 then
      raise exception '% : indiquez la quantité reçue ou refusée, en nombres entiers.', v_label using errcode = '22023';
    end if;
    v_reason := app.json_text(v_rec.line, 'reject_reason', 300, v_label || ' : motif du refus');
    if v_rejected > 0 and v_reason is null then
      raise exception '% : indiquez pourquoi des articles sont refusés.', v_label using errcode = '22023';
    end if;
    if v_item.store_item_id is null and v_units % v_item.units_per_unit <> 0 then
      raise exception '% : comptez en unités de la commande (%).', v_label, v_item.unit_label using errcode = '22023';
    end if;
    if v_item.store_item_id is not null and v_units > 0 then
      v_in := v_in || (jsonb_build_object('line', v_rec.n, 'item_id', v_item.store_item_id, 'batch_number', v_rec.line -> 'batch_number',
                                          'expiry_date', v_rec.line -> 'expiry_date', 'location_id', v_rec.line -> 'location_id')
                       || case when v_packs > 0 then jsonb_build_object('packs', v_packs, 'units_per_unit', v_item.units_per_unit)
                               else jsonb_build_object('quantity', v_units) end);
    end if;
    -- Un article en plusieurs lots : ses refus se regroupent.
    if v_item.store_item_id is null or v_rejected > 0 then
      v_old := v_out -> v_item.id::text;
      if v_old is not null and v_item.store_item_id is null then
        raise exception '% : cet article figure deux fois.', v_label using errcode = '22023';
      end if;
      v_out := v_out || jsonb_build_object(v_item.id::text, jsonb_build_object(
        'order_item_id', v_item.id, 'quantity_received', case when v_item.store_item_id is null then v_units / v_item.units_per_unit else 0 end,
        'quantity_rejected', v_rejected + coalesce((v_old ->> 'quantity_rejected')::bigint, 0),
        'reject_reason', left(concat_ws(' ; ', v_old ->> 'reject_reason', v_reason), 300)));
    end if;
  end loop;
  if jsonb_array_length(v_in) > 0 then
    v_stock := app.insert_store_receipt(v_order.facility_id, 'DELIVERY', v_in, v_order.supplier_id, p_invoice_number, p_delivery_note_number,
                                        v_on, p_notes, p_submission_id, p_order_id);
  end if;
  if v_out <> '{}'::jsonb then
    v_other := app.insert_purchase_receipt(
      v_order, (select jsonb_agg(x.value order by i.line_number) from jsonb_each(v_out) x join public.purchase_order_items i on i.id = x.key::uuid),
      v_on, p_delivery_note_number,
      -- Le numéro de facture n'a pas sa place ici : il reste lisible dans les remarques.
      left(concat_ws(' ; ', case when v_stock.id is null then 'Facture ' || app.optional_text(p_invoice_number, 50, 'Numéro de facture') end,
                     app.optional_text(p_notes, 500, 'Remarques')), 500),
      p_submission_id);
  end if;
  select i.description, i.quantity::bigint * i.units_per_unit as ordered, app.purchase_item_received(i.id) as received into v_rec
  from public.purchase_order_items i
  where i.purchase_order_id = p_order_id and app.purchase_item_received(i.id) > i.quantity::bigint * i.units_per_unit
  order by i.line_number limit 1;
  if found then
    raise exception '% : % unités reçues en tout pour % commandées. Une fois la commande entièrement reçue, notez à part ce qui est livré en plus (unités gratuites), ou rendez-le.',
      v_rec.description, v_rec.received, v_rec.ordered using errcode = '22023';
  end if;
  perform app.check_corrected_reception(v_order);
  perform app.emit_event('purchasing.order_received', 'purchase_order', p_order_id, v_order.facility_id, '{}'::jsonb);
  return query select v_stock.id, v_stock.receipt_number, v_other.id, v_other.receipt_number;
end;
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
  v_counted record;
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
                                               and s.is_active and s.store_destination) then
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
      v_counted := app.store_counted(v_item, v_rec.line, format('Ligne %s (%s)', v_rec.n, v_item.name));
    else
      if p_destination = 'PHARMACY' then
        raise exception '% : choisissez un produit de la pharmacie.', v_label using errcode = '22023';
      end if;
      v_desc := app.json_text(v_rec.line, 'description', 200, v_label || ' : article');
      v_unit := coalesce(app.json_text(v_rec.line, 'unit_label', 30, v_label || ' : unité'), 'pièce');
      if v_desc is null then
        raise exception '% : choisissez un article, ou décrivez celui qui n''est pas dans la liste.', v_label using errcode = '22023';
      end if;
      select null::varchar as unit, 1 as factor into v_counted;
    end if;
    -- Demandé en boîtes : la demande garde les deux, le stock et le reste à servir se comptent en unités de l'article.
    v_qty := app.jsonb_int(v_rec.line -> 'quantity') * v_counted.factor;
    if v_qty is null or v_qty not between 1 and 100000 then
      raise exception 'Ligne % (%) : la quantité est un nombre entier de 1 à 100 000 (unité : %).', v_rec.n, v_desc, v_unit using errcode = '22023';
    end if;
    insert into public.store_request_items (organization_id, store_request_id, line_no, item_id, description, unit_label, quantity_requested, asked_unit, asked_factor, note)
    values (v_org, v_row.id, v_rec.n, v_item.id, v_desc, v_unit, v_qty, v_counted.unit, case when v_counted.unit is not null then v_counted.factor end, app.json_text(v_rec.line, 'note', 300, v_label || ' : précision'));
  end loop;
  perform app.emit_event('store.request_submitted', 'store_request', v_row.id, v_row.facility_id, jsonb_build_object('destination', p_destination));
  return v_row;
end;
$$;

create or replace function public.store_stock(p_facility_id uuid)
returns table (
  item_id uuid, kind varchar, category_id uuid, category varchar, subcategory varchar, code varchar, name varchar,
  unit_label varchar, purchase_unit varchar, units_per_purchase_unit integer, issue_unit varchar, consumption_unit varchar, units jsonb,
  status varchar, location_code varchar, stock_places text, quantity_to_put_away bigint, critical_level integer, maximum_level integer,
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
  ), places as (
    select l.item_id, string_agg(distinct x.full_code, ', ' order by x.full_code) as codes,
           coalesce(sum(p.quantity) filter (where p.location_id is null), 0)::bigint as to_put_away
    from public.store_lots l join app.store_lot_places p on p.lot_id = l.id
    left join public.store_locations x on x.id = p.location_id
    where l.facility_id = p_facility_id and l.quantity_available > 0 group by l.item_id
  )
  select i.id, i.kind, i.category_id, coalesce(cr.name, c.name), case when cr.id is not null then c.name end, p.code, i.name,
         i.unit_label, i.purchase_unit, i.units_per_purchase_unit, i.issue_unit, i.consumption_unit, app.store_units_json(i.id),
         i.status, h.full_code, w.codes, coalesce(w.to_put_away, 0), i.critical_level, i.maximum_level,
         coalesce(s.usable, 0), coalesce(s.blocked, 0), coalesce(s.expired, 0), app.store_awaited(p_facility_id, i.id), s.next_expiry,
         i.status = 'ACTIVE' and i.critical_level > 0 and coalesce(s.usable, 0) <= i.critical_level,
         -- Rupture : un article surveillé ou déjà tenu au magasin, pas un produit que seule la pharmacie connaît.
         i.status = 'ACTIVE' and coalesce(s.usable, 0) = 0 and (i.critical_level > 0 or s.item_id is not null),
         coalesce(s.next_expiry <= v_today + v_alert, false), coalesce(s.value, 0), i.updated_at
  from public.store_items i
  -- Emplacement principal prévu, et où l'article se trouve vraiment.
  left join lateral (select x.full_code from public.store_item_locations y join public.store_locations x on x.id = y.location_id and x.is_active
                     where y.item_id = i.id and y.facility_id = p_facility_id and y.is_primary) h on true
  left join places w on w.item_id = i.id
  join public.store_categories c on c.id = i.category_id
  left join public.store_categories cr on cr.id = c.parent_id
  left join public.pharmacy_products p on p.id = i.product_id
  left join s on s.item_id = i.id
  where i.organization_id = v_org and (i.status = 'ACTIVE' or coalesce(s.usable + s.blocked + s.expired, 0) > 0)
  order by i.name;
end;
$$;
comment on function public.store_stock is
  'État du stock du magasin, un article par ligne : catégorie, unités, utilisable, bloqué, périmé, attendu, seuil critique atteint (store.view).';

create or replace function public.store_availability(p_facility_id uuid, p_destination text)
returns table (item_id uuid, category varchar, subcategory varchar, name varchar, unit_label varchar, issue_unit varchar, units_per_issue_unit integer,
               quantity_available bigint, quantity_awaited bigint)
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
  select i.id, coalesce(r.name, c.name), case when r.id is not null then c.name end, i.name, i.unit_label, u.unit_label, coalesce(u.units, 1),
         (select coalesce(sum(l.quantity_available), 0) from public.store_lots l
          where l.facility_id = p_facility_id and l.item_id = i.id and l.quantity_available > 0 and app.store_lot_usable(l))::bigint,
         app.store_awaited(p_facility_id, i.id)
  from public.store_items i join public.store_categories c on c.id = i.category_id left join public.store_categories r on r.id = c.parent_id
  left join public.store_item_units u on u.item_id = i.id and u.valid_to is null and not u.smaller and app.normalize_text(u.unit_label) = app.normalize_text(i.issue_unit)
  where i.organization_id = app.current_organization_id() and i.status = 'ACTIVE'
    and i.kind = case p_destination when 'PHARMACY' then 'MEDICAL' else 'GENERAL' end
  order by i.name;
end;
$$;
comment on function public.store_availability is 'Articles que le magasin peut remettre à un service ou à la pharmacie, avec leur unité de distribution, sans les coûts.';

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
      and p.proname in ('save_store_unit', 'set_store_unit_active', 'save_store_category', 'set_store_category_active', 'store_item_sheet', 'save_store_item_units',
                        'set_store_item_category', 'save_store_item', 'store_stock', 'store_availability')
  loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'app'::regnamespace
      and p.proname in ('store_unit_uses', 'store_unit_name', 'check_store_item_category', 'store_unit_text', 'store_units_json', 'set_store_item_unit', 'store_counted',
                        'create_store_lists', 'organization_store_lists', 'prepare_store_item', 'sync_store_item_units', 'check_store_list_right')
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end;
$$;
