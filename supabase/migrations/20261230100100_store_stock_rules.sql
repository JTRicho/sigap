-- =============================================================================
-- Paramètres du magasin, suite : règles de stock, lots et péremptions, alertes
-- =============================================================================
--   * store_item_rules : seuils, délai de livraison, quantité à commander et suivi des lots, par
--     article ET par établissement. Les seuils quittent la fiche de l'article (store_items) ;
--   * store_category_rules : où se range une catégorie, consigne de rangement, suivi des lots des
--     articles qui n'ont pas leur propre réglage ;
--   * store_lot_holds : chaque quarantaine ou blocage d'un lot, avec son motif, son début et sa fin.
--     Remplace les colonnes blocked_* de store_lots, qui ne gardaient que le dernier ;
--   * store_alert_settings : alertes activées et leurs délais. Rupture, périmé et lot bloqué ne se
--     désactivent pas ;
--   * quatre quantités, sans double compte : physique = utilisable + bloqué + périmé ;
--     disponible = utilisable - réservé (demandes à servir) ; en attente de réception = commandé et
--     signé, pas encore livré.
--   Rien n'est rétroactif : un réglage vaut pour les entrées et les calculs suivants.
-- =============================================================================

insert into public.permissions (code, module, action, description) values
  ('store.release_medical', 'store', 'release_medical', 'Remettre en stock un lot médical du magasin en quarantaine ou bloqué');
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r cross join public.permissions p
where r.code = 'PHARMACIEN' and p.code = 'store.release_medical';

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.store_item_rules (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid        not null references public.organizations (id),
  facility_id      uuid        not null,
  item_id          uuid        not null,
  -- Non surveillé : ni seuil atteint, ni achat proposé.
  is_watched       boolean     not null default true,
  critical_level   integer     not null default 0 check (critical_level between 0 and 1000000),
  safety_level     integer     check (safety_level between 1 and 1000000),
  minimum_level    integer     check (minimum_level between 1 and 1000000),
  maximum_level    integer     check (maximum_level between 1 and 1000000),
  lead_days        integer     check (lead_days between 1 and 365),
  reorder_quantity integer     check (reorder_quantity between 1 and 1000000),
  -- Vide : comme la catégorie.
  lot_tracking     varchar(10) check (lot_tracking in ('REQUIRED', 'OPTIONAL', 'NONE')),
  created_at       timestamptz not null default now(),
  created_by       uuid        default auth.uid(),
  updated_at       timestamptz not null default now(),
  updated_by       uuid,
  constraint store_item_rules_unique unique (facility_id, item_id),
  constraint store_item_rules_facility_same_org foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint store_item_rules_item foreign key (item_id, organization_id) references public.store_items (id, organization_id),
  -- critique <= sécurité <= minimum < maximum ; un seuil vide ne compte pas.
  constraint store_item_rules_levels check (critical_level <= coalesce(safety_level, minimum_level, critical_level)
                                            and (safety_level is null or minimum_level is null or safety_level <= minimum_level)
                                            and (maximum_level is null or maximum_level > greatest(critical_level, safety_level, minimum_level)))
);
comment on table public.store_item_rules is 'Règles de stock d''un article du magasin dans un établissement : seuils, délai, quantité à commander, suivi des lots.';
create index store_item_rules_item_idx on public.store_item_rules (item_id);

create table public.store_category_rules (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  category_id     uuid         not null,
  location_id     uuid,
  instructions    varchar(300),
  lot_tracking    varchar(10)  check (lot_tracking in ('REQUIRED', 'OPTIONAL', 'NONE')),
  created_at      timestamptz  not null default now(),
  created_by      uuid         default auth.uid(),
  updated_at      timestamptz  not null default now(),
  updated_by      uuid,
  constraint store_category_rules_unique unique (facility_id, category_id),
  constraint store_category_rules_facility_same_org foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint store_category_rules_category foreign key (category_id, organization_id) references public.store_categories (id, organization_id),
  constraint store_category_rules_location foreign key (location_id, facility_id) references public.store_locations (id, facility_id)
);
comment on table public.store_category_rules is 'Rangement et suivi des lots par catégorie ; une sous-catégorie sans réglage suit sa catégorie.';
create index store_category_rules_category_idx on public.store_category_rules (category_id);
create index store_category_rules_location_idx on public.store_category_rules (location_id);

create table public.store_lot_holds (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid         not null references public.organizations (id),
  facility_id     uuid         not null,
  item_id         uuid         not null,
  -- Avec un numéro de lot, vaut pour toutes les entrées de ce numéro, à venir comprises.
  lot_id          uuid         not null,
  hold_type       varchar(10)  not null check (hold_type in ('QUARANTINE', 'BLOCKED')),
  reason          varchar(300) not null check (btrim(reason) <> ''),
  started_at      timestamptz  not null default now(),
  started_by      uuid         not null references public.profiles (id),
  ended_at        timestamptz,
  ended_by        uuid         references public.profiles (id),
  end_reason      varchar(300) check (btrim(end_reason) <> ''),
  constraint store_lot_holds_lot foreign key (lot_id, facility_id, item_id) references public.store_lots (id, facility_id, item_id),
  constraint store_lot_holds_ended check (num_nonnulls(ended_at, ended_by, end_reason) in (0, 3))
);
comment on table public.store_lot_holds is 'Quarantaines et blocages des lots du magasin : motif, début, fin, auteurs.';
create unique index store_lot_holds_open on public.store_lot_holds (lot_id) where ended_at is null;
create index store_lot_holds_item_idx on public.store_lot_holds (facility_id, item_id) where ended_at is null;
create index store_lot_holds_recent_idx on public.store_lot_holds (facility_id, started_at desc);

create table public.store_alert_settings (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid        not null references public.organizations (id),
  facility_id     uuid        not null,
  alert_key       varchar(20) not null check (alert_key in ('OUT_OF_STOCK', 'CRITICAL', 'MINIMUM', 'EXPIRED', 'EXPIRING', 'HELD', 'DELIVERY', 'PURCHASE', 'NO_LEVEL')),
  is_active       boolean     not null default true,
  -- En jours, du plus long au plus court.
  delays          integer[]   not null default '{}',
  created_at      timestamptz not null default now(),
  created_by      uuid        default auth.uid(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid,
  constraint store_alert_settings_unique unique (facility_id, alert_key),
  constraint store_alert_settings_facility_same_org foreign key (facility_id, organization_id) references public.facilities (id, organization_id),
  constraint store_alert_settings_locked check (is_active or alert_key not in ('OUT_OF_STOCK', 'EXPIRED', 'HELD')),
  constraint store_alert_settings_delays check (cardinality(delays) = case alert_key when 'DELIVERY' then 1 when 'PURCHASE' then 1
                                                                                    when 'EXPIRING' then least(greatest(cardinality(delays), 1), 3) else 0 end)
);
comment on table public.store_alert_settings is 'Alertes du magasin réglées par un établissement ; sans ligne, l''alerte garde ses valeurs de départ.';

-- -----------------------------------------------------------------------------
-- Reprise : seuils et blocages actuels
-- -----------------------------------------------------------------------------
create function app.batch_number(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  -- Espaces invisibles retirés, espaces insécables, tabulations et doubles espaces ramenés à un seul : copié-collé, un même numéro reste le même.
  select nullif(btrim(regexp_replace(regexp_replace(upper(p_text), U&'[\200B-\200D\2060\FEFF]', '', 'g'), U&'[\0009-\000D\0020\0085\00A0\2000-\200A\2028\2029\202F\205F\3000]+', ' ', 'g')), '')
$$;
comment on function app.batch_number is 'Numéro de lot tel que le magasin le garde et le compare.';
do $$
begin
  perform set_config('sigap.store_lot_correction', 'on', true);
  update public.store_lots set batch_number = app.batch_number(batch_number), correction_reason = coalesce(correction_reason, 'Espaces en trop retirés')
  where batch_number is distinct from app.batch_number(batch_number);
  perform set_config('sigap.store_lot_correction', '', true);
end;
$$;

insert into public.store_item_rules (organization_id, facility_id, item_id, critical_level, maximum_level, created_by)
select i.organization_id, f.id, i.id, i.critical_level, i.maximum_level, null
from public.store_items i join public.facilities f on f.organization_id = i.organization_id
where i.critical_level > 0 or i.maximum_level is not null;

-- Un même numéro bloqué sur plusieurs entrées ne donne qu'un blocage : le premier.
insert into public.store_lot_holds (organization_id, facility_id, item_id, lot_id, hold_type, reason, started_at, started_by)
select distinct on (l.facility_id, l.item_id, coalesce(l.batch_number, l.id::text))
       l.organization_id, l.facility_id, l.item_id, l.id, 'BLOCKED', l.block_reason, l.blocked_at, l.blocked_by
from public.store_lots l where l.blocked_at is not null
order by l.facility_id, l.item_id, coalesce(l.batch_number, l.id::text), l.blocked_at;

alter table public.store_items drop column critical_level, drop column maximum_level;
alter table public.store_lots drop column blocked_at, drop column blocked_by, drop column block_reason;

-- -----------------------------------------------------------------------------
-- Journal, verrous, lecture
-- -----------------------------------------------------------------------------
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
    when 'store_lots' then array['quantity_received', 'quantity_available', 'updated_at', 'updated_by']
      || case when current_setting('sigap.store_lot_correction', true) = 'on' then array['batch_number', 'expiry_date', 'correction_reason'] else array[]::text[] end
    when 'store_requests' then array['status', 'ended_at', 'ended_by', 'end_reason', 'updated_at', 'updated_by']
    -- Un article décrit en toutes lettres se rattache une fois à un article du magasin.
    when 'store_request_items' then array['quantity_served', 'updated_at', 'updated_by']
      || case when to_jsonb(old) ->> 'item_id' is null then array['item_id', 'description', 'unit_label', 'quantity_requested', 'note'] else array[]::text[] end
    when 'store_handovers' then case when to_jsonb(old) ->> 'status' = 'IN_TRANSIT' then array['status', 'received_by', 'received_at', 'cancelled_at', 'cancelled_by', 'cancel_reason']
                                      when to_jsonb(old) ->> 'status' = 'RECEIVED' and to_jsonb(new) ->> 'status' = 'CANCELLED'
                                      then array['status', 'cancelled_at', 'cancelled_by', 'cancel_reason'] end
    when 'store_items' then array['name', 'category_id', 'unit_label', 'purchase_unit', 'units_per_purchase_unit', 'issue_unit', 'consumption_unit',
                                  'notes', 'status', 'status_reason', 'updated_at', 'updated_by']
    when 'store_locations' then array['parent_id', 'level', 'code', 'full_code', 'name', 'description', 'is_active', 'updated_at', 'updated_by']
    when 'store_item_rules' then array['is_watched', 'critical_level', 'safety_level', 'minimum_level', 'maximum_level', 'lead_days', 'reorder_quantity',
                                       'lot_tracking', 'updated_at', 'updated_by']
    when 'store_category_rules' then array['lot_tracking', 'location_id', 'instructions', 'updated_at', 'updated_by']
    when 'store_alert_settings' then array['is_active', 'delays', 'updated_at', 'updated_by']
    -- Une quarantaine ou un blocage se termine une fois ; le suivant est une autre ligne.
    when 'store_lot_holds' then case when to_jsonb(old) ->> 'ended_at' is null then array['ended_at', 'ended_by', 'end_reason'] end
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

do $$
declare
  t text;
begin
  foreach t in array array['store_item_rules', 'store_category_rules', 'store_lot_holds', 'store_alert_settings'] loop
    if t <> 'store_lot_holds' then
      execute format('create trigger set_created_by before insert on public.%I for each row execute function app.set_created_by()', t);
      execute format('create trigger set_updated_at before update on public.%I for each row execute function app.set_updated_at()', t);
    end if;
    execute format('create trigger audit after insert or update or delete on public.%I
                      for each row execute function app.audit_row(''store'')', t);
    execute format('create trigger guard_change before update or delete on public.%I for each row execute function app.guard_store()', t);
    execute format('create trigger guard_truncate before truncate on public.%I for each statement execute function app.guard_store()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke insert, update, delete, truncate, references, trigger on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated
                      using (organization_id = (select app.current_organization_id()) and app.has_permission(''store.view'', facility_id))', t || '_select', t);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Aides
-- -----------------------------------------------------------------------------
create or replace function app.check_store_view_right(p_facility_id uuid)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('store.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au magasin de cet établissement.' using errcode = '42501';
  end if;
  return app.current_organization_id();
end;
$$;
comment on function app.check_store_view_right is 'Refuse qui ne consulte pas le magasin de cet établissement ; renvoie l''organisation.';

drop function app.check_store_levels(integer, integer);
create function app.check_store_levels(p_critical integer, p_safety integer, p_minimum integer, p_maximum integer)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_critical is null or p_critical not between 0 and 1000000 then
    raise exception 'Seuil critique : entre 0 (aucun) et 1 000 000.' using errcode = '22023';
  end if;
  if p_safety not between 1 and 1000000 or p_minimum not between 1 and 1000000 or p_maximum not between 1 and 1000000 then
    raise exception 'Stock de sécurité, minimum et maximum : entre 1 et 1 000 000, ou laissés vides.' using errcode = '22023';
  end if;
  if p_safety < p_critical then
    raise exception 'Le stock de sécurité ne peut pas être sous le seuil critique.' using errcode = '22023';
  end if;
  if p_minimum < greatest(p_critical, p_safety) then
    raise exception 'Le stock minimum ne peut pas être sous le seuil critique ni sous le stock de sécurité.' using errcode = '22023';
  end if;
  if p_maximum <= greatest(p_critical, p_safety, p_minimum) then
    raise exception 'Le stock maximum doit dépasser tous les autres seuils.' using errcode = '22023';
  end if;
end;
$$;
comment on function app.check_store_levels is 'Ordre des seuils : critique <= sécurité <= minimum < maximum.';

create function app.store_order_level(p_rule public.store_item_rules)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case when p_rule.is_watched then coalesce(p_rule.minimum_level, p_rule.safety_level, nullif(p_rule.critical_level, 0)) end
$$;
comment on function app.store_order_level is 'Niveau à partir duquel un achat est proposé : le minimum, sinon le stock de sécurité, sinon le seuil critique.';

create function app.store_restock(p_rule public.store_item_rules, p_available bigint, p_expected bigint, p_pack integer)
returns bigint
language sql
immutable
set search_path = ''
as $$
  -- p_available est négatif quand les services attendent plus que le stock : il faut aussi de quoi les servir.
  -- Déjà demandé ou commandé (p_expected) : ne se propose pas deux fois.
  select case when x.level is null or x.net > x.level then 0
              -- Sans dépasser le maximum, sauf si le stock restait alors au niveau où l'achat se propose.
              when p_rule.maximum_level is not null and floor(y.units / p_pack) * p_pack + x.net > x.level then floor(y.units / p_pack)::bigint
              else ceil(y.units / p_pack)::bigint end
  from (select app.store_order_level(p_rule)::bigint as level, p_available + p_expected as net) x
  cross join lateral (
    -- Autant de fois la quantité habituelle qu'il en faut pour repasser au-dessus du niveau.
    select case when p_rule.reorder_quantity is not null
                then least(ceil((x.level - x.net + 1)::numeric / p_rule.reorder_quantity) * p_rule.reorder_quantity, p_rule.maximum_level - x.net)
                else (coalesce(p_rule.maximum_level, x.level * 2) - x.net)::numeric end as units) y
$$;
comment on function app.store_restock is
  'Conditionnements d''achat entiers à commander : la quantité habituelle, dans la limite du maximum ; sinon jusqu''au maximum ; sinon jusqu''au double du niveau de commande.';

create function app.store_expected(p_facility_id uuid)
returns table (item_id uuid, on_order bigint, in_progress bigint)
language sql
stable
set search_path = ''
as $$
  -- on_order : bon signé, pas encore livré. in_progress : demandé ou en préparation, pas encore signé.
  select y.item_id, sum(y.on_order)::bigint, sum(y.in_progress)::bigint
  from (
    select coalesce(x.store_item_id, i.id) as item_id, 0::bigint as on_order,
           greatest(x.quantity - app.purchase_item_ordered(x.id), 0)::bigint * x.units_per_unit as in_progress
    from public.purchase_requests r
    join public.purchase_request_items x on x.purchase_request_id = r.id
    left join public.store_items i on i.product_id = x.product_id
    where r.facility_id = p_facility_id and r.status in ('TO_PRICE', 'SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED')
    union all
    select coalesce(x.store_item_id, i.id), case when c.status = 'ISSUED' then q.units else 0 end, case when c.status <> 'ISSUED' then q.units else 0 end
    from public.purchase_orders c
    join public.purchase_order_items o on o.purchase_order_id = c.id
    join public.purchase_request_items x on x.id = o.purchase_request_item_id
    left join public.store_items i on i.product_id = x.product_id
    cross join lateral (select greatest(o.quantity::bigint * o.units_per_unit - app.purchase_item_received(o.id), 0) as units) q
    where c.facility_id = p_facility_id and c.status in ('TO_APPROVE', 'TO_SIGN', 'ISSUED')) y
  where y.item_id is not null
  group by y.item_id
$$;
comment on function app.store_expected is 'Quantités attendues des fournisseurs, en unités de stock, par article.';

create function app.store_lot_tracking(p_facility_id uuid, p_item public.store_items)
returns text
language sql
stable
set search_path = ''
as $$
  select case when p_item.kind = 'MEDICAL' then 'REQUIRED' else coalesce(
    (select r.lot_tracking from public.store_item_rules r where r.facility_id = p_facility_id and r.item_id = p_item.id),
    (select r.lot_tracking from public.store_category_rules r where r.facility_id = p_facility_id and r.category_id = p_item.category_id),
    (select r.lot_tracking from public.store_categories c join public.store_category_rules r on r.category_id = c.parent_id and r.facility_id = p_facility_id
     where c.id = p_item.category_id), 'NONE') end
$$;
comment on function app.store_lot_tracking is 'Numéro de lot à l''entrée : obligatoire, facultatif ou sans ; toujours obligatoire pour un produit médical.';

create function app.store_home_location(p_facility_id uuid, p_item public.store_items)
returns uuid
language sql
stable
set search_path = ''
as $$
  select l.id from (
    select x.location_id, 1 as rank from public.store_item_locations x where x.facility_id = p_facility_id and x.item_id = p_item.id and x.is_primary
    union all
    select r.location_id, 2 from public.store_category_rules r where r.facility_id = p_facility_id and r.category_id = p_item.category_id
    union all
    select r.location_id, 3 from public.store_categories c join public.store_category_rules r on r.category_id = c.parent_id and r.facility_id = p_facility_id
    where c.id = p_item.category_id) y
  join public.store_locations l on l.id = y.location_id and l.is_active
  order by y.rank limit 1
$$;
comment on function app.store_home_location is 'Où ranger un article : son emplacement principal, sinon celui de sa sous-catégorie, sinon celui de sa catégorie.';

create function app.store_lot_shares(p_lot public.store_lots, p_other_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_lot.id = p_other_id
      or (p_lot.batch_number is not null
          and exists (select 1 from public.store_lots o where o.id = p_other_id and o.facility_id = p_lot.facility_id
                        and o.item_id = p_lot.item_id and o.batch_number = p_lot.batch_number))
$$;
comment on function app.store_lot_shares is 'Même entrée, ou même numéro de lot du même article.';

create function app.store_lot_hold(p_lot public.store_lots)
returns uuid
language sql
stable
set search_path = ''
as $$
  select h.id from public.store_lot_holds h
  where h.facility_id = p_lot.facility_id and h.item_id = p_lot.item_id and h.ended_at is null and app.store_lot_shares(p_lot, h.lot_id)
  order by h.started_at limit 1
$$;
comment on function app.store_lot_hold is 'Quarantaine ou blocage en cours sur ce lot, s''il y en a un.';

create function app.store_lot_state(p_lot public.store_lots)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_lot.expiry_date < app.org_today(p_lot.organization_id) then 'EXPIRED'
    when p_lot.batch_number is not null
         and exists (select 1 from public.store_items i
                     join public.pharmacy_batches b on b.product_id = i.product_id and app.batch_number(b.batch_number) = p_lot.batch_number
                     where i.id = p_lot.item_id and b.status = 'RECALLED') then 'RECALLED'
    else coalesce((select h.hold_type from public.store_lot_holds h where h.id = app.store_lot_hold(p_lot)), 'USABLE') end
$$;
comment on function app.store_lot_state is 'État d''un lot : utilisable, périmé, rappelé par la pharmacie, en quarantaine ou bloqué.';

create or replace function app.store_lot_usable(p_lot public.store_lots)
returns boolean
language sql
stable
set search_path = ''
as $$ select app.store_lot_state(p_lot) = 'USABLE' $$;

create function app.store_alerts_in_use(p_facility_id uuid, p_organization_id uuid)
returns table (alert_key text, is_active boolean, delays integer[], locked boolean, updated_at timestamptz)
language sql
stable
set search_path = ''
as $$
  -- Valeurs de départ : la péremption part du délai déjà réglé à la pharmacie, qui valait aussi pour le magasin.
  select d.key, coalesce(s.is_active, true), coalesce(s.delays, d.delays), d.key in ('OUT_OF_STOCK', 'EXPIRED', 'HELD'), s.updated_at
  from (select v.key, v.n, case v.key when 'EXPIRING' then (select array_agg(distinct x order by x desc) from unnest(array[y.days, 60, 30]) x where x = y.days or x < y.days)
                                 when 'DELIVERY' then array[0] when 'PURCHASE' then array[3] else array[]::integer[] end as delays
        from unnest(array['OUT_OF_STOCK', 'CRITICAL', 'MINIMUM', 'NO_LEVEL', 'EXPIRED', 'EXPIRING', 'HELD', 'DELIVERY', 'PURCHASE']) with ordinality as v (key, n)
        cross join (select app.pharmacy_expiry_alert_days(p_organization_id) as days) y) d
  left join public.store_alert_settings s on s.facility_id = p_facility_id and s.alert_key = d.key
  order by d.n
$$;
comment on function app.store_alerts_in_use is 'Alertes du magasin et leurs délais, tels que réglés ou, sinon, de départ.';

create function app.store_order_due(p_order public.purchase_orders)
returns date
language sql
stable
set search_path = ''
as $$
  select coalesce(p_order.expected_on, p_order.order_date + (
    select max(r.lead_days) from public.purchase_order_items i join public.store_item_rules r on r.item_id = i.store_item_id and r.facility_id = p_order.facility_id
    where i.purchase_order_id = p_order.id and app.purchase_item_received(i.id) < i.quantity::bigint * i.units_per_unit))
$$;
comment on function app.store_order_due is 'Date de livraison prévue sur le bon, sinon d''après le délai habituel des articles qui restent à livrer.';

-- -----------------------------------------------------------------------------
-- Régler un article, une catégorie, une alerte
-- -----------------------------------------------------------------------------
drop function public.set_store_item_levels(uuid, integer, integer, timestamptz);

create function app.lock_store_item_rule(p_facility_id uuid, p_item_id uuid, p_expected_updated_at timestamptz)
returns public.store_item_rules
language plpgsql
set search_path = ''
as $$
declare
  v_org uuid := app.check_store_settings_right(p_facility_id);
  v_row public.store_item_rules;
begin
  -- Le verrou de l'article évite que deux personnes créent la même règle.
  perform 1 from public.store_items i where i.id = p_item_id and i.organization_id = v_org for no key update;
  if not found then
    raise exception 'Cet article est introuvable.' using errcode = 'P0002';
  end if;
  select r.* into v_row from public.store_item_rules r where r.facility_id = p_facility_id and r.item_id = p_item_id for update;
  if v_row.updated_at is distinct from p_expected_updated_at then
    raise exception 'Les règles de cet article ont été modifiées entre-temps. Rechargez la page.' using errcode = '40001';
  end if;
  if v_row.id is null then
    v_row.organization_id := v_org;
    v_row.facility_id := p_facility_id;
    v_row.item_id := p_item_id;
    v_row.is_watched := true;
  end if;
  return v_row;
end;
$$;
comment on function app.lock_store_item_rule is 'Verrouille la règle d''un article, ou prépare celle qui n''existe pas encore.';

create function public.save_store_item_rule(p_facility_id uuid, p_item_id uuid, p_is_watched boolean, p_critical_level integer, p_safety_level integer,
                                            p_minimum_level integer, p_maximum_level integer, p_lead_days integer, p_reorder_quantity integer,
                                            p_reason text default null, p_expected_updated_at timestamptz default null)
returns public.store_item_rules
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_row    public.store_item_rules := app.lock_store_item_rule(p_facility_id, p_item_id, p_expected_updated_at);
begin
  perform app.check_store_levels(p_critical_level, p_safety_level, p_minimum_level, p_maximum_level);
  if p_is_watched is null then
    raise exception 'Dites si cet article est surveillé.' using errcode = '22023';
  end if;
  if p_lead_days not between 1 and 365 then
    raise exception 'Délai d''approvisionnement : de 1 à 365 jours, ou laissé vide.' using errcode = '22023';
  end if;
  if p_reorder_quantity not between 1 and 1000000 then
    raise exception 'Quantité à commander : entre 1 et 1 000 000, ou laissée vide.' using errcode = '22023';
  end if;
  if not p_is_watched and v_row.is_watched and v_reason is null then
    raise exception 'Indiquez pourquoi cet article n''est plus surveillé.' using errcode = '22023';
  end if;
  perform app.set_audit_reason(v_reason);
  if v_row.id is null then
    insert into public.store_item_rules (organization_id, facility_id, item_id, is_watched, critical_level, safety_level, minimum_level, maximum_level,
                                         lead_days, reorder_quantity)
    values (v_row.organization_id, p_facility_id, p_item_id, p_is_watched, p_critical_level, p_safety_level, p_minimum_level, p_maximum_level,
            p_lead_days, p_reorder_quantity)
    returning * into v_row;
  else
    update public.store_item_rules
       set is_watched = p_is_watched, critical_level = p_critical_level, safety_level = p_safety_level, minimum_level = p_minimum_level,
           maximum_level = p_maximum_level, lead_days = p_lead_days, reorder_quantity = p_reorder_quantity
     where id = v_row.id returning * into v_row;
  end if;
  perform app.set_audit_reason(null);
  return v_row;
end;
$$;
comment on function public.save_store_item_rule is 'Règle les seuils, le délai et la quantité à commander d''un article dans un établissement (store.manage_settings).';

create function public.set_store_lot_tracking(p_facility_id uuid, p_item_id uuid, p_tracking text, p_reason text default null, p_expected_updated_at timestamptz default null)
returns public.store_item_rules
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_row    public.store_item_rules := app.lock_store_item_rule(p_facility_id, p_item_id, p_expected_updated_at);
  v_item   public.store_items;
  v_before text;
begin
  select i.* into v_item from public.store_items i where i.id = p_item_id;
  if v_item.kind = 'MEDICAL' then
    raise exception 'Le numéro de lot d''un produit médical est toujours obligatoire.' using errcode = '22023';
  end if;
  if p_tracking is not null and p_tracking not in ('REQUIRED', 'OPTIONAL', 'NONE') then
    raise exception 'Suivi du lot : obligatoire, facultatif, sans, ou comme la catégorie.' using errcode = '22023';
  end if;
  v_before := app.store_lot_tracking(p_facility_id, v_item);
  perform app.set_audit_reason(v_reason);
  if v_row.id is null then
    insert into public.store_item_rules (organization_id, facility_id, item_id, lot_tracking)
    values (v_row.organization_id, p_facility_id, p_item_id, p_tracking) returning * into v_row;
  else
    update public.store_item_rules set lot_tracking = p_tracking where id = v_row.id returning * into v_row;
  end if;
  perform app.set_audit_reason(null);
  if v_before = 'REQUIRED' and app.store_lot_tracking(p_facility_id, v_item) <> 'REQUIRED' and v_reason is null then
    raise exception 'Indiquez pourquoi le numéro de lot n''est plus obligatoire pour cet article.' using errcode = '22023';
  end if;
  return v_row;
end;
$$;
comment on function public.set_store_lot_tracking is 'Numéro de lot d''une fourniture à l''entrée ; vide : comme sa catégorie (store.manage_settings).';

create function public.save_store_category_rule(p_facility_id uuid, p_category_id uuid, p_location_id uuid, p_instructions text, p_lot_tracking text,
                                                p_reason text default null, p_expected_updated_at timestamptz default null)
returns public.store_category_rules
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.check_store_settings_right(p_facility_id);
  v_text   text := app.optional_text(p_instructions, 300, 'Consigne');
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_cat    public.store_categories;
  v_row    public.store_category_rules;
  v_parent text;
begin
  select c.* into v_cat from public.store_categories c where c.id = p_category_id and c.organization_id = v_org for no key update;
  if v_cat.id is null then
    raise exception 'Cette catégorie est introuvable.' using errcode = 'P0002';
  end if;
  select r.* into v_row from public.store_category_rules r where r.facility_id = p_facility_id and r.category_id = p_category_id for update;
  if v_row.updated_at is distinct from p_expected_updated_at then
    raise exception 'Les règles de cette catégorie ont été modifiées entre-temps. Rechargez la page.' using errcode = '40001';
  end if;
  if p_lot_tracking is not null and p_lot_tracking not in ('REQUIRED', 'OPTIONAL', 'NONE') then
    raise exception 'Suivi du lot : obligatoire, facultatif ou sans.' using errcode = '22023';
  end if;
  if v_cat.kind = 'MEDICAL' and p_lot_tracking is not null then
    raise exception 'Le numéro de lot d''un produit médical est toujours obligatoire : il ne se règle pas par catégorie.' using errcode = '22023';
  end if;
  -- Sans réglage, une sous-catégorie suit sa catégorie : on compare ce qui s'applique vraiment, avant et après.
  select r.lot_tracking into v_parent from public.store_category_rules r where r.facility_id = p_facility_id and r.category_id = v_cat.parent_id;
  if coalesce(v_row.lot_tracking, v_parent, 'NONE') = 'REQUIRED' and coalesce(p_lot_tracking, v_parent, 'NONE') <> 'REQUIRED' and v_reason is null then
    raise exception 'Indiquez pourquoi le numéro de lot n''est plus obligatoire dans cette catégorie.' using errcode = '22023';
  end if;
  if p_location_id is distinct from v_row.location_id then
    perform app.store_open_location(p_facility_id, p_location_id);
  end if;
  perform app.set_audit_reason(v_reason);
  if v_row.id is null then
    insert into public.store_category_rules (organization_id, facility_id, category_id, location_id, instructions, lot_tracking)
    values (v_org, p_facility_id, p_category_id, p_location_id, v_text, p_lot_tracking) returning * into v_row;
  else
    update public.store_category_rules set location_id = p_location_id, instructions = v_text, lot_tracking = p_lot_tracking
    where id = v_row.id returning * into v_row;
  end if;
  perform app.set_audit_reason(null);
  return v_row;
end;
$$;
comment on function public.save_store_category_rule is 'Où ranger une catégorie, avec quelle consigne, et son suivi des lots (store.manage_settings).';

create function public.store_alerts(p_facility_id uuid)
returns table (alert_key text, is_active boolean, delays integer[], locked boolean, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := app.check_store_view_right(p_facility_id);
begin
  return query select * from app.store_alerts_in_use(p_facility_id, v_org);
end;
$$;
comment on function public.store_alerts is 'Alertes du magasin d''un établissement et leurs délais (store.view).';

create function public.save_store_alert(p_facility_id uuid, p_alert_key text, p_is_active boolean, p_delays integer[], p_reason text default null,
                                        p_expected_updated_at timestamptz default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org    uuid := app.check_store_settings_right(p_facility_id);
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_now    record;
  v_delays integer[];
begin
  perform pg_advisory_xact_lock(hashtextextended('store_alerts:' || p_facility_id::text, 0));
  select a.* into v_now from app.store_alerts_in_use(p_facility_id, v_org) a where a.alert_key = p_alert_key;
  if v_now.alert_key is null then
    raise exception 'Alerte inconnue.' using errcode = '22023';
  end if;
  if v_now.updated_at is distinct from p_expected_updated_at then
    raise exception 'Cette alerte a été modifiée entre-temps. Rechargez la page.' using errcode = '40001';
  end if;
  if p_is_active is null then
    raise exception 'Dites si l''alerte est activée.' using errcode = '22023';
  end if;
  if v_now.locked and not p_is_active then
    raise exception 'Les alertes de rupture, de produit périmé et de lot bloqué ne se désactivent pas.' using errcode = '22023';
  end if;
  if v_now.is_active and not p_is_active and v_reason is null then
    raise exception 'Indiquez pourquoi cette alerte est désactivée.' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct x order by x desc), array[]::integer[]) into v_delays from unnest(p_delays) x;
  if p_alert_key = 'EXPIRING' then
    if cardinality(v_delays) not between 1 and 3 or array_position(v_delays, null) is not null or v_delays[1] > 730 or v_delays[cardinality(v_delays)] < 1 then
      raise exception 'Péremption : de un à trois délais, entre 1 et 730 jours.' using errcode = '22023';
    end if;
  elsif p_alert_key in ('DELIVERY', 'PURCHASE') then
    if cardinality(v_delays) <> 1 or v_delays[1] is null or v_delays[1] not between 0 and 90 then
      raise exception 'Indiquez un délai entre 0 et 90 jours.' using errcode = '22023';
    end if;
  elsif cardinality(v_delays) > 0 then
    raise exception 'Cette alerte n''a pas de délai.' using errcode = '22023';
  end if;
  perform app.set_audit_reason(v_reason);
  insert into public.store_alert_settings as s (organization_id, facility_id, alert_key, is_active, delays)
  values (v_org, p_facility_id, p_alert_key, p_is_active, v_delays)
  on conflict (facility_id, alert_key) do update set is_active = excluded.is_active, delays = excluded.delays;
  perform app.set_audit_reason(null);
end;
$$;
comment on function public.save_store_alert is 'Active ou désactive une alerte du magasin et règle ses délais (store.manage_settings).';

-- -----------------------------------------------------------------------------
-- Lots : quarantaine, blocage, remise en stock
-- -----------------------------------------------------------------------------
drop function public.set_store_lot_blocked(uuid, boolean, text);

create function public.hold_store_lot(p_lot_id uuid, p_hold_type text, p_reason text, p_current_hold_id uuid default null)
returns public.store_lot_holds
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_lot    public.store_lots;
  v_open   public.store_lot_holds;
  v_row    public.store_lot_holds;
begin
  select l.* into v_lot from public.store_lots l where l.id = p_lot_id and l.organization_id = app.current_organization_id();
  if v_lot.id is not null then
    perform app.lock_store_stock(v_lot.facility_id, array[v_lot.item_id]);
  end if;
  v_lot := app.lock_store_lot(p_lot_id);
  if p_hold_type is null or p_hold_type not in ('QUARANTINE', 'BLOCKED') then
    raise exception 'Choisissez : quarantaine ou blocage.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi ce lot ne doit plus sortir.' using errcode = '22023';
  end if;
  select h.* into v_open from public.store_lot_holds h where h.id = app.store_lot_hold(v_lot) for update;
  if v_open.id is distinct from p_current_hold_id or v_open.hold_type = p_hold_type then
    raise exception 'L''état de ce lot a changé entre-temps. Rechargez la page.' using errcode = '40001';
  end if;
  if v_open.id is not null then
    update public.store_lot_holds
       set ended_at = now(), ended_by = auth.uid(), end_reason = case p_hold_type when 'BLOCKED' then 'Passé en blocage' else 'Passé en quarantaine' end
     where id = v_open.id;
  end if;
  insert into public.store_lot_holds (organization_id, facility_id, item_id, lot_id, hold_type, reason, started_by)
  values (v_lot.organization_id, v_lot.facility_id, v_lot.item_id, v_lot.id, p_hold_type, v_reason, auth.uid())
  returning * into v_row;
  perform app.emit_event('store.lot_held', 'store_lot', v_lot.id, v_lot.facility_id, jsonb_build_object('hold_type', p_hold_type));
  return v_row;
end;
$$;
comment on function public.hold_store_lot is 'Met un lot en quarantaine ou le bloque, avec un motif : il ne sort plus et ne compte plus comme disponible (store.manage_stock).';

create function public.release_store_lot(p_hold_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_row    public.store_lot_holds;
  v_kind   text;
begin
  select h.* into v_row from public.store_lot_holds h where h.id = p_hold_id and h.organization_id = app.current_organization_id();
  if v_row.id is null then
    raise exception 'Ce lot est introuvable.' using errcode = 'P0002';
  end if;
  select i.kind into v_kind from public.store_items i where i.id = v_row.item_id;
  if v_row.facility_id not in (select app.current_facility_ids())
     or not app.has_permission(case v_kind when 'MEDICAL' then 'store.release_medical' else 'store.manage_stock' end, v_row.facility_id) then
    raise exception '%', case v_kind when 'MEDICAL' then 'Un lot médical est remis en stock par le pharmacien.'
                                     else 'Vous n''avez pas le droit de gérer le stock du magasin.' end using errcode = '42501';
  end if;
  if v_reason is null then
    raise exception 'Indiquez ce qui a été vérifié avant de remettre ce lot en stock.' using errcode = '22023';
  end if;
  perform app.lock_store_stock(v_row.facility_id, array[v_row.item_id]);
  select h.* into v_row from public.store_lot_holds h where h.id = p_hold_id for update;
  if v_row.ended_at is not null then
    raise exception 'L''état de ce lot a changé entre-temps. Rechargez la page.' using errcode = '40001';
  end if;
  update public.store_lot_holds set ended_at = now(), ended_by = auth.uid(), end_reason = v_reason where id = p_hold_id;
  perform app.emit_event('store.lot_released', 'store_lot', v_row.lot_id, v_row.facility_id, '{}'::jsonb);
end;
$$;
comment on function public.release_store_lot is
  'Remet en stock un lot en quarantaine ou bloqué : le magasinier pour une fourniture (store.manage_stock), le pharmacien pour un produit médical (store.release_medical).';

-- Qui consulte le magasin voit tout ; le pharmacien, les produits médicaux.
create function app.store_lot_reader(p_facility_id uuid)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not (app.has_permission('store.view', p_facility_id) or app.has_permission('store.release_medical', p_facility_id)) then
    raise exception 'Vous n''avez pas accès aux lots du magasin de cet établissement.' using errcode = '42501';
  end if;
  return app.has_permission('store.view', p_facility_id);
end;
$$;
comment on function app.store_lot_reader is 'Vrai : tous les lots ; faux : seulement les produits médicaux ; sinon, refusé.';

create function public.store_lot_states(p_facility_id uuid)
returns table (lot_id uuid, item_id uuid, item_name varchar, kind varchar, unit_label varchar, batch_number varchar, expiry_date date, quantity integer,
               state text, places text, received_on date, hold_id uuid, hold_type varchar, hold_reason varchar, held_at timestamptz, held_by_name varchar,
               can_hold boolean, can_release boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_all boolean := app.store_lot_reader(p_facility_id);
begin
  return query
  select l.id, i.id, i.name, i.kind, i.unit_label, l.batch_number, l.expiry_date, l.quantity_available, app.store_lot_state(l),
         (select string_agg(coalesce(s.full_code, 'à ranger'), ', ' order by s.full_code) from app.store_lot_places p left join public.store_locations s on s.id = p.location_id
          where p.lot_id = l.id),
         r.received_on, h.id, h.hold_type, h.reason, h.started_at, pr.display_name::varchar,
         app.has_permission('store.manage_stock', p_facility_id),
         h.id is not null and app.has_permission(case i.kind when 'MEDICAL' then 'store.release_medical' else 'store.manage_stock' end, p_facility_id)
  from public.store_lots l
  join public.store_items i on i.id = l.item_id
  join public.store_receipts r on r.id = l.receipt_id
  left join public.store_lot_holds h on h.id = app.store_lot_hold(l)
  left join public.profiles pr on pr.id = h.started_by
  where l.facility_id = p_facility_id and l.quantity_available > 0 and (v_all or i.kind = 'MEDICAL')
  order by l.expiry_date nulls last, i.name, l.batch_number, r.received_on, l.id;
end;
$$;
-- Remplacée par store_lot_states, qui dit aussi ce qui est rappelé.
drop function public.store_recalled_lots(uuid, uuid);
comment on function public.store_lot_states is 'Lots en stock avec leur état (store.view), ou seulement les médicaux (store.release_medical).';

create function public.store_lot_hold_history(p_facility_id uuid, p_search text default null, p_offset integer default 0, p_limit integer default 50)
returns table (id uuid, item_id uuid, item_name varchar, batch_number varchar, hold_type varchar, reason varchar, started_at timestamptz, started_by_name varchar,
               ended_at timestamptz, ended_by_name varchar, end_reason varchar)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_all    boolean := app.store_lot_reader(p_facility_id);
  v_search text := app.normalize_text(app.optional_text(p_search, 100, 'Recherche'));
begin
  return query
  select h.id, i.id, i.name, l.batch_number, h.hold_type, h.reason, h.started_at, a.display_name::varchar, h.ended_at, b.display_name::varchar, h.end_reason
  from public.store_lot_holds h
  join public.store_items i on i.id = h.item_id
  join public.store_lots l on l.id = h.lot_id
  join public.profiles a on a.id = h.started_by
  left join public.profiles b on b.id = h.ended_by
  where h.facility_id = p_facility_id and (v_all or i.kind = 'MEDICAL')
    and (coalesce(v_search, '') = '' or strpos(app.normalize_text(i.name || ' ' || coalesce(l.batch_number, '')), v_search) > 0)
  order by h.started_at desc, h.id
  offset greatest(coalesce(p_offset, 0), 0) limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;
comment on function public.store_lot_hold_history is 'Quarantaines et blocages passés et en cours, les plus récents d''abord (store.view, ou les médicaux pour store.release_medical).';

-- Annulée puis ressaisie, l'entrée d'un lot en quarantaine ou bloqué reviendrait disponible sous un autre numéro.
create function app.check_store_receipt_cancel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.store_lots l where l.id = new.lot_id and app.store_lot_hold(l) is not null) then
    raise exception 'Un lot de cette entrée est en quarantaine ou bloqué : l''entrée ne s''annule qu''après sa remise en stock.' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger check_receipt_cancel before insert on public.store_movements
  for each row when (new.movement_type = 'RECEIPT_CANCEL') execute function app.check_store_receipt_cancel();

-- Lot corrigé à la pharmacie : le magasin suit, sauf si ce numéro est en quarantaine ou bloqué chez lui.
create or replace function app.sync_store_lot()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old   text := app.batch_number(old.batch_number);
  v_new   text := app.batch_number(new.batch_number);
  v_item  uuid;
  v_lots  uuid[];
  v_other date;
begin
  if coalesce(current_setting('sigap.pharmacy_batch_correction', true), '') <> new.id::text then
    return null;
  end if;
  select i.id into v_item from public.store_items i where i.product_id = new.product_id;
  if v_new <> v_old and v_item is not null then
    -- Seules les entrées passées par la pharmacie changent de numéro : les autres échapperaient au blocage, ou l'inverse.
    perform app.lock_store_stock(new.facility_id, array[v_item]);
    if exists (select 1 from public.store_lot_holds h join public.store_lots l on l.id = h.lot_id
               where h.facility_id = new.facility_id and h.item_id = v_item and h.ended_at is null and l.batch_number = v_old) then
      raise exception 'Le magasin a le lot % en quarantaine ou bloqué : son numéro ne se corrige qu''après sa remise en stock.', v_old using errcode = '22023';
    end if;
  end if;
  select coalesce(array_agg(l.id), array[]::uuid[]) into v_lots from public.store_lots l
  where l.facility_id = new.facility_id and l.item_id = v_item and l.batch_number = v_old
    and (v_new = v_old or app.store_lot_at_pharmacy(l.id));
  v_other := app.store_other_expiry(new.facility_id, v_item, v_new, new.expiry_date, v_lots);
  if v_other is not null then
    raise exception 'Le magasin a le lot % avec la péremption du %. Vérifiez les boîtes avec le magasinier : un même lot n''a qu''une date.',
      v_new, to_char(v_other, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  perform set_config('sigap.store_lot_correction', 'on', true);
  update public.store_lots set batch_number = v_new, expiry_date = new.expiry_date, correction_reason = 'Corrigé à la pharmacie'
  where id = any (v_lots) and (batch_number, expiry_date) is distinct from (v_new, new.expiry_date);
  perform set_config('sigap.store_lot_correction', '', true);
  return null;
end;
$$;

create or replace function public.correct_store_lot(p_lot_id uuid, p_batch_number text, p_expiry_date text, p_reason text)
returns store_lots
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason  text := app.optional_text(p_reason, 300, 'Motif');
  v_batch   text := app.batch_number(app.optional_text(p_batch_number, 50, 'Numéro de lot'));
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
  -- Renommé, un lot en quarantaine ou bloqué échapperait à sa quarantaine.
  if v_batch <> v_row.batch_number and app.store_lot_hold(v_row) is not null then
    raise exception 'Le lot % est en quarantaine ou bloqué : son numéro ne se corrige qu''après sa remise en stock.', v_row.batch_number using errcode = '22023';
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

-- -----------------------------------------------------------------------------
-- Entrées et rangement : suivi des lots, emplacement de la catégorie
-- -----------------------------------------------------------------------------
create or replace function app.insert_store_receipt(p_facility_id uuid, p_kind text, p_lines jsonb, p_supplier_id uuid,
  p_invoice_number text, p_delivery_note_number text, p_received_on date, p_notes text, p_request_id uuid, p_purchase_order_id uuid)
returns store_receipts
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
  v_tracking text;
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

    v_batch := app.batch_number(app.json_text(v_line, 'batch_number', 50, v_label || ' : numéro de lot'));
    v_tracking := app.store_lot_tracking(p_facility_id, v_item);
    if v_tracking = 'REQUIRED' and v_batch is null then
      raise exception '% : numéro de lot obligatoire.', v_label using errcode = '22023';
    elsif v_tracking = 'NONE' and v_batch is not null then
      raise exception '% : cet article est réglé sans numéro de lot.', v_label using errcode = '22023';
    end if;
    v_expiry := app.parse_expiry_date(v_line ->> 'expiry_date');
    if v_expiry is null and (v_batch is not null or btrim(coalesce(v_line ->> 'expiry_date', '')) <> '') then
      raise exception '% : date de péremption%, au format 31/03/2028 ou 03/2028.', v_label,
        case when v_batch is not null and btrim(coalesce(v_line ->> 'expiry_date', '')) = '' then ' obligatoire avec un numéro de lot' else ' illisible' end using errcode = '22023';
    end if;
    if v_expiry < v_today then
      raise exception '% : cet article est périmé, il n''entre pas en stock.', v_label using errcode = '22023';
    end if;
    if v_expiry > v_today + 3653 then
      raise exception '% : date de péremption invraisemblable (plus de 10 ans).', v_label using errcode = '22023';
    end if;
    if v_batch is not null then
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

create or replace function public.put_away_store_stock(p_facility_id uuid, p_item_ids uuid[] default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lot   public.store_lots;
  v_rec   record;
  v_qty   integer;
  v_count integer := 0;
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) or not app.has_permission('store.manage_stock', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de gérer le stock du magasin.' using errcode = '42501';
  end if;
  -- Mêmes verrous, dans le même ordre, qu'une remise en cours.
  perform app.lock_store_stock(p_facility_id, (select array_agg(distinct l.item_id) from public.store_lots l
    where l.facility_id = p_facility_id and l.quantity_available > 0 and (p_item_ids is null or l.item_id = any (p_item_ids))));
  for v_rec in
    select l.id, x.location_id from public.store_lots l
    join public.store_items i on i.id = l.item_id
    cross join lateral (select app.store_home_location(p_facility_id, i) as location_id) x
    where l.facility_id = p_facility_id and l.quantity_available > 0 and (p_item_ids is null or l.item_id = any (p_item_ids)) and x.location_id is not null
      and exists (select 1 from app.store_lot_places u where u.lot_id = l.id and u.location_id is null)
    order by l.item_id, l.id
  loop
    select l.* into v_lot from public.store_lots l where l.id = v_rec.id for update;
    select u.quantity into v_qty from app.store_lot_places u where u.lot_id = v_rec.id and u.location_id is null;
    continue when v_qty is null;
    perform app.insert_store_move(v_lot, null, app.store_open_location(p_facility_id, v_rec.location_id), v_qty, null, null);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

drop function public.store_deliveries(uuid);
create or replace function public.store_deliveries(p_facility_id uuid)
returns TABLE(order_id uuid, order_number varchar, supplier_name varchar, health boolean, medical boolean, order_date date, expected_on date,
  requester_name varchar, service_name varchar, can_receive boolean, order_item_id uuid, line_number integer, description varchar,
  unit_label varchar, store_item_id uuid, stock_unit varchar, units_per_unit integer, quantity_ordered integer, units_received bigint,
  units_left bigint, packaging_changed boolean, due_on date, is_late boolean, lot_tracking text)
language plpgsql
stable SECURITY DEFINER
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_receive boolean;
  v_late    integer;
  v_today   date := app.org_today(app.current_organization_id());
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('store.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au magasin de cet établissement.' using errcode = '42501';
  end if;
  v_receive := app.has_permission('store.receive', p_facility_id);
  -- Alerte désactivée : aucun retard signalé.
  select a.delays[1] into v_late from app.store_alerts_in_use(p_facility_id, app.current_organization_id()) a where a.alert_key = 'DELIVERY' and a.is_active;
  return query
  select o.id, o.order_number, o.supplier_name, o.kind = 'HEALTH', r.medical, o.order_date, o.expected_on, pr.display_name::varchar, sv.name::varchar,
         v_receive and app.may_receive_order(o),
         i.id, i.line_number, i.description, i.unit_label, i.store_item_id, s.unit_label, i.units_per_unit, i.quantity,
         x.received, greatest(i.quantity::bigint * i.units_per_unit - x.received, 0), coalesce(s.units_per_purchase_unit <> i.units_per_unit, false),
         app.store_order_due(o), coalesce(app.store_order_due(o) + v_late < v_today, false),
         case when s.id is not null then app.store_lot_tracking(p_facility_id, s) end
  from public.purchase_orders o
  join public.purchase_requests r on r.id = o.purchase_request_id
  join public.profiles pr on pr.id = o.requested_by
  left join public.services sv on sv.id = r.service_id
  join public.purchase_order_items i on i.purchase_order_id = o.id
  left join public.store_items s on s.id = i.store_item_id
  cross join lateral (select app.purchase_item_received(i.id) as received) x
  where o.facility_id = p_facility_id
    and (o.status = 'ISSUED' or (o.status = 'CLOSED' and app.purchase_order_correctable(o.id)))
    and exists (select 1 from public.purchase_order_items j
                where j.purchase_order_id = o.id and app.purchase_item_received(j.id) < j.quantity::bigint * j.units_per_unit)
  order by app.store_order_due(o) nulls last, o.order_number, i.line_number;
end;
$$;
comment on function public.store_deliveries is 'Commandes signées que le magasin attend, sans leurs prix, avec leur date prévue ou habituelle (store.view).';

-- -----------------------------------------------------------------------------
-- Fiche, achats
-- -----------------------------------------------------------------------------
drop function public.save_store_item(uuid, text, uuid, text, integer, integer, text, integer, text, text, text, timestamptz);
create or replace function public.save_store_item(p_id uuid, p_name text, p_category_id uuid, p_unit_label text,
  p_critical_level integer default null, p_maximum_level integer default null, p_purchase_unit text default null,
  p_units_per_purchase_unit integer default 1, p_notes text default null, p_status text default 'ACTIVE', p_status_reason text default null,
  p_expected_updated_at timestamptz default null, p_facility_id uuid default null)
returns store_items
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
  if p_id is not null and num_nonnulls(p_critical_level, p_maximum_level) > 0 then
    raise exception 'Les seuils d''un article existant se changent dans les règles de stock.' using errcode = '22023';
  end if;
  perform app.check_store_levels(coalesce(p_critical_level, 0), null, null, p_maximum_level);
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
                                    notes, status, status_reason)
    values (v_org, 'GENERAL', p_category_id, v_name, v_unit, v_pack, p_units_per_purchase_unit, app.optional_text(p_notes, 300, 'Remarques'), p_status, case when p_status <> 'ACTIVE' then v_reason end)
    returning * into v_row;
    -- Premiers seuils, pour l'établissement de la personne.
    if coalesce(p_critical_level, 0) > 0 or p_maximum_level is not null then
      perform app.check_store_settings_right(p_facility_id);
      insert into public.store_item_rules (organization_id, facility_id, item_id, critical_level, maximum_level)
      values (v_org, p_facility_id, v_row.id, coalesce(p_critical_level, 0), p_maximum_level);
    end if;
    return v_row;
  end if;
  select i.* into v_row from public.store_items i where i.id = p_id and i.organization_id = v_org for update;
  if v_row.id is null then
    raise exception 'Cet article est introuvable.' using errcode = 'P0002';
  end if;
  if v_row.kind <> 'GENERAL' then
    raise exception 'La fiche d''un produit médical est tenue par le pharmacien ; au magasin, seuls ses seuils et son emplacement se règlent.'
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
     set name = v_name, category_id = p_category_id,
         notes = app.optional_text(p_notes, 300, 'Remarques'), status = p_status,
         status_reason = case when p_status <> 'ACTIVE' then v_reason end
   where id = p_id returning * into v_row;
  return v_row;
exception when unique_violation then
  raise exception 'Un article porte déjà ce nom.' using errcode = '23505';
end;
$$;
comment on function public.save_store_item is 'Crée ou modifie une fourniture du magasin, avec ses premiers seuils à la création (store.manage_catalog).';

create or replace function public.purchase_medical_advice(p_facility_id uuid, p_pending boolean default true, p_since date default null)
returns TABLE(request_id uuid, request_number varchar, kind varchar, content_round integer, service_name varchar, reason varchar,
  priority varchar, needed_by date, requested_at timestamptz, requested_by_name varchar, status varchar, can_advise boolean, opinion varchar,
  opinion_reason varchar, advised_at timestamptz, advised_by_name varchar, items jsonb)
language plpgsql
stable SECURITY DEFINER
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_org   uuid := app.current_organization_id();
  v_today date;
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('purchasing.advise_medical', p_facility_id) then
    raise exception 'Vous n''avez pas accès aux avis sur les achats médicaux de cet établissement.' using errcode = '42501';
  end if;
  v_today := app.org_today(v_org);
  return query
  select r.id, r.request_number, r.kind, r.content_round, s.name::varchar, r.reason, r.priority, r.needed_by, r.requested_at,
         rq.display_name::varchar, r.status, coalesce(app.purchase_request_action(r) = 'ADVISE', false),
         a.decision, a.reason, a.decided_at, ad.display_name::varchar,
         (select jsonb_agg(jsonb_build_object(
                   'description', i.description, 'quantity', i.quantity, 'unit_label', i.unit_label, 'units_per_unit', i.units_per_unit,
                   'notes', i.notes, 'stock_unit', p.dispensing_unit,
                   'store_available', case when i.store_item_id is not null then
                     (select coalesce(sum(l.quantity_available), 0) from public.store_lots l
                      where l.facility_id = r.facility_id and l.item_id = i.store_item_id and l.quantity_available > 0 and app.store_lot_usable(l)) end,
                   'order_level', case when i.store_item_id is not null then coalesce(app.store_order_level(sr), 0) end,
                   'pharmacy_available', case when i.product_id is not null then
                     (select coalesce(sum(b.quantity_available), 0) from public.pharmacy_batches b
                      where b.facility_id = r.facility_id and b.product_id = i.product_id and b.status = 'AVAILABLE' and b.expiry_date >= v_today) end,
                   'pharmacy_minimum', p.minimum_stock) order by i.line_number)
          from public.purchase_request_items i
          left join public.store_item_rules sr on sr.item_id = i.store_item_id and sr.facility_id = r.facility_id
          left join public.pharmacy_products p on p.id = i.product_id
          where i.purchase_request_id = r.id)
  from public.purchase_requests r
  join public.profiles rq on rq.id = r.requested_by
  left join public.services s on s.id = r.service_id
  -- Dernier avis, renvoi compris, sur le contenu actuel.
  left join lateral (select x.* from public.purchase_approvals x
                     where x.purchase_request_id = r.id and x.capacity = 'MEDICAL' and x.round >= r.content_round
                     order by x.decided_at desc limit 1) a on true
  left join public.profiles ad on ad.id = a.decided_by
  where r.facility_id = p_facility_id and r.organization_id = v_org and r.medical
    and case when coalesce(p_pending, true)
             then a.id is null and r.status in ('TO_PRICE', 'SUBMITTED')
                  and 'MEDICAL' = any (app.purchase_missing_capacities(r, null, r.round))
             else a.decided_at >= app.org_day_start(v_org, coalesce(p_since, v_today - 90)) end
  order by case when coalesce(p_pending, true) then r.priority end desc,
           case when coalesce(p_pending, true) then r.requested_at end, a.decided_at desc
  limit 200;
end;
$$;

drop function public.store_purchase_needs(uuid);
create function public.store_purchase_needs(p_facility_id uuid)
returns table (item_id uuid, product_id uuid, kind varchar, name varchar, unit_label varchar, stock_unit varchar, units_per_unit integer, order_level integer,
               lead_days integer, quantity_available bigint, quantity_expected bigint, suggested_quantity bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_org uuid := app.check_store_view_right(p_facility_id);
begin
  return query
  with stock as (
    select i as item, r as rule, app.store_order_level(r) as level,
           (coalesce((select sum(l.quantity_available) from public.store_lots l
                              where l.facility_id = p_facility_id and l.item_id = i.id and l.quantity_available > 0 and app.store_lot_usable(l)), 0)
             - app.store_awaited(p_facility_id, i.id))::bigint as net,
           coalesce(e.on_order + e.in_progress, 0)::bigint as expected
    from public.store_item_rules r
    join public.store_items i on i.id = r.item_id
    left join app.store_expected(p_facility_id) e on e.item_id = i.id
    where r.facility_id = p_facility_id and i.organization_id = v_org and i.status = 'ACTIVE' and app.store_order_level(r) is not null
  )
  select (s.item).id, (s.item).product_id, (s.item).kind, (s.item).name, coalesce((s.item).purchase_unit, (s.item).unit_label), (s.item).unit_label,
         (s.item).units_per_purchase_unit, s.level, (s.rule).lead_days, greatest(s.net, 0), s.expected,
         app.store_restock(s.rule, s.net, s.expected, (s.item).units_per_purchase_unit)
  from stock s where s.net <= s.level
  order by (s.item).kind desc, (s.item).name;
end;
$$;
comment on function public.store_purchase_needs is
  'Articles arrivés au niveau où un achat se propose, et la quantité à commander, ce qui est déjà demandé ou commandé déduit (store.view).';

-- -----------------------------------------------------------------------------
-- État du stock
-- -----------------------------------------------------------------------------
drop function public.store_stock(uuid);
create function public.store_stock(p_facility_id uuid)
returns table (item_id uuid, kind varchar, category_id uuid, category varchar, subcategory varchar, code varchar, name varchar, unit_label varchar,
               purchase_unit varchar, units_per_purchase_unit integer, issue_unit varchar, consumption_unit varchar, units jsonb, status varchar,
               location_code varchar, stock_places text, quantity_to_put_away bigint, home_location_id uuid, storage_instructions varchar,
               is_watched boolean, critical_level integer, safety_level integer, minimum_level integer, maximum_level integer, lead_days integer,
               reorder_quantity integer, own_lot_tracking varchar, lot_tracking text, rule_updated_at timestamptz,
               quantity_physical bigint, quantity_usable bigint, quantity_reserved bigint, quantity_available bigint, quantity_blocked bigint,
               quantity_expired bigint, quantity_awaited bigint, quantity_expected bigint, quantity_in_progress bigint, quantity_issued bigint, next_expiry date, expiry_days integer,
               alerts text[], suggested_quantity bigint, stock_value bigint, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_org    uuid := app.check_store_view_right(p_facility_id);
  v_today  date := app.org_today(v_org);
  v_on     text[];
  v_delays integer[];
begin
  select array_agg(a.alert_key) into v_on from app.store_alerts_in_use(p_facility_id, v_org) a where a.is_active;
  select a.delays into v_delays from app.store_alerts_in_use(p_facility_id, v_org) a where a.alert_key = 'EXPIRING';
  return query
  with lots as (
    select l.item_id, l.quantity_available as qty, l.unit_cost, l.expiry_date, app.store_lot_state(l) as state
    from public.store_lots l where l.facility_id = p_facility_id
  ), s as (
    select l.item_id, coalesce(sum(l.qty), 0)::bigint as physical,
           coalesce(sum(l.qty) filter (where l.state = 'USABLE'), 0)::bigint as usable,
           coalesce(sum(l.qty) filter (where l.state in ('QUARANTINE', 'BLOCKED', 'RECALLED')), 0)::bigint as blocked,
           coalesce(sum(l.qty) filter (where l.state = 'EXPIRED'), 0)::bigint as expired,
           min(l.expiry_date) filter (where l.state = 'USABLE' and l.qty > 0) as next_expiry,
           round(coalesce(sum(l.qty * l.unit_cost) filter (where l.state = 'USABLE'), 0))::bigint as value
    from lots l group by l.item_id
  ), places as (
    select l.item_id, string_agg(distinct x.full_code, ', ' order by x.full_code) as codes,
           coalesce(sum(p.quantity) filter (where p.location_id is null), 0)::bigint as to_put_away
    from public.store_lots l join app.store_lot_places p on p.lot_id = l.id
    left join public.store_locations x on x.id = p.location_id
    where l.facility_id = p_facility_id and l.quantity_available > 0 group by l.item_id
  ), issued as (
    -- Sorties des 90 derniers jours, remises annulées et retours de la pharmacie déduits.
    select m.item_id, greatest(-sum(m.quantity), 0)::bigint as qty from public.store_movements m
    where m.facility_id = p_facility_id and m.movement_type in ('ISSUE_SERVICE', 'TRANSFER_PHARMACY', 'ISSUE_CANCEL', 'TRANSFER_REFUSED')
      and m.performed_at >= now() - interval '90 days' group by m.item_id
  ), waiting as (
    select ri.item_id, sum(ri.quantity_requested - ri.quantity_served)::bigint as qty
    from public.store_request_items ri join public.store_requests r on r.id = ri.store_request_id
    where r.facility_id = p_facility_id and r.status in ('SUBMITTED', 'PARTIALLY_SERVED') group by ri.item_id
  ), base as (
    select i as item, r as rule, s.item_id is not null as held, coalesce(s.physical, 0) as physical, coalesce(s.usable, 0) as usable, coalesce(s.blocked, 0) as blocked,
           coalesce(s.expired, 0) as expired, s.next_expiry, coalesce(s.value, 0) as value, coalesce(a.qty, 0) as awaited,
           least(coalesce(a.qty, 0), coalesce(s.usable, 0)) as reserved, coalesce(e.on_order, 0) as on_order, coalesce(e.in_progress, 0) as in_progress,
           coalesce(d.qty, 0) as issued, app.store_order_level(r) as level,
           case when 'EXPIRING' = any (v_on) then (select min(x) from unnest(v_delays) x where s.next_expiry <= v_today + x) end as tier
    from public.store_items i
    left join public.store_item_rules r on r.item_id = i.id and r.facility_id = p_facility_id
    left join s on s.item_id = i.id
    left join waiting a on a.item_id = i.id
    left join app.store_expected(p_facility_id) e on e.item_id = i.id
    left join issued d on d.item_id = i.id
    where i.organization_id = v_org and (i.status = 'ACTIVE' or coalesce(s.physical, 0) > 0)
  )
  select (b.item).id, (b.item).kind, (b.item).category_id, coalesce(cr.name, c.name), case when cr.id is not null then c.name end, p.code, (b.item).name,
         (b.item).unit_label, (b.item).purchase_unit, (b.item).units_per_purchase_unit, (b.item).issue_unit, (b.item).consumption_unit, app.store_units_json((b.item).id),
         (b.item).status, h.full_code, w.codes, coalesce(w.to_put_away, 0), app.store_home_location(p_facility_id, b.item), coalesce(k.instructions, kr.instructions),
         coalesce((b.rule).is_watched, true), coalesce((b.rule).critical_level, 0), (b.rule).safety_level, (b.rule).minimum_level, (b.rule).maximum_level,
         (b.rule).lead_days, (b.rule).reorder_quantity, (b.rule).lot_tracking, app.store_lot_tracking(p_facility_id, b.item), (b.rule).updated_at,
         b.physical, b.usable, b.reserved, b.usable - b.reserved, b.blocked, b.expired, b.awaited, b.on_order, b.in_progress, b.issued, b.next_expiry, b.tier,
         array_remove(array[
           -- Une seule alerte de niveau par article : la plus grave parmi celles qui sont activées.
           case when (b.item).status = 'ACTIVE' then
             case when b.usable = 0 and (b.level is not null or b.held or b.awaited > 0) then 'OUT_OF_STOCK'
                  when 'CRITICAL' = any (v_on) and (b.rule).is_watched and (b.rule).critical_level > 0 and b.usable - b.reserved <= (b.rule).critical_level then 'CRITICAL'
                  when 'MINIMUM' = any (v_on) and (b.rule).is_watched and b.usable - b.reserved <= coalesce((b.rule).minimum_level, (b.rule).safety_level) then 'MINIMUM' end end,
           case when b.expired > 0 then 'EXPIRED' end,
           case when b.tier is not null then 'EXPIRING' end,
           case when b.blocked > 0 then 'HELD' end,
           case when 'NO_LEVEL' = any (v_on) and (b.item).status = 'ACTIVE' and b.level is null and coalesce((b.rule).is_watched, true) and b.physical > 0 then 'NO_LEVEL' end], null),
         case when (b.item).status = 'ACTIVE' then app.store_restock(b.rule, b.usable - b.awaited, b.on_order + b.in_progress, (b.item).units_per_purchase_unit) else 0 end
           * (b.item).units_per_purchase_unit,
         b.value, (b.item).updated_at
  from base b
  -- Emplacement principal prévu, et où l'article se trouve vraiment.
  left join lateral (select x.full_code from public.store_item_locations y join public.store_locations x on x.id = y.location_id and x.is_active
                     where y.item_id = (b.item).id and y.facility_id = p_facility_id and y.is_primary) h on true
  left join places w on w.item_id = (b.item).id
  join public.store_categories c on c.id = (b.item).category_id
  left join public.store_categories cr on cr.id = c.parent_id
  left join public.store_category_rules k on k.category_id = c.id and k.facility_id = p_facility_id
  left join public.store_category_rules kr on kr.category_id = cr.id and kr.facility_id = p_facility_id
  left join public.pharmacy_products p on p.id = (b.item).product_id
  order by (b.item).name;
end;
$$;
comment on function public.store_stock is
  'État du stock du magasin, un article par ligne : règles, quantités physique, réservée, disponible et attendue, alertes activées (store.view).';

-- -----------------------------------------------------------------------------
-- Historique, tableaux de bord
-- -----------------------------------------------------------------------------
create or replace function public.store_settings_history(p_facility_id uuid, p_section text default null, p_search text default null,
  p_from date default null, p_to date default null, p_before_id bigint default null, p_limit integer default 50)
returns TABLE(id bigint, occurred_at timestamptz, author varchar, section text, action varchar, label text, changes jsonb, reason varchar)
language plpgsql
stable SECURITY DEFINER
set search_path = ''
as $$
#variable_conflict use_column
declare
  -- Le pharmacien, qui règle le médical, lit les rubriques des unités et des catégories.
  v_lists  boolean := not app.has_permission('store.view', p_facility_id) and app.has_permission('pharmacy.manage_catalog', p_facility_id)
                      and p_facility_id in (select app.current_facility_ids());
  v_org    uuid := case when v_lists then app.check_store_list_right('MEDICAL') else app.check_store_view_right(p_facility_id) end;
  v_search text := app.normalize_text(app.optional_text(p_search, 100, 'Recherche'));
begin
  if p_section is not null and p_section not in ('LOCATIONS', 'CODE_RULES', 'ITEM_LOCATIONS', 'DESTINATIONS', 'ITEMS', 'UNITS', 'CATEGORIES',
                                                  'RULES', 'CATEGORY_RULES', 'LOTS', 'ALERTS') then
    raise exception 'Rubrique inconnue.' using errcode = '22023';
  end if;
  if v_lists and p_section not in ('UNITS', 'CATEGORIES') then
    raise exception 'Cette rubrique est réservée au magasin.' using errcode = '42501';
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
      and a.table_name in ('store_locations', 'store_code_rules', 'store_item_locations', 'services', 'store_items', 'store_units', 'store_categories', 'store_item_units',
                           'store_item_rules', 'store_category_rules', 'store_lot_holds', 'store_alert_settings')
      -- Les listes de départ et la reprise ne sont pas des réglages.
      and not (a.user_id is null and a.action = 'INSERT' and a.table_name in ('store_units', 'store_categories', 'store_item_units', 'store_item_rules', 'store_lot_holds'))
      and not (a.table_name = 'store_item_units' and a.action = 'UPDATE'
               and exists (select 1 from public.store_item_units r where r.replaces_id = a.record_id::uuid))
      and (p_before_id is null or a.id < p_before_id)
      -- Heure du Bénin.
      and (p_from is null or a.occurred_at >= p_from::timestamp at time zone 'Africa/Porto-Novo')
      and (p_to is null or a.occurred_at < (p_to + 1)::timestamp at time zone 'Africa/Porto-Novo')
  ), logs as (
    -- La première fois qu'une règle de code change, l'ancienne valeur est celle de départ.
    select a.id, a.occurred_at, (case when a.table_name in ('store_code_rules', 'store_item_rules', 'store_category_rules', 'store_alert_settings') then 'UPDATE' else a.action end)::varchar as action, a.table_name, a.record_id,
           case when a.table_name = 'store_code_rules' and a.action = 'INSERT'
                then (select to_jsonb(r) from app.store_code_rule(null, (a.new_values ->> 'level')::integer) r)
                when a.table_name = 'store_alert_settings' and a.action = 'INSERT'
                then (select to_jsonb(d) from app.store_alerts_in_use(null, v_org) d where d.alert_key = a.new_values ->> 'alert_key')
                when a.table_name = 'store_item_rules' and a.action = 'INSERT' then '{"is_watched": true, "critical_level": 0}'::jsonb else a.old_values end as old_values,
           a.new_values, a.reason, coalesce(a.new_values, a.old_values) as v,
           coalesce(p.display_name, 'SIGAP') as author,
           case a.table_name when 'store_locations' then 'LOCATIONS' when 'store_code_rules' then 'CODE_RULES'
                             when 'store_item_locations' then 'ITEM_LOCATIONS' when 'services' then 'DESTINATIONS'
                             when 'store_units' then 'UNITS' when 'store_item_units' then 'UNITS' when 'store_categories' then 'CATEGORIES'
                             when 'store_item_rules' then 'RULES' when 'store_category_rules' then 'CATEGORY_RULES' when 'store_lot_holds' then 'LOTS'
                             when 'store_alert_settings' then 'ALERTS' else 'ITEMS' end as section
    from raw a left join public.profiles p on p.id = a.user_id
    where a.facility_id = p_facility_id or a.table_name in ('store_items', 'store_units', 'store_categories', 'store_item_units')
  ), named as (
    select l.*, case l.section
             when 'LOCATIONS' then (l.v ->> 'full_code') || ' · ' || (l.v ->> 'name')
             when 'CODE_RULES' then l.v ->> 'level'
             when 'ITEM_LOCATIONS' then (select i.name from public.store_items i where i.id = (l.v ->> 'item_id')::uuid) || ' · '
                                        || (select s.full_code from public.store_locations s where s.id = (l.v ->> 'location_id')::uuid)
             when 'UNITS' then coalesce(l.v ->> 'label', l.v ->> 'name')
             when 'RULES' then (select i.name from public.store_items i where i.id = (l.v ->> 'item_id')::uuid)
             when 'CATEGORY_RULES' then (select c.code || ' · ' || c.name from public.store_categories c where c.id = (l.v ->> 'category_id')::uuid)
             when 'LOTS' then (select i.name || coalesce(', lot ' || t.batch_number, '') from public.store_lots t join public.store_items i on i.id = t.item_id
                               where t.id = (l.v ->> 'lot_id')::uuid)
             when 'ALERTS' then l.v ->> 'alert_key'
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
                                  when f.key = 'location_id' then (select to_jsonb(s.full_code) from public.store_locations s where s.id = (n.old_values ->> f.key)::uuid)
                                  else n.old_values -> f.key end,
                   'after', case when f.key = 'manager_id' then (select to_jsonb(p.display_name) from public.profiles p where p.id = (n.new_values ->> f.key)::uuid and p.organization_id = v_org)
                                 when f.key in ('category_id', 'parent_id') then (select to_jsonb(c.name) from public.store_categories c where c.id = (n.new_values ->> f.key)::uuid and c.organization_id = v_org)
                                 when f.key = 'location_id' then (select to_jsonb(s.full_code) from public.store_locations s where s.id = (n.new_values ->> f.key)::uuid)
                                 else n.new_values -> f.key end) order by f.rank), '[]'::jsonb)
          from unnest(case n.section
                 when 'LOCATIONS' then array['full_code', 'name', 'description', 'is_active']
                 when 'CODE_RULES' then array['prefix', 'digits', 'separator']
                 when 'ITEM_LOCATIONS' then array['is_primary']
                 when 'DESTINATIONS' then array['code', 'name', 'service_type', 'description', 'manager_id', 'store_destination', 'is_active']
                 when 'UNITS' then array['name', 'equivalence', 'description', 'is_active']
                 when 'CATEGORIES' then array['code', 'name', 'parent_id', 'description', 'is_active']
                 when 'RULES' then array['is_watched', 'critical_level', 'safety_level', 'minimum_level', 'maximum_level', 'lead_days', 'reorder_quantity', 'lot_tracking']
                 when 'CATEGORY_RULES' then array['location_id', 'instructions', 'lot_tracking']
                 when 'LOTS' then array['hold_type', 'reason', 'end_reason']
                 when 'ALERTS' then array['is_active', 'delays']
                 else array['name', 'category', 'category_id', 'unit_label', 'purchase_unit', 'units_per_purchase_unit', 'issue_unit', 'consumption_unit', 'critical_level', 'maximum_level',
                            'storage_location', 'notes', 'status', 'status_reason'] end) with ordinality as f (key, rank)
          where coalesce(n.old_values -> f.key, 'null'::jsonb) <> coalesce(n.new_values -> f.key, 'null'::jsonb)),
         n.reason
  from named n
  where (v_search = '' or strpos(app.normalize_text(n.label), v_search) > 0 or strpos(app.normalize_text(n.author), v_search) > 0)
  order by n.id desc limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

create or replace function app.dashboard_magasinier(p_facility_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  w      record;
  v_on   text[];
  v_late integer;
  v_wait integer;
  v_near integer;
begin
  select * into w from app.dash_periods(app.current_organization_id());
  -- Seules les alertes activées paraissent, avec leurs délais.
  select array_agg(a.alert_key) filter (where a.is_active), max(a.delays[1]) filter (where a.alert_key = 'DELIVERY'), max(a.delays[1]) filter (where a.alert_key = 'PURCHASE'),
         -- Le plus court des délais de péremption, s'il y en a plusieurs.
         max(a.delays[cardinality(a.delays)]) filter (where a.alert_key = 'EXPIRING' and cardinality(a.delays) > 1)
    into v_on, v_late, v_wait, v_near
  from app.store_alerts_in_use(p_facility_id, app.current_organization_id()) a;
  return (
    with stock as (select * from public.store_stock(p_facility_id))
    select jsonb_build_object(
      'tasks', jsonb_build_array(
        (select app.dash_task('store_requests_to_serve', count(*), count(*) filter (where r.priority = 'URGENT'))
         from public.store_requests r where r.facility_id = p_facility_id and r.status in ('SUBMITTED', 'PARTIALLY_SERVED')),
        (select app.dash_task('store_deliveries', count(*), count(*) filter (where 'DELIVERY' = any (v_on) and app.store_order_due(o) + v_late < w.today))
         from public.purchase_orders o where o.facility_id = p_facility_id
           and (app.dash_order_open(o) or (o.status = 'CLOSED' and app.purchase_order_correctable(o.id)
                                           and exists (select 1 from public.purchase_order_items i where i.purchase_order_id = o.id
                                                       and app.purchase_item_received(i.id) < i.quantity::bigint * i.units_per_unit)))),
        app.dash_task('store_out', count(*) filter (where 'OUT_OF_STOCK' = any (s.alerts)), count(*) filter (where 'OUT_OF_STOCK' = any (s.alerts) and s.suggested_quantity > 0)),
        (select app.dash_task('store_in_transit', count(*)) from public.store_handovers h where h.facility_id = p_facility_id and h.status = 'IN_TRANSIT'),
        app.dash_task('store_expired', count(*) filter (where 'EXPIRED' = any (s.alerts)), count(*) filter (where 'EXPIRED' = any (s.alerts))),
        app.dash_task('store_held', count(*) filter (where 'HELD' = any (s.alerts))))
        || case when 'CRITICAL' = any (v_on) then jsonb_build_array(app.dash_task('store_at_critical', count(*) filter (where 'CRITICAL' = any (s.alerts)))) else '[]'::jsonb end
        || case when 'MINIMUM' = any (v_on) then jsonb_build_array(app.dash_task('store_below_minimum', count(*) filter (where 'MINIMUM' = any (s.alerts)))) else '[]'::jsonb end
        || case when 'EXPIRING' = any (v_on) then jsonb_build_array(app.dash_task('store_expiring', count(*) filter (where 'EXPIRING' = any (s.alerts)),
                                                                                 count(*) filter (where s.expiry_days = v_near))) else '[]'::jsonb end
        || case when 'PURCHASE' = any (v_on) then jsonb_build_array(
             (select app.dash_task('store_purchases_waiting', count(*)) from public.purchase_requests r
              where r.facility_id = p_facility_id and r.requested_by = auth.uid() and r.status in ('TO_PRICE', 'SUBMITTED')
                -- Sans nouvelle depuis : ni prix, ni avis, ni correction.
                and greatest(r.requested_at, r.updated_at, (select max(p.decided_at) from public.purchase_approvals p where p.purchase_request_id = r.id))
                    < now() - make_interval(days => v_wait))) else '[]'::jsonb end
        || case when 'NO_LEVEL' = any (v_on) then jsonb_build_array(app.dash_task('store_without_level', count(*) filter (where 'NO_LEVEL' = any (s.alerts)))) else '[]'::jsonb end,
      'figures', jsonb_build_array(
        app.dash_figure('store_out_of_stock', count(*) filter (where 'OUT_OF_STOCK' = any (s.alerts)), null, count(*) filter (where s.status = 'ACTIVE')),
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

create or replace function app.dashboard_pharmacien(p_facility_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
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
        (select app.dash_task('store_lots_to_release', count(*)) from public.store_lot_holds h join public.store_items i on i.id = h.item_id
         where h.facility_id = p_facility_id and h.ended_at is null and i.kind = 'MEDICAL'
           and exists (select 1 from public.store_lots l where l.facility_id = h.facility_id and l.item_id = h.item_id and l.quantity_available > 0
                         and app.store_lot_shares(l, h.lot_id) and app.store_lot_state(l) in ('QUARANTINE', 'BLOCKED'))),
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
      and p.proname in ('save_store_item_rule', 'set_store_lot_tracking', 'save_store_category_rule', 'store_alerts', 'save_store_alert', 'hold_store_lot',
                        'release_store_lot', 'store_lot_states', 'store_lot_hold_history', 'store_deliveries', 'save_store_item', 'store_purchase_needs', 'store_stock')
  loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'app'::regnamespace
      and p.proname in ('check_store_view_right', 'check_store_levels', 'store_order_level', 'store_restock', 'store_expected', 'store_lot_tracking', 'store_home_location',
                        'store_lot_shares', 'store_lot_hold', 'store_lot_state', 'store_alerts_in_use', 'store_order_due', 'lock_store_item_rule', 'store_lot_reader', 'batch_number', 'check_store_receipt_cancel')
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end;
$$;
