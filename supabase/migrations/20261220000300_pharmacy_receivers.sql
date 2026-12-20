-- =============================================================================
-- Pharmacie : liste des personnes qui peuvent recevoir une remise
-- =============================================================================
-- L'écran de remise du pharmacien doit proposer « qui reçoit les produits ». La règle est
-- celle de serve_pharmacy_request : un soignant actif de l'établissement (qui peut demander à
-- la pharmacie, ou aide-soignant), jamais quelqu'un de la pharmacie ni le pharmacien lui-même.
-- La règle est mise dans une aide unique, utilisée par la liste ET par la remise.

-- app.pharmacy_can_receive : p_user peut recevoir une remise de l'établissement (hors « soi-même »,
-- vérifié par l'appelant).
create or replace function app.pharmacy_can_receive(p_user uuid, p_facility_id uuid, p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user is not null
     and exists (select 1 from public.profiles pr
                 where pr.id = p_user and pr.organization_id = p_organization_id and pr.status = 'ACTIVE')
     and (app.user_has_permission(p_user, 'pharmacy.request', p_facility_id)
          or exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id and r.is_active
                     where ur.user_id = p_user and r.code = 'AIDE_SOIGNANT' and ur.status = 'ACTIVE'
                       and (ur.facility_id is null or ur.facility_id = p_facility_id)
                       and ur.valid_from <= now() and (ur.valid_to is null or ur.valid_to > now())))
     and not app.user_has_permission(p_user, 'pharmacy.dispense', p_facility_id)
$$;
revoke all on function app.pharmacy_can_receive(uuid, uuid, uuid) from public, anon, authenticated, service_role;

-- serve_pharmacy_request : inchangée, sauf la règle du receveur, désormais celle de l'aide.
create or replace function public.serve_pharmacy_request(
  p_id          uuid,
  p_items       jsonb,
  p_received_by uuid,
  p_request_id  uuid default null
)
returns public.pharmacy_handovers
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row      public.pharmacy_requests;
  v_handover public.pharmacy_handovers;
  v_line     record;
  v_item     record;
  v_batch    record;
  v_qty      bigint;
  v_left     bigint;
  v_take     integer;
  v_seen     uuid[] := array[]::uuid[];
  v_type     text;
begin
  v_row := app.lock_pharmacy_request(p_id);
  if not app.has_permission('pharmacy.dispense', v_row.facility_id) then
    raise exception 'Vous n''avez pas le droit de remettre des produits dans cet établissement.' using errcode = '42501';
  end if;
  if v_row.requested_by = auth.uid() then
    raise exception 'Vous ne pouvez pas servir votre propre demande.' using errcode = '42501';
  end if;
  if p_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('pharmacy_handover:' || p_request_id::text, 0));
    select h.* into v_handover from public.pharmacy_handovers h
    where h.organization_id = v_row.organization_id and h.client_request_id = p_request_id;
    if v_handover.id is not null then
      if v_handover.handed_by <> auth.uid() or v_handover.request_id <> v_row.id
         or v_handover.received_by is distinct from p_received_by then
        raise exception 'Cette opération a déjà été enregistrée avec d''autres données.' using errcode = '22023';
      end if;
      return v_handover;
    end if;
  end if;
  if v_row.status not in ('APPROVED', 'PARTIALLY_SERVED') then
    raise exception 'Cette demande n''est pas à servir (elle doit être validée, et pas encore entièrement servie).'
      using errcode = '22023';
  end if;
  -- Reçoit : un soignant de l'établissement (qui peut demander à la pharmacie, ou aide-soignant),
  -- jamais quelqu'un de la pharmacie.
  if p_received_by is null or p_received_by = auth.uid()
     or not app.pharmacy_can_receive(p_received_by, v_row.facility_id, v_row.organization_id) then
    raise exception 'Indiquez le soignant du service qui reçoit les produits (pas quelqu''un de la pharmacie).'
      using errcode = '22023';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Indiquez au moins un produit remis.' using errcode = '22023';
  end if;

  insert into public.pharmacy_handovers (organization_id, facility_id, request_id, handed_by, received_by,
                                         client_request_id)
  values (v_row.organization_id, v_row.facility_id, v_row.id, auth.uid(), p_received_by, p_request_id)
  returning * into v_handover;
  v_type := case when v_row.patient_id is null then 'ISSUE_SERVICE' else 'ISSUE_PATIENT' end;

  if exists (select 1 from jsonb_array_elements(p_items) l where jsonb_typeof(l.value) <> 'object') then
    raise exception 'Remise illisible.' using errcode = '22023';
  end if;
  -- Lignes dans l'ordre des produits (comme l'examen) : deux remises simultanées ne s'interbloquent pas.
  for v_line in
    select l.value as line, l.n from jsonb_array_elements(p_items) with ordinality as l (value, n)
    left join public.pharmacy_request_items i on i.request_id = v_row.id and i.id::text = l.value ->> 'item_id'
    order by i.product_id nulls first, l.n
  loop
    select i.*, p.name as product_name, p.dispensing_unit into v_item
    from public.pharmacy_request_items i join public.pharmacy_products p on p.id = i.product_id
    where i.request_id = v_row.id and i.id::text = (v_line.line ->> 'item_id')
    for update of i;
    if v_item.id is null then
      raise exception 'Ligne %: produit hors de cette demande.', v_line.n using errcode = '22023';
    end if;
    if v_item.id = any (v_seen) then
      raise exception 'Ligne % (%) : figure deux fois.', v_item.line_no, v_item.product_name using errcode = '22023';
    end if;
    v_seen := v_seen || v_item.id;
    v_qty := app.jsonb_int(v_line.line -> 'quantity');
    if v_qty is null or v_qty < 1 or v_qty > v_item.quantity_authorized - v_item.quantity_served then
      raise exception 'Ligne % (%) : quantité remise entre 1 et % (reste autorisé, unité : %).', v_item.line_no,
        v_item.product_name, v_item.quantity_authorized - v_item.quantity_served, v_item.dispensing_unit
        using errcode = '22023';
    end if;
    -- FEFO : lots disponibles, non périmés, du plus proche de la péremption au plus lointain.
    perform pg_advisory_xact_lock(hashtextextended('pharmacy_stock:' || v_row.facility_id::text || ':'
                                                   || v_item.product_id::text, 0));
    v_left := v_qty;
    for v_batch in
      select b.id, b.quantity_available, b.unit_cost from public.pharmacy_batches b
      where b.facility_id = v_row.facility_id and b.product_id = v_item.product_id and b.status = 'AVAILABLE'
        and b.expiry_date >= app.org_today(v_row.organization_id) and b.quantity_available > 0
      order by b.expiry_date, b.created_at, b.id
      for update
    loop
      exit when v_left = 0;
      v_take := least(v_left, v_batch.quantity_available);
      -- Coût du lot au moment de la sortie (coût réel par service).
      insert into public.pharmacy_stock_movements (organization_id, facility_id, batch_id, product_id, movement_type,
                                                   quantity, unit_cost, performed_by, handover_id, request_item_id)
      values (v_row.organization_id, v_row.facility_id, v_batch.id, v_item.product_id, v_type, -v_take,
              v_batch.unit_cost, auth.uid(), v_handover.id, v_item.id);
      v_left := v_left - v_take;
    end loop;
    if v_left > 0 then
      raise exception 'Ligne % (%) : il n''en reste que % d''utilisable(s) en stock (unité : %).', v_item.line_no,
        v_item.product_name, v_qty - v_left, v_item.dispensing_unit using errcode = '22023';
    end if;
    update public.pharmacy_request_items set quantity_served = quantity_served + v_qty where id = v_item.id;
    v_item := null;
  end loop;

  update public.pharmacy_requests
     set status = case when exists (select 1 from public.pharmacy_request_items i
                                    where i.request_id = v_row.id and i.quantity_served < i.quantity_authorized)
                       then 'PARTIALLY_SERVED' else 'SERVED' end
   where id = v_row.id
  returning * into v_row;
  perform app.emit_event('pharmacy.request_served', 'pharmacy_request', v_row.id, v_row.facility_id,
                         jsonb_build_object('handover_id', v_handover.id));
  return v_handover;
end;
$$;
comment on function public.serve_pharmacy_request is
  'Remet au service tout ou partie de l''autorisé ; sortie du stock lot par lot selon la péremption (pharmacy.dispense).';
revoke all on function public.serve_pharmacy_request(uuid, jsonb, uuid, uuid) from public, anon, service_role;
grant execute on function public.serve_pharmacy_request(uuid, jsonb, uuid, uuid) to authenticated;

-- pharmacy_receivers : soignants qui peuvent recevoir une remise (pharmacy.dispense), avec leurs
-- rôles actifs pour les reconnaître, sans l'appelant.
create or replace function public.pharmacy_receivers(p_facility_id uuid)
returns table (user_id uuid, display_name varchar, roles text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_facility_id is null or p_facility_id not in (select app.current_facility_ids())
     or not app.has_permission('pharmacy.dispense', p_facility_id) then
    raise exception 'Vous n''avez pas le droit de remettre des produits dans cet établissement.' using errcode = '42501';
  end if;
  return query
  select p.id, p.display_name,
         (select string_agg(distinct r.name, ', ' order by r.name)
          from public.user_roles ur join public.roles r on r.id = ur.role_id and r.is_active
          where ur.user_id = p.id and ur.status = 'ACTIVE'
            and (ur.facility_id is null or ur.facility_id = p_facility_id)
            and ur.valid_from <= now() and (ur.valid_to is null or ur.valid_to > now()))::text
  from public.profiles p
  where p.organization_id = app.current_organization_id() and p.id <> auth.uid()
    and app.pharmacy_can_receive(p.id, p_facility_id, app.current_organization_id())
  order by p.display_name;
end;
$$;
comment on function public.pharmacy_receivers is
  'Soignants de l''établissement qui peuvent recevoir une remise de la pharmacie (pharmacy.dispense).';

revoke all on function public.pharmacy_receivers(uuid) from public, anon, service_role;
grant execute on function public.pharmacy_receivers(uuid) to authenticated;
