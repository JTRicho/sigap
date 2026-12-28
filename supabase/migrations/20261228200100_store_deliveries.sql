-- =============================================================================
-- SIGAP - Commande signée et livraisons au magasin (étape 3 du circuit voulu par Richo, 28/12/2026)
--   * Le responsable des achats prépare le bon de commande, le directeur financier le SIGNE : le bon
--     ne part qu'ensuite chez le fournisseur. Une commande qui dépasse le montant approuvé passe
--     d'abord devant le directeur.
--   * Les livraisons arrivent au magasin. Les articles tenus au magasin (médicaux ou non) entrent
--     dans son stock, au prix de la commande ; le reste (matériel, article hors catalogue) y est
--     compté. Le magasinier reçoit, jamais celui qui a préparé la commande ou indiqué ses prix ; le
--     demandeur et l'accueil ne notent plus de livraison.
--   * La pharmacie ne commande plus et ne reçoit plus de commande : elle se réapprovisionne au
--     magasin. Une entrée directe sans commande (stock de départ, don, dépannage) reste possible.
-- Les commandes déjà parties ne changent pas (pas de signature) ; leur reste à livrer se reçoit au magasin.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Droits
-- -----------------------------------------------------------------------------
insert into public.permissions (code, module, action, description) values
  ('purchasing.sign_order', 'purchasing', 'sign_order', 'Signer les bons de commande avant leur envoi au fournisseur');
update public.permissions set description = 'Donner un avis motivé sur les achats non médicaux et valider les factures (finances)' where code = 'purchasing.approve';
update public.permissions set description = 'Approuver ou refuser toute demande d''achat, et les commandes qui dépassent (direction)' where code = 'purchasing.approve_high';
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values ('DIRECTEUR_FINANCIER', 'purchasing.sign_order')) as v (role_code, perm_code)
join public.roles r on r.code = v.role_code
join public.permissions p on p.code = v.perm_code
on conflict do nothing;
update public.permissions set description = 'Indiquer les prix, demander les devis et préparer les bons de commande' where code = 'purchasing.order';
-- Toutes les livraisons se notent au magasin (store.receive).
delete from public.role_permissions rp using public.permissions p where p.id = rp.permission_id and p.code = 'purchasing.receive';
delete from public.permissions where code = 'purchasing.receive';

-- -----------------------------------------------------------------------------
-- Colonnes
-- -----------------------------------------------------------------------------
alter table public.purchase_orders
  add column signed_by uuid references public.profiles (id),
  add column signed_at timestamptz,
  drop constraint purchase_orders_status_check,
  -- TO_APPROVE dépasse le montant approuvé : attend le directeur ; TO_SIGN attend la signature du
  -- directeur financier ; ISSUED signée, chez le fournisseur ; CLOSED soldée.
  add constraint purchase_orders_status_check
    check (status in ('TO_APPROVE', 'TO_SIGN', 'ISSUED', 'REFUSED', 'CANCELLED', 'CLOSED')),
  drop constraint purchase_orders_to_approve,
  add constraint purchase_orders_to_approve check (status <> 'TO_APPROVE' or approval_amount is not null),
  add constraint purchase_orders_signed check (num_nonnulls(signed_by, signed_at) in (0, 2)),
  add constraint purchase_orders_to_sign check (status <> 'TO_SIGN' or (signed_by is null and issued_at is null));
comment on column public.purchase_orders.signed_by is
  'Directeur financier qui a signé le bon. Vide pour les commandes passées avant le 28/12/2026.';

alter table public.purchase_order_items add column store_item_id uuid;
comment on column public.purchase_order_items.store_item_id is
  'Article du magasin que la ligne réapprovisionne : elle se reçoit alors au magasin, en unités de stock.';
-- Reprise. Une fourniture du magasin se compte désormais en unités de stock, comme un produit de santé
-- (units_per_unit = contenu d'une unité d'achat).
alter table public.purchase_request_items disable trigger user;
update public.purchase_request_items i set units_per_unit = s.units_per_purchase_unit
from public.store_items s where s.id = i.store_item_id and s.kind = 'GENERAL';
alter table public.purchase_request_items enable trigger user;
alter table public.purchase_order_items disable trigger user;
update public.purchase_order_items i
   set store_item_id = s.id, units_per_unit = case when s.kind = 'GENERAL' then s.units_per_purchase_unit else i.units_per_unit end
from public.purchase_request_items r, public.store_items s
where r.id = i.purchase_request_item_id and s.organization_id = i.organization_id
  and (s.id = r.store_item_id or s.product_id = i.product_id);
alter table public.purchase_order_items enable trigger user;
alter table public.purchase_order_items
  add constraint purchase_order_items_store_item foreign key (store_item_id, organization_id) references public.store_items (id, organization_id),
  add constraint purchase_order_items_health check (product_id is null or store_item_id is not null);
create index purchase_order_items_store_item_idx on public.purchase_order_items (store_item_id) where store_item_id is not null;

alter table public.store_receipts
  add column purchase_order_id uuid,
  add constraint store_receipts_order
    foreign key (purchase_order_id, facility_id, supplier_id) references public.purchase_orders (id, facility_id, supplier_id),
  add constraint store_receipts_order_delivery check (purchase_order_id is null or kind = 'DELIVERY');
comment on column public.store_receipts.purchase_order_id is 'Commande dont c''est la livraison ; vide pour une entrée sans commande.';
create index store_receipts_order_idx on public.store_receipts (purchase_order_id) where purchase_order_id is not null;

-- -----------------------------------------------------------------------------
-- Quantités et montants des commandes
-- -----------------------------------------------------------------------------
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
                    where l.purchase_order_id = oi.purchase_order_id), 0)
        + coalesce((select sum(l.quantity_received)
                    from public.store_receipts sr
                    join public.store_lots l on l.receipt_id = sr.id and l.item_id = oi.store_item_id
                    where sr.purchase_order_id = oi.purchase_order_id and sr.cancelled_at is null), 0))::bigint
  from public.purchase_order_items oi
  where oi.id = p_order_item_id
$$;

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
  where oi.purchase_request_item_id = p_request_item_id and o.status in ('TO_APPROVE', 'TO_SIGN', 'ISSUED', 'CLOSED')
$$;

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
  where o.purchase_request_id = p_request_id and o.status in ('TO_APPROVE', 'TO_SIGN', 'ISSUED', 'CLOSED')
    and (p_supplier_id is null or o.supplier_id = p_supplier_id)
$$;

create or replace function app.purchase_authorized_amount(p_request public.purchase_requests)
returns numeric
language sql
stable
set search_path = ''
as $$
  select greatest(
    floor(p_request.estimated_total * (100 + s.order_tolerance_percent) / 100),
    (select coalesce(max(o.approval_amount - (select coalesce(sum(x.total_amount), 0) from public.purchase_orders x
                                              where x.id = any (o.approval_order_ids)
                                                and x.status in ('REFUSED', 'CANCELLED'))), 0)
     from public.purchase_orders o
     where o.purchase_request_id = p_request.id and o.status in ('TO_SIGN', 'ISSUED', 'CLOSED')))
  from app.get_purchasing_settings(p_request.organization_id) s
$$;

create or replace function app.purchase_missing_capacities(p_request public.purchase_requests, p_order_id uuid, p_round integer)
returns text[]
language plpgsql
stable
set search_path = ''
as $$
declare
  v_given   text[];
  v_missing text[] := array[]::text[];
  -- Le demandeur a lui-même la qualité attendue : on ne lui demande pas son propre avis. Sauf s'il est
  -- aussi directeur : sa demande doit être vue par quelqu'un d'autre.
  v_skip    boolean := app.user_has_permission(p_request.requested_by,
                         case when p_request.medical then 'purchasing.advise_medical' else 'purchasing.approve' end, p_request.facility_id)
                       and not app.user_has_permission(p_request.requested_by, 'purchasing.approve_high', p_request.facility_id);
begin
  select coalesce(array_agg(a.capacity::text), '{}') into v_given
  from public.purchase_approvals a
  where a.purchase_request_id = p_request.id and a.purchase_order_id is not distinct from p_order_id
    and a.round = p_round and a.decision = 'APPROVED';
  -- Une commande qui dépasse attend le seul directeur ; le directeur financier signe ensuite toutes les commandes.
  if p_order_id is null and (app.purchase_advice(p_request)).id is null and not v_skip then
    v_missing := v_missing || case when p_request.medical then 'MEDICAL' else 'FINANCE' end::text;
  end if;
  if not 'DIRECTION' = any (v_given) then
    v_missing := v_missing || 'DIRECTION'::text;
  end if;
  return v_missing;
end;
$$;

-- Commande soldée : un article dont une réception a été annulée depuis se ressaisit, une fois par
-- réception annulée. Une livraison peut faire deux bons (stock et matériel) : on compte article par article.
create or replace function app.purchase_order_correctable(p_order_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.purchase_orders o
    join public.purchase_order_items i on i.purchase_order_id = o.id
    cross join lateral (
      select r.id, r.cancelled_at, r.created_at
      from public.purchase_receipt_items ri join public.purchase_receipts r on r.id = ri.purchase_receipt_id
      where ri.purchase_order_item_id = i.id and ri.quantity_received > 0
      union
      select pr.id, pr.cancelled_at, pr.created_at
      from public.purchase_order_pharmacy_receipts l join public.pharmacy_receipts pr on pr.id = l.pharmacy_receipt_id
      join public.pharmacy_stock_movements m on m.receipt_id = pr.id and m.movement_type = 'RECEIPT' and m.product_id = i.product_id
      where l.purchase_order_id = o.id
      union
      select sr.id, sr.cancelled_at, sr.created_at
      from public.store_receipts sr join public.store_lots l on l.receipt_id = sr.id and l.item_id = i.store_item_id
      where sr.purchase_order_id = o.id) x
    where o.id = p_order_id and o.status = 'CLOSED'
    group by i.id, o.ended_at
    having count(*) filter (where x.cancelled_at >= o.ended_at)
           > count(*) filter (where x.cancelled_at is null and x.created_at >= o.ended_at))
$$;

-- Celui qui prépare la commande ou en indique les prix ne note pas ce qui est livré.
create or replace function app.may_receive_order(p_order public.purchase_orders)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_order.ordered_by <> auth.uid()
         and not exists (select 1 from public.purchase_requests r where r.id = p_order.purchase_request_id and auth.uid() = any (r.pricers))
$$;
revoke all on function app.may_receive_order(public.purchase_orders) from public;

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
               and o.status in ('TO_APPROVE', 'TO_SIGN', 'ISSUED', 'CLOSED'))
       and app.purchase_committed_amount(v_req.id) > app.purchase_authorized_amount(v_req) then
      raise exception 'Avec les autres commandes de la demande, le montant validé serait dépassé : voyez avec le responsable des achats.'
        using errcode = '22023';
    end if;
  end if;
end;
$$;

create or replace function app.check_purchase_reception(p_order public.purchase_orders, p_received_on date)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  -- Le bon part une fois signé.
  v_from date := coalesce((p_order.signed_at at time zone (select g.timezone from public.organizations g where g.id = p_order.organization_id))::date, p_order.order_date);
begin
  if not app.may_receive_order(p_order) then
    raise exception 'Celui qui a préparé la commande ou indiqué les prix ne reçoit pas la livraison.' using errcode = '42501';
  end if;
  if p_order.status = 'CLOSED' and not coalesce(app.purchase_order_correctable(p_order.id), false) then
    raise exception 'Cette commande est soldée : demandez au responsable des achats de la rouvrir.' using errcode = '22023';
  elsif p_order.status not in ('ISSUED', 'CLOSED') then
    raise exception 'Cette commande n''attend pas de livraison (à valider, à signer, refusée ou annulée).' using errcode = '22023';
  end if;
  if p_received_on > app.org_today(p_order.organization_id) or p_received_on < v_from then
    raise exception 'Date de réception : entre la commande (%) et aujourd''hui.', to_char(v_from, 'DD/MM/YYYY')
      using errcode = '22023';
  end if;
end;
$$;

create or replace function app.check_ordered_pharmacy_receipt()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_order public.purchase_orders;
begin
  if tg_op = 'INSERT' then
    if new.order_reference is not null then
      select o.* into v_order from public.purchase_orders o
      where o.facility_id = new.facility_id and upper(o.order_number) = upper(btrim(new.order_reference));
      if v_order.status = 'TO_APPROVE' then
        raise exception 'La commande % attend encore une validation : elle ne se reçoit pas.', v_order.order_number using errcode = '22023';
      elsif v_order.status = 'TO_SIGN' then
        raise exception 'La commande % attend encore la signature du directeur financier : elle ne se reçoit pas.', v_order.order_number using errcode = '22023';
      elsif v_order.status in ('REFUSED', 'CANCELLED') then
        raise exception 'La commande % est refusée ou annulée : voyez avec le responsable des achats.', v_order.order_number
          using errcode = '22023';
      elsif v_order.status = 'CLOSED' then
        raise exception 'La commande % est soldée : sa livraison se reçoit au magasin. S''il s''agit d''une autre livraison, n''indiquez pas ce numéro.',
          v_order.order_number using errcode = '22023';
      elsif exists (select 1 from public.purchase_order_items i where i.purchase_order_id = v_order.id
                    and app.purchase_item_received(i.id) < i.quantity::bigint * i.units_per_unit) then
        -- Entièrement reçue : ce qui arrive en plus (unités gratuites) peut porter son numéro.
        raise exception 'La commande % est en cours : sa livraison se reçoit au magasin, qui remet ensuite les produits à la pharmacie.', v_order.order_number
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

-- Sans numéro de commande non plus : un produit commandé entre par le magasin, sinon il serait compté deux fois.
create function app.check_product_not_ordered()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_order   text;
  v_product text;
begin
  select o.order_number, i.description into v_order, v_product
  from public.pharmacy_receipts r
  join public.purchase_orders o on o.facility_id = r.facility_id and o.supplier_id = r.supplier_id and o.status in ('TO_APPROVE', 'TO_SIGN', 'ISSUED')
  join public.purchase_order_items i on i.purchase_order_id = o.id and i.product_id = new.product_id
  where r.id = new.receipt_id and r.store_handover_id is null
    and app.purchase_item_received(i.id) < i.quantity::bigint * i.units_per_unit
  order by o.ordered_at limit 1;
  if v_order is not null then
    raise exception '% : la commande % de ce fournisseur comprend ce produit. Sa livraison se reçoit au magasin, qui remet ensuite le produit à la pharmacie.',
      v_product, v_order using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.check_product_not_ordered() from public;
create trigger pharmacy_stock_movements_not_ordered before insert on public.pharmacy_stock_movements
  for each row when (new.movement_type = 'RECEIPT' and new.receipt_id is not null) execute function app.check_product_not_ordered();

-- Une commande pas encore signée n'est pas partie : elle ne se facture pas.
create function app.check_invoiced_order()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_number text;
begin
  select o.order_number into v_number from public.purchase_orders o where o.id = new.purchase_order_id and o.status = 'TO_SIGN';
  if v_number is not null then
    raise exception 'La commande % attend la signature du directeur financier : elle ne se facture pas encore.', v_number using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function app.check_invoiced_order() from public;
create trigger supplier_invoices_signed_order before insert on public.supplier_invoices
  for each row when (new.purchase_order_id is not null) execute function app.check_invoiced_order();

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
             or app.has_permission('store.receive', v_row.facility_id)
             or app.has_permission('store.receive', v_row.facility_id)) then
    raise exception 'Cette commande est introuvable.' using errcode = 'P0002';
  end if;
  perform 1 from public.purchase_requests r where r.id = v_row.purchase_request_id for update;
  select o.* into v_row from public.purchase_orders o where o.id = p_id for update;
  return v_row;
end;
$$;

create or replace function app.guard_purchasing()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
  v_free   text[] := array['status', 'issued_at', 'signed_by', 'signed_at', 'ended_at', 'ended_by', 'end_reason', 'reopened_at', 'reopened_by',
                           'reopen_reason', 'updated_at', 'updated_by'];
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'Les données des achats ne s''effacent pas en masse.' using errcode = '22023';
  end if;
  if tg_table_name = 'purchase_request_items' then
    select r.status into v_status from public.purchase_requests r
    where r.id = case when tg_op = 'INSERT' then new.purchase_request_id else old.purchase_request_id end;
    if tg_op = 'UPDATE' then
      -- Seul le prix estimé se saisit après coup, par les achats, avant la validation. Le total de la
      -- ligne est calculé par la base après ce contrôle.
      if v_status not in ('TO_PRICE', 'SUBMITTED')
         or (to_jsonb(new) - array['estimated_unit_price', 'estimated_total'])
            <> (to_jsonb(old) - array['estimated_unit_price', 'estimated_total']) then
        raise exception 'Une ligne de demande d''achat ne se modifie pas : la demande est soumise de nouveau.' using errcode = '22023';
      end if;
      return new;
    end if;
    if v_status not in ('TO_PRICE', 'SUBMITTED', 'CHANGES_REQUESTED') then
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

-- -----------------------------------------------------------------------------
-- Demandes et devis
-- -----------------------------------------------------------------------------
create or replace function app.can_request_health_purchase(p_facility_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select app.has_permission('purchasing.request', p_facility_id)
     and app.has_permission('store.issue', p_facility_id)
$$;

comment on function app.can_request_health_purchase is 'Le magasinier demande l''achat des produits de santé ; la pharmacie se réapprovisionne au magasin.';

create or replace function app.insert_purchase_request_items(p_request public.purchase_requests, p_lines jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_rec     record;
  v_line    jsonb;
  v_label   text;
  v_product public.pharmacy_products;
  v_item    public.store_items;
  v_item_id uuid;
  v_desc    text;
  v_unit    text;
  v_factor  integer;
  v_qty     bigint;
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
    v_item := null;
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
      select s.* into v_item from public.store_items s where s.product_id = v_product.id;
    else
      if coalesce(jsonb_typeof(v_line -> 'product_id'), 'null') <> 'null' then
        raise exception '% : les produits de la pharmacie se demandent dans une demande de produits de santé.', v_label
          using errcode = '22023';
      end if;
      if coalesce(jsonb_typeof(v_line -> 'store_item_id'), 'null') <> 'null' then
        v_item_id := app.json_uuid(v_line, 'store_item_id', v_label || ' : article du magasin');
        select s.* into v_item from public.store_items s
        where s.id = v_item_id and s.organization_id = p_request.organization_id for share;
        if v_item.id is null or v_item.kind <> 'GENERAL' then
          raise exception '% : choisissez une fourniture du magasin.', v_label using errcode = '22023';
        end if;
        if not app.has_permission('store.issue', p_request.facility_id) then
          raise exception 'Seul le magasinier demande l''achat d''un article du magasin : demandez-le au magasin.' using errcode = '42501';
        end if;
        if p_request.medical then
          raise exception '% : les fournitures du magasin ne sont pas des achats médicaux.', v_label using errcode = '22023';
        end if;
        v_label := format('Ligne %s (%s)', v_rec.n, v_item.name);
        if v_item.status <> 'ACTIVE' then
          raise exception '% : cet article est suspendu ou retiré, il ne s''achète plus.', v_label using errcode = '22023';
        end if;
        if exists (select 1 from public.purchase_request_items i
                   where i.purchase_request_id = p_request.id and i.store_item_id = v_item.id) then
          raise exception '% : cet article figure deux fois, regroupez les quantités.', v_label using errcode = '22023';
        end if;
        v_desc := v_item.name;
        v_unit := coalesce(v_item.purchase_unit, v_item.unit_label);
      else
        v_desc := app.json_text(v_line, 'description', 200, v_label || ' : désignation');
        if v_desc is null then
          raise exception '% : écrivez ce qu''il faut acheter.', v_label using errcode = '22023';
        end if;
        v_unit := coalesce(app.json_text(v_line, 'unit_label', 30, v_label || ' : unité'), 'unité');
      end if;
      -- Un article hors stock se compte dans sa seule unité ; v_item est vide.
      v_factor := coalesce(v_item.units_per_purchase_unit, 1);
    end if;
    v_qty := app.jsonb_int(v_line -> 'quantity');
    if v_qty is null or v_qty not between 1 and 1000000 then
      raise exception '% : la quantité est un nombre entier de 1 à 1 000 000 (unité : %).', v_label, v_unit
        using errcode = '22023';
    end if;
    if coalesce(jsonb_typeof(v_line -> 'estimated_unit_price'), 'null') <> 'null' then
      raise exception '% : le prix n''est pas saisi par le demandeur, c''est le responsable des achats qui l''indique.', v_label
        using errcode = '22023';
    end if;
    insert into public.purchase_request_items (organization_id, facility_id, purchase_request_id, line_number, product_id, store_item_id,
                                               description, unit_label, units_per_unit, quantity, notes)
    values (p_request.organization_id, p_request.facility_id, p_request.id, v_rec.n, v_product.id, v_item.id, v_desc, v_unit, v_factor, v_qty,
            app.json_text(v_line, 'notes', 300, v_label || ' : précision'));
  end loop;
end;
$$;

create or replace function public.submit_purchase_request(
  p_facility_id   uuid,
  p_kind          text,
  p_reason        text,
  p_lines         jsonb,
  p_service_id    uuid default null,
  p_needed_by     date default null,
  p_priority      text default 'NORMAL',
  p_submission_id uuid default null,
  p_medical       boolean default false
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
begin
  if v_org is null or auth.uid() is null or p_facility_id is null
     or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('purchasing.request', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de demander un achat dans cet établissement.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('HEALTH', 'GENERAL') then
    raise exception 'Type d''achat : produits de santé ou autres achats.' using errcode = '22023';
  end if;
  if p_kind = 'HEALTH' and not app.can_request_health_purchase(p_facility_id) then
    raise exception 'Le magasinier demande l''achat des produits de santé : la pharmacie se réapprovisionne au magasin.' using errcode = '42501';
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
                                        estimated_total, approval_threshold, requested_by, submission_id, status, medical)
  select v_org, p_facility_id, p_kind, p_service_id, v_reason, p_priority, p_needed_by, 0, s.high_value_threshold, auth.uid(),
         p_submission_id, 'TO_PRICE', p_kind = 'HEALTH' or coalesce(p_medical, false)
  from app.get_purchasing_settings(v_org) s
  returning * into v_row;
  perform app.insert_purchase_request_items(v_row, p_lines);
  perform app.emit_event('purchasing.request_submitted', 'purchase_request', v_row.id, v_row.facility_id,
                         jsonb_build_object('kind', v_row.kind, 'medical', v_row.medical));
  return v_row;
end;
$$;

create or replace function public.update_purchase_request(
  p_id                  uuid,
  p_reason              text,
  p_lines               jsonb,
  p_service_id          uuid,
  p_needed_by           date,
  p_priority            text,
  p_expected_updated_at timestamptz,
  p_medical             boolean default null
)
returns public.purchase_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.purchase_requests := app.lock_purchase_request(p_id);
  v_reason text := app.optional_text(p_reason, 500, 'Raison de l''achat');
begin
  if not app.has_permission('purchasing.request', v_row.facility_id)
     or (v_row.kind = 'GENERAL' and v_row.requested_by <> auth.uid())
     or (v_row.kind = 'HEALTH' and not app.can_request_health_purchase(v_row.facility_id)) then
    raise exception 'Seul le demandeur modifie sa demande d''achat (ou un collègue du magasin, pour les produits de santé).'
      using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette demande a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  if v_row.status not in ('TO_PRICE', 'SUBMITTED', 'CHANGES_REQUESTED') then
    raise exception 'Cette demande ne se modifie plus.' using errcode = '22023';
  end if;
  perform app.check_purchase_request_fields(v_row.organization_id, v_row.facility_id, v_reason, p_priority, p_service_id,
                                            case when p_needed_by is distinct from v_row.needed_by then p_needed_by end);
  delete from public.purchase_request_items i where i.purchase_request_id = p_id;
  v_row.medical := v_row.kind = 'HEALTH' or coalesce(p_medical, v_row.medical);
  perform app.insert_purchase_request_items(v_row, p_lines);
  update public.purchase_requests
     set reason = v_reason, service_id = p_service_id, needed_by = p_needed_by, priority = p_priority,
         medical = v_row.medical,
         estimated_total = 0, status = 'TO_PRICE', round = round + 1, content_round = round + 1, requested_by = auth.uid(), priced_by = null, priced_at = null, pricers = '{}',
         approval_threshold = (select s.high_value_threshold from app.get_purchasing_settings(v_row.organization_id) s)
   where id = p_id returning * into v_row;
  -- Les devis portaient sur l'ancien contenu.
  update public.purchase_quotes set status = 'WITHDRAWN', withdraw_reason = 'La demande a été modifiée'
  where purchase_request_id = p_id and status = 'ACTIVE';
  perform app.emit_event('purchasing.request_submitted', 'purchase_request', v_row.id, v_row.facility_id,
                         jsonb_build_object('kind', v_row.kind, 'medical', v_row.medical));
  return v_row;
end;
$$;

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
     and not (v_row.kind = 'HEALTH' and app.can_request_health_purchase(v_row.facility_id)) then
    raise exception 'Seul le demandeur retire sa demande d''achat (ou un collègue du magasin, pour les produits de santé).'
      using errcode = '42501';
  end if;
  if v_row.status not in ('TO_PRICE', 'SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED') then
    raise exception 'Cette demande est déjà terminée.' using errcode = '22023';
  end if;
  if exists (select 1 from public.purchase_orders o where o.purchase_request_id = p_id
             and o.status in ('TO_APPROVE', 'TO_SIGN', 'ISSUED', 'CLOSED')) then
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
  if exists (select 1 from public.purchase_orders o where o.purchase_request_id = p_id and o.status in ('TO_APPROVE', 'TO_SIGN')) then
    raise exception 'Une commande de cette demande attend encore un accord ou la signature.' using errcode = '22023';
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
             and o.status in ('TO_APPROVE', 'TO_SIGN', 'ISSUED', 'CLOSED')) then
    raise exception 'Une commande a été passée au vu de ces devis : ils restent au dossier. Un nouveau devis du même fournisseur remplace l''ancien.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez pourquoi vous retirez ce devis.' using errcode = '22023';
  end if;
  update public.purchase_quotes set status = 'WITHDRAWN', withdraw_reason = v_reason where id = p_quote_id returning * into v_row;
  return v_row;
end;
$$;

-- -----------------------------------------------------------------------------
-- Commandes : préparées par les achats, signées par le directeur financier
-- -----------------------------------------------------------------------------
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
    if (v_item.product_id is not null
        and not exists (select 1 from public.pharmacy_products p
                        where p.id = v_item.product_id and p.units_per_purchase_unit = v_item.units_per_unit))
       or (v_item.store_item_id is not null
           and not exists (select 1 from public.store_items s
                           where s.id = v_item.store_item_id and s.units_per_purchase_unit = v_item.units_per_unit)) then
      raise exception '% : le conditionnement de cet article a changé depuis la demande. Le magasinier doit le redemander.', v_label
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
                                      approval_order_ids, ordered_by, submission_id)
  values (v_req.organization_id, v_req.facility_id, v_req.id, v_req.kind, v_req.requested_by, p_supplier_id,
          v_supplier.name, v_quote.id, v_selection, v_today, p_expected_on, v_supplier.payment_days,
          app.optional_text(p_notes, 500, 'Remarques'), v_subtotal, v_tax, v_fee, v_total,
          case when v_over then 'TO_APPROVE' else 'TO_SIGN' end, case when v_over then v_committed end,
          case when v_over then array(select o.id from public.purchase_orders o where o.purchase_request_id = v_req.id
                                      and o.status in ('TO_APPROVE', 'TO_SIGN', 'ISSUED', 'CLOSED')) else '{}' end, auth.uid(), p_submission_id)
  returning * into v_row;
  insert into public.purchase_order_items (organization_id, facility_id, purchase_order_id, purchase_request_id, purchase_request_item_id, line_number,
                                           product_id, store_item_id, description, unit_label, units_per_unit, quantity, unit_price, tax_rate)
  select v_row.organization_id, v_row.facility_id, v_row.id, v_req.id, i.id, (l.value ->> 'n')::int, i.product_id, s.id, i.description, i.unit_label,
         i.units_per_unit,
         (l.value ->> 'qty')::int, (l.value ->> 'price')::numeric, (l.value ->> 'rate')::numeric
  from jsonb_array_elements(v_lines) l join public.purchase_request_items i on i.id = (l.value ->> 'item')::uuid
  left join public.store_items s on s.id = i.store_item_id or s.product_id = i.product_id;
  perform app.emit_event('purchasing.order_created', 'purchase_order', v_row.id, v_row.facility_id,
                         jsonb_build_object('status', v_row.status));
  return v_row;
end;
$$;

comment on function public.create_purchase_order is
  'Prépare un bon de commande : à signer par le directeur financier, après l''accord du directeur s''il dépasse le montant approuvé.';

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
  if not app.has_permission('purchasing.approve_high', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de valider une commande.' using errcode = '42501';
  end if;
  -- Exception : le directeur qui a fait la demande donne lui-même l'accord de la direction sur un
  -- dépassement ; les finances valident de toute façon.
  select r.* into v_req from public.purchase_requests r where r.id = v_row.purchase_request_id;
  if auth.uid() = any (v_req.pricers) then
    raise exception 'La personne qui a indiqué les prix ne valide pas la commande.' using errcode = '42501';
  end if;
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
  v_missing := app.purchase_missing_capacities(v_req, p_id, 1);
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
  elsif cardinality(app.purchase_missing_capacities(v_req, p_id, 1)) = 0 then
    update public.purchase_orders set status = 'TO_SIGN' where id = p_id returning * into v_row;
  else
    update public.purchase_orders set updated_at = now() where id = p_id returning * into v_row;
  end if;
  perform app.emit_event('purchasing.order_decided', 'purchase_order', v_row.id, v_row.facility_id,
                         jsonb_build_object('decision', p_decision, 'status', v_row.status));
  return v_row;
end;
$$;

create or replace function public.sign_purchase_order(p_id uuid, p_decision text, p_reason text, p_expected_updated_at timestamptz)
returns public.purchase_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row     public.purchase_orders := app.lock_purchase_order(p_id);
  v_pricers uuid[];
  v_reason  text := app.optional_text(p_reason, 300, 'Motif');
begin
  if not app.has_permission('purchasing.sign_order', v_row.facility_id) then
    raise exception 'Le directeur financier signe les bons de commande.' using errcode = '42501';
  end if;
  select r.pricers into v_pricers from public.purchase_requests r where r.id = v_row.purchase_request_id;
  if auth.uid() = v_row.ordered_by or auth.uid() = any (v_pricers) then
    raise exception 'La personne qui a préparé la commande ou indiqué les prix ne la signe pas.' using errcode = '42501';
  end if;
  if exists (select 1 from public.purchase_approvals a where a.purchase_order_id = p_id and a.capacity = 'DIRECTION'
             and a.decision = 'APPROVED' and a.decided_by = auth.uid()) then
    raise exception 'Vous avez accepté ce dépassement pour la direction : une autre personne signe la commande.' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('SIGNED', 'REFUSED') then
    raise exception 'Décision : signer ou refuser.' using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette commande a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  if v_row.status = 'TO_APPROVE' then
    raise exception 'Cette commande dépasse le montant approuvé : le directeur l''accepte d''abord.' using errcode = '22023';
  elsif v_row.status <> 'TO_SIGN' then
    raise exception 'Cette commande n''est pas à signer.' using errcode = '22023';
  end if;
  if p_decision = 'REFUSED' and v_reason is null then
    raise exception 'Indiquez pourquoi vous refusez de signer.' using errcode = '22023';
  end if;
  if p_decision = 'SIGNED' then
    perform app.check_purchase_supplier(v_row.organization_id, v_row.supplier_id, v_row.kind);
  end if;
  -- Tour 2 : la signature vient après l'accord éventuel du directeur sur un dépassement (tour 1).
  insert into public.purchase_approvals (organization_id, facility_id, purchase_request_id, purchase_order_id, round,
                                         capacity, decision, amount, reason, decided_by)
  values (v_row.organization_id, v_row.facility_id, v_row.purchase_request_id, p_id, 2, 'FINANCE',
          case p_decision when 'SIGNED' then 'APPROVED' else 'REFUSED' end, v_row.total_amount, v_reason, auth.uid());
  if p_decision = 'REFUSED' then
    update public.purchase_orders set status = 'REFUSED', ended_at = now(), ended_by = auth.uid(), end_reason = v_reason
    where id = p_id returning * into v_row;
  else
    update public.purchase_orders set status = 'ISSUED', issued_at = now(), signed_by = auth.uid(), signed_at = now()
    where id = p_id returning * into v_row;
  end if;
  perform app.emit_event('purchasing.order_signed', 'purchase_order', v_row.id, v_row.facility_id,
                         jsonb_build_object('decision', p_decision, 'status', v_row.status));
  return v_row;
end;
$$;
comment on function public.sign_purchase_order is
  'Signature du directeur financier (ou refus motivé) : le bon de commande peut alors partir chez le fournisseur.';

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
  if v_row.status not in ('TO_APPROVE', 'TO_SIGN', 'ISSUED') then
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

-- Les commandes à signer comptent dans le montant engagé.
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
             and o.status in ('TO_APPROVE', 'TO_SIGN', 'ISSUED', 'CLOSED'))
     and app.purchase_committed_amount(v_req.id) > app.purchase_authorized_amount(v_req) then
    raise exception 'Avec les autres commandes de la demande, le montant validé serait dépassé : cette commande ne se rouvre pas.'
      using errcode = '22023';
  end if;
  perform app.emit_event('purchasing.order_reopened', 'purchase_order', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;

-- Dépassements déjà acceptés par le directeur : il ne manque plus que la signature.
update public.purchase_orders o set status = 'TO_SIGN'
where o.status = 'TO_APPROVE'
  and exists (select 1 from public.purchase_approvals a where a.purchase_order_id = o.id and a.capacity = 'DIRECTION' and a.decision = 'APPROVED');

-- -----------------------------------------------------------------------------
-- Livraisons : entrée au magasin
-- -----------------------------------------------------------------------------
-- Même contrôle pour toutes les entrées ; avec une commande, le prix vient d'elle.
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
  v_batch   text;
  v_expiry  date;
  v_qty     bigint;
  v_cost    numeric;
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
         where m.facility_id = p_facility_id and m.item_id = v_item.id and r.cancelled_at is null and (r.kind = 'DELIVERY' or m.movement_type <> 'RECEIPT')) then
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
    v_qty := coalesce(app.jsonb_int(v_line -> 'quantity'), app.jsonb_int(v_line -> 'packs') * v_item.units_per_purchase_unit);
    if v_qty is null or v_qty not between 1 and 1000000 then
      raise exception '% : la quantité est un nombre entier de 1 à 1 000 000 (unité : %).', v_label, v_item.unit_label using errcode = '22023';
    end if;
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
language sql
security definer
set search_path = ''
as $$
  select app.insert_store_receipt(p_facility_id, p_kind, p_lines, p_supplier_id, p_invoice_number, p_delivery_note_number, p_received_on,
                                  p_notes, p_request_id, null)
$$;

create or replace function public.cancel_store_receipt(p_id uuid, p_reason text)
returns public.store_receipts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text := app.optional_text(p_reason, 300, 'Motif');
  v_row    public.store_receipts;
  v_order  public.purchase_orders;
begin
  select r.* into v_row from public.store_receipts r where r.id = p_id and r.organization_id = app.current_organization_id();
  if v_row.purchase_order_id is not null then
    -- Dans le même ordre que la réception : la demande, la commande, puis l'entrée.
    select o.* into v_order from public.purchase_orders o where o.id = v_row.purchase_order_id;
    perform 1 from public.purchase_requests q where q.id = v_order.purchase_request_id for update;
    perform 1 from public.purchase_orders o where o.id = v_order.id for update;
  end if;
  select r.* into v_row from public.store_receipts r where r.id = p_id and r.organization_id = app.current_organization_id() for update;
  if v_row.id is null then
    raise exception 'Cette entrée est introuvable.' using errcode = 'P0002';
  end if;
  if v_row.facility_id not in (select app.current_facility_ids()) or not app.has_permission('store.receive', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit d''annuler une entrée au magasin.' using errcode = '42501';
  end if;
  if v_order.id is not null and not app.may_receive_order(v_order) then
    raise exception 'Celui qui a préparé la commande ou indiqué les prix n''annule pas la réception.' using errcode = '42501';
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
  -- Une livraison, deux bons : les refus et le matériel notés dans le même envoi s'annulent avec elle.
  update public.purchase_receipts r set cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = v_reason
  where r.purchase_order_id = v_row.purchase_order_id and r.submission_id = v_row.request_id and r.cancelled_at is null;
  perform app.emit_event('store.receipt_cancelled', 'store_receipt', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;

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
  if not app.may_receive_order(v_order)
     or not app.has_permission('store.receive', v_order.facility_id) then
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

-- Ce qui n'entre pas en stock : matériel, article hors catalogue, et ce qui est refusé au magasin.
create or replace function app.insert_purchase_receipt(
  p_order                public.purchase_orders,
  p_lines                jsonb,
  p_on                   date,
  p_delivery_note_number text,
  p_notes                text,
  p_submission_id        uuid
)
returns public.purchase_receipts
language plpgsql
set search_path = ''
as $$
declare
  v_row      public.purchase_receipts;
  v_rec      record;
  v_label    text;
  v_item     public.purchase_order_items;
  v_qty      bigint;
  v_rejected bigint;
  v_reason   text;
  v_left     bigint;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    raise exception 'Réception invalide : la liste des articles est illisible.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 100 then
    raise exception 'Indiquez de 1 à 100 articles livrés.' using errcode = '22023';
  end if;
  insert into public.purchase_receipts (organization_id, facility_id, purchase_order_id, received_on, delivery_note_number,
                                        notes, received_by, submission_id)
  values (p_order.organization_id, p_order.facility_id, p_order.id, p_on,
          app.optional_text(p_delivery_note_number, 50, 'Numéro du bon de livraison'),
          app.optional_text(p_notes, 500, 'Remarques'), auth.uid(), p_submission_id)
  returning * into v_row;
  for v_rec in select l.value as line, l.n from jsonb_array_elements(p_lines) with ordinality as l (value, n) order by l.n loop
    v_label := format('Ligne %s', v_rec.n);
    if jsonb_typeof(v_rec.line) <> 'object' then
      raise exception '% : ligne illisible.', v_label using errcode = '22023';
    end if;
    select i.* into v_item from public.purchase_order_items i
    where i.id = app.json_uuid(v_rec.line, 'order_item_id', v_label || ' : article') and i.purchase_order_id = p_order.id;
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
    if v_item.store_item_id is not null and v_qty > 0 then
      raise exception '% : cet article est tenu au magasin, le magasinier le reçoit.', v_label using errcode = '22023';
    end if;
    v_left := greatest(v_item.quantity - app.purchase_item_received(v_item.id), 0);
    if v_qty > v_left then
      raise exception '% : il reste % à recevoir sur les % commandés (unité : %).', v_label, v_left,
        v_item.quantity, v_item.unit_label using errcode = '22023';
    end if;
    if v_rejected > v_item.quantity then
      raise exception '% : % refusés pour % commandés, vérifiez le nombre (unité : %).', v_label, v_rejected, v_item.quantity, v_item.unit_label
        using errcode = '22023';
    end if;
    v_reason := app.json_text(v_rec.line, 'reject_reason', 300, v_label || ' : motif du refus');
    if v_rejected > 0 and v_reason is null then
      raise exception '% : indiquez pourquoi des articles sont refusés.', v_label using errcode = '22023';
    end if;
    insert into public.purchase_receipt_items (organization_id, facility_id, purchase_receipt_id, purchase_order_id, purchase_order_item_id,
                                               quantity_received, quantity_rejected, reject_reason)
    values (p_order.organization_id, p_order.facility_id, v_row.id, p_order.id, v_item.id, v_qty, v_rejected, case when v_rejected > 0 then v_reason end);
  end loop;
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
      v_in := v_in || jsonb_build_object('line', v_rec.n, 'item_id', v_item.store_item_id, 'batch_number', v_rec.line -> 'batch_number',
                                         'expiry_date', v_rec.line -> 'expiry_date', 'quantity', v_units);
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
comment on function public.receive_store_order is
  'Livraison d''une commande au magasin : les articles tenus en stock y entrent (lot et péremption pour les produits médicaux), le reste est noté.';

-- La pharmacie, le demandeur et l'accueil ne reçoivent plus de commande ; les réceptions déjà faites restent.
drop function public.receive_pharmacy_order(uuid, jsonb, text, text, date, text, uuid);
drop function public.receive_purchase_order(uuid, jsonb, date, text, text, uuid);

create or replace function public.store_deliveries(p_facility_id uuid)
returns table (order_id uuid, order_number varchar, supplier_name varchar, health boolean, medical boolean, order_date date, expected_on date, requester_name varchar,
               service_name varchar, can_receive boolean, order_item_id uuid, line_number integer, description varchar, unit_label varchar,
               store_item_id uuid, stock_unit varchar, units_per_unit integer, quantity_ordered integer, units_received bigint, units_left bigint, packaging_changed boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_receive boolean;
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('store.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au magasin de cet établissement.' using errcode = '42501';
  end if;
  v_receive := app.has_permission('store.receive', p_facility_id);
  return query
  select o.id, o.order_number, o.supplier_name, o.kind = 'HEALTH', r.medical, o.order_date, o.expected_on, pr.display_name::varchar, sv.name::varchar,
         v_receive and app.may_receive_order(o),
         i.id, i.line_number, i.description, i.unit_label, i.store_item_id, s.unit_label, i.units_per_unit, i.quantity,
         x.received, greatest(i.quantity::bigint * i.units_per_unit - x.received, 0), coalesce(s.units_per_purchase_unit <> i.units_per_unit, false)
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
  order by o.expected_on nulls last, o.order_number, i.line_number;
end;
$$;
comment on function public.store_deliveries is 'Commandes que le magasin attend, sans leurs prix.';

-- -----------------------------------------------------------------------------
-- Lectures
-- -----------------------------------------------------------------------------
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
  v_receive := app.has_permission('store.receive', p_facility_id);
  v_request := app.has_permission('purchasing.request', p_facility_id);
  v_view := app.has_permission('purchasing.view', p_facility_id);
  if not (v_receive or v_request or v_view) then
    raise exception 'Vous n''avez pas accès aux livraisons de cet établissement.' using errcode = '42501';
  end if;
  return query
  select o.id, o.order_number, o.supplier_name, o.order_date, o.expected_on, pr.display_name::varchar,
         v_receive and app.may_receive_order(o),
         i.id, i.line_number, i.description, i.unit_label, i.quantity, x.received, greatest(i.quantity - x.received, 0)
  from public.purchase_orders o
  join public.profiles pr on pr.id = o.requested_by
  join public.purchase_order_items i on i.purchase_order_id = o.id and i.store_item_id is null
  cross join lateral (select app.purchase_item_received(i.id) as received) x
  where o.facility_id = p_facility_id and o.kind = 'GENERAL'
    and (o.status = 'ISSUED' or (o.status = 'CLOSED' and app.purchase_order_correctable(o.id)))
    and (v_receive or v_view or o.requested_by = auth.uid())
    and exists (select 1 from public.purchase_order_items j
                where j.purchase_order_id = o.id and j.store_item_id is null and app.purchase_item_received(j.id) < j.quantity)
  order by o.expected_on nulls last, o.order_number, i.line_number;
end;
$$;

comment on function public.purchase_deliveries is
  'Matériel et articles hors stock commandés et pas encore livrés, sans leurs prix. Les articles du magasin : store_deliveries.';

create or replace function public.purchase_recent_receipts(p_facility_id uuid, p_since date)
returns table (
  receipt_id uuid, receipt_number varchar, order_id uuid, order_number varchar, supplier_name varchar, received_on date,
  delivery_note_number varchar, notes varchar, received_by_name varchar, created_at timestamptz,
  cancelled_at timestamptz, cancel_reason varchar, can_cancel boolean, lines jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me      uuid := auth.uid();
  v_receive boolean;
  v_request boolean;
  v_view    boolean;
begin
  if v_me is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) then
    raise exception 'Vous n''avez pas accès aux livraisons de cet établissement.' using errcode = '42501';
  end if;
  v_receive := app.has_permission('store.receive', p_facility_id);
  v_request := app.has_permission('purchasing.request', p_facility_id);
  v_view := app.has_permission('purchasing.view', p_facility_id);
  if not (v_receive or v_request or v_view) then
    raise exception 'Vous n''avez pas accès aux livraisons de cet établissement.' using errcode = '42501';
  end if;
  return query
  select x.id, x.receipt_number, x.order_id, x.order_number, x.supplier_name, x.received_on, x.delivery_note_number, x.notes,
         pr.display_name::varchar, x.created_at, x.cancelled_at, x.cancel_reason,
         -- Mêmes règles que cancel_purchase_receipt, qui refait le contrôle.
         x.cancelled_at is null and x.created_at >= now() - interval '7 days' and v_receive and app.may_receive_order(x.o),
         (select coalesce(jsonb_agg(jsonb_build_object('description', i.description, 'unit_label', i.unit_label,
                   'quantity_received', ri.quantity_received, 'quantity_rejected', ri.quantity_rejected,
                   'reject_reason', ri.reject_reason) order by i.line_number), '[]'::jsonb)
          from public.purchase_receipt_items ri join public.purchase_order_items i on i.id = ri.purchase_order_item_id
          where ri.purchase_receipt_id = x.id)
  from (select r.*, o, o.id as order_id, o.order_number, o.supplier_name, o.requested_by
        from public.purchase_receipts r join public.purchase_orders o on o.id = r.purchase_order_id
        where r.facility_id = p_facility_id
          -- Une livraison ancienne notée aujourd'hui doit pouvoir se relire et s'annuler.
          and (r.received_on >= coalesce(p_since, app.org_today(r.organization_id) - 30)
               or r.created_at >= coalesce(p_since, app.org_today(r.organization_id) - 30))
          and (v_receive or v_view or o.requested_by = v_me)
        order by r.created_at desc limit 100) x
  join public.profiles pr on pr.id = x.received_by
  order by x.created_at desc, x.id;
end;
$$;
comment on function public.purchase_recent_receipts is
  'Les 100 dernières livraisons de matériel et refus notés depuis une date, sans les prix (demandeur, magasin ou purchasing.view).';

create or replace function public.purchase_open_orders(p_facility_id uuid, p_kind text default null)
returns setof uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me      uuid := auth.uid();
  v_view    boolean;
  v_request boolean;
  v_pharma  boolean;
begin
  if v_me is null then
    raise exception 'Connectez-vous pour lire les commandes.' using errcode = '42501';
  end if;
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids()) then
    return;
  end if;
  -- Mêmes droits que app.can_read_purchase, lus une seule fois pour l'établissement.
  v_view := app.has_permission('purchasing.view', p_facility_id);
  v_request := app.has_permission('purchasing.request', p_facility_id);
  v_pharma := app.has_permission('pharmacy.receive', p_facility_id) or app.has_permission('store.issue', p_facility_id);
  if not (v_view or v_request or v_pharma) then
    return;
  end if;
  return query
  select o.id from public.purchase_orders o
  where o.facility_id = p_facility_id and o.organization_id = app.current_organization_id()
    and o.status in ('TO_APPROVE', 'TO_SIGN', 'ISSUED', 'CLOSED')
    and (p_kind is null or o.kind = p_kind)
    and (v_view or (v_request and o.requested_by = v_me) or (v_pharma and o.kind = 'HEALTH'))
    and case o.status
          when 'TO_APPROVE' then true
          when 'TO_SIGN' then true
          -- Le calcul complet seulement pour les rares commandes soldées dont une réception a été annulée.
          when 'CLOSED' then
            (exists (select 1 from public.purchase_receipts r where r.purchase_order_id = o.id and r.cancelled_at >= o.ended_at)
             or exists (select 1 from public.purchase_order_pharmacy_receipts l join public.pharmacy_receipts pr on pr.id = l.pharmacy_receipt_id
                        where l.purchase_order_id = o.id and pr.cancelled_at >= o.ended_at)
             or exists (select 1 from public.store_receipts sr where sr.purchase_order_id = o.id and sr.cancelled_at >= o.ended_at))
            and app.purchase_order_correctable(o.id)
          else true end
    and (o.status in ('TO_APPROVE', 'TO_SIGN') or exists (
           select 1 from public.purchase_order_items i where i.purchase_order_id = o.id
           and app.purchase_item_received(i.id) < i.quantity::bigint * i.units_per_unit))
  order by o.expected_on nulls last, o.ordered_at
  limit 200;
end;
$$;

drop function public.purchase_order_follow_up(uuid[]);
create function public.purchase_order_follow_up(p_order_ids uuid[])
returns table (order_id uuid, missing text[], can_decide boolean, can_sign boolean, delivery text, correctable boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'Connectez-vous pour lire les commandes.' using errcode = '42501';
  end if;
  if cardinality(p_order_ids) > 500 then
    raise exception 'Trop de commandes lues à la fois.' using errcode = '22023';
  end if;
  return query
  select o.id, m.missing,
         -- Mêmes règles que decide_purchase_order, qui refait le contrôle.
         o.status = 'TO_APPROVE' and v_me <> o.ordered_by and v_me <> all (r.pricers)
           and (v_me = o.requested_by or v_me is distinct from r.created_by)
           and not exists (select 1 from public.purchase_approvals a
                           where a.purchase_order_id = o.id and a.decision = 'APPROVED' and a.decided_by = v_me)
           and 'DIRECTION' = any (m.missing) and app.has_permission('purchasing.approve_high', o.facility_id),
         -- Mêmes règles que sign_purchase_order.
         o.status = 'TO_SIGN' and v_me <> o.ordered_by and v_me <> all (r.pricers) and app.has_permission('purchasing.sign_order', o.facility_id)
           and not exists (select 1 from public.purchase_approvals a where a.purchase_order_id = o.id and a.capacity = 'DIRECTION'
                           and a.decision = 'APPROVED' and a.decided_by = v_me),
         d.delivery,
         coalesce(app.purchase_order_correctable(o.id), false)
  from public.purchase_orders o
  join public.purchase_requests r on r.id = o.purchase_request_id
  cross join lateral (select case when o.status = 'TO_APPROVE' then app.purchase_missing_capacities(r, o.id, 1)
                                  else array[]::text[] end as missing) m
  cross join lateral (
    select case when bool_and(x.received >= x.ordered) then 'COMPLETE' when bool_or(x.received > 0) then 'PARTIAL' else 'NONE' end as delivery
    from (select i.quantity::bigint * i.units_per_unit as ordered, app.purchase_item_received(i.id) as received
          from public.purchase_order_items i where i.purchase_order_id = o.id) x) d
  where o.id = any (p_order_ids) and o.organization_id = app.current_organization_id()
    and app.can_read_purchase(o.facility_id, o.requested_by, o.kind);
end;
$$;

create or replace function public.store_purchase_needs(p_facility_id uuid)
returns table (
  item_id uuid, product_id uuid, kind varchar, name varchar, unit_label varchar, stock_unit varchar, units_per_unit integer,
  critical_level integer, maximum_level integer, quantity_available bigint, quantity_expected bigint, suggested_quantity bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('store.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au stock du magasin de cet établissement.' using errcode = '42501';
  end if;
  return query
  with need as (
    select i.*, coalesce((select sum(l.quantity_available) from public.store_lots l
                          where l.facility_id = p_facility_id and l.item_id = i.id and l.quantity_available > 0 and app.store_lot_usable(l)), 0)::bigint as available
    from public.store_items i
    where i.organization_id = app.current_organization_id() and i.status = 'ACTIVE' and i.critical_level > 0
  ), waited as (
    select n.*,
           -- Lignes de demandes en cours pas encore commandées, et commandes pas encore reçues, en unités de stock.
           ((select coalesce(sum(greatest(x.quantity - app.purchase_item_ordered(x.id), 0) * x.units_per_unit), 0)
             from public.purchase_request_items x join public.purchase_requests r on r.id = x.purchase_request_id
             where r.facility_id = p_facility_id and r.status in ('TO_PRICE', 'SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED')
               and (x.store_item_id = n.id or x.product_id = n.product_id))
            + (select coalesce(sum(greatest(o.quantity::bigint * o.units_per_unit - app.purchase_item_received(o.id), 0)), 0)
               from public.purchase_order_items o
               join public.purchase_orders c on c.id = o.purchase_order_id
               join public.purchase_request_items x on x.id = o.purchase_request_item_id
               where c.facility_id = p_facility_id and c.status in ('TO_APPROVE', 'TO_SIGN', 'ISSUED')
                 and (x.store_item_id = n.id or x.product_id = n.product_id))) as expected
    from need n where n.available <= n.critical_level
  )
  select w.id, w.product_id, w.kind, w.name, coalesce(w.purchase_unit, w.unit_label), w.unit_label, w.units_per_purchase_unit,
         w.critical_level, w.maximum_level, w.available, w.expected::bigint,
         ceil(greatest(coalesce(w.maximum_level, w.critical_level::bigint * 2) - w.available - w.expected, 0)::numeric / w.units_per_purchase_unit)::bigint
  from waited w
  order by w.kind desc, w.name;
end;
$$;

-- La pharmacie ne fait plus acheter : ses produits sous le minimum se demandent au magasin.
drop function public.pharmacy_purchase_needs(uuid);
create or replace function public.pharmacy_store_needs(p_facility_id uuid)
returns table (item_id uuid, name varchar, unit_label varchar, minimum_stock integer, quantity_available bigint, quantity_awaited bigint, suggested_quantity bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if auth.uid() is null or p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('pharmacy.view', p_facility_id) then
    raise exception 'Vous n''avez pas accès au stock de la pharmacie de cet établissement.' using errcode = '42501';
  end if;
  return query
  with need as (
    select s.id, p.name, p.dispensing_unit, p.minimum_stock, p.maximum_stock,
           (select coalesce(sum(b.quantity_available), 0) from public.pharmacy_batches b
            where b.facility_id = p_facility_id and b.product_id = p.id and b.status = 'AVAILABLE'
              and b.expiry_date >= app.org_today(p.organization_id))::bigint as available,
           -- Demandé et pas encore remis, ou en route vers la pharmacie.
           (select coalesce(sum(ri.quantity_requested - ri.quantity_served), 0)
            from public.store_request_items ri join public.store_requests r on r.id = ri.store_request_id
            where ri.item_id = s.id and r.facility_id = p_facility_id and r.destination = 'PHARMACY' and r.status in ('SUBMITTED', 'PARTIALLY_SERVED'))::bigint
           + (select coalesce(-sum(m.quantity), 0)
              from public.store_movements m join public.store_handovers h on h.id = m.handover_id
              where m.item_id = s.id and h.facility_id = p_facility_id and h.status = 'IN_TRANSIT')::bigint as awaited
    from public.pharmacy_products p join public.store_items s on s.product_id = p.id
    where p.organization_id = app.current_organization_id() and p.status = 'ACTIVE' and p.minimum_stock > 0
  )
  select n.id, n.name, n.dispensing_unit, n.minimum_stock, n.available, n.awaited,
         greatest(coalesce(n.maximum_stock, n.minimum_stock::bigint * 2) - n.available - n.awaited, 0)
  from need n
  where n.available < n.minimum_stock
  order by n.name;
end;
$$;
comment on function public.pharmacy_store_needs is 'Produits sous le stock minimum de la pharmacie, avec la quantité à demander au magasin.';

create or replace function public.supplier_invoice_follow_up(p_invoice_ids uuid[])
returns table (invoice_id uuid, missing text[], can_decide boolean, issues jsonb, pharmacy_receipt text, replaces text, replaced boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Connectez-vous pour lire les factures.' using errcode = '42501';
  end if;
  if cardinality(p_invoice_ids) > 500 then
    raise exception 'Trop de factures lues à la fois.' using errcode = '22023';
  end if;
  return query
  select i.id, app.supplier_invoice_missing(i), app.supplier_invoice_capacity(i) is not null, app.supplier_invoice_issues(i),
         -- Sans commande : le magasin ou la pharmacie a peut-être noté une livraison avec ce numéro de facture.
         (select x.receipt_number || ' du ' || to_char(x.received_on, 'DD/MM/YYYY') || coalesce(', commande ' || o.order_number, '')
          from (select r.receipt_number, r.received_on, r.invoice_number, l.purchase_order_id
                from public.pharmacy_receipts r left join public.purchase_order_pharmacy_receipts l on l.pharmacy_receipt_id = r.id
                where r.facility_id = i.facility_id and r.supplier_id = i.supplier_id and r.cancelled_at is null
                union all
                select r.receipt_number, r.received_on, r.invoice_number, r.purchase_order_id
                from public.store_receipts r
                where r.facility_id = i.facility_id and r.supplier_id = i.supplier_id and r.cancelled_at is null) x
          left join public.purchase_orders o on o.id = x.purchase_order_id
          where i.purchase_order_id is null
            and regexp_replace(upper(x.invoice_number), '[^A-Z0-9]', '', 'g') = i.reference_key
            and abs(x.received_on - i.invoice_date) <= 90
          order by x.received_on desc limit 1),
         -- Ce que cette facture corrige, et si elle a elle-même été corrigée.
         (select x.invoice_number || case x.status when 'REFUSED' then ', refusée : ' else ', annulée : ' end || x.end_reason
          from public.supplier_invoices x where x.id = i.replaces_id),
         exists (select 1 from public.supplier_invoices x where x.replaces_id = i.id and x.status <> 'CANCELLED')
  from public.supplier_invoices i
  where i.id = any (p_invoice_ids) and i.organization_id = app.current_organization_id()
    and app.has_permission('purchasing.view', i.facility_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- Tableaux de bord
-- -----------------------------------------------------------------------------
create or replace function app.dash_purchases_to_decide(p_facility_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.dash_parts('purchases_to_decide', jsonb_build_array(
    (select app.dash_task('REQUESTS', count(*), count(*) filter (where r.priority = 'URGENT'))
     from public.purchase_requests r
     where r.facility_id = p_facility_id and r.status = 'SUBMITTED' and app.purchase_request_action(r) in ('ADVISE', 'DECIDE')
       -- L'avis médical a sa propre tâche.
       and not (r.medical and app.purchase_request_action(r) = 'ADVISE')),
    (select app.dash_task('ORDERS', count(*))
     from public.purchase_order_follow_up((select coalesce(array_agg(o.id), '{}') from (
       select z.id from public.purchase_orders z where z.facility_id = p_facility_id and z.status = 'TO_APPROVE' order by z.ordered_at limit 500) o)) f
     where f.can_decide),
    (select app.dash_task('SIGNATURES', count(*))
     from public.purchase_order_follow_up((select coalesce(array_agg(o.id), '{}') from (
       select z.id from public.purchase_orders z where z.facility_id = p_facility_id and z.status = 'TO_SIGN' order by z.ordered_at limit 500) o)) f
     where f.can_sign),
    (select app.dash_task('INVOICES', count(*)) from public.supplier_invoices i
     where i.facility_id = p_facility_id and i.status = 'TO_APPROVE' and app.supplier_invoice_capacity(i) is not null)))
$$;

create or replace function app.dashboard_acheteur(p_facility_id uuid)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_org   uuid := app.current_organization_id();
  w       record;
  v_since date;
begin
  select * into w from app.dash_periods(v_org);
  v_since := (date_trunc('month', w.today) - interval '2 months')::date;
  return jsonb_build_object(
    'tasks', (
      with open_orders as (
        select o.expected_on from public.purchase_orders o where o.facility_id = p_facility_id and app.dash_order_open(o)
      )
      select jsonb_build_array(
        (select app.dash_task('requests_to_price', count(*), count(*) filter (where r.priority = 'URGENT')) from public.purchase_requests r
         where r.facility_id = p_facility_id and r.status = 'TO_PRICE'),
        (select app.dash_task('requests_to_order', count(*), count(*) filter (where r.priority = 'URGENT')) from public.purchase_requests r
         where r.facility_id = p_facility_id and r.status = 'APPROVED'
           and exists (select 1 from public.purchase_request_items i where i.purchase_request_id = r.id and i.quantity > app.purchase_item_ordered(i.id))),
        (select app.dash_task('orders_late', count(*), count(*)) from open_orders o where o.expected_on < w.today),
        (select app.dash_task('orders_waiting', count(*)) from public.purchase_orders o where o.facility_id = p_facility_id and o.status in ('TO_APPROVE', 'TO_SIGN')))),
    'figures', jsonb_build_array(
      (select app.dash_figure('ordered_month', coalesce(sum(o.total_amount) filter (where o.issued_at >= w.month_start), 0),
                              coalesce(sum(o.total_amount) filter (where o.issued_at < w.prev_month_end), 0))
       from public.purchase_orders o
       where o.facility_id = p_facility_id and o.status in ('ISSUED', 'CLOSED') and o.issued_at >= w.prev_month_start),
      (select app.dash_figure('orders_open', count(*), null, sum(o.total_amount)::bigint)
       from public.purchase_orders o where o.facility_id = p_facility_id and app.dash_order_open(o)))
      || (select jsonb_build_array(
            app.dash_figure('delivery_delay', round((percentile_cont(0.5) within group (order by d.received_on - d.ordered_on))::numeric), null, count(*)),
            app.dash_figure('on_time_rate', round(100.0 * count(*) filter (where d.received_on <= d.expected_on) / nullif(count(d.expected_on), 0)), null, count(d.expected_on)))
          -- Commandes livrées en entier, à la date de la dernière livraison, sur les 90 derniers jours.
          from (select o.expected_on, app.org_local(v_org, o.issued_at)::date as ordered_on, l.received_on
                from public.purchase_orders o
                cross join lateral (
                  select max(r.received_on) as received_on
                  from (select p.received_on from public.purchase_receipts p where p.purchase_order_id = o.id and p.cancelled_at is null
                        union all
                        select r.received_on from public.purchase_order_pharmacy_receipts k
                        join public.pharmacy_receipts r on r.id = k.pharmacy_receipt_id and r.cancelled_at is null
                        where k.purchase_order_id = o.id
                        union all
                        select s.received_on from public.store_receipts s where s.purchase_order_id = o.id and s.cancelled_at is null) r) l
                where o.facility_id = p_facility_id and o.status in ('ISSUED', 'CLOSED') and o.issued_at > now() - interval '2 years'
                  and l.received_on > w.today - 90
                  and not exists (select 1 from public.purchase_order_items i
                                  where i.purchase_order_id = o.id and app.purchase_item_received(i.id) < i.quantity::bigint * i.units_per_unit)) d),
    'chart', (
      -- Les huit premiers fournisseurs ; les suivants ensemble, à la fin.
      select jsonb_build_object('key', 'ordered_by_supplier', 'points',
                                coalesce(jsonb_agg(jsonb_build_object('label', y.label, 'values', jsonb_build_array(y.total)) order by y.rank), '[]'::jsonb))
      from (select case when x.rank <= 8 then x.name else 'OTHERS' end as label, least(x.rank, 9) as rank, sum(x.total) as total
            from (select max(o.supplier_name) as name, sum(o.total_amount) as total, row_number() over (order by sum(o.total_amount) desc, max(o.supplier_name)) as rank
                  from public.purchase_orders o
                  where o.facility_id = p_facility_id and o.status in ('ISSUED', 'CLOSED') and o.issued_at >= app.org_day_start(v_org, v_since)
                  group by o.supplier_id) x
            group by 1, 2) y));
end;
$$;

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
        (select app.dash_task('store_deliveries', count(*), count(*) filter (where o.expected_on < w.today))
         from public.purchase_orders o where o.facility_id = p_facility_id
           and (app.dash_order_open(o) or (o.status = 'CLOSED' and app.purchase_order_correctable(o.id)
                                           and exists (select 1 from public.purchase_order_items i where i.purchase_order_id = o.id
                                                       and app.purchase_item_received(i.id) < i.quantity::bigint * i.units_per_unit)))),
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
      and p.proname in ('sign_purchase_order', 'receive_store_order', 'store_deliveries', 'pharmacy_store_needs', 'purchase_order_follow_up')
  loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'app'::regnamespace and p.proname in ('insert_store_receipt', 'insert_purchase_receipt')
  loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end;
$$;
