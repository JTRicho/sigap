-- =============================================================================
-- SIGAP - Demandes d'achat sans prix
-- Le demandeur d'un matériel ou d'un équipement (demande GENERAL) indique seulement la quantité. Sa
-- demande arrive au responsable des achats, qui saisit les prix estimés ou la renvoie si elle n'est
-- pas claire ; elle part ensuite à la validation (directeur financier, directeur). Les produits de
-- santé, demandés par le pharmacien, gardent leur prix à la saisie.
-- Les demandes déjà enregistrées avec un prix ne changent pas.
-- =============================================================================
alter table public.purchase_requests drop constraint purchase_requests_status_check;
-- TO_PRICE à chiffrer par les achats ; les autres états sont décrits à la création de la table.
alter table public.purchase_requests add constraint purchase_requests_status_check
  check (status in ('TO_PRICE', 'SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED', 'REFUSED', 'CANCELLED', 'CLOSED'));
alter table public.purchase_requests
  add column priced_by uuid references public.profiles (id),
  add column priced_at timestamptz,
  add column pricers uuid[] not null default '{}',
  add constraint purchase_requests_priced check ((priced_by is null) = (priced_at is null) and (priced_by is null) = (pricers = '{}')),
  add constraint purchase_requests_to_price check (status <> 'TO_PRICE' or (kind = 'GENERAL' and priced_by is null));
comment on column public.purchase_requests.priced_by is 'Responsable des achats qui a saisi les prix en dernier.';
comment on column public.purchase_requests.pricers is 'Tous ceux qui ont saisi des prix depuis le dernier envoi du demandeur ; aucun ne valide la demande.';

alter table public.purchase_request_items alter column estimated_unit_price drop not null;
comment on column public.purchase_request_items.estimated_unit_price is 'Vide tant que les achats n''ont pas chiffré la demande.';

-- FINANCE directeur financier ; DIRECTION directeur ; PURCHASING achats, qui renvoient seulement.
alter table public.purchase_approvals drop constraint purchase_approvals_capacity_check;
alter table public.purchase_approvals add constraint purchase_approvals_capacity_check
  check (capacity in ('FINANCE', 'DIRECTION', 'PURCHASING'));
alter table public.purchase_approvals add constraint purchase_approvals_purchasing_returns
  check (capacity <> 'PURCHASING' or (decision = 'CHANGES_REQUESTED' and purchase_order_id is null));

-- -----------------------------------------------------------------------------
-- Verrous : le prix estimé d'une ligne se saisit après coup, rien d'autre
-- -----------------------------------------------------------------------------
create or replace function app.guard_purchasing()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status text;
  v_kind   text;
  v_free   text[] := array['status', 'issued_at', 'ended_at', 'ended_by', 'end_reason', 'reopened_at', 'reopened_by',
                           'reopen_reason', 'updated_at', 'updated_by'];
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'Les données des achats ne s''effacent pas en masse.' using errcode = '22023';
  end if;
  if tg_table_name = 'purchase_request_items' then
    select r.status, r.kind into v_status, v_kind from public.purchase_requests r
    where r.id = case when tg_op = 'INSERT' then new.purchase_request_id else old.purchase_request_id end;
    if tg_op = 'UPDATE' then
      -- Seul le prix estimé se saisit après coup, par les achats, avant la validation. Le total de la
      -- ligne est calculé par la base après ce contrôle.
      if v_kind <> 'GENERAL' or v_status not in ('TO_PRICE', 'SUBMITTED')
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
-- Demande : pas de prix pour un matériel ou un équipement
-- -----------------------------------------------------------------------------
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
    if p_request.kind = 'GENERAL' then
      if coalesce(jsonb_typeof(v_line -> 'estimated_unit_price'), 'null') <> 'null' then
        raise exception '% : le prix n''est pas saisi par le demandeur, c''est le responsable des achats qui l''indique.', v_label
          using errcode = '22023';
      end if;
    elsif v_price is null or v_price not between 1 and 1000000000 then
      raise exception '% : donnez un prix estimé, en FCFA entiers, taxes comprises (unité : %).', v_label, v_unit
        using errcode = '22023';
    end if;
    insert into public.purchase_request_items (organization_id, facility_id, purchase_request_id, line_number, product_id,
                                               description, unit_label, units_per_unit, quantity, estimated_unit_price, notes)
    values (p_request.organization_id, p_request.facility_id, p_request.id, v_rec.n, v_product.id, v_desc, v_unit, v_factor, v_qty, v_price,
            app.json_text(v_line, 'notes', 300, v_label || ' : précision'));
    v_total := v_total + v_qty::numeric * coalesce(v_price, 0);
  end loop;
  if v_total > 100000000000 then
    raise exception 'Le total estimé (% FCFA) est trop grand : vérifiez les quantités et les prix.', app.fcfa(v_total)
      using errcode = '22023';
  end if;
  return v_total;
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
                                        estimated_total, approval_threshold, requested_by, submission_id, status)
  select v_org, p_facility_id, p_kind, p_service_id, v_reason, p_priority, p_needed_by, 0, s.high_value_threshold, auth.uid(),
         p_submission_id, case when p_kind = 'GENERAL' then 'TO_PRICE' else 'SUBMITTED' end
  from app.get_purchasing_settings(v_org) s
  returning * into v_row;
  v_total := app.insert_purchase_request_items(v_row, p_lines);
  update public.purchase_requests set estimated_total = v_total where id = v_row.id returning * into v_row;
  perform app.emit_event('purchasing.request_submitted', 'purchase_request', v_row.id, v_row.facility_id,
                         jsonb_build_object('kind', v_row.kind));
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
  if v_row.status not in ('TO_PRICE', 'SUBMITTED', 'CHANGES_REQUESTED') then
    raise exception 'Cette demande ne se modifie plus.' using errcode = '22023';
  end if;
  perform app.check_purchase_request_fields(v_row.organization_id, v_row.facility_id, v_reason, p_priority, p_service_id,
                                            case when p_needed_by is distinct from v_row.needed_by then p_needed_by end);
  delete from public.purchase_request_items i where i.purchase_request_id = p_id;
  v_total := app.insert_purchase_request_items(v_row, p_lines);
  update public.purchase_requests
     set reason = v_reason, service_id = p_service_id, needed_by = p_needed_by, priority = p_priority,
         estimated_total = v_total, status = case when kind = 'GENERAL' then 'TO_PRICE' else 'SUBMITTED' end,
         round = round + 1, requested_by = auth.uid(), priced_by = null, priced_at = null, pricers = '{}',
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
  if v_row.status not in ('TO_PRICE', 'SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED') then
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

-- -----------------------------------------------------------------------------
-- Chiffrage par les achats
-- -----------------------------------------------------------------------------
-- p_prices : [{"item_id": …, "estimated_unit_price": …}], une entrée par ligne. Sur une demande déjà
-- envoyée à la validation, corriger un prix annule les accords donnés sur l'ancien montant.
create or replace function public.price_purchase_request(p_id uuid, p_prices jsonb, p_expected_updated_at timestamptz)
returns public.purchase_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row   public.purchase_requests := app.lock_purchase_request(p_id);
  v_item  record;
  v_given jsonb;
  v_price bigint;
  v_total numeric := 0;
  v_same  boolean := true;
begin
  if not app.has_permission('purchasing.order', v_row.facility_id) then
    raise exception 'Seul le responsable des achats indique les prix.' using errcode = '42501';
  end if;
  if auth.uid() = v_row.requested_by then
    raise exception 'Personne n''indique les prix de sa propre demande.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette demande a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  if v_row.kind <> 'GENERAL' or v_row.status not in ('TO_PRICE', 'SUBMITTED') then
    raise exception 'Les prix de cette demande ne se saisissent pas ou plus.' using errcode = '22023';
  end if;
  if p_prices is null or jsonb_typeof(p_prices) <> 'array' then
    raise exception 'Prix invalides : la liste est illisible.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_prices) <> (select count(*) from public.purchase_request_items i where i.purchase_request_id = p_id) then
    raise exception 'Donnez un prix pour chaque article de la demande.' using errcode = '22023';
  end if;
  for v_item in select i.* from public.purchase_request_items i where i.purchase_request_id = p_id order by i.line_number loop
    select p.value into v_given from jsonb_array_elements(p_prices) p
    where jsonb_typeof(p.value) = 'object' and p.value ->> 'item_id' = v_item.id::text limit 1;
    v_price := app.jsonb_int(v_given -> 'estimated_unit_price');
    if v_price is null or v_price not between 1 and 1000000000 then
      raise exception 'Ligne % (%) : donnez un prix estimé, en FCFA entiers, taxes comprises (unité : %).',
        v_item.line_number, v_item.description, v_item.unit_label using errcode = '22023';
    end if;
    v_same := v_same and v_item.estimated_unit_price is not distinct from v_price;
    update public.purchase_request_items set estimated_unit_price = v_price where id = v_item.id;
    v_total := v_total + v_item.quantity::numeric * v_price;
  end loop;
  if v_total > 100000000000 then
    raise exception 'Le total estimé (% FCFA) est trop grand : vérifiez les quantités et les prix.', app.fcfa(v_total)
      using errcode = '22023';
  end if;
  -- Renvoyer les mêmes prix annulerait pour rien les accords déjà donnés.
  if v_same then
    raise exception 'Aucun prix n''a changé.' using errcode = '22023';
  end if;
  update public.purchase_requests
     set estimated_total = v_total, round = round + case when status = 'SUBMITTED' then 1 else 0 end, status = 'SUBMITTED',
         priced_by = auth.uid(), priced_at = now(), pricers = array_append(array_remove(pricers, auth.uid()), auth.uid()),
         approval_threshold = (select s.high_value_threshold from app.get_purchasing_settings(v_row.organization_id) s)
   where id = p_id returning * into v_row;
  perform app.emit_event('purchasing.request_priced', 'purchase_request', v_row.id, v_row.facility_id, '{}'::jsonb);
  return v_row;
end;
$$;
comment on function public.price_purchase_request is
  'Le responsable des achats saisit les prix estimés d''une demande, qui part à la validation (purchasing.order).';

create or replace function public.return_purchase_request(p_id uuid, p_reason text, p_expected_updated_at timestamptz)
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
    raise exception 'Seul le responsable des achats renvoie une demande à chiffrer.' using errcode = '42501';
  end if;
  if auth.uid() = v_row.requested_by then
    raise exception 'C''est votre demande : modifiez-la ou retirez-la.' using errcode = '42501';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette demande a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  if v_row.status <> 'TO_PRICE' then
    raise exception 'Cette demande n''est pas à chiffrer.' using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'Indiquez le motif, le demandeur le lira.' using errcode = '22023';
  end if;
  insert into public.purchase_approvals (organization_id, facility_id, purchase_request_id, round, capacity, decision,
                                         amount, reason, decided_by)
  values (v_row.organization_id, v_row.facility_id, p_id, v_row.round, 'PURCHASING', 'CHANGES_REQUESTED', 0, v_reason, auth.uid());
  update public.purchase_requests set status = 'CHANGES_REQUESTED' where id = p_id returning * into v_row;
  perform app.emit_event('purchasing.request_decided', 'purchase_request', v_row.id, v_row.facility_id,
                         jsonb_build_object('decision', 'CHANGES_REQUESTED', 'status', v_row.status));
  return v_row;
end;
$$;
comment on function public.return_purchase_request is
  'Le responsable des achats renvoie au demandeur une demande qu''il ne peut pas chiffrer (purchasing.order).';

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname in ('price_purchase_request', 'return_purchase_request')
  loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Accords attendus : la demande du directeur ne vaut plus accord de la direction à partir du seuil quand
-- ce sont les achats qui en ont fixé le montant.
-- -----------------------------------------------------------------------------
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
  if not 'DIRECTION' = any (v_given) and not (v_by_direction and p_order_id is null and p_request.priced_by is null) then
    v_missing := v_missing || 'DIRECTION'::text;
  end if;
  return v_missing;
end;
$$;

-- -----------------------------------------------------------------------------
-- Validation et devis
-- -----------------------------------------------------------------------------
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
  v_missing  text[];
begin
  if not (app.has_permission('purchasing.approve', v_row.facility_id)
          or app.has_permission('purchasing.approve_high', v_row.facility_id)) then
    raise exception 'Vous n''avez pas le droit de valider une demande d''achat.' using errcode = '42501';
  end if;
  -- Exception : le directeur n'a pas fixé le prix de sa propre demande ; à partir du seuil, il donne
  -- lui-même l'accord de la direction sur le montant, et les finances valident de toute façon.
  -- created_by : la demande d'un pharmacien reprise par un collègue reste aussi la sienne.
  if auth.uid() in (v_row.requested_by, v_row.created_by)
     and not (auth.uid() = v_row.requested_by and v_row.priced_by is not null and v_row.status = 'SUBMITTED'
              and p_decision is not distinct from 'APPROVED' and v_row.estimated_total >= v_row.approval_threshold
              and app.has_permission('purchasing.approve_high', v_row.facility_id)) then
    raise exception 'Personne ne valide sa propre demande d''achat.' using errcode = '42501';
  end if;
  if auth.uid() = any (v_row.pricers) then
    raise exception 'La personne qui a indiqué les prix ne valide pas la demande.' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('APPROVED', 'REFUSED', 'CHANGES_REQUESTED') then
    raise exception 'Décision : valider, refuser ou renvoyer au demandeur.' using errcode = '22023';
  end if;
  if p_expected_updated_at is null or v_row.updated_at <> p_expected_updated_at then
    raise exception 'Cette demande a été modifiée entre-temps. Rechargez-la.' using errcode = '40001';
  end if;
  -- Une demande renvoyée dont l'auteur ne répond plus, ou sans prix, peut déjà être refusée.
  if v_row.status <> 'SUBMITTED' and not (v_row.status in ('TO_PRICE', 'CHANGES_REQUESTED') and p_decision = 'REFUSED') then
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
  v_missing := case when v_row.status <> 'SUBMITTED' then array['FINANCE', 'DIRECTION']
                    else app.purchase_missing_capacities(v_row, null, v_row.round, v_row.estimated_total) end;
  if auth.uid() = v_row.requested_by then
    v_missing := array_remove(v_missing, 'FINANCE');
  end if;
  v_capacity := app.purchase_decider_capacity(v_row.facility_id, v_missing);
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
  if v_req.status not in ('TO_PRICE', 'SUBMITTED', 'APPROVED') then
    raise exception 'Les devis se notent sur une demande à chiffrer, à valider ou validée.' using errcode = '22023';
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

comment on function public.record_purchase_quote is
  'Note le devis d''un fournisseur sur une demande à chiffrer, à valider ou validée ; remplace son devis précédent (purchasing.order).';

-- Commande qui dépasse : qui a indiqué les prix ne la valide pas non plus.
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

create or replace function public.purchase_order_follow_up(p_order_ids uuid[])
returns table (order_id uuid, missing text[], can_decide boolean, delivery text, correctable boolean)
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
           and (('FINANCE' = any (m.missing) and v_me <> o.requested_by and app.has_permission('purchasing.approve', o.facility_id))
                or ('DIRECTION' = any (m.missing) and app.has_permission('purchasing.approve_high', o.facility_id))),
         d.delivery,
         coalesce(app.purchase_order_correctable(o.id), false)
  from public.purchase_orders o
  join public.purchase_requests r on r.id = o.purchase_request_id
  cross join lateral (select case when o.status = 'TO_APPROVE' then app.purchase_missing_capacities(r, o.id, 1, o.approval_amount)
                                  else array[]::text[] end as missing) m
  cross join lateral (
    select case when bool_and(x.received >= x.ordered) then 'COMPLETE' when bool_or(x.received > 0) then 'PARTIAL' else 'NONE' end as delivery
    from (select i.quantity::bigint * i.units_per_unit as ordered, app.purchase_item_received(i.id) as received
          from public.purchase_order_items i where i.purchase_order_id = o.id) x) d
  where o.id = any (p_order_ids) and o.organization_id = app.current_organization_id()
    and app.can_read_purchase(o.facility_id, o.requested_by, o.kind);
end;
$$;

-- -----------------------------------------------------------------------------
-- Tableau de bord du responsable des achats : les demandes à chiffrer d'abord
-- -----------------------------------------------------------------------------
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
        (select app.dash_task('orders_waiting', count(*)) from public.purchase_orders o where o.facility_id = p_facility_id and o.status = 'TO_APPROVE'))),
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
                        where k.purchase_order_id = o.id) r) l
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

create or replace function app.dash_purchases_to_decide(p_facility_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.dash_parts('purchases_to_decide', jsonb_build_array(
    (select app.dash_task('REQUESTS', count(*), count(*) filter (where r.priority = 'URGENT'))
     from public.purchase_requests r
     cross join lateral (select app.purchase_missing_capacities(r, null, r.round, r.estimated_total) as missing) m
     where r.facility_id = p_facility_id and r.status = 'SUBMITTED' and auth.uid() <> all (r.pricers)
       and ((auth.uid() <> r.requested_by and auth.uid() is distinct from r.created_by)
            -- Le directeur demandeur accepte le montant que les achats ont indiqué.
            or (auth.uid() = r.requested_by and r.priced_by is not null and 'DIRECTION' = any (m.missing)
                and r.estimated_total >= r.approval_threshold and app.has_permission('purchasing.approve_high', p_facility_id)))
       and not exists (select 1 from public.purchase_approvals a
                       where a.purchase_request_id = r.id and a.purchase_order_id is null and a.round = r.round
                         and a.decision = 'APPROVED' and a.decided_by = auth.uid())
       and (('FINANCE' = any (m.missing) and auth.uid() <> r.requested_by and app.has_permission('purchasing.approve', p_facility_id))
            or ('DIRECTION' = any (m.missing) and app.has_permission('purchasing.approve_high', p_facility_id)))),
    (select app.dash_task('ORDERS', count(*))
     from public.purchase_order_follow_up((select coalesce(array_agg(o.id), '{}') from (
       select z.id from public.purchase_orders z where z.facility_id = p_facility_id and z.status = 'TO_APPROVE' order by z.ordered_at limit 500) o)) f
     where f.can_decide),
    (select app.dash_task('INVOICES', count(*)) from public.supplier_invoices i
     where i.facility_id = p_facility_id and i.status = 'TO_APPROVE' and app.supplier_invoice_capacity(i) is not null)))
$$;

-- -----------------------------------------------------------------------------
-- Consommables pour le service : la radiologie et le médecin-chef en demandent aussi
-- -----------------------------------------------------------------------------
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r cross join public.permissions p
where r.code in ('RADIOLOGUE', 'MANIPULATEUR_RADIO', 'MEDECIN_CHEF') and p.code = 'pharmacy.request'
on conflict do nothing;
